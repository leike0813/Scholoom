import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import { startKernelServer } from '../../apps/kernel/dist/server.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { protocolVersion } from '../../packages/protocol/dist/index.js';
import type { CatalogQuery } from '../../packages/protocol/dist/library.js';
import { createModelServer } from '../model-server.js';

const definition: CatalogQuery = {
  version: 1,
  where: {
    kind: 'all',
    conditions: [
      { field: 'collectionId', operator: 'exists', value: false },
      { field: 'author', operator: 'contains', value: '机构甲' },
      { field: 'issuedYear', operator: 'gte', value: 2022 },
    ],
  },
  sort: { field: 'issuedYear', direction: 'desc' },
};
const title = 'Restricted Ledger Alpha';
const citation = {
  title,
  author: [{ literal: '研究机构甲' }],
  issued: { 'date-parts': [[2024]] },
  type: 'article-journal',
};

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

test('human read searches the catalog while an Agent without send cannot exfiltrate it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-search-rpc-'));
  let libraryId = '';
  const model = await createModelServer({
    respond: ({ calls }) =>
      calls.includes('library_search')
        ? { text: 'Search refused.' }
        : { tool: { name: 'library_search', input: { libraryId, definition, limit: 5 } } },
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
    const batch = await writer.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify([citation]),
      version: 'published',
      origin: 'library-search-rpc',
    });
    await expect
      .poll(async () => (await writer.call('library.batch', { batchId: batch.id })).batch.state, {
        timeout: 20_000,
      })
      .toBe('completed');

    const page = await writer.call('library.search', { libraryId, definition, limit: 5 });
    expect(page.scope).toBe('catalog');
    expect(page.sources.map((source) => source.metadata.title)).toEqual([title]);
    const unknownCollection = {
      version: 1 as const,
      where: {
        field: 'collectionId' as const,
        operator: 'has' as const,
        value: randomUUID(),
      },
    };
    await expect(
      writer.call('library.search', { libraryId, definition: unknownCollection }),
    ).rejects.toMatchObject({ code: 'notFound' });

    const session = await writer.call('session.create', { projectId: 'application' });
    const scope = { projectId: 'application', sessionId: session.id };
    await writer.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT library search',
      materials: [],
    });
    await expect
      .poll(async () => (await writer.call('workbench.snapshot', scope)).run?.state, {
        timeout: 20_000,
      })
      .toBe('completed');
    const snapshot = await writer.call('workbench.snapshot', scope);
    const tool = toolOutput(snapshot.messages, 'library_search');
    expect(tool.state).toBe('error');
    expect(tool.output).toMatchObject({ error: { code: 'permissionDenied' } });
    expect(JSON.stringify(model.requests)).not.toContain(title);
  } finally {
    for (const client of clients) client.dispose();
    if (server) await server.stop();
    else await app.close();
    await model.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('an Agent with send searches and manages saved searches with a trusted actor', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-search-rpc-'));
  let libraryId = '';
  const searchId = randomUUID();
  const saveRequestId = randomUUID();
  const deleteRequestId = randomUUID();
  const model = await createModelServer({
    respond: ({ calls }) => {
      if (!calls.includes('library_search'))
        return { tool: { name: 'library_search', input: { libraryId, definition, limit: 5 } } };
      if (!calls.includes('library_saveSearch'))
        return {
          tool: {
            name: 'library_saveSearch',
            input: {
              libraryId,
              searchId,
              requestId: saveRequestId,
              expectedRevision: 0,
              name: 'Recent institutional work',
              definition,
            },
          },
        };
      if (!calls.includes('library_savedSearches'))
        return { tool: { name: 'library_savedSearches', input: { libraryId } } };
      if (!calls.includes('library_savedSearch'))
        return { tool: { name: 'library_savedSearch', input: { libraryId, searchId } } };
      if (!calls.includes('library_searchResult'))
        return {
          tool: { name: 'library_searchResult', input: { libraryId, requestId: saveRequestId } },
        };
      if (!calls.includes('library_deleteSavedSearch'))
        return {
          tool: {
            name: 'library_deleteSavedSearch',
            input: { libraryId, searchId, requestId: deleteRequestId, expectedRevision: 1 },
          },
        };
      return { text: 'Search and saved searches confirmed.' };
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
    const batch = await writer.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify([citation]),
      version: 'published',
      origin: 'library-search-rpc',
    });
    await expect
      .poll(async () => (await writer.call('library.batch', { batchId: batch.id })).batch.state, {
        timeout: 20_000,
      })
      .toBe('completed');

    const session = await writer.call('session.create', { projectId: 'application' });
    const scope = { projectId: 'application', sessionId: session.id };
    await writer.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT library saved searches',
      materials: [],
    });
    await expect
      .poll(async () => (await writer.call('workbench.snapshot', scope)).run?.state, {
        timeout: 30_000,
      })
      .toBe('completed');
    const snapshot = await writer.call('workbench.snapshot', scope);
    for (const name of [
      'library_search',
      'library_saveSearch',
      'library_savedSearches',
      'library_savedSearch',
      'library_searchResult',
      'library_deleteSavedSearch',
    ])
      expect(toolOutput(snapshot.messages, name).state).toBe('complete');

    const search = toolOutput(snapshot.messages, 'library_search').output as {
      sources: Array<{ metadata: { title: string } }>;
    };
    expect(search.sources.map((source) => source.metadata.title)).toEqual([title]);
    expect(toolOutput(snapshot.messages, 'library_saveSearch').output).toMatchObject({
      state: 'committed',
      operation: 'save',
      revision: 1,
    });
    const actor = { kind: 'agent', id: session.id };
    const listed = toolOutput(snapshot.messages, 'library_savedSearches').output as {
      searches: Array<{ createdBy: unknown }>;
    };
    expect(listed.searches[0]?.createdBy).toEqual(actor);
    expect(toolOutput(snapshot.messages, 'library_savedSearch').output).toMatchObject({
      id: searchId,
      revision: 1,
      definition,
      createdBy: actor,
      updatedBy: actor,
    });
    expect(toolOutput(snapshot.messages, 'library_searchResult').output).toMatchObject({
      outcome: { state: 'committed', operation: 'save', revision: 1 },
    });
    expect(toolOutput(snapshot.messages, 'library_deleteSavedSearch').output).toMatchObject({
      state: 'committed',
      operation: 'delete',
      revision: 2,
    });

    expect((await writer.call('library.savedSearches', { libraryId })).searches).toEqual([]);
    expect(
      await writer.call('library.searchResult', { libraryId, requestId: deleteRequestId }),
    ).toMatchObject({ outcome: { state: 'committed', operation: 'delete', revision: 2 } });
  } finally {
    for (const client of clients) client.dispose();
    if (server) await server.stop();
    else await app.close();
    await model.close();
    await rm(root, { recursive: true, force: true });
  }
});

for (const boundary of ['queue', 'final'] as const)
  test(`searched library content stays inside when ${boundary} admission revokes send`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'scholoom-search-admission-'));
    let app: KernelApplication;
    let libraryId = '';
    let used = false;
    let queued = false;
    const model = await createModelServer({
      respond: ({ calls }) =>
        calls.includes('library_search')
          ? { text: 'should not be sent' }
          : { tool: { name: 'library_search', input: { libraryId, definition, limit: 5 } } },
    });
    const options = { modelEndpoint: model.url, environment: { MINIMAX_CN_API_KEY: 'synthetic' } };
    app = new KernelApplication(root, options);
    await app.initialize();
    const connection = app.connectProduct();
    const session = app.harness.create('application');
    const scope = { projectId: 'application', sessionId: session.id };
    const blocker = await app.models.execution();
    let held: Promise<string> | undefined;
    let lease: string | undefined;
    const originalSearch = app.library.search.bind(app.library);
    app.library.search = (input) => {
      const result = originalSearch(input);
      used = true;
      if (boundary === 'queue')
        held = blocker.acquire().then((value) => {
          lease = value;
          return value;
        });
      return result;
    };
    const execution = app.models.execution.bind(app.models);
    app.models.execution = async (authorize = () => {}, signal, config, final) => {
      const value = await execution(authorize, signal, config, () => {
        if (used && boundary === 'final')
          app.library.grant({ read: true, write: true, send: false, autoBackup: false });
        final?.();
      });
      return {
        ...value,
        acquire: async () => {
          if (used && boundary === 'queue') {
            await held;
            queued = true;
          }
          return value.acquire();
        },
      };
    };
    try {
      app.library.grant({ read: true, write: true, send: true, autoBackup: false });
      libraryId = app.library.status().id;
      const batch = app.library.ingest({
        batchId: randomUUID(),
        origin: 'library-search-rpc',
        version: 'published',
        json: JSON.stringify([citation]),
      });
      await expect
        .poll(() => app.library.batch({ batchId: batch.id }).batch.state, { timeout: 20_000 })
        .toBe('completed');
      await connection.call('session.send', {
        ...scope,
        instructionId: randomUUID(),
        text: 'MODEL_CHAT library search admission',
        materials: [],
      });
      if (boundary === 'queue') {
        await expect.poll(() => queued, { timeout: 20_000 }).toBe(true);
        app.library.grant({ read: true, write: true, send: false, autoBackup: false });
        if (lease) blocker.release(lease);
        lease = undefined;
      }
      await expect
        .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20_000 })
        .toBe('failed');
      expect(model.requests).toHaveLength(1);
      expect(
        JSON.stringify(toolOutput((await app.snapshot(scope)).messages, 'library_search')),
      ).toContain(title);
      expect(JSON.stringify(model.requests)).not.toContain(title);

      connection.close();
      await app.close();
      app = new KernelApplication(root, options);
      await app.initialize();
      await app.call('session.send', {
        ...scope,
        instructionId: randomUUID(),
        text: 'MODEL_CHAT library search restart',
        materials: [],
      });
      await expect
        .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20_000 })
        .toBe('failed');
      expect(model.requests).toHaveLength(1);
    } finally {
      if (lease) blocker.release(lease);
      connection.close();
      await app.close();
      await model.close();
      await rm(root, { recursive: true, force: true });
    }
  });

test('structured catalog range survives context and switching library identity is refused', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-search-context-'));
  let libraryId = '';
  const model = await createModelServer({
    respond: ({ calls }) =>
      calls.includes('read_workbench_context')
        ? { text: 'Context checked.' }
        : { tool: { name: 'read_workbench_context', input: {} } },
  });
  const app = new KernelApplication(root, {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  const connection = app.connectProduct();
  try {
    await app.initialize();
    app.library.grant({ read: true, write: true, send: true, autoBackup: false });
    libraryId = app.library.status().id;
    const batch = app.library.ingest({
      batchId: randomUUID(),
      origin: 'library-search-rpc',
      version: 'published',
      json: JSON.stringify([citation]),
    });
    await expect
      .poll(() => app.library.batch({ batchId: batch.id }).batch.state, { timeout: 20_000 })
      .toBe('completed');
    const source = app.library.list({}).sources[0];
    if (!source) throw new Error('Missing synthetic record');
    const searchId = randomUUID();
    expect(
      await app.call('library.saveSearch', {
        libraryId,
        searchId,
        requestId: randomUUID(),
        expectedRevision: 0,
        name: 'Institutional work',
        definition,
      }),
    ).toMatchObject({ state: 'committed', revision: 1 });
    const libraryRevision = app.library.status().revision;
    const session = app.harness.create('application');
    const scope = { projectId: 'application', sessionId: session.id };
    const range = {
      kind: 'structured' as const,
      definition,
      libraryRevision,
      offset: 0,
      limit: 25,
      savedSearch: { id: searchId, revision: 1 },
    };
    const publish = (
      receiver: { projectId: string; sessionId: string },
      id: string,
      revision: number,
    ) =>
      connection.call('workbench.context.publish', {
        snapshot: {
          revision,
          receiver,
          viewId: 'library',
          selectedItems: [],
          selections: [],
          catalogSelection: {
            libraryId: id,
            range,
            primarySourceId: source.id,
            items: [{ sourceId: source.id, observedRevision: source.revision }],
          },
        },
      });
    await publish(scope, libraryId, 1);
    await connection.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT structured catalog',
      materials: [],
    });
    await expect
      .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20_000 })
      .toBe('completed');
    const first = toolOutput((await app.snapshot(scope)).messages, 'read_workbench_context');
    expect(first.state).toBe('complete');
    expect(first.output).toMatchObject({
      snapshot: { catalogSelection: { libraryId, range } },
      catalog: {
        libraryId,
        libraryRevision,
        items: [
          {
            sourceId: source.id,
            observedRevision: source.revision,
            currentRevision: source.revision,
            state: 'current',
          },
        ],
      },
    });
    expect((await app.call('research.attempts', scope)).attempts).toEqual([]);
    expect((await app.call('library.analyses', { libraryId })).analyses).toEqual([]);

    const switchedSession = app.harness.create('application');
    const switchedScope = { projectId: 'application', sessionId: switchedSession.id };
    await publish(switchedScope, 'switched-library', 2);
    await connection.call('session.send', {
      ...switchedScope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT switched catalog',
      materials: [],
    });
    await expect
      .poll(async () => (await app.snapshot(switchedScope)).run?.state, { timeout: 20_000 })
      .toBe('completed');
    const switched = toolOutput(
      (await app.snapshot(switchedScope)).messages,
      'read_workbench_context',
    );
    expect(switched.state).toBe('error');
    expect(switched.output).toMatchObject({ error: { code: 'instanceMismatch' } });
    expect(switched.output).not.toHaveProperty('catalog');
  } finally {
    connection.close();
    await app.close();
    await model.close();
    await rm(root, { recursive: true, force: true });
  }
});
