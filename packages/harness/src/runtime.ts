import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { opendir, readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  AIMessage,
  type BaseMessage,
  coerceMessageLikeToMessage,
  HumanMessage,
  mapStoredMessageToChatMessage,
  ToolMessage,
} from '@langchain/core/messages';
import { isCommand } from '@langchain/langgraph';
import { minimaxModels } from '@scholoom/models';
import { type ModelAccess, modelFailure, type RunModelConfig } from '@scholoom/models/execution';
import {
  atomicPrivateFile,
  failure,
  ManagedNode,
  ProcessAdmission,
  type ProcessReservation,
  privateDirectory,
  ResourceAccess,
} from '@scholoom/platform/node';
import type { CallContext, ErrorInfo } from '@scholoom/protocol/core';
import { compileContract, OperationError } from '@scholoom/protocol/core';
import type {
  ExecutionControlInputs,
  ExecutionControlOutputs,
  GraphBinding,
  GraphExecution,
  GraphProgress,
  GraphResumeInput,
  GraphWait,
} from '@scholoom/protocol/execution';
import { graphWaitSchema, registeredGraphSelectionSchema } from '@scholoom/protocol/execution';
import type {
  CapabilityExecution,
  DelegationInputs,
  DelegationRecord,
  DelegationReport,
  DelegationRequest,
  DelegationRole,
  HarnessInputs,
  HarnessModuleInputs,
  HarnessModuleOutputs,
  HarnessOutputs,
  HarnessSnapshot,
  InstructionContext,
  Message,
  Run,
  Session,
} from '@scholoom/protocol/harness';
import {
  delegationInternalOperations,
  delegationReferenceSchema,
  harnessModuleOperations,
  isContextItems,
  workbenchContextInternalOperations,
} from '@scholoom/protocol/harness';
import {
  isLibraryToolCall,
  type LibraryToolPort,
  libraryOperations,
  libraryToolMethods,
} from '@scholoom/protocol/library';
import type { ModelDefaults, ModelPreference, ModelProfile } from '@scholoom/protocol/models';
import type { ProgramToolsPort } from '@scholoom/protocol/programs';
import {
  type Artifact,
  type HarnessProjectPort,
  type ProjectFilePort,
  type ProjectTargetReadInputs,
  type ProjectTargetReadPort,
  projectTargetReadOperations,
  type TaskPort,
} from '@scholoom/protocol/projects';
import type {
  ResearchGraphStart,
  ResearchProgressPort,
  ResearchRequest,
  ResearchToolsPort,
} from '@scholoom/protocol/research';
import {
  researchGraphStartSchema,
  researchOperations,
  researchRequestSchema,
} from '@scholoom/protocol/research';
import type {
  ExecutionResourcePort,
  ResourceEvidence,
  ResourceInputs,
  ResourceRef,
  ResourceSaveResult,
} from '@scholoom/protocol/resources';
import { resourceCreationOperations, resourceOperations } from '@scholoom/protocol/resources';
import type { ZoteroPort } from '@scholoom/protocol/zotero';
import type Database from 'better-sqlite3';
import { CompositeBackend, FilesystemBackend, registerHarnessProfile } from 'deepagents';
import { and, desc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { createMiddleware, tool as defineTool } from 'langchain';
import { z } from 'zod';
import type { Consumption } from './checkpoint.js';
import { InstructionSaver } from './checkpoint.js';
import {
  claimCheckpoints,
  openCheckpoint,
  prepareScratch,
  sessionScratch,
} from './checkpoint-files.js';
import { configuredDelegationRoles, Delegations, defaultDelegationRole } from './delegations.js';
import { createFileChangeTools } from './file-change-tools.js';
import { ExecutionGraphs } from './graph-registry.js';
import {
  authorizeContextItems,
  type ContextBridge,
  contextItemContent,
  readInstructionContext,
} from './instruction-context.js';
import { programTools } from './program-tools.js';
import { ProjectBackend } from './project-backend.js';
import type { HarnessRecords } from './records.js';
import { publishExecutionStage, RemoteAgent } from './remote-agent.js';
import * as tables from './schema.js';
import { createTaskTools } from './task-tools.js';
import { zoteroTools } from './zotero-tools.js';

registerHarnessProfile('anthropic', {
  generalPurposeSubagent: { enabled: false },
  excludedTools: ['task', 'execute', 'delete'],
  excludedMiddleware: ['AnthropicPromptCachingMiddleware', 'CacheBreakpointMiddleware'],
});

type Active = { controller: AbortController; done: Promise<void> };
type Notify = (projectId?: string, sessionId?: string, sessionsChanged?: boolean) => void;
export type HarnessProject = {
  readonly id: string;
  readonly internal: string;
  readonly records: HarnessRecords;
};
export type HarnessStorage = {
  get: (projectId: string) => HarnessProject;
  all: () => HarnessProject[];
  touch: (projectId: string) => void;
};
const activeKey = (project: HarnessProject, sessionId: string) => `${project.id}:${sessionId}`;
const now = () => new Date().toISOString();
const historyPrefix = '/conversation_history/';
const executionsContract = compileContract(harnessModuleOperations['harness.executions']);
const waitContract = compileContract({ params: graphWaitSchema, result: true });
const settleTools = async (pending: Set<Promise<unknown>>) => {
  while (pending.size) await Promise.allSettled([...pending]);
};
const track = <T>(pending: Set<Promise<unknown>>, done: Promise<T>): Promise<T> => {
  pending.add(done);
  void done.then(
    () => pending.delete(done),
    () => pending.delete(done),
  );
  return done;
};
const trackBackend = <T extends object>(backend: T, pending: Set<Promise<unknown>>): T =>
  new Proxy(backend, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) =>
        track(
          pending,
          Promise.resolve().then(() => value.apply(target, args)),
        );
    },
  });
const toolPreview = (text: string) => ({
  text: text.slice(0, 16384),
  truncated: text.length > 16384,
});
const visibleText = (message: BaseMessage): string =>
  typeof message.content === 'string'
    ? message.content
    : message.content
        .filter((block) => block.type === 'text')
        .map((block) => ('text' in block ? String(block.text) : ''))
        .join('');

export class Harness {
  private readonly delegationManagers = new WeakMap<HarnessProject, Delegations>();
  private delegationManager(project: HarnessProject): Delegations {
    let manager = this.delegationManagers.get(project);
    if (!manager) {
      manager = new Delegations(
        this.records(project),
        project.id,
        this.delegationOptions.roles ?? [],
        (sessionId) => this.notify(project.id, sessionId),
      );
      this.delegationManagers.set(project, manager);
    }
    return manager;
  }
  delegationRoles() {
    return { roles: configuredDelegationRoles(this.delegationOptions.roles ?? []) };
  }
  delegate(input: DelegationRequest, context: CallContext) {
    this.checkExecutionContext(context);
    return this.delegationManager(this.projects.get(context.projectId!)).delegate(input, context);
  }
  getDelegation(
    input: DelegationInputs['delegation.get'],
    context?: CallContext,
  ): DelegationRecord {
    this.getSession(input.projectId, input.sessionId);
    if (context) {
      this.checkExecutionContext(context);
      if (context.projectId !== input.projectId || context.sessionId !== input.sessionId)
        throw new OperationError('permissionDenied', '委派不属于当前会话。');
    }
    return this.delegationManager(this.projects.get(input.projectId)).get(
      input.sessionId,
      input.delegationId,
    );
  }
  listDelegations(input: DelegationInputs['delegation.list']) {
    this.getSession(input.projectId, input.sessionId);
    return this.delegationManager(this.projects.get(input.projectId)).list(input);
  }
  cancelDelegation(input: DelegationInputs['delegation.cancel'], context?: CallContext) {
    this.getDelegation(input, context);
    return this.delegationManager(this.projects.get(input.projectId)).cancel(
      input.sessionId,
      input.delegationId,
      context,
    );
  }
  waitDelegation(input: { delegationId: string; waitMs?: number }, context: CallContext) {
    this.checkExecutionContext(context);
    return this.delegationManager(this.projects.get(context.projectId!)).wait(
      input.delegationId,
      context,
      input.waitMs,
    );
  }
  reportDelegation(input: DelegationReport, context: CallContext) {
    this.checkExecutionContext(context);
    this.delegationManager(this.projects.get(context.projectId!)).report(context, input);
    return { ok: true as const };
  }
  executionFacts(context: CallContext): HarnessModuleOutputs['harness.executionFacts'] {
    if (context.role !== 'execution' || context.principal.kind !== 'agent')
      throw new OperationError('permissionDenied', '执行事实需要宿主绑定的Agent上下文。');
    const { projectId, sessionId, runId, instanceId } = context;
    if (!projectId || !sessionId || !runId || !instanceId) return { state: 'unknown' };
    if (context.principal.id !== sessionId)
      throw new OperationError('permissionDenied', '执行主体与所属会话不匹配。');
    try {
      this.checkExecutionContext(context);
    } catch (error) {
      if (error instanceof OperationError && ['instanceMismatch', 'notFound'].includes(error.code))
        return { state: 'unknown' };
      throw error;
    }
    const records = this.records(this.projects.get(projectId));
    const instance = records
      .select()
      .from(tables.instances)
      .where(eq(tables.instances.id, instanceId))
      .get()!.value;
    const record = records
      .select()
      .from(tables.delegations)
      .where(eq(tables.delegations.childInstanceId, instanceId))
      .get()?.value;
    return {
      state: 'verified',
      principal: { kind: 'agent', id: context.principal.id },
      projectId,
      sessionId,
      runId,
      instanceId,
      delegation: !instance.parentInstanceId
        ? { state: 'none' }
        : record &&
            record.childInstanceId === instanceId &&
            record.projectId === projectId &&
            record.sessionId === sessionId &&
            record.parentRunId === runId &&
            record.parentInstanceId === instance.parentInstanceId
          ? {
              state: 'verified',
              delegationId: record.id,
              parentInstanceId: record.parentInstanceId,
              parentRunId: record.parentRunId,
            }
          : { state: 'unknown' },
      instructionContext: { state: 'unknown', reason: 'notCaptured' },
      tool: { state: 'unknown', reason: 'notBound' },
    };
  }
  private readonly hostInstanceId = randomUUID();
  private readonly repositories = new Map<string, HarnessRecords>();
  private repository(project: HarnessProject) {
    this.repositories.set(project.internal, project.records);
    return project.records;
  }

  private records(project: HarnessProject) {
    return this.repository(project).db;
  }
  private unconfirmedInstance(project: HarnessProject, sessionId?: string) {
    return this.records(project)
      .select({ value: tables.instances.value })
      .from(tables.instances)
      .leftJoin(tables.runs, eq(tables.instances.runId, tables.runs.id))
      .where(
        and(
          sql`json_extract(${tables.instances.value}, '$.state') != 'exited'`,
          sessionId
            ? or(eq(tables.runs.sessionId, sessionId), sql`${tables.runs.id} IS NULL`)
            : undefined,
        ),
      )
      .get();
  }
  private port(
    project?: HarnessProject,
    sessionId?: string,
    signal?: AbortSignal,
  ): HarnessProjectPort {
    return this.projectPort({
      moduleId: 'harness',
      role: 'host',
      principal: { kind: 'system', id: 'host' },
      ...(project ? { projectId: project.id } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(signal ? { signal } : {}),
    });
  }
  private async currentPath(project: HarnessProject, fileId: string): Promise<string> {
    const location = (
      await this.port(project)['files.resolve']({ projectId: project.id, fileIds: [fileId] })
    )[0];
    if (location?.state !== 'present')
      throw new OperationError('notFound', '原材料当前位置不可用。');
    return location.path;
  }
  private initialized = new WeakSet<HarnessProject>();
  private catalogContext(project: HarnessProject, sessionId: string, context: CallContext): void {
    const libraryId = this.records(project)
      .select()
      .from(tables.meta)
      .where(eq(tables.meta.key, `catalog-library-context:${sessionId}`))
      .get()?.value;
    if (!libraryId) return;
    const catalog = this.contextBridge?.catalog?.(context);
    if (!catalog) throw new OperationError('unavailable', '题录选择授权提供者不可用。');
    catalog.check(libraryId);
  }
  private rememberCatalog(project: HarnessProject, sessionId: string, libraryId: string): void {
    const records = this.records(project),
      key = `catalog-library-context:${sessionId}`;
    const previous = records
      .select()
      .from(tables.meta)
      .where(eq(tables.meta.key, key))
      .get()?.value;
    if (previous && previous !== libraryId)
      throw new OperationError('instanceMismatch', '会话已使用的文献库身份发生变化。');
    records.transaction(() => {
      records.insert(tables.meta).values({ key, value: libraryId }).onConflictDoNothing().run();
      records
        .insert(tables.meta)
        .values({ key: `library-context:${sessionId}`, value: '1' })
        .onConflictDoNothing()
        .run();
    });
  }
  private released = new WeakSet<HarnessProject>();
  private active = new Map<string, Active>();
  private stopped = false;
  get isStopping(): boolean {
    return this.stopped;
  }
  recordResourceUse(
    context: CallContext,
    ref: ResourceRef | { source: 'project'; projectId: string },
  ): void {
    this.checkExecutionContext(context);
    if (!context.projectId) throw new OperationError('instanceMismatch', '缺少工作项目。');
    const project = this.projects.get(context.projectId);
    const libraryResource =
      ref.source === 'library' || ref.source === 'note' || ref.source === 'analysis';
    const key = libraryResource
      ? `library-context:${context.sessionId}`
      : `target-read-context:${context.sessionId}`;
    if (!libraryResource && ref.projectId === context.projectId) return;
    const records = this.records(project);
    const previous: string[] = libraryResource
      ? []
      : JSON.parse(
          records.select().from(tables.meta).where(eq(tables.meta.key, key)).get()?.value ?? '[]',
        );
    const value = libraryResource
      ? '1'
      : JSON.stringify([...new Set([...previous, ref.projectId])]);
    records
      .insert(tables.meta)
      .values({ key, value })
      .onConflictDoUpdate({ target: tables.meta.key, set: { value } })
      .run();
  }
  checkReportContext(context: CallContext, evidence: readonly ResourceEvidence[]) {
    const facts = this.executionFacts(context);
    if (facts.state !== 'verified' || facts.delegation.state === 'unknown')
      throw new OperationError('unavailable', '报告来源缺少可信执行范围。');
    if (facts.delegation.state === 'verified') {
      const delegations = this.delegationManager(this.projects.get(facts.projectId));
      for (const item of evidence) delegations.checkReadable(context, item.ref, item.basis);
    }
    return facts;
  }
  recordReportUse(context: CallContext, evidence: readonly ResourceEvidence[]): void {
    let childInstanceId: string | undefined;
    if (context.role === 'host') {
      const resources = this.contextBridge?.resources?.(context);
      if (!resources) throw new OperationError('unavailable', '报告来源授权提供者不可用。');
      resources.check(evidence);
    } else {
      const facts = this.checkReportContext(context, evidence);
      if (facts.delegation.state === 'verified') childInstanceId = facts.instanceId;
    }
    if (!context.projectId || !context.sessionId)
      throw new OperationError('instanceMismatch', '报告来源缺少执行归属。');
    const project = this.projects.get(context.projectId);
    if (childInstanceId)
      this.instructionEvidence(project, context.sessionId, evidence, childInstanceId);
    this.instructionEvidence(project, context.sessionId, evidence);
    if (context.role === 'execution')
      for (const item of evidence) this.recordResourceUse(context, item.ref);
  }
  private instructionEvidence(
    project: HarnessProject,
    sessionId: string,
    items: readonly ResourceEvidence[] = [],
    instanceId?: string,
  ): ResourceEvidence[] {
    const key = instanceId
      ? `instruction-report-context:${sessionId}:${instanceId}`
      : `instruction-resource-context:${sessionId}`;
    const evidence = new Map<string, ResourceEvidence>(
      (
        JSON.parse(
          this.records(project).select().from(tables.meta).where(eq(tables.meta.key, key)).get()
            ?.value ?? '[]',
        ) as ResourceEvidence[]
      ).map((item) => [JSON.stringify(item.ref), item]),
    );
    if (items.length) {
      for (const item of items)
        evidence.set(JSON.stringify(item.ref), { ref: item.ref, basis: item.basis });
      const value = JSON.stringify([...evidence.values()]);
      this.records(project)
        .insert(tables.meta)
        .values({ key, value })
        .onConflictDoUpdate({ target: tables.meta.key, set: { value } })
        .run();
    }
    return [...evidence.values()];
  }
  checkExecutionContext(context: CallContext): void {
    const { projectId, sessionId, runId, instanceId } = context;
    if (
      !projectId ||
      !sessionId ||
      !runId ||
      !instanceId ||
      this.stopped ||
      context.signal?.aborted
    )
      throw new OperationError('instanceMismatch', '缺少有效执行身份。');
    const project = this.projects.get(projectId);
    const active = this.active.get(activeKey(project, sessionId));
    if (
      !active ||
      active.controller.signal.aborted ||
      this.latestRun(project, sessionId)?.id !== runId
    )
      throw new OperationError('instanceMismatch', '执行尝试已失效。');
    this.session(project, sessionId);
    let currentId: string | undefined = instanceId;
    const visited = new Set<string>();
    while (currentId) {
      if (visited.has(currentId))
        throw new OperationError('instanceMismatch', '执行实例归属无效。');
      visited.add(currentId);
      const current: tables.RunInstance | undefined = this.records(project)
        .select()
        .from(tables.instances)
        .where(eq(tables.instances.id, currentId))
        .get()?.value;
      if (
        current?.hostInstanceId !== this.hostInstanceId ||
        current.runId !== runId ||
        current.state !== 'running'
      )
        throw new OperationError('instanceMismatch', '执行实例资格已撤销。');
      currentId = current.parentInstanceId;
    }
  }
  checkFileHistoryContext(context: CallContext): void {
    this.checkExecutionContext(context);
    const project = this.projects.get(context.projectId as string);
    const instance = this.records(project)
      .select()
      .from(tables.instances)
      .where(eq(tables.instances.id, context.instanceId as string))
      .get()?.value;
    if (instance?.parentInstanceId)
      throw new OperationError('permissionDenied', '子执行未获整个文件历史读取权限。');
  }
  private readonly capabilityReservations = new AsyncLocalStorage<ProcessReservation>();
  private readonly capabilityExecutors = new Map<
    string,
    {
      context: CallContext;
      execute: (input: CapabilityExecution, reservation: ProcessReservation) => Promise<void>;
    }
  >();
  async executeCapability(input: CapabilityExecution, context: CallContext): Promise<void> {
    if (input.execution?.kind === 'registered') this.graphs.resolve(input.execution);
    if (input.execution?.kind === 'registered' || input.resume)
      throw new OperationError('unavailable', '已登记图及等待恢复尚未接线。');
    const executor = context.runId ? this.capabilityExecutors.get(context.runId) : undefined;
    const reservation = this.capabilityReservations.getStore();
    if (
      !executor ||
      !reservation ||
      context.role !== 'execution' ||
      (['projectId', 'sessionId', 'runId', 'instanceId'] as const).some(
        (key) => context[key] !== executor.context[key],
      )
    )
      throw new OperationError('instanceMismatch', '能力执行不属于当前已准入的推进。');
    context.signal?.throwIfAborted();
    await executor.execute(input, reservation);
  }
  private pendingArtifacts = new Map<
    string,
    {
      projectId: string;
      sessionId: string;
      artifact: Artifact;
      receipt: string;
      basis?: string;
      resourceBasis?: string;
    }
  >();
  constructor(
    private readonly projects: HarnessStorage,
    private readonly model: Pick<ModelAccess, 'execution'> & {
      credentials: Pick<ModelAccess['credentials'], 'status'>;
    },
    private readonly configs: { load: () => Promise<ModelDefaults> },
    private readonly researchTools: (context: CallContext) => ResearchToolsPort,
    private readonly libraryTools: (context: CallContext) => LibraryToolPort,
    private readonly notify: Notify,
    private readonly projectPort: (context: CallContext) => HarnessProjectPort,
    private readonly projectFiles: (context: CallContext) => ProjectFilePort,
    private readonly researchProgress: (context: CallContext) => ResearchProgressPort,
    private readonly processes = new ProcessAdmission(),
    private readonly workerEntry?: URL,
    private readonly graphs = new ExecutionGraphs(),
    private readonly targetFiles?: (context: CallContext) => ProjectTargetReadPort & {
      check: (targetIds: Iterable<string>) => void;
    },
    private readonly contextBridge?: ContextBridge,
    private readonly executionResources?: (context: CallContext) => ExecutionResourcePort,
    private readonly taskPort?: (context: CallContext) => TaskPort,
    private readonly delegationOptions: {
      roles?: readonly DelegationRole[];
      resolveProfile?: (id: string, context: CallContext) => Promise<ModelProfile>;
    } = {},
    private readonly programs?: {
      port(context: CallContext): ProgramToolsPort;
      settle(context: CallContext): Promise<void>;
    },
    private readonly zotero?: (context: CallContext) => ZoteroPort,
    private readonly researchHandoff?: (
      input: ResearchGraphStart,
      check: () => void,
      signal: AbortSignal,
    ) => Promise<{ invocationId: string; instructionId: string; runId: string }>,
    private readonly literatureRuntimePort?: (
      input: import('@scholoom/protocol/research').ResearchModuleInputs['research.literatureRuntime'],
      context: CallContext,
    ) => Promise<import('@scholoom/protocol/research').LiteratureRuntimeResult>,
    private readonly graphMaterials?: (
      graph: Extract<GraphExecution, { kind: 'registered' }>,
      context: CallContext,
      bind: boolean,
    ) => Promise<Pick<GraphBinding, 'libraryId'> & { check(): void }>,
    private readonly roleSaveProof?: (
      input: ExecutionControlInputs['resources.verifySave'],
      context: CallContext,
    ) => Promise<ExecutionControlOutputs['resources.verifySave']>,
  ) {}

  async initialize(): Promise<void> {
    for (const project of this.projects.all()) {
      if (this.initialized.has(project)) continue;
      this.initialized.add(project);
      this.delegationManager(project).initialize();
      const directory = join(project.internal, 'pending-artifacts');
      await privateDirectory(directory);
      for (const entry of (await readdir(directory)).slice(0, 100)) {
        const receipt = join(directory, entry);
        try {
          const pending = await this.readArtifactReceipt(project, receipt);
          this.pendingArtifacts.set(
            `${project.id}:${pending.artifact.runId}:${pending.artifact.path}`,
            pending,
          );
        } catch {
          /* Preserve unreadable receipts for diagnosis. */
        }
      }
      for (const row of this.records(project).select().from(tables.runs).all()) {
        if (['queued', 'running', 'cancelling'].includes(row.value.state)) {
          this.interruptTools(project, row.value);
          this.setRun(project, { ...row.value, state: 'interrupted', remoteOutcome: 'unknown' });
        }
      }
    }
  }

  private async readArtifactReceipt(project: HarnessProject, receipt: string) {
    const item = JSON.parse(await readFile(receipt, 'utf8')) as {
      sessionId: string;
      artifact: Artifact;
      basis?: string;
      resourceBasis?: string;
    };
    return {
      projectId: project.id,
      sessionId: item.sessionId,
      artifact: { ...item.artifact, state: 'unknown' as const },
      receipt,
      ...(item.basis ? { basis: item.basis } : {}),
      ...(item.resourceBasis ? { resourceBasis: item.resourceBasis } : {}),
    };
  }

  create(projectId: string, title?: string): Session {
    const project = this.projects.get(projectId);
    const value: Session = {
      id: randomUUID(),
      projectId,
      title: title?.trim() || '新会话',
      titleSource: title?.trim() ? 'manual' : 'default',
      updatedAt: now(),
      state: 'completed',
    };
    this.records(project).transaction((tx) => {
      tx.insert(tables.sessions).values({ id: value.id, value }).run();
      tx.insert(tables.meta)
        .values({ key: `scratch-isolated:${value.id}`, value: 'true' })
        .run();
    });
    this.projects.touch(project.id);
    this.notify(projectId, undefined, true);
    return value;
  }

  list(input: HarnessInputs['session.list']): HarnessOutputs['session.list'] {
    const project = this.projects.get(input.projectId);
    const updated = sql<string>`json_extract(${tables.sessions.value}, '$.updatedAt')`;
    const cursor = input.cursor;
    const limit = Math.min(input.limit ?? 50, 100);
    const rows = this.records(project)
      .select()
      .from(tables.sessions)
      .where(
        and(
          sql`coalesce(json_extract(${tables.sessions.value}, '$.archived'), 0) = ${input.archived ? 1 : 0}`,
          input.query
            ? sql`instr(lower(json_extract(${tables.sessions.value}, '$.title')), lower(${input.query})) > 0`
            : undefined,
          cursor
            ? or(
                lt(updated, cursor.updatedAt),
                and(eq(updated, cursor.updatedAt), lt(tables.sessions.id, cursor.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(updated), desc(tables.sessions.id))
      .limit(limit + 1)
      .all();
    const more = rows.length > limit;
    const sessions = rows.slice(0, limit).map((row) => row.value);
    const last = sessions.at(-1);
    return {
      sessions,
      ...(more && last ? { nextCursor: { updatedAt: last.updatedAt, id: last.id } } : {}),
    };
  }

  async search(input: HarnessInputs['session.search']): Promise<HarnessOutputs['session.search']> {
    const limit = Math.min(input.limit ?? 50, 100);
    const projects = new Map(
      (await this.port()['projects.list']({})).map((project) => [project.id, project]),
    );
    const results: HarnessOutputs['session.search']['results'] = [];
    const updated = sql<string>`json_extract(${tables.sessions.value}, '$.updatedAt')`;
    for (const store of this.projects.all()) {
      const project = projects.get(store.id);
      if (!project?.recent) continue;
      const rows = this.records(store)
        .select()
        .from(tables.sessions)
        .where(
          input.query
            ? sql`instr(lower(json_extract(${tables.sessions.value}, '$.title')), lower(${input.query})) > 0`
            : undefined,
        )
        .orderBy(desc(updated), desc(tables.sessions.id))
        .limit(limit)
        .all();
      for (const row of rows) results.push({ project, session: row.value });
    }
    results.sort(
      (a, b) =>
        b.session.updatedAt.localeCompare(a.session.updatedAt) ||
        b.session.id.localeCompare(a.session.id),
    );
    return { results: results.slice(0, limit), truncated: results.length > limit };
  }

  rename(projectId: string, sessionId: string, title: string): Session {
    const project = this.projects.get(projectId);
    const normalized = title.trim();
    if (!normalized || Array.from(normalized).length > 200)
      throw new OperationError('invalidRequest', '会话标题应为 1 至 200 字符。');
    const value: Session = {
      ...this.session(project, sessionId),
      title: normalized,
      titleSource: 'manual',
    };
    this.records(project)
      .update(tables.sessions)
      .set({ value })
      .where(eq(tables.sessions.id, sessionId))
      .run();
    this.projects.touch(project.id);
    this.notify(projectId, sessionId, true);
    return value;
  }

  archive(projectId: string, sessionId: string, archived: boolean): Session {
    const project = this.projects.get(projectId);
    const previous = this.session(project, sessionId);
    if (
      archived &&
      (this.active.has(activeKey(project, sessionId)) ||
        ['queued', 'running', 'cancelling'].includes(previous.state))
    )
      throw new OperationError('invalidRequest', '请等待执行停止后再归档会话。');
    if (!!previous.archived === archived) return previous;
    const value = { ...previous, archived };
    this.records(project)
      .update(tables.sessions)
      .set({ value })
      .where(eq(tables.sessions.id, sessionId))
      .run();
    this.projects.touch(project.id);
    this.notify(projectId, sessionId, true);
    return value;
  }

  async configure(
    projectId: string,
    sessionId: string,
    modelConfig: ModelPreference | null,
  ): Promise<Session> {
    const project = this.projects.get(projectId);
    const previous = this.session(project, sessionId);
    const preference = modelConfig ?? {};
    if (preference.model && !minimaxModels.some((item) => item.id === preference.model))
      throw new OperationError('invalidRequest', `模型 ${preference.model} 不在当前模型目录。`);
    if (preference.effort) {
      const model = preference.model ?? (await this.configs.load()).model;
      if (!minimaxModels.find((item) => item.id === model)?.supportsEffort)
        throw new OperationError('invalidRequest', `模型 ${model} 不支持推理强度设置。`);
    }
    const value: Session = { ...previous };
    if (preference.model || preference.effort)
      value.modelConfig = {
        ...(preference.model ? { model: preference.model } : {}),
        ...(preference.effort ? { effort: preference.effort } : {}),
      };
    else delete value.modelConfig;
    this.records(project)
      .update(tables.sessions)
      .set({ value })
      .where(eq(tables.sessions.id, sessionId))
      .run();
    this.projects.touch(project.id);
    this.notify(projectId, sessionId, true);
    return value;
  }

  private async runConfig(session: Session): Promise<RunModelConfig> {
    const defaults = await this.configs.load();
    const model = session.modelConfig?.model ?? defaults.model;
    const option = minimaxModels.find((item) => item.id === model);
    if (!option) throw new OperationError('invalidRequest', `模型 ${model} 不在当前模型目录。`);
    const effort = session.modelConfig?.effort ?? defaults.effort;
    return option.supportsEffort ? { model, effort } : { model };
  }

  private session(project: HarnessProject, id: string): Session {
    const row = this.records(project)
      .select()
      .from(tables.sessions)
      .where(eq(tables.sessions.id, id))
      .get();
    if (!row) throw new OperationError('notFound', '会话不存在。');
    return row.value;
  }

  getSession(projectId: string, sessionId: string): Session {
    return this.session(this.projects.get(projectId), sessionId);
  }

  async executions(
    input: HarnessModuleInputs['harness.executions'],
  ): Promise<HarnessModuleOutputs['harness.executions']> {
    if (!executionsContract.params(input))
      throw new OperationError('invalidRequest', '执行历史选择器或分页参数无效。');
    const project = this.projects.get(input.projectId);
    this.session(project, input.sessionId);
    const records = this.records(project);
    let runId = input.runId;
    let instruction: Message | undefined;
    if (input.instructionId) {
      const accepted = records
        .select({ runId: tables.instructions.runId, instruction: tables.messages.value })
        .from(tables.instructions)
        .leftJoin(
          tables.messages,
          and(
            eq(tables.messages.id, tables.instructions.id),
            eq(tables.messages.sessionId, tables.instructions.sessionId),
          ),
        )
        .where(
          and(
            eq(tables.instructions.id, input.instructionId),
            eq(tables.instructions.sessionId, input.sessionId),
          ),
        )
        .get();
      if (!accepted) return { runs: [] };
      if (!accepted.instruction) throw new OperationError('unavailable', '原指令消息缺失。');
      runId = accepted.runId;
      instruction = accepted.instruction;
    }
    let result: HarnessModuleOutputs['harness.executions'] = {
      runs: [],
      ...(instruction ? { instruction } : {}),
    };
    if (Buffer.byteLength(JSON.stringify(result)) > 512 * 1024)
      throw new OperationError('tooLarge', '执行历史响应超过查询容量。');
    const offset = input.offset ?? 0;
    const limit = input.limit ?? 25;
    const rows = records
      .select({ value: tables.runs.value })
      .from(tables.runs)
      .where(
        and(
          eq(tables.runs.sessionId, input.sessionId),
          runId
            ? eq(tables.runs.id, runId)
            : sql`json_extract(${tables.runs.value}, '$.graph.originInstructionId') = ${input.originInstructionId}`,
        ),
      )
      .orderBy(sql`json_extract(${tables.runs.value}, '$.attempt')`, tables.runs.id)
      .limit(limit + 1)
      .offset(offset)
      .all();
    for (const [index, row] of rows.slice(0, limit).entries()) {
      const candidate = {
        runs: [...result.runs, row.value],
        ...(instruction ? { instruction } : {}),
        ...(index + 1 < rows.length ? { nextOffset: offset + index + 1 } : {}),
      };
      if (Buffer.byteLength(JSON.stringify(candidate)) > 512 * 1024) {
        if (!result.runs.length) throw new OperationError('tooLarge', '执行历史响应超过查询容量。');
        return result;
      }
      result = candidate;
    }
    return result;
  }

  private latestRun(project: HarnessProject, sessionId: string): Run | undefined {
    return this.records(project)
      .select()
      .from(tables.runs)
      .where(eq(tables.runs.sessionId, sessionId))
      .orderBy(desc(sql`json_extract(${tables.runs.value}, '$.attempt')`))
      .limit(1)
      .get()?.value;
  }

  private setRun(project: HarnessProject, value: Run): void {
    this.records(project)
      .insert(tables.runs)
      .values({ id: value.id, sessionId: value.sessionId, value })
      .onConflictDoUpdate({ target: tables.runs.id, set: { value } })
      .run();
    if (this.latestRun(project, value.sessionId)?.id !== value.id) return;
    const session = this.session(project, value.sessionId);
    this.records(project)
      .update(tables.sessions)
      .set({ value: { ...session, state: value.state, updatedAt: now() } })
      .where(eq(tables.sessions.id, session.id))
      .run();
    this.projects.touch(project.id);
    this.notify(project.id, value.sessionId, session.state !== value.state);
  }

  private putMessage(project: HarnessProject, value: Message): void {
    this.records(project)
      .insert(tables.messages)
      .values({ id: value.id, sessionId: value.sessionId, value })
      .onConflictDoUpdate({ target: tables.messages.id, set: { value } })
      .run();
    this.projects.touch(project.id);
    this.notify(project.id, value.sessionId);
  }

  private interruptTools(project: HarnessProject, run: Run): void {
    const rows = this.records(project)
      .select()
      .from(tables.messages)
      .where(
        and(
          eq(tables.messages.sessionId, run.sessionId),
          sql`json_extract(${tables.messages.value}, '$.role') = 'tool'`,
          sql`json_extract(${tables.messages.value}, '$.state') = 'streaming'`,
          sql`json_extract(${tables.messages.value}, '$.tool.runId') = ${run.id}`,
        ),
      )
      .all();
    for (const { value } of rows) this.putMessage(project, { ...value, state: 'unknown' });
  }

  private acceptedInstruction(
    project: HarnessProject,
    input: HarnessInputs['session.send'],
    selection?: Extract<GraphExecution, { kind: 'registered' }>,
  ): HarnessOutputs['session.send'] | undefined {
    const previous = this.records(project)
      .select()
      .from(tables.instructions)
      .where(eq(tables.instructions.id, input.instructionId))
      .get();
    if (previous) {
      const original = this.records(project)
        .select()
        .from(tables.messages)
        .where(eq(tables.messages.id, input.instructionId))
        .get();
      if (
        previous.sessionId !== input.sessionId ||
        original?.value.text !== input.text ||
        JSON.stringify(original.value.materials) !== JSON.stringify(input.materials) ||
        JSON.stringify(original.value.materialFileIds ?? []) !==
          JSON.stringify(input.materialFileIds ?? []) ||
        !isDeepStrictEqual(original.value.contextItems ?? [], input.contextItems ?? [])
      )
        throw new OperationError('invalidRequest', '指令身份已用于其他内容。');
      if (selection) {
        const accepted = this.records(project)
          .select()
          .from(tables.runs)
          .where(eq(tables.runs.id, previous.runId))
          .get()?.value.graph;
        if (
          !accepted ||
          accepted.graphId !== selection.graphId ||
          accepted.version !== selection.version ||
          !isDeepStrictEqual(accepted.config, selection.config) ||
          !isDeepStrictEqual(accepted.materials ?? [], selection.materials)
        )
          throw new OperationError('invalidRequest', '原指令已绑定另一图。');
      }
      return { instructionId: previous.id, runId: previous.runId };
    }
    return undefined;
  }

  async send(
    input: HarnessInputs['session.send'],
    source?: CallContext['workbenchSource'],
    selection?: Extract<GraphExecution, { kind: 'registered' }>,
    admit?: () => void,
    origin?: 'agent',
  ): Promise<{ instructionId: string; runId: string }> {
    if (
      selection &&
      !compileContract({ params: registeredGraphSelectionSchema, result: true }).params(selection)
    )
      throw new OperationError('invalidRequest', '图启动选择不能声明宿主绑定。');
    if (input.contextItems && !isContextItems(input.contextItems))
      throw new OperationError('invalidRequest', '显式上下文项不符合容量及结构约定。');
    input = structuredClone(input);
    if (selection) selection = structuredClone(selection);
    if (this.stopped) throw new OperationError('shuttingDown', '内核正在停止。');
    const project = this.projects.get(input.projectId);
    const session = this.session(project, input.sessionId);
    const previous = this.acceptedInstruction(project, input, selection);
    if (previous) return previous;
    ManagedNode.requireAvailable();
    let prior = this.latestRun(project, input.sessionId);
    if (prior?.graph && ['waiting', 'completed', 'cancelled'].includes(prior.state))
      await this.active.get(activeKey(project, session.id))?.done;
    prior = this.latestRun(project, input.sessionId);
    if (selection && this.active.has(activeKey(project, session.id)))
      throw new OperationError('invalidRequest', '请先等待当前执行停止后选择新图。');
    const selectedGraph = (run: Run | undefined) =>
      selection ??
      (run?.graph && run.state !== 'completed'
        ? {
            kind: 'registered' as const,
            graphId: run.graph.graphId,
            version: run.graph.version,
            config: run.graph.config,
            materials: run.graph.materials ?? [],
            ...(run.graph.libraryId ? { libraryId: run.graph.libraryId } : {}),
            workDomain:
              project.id === 'application'
                ? {
                    kind: 'application' as const,
                    projectId: 'application' as const,
                    sessionId: session.id,
                  }
                : { kind: 'project' as const, projectId: project.id, sessionId: session.id },
          }
        : undefined);
    let registered = selectedGraph(prior);
    let factory: ReturnType<ExecutionGraphs['resolve']> | undefined;
    if (registered) {
      if (
        registered.workDomain.projectId !== project.id ||
        registered.workDomain.sessionId !== session.id
      )
        throw new OperationError('permissionDenied', '图工作域不属于当前会话。');
      factory = this.graphs.resolve(registered);
    }
    const admissionContext: CallContext = {
      moduleId: 'harness',
      role: 'host',
      principal: { kind: 'agent', id: session.id },
      projectId: project.id,
      sessionId: session.id,
    };
    try {
      await this.port(project)['project.check']({ projectId: project.id, access: 'send' });
      await authorizeContextItems(this.contextBridge, admissionContext, input.contextItems ?? []);
      if (
        (!registered || factory?.definition.requiresModel) &&
        !(await this.model.credentials.status()).configured
      )
        throw new OperationError('credentialUnavailable', '请先配置 MiniMax API Key。');
      if (input.materialFileIds && input.materialFileIds.length !== input.materials.length)
        throw new OperationError('invalidRequest', '材料身份数量不一致。');
      for (const [index, path] of input.materials.entries()) {
        await this.port(project)['project.check']({ projectId: project.id, access: 'read' });
        const identity = input.materialFileIds?.[index];
        if (identity && (await this.currentPath(project, identity)) !== path)
          throw new OperationError('contentChanged', '附加材料位置已变化，请重新选择后发送。');
        await this.port(project)['project.path']({ projectId: project.id, path });
      }
    } catch (error) {
      const accepted = this.acceptedInstruction(project, input, selection);
      if (accepted) return accepted;
      throw error;
    }
    let run = this.latestRun(project, input.sessionId);
    registered = selectedGraph(run);
    factory = registered ? this.graphs.resolve(registered) : undefined;
    const replay = this.acceptedInstruction(project, input, selection);
    if (replay) return replay;
    let busy = this.active.has(activeKey(project, input.sessionId));
    if (selection && busy)
      throw new OperationError('invalidRequest', '请先等待当前执行停止后选择新图。');
    const incompatible = () =>
      !!registered &&
      !!run &&
      (!run.graph ||
        registered.graphId !== run.graph.graphId ||
        registered.version !== run.graph.version ||
        factory?.definition.stateFormatVersion !== run.graph.stateFormatVersion ||
        !isDeepStrictEqual(registered.materials, run.graph.materials ?? []) ||
        !isDeepStrictEqual(registered.config, run.graph.config));
    const canResume = () =>
      !selection &&
      !busy &&
      !!run &&
      run.state !== 'completed' &&
      !incompatible() &&
      !(registered && run.state === 'cancelled');
    let resuming = canResume();
    let originInstructionId = selection ? input.instructionId : run?.graph?.originInstructionId;
    if (!busy && !resuming) {
      const modelConfig =
        registered && !factory?.definition.requiresModel
          ? undefined
          : await this.runConfig(session);
      busy = this.active.has(activeKey(project, input.sessionId));
      run = this.latestRun(project, input.sessionId);
      registered = selectedGraph(run);
      factory = registered ? this.graphs.resolve(registered) : undefined;
      const replay = this.acceptedInstruction(project, input, selection);
      if (replay) return replay;
      if (selection && busy)
        throw new OperationError('invalidRequest', '请先等待当前执行停止后选择新图。');
      resuming = canResume();
      originInstructionId = selection ? input.instructionId : run?.graph?.originInstructionId;
      if (!busy && !resuming)
        run = {
          id: randomUUID(),
          sessionId: session.id,
          attempt: (run?.attempt ?? 0) + 1,
          state: 'queued',
          ...(modelConfig && (!registered || factory?.definition.requiresModel)
            ? { modelConfig }
            : {}),
        };
    }
    if (resuming && run) {
      const { error: _error, ...continuing } = run;
      run = { ...continuing, state: 'queued' };
    }
    let graphAuthority: (Pick<GraphBinding, 'libraryId'> & { check(): void }) | undefined;
    if (registered && factory && run && !busy) {
      if (
        registered.libraryId ||
        (selection &&
          registered.materials.some(
            (m) =>
              m.ref.source === 'library' || m.ref.source === 'note' || m.ref.source === 'analysis',
          ))
      ) {
        const before = this.latestRun(project, session.id);
        try {
          if (!this.graphMaterials)
            throw new OperationError('unavailable', '图材料宿主核验尚未接线。');
          graphAuthority = await this.graphMaterials(registered, admissionContext, !!selection);
        } catch (error) {
          const replay = this.acceptedInstruction(project, input, selection);
          if (replay) return replay;
          throw error;
        }
        const replay = this.acceptedInstruction(project, input, selection);
        if (replay) return replay;
        if (!isDeepStrictEqual(before, this.latestRun(project, session.id)))
          throw new OperationError('instanceMismatch', '图受理期间当前执行已变化。');
      }
      const libraryId = selection ? graphAuthority?.libraryId : registered.libraryId;
      const checkpointRef = resuming && run.graph ? run.graph.checkpointRef : run.id;
      run = {
        ...run,
        graph: {
          ...(originInstructionId ? { originInstructionId } : {}),
          graphId: registered.graphId,
          version: registered.version,
          config: registered.config,
          materials: registered.materials,
          ...(libraryId ? { libraryId } : {}),
          stateFormatVersion: factory.definition.stateFormatVersion,
          checkpointRef,
          ...(resuming && run.graph?.wait ? { wait: run.graph.wait } : {}),
        },
      };
    }
    const accepted = run as Run;
    if (this.released.has(project) || this.projects.get(project.id) !== project)
      throw new OperationError('instanceMismatch', '项目位置已变化，请重新发送。');
    const reservation = busy ? undefined : this.processes.reserve(true);
    let scheduled = false;
    let persisted = false;
    try {
      let replay: HarnessOutputs['session.send'] | undefined;
      this.records(project).transaction((tx) => {
        replay = this.acceptedInstruction(project, input, selection);
        if (replay) return;
        admit?.();
        graphAuthority?.check();
        if (!origin) {
          const previousRun = this.latestRun(project, session.id);
          const workflow = previousRun && this.workflowRequest(project, previousRun.id);
          if (previousRun && workflow?.state === 'queued')
            this.saveWorkflowRequest(project, previousRun.id, { ...workflow, state: 'cancelled' });
        }
        if (input.contextItems?.length) {
          const resources = this.contextBridge?.resources?.(admissionContext);
          if (!resources) throw new OperationError('unavailable', '执行资源授权适配尚未接线。');
          resources.check(input.contextItems);
        }
        const current = tx
          .select()
          .from(tables.sessions)
          .where(eq(tables.sessions.id, session.id))
          .get()?.value;
        if (!current || current.archived)
          throw new OperationError('invalidRequest', '请先恢复已归档的会话。');
        if (current.titleSource === 'default') {
          const title =
            Array.from(input.text.trim().replace(/\s+/gu, ' ')).slice(0, 40).join('') || '新会话';
          tx.update(tables.sessions)
            .set({ value: { ...current, title, titleSource: 'instruction' } })
            .where(eq(tables.sessions.id, session.id))
            .run();
        }
        tx.insert(tables.instructions)
          .values({
            id: input.instructionId,
            sessionId: session.id,
            runId: accepted.id,
            consumed: false,
          })
          .run();
        tx.insert(tables.messages)
          .values({
            id: input.instructionId,
            sessionId: session.id,
            value: {
              id: input.instructionId,
              sessionId: session.id,
              role: 'user',
              text: input.text,
              materials: input.materials,
              ...(input.materialFileIds ? { materialFileIds: input.materialFileIds } : {}),
              ...(input.contextItems ? { contextItems: input.contextItems } : {}),
              ...(source ? { source: { ...source } } : {}),
              ...(origin ? { origin } : {}),
              state: 'accepted',
              createdAt: now(),
            },
          })
          .run();
      });
      if (replay) return replay;
      persisted = true;
      this.setRun(project, accepted);
      this.notify(project.id, session.id, true);
      if (!busy) {
        this.schedule(project, accepted, resuming, reservation);
        scheduled = true;
      }
      return { instructionId: input.instructionId, runId: accepted.id };
    } catch (error) {
      if (persisted)
        throw new OperationError(
          'outcomeUnknown',
          '指令已保存，后续受理状态待核查；请沿原身份核对。',
        );
      throw error;
    } finally {
      if (!scheduled) reservation?.release();
    }
  }

  private hasPendingInstructions(project: HarnessProject, sessionId: string): boolean {
    return !!this.records(project)
      .select()
      .from(tables.instructions)
      .where(
        and(eq(tables.instructions.sessionId, sessionId), eq(tables.instructions.consumed, false)),
      )
      .limit(1)
      .get();
  }

  private workflowRequest(
    project: HarnessProject,
    runId: string,
  ):
    | {
        input: ResearchGraphStart;
        state: 'queued' | 'starting' | 'accepted' | 'unknown' | 'cancelled';
        receipt?: { invocationId: string; instructionId: string; runId: string };
        error?: ErrorInfo;
      }
    | undefined {
    const stored = this.records(project)
      .select()
      .from(tables.meta)
      .where(eq(tables.meta.key, `workflow:${runId}`))
      .get();
    if (!stored) return undefined;
    const value = JSON.parse(stored.value);
    if (
      !compileContract({ params: researchGraphStartSchema, result: true }).params(value.input) ||
      value.input.projectId !== project.id ||
      !['queued', 'starting', 'accepted', 'unknown', 'cancelled'].includes(value.state)
    )
      throw new OperationError('outcomeUnknown', '科研工作交接记录无法核查，原记录已保留。');
    return value;
  }

  private saveWorkflowRequest(
    project: HarnessProject,
    runId: string,
    value: NonNullable<ReturnType<Harness['workflowRequest']>>,
  ): void {
    this.records(project)
      .insert(tables.meta)
      .values({ key: `workflow:${runId}`, value: JSON.stringify(value) })
      .onConflictDoUpdate({ target: tables.meta.key, set: { value: JSON.stringify(value) } })
      .run();
    this.projects.touch(project.id);
  }

  cancel(projectId: string, sessionId: string): void {
    const project = this.projects.get(projectId);
    this.session(project, sessionId);
    const run = this.latestRun(project, sessionId);
    const active =
      this.active.get(activeKey(project, sessionId)) ??
      this.handoffs.get(activeKey(project, sessionId));
    const workflow = run && this.workflowRequest(project, run.id);
    if (run && workflow?.state === 'queued')
      this.saveWorkflowRequest(project, run.id, { ...workflow, state: 'cancelled' });
    if (run && active) {
      this.setRun(project, { ...run, state: 'cancelling', remoteOutcome: 'unknown' });
      active.controller.abort(new Error('User cancelled'));
    } else if (
      run &&
      (['queued', 'waiting'].includes(run.state) ||
        this.workflowRequest(project, run.id)?.state === 'starting')
    )
      this.setRun(project, { ...run, state: 'cancelled' });
  }

  private readonly handoffs = new Map<
    string,
    { controller: AbortController; done: Promise<void> }
  >();

  private schedule(
    project: HarnessProject,
    run: Run,
    resume = false,
    reservation = this.processes.reserve(true),
  ): void {
    if (this.released.has(project) || this.projects.get(project.id) !== project) {
      reservation.release();
      throw new OperationError('instanceMismatch', '项目位置已变化，停止旧资源上的调度。');
    }
    const controller = new AbortController();
    let entered = false;
    const cancelReservation = () => {
      if (!entered) reservation.release();
    };
    controller.signal.addEventListener('abort', cancelReservation, { once: true });
    const done: Promise<void> = Promise.resolve()
      .then(async () => {
        const scope = { projectId: project.id, sessionId: run.sessionId, runId: run.id };
        publishExecutionStage(scope, 'schedule.admission.request');
        try {
          await reservation.ready;
        } catch (error) {
          publishExecutionStage(scope, 'schedule.admission.rejected', undefined, error);
          throw error;
        }
        publishExecutionStage(scope, 'schedule.admission.response');
        controller.signal.throwIfAborted();
        entered = true;
        if (run.graph)
          await this.executeRegistered(project, run, controller.signal, resume, reservation);
        else await this.execute(project, run, controller.signal, resume, reservation);
      })
      .catch((error) => {
        if (!entered) {
          this.setRun(project, {
            ...run,
            state: controller.signal.aborted
              ? this.stopped
                ? 'interrupted'
                : 'cancelled'
              : 'failed',
            error: modelFailure(error),
            remoteOutcome: 'unknown',
          });
        }
      })
      .finally(async () => {
        controller.signal.removeEventListener('abort', cancelReservation);
        reservation.release();
        const key = activeKey(project, run.sessionId);
        if (this.active.get(key)?.controller === controller) this.active.delete(key);
        const actual = this.latestRun(project, run.sessionId);
        const workflow = this.workflowRequest(project, run.id);
        if (
          !controller.signal.aborted &&
          !this.stopped &&
          actual?.id === run.id &&
          actual.state === 'completed' &&
          !this.hasPendingInstructions(project, run.sessionId) &&
          workflow?.state === 'queued' &&
          this.researchHandoff
        ) {
          const owned = { controller, done };
          this.handoffs.set(key, owned);
          try {
            this.saveWorkflowRequest(project, run.id, { ...workflow, state: 'starting' });
            const receipt = await this.researchHandoff(
              workflow.input,
              () => {
                controller.signal.throwIfAborted();
                const current = this.latestRun(project, run.sessionId);
                if (
                  this.stopped ||
                  this.released.has(project) ||
                  current?.id !== run.id ||
                  current.state !== 'completed' ||
                  this.hasPendingInstructions(project, run.sessionId)
                )
                  throw new OperationError(
                    'permissionDenied',
                    '科研工作已停止或会话已有新的指令。',
                  );
              },
              controller.signal,
            );
            this.saveWorkflowRequest(project, run.id, { ...workflow, state: 'accepted', receipt });
          } catch (error) {
            this.saveWorkflowRequest(project, run.id, {
              ...workflow,
              state: 'unknown',
              error: failure(error),
            });
            const current = this.latestRun(project, run.sessionId);
            if (current?.id === run.id && current.state === 'cancelling')
              this.setRun(project, {
                ...current,
                state: this.stopped ? 'interrupted' : 'cancelled',
              });
            if (current?.id === run.id && current.state === 'completed')
              this.setRun(project, {
                ...current,
                state: 'interrupted',
                error: '科研工作未能确认启动，请核查当前进展后继续。',
              });
          } finally {
            if (this.handoffs.get(key) === owned) this.handoffs.delete(key);
          }
          return;
        }
        if (
          !this.stopped &&
          !actual?.graph &&
          actual?.state === 'completed' &&
          this.hasPendingInstructions(project, run.sessionId)
        )
          void this.scheduleNext(project, run.sessionId, actual.attempt + 1);
      });
    void done.catch((error) =>
      publishExecutionStage(
        { projectId: project.id, sessionId: run.sessionId, runId: run.id },
        'schedule.finalization.failed',
        undefined,
        error,
      ),
    );
    this.active.set(activeKey(project, run.sessionId), { controller, done });
    this.setRun(project, { ...run, state: 'queued' });
  }

  private async scheduleNext(
    project: HarnessProject,
    sessionId: string,
    attempt: number,
  ): Promise<void> {
    try {
      const modelConfig = await this.runConfig(this.session(project, sessionId));
      this.schedule(project, {
        id: randomUUID(),
        sessionId,
        attempt,
        state: 'queued',
        modelConfig,
      });
    } catch {
      // 默认配置不可用时无法创建后续执行；未消费指令保留，可显式继续。
    }
  }

  private async executeRegistered(
    project: HarnessProject,
    initial: Run,
    signal: AbortSignal,
    resume: boolean,
    reservation: ProcessReservation,
  ): Promise<void> {
    let run = initial;
    let database: Database.Database | undefined;
    let release: (() => void) | undefined;
    const instanceId = randomUUID();
    const context: CallContext = {
      moduleId: 'harness',
      role: 'execution',
      principal: { kind: 'agent', id: run.sessionId },
      projectId: project.id,
      sessionId: run.sessionId,
      runId: run.id,
      instanceId,
      signal,
      workDomain:
        project.id === 'application'
          ? { kind: 'application', projectId: 'application', sessionId: run.sessionId }
          : { kind: 'project', projectId: project.id, sessionId: run.sessionId },
    };
    const updateInstance = (state: tables.RunInstance['state']) => {
      const row = this.records(project)
        .select()
        .from(tables.instances)
        .where(eq(tables.instances.id, instanceId))
        .get();
      if (row)
        this.records(project)
          .update(tables.instances)
          .set({ value: { ...row.value, state } })
          .where(eq(tables.instances.id, instanceId))
          .run();
    };
    try {
      signal.throwIfAborted();
      await this.port(project)['project.check']({ projectId: project.id, access: 'send' });
      let binding = run.graph;
      if (!binding || !context.workDomain)
        throw new OperationError('invalidRequest', '缺少持久图绑定或工作域。');
      const graph = {
        kind: 'registered' as const,
        graphId: binding.graphId,
        version: binding.version,
        config: binding.config,
        materials: binding.materials ?? [],
        ...(binding.libraryId ? { libraryId: binding.libraryId } : {}),
        workDomain: context.workDomain,
      };
      const factory = this.graphs.resolve(graph);
      const graphAuthority = binding.libraryId
        ? await this.graphMaterials?.(graph, context, false)
        : undefined;
      if (binding.libraryId && !graphAuthority)
        throw new OperationError('unavailable', '原库身份核验尚未接线。');
      if (factory.definition.stateFormatVersion !== binding.stateFormatVersion)
        throw new OperationError('protocolIncompatible', '图状态格式不兼容，旧记录及成果已保留。');
      if (this.unconfirmedInstance(project, run.sessionId))
        throw new OperationError('outcomeUnknown', '旧图执行停止尚未确认。');
      release = await claimCheckpoints(project.internal, [binding.checkpointRef]);
      const opened = await openCheckpoint(project.internal, binding.checkpointRef);
      database = opened.database;
      if (opened.issue)
        throw new OperationError('protocolIncompatible', '图 checkpoint 不完整，停止原尝试接续。');
      const instruction = (id: string) => {
        const owned = this.records(project)
          .select()
          .from(tables.instructions)
          .where(eq(tables.instructions.id, id))
          .get();
        const message = this.records(project)
          .select()
          .from(tables.messages)
          .where(eq(tables.messages.id, id))
          .get()?.value;
        if (
          owned?.sessionId !== run.sessionId ||
          message?.sessionId !== run.sessionId ||
          message.role !== 'user'
        )
          throw new OperationError('invalidRequest', '图指令不属于当前会话。');
        return {
          instructionId: id,
          text: message.text,
          ...(message.origin ? { origin: message.origin } : {}),
          materials: message.materials,
          ...(message.materialFileIds ? { materialFileIds: message.materialFileIds } : {}),
          ...(message.source ? { source: message.source } : {}),
          ...(message.contextItems ? { contextItems: message.contextItems } : {}),
        };
      };
      const admissionContext: CallContext = {
        moduleId: 'harness',
        role: 'host',
        principal: { kind: 'agent', id: run.sessionId },
        projectId: project.id,
        sessionId: run.sessionId,
        signal,
      };
      const readPending = (after: number) =>
        this.records(project)
          .select()
          .from(tables.instructions)
          .where(
            and(
              eq(tables.instructions.sessionId, run.sessionId),
              eq(tables.instructions.consumed, false),
              gt(tables.instructions.seq, after),
            ),
          )
          .orderBy(tables.instructions.seq)
          .limit(100)
          .all();
      let pending = readPending(0);
      let ids = pending.map((item) => item.id);
      let input: GraphResumeInput | null = null;
      const saver = new InstructionSaver(database, async () => {});
      const latest = await saver.getTuple({ configurable: { thread_id: run.id } });
      if (resume && !latest)
        throw new OperationError('unavailable', '原图 checkpoint 缺失；保留原尝试并停止接续。');
      const persistedWait = (saved: typeof latest, expected?: GraphWait): GraphWait => {
        const candidate = saved?.checkpoint.channel_values.graphWait;
        if (!waitContract.params(candidate))
          throw new OperationError('invalidRequest', '持久图等待不符合共同契约。');
        const wait = candidate as GraphWait;
        if (
          wait.attemptId !== run.id ||
          wait.checkpointRef !== binding?.checkpointRef ||
          saved?.config.configurable?.thread_id !== run.id ||
          (saved.config.configurable?.checkpoint_ns ?? '') !== '' ||
          !factory.definition.waitSchemas?.[wait.inputSchemaRef]
        )
          throw new OperationError('invalidRequest', '图等待不属于当前持久绑定。');
        if (expected && !isDeepStrictEqual(wait, expected))
          throw new OperationError('outcomeUnknown', '等待尚未保存到 checkpoint。');
        if (
          !saved.pendingWrites?.some(
            ([, channel, values]) =>
              channel === '__interrupt__' &&
              (Array.isArray(values) ? values : [values]).some(
                (value) =>
                  value && typeof value === 'object' && 'id' in value && value.id === wait.waitId,
              ),
          )
        )
          throw new OperationError('outcomeUnknown', '等待缺少真实 interrupt 依据。');
        return wait;
      };
      if (
        resume &&
        !binding.wait &&
        latest?.pendingWrites?.some(([, channel]) => channel === '__interrupt__')
      ) {
        // The checkpoint can survive shutdown before the host publishes its wait projection.
        binding = { ...binding, wait: persistedWait(latest) };
        run = { ...run, graph: binding };
      }
      const previousResume = latest?.checkpoint.channel_values.graphResume as
        | GraphResumeInput
        | undefined;
      if (binding.wait && previousResume?.waitId === binding.wait.waitId) input = previousResume;
      else if (binding.wait) {
        if (!ids.length) throw new OperationError('invalidRequest', '等待接续缺少新指令。');
        const schema = factory.definition.waitSchemas?.[binding.wait.inputSchemaRef];
        while (pending.length) {
          const messages = pending.map((item) => ({ id: item.id, ...instruction(item.id) }));
          for (const message of messages)
            await authorizeContextItems(
              this.contextBridge,
              admissionContext,
              message.contextItems ?? [],
            );
          const mapped = factory.resume?.(binding.wait, messages);
          if (
            mapped?.instructionIds.length &&
            mapped.instructionIds.every((id) => ids.includes(id)) &&
            mapped.value !== undefined &&
            schema &&
            compileContract({ params: schema, result: true }).params(mapped.value)
          ) {
            input = {
              attemptId: run.id,
              waitId: binding.wait.waitId,
              instructionIds: mapped.instructionIds,
              value: mapped.value as GraphResumeInput['value'],
            };
            break;
          }
          const last = pending.at(-1);
          if (!last) break;
          pending = readPending(last.seq);
          ids = pending.map((item) => item.id);
        }
        if (!input) {
          signal.throwIfAborted();
          this.setRun(project, {
            ...run,
            state: 'waiting',
            error: '输入未明确满足当前等待；请核对等待要求后重新发送。',
          });
          return;
        }
      }
      const allowed = new Set(ids);
      const checkpointIds = latest?.checkpoint.channel_values.instructionIds;
      const confirmed = JSON.parse(
        this.records(project)
          .select()
          .from(tables.meta)
          .where(eq(tables.meta.key, `consumption:${run.id}`))
          .get()?.value ?? '{"instructionIds":[]}',
      ) as Consumption;
      const rootConfig = { configurable: { thread_id: run.id } };
      const exactTuple = async ({ checkpointId, checkpointNamespace = '' }: Consumption) => {
        const saved = await saver.getTuple({
          configurable: {
            thread_id: run.id,
            checkpoint_ns: checkpointNamespace,
            checkpoint_id: checkpointId,
          },
        });
        if (
          !saved ||
          saved.checkpoint.id !== checkpointId ||
          saved.config.configurable?.thread_id !== run.id ||
          (saved.config.configurable?.checkpoint_ns ?? '') !== checkpointNamespace
        )
          throw new OperationError('invalidRequest', '图消费引用没有对应的精确 checkpoint。');
        const root = checkpointNamespace ? await saver.getTuple(rootConfig) : saved;
        if (checkpointNamespace && (!root || saved.metadata?.parents?.[''] !== root.checkpoint.id))
          throw new OperationError('invalidRequest', '子 checkpoint 不属于当前根控制位置。');
        return { saved, root };
      };
      const durableContexts = (saved: NonNullable<typeof latest>, complete = true) => {
        const values = saved.checkpoint.channel_values;
        const recorded = values.instructionIds;
        const contexts = values.instructions;
        if (
          !Array.isArray(recorded) ||
          new Set(recorded).size !== recorded.length ||
          recorded.some((id) => typeof id !== 'string') ||
          (values.instructionRunId !== undefined && values.instructionRunId !== run.id) ||
          (complete && (values.instructionRunId !== run.id || !Array.isArray(contexts)))
        )
          throw new OperationError('invalidRequest', '图 checkpoint 缺少完整的指令身份。');
        const originals = recorded.map((id) => instruction(id));
        if (
          (complete || (Array.isArray(contexts) && contexts.length)) &&
          (!Array.isArray(contexts) ||
            contexts.length !== recorded.length ||
            originals.some(
              (item) =>
                !isDeepStrictEqual(
                  contexts.find((context) => context?.instructionId === item.instructionId),
                  item,
                ),
            ))
        )
          throw new OperationError('invalidRequest', '图 checkpoint 指令与持久消息不符。');
        return originals;
      };
      const restoredById = new Map<string, InstructionContext>();
      if (latest && Array.isArray(checkpointIds))
        for (const item of durableContexts(latest, false)) {
          const owned = this.records(project)
            .select()
            .from(tables.instructions)
            .where(eq(tables.instructions.id, item.instructionId))
            .get();
          if (owned?.consumed && !confirmed.instructionIds.includes(item.instructionId))
            throw new OperationError('invalidRequest', '图 checkpoint 指令归属无效。');
          restoredById.set(item.instructionId, item);
        }
      if (confirmed.instructionIds.length) {
        // A new root may be durable while its ACK is not; use its verified full cover.
        const currentRoot =
          latest &&
          latest.config.configurable?.thread_id === run.id &&
          (latest.config.configurable?.checkpoint_ns ?? '') === '' &&
          latest.checkpoint.channel_values.instructionRunId === run.id &&
          Array.isArray(latest.checkpoint.channel_values.instructions) &&
          confirmed.instructionIds.every((id) => restoredById.has(id))
            ? latest
            : undefined;
        const saved = currentRoot ?? (await exactTuple(confirmed)).saved;
        const contexts = durableContexts(saved, !!currentRoot || !!confirmed.checkpointNamespace);
        if (
          confirmed.instructionIds.some((id) => !contexts.some((item) => item.instructionId === id))
        )
          throw new OperationError('invalidRequest', '消费覆盖引用未保留全部已确认上下文。');
        for (const item of contexts) restoredById.set(item.instructionId, item);
      }
      const restored = [...restoredById.values()];
      if (previousResume) for (const id of previousResume.instructionIds) allowed.add(id);
      const submitted =
        input?.instructionIds ?? (resume ? restored.map((item) => item.instructionId) : ids);
      const instructions = submitted.map(instruction);
      for (const item of [...restored, ...instructions]) {
        await authorizeContextItems(this.contextBridge, admissionContext, item.contextItems ?? []);
        allowed.add(item.instructionId);
      }
      this.instructionEvidence(
        project,
        run.sessionId,
        [...restored, ...instructions].flatMap((item) => item.contextItems ?? []),
      );
      const confirm = async (value: Consumption) => {
        signal.throwIfAborted();
        this.checkExecutionContext(context);
        const { saved, root } = await exactTuple(value);
        const contexts = durableContexts(saved);
        const recorded = contexts.map((item) => item.instructionId);
        if (value.instructionIds.some((id) => !recorded.includes(id)))
          throw new OperationError('invalidRequest', '图输入缺少已保存的 checkpoint 依据。');
        for (const item of contexts) {
          const owned = this.records(project)
            .select()
            .from(tables.instructions)
            .where(eq(tables.instructions.id, item.instructionId))
            .get();
          if (!allowed.has(item.instructionId) && owned?.consumed)
            throw new OperationError('invalidRequest', '指令未由当前执行采用。');
          await authorizeContextItems(this.contextBridge, context, item.contextItems ?? []);
        }
        this.instructionEvidence(
          project,
          run.sessionId,
          contexts.flatMap((item) => item.contextItems ?? []),
        );
        await authorizeContextItems(
          this.contextBridge,
          context,
          this.instructionEvidence(project, run.sessionId),
        );
        const resumed = root?.checkpoint.channel_values.graphResume as GraphResumeInput | undefined;
        if (
          input &&
          value.instructionIds.some((id) => input.instructionIds.includes(id)) &&
          (!resumed || !isDeepStrictEqual(resumed, input))
        )
          throw new OperationError('invalidRequest', '等待输入尚未保存到 checkpoint。');
        // Recheck instance and synchronous resource authority after asynchronous authorization.
        this.checkExecutionContext(context);
        const resources = this.contextBridge?.resources?.(context);
        const evidence = this.instructionEvidence(project, run.sessionId);
        if (!resources && evidence.length)
          throw new OperationError('unavailable', '执行资源同步授权不可用。');
        resources?.check(evidence);
        let changed: boolean;
        try {
          changed = this.repository(project).confirmConsumption(
            run.sessionId,
            run.id,
            value,
            recorded,
          );
        } catch {
          throw new OperationError('outcomeUnknown', '图 checkpoint 已保存，但消费确认尚待核查。');
        }
        for (const item of contexts) allowed.add(item.instructionId);
        if (changed) {
          this.projects.touch(project.id);
          this.notify(project.id, run.sessionId);
        }
      };
      let progress: GraphProgress | undefined;
      const modelScope = new AsyncLocalStorage<readonly ResourceEvidence[]>();
      const model = run.modelConfig
        ? await this.model.execution(
            async () => {
              this.checkExecutionContext(context);
              graphAuthority?.check();
              this.catalogContext(project, run.sessionId, context);
              await this.port(project)['project.check']({ projectId: project.id, access: 'send' });
              await authorizeContextItems(
                this.contextBridge,
                context,
                this.instructionEvidence(project, run.sessionId),
              );
              if (!this.executionResources)
                throw new OperationError('unavailable', '图资源提供者不可用。');
              for (const evidence of modelScope.getStore() ?? graph.materials) {
                const descriptor = await this.executionResources(context).describe(evidence.ref);
                if (descriptor.basis !== evidence.basis)
                  throw new OperationError('contentChanged', '图材料已变化。');
              }
              const libraryUsed = this.records(project)
                .select()
                .from(tables.meta)
                .where(eq(tables.meta.key, `library-context:${run.sessionId}`))
                .get();
              if (libraryUsed) {
                const library = this.libraryTools(context);
                await library.call('library.check', { access: 'read' });
                await library.call('library.check', { access: 'send' });
              }
              const targets = JSON.parse(
                this.records(project)
                  .select()
                  .from(tables.meta)
                  .where(eq(tables.meta.key, `target-read-context:${run.sessionId}`))
                  .get()?.value ?? '[]',
              ) as string[];
              this.targetFiles?.(context).check(targets);
              graphAuthority?.check();
            },
            signal,
            run.modelConfig,
            () => {
              this.checkExecutionContext(context);
              graphAuthority?.check();
              this.catalogContext(project, run.sessionId, context);
              const resources = this.contextBridge?.resources?.(context);
              if (!resources)
                throw new OperationError('unavailable', '图资源同步授权提供者不可用。');
              const libraryUsed = !!this.records(project)
                .select()
                .from(tables.meta)
                .where(eq(tables.meta.key, `library-context:${run.sessionId}`))
                .get();
              resources.check(
                [
                  ...(modelScope.getStore() ?? graph.materials),
                  ...this.instructionEvidence(project, run.sessionId),
                ],
                libraryUsed,
              );
              const targets = JSON.parse(
                this.records(project)
                  .select()
                  .from(tables.meta)
                  .where(eq(tables.meta.key, `target-read-context:${run.sessionId}`))
                  .get()?.value ?? '[]',
              ) as string[];
              if (targets.length) {
                if (!this.targetFiles)
                  throw new OperationError('unavailable', '目标只读端口不可用。');
                this.targetFiles(context).check(targets);
              }
            },
          )
        : undefined;
      const executionResources = this.executionResources;
      const roleSaveProof = this.roleSaveProof;
      const remoteOptions = {
        diagnosticScope: { projectId: project.id, sessionId: run.sessionId, runId: run.id },
        ...(this.literatureRuntimePort && binding.originInstructionId
          ? {
              literatureRuntime: (
                request: import('@scholoom/protocol/execution').ExecutionControlInputs['execution.literatureRuntime'],
                runtimeSignal: AbortSignal,
              ) => {
                this.checkExecutionContext(context);
                return this.literatureRuntimePort!(
                  { ...request, originInstructionId: binding.originInstructionId! },
                  { ...context, signal: runtimeSignal },
                );
              },
            }
          : {}),
        ...(model
          ? {
              model,
              acquireModel: (materials: readonly ResourceEvidence[] | undefined) =>
                modelScope.run(materials ?? graph.materials, () => model.acquire()),
            }
          : {}),
        backend: new ProjectBackend(
          this.projectFiles(context),
          project.id,
          signal,
          () => {},
          () => {},
        ),
        signal,
        instanceId,
        reservation,
        ...(this.workerEntry ? { workerEntry: this.workerEntry } : {}),
        registered: {
          graph,
          attemptId: run.id,
          ...(binding.originInstructionId
            ? { originInstructionId: binding.originInstructionId }
            : {}),
          stateFormatVersion: binding.stateFormatVersion,
          checkpointRef: binding.checkpointRef,
          checkpointPath: opened.path,
          ...(model ? { model: model.descriptor } : {}),
          input,
          instructionIds: submitted,
          instructions,
          checkpointInstructions: restored,
        },
        ...(executionResources ? { resources: () => executionResources(context) } : {}),
        ...(roleSaveProof
          ? {
              verifyRoleSave: (request: ExecutionControlInputs['resources.verifySave']) =>
                roleSaveProof(request, context),
            }
          : {}),
        confirm,
        authorize: () => {
          this.checkExecutionContext(context);
          graphAuthority?.check();
        },
        onStart: async (owned) => {
          if (!owned.identity) throw new OperationError('unavailable', '图进程身份不可用。');
          this.records(project)
            .insert(tables.instances)
            .values({
              id: instanceId,
              runId: run.id,
              hostInstanceId: this.hostInstanceId,
              value: {
                instanceId,
                runId: run.id,
                hostInstanceId: this.hostInstanceId,
                processId: owned.identity.pid,
                checkpointPath: opened.path,
                state: 'running',
              },
            })
            .run();
          this.setRun(project, { ...run, state: 'running' });
          await authorizeContextItems(
            this.contextBridge,
            context,
            this.instructionEvidence(project, run.sessionId),
          );
        },
        onStopping: () => updateInstance('stopping'),
        onStop: () => updateInstance('exited'),
        onGraph: async (result) => {
          this.checkExecutionContext(context);
          if (result.kind === 'graph.waiting') {
            const saved = await saver.getTuple({ configurable: { thread_id: run.id } });
            persistedWait(saved, result.wait);
          }
          if (
            result.kind !== 'graph.failed' &&
            submitted.some(
              (id) =>
                !this.records(project)
                  .select()
                  .from(tables.instructions)
                  .where(eq(tables.instructions.id, id))
                  .get()?.consumed,
            )
          )
            throw new OperationError('outcomeUnknown', '图返回结果前尚未确认指令消费。');
          progress = result;
        },
      } satisfies ConstructorParameters<typeof RemoteAgent>[0];
      if (model)
        await this.execute(project, run, signal, resume, reservation, {
          instanceId,
          opened,
          model,
          remote: remoteOptions,
        });
      else {
        const remote = new RemoteAgent(remoteOptions);
        for await (const _event of remote.streamEvents(null, {})) {
          /* Model-free graphs retain the same host supervision. */
        }
      }
      signal.throwIfAborted();
      if (!progress) throw new OperationError('outcomeUnknown', '图未返回可核查结果。');
      const result: GraphProgress = progress;
      if (result.kind === 'graph.waiting')
        run = { ...run, graph: { ...binding, wait: result.wait } };
      else {
        const { wait: _wait, ...completed } = binding;
        run = { ...run, graph: completed };
      }
      this.setRun(project, {
        ...run,
        graphProgress: result,
        state:
          result.kind === 'graph.waiting'
            ? 'waiting'
            : result.kind === 'graph.completed'
              ? 'completed'
              : 'failed',
        remoteOutcome: 'completed',
        ...(result.kind === 'graph.failed' ? { error: result.error.message } : {}),
      });
    } catch (error) {
      this.setRun(project, {
        ...run,
        state:
          error instanceof OperationError && error.code === 'outcomeUnknown'
            ? 'interrupted'
            : signal.aborted
              ? this.stopped
                ? 'interrupted'
                : 'cancelled'
              : 'failed',
        error: modelFailure(error),
        remoteOutcome: 'unknown',
      });
    } finally {
      database?.close();
      release?.();
    }
  }

  private async execute(
    project: HarnessProject,
    initial: Run,
    signal: AbortSignal,
    resume: boolean,
    reservation: ProcessReservation,
    prepared?: {
      instanceId: string;
      opened: Awaited<ReturnType<typeof openCheckpoint>>;
      model: Awaited<ReturnType<ModelAccess['execution']>>;
      remote: Pick<
        ConstructorParameters<typeof RemoteAgent>[0],
        | 'registered'
        | 'confirm'
        | 'onGraph'
        | 'resources'
        | 'verifyRoleSave'
        | 'acquireModel'
        | 'literatureRuntime'
        | 'authorize'
      >;
    },
  ): Promise<void> {
    let run = initial;
    const continuingUnfinished = resume;
    let checkpointDb: Database.Database | undefined;
    const checkpointClaims: Array<() => void> = [];
    const instanceId = prepared?.instanceId ?? randomUUID();
    const diagnosticScope = { projectId: project.id, sessionId: run.sessionId, runId: run.id };
    const buffers = new Map<string, string>();
    const persistedAt = new Map<string, number>();
    const inFlightTools = new Set<Promise<unknown>>();
    let rootRequested = false;
    let childOutcomeUnknown = false;
    const rememberUnconfirmed = (id: string, parentInstanceId?: string) =>
      this.records(project)
        .insert(tables.instances)
        .values({
          id,
          runId: run.id,
          hostInstanceId: this.hostInstanceId,
          value: {
            instanceId: id,
            runId: run.id,
            hostInstanceId: this.hostInstanceId,
            ...(parentInstanceId ? { parentInstanceId } : {}),
            state: 'stopping',
          },
        })
        .onConflictDoNothing()
        .run();
    const childrenUnsettled = () =>
      childOutcomeUnknown ||
      this.records(project)
        .select()
        .from(tables.instances)
        .all()
        .some(({ value }) => value.parentInstanceId === instanceId && value.state !== 'exited');
    try {
      publishExecutionStage(diagnosticScope, 'execution.prepare.request', instanceId);
      signal.throwIfAborted();
      await this.port(project)['project.check']({ projectId: project.id, access: 'send' });
      const libraryContextKey = `library-context:${run.sessionId}`;
      const targetContextKey = `target-read-context:${run.sessionId}`;
      const targetChecks = new Set<string>();
      const contextEvidence = () => this.instructionEvidence(project, run.sessionId);
      const rememberContext = (items: readonly ResourceEvidence[]) => {
        this.instructionEvidence(project, run.sessionId, items);
      };
      const effectiveInstructions = new Map<string, InstructionContext>();
      let executionContext: CallContext;
      const previousTargets: string[] = JSON.parse(
        this.records(project)
          .select()
          .from(tables.meta)
          .where(eq(tables.meta.key, targetContextKey))
          .get()?.value ?? '[]',
      );
      for (const targetProjectId of previousTargets) targetChecks.add(targetProjectId);
      let library: LibraryToolPort;
      const authorizeModel = async () => {
        this.checkExecutionContext(executionContext);
        this.catalogContext(project, run.sessionId, executionContext);
        await this.port(project)['project.check']({ projectId: project.id, access: 'send' });
        await authorizeContextItems(this.contextBridge, executionContext, contextEvidence());
        if (
          this.records(project)
            .select()
            .from(tables.meta)
            .where(eq(tables.meta.key, libraryContextKey))
            .get()
        ) {
          await library.call('library.check', { access: 'read' });
          await library.call('library.check', { access: 'send' });
        }
      };
      const model =
        prepared?.model ??
        (await this.model.execution(authorizeModel, signal, run.modelConfig, () => {
          this.checkExecutionContext(executionContext);
          this.catalogContext(project, run.sessionId, executionContext);
          const currentTargets: string[] = JSON.parse(
            this.records(project)
              .select()
              .from(tables.meta)
              .where(eq(tables.meta.key, targetContextKey))
              .get()?.value ?? '[]',
          );
          for (const targetId of currentTargets) targetChecks.add(targetId);
          const libraryUsed = !!this.records(project)
            .select()
            .from(tables.meta)
            .where(eq(tables.meta.key, libraryContextKey))
            .get();
          const resources = this.contextBridge?.resources?.(executionContext);
          const evidence = contextEvidence();
          if (resources) resources.check(evidence, libraryUsed);
          else if (evidence.length || libraryUsed)
            throw new OperationError('unavailable', '执行资源授权适配尚未接线。');
          if (targets) targets.check(targetChecks);
          else if (targetChecks.size)
            throw new OperationError('unavailable', '目标只读端口不可用。');
        }));
      const scratch = sessionScratch(project.internal, run.sessionId);
      const used = new Map<string, string>();
      const toolContext = new AsyncLocalStorage<{ error?: ErrorInfo }>();
      const scratchResourcePrefix = `scratch-resource:${run.sessionId}:`;
      const rememberScratch = (path: string) => {
        this.records(project)
          .insert(tables.meta)
          .values({
            key: `${scratchResourcePrefix}${encodeURIComponent(path)}`,
            value: path.replace(/^\/+/, ''),
          })
          .onConflictDoNothing()
          .run();
      };
      let scratchLost = false;
      const scratchBackend = (pending = inFlightTools) =>
        trackBackend(
          new Proxy(
            new FilesystemBackend({
              rootDir: scratch,
              virtualMode: true,
            }),
            {
              get(target, property, receiver) {
                const value = Reflect.get(target, property, receiver);
                if (
                  typeof value !== 'function' ||
                  ![
                    'ls',
                    'read',
                    'readRaw',
                    'write',
                    'edit',
                    'glob',
                    'grep',
                    'delete',
                    'uploadFiles',
                    'downloadFiles',
                  ].includes(String(property))
                )
                  return value;
                return async (...args: unknown[]) => {
                  const result = await value.apply(target, args);
                  if (property === 'write' && !result?.error && typeof args[0] === 'string')
                    rememberScratch(args[0]);
                  if (property === 'uploadFiles' && Array.isArray(result)) {
                    for (const file of result)
                      if (!file.error && typeof file.path === 'string') rememberScratch(file.path);
                  }
                  if (
                    property === 'downloadFiles' &&
                    Array.isArray(result) &&
                    result.some((file) => file.error)
                  )
                    scratchLost = true;
                  if ((property === 'read' || property === 'readRaw') && result?.error) {
                    scratchLost = true;
                    result.error = `context_incomplete: ${result.error}`;
                  }
                  const context = toolContext.getStore();
                  if (context && result?.error)
                    context.error = { code: 'unavailable', message: result.error };
                  return result;
                };
              },
            },
          ),
          pending,
        );
      const pendingDirectory = join(project.internal, 'pending-artifacts');
      await privateDirectory(pendingDirectory);
      for (const entry of (await readdir(pendingDirectory)).slice(0, 100)) {
        const filename = join(pendingDirectory, entry);
        const pending = JSON.parse(await readFile(filename, 'utf8')) as {
          sessionId: string;
          artifact: Artifact;
        };
        if (pending.sessionId !== run.sessionId) continue;
        const original =
          pending.artifact.runId === run.id
            ? run
            : this.records(project)
                .select()
                .from(tables.runs)
                .where(eq(tables.runs.id, pending.artifact.runId))
                .get()?.value;
        if (original?.graph && this.graphs.usesExplicitArtifactReconciliation(original.graph))
          continue;
        const result = await this.reconcile(project.id, pending.sessionId, pending.artifact.runId, [
          pending.artifact.path,
        ]);
        if (result[0]?.state === 'linked')
          await unlink(filename).catch((error) => {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          });
      }
      const saved = async (path: string, fileId?: string, basis?: string) => {
        const identity =
          fileId ??
          (await this.port(project)['project.material']({ projectId: project.id, path })).fileId;
        const result = await this.recordSavedResource(
          project.id,
          run.sessionId,
          run.id,
          path,
          identity,
          { ...(basis ? { basis } : {}) },
        );
        if (result.state !== 'confirmed')
          throw new OperationError('outcomeUnknown', `文件 ${path} 已保存，产物登记待核查。`);
      };
      const predecessor = this.records(project)
        .select()
        .from(tables.runs)
        .where(eq(tables.runs.sessionId, run.sessionId))
        .all()
        .map((row) => row.value)
        .filter((previous) => previous.id !== run.id)
        .sort((a, b) => b.attempt - a.attempt)[0];
      const conversationPredecessor = predecessor?.graph
        ? this.records(project)
            .select()
            .from(tables.runs)
            .where(
              and(
                eq(tables.runs.sessionId, run.sessionId),
                sql`json_extract(${tables.runs.value}, '$.graph') IS NULL`,
              ),
            )
            .all()
            .map((row) => row.value)
            .filter((previous) => previous.id !== run.id)
            .sort((a, b) => b.attempt - a.attempt)[0]
        : predecessor;
      if (this.unconfirmedInstance(project, run.sessionId))
        throw new OperationError('unavailable', '旧执行写者尚未排除，停止相关接续。');
      if (!prepared)
        checkpointClaims.push(
          await claimCheckpoints(project.internal, [
            run.id,
            ...(conversationPredecessor ? [conversationPredecessor.id] : []),
          ]),
        );
      let opened: Awaited<ReturnType<typeof openCheckpoint>>;
      try {
        opened =
          prepared?.opened ??
          (await openCheckpoint(
            project.internal,
            run.id,
            resume ? undefined : conversationPredecessor?.id,
          ));
        checkpointDb = opened.database;
        const compatible = await new InstructionSaver(checkpointDb, async () => {}).getTuple({
          configurable: { thread_id: run.id },
        });
        if (resume && !compatible) throw new Error('原尝试缺少有效checkpoint。');
      } catch (error) {
        if (prepared) throw error;
        checkpointDb?.close();
        checkpointDb = undefined;
        if (error instanceof OperationError && error.code !== 'unavailable') throw error;
        if ((error as { code?: string }).code?.startsWith('SQLITE_BUSY'))
          throw new OperationError('instanceMismatch', '旧Checkpoint写者尚未排除。');
        run = { ...run, id: randomUUID(), attempt: run.attempt + 1, state: 'queued' };
        checkpointClaims.push(await claimCheckpoints(project.internal, [run.id]));
        resume = false;
        opened = await openCheckpoint(project.internal, run.id);
        opened.issue =
          error instanceof Error ? error.message : 'Checkpoint不兼容，从持久事实回退。';
        this.setRun(project, run);
      }
      const fileContext: CallContext = {
        moduleId: 'harness',
        role: 'execution',
        principal: { kind: 'agent', id: run.sessionId },
        projectId: project.id,
        sessionId: run.sessionId,
        runId: run.id,
        instanceId,
        workDomain: Object.freeze(
          project.id === 'application'
            ? { kind: 'application', projectId: 'application', sessionId: run.sessionId }
            : { kind: 'project', projectId: project.id, sessionId: run.sessionId },
        ),
        signal,
      };
      executionContext = fileContext;
      library = this.libraryTools(fileContext);
      const backend = new CompositeBackend(
        trackBackend(
          new ProjectBackend(
            this.projectFiles(fileContext),
            project.id,
            signal,
            (path, fileId) => {
              used.set(fileId, path);
            },
            saved,
            (error) => {
              const context = toolContext.getStore();
              if (context) context.error = error;
            },
          ),
          inFlightTools,
        ),
        {
          [historyPrefix]: scratchBackend(),
          '/large_tool_results/': scratchBackend(),
        },
      );
      const research = this.researchTools(fileContext);
      const targets = this.targetFiles?.(fileContext);
      const checkpointPath = opened.path;
      checkpointDb = opened.database;
      const scratchScope = this.records(project)
        .select()
        .from(tables.meta)
        .where(eq(tables.meta.key, `scratch-isolated:${run.sessionId}`))
        .get()?.value;
      const legacyScratch = !scratchScope;
      await prepareScratch(scratch, join(project.internal, 'scratch'), legacyScratch);
      if (legacyScratch || scratchScope === 'legacy-unverified')
        opened.issue ??= '旧临时上下文没有完整资源清单；原件保留，需核查持久工作材料。';
      this.records(project)
        .insert(tables.meta)
        .values({
          key: `scratch-isolated:${run.sessionId}`,
          value: legacyScratch ? 'legacy-unverified' : 'true',
        })
        .onConflictDoNothing()
        .run();
      if (opened.issue)
        this.records(project)
          .insert(tables.meta)
          .values({ key: `checkpoint-diagnostic:${run.id}`, value: opened.issue })
          .onConflictDoUpdate({ target: tables.meta.key, set: { value: opened.issue } })
          .run();
      const confirmInstructions = async ({ checkpointId, instructionIds }: Consumption) => {
        signal.throwIfAborted();
        const saved = await saver.getTuple({
          configurable: { thread_id: run.id, checkpoint_id: checkpointId },
        });
        const recorded: unknown = saved?.checkpoint.channel_values.instructionIds;
        if (!Array.isArray(recorded) || instructionIds.some((id) => !recorded.includes(id)))
          throw new OperationError('invalidRequest', '消费确认缺少已保存的checkpoint依据。');
        const changed = this.repository(project).confirmConsumption(
          run.sessionId,
          run.id,
          {
            checkpointId,
            instructionIds,
          },
          recorded as string[],
        );
        if (changed) {
          this.projects.touch(project.id);
          this.notify(project.id, run.sessionId);
        }
      };
      const saver = new InstructionSaver(checkpointDb, confirmInstructions);
      if (prepared?.remote.registered)
        for (const item of [
          ...(prepared.remote.registered.checkpointInstructions ?? []),
          ...(prepared.remote.registered.instructions ?? []),
        ])
          effectiveInstructions.set(item.instructionId, item);
      const instructionMiddleware = createMiddleware({
        name: 'ScholoomInstructions',
        stateSchema: z.object({ instructionIds: z.array(z.string()).max(100).default([]) }),
        beforeModel: async (state) => {
          signal.throwIfAborted();
          await this.port(project)['project.check']({ projectId: project.id, access: 'send' });
          const present = new Set(state.messages.map((message) => message.id));
          const pending = this.records(project)
            .select()
            .from(tables.instructions)
            .where(
              and(
                eq(tables.instructions.sessionId, run.sessionId),
                eq(tables.instructions.consumed, false),
              ),
            )
            .orderBy(tables.instructions.seq)
            .limit(100)
            .all();
          const incoming: HumanMessage[] = [];
          if (scratchLost) {
            incoming.push(
              new HumanMessage({
                id: `scratch-diagnostic:${run.id}`,
                content: 'context_incomplete：临时上下文读取失败，请核查持久工作材料后继续。',
              }),
            );
            scratchLost = false;
          }
          for (const previous of state.messages.slice(-100)) {
            if (previous.getType() !== 'human' || !previous.id) continue;
            const stored = this.records(project)
              .select()
              .from(tables.messages)
              .where(eq(tables.messages.id, previous.id))
              .get()?.value;
            if (!stored) continue;
            if (stored.contextItems?.length) {
              await authorizeContextItems(this.contextBridge, fileContext, stored.contextItems);
              rememberContext(stored.contextItems);
            }
            if (!stored.materialFileIds?.length && !stored.contextItems?.length) continue;
            const content = await this.instructionContent(project, stored);
            if (content !== previous.content)
              incoming.push(new HumanMessage({ id: previous.id, content }));
          }
          for (const item of pending) {
            // Leave overflow pending for the next run without changing its acceptance receipt.
            if (!effectiveInstructions.has(item.id) && effectiveInstructions.size >= 100) break;
            const message = this.records(project)
              .select()
              .from(tables.messages)
              .where(eq(tables.messages.id, item.id))
              .get()?.value;
            if (!message) continue;
            await authorizeContextItems(
              this.contextBridge,
              fileContext,
              message.contextItems ?? [],
            );
            rememberContext(message.contextItems ?? []);
            effectiveInstructions.set(item.id, {
              instructionId: item.id,
              text: message.text,
              ...(message.origin ? { origin: message.origin } : {}),
              materials: message.materials,
              ...(message.materialFileIds ? { materialFileIds: message.materialFileIds } : {}),
              ...(message.source ? { source: message.source } : {}),
              ...(message.contextItems ? { contextItems: message.contextItems } : {}),
            });
            if (!present.has(item.id))
              incoming.push(
                new HumanMessage({
                  id: item.id,
                  content: await this.instructionContent(project, message),
                }),
              );
          }
          return {
            ...(incoming.length ? { messages: incoming } : {}),
            instructionIds: [...effectiveInstructions.keys()],
            instructionRunId: run.id,
            instructions: [...effectiveInstructions.values()],
          };
        },
        wrapModelCall: async (request, handler) => {
          this.setRun(project, { ...run, state: 'running' });
          const result = await handler(request);
          return result;
        },
      });
      const createToolMiddleware = (
        namespace: string,
        pending: Set<Promise<unknown>>,
        toolSignal = signal,
        delegationId?: string,
      ) =>
        createMiddleware({
          name: 'ScholoomToolReceipts',
          wrapToolCall: (request, handler) => {
            const done = (async () => {
              toolSignal.throwIfAborted();
              await this.port(project)['project.check']({
                projectId: project.id,
                access: 'send',
              });
              toolSignal.throwIfAborted();
              const callId = request.toolCall.id;
              const key = `tool:${namespace}:${callId}`;
              const input = toolPreview(JSON.stringify(request.toolCall.args));
              const tool = {
                runId: run.id,
                name: request.toolCall.name,
                input: input.text,
                inputTruncated: input.truncated,
                ...(delegationId
                  ? { delegationId }
                  : typeof request.toolCall.args.delegationId === 'string' &&
                      [
                        'delegate_agent',
                        'read_delegation',
                        'wait_delegation',
                        'cancel_delegation',
                      ].includes(request.toolCall.name)
                    ? { delegationId: request.toolCall.args.delegationId }
                    : {}),
              };
              const message: Message = {
                id: key,
                sessionId: run.sessionId,
                role: 'tool',
                text: request.toolCall.name,
                state: 'streaming',
                materials: [],
                createdAt: now(),
                tool,
              };
              const recordResult = (result: ToolMessage, error?: ErrorInfo) => {
                const output = toolPreview(visibleText(result));
                this.putMessage(project, {
                  ...message,
                  state:
                    error?.code === 'outcomeUnknown'
                      ? 'unknown'
                      : result.status === 'error'
                        ? 'error'
                        : 'complete',
                  materials: [...used.values()],
                  materialFileIds: [...used.keys()],
                  tool: { ...tool, output: output.text, outputTruncated: output.truncated },
                });
              };
              const previous = this.records(project)
                .select()
                .from(tables.meta)
                .where(eq(tables.meta.key, key))
                .get();
              if (previous) {
                const record = JSON.parse(previous.value);
                if (!record.result)
                  throw new OperationError(
                    'outcomeUnknown',
                    '中断前工具效果未知，请核查文件后使用新指令继续。',
                  );
                const result = mapStoredMessageToChatMessage(record.result);
                if (!(result instanceof ToolMessage))
                  throw new OperationError('outcomeUnknown', '旧工具结果不可恢复。');
                recordResult(result, record.error);
                return result;
              }
              this.putMessage(project, message);
              this.records(project)
                .insert(tables.meta)
                .values({
                  key,
                  value: JSON.stringify({
                    name: request.toolCall.name,
                    args: request.toolCall.args,
                    state: 'pending',
                  }),
                })
                .run();
              const context: { error?: ErrorInfo } = {};
              let result: Awaited<ReturnType<typeof handler>>;
              try {
                result = await toolContext.run(context, () => handler(request));
              } catch (error) {
                const output = toolPreview(modelFailure(error));
                this.putMessage(project, {
                  ...message,
                  state:
                    toolSignal.aborted ||
                    (error instanceof OperationError && error.code === 'outcomeUnknown')
                      ? 'unknown'
                      : 'error',
                  tool: { ...tool, output: output.text, outputTruncated: output.truncated },
                });
                throw error;
              }
              if (result instanceof ToolMessage) {
                if (context.error) result.status = 'error';
                this.records(project)
                  .update(tables.meta)
                  .set({ value: JSON.stringify({ result: result.toDict(), error: context.error }) })
                  .where(eq(tables.meta.key, key))
                  .run();
                recordResult(result, context.error);
              } else {
                this.records(project).delete(tables.meta).where(eq(tables.meta.key, key)).run();
                const update = isCommand(result) ? result.update : undefined;
                const messages = update && !Array.isArray(update) ? update.messages : undefined;
                const output = Array.isArray(messages)
                  ? messages
                      .map(coerceMessageLikeToMessage)
                      .find((item) => item instanceof ToolMessage && item.tool_call_id === callId)
                  : undefined;
                if (output instanceof ToolMessage) recordResult(output, context.error);
              }
              return result;
            })();
            return track(pending, done);
          },
        });
      const childrenController = new AbortController();
      const childSignal = AbortSignal.any([signal, childrenController.signal]);
      const instanceLifecycle = (id: string, parentInstanceId?: string) => {
        const update = (state: tables.RunInstance['state']) => {
          const row = this.records(project)
            .select()
            .from(tables.instances)
            .where(eq(tables.instances.id, id))
            .get();
          if (row)
            this.records(project)
              .update(tables.instances)
              .set({ value: { ...row.value, state } })
              .where(eq(tables.instances.id, id))
              .run();
        };
        return {
          diagnosticScope,
          authorize: () => this.checkExecutionContext({ ...fileContext, instanceId: id }),
          onStart: (owned: import('@scholoom/platform/node').ManagedNode) => {
            if (!owned.identity)
              throw new OperationError('unavailable', '执行未提供实际进程身份。');
            const value: tables.RunInstance = {
              instanceId: id,
              hostInstanceId: this.hostInstanceId,
              runId: run.id,
              state: 'running',
              processId: owned.identity.pid,
              ...(parentInstanceId ? { parentInstanceId } : { checkpointPath }),
            };
            this.records(project)
              .insert(tables.instances)
              .values({ id, runId: run.id, hostInstanceId: this.hostInstanceId, value })
              .run();
          },
          onStopping: () => {
            try {
              update('stopping');
            } finally {
              if (!parentInstanceId)
                childrenController.abort(new Error('Parent execution stopped'));
            }
          },
          onStop: async () => {
            await this.programs?.settle({ ...fileContext, instanceId: id });
            update('exited');
          },
        };
      };
      const { signal: _progressSignal, ...progressContext } = fileContext;
      const delegations = this.delegationManager(project);
      delegations.bind({
        context: { ...fileContext, signal: childSignal },
        modelConfig: run.modelConfig ?? {
          model: model.descriptor.model,
          ...(model.descriptor.effort ? { effort: model.descriptor.effort } : {}),
        },
        tools: defaultDelegationRole.tools,
        check: () => this.checkExecutionContext(fileContext),
        authorize: async (request) => {
          await this.port(project)['project.check']({ projectId: project.id, access: 'send' });
          await authorizeContextItems(
            this.contextBridge,
            fileContext,
            request.workPackage.materials,
          );
          this.contextBridge?.resources?.(fileContext).check(request.workPackage.materials);
        },
        reserve: () => {
          ManagedNode.requireAvailable();
          return this.processes.reserve();
        },
        resolveProfile: async (id) => {
          if (!this.delegationOptions.resolveProfile)
            throw new OperationError('unavailable', '命名模型提供者尚未接入。');
          return this.delegationOptions.resolveProfile(id, fileContext);
        },
        launch: async (record, childReservation, delegationSignal) => {
          const childInstanceId = record.childInstanceId!;
          const childContext: CallContext = {
            ...fileContext,
            instanceId: childInstanceId,
            signal: delegationSignal,
          };
          const check = () => this.checkExecutionContext(childContext);
          const reports = () =>
            this.instructionEvidence(project, run.sessionId, [], childInstanceId);
          const evidence = () => {
            const current = delegations.get(run.sessionId, record.id);
            return [...current.request.workPackage.materials, ...current.reads, ...reports()];
          };
          const authorize = async () => {
            check();
            this.checkReportContext(childContext, reports());
            await this.port(project)['project.check']({ projectId: project.id, access: 'send' });
            await authorizeContextItems(this.contextBridge, childContext, evidence());
            check();
          };
          const confirm = () => {
            check();
            this.checkReportContext(childContext, reports());
            const resources = this.contextBridge?.resources?.(childContext);
            if (!resources && evidence().length)
              throw new OperationError('unavailable', '材料授权提供者不可用。');
            resources?.check(evidence());
          };
          const childModel = await this.model.execution(
            authorize,
            delegationSignal,
            record.modelConfig,
            confirm,
            model.budget,
          );
          const childScratch = join(
            project.internal,
            'harness',
            'sessions',
            encodeURIComponent(run.sessionId),
            'delegations',
            record.id,
            'scratch',
          );
          await prepareScratch(childScratch, join(project.internal, 'scratch'), false);
          const rawBackend = new FilesystemBackend({ rootDir: childScratch, virtualMode: true });
          const guarded = (enabled: boolean) =>
            new Proxy(rawBackend, {
              get(target, property, receiver) {
                const value = Reflect.get(target, property, receiver);
                if (typeof value !== 'function') return value;
                return async (...args: unknown[]) => {
                  check();
                  if (!enabled) {
                    const error = {
                      code: 'permissionDenied' as const,
                      message: '该文件工具不在委派范围；使用明确资源工具。',
                    };
                    const context = toolContext.getStore();
                    if (context) context.error = error;
                    if (property === 'uploadFiles' || property === 'downloadFiles')
                      return (args[0] as Array<string | [string, unknown]>).map((item) => ({
                        path: typeof item === 'string' ? item : item[0],
                        error: 'permission_denied',
                      }));
                    return { error: `${error.code}: ${error.message}` };
                  }
                  const result = await value.apply(target, args);
                  if (result?.error) {
                    const context = toolContext.getStore();
                    if (context) context.error = { code: 'unavailable', message: result.error };
                  }
                  return result;
                };
              },
            });
          const childTools = new Set<Promise<unknown>>();
          if (!this.executionResources)
            throw new OperationError('unavailable', '执行资源提供者不可用。');
          let resourcePort: ExecutionResourcePort | undefined;
          const resources = () =>
            (resourcePort ??= delegations.resources(
              childContext,
              this.executionResources!(childContext),
              check,
              (item) => this.recordResourceUse(childContext, item.ref),
            ));
          const call = (handler: (input: never) => Promise<unknown>) => async (input: never) => {
            try {
              return JSON.stringify(await handler(input));
            } catch (error) {
              const info = failure(error);
              const context = toolContext.getStore();
              if (context) context.error = info;
              return JSON.stringify({ error: info });
            }
          };
          const tools = [
            {
              permission: 'resource.read',
              name: 'read_context_resource',
              description: '按工作包明确资源和原basis分片读取。',
              schema: resourceOperations['resources.read'].params,
              func: call((input) => resources().read(input)),
            },
            {
              permission: 'resource.describe',
              name: 'describe_delegation_resource',
              description: '核对工作包已登记资源，不按新路径发现材料。',
              schema: resourceOperations['resources.describe'].params,
              func: call((input: ResourceInputs['resources.describe']) =>
                resources().describe(input.locator),
              ),
            },
            {
              permission: 'resource.document',
              name: 'read_delegation_document',
              description: '按工作包明确材料依据读取解析正文，使用共同文档请求。',
              schema: resourceOperations['resources.document'].params,
              func: call((input: ResourceInputs['resources.document']) =>
                resources().document(input, input.request.method, input.request.input as never),
              ),
            },
            {
              permission: 'resource.create',
              name: 'create_delegation_resource',
              description:
                '仅在明确输出路径新建实际成果。使用稳定operationId，未知先核查，返回实际resource和关联状态。',
              schema: resourceCreationOperations['resources.create'].params,
              func: call((input) => resources().create(input)),
            },
            {
              permission: 'resource.creation',
              name: 'check_delegation_creation',
              description: '核查本委派原创建结果，不重写文件。',
              schema: resourceCreationOperations['resources.creation'].params,
              func: call((input) => resources().creation(input)),
            },
            {
              permission: 'resource.save',
              name: 'save_delegation_resource',
              description: '仅修改明确授予修订职责的输出资源，带读取basis。',
              schema: resourceOperations['resources.save'].params,
              func: call((input) => resources().save(input)),
            },
          ].filter((tool) =>
            record.tools.includes(tool.permission as (typeof record.tools)[number]),
          );
          const lifecycle = instanceLifecycle(childInstanceId, instanceId);
          const child = new RemoteAgent({
            ...(this.workerEntry ? { workerEntry: this.workerEntry } : {}),
            model: childModel,
            signal: delegationSignal,
            instanceId: childInstanceId,
            reservation: childReservation,
            ...lifecycle,
            onStart: (owned) => {
              lifecycle.onStart(owned);
              const parentProcessId = this.records(project)
                .select()
                .from(tables.instances)
                .where(eq(tables.instances.id, instanceId))
                .get()?.value.processId;
              delegations.started(run.sessionId, record.id, owned.identity?.pid, parentProcessId);
            },
            backend: trackBackend(
              new CompositeBackend(guarded(false), {
                '/large_tool_results/': guarded(record.tools.includes('scratch')),
                [historyPrefix]: guarded(record.tools.includes('scratch')),
              }),
              childTools,
            ),
            resources,
            middleware: [
              createToolMiddleware(
                `${run.id}:delegation:${record.id}`,
                childTools,
                delegationSignal,
                record.id,
              ),
            ],
            systemPrompt: `${record.role.guidance}\n你是独立子执行，只处理明确工作包，不委派、不创建任务。实际成果必须经资源工具保存，再用report_delegation提交发现、真实成果引用、未完成项和障碍。SDK文件工具仅可用自己的/large_tool_results/临时区，临时文件不算成果。`,
            tools: [
              ...tools,
              {
                name: 'report_delegation',
                description: '提交结构化工作报告，只列真实保存资源；执行结束后由父核对。',
                schema: delegationInternalOperations['harness.reportDelegation'].params,
                func: call(async (input: DelegationReport) =>
                  this.reportDelegation(input, childContext),
                ),
              },
            ],
          });
          try {
            await child.invoke(
              { messages: [new HumanMessage(JSON.stringify(record.request.workPackage))] },
              { signal: delegationSignal, recursionLimit: 1000 },
            );
          } catch (error) {
            if (error instanceof OperationError && error.code === 'outcomeUnknown') {
              childOutcomeUnknown = true;
              rememberUnconfirmed(childInstanceId, instanceId);
            }
            throw error;
          } finally {
            await settleTools(childTools);
          }
        },
      });
      const progress = this.researchProgress(progressContext);
      this.capabilityExecutors.set(run.id, {
        context: fileContext,
        execute: async (execution, childReservation) => {
          const capabilityTools = new Set<Promise<unknown>>();
          const childInstanceId = randomUUID();
          const capabilityBackend = trackBackend(
            new ProjectBackend(
              this.projectFiles({
                ...fileContext,
                instanceId: childInstanceId,
                signal: childSignal,
              }),
              project.id,
              childSignal,
              async (path, fileId) => {
                used.set(fileId, path);
                await progress({
                  attemptId: execution.attemptId,
                  event: { kind: 'read', file: { path, fileId } },
                });
              },
              async (path, fileId, basis) => {
                const identity =
                  fileId ??
                  (
                    await this.port(project)['project.material']({
                      projectId: project.id,
                      path,
                    })
                  ).fileId;
                await progress({
                  attemptId: execution.attemptId,
                  event: { kind: 'saved', file: { path, fileId: identity } },
                });
                await saved(path, identity, basis);
              },
              async (error) => {
                await progress({
                  attemptId: execution.attemptId,
                  event: { kind: 'failed', issue: `${error.code}: ${error.message}` },
                });
                const context = toolContext.getStore();
                if (context) context.error = error;
              },
              execution.expectedOutput,
            ),
            capabilityTools,
          );
          const capability = new RemoteAgent({
            ...(childReservation ? { reservation: childReservation } : {}),
            ...(this.workerEntry ? { workerEntry: this.workerEntry } : {}),
            model,
            signal: childSignal,
            instanceId: childInstanceId,
            ...instanceLifecycle(childInstanceId, instanceId),
            backend: new CompositeBackend(capabilityBackend, {
              [historyPrefix]: scratchBackend(capabilityTools),
              '/large_tool_results/': scratchBackend(capabilityTools),
            }),
            middleware: [
              createToolMiddleware(`${run.id}:capability:${execution.attemptId}`, capabilityTools),
            ],
            systemPrompt:
              '你在当前 Scholoom 执行内运用科研方法。使用实际文件工具，保存要求的报告，保留来源及限制。只执行给定目标，不委派，不创建任务；工具错误与科研不足如实说明。',
          });
          try {
            await capability.invoke(
              { messages: [new HumanMessage(execution.prompt)] },
              {
                signal: childSignal,
                recursionLimit: 1000,
              },
            );
          } catch (error) {
            if (error instanceof OperationError && error.code === 'outcomeUnknown') {
              childOutcomeUnknown = true;
              rememberUnconfirmed(childInstanceId, instanceId);
            }
            throw error;
          } finally {
            await settleTools(capabilityTools);
          }
        },
      });
      const buildAgent = () =>
        new RemoteAgent({
          ...(this.workerEntry ? { workerEntry: this.workerEntry } : {}),
          model,
          backend,
          checkpointPath,
          confirm: confirmInstructions,
          signal,
          instanceId,
          reservation,
          ...instanceLifecycle(instanceId),
          ...(prepared
            ? {
                registered: prepared.remote.registered,
                ...(prepared.remote.verifyRoleSave
                  ? { verifyRoleSave: prepared.remote.verifyRoleSave }
                  : {}),
                ...(prepared.remote.literatureRuntime
                  ? { literatureRuntime: prepared.remote.literatureRuntime }
                  : {}),
                confirm: prepared.remote.confirm,
                onGraph: prepared.remote.onGraph,
                resources: prepared.remote.resources,
                ...(prepared.remote.acquireModel
                  ? { acquireModel: prepared.remote.acquireModel }
                  : {}),
                ...(prepared.remote.authorize ? { authorize: prepared.remote.authorize } : {}),
              }
            : {}),
          middleware: [instructionMiddleware, createToolMiddleware(run.id, inFlightTools)],
          systemPrompt:
            '你是 Scholoom 科研助手。使用中文与用户工作。用户通过自然语言表达研究目标，不需要理解内部图、版本、JSON或调用身份。科研工作先用discover_research_workflows和load_research_workflow发现适用的预设流程，结合当前对话、项目材料及已有成果组织输入；缺少研究范围等业务条件时用自然语言询问。适用流程用start_research_workflow交接，交接成功后简短说明已安排并结束本轮，宿主将执行预设流程；不得让用户填写内部配置，也不绕过必要复核或替代流程另写完整结果。项目正文以实际文件为准，附加材料只是引用，先读取。形成可承接的分析、理由、成果及下一步时保存为普通 Markdown 文件；在没有项目文件权限时只对话。仅使用授权工具。修改已有文件先读取，遇到冲突重读再修改。write_file 仅用于新建，edit_file 修改已有内容。不得声称未保存成果已交付。不要依赖旧 transcript 才能续做，可发现并读取项目已有成果。用户取消后不继续。',
          tools: [
            ...(!prepared && project.id !== 'application' && this.researchHandoff
              ? [
                  {
                    name: 'discover_research_workflows',
                    description:
                      '发现当前已预设的科研流程及用途、输入和交付要求。流程由应用维护；你根据用户研究目标选择，不要求用户选择内部图或版本。',
                    schema: researchOperations['research.graphs'].params,
                    func: async (input: Record<string, unknown>) =>
                      JSON.stringify(await research['research.graphs'](input)),
                  },
                  {
                    name: 'load_research_workflow',
                    description:
                      '读取预设科研流程的输入、产物与检查约定。内部配置由你根据对话和项目材料组织，缺少业务决定时询问用户。',
                    schema: researchOperations['research.graph'].params,
                    func: async (input: { graphId: string; version: string }) =>
                      JSON.stringify(await research['research.graph'](input)),
                  },
                  {
                    name: 'read_research_workflow_calls',
                    description:
                      '核查当前会话已经安排的科研工作、执行与实际成果。结果未知时先读取原记录；查询不自动重放。',
                    schema: z.object({
                      invocationId: z.string().optional(),
                      offset: z.number().int().min(0).default(0),
                    }),
                    func: async (input: { invocationId?: string; offset: number }) =>
                      JSON.stringify(
                        await research['research.graphCalls']({
                          projectId: project.id,
                          sessionId: run.sessionId,
                          ...input,
                        }),
                      ),
                  },
                  {
                    name: 'accept_library_analysis',
                    description:
                      '仅在用户明确要求保存到文献库时，核验已完成的原分析并接纳。当前会话可采用同项目另一会话的原图；libraryId只是目标，缺少原库或成果证明会拒绝。复用稳定requestId和analysisId；结果未知时按原选择再次查询，不更换身份或重跑模型。purpose是采用用途，不表示原分析已围绕该问题执行。',
                    schema: {
                      ...researchOperations['research.acceptAnalysis'].params,
                      properties: Object.fromEntries(
                        Object.entries(
                          researchOperations['research.acceptAnalysis'].params.properties,
                        ).filter(([key]) => key !== 'projectId' && key !== 'sessionId'),
                      ),
                      required: researchOperations[
                        'research.acceptAnalysis'
                      ].params.required.filter((key) => key !== 'projectId' && key !== 'sessionId'),
                    },
                    func: async (
                      input: Omit<
                        import('@scholoom/protocol/research').ResearchInputs['research.acceptAnalysis'],
                        'projectId' | 'sessionId'
                      >,
                    ) => {
                      this.checkExecutionContext(fileContext);
                      return JSON.stringify(
                        await research['research.acceptAnalysis']({
                          ...input,
                          projectId: project.id,
                          sessionId: run.sessionId,
                        }),
                      );
                    },
                  },
                  {
                    name: 'start_research_workflow',
                    description:
                      '将用户要求的科研工作交给已发现的预设流程。先读取实际材料取得Evidence，按schema组织配置。交接返回queued后结束本轮，宿主确认当前执行退出后开始流程；queued不表示成果完成。结果未知先查询原调用，不能改身份重放。',
                    schema: {
                      type: 'object',
                      properties: {
                        graphId: researchGraphStartSchema.properties.graphId,
                        version: researchGraphStartSchema.properties.version,
                        config: researchGraphStartSchema.properties.config,
                        materials: researchGraphStartSchema.properties.materials,
                        text: researchGraphStartSchema.properties.text,
                      },
                      required: ['graphId', 'version', 'config', 'materials', 'text'],
                      additionalProperties: false,
                    } as const,
                    func: async (
                      request: Pick<
                        ResearchGraphStart,
                        'graphId' | 'version' | 'config' | 'materials' | 'text'
                      >,
                    ) => {
                      try {
                        this.checkExecutionContext(fileContext);
                        if (
                          this.records(project)
                            .select()
                            .from(tables.instances)
                            .where(eq(tables.instances.id, instanceId))
                            .get()?.value.parentInstanceId
                        )
                          throw new OperationError(
                            'permissionDenied',
                            '子执行不能切换所属科研流程。',
                          );
                        this.graphs.resolve({
                          kind: 'registered',
                          graphId: request.graphId,
                          version: request.version,
                          config: request.config,
                          materials: request.materials,
                          workDomain: fileContext.workDomain!,
                        });
                        const input: ResearchGraphStart = {
                          ...request,
                          projectId: project.id,
                          sessionId: run.sessionId,
                          invocationId: randomUUID(),
                          instructionId: randomUUID(),
                        };
                        if (
                          !compileContract({
                            params: researchGraphStartSchema,
                            result: true,
                          }).params(input)
                        )
                          throw new OperationError('invalidRequest', '科研工作输入不符合约定。');
                        const resources = this.executionResources?.(fileContext);
                        if (!resources)
                          throw new OperationError('unavailable', '科研材料端口未接线。');
                        for (const material of request.materials) {
                          const current = await resources.describe(material.ref);
                          if (
                            !isDeepStrictEqual(current.ref, material.ref) ||
                            current.basis !== material.basis ||
                            !current.capabilities.read
                          )
                            throw new OperationError(
                              'contentChanged',
                              '科研材料已变化或不可读，请重新核对。',
                            );
                        }
                        this.checkExecutionContext(fileContext);
                        if (this.hasPendingInstructions(project, run.sessionId))
                          throw new OperationError(
                            'invalidRequest',
                            '收到新的研究要求，请先核对最新指令。',
                          );
                        const prior = this.workflowRequest(project, run.id);
                        if (prior) {
                          const {
                            projectId: _project,
                            sessionId: _session,
                            invocationId: _invocation,
                            instructionId: _instruction,
                            ...original
                          } = prior.input;
                          if (!isDeepStrictEqual(original, request))
                            throw new OperationError(
                              'invalidRequest',
                              '当前推进已安排另一项科研工作。',
                            );
                          return JSON.stringify({
                            state: prior.state,
                            invocationId: prior.input.invocationId,
                            instructionId: prior.input.instructionId,
                          });
                        }
                        this.saveWorkflowRequest(project, run.id, { input, state: 'queued' });
                        return JSON.stringify({
                          state: 'queued',
                          invocationId: input.invocationId,
                          instructionId: input.instructionId,
                        });
                      } catch (error) {
                        const info = failure(error);
                        const current = toolContext.getStore();
                        if (current) current.error = info;
                        return JSON.stringify({ error: info });
                      }
                    },
                  },
                ]
              : []),
            ...createFileChangeTools({
              port: this.projectPort(fileContext),
              projectId: project.id,
              check: () => this.checkFileHistoryContext(fileContext),
              onError: (error) => {
                const current = toolContext.getStore();
                if (current) current.error = error;
              },
            }),
            ...(this.taskPort && this.executionResources
              ? createTaskTools({
                  port: this.taskPort(fileContext),
                  resources: {
                    creation: (input) =>
                      this.executionResources?.(fileContext).creation(input) ??
                      Promise.reject(new OperationError('unavailable', '执行资源端口不可用。')),
                  },
                  projectId: project.id,
                  check: () => this.checkExecutionContext(fileContext),
                  onError: (error) => {
                    const current = toolContext.getStore();
                    if (current) current.error = error;
                  },
                })
              : []),
            {
              name: 'list_delegation_roles',
              description: '发现宿主注册的角色、版本、指导和工具范围；不执行模型。',
              schema: delegationInternalOperations['harness.roles'].params,
              func: async () => JSON.stringify(this.delegationRoles()),
            },
            {
              name: 'delegate_agent',
              description:
                '委派一次明确有界工作包。提供稳定delegationId、角色版本和tools；workPackage内提供objective、requirements、materials和outputs。返回后用wait/read核查，不把子结束当交付。独立初审只提供原始材料与标准。',
              schema: delegationInternalOperations['harness.delegate'].params,
              func: async (input: DelegationRequest) => {
                try {
                  return JSON.stringify(await this.delegate(input, fileContext));
                } catch (error) {
                  const info = failure(error);
                  const context = toolContext.getStore();
                  if (context) context.error = info;
                  return JSON.stringify({ error: info });
                }
              },
            },
            ...(['read', 'wait', 'cancel'] as const).map((action) => ({
              name: `${action}_delegation`,
              description:
                action === 'wait'
                  ? '有限等待所属委派；到期不取消。'
                  : action === 'cancel'
                    ? '请求停止自己委派的子执行；查询实际收尾状态。'
                    : '核查本会话委派的实际结果、成果和未完成项，不重跑。',
              schema:
                action === 'wait'
                  ? delegationInternalOperations['harness.waitDelegation'].params
                  : delegationReferenceSchema,
              func: async (input: { delegationId: string; waitMs?: number }) => {
                try {
                  const ref = {
                    projectId: project.id,
                    sessionId: run.sessionId,
                    delegationId: input.delegationId,
                  };
                  return JSON.stringify(
                    action === 'wait'
                      ? await this.waitDelegation(input, fileContext)
                      : action === 'cancel'
                        ? this.cancelDelegation(ref, fileContext)
                        : this.getDelegation(ref, fileContext),
                  );
                } catch (error) {
                  const info = failure(error);
                  const context = toolContext.getStore();
                  if (context) context.error = info;
                  return JSON.stringify({ error: info });
                }
              },
            })),
            ...(this.programs ? programTools(this.programs.port(fileContext)) : []),
            ...(this.zotero
              ? zoteroTools(this.zotero(fileContext), (libraryId) => {
                  this.checkExecutionContext(fileContext);
                  this.rememberCatalog(project, run.sessionId, libraryId);
                })
              : []),
            {
              name: 'describe_program_material',
              description:
                '取得当前项目程序或输入文件的稳定资源引用及basis；材料发生变化后重新核查。',
              schema: resourceOperations['resources.describe'].params,
              func: async (input: ResourceInputs['resources.describe']) => {
                this.checkExecutionContext(fileContext);
                const resources = this.executionResources?.(fileContext);
                if (!resources) throw new OperationError('unavailable', '资源读取端口不可用。');
                return JSON.stringify(await resources.describe(input.locator));
              },
            },
            {
              name: 'read_context_resource',
              description:
                '按明确资源引用及原 basis 重新读取项目、库或只读排版产物；每片有界，PDF及图片用base64取得实际字节。附加摘录不代表已读取。材料已变化时核查当前版本并询问用户，不猜测或替换引用。',
              schema: resourceOperations['resources.read'].params,
              func: async (input: ResourceInputs['resources.read']) => {
                try {
                  this.checkExecutionContext(fileContext);
                  const resources = this.contextBridge?.resources?.(fileContext);
                  if (!resources?.port.read)
                    throw new OperationError('unavailable', '执行资源读取端口不可用。');
                  resources.check([{ ref: input.ref, basis: input.basis }]);
                  const result = await resources.port.read(input);
                  resources.check([{ ref: input.ref, basis: input.basis }]);
                  rememberContext([{ ref: input.ref, basis: input.basis }]);
                  return JSON.stringify(result);
                } catch (error) {
                  const info = failure(error);
                  const current = toolContext.getStore();
                  if (current) current.error = info;
                  return JSON.stringify({ error: info });
                }
              },
            },
            {
              name: 'read_context_document',
              description:
                '按实际ref和basis解析PDF或文档。先用pdfInfo确认页，再readPdfPage读取指定页文字；产物引用不能换成源码。只读、有界，实际取用重新核对权限。',
              schema: resourceOperations['resources.document'].params,
              func: async (input: ResourceInputs['resources.document']) => {
                try {
                  this.checkExecutionContext(fileContext);
                  const resources = this.contextBridge?.resources?.(fileContext);
                  if (!resources?.port.document)
                    throw new OperationError('unavailable', '执行文档读取端口不可用。');
                  const evidence = [{ ref: input.ref, basis: input.basis }];
                  resources.check(evidence);
                  const result = await resources.port.document(
                    input,
                    input.request.method,
                    input.request.input,
                  );
                  resources.check(evidence);
                  rememberContext(evidence);
                  return JSON.stringify(result);
                } catch (error) {
                  const info = failure(error);
                  const current = toolContext.getStore();
                  if (current) current.error = info;
                  return JSON.stringify({ error: info });
                }
              },
            },
            {
              name: 'read_workbench_context',
              description:
                '调用时查询本次推进的工作台当前选择。多来源返回 ambiguous 与当前 instructionIds；需明确选择其中的 instructionId，不能选择最近窗口。选择只是线索，材料需实际读取。',
              schema: workbenchContextInternalOperations['workbench.context.read'].params,
              func: async ({ instructionId }: { instructionId?: string }) => {
                try {
                  this.checkExecutionContext(fileContext);
                  await this.port(project)['project.check']({
                    projectId: project.id,
                    access: 'send',
                  });
                  const result = await readInstructionContext(
                    [...effectiveInstructions.values()],
                    instructionId,
                    fileContext,
                    this.contextBridge,
                  );
                  if (result.state === 'available') {
                    if (result.catalog)
                      this.rememberCatalog(project, run.sessionId, result.catalog.libraryId);
                    rememberContext(result.snapshot.selections);
                  }
                  return JSON.stringify(result);
                } catch (error) {
                  const info = failure(error);
                  const current = toolContext.getStore();
                  if (current) current.error = info;
                  return JSON.stringify({ error: info });
                }
              },
            },
            {
              name: 'read_work_domain',
              description:
                '读取宿主绑定的当前工作域。全局会话临时文件使用 /large_tool_results/，仅本会话可见；长期成果由所属项目或文献库保存。',
              schema: z.object({}),
              func: async () => {
                this.checkExecutionContext(fileContext);
                return JSON.stringify(fileContext.workDomain);
              },
            },
            {
              name: 'read_target_project',
              description:
                '只读其他已登记且可信项目。先以 list 分页取得 fileId、basis，再 describe/readText/readBytes；每片必须带原 basis。不能创建身份、修改目标或访问私有资料；临时内容保存到本会话 /large_tool_results/。',
              schema: projectTargetReadOperations['project.readTarget'].params,
              func: async (input: ProjectTargetReadInputs['project.readTarget']) => {
                try {
                  if (!targets) throw new OperationError('unavailable', '目标只读端口不可用。');
                  const result = await targets['project.readTarget'](input);
                  targetChecks.add(input.targetProjectId);
                  this.records(project)
                    .insert(tables.meta)
                    .values({
                      key: targetContextKey,
                      value: JSON.stringify([...targetChecks]),
                    })
                    .onConflictDoUpdate({
                      target: tables.meta.key,
                      set: { value: JSON.stringify([...targetChecks]) },
                    })
                    .run();
                  return JSON.stringify(result);
                } catch (error) {
                  const info = failure(error);
                  const context = toolContext.getStore();
                  if (context) context.error = info;
                  return JSON.stringify({ error: info });
                }
              },
            },
            ...libraryToolMethods.map((method) => ({
              name: method.replace('.', '_'),
              description: `共同文献库 ${method}。saveCollection只创建集合；更正先collection读取revision，editCollection按原库和expectedRevision更名或移父，parentId:null回根、省略保持；结果未知只查collectionEditResult，notFound不能当作未提交或另起保存。searchFulltext在已准备的笔记／附件正文中按字面片段查询，definition为version:1/text/kinds及可选sourceIds，groups含可读引用、原文片段和coverage；覆盖只指已核版本，不表示本次全库原文件均可读。prepareFulltext以稳定requestId明确准备或重建，返回任务，未知只查fulltextJob，查询及重启不自动重放；fulltextStatus分页诊断，cancelFulltext只取消原任务且须等实际停止。ingest的json承载原格式文本，format可选csljson/bibtex/ris，显式格式中的id只作为正式键候选，按原batchId查询逐项结果，不重放未知批次。format按明确libraryId及selection的sourceId/revision输出已保存CSL；citation/bibliography必须提供用户所选本地CSL文本style及language，不联网取样式，warnings报告字段损失；RIS与BibTeX导出需要已有正式键，损失按warnings核对。search只查询题录字段及登记状态；definition支持有界all/any条件，后续页带原libraryRevision。保存搜索只保存定义，不保存命中集合；saveSearch/deleteSavedSearch复用原requestId，结果未知只查searchResult，不重新生成身份或重放。importProjectFiles只接受当前授权项目内相对路径，返回批次引用，用batch核查逐项结果。附件登记不等于可读；readAttachment按引用返回有界原字节base64，不表示已解析正文。EPUB/HTML用documentInfo分页章节、readDocumentSection分段正文（textOnly省略渲染节点）、searchDocument按nextCursor继续，complete才表示覆盖结束；文本位置沿normalizationVersion/sectionId/start/end，摘录须与该UTF-16区间一致。阅读记录绑定材料版本；quote是摘录，body是你的解释；更正/移除先读修订号，未知创建按原recordId核查。库读取/写入/外发均需授权；未知批次先按原batchId核查。objectDeleted时先用trashHistory核查删除事实，暂停并等待用户选择恢复或调整引用，不寻找替代材料。回收变更结果未知只查询原trashResult，pending清理须按其原request明确接续，不自动重放。`,
              schema:
                method === 'library.importProjectFiles'
                  ? {
                      ...libraryOperations[method].params,
                      properties: {
                        ...libraryOperations[method].params.properties,
                        projectId: { const: project.id },
                      },
                      required: libraryOperations[method].params.required.filter(
                        (key) => key !== 'projectId',
                      ),
                    }
                  : libraryOperations[method].params,
              func: async (input: Record<string, unknown>) => {
                try {
                  signal.throwIfAborted();
                  await this.port(project)['project.check']({
                    projectId: project.id,
                    access: 'send',
                  });
                  await library.call('library.check', { access: 'send' });
                  const args: readonly [string, unknown] = [
                    method,
                    method === 'library.importProjectFiles'
                      ? { ...input, projectId: project.id }
                      : input,
                  ];
                  if (!isLibraryToolCall(args))
                    throw new OperationError('invalidRequest', '文献工具参数不符合契约。');
                  const result = await library.call(...args);
                  signal.throwIfAborted();
                  await this.port(project)['project.check']({
                    projectId: project.id,
                    access: 'send',
                  });
                  await library.call('library.check', { access: 'read' });
                  await library.call('library.check', { access: 'send' });
                  if (
                    method === 'library.searchFulltext' ||
                    method === 'library.fulltextStatus' ||
                    method === 'library.prepareFulltext' ||
                    method === 'library.fulltextJob' ||
                    method === 'library.cancelFulltext' ||
                    method === 'library.search' ||
                    method === 'library.savedSearches' ||
                    method === 'library.savedSearch' ||
                    method === 'library.saveSearch' ||
                    method === 'library.deleteSavedSearch' ||
                    method === 'library.searchResult' ||
                    method === 'library.editAttachment' ||
                    method === 'library.attachmentEditResult' ||
                    method === 'library.collection' ||
                    method === 'library.editCollection' ||
                    method === 'library.collectionEditResult'
                  ) {
                    const request = input as { libraryId: string };
                    this.rememberCatalog(project, run.sessionId, request.libraryId);
                  }
                  this.records(project)
                    .insert(tables.meta)
                    .values({ key: libraryContextKey, value: '1' })
                    .onConflictDoNothing()
                    .run();
                  this.projects.touch(project.id);
                  return JSON.stringify(result);
                } catch (error) {
                  const info = failure(error);
                  const context = toolContext.getStore();
                  if (context) context.error = info;
                  return JSON.stringify({ error: info });
                }
              },
            })),
            {
              name: 'discover_research_methods',
              description: '发现可用科研方法摘要，不启动执行。',
              schema: z.object({}),
              func: async () => JSON.stringify(await research['research.methods']({})),
            },
            {
              name: 'load_research_method',
              description: '按身份及版本读取科研方法正文与能力声明，不建立任务或调用。',
              schema: z.object({ methodId: z.string(), version: z.string() }),
              func: async ({ methodId, version }: { methodId: string; version: string }) =>
                JSON.stringify(await research['research.method']({ methodId, version })),
            },
            {
              name: 'read_research_attempts',
              description:
                '分页核查本会话的科研能力调用、实际成果与缺项。重试前先核查；查询不执行模型。',
              schema: z.object({
                invocationId: z.string().optional(),
                offset: z.number().int().min(0).default(0),
              }),
              func: async (input: { invocationId?: string; offset: number }) =>
                JSON.stringify(
                  await research['research.attempts']({
                    projectId: project.id,
                    sessionId: run.sessionId,
                    ...input,
                  }),
                ),
            },
            {
              name: 'invoke_research_capability',
              description:
                '明确调用已发现的科研能力，输入及交付由运行时核对并自动保存调用/尝试。普通方法可直接加载使用。重试同一次科研使用前查询原记录并提供invocationId；独立目标不复用身份。',
              schema: researchRequestSchema,
              func: async (input: ResearchRequest) => {
                let childReservation: ProcessReservation | undefined;
                try {
                  childReservation = this.processes.reserve();
                  const attempt = await this.capabilityReservations.run(childReservation, () =>
                    research['research.invoke'](input),
                  );
                  if (attempt.delivery !== 'usable') {
                    const context = toolContext.getStore();
                    if (context)
                      context.error = {
                        code: 'unavailable',
                        message: '科研能力未完整交付，请核查尝试记录。',
                      };
                  }
                  return JSON.stringify(attempt);
                } catch (error) {
                  const info = failure(error);
                  const context = toolContext.getStore();
                  if (context) context.error = info;
                  return JSON.stringify({ error: info });
                } finally {
                  childReservation?.release();
                }
              },
            },
            ...(['mkdir', 'rename', 'trash', 'restore'] as const).map((kind) => ({
              name: `${kind}_project_path`,
              description: `对项目普通文件或目录执行${kind}。写授权包含回收／恢复；operationId须为唯一UUID，结果未知时先查询原操作。rename仅更改名称。`,
              schema: z.object({
                operationId: z.string(),
                path: z.string().optional(),
                name: z.string().optional(),
                trashId: z.string().optional(),
                destination: z.string().optional(),
              }),
              func: async (input: {
                operationId: string;
                path?: string;
                name?: string;
                trashId?: string;
                destination?: string;
              }) => {
                try {
                  signal.throwIfAborted();
                  await this.port(project, run.sessionId, signal)['project.check']({
                    projectId: project.id,
                    access: 'send',
                  });
                  const { operationId, ...parameters } = input;
                  const projectId = project.id;
                  let result: import('@scholoom/protocol/projects').FileOperation;
                  if (kind === 'mkdir' || kind === 'trash') {
                    if (!parameters.path)
                      throw new OperationError('invalidRequest', '缺少目标路径。');
                    result = await this.port(project, run.sessionId, signal)[
                      kind === 'mkdir' ? 'files.mkdir' : 'files.trash'
                    ]({ projectId, operationId, path: parameters.path });
                  } else if (kind === 'rename') {
                    if (!parameters.path || !parameters.name)
                      throw new OperationError('invalidRequest', '缺少路径或名称。');
                    result = await this.port(project, run.sessionId, signal)['files.rename']({
                      projectId,
                      operationId,
                      path: parameters.path,
                      name: parameters.name,
                    });
                  } else {
                    if (!parameters.trashId)
                      throw new OperationError('invalidRequest', '缺少回收身份。');
                    result = await this.port(project, run.sessionId, signal)['files.restore']({
                      projectId,
                      operationId,
                      trashId: parameters.trashId,
                      ...(parameters.destination ? { destination: parameters.destination } : {}),
                    });
                  }
                  this.notify(project.id, run.sessionId);
                  return JSON.stringify(result);
                } catch (error) {
                  const result = failure(error);
                  const context = toolContext.getStore();
                  if (context) context.error = result;
                  return JSON.stringify({ error: result });
                }
              },
            })),
            {
              name: 'query_file_operation',
              description: '查询未知的文件结构操作，核查实际位置而不重新执行。',
              schema: z.object({ operationId: z.string() }),
              func: async ({ operationId }: { operationId: string }) => {
                signal.throwIfAborted();
                await this.port(project, run.sessionId, signal)['project.check']({
                  projectId: project.id,
                  access: 'send',
                });
                return JSON.stringify(
                  await this.port(project, run.sessionId, signal)['files.operation']({
                    projectId: project.id,
                    operationId,
                  }),
                );
              },
            },
            {
              name: 'list_project_trash',
              description: '分页查看项目回收项。',
              schema: z.object({ offset: z.number().int().min(0).default(0) }),
              func: async ({ offset }: { offset: number }) => {
                signal.throwIfAborted();
                await this.port(project, run.sessionId, signal)['project.check']({
                  projectId: project.id,
                  access: 'send',
                });
                return JSON.stringify(
                  await this.port(project, run.sessionId, signal)['files.trashList']({
                    projectId: project.id,
                    offset,
                    limit: 25,
                  }),
                );
              },
            },
            {
              name: 'read_instructions',
              description: '分页读取本会话全部持久用户指令与消费状态。续做时按需核对历史要求。',
              schema: z.object({ after: z.number().int().min(0).default(0) }),
              func: async ({ after }: { after: number }) => {
                const rows = this.records(project)
                  .select()
                  .from(tables.instructions)
                  .where(
                    and(
                      eq(tables.instructions.sessionId, run.sessionId),
                      gt(tables.instructions.seq, after),
                    ),
                  )
                  .orderBy(tables.instructions.seq)
                  .limit(25)
                  .all();
                return JSON.stringify(
                  await Promise.all(
                    rows.map(async (row) => {
                      const message = this.records(project)
                        .select()
                        .from(tables.messages)
                        .where(eq(tables.messages.id, row.id))
                        .get()?.value;
                      return {
                        sequence: row.seq,
                        consumed: row.consumed,
                        message,
                        currentContent: message
                          ? await (async () => {
                              await authorizeContextItems(
                                this.contextBridge,
                                fileContext,
                                message.contextItems ?? [],
                              );
                              rememberContext(message.contextItems ?? []);
                              return this.instructionContent(project, message);
                            })()
                          : undefined,
                      };
                    }),
                  ),
                );
              },
            },
          ].map((definition) =>
            defineTool((input) => track(inFlightTools, definition.func(input as never)), {
              name: definition.name,
              description: definition.description,
              schema: definition.schema,
            }),
          ),
        });
      const agent = buildAgent();
      if (prepared) {
        rootRequested = true;
        this.setRun(project, { ...run, state: 'running' });
        for await (const _event of agent.streamEvents(null, {})) {
          /* Registered graphs project their own result. */
        }
        await settleTools(inFlightTools);
        await this.delegationManager(project).stopParent(instanceId);
        if (childrenUnsettled())
          throw new OperationError('outcomeUnknown', '图内子执行尚未确认停止。');
        return;
      }
      const config = {
        configurable: { thread_id: run.id },
        signal,
        recursionLimit: 1000,
        durability: 'sync' as const,
        callbacks: [],
      };
      let input: { messages: BaseMessage[] } | null = { messages: [] };
      const checkpoint = await saver.getTuple(config);
      if (checkpoint) {
        const saved = checkpoint.checkpoint.channel_values.instructions;
        if (
          checkpoint.checkpoint.channel_values.instructionRunId === run.id &&
          Array.isArray(saved)
        )
          for (const item of saved as InstructionContext[]) {
            const row = this.records(project)
              .select()
              .from(tables.instructions)
              .where(eq(tables.instructions.id, item.instructionId))
              .get();
            if (row?.sessionId === run.sessionId) {
              const message = this.records(project)
                .select()
                .from(tables.messages)
                .where(eq(tables.messages.id, item.instructionId))
                .get()?.value;
              if (message)
                effectiveInstructions.set(item.instructionId, {
                  instructionId: item.instructionId,
                  text: message.text,
                  ...(message.origin ? { origin: message.origin } : {}),
                  materials: message.materials,
                  ...(message.materialFileIds ? { materialFileIds: message.materialFileIds } : {}),
                  ...(message.source ? { source: message.source } : {}),
                  ...(message.contextItems ? { contextItems: message.contextItems } : {}),
                });
            }
          }
        await saver.confirmLatest(config);
        input = {
          messages: this.checkpointToolResults(
            project,
            run.id,
            conversationPredecessor?.id,
            checkpoint.checkpoint.channel_values.messages,
          ),
        };
        if (predecessor?.graph && conversationPredecessor) {
          const covered = checkpoint.checkpoint.channel_values.instructionIds;
          if (
            !Array.isArray(covered) ||
            !covered.length ||
            covered.some((id) => typeof id !== 'string')
          )
            throw new OperationError(
              'unavailable',
              '原对话缺少已确认的上下文边界，请从已保存材料继续。',
            );
          const message = this.records(project)
            .select({ seq: tables.messages.seq })
            .from(tables.messages)
            .where(
              and(
                eq(tables.messages.sessionId, run.sessionId),
                inArray(tables.messages.id, covered),
              ),
            )
            .orderBy(desc(tables.messages.seq))
            .limit(1)
            .get();
          if (!message)
            throw new OperationError('unavailable', '原对话上下文已不可核查，请从已保存材料继续。');
          input.messages.push(...(await this.continuation(project, run.sessionId, message.seq)));
          input.messages.push(
            new AIMessage({
              id: `workflow-result:${predecessor.id}`,
              content: `内部科研流程执行结果（不是用户指令，继续工作前读取实际成果）：${JSON.stringify({ state: predecessor.state, results: predecessor.graphProgress?.evidence.roleResults ?? [], error: predecessor.error })}`,
            }),
          );
        }
      } else {
        if (continuingUnfinished) {
          const delivered = Number(
            this.records(project)
              .select()
              .from(tables.meta)
              .where(eq(tables.meta.key, `delivered:${run.sessionId}`))
              .get()?.value ?? 0,
          );
          this.records(project)
            .update(tables.instructions)
            .set({ consumed: false })
            .where(
              and(
                eq(tables.instructions.sessionId, run.sessionId),
                gt(tables.instructions.seq, delivered),
              ),
            )
            .run();
        }
        input = { messages: await this.continuation(project, run.sessionId) };
        for (const message of input.messages) {
          if (!message.id) continue;
          const stored = this.records(project)
            .select()
            .from(tables.messages)
            .where(eq(tables.messages.id, message.id))
            .get()?.value;
          if (stored?.contextItems?.length) {
            await authorizeContextItems(this.contextBridge, fileContext, stored.contextItems);
            rememberContext(stored.contextItems);
          }
        }
      }
      const summary = checkpoint?.checkpoint.channel_values._summarizationEvent;
      let historyMissing = false;
      const scratchReferences = new Set<string>();
      const savedScratch = this.records(project)
        .select()
        .from(tables.meta)
        .where(
          sql`substr(${tables.meta.key},1,${scratchResourcePrefix.length}) = ${scratchResourcePrefix}`,
        )
        .limit(1001)
        .all();
      if (savedScratch.length > 1000) historyMissing = true;
      for (const resource of savedScratch.slice(0, 1000)) scratchReferences.add(resource.value);
      const storedMessages = checkpoint?.checkpoint.channel_values.messages;
      if (Array.isArray(storedMessages)) {
        for (const message of storedMessages) {
          if (!(message instanceof HumanMessage)) continue;
          const path = message.additional_kwargs.lc_evicted_to;
          if (typeof path === 'string') {
            const prefix = [historyPrefix, '/large_tool_results/'].find((prefix) =>
              path.startsWith(prefix),
            );
            if (prefix) scratchReferences.add(path.slice(prefix.length));
          }
        }
      }
      if (summary && typeof summary === 'object' && 'filePath' in summary) {
        historyMissing ||=
          typeof summary.filePath !== 'string' || !summary.filePath.startsWith(historyPrefix);
        if (typeof summary.filePath === 'string' && summary.filePath.startsWith(historyPrefix)) {
          scratchReferences.add(summary.filePath.slice(historyPrefix.length));
        }
      }
      if (scratchReferences.size) {
        if (scratchReferences.size > 1000) historyMissing = true;
        const resources = new ResourceAccess(this.hostInstanceId);
        try {
          const reference = await resources.bind({
            root: scratch,
            owner: run.sessionId,
            consumers: ['harness'],
            check: () => signal.throwIfAborted(),
          });
          try {
            for (const path of [...scratchReferences].slice(0, 1000)) {
              const history = await resources.read(
                reference,
                path,
                {
                  moduleId: 'harness',
                  role: 'host',
                  principal: { kind: 'system', id: this.hostInstanceId },
                  signal,
                },
                0,
                1,
              );
              if (
                history.byteLength === 0 &&
                summary &&
                typeof summary === 'object' &&
                'filePath' in summary &&
                summary.filePath === `${historyPrefix}${path}`
              )
                historyMissing = true;
            }
          } finally {
            resources.revoke(reference);
          }
        } catch {
          historyMissing = true;
        }
      }
      if (
        opened.issue ||
        historyMissing ||
        (!checkpoint && (continuingUnfinished || predecessor))
      ) {
        this.records(project)
          .insert(tables.meta)
          .values({
            key: `checkpoint-diagnostic:${run.id}`,
            value: historyMissing
              ? '临时上下文资源缺失或不可读。'
              : '上下文未完整恢复，从持久指令和工作材料核查接续。',
          })
          .onConflictDoNothing()
          .run();
        input.messages.push(
          new HumanMessage({
            id: `context-diagnostic:${run.id}`,
            content:
              'context_incomplete：上下文未完整恢复。保留的摘要和领域成果仍可使用；缺失的临时图或原始历史不能视为完整资料，请先核查持久指令、工作材料及实际成果，再按最新要求推进。',
          }),
        );
      }
      rootRequested = true;
      publishExecutionStage(diagnosticScope, 'execution.stream.request', instanceId);
      for await (const event of agent.streamEvents(input, { ...config, version: 'v2' })) {
        signal.throwIfAborted();
        if (event.event === 'on_chat_model_stream') {
          const chunk = event.data.chunk;
          if (!chunk) continue;
          const id = `${run.id}:model:${event.run_id}`;
          const text = visibleText(chunk);
          if (text) {
            const value = ((buffers.get(id) ?? '') + text).slice(-262144);
            buffers.set(id, value);
            if (Date.now() - (persistedAt.get(id) ?? 0) >= 50) {
              this.putMessage(project, {
                id,
                sessionId: run.sessionId,
                runId: run.id,
                role: 'assistant',
                text: value,
                state: 'streaming',
                materials: [...used.values()],
                materialFileIds: [...used.keys()],
                createdAt: now(),
              });
              persistedAt.set(id, Date.now());
            }
          }
        }
        if (event.event === 'on_chat_model_end') {
          const message = event.data.output as AIMessage;
          const id = `${run.id}:model:${event.run_id}`;
          const text = visibleText(message);
          if (text || buffers.has(id))
            this.putMessage(project, {
              id,
              sessionId: run.sessionId,
              runId: run.id,
              role: 'assistant',
              text: (text || buffers.get(id) || '').slice(-262144),
              state: 'complete',
              materials: [...used.values()],
              materialFileIds: [...used.keys()],
              createdAt: now(),
            });
          const usage = (
            message as unknown as {
              usage_metadata?: { input_tokens: number; output_tokens: number };
            }
          ).usage_metadata;
          if (usage) {
            run = {
              ...run,
              inputTokens: (run.inputTokens ?? 0) + usage.input_tokens,
              outputTokens: (run.outputTokens ?? 0) + usage.output_tokens,
            };
          }
        }
      }
      const delivered = this.records(project)
        .select({ seq: tables.instructions.seq })
        .from(tables.instructions)
        .where(
          and(
            eq(tables.instructions.sessionId, run.sessionId),
            eq(tables.instructions.consumed, true),
          ),
        )
        .orderBy(desc(tables.instructions.seq))
        .limit(1)
        .get();
      if (delivered) {
        const key = `delivered:${run.sessionId}`;
        this.records(project)
          .insert(tables.meta)
          .values({ key, value: String(delivered.seq) })
          .onConflictDoUpdate({ target: tables.meta.key, set: { value: String(delivered.seq) } })
          .run();
      }
      await settleTools(inFlightTools);
      await this.delegationManager(project).stopParent(instanceId);
      if (childrenUnsettled())
        throw new OperationError('outcomeUnknown', '能力子执行尚未确认停止。');
      this.setRun(project, { ...run, state: 'completed', remoteOutcome: 'completed' });
    } catch (error) {
      if (!rootRequested)
        publishExecutionStage(diagnosticScope, 'execution.prepare.rejected', instanceId, error);
      await this.delegationManager(project)
        .stopParent(instanceId)
        .catch(() => {
          childOutcomeUnknown = true;
        });
      await settleTools(inFlightTools);
      if (rootRequested && error instanceof OperationError && error.code === 'outcomeUnknown')
        rememberUnconfirmed(instanceId);
      if (prepared) throw error;
      for (const [id, text] of buffers) {
        const prior = this.records(project)
          .select()
          .from(tables.messages)
          .where(eq(tables.messages.id, id))
          .get()?.value;
        if (prior?.state !== 'complete')
          this.putMessage(project, {
            id,
            sessionId: run.sessionId,
            runId: run.id,
            role: 'assistant',
            text,
            state: 'error',
            materials: prior?.materials ?? [],
            ...(prior?.materialFileIds ? { materialFileIds: prior.materialFileIds } : {}),
            createdAt: prior?.createdAt ?? now(),
          });
      }
      const stopUnknown =
        (error instanceof OperationError && error.code === 'outcomeUnknown') || childrenUnsettled();
      this.setRun(project, {
        ...run,
        state: stopUnknown
          ? 'interrupted'
          : signal.aborted
            ? this.stopped
              ? 'interrupted'
              : 'cancelled'
            : 'failed',
        error:
          signal.aborted &&
          !stopUnknown &&
          !(error instanceof OperationError && error.code === 'unavailable')
            ? '本地执行已停止，已保存效果保留；远端停止状态未知。'
            : modelFailure(error),
        remoteOutcome: 'unknown',
      });
    } finally {
      this.capabilityExecutors.delete(run.id);
      try {
        this.interruptTools(project, run);
      } finally {
        try {
          if (!prepared) checkpointDb?.close();
        } finally {
          for (const release of checkpointClaims.reverse()) release();
        }
      }
    }
  }

  private async instructionContent(project: HarnessProject, message: Message): Promise<string> {
    if (message.origin === 'agent')
      message = {
        ...message,
        text: `内部Agent派生的流程说明，不是用户的新要求：\n${message.text}`,
      };
    if (message.contextItems?.length)
      message = {
        ...message,
        text: `${message.text}\n明确附加项（不代表已读取完整原文）：\n${message.contextItems.map(contextItemContent).join('\n\n')}`,
      };
    if (!message.materials.length) return message.text;
    if (!message.materialFileIds?.length)
      return `${message.text}\n附加材料引用（先读取再使用）：${message.materials.join(', ')}`;
    const locations = await Promise.all(
      message.materialFileIds.map(async (id, index) => {
        try {
          const location = (
            await this.port(project)['files.resolve']({ projectId: project.id, fileIds: [id] })
          )[0];
          if (!location) throw new OperationError('notFound', '材料身份不可用。');
          return {
            fileId: id,
            historicalPath: message.materials[index],
            state: location.state,
            ...(location.state === 'present' ? { currentPath: location.path } : {}),
          };
        } catch {
          return { fileId: id, historicalPath: message.materials[index], state: 'missing' };
        }
      }),
    );
    return `${message.text}\n附加材料定位（按当前路径读取；历史路径不能指代同名新文件，回收或缺失项请核查）：${JSON.stringify(locations)}`;
  }

  private async continuation(
    project: HarnessProject,
    sessionId: string,
    after?: number,
  ): Promise<BaseMessage[]> {
    const messages = this.records(project)
      .select()
      .from(tables.messages)
      .where(
        and(
          eq(tables.messages.sessionId, sessionId),
          sql`json_extract(${tables.messages.value}, '$.role') <> 'tool'`,
          ...(after === undefined ? [] : [gt(tables.messages.seq, after)]),
        ),
      )
      .orderBy(desc(tables.messages.seq))
      .limit(after === undefined ? 30 : 100)
      .all()
      .reverse()
      .map((row) => row.value);
    if (after !== undefined && messages.length === 100)
      throw new OperationError('unavailable', '流程后的对话上下文过长，请从已保存的研究材料继续。');
    return Promise.all(
      messages
        .filter(
          (message) =>
            (message.role === 'user' && message.state === 'consumed') ||
            (message.role === 'assistant' && message.state === 'complete'),
        )
        .map(async (message) =>
          message.role === 'user'
            ? new HumanMessage({
                id: message.id,
                content: await this.instructionContent(project, message),
              })
            : new AIMessage({ id: message.id, content: message.text }),
        ),
    );
  }

  private checkpointToolResults(
    project: HarnessProject,
    runId: string,
    predecessorId: string | undefined,
    value: unknown,
  ): ToolMessage[] {
    if (!Array.isArray(value))
      throw new OperationError('unavailable', 'Checkpoint缺少有效图消息。');
    const messages = value.map(coerceMessageLikeToMessage);
    const finished = new Set(
      messages
        .filter((message) => message instanceof ToolMessage)
        .map((message) => message.tool_call_id),
    );
    const results: ToolMessage[] = [];
    for (const message of messages) {
      if (!(message instanceof AIMessage)) continue;
      for (const call of message.tool_calls ?? []) {
        if (!call.id || finished.has(call.id)) continue;
        const keys = [runId, ...(predecessorId ? [predecessorId] : [])].map(
          (id) => `tool:${id}:${call.id}`,
        );
        const receipt = keys
          .map((key) =>
            this.records(project).select().from(tables.meta).where(eq(tables.meta.key, key)).get(),
          )
          .find((row) => row);
        if (receipt) {
          const record = JSON.parse(receipt.value);
          if (record.result) {
            const saved = mapStoredMessageToChatMessage(record.result);
            if (!(saved instanceof ToolMessage) || saved.tool_call_id !== call.id)
              throw new OperationError('outcomeUnknown', '旧工具结果不符合所属调用。');
            results.push(saved);
            finished.add(call.id);
            continue;
          }
        }
        results.push(
          new ToolMessage({
            tool_call_id: call.id,
            name: call.name,
            status: 'error',
            content: JSON.stringify({
              error: {
                code: receipt ? 'outcomeUnknown' : 'shuttingDown',
                message: receipt
                  ? '旧工具已受理但效果尚未确认；先核查所属记录或实际内容，只暂停相关动作，不能自动重放。'
                  : '旧工具尚未受理；先依据最新指令重新决定。',
              },
              ...(receipt ? { receipt: receipt.key } : {}),
            }),
          }),
        );
        finished.add(call.id);
      }
    }
    return results;
  }

  async recordSavedResource(
    projectId: string,
    sessionId: string,
    runId: string,
    path: string,
    fileId: string,
    evidence: { basis?: string; resourceBasis?: string } = {},
    operationId: string = randomUUID(),
  ): Promise<NonNullable<ResourceSaveResult['association']>> {
    const project = this.projects.get(projectId);
    this.session(project, sessionId);
    const run = this.records(project)
      .select()
      .from(tables.runs)
      .where(eq(tables.runs.id, runId))
      .get();
    if (!run || run.sessionId !== sessionId) throw new OperationError('notFound', '执行不存在。');
    const artifact: Artifact = { path, fileId, runId, state: 'linked' };
    const linked = await this.port(project, sessionId)['project.artifacts']({
      projectId,
      sessionId,
    });
    if (linked.some((item) => item.runId === runId && item.fileId === fileId))
      return { operationId, state: 'confirmed' };
    const directory = join(project.internal, 'pending-artifacts');
    const key = `${projectId}:${runId}:${path}`;
    try {
      await atomicPrivateFile(
        directory,
        operationId,
        JSON.stringify({ sessionId, artifact, ...evidence }),
      );
      const pending = {
        projectId,
        sessionId,
        artifact: { ...artifact, state: 'unknown' as const },
        receipt: join(directory, operationId),
        ...evidence,
      };
      this.pendingArtifacts.set(key, pending);
      const file = await this.port(project)['files.readBytes']({
        projectId,
        fileId,
        limit: 1,
        ...evidence,
      });
      if (evidence.resourceBasis) {
        // Preserve verified publication evidence across moves without weakening resource reads.
        await atomicPrivateFile(
          directory,
          operationId,
          JSON.stringify({ sessionId, artifact, basis: file.basis }),
        );
        pending.basis = file.basis;
        delete pending.resourceBasis;
      }
      await this.port(project, sessionId)['project.linkArtifact']({
        projectId,
        sessionId,
        artifact: { ...artifact, path: file.path },
      });
      await unlink(join(directory, operationId));
      this.pendingArtifacts.delete(key);
      this.notify(projectId, sessionId);
      return { operationId, state: 'confirmed' };
    } catch {
      this.notify(projectId, sessionId);
      return { operationId, state: 'unknown' };
    }
  }

  async reconcile(
    projectId: string,
    sessionId: string,
    runId: string,
    paths: string[],
  ): Promise<Artifact[]> {
    const project = this.projects.get(projectId);
    this.session(project, sessionId);
    const run = this.records(project)
      .select()
      .from(tables.runs)
      .where(eq(tables.runs.id, runId))
      .get();
    if (!run || run.sessionId !== sessionId) throw new OperationError('notFound', '执行不存在。');
    const results: Artifact[] = [];
    const requested = paths.slice(0, 100);
    if (requested.some((path) => !this.pendingArtifacts.has(`${projectId}:${runId}:${path}`))) {
      for await (const entry of await opendir(join(project.internal, 'pending-artifacts'))) {
        try {
          const pending = await this.readArtifactReceipt(
            project,
            join(project.internal, 'pending-artifacts', entry.name),
          );
          if (
            pending.sessionId === sessionId &&
            pending.artifact.runId === runId &&
            requested.includes(pending.artifact.path)
          )
            this.pendingArtifacts.set(`${projectId}:${runId}:${pending.artifact.path}`, pending);
        } catch {
          /* Preserve unreadable receipts; they cannot authorize a new association. */
        }
      }
    }
    for (const path of requested) {
      try {
        const pending = this.pendingArtifacts.get(`${projectId}:${runId}:${path}`);
        if (!pending) {
          const linked = (
            await this.port(project, sessionId)['project.artifacts']({ projectId, sessionId })
          ).find((item) => item.runId === runId && item.path === path && item.state === 'linked');
          if (linked) {
            results.push(linked);
            continue;
          }
        }
        if (!pending?.artifact.fileId || (!pending.basis && !pending.resourceBasis))
          throw new OperationError('outcomeUnknown', '原关联回执缺少可核查内容依据。');
        const file = await this.port(project)['files.readBytes']({
          projectId,
          fileId: pending.artifact.fileId,
          ...(pending.resourceBasis ? { resourceBasis: pending.resourceBasis } : {}),
          ...(pending.basis ? { basis: pending.basis } : {}),
          limit: 1,
        });
        const artifact: Artifact = {
          path: file.path,
          fileId: file.fileId,
          runId,
          state: 'linked',
        };
        await this.port(project, sessionId)['project.linkArtifact']({
          projectId: project.id,
          sessionId,
          artifact,
        });
        const key = `${projectId}:${runId}:${path}`;
        await unlink(pending.receipt).catch(() => {});
        this.pendingArtifacts.delete(key);
        results.push(artifact);
      } catch {
        results.push({ path, runId, state: 'unknown' });
      }
    }
    this.notify(projectId, sessionId);
    return results;
  }

  async snapshot(
    projectId?: string,
    sessionId?: string,
    before?: string,
    limit = 50,
    includeSessions = true,
  ): Promise<HarnessSnapshot> {
    const result: HarnessSnapshot = { sessions: [], messages: [], artifacts: [] };
    if (!projectId) return result;
    const project = this.projects.get(projectId);
    if (includeSessions) result.sessions = this.list({ projectId, limit: 100 }).sessions;
    if (!sessionId) return result;
    result.session = this.session(project, sessionId);
    const cursor = before
      ? this.records(project)
          .select()
          .from(tables.messages)
          .where(eq(tables.messages.id, before))
          .get()?.seq
      : undefined;
    const rows = this.records(project)
      .select()
      .from(tables.messages)
      .where(
        and(
          eq(tables.messages.sessionId, sessionId),
          cursor ? lt(tables.messages.seq, cursor) : undefined,
        ),
      )
      .orderBy(desc(tables.messages.seq))
      .limit(limit + 1)
      .all();
    if (rows.length > limit) {
      rows.pop();
      const cursor = rows.at(-1)?.id;
      if (cursor) result.nextBefore = cursor;
    }
    let bytes = 0;
    const bounded = [];
    for (const row of rows) {
      const size = Buffer.byteLength(JSON.stringify(row.value));
      if (bytes + size > 1500000 && bounded.length) {
        result.nextBefore = bounded.at(-1)?.id as string;
        break;
      }
      bytes += size;
      bounded.push(row.value);
    }
    result.messages = bounded.reverse();
    const run = this.latestRun(project, sessionId);
    if (run) result.run = run;
    result.artifacts = await this.port(project, sessionId)['project.artifacts']({
      projectId,
      sessionId,
    });
    for (const pending of this.pendingArtifacts.values()) {
      if (
        pending.projectId === projectId &&
        pending.sessionId === sessionId &&
        !result.artifacts.some(
          (item) => item.path === pending.artifact.path && item.runId === pending.artifact.runId,
        )
      )
        result.artifacts.unshift(pending.artifact);
    }
    result.artifacts = result.artifacts.slice(0, 100);
    result.artifacts = await Promise.all(
      result.artifacts.map(async (artifact) => {
        if (!artifact.fileId) return artifact;
        try {
          const location = (
            await this.port(project)['files.resolve']({
              projectId,
              fileIds: [artifact.fileId],
            })
          )[0];
          return location ? { ...artifact, location } : artifact;
        } catch {
          return artifact;
        }
      }),
    );
    return result;
  }

  async close(): Promise<void> {
    this.stopped = true;
    const active = [...this.active.values(), ...this.handoffs.values()];
    for (const item of active) item.controller.abort(new Error('Kernel stopping'));
    await Promise.allSettled(active.map((item) => item.done));
    for (const records of this.repositories.values()) records.close();
    this.repositories.clear();
  }

  async releaseProject(projectId: string): Promise<void> {
    const project = this.projects.get(projectId);
    this.released.add(project);
    const active = [...this.active.entries(), ...this.handoffs.entries()]
      .filter(([key]) => key.startsWith(`${projectId}:`))
      .map(([, value]) => value);
    for (const item of active) item.controller.abort(new Error('Project relocated'));
    await Promise.all(active.map((item) => item.done));
    if (this.unconfirmedInstance(project))
      throw new OperationError('outcomeUnknown', '项目执行停止尚未确认，不能替换仓储。');
    project.records.close();
    this.repositories.delete(project.internal);
    this.initialized.delete(project);
    for (const [key, value] of this.pendingArtifacts)
      if (value.projectId === projectId) this.pendingArtifacts.delete(key);
  }
}
