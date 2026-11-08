import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { createKernelClient, type KernelClient } from '../../packages/client/dist/index.js';
import type { WorkbenchContextSnapshot } from '../../packages/protocol/dist/index.js';
import { runningKernel } from '../kernel-fixture.js';
import { createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

async function seed(client: KernelClient) {
  await client.connect();
  await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
  const libraryId = (await client.call('library.status', {})).id;
  const prefix = `未分类-${randomUUID().slice(0, 8)}`;
  const titles = Array.from({ length: 30 }, (_, i) => `${prefix}-${String(i).padStart(2, '0')}`);
  const peerTitle = `已分类-${randomUUID().slice(0, 8)}`;
  const collection = await client.call('library.saveCollection', { name: `${prefix}-集合` });
  const batch = await client.call('library.ingest', {
    batchId: randomUUID(),
    origin: 'unfiled-ui',
    version: 'unspecified',
    json: JSON.stringify([...titles, peerTitle].map((title) => ({ title }))),
  });
  await expect
    .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
    .toBe('completed');
  const subject = (await client.call('library.list', { query: `${prefix}-25` })).sources[0];
  const peer = (await client.call('library.list', { query: peerTitle })).sources[0];
  if (!subject || !peer) throw new Error('Missing unfiled UI samples');
  await client.call('library.update', {
    sourceId: peer.id,
    revision: peer.revision,
    metadata: peer.metadata,
    tags: peer.tags,
    relatedIds: [subject.id],
    collectionIds: [collection.id],
  });
  return { libraryId, prefix, titles, subject, peer, collection };
}

async function open(page: Page) {
  await page.goto(rendererUrl);
  await expect(page.getByRole('status', { name: '连接状态' })).toContainText('已连接');
  await createSession(page);
  await page.getByRole('button', { name: '文献库', exact: true }).click();
  return page.getByRole('region', { name: '文献库', exact: true });
}

async function preset(page: Page) {
  await page.getByRole('button', { name: '未分类题录', exact: true }).click();
  const confirm = page.getByRole('button', { name: '应用未分类预设', exact: true });
  if (await confirm.isVisible()) await confirm.click();
  await expect(page.getByRole('button', { name: '未分类题录', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
}

test('未分类题录跨页搜索保存、定位返回及真实整理保留原稿', async ({ uiPage }, info) => {
  test.setTimeout(180000);
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  const publications: WorkbenchContextSnapshot[] = [];
  uiPage.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      const request = JSON.parse(String(payload));
      if (request.method === 'workbench.context.publish' && request.params.snapshot)
        publications.push(request.params.snapshot);
    }),
  );
  try {
    const data = await seed(client);
    const library = await open(uiPage);
    const search = library.getByRole('region', { name: '题录搜索', exact: true });
    const editor = search.getByRole('form', { name: '高级检索条件', exact: true });
    const instruction = uiPage.getByRole('textbox', { name: '研究指令', exact: true });
    await instruction.fill('未分类整理时保留的指令');
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await editor.getByLabel('题名或 DOI', { exact: true }).fill('未应用的查询输入');
    await library.getByRole('button', { name: '未分类题录', exact: true }).click();
    await search.getByRole('button', { name: '取消', exact: true }).click();
    await expect(editor.getByLabel('题名或 DOI', { exact: true })).toHaveValue('未应用的查询输入');
    await preset(uiPage);
    await uiPage.screenshot({ path: info.outputPath('unfiled-preset.png') });
    await expect(
      library.getByRole('button', { name: '全部题录', exact: true }),
    ).not.toHaveAttribute('aria-current', 'page');
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await expect(editor.getByRole('combobox', { name: '要求', exact: true })).toHaveValue('false');
    await editor.getByLabel('题名或 DOI', { exact: true }).fill(data.prefix);
    await editor.getByRole('combobox', { name: '排序字段', exact: true }).selectOption('title');
    await editor.getByRole('combobox', { name: '排序方向', exact: true }).selectOption('asc');
    await editor.getByRole('button', { name: '应用查询', exact: true }).click();
    await expect(
      library.getByRole('button', { name: '未分类题录', exact: true }),
    ).not.toHaveAttribute('aria-current', 'page');
    const name = `${data.prefix}-动态搜索`;
    await search.getByLabel('搜索名称', { exact: true }).fill(name);
    await search.getByRole('button', { name: '保存为新搜索', exact: true }).click();
    await expect
      .poll(async () =>
        (await client.call('library.savedSearches', { libraryId: data.libraryId })).searches.some(
          (s) => s.name === name,
        ),
      )
      .toBe(true);
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    const rows = library.getByRole('option', { name: /^查看题录 / });
    await expect(rows.first()).toHaveAccessibleName(`查看题录 ${data.titles[0]}`);
    await expect
      .poll(() => publications.at(-1)?.catalogSelection?.range)
      .toMatchObject({
        kind: 'structured',
        definition: {
          where: { field: 'collectionId', operator: 'exists', value: false },
          quickText: data.prefix,
        },
      });
    await library.getByRole('listbox', { name: '题录列表' }).press('ControlOrMeta+a');
    await expect(library.getByRole('status', { name: '题录选择', exact: true })).toContainText(
      '25',
    );
    await library.getByRole('button', { name: '下一页题录', exact: true }).click();
    await expect(rows).toHaveCount(5);
    await rows.first().click();
    await uiPage.getByRole('tab', { name: '文献详情', exact: true }).click();
    const title = uiPage.getByRole('textbox', { name: '题录题名', exact: true });
    await expect(title).toHaveValue(data.subject.metadata.title);
    const draft = `${data.subject.metadata.title} 题名草稿`;
    await title.fill(draft);
    const relations = uiPage.getByRole('region', { name: '相关文献', exact: true });
    await relations.locator('summary').click();
    const locate = relations.getByRole('button', {
      name: `定位相关文献 ${data.peer.metadata.title}`,
      exact: true,
    });
    await locate.click();
    await expect(title).toHaveValue(data.peer.metadata.title);
    const peerDraft = `${data.peer.metadata.title} 对端草稿`;
    await title.fill(peerDraft);
    await library.getByRole('button', { name: '返回原列表', exact: true }).click();
    await expect(rows).toHaveCount(5);
    await expect(title).toHaveValue(draft);
    for (const theme of ['light', 'dark']) {
      for (
        let i = 0;
        i < 3 && (await uiPage.locator('html').getAttribute('data-theme')) !== theme;
        i++
      )
        await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
      await expect(uiPage.locator('html')).toHaveAttribute('data-theme', theme);
      await uiPage.screenshot({ path: info.outputPath(`unfiled-${theme}.png`) });
    }
    const table = library.locator('.catalog-table-scroll');
    await table.hover();
    await uiPage.mouse.wheel(1000, 0);
    await expect.poll(() => table.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    await uiPage.screenshot({ path: info.outputPath('unfiled-table-right.png') });
    await uiPage.mouse.wheel(-1000, 0);
    const navigation = library.locator('.library-search-navigation');
    await navigation.hover();
    await uiPage.mouse.wheel(0, 1000);
    await expect.poll(() => navigation.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await uiPage.screenshot({ path: info.outputPath('unfiled-navigation-bottom.png') });
    await uiPage.mouse.wheel(0, -1000);
    await uiPage.setViewportSize({ width: 960, height: 700 });
    await uiPage.getByRole('button', { name: '折叠左区', exact: true }).click();
    const currentRelations = uiPage.getByRole('region', { name: '相关文献', exact: true });
    if ((await currentRelations.locator('details').getAttribute('open')) === null)
      await currentRelations.locator('summary').click();
    await locate.focus();
    await locate.press('Tab');
    await uiPage.keyboard.press('Shift+Tab');
    await expect(locate).toBeFocused();
    await uiPage.screenshot({ path: info.outputPath('unfiled-narrow-dark.png') });
    await locate.press('Enter');
    await expect(title).toHaveValue(peerDraft);
    await library.getByRole('button', { name: '返回原列表', exact: true }).click();
    await expect(title).toHaveValue(draft);
    await uiPage.setViewportSize({ width: 1280, height: 720 });
    await library.getByRole('button', { name: '整理所选文献', exact: true }).click();
    const dialog = uiPage.getByRole('dialog', { name: '整理所选文献', exact: true });
    await dialog.getByLabel('整理内容', { exact: true }).selectOption('collectionIds');
    await dialog
      .getByRole('button', { name: `选择整理集合 ${data.collection.name}`, exact: true })
      .click();
    await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
    await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
    await expect(dialog.getByRole('region', { name: '文献整理结果', exact: true })).toContainText(
      '已确认',
    );
    expect((await client.call('library.get', { sourceId: data.subject.id })).collectionIds).toEqual(
      [data.collection.id],
    );
    expect((await client.call('library.get', { sourceId: data.subject.id })).metadata.title).toBe(
      data.subject.metadata.title,
    );
    await dialog.getByRole('button', { name: '关闭整理所选文献', exact: true }).click();
    await expect(rows.filter({ hasText: data.subject.metadata.title })).toHaveCount(0);
    await library.getByRole('button', { name: '全部题录', exact: true }).click();
    await library
      .getByRole('searchbox', { name: '查找题录', exact: true })
      .fill(data.subject.metadata.title);
    await library
      .getByRole('option', { name: `查看题录 ${data.subject.metadata.title}`, exact: true })
      .click();
    await expect(title).toHaveValue(draft);
    await expect(instruction).toHaveValue('未分类整理时保留的指令');
    await uiPage.reload();
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await library.getByRole('button', { name: `打开保存搜索 ${name}`, exact: true }).click();
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await library.getByRole('button', { name: '下一页题录', exact: true }).click();
    await expect(rows).toHaveCount(4);
    await expect(rows.filter({ hasText: data.subject.metadata.title })).toHaveCount(0);
  } finally {
    client.dispose();
  }
});

test('未分类查询的迟到结果、失败及读取授权不冒充空范围', async ({ uiPage }) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    const data = await seed(client);
    await installRpcGate(uiPage);
    const library = await open(uiPage);
    const search = library.getByRole('region', { name: '题录搜索', exact: true });
    const editor = search.getByRole('form', { name: '高级检索条件', exact: true });
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await editor.getByRole('button', { name: '添加条件', exact: true }).click();
    await editor.getByRole('combobox', { name: '字段', exact: true }).selectOption('collectionId');
    await expect(editor.getByRole('combobox', { name: '条件', exact: true })).toHaveValue('has');
    await preset(uiPage);
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await editor.getByLabel('题名或 DOI', { exact: true }).fill('  ');
    await editor.getByRole('button', { name: '应用查询', exact: true }).click();
    await expect(
      library.getByRole('button', { name: '未分类题录', exact: true }),
    ).not.toHaveAttribute('aria-current', 'page');
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await library.getByRole('button', { name: '全部题录', exact: true }).click();
    await armRpcGate(uiPage, 'library.search', '', true);
    await preset(uiPage);
    await expect
      .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
      .toBe(true);
    await library.getByRole('button', { name: '全部题录', exact: true }).click();
    await library
      .getByRole('searchbox', { name: '查找题录', exact: true })
      .fill(data.peer.metadata.title);
    await expect(library.getByRole('option', { name: /^查看题录 / })).toHaveCount(1);
    await releaseRpcGate(uiPage);
    await expect(
      library.getByRole('option', { name: `查看题录 ${data.peer.metadata.title}`, exact: true }),
    ).toBeVisible();
    await armRpcGate(uiPage, 'library.search');
    await preset(uiPage);
    await releaseRpcGate(uiPage, true);
    await expect(library.getByRole('alert')).toBeVisible();
    await expect(library.getByText('没有匹配的题录', { exact: true })).toHaveCount(0);
    await client.call('library.grant', {
      read: false,
      write: false,
      send: false,
      autoBackup: false,
    });
    await expect(library.getByRole('button', { name: '未分类题录', exact: true })).toBeDisabled();
    await expect(library.getByRole('option', { name: /^查看题录 / })).toHaveCount(0);
  } finally {
    client.dispose();
  }
});
