import type { FromSchema } from 'json-schema-to-ts';
import { errorInfoSchema } from './error-contracts.js';
import { count, id, object } from './schema.js';

const scope = { libraryId: id, requestId: id } as const;
const receipt = {
  anyOf: [
    object(
      {
        ...scope,
        attachmentId: id,
        state: { const: 'committed' },
        status: { enum: ['applied', 'unchanged'] },
        metadataRevision: count,
      },
      ['libraryId', 'requestId', 'attachmentId', 'state', 'status', 'metadataRevision'],
    ),
    object({ ...scope, attachmentId: id, state: { const: 'rejected' }, error: errorInfoSchema }, [
      'libraryId',
      'requestId',
      'attachmentId',
      'state',
      'error',
    ]),
  ],
} as const;

export const libraryAttachmentDetailOperations = {
  'library.editAttachment': {
    params: object(
      {
        ...scope,
        attachmentId: id,
        expectedRevision: count,
        changes: {
          ...object(
            {
              name: { type: 'string', minLength: 1, maxLength: 512, pattern: '\\S' },
              purpose: id,
              sourceId: { anyOf: [id, { type: 'null' }] },
            },
            [],
          ),
          minProperties: 1,
        },
      },
      ['libraryId', 'requestId', 'attachmentId', 'expectedRevision', 'changes'],
    ),
    result: receipt,
    semantics: { effect: 'write', returns: 'result', waitMs: 5000 },
  },
  'library.attachmentEditResult': {
    params: object(scope, ['libraryId', 'requestId']),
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
    semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
  },
} as const;

export type AttachmentEditReceipt = FromSchema<typeof receipt>;
