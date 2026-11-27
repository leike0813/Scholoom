import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHarness, createHostModel, ModelRequestAdmission } from '@scholoom/harness/node';
import { finished, modelRequests, record, root, until } from './evidence.mjs';

const projectId = 'editor';
const old = 'old bytes on disk';
const filename = join(root, 'old.md');
await writeFile(filename, old);
const admission = new ModelRequestAdmission();
let draftCalls = 0;
let draftContent = 'unsaved-draft-marker';
const workerEntry = new URL('./draft-worker.mjs', import.meta.url);
const options = {
  model: createHostModel({ selection: { adapter: 'fixture', model: 'draft-model' }, admission }),
  workerEntry,
  projectId,
  stateDirectory: join(root, 'state'),
  tools: () => [
    {
      name: 'read_draft',
      description: 'Read the authorized current draft.',
      schema: { type: 'object', properties: {}, additionalProperties: false },
      func: () => {
        draftCalls++;
        return draftContent;
      },
    },
  ],
};
let harness = await createHarness(options);
try {
  const { id: sessionId } = await harness.callSession('session.create', { projectId });
  const scope = { projectId, sessionId };
  const send = (text: string) =>
    harness.callSession('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text,
      materials: [],
    });
  const first = await send('read current draft');
  const draft = await finished(harness, scope);
  assert.equal(draft.run?.state, 'completed', draft.run?.error);
  assert.equal(draftCalls, 1);
  assert(draft.messages.some((message) => message.text === 'Draft received.'));
  await send('check unavailable tool');
  const denied = await finished(harness, scope);
  assert.equal(denied.run?.state, 'failed');
  assert.equal(draftCalls, 1);
  assert.equal(await readFile(filename, 'utf8'), old);
  await send('consume request budget');
  const exhausted = await finished(harness, scope);
  assert.equal(exhausted.run?.state, 'failed');
  assert.match(exhausted.run?.error ?? '', /32/);
  const beforeCancel = modelRequests();
  await send('cancel until stopped');
  await until(modelRequests, (count) => count > beforeCancel);
  await harness.callSession('session.cancel', scope);
  const cancelled = await finished(harness, scope);
  assert.equal(cancelled.run?.state, 'cancelled');
  await harness.close();
  harness = await createHarness(options);
  assert.deepEqual(await harness.callSession('session.snapshot', scope), cancelled);
  const next = await send('continue explicitly');
  const resumed = await finished(harness, scope);
  assert.equal(resumed.run?.state, 'completed', resumed.run?.error);
  assert(resumed.messages.some(({ id }) => id === first.instructionId));
  assert(resumed.messages.some(({ id }) => id === next.instructionId));
  assert.equal(await readFile(filename, 'utf8'), old);
  draftContent = 'long private draft\n'.repeat(4500);
  await send('offload current draft');
  const offloaded = await finished(harness, scope);
  assert.equal(offloaded.run?.state, 'completed', offloaded.run?.error);
  assert.equal(
    await readFile(
      join(root, 'state', 'harness', 'sessions', sessionId, 'scratch', 'large-draft.txt'),
      'utf8',
    ),
    draftContent,
  );
  await record(offloaded, workerEntry.pathname);
} finally {
  await harness.close();
}
