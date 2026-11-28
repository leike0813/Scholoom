import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { MessageChannel } from 'node:worker_threads';
import { Broker, eventChannel } from '@scholoom/broker/contracts';
import { RpcPeer } from '@scholoom/broker/rpc';
import { ContractClient } from '@scholoom/client/contracts';
import {
  type ContractOutputs,
  type HostCallContext,
  OperationError,
} from '@scholoom/protocol/contracts';

const progressSchema = {
  type: 'object',
  properties: {
    runId: { type: 'string', minLength: 1 },
    step: { type: 'integer', minimum: 1, maximum: 3 },
  },
  required: ['runId', 'step'],
  additionalProperties: false,
} as const;
const operations = {
  'simulation.run': {
    params: {
      type: 'object',
      properties: {
        runId: { type: 'string', minLength: 1 },
        steps: { type: 'integer', minimum: 1, maximum: 3 },
        claimedActor: { type: 'string' },
      },
      required: ['runId', 'steps'],
      additionalProperties: false,
    },
    result: {
      type: 'object',
      properties: { runId: { type: 'string' }, actor: { type: 'string' } },
      required: ['runId', 'actor'],
      additionalProperties: false,
    },
    semantics: { effect: 'write', returns: 'result', waitMs: 1000 },
  },
  'simulation.status': {
    params: {
      type: 'object',
      properties: { runId: { type: 'string', minLength: 1 } },
      required: ['runId'],
      additionalProperties: false,
    },
    result: {
      type: 'object',
      properties: {
        runId: { type: 'string' },
        actor: { type: 'string' },
        state: { enum: ['completed'] },
      },
      required: ['runId', 'actor', 'state'],
      additionalProperties: false,
    },
    semantics: { effect: 'read', returns: 'result', waitMs: 1000 },
  },
} as const;
const events = { 'simulation.progress': progressSchema } as const;
const human = {
  moduleId: 'simulation-ui',
  principal: { kind: 'human', id: 'alice' },
  role: 'product',
} satisfies HostCallContext;
const tool = {
  moduleId: 'simulation-tool',
  principal: { kind: 'agent', id: 'selected-tool' },
  role: 'host',
} satisfies HostCallContext;
const viewer = {
  moduleId: 'simulation-viewer',
  principal: { kind: 'agent', id: 'reader' },
  role: 'host',
} satisfies HostCallContext;

const progress = eventChannel(progressSchema);
const effects: Array<{ actor: string; claimedActor?: string; runId: string }> = [];
const resources = new Map([
  ['alice', new Set(['run-human', 'run-disconnect'])],
  ['selected-tool', new Set(['run-tool'])],
]);
let acceptedDisconnect!: () => void;
let releaseDisconnect!: () => void;
const disconnectAccepted = new Promise<void>((resolve) => {
  acceptedDisconnect = resolve;
});
const disconnectBlocked = new Promise<void>((resolve) => {
  releaseDisconnect = resolve;
});
const broker = new Broker(operations);
broker.provider('simulation', ['simulation.run', 'simulation.status']).register({
  'simulation.run': async (input, context) => {
    if (!resources.get(context.principal.id)?.has(input.runId))
      throw new OperationError('permissionDenied', 'Simulation is outside authorized resources.');
    effects.push({
      runId: input.runId,
      actor: context.principal.id,
      ...(input.claimedActor === undefined ? {} : { claimedActor: input.claimedActor }),
    });
    for (let step = 1; step <= input.steps; step++) progress.publish({ runId: input.runId, step });
    if (input.runId === 'run-disconnect') {
      acceptedDisconnect();
      await disconnectBlocked;
    }
    return { runId: input.runId, actor: context.principal.id };
  },
  'simulation.status': ({ runId }, context) => {
    if (!effects.some(({ runId: id, actor }) => id === runId && actor === context.principal.id))
      throw new OperationError('permissionDenied', 'Run is not visible to this principal.');
    return { runId, actor: context.principal.id, state: 'completed' as const };
  },
});

type Connection = {
  client: ContractClient<typeof operations, typeof events>;
  host: RpcPeer;
  received: string[];
  hostClosed: Promise<unknown[]>;
  close: () => void;
};
function connect(
  context: HostCallContext,
  methods: readonly (keyof typeof operations)[],
  allowedRuns: ReadonlySet<string>,
): Connection {
  const { port1, port2 } = new MessageChannel();
  const received: string[] = [];
  const host = new RpcPeer(
    { send: (frame) => port1.postMessage(frame), close: () => port1.close() },
    { request: broker.consumer(context, methods).request },
  );
  const releaseProgress = progress.subscribe((event) => {
    if (!allowedRuns.has(event.runId)) return;
    void host.notifyEvent(events, 'simulation.progress', event).catch(() => host.close());
  });
  port1.on('message', (frame: string) => host.receive(frame));
  const hostClosed = once(port1, 'close');
  port1.once('close', () => {
    releaseProgress();
    host.close();
  });
  const client = new ContractClient(operations, events, {
    send: (frame) => port2.postMessage(frame),
    close: () => port2.close(),
  });
  port2.on('message', (frame: string) => {
    received.push(frame);
    client.receive(frame);
  });
  port2.on('close', () => client.close());
  return {
    client,
    host,
    received,
    hostClosed,
    close: () => client.close(),
  };
}

function selectSimulationTool(client: ContractClient<typeof operations, typeof events>) {
  return (input: { runId: string; steps: number; claimedActor?: string }) =>
    client.call('simulation.run', input);
}

function typeChecks() {
  const client = new ContractClient(operations, events, { send() {} });
  const run: Promise<ContractOutputs<typeof operations>['simulation.run']> = client.call(
    'simulation.run',
    { runId: 'typed', steps: 1 },
  );
  const status: Promise<ContractOutputs<typeof operations>['simulation.status']> = client.call(
    'simulation.status',
    { runId: 'typed' },
  );
  client.subscribe('simulation.progress', (event) => event.step.toFixed());
  // @ts-expect-error Parameters follow the run declaration.
  client.call('simulation.run', { runId: 'typed', steps: 'one' });
  // @ts-expect-error Parameters follow the status declaration.
  client.call('simulation.status', { runId: 42 });
  // @ts-expect-error Only declared operations are callable.
  client.call('simulation.missing', {});
  // @ts-expect-error Listener payload follows the progress declaration.
  client.subscribe('simulation.progress', (event) => event.step.toUpperCase());
  // @ts-expect-error Only declared events are subscribable.
  client.subscribe('simulation.missing', () => {});
  const channel = eventChannel(progressSchema);
  channel.subscribe((event) => event.runId.toUpperCase());
  // @ts-expect-error Event payload follows the same declaration.
  channel.subscribe((event: { runId: number }) => event.runId.toFixed());
  void [run, status];
}
void typeChecks;

function progressOnWire(connection: Connection): unknown[] {
  return connection.received
    .map((frame) => JSON.parse(frame) as { method?: string; params?: unknown })
    .filter(({ method }) => method === 'simulation.progress')
    .map(({ params }) => params);
}
async function waitFor(condition: () => boolean, message: string): Promise<void> {
  for (let attempts = 0; attempts < 100; attempts++) {
    if (condition()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(message);
}

const humanConnection = connect(
  human,
  ['simulation.run', 'simulation.status'],
  new Set(['run-human']),
);
const toolConnection = connect(
  tool,
  ['simulation.run', 'simulation.status'],
  new Set(['run-tool']),
);
const viewerConnection = connect(viewer, [], new Set());
const connections = [humanConnection, toolConnection, viewerConnection];
const runFromSelectedTool = selectSimulationTool(toolConnection.client);
const delivered = [[], [], []] as number[][];
for (const [index, connection] of connections.entries())
  connection.client.subscribe('simulation.progress', (event) => delivered[index]?.push(event.step));

try {
  const [humanRun, toolRun] = await Promise.all([
    humanConnection.client.call('simulation.run', {
      runId: 'run-human',
      steps: 2,
      claimedActor: 'human:administrator',
    }),
    runFromSelectedTool({ runId: 'run-tool', steps: 2, claimedActor: 'human:administrator' }),
  ]);
  assert.deepEqual(humanRun, { runId: 'run-human', actor: 'alice' });
  assert.deepEqual(toolRun, { runId: 'run-tool', actor: 'selected-tool' });
  assert.deepEqual(
    [...effects].sort((left, right) => left.runId.localeCompare(right.runId)),
    [
      { runId: 'run-human', actor: 'alice', claimedActor: 'human:administrator' },
      { runId: 'run-tool', actor: 'selected-tool', claimedActor: 'human:administrator' },
    ],
  );
  assert.deepEqual(await humanConnection.client.call('simulation.status', { runId: 'run-human' }), {
    runId: 'run-human',
    actor: 'alice',
    state: 'completed',
  });
  assert.deepEqual(await toolConnection.client.call('simulation.status', { runId: 'run-tool' }), {
    runId: 'run-tool',
    actor: 'selected-tool',
    state: 'completed',
  });
  await waitFor(
    () =>
      delivered.every((steps, index) => (index === 2 ? steps.length === 0 : steps.length === 2)),
    'Authorized progress must arrive while the restricted subscription stays empty.',
  );
  assert.deepEqual(delivered, [[1, 2], [1, 2], []]);
  assert.deepEqual(progressOnWire(humanConnection), [
    { runId: 'run-human', step: 1 },
    { runId: 'run-human', step: 2 },
  ]);
  assert.deepEqual(progressOnWire(toolConnection), [
    { runId: 'run-tool', step: 1 },
    { runId: 'run-tool', step: 2 },
  ]);
  assert.deepEqual(progressOnWire(viewerConnection), []);

  const effectsBeforeDenial = effects.length;
  await assert.rejects(
    runFromSelectedTool({ runId: 'run-human', steps: 1, claimedActor: 'human:administrator' }),
    { code: 'permissionDenied' },
  );
  await assert.rejects(
    viewerConnection.client.call('simulation.run', { runId: 'run-tool', steps: 1 }),
    { code: 'permissionDenied' },
  );
  await assert.rejects(
    humanConnection.client.call('simulation.run', { runId: 'bad', steps: 'two' } as never),
    { code: 'invalidRequest' },
  );
  assert.equal(effects.length, effectsBeforeDenial);

  const framesBeforeInvalidEvent = progressOnWire(humanConnection).length;
  await assert.rejects(
    humanConnection.host.notifyEvent(events, 'simulation.progress', {
      runId: 'run-human',
      step: 4,
    }),
    { code: 'invalidRequest' },
  );
  assert.equal(progressOnWire(humanConnection).length, framesBeforeInvalidEvent);

  const disconnect = humanConnection.client.call('simulation.run', {
    runId: 'run-disconnect',
    steps: 1,
  });
  await disconnectAccepted;
  humanConnection.close();
  await assert.rejects(disconnect, { code: 'outcomeUnknown' });
  await humanConnection.hostClosed;
  releaseDisconnect();
  await writeFile(
    process.argv[2] ?? 'evidence.json',
    `${JSON.stringify(
      {
        node: process.version,
        operations: Object.keys(operations),
        effects,
        delivered,
        wireProgressCounts: connections.map((connection) => progressOnWire(connection).length),
        hostClosedOnPhysicalDisconnect: true,
      },
      null,
      2,
    )}\n`,
  );
} finally {
  releaseDisconnect();
  for (const connection of connections) connection.close();
}
