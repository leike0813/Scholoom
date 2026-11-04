import type { ResourceEvidence } from '../../packages/protocol/dist/resources.js';
import type { ModelServer, ModelServerOptions } from '../model-server.js';

export type WorkflowRequest = {
  graphId: string;
  version: string;
  config: Record<string, unknown>;
  materials: ResourceEvidence[];
  text: string;
};

export function requestedToolNames(model: ModelServer): Set<string> {
  const tools = model.requests.at(-1)?.tools;
  if (!Array.isArray(tools)) return new Set();
  return new Set(
    tools.flatMap((tool) =>
      tool && typeof tool === 'object' && 'name' in tool && typeof tool.name === 'string'
        ? [tool.name]
        : [],
    ),
  );
}

/** Exercises the ordinary Agent discovery and handoff without replacing the host or worker. */
export function workflowHandoff(
  request: () => WorkflowRequest,
): NonNullable<ModelServerOptions['respond']> {
  return ({ calls }) => {
    if (!calls.includes('discover_research_workflows'))
      return { tool: { name: 'discover_research_workflows', input: {} } };
    if (!calls.includes('load_research_workflow')) {
      const workflow = request();
      return {
        tool: {
          name: 'load_research_workflow',
          input: { graphId: workflow.graphId, version: workflow.version },
        },
      };
    }
    if (!calls.includes('start_research_workflow'))
      return { tool: { name: 'start_research_workflow', input: request() } };
    return { text: '已安排研究，后续结果会继续保存在项目里。' };
  };
}
