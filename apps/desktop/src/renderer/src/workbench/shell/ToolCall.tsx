import type { ToolCallMessagePartProps } from '@assistant-ui/react';
import { toolCallView, toolStateDot, toolStateLabel } from '@scholoom/agent-ui';
import { useState } from 'react';
import { DelegationCall } from './DelegationCall';

const actionLabels: Record<string, string> = {
  read_file: '读取文件',
  write_file: '写入文件',
  edit_file: '修订文件',
  read_context_resource: '读取材料',
  read_context_document: '阅读文献',
  read_workbench_context: '查看工作台材料',
  invoke_research_capability: '执行科研方法',
  discover_research_methods: '查找科研方法',
  load_research_method: '了解科研方法',
  discover_research_workflows: '查找研究方法',
  load_research_workflow: '了解研究方法',
  start_research_workflow: '开始研究工作',
  read_research_workflow_calls: '查看研究进展',
  delegate_agent: '委派研究任务',
  read_instructions: '读取研究要求',
  read_research_attempts: '查看研究记录',
  read_work_domain: '查看研究领域',
};

/** 工具记录只展示研究操作；背面保留原始调用供诊断。 */
export const toolActionLabel = (name: string) => actionLabels[name] ?? '执行操作';

/** overlay 工具记录：非委派操作只显示摘要，委派记录展开显示真实研究详情。 */
export function ToolCall(props: ToolCallMessagePartProps) {
  const view = toolCallView(props);
  const action = toolActionLabel(view.name);
  const label = toolStateLabel(view.state);
  const [expanded, setExpanded] = useState(false);
  const summary = (
    <>
      <span className={toolStateDot(view.state)} role="img" aria-label={label} />
      <span>{action}</span>
      <span className="tool-call__state">{label}</span>
    </>
  );

  if (!view.delegationId) {
    return <div className="tool-line">{summary}</div>;
  }

  return (
    <details className="tool-call" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="tool-call__summary">{summary}</summary>
      <div className="tool-call__body">
        {expanded ? <DelegationCall delegationId={view.delegationId} /> : null}
      </div>
    </details>
  );
}
