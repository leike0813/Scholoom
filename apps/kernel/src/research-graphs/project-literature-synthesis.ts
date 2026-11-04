import { posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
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
  task,
} from '@langchain/langgraph';
import type { AgentState, GraphFactory } from '@scholoom/harness/node';
import { callExecutionControl, readStructuredResult } from '@scholoom/harness/worker';
import { failure } from '@scholoom/platform/node';
import { compileContract, type ErrorInfo, OperationError } from '@scholoom/protocol/core';
import type {
  GraphContentRead,
  GraphProgress,
  GraphResumeInput,
  GraphRoleResult,
  GraphWait,
} from '@scholoom/protocol/execution';
import {
  type TaskGraphInputSnapshot,
  taskGraphInputSnapshotSchema,
} from '@scholoom/protocol/projects';
import type { ResearchGraph } from '@scholoom/protocol/research';
import type {
  ResourceCreationOutputs,
  ResourceEvidence,
  ResourceSaveResult,
} from '@scholoom/protocol/resources';
import { completeTextRead, graphArtifactOperation } from '@scholoom/research/node';
import { z } from 'zod';
import { synthesisConfig, synthesisConfigSchema } from './config.js';
import {
  collectContentReads,
  prepareSynthesisToolResult,
  type SourceFailure,
  sameEvidence,
  sourceKey,
} from './content-reads.js';
import { nodeGuidance, synthesisTools } from './node-guidance.js';
import type { ReviewCandidate, SynthesisEvidenceReview } from './synthesis-evidence-review.js';
import { linkTaskResearchArtifacts } from './task-navigation.js';

export const projectLiteratureSynthesis: ResearchGraph = {
  definition: {
    graphId: 'scholoom.project-literature-synthesis',
    version: '1',
    stateFormatVersion: '1',
    requiresModel: true,
    configSchema: synthesisConfigSchema,
    waitSchemas: {
      decision: {
        type: 'object',
        properties: {
          action: { enum: ['retry', 'exclude', 'continue'] },
          source: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['action', 'reason'],
        additionalProperties: false,
      },
    },
  },
  name: '项目定向文献综合',
  description: '按研究问题实际取材、比较和修订，持续保存项目过程与报告，核查交付并等待必要选择。',
  source: 'Scholoom',
  purpose: 'research',
  resources: Object.keys(nodeGuidance).map((nodeKey) => ({
    nodeKey,
    resourceId: 'node-guidance',
    source: 'apps/kernel/src/research-graphs/node-guidance.ts',
  })),
  delivery: { roles: ['report', 'process'], inputReadMode: 'content-ranges' },
};

const nodeOutput = z
  .object({
    process: z.string().trim().min(1).max(196608),
    report: z.string().trim().min(1).max(196608).nullish(),
    next: z.enum(['acquire', 'synthesize', 'review', 'deliver', 'wait']),
    prompt: z.string().max(4096).optional(),
  })
  .strict();
const nodeOutputName = 'submit_literature_synthesis';
type Phase = keyof typeof nodeGuidance;
type OutputRole = 'report' | 'process' | 'evidence-review' | 'evidence-selection';
type PendingSave = {
  role: OutputRole;
  content: string;
  previousResult?: ResourceSaveResult;
} & (
  | { kind: 'create'; operationId: string; path: string }
  | { kind: 'update'; before: ResourceEvidence }
);
const snapshotContract = compileContract({ params: taskGraphInputSnapshotSchema, result: true });
const bodyRead = (read: GraphContentRead) =>
  (read.content.kind === 'text' ||
    read.content.kind === 'document-section' ||
    (read.content.kind === 'pdf-page' && read.content.hasText)) &&
  read.content.length > 0;

const resumeSynthesis: NonNullable<GraphFactory['resume']> = (wait, messages) => {
  for (const message of messages) {
    const exclusion = /^忽略来源\s+(\S+)\s*[:：]\s*(\S[\s\S]*)$/.exec(message.text.trim());
    const retry = /^重试来源\s+(\S+)\s*[:：]\s*(\S[\s\S]*)$/.exec(message.text.trim());
    const link = /^(?:继续补链|继续核查)\s*[:：]\s*(\S[\s\S]*)$/.exec(message.text.trim());
    const value = exclusion
      ? { action: 'exclude', source: exclusion[1], reason: exclusion[2] }
      : retry
        ? { action: 'retry', source: retry[1], reason: retry[2] }
        : link
          ? { action: 'continue', reason: link[1] }
          : undefined;
    if (
      value &&
      (wait.nodeKey === 'source-wait' ? value.action !== 'continue' : value.action === 'continue')
    )
      return { value, instructionIds: [message.id] };
  }
  return undefined;
};

/** Source registrations compose the review module explicitly; stored runs keep their exact factory. */
export function createSynthesisFactory(
  description: ResearchGraph,
  evidenceReview?: SynthesisEvidenceReview,
): GraphFactory {
  const create: GraphFactory['create'] = (input, { peer, signal, checkpointer, agent }) => {
    if (!checkpointer || !input.originInstructionId || input.graph.workDomain.kind !== 'project')
      throw new OperationError('invalidRequest', '综合图需要项目、原指令及持久checkpoint。');
    const settings = synthesisConfig.parse(input.graph.config);
    const projectId = input.graph.workDomain.projectId;
    const sessionId = input.graph.workDomain.sessionId;
    const origin = input.originInstructionId;
    const reviewDirectory = `research-review-${graphArtifactOperation(origin, 'review')}`;
    for (const target of [settings.reportTarget, settings.processTarget]) {
      if (
        target.kind === 'create' &&
        (target.path.includes('\\') ||
          posix.isAbsolute(target.path) ||
          posix.normalize(target.path).split('/').includes('..') ||
          target.path.startsWith('.scholoom/'))
      )
        throw new OperationError('invalidRequest', '成果路径必须属于当前项目。');
      if (
        target.kind === 'update' &&
        (target.resource.ref.source !== 'project' || target.resource.ref.projectId !== projectId)
      )
        throw new OperationError('permissionDenied', '只能更新当前项目的明确文件。');
    }
    if (
      settings.reportTarget.kind === 'create' &&
      settings.processTarget.kind === 'create' &&
      posix.normalize(settings.reportTarget.path) === posix.normalize(settings.processTarget.path)
    )
      throw new OperationError('invalidRequest', '报告和过程需要独立文件。');
    if (
      settings.reportTarget.kind === 'update' &&
      settings.processTarget.kind === 'update' &&
      sourceKey(settings.reportTarget.resource) === sourceKey(settings.processTarget.resource)
    )
      throw new OperationError('invalidRequest', '报告和过程需要独立文件。');

    const state = Annotation.Root({
      ...MessagesAnnotation.spec,
      instructionIds: Annotation<string[]>(),
      instructionRunId: Annotation<string>(),
      instructions: Annotation<AgentState['instructions']>(),
      graphResume: Annotation<GraphResumeInput>(),
      graphWait: Annotation<GraphWait>(),
      snapshot: Annotation<TaskGraphInputSnapshot | undefined>(),
      sources: Annotation<ResourceEvidence[]>(),
      contentReads: Annotation<GraphContentRead[]>(),
      processReads: Annotation<GraphContentRead[]>(),
      roleResults: Annotation<GraphRoleResult[]>(),
      creations: Annotation<ResourceCreationOutputs['resources.create'][]>(),
      processText: Annotation<string>(),
      reportText: Annotation<string>(),
      catalog: Annotation<unknown[]>(),
      failures: Annotation<SourceFailure[]>(),
      excluded: Annotation<string[]>(),
      decisions: Annotation<string[]>(),
      handledFailures: Annotation<string[]>(),
      phase: Annotation<Phase>(),
      route: Annotation<string>(),
      turns: Annotation<number>(),
      reviewed: Annotation<boolean>(),
      outputCorrection: Annotation<boolean>(),
      error: Annotation<ErrorInfo | undefined>(),
      prompt: Annotation<string>(),
      waitKind: Annotation<string>(),
      sourceResume: Annotation<'prepare' | 'acquire'>(),
      navigationOnly: Annotation<boolean>(),
      unknownSave: Annotation<boolean>(),
      pendingSave: Annotation<PendingSave | undefined>(),
      saveQueue: Annotation<PendingSave[]>(),
      afterSave: Annotation<string>(),
      saveWait: Annotation<{ waitKind: string; prompt: string; error?: ErrorInfo } | undefined>(),
      reviewCandidates: Annotation<ReviewCandidate[]>(),
      reviewText: Annotation<string>(),
      approvedSources: Annotation<ResourceEvidence[]>(),
      reportSelection: Annotation<ResourceEvidence[]>(),
    });
    type Value = typeof state.State;
    const read = (resource: ResourceEvidence) =>
      callExecutionControl(peer, 'resources.read', {
        ref: resource.ref,
        basis: resource.basis,
        encoding: 'utf8',
        limit: 262144,
      });
    const custom = async (name: string, args: Record<string, unknown>) => {
      const raw = await callExecutionControl(peer, 'execution.custom', { name, args });
      const value = JSON.parse(raw);
      if (value?.error) throw new OperationError(value.error.code, value.error.message);
      return value;
    };
    const readCatalog = async (snapshot: TaskGraphInputSnapshot | undefined) => {
      const catalog = [];
      for (const source of snapshot?.sources ?? [])
        if ('catalog' in source) {
          const current = await custom('library_get', { sourceId: source.catalog.sourceId });
          if (
            current.id !== source.catalog.sourceId ||
            current.version !== source.catalog.version ||
            current.revision !== source.catalog.revision
          )
            throw new OperationError(
              'contentChanged',
              `题录来源 ${source.catalog.sourceId} 的原身份或版本已变化，请核查后建立新的输入调用。`,
            );
          const attachments = await custom('library_attachments', {
            sourceId: current.id,
            limit: 100,
          });
          catalog.push({ catalog: source.catalog, current, attachments });
        }
      return catalog;
    };
    const observed: Partial<Value> = {};
    const evidence = (value: Value): GraphProgress['evidence'] => {
      const current = { ...value, ...observed };
      const contentReads = (current.contentReads ?? []).filter(
        (item) => !(current.excluded ?? []).includes(sourceKey(item.resource)),
      );
      const reads: ResourceEvidence[] = [];
      for (const item of contentReads.filter(bodyRead))
        if (!reads.some((prior) => sameEvidence(prior, item.resource))) reads.push(item.resource);
      return {
        inputs: current.sources ?? [],
        reads,
        contentReads,
        results: (current.roleResults ?? []).map((item) => item.result),
        roleResults: current.roleResults ?? [],
        creations: current.creations ?? [],
      };
    };
    const saveEffect = task(
      { name: 'save-synthesis-role', retry: { maxAttempts: 1 } },
      async (pending: PendingSave) => {
        let creation: ResourceCreationOutputs['resources.create'] | undefined;
        try {
          const { content } = pending;
          let result: ResourceSaveResult;
          if (pending.kind === 'update') {
            let before: Awaited<ReturnType<typeof read>>;
            try {
              before = await read(pending.before);
            } catch (error) {
              if (failure(error).code === 'contentChanged')
                throw new OperationError(
                  'outcomeUnknown',
                  '原保存依据已变化，需核查本次候选及原写入，不能重放。',
                );
              throw error;
            }
            if (!completeTextRead(before))
              throw new OperationError('tooLarge', '更新目标未完整读回。');
            if (before.data === content && pending.previousResult)
              return { result: pending.previousResult };
            result = await callExecutionControl(peer, 'resources.save', {
              ref: pending.before.ref,
              basis: pending.before.basis,
              content,
            });
          } else {
            const { operationId } = pending;
            try {
              creation = await callExecutionControl(peer, 'resources.creation', {
                projectId,
                operationId,
              });
            } catch (error) {
              if (failure(error).code !== 'notFound') throw error;
              creation = await callExecutionControl(peer, 'resources.create', {
                projectId,
                operationId,
                path: pending.path,
                content,
              });
            }
            if (creation.state !== 'complete')
              throw new OperationError('outcomeUnknown', '原创建操作需要核查，不能重放。');
            result = {
              resource: creation.resource,
              ...(creation.editId ? { editId: creation.editId } : {}),
              ...(creation.association ? { association: creation.association } : {}),
            };
            const saved = await read(result.resource);
            if (!completeTextRead(saved) || saved.data !== content)
              throw new OperationError(
                'outcomeUnknown',
                '原创建已存在，内容与本次候选不同，需核查。',
              );
          }
          return { result, ...(creation ? { creation } : {}) };
        } catch (error) {
          signal.throwIfAborted();
          return { error: failure(error), ...(creation ? { creation } : {}) };
        }
      },
    );
    const acceptSave = (
      value: Value,
      result: ResourceSaveResult,
      creation?: ResourceCreationOutputs['resources.create'],
    ): Partial<Value> => {
      const pending = value.pendingSave;
      if (!pending) throw new OperationError('invalidRequest', '缺少持久保存意图。');
      const { role, content } = pending;
      const roleResults = [
        ...value.roleResults.filter((item) => item.role !== role),
        { role, result },
      ];
      const creations = creation
        ? [...value.creations.filter((item) => item.operationId !== creation.operationId), creation]
        : value.creations;
      observed.roleResults = roleResults;
      observed.creations = creations;
      return {
        roleResults,
        creations,
        pendingSave: value.saveQueue[0],
        saveQueue: value.saveQueue.slice(1),
        unknownSave: false,
        route: value.saveQueue.length ? 'save' : value.afterSave,
        ...(value.saveQueue.length
          ? {}
          : {
              ...(value.afterSave === 'wait' ? value.saveWait : { error: undefined }),
              saveWait: undefined,
            }),
        ...(role === 'process'
          ? { processText: content }
          : role === 'report'
            ? { reportText: content }
            : {}),
        ...(role === 'report' && evidenceReview
          ? { reportSelection: value.approvedSources ?? [] }
          : {}),
      };
    };
    const queueSaves = (
      value: Value,
      outputs: { role: OutputRole; content: string }[],
      afterSave: string,
    ): Partial<Value> => {
      const pending = outputs.map(({ role, content }): PendingSave => {
        const previousResult = value.roleResults.find((item) => item.role === role)?.result;
        const target =
          role === 'report'
            ? settings.reportTarget
            : role === 'process'
              ? settings.processTarget
              : { kind: 'create' as const, path: `${reviewDirectory}/${role}.html` };
        const before =
          previousResult?.resource ?? (target.kind === 'update' ? target.resource : undefined);
        return {
          role,
          content,
          ...(previousResult ? { previousResult } : {}),
          ...(before
            ? { kind: 'update', before }
            : {
                kind: 'create',
                operationId: graphArtifactOperation(origin, role),
                path: target.kind === 'create' ? target.path : '',
              }),
        };
      });
      const roleResults = value.roleResults.filter(
        (item) => !outputs.some(({ role }) => role === item.role),
      );
      observed.roleResults = roleResults;
      return {
        pendingSave: pending[0],
        saveQueue: pending.slice(1),
        roleResults,
        afterSave,
        saveWait: undefined,
        route: 'save',
      };
    };
    const unrecordedReads = (value: Value, reads: GraphContentRead[]) =>
      reads.filter(
        (item) =>
          !(value.processReads ?? []).some(
            (previous) =>
              sameEvidence(previous.resource, item.resource) &&
              isDeepStrictEqual(previous.content, item.content),
          ),
      );
    const processContent = (value: Value, addition: string) => {
      const content = [value.processText, addition].filter(Boolean).join('\n\n');
      if (content.length > 262144)
        throw new OperationError('tooLarge', '过程文件已到容量，请保留当前成果并新建后续调用。');
      return content;
    };
    const pauseSource = async (
      value: Value,
      sourceResume: 'prepare' | 'acquire' = 'acquire',
    ): Promise<Partial<Value>> => {
      const failed = value.failures[0];
      if (!failed) throw new OperationError('invalidRequest', '缺少实际来源错误。');
      const newReads = unrecordedReads(value, value.contentReads);
      const content = processContent(
        value,
        `## 来源读取受阻\n\n${JSON.stringify(value.failures)}\n暂停依赖来源的工作，等待用户明确处理；新增已读范围：${JSON.stringify(newReads)}。`,
      );
      return {
        ...value,
        processReads: [...(value.processReads ?? []), ...newReads],
        ...queueSaves(value, [{ role: 'process', content }], 'wait'),
        waitKind: 'source-wait',
        sourceResume,
        error: failed.error,
        prompt: `来源 ${sourceKey(failed.resource)} 读取失败：${failed.error.message}。依赖该来源的工作已暂停。请发送“重试来源 ${sourceKey(failed.resource)}：处理理由”或“忽略来源 ${sourceKey(failed.resource)}：排除理由”；含糊继续不会改变范围。`,
      };
    };
    const pause = (error: unknown, extra: Partial<Value> = {}): Partial<Value> => {
      signal.throwIfAborted();
      const info = failure(error);
      return {
        ...observed,
        ...extra,
        error: info,
        route: 'wait',
        waitKind: 'delivery-wait',
        unknownSave: info.code === 'outcomeUnknown' && !extra.navigationOnly,
        prompt: `当前工作未完成：${info.message}。保留已保存文件；请核查原操作后发送“继续核查：具体处理说明”。`,
      };
    };
    const isOutput = (value: Value, resource: ResourceEvidence) => {
      const targets = [settings.reportTarget, settings.processTarget];
      return (
        value.roleResults.some((item) =>
          isDeepStrictEqual(item.result.resource.ref, resource.ref),
        ) ||
        targets.some(
          (target) =>
            target.kind === 'update' && isDeepStrictEqual(target.resource.ref, resource.ref),
        )
      );
    };
    const excludedOutput = (value: Value, resource: ResourceEvidence) =>
      resource.role === 'task-input' ||
      input.graph.materials.some(
        (item) => item.role === 'task-input' && sameEvidence(item, resource),
      ) ||
      isOutput(value, resource);
    const currentResource = (value: Value, resource: ResourceEvidence): ResourceEvidence => {
      const saved = value.roleResults.find((item) =>
        isDeepStrictEqual(item.result.resource.ref, resource.ref),
      )?.result.resource;
      return saved ? { ...resource, basis: saved.basis } : resource;
    };

    const graph = new StateGraph(state)
      .addNode('prepare', async (value): Promise<Partial<Value>> => {
        value = {
          ...value,
          sources: value.sources.filter((source) => !excludedOutput(value, source)),
        };
        observed.sources = value.sources;
        try {
          const snapshots = input.graph.materials.filter((item) => item.role === 'task-input');
          if (snapshots.length > 1)
            throw new OperationError('invalidRequest', '任务输入快照必须唯一。');
          let snapshot: TaskGraphInputSnapshot | undefined;
          if (snapshots[0]) {
            const actual = await read(snapshots[0]);
            if (!completeTextRead(actual))
              throw new OperationError('tooLarge', '任务输入快照没有完整读取。');
            const decoded: unknown = JSON.parse(actual.data);
            if (!snapshotContract.params(decoded))
              throw new OperationError('invalidRequest', '任务输入快照不符合v1/v2 schema。');
            snapshot = decoded as TaskGraphInputSnapshot;
            if (
              snapshot.task.projectId !== projectId ||
              snapshot.sessionId !== sessionId ||
              snapshot.instructionId !== origin ||
              snapshot.entry.ref.source !== 'project' ||
              snapshot.entry.ref.projectId !== projectId
            )
              throw new OperationError('permissionDenied', '快照与当前项目、会话或原指令不符。');
            for (const source of snapshot.sources)
              if (
                'evidence' in source &&
                !input.graph.materials.some((item) => sameEvidence(item, source.evidence))
              )
                throw new OperationError('permissionDenied', '快照材料不属于原受理范围。');
            await custom('read_research_task', { task: snapshot.task });
          }
          let processText = value.processText;
          for (const target of [settings.processTarget, settings.reportTarget])
            if (target.kind === 'update') {
              const before = await read(currentResource(value, target.resource));
              if (!completeTextRead(before))
                throw new OperationError('tooLarge', '更新目标需要完整读取。');
              if (target === settings.processTarget) processText = before.data;
            }
          const catalog = await readCatalog(snapshot);
          for (const prior of settings.prior ?? []) {
            if (prior.ref.source !== 'project' || prior.ref.projectId !== projectId)
              throw new OperationError('permissionDenied', '既有成果必须属于当前项目。');
            const descriptor = await callExecutionControl(peer, 'resources.describe', {
              locator: prior.ref,
            });
            if (!sameEvidence(descriptor, currentResource(value, prior)))
              throw new OperationError('contentChanged', '指定既有成果已变化。');
          }
          for (const source of value.sources) {
            try {
              const descriptor = await callExecutionControl(peer, 'resources.describe', {
                locator: source.ref,
              });
              if (!sameEvidence(descriptor, source))
                throw new OperationError('contentChanged', '原材料已变化。');
            } catch (error) {
              return await pauseSource(
                {
                  ...value,
                  processText,
                  ...(snapshot ? { snapshot } : {}),
                  catalog,
                  failures: [{ resource: source, error: failure(error) }],
                },
                'prepare',
              );
            }
          }
          const prepared = { ...value, processText, ...(snapshot ? { snapshot } : {}), catalog };
          const content = processContent(
            prepared,
            `# 本次文献综合\n\n研究问题：${settings.question}\n约束：${settings.constraints ?? '无附加约束'}\n原指令：${origin}\n来源范围：${JSON.stringify(value.sources)}\n题录条件：${JSON.stringify(catalog)}\n下一步：按原身份实际取材、比较，独立复核要求：${settings.requireIndependentReview}。`,
          );
          const processTarget = settings.processTarget;
          // Let the first consumer read the exact prior before appending to that file.
          const preservePrior =
            processTarget.kind === 'update' &&
            settings.prior?.some((prior) => sameEvidence(prior, processTarget.resource)) &&
            !value.roleResults.some((item) => item.role === 'process');
          return {
            ...(preservePrior
              ? { processText: content, route: 'acquire' }
              : queueSaves(prepared, [{ role: 'process', content }], 'acquire')),
            sources: value.sources,
            ...(snapshot ? { snapshot } : {}),
            catalog,
            error: undefined,
          };
        } catch (error) {
          return pause(error);
        }
      })
      .addNode('acquire', (value, config) => runAgent(value, config, 'acquire'))
      .addNode('synthesize', (value, config) => runAgent(value, config, 'synthesize'))
      .addNode('review', (value, config) => runAgent(value, config, 'review'))
      .addNode('evidence-review', async (value): Promise<Partial<Value>> => {
        if (!evidenceReview) throw new OperationError('unavailable', '当前图未装配证据审核。');
        try {
          const candidates = await evidenceReview.candidates(value.sources, value.contentReads, {
            describe: (locator) => callExecutionControl(peer, 'resources.describe', { locator }),
            read: (request) => callExecutionControl(peer, 'resources.read', request),
            document: (request) => callExecutionControl(peer, 'resources.document', request),
          });
          const reviewText = evidenceReview.html(settings.question, candidates);
          const directory = await custom('mkdir_project_path', {
            operationId: graphArtifactOperation(origin, 'review-directory'),
            path: reviewDirectory,
          });
          if (directory.state !== 'complete')
            throw new OperationError('outcomeUnknown', '原审核目录创建尚未确认，请核查原操作。');
          return {
            ...queueSaves(value, [{ role: 'evidence-review', content: reviewText }], 'wait'),
            reviewCandidates: candidates,
            reviewText,
            waitKind: 'evidence-review-wait',
            error: undefined,
            prompt:
              '请打开 evidence-review.html 审核实际证据，保留或排除材料，点击“保存选择并附加”，检查输入框后发送，继续本次综合。',
          };
        } catch (error) {
          return pause(error);
        }
      })
      .addNode('save', async (value): Promise<Partial<Value>> => {
        try {
          if (!value.pendingSave) throw new OperationError('invalidRequest', '缺少持久保存意图。');
          if (
            evidenceReview &&
            value.pendingSave.role === 'report' &&
            value.pendingSave.kind === 'update' &&
            !value.pendingSave.previousResult
          )
            throw new OperationError(
              'invalidRequest',
              '现有报告可能包含未纳入的依据或人工内容，无法安全合并。本次候选保留，请另起调用选择新报告文件，原报告不会被覆盖。',
            );
          const saved = await saveEffect(value.pendingSave);
          if ('error' in saved) {
            const creation = saved.creation;
            if (creation)
              observed.creations = [
                ...value.creations.filter((item) => item.operationId !== creation.operationId),
                creation,
              ];
            throw new OperationError(saved.error.code, saved.error.message);
          }
          return acceptSave(value, saved.result, saved.creation);
        } catch (error) {
          return {
            ...pause(error),
            ...(value.afterSave === 'wait'
              ? {
                  saveWait: value.saveWait ?? {
                    waitKind: value.waitKind,
                    prompt: value.prompt,
                    ...(value.error ? { error: value.error } : {}),
                  },
                }
              : {}),
          };
        }
      })
      .addNode('deliver', async (value): Promise<Partial<Value>> => {
        try {
          await readCatalog(value.snapshot);
          if (settings.requireIndependentReview)
            return {
              route: 'wait',
              waitKind: 'review-wait',
              prompt:
                '本次明确要求独立复核，尚未实际完成。保留已保存的阶段成果；同一执行自查不能替代，请完成独立复核后另行核查。',
            };
          const facts = evidence(value);
          if (
            evidenceReview &&
            (!value.approvedSources?.length ||
              value.sources.some(
                (source) =>
                  !value.approvedSources.some((approved) => sameEvidence(source, approved)),
              ))
          )
            return { route: 'evidence-review' };
          const missing = value.sources.filter(
            (source) =>
              !facts.contentReads?.some(
                (item) => sameEvidence(item.resource, source) && bodyRead(item),
              ),
          );
          if (!value.sources.length || missing.length) {
            if (value.turns < 12) return { route: 'acquire', phase: 'acquire' };
            throw new OperationError('resourceLimit', '必要正文未取得，已到图迭代上限。');
          }
          if (!value.reviewed) return { route: 'review' };
          if (
            evidenceReview &&
            (!value.reportSelection?.length ||
              value.reportSelection.length !== value.sources.length ||
              value.sources.some(
                (source) =>
                  !value.reportSelection.some((approved) => sameEvidence(approved, source)),
              ))
          )
            return { route: 'synthesize' };
          for (const source of facts.reads)
            await callExecutionControl(peer, 'resources.read', {
              ref: source.ref,
              basis: source.basis,
              encoding: 'base64',
              limit: 1,
            });
          for (const role of description.delivery.roles) {
            const result = value.roleResults.find((item) => item.role === role)?.result;
            if (!result) return { route: role === 'report' ? 'synthesize' : 'acquire' };
            const actual = await read(result.resource);
            if (
              !result.editId ||
              result.association?.state !== 'confirmed' ||
              !completeTextRead(actual) ||
              !actual.data.trim()
            )
              throw new OperationError('unavailable', '成果保存、关联或当前完整读回未确认。');
          }
          if (value.snapshot) {
            const linked = await linkTaskResearchArtifacts(
              peer,
              value.snapshot,
              value.roleResults.filter(
                (item): item is GraphRoleResult & { role: 'report' | 'process' } =>
                  item.role === 'report' || item.role === 'process',
              ),
            );
            if (linked.state !== 'confirmed')
              return pause(new OperationError(linked.error.code, linked.error.message), {
                navigationOnly: true,
              });
          }
          return { route: 'done', error: undefined };
        } catch (error) {
          return pause(error);
        }
      })
      .addNode('wait', async (value): Promise<Partial<Value>> => {
        const rawChoice: unknown = interrupt({ prompt: value.prompt, kind: value.waitKind });
        if (value.waitKind === 'evidence-review-wait' && evidenceReview) {
          try {
            const review = value.roleResults.find(
              (item) => item.role === 'evidence-review',
            )?.result;
            if (!review) throw new OperationError('unavailable', '审核报告尚未确认保存。');
            const { chosen, note } = evidenceReview.choose(
              rawChoice,
              review.resource,
              value.reviewCandidates,
            );
            const actual = await read(review.resource);
            if (!completeTextRead(actual) || actual.data !== value.reviewText)
              throw new OperationError('contentChanged', '审核报告已经变化，请核查原报告。');
            for (const candidate of chosen) {
              const descriptor = await callExecutionControl(peer, 'resources.describe', {
                locator: candidate.resource.ref,
              });
              if (!sameEvidence(descriptor, candidate.resource))
                throw new OperationError('contentChanged', '纳入材料已经变化。');
            }
            const sources = chosen.map((item) => item.resource);
            const contentReads = value.contentReads.filter((item) =>
              sources.some((source) => sameEvidence(item.resource, source)),
            );
            Object.assign(observed, { sources, contentReads });
            const excluded = [
              ...new Set([
                ...value.excluded,
                ...value.sources
                  .filter((item) => !sources.some((source) => sameEvidence(item, source)))
                  .map(sourceKey),
              ]),
            ];
            const decision = `## 人工证据审核\n\n纳入：${chosen.map((item) => item.name).join('、')}\n审核说明：${note}\n审核报告依据：${JSON.stringify(review.resource)}\n纳入依据：${JSON.stringify(sources)}`;
            return {
              ...queueSaves(
                value,
                [
                  {
                    role: 'evidence-selection',
                    content: evidenceReview.html(settings.question, chosen, note),
                  },
                  { role: 'process', content: processContent(value, decision) },
                ],
                'synthesize',
              ),
              sources,
              approvedSources: sources,
              excluded,
              contentReads,
              decisions: [...value.decisions, decision],
              reviewed: false,
              reportSelection: [],
              failures: [],
              error: undefined,
              messages: [
                new RemoveMessage({ id: REMOVE_ALL_MESSAGES }),
                ...value.instructions.map(
                  (instruction) =>
                    new HumanMessage({
                      // Render text separately from the durable instruction's excerpt rehydration.
                      content: [
                        instruction.origin === 'agent'
                          ? `内部Agent派生的流程说明，不是用户的新要求：\n${instruction.text ?? ''}`
                          : (instruction.text ?? ''),
                        ...(instruction.contextItems ?? []).flatMap((item) =>
                          item.comment ? [`附加项的用户批注：${item.comment}`] : [],
                        ),
                      ].join('\n\n'),
                    }),
                ),
                new HumanMessage({
                  content: `研究目标：${settings.question}\n用户已经确认纳入集合。仅使用当前有效来源重新核对并综合；原取材阶段的排除材料不支撑本次结论。审核说明：${note}\n已核查的纳入片段（不代表全文）：${JSON.stringify(chosen)}`,
                }),
              ],
            };
          } catch (error) {
            const info = failure(error);
            return {
              route: 'wait',
              waitKind: 'evidence-review-wait',
              error: info,
              prompt: `${info.message}。原选择与审核报告保留，请核查后从原报告重新附加有效选择并发送。`,
            };
          }
        }
        const choice = rawChoice as {
          action: string;
          source?: string;
          reason: string;
        };
        if (value.waitKind === 'review-wait') return { route: 'wait' };
        if (value.unknownSave) {
          if (value.pendingSave?.kind !== 'create')
            return {
              route: 'wait',
              prompt:
                '原更新保存回执未知，不能重放或用当前同文认定成功。请核查原文件编辑及保存归属，保留候选后另行明确接续。',
            };
          try {
            const pending = value.pendingSave;
            const operationId = pending.operationId;
            const creation = await callExecutionControl(peer, 'resources.creation', {
              projectId,
              operationId,
            });
            const creations = [
              ...value.creations.filter((item) => item.operationId !== operationId),
              creation,
            ];
            observed.creations = creations;
            if (
              creation.state !== 'complete' ||
              !creation.editId ||
              creation.association?.state !== 'confirmed'
            )
              return { creations, route: 'wait' };
            const actual = await read(creation.resource);
            if (!completeTextRead(actual) || actual.data !== pending.content)
              return { creations, route: 'wait' };
            const result: ResourceSaveResult = {
              resource: creation.resource,
              editId: creation.editId,
              association: creation.association,
            };
            return acceptSave(value, result, creation);
          } catch (error) {
            return pause(error);
          }
        }
        if (value.pendingSave)
          return {
            route:
              choice.action === 'continue' &&
              value.error &&
              [
                'permissionDenied',
                'invalidRequest',
                'notFound',
                'tooLarge',
                'contentChanged',
              ].includes(value.error.code)
                ? 'save'
                : 'wait',
          };
        const pending = value.failures.find((item) => sourceKey(item.resource) === choice.source);
        if (
          value.waitKind === 'source-wait' &&
          (!pending || !['exclude', 'retry'].includes(choice.action))
        )
          return { route: 'wait' };
        const decision = `用户普通消息决定：${JSON.stringify(choice)}\n适用原错误：${JSON.stringify(pending ?? value.error)}\n研究影响：${choice.action === 'exclude' ? '明确缩小本次依据范围，该来源不再支撑当前结论，需重新核查比较和覆盖局限。' : '核查原身份后继续，不替换来源或盲重放保存。'}`;
        try {
          const processResource =
            value.roleResults.find((item) => item.role === 'process')?.result.resource ??
            (settings.processTarget.kind === 'update'
              ? settings.processTarget.resource
              : undefined);
          if (processResource) {
            const actual = await read(processResource);
            if (!completeTextRead(actual))
              throw new OperationError('tooLarge', '继续前需要完整读取原过程。');
            value = { ...value, processText: actual.data };
          }
          const excluded =
            choice.action === 'exclude' && choice.source
              ? [...value.excluded, choice.source]
              : value.excluded;
          const sources =
            choice.action === 'exclude'
              ? value.sources.filter((source) => sourceKey(source) !== choice.source)
              : value.sources;
          const contentReads = value.contentReads.filter(
            (item) => !excluded.includes(sourceKey(item.resource)),
          );
          return {
            ...queueSaves(
              value,
              [{ role: 'process', content: processContent(value, decision) }],
              value.navigationOnly
                ? 'deliver'
                : value.waitKind === 'source-wait'
                  ? value.sourceResume
                  : 'prepare',
            ),
            excluded,
            sources,
            contentReads,
            failures: [],
            decisions: [...value.decisions, decision],
            handledFailures: [
              ...value.handledFailures,
              ...value.failures
                .filter((item) => sourceKey(item.resource) === choice.source)
                .flatMap((item) => (item.toolCallId ? [item.toolCallId] : [])),
            ],
            error: undefined,
            reviewed: value.navigationOnly ? value.reviewed : false,
            ...(evidenceReview && choice.action === 'exclude' ? { approvedSources: [] } : {}),
          };
        } catch (error) {
          return pause(error);
        }
      })
      .addEdge(START, 'prepare');

    const allowed = [
      'prepare',
      'acquire',
      'synthesize',
      'review',
      'evidence-review',
      'save',
      'deliver',
      'wait',
      'done',
    ] as const;
    for (const node of [
      'prepare',
      'acquire',
      'synthesize',
      'review',
      'evidence-review',
      'save',
      'deliver',
      'wait',
    ] as const)
      graph.addConditionalEdges(
        node,
        (value) =>
          value.route === 'done' ? END : (value.route as Exclude<(typeof allowed)[number], 'done'>),
        [
          'prepare',
          'acquire',
          'synthesize',
          'review',
          'evidence-review',
          'save',
          'deliver',
          'wait',
          END,
        ],
      );
    const compiled = graph.compile({ checkpointer });
    const config = {
      configurable: { thread_id: input.attemptId },
      durability: 'sync' as const,
      signal,
      callbacks: [],
      recursionLimit: 100,
    };

    async function runAgent(
      value: Value,
      nodeConfig: Parameters<typeof agent.invoke>[1],
      phase: Phase,
    ): Promise<Partial<Value>> {
      if (value.turns >= 12)
        return {
          route: 'done',
          error: { code: 'resourceLimit', message: '已到12次业务节点迭代上限，保留部分成果。' },
        };
      value = {
        ...value,
        sources: value.sources.filter((source) => !excludedOutput(value, source)),
      };
      let current = value;
      let consumerPending = false;
      try {
        const catalog = await readCatalog(value.snapshot);
        const target = (target: typeof settings.processTarget) =>
          target.kind === 'update'
            ? { ...target, resource: currentResource(value, target.resource) }
            : target;
        const currentSettings = {
          ...settings,
          reportTarget: target(settings.reportTarget),
          processTarget: target(settings.processTarget),
          prior: settings.prior?.map((prior) => currentResource(value, prior)),
        };
        let calls = collectContentReads(value.messages).toolCalls;
        consumerPending = true;
        const actual = await agent.invoke(value, nodeConfig, {
          tools:
            evidenceReview && value.approvedSources?.length
              ? synthesisTools.filter((name) =>
                  ['read_context_resource', 'read_context_document'].includes(name),
                )
              : synthesisTools,
          responseFormat: {
            name: nodeOutputName,
            schema: z.toJSONSchema(nodeOutput, { target: 'draft-7' }),
          },
          materials: [
            ...value.sources,
            ...(evidenceReview && value.approvedSources?.length
              ? []
              : input.graph.materials.filter((item) => item.role === 'task-input')),
          ],
          systemPrompt: `${nodeGuidance[phase]}\n本次目标及明确旧成果：${JSON.stringify(currentSettings)}\n成果引用仅随本图实际保存回执推进；按此处当前ref与basis读取，不重用历史消息中的旧basis。\n当前有效来源：${JSON.stringify(value.sources)}\n题录及附件条件：${JSON.stringify(evidenceReview && value.approvedSources?.length ? [] : catalog)}\n已保存角色：${JSON.stringify(value.roleResults)}\n明确用户决定${evidenceReview ? '（以最近一次审核集合为准）' : ''}：${JSON.stringify(value.decisions)}\n当前职责：${phase}`,
          prepareToolResult(name, args, result) {
            if (++calls > 96)
              throw new OperationError(
                'resourceLimit',
                '已到96次工具调用上限，保存部分成果后停止。',
              );
            if (
              evidenceReview &&
              args.ref &&
              ['read_context_resource', 'read_context_document'].includes(name)
            ) {
              const resource = { ref: args.ref, basis: args.basis } as ResourceEvidence;
              const output = value.roleResults.find((item) =>
                isDeepStrictEqual(item.result.resource.ref, resource.ref),
              );
              const staleOutput =
                value.approvedSources?.length &&
                excludedOutput(value, resource) &&
                !(
                  output?.role === 'evidence-selection' ||
                  (output?.role === 'report' &&
                    value.reportSelection?.length &&
                    value.reportSelection.length === value.sources.length &&
                    value.sources.every((source) =>
                      value.reportSelection.some((approved) => sameEvidence(source, approved)),
                    ))
                );
              if (value.excluded.includes(sourceKey(resource)) || staleOutput)
                return JSON.stringify({
                  error: {
                    code: 'permissionDenied',
                    message: '该材料包含未纳入的旧证据，不能作为本次综合依据。',
                  },
                });
            }
            return prepareSynthesisToolResult(name, args, result);
          },
        });
        consumerPending = false;
        const collected = collectContentReads(actual.messages);
        const contentReads = collected.contentReads.filter(
          (item) =>
            !excludedOutput(value, item.resource) &&
            !value.excluded.includes(sourceKey(item.resource)),
        );
        if (evidenceReview)
          for (const prior of value.contentReads)
            if (
              !contentReads.some(
                (item) =>
                  sameEvidence(item.resource, prior.resource) &&
                  isDeepStrictEqual(item.content, prior.content),
              )
            )
              contentReads.push(prior);
        const sources = [...value.sources];
        for (const item of contentReads)
          if (bodyRead(item) && !sources.some((source) => sameEvidence(source, item.resource)))
            sources.push(item.resource);
        current = {
          ...value,
          ...actual,
          sources,
          contentReads,
          turns: value.turns + 1,
          phase,
          reviewed: phase === 'review',
          failures: collected.failures.filter(
            (item) =>
              !isOutput(value, item.resource) &&
              !value.excluded.includes(sourceKey(item.resource)) &&
              (!item.toolCallId || !value.handledFailures.includes(item.toolCallId)),
          ),
        };
        Object.assign(observed, { contentReads, sources });
        if (current.failures.length) {
          return await pauseSource(current);
        }
        let output: unknown;
        try {
          output = readStructuredResult(actual, nodeOutputName);
        } catch {
          // An incomplete response is corrected through a new consumer with normal instruction ACKs.
        }
        const parsed = nodeOutput.safeParse(output);
        if (!parsed.success) {
          if (value.outputCorrection)
            throw new OperationError(
              'invalidRequest',
              '节点没有返回可保存的研究过程和明确下一步。',
            );
          return {
            ...current,
            outputCorrection: true,
            route: phase,
            messages: [
              ...actual.messages,
              new HumanMessage({
                name: 'ScholoomStructuredOutput',
                content: `系统格式校验：本职责尚未交付符合schema的结果。这是执行器的格式反馈，不是新的用户指令或决定。请调用${nodeOutputName}提交完整结构化结果；不得以普通总结代替，不重放已经完成的领域操作。`,
              }),
            ],
          };
        }
        const newReads = unrecordedReads(value, contentReads);
        const content = processContent(
          current,
          `## ${phase}\n\n${parsed.data.process}${newReads.length ? `\n\n新增读取范围：${JSON.stringify(newReads)}` : ''}${current.failures.length ? `\n来源错误：${JSON.stringify(current.failures)}` : ''}`,
        );
        let route: string = parsed.data.next;
        if (phase === 'acquire' && ['review', 'deliver'].includes(route)) route = 'synthesize';
        if (phase === 'synthesize' && route === 'deliver') route = 'review';
        const needsReview =
          evidenceReview &&
          route !== 'wait' &&
          route !== 'acquire' &&
          (!value.approvedSources?.length ||
            current.sources.some(
              (source) => !value.approvedSources.some((approved) => sameEvidence(approved, source)),
            ));
        if (needsReview) route = 'evidence-review';
        return {
          ...current,
          processReads: [...(value.processReads ?? []), ...newReads],
          outputCorrection: false,
          ...queueSaves(
            current,
            [
              { role: 'process', content },
              ...(parsed.data.report && !needsReview
                ? [{ role: 'report' as const, content: parsed.data.report }]
                : []),
            ],
            route,
          ),
          ...(route === 'wait'
            ? {
                waitKind: 'decision-wait',
                prompt:
                  parsed.data.prompt ?? '请明确本次研究目标或材料范围后发送“继续核查：具体决定”。',
              }
            : {}),
          error: undefined,
        };
      } catch (error) {
        if (
          ['resourceLimit', 'contentChanged', 'permissionDenied', 'unavailable'].includes(
            failure(error).code,
          )
        ) {
          const child = await checkpointer?.getTuple(nodeConfig);
          const messages = child?.checkpoint.channel_values.messages as
            | AgentState['messages']
            | undefined;
          if (messages) {
            const collected = collectContentReads(messages);
            const contentReads = collected.contentReads.filter(
              (item) =>
                !excludedOutput(value, item.resource) &&
                !value.excluded.includes(sourceKey(item.resource)),
            );
            observed.contentReads = contentReads;
            const sources = [...current.sources];
            for (const item of contentReads)
              if (bodyRead(item) && !sources.some((source) => sameEvidence(source, item.resource)))
                sources.push(item.resource);
            observed.sources = sources;
            current = {
              ...current,
              contentReads,
              sources,
              failures: collected.failures.filter(
                (item) =>
                  !isOutput(value, item.resource) &&
                  !value.excluded.includes(sourceKey(item.resource)) &&
                  (!item.toolCallId || !value.handledFailures.includes(item.toolCallId)),
              ),
            };
            if (current.failures.length) {
              if (consumerPending) {
                const channels = child?.checkpoint.channel_values;
                if (
                  channels?.instructionRunId !== input.attemptId ||
                  !Array.isArray(channels.instructionIds) ||
                  !Array.isArray(channels.instructions)
                )
                  throw error;
                await checkpointer?.confirmLatest(nodeConfig);
                current = {
                  ...current,
                  messages,
                  instructionRunId: channels.instructionRunId,
                  instructionIds: channels.instructionIds as string[],
                  instructions: channels.instructions as AgentState['instructions'],
                };
              }
              return pauseSource(current);
            }
          }
          if (!consumerPending && failure(error).code === 'resourceLimit')
            return { ...current, ...observed, route: 'done', error: failure(error) };
        }
        // Preserve the original task/root until the shared consumer returns complete channels.
        if (consumerPending) throw error;
        return { ...current, ...pause(error) };
      }
    }

    let finished: { done: true; graph: GraphProgress } | undefined;
    return {
      'execution.next': async () => {
        if (finished) return finished;
        let error: ErrorInfo | undefined;
        try {
          const before = await compiled.getState(config);
          const messages = (input.instructions ?? []).map(
            (item) =>
              new HumanMessage({
                id: item.instructionId,
                content:
                  item.origin === 'agent'
                    ? `内部Agent派生的流程说明，不是用户的新要求：\n${item.text ?? ''}`
                    : (item.text ?? ''),
              }),
          );
          if (input.input) {
            const instructions = new Map<string, AgentState['instructions'][number]>(
              [...(before.values.instructions ?? []), ...(input.instructions ?? [])].map((item) => [
                item.instructionId,
                item,
              ]),
            );
            await checkpointer.bindGraph(config, {
              instructionIds: [...instructions.keys()],
              graphResume: input.input,
            });
            const waiting = before.tasks.flatMap((task) => task.interrupts ?? []);
            await compiled.invoke(
              waiting.some((item) => item.id === input.input?.waitId)
                ? new Command({
                    resume: { [input.input.waitId]: input.input.value },
                    update: {
                      instructions: [...instructions.values()],
                      messages,
                    },
                  })
                : null,
              config,
            );
          } else
            await compiled.invoke(
              before.createdAt
                ? null
                : {
                    messages,
                    instructionIds: input.instructionIds ?? [],
                    instructionRunId: input.attemptId,
                    instructions: input.instructions ?? [],
                    sources: input.graph.materials.filter((item) => item.role !== 'task-input'),
                    contentReads: [],
                    processReads: [],
                    roleResults: [],
                    creations: [],
                    processText: '',
                    reportText: '',
                    catalog: [],
                    failures: [],
                    excluded: [],
                    decisions: [],
                    handledFailures: [],
                    turns: 0,
                    reviewed: false,
                    phase: 'acquire',
                    route: 'prepare',
                    navigationOnly: false,
                    unknownSave: false,
                    saveQueue: [],
                  },
              config,
            );
        } catch (caught) {
          signal.throwIfAborted();
          error = failure(caught);
        }
        const current = await compiled.getState(config);
        const value = current.values as Value;
        const actualEvidence = evidence(value);
        const pending = current.tasks.flatMap((task) => task.interrupts ?? [])[0];
        let progress: GraphProgress;
        if (error)
          progress = {
            kind: 'graph.failed',
            attemptId: input.attemptId,
            error,
            evidence: actualEvidence,
          };
        else if (pending?.id) {
          const wait: GraphWait = {
            attemptId: input.attemptId,
            waitId: pending.id,
            nodeKey: value.waitKind,
            inputSchemaRef:
              value.waitKind === 'evidence-review-wait' ? 'evidenceSelection' : 'decision',
            prompt: value.prompt,
            checkpointRef: input.checkpointRef ?? input.attemptId,
          };
          await checkpointer.bindGraph(config, { graphWait: wait });
          progress = { kind: 'graph.waiting', wait, evidence: actualEvidence };
        } else if (value.error || value.route !== 'done')
          progress = {
            kind: 'graph.failed',
            attemptId: input.attemptId,
            error: value.error ?? { code: 'unavailable', message: '综合图尚未完成。' },
            evidence: actualEvidence,
          };
        else
          progress = {
            kind: 'graph.completed',
            attemptId: input.attemptId,
            evidence: actualEvidence,
          };
        finished = { done: true, graph: progress };
        return finished;
      },
    };
  };
  return {
    definition: description.definition,
    resume: (wait, messages) =>
      wait.nodeKey === 'evidence-review-wait'
        ? evidenceReview?.resume(wait, messages)
        : resumeSynthesis(wait, messages),
    create,
  };
}

export const projectLiteratureSynthesisFactory = createSynthesisFactory(projectLiteratureSynthesis);
