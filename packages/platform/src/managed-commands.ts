import type { ErrorInfo } from '@scholoom/protocol/core';
import { type CallContext, compileContract, OperationError } from '@scholoom/protocol/core';
import {
  type PlatformCommandInput,
  type PlatformCommandResult,
  type PlatformProgramInputs,
  platformCommandOperations,
  platformProgramOperations,
} from '@scholoom/protocol/platform';
import type { ProcessAdmission } from './admission.js';
import { type CommandEvent, runCommand } from './command.js';
import { failure } from './errors.js';
import { ManagedNode } from './processes.js';

export type CommandWorkspace = {
  ownerModuleId: string;
  directory: string;
  projectId?: string;
  workDomain?: CallContext['workDomain'];
  executables: ReadonlyMap<
    string,
    string | { readonly executable: string; readonly fixedArgs: readonly string[] }
  >;
  env?: Readonly<Record<string, string>>;
  beforeLaunch?: () => Promise<void>;
  authorizationContext?: (caller: CallContext) => CallContext;
  launchInput?: (commandInstanceId: string) => Promise<string>;
};
const contract = compileContract(platformCommandOperations['platform.command']);

/** Workspace resolution and authorization remain host-owned, including after capacity waits. */
export class ManagedCommands {
  private readonly active = new Map<
    string,
    { workspaceId: string; context: CallContext; controller: AbortController; done: Promise<void> }
  >();
  constructor(
    private readonly processes: ProcessAdmission,
    private readonly resolve: (workspaceId: string) => CommandWorkspace,
    private readonly authorize: (workspace: CommandWorkspace, context: CallContext) => void,
  ) {}

  private prepare(
    input: Pick<PlatformCommandInput, 'workspaceId' | 'executableId' | 'args'>,
    context: CallContext,
  ) {
    const { workspaceId, executableId } = input;
    const args = [...input.args];
    const identity = (value: CallContext) => [
      value.moduleId,
      value.role,
      value.principal.kind,
      value.principal.id,
      value.projectId,
      value.sessionId,
      value.runId,
      value.instanceId,
      value.workDomain?.kind,
      value.workDomain?.projectId,
      value.workDomain?.sessionId,
    ];
    const check = () => {
      context.signal?.throwIfAborted();
      const workspace = this.resolve(workspaceId);
      const authority = workspace.authorizationContext?.(context) ?? context;
      authority.signal?.throwIfAborted();
      const description = workspace.executables.get(executableId);
      if (workspace.ownerModuleId !== context.moduleId || !description)
        throw new OperationError('permissionDenied', '命令不属于当前消费模块或程序未登记。');
      const fixed = typeof description !== 'string';
      if (fixed && args.length)
        throw new OperationError('permissionDenied', '固定程序不接受调用方参数。');
      const agent =
        authority.principal.kind === 'agent' ||
        authority.role === 'execution' ||
        authority.role === 'compute' ||
        authority.workDomain !== undefined;
      const projectDomain =
        authority.workDomain?.kind === 'project' &&
        authority.workDomain.projectId === workspace.projectId &&
        authority.projectId === workspace.projectId;
      const applicationDomain =
        authority.workDomain?.kind === 'application' &&
        authority.projectId === 'application' &&
        authority.workDomain.projectId === 'application' &&
        workspace.projectId === undefined &&
        workspace.workDomain?.kind === 'application' &&
        workspace.workDomain.projectId === 'application' &&
        workspace.workDomain.sessionId === authority.sessionId;
      if (
        authority.targetRead ||
        (agent &&
          (authority.principal.kind !== 'agent' ||
            authority.principal.id !== authority.sessionId ||
            !(projectDomain || applicationDomain) ||
            authority.workDomain?.sessionId !== authority.sessionId ||
            !authority.runId ||
            !authority.instanceId))
      )
        throw new OperationError('permissionDenied', '当前工作域不允许启动此命令。');
      this.authorize(workspace, authority);
      return {
        directory: workspace.directory,
        projectId: workspace.projectId,
        executable: fixed ? description.executable : description,
        args: fixed ? [...description.fixedArgs] : args,
        binding: [
          fixed,
          ...identity(context),
          ...identity(authority),
          workspace.workDomain?.kind,
          workspace.workDomain?.projectId,
          workspace.workDomain?.sessionId,
        ],
        env: workspace.env,
        beforeLaunch: workspace.beforeLaunch,
        launchInput: workspace.launchInput,
      };
    };
    const initial = check();
    ManagedNode.requireAvailable();
    const confirm = () => {
      const current = check();
      if (
        current.directory !== initial.directory ||
        current.projectId !== initial.projectId ||
        current.executable !== initial.executable ||
        current.args.length !== initial.args.length ||
        current.args.some((arg, index) => arg !== initial.args[index]) ||
        current.binding.some((value, index) => value !== initial.binding[index]) ||
        current.launchInput !== initial.launchInput
      )
        throw new OperationError('permissionDenied', '命令工作空间已变化。');
      return current;
    };
    return {
      confirm,
      authorize: async () => {
        const current = confirm();
        await current.beforeLaunch?.();
        confirm();
      },
    };
  }

  async start(
    input: PlatformProgramInputs['platform.programStart'],
    context: CallContext,
    observe: (
      event: CommandEvent | { kind: 'intent' } | { kind: 'unknown'; error: ErrorInfo },
      commandInstanceId: string,
    ) => Promise<void>,
    onFailure?: (error: unknown, commandInstanceId: string) => void,
  ): Promise<{ commandInstanceId: string }> {
    if (!compileContract(platformProgramOperations['platform.programStart']).params(input))
      throw new OperationError('invalidRequest', '程序输入不符合契约。');
    input = { ...input, args: [...input.args] };
    const controller = new AbortController();
    const signal = context.signal
      ? AbortSignal.any([context.signal, controller.signal])
      : controller.signal;
    const caller = { ...context, signal };
    const { confirm, authorize } = this.prepare(input, caller);
    const commandInstanceId = crypto.randomUUID();
    const reservation = this.processes.reserve(
      context.principal.kind !== 'agent',
      commandInstanceId,
    );
    let attempted = false;
    let observationRejected = false;
    const notify = async (event: Parameters<typeof observe>[0]) => {
      try {
        await observe(event, commandInstanceId);
      } catch (error) {
        // Keep this command's lease before release can pass it to a queued command.
        if (attempted && !observationRejected) reservation.retainUntil(new Promise<void>(() => {}));
        observationRejected = true;
        throw error;
      }
    };
    const done = Promise.resolve().then(async () => {
      const abort = () => {
        if (!attempted) reservation.release();
      };
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      try {
        await notify({ kind: 'intent' });
        await reservation.ready;
        const current = confirm();
        attempted = true;
        await runCommand(
          {
            executable: current.executable,
            args: current.args,
            cwd: current.directory,
            timeoutMs: input.timeoutMs,
            program: true,
          },
          {
            signal,
            reservation,
            authorize,
            instanceId: commandInstanceId,
            ...(current.env ? { env: current.env } : {}),
            observe: notify,
            ...(current.launchInput
              ? { launchInput: current.launchInput.bind(undefined, commandInstanceId) }
              : {}),
          },
        );
      } catch (error) {
        if (!attempted) await notify({ kind: 'stopped' });
        await notify({ kind: 'unknown', error: failure(error) });
      } finally {
        signal.removeEventListener('abort', abort);
        reservation.release();
        this.active.delete(commandInstanceId);
      }
    });
    void done.catch((error) => onFailure?.(error, commandInstanceId));
    this.active.set(commandInstanceId, {
      workspaceId: input.workspaceId,
      context,
      controller,
      done,
    });
    return { commandInstanceId };
  }

  cancel(
    input: PlatformProgramInputs['platform.programCancel'],
    context: CallContext,
  ): { ok: true } {
    const active = this.active.get(input.commandInstanceId);
    if (!active) return { ok: true };
    if (active.workspaceId !== input.workspaceId || active.context.moduleId !== context.moduleId)
      throw new OperationError('permissionDenied', '不能停止其他程序。');
    active.controller.abort(new OperationError('shuttingDown', '程序已请求取消。'));
    return { ok: true };
  }

  async close(): Promise<void> {
    const active = [...this.active.values()];
    for (const item of active)
      item.controller.abort(new OperationError('shuttingDown', '宿主正在停止。'));
    await Promise.all(active.map((item) => item.done));
  }

  async execute(input: PlatformCommandInput, context: CallContext): Promise<PlatformCommandResult> {
    if (!contract.params(input)) throw new OperationError('invalidRequest', '命令输入不符合契约。');
    input = { ...input, args: [...input.args] };
    const { confirm, authorize } = this.prepare(input, context);
    const reservation = this.processes.reserve(true);
    const abort = () => reservation.release();
    context.signal?.addEventListener('abort', abort, { once: true });
    if (context.signal?.aborted) abort();
    try {
      await reservation.ready;
      const current = confirm();
      return await runCommand(
        {
          executable: current.executable,
          args: current.args,
          cwd: current.directory,
          timeoutMs: input.timeoutMs,
          ...(input.input !== undefined ? { input: input.input } : {}),
        },
        { signal: context.signal, reservation, authorize },
      );
    } finally {
      context.signal?.removeEventListener('abort', abort);
      reservation.release();
    }
  }
}
