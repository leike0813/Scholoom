import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import type { CommandWorkspace } from '../../apps/kernel/dist/commands.js';
import { ManualApplication } from '../../apps/kernel/dist/manual.js';
import { decodeRisWriterResult } from '../../packages/editor/dist/node.js';
import { ManagedNode } from '../../packages/platform/dist/node.js';
import type { CallContext } from '../../packages/protocol/dist/core.js';
import type { PlatformCommandInput } from '../../packages/protocol/dist/platform.js';
import { citationRecord } from '../bibliography-fixture.js';
import { createModelServer } from '../model-server.js';

class RisApplication extends ManualApplication {
  workspaceId = '';
  replacementEntry: string | undefined;
  protected override commandWorkspace(id: string): CommandWorkspace {
    const workspace = super.commandWorkspace(id);
    if (workspace.executables.has('ris-writer')) {
      this.workspaceId = id;
      if (this.replacementEntry)
        return {
          ...workspace,
          executables: new Map([
            ['ris-writer', { executable: process.execPath, fixedArgs: [this.replacementEntry] }],
          ]),
        };
    }
    return workspace;
  }
  occupy() {
    return this.processes.reserve();
  }
  get admission() {
    return this.processes.status;
  }
  command(input: PlatformCommandInput) {
    return this.modulePort(
      { moduleId: 'editor', role: 'product', principal: { kind: 'human', id: 'local' } },
      'editor',
    ).call('platform.command', input);
  }
}
async function saved(app: ManualApplication) {
  await app.initialize();
  await app.call('library.grant', { read: true, write: true, send: true, autoBackup: false });
  const libraryId = app.library.status().id;
  const batchId = crypto.randomUUID();
  await app.call('library.ingest', {
    batchId,
    json: JSON.stringify([{ ...citationRecord, title: `中文${'甲'.repeat(69)}𠀀` }]),
    version: 'published',
    origin: 'RIS independent fixture',
  });
  await expect
    .poll(async () => (await app.call('library.batch', { batchId })).batch.state)
    .toBe('completed');
  const sourceId = (await app.call('library.batch', { batchId })).entries[0]?.sourceId;
  assert(sourceId);
  const source = await app.call('library.get', { sourceId });
  const key = `正式键${'K'.repeat(21)} A  - B𠀀`;
  await app.call('library.commitRecords', {
    libraryId,
    requestId: crypto.randomUUID(),
    changes: [
      {
        sourceId,
        revision: source.revision,
        key: { value: key, intent: 'explicit', pinned: true },
      },
    ],
  });
  const current = await app.call('library.get', { sourceId });
  return {
    libraryId,
    selection: [{ sourceId, revision: current.revision }],
    format: 'ris' as const,
    key,
  };
}
function independent(text: string) {
  const read = spawnSync(
    '/usr/local/bin/quarto',
    ['pandoc', '--from', 'ris', '--to', 'csljson', '--sandbox'],
    { input: text, encoding: 'utf8', timeout: 15000, maxBuffer: 1048576 },
  );
  expect(read.status).toBe(0);
  expect(read.signal).toBeNull();
  return JSON.parse(read.stdout);
}

test('real manual library, broker, fixed ManagedNode writer and Pandoc preserve saved keys and diagnose distinct readers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-ris-product-'));
  const app = new RisApplication(join(root, 'profile'));
  try {
    const input = await saved(app);
    const { key, ...request } = input;
    const result = await app.call('library.format', request);
    expect(result.text).toContain(`ID  - ${key}\n`);
    expect(result.text).toContain(`${'甲'.repeat(69)}𠀀`);
    expect(independent(result.text)[0]).toMatchObject({
      id: key,
      DOI: citationRecord.DOI,
      author: citationRecord.author,
      issued: { 'date-parts': [[2024]] },
    });
    expect(result.warnings.some((value) => value.includes('candidateRoundTrip'))).toBe(true);
    expect(
      result.warnings.some((value) => value.includes('Pandoc RIS') && value.includes('issued')),
    ).toBe(true);
    const selected = input.selection[0];
    assert(selected);
    const before = await app.call('library.get', { sourceId: selected.sourceId });
    for (const title of ['bad\nID  - Forged', 'bad\0text', 'bad\ud840'])
      await expect(
        app.call('editor.bibliographyConvert', {
          from: 'csljson',
          to: 'ris',
          content: JSON.stringify([{ id: key, title }]),
        }),
      ).rejects.toMatchObject({ code: 'invalidRequest' });
    await expect(
      app.call('editor.bibliographyConvert', {
        from: 'csljson',
        to: 'ris',
        content: JSON.stringify([
          { id: key, type: 'article-journal', keyword: 'x,'.repeat(120000) },
        ]),
      }),
    ).rejects.toMatchObject({ code: 'tooLarge' });
    expect(await app.call('library.get', { sourceId: selected.sourceId })).toEqual(before);
  } finally {
    await app.close();
    await rm(root, { recursive: true });
  }
});

for (const missing of ['entry', 'dependencies'] as const) {
  test(`actual managed RIS diagnoses missing ${missing} without a fallback`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'scholoom-ris-unavailable-'));
    const app = new RisApplication(join(root, 'profile'));
    try {
      const { key: _key, ...input } = await saved(app);
      const fixture = join(root, 'missing-candidates');
      await mkdir(join(fixture, 'node_modules/@scholoom'), { recursive: true });
      await writeFile(join(fixture, 'package.json'), '{"type":"module"}');
      await symlink(
        fileURLToPath(new URL('../../packages/protocol/', import.meta.url)),
        join(fixture, 'node_modules/@scholoom/protocol'),
        'dir',
      );
      if (missing === 'dependencies')
        for (const file of ['ris-writer-entry.js', 'ris-writer.js', 'bibliography-data.js'])
          await cp(
            new URL(`../../packages/editor/dist/${file}`, import.meta.url),
            join(fixture, file),
          );
      // Only the host resource location is fault-injected; provider and ManagedNode remain real.
      app.replacementEntry = join(fixture, 'ris-writer-entry.js');
      await expect(app.call('library.format', input)).rejects.toMatchObject({
        code: 'unavailable',
      });
      expect(app.admission.active).toBe(0);
    } finally {
      await app.close();
      await rm(root, { recursive: true });
    }
  });
}

test('queued RIS rechecks library authorization and both fixed argv and workspace cleanup', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-ris-queue-'));
  const app = new RisApplication(join(root, 'profile'));
  const held: ReturnType<RisApplication['occupy']>[] = [];
  try {
    const { key: _key, ...input } = await saved(app);
    while (app.admission.active < app.admission.limit) held.push(app.occupy());
    const pending = app.call('library.format', input);
    const rejected = expect(pending).rejects.toMatchObject({ code: 'permissionDenied' });
    await expect.poll(() => app.admission.waiting).toBe(1);
    await expect(
      app.command({
        workspaceId: app.workspaceId,
        executableId: 'ris-writer',
        args: ['--version'],
        timeoutMs: 30000,
      }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    await app.call('library.grant', { read: false, write: true, send: true, autoBackup: false });
    held.pop()?.release();
    await rejected;
    expect(await readdir(join(root, 'profile/editor/work'))).toEqual([]);
  } finally {
    for (const slot of held) slot.release();
    await app.close();
    await rm(root, { recursive: true });
  }
});

test('real RIS controller loss retains capacity and the uncertain workspace', async () => {
  test.skip(process.platform === 'win32', 'POSIX controller fault');
  const root = await mkdtemp(join(tmpdir(), 'scholoom-ris-unknown-'));
  const app = new RisApplication(join(root, 'profile'));
  const start = ManagedNode.start;
  let owned: ManagedNode | undefined;
  try {
    const { key: _key, ...input } = await saved(app);
    ManagedNode.start = async (options) => {
      const child = await start(options);
      owned = child;
      (Reflect.get(child, 'controller') as ChildProcess).kill('SIGKILL');
      return child;
    };
    await expect(app.call('library.format', input)).rejects.toMatchObject({
      code: 'outcomeUnknown',
    });
    expect(app.admission.active).toBeGreaterThan(0);
    const directories = await readdir(join(root, 'profile/editor/work'));
    expect(directories).toHaveLength(1);
    const directory = directories[0];
    assert(directory);
    const owner = JSON.parse(
      await readFile(join(root, 'profile/editor/work', directory, 'owner.json'), 'utf8'),
    );
    expect(owner.state).toBe('unknown');
  } finally {
    ManagedNode.start = start;
    await owned?.stop().catch(() => {});
    await app.close();
    await rm(root, { recursive: true });
  }
});

test('writer response validation never publishes text from a failed or malformed entry', () => {
  for (const result of [
    { code: 1, stdout: JSON.stringify({ text: 'invalid success', warnings: [] }) },
    { code: 0, stdout: '{' },
    { code: 0, stdout: JSON.stringify({ error: { code: 'unavailable', message: 'failed' } }) },
    { code: 0, stdout: JSON.stringify({ text: 'bad', warnings: [], extra: true }) },
  ])
    expect(() => decodeRisWriterResult({ ...result, stderr: '' })).toThrow();
  expect(() =>
    decodeRisWriterResult({
      code: 1,
      stdout: JSON.stringify({ error: { code: 'invalidRequest', message: 'input rejected' } }),
      stderr: '',
    }),
  ).toThrow(expect.objectContaining({ code: 'invalidRequest' }));
});

class AgentRisApplication extends KernelApplication {
  execution: CallContext | undefined;
  override projectTargetRead(context: CallContext) {
    this.execution = context;
    return super.projectTargetRead(context);
  }
  occupy() {
    return this.processes.reserve();
  }
  get admission() {
    return this.processes.status;
  }
}
for (const domain of ['project', 'application'] as const) {
  test(`real ${domain} execution uses the same RIS operation and library send revocation`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'scholoom-ris-agent-'));
    const model = await createModelServer();
    model.hold = true;
    const app = new AgentRisApplication(join(root, 'profile'), {
      modelEndpoint: model.url,
      environment: { MINIMAX_CN_API_KEY: 'synthetic' },
    });
    const held: ReturnType<AgentRisApplication['occupy']>[] = [];
    try {
      const { key: _key, ...input } = await saved(app);
      const projectId =
        domain === 'application'
          ? 'application'
          : (await app.call('project.create', { path: join(root, 'project'), trust: 'trusted' }))
              .id;
      const session = await app.call('session.create', { projectId });
      await app.call('session.send', {
        projectId,
        sessionId: session.id,
        instructionId: crypto.randomUUID(),
        text: 'Hold controlled execution.',
        materials: [],
      });
      await expect.poll(() => model.requests.length, { timeout: 20000 }).toBe(1);
      assert(app.execution);
      expect((await app.libraryTools(app.execution).call('library.format', input)).text).toContain(
        'ID  - ',
      );
      while (app.admission.active < app.admission.limit) held.push(app.occupy());
      const queued = app.libraryTools(app.execution).call('library.format', input);
      const rejected = expect(queued).rejects.toMatchObject({ code: 'permissionDenied' });
      await expect.poll(() => app.admission.waiting).toBe(1);
      await app.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
      held.pop()?.release();
      await rejected;
      await expect(
        app.libraryTools(app.execution).call('library.format', input),
      ).rejects.toMatchObject({ code: 'permissionDenied' });
    } finally {
      for (const slot of held) slot.release();
      model.release();
      await app.close();
      await model.close();
      await rm(root, { recursive: true });
    }
  });
}
