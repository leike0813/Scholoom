import type { ThreadMessageLike } from '@assistant-ui/react';
import { ComposerPrimitive } from '@assistant-ui/react';
import type { Run } from '@scholoom/protocol';
import {
  graphPrompt,
  graphResults,
  graphStateLabel,
  type ToolCallView,
  toolCallView,
  toolStateDot,
  toolStateLabel,
} from '../projection';
import type { WorkbenchSession } from '../session';
import {
  ExecutionContext,
  InstructionContextItems,
  InstructionInput,
  InstructionSend,
} from './InstructionComposer';
import { toolActionLabel } from './ToolCall';

interface DockPreview {
  tool: ToolCallView | undefined;
  agentText: string | undefined;
  graph: Run | undefined;
}

/** 从消息流尾部提取 dock 投影：最新一条 tool 消息与最新一条 agent 消息。 */
function readDockPreview(messages: readonly ThreadMessageLike[]): DockPreview {
  let tool: ToolCallView | undefined;
  let agentText: string | undefined;

  for (
    let i = messages.length - 1;
    i >= 0 && (tool === undefined || agentText === undefined);
    i--
  ) {
    const message = messages[i];
    if (message === undefined) continue;
    if (message.metadata?.custom?.graphRun) {
      return {
        tool: undefined,
        agentText: undefined,
        graph: message.metadata.custom.graphRun as Run,
      };
    }
    const parts =
      typeof message.content === 'string'
        ? ([{ type: 'text', text: message.content }] as const)
        : message.content;
    if (tool === undefined) {
      const part = parts.find((item) => item.type === 'tool-call');
      if (part?.type === 'tool-call') tool = toolCallView(part);
    }
    if (agentText === undefined && message.role === 'assistant') {
      const text = parts
        .filter((part) => part.type === 'text')
        .map((part) => ('text' in part ? part.text : ''))
        .join('\n')
        .trim();
      agentText = text.length > 0 ? text : undefined;
    }
  }
  return { tool, agentText, graph: undefined };
}

export interface AgentDockProps {
  messages: readonly ThreadMessageLike[];
  context: WorkbenchSession['executionContext'];
  reset?: (() => void) | undefined;
  onExpand: () => void;
  cancel?: (() => void) | undefined;
}

/** 折叠态 Agent 面板：tool 消息固定顶部，agent 消息截头留尾，右侧精简 composer。 */
export function AgentDock({ messages, context, reset, onExpand, cancel }: AgentDockProps) {
  const preview = readDockPreview(messages);
  const tool = preview.tool;
  const graph = preview.graph;

  return (
    <div className="agent-dock">
      <button
        type="button"
        className="dock-transcript"
        id="dock-transcript"
        onClick={onExpand}
        title="点击展开会话"
        aria-label="展开 Agent 会话"
        aria-describedby={graph ? 'dock-graph-summary' : undefined}
      >
        {graph ? (
          <>
            <span className="tool-line">
              科研流程 · {graphStateLabel(graph)} · 已记录成果及操作 {graphResults(graph).length} 项
            </span>
            <span className="dock-agent-msg__tail message-user-text" id="dock-graph-summary">
              {(graphPrompt(graph) ?? graph.error ?? '展开查看当前科研流程及成果。').slice(0, 160)}
            </span>
          </>
        ) : (
          <>
            {tool !== undefined ? (
              <span className="tool-line">
                <span
                  className={toolStateDot(tool.state)}
                  role="img"
                  aria-label={toolStateLabel(tool.state)}
                />
                <span>{toolActionLabel(tool.name)}</span>
                <span className="tool-line__state">{toolStateLabel(tool.state)}</span>
              </span>
            ) : null}
            {preview.agentText !== undefined ? (
              <span className="dock-agent-msg">
                <span className="dock-agent-msg__tail">{preview.agentText}</span>
              </span>
            ) : null}
            {tool === undefined && preview.agentText === undefined ? (
              <span className="empty-hint">暂无会话进展，点击展开完整会话</span>
            ) : null}
          </>
        )}
      </button>
      <ComposerPrimitive.Root className="dock-composer">
        <InstructionContextItems />
        <InstructionInput
          className="composer-input"
          placeholder="输入研究指令…"
          aria-label="研究指令"
          minRows={2}
          maxRows={4}
          submitMode="ctrlEnter"
        />
        <ExecutionContext
          compact
          context={context}
          actions={
            <>
              {reset ? (
                <button type="button" className="chip" onClick={reset}>
                  重置示例
                </button>
              ) : null}
              {cancel ? (
                <button type="button" className="btn" onClick={cancel}>
                  取消执行
                </button>
              ) : null}
              <InstructionSend />
            </>
          }
        />
      </ComposerPrimitive.Root>
    </div>
  );
}
