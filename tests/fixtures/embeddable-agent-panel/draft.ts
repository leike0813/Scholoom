import type { AgentDraft } from '@scholoom/agent-ui';

export function memoryDraft(): AgentDraft & { subscribers(): number } {
  let text = '';
  let version = 0;
  const listeners = new Set<() => void>();
  return {
    read: () => text,
    version: () => version,
    subscribers: () => listeners.size,
    write: (value) => {
      if (text === value) return;
      text = value;
      version++;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
