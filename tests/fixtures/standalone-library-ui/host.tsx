import { type LibraryChannel, LibraryView } from '@scholoom/library-ui';
import { OperationError } from '@scholoom/protocol/core';
import type { LibraryInputs } from '@scholoom/protocol/library';
import { useEffect, useRef, useState } from 'react';

type Method = keyof LibraryInputs;
type Transport = {
  call(method: Method, input: unknown): Promise<unknown>;
  subscribe(listener: () => void): () => void;
};

declare global {
  interface Window {
    scholoomLibraryFixture?: {
      transport: 'electron';
      call(
        method: string,
        input: unknown,
      ): Promise<{ result: unknown } | { error: { code: string; message: string } }>;
    };
  }
}

const reads = [
  'library.status',
  'library.list',
  'library.get',
  'library.batch',
  'library.attachments',
  'library.readAttachment',
] as const;
const writes = ['library.ingest', 'library.update', 'library.importFiles'] as const;

function failure(code: string, message: string) {
  return new OperationError(code as ConstructorParameters<typeof OperationError>[0], message);
}

function httpTransport(): Transport {
  return {
    async call(method, input) {
      const response = await fetch('/operation', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify([method, input]),
      });
      const payload = (await response.json()) as
        | { result: unknown }
        | { error: { code: string; message: string } };
      if ('error' in payload) throw failure(payload.error.code, payload.error.message);
      return payload.result;
    },
    subscribe(listener) {
      const source = new EventSource('/events');
      source.onmessage = () => listener();
      return () => source.close();
    },
  };
}

function electronTransport(): Transport | undefined {
  const bridge = window.scholoomLibraryFixture;
  if (!bridge) return undefined;
  return {
    async call(method, input) {
      const response = await bridge.call(method, input);
      if ('error' in response) throw failure(response.error.code, response.error.message);
      return response.result;
    },
    subscribe(listener) {
      let active = true;
      let pending = false;
      let revision = 0;
      const poll = async () => {
        while (active) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (!active || pending) continue;
          pending = true;
          try {
            const response = await bridge.call('library.status', {});
            if ('error' in response) throw failure(response.error.code, response.error.message);
            const status = response.result as { revision?: number };
            if (status.revision !== revision) {
              revision = status.revision ?? 0;
              listener();
            }
          } catch {
            /* A lost host does not deliver a stale revision. */
          } finally {
            pending = false;
          }
        }
      };
      void poll();
      return () => {
        active = false;
      };
    },
  };
}

const transport = electronTransport() ?? httpTransport();

type Mount = 'a' | 'b';

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [mounts, setMounts] = useState<Record<Mount, boolean>>({ a: true, b: false });
  const [activeSubscriptions, setActiveSubscriptions] = useState(0);
  const channelA = useRef<LibraryChannel | undefined>(undefined);
  const channelB = useRef<LibraryChannel | undefined>(undefined);
  const subscriptions = useRef(new Map<Mount, () => void>());

  const makeChannel = (mount: Mount): LibraryChannel => {
    const read = Object.fromEntries(
      reads.map((method) => [method, (input: unknown) => transport.call(method, input)]),
    ) as unknown as LibraryChannel['reads'];
    const write = Object.fromEntries(
      writes.map((method) => [method, (input: unknown) => transport.call(method, input)]),
    ) as unknown as NonNullable<LibraryChannel['writes']>;
    return {
      reads: read,
      writes: write,
      subscribe(listener) {
        const unsubscribe = transport.subscribe(listener);
        subscriptions.current.set(mount, unsubscribe);
        setActiveSubscriptions(subscriptions.current.size);
        return () => {
          if (subscriptions.current.get(mount) === unsubscribe) subscriptions.current.delete(mount);
          unsubscribe();
          setActiveSubscriptions(subscriptions.current.size);
        };
      },
    };
  };
  channelA.current ??= makeChannel('a');
  channelB.current ??= makeChannel('b');

  useEffect(() => {
    return () => {
      for (const unsubscribe of subscriptions.current.values()) unsubscribe();
      subscriptions.current.clear();
    };
  }, []);

  const mount = (which: Mount) => {
    setMounts((current) => ({ ...current, [which]: !current[which] }));
  };

  return (
    <main className="fixture-shell" data-theme={theme}>
      <nav className="fixture-tools" aria-label="宿主控制">
        <output aria-label="宿主传输">{window.scholoomLibraryFixture ? 'electron' : 'http'}</output>
        <output aria-label="活跃订阅">{activeSubscriptions}</output>
        <button type="button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
          切换主题
        </button>
        <button type="button" onClick={() => mount('a')}>
          {mounts.a ? '卸载视图 A' : '挂载视图 A'}
        </button>
        <button type="button" onClick={() => mount('b')}>
          {mounts.b ? '卸载视图 B' : '挂载视图 B'}
        </button>
      </nav>
      {mounts.a ? (
        <section className="fixture-instance" aria-label="视图 A">
          <LibraryView
            channel={channelA.current as LibraryChannel}
            instanceScope="fixture-window-a"
            theme={theme}
          />
        </section>
      ) : null}
      {mounts.b ? (
        <section className="fixture-instance" aria-label="视图 B">
          <LibraryView
            channel={channelB.current as LibraryChannel}
            instanceScope="fixture-window-b"
            theme={theme}
          />
        </section>
      ) : null}
    </main>
  );
}
