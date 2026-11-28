import { OperationError } from '@scholoom/protocol/core';
import type { LibraryInputs, LibraryOutputs, LibrarySource } from '@scholoom/protocol/library';
import type { LiteratureCatalog } from './catalog.js';

export type ExternalLibraryIdentity = Readonly<{
  callerId: string;
  libraryId: string;
  recipientId: string;
}>;

export const externalLibraryOperations = ['library.list', 'library.get'] as const;
export type ExternalLibraryOperation = (typeof externalLibraryOperations)[number];
export type ExternalLibraryList = Pick<LibraryInputs['library.list'], 'query' | 'limit' | 'offset'>;
export type ExternalLibraryGet = LibraryInputs['library.get'];

export type ExternalLibraryCatalog = Pick<LiteratureCatalog, 'checkSelection'> & {
  list(
    input: ExternalLibraryList,
    identity: ExternalLibraryIdentity,
  ): Promise<LibraryOutputs['library.list']>;
  get(
    input: ExternalLibraryGet,
    identity: ExternalLibraryIdentity,
  ): Promise<LibraryOutputs['library.get']>;
};

export type ExternalLibraryAccess = {
  current(): ExternalLibraryCatalog | undefined;
  authorize(identity: ExternalLibraryIdentity, operation: ExternalLibraryOperation): boolean;
};

const maxResultBytes = 128 * 1024;
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const resourceLimit = () => new OperationError('resourceLimit', '书目查询结果超过容量。');
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

function bibliography({ id: sourceId, metadata }: LibrarySource) {
  const { title, type, DOI: doi, author } = metadata;
  const authors = Array.isArray(author)
    ? author.flatMap<{ family?: string; given?: string; literal?: string }>((value: unknown) => {
        const { family, given, literal } = record(value) ?? {};
        if (typeof literal === 'string') return [{ literal }];
        if (typeof family !== 'string' && typeof given !== 'string') return [];
        return [
          {
            ...(typeof family === 'string' ? { family } : {}),
            ...(typeof given === 'string' ? { given } : {}),
          },
        ];
      })
    : [];
  const dates = record(metadata.issued)?.['date-parts'];
  const year: unknown = Array.isArray(dates) && Array.isArray(dates[0]) ? dates[0][0] : undefined;
  return {
    sourceId,
    title,
    ...(type === undefined ? {} : { type }),
    ...(doi === undefined ? {} : { doi }),
    ...(authors.length ? { authors } : {}),
    ...(typeof year === 'number' && Number.isSafeInteger(year) ? { year } : {}),
  };
}

async function checked<T>(verify: () => void, read: () => Promise<T>) {
  let result: { value: T } | { error: unknown };
  try {
    result = { value: await read() };
  } catch (error) {
    result = { error };
  }
  verify();
  return { ...result, verify };
}

export function externalLibraryQueries(access: ExternalLibraryAccess) {
  function open(identity: ExternalLibraryIdentity, operation: ExternalLibraryOperation) {
    const subject = Object.freeze({ ...identity });
    const catalog = access.current();
    const wrongLibrary = () => new OperationError('instanceMismatch', '原文献库不可用或已变化。');
    if (!catalog) throw wrongLibrary();
    const verify = () => {
      if (access.authorize(subject, operation) !== true)
        throw new OperationError('permissionDenied', '调用方未获准接收书目。');
      if (catalog !== access.current()) throw wrongLibrary();
      catalog.checkSelection(subject);
    };
    verify();
    return { catalog, subject, verify };
  }

  return {
    available(identity: ExternalLibraryIdentity): ExternalLibraryOperation[] {
      return externalLibraryOperations.filter((operation) => {
        try {
          open(identity, operation);
          return true;
        } catch {
          return false;
        }
      });
    },
    async list(identity: ExternalLibraryIdentity, input: ExternalLibraryList) {
      const { catalog, subject, verify } = open(identity, 'library.list');
      return checked(verify, async () => {
        const { libraryId } = subject;
        const { sources, nextOffset } = await catalog.list(input, subject);
        const items: ReturnType<typeof bibliography>[] = [];
        const result = { libraryId, items, nextOffset: Number.MAX_SAFE_INTEGER };
        let size = bytes(result);
        for (const source of sources) {
          const item = bibliography(source);
          size += bytes(item) + 1;
          if (size > maxResultBytes) {
            if (!items.length) throw resourceLimit();
            break;
          }
          items.push(item);
        }
        const next =
          items.length < sources.length ? (input.offset ?? 0) + items.length : nextOffset;
        return { libraryId, items, ...(next === undefined ? {} : { nextOffset: next }) };
      });
    },
    async get(identity: ExternalLibraryIdentity, input: ExternalLibraryGet) {
      const { catalog, subject, verify } = open(identity, 'library.get');
      return checked(verify, async () => {
        const source = await catalog.get(input, subject);
        const value = { libraryId: subject.libraryId, item: bibliography(source) };
        if (bytes(value) > maxResultBytes) throw resourceLimit();
        return value;
      });
    },
  };
}

export type ExternalLibraryQueries = ReturnType<typeof externalLibraryQueries>;
