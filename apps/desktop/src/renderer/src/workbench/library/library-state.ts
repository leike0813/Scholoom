import { type CatalogQuery, checkCatalogQuery } from '@scholoom/protocol/library';
import { readDraft } from '../drafts';

const saving = new Set<string>();
const saveListeners = new Set<() => void>();
export function readCatalogQuery(key: string): CatalogQuery | undefined {
  try {
    const value: unknown = JSON.parse(readDraft(key));
    checkCatalogQuery(value);
    return value;
  } catch {
    return undefined;
  }
}
export const librarySaves = {
  has: (key: string) => saving.has(key),
  subscribe: (listener: () => void) => {
    saveListeners.add(listener);
    return () => {
      saveListeners.delete(listener);
    };
  },
  set(key: string, active: boolean) {
    if (active) saving.add(key);
    else saving.delete(key);
    for (const listener of saveListeners) listener();
  },
};
