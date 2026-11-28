import { expect, test } from '@playwright/test';
import { Broker } from '../../packages/broker/dist/contracts.js';
import { RpcPeer } from '../../packages/broker/dist/rpc.js';
import { ContractClient } from '../../packages/client/dist/contracts.js';

const progress = {
  type: 'object',
  properties: { step: { type: 'integer' } },
  required: ['step'],
  additionalProperties: false,
} as const;
const events = { progress } as const;
const run = {
  params: progress,
  result: { type: 'integer' },
  semantics: { effect: 'write', returns: 'result', waitMs: 1000 },
} as const;
const operations = {
  run,
  read: { ...run, semantics: { ...run.semantics, effect: 'read' } },
} as const;

test('provider scope applies to the whole registration before it becomes callable', async () => {
  const broker = new Broker(operations);
  const provider = broker.provider('simulation', ['run']);
  expect(() => provider.register({ run: () => 1, read: () => 2 } as never)).toThrow();
  expect(broker.available(['run', 'read'])).toEqual([]);
  provider.register({ run: ({ step }) => step });
  const port = broker.consumer(
    { moduleId: 'ui', principal: { kind: 'human', id: 'local' }, role: 'product' },
    ['run'],
  );
  await expect(port.request('run', { step: 3 })).resolves.toBe(3);
  await expect(port.request('read', { step: 3 })).rejects.toMatchObject({
    code: 'permissionDenied',
  });
});

test('declared calls and subscriptions validate both ends of the client connection', async () => {
  let calls = 0;
  const client = new ContractClient(operations, events, { send: (raw) => server.receive(raw) });
  const server: RpcPeer = new RpcPeer(
    { send: (raw) => client.receive(raw) },
    {
      request: () => (++calls === 1 ? 42 : 'invalid'),
    },
  );
  try {
    await expect(client.call('run', { step: 'bad' } as never)).rejects.toMatchObject({
      code: 'invalidRequest',
    });
    expect(await client.call('run', { step: 1 })).toBe(42);
    await expect(client.call('read', { step: 2 })).rejects.toMatchObject({
      code: 'protocolIncompatible',
    });
    expect(calls).toBe(2);
    const steps: number[] = [];
    client.subscribe('progress', () => {
      throw new Error('failed view');
    });
    const release = client.subscribe('progress', (value) => steps.push(value.step));
    await expect(
      server.notifyEvent(events, 'progress', { step: false } as never),
    ).rejects.toMatchObject({
      code: 'invalidRequest',
    });
    await server.notify('progress', { step: false });
    await server.notify('unknown', { step: 1 });
    await server.notify('progress', { step: 2 });
    release();
    await server.notify('progress', { step: 3 });
    expect(steps).toEqual([2]);
  } finally {
    client.close();
    server.close();
  }
  expect(() => client.subscribe('progress', () => {})).toThrow();
});

test('closing after acceptance preserves the declared effect and never resends', async () => {
  const accepted: string[] = [];
  const server = new RpcPeer(
    { send() {} },
    {
      request: (method) => {
        accepted.push(method);
        return 42;
      },
    },
  );
  const client = new ContractClient(operations, events, { send: (frame) => server.receive(frame) });
  const outcomes = Promise.allSettled([
    client.call('run', { step: 1 }),
    client.call('read', { step: 1 }),
  ]);
  try {
    await expect.poll(() => accepted).toEqual(['run', 'read']);
    client.close();
    expect(await outcomes).toMatchObject([
      { status: 'rejected', reason: { code: 'outcomeUnknown' } },
      { status: 'rejected', reason: { code: 'unavailable' } },
    ]);
    expect(accepted).toEqual(['run', 'read']);
  } finally {
    client.close();
    server.close();
  }
});
