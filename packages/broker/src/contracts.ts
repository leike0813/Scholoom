import {
  type CallArguments,
  type ContractInputs,
  type ContractOutputs,
  type ContractParams,
  type ContractResult,
  compileContract,
  compileSchema,
  type EventPayload,
  type HostCallContext,
  type OperationContract,
  OperationError,
} from '@scholoom/protocol/contracts';

type Contracts = Readonly<Record<string, OperationContract>>;
type IncompatiblePayloads<
  C extends Contracts,
  P extends Record<keyof C, unknown>,
  R extends Record<keyof C, unknown>,
> =
  | Exclude<keyof P | keyof R, keyof C>
  | {
      [M in keyof C]: [P[M], R[M]] extends [ContractParams<C[M]>, ContractResult<C[M]>]
        ? [ContractParams<C[M]>, ContractResult<C[M]>] extends [P[M], R[M]]
          ? never
          : M
        : M;
    }[keyof C];

export type Handlers<P, R, Context extends HostCallContext = HostCallContext> = {
  [M in keyof P & keyof R]: (input: P[M], context: Context) => R[M] | Promise<R[M]>;
};

type ProviderRecord = {
  owner: string;
  handler: (input: unknown, context: HostCallContext) => unknown;
};

export type BoundConsumer<C extends Contracts, P, R, K extends keyof C & keyof P & keyof R> = {
  call: <A extends CallArguments<P, K>>(...args: A) => Promise<R[A[0]]>;
  request: (method: string, params: unknown) => Promise<unknown>;
};

export abstract class BrokerBase<
  C extends Contracts,
  P extends Record<keyof C, unknown>,
  R extends Record<keyof C, unknown>,
  Context extends HostCallContext = HostCallContext,
> {
  // Keep schema and payloads invariant when an existing instance is assigned another type.
  declare protected readonly schemaBinding: (contracts: C, params: P, results: R) => [C, P, R];
  private readonly providers = new Map<keyof C, ProviderRecord>();

  constructor(
    private readonly contracts: C,
    ..._schemaBinding: [IncompatiblePayloads<C, P, R>] extends [never]
      ? []
      : [incompatiblePayloadTypes: never]
  ) {}

  register<K extends keyof C>(
    owner: string,
    handlers: Pick<Handlers<P, R, Context>, K>,
    ..._schemaBinding: [IncompatiblePayloads<C, P, R>] extends [never]
      ? []
      : [incompatiblePayloadTypes: never]
  ): void {
    this.addProviders(owner, handlers);
  }

  provider<K extends keyof C>(owner: string, methods: readonly K[]) {
    const allowed = new Set<keyof C>(methods);
    return {
      register: (
        handlers: Partial<Pick<Handlers<P, R, Context>, K>>,
        ..._schemaBinding: [IncompatiblePayloads<C, P, R>] extends [never]
          ? []
          : [incompatiblePayloadTypes: never]
      ): void => {
        this.addProviders(owner, handlers, allowed);
      },
    };
  }

  private addProviders(owner: string, handlers: object, allowed?: ReadonlySet<keyof C>): void {
    const entries = Object.entries(handlers) as [string, ProviderRecord['handler']][];
    for (const [method, handler] of entries) {
      if (allowed && !allowed.has(method))
        throw new OperationError('permissionDenied', '提供者注册超出限定范围。');
      if (!Object.hasOwn(this.contracts, method) || typeof handler !== 'function')
        throw new OperationError('invalidRequest', '操作未声明。');
      if (this.providers.has(method))
        throw new OperationError('invalidRequest', '操作提供者重复。');
    }
    for (const [method, handler] of entries) this.providers.set(method, { owner, handler });
  }

  available<K extends keyof C>(methods: readonly K[]): K[] {
    return methods.filter((method) => this.providers.has(method));
  }

  protected bindConsumer<K extends keyof C>(
    context: Context,
    methods: readonly K[],
  ): BoundConsumer<C, P, R, K> {
    const allowed = new Set<keyof C>(methods);
    const trusted = snapshotContext(context);
    const invoke = async (method: keyof C, input: unknown): Promise<unknown> => {
      trusted.signal?.throwIfAborted();
      if (!allowed.has(method))
        throw new OperationError('permissionDenied', '模块未获准消费该操作。');
      const provider = this.providers.get(method);
      if (!provider) throw new OperationError('unavailable', '操作提供者不可用。');
      const contract = this.contracts[method];
      if (!contract) throw new OperationError('invalidRequest', '操作未声明。');
      const validation = compileContract(contract);
      if (!validation.params(input))
        throw new OperationError('invalidRequest', '操作参数不符合契约。');
      const result = await provider.handler(input, trusted);
      if (!validation.result(result))
        throw new OperationError(
          contract.semantics.effect === 'write' ? 'outcomeUnknown' : 'unavailable',
          '操作结果不符合契约，请核查实际效果。',
        );
      return result;
    };
    const call = async <A extends CallArguments<P, K>>(...args: A): Promise<R[A[0]]> => {
      return (await invoke(args[0] as keyof C, args[1])) as R[A[0]];
    };
    return {
      call,
      request: (method: string, params: unknown) => invoke(method, params),
    };
  }
}

export class Broker<
  C extends Contracts,
  P extends Record<keyof C, unknown> = ContractInputs<C>,
  R extends Record<keyof C, unknown> = ContractOutputs<C>,
  Context extends HostCallContext = HostCallContext,
> extends BrokerBase<C, P, R, Context> {
  consumer<K extends keyof C>(context: Context, methods: readonly K[]) {
    return this.bindConsumer(context, methods);
  }
}

export function eventChannel<const S extends OperationContract['params']>(schema: S) {
  type Event = EventPayload<S>;
  const validate = compileSchema(schema);
  const listeners = new Set<(value: Event) => void>();
  return {
    subscribe(listener: (value: Event) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(value: unknown): boolean {
      if (!validate(value)) return false;
      for (const listener of listeners) {
        try {
          listener(value as Event);
        } catch {
          /* Subscriber failure is local. */
        }
      }
      return true;
    },
    clear(): void {
      listeners.clear();
    },
  };
}

function snapshotContext<Context extends HostCallContext>(context: Context): Context {
  const seen = new WeakMap<object, unknown>();
  const copy = (value: unknown): unknown => {
    if (typeof value === 'function')
      throw new OperationError('invalidRequest', '调用上下文不能包含函数。');
    if (value === null || typeof value !== 'object' || value === context.signal) return value;
    const existing = seen.get(value);
    if (existing) return existing;
    if (Array.isArray(value)) {
      const clone: unknown[] = [];
      seen.set(value, clone);
      for (const nested of value) clone.push(copy(nested));
      return Object.freeze(clone);
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null)
      throw new OperationError('invalidRequest', '调用上下文元数据必须使用普通对象或数组。');
    const clone: Record<string, unknown> = Object.create(null);
    seen.set(value, clone);
    for (const [key, nested] of Object.entries(value)) clone[key] = copy(nested);
    return Object.freeze(clone);
  };
  return copy(context) as Context;
}
