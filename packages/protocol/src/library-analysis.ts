import type { FromSchema } from 'json-schema-to-ts';
import { compileContract } from './core.js';
import { errorInfoSchema } from './error-contracts.js';
import { graphContentReadSchema } from './graph-contracts.js';
import { runModelConfigSchema } from './models.js';
import { resourceEvidenceSchema, resourceRefSchema } from './resource-contracts.js';
import { count, id, object, page } from './schema.js';

export const analysisLimits = {
  contentLength: 262144,
  contentBytes: 262144,
  totalBytes: 7 * 262144,
  metadataBytes: 65536,
  pageBytes: 524288,
  readBytes: 262144,
} as const;
export const analysisRoles = [
  'digest',
  'references',
  'citations',
  'matching',
  'citation-report',
  'score',
  'process',
] as const;
export const analysisJsonRoles: readonly (typeof analysisRoles)[number][] = [
  'references',
  'citations',
  'matching',
  'score',
];
const uuid = {
  type: 'string',
  pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
} as const;
const revision = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER } as const;
const role = { enum: analysisRoles } as const;
const mode = { enum: ['full', 'score_only'] } as const;
const actor = object({ kind: { enum: ['human', 'agent', 'system'] }, id }, ['kind', 'id']);
const purpose = {
  anyOf: [
    object({ kind: { const: 'general' } }, ['kind']),
    object(
      { kind: { const: 'question' }, question: { type: 'string', minLength: 1, maxLength: 4096 } },
      ['kind', 'question'],
    ),
  ],
} as const;
const method = object({ graphId: id, version: id, packageVersion: id, runnerVersion: id }, [
  'graphId',
  'version',
  'packageVersion',
  'runnerVersion',
]);
const original = {
  ...resourceEvidenceSchema,
  properties: { ...resourceEvidenceSchema.properties, ref: resourceRefSchema.anyOf[1] },
} as const;
const provenance = object(
  {
    libraryId: id,
    sourceId: id,
    original,
    projectId: id,
    sessionId: id,
    invocationId: id,
    instructionId: id,
    runId: id,
    models: { type: 'array', minItems: 1, maxItems: 32, items: runModelConfigSchema },
    contentReads: { type: 'array', minItems: 1, maxItems: 1000, items: graphContentReadSchema },
  },
  [
    'libraryId',
    'sourceId',
    'original',
    'projectId',
    'sessionId',
    'invocationId',
    'instructionId',
    'runId',
    'models',
    'contentReads',
  ],
);
const summary = object(
  {
    id: uuid,
    sourceId: id,
    revision,
    purpose,
    method,
    mode,
    createdAt: id,
    updatedAt: id,
    createdBy: actor,
    updatedBy: actor,
  },
  [
    'id',
    'sourceId',
    'revision',
    'purpose',
    'method',
    'mode',
    'createdAt',
    'updatedAt',
    'createdBy',
    'updatedBy',
  ],
);
const manifest = object(
  { role, format: { enum: ['markdown', 'json'] }, basis: id, byteLength: count, length: count },
  ['role', 'format', 'basis', 'byteLength', 'length'],
);
const version = object(
  { ...summary.properties, provenance, contents: { type: 'array', maxItems: 7, items: manifest } },
  [...summary.required, 'provenance', 'contents'],
);
const sourceStatus = object(
  {
    state: {
      enum: ['available', 'missing', 'changed', 'unavailable', 'deleted', 'differentLibrary'],
    },
    error: errorInfoSchema,
  },
  ['state'],
);
const scope = { libraryId: id, analysisId: uuid } as const;
const requestScope = { libraryId: id, requestId: uuid, analysisId: uuid } as const;
const receiptFields = object(
  {
    ...requestScope,
    state: { enum: ['prepared', 'committed', 'rejected'] },
    revision,
    candidateId: uuid,
    error: errorInfoSchema,
    contents: { type: 'array', maxItems: 7, items: manifest },
  },
  ['libraryId', 'requestId', 'analysisId', 'state'],
);
const receipt = {
  ...receiptFields,
  anyOf: [
    { type: 'object', properties: { state: { const: 'committed' } }, required: ['revision'] },
    { type: 'object', properties: { state: { enum: ['prepared', 'rejected'] } } },
  ],
} as const;
const readSemantics = { effect: 'read', returns: 'result', waitMs: 5000 } as const;
export const libraryAnalysisOperations = {
  'library.analyses': {
    params: object({ libraryId: id, sourceId: id, offset: count, limit: page }, ['libraryId']),
    result: object(
      { analyses: { type: 'array', maxItems: 100, items: summary }, nextOffset: count },
      ['analyses'],
    ),
    semantics: readSemantics,
  },
  'library.analysis': {
    params: object({ ...scope, revision }, ['libraryId', 'analysisId']),
    result: object({ analysis: version, sourceStatus, trashRevision: count }, [
      'analysis',
      'sourceStatus',
      'trashRevision',
    ]),
    semantics: readSemantics,
  },
  'library.readAnalysis': {
    params: object(
      {
        ...scope,
        revision,
        role,
        offset: count,
        limit: { type: 'integer', minimum: 1, maximum: analysisLimits.readBytes },
      },
      ['libraryId', 'analysisId', 'revision', 'role'],
    ),
    result: object(
      {
        ...scope,
        revision,
        role,
        basis: id,
        text: { type: 'string', maxLength: analysisLimits.contentLength },
        offset: count,
        length: count,
        size: count,
        nextOffset: count,
      },
      ['libraryId', 'analysisId', 'revision', 'role', 'basis', 'text', 'offset', 'length', 'size'],
    ),
    semantics: readSemantics,
  },
  'library.analysisReceipt': {
    params: object({ libraryId: id, requestId: uuid }, ['libraryId', 'requestId']),
    result: {
      anyOf: [
        receipt,
        object({ libraryId: id, requestId: uuid, state: { const: 'notFound' } }, [
          'libraryId',
          'requestId',
          'state',
        ]),
      ],
    },
    semantics: readSemantics,
  },
} as const;
export const libraryAnalysisModuleOperations = {
  'library.acceptAnalysis': {
    params: object(
      {
        ...requestScope,
        sourceId: id,
        expectedRevision: { ...count, maximum: Number.MAX_SAFE_INTEGER },
        purpose,
        method,
        mode,
        provenance,
        contents: {
          type: 'array',
          minItems: 2,
          maxItems: 7,
          items: object(
            { role, text: { type: 'string', maxLength: analysisLimits.contentLength } },
            ['role', 'text'],
          ),
        },
      },
      [
        'libraryId',
        'requestId',
        'analysisId',
        'sourceId',
        'expectedRevision',
        'purpose',
        'method',
        'mode',
        'provenance',
        'contents',
      ],
    ),
    result: receipt,
    semantics: { effect: 'write', returns: 'result', waitMs: 35000 },
  },
} as const;
export type LibraryAnalysis = FromSchema<typeof version>;
export type AnalysisSummary = FromSchema<typeof summary>;
export type AnalysisReceipt = FromSchema<typeof receipt>;
export type AcceptAnalysis = FromSchema<
  (typeof libraryAnalysisModuleOperations)['library.acceptAnalysis']['params']
>;
export type AnalysisSourceStatus = FromSchema<typeof sourceStatus>;
const validators = new Map(
  Object.entries({ ...libraryAnalysisOperations, ...libraryAnalysisModuleOperations }).map(
    ([key, value]) => [key, compileContract(value)],
  ),
);
export function validateAnalysis(
  method: keyof typeof libraryAnalysisOperations | keyof typeof libraryAnalysisModuleOperations,
  kind: 'params' | 'result',
  value: unknown,
): boolean {
  return validators.get(method)?.[kind](value) === true;
}
