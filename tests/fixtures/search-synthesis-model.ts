import assert from 'node:assert/strict';
import type { FulltextOutputs } from '../../packages/protocol/dist/library-fulltext.js';
import type { ResourceEvidence } from '../../packages/protocol/dist/resources.js';
import type { ModelServer, ModelServerOptions } from '../model-server.js';

export function modelToolCalls(model: ModelServer): string[] {
  return model.requests.flatMap((body) =>
    (body.messages as Array<{ content?: unknown }>).flatMap((message) =>
      Array.isArray(message.content)
        ? message.content
            .filter((block) => block.type === 'tool_use')
            .map((block) => String(block.name))
        : [],
    ),
  );
}

/** Decode only actual tool replies sent to the external model boundary. */
export function modelToolResult(
  body: Record<string, unknown>,
  name: string,
  index?: number,
): unknown {
  const ids = new Set<string>();
  let result: unknown;
  for (const message of (body.messages ?? []) as Array<{ content?: unknown }>) {
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type === 'tool_use' && block.name === name) ids.add(block.id);
      if (block.type !== 'tool_result' || !ids.has(block.tool_use_id)) continue;
      const text =
        typeof block.content === 'string'
          ? block.content
          : block.content?.find((item: { type: string }) => item.type === 'text')?.text;
      if (typeof text === 'string') {
        try {
          result = JSON.parse(text);
          if (index === 0) return result;
          if (index !== undefined) index--;
        } catch {
          // Non-JSON output is not a material or content receipt.
        }
      }
    }
  }
  return index === undefined ? result : undefined;
}

export function searchedEvidence(body: Record<string, unknown>): ResourceEvidence[] {
  const result = modelToolResult(body, 'library_searchFulltext') as
    | FulltextOutputs['library.searchFulltext']
    | undefined;
  const materials: ResourceEvidence[] = [];
  for (const group of result?.groups ?? [])
    for (const { ref, basis } of group.hits)
      if (
        !materials.some(
          (item) => JSON.stringify(item.ref) === JSON.stringify(ref) && item.basis === basis,
        )
      )
        materials.push({ ref, basis });
  return materials;
}

/** Script only the synthetic model; all tool results and resource reads remain real. */
export function searchSynthesisResponse(options: {
  model: () => ModelServer;
  libraryId: () => string;
  marker: string;
  version?: '1' | '2';
  beforeHandoff?: (materials: ResourceEvidence[]) => Promise<void>;
  skipBody?: boolean;
}): NonNullable<ModelServerOptions['respond']> {
  let sources: ResourceEvidence[] = [];
  let turns = 0;
  let handoffChecked = false;
  return async ({ calls }) => {
    const body = options.model().requests.at(-1)!;
    const tools = (body.tools as Array<{ name: string }>).map((item) => item.name);
    if (!tools.includes('submit_literature_synthesis')) {
      if (!calls.includes('library_searchFulltext'))
        return {
          tool: {
            name: 'library_searchFulltext',
            input: {
              libraryId: options.libraryId(),
              definition: { version: 1, text: options.marker, kinds: ['note', 'attachment'] },
            },
          },
        };
      sources = searchedEvidence(body);
      if (!sources.length)
        return { text: '当前已准备正文没有命中，覆盖仍有缺口，请明确是否准备材料。' };
      if (!calls.includes('discover_research_workflows'))
        return { tool: { name: 'discover_research_workflows', input: {} } };
      if (!calls.includes('load_research_workflow'))
        return {
          tool: {
            name: 'load_research_workflow',
            input: {
              graphId: 'scholoom.project-literature-synthesis',
              version: options.version ?? '1',
            },
          },
        };
      if (!calls.includes('start_research_workflow')) {
        if (!handoffChecked) {
          handoffChecked = true;
          await options.beforeHandoff?.(sources);
        }
        return {
          tool: {
            name: 'start_research_workflow',
            input: {
              graphId: 'scholoom.project-literature-synthesis',
              version: options.version ?? '1',
              config: {
                question: '比较样本42与17，说明相同条件、单样本限制及下一步。',
                reportTarget: { kind: 'create', path: 'report.md' },
                processTarget: { kind: 'create', path: 'process.md' },
                requireIndependentReview: false,
              },
              materials: sources,
              text: '比较实际搜索取得的样本，只依据真实读取正文保存结果。',
            },
          },
        };
      }
      return { text: '已核查原工作请求。' };
    }
    const readCount = calls.filter((name) => name === 'read_context_resource').length;
    if (!options.skipBody && readCount < sources.length) {
      const source = sources[readCount]!;
      return {
        tool: {
          name: 'read_context_resource',
          input: { ...source, encoding: 'utf8', limit: 4096 },
        },
      };
    }
    if (!options.skipBody) {
      const read = modelToolResult(body, 'read_context_resource') as { data?: string };
      assert(read?.data?.includes(options.marker), 'Synthetic answer requires a real body receipt');
    }
    turns++;
    return {
      tool: {
        name: 'submit_literature_synthesis',
        input: {
          process:
            turns === 1
              ? '已按原引用读取样本，比较条件相同；各n=1。'
              : '42与17差值25；单样本不能推广，下一步独立复验。',
          ...(turns === 2
            ? { report: '# 合成比较\n42与17相差25，条件相同，各n=1，不能推广；下一步独立复验。' }
            : {}),
          next: turns === 1 ? 'synthesize' : turns === 2 ? 'review' : 'deliver',
        },
      },
    };
  };
}
