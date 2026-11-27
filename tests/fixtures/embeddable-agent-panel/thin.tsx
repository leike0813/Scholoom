import { AgentPanel, type AgentPanelBinding, type AgentResultCardProps } from '@scholoom/agent-ui';
import type { Message, Run } from '@scholoom/protocol/harness';
import { useState } from 'react';
import { memoryDraft } from './draft.js';

const drafts = { a: memoryDraft(), b: memoryDraft() };
const message = (
  sessionId: string,
  text: string,
  role: Message['role'] = 'assistant',
): Message => ({
  id: text,
  sessionId,
  text,
  role,
  createdAt: new Date().toISOString(),
  materials: [],
  state: role === 'tool' ? 'error' : 'complete',
});
const messages = {
  a: [message('a', '会话 A 的回复'), message('a', '工具失败', 'tool')],
  b: [message('b', '会话 B 的回复')],
};
const waiting = {
  id: 'run-b',
  sessionId: 'b',
  state: 'waiting',
  attempt: 1,
  graph: {
    graphId: 'fixture',
    version: '1',
    stateFormatVersion: '1',
    config: {},
    checkpointRef: 'checkpoint',
    wait: {
      attemptId: 'attempt',
      waitId: 'wait',
      nodeKey: 'check',
      inputSchemaRef: 'answer',
      prompt: '采用哪份样本？',
      checkpointRef: 'checkpoint',
    },
  },
} satisfies Run;
let acknowledge: (() => void) | undefined;

function Artifact({ result, open }: AgentResultCardProps) {
  if (result.kind !== 'artifact') return null;
  return (
    <button type="button" onClick={open}>
      查看 {result.artifact.path}
    </button>
  );
}

export function Thin() {
  const [session, select] = useState<'a' | 'b'>('a');
  const [sent, record] = useState('');
  const [opened, show] = useState('');
  const [mount, setMount] = useState(true);
  const [online, setOnline] = useState(false);
  const [dark, setDark] = useState(false);
  const [earlier, setEarlier] = useState(false);
  const [empty, setEmpty] = useState(true);
  const binding: AgentPanelBinding = {
    key: session,
    sessionId: session,
    draft: drafts[session],
    messages:
      earlier && session === 'a' ? [message('a', '较早消息'), ...messages.a] : messages[session],
    ...(session === 'a'
      ? {
          artifacts: [{ runId: 'run-a', state: 'linked', path: 'report.md' }],
          messages: (earlier ? [message('a', '较早消息'), ...messages.a] : messages.a).map(
            (item) => ({ ...item, runId: 'run-a' }),
          ),
        }
      : { run: waiting }),
    connection: online ? undefined : '连接已断开',
    send: online
      ? async (text) => {
          record(`${session} / ${text}`);
          if (session === 'a')
            await new Promise<void>((resolve) => {
              acknowledge = resolve;
            });
        }
      : undefined,
    loadEarlier: !earlier && session === 'a' ? async () => setEarlier(true) : undefined,
    openResult: async (result) => {
      if (!online) throw new Error('当前无权打开成果。');
      if (result.kind === 'artifact') show(`${session} / ${result.artifact.path}`);
    },
  };
  return (
    <>
      <input aria-label="宿主输入" />
      <button type="button" onClick={() => setOnline(!online)}>
        切换连接
      </button>
      <button type="button" onClick={() => setMount(!mount)}>
        切换挂载
      </button>
      <button type="button" onClick={() => select(session === 'a' ? 'b' : 'a')}>
        切换会话
      </button>
      <button type="button" onClick={() => acknowledge?.()}>
        确认 A 的发送
      </button>
      <button type="button" onClick={() => setDark(!dark)}>
        切换主题
      </button>
      <output aria-label="发送记录">{sent}</output>
      <output aria-label="资源视图">{opened}</output>
      {mount ? (
        <div
          style={{
            height: '24rem',
            width: 'min(100%, 20rem)',
            display: 'grid',
            marginBlock: '1rem',
          }}
        >
          <AgentPanel
            binding={empty ? { ...binding, messages: [] } : binding}
            theme={dark ? 'dark' : 'light'}
            components={{ resultCards: { artifact: Artifact } }}
          />
        </div>
      ) : null}
      <button type="button" onClick={() => setEmpty(false)}>
        恢复消息
      </button>
      <button type="button" onClick={() => show(String(drafts[session].subscribers()))}>
        检查监听
      </button>
    </>
  );
}
