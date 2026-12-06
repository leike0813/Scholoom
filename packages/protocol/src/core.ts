import { Ajv } from 'ajv';
import type { FromSchema } from 'json-schema-to-ts';
import { type HostCallContext, rpcFrameBytes } from './contracts.js';
import { errorInfoSchema } from './error-contracts.js';
import type { TargetReadScope, WorkDomain } from './work-domains.js';
import type { WorkbenchSource } from './workbench-source.js';

export {
  type CallArguments,
  type ContractInputs,
  type ContractOutputs,
  type ContractParams,
  type ContractResult,
  compileContract,
  compileSchema,
  type ErrorInfo,
  type EventPayload,
  errorInfoSchema,
  type HostCallContext,
  isErrorInfo,
  isJsonRpcNotification,
  isJsonRpcRequest,
  isJsonRpcResponse,
  isRpcParams,
  type JsonRpcNotification,
  type JsonRpcRequest,
  type JsonRpcResponse,
  jsonRpcNotificationSchema,
  jsonRpcRequestSchema,
  jsonRpcResponseSchema,
  type OperationContract,
  OperationError,
  type OperationSemantics,
  operationWait,
  rpcFrameBytes,
} from './contracts.js';

export type { TargetReadScope, WorkDomain } from './work-domains.js';

export const protocolVersion = 4;

export type EntryRole = 'product' | 'execution' | 'compute' | 'host';
export type CallContext = HostCallContext & {
  readonly role: EntryRole;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly runId?: string;
  readonly instanceId?: string;
  /** Host-bound metadata; request parameters cannot establish this scope. */
  readonly workDomain?: Readonly<WorkDomain>;
  readonly targetRead?: Readonly<TargetReadScope>;
  readonly workbenchSource?: Readonly<WorkbenchSource>;
  /** Host-created workflow instruction, never accepted from a user send payload. */
  readonly instructionOrigin?: 'agent';
};

export const kernelRuntimeInfoSchema = {
  type: 'object',
  properties: {
    protocolVersion: { type: 'integer' },
    nodeVersion: { type: 'string' },
    processId: { type: 'integer', minimum: 1 },
  },
  required: ['protocolVersion', 'nodeVersion', 'processId'],
  additionalProperties: false,
} as const;

export type KernelRuntimeInfo = FromSchema<typeof kernelRuntimeInfoSchema>;

export const managedExecutionAvailabilitySchema = {
  anyOf: [
    {
      type: 'object',
      properties: { available: { const: true } },
      required: ['available'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: { available: { const: false }, reason: { type: 'string', minLength: 1 } },
      required: ['available', 'reason'],
      additionalProperties: false,
    },
  ],
} as const;
export type ManagedExecutionAvailability = FromSchema<typeof managedExecutionAvailabilitySchema>;

export const kernelStatusSchema = {
  type: 'object',
  properties: {
    ...kernelRuntimeInfoSchema.properties,
    instanceId: { type: 'string', minLength: 1 },
    dataDirectory: { type: 'string', minLength: 1 },
    startedAt: { type: 'string', minLength: 1 },
    state: { enum: ['running', 'stopping'] },
    managedExecution: managedExecutionAvailabilitySchema,
    capabilities: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
      uniqueItems: true,
      maxItems: 256,
    },
  },
  required: [
    ...kernelRuntimeInfoSchema.required,
    'instanceId',
    'dataDirectory',
    'startedAt',
    'state',
  ],
  additionalProperties: false,
} as const;
export type KernelStatus = FromSchema<typeof kernelStatusSchema>;

export const kernelEndpointSchema = {
  type: 'object',
  properties: {
    ...kernelStatusSchema.properties,
    url: { type: 'string', pattern: '^ws://127\\.0\\.0\\.1:[0-9]+/$' },
    token: { type: 'string', minLength: 32 },
  },
  required: [...kernelStatusSchema.required, 'url', 'token'],
  additionalProperties: false,
} as const;
export type KernelEndpoint = FromSchema<typeof kernelEndpointSchema>;

export const bootstrapRequestSchema = {
  type: 'object',
  properties: { mode: { enum: ['inspect', 'ensure'] } },
  required: ['mode'],
  additionalProperties: false,
} as const;
export type BootstrapRequest = FromSchema<typeof bootstrapRequestSchema>;

export const developmentAttachSchema = {
  type: 'object',
  properties: {},
  additionalProperties: false,
} as const;

export const bootstrapResultSchema = {
  anyOf: [
    {
      type: 'object',
      properties: { state: { const: 'running' }, endpoint: kernelEndpointSchema },
      required: ['state', 'endpoint'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: {
        state: { enum: ['stopped', 'unreachable', 'unknown'] },
        error: errorInfoSchema,
      },
      required: ['state'],
      additionalProperties: false,
    },
  ],
} as const;
export type BootstrapResult = FromSchema<typeof bootstrapResultSchema>;

export const authenticationSchema = {
  type: 'object',
  properties: {
    token: { type: 'string' },
    protocolVersion: { type: 'integer' },
    instanceId: { type: 'string' },
  },
  required: ['token', 'protocolVersion', 'instanceId'],
  additionalProperties: false,
} as const;

export const shutdownSchema = {
  type: 'object',
  properties: { instanceId: { type: 'string', minLength: 1 } },
  required: ['instanceId'],
  additionalProperties: false,
} as const;
export const shutdownAcceptedSchema = {
  ...shutdownSchema,
  properties: { ...shutdownSchema.properties, state: { const: 'stopping' } },
  required: ['instanceId', 'state'],
} as const;
export type ShutdownAccepted = FromSchema<typeof shutdownAcceptedSchema>;

const ajv = new Ajv();
export const isKernelStatus = ajv.compile<KernelStatus>(kernelStatusSchema);
export const isKernelEndpoint = ajv.compile<KernelEndpoint>(kernelEndpointSchema);
export const isBootstrapRequest = ajv.compile<BootstrapRequest>(bootstrapRequestSchema);
export const isDevelopmentAttach = ajv.compile(developmentAttachSchema);
export const isBootstrapResult = ajv.compile<BootstrapResult>(bootstrapResultSchema);
export const isAuthentication =
  ajv.compile<FromSchema<typeof authenticationSchema>>(authenticationSchema);
export const isShutdown = ajv.compile<FromSchema<typeof shutdownSchema>>(shutdownSchema);
export const isShutdownAccepted = ajv.compile<ShutdownAccepted>(shutdownAcceptedSchema);

export const limits = {
  authenticationMs: 3_000,
  requestMs: 5_000,
  lifecycleMs: 10_000,
  kernelStartupMs: 60_000,
  frameBytes: rpcFrameBytes,
  processActive: 4,
  processWaiting: 8,
  processWaitMs: 30_000,
  processHealthMs: 5_000,
  reconnectDelays: [250, 500, 1_000, 2_000],
} as const;
