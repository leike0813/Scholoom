import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { _electron, chromium, expect, test as fixture } from '@playwright/test';
import { businessSchemas } from '../../../packages/protocol/dist/business.js';

const runFile = promisify(execFile);
const test = fixture.extend<{ host: 'browser' | 'electron' }>({
  host: ['browser', { option: true }],
});

test('packed editor writes to disk and restores the saved manuscript', async ({ host }, info) => {
  const consumer = process.env.SCHOOLOOM_EDITOR_CONSUMER;
  const installation = process.env.SCHOOLOOM_EDITOR_REPORT_INSTALLATION;
  if (installation) test.setTimeout(240_000);
  if (!consumer)
    throw new Error('Set SCHOOLOOM_EDITOR_CONSUMER to the installed fixture directory.');
  const directory = info.outputPath('disk');
  const profile = info.outputPath('electron');
  const port = Number(process.env.SCHOOLOOM_EDITOR_CONSUMER_PORT ?? '6394');
  const origin = `http://127.0.0.1:${port}`;
  const savedMarker = host === 'browser' ? 'FreshBrowserManuscript' : 'FreshElectronManuscript';
  await mkdir(directory, { recursive: true });
  const launchServer = async (reportInstallation?: string) => {
    const processHandle = spawn(
      process.execPath,
      [
        join(consumer, 'server.mjs'),
        directory,
        String(port),
        ...(reportInstallation ? [reportInstallation] : []),
      ],
      {
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    );
    const exited = once(processHandle, 'exit');
    try {
      await Promise.race([
        once(processHandle.stdout, 'data'),
        exited.then(([code]) => {
          throw new Error(`Standalone service exited with ${code}`);
        }),
      ]);
    } catch (error) {
      processHandle.kill('SIGTERM');
      await exited;
      throw error;
    }
    return async () => {
      if (processHandle.exitCode === null) processHandle.kill('SIGTERM');
      const [code] = await exited;
      expect(code).toBe(0);
    };
  };
  const launchPage = async () => {
    if (host === 'electron') {
      const app = await _electron.launch({
        args: [join(consumer, 'electron.cjs'), origin, profile],
      });
      return { page: await app.firstWindow(), close: () => app.close() };
    }
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1120, height: 820 } });
    await page.goto(origin);
    return { page, close: () => browser.close() };
  };
  let stop = await launchServer();
  let view: Awaited<ReturnType<typeof launchPage>> | undefined;
  const failures: unknown[] = [];
  try {
    view = await launchPage();
    const page = view.page;
    const source = page.locator('.cm-content');
    await expect(source).toContainText('SavedFixture');
    await expect(source).not.toContainText(/Fresh(?:Browser|Electron)Manuscript/u);
    await page.getByRole('button', { name: '并排预览' }).click();
    await source.press('Control+End');
    await page.keyboard.insertText('\n\nUniqueDraft');
    await expect(page.locator('.markdown-preview')).toContainText('UniqueDraft');
    await source.press('Control+z');
    await expect(page.locator('.markdown-preview')).not.toContainText('UniqueDraft');
    await source.press('Control+End');
    await page.keyboard.insertText(`\n\n${savedMarker}\n`);
    await page.getByRole('button', { name: '保存文件', exact: true }).first().click();
    await expect
      .poll(async () => readFile(join(directory, 'project/main.qmd'), 'utf8'))
      .toContain(savedMarker);
    await page.getByRole('button', { name: '并排预览' }).click();
    await page.getByRole('button', { name: '可视编辑' }).click();
    await expect(page.locator('.ProseMirror').first()).toContainText(savedMarker, {
      timeout: 45_000,
    });
    await page.screenshot({ path: info.outputPath('light-writing.png') });
    await page.getByRole('button', { name: '切换主题' }).click();
    await page.screenshot({ path: info.outputPath('dark-writing.png') });
    await page.getByRole('button', { name: '完整排版' }).click();
    await expect(page.frameLocator('iframe.render-html').getByText(savedMarker)).toBeVisible({
      timeout: 90_000,
    });
    await page.getByRole('button', { name: '导出文件', exact: true }).click();
    const exportDialog = page.getByRole('dialog', { name: '导出稿件' });
    await exportDialog.getByLabel('导出项目内路径').fill('rewritten.docx');
    await exportDialog.getByRole('button', { name: '生成并导出' }).click();
    await expect(exportDialog.getByText('导出完成')).toBeVisible({ timeout: 90_000 });
    const { stdout: exported } = await runFile('quarto', [
      'pandoc',
      join(directory, 'project/rewritten.docx'),
      '--to',
      'plain',
    ]);
    expect(exported).toContain(savedMarker);
    expect(exported).not.toContain('UniqueDraft');
    await view.close();
    view = undefined;
    await stop();
    stop = await launchServer(installation);
    view = await launchPage();
    await expect(view.page.locator('.cm-content')).toContainText(savedMarker);
    if (host === 'browser') await view.page.setViewportSize({ width: 540, height: 660 });
    await view.page.getByRole('button', { name: '草稿预览' }).click();
    await expect(view.page.locator('.markdown-preview')).toContainText(savedMarker);
    await view.page.screenshot({ path: info.outputPath('reopened-writing.png') });
    await view.page.getByLabel('文稿').selectOption('native.typ');
    const typst = view.page.getByRole('textbox', { name: '文件内容 native.typ' });
    await expect(typst.locator('span').filter({ hasText: /^#set$/u })).toBeVisible();
    await view.page.getByLabel('文稿').selectOption('plain.html');
    const plain = view.page.frameLocator('iframe[title="静态 HTML"]');
    await expect(plain.getByText('StaticFixture')).toBeVisible();
    await expect(plain.getByText('unexpected script')).toHaveCount(0);
    await view.page.getByLabel('文稿').selectOption('report.html');
    await expect(view.page.locator('.cm-content')).toContainText('Report R1');
    await view.page.getByRole('button', { name: '草稿预览' }).click();
    await expect(view.page.getByRole('region', { name: '交互报告 report.html' })).toBeVisible();
    if (!installation) {
      await expect(view.page.getByText('报告执行尚不可用。')).toBeVisible();
      await view.page.getByLabel('文稿').selectOption('main.md');
      const source = view.page.getByRole('textbox', { name: '文件内容 main.md' });
      await expect(source).toContainText('SavedFixture Markdown text.');
      await writeFile(join(directory, 'revoke-source'), 'revoked');
      await view.page.getByRole('button', { name: '刷新资源' }).click();
      await expect(source).toHaveCount(0);
      await expect(
        view.page.getByRole('status').filter({ hasText: '已失去此资源的读取权限' }),
      ).toBeVisible();
    } else {
      const page = view.page;
      const report = page.getByRole('region', { name: '交互报告 report.html' });
      const frame = report.frameLocator('iframe[title="交互报告"]');
      const openWait = { timeout: businessSchemas['resources.reportOpen'].semantics.waitMs };
      const stopWait = { timeout: businessSchemas['resources.reportStop'].semantics.waitMs };
      const opened = () =>
        page.waitForResponse(
          (response) =>
            response.url() === `${origin}/operation` &&
            response.request().postDataJSON()?.[0] === 'resources.reportOpen',
          openWait,
        );
      const displayed = (version: 'R1' | 'R2') =>
        expect(frame.getByRole('heading', { name: `Report ${version}`, exact: true })).toBeVisible(
          openWait,
        );
      await displayed('R1');
      await frame.getByLabel('Filter').fill('missing');
      await expect(frame.getByText('Source row')).toBeHidden();
      await frame.getByLabel('Filter').fill('source');
      await frame.getByRole('button', { name: 'Choose source' }).click();
      await expect(frame.getByText('Selection accepted')).toBeVisible();
      await frame.getByLabel('Note').fill('Original version draft');
      await expect(frame.locator('#draft-state')).toHaveText('Original version draft');
      const source = await readFile(join(directory, 'project/report.html'), 'utf8');
      await page.evaluate(
        async (next) => {
          const run = async (request: unknown[]) => {
            const response = await fetch('/operation', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(request),
            });
            const value = await response.json();
            if (value.error) throw new Error(value.error.message);
            return value.result;
          };
          const old = await run([
            'resources.describe',
            {
              locator: { source: 'project', projectId: 'standalone-project', path: 'report.html' },
            },
          ]);
          await run(['resources.save', { ref: old.ref, basis: old.basis, content: next }]);
        },
        source.replace('Report R1', 'Report R2'),
      );
      await page.getByRole('button', { name: '刷新资源' }).click();
      await displayed('R1');
      await expect(frame.getByLabel('Note')).toHaveValue('Original version draft');
      await report.getByRole('button', { name: '查看新版' }).click();
      await displayed('R2');
      const [restored] = await Promise.all([
        opened(),
        report.getByLabel('保存的报告版本').selectOption({ label: '版本 1' }),
      ]);
      await displayed('R1');
      await expect(frame.getByLabel('Note')).toHaveValue('Original version draft');
      const watchStop = (opened: typeof restored) => {
        const [, binding] = opened.request().postDataJSON();
        return page.waitForResponse((response) => {
          if (response.url() !== `${origin}/operation`) return false;
          const [method, input] = response.request().postDataJSON();
          return (
            method === 'resources.reportStop' &&
            input.viewId === binding.viewId &&
            input.generation === binding.generation
          );
        }, stopWait);
      };
      const [closed] = await Promise.all([
        watchStop(restored),
        page.getByRole('button', { name: 'Close report.html', exact: true }).click(),
      ]);
      const closedView = await closed.json();
      expect(closedView).toMatchObject({ result: { stopConfirmed: true } });
      const [reopened] = await Promise.all([
        opened(),
        page.getByRole('button', { name: '重开文稿', exact: true }).click(),
      ]);
      await displayed('R1');
      await expect(frame.getByLabel('Note')).toHaveValue('Original version draft');
      await page.screenshot({ path: info.outputPath('interactive-report.png') });
      await writeFile(join(directory, 'revoke-source'), 'revoked');
      const [stopped] = await Promise.all([
        watchStop(reopened),
        page.getByRole('button', { name: '刷新资源' }).click(),
      ]);
      await expect(report.locator('iframe[title="交互报告"]')).toHaveCount(0);
      const revokedView = await stopped.json();
      expect(revokedView).toMatchObject({ result: { stopConfirmed: true } });
      await info.attach('report-stops', {
        body: JSON.stringify({ closed: closedView.result, revoked: revokedView.result }),
        contentType: 'application/json',
      });
    }
  } catch (error) {
    failures.push(error);
  }
  await view?.close().catch((error: unknown) => failures.push(error));
  await stop().catch((error: unknown) => failures.push(error));
  if (failures.length) throw failures[0];
});
