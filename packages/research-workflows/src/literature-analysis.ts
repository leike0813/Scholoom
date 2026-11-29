import { posix } from 'node:path';
import { HumanMessage, RemoveMessage } from '@langchain/core/messages';
import {
  Annotation,
  Command,
  END,
  interrupt,
  MessagesAnnotation,
  REMOVE_ALL_MESSAGES,
  START,
  StateGraph,
} from '@langchain/langgraph';
import type { AgentState, GraphFactory } from '@scholoom/harness/node';
import { callExecutionControl, readStructuredResult } from '@scholoom/harness/worker';
import { failure } from '@scholoom/platform/node';
import { type ErrorInfo, OperationError } from '@scholoom/protocol/core';
import type {
  GraphContentRead,
  GraphProgress,
  GraphResumeInput,
  GraphRoleResult,
  GraphWait,
} from '@scholoom/protocol/execution';
import {
  type LiteratureRuntimeInput,
  literatureStages,
  type ResearchGraph,
} from '@scholoom/protocol/research';
import type { ResourceCreationOutputs, ResourceEvidence } from '@scholoom/protocol/resources';
import { completeTextRead, graphArtifactOperation } from '@scholoom/research/node';
import { z } from 'zod';

const settingsSchema = z
  .object({
    outputDirectory: z.string().min(1).max(512).describe('已存在的项目成果目录。'),
    language: z.enum(['zh-CN', 'en-US']).default('zh-CN'),
    scoreOnly: z.boolean().default(false),
    identifier: z.string().max(1024).default(''),
  })
  .strict();
const outputSchema = z.object({ payload: z.string().min(2).max(196608) }).strict();
const outputName = 'submit_literature_analysis';
type Request = { stage: string; instructions: string; context: Record<string, unknown> };
type Prepared = {
  nextAction?: string;
  response?: { error?: { code?: string; message?: string } };
  requests?: Request[];
  globalRequest?: Request | undefined;
  artifacts?: { role: string; filename: string; content: string }[];
};
export const literatureAnalysis: ResearchGraph = {
  definition: {
    graphId: 'scholoom.literature-analysis',
    version: '1',
    stateFormatVersion: '1',
    requiresModel: true,
    configSchema: z.toJSONSchema(settingsSchema, { target: 'draft-7', io: 'input' }),
    waitSchemas: {
      decision: {
        type: 'object',
        properties: { reason: { type: 'string', minLength: 1 } },
        required: ['reason'],
        additionalProperties: false,
      },
    },
  },
  name: '单篇文献分析',
  description: '从单篇文本或PDF生成文献摘要、评分、参考文献和引文分析，按阶段校验并保存项目成果。',
  source: 'Scholoom / zotero-agents literature-analysis',
  purpose: 'research',
  resources: literatureStages.map((nodeKey) => ({
    nodeKey,
    resourceId: nodeKey,
    source: 'literature-analysis/source/literature-analysis/references',
  })),
  delivery: { roles: ['process', 'score'], inputReadMode: 'content-ranges' },
};

export const literatureAnalysisFactory: GraphFactory = {
  definition: literatureAnalysis.definition,
  resume(_wait, messages) {
    const selected = messages.filter((item) => /^继续核查[：:]\s*\S/.test(item.text));
    return selected.length
      ? {
          value: { reason: selected.at(-1)!.text.replace(/^继续核查[：:]\s*/, '') },
          instructionIds: selected.map((item) => item.id),
        }
      : undefined;
  },
  create(input, { peer, signal, checkpointer, agent }) {
    if (!checkpointer || !input.originInstructionId || input.graph.workDomain.kind !== 'project')
      throw new OperationError('invalidRequest', '文献分析需要项目及持久执行身份。');
    const settings = settingsSchema.parse(input.graph.config);
    const projectId = input.graph.workDomain.projectId;
    const origin = input.originInstructionId;
    const outputDirectory = posix.normalize(settings.outputDirectory);
    if (
      settings.outputDirectory.includes('\\') ||
      posix.isAbsolute(outputDirectory) ||
      outputDirectory === '.' ||
      outputDirectory.split('/').includes('..') ||
      outputDirectory.startsWith('.scholoom')
    )
      throw new OperationError('invalidRequest', '分析成果目录必须属于当前项目。');
    const sources = input.graph.materials.filter((item) => item.role !== 'task-input');
    if (input.graph.materials.some((item) => item.role === 'task-input'))
      throw new OperationError(
        'invalidRequest',
        '本图需要明确的单篇原文调用，尚未开放任务快照映射。',
      );
    if (sources.length !== 1)
      throw new OperationError('invalidRequest', '单篇文献分析需要唯一原文材料。');
    const source = sources[0]!;
    const state = Annotation.Root({
      ...MessagesAnnotation.spec,
      instructionIds: Annotation<string[]>(),
      instructionRunId: Annotation<string>(),
      instructions: Annotation<AgentState['instructions']>(),
      graphResume: Annotation<GraphResumeInput>(),
      graphWait: Annotation<GraphWait>(),
      route: Annotation<string>(),
      stage: Annotation<string>(),
      sequence: Annotation<number>(),
      prepared: Annotation<Prepared>(),
      drafts: Annotation<Record<string, unknown>[]>(),
      index: Annotation<number>(),
      global: Annotation<Record<string, unknown> | undefined>(),
      command: Annotation<LiteratureRuntimeInput | undefined>(),
      contentReads: Annotation<GraphContentRead[]>(),
      roleResults: Annotation<GraphRoleResult[]>(),
      creations: Annotation<ResourceCreationOutputs['resources.create'][]>(),
      artifacts: Annotation<{ role: string; filename: string; content: string }[]>(),
      saveIndex: Annotation<number>(),
      error: Annotation<ErrorInfo | undefined>(),
      prompt: Annotation<string>(),
      retry: Annotation<string>(),
      feedback: Annotation<
        | {
            error: { code?: string; message?: string };
            drafts: Record<string, unknown>[];
            global?: Record<string, unknown>;
          }
        | undefined
      >(),
    });
    type Value = typeof state.State;
    const control = (request: LiteratureRuntimeInput) =>
      callExecutionControl(peer, 'execution.literatureRuntime', request) as Promise<Prepared>;
    const read = (resource: ResourceEvidence) =>
      callExecutionControl(peer, 'resources.read', {
        ref: resource.ref,
        basis: resource.basis,
        encoding: 'utf8',
        limit: 262144,
      });
    const describeSource = async () => {
      const descriptor = await callExecutionControl(peer, 'resources.describe', {
        locator: source.ref,
      });
      if (descriptor.basis !== source.basis)
        throw new OperationError('contentChanged', '原文献已变化，请核查原引用。');
      return descriptor;
    };
    const wait = (error: unknown, retry: string): Partial<Value> => {
      signal.throwIfAborted();
      const info = failure(error);
      return {
        error: info,
        route: 'wait',
        retry,
        prompt: `文献分析尚未完成：${info.message}。已保存结果保留，请核查后发送“继续核查：具体处理说明”。`,
      };
    };
    const request = (
      value: Value,
      command: LiteratureRuntimeInput['command'],
      stage?: string,
      payload?: LiteratureRuntimeInput['payload'],
    ) => ({
      operationId: graphArtifactOperation(origin, `runtime-${value.sequence}`),
      command,
      ...(stage ? { stage: stage as (typeof literatureStages)[number] } : {}),
      ...(payload ? { payload } : {}),
    });
    const planned = (value: Value, command: LiteratureRuntimeInput): Partial<Value> => ({
      command,
      sequence: value.sequence + 1,
      route: 'runtime',
    });
    const graph = new StateGraph(state)
      .addNode('acquire', async (value): Promise<Partial<Value>> => {
        try {
          const descriptor = await describeSource();
          const contentReads: GraphContentRead[] = [];
          if (descriptor.format === 'text') {
            const actual = await read(source);
            if (!completeTextRead(actual))
              throw new OperationError('tooLarge', '原文未完整读取，请提供范围内的单篇文献。');
            contentReads.push({
              resource: source,
              content: {
                kind: 'text',
                offset: 0,
                length: actual.data.length,
                size: actual.size,
                truncated: false,
              },
            });
          } else if (descriptor.format === 'pdf') {
            const info = await callExecutionControl(peer, 'resources.document', {
              ref: source.ref,
              basis: source.basis,
              request: { method: 'pdfInfo', input: {} },
            });
            if (!('pageCount' in info) || info.pageCount > 100)
              throw new OperationError('tooLarge', '本次PDF分析最多100页。');
            for (let pageIndex = 0; pageIndex < info.pageCount; pageIndex++) {
              let offset = 0;
              for (;;) {
                const page = await callExecutionControl(peer, 'resources.document', {
                  ref: source.ref,
                  basis: source.basis,
                  request: { method: 'readPdfPage', input: { pageIndex, offset, limit: 65536 } },
                });
                if (!('text' in page)) throw new OperationError('unavailable', 'PDF未返回正文。');
                contentReads.push({
                  resource: source,
                  content: {
                    kind: 'pdf-page',
                    pageIndex,
                    offset,
                    length: page.text.length,
                    hasText: Boolean(page.text.trim()),
                    ...(page.nextOffset === undefined ? {} : { nextOffset: page.nextOffset }),
                  },
                });
                if (page.nextOffset === undefined) break;
                if (page.nextOffset <= offset)
                  throw new OperationError('unavailable', 'PDF正文游标无效。');
                offset = page.nextOffset;
              }
            }
            if (
              !contentReads.some((item) => item.content.kind === 'pdf-page' && item.content.hasText)
            )
              throw new OperationError('unavailable', 'PDF没有可读文本，请先提供可读原文。');
          } else throw new OperationError('invalidRequest', '本次分析只接受文本或PDF。');
          return {
            contentReads,
            ...planned(value, {
              ...request(value, 'initialize'),
              source,
              language: settings.language,
              scoreOnly: settings.scoreOnly,
              identifier: settings.identifier,
            }),
          };
        } catch (error) {
          return wait(error, 'acquire');
        }
      })
      .addNode('runtime', async (value): Promise<Partial<Value>> => {
        try {
          if (!value.command) throw new OperationError('invalidRequest', '缺少已保存运行意图。');
          const actual = await control(value.command);
          if (actual.response?.error && Object.keys(actual.response.error).length)
            return {
              prepared: actual,
              feedback: {
                error: actual.response.error,
                drafts: value.command.payload?.drafts ?? [],
                ...(value.command.payload?.global ? { global: value.command.payload.global } : {}),
              },
              ...wait(
                new OperationError(
                  'invalidRequest',
                  actual.response.error.message ?? '源文献运行时拒绝提交。',
                ),
                'repair',
              ),
            };
          if (value.command.command === 'prepare') {
            if (actual.nextAction === 'completed')
              return { ...planned(value, request(value, 'artifacts')), error: undefined };
            if (!actual.requests?.length && !actual.globalRequest) {
              if (!actual.nextAction || actual.nextAction === value.stage)
                throw new OperationError('unavailable', '源运行时未提供阶段请求或后续阶段。');
              return {
                stage: actual.nextAction,
                ...planned(value, request(value, 'prepare', actual.nextAction)),
                error: undefined,
              };
            }
            return {
              prepared: actual,
              drafts: [],
              index: 0,
              global: undefined,
              command: undefined,
              route: 'semantic',
              error: undefined,
            };
          }
          if (value.command.command === 'artifacts') {
            const artifacts = actual.artifacts ?? [];
            const expected = settings.scoreOnly
              ? ['score']
              : ['digest', 'references', 'citations', 'matching', 'citation-report', 'score'];
            if (
              artifacts.length !== expected.length ||
              expected.some((role) => artifacts.filter((item) => item.role === role).length !== 1)
            )
              throw new OperationError('unavailable', '源运行时未生成本模式要求的全部成果。');
            const process = JSON.stringify(
              {
                source,
                graphId: input.graph.graphId,
                version: input.graph.version,
                provenance: actual.response,
                scope: value.contentReads,
              },
              null,
              2,
            );
            return {
              artifacts: [
                ...artifacts,
                {
                  role: 'process',
                  filename: 'process.md',
                  content: `# 文献分析过程\n\n\`\`\`json\n${process}\n\`\`\`\n`,
                },
              ],
              saveIndex: 0,
              command: undefined,
              route: 'save',
              error: undefined,
            };
          }
          const action = actual.nextAction;
          if (action === 'completed')
            return {
              ...planned(value, request(value, 'artifacts')),
              error: undefined,
              feedback: undefined,
            };
          if (!literatureStages.includes(action as (typeof literatureStages)[number]))
            throw new OperationError('unavailable', '源运行时未声明下一阶段。');
          return {
            stage: action!,
            ...planned(value, request(value, 'prepare', action)),
            error: undefined,
            feedback: undefined,
          };
        } catch (error) {
          return wait(error, 'runtime');
        }
      })
      .addNode(
        'repair',
        (value): Partial<Value> => planned(value, request(value, 'prepare', value.stage)),
      )
      .addNode('semantic', async (value, config): Promise<Partial<Value>> => {
        const requests = value.prepared.requests ?? [];
        const globalPhase = value.index >= requests.length;
        const selected = globalPhase ? value.prepared.globalRequest : requests[value.index];
        if (!selected)
          return planned(
            value,
            request(value, 'submit', value.stage, {
              drafts: value.drafts,
              ...(value.global ? { global: value.global } : {}),
            }),
          );
        try {
          await describeSource();
        } catch (error) {
          return wait(error, 'semantic');
        }
        const local = {
          ...value,
          messages: [
            new HumanMessage(
              JSON.stringify({
                stage: selected.stage,
                instructions: selected.instructions,
                context: {
                  ...selected.context,
                  user_instructions: value.instructions.flatMap((item) =>
                    typeof item.text === 'string' ? [item.text] : [],
                  ),
                  ...(globalPhase ? { batch_reviews: value.drafts } : {}),
                  ...(value.feedback
                    ? {
                        previous_error: selected.stage.includes(':')
                          ? { code: value.feedback.error.code }
                          : value.feedback.error,
                        previous_payload: globalPhase
                          ? value.feedback.global
                          : value.feedback.drafts[value.index],
                      }
                    : {}),
                  ...(value.graphResume ? { user_decision: value.graphResume.value } : {}),
                },
              }),
            ),
          ],
        };
        const actual = await agent.invoke(local, config, {
          tools: [],
          materials: [source],
          responseFormat: {
            name: outputName,
            schema: z.toJSONSchema(outputSchema, { target: 'draft-7' }),
          },
          systemPrompt:
            '你是单篇文献分析图的局部语义节点。只依据本次明确材料与局部指令完成分配工作，不执行代码、工具或写文件。用submit_literature_analysis返回payload字段，字段值为要求的JSON对象序列化文本。不要复制其他阶段或虚构依据。',
        });
        try {
          const decoded = outputSchema.parse(readStructuredResult(actual, outputName));
          const draft: unknown = JSON.parse(decoded.payload);
          if (!draft || typeof draft !== 'object' || Array.isArray(draft))
            throw new OperationError('invalidRequest', '语义结果不是JSON对象。');
          return {
            ...actual,
            messages: [new RemoveMessage({ id: REMOVE_ALL_MESSAGES }), ...actual.messages],
            ...(globalPhase
              ? {
                  global: draft as Record<string, unknown>,
                  prepared: { ...value.prepared, globalRequest: undefined },
                }
              : {
                  drafts: [...value.drafts, draft as Record<string, unknown>],
                  index: value.index + 1,
                }),
            route: 'semantic',
          };
        } catch (error) {
          return { ...actual, ...wait(error, 'semantic') };
        }
      })
      .addNode('save', async (value): Promise<Partial<Value>> => {
        const artifact = value.artifacts[value.saveIndex];
        if (!artifact) return { route: 'done' };
        try {
          await describeSource();
          if (
            !/^[a-z_]+\.(json|md)$/.test(artifact.filename) ||
            Buffer.byteLength(artifact.content) > 262144
          )
            throw new OperationError('tooLarge', '源分析产物超出保存范围。');
          const operationId = graphArtifactOperation(origin, artifact.role);
          let created: ResourceCreationOutputs['resources.create'];
          try {
            created = await callExecutionControl(peer, 'resources.creation', {
              projectId,
              operationId,
            });
          } catch (error) {
            if (failure(error).code !== 'notFound') throw error;
            created = await callExecutionControl(peer, 'resources.create', {
              projectId,
              operationId,
              path: posix.join(outputDirectory, artifact.filename),
              content: artifact.content,
            });
          }
          if (created.state !== 'complete')
            throw new OperationError('outcomeUnknown', '原成果创建尚待核查。');
          const actual = await read(created.resource);
          if (!completeTextRead(actual) || actual.data !== artifact.content)
            throw new OperationError('outcomeUnknown', '原保存与本次候选不一致，请核查。');
          const result = {
            resource: created.resource,
            ...(created.editId ? { editId: created.editId } : {}),
            ...(created.association ? { association: created.association } : {}),
          };
          return {
            roleResults: [...value.roleResults, { role: artifact.role, result }],
            creations: [...value.creations, created],
            saveIndex: value.saveIndex + 1,
            route: 'save',
            error: undefined,
          };
        } catch (error) {
          return wait(error, 'save');
        }
      })
      .addNode('wait', (value): Partial<Value> => {
        interrupt({ prompt: value.prompt });
        return { route: value.retry, error: undefined };
      })
      .addEdge(START, 'acquire');
    for (const node of ['acquire', 'runtime', 'repair', 'semantic', 'save', 'wait'] as const)
      graph.addConditionalEdges(node, (value) => (value.route === 'done' ? END : value.route), [
        'acquire',
        'runtime',
        'repair',
        'semantic',
        'save',
        'wait',
        END,
      ]);
    const compiled = graph.compile({ checkpointer });
    const config = {
      configurable: { thread_id: input.attemptId },
      durability: 'sync' as const,
      signal,
      recursionLimit: 100,
    };
    let finished: { done: true; graph: GraphProgress } | undefined;
    return {
      'execution.next': async () => {
        if (finished) return finished;
        let error: ErrorInfo | undefined;
        try {
          const before = await compiled.getState(config);
          const instructions = [
            ...(before.values.instructions ?? []),
            ...(input.instructions ?? []),
          ];
          if (input.input) {
            await checkpointer.bindGraph(config, {
              instructionIds: input.input.instructionIds,
              graphResume: input.input,
            });
            await compiled.invoke(
              new Command({
                resume: { [input.input.waitId]: input.input.value },
                update: {
                  instructions,
                  instructionIds: instructions.map((item) => item.instructionId),
                  graphResume: input.input,
                },
              }),
              config,
            );
          } else
            await compiled.invoke(
              before.createdAt
                ? null
                : {
                    messages: [],
                    instructionIds: input.instructionIds ?? [],
                    instructionRunId: input.attemptId,
                    instructions,
                    route: 'acquire',
                    sequence: 0,
                    contentReads: [],
                    roleResults: [],
                    creations: [],
                    artifacts: [],
                    drafts: [],
                    index: 0,
                    saveIndex: 0,
                  },
              config,
            );
        } catch (caught) {
          signal.throwIfAborted();
          error = failure(caught);
        }
        const current = await compiled.getState(config);
        const value = current.values as Value;
        const evidence = {
          inputs: [source],
          reads: value.contentReads?.length ? [source] : [],
          contentReads: value.contentReads ?? [],
          roleResults: value.roleResults ?? [],
          results: (value.roleResults ?? []).map((item) => item.result),
          creations: value.creations ?? [],
        };
        const pending = current.tasks.flatMap((item) => item.interrupts ?? [])[0];
        let progress: GraphProgress;
        if (!error && pending?.id) {
          const wait: GraphWait = {
            attemptId: input.attemptId,
            waitId: pending.id,
            nodeKey: value.retry,
            inputSchemaRef: 'decision',
            prompt: value.prompt,
            checkpointRef: input.checkpointRef ?? input.attemptId,
          };
          await checkpointer.bindGraph(config, { graphWait: wait });
          progress = { kind: 'graph.waiting', wait, evidence };
        } else if (error || value.error || value.route !== 'done')
          progress = {
            kind: 'graph.failed',
            attemptId: input.attemptId,
            error: error ?? value.error ?? { code: 'unavailable', message: '文献分析尚未完成。' },
            evidence,
          };
        else progress = { kind: 'graph.completed', attemptId: input.attemptId, evidence };
        finished = { done: true, graph: progress };
        return finished;
      },
    };
  },
};
