import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createDevelopmentKernel } from '../../apps/kernel/dist/bootstrap.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { runKernel, runningKernel } from '../kernel-fixture.js';
import { addProject, createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

test('fulltext prepares, pages and opens real materials while drafts and unknown tasks remain isolated', async ({
  uiPage,
}, info) => {
  test.setTimeout(180000);
  await installRpcGate(uiPage);
  const directory = process.env.SCHOOLOOM_UI_DATA_DIR as string;
  const owner = createDevelopmentKernel({ dataDirectory: directory });
  const client = createKernelClient(await runningKernel(directory));
  try {
    await client.connect();
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const libraryId = (await client.call('library.status', {})).id;
    const title = `正文样本-${randomUUID().slice(0, 8)}`;
    const keyword = `中文${title}`;
    const previousReady = (
      await client.call('library.fulltextStatus', { libraryId, kinds: ['note', 'attachment'] })
    ).coverage.counts.ready;
    for (let i = 0; i < 27; i++)
      await client.call('library.createNote', {
        libraryId,
        noteId: randomUUID(),
        title: `${title}-${i}`,
        content: `${keyword} 原始片段 ${i} Café`,
      });
    const htmlPath = join(directory, `${title}.html`);
    await writeFile(htmlPath, `<h1>共同来源</h1><p>${keyword} HTML真实材料</p>`);
    const batch = await client.call('library.importFiles', {
      batchId: randomUUID(),
      paths: [htmlPath],
      purpose: '正文',
      version: 'unspecified',
      origin: 'fulltext-ui',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    await uiPage.goto(rendererUrl);
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await createSession(uiPage);
    const instruction = uiPage.getByRole('textbox', { name: '研究指令' });
    await instruction.fill('正文检索期间保留草稿');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    const library = uiPage.getByRole('region', { name: '文献库', exact: true });
    await library.getByRole('button', { name: '正文查找', exact: true }).click();
    const panel = library.getByRole('region', { name: '正文搜索', exact: true });
    const text = panel.getByRole('searchbox', { name: '正文片段', exact: true });
    await text.fill(keyword);
    await panel.getByRole('button', { name: '查找正文', exact: true }).click();
    await expect(
      panel
        .getByRole('region', { name: '正文查找结果' })
        .getByRole('button', { name: /^打开笔记 / }),
    ).toHaveCount(0);
    await armRpcGate(uiPage, 'library.prepareFulltext', '', true);
    await panel.getByRole('button', { name: '准备正文搜索', exact: true }).click();
    await expect
      .poll(
        async () =>
          (
            await client.call('library.fulltextStatus', {
              libraryId,
              kinds: ['note', 'attachment'],
            })
          ).coverage.counts.ready,
        { timeout: 45000 },
      )
      .toBe(previousReady + 28);
    await releaseRpcGate(uiPage, true, 'outcomeUnknown');
    await panel
      .getByRole('button', { name: /^核查(正文准备结果|索引任务)$/ })
      .first()
      .click();
    await panel.getByRole('button', { name: '查找正文', exact: true }).click();
    const results = panel.getByRole('region', { name: '正文查找结果', exact: true });
    await expect(results.getByRole('button', { name: /^打开笔记 / }).first()).toBeVisible();
    const t = performance.now();
    await panel.getByRole('button', { name: '正文结果下一页', exact: true }).click();
    await expect(results.getByRole('button', { name: /^打开笔记 / }).first()).toBeVisible();
    expect(performance.now() - t).toBeLessThan(1000);
    await panel.getByRole('button', { name: '正文结果上一页', exact: true }).click();
    const open = results.getByRole('button', { name: /^打开笔记 / }).first();
    const name = (await open.getAttribute('aria-label'))?.replace('打开笔记 ', '');
    assertName(name);
    await open.click();
    await expect(
      uiPage.getByRole('textbox', { name: `文件内容 ${name}.md`, exact: true }),
    ).toBeVisible();
    await expect(instruction).toHaveValue('正文检索期间保留草稿');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await text.fill('未应用新草稿');
    await library.getByRole('button', { name: '题录查找', exact: true }).click();
    await library.getByRole('button', { name: '正文查找', exact: true }).click();
    await expect(text).toHaveValue('未应用新草稿');
    await text.fill('HTML真实');
    await panel.getByRole('button', { name: '查找正文', exact: true }).click();
    await expect(results).toContainText('HTML真实材料');
    const attachment = results.getByRole('button', { name: /^打开附件 / }).first();
    await attachment.click();
    await expect(uiPage.getByRole('article', { name: '文档正文' })).toContainText('HTML真实材料');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await panel.getByRole('button', { name: '重建正文索引', exact: true }).click();
    await panel.getByRole('button', { name: '取消正文索引任务', exact: true }).click();
    await expect(panel.getByRole('region', { name: '正文索引任务', exact: true })).toContainText(
      '已取消',
      { timeout: 15000 },
    );
    await panel.getByRole('button', { name: '准备正文搜索', exact: true }).click();
    await expect(panel.getByRole('region', { name: '正文索引任务', exact: true })).toContainText(
      '本次任务已完成',
      { timeout: 30000 },
    );
    await panel.getByRole('button', { name: '查找正文', exact: true }).click();
    await expect(results).toContainText('HTML真实材料');
    await results.scrollIntoViewIfNeeded();
    await uiPage.screenshot({ path: info.outputPath('fulltext-light.png'), fullPage: true });
    await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await expect(uiPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    await uiPage.screenshot({ path: info.outputPath('fulltext-dark.png'), fullPage: true });
    await uiPage.setViewportSize({ width: 900, height: 700 });
    await uiPage.getByRole('button', { name: '折叠左区', exact: true }).click();
    await results.scrollIntoViewIfNeeded();
    await text.focus();
    await expect(text).toBeFocused();
    await uiPage.screenshot({ path: info.outputPath('fulltext-narrow.png'), fullPage: true });
    await uiPage.setViewportSize({ width: 1280, height: 800 });
    await client.shutdown();
    client.dispose();
    await expect
      .poll(async () => (await runKernel(directory, 'status')).state, { timeout: 30000 })
      .toBe('stopped');
    await expect
      .poll(async () => (await owner.bootstrap('ensure')).state, { timeout: 30000 })
      .toBe('running');
    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await expect(text).toHaveValue('HTML真实');
    await expect(instruction).toHaveValue('正文检索期间保留草稿');
    const expand = uiPage.getByRole('button', { name: '展开左区', exact: true });
    if (await expand.isVisible()) await expand.click();
    const projectName = `${title}-project`;
    const project = info.outputPath(projectName);
    await mkdir(project, { recursive: true });
    await addProject(uiPage, project);
    await createSession(uiPage, projectName);
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await expect(text).toHaveValue('HTML真实');
    await expect(instruction).toHaveValue('');
  } finally {
    client.dispose();
    await owner.dispose();
  }
});
function assertName(value: string | undefined): asserts value is string {
  if (!value) throw new Error('missing note label');
}
