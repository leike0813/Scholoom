import childProcess from 'node:child_process';
import fs, { lstat, mkdir, mkdtemp, readdir, readFile, rename, symlink } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { atomicPrivateFile, ownedPrivateDirectory } from '../../packages/platform/dist/node.js';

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
          if (rest[0] === 'wx+') { fs.renameSync(${JSON.stringify(owned)}, ${JSON.stringify(held)}); fs.symlinkSync(${JSON.stringify(outside)}, ${JSON.stringify(owned)}); }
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

test('owner identities and creation stay under the fixed root across root replacement', async () => {
  test.skip(process.platform === 'win32', 'Live cwd rename fixture requires POSIX semantics');
  const root = await mkdtemp(join(tmpdir(), 'scholoom-owned-root-'));
  const owned = join(root, 'root'),
    outside = join(root, 'outside'),
    held = join(root, 'held');
  await mkdir(owned);
  await mkdir(outside);
  const identity = await lstat(owned, { bigint: true });
  expect(await ownedPrivateDirectory(owned, 'absent', identity)).toBeUndefined();
  const captured = await ownedPrivateDirectory(owned, 'child', identity, true);
  expect(captured).toEqual(
    expect.objectContaining({ dev: expect.any(BigInt), ino: expect.any(BigInt) }),
  );
  await rename(owned, held);
  await symlink(outside, owned);
  await expect(
    ownedPrivateDirectory(owned, 'external-child', identity, true),
  ).rejects.toMatchObject({ code: 'contentChanged' });
  expect(await readdir(outside)).toEqual([]);
});

for (const variant of [
  { pinned: true, mutation: 'symlink' },
  { pinned: false, mutation: 'symlink' },
  { pinned: true, mutation: 'content' },
  { pinned: false, mutation: 'content' },
] as const) {
  const { pinned, mutation } = variant;
  test(`temporary ${mutation} change cannot damage existing files or confirm publication (${pinned ? 'pinned' : 'unbound'})`, async () => {
    test.skip(process.platform === 'win32', 'Symlink and POSIX mode fixture');
    const root = await mkdtemp(join(tmpdir(), 'scholoom-temp-replacement-'));
    const owned = join(root, 'owned'),
      victim = join(root, 'external-script');
    await mkdir(owned);
    await fs.writeFile(victim, 'external must survive', { mode: 0o755 });
    await fs.writeFile(join(owned, 'result.md'), 'previous confirmed');
    const identity = await lstat(owned, { bigint: true });
    const nativeExec = childProcess.execFile,
      nativeOpen = fs.open;
    let injected = false;
    try {
      childProcess.execFile = ((
        file: string,
        args: readonly string[] = [],
        options: childProcess.ExecFileOptions = {},
        callback?: unknown,
      ) => {
        const arguments_ = [...args];
        if (options.cwd === owned) {
          injected = true;
          arguments_[2] = `(function() {
            const fs = require('node:fs'), open = fs.openSync, sync = fs.fsyncSync;
            let candidate;
            fs.openSync = function(name, ...rest) { if (rest[0] === 'wx+') candidate = name; return open(name, ...rest); };
            fs.fsyncSync = function(fd) {
              sync(fd);
              if (candidate) {
                if (${JSON.stringify(mutation)} === 'content') fs.writeFileSync(candidate, 'corrupted');
                else { fs.unlinkSync(candidate); fs.symlinkSync(${JSON.stringify(victim)}, candidate); }
                candidate = undefined;
              }
            };
          })();${arguments_[2]}`;
        }
        return Reflect.apply(nativeExec, childProcess, [file, arguments_, options, callback]);
      }) as typeof childProcess.execFile;
      fs.open = async (...args: Parameters<typeof fs.open>) => {
        const handle = await nativeOpen(...args);
        if (typeof args[0] === 'string' && args[0].startsWith(`${owned}/`) && args[1] === 'wx+') {
          const sync = handle.sync.bind(handle);
          handle.sync = async () => {
            await sync();
            injected = true;
            if (mutation === 'content') await fs.writeFile(args[0], 'corrupted');
            else {
              await fs.unlink(args[0]);
              await symlink(victim, args[0]);
            }
          };
        }
        return handle;
      };
      syncBuiltinESMExports();
      await expect(
        atomicPrivateFile(owned, 'result.md', 'candidate', pinned ? identity : undefined),
      ).rejects.toMatchObject({ code: 'contentChanged' });
      expect(injected).toBe(true);
      expect(await readFile(victim, 'utf8')).toBe('external must survive');
      expect((await fs.stat(victim)).mode & 0o777).toBe(0o755);
      expect(await readFile(join(owned, 'result.md'), 'utf8')).toBe('previous confirmed');
    } finally {
      childProcess.execFile = nativeExec;
      fs.open = nativeOpen;
      syncBuiltinESMExports();
    }
  });
}
