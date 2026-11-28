import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createDevelopmentKernel } from '../../apps/kernel/dist/bootstrap.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import type { ContextItem } from '../../packages/protocol/dist/index.js';
import { runKernel, runningKernel } from '../kernel-fixture.js';
import { addProject, createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

async function storedContextItems(page: Page): Promise<ContextItem[]> {
  return await page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key, value]) => key.endsWith('|context-items') && value)
      .flatMap(([, value]) => JSON.parse(value) as ContextItem[]),
  );
}

test('fulltext attaches real materials to the shared draft while drafts and unknown tasks remain isolated', async ({
  uiPage,
}, info) => {
  test.setTimeout(240000);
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
    const previousCoverage = (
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
    const attachKeyword = `附加样本${title}`;
    const multiTitle = `${title}-多片`;
    const multiNoteId = randomUUID();
    await client.call('library.createNote', {
      libraryId,
      noteId: multiNoteId,
      title: multiTitle,
      content: `${attachKeyword} ${'香'.repeat(2000)} ${attachKeyword}`,
    });
    const sameTitle = `${title}-同名`;
    const sameNoteIds: string[] = [randomUUID(), randomUUID()];
    for (const noteId of sameNoteIds)
      await client.call('library.createNote', {
        libraryId,
        noteId,
        title: sameTitle,
        content: `${attachKeyword} 同名材料`,
      });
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
      .toBeGreaterThanOrEqual(previousCoverage + 31);
    await releaseRpcGate(uiPage, true, 'outcomeUnknown');
    await panel
      .getByRole('button', { name: /^核查(正文准备结果|索引任务)$/ })
      .first()
      .click();
    await panel.getByRole('button', { name: '查找正文', exact: true }).click();
    const results = panel.getByRole('region', { name: '正文查找结果', exact: true });
    await expect(results.getByRole('button', { name: /^打开笔记 / }).first()).toBeVisible();
    const attachHits = await client.call('library.searchFulltext', {
      libraryId,
      definition: { version: 1, text: attachKeyword, kinds: ['note'] },
      limit: 25,
    });
    const attachHitList = attachHits.groups.flatMap((group) => group.hits);
    const multiHits = attachHitList.filter((hit) => hit.objectId === multiNoteId);
    expect(multiHits.length).toBeGreaterThanOrEqual(2);
    const sameHits = attachHitList.filter((hit) => sameNoteIds.includes(hit.objectId));
    expect(sameHits).toHaveLength(2);
    await text.fill(attachKeyword);
    await panel.getByRole('button', { name: '查找正文', exact: true }).click();
    await expect(
      results.getByRole('button', { name: `附加笔记 ${multiTitle}`, exact: true }),
    ).toHaveCount(Math.min(multiHits.length, 3));
    await results
      .getByRole('button', { name: `附加笔记 ${multiTitle}`, exact: true })
      .first()
      .click();
    await expect(
      results.getByRole('button', { name: `已附加笔记 ${multiTitle}`, exact: true }),
    ).toHaveCount(Math.min(multiHits.length, 3));
    await expect(
      results.getByRole('button', { name: `附加笔记 ${sameTitle}`, exact: true }),
    ).toHaveCount(2);
    await results
      .getByRole('button', { name: `附加笔记 ${sameTitle}`, exact: true })
      .first()
      .click();
    await expect(
      results.getByRole('button', { name: `已附加笔记 ${sameTitle}`, exact: true }),
    ).toHaveCount(1);
    await expect(
      results.getByRole('button', { name: `附加笔记 ${sameTitle}`, exact: true }),
    ).toHaveCount(1);
    await results.getByRole('button', { name: `附加笔记 ${sameTitle}`, exact: true }).click();
    await expect(
      results.getByRole('button', { name: `已附加笔记 ${sameTitle}`, exact: true }),
    ).toHaveCount(2);
    await expect(instruction).toHaveValue('正文检索期间保留草稿');
    const attachedItems = await storedContextItems(uiPage);
    expect(attachedItems).toHaveLength(3);
    expect(attachedItems.every((item) => item.kind === 'resource')).toBe(true);
    const multiItem = attachedItems.find(
      (item) => item.ref.source === 'note' && item.ref.noteId === multiNoteId,
    );
    expect(multiItem?.basis).toBe(multiHits[0]?.basis);
    expect(multiItem?.ref).toEqual(multiHits[0]?.ref);
    const sameItems = attachedItems.filter(
      (item) => item.ref.source === 'note' && sameNoteIds.includes(item.ref.noteId),
    );
    expect(sameItems).toHaveLength(2);
    expect(
      new Set(sameItems.map((item) => (item.ref.source === 'note' ? item.ref.noteId : ''))),
    ).toEqual(new Set(sameNoteIds));
    for (const item of sameItems) {
      const noteId = item.ref.source === 'note' ? item.ref.noteId : '';
      expect(item.basis).toBe(sameHits.find((hit) => hit.objectId === noteId)?.basis);
    }
    await text.fill(keyword);
    await panel.getByRole('button', { name: '查找正文', exact: true }).click();
    await expect(results.getByRole('button', { name: /^打开笔记 / }).first()).toBeVisible();
    const t = performance.now();
    await panel.getByRole('button', { name: '正文结果下一页', exact: true }).click();
    await expect(results.getByRole('button', { name: /^打开笔记 / }).first()).toBeVisible();
    expect(performance.now() - t).toBeLessThan(1000);
    await panel.getByRole('button', { name: '正文结果上一页', exact: true }).click();
    const open = results.getByRole('button', { name: /^打开笔记 / }).first();
    const name = (await open.getAttribute('aria-label'))?.replace('打开笔记 ', '');
    assertLabel(name);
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
    const attachmentHits = await client.call('library.searchFulltext', {
      libraryId,
      definition: { version: 1, text: keyword, kinds: ['attachment'] },
      limit: 25,
    });
    const attachmentTitle = `${title}.html`;
    const attachmentOpen = results.getByRole('button', {
      name: `打开附件 ${attachmentTitle}`,
      exact: true,
    });
    await expect(attachmentOpen).toBeVisible();
    const attachmentHit = attachmentHits.groups
      .flatMap((group) => group.hits)
      .find((hit) => hit.title === attachmentTitle);
    expect(attachmentHit).toBeDefined();
    await results.getByRole('button', { name: `附加附件 ${attachmentTitle}`, exact: true }).click();
    await expect(
      results.getByRole('button', { name: `已附加附件 ${attachmentTitle}`, exact: true }),
    ).toBeVisible();
    const withAttachment = await storedContextItems(uiPage);
    expect(withAttachment).toHaveLength(4);
    const attachmentItem = withAttachment.find((item) => item.ref.source === 'library');
    expect(attachmentItem?.basis).toBe(attachmentHit?.basis);
    expect(attachmentItem?.ref).toEqual(attachmentHit?.ref);
    await expect(instruction).toHaveValue('正文检索期间保留草稿');
    await attachmentOpen.click();
    await expect(uiPage.getByRole('article', { name: '文档正文' })).toContainText('HTML真实材料', {
      timeout: 45_000,
    });
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await text.fill(keyword);
    await panel.getByRole('button', { name: '查找正文', exact: true }).click();
    await expect(results.getByRole('button', { name: /^附加笔记 / }).first()).toBeVisible();
    for (let index = 0; index < 12; index++) {
      const attachedNotes = await results.getByRole('button', { name: /^已附加笔记 / }).count();
      await results
        .getByRole('button', { name: /^附加笔记 / })
        .first()
        .click();
      await expect(results.getByRole('button', { name: /^已附加笔记 / })).toHaveCount(
        attachedNotes + 1,
      );
    }
    expect((await storedContextItems(uiPage)).length).toBe(16);
    const overflow = results.getByRole('button', { name: /^附加笔记 / }).first();
    await overflow.click();
    await expect(results.getByRole('button', { name: /^已附加笔记 / })).toHaveCount(12);
    await expect(overflow.locator('xpath=../..').getByRole('alert')).toBeVisible();
    expect((await storedContextItems(uiPage)).length).toBe(16);
    await expect(instruction).toHaveValue('正文检索期间保留草稿');
    const composer = uiPage.getByRole('region', { name: '附加上下文', exact: true });
    await uiPage.getByLabel('查看附加上下文', { exact: true }).click();
    await expect(composer).toContainText('16 个附加项');
    const menu = composer.locator('details.menu');
    await menu.locator('details').first().locator('summary').click();
    await menu.getByRole('button', { name: '移除上下文 1', exact: true }).click();
    await expect(composer).toContainText('15 个附加项');
    await text.click();
    const beforeRetry = await results.getByRole('button', { name: /^已附加笔记 / }).count();
    await results
      .getByRole('button', { name: /^附加笔记 / })
      .first()
      .click();
    await expect(results.getByRole('button', { name: /^已附加笔记 / })).toHaveCount(
      beforeRetry + 1,
    );
    expect((await storedContextItems(uiPage)).length).toBe(16);
    await text.fill('HTML真实');
    await library.getByRole('button', { name: '题录查找', exact: true }).click();
    await library.getByRole('button', { name: '正文查找', exact: true }).click();
    await panel.getByRole('button', { name: '重新读取已保存范围', exact: true }).click();
    await expect(results.getByRole('button', { name: /^已附加笔记 / }).first()).toBeVisible();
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
    await expect(uiPage.locator('[data-workbench-shell]')).toHaveAttribute('data-theme', 'dark');
    await uiPage.screenshot({ path: info.outputPath('fulltext-dark.png'), fullPage: true });
    await uiPage.setViewportSize({ width: 960, height: 700 });
    await uiPage.getByRole('button', { name: '折叠左区', exact: true }).click();
    await text.focus();
    await expect(text).toBeFocused();
    const attachedAttachment = results.getByRole('button', {
      name: `已附加附件 ${attachmentTitle}`,
      exact: true,
    });
    await attachedAttachment.scrollIntoViewIfNeeded();
    await expect(attachedAttachment).toBeInViewport({ ratio: 1 });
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
    await panel.getByRole('button', { name: '重新读取已保存范围', exact: true }).click();
    await expect(
      results.getByRole('button', { name: `已附加附件 ${attachmentTitle}`, exact: true }),
    ).toBeVisible();
    expect((await storedContextItems(uiPage)).length).toBe(16);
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
    await panel.getByRole('button', { name: '查找正文', exact: true }).click();
    await expect(
      results.getByRole('button', { name: `附加附件 ${attachmentTitle}`, exact: true }),
    ).toBeVisible();
    await expect(
      results.getByRole('button', { name: `已附加附件 ${attachmentTitle}`, exact: true }),
    ).toHaveCount(0);
    expect((await storedContextItems(uiPage)).length).toBe(16);
  } finally {
    client.dispose();
    await owner.dispose();
  }
});
function assertLabel(value: string | undefined): asserts value is string {
  if (!value) throw new Error('missing source label');
}
