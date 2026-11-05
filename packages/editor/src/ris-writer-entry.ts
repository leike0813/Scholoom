import { OperationError } from '@scholoom/protocol/core';
import { bibliographyLimits } from './bibliography-data.js';
import { writeRis } from './ris-writer.js';

try {
  if (process.argv.length !== 2)
    throw new OperationError('invalidRequest', 'RIS entry 不接受参数。');
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.from(chunk as Uint8Array);
    bytes += buffer.byteLength;
    if (bytes > bibliographyLimits.input)
      throw new OperationError('tooLarge', 'RIS stdin 超过256KiB。');
    chunks.push(buffer);
  }
  let input: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    input = JSON.parse(text);
  } catch {
    throw new OperationError('invalidRequest', 'RIS stdin 需要有效 UTF-8 JSON。');
  }
  process.stdout.write(JSON.stringify(await writeRis(input)));
} catch (error) {
  const info =
    error instanceof OperationError
      ? { code: error.code, message: error.message }
      : { code: 'unavailable' as const, message: 'RIS entry 暂不可用。' };
  process.stdout.write(JSON.stringify({ error: info }));
  process.exitCode = 1;
}
