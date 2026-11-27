import { randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createHarness } from '../../packages/harness/dist/node.js';
import { ModelAccess } from '../../packages/models/dist/execution.js';
import { factoryDefaults } from '../../packages/models/dist/index.js';
import { createModelServer } from '../model-server.js';

test('standalone sessions accept, observe, cancel and reopen without a project container', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-harness-module-'));
  const projectId = 'owned-domain';
  const model = await createModelServer();
  const access = new ModelAccess(
    {
      get: async () => ({ key: 'synthetic', source: 'environment' }),
      status: async () => ({ configured: true, source: 'environment' }),
    },
    {
      load: async () => ({ ...factoryDefaults }),
      save: async () => {},
    },
    model.url,
  );
  const options = {
    projectId,
    stateDirectory: join(root, 'state'),
    model: access,
    workerEntry: new URL('../../apps/kernel/dist/execution-worker.js', import.meta.url),
  };
  let harness = await createHarness(options);
  try {
    await expect(createHarness(options)).rejects.toMatchObject({ code: 'unavailable' });
    const session = await harness.callSession('session.create', {
      projectId,
      title: 'Draft session',
    });
    const scope = { projectId, sessionId: session.id };
    const other = await harness.callSession('session.create', { projectId });
    const unrelated = harness.watchSession({ projectId, sessionId: other.id });
    const initial = harness.watchSession(scope);
    await initial.next();
    await unrelated.next();
    const otherUpdate = unrelated.next();
    const instruction = {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT held',
      materials: [],
    };
    model.hold = true;
    const receipt = await harness.callSession('session.send', instruction);
    expect(await harness.callSession('session.send', instruction)).toEqual(receipt);
    await expect.poll(() => model.requests.length, { timeout: 20_000 }).toBe(1);
    expect(model.requests[0]?.tools ?? []).toEqual([]);
    expect(await initial.next()).toMatchObject({ done: false, value: { ...scope } });
    await initial.return?.();
    expect(await initial.next()).toMatchObject({ done: true });
    const running = await harness.callSession('session.snapshot', scope);
    expect(running.run?.state).toBe('running');
    const cancelToken = running.cancelToken;
    expect(cancelToken).toBeTruthy();
    await harness.callSession('session.cancel', {
      ...scope,
      ...(cancelToken ? { cancelToken } : {}),
    });
    await expect
      .poll(async () => (await harness.callSession('session.snapshot', scope)).run?.state)
      .toBe('cancelled');
    const before = await harness.callSession('session.snapshot', scope);
    await harness.close();
    expect(await otherUpdate).toMatchObject({ done: true });

    await expect(createHarness({ ...options, projectId: 'other-domain' })).rejects.toMatchObject({
      code: 'instanceMismatch',
    });
    harness = await createHarness(options);
    expect(await harness.callSession('session.snapshot', scope)).toEqual(before);
    expect(await harness.callSession('session.send', instruction)).toEqual(receipt);
    expect(model.requests).toHaveLength(1);
    model.release();
    model.hold = true;
    const second = await harness.callSession('session.send', {
      ...instruction,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT a new direction',
    });
    await expect.poll(() => model.requests.length, { timeout: 20_000 }).toBe(2);
    await expect(
      harness.callSession('session.cancel', { ...scope, ...(cancelToken ? { cancelToken } : {}) }),
    ).rejects.toMatchObject({ code: 'instanceMismatch' });
    expect((await harness.callSession('session.snapshot', scope)).run?.state).toBe('running');
    model.release();
    await expect
      .poll(async () => (await harness.callSession('session.snapshot', scope)).run?.state, {
        timeout: 20_000,
      })
      .toBe('completed');
    const resumed = await harness.callSession('session.snapshot', scope);
    expect(resumed.messages.some((message) => message.id === second.instructionId)).toBe(true);
    expect(
      resumed.messages.some(
        (message) => message.role === 'assistant' && message.state === 'complete',
      ),
    ).toBe(true);
  } finally {
    await harness.close();
    await model.close();
    await rm(root, { recursive: true });
  }
});

test('opening an unknown existing standalone database preserves its bytes', async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), 'scholoom-harness-incompatible-'));
  try {
    const path = join(stateDirectory, 'project.sqlite');
    const original = 'invalid sqlite fixture';
    await writeFile(path, original);
    await expect(
      createHarness({
        projectId: 'owned-domain',
        stateDirectory,
        model: {} as ModelAccess,
        workerEntry: new URL('../../apps/kernel/dist/execution-worker.js', import.meta.url),
      }),
    ).rejects.toMatchObject({ code: 'protocolIncompatible' });
    expect(await readFile(path, 'utf8')).toBe(original);
  } finally {
    await rm(stateDirectory, { recursive: true });
  }
});

test('an aliased state path within the tool directory is refused before creation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-harness-overlap-'));
  try {
    const resources = join(root, 'files');
    const alias = join(root, 'alias');
    await mkdir(resources);
    await symlink(resources, alias, 'junction');
    await expect(
      createHarness({
        projectId: 'owned-domain',
        stateDirectory: join(alias, 'new', 'state'),
        model: {} as ModelAccess,
        workerEntry: new URL('../../apps/kernel/dist/execution-worker.js', import.meta.url),
        directory: { root: resources, access: ['read'], authorize: () => {} },
      }),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    await expect(lstat(join(resources, 'new'))).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true });
  }
});
