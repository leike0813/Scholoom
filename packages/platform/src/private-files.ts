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

export async function atomicPrivateFile(
  directory: string,
  filename: string,
  data: string | Uint8Array,
  identity?: { dev: bigint; ino: bigint },
): Promise<void> {
  if (identity) {
    if (!filename || filename === '.' || filename === '..' || /[\\/\0:]/.test(filename))
      throw new OperationError('invalidRequest', '写入对象必须是单个文件名。');
    const script = `
      const fs = require('node:fs');
      const crypto = require('node:crypto');
      let temporary;
      try {
        const current = fs.lstatSync('.', { bigint: true });
        if (!current.isDirectory() || String(current.dev) !== process.argv[1] || String(current.ino) !== process.argv[2]) {
          process.stdout.write('contentChanged');
        } else {
          const bytes = fs.readFileSync(0);
          temporary = '.' + crypto.randomUUID() + '.tmp';
          const fd = fs.openSync(temporary, 'wx', 0o600);
          try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
          if (process.platform !== 'win32') fs.chmodSync(temporary, 0o600);
          fs.renameSync(temporary, process.argv[3]);
          temporary = undefined;
        }
      } catch { process.stdout.write('unavailable'); }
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
      throw new OperationError('unavailable', '正文写入未确认，已保留现场。');
    }
    if (result === 'contentChanged')
      throw new OperationError('contentChanged', '正文目录已经改变。');
    if (result) throw new OperationError('unavailable', '正文写入未确认，已保留现场。');
    return;
  }
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  // 确保文件权限正确设置（open 的 mode 在某些平台可能不生效）
  if (process.platform !== 'win32') {
    await chmod(temporary, 0o600);
  }
  try {
    await rename(temporary, join(directory, filename));
  } finally {
    await unlink(temporary).catch(() => {});
  }
}
