import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createDevelopmentKernel } from '../../apps/kernel/dist/bootstrap.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import type { WorkbenchContextSnapshot } from '../../packages/protocol/dist/index.js';
import { runKernel, runningKernel } from '../kernel-fixture.js';
import { addProject, createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

test('structured search and saved definitions survive real product edits, lost replies and restart', async ({
  uiPage,
}, info) => {
  test.setTimeout(180_000);
  await installRpcGate(uiPage);
  const prefix = `search-${randomUUID().slice(0, 8)}`;
  const directory = process.env.SCHOOLOOM_UI_DATA_DIR as string;
  const owner = createDevelopmentKernel({ dataDirectory: directory });
  let client = createKernelClient(await runningKernel(directory));
  const publications: WorkbenchContextSnapshot[] = [];
  uiPage.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      const request = JSON.parse(String(payload));
      if (request.method === 'workbench.context.publish' && request.params.snapshot)
        publications.push(request.params.snapshot);
    }),
  );
  try {
    await client.connect();
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const libraryId = (await client.call('library.status', {})).id;
    const batch = await client.call('library.ingest', {
      batchId: randomUUID(),
      origin: 'search-ui-synthetic',
      version: 'published',
      json: JSON.stringify([
        ...Array.from({ length: 30 }, (_, i) => ({
          title: `${prefix}-${String(i).padStart(2, '0')}`,
          author: [{ literal: '机构甲' }],
          issued: { 'date-parts': [[2024]] },
        })),
        {
          title: `${prefix}-other`,
          author: [{ literal: '机构乙' }],
          issued: { 'date-parts': [[2024]] },
        },
        {
          title: `${prefix}-old`,
          author: [{ literal: '机构甲' }],
          issued: { 'date-parts': [[2020]] },
        },
      ]),
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    await uiPage.goto(rendererUrl);
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await createSession(uiPage);
    await uiPage.getByRole('textbox', { name: '研究指令' }).fill('保留会话草稿');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    const panel = uiPage.getByRole('region', { name: '文献库', exact: true });
    const search = panel.getByRole('region', { name: '题录搜索' });
    const editor = search.getByRole('form', { name: '高级检索条件' });
    const rows = panel.getByRole('listbox', { name: '题录列表' }).getByRole('option');
    const expectPage = async (count: number) => {
      const list = panel.getByRole('listbox', { name: '题录列表' });
      await expect(rows.first()).toBeVisible();
      await list.press('ControlOrMeta+a');
      await expect(panel.getByRole('status', { name: '题录选择', exact: true })).toContainText(
        `已选 ${count} 项`,
      );
      await expect.poll(() => publications.at(-1)?.catalogSelection?.items.length).toBe(count);
      await list.press('Home');
    };
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await editor.getByLabel('题名或 DOI', { exact: true }).fill(prefix);
    await editor.getByRole('button', { name: '添加条件', exact: true }).click();
    await editor.getByRole('combobox', { name: '字段', exact: true }).selectOption('author');
    await editor.getByLabel('作者', { exact: true }).fill('机构甲');
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await expect(editor.getByLabel('作者', { exact: true })).toHaveValue('机构甲');
    await editor.getByRole('button', { name: '添加条件', exact: true }).click();
    await editor
      .getByRole('combobox', { name: '字段', exact: true })
      .nth(1)
      .selectOption('issuedYear');
    await editor.getByRole('combobox', { name: '条件', exact: true }).nth(1).selectOption('gte');
    await editor.getByLabel('可识别发表年', { exact: true }).fill('2022');
    await editor.getByRole('combobox', { name: '排序字段', exact: true }).selectOption('title');
    await editor.getByRole('combobox', { name: '排序方向', exact: true }).selectOption('asc');
    const applyStarted = performance.now();
    await editor.getByRole('button', { name: '应用查询', exact: true }).click();
    await expectPage(25);
    const appliedMs = performance.now() - applyStarted;
    expect(appliedMs).toBeLessThan(1000);
    await info.attach('search-response', {
      body: JSON.stringify({ sample: 32, appliedMs, thresholdMs: 1000 }),
      contentType: 'application/json',
    });
    await expect(rows.first()).toHaveAccessibleName(`查看题录 ${prefix}-00`);
    await expect(rows.first()).toHaveAttribute('aria-selected', 'true');
    await expect
      .poll(() => publications.at(-1)?.catalogSelection?.range)
      .toMatchObject({
        kind: 'structured',
        definition: {
          where: {
            kind: 'all',
            conditions: [
              { field: 'author', value: '机构甲' },
              { field: 'issuedYear', value: 2022 },
            ],
          },
          sort: { field: 'title', direction: 'asc' },
        },
      });
    await expect.poll(() => publications.at(-1)?.catalogSelection?.items.length).toBe(1);
    const applied = publications.at(-1)?.catalogSelection?.range;
    assert(applied && 'kind' in applied);
    await editor.getByLabel('可识别发表年', { exact: true }).fill('2025');
    await expect(panel.getByRole('button', { name: '下一页题录', exact: true })).toBeEnabled();
    await expect.poll(() => publications.at(-1)?.catalogSelection?.range).toEqual(applied);
    await editor.getByLabel('可识别发表年', { exact: true }).fill('2022');
    await panel.getByRole('button', { name: '下一页题录', exact: true }).click();
    await expectPage(5);
    await editor.getByRole('combobox', { name: '排序方向', exact: true }).selectOption('desc');
    await editor.getByRole('button', { name: '应用查询', exact: true }).click();
    await expectPage(25);
    await expect(rows.first()).toHaveAccessibleName(`查看题录 ${prefix}-29`);
    const name = `近期机构研究 ${prefix}`;
    await search.getByLabel('搜索名称', { exact: true }).fill(name);
    await armRpcGate(uiPage, 'library.saveSearch', '', true);
    await search.getByRole('button', { name: '保存为新搜索', exact: true }).click();
    await expect
      .poll(async () =>
        (await client.call('library.savedSearches', { libraryId })).searches.some(
          (s) => s.name === name,
        ),
      )
      .toBe(true);
    await search.getByLabel('搜索名称', { exact: true }).fill('下一份搜索草稿');
    await releaseRpcGate(uiPage, true);
    await search.getByRole('button', { name: '核查搜索保存结果', exact: true }).click();
    await expect(search.getByRole('button', { name: '核查搜索保存结果', exact: true })).toHaveCount(
      0,
    );
    await expect(search.getByLabel('搜索名称', { exact: true })).toHaveValue('下一份搜索草稿');
    await panel.getByRole('button', { name: `打开保存搜索 ${name}`, exact: true }).click();
    await expect(search.getByLabel('搜索名称', { exact: true })).toHaveValue(name);
    const saved = (await client.call('library.savedSearches', { libraryId })).searches.find(
      (s) => s.name === name,
    );
    assert(saved);
    await armRpcGate(uiPage, 'library.savedSearch', '', true);
    await panel.getByRole('button', { name: `打开保存搜索 ${name}`, exact: true }).click();
    await panel.getByRole('button', { name: '全部题录', exact: true }).click();
    await releaseRpcGate(uiPage);
    await expect(panel.getByLabel('查找题录', { exact: true })).toBeEnabled();
    await panel.getByRole('button', { name: `打开保存搜索 ${name}`, exact: true }).click();
    await expect(panel.getByLabel('查找题录', { exact: true })).toBeDisabled();
    await armRpcGate(uiPage, 'library.saveSearch', '', true);
    await search.getByLabel('搜索名称', { exact: true }).fill(`${name}更名`);
    await search.getByRole('button', { name: '保存搜索更正', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await client.call('library.savedSearch', { libraryId, searchId: saved.id })).revision,
      )
      .toBe(2);
    await search.getByLabel('搜索名称', { exact: true }).fill(name);
    await releaseRpcGate(uiPage);
    await expect(search.getByRole('button', { name: '保存搜索更正', exact: true })).toBeEnabled();
    await search.getByRole('button', { name: '保存搜索更正', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await client.call('library.savedSearch', { libraryId, searchId: saved.id })).revision,
      )
      .toBe(3);
    await expect(search.getByRole('button', { name: '保存搜索更正', exact: true })).toBeEnabled();
    const record = await client.call('library.savedSearch', { libraryId, searchId: saved.id });
    await client.call('library.saveSearch', {
      libraryId,
      requestId: randomUUID(),
      searchId: saved.id,
      expectedRevision: record.revision,
      name: `${name}外部更正`,
      definition: record.definition,
    });
    await search.getByRole('button', { name: '保存搜索更正', exact: true }).click();
    await expect(search.getByRole('alert').first()).toBeVisible();
    await expect(search.getByLabel('搜索名称', { exact: true })).toHaveValue(name);
    await panel.getByRole('button', { name: `打开保存搜索 ${name}外部更正`, exact: true }).click();
    const newer = await client.call('library.ingest', {
      batchId: randomUUID(),
      origin: 'search-ui-new',
      version: 'published',
      json: JSON.stringify([
        {
          title: `${prefix}-new`,
          author: [{ literal: '机构甲' }],
          issued: { 'date-parts': [[2025]] },
        },
      ]),
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: newer.id })).batch.state)
      .toBe('completed');
    await expect(rows.first()).toHaveAccessibleName(`查看题录 ${prefix}-new`);
    await client.shutdown();
    client.dispose();
    await expect.poll(async () => (await runKernel(directory, 'status')).state).toBe('stopped');
    const ready = await owner.bootstrap('ensure');
    assert(ready.state === 'running');
    client = createKernelClient(ready.endpoint);
    await client.connect();
    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await panel.getByRole('button', { name: `打开保存搜索 ${name}外部更正`, exact: true }).click();
    await expect(rows.first()).toHaveAccessibleName(`查看题录 ${prefix}-new`);
    await expect(uiPage.getByRole('textbox', { name: '研究指令' })).toHaveValue('保留会话草稿');
    await search.getByLabel('搜索名称', { exact: true }).fill('切项目保留草稿');
    const project = info.outputPath('new-project');
    await mkdir(project, { recursive: true });
    await addProject(uiPage, project);
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await expect(search.getByLabel('搜索名称', { exact: true })).toHaveValue('切项目保留草稿');
    await search.getByRole('button', { name: '删除保存搜索', exact: true }).click();
    await search.getByRole('button', { name: '确认删除保存搜索', exact: true }).click();
    await expect(
      panel.getByRole('button', { name: `打开保存搜索 ${name}外部更正`, exact: true }),
    ).toHaveCount(0);
    await expect
      .poll(async () =>
        (await client.call('library.savedSearches', { libraryId })).searches.some(
          (s) => s.id === saved.id,
        ),
      )
      .toBe(false);
    await expect(rows.first()).toHaveAccessibleName(`查看题录 ${prefix}-new`);
    await info.attach('structured-context', {
      body: JSON.stringify(publications.filter((s) => s.catalogSelection).at(-1)),
      contentType: 'application/json',
    });
    await search.evaluate((element) => element.scrollTo({ top: 0 }));
    await editor.getByLabel('题名或 DOI', { exact: true }).focus();
    await expect(editor.getByLabel('题名或 DOI', { exact: true })).toBeFocused();
    await uiPage.screenshot({ path: info.outputPath('search-light.png'), fullPage: true });
    await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await expect(uiPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    await uiPage.screenshot({ path: info.outputPath('search-dark.png'), fullPage: true });
    await uiPage.setViewportSize({ width: 920, height: 760 });
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await expect(editor).not.toBeVisible();
    await uiPage.getByRole('button', { name: '折叠左区', exact: true }).click();
    await uiPage.screenshot({ path: info.outputPath('search-narrow.png'), fullPage: true });
  } finally {
    client.dispose();
    await owner.dispose();
  }
});
