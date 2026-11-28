import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { CatalogSelection, type CatalogSelectionState } from './CatalogSelection.js';

export interface LibraryDrafts {
  read(key: string): string;
  write(key: string, value: string): void;
  subscribe(key: string, changed: () => void): () => void;
}

export const draftKey = (...parts: string[]) => parts.join('|');

export function createLibraryDrafts(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): LibraryDrafts {
  const prefix = 'scholoom.library-ui.draft:';
  const values = new Map<string, string>();
  const listeners = new Map<string, Set<() => void>>();
  const read = (key: string) => {
    try {
      return values.get(key) ?? storage?.getItem(prefix + key) ?? '';
    } catch {
      return '';
    }
  };
  return {
    read,
    write(key, value) {
      const previous = read(key);
      values.set(key, value);
      try {
        if (value) storage?.setItem(prefix + key, value);
        else storage?.removeItem(prefix + key);
      } catch {
        // Keep the draft available in this instance if browser storage is unavailable.
      }
      if (previous !== value) for (const listener of listeners.get(key) ?? []) listener();
    },
    subscribe(key, listener) {
      const current = listeners.get(key) ?? new Set();
      current.add(listener);
      listeners.set(key, current);
      return () => {
        current.delete(listener);
        if (!current.size) listeners.delete(key);
      };
    },
  };
}

export function useCatalogSelection(drafts: LibraryDrafts, rangeKey: string) {
  const selection = useMemo(
    () => new CatalogSelection(readLibrarySelection(drafts.read(rangeKey))),
    [drafts, rangeKey],
  );
  const selected = useSyncExternalStore(selection.subscribe, selection.getSnapshot);
  useEffect(
    () =>
      selection.subscribe(() => drafts.write(rangeKey, JSON.stringify(selection.getSnapshot()))),
    [drafts, selection, rangeKey],
  );
  return { selection, selected };
}

export function readLibraryNavigation(text: string) {
  try {
    const value = JSON.parse(text);
    if (
      typeof value?.query === 'string' &&
      typeof value.collectionId === 'string' &&
      typeof value.tag === 'string' &&
      Array.isArray(value.offsets) &&
      value.offsets.length &&
      value.offsets.every((offset: unknown) => Number.isSafeInteger(offset) && Number(offset) >= 0)
    )
      return value as { query: string; collectionId: string; tag: string; offsets: number[] };
  } catch {
    /* A damaged preference must not hide the library. */
  }
  return { query: '', collectionId: '', tag: '', offsets: [0] };
}

function readLibrarySelection(text: string): CatalogSelectionState | undefined {
  try {
    const value = JSON.parse(text);
    if (
      Array.isArray(value?.selectedIds) &&
      value.selectedIds.length <= 100 &&
      value.selectedIds.every((id: unknown) => typeof id === 'string') &&
      (value.primaryId === null || value.selectedIds.includes(value.primaryId)) &&
      (value.anchorId === null || typeof value.anchorId === 'string')
    )
      return value;
  } catch {
    /* Selection is restored only from a valid identity snapshot. */
  }
  return undefined;
}
