import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { ManualApplication } from '../../apps/kernel/dist/manual.js';
import { startKernelServer } from '../../apps/kernel/dist/server.js';
import { RpcPeer } from '../../packages/broker/dist/rpc.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { type CallContext, OperationError } from '../../packages/protocol/dist/core.js';
import { limits, protocolVersion } from '../../packages/protocol/dist/index.js';
import { type AcceptAnalysis, libraryToolMethods } from '../../packages/protocol/dist/library.js';
import {
  analysisInput,
  analysisSourceText,
  fullAnalysisContents,
} from '../library-analysis-fixture.js';

// Only the host's execution/provenance verification is controlled. Broker, library, files,
// SQLite, RPC and project authorization are real; no research graph or model is exercised.
class ControlledHost extends ManualApplication {
  active = true;
  readonly instanceId = randomUUID();
  protected override checkExecutionContext(context: CallContext) {
    if (
      !this.active ||
      context.instanceId !== this.instanceId ||
      context.runId !== 'controlled-analysis-run'
    )
      throw new OperationError('instanceMismatch', 'Controlled execution is no longer active.');
  }
  context(projectId: string, sessionId: string): CallContext {
    return {
      moduleId: 'harness',
      role: 'execution',
      principal: { kind: 'agent', id: sessionId },
      projectId,
      sessionId,
      runId: 'controlled-analysis-run',
      instanceId: this.instanceId,
      workDomain: { kind: 'project', projectId, sessionId },
    };
  }
  admit(input: AcceptAnalysis, context: CallContext, verify = () => {}) {
    return this.acceptVerifiedAnalysis(input, context, verify);
  }
  forge(input: AcceptAnalysis) {
    return this.modulePort(
      { moduleId: 'research', role: 'host', principal: { kind: 'system', id: 'forged-host' } },
      'research',
    ).call('library.acceptAnalysis', input);
  }
}
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-analysis-rpc-'));
  const profile = join(root, 'profile'),
    app = new ControlledHost(profile);
  await app.initialize();
  await app.call('library.grant', { read: true, write: true, send: true, autoBackup: false });
  const path = join(root, 'source.txt');
  await writeFile(path, analysisSourceText);
  const batch = await app.call('library.importFiles', {
    batchId: randomUUID(),
    paths: [path],
    purpose: 'body',
    storage: 'managed',
    version: 'published',
    origin: 'controlled-analysis-rpc',
  });
  await expect
    .poll(async () => (await app.call('library.batch', { batchId: batch.id })).batch.state)
    .toBe('completed');
  const sourceId = (await app.call('library.batch', { batchId: batch.id })).entries[0]!.sourceId!;
  const attachment = (await app.call('library.attachments', { sourceId })).attachments[0]!;
  const libraryId = (await app.call('library.status', {})).id;
  return { app, root, profile, libraryId, sourceId, attachment };
}

test('only a host-bound research admission can publish; public RPC and Agent read the same persisted roles', async () => {
  const { app, root, profile, libraryId, sourceId, attachment } = await fixture();
  let server: Awaited<ReturnType<typeof startKernelServer>> | undefined;
  let client: ReturnType<typeof createKernelClient> | undefined;
  let raw: RpcPeer | undefined;
  try {
    const input = analysisInput(libraryId, sourceId, attachment);
    await expect(app.forge(input)).rejects.toMatchObject({ code: 'permissionDenied' });
    const human: CallContext = {
      moduleId: 'research',
      role: 'product',
      principal: { kind: 'human', id: 'original-human' },
    };
    for (const spoof of [
      { ...input, actor: { kind: 'agent', id: 'self-reported' } },
      {
        ...input,
        contents: input.contents.map((content) => ({
          ...content,
          nativePath: '/caller-selected-file',
        })),
      },
    ])
      await expect(app.admit(spoof, human)).rejects.toMatchObject({ code: 'invalidRequest' });
    const receipt = await app.admit(input, {
      moduleId: 'research',
      role: 'product',
      principal: { kind: 'human', id: 'original-human' },
    });
    expect(receipt).toMatchObject({ state: 'committed', revision: 1 });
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
    client = createKernelClient(endpoint);
    await client.connect();
    const capabilities = (await client.status()).capabilities;
    expect(capabilities).toEqual(
      expect.arrayContaining([
        'library.analyses',
        'library.analysis',
        'library.readAnalysis',
        'library.analysisReceipt',
      ]),
    );
    expect(capabilities).not.toContain('library.acceptAnalysis');
    expect(libraryToolMethods as readonly string[]).not.toContain('library.acceptAnalysis');
    const socket = new WebSocket(endpoint.url);
    socket.on('error', () => {});
    await once(socket, 'open');
    raw = new RpcPeer({ send: (frame) => socket.send(frame), close: () => socket.close() });
    socket.on('message', (bytes) => raw?.receive(bytes.toString()));
    await raw.request(
      'kernel.authenticate',
      { token: endpoint.token, protocolVersion, instanceId: endpoint.instanceId },
      { waitMs: limits.authenticationMs },
    );
    await expect(
      raw.request('library.acceptAnalysis', input, { waitMs: 5000 }),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    const metadata = await client.call('library.analysis', {
      libraryId,
      analysisId: input.analysisId,
    });
    expect(metadata.analysis.createdBy).toEqual({ kind: 'human', id: 'original-human' });
    expect(metadata.analysis.provenance).toEqual(input.provenance);
    expect(metadata.analysis.contents.every((c) => !('text' in c))).toBe(true);
    expect(
      (await client.call('library.analyses', { libraryId, limit: 1 })).analyses.map((a) => a.id),
    ).toEqual([input.analysisId]);
    const project = await app.call('project.create', {
      path: join(root, 'agent-project'),
      trust: 'trusted',
    });
    const context = app.context(project.id, randomUUID());
    for (const role of fullAnalysisContents) {
      const read = { libraryId, analysisId: input.analysisId, revision: 1, role: role.role };
      expect((await client.call('library.readAnalysis', read)).text).toBe(role.text);
      expect((await app.libraryTools(context).call('library.readAnalysis', read)).text).toBe(
        role.text,
      );
    }
    await app.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    await expect(
      app.libraryTools(context).call('library.analyses', { libraryId }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    expect(
      (
        await client.call('library.readAnalysis', {
          libraryId,
          analysisId: input.analysisId,
          revision: 1,
          role: 'digest',
        })
      ).text,
    ).toBe(fullAnalysisContents[0]!.text);
  } finally {
    raw?.close();
    client?.dispose();
    if (server) await server.stop();
    else await app.close();
  }
});

test('a current Agent can accept verified history without impersonating its original session or run', async () => {
  const { app, root, libraryId, sourceId, attachment } = await fixture();
  try {
    const project = await app.call('project.create', {
      path: join(root, 'current-project'),
      trust: 'trusted',
    });
    const context = app.context(project.id, randomUUID());
    const input = analysisInput(libraryId, sourceId, attachment);
    input.provenance = {
      ...input.provenance,
      projectId: project.id,
      sessionId: 'previous-graph-session',
      runId: 'previous-graph-run',
    };
    let verified = false;
    expect(
      await app.admit(input, context, () => {
        verified = true;
      }),
    ).toMatchObject({ state: 'committed', revision: 1 });
    expect(verified).toBe(true);
    const result = await app.call('library.analysis', { libraryId, analysisId: input.analysisId });
    expect(result.analysis.createdBy).toEqual(context.principal);
    expect(result.analysis.provenance).toEqual(input.provenance);
    await expect(
      app.admit(input, { ...context, runId: input.provenance.runId }),
    ).rejects.toMatchObject({ code: 'instanceMismatch' });
    await expect(
      app.admit(
        { ...input, provenance: { ...input.provenance, projectId: 'another-project' } },
        context,
      ),
    ).rejects.toMatchObject({ code: 'instanceMismatch' });
  } finally {
    await app.close();
  }
});

for (const boundary of [
  'execution',
  'project-send',
  'library-read',
  'library-write',
  'library-send',
] as const) {
  test(`host admission retains original Agent authorization at ${boundary}`, async () => {
    const { app, root, libraryId, sourceId, attachment } = await fixture();
    try {
      const project = await app.call('project.create', {
        path: join(root, 'origin-project'),
        trust: 'trusted',
      });
      const context = app.context(project.id, randomUUID());
      const input = analysisInput(libraryId, sourceId, attachment);
      input.provenance = {
        ...input.provenance,
        projectId: project.id,
        sessionId: context.sessionId!,
        runId: context.runId!,
      };
      const committed = await app.admit(input, context);
      expect(committed).toMatchObject({ state: 'committed', revision: 1 });
      if (boundary === 'execution') app.active = false;
      else if (boundary === 'project-send')
        await app.call('project.grant', {
          projectId: project.id,
          trust: 'restricted',
          autoBackup: false,
        });
      else
        await app.call('library.grant', {
          read: boundary !== 'library-read',
          write: boundary !== 'library-write',
          send: boundary !== 'library-send',
          autoBackup: false,
        });
      await expect(
        app.admit({ ...input, requestId: randomUUID(), expectedRevision: 1 }, context),
      ).rejects.toMatchObject({
        code: boundary === 'execution' ? 'instanceMismatch' : 'permissionDenied',
      });
      if (boundary !== 'library-read') {
        const metadata = await app.call('library.analysis', {
          libraryId,
          analysisId: input.analysisId,
        });
        expect(metadata.analysis.revision).toBe(1);
        expect(metadata.analysis.createdBy).toEqual(context.principal);
      }
    } finally {
      await app.close();
    }
  });
}

test('a committed publication with lost delivery is discovered by requestId and never replayed over later work', async () => {
  const { app, libraryId, sourceId, attachment } = await fixture();
  let unsubscribe = () => {};
  try {
    const input = analysisInput(libraryId, sourceId, attachment);
    const context: CallContext = {
      moduleId: 'research',
      role: 'product',
      principal: { kind: 'human', id: 'original-human' },
    };
    let valid = true;
    unsubscribe = app.subscribe((change) => {
      if (change.libraryChanged) valid = false;
    });
    await expect(
      app.admit(input, context, () => {
        if (!valid) throw new OperationError('permissionDenied', 'Controlled delivery revocation.');
      }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    unsubscribe();
    const receipt = await app.call('library.analysisReceipt', {
      libraryId,
      requestId: input.requestId,
    });
    expect(receipt).toMatchObject({ state: 'committed', revision: 1 });
    assert(receipt.state === 'committed');
    const update = {
      ...input,
      requestId: randomUUID(),
      expectedRevision: 1,
      contents: input.contents.map((c) =>
        c.role === 'digest' ? { ...c, text: 'Later confirmed work' } : c,
      ),
    };
    expect(await app.admit(update, context)).toMatchObject({ state: 'committed', revision: 2 });
    expect(await app.admit(input, context)).toEqual(receipt);
    expect(
      (
        await app.call('library.readAnalysis', {
          libraryId,
          analysisId: input.analysisId,
          revision: 2,
          role: 'digest',
        })
      ).text,
    ).toBe('Later confirmed work');
  } finally {
    unsubscribe();
    await app.close();
  }
});

test('an Agent revoked after a real candidate write cannot publish, and late Agent reads recheck send', async () => {
  const { app, root, libraryId, sourceId, attachment } = await fixture();
  try {
    const project = await app.call('project.create', {
      path: join(root, 'origin'),
      trust: 'trusted',
    });
    const context = app.context(project.id, randomUUID());
    const input = analysisInput(libraryId, sourceId, attachment);
    input.provenance = {
      ...input.provenance,
      projectId: project.id,
      sessionId: context.sessionId!,
      runId: context.runId!,
    };
    expect(await app.admit(input, context)).toMatchObject({ state: 'committed', revision: 1 });
    const directory = join(app.library.directory, 'analyses', input.analysisId);
    const files = readdirSync(directory).length;
    const update = { ...input, requestId: randomUUID(), expectedRevision: 1 };
    await expect(
      app.admit(update, context, () => {
        if (readdirSync(directory).length > files) app.active = false;
      }),
    ).rejects.toMatchObject({ code: 'instanceMismatch' });
    expect(
      await app.call('library.analysisReceipt', { libraryId, requestId: update.requestId }),
    ).toMatchObject({ state: 'rejected', error: { code: 'instanceMismatch' } });
    expect(
      (await app.call('library.analysis', { libraryId, analysisId: input.analysisId })).analysis
        .revision,
    ).toBe(1);
    app.active = true;
    const read = app.libraryTools(context).call('library.readAnalysis', {
      libraryId,
      analysisId: input.analysisId,
      revision: 1,
      role: 'digest',
    });
    app.library.grant({ read: true, write: true, send: false, autoBackup: false });
    await expect(read).rejects.toMatchObject({ code: 'permissionDenied' });
    expect(
      (
        await app.call('library.readAnalysis', {
          libraryId,
          analysisId: input.analysisId,
          revision: 1,
          role: 'digest',
        })
      ).text,
    ).toBe(fullAnalysisContents[0]!.text);
  } finally {
    await app.close();
  }
});
