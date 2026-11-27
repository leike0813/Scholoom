import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import { RpcPeer } from '../../packages/broker/dist/rpc.js';
import type { RunInstance } from '../../packages/harness/dist/node.js';
import { callExecutionControl } from '../../packages/harness/dist/node.js';
import type { ProcessAdmission } from '../../packages/platform/dist/node.js';
import { ManagedNode, processMayBeAlive } from '../../packages/platform/dist/node.js';
import { OperationError } from '../../packages/protocol/dist/core.js';
import { installExecutionDiagnostics, observeExecution } from '../execution-diagnostics.js';
import { createExecutionObserver } from '../execution-observer.js';
import { createModelServer } from '../model-server.js';

installExecutionDiagnostics();

for (const largeIds of [false, true]) {
  test(`accepted execution distinguishes held admission from real worker startup${largeIds ? ' with bounded full identities' : ''}`, async () => {
    const model = await createModelServer();
    const app = new KernelApplication(test.info().outputPath('profile'), {
      modelEndpoint: model.url,
      environment: { MINIMAX_CN_API_KEY: 'synthetic-startup-key' },
    });
    const held: ReturnType<ProcessAdmission['reserve']>[] = [];
    let observer: ReturnType<typeof createExecutionObserver> | undefined;
    try {
      await app.initialize();
      const admission = Reflect.get(app, 'processes') as ProcessAdmission;
      while (admission.status.active < admission.status.limit) held.push(admission.reserve());
      await Promise.all(held.map((slot) => slot.ready));
      const session = await app.call('session.create', { projectId: 'application' });
      const scope = { projectId: 'application', sessionId: session.id };
      observer = createExecutionObserver(app, scope, () => model.requests.length);
      const prefix = largeIds ? '😀'.repeat(1000) : 'i'.repeat(128);
      const ids = Array.from({ length: largeIds ? 16 : 2 }, (_, index) => `${prefix}${index}`);
      const instructionId = `${prefix}0`;
      const accepted = await app.call('session.send', {
        ...scope,
        instructionId,
        text: 'MODEL_CHAT PRIVATE_STARTUP_MESSAGE',
        materials: [],
      });
      for (const id of ids.slice(1))
        await app.call('session.send', {
          ...scope,
          instructionId: id,
          text: 'MODEL_CHAT PRIVATE_STARTUP_MESSAGE',
          materials: [],
        });
      await observer.sample();
      const waiting = JSON.parse(observer.body());
      expect(
        waiting.startup.some(
          (s: { phase: string; runId: string; instructionIds: string[] }) =>
            s.phase === 'schedule.admission.request' &&
            s.runId === accepted.runId &&
            s.instructionIds.includes(instructionId),
        ),
      ).toBe(true);
      expect(
        waiting.startup.some((s: { phase: string }) => s.phase === 'schedule.admission.response'),
      ).toBe(false);
      expect(waiting.children).toHaveLength(0);
      expect((await app.snapshot(scope)).run?.state).toBe('queued');
      expect(model.requests).toHaveLength(0);
      for (const slot of held) slot.release();
      await expect
        .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20_000 })
        .toBe('completed');
      await observer.stop();
      const body = observer.body();
      const completed = JSON.parse(body);
      const phases = completed.startup.map((s: { phase: string }) => s.phase);
      for (const phase of largeIds
        ? ['schedule.admission.request', 'onStart.request']
        : [
            'schedule.admission.response',
            'execution.prepare.request',
            'execution.stream.request',
            'remote.prepare.request',
            'worker.start.request',
            'worker.start.response',
            'onStart.request',
          ])
        expect(phases).toContain(phase);
      expect(Buffer.byteLength(body)).toBeLessThanOrEqual(256 * 1024);
      if (largeIds) expect(completed.droppedStartup).toBeGreaterThan(0);
      expect(
        completed.startup.some((s: { instructionIds: string[] }) =>
          s.instructionIds.includes(`${prefix}${ids.length - 1}`),
        ),
      ).toBe(true);
      expect(Buffer.byteLength(observer.body(224 * 1024))).toBeLessThanOrEqual(224 * 1024);
      expect(
        completed.controls.some(
          (s: { phase: string }) => s.phase === 'execution.initialize.response',
        ),
      ).toBe(true);
      expect(completed.children).toHaveLength(1);
      const child = completed.children[0];
      expect(
        completed.startup
          .filter((s: { requestedInstanceId?: string }) => s.requestedInstanceId)
          .every(
            (s: { requestedInstanceId: string }) => s.requestedInstanceId === child.instanceId,
          ),
      ).toBe(true);
      expect(child.processId).toBeGreaterThan(0);
      expect(completed.unverifiedStartup).toBe(0);
      expect(body.includes('PRIVATE_STARTUP_MESSAGE')).toBe(false);
      expect(body.includes('synthetic-startup-key')).toBe(false);
    } finally {
      for (const slot of held) slot.release();
      await observer?.stop();
      if (observer)
        await test
          .info()
          .attach('execution-stages', { body: observer.body(), contentType: 'application/json' })
          .catch(() => {});
      try {
        await app.close();
      } finally {
        await model.close();
      }
    }
  });
}

const harnessExecutionWorker = new URL('../../packages/harness/dist/execution.js', import.meta.url);
const kernelExecutionWorker = new URL(
  '../../apps/kernel/dist/execution-worker.js',
  import.meta.url,
);

test('owned execution controls validate real IPC payloads and return the actual process identity', async () => {
  const child = await ManagedNode.start({
    entry: harnessExecutionWorker,
    instanceId: randomUUID(),
  });
  const peer = new RpcPeer({ send: (frame) => child.send(JSON.parse(frame)) });
  child.on('message', (message) => peer.receive(JSON.stringify(message)));
  try {
    const health = await callExecutionControl(peer, 'execution.health', {});
    expect(health.processId).toBe(child.identity?.pid);
    await expect(
      peer.request('execution.health', { processId: 1 }, { waitMs: 1000 }),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    await expect(
      peer.request('execution.next', { runId: 'untrusted' }, { waitMs: 1000 }),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    await expect(
      peer.request(
        'execution.initialize',
        {
          model: {
            adapter: 'anthropic',
            model: 'synthetic',
            material: { apiKey: 'synthetic', endpoint: 'loopback' },
          },
        },
        { waitMs: 1000 },
      ),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    for (const model of [
      undefined,
      {
        adapter: 'anthropic',
        model: 'synthetic',
        material: { apiKey: 'synthetic', endpoint: 'loopback' },
      },
    ]) {
      await expect(
        callExecutionControl(peer, 'execution.initialize', {
          graph: {
            kind: 'registered',
            graphId: 'fixed',
            version: '1',
            config: {},
            materials: [],
            workDomain: { kind: 'project', projectId: 'p', sessionId: 's' },
          },
          attemptId: 'a',
          input: null,
          ...(model ? { model } : {}),
        }),
      ).rejects.toMatchObject({ code: 'unavailable' });
    }
    expect((await callExecutionControl(peer, 'execution.health', {})).processId).toBe(
      health.processId,
    );
  } finally {
    await child.stop();
    peer.close();
  }
});

test('the kernel worker uses the shared driver and excludes fixture registrations', async () => {
  const child = await ManagedNode.start({
    entry: kernelExecutionWorker,
    instanceId: randomUUID(),
  });
  const peer = new RpcPeer({ send: (frame) => child.send(JSON.parse(frame)) });
  child.on('message', (message) => peer.receive(JSON.stringify(message)));
  try {
    const health = await callExecutionControl(peer, 'execution.health', {});
    expect(health.processId).toBe(child.identity?.pid);
    await expect(
      callExecutionControl(peer, 'execution.initialize', {
        graph: {
          kind: 'registered',
          graphId: 'fixed',
          version: '1',
          config: {},
          materials: [],
          workDomain: { kind: 'project', projectId: 'p', sessionId: 's' },
        },
        attemptId: 'a',
        input: null,
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect((await callExecutionControl(peer, 'execution.health', {})).processId).toBe(
      health.processId,
    );
  } finally {
    await child.stop();
    peer.close();
  }
});

for (const observed of [false, true]) {
  test(`initialization send rejection reaches the run with diagnostics ${observed ? 'on' : 'off'}`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'scholoom-send-rejection-'));
    const model = await createModelServer();
    const app = new KernelApplication(root, {
      modelEndpoint: model.url,
      environment: { MINIMAX_CN_API_KEY: 'synthetic' },
    });
    const send = ManagedNode.prototype.send;
    let rejected = 0;
    let diagnostics: ReturnType<typeof observeExecution> | undefined;
    try {
      await app.initialize();
      const session = await app.call('session.create', { projectId: 'application' });
      const scope = { projectId: 'application', sessionId: session.id };
      if (observed) diagnostics = observeExecution(app, scope, model);
      ManagedNode.prototype.send = function (value) {
        if (
          value &&
          typeof value === 'object' &&
          'method' in value &&
          value.method === 'execution.initialize'
        ) {
          rejected++;
          return Promise.reject(new OperationError('resourceLimit', 'controlled send rejection'));
        }
        return send.call(this, value);
      };
      await app.call('session.send', {
        ...scope,
        instructionId: randomUUID(),
        text: 'MODEL_CHAT initialization rejection',
        materials: [],
      });
      await expect
        .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20_000 })
        .toBe('failed');
      expect(model.requests).toHaveLength(0);
      expect(rejected).toBe(1);
      if (diagnostics) {
        await diagnostics.flush(true);
        const attachment = test.info().attachments.find((item) => item.name === 'execution-stages');
        assert(attachment);
        const body =
          attachment.body ?? (attachment.path ? await readFile(attachment.path) : undefined);
        assert(body);
        const captured = JSON.parse(body.toString()) as {
          controls: { phase: string; errorCode?: string }[];
        };
        expect(captured.controls).toContainEqual(
          expect.objectContaining({
            phase: 'execution.initialize.rejected',
            errorCode: 'resourceLimit',
          }),
        );
        expect(captured.controls.some((item) => item.phase === 'execution.initialize.sent')).toBe(
          false,
        );
      }
    } finally {
      ManagedNode.prototype.send = send;
      await diagnostics?.stop();
      await app.close();
      await model.close();
      await rm(root, { recursive: true });
    }
  });
}

test('a failed parent revokes and stops its actual capability process before another model request', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-parent-failure-'));
  const model = await createModelServer();
  const app = new KernelApplication(join(root, 'profile'), {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  let entered!: () => void;
  const acquiring = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const create = app.models.execution.bind(app.models);
  let activeProjectId: string | undefined;
  app.models.execution = async (...args) => {
    const execution = await create(...args);
    let held = false;
    return {
      ...execution,
      acquire: async () => {
        const lease = await execution.acquire();
        const child =
          activeProjectId &&
          app.projects
            .get(activeProjectId)
            .database.prepare(
              "SELECT id FROM run_instances WHERE json_extract(value, '$.parentInstanceId') IS NOT NULL AND json_extract(value, '$.state') = 'running'",
            )
            .get();
        if (child && !held) {
          held = true;
          entered();
          await gate;
        }
        return lease;
      },
    };
  };
  try {
    await app.initialize();
    const project = await app.projects.create(join(root, 'project'));
    activeProjectId = project.project.id;
    project.grant({ trust: 'trusted', autoBackup: false });
    await project.save('input.md', 'controlled evidence 42');
    const session = app.harness.create(project.project.id);
    const scope = { projectId: project.project.id, sessionId: session.id };
    await app.harness.send({
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_RESEARCH',
      materials: ['input.md'],
    });
    await acquiring;
    const instances = () =>
      (
        project.database.prepare('SELECT value FROM run_instances').all() as { value: string }[]
      ).map((row) => JSON.parse(row.value) as RunInstance);
    const parent = instances().find((row) => !row.parentInstanceId);
    const child = instances().find((row) => row.parentInstanceId === parent?.instanceId);
    assert(parent?.processId && child?.processId);
    const accepted = model.requests.length;
    process.kill(parent.processId, 'SIGKILL');
    await expect
      .poll(() => instances().find((row) => row.instanceId === child.instanceId)?.state)
      .toBe('exited');
    release();
    await expect.poll(async () => (await app.snapshot(scope)).run?.state).toBe('failed');
    expect(model.requests).toHaveLength(accepted);
    await expect(stat(join(root, 'project', 'analysis.md'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    const other = app.harness.create(project.project.id);
    await app.harness.send({
      projectId: project.project.id,
      sessionId: other.id,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT unrelated',
      materials: [],
    });
    await expect
      .poll(
        async () =>
          (await app.snapshot({ projectId: project.project.id, sessionId: other.id })).run?.state,
      )
      .toBe('completed');
  } finally {
    release();
    await app.close();
    await model.close();
    await rm(root, { recursive: true });
  }
});

test('a delayed response from a replaced attempt cannot overwrite the current session state', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-late-attempt-'));
  const model = await createModelServer();
  const app = new KernelApplication(root, {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  try {
    await app.initialize();
    const session = app.harness.create('application');
    const scope = { projectId: 'application', sessionId: session.id };
    model.hold = true;
    const old = await app.harness.send({
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT old response',
      materials: [],
    });
    await expect.poll(() => model.requests.length).toBe(1);
    const project = app.projects.get('application');
    const replacement = { id: randomUUID(), sessionId: session.id, attempt: 2, state: 'completed' };
    project.database
      .prepare('INSERT INTO runs(id,sessionId,value) VALUES(?,?,?)')
      .run(replacement.id, session.id, JSON.stringify(replacement));
    project.database
      .prepare("UPDATE sessions SET value=json_set(value,'$.state','completed') WHERE id=?")
      .run(session.id);
    model.release();
    await expect
      .poll(
        () =>
          (
            project.database
              .prepare("SELECT json_extract(value,'$.state') AS state FROM runs WHERE id=?")
              .get(old.runId) as { state: string }
          ).state,
      )
      .toBe('failed');
    expect((await app.snapshot(scope)).run).toMatchObject({
      id: replacement.id,
      state: 'completed',
    });
    expect(app.harness.getSession('application', session.id).state).toBe('completed');
    expect(model.requests).toHaveLength(1);
  } finally {
    await app.close();
    await model.close();
    await rm(root, { recursive: true });
  }
});

test('health timeout stops only a blocked execution while a healthy model wait and library stay usable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-agent-health-'));
  const model = await createModelServer();
  const app = new KernelApplication(root, {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  const start = ManagedNode.start;
  let owned: ManagedNode | undefined;
  ManagedNode.start = async (options) => {
    const child = await start({
      ...options,
      entry: new URL('../fixtures/processes/blocked-agent.mjs', import.meta.url),
    });
    owned = child;
    return child;
  };
  try {
    await app.initialize();
    const blocked = app.harness.create('application');
    const scope = { projectId: 'application', sessionId: blocked.id };
    await app.harness.send({
      ...scope,
      instructionId: randomUUID(),
      text: 'controlled blocked event loop',
      materials: [],
    });
    await expect
      .poll(async () =>
        (await app.snapshot(scope)).messages.some((message) => message.state === 'streaming'),
      )
      .toBe(true);
    ManagedNode.start = start;
    const healthy = app.harness.create('application');
    const other = { projectId: 'application', sessionId: healthy.id };
    model.hold = true;
    await app.harness.send({
      ...other,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT healthy model wait',
      materials: [],
    });
    await expect.poll(() => model.requests.length).toBe(1);
    expect((await app.call('library.list', {})).sources).toEqual([]);
    await expect
      .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 15000 })
      .toBe('failed');
    expect((await app.snapshot(scope)).run?.error).toContain('健康');
    expect((await app.snapshot(other)).run?.state).toBe('running');
    assert(owned);
    await owned.stopped;
    model.release();
    await expect.poll(async () => (await app.snapshot(other)).run?.state).toBe('completed');
    expect((await app.call('library.list', {})).sources).toEqual([]);
  } finally {
    ManagedNode.start = start;
    await app.close();
    await model.close();
    await rm(root, { recursive: true });
  }
});

test('health loss after an accepted file effect retains an unknown tool receipt', async () => {
  test.skip(process.platform === 'win32', 'POSIX event-loop suspension');
  const root = await mkdtemp(join(tmpdir(), 'scholoom-tool-health-'));
  const model = await createModelServer();
  const app = new KernelApplication(join(root, 'profile'), {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  try {
    await app.initialize();
    const project = await app.projects.create(join(root, 'project'));
    project.grant({ trust: 'trusted', autoBackup: false });
    await project.save('input.md', 'controlled evidence');
    const save = project.save.bind(project);
    let runId: string | undefined;
    project.save = async (...args) => {
      const result = await save(...args);
      if (args[0] === 'result.md') {
        const row = project.database
          .prepare('SELECT value FROM run_instances WHERE run_id=?')
          .get(runId) as { value: string } | undefined;
        assert(row);
        const instance = JSON.parse(row.value) as RunInstance;
        assert(instance.processId);
        process.kill(instance.processId, 'SIGSTOP');
      }
      return result;
    };
    const session = app.harness.create(project.project.id);
    const scope = { projectId: project.project.id, sessionId: session.id };
    ({ runId } = await app.harness.send({
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_FIXTURE',
      materials: [],
    }));
    await expect
      .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20000 })
      .toBe('failed');
    const tool = (await app.snapshot(scope)).messages.find(
      (message) => message.tool?.name === 'write_file',
    );
    expect(tool?.state).toBe('unknown');
    expect((await app.snapshot(scope)).run?.error).toContain('健康');
    expect(await readFile(join(root, 'project', 'result.md'), 'utf8')).toContain('合成');
  } finally {
    await app.close();
    await model.close();
    await rm(root, { recursive: true });
  }
});

test('an unconfirmed Agent stop retains interrupted state and occupied capacity after user cancellation', async () => {
  test.skip(process.platform === 'win32', 'POSIX signal fault injection');
  const root = await mkdtemp(join(tmpdir(), 'scholoom-agent-stop-unknown-'));
  const app = new KernelApplication(root, { environment: { MINIMAX_CN_API_KEY: 'synthetic' } });
  const start = ManagedNode.start;
  let owned: ManagedNode | undefined;
  let requestedEntry: URL | undefined;
  ManagedNode.start = async (options) => {
    requestedEntry ??= options.entry;
    const fault = [harnessExecutionWorker, kernelExecutionWorker].some(
      (entry) => options.entry.href === entry.href,
    );
    const child = await start({
      ...options,
      ...(fault
        ? { entry: new URL('../fixtures/processes/blocked-agent.mjs', import.meta.url) }
        : {}),
    });
    if (fault) owned = child;
    return child;
  };
  try {
    await app.initialize();
    const session = app.harness.create('application');
    const scope = { projectId: 'application', sessionId: session.id };
    await app.harness.send({
      ...scope,
      instructionId: randomUUID(),
      text: 'controlled busy execution',
      materials: [],
    });
    await expect
      .poll(async () =>
        (await app.snapshot(scope)).messages.some((message) => message.state === 'streaming'),
      )
      .toBe(true);
    expect(requestedEntry?.href).toBe(kernelExecutionWorker.href);
    assert(owned?.identity);
    const processId = owned.identity.pid;
    const controller = Reflect.get(owned, 'controller') as ChildProcess;
    controller.kill('SIGKILL');
    app.harness.cancel(scope.projectId, scope.sessionId);
    await expect.poll(async () => (await app.snapshot(scope)).run?.state).toBe('interrupted');
    expect((await app.snapshot(scope)).run?.remoteOutcome).toBe('unknown');
    await expect.poll(() => processMayBeAlive(processId)).toBe(false);
    expect((Reflect.get(app, 'processes') as ProcessAdmission).status.active).toBe(1);
  } finally {
    ManagedNode.start = start;
    await owned?.stop().catch((error) => expect(error).toMatchObject({ code: 'outcomeUnknown' }));
    await app.close();
    await rm(root, { recursive: true });
  }
});

test('a failed revocation write still stops the actual execution and retains its diagnosis', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-revocation-write-'));
  const model = await createModelServer();
  const app = new KernelApplication(root, {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  try {
    await app.initialize();
    const project = app.projects.get('application');
    const session = app.harness.create('application');
    const scope = { projectId: 'application', sessionId: session.id };
    model.hold = true;
    await app.harness.send({
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT held',
      materials: [],
    });
    await expect.poll(() => model.requests.length).toBe(1);
    const instance = JSON.parse(
      (project.database.prepare('SELECT value FROM run_instances').get() as { value: string })
        .value,
    ) as RunInstance;
    assert(instance.processId);
    const processId = instance.processId;
    project.database.exec(
      "CREATE TRIGGER fail_revocation BEFORE UPDATE ON run_instances WHEN json_extract(NEW.value, '$.state') = 'stopping' BEGIN SELECT RAISE(ABORT, 'synthetic revocation failure'); END",
    );
    app.harness.cancel(scope.projectId, scope.sessionId);
    await expect.poll(async () => (await app.snapshot(scope)).run?.state).toBe('cancelled');
    expect((await app.snapshot(scope)).run?.error).toContain('撤权');
    expect(() => process.kill(processId, 0)).toThrow();
    expect((Reflect.get(app, 'processes') as ProcessAdmission).status.active).toBe(0);
    const current = JSON.parse(
      (
        project.database
          .prepare('SELECT value FROM run_instances WHERE id=?')
          .get(instance.instanceId) as { value: string }
      ).value,
    ) as RunInstance;
    expect(current.state).toBe('exited');
  } finally {
    await app.close();
    await model.close();
    await rm(root, { recursive: true });
  }
});
