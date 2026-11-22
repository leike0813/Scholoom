import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { TypstPackages } from '../../packages/editor/src/typst-packages.js';
import { OperationError } from '../../packages/protocol/dist/core.js';

type TarEntry = {
  name: string;
  type?: string;
  content?: string | Buffer;
  declaredSize?: number;
  prefix?: string;
  checksum?: number;
};

type FetchCall = { url: string; init: RequestInit | undefined };

let root = '';
let restoreFetch: (() => void) | undefined;

test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'scholoom-typst-packages-'));
});

test.afterEach(async () => {
  restoreFetch?.();
  restoreFetch = undefined;
  await rm(root, { recursive: true, force: true });
});

function tar(entries: TarEntry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const content = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(entry.content ?? '');
    const size = entry.declaredSize ?? content.byteLength;
    const header = Buffer.alloc(512);
    header.write(entry.name, 0, 100, 'utf8');
    header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
    header.write(entry.type ?? '0', 156, 'binary');
    header.write('ustar\0', 257, 'binary');
    header.write('00', 263, 'binary');
    if (entry.prefix) header.write(entry.prefix, 345, 155, 'utf8');
    header.fill(0x20, 148, 156);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${(entry.checksum ?? sum).toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
    blocks.push(header);
    if (content.byteLength && size <= content.byteLength) {
      const body = content.subarray(0, size);
      blocks.push(body, Buffer.alloc((512 - (body.byteLength % 512)) % 512));
    }
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

function manifest(name = 'sample', version = '1.2.3'): string {
  return `[package]\nname = "${name}"\nversion = "${version}"\nentrypoint = "lib.typ"\n`;
}

function packageEntries(
  name = 'sample',
  version = '1.2.3',
  extra: TarEntry[] = [],
): [TarEntry, TarEntry, ...TarEntry[]] {
  return [
    { name: 'typst.toml', content: manifest(name, version) },
    { name: 'lib.typ', content: '#let value = 42\n' },
    ...extra,
  ];
}

function packageArchive(name = 'sample', version = '1.2.3', extra: TarEntry[] = []): Buffer {
  return gzipSync(tar(packageEntries(name, version, extra)));
}

function response(body: Uint8Array | string, headers: Record<string, string> = {}): Response {
  const payload = typeof body === 'string' ? body : Uint8Array.from(body);
  return new Response(payload, {
    status: 200,
    headers: {
      'content-type': 'application/gzip',
      'content-length': String(Buffer.byteLength(body)),
      ...headers,
    },
  });
}

function serve(
  handler: (url: string, init: RequestInit | undefined) => Response | Promise<Response>,
): FetchCall[] {
  restoreFetch?.();
  const calls: FetchCall[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  restoreFetch = () => {
    globalThis.fetch = original;
  };
  return calls;
}

function packages(): TypstPackages {
  return new TypstPackages(join(root, 'cache'));
}

test('acquires the exact registry archive once, reuses it, and stages bounded copies', async () => {
  const bytes = packageArchive();
  let downloads = 0;
  const calls = serve((url) => {
    downloads++;
    expect(url).toBe('https://packages.typst.org/preview/sample-1.2.3.tar.gz');
    return response(bytes);
  });
  const store = packages();
  let checks = 0;
  await expect(
    store.acquire('sample', '1.2.3', async () => {
      checks++;
    }),
  ).resolves.toEqual({ name: 'sample', version: '1.2.3' });
  // 下载路径在请求前、取得排队锁后和发布缓存前各核一次授权。
  expect(checks).toBe(3);
  expect(calls).toHaveLength(1);

  checks = 0;
  await expect(
    store.acquire('sample', '1.2.3', async () => {
      checks++;
    }),
  ).resolves.toEqual({ name: 'sample', version: '1.2.3' });
  // 完整缓存命中在请求前和读取缓存后各核一次授权。
  expect(checks).toBe(2);
  expect(downloads).toBe(1);

  const absent = join(root, 'staged-absent');
  expect(await store.stage('sample', '1.2.3', absent)).toBe(true);
  expect(await readFile(join(absent, 'lib.typ'), 'utf8')).toContain('42');
  const empty = join(root, 'staged-empty');
  await mkdir(empty);
  expect(await store.stage('sample', '1.2.3', empty)).toBe(true);
  expect(await readFile(join(empty, 'typst.toml'), 'utf8')).toContain('sample');
  expect(await store.stage('missing', '1.0.0', join(root, 'missing'))).toBe(false);
  expect(downloads).toBe(1);

  const occupied = join(root, 'occupied');
  await mkdir(occupied);
  await writeFile(join(occupied, 'keep.txt'), 'keep');
  await expect(store.stage('sample', '1.2.3', occupied)).rejects.toMatchObject({
    code: 'permissionDenied',
  });
  expect(await readFile(join(occupied, 'keep.txt'), 'utf8')).toBe('keep');
});

test('checks a complete cache and a queued download handoff again', async () => {
  let downloads = 0;
  serve((url) => {
    downloads++;
    const requested = /\/preview\/([a-z][a-z0-9-]*)-(\d+\.\d+\.\d+)\.tar\.gz$/.exec(url);
    return response(packageArchive(requested?.[1] ?? 'sample', requested?.[2] ?? '1.2.3'));
  });
  const store = packages();
  await store.acquire('sample', '1.2.3', async () => {});

  let checks = 0;
  const cacheDenied = new OperationError('permissionDenied', 'cache authorization revoked');
  await expect(
    store.acquire('sample', '1.2.3', async () => {
      checks++;
      if (checks === 2) throw cacheDenied;
    }),
  ).rejects.toBe(cacheDenied);
  expect(checks).toBe(2);
  expect(downloads).toBe(1);

  let reachPublish!: () => void;
  let resumePublish!: () => void;
  const atPublish = new Promise<void>((resolve) => {
    reachPublish = resolve;
  });
  const resume = new Promise<void>((resolve) => {
    resumePublish = resolve;
  });
  let firstChecks = 0;
  const first = store.acquire('queued', '2.0.0', async () => {
    firstChecks++;
    if (firstChecks === 3) {
      reachPublish();
      await resume;
    }
  });
  await atPublish;

  let queuedStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    queuedStarted = resolve;
  });
  let secondChecks = 0;
  const handoffDenied = new OperationError('permissionDenied', 'handoff revoked');
  const second = store.acquire('queued', '2.0.0', async () => {
    secondChecks++;
    if (secondChecks === 1) queuedStarted();
    if (secondChecks === 2) throw handoffDenied;
  });
  await started;
  await new Promise((resolve) => setTimeout(resolve, 20));
  resumePublish();

  await expect(first).resolves.toEqual({ name: 'queued', version: '2.0.0' });
  await expect(second).rejects.toBe(handoffDenied);
  expect(firstChecks).toBe(3);
  expect(secondChecks).toBe(2);
  expect(downloads).toBe(2);
});

test('honors cancellation while the registry request is pending', async () => {
  let requested!: () => void;
  const started = new Promise<void>((resolve) => {
    requested = resolve;
  });
  serve(
    (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        requested();
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
          once: true,
        });
      }),
  );
  const controller = new AbortController();
  const reason = new OperationError('shuttingDown', 'cancel Typst package download');
  const pending = packages().acquire('sample', '1.2.3', async () => {}, controller.signal);
  await started;
  controller.abort(reason);
  await expect(pending).rejects.toBe(reason);
});

test('keeps an aborted waiter queued until its predecessor releases the lock', async () => {
  let releaseDownload!: () => void;
  const downloadGate = new Promise<void>((resolve) => {
    releaseDownload = resolve;
  });
  let firstDownload!: () => void;
  const downloading = new Promise<void>((resolve) => {
    firstDownload = resolve;
  });
  let downloads = 0;
  serve(async () => {
    downloads++;
    firstDownload();
    await downloadGate;
    return response(packageArchive());
  });
  const store = packages();
  const first = store.acquire('sample', '1.2.3', async () => {});
  await downloading;

  const controller = new AbortController();
  const reason = new OperationError('shuttingDown', 'abort waiting acquire');
  const aborted = store.acquire('sample', '1.2.3', async () => {}, controller.signal);
  controller.abort(reason);
  await expect(aborted).rejects.toBe(reason);

  let thirdStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    thirdStarted = resolve;
  });
  const third = store.acquire('sample', '1.2.3', async () => {
    thirdStarted();
  });
  await started;
  await new Promise((resolve) => setTimeout(resolve, 200));
  const concurrentDownload = downloads > 1;

  releaseDownload();
  await expect(first).resolves.toEqual({ name: 'sample', version: '1.2.3' });
  await expect(third).resolves.toEqual({ name: 'sample', version: '1.2.3' });
  expect(concurrentDownload).toBe(false);
  expect(downloads).toBe(1);
});

const rejectedArchives: Array<{
  name: string;
  code: 'invalidRequest' | 'permissionDenied' | 'tooLarge';
  entries: () => TarEntry[];
}> = [
  {
    name: 'a corrupt tar checksum',
    code: 'invalidRequest',
    entries: () => [{ ...packageEntries()[0], checksum: 0 }, packageEntries()[1]],
  },
  {
    name: 'a link entry',
    code: 'permissionDenied',
    entries: () => packageEntries('sample', '1.2.3', [{ name: 'link', type: '2' }]),
  },
  {
    name: 'an absolute path',
    code: 'permissionDenied',
    entries: () => packageEntries('sample', '1.2.3', [{ name: '/outside.typ', content: 'x' }]),
  },
  {
    name: 'a parent traversal',
    code: 'permissionDenied',
    entries: () => packageEntries('sample', '1.2.3', [{ name: '../outside.typ', content: 'x' }]),
  },
  {
    name: 'a backslash path',
    code: 'permissionDenied',
    entries: () => packageEntries('sample', '1.2.3', [{ name: 'lib\\outside.typ', content: 'x' }]),
  },
  {
    name: 'a case collision',
    code: 'invalidRequest',
    entries: () =>
      packageEntries('sample', '1.2.3', [
        { name: 'Lib.typ', content: 'a' },
        { name: 'lib.typ', content: 'b' },
      ]),
  },
  {
    name: 'a file and directory collision',
    code: 'invalidRequest',
    entries: () =>
      packageEntries('sample', '1.2.3', [
        { name: 'assets', content: 'file' },
        { name: 'assets/plot.typ', content: 'child' },
      ]),
  },
  {
    name: 'a missing manifest',
    code: 'invalidRequest',
    entries: () => [{ name: 'lib.typ', content: '#let value = 1\n' }],
  },
  {
    name: 'a manifest with another name',
    code: 'invalidRequest',
    entries: () => [
      { name: 'typst.toml', content: manifest('other', '1.2.3') },
      { name: 'lib.typ', content: '#let value = 1\n' },
    ],
  },
  {
    name: 'a manifest with another version',
    code: 'invalidRequest',
    entries: () => [
      { name: 'typst.toml', content: manifest('sample', '1.2.4') },
      { name: 'lib.typ', content: '#let value = 1\n' },
    ],
  },
  {
    name: 'a manifest entrypoint missing from the archive',
    code: 'invalidRequest',
    entries: () => [
      { name: 'typst.toml', content: manifest() },
      { name: 'other.typ', content: '#let value = 1\n' },
    ],
  },
  {
    name: 'a manifest with an unsafe entrypoint',
    code: 'invalidRequest',
    entries: () => [
      {
        name: 'typst.toml',
        content: '[package]\nname = "sample"\nversion = "1.2.3"\nentrypoint = "../lib.typ"\n',
      },
      { name: 'lib.typ', content: '#let value = 1\n' },
    ],
  },
];

for (const scenario of rejectedArchives) {
  test(`rejects ${scenario.name}`, async () => {
    serve(() => response(gzipSync(tar(scenario.entries()))));
    await expect(packages().acquire('sample', '1.2.3', async () => {})).rejects.toMatchObject({
      code: scenario.code,
    });
  });
}

test('rejects non-success responses, redirects, and a non-gzip media type', async () => {
  const store = packages();
  serve(() => new Response('', { status: 302, headers: { location: '/elsewhere' } }));
  await expect(store.acquire('sample', '1.2.3', async () => {})).rejects.toMatchObject({
    code: 'unavailable',
  });
  serve(() => response(packageArchive(), { 'content-type': 'application/octet-stream' }));
  await expect(store.acquire('sample', '1.2.3', async () => {})).rejects.toMatchObject({
    code: 'unavailable',
  });
  serve(() => response('not gzip'));
  await expect(store.acquire('sample', '1.2.3', async () => {})).rejects.toMatchObject({
    code: 'invalidRequest',
  });
});

const limitCases: Array<{
  name: string;
  body: () => Response;
  code: 'invalidRequest' | 'tooLarge';
}> = [
  {
    name: 'a compressed Content-Length over 8 MiB',
    body: () =>
      response(new Uint8Array(), {
        'content-length': String(8 * 1024 * 1024 + 1),
      }),
    code: 'tooLarge',
  },
  {
    name: 'a compressed body over 8 MiB without Content-Length',
    body: () =>
      new Response(new Uint8Array(8 * 1024 * 1024 + 1), {
        status: 200,
        headers: { 'content-type': 'application/gzip' },
      }),
    code: 'tooLarge',
  },
  {
    name: 'a gzip stream over 32 MiB after expansion',
    body: () => response(gzipSync(Buffer.alloc(32 * 1024 * 1024 + 1))),
    code: 'tooLarge',
  },
  {
    name: 'a member over 8 MiB',
    body: () =>
      response(
        gzipSync(
          tar(
            packageEntries('sample', '1.2.3', [
              { name: 'large.bin', declaredSize: 8 * 1024 * 1024 + 1 },
            ]),
          ),
        ),
      ),
    code: 'tooLarge',
  },
  {
    name: 'more than 2048 archive members',
    body: () =>
      response(
        gzipSync(
          tar(
            Array.from({ length: 2049 }, (_, index) => ({
              name: `file-${index}.typ`,
            })),
          ),
        ),
      ),
    code: 'tooLarge',
  },
];

for (const scenario of limitCases) {
  test(`rejects ${scenario.name}`, async () => {
    serve(() => scenario.body());
    await expect(packages().acquire('sample', '1.2.3', async () => {})).rejects.toMatchObject({
      code: scenario.code,
    });
  });
}

test('rejects a symlinked cache name parent without reading or downloading', async () => {
  test.skip(process.platform === 'win32', 'POSIX symlink fixture');
  const cache = join(root, 'cache');
  const outside = join(root, 'outside');
  await mkdir(cache);
  await mkdir(outside);
  await symlink(outside, join(cache, 'sample'), 'dir');
  let downloads = 0;
  serve(() => {
    downloads++;
    return response(packageArchive());
  });
  const store = packages();
  await expect(store.acquire('sample', '1.2.3', async () => {})).rejects.toMatchObject({
    code: 'contentChanged',
  });
  await expect(store.stage('sample', '1.2.3', join(root, 'target'))).rejects.toMatchObject({
    code: 'contentChanged',
  });
  expect(downloads).toBe(0);
});

test('enforces the cache entry limit before opening cached files', async () => {
  const version = join(root, 'cache', 'sample', '1.2.3');
  await mkdir(version, { recursive: true });
  await writeFile(join(version, 'typst.toml'), manifest());
  for (let index = 0; index < 2048; index++) await writeFile(join(version, `entry-${index}`), '');
  const calls = serve(() => response(packageArchive()));
  await expect(packages().acquire('sample', '1.2.3', async () => {})).rejects.toMatchObject({
    code: 'contentChanged',
  });
  expect(calls).toHaveLength(0);
});

test('rejects a tampered published cache before acquire or stage succeeds', async () => {
  let downloads = 0;
  serve(() => {
    downloads++;
    return response(packageArchive());
  });
  const store = packages();
  await store.acquire('sample', '1.2.3', async () => {});
  await writeFile(
    join(root, 'cache', 'sample', '1.2.3', 'typst.toml'),
    manifest('sample', '9.9.9'),
  );
  await expect(store.acquire('sample', '1.2.3', async () => {})).rejects.toMatchObject({
    code: 'contentChanged',
  });
  await expect(store.stage('sample', '1.2.3', join(root, 'target'))).rejects.toMatchObject({
    code: 'contentChanged',
  });
  expect(downloads).toBe(1);
});

test('rejects a cache whose manifest entrypoint was removed', async () => {
  let downloads = 0;
  serve(() => {
    downloads++;
    return response(packageArchive());
  });
  const store = packages();
  await store.acquire('sample', '1.2.3', async () => {});
  await rm(join(root, 'cache', 'sample', '1.2.3', 'lib.typ'));
  await expect(store.acquire('sample', '1.2.3', async () => {})).rejects.toMatchObject({
    code: 'contentChanged',
  });
  await expect(store.stage('sample', '1.2.3', join(root, 'target'))).rejects.toMatchObject({
    code: 'contentChanged',
  });
  expect(downloads).toBe(1);
});

test('acquires and stages the real official showybox package', async () => {
  test.skip(
    process.env.SCHOOLOOM_TYPST_NETWORK_TEST !== '1',
    'Explicit official-registry network opt-in required',
  );
  test.setTimeout(120_000);
  const store = packages();
  await expect(store.acquire('showybox', '2.0.4', async () => {})).resolves.toEqual({
    name: 'showybox',
    version: '2.0.4',
  });
  const target = join(root, 'showybox');
  expect(await store.stage('showybox', '2.0.4', target)).toBe(true);
  expect(await readFile(join(target, 'typst.toml'), 'utf8')).toContain('name = "showybox"');
  expect((await readdir(target)).length).toBeGreaterThan(1);
  expect(await readFile(join(target, 'showy.typ'), 'utf8')).not.toBe('');
});
