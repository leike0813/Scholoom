import {
  diagramLimits,
  isMermaidLanguage,
  readDiagramCell,
  renderDiagram,
} from '@scholoom/editor/diagrams';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

/** 预览展示树：只保留渲染需要的字段，可直接结构化克隆。 */
export interface PreviewNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: PreviewNode[];
  position?: PreviewPosition | undefined;
}

/** 原文位置：围栏是否闭合要靠行号回到原文核对。 */
export interface PreviewPosition {
  start: { line: number; column: number; offset?: number | undefined };
  end: { line: number; column: number; offset?: number | undefined };
}

export interface PreviewRequest {
  id: number;
  content: string;
}

export type PreviewResponse = { id: number; tree: PreviewNode } | { id: number; error: string };

/** 标题锚点：与 GitHub 风格接近的 slug，重复标题按出现顺序加序号。 */
function headingId(text: string, seen: Map<string, number>): string {
  const base =
    text
      .trim()
      .toLowerCase()
      .replace(/\s+/gu, '-')
      .replace(/[^\p{L}\p{N}-]+/gu, '') || 'section';
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}

function textOf(node: PreviewNode): string {
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(textOf).join('');
}

/** 原始 HTML 只作为可见文本保留，绝不进入 HTML 渲染通道。 */
function prepare(node: PreviewNode, seen: Map<string, number>): PreviewNode {
  if (node.type === 'raw') return { type: 'text', value: node.value ?? '' };
  if (node.children) node.children = node.children.map((child) => prepare(child, seen));
  if (node.type === 'element' && /^h[1-6]$/.test(node.tagName ?? '')) {
    node.properties = { ...node.properties, id: headingId(textOf(node), seen) };
  }
  return node;
}

function headingIds() {
  return (tree: PreviewNode) => {
    prepare(tree, new Map());
  };
}

const pipeline = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  // allowDangerousHtml 只是保留 raw 节点，headingIds 紧接着转成文本；没有 rehype-raw。
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(headingIds)
  .use(rehypeKatex, { trust: false, maxExpand: 1000 });

const encoder = new TextEncoder();

interface DiagramCandidate {
  /** 承载围栏的 pre 元素，就地替换为图示节点。 */
  block: PreviewNode;
  /** 围栏内的 Mermaid 原文，供渲染与复制使用。 */
  source: string;
}

type RenderedDiagram = Awaited<ReturnType<typeof renderDiagram>>;

/** 代码块的语言标记：```mermaid 与 ```{mermaid} 都落在 className 上。 */
function languageOf(code: PreviewNode): string | undefined {
  const className = code.properties?.className;
  const names = Array.isArray(className)
    ? className.map((name) => String(name))
    : typeof className === 'string'
      ? [className]
      : [];
  for (const name of names) {
    if (name.startsWith('language-')) return name.slice('language-'.length);
  }
  return undefined;
}

/** 围栏闭合判断：结束行必须是同字符且不短于起始行的闭合定界。 */
function fenceClosed(code: PreviewNode, lines: string[]): boolean {
  const start = code.position?.start.line;
  const end = code.position?.end.line;
  if (!start || !end) return false;
  const open = /(`{3,}|~{3,})/.exec(lines[start - 1] ?? '');
  const close = /^(?:\s*>)*\s*(`{3,}|~{3,})\s*$/.exec(lines[end - 1] ?? '');
  const openMark = open?.[1] ?? '';
  const closeMark = close?.[1] ?? '';
  if (!openMark || !closeMark) return false;
  // A fence-like line retained in the parsed code was content, including in lists and quotes.
  if (textOf(code).split(/\r\n|\r|\n/u).length - 1 >= end - start) return false;
  return closeMark.charAt(0) === openMark.charAt(0) && closeMark.length >= openMark.length;
}

function collectCandidates(node: PreviewNode, lines: string[], found: DiagramCandidate[]): void {
  if (node.type === 'element' && node.tagName === 'pre') {
    const code = (node.children ?? []).find(
      (child) => child.type === 'element' && child.tagName === 'code',
    );
    if (code && isMermaidLanguage(languageOf(code)) && fenceClosed(code, lines)) {
      found.push({ block: node, source: textOf(code).replace(/\n$/u, '') });
    }
  }
  for (const child of node.children ?? []) collectCandidates(child, lines, found);
}

/** 就地把代码块换成图示节点，父级结构保持不变。 */
function replaceBlock(block: PreviewNode, properties: Record<string, unknown>): void {
  block.tagName = 'mermaid-diagram';
  block.properties = properties;
  block.children = [];
}

/** 逐图绘制完整闭合的 Mermaid 围栏；未闭合围栏与超限内容保留源码。 */
async function renderDiagrams(root: PreviewNode, content: string): Promise<void> {
  const lines = content.split(/\r\n|\r|\n/u);
  const candidates: DiagramCandidate[] = [];
  collectCandidates(root, lines, candidates);
  let attempts = 0;
  let totalSourceBytes = 0;
  let totalSvgBytes = 0;
  for (const candidate of candidates) {
    if (attempts >= diagramLimits.count) {
      replaceBlock(candidate.block, {
        source: candidate.source,
        error: `图表数量超过预览上限（${diagramLimits.count}）。`,
      });
      continue;
    }
    let cell: ReturnType<typeof readDiagramCell>;
    try {
      cell = readDiagramCell(candidate.source);
    } catch (error) {
      replaceBlock(candidate.block, {
        source: candidate.source,
        error: error instanceof Error ? error.message : '图表选项无效。',
      });
      continue;
    }
    const source = cell.source.trim();
    const sourceBytes = encoder.encode(cell.source).byteLength;
    if (sourceBytes > diagramLimits.sourceBytes) {
      replaceBlock(candidate.block, {
        source: candidate.source,
        error: `图表源码超过单图预览上限（${diagramLimits.sourceBytes} 字节）。`,
      });
      continue;
    }
    if (totalSourceBytes + sourceBytes > diagramLimits.totalSourceBytes) {
      replaceBlock(candidate.block, {
        source: candidate.source,
        error: `图表源码超过总预览上限（${diagramLimits.totalSourceBytes} 字节）。`,
      });
      continue;
    }
    totalSourceBytes += sourceBytes;
    attempts += 1;
    let diagram: RenderedDiagram | undefined;
    let failure: string | undefined;
    try {
      diagram = await renderDiagram(source);
    } catch (error) {
      failure = error instanceof Error ? error.message : '图表渲染失败。';
    }
    if (!diagram) {
      // 单图失败只在原位置给出错误与源码，其余正文和图示不受影响。
      replaceBlock(candidate.block, {
        source: candidate.source,
        error: failure ?? '图表渲染失败。',
      });
      continue;
    }
    const svgBytes = encoder.encode(diagram.svg).byteLength;
    if (svgBytes > diagramLimits.svgBytes) {
      replaceBlock(candidate.block, {
        source: candidate.source,
        error: `图表 SVG 超过单图预览上限（${diagramLimits.svgBytes} 字节）。`,
      });
      continue;
    }
    if (totalSvgBytes + svgBytes > diagramLimits.totalSvgBytes) {
      replaceBlock(candidate.block, {
        source: candidate.source,
        error: `图表 SVG 超过总预览上限（${diagramLimits.totalSvgBytes} 字节）。`,
      });
      continue;
    }
    totalSvgBytes += svgBytes;
    replaceBlock(candidate.block, {
      svg: diagram.svg,
      source: candidate.source,
      width: diagram.width,
      height: diagram.height,
      label: cell.label,
      caption: cell.caption,
    });
  }
}

export async function renderMarkdown(content: string): Promise<PreviewNode> {
  const tree = await pipeline.run(pipeline.parse(content));
  const preview = tree as unknown as PreviewNode;
  await renderDiagrams(preview, content);
  return preview;
}
