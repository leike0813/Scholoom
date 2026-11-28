import assert from 'node:assert/strict';
import * as childProcess from 'node:child_process';
import * as filesystem from 'node:fs/promises';
import { join } from 'node:path';
import { mock, test } from 'node:test';
import { promisify } from 'node:util';
import {
  systemReportNames,
  systemReportUnitTexts,
} from '../../../packages/platform/dist/system-report-unit.js';

test('report OS adapter verifies the original range and settles stopped units', async (t) => {
  // Only OS effects and UID observations are substitutes; no real root operation is performed.
  const input = {
    configId: '11111111-2222-4333-8444-555555555555',
    storageId: '66666666-7777-4888-9999-aaaaaaaaaaaa',
    programId: 'fixed',
    programVersion: '1',
    policyId: 'fixed',
    policyVersion: '1',
    assets: 1,
    inputs: {
      bootId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      manifest: '31:712:500:100:100',
      permit: { dev: '32', ino: '32001' },
      events: { dev: '32', ino: '32002' },
      stdout: { dev: '32', ino: '32003' },
      stderr: { dev: '32', ino: '32004' },
    },
  };
  const config = {
    configId: input.configId,
    controlUid: 60000,
    controlGid: 60000,
    kernelUid: 1000,
    kernelGid: 1000,
    privateRoot: '/var/lib/scholoom-synthetic/records',
    launcher: '/opt/scholoom-synthetic/launcher',
    programId: input.programId,
    programVersion: input.programVersion,
    policy: {
      id: input.policyId,
      version: input.policyVersion,
      profile: 'linux-x64-system-v1',
      cpuPercent: 20,
      memoryBytes: 67108864,
      swapBytes: 0,
      tasks: 16,
      outputBytes: 65536,
      runtimeMs: 20000,
      stopGraceMs: 100,
    },
  };
  const names = systemReportNames(input.configId, input.storageId);
  const slot = join(config.privateRoot, input.storageId);
  const parent = { bootId: input.inputs.bootId, dev: '31', ino: '31001' };
  const expected = {
    scope: {
      ...parent,
      invocationId: '0123456789abcdef0123456789abcdef',
      controllerPid: 4242,
      controllerBirth: '99001',
    },
    runtimeUid: 40001,
    runtimeGid: 40002,
    limits: {
      cpuQuota: '20000',
      cpuPeriod: '100000',
      memoryBytes: '67108864',
      swapBytes: '0',
      tasks: '16',
    },
  };
  const launch = `/run/systemd/system/.${names.unit}.launch`;
  const files = new Map([
    ...[...systemReportUnitTexts(input, slot, config)].map(([name, text]) => [
      `/run/systemd/system/${name}`,
      text,
    ]),
    [launch, `${input.inputs.bootId}\n${input.inputs.manifest}\n`],
    [`${launch}.parent`, JSON.stringify(parent)],
    ['/proc/sys/kernel/random/boot_id', input.inputs.bootId],
  ]);
  const native = [];
  const changes = [];
  const unitStates = new Map();
  let cgroup;
  const missing = () => Object.assign(new Error('Missing fixture object'), { code: 'ENOENT' });
  const execFile = () => {
    throw new Error('Unexpected callback-style OS operation');
  };
  execFile[promisify.custom] = async (file, args) => {
    if (file.endsWith('/report-system')) {
      native.push(args);
      return { stdout: JSON.stringify(expected) };
    }
    assert.equal(file, '/usr/bin/systemctl');
    if (args[1] !== 'show') {
      changes.push(args[1]);
      return { stdout: '' };
    }
    const name = args[2];
    const fragment = `/run/systemd/system/${name}`;
    const fields = {
      Id: name,
      LoadState: files.has(fragment) || name === names.slice ? 'loaded' : 'not-found',
      ActiveState: 'inactive',
      SubState: 'dead',
      FragmentPath: files.has(fragment) ? fragment : '',
      SourcePath: '',
      DropInPaths: '',
      Transient: 'no',
      ControlGroup: '',
      InvocationID: '',
      Job: '',
      NeedDaemonReload: 'no',
      ...unitStates.get(name),
    };
    return {
      stdout: Object.entries(fields)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(''),
    };
  };
  const { default: _fsDefault, ...fsExports } = filesystem;
  const { default: _cpDefault, ...cpExports } = childProcess;
  mock.module('node:child_process', {
    namedExports: {
      ...cpExports,
      execFile,
      spawn: () => {
        throw new Error('Unexpected process launch');
      },
    },
  });
  mock.module('node:fs/promises', {
    namedExports: {
      ...fsExports,
      async readFile(path) {
        assert(files.has(path), `Unexpected read: ${path}`);
        return files.get(path);
      },
      async lstat(path, options) {
        if (path === `/sys/fs/cgroup${names.cgroup}`) {
          if (!cgroup) throw missing();
          return cgroup;
        }
        if (options?.bigint) {
          if (!files.has(path)) throw missing();
          return { isFile: () => true, uid: 0n, nlink: 1n, mode: 0o600n, dev: 31n, ino: 7n };
        }
        return {
          isDirectory: () => true,
          isFile: () => true,
          uid: path.startsWith(config.privateRoot) ? config.controlUid : 0,
          mode: 0o700,
        };
      },
      async open(path) {
        if (path === '/run/systemd/system')
          return {
            async sync() {
              changes.push('sync');
            },
            async close() {},
          };
        assert([`${launch}.parent`, `${launch}.retired`].includes(path));
        if (!files.has(path)) throw missing();
        return {
          async stat() {
            return { isFile: () => true, uid: 0, nlink: 1, mode: 0o600, size: 100 };
          },
          async readFile() {
            return files.get(path);
          },
          async close() {},
        };
      },
      async unlink(path) {
        assert(files.delete(path));
        changes.push('unlink');
      },
    },
  });
  const uid = process.getuid;
  const euid = process.geteuid;
  process.getuid = process.geteuid = () => 0;
  try {
    const { createSystemReportManagerHost } = await import(
      '../../../packages/platform/dist/system-report-os.js'
    );
    const host = createSystemReportManagerHost(config);
    await t.test(
      'verification projects the full start descriptor into the capture contract',
      async () => {
        await host.verify(input, expected);
        assert.deepEqual(native, [['--capture', input.configId, input.storageId]]);
      },
    );

    files.set(`${launch}.retired`, JSON.stringify({ launch: files.get(launch), parent }));
    for (const path of [
      launch,
      `${launch}.parent`,
      ...[names.slice, names.unit].map((name) => `/run/systemd/system/${name}`),
    ])
      files.delete(path);
    const stopped = { ...input, scope: expected.scope };

    await t.test('already-clean stopped units require only observation', async () => {
      await host.release(stopped);
      assert.deepEqual(changes, []);
      assert(files.has(`${launch}.retired`));
    });
    await t.test(
      'interrupted cleanup still reloads the original system configuration',
      async () => {
        changes.length = 0;
        unitStates.set(names.unit, {
          LoadState: 'loaded',
          FragmentPath: `/run/systemd/system/${names.unit}`,
        });
        await host.release(stopped);
        assert(changes.includes('daemon-reload'));
      },
    );
    await t.test('a pending slice job prevents cleanup', async () => {
      changes.length = 0;
      unitStates.clear();
      unitStates.set(names.slice, { Job: '123' });
      await assert.rejects(host.release(stopped), { code: 'outcomeUnknown' });
      assert.deepEqual(changes, []);
    });
    await t.test('a cgroup with different identity prevents cleanup', async () => {
      unitStates.clear();
      cgroup = { dev: BigInt(parent.dev), ino: BigInt(parent.ino) + 1n };
      await assert.rejects(host.release(stopped), { code: 'outcomeUnknown' });
      assert.deepEqual(changes, []);
      assert(files.has(`${launch}.retired`));
    });
  } finally {
    process.getuid = uid;
    process.geteuid = euid;
    mock.restoreAll();
  }
});
