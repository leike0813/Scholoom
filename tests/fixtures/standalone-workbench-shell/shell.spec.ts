import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  _electron,
  test as base,
  type ElectronApplication,
  expect,
  type Page,
} from '@playwright/test';
import { closeDesktop } from '../../desktop-fixture.js';
import { startShellFixtureServer } from './server.js';

const test = base.extend<{ uiHost: 'browser' | 'electron'; shellUrl: string }>({
  uiHost: ['browser', { option: true }],
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructuring fixture dependencies.
  shellUrl: async ({}, use) => {
    const staticRoot = process.env.SCHOOLOOM_SHELL_FRONTEND;
    assert(staticRoot, 'Set SCHOOLOOM_SHELL_FRONTEND to the built out-of-repo consumer.');
    const server = await startShellFixtureServer(staticRoot);
    try {
      await use(server.url);
    } finally {
      await server.close();
    }
  },
});

interface Host {
  window: Page;
  desktop?: ElectronApplication;
}

async function openHost(
  page: Page,
  uiHost: 'browser' | 'electron',
  shellUrl: string,
  profile: string,
): Promise<Host> {
  if (uiHost === 'browser') {
    await page.goto(shellUrl);
    return { window: page };
  }
  const desktop = await _electron.launch({
    args: [
      `--user-data-dir=${profile}`,
      fileURLToPath(new URL('./electron.cjs', import.meta.url)),
      `--scholoom-shell-url=${shellUrl}`,
    ],
  });
  const window = await desktop.firstWindow();
  await window.waitForURL(shellUrl);
  return { window, desktop };
}

async function resize(
  window: Page,
  desktop: ElectronApplication | undefined,
  width: number,
  height: number,
) {
  if (desktop) {
    await desktop.evaluate(
      ({ BrowserWindow }, size) => {
        BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height);
      },
      { width, height },
    );
  } else {
    await window.setViewportSize({ width, height });
  }
  await expect.poll(() => window.evaluate(() => Reflect.get(globalThis, 'innerWidth'))).toBe(width);
}

const instance = (window: Page, label: 'A' | 'B') =>
  window.getByRole('region', { name: `实例 ${label}` });

test('仓外宿主打开文稿、拆分预览、显式合并、保存并重新读回', async ({
  page,
  uiHost,
  shellUrl,
}, info) => {
  test.setTimeout(90_000);
  const host = await openHost(page, uiHost, shellUrl, info.outputPath('electron-profile'));
  try {
    const a = instance(host.window, 'A');
    await expect(a.getByText('还没有打开的文稿')).toBeVisible();
    await a.getByRole('button', { name: '打开文稿' }).click();
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await a.getByRole('button', { name: '打开预览' }).click();
    await expect(a.getByRole('tab', { name: '文稿 A 预览' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await a.getByRole('button', { name: 'Split right' }).click();
    await expect(a.getByRole('region', { name: 'Tab group 2' })).toBeVisible();

    const editor = a.getByRole('textbox', { name: '编辑 文稿 A' });
    await editor.fill('主上下文正文。追加内容。');
    await expect(a.getByRole('article', { name: '预览 文稿 A' })).toHaveText(
      '主上下文正文。追加内容。',
    );

    await a
      .getByRole('region', { name: 'Tab group 2' })
      .getByRole('button', { name: 'Merge into left group' })
      .click();
    await expect(a.getByRole('region', { name: 'Tab group 2' })).toHaveCount(0);
    await expect(a.getByRole('article', { name: '预览 文稿 A' })).toHaveText(
      '主上下文正文。追加内容。',
    );
    await a.getByRole('tab', { name: '文稿 A 编辑' }).click();
    await expect(editor).toHaveValue('主上下文正文。追加内容。');
    await expect(a.getByRole('status', { name: '已保存 文稿 A' })).toHaveText('主上下文正文。');

    await a.getByRole('button', { name: '保存 文稿 A' }).click();
    await expect(a.getByRole('status', { name: '已保存 文稿 A' })).toHaveText(
      '主上下文正文。追加内容。',
    );
    await a.getByRole('button', { name: 'Close 文稿 A 编辑' }).click();
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveCount(0);
    await a.getByRole('button', { name: '打开文稿' }).click();
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(editor).toHaveValue('主上下文正文。追加内容。');
  } finally {
    if (host.desktop) await closeDesktop(host.desktop);
  }
});

test('离开被拒绝时保留原标签与草稿并显示宿主错误', async ({ page, uiHost, shellUrl }, info) => {
  test.setTimeout(90_000);
  const host = await openHost(page, uiHost, shellUrl, info.outputPath('electron-profile'));
  try {
    const a = instance(host.window, 'A');
    await a.getByRole('button', { name: '打开文稿' }).click();
    const editor = a.getByRole('textbox', { name: '编辑 文稿 A' });
    await editor.fill('未同步的修改。');
    await a.getByRole('combobox', { name: '离开闸门' }).selectOption('reject');
    await a.getByRole('button', { name: 'Close 文稿 A 编辑' }).click();
    await expect(a.getByRole('alert')).toContainText('宿主拒绝离开');
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveCount(1);
    await expect(editor).toHaveValue('未同步的修改。');
    await editor.fill('未同步的修改。继续输入。');
    await expect(editor).toHaveValue('未同步的修改。继续输入。');
    await a.getByRole('combobox', { name: '离开闸门' }).selectOption('allow');
    await a.getByRole('button', { name: 'Close 文稿 A 编辑' }).click();
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveCount(0);
  } finally {
    if (host.desktop) await closeDesktop(host.desktop);
  }
});

test('迟到的离开回执不改动新上下文与原布局', async ({ page, uiHost, shellUrl }, info) => {
  test.setTimeout(90_000);
  const host = await openHost(page, uiHost, shellUrl, info.outputPath('electron-profile'));
  try {
    const a = instance(host.window, 'A');
    await a.getByRole('button', { name: '打开文稿' }).click();
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveCount(1);
    await a.getByRole('combobox', { name: '离开闸门' }).selectOption('wait');
    await a.getByRole('button', { name: 'Close 文稿 A 编辑' }).click();
    await a.getByRole('button', { name: '切换上下文' }).click();
    await expect(a.getByRole('status', { name: '当前上下文' })).toHaveText('other');
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(a.getByRole('textbox', { name: '编辑 文稿 A' })).toHaveValue('另一上下文正文。');

    const release = a.getByRole('button', { name: '放行离开' });
    await release.click();
    await expect(release).toBeFocused();
    await a.getByRole('combobox', { name: '离开闸门' }).selectOption('allow');
    await a.getByRole('button', { name: '打开预览' }).click();
    await expect(a.getByRole('tab')).toHaveCount(2);
    await a.getByRole('tab', { name: '文稿 A 编辑' }).click();
    await expect(a.getByRole('textbox', { name: '编辑 文稿 A' })).toHaveValue('另一上下文正文。');

    await a.getByRole('button', { name: '切换上下文' }).click();
    await expect(a.getByRole('status', { name: '当前上下文' })).toHaveText('main');
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveCount(1);
    await expect(a.getByRole('textbox', { name: '编辑 文稿 A' })).toHaveValue('主上下文正文。');
  } finally {
    if (host.desktop) await closeDesktop(host.desktop);
  }
});

test('迟到回执不把焦点抢回壳外输入', async ({ page, uiHost, shellUrl }, info) => {
  test.setTimeout(90_000);
  const host = await openHost(page, uiHost, shellUrl, info.outputPath('electron-profile'));
  try {
    const a = instance(host.window, 'A');
    await a.getByRole('button', { name: '打开文稿' }).click();
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveCount(1);
    await a.getByRole('combobox', { name: '离开闸门' }).selectOption('wait');
    await a.getByRole('button', { name: 'Close 文稿 A 编辑' }).click();
    const outside = host.window.getByRole('textbox', { name: '壳外输入' });
    await outside.click();
    await expect(outside).toBeFocused();
    await host.window.evaluate(() => {
      const release = Array.from(document.querySelectorAll('button')).find(
        (candidate) => candidate.textContent?.trim() === '放行离开',
      );
      if (!(release instanceof HTMLButtonElement)) throw new Error('Missing release control.');
      release.click();
    });
    await expect(outside).toBeFocused();
    await expect(a.getByRole('tab', { name: '文稿 A 编辑' })).toHaveCount(0);
  } finally {
    if (host.desktop) await closeDesktop(host.desktop);
  }
});

test('同页两实例的同名条目、快捷键、焦点、主题与卸载保持隔离', async ({
  page,
  uiHost,
  shellUrl,
}, info) => {
  test.setTimeout(90_000);
  const host = await openHost(page, uiHost, shellUrl, info.outputPath('electron-profile'));
  try {
    const window = host.window;
    const a = instance(window, 'A');
    const b = instance(window, 'B');
    await expect(b.getByRole('tab', { name: '文稿 A 编辑' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await a.getByRole('button', { name: '打开文稿' }).click();
    await a.getByRole('button', { name: '打开预览' }).click();
    await expect(a.getByRole('tab', { name: '文稿 A 预览' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await a.getByRole('tab', { name: '文稿 A 编辑' }).click();
    await expect(b.getByRole('tab', { name: '文稿 A 编辑' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    const toggleA = a.getByRole('button', { name: '侧栏' });
    const toggleB = b.getByRole('button', { name: '侧栏' });
    await expect(toggleA).toHaveAttribute('aria-expanded', 'true');
    await toggleA.click();
    await expect(toggleA).toHaveAttribute('aria-expanded', 'false');
    await expect(toggleA).toBeFocused();
    await expect(toggleB).toHaveAttribute('aria-expanded', 'true');

    await toggleA.click();
    const editorB = b.getByRole('textbox', { name: '编辑 文稿 A' });
    await editorB.click();
    await window.keyboard.press('ControlOrMeta+b');
    await expect(toggleB).toHaveAttribute('aria-expanded', 'false');
    await expect(toggleA).toHaveAttribute('aria-expanded', 'true');

    const outside = window.getByRole('textbox', { name: '壳外输入' });
    await outside.fill('页面自己的输入');
    await outside.press('ControlOrMeta+b');
    await expect(toggleA).toHaveAttribute('aria-expanded', 'true');
    await expect(toggleB).toHaveAttribute('aria-expanded', 'false');

    const statusA = a.getByRole('button', { name: '待同步' });
    const statusB = b.getByRole('button', { name: '待同步' });
    await expect(statusA).toBeVisible();
    await expect(statusB).toBeVisible();
    await statusA.click();
    await expect(a.getByRole('status', { name: '状态激活记录' })).toHaveText('1');
    await expect(b.getByRole('status', { name: '状态激活记录' })).toHaveText('0');

    const themes = await Promise.all(
      [a, b].map((region) =>
        region.locator('[data-workbench-shell]').evaluate((node) => ({
          theme: node.getAttribute('data-theme'),
          background: getComputedStyle(node).backgroundColor,
        })),
      ),
    );
    expect(themes[0]?.theme).toBe('light');
    expect(themes[1]?.theme).toBe('dark');
    expect(themes[0]?.background).not.toBe(themes[1]?.background);

    await window.getByRole('button', { name: '卸载实例 A' }).click();
    await expect(instance(window, 'A')).toHaveCount(0);
    await expect(window.getByRole('button', { name: '待同步' })).toHaveCount(1);
    await statusB.click();
    await expect(b.getByRole('status', { name: '状态激活记录' })).toHaveText('1');
    await editorB.click();
    await window.keyboard.press('ControlOrMeta+b');
    await expect(toggleB).toHaveAttribute('aria-expanded', 'true');
  } finally {
    if (host.desktop) await closeDesktop(host.desktop);
  }
});

test('窄容器与两套主题保存实图', async ({ page, uiHost, shellUrl }, info) => {
  test.setTimeout(90_000);
  const host = await openHost(page, uiHost, shellUrl, info.outputPath('electron-profile'));
  try {
    const window = host.window;
    const a = instance(window, 'A');
    await a.getByRole('button', { name: '打开文稿' }).click();
    await a.getByRole('button', { name: '打开预览' }).click();
    await a.getByRole('button', { name: 'Split right' }).click();
    await expect(a.getByRole('region', { name: 'Tab group 2' })).toBeVisible();
    await window.screenshot({ path: info.outputPath('split-wide.png') });

    await resize(window, host.desktop, 520, 900);
    await a.getByRole('button', { name: '侧栏' }).click();
    await instance(window, 'B').getByRole('button', { name: '侧栏' }).click();
    await expect(a.getByRole('button', { name: '侧栏' })).toHaveAttribute('aria-expanded', 'false');
    await a
      .getByRole('region', { name: 'Tab group 2' })
      .getByRole('button', { name: 'Merge into left group' })
      .click();
    await a.getByRole('tab', { name: '文稿 A 编辑' }).click();
    await window.screenshot({ path: info.outputPath('narrow-themes.png') });
    await info.attach('screenshots', {
      body: 'split-wide.png\nnarrow-themes.png',
      contentType: 'text/plain',
    });
  } finally {
    if (host.desktop) await closeDesktop(host.desktop);
  }
});
