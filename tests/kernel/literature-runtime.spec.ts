import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ProcessAdmission } from '../../packages/platform/dist/node.js';
import { LiteratureRuntime } from '../../packages/research/dist/node.js';

const python = process.env.SCHOOLOOM_LITERATURE_PYTHON;
const source = {
  ref: { source: 'project' as const, projectId: 'project', fileId: 'paper' },
  basis: 'original',
};

test('deterministic runtime binds its source, persists outcomes and refuses changed request identities', async () => {
  test.skip(!python, 'Set SCHOOLOOM_LITERATURE_PYTHON to a prepared validation interpreter.');
  const directory = await mkdtemp(join(tmpdir(), 'scholoom-literature-runtime-'));
  const processes = new ProcessAdmission();
  let authorized = true;
  let basis = source.basis;
  const context = {
    moduleId: 'harness',
    role: 'execution' as const,
    principal: { kind: 'agent' as const, id: 'session' },
    projectId: 'project',
    sessionId: 'session',
    runId: 'run',
    instanceId: 'instance',
    signal: new AbortController().signal,
  };
  const runtime = new LiteratureRuntime({
    python,
    processes,
    directory: () => directory,
    check: async () => {
      if (!authorized) throw new Error('revoked');
    },
    resources: () => ({
      describe: async () => ({ ...source, basis, name: 'paper.txt', format: 'text' as const }),
      read: async () => {
        const bytes = Buffer.from('# Test paper\nA synthetic method without evaluation.\n');
        return {
          data: bytes.toString('base64'),
          unit: 'byte' as const,
          offset: 0,
          size: bytes.length,
          truncated: false,
        };
      },
    }),
  });
  const initialize = {
    operationId: randomUUID(),
    originInstructionId: 'origin',
    command: 'initialize' as const,
    source,
    language: 'en-US' as const,
    scoreOnly: true,
  };
  const result = await runtime.call(initialize, context);
  expect(result.nextAction).toBe('persist_literature_score');
  expect(await runtime.call(initialize, context)).toEqual(result);
  basis = 'changed';
  await expect(runtime.call(initialize, context)).rejects.toMatchObject({ code: 'contentChanged' });
  basis = source.basis;
  await expect(runtime.call({ ...initialize, language: 'zh-CN' }, context)).rejects.toMatchObject({
    code: 'invalidRequest',
  });
  const prepared = await runtime.call(
    {
      operationId: randomUUID(),
      originInstructionId: 'origin',
      command: 'prepare',
      stage: 'persist_literature_score',
    },
    context,
  );
  expect(prepared.requests).toHaveLength(1);
  const stored = await readFile(join(directory, 'source.txt'), 'utf8');
  expect(stored).toContain('synthetic method');
  expect(processes.status.active).toBe(0);
  authorized = false;
  await expect(runtime.call(initialize, context)).rejects.toThrow('revoked');
});

test('cancelled native operations release process capacity and preserve unknown outcomes without replay', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scholoom-literature-cancel-'));
  const executable = join(directory, 'controlled-runtime');
  // This executable replaces only the Python boundary and holds an owned native process.
  await writeFile(executable, '#!/bin/sh\nprintf started > started\nexec sleep 30\n', {
    mode: 0o700,
  });
  const processes = new ProcessAdmission();
  const controller = new AbortController();
  const context = {
    moduleId: 'harness',
    role: 'execution' as const,
    principal: { kind: 'agent' as const, id: 'session' },
    projectId: 'project',
    sessionId: 'session',
    runId: 'run',
    instanceId: 'instance',
    signal: controller.signal,
  };
  const runtime = new LiteratureRuntime({
    python: executable,
    processes,
    directory: () => directory,
    check: async () => {},
    resources: () => ({
      describe: async () => ({ ...source, name: 'paper.txt', format: 'text' }),
      read: async () => ({ data: 'eA==', unit: 'byte', offset: 0, size: 1, truncated: false }),
    }),
  });
  const input = {
    operationId: randomUUID(),
    originInstructionId: 'origin',
    command: 'initialize' as const,
    source,
  };
  const running = runtime.call(input, context);
  const rejected = expect(running).rejects.toBeDefined();
  await expect
    .poll(async () => readFile(join(directory, 'started'), 'utf8').catch(() => ''))
    .toBe('started');
  const duplicate = new AbortController();
  const duplicateResult = runtime.call(input, { ...context, signal: duplicate.signal });
  await new Promise((resolve) => setImmediate(resolve));
  duplicate.abort(new Error('cancelled duplicate'));
  await expect(duplicateResult).rejects.toThrow('cancelled duplicate');
  expect(processes.status.active).toBe(1);
  controller.abort();
  await rejected;
  expect(processes.status.active).toBe(0);
  await expect(
    runtime.call(input, { ...context, signal: new AbortController().signal }),
  ).rejects.toMatchObject({ code: 'outcomeUnknown' });
  expect(processes.status.active).toBe(0);
});
