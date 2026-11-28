import { Ajv, type AnySchema, type ValidateFunction } from 'ajv';
import type { FromSchema, JSONSchema } from 'json-schema-to-ts';
import { errorInfoSchema } from './error-contracts.js';

export { errorInfoSchema } from './error-contracts.js';

export type ErrorInfo = FromSchema<typeof errorInfoSchema>;

export class OperationError extends Error {
  readonly code: ErrorInfo['code'];

  constructor(code: ErrorInfo['code'], message: string) {
    super(message);
    this.code = code;
  }
}

export type HostCallContext = {
  readonly moduleId: string;
  readonly principal: { readonly kind: 'human' | 'agent' | 'system'; readonly id: string };
  readonly role: string;
  readonly signal?: AbortSignal;
};

export type OperationSemantics = {
  readonly effect: 'read' | 'write';
  readonly returns: 'result' | 'reference';
  readonly waitMs: number;
  readonly conditionalWait?: { readonly parameter: string; readonly waitMs: number };
};

export type OperationContract = {
  readonly params: JSONSchema;
  readonly result: JSONSchema;
  readonly semantics: OperationSemantics;
};

// Defer expansion until the consumer supplies a concrete schema.
type Payload<S extends JSONSchema> = JSONSchema extends S ? unknown : FromSchema<S>;
export type ContractParams<C extends OperationContract> = Payload<C['params']>;
export type ContractResult<C extends OperationContract> = Payload<C['result']>;
export type ContractInputs<C extends Readonly<Record<string, OperationContract>>> = {
  readonly [M in keyof C]: ContractParams<C[M]>;
};
export type ContractOutputs<C extends Readonly<Record<string, OperationContract>>> = {
  readonly [M in keyof C]: ContractResult<C[M]>;
};
export type EventPayload<S extends OperationContract['params']> = Payload<S>;
export type CallArguments<P, K extends keyof P = keyof P> = {
  [M in K]: readonly [method: M, input: P[M]];
}[K];

export function operationWait(contract: OperationContract, params: unknown): number {
  const conditional = contract.semantics.conditionalWait;
  return conditional &&
    params !== null &&
    typeof params === 'object' &&
    Object.hasOwn(params, conditional.parameter)
    ? conditional.waitMs
    : contract.semantics.waitMs;
}

const ajv = new Ajv();

export function compileSchema<T = unknown>(schema: JSONSchema): ValidateFunction<T> {
  return ajv.compile(schema as AnySchema);
}

export function compileContract(contract: Pick<OperationContract, 'params' | 'result'>) {
  return {
    params: compileSchema(contract.params),
    result: compileSchema(contract.result),
  };
}

export const jsonRpcRequestSchema = {
  type: 'object',
  properties: {
    jsonrpc: { const: '2.0' },
    id: { anyOf: [{ type: 'string' }, { type: 'number' }] },
    method: { type: 'string', minLength: 1 },
    params: { anyOf: [{ type: 'object' }, { type: 'array' }] },
  },
  required: ['jsonrpc', 'id', 'method'],
  additionalProperties: false,
} as const;
export type JsonRpcRequest = FromSchema<typeof jsonRpcRequestSchema>;

export const jsonRpcResponseSchema = {
  anyOf: [
    {
      type: 'object',
      properties: {
        jsonrpc: { const: '2.0' },
        id: { anyOf: [{ type: 'string' }, { type: 'number' }] },
        result: {},
      },
      required: ['jsonrpc', 'id', 'result'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: {
        jsonrpc: { const: '2.0' },
        id: { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'null' }] },
        error: {
          type: 'object',
          properties: {
            code: { type: 'integer' },
            message: { type: 'string' },
            data: errorInfoSchema,
          },
          required: ['code', 'message', 'data'],
          additionalProperties: false,
        },
      },
      required: ['jsonrpc', 'id', 'error'],
      additionalProperties: false,
    },
  ],
} as const;
export type JsonRpcResponse = FromSchema<typeof jsonRpcResponseSchema>;

export const jsonRpcNotificationSchema = {
  type: 'object',
  properties: {
    jsonrpc: { const: '2.0' },
    method: { type: 'string', minLength: 1 },
    params: { anyOf: [{ type: 'object' }, { type: 'array' }] },
  },
  required: ['jsonrpc', 'method'],
  additionalProperties: false,
} as const;
export type JsonRpcNotification = FromSchema<typeof jsonRpcNotificationSchema>;

export const isRpcParams = compileSchema<Record<string, unknown> | unknown[]>(
  jsonRpcRequestSchema.properties.params,
);

export const rpcFrameBytes = 2 * 1024 * 1024;

export const isErrorInfo = compileSchema<ErrorInfo>(errorInfoSchema);
export const isJsonRpcRequest = compileSchema<JsonRpcRequest>(jsonRpcRequestSchema);
export const isJsonRpcResponse = compileSchema<JsonRpcResponse>(jsonRpcResponseSchema);
export const isJsonRpcNotification = compileSchema<JsonRpcNotification>(jsonRpcNotificationSchema);
