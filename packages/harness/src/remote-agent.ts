import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { posix } from 'node:path';
import type { BaseMessage } from '@langchain/core/messages';
import { ToolMessage } from '@langchain/core/messages';
import { Command, isCommand } from '@langchain/langgraph';
import { RpcPeer } from '@scholoom/broker/rpc';
import {
  ManagedNode,
  type ProcessAdmission,
  type ProcessReservation,
} from '@scholoom/platform/node';
import { compileContract, limits, OperationError } from '@scholoom/protocol/core';
import {
  type ExecutionControlInputs,
  type ExecutionControlOutputs,
  type ExecutionControlProviders,
  type FrameworkToolResult,
  type GraphProgress,
  type InstructionContext,
  isExecutionControlCall,
  isExecutionControlMethod,
  isExecutionControlResult,
} from '@scholoom/protocol/execution';
import type { ModelExecution } from '@scholoom/protocol/models';
import { modelAdmissionOperations } from '@scholoom/protocol/models';
import type { ExecutionResourcePort } from '@scholoom/protocol/resources';
import type { BackendProtocolV2, createDeepAgent } from 'deepagents';
import { z } from 'zod';
import type { Consumption } from './checkpoint.js';
import { callExecutionControl } from './control.js';
import { executionScratchPath, fileProviders } from './files.js';
import { decodeFrameworkMessage, encodeFrameworkMessage } from './framework-messages.js';

type AgentOptions = NonNullable<Parameters<typeof createDeepAgent>[0]>;
const executionDiagnostics = channel('scholoom.harness.execution');
type DiagnosticScope = { projectId: string; sessionId: string; runId: string };

/** Host call sites only; requested identity is not proof of a started worker. */
export function publishExecutionStage(
  scope: DiagnosticScope,
  phase: string,
  requestedInstanceId?: string,
  error?: unknown,
): void {
  if (executionDiagnostics.hasSubscribers)
    executionDiagnostics.publish({
      ...scope,
      phase,
      ...(requestedInstanceId ? { requestedInstanceId } : {}),
      ...(error instanceof OperationError ? { errorCode: error.code } : {}),
    });
}

type RemoteOptions = {
  literatureRuntime?: (
    input: ExecutionControlInputs['execution.literatureRuntime'],
    signal: AbortSignal,
  ) => ReturnType<ExecutionControlProviders['execution.literatureRuntime']>;
  diagnosticScope?: DiagnosticScope;
  model?: ModelExecution;
  acquireModel?: (
    materials: ExecutionControlInputs['model.acquire']['materials'],
    signal: AbortSignal,
    deadlineMs: number,
  ) => Promise<string>;
  backend: BackendProtocolV2;
  fileTools?: readonly string[];
  fileBackend?: BackendProtocolV2;
  middleware?: AgentOptions['middleware'];
  systemPrompt?: string;
  tools?: AgentOptions['tools'];
  checkpointPath?: string;
  confirm?: (value: Consumption) => Promise<void>;
  signal: AbortSignal;
  instanceId: string;
  onStart?: (owned: ManagedNode) => void | Promise<void>;
  onStop?: () => void | Promise<void>;
  onStopping?: () => void | Promise<void>;
  authorize?: () => void;
  processes?: ProcessAdmission;
  reservation?: ProcessReservation;
  workerEntry?: URL;
  registered?: Extract<ExecutionControlInputs['execution.initialize'], { graph: unknown }>;
  resources?: () => ExecutionResourcePort;
  verifyRoleSave?: ExecutionControlProviders['resources.verifySave'];
  onGraph?: (progress: GraphProgress) => void | Promise<void>;
};
type Event = Omit<
  Extract<ExecutionControlOutputs['execution.next'], { done: false }>['event'],
  'data'
> & { data: { chunk?: BaseMessage; output?: BaseMessage } };

function encode(value: unknown): FrameworkToolResult {
  const result =
    value instanceof ToolMessage
      ? { kind: 'message', value: encodeFrameworkMessage(value) }
      : isCommand(value)
        ? { kind: 'command', update: value.update }
        : value;
  if (!isExecutionControlResult('execution.tool', result))
    throw new OperationError('outcomeUnknown', '工具执行后结果不符合契约。');
  return result;
}

/** Host supplies capabilities; the graph, checkpoint and SDK execute only in the owned child. */
export class RemoteAgent {
  constructor(private readonly options: RemoteOptions) {}
  async *streamEvents(
    input: { messages: BaseMessage[] } | null,
    config: { configurable?: { thread_id: string }; [key: string]: unknown },
  ): AsyncGenerator<Event> {
    const reservation = this.options.reservation ?? this.options.processes?.reserve();
    try {
      await reservation?.ready;
      yield* this.executeEvents(input, config, reservation);
    } finally {
      reservation?.release();
    }
  }
  private async *executeEvents(
    input: { messages: BaseMessage[] } | null,
    config: { configurable?: { thread_id: string }; [key: string]: unknown },
    reservation?: ProcessReservation,
  ): AsyncGenerator<Event> {
    const options = this.options;
    const startup = (phase: string, error?: unknown) => {
      if (options.diagnosticScope)
        publishExecutionStage(options.diagnosticScope, phase, options.instanceId, error);
    };
    startup('remote.prepare.request');
    const observe = (
      phase: string,
      error?: unknown,
      details?:
        | { controllerCode: number | null; controllerSignal: NodeJS.Signals | null }
        | { processId: number },
    ) => {
      if (executionDiagnostics.hasSubscribers)
        executionDiagnostics.publish({
          instanceId: options.instanceId,
          phase,
          ...(error instanceof OperationError ? { errorCode: error.code } : {}),
          ...details,
        });
    };
    options.signal.throwIfAborted();
    const leases = new Set<string>();
    let valid = true;
    let healthTimer: ReturnType<typeof setTimeout> | undefined;
    let modelOutputObserved = false;
    let peer: RpcPeer;
    const contexts = new Map<
      string,
      {
        run: ReturnType<typeof AsyncLocalStorage.snapshot>;
        tool: string;
      }
    >();
    const resourcesInFlight = new Set<Promise<unknown>>();
    const literatureInFlight = new Set<Promise<unknown>>();
    const literatureController = new AbortController();
    const middleware = (options.middleware ?? []) as readonly {
      name: string;
      beforeModel?: (...args: never[]) => unknown;
      wrapToolCall?: (...args: never[]) => unknown;
      wrapModelCall?: (...args: never[]) => unknown;
    }[];
    const nativeTools = new Map(
      (options.tools ?? []).map((value) => {
        const tool = value as {
          name: string;
          description: string;
          schema: object;
          func?: (input: unknown) => unknown;
          invoke?: (input: unknown) => unknown;
        };
        return [tool.name, tool] as const;
      }),
    );
    if (nativeTools.size !== (options.tools?.length ?? 0))
      throw new OperationError('invalidRequest', '工具身份重复。');
    const fileMethods = {
      'execution.files.ls': 'ls',
      'execution.files.read': 'read_file',
      'execution.files.readRaw': 'read_file',
      'execution.files.write': 'write_file',
      'execution.files.edit': 'edit_file',
      'execution.files.glob': 'glob',
      'execution.files.grep': 'grep',
      'execution.files.delete': 'delete',
    } as const;
    const privateFilePath = (path: string) =>
      ['/conversation_history', '/large_tool_results'].some((prefix) => {
        const local = posix.resolve('/', path.replaceAll('\\', '/'));
        return local === prefix || local.startsWith(`${prefix}/`);
      });
    const tools = [...nativeTools.values()].map((tool) => ({
      name: tool.name,
      description: tool.description,
      schema: {
        ...(tool.schema instanceof z.ZodType
          ? z.toJSONSchema(tool.schema, { target: 'draft-7', io: 'input', unrepresentable: 'any' })
          : tool.schema),
      },
    }));
    const toolValidators = new Map(
      tools.map((tool) => [
        tool.name,
        compileContract({ params: tool.schema, result: true }).params,
      ]),
    );
    const findMiddleware = (name: string) => {
      const item = middleware.find((item) => item.name === name);
      if (!item) throw new OperationError('permissionDenied', '执行中间件不可用。');
      return item;
    };
    const graphProviders: Pick<
      ExecutionControlProviders,
      'execution.beforeModel' | 'execution.wrapModel' | 'execution.wrapTool' | 'execution.custom'
    > = {
      'execution.beforeModel': async ({ name, token, messages }) => {
        const item = findMiddleware(name);
        if (!item.beforeModel) throw new OperationError('permissionDenied', '模型前置能力不可用。');
        const result = await item.beforeModel({
          messages: messages.map(decodeFrameworkMessage),
        } as never);
        if (!result || typeof result !== 'object') return null;
        const update = result as {
          messages?: BaseMessage[];
          instructionIds?: string[];
          instructionRunId?: string;
          instructions?: InstructionContext[];
        };
        const encoded = {
          ...(update.instructions ? { instructions: update.instructions } : {}),
          ...(update.instructionRunId ? { instructionRunId: update.instructionRunId } : {}),
          ...(update.instructionIds ? { instructionIds: update.instructionIds } : {}),
          ...(update.messages
            ? { messages: update.messages.map((message) => encodeFrameworkMessage(message)) }
            : {}),
        };
        // Reserve framing space without changing the complete SDK update or its consumption boundary.
        if (Buffer.byteLength(JSON.stringify(encoded), 'utf8') < limits.frameBytes / 2)
          return encoded;
        for (const message of encoded.messages ?? [])
          await callExecutionControl(peer, 'execution.modelUpdate', { token, message });
        for (const instruction of encoded.instructions ?? [])
          await callExecutionControl(peer, 'execution.modelUpdate', { token, instruction });
        return {
          ...encoded,
          ...(encoded.messages ? { messages: [] } : {}),
          ...(encoded.instructions ? { instructions: [] } : {}),
        };
      },
      'execution.wrapModel': async ({ name }) => {
        const item = findMiddleware(name);
        if (!item.wrapModelCall)
          throw new OperationError('permissionDenied', '模型封装能力不可用。');
        await item.wrapModelCall({} as never, (async () => ({})) as never);
        return { ok: true };
      },
      'execution.wrapTool': async (request) => {
        const item = findMiddleware(request.name);
        if (!item.wrapToolCall)
          throw new OperationError('permissionDenied', '工具封装能力不可用。');
        try {
          const result = await item.wrapToolCall(
            request as never,
            (async () => {
              const validate = toolValidators.get(request.toolCall.name);
              if (validate && !validate(request.toolCall.args)) {
                const callId = request.toolCall.id;
                if (!callId) throw new OperationError('invalidRequest', '工具调用缺少身份。');
                return new ToolMessage({
                  tool_call_id: callId,
                  name: request.toolCall.name,
                  status: 'error',
                  content: JSON.stringify({
                    error: { code: 'invalidRequest', message: '工具输入不符合已注册声明。' },
                    issues: (validate.errors ?? []).slice(0, 4).map((error) => ({
                      path: error.instancePath.slice(0, 256),
                      rule: error.keyword.slice(0, 64),
                      ...(typeof error.params.missingProperty === 'string'
                        ? { field: error.params.missingProperty.slice(0, 128) }
                        : typeof error.params.additionalProperty === 'string'
                          ? { field: error.params.additionalProperty.slice(0, 128) }
                          : {}),
                    })),
                  }),
                });
              }
              contexts.set(request.token, {
                run: AsyncLocalStorage.snapshot(),
                tool: request.toolCall.name,
              });
              const result = await callExecutionControl(peer, 'execution.tool', {
                token: request.token,
              }).catch((error: unknown) => {
                if (
                  !valid ||
                  options.signal.aborted ||
                  (error instanceof OperationError &&
                    [
                      'unavailable',
                      'protocolIncompatible',
                      'shuttingDown',
                      'outcomeUnknown',
                    ].includes(error.code))
                )
                  throw new OperationError('outcomeUnknown', '执行失联，已受理工具效果尚待核查。');
                throw error;
              });
              return result.kind === 'message'
                ? decodeFrameworkMessage(result.value)
                : new Command({ update: result.update });
            }) as never,
          );
          return encode(result);
        } finally {
          contexts.delete(request.token);
        }
      },
      'execution.custom': async ({ name, args, token }) => {
        if (options.fileTools && (!token || contexts.get(token)?.tool !== name))
          throw new OperationError('permissionDenied', '宿主工具调用缺少受理依据。');
        const tool = nativeTools.get(name);
        if (!tool || !toolValidators.get(name)?.(args))
          throw new OperationError('invalidRequest', '工具输入不符合已注册声明。');
        const input = tool.schema instanceof z.ZodType ? tool.schema.parse(args) : args;
        const result = await (tool.func ? tool.func(input) : tool.invoke?.(input));
        if (!isExecutionControlResult('execution.custom', result))
          throw new OperationError('outcomeUnknown', '工具执行后结果不符合契约。');
        return result;
      },
    };
    const controlProviders: Pick<
      ExecutionControlProviders,
      | 'model.acquire'
      | 'model.release'
      | 'execution.consume'
      | 'execution.files.upload'
      | 'execution.files.download'
    > = {
      'execution.files.upload': async ({ files, token }) => {
        if (options.fileTools && (token || files.some(({ path }) => !executionScratchPath(path))))
          throw new OperationError('permissionDenied', '传输仅限执行临时空间。');
        if (!options.backend.uploadFiles)
          throw new OperationError('unavailable', '文件上传能力不可用。');
        return {
          files: await options.backend.uploadFiles(
            files.map(({ path, content }) => [path, Buffer.from(content, 'base64')]),
          ),
        };
      },
      'execution.files.download': async ({ paths, token }) => {
        if (options.fileTools && (token || paths.some((path) => !executionScratchPath(path))))
          throw new OperationError('permissionDenied', '传输仅限执行临时空间。');
        if (!options.backend.downloadFiles)
          throw new OperationError('unavailable', '文件下载能力不可用。');
        return {
          files: (await options.backend.downloadFiles(paths)).map(({ path, content, error }) => ({
            path,
            content: content === null ? null : Buffer.from(content).toString('base64'),
            error,
          })),
        };
      },
      'model.acquire': async ({ materials, deadlineMs }) => {
        if (!options.model)
          throw new OperationError('credentialUnavailable', '本图没有模型执行资格。');
        if (materials && !options.acquireModel)
          throw new OperationError('permissionDenied', '执行未开放源码图模型范围。');
        const maxWait = modelAdmissionOperations['model.acquire'].semantics.waitMs - 1000;
        const now = Date.now();
        const deadline = Math.min(now + maxWait, deadlineMs ?? Infinity);
        const wait = deadline - now;
        const timeout = new AbortController();
        const expired = new OperationError('resourceLimit', '模型名额等待超时。');
        if (wait <= 0) throw expired;
        const timer = setTimeout(() => timeout.abort(expired), wait);
        const signal = AbortSignal.any([options.signal, timeout.signal]);
        let lease: string | undefined;
        try {
          lease = options.acquireModel
            ? await options.acquireModel(materials, signal, deadline)
            : await options.model.acquire(signal, deadline);
          signal.throwIfAborted();
          options.authorize?.();
          if (!valid) throw new OperationError('shuttingDown', '执行已停止。');
          if (Date.now() >= deadline) throw expired;
        } catch (error) {
          if (lease) options.model.release(lease);
          throw error;
        } finally {
          clearTimeout(timer);
        }
        leases.add(lease);
        return { leaseId: lease };
      },
      'model.release': ({ leaseId }) => {
        if (leases.delete(leaseId)) options.model?.release(leaseId);
        return { ok: true };
      },
      'execution.consume': async (input) => {
        if (!options.confirm) throw new OperationError('unavailable', '消费确认提供者不可用。');
        await options.confirm(input);
        return { ok: true };
      },
    };
    const files = fileProviders(options.fileBackend ?? options.backend);
    startup('worker.start.request');
    let owned: ManagedNode;
    try {
      owned = await ManagedNode.start({
        entry: options.workerEntry ?? new URL('./execution.js', import.meta.url),
        instanceId: options.instanceId,
        ...(reservation ? { reservation } : {}),
      });
      startup('worker.start.response');
    } catch (error) {
      startup('worker.start.rejected', error);
      throw error;
    }
    peer = new RpcPeer(
      {
        send: (frame) => {
          const message = JSON.parse(frame);
          const sending = owned.send(message);
          if (message.method === 'execution.initialize' && executionDiagnostics.hasSubscribers)
            return sending.then(() => observe('execution.initialize.sent'));
          return sending;
        },
      },
      {
        control: (method) => method === 'model.release' || method === 'execution.health',
        request: async (method, value) => {
          const controlArgs: readonly [string, unknown] = [method, value];
          const control = isExecutionControlCall(controlArgs) ? controlArgs : undefined;
          if (isExecutionControlMethod(method) && !control)
            throw new OperationError('invalidRequest', '执行控制参数不符合契约。');
          const token = control && 'token' in control[1] ? control[1].token : undefined;
          const observing =
            executionDiagnostics.hasSubscribers &&
            control &&
            ['model.acquire', 'execution.consume', 'execution.beforeModel'].includes(control[0]);
          if (observing) observe(`${method}.request`);
          const dispatch = async () => {
            if (!valid || options.signal.aborted)
              throw new OperationError('shuttingDown', '执行实例已失效。');
            options.authorize?.();
            if (options.fileTools && control && Object.hasOwn(fileMethods, control[0])) {
              if (!options.fileTools.includes(fileMethods[control[0] as keyof typeof fileMethods]))
                throw new OperationError('permissionDenied', '文件工具不在宿主选择范围。');
              if (
                'path' in control[1] &&
                typeof control[1].path === 'string' &&
                privateFilePath(control[1].path)
              )
                throw new OperationError('permissionDenied', '执行临时文件只供框架使用。');
            }
            if (control && options.resources) {
              const resources = options.resources();
              if (control[0] === 'resources.describe')
                return resources.describe(control[1].locator);
              if (control[0] === 'resources.read') return resources.read(control[1]);
              if (control[0] === 'resources.save') return resources.save(control[1]);
              if (control[0] === 'resources.create') return resources.create(control[1]);
              if (control[0] === 'resources.creation') return resources.creation(control[1]);
              if (control[0] === 'resources.document') {
                const request = control[1];
                return resources.document(
                  request,
                  request.request.method,
                  request.request.input as never,
                );
              }
            }
            if (
              control?.[0] === 'resources.verifySave' &&
              options.registered &&
              options.verifyRoleSave
            )
              return options.verifyRoleSave(control[1]);
            if (control?.[0] === 'model.acquire')
              return controlProviders['model.acquire'](control[1]);
            if (control?.[0] === 'model.release')
              return controlProviders['model.release'](control[1]);
            if (control?.[0] === 'execution.consume')
              return controlProviders['execution.consume'](control[1]);
            if (control?.[0] === 'execution.files.upload')
              return controlProviders['execution.files.upload'](control[1]);
            if (control?.[0] === 'execution.files.download')
              return controlProviders['execution.files.download'](control[1]);
            if (control?.[0] === 'execution.files.ls') return files[control[0]](control[1]);
            if (control?.[0] === 'execution.files.read') return files[control[0]](control[1]);
            if (control?.[0] === 'execution.files.readRaw') return files[control[0]](control[1]);
            if (control?.[0] === 'execution.files.write') return files[control[0]](control[1]);
            if (control?.[0] === 'execution.files.edit') return files[control[0]](control[1]);
            if (control?.[0] === 'execution.files.glob') return files[control[0]](control[1]);
            if (control?.[0] === 'execution.files.grep') return files[control[0]](control[1]);
            if (control?.[0] === 'execution.files.delete') return files[control[0]](control[1]);
            if (control?.[0] === 'execution.beforeModel')
              return graphProviders[control[0]](control[1]);
            if (control?.[0] === 'execution.wrapModel')
              return graphProviders[control[0]](control[1]);
            if (control?.[0] === 'execution.wrapTool')
              return graphProviders[control[0]](control[1]);
            if (control?.[0] === 'execution.custom') return graphProviders[control[0]](control[1]);
            if (control?.[0] === 'execution.literatureRuntime' && options.literatureRuntime)
              return options.literatureRuntime(
                control[1],
                AbortSignal.any([options.signal, literatureController.signal]),
              );
            throw new OperationError('permissionDenied', '执行能力不可用。');
          };
          const runner = token ? contexts.get(token)?.run : undefined;
          const done = runner ? runner(dispatch) : dispatch();
          if (observing)
            void done.then(
              () => observe(`${method}.response`),
              (error: unknown) => observe(`${method}.rejected`, error),
            );
          if (method.startsWith('resources.') || method === 'execution.literatureRuntime') {
            resourcesInFlight.add(done);
            void done.then(
              () => resourcesInFlight.delete(done),
              () => resourcesInFlight.delete(done),
            );
          }
          if (method === 'execution.literatureRuntime') {
            literatureInFlight.add(done);
            void done.finally(() => literatureInFlight.delete(done)).catch(() => {});
          }
          return done;
        },
      },
    );
    owned.on('message', (message) => peer.receive(JSON.stringify(message)));
    owned.once('exit', (code: number | null, signal: NodeJS.Signals | null) => {
      observe('controller.exit', undefined, { controllerCode: code, controllerSignal: signal });
      peer.close({ code: 'unavailable', message: '执行进程已退出，未确认的工具效果仍需核查。' });
    });
    const stop = () => {
      valid = false;
      peer.close({ code: 'shuttingDown', message: '执行已停止。' });
      void owned.stop().catch(() => {});
    };
    options.signal.addEventListener('abort', stop, { once: true });
    try {
      startup('onStart.request');
      try {
        await options.onStart?.(owned);
      } catch (error) {
        startup('onStart.rejected', error);
        throw error;
      }
      observe(
        'onStart.response',
        undefined,
        owned.identity ? { processId: owned.identity.pid } : undefined,
      );
      options.signal.throwIfAborted();
      const selection = options.model?.selection;
      let initialization =
        options.registered ??
        (selection
          ? {
              model: selection,
              tools,
              ...(options.fileTools ? { fileTools: [...options.fileTools] } : {}),
              ...(options.systemPrompt ? { systemPrompt: options.systemPrompt } : {}),
              ...(options.checkpointPath ? { checkpointPath: options.checkpointPath } : {}),
              middleware: middleware.map((item) => ({
                name: item.name,
                before: !!item.beforeModel,
                tool: !!item.wrapToolCall,
                model: !!item.wrapModelCall,
              })),
              input: input
                ? { messages: input.messages.map((message) => encodeFrameworkMessage(message)) }
                : null,
              config: {
                ...(config.configurable ? { configurable: config.configurable } : {}),
                recursionLimit:
                  typeof config.recursionLimit === 'number' ? config.recursionLimit : 1000,
                durability: 'sync' as const,
              },
            }
          : undefined);
      if (!initialization) throw new OperationError('credentialUnavailable', '缺少模型配置。');
      if ('graph' in initialization) {
        initialization = {
          ...initialization,
          tools,
          ...(options.fileTools ? { fileTools: [...options.fileTools] } : {}),
          middleware: middleware.map((item) => ({
            name: item.name,
            before: !!item.beforeModel,
            tool: !!item.wrapToolCall,
            model: !!item.wrapModelCall,
          })),
          ...(options.systemPrompt ? { systemPrompt: options.systemPrompt } : {}),
        };
        const {
          instructions = [],
          checkpointInstructions = [],
          instructionIds: _ids,
          ...selection
        } = initialization;
        for (const [items, current] of [
          [checkpointInstructions, false],
          [instructions, true],
        ] as const)
          for (const instruction of items) {
            options.signal.throwIfAborted();
            options.authorize?.();
            await callExecutionControl(peer, 'execution.instructions', { instruction, current });
          }
        initialization = selection;
      }
      try {
        await callExecutionControl(peer, 'execution.initialize', initialization);
        observe('execution.initialize.response');
      } catch (error) {
        observe('execution.initialize.rejected', error);
        throw error;
      }
      const health = async () => {
        if (!valid) return;
        try {
          options.authorize?.();
          const reply = await callExecutionControl(peer, 'execution.health', {});
          if (reply.processId !== owned.identity?.pid)
            throw new OperationError('instanceMismatch', '执行健康响应身份不符。');
          if (valid) healthTimer = setTimeout(() => void health(), limits.processHealthMs);
        } catch (error) {
          if (!valid) return;
          valid = false;
          peer.close({
            code:
              error instanceof OperationError && error.code === 'instanceMismatch'
                ? error.code
                : 'unavailable',
            message:
              error instanceof OperationError && error.code === 'instanceMismatch'
                ? error.message
                : '执行事件循环健康检查超时或失联；停止该执行并保留成果。',
          });
        }
      };
      healthTimer = setTimeout(() => void health(), limits.processHealthMs);
      for (;;) {
        options.authorize?.();
        const next = await callExecutionControl(peer, 'execution.next', {});
        options.authorize?.();
        if (next.done) {
          if ('graph' in next) {
            if (!options.registered || !options.onGraph)
              throw new OperationError('unavailable', '缺少图结果接收者。');
            await options.onGraph(next.graph);
          } else if (options.registered)
            throw new OperationError('outcomeUnknown', '缺少图执行结果。');
          break;
        }
        if (next.event) {
          const event = next.event;
          if (
            !modelOutputObserved &&
            ['on_chat_model_stream', 'on_chat_model_end'].includes(event.event)
          ) {
            modelOutputObserved = true;
            observe('model.output');
          }
          yield {
            ...event,
            data: {
              ...(event.event === 'on_chat_model_stream'
                ? { chunk: decodeFrameworkMessage(event.data.chunk) }
                : { output: decodeFrameworkMessage(event.data.output) }),
            },
          };
        }
      }
    } finally {
      valid = false;
      clearTimeout(healthTimer);
      options.signal.removeEventListener('abort', stop);
      literatureController.abort(
        new OperationError('shuttingDown', '所属图执行已退出，停止文献运行时。'),
      );
      await Promise.allSettled([...literatureInFlight]);
      try {
        await this.finishExecution(owned, leases, peer);
      } finally {
        await Promise.allSettled([...resourcesInFlight]);
      }
    }
  }
  private async finishExecution(
    owned: ManagedNode,
    leases: Set<string>,
    peer: RpcPeer,
  ): Promise<void> {
    let stoppingFailed = false;
    try {
      await this.options.onStopping?.();
    } catch {
      stoppingFailed = true;
    }
    try {
      await owned.stop();
    } catch (error) {
      if (stoppingFailed && error instanceof OperationError)
        throw new OperationError(error.code, `${error.message}撤权记录亦保存失败。`);
      throw error;
    }
    for (const lease of leases) this.options.model?.release(lease);
    peer.close();
    try {
      await this.options.onStop?.();
    } catch (error) {
      if (error instanceof OperationError && error.code === 'outcomeUnknown') throw error;
      throw new OperationError('unavailable', '执行已停止，但退出登记保存失败。');
    }
    if (stoppingFailed) throw new OperationError('unavailable', '执行已停止，但撤权记录保存失败。');
  }
  async invoke(input: { messages: BaseMessage[] }, config: Record<string, unknown>): Promise<void> {
    for await (const _event of this.streamEvents(input, config)) {
      /* Drain backpressure. */
    }
  }
}

export const executionInstanceId = randomUUID;
