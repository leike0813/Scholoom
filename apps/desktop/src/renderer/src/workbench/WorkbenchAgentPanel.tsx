import { AgentPanel, type AgentResultCardProps } from '@scholoom/agent-ui';
import type { RefObject } from 'react';
import { useId, useMemo } from 'react';
import { PendingAnalysisSaves } from './AnalysisSave';
import { instructionDraft } from './drafts';
import { GraphRunContent, MessageContent, MessageFacts, MessageFiles } from './MessageContent';
import type { WorkbenchSession } from './session';
import { ExecutionContext, InstructionContextItems } from './shell/InstructionComposer';
import { IconCollapse, IconExternalLink } from './shell/icons';
import { ToolCall, toolActionLabel } from './shell/ToolCall';
import '@scholoom/agent-ui/styles.css';

function ArtifactCard({ result, open }: AgentResultCardProps) {
  if (result.kind !== 'artifact') return null;
  const { artifact } = result;
  return (
    <div className="artifact-card">
      <div className="artifact-card__info">
        <span className="artifact-card__name" title={artifact.path}>
          {artifact.path.split('/').pop() ?? artifact.path}
        </span>
        <span className="artifact-card__path" title={artifact.path}>
          {artifact.location?.path ?? artifact.path}
        </span>
      </div>
      <button
        type="button"
        className="icon-btn icon-btn--sm icon-btn--bordered"
        title="打开成果"
        aria-label={`打开成果 ${artifact.path}`}
        disabled={!open}
        onClick={open}
      >
        <IconExternalLink />
      </button>
      {artifact.location?.state === 'trashed' ? (
        <span className="artifact-card__note">已回收，可在回收站恢复</span>
      ) : null}
    </div>
  );
}

const components = {
  text: MessageContent,
  tool: ToolCall,
  toolLabel: toolActionLabel,
  messageDetails: MessageFacts,
  graph: GraphRunContent,
  resultCards: { artifact: ArtifactCard },
};

export function WorkbenchAgentPanel({
  session,
  expanded,
  setExpanded,
  inputRef,
  expandRef,
}: {
  session: WorkbenchSession;
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  expandRef: RefObject<HTMLButtonElement | null>;
}) {
  const instance = useId();
  const fallbackKey = session.draftKey ?? `workbench:${instance}:unsent`;
  const fallbackDraft = useMemo(() => instructionDraft(fallbackKey), [fallbackKey]);
  const binding = session.agent ?? {
    key: fallbackKey,
    sessionId: '',
    draft: fallbackDraft,
    messages: [],
  };
  const { openMessageFile: openFile, openMessageResource: openResource, analysisSave } = session;
  const context = session.executionContext;
  const title =
    session.activeSessionTitle ??
    session.sessions?.find((item) => item.id === session.activeSessionId)?.title ??
    'Agent 会话';
  return (
    <MessageFiles.Provider
      value={{ documentKey: binding.key, openFile, openResource, analysisSave }}
    >
      <AgentPanel
        binding={{
          ...binding,
          openResult: openFile
            ? async (result) => {
                if (result.kind !== 'artifact') throw new Error('成果类型不可用。');
                await openFile(
                  result.artifact.location?.path ?? result.artifact.path,
                  result.artifact.fileId,
                );
              }
            : undefined,
        }}
        className={expanded ? 'agent-overlay' : 'agent-dock'}
        mode={expanded ? 'full' : 'compact'}
        role={expanded ? 'dialog' : 'region'}
        inputRef={inputRef}
        expand={expanded ? undefined : { triggerRef: expandRef, onClick: () => setExpanded(true) }}
        components={components}
        header={
          <header className="overlay-header">
            <span className="dot dot--ok" aria-hidden="true" />
            <span className="overlay-header__title">{title}</span>
            {context ? (
              <span className="badge badge--accent overlay-header__meta">
                {context.supportsEffort !== false && context.effort
                  ? `${context.model} · ${context.effort}`
                  : context.model}
              </span>
            ) : null}
            <span className="spacer" />
            <span className="kbd" aria-hidden="true">
              Esc
            </span>
            <button
              type="button"
              className="icon-btn icon-btn--sm"
              onClick={() => setExpanded(false)}
              title="收起 (Esc)"
              aria-label="收起会话"
            >
              <IconCollapse />
            </button>
          </header>
        }
        beforeMessages={analysisSave ? <PendingAnalysisSaves port={analysisSave} /> : null}
        beforeInput={<InstructionContextItems />}
        composerControls={(actions) => (
          <ExecutionContext
            compact={!expanded}
            context={context}
            actions={
              <>
                {session.reset ? (
                  <button
                    type="button"
                    className="chip"
                    onClick={() => {
                      session.reset?.();
                      binding.draft.write('');
                    }}
                  >
                    重置示例
                  </button>
                ) : null}
                {actions}
              </>
            }
          />
        )}
      />
    </MessageFiles.Provider>
  );
}
