import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  type TextMessagePartComponent,
  ThreadPrimitive,
  type ToolCallMessagePartComponent,
  useAuiState,
  useExternalStoreRuntime,
} from '@assistant-ui/react';
import type { Message, Run } from '@scholoom/protocol/harness';
import type { Artifact } from '@scholoom/protocol/projects';
import {
  type ComponentType,
  createContext,
  type FormEvent,
  type ReactNode,
  type Ref,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { AgentPanelBinding, AgentResult } from './binding.js';
import {
  artifactStateLabel,
  graphPrompt,
  graphResults,
  graphStateLabel,
  toolCallView,
  toolStateDot,
  toolStateLabel,
  toThreadMessages,
} from './projection.js';

export interface AgentResultCardProps {
  result: AgentResult;
  open?: (() => void) | undefined;
}

export interface AgentPanelProps {
  binding: AgentPanelBinding;
  mode?: 'full' | 'compact' | undefined;
  theme?: 'light' | 'dark' | undefined;
  className?: string | undefined;
  role?: 'region' | 'dialog' | undefined;
  title?: string | undefined;
  header?: ReactNode;
  beforeMessages?: ReactNode;
  beforeInput?: ReactNode;
  composerControls?: ((actions: ReactNode) => ReactNode) | undefined;
  inputRef?: Ref<HTMLTextAreaElement> | undefined;
  expand?: { triggerRef: Ref<HTMLButtonElement>; onClick: () => void } | undefined;
  components?:
    | {
        text?: TextMessagePartComponent;
        tool?: ToolCallMessagePartComponent;
        toolLabel?: ((name: string) => string) | undefined;
        messageDetails?: ComponentType;
        graph?: ComponentType<{ run: Run }>;
        resultCards?: Partial<Record<string, ComponentType<AgentResultCardProps>>>;
      }
    | undefined;
}

const Presentation = createContext<Pick<AgentPanelProps, 'components' | 'binding'> | null>(null);
const noRuntimeSend = async () => {
  throw new Error('Use the bound instruction composer.');
};
const noArtifacts: readonly Artifact[] = [];

function DefaultText({ text }: { text: string }) {
  return <span>{text}</span>;
}

function ToolLine({ name, state }: { name: string; state: Message['state'] }) {
  const label = toolStateLabel(state);
  return (
    <span className="tool-line">
      <span className={toolStateDot(state)} role="img" aria-label={label} />
      <span>{name}</span>
      <span className="tool-line__state">{label}</span>
    </span>
  );
}

const DefaultTool: ToolCallMessagePartComponent = (part) => {
  const view = toolCallView(part);
  return <ToolLine name={view.name} state={view.state} />;
};

function ResultCard({ result }: { result: AgentResult }) {
  const presentation = useContext(Presentation);
  const openResult = presentation?.binding.openResult;
  const [error, setError] = useState('');
  const resource = result.kind === 'resource' ? result.resource : undefined;
  const artifact = result.kind === 'artifact' ? result.artifact : undefined;
  const reason =
    resource?.unavailableReason ??
    (resource?.capabilities.read === false ? '当前无权读取成果。' : undefined) ??
    (artifact?.location && artifact.location.state !== 'present' ? '成果不可用。' : undefined);
  const cards = presentation?.components?.resultCards;
  const role = result.kind === 'resource' ? result.role : undefined;
  const Custom =
    (role && cards && Object.hasOwn(cards, role) ? cards[role] : undefined) ??
    cards?.[resource?.ref.source ?? 'artifact'];
  const name = resource?.name ?? artifact?.path ?? '成果';
  const open =
    openResult && !reason
      ? () => {
          setError('');
          void Promise.resolve()
            .then(() => openResult(result))
            .catch((reason: unknown) =>
              setError(reason instanceof Error ? reason.message : '成果打开失败。'),
            );
        }
      : undefined;
  return (
    <>
      {Custom ? (
        <Custom result={result} open={open} />
      ) : (
        <div className="artifact-card">
          <div className="artifact-card__info">
            <span className="artifact-card__name">{name}</span>
            <span>{artifact ? artifactStateLabel(artifact) : null}</span>
          </div>
          <button
            type="button"
            className="btn"
            aria-label={`打开成果 ${name}`}
            disabled={!open}
            onClick={open}
          >
            打开成果
          </button>
        </div>
      )}
      {reason || !openResult ? <p>{reason ?? '此处无法打开成果。'}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </>
  );
}

function GraphProgress({ run }: { run: Run }) {
  const prompt = graphPrompt(run);
  const failure =
    run.error ??
    (run.graphProgress?.kind === 'graph.failed' ? run.graphProgress.error.message : undefined);
  const rows = graphResults(run);
  const [page, setPage] = useState(0);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / 25) - 1));
  return (
    <section className="agent-progress" aria-label="研究进展">
      <strong>研究进展 · {graphStateLabel(run)}</strong>
      {prompt ? <p>{prompt}</p> : null}
      {failure ? <p role="alert">{failure}</p> : null}
      {rows
        .slice(currentPage * 25, (currentPage + 1) * 25)
        .map(({ role, result, creation }, index) => {
          const resource =
            result?.resource ??
            (creation && 'resource' in creation ? creation.resource : undefined);
          return resource ? (
            <ResultCard
              key={JSON.stringify([role, resource.ref, resource.basis, index])}
              result={{ kind: 'resource', resource, role }}
            />
          ) : creation ? (
            <p key={creation.operationId}>
              {'error' in creation ? creation.error.message : '成果待确认'}
            </p>
          ) : null;
        })}
      {rows.length > 25 ? (
        <div className="composer-actions">
          <button
            type="button"
            className="btn"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            上一页成果
          </button>
          <button
            type="button"
            className="btn"
            disabled={(currentPage + 1) * 25 >= rows.length}
            onClick={() => setPage(currentPage + 1)}
          >
            下一页成果
          </button>
        </div>
      ) : null}
    </section>
  );
}

function TurnSeparator() {
  const seconds = useAuiState((state) => {
    const messages = state.thread.messages;
    const index = messages.findIndex((item) => item.id === state.message.id);
    const current = messages[index];
    if (!current || (messages[index + 1] && messages[index + 1]?.role !== 'user')) return null;
    if ('status' in current && current.status?.type === 'running') return null;
    const source = current.metadata.custom.source as Message | undefined;
    if (source?.role !== 'assistant') return -1;
    for (let i = index; i >= 0; i--) {
      const item = messages[i];
      if (item?.role === 'user') {
        const elapsed = current.createdAt.getTime() - item.createdAt.getTime();
        return elapsed >= 1000 ? Math.round(elapsed / 1000) : -1;
      }
    }
    return -1;
  });
  return seconds === null ? null : (
    <div className="turn-separator">{seconds >= 0 ? `本轮用时 ${seconds} 秒` : null}</div>
  );
}

function TranscriptMessage() {
  const { components } = useContext(Presentation) ?? {};
  const { role, metadata } = useAuiState((state) => state.message);
  const graph = metadata.custom.graphRun as Run | undefined;
  const artifacts = (metadata.custom.artifacts as readonly Artifact[] | undefined) ?? noArtifacts;
  const Details = components?.messageDetails;
  const Graph = components?.graph ?? GraphProgress;
  return (
    <>
      <MessagePrimitive.Root asChild>
        <article
          className={`thread-msg thread-msg--${role}`}
          aria-label={graph ? '科研流程进展' : role === 'user' ? '用户消息' : 'Agent 回复'}
        >
          {graph ? (
            <Graph run={graph} />
          ) : (
            <>
              <MessagePrimitive.Parts
                components={{
                  Text: components?.text ?? DefaultText,
                  tools: { Fallback: components?.tool ?? DefaultTool },
                }}
              />
              {Details ? <Details /> : null}
              {artifacts.length ? (
                <section className="agent-results" aria-label="本轮成果">
                  <h3>本轮成果</h3>
                  {artifacts.map((artifact) => (
                    <ResultCard
                      key={artifact.fileId ?? artifact.path}
                      result={{ kind: 'artifact', artifact }}
                    />
                  ))}
                </section>
              ) : null}
            </>
          )}
        </article>
      </MessagePrimitive.Root>
      {!graph && role === 'assistant' ? <TurnSeparator /> : null}
    </>
  );
}

function CompactPreview({ binding, components, expand }: AgentPanelProps) {
  const summaryId = useId();
  const run = binding.run?.sessionId === binding.sessionId ? binding.run : undefined;
  const graph = run?.graph ? run : undefined;
  let turnId = run?.id;
  let instruction: Message | undefined;
  let tool: Message | undefined;
  let reply: Message | undefined;
  if (!graph)
    for (let index = binding.messages.length - 1; index >= 0 && (!tool || !reply); index--) {
      const message = binding.messages[index];
      if (!message || message.origin === 'agent' || message.sessionId !== binding.sessionId)
        continue;
      if (message.role === 'user') {
        instruction = message;
        break;
      }
      const messageRun = message.runId ?? message.tool?.runId;
      turnId ??= messageRun;
      if (messageRun && turnId !== messageRun) continue;
      if (!tool && message.role === 'tool') tool = message;
      if (!reply && message.role === 'assistant' && message.text.trim()) reply = message;
    }
  const name = tool?.tool?.name ?? '项目工具';
  const expandHint = expand ? (
    <span className="dock-expand-hint" aria-hidden="true">
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9.5 2.5h4v4M13.5 2.5 8.8 7.2M6.5 13.5h-4v-4M2.5 13.5l4.7-4.7" />
      </svg>
    </span>
  ) : null;
  const content = graph ? (
    <>
      <div className="dock-tool-bar">
        <span className="tool-line">
          <span className="dot dot--run" aria-hidden="true" />
          <span className="tool-line__text">
            科研流程 · {graphStateLabel(graph)} · 已记录成果及操作 {graphResults(graph).length} 项
          </span>
        </span>
        {expandHint}
      </div>
      <span className="dock-agent-msg">
        <span className="dock-agent-msg__tail" id={summaryId}>
          {graphPrompt(graph) ??
            graph.error ??
            (graph.graphProgress?.kind === 'graph.failed'
              ? graph.graphProgress.error.message
              : null)}
        </span>
      </span>
    </>
  ) : (
    <>
      <div className="dock-tool-bar">
        {tool ? (
          <ToolLine name={components?.toolLabel?.(name) ?? name} state={tool.state} />
        ) : (
          <span className="tool-line">
            <span
              className={
                run?.error
                  ? 'dot dot--err'
                  : run && ['queued', 'running', 'cancelling'].includes(run.state)
                    ? 'dot dot--run'
                    : 'dot dot--idle'
              }
              aria-hidden="true"
            />
            <span className="tool-line__text">
              {run
                ? graphStateLabel(run)
                : reply
                  ? '最新回复'
                  : instruction
                    ? '指令已记录'
                    : '会话预览'}
            </span>
          </span>
        )}
        {expandHint}
      </div>
      {run?.error || reply ? (
        <span className="dock-agent-msg">
          <span className="dock-agent-msg__tail">{run?.error ?? reply?.text}</span>
        </span>
      ) : (
        <span className="empty-hint">
          {run ? graphStateLabel(run) : instruction ? '指令已记录' : '暂无会话进展'}
        </span>
      )}
    </>
  );
  return expand ? (
    <button
      type="button"
      className="dock-transcript"
      ref={expand.triggerRef}
      onClick={expand.onClick}
      aria-label="展开 Agent 会话"
      aria-describedby={graph ? summaryId : undefined}
    >
      {content}
    </button>
  ) : (
    <div className="dock-transcript">{content}</div>
  );
}

function Composer({ binding, mode, inputRef, beforeInput, composerControls }: AgentPanelProps) {
  const { draft, send, sendWithoutText, cancel, connection, run, inputDisabled } = binding;
  const text = useSyncExternalStore(draft.subscribe, draft.read);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState('');
  const submitDraft = text.trim() ? send && (() => send(text)) : sendWithoutText;
  const action = inputDisabled ? undefined : submitDraft;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current || !action) return;
    const version = draft.version();
    busy.current = true;
    setPending(true);
    setError('');
    try {
      await action();
      if (text.trim() && version === draft.version()) draft.write('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '发送结果待确认。');
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  const actions = (
    <>
      {cancel ? (
        <button
          type="button"
          className="btn"
          disabled={cancelling}
          onClick={() => {
            setError('');
            setCancelling(true);
            void cancel()
              .catch((reason: unknown) =>
                setError(reason instanceof Error ? reason.message : '取消执行失败。'),
              )
              .finally(() => setCancelling(false));
          }}
        >
          取消执行
        </button>
      ) : null}
      <button
        type="submit"
        className="send-btn"
        aria-label="发送指令"
        title="发送指令（Ctrl / ⌘ + Enter）"
        aria-keyshortcuts="Control+Enter Meta+Enter"
        disabled={!action || pending}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="M8 13V3m-4 4 4-4 4 4" />
        </svg>
      </button>
    </>
  );
  return (
    <form className={mode === 'compact' ? 'dock-composer' : 'composer-box'} onSubmit={submit}>
      {beforeInput}
      {connection ? <span role="status">{connection}</span> : null}
      {run && run.sessionId === binding.sessionId && !run.graph && !composerControls ? (
        <span role="status">{graphStateLabel(run)}</span>
      ) : null}
      <textarea
        ref={inputRef}
        className="composer-input"
        disabled={inputDisabled}
        rows={mode === 'compact' ? 2 : 3}
        aria-label="研究指令"
        placeholder={mode === 'compact' ? '输入研究指令…' : '继续这个研究任务…'}
        value={text}
        onChange={(event) => draft.write(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (
            event.key !== 'Enter' ||
            !(event.ctrlKey || event.metaKey) ||
            event.shiftKey ||
            event.nativeEvent.isComposing
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          if (action && !pending) event.currentTarget.form?.requestSubmit();
        }}
      />
      {composerControls ? (
        composerControls(actions)
      ) : (
        <div className="composer-actions">{actions}</div>
      )}
      {error ? (
        <p className="agent-panel-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function AgentPanel(props: AgentPanelProps) {
  return <BoundPanel key={props.binding.key} {...props} />;
}

function BoundPanel(props: AgentPanelProps) {
  const { binding, components, mode = 'full', title = 'Agent 会话' } = props;
  const { sessionId, messages, artifacts, run, loadEarlier } = binding;
  const thread = useMemo(
    () =>
      toThreadMessages(
        messages.filter((message) => message.sessionId === sessionId),
        artifacts ?? noArtifacts,
        { run, sessionId },
      ),
    [messages, artifacts, run, sessionId],
  );
  const runtime = useExternalStoreRuntime({
    messages: thread,
    onNew: noRuntimeSend,
    convertMessage: (item) => item,
  });
  const [historyError, setHistoryError] = useState('');
  const [loading, setLoading] = useState(false);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Presentation.Provider value={{ components, binding }}>
        <ThreadPrimitive.Root
          className={`scholoom-agent-panel${props.className ? ` ${props.className}` : ''}`}
          role={props.role ?? 'region'}
          aria-label={title}
          data-agent-mode={mode}
          data-agent-theme={props.theme}
        >
          {mode === 'compact' ? (
            <CompactPreview {...props} />
          ) : (
            <>
              {props.header}
              <ThreadPrimitive.Viewport className="overlay-messages" aria-live="polite">
                {props.beforeMessages}
                {loadEarlier ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={loading}
                    onClick={() => {
                      setLoading(true);
                      setHistoryError('');
                      void loadEarlier()
                        .catch((reason: unknown) =>
                          setHistoryError(
                            reason instanceof Error ? reason.message : '读取历史消息失败。',
                          ),
                        )
                        .finally(() => setLoading(false));
                    }}
                  >
                    更早消息
                  </button>
                ) : null}
                {historyError ? <p role="alert">{historyError}</p> : null}
                {thread.length ? (
                  <ThreadPrimitive.Messages
                    components={{
                      UserMessage: TranscriptMessage,
                      AssistantMessage: TranscriptMessage,
                    }}
                  />
                ) : (
                  <p className="empty-hint">暂无消息</p>
                )}
              </ThreadPrimitive.Viewport>
            </>
          )}
          <div className={mode === 'compact' ? 'agent-compact-composer' : 'overlay-composer'}>
            <Composer {...props} />
          </div>
        </ThreadPrimitive.Root>
      </Presentation.Provider>
    </AssistantRuntimeProvider>
  );
}
