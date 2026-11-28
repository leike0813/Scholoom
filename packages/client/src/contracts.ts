import type { RpcTransport } from '@scholoom/broker/rpc';
import type {
  ContractOutputs,
  ContractParams,
  EventPayload,
  OperationContract,
} from '@scholoom/protocol/contracts';
import { ContractConnection } from './contract-connection.js';

type Operations = Readonly<Record<string, OperationContract>>;
type Events = Readonly<Record<string, OperationContract['params']>>;
export class ContractClient<
  const C extends Operations,
  const E extends Events,
> extends ContractConnection<
  { [K in keyof C]: ContractParams<C[K]> & object },
  ContractOutputs<C>,
  { [K in keyof E]: EventPayload<E[K]> & object }
> {
  constructor(operations: C, events: E, transport: RpcTransport) {
    super(operations, events, transport);
  }
}
