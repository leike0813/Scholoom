import type { OperationContract } from '@scholoom/protocol/contracts';
import type { CallContext } from '@scholoom/protocol/core';
import { BrokerBase, type Handlers as ContractHandlers } from './contracts.js';

type Contracts = Readonly<Record<string, OperationContract>>;
export type Handlers<P, R> = ContractHandlers<P, R, CallContext>;

export class Broker<
  C extends Contracts,
  P extends Record<keyof C, unknown>,
  R extends Record<keyof C, unknown>,
> extends BrokerBase<C, P, R, CallContext> {
  consumer<K extends keyof C>(context: CallContext, methods: readonly K[]) {
    const { call } = this.bindConsumer(context, methods);
    return { call };
  }
}

export { eventChannel } from './contracts.js';
