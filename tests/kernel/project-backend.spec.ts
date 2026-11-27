import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { ManualApplication } from '../../apps/kernel/dist/manual.js';
import { openDirectoryFiles } from '../../packages/harness/dist/directory-files.js';
import { ProjectBackend } from '../../packages/harness/dist/node.js';
import { type CallContext, OperationError } from '../../packages/protocol/dist/core.js';
import type { ProjectFilePort } from '../../packages/protocol/dist/projects.js';

type DirectoryAccess = 'read' | 'write' | 'create' | 'overwrite' | 'send';

const directoryContext: CallContext = {
  moduleId: 'harness',
  role: 'execution',
  principal: { kind: 'agent', id: 'session' },
  projectId: 'directory',
  sessionId: 'session',
  runId: 'run',
  instanceId: 'instance',
};

async function directoryBackend(root: string, grant: (access: DirectoryAccess) => boolean) {
  const port = await openDirectoryFiles({
    root,
    context: directoryContext,
    authorize: (access) => {
      if (!grant(access)) throw new OperationError('permissionDenied', '授权已撤销。');
    },
  });
  const used: string[] = [];
  const saved: string[] = [];
  const backend = new ProjectBackend(
    port,
    'directory',
    new AbortController().signal,
    (path) => {
      used.push(path);
    },
    (path) => {
      saved.push(path);
    },
  );
  return { backend, used, saved };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// Only execution qualification is a fixture; broker, FileEdit origin and final file checks stay real.
class BackendApplication extends ManualApplication {
  private execution?: CallContext;

  executionFiles(projectId: string): ProjectFilePort {
    const sessionId = randomUUID();
    this.execution = {
      moduleId: 'harness',
      role: 'execution',
      principal: { kind: 'agent', id: sessionId },
      projectId,
      sessionId,
      runId: randomUUID(),
      instanceId: randomUUID(),
    };
    return this.projectFiles(this.execution);
  }

  protected override checkExecutionContext(context: CallContext): void {
    if (
      !this.execution ||
      context.role !== 'execution' ||
      context.principal.kind !== 'agent' ||
      context.principal.id !== this.execution.sessionId ||
      (['projectId', 'sessionId', 'runId', 'instanceId'] as const).some(
        (key) => context[key] !== this.execution?.[key],
      )
    )
      throw new OperationError('instanceMismatch', 'Fixture execution does not match.');
  }
}

test('project file tools accept a replaceable narrow port without a broker or host', async () => {
  let content = 'original evidence';
  let basis = 'basis-1';
  let allowed = true;
  const files: ProjectFilePort = {
    'project.check': async () => {
      if (!allowed) throw new OperationError('permissionDenied', 'revoked');
      return { ok: true };
    },
    'project.path': async ({ path }) => resolve('/project', path),
    'project.material': async () => ({
      projectId: 'project',
      fileId: 'file',
      nativePath: '/project/input.md',
      basis,
    }),
    'files.list': async () => ({
      entries: [{ fileId: 'file', name: 'input.md', path: 'input.md', kind: 'file' }],
    }),
    'files.read': async () => ({
      fileId: 'file',
      path: 'input.md',
      content,
      basis,
      truncated: false,
    }),
    'project.saveFile': async (input) => {
      if (input.basis !== basis || input.expectedFileId !== 'file')
        throw new OperationError('contentChanged', 'changed');
      const before = content;
      content = input.content;
      basis = 'basis-2';
      return {
        id: 'edit',
        fileId: 'file',
        path: input.path,
        before,
        after: content,
        createdAt: '2026-10-01',
        created: false,
      };
    },
  };
  const saved: string[] = [];
  const backend = new ProjectBackend(
    files,
    'project',
    new AbortController().signal,
    () => {},
    (path) => {
      saved.push(path);
    },
    undefined,
    { path: 'input.md', fileId: 'file' },
  );
  expect((await backend.read('/input.md')).content).toBe('original evidence');
  expect((await backend.edit('/input.md', 'original', 'updated')).occurrences).toBe(1);
  expect(content).toBe('updated evidence');
  expect(saved).toEqual(['input.md']);
  await backend.read('/input.md');
  allowed = false;
  expect((await backend.edit('/input.md', 'updated', 'forbidden')).error).toContain(
    'permissionDenied',
  );
  expect(content).toBe('updated evidence');
});

test('the production file port binds project scope and keeps final authorization in projects', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-project-port-'));
  const app = new ManualApplication(join(root, 'profile'));
  try {
    await app.initialize();
    const first = await app.projects.create(join(root, 'first'));
    const second = await app.projects.create(join(root, 'second'));
    for (const project of [first, second]) {
      project.grant({ trust: 'trusted', autoBackup: false });
      await project.save('input.md', project.project.id);
    }
    const port = app.projectFiles({
      moduleId: 'caller',
      role: 'product',
      principal: { kind: 'human', id: 'cannot-overwrite-host-role' },
      projectId: first.project.id,
    });
    expect(
      (await port['files.read']({ projectId: first.project.id, path: 'input.md' })).content,
    ).toBe(first.project.id);
    await expect(
      port['files.read']({ projectId: second.project.id, path: 'input.md' }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    first.grant({ trust: 'restricted', autoBackup: false });
    await expect(
      port['files.read']({ projectId: first.project.id, path: 'input.md' }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    const humanRead = await app.call('files.read', {
      projectId: first.project.id,
      path: 'input.md',
    });
    await app.call('files.save', {
      projectId: first.project.id,
      path: 'input.md',
      basis: humanRead.basis,
      content: 'human edit in restricted project',
    });
    expect((await first.read('input.md')).content).toBe('human edit in restricted project');
    await expect(
      port['project.material']({ projectId: first.project.id, path: 'input.md', agent: false }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
  } finally {
    await app.close();
    await rm(root, { recursive: true });
  }
});

test('a target read keeps its Agent source and cannot widen through nested host access', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-target-scope-'));
  const app = new ManualApplication(join(root, 'profile'));
  try {
    await app.initialize();
    const target = await app.projects.create(join(root, 'target'));
    const other = await app.projects.create(join(root, 'other'));
    for (const store of [target, other]) store.grant({ trust: 'trusted', autoBackup: false });
    const original = await target.save('input.md', 'retained evidence');
    const source = {
      role: 'execution' as const,
      principal: { kind: 'agent' as const, id: 'session' },
      projectId: 'application',
    };
    let valid = true;
    const authorize = () => {
      if (!valid) throw new OperationError('instanceMismatch', 'expired');
    };
    await app.projects.withTargetRead(source, target.project.id, authorize, async () => {
      await Promise.resolve();
      target.check('read');
      await expect(target.save('new.md', 'forbidden')).rejects.toMatchObject({
        code: 'permissionDenied',
      });
      await expect(target.files.reference('input.md', true)).rejects.toMatchObject({
        code: 'permissionDenied',
      });
      expect(target.files.location(original.fileId ?? '')).toMatchObject({ state: 'present' });
      for (const operation of ['write', 'send'] as const)
        expect(() => target.check(operation)).toThrow(
          expect.objectContaining({ code: 'permissionDenied' }),
        );
      app.projects.withAccess(
        { role: 'host', principal: { kind: 'system', id: 'host' }, projectId: target.project.id },
        () => {
          expect(() => target.check('write')).toThrow(
            expect.objectContaining({ code: 'permissionDenied' }),
          );
          expect(() => other.check('read')).toThrow(
            expect.objectContaining({ code: 'permissionDenied' }),
          );
        },
      );
      expect(() =>
        app.projects.withTargetRead(source, other.project.id, authorize, () => {}),
      ).toThrow(expect.objectContaining({ code: 'permissionDenied' }));
      valid = false;
      expect(() => target.check('read')).toThrow(
        expect.objectContaining({ code: 'instanceMismatch' }),
      );
    });
    await expect(
      app
        .projectTargetRead({
          moduleId: 'harness',
          ...source,
          sessionId: 'session',
          runId: 'stale',
          instanceId: 'stale',
          workDomain: { kind: 'application', projectId: 'application', sessionId: 'session' },
        })
        ['project.readTarget']({ targetProjectId: target.project.id, request: { kind: 'list' } }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    await expect(
      app.call('files.read', { projectId: 'application', path: '.scholoom/identity.json' }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
  } finally {
    await app.close();
    await rm(root, { recursive: true });
  }
});

test('revoking trust while an Agent save waits prevents its final write and keeps manual access', async () => {
  const root = test.info().outputPath('trust-save');
  const app = new BackendApplication(join(root, 'profile'));
  try {
    await app.initialize();
    const store = await app.projects.create(join(root, 'project'));
    store.grant({ trust: 'trusted', autoBackup: false });
    const created = await store.save('input.md', 'original');
    const source = await store.read('input.md');
    const entered = deferred();
    const release = deferred();
    const path = store.path.bind(store);
    let delayed = false;
    store.path = async (...args) => {
      const result = await path(...args);
      if (!delayed) {
        delayed = true;
        entered.resolve();
        await release.promise;
      }
      return result;
    };
    const files = app.executionFiles(store.project.id);
    const saving = files['project.saveFile']({
      projectId: store.project.id,
      path: 'input.md',
      content: 'Agent edit',
      basis: source.basis,
      ...(created.fileId ? { expectedFileId: created.fileId } : {}),
    });
    const rejected = expect(saving).rejects.toMatchObject({ code: 'permissionDenied' });
    await entered.promise;
    store.grant({ trust: 'restricted', autoBackup: false });
    release.resolve();
    await rejected;
    expect((await store.read('input.md')).content).toBe('original');
    const manual = await app.call('files.read', { projectId: store.project.id, path: 'input.md' });
    await app.call('files.save', {
      projectId: store.project.id,
      path: 'input.md',
      basis: manual.basis,
      content: 'manual edit after revocation',
    });
    expect((await store.read('input.md')).content).toBe('manual edit after revocation');
  } finally {
    await app.close();
  }
});

test('project material batches preserve Agent origin across delayed work while manual imports allow restricted projects', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-trust-library-'));
  const app = new ManualApplication(join(root, 'profile'));
  try {
    await app.initialize();
    const store = await app.projects.create(join(root, 'project'));
    store.grant({ trust: 'restricted', autoBackup: false });
    await store.save('input.md', 'source evidence');
    await app.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const request = {
      projectId: store.project.id,
      projectPaths: ['input.md'],
      purpose: 'evidence',
      version: 'unspecified',
      origin: 'trust-test',
    };
    const batch = await app.call('library.importProjectFiles', { ...request, batchId: 'manual' });
    await expect
      .poll(async () => (await app.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    expect((await app.call('library.batch', { batchId: batch.id })).batch.failed).toBe(0);
    const agent = app.libraryTools({
      moduleId: 'harness',
      role: 'execution',
      principal: { kind: 'agent', id: 'session' },
      projectId: store.project.id,
    });
    await expect(
      agent.call('library.importProjectFiles', { ...request, batchId: 'denied' }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    store.grant({ trust: 'trusted', autoBackup: false });
    const entered = deferred();
    const release = deferred();
    const material = store.material.bind(store);
    let delayed = false;
    store.material = async (path) => {
      const result = await material(path);
      if (!delayed) {
        delayed = true;
        entered.resolve();
        await release.promise;
      }
      return result;
    };
    const pending = await agent.call('library.importProjectFiles', {
      ...request,
      batchId: 'delayed',
    });
    await entered.promise;
    store.grant({ trust: 'restricted', autoBackup: false });
    release.resolve();
    await expect
      .poll(async () => (await app.call('library.batch', { batchId: pending.id })).batch.state)
      .toBe('interrupted');
    expect((await app.call('library.batch', { batchId: pending.id })).batch.error?.code).toBe(
      'permissionDenied',
    );
  } finally {
    await app.close();
    await rm(root, { recursive: true });
  }
});

for (const origin of ['manual', 'agent'] as const) {
  test(`${origin} project material batch keeps its source access rules after restart`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'scholoom-batch-trust-restart-'));
    const directory = join(root, 'profile');
    let app = new ManualApplication(directory);
    try {
      await app.initialize();
      const store = await app.projects.create(join(root, 'project'));
      store.grant({ trust: 'trusted', autoBackup: false });
      await store.save('input.md', 'retained source');
      await app.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
      const entered = deferred(),
        release = deferred();
      const material = store.material.bind(store);
      let delayed = false;
      store.material = async (path) => {
        const value = await material(path);
        if (!delayed) {
          delayed = true;
          entered.resolve();
          await release.promise;
        }
        return value;
      };
      const input = {
        projectId: store.project.id,
        batchId: `restart-${origin}`,
        projectPaths: ['input.md'],
        purpose: 'evidence',
        version: 'unspecified',
        origin: 'trust-restart',
      };
      const batch =
        origin === 'manual'
          ? await app.call('library.importProjectFiles', input)
          : await app
              .libraryTools({
                moduleId: 'harness',
                role: 'execution',
                principal: { kind: 'agent', id: 'session' },
                projectId: store.project.id,
              })
              .call('library.importProjectFiles', input);
      await entered.promise;
      await app.call('library.grant', { read: true, write: false, send: false, autoBackup: false });
      release.resolve();
      await expect
        .poll(async () => (await app.call('library.batch', { batchId: batch.id })).batch.state)
        .toBe('interrupted');
      store.grant({ trust: 'restricted', autoBackup: false });
      await app.close();
      app = new ManualApplication(directory);
      await app.initialize();
      await app.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
      await app.call('library.resume', { batchId: batch.id });
      await expect
        .poll(async () => (await app.call('library.batch', { batchId: batch.id })).batch.state)
        .toBe(origin === 'manual' ? 'completed' : 'interrupted');
      const actual = (await app.call('library.batch', { batchId: batch.id })).batch;
      if (origin === 'manual') expect(actual.failed).toBe(0);
      else expect(actual.error?.code).toBe('permissionDenied');
    } finally {
      await app.close();
      await rm(root, { recursive: true });
    }
  });
}

test('a moved expected report directory does not prevent saving an unrelated file', async () => {
  const root = test.info().outputPath('report-scope');
  const app = new BackendApplication(join(root, 'profile'));
  try {
    await app.initialize();
    const project = await app.projects.create(join(root, 'project'));
    project.grant({ trust: 'trusted', autoBackup: false });
    await project.files.mutate('mkdir', 'reports-directory', { path: 'reports' });
    const report = await project.save('reports/result.md', 'original report');
    if (!report.fileId) throw new Error('Expected the report identity');
    await project.save('notes.md', 'original notes');
    const port = app.executionFiles(project.project.id);
    const backend = new ProjectBackend(
      port,
      project.project.id,
      new AbortController().signal,
      () => {},
      () => {},
      undefined,
      { path: report.path, fileId: report.fileId },
    );
    await backend.read('/notes.md');
    await project.files.mutate('rename', 'move-reports', { path: 'reports', name: 'kept' });
    expect((await backend.edit('/notes.md', 'original', 'updated')).occurrences).toBe(1);
    expect((await project.read('notes.md')).content).toBe('updated notes');
    expect((await project.read('kept/result.md')).content).toBe('original report');
  } finally {
    await app.close();
  }
});

test('a selected directory serves read, search and conditional write', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-directory-'));
  const outside = await mkdtemp(join(tmpdir(), 'scholoom-outside-'));
  try {
    await writeFile(join(root, 'input.md'), 'original evidence');
    await mkdir(join(root, 'notes'));
    await writeFile(join(root, 'notes', 'second.md'), 'second material');
    await writeFile(join(outside, 'secret.md'), 'secret content');
    await symlink(join(outside, 'secret.md'), join(root, 'escape.md'));
    const { backend, used, saved } = await directoryBackend(root, () => true);

    expect((await backend.read('/input.md')).content).toBe('original evidence');
    expect(used).toEqual(['input.md']);
    expect((await backend.glob('*.md')).files?.map((file) => file.path) ?? []).toEqual([
      '/input.md',
    ]);
    expect((await backend.grep('material')).matches?.map((match) => match.path) ?? []).toEqual([
      '/notes/second.md',
    ]);
    expect((await backend.edit('/input.md', 'original', 'updated')).occurrences).toBe(1);
    expect(await readFile(join(root, 'input.md'), 'utf8')).toBe('updated evidence');
    expect((await backend.write('/summary.md', 'summary text')).error).toBeUndefined();
    expect(await readFile(join(root, 'summary.md'), 'utf8')).toBe('summary text');
    expect(saved).toEqual(['input.md', 'summary.md']);
  } finally {
    await rm(root, { recursive: true });
    await rm(outside, { recursive: true });
  }
});

test('links out of the selected directory are refused for read, search and write', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-directory-link-'));
  const outside = await mkdtemp(join(tmpdir(), 'scholoom-outside-link-'));
  try {
    await writeFile(join(root, 'input.md'), 'original evidence');
    await writeFile(join(outside, 'secret.md'), 'secret content');
    await symlink(join(outside, 'secret.md'), join(root, 'escape.md'));
    await symlink(outside, join(root, 'escape-dir'));
    const { backend } = await directoryBackend(root, () => true);

    expect((await backend.read('/escape.md')).error).toContain('permissionDenied');
    expect((await backend.read('/escape-dir/secret.md')).error).toContain('permissionDenied');
    expect((await backend.ls('/')).files?.map((file) => file.path) ?? []).not.toContain(
      '/escape.md',
    );
    expect((await backend.grep('secret')).matches).toEqual([]);
    expect((await backend.write('/escape.md', 'overwritten')).error).toContain('permissionDenied');
    expect(await readFile(join(outside, 'secret.md'), 'utf8')).toBe('secret content');
  } finally {
    await rm(root, { recursive: true });
    await rm(outside, { recursive: true });
  }
});

test('the host authorization is checked on every call and revocation keeps the file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-directory-revoke-'));
  try {
    await writeFile(join(root, 'input.md'), 'original evidence');
    const grants = new Set<DirectoryAccess>(['read', 'write', 'create', 'overwrite', 'send']);
    const { backend } = await directoryBackend(root, (access) => grants.has(access));
    expect((await backend.read('/input.md')).content).toBe('original evidence');

    grants.delete('send');
    expect((await backend.read('/input.md')).error).toContain('permissionDenied');
    grants.add('send');
    grants.delete('read');
    expect((await backend.read('/input.md')).error).toContain('permissionDenied');
    grants.add('read');

    expect((await backend.edit('/input.md', 'original', 'updated')).occurrences).toBe(1);
    expect(await readFile(join(root, 'input.md'), 'utf8')).toBe('updated evidence');
  } finally {
    await rm(root, { recursive: true });
  }
});

test('a read basis that no longer matches refuses the write and keeps the current file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-directory-basis-'));
  try {
    await writeFile(join(root, 'input.md'), 'original evidence');
    const { backend } = await directoryBackend(root, () => true);
    await backend.read('/input.md');
    await writeFile(join(root, 'input.md'), 'external replacement');

    expect((await backend.edit('/input.md', 'original', 'updated')).error).toContain(
      'contentChanged',
    );
    expect(await readFile(join(root, 'input.md'), 'utf8')).toBe('external replacement');

    // A file replaced by another identity is refused even with identical content.
    await backend.read('/input.md');
    await writeFile(join(root, 'other.md'), 'external replacement');
    await rename(join(root, 'other.md'), join(root, 'input.md'));
    expect((await backend.edit('/input.md', 'external', 'updated')).error).toContain(
      'contentChanged',
    );
    expect(await readFile(join(root, 'input.md'), 'utf8')).toBe('external replacement');

    const other = await directoryBackend(root, () => true);
    await Promise.all([backend.read('/input.md'), other.backend.read('/input.md')]);
    const concurrent = await Promise.all([
      backend.edit('/input.md', 'external', 'first'),
      other.backend.edit('/input.md', 'external', 'second'),
    ]);
    expect(concurrent.filter(({ occurrences }) => occurrences === 1)).toHaveLength(1);
    expect(concurrent.filter(({ error }) => error?.includes('contentChanged'))).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true });
  }
});

test('creating and overwriting are authorized independently and overwriting needs evidence', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-directory-grant-'));
  try {
    await writeFile(join(root, 'input.md'), 'original evidence');
    const grants = new Set<DirectoryAccess>(['read', 'write', 'send']);
    const { backend } = await directoryBackend(root, (access) => grants.has(access));

    expect((await backend.write('/created.md', 'new file')).error).toContain('permissionDenied');
    expect(existsSync(join(root, 'created.md'))).toBe(false);
    grants.add('create');
    expect((await backend.write('/created.md', 'new file')).error).toBeUndefined();
    expect(await readFile(join(root, 'created.md'), 'utf8')).toBe('new file');

    // A write without prior evidence may not replace an existing file.
    grants.add('overwrite');
    expect((await backend.write('/input.md', 'replaced')).error).toContain('contentChanged');
    expect(await readFile(join(root, 'input.md'), 'utf8')).toBe('original evidence');

    // Prior evidence turns the same write into an overwrite.
    await backend.read('/input.md');
    grants.delete('overwrite');
    expect((await backend.edit('/input.md', 'original', 'updated')).error).toContain(
      'permissionDenied',
    );
    expect(await readFile(join(root, 'input.md'), 'utf8')).toBe('original evidence');
    grants.add('overwrite');
    expect((await backend.edit('/input.md', 'original', 'updated')).occurrences).toBe(1);
    expect(await readFile(join(root, 'input.md'), 'utf8')).toBe('updated evidence');
  } finally {
    await rm(root, { recursive: true });
  }
});

test('a file beyond the read range is truncated and refuses an edit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-directory-range-'));
  try {
    await writeFile(join(root, 'large.md'), 'x'.repeat(300000));
    const { backend } = await directoryBackend(root, () => true);

    const read = await backend.read('/large.md');
    expect(read.content?.length).toBeLessThanOrEqual(16384);
    expect((await backend.edit('/large.md', 'x', 'y')).error).toContain('contentChanged');
    expect((await readFile(join(root, 'large.md'), 'utf8')).length).toBe(300000);
  } finally {
    await rm(root, { recursive: true });
  }
});
