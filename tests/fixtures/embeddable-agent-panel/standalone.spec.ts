import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { _electron, test as base, expect, type Route } from '@playwright/test';
import { closeDesktop } from '../../desktop-fixture.js';

const test = base.extend<{ uiHost: 'browser' | 'electron' }>({
  uiHost: ['browser', { option: true }],
});

test('the installed panel observes the independent managed worker across detach and reconnect', async ({
  page,
  uiHost,
}, info) => {
  test.setTimeout(90_000);
  const module = process.env.SCHOOLOOM_AGENT_UI_NODE;
  const staticRoot = process.env.SCHOOLOOM_AGENT_UI_FRONTEND;
  assert(module && staticRoot);
  const fixture: typeof import('./server.mjs') = await import(pathToFileURL(module).href);
  const port = await fixture.createStandaloneSessionPort({
    projectId: 'embed-fixture',
    stateDirectory: info.outputPath('state'),
    workerEntry: new URL('./worker.mjs', pathToFileURL(module)),
  });
  const server = await fixture.startEmbeddablePanelFixture({ port, staticRoot });
  const desktop =
    uiHost === 'electron'
      ? await _electron.launch({
          args: [
            `--user-data-dir=${info.outputPath('electron-profile')}`,
            fileURLToPath(new URL('./electron.cjs', import.meta.url)),
            `--scholoom-agent-url=${server.url}`,
          ],
        })
      : undefined;
  try {
    const window = desktop ? await desktop.firstWindow() : page;
    await window.setViewportSize({ width: 390, height: 750 });
    if (!desktop) await window.goto(server.url);
    await window.waitForURL(server.url);
    await expect
      .poll(() => window.evaluate(() => Reflect.get(globalThis, 'scholoomAgentPanel')?.transport))
      .toBe(uiHost);
    const panel = window.getByRole('region', { name: 'Agent 会话' });
    const input = panel.getByRole('textbox', { name: '研究指令' });
    const send = panel.getByRole('button', { name: '发送指令' });
    const status = (text: string) => panel.getByRole('status').filter({ hasText: text });
    const host = window.getByRole('textbox', { name: '宿主输入' });
    await host.fill('宿主自己的输入');
    await host.press('ControlOrMeta+Enter');
    expect((await port.snapshot()).messages).toHaveLength(0);
    await host.press('Tab');
    await expect(window.getByRole('button', { name: '卸载面板' })).toBeFocused();
    await window.keyboard.press('Tab');
    await expect(window.getByRole('button', { name: '切换主题' })).toBeFocused();
    await window.keyboard.press('Tab');
    await expect(input).toBeFocused();
    await input.fill('a'.repeat(32_769));
    await send.click();
    await expect(panel.getByRole('alert')).toContainText('过长');
    expect((await port.snapshot()).messages).toHaveLength(0);
    await input.fill('cancel streaming fixture');
    await input.press('ControlOrMeta+Enter');
    await expect(panel.getByRole('article', { name: 'Agent 回复' })).toContainText(
      '已收到取消测试',
      {
        timeout: 25_000,
      },
    );
    await expect(status('执行中')).toBeVisible();
    await input.fill('取消时保留本地草稿');
    await panel.getByRole('button', { name: '取消执行' }).click();
    await expect(status('已取消')).toBeVisible({ timeout: 15_000 });
    const cancelled = await port.snapshot();
    expect(cancelled.run?.state).toBe('cancelled');
    expect(
      cancelled.messages.filter((message) => message.role === 'user').map(({ text }) => text),
    ).toEqual(['cancel streaming fixture']);
    await expect(input).toHaveValue('取消时保留本地草稿');
    await window.screenshot({ path: info.outputPath('light.png') });
    await window.getByRole('button', { name: '切换主题' }).click();
    await window.screenshot({ path: info.outputPath('dark.png') });
    await input.fill('detach running fixture');
    await send.click();
    await expect(status('执行中')).toBeVisible({ timeout: 20_000 });
    await input.fill('卸载前草稿');
    await window.getByRole('button', { name: '卸载面板' }).click();
    await expect(panel).toHaveCount(0);
    await expect
      .poll(async () => (await port.snapshot()).run?.state, { timeout: 25_000 })
      .toBe('completed');
    await window.getByRole('button', { name: '重新挂载面板' }).click();
    await expect(status('执行结束')).toBeVisible();
    await expect(input).toHaveValue('卸载前草稿');
    await expect(panel.getByRole('article', { name: 'Agent 回复' }).last()).toContainText(
      '执行在卸载后继续',
    );
    const events = '**/__agent-panel/events';
    const offline = (route: Route) => route.abort();
    await window.route(events, offline);
    try {
      await server.disconnectObservers();
      await expect(status('连接已断开')).toBeVisible({ timeout: 10_000 });
      await input.fill('断线期间草稿');
      await expect(send).toBeDisabled();
    } finally {
      await window.unroute(events, offline);
    }
    await expect(send).toBeEnabled({ timeout: 15_000 });
    await expect(input).toHaveValue('断线期间草稿');
    const finished = await port.snapshot();
    const ids = finished.messages.filter((item) => item.role === 'user').map((item) => item.id);
    expect(new Set(ids).size).toBe(2);
    await info.attach('execution', {
      body: JSON.stringify({
        sessionId: port.sessionId,
        inputs: ids,
        cancelled: cancelled.run?.id,
        finished: finished.run?.id,
      }),
      contentType: 'application/json',
    });
  } finally {
    if (desktop) await closeDesktop(desktop);
    await server.close();
  }
});
