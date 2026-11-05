import childProcess, { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog, MaterialFiles } from '../../packages/library/dist/node.js';
import { analysisInput, analysisSourceText } from '../library-analysis-fixture.js';

const actor = { kind: 'human', id: 'controlled-host-original-human' } as const;
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-analysis-protection-'));
  const profile = join(root, 'profile'),
    catalog = new LiteratureCatalog(profile, () => {});
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  const path = join(root, 'source.txt');
  await writeFile(path, analysisSourceText);
  const batch = catalog.importFiles({
    batchId: randomUUID(),
    paths: [path],
    storage: 'linked',
    purpose: 'body',
    version: 'published',
    origin: 'analysis-protection-fixture',
  });
  await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
  const sourceId = catalog.batch({ batchId: batch.id }).entries[0]!.sourceId!;
  const attachment = (await catalog.attachments({ sourceId })).attachments[0]!;
  const input = analysisInput(catalog.status().id, sourceId, attachment);
  return { root, profile, catalog, input, path };
}

test('library refuses publication into a swapped directory and can safely resume its owned cleanup', async () => {
  test.skip(process.platform === 'win32', 'Live directory rename fixture requires POSIX semantics');
  const { root, catalog, input, path } = await fixture();
  const directory = join(catalog.directory, 'analyses', input.analysisId),
    held = `${directory}-held`,
    outside = join(root, 'outside');
  await mkdir(outside);
  await writeFile(join(outside, 'keep.md'), 'unrelated later work');
  const original = childProcess.execFile;
  let swapped = false;
  try {
    childProcess.execFile = ((
      file: string,
      args: readonly string[] = [],
      options: childProcess.ExecFileOptions = {},
      callback?: unknown,
    ) => {
      const arguments_ = [...args];
      if (options.cwd === directory && !swapped) {
        swapped = true;
        arguments_[2] = `(function() {
          const fs = require('node:fs'), open = fs.openSync;
          fs.openSync = function(name, ...rest) {
            if (typeof rest[0] === 'string' && rest[0].startsWith('wx')) { fs.renameSync(${JSON.stringify(directory)}, ${JSON.stringify(held)}); fs.symlinkSync(${JSON.stringify(outside)}, ${JSON.stringify(directory)}); }
            return open(name, ...rest);
          };
        })();${arguments_[2]}`;
      }
      return Reflect.apply(original, childProcess, [file, arguments_, options, callback]);
    }) as typeof childProcess.execFile;
    syncBuiltinESMExports();
    const receipt = await catalog.acceptAnalysis(input, actor, () => {});
    expect(receipt).toMatchObject({ state: 'rejected', error: { code: 'contentChanged' } });
    expect(catalog.analyses({ libraryId: input.libraryId }).analyses).toEqual([]);
    expect(await readdir(outside)).toEqual(['keep.md']);
    childProcess.execFile = original;
    syncBuiltinESMExports();
    const target = { kind: 'analysis', id: input.analysisId } as const;
    const change = (requestId: string, action: 'trash' | 'purge', expectedRevision: number) =>
      catalog.changeTrash(
        { libraryId: input.libraryId, requestId, target, action, expectedRevision },
        actor,
      );
    const trash = await change(randomUUID(), 'trash', 0);
    expect(trash.state).toBe('committed');
    if (trash.state !== 'committed') throw new Error('Missing trash receipt');
    const requestId = randomUUID();
    expect(await change(requestId, 'purge', trash.record.revision)).toMatchObject({
      state: 'pending',
      error: { code: 'permissionDenied' },
    });
    expect(await readFile(join(outside, 'keep.md'), 'utf8')).toBe('unrelated later work');
    await unlink(directory);
    await rename(held, directory);
    expect(await change(requestId, 'purge', trash.record.revision)).toMatchObject({
      state: 'committed',
      record: { state: 'purged' },
    });
    expect(await readdir(directory)).toEqual([]);
    expect(await readFile(path, 'utf8')).toBe(analysisSourceText);
  } finally {
    childProcess.execFile = original;
    syncBuiltinESMExports();
    await catalog.close();
  }
});

test('a special analysis file cannot block reading or catalog shutdown', async () => {
  test.skip(process.platform === 'win32', 'FIFO fixture requires POSIX');
  const { catalog, input } = await fixture();
  try {
    expect(await catalog.acceptAnalysis(input, actor, () => {})).toMatchObject({
      state: 'committed',
    });
    const value = await catalog.analysis({
      libraryId: input.libraryId,
      analysisId: input.analysisId,
    });
    const digest = value.analysis.contents.find((c) => c.role === 'digest')!;
    const path = join(catalog.directory, 'analyses', input.analysisId, digest.basis);
    await unlink(path);
    execFileSync('mkfifo', [path]);
    await expect(
      catalog.readAnalysis({
        libraryId: input.libraryId,
        analysisId: input.analysisId,
        revision: 1,
        role: 'digest',
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
  } finally {
    await catalog.close();
  }
});

test('a delayed description keeps the content observation and deletion token together', async () => {
  const { catalog, input } = await fixture();
  const original = MaterialFiles.prototype.status;
  let release = () => {},
    entered = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let pause = true;
  try {
    expect(await catalog.acceptAnalysis(input, actor, () => {})).toMatchObject({
      state: 'committed',
    });
    const scope = { libraryId: input.libraryId, analysisId: input.analysisId };
    const observed = await catalog.analysis(scope);
    MaterialFiles.prototype.status = async function (material) {
      const actual = original.call(this, material);
      if (pause) {
        pause = false;
        entered();
        await held;
      }
      return actual;
    };
    const description = catalog.analysis(scope);
    await waiting;
    expect(
      await catalog.acceptAnalysis(
        { ...input, requestId: randomUUID(), expectedRevision: 1 },
        actor,
        () => {},
      ),
    ).toMatchObject({ state: 'committed', revision: 2 });
    release();
    const late = await description;
    expect(late.analysis.revision).toBe(1);
    expect(late.trashRevision).toBe(observed.trashRevision);
    expect(
      await catalog.changeTrash(
        {
          libraryId: input.libraryId,
          requestId: randomUUID(),
          target: { kind: 'analysis', id: input.analysisId },
          expectedRevision: late.trashRevision,
          action: 'trash',
        },
        actor,
      ),
    ).toMatchObject({ state: 'rejected', error: { code: 'contentChanged' } });
    expect((await catalog.analysis(scope)).analysis.revision).toBe(2);
  } finally {
    release();
    MaterialFiles.prototype.status = original;
    await catalog.close();
  }
});

test('close settles an accepted publication and restart never replays an interrupted prepared request', async () => {
  const { root, profile, catalog, input } = await fixture();
  const publication = catalog
    .acceptAnalysis(input, actor, () => {})
    .catch((error: unknown) => error);
  await catalog.close();
  expect(await publication).toMatchObject({ code: 'shuttingDown' });
  const next = new LiteratureCatalog(profile, () => {});
  await next.initialize();
  try {
    expect(
      next.analysisReceipt({ libraryId: input.libraryId, requestId: input.requestId }),
    ).toMatchObject({ state: 'rejected', error: { code: 'shuttingDown' } });
    expect(
      await next.acceptAnalysis({ ...input, requestId: randomUUID() }, actor, () => {}),
    ).toMatchObject({ state: 'committed', revision: 1 });
  } finally {
    await next.close();
  }
  const pending = { ...input, requestId: randomUUID(), expectedRevision: 1 };
  const payload = join(root, 'interrupted.json'),
    script = join(root, 'interrupted.mjs');
  await writeFile(payload, JSON.stringify({ profile, input: pending }));
  const moduleUrl = new URL('../../packages/library/dist/node.js', import.meta.url).href;
  // Crash our own isolated host at an observable, durable candidate milestone.
  await writeFile(
    script,
    `import {readFileSync,existsSync} from 'node:fs';
    import {join} from 'node:path'; import {LiteratureCatalog} from ${JSON.stringify(moduleUrl)};
    const {profile,input}=JSON.parse(readFileSync(process.argv[2],'utf8'));
    const catalog=new LiteratureCatalog(profile,()=>{}); await catalog.initialize();
    await catalog.acceptAnalysis(input,${JSON.stringify(actor)},()=>{
      const r=catalog.analysisReceipt({libraryId:input.libraryId,requestId:input.requestId});
      if(r.state==='prepared' && r.contents?.some(c=>existsSync(join(catalog.directory,'analyses',input.analysisId,c.basis)))) process.exit(0);
    }); throw new Error('No prepared candidate observed');`,
  );
  execFileSync(process.execPath, [script, payload], { timeout: 10000 });
  const reopened = new LiteratureCatalog(profile, () => {});
  await reopened.initialize();
  try {
    const scope = { libraryId: input.libraryId, analysisId: input.analysisId };
    const before = reopened.analysisReceipt({
      libraryId: input.libraryId,
      requestId: pending.requestId,
    });
    expect(before).toMatchObject({ state: 'prepared', candidateId: expect.any(String) });
    expect((await reopened.analysis(scope)).analysis.revision).toBe(1);
    const files = await readdir(join(reopened.directory, 'analyses', input.analysisId));
    expect(await reopened.acceptAnalysis(pending, actor, () => {})).toEqual(before);
    expect(await readdir(join(reopened.directory, 'analyses', input.analysisId))).toEqual(files);
    expect(
      await reopened.acceptAnalysis({ ...pending, requestId: randomUUID() }, actor, () => {}),
    ).toMatchObject({ state: 'committed', revision: 2 });
    expect(
      reopened.analysisReceipt({ libraryId: input.libraryId, requestId: pending.requestId }),
    ).toEqual(before);
  } finally {
    await reopened.close();
  }
});
