import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHarness } from '@scholoom/harness/node';
import { factoryDefaults } from '@scholoom/models';
import { ModelAccess } from '@scholoom/models/execution';
import { finished, record, root } from './evidence.mjs';
import { createModelServer } from './model-server.js';

const marker = 'Independent source fact: sample count 42.';
const privateKey = 'fixture_api_key_never_in_public_output';
const summary = '# Summary\n\nThe source reports 42 samples.\n';
const directory = join(root, 'materials');
await mkdir(directory, { recursive: true });
await writeFile(join(directory, 'observations.md'), marker);
const plans = [
  { name: 'glob', input: { pattern: '*.md', path: '/' } },
  { name: 'read_file', input: { file_path: '/observations.md' } },
  { name: 'write_file', input: { file_path: '/summary.md', content: summary } },
];
const service = await createModelServer({
  respond: ({ calls, user }) => {
    if (user.includes('attempt private write') && calls.length === plans.length)
      return {
        tool: {
          name: 'write_file',
          input: {
            file_path: '/large_tool_results/forged.md',
            content: 'out of scope',
          },
        },
      };
    return plans[calls.length] ? { tool: plans[calls.length]! } : { text: 'Summary saved.' };
  },
});
const projectId = 'terminal';
const workerEntry = new URL('./terminal-worker.mjs', import.meta.url);
const model = new ModelAccess(
  {
    get: async () => ({ key: privateKey, source: 'environment' }),
    status: async () => ({ configured: true, source: 'environment' }),
  },
  { load: async () => ({ ...factoryDefaults }), save: async () => {} },
  service.url,
);
const harness = await createHarness({
  model,
  workerEntry,
  projectId,
  stateDirectory: join(root, 'state'),
  directory: { root: directory, access: ['read', 'search', 'create'], authorize: () => {} },
});
try {
  const { id: sessionId } = await harness.callSession('session.create', { projectId });
  const scope = { projectId, sessionId };
  const observer = harness.watchSession(scope);
  await observer.next();
  await harness.callSession('session.send', {
    ...scope,
    instructionId: randomUUID(),
    materials: [],
    text: 'Search this directory for the sample observations and write a summary.',
  });
  const snapshot = await finished(harness, scope);
  assert.equal(snapshot.run?.state, 'completed', snapshot.run?.error);
  assert.equal((await observer.next()).done, false);
  await observer.return?.();
  assert.equal(await readFile(join(directory, 'summary.md'), 'utf8'), summary);
  assert(service.requests.some((request) => JSON.stringify(request.messages).includes(marker)));
  assert.deepEqual(
    ((service.requests[0]?.tools ?? []) as Array<{ name: string }>).map(({ name }) => name).sort(),
    ['glob', 'grep', 'ls', 'read_file', 'write_file'],
  );
  for (const { name } of plans)
    assert(
      snapshot.messages.some(
        (message) => message.tool?.name === name && message.state === 'complete',
      ),
    );
  assert(!JSON.stringify(snapshot).includes(privateKey));
  assert(!(await readFile(join(root, 'state', 'project.sqlite'))).includes(privateKey));
  await harness.callSession('session.send', {
    ...scope,
    instructionId: randomUUID(),
    materials: [],
    text: 'attempt private write',
  });
  const denied = await finished(harness, scope);
  assert(
    denied.messages.some(
      ({ tool, state }) => tool?.input.includes('forged.md') && state === 'error',
    ),
  );
  for (const parent of [
    directory,
    join(root, 'state', 'harness', 'sessions', sessionId, 'scratch'),
  ])
    await assert.rejects(lstat(join(parent, 'large_tool_results', 'forged.md')), {
      code: 'ENOENT',
    });
  await record(denied, workerEntry.pathname);
} finally {
  await harness.close();
  await service.close();
}
