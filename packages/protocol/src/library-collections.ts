import type { FromSchema } from 'json-schema-to-ts';
import { errorInfoSchema } from './error-contracts.js';
import { array, count, id, object, page, text } from './schema.js';

const revision = { ...count, minimum: 1, maximum: Number.MAX_SAFE_INTEGER } as const;
const name = { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' } as const;
const parent = { anyOf: [id, { type: 'null' }] } as const;
const actor = object({ kind: { enum: ['human', 'agent', 'system'] }, id }, ['kind', 'id']);
export const collectionLimits = { ancestors: 1000 } as const;
export const libraryCollectionSchema = object({ id, name, parentId: id, revision }, [
  'id',
  'name',
  'revision',
]);
const scope = { libraryId: id, requestId: id, collectionId: id } as const;
const receipt = {
  anyOf: [
    object(
      {
        ...scope,
        state: { const: 'committed' },
        status: { enum: ['applied', 'unchanged'] },
        revision,
        before: libraryCollectionSchema,
        after: libraryCollectionSchema,
        actor,
        createdAt: text,
      },
      [
        'libraryId',
        'requestId',
        'collectionId',
        'state',
        'status',
        'revision',
        'before',
        'after',
        'actor',
        'createdAt',
      ],
    ),
    object({ ...scope, state: { const: 'rejected' }, error: errorInfoSchema }, [
      'libraryId',
      'requestId',
      'collectionId',
      'state',
      'error',
    ]),
  ],
} as const;
const read = { effect: 'read', returns: 'result', waitMs: 5000 } as const;
const write = { effect: 'write', returns: 'result', waitMs: 5000 } as const;
export const libraryCollectionOperations = {
  'library.collections': {
    params: object(
      {
        libraryId: id,
        parentId: parent,
        offset: count,
        limit: page,
        observedLibraryRevision: count,
      },
      [],
    ),
    result: object(
      { collections: array(libraryCollectionSchema), nextOffset: count, libraryRevision: count },
      ['collections', 'libraryRevision'],
    ),
    semantics: read,
  },
  'library.saveCollection': {
    params: object({ name, parentId: id }, ['name']),
    result: libraryCollectionSchema,
    semantics: write,
  },
  'library.collection': {
    params: object({ libraryId: id, collectionId: id }, ['libraryId', 'collectionId']),
    result: libraryCollectionSchema,
    semantics: read,
  },
  'library.editCollection': {
    params: object(
      {
        ...scope,
        expectedRevision: revision,
        changes: { ...object({ name, parentId: parent }, []), minProperties: 1 },
      },
      ['libraryId', 'requestId', 'collectionId', 'expectedRevision', 'changes'],
    ),
    result: receipt,
    semantics: write,
  },
  'library.collectionEditResult': {
    params: object({ libraryId: id, requestId: id }, ['libraryId', 'requestId']),
    result: object(
      {
        libraryId: id,
        outcome: {
          anyOf: [
            receipt,
            object({ requestId: id, state: { const: 'notFound' } }, ['requestId', 'state']),
          ],
        },
      },
      ['libraryId', 'outcome'],
    ),
    semantics: read,
  },
} as const;
export type LibraryCollection = FromSchema<typeof libraryCollectionSchema>;
export type CollectionEditReceipt = FromSchema<typeof receipt>;
