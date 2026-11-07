import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { WebSocket, WebSocketServer } from 'ws';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import { ManualApplication } from '../../apps/kernel/dist/manual.js';
import { startKernelServer } from '../../apps/kernel/dist/server.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { type BusinessParams, protocolVersion } from '../../packages/protocol/dist/index.js';
import { runKernel } from '../kernel-fixture.js';
import { createModelServer } from '../model-server.js';

const statusFor = (root: string) => ({
  protocolVersion,
  nodeVersion: process.versions.node,
  processId: process.pid,
  instanceId: randomUUID(),
  dataDirectory: root,
  startedAt: new Date().toISOString(),
  state: 'running' as const,
});
const grants = { read: true, write: true, send: false, autoBackup: false };

test('manual collection RPC protects concurrent moves and persists the original outcome', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-collections-manual-'));
  const app = new ManualApplication(root);
  await app.initialize();
  assert(!('harness' in app));
  const status = statusFor(root);
  const server = await startKernelServer(status, () => app.close(), app);
  const endpoint = { ...status, url: server.url, token: server.token };
  const clients = [createKernelClient(endpoint), createKernelClient(endpoint)];
  try {
    await Promise.all(clients.map((client) => client.connect()));
    const [first, second] = clients;
    assert(first && second);
    await first.call('library.grant', grants);
    const libraryId = (await first.call('library.status', {})).id;
    const a = await first.call('library.saveCollection', { name: 'Alpha' });
    const b = await first.call('library.saveCollection', { name: 'Beta' });
    const [left, right] = await Promise.all([
      first.call('library.editCollection', {
        libraryId,
        requestId: randomUUID(),
        collectionId: a.id,
        expectedRevision: 1,
        changes: { parentId: b.id },
      }),
      second.call('library.editCollection', {
        libraryId,
        requestId: randomUUID(),
        collectionId: b.id,
        expectedRevision: 1,
        changes: { parentId: a.id },
      }),
    ]);
    expect([left.state, right.state].sort()).toEqual(['committed', 'rejected']);
    const currentA = await first.call('library.collection', { libraryId, collectionId: a.id });
    const currentB = await first.call('library.collection', { libraryId, collectionId: b.id });
    expect(currentA.parentId === b.id && currentB.parentId === a.id).toBe(false);
    for (const receipt of [left, right])
      expect(
        (
          await second.call('library.collectionEditResult', {
            libraryId,
            requestId: receipt.requestId,
          })
        ).outcome,
      ).toEqual(receipt);
    await first.call('library.grant', { ...grants, write: false });
    await expect(
      second.call('library.editCollection', {
        libraryId,
        requestId: randomUUID(),
        collectionId: a.id,
        expectedRevision: currentA.revision,
        changes: { name: 'Denied' },
      }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    expect(await first.call('library.collection', { libraryId, collectionId: a.id })).toEqual(
      currentA,
    );
  } finally {
    for (const client of clients) client.dispose();
    await server.stop();
    await rm(root, { recursive: true });
  }
});

test('a committed collection response lost on the wire is read back after kernel restart without replay', async () => {
  const root = test.info().outputPath('profile');
  let running = await runKernel(root, 'start');
  assert(running.state === 'running');
  let client = createKernelClient(running.endpoint);
  const http = createServer();
  const relay = new WebSocketServer({ server: http });
  const sockets = new Set<WebSocket>();
  let forwarded = 0;
  let gate: ReturnType<typeof createKernelClient> | undefined;
  try {
    await client.connect();
    await client.call('library.grant', grants);
    const libraryId = (await client.call('library.status', {})).id;
    const collection = await client.call('library.saveCollection', { name: 'Original' });
    const input = {
      libraryId,
      requestId: randomUUID(),
      collectionId: collection.id,
      expectedRevision: 1,
      changes: { name: 'Recovered' },
    };
    const endpoint = running.endpoint;
    relay.on('connection', (incoming) => {
      const upstream = new WebSocket(endpoint.url);
      sockets.add(incoming);
      sockets.add(upstream);
      const queued: string[] = [];
      let editId: number | string | undefined;
      upstream.on('open', () => {
        for (const text of queued) upstream.send(text);
      });
      incoming.on('message', (bytes) => {
        const text = bytes.toString(),
          message = JSON.parse(text);
        if (message.method === 'library.editCollection') {
          editId = message.id;
          forwarded++;
        }
        if (upstream.readyState === WebSocket.OPEN) upstream.send(text);
        else queued.push(text);
      });
      upstream.on('message', (bytes) => {
        const text = bytes.toString(),
          message = JSON.parse(text);
        if (editId !== undefined && message.id === editId) {
          incoming.terminate();
          upstream.terminate();
          return;
        }
        if (incoming.readyState === WebSocket.OPEN) incoming.send(text);
      });
      incoming.on('error', () => {});
      upstream.on('error', () => incoming.terminate());
      incoming.on('close', () => upstream.terminate());
      upstream.on('close', () => incoming.close());
    });
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    gate = createKernelClient({
      ...endpoint,
      url: `ws://127.0.0.1:${(http.address() as AddressInfo).port}/`,
    });
    await gate.connect();
    await expect(gate.call('library.editCollection', input)).rejects.toMatchObject({
      code: 'outcomeUnknown',
    });
    expect(forwarded).toBe(1);
    gate.dispose();
    gate = undefined;
    const result = await client.call('library.collectionEditResult', {
      libraryId,
      requestId: input.requestId,
    });
    expect(result.outcome).toMatchObject({ state: 'committed', status: 'applied', revision: 2 });
    await client.shutdown();
    client.dispose();
    await expect.poll(async () => (await runKernel(root, 'status')).state).toBe('stopped');
    running = await runKernel(root, 'start');
    assert(running.state === 'running');
    client = createKernelClient(running.endpoint);
    await client.connect();
    await client.call('library.grant', grants);
    expect(
      await client.call('library.collectionEditResult', { libraryId, requestId: input.requestId }),
    ).toEqual(result);
    expect(await client.call('library.editCollection', input)).toEqual(result.outcome);
    expect(
      await client.call('library.collection', { libraryId, collectionId: collection.id }),
    ).toMatchObject({ name: 'Recovered', revision: 2 });
    await client.shutdown();
    await expect.poll(async () => (await runKernel(root, 'status')).state).toBe('stopped');
  } finally {
    gate?.dispose();
    for (const socket of sockets) socket.terminate();
    await new Promise<void>((resolve) => relay.close(() => resolve()));
    if (http.listening) await new Promise<void>((resolve) => http.close(() => resolve()));
    try {
      if ((await runKernel(root, 'status')).state === 'running') await client.shutdown();
    } finally {
      client.dispose();
    }
  }
});

test('the host bound collection Agent tool shares authority and preserves send and trust restrictions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-collection-agent-'));
  const projectRoot = await mkdtemp(join(tmpdir(), 'scholoom-collection-project-'));
  let input: BusinessParams<'library.editCollection'> | undefined;
  const model = await createModelServer({
    respond: ({ user, calls }) => {
      if (user.includes('COLLECTION_AGENT') && input && !calls.includes('library_editCollection'))
        return { tool: { name: 'library_editCollection', input: { ...input } } };
      return { text: 'Collection checked.' };
    },
  });
  const app = new KernelApplication(root, {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  await app.initialize();
  const status = statusFor(root),
    server = await startKernelServer(status, () => app.close(), app);
  const client = createKernelClient({ ...status, url: server.url, token: server.token });
  try {
    await client.connect();
    await client.call('library.grant', { ...grants, send: true });
    const libraryId = (await client.call('library.status', {})).id;
    const collection = await client.call('library.saveCollection', { name: 'Before agent' });
    const project = await client.call('project.create', {
      path: join(projectRoot, 'project'),
      trust: 'trusted',
    });
    const run = async () => {
      const session = await client.call('session.create', { projectId: project.id });
      const scope = { projectId: project.id, sessionId: session.id };
      await client.call('session.send', {
        ...scope,
        instructionId: randomUUID(),
        text: 'COLLECTION_AGENT edit',
        materials: [],
      });
      await expect
        .poll(async () => (await client.call('workbench.snapshot', scope)).run?.state, {
          timeout: 30000,
        })
        .toBe('completed');
      return (await client.call('workbench.snapshot', scope)).messages
        .filter((m) => m.tool?.name === 'library_editCollection')
        .at(-1);
    };
    input = {
      libraryId,
      requestId: randomUUID(),
      collectionId: collection.id,
      expectedRevision: 1,
      changes: { name: 'Agent renamed' },
    };
    const applied = await run();
    expect(applied?.state).toBe('complete');
    expect(JSON.parse(applied?.tool?.output ?? '{}')).toMatchObject({
      state: 'committed',
      revision: 2,
    });
    await client.call('library.grant', { ...grants, send: false });
    input = { ...input, requestId: randomUUID(), expectedRevision: 2, changes: { name: 'Denied' } };
    const denied = await run();
    expect(denied?.state).toBe('error');
    expect(JSON.parse(denied?.tool?.output ?? '{}')).toMatchObject({
      error: { code: 'permissionDenied' },
    });
    expect(
      (await client.call('library.collectionEditResult', { libraryId, requestId: input.requestId }))
        .outcome.state,
    ).toBe('notFound');
    await client.call('project.grant', {
      projectId: project.id,
      trust: 'restricted',
      autoBackup: false,
    });
    const session = await client.call('session.create', { projectId: project.id });
    await expect(
      client.call('session.send', {
        projectId: project.id,
        sessionId: session.id,
        instructionId: randomUUID(),
        text: 'COLLECTION_AGENT denied',
        materials: [],
      }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    expect(
      await client.call('library.collection', { libraryId, collectionId: collection.id }),
    ).toMatchObject({ name: 'Agent renamed', revision: 2 });
  } finally {
    client.dispose();
    await server.stop();
    await model.close();
    await rm(root, { recursive: true });
    await rm(projectRoot, { recursive: true });
  }
});
