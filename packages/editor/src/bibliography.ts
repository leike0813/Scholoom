import { isDeepStrictEqual } from 'node:util';
import { OperationError } from '@scholoom/protocol/core';
import type { EditorInputs, EditorOutputs } from '@scholoom/protocol/editor';
import { DOMParser, type Document } from '@xmldom/xmldom';

const INPUT_LIMIT = 262144;
const OUTPUT_LIMIT = 1048576;
const RECORD_LIMIT = 1000;
const RIS_WARNING =
  'RIS 导入：Pandoc 不保留 DA 的月日（PY/Y1 仅保留年份），扩展字段与类型需核查；自动生成的 ID 不作为库正式引用键。';
type CslRecord = Record<string, unknown>;
type Run = (args: string[], input?: string) => Promise<string>;
type ConvertInput = EditorInputs['editor.bibliographyConvert'];
type ReferencesInput = EditorInputs['editor.references'];
type Result = EditorOutputs['editor.bibliographyConvert'];
type Write = (path: string, text: string) => Promise<void>;

function fail(code: ConstructorParameters<typeof OperationError>[0], message: string): never {
  throw new OperationError(code, message);
}

function bibliographyResult(text: string, warnings: string[]): Result {
  const result = { text, warnings: boundedWarnings(warnings) };
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > OUTPUT_LIMIT)
    fail('tooLarge', '书目结果及诊断超出容量。');
  return result;
}

function inputText(text: string): string {
  if (Buffer.byteLength(text, 'utf8') > INPUT_LIMIT) fail('tooLarge', '书目输入超过256KiB。');
  return text;
}

function parseInputJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail('invalidRequest', 'CSL JSON 输入无法解析。');
  }
}

function parsePandocJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail('unavailable', 'Pandoc 返回的书目内容无法解析。');
  }
}

function normalizeRecord(value: unknown, index: number): CslRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail('invalidRequest', `第 ${index + 1} 条 CSL 题录不是对象。`);
  const record = { ...(value as CslRecord) };
  if (record.id !== undefined && (typeof record.id !== 'string' || record.id.trim().length === 0))
    fail('invalidRequest', `第 ${index + 1} 条 CSL 题录的 id 无效。`);
  return record;
}

function records(value: unknown): CslRecord[] {
  const values = Array.isArray(value) ? value : [value];
  if (!values.length || values.length > RECORD_LIMIT)
    fail('invalidRequest', 'CSL 题录数量应为1至1000条。');
  return values.map(normalizeRecord);
}

function parseCslJson(text: string): CslRecord[] {
  return records(parseInputJson(inputText(text)));
}

async function importBibliography(format: 'bibtex' | 'ris', text: string, run: Run) {
  const converted = await run(['--from', format, '--to', 'csljson', '--sandbox'], text);
  return records(parsePandocJson(converted));
}

function assertBibtexKeys(records: CslRecord[]): void {
  const seen = new Set<string>();
  for (const record of records) {
    const id = record.id;
    if (typeof id !== 'string' || !id || /[\s,{}()="\\#%]/u.test(id))
      fail('invalidRequest', 'BibTeX 导出需要可表达的正式引用键；不会自动改名。');
    if (seen.has(id)) fail('invalidRequest', `BibTeX 引用键重复：${id}`);
    seen.add(id);
  }
}

function exportLossWarnings(original: CslRecord[], imported: CslRecord[]): string[] {
  const warnings: string[] = [];
  if (original.length !== imported.length)
    warnings.push(`BibTeX 往返后的题录数由 ${original.length} 变为 ${imported.length}。`);
  original.forEach((before, index) => {
    const after = imported[index];
    if (!after) {
      warnings.push(`条目 ${String(before.id ?? index + 1)} 在 BibTeX 往返后缺失。`);
      return;
    }
    const id = String(before.id ?? index + 1);
    if (before.id !== after.id)
      warnings.push(`条目 ${id} 的引用键在 BibTeX 往返后变为 ${String(after.id ?? '(空)')}。`);
    for (const [field, value] of Object.entries(before)) {
      if (field === 'id' || isDeepStrictEqual(value, after[field])) continue;
      warnings.push(`条目 ${id} 的字段 ${field} 未在 BibTeX 往返中完整保留。`);
    }
  });
  return warnings;
}

function boundedWarnings(warnings: string[]): string[] {
  const selected: string[] = [];
  let bytes = 0;
  for (const warning of warnings) {
    const size = Buffer.byteLength(JSON.stringify(warning), 'utf8') + 1;
    if (selected.length >= RECORD_LIMIT - 1 || bytes + size > 65536) break;
    selected.push(warning);
    bytes += size;
  }
  if (selected.length < warnings.length)
    selected.push(`另有 ${warnings.length - selected.length} 项书目诊断未逐项列出。`);
  return selected;
}

export async function convertBibliography(input: ConvertInput, run: Run): Promise<Result> {
  if (!['csljson', 'bibtex', 'ris'].includes(input.from))
    fail('invalidRequest', '书目输入格式无效。');
  if (!['csljson', 'bibtex', 'ris'].includes(input.to))
    fail('invalidRequest', '书目输出格式无效。');
  inputText(input.content);
  if (input.to === 'ris') fail('unavailable', 'RIS 导出不可用：当前 Pandoc 依赖没有 RIS writer。');
  const warnings: string[] = [];
  const source =
    input.from === 'csljson'
      ? parseCslJson(input.content)
      : await importBibliography(input.from, input.content, run);
  if (input.from === 'ris') warnings.push(RIS_WARNING);
  let text: string;
  if (input.to === 'csljson') text = JSON.stringify(source);
  else {
    assertBibtexKeys(source);
    text = await run(
      ['--from', 'csljson', '--to', 'bibtex', '--sandbox', '--standalone'],
      JSON.stringify(source),
    );
    const roundTrip = await importBibliography('bibtex', text, run);
    warnings.push(...exportLossWarnings(source, roundTrip));
  }
  return bibliographyResult(text, warnings);
}

function assertCitationIds(records: CslRecord[]): void {
  const seen = new Set<string>();
  for (const record of records) {
    if (typeof record.id !== 'string' || !record.id)
      fail('invalidRequest', '每条 CSL 题录都需要非空 id。');
    if (seen.has(record.id)) fail('invalidRequest', `CSL 引用键重复：${record.id}`);
    seen.add(record.id);
  }
}

function assertLocalStyle(style: string): void {
  // xmldom does not report every XML 1.0 character error; supplement its structural parsing.
  const xmlCharacter = (code: number) =>
    code === 9 ||
    code === 10 ||
    code === 13 ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff);
  for (const character of style) {
    if (!xmlCharacter(character.codePointAt(0) ?? 0))
      fail('invalidRequest', 'CSL 样式包含 XML 不允许的字符。');
  }
  const markup = style.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g, '');
  if (/&#(?!(?:x[\da-fA-F]+|\d+);)/.test(markup))
    fail('invalidRequest', 'CSL 样式包含无效 XML 字符引用。');
  for (const reference of markup.matchAll(/&#(?:x([\da-fA-F]+)|(\d+));/g)) {
    if (!xmlCharacter(Number.parseInt(reference[1] ?? reference[2] ?? '', reference[1] ? 16 : 10)))
      fail('invalidRequest', 'CSL 样式包含无效 XML 字符引用。');
  }
  if (markup.includes(']]>')) fail('invalidRequest', 'CSL 样式中的 ]]> 需要使用字符转义或 CDATA。');
  let document: Document;
  try {
    document = new DOMParser({
      onError: () => {
        throw new Error('Invalid CSL XML');
      },
    }).parseFromString(style, 'application/xml');
  } catch {
    fail('invalidRequest', 'CSL 样式 XML 无效。');
  }
  const root = document.documentElement;
  if (
    document.doctype ||
    root?.namespaceURI !== 'http://purl.org/net/xbiblio/csl' ||
    root.localName !== 'style'
  )
    fail('invalidRequest', '请选择有效的本机独立 CSL 样式；不支持文档类型或实体声明。');
  const elements = document.getElementsByTagName('*');
  for (let index = 0; index < elements.length; index++) {
    const element = elements.item(index);
    if (element?.localName !== 'link') continue;
    for (let attribute = 0; attribute < element.attributes.length; attribute++) {
      const value = element.attributes.item(attribute);
      // Pandoc removes bare CR while xmldom normalizes it to space.
      if (value?.localName === 'rel' && value.value.replace(/\s/g, '') === 'independent-parent')
        fail('invalidRequest', '请选择本机独立 CSL 样式，不自动获取父样式。');
    }
  }
}

function citationAst(records: CslRecord[], apiVersion: unknown[], kind: ReferencesInput['kind']) {
  const block =
    kind === 'citation'
      ? {
          t: 'Para',
          c: [
            {
              t: 'Cite',
              c: [
                records.map((record) => ({
                  citationId: record.id,
                  citationPrefix: [],
                  citationSuffix: [],
                  citationMode: { t: 'NormalCitation' },
                  citationNoteNum: 0,
                  citationHash: 0,
                })),
                records.map((record) => ({ t: 'Str', c: `[@${String(record.id)}]` })),
              ],
            },
          ],
        }
      : undefined;
  return {
    'pandoc-api-version': apiVersion,
    meta:
      kind === 'bibliography'
        ? {
            nocite: {
              t: 'MetaInlines',
              c: [
                {
                  t: 'Cite',
                  c: [
                    [
                      {
                        citationId: '*',
                        citationPrefix: [],
                        citationSuffix: [],
                        citationMode: { t: 'NormalCitation' },
                        citationNoteNum: 0,
                        citationHash: 0,
                      },
                    ],
                    [{ t: 'Str', c: '[@*]' }],
                  ],
                },
              ],
            },
          }
        : {},
    blocks: block ? [block] : [],
  };
}

export async function formatReferences(
  input: ReferencesInput,
  run: Run,
  stylePath: string,
  bibliographyPath: string,
  write: Write,
): Promise<Result> {
  inputText(input.json);
  inputText(input.style);
  if (!/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(input.language))
    fail('invalidRequest', '引用语言无效。');
  if (!['citation', 'bibliography'].includes(input.kind))
    fail('invalidRequest', '引用输出类型无效。');
  assertLocalStyle(input.style);
  const source = parseCslJson(input.json);
  assertCitationIds(source);
  await Promise.all([
    write(stylePath, input.style),
    write(bibliographyPath, JSON.stringify(source)),
  ]);
  const probe = parsePandocJson(await run(['--to', 'json', '--sandbox'], ' ')) as {
    'pandoc-api-version'?: unknown;
  };
  if (!Array.isArray(probe['pandoc-api-version']))
    fail('unavailable', 'Pandoc 未返回可用的 AST 版本。');
  const ast = citationAst(source, probe['pandoc-api-version'], input.kind);
  const args = [
    '--from',
    'json',
    '--to',
    'plain',
    '--sandbox',
    '--citeproc',
    `--csl=${stylePath}`,
    `--bibliography=${bibliographyPath}`,
    `--metadata=lang:${input.language}`,
    '--wrap=none',
  ];
  if (input.kind === 'citation') args.push('--metadata=suppress-bibliography=true');
  const text = (await run(args, JSON.stringify(ast))).trim();
  if (!text) fail('unavailable', 'CSL 样式未生成引用或书目。');
  return bibliographyResult(text, []);
}
