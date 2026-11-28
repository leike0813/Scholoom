import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { createConnection, createServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkServerIdentity, getCACertificates, setDefaultCACertificates } from 'node:tls';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { externalLibraryQueries } from '@scholoom/library/node';
import { startLibraryMcpHttp } from '@scholoom/library-mcp';

const tlsDirectory = await mkdtemp(join(tmpdir(), 'scholoom-library-mcp-tls-'));
const hostname =
  Object.values(networkInterfaces())
    .flat()
    .find((entry) => entry?.family === 'IPv4' && !entry.internal)?.address ?? '127.0.0.1';
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    'key.pem',
    '-out',
    'cert.pem',
    '-days',
    '1',
    '-subj',
    `/CN=${hostname}`,
    '-addext',
    `subjectAltName=IP:${hostname}`,
  ],
  { cwd: tlsDirectory, stdio: 'ignore' },
);
const cert = await readFile(join(tlsDirectory, 'cert.pem'), 'utf8');
const key = await readFile(join(tlsDirectory, 'key.pem'));
setDefaultCACertificates([...getCACertificates('default'), cert]);

const probe = createServer();
await new Promise((resolve) => probe.listen(0, hostname, resolve));
const { port } = probe.address();
await new Promise((resolve) => probe.close(resolve));
const identity = { callerId: 'tls-caller', libraryId: 'tls-library', recipientId: 'tls-recipient' };
const item = { id: 'source', metadata: { title: 'HTTPS source', abstract: 'Hidden abstract' } };
let authenticated = true;
let revokeAfterRead = false;
let failedRead = false;
const catalog = {
  checkSelection() {},
  async list() {
    return { sources: [item] };
  },
  async get() {
    if (failedRead)
      throw Object.assign(new Error(`secret /local/file ${item.metadata.title}`), {
        code: 'notFound',
      });
    return item;
  },
};
const queries = externalLibraryQueries({ current: () => catalog, authorize: () => true });
const endpoint = await startLibraryMcpHttp({
  enabled: true,
  queries: {
    ...queries,
    async get(...args) {
      const result = await queries.get(...args);
      if (revokeAfterRead) authenticated = false;
      return result;
    },
  },
  https: { hostname, origin: `https://${hostname}:${port}`, tls: { key, cert } },
  authenticate: (authorization) =>
    authorization === 'Bearer tls-fixture' && authenticated ? identity : undefined,
});
assert(endpoint);
const client = new Client({ name: 'https-fixture', version: '1' });
try {
  assert.equal(endpoint.url.protocol, 'https:');
  assert.equal((await fetch(endpoint.url, { method: 'POST' })).status, 401);
  const headers = { Authorization: 'Bearer tls-fixture' };
  const wrongHost = await new Promise((resolve, reject) => {
    const call = request(
      endpoint.url,
      {
        method: 'POST',
        headers: { ...headers, Host: 'foreign.example' },
        checkServerIdentity: (_name, certificate) => checkServerIdentity(hostname, certificate),
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    call.once('error', reject);
    call.end();
  });
  assert.equal(wrongHost, 403);
  assert.equal(
    (
      await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          ...headers,
          Origin: 'https://foreign.example',
        },
      })
    ).status,
    403,
  );
  const transport = new StreamableHTTPClientTransport(endpoint.url, { requestInit: { headers } });
  await client.connect(transport);
  assert.equal(transport.protocolVersion, '2025-11-25');
  const get = () => client.callTool({ name: 'library_get', arguments: { sourceId: item.id } });
  assert.deepEqual((await get()).structuredContent, {
    libraryId: identity.libraryId,
    item: { sourceId: item.id, title: item.metadata.title },
  });
  failedRead = true;
  const readError = await get();
  assert.deepEqual(readError.structuredContent, { code: 'notFound' });
  assert(!JSON.stringify(readError).includes('/local/file'));
  revokeAfterRead = true;
  const blocked = await get();
  assert(blocked.isError);
  assert.deepEqual(blocked.structuredContent, { code: 'permissionDenied' });
  assert(!JSON.stringify(blocked).includes(item.metadata.title));
  const socket = createConnection({ host: hostname, port });
  await once(socket, 'connect', { signal: AbortSignal.timeout(2000) });
  try {
    await Promise.all([
      once(socket, 'close', { signal: AbortSignal.timeout(2000) }),
      endpoint.close(),
    ]);
  } finally {
    socket.destroy();
  }
  console.log(JSON.stringify({ https: 'passed', protocol: transport.protocolVersion, hostname }));
} finally {
  await client.close();
  await endpoint.close();
}
