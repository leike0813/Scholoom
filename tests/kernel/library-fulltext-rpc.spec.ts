import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import { startKernelServer } from '../../apps/kernel/dist/server.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import type { ProcessAdmission } from '../../packages/platform/dist/node.js';
import { protocolVersion } from '../../packages/protocol/dist/index.js';
import { createModelServer } from '../model-server.js';

const marker = 'FULLTEXT_RPC_SHARED_MARKER_741';
const definition = { version: 1 as const, text: marker, kinds: ['note' as const] };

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

test('a human prepared note is the same source for the Agent, and a missing send right refuses the Agent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-fulltext-rpc-'));
  let libraryId = '';
  const model = await createModelServer({
    respond: ({ calls }) =>
      calls.includes('library_searchFulltext')
        ? { text: 'Fulltext query confirmed.' }
        : { tool: { name: 'library_searchFulltext', input: { libraryId, definition } } },
  });
  const app = new KernelApplication(root, {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  let server: Awaited<ReturnType<typeof startKernelServer>> | undefined;
  const clients: ReturnType<typeof createKernelClient>[] = [];
  try {
    await app.initialize();
    const status = kernelStatus(root);
    server = await startKernelServer(status, () => app.close(), app);
    const writer = createKernelClient({ ...status, url: server.url, token: server.token });
    clients.push(writer);
    await writer.connect();
    await writer.call('library.grant', {
      read: true,
      write: true,
      send: false,
      autoBackup: false,
    });
    libraryId = (await writer.call('library.status', {})).id;
    const noteId = randomUUID();
    await writer.call('library.createNote', {
      libraryId,
      noteId,
      title: 'Fulltext RPC note',
      content: `Prepared by the human: ${marker}`,
    });
    const requestId = randomUUID();
    await writer.call('library.prepareFulltext', {
      libraryId,
      requestId,
      mode: 'refresh',
      kinds: ['note'],
    });
    await expect
      .poll(
        async () => (await writer.call('library.fulltextJob', { libraryId, requestId })).job.state,
        {
          timeout: 20_000,
        },
      )
      .toBe('completed');

    const human = await writer.call('library.searchFulltext', { libraryId, definition });
    expect(human.groups).toHaveLength(1);
    expect(human.groups[0]?.hits[0]).toMatchObject({
      kind: 'note',
      objectId: noteId,
      ref: { source: 'note', noteId },
    });

    await writer.call('library.grant', {
      read: true,
      write: true,
      send: true,
      autoBackup: false,
    });
    const session = await writer.call('session.create', { projectId: 'application' });
    const scope = { projectId: 'application', sessionId: session.id };
    await writer.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT library fulltext search',
      materials: [],
    });
    await expect
      .poll(async () => (await writer.call('workbench.snapshot', scope)).run?.state, {
        timeout: 30_000,
      })
      .toBe('completed');
    const agent = toolOutput(
      (await writer.call('workbench.snapshot', scope)).messages,
      'library_searchFulltext',
    );
    expect({ state: agent.state, output: agent.output }).toEqual({
      state: 'complete',
      output: expect.objectContaining({ groups: human.groups }),
    });

    await writer.call('library.grant', {
      read: true,
      write: true,
      send: false,
      autoBackup: false,
    });
    const refused = await writer.call('session.create', { projectId: 'application' });
    const refusedScope = { projectId: 'application', sessionId: refused.id };
    await writer.call('session.send', {
      ...refusedScope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT library fulltext without send',
      materials: [],
    });
    await expect
      .poll(async () => (await writer.call('workbench.snapshot', refusedScope)).run?.state, {
        timeout: 30_000,
      })
      .toBe('completed');
    expect(
      toolOutput(
        (await writer.call('workbench.snapshot', refusedScope)).messages,
        'library_searchFulltext',
      ).output,
    ).toMatchObject({ error: { code: 'permissionDenied' } });
    expect((await writer.call('library.searchFulltext', { libraryId, definition })).groups).toEqual(
      human.groups,
    );
  } finally {
    for (const client of clients) client.dispose();
    if (server) await server.stop();
    else await app.close();
    await model.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('a queued model admission re-checks the revoked send of the remembered library', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-fulltext-admission-'));
  let app: KernelApplication;
  let server: Awaited<ReturnType<typeof startKernelServer>> | undefined;
  const clients: ReturnType<typeof createKernelClient>[] = [];
  let libraryId = '';
  let used = false;
  let queued = false;
  let lease: string | undefined;
  let releaseLease: (() => void) | undefined;
  const model = await createModelServer({
    respond: ({ calls }) =>
      calls.includes('library_searchFulltext')
        ? { text: 'should not be sent' }
        : { tool: { name: 'library_searchFulltext', input: { libraryId, definition } } },
  });
  const options = { modelEndpoint: model.url, environment: { MINIMAX_CN_API_KEY: 'synthetic' } };
  app = new KernelApplication(root, options);
  try {
    await app.initialize();
    const status = kernelStatus(root);
    server = await startKernelServer(status, () => app.close(), app);
    const writer = createKernelClient({ ...status, url: server.url, token: server.token });
    clients.push(writer);
    await writer.connect();
    await writer.call('library.grant', {
      read: true,
      write: true,
      send: true,
      autoBackup: false,
    });
    libraryId = (await writer.call('library.status', {})).id;
    const noteId = randomUUID();
    await writer.call('library.createNote', {
      libraryId,
      noteId,
      title: 'Fulltext admission note',
      content: `Queued admission keeps ${marker} inside the library`,
    });
    const requestId = randomUUID();
    await writer.call('library.prepareFulltext', {
      libraryId,
      requestId,
      mode: 'refresh',
      kinds: ['note'],
    });
    await expect
      .poll(
        async () => (await writer.call('library.fulltextJob', { libraryId, requestId })).job.state,
        {
          timeout: 20_000,
        },
      )
      .toBe('completed');

    const blocker = await app.models.execution();
    let held: Promise<string> | undefined;
    const originalSearch = app.library.searchFulltext.bind(app.library);
    app.library.searchFulltext = async (input, authorize, signal) => {
      const result = await originalSearch(input, authorize, signal);
      used = true;
      held = blocker.acquire().then((value) => {
        lease = value;
        releaseLease = () => blocker.release(value);
        return value;
      });
      return result;
    };
    const execution = app.models.execution.bind(app.models);
    app.models.execution = async (authorize = () => {}, signal, config, final) => {
      const value = await execution(authorize, signal, config, final);
      return {
        ...value,
        acquire: async () => {
          if (used) {
            await held;
            queued = true;
          }
          return value.acquire();
        },
      };
    };

    const session = await writer.call('session.create', { projectId: 'application' });
    const scope = { projectId: 'application', sessionId: session.id };
    await writer.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT library fulltext admission',
      materials: [],
    });
    await expect.poll(() => queued, { timeout: 20_000 }).toBe(true);
    await writer.call('library.grant', {
      read: true,
      write: true,
      send: false,
      autoBackup: false,
    });
    if (lease) {
      blocker.release(lease);
      releaseLease = undefined;
    }
    lease = undefined;
    await expect
      .poll(async () => (await writer.call('workbench.snapshot', scope)).run?.state, {
        timeout: 20_000,
      })
      .toBe('failed');
    expect(model.requests).toHaveLength(1);
    expect(JSON.stringify(model.requests)).not.toContain(marker);
    expect(
      JSON.stringify(
        toolOutput(
          (await writer.call('workbench.snapshot', scope)).messages,
          'library_searchFulltext',
        ).output,
      ),
    ).toContain(marker);

    writer.dispose();
    clients.pop();
    await server.stop();
    server = undefined;
    app = new KernelApplication(root, options);
    await app.initialize();
    const restarted = kernelStatus(root);
    server = await startKernelServer(restarted, () => app.close(), app);
    const resumed = createKernelClient({ ...restarted, url: server.url, token: server.token });
    clients.push(resumed);
    await resumed.connect();
    await resumed.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT library fulltext restart',
      materials: [],
    });
    await expect
      .poll(async () => (await resumed.call('workbench.snapshot', scope)).run?.state, {
        timeout: 20_000,
      })
      .toBe('failed');
    expect(model.requests).toHaveLength(1);
  } finally {
    releaseLease?.();
    for (const client of clients) client.dispose();
    if (server) await server.stop();
    else await app.close();
    await model.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('an Agent preparation stops when its execution authorization is gone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-fulltext-background-'));
  let libraryId = '';
  const requestId = randomUUID();
  let releaseReply = () => {};
  const replyGate = new Promise<void>((resolve) => {
    releaseReply = resolve;
  });
  const model = await createModelServer({
    respond: async ({ calls }) => {
      if (!calls.includes('library_prepareFulltext'))
        return {
          tool: {
            name: 'library_prepareFulltext',
            input: { libraryId, requestId, mode: 'refresh', kinds: ['attachment'] },
          },
        };
      await replyGate;
      return { text: 'Preparation accepted.' };
    },
  });
  const app = new KernelApplication(root, {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  let server: Awaited<ReturnType<typeof startKernelServer>> | undefined;
  const clients: ReturnType<typeof createKernelClient>[] = [];
  const admission = (app as unknown as { processes: ProcessAdmission }).processes;
  const held: ReturnType<ProcessAdmission['reserve']>[] = [];
  try {
    await app.initialize();
    const status = kernelStatus(root);
    server = await startKernelServer(status, () => app.close(), app);
    const writer = createKernelClient({ ...status, url: server.url, token: server.token });
    clients.push(writer);
    await writer.connect();
    await writer.call('library.grant', {
      read: true,
      write: true,
      send: true,
      autoBackup: false,
    });
    libraryId = (await writer.call('library.status', {})).id;
    const source = await writer.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify([{ title: 'Fulltext background source' }]),
      version: 'published',
      origin: 'library-fulltext-rpc',
    });
    await expect
      .poll(async () => (await writer.call('library.batch', { batchId: source.id })).batch.state, {
        timeout: 20_000,
      })
      .toBe('completed');
    const path = join(root, 'background.html');
    await writeFile(path, `<p>${marker} stays inside the library</p>`);
    const batch = await writer.call('library.importFiles', {
      batchId: randomUUID(),
      paths: [path],
      storage: 'linked',
      purpose: 'body',
      version: 'published',
      origin: 'library-fulltext-rpc',
    });
    await expect
      .poll(async () => (await writer.call('library.batch', { batchId: batch.id })).batch.state, {
        timeout: 20_000,
      })
      .toBe('completed');

    while (admission.status.active < admission.status.limit - 1) held.push(admission.reserve());
    expect(admission.status.active).toBe(admission.status.limit - 1);

    const session = await writer.call('session.create', { projectId: 'application' });
    const scope = { projectId: 'application', sessionId: session.id };
    await writer.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT library fulltext prepare',
      materials: [],
    });
    await expect
      .poll(
        async () =>
          toolOutput(
            (await writer.call('workbench.snapshot', scope)).messages,
            'library_prepareFulltext',
          ).state,
        { timeout: 30_000 },
      )
      .toBe('complete');
    await expect.poll(() => admission.status.waiting, { timeout: 30_000 }).toBeGreaterThan(0);
    releaseReply();
    await expect
      .poll(async () => (await writer.call('workbench.snapshot', scope)).run?.state, {
        timeout: 30_000,
      })
      .toBe('completed');
    for (const reservation of held) reservation.release();
    held.length = 0;

    await expect
      .poll(
        async () => (await writer.call('library.fulltextJob', { libraryId, requestId })).job.state,
        {
          timeout: 30_000,
        },
      )
      .toBe('interrupted');
    expect(
      (
        await writer.call('library.searchFulltext', {
          libraryId,
          definition: { version: 1, text: marker, kinds: ['attachment'] },
        })
      ).groups,
    ).toEqual([]);
  } finally {
    releaseReply();
    for (const reservation of held) reservation.release();
    for (const client of clients) client.dispose();
    if (server) await server.stop();
    else await app.close();
    await model.close();
    await rm(root, { recursive: true, force: true });
  }
});
