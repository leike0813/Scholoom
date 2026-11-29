import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Handlers } from '@scholoom/broker';
import {
  type ContextBridge,
  createHarness,
  type ExecutionGraphs,
  type Harness,
  type HarnessProject,
  HarnessRecords,
  type HarnessStorage,
} from '@scholoom/harness/node';
import { ModelAccess } from '@scholoom/models/execution';
import { CredentialStore, ModelConfigStore } from '@scholoom/models/node';
import { failure } from '@scholoom/platform/node';
import { ProgramRecords } from '@scholoom/programs/node';
import type {
  BusinessInputs,
  BusinessOutputs,
  BusinessParams,
  DelegationRole,
  HarnessModuleInputs,
  HarnessModuleOutputs,
  ResourceCreationInputs,
  ResourceDescriptor,
  ResourceEvidence,
  ResourceRef,
  ResourceSaveResult,
  TaskResearchPort,
  WorkbenchContextInputs,
  WorkbenchSnapshot,
} from '@scholoom/protocol';
import type { CallContext } from '@scholoom/protocol/core';
import { OperationError } from '@scholoom/protocol/core';
import type { ExecutionControlOutputs, GraphBinding } from '@scholoom/protocol/execution';
import type { ProgramToolsPort } from '@scholoom/protocol/programs';
import type { ProjectExecutionOutputs } from '@scholoom/protocol/projects';
import type {
  ResearchGraph,
  ResearchModuleInputs,
  ResearchModuleOutputs,
  ResearchProgressPort,
  ResearchToolsPort,
} from '@scholoom/protocol/research';
import {
  graphArtifactOperation,
  ResearchRecords,
  ResearchRuntime,
  researchDelegationRoles,
} from '@scholoom/research/node';
import { LiteratureRuntime, literatureAnalysis } from '@scholoom/research-workflows';
import { executionGraphs } from './execution-graphs.js';
import { researchSessionTools, researchSystemPrompt } from './harness-tools.js';
import { type FileExecutionFacts, type FoundationMethod, ManualApplication } from './manual.js';
import type { ReportViewInstallation } from './report-views.js';
import { researchGraphs } from './research-graphs/index.js';
import {
  reviewResponseConfig,
  reviewResponseGraphId,
  sameEvidence,
} from './research-graphs/review-response/config.js';
import type { IsolatedZotero, ZoteroRuntime } from './zotero.js';

type RuntimeMethod = Exclude<
  keyof BusinessInputs,
  FoundationMethod | keyof ResourceCreationInputs | keyof WorkbenchContextInputs
>;

export type LibraryMcpInstallation = {
  enabled: true;
  authorize: Parameters<ManualApplication['libraryExternalQueries']>[0];
  start(
    queries: ReturnType<ManualApplication['libraryExternalQueries']>,
    libraryId: string,
  ): Promise<
    | {
        close(): Promise<void>;
      }
    | undefined
  >;
};

export class KernelApplication extends ManualApplication {
  readonly credentials: CredentialStore;
  readonly models: ModelAccess;
  readonly modelConfigs: ModelConfigStore;
  readonly harness: Harness;
  readonly research: ResearchRuntime;
  private readonly literatureRuntime: LiteratureRuntime;
  private readonly originFacts:
    | ((
        context: CallContext,
      ) => FileExecutionFacts | undefined | Promise<FileExecutionFacts | undefined>)
    | undefined;
  private readonly graphAdmissions = new WeakMap<AbortSignal, () => void>();
  private readonly libraryMcpInstallation: LibraryMcpInstallation | undefined;
  private libraryMcp: Awaited<ReturnType<LibraryMcpInstallation['start']>>;
  private libraryMcpOpen = false;
  constructor(
    directory: string,
    options: {
      modelEndpoint?: string;
      environment?: NodeJS.ProcessEnv;
      contextResources?: ContextBridge['resources'];
      executionGraphs?: ExecutionGraphs;
      researchGraphs?: readonly ResearchGraph[];
      workerEntry?: URL;
      fileExecutionFacts?: (
        context: CallContext,
      ) => FileExecutionFacts | undefined | Promise<FileExecutionFacts | undefined>;
      taskResearch?: TaskResearchPort;
      delegationRoles?: readonly DelegationRole[];
      isolatedZotero?: IsolatedZotero;
      zoteroRuntime?: ZoteroRuntime;
      reportInstallation?: ReportViewInstallation;
      literaturePython?: string;
      libraryMcp?: LibraryMcpInstallation;
    } = {},
  ) {
    super(
      directory,
      options.taskResearch,
      options.isolatedZotero,
      options.zoteroRuntime,
      options.reportInstallation,
    );
    this.libraryMcpInstallation = options.libraryMcp;
    this.originFacts = options.fileExecutionFacts;
    process.env.LANGSMITH_TRACING = 'false';
    process.env.LANGCHAIN_TRACING_V2 = 'false';
    this.credentials = new CredentialStore(join(directory, 'credentials'), options.environment);
    const configs = new ModelConfigStore(join(directory, 'credentials'));
    this.modelConfigs = configs;
    this.models = new ModelAccess(this.credentials, configs, options.modelEndpoint);
    this.literatureRuntime = new LiteratureRuntime({
      python: options.literaturePython,
      processes: this.processes,
      directory: (context, origin) =>
        join(
          this.projects.get(context.projectId!).internal,
          'literature-analysis',
          graphArtifactOperation(origin, context.sessionId!),
        ),
      check: async (context) => {
        this.harness.checkExecutionContext(context);
        await this.modulePort(context, 'research').call('project.check', {
          projectId: context.projectId!,
          access: 'send',
        });
        const graph = (
          await this.harness.executions({
            projectId: context.projectId!,
            sessionId: context.sessionId!,
            runId: context.runId!,
            limit: 1,
          })
        ).runs[0]?.graph;
        if (
          graph?.materials?.some(
            (item) =>
              item.ref.source === 'library' ||
              item.ref.source === 'note' ||
              item.ref.source === 'analysis',
          )
        ) {
          this.library.check('read');
          this.library.check('send');
        }
      },
      resources: (context) => this.executionResources(context),
    });
    this.research = new ResearchRuntime(
      (projectId, sessionId) => {
        this.projects.get(projectId).touch();
        this.changed(projectId, sessionId);
      },
      {
        records: (projectId) => new ResearchRecords(this.projects.get(projectId).internal),
        files: (context) => this.researchFiles(context),
        session: (input) =>
          this.modulePort(
            { moduleId: 'research', principal: { kind: 'system', id: 'host' }, role: 'host' },
            'research',
          ).call('session.check', input),
        execute: async (input, context) => {
          await this.modulePort(context, 'research').call('harness.execute', input);
        },
        analyses: {
          authorize: (input, context) => {
            if (
              !(
                (context.role === 'product' && context.principal.kind === 'human') ||
                (context.role === 'execution' && context.principal.kind === 'agent')
              ) ||
              (context.projectId && context.projectId !== input.projectId) ||
              (context.sessionId && context.sessionId !== input.sessionId) ||
              input.projectId === 'application'
            )
              throw new OperationError('permissionDenied', '分析接纳需要当前项目的可信操作者。');
            const store = this.projects.get(input.projectId);
            return () => {
              context.signal?.throwIfAborted();
              if (
                this.projects.get(input.projectId) !== store ||
                this.library.status().id !== input.libraryId
              )
                throw new OperationError('instanceMismatch', '接纳所属项目或库已变化。');
              const session = this.harness.getSession(input.projectId, input.sessionId);
              if (session.archived)
                throw new OperationError('permissionDenied', '当前接纳会话已归档。');
              this.library.check('read');
              this.library.check('write');
              if (context.principal.kind === 'agent') {
                this.harness.checkExecutionContext(context);
                if (store.project.trust !== 'trusted')
                  throw new OperationError('permissionDenied', '当前项目外发未授权。');
                this.library.check('send');
              }
            };
          },
          receipt: (input, context) =>
            this.modulePort(context, context.role === 'execution' ? 'harness' : 'research').call(
              'library.analysisReceipt',
              input,
            ),
          analysis: (input, context) =>
            this.modulePort(context, context.role === 'execution' ? 'harness' : 'research').call(
              'library.analysis',
              input,
            ),
          source: async (original, context) => {
            if (original.ref.source !== 'library')
              throw new OperationError('invalidRequest', '分析需要库原文。');
            if (!original.ref.libraryId || original.ref.libraryId !== this.library.status().id)
              throw new OperationError('instanceMismatch', '分析原文缺少可核对的来源库。');
            const attachment = await this.modulePort(
              context,
              context.role === 'execution' ? 'harness' : 'research',
            ).call('library.attachment', { attachmentId: original.ref.attachmentId });
            if (
              attachment.materialVersionId !== original.ref.materialVersionId ||
              original.basis !== attachment.materialVersionId ||
              attachment.state !== 'available'
            )
              throw new OperationError('contentChanged', '分析原文身份或版本已变化。');
            if (attachment.sourceId === null)
              throw new OperationError(
                'invalidRequest',
                '请先将原文附件挂接到题录，再保存题录分析成果。',
              );
            return attachment.sourceId;
          },
          publish: (input, context, check) => this.acceptVerifiedAnalysis(input, context, check),
          adopt: async (input, revision, context, check) => {
            const path = `research/analysis-adoptions/${input.requestId}.md`;
            const operationId = graphArtifactOperation(input.requestId, 'analysis-adoption');
            const owner = `research-analysis:${input.requestId}`;
            const content = `# 分析成果采用\n\n库成果：${JSON.stringify({ libraryId: input.libraryId, analysisId: input.analysisId, revision })}\n\n采用用途：${JSON.stringify(input.purpose)}\n\n采用依据：${JSON.stringify({ originSessionId: input.originSessionId, invocationId: input.invocationId, runId: input.runId })}\n\n用途表示本项目的采用目的，不表示原分析已围绕该问题执行。\n`;
            return this.projects.withAccess(
              context,
              async () => {
                check();
                const store = this.projects.get(input.projectId);
                let prior = store.creations.find(operationId, owner);
                if (!prior) {
                  for (const directory of ['research', 'research/analysis-adoptions']) {
                    try {
                      await store.path(directory);
                    } catch (error) {
                      if (failure(error).code !== 'notFound') throw error;
                      await store.files.mutate(
                        'mkdir',
                        graphArtifactOperation(input.requestId, directory),
                        { path: directory },
                      );
                    }
                    check();
                  }
                  await store.save(path, content, undefined, undefined, undefined, {
                    operationId,
                    owner,
                    origin: await this.fileOrigin(input.projectId, context),
                    sessionId: input.sessionId,
                    ...(context.runId ? { runId: context.runId } : {}),
                  });
                  prior = store.creations.find(operationId, owner);
                }
                if (!prior || prior.details.params !== JSON.stringify({ path, content }))
                  throw new OperationError('invalidRequest', '原采用文件操作与冻结选择不同。');
                const receipt = await store.creations.query(operationId, owner);
                check();
                this.changed(input.projectId, input.sessionId);
                return {
                  operationId,
                  path,
                  state:
                    receipt.value.state === 'complete'
                      ? ('confirmed' as const)
                      : ('unknown' as const),
                  ...(receipt.value.fileId ? { fileId: receipt.value.fileId } : {}),
                };
              },
              check,
            );
          },
        },
        graphs: {
          start: (input, context) =>
            this.modulePort(
              {
                moduleId: 'research',
                role: 'host',
                principal: { kind: 'system', id: 'research' },
                projectId: input.projectId,
                sessionId: input.sessionId,
                ...(context?.workbenchSource ? { workbenchSource: context.workbenchSource } : {}),
                ...(context?.instructionOrigin
                  ? { instructionOrigin: context.instructionOrigin }
                  : {}),
                ...(context?.signal ? { signal: context.signal } : {}),
              },
              'research',
            ).call('harness.startGraph', input),
          executions: (input) =>
            this.modulePort(
              {
                moduleId: 'research',
                role: 'host',
                principal: { kind: 'system', id: 'research' },
                projectId: input.projectId,
                sessionId: input.sessionId,
              },
              'research',
            ).call('harness.executions', input),
          read: (input, context) =>
            context.role === 'execution'
              ? this.executionResources(context).read(input)
              : this.modulePort(context, 'research').call('resources.read', input),
          verifySave: async ({ projectId, sessionId, run, result }, context) =>
            run.sessionId === sessionId
              ? this.verifyRoleSave(projectId, sessionId, run.id, result, context)
              : { saved: 'unknown', associated: false },
          request: {
            authorize: async (input, context) => {
              const taskCheck = context.signal && this.graphAdmissions.get(context.signal);
              const checkMaterials = await this.authorizeGraphMaterials(input, context);
              return () => {
                checkMaterials.check();
                taskCheck?.();
              };
            },
            start: async (input, context, check) => {
              const signal = AbortSignal.any(context.signal ? [context.signal] : []);
              this.graphAdmissions.set(signal, () => {
                signal.throwIfAborted();
                check();
                const session = this.harness.getSession(input.projectId, input.sessionId);
                if (['queued', 'running', 'cancelling', 'waiting'].includes(session.state))
                  throw new OperationError(
                    'invalidRequest',
                    '会话已有未完成推进，不能切换科研图。',
                  );
              });
              try {
                return await this.modulePort(
                  {
                    moduleId: 'research',
                    role: 'host',
                    principal: { kind: 'system', id: 'research' },
                    projectId: input.projectId,
                    sessionId: input.sessionId,
                    ...(context.workbenchSource
                      ? { workbenchSource: context.workbenchSource }
                      : {}),
                    signal,
                  },
                  'research',
                ).call('research.startGraph', input);
              } finally {
                this.graphAdmissions.delete(signal);
              }
            },
          },
        },
      },
      options.researchGraphs ?? researchGraphs,
    );
    this.harness = createHarness({
      projects: this.harnessStorage(),
      model: this.models,
      libraryTools: (context) => this.libraryTools(context),
      systemPrompt: researchSystemPrompt,
      tools: (scope) => researchSessionTools(this, scope),
      notify: (projectId, sessionId, sessionsChanged) =>
        this.changed(projectId, sessionId, sessionsChanged),
      projectPort: (context) => this.harnessProject(context),
      projectFiles: (context) => this.projectFiles(context),
      researchProgress: (context) => this.researchProgress(context),
      processes: this.processes,
      workerEntry: options.workerEntry ?? new URL('./execution-worker.js', import.meta.url),
      graphs: options.executionGraphs ?? executionGraphs,
      targetFiles: (context) => this.projectTargetRead(context),
      contextBridge: {
        read: (source, receiver) => this.workbenchContexts.read(source, receiver),
        resources: options.contextResources ?? ((context) => this.instructionResources(context)),
        catalog: (context) => ({
          read: (input) =>
            this.broker
              .consumer({ ...context, moduleId: 'harness' }, ['library.selection'])
              .call('library.selection', input),
          check: (libraryId) => {
            this.instructionResources(context).check([], true);
            this.library.checkSelection({ libraryId });
          },
        }),
      },
      executionResources: (context) => this.executionResources(context),
      delegationOptions: {
        roles: options.delegationRoles ?? researchDelegationRoles,
        resolveProfile: (id, context) =>
          this.modulePort(context, 'harness').call('models.resolveProfile', { id }),
      },
      settle: (context) => this.programs.settleExecution(context),
      researchHandoff: async (input, check, signal) => {
        const checkMaterials = await this.authorizeGraphMaterials(input, { signal });
        this.graphAdmissions.set(signal, () => {
          check();
          checkMaterials.check();
        });
        try {
          return await this.modulePort(
            {
              moduleId: 'research',
              role: 'host',
              principal: { kind: 'system', id: 'research' },
              projectId: input.projectId,
              sessionId: input.sessionId,
              instructionOrigin: 'agent',
              signal,
            },
            'research',
          ).call('research.startGraph', input);
        } finally {
          this.graphAdmissions.delete(signal);
        }
      },
      literatureRuntimePort: (input, context) =>
        this.modulePort(context, 'harness').call('research.literatureRuntime', input),
      graphMaterials: (graph, context, bind) =>
        this.authorizeGraphMaterials(
          {
            projectId: context.projectId!,
            sessionId: context.sessionId!,
            materials: graph.materials,
          },
          context,
          bind ? undefined : graph,
        ),
      roleSaveProof: async (input, context) => {
        const { projectId, sessionId, runId } = context;
        if (
          !projectId ||
          !sessionId ||
          !runId ||
          context.targetRead ||
          ('resource' in input && input.resource.ref.projectId !== projectId)
        )
          throw new OperationError('permissionDenied', '保存证明仅限本次执行所属项目。');
        if ('priorReviewPlan' in input)
          return this.verifyPriorReviewPlan(
            projectId,
            sessionId,
            runId,
            input.priorReviewPlan,
            context,
          );
        const creation =
          'operationId' in input
            ? await this.modulePort(context, 'harness').call('project.creationReceipt', {
                projectId,
                operationId: input.operationId,
              })
            : undefined;
        const candidate =
          'resource' in input ? input : creation?.state === 'complete' ? creation : undefined;
        const result = candidate
          ? await this.verifyRoleSave(projectId, sessionId, runId, candidate, context)
          : { saved: 'unknown' as const, associated: false };
        this.checkFileHistoryContext(context);
        return { ...result, ...(creation ? { creation } : {}) };
      },
    });
    this.broker.register('runtime', this.handlers);
    this.broker.register('runtime-internal', {
      'research.literatureRuntime': async (input, context) => {
        this.harness.checkExecutionContext(context);
        const current = (
          await this.harness.executions({
            projectId: context.projectId!,
            sessionId: context.sessionId!,
            runId: context.runId!,
            limit: 1,
          })
        ).runs[0];
        const graph = current?.graph;
        if (
          graph?.graphId !== literatureAnalysis.definition.graphId ||
          graph.version !== literatureAnalysis.definition.version ||
          graph.originInstructionId !== input.originInstructionId
        )
          throw new OperationError('permissionDenied', '文献runtime不属于当前源码图。');
        if (
          input.source &&
          !graph.materials?.some(
            (item) =>
              item.basis === input.source?.basis && isDeepStrictEqual(item.ref, input.source.ref),
          )
        )
          throw new OperationError('permissionDenied', '原文不属于本次受理材料。');
        return this.literatureRuntime.call(input, context);
      },
      'harness.executionFacts': (_input, context) => this.harness.executionFacts(context),
      'harness.executions': (input, context) => {
        if (
          context.role !== 'host' ||
          context.principal.kind !== 'system' ||
          (context.projectId && context.projectId !== input.projectId) ||
          (context.sessionId && context.sessionId !== input.sessionId)
        )
          throw new OperationError('permissionDenied', '执行历史需要所属宿主查询。');
        return this.harness.executions(input);
      },
      'research.startGraph': (input, context) => this.research.graphCalls.start(input, context),
      'harness.startGraph': (input, context) => {
        if (context.role !== 'host' || context.principal.kind !== 'system')
          throw new OperationError('permissionDenied', '图选择需要所属领域的宿主入口。');
        return this.harness.send(
          {
            projectId: input.projectId,
            sessionId: input.sessionId,
            instructionId: input.instructionId,
            text: input.text,
            materials: [],
          },
          context.workbenchSource,
          input.execution,
          context.signal ? this.graphAdmissions.get(context.signal) : undefined,
          context.instructionOrigin,
        );
      },
      'models.status': () => this.models.status(),
      'models.resolveProfile': ({ id }) => configs.resolveProfile(id),
      'harness.delegate': (input, context) => this.harness.delegate(input, context),
      'harness.waitDelegation': (input, context) => this.harness.waitDelegation(input, context),
      'harness.reportDelegation': (input, context) => this.harness.reportDelegation(input, context),
      'harness.roles': () => this.harness.delegationRoles(),
      'harness.snapshot': (input) =>
        this.harness.snapshot(
          input.projectId,
          input.sessionId,
          input.before,
          input.limit,
          input.includeSessions,
        ),
      'session.check': ({ projectId, sessionId }) => this.harness.getSession(projectId, sessionId),
      'harness.execute': async (input, context) => {
        await this.harness.executeCapability(input, context);
        return { ok: true };
      },
      'research.invoke': (input, context) => {
        const { projectId, sessionId, runId, instanceId, signal } = context;
        if (
          context.role !== 'execution' ||
          !projectId ||
          !sessionId ||
          !runId ||
          !instanceId ||
          !signal
        )
          throw new OperationError('permissionDenied', '科研调用缺少可信执行身份。');
        return this.research.invoke(input, {
          projectId,
          sessionId,
          runId,
          instanceId,
          signal,
          isStopping: () => this.harness.isStopping,
        });
      },
      'research.progress': (input, context) => this.research.progress(input, context),
    });
  }
  protected override checkExecutionContext(context: CallContext): void {
    this.harness.checkExecutionContext(context);
  }
  protected override taskResearchPort(): TaskResearchPort {
    return (
      super.taskResearchPort() ?? {
        graphs: async (input, context) => {
          const result = await this.modulePort(context, 'projects').call('research.graphs', input);
          return {
            graphs: result.descriptions.map(({ definition, name }) => ({ definition, name })),
            ...(result.nextOffset === undefined ? {} : { nextOffset: result.nextOffset }),
          };
        },
        start: async (input, context, catalog = []) => {
          const signal = AbortSignal.any(context.signal ? [context.signal] : []);
          const sources = structuredClone(catalog);
          const check = () => {
            signal.throwIfAborted();
            for (const item of sources) {
              this.library.checkSelection(item);
              const current = this.library.get(item.sourceId);
              if (current.version !== item.version || current.revision !== item.revision)
                throw new OperationError('contentChanged', '任务题录在科研受理期间已变化。');
            }
          };
          check();
          this.graphAdmissions.set(signal, check);
          try {
            return await this.modulePort({ ...context, signal }, 'projects').call(
              'research.requestGraph',
              input,
            );
          } finally {
            this.graphAdmissions.delete(signal);
          }
        },
      }
    );
  }
  private async authorizeGraphMaterials(
    input: Pick<
      ResearchModuleInputs['research.startGraph'],
      'projectId' | 'sessionId' | 'materials'
    >,
    context: Pick<CallContext, 'signal'>,
    original?: Pick<GraphBinding, 'libraryId'>,
  ): Promise<Pick<GraphBinding, 'libraryId'> & { check(): void }> {
    const hasLibrary = input.materials.some(
      (item) =>
        item.ref.source === 'library' ||
        item.ref.source === 'note' ||
        item.ref.source === 'analysis',
    );
    const libraryId = original
      ? original.libraryId
      : hasLibrary
        ? this.library.status().id
        : undefined;
    const resources = this.instructionResources({
      moduleId: 'harness',
      role: 'host',
      principal: { kind: 'agent', id: input.sessionId },
      projectId: input.projectId,
      sessionId: input.sessionId,
      ...(context.signal ? { signal: context.signal } : {}),
    });
    const check = () => {
      if (libraryId && this.library.status().id !== libraryId)
        throw new OperationError('instanceMismatch', '科研材料的原文献库身份已变化。');
      resources.check(input.materials);
    };
    check();
    for (const material of input.materials) {
      let current: ResourceDescriptor;
      try {
        current = await resources.port.describe(material.ref);
      } finally {
        check();
      }
      if (!isDeepStrictEqual(current.ref, material.ref) || current.basis !== material.basis)
        throw new OperationError('contentChanged', '科研材料身份或版本已变化。');
      if (!current.capabilities.read)
        throw new OperationError(
          'unavailable',
          current.unavailableReason ?? '科研材料当前不可读。',
        );
    }
    return { ...(libraryId ? { libraryId } : {}), check };
  }

  startGraph(
    input: HarnessModuleInputs['harness.startGraph'],
  ): Promise<HarnessModuleOutputs['harness.startGraph']> {
    return this.modulePort(
      { moduleId: 'research', role: 'host', principal: { kind: 'system', id: 'source-graph' } },
      'research',
    ).call('harness.startGraph', input);
  }
  startResearchGraph(
    input: ResearchModuleInputs['research.startGraph'],
  ): Promise<ResearchModuleOutputs['research.startGraph']> {
    return this.modulePort(
      { moduleId: 'research', role: 'host', principal: { kind: 'system', id: 'research' } },
      'research',
    ).call('research.startGraph', input);
  }
  protected override checkInstructionContext(context: CallContext): void {
    if (
      context.moduleId !== 'harness' ||
      context.role !== 'host' ||
      context.principal.kind !== 'agent' ||
      context.principal.id !== context.sessionId ||
      !context.projectId ||
      !context.sessionId ||
      context.runId ||
      context.instanceId
    )
      throw new OperationError('permissionDenied', '缺少可信指令接收者。');
    this.harness.getSession(context.projectId, context.sessionId);
  }
  protected override resourceUsed(
    context: CallContext,
    ref: ResourceRef | { source: 'project'; projectId: string },
  ): void {
    this.harness.recordResourceUse(context, ref);
  }
  protected override reportUsed(context: CallContext, evidence: readonly ResourceEvidence[]): void {
    if (context.role === 'host') this.checkInstructionContext(context);
    this.harness.recordReportUse(context, evidence);
  }
  protected override checkReportContext(
    context: CallContext,
    evidence: readonly ResourceEvidence[],
  ): void {
    if (context.role !== 'execution') return;
    this.harness.checkReportContext(context, evidence);
  }
  protected override async executionFileFacts(
    context: CallContext,
  ): Promise<FileExecutionFacts | undefined> {
    if (this.originFacts) return this.originFacts(context);
    const facts = await this.executionFacts(context);
    if (facts.state !== 'verified') return undefined;
    return {
      projectId: facts.projectId,
      sessionId: facts.sessionId,
      runId: facts.runId,
      instanceId: facts.instanceId,
      ...(facts.delegation.state === 'verified'
        ? {
            delegation: {
              delegationId: facts.delegation.delegationId,
              parentInstanceId: facts.delegation.parentInstanceId,
              parentRunId: facts.delegation.parentRunId,
            },
          }
        : {}),
    };
  }
  private async verifyPriorReviewPlan(
    projectId: string,
    sessionId: string,
    runId: string,
    prior: { resource: ResourceEvidence; editId: string },
    context: CallContext,
  ): Promise<ExecutionControlOutputs['resources.verifySave']> {
    const unknown = { saved: 'unknown' as const, associated: false };
    const { ref } = prior.resource;
    this.checkFileHistoryContext(context);
    const current = (await this.harness.executions({ projectId, sessionId, runId, limit: 1 }))
      .runs[0];
    const settings = reviewResponseConfig.safeParse(current?.graph?.config);
    if (
      ref.source !== 'project' ||
      ref.projectId !== projectId ||
      current?.graph?.graphId !== reviewResponseGraphId ||
      !settings.success ||
      !settings.data.prior ||
      !sameEvidence(settings.data.prior, prior.resource) ||
      !current.graph.materials?.some((item) => sameEvidence(item, prior.resource))
    )
      throw new OperationError('permissionDenied', '只能核查本次已受理的原审稿计划。');
    const port = this.modulePort(context, 'harness');
    const { origin } = await port.call('project.editEvidence', {
      projectId,
      fileId: ref.fileId,
      editId: prior.editId,
    });
    if (
      origin?.kind !== 'execution' ||
      origin.projectId !== projectId ||
      origin.sessionId === sessionId
    )
      return unknown;
    const original = (
      await this.harness.executions({
        projectId,
        sessionId: origin.sessionId,
        runId: origin.runId,
        limit: 1,
      })
    ).runs[0];
    if (
      original?.graph?.graphId !== reviewResponseGraphId ||
      original.remoteOutcome === 'unknown' ||
      (!(original.state === 'completed' && original.graphProgress?.kind === 'graph.completed') &&
        !(
          (original.state === 'waiting' || original.state === 'cancelled') &&
          original.graphProgress?.kind === 'graph.waiting' &&
          ['language', 'coverage', 'plan'].includes(original.graphProgress.wait.nodeKey)
        ))
    )
      return unknown;
    const roles = original.graphProgress?.evidence.roleResults ?? [];
    const process = roles.find((item) => item.role === 'process')?.result;
    const report = roles.find((item) => item.role === 'report')?.result;
    if (
      roles.length !== 2 ||
      !report ||
      process?.editId !== prior.editId ||
      !sameEvidence(process.resource, prior.resource)
    )
      return unknown;
    const [processProof, reportProof] = await Promise.all([
      this.verifyRoleSave(projectId, origin.sessionId, origin.runId, process, context),
      this.verifyRoleSave(projectId, origin.sessionId, origin.runId, report, context),
    ]);
    this.checkFileHistoryContext(context);
    return {
      saved:
        processProof.saved === 'confirmed' && reportProof.saved === 'confirmed'
          ? 'confirmed'
          : 'unknown',
      associated: processProof.associated && reportProof.associated,
    };
  }

  private async verifyRoleSave(
    projectId: string,
    sessionId: string,
    runId: string,
    { resource: { ref, basis }, editId }: { resource: ResourceEvidence; editId?: string },
    context: CallContext,
  ): Promise<ExecutionControlOutputs['resources.verifySave']> {
    const unknown = { saved: 'unknown' as const, associated: false };
    if (ref.source !== 'project' || ref.projectId !== projectId) return unknown;
    this.checkFileHistoryContext(context);
    const port = this.modulePort(context, context.role === 'execution' ? 'harness' : 'research');
    await port.call('project.check', { projectId, access: 'read' });
    const linked = await port.call('project.artifacts', {
      projectId,
      sessionId,
      item: { runId, fileId: ref.fileId },
    });
    const associated = linked.some(
      (item) => item.runId === runId && item.fileId === ref.fileId && item.state === 'linked',
    );
    if (!editId) return { ...unknown, associated };
    let edit: ProjectExecutionOutputs['project.editEvidence'];
    try {
      edit = await port.call('project.editEvidence', {
        projectId,
        fileId: ref.fileId,
        editId,
      });
    } catch (error) {
      if (error instanceof OperationError && error.code === 'notFound')
        return { ...unknown, associated };
      throw error;
    }
    const origin = edit.origin;
    const saved =
      edit.id === editId &&
      edit.fileId === ref.fileId &&
      edit.afterEvidence?.basis === basis &&
      isDeepStrictEqual(edit.afterEvidence.ref, ref) &&
      origin?.kind === 'execution' &&
      origin.projectId === projectId &&
      origin.sessionId === sessionId &&
      origin.principal.id === sessionId &&
      origin.runId === runId &&
      Boolean(origin.instanceId);
    return { saved: saved ? 'confirmed' : 'unknown', associated };
  }

  protected override checkFileHistoryContext(context: CallContext): void {
    if (context.principal.kind === 'agent') this.harness.checkFileHistoryContext(context);
  }
  protected override async savedResource(
    context: CallContext,
    resource: ResourceDescriptor,
  ): Promise<ResourceSaveResult> {
    this.checkExecutionContext(context);
    if (resource.ref.source === 'note') return { resource };
    if (
      resource.ref.source !== 'project' ||
      !resource.path ||
      !context.projectId ||
      !context.sessionId ||
      !context.runId
    )
      throw new OperationError('permissionDenied', '保存结果缺少所属执行。');
    const association = await this.harness.recordSavedResource(
      context.projectId,
      context.sessionId,
      context.runId,
      resource.path,
      resource.ref.fileId,
      { resourceBasis: resource.basis },
    );
    this.checkExecutionContext(context);
    return { ...(await super.savedResource(context, resource)), association };
  }
  protected override async createdResource(
    context: CallContext,
    resource: ResourceDescriptor,
    scope: { sessionId?: string; runId?: string },
    operationId: string,
  ): Promise<ResourceSaveResult> {
    if (!scope.sessionId || !scope.runId || resource.ref.source !== 'project' || !resource.path)
      return { resource };
    if (context.role === 'execution') this.checkExecutionContext(context);
    const association = await this.harness.recordSavedResource(
      resource.ref.projectId,
      scope.sessionId,
      scope.runId,
      resource.path,
      resource.ref.fileId,
      { resourceBasis: resource.basis },
      operationId,
    );
    if (context.role === 'execution') this.checkExecutionContext(context);
    return { resource, association };
  }
  executionFacts(context: CallContext): Promise<HarnessModuleOutputs['harness.executionFacts']> {
    // The broker rejects cancelled calls before dispatch; no execution can be verified then.
    if (context.signal?.aborted) return Promise.resolve({ state: 'unknown' });
    return this.modulePort(context, 'kernel').call('harness.executionFacts', {});
  }

  harnessStorage(): HarnessStorage {
    const resources = new Map<string, HarnessProject>();
    const get = (id: string): HarnessProject => {
      const project = this.projects.get(id);
      let resource = resources.get(id);
      if (!resource || resource.internal !== project.internal) {
        resource = {
          id,
          internal: project.internal,
          records: new HarnessRecords(project.internal),
        };
        resources.set(id, resource);
      }
      return resource;
    };
    return {
      get,
      all: () => this.projects.all().map((project) => get(project.project.id)),
      touch: (id) => this.projects.get(id).touch(),
    };
  }
  harnessProgramTools(context: CallContext): ProgramToolsPort {
    const port = this.modulePort(context, 'harness');
    return {
      'programs.environments': (input) => port.call('programs.environments', input),
      'programs.environmentPlan': (input) => port.call('programs.environmentPlan', input),
      'programs.environmentPlanStatus': (input) =>
        port.call('programs.environmentPlanStatus', input),
      'programs.environmentPrepare': (input) => port.call('programs.environmentPrepare', input),
      'programs.start': (input) => port.call('programs.start', input),
      'programs.run': (input) => port.call('programs.run', input),
      'programs.runs': (input) => port.call('programs.runs', input),
      'programs.logs': (input) => port.call('programs.logs', input),
      'programs.cancel': (input) => port.call('programs.cancel', input),
      'programs.reconcile': (input) => port.call('programs.reconcile', input),
    };
  }

  researchTools(context: CallContext): ResearchToolsPort {
    const port = this.modulePort(context, 'harness');
    return {
      'research.acceptAnalysis': (input) => port.call('research.acceptAnalysis', input),
      'research.graphs': (input) => port.call('research.graphs', input),
      'research.graph': (input) => port.call('research.graph', input),
      'research.graphCalls': (input) => port.call('research.graphCalls', input),
      'research.methods': (input) => port.call('research.methods', input),
      'research.method': (input) => port.call('research.method', input),
      'research.attempts': (input) => port.call('research.attempts', input),
      'research.invoke': (input) => port.call('research.invoke', input),
    };
  }
  researchProgress(context: CallContext): ResearchProgressPort {
    const port = this.modulePort(context, 'harness');
    return (input) => port.call('research.progress', input);
  }
  override async initialize(report: (phase: string) => void = () => {}): Promise<void> {
    await super.initialize(report);
    report('initializing-harness');
    await this.harness.initialize();
    report('harness-initialized');
    report('initializing-research');
    for (const project of this.projects.all()) this.research.initialize(project.project.id);
    report('research-initialized');
    const mcp = this.libraryMcpInstallation;
    if (mcp?.enabled === true) {
      report('starting-library-mcp');
      this.libraryMcpOpen = true;
      try {
        this.libraryMcp = await mcp.start(
          this.libraryExternalQueries((...scope) => this.libraryMcpOpen && mcp.authorize(...scope)),
          this.library.status().id,
        );
        if (!this.libraryMcp) throw new OperationError('startupFailed', '文献 MCP 接入未启用。');
      } catch (error) {
        this.libraryMcpOpen = false;
        throw error;
      }
      report('library-mcp-ready');
    }
  }
  protected override async projectOpened(): Promise<void> {
    await super.projectOpened();
    await this.harness.initialize();
    for (const project of this.projects.all()) this.research.initialize(project.project.id);
  }
  protected override async projectReplacing(projectId: string): Promise<void> {
    await super.projectReplacing(projectId);
    await this.harness.releaseProject(projectId);
    this.research.releaseProject(projectId);
  }
  async snapshot(input: BusinessParams<'workbench.snapshot'>): Promise<WorkbenchSnapshot> {
    const { navigationProjectIds: _navigationProjectIds, includeCancelToken, ...scope } = input;
    const port = this.modulePort(
      { moduleId: 'kernel', role: 'host', principal: { kind: 'system', id: 'projection' } },
      'kernel',
    );
    const snapshot: WorkbenchSnapshot = {
      revision: this.revision,
      provider: await port.call('models.status', {}),
      projects: await port.call('projects.list', {}),
      ...(input.projectId
        ? { fileRevision: await port.call('project.fileRevision', { projectId: input.projectId }) }
        : {}),
      ...(await port.call('harness.snapshot', scope)),
    };
    if (!includeCancelToken) delete snapshot.cancelToken;
    return snapshot;
  }

  readonly handlers: Pick<Handlers<BusinessInputs, BusinessOutputs>, RuntimeMethod> = {
    'research.requestGraph': (input, context) => this.research.graphCalls.request(input, context),
    'research.acceptAnalysis': (input, context) => this.research.analyses.accept(input, context),
    'research.graphs': (input) => this.research.graphs.discover(input),
    'research.graph': (input) => this.research.graphs.describe(input),
    'research.graphCalls': (input, context) => this.research.graphCalls.list(input, context),
    'research.methods': async () => {
      return this.research.content.discover();
    },
    'research.method': async (input) => {
      const p = input;
      return this.research.content.resolve(p.methodId, p.version);
    },
    'research.attempts': async (input) => {
      const p = input;
      return this.research.list(p);
    },
    'workbench.snapshot': async (input) => {
      return this.snapshot(input);
    },
    'workbench.watch': async (input) => {
      return this.snapshot(input);
    },
    'provider.configure': async (input) => {
      await this.credentials.save(input.apiKey);
      const value = await this.models.status();
      this.changed();
      return value;
    },
    'provider.setDefaults': async (input) => {
      const value = await this.models.setDefaults(input);
      this.changed();
      return value;
    },
    'provider.profiles': (input) => this.modelConfigs.profiles(input),
    'provider.saveProfile': async (input) => {
      const value = await this.modelConfigs.saveProfile(input);
      this.changed();
      return value;
    },
    'provider.removeProfile': async (input) => {
      await this.modelConfigs.removeProfile(input);
      this.changed();
      return { ok: true };
    },
    'delegation.get': (input) => this.harness.getDelegation(input),
    'delegation.list': (input) => this.harness.listDelegations(input),
    'delegation.cancel': (input) => this.harness.cancelDelegation(input),
    'artifacts.reconcile': async (input) => {
      const p = input;
      return this.harness.reconcile(p.projectId, p.sessionId, p.runId, p.paths);
    },
    'project.restore': async (input) => {
      const p = input;
      const target = await this.projects.get(p.projectId).restore(p.backupId, p.destination);
      const internal = join(target, '.scholoom');
      const identity = JSON.parse(await readFile(join(internal, 'identity.json'), 'utf8')) as {
        id: string;
      };
      const harnessRecords = new HarnessRecords(internal);
      const researchRecords = new ResearchRecords(internal);
      const programRecords = new ProgramRecords(internal);
      try {
        harnessRecords.restore(identity.id);
        researchRecords.restore(identity.id);
        programRecords.restore(identity.id);
      } finally {
        harnessRecords.close();
        researchRecords.close();
        programRecords.close();
      }
      const store = await this.projects.open(target);
      await this.harness.initialize();
      this.changed();
      return store.project;
    },
    'session.create': async (input: BusinessInputs['session.create']) => {
      return this.harness.callSession('session.create', input);
    },
    'session.list': async (input) => {
      return this.harness.list(input);
    },
    'session.search': async (input) => {
      return this.harness.search(input);
    },
    'session.rename': async (input) => {
      const p = input;
      return this.harness.rename(p.projectId, p.sessionId, p.title);
    },
    'session.archive': async (input) => {
      const p = input;
      return this.harness.archive(p.projectId, p.sessionId, p.archived);
    },
    'session.configure': async (input) => {
      const p = input;
      return this.harness.configure(p.projectId, p.sessionId, p.modelConfig);
    },
    'session.send': async (input: BusinessInputs['session.send'], context) =>
      this.harness.callSession('session.send', input, context.workbenchSource),
    'session.cancel': async (input: BusinessInputs['session.cancel']) =>
      this.harness.callSession('session.cancel', input),
  };
  override async close(): Promise<void> {
    this.libraryMcpOpen = false;
    try {
      await this.libraryMcp?.close();
    } finally {
      await this.harness.close();
      this.research.close();
      await super.close();
    }
  }
}
