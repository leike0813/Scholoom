import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { Broker, type Handlers } from '@scholoom/broker';
import {
  decodeRisWriterResult,
  EditorRuntime,
  type ReportResourcePorts,
  ReportResources,
  ResourceAccess,
  reportHeaderStart,
  risWriterEntry,
  typstCompilerEntry,
} from '@scholoom/editor/node';
import { LiteratureCatalog, MaterialReading } from '@scholoom/library/node';
import { failure, fileFingerprint, ManagedNode, ProcessAdmission } from '@scholoom/platform/node';
import { ProgramEnvironments, ProgramRecords, ProgramRuns } from '@scholoom/programs/node';
import {
  DirectoryBrowser,
  FileTransfers,
  ProjectFileWatches,
  Projects,
  ProjectTargetReader,
  ProjectTasks,
  TaskGraphs,
} from '@scholoom/projects/node';
import {
  type BusinessInputs,
  type BusinessMethod,
  type BusinessOutputs,
  businessSchemas,
  type CallArguments,
  type CallContext,
  type ExecutionResourcePort,
  OperationError,
  type ResourceCreationInputs,
  type ResourceCreationOutputs,
  type ResourceDescriptor,
  type ResourceEvidence,
  type ResourceInputs,
  type ResourceLibraryPort,
  type ResourceLocator,
  type ResourceRef,
  type ResourceSaveResult,
  resourceFormatForName,
  type WorkbenchChange,
} from '@scholoom/protocol';
import {
  type EditorInputs,
  type EditorPlatformInputs,
  type EditorPlatformOutputs,
  editorPlatformOperations,
  supportsManuscriptRendering,
} from '@scholoom/protocol/editor';
import {
  type HarnessModuleInputs,
  type HarnessModuleOutputs,
  harnessModuleOperations,
} from '@scholoom/protocol/harness';
import {
  type AcceptAnalysis,
  type AnalysisReceipt,
  type LibraryInputs,
  type LibraryModuleInputs,
  type LibraryModuleOutputs,
  type LibraryToolPort,
  libraryModuleOperations,
} from '@scholoom/protocol/library';
import {
  type ModelsModuleInputs,
  type ModelsModuleOutputs,
  modelsModuleOperations,
} from '@scholoom/protocol/models';
import {
  type PlatformCommandInput,
  type PlatformCommandResult,
  type PlatformProgramInputs,
  type PlatformProgramOutputs,
  platformCommandOperations,
  platformProgramOperations,
} from '@scholoom/protocol/platform';
import {
  type ProgramsInputs,
  type ProgramsInternalInputs,
  type ProgramsInternalOutputs,
  programsInternalOperations,
} from '@scholoom/protocol/programs';
import {
  type FileEdit,
  type FileEditOrigin,
  type HarnessProjectPort,
  isFileEditOrigin,
  type ProjectExecutionInputs,
  type ProjectExecutionOutputs,
  type ProjectFilePort,
  type ProjectHarnessInputs,
  type ProjectHarnessOutputs,
  type ProjectMaterialInputs,
  type ProjectMaterialOutputs,
  type ProjectsInputs,
  type ProjectTargetReadInputs,
  type ProjectTargetReadOutputs,
  type ProjectTargetReadPort,
  type ProjectTaskInputs,
  projectExecutionOperations,
  projectHarnessOperations,
  projectMaterialOperations,
  projectTargetReadOperations,
  type ResearchProjectPort,
  type TaskGraphInputs,
  type TaskPort,
  type TaskResearchPort,
} from '@scholoom/protocol/projects';
import { reportLimits } from '@scholoom/protocol/reports';
import {
  type ResearchModuleInputs,
  type ResearchModuleOutputs,
  researchModuleOperations,
} from '@scholoom/protocol/research';
import type { ZoteroInputs, ZoteroPort } from '@scholoom/protocol/zotero';
import { type CommandWorkspace, ManagedCommands } from './commands.js';
import { executionResources } from './execution-resources.js';
import { type ReportViewInstallation, ReportViews } from './report-views.js';
import { initializeProjectContainer } from './storage/project-container.js';
import { WorkbenchContextStore } from './workbench-context.js';
import { type IsolatedZotero, ZoteroOperations, type ZoteroRuntime } from './zotero.js';

const applicationSchemas: typeof editorPlatformOperations &
  typeof platformProgramOperations &
  typeof programsInternalOperations &
  typeof platformCommandOperations &
  typeof businessSchemas &
  typeof projectMaterialOperations &
  typeof projectExecutionOperations &
  typeof harnessModuleOperations &
  typeof researchModuleOperations &
  typeof libraryModuleOperations &
  Omit<typeof projectHarnessOperations, keyof typeof businessSchemas> &
  typeof modelsModuleOperations &
  typeof projectTargetReadOperations = {
  ...editorPlatformOperations,
  ...platformProgramOperations,
  ...programsInternalOperations,
  ...platformCommandOperations,
  ...businessSchemas,
  ...projectMaterialOperations,
  ...projectExecutionOperations,
  ...harnessModuleOperations,
  ...researchModuleOperations,
  ...libraryModuleOperations,
  ...projectHarnessOperations,
  ...modelsModuleOperations,
  ...projectTargetReadOperations,
} as const;
type InternalInputs = {
  'platform.command': PlatformCommandInput;
} & EditorPlatformInputs &
  PlatformProgramInputs &
  ProgramsInternalInputs &
  ProjectMaterialInputs &
  ProjectExecutionInputs &
  HarnessModuleInputs &
  ResearchModuleInputs &
  LibraryModuleInputs &
  ProjectHarnessInputs &
  ModelsModuleInputs &
  ProjectTargetReadInputs;
type InternalOutputs = {
  'platform.command': PlatformCommandResult;
} & EditorPlatformOutputs &
  PlatformProgramOutputs &
  ProgramsInternalOutputs &
  ProjectMaterialOutputs &
  ProjectExecutionOutputs &
  HarnessModuleOutputs &
  ResearchModuleOutputs &
  LibraryModuleOutputs &
  ProjectHarnessOutputs &
  ModelsModuleOutputs &
  ProjectTargetReadOutputs;
type ApplicationInputs = BusinessInputs & Omit<InternalInputs, keyof BusinessInputs>;
type ApplicationOutputs = BusinessOutputs & Omit<InternalOutputs, keyof BusinessOutputs>;
const architecture: { modules: { name: string; consumes?: string[] }[] } = JSON.parse(
  readFileSync(new URL('./architecture.json', import.meta.url), 'utf8'),
);
const libraryConsumes =
  architecture.modules.find((module) => module.name === 'library')?.consumes ?? [];
const materialMethods = Object.keys(projectMaterialOperations).filter(
  (method): method is keyof ProjectMaterialInputs => libraryConsumes.includes(method),
);
export type FileExecutionFacts = {
  projectId: string;
  sessionId: string;
  runId: string;
  instanceId: string;
  instructionIds?: string[];
  delegation?: Extract<FileEditOrigin, { kind: 'execution' }>['delegation'];
};

export type FoundationMethod =
  | keyof ZoteroInputs
  | keyof ProgramsInputs
  | keyof ResourceInputs
  | keyof ResourceCreationInputs
  | keyof ProjectTaskInputs
  | keyof TaskGraphInputs
  | keyof EditorInputs
  | Exclude<keyof ProjectsInputs, 'project.restore' | 'artifacts.reconcile'>
  | keyof LibraryInputs;

export class ManualApplication {
  readonly workbenchContexts = new WorkbenchContextStore();
  readonly resources: ResourceAccess;
  readonly editor: EditorRuntime;
  readonly programs: ProgramRuns;
  readonly programEnvironments: ProgramEnvironments;
  private readonly commandRunner: ManagedCommands;
  private readonly zotero: ZoteroOperations;
  private readonly programWorkspaces = new Map<string, CommandWorkspace>();
  private readonly programControls = new Map<
    string,
    { controller: AbortController; context: CallContext; detach: () => void }
  >();
  private programStartupProblem: OperationError | undefined;
  private readonly hostInstanceId = crypto.randomUUID();
  readonly projects: Projects;
  readonly library: LiteratureCatalog;
  readonly transfers: FileTransfers;
  readonly fileWatches: ProjectFileWatches;
  private readonly directories: DirectoryBrowser;
  protected readonly processes = new ProcessAdmission();
  private readonly resourceReading = new MaterialReading(undefined, this.processes);
  private readonly reportViews: ReportViews;
  protected revision = 0;
  private listeners = new Set<(change: WorkbenchChange) => void>();
  protected readonly broker: Broker<
    typeof applicationSchemas,
    ApplicationInputs,
    ApplicationOutputs
  > = new Broker<typeof applicationSchemas, ApplicationInputs, ApplicationOutputs>(
    applicationSchemas,
  );
  private readonly product = this.broker.consumer(
    { moduleId: 'product', principal: { kind: 'human', id: 'local' }, role: 'product' },
    Object.keys(businessSchemas) as BusinessMethod[],
  );
  constructor(
    private readonly directory: string,
    private readonly taskResearch?: TaskResearchPort,
    isolatedZotero?: IsolatedZotero,
    private readonly zoteroRuntime?: ZoteroRuntime,
    reportInstallation?: ReportViewInstallation,
  ) {
    this.reportViews = new ReportViews({
      admission: this.processes,
      ...(reportInstallation ? { installation: reportInstallation } : {}),
      authorization: (evidence, context) => this.reportAuthorization(context, evidence, 'read'),
      freeze: async (entry, context) => {
        const ports = this.reportResourcePorts(context);
        const current = await ports.describe(entry.ref);
        if (current.basis === entry.basis) return new ReportResources(ports).freeze(entry);
        const { original, content } = await this.reportOriginal(entry, context);
        return new ReportResources(ports).freezeHistorical(original, content, 'read');
      },
    });
    this.broker.register('workbench-context', {
      'workbench.context.publish': ({ snapshot }, context) => {
        this.workbenchContexts.publish(context.workbenchSource, snapshot);
        return { ok: true };
      },
    });
    this.projects = new Projects(directory, initializeProjectContainer, (id) =>
      this.projectReplacing(id),
    );
    this.editor = new EditorRuntime(join(directory, 'editor'), (context, signal) => {
      const port = this.modulePort({ ...context, ...(signal ? { signal } : {}) }, 'editor');
      return {
        requireRenderAvailable: (engine) => {
          ManagedNode.requireAvailable();
          if (engine === 'typst') {
            try {
              accessSync(typstCompilerEntry, constants.X_OK);
            } catch {
              throw new OperationError('unavailable', '受管 Typst 编译器未安装或无法执行。');
            }
          }
        },
        check: async (projectId, access) => {
          await port.call('project.check', { projectId, access });
        },
        read: (projectId, path) => port.call('files.read', { projectId, path }),
        material: (projectId, path) => port.call('project.material', { projectId, path }),
        locate: async (projectId, fileId) => {
          const [location] = await port.call('files.resolve', { projectId, fileIds: [fileId] });
          if (location?.state !== 'present')
            throw new OperationError('notFound', '原稿已移动或缺失。');
          return location.path;
        },
        command: ({ tool, ...input }) =>
          port.call('platform.command', { ...input, executableId: tool }),
        risWriter: (input) => port.call('platform.editorRisWriter', input),
        importBegin: (input) => port.call('files.importBegin', input),
        importChunk: (input) => port.call('files.importChunk', input),
        importFinish: (input) => port.call('files.importFinish', input),
      };
    });
    const commands = new ManagedCommands(
      this.processes,
      (workspaceId) => this.commandWorkspace(workspaceId),
      (workspace, context) => {
        if (
          context.principal.kind === 'agent' ||
          context.workDomain ||
          context.role === 'execution' ||
          context.role === 'compute'
        )
          this.checkExecutionContext(context);
        if (workspace.projectId) this.projects.get(workspace.projectId).check('read');
        if (context.moduleId === 'library') this.checkBibliographyContext(context);
      },
    );
    this.commandRunner = commands;
    this.zotero = new ZoteroOperations(
      join(directory, 'zotero'),
      commands,
      this.processes,
      (context) => this.modulePort(context, 'kernel'),
      isolatedZotero,
      zoteroRuntime,
    );
    this.registerProjectHandlers('command-platform', {
      'platform.command': (input, context) => commands.execute(input, context),
      'platform.editorRisWriter': async (input, context) => {
        if (Buffer.byteLength(input.json) > 262144)
          throw new OperationError('tooLarge', 'RIS 输入超过256KiB。');
        const result = await commands.execute(
          {
            workspaceId: input.workspaceId,
            executableId: 'ris-writer',
            args: [],
            input: input.json,
            timeoutMs: 30000,
          },
          context,
        );
        return decodeRisWriterResult(result);
      },
      'platform.programStart': (input, context) => {
        let seq = 0;
        return commands.start(
          input,
          context,
          async (event, commandInstanceId) => {
            const port = this.modulePort(
              {
                moduleId: 'kernel',
                role: 'host',
                principal: { kind: 'system', id: this.hostInstanceId },
              },
              'kernel',
            );
            await port.call('programs.commandEvent', {
              programRunId: input.workspaceId,
              hostInstanceId: this.hostInstanceId,
              commandInstanceId,
              seq: seq++,
              event,
            });
            if (event.kind === 'stopped') {
              this.programControls.get(input.workspaceId)?.detach();
              this.programControls.delete(input.workspaceId);
              this.programWorkspaces.delete(input.workspaceId);
            }
          },
          (error) => this.programs.observationFailed(input.workspaceId, error),
        );
      },
      'platform.programCancel': (input, context) => commands.cancel(input, context),
      'platform.editorCommand': ({ tool, ...input }, context) =>
        commands.execute({ ...input, executableId: tool }, context),
    });
    this.transfers = new FileTransfers(this.projects, (projectId) => this.changed(projectId));
    this.fileWatches = new ProjectFileWatches(
      (id) => this.projects.get(id),
      (projectId, paths) => {
        this.projects.get(projectId).files.changed();
        this.changed(projectId, undefined, false, false, paths);
      },
    );
    this.directories = new DirectoryBrowser(directory);
    this.resources = new ResourceAccess(
      (context) => {
        const port = this.modulePort(context, 'editor');
        return {
          ...(context.targetRead ? { target: this.projectTargetRead(context) } : {}),
          render: {
            describe: (locator) => this.editor.resource(locator, context),
            read: (input) => this.editor.readResource(input, context),
          },
          project: {
            'files.resolve': (input) => port.call('files.resolve', input),
            'files.read': (input) => port.call('files.read', input),
            'files.readBytes': (input) => port.call('files.readBytes', input),
            'project.material': (input) => port.call('project.material', input),
            'project.saveFile': (input) => port.call('project.saveFile', input),
          },
          library: Object.fromEntries(
            [
              'attachment',
              'analysis',
              'readAnalysis',
              'note',
              'saveNote',
              'status',
              'readAttachment',
              'pdfInfo',
              'readPdfPage',
              'documentInfo',
              'readDocumentSection',
              'searchDocument',
              'readDocumentResource',
            ].map((method) => [
              `library.${method}`,
              (input: never) => port.call(`library.${method}` as keyof ResourceLibraryPort, input),
            ]),
          ) as ResourceLibraryPort,
        };
      },
      {
        run: (load, format, method, input, options) => {
          type Request = Parameters<MaterialReading['run']>[1];
          const request =
            method === 'pdfInfo'
              ? { kind: 'info' as const }
              : method === 'readPdfPage'
                ? { kind: 'text' as const, ...input }
                : { kind: 'document' as const, format, method: `library.${method}`, input };
          return this.resourceReading.run(load, request as Request, options);
        },
      },
    );
    this.registerProjectHandlers('project-materials', {
      'project.checkRead': ({ projectId, agent }, context) => {
        return this.projectMaterialAccess(projectId, agent, context, () => {
          this.projects.get(projectId).check('read');
          return { ok: true };
        });
      },
      'project.material': ({ projectId, path, agent }, context) => {
        this.checkProjectScope(projectId, context);
        return this.projectMaterialAccess(projectId, agent, context, () =>
          this.projects.get(projectId).material(path),
        );
      },
    });
    this.registerProjectHandlers('project-execution', {
      'project.fileRevision': ({ projectId }, context) => {
        this.checkProjectScope(projectId, context);
        return this.projects.get(projectId).files.revision;
      },
      'projects.list': () => this.projects.list(),
      'project.artifacts': ({ projectId, sessionId, item }, context) => {
        this.checkProjectScope(projectId, context);
        return this.projects.get(projectId).artifacts(sessionId, item);
      },
      'project.creationReceipt': (input, context) => {
        if (context.role !== 'execution' || context.targetRead || !context.runId)
          throw new OperationError('permissionDenied', '创建回执仅限所属执行核查。');
        this.checkProjectScope(input.projectId, context);
        this.checkFileHistoryContext(context);
        return this.resourceCreation(input, context, true);
      },
      'project.editEvidence': ({ projectId, fileId, editId }, context) => {
        if (context.targetRead)
          throw new OperationError('permissionDenied', '目标项目不开放修改证明。');
        this.checkProjectScope(projectId, context);
        this.checkFileHistoryContext(context);
        const { id, origin, afterEvidence } = this.projects.get(projectId).edit(fileId, editId);
        return {
          id,
          fileId,
          ...(origin ? { origin } : {}),
          ...(afterEvidence ? { afterEvidence } : {}),
        };
      },
      'project.linkArtifact': ({ projectId, sessionId, artifact }, context) => {
        this.checkProjectScope(projectId, context);
        this.projects.get(projectId).linkArtifact(sessionId, artifact);
        return { ok: true };
      },
      'project.check': ({ projectId, access }, context) => {
        this.checkProjectScope(projectId, context);
        this.projects.get(projectId).check(access);
        return { ok: true };
      },
      'project.path': ({ projectId, path, allowMissing }, context) => {
        this.checkProjectScope(projectId, context);
        return this.projects.get(projectId).path(path, allowMissing);
      },
      'project.saveFile': async (
        { projectId, path, content, basis, expectedFileId, resourceBasis },
        context,
      ) => {
        this.checkProjectScope(projectId, context);
        return this.projects
          .get(projectId)
          .save(path, content, basis, undefined, expectedFileId, undefined, resourceBasis, {
            origin: await this.fileOrigin(projectId, context),
          });
      },
    });
    this.registerProjectHandlers('project-target-read', {
      'project.readTarget': async ({ targetProjectId, request }, context) => {
        const source = context.projectId && this.projects.get(context.projectId);
        const target = this.projects.get(targetProjectId);
        const authorize = () => {
          this.checkResourceContext(context);
          if (
            context.moduleId !== 'harness' ||
            (context.role !== 'execution' && !this.isInstructionAdmission(context)) ||
            context.principal.kind !== 'agent' ||
            !source ||
            !context.sessionId ||
            context.principal.id !== context.sessionId ||
            context.workDomain?.projectId !== source.project.id ||
            context.workDomain.sessionId !== context.sessionId ||
            context.workDomain.kind !==
              (source.project.id === 'application' ? 'application' : 'project') ||
            context.targetRead?.targetProjectId !== targetProjectId ||
            context.targetRead.access !== 'read' ||
            source.project.trust !== 'trusted' ||
            target.project.trust !== 'trusted' ||
            this.projects.get(source.project.id) !== source ||
            this.projects.get(targetProjectId) !== target
          )
            throw new OperationError('permissionDenied', '目标读取不属于获授权的执行范围。');
        };
        const delivery = await this.projects.withTargetRead(
          context,
          targetProjectId,
          authorize,
          async () => {
            const reader = new ProjectTargetReader(target);
            let report:
              | { resources: ReportResources; snapshot: BusinessOutputs['resources.report'] }
              | undefined;
            if (request.kind !== 'list') {
              const descriptor = await reader.read({
                kind: 'describe',
                fileId: request.fileId,
                ...(request.basis ? { basis: request.basis } : {}),
              });
              if (
                descriptor.kind === 'describe' &&
                resourceFormatForName(descriptor.path) === 'html'
              ) {
                const resources = new ReportResources(
                  this.targetReportPorts(reader, targetProjectId, context, authorize),
                );
                const entry: ResourceEvidence = {
                  ref: { source: 'project', projectId: targetProjectId, fileId: descriptor.fileId },
                  basis: descriptor.basis,
                };
                if (await resources.isReport(entry))
                  report = { resources, snapshot: await resources.snapshot(entry, 'send') };
              }
            }
            const result = await reader.read(
              report && request.kind !== 'list'
                ? { ...request, basis: report.snapshot.resource.basis }
                : request,
            );
            let evidence: ResourceEvidence[] | undefined;
            if (report) {
              const { ref, basis } = report.snapshot.resource;
              const snapshot = await report.resources.snapshot({ ref, basis }, 'send');
              evidence = this.reportEvidence(snapshot);
            }
            authorize();
            return { result, evidence };
          },
        );
        authorize();
        if (delivery.evidence) this.reportUsed(context, delivery.evidence);
        return delivery.result;
      },
    });
    const libraryMaterials = this.broker.consumer(
      { moduleId: 'library', principal: { kind: 'system', id: 'host' }, role: 'host' },
      materialMethods,
    );
    this.library = new LiteratureCatalog(
      directory,
      () => this.changed(undefined, undefined, false, true),
      {
        'project.checkRead': (input) => libraryMaterials.call('project.checkRead', input),
        'project.material': (input) => libraryMaterials.call('project.material', input),
      },
      new MaterialReading(undefined, this.processes),
    );
    this.registerProjectHandlers('manual', this.foundationHandlers);
    this.broker.register('library-internal', {
      'library.acceptAnalysis': (input, context) => {
        const binding = context.signal && this.analysisAdmissions.get(context.signal);
        if (
          !binding ||
          context.moduleId !== 'research' ||
          context.role !== 'host' ||
          context.principal.kind !== 'system' ||
          context.principal.id !== this.hostInstanceId
        )
          throw new OperationError('permissionDenied', '库成果接纳需要宿主核验身份。');
        return this.projects.withAccess(
          binding.context,
          () =>
            this.library.acceptAnalysis(
              input,
              binding.context.principal,
              binding.check,
              binding.context.signal,
            ),
          binding.check,
        );
      },
      'library.selection': (input, context) => {
        this.instructionResources(context).check([], true);
        return this.library.selection(input);
      },
      'library.checkSelection': (input, context) => {
        this.instructionResources(context).check([], true);
        this.library.checkSelection(input);
        return { ok: true };
      },
      'library.check': ({ access }) => {
        this.library.check(access);
        return { ok: true };
      },
    });
    this.programs = new ProgramRuns({
      records: (id) => new ProgramRecords(this.projects.get(id).internal),
      check: (id, context, write) => this.programAccess(id, context, write),
      available: () => {
        if (this.programStartupProblem) throw this.programStartupProblem;
        ManagedNode.requireAvailable();
      },
      describe: async (evidence, context) => {
        const descriptor = await this.modulePort(context, 'programs').call('resources.describe', {
          locator: evidence.ref,
        });
        if (descriptor.basis !== evidence.basis)
          throw new OperationError('contentChanged', '程序材料依据已变化。');
        return descriptor;
      },
      output: (projectId, path, context) =>
        this.modulePort(context, 'programs').call('resources.describe', {
          locator: { source: 'project', projectId, path },
        }),
      mkdir: async (projectId, path, context) => {
        let current = '';
        for (const part of path.split('/')) {
          current = current ? `${current}/${part}` : part;
          try {
            await this.modulePort(context, 'programs').call('files.mkdir', {
              projectId,
              operationId: crypto.randomUUID(),
              path: current,
            });
          } catch (error) {
            if (!(error instanceof OperationError) || error.code !== 'contentChanged') throw error;
          }
        }
      },
      environment: (id, environmentId) => this.programEnvironments.resolve(id, environmentId),
      launch: async (run, executable, args, cwd, timeoutMs, env, context) => {
        const controller = new AbortController();
        const stop = () =>
          controller.abort(
            context.signal?.reason ?? new OperationError('shuttingDown', '父执行已停止。'),
          );
        const parent = context.principal.kind === 'agent' ? context.signal : undefined;
        parent?.addEventListener('abort', stop, { once: true });
        if (parent?.aborted) stop();
        const control = {
          controller,
          context: { ...context, signal: controller.signal },
          detach: () => parent?.removeEventListener('abort', stop),
        };
        this.programControls.set(run.programRunId, control);
        const port = this.modulePort(control.context, 'programs');
        const location = await port.call('project.path', { projectId: run.projectId, path: cwd });
        const directory = location;
        const identity = statSync(directory, { bigint: true });
        const source = this.projects.get(run.projectId);
        this.programWorkspaces.set(run.programRunId, {
          ownerModuleId: 'programs',
          projectId: run.projectId,
          directory,
          executables: new Map([[run.command?.executableId ?? 'program', executable]]),
          ...(env ? { env } : {}),
          authorizationContext: () => control.context,
          beforeLaunch: async () => {
            await this.programAccess(run.projectId, control.context, true);
            if (run.kind === 'program' && run.environmentId)
              await this.programEnvironments.validate(
                run.projectId,
                run.environmentId,
                control.context,
              );
            if (this.projects.get(run.projectId) !== source)
              throw new OperationError('instanceMismatch', '项目实例已变化。');
            const now = statSync(directory, { bigint: true });
            if (now.dev !== identity.dev || now.ino !== identity.ino)
              throw new OperationError('contentChanged', '程序工作目录已变化。');
            for (const item of [run.code, ...(run.inputs ?? [])]) {
              if (!item) continue;
              const descriptor = await this.modulePort(control.context, 'programs').call(
                'resources.describe',
                { locator: item.ref },
              );
              if (descriptor.basis !== item.basis)
                throw new OperationError('contentChanged', '程序材料在等待期间已变化。');
              if (
                item === run.code &&
                descriptor.path !== posix.normalize(posix.join(cwd, args[0] ?? ''))
              )
                throw new OperationError(
                  'contentChanged',
                  '程序入口位置已变化，请重新读取后运行。',
                );
            }
          },
        });
        try {
          const accepted = await port.call('platform.programStart', {
            workspaceId: run.programRunId,
            executableId: run.command?.executableId ?? 'program',
            args,
            timeoutMs,
          });
          return accepted.commandInstanceId;
        } catch (error) {
          control.detach();
          this.programControls.delete(run.programRunId);
          this.programWorkspaces.delete(run.programRunId);
          throw error;
        }
      },
      cancel: async (_projectId, runId, commandInstanceId, context) => {
        await this.modulePort(context, 'programs').call('platform.programCancel', {
          workspaceId: runId,
          commandInstanceId,
        });
      },
      changed: (projectId, runId) => this.programChanged(projectId, runId),
      retainUnknown: (id) => this.processes.retainUnknown(id),
      prepareHandoff: (id, context) => {
        const control = this.programControls.get(id);
        if (!control) throw new OperationError('instanceMismatch', '没有可移交的活动程序。');
        const check = () => {
          if (this.programControls.get(id) !== control)
            throw new OperationError('instanceMismatch', '程序控制已变化。');
          control.controller.signal.throwIfAborted();
        };
        check();
        const next = { ...context, signal: control.controller.signal };
        return () => {
          check();
          control.detach();
          control.context = next;
        };
      },
    });
    this.programEnvironments = new ProgramEnvironments(join(directory, 'programs'), {
      check: (id, context) => this.programAccess(id, context),
      describe: async (evidence, context) => {
        const descriptor = await this.modulePort(context, 'programs').call('resources.describe', {
          locator: evidence.ref,
        });
        if (
          descriptor.basis !== evidence.basis ||
          !descriptor.path ||
          descriptor.ref.source !== 'project'
        )
          throw new OperationError('contentChanged', '环境声明依据已变化。');
        const path = await this.modulePort(context, 'programs').call('project.path', {
          projectId: descriptor.ref.projectId,
          path: descriptor.path,
        });
        return { path, relativePath: descriptor.path, basis: descriptor.basis };
      },
      launch: (input, context) => this.programs.launch(input, context),
      wait: (id, runId, context) => this.programs.wait(id, runId, context),
      logs: async (id, runId, context) => {
        let next = 0;
        let content = '';
        for (;;) {
          const page = await this.programs.logs(
            { projectId: id, programRunId: runId, after: next },
            context,
          );
          if (page.truncatedBefore > 0 || page.error)
            throw new OperationError('tooLarge', '环境检查输出不完整。');
          content += page.entries
            .filter((entry) => entry.stream === 'stdout')
            .map((entry) => entry.text)
            .join('');
          if (!page.entries.length) break;
          next = page.next;
        }
        return content;
      },
    });
    this.registerProjectHandlers('programs', {
      'programs.start': (input, context) => this.programs.start(input, context),
      'programs.run': (input, context) => this.programs.run(input, context),
      'programs.runs': (input, context) => this.programs.list(input, context),
      'programs.logs': (input, context) => this.programs.logs(input, context),
      'programs.cancel': (input, context) => this.programs.cancel(input, context),
      'programs.handoff': (input, context) => this.programs.handoff(input, context),
      'programs.reconcile': (input, context) => this.programs.reconcile(input, context),
      'programs.environments': (input, context) => this.programEnvironments.list(input, context),
      'programs.registerEnvironment': (input, context) =>
        this.programEnvironments.register(input, context),
      'programs.environmentPlan': (input, context) => this.programEnvironments.plan(input, context),
      'programs.environmentPlanStatus': (input, context) =>
        this.programEnvironments.planStatus(input, context),
      'programs.authorizeEnvironment': (input, context) =>
        this.programEnvironments.authorize(input, context),
      'programs.environmentPrepare': (input, context) =>
        this.programEnvironments.prepare(input, context),
    });
    this.broker.register('program-observer', {
      'programs.commandEvent': (input, context) => {
        if (
          context.moduleId !== 'kernel' ||
          context.role !== 'host' ||
          context.principal.kind !== 'system' ||
          context.principal.id !== this.hostInstanceId
        )
          throw new OperationError('permissionDenied', '无效程序观察来源。');
        return this.programs.event(input);
      },
    });
  }
  async initialize(report: (phase: string) => void = () => {}): Promise<void> {
    report('recovering-report-executions');
    await this.reportViews.initialize();
    report('checking-zotero-supervision');
    const zoteroRecovery = await this.zotero.recover();
    report(
      zoteroRecovery.state === 'clear' ? 'zotero-supervision-clear' : 'zotero-supervision-blocked',
    );
    report('initializing-library');
    await this.library.initialize();
    this.zotero.bind(this.zoteroRuntime?.settings, this.library.status().id);
    report('library-initialized');
    report('initializing-projects');
    await this.projects.initialize();
    report('projects-initialized');
    report('initializing-program-records');
    try {
      const registered: unknown = JSON.parse(
        readFileSync(join(this.directory, 'projects.json'), 'utf8'),
      );
      if (
        !Array.isArray(registered) ||
        registered.some(
          (path) =>
            typeof path !== 'string' ||
            !this.projects.all().some((store) => store.project.path === path),
        )
      )
        throw new OperationError('outcomeUnknown', '已登记项目无法全部核查，程序归属仍需确认。');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.programStartupProblem = new OperationError(
          'outcomeUnknown',
          '已登记项目无法完整核查；执行容量保留，需恢复可读后重启核查。',
        );
        while (this.processes.status.active < this.processes.status.limit) {
          const retained = this.processes.reserve();
          retained.retainUntil(new Promise<void>(() => {}));
          retained.release();
        }
      }
    }
    this.programs.initialize(this.projects.all().map((store) => store.project.id));
    report('program-records-initialized');
    report('initializing-program-environments');
    await this.programEnvironments.initialize();
    report('program-environments-initialized');
  }
  private registerProjectHandlers<K extends keyof ApplicationInputs>(
    owner: string,
    handlers: Pick<Handlers<ApplicationInputs, ApplicationOutputs>, K>,
  ): void {
    const guarded = Object.fromEntries(
      Object.entries(handlers).map(([method, handler]) => [
        method,
        (input: unknown, context: CallContext) =>
          this.projects.withAccess(context, () =>
            (handler as (input: unknown, context: CallContext) => unknown)(input, context),
          ),
      ]),
    ) as Pick<Handlers<ApplicationInputs, ApplicationOutputs>, K>;
    this.broker.register(owner, guarded);
  }
  private projectMaterialAccess<T>(
    projectId: string,
    agent: boolean | undefined,
    context: CallContext,
    action: () => T,
  ): T {
    if (agent !== undefined && context.moduleId !== 'library')
      throw new OperationError('permissionDenied', '材料来源只能由文献模块提供。');
    return this.projects.withAccess(
      agent
        ? { role: 'execution', principal: { kind: 'agent', id: 'library-batch' }, projectId }
        : context,
      action,
    );
  }
  protected async projectOpened(): Promise<void> {
    this.programs.initialize(this.projects.all().map((store) => store.project.id));
  }
  protected async projectReplacing(projectId: string): Promise<void> {
    await this.programs.releaseProject(projectId);
  }
  protected executionFileFacts(
    _context: CallContext,
  ): FileExecutionFacts | undefined | Promise<FileExecutionFacts | undefined> {
    return undefined;
  }
  protected checkFileHistoryContext(context: CallContext): void {
    if (context.principal.kind === 'agent') this.checkExecutionContext(context);
  }
  protected async fileOrigin(projectId: string, context: CallContext): Promise<FileEditOrigin> {
    const principal = context.principal;
    if (principal.kind === 'human')
      return {
        kind: 'human',
        projectId,
        moduleId: context.moduleId,
        principal: { kind: 'human', id: principal.id },
      };
    if (principal.kind === 'system')
      return {
        kind: 'system',
        projectId,
        moduleId: context.moduleId,
        principal: { kind: 'system', id: principal.id },
      };
    this.checkExecutionContext(context);
    if (
      context.projectId !== projectId ||
      !context.sessionId ||
      principal.id !== context.sessionId ||
      !context.runId ||
      !context.instanceId
    )
      throw new OperationError('permissionDenied', '文件修改来源缺少所属执行。');
    const facts = await this.executionFileFacts(context);
    this.checkExecutionContext(context);
    if (
      facts &&
      (['projectId', 'sessionId', 'runId', 'instanceId'] as const).some(
        (key) => facts[key] !== context[key],
      )
    )
      throw new OperationError('instanceMismatch', '文件来源事实不属于当前执行。');
    const origin: FileEditOrigin = {
      kind: 'execution',
      projectId,
      moduleId: context.moduleId,
      principal: { kind: 'agent', id: principal.id },
      sessionId: context.sessionId,
      runId: context.runId,
      instanceId: context.instanceId,
      instructionContext: facts?.instructionIds
        ? { state: 'observed', instructionIds: [...facts.instructionIds] }
        : { state: 'unknown', reason: 'notCaptured' },
      tool: { state: 'unknown', reason: 'notBound' },
      ...(facts?.delegation ? { delegation: { ...facts.delegation } } : {}),
    };
    if (!isFileEditOrigin(origin))
      throw new OperationError('unavailable', '执行来源事实不符合文件契约。');
    return origin;
  }
  protected checkExecutionContext(_context: CallContext): void {
    throw new OperationError('unavailable', '当前组合没有执行实例提供者。');
  }
  private libraryBatchAuthorization(context: CallContext): (() => void) | undefined {
    if (context.principal.kind !== 'agent') return undefined;
    return () => {
      this.checkExecutionContext(context);
      this.projects.get(context.projectId ?? '').check('send');
      this.library.check('read');
      this.library.check('send');
    };
  }
  private readonly risWriterBasis = new WeakMap<object, string[]>();
  private checkBibliographyContext(context: CallContext): void {
    context.signal?.throwIfAborted();
    this.library.check('read');
    if (context.principal.kind === 'agent') {
      this.checkExecutionContext(context);
      this.library.check('send');
      if (context.projectId && context.projectId !== 'application') {
        this.projects.get(context.projectId).check('read');
        this.projects.get(context.projectId).check('send');
      }
    }
  }
  protected commandWorkspace(workspaceId: string): CommandWorkspace {
    const zotero = this.zotero.workspace(workspaceId);
    if (zotero) return zotero;
    const program = this.programWorkspaces.get(workspaceId);
    if (program) return program;
    const workspace = this.editor.commandWorkspace(workspaceId);
    const executables = new Map<
      string,
      string | { executable: string; fixedArgs: readonly string[] }
    >([
      ['quarto', 'quarto'],
      ['latexmk', 'latexmk'],
      ['typst', { executable: fileURLToPath(typstCompilerEntry), fixedArgs: [] }],
      [
        'typst-version',
        { executable: fileURLToPath(typstCompilerEntry), fixedArgs: ['--version'] },
      ],
      ['rsvg-convert', { executable: 'rsvg-convert', fixedArgs: ['--version'] }],
    ]);
    let beforeLaunch: (() => Promise<void>) | undefined;
    if (workspace.ris) {
      const entry = fileURLToPath(risWriterEntry);
      executables.set('ris-writer', { executable: process.execPath, fixedArgs: [entry] });
      const paths = [process.execPath, entry, workspace.directory];
      const read = () => {
        try {
          return paths.map((path, index) => {
            const stat = statSync(path, { bigint: true });
            if (index === 2 ? !stat.isDirectory() : !stat.isFile())
              throw new Error('not a fixed resource');
            return fileFingerprint(stat);
          });
        } catch {
          throw new OperationError('unavailable', 'RIS writer 固定程序或资源不可用。');
        }
      };
      const initial = this.risWriterBasis.get(workspace) ?? read();
      this.risWriterBasis.set(workspace, initial);
      beforeLaunch = async () => {
        if (!isDeepStrictEqual(read(), initial))
          throw new OperationError('contentChanged', 'RIS writer 固定资源已变化。');
      };
    }
    const authorizationContext = workspace.authorizationContext;
    return {
      ...workspace,
      ownerModuleId: 'editor',
      executables,
      ...(beforeLaunch ? { beforeLaunch } : {}),
      ...(authorizationContext
        ? {
            authorizationContext: (caller: CallContext) => {
              const original = authorizationContext();
              if (
                caller.targetRead ||
                [
                  'role',
                  'projectId',
                  'sessionId',
                  'runId',
                  'instanceId',
                  'principal',
                  'workDomain',
                ].some(
                  (field) =>
                    !isDeepStrictEqual(Reflect.get(caller, field), Reflect.get(original, field)),
                )
              )
                throw new OperationError('permissionDenied', '书目命令不属于原执行。');
              return original;
            },
          }
        : {}),
    };
  }
  protected checkInstructionContext(_context: CallContext): void {
    throw new OperationError('unavailable', '当前组合没有指令接收者提供者。');
  }
  // Broker copies contexts but preserves signal identity; admission marks stay host-private.
  private readonly instructionAdmissions = new WeakMap<AbortSignal, CallContext>();
  private readonly instructionResourcePorts = new WeakMap<
    CallContext,
    {
      port: Pick<ExecutionResourcePort, 'describe'> &
        Partial<Pick<ExecutionResourcePort, 'read' | 'document'>>;
      check: (items: readonly ResourceEvidence[], libraryUsed?: boolean) => void;
      describeEvidence: (item: ResourceEvidence) => Promise<ResourceDescriptor>;
    }
  >();
  private isInstructionAdmission(context: CallContext): boolean {
    return !!context.signal && this.instructionAdmissions.has(context.signal);
  }
  private checkResourceContext(context: CallContext): void {
    const original = context.signal && this.instructionAdmissions.get(context.signal);
    if (original) {
      context.signal?.throwIfAborted();
      if (
        context.role !== original.role ||
        context.projectId !== original.projectId ||
        context.sessionId !== original.sessionId ||
        context.runId !== original.runId ||
        context.instanceId !== original.instanceId ||
        !isDeepStrictEqual(context.principal, original.principal) ||
        !isDeepStrictEqual(context.workDomain, original.workDomain)
      )
        throw new OperationError('instanceMismatch', '指令受理资源查询不属于原接收者。');
      this.checkInstructionContext(original);
    } else this.checkExecutionContext(context);
  }
  protected instructionResources(context: CallContext) {
    const previous = this.instructionResourcePorts.get(context);
    if (previous) return previous;
    const admission = context.role === 'host';
    const signal = admission
      ? AbortSignal.any(context.signal ? [context.signal] : [])
      : context.signal;
    const source = Object.freeze({
      ...context,
      principal: Object.freeze({ ...context.principal }),
      ...(signal ? { signal } : {}),
      ...(admission
        ? {
            workDomain: Object.freeze(
              context.projectId === 'application'
                ? {
                    kind: 'application' as const,
                    projectId: 'application' as const,
                    sessionId: context.sessionId as string,
                  }
                : {
                    kind: 'project' as const,
                    projectId: context.projectId as string,
                    sessionId: context.sessionId as string,
                  },
            ),
          }
        : {}),
    });
    if (admission && signal) this.instructionAdmissions.set(signal, source);
    const targets = this.projectTargetRead(source);
    const origin = source.projectId ? this.projects.get(source.projectId) : undefined;
    const reportEvidence = new Map<string, ResourceEvidence>();
    const scope = (locator: ResourceLocator): CallContext => {
      if (
        source.targetRead &&
        (locator.source !== 'project' || source.targetRead.targetProjectId !== locator.projectId)
      )
        throw new OperationError('permissionDenied', '不能扩大目标读取范围。');
      return locator.source === 'project' && locator.projectId !== source.projectId
        ? { ...source, targetRead: { targetProjectId: locator.projectId, access: 'read' } }
        : source;
    };
    const check = (items: readonly ResourceEvidence[], libraryUsed = false) => {
      if (!origin || this.projects.get(origin.project.id) !== origin)
        throw new OperationError('instanceMismatch', '来源项目实例已变化。');
      this.checkResourceContext(source);
      origin.check('send');
      if (libraryUsed) {
        this.library.check('read');
        this.library.check('send');
      }
      for (const item of [...items, ...reportEvidence.values()]) {
        const ref = item.ref;
        this.resourceAuthorization(scope(ref), ref, false, item.basis)();
        if (ref.source === 'project' && ref.projectId !== source.projectId)
          targets.check([ref.projectId]);
      }
    };
    const resources = {
      port: admission
        ? {
            describe: async (locator: ResourceLocator) => {
              const scoped = scope(locator);
              return this.resourceOperation(scoped, locator, false, () =>
                this.describeResource(locator, scoped, (evidence) => {
                  for (const item of evidence) reportEvidence.set(JSON.stringify(item.ref), item);
                }),
              );
            },
          }
        : this.executionResources(source),
      check,
      describeEvidence: async (item: ResourceEvidence) => {
        const scoped = scope(item.ref);
        return this.resourceOperation(scoped, item.ref, false, async () => {
          const current =
            item.ref.source === 'project'
              ? await this.reportEntryDescription(item.ref, scoped)
              : await resources.port.describe(item.ref);
          if (item.ref.source === 'project' && item.basis !== current.basis) {
            const ref = item.ref;
            const read = () =>
              this.projects.get(ref.projectId).evidenceContent(ref.fileId, item.basis);
            const previous =
              ref.projectId === source.projectId
                ? read()
                : this.projects.withTargetRead(
                    scoped,
                    ref.projectId,
                    () => targets.check([ref.projectId]),
                    read,
                  );
            if (!previous)
              throw new OperationError('unavailable', '摘录原版本不可核查，请重新附加。');
            const confirm = await this.reportHistoryAuthorization(
              ref.projectId,
              [
                {
                  fileId: ref.fileId,
                  path: previous.path,
                  before: previous.content,
                  beforeEvidence: item,
                  after: '',
                },
              ],
              scoped,
              (evidence) => {
                for (const item of evidence) reportEvidence.set(JSON.stringify(item.ref), item);
              },
            );
            confirm();
          } else if (item.ref.source === 'project') {
            const verified = await resources.port.describe(item.ref);
            if (verified.basis !== current.basis)
              throw new OperationError('contentChanged', '材料在指令核查期间已变化。');
            return verified;
          }
          return current;
        });
      },
    };
    this.instructionResourcePorts.set(context, resources);
    return resources;
  }
  executionResources(context: CallContext): ExecutionResourcePort {
    if (context.role !== 'execution' || context.principal.kind !== 'agent')
      throw new OperationError('permissionDenied', '资源执行端口需要活动执行身份。');
    this.checkExecutionContext(context);
    return executionResources(
      context,
      (source) => {
        const port = this.modulePort(source, 'harness');
        return {
          'resources.describe': (input) => port.call('resources.describe', input),
          'resources.read': (input) => port.call('resources.read', input),
          'resources.document': (input) => port.call('resources.document', input),
          'resources.save': (input) => port.call('resources.save', input),
          'resources.create': (input) => port.call('resources.create', input),
          'resources.creation': (input) => port.call('resources.creation', input),
        };
      },
      (source, resource) => this.savedResource(source, resource),
    );
  }
  protected async savedResource(
    _context: CallContext,
    resource: ResourceDescriptor,
  ): Promise<ResourceSaveResult> {
    const editId =
      resource.ref.source === 'project'
        ? this.projects
            .get(resource.ref.projectId)
            .editForEvidence(resource.ref.fileId, resource.basis)
        : undefined;
    return { resource, ...(editId ? { editId } : {}) };
  }
  protected async createdResource(
    _context: CallContext,
    resource: ResourceDescriptor,
    _scope: { sessionId?: string; runId?: string },
    _operationId: string,
  ): Promise<ResourceSaveResult> {
    return { resource };
  }
  private async resourceCreation(
    input: ResourceCreationInputs['resources.creation'],
    context: CallContext,
    receiptOnly = false,
  ): Promise<ResourceCreationOutputs['resources.creation']> {
    const project = this.projects.get(input.projectId);
    project.check('read');
    const owner = context.principal.kind === 'human' ? undefined : this.creationOwner(context);
    const row = receiptOnly
      ? project.creations.find(input.operationId, owner)
      : await project.creations.query(input.operationId, owner);
    if (!row) throw new OperationError('notFound', '创建收据不存在。');
    const creation = row.details.creation;
    if (
      receiptOnly &&
      (!creation || creation.sessionId !== context.sessionId || creation.runId !== context.runId)
    )
      throw new OperationError('permissionDenied', '创建回执不属于本次执行。');
    if (row.value.state !== 'complete' || !creation?.edit.fileId)
      return { operationId: input.operationId, state: 'unknown' };
    const { edit, resourceBasis } = creation;
    if (!resourceBasis) throw new OperationError('outcomeUnknown', '创建结果缺少资源读取版本。');
    const format = resourceFormatForName(edit.path);
    const resource: ResourceDescriptor = {
      ref: { source: 'project', projectId: input.projectId, fileId: creation.edit.fileId },
      name: edit.path.split('/').at(-1) ?? edit.path,
      path: edit.path,
      basis: resourceBasis,
      format,
      capabilities: {
        read: true,
        write:
          format === 'text' ||
          (format === 'html' && Buffer.byteLength(edit.after, 'utf8') <= 262144),
        readingRecords: false,
        render: supportsManuscriptRendering(edit.path),
      },
    };
    const result = receiptOnly
      ? undefined
      : await this.createdResource(context, resource, creation, `create-${input.operationId}`);
    return {
      ...result,
      resource: {
        ...resource,
        ref: { source: 'project', projectId: input.projectId, fileId: creation.edit.fileId },
      },
      operationId: input.operationId,
      state: 'complete',
      editId: edit.id,
    };
  }
  private creationOwner(context: CallContext): string {
    return `${context.principal.kind}:${context.principal.id}:${context.sessionId ?? ''}`;
  }
  private async resourceOperation<T>(
    context: CallContext,
    ref: ResourceRef | { source: 'project'; projectId: string },
    write: boolean,
    action: () => Promise<T>,
  ): Promise<T> {
    const confirmLibrary = () => {
      if (ref.source !== 'library') return;
      if (!ref.libraryId || this.library.status().id !== ref.libraryId)
        throw new OperationError('instanceMismatch', '材料引用缺少可核对的原库身份，请核查来源。');
      this.library.check('read');
    };
    confirmLibrary();
    if (context.role !== 'execution' && context.principal.kind !== 'agent') {
      const result = await action();
      confirmLibrary();
      return result;
    }
    const check = this.resourceAuthorization(context, ref, write);
    check();
    const result = await this.projects.withAccess(context, action, check);
    check();
    confirmLibrary();
    if (!this.isInstructionAdmission(context)) this.resourceUsed(context, ref);
    return result;
  }
  private noteWriteCheck(
    input: { libraryId: string; noteId: string },
    context: CallContext,
  ): () => void {
    if (context.role !== 'execution' && context.principal.kind !== 'agent') return () => {};
    return this.resourceAuthorization(
      context,
      { source: 'note', libraryId: input.libraryId, noteId: input.noteId },
      true,
    );
  }
  private readonly analysisAdmissions = new WeakMap<
    AbortSignal,
    { context: CallContext; check: () => void }
  >();
  /** Host-only seam for research's verified snapshot; never exposed as a business operation. */
  protected async acceptVerifiedAnalysis(
    input: AcceptAnalysis,
    original: CallContext,
    verify: () => void,
  ): Promise<AnalysisReceipt> {
    input = structuredClone(input);
    const context: CallContext = Object.freeze({
      ...original,
      principal: Object.freeze({ ...original.principal }),
      ...(original.workDomain ? { workDomain: Object.freeze({ ...original.workDomain }) } : {}),
    });
    if (context.principal.kind === 'system')
      throw new OperationError('permissionDenied', '接纳必须保留原操作者。');
    if (context.projectId && context.projectId !== input.provenance.projectId)
      throw new OperationError('instanceMismatch', '接纳出处与原调用上下文不同。');
    const authorize = this.analysisAuthorization(context, true);
    const check = () => {
      verify();
      authorize();
    };
    check();
    const signal = AbortSignal.any(context.signal ? [context.signal] : []);
    this.analysisAdmissions.set(signal, { context, check });
    try {
      return await this.modulePort(
        {
          moduleId: 'research',
          role: 'host',
          principal: { kind: 'system', id: this.hostInstanceId },
          signal,
        },
        'research',
      ).call('library.acceptAnalysis', input);
    } finally {
      this.analysisAdmissions.delete(signal);
    }
  }
  private analysisAuthorization(context: CallContext, write = false): () => void {
    const agent = context.principal.kind === 'agent' || context.role === 'execution';
    const authorize = agent
      ? this.resourceAuthorization(context, { source: 'library' }, write)
      : () => {};
    const origin = context.projectId ? this.projects.get(context.projectId) : undefined;
    return () => {
      context.signal?.throwIfAborted();
      authorize();
      if (origin && this.projects.get(origin.project.id) !== origin)
        throw new OperationError('instanceMismatch', '原项目实例已变化。');
      this.library.check('read');
      if (write) this.library.check('write');
    };
  }
  private async analysisRead<T>(context: CallContext, action: () => T | Promise<T>): Promise<T> {
    const check = this.analysisAuthorization(context);
    check();
    const result = await action();
    check();
    return result;
  }
  private resourceAuthorization(
    context: CallContext,
    ref: ResourceRef | { source: 'project'; projectId: string } | { source: 'library' },
    write: boolean,
    basis?: string,
  ): () => void {
    const targets = this.projectTargetRead(context);
    const origin = context.projectId ? this.projects.get(context.projectId) : undefined;
    const check = () => {
      this.checkResourceContext(context);
      if (write && this.isInstructionAdmission(context))
        throw new OperationError('permissionDenied', '指令受理检查不提供资源写入。');
      if (
        (context.role !== 'execution' && !this.isInstructionAdmission(context)) ||
        (!['harness', 'programs'].includes(context.moduleId) &&
          !(ref.source === 'note' && context.moduleId === 'editor') &&
          !(
            context.moduleId === 'editor' &&
            !write &&
            (ref.source === 'analysis' || ref.source === 'library')
          )) ||
        context.principal.kind !== 'agent' ||
        context.principal.id !== context.sessionId ||
        !context.projectId ||
        context.workDomain?.projectId !== context.projectId ||
        context.workDomain.sessionId !== context.sessionId ||
        context.workDomain.kind !==
          (context.projectId === 'application' ? 'application' : 'project')
      )
        throw new OperationError('permissionDenied', '资源调用缺少可信工作域。');
      if (!origin || this.projects.get(context.projectId) !== origin)
        throw new OperationError('instanceMismatch', '来源项目实例已变化。');
      if (origin.project.trust !== 'trusted')
        throw new OperationError('permissionDenied', '来源项目外发未授权。');
      if (ref.source === 'library' || ref.source === 'note' || ref.source === 'analysis') {
        if (context.targetRead)
          throw new OperationError('permissionDenied', '不能扩大目标读取范围。');
        this.library.check('read');
        this.library.check('send');
        if (ref.source === 'analysis') {
          const { source: _source, ...scope } = ref;
          this.library.checkAnalysis(scope, basis);
        }
      } else if (
        ref.source === 'render' &&
        (context.targetRead || ref.projectId !== context.projectId)
      ) {
        throw new OperationError('permissionDenied', '产物只允许所属项目读取。');
      } else if (context.targetRead) {
        if (write || context.targetRead.targetProjectId !== ref.projectId)
          throw new OperationError('permissionDenied', '目标资源只允许原范围读取。');
        targets.check([ref.projectId]);
      } else if (ref.projectId !== context.projectId || context.projectId === 'application') {
        throw new OperationError('permissionDenied', '资源不属于当前可读写项目。');
      }
    };
    return check;
  }
  protected resourceUsed(
    _context: CallContext,
    _ref: ResourceRef | { source: 'project'; projectId: string },
  ): void {}
  protected reportUsed(_context: CallContext, _evidence: readonly ResourceEvidence[]): void {}
  protected checkReportContext(
    _context: CallContext,
    _evidence: readonly ResourceEvidence[],
  ): void {}

  private targetReportPorts(
    reader: ProjectTargetReader,
    projectId: string,
    context: CallContext,
    authorize: () => void,
  ): ReportResourcePorts {
    const within = <T>(action: () => T): T =>
      this.projects.withTargetRead(context, projectId, authorize, action);
    const scope = (locator: ResourceLocator) => {
      authorize();
      if (locator.source !== 'project' || locator.projectId !== projectId)
        throw new OperationError('unavailable', '报告声明来源不在原目标读取范围。');
      return locator;
    };
    return {
      describe: (locator) =>
        within(async () => {
          const ref = scope(locator);
          let descriptor: ProjectTargetReadOutputs['project.readTarget'];
          if (ref.fileId) descriptor = await reader.read({ kind: 'describe', fileId: ref.fileId });
          else if (ref.path) descriptor = await reader.describePath(ref.path);
          else throw new OperationError('unavailable', '报告资源缺少既有身份或位置。');
          if (descriptor.kind !== 'describe')
            throw new OperationError('unavailable', '报告资源不可核查。');
          return {
            ref: { source: 'project' as const, projectId, fileId: descriptor.fileId },
            basis: descriptor.basis,
            path: descriptor.path,
            name: posix.basename(descriptor.path),
            format: resourceFormatForName(descriptor.path),
            capabilities: { read: true, write: false, readingRecords: false, render: false },
          };
        }),
      read: (input) =>
        within(async () => {
          const ref = scope(input.ref);
          if (!ref.fileId) throw new OperationError('unavailable', '报告资源缺少既有身份。');
          const result = await reader.read({
            kind: 'readBytes',
            fileId: ref.fileId,
            basis: input.basis,
            ...(input.offset !== undefined ? { offset: input.offset } : {}),
            ...(input.limit !== undefined ? { limit: input.limit } : {}),
          });
          if (result.kind !== 'readBytes')
            throw new OperationError('unavailable', '报告字节不可核查。');
          return {
            ref: input.ref,
            basis: result.basis,
            data: result.data,
            offset: result.offset,
            size: result.size,
            unit: 'byte' as const,
            truncated: false,
            ...(result.nextOffset !== undefined ? { nextOffset: result.nextOffset } : {}),
          };
        }),
      authorize: async (evidence) =>
        within(() => {
          authorize();
          this.checkReportContext(context, evidence);
          for (const item of evidence) scope(item.ref);
        }),
    };
  }

  private reportEntryDescription(ref: ResourceRef, context: CallContext) {
    if (ref.source !== 'project' || !context.targetRead)
      return this.resources.describe(ref, context);
    return this.targetReportPorts(
      new ProjectTargetReader(this.projects.get(context.targetRead.targetProjectId)),
      context.targetRead.targetProjectId,
      context,
      this.resourceAuthorization(context, ref, false),
    ).describe(ref);
  }

  private reportResourcePorts(context: CallContext): ReportResourcePorts {
    if (context.targetRead) {
      const projectId = context.targetRead.targetProjectId;
      return this.targetReportPorts(
        new ProjectTargetReader(this.projects.get(projectId)),
        projectId,
        context,
        this.resourceAuthorization(context, { source: 'project', projectId }, false),
      );
    }
    const scope = (locator: ResourceLocator): CallContext => {
      if (
        context.targetRead &&
        (locator.source !== 'project' || locator.projectId !== context.targetRead.targetProjectId)
      )
        throw new OperationError('permissionDenied', '不能扩大报告目标读取范围。');
      return locator.source === 'project' &&
        locator.projectId !== context.projectId &&
        (context.role === 'execution' || this.isInstructionAdmission(context))
        ? { ...context, targetRead: { targetProjectId: locator.projectId, access: 'read' } }
        : context;
    };
    return {
      describe: (locator) => {
        const scoped = scope(locator);
        return this.resourceOperation(scoped, locator, false, () =>
          this.resources.describe(locator, scoped, { requireReadable: true }),
        );
      },
      checkReadIdentity: (item) => {
        const scoped = scope(item.ref);
        return this.resourceOperation(scoped, item.ref, false, async () => {
          if (item.ref.source === 'analysis') {
            const { source: _source, role, ...scope } = item.ref;
            const { analysis } = await this.library.analysis(scope);
            if (analysis.contents.find((content) => content.role === role)?.basis !== item.basis)
              throw new OperationError('contentChanged', '分析角色的原版本依据已变化。');
            return;
          }
          if (item.ref.source === 'library') {
            const attachment = await this.library.attachment(item.ref.attachmentId);
            if (attachment.materialVersionId !== item.ref.materialVersionId)
              throw new OperationError('contentChanged', '原库材料版本已变化。');
            this.library.check('read');
            return;
          }
          const resource = await this.resources.describe(item.ref, scoped);
          if (!isDeepStrictEqual(resource.ref, item.ref))
            throw new OperationError('instanceMismatch', '报告材料身份已变化。');
          if (!resource.capabilities.read)
            throw new OperationError('unavailable', '报告材料读取资格无法核查。');
        });
      },
      read: (input) => {
        const scoped = scope(input.ref);
        return this.resourceOperation(scoped, input.ref, false, () =>
          this.resources.read(input, scoped),
        );
      },
      authorize: async (evidence, access) => {
        const confirm = this.reportAuthorization(context, evidence, access);
        confirm();
        this.checkReportContext(context, evidence);
        for (const item of evidence) {
          const scoped = scope(item.ref);
          await this.resourceOperation(scoped, item.ref, false, async () => {
            if (
              item.ref.source === 'library' ||
              item.ref.source === 'note' ||
              item.ref.source === 'analysis'
            ) {
              this.library.check('read');
              if (context.role === 'execution' || this.isInstructionAdmission(context))
                this.library.check('send');
            }
          });
        }
        confirm();
      },
    };
  }

  private reportResources(context: CallContext): ReportResources {
    return new ReportResources(this.reportResourcePorts(context));
  }

  private reportAuthorization(
    context: CallContext,
    evidence: readonly ResourceEvidence[],
    access: 'read' | 'send',
  ): () => void {
    const checks = evidence.map(({ ref, basis }) => {
      if (context.role === 'execution' || context.principal.kind === 'agent') {
        const scoped =
          ref.source === 'project' && ref.projectId !== context.projectId
            ? {
                ...context,
                targetRead: { targetProjectId: ref.projectId, access: 'read' as const },
              }
            : context;
        if (
          context.targetRead &&
          (ref.source !== 'project' || ref.projectId !== context.targetRead.targetProjectId)
        )
          throw new OperationError('permissionDenied', '不能扩大报告目标读取范围。');
        return this.resourceAuthorization(scoped, ref, false, basis);
      }
      if (ref.source === 'library' || ref.source === 'note' || ref.source === 'analysis')
        return () => {
          this.library.check('read');
          if (access === 'send') this.library.check('send');
          if (ref.source === 'analysis') {
            const { source: _source, ...scope } = ref;
            this.library.checkAnalysis(scope, basis);
          }
        };
      const project = this.projects.get(ref.projectId);
      return () => {
        if (this.projects.get(ref.projectId) !== project)
          throw new OperationError('instanceMismatch', '报告来源项目实例已变化。');
        project.check('read');
      };
    });
    return () => {
      this.checkReportContext(context, evidence);
      for (const check of checks) check();
    };
  }
  private async reportSnapshot(
    entry: ResourceEvidence,
    context: CallContext,
  ): Promise<BusinessOutputs['resources.report']> {
    this.checkReportContext(context, [entry]);
    const snapshot = await this.reportResources(context).snapshot(
      entry,
      context.role === 'execution' || this.isInstructionAdmission(context) ? 'send' : 'read',
    );
    if (context.role === 'execution' || this.isInstructionAdmission(context))
      this.reportUsed(context, this.reportEvidence(snapshot));
    return snapshot;
  }

  private reportEvidence(snapshot: BusinessOutputs['resources.report']): ResourceEvidence[] {
    return [snapshot.resource, ...snapshot.manifest.resources, ...snapshot.manifest.sources].map(
      ({ ref, basis }) => ({ ref, basis }),
    );
  }

  private async reportOriginal(
    entry: ResourceEvidence,
    context: CallContext,
  ): Promise<{ ports: ReportResourcePorts; original: ResourceDescriptor; content: string }> {
    if (entry.ref.source !== 'project')
      throw new OperationError('invalidRequest', '报告版本入口必须是项目文件。');
    this.checkFileHistoryContext(context);
    this.checkReportContext(context, [entry]);
    const ports = this.reportResourcePorts(context);
    const current = await ports.describe(entry.ref);
    let original: ResourceDescriptor;
    let content: string;
    if (current.basis === entry.basis) {
      const value = await ports.read({
        ...entry,
        encoding: 'base64',
        offset: 0,
        limit: reportLimits.entryBytes,
      });
      const bytes = Buffer.from(value.data, 'base64');
      if (value.size > reportLimits.entryBytes)
        throw new OperationError('tooLarge', '报告入口超过容量。');
      if (
        !isDeepStrictEqual(value.ref, entry.ref) ||
        value.basis !== entry.basis ||
        value.unit !== 'byte' ||
        value.offset !== 0 ||
        value.truncated ||
        value.nextOffset !== undefined ||
        bytes.length !== value.size
      )
        throw new OperationError('contentChanged', '报告原版字节未完整取得。');
      const after = await ports.describe(entry.ref);
      if (
        !isDeepStrictEqual(after.ref, current.ref) ||
        after.basis !== entry.basis ||
        after.path !== current.path
      )
        throw new OperationError('contentChanged', '报告入口位置或版本已变化。');
      original = current;
      try {
        content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        throw new OperationError('invalidRequest', '报告入口必须是UTF-8文本。');
      }
    } else {
      const version = this.projects
        .get(entry.ref.projectId)
        .versionForEvidence(entry.ref.fileId, entry.basis);
      if (
        !version ||
        !isDeepStrictEqual(version.evidence.ref, entry.ref) ||
        version.evidence.basis !== entry.basis
      )
        throw new OperationError('unavailable', '没有可核查的原报告版本。');
      original = {
        ...current,
        ...version.evidence,
        path: version.path,
        name: posix.basename(version.path),
        format: resourceFormatForName(version.path),
      };
      content = version.content;
    }
    return { ports, original, content };
  }

  private async reportVersion(
    entry: ResourceEvidence,
    context: CallContext,
  ): Promise<BusinessOutputs['resources.reportVersion']> {
    const { ports, original, content } = await this.reportOriginal(entry, context);
    const access =
      context.role === 'execution' || this.isInstructionAdmission(context) ? 'send' : 'read';
    const review = await new ReportResources(ports).reviewHistorical(original, content, access);
    this.reportAuthorization(context, review.evidence, access)();
    if (review.state === 'unavailable') return { state: 'unavailable', reason: review.reason };
    if (access === 'send') this.reportUsed(context, review.evidence);
    return { state: 'available', snapshot: review.snapshot };
  }

  private async reportHistoryAuthorization(
    projectId: string,
    edits: readonly Pick<
      FileEdit,
      'path' | 'fileId' | 'before' | 'after' | 'beforeEvidence' | 'afterEvidence'
    >[],
    context: CallContext,
    observed?: (evidence: readonly ResourceEvidence[]) => void,
  ): Promise<() => void> {
    const access =
      context.role === 'execution' || this.isInstructionAdmission(context) ? 'send' : 'read';
    const evidenceForResult: ResourceEvidence[] = [];
    const checks: (() => void)[] = [];
    for (const edit of edits) {
      if (resourceFormatForName(edit.path) !== 'html') continue;
      for (const [content, evidence] of [
        [edit.before, edit.beforeEvidence],
        [edit.after, edit.afterEvidence],
      ] as const) {
        if (!content.replace(/^\ufeff/, '').startsWith(reportHeaderStart)) continue;
        if (
          evidence?.ref.source !== 'project' ||
          evidence.ref.projectId !== projectId ||
          evidence.ref.fileId !== edit.fileId
        )
          throw new OperationError('unavailable', '旧报告缺少原版本依据。');
        const current = await this.reportEntryDescription(evidence.ref, context);
        const snapshot = await this.reportResources(context).historical(
          {
            ...current,
            ...evidence,
            path: edit.path,
            name: posix.basename(edit.path),
            format: 'html',
          },
          content,
          access,
        );
        const expanded = this.reportEvidence(snapshot);
        checks.push(this.reportAuthorization(context, expanded, access));
        evidenceForResult.push(...expanded);
      }
    }
    return () => {
      for (const check of checks) check();
      observed?.(evidenceForResult);
      if (access === 'send' && evidenceForResult.length)
        this.reportUsed(context, evidenceForResult);
    };
  }

  private async describeResource(
    locator: ResourceLocator,
    context: CallContext,
    observed?: (evidence: readonly ResourceEvidence[]) => void,
  ): Promise<ResourceDescriptor> {
    const resource = await this.resources.describe(locator, context);
    if (resource.ref.source !== 'project' || resource.format !== 'html') return resource;
    if (context.targetRead) return resource;
    if (await this.reportResources(context).isReport(resource)) {
      const snapshot = await this.reportSnapshot(resource, context);
      observed?.(this.reportEvidence(snapshot));
      return snapshot.resource;
    }
    return resource;
  }

  private async withReport<T>(
    locator: ResourceLocator,
    context: CallContext,
    action: () => Promise<T>,
  ) {
    const resource = await this.describeResource(locator, context);
    const result = await action();
    if (resource.ref.source === 'project' && resource.format === 'html') {
      const current = await this.describeResource(resource.ref, context);
      if (current.basis !== resource.basis)
        throw new OperationError('contentChanged', '报告读取期间已变化。');
    }
    return result;
  }
  protected modulePort(
    context: CallContext,
    moduleId: string,
  ): {
    call: <A extends CallArguments<ApplicationInputs>>(
      ...args: A
    ) => Promise<ApplicationOutputs[A[0]]>;
  } {
    const consumes =
      architecture.modules.find((module) => module.name === moduleId)?.consumes ?? [];
    const methods = (Object.keys(applicationSchemas) as (keyof typeof applicationSchemas)[]).filter(
      (method) => consumes.includes(method),
    );
    return this.broker.consumer({ ...context, moduleId }, methods);
  }
  libraryTools(context: CallContext): LibraryToolPort {
    const port = this.modulePort(context, 'harness');
    return { call: port.call };
  }
  zoteroTools(context: CallContext): ZoteroPort {
    const port = this.modulePort(context, 'harness');
    return { call: port.call };
  }
  private readonly targetInstances = new WeakMap<
    AbortSignal,
    Map<string, ReturnType<Projects['get']>>
  >();
  projectTargetRead(
    context: CallContext,
  ): ProjectTargetReadPort & { check: (targetIds: Iterable<string>) => void } {
    const source = Object.freeze({
      ...context,
      principal: Object.freeze({ ...context.principal }),
      ...(context.workDomain ? { workDomain: Object.freeze({ ...context.workDomain }) } : {}),
      ...(context.targetRead ? { targetRead: Object.freeze({ ...context.targetRead }) } : {}),
    });
    const origin = source.projectId ? this.projects.get(source.projectId) : undefined;
    const targets =
      (source.signal ? this.targetInstances.get(source.signal) : undefined) ??
      new Map<string, ReturnType<Projects['get']>>();
    if (source.signal) this.targetInstances.set(source.signal, targets);
    return {
      check: (targetIds) => {
        this.checkResourceContext(source);
        if (origin?.project.trust !== 'trusted' || this.projects.get(origin.project.id) !== origin)
          throw new OperationError('permissionDenied', '来源项目信任或身份已变化。');
        for (const id of targetIds) {
          const target = this.projects.get(id);
          if (
            id === 'application' ||
            target.project.trust !== 'trusted' ||
            (targets.has(id) && targets.get(id) !== target)
          )
            throw new OperationError('permissionDenied', '目标项目信任或身份已变化。');
          targets.set(id, target);
        }
      },
      'project.readTarget': async (input) => {
        this.checkResourceContext(source);
        if (source.targetRead && source.targetRead.targetProjectId !== input.targetProjectId)
          throw new OperationError('permissionDenied', '不能扩大目标只读访问范围。');
        const target = this.projects.get(input.targetProjectId);
        if (targets.has(input.targetProjectId) && targets.get(input.targetProjectId) !== target)
          throw new OperationError('instanceMismatch', '目标项目实例已变化。');
        const scoped: CallContext = {
          ...source,
          targetRead: { targetProjectId: input.targetProjectId, access: 'read' },
        };
        const result = await this.modulePort(scoped, 'harness').call('project.readTarget', input);
        if (targets.has(input.targetProjectId) && targets.get(input.targetProjectId) !== target)
          throw new OperationError('instanceMismatch', '目标项目实例已变化。');
        targets.set(input.targetProjectId, target);
        return result;
      },
    };
  }
  harnessProject(context: CallContext): HarnessProjectPort {
    const port = this.modulePort(context, 'harness');
    return {
      'files.changes': (input) => port.call('files.changes', input),
      'files.edit': (input) => port.call('files.edit', input),
      'project.check': (input) => port.call('project.check', input),
      'project.path': (input) => port.call('project.path', input),
      'project.material': (input) => port.call('project.material', input),
      'files.read': (input) => port.call('files.read', input),
      'files.resolve': (input) => port.call('files.resolve', input),
      'files.readBytes': (input) => port.call('files.readBytes', input),
      'files.operation': (input) => port.call('files.operation', input),
      'files.mkdir': (input) => port.call('files.mkdir', input),
      'files.rename': (input) => port.call('files.rename', input),
      'files.trash': (input) => port.call('files.trash', input),
      'files.restore': (input) => port.call('files.restore', input),
      'files.trashList': (input) => port.call('files.trashList', input),
      'projects.list': (input) => port.call('projects.list', input),
      'project.artifacts': (input) => port.call('project.artifacts', input),
      'project.linkArtifact': (input) => port.call('project.linkArtifact', input),
    };
  }

  researchFiles(context: CallContext): ResearchProjectPort {
    const port = this.modulePort(context, 'research');
    return {
      'project.check': (input) => port.call('project.check', input),
      'project.path': (input) => port.call('project.path', input),
      'project.material': (input) => port.call('project.material', input),
      'files.read': (input) => port.call('files.read', input),
      'files.resolve': (input) => port.call('files.resolve', input),
    };
  }
  private checkProjectScope(projectId: string, context: CallContext): void {
    if (context.role === 'execution' && context.projectId !== projectId)
      throw new OperationError('permissionDenied', '项目不属于当前执行范围。');
    if (context.role === 'execution') this.projects.get(projectId).check('send');
  }
  projectFiles(context: CallContext): ProjectFilePort {
    const methods = [
      'files.list',
      'files.read',
      'project.material',
      'project.check',
      'project.path',
      'project.saveFile',
    ] as const;
    const consumes =
      architecture.modules.find((module) => module.name === 'harness')?.consumes ?? [];
    const port = this.broker.consumer(
      {
        ...context,
        moduleId: 'harness',
        role: 'execution',
        principal: { kind: 'agent', id: context.sessionId ?? context.principal.id },
      },
      methods.filter((method) => consumes.includes(method)),
    );
    return {
      'files.list': (input) => port.call('files.list', input),
      'files.read': (input) => port.call('files.read', input),
      'project.material': (input) => port.call('project.material', input),
      'project.check': (input) => port.call('project.check', input),
      'project.path': (input) => port.call('project.path', input),
      'project.saveFile': (input) => port.call('project.saveFile', input),
    };
  }
  projectTasks(context: CallContext): TaskPort {
    const port = this.modulePort(context, 'harness');
    return {
      list: (input) => port.call('tasks.list', input),
      read: (input) => port.call('tasks.read', input),
      create: (input) => port.call('tasks.create', input),
      save: (input) => port.call('tasks.save', input),
    };
  }
  private taskOwner(projectId: string, context: CallContext): ProjectTasks {
    if (context.targetRead)
      throw new OperationError('permissionDenied', '目标项目任务请经只读文件入口核查。');
    return new ProjectTasks(this.projects.get(projectId));
  }
  protected taskResearchPort(): TaskResearchPort | undefined {
    return this.taskResearch;
  }
  private taskGraphs(context: CallContext): TaskGraphs {
    const port = this.modulePort(context, 'projects');
    return new TaskGraphs(
      {
        read: (input) => port.call('tasks.read', input),
        save: (input) => port.call('tasks.save', input),
      },
      {
        describe: (locator) => port.call('resources.describe', { locator }),
        create: (input) => port.call('resources.create', input),
      },
      this.taskResearchPort() ?? {
        graphs: async () => ({ graphs: [], unavailableReason: '科研图启动提供者尚未接入。' }),
        start: async () => {
          throw new OperationError('unavailable', '科研图启动提供者尚未接入。');
        },
      },
      {
        read: async (input) => {
          const check = async () => {
            context.signal?.throwIfAborted();
            const status = await port.call('library.status', {});
            context.signal?.throwIfAborted();
            if (status.id !== input.libraryId)
              throw new OperationError('instanceMismatch', '文献库身份已变化。');
            if (!status.read || !status.send)
              throw new OperationError(
                'permissionDenied',
                '题录来源需要文献库读取与模型外发授权。',
              );
          };
          await check();
          const source = await port.call('library.get', { sourceId: input.sourceId });
          await check();
          return source;
        },
      },
    );
  }
  subscribe(listener: (change: WorkbenchChange) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  protected changed(
    projectId?: string,
    sessionId?: string,
    sessionsChanged = false,
    libraryChanged = false,
    filePaths?: string[],
  ): void {
    const change: WorkbenchChange = { revision: ++this.revision, resync: true };
    if (projectId) change.projectId = projectId;
    if (sessionId) change.sessionId = sessionId;
    if (sessionsChanged) change.sessionsChanged = true;
    if (libraryChanged) change.libraryChanged = true;
    if (filePaths) change.filePaths = filePaths.slice(0, 100);
    for (const listener of this.listeners) listener(change);
  }

  private programChanged(projectId: string, runId: string) {
    const change: WorkbenchChange = {
      revision: ++this.revision,
      projectId,
      resync: false,
      programsChanged: true,
      programRunIds: [runId],
    };
    for (const listener of this.listeners) listener(change);
  }
  private async programAccess(projectId: string, context: CallContext, write = false) {
    if (projectId === 'application' || context.targetRead)
      throw new OperationError('permissionDenied', '当前范围不允许程序访问。');
    context.signal?.throwIfAborted();
    if (context.principal.kind === 'agent') {
      if (
        context.workDomain?.kind !== 'project' ||
        context.projectId !== projectId ||
        context.workDomain.projectId !== projectId ||
        context.principal.id !== context.sessionId
      )
        throw new OperationError('permissionDenied', '程序不属于当前项目工作域。');
      this.checkExecutionContext(context);
    }
    await this.projects.withAccess(context, () =>
      this.projects.get(projectId).check(write ? 'write' : 'read'),
    );
  }

  private readonly foundationHandlers: Pick<
    Handlers<BusinessInputs, BusinessOutputs>,
    Exclude<FoundationMethod, keyof ProgramsInputs>
  > = {
    'tasks.graphs': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.projectId },
        false,
        () => this.taskGraphs(context).list(input, context),
      ),
    'tasks.runGraph': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.task.projectId },
        true,
        () => this.taskGraphs(context).run(input, context),
      ),
    'tasks.list': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.projectId },
        false,
        () => this.taskOwner(input.projectId, context).list(input),
      ),
    'tasks.read': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.task.projectId },
        false,
        () => this.taskOwner(input.task.projectId, context).read(input.task),
      ),
    'tasks.create': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.projectId },
        true,
        async () => {
          try {
            await this.taskOwner(input.projectId, context).create(input, {
              operationId: input.operationId,
              owner: this.creationOwner(context),
              origin: await this.fileOrigin(input.projectId, context),
              ...(context.sessionId ? { sessionId: context.sessionId } : {}),
              ...(context.runId ? { runId: context.runId } : {}),
            });
          } catch (error) {
            if (!(error instanceof OperationError) || error.code !== 'outcomeUnknown') throw error;
            if (
              !this.projects
                .get(input.projectId)
                .creations.find(input.operationId, this.creationOwner(context))
            )
              return {
                operationId: input.operationId,
                state: 'failed' as const,
                error: failure(error),
              };
            return { operationId: input.operationId, state: 'unknown' as const };
          }
          this.changed(input.projectId);
          return this.resourceCreation(input, context);
        },
      ),
    'tasks.save': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.task.projectId },
        true,
        async () => {
          const result = await this.taskOwner(input.task.projectId, context).save(
            input,
            await this.fileOrigin(input.task.projectId, context),
          );
          this.changed(input.task.projectId);
          return result;
        },
      ),
    'resources.create': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.projectId },
        true,
        async () => {
          const store = this.projects.get(input.projectId);
          try {
            await store.save(input.path, input.content, undefined, undefined, undefined, {
              operationId: input.operationId,
              owner: this.creationOwner(context),
              origin: await this.fileOrigin(input.projectId, context),
              ...(context.sessionId ? { sessionId: context.sessionId } : {}),
              ...(context.runId ? { runId: context.runId } : {}),
            });
          } catch (error) {
            if (!(error instanceof OperationError) || error.code !== 'outcomeUnknown') throw error;
            return { operationId: input.operationId, state: 'unknown' as const };
          }
          this.changed(input.projectId);
          return this.resourceCreation(input, context);
        },
      ),
    'resources.creation': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.projectId },
        false,
        () => this.resourceCreation(input, context),
      ),
    'resources.cancel': (input, context) => this.resources.cancel(input.requestId, context),
    'resources.describe': (input, context) =>
      this.resourceOperation<BusinessOutputs['resources.describe']>(
        context,
        input.locator,
        false,
        () => this.describeResource(input.locator, context),
      ),
    'resources.read': (input, context) =>
      this.resourceOperation(context, input.ref, false, () =>
        this.withReport(input.ref, context, () => this.resources.read(input, context)),
      ),
    'resources.document': (input, context) =>
      this.resourceOperation(context, input.ref, false, () =>
        this.withReport(input.ref, context, () => this.resources.document(input, context)),
      ),
    'resources.report': (input, context) =>
      this.resourceOperation(context, input.ref, false, () => this.reportSnapshot(input, context)),
    'resources.reportVersion': (input, context) =>
      this.resourceOperation(context, input.ref, false, () => this.reportVersion(input, context)),
    'resources.reportOpen': (input, context) => this.reportViews.open(input, context),
    'resources.reportGet': (input, context) => this.reportViews.get(input, context),
    'resources.reportExchange': (input, context) => this.reportViews.exchange(input, context),
    'resources.reportRead': (input, context) => this.reportViews.read(input, context),
    'resources.reportStop': (input, context) => this.reportViews.stopView(input, context),
    'resources.save': async (input, context) => {
      const result = await this.resourceOperation<BusinessOutputs['resources.save']>(
        context,
        input.ref,
        true,
        () => this.resources.save(input, context),
      );
      if (input.ref.source === 'project') this.changed(input.ref.projectId);
      return result;
    },
    'library.attachment': (input) => this.library.attachment(input.attachmentId),
    'files.readBytes': (input, context) => {
      this.checkProjectScope(input.projectId, context);
      const { projectId, fileId, ...range } = input;
      const read = () => this.projects.get(projectId).files.readBytes(fileId, range);
      return context.moduleId === 'editor'
        ? read()
        : this.withReport({ source: 'project', projectId, fileId }, context, read);
    },
    'editor.tools': (_input, context) => this.editor.tools(context),
    'editor.acquireTypstPackage': (input, context) =>
      this.editor.acquireTypstPackage(input, context),
    'editor.convert': (input, context) => this.editor.convert(input, context),
    'editor.bibliographyConvert': (input, context) =>
      this.editor.bibliographyConvert(input, context),
    'editor.references': (input, context) => this.editor.references(input, context),
    'editor.render': (input, context) => this.editor.render(input, context),
    'editor.job': (input, context) => this.editor.job(input, context),
    'editor.cancel': (input, context) => this.editor.cancel(input, context),
    'editor.output': (input, context) => this.editor.output(input, context),
    'editor.export': (input, context) => this.editor.export(input, context),
    'files.transfer': (input) => this.transfers.start(input),
    'files.transferStatus': (input) =>
      this.transfers.status(input.projectId, input.operationId, input.offset, input.limit),
    'files.transferDecide': (input) => this.transfers.decide(input),
    'files.transferCancel': (input) => this.transfers.cancel(input.projectId, input.operationId),
    'files.importBegin': (input) => this.transfers.importBegin(input),
    'files.importChunk': (input) => this.transfers.importChunk(input),
    'files.importFinish': (input) =>
      this.transfers.importFinish(input.projectId, input.operationId),
    'files.watch': (input) => this.fileWatches.watch(input.projectId, input.paths),
    'files.unwatch': async (input) => this.fileWatches.unwatch(input.projectId, input.watchId),
    'library.documentInfo': (input, context) =>
      this.library.document(
        'library.documentInfo',
        input,
        context.signal,
        context.role !== 'execution',
      ),
    'library.readDocumentSection': (input, context) =>
      this.library.document(
        'library.readDocumentSection',
        input,
        context.signal,
        context.role !== 'execution',
      ),
    'library.searchDocument': (input, context) =>
      this.library.document(
        'library.searchDocument',
        input,
        context.signal,
        context.role !== 'execution',
      ),
    'library.readDocumentResource': (input, context) =>
      this.library.document(
        'library.readDocumentResource',
        input,
        context.signal,
        context.role !== 'execution',
      ),
    'library.pdfInfo': async (input, context) => {
      return this.library.pdfInfo(input, context.signal, context.role !== 'execution');
    },
    'library.readPdfPage': async (input, context) => {
      return this.library.readPdfPage(input, context.signal, context.role !== 'execution');
    },
    'library.readingRecords': async (input) => {
      return this.library.readingRecords(input);
    },
    'library.notes': async (input) => this.library.notes(input),
    'library.analyses': (input, context) =>
      this.analysisRead(context, () => this.library.analyses(input)),
    'library.analysis': (input, context) =>
      this.analysisRead(context, () => this.library.analysis(input)),
    'library.readAnalysis': (input, context) =>
      this.analysisRead(context, () => this.library.readAnalysis(input)),
    'library.analysisReceipt': (input, context) =>
      this.analysisRead(context, () => this.library.analysisReceipt(input)),
    'library.note': async (input) => this.library.note(input),
    'library.createNote': async (input, context) =>
      this.library.createNote(
        input,
        context.principal,
        context.signal,
        this.noteWriteCheck(input, context),
      ),
    'library.saveNote': async (input, context) =>
      this.library.saveNote(
        input,
        context.principal,
        context.signal,
        this.noteWriteCheck(input, context),
      ),
    'library.readingRecord': async (input) => {
      return this.library.readingRecord(input.recordId);
    },
    'library.readingHistory': async (input) => {
      return this.library.readingHistory(input);
    },
    'library.saveReadingRecord': async (input, context) => {
      return this.library.saveReadingRecord(
        input,
        context.role === 'execution' && context.sessionId
          ? { kind: 'agent', sessionId: context.sessionId }
          : { kind: 'user' },
        context.signal,
      );
    },
    'library.removeReadingRecord': async (input, context) => {
      return this.library.removeReadingRecord(
        input,
        context.role === 'execution' && context.sessionId
          ? { kind: 'agent', sessionId: context.sessionId }
          : { kind: 'user' },
      );
    },
    'library.importFiles': async (input) => {
      return this.library.importFiles(input);
    },
    'library.importProjectFiles': async (input, context) => {
      this.checkProjectScope(input.projectId, context);
      return this.library.importProjectFiles(
        input,
        context.role === 'execution' || context.principal.kind === 'agent',
      );
    },
    'library.attachments': async (input) => {
      return this.library.attachments(input);
    },
    'library.readAttachment': async (input) => {
      return this.library.readAttachment(input);
    },
    'library.relocateAttachment': async (input) => {
      return this.library.relocateAttachment(input);
    },
    'library.status': async () => {
      return this.library.status();
    },
    'zotero.fillKeys': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      return (await this.zotero.execute(
        'zotero.fillKeys',
        input,
        context,
      )) as BusinessOutputs['zotero.fillKeys'];
    },
    'zotero.export': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      return (await this.zotero.execute(
        'zotero.export',
        input,
        context,
      )) as BusinessOutputs['zotero.export'];
    },
    'zotero.result': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      return this.zotero.result(input, context);
    },
    'zotero.inspect': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      return this.zotero.inspect(input, context);
    },
    'zotero.replaceTitle': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      return this.zotero.replaceTitle(input, context);
    },
    'library.createSourceInstance': async (input) => this.library.createSourceInstance(input),
    'library.record': async (input) => this.library.record(input),
    'library.recordHistory': async (input) => this.library.recordHistory(input),
    'library.commitRecords': async (input) => this.library.commitRecords(input),
    'library.commitResult': async (input) => this.library.commitResult(input),
    'library.organize': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      context.signal?.throwIfAborted();
      return this.library.organize(input);
    },
    'library.organizationResult': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      context.signal?.throwIfAborted();
      return this.library.organizationResult(input);
    },
    'library.editAttachment': (input, context) => {
      const check = this.analysisAuthorization(context, true);
      check();
      return this.library.editAttachment(input);
    },
    'library.attachmentEditResult': (input, context) =>
      this.analysisRead(context, () => this.library.attachmentEditResult(input)),
    'library.organizationEdit': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      context.signal?.throwIfAborted();
      return this.library.organizationEdit(input);
    },
    'library.revertOrganization': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      context.signal?.throwIfAborted();
      return this.library.revertOrganization(input);
    },
    'library.changeTrash': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      context.signal?.throwIfAborted();
      return this.library.changeTrash(input, context.principal, context.signal);
    },
    'library.trash': async (input) => this.library.trash(input),
    'library.trashHistory': async (input) => this.library.trashHistory(input),
    'library.trashResult': async (input) => this.library.trashResult(input),
    'library.grant': async (input) => {
      return this.library.grant(input);
    },
    'library.list': async (input) => {
      return this.library.list(input);
    },
    'library.search': async (input) => this.library.search(input),
    'library.searchFulltext': async (input, context) =>
      this.library.searchFulltext(
        input,
        () => this.checkBibliographyContext(context),
        context.signal,
      ),
    'library.fulltextStatus': async (input) => this.library.fulltextStatus(input),
    'library.fulltextJob': async (input) => this.library.fulltextJob(input),
    'library.prepareFulltext': async (input, context) =>
      this.library.prepareFulltext(input, context.principal, () =>
        this.checkBibliographyContext(context),
      ),
    'library.cancelFulltext': async (input, context) => {
      this.checkBibliographyContext(context);
      return this.library.cancelFulltext(input);
    },
    'library.savedSearches': async (input) => this.library.savedSearches(input),
    'library.savedSearch': async (input) => this.library.savedSearch(input),
    'library.searchResult': async (input) => this.library.searchResult(input),
    'library.saveSearch': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      context.signal?.throwIfAborted();
      return this.library.saveSearch(input, context.principal);
    },
    'library.deleteSavedSearch': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      context.signal?.throwIfAborted();
      return this.library.deleteSavedSearch(input, context.principal);
    },
    'library.get': async (input) => {
      return this.library.get(input.sourceId);
    },
    'library.ingest': async (input, context) => {
      if (context.principal.kind === 'agent') this.checkExecutionContext(context);
      const port = this.modulePort(context, 'library');
      return this.library.ingestFormatted(
        input,
        {
          'editor.bibliographyConvert': (request) =>
            port.call('editor.bibliographyConvert', request),
          'editor.references': (request) => port.call('editor.references', request),
        },
        this.libraryBatchAuthorization(context),
      );
    },
    'library.format': async (input, context) => {
      this.checkBibliographyContext(context);
      const port = this.modulePort(context, 'library');
      const result = await this.library.format(input, {
        'editor.bibliographyConvert': (request) => port.call('editor.bibliographyConvert', request),
        'editor.references': (request) => port.call('editor.references', request),
      });
      this.checkBibliographyContext(context);
      return result;
    },
    'library.batch': async (input) => {
      return this.library.batch(input);
    },
    'library.batches': async (input) => {
      return this.library.batches(input);
    },
    'library.resume': async (input, context) => {
      return this.library.resume(input.batchId, this.libraryBatchAuthorization(context));
    },
    'library.update': async (input) => {
      return this.library.update(input);
    },
    'library.collections': (input, context) =>
      this.analysisRead(context, () => this.library.collections(input)),
    'library.collection': (input, context) =>
      this.analysisRead(context, () => this.library.collection(input)),
    'library.editCollection': (input, context) => {
      this.analysisAuthorization(context, true)();
      return this.library.editCollection(input, context.principal);
    },
    'library.collectionEditResult': (input, context) =>
      this.analysisRead(context, () => this.library.collectionEditResult(input)),
    'library.saveCollection': async (input, context) => {
      this.analysisAuthorization(context, true)();
      return this.library.saveCollection(input);
    },
    'library.history': async (input) => {
      return this.library.history(input);
    },
    'library.backup': async () => {
      return this.library.backup();
    },
    'library.backups': async () => {
      return this.library.backups();
    },
    'library.restore': async (input) => {
      const p = input;
      return this.library.restore(p.backupId, p.destination);
    },
    'project.open': async (input) => {
      const store = await this.projects.open(input.path);
      if (input.trust) store.grant({ trust: input.trust, autoBackup: store.project.autoBackup });
      await this.projectOpened();
      this.changed();
      return store.project;
    },
    'project.create': async (input) => {
      const p = input;
      const store = await this.projects.create(p.path);
      if (p.trust) store.grant({ trust: p.trust, autoBackup: store.project.autoBackup });
      await this.projectOpened();
      this.changed();
      return store.project;
    },
    'project.forget': async (input) => {
      this.programs.assertIdle(input.projectId);
      await this.projects.forget(input.projectId);
      this.changed();
      return { ok: true };
    },
    'project.browseDirectories': async (input) => {
      return this.directories.browse(input);
    },
    'files.mkdir': async (input) => {
      const p = input;
      const { projectId, operationId, ...values } = p;
      try {
        return await this.projects.get(projectId).files.mutate('mkdir', operationId, values);
      } finally {
        this.changed(projectId);
      }
    },
    'files.rename': async (input) => {
      const p = input;
      const { projectId, operationId, ...values } = p;
      try {
        return await this.projects.get(projectId).files.mutate('rename', operationId, values);
      } finally {
        this.changed(projectId);
      }
    },
    'files.trash': async (input) => {
      const p = input;
      const { projectId, operationId, ...values } = p;
      try {
        return await this.projects.get(projectId).files.mutate('trash', operationId, values);
      } finally {
        this.changed(projectId);
      }
    },
    'files.restore': async (input) => {
      const p = input;
      const { projectId, operationId, ...values } = p;
      try {
        return await this.projects.get(projectId).files.mutate('restore', operationId, values);
      } finally {
        this.changed(projectId);
      }
    },
    'files.resolve': async (input, context) => {
      const p = input;
      this.checkProjectScope(p.projectId, context);
      return this.projects.get(p.projectId).files.resolve(p.fileIds);
    },
    'files.trashList': async (input) => {
      const p = input;
      return this.projects.get(p.projectId).files.trashList(p.offset, p.limit);
    },
    'files.operation': async (input) => {
      const p = input;
      const value = await this.projects.get(p.projectId).files.operation(p.operationId);
      this.changed(p.projectId);
      return value;
    },
    'files.resource': async (input) => {
      const p = input;
      return this.projects.get(p.projectId).files.resource(p.path);
    },
    'project.grant': async (input) => {
      const p = input;
      const project = this.projects.get(p.projectId);
      const result = project.grant({
        trust: p.trust,
        autoBackup: p.autoBackup,
      });
      this.changed(p.projectId);
      return result;
    },
    'files.list': async (input, context) => {
      const p = input;
      this.checkProjectScope(p.projectId, context);
      return this.projects.get(p.projectId).list(p.path, p.offset, p.limit, p.version, p.anchor);
    },
    'files.read': async (input, context) => {
      const p = input;
      this.checkProjectScope(p.projectId, context);
      const read = () => this.projects.get(p.projectId).read(p.path, p.offset);
      return context.moduleId === 'editor' || !/\.html?$/i.test(p.path)
        ? read()
        : this.withReport(
            { source: 'project', projectId: p.projectId, path: p.path },
            context,
            read,
          );
    },
    'files.save': async (input, context) => {
      const p = input;
      this.checkProjectScope(p.projectId, context);
      let checkReceipt: ((edit: FileEdit) => void) | undefined;
      if (p.basis !== undefined && resourceFormatForName(p.path) === 'html') {
        const original = await this.projects.get(p.projectId).read(p.path);
        if (!original.fileId) throw new OperationError('unavailable', '原文件身份不可核查。');
        const resource = await this.resources.describe(
          { source: 'project', projectId: p.projectId, path: p.path },
          context,
        );
        const beforeEvidence = { ref: resource.ref, basis: resource.basis };
        const confirm = await this.reportHistoryAuthorization(
          p.projectId,
          [
            {
              path: p.path,
              fileId: original.fileId,
              before: original.content,
              beforeEvidence,
              after: '',
            },
          ],
          context,
        );
        checkReceipt = (edit) => {
          if (
            edit.before !== original.content ||
            !isDeepStrictEqual(edit.beforeEvidence, beforeEvidence)
          )
            throw new OperationError('contentChanged', '保存前原报告版本已变化。');
          confirm();
        };
      }
      const edit = await this.projects.get(p.projectId).save(
        p.path,
        p.content,
        p.basis,
        undefined,
        undefined,
        undefined,
        undefined,
        {
          origin: await this.fileOrigin(p.projectId, context),
        },
        undefined,
        checkReceipt,
      );
      this.changed(p.projectId);
      try {
        checkReceipt?.(edit);
      } catch {
        throw new OperationError(
          'outcomeUnknown',
          '文件已保存，但原报告正文无权交付；请核查修改记录。',
        );
      }
      return edit;
    },
    'files.history': async (input, context) => {
      const p = input;
      const edits = this.projects.get(p.projectId).history(p.path);
      const confirm = await this.reportHistoryAuthorization(p.projectId, edits, context);
      confirm();
      return edits;
    },
    'files.changes': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.projectId },
        false,
        () => {
          this.checkFileHistoryContext(context);
          return this.projects.get(input.projectId).changes(input);
        },
      ),
    'files.edit': (input, context) =>
      this.resourceOperation(
        context,
        { source: 'project', projectId: input.projectId },
        false,
        async () => {
          this.checkFileHistoryContext(context);
          const edit = this.projects.get(input.projectId).edit(input.fileId, input.editId);
          const confirm = await this.reportHistoryAuthorization(input.projectId, [edit], context);
          confirm();
          return edit;
        },
      ),
    'files.undo': async (input, context) => {
      const p = input;
      this.checkProjectScope(p.projectId, context);
      let confirm = () => {};
      const result = await this.projects
        .get(p.projectId)
        .undo(p.editId, await this.fileOrigin(p.projectId, context), async (edits) => {
          confirm = await this.reportHistoryAuthorization(p.projectId, edits, context);
          return confirm;
        });
      this.changed(p.projectId);
      try {
        confirm();
      } catch {
        throw new OperationError(
          'outcomeUnknown',
          '文件已撤销，但原报告正文无权交付；请核查修改记录。',
        );
      }
      return result;
    },
    'project.backup': async (input) => {
      return this.projects.get(input.projectId).backup();
    },
    'project.backups': async (input) => {
      return this.projects.get(input.projectId).backups();
    },
  };
  async call<A extends CallArguments<BusinessInputs>>(...args: A): Promise<BusinessOutputs[A[0]]> {
    return this.product.call<A>(...args);
  }
  connectProduct() {
    const source = this.workbenchContexts.connect();
    this.reportViews.connect(source.connectionId);
    let connected = true;
    const port = this.broker.consumer(
      {
        moduleId: 'product',
        principal: { kind: 'human', id: 'local' },
        role: 'product',
        workbenchSource: source,
      },
      Object.keys(businessSchemas) as BusinessMethod[],
    );
    return {
      call: async <A extends CallArguments<BusinessInputs>>(
        ...args: A
      ): Promise<BusinessOutputs[A[0]]> => {
        if (!connected) throw new OperationError('unavailable', '工作台连接已关闭。');
        return port.call<A>(...args);
      },
      close: () => {
        connected = false;
        this.workbenchContexts.disconnect(source);
        this.reportViews.disconnect(source.connectionId);
      },
    };
  }
  available(): BusinessMethod[] {
    return this.broker.available(Object.keys(businessSchemas) as BusinessMethod[]);
  }
  async close(): Promise<void> {
    const errors: unknown[] = [];
    for (const close of [
      () => this.reportViews.close(),
      () => this.zotero.close(),
      () => this.commandRunner.close(),
      () => this.programs.close(),
      () => this.resourceReading.close(),
      () => this.editor.close(),
      () => this.fileWatches.close(),
      () => this.transfers.close(),
      () => this.library.close(),
      () => this.projects.close(),
    ]) {
      try {
        await close();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, '内核部分执行的停止结果仍未确认。');
  }
}
