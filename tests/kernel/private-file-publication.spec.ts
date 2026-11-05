import childProcess from 'node:child_process';
import { lstat, mkdir, mkdtemp, readdir, readFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { atomicPrivateFile } from '../../packages/platform/dist/node.js';

test('owned atomic publication preserves exact bytes and refuses a replaced directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-owned-write-'));
  const owned = join(root, 'owned');
  await mkdir(owned);
  const identity = await lstat(owned, { bigint: true });
  const bytes = Buffer.from('known\r\n原字节\0\n');
  await atomicPrivateFile(owned, 'result.json', bytes, identity);
  expect(await readFile(join(owned, 'result.json'))).toEqual(bytes);
  await expect(atomicPrivateFile(owned, '../outside', bytes, identity)).rejects.toMatchObject({
    code: 'invalidRequest',
  });
  await expect(
    atomicPrivateFile(owned, 'other.json', bytes, { dev: identity.dev, ino: identity.ino + 1n }),
  ).rejects.toMatchObject({ code: 'contentChanged' });
  expect(await readdir(owned)).toEqual(['result.json']);
});

test('publication stays in the pinned directory if its path is swapped immediately before open', async () => {
  test.skip(process.platform === 'win32', 'Live cwd rename fixture requires POSIX semantics');
  const root = await mkdtemp(join(tmpdir(), 'scholoom-owned-write-race-'));
  const owned = join(root, 'owned'),
    outside = join(root, 'outside'),
    held = join(root, 'held');
  await mkdir(owned);
  await mkdir(outside);
  const identity = await lstat(owned, { bigint: true }),
    original = childProcess.execFile;
  try {
    childProcess.execFile = ((
      file: string,
      args: readonly string[] = [],
      options: childProcess.ExecFileOptions = {},
      callback?: unknown,
    ) => {
      const arguments_ = [...args];
      if (options.cwd === owned)
        arguments_[2] = `(function() {
        const fs = require('node:fs'), open = fs.openSync;
        fs.openSync = function(name, ...rest) {
          if (rest[0] === 'wx') { fs.renameSync(${JSON.stringify(owned)}, ${JSON.stringify(held)}); fs.symlinkSync(${JSON.stringify(outside)}, ${JSON.stringify(owned)}); }
          return open(name, ...rest);
        };
      })();${arguments_[2]}`;
      return Reflect.apply(original, childProcess, [file, arguments_, options, callback]);
    }) as typeof childProcess.execFile;
    syncBuiltinESMExports();
    await atomicPrivateFile(owned, 'result.md', 'owned bytes', identity);
    expect(await readdir(outside)).toEqual([]);
    expect(await readFile(join(held, 'result.md'), 'utf8')).toBe('owned bytes');
  } finally {
    childProcess.execFile = original;
    syncBuiltinESMExports();
  }
});
