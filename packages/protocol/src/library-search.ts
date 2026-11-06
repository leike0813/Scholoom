import type { FromSchema } from 'json-schema-to-ts';
import { compileContract } from './core.js';
import { errorInfoSchema } from './error-contracts.js';
import { catalogQuerySchema } from './library-search-contracts.js';
import { librarySourceSchema } from './library-source-contracts.js';
import { count, id, object, page, text } from './schema.js';

export * from './library-search-contracts.js';

const uuid = {
  type: 'string',
  pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
} as const;
const revision = { ...count, maximum: Number.MAX_SAFE_INTEGER } as const;
const actor = object({ kind: { enum: ['human', 'agent', 'system'] }, id }, ['kind', 'id']);
const summary = object(
  {
    id: uuid,
    name: { type: 'string', minLength: 1, maxLength: 200 },
    revision,
    createdAt: text,
    updatedAt: text,
    createdBy: actor,
    updatedBy: actor,
  },
  ['id', 'name', 'revision', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy'],
);
export const savedSearchSchema = object({ ...summary.properties, definition: catalogQuerySchema }, [
  ...summary.required,
  'definition',
]);
const receipt = {
  ...object(
    {
      libraryId: id,
      requestId: uuid,
      searchId: uuid,
      operation: { enum: ['save', 'delete'] },
      state: { enum: ['committed', 'rejected'] },
      revision,
      error: errorInfoSchema,
    },
    ['libraryId', 'requestId', 'searchId', 'operation', 'state'],
  ),
  anyOf: [
    { type: 'object', properties: { state: { const: 'committed' } }, required: ['revision'] },
    { type: 'object', properties: { state: { const: 'rejected' } }, required: ['error'] },
  ],
} as const;
const read = { effect: 'read', returns: 'result', waitMs: 5000 } as const;
const write = { effect: 'write', returns: 'result', waitMs: 5000 } as const;
const scope = { libraryId: id, searchId: uuid } as const;
export const librarySearchOperations = {
  'library.search': {
    params: object(
      {
        libraryId: id,
        definition: catalogQuerySchema,
        offset: revision,
        limit: page,
        observedLibraryRevision: revision,
      },
      ['libraryId', 'definition'],
    ),
    result: object(
      {
        libraryId: id,
        libraryRevision: revision,
        scope: { const: 'catalog' },
        sources: { type: 'array', maxItems: 100, items: librarySourceSchema },
        nextOffset: revision,
      },
      ['libraryId', 'libraryRevision', 'scope', 'sources'],
    ),
    semantics: read,
  },
  'library.savedSearches': {
    params: object({ libraryId: id, offset: revision, limit: page }, ['libraryId']),
    result: object(
      {
        searches: { type: 'array', maxItems: 100, items: summary },
        nextOffset: count,
        libraryId: id,
      },
      ['libraryId', 'searches'],
    ),
    semantics: read,
  },
  'library.savedSearch': {
    params: object(scope, ['libraryId', 'searchId']),
    result: savedSearchSchema,
    semantics: read,
  },
  'library.saveSearch': {
    params: object(
      {
        ...scope,
        requestId: uuid,
        expectedRevision: revision,
        name: summary.properties.name,
        definition: catalogQuerySchema,
      },
      ['libraryId', 'searchId', 'requestId', 'expectedRevision', 'name', 'definition'],
    ),
    result: receipt,
    semantics: write,
  },
  'library.deleteSavedSearch': {
    params: object({ ...scope, requestId: uuid, expectedRevision: { ...revision, minimum: 1 } }, [
      'libraryId',
      'searchId',
      'requestId',
      'expectedRevision',
    ]),
    result: receipt,
    semantics: write,
  },
  'library.searchResult': {
    params: object({ libraryId: id, requestId: uuid }, ['libraryId', 'requestId']),
    result: object(
      {
        libraryId: id,
        outcome: {
          anyOf: [
            receipt,
            object({ requestId: uuid, state: { const: 'notFound' } }, ['requestId', 'state']),
          ],
        },
      },
      ['libraryId', 'outcome'],
    ),
    semantics: read,
  },
} as const;
export type SavedSearch = FromSchema<typeof savedSearchSchema>;
export type SearchReceipt = FromSchema<typeof receipt>;
export type LibrarySearchInputs = {
  [M in keyof typeof librarySearchOperations]: FromSchema<
    (typeof librarySearchOperations)[M]['params']
  >;
};
export type LibrarySearchOutputs = {
  [M in keyof typeof librarySearchOperations]: FromSchema<
    (typeof librarySearchOperations)[M]['result']
  >;
};
const validators = new Map(
  Object.entries(librarySearchOperations).map(([key, value]) => [key, compileContract(value)]),
);
export function validateLibrarySearch(
  method: keyof typeof librarySearchOperations,
  kind: 'params' | 'result',
  value: unknown,
): boolean {
  return validators.get(method)?.[kind](value) === true;
}
