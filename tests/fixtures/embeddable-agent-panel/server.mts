// Trusted host for the embeddable panel fixture. The renderer only reaches the bound
// session through the narrow routes below; scope and credentials stay in this process.
import { access, readFile, realpath } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, isAbsolute, join, relative, sep } from 'node:path';

import type { AgentResult } from '@scholoom/agent-ui';
import type {
  BusinessInputs,
  BusinessOutputs,
  HarnessSnapshot,
  Run,
  WorkbenchChange,
} from '@scholoom/protocol';
import type { Artifact } from '@scholoom/protocol/projects';
import type { ResourceDescriptor } from '@scholoom/protocol/resources';

export type { AgentResult } from '@scholoom/agent-ui';

export type AgentPanelSnapshot = Pick<
  HarnessSnapshot,
  'messages' | 'artifacts' | 'run' | 'nextBefore' | 'cancelToken'
> & { key: string; sessionId: string };

export interface AgentPanelOpen {
  kind: 'resource' | 'artifact';
  name: string;
  content: string;
  truncated: boolean;
}

/** One session already selected by the host; the renderer never names it. */
export interface EmbeddableSessionPort {
  readonly key: string;
  readonly projectId: string;
  readonly sessionId: string;
  snapshot(input?: {
    before?: string | undefined;
    limit?: number | undefined;
  }): Promise<AgentPanelSnapshot>;
  send(input: {
    instructionId: string;
    text: string;
  }): Promise<{ instructionId: string; runId: string }>;
  cancel(input: { cancelToken: string }): Promise<void>;
  open(result: AgentResult): Promise<AgentPanelOpen>;
  watch(signal: AbortSignal): AsyncIterableIterator<void>;
  close(): Promise<void>;
}

/** Structural view of the product client; the fixture never depends on its package. */
export interface EmbeddableKernelClient {
  call(
    method: 'workbench.watch',
    params: BusinessInputs['workbench.watch'],
  ): Promise<BusinessOutputs['workbench.watch']>;
  call(
    method: 'workbench.snapshot',
    params: BusinessInputs['workbench.snapshot'],
  ): Promise<BusinessOutputs['workbench.snapshot']>;
  call(
    method: 'session.send',
    params: BusinessInputs['session.send'],
  ): Promise<BusinessOutputs['session.send']>;
  call(
    method: 'session.cancel',
    params: BusinessInputs['session.cancel'],
  ): Promise<BusinessOutputs['session.cancel']>;
  call(
    method: 'resources.read',
    params: BusinessInputs['resources.read'],
  ): Promise<BusinessOutputs['resources.read']>;
  call(
    method: 'resources.describe',
    params: BusinessInputs['resources.describe'],
  ): Promise<BusinessOutputs['resources.describe']>;
  call(
    method: 'files.resolve',
    params: BusinessInputs['files.resolve'],
  ): Promise<BusinessOutputs['files.resolve']>;
  subscribeChanges(listener: (change: WorkbenchChange) => void): () => void;
  subscribe(listener: () => void): () => void;
}

export interface StandaloneSessionOptions {
  projectId: string;
  stateDirectory: string;
  sessionId?: string | undefined;
  workerEntry?: URL | undefined;
}

export interface EmbeddablePanelFixture {
  url: string;
  key: string;
  sessionId: string;
  port: EmbeddableSessionPort;
  /** Host-only outage: ends live SSE streams so the browser reconnects. */
  disconnectObservers(): Promise<void>;
  close(): Promise<void>;
}

type HarnessLike = {
  callSession(
    method: 'session.create',
    input: { projectId: string; title?: string },
  ): Promise<{ id: string }>;
  callSession(
    method: 'session.check',
    input: { projectId: string; sessionId: string },
  ): Promise<{ id: string }>;
  callSession(
    method: 'session.send',
    input: {
      projectId: string;
      sessionId: string;
      instructionId: string;
      text: string;
      materials: string[];
    },
  ): Promise<{ instructionId: string; runId: string }>;
  callSession(
    method: 'session.cancel',
    input: { projectId: string; sessionId: string; cancelToken: string },
  ): Promise<{ ok: boolean }>;
  callSession(
    method: 'session.snapshot',
    input: { projectId: string; sessionId: string; before?: string; limit?: number },
  ): Promise<HarnessSnapshot>;
  watchSession(scope: {
    projectId: string;
    sessionId: string;
  }): AsyncIterableIterator<{ projectId: string; sessionId: string; revision: number }>;
  close(): Promise<void>;
};

type HarnessModuleLike = {
  createHarness(options: unknown): Promise<HarnessLike>;
  createHostModel(options: { selection: Record<string, unknown> }): unknown;
};

class FixtureError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'FixtureError';
    this.code = code;
  }
}

const MAX_BODY_BYTES = 256 * 1024;
const MAX_OPEN_BYTES = 262144;
const BASE = '/__agent-panel';

async function repositoryFallback(path: string): Promise<string | undefined> {
  try {
    await access(new URL('../../../pnpm-workspace.yaml', import.meta.url));
    return new URL(path, import.meta.url).href;
  } catch {
    return undefined;
  }
}

/** Packages resolve first; copied standalone scripts never fall back to repo sources. */
async function loadModule<T>(specifier: string, fallback: string): Promise<T> {
  let reason = 'unknown';
  try {
    return (await import(import.meta.resolve(specifier))) as T;
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  }
  const fallbackUrl = await repositoryFallback(fallback);
  if (fallbackUrl) {
    try {
      return (await import(fallbackUrl)) as T;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
  }
  throw new FixtureError('unavailable', `无法载入模块 ${specifier}: ${reason}`);
}

function requireText(value: unknown, name: string, max = 32768): string {
  if (typeof value !== 'string' || !value.trim())
    throw new FixtureError('invalidRequest', `${name} 无效。`);
  if (value.length > max) throw new FixtureError('invalidRequest', `${name} 过长。`);
  return value;
}

function requireIdentifier(value: unknown, name: string): string {
  const text = requireText(value, name, 1024);
  if (text.trim() !== text) throw new FixtureError('invalidRequest', `${name} 无效。`);
  return text;
}

function toPanelSnapshot(
  port: { key: string; sessionId: string },
  raw: HarnessSnapshot,
): AgentPanelSnapshot {
  return {
    key: port.key,
    sessionId: port.sessionId,
    messages: raw.messages ?? [],
    artifacts: raw.artifacts ?? [],
    ...(raw.run ? { run: raw.run } : {}),
    ...(raw.nextBefore ? { nextBefore: raw.nextBefore } : {}),
    ...(raw.cancelToken ? { cancelToken: raw.cancelToken } : {}),
  };
}

function resourceCandidates(run: Run | undefined): ResourceDescriptor[] {
  const evidence = run?.graphProgress?.evidence;
  if (!evidence) return [];
  const candidates: ResourceDescriptor[] = [];
  for (const entry of evidence.results ?? []) candidates.push(entry.resource);
  for (const entry of evidence.roleResults ?? []) candidates.push(entry.result.resource);
  for (const entry of evidence.creations ?? [])
    if ('resource' in entry) candidates.push(entry.resource);
  return candidates;
}

/** The renderer may only open a result the selected session actually produced. */
function verifyOpenable(
  snapshot: AgentPanelSnapshot,
  result: AgentResult,
  sameResourceRef: (left: unknown, right: unknown) => boolean,
): { kind: 'resource'; resource: ResourceDescriptor } | { kind: 'artifact'; artifact: Artifact } {
  if (result.kind === 'resource') {
    const resource = resourceCandidates(snapshot.run).find(
      (candidate) =>
        sameResourceRef(candidate.ref, result.resource.ref) &&
        candidate.basis === result.resource.basis,
    );
    if (!resource) throw new FixtureError('notFound', '该结果不属于当前会话。');
    if (!resource.capabilities.read || resource.unavailableReason)
      throw new FixtureError('permissionDenied', '当前无权读取该成果。');
    return { kind: 'resource', resource };
  }
  const artifact = snapshot.artifacts.find(
    (candidate) =>
      candidate.path === result.artifact.path &&
      candidate.runId === result.artifact.runId &&
      (!result.artifact.fileId || candidate.fileId === result.artifact.fileId),
  );
  if (!artifact) throw new FixtureError('notFound', '该产物不属于当前会话。');
  if (artifact.state !== 'linked')
    throw new FixtureError('permissionDenied', '该产物尚未确认，不能打开。');
  return { kind: 'artifact', artifact };
}

export async function createStandaloneSessionPort(
  options: StandaloneSessionOptions,
): Promise<EmbeddableSessionPort> {
  const harnessModule = await loadModule<HarnessModuleLike>(
    '@scholoom/harness/node',
    '../../../packages/harness/dist/node.js',
  );
  const harness = await harnessModule.createHarness({
    projectId: options.projectId,
    stateDirectory: options.stateDirectory,
    workerEntry: options.workerEntry ?? new URL('./worker.mts', import.meta.url),
    model: harnessModule.createHostModel({
      selection: { adapter: 'fixture', model: 'embeddable-fixture' },
    }),
  });
  const session = options.sessionId
    ? await harness.callSession('session.check', {
        projectId: options.projectId,
        sessionId: options.sessionId,
      })
    : await harness.callSession('session.create', { projectId: options.projectId });
  const scope = { projectId: options.projectId, sessionId: session.id };
  const key = `embed:${scope.projectId}:${scope.sessionId}`;
  const port: EmbeddableSessionPort = {
    key,
    ...scope,
    async snapshot(input) {
      const raw = await harness.callSession('session.snapshot', {
        ...scope,
        ...(input?.before ? { before: input.before } : {}),
        ...(input?.limit ? { limit: input.limit } : {}),
      });
      return toPanelSnapshot(port, raw);
    },
    async send(input) {
      return harness.callSession('session.send', {
        ...scope,
        instructionId: requireIdentifier(input.instructionId, '指令身份'),
        text: requireText(input.text, '指令正文'),
        materials: [],
      });
    },
    async cancel(input) {
      const token = requireIdentifier(input.cancelToken, '取消凭据');
      const current = await port.snapshot();
      if (!current.cancelToken || current.cancelToken !== token)
        throw new FixtureError('instanceMismatch', '执行已变化，请刷新后核对。');
      await harness.callSession('session.cancel', { ...scope, cancelToken: token });
    },
    async open() {
      throw new FixtureError('unavailable', '独立夹具不提供成果打开；请在共享内核宿主中验证。');
    },
    watch(signal) {
      const iterator = harness.watchSession(scope);
      const stop = () => {
        void iterator.return?.();
      };
      signal.addEventListener('abort', stop, { once: true });
      return {
        [Symbol.asyncIterator]() {
          return this;
        },
        async next() {
          if (signal.aborted) return { done: true, value: undefined };
          const update = await iterator.next();
          if (update.done) return { done: true, value: undefined };
          return { done: false, value: undefined };
        },
        async return() {
          signal.removeEventListener('abort', stop);
          await iterator.return?.();
          return { done: true, value: undefined };
        },
      };
    },
    async close() {
      await harness.close();
    },
  };
  return port;
}

export async function createKernelSessionPort(options: {
  client: EmbeddableKernelClient;
  projectId: string;
  sessionId: string;
}): Promise<EmbeddableSessionPort> {
  const protocol = await loadModule<{
    sameResourceRef: (left: unknown, right: unknown) => boolean;
  }>('@scholoom/protocol/resources', '../../../packages/protocol/dist/resources.js');
  const { client } = options;
  const scope = { projectId: options.projectId, sessionId: options.sessionId };
  const key = `embed:${scope.projectId}:${scope.sessionId}`;
  const port: EmbeddableSessionPort = {
    key,
    ...scope,
    async snapshot(input) {
      const common = {
        ...scope,
        ...(input?.limit ? { limit: input.limit } : {}),
      };
      // A fresh page also re-establishes the socket's watch after client reconnect.
      const raw = input?.before
        ? await client.call('workbench.snapshot', { ...common, before: input.before })
        : await client.call('workbench.watch', {
            ...common,
            includeSessions: false,
            includeCancelToken: true,
            navigationProjectIds: [scope.projectId],
          });
      return toPanelSnapshot(port, raw);
    },
    async send(input) {
      return client.call('session.send', {
        ...scope,
        instructionId: requireIdentifier(input.instructionId, '指令身份'),
        text: requireText(input.text, '指令正文'),
        materials: [],
      });
    },
    async cancel(input) {
      const token = requireIdentifier(input.cancelToken, '取消凭据');
      const current = await port.snapshot();
      if (!current.cancelToken || current.cancelToken !== token)
        throw new FixtureError('instanceMismatch', '执行已变化，请刷新后核对。');
      await client.call('session.cancel', { ...scope, cancelToken: token });
    },
    async open(result) {
      const snapshot = await port.snapshot();
      const verified = verifyOpenable(snapshot, result, protocol.sameResourceRef);
      if (verified.kind === 'resource') {
        const read = await client.call('resources.read', {
          ref: verified.resource.ref,
          basis: verified.resource.basis,
          encoding: 'utf8',
          offset: 0,
          limit: MAX_OPEN_BYTES,
        });
        return {
          kind: 'resource',
          name: verified.resource.name,
          content: read.data,
          truncated: read.truncated,
        };
      }
      const artifact = verified.artifact;
      if (!artifact.fileId) throw new FixtureError('notFound', '该产物没有可核对的文件身份。');
      const located = await client.call('files.resolve', {
        projectId: scope.projectId,
        fileIds: [artifact.fileId],
      });
      const location = located[0];
      if (location?.state !== 'present')
        throw new FixtureError('notFound', '该产物当前位置不可用。');
      const descriptor = await client.call('resources.describe', {
        locator: {
          source: 'project',
          projectId: scope.projectId,
          fileId: artifact.fileId,
          path: location.path,
        },
      });
      const read = await client.call('resources.read', {
        ref: descriptor.ref,
        basis: descriptor.basis,
        encoding: 'utf8',
        offset: 0,
        limit: MAX_OPEN_BYTES,
      });
      return {
        kind: 'artifact',
        name: artifact.path,
        content: read.data,
        truncated: read.truncated,
      };
    },
    watch(signal) {
      let pending = false;
      let waiting: (() => void) | undefined;
      let closed = false;
      const wake = () => {
        if (closed) return;
        pending = true;
        const resume = waiting;
        waiting = undefined;
        resume?.();
      };
      const onChange = (change: WorkbenchChange) => {
        if (
          change.resync ||
          (change.projectId === scope.projectId && change.sessionId === scope.sessionId)
        )
          wake();
      };
      const unsubscribeChanges = client.subscribeChanges(onChange);
      const unsubscribeConnection = client.subscribe(wake);
      const onAbort = () => wake();
      signal.addEventListener('abort', onAbort, { once: true });
      return {
        [Symbol.asyncIterator]() {
          return this;
        },
        async next() {
          if (closed) return { done: true, value: undefined };
          if (!pending)
            await new Promise<void>((resolve) => {
              waiting = resolve;
            });
          if (closed) return { done: true, value: undefined };
          pending = false;
          return { done: false, value: undefined };
        },
        async return() {
          closed = true;
          signal.removeEventListener('abort', onAbort);
          unsubscribeChanges();
          unsubscribeConnection();
          waiting?.();
          return { done: true, value: undefined };
        },
      };
    },
    async close() {},
  };
  return port;
}

const bridgeSource = `(() => {
  if ('scholoomAgentPanel' in globalThis) return;
  const base = '/__agent-panel';
  const call = async (path, body) => {
    const response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      credentials: 'same-origin',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error((payload.error && payload.error.message) || '面板请求失败。');
    return payload;
  };
  const sendInstruction = async (input) => {
    const response = await fetch(base + '/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instructionId: String(input && input.instructionId),
        text: String(input && input.text),
      }),
      credentials: 'same-origin',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (payload.error && typeof payload.error.code === 'string') return { error: payload.error };
      throw new Error((payload.error && payload.error.message) || '面板请求失败。');
    }
    return payload;
  };
  const bridge = {
    transport: 'browser',
    snapshot: async (input) => {
      const query = new URLSearchParams();
      if (input && input.before) query.set('before', String(input.before));
      if (input && input.limit) query.set('limit', String(input.limit));
      const suffix = query.toString();
      return call('/snapshot' + (suffix ? '?' + suffix : ''));
    },
    send: (input) => sendInstruction(input),
    cancel: (input) => call('/cancel', { cancelToken: String(input && input.cancelToken) }),
    open: (result) => call('/open', result),
    subscribe: (listener) => {
      const source = new EventSource(base + '/events');
      const notify = (connected) => {
        try {
          listener(connected);
        } catch {}
      };
      source.onopen = () => notify(true);
      source.onerror = () => notify(false);
      source.onmessage = () => notify(true);
      return () => {
        source.onopen = null;
        source.onerror = null;
        source.onmessage = null;
        source.close();
      };
    },
  };
  Object.defineProperty(globalThis, 'scholoomAgentPanel', {
    value: Object.freeze(bridge),
    configurable: false,
    writable: false,
  });
})();
`;

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  response.end(body);
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' && code ? code : 'unavailable';
}

function errorStatus(code: string): number {
  if (code === 'invalidRequest') return 400;
  if (code === 'permissionDenied' || code === 'credentialUnavailable') return 403;
  if (code === 'notFound') return 404;
  if (code === 'instanceMismatch' || code === 'contentChanged') return 409;
  if (code === 'tooLarge') return 413;
  if (code === 'resourceLimit') return 429;
  if (code === 'unavailable' || code === 'shuttingDown') return 503;
  return 500;
}

function sendError(response: ServerResponse, error: unknown): void {
  const code = errorCode(error);
  const message = error instanceof Error ? error.message : '面板请求失败。';
  sendJson(response, errorStatus(code), { error: { code, message } });
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    size += buffer.byteLength;
    if (size > MAX_BODY_BYTES) throw new FixtureError('tooLarge', '请求体过大。');
    chunks.push(buffer);
  }
  if (!size) throw new FixtureError('invalidRequest', '请求体缺失。');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new FixtureError('invalidRequest', '请求体不是有效 JSON。');
  }
}

function objectOf(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new FixtureError('invalidRequest', '请求参数无效。');
  return value as Record<string, unknown>;
}

/** One queued SSE write at most: a slow reader pauses the observer instead of buffering. */
function writeEvent(
  response: ServerResponse,
  controller: AbortController,
  chunk: string,
): Promise<void> {
  if (controller.signal.aborted || response.destroyed) return Promise.resolve();
  if (response.write(chunk)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      response.off('drain', done);
      response.off('close', done);
      controller.signal.removeEventListener('abort', done);
      resolve();
    };
    response.once('drain', done);
    response.once('close', done);
    controller.signal.addEventListener('abort', done, { once: true });
  });
}

export async function startEmbeddablePanelFixture(options: {
  staticRoot: string;
  port: EmbeddableSessionPort;
}): Promise<EmbeddablePanelFixture> {
  const root = await realpath(options.staticRoot);
  const port = options.port;
  const streams = new Set<AbortController>();
  let closed = false;

  const serveStatic = async (
    request: IncomingMessage,
    response: ServerResponse,
    pathname: string,
  ) => {
    if (!['GET', 'HEAD'].includes(request.method ?? '')) {
      response.writeHead(405).end();
      return;
    }
    const target = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolved = await realpath(join(root, target)).catch(() => undefined);
    if (!resolved) {
      response.writeHead(404).end();
      return;
    }
    const local = relative(root, resolved);
    if (local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local)) {
      response.writeHead(403).end();
      return;
    }
    const bytes = await readFile(resolved);
    const type = contentTypes[extname(resolved)] ?? 'application/octet-stream';
    const body = type.startsWith('text/html')
      ? Buffer.from(
          bytes
            .toString('utf8')
            .replace('</head>', `<script src="${BASE}/bridge.js"></script></head>`),
          'utf8',
        )
      : bytes;
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Length': body.byteLength,
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  };

  const serveEvents = async (request: IncomingMessage, response: ServerResponse) => {
    const controller = new AbortController();
    streams.add(controller);
    request.once('close', () => controller.abort());
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    response.write(': ready\n\n');
    const iterator = port.watch(controller.signal);
    try {
      for await (const _ of iterator) {
        if (controller.signal.aborted) break;
        await writeEvent(response, controller, 'data: {}\n\n');
      }
    } catch {
      // The stream ends; EventSource reports the disconnect to the bridge.
    } finally {
      await iterator.return?.();
      streams.delete(controller);
      if (!response.writableEnded) response.end();
    }
  };

  const server = createServer((request, response) => {
    void (async () => {
      try {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        const host = request.headers.host;
        const listenPort = (server.address() as AddressInfo).port;
        if (host !== `127.0.0.1:${listenPort}` && host !== `localhost:${listenPort}`) {
          response.writeHead(403).end();
          return;
        }
        const site = request.headers['sec-fetch-site'];
        if (site && site !== 'same-origin' && site !== 'none') {
          response.writeHead(403).end();
          return;
        }
        const origin = request.headers.origin;
        if (origin && origin !== `http://${host}`) {
          response.writeHead(403).end();
          return;
        }
        if (url.pathname === `${BASE}/bridge.js`) {
          const body = Buffer.from(bridgeSource, 'utf8');
          response.writeHead(200, {
            'Content-Type': 'text/javascript; charset=utf-8',
            'Content-Length': body.byteLength,
            'Cache-Control': 'no-store',
          });
          response.end(body);
          return;
        }
        if (url.pathname === `${BASE}/events`) {
          await serveEvents(request, response);
          return;
        }
        if (url.pathname === `${BASE}/snapshot` && request.method === 'GET') {
          const before = url.searchParams.get('before') ?? undefined;
          const limit = Number(url.searchParams.get('limit') ?? '') || undefined;
          sendJson(
            response,
            200,
            await port.snapshot({ ...(before ? { before } : {}), ...(limit ? { limit } : {}) }),
          );
          return;
        }
        if (request.method === 'POST') {
          const body = objectOf(await readJson(request));
          if (url.pathname === `${BASE}/send`) {
            const sent = await port.send({
              instructionId: requireIdentifier(body.instructionId, '指令身份'),
              text: requireText(body.text, '指令正文'),
            });
            sendJson(response, 200, sent);
            return;
          }
          if (url.pathname === `${BASE}/cancel`) {
            await port.cancel({ cancelToken: requireIdentifier(body.cancelToken, '取消凭据') });
            sendJson(response, 200, { ok: true });
            return;
          }
          if (url.pathname === `${BASE}/open`) {
            const kind = requireText(body.kind, '结果类型');
            if (kind === 'resource')
              sendJson(
                response,
                200,
                await port.open({
                  kind: 'resource',
                  resource: objectOf(body.resource) as unknown as ResourceDescriptor,
                  ...(typeof body.role === 'string' ? { role: body.role } : {}),
                }),
              );
            else if (kind === 'artifact')
              sendJson(
                response,
                200,
                await port.open({
                  kind: 'artifact',
                  artifact: objectOf(body.artifact) as unknown as Artifact,
                }),
              );
            else throw new FixtureError('invalidRequest', '结果类型无效。');
            return;
          }
        }
        await serveStatic(request, response, url.pathname);
      } catch (error) {
        if (response.headersSent) response.end();
        else sendError(response, error);
      }
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${address.port}/`;
  return {
    url,
    key: port.key,
    sessionId: port.sessionId,
    port,
    async disconnectObservers() {
      const active = [...streams];
      for (const controller of active) controller.abort();
      const deadline = Date.now() + 1_000;
      while (active.some((controller) => streams.has(controller)) && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 5));
    },
    async close() {
      if (closed) return;
      closed = true;
      for (const controller of streams) controller.abort();
      streams.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections();
      await port.close();
    },
  };
}
