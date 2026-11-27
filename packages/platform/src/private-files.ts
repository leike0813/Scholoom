import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { OperationError } from '@scholoom/protocol/core';
import { nodeEnvironment } from './processes.js';

/** A private child's cwd pins the parent without changing the host's working directory. */
export async function unlinkPrivateFile(
  directory: string,
  filename: string,
  identity: { dev: bigint; ino: bigint },
): Promise<void> {
  if (!filename || filename === '.' || filename === '..' || /[\\/\0:]/.test(filename))
    throw new OperationError('invalidRequest', '清理对象必须是单个文件名。');
  const script = `
    const fs = require('node:fs');
    try {
      const current = fs.lstatSync('.', { bigint: true });
      if (!current.isDirectory() || String(current.dev) !== process.argv[1] ||
          String(current.ino) !== process.argv[2]) {
        process.stdout.write('contentChanged');
      } else {
        fs.unlinkSync(process.argv[3]);
      }
    } catch (error) {
      process.stdout.write(error.code === 'ENOENT' ? 'missing' : 'unavailable');
    }
  `;
  let result: string;
  try {
    result = await new Promise<string>((resolve, reject) => {
      execFile(
        process.execPath,
        [
          '--input-type=commonjs',
          '-e',
          script,
          String(identity.dev),
          String(identity.ino),
          filename,
        ],
        {
          cwd: directory,
          env: nodeEnvironment(),
          windowsHide: true,
          timeout: 5000,
          maxBuffer: 1024,
        },
        (error, stdout) => (error ? reject(error) : resolve(stdout)),
      );
    });
  } catch {
    throw new OperationError('unavailable', '笔记文件清理未确认，已保留现场。');
  }
  if (result === 'contentChanged')
    throw new OperationError('contentChanged', '笔记清理目录已经改变。');
  if (result && result !== 'missing')
    throw new OperationError('unavailable', '笔记文件清理未确认，已保留现场。');
}

export async function privateDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 });
  if ((await lstat(path)).isSymbolicLink())
    throw new OperationError('permissionDenied', '私有目录不能使用符号链接。');
  if (process.platform !== 'win32') {
    await chmod(path, 0o700);
    return;
  }
  const script = [
    '$ErrorActionPreference = "Stop"',
    '$acl = [System.Security.AccessControl.DirectorySecurity]::new()',
    '$acl.SetAccessRuleProtection($true, $false)',
    '$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User',
    '$inheritance = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit',
    '$rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, [System.Security.AccessControl.FileSystemRights]::FullControl, $inheritance, [System.Security.AccessControl.PropagationFlags]::None, [System.Security.AccessControl.AccessControlType]::Allow)',
    '$acl.AddAccessRule($rule)',
    '$current = [System.IO.Directory]::GetAccessControl($env:SCHOOLOOM_PRIVATE_PATH)',
    '$owner = $current.GetOwner([System.Security.Principal.SecurityIdentifier])',
    '$raw = [System.Security.AccessControl.RawSecurityDescriptor]::new($current.GetSecurityDescriptorBinaryForm(), 0)',
    '$expected = [System.Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)',
    // Reapplying inheritable ACLs changes child ctime even when file contents are unchanged.
    'if ($current.AreAccessRulesProtected -and $owner.Value -eq $sid.Value -and $null -ne $raw.DiscretionaryAcl -and $raw.DiscretionaryAcl.Count -eq 1 -and $raw.DiscretionaryAcl[0].Equals($expected.DiscretionaryAcl[0])) { exit 0 }',
    'if ($owner.Value -ne $sid.Value) { $acl.SetOwner($sid) }',
    '[System.IO.Directory]::SetAccessControl($env:SCHOOLOOM_PRIVATE_PATH, $acl)',
  ].join('; ');
  try {
    await promisify(execFile)(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-Command', script],
      {
        windowsHide: true,
        env: { ...process.env, SCHOOLOOM_PRIVATE_PATH: path },
      },
    );
  } catch (error) {
    throw new OperationError(
      'permissionDenied',
      `无法设置 Windows 目录权限: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Captures/creates a child under a fixed root; no owner identity is taken through a mutable root path. */
export async function ownedPrivateDirectory(
  directory: string,
  name: string,
  root: { dev: bigint; ino: bigint },
  create = false,
): Promise<{ dev: bigint; ino: bigint } | undefined> {
  if (!name || name === '.' || name === '..' || /[\\/\0:]/.test(name))
    throw new OperationError('invalidRequest', '正文目录必须是单个名称。');
  const script = `
    const fs = require('node:fs');
    try {
      const current = fs.lstatSync('.', { bigint: true });
      if (!current.isDirectory() || String(current.dev) !== process.argv[1] || String(current.ino) !== process.argv[2]) process.stdout.write('contentChanged');
      else {
        if (process.argv[4] === 'create') {
          try { fs.mkdirSync(process.argv[3], { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
        }
        const owner = fs.lstatSync(process.argv[3], { bigint: true });
        if (!owner.isDirectory() || owner.isSymbolicLink()) process.stdout.write('permissionDenied');
        else process.stdout.write(JSON.stringify({ dev: String(owner.dev), ino: String(owner.ino) }));
      }
    } catch (error) { process.stdout.write(error.code === 'ENOENT' ? 'missing' : 'unavailable'); }
  `;
  let result: string;
  try {
    result = await new Promise<string>((resolve, reject) => {
      execFile(
        process.execPath,
        [
          '--input-type=commonjs',
          '-e',
          script,
          String(root.dev),
          String(root.ino),
          name,
          create ? 'create' : 'inspect',
        ],
        {
          cwd: directory,
          env: nodeEnvironment(),
          windowsHide: true,
          timeout: 5000,
          maxBuffer: 1024,
        },
        (error, stdout) => (error ? reject(error) : resolve(stdout)),
      );
    });
  } catch {
    throw new OperationError('unavailable', '正文目录核验未确认。');
  }
  if (result === 'missing' && !create) return undefined;
  if (result === 'contentChanged')
    throw new OperationError('contentChanged', '正文根目录已经改变。');
  if (result === 'permissionDenied')
    throw new OperationError('permissionDenied', '正文目录归属异常。');
  try {
    const value = JSON.parse(result) as { dev: string; ino: string };
    return { dev: BigInt(value.dev), ino: BigInt(value.ino) };
  } catch {
    throw new OperationError('unavailable', '正文目录核验未确认。');
  }
}

type ConditionalPublication = { create: true } | { create: false; basis: string; mode: number };
export function atomicPrivateFile(
  directory: string,
  filename: string,
  data: string | Uint8Array,
  identity: { dev: bigint; ino: bigint },
  publication: ConditionalPublication,
): Promise<string>;
export function atomicPrivateFile(
  directory: string,
  filename: string,
  data: string | Uint8Array,
  identity?: { dev: bigint; ino: bigint },
): Promise<void>;
export async function atomicPrivateFile(
  directory: string,
  filename: string,
  data: string | Uint8Array,
  identity?: { dev: bigint; ino: bigint },
  publication?: ConditionalPublication,
): Promise<string | void> {
  if (identity) {
    if (!filename || filename === '.' || filename === '..' || /[\\/\0:]/.test(filename))
      throw new OperationError('invalidRequest', '写入对象必须是单个文件名。');
    const script = `
      const fs = require('node:fs');
      const crypto = require('node:crypto');
      let temporary;
      let committed = false;
      const publication = JSON.parse(process.argv[4]);
      try {
        const current = fs.lstatSync('.', { bigint: true });
        if (!current.isDirectory() || String(current.dev) !== process.argv[1] || String(current.ino) !== process.argv[2]) {
          process.stdout.write('contentChanged');
        } else {
          const bytes = fs.readFileSync(0);
          temporary = '.' + crypto.randomUUID() + '.tmp';
          const fd = fs.openSync(temporary, 'wx+', 0o600);
          try {
            fs.writeFileSync(fd, bytes);
            fs.fsyncSync(fd);
            if (process.platform !== 'win32') fs.fchmodSync(fd, publication?.mode ?? 0o600);
            const written = fs.fstatSync(fd, { bigint: true });
            const observed = Buffer.alloc(bytes.length + 1);
            const verify = (name) => {
              const published = fs.lstatSync(name, { bigint: true });
              if (!published.isFile() || published.dev !== written.dev || published.ino !== written.ino || published.size !== BigInt(bytes.length)) {
                throw Object.assign(new Error(), { code: 'contentChanged' });
              }
              let length = 0;
              while (length < observed.length) {
                const count = fs.readSync(fd, observed, length, observed.length - length, length);
                if (!count) break;
                length += count;
              }
              if (!bytes.equals(observed.subarray(0, length))) throw Object.assign(new Error(), { code: 'contentChanged' });
            };
            verify(temporary);
            if (publication?.create) {
              fs.linkSync(temporary, process.argv[3]);
              committed = true;
            } else {
              if (publication) {
                const target = fs.lstatSync(process.argv[3], { bigint: true });
                const basis = [target.dev, target.ino, target.size, target.mtimeNs, target.ctimeNs].join(':');
                if (!target.isFile() || target.nlink !== 1n || basis !== publication.basis)
                  throw Object.assign(new Error(), { code: 'contentChanged' });
              }
              fs.renameSync(temporary, process.argv[3]);
              committed = true;
              temporary = undefined;
            }
            verify(process.argv[3]);
            if (publication) process.stdout.write(written.dev + ':' + written.ino);
          } finally { fs.closeSync(fd); }
        }
      } catch (error) {
        const changed = error.code === 'contentChanged' || publication && ['ENOENT', 'EEXIST'].includes(error.code);
        process.stdout.write(publication && committed ? 'outcomeUnknown' : changed ? 'contentChanged' : 'unavailable');
      }
      finally { if (temporary) { try { fs.unlinkSync(temporary); } catch {} } }
    `;
    let result: string;
    try {
      result = await new Promise<string>((resolve, reject) => {
        const child = execFile(
          process.execPath,
          [
            '--input-type=commonjs',
            '-e',
            script,
            String(identity.dev),
            String(identity.ino),
            filename,
            JSON.stringify(publication ?? null),
          ],
          {
            cwd: directory,
            env: nodeEnvironment(),
            windowsHide: true,
            timeout: 5000,
            maxBuffer: 1024,
          },
          (error, stdout) => (error ? reject(error) : resolve(stdout)),
        );
        child.stdin?.on('error', () => {});
        child.stdin?.end(data);
      });
    } catch {
      if (publication) throw new OperationError('outcomeUnknown', '文件发布结果未确认。');
      throw new OperationError('unavailable', '正文写入未确认，已保留现场。');
    }
    if (publication && result === 'outcomeUnknown')
      throw new OperationError('outcomeUnknown', '实际发布文件已变化，请核查现状。');
    if (publication && /^\d+:\d+$/.test(result)) return result;
    if (result === 'contentChanged')
      throw new OperationError('contentChanged', '正文目录已经改变。');
    if (result) throw new OperationError('unavailable', '正文写入未确认，已保留现场。');
    return;
  }
  const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx+', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
    if (process.platform !== 'win32') await handle.chmod(0o600);
    const written = await handle.stat({ bigint: true });
    const observed = Buffer.alloc(bytes.length + 1);
    const verify = async (path: string) => {
      const published = await lstat(path, { bigint: true });
      if (
        !published.isFile() ||
        published.dev !== written.dev ||
        published.ino !== written.ino ||
        published.size !== BigInt(bytes.length)
      )
        throw new OperationError('contentChanged', '发布文件已变化，写入结果未确认。');
      let length = 0;
      while (length < observed.length) {
        const { bytesRead } = await handle.read(observed, length, observed.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      if (!bytes.equals(observed.subarray(0, length)))
        throw new OperationError('contentChanged', '发布正文已变化，写入结果未确认。');
    };
    await verify(temporary);
    await rename(temporary, join(directory, filename));
    await verify(join(directory, filename));
  } finally {
    await handle.close();
    await unlink(temporary).catch(() => {});
  }
}
