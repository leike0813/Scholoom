import { readFile } from 'node:fs/promises';
import type { RenderedDiagram } from './diagrams.js';

async function loadRasterizer() {
  const { initWasm, Resvg } = await import('@resvg/resvg-wasm');
  const fontFile = (script: string, file: string) =>
    new URL(`../fonts/${file}`, import.meta.resolve(`@embedpdf/fonts-${script}`));
  const [wasm, latin, chinese] = await Promise.all([
    readFile(new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm'))),
    readFile(fontFile('latin', 'NotoSans-Regular.ttf')),
    readFile(fontFile('sc', 'NotoSansHans-Regular.otf')),
  ]);
  await initWasm(wasm);
  return { Resvg, fontBuffers: [latin, chinese] };
}

let rasterizer: ReturnType<typeof loadRasterizer> | undefined;

export async function rasterizeDiagram({
  svg,
  width,
  height,
}: RenderedDiagram): Promise<Uint8Array> {
  const zoom = Math.min(
    300 / 96,
    8192 / Math.max(width, height),
    Math.sqrt(16000000 / (width * height)),
  );
  if (!(zoom > 0 && Number.isFinite(zoom))) throw new Error('图表尺寸无效。');
  rasterizer ??= loadRasterizer().catch((error: unknown) => {
    rasterizer = undefined;
    throw error;
  });
  const { Resvg, fontBuffers } = await rasterizer;
  const renderer = new Resvg(svg, {
    fitTo: { mode: 'zoom', value: zoom },
    background: 'white',
    font: { fontBuffers, defaultFontFamily: 'Noto Sans', sansSerifFamily: 'Noto Sans' },
  });
  try {
    const image = renderer.render();
    try {
      return image.asPng();
    } finally {
      image.free();
    }
  } finally {
    renderer.free();
  }
}
