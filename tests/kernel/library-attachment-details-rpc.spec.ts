import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { WebSocket, WebSocketServer } from 'ws';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import { startKernelServer } from '../../apps/kernel/dist/server.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import {
  type AttachmentEditReceipt,
  type BusinessParams,
  type KernelEndpoint,
  protocolVersion,
} from '../../packages/protocol/dist/index.js';
import { runKernel } from '../kernel-fixture.js';
import { createModelServer } from '../model-server.js';

type KernelClient = ReturnType<typeof createKernelClient>;

const kernelStatus = (root: string) => ({
  protocolVersion,
  nodeVersion: process.versions.node,
  processId: process.pid,
  instanceId: randomUUID(),
  dataDirectory: root,
  startedAt: new Date().toISOString(),
  state: 'running' as const,
});

const toolOutput = (messages: readonly unknown[], name: string) => {
  const message = messages
    .map((item) => item as { state?: string; tool?: { name?: string; output?: string } })
    .filter((item) => item.tool?.name === name)
    .at(-1);
  return {
    state: message?.state,
    output: JSON.parse(message?.tool?.output ?? '{}') as Record<string, unknown>,
  };
};

async function start(directory: string) {
  const running = await runKernel(directory, 'start');
  assert(running.state === 'running', JSON.stringify({ state: running.state }));
  const client = createKernelClient(running.endpoint);
  await client.connect();
  return {
    endpoint: running.endpoint,
    client,
    stop: async () => {
      try {
        expect((await client.status()).instanceId).toBe(running.endpoint.instanceId);
        await client.shutdown();
        await expect.poll(async () => (await runKernel(directory, 'status')).state).toBe('stopped');
      } finally {
        client.dispose();
      }
    },
  };
}

async function seedAttachment(client: KernelClient, root: string) {
  await mkdir(root, { recursive: true });
  await client.call('library.grant', {
    read: true,
    write: true,
    send: false,
    autoBackup: false,
  });
  const libraryId = (await client.call('library.status', {})).id;
  const path = join(root, 'original.html');
  const bytes = '<p>Original material retained for the RPC check.</p>';
  await writeFile(path, bytes);
  const imported = await client.call('library.importFiles', {
    batchId: randomUUID(),
    paths: [path],
    purpose: 'Initial body',
    version: 'unspecified',
    origin: 'attachment-details-rpc',
  });
  await expect
    .poll(async () => (await client.call('library.batch', { batchId: imported.id })).batch.state)
    .toBe('completed');
  const entry = (await client.call('library.batch', { batchId: imported.id })).entries[0];
  assert(entry?.attachmentId && entry.sourceId);
  const before = await client.call('library.attachment', { attachmentId: entry.attachmentId });
  const targetBatch = await client.call('library.ingest', {
    batchId: randomUUID(),
    json: JSON.stringify([{ type: 'article-journal', title: 'RPC target publication' }]),
    version: 'published',
    origin: 'attachment-details-rpc',
  });
  await expect
    .poll(async () => (await client.call('library.batch', { batchId: targetBatch.id })).batch.state)
    .toBe('completed');
  const target = (await client.call('library.batch', { batchId: targetBatch.id })).entries[0]
    ?.sourceId;
  assert(target);
  return { bytes, before, libraryId, path, target };
}

// Authentication and the write stay in the kernel; only the matched response is lost.
async function lostEditResponse(endpoint: KernelEndpoint) {
  const http = createServer();
  const server = new WebSocketServer({ server: http });
  let forwarded = 0;
  let receipt: AttachmentEditReceipt | undefined;
  server.on('connection', (incoming) => {
    const upstream = new WebSocket(endpoint.url);
    const queued: string[] = [];
    let editId: string | number | undefined;
    upstream.on('open', () => {
      for (const text of queued) upstream.send(text);
    });
    incoming.on('message', (bytes) => {
      const text = bytes.toString();
      const message = JSON.parse(text) as { id?: string | number; method?: string };
      if (message.method === 'library.editAttachment') {
        editId = message.id;
        forwarded++;
      }
      if (upstream.readyState === WebSocket.OPEN) upstream.send(text);
      else queued.push(text);
    });
    upstream.on('message', (bytes) => {
      const text = bytes.toString();
      const message = JSON.parse(text) as { id?: string | number; result?: AttachmentEditReceipt };
      if (editId !== undefined && message.id === editId) {
        receipt = message.result;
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
  const address = http.address() as AddressInfo;
  const client = createKernelClient({ ...endpoint, url: `ws://127.0.0.1:${address.port}/` });
  return {
    client,
    facts: () => ({ forwarded, receipt }),
    close: async () => {
      client.dispose();
      for (const socket of server.clients) socket.terminate();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await new Promise<void>((resolve, reject) =>
        http.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

test('a human attachment edit and its receipt survive a real kernel restart', async () => {
  const info = test.info();
  const root = info.outputPath('isolated');
  const profile = join(root, 'profile');
  await mkdir(profile, { recursive: true });
  info.annotations.push({ type: 'isolated-fixture', description: root });
  let kernel: Awaited<ReturnType<typeof start>> | undefined;
  try {
    kernel = await start(profile);
    expect((await kernel.client.status()).capabilities).toEqual(
      expect.arrayContaining(['library.editAttachment', 'library.attachmentEditResult']),
    );
    const fixture = await seedAttachment(kernel.client, join(root, 'library'));
    const requestId = randomUUID();
    const input = {
      libraryId: fixture.libraryId,
      requestId,
      attachmentId: fixture.before.id,
      expectedRevision: fixture.before.metadataRevision,
      changes: {
        name: 'RPC display title',
        purpose: 'RPC evidence body',
        sourceId: fixture.target,
      },
    } satisfies BusinessParams<'library.editAttachment'>;
    const receipt = await kernel.client.call('library.editAttachment', input);
    expect(receipt).toEqual({
      libraryId: fixture.libraryId,
      requestId,
      attachmentId: fixture.before.id,
      state: 'committed',
      status: 'applied',
      metadataRevision: 2,
    });

    await kernel.stop();
    kernel = undefined;
    kernel = await start(profile);
    await kernel.client.call('library.grant', {
      read: true,
      write: true,
      send: false,
      autoBackup: false,
    });
    expect(
      await kernel.client.call('library.attachment', { attachmentId: fixture.before.id }),
    ).toMatchObject({
      id: fixture.before.id,
      sourceId: fixture.target,
      materialVersionId: fixture.before.materialVersionId,
      name: 'RPC display title',
      originalName: 'original.html',
      purpose: 'RPC evidence body',
      metadataRevision: 2,
    });
    expect(
      await kernel.client.call('library.attachmentEditResult', {
        libraryId: fixture.libraryId,
        requestId,
      }),
    ).toEqual({ libraryId: fixture.libraryId, outcome: receipt });
    expect(await readFile(fixture.path, 'utf8')).toBe(fixture.bytes);
  } finally {
    await kernel?.stop();
  }
});

test('a lost edit response is recovered by the persisted read receipt without replay', async () => {
  const info = test.info();
  const root = info.outputPath('isolated');
  const profile = join(root, 'profile');
  await mkdir(profile, { recursive: true });
  info.annotations.push({ type: 'isolated-fixture', description: root });
  let kernel: Awaited<ReturnType<typeof start>> | undefined;
  let gate: Awaited<ReturnType<typeof lostEditResponse>> | undefined;
  try {
    kernel = await start(profile);
    const fixture = await seedAttachment(kernel.client, join(root, 'library'));
    const requestId = randomUUID();
    const input = {
      libraryId: fixture.libraryId,
      requestId,
      attachmentId: fixture.before.id,
      expectedRevision: fixture.before.metadataRevision,
      changes: { name: 'Recovered display title' },
    } satisfies BusinessParams<'library.editAttachment'>;
    gate = await lostEditResponse(kernel.endpoint);
    await gate.client.connect();
    await expect(gate.client.call('library.editAttachment', input)).rejects.toMatchObject({
      code: 'outcomeUnknown',
    });
    const lost = gate.facts();
    expect(lost.forwarded).toBe(1);
    expect(lost.receipt).toMatchObject({
      libraryId: fixture.libraryId,
      requestId,
      attachmentId: fixture.before.id,
      state: 'committed',
      status: 'applied',
      metadataRevision: 2,
    });
    await gate.close();
    gate = undefined;

    expect(
      await kernel.client.call('library.attachmentEditResult', {
        libraryId: fixture.libraryId,
        requestId,
      }),
    ).toEqual({ libraryId: fixture.libraryId, outcome: lost.receipt });
    expect(
      await kernel.client.call('library.attachment', { attachmentId: fixture.before.id }),
    ).toMatchObject({ name: 'Recovered display title', metadataRevision: 2 });
    expect(
      await kernel.client.call('library.attachmentEditResult', {
        libraryId: fixture.libraryId,
        requestId,
      }),
    ).toEqual({ libraryId: fixture.libraryId, outcome: lost.receipt });
  } finally {
    await gate?.close();
    await kernel?.stop();
  }
});

test('the host-bound Agent tool edits through the shared library and rechecks send and trust', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-attachment-details-rpc-'));
  const projectRoot = await mkdtemp(join(tmpdir(), 'scholoom-attachment-details-project-'));
  let agentEdit: BusinessParams<'library.editAttachment'> | undefined;
  const model = await createModelServer({
    respond: ({ user, calls }) => {
      if (!user.includes('ATTACHMENT_DETAILS_AGENT') || !agentEdit)
        return { text: 'No attachment edit requested.' };
      if (!calls.includes('library_editAttachment'))
        return { tool: { name: 'library_editAttachment', input: { ...agentEdit } } };
      return { text: 'Attachment edit checked.' };
    },
  });
  const app = new KernelApplication(root, {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  let server: Awaited<ReturnType<typeof startKernelServer>> | undefined;
  const clients: KernelClient[] = [];
  try {
    await app.initialize();
    const status = kernelStatus(root);
    server = await startKernelServer(status, () => app.close(), app);
    const writer = createKernelClient({ ...status, url: server.url, token: server.token });
    clients.push(writer);
    await writer.connect();
    const fixture = await seedAttachment(writer, join(root, 'library'));
    await writer.call('library.grant', {
      read: true,
      write: true,
      send: true,
      autoBackup: false,
    });
    const project = await writer.call('project.create', {
      path: join(projectRoot, 'project'),
      trust: 'trusted',
    });
    const runAgent = async (text: string) => {
      const session = await writer.call('session.create', { projectId: project.id });
      const scope = { projectId: project.id, sessionId: session.id };
      await writer.call('session.send', {
        ...scope,
        instructionId: randomUUID(),
        text: `ATTACHMENT_DETAILS_AGENT ${text}`,
        materials: [],
      });
      await expect
        .poll(async () => (await writer.call('workbench.snapshot', scope)).run?.state, {
          timeout: 30_000,
        })
        .toBe('completed');
      return toolOutput(
        (await writer.call('workbench.snapshot', scope)).messages,
        'library_editAttachment',
      );
    };

    const requestId = randomUUID();
    agentEdit = {
      libraryId: fixture.libraryId,
      requestId,
      attachmentId: fixture.before.id,
      expectedRevision: fixture.before.metadataRevision,
      changes: {
        name: 'Agent display title',
        purpose: 'Agent evidence body',
        sourceId: fixture.target,
      },
    };
    const applied = await runAgent('apply');
    expect(applied).toMatchObject({
      state: 'complete',
      output: {
        libraryId: fixture.libraryId,
        requestId,
        attachmentId: fixture.before.id,
        state: 'committed',
        status: 'applied',
        metadataRevision: 2,
      },
    });
    const edited = await writer.call('library.attachment', {
      attachmentId: fixture.before.id,
    });
    expect(edited).toMatchObject({
      name: 'Agent display title',
      purpose: 'Agent evidence body',
      sourceId: fixture.target,
      originalName: 'original.html',
      metadataRevision: 2,
    });

    await writer.call('library.grant', {
      read: true,
      write: true,
      send: false,
      autoBackup: false,
    });
    const deniedRequestId = randomUUID();
    agentEdit = {
      libraryId: fixture.libraryId,
      requestId: deniedRequestId,
      attachmentId: fixture.before.id,
      expectedRevision: edited.metadataRevision,
      changes: { name: 'Send-revoked edit must not apply' },
    };
    expect(await runAgent('send revoked')).toMatchObject({
      state: 'error',
      output: { error: { code: 'permissionDenied' } },
    });
    expect(await writer.call('library.attachment', { attachmentId: fixture.before.id })).toEqual(
      edited,
    );
    expect(
      await writer.call('library.attachmentEditResult', {
        libraryId: fixture.libraryId,
        requestId: deniedRequestId,
      }),
    ).toEqual({
      libraryId: fixture.libraryId,
      outcome: { requestId: deniedRequestId, state: 'notFound' },
    });

    await writer.call('library.grant', {
      read: true,
      write: true,
      send: true,
      autoBackup: false,
    });
    const trustSession = await writer.call('session.create', { projectId: project.id });
    await writer.call('project.grant', {
      projectId: project.id,
      trust: 'restricted',
      autoBackup: false,
    });
    const trustRequestId = randomUUID();
    agentEdit = {
      libraryId: fixture.libraryId,
      requestId: trustRequestId,
      attachmentId: fixture.before.id,
      expectedRevision: edited.metadataRevision,
      changes: { name: 'Restricted-project edit must not apply' },
    };
    const modelRequests = model.requests.length;
    await expect(
      writer.call('session.send', {
        projectId: project.id,
        sessionId: trustSession.id,
        instructionId: randomUUID(),
        text: 'ATTACHMENT_DETAILS_AGENT restricted project',
        materials: [],
      }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    expect(model.requests).toHaveLength(modelRequests);
    expect(await writer.call('library.attachment', { attachmentId: fixture.before.id })).toEqual(
      edited,
    );
    expect(
      await writer.call('library.attachmentEditResult', {
        libraryId: fixture.libraryId,
        requestId: trustRequestId,
      }),
    ).toEqual({
      libraryId: fixture.libraryId,
      outcome: { requestId: trustRequestId, state: 'notFound' },
    });
  } finally {
    for (const client of clients) client.dispose();
    if (server) await server.stop();
    else await app.close();
    await model.close();
    await rm(root, { recursive: true, force: true });
    await rm(projectRoot, { recursive: true, force: true });
  }
});
