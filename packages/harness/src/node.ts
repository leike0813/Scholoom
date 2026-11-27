import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { ModelRequestAdmission, privateDirectory } from '@scholoom/platform/node';
import { OperationError } from '@scholoom/protocol/core';
import type { ModelSelection } from '@scholoom/protocol/models';
import { openWriterLock } from './checkpoint-files.js';
import { type DirectoryAuthorization, openDirectoryFiles } from './directory-files.js';
import { genericFailure } from './model-adapter.js';
import { ProjectBackend } from './project-backend.js';
import { HarnessRecords } from './records.js';
import { Harness, type HarnessOptions, type HarnessTool } from './runtime.js';

export { createModelBudget, ModelRequestAdmission } from '@scholoom/platform/node';
export type {
  NodeSessionInputs,
  NodeSessionOutputs,
  SessionUpdate,
} from '@scholoom/protocol/harness';
export type { ModelSelection } from '@scholoom/protocol/models';
export { type Consumption, InstructionSaver } from './checkpoint.js';
export {
  claimCheckpoints,
  openCheckpoint,
  prepareScratch,
  sessionScratch,
} from './checkpoint-files.js';
export { callExecutionControl } from './control.js';
export type { DirectoryAccess, DirectoryAuthorization } from './directory-files.js';
export { startExecutionWorker } from './execution-driver.js';
export {
  type AgentConsumer,
  type AgentNodeOptions,
  type AgentState,
  ExecutionGraphs,
  type GraphDriver,
  type GraphFactory,
} from './graph-registry.js';
export type { ContextBridge } from './instruction-context.js';
export { ProjectBackend } from './project-backend.js';
export { HarnessRecords } from './records.js';
export { RemoteAgent } from './remote-agent.js';
export {
  Harness,
  type HarnessModel,
  type HarnessOptions,
  type HarnessProject,
  type HarnessStorage,
  type HarnessTool,
  type HarnessToolScope,
} from './runtime.js';

/** Uses the same model request admission as the product provider. */
export function createHostModel(options: {
  selection: ModelSelection;
  admission?: ModelRequestAdmission;
  failure?: (error: unknown) => string;
}): HarnessOptions['model'] {
  const selection = structuredClone(options.selection);
  const admission = options.admission ?? new ModelRequestAdmission();
  return {
    select: async () => ({
      model: selection.model,
      ...(selection.effort ? { effort: selection.effort } : {}),
    }),
    ready: () => {},
    failure: options.failure ?? genericFailure,
    execution: async (authorize, signal, _config, confirm, budget) =>
      admission.execution(selection, authorize, signal, confirm, budget),
  };
}

export type StandaloneHarnessOptions = Pick<
  HarnessOptions,
  'model' | 'workerEntry' | 'authorize' | 'processes' | 'systemPrompt'
> & {
  projectId: string;
  stateDirectory: string;
  tools?: (
    context: Parameters<NonNullable<HarnessOptions['authorize']>>[0],
  ) => readonly HarnessTool[];
  directory?: {
    root: string;
    authorize: DirectoryAuthorization;
    /** Model-visible operations, selected by the host independently of per-call authorization. */
    access: readonly ('read' | 'search' | 'create' | 'overwrite')[];
  };
};

export function createHarness(options: HarnessOptions): Harness;
export function createHarness(options: StandaloneHarnessOptions): Promise<Harness>;
export function createHarness(options: HarnessOptions | StandaloneHarnessOptions) {
  return 'projects' in options ? new Harness(options) : openStandaloneHarness(options);
}

async function stateLocation(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    const parent = dirname(path);
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === path) throw error;
    return join(await stateLocation(parent), basename(path));
  }
}

async function openStandaloneHarness(options: StandaloneHarnessOptions) {
  const { projectId, directory, stateDirectory, tools, authorize, ...execution } = options;
  if (!projectId || projectId.length > 1024)
    throw new OperationError('invalidRequest', '工作域身份无效。');
  if (!stateDirectory) throw new OperationError('invalidRequest', '私有状态目录不能为空。');
  const directoryRoot = directory ? await realpath(directory.root) : undefined;
  const directoryIdentity = directoryRoot
    ? await lstat(directoryRoot, { bigint: true })
    : undefined;
  if (directoryIdentity && !directoryIdentity.isDirectory())
    throw new OperationError('invalidRequest', '工具目录必须是目录。');
  const checkDirectories = (state: string) => {
    if (!directoryRoot) return;
    const inside = (root: string, path: string) => {
      const local = relative(root, path);
      return !isAbsolute(local) && local !== '..' && !local.startsWith(`..${sep}`);
    };
    if (inside(directoryRoot, state) || inside(state, directoryRoot))
      throw new OperationError('invalidRequest', '私有状态目录必须位于工具目录外。');
  };
  checkDirectories(resolve(stateDirectory));
  if (directoryRoot) checkDirectories(await stateLocation(resolve(stateDirectory)));
  await privateDirectory(stateDirectory);
  const internal = await realpath(stateDirectory);
  checkDirectories(internal);
  const fileTools: string[] = [];
  if (directory) {
    if (directory.access.includes('read')) fileTools.push('ls', 'read_file');
    if (directory.access.includes('search')) fileTools.push('ls', 'glob', 'grep');
    if (directory.access.includes('create')) fileTools.push('write_file');
    if (directory.access.includes('overwrite')) fileTools.push('edit_file');
  }
  const lock = await openWriterLock(join(internal, 'host.lock.sqlite')).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'SQLITE_BUSY')
      throw new OperationError('unavailable', '状态目录已由另一会话宿主持有。');
    throw error;
  });
  let harness: Harness | undefined;
  let records: HarnessRecords | undefined;
  try {
    records = await HarnessRecords.standalone(internal, projectId);
    const project = { id: projectId, internal, records };
    harness = new Harness({
      ...execution,
      projects: {
        get: (id) => {
          if (id !== projectId) throw new OperationError('notFound', '工作域不存在。');
          return project;
        },
        all: () => [project],
        touch: () => {},
      },
      releaseStorage: () => lock.close(),
      fileTools: [...new Set(fileTools)],
      tools: ({ context }) =>
        (tools?.(context) ?? []).map((tool) => {
          if (
            [
              'ls',
              'glob',
              'grep',
              'read_file',
              'write_file',
              'edit_file',
              'delete',
              'task',
              'execute',
              'write_todos',
            ].includes(tool.name)
          )
            throw new OperationError('invalidRequest', '宿主工具不能占用 SDK 内置名称。');
          return {
            ...tool,
            func: async (input) => {
              await authorize?.(context);
              context.signal.throwIfAborted();
              return tool.func(input);
            },
          };
        }),
      authorize: async (context) => {
        await authorize?.(context);
        await directory?.authorize('send', context);
      },
      ...(directory
        ? {
            directoryBackend: async (context, onError) => {
              const verifyDirectory = async () => {
                const current = await lstat(directoryRoot!, { bigint: true });
                if (
                  current.dev !== directoryIdentity?.dev ||
                  current.ino !== directoryIdentity.ino ||
                  (await realpath(directoryRoot!)) !== directoryRoot
                )
                  throw new OperationError('contentChanged', '工具目录身份已变化。');
              };
              await verifyDirectory();
              const port = await openDirectoryFiles({
                root: directoryRoot!,
                context,
                projectId,
                authorize: async (access, caller) => {
                  await directory.authorize(access, caller);
                  await verifyDirectory();
                },
              });
              return new ProjectBackend(
                port,
                projectId,
                context.signal!,
                () => {},
                () => {},
                onError,
              );
            },
          }
        : {}),
    });
    await harness.initialize();
    return harness;
  } catch (error) {
    if (harness) await harness.close();
    else lock.close();
    if (records?.db.$client.open) records.close();
    throw error;
  }
}

export type { RunInstance } from './schema.js';
export * as harnessSchema from './schema.js';
