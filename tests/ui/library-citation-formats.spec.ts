import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { Locator } from '@playwright/test';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { authorDateStyle, citationBibtex, numericStyle } from '../bibliography-fixture.js';
import { runningKernel } from '../kernel-fixture.js';
import { createSession, expect, test } from './fixture.js';
import { rendererOrigin, rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

test('library citation UI uses real format import, explicit styles and safe output', async ({
  uiPage,
  downloadFile,
}, info) => {
  test.setTimeout(180_000);
  await installRpcGate(uiPage);
  const suffix = randomUUID().slice(0, 8);
  const title = `中文科研方法𠮷-${suffix}`;
  const importedKey = `Zhang2024${suffix}`;
  const explicitKey = `Exact${suffix}${'LongFormalKey'.repeat(8)}A  - B`;
  const doi = `10.1234/methods-${suffix}`;
  const bibtex = citationBibtex
    .replaceAll('Zhang2024', importedKey)
    .replace('中文科研方法', title)
    .replace('10.1234/methods', doi);
  const authorDatePath = info.outputPath('author-date.csl');
  const numericPath = info.outputPath('numeric.csl');
  const invalidPath = info.outputPath('invalid.csl');
  const citationDownload = info.outputPath('numeric-citation.txt');
  const bibliographyDownload = info.outputPath('author-date-bibliography.txt');
  const risDownload = info.outputPath('references.ris');
  await Promise.all([
    writeFile(authorDatePath, authorDateStyle),
    writeFile(numericPath, numericStyle),
    writeFile(invalidPath, '<invalid/>'),
  ]);

  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    await client.connect();
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const libraryId = (await client.call('library.status', {})).id;
    await uiPage.goto(rendererUrl);
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await createSession(uiPage);
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    if (info.project.name === 'ui-browser')
      await uiPage.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
        origin: rendererOrigin,
      });

    const panel = uiPage.getByRole('region', { name: '文献库', exact: true });
    await panel.getByRole('button', { name: '文献库管理', exact: true }).click();
    await panel.getByText('CSL JSON 导入', { exact: true }).click();
    await panel.getByLabel('书目输入格式', { exact: true }).selectOption('bibtex');
    await panel.getByLabel('选择 BibTeX 文件', { exact: true }).setInputFiles({
      name: 'citation.bib',
      mimeType: 'application/x-bibtex',
      buffer: Buffer.from(bibtex),
    });
    await expect(panel.getByLabel('BibTeX 文本', { exact: true })).toHaveValue(
      new RegExp(importedKey),
    );
    await panel.getByRole('button', { name: '导入批次', exact: true }).click();
    await expect(panel.getByRole('status', { name: '批次进度' })).toContainText('已处理 1/1');
    await expect(panel.getByRole('status', { name: '批次进度' })).toContainText('失败 0');
    await panel.getByRole('button', { name: '文献库管理', exact: true }).click();
    await expect(panel.getByRole('button', { name: '文献库管理', exact: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    await expect
      .poll(async () => (await client.call('library.list', { query: title })).sources.length)
      .toBe(1);
    const source = (await client.call('library.list', { query: title })).sources[0];
    if (!source) throw new Error('Missing imported bibliography source');
    expect(source.metadata).toMatchObject({
      title,
      DOI: doi,
      issued: { 'date-parts': [[2024, 3, 12]] },
      author: [
        { family: '张', given: '明' },
        { family: 'Smith', given: 'Ada' },
      ],
    });
    await expect
      .poll(
        async () =>
          (await client.call('library.record', { libraryId, sourceId: source.id })).citationKey,
      )
      .toEqual({ value: importedKey, pinned: false });

    await panel.getByLabel('查找题录', { exact: true }).fill(title);
    await panel.getByRole('option', { name: `查看题录 ${title}`, exact: true }).click();
    const citationTrigger = panel.getByRole('button', { name: '引用与导出', exact: true });
    await citationTrigger.click();
    const dialog = uiPage.getByRole('dialog', { name: '引用与导出', exact: true });
    const key = dialog.getByLabel('正式引用键', { exact: true });
    await expect(key).toHaveValue(importedKey);
    await key.fill(explicitKey);
    await dialog.getByRole('button', { name: '保存正式引用键', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await client.call('library.record', { libraryId, sourceId: source.id })).citationKey,
      )
      .toEqual({ value: explicitKey, pinned: true });
    await expect(dialog.getByText(`当前键：${explicitKey}`, { exact: true })).toBeVisible();
    const keyBox = await dialog.getByText(`当前键：${explicitKey}`, { exact: true }).boundingBox();
    const dialogBox = await dialog.boundingBox();
    expect(keyBox?.width ?? Infinity).toBeLessThanOrEqual(dialogBox?.width ?? 0);

    await dialog.getByLabel('输出用途', { exact: true }).selectOption('ris');
    await dialog.getByRole('button', { name: '生成引用或书目', exact: true }).click();
    const risOutput = dialog.getByLabel('引用与导出输出', { exact: true });
    await expect(risOutput).toHaveValue(/TY {2}- JOUR/u);
    const ris = await risOutput.inputValue();
    expect(ris.split(/\r?\n/u)).toContain(`ID  - ${explicitKey}`);
    await downloadFile(
      () => dialog.getByRole('button', { name: '下载输出', exact: true }).click(),
      risDownload,
    );
    const downloaded = await readFile(risDownload);
    expect(downloaded).toEqual(Buffer.from(ris, 'utf8'));
    const parsed = spawnSync(
      'quarto',
      ['pandoc', '--from', 'ris', '--to', 'csljson', '--sandbox', risDownload],
      { encoding: 'utf8', timeout: 15000, maxBuffer: 1048576 },
    );
    expect(parsed.error).toBeUndefined();
    expect(parsed.signal).toBeNull();
    expect(parsed.status, parsed.stderr).toBe(0);
    expect(JSON.parse(parsed.stdout)).toEqual([
      expect.objectContaining({
        id: explicitKey,
        title,
        author: [
          { family: '张', given: '明' },
          { family: 'Smith', given: 'Ada' },
        ],
        DOI: doi,
        issued: { 'date-parts': [[2024]] },
      }),
    ]);
    const warnings = dialog.getByRole('region', { name: '格式警告', exact: true });
    await expect(warnings).toContainText(/Pandoc/u);
    await expect(warnings).toContainText(/issued/u);
    expect(await warnings.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await uiPage.screenshot({ path: info.outputPath('ris-export.png') });
    expect((await client.call('library.get', { sourceId: source.id })).metadata.issued).toEqual({
      'date-parts': [[2024, 3, 12]],
    });
    await dialog.getByLabel('输出用途', { exact: true }).selectOption('citation');
    await expect(risOutput).toHaveCount(0);

    const language = dialog.getByLabel('引用语言', { exact: true });
    await language.fill('zh-CN');
    await dialog.getByLabel('选择 CSL 样式文件', { exact: true }).setInputFiles(authorDatePath);

    await armRpcGate(uiPage, 'library.format');
    await dialog.getByRole('button', { name: '生成引用或书目', exact: true }).click();
    await dialog.getByLabel('选择 CSL 样式文件', { exact: true }).setInputFiles(numericPath);
    await releaseRpcGate(uiPage);
    await expect(dialog.getByRole('button', { name: '生成引用或书目', exact: true })).toBeEnabled();
    await expect(dialog.getByLabel('引用与导出输出', { exact: true })).toHaveCount(0);

    await dialog.getByRole('button', { name: '生成引用或书目', exact: true }).click();
    const citation = dialog.getByLabel('引用与导出输出', { exact: true });
    await expect(citation).toHaveValue('[1]');
    const numeric = await citation.inputValue();
    await dialog.getByRole('button', { name: '复制纯文本', exact: true }).click();
    await expect.poll(() => uiPage.evaluate(() => navigator.clipboard.readText())).toBe(numeric);
    await downloadFile(
      () => dialog.getByRole('button', { name: '下载输出', exact: true }).click(),
      citationDownload,
    );
    expect(await readFile(citationDownload, 'utf8')).toBe(numeric);

    await dialog.getByLabel('选择 CSL 样式文件', { exact: true }).setInputFiles(authorDatePath);
    await expect(citation).toHaveCount(0);
    await dialog.getByRole('button', { name: '生成引用或书目', exact: true }).click();
    await expect(citation).toHaveValue(/2024/u);
    await expect(citation).toHaveValue(/张/u);
    await expect(citation).not.toHaveValue(new RegExp(title));

    await dialog.getByLabel('输出用途', { exact: true }).selectOption('bibliography');
    await expect(citation).toHaveCount(0);
    await dialog.getByRole('button', { name: '生成引用或书目', exact: true }).click();
    await expect(citation).toHaveValue(new RegExp(title));
    await expect(citation).toHaveValue(/2024/u);
    const bibliography = await citation.inputValue();
    await dialog.getByRole('button', { name: '复制纯文本', exact: true }).click();
    await expect
      .poll(() => uiPage.evaluate(() => navigator.clipboard.readText()))
      .toBe(bibliography);
    await downloadFile(
      () => dialog.getByRole('button', { name: '下载输出', exact: true }).click(),
      bibliographyDownload,
    );
    expect(await readFile(bibliographyDownload, 'utf8')).toBe(bibliography);

    await uiPage.screenshot({ path: info.outputPath('citation-output-light.png') });
    await uiPage.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(citationTrigger).toBeFocused();
    await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await expect(uiPage.locator('[data-workbench-shell]')).toHaveAttribute('data-theme', 'dark');
    await citationTrigger.click();
    await expect(citation).toBeVisible();
    await dialog.getByRole('button', { name: '下载输出', exact: true }).scrollIntoViewIfNeeded();
    await uiPage.screenshot({ path: info.outputPath('citation-output-dark.png') });
    const viewport = uiPage.viewportSize();
    await uiPage.setViewportSize({ width: 960, height: 600 });
    await dialog.getByRole('button', { name: '下载输出', exact: true }).scrollIntoViewIfNeeded();
    await uiPage.screenshot({ path: info.outputPath('citation-output-narrow.png') });
    await uiPage.keyboard.press('Escape');
    if (viewport) await uiPage.setViewportSize(viewport);
    await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await citationTrigger.click();

    await dialog.getByLabel('选择 CSL 样式文件', { exact: true }).setInputFiles(invalidPath);
    await dialog.getByRole('button', { name: '生成引用或书目', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await client.call('library.grant', {
      read: false,
      write: false,
      send: false,
      autoBackup: false,
    });
    await expect(dialog.getByText('需先授权库读取。', { exact: true })).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: '生成引用或书目', exact: true }),
    ).toBeDisabled();
  } finally {
    client.dispose();
  }
});

test('unknown citation key submission survives tab remount and stays on its source', async ({
  uiPage,
}) => {
  test.setTimeout(180_000);
  await installRpcGate(uiPage);
  const suffix = randomUUID().slice(0, 8);
  const firstTitle = `待核查键甲-${suffix}`;
  const secondTitle = `待核查键乙-${suffix}`;
  const firstKey = `Pending${suffix}One`;
  const secondKey = `Pending${suffix}Two`;
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    await client.connect();
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const libraryId = (await client.call('library.status', {})).id;
    const batch = await client.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify([{ title: firstTitle }, { title: secondTitle }]),
      version: 'published',
      origin: 'citation-key-ui',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    const first = (await client.call('library.list', { query: firstTitle })).sources[0];
    const second = (await client.call('library.list', { query: secondTitle })).sources[0];
    if (!first || !second) throw new Error('Missing key authority fixtures');

    await uiPage.goto(rendererUrl);
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await createSession(uiPage);
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    const panel = uiPage.getByRole('region', { name: '文献库', exact: true });
    const select = async (title: string) => {
      await panel.getByLabel('查找题录', { exact: true }).fill(title);
      await panel.getByRole('option', { name: `查看题录 ${title}`, exact: true }).click();
    };
    const openActions = async () => {
      await panel.getByRole('button', { name: '引用与导出', exact: true }).click();
      const dialog = uiPage.getByRole('dialog', { name: '引用与导出', exact: true });
      await expect(dialog).toBeVisible();
      return dialog;
    };
    const closeActions = async (dialog: Locator) => {
      await uiPage.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    };

    await select(firstTitle);
    let dialog = await openActions();
    const key = dialog.getByLabel('正式引用键', { exact: true });
    await expect(key).toHaveValue('');
    await armRpcGate(uiPage, 'library.commitRecords');
    await key.fill(firstKey);
    await dialog.getByRole('button', { name: '保存正式引用键', exact: true }).click();
    await expect(dialog.getByRole('button', { name: '核查原键提交', exact: true })).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: '保存正式引用键', exact: true }),
    ).toBeDisabled();

    await closeActions(dialog);
    await uiPage.getByRole('button', { name: '关闭 文献库', exact: true }).click();
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await select(firstTitle);
    dialog = await openActions();
    await expect(dialog.getByRole('button', { name: '核查原键提交', exact: true })).toBeEnabled();
    await expect(
      dialog.getByRole('button', { name: '保存正式引用键', exact: true }),
    ).toBeDisabled();

    await releaseRpcGate(uiPage);
    await expect
      .poll(
        async () =>
          (await client.call('library.record', { libraryId, sourceId: first.id })).citationKey,
      )
      .toEqual({ value: firstKey, pinned: true });
    await expect(dialog.getByRole('button', { name: '核查原键提交', exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('正式引用键', { exact: true })).toBeEnabled();
    await expect(dialog.getByLabel('正式引用键', { exact: true })).toHaveValue(firstKey);
    await expect(dialog.getByRole('button', { name: '核查原键提交', exact: true })).toHaveCount(0);
    await dialog.getByLabel('正式引用键', { exact: true }).fill(secondKey);
    await armRpcGate(uiPage, 'library.commitRecords');
    await dialog.getByRole('button', { name: '保存正式引用键', exact: true }).click();
    await expect(dialog.getByRole('button', { name: '核查原键提交', exact: true })).toBeVisible();

    await closeActions(dialog);
    await select(secondTitle);
    dialog = await openActions();
    await expect(dialog.getByText('当前题录没有正式引用键。', { exact: true })).toBeVisible();
    await releaseRpcGate(uiPage);
    await expect
      .poll(
        async () =>
          (await client.call('library.record', { libraryId, sourceId: first.id })).citationKey,
      )
      .toEqual({ value: secondKey, pinned: true });
    await expect(dialog.getByText('正式引用键已保存。', { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '核查原键提交', exact: true })).toHaveCount(0);
    expect(
      (await client.call('library.record', { libraryId, sourceId: second.id })).citationKey,
    ).toBeNull();
  } finally {
    client.dispose();
  }
});
