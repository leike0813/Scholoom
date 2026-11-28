import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LibraryChannel } from './ports.js';
import { useLibraryRead } from './useLibraryRead.js';

export function useLibraryStatus(
  channel: {
    reads: Pick<LibraryChannel['reads'], 'library.status'>;
    subscribe: LibraryChannel['subscribe'];
  },
  enabled: boolean,
) {
  const [revision, setRevision] = useState(0);
  const key = useMemo(() => ({ channel, enabled }), [channel, enabled]);
  const active = useRef<typeof key | undefined>(undefined);
  const refresh = useCallback(() => {
    if (active.current === key) setRevision((value) => value + 1);
  }, [key]);
  useLayoutEffect(() => {
    active.current = key;
    const unsubscribe = enabled ? channel.subscribe(refresh) : undefined;
    return () => {
      active.current = undefined;
      unsubscribe?.();
    };
  }, [channel, enabled, key, refresh]);
  const status = useLibraryRead(
    key,
    enabled ? () => channel.reads['library.status']({}) : undefined,
    revision,
  );
  return { status, revision, refresh };
}
