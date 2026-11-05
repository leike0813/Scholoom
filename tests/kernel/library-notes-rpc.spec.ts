import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import { startKernelServer } from '../../apps/kernel/dist/server.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { protocolVersion } from '../../packages/protocol/dist/index.js';
import { createModelServer } from '../model-server.js';

test('shared note resource and Agent tools read and write the same authority and enforce send revocation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-note-rpc-'));
  let libraryId = '',
    noteId = '';
  const agentNoteId = randomUUID();
  let agentBasis: (() => Promise<string>) | undefined;
  const model = await createModelServer({
    respond: async ({ calls }) => {
      if (!calls.includes('library_note'))
        return { tool: { name: 'library_note', input: { libraryId, noteId } } };
      if (!calls.includes('library_createNote'))
        return {
          tool: {
            name: 'library_createNote',
            input: {
              libraryId,
              noteId: agentNoteId,
              title: 'Agent note',
              content: 'Agent created',
            },
          },
        };
      if (!calls.includes('library_saveNote'))
        return {
          tool: {
            name: 'library_saveNote',
            input: {
              libraryId,
              noteId: agentNoteId,
              expectedRevision: 1,
              basis: await agentBasis?.(),
              content: 'Agent saved',
            },
          },
        };
      return { text: 'Read and write confirmed.' };
    },
  });
  const app = new KernelApplication(root, {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  let server: Awaited<ReturnType<typeof startKernelServer>> | undefined;
  const clients: ReturnType<typeof createKernelClient>[] = [];
  try {
    await app.initialize();
    const status = {
      protocolVersion,
      nodeVersion: process.versions.node,
      processId: process.pid,
      instanceId: randomUUID(),
      dataDirectory: root,
      startedAt: new Date().toISOString(),
      state: 'running' as const,
    };
    server = await startKernelServer(status, () => app.close(), app);
    const endpoint = { ...status, url: server.url, token: server.token };
    const writer = createKernelClient(endpoint),
      observer = createKernelClient(endpoint);
    clients.push(writer, observer);
    await Promise.all(clients.map((client) => client.connect()));
    await writer.call('library.grant', { read: true, write: true, send: true, autoBackup: false });
    libraryId = (await writer.call('library.status', {})).id;
    agentBasis = async () =>
      (await writer.call('library.note', { libraryId, noteId: agentNoteId })).basis;
    noteId = randomUUID();
    await writer.call('library.createNote', {
      libraryId,
      noteId,
      title: 'Shared RPC note',
      content: '# Same authority\n',
    });
    const ref = { source: 'note', libraryId, noteId } as const;
    const descriptor = await observer.call('resources.describe', { locator: ref });
    expect(descriptor.capabilities).toMatchObject({ read: true, write: true });
    const saved = await writer.call('resources.save', {
      ref,
      basis: descriptor.basis,
      content: '# GUI and Agent\n',
    });
    expect(
      (await observer.call('resources.read', { ref, basis: saved.basis, encoding: 'utf8' })).data,
    ).toBe('# GUI and Agent\n');
    await expect(
      writer.call('resources.save', { ref, basis: descriptor.basis, content: 'stale' }),
    ).rejects.toMatchObject({ code: 'contentChanged' });
    const session = await writer.call('session.create', { projectId: 'application' });
    const scope = { projectId: 'application', sessionId: session.id };
    await writer.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'Read the explicit library note.',
      materials: [],
    });
    await expect
      .poll(async () => (await writer.call('workbench.snapshot', scope)).run?.state, {
        timeout: 30000,
      })
      .toBe('completed');
    const snapshot = await observer.call('workbench.snapshot', scope);
    const tool = snapshot.messages.find((message) => message.tool?.name === 'library_note');
    expect(tool?.state).not.toBe('error');
    expect((await writer.call('library.note', { libraryId, noteId: agentNoteId })).content).toBe(
      'Agent saved',
    );
    expect(JSON.stringify(model.requests)).toContain('GUI and Agent');
    await writer.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    await writer.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'Read again.',
      materials: [],
    });
    await expect
      .poll(async () => (await writer.call('workbench.snapshot', scope)).run?.state, {
        timeout: 15000,
      })
      .toBe('failed');
    expect((await observer.call('library.note', { libraryId, noteId })).content).toBe(
      '# GUI and Agent\n',
    );
    await writer.call('library.grant', {
      read: false,
      write: false,
      send: false,
      autoBackup: false,
    });
    await expect(
      observer.call('resources.read', { ref, basis: saved.basis, encoding: 'utf8' }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
  } finally {
    for (const client of clients) client.dispose();
    if (server) await server.stop();
    else await app.close();
    await model.close();
  }
});
