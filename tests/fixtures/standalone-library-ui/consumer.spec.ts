import { type ChildProcess, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron as electron, expect, test as fixture, type Page } from '@playwright/test';
import type { LibrarySource } from '../../../packages/protocol/dist/library.js';

type Host = 'browser' | 'electron';
const test = fixture.extend<{ host: Host }>({ host: ['browser', { option: true }] });
const consumer = process.env.SCHOOLOOM_LIBRARY_UI_CONSUMER;
const electronExecutable = process.env.SCHOOLOOM_ELECTRON_EXECUTABLE;
const basePort = Number(process.env.SCHOOLOOM_LIBRARY_UI_PORT ?? 6420);
const baseControlPort = Number(process.env.SCHOOLOOM_LIBRARY_UI_CONTROL_PORT ?? 6421);
const controlSecret = randomBytes(32).toString('hex');
let service: ChildProcess | undefined;
let runDirectory = '';
const originOf = () => `http://127.0.0.1:${basePort}`;
const controlOriginOf = () => `http://127.0.0.1:${baseControlPort}`;

async function trusted<T = Record<string, unknown>>(action: string, input: unknown = {}) {
  const response = await fetch(`${controlOriginOf()}/control`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${controlSecret}`,
    },
    body: JSON.stringify({ action, input }),
  });
  const value = (await response.json()) as T & { error?: { code: string; message: string } };
  if (value.error) throw new Error(`${value.error.code}: ${value.error.message}`);
  return value;
}

async function fixtureRecordCall(
  method: 'library.get' | 'library.update',
  input: unknown,
): Promise<LibrarySource> {
  const response = await fetch(`${originOf()}/operation`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify([method, input]),
  });
  const value = await response.json();
  if (value.error) throw new Error(value.error.message);
  return value.result;
}

async function launchService(directory: string) {
  if (!consumer) throw new Error('Set SCHOOLOOM_LIBRARY_UI_CONSUMER to the installed fixture.');
  if (!service) {
    service = spawn(process.execPath, [join(consumer, 'server.mjs'), directory, String(basePort)], {
      cwd: consumer,
      env: {
        ...process.env,
        SCHOOLOOM_LIBRARY_FIXTURE_CONTROL: controlSecret,
        SCHOOLOOM_LIBRARY_FIXTURE_CONTROL_PORT: String(baseControlPort),
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = once(service, 'exit').then(([code]) => {
      throw new Error(`Fixture service exited with ${code}.`);
    });
    await Promise.race([once(service.stdout as NodeJS.ReadableStream, 'data'), exited]);
    for (let attempts = 0; attempts < 100; attempts++) {
      try {
        const response = await fetch(`${controlOriginOf()}/control`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${controlSecret}`,
          },
          body: '{"action":"status","input":{}}',
        });
        if (response.ok) return;
      } catch {}
      await delay(50);
    }
    throw new Error('The fixture service did not become ready.');
  }
}

async function stopService() {
  if (!service) return;
  const handle = service;
  service = undefined;
  if (handle.exitCode !== null) return;
  const exited = once(handle, 'exit');
  handle.kill('SIGTERM');
  await exited;
}

test.beforeEach(async ({ host }, info) => {
  runDirectory = resolve(info.outputPath(`run-${host}`));
  await mkdir(join(runDirectory, 'sample-files'), { recursive: true });
  await launchService(runDirectory);
});

test.afterEach(async () => {
  await stopService();
});

test.afterEach(async ({ host }, info) => {
  if (host === 'browser') return;
  await info.attach('host.json', {
    body: JSON.stringify({
      electron: electronExecutable,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    }),
    contentType: 'application/json',
  });
});

async function openPage(host: Host, info: { outputPath(path: string): string }) {
  if (host === 'browser') {
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1260, height: 900 } });
    await page.goto(originOf());
    let downloads = 0;
    page.on('download', () => {
      downloads++;
    });
    return {
      page,
      close: () => browser.close(),
      downloadCount: async () => downloads,
      async download(action: () => Promise<void>, target: string) {
        const pending = page.waitForEvent('download');
        await action();
        await (await pending).saveAs(target);
      },
    };
  }
  if (!electronExecutable) throw new Error('Set SCHOOLOOM_ELECTRON_EXECUTABLE.');
  if (!consumer) throw new Error('Set SCHOOLOOM_LIBRARY_UI_CONSUMER.');
  const installed = consumer;
  const profile = info.outputPath('electron-profile');
  const application = await electron.launch({
    executablePath: electronExecutable,
    args: [
      '--no-sandbox',
      `--user-data-dir=${profile}`,
      join(installed, 'electron.cjs'),
      `--scholoom-library-url=${originOf()}`,
    ],
    cwd: installed,
    env: { ...process.env, HOME: info.outputPath('electron-home') },
  });
  const window = await application.firstWindow();
  return {
    page: window,
    close: () => application.close(),
    async download(action: () => Promise<void>, target: string) {
      await application.evaluate(({ session }, destination) => {
        Reflect.set(globalThis, '__scholoomLibraryDownload', 'waiting');
        session.defaultSession.once('will-download', (_event, item) => {
          item.setSavePath(destination);
          Reflect.set(globalThis, '__scholoomLibraryDownload', 'started');
          item.once('done', (_done, state) =>
            Reflect.set(globalThis, '__scholoomLibraryDownload', state),
          );
        });
      }, target);
      await action();
      await expect
        .poll(() =>
          application.evaluate(() => Reflect.get(globalThis, '__scholoomLibraryDownload')),
        )
        .toBe('completed');
    },
    async downloadCount() {
      await application.evaluate(({ session }) => {
        const key = '__scholoomLibraryWillDownload';
        if (Reflect.has(globalThis, key)) return;
        Reflect.set(globalThis, key, 0);
        session.defaultSession.on('will-download', () => {
          Reflect.set(globalThis, key, Number(Reflect.get(globalThis, key)) + 1);
        });
      });
      return application.evaluate(() =>
        Number(Reflect.get(globalThis, '__scholoomLibraryWillDownload')),
      );
    },
  };
}

async function view(page: import('@playwright/test').Page, name: 'A' | 'B') {
  const instance = page.getByRole('region', { name: `视图 ${name}` });
  await expect(instance.getByRole('region', { name: '文献库' })).toBeVisible({ timeout: 30_000 });
  return instance;
}

function bytes(length: number, seed = 0x51f15e) {
  const value = Buffer.alloc(length);
  let state = seed;
  for (let index = 0; index < value.length; index++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    value[index] = state >>> 24;
  }
  return value;
}

async function sample(name: string, content: Buffer) {
  const path = join(runDirectory, 'sample-files', name);
  await writeFile(path, content);
  return path;
}

async function createRecord(
  page: import('@playwright/test').Page,
  title: string,
  name: 'A' | 'B' = 'A',
) {
  const instance = await view(page, name);
  await instance.getByRole('button', { name: '新建题录' }).click();
  const form = instance.locator('details', { hasText: '手动建项' });
  await form.getByLabel('题名', { exact: true }).fill(title);
  await form.getByRole('button', { name: '创建题录' }).click();
  const row = instance.getByRole('option', { name: `查看题录 ${title}` });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.click();
  const detail = instance.getByRole('region', { name: '题录详情' });
  await expect(detail).toBeVisible();
  await detail.scrollIntoViewIfNeeded();
  return instance;
}

async function attach(instance: import('@playwright/test').Locator, path: string, name: string) {
  const detail = instance.getByRole('region', { name: '题录详情' });
  await detail.getByText('添加本地附件', { exact: true }).click();
  await detail.getByLabel('本机文件路径').fill(path);
  await detail.getByRole('button', { name: '添加附件' }).click();
  await expect(detail.getByRole('button', { name: `下载 ${name}` })).toBeVisible({
    timeout: 30_000,
  });
  return detail;
}

async function batchIdentity(batchId: string) {
  const value = await fetch(`${originOf()}/operation`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(['library.batch', { batchId, limit: 25 }]),
  }).then((response) => response.json());
  if (value.error) throw new Error(`${value.error.code}: ${value.error.message}`);
  return value.result as {
    batch: { id: string; kind: string; state: string; version: string };
    entries: { sourceId?: string; attachmentId?: string }[];
  };
}

test('records, corrects and downloads a managed attachment through the host', async ({
  host,
}, info) => {
  const session = await openPage(host, info);
  try {
    const title = `独立题录 ${randomBytes(4).toString('hex')}`;
    const updated = `${title} 已更正`;
    const name = `fixture-${randomBytes(4).toString('hex')}.bin`;
    const content = bytes(400_000);
    const path = await sample(name, content);
    const instance = await createRecord(session.page, title);
    const detail = instance.getByRole('region', { name: '题录详情' });
    await detail.scrollIntoViewIfNeeded();
    await detail.getByLabel('题录题名', { exact: true }).fill(updated);
    await detail.getByRole('button', { name: '保存题录更正' }).click();
    await expect(instance.getByRole('option', { name: `查看题录 ${updated}` })).toBeVisible({
      timeout: 30_000,
    });
    await detail.getByText('添加本地附件', { exact: true }).click();
    await detail.getByLabel('本机文件路径').fill(path);
    await detail.getByRole('button', { name: '添加附件' }).click();
    const downloadButton = detail.getByRole('button', { name: `下载 ${name}` });
    await expect(downloadButton).toBeVisible({ timeout: 30_000 });
    const destination = info.outputPath(`download-${name}`);
    await session.download(() => downloadButton.click(), destination);
    const actual = await readFile(destination);
    expect(actual.equals(content)).toBe(true);
    expect(createHash('sha256').update(actual).digest('hex')).toBe(
      createHash('sha256').update(content).digest('hex'),
    );
    await expect(session.page.getByRole('region', { name: '文献库' })).toHaveAttribute(
      'data-theme',
      'light',
    );
    await session.page.getByRole('button', { name: '切换主题' }).click();
    await expect(session.page.getByRole('region', { name: '文献库' })).toHaveAttribute(
      'data-theme',
      'dark',
    );
    const evidence = await trusted<{
      libraryId: string;
      requests: { method: string; input: Record<string, unknown> }[];
    }>('dump');
    expect(evidence.libraryId).toBeTruthy();
    const listCalls = evidence.requests.filter(
      (request): request is { method: string; input: { offset: number; limit: number } } =>
        request.method === 'library.list',
    );
    expect(listCalls.length).toBeGreaterThan(0);
    for (const call of listCalls) {
      expect(call.input.limit).toBeLessThanOrEqual(25);
      expect(call.input.offset).toBeGreaterThanOrEqual(0);
    }
    expect(
      evidence.requests.some(
        (request) => request.method === 'library.attachments' && request.input.sourceId !== null,
      ),
    ).toBe(true);
    const allowed = new Set([
      'library.status',
      'library.list',
      'library.get',
      'library.batch',
      'library.attachments',
      'library.readAttachment',
      'library.ingest',
      'library.update',
      'library.importFiles',
    ]);
    expect(evidence.requests.every((request) => allowed.has(request.method))).toBe(true);
    expect(evidence.requests.map((item) => item.method)).toEqual(
      expect.arrayContaining([
        'library.ingest',
        'library.update',
        'library.importFiles',
        'library.readAttachment',
      ]),
    );
    expect(evidence.requests.map((item) => item.method)).not.toContain('library.grant');
    const sourceRequest = evidence.requests.find(
      (request) => request.method === 'library.attachments',
    );
    expect(sourceRequest?.input.sourceId).toEqual(expect.any(String));
    const catalog = await trusted<{
      libraryId: string;
      sources: { title: string; revision: number; version: string; attachments: unknown[] }[];
    }>('catalog');
    expect(catalog.libraryId).toBe(evidence.libraryId);
    expect(catalog.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: updated,
          revision: expect.any(Number),
          version: 'published',
          attachments: [expect.objectContaining({ name })],
        }),
      ]),
    );
    await session.page.reload();
    const reopened = await view(session.page, 'A');
    await reopened.getByRole('searchbox', { name: '查找题录' }).fill(updated);
    await expect(reopened.getByRole('option', { name: `查看题录 ${updated}` })).toBeVisible({
      timeout: 30_000,
    });
  } finally {
    await session.close();
  }
});

test('unmounting a view releases its channel subscription', async ({ host }, info) => {
  const session = await openPage(host, info);
  try {
    await expect(session.page.getByLabel('活跃订阅')).toHaveText('1');
    await session.page.getByRole('button', { name: '挂载视图 B' }).click();
    await expect(session.page.getByLabel('活跃订阅')).toHaveText('2');
    await session.page.getByRole('button', { name: '卸载视图 A' }).click();
    await expect(session.page.getByLabel('活跃订阅')).toHaveText('1');
    await session.page.getByRole('button', { name: '卸载视图 B' }).click();
    await expect(session.page.getByLabel('活跃订阅')).toHaveText('0');
  } finally {
    await session.close();
  }
});

test('read-only scope rejects writes and grant without authority from renderer', async () => {
  const scope = await trusted<{
    checks: { method: string; allowed: boolean; code?: string }[];
    grantAllowed: boolean;
  }>('scope');
  expect(scope.grantAllowed).toBe(false);
  for (const check of scope.checks) {
    expect(check.allowed).toBe(false);
    expect(check.code).toBe('permissionDenied');
  }
  const direct = await fetch(`${originOf()}/operation`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify([
      'library.grant',
      { read: true, write: true, send: false, autoBackup: false },
    ]),
  }).then((response) => response.json());
  expect(direct.error.code).toBe('permissionDenied');
});

test('rejects symlink and outward linked sample paths', async () => {
  await expect(trusted('symlink')).resolves.toMatchObject({
    accepted: false,
    code: 'permissionDenied',
  });
  await expect(trusted('linked')).resolves.toMatchObject({
    accepted: false,
    code: 'permissionDenied',
  });
});

test('two mounts conflict on the same revision and keep their own drafts', async ({
  host,
}, info) => {
  const session = await openPage(host, info);
  try {
    const title = `并发题录 ${randomBytes(4).toString('hex')}`;
    const viewA = await createRecord(session.page, title);
    await session.page.getByRole('button', { name: '挂载视图 B' }).click();
    const viewB = await view(session.page, 'B');
    await viewB.getByRole('option', { name: `查看题录 ${title}` }).click();
    const detailA = viewA.getByRole('region', { name: '题录详情' });
    const detailB = viewB.getByRole('region', { name: '题录详情' });
    await expect(detailB).toBeVisible();
    await detailA.scrollIntoViewIfNeeded();
    await detailB.scrollIntoViewIfNeeded();
    await detailA.getByLabel('题录题名', { exact: true }).fill(`${title} A`);
    await detailB.getByLabel('题录题名', { exact: true }).fill(`${title} B`);
    await detailA.getByRole('button', { name: '保存题录更正' }).click();
    await expect(viewA.getByRole('option', { name: `查看题录 ${title} A` })).toBeVisible({
      timeout: 30_000,
    });
    await detailB.getByRole('button', { name: '保存题录更正' }).click();
    await expect(detailB.getByRole('alert')).toContainText('题录已变化', { timeout: 30_000 });
    await expect(detailB.getByLabel('题录题名', { exact: true })).toHaveValue(`${title} B`);
  } finally {
    await session.close();
  }
});

test('revocation between chunks keeps the view alert and delivers no download', async ({
  host,
}, info) => {
  const session = await openPage(host, info);
  try {
    const title = `撤权题录 ${randomBytes(4).toString('hex')}`;
    const name = `revoked-${randomBytes(4).toString('hex')}.bin`;
    const path = await sample(name, bytes(400_000, 0x1234));
    const instance = await createRecord(session.page, title);
    const detail = instance.getByRole('region', { name: '题录详情' });
    await detail.getByText('添加本地附件', { exact: true }).click();
    await detail.getByLabel('本机文件路径').fill(path);
    await detail.getByRole('button', { name: '添加附件' }).click();
    await expect(detail.getByRole('button', { name: `下载 ${name}` })).toBeVisible({
      timeout: 30_000,
    });
    await trusted('gate', { method: 'library.readAttachment', after: 1 });
    const before = await session.downloadCount();
    await detail.getByRole('button', { name: `下载 ${name}` }).click();
    // The detail is expected to unmount after read grant loss; the alert is at the view root.
    await expect(instance.getByRole('alert').filter({ hasText: '读取授权不可用' })).toContainText(
      '附件下载已停止',
      { timeout: 30_000 },
    );
    expect(await session.downloadCount()).toBe(before);
    await trusted('grant', { read: true, write: true, send: false, autoBackup: false });
  } finally {
    await session.close();
  }
});

test('searches and reopens the same record, batches and attachment bytes after restart', async ({
  host,
}, info) => {
  const session = await openPage(host, info);
  try {
    const title = `重开题录 ${randomBytes(4).toString('hex')}`;
    const name = `reopen-${randomBytes(4).toString('hex')}.bin`;
    const content = bytes(400_000, 0x9123);
    const path = await sample(name, content);
    const instance = await createRecord(session.page, title);
    const correctedTitle = `${title} 已更正`;
    const titleField = instance.getByLabel('题录题名', { exact: true });
    await titleField.fill(correctedTitle);
    await instance.getByRole('button', { name: '保存题录更正' }).click();
    await expect(
      instance.getByRole('option', { name: `查看题录 ${correctedTitle}` }),
    ).toBeVisible();
    await attach(instance, path, name);
    const before = await trusted<{
      libraryId: string;
      sources: {
        id: string;
        title: string;
        revision: number;
        version: string;
        attachments: {
          id: string;
          name: string;
          libraryId: string;
          materialVersionId: string;
        }[];
      }[];
    }>('catalog');
    const source = before.sources.find((entry) => entry.title === correctedTitle);
    expect(source).toBeTruthy();
    expect(source?.attachments).toHaveLength(1);
    expect(source?.attachments[0]?.libraryId).toBe(before.libraryId);
    const materialVersionId = source?.attachments[0]?.materialVersionId;
    expect(materialVersionId).toBeTruthy();
    const sourceId = source?.id;
    const attachmentId = source?.attachments[0]?.id;
    expect(sourceId && attachmentId).toBeTruthy();
    const batches = await trusted<{
      batches: {
        request: string;
        batchId: string;
        batch: { id: string; kind: string; state: string; version: string };
        entries: { sourceId?: string; attachmentId?: string }[];
      }[];
    }>('batches');
    const ingestBatch = batches.batches.find((batch) => batch.batch.kind === 'metadata');
    const importBatch = batches.batches.find((batch) => batch.batch.kind === 'files');
    if (!ingestBatch || !importBatch) throw new Error('Missing the original ingest or file batch.');
    expect(ingestBatch?.batch.state).toBe('completed');
    expect(importBatch?.batch.state).toBe('completed');
    expect(ingestBatch?.entries[0]?.sourceId).toBe(sourceId);
    expect(importBatch?.entries[0]?.attachmentId).toBe(attachmentId);
    const ingestBefore = await batchIdentity(ingestBatch.batchId);
    const importBefore = await batchIdentity(importBatch.batchId);
    await session.close();
    await stopService();
    await launchService(runDirectory);
    const after = await trusted<{
      libraryId: string;
      status: { id: string };
      sources: {
        id: string;
        title: string;
        revision: number;
        version: string;
        attachments: {
          id: string;
          name: string;
          byteLength: number;
          materialVersionId: string;
          libraryId: string;
        }[];
      }[];
    }>('catalog');
    expect(after.libraryId).toBe(before.libraryId);
    const reopened = after.sources.find((entry) => entry.id === sourceId);
    expect(reopened).toMatchObject({
      title: correctedTitle,
      revision: source?.revision,
      version: source?.version,
    });
    expect(reopened?.attachments).toHaveLength(1);
    expect(reopened?.attachments[0]).toMatchObject({
      id: attachmentId,
      name,
      byteLength: content.length,
      libraryId: before.libraryId,
      materialVersionId,
    });
    expect(await batchIdentity(ingestBefore.batch.id)).toEqual(ingestBefore);
    expect(await batchIdentity(importBefore.batch.id)).toEqual(importBefore);
    const catalogRecord = await trusted<{
      sources: { id: string; title: string; attachments: { id: string }[] }[];
    }>('catalog');
    expect(catalogRecord.sources.find((entry) => entry.id === sourceId)?.attachments[0]?.id).toBe(
      attachmentId,
    );
    const reopenedSession = await openPage(host, info);
    try {
      const reopenedView = await view(reopenedSession.page, 'A');
      await reopenedView.getByRole('searchbox', { name: '查找题录' }).fill(correctedTitle);
      const row = reopenedView.getByRole('option', { name: `查看题录 ${correctedTitle}` });
      await expect(row).toBeVisible({ timeout: 30_000 });
      await row.click();
      const detail = reopenedView.getByRole('region', { name: '题录详情' });
      await expect(detail.getByLabel('题录题名', { exact: true })).toHaveValue(correctedTitle);
      await expect(detail.getByRole('button', { name: `下载 ${name}` })).toBeVisible({
        timeout: 30_000,
      });
      const destination = info.outputPath('reopen-download.bin');
      await reopenedSession.download(
        () => detail.getByRole('button', { name: `下载 ${name}` }).click(),
        destination,
      );
      expect((await readFile(destination)).equals(content)).toBe(true);
    } finally {
      await reopenedSession.close();
    }
  } finally {
    await session.close().catch(() => {});
  }
});

const citationButton = (page: Page) =>
  page.getByRole('button', { name: '从文献库插入引文', exact: true });
const manuscript = (page: Page, file: string) =>
  page.getByRole('textbox', { name: `文件内容 ${file}`, exact: true });

async function requestCitation(page: Page, title = 'Integration Evidence') {
  await citationButton(page).click();
  const picker = page.getByRole('dialog', { name: /文献库/u });
  const search = picker.getByRole('searchbox', { name: '查找题录' });
  await expect(search).toBeFocused();
  await search.fill(title);
  const record = picker.getByRole('option', { name: title, exact: true });
  await expect(record).toBeVisible();
  return { picker, record };
}

test('writes one undoable formal citation per format using the installed packages @integration', async ({
  host,
}, info) => {
  const session = await openPage(host, info);
  const { page } = session;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const project = join(runDirectory, 'project');
  const bibliography = await readFile(join(project, 'refs.bib'));
  const formats = [
    ['main.md', '[@Smith2024]'],
    ['main.qmd', '[@Smith2024]'],
    ['native.tex', '\\cite{Smith2024}'],
    ['native.typ', '@Smith2024'],
  ] as const;
  try {
    await expect(page.getByLabel('宿主传输')).toHaveText(host === 'browser' ? 'http' : 'electron');
    const sample = await trusted<{ citationKey: string; cslId: string }>('samples');
    expect(sample.citationKey).toBe('Smith2024');
    expect(sample.cslId).not.toBe(sample.citationKey);
    for (const [file, citation] of formats) {
      const onDisk = join(project, file);
      const before = await readFile(onDisk, 'utf8');
      await page.getByRole('button', { name: file, exact: true }).click();
      const body = manuscript(page, file);
      await expect(body).toContainText('Manuscript draft');
      const line =
        before.split('\n').findLastIndex((text) => text.includes('Manuscript draft')) + 1;
      await page.getByRole('textbox', { name: '跳转到行号', exact: true }).fill(String(line));
      await page.getByRole('button', { name: '跳转到指定行', exact: true }).click();
      await body.press('End');
      await page.keyboard.insertText(' Keep this draft ');
      for (let attempt = 0; attempt < 2; attempt++) {
        const { picker, record } = await requestCitation(page);
        await record.click();
        await picker.getByRole('button', { name: /插入|确认/u }).press('Enter');
        await expect(picker).toBeHidden();
        await expect(body).toContainText(citation);
        expect(await readFile(onDisk, 'utf8')).toBe(before);
        if (attempt === 0) {
          await body.press('ControlOrMeta+z');
          await expect(body).not.toContainText(citation);
          await expect(body).toContainText('Keep this draft');
          await body.press('End');
        }
      }
      await body.press('ControlOrMeta+s');
      await expect.poll(() => readFile(onDisk, 'utf8')).toContain(citation);
      const expectedLines = before.split('\n');
      expectedLines[line - 1] += ` Keep this draft ${citation}`;
      const expected = expectedLines.join('\n');
      expect((await readFile(onDisk, 'utf8')).trimEnd()).toBe(expected.trimEnd());
    }
    expect(await readFile(join(project, 'refs.bib'))).toEqual(bibliography);

    await page.getByRole('button', { name: 'main.qmd', exact: true }).click();
    await page.getByRole('button', { name: '可视编辑', exact: true }).click();
    const prose = page.locator('.ProseMirror[contenteditable="true"]').first();
    await expect(prose).toContainText('Manuscript draft', { timeout: 45_000 });
    await prose.press('ControlOrMeta+End');
    await prose.press('Enter');
    await page.keyboard.insertText('Visual draft ');
    for (let attempt = 0; attempt < 2; attempt++) {
      const { picker, record } = await requestCitation(page);
      await record.click();
      await picker.getByRole('button', { name: /插入|确认/u }).press('Enter');
      await expect(picker).toBeHidden();
      await expect(prose.getByText(/Visual draft.*Smith2024/u)).toBeVisible();
      if (attempt === 0) {
        await prose.press('ControlOrMeta+z');
        await expect(prose.getByText('Visual draft', { exact: true })).toBeVisible();
      }
    }
    await page.getByRole('button', { name: '源码', exact: true }).click();
    const source = manuscript(page, 'main.qmd');
    await expect(source).toContainText('Visual draft [@Smith2024]');
    expect(await readFile(join(project, 'main.qmd'), 'utf8')).not.toContain('Visual draft');
    await source.press('ControlOrMeta+s');
    await expect
      .poll(() => readFile(join(project, 'main.qmd'), 'utf8'))
      .toContain('Visual draft [@Smith2024]');
    expect(await readFile(join(project, 'refs.bib'))).toEqual(bibliography);
    expect(errors).toEqual([]);
    await writeFile(
      info.outputPath('trusted-evidence.json'),
      JSON.stringify(await trusted('dump')),
    );
  } finally {
    await session.close();
  }
});

test('opens the selected original and drops protected content after read revocation @integration', async ({
  host,
}, info) => {
  const session = await openPage(host, info);
  const { page } = session;
  try {
    const disk = join(runDirectory, 'project', 'main.qmd');
    const before = await readFile(disk, 'utf8');
    const source = manuscript(page, 'main.qmd');
    await expect(source).toContainText('Manuscript draft');
    await source.press('ControlOrMeta+End');
    await page.keyboard.insertText('\nUnsubmitted note');
    const library = page.getByRole('region', { name: '文献库', exact: true });
    await library.getByRole('searchbox', { name: '查找题录' }).fill('Integration Evidence');
    await library
      .getByRole('option', { name: '查看题录 Integration Evidence', exact: true })
      .click();
    await library.getByRole('button', { name: '打开原件 original.txt' }).click();
    const original = page.getByRole('region', { name: '原件 original.txt' });
    await expect(original).toContainText('Original attachment evidence');
    await expect(source).toContainText('Unsubmitted note');
    await expect(
      trusted('replaceOriginal', { content: 'Replacement attachment evidence' }),
    ).rejects.toThrow(/contentChanged/u);
    await trusted('grant', { read: true, write: true, send: false, autoBackup: false });
    await expect(original.getByRole('alert')).toBeVisible();
    await expect(original).not.toContainText('Replacement attachment evidence');
    await expect(original).not.toContainText('Original attachment evidence');
    await writeFile(
      join(runDirectory, 'sample-files', 'original.txt'),
      'Original attachment evidence',
    );
    await original.getByRole('button', { name: '关闭原件' }).click();
    await trusted('grant', { read: true, write: true, send: false, autoBackup: false });
    await library.getByRole('button', { name: '打开原件 original.txt' }).click();
    await expect(original).toContainText('Original attachment evidence');
    await original.getByRole('button', { name: '关闭原件' }).click();
    await trusted('block', { method: 'resources.read', reply: true });
    await library.getByRole('button', { name: '打开原件 original.txt' }).click();
    await expect
      .poll(async () => {
        const { heldReplies } = await trusted<{ heldReplies: string[] }>('dump');
        return heldReplies.includes('resources.read');
      })
      .toBe(true);
    await trusted('grant', { read: false, write: false, send: false, autoBackup: false });
    await expect(original.getByRole('alert')).toBeVisible();
    await trusted('release', { method: 'resources.read' });
    await expect(original.getByRole('alert')).toBeVisible();
    await expect(original).not.toContainText('Original attachment evidence');
    await original.getByRole('button', { name: '关闭原件' }).click();
    await expect(original).toBeHidden();
    await expect(source).toContainText('Unsubmitted note');
    expect(await readFile(disk, 'utf8')).toBe(before);
  } finally {
    await trusted('release', { method: 'resources.read' }).catch(() => {});
    await session.close();
  }
});

test('expired and dismissed citation results keep the active manuscript unchanged @integration', async ({
  host,
}, info) => {
  const session = await openPage(host, info);
  const { page } = session;
  const method = 'library.record';
  try {
    const source = manuscript(page, 'main.qmd');
    await expect(source).toContainText('Manuscript draft');
    const { picker, record } = await requestCitation(page);
    await record.click();
    await trusted('block', { method });
    await picker.getByRole('button', { name: /插入|确认/u }).press('Enter');
    await expect
      .poll(async () => {
        const { requests } = await trusted<{ requests: { method: string }[] }>('dump');
        return requests.some((request) => request.method === method);
      })
      .toBe(true);
    // The host can replace the active editor even while the dialog owns keyboard focus.
    await page.getByRole('button', { name: 'main.md', exact: true }).dispatchEvent('click');
    await expect(picker).toBeHidden();
    const draft = manuscript(page, 'main.md');
    await draft.press('ControlOrMeta+End');
    await page.keyboard.insertText('\nNew draft input');
    await trusted('release', { method });
    await expect(draft).toContainText('New draft input');
    await expect(draft).not.toContainText('Smith2024');
    await page.getByRole('button', { name: 'main.qmd', exact: true }).click();
    await expect(source).not.toContainText('[@Smith2024]');
    const unavailable = await requestCitation(page, 'Integration Evidence Without Key');
    await unavailable.record.click();
    await unavailable.picker.getByRole('button', { name: /插入|确认/u }).press('Enter');
    await expect(unavailable.picker.getByRole('alert')).toContainText(/正式引用键/u);
    await page.keyboard.press('Escape');
    const unsupported = await requestCitation(page, 'Integration Evidence Spaced Key');
    await unsupported.record.click();
    await unsupported.picker.getByRole('button', { name: /插入|确认/u }).press('Enter');
    await expect(page.getByRole('alert')).toContainText(/安全表示/u);
    await expect(source).not.toContainText(/Key With Space|integration-evidence/u);

    const { samples } = await trusted<{ samples: { sourceId: string }[] }>('samples');
    const sourceId = samples[0]?.sourceId;
    if (!sourceId) throw new Error('Missing fixture record.');
    const changed = await requestCitation(page);
    await changed.record.click();
    await trusted('block', { method });
    await changed.picker.getByRole('button', { name: /插入|确认/u }).press('Enter');
    await expect
      .poll(async () => {
        const { requests } = await trusted<{ requests: { method: string }[] }>('dump');
        return requests.filter((request) => request.method === method).length;
      })
      .toBe(4);
    const existing = await fixtureRecordCall('library.get', { sourceId });
    await fixtureRecordCall('library.update', {
      sourceId,
      revision: existing.revision,
      metadata: { ...existing.metadata, abstract: 'New revision while the chooser is pending.' },
      tags: existing.tags,
      collectionIds: existing.collectionIds,
      relatedIds: existing.relatedIds,
    });
    await trusted('release', { method });
    await expect(changed.picker.getByRole('alert')).toContainText(/题录已变化/u);
    await page.keyboard.press('Escape');
    await expect(source).not.toContainText('[@Smith2024]');

    await page.getByRole('button', { name: 'native.typ', exact: true }).click();
    const typst = manuscript(page, 'native.typ');
    await expect(typst).toContainText('Manuscript draft');
    await typst.fill('Public prose\n/* notes\nNested comment\n*/\n');
    await page.getByRole('textbox', { name: '跳转到行号', exact: true }).fill('3');
    await page.getByRole('button', { name: '跳转到指定行', exact: true }).click();
    await typst.press('End');
    const comment = await requestCitation(page);
    await comment.record.click();
    await comment.picker.getByRole('button', { name: /插入|确认/u }).press('Enter');
    await expect(page.getByRole('alert')).toContainText('正文');
    await expect(typst).toContainText('Nested comment');
    await expect(typst).not.toContainText('@Smith2024');
  } finally {
    await trusted('release', { method }).catch(() => {});
    await session.close();
  }
});
