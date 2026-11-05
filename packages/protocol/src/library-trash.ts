import type { FromSchema } from 'json-schema-to-ts';
import { compileContract } from './core.js';
import { errorInfoSchema as error } from './error-contracts.js';
import { count, id, object, page, text } from './schema.js';

const revision = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER } as const;
const target = object(
  {
    kind: { enum: ['source', 'attachment', 'note', 'analysis'] },
    id,
  },
  ['kind', 'id'],
);
const actor = object(
  {
    kind: { enum: ['human', 'agent', 'system'] },
    id,
  },
  ['kind', 'id'],
);
const trashRecord = object(
  {
    target,
    sourceId: id,
    title: { type: 'string', maxLength: 512 },
    revision,
    state: { enum: ['active', 'trashed', 'purging', 'purged'] },
    actor,
    occurredAt: text,
    requestId: id,
  },
  ['target', 'title', 'revision', 'state', 'actor', 'occurredAt', 'requestId'],
);
const receiptScope = { libraryId: id, requestId: id } as const;
const receipt = {
  anyOf: [
    object({ ...receiptScope, state: { const: 'committed' }, record: trashRecord }, [
      'libraryId',
      'requestId',
      'state',
      'record',
    ]),
    object({ ...receiptScope, state: { const: 'pending' }, record: trashRecord, error }, [
      'libraryId',
      'requestId',
      'state',
      'record',
    ]),
    object({ ...receiptScope, state: { const: 'rejected' }, error }, [
      'libraryId',
      'requestId',
      'state',
      'error',
    ]),
  ],
} as const;
const trashListResult = object(
  {
    records: { type: 'array', maxItems: 100, items: trashRecord },
    nextOffset: count,
  },
  ['records'],
);
const changeParams = object(
  {
    libraryId: id,
    requestId: id,
    target,
    expectedRevision: revision,
    action: { enum: ['trash', 'restore', 'purge'] },
  },
  ['libraryId', 'requestId', 'target', 'expectedRevision', 'action'],
);

export const libraryTrashOperations = {
  'library.changeTrash': {
    params: changeParams,
    result: receipt,
    semantics: { effect: 'write', returns: 'result', waitMs: 35000 },
  },
  'library.trash': {
    params: object({ libraryId: id, offset: count, limit: page }, ['libraryId']),
    result: trashListResult,
    semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
  },
  'library.trashHistory': {
    params: object({ libraryId: id, target, offset: count, limit: page }, ['libraryId', 'target']),
    result: trashListResult,
    semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
  },
  'library.trashResult': {
    params: object({ libraryId: id, requestId: id }, ['libraryId', 'requestId']),
    result: object(
      {
        libraryId: id,
        request: changeParams,
        outcome: {
          anyOf: [
            receipt,
            object({ state: { const: 'notFound' }, requestId: id }, ['state', 'requestId']),
          ],
        },
      },
      ['libraryId', 'outcome'],
    ),
    semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
  },
} as const;

export type TrashTarget = FromSchema<typeof target>;
export type TrashRecord = FromSchema<typeof trashRecord>;
export type TrashReceipt = FromSchema<typeof receipt>;
export type TrashInputs = {
  [M in keyof typeof libraryTrashOperations]: FromSchema<
    (typeof libraryTrashOperations)[M]['params']
  >;
};
export type TrashOutputs = {
  [M in keyof typeof libraryTrashOperations]: FromSchema<
    (typeof libraryTrashOperations)[M]['result']
  >;
};

const validators = new Map(
  Object.entries(libraryTrashOperations).map(([method, operation]) => [
    method,
    compileContract(operation),
  ]),
);

export function validateTrash<M extends keyof TrashInputs, K extends 'params' | 'result'>(
  method: M,
  kind: K,
  value: unknown,
): value is K extends 'params' ? TrashInputs[M] : TrashOutputs[M] {
  return validators.get(method)?.[kind](value) === true;
}
