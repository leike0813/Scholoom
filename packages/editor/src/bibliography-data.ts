import { isDeepStrictEqual } from 'node:util';
import { compileContract, errorInfoSchema, OperationError } from '@scholoom/protocol/core';
import {
  bibliographyResultSchema,
  type EditorCommandResult,
  type EditorOutputs,
} from '@scholoom/protocol/editor';

export const bibliographyLimits = {
  input: 262144,
  output: 1048576,
  records: 1000,
  warnings: 65536,
} as const;
export function* roundTripWarnings(
  source: readonly object[],
  imported: readonly object[],
  stage: string,
): Generator<string> {
  if (source.length !== imported.length)
    yield `${stage}: recordCountChanged (${source.length} → ${imported.length}).`;
  for (const [index, before] of source.entries()) {
    const after = imported[index] ?? {};
    for (const [field, value] of Object.entries(before)) {
      if (isDeepStrictEqual(value, Reflect.get(after, field))) continue;
      yield `${stage}: ${JSON.stringify(Reflect.get(before, 'id') ?? index + 1)} / ${JSON.stringify(field)} changed or omitted.`;
    }
  }
}
export function bibliographyResult(
  text: string,
  warnings: Iterable<string>,
): EditorOutputs['editor.bibliographyConvert'] {
  const selected: string[] = [];
  let bytes = 2;
  let omitted = 0;
  for (const warning of warnings) {
    const size = Buffer.byteLength(JSON.stringify(warning)) + 1;
    if (
      selected.length >= bibliographyLimits.records - 1 ||
      bytes + size > bibliographyLimits.warnings - 512
    ) {
      omitted++;
      continue;
    }
    selected.push(warning);
    bytes += size;
  }
  if (omitted) selected.push(`diagnosticsTruncated: 另有 ${omitted} 项书目诊断未逐项列出。`);
  const result = { text, warnings: selected };
  if (Buffer.byteLength(JSON.stringify(result)) > bibliographyLimits.output)
    throw new OperationError('tooLarge', '书目结果及诊断超出容量。');
  return result;
}
const success = compileContract({ params: bibliographyResultSchema, result: true }).params;
const failed = compileContract({
  params: {
    type: 'object',
    properties: { error: errorInfoSchema },
    required: ['error'],
    additionalProperties: false,
  },
  result: true,
}).params;
export function decodeRisWriterResult(
  result: EditorCommandResult,
): EditorOutputs['editor.bibliographyConvert'] {
  if (Buffer.byteLength(result.stdout) > bibliographyLimits.output)
    throw new OperationError('tooLarge', 'RIS writer 结果超出容量。');
  let value: unknown;
  try {
    value = JSON.parse(result.stdout);
  } catch {
    throw new OperationError('unavailable', 'RIS writer 未返回有效结果。');
  }
  if (result.code !== 0) {
    if (failed(value)) {
      const { error } = value as { error: import('@scholoom/protocol/core').ErrorInfo };
      throw new OperationError(error.code, error.message);
    }
    throw new OperationError('unavailable', 'RIS writer 未成功退出。');
  }
  if (!success(value)) throw new OperationError('unavailable', 'RIS writer 结果不符合契约。');
  const decoded = value as EditorOutputs['editor.bibliographyConvert'];
  if (Buffer.byteLength(JSON.stringify(decoded.warnings)) > bibliographyLimits.warnings)
    throw new OperationError('tooLarge', 'RIS writer 诊断超出容量。');
  return decoded;
}
