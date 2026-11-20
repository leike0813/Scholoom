import { parse } from 'yaml';

export interface RenderedDiagram {
  svg: string;
  width: number;
  height: number;
}

export const diagramLimits = {
  count: 32,
  sourceBytes: 262144,
  totalSourceBytes: 2097152,
  svgBytes: 4194304,
  totalSvgBytes: 33554432,
  dimension: 16384,
  pixels: 33554432,
} as const;

const staticElements = new Set(
  'svg g defs marker path circle ellipse rect line polyline polygon text tspan title desc use symbol clipPath mask pattern linearGradient radialGradient stop textPath'.split(
    ' ',
  ),
);

export function isMermaidLanguage(language: string | undefined): boolean {
  return language === 'mermaid' || language === '{mermaid}';
}

export function readDiagramCell(value: string) {
  if (value.length > diagramLimits.sourceBytes) throw new Error('图表源码超过容量。');
  const lines = value.split(/\r?\n/);
  const directives: string[] = [];
  for (const line of lines) {
    const directive = /^\s*#\| ?(.*)$/.exec(line);
    if (!directive) break;
    if (directives.length === 64) throw new Error('图表选项超过 64 行。');
    directives.push(directive[1] ?? '');
  }
  const metadata = directives.length ? parse(directives.join('\n'), { maxAliasCount: 20 }) : {};
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata))
    throw new Error('图表选项无效。');
  const label: unknown = metadata.label;
  const caption: unknown = metadata['fig-cap'];
  if (
    label !== undefined &&
    (typeof label !== 'string' || !/^[A-Za-z][A-Za-z0-9_.:-]{0,255}$/.test(label))
  )
    throw new Error('图表 label 无效。');
  if (caption !== undefined && typeof caption !== 'string') throw new Error('图表 fig-cap 无效。');
  return { source: lines.slice(directives.length).join('\n'), label, caption };
}

export async function renderDiagram(source: string): Promise<RenderedDiagram> {
  const { render } = await import('pele');
  const { svg, width, height } = render(source, {
    links: false,
    images: false,
    limit: 50000,
    outputLimit: 2 * 1024 * 1024,
    maxEdges: 1000,
  });
  if (
    !(
      width > 0 &&
      height > 0 &&
      width <= diagramLimits.dimension &&
      height <= diagramLimits.dimension &&
      width * height <= diagramLimits.pixels
    )
  )
    throw new Error('图表尺寸超过预览范围。');
  const { DOMParser, XMLSerializer } = await import('@xmldom/xmldom');
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const declarations = document.documentElement?.getAttribute('style') ?? '';
  const palette = new Map<string, string>();
  for (const [, name, value] of declarations.matchAll(/(--_\w+):var\(--pele-[\w-]+,([^)]*)\)/g))
    if (name && value) palette.set(name, value);
  // Pele supplies the palette in its root style. Print converters need literal paint values.
  for (const element of Array.from(document.getElementsByTagName('*'))) {
    if (!staticElements.has(element.tagName)) throw new Error('图表包含不支持的 SVG 元素。');
    for (const attr of Array.from(element.attributes)) {
      if (/^on/i.test(attr.name) || (attr.localName === 'href' && !attr.value.startsWith('#')))
        throw new Error('图表包含外部资源或交互动作。');
      for (const [, url] of attr.value.matchAll(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/gi))
        if (!url?.startsWith('#')) throw new Error('图表引用了外部样式资源。');
      if (
        ![
          'style',
          'fill',
          'stroke',
          'color',
          'stop-color',
          'font-family',
          'font-weight',
          'rx',
          'ry',
        ].includes(attr.name)
      )
        continue;
      if (attr.value.includes('var(')) {
        const literal = attr.value.replace(
          /var\((--[\w-]+)(?:,([^)]*))?\)/g,
          (raw, key: string, fallback?: string) => palette.get(key) ?? fallback ?? raw,
        );
        if (literal.includes('var(')) throw new Error('图表使用了未定义的样式。');
        element.setAttribute(attr.name, literal);
      }
    }
  }
  return { width, height, svg: new XMLSerializer().serializeToString(document) };
}
