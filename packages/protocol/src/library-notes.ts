import type { JSONSchema } from 'json-schema-to-ts';
import { count, id, object, page, text } from './schema.js';

export function createLibraryNoteOperations<const R extends JSONSchema>(reading: R) {
  const actor = object({ kind: { enum: ['human', 'agent', 'system'] }, id }, ['kind', 'id']);
  const note = object(
    {
      id,
      sourceId: id,
      title: { type: 'string', minLength: 1, maxLength: 512 },
      revision: count,
      createdAt: text,
      updatedAt: text,
      createdBy: actor,
      updatedBy: actor,
      origin: reading,
    },
    ['id', 'title', 'revision', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy'],
  );
  const scope = {
    libraryId: id,
    noteId: {
      type: 'string',
      pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
    },
  } as const;
  const content = { type: 'string', maxLength: 262144 } as const;
  const result = object({ note, content, basis: id }, ['note', 'content', 'basis']);
  return {
    'library.notes': {
      params: object(
        { libraryId: id, sourceId: { anyOf: [id, { type: 'null' }] }, offset: count, limit: page },
        ['libraryId'],
      ),
      result: object({ notes: { type: 'array', maxItems: 100, items: note }, nextOffset: count }, [
        'notes',
      ]),
      semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
    },
    'library.note': {
      params: object(scope, ['libraryId', 'noteId']),
      result,
      semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
    },
    'library.createNote': {
      params: object(
        {
          ...scope,
          title: note.properties.title,
          content,
          sourceId: id,
          recordId: id,
          recordRevision: count,
        },
        ['libraryId', 'noteId', 'title', 'content'],
      ),
      result,
      semantics: { effect: 'write', returns: 'result', waitMs: 5000 },
    },
    'library.saveNote': {
      params: object(
        { ...scope, expectedRevision: count, basis: id, content, title: note.properties.title },
        ['libraryId', 'noteId', 'expectedRevision', 'basis', 'content'],
      ),
      result,
      semantics: { effect: 'write', returns: 'result', waitMs: 5000 },
    },
  } as const;
}
