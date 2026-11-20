import { expect, test } from '@playwright/test';
import { rasterizeDiagram } from '../../packages/editor/dist/diagram-raster.js';
import { readDiagramCell, renderDiagram } from '../../packages/editor/dist/diagrams.js';

test('renders QMD diagrams offline with literal paint values and the original label text', async () => {
  const cell = readDiagramCell(
    [
      '#| label: fig-study',
      '#| fig-cap: 中文流程',
      'flowchart LR',
      'A["var(--_fg)"] --> B[结果]',
      'click A "https://example.org/resource"',
    ].join('\n'),
  );
  expect(cell).toMatchObject({ label: 'fig-study', caption: '中文流程' });
  const diagram = await renderDiagram(cell.source);
  expect(diagram.svg).toContain('>var(--_fg)<');
  expect(diagram.svg).toContain('结果');
  expect(diagram.svg).not.toMatch(/(?:fill|stroke)="var\(|example\.org/u);
  const png = Buffer.from(await rasterizeDiagram(diagram));
  expect(png.toString('ascii', 12, 16)).toBe('IHDR');
  expect(png.readUInt32BE(16)).toBeCloseTo((diagram.width * 300) / 96, -1);
  await expect(renderDiagram('unsupported-diagram')).rejects.toThrow();
});
