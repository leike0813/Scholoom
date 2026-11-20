import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const limit = 64 * 1024 * 1024;
const relNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
const imageRelNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const drawingNs = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const asvgNs = 'http://schemas.microsoft.com/office/drawing/2016/SVG/main';

export function addDocxDiagramVectors(
  original: Uint8Array,
  diagrams: readonly { pngDigest: string; svg: Uint8Array }[],
): Uint8Array {
  if (!(original instanceof Uint8Array) || original.length > limit)
    throw new Error('DOCX input exceeds limit');
  const names = new Set<string>();
  let total = 0;
  const files = unzipSync(original, {
    filter: (file) => {
      const path = file.name.replace(/\/$/, '');
      if (
        !path ||
        path.includes('\\') ||
        path.split('/').some((part) => !part || part === '.' || part === '..') ||
        names.size >= 8192 ||
        names.has(file.name)
      )
        throw new Error('Invalid or duplicate DOCX entry');
      names.add(file.name);
      total += file.originalSize;
      if (total > limit) throw new Error('DOCX expanded size exceeds limit');
      return true;
    },
  });
  const parse = (name: string) => {
    const bytes = files[name];
    if (!bytes) throw new Error(`Missing DOCX part: ${name}`);
    let error = '';
    const doc = new DOMParser({
      onError: (_level, message) => {
        error += message;
      },
    }).parseFromString(strFromU8(bytes), 'application/xml');
    if (error || !doc.documentElement) throw new Error(`Invalid XML: ${name}`);
    return doc;
  };
  const serializer = new XMLSerializer();
  const rels = parse('word/_rels/document.xml.rels');
  const doc = parse('word/document.xml');
  const relRoot = rels.documentElement;
  if (!relRoot) throw new Error('缺少 DOCX 正文关系。');
  const byId = new Map<string, string>();
  for (const rel of Array.from(rels.getElementsByTagNameNS(relNs, 'Relationship'))) {
    const id = rel.getAttribute('Id');
    if (!id || byId.has(id)) throw new Error('无效的 DOCX 关系标识。');
    byId.set(id, rel.getAttribute('Target') ?? '');
  }
  const assets = new Map<string, Uint8Array>();
  const svgByPng = new Map<string, string>();
  const pngsByDigest = new Map<string, string[]>();
  for (const name of names) {
    if (!/^word\/media\/[^/]+\.png$/i.test(name)) continue;
    const digest = createHash('sha256')
      .update(files[name] ?? new Uint8Array())
      .digest('hex');
    const matches = pngsByDigest.get(digest) ?? [];
    matches.push(name.slice('word/'.length));
    pngsByDigest.set(digest, matches);
  }
  const svgByDigest = new Map<string, Uint8Array>();
  for (const diagram of diagrams) {
    if (!diagram.svg.length || !pngsByDigest.has(diagram.pngDigest))
      throw new Error('DOCX diagram PNG match missing or SVG empty');
    const prior = svgByDigest.get(diagram.pngDigest);
    if (
      prior &&
      (prior.length !== diagram.svg.length || prior.some((byte, i) => byte !== diagram.svg[i]))
    )
      throw new Error('Conflicting SVGs for matching PNG digest');
    svgByDigest.set(diagram.pngDigest, diagram.svg);
  }
  for (const [digest, svg] of svgByDigest) {
    for (const target of pngsByDigest.get(digest) ?? []) {
      let svgName = target.replace(/\.png$/i, '.svg');
      let suffix = 1;
      while (names.has(`word/${svgName}`) || assets.has(svgName))
        svgName = target.replace(/\.png$/i, `-${suffix++}.svg`);
      assets.set(svgName, svg);
      svgByPng.set(target, svgName);
    }
  }
  let nextId = 1;
  const svgRelIds = new Map<string, string>();
  for (const [target] of assets) {
    while (byId.has(`rId${nextId}`)) nextId++;
    const id = `rId${nextId++}`;
    const rel = rels.createElementNS(relNs, 'Relationship');
    rel.setAttribute('Id', id);
    rel.setAttribute('Type', `${imageRelNs}/image`);
    rel.setAttribute('Target', target);
    relRoot.appendChild(rel);
    svgRelIds.set(target, id);
  }
  const referenced = new Set<string>();
  for (const blip of Array.from(doc.getElementsByTagNameNS(drawingNs, 'blip'))) {
    const target = byId.get(blip.getAttributeNS(imageRelNs, 'embed') ?? '');
    if (!target) continue;
    const part = posix.resolve('/word', target);
    const svgTarget = part.startsWith('/word/')
      ? svgByPng.get(part.slice('/word/'.length))
      : undefined;
    if (!svgTarget) continue;
    const svgId = svgRelIds.get(svgTarget);
    if (!svgId) throw new Error('缺少 DOCX 图表关系。');
    let extLst = blip.getElementsByTagNameNS(drawingNs, 'extLst').item(0);
    if (!extLst) {
      extLst = doc.createElementNS(drawingNs, 'a:extLst');
      blip.appendChild(extLst);
    }
    const ext = doc.createElementNS(drawingNs, 'a:ext');
    ext.setAttribute('uri', '{96DAC541-7B7A-43D3-8B79-37D633B846F1}');
    const svgBlip = doc.createElementNS(asvgNs, 'asvg:svgBlip');
    svgBlip.setAttributeNS(imageRelNs, 'r:embed', svgId);
    ext.appendChild(svgBlip);
    extLst.appendChild(ext);
    referenced.add(svgTarget);
  }
  if (referenced.size !== assets.size) throw new Error('Not every DOCX diagram is referenced');
  for (const [name, bytes] of assets) files[`word/${name}`] = bytes;
  files['word/document.xml'] = strToU8(serializer.serializeToString(doc));
  files['word/_rels/document.xml.rels'] = strToU8(serializer.serializeToString(rels));
  const types = parse('[Content_Types].xml');
  const root = types.documentElement;
  if (!root) throw new Error('缺少 DOCX 内容类型。');
  for (const [name] of assets) {
    const part = `/word/${name}`;
    const override = types.createElementNS(root.namespaceURI, 'Override');
    override.setAttribute('PartName', part);
    override.setAttribute('ContentType', 'image/svg+xml');
    root.appendChild(override);
  }
  files['[Content_Types].xml'] = strToU8(serializer.serializeToString(types));
  return zipSync(files);
}
