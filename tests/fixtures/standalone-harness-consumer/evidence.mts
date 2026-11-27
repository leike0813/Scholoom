import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Harness } from '@scholoom/harness/node';

const root = process.argv[2];
assert(root, 'Provide an isolated evidence directory');

export { root };

const starts = new Map<string, number>();
let acquired = 0;
export const modelRequests = () => acquired;
channel('scholoom.harness.execution').subscribe((event) => {
  const value = event as { phase?: string; instanceId?: string; processId?: number };
  if (value.phase === 'onStart.response' && value.instanceId && value.processId)
    starts.set(value.instanceId, value.processId);
  if (value.phase === 'model.acquire.response') acquired++;
});

export async function until<T>(read: () => T | Promise<T>, ready: (value: T) => boolean) {
  for (let i = 0; i < 500; i++) {
    const value = await read();
    if (ready(value)) return value;
    await delay(40);
  }
  throw new Error('Timed out waiting for actual execution');
}

export function finished(harness: Harness, scope: { projectId: string; sessionId: string }) {
  return until(
    () => harness.callSession('session.snapshot', scope),
    (value) =>
      value.run !== undefined &&
      ['completed', 'cancelled', 'failed', 'interrupted'].includes(value.run.state),
  );
}

export async function record(snapshot: object, worker: string) {
  assert(starts.size);
  assert([...starts.values()].every((processId) => processId !== process.pid));
  await writeFile(
    join(root, 'result.json'),
    JSON.stringify(
      {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        abi: process.versions.modules,
        worker,
        workers: [...starts].map(([instanceId, processId]) => ({ instanceId, processId })),
        snapshot,
      },
      null,
      2,
    ),
  );
}
