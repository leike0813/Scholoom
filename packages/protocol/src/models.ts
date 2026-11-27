import type { FromSchema } from 'json-schema-to-ts';
import { compileContract } from './core.js';
import { resourceEvidenceSchema } from './resource-contracts.js';
import { array, count, flag, id, object, ok, page, text } from './schema.js';

export const effortSchema = { enum: ['low', 'medium', 'high', 'xhigh', 'max'] } as const;

export const modelOptionSchema = object({ id, supportsEffort: flag }, ['id', 'supportsEffort']);

export const modelPreferenceSchema = object({ model: id, effort: effortSchema }, []);
export const runModelConfigSchema = object({ model: id, effort: effortSchema }, ['model']);
export const modelProfileSchema = object(
  {
    id,
    name: { type: 'string', minLength: 1, maxLength: 200 },
    revision: count,
    provider: { const: 'minimax-cn-m-plan' },
    config: runModelConfigSchema,
  },
  ['id', 'name', 'revision', 'provider', 'config'],
);
export const saveModelProfileSchema = object(
  {
    id,
    name: modelProfileSchema.properties.name,
    expectedRevision: count,
    config: runModelConfigSchema,
  },
  ['id', 'name', 'expectedRevision', 'config'],
);
export const modelProfilesPageSchema = object(
  { profiles: { ...array(modelProfileSchema), maxItems: 100 }, nextOffset: count },
  ['profiles'],
);
export type ModelProfile = FromSchema<typeof modelProfileSchema>;
export type SaveModelProfile = FromSchema<typeof saveModelProfileSchema>;
export type ModelProfilesPage = FromSchema<typeof modelProfilesPageSchema>;

export const providerSchema = object(
  {
    id: { const: 'minimax-cn-m-plan' },
    model: id,
    defaultEffort: effortSchema,
    models: array(modelOptionSchema),
    efforts: array(effortSchema),
    configured: flag,
    source: { enum: ['saved', 'environment', 'missing'] },
    error: text,
  },
  ['id', 'model', 'defaultEffort', 'models', 'efforts', 'configured', 'source'],
);

export const modelsOperations = {
  'provider.profiles': {
    params: object({ offset: count, limit: page }, []),
    result: modelProfilesPageSchema,
    semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
  },
  'provider.saveProfile': {
    params: saveModelProfileSchema,
    result: modelProfileSchema,
    semantics: { effect: 'write', returns: 'result', waitMs: 5000 },
  },
  'provider.removeProfile': {
    params: object({ id, expectedRevision: count }, ['id', 'expectedRevision']),
    result: ok,
    semantics: { effect: 'write', returns: 'result', waitMs: 5000 },
  },
  'provider.configure': {
    semantics: { effect: 'write', returns: 'result', waitMs: 5000 },
    params: object({ apiKey: { type: 'string', minLength: 1, maxLength: 4096 } }, ['apiKey']),
    result: providerSchema,
  },
  'provider.setDefaults': {
    semantics: { effect: 'write', returns: 'result', waitMs: 5000 },
    params: object({ model: id, effort: effortSchema }, ['model', 'effort']),
    result: providerSchema,
  },
} as const;

export type Effort = FromSchema<typeof effortSchema>;
export const modelsModuleOperations = {
  'models.resolveProfile': {
    params: object({ id }, ['id']),
    result: modelProfileSchema,
    semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
  },
  'models.status': {
    params: object({}, []),
    result: providerSchema,
    semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
  },
} as const;
export type ModelsModuleInputs = {
  'models.resolveProfile': FromSchema<
    (typeof modelsModuleOperations)['models.resolveProfile']['params']
  >;
  'models.status': FromSchema<(typeof modelsModuleOperations)['models.status']['params']>;
};
export type ModelsModuleOutputs = {
  'models.resolveProfile': FromSchema<
    (typeof modelsModuleOperations)['models.resolveProfile']['result']
  >;
  'models.status': FromSchema<(typeof modelsModuleOperations)['models.status']['result']>;
};
export type ModelOption = FromSchema<typeof modelOptionSchema>;
export type ModelPreference = FromSchema<typeof modelPreferenceSchema>;
export type RunModelConfig = FromSchema<typeof runModelConfigSchema>;
export type ModelDefaults = FromSchema<(typeof modelsOperations)['provider.setDefaults']['params']>;
export type ProviderStatus = FromSchema<typeof providerSchema>;
export type ModelsInputs = {
  [M in keyof typeof modelsOperations]: FromSchema<(typeof modelsOperations)[M]['params']>;
};
export type ModelsOutputs = {
  [M in keyof typeof modelsOperations]: FromSchema<(typeof modelsOperations)[M]['result']>;
};

// Only the owned execution channel carries this selection, including the adapter material.
export const modelSelectionSchema = object(
  {
    /** Host-bound adapter identity; a selection never names an executable module. */
    adapter: id,
    model: id,
    effort: effortSchema,
    /** Adapter-owned material resolved by the host, such as a private credential. */
    material: { type: 'object', additionalProperties: true },
  },
  ['adapter', 'model'],
);
export type ModelSelection = FromSchema<typeof modelSelectionSchema>;
const selectionValidator = compileContract({ params: modelSelectionSchema, result: true }).params;
export const isModelSelection = (value: unknown): value is ModelSelection =>
  selectionValidator(value) === true;

/** Request budget shared by one execution tree; every admitted request consumes one unit. */
export type ModelBudget = { consume(): void };

/** Host-side admission for one model request; sessions, compaction and graphs share it. */
export type ModelAdmission = {
  acquire(): Promise<string>;
  release(leaseId: string): void;
};

/** Host-side model handle: the selection that crosses to the worker plus the shared budget. */
export type ModelExecution = {
  readonly selection: ModelSelection;
  readonly budget?: ModelBudget;
  acquire(requestSignal?: AbortSignal, deadlineMs?: number): Promise<string>;
  release(leaseId: string): void;
};

export const modelAdmissionOperations = {
  'model.acquire': {
    params: object(
      {
        materials: { type: 'array', items: resourceEvidenceSchema, maxItems: 1000 },
        deadlineMs: { ...count, maximum: Number.MAX_SAFE_INTEGER },
      },
      [],
    ),
    result: object({ leaseId: id }, ['leaseId']),
    semantics: { effect: 'write', returns: 'reference', waitMs: 180000 },
  },
  'model.release': {
    params: object({ leaseId: id }, ['leaseId']),
    result: ok,
    semantics: { effect: 'write', returns: 'result', waitMs: 5000 },
  },
} as const;
