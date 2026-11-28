import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startLibraryMcpHttp } from '@scholoom/library-mcp';

const [workspace] = process.argv.slice(2);
assert(workspace, 'Pass the built Scholoom workspace path.');
const fromWorkspace = (file) => import(pathToFileURL(resolve(workspace, file)).href);
const { serveKernel } = await fromWorkspace('apps/kernel/dist/host.js');
const { createKernelClient } = await fromWorkspace('packages/client/dist/index.js');
const directory = await mkdtemp(join(tmpdir(), 'scholoom-library-mcp-product-'));
const credentials = new Map();
let mcp;
let failure;
let revokeAfterRead = false;
const running = serveKernel(directory, {
  libraryMcp: {
    enabled: true,
    authorize(identity) {
      const bound = credentials.get(`Bearer ${identity.callerId}`);
      return bound?.libraryId === identity.libraryId && bound.recipientId === identity.recipientId;
    },
    async start(queries, libraryId) {
      credentials.set('Bearer alice', { callerId: 'alice', libraryId, recipientId: 'lab-a' });
      credentials.set('Bearer bob', {
        callerId: 'bob',
        libraryId: randomUUID(),
        recipientId: 'lab-b',
      });
      mcp = await startLibraryMcpHttp({
        enabled: true,
        queries: {
          ...queries,
          async get(identity, input) {
            const result = await queries.get(identity, input);
            if (revokeAfterRead) credentials.delete(`Bearer ${identity.callerId}`);
            return result;
          },
        },
        authenticate: (auth) => credentials.get(auth),
      });
      return mcp;
    },
  },
}).catch((error) => {
  failure = error;
});

async function eventually(read) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (failure) throw failure;
    const value = await read();
    if (value) return value;
    await sleep(20);
  }
  throw new Error('Timed out waiting for the product kernel.');
}

const clients = [];
let human;
try {
  const endpoint = await eventually(async () => {
    try {
      return JSON.parse(await readFile(join(directory, 'runtime', 'endpoint.json'), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  });
  human = createKernelClient(endpoint);
  await human.connect();
  assert(mcp);
  async function connect(authorization) {
    const client = new Client({ name: 'product-library-probe', version: '1' });
    clients.push(client);
    await client.connect(
      new StreamableHTTPClientTransport(mcp.url, {
        requestInit: { headers: { Authorization: authorization } },
      }),
    );
    return client;
  }
  const alice = await connect('Bearer alice');
  const bob = await connect('Bearer bob');
  const grants = { read: true, write: true, send: false, autoBackup: false };
  await human.call('library.grant', grants);
  const batchId = randomUUID();
  await human.call('library.ingest', {
    batchId,
    json: JSON.stringify([{ title: 'Product source', abstract: 'Private product abstract' }]),
    origin: 'mcp-product',
    version: 'unspecified',
  });
  const receipt = await eventually(async () => {
    const receipt = await human.call('library.batch', { batchId });
    return receipt.batch.state === 'completed' && receipt;
  });
  const sourceId = receipt.entries[0].sourceId;
  assert(sourceId);
  const get = (client) => client.callTool({ name: 'library_get', arguments: { sourceId } });
  assert.deepEqual((await alice.listTools()).tools, []);
  assert.deepEqual((await get(alice)).structuredContent, { code: 'permissionDenied' });
  await human.call('library.grant', { ...grants, send: true });
  assert.deepEqual((await get(alice)).structuredContent, {
    libraryId: credentials.get('Bearer alice').libraryId,
    item: { sourceId, title: 'Product source' },
  });
  assert.deepEqual((await bob.listTools()).tools, []);
  assert.deepEqual((await get(bob)).structuredContent, { code: 'instanceMismatch' });
  const { revision, metadata, tags, collectionIds, relatedIds } = await human.call('library.get', {
    sourceId,
  });
  await human.call('library.update', {
    sourceId,
    revision,
    metadata: { ...metadata, title: 'Human corrected product source' },
    tags,
    collectionIds,
    relatedIds,
  });
  const manual = await human.call('library.list', { query: 'Human corrected' });
  assert.deepEqual(
    manual.sources.map((source) => source.id),
    [sourceId],
  );
  assert.equal((await get(alice)).structuredContent.item.title, manual.sources[0].metadata.title);
  revokeAfterRead = true;
  const revoked = await get(alice);
  assert(revoked.isError);
  assert.deepEqual(revoked.structuredContent, { code: 'permissionDenied' });
  assert(!JSON.stringify(revoked).includes(manual.sources[0].metadata.title));
} finally {
  for (const client of clients) await client.close();
  if (human) {
    try {
      await human.shutdown();
    } finally {
      human.dispose();
    }
  }
  await running;
}
if (failure) throw failure;
assert(mcp);
await assert.rejects(fetch(mcp.url));
console.log(JSON.stringify({ product: 'passed', protocol: '2025-11-25', directory }));
