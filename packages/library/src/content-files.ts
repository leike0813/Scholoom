import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { ownedPrivateDirectory, unlinkPrivateFile } from '@scholoom/platform/node';
import { OperationError } from '@scholoom/protocol/core';

export const contentDigest = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

/** Immutable library text, shared by notes and analysis; never follows special files. */
export async function contentBytes(
  directory: string,
  version: { ownerId: string; file: string; digest: string },
  limit: number,
): Promise<Buffer> {
  if (!/^[0-9a-f-]{36}\.(md|json)$/.test(version.file) || !/^[0-9a-f-]{36}$/.test(version.ownerId))
    throw new OperationError('unavailable', '正文登记无效。');
  const root = await lstat(directory),
    parent = await lstat(join(directory, version.ownerId));
  if (
    root.isSymbolicLink() ||
    !root.isDirectory() ||
    parent.isSymbolicLink() ||
    !parent.isDirectory()
  )
    throw new OperationError('permissionDenied', '正文目录归属异常。');
  const handle = await open(
    join(directory, version.ownerId, version.file),
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size > limit)
      throw new OperationError('unavailable', '正文无效或超限。');
    const buffer = Buffer.alloc(before.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    const bytes = buffer.subarray(0, length),
      after = await handle.stat();
    if (
      before.ctimeMs !== after.ctimeMs ||
      before.mtimeMs !== after.mtimeMs ||
      before.size !== after.size ||
      contentDigest(bytes) !== version.digest
    )
      throw new OperationError('contentChanged', '正文已在库外改变，请核查原文件。');
    return bytes;
  } finally {
    await handle.close();
  }
}

export async function contentDirectory(directory: string, ownerId: string, create = false) {
  if (!/^[0-9a-f-]{36}$/.test(ownerId))
    throw new OperationError('invalidRequest', '正文身份无效。');
  const parent = join(directory, ownerId),
    root = await lstat(directory, { bigint: true });
  if (root.isSymbolicLink() || !root.isDirectory())
    throw new OperationError('permissionDenied', '正文清理目录归属异常，已保留现场。');
  const owned = await ownedPrivateDirectory(directory, ownerId, root, create);
  if (!owned) return undefined;
  const verify = async () => {
    const currentRoot = await lstat(directory, { bigint: true }),
      current = await lstat(parent, { bigint: true });
    if (
      currentRoot.isSymbolicLink() ||
      currentRoot.ino !== root.ino ||
      currentRoot.dev !== root.dev ||
      current.isSymbolicLink() ||
      current.ino !== owned.ino ||
      current.dev !== owned.dev
    )
      throw new OperationError('contentChanged', '正文清理目录已经改变。');
  };
  await verify();
  return { identity: owned, verify };
}

/** Pins the owner directory in the platform adapter, including each unlink's final use. */
export async function discardContent(
  directory: string,
  ownerId: string,
  check: () => void,
  registered: () => string[] = () => [],
  forget: (file: string) => void = () => {},
): Promise<void> {
  const pinned = await contentDirectory(directory, ownerId);
  if (!pinned) {
    check();
    return;
  }
  const parent = join(directory, ownerId),
    { identity: owned, verify } = pinned;
  for await (const file of await opendir(parent)) {
    check();
    await verify();
    await unlinkPrivateFile(parent, file.name, owned);
    check();
    await verify();
  }
  for (;;) {
    const files = registered();
    if (!files.length) break;
    for (const file of files) {
      check();
      await verify();
      await unlinkPrivateFile(parent, file, owned);
      check();
      await verify();
      forget(file);
    }
  }
  check();
  await verify();
}
