import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test('the installed panel keeps drafts, explicit actions and result errors in the bound session', async ({
  page,
}, info) => {
  const dir = process.env.SCHOOLOOM_AGENT_UI_FRONTEND;
  if (!dir) throw new Error('Set SCHOOLOOM_AGENT_UI_FRONTEND to the built external consumer.');
  const base = 'https://external-agent-fixture.test';
  await page.route(`${base}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = path === '/' ? 'index.html' : path.slice(1);
    const type = path.endsWith('.css')
      ? 'text/css'
      : path.endsWith('.js')
        ? 'text/javascript'
        : 'text/html';
    await route.fulfill({ contentType: type, body: await readFile(join(dir, file)) });
  });
  await page.setViewportSize({ width: 350, height: 690 });
  await page.goto(base);
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const panel = page.getByRole('region', { name: 'Agent 会话' });
  const input = panel.getByRole('textbox', { name: '研究指令' });
  const send = panel.getByRole('button', { name: '发送指令' });
  await expect(panel).toContainText('暂无消息');
  await click('恢复消息');
  await expect(panel).toContainText('会话 A 的回复');
  await expect(panel.getByRole('img', { name: '失败' })).toBeVisible();
  await expect(panel.getByRole('status')).toContainText('连接已断开');
  await input.fill('A 的离线草稿');
  await expect(send).toBeDisabled();
  await click('查看 report.md');
  await expect(panel.getByRole('alert')).toContainText('无权打开');
  await click('更早消息');
  await expect(panel).toContainText('较早消息');
  await click('切换连接');
  await click('查看 report.md');
  await expect(page.getByLabel('资源视图')).toHaveText('a / report.md');
  await input.press('ControlOrMeta+Enter');
  await expect(page.getByLabel('发送记录')).toHaveText('a / A 的离线草稿');
  await input.fill('A 后续编辑');
  await click('切换会话');
  await expect(panel).toContainText('采用哪份样本？');
  await input.fill('B 的草稿');
  await click('确认 A 的发送');
  await expect(input).toHaveValue('B 的草稿');
  await expect(panel).toContainText('会话 B 的回复');
  await expect(panel.getByRole('button', { name: '查看 report.md' })).toHaveCount(0);
  await input.focus();
  await page.keyboard.press('Tab');
  await expect(send).toBeFocused();
  const host = page.getByRole('textbox', { name: '宿主输入' });
  await host.fill('页面输入');
  await host.press('ControlOrMeta+Enter');
  await expect(page.getByLabel('发送记录')).toHaveText('a / A 的离线草稿');
  await expect(host).toHaveValue('页面输入');
  await click('切换挂载');
  await expect(panel).toHaveCount(0);
  await click('检查监听');
  await expect(page.getByLabel('资源视图')).toHaveText('0');
  await click('切换挂载');
  await expect(input).toHaveValue('B 的草稿');
  await page.screenshot({ path: info.outputPath('light.png') });
  await click('切换主题');
  await page.screenshot({ path: info.outputPath('dark.png') });
  await send.click();
  await expect(page.getByLabel('发送记录')).toHaveText('b / B 的草稿');
  await expect(input).toHaveValue('');
  await click('切换会话');
  await expect(input).toHaveValue('A 后续编辑');
});
