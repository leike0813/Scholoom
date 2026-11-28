import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  type CallToolResult,
  ErrorCode,
  type JSONRPCMessage,
  ListToolsRequestSchema,
  type ListToolsResult,
} from '@modelcontextprotocol/sdk/types.js';
import type {
  ExternalLibraryGet,
  ExternalLibraryIdentity,
  ExternalLibraryList,
  ExternalLibraryOperation,
  ExternalLibraryQueries,
} from '@scholoom/library/node';
import { compileSchema, OperationError } from '@scholoom/protocol/core';
import { libraryOperations } from '@scholoom/protocol/library';

const listParams = libraryOperations['library.list'].params.properties;
const getParams = libraryOperations['library.get'].params;
const tools = {
  'library.list': {
    name: 'library_list',
    description: 'List bibliographic records in the library assigned to this connection.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { ...listParams.query, maxLength: 200 },
        limit: listParams.limit,
        offset: { ...listParams.offset, maximum: Number.MAX_SAFE_INTEGER },
      },
    },
  },
  'library.get': {
    name: 'library_get',
    description: 'Read one bibliographic record by its source ID.',
    inputSchema: { ...getParams, required: [...getParams.required] },
  },
} as const satisfies Record<ExternalLibraryOperation, ListToolsResult['tools'][number]>;
const isList = compileSchema<ExternalLibraryList>(tools['library.list'].inputSchema);
const isGet = compileSchema<ExternalLibraryGet>(tools['library.get'].inputSchema);

const publicCodes = new Set([
  'instanceMismatch',
  'invalidRequest',
  'notFound',
  'permissionDenied',
  'resourceLimit',
  'unavailable',
]);
function problem(error: unknown): CallToolResult {
  const reason = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  const code =
    reason === 'objectDeleted'
      ? 'notFound'
      : typeof reason === 'string' && publicCodes.has(reason)
        ? reason
        : 'unavailable';
  return { isError: true, structuredContent: { code }, content: [{ type: 'text', text: code }] };
}

export const requestBytes = 16 * 1024;
export const maxConcurrent = 16;
export const requestWaitMs = 5000;
const ticketKey = 'scholoom.local/response';

export function connectionIdentity(subject: ExternalLibraryIdentity | undefined) {
  if (!subject) return;
  const { callerId, libraryId, recipientId } = subject;
  if (
    [callerId, libraryId, recipientId].every((value) => typeof value === 'string' && value.trim())
  )
    return Object.freeze({ callerId, libraryId, recipientId });
}

export function untilAbort<T>(work: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const stopped = () => reject(new OperationError('unavailable', 'Request expired'));
    if (signal.aborted) stopped();
    else signal.addEventListener('abort', stopped, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stopped));
  });
}

export function libraryMcpTools(
  queries: ExternalLibraryQueries,
  identity: ExternalLibraryIdentity,
  connected: () => boolean,
  reads = { active: 0 },
) {
  const server = new Server(
    { name: 'scholoom-library', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );
  const replies = new Map<number, () => CallToolResult | ListToolsResult>();
  let ticket = 0;

  // The SDK handles the envelope. Only the transport's write can release the data.
  function stage(signal: AbortSignal, publish: () => CallToolResult | ListToolsResult) {
    signal.throwIfAborted();
    if (replies.size >= maxConcurrent) throw new OperationError('resourceLimit', 'Response limit');
    const key = ++ticket;
    const discard = () => replies.delete(key);
    signal.addEventListener('abort', discard, { once: true });
    replies.set(key, () => {
      signal.removeEventListener('abort', discard);
      signal.throwIfAborted();
      return publish();
    });
    return { _meta: { [ticketKey]: key } };
  }

  server.setRequestHandler(ListToolsRequestSchema, (_request, { signal }) => ({
    tools: [],
    ...stage(signal, () => ({
      tools: connected() ? queries.available(identity).map((operation) => tools[operation]) : [],
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    try {
      if (!connected()) throw new OperationError('permissionDenied', 'Connection revoked');
      let read: ReturnType<ExternalLibraryQueries['list'] | ExternalLibraryQueries['get']>;
      const args = params.arguments ?? {};
      if (reads.active >= maxConcurrent) throw new OperationError('resourceLimit', 'Query limit');
      const expiresAt = performance.now() + requestWaitMs;
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(requestWaitMs)]);
      if (params.name === tools['library.list'].name && isList(args)) {
        read = queries.list(identity, args);
      } else if (params.name === tools['library.get'].name && isGet(args)) {
        read = queries.get(identity, args);
      } else {
        throw new OperationError('invalidRequest', 'Invalid tool or arguments');
      }
      reads.active++;
      const result = await untilAbort<Awaited<typeof read>>(
        read.finally(() => reads.active--),
        deadline,
      );
      return {
        content: [],
        ...stage(deadline, () => {
          if (performance.now() >= expiresAt)
            throw new OperationError('unavailable', 'Query expired');
          if (!connected()) throw new OperationError('permissionDenied', 'Connection revoked');
          result.verify();
          if ('error' in result) return problem(result.error);
          return {
            structuredContent: result.value,
            content: [{ type: 'text', text: JSON.stringify(result.value) }],
          };
        }),
      };
    } catch (error) {
      return problem(error);
    }
  });

  function publish(message: JSONRPCMessage): JSONRPCMessage {
    if ('error' in message) {
      const { code } = message.error;
      return {
        jsonrpc: '2.0',
        id: message.id,
        error: {
          code,
          message: code === ErrorCode.MethodNotFound ? 'Method not found' : 'MCP request failed',
        },
      };
    }
    if (!('result' in message)) return message;
    const key = message.result._meta?.[ticketKey];
    if (typeof key !== 'number') return message;
    const send = replies.get(key);
    replies.delete(key);
    try {
      if (!send) throw new OperationError('unavailable', 'Response expired');
      return { ...message, result: send() };
    } catch (error) {
      return { ...message, result: problem(error) };
    }
  }

  return { server, publish };
}
