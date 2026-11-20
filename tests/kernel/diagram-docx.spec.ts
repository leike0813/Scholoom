import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from '@playwright/test';
import {
  strFromU8,
  strToU8,
  unzipSync,
  zipSync,
} from '../../packages/editor/node_modules/fflate/esm/index.mjs';
import { addDocxDiagramVectors } from '../../packages/editor/src/diagram-docx.js';

const { DOMParser }: typeof import('@xmldom/xmldom') = createRequire(
  new URL('../../packages/editor/package.json', import.meta.url),
)('@xmldom/xmldom');

const png = new Uint8Array([1, 2, 3]);
const svg = strToU8('<svg xmlns="http://www.w3.org/2000/svg"/>');
const docx = zipSync({
  '[Content_Types].xml': strToU8(
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  ),
  'word/document.xml': strToU8(
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><a:blip r:embed="rId1"/><a:blip r:embed="rId1"/></w:body></w:document>',
  ),
  'word/_rels/document.xml.rels': strToU8(
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="image" Target="media/diagram.png"/></Relationships>',
  ),
  'word/media/diagram.png': png,
});

test('adds matching SVG fallbacks to every referenced PNG drawing without replacing PNG embeds', () => {
  const output = addDocxDiagramVectors(docx, [
    { pngDigest: createHash('sha256').update(png).digest('hex'), svg },
  ]);
  const parts = unzipSync(output);
  assert.deepEqual(parts['word/media/diagram.svg'], svg);
  const parsed = new DOMParser().parseFromString(
    strFromU8(parts['word/document.xml']!),
    'application/xml',
  );
  const blips = parsed.getElementsByTagNameNS(
    'http://schemas.openxmlformats.org/drawingml/2006/main',
    'blip',
  );
  assert.equal(blips.length, 2);
  for (let i = 0; i < blips.length; i++) {
    const blip = blips.item(i)!;
    assert.equal(
      blip.getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'embed',
      ),
      'rId1',
    );
    assert.equal(
      blip.getElementsByTagNameNS(
        'http://schemas.microsoft.com/office/drawing/2016/SVG/main',
        'svgBlip',
      ).length,
      1,
    );
  }
  const rels = new DOMParser().parseFromString(
    strFromU8(parts['word/_rels/document.xml.rels']!),
    'application/xml',
  );
  const svgRel = Array.from(rels.getElementsByTagName('Relationship'));
  assert(
    svgRel.some(
      (n) =>
        n.getAttribute('Target') === 'media/diagram.svg' &&
        n.getAttribute('Type') ===
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
    ),
  );
  const occupied = zipSync({ ...unzipSync(docx), 'word/media/diagram.svg': strToU8('existing') });
  const collisionSafe = unzipSync(
    addDocxDiagramVectors(occupied, [
      { pngDigest: createHash('sha256').update(png).digest('hex'), svg },
    ]),
  );
  assert.equal(strFromU8(collisionSafe['word/media/diagram.svg']!), 'existing');
  assert.deepEqual(collisionSafe['word/media/diagram-1.svg'], svg);
  const expanded = unzipSync(docx);
  expanded['word/media/duplicate.png'] = png;
  expanded['word/media/ordinary.png'] = strToU8('ordinary');
  expanded['word/_rels/document.xml.rels'] = strToU8(
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="image" Target="media/diagram.png"/><Relationship Id="rId2" Type="image" Target="media/duplicate.png"/><Relationship Id="rId3" Type="image" Target="media/ordinary.png"/></Relationships>',
  );
  expanded['word/document.xml'] = strToU8(
    strFromU8(expanded['word/document.xml']!).replace(
      '</w:body>',
      '<a:blip r:embed="rId2"/><a:blip r:embed="rId3"/></w:body>',
    ),
  );
  const repeated = unzipSync(
    addDocxDiagramVectors(zipSync(expanded), [
      { pngDigest: createHash('sha256').update(png).digest('hex'), svg },
      { pngDigest: createHash('sha256').update(png).digest('hex'), svg },
    ]),
  );
  assert.deepEqual(repeated['word/media/diagram.svg'], svg);
  assert.deepEqual(repeated['word/media/duplicate.svg'], svg);
  const repeatedXml = new DOMParser().parseFromString(
    strFromU8(repeated['word/document.xml']!),
    'application/xml',
  );
  assert.equal(
    repeatedXml.getElementsByTagNameNS(
      'http://schemas.microsoft.com/office/drawing/2016/SVG/main',
      'svgBlip',
    ).length,
    3,
  );
  assert.throws(() => addDocxDiagramVectors(docx, [{ pngDigest: '0'.repeat(64), svg }]));
});
