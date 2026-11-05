import { isDeepStrictEqual } from 'node:util';
import { OperationError } from '@scholoom/protocol/core';
import type { EditorOutputs } from '@scholoom/protocol/editor';

const INPUT_LIMIT = 262144;
const OUTPUT_LIMIT = 1048576;
const RECORD_LIMIT = 1000;
type RecordData = Record<string, unknown> & { id: string };

function fail(
  code: 'invalidRequest' | 'tooLarge' | 'unavailable',
  reason: string,
  path = '',
): never {
  throw new OperationError(
    code,
    `RIS ${reason}: ${Array.from(JSON.stringify(path)).slice(0, 200).join('')}`,
  );
}

function records(input: unknown): RecordData[] {
  if (!Array.isArray(input) || !input.length) fail('invalidRequest', 'arrayRequired');
  if (input.length > RECORD_LIMIT) fail('tooLarge', 'recordLimit');
  const pending = [{ value: input as unknown, path: '', depth: 0 }];
  const visited = new WeakSet<object>();
  let textBytes = 0;
  let nodes = 0;
  const safeText = (text: string, path: string, countBytes = true) => {
    if (countBytes) textBytes += Buffer.byteLength(text);
    if (textBytes > INPUT_LIMIT) fail('tooLarge', 'inputLimit');
    for (const character of text) {
      const code = character.charCodeAt(0);
      if (code < 32 || (code >= 127 && code <= 159) || code === 0x2028 || code === 0x2029)
        fail('invalidRequest', 'unsafeText', path);
      if (character.length === 1 && code >= 0xd800 && code <= 0xdfff)
        fail('invalidRequest', 'invalidUnicode', path);
    }
  };
  while (true) {
    const item = pending.pop();
    if (!item) break;
    const { value, path, depth } = item;
    if (++nodes > INPUT_LIMIT || depth > 64) fail('tooLarge', 'treeLimit', path);
    if (typeof value === 'string') {
      safeText(value, path);
      continue;
    }
    if (
      value === null ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    )
      continue;
    if (!value || typeof value !== 'object') fail('invalidRequest', 'jsonRequired', path);
    const array = Array.isArray(value);
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== (array ? Array.prototype : Object.prototype) && prototype !== null)
      fail('invalidRequest', 'jsonRequired', path);
    if (Object.getOwnPropertySymbols(value).length) fail('invalidRequest', 'jsonRequired', path);
    if (visited.has(value)) fail('invalidRequest', 'jsonTreeRequired', path);
    visited.add(value);
    if (array && value.length > INPUT_LIMIT) fail('tooLarge', 'treeLimit', path);
    const descriptors = Object.getOwnPropertyDescriptors(value);
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (array && key === 'length') continue;
      safeText(key, path, !array);
      const field = `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
      if (!Object.hasOwn(descriptor, 'value')) fail('invalidRequest', 'jsonRequired', field);
      pending.push({ value: descriptor.value, path: field, depth: depth + 1 });
    }
  }
  const json = JSON.stringify(input);
  if (Buffer.byteLength(json) > INPUT_LIMIT) fail('tooLarge', 'inputLimit');
  const source = JSON.parse(json) as unknown[];
  const ids = new Set<string>();
  for (const [index, value] of source.entries()) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      fail('invalidRequest', 'recordRequired', `/${index}`);
    const id = (value as Record<string, unknown>).id;
    if (typeof id !== 'string' || !id || id.trim() !== id || id.length > 1024)
      fail('invalidRequest', 'formalKeyRequired', `/${index}/id`);
    if (ids.has(id)) fail('invalidRequest', 'duplicateKey', `/${index}/id`);
    ids.add(id);
  }
  return source as RecordData[];
}

/** Fixed CSL data only; serialization stays in the patched upstream MIT text writer. */
export async function writeRis(
  input: unknown,
): Promise<EditorOutputs['editor.bibliographyConvert']> {
  const source = records(input);
  let Cite: typeof import('@citation-js/core').Cite;
  try {
    ({ Cite } = await import('@citation-js/core'));
    await import('@citation-js/plugin-ris');
  } catch {
    return fail('unavailable', 'dependencyUnavailable');
  }
  try {
    const options = {
      maxChainLength: 10,
      generateGraph: false,
      strict: true,
      target: '@csl/list+object',
    };
    const text = new Cite(source, { ...options, forceType: '@csl/list+object' }).format('ris', {
      spec: 'mixed',
      format: 'text',
    }) as string;
    if (typeof text !== 'string') fail('unavailable', 'invalidWriterResult');
    if (Buffer.byteLength(text) > OUTPUT_LIMIT) fail('tooLarge', 'outputLimit');
    // Validated values contain no line breaks; inspect identity lines without a lossy reader.
    const lines = text.split('\n');
    const ids = lines.filter((line) => line.startsWith('ID  - ')).map((line) => line.slice(6));
    if (
      ids.length !== source.length ||
      ids.some((id, index) => id !== source[index]?.id) ||
      lines.filter((line) => line.startsWith('TY  - ')).length !== source.length ||
      lines.filter((line) => line === 'ER  - ').length !== source.length
    )
      fail('unavailable', 'writerIdentityMismatch');
    const warnings = ['RIS 候选读回诊断不表示无损；独立读取器的日期与空白归一须分别核对。'];
    let reread: InstanceType<typeof Cite>['data'] = [];
    try {
      reread = new Cite(text, { ...options, forceType: '@ris/file' }).data;
    } catch {
      warnings.push('candidateRoundTrip: readerUnavailable.');
    }
    if (reread.length !== source.length) warnings.push('candidateRoundTrip: recordCountChanged.');
    let bytes = Buffer.byteLength(JSON.stringify(warnings));
    let omitted = 0;
    for (const [index, before] of source.entries()) {
      for (const [field, value] of Object.entries(before)) {
        if (isDeepStrictEqual(value, Reflect.get(reread[index] ?? {}, field))) continue;
        const warning = `candidateRoundTrip: ${JSON.stringify(before.id)} / ${JSON.stringify(field)} changed or omitted.`;
        const size = Buffer.byteLength(JSON.stringify(warning)) + 1;
        if (warnings.length >= RECORD_LIMIT - 1 || bytes + size > 65000) {
          omitted++;
          continue;
        }
        warnings.push(warning);
        bytes += size;
      }
    }
    if (omitted) warnings.push(`candidateRoundTrip: diagnosticsTruncated (${omitted}).`);
    const result = { text, warnings };
    if (Buffer.byteLength(JSON.stringify(result)) > OUTPUT_LIMIT) fail('tooLarge', 'outputLimit');
    return result;
  } catch (error) {
    if (error instanceof OperationError) throw error;
    return fail('unavailable', 'writerFailed');
  }
}
