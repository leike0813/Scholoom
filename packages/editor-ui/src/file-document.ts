import type { FileContent } from '@scholoom/protocol';
import { useSyncExternalStore } from 'react';

export interface DraftStorage {
  read(key: string): string;
  write(key: string, text: string): boolean;
}

export interface FileDocumentState {
  content: string;
  source: FileContent | undefined;
  error: string;
  diskChanged: boolean;
  loaded: boolean;
  conversionOwner?: string | undefined;
  visualRecovery?: unknown;
}
export function createEditorDocuments(storage: DraftStorage) {
  const { read: readDraft, write: writeDraft } = storage;
  const documents = new Map<
    string,
    {
      identity: string;
      registryKey: string;
      key: string;
      value: FileDocumentState;
      listeners: Set<() => void>;
      flushers: Set<() => Promise<void>>;
    }
  >();

  return function fileDocument(key: string, legacyKey = key) {
    let document = documents.get(key);
    if (!document) {
      const saved = readDraft(key);
      const stored = saved || readDraft(legacyKey);
      let content = '';
      let visualRecovery: unknown;
      let source: FileContent | undefined;
      try {
        const draft = JSON.parse(stored);
        content = draft.content ?? '';
        visualRecovery = draft.visualRecovery;
        source = draft.source;
      } catch {}
      const storageKey =
        !saved && stored && legacyKey !== key && !writeDraft(key, stored) ? legacyKey : key;
      if (legacyKey !== key && storageKey === key) writeDraft(legacyKey, '');
      document = {
        identity: crypto.randomUUID(),
        registryKey: key,
        key: storageKey,
        value: {
          content,
          visualRecovery,
          source,
          error: '',
          diskChanged: false,
          loaded: false,
        },
        listeners: new Set(),
        flushers: new Set(),
      };
      documents.set(key, document);
    }
    const current = document;
    return {
      identity: current.identity,
      registerFlusher: (flush: () => Promise<void>) => {
        current.flushers.add(flush);
        return () => {
          current.flushers.delete(flush);
        };
      },
      flush: async () => {
        for (const flush of current.flushers) await flush();
      },
      get: () => current.value,
      subscribe: (listener: () => void) => {
        current.listeners.add(listener);
        return () => {
          current.listeners.delete(listener);
        };
      },
      update: (patch: Partial<FileDocumentState>, persist = false) => {
        current.value = { ...current.value, ...patch };
        if (persist)
          writeDraft(
            current.key,
            JSON.stringify({
              content: current.value.content,
              visualRecovery: current.value.visualRecovery,
              source: current.value.source,
            }),
          );
        for (const listener of current.listeners) listener();
      },
      hasDraft: () => !!readDraft(current.key),
      clearDraft: () => writeDraft(current.key, ''),
      moveTo: (next: string) => {
        if (next === current.key) return;
        const existing = documents.get(next);
        if (existing && existing !== current) return;
        documents.delete(current.registryKey);
        documents.set(next, current);
        current.registryKey = next;
        const stored = readDraft(current.key);
        if (stored && !writeDraft(next, stored)) return;
        writeDraft(current.key, '');
        current.key = next;
      },
    };
  };
}
export type EditorDocument = ReturnType<ReturnType<typeof createEditorDocuments>>;
export const useFileDocument = (document: EditorDocument) =>
  useSyncExternalStore(document.subscribe, document.get);
