import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { ManagedNode, ProcessAdmission } from '../../packages/platform/dist/node.js';

test('short-lived execution confirms stop after the host was busy and drains the final IPC receipt', async () => {
  const processes = new ProcessAdmission();
  const reservation = processes.reserve();
  await reservation.ready;
  const owned = await ManagedNode.start({
    entry: new URL('../fixtures/processes/short-lived.mjs', import.meta.url),
    instanceId: randomUUID(),
    reservation,
  });
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    await owned.stop();
    await expect(owned.stopped).resolves.toBeUndefined();
  } finally {
    reservation.release();
    await owned.stop();
  }
  expect(processes.status.active).toBe(0);
});
