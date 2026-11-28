import process from 'node:process';
import type { Readable, Writable } from 'node:stream';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { serializeMessage } from '@modelcontextprotocol/sdk/shared/stdio.js';
import type { ExternalLibraryIdentity, ExternalLibraryQueries } from '@scholoom/library/node';
import { connectionIdentity, libraryMcpTools, requestBytes, untilAbort } from './tools.js';

export { type LibraryMcpHttpOptions, startLibraryMcpHttp } from './http.js';

export async function startLibraryMcpStdio(options: {
  enabled?: boolean;
  queries: ExternalLibraryQueries;
  identity: ExternalLibraryIdentity;
  stdin?: Readable;
  stdout?: Writable;
}) {
  if (options.enabled !== true) return undefined;
  const input = options.stdin ?? process.stdin;
  const output = options.stdout ?? process.stdout;
  const identity = connectionIdentity(options.identity);
  if (!identity) throw new Error('Library MCP stdio requires a bound connection identity.');
  if (!input.readable || !output.writable) throw new Error('Library MCP stdio streams are closed.');
  const stopped = new AbortController();
  let writes = 0;
  const { server, publish } = libraryMcpTools(
    options.queries,
    identity,
    () => !stopped.signal.aborted,
  );
  const transport = new StdioServerTransport(input, output, { maxBufferSize: requestBytes });
  transport.send = (message) => {
    if (stopped.signal.aborted || !output.writable || output.writableNeedDrain) return close();
    const frame = serializeMessage(publish(message));
    const write = new Promise<void>((resolve, reject) => {
      writes++;
      output.write(frame, (error) => {
        writes--;
        if (stopped.signal.aborted && !writes) {
          // A Writable can emit its error after invoking the write callback.
          setImmediate(() => output.off('error', onEnd)).unref();
        }
        if (error) reject(error);
        else resolve();
      });
    });
    return untilAbort(write, stopped.signal);
  };
  const close = async () => {
    if (stopped.signal.aborted) return;
    stopped.abort();
    input.off('end', onEnd);
    input.off('close', onEnd);
    if (!writes) output.off('error', onEnd);
    output.off('finish', onEnd);
    output.off('close', onEnd);
    await server.close();
  };
  const onEnd = () => void close();
  server.onclose = () => void close();
  input.once('end', onEnd);
  input.once('close', onEnd);
  output.on('error', onEnd);
  output.once('finish', onEnd);
  output.once('close', onEnd);
  try {
    await server.connect(transport);
  } catch (error) {
    await close();
    throw error;
  }
  return { close };
}
