import {
  AgentPanel,
  type AgentPanelBinding,
  type AgentResult,
  type AgentResultCardProps,
} from '@scholoom/agent-ui';
import type { HarnessSnapshot } from '@scholoom/protocol/harness';
import { useEffect, useRef, useState } from 'react';
import { memoryDraft } from './draft.js';

type Snapshot = Pick<
  HarnessSnapshot,
  'messages' | 'artifacts' | 'run' | 'cancelToken' | 'nextBefore'
> & {
  key: string;
  sessionId: string;
};
type Opened = { kind: AgentResult['kind']; name: string; content: string; truncated: boolean };
interface Bridge {
  snapshot(input?: { before?: string; limit?: number }): Promise<Snapshot>;
  send(input: {
    instructionId: string;
    text: string;
  }): Promise<{ instructionId: string } | { error: { code: string; message: string } }>;
  cancel(input: { cancelToken: string }): Promise<void>;
  open(result: AgentResult): Promise<Opened>;
  subscribe(listener: (connected: boolean) => void): () => void;
}

declare global {
  interface Window {
    scholoomAgentPanel?: Bridge;
  }
}

interface HostState {
  draft: ReturnType<typeof memoryDraft>;
  pending: { instructionId: string; text: string } | undefined;
}

const rejected = new Set([
  'invalidRequest',
  'tooLarge',
  'permissionDenied',
  'credentialUnavailable',
  'resourceLimit',
  'contentChanged',
  'notFound',
  'instanceMismatch',
]);

function mergeMessages(before: Snapshot['messages'], recent: Snapshot['messages']) {
  return [...new Map([...before, ...recent].map((item) => [item.id, item])).values()];
}

function withHistory(snapshot: Snapshot, messages: Snapshot['messages'], before?: string) {
  const { nextBefore: _next, ...current } = snapshot;
  return { ...current, messages, ...(before ? { nextBefore: before } : {}) };
}

function ReportCard({ result, open }: AgentResultCardProps) {
  if (result.kind !== 'resource') return null;
  return (
    <article className="artifact-card">
      <span>{result.resource.name}</span>
      <button type="button" className="btn" disabled={!open} onClick={open}>
        在独立页打开报告
      </button>
    </article>
  );
}

function ConnectedPanel({
  bridge,
  host,
  dark,
  show,
}: {
  bridge: Bridge;
  host: HostState;
  dark: boolean;
  show: (result: Opened) => void;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [connection, setConnection] = useState<string>();
  const [online, setOnline] = useState(false);
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    let mounted = true;
    let reading = false;
    let queued = false;
    let disconnected = false;
    const read = () => {
      if (!mounted || disconnected) return;
      if (reading) {
        queued = true;
        return;
      }
      reading = true;
      void bridge
        .snapshot()
        .then(
          (next) => {
            if (!mounted || disconnected) return;
            setSnapshot((previous) => {
              if (previous?.key !== next.key) return next;
              const first = next.messages[0]?.id;
              const overlap = first ? previous.messages.some((item) => item.id === first) : false;
              if (!overlap) return next;
              const merged = mergeMessages(previous.messages, next.messages);
              const retained = merged.slice(-Math.max(previous.messages.length, 100));
              const before =
                retained.length < merged.length ? retained[0]?.id : previous.nextBefore;
              return withHistory(next, retained, before);
            });
            setOnline(true);
            setConnection(undefined);
          },
          (reason: unknown) => {
            if (!mounted) return;
            setOnline(false);
            setConnection(reason instanceof Error ? reason.message : '连接已断开');
          },
        )
        .finally(() => {
          reading = false;
          if (!queued) return;
          queued = false;
          read();
        });
    };
    refresh.current = read;
    const stop = bridge.subscribe((connected) => {
      disconnected = connected === false;
      if (disconnected) {
        setOnline(false);
        setConnection('连接已断开');
      } else read();
    });
    read();
    return () => {
      mounted = false;
      stop();
    };
  }, [bridge]);

  if (!snapshot) return <p role="status">{connection ?? '正在读取会话…'}</p>;
  const before = snapshot.nextBefore;
  const token = snapshot.cancelToken;
  const binding: AgentPanelBinding = {
    key: snapshot.key,
    sessionId: snapshot.sessionId,
    messages: snapshot.messages,
    artifacts: snapshot.artifacts,
    run: snapshot.run,
    draft: host.draft,
    connection,
    send: online
      ? async (text) => {
          if (host.pending && host.pending.text !== text)
            throw new Error('上次发送待确认，请使用原正文核查。');
          const input = host.pending ?? { instructionId: crypto.randomUUID(), text };
          host.pending = input;
          const receipt = await bridge.send(input);
          if ('error' in receipt) {
            if (host.pending === input && rejected.has(receipt.error.code))
              host.pending = undefined;
            throw new Error(receipt.error.message);
          }
          if (receipt.instructionId !== input.instructionId) throw new Error('发送结果待确认。');
          if (host.pending === input) host.pending = undefined;
          refresh.current();
        }
      : undefined,
    cancel:
      online && token
        ? async () => {
            await bridge.cancel({ cancelToken: token });
            refresh.current();
          }
        : undefined,
    loadEarlier:
      online && before
        ? async () => {
            const history = await bridge.snapshot({ before, limit: 50 });
            if (history.key !== snapshot.key) throw new Error('会话已变化。');
            setSnapshot((current) =>
              current?.key === history.key
                ? withHistory(
                    current,
                    mergeMessages(history.messages, current.messages),
                    history.nextBefore,
                  )
                : current,
            );
          }
        : undefined,
    openResult: async (result) => {
      show(await bridge.open(result));
    },
  };
  return (
    <AgentPanel
      binding={binding}
      theme={dark ? 'dark' : 'light'}
      components={{ resultCards: { report: ReportCard, project: ReportCard } }}
    />
  );
}

export function Live({ bridge }: { bridge: Bridge }) {
  const [host] = useState<HostState>(() => ({ draft: memoryDraft(), pending: undefined }));
  const [opened, show] = useState<Opened>();
  const [mounted, setMounted] = useState(true);
  const [dark, setDark] = useState(false);
  return (
    <main>
      <input aria-label="宿主输入" />
      <button type="button" onClick={() => setMounted(!mounted)}>
        {mounted ? '卸载面板' : '重新挂载面板'}
      </button>
      <button type="button" onClick={() => setDark(!dark)}>
        切换主题
      </button>
      <div
        style={{ height: '26rem', width: 'min(100%, 22rem)', display: 'grid', marginBlock: '1rem' }}
      >
        {mounted ? <ConnectedPanel bridge={bridge} host={host} dark={dark} show={show} /> : null}
      </div>
      {opened ? (
        <section aria-label="独立成果视图">
          <h2>{opened.name}</h2>
          <pre>{opened.content}</pre>
        </section>
      ) : null}
    </main>
  );
}
