import { accessSync, constants, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { Broker, type Handlers } from '@scholoom/broker';
import {
  type CommandWorkspace,
  fileFingerprint,
  ManagedCommands,
  ManagedNode,
  ProcessAdmission,
} from '@scholoom/platform/node';
import { type CallArguments, type CallContext, OperationError } from '@scholoom/protocol/core';
import {
  type EditorInputs,
  type EditorOutputs,
  type EditorPlatformInputs,
  editorOperations,
  type RenderJob,
} from '@scholoom/protocol/editor';
import type { PlatformCommandInput, PlatformCommandResult } from '@scholoom/protocol/platform';
import type { ResourceInputs, ResourceLocator } from '@scholoom/protocol/resources';
import { decodeRisWriterResult } from './bibliography-data.js';
import { type EditorPorts, EditorRuntime } from './runtime.js';

export const risWriterEntry = new URL('./ris-writer-entry.js', import.meta.url);
const typstCompiler = new URL(
  `./native/scholoom-typst${process.platform === 'win32' ? '.exe' : ''}`,
  import.meta.url,
);
export const typstCompilerEntry = new URL(
  typstCompiler.href.replace('/app.asar/', '/app.asar.unpacked/'),
);

export type EditorDocuments = Pick<
  EditorPorts,
  'check' | 'read' | 'material' | 'locate' | 'importBegin' | 'importChunk' | 'importFinish'
>;
type EditorTools = Readonly<Partial<Record<'quarto' | 'latexmk' | 'rsvg-convert', string>>>;

function requireRenderAvailable(engine: RenderJob['pdfEngine']) {
  ManagedNode.requireAvailable();
  if (engine === 'typst') {
    try {
      accessSync(typstCompilerEntry, constants.X_OK);
    } catch {
      throw new OperationError('unavailable', '受管 Typst 编译器未安装或无法执行。');
    }
  }
}

export function runEditorRisWriter(
  input: EditorPlatformInputs['platform.editorRisWriter'],
  execute: (input: PlatformCommandInput) => Promise<PlatformCommandResult>,
) {
  if (Buffer.byteLength(input.json) > 262144)
    throw new OperationError('tooLarge', 'RIS 输入超过256KiB。');
  return execute({
    workspaceId: input.workspaceId,
    executableId: 'ris-writer',
    args: [],
    input: input.json,
    timeoutMs: 30000,
  }).then(decodeRisWriterResult);
}

export function assembleEditor(
  directory: string,
  ports: (
    context: CallContext,
    signal?: AbortSignal,
  ) => Omit<EditorPorts, 'requireRenderAvailable'>,
  tools?: EditorTools,
) {
  const runtime = new EditorRuntime(directory, (context, signal) => ({
    ...ports(context, signal),
    requireRenderAvailable,
  }));
  const risWriterBasis = new WeakMap<object, string[]>();
  const compiler = fileURLToPath(typstCompilerEntry);
  const executables: CommandWorkspace['executables'] = new Map<
    string,
    string | { executable: string; fixedArgs: readonly string[] }
  >([
    ['quarto', tools?.quarto ?? 'quarto'],
    ['latexmk', tools?.latexmk ?? 'latexmk'],
    ['typst', { executable: compiler, fixedArgs: [] }],
    ['typst-version', { executable: compiler, fixedArgs: ['--version'] }],
    [
      'rsvg-convert',
      { executable: tools?.['rsvg-convert'] ?? 'rsvg-convert', fixedArgs: ['--version'] },
    ],
  ]);
  return {
    runtime,
    commandWorkspace(id: string): CommandWorkspace {
      const workspace = runtime.commandWorkspace(id);
      let beforeLaunch: (() => Promise<void>) | undefined;
      let registered = executables;
      if (workspace.ris) {
        const entry = fileURLToPath(risWriterEntry);
        registered = new Map([
          ...executables,
          ['ris-writer', { executable: process.execPath, fixedArgs: [entry] }],
        ]);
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
        const initial = risWriterBasis.get(workspace) ?? read();
        risWriterBasis.set(workspace, initial);
        beforeLaunch = async () => {
          if (!isDeepStrictEqual(read(), initial))
            throw new OperationError('contentChanged', 'RIS writer 固定资源已变化。');
        };
      }
      const authorize = workspace.authorizationContext;
      return {
        ...workspace,
        ownerModuleId: 'editor',
        executables: registered,
        ...(beforeLaunch ? { beforeLaunch } : {}),
        ...(authorize
          ? {
              authorizationContext(caller: CallContext) {
                const original = authorize();
                if (
                  caller.targetRead ||
                  (
                    [
                      'role',
                      'projectId',
                      'sessionId',
                      'runId',
                      'instanceId',
                      'principal',
                      'workDomain',
                    ] as const
                  ).some((field) => !isDeepStrictEqual(caller[field], original[field]))
                )
                  throw new OperationError('permissionDenied', '书目命令不属于原执行。');
                return original;
              },
            }
          : {}),
      };
    },
  };
}

export function editorHandlers(runtime: EditorRuntime): Handlers<EditorInputs, EditorOutputs> {
  return {
    'editor.tools': (_input, context) => runtime.tools(context),
    'editor.acquireTypstPackage': (input, context) => runtime.acquireTypstPackage(input, context),
    'editor.convert': (input, context) => runtime.convert(input, context),
    'editor.bibliographyConvert': (input, context) => runtime.bibliographyConvert(input, context),
    'editor.references': (input, context) => runtime.references(input, context),
    'editor.render': (input, context) => runtime.render(input, context),
    'editor.job': (input, context) => runtime.job(input, context),
    'editor.cancel': (input, context) => runtime.cancel(input, context),
    'editor.output': (input, context) => runtime.output(input, context),
    'editor.export': (input, context) => runtime.export(input, context),
  };
}

/** The trusted host supplies a document authority scoped to the bound user. */
export function createEditorService(options: {
  directory: string;
  principalId: string;
  documents: EditorDocuments;
  processes?: ProcessAdmission;
  tools?: EditorTools;
}): {
  call<A extends CallArguments<EditorInputs>>(...args: A): Promise<EditorOutputs[A[0]]>;
  describeOutput: (
    locator: Extract<ResourceLocator, { source: 'render' }>,
  ) => ReturnType<EditorRuntime['resource']>;
  readOutput: (
    input: ResourceInputs['resources.read'],
  ) => ReturnType<EditorRuntime['readResource']>;
  close(): Promise<void>;
} {
  const documents = options.documents;
  const lifetime = new AbortController();
  const processes = options.processes ?? new ProcessAdmission();
  const context: CallContext = {
    moduleId: 'editor',
    role: 'host',
    principal: { kind: 'human', id: options.principalId },
    signal: lifetime.signal,
  };
  const editor = assembleEditor(
    options.directory,
    (_context, signal) => {
      const execute = (input: PlatformCommandInput) =>
        commands.execute(input, { ...context, ...(signal ? { signal } : {}) });
      return {
        check: documents.check.bind(documents),
        read: documents.read.bind(documents),
        material: documents.material.bind(documents),
        locate: documents.locate.bind(documents),
        importBegin: documents.importBegin.bind(documents),
        importChunk: documents.importChunk.bind(documents),
        importFinish: documents.importFinish.bind(documents),
        command: ({ tool, ...input }) => execute({ ...input, executableId: tool }),
        risWriter: (input) => runEditorRisWriter(input, execute),
      };
    },
    options.tools,
  );
  const recovery = editor.runtime.recoverCommandOwners((id) => processes.retainUnknown(id));
  void recovery.catch(() => {});
  const commands = new ManagedCommands(
    processes,
    (id) => {
      const workspace = editor.commandWorkspace(id);
      return {
        ...workspace,
        async beforeLaunch() {
          if (workspace.projectId) await documents.check(workspace.projectId, 'read');
          await workspace.beforeLaunch?.();
        },
      };
    },
    () => {},
  );
  const broker = new Broker<typeof editorOperations, EditorInputs, EditorOutputs>(editorOperations);
  broker.register<keyof EditorInputs>('editor', editorHandlers(editor.runtime));
  const consumer = broker.consumer<keyof EditorInputs>(
    context,
    Object.keys(editorOperations) as (keyof EditorInputs)[],
  );
  let closing: Promise<void> | undefined;
  return {
    call: consumer.call,
    async describeOutput(locator: Extract<ResourceLocator, { source: 'render' }>) {
      lifetime.signal.throwIfAborted();
      return editor.runtime.resource(locator, context);
    },
    async readOutput(input: ResourceInputs['resources.read']) {
      lifetime.signal.throwIfAborted();
      return editor.runtime.readResource(input, context);
    },
    close() {
      lifetime.abort(new OperationError('shuttingDown', '编辑器正在关闭。'));
      closing ??= editor.runtime.close().then(() => recovery);
      return closing;
    },
  };
}
