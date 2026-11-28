import { eventChannel } from '@scholoom/broker/contracts';
import { RpcPeer, type RpcTransport } from '@scholoom/broker/rpc';
import {
  type CallArguments,
  compileSchema,
  type ErrorInfo,
  isRpcParams,
  type OperationContract,
  OperationError,
  operationWait,
} from '@scholoom/protocol/contracts';

type Operations = Readonly<Record<string, OperationContract>>;
type Events = Readonly<Record<string, OperationContract['params']>>;

/** One connection. The host selects its declarations and binds the transport to its peer. */
export class ContractConnection<P, R extends Record<keyof P, unknown>, E> extends RpcPeer {
  private readonly channels = new Map<
    string,
    ReturnType<typeof eventChannel<OperationContract['params']>>
  >();
  private released = false;

  constructor(
    private readonly operations: Operations,
    private readonly events: Events,
    transport: RpcTransport,
    private readonly hooks: {
      invalid?: (error: OperationError) => void;
      invalidEvent?: (method: string) => void;
    } = {},
  ) {
    super(transport, {
      notification: (method, params) => {
        if (this.channels.get(method)?.publish(params) === false) hooks.invalidEvent?.(method);
      },
      invalid: (error) => hooks.invalid?.(error),
    });
  }

  async call<A extends CallArguments<P, keyof P & string>>(
    ...[method, params]: A
  ): Promise<R[A[0]]> {
    const contract = this.operations[method];
    if (
      !Object.hasOwn(this.operations, method) ||
      !contract ||
      !isRpcParams(params) ||
      !compileSchema(contract.params)(params)
    )
      throw new OperationError('invalidRequest', 'Invalid operation parameters.');
    const result = await this.request(method, params, {
      waitMs: operationWait(contract, params),
      lossCode: contract.semantics.effect === 'read' ? 'unavailable' : 'outcomeUnknown',
    });
    if (!compileSchema(contract.result)(result)) {
      const error = new OperationError('protocolIncompatible', 'Invalid operation result.');
      if (!this.released) this.hooks.invalid?.(error);
      throw error;
    }
    return result as R[A[0]];
  }

  subscribe<K extends keyof E & string>(method: K, listener: (value: E[K]) => void): () => void {
    if (this.released) throw new OperationError('unavailable', 'Connection closed.');
    const schema = this.events[method];
    if (schema === undefined || !Object.hasOwn(this.events, method))
      throw new OperationError('invalidRequest', 'Unknown event.');
    let channel = this.channels.get(method);
    if (!channel) {
      channel = eventChannel<OperationContract['params']>(schema);
      this.channels.set(method, channel);
    }
    return channel.subscribe(listener as (value: unknown) => void);
  }

  override close(info?: ErrorInfo): void {
    this.released = true;
    for (const channel of this.channels.values()) channel.clear();
    this.channels.clear();
    super.close(info);
  }
}
