import type { FromSchema } from 'json-schema-to-ts';
import { compileContract, OperationError } from './core.js';
import { errorInfoSchema } from './error-contracts.js';
import {
  fulltextCoverageSchema,
  fulltextDefinitionSchema,
  fulltextDocumentSchema,
  fulltextHitSchema,
  fulltextJobSchema,
  fulltextKeySchema,
  fulltextLimits,
  fulltextPage,
  fulltextScopeSchema,
} from './library-fulltext-contracts.js';
import { count, id, object, page, text } from './schema.js';

export * from './library-fulltext-contracts.js';

const read = { effect: 'read', returns: 'result', waitMs: 5000 } as const;
const write = { effect: 'write', returns: 'result', waitMs: 5000 } as const;
const scope = { libraryId: id, ...fulltextScopeSchema.properties } as const;
export const libraryFulltextOperations = {
  'library.searchFulltext': {
    params: object(
      {
        libraryId: id,
        definition: fulltextDefinitionSchema,
        limit: page,
        cursor: object(
          {
            definition: fulltextDefinitionSchema,
            after: fulltextKeySchema,
            libraryRevision: count,
            indexRevision: count,
          },
          ['definition', 'after', 'libraryRevision', 'indexRevision'],
        ),
      },
      ['libraryId', 'definition'],
    ),
    result: object(
      {
        libraryId: id,
        libraryRevision: count,
        indexRevision: count,
        coverage: fulltextCoverageSchema,
        groups: {
          type: 'array',
          maxItems: 100,
          items: object(
            {
              key: fulltextKeySchema,
              title: text,
              sourceId: id,
              hits: { type: 'array', maxItems: 3, items: fulltextHitSchema },
            },
            ['key', 'title', 'hits'],
          ),
        },
        obstacles: {
          type: 'array',
          maxItems: 300,
          items: object({ key: fulltextKeySchema, error: errorInfoSchema }, ['key', 'error']),
        },
        nextCursor: object(
          {
            definition: fulltextDefinitionSchema,
            after: fulltextKeySchema,
            libraryRevision: count,
            indexRevision: count,
          },
          ['definition', 'after', 'libraryRevision', 'indexRevision'],
        ),
      },
      ['libraryId', 'libraryRevision', 'indexRevision', 'coverage', 'groups', 'obstacles'],
    ),
    semantics: read,
  },
  'library.fulltextStatus': {
    params: object({ ...scope, ...fulltextPage }, ['libraryId', 'kinds']),
    result: object(
      {
        coverage: fulltextCoverageSchema,
        documents: { type: 'array', maxItems: 100, items: fulltextDocumentSchema },
        nextOffset: count,
        job: fulltextJobSchema,
      },
      ['coverage', 'documents'],
    ),
    semantics: read,
  },
  'library.prepareFulltext': {
    params: object({ ...scope, requestId: id, mode: { enum: ['refresh', 'rebuild'] } }, [
      'libraryId',
      'requestId',
      'mode',
      'kinds',
    ]),
    result: fulltextJobSchema,
    semantics: write,
  },
  'library.fulltextJob': {
    params: object({ libraryId: id, requestId: id, ...fulltextPage }, ['libraryId', 'requestId']),
    result: object(
      {
        job: fulltextJobSchema,
        documents: { type: 'array', maxItems: 100, items: fulltextDocumentSchema },
        nextOffset: count,
      },
      ['job', 'documents'],
    ),
    semantics: read,
  },
  'library.cancelFulltext': {
    params: object({ libraryId: id, requestId: id }, ['libraryId', 'requestId']),
    result: fulltextJobSchema,
    semantics: write,
  },
} as const;
export type FulltextScope = FromSchema<typeof fulltextScopeSchema>;
export type FulltextDefinition = FromSchema<typeof fulltextDefinitionSchema>;
export type FulltextDocument = FromSchema<typeof fulltextDocumentSchema>;
export type FulltextHit = FromSchema<typeof fulltextHitSchema>;
export type FulltextJob = FromSchema<typeof fulltextJobSchema>;
export type FulltextCoverage = FromSchema<typeof fulltextCoverageSchema>;
export type FulltextInputs = {
  [M in keyof typeof libraryFulltextOperations]: FromSchema<
    (typeof libraryFulltextOperations)[M]['params']
  >;
};
export type FulltextOutputs = {
  [M in keyof typeof libraryFulltextOperations]: FromSchema<
    (typeof libraryFulltextOperations)[M]['result']
  >;
};
const validators = new Map(
  Object.entries(libraryFulltextOperations).map(([m, s]) => [m, compileContract(s)]),
);
export function validateFulltext(
  method: keyof typeof libraryFulltextOperations,
  kind: 'params' | 'result',
  value: unknown,
): boolean {
  return validators.get(method)?.[kind](value) === true;
}
export function checkFulltextDefinition(value: FulltextDefinition): string {
  const term = value.text.trim();
  if (!term || term.includes('\0') || [...term].length > fulltextLimits.queryCodepoints)
    throw new OperationError('invalidRequest', '请输入1至200个字符的正文片段。');
  if (new TextEncoder().encode(JSON.stringify(value)).length > fulltextLimits.definitionBytes)
    throw new OperationError('resourceLimit', '正文查询范围超过容量。');
  return term.normalize('NFC').toLowerCase();
}
