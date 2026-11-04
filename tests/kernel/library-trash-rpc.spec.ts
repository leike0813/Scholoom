import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { ManualApplication } from '../../apps/kernel/dist/manual.js';
import { startKernelServer } from '../../apps/kernel/dist/server.js';
import { RpcPeer } from '../../packages/broker/dist/rpc.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import {
  type KernelEndpoint,
  limits,
  protocolVersion,
} from '../../packages/protocol/dist/index.js';

async function rawRpc(endpoint: KernelEndpoint) {
  const socket = new WebSocket(endpoint.url);
  socket.on('error', () => {});
  await once(socket, 'open');
  const peer = new RpcPeer({
    send: (frame) => socket.send(frame),
    close: () => socket.close(),
  });
  socket.on('message', (bytes) => peer.receive(bytes.toString()));
  await peer.request(
    'kernel.authenticate',
    {
      token: endpoint.token,
      protocolVersion,
      instanceId: endpoint.instanceId,
    },
    { waitMs: limits.authenticationMs },
  );
  return peer;
}

test('library trash RPC binds the host principal and shares bounded outcomes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-trash-rpc-'));
  const profile = join(root, 'profile');
  const app = new ManualApplication(profile);
  let server: Awaited<ReturnType<typeof startKernelServer>> | undefined;
  const clients: ReturnType<typeof createKernelClient>[] = [];
  try {
    await app.initialize();
    const status = {
      protocolVersion,
      nodeVersion: process.versions.node,
      processId: process.pid,
      instanceId: randomUUID(),
      dataDirectory: profile,
      startedAt: new Date().toISOString(),
      state: 'running' as const,
    };
    server = await startKernelServer(status, () => app.close(), app);
    const endpoint = { ...status, url: server.url, token: server.token };
    const writer = createKernelClient(endpoint);
    const observer = createKernelClient(endpoint);
    clients.push(writer, observer);
    await Promise.all([writer.connect(), observer.connect()]);
    expect((await writer.status()).capabilities).toEqual(
      expect.arrayContaining([
        'library.changeTrash',
        'library.trash',
        'library.trashHistory',
        'library.trashResult',
      ]),
    );
    await writer.call('library.grant', {
      read: true,
      write: true,
      send: false,
      autoBackup: false,
    });
    const libraryId = (await writer.call('library.status', {})).id;
    const batch = await writer.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify([{ title: 'RPC trash target' }]),
      version: 'published',
      origin: 'library-trash-rpc',
    });
    await expect
      .poll(async () => (await writer.call('library.batch', { batchId: batch.id })).batch.state, {
        timeout: 20_000,
      })
      .toBe('completed');
    const sourceId = (await writer.call('library.batch', { batchId: batch.id })).entries[0]
      ?.sourceId;
    assert(sourceId);
    const source = await observer.call('library.get', { sourceId });
    const target = { kind: 'source' as const, id: sourceId };

    const missingRequestId = randomUUID();
    expect(
      await observer.call('library.trashResult', {
        libraryId,
        requestId: missingRequestId,
      }),
    ).toEqual({
      libraryId,
      outcome: { state: 'notFound', requestId: missingRequestId },
    });
    expect((await observer.call('library.trash', { libraryId })).records).toEqual([]);
    expect((await observer.call('library.trashHistory', { libraryId, target })).records).toEqual(
      [],
    );

    const spoof = await rawRpc(endpoint);
    try {
      await expect(
        spoof.request(
          'library.changeTrash',
          {
            libraryId,
            requestId: randomUUID(),
            target,
            expectedRevision: source.revision,
            action: 'trash',
            actor: { kind: 'agent', id: 'forged' },
          },
          { waitMs: 35_000 },
        ),
      ).rejects.toMatchObject({ code: 'invalidRequest' });
    } finally {
      spoof.close();
    }

    const request = {
      libraryId,
      requestId: randomUUID(),
      target,
      expectedRevision: source.revision,
      action: 'trash' as const,
    };
    const receipt = await writer.call('library.changeTrash', request);
    assert(receipt.state === 'committed');
    expect(receipt.record).toMatchObject({
      target,
      state: 'trashed',
      revision: source.revision + 1,
      actor: { kind: 'human', id: 'local' },
      requestId: request.requestId,
    });
    expect(
      await observer.call('library.trashResult', { libraryId, requestId: request.requestId }),
    ).toEqual({ libraryId, request, outcome: receipt });
    expect((await observer.call('library.trash', { libraryId })).records).toEqual([receipt.record]);
    expect((await observer.call('library.trashHistory', { libraryId, target })).records).toEqual([
      receipt.record,
    ]);

    await observer.call('library.grant', {
      read: true,
      write: false,
      send: false,
      autoBackup: false,
    });
    await expect(
      writer.call('library.changeTrash', {
        ...request,
        requestId: randomUUID(),
        expectedRevision: receipt.record.revision,
        action: 'restore',
      }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    expect(
      await observer.call('library.trashResult', { libraryId, requestId: request.requestId }),
    ).toEqual({ libraryId, request, outcome: receipt });

    await observer.call('library.grant', {
      read: false,
      write: false,
      send: false,
      autoBackup: false,
    });
    await expect(writer.call('library.trash', { libraryId })).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    await expect(writer.call('library.trashHistory', { libraryId, target })).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    await expect(
      writer.call('library.trashResult', { libraryId, requestId: request.requestId }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
  } finally {
    for (const client of clients) client.dispose();
    if (server) await server.stop();
    else await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
