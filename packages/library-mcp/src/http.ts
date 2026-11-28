import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createTlsServer, type ServerOptions } from 'node:https';
import type { AddressInfo, Socket } from 'node:net';
import { Readable } from 'node:stream';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';
import type { ExternalLibraryIdentity, ExternalLibraryQueries } from '@scholoom/library/node';
import {
  connectionIdentity,
  libraryMcpTools,
  maxConcurrent,
  requestBytes,
  requestWaitMs,
  untilAbort,
} from './tools.js';

export type LibraryMcpHttpOptions = {
  enabled?: boolean;
  queries: ExternalLibraryQueries;
  authenticate(authorization: string): ExternalLibraryIdentity | undefined;
  port?: number;
  allowedOrigins?: readonly string[];
  https?: {
    hostname: string;
    origin: string;
    tls: Pick<ServerOptions, 'key' | 'cert' | 'pfx' | 'passphrase'>;
  };
};

export async function startLibraryMcpHttp(options: LibraryMcpHttpOptions) {
  if (options.enabled !== true) return undefined;
  const { authenticate, queries, https } = options;
  const origin = https && new URL(https.origin);
  if (
    https &&
    (origin?.protocol !== 'https:' ||
      origin.origin !== https.origin ||
      !https.hostname ||
      (!https.tls.pfx && !(https.tls.key && https.tls.cert)))
  ) {
    throw new Error(
      'Library MCP requires a bind address, public HTTPS origin and TLS credentials.',
    );
  }
  const port = options.port ?? (origin ? Number(origin.port || 443) : 0);
  const origins = new Set(options.allowedOrigins);
  if (origin) origins.add(origin.origin);
  let endpoint: URL;
  let stopping = false;
  let active = 0;
  const reads = { active: 0 };
  const requests = new Set<() => Promise<void>>();

  async function handle(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store');
    if (stopping) return response.writeHead(503).end();
    if (
      request.headersDistinct.host?.length !== 1 ||
      request.headers.host !== endpoint.host ||
      (request.headers.origin !== undefined && !origins.has(request.headers.origin))
    )
      return response.writeHead(403).end();
    if (request.url !== endpoint.pathname) return response.writeHead(404).end();
    const auth =
      request.headersDistinct.authorization?.length === 1
        ? request.headers.authorization
        : undefined;
    const identity =
      auth && /^Bearer [^\s,]+$/i.test(auth) ? connectionIdentity(authenticate(auth)) : undefined;
    if (!auth || !identity) return response.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end();
    if (request.method !== 'POST') return response.writeHead(405, { Allow: 'POST' }).end();
    if (active >= maxConcurrent) return response.writeHead(503).end();

    const { server, publish } = libraryMcpTools(
      queries,
      identity,
      () => {
        if (stopping || response.destroyed) return false;
        const current = authenticate(auth);
        return (
          !!current &&
          current.callerId === identity.callerId &&
          current.libraryId === identity.libraryId &&
          current.recipientId === identity.recipientId
        );
      },
      reads,
    );
    const transport = new WebStandardStreamableHTTPServerTransport({
      enableJsonResponse: true,
      maxRequestBodySize: requestBytes,
    });
    const disconnected = new AbortController();
    const signal = AbortSignal.any([disconnected.signal, AbortSignal.timeout(2 * requestWaitMs)]);
    const close = () => {
      disconnected.abort();
      return server.close();
    };
    const disconnect = () => void close();
    active++;
    requests.add(close);
    response.once('close', disconnect);
    try {
      await server.connect(transport);
      const headers = new Headers();
      for (const key of ['accept', 'content-type', 'content-length', 'mcp-protocol-version']) {
        const value = request.headers[key];
        if (typeof value === 'string') headers.set(key, value);
      }
      const reply = await untilAbort(
        transport.handleRequest(
          new Request(endpoint, {
            method: 'POST',
            headers,
            body: Readable.toWeb(request),
            duplex: 'half',
            signal,
          }),
        ),
        signal,
      );
      const payload = await reply.text();
      let body = payload;
      if (payload && reply.headers.get('content-type') === 'application/json') {
        const message = JSON.parse(payload) as JSONRPCMessage | JSONRPCMessage[];
        body = JSON.stringify(Array.isArray(message) ? message.map(publish) : publish(message));
      }
      if (!response.destroyed && !signal.aborted) {
        response.writeHead(reply.status, Object.fromEntries(reply.headers));
        response.end(body);
      }
    } finally {
      response.off('close', disconnect);
      requests.delete(close);
      active--;
      await close();
    }
  }

  const handler = (request: IncomingMessage, response: ServerResponse) => {
    void handle(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      if (!response.writableEnded) response.end();
    });
  };
  const timeouts = {
    requestTimeout: 2 * requestWaitMs,
    headersTimeout: requestWaitMs,
    connectionsCheckingInterval: 1000,
  };
  const listener = https
    ? createTlsServer({ ...https.tls, ...timeouts, handshakeTimeout: requestWaitMs }, handler)
    : createServer(timeouts, handler);
  const sockets = new Set<Socket>();
  listener.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  listener.maxConnections = 4 * maxConcurrent;
  listener.setTimeout(2 * requestWaitMs);
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(port, https?.hostname ?? '127.0.0.1', () => {
      const address = listener.address() as AddressInfo;
      endpoint = new URL('/mcp', origin ?? `http://127.0.0.1:${address.port}`);
      if (!origin) origins.add(endpoint.origin);
      listener.off('error', reject);
      resolve();
    });
  });

  let closing: Promise<void> | undefined;
  return {
    url: new URL(endpoint!),
    close: () => {
      if (closing) return closing;
      stopping = true;
      const stopped = new Promise<void>((resolve, reject) => {
        listener.close((error) => (error ? reject(error) : resolve()));
        for (const socket of sockets) socket.destroy();
      });
      closing = Promise.all([stopped, ...Array.from(requests, (close) => close())]).then(() => {});
      return closing;
    },
  };
}
