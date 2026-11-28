import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { runningKernel } from '../kernel-fixture.js';
import { syntheticPdf } from '../pdf-fixture.js';
import { addProject, createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

const ATTACHMENT_BODY = 'Smith 2024 attachment body for the library record.';

/**
 * 库选择器的可访问契约：对话框内含查找输入与当前页题录列表，列表项沿用题录行的可访问名。
 * 打开时查找输入获得焦点；方向键在当前页选题录，回车确认后由编辑器在原位置写入正式标记。
 */
async function chooseLibraryCitation(
  page: Page,
  editor: Locator,
  { title, key, screenshot }: { title: string; key: string; screenshot?: string },
): Promise<void> {
  const dialog = page.getByRole('dialog', { name: '从文献库插入引文', exact: true });
  await expect(dialog).toBeVisible();
  const lookup = dialog.getByRole('searchbox', { name: '查找题录' });
  await expect(lookup).toBeFocused();
  await lookup.fill(title);
  const option = dialog.getByRole('option', { name: title, exact: true });
  await expect(option).toBeVisible();
  if (screenshot) await dialog.screenshot({ path: screenshot });
  await option.press('Enter');
  await expect(editor).toContainText(`[@${key}]`, { timeout: 20000 });
}

async function markerCount(locator: Locator, marker: string): Promise<number> {
  const text = ((await locator.textContent()) ?? '').replace(/\s+/gu, ' ');
  return text.split(marker).length - 1;
}

test('library records insert formal citations into the manuscript and open bound attachments', async ({
  uiPage,
}, info) => {
  test.setTimeout(300000);
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-editor-'));
  const token = randomUUID().slice(0, 8);
  const citationKey = `Smith2024-${token}`;
  const projectName = `citation-${token}`;
  const project = join(root, projectName);
  await mkdir(project, { recursive: true });
  const title = `Smith 2024 Evidence ${token}`;
  const cslId = `csl-smith-2024-${token}`;
  const attachmentName = 'attachment.txt';
  const pdfName = 'attachment.pdf';
  await writeFile(join(root, attachmentName), `${ATTACHMENT_BODY}\n`);
  await writeFile(join(root, pdfName), syntheticPdf());
  const manuscript = [
    '---',
    'title: Library Citation Evidence',
    'bibliography: refs.bib',
    '---',
    '',
    '# Findings {#sec-findings}',
    '',
    'A stable result with $E=mc^2$ and [@sample2026, pp. 10-12].',
    '',
    'Library citation target paragraph.',
    '',
  ].join('\n');
  const bibliography = [
    '@article{sample2026,',
    '  title={Independent Evidence},',
    '  author={Doe, Alex},',
    '  year={2026}',
    '}',
    '',
    `@article{${citationKey},`,
    `  title={${title}},`,
    '  author={Smith, Jane},',
    '  year={2024}',
    '}',
    '',
  ].join('\n');
  await writeFile(join(project, 'main.qmd'), manuscript);
  await writeFile(join(project, 'refs.bib'), bibliography);

  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  await client.connect();
  const errors: string[] = [];
  uiPage.on('pageerror', (error) => errors.push(error.message));
  try {
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const libraryId = (await client.call('library.status', {})).id;
    const batch = await client.call('library.ingest', {
      batchId: randomUUID(),
      version: 'published',
      origin: 'library-editor-integration',
      json: JSON.stringify([
        {
          id: cslId,
          type: 'article-journal',
          title,
          author: [{ family: 'Smith', given: 'Jane' }],
          issued: { 'date-parts': [[2024]] },
        },
      ]),
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    const sourceId = (await client.call('library.batch', { batchId: batch.id })).entries[0]
      ?.sourceId;
    if (!sourceId) throw new Error('题录未建立，无法继续库引文路径');
    const before = await client.call('library.record', { libraryId, sourceId });
    const receipt = await client.call('library.commitRecords', {
      requestId: randomUUID(),
      libraryId,
      changes: [
        {
          sourceId,
          revision: before.revision,
          key: { value: citationKey, pinned: true, intent: 'explicit' },
        },
      ],
    });
    expect(receipt.state).toBe('committed');
    const stored = await client.call('library.record', { libraryId, sourceId });
    expect(stored.citationKey?.value).toBe(citationKey);
    // 正式键与 CSL id 可区分，插入的标记只能来自库记录。
    const catalogued = await client.call('library.get', { sourceId });
    expect(catalogued.metadata.id).toBe(cslId);
    expect(catalogued.metadata.id).not.toBe(citationKey);
    const files = await client.call('library.importFiles', {
      batchId: randomUUID(),
      paths: [join(root, attachmentName), join(root, pdfName)],
      sourceId,
      storage: 'managed',
      purpose: '正文',
      version: 'unspecified',
      origin: 'library-editor-integration',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: files.id })).batch.state)
      .toBe('completed');
    const attachments = await client.call('library.attachments', { sourceId });
    expect(attachments.attachments.map((attachment) => attachment.name)).toContain(attachmentName);

    await installRpcGate(uiPage);
    await uiPage.goto(rendererUrl);
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await addProject(uiPage, project, { mode: 'open' });
    await createSession(uiPage, projectName);
    const instruction = uiPage.getByRole('textbox', { name: '研究指令', exact: true });
    await instruction.fill('保留的研究指令');
    await uiPage.getByRole('treeitem', { name: '打开文件 main.qmd', exact: true }).dblclick();
    const source = uiPage.getByRole('textbox', { name: '文件内容 main.qmd', exact: true });
    await expect(source).toContainText('Library citation target paragraph.');
    await source.click();
    await source.press('ControlOrMeta+End');

    // 源码插入：库选择器给出的正式键写入稿件当前位置。
    await uiPage
      .getByRole('region', { name: '源码编辑器 main.qmd' })
      .getByRole('button', { name: '从文献库插入引文' })
      .click();
    await chooseLibraryCitation(uiPage, source, {
      title,
      key: citationKey,
      screenshot: info.outputPath('library-citation-picker.png'),
    });
    await expect(source).toContainText(`[@${citationKey}]`);
    await uiPage.screenshot({ path: info.outputPath('library-citation-inserted.png') });

    // 一次撤销回到插入前的正文。
    await uiPage
      .getByRole('region', { name: '源码编辑器 main.qmd' })
      .getByRole('button', { name: '撤销', exact: true })
      .click();
    await expect(source).not.toContainText(`[@${citationKey}]`);
    await expect(source).toContainText('Library citation target paragraph.');

    // 显式重插并沿原入口保存，磁盘稿件保留正式标记。
    const shell = uiPage.locator('[data-workbench-shell]');
    const themeToggle = uiPage.getByRole('button', { name: '切换主题', exact: true });
    for (let step = 0; step < 2 && (await shell.getAttribute('data-theme')) !== 'dark'; step++)
      await themeToggle.click();
    await expect(shell).toHaveAttribute('data-theme', 'dark');
    const viewport = await uiPage.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await uiPage.setViewportSize({ width: 1040, height: 720 });
    await uiPage
      .getByRole('region', { name: '源码编辑器 main.qmd' })
      .getByRole('button', { name: '从文献库插入引文' })
      .click();
    await chooseLibraryCitation(uiPage, source, {
      title,
      key: citationKey,
      screenshot: info.outputPath('library-citation-picker-dark-narrow.png'),
    });
    await uiPage.setViewportSize(viewport);
    await uiPage.getByRole('button', { name: '保存文件', exact: true }).first().click();
    await expect
      .poll(() => readFile(join(project, 'main.qmd'), 'utf8'))
      .toContain(`[@${citationKey}]`);

    // 可视插入再切回源码，稿件正文出现第二个正式标记。
    await uiPage.getByRole('button', { name: '可视编辑', exact: true }).click();
    const visual = uiPage.getByRole('region', { name: '可视编辑器', exact: true });
    const prose = visual.locator('.ProseMirror[contenteditable="true"]').first();
    await expect(prose).toContainText('Library citation target paragraph.', { timeout: 60000 });
    await prose.click();
    await prose.press('ControlOrMeta+End');
    await visual.getByRole('button', { name: '从文献库插入引文' }).click();
    await chooseLibraryCitation(uiPage, prose, { title, key: citationKey });
    await uiPage.getByRole('button', { name: '源码', exact: true }).click();
    await expect(source).toContainText(`[@${citationKey}]`);
    await expect.poll(() => markerCount(source, `[@${citationKey}]`)).toBe(2);

    // 从库附件行打开原件并读到已知内容。
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    const panel = uiPage.getByRole('region', { name: '文献库', exact: true });
    await panel.getByLabel('查找题录', { exact: true }).fill(title);
    await panel.getByRole('option', { name: `查看题录 ${title}`, exact: true }).click();
    const expand = uiPage.getByRole('button', { name: '展开右区', exact: true });
    if (await expand.isVisible()) await expand.click();
    await uiPage.getByRole('tab', { name: '文献详情', exact: true }).click();
    const detail = uiPage.getByRole('region', { name: '题录详情', exact: true });
    await detail.getByRole('button', { name: `打开 文本 ${attachmentName}`, exact: true }).click();
    const attachment = uiPage.getByRole('textbox', {
      name: `文件内容 ${attachmentName}`,
      exact: true,
    });
    await expect(attachment).toContainText(ATTACHMENT_BODY);
    await uiPage.screenshot({ path: info.outputPath('library-attachment-open.png') });

    // 回稿：草稿、指令与磁盘稿件保持同一正式键，项目书目未被改动。
    await uiPage.getByRole('tab', { name: 'main.qmd', exact: true }).click();
    await expect(source).toContainText(`[@${citationKey}]`);
    await expect(instruction).toHaveValue('保留的研究指令');
    expect(await readFile(join(project, 'refs.bib'), 'utf8')).toBe(bibliography);
    expect(await readFile(join(project, 'main.qmd'), 'utf8')).toContain(`[@${citationKey}]`);
    expect((await client.call('library.record', { libraryId, sourceId })).citationKey?.value).toBe(
      citationKey,
    );

    await uiPage.getByRole('tab', { name: '文献库', exact: true }).click();
    const pdfButton = detail.getByRole('button', { name: `打开 PDF ${pdfName}`, exact: true });
    await expect(pdfButton).toBeVisible();
    await armRpcGate(uiPage, 'resources.read', '', true);
    await pdfButton.click();
    await expect
      .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
      .toBe(true);
    await client.call('library.grant', {
      read: false,
      write: false,
      send: false,
      autoBackup: false,
    });
    const pdf = uiPage.getByRole('region', { name: `PDF 阅读 ${pdfName}` });
    await expect(
      uiPage.getByRole('alert').filter({ hasText: /原库|读取未授权|尚未授权/u }),
    ).toBeVisible();
    await releaseRpcGate(uiPage);
    await expect(pdf.locator('embedpdf-container')).toHaveCount(0);
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    expect(errors).toEqual([]);
  } finally {
    client.dispose();
  }
});
