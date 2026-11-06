import { errorInfoSchema } from './error-contracts.js';
import { libraryRef, noteRef } from './resource-contracts.js';
import { count, id, object, page, text } from './schema.js';

export const fulltextKeySchema = { ...id, maxLength: id.maxLength + 32 } as const;

export const fulltextLimits = {
  definitionBytes: 16384,
  queryCodepoints: 200,
  fragmentLength: 1024,
  fragmentCodepoints: 512,
  overlapCodepoints: 200,
  attachmentBytes: 8 * 1024 * 1024,
  fragments: 32768,
  libraryBytes: 512 * 1024 * 1024,
  pageBytes: 524288,
  hitsPerGroup: 3,
  queryMs: 250,
} as const;
export const fulltextKinds = ['note', 'attachment'] as const;
export const fulltextStates = [
  'pending',
  'ready',
  'stale',
  'partial',
  'noText',
  'unsupported',
  'failed',
] as const;
export const fulltextScopeSchema = object(
  {
    kinds: {
      type: 'array',
      items: { enum: fulltextKinds },
      minItems: 1,
      maxItems: 2,
      uniqueItems: true,
    },
    sourceIds: { type: 'array', items: id, minItems: 1, maxItems: 100, uniqueItems: true },
  },
  ['kinds'],
);
export const fulltextDefinitionSchema = object(
  {
    ...fulltextScopeSchema.properties,
    version: { const: 1 },
    text: { type: 'string', minLength: 1, maxLength: 400 },
  },
  ['version', 'text', 'kinds'],
);
export const fulltextPositionSchema = object(
  {
    kind: { enum: ['text', 'pdf', 'document'] },
    offset: count,
    end: count,
    pageIndex: count,
    sectionId: id,
    normalizationVersion: { const: 1 },
  },
  ['kind', 'offset', 'end'],
);
export const fulltextDocumentSchema = object(
  {
    key: fulltextKeySchema,
    kind: { enum: fulltextKinds },
    objectId: id,
    sourceId: id,
    basis: id,
    title: text,
    state: { enum: fulltextStates },
    checkedAt: text,
    error: errorInfoSchema,
  },
  ['key', 'kind', 'objectId', 'basis', 'title', 'state'],
);
export const fulltextCoverageSchema = object(
  {
    scope: fulltextScopeSchema,
    libraryRevision: count,
    indexRevision: count,
    lastCheckedAt: text,
    physicalFiles: { const: 'checkedAtIndexingAndForReturnedHits' },
    counts: object(
      Object.fromEntries(fulltextStates.map((s) => [s, count])) as Record<
        (typeof fulltextStates)[number],
        typeof count
      >,
      fulltextStates,
    ),
  },
  ['scope', 'libraryRevision', 'indexRevision', 'physicalFiles', 'counts'],
);
export const fulltextJobSchema = object(
  {
    libraryId: id,
    requestId: id,
    mode: { enum: ['refresh', 'rebuild'] },
    scope: fulltextScopeSchema,
    state: { enum: ['queued', 'running', 'completed', 'stopping', 'cancelled', 'interrupted'] },
    createdAt: text,
    updatedAt: text,
    processed: count,
    actor: object({ kind: { enum: ['human', 'agent', 'system'] }, id }, ['kind', 'id']),
    error: errorInfoSchema,
  },
  [
    'libraryId',
    'requestId',
    'mode',
    'scope',
    'state',
    'createdAt',
    'updatedAt',
    'processed',
    'actor',
  ],
);
export const fulltextHitSchema = object(
  {
    key: fulltextKeySchema,
    kind: { enum: fulltextKinds },
    objectId: id,
    title: text,
    ref: { anyOf: [libraryRef, noteRef] },
    basis: id,
    quote: { type: 'string', maxLength: fulltextLimits.fragmentLength },
    position: fulltextPositionSchema,
  },
  ['key', 'kind', 'objectId', 'title', 'ref', 'basis', 'quote', 'position'],
);
export const fulltextPage = { offset: count, limit: page } as const;
