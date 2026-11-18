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
  type FileChangesResult,
  type FileEdit,
  fileChangeOperations,
  type TaskGraphInputSnapshot,
  taskGraphInputSnapshotSchema,
} from '@scholoom/protocol/projects';
import type { ResearchGraph } from '@scholoom/protocol/research';
import type {
  ExecutionResourcePort,
  ResourceCreationOutputs,
  ResourceEvidence,
  ResourceOutputs,
  ResourceSaveResult,
} from '@scholoom/protocol/resources';
import {
  assessReviewResponsePlan,
  completeTextRead,
  graphArtifactOperation,
  type ReviewResponseDecision,
  type ReviewResponseEvidence,
  type ReviewResponsePlan,
} from '@scholoom/research/node';
import { z } from 'zod';
import type { GraphRoleSaveIntent, saveGraphRole } from '../role-save.js';
import { linkTaskResearchArtifacts } from '../task-navigation.js';
import {
  parseReviewSelection,
  reviewResponseConfigSchema,
  reviewResponseGraphId,
  sameEvidence,
} from './config.js';
import {
  analysisSchema,
  atomizationSchema,
  decisionOutput,
  decisionSchema,
  reviewNodeGuidance,
  workboardSchema,
} from './node-guidance.js';
import { includeDependentRows, readPriorPlan, reusePriorPlan } from './prior-plan.js';

const replySchema = z
  .object({
    messageId: z.string().min(1),
    instructionId: z.string().min(1),
    text: z.string().trim().min(1).max(8192),
  })
  .strict();
type Reply = z.infer<typeof replySchema>;
type WaitKind =
  | 'language'
  | 'coverage'
  | 'source'
  | 'capacity'
  | 'problem'
  | 'save'
  | 'coverage-accepted'
  | 'plan'
  | 'delivery'
  | 'plan-accepted';
type SaveStage = WaitKind | 'analysis';
type Pending = GraphRoleSaveIntent & { role: 'process' | 'report' };
type Receipt = NonNullable<ReviewResponseEvidence['decisionReceipts']>[number];
const snapshotContract = compileContract({ params: taskGraphInputSnapshotSchema, result: true });
const changeContract = compileContract(fileChangeOperations['files.changes']);
const editContract = compileContract(fileChangeOperations['files.edit']);

export const reviewResponsePlanning: ResearchGraph = {
  definition: {
    graphId: reviewResponseGraphId,
    version: '1',
    stateFormatVersion: '1',
    requiresModel: true,
    configSchema: reviewResponseConfigSchema,
    waitSchemas: { message: z.toJSONSchema(replySchema, { target: 'draft-7' }) },
  },
  name: '评审意见整理与覆盖核查',
  description: '核对稿件与评审原文，确认语言与完整覆盖，生成工作板并等待计划接受。',
  source: 'Scholoom',
  purpose: 'research',
  resources: ['manuscript-analysis', 'comment-atomization', 'workboard-planning'].map(
    (nodeKey) => ({
      nodeKey,
      resourceId: nodeKey,
      source: 'packages/research/workflows/review-response',
    }),
  ),
  delivery: { roles: ['process', 'report'], inputReadMode: 'content-ranges' },
};

function emptyAnalysis(
  plan: Pick<ReviewResponsePlan, 'schemaVersion' | 'goal' | 'inputs' | 'language' | 'decisions'>,
): ReviewResponsePlan {
  return {
    ...plan,
    structure: { complete: false, summary: '等待按当前材料核查稿件。', sections: [] },
    threads: [],
    atomics: [],
    relations: [],
    coverage: { semanticReviewed: false, findings: ['当前映射尚待核查。'], exclusions: [] },
    workboard: [],
    blockers: [],
    nextActions: ['确认当前输入及语言。'],
  };
}
function report(
  plan: ReviewResponsePlan,
  kind: SaveStage,
  reads: readonly ResourceOutputs['resources.read'][],
) {
  const metrics = assessReviewResponsePlan(plan, {
    projectId: plan.inputs[0]?.resource.ref.projectId ?? '',
    reads,
  }).coverage;
  const diagnostic = metrics
    ? `字符诊断：${metrics.covered}/${metrics.total} Unicode字符（含空白）=${metrics.percent}%；排除重复后${metrics.nonDuplicatePercent}%。30%/50%仅为诊断分段，不替代语义覆盖。`
    : '字符诊断待核。';
  const board = plan.workboard
    .map(
      (item) => `### ${item.commentId}（${item.state}）
优先级：${item.priority}；理由：${item.rationale}
目标：${item.targets.join('、') || item.unresolvedTarget}；主张／章节：${item.claimOrSection}
已有证据：${item.existingEvidence.map((span) => `${span.sourceId}: ${span.quote}`).join('；') || '无'}
缺口：${item.evidenceGap}
依赖：${item.dependencies.join('、') || '无'}；需确认：${item.confirmationNeeded}
下一步：${item.nextAction}`,
    )
    .join('\n\n');
  return `${diagnostic}\n\n# 评审意见整理候选\n\n阶段：${kind === 'language' ? '语言与输入确认' : kind === 'coverage' ? '覆盖确认' : kind === 'analysis' ? '稿件理解已保存，意见映射尚未完成' : kind === 'plan' ? '计划确认' : kind === 'plan-accepted' ? '计划已接受' : '覆盖已接受，待继续规划'}\n\n目标：${plan.goal}\n\n工作语言：${plan.language.working}；稿件语言：${plan.language.manuscript}\n\n## 当前输入\n${plan.inputs.map((item) => `- ${item.id}（${item.kind}）`).join('\n')}\n\n## 稿件理解\n${plan.structure.summary}\n\n## 原线程\n${plan.threads.map((thread) => `### ${thread.reviewer} ${thread.label}\n${thread.originalText}`).join('\n\n')}\n\n## 原子意见与来源\n${plan.atomics
    .map(
      (atomic) =>
        `### ${atomic.id}\n${atomic.request}\n${plan.relations
          .filter((relation) => relation.commentId === atomic.id)
          .map(
            (relation) =>
              `- ${relation.threadId}：${relation.source.quote}\n  理由：${relation.reason}`,
          )
          .join('\n')}`,
    )
    .join(
      '\n\n',
    )}\n\n## 覆盖核查\n${plan.coverage.findings.join('\n') || '语义候选已核查，仍须真实用户确认。'}\n${plan.coverage.exclusions.map((item) => `- 排除：${item.source.quote}；${item.reason}`).join('\n')}\n\n## 修订工作板\n${board || '尚未生成。'}\n\n## 阻塞与可推进事项\n${plan.blockers.map((item) => `- ${item.commentId ?? '全局'}：${item.reason}；${item.nextAction}`).join('\n')}\n\n## 后续要求\n${plan.nextActions.join('\n')}\n\n${kind === 'plan-accepted' ? '计划接受已保存；不授权正文修改、实验或回复执行。' : '请审阅完整候选；浏览或含糊继续不算接受，接受计划仅限规划。'}\n`;
}

/** A bounded C1 slice; durable recovery and product registration remain separate. */
export function createReviewResponseFactory(saveRole: typeof saveGraphRole): GraphFactory {
  return {
    definition: reviewResponsePlanning.definition,
    validateInput: parseReviewSelection,
    artifactReconciliation: 'explicit',
    resume(wait, messages) {
      if (wait.nodeKey === 'plan-accepted') return undefined;
      const message = messages.find(
        (item) => item.origin !== 'agent' && item.text.trim() && item.text.length <= 8192,
      );
      return message
        ? {
            value: {
              messageId: message.id,
              instructionId: message.instructionId,
              text: message.text,
            },
            instructionIds: [message.id],
          }
        : undefined;
    },
    create(input, { peer, signal, checkpointer, agent }) {
      if (!checkpointer || !input.originInstructionId || input.graph.workDomain.kind !== 'project')
        throw new OperationError('invalidRequest', '评审图需要项目、原指令及持久checkpoint。');
      const settings = parseReviewSelection(input.graph);
      const projectId = input.graph.workDomain.projectId;
      const root = Annotation.Root({
        ...MessagesAnnotation.spec,
        instructionIds: Annotation<string[]>(),
        instructionRunId: Annotation<string>(),
        instructions: Annotation<AgentState['instructions']>(),
        graphResume: Annotation<GraphResumeInput>(),
        graphWait: Annotation<GraphWait>(),
        instructionStart: Annotation<number>(),
        plan: Annotation<ReviewResponsePlan>(),
        reads: Annotation<ResourceOutputs['resources.read'][]>(),
        receipts: Annotation<Receipt[]>(),
        roleResults: Annotation<GraphRoleResult[]>(),
        taskSnapshot: Annotation<TaskGraphInputSnapshot | undefined>(),
        taskRead: Annotation<ResourceOutputs['resources.read'] | undefined>(),
        priorRead: Annotation<GraphContentRead | undefined>(),
        priorPlan: Annotation<ReviewResponsePlan | undefined>(),
        sourceResume: Annotation<
          | 'language'
          | 'coverage'
          | 'plan'
          | 'analyze'
          | 'atomize'
          | 'workboard'
          | 'save'
          | undefined
        >(),
        refreshRows: Annotation<string[] | undefined>(),
        reuseBoard: Annotation<boolean | undefined>(),
        newSupplements: Annotation<string[] | undefined>(),
        creations: Annotation<ResourceCreationOutputs['resources.create'][]>(),
        pending: Annotation<Pending[]>(),
        afterSave: Annotation<SaveStage>(),
        route: Annotation<string>(),
        waitKind: Annotation<WaitKind>(),
        prompt: Annotation<string>(),
        reply: Annotation<Reply | undefined>(),
        error: Annotation<ErrorInfo | undefined>(),
      });
      type Value = typeof root.State;
      const resources: Pick<ExecutionResourcePort, 'read' | 'save' | 'create' | 'creation'> = {
        read: (request) => callExecutionControl(peer, 'resources.read', request),
        save: (request) => callExecutionControl(peer, 'resources.save', request),
        create: (request) => callExecutionControl(peer, 'resources.create', request),
        creation: async ({ operationId }) => {
          const { creation } = await callExecutionControl(peer, 'resources.verifySave', {
            operationId,
          });
          if (!creation) throw new OperationError('outcomeUnknown', '原创建回执尚未核清。');
          return creation;
        },
      };
      const read = (resource: ResourceEvidence) =>
        resources.read({
          ref: resource.ref,
          basis: resource.basis,
          encoding: 'utf8',
          limit: 262144,
        });
      const checkPriorVersion = async () => {
        if (settings.prior) {
          const actual = await callExecutionControl(peer, 'resources.describe', {
            locator: settings.prior.ref,
          });
          if (!sameEvidence(settings.prior, actual))
            throw new OperationError('contentChanged', '原计划版本已变化，请核查接续依据。');
        }
      };
      const readInputs = async (plan: ReviewResponsePlan) => {
        await checkPriorVersion();
        const reads: ResourceOutputs['resources.read'][] = [];
        for (const source of plan.inputs) {
          const actual = await read(source.resource);
          if (
            !sameEvidence(source.resource, actual) ||
            !completeTextRead(actual) ||
            !actual.data.trim()
          )
            throw new OperationError('unavailable', `来源 ${source.id} 未完整读取。`);
          reads.push(actual);
        }
        if (JSON.stringify(reads).length > 262144)
          throw new OperationError('tooLarge', '本次原文合计超过有界取材范围，请缩小来源。');
        return reads;
      };
      const pause = (error: unknown, kind: WaitKind = 'problem'): Partial<Value> => ({
        route: 'wait',
        waitKind: failure(error).code === 'tooLarge' ? 'capacity' : kind,
        prompt: `${failure(error).message} 请说明要核查、调整或排除的来源；未核清不推进。`,
        error: failure(error),
        reads: [],
        messages: [new RemoveMessage({ id: REMOVE_ALL_MESSAGES })],
      });
      const question = (kind: WaitKind) =>
        kind === 'language'
          ? '请明确确认当前稿件、意见范围及工作／稿件语言，或说明需要调整的内容。'
          : kind === 'coverage'
            ? '请审阅已保存的完整原线程、原子意见及全部来源关系，明确接受完整覆盖候选，或说明遗漏与调整。'
            : kind === 'plan'
              ? '请审阅已保存的完整工作板，明确接受当前完整计划，或说明调整；接受仅限规划，不授权正文、实验或回复执行。'
              : '计划接受已保存；本片到此为止，未授权正文、实验或回复执行，保存恢复及材料接续尚待验证。';
      const freeze = (value: Value, kind: SaveStage): Partial<Value> => {
        const bodies = [
          { role: 'process' as const, content: JSON.stringify(value.plan, null, 2) },
          { role: 'report' as const, content: report(value.plan, kind, value.reads) },
        ];
        if (bodies.some((body) => body.content.length > 262144))
          throw new OperationError(
            'tooLarge',
            '完整候选超过可保存／读回范围，保留候选并缩小范围。',
          );
        const pending: Pending[] = bodies.map(({ role, content }) => {
          const previous = value.roleResults.find((result) => result.role === role)?.result;
          const target = role === 'process' ? settings.processTarget : settings.reportTarget;
          return previous
            ? { role, content, kind: 'update', before: previous.resource, previousResult: previous }
            : target.kind === 'update'
              ? { role, content, kind: 'update', before: target.resource }
              : {
                  role,
                  content,
                  kind: 'create',
                  path: target.path,
                  operationId: graphArtifactOperation(input.originInstructionId ?? '', role),
                };
        });
        return { pending, afterSave: kind, route: 'save', error: undefined };
      };
      const effect = task(
        { name: 'save-review-response-role', retry: { maxAttempts: 1 } },
        (pending: Pending) => saveRole({ projectId, signal, resources }, pending),
      );
      const verifySaved = async ({ resource: { ref, basis }, editId }: ResourceSaveResult) => {
        if (!editId || ref.source !== 'project')
          throw new OperationError('outcomeUnknown', '原保存缺少可核查的项目修改回执。');
        const proof = await callExecutionControl(peer, 'resources.verifySave', {
          resource: { ref, basis },
          editId,
        });
        if (proof.saved !== 'confirmed' || !proof.associated)
          throw new OperationError('outcomeUnknown', '原保存或执行关联尚未核清，不重放保存。');
      };
      const acceptSaved = async (
        value: Value,
        result: ResourceSaveResult,
        creation?: ResourceCreationOutputs['resources.create'],
      ): Promise<Partial<Value>> => {
        const pending = value.pending[0];
        if (!pending) throw new OperationError('invalidRequest', '没有原保存候选可核查。');
        const roleResults = [
          ...value.roleResults.filter((item) => item.role !== pending.role),
          { role: pending.role, result },
        ];
        const creations = creation ? [...value.creations, creation] : value.creations;
        try {
          const actual = await read(result.resource);
          if (!completeTextRead(actual) || actual.data !== pending.content || !result.editId)
            throw new OperationError(
              'outcomeUnknown',
              '文件或原修改回执尚未完整核清，不重放保存。',
            );
          await verifySaved(result);
          if (result.association && result.association.state !== 'confirmed')
            roleResults[roleResults.length - 1] = {
              role: pending.role,
              result: { ...result, association: { ...result.association, state: 'confirmed' } },
            };
          return { roleResults, creations, pending: value.pending.slice(1), route: 'save' };
        } catch (error) {
          return { roleResults, creations, ...pause(error, 'save') };
        }
      };
      const outputContracts = {
        analysis: compileContract({ params: analysisSchema, result: true }),
        atomization: compileContract({ params: atomizationSchema, result: true }),
        workboard: compileContract({ params: workboardSchema, result: true }),
      };
      const invoke = async (
        value: Value,
        config: Parameters<typeof agent.invoke>[1],
        phase: 'analysis' | 'atomization' | 'workboard' | 'decision',
        payload: object,
      ) => {
        const text = JSON.stringify(payload);
        if (text.length > 262144)
          throw new OperationError('tooLarge', '节点材料超过有界上下文，请缩小范围。');
        const active =
          phase === 'decision'
            ? value.instructions.filter((item) => item.instructionId === value.reply?.instructionId)
            : value.instructions.slice(value.instructionStart);
        const actual = await agent.invoke(
          {
            messages: [new HumanMessage({ content: text })],
            instructionIds: value.instructionIds,
            instructionRunId: value.instructionRunId,
            instructions: active,
          },
          config,
          {
            tools: [],
            systemPrompt: await reviewNodeGuidance(phase),
            materials:
              phase === 'decision' && !['coverage', 'language', 'plan'].includes(value.waitKind)
                ? []
                : [
                    ...value.plan.inputs.map((source) => source.resource),
                    ...(settings.prior ? [settings.prior] : []),
                  ],
            responseFormat: {
              name: `review_response_${phase}`,
              schema:
                phase === 'decision'
                  ? decisionSchema
                  : phase === 'analysis'
                    ? analysisSchema
                    : phase === 'workboard'
                      ? workboardSchema
                      : atomizationSchema,
            },
          },
        );
        return {
          output: readStructuredResult(actual, `review_response_${phase}`),
          channels: {
            instructionIds: actual.instructionIds,
            instructionRunId: actual.instructionRunId,
            instructions: [
              ...new Map(
                [...value.instructions, ...actual.instructions].map((item) => [
                  item.instructionId,
                  item,
                ]),
              ).values(),
            ],
            messages: [new RemoveMessage({ id: REMOVE_ALL_MESSAGES })],
          },
        };
      };
      const run = async (
        value: Value,
        config: Parameters<typeof agent.invoke>[1],
        phase: 'analysis' | 'atomization' | 'workboard',
      ): Promise<Partial<Value>> => {
        let plan = value.plan;
        try {
          let reads: Value['reads'];
          try {
            reads = await readInputs(plan);
          } catch (error) {
            return {
              ...pause(error, 'source'),
              sourceResume:
                phase === 'analysis' ? 'analyze' : phase === 'atomization' ? 'atomize' : phase,
            };
          }
          if (
            phase === 'workboard' &&
            !assessReviewResponsePlan(plan, {
              projectId,
              reads,
              decisionReceipts: value.receipts,
            }).accepted.coverage
          )
            throw new OperationError('invalidRequest', '完整覆盖尚未确认，不能生成工作板。');
          const sources = plan.inputs.map((source, index) => ({
            ...source,
            data: reads[index]?.data,
          }));
          const result = await invoke(value, config, phase, {
            goal: plan.goal,
            language: plan.language,
            sources,
            notes: (plan.constraints ?? [])
              .filter((item) => phase === 'workboard' || item.scope !== 'plan')
              .map((item) => item.text),
            ...(phase === 'atomization' ? { structure: plan.structure } : {}),
            ...(phase === 'workboard'
              ? { candidate: (({ decisions: _history, ...current }) => current)(plan) }
              : {}),
          });
          if (!outputContracts[phase].params(result.output))
            throw new OperationError('invalidRequest', '节点结果越界或不符合本职责schema。');
          const previous = plan;
          const { requestedChanges, ...changes } = result.output as Partial<
            Pick<
              ReviewResponsePlan,
              | 'structure'
              | 'threads'
              | 'atomics'
              | 'relations'
              | 'coverage'
              | 'workboard'
              | 'blockers'
              | 'nextActions'
            >
          > & { requestedChanges?: string[] };
          plan = {
            ...plan,
            ...changes,
            ...(phase === 'workboard' ? {} : { workboard: [] }),
          };
          if (
            phase === 'workboard' &&
            previous.workboard.length &&
            value.newSupplements !== undefined
          ) {
            if (
              plan.workboard.some(
                (row) => !previous.workboard.some((old) => old.commentId === row.commentId),
              ) ||
              requestedChanges?.some(
                (id) => !previous.workboard.some((row) => row.commentId === id),
              )
            )
              throw new OperationError('invalidRequest', '工作板结果包含不在当前计划中的条目。');
            const changed = includeDependentRows(
              previous,
              new Set([
                ...(value.refreshRows ?? []),
                ...(requestedChanges ?? []),
                ...plan.workboard
                  .filter((row) =>
                    row.existingEvidence.some((span) =>
                      value.newSupplements?.includes(span.sourceId),
                    ),
                  )
                  .map((row) => row.commentId),
              ]),
            );
            const updates = new Map(
              plan.workboard
                .filter((row) => changed.has(row.commentId))
                .map((row) => [row.commentId, row]),
            );
            if ([...changed].some((id) => !updates.has(id)))
              throw new OperationError('invalidRequest', '工作板结果缺少受影响的条目。');
            plan.workboard = previous.workboard.map((row) => updates.get(row.commentId) ?? row);
            plan.blockers = [
              ...previous.blockers.filter(
                (item) => !item.commentId || !updates.has(item.commentId),
              ),
              ...plan.blockers.filter((item) => item.commentId && updates.has(item.commentId)),
            ];
            plan.nextActions = updates.size
              ? plan.workboard.map((row) => row.nextAction)
              : previous.nextActions;
          }
          if (
            phase === 'workboard' &&
            (!plan.workboard.length || plan.workboard.length !== plan.atomics.length)
          )
            throw new OperationError('invalidRequest', '工作板必须覆盖当前全部原子意见。');
          if (JSON.stringify(plan, null, 2).length > 262144)
            return {
              ...result.channels,
              plan,
              ...pause(new OperationError('tooLarge', '完整候选超出保存范围。')),
            };
          const checks = assessReviewResponsePlan(plan, {
            projectId,
            reads,
            decisionReceipts: value.receipts,
          });
          const issues =
            phase === 'analysis'
              ? checks.issues.filter(
                  (item) =>
                    !item.path.startsWith('threads') &&
                    !item.path.startsWith('atomics') &&
                    !item.path.startsWith('relations'),
                )
              : checks.issues;
          if (issues.length)
            throw new OperationError(
              'invalidRequest',
              `领域核查未通过：${issues
                .map((item) => `${item.code}:${item.path}`)
                .join('；')
                .slice(0, 300)}`,
            );
          const next = { ...value, ...result.channels, plan, reads };
          return {
            ...result.channels,
            plan,
            reads,
            ...(phase === 'workboard' ? { newSupplements: undefined, refreshRows: undefined } : {}),
            ...freeze(
              next,
              phase === 'analysis' ? 'analysis' : phase === 'workboard' ? 'plan' : 'coverage',
            ),
          };
        } catch (error) {
          return { plan, ...pause(error) };
        }
      };
      const graph = new StateGraph(root)
        .addNode('prepare', async (value): Promise<Partial<Value>> => {
          try {
            let taskSnapshot = value.taskSnapshot;
            let taskRead = value.taskRead;
            const source = input.graph.materials.find((item) => item.role === 'task-input');
            if (source && !taskSnapshot) {
              taskRead = await read(source);
              if (!sameEvidence(source, taskRead) || !completeTextRead(taskRead))
                throw new OperationError('unavailable', '任务历史输入未完整读取。');
              const decoded: unknown = JSON.parse(taskRead.data);
              if (!snapshotContract.params(decoded))
                throw new OperationError('invalidRequest', '任务历史输入不符合契约。');
              taskSnapshot = decoded as TaskGraphInputSnapshot;
              if (
                taskSnapshot.task.projectId !== projectId ||
                taskSnapshot.sessionId !== input.graph.workDomain.sessionId ||
                taskSnapshot.instructionId !== input.originInstructionId ||
                taskSnapshot.entry.ref.source !== 'project' ||
                taskSnapshot.entry.ref.projectId !== projectId ||
                taskSnapshot.entry.ref.fileId !== taskSnapshot.task.fileId
              )
                throw new OperationError('instanceMismatch', '任务历史输入不属于当前调用。');
              for (const target of [settings.processTarget, settings.reportTarget])
                if (
                  target.kind === 'update' &&
                  isDeepStrictEqual(target.resource.ref, taskSnapshot.entry.ref)
                )
                  throw new OperationError('permissionDenied', '不能覆盖任务入口。');
            }
            return { taskSnapshot, taskRead, route: 'prepare-prior' };
          } catch (error) {
            return pause(error, 'source');
          }
        })
        .addNode('prepare-prior', async (value): Promise<Partial<Value>> => {
          if (!settings.prior || value.priorRead) return { route: 'prepare-materials' };
          try {
            const { plan: priorPlan, actual } = await readPriorPlan(peer, settings.prior);
            const { ref, basis, size } = actual;
            return {
              priorPlan,
              priorRead: {
                resource: { ref, basis },
                content: { kind: 'text', offset: 0, length: size, size, truncated: false },
              },
              route: 'prepare-materials',
            };
          } catch (error) {
            return pause(error, 'source');
          }
        })
        .addNode('prepare-materials', async (value): Promise<Partial<Value>> => {
          try {
            let plan = value.plan;
            const reads = await readInputs(plan);
            const resume = value.sourceResume;
            if (resume)
              return resume === 'language' || resume === 'coverage' || resume === 'plan'
                ? {
                    reads,
                    route: 'wait',
                    waitKind: resume,
                    prompt: question(resume),
                    sourceResume: undefined,
                  }
                : { reads, route: resume, sourceResume: undefined };
            const reused = value.priorPlan && reusePriorPlan(value.priorPlan, plan, reads);
            if (reused) plan = reused.plan;
            return {
              ...(reused ? { ...reused, priorPlan: undefined } : {}),
              plan,
              reads,
              ...freeze({ ...value, plan, reads }, 'language'),
            };
          } catch (error) {
            return pause(error, 'source');
          }
        })
        .addNode('analyze', (value, config) => run(value, config, 'analysis'))
        .addNode('atomize', (value, config) => run(value, config, 'atomization'))
        .addNode('workboard', (value, config) => run(value, config, 'workboard'))
        .addNode('save', async (value): Promise<Partial<Value>> => {
          const pending = value.pending[0];
          if (!pending) {
            if (value.afterSave === 'analysis') return { route: 'atomize' };
            if (value.afterSave === 'coverage-accepted')
              return value.reuseBoard && value.plan.workboard.length
                ? freeze(value, 'plan')
                : { route: 'workboard' };
            if (value.afterSave === 'plan-accepted') return { route: 'deliver' };
            const accepted = assessReviewResponsePlan(value.plan, {
              projectId,
              reads: value.reads,
              decisionReceipts: value.receipts,
            }).accepted;
            if (value.afterSave === 'language' && accepted.language) {
              if (!value.plan.structure.complete) return { route: 'analyze' };
              if (!value.plan.atomics.length) return { route: 'atomize' };
              return freeze(value, 'coverage');
            }
            return { route: 'wait', waitKind: value.afterSave, prompt: question(value.afterSave) };
          }
          try {
            await checkPriorVersion();
          } catch (error) {
            return { ...pause(error, 'source'), sourceResume: 'save' };
          }
          const outcome = await effect(pending);
          const creations =
            'creation' in outcome && outcome.creation
              ? [...value.creations, outcome.creation]
              : value.creations;
          if ('error' in outcome)
            return {
              creations,
              ...pause(new OperationError(outcome.error.code, outcome.error.message), 'save'),
            };
          return acceptSaved(
            value,
            outcome.result,
            'creation' in outcome ? outcome.creation : undefined,
          );
        })
        .addNode('verify-save', async (value): Promise<Partial<Value>> => {
          try {
            const pending = value.pending[0];
            if (!pending) throw new OperationError('unavailable', '原保存候选不存在。');
            let result: ResourceSaveResult | undefined;
            let creation: ResourceCreationOutputs['resources.create'] | undefined;
            if (pending.kind === 'update') {
              const ref = pending.before.ref;
              if (ref.source !== 'project' || ref.projectId !== projectId)
                throw new OperationError('invalidRequest', '原更新不属于当前项目。');
              const raw: unknown = JSON.parse(
                await callExecutionControl(peer, 'execution.custom', {
                  name: 'get_file_changes',
                  args: {
                    projectId,
                    fileId: ref.fileId,
                    limit: 100,
                    ...(pending.previousResult?.editId
                      ? { afterEditId: pending.previousResult.editId }
                      : {}),
                  },
                }),
              );
              if (!changeContract.result(raw))
                throw new OperationError('unavailable', '原更新历史尚不可核查。');
              const changes = raw as FileChangesResult;
              const original = changes.changes.find(
                (change) =>
                  change.beforeEvidence &&
                  sameEvidence(change.beforeEvidence, pending.before) &&
                  change.origin?.kind === 'execution' &&
                  change.origin.runId === input.attemptId &&
                  change.origin.sessionId === input.graph.workDomain.sessionId &&
                  change.origin.projectId === projectId,
              );
              if (original) {
                const detail: unknown = JSON.parse(
                  await callExecutionControl(peer, 'execution.custom', {
                    name: 'read_file_edit',
                    args: { projectId, fileId: ref.fileId, editId: original.editId },
                  }),
                );
                if (!editContract.result(detail))
                  throw new OperationError('unavailable', '原FileEdit尚不可核查。');
                const edit = detail as FileEdit;
                if (
                  edit.id === original.editId &&
                  edit.fileId === ref.fileId &&
                  edit.beforeEvidence &&
                  sameEvidence(edit.beforeEvidence, pending.before) &&
                  edit.after === pending.content &&
                  edit.afterEvidence &&
                  isDeepStrictEqual(edit.afterEvidence.ref, ref) &&
                  edit.origin?.kind === 'execution' &&
                  edit.origin.runId === input.attemptId &&
                  edit.origin.sessionId === input.graph.workDomain.sessionId &&
                  edit.origin.projectId === projectId
                ) {
                  const resource = await callExecutionControl(peer, 'resources.describe', {
                    locator: ref,
                  });
                  if (!sameEvidence(edit.afterEvidence, resource))
                    throw new OperationError('contentChanged', '原更新之后的内容已变化。');
                  result = { resource, editId: edit.id };
                }
              }
              if (!result)
                throw new OperationError(
                  'outcomeUnknown',
                  '原历史中未核清本次更新；保留候选，不能认领或重放。',
                );
            } else {
              const recorded = value.creations.findLast(
                (item) => item.operationId === pending.operationId && item.state === 'complete',
              );
              if (!recorded)
                creation = await resources.creation({
                  projectId,
                  operationId: pending.operationId,
                });
              const original = recorded ?? creation;
              if (original?.state !== 'complete')
                throw new OperationError('outcomeUnknown', '原创建未核清，不能重放。');
              const { resource, editId, association } = original;
              result = {
                resource,
                ...(editId ? { editId } : {}),
                ...(association ? { association } : {}),
              };
            }
            const checked = await acceptSaved(value, result, creation);
            if (checked.route !== 'save') return checked;
            try {
              return { ...checked, reads: await readInputs(value.plan) };
            } catch (error) {
              return { ...checked, ...pause(error, 'source'), sourceResume: 'save' };
            }
          } catch (error) {
            return pause(error, 'save');
          }
        })
        .addNode('deliver', async (value): Promise<Partial<Value>> => {
          try {
            const reads = await readInputs(value.plan);
            if (
              !assessReviewResponsePlan(value.plan, {
                projectId,
                reads,
                decisionReceipts: value.receipts,
              }).accepted.plan
            )
              throw new OperationError('invalidRequest', '当前计划仍待完整接受。');
            for (const role of ['process', 'report']) {
              const result = value.roleResults.find((item) => item.role === role)?.result;
              if (!result?.editId)
                throw new OperationError('outcomeUnknown', '必需成果缺少原修改回执。');
              await verifySaved(result);
              const actual = await read(result.resource);
              const expected =
                role === 'process'
                  ? JSON.stringify(value.plan, null, 2)
                  : report(value.plan, 'plan-accepted', reads);
              if (!completeTextRead(actual) || actual.data !== expected)
                throw new OperationError('contentChanged', '已保存成果发生变化，不能交付旧候选。');
            }
            if (value.taskSnapshot) {
              const linked = await linkTaskResearchArtifacts(
                peer,
                value.taskSnapshot,
                value.roleResults.map(({ role, result }) => ({
                  role: role === 'process' ? ('process' as const) : ('report' as const),
                  result,
                })),
              );
              if (linked.state !== 'confirmed')
                throw new OperationError(linked.error.code, linked.error.message);
            }
            return { reads, route: 'done', error: undefined };
          } catch (error) {
            return pause(error, 'delivery');
          }
        })
        .addNode(
          'wait',
          (value): Partial<Value> => ({
            reply: replySchema.parse(interrupt({ kind: value.waitKind, prompt: value.prompt })),
            route: 'decide',
          }),
        )
        .addNode('decide', async (value, config): Promise<Partial<Value>> => {
          try {
            if (
              !value.reply ||
              !value.graphWait ||
              !value.graphResume ||
              value.graphResume.waitId !== value.graphWait.waitId ||
              value.graphResume.attemptId !== input.attemptId ||
              !value.graphResume.instructionIds.includes(value.reply.messageId)
            )
              throw new OperationError('invalidRequest', '回复不属于当前等待。');
            const actualMessage = value.instructions.find(
              (item) =>
                item.instructionId === value.reply?.instructionId &&
                item.text === value.reply.text &&
                item.origin !== 'agent',
            );
            if (
              !actualMessage ||
              value.plan.decisions.some((item) => item.instructionId === value.reply?.instructionId)
            )
              throw new OperationError('invalidRequest', '没有新的真实用户指令可用于本次决定。');
            let reads = value.reads;
            if (
              value.waitKind === 'language' ||
              value.waitKind === 'coverage' ||
              value.waitKind === 'plan'
            ) {
              try {
                reads = await readInputs(value.plan);
              } catch (error) {
                return { ...pause(error, 'source'), sourceResume: value.waitKind };
              }
              try {
                for (const role of value.roleResults) {
                  const saved = await read(role.result.resource);
                  const expected =
                    role.role === 'process'
                      ? JSON.stringify(value.plan, null, 2)
                      : report(value.plan, value.waitKind, reads);
                  if (!completeTextRead(saved) || saved.data !== expected)
                    throw new OperationError(
                      'contentChanged',
                      '保存候选已被人工修改，需核查，不能覆盖或接受旧候选。',
                    );
                }
              } catch (error) {
                return failure(error).code === 'contentChanged'
                  ? pause(error, 'source')
                  : { ...pause(error, 'source'), sourceResume: value.waitKind };
              }
            }
            const candidate = value.roleResults.find((item) => item.role === 'process')?.result
              .resource;
            const { decisions: _historyForModel, ...currentCandidate } = value.plan;
            const result = await invoke(value, config, 'decision', {
              text: actualMessage.text,
              kind: value.waitKind,
              language: value.plan.language,
              prompt: value.prompt,
              candidate,
              candidateScope:
                value.waitKind === 'coverage' || value.waitKind === 'plan'
                  ? currentCandidate
                  : {
                      inputs: value.plan.inputs.map((item) => item.id),
                      language: value.plan.language,
                    },
              constraintRefs: (value.plan.constraints ?? []).map(
                ({ instructionId, sourceIds, scope }) => ({ instructionId, sourceIds, scope }),
              ),
              sources: value.plan.inputs.map(({ id, kind }) => ({ id, kind })),
            });
            const choice = decisionOutput.parse(result.output);
            const channels = result.channels;
            if (choice.binding !== 'complete-current-candidate' || choice.action === 'clarify')
              return {
                ...channels,
                route: 'wait',
                prompt: '请明确说明对完整当前候选的接受或具体调整范围。',
              };
            if (settings.prior && !value.priorRead)
              return choice.action === 'retry'
                ? { ...channels, route: 'prepare', error: undefined }
                : {
                    ...channels,
                    route: 'wait',
                    prompt: '请先核查旧计划及原保存效果。',
                  };
            if (value.waitKind === 'save' || value.waitKind === 'delivery')
              return choice.action === 'retry'
                ? {
                    ...channels,
                    route: value.waitKind === 'save' ? 'verify-save' : 'deliver',
                    error: undefined,
                  }
                : {
                    ...channels,
                    route: 'wait',
                    prompt: '请先明确核查原保存效果；未核清不调整或重放。',
                  };
            if (choice.action === 'exclude') {
              const excluded = choice.sourceIds ?? [];
              if (
                !excluded.length ||
                excluded.some((id) => !value.plan.inputs.some((item) => item.id === id))
              )
                throw new OperationError('invalidRequest', '排除选择不是当前明确来源。');
              const inputs = value.plan.inputs.filter((item) => !excluded.includes(item.id));
              if (
                !inputs.some((item) => item.kind === 'manuscript') ||
                !inputs.some((item) => item.kind === 'comments' || item.kind === 'editor')
              )
                throw new OperationError('invalidRequest', '排除后仍需明确稿件及评审原文。');
              const mixed = value.plan.constraints?.some(
                (item) =>
                  item.sourceIds.some((id) => excluded.includes(id)) &&
                  item.sourceIds.some((id) => !excluded.includes(id)),
              );
              if (mixed)
                return {
                  ...channels,
                  route: 'wait',
                  prompt:
                    '已有用户约束同时涉及保留与排除来源，请重述该约束的保留范围后再缩小材料。',
                };
              const constraints = [
                ...(value.plan.constraints ?? []).filter((item) =>
                  item.sourceIds.every((id) => !excluded.includes(id)),
                ),
                {
                  instructionId: actualMessage.instructionId,
                  text: actualMessage.text ?? '',
                  sourceIds: [],
                },
              ];
              const plan = {
                ...emptyAnalysis({
                  ...value.plan,
                  goal: `按当前范围整理评审意见；当前用户要求：${actualMessage.text}`,
                  inputs,
                }),
                constraints,
                nextActions: constraints.map((item) => item.text),
              };
              return {
                ...channels,
                plan,
                ...(settings.prior && value.priorRead && value.plan.structure.complete
                  ? { priorPlan: { ...value.plan, constraints: [] } }
                  : {}),
                reads: [],
                sourceResume: undefined,
                instructionStart: Math.max(
                  0,
                  channels.instructions.findIndex(
                    (item) => item.instructionId === actualMessage.instructionId,
                  ),
                ),
                route: 'prepare',
                error: undefined,
              };
            }
            if (choice.action === 'retry')
              return { ...channels, reads: [], route: 'prepare', error: undefined };
            if (
              choice.action === 'adjust' ||
              (choice.language && !isDeepStrictEqual(choice.language, value.plan.language))
            ) {
              const language = choice.language ?? value.plan.language;
              if (choice.sourceIds?.some((id) => !value.plan.inputs.some((item) => item.id === id)))
                throw new OperationError('invalidRequest', '用户约束指向未知来源。');
              const changedLanguage = !isDeepStrictEqual(language, value.plan.language);
              const planOnly =
                !changedLanguage && value.waitKind === 'plan' && choice.scope === 'plan';
              const candidate = planOnly
                ? value.plan
                : changedLanguage || !['coverage', 'plan'].includes(value.waitKind)
                  ? emptyAnalysis({ ...value.plan, language })
                  : {
                      ...value.plan,
                      workboard: [],
                      blockers: [],
                      threads: [],
                      atomics: [],
                      relations: [],
                      coverage: {
                        semanticReviewed: false,
                        findings: ['按用户调整重新核查。'],
                        exclusions: [],
                      },
                    };
              const replaced = choice.replaceConstraintIds ?? [];
              if (
                replaced.some(
                  (id) => !value.plan.constraints?.some((item) => item.instructionId === id),
                )
              )
                throw new OperationError('invalidRequest', '替换选择不属于现有用户约束。');
              if (
                planOnly &&
                replaced.some((id) =>
                  value.plan.constraints?.some(
                    (item) => item.instructionId === id && item.scope !== 'plan',
                  ),
                )
              )
                throw new OperationError('invalidRequest', '覆盖约束的替换必须重新核查映射。');
              const constraints = [
                ...(value.plan.constraints ?? []).filter(
                  (item) => !replaced.includes(item.instructionId),
                ),
                {
                  instructionId: actualMessage.instructionId,
                  text: actualMessage.text ?? '',
                  sourceIds: choice.sourceIds ?? [],
                  ...(planOnly ? { scope: 'plan' as const } : {}),
                },
              ];
              const plan = {
                ...candidate,
                constraints,
                nextActions: constraints.map((item) => item.text),
              };
              if (value.waitKind === 'source') {
                try {
                  reads = await readInputs(plan);
                } catch (error) {
                  return { ...channels, ...pause(error, 'source') };
                }
              }
              return {
                ...channels,
                plan,
                reads,
                reuseBoard: false,
                sourceResume: undefined,
                ...(planOnly
                  ? { route: 'workboard' }
                  : changedLanguage || !['coverage', 'plan'].includes(value.waitKind)
                    ? freeze({ ...value, plan }, 'language')
                    : { route: 'atomize' }),
                error: undefined,
              };
            }
            if (
              choice.action !== 'accept' ||
              (value.waitKind !== 'language' &&
                value.waitKind !== 'coverage' &&
                value.waitKind !== 'plan')
            )
              return {
                ...channels,
                route: 'wait',
                prompt: '当前异常尚未核清，请明确调整或核查来源。',
              };
            // A source can change while the model interprets the user's reply.
            try {
              reads = await readInputs(value.plan);
            } catch (error) {
              return { ...channels, ...pause(error, 'source'), sourceResume: value.waitKind };
            }
            const saved = value.roleResults.find((item) => item.role === 'process')?.result;
            if (!saved || saved.resource.ref.source !== 'project')
              throw new OperationError('unavailable', '当前完整候选未保存。');
            const { decisions: _history, ...snapshot } = structuredClone(value.plan);
            const decision: ReviewResponseDecision = {
              kind: value.waitKind,
              outcome: 'accepted',
              candidate: { ref: saved.resource.ref, basis: saved.resource.basis },
              waitId: value.graphWait.waitId,
              instructionId: actualMessage.instructionId,
              reply: actualMessage.text ?? '',
              snapshot,
            };
            const plan = { ...value.plan, decisions: [...value.plan.decisions, decision] };
            const receipts: Receipt[] = [...value.receipts, { decision, origin: 'user' }];
            const checks = assessReviewResponsePlan(plan, {
              projectId,
              reads,
              decisionReceipts: receipts,
            });
            if (!checks.accepted[value.waitKind])
              return {
                ...channels,
                route: 'wait',
                prompt: '当前完整候选尚有未核清映射或依据，需先调整后重新确认。',
              };
            return {
              ...channels,
              plan,
              reads,
              receipts,
              ...freeze(
                { ...value, plan },
                value.waitKind === 'language'
                  ? 'language'
                  : value.waitKind === 'plan'
                    ? 'plan-accepted'
                    : 'coverage-accepted',
              ),
              ...(value.waitKind === 'language' ? { afterSave: 'language' as const } : {}),
              error: undefined,
            };
          } catch (error) {
            return pause(error);
          }
        });
      graph.addEdge(START, 'prepare');
      const nodes = [
        'prepare',
        'prepare-prior',
        'prepare-materials',
        'analyze',
        'atomize',
        'workboard',
        'save',
        'verify-save',
        'deliver',
        'wait',
        'decide',
      ] as const;
      for (const node of nodes)
        graph.addConditionalEdges(node, (value) => (value.route === 'done' ? END : value.route), [
          ...nodes,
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
            if (input.input) {
              if (input.input.attemptId !== input.attemptId)
                throw new OperationError('invalidRequest', '恢复输入不属于当前尝试。');
              const waiting = before.tasks.some((item) =>
                item.interrupts?.some((entry) => entry.id === input.input?.waitId),
              );
              if (waiting && before.values.graphWait?.waitId === input.input.waitId) {
                const instructions = [...before.values.instructions, ...(input.instructions ?? [])];
                await checkpointer.bindGraph(config, {
                  graphResume: input.input,
                  instructionIds: instructions.map((item) => item.instructionId),
                });
                await compiled.invoke(
                  new Command({
                    resume: { [input.input.waitId]: input.input.value },
                    update: { instructions },
                  }),
                  config,
                );
              } else if (isDeepStrictEqual(before.values.graphResume, input.input)) {
                if (!before.tasks.some((item) => item.interrupts?.length))
                  await compiled.invoke(null, config);
              } else throw new OperationError('invalidRequest', '恢复输入已过期或不属于当前等待。');
            } else if (!before.createdAt) {
              const plan = emptyAnalysis({
                schemaVersion: 1,
                goal: settings.goal,
                inputs: settings.inputs,
                language: settings.language,
                decisions: [],
              });
              await compiled.invoke(
                {
                  plan,
                  reads: [],
                  receipts: [],
                  roleResults: [],
                  creations: [],
                  pending: [],
                  afterSave: 'language',
                  route: 'prepare',
                  waitKind: 'language',
                  prompt: question('language'),
                  messages: [],
                  instructionIds: input.instructionIds ?? [],
                  instructionRunId: input.attemptId,
                  instructions: input.instructions ?? [],
                  instructionStart: 0,
                },
                config,
              );
            } else if (!before.tasks.some((item) => item.interrupts?.length))
              await compiled.invoke(null, config);
          } catch (caught) {
            signal.throwIfAborted();
            error = failure(caught);
          }
          const snapshot = await compiled.getState(config);
          const value = snapshot.values as Value;
          const pending = snapshot.tasks.flatMap((item) => item.interrupts ?? [])[0];
          const evidence: GraphProgress['evidence'] = {
            inputs: value.plan?.inputs.map((item) => item.resource) ?? [],
            reads: [
              ...[...(value.reads ?? []), ...(value.taskRead ? [value.taskRead] : [])].map(
                ({ ref, basis }) => ({ ref, basis }),
              ),
              ...(value.priorRead ? [value.priorRead.resource] : []),
            ],
            contentReads: [
              ...[...(value.reads ?? []), ...(value.taskRead ? [value.taskRead] : [])].map(
                (read) => ({
                  resource: { ref: read.ref, basis: read.basis },
                  content: {
                    kind: 'text' as const,
                    offset: 0,
                    length: read.data.length,
                    size: read.size,
                    truncated: read.truncated,
                  },
                }),
              ),
              ...(value.priorRead ? [value.priorRead] : []),
            ],
            results: value.roleResults?.map((role) => role.result) ?? [],
            roleResults: value.roleResults ?? [],
            creations: value.creations ?? [],
          };
          let progress: GraphProgress;
          if (!error && value.route === 'done')
            progress = { kind: 'graph.completed', attemptId: input.attemptId, evidence };
          else if (error || !pending?.id)
            progress = {
              kind: 'graph.failed',
              attemptId: input.attemptId,
              error: error ?? { code: 'unavailable', message: '评审规划切片尚未取得真实等待。' },
              evidence,
            };
          else {
            const wait: GraphWait = {
              attemptId: input.attemptId,
              waitId: pending.id,
              nodeKey: value.waitKind,
              inputSchemaRef: 'message',
              prompt: value.prompt,
              checkpointRef: input.checkpointRef ?? input.attemptId,
            };
            await checkpointer.bindGraph(config, { graphWait: wait });
            progress = { kind: 'graph.waiting', wait, evidence };
          }
          finished = { done: true, graph: progress };
          return finished;
        },
      };
    },
  };
}
