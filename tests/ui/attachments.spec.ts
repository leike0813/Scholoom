import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import type { KernelClient } from '../../packages/client/dist/index.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { runningKernel } from '../kernel-fixture.js';
import { createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

type Call = { method: string; params: Record<string, unknown> };

const DRAFT = '摄取本机材料时保留的指令草稿';

/** 记录实际发出的 RPC，核对分段读取只在用户动作后发生。 */
async function recordCalls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls: { method: string; params: Record<string, unknown> }[] = [];
    Reflect.set(globalThis, '__scholoomRpcCalls', calls);
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (payload) {
      if (typeof payload === 'string') {
        try {
          const message = JSON.parse(payload) as { method?: unknown; params?: unknown };
          if (typeof message.method === 'string')
            calls.push({
              method: message.method,
              params: (message.params ?? {}) as Record<string, unknown>,
            });
        } catch {
          // 非 JSON 负载不属于业务调用。
        }
      }
      return send.call(this, payload);
    };
  });
}

const callsOf = (page: Page): Promise<Call[]> =>
  page.evaluate(() => {
    const recorded = Reflect.get(globalThis, '__scholoomRpcCalls') as Call[] | undefined;
    return recorded ?? [];
  });

test('独立附件导入、批注、挂接与脱离保持原材料', async ({ uiPage }, info) => {
  test.setTimeout(180000);
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  const root = await mkdtemp(join(tmpdir(), 'scholoom-standalone-ui-'));
  const suffix = randomUUID().slice(0, 8);
  const name = `独立材料-${suffix}.html`;
  const parentTitle = `挂接目标-${suffix}`;
  try {
    await writeFile(join(root, name), `<p>独立观察 ${suffix}</p>`);
    await client.connect();
    await recordCalls(uiPage);
    await installRpcGate(uiPage);
    const panel = await openLibrary(uiPage, client);
    const libraryId = (await client.call('library.status', {})).id;
    const batch = await client.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify({ title: parentTitle }),
      version: 'unspecified',
      origin: 'fixture',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    const parentId = (await client.call('library.batch', { batchId: batch.id })).entries[0]
      ?.sourceId;
    if (!parentId) throw new Error('Missing parent fixture');
    const independent = panel
      .locator('details')
      .filter({ has: uiPage.locator('summary', { hasText: /^独立附件$/ }) });
    await independent.locator(':scope > summary').click();
    await independent.getByText('添加本地附件', { exact: true }).click();
    await importMaterials(
      independent,
      '导入独立附件',
      [join(root, name)],
      '正文',
      '托管副本（复制入库）',
    );
    const row = independent
      .getByRole('listitem')
      .filter({ has: uiPage.getByRole('button', { name: `编辑信息 ${name}`, exact: true }) });
    await expect(row).toBeVisible();
    expect((await client.call('library.list', { query: name })).sources).toHaveLength(0);
    const before = (await client.call('library.attachments', { sourceId: null })).attachments.find(
      (v) => v.name === name,
    );
    if (!before) throw new Error('Missing imported attachment');
    await row.getByRole('button', { name: `打开 网页 ${name}`, exact: true }).click();
    await expect(uiPage.getByText(`独立观察 ${suffix}`, { exact: true })).toBeVisible();
    await uiPage.getByRole('tab', { name: /^文献库/ }).click();
    if (!(await independent.evaluate((element) => (element as HTMLDetailsElement).open)))
      await independent.locator(':scope > summary').click();
    await row.getByRole('button', { name: `阅读记录 ${name}`, exact: true }).click();
    const records = row.getByRole('region', { name: '阅读记录', exact: true });
    await records
      .getByRole('textbox', { name: '新文献笔记', exact: true })
      .fill(`独立时批注 ${suffix}`);
    await records.getByRole('button', { name: '保存文献笔记', exact: true }).click();
    await expect
      .poll(
        async () =>
          (
            await client.call('library.readingRecords', {
              attachmentId: before.id,
              materialVersionId: before.materialVersionId,
            })
          ).records.length,
      )
      .toBe(1);
    await row.getByRole('button', { name: `编辑信息 ${name}`, exact: true }).click();
    const edit = row.getByRole('group', { name: '附件信息', exact: true });
    await edit.getByRole('textbox', { name: '查找目标文献', exact: true }).fill(parentTitle);
    await edit.getByRole('button', { name: '查找目标文献', exact: true }).click();
    await edit.getByRole('button', { name: `选择目标文献 ${parentTitle}`, exact: true }).click();
    await edit.getByRole('button', { name: '保存附件信息', exact: true }).click();
    await expect
      .poll(
        async () => (await client.call('library.attachment', { attachmentId: before.id })).sourceId,
      )
      .toBe(parentId);
    await independent.locator(':scope > summary').click();
    const detail = await selectSource(uiPage, panel, parentTitle);
    await detail.getByRole('button', { name: `编辑信息 ${name}`, exact: true }).click();
    const detach = detail.getByRole('group', { name: '附件信息', exact: true });
    await detach.getByRole('button', { name: '设为独立附件', exact: true }).click();
    await detach.getByRole('button', { name: '保存附件信息', exact: true }).click();
    await expect
      .poll(
        async () => (await client.call('library.attachment', { attachmentId: before.id })).sourceId,
      )
      .toBeNull();
    expect(await client.call('library.attachment', { attachmentId: before.id })).toMatchObject({
      libraryId,
      materialVersionId: before.materialVersionId,
    });
    const saved = await client.call('library.readingRecords', {
      attachmentId: before.id,
      materialVersionId: before.materialVersionId,
    });
    expect(saved.records[0]).toMatchObject({ sourceId: null, body: `独立时批注 ${suffix}` });
    await expect(uiPage.getByRole('textbox', { name: '研究指令' })).toHaveValue(DRAFT);
    await independent.locator(':scope > summary').click();
    await row.getByRole('button', { name: `编辑信息 ${name}`, exact: true }).click();
    const standaloneEditor = row.getByRole('group', { name: '附件信息', exact: true });
    await standaloneEditor.getByRole('textbox', { name: '用途', exact: true }).fill('补充材料');
    await armRpcGate(uiPage, 'library.editAttachment', '', true);
    await standaloneEditor.getByRole('button', { name: '保存附件信息', exact: true }).click();
    await releaseRpcGate(uiPage, true, 'outcomeUnknown');
    await expect(
      standaloneEditor.getByRole('button', { name: '核查保存', exact: true }),
    ).toBeVisible();
    const attempted = (await callsOf(uiPage))
      .filter((call) => call.method === 'library.editAttachment')
      .at(-1);
    expect(attempted?.params.changes).toMatchObject({ sourceId: null });
    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await independent.locator(':scope > summary').click();
    await row.getByRole('button', { name: `编辑信息 ${name}`, exact: true }).click();
    await standaloneEditor.getByRole('button', { name: '核查保存', exact: true }).click();
    await expect(
      standaloneEditor.getByRole('button', { name: '保存附件信息', exact: true }),
    ).toBeEnabled();
    const checked = (await callsOf(uiPage)).filter(
      (call) => call.method === 'library.attachmentEditResult',
    );
    expect(checked[0]?.params.requestId).toBe(attempted?.params.requestId);
    expect(
      (await callsOf(uiPage)).filter((call) => call.method === 'library.editAttachment'),
    ).toHaveLength(0);
    const setTheme = async (theme: string) => {
      for (
        let i = 0;
        i < 3 &&
        (await uiPage.locator('[data-workbench-shell]').getAttribute('data-theme')) !== theme;
        i++
      )
        await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
      await expect(uiPage.locator('[data-workbench-shell]')).toHaveAttribute('data-theme', theme);
    };
    await setTheme('light');
    await uiPage.screenshot({ path: info.outputPath('standalone-attachments-light.png') });
    await setTheme('dark');
    await uiPage.screenshot({ path: info.outputPath('standalone-attachments-dark.png') });
    await uiPage.setViewportSize({ width: 960, height: 700 });
    await standaloneEditor.getByRole('button', { name: '设为独立附件', exact: true }).focus();
    await uiPage.keyboard.press('Enter');
    await expect(
      standaloneEditor.getByRole('button', { name: '设为独立附件', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await uiPage.screenshot({ path: info.outputPath('standalone-attachments-narrow-dark.png') });
    await setTheme('light');
    await standaloneEditor
      .getByRole('button', { name: '保存附件信息', exact: true })
      .scrollIntoViewIfNeeded();
    await uiPage.screenshot({ path: info.outputPath('standalone-attachments-narrow-light.png') });
  } finally {
    client.dispose();
  }
});

const formOf = (scope: Locator, summary: string): Locator =>
  scope.locator('details', { hasText: summary });

async function openLibrary(page: Page, client: KernelClient): Promise<Locator> {
  await page.goto(rendererUrl);
  await expect(page.getByRole('status', { name: '连接状态' })).toContainText('已连接');
  await createSession(page);
  await page.getByRole('textbox', { name: '研究指令' }).fill(DRAFT);
  await page.getByRole('button', { name: '文献库', exact: true }).click();
  const panel = page.getByRole('region', { name: '文献库', exact: true });
  await panel.getByRole('button', { name: '文献库管理', exact: true }).click();
  await panel.getByText('文献库授权与备份', { exact: true }).click();
  await panel.getByLabel('读取库', { exact: true }).check();
  await panel.getByLabel('写入库', { exact: true }).check();
  await panel.getByRole('button', { name: '保存库授权', exact: true }).click();
  await expect.poll(async () => (await client.call('library.status', {})).write).toBe(true);
  return panel;
}

async function importMaterials(
  form: Locator,
  submit: string,
  paths: string[],
  purpose: string,
  storage: string,
): Promise<void> {
  await form.getByLabel('本机文件路径', { exact: true }).fill(paths.join('\n'));
  await form.getByLabel('附件用途', { exact: true }).selectOption({ label: purpose });
  await form.getByLabel('托管方式', { exact: true }).selectOption({ label: storage });
  await form.getByRole('button', { name: submit, exact: true }).click();
}

async function selectSource(page: Page, panel: Locator, title: string): Promise<Locator> {
  const management = panel.getByRole('button', { name: '文献库管理', exact: true });
  if ((await management.getAttribute('aria-expanded')) === 'true') await management.click();
  await panel.getByLabel('查找题录', { exact: true }).fill(title);
  await panel.getByRole('option', { name: `查看题录 ${title}`, exact: true }).click();
  await page.getByRole('tab', { name: '文献详情', exact: true }).click();
  return page.getByRole('region', { name: '题录详情', exact: true });
}

test('用户摄取本机材料、添加多用途附件、分页查看并下载原字节', async ({
  uiPage,
  downloadFile,
}, info) => {
  test.setTimeout(180000);
  const profile = process.env.SCHOOLOOM_UI_DATA_DIR as string;
  const client = createKernelClient(await runningKernel(profile));
  const root = await mkdtemp(join(tmpdir(), 'scholoom-attachments-ui-'));
  const suffix = randomUUID().slice(0, 8);
  const articleName = `正文-${suffix}.txt`;
  const articlePath = join(root, articleName);
  const articleBytes = Buffer.from(`合成正文 ${suffix}\n`.repeat(18000), 'utf8');
  const supplementName = `补充-${suffix}.bin`;
  const extras = Array.from({ length: 26 }, (_, index) => `材料-${suffix}-${index}.txt`);
  try {
    await writeFile(articlePath, articleBytes);
    await writeFile(join(root, supplementName), Buffer.from(`合成补充材料 ${suffix}`, 'utf8'));
    await Promise.all(
      extras.map((name, index) =>
        writeFile(join(root, name), Buffer.from(`合成材料 ${suffix} ${index}`, 'utf8')),
      ),
    );

    await client.connect();
    await recordCalls(uiPage);
    await installRpcGate(uiPage);
    const panel = await openLibrary(uiPage, client);
    const composer = uiPage.getByRole('textbox', { name: '研究指令' });

    const manage = formOf(panel, '本地材料摄取');
    await manage.getByText('本地材料摄取', { exact: true }).click();
    const management = panel.getByRole('button', { name: '文献库管理', exact: true });
    await armRpcGate(uiPage, 'library.importFiles');
    await importMaterials(manage, '导入文件批次', [articlePath], '正文', '托管副本（复制入库）');
    await management.click();
    await releaseRpcGate(uiPage, true);
    await expect(panel.getByRole('alert')).toContainText('Synthetic rejection');
    await expect(management).toHaveAttribute('aria-expanded', 'false');
    await management.click();
    await expect(manage.getByLabel('本机文件路径', { exact: true })).toHaveValue(articlePath);
    await importMaterials(
      manage,
      '导入文件批次',
      [articlePath, join(root, `缺失-${suffix}.pdf`)],
      '正文',
      '托管副本（复制入库）',
    );
    await expect(panel.getByRole('status', { name: '批次进度' })).toContainText('已处理 2/2');
    await expect(panel.getByRole('status', { name: '批次进度' })).toContainText('失败 1');
    await expect(panel.getByText(`第 2 条`, { exact: false })).toContainText(`缺失-${suffix}.pdf`);
    await management.click();
    await expect(panel.getByRole('status', { name: '批次进度' })).toContainText('失败 1');
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await management.click();
    await manage.getByText('本地材料摄取', { exact: true }).click();

    await expect
      .poll(
        async () =>
          (await client.call('library.list', { query: articleName })).sources[0]?.metadataOrigin,
        { timeout: 30000 },
      )
      .toBe('filename');
    const source = (await client.call('library.list', { query: articleName })).sources[0];
    if (!source) throw new Error('缺少按文件名建立的题录');
    expect(source.metadata.title).toBe(articleName);
    expect(source.attachmentState).toBe('recorded');
    expect(
      (await client.call('library.attachments', { sourceId: source.id })).attachments.map(
        (item) => [item.purpose, item.storage, item.state, item.byteLength],
      ),
    ).toEqual([['正文', 'managed', 'available', articleBytes.length]]);

    // 托管后移走原文件：登记仍在，材料仍可按引用取回。
    await rm(articlePath);

    await panel.getByLabel('查找题录', { exact: true }).fill(articleName);
    const row = panel.getByRole('option', { name: `查看题录 ${articleName}`, exact: true });
    await expect(row).toContainText('已有附件登记');
    await expect(row).toContainText('待核对');

    const detail = await selectSource(uiPage, panel, articleName);
    await expect(detail.getByRole('status', { name: '附件登记状态' })).toContainText(
      '已有附件登记',
    );
    await expect(detail.getByRole('listitem')).toHaveCount(1);
    await expect(detail.getByRole('listitem')).toContainText('可读');
    await expect(detail.getByRole('listitem')).toContainText('托管副本');

    const abstract = detail.getByLabel('题录摘要', { exact: true });
    await abstract.fill(`未保存草稿-${suffix}`);

    // 浏览与分页不加载材料原文；下载只在用户点击后逐段读取。
    expect(
      (await callsOf(uiPage)).filter((call) => call.method === 'library.readAttachment'),
    ).toEqual([]);
    const downloaded = join(root, 'downloaded.txt');
    await downloadFile(
      () => detail.getByRole('button', { name: `下载 ${articleName}`, exact: true }).click(),
      downloaded,
    );
    expect(await readFile(downloaded)).toEqual(articleBytes);
    await expect
      .poll(
        async () =>
          (await callsOf(uiPage)).filter((call) => call.method === 'library.readAttachment').length,
      )
      .toBeGreaterThan(0);

    const add = formOf(detail, '添加本地附件');
    await add.getByText('添加本地附件', { exact: true }).click();
    await importMaterials(
      add,
      '添加附件',
      [join(root, supplementName)],
      '补充材料',
      '托管副本（复制入库）',
    );
    await expect
      .poll(
        async () =>
          (await client.call('library.attachments', { sourceId: source.id })).attachments.length,
        { timeout: 30000 },
      )
      .toBe(2);
    await expect(detail.getByRole('listitem')).toHaveCount(2);

    await importMaterials(
      add,
      '添加附件',
      extras.map((name) => join(root, name)),
      '补充材料',
      '托管副本（复制入库）',
    );
    await expect
      .poll(
        async () =>
          (await client.call('library.attachments', { sourceId: source.id, limit: 100 }))
            .attachments.length,
        { timeout: 60000 },
      )
      .toBe(28);
    await expect(detail.getByRole('listitem')).toHaveCount(25);
    await expect(detail.getByRole('button', { name: '上一页附件', exact: true })).toBeDisabled();
    await detail.getByRole('button', { name: '下一页附件', exact: true }).click();
    await expect(detail.getByRole('listitem')).toHaveCount(3);
    await expect(detail.getByRole('button', { name: '上一页附件', exact: true })).toBeEnabled();
    await detail.getByRole('button', { name: '上一页附件', exact: true }).click();
    await expect(detail.getByRole('listitem')).toHaveCount(25);

    const listed = (await callsOf(uiPage)).filter((call) => call.method === 'library.attachments');
    expect(listed.length).toBeGreaterThan(0);
    expect(
      listed.every(
        (call) => call.params.sourceId === source.id && Number(call.params.limit) <= 100,
      ),
    ).toBe(true);
    await expect(abstract).toHaveValue(`未保存草稿-${suffix}`);
    await expect(composer).toHaveValue(DRAFT);
    await uiPage.screenshot({ path: info.outputPath('library-attachments.png') });
  } finally {
    client.dispose();
    await rm(root, { recursive: true });
  }
});

test('外链移动后显示缺失，人工重定位核对内容并保留材料版本', async ({ uiPage }, info) => {
  test.setTimeout(120000);
  const profile = process.env.SCHOOLOOM_UI_DATA_DIR as string;
  const client = createKernelClient(await runningKernel(profile));
  const root = await mkdtemp(join(tmpdir(), 'scholoom-relocate-ui-'));
  const suffix = randomUUID().slice(0, 8);
  const linkedName = `外链-${suffix}.txt`;
  const linkedPath = join(root, linkedName);
  const linkedBytes = Buffer.from(`合成外链 ${suffix}\n`.repeat(48), 'utf8');
  const movedPath = join(root, `已移动-${suffix}.txt`);
  const decoyPath = join(root, 'elsewhere', linkedName);
  try {
    await writeFile(linkedPath, linkedBytes);
    await mkdir(join(root, 'elsewhere'));
    await writeFile(decoyPath, Buffer.from(`同名不同内容 ${suffix}`, 'utf8'));

    await client.connect();
    const panel = await openLibrary(uiPage, client);
    const manage = formOf(panel, '本地材料摄取');
    await manage.getByText('本地材料摄取', { exact: true }).click();
    await importMaterials(manage, '导入文件批次', [linkedPath], '正文', '外链原件（只登记位置）');
    await manage.getByText('本地材料摄取', { exact: true }).click();

    await expect
      .poll(
        async () =>
          (await client.call('library.list', { query: linkedName })).sources[0]?.metadataOrigin,
        { timeout: 30000 },
      )
      .toBe('filename');
    const source = (await client.call('library.list', { query: linkedName })).sources[0];
    if (!source) throw new Error('缺少按文件名建立的题录');
    const linked = (await client.call('library.attachments', { sourceId: source.id }))
      .attachments[0];
    if (!linked) throw new Error('缺少外链附件');
    expect([linked.storage, linked.state]).toEqual(['linked', 'available']);
    expect(await readFile(linkedPath)).toEqual(linkedBytes);

    const detail = await selectSource(uiPage, panel, linkedName);
    const newPath = detail.getByLabel(`新路径 ${linkedName}`, { exact: true });
    const relocate = detail.getByRole('button', { name: `重新定位 ${linkedName}`, exact: true });

    await rename(linkedPath, movedPath);
    await detail.getByRole('button', { name: '重新读取附件', exact: true }).click();
    await expect(detail.getByRole('listitem')).toContainText('缺失');
    await expect(detail.getByRole('status', { name: '附件登记状态' })).toContainText(
      '已有附件登记',
    );
    expect(
      (await client.call('library.attachments', { sourceId: source.id })).attachments[0]?.state,
    ).toBe('missing');

    await newPath.fill(decoyPath);
    await relocate.click();
    await expect(detail.getByRole('alert')).toContainText(/不是原材料版本|内容/);
    const kept = (await client.call('library.attachments', { sourceId: source.id })).attachments[0];
    expect([kept?.id, kept?.state, kept?.materialVersionId]).toEqual([
      linked.id,
      'missing',
      linked.materialVersionId,
    ]);

    await newPath.fill(movedPath);
    await relocate.click();
    await expect(detail.getByRole('listitem')).toContainText('可读');
    const restored = (await client.call('library.attachments', { sourceId: source.id }))
      .attachments[0];
    expect([restored?.id, restored?.state, restored?.materialVersionId]).toEqual([
      linked.id,
      'available',
      linked.materialVersionId,
    ]);
    await uiPage.screenshot({ path: info.outputPath('library-relocate.png') });
  } finally {
    client.dispose();
    await rm(root, { recursive: true });
  }
});

test('人工更正附件名称、用途并移父，原会话与指令保持', async ({ uiPage }, info) => {
  test.setTimeout(180000);
  const profile = process.env.SCHOOLOOM_UI_DATA_DIR as string;
  const client = createKernelClient(await runningKernel(profile));
  const root = await mkdtemp(join(tmpdir(), 'scholoom-attachment-details-ui-'));
  const suffix = randomUUID().slice(0, 8);
  const sourceName = `原题录-${suffix}.html`;
  const targetName = `目标题录-${suffix}.txt`;
  const renamed = `更正显示名-${suffix}`;
  try {
    await writeFile(join(root, sourceName), `<p>来源材料 ${suffix}</p>`);
    await writeFile(join(root, targetName), `目标材料 ${suffix}`);

    await client.connect();
    await recordCalls(uiPage);
    await installRpcGate(uiPage);
    const panel = await openLibrary(uiPage, client);
    const manage = formOf(panel, '本地材料摄取');
    await manage.getByText('本地材料摄取', { exact: true }).click();
    await importMaterials(
      manage,
      '导入文件批次',
      [join(root, sourceName)],
      '正文',
      '托管副本（复制入库）',
    );
    await importMaterials(
      manage,
      '导入文件批次',
      [join(root, targetName)],
      '正文',
      '托管副本（复制入库）',
    );

    await expect
      .poll(async () => (await client.call('library.list', { query: sourceName })).sources.length, {
        timeout: 30000,
      })
      .toBeGreaterThan(0);
    await expect
      .poll(async () => (await client.call('library.list', { query: targetName })).sources.length, {
        timeout: 30000,
      })
      .toBeGreaterThan(0);
    const source = (await client.call('library.list', { query: sourceName })).sources[0];
    const target = (await client.call('library.list', { query: targetName })).sources[0];
    if (!source || !target) throw new Error('缺少导入建立的题录');
    expect(source.id).not.toBe(target.id);
    const libraryId = (await client.call('library.status', {})).id;
    const prepared = { libraryId, requestId: randomUUID() };
    await client.call('library.prepareFulltext', {
      ...prepared,
      mode: 'refresh',
      kinds: ['attachment'],
    });
    await expect
      .poll(async () => (await client.call('library.fulltextJob', prepared)).job.state, {
        timeout: 45000,
      })
      .toBe('completed');

    const detail = await selectSource(uiPage, panel, sourceName);
    await detail.getByRole('button', { name: `编辑信息 ${sourceName}`, exact: true }).click();
    const editor = detail.getByRole('group', { name: '附件信息' });
    await expect(editor.getByRole('button', { name: '保存附件信息', exact: true })).toBeEnabled();
    await armRpcGate(uiPage, 'library.editAttachment', '', true);
    await editor.getByRole('button', { name: '保存附件信息', exact: true }).click();
    await detail.getByRole('button', { name: `编辑信息 ${sourceName}`, exact: true }).click();
    await detail.getByRole('button', { name: `编辑信息 ${sourceName}`, exact: true }).click();
    await releaseRpcGate(uiPage);
    await expect(editor.getByRole('button', { name: '保存附件信息', exact: true })).toBeEnabled();
    await editor.getByRole('textbox', { name: '显示名称', exact: true }).fill(renamed);
    await editor.getByRole('textbox', { name: '用途', exact: true }).fill('补充材料');
    await editor.getByRole('textbox', { name: '查找目标文献', exact: true }).fill(targetName);
    await editor.getByRole('button', { name: '查找目标文献', exact: true }).click();
    await editor.getByRole('button', { name: `选择目标文献 ${targetName}`, exact: true }).click();
    await editor.getByRole('textbox', { name: '显示名称', exact: true }).scrollIntoViewIfNeeded();
    await uiPage.screenshot({ path: info.outputPath('attachment-fields-light.png') });
    await editor
      .getByRole('button', { name: '保存附件信息', exact: true })
      .scrollIntoViewIfNeeded();
    await uiPage.screenshot({ path: info.outputPath('attachment-details-light.png') });
    for (
      let i = 0;
      i < 3 &&
      (await uiPage.locator('[data-workbench-shell]').getAttribute('data-theme')) !== 'dark';
      i++
    )
      await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await uiPage.screenshot({ path: info.outputPath('attachment-details-dark.png') });
    await editor.getByRole('textbox', { name: '显示名称', exact: true }).scrollIntoViewIfNeeded();
    await uiPage.screenshot({ path: info.outputPath('attachment-fields-dark.png') });
    await uiPage.setViewportSize({ width: 960, height: 700 });
    // 最小窗口沿既有折叠导航模式给正文与详情保留空间。
    await uiPage.getByRole('button', { name: '折叠左区', exact: true }).click();
    await editor.getByRole('textbox', { name: '显示名称', exact: true }).scrollIntoViewIfNeeded();
    await expect(editor.getByRole('textbox', { name: '显示名称', exact: true })).toBeInViewport();
    await expect(editor.getByRole('textbox', { name: '用途', exact: true })).toBeInViewport();
    await uiPage.screenshot({ path: info.outputPath('attachment-fields-narrow.png') });
    await editor
      .getByRole('button', { name: '保存附件信息', exact: true })
      .scrollIntoViewIfNeeded();
    await expect(
      editor.getByRole('button', { name: '保存附件信息', exact: true }),
    ).toBeInViewport();
    await uiPage.screenshot({ path: info.outputPath('attachment-details-narrow.png') });
    await uiPage.setViewportSize({ width: 1280, height: 720 });
    await uiPage.getByRole('button', { name: '展开左区', exact: true }).click();
    await editor.getByRole('button', { name: '保存附件信息', exact: true }).click();

    await expect(detail.getByRole('status', { name: '附件信息结果' })).toContainText(targetName);
    await expect(detail.getByRole('listitem')).toHaveCount(0);

    const moved = (await client.call('library.attachments', { sourceId: target.id })).attachments;
    expect(moved.map((item) => [item.name, item.purpose, item.sourceId])).toEqual(
      expect.arrayContaining([
        [renamed, '补充材料', target.id],
        [targetName, '正文', target.id],
      ]),
    );
    expect(moved).toHaveLength(2);
    const targetDetail = await selectSource(uiPage, panel, targetName);
    await targetDetail.getByRole('button', { name: `打开 网页 ${renamed}`, exact: true }).click();
    await expect(
      uiPage
        .getByRole('region', { name: `文档阅读 ${renamed}`, exact: true })
        .getByRole('article', { name: '文档正文', exact: true }),
    ).toContainText(`来源材料 ${suffix}`);
    expect(
      (await client.call('library.attachments', { sourceId: source.id })).attachments,
    ).toHaveLength(0);
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await panel.getByRole('button', { name: '正文查找', exact: true }).click();
    const fulltext = panel.getByRole('region', { name: '正文搜索', exact: true });
    await fulltext.getByRole('searchbox', { name: '正文片段', exact: true }).fill(suffix);
    await fulltext.getByRole('button', { name: '查找正文', exact: true }).click();
    const hits = fulltext.getByRole('region', { name: '正文查找结果', exact: true });
    await expect(hits.getByRole('heading', { name: targetName, exact: true })).toBeVisible();
    await hits.getByRole('button', { name: `打开附件 ${renamed}`, exact: true }).click();
    await expect(
      uiPage
        .getByRole('region', { name: `文档阅读 ${renamed}`, exact: true })
        .getByRole('article', { name: '文档正文', exact: true }),
    ).toContainText(`来源材料 ${suffix}`);

    // 目标题录经当前库的有界查询选择，查询身份与页上限都来自同一次调用。
    const searched = (await callsOf(uiPage)).filter((call) => call.method === 'library.search');
    expect(searched.length).toBeGreaterThan(0);
    expect(
      searched.every(
        (call) =>
          typeof call.params.libraryId === 'string' &&
          Number(call.params.limit) <= 25 &&
          typeof call.params.definition === 'object',
      ),
    ).toBe(true);
    await expect(uiPage.getByRole('textbox', { name: '研究指令' })).toHaveValue(DRAFT);
  } finally {
    client.dispose();
    await rm(root, { recursive: true });
  }
});

test('保存结果未明时保留原请求与草稿，刷新后只核查原请求', async ({ uiPage }) => {
  test.setTimeout(180000);
  const profile = process.env.SCHOOLOOM_UI_DATA_DIR as string;
  const client = createKernelClient(await runningKernel(profile));
  const root = await mkdtemp(join(tmpdir(), 'scholoom-attachment-unknown-ui-'));
  const suffix = randomUUID().slice(0, 8);
  const name = `待更正-${suffix}.txt`;
  const edited = `更正草稿-${suffix}`;
  const later = `后续编辑-${suffix}`;
  try {
    await writeFile(join(root, name), `材料 ${suffix}`);

    await client.connect();
    await recordCalls(uiPage);
    await installRpcGate(uiPage);
    const panel = await openLibrary(uiPage, client);
    const manage = formOf(panel, '本地材料摄取');
    await manage.getByText('本地材料摄取', { exact: true }).click();
    await importMaterials(
      manage,
      '导入文件批次',
      [join(root, name)],
      '正文',
      '托管副本（复制入库）',
    );

    await expect
      .poll(async () => (await client.call('library.list', { query: name })).sources.length, {
        timeout: 30000,
      })
      .toBeGreaterThan(0);
    const detail = await selectSource(uiPage, panel, name);
    await detail.getByRole('button', { name: `编辑信息 ${name}`, exact: true }).click();
    const editor = detail.getByRole('group', { name: '附件信息' });
    await editor.getByRole('textbox', { name: '显示名称', exact: true }).fill(edited);

    await armRpcGate(uiPage, 'library.editAttachment');
    await editor.getByRole('button', { name: '保存附件信息', exact: true }).click();
    await detail.getByRole('button', { name: `编辑信息 ${name}`, exact: true }).click();
    await detail.getByRole('button', { name: `编辑信息 ${name}`, exact: true }).click();
    await editor.getByRole('textbox', { name: '显示名称', exact: true }).fill(later);
    await expect
      .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
      .toBe(true);
    const attempted = await uiPage.evaluate(
      () =>
        JSON.parse(Reflect.get(globalThis, '__scholoomRpcGate').held.payload).params as {
          requestId: string;
          libraryId: string;
        },
    );
    await releaseRpcGate(uiPage, true, 'outcomeUnknown');

    // 结果未明时不再另起保存，原请求与草稿保留等待核查。
    await expect(editor.getByRole('alert')).toContainText('结果未明');
    await expect(editor.getByRole('textbox', { name: '显示名称', exact: true })).toHaveValue(later);
    await expect(editor.getByRole('button', { name: '保存附件信息', exact: true })).toBeDisabled();
    const edits = (await callsOf(uiPage)).filter(
      (call) => call.method === 'library.editAttachment',
    );
    expect(edits).toHaveLength(0);
    const requestId = attempted.requestId;
    expect(typeof requestId).toBe('string');

    await editor.getByRole('button', { name: '核查保存', exact: true }).click();
    await expect(editor.getByRole('alert')).toContainText('尚未查到');
    const checks = (await callsOf(uiPage)).filter(
      (call) => call.method === 'library.attachmentEditResult',
    );
    expect(checks).toHaveLength(1);
    expect(checks[0]?.params.requestId).toBe(requestId);
    expect(checks[0]?.params.libraryId).toBe(attempted.libraryId);
    expect(
      (await callsOf(uiPage)).filter((call) => call.method === 'library.editAttachment'),
    ).toHaveLength(0);

    // 刷新后回到原附件仍保留草稿与原请求身份。
    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    const restored = await selectSource(uiPage, panel, name);
    await restored.getByRole('button', { name: `编辑信息 ${name}`, exact: true }).click();
    const restoredEditor = restored.getByRole('group', { name: '附件信息' });
    await expect(
      restoredEditor.getByRole('textbox', { name: '显示名称', exact: true }),
    ).toHaveValue(later);
    await restoredEditor.getByRole('button', { name: '核查保存', exact: true }).click();
    const rechecked = (await callsOf(uiPage)).filter(
      (call) => call.method === 'library.attachmentEditResult',
    );
    expect(rechecked).toHaveLength(1);
    expect(rechecked[0]?.params.requestId).toBe(requestId);
  } finally {
    client.dispose();
    await rm(root, { recursive: true });
  }
});

test('附件更正冲突与撤权保留草稿，切行迟到结果及目标分页有界', async ({ uiPage }) => {
  test.setTimeout(180000);
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  const root = await mkdtemp(join(tmpdir(), 'scholoom-attachment-boundaries-ui-'));
  const suffix = randomUUID().slice(0, 8);
  const name = `边界材料-${suffix}.txt`;
  const draft = `保留的更正-${suffix}`;
  const targetPrefix = `分页目标-${suffix}`;
  try {
    await writeFile(join(root, name), `原字节 ${suffix}`);
    await client.connect();
    await installRpcGate(uiPage);
    const panel = await openLibrary(uiPage, client);
    const manage = formOf(panel, '本地材料摄取');
    await manage.getByText('本地材料摄取', { exact: true }).click();
    await importMaterials(
      manage,
      '导入文件批次',
      [join(root, name)],
      '正文',
      '托管副本（复制入库）',
    );
    await expect
      .poll(async () => (await client.call('library.list', { query: name })).sources.length)
      .toBe(1);
    const source = (await client.call('library.list', { query: name })).sources[0];
    if (!source) throw new Error('缺少边界材料题录');
    const original = (await client.call('library.attachments', { sourceId: source.id }))
      .attachments[0];
    if (!original) throw new Error('缺少边界材料附件');
    const libraryId = (await client.call('library.status', {})).id;
    const batch = await client.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify(
        Array.from({ length: 27 }, (_, i) => ({
          type: 'article-journal',
          title: `${targetPrefix}-${String(i).padStart(2, '0')}`,
        })),
      ),
      version: 'unspecified',
      origin: 'attachment-ui-boundaries',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    const detail = await selectSource(uiPage, panel, name);
    await detail.getByRole('button', { name: `编辑信息 ${name}`, exact: true }).click();
    const editor = detail.getByRole('group', { name: '附件信息' });
    const save = editor.getByRole('button', { name: '保存附件信息', exact: true });
    await editor.getByRole('textbox', { name: '显示名称', exact: true }).fill(draft);
    const concurrent = await client.call('library.editAttachment', {
      libraryId,
      requestId: randomUUID(),
      attachmentId: original.id,
      expectedRevision: original.metadataRevision,
      changes: { purpose: '并发更正' },
    });
    expect(concurrent).toMatchObject({ state: 'committed', metadataRevision: 2 });
    await save.click();
    await expect(editor.getByRole('alert')).toBeVisible();
    await expect(editor.getByRole('textbox', { name: '显示名称', exact: true })).toHaveValue(draft);
    expect(await client.call('library.attachment', { attachmentId: original.id })).toMatchObject({
      name,
      purpose: '并发更正',
    });

    // 在发送前撤掉真实写授权，释放原调用后必须由内核拒绝。
    await armRpcGate(uiPage, 'library.editAttachment');
    await save.click();
    await expect
      .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
      .toBe(true);
    await client.call('library.grant', {
      read: true,
      write: false,
      send: false,
      autoBackup: false,
    });
    await releaseRpcGate(uiPage);
    await expect(editor.getByRole('alert')).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(editor.getByRole('textbox', { name: '显示名称', exact: true })).toHaveValue(draft);
    expect(
      (await client.call('library.attachment', { attachmentId: original.id })).metadataRevision,
    ).toBe(2);
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    await expect(save).toBeEnabled();

    await editor.getByRole('textbox', { name: '查找目标文献', exact: true }).fill(targetPrefix);
    await editor.getByRole('button', { name: '查找目标文献', exact: true }).click();
    const options = editor.getByRole('button', { name: /^选择目标文献 / });
    await expect(options).toHaveCount(25);
    await editor.getByRole('button', { name: '下一页目标文献', exact: true }).click();
    await expect(options).toHaveCount(2);
    const selectedTitle = (await options.first().innerText()).trim();
    await options.first().click();
    await expect(
      editor.getByRole('button', { name: '下一页目标文献', exact: true }),
    ).toBeDisabled();
    const target = (await client.call('library.list', { query: selectedTitle })).sources[0];
    if (!target) throw new Error('缺少分页所选目标题录');

    // 接收成功回执前切行；目标及原附件草稿不可互相覆盖。
    await armRpcGate(uiPage, 'library.editAttachment', '', true);
    await save.click();
    await expect
      .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
      .toBe(true);
    await selectSource(uiPage, panel, selectedTitle);
    await releaseRpcGate(uiPage);
    await expect(uiPage.getByRole('status', { name: '文献选择概况', exact: true })).toContainText(
      selectedTitle,
    );
    const moved = await client.call('library.attachment', { attachmentId: original.id });
    expect(moved).toMatchObject({
      name: draft,
      sourceId: target.id,
      materialVersionId: original.materialVersionId,
    });
    // 再选同一行刷新实际列表，重开更正信息。
    await selectSource(uiPage, panel, name);
    await selectSource(uiPage, panel, selectedTitle);
    await detail.getByRole('button', { name: `编辑信息 ${draft}`, exact: true }).click();
    await expect(editor.getByRole('textbox', { name: '显示名称', exact: true })).toHaveValue(draft);
    await expect(save).toBeEnabled();
    await editor.getByRole('textbox', { name: '显示名称', exact: true }).focus();
    await uiPage.keyboard.press('Tab');
    await expect(editor.getByRole('textbox', { name: '用途', exact: true })).toBeFocused();
    await expect(uiPage.getByRole('textbox', { name: '研究指令' })).toHaveValue(DRAFT);
  } finally {
    client.dispose();
    await rm(root, { recursive: true });
  }
});
