/**
 * 草稿按数据配置、项目、会话或文件分别保存。localStorage 不可用或配额不足时
 * 退回内存草稿，界面行为不变，仅不再跨刷新保留。
 */
const prefix = 'scholoom.draft.v1:';
const memory = new Map<string, { text: string; version: number }>();
const listeners = new Map<string, Set<() => void>>();

export function instructionDraft(key: string) {
  return {
    read: () => readDraft(key),
    version: () => draftVersion(key),
    write: (text: string) => {
      writeDraft(key, text);
    },
    subscribe: (listener: () => void) => subscribeDraft(key, listener),
  };
}

export const draftKey = (...parts: readonly (string | undefined)[]): string =>
  parts.map((part) => part ?? '-').join('|');

export function readDraft(key: string): string {
  const draft = memory.get(key);
  if (draft) return draft.text;
  try {
    return window.localStorage.getItem(prefix + key) ?? '';
  } catch {
    return '';
  }
}

export function draftVersion(key: string): number {
  return memory.get(key)?.version ?? 0;
}

/** Returns only whether this localStorage operation succeeded, not disk durability. */
export function writeDraft(key: string, text: string): boolean {
  const previous = readDraft(key);
  memory.set(key, { text, version: draftVersion(key) + Number(previous !== text) });
  let localStorageWritten = false;
  try {
    if (text) window.localStorage.setItem(prefix + key, text);
    else window.localStorage.removeItem(prefix + key);
    localStorageWritten = true;
  } catch {
    // 配额不足或存储不可用：内存草稿仍然有效。
  }
  if (previous !== text)
    for (const listener of listeners.get(key) ?? []) {
      try {
        listener();
      } catch (error) {
        // 通知失败不能改变已经提交的草稿结果。
        reportError(error);
      }
    }
  return localStorageWritten;
}

export function subscribeDraft(key: string, listener: () => void): () => void {
  const current = listeners.get(key) ?? new Set<() => void>();
  current.add(listener);
  listeners.set(key, current);
  return () => {
    current.delete(listener);
    if (!current.size) listeners.delete(key);
  };
}
