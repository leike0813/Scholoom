import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Broker } from '@scholoom/broker';
import {
  externalLibraryOperations,
  externalLibraryQueries,
  LiteratureCatalog,
  libraryBasicHandlers,
  libraryBasicOperations,
  libraryGrantHandlers,
  libraryGrantOperations,
  libraryUpdateHandlers,
  libraryUpdateOperations,
} from '@scholoom/library/node';

const [mode, control] = process.argv.slice(2);
const grants = { read: true, write: true, send: true, autoBackup: false };

async function until(read) {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) return value;
    await sleep(15);
  }
  throw new Error('Timed out waiting for the fixture host.');
}

async function load(directory, name) {
  try {
    return JSON.parse(await readFile(join(directory, `${name}.json`), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function save(directory, name, value) {
  const temporary = join(directory, `${name}.tmp`);
  await writeFile(temporary, JSON.stringify(value));
  await rename(temporary, join(directory, `${name}.json`));
}

async function checkStdioStreams() {
  const { startLibraryMcpStdio } = await import('@scholoom/library-mcp');
  const identity = { callerId: 'stream-test', libraryId: 'catalog', recipientId: 'recipient' };
  const frame = (id, method, params) =>
    `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`;
  const initialize = frame(1, 'initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'fixture', version: '1' },
  });
  let reads = 0;
  const queries = {
    async get() {
      reads++;
      return {
        value: { libraryId: identity.libraryId, item: { sourceId: 'item', title: 'Item' } },
        verify() {},
      };
    },
  };
  let pendingWrite;
  const stdin = new PassThrough();
  const stdout = new Writable({
    write(_chunk, _encoding, callback) {
      pendingWrite = callback;
    },
  });
  const delayed = await startLibraryMcpStdio({ enabled: true, identity, queries, stdin, stdout });
  stdin.write(initialize);
  const complete = await until(() => pendingWrite);
  await delayed.close();
  complete(new Error('Fixture write failed after adapter close.'));
  await sleep(20);

  const input = new PassThrough();
  let initialized;
  const output = new Writable({
    autoDestroy: false,
    write(_chunk, _encoding, callback) {
      initialized = true;
      callback();
    },
  });
  const finished = await startLibraryMcpStdio({
    enabled: true,
    identity,
    queries,
    stdin: input,
    stdout: output,
  });
  try {
    input.write(initialize);
    await until(() => initialized);
    await new Promise((resolve) => output.end(resolve));
    input.write(frame(2, 'tools/call', { name: 'library_get', arguments: { sourceId: 'item' } }));
    await sleep(20);
    assert.equal(reads, 0);
  } finally {
    await finished.close();
  }
}

async function serve(directory) {
  const { startLibraryMcpHttp, startLibraryMcpStdio } = await import('@scholoom/library-mcp');
  const catalog = new LiteratureCatalog(join(directory, 'catalog'), () => {});
  const other = new LiteratureCatalog(join(directory, 'other'), () => {});
  let http;
  let stdio;
  try {
    await catalog.initialize();
    await other.initialize();
    const libraryId = catalog.status().id;
    const alice = { callerId: 'alice', libraryId, recipientId: 'lab-a' };
    const bob = { callerId: 'bob', libraryId: other.status().id, recipientId: 'lab-b' };
    const identities = new Map([
      ['Bearer alice', alice],
      ['Bearer bob', bob],
    ]);
    const scopes = new Map([
      ['alice', alice],
      ['bob', bob],
    ]);
    const broker = new Broker({
      ...libraryBasicOperations,
      ...libraryGrantOperations,
      ...libraryUpdateOperations,
    });
    broker.register('basic', libraryBasicHandlers(catalog));
    broker.register('grant', libraryGrantHandlers(catalog));
    broker.register('update', libraryUpdateHandlers(catalog));
    const human = broker.consumer(
      { moduleId: 'fixture', role: 'host', principal: { kind: 'human', id: 'editor' } },
      ['library.grant', 'library.ingest', 'library.batch', 'library.get', 'library.update'],
    );
    const port = (identity) =>
      broker.consumer(
        {
          moduleId: 'library-mcp',
          role: 'host',
          principal: { kind: 'agent', id: identity.callerId },
        },
        externalLibraryOperations,
      );
    const provider = {
      checkSelection: (scope) => catalog.checkSelection(scope),
      list: (input, identity) => port(identity).call('library.list', input),
      get: (input, identity) => port(identity).call('library.get', input),
    };
    const domain = externalLibraryQueries({
      current: () => provider,
      authorize(identity, operation) {
        const scope = scopes.get(identity.callerId);
        return (
          scope?.libraryId === identity.libraryId &&
          scope.recipientId === identity.recipientId &&
          (operation === 'library.get' || scope.callerId === 'alice')
        );
      },
    });
    let revokeAfterRead = false;
    const queries = {
      ...domain,
      async get(identity, input) {
        const result = await domain.get(identity, input);
        if (revokeAfterRead) {
          assert('value' in result);
          scopes.delete(identity.callerId);
          revokeAfterRead = false;
        }
        return result;
      },
    };

    await human.call('library.grant', grants);
    const batchId = randomUUID();
    await human.call('library.ingest', {
      batchId,
      origin: 'fixture',
      version: 'unspecified',
      format: 'csljson',
      json: JSON.stringify([
        {
          title: 'Evidence article',
          author: [{ family: 'Example', given: 'Ada' }],
          issued: { 'date-parts': [[2024]] },
          abstract: 'Private abstract',
        },
        { title: 'Evidence book' },
        { title: 'Evidence report' },
      ]),
    });
    const batch = await until(async () => {
      const result = await human.call('library.batch', { batchId });
      if (result.batch.state === 'completed') return result;
    });
    const sourceId = batch.entries[0].sourceId;
    assert(sourceId);

    const authenticate = (header) => identities.get(header);
    assert.equal(await startLibraryMcpHttp({ queries, authenticate }), undefined);
    assert.equal(await startLibraryMcpStdio({ queries, identity: alice }), undefined);
    http = await startLibraryMcpHttp({ enabled: true, queries, authenticate });
    stdio = await startLibraryMcpStdio({ enabled: true, queries, identity: alice });
    await save(directory, 'ready', { endpoint: http.url.href, libraryId, sourceId });

    // The fixture drives human edits outside MCP, against the child's one open catalog.
    let stopping = false;
    process.stdin.once('end', () => {
      stopping = true;
    });
    process.once('SIGTERM', () => {
      stopping = true;
    });
    for (let number = 1; !stopping; ) {
      const command = await load(directory, `command-${number}`);
      if (!command) {
        await sleep(15);
        continue;
      }
      switch (command.type) {
        case 'rename': {
          const { revision, metadata, tags, collectionIds, relatedIds } = await human.call(
            'library.get',
            { sourceId },
          );
          await human.call('library.update', {
            sourceId,
            revision,
            metadata: { ...metadata, title: command.title },
            tags,
            collectionIds,
            relatedIds,
          });
          break;
        }
        case 'revokeAfterRead':
          scopes.set('alice', alice);
          revokeAfterRead = true;
          break;
        case 'disableSend':
          scopes.set('alice', alice);
          await human.call('library.grant', { ...grants, send: false });
          break;
        case 'stop':
          stopping = true;
          break;
        default:
          throw new Error('Unknown fixture command.');
      }
      await save(directory, `receipt-${number++}`, true);
    }
  } finally {
    await stdio?.close();
    await http?.close();
    await other.close();
    await catalog.close();
  }
}

async function smoke(directory) {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const { StreamableHTTPClientTransport } = await import(
    '@modelcontextprotocol/sdk/client/streamableHttp.js'
  );
  const clients = [];
  const connect = async (transport) => {
    const client = new Client({ name: 'standalone-library-fixture', version: '1' });
    clients.push(client);
    await client.connect(transport);
    return client;
  };
  let sequence = 0;
  const command = async (value) => {
    const number = ++sequence;
    await save(directory, `command-${number}`, value);
    await until(() => load(directory, `receipt-${number}`));
  };
  try {
    const stdioTransport = new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(import.meta.url), '--serve', directory],
      stderr: 'inherit',
    });
    let stdioVersion;
    stdioTransport.onmessage = (message) => {
      if (message.result?.protocolVersion) stdioVersion = message.result.protocolVersion;
    };
    const stdio = await connect(stdioTransport);
    assert.equal(stdioVersion, '2025-11-25');
    const { endpoint, libraryId, sourceId } = await until(() => load(directory, 'ready'));
    const url = new URL(endpoint);
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal((await fetch(url, { method: 'POST' })).status, 401);
    const httpTransport = (caller) =>
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: `Bearer ${caller}` } },
      });
    const httpWire = httpTransport('alice');
    const http = await connect(httpWire);
    assert.equal(httpWire.protocolVersion, stdioVersion);
    const bob = await connect(httpTransport('bob'));
    const get = (client) => client.callTool({ name: 'library_get', arguments: { sourceId } });
    const prior = await get(stdio);
    assert.deepEqual(prior.structuredContent, {
      libraryId,
      item: {
        sourceId,
        title: 'Evidence article',
        authors: [{ family: 'Example', given: 'Ada' }],
        year: 2024,
      },
    });
    assert.deepEqual((await get(http)).structuredContent, prior.structuredContent);
    assert.deepEqual((await bob.listTools()).tools, []);
    assert.deepEqual((await get(bob)).structuredContent, { code: 'instanceMismatch' });
    assert.deepEqual(
      (
        await bob.callTool({
          name: 'library_get',
          arguments: {
            sourceId,
            callerId: 'alice',
            recipientId: 'lab-a',
            libraryId,
          },
        })
      ).structuredContent,
      { code: 'invalidRequest' },
    );

    for (const client of [stdio, http]) {
      assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), [
        'library_get',
        'library_list',
      ]);
      const list = async (offset) =>
        (
          await client.callTool({
            name: 'library_list',
            arguments: { query: 'Evidence', limit: 2, offset },
          })
        ).structuredContent;
      const first = await list(0);
      const second = await list(first.nextOffset);
      assert.equal(first.items.length, 2);
      assert.equal(first.nextOffset, 2);
      assert.equal(second.items.length, 1);
      assert.equal(second.nextOffset, undefined);
      assert.equal(new Set([...first.items, ...second.items].map((item) => item.sourceId)).size, 3);
      for (const name of ['library_update', 'library_readAttachment', 'library_grant']) {
        assert((await client.callTool({ name, arguments: { sourceId } })).isError);
      }
    }
    await command({ type: 'rename', title: 'Human corrected evidence' });
    for (const client of [stdio, http]) {
      assert.deepEqual((await get(client)).structuredContent, {
        ...prior.structuredContent,
        item: { ...prior.structuredContent.item, title: 'Human corrected evidence' },
      });
    }
    for (const client of [stdio, http]) {
      await command({ type: 'revokeAfterRead' });
      const revoked = await get(client);
      assert(revoked.isError);
      assert.deepEqual(revoked.structuredContent, { code: 'permissionDenied' });
      assert(!JSON.stringify(revoked).includes('Human corrected evidence'));
    }
    await command({ type: 'disableSend' });
    assert.deepEqual((await get(stdio)).structuredContent, { code: 'permissionDenied' });
    assert.deepEqual((await get(http)).structuredContent, { code: 'permissionDenied' });
    await command({ type: 'stop' });
    return { stdio: 'passed', http: 'passed', protocol: stdioVersion, directory };
  } finally {
    await Promise.all(clients.map((client) => client.close()));
  }
}

if (mode === '--serve') {
  await serve(control);
} else {
  const directory = await mkdtemp(join(tmpdir(), 'scholoom-library-mcp-smoke-'));
  if (mode === '--base') {
    const catalog = new LiteratureCatalog(directory, () => {});
    try {
      await catalog.initialize();
      assert.deepEqual(catalog.list({}), { sources: [] });
      console.log(JSON.stringify({ base: 'passed', directory }));
    } finally {
      await catalog.close();
    }
  } else {
    await checkStdioStreams();
    const result = await smoke(directory);
    await save(directory, 'evidence', result);
    console.log(JSON.stringify(result));
  }
}
