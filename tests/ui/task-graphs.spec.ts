import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createKernelClient } from '../../packages/client/dist/index.js';
import type { TaskGraphInputs } from '../../packages/protocol/dist/projects.js';
import { runningKernel } from '../kernel-fixture.js';
import { addProject, createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';

async function openTask(page: Page, root: string) {
  const path = join(root, 'project');
  await mkdir(path, { recursive: true });
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  await client.connect();
  try {
    const project = await client.call('project.open', { path, trust: 'restricted' });
    const taskId = randomUUID();
    const title = `科研图任务-${taskId.slice(0, 8)}`;
    const created = await client.call('tasks.create', {
      projectId: project.id,
      operationId: randomUUID(),
      path: `tasks/${taskId}.task.md`,
      content: `---\n${JSON.stringify({ kind: 'research-task', formatVersion: 1, id: taskId, title, status: 'active' })}\n---\n\n核查已保存的样本条件。\n`,
    });
    assert(created.state === 'complete');
    const read = await client.call('tasks.read', {
      task: { projectId: project.id, taskId, fileId: created.resource.ref.fileId },
    });
    const requests: { method: string; params: Record<string, unknown> }[] = [];
    page.on('websocket', (socket) =>
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(typeof payload === 'string' ? payload : payload.toString());
        if (message.method?.startsWith('tasks.')) requests.push(message);
      }),
    );
    await page.goto(rendererUrl);
    await expect(page.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await addProject(page, path, { trust: 'restricted' });
    await createSession(page, { projectId: project.id });
    await page.getByRole('tab', { name: '任务', exact: true }).click();
    await page.getByRole('option', { name: new RegExp(`^${title} `) }).click();
    const detail = page.getByRole('region', { name: '研究任务详情', exact: true });
    await expect(detail.getByRole('heading', { name: title, exact: true })).toBeVisible();
    return { client, project, read, title, detail, requests };
  } catch (error) {
    client.dispose();
    throw error;
  }
}

test('task details preserve entry drafts and appended context without launching a research graph in both hosts', async ({
  uiPage,
}, info) => {
  const f = await openTask(uiPage, info.outputPath('i1'));
  try {
    const instruction = uiPage.getByRole('textbox', { name: '研究指令', exact: true });
    await instruction.fill('保留本会话未发送要求');
    await f.detail.getByRole('button', { name: '编辑入口', exact: true }).click();
    const editor = uiPage.getByRole('textbox', { name: `文件内容 ${f.read.path}`, exact: true });
    await editor.fill(`${f.read.content}\n尚未保存的样本条件。`);
    await uiPage.getByRole('tab', { name: new RegExp(`^${f.title} 关闭`) }).click();
    await f.detail.getByRole('button', { name: '附加到指令', exact: true }).click();
    const context = uiPage
      .locator('.agent-dock')
      .getByRole('region', { name: '附加上下文', exact: true });
    await expect(context.getByText('1 个附加项', { exact: true })).toBeVisible();
    await expect(instruction).toHaveValue('保留本会话未发送要求');
    await uiPage.getByRole('tab', { name: new RegExp(`^${f.title} 关闭`) }).click();
    await f.detail.getByRole('button', { name: '编辑入口', exact: true }).click();
    await expect(editor).toContainText('尚未保存的样本条件');
    await uiPage.getByRole('tab', { name: new RegExp(`^${f.title} 关闭`) }).click();
    expect((await f.client.call('tasks.read', { task: f.read.task })).content).toBe(f.read.content);
    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('tab', { name: '任务', exact: true }).click();
    await uiPage.getByRole('option', { name: new RegExp(`^${f.title} `) }).click();
    await expect(context.getByText('1 个附加项', { exact: true })).toBeVisible();
    await expect(instruction).toHaveValue('保留本会话未发送要求');
    await f.detail.getByRole('button', { name: '编辑入口', exact: true }).click();
    await expect(editor).toContainText('尚未保存的样本条件');
    expect((await f.client.call('tasks.read', { task: f.read.task })).content).toBe(f.read.content);
    expect(
      f.requests.filter(
        (request) => request.method === 'tasks.graphs' || request.method === 'tasks.runGraph',
      ),
    ).toHaveLength(0);
  } finally {
    f.client.dispose();
  }
});

test('task details select real catalog candidates, reject stale revisions and expose sources without fake attachments in both hosts', async ({
  uiPage,
}, info) => {
  const f = await openTask(uiPage, info.outputPath('catalog'));
  try {
    await f.client.call('library.grant', {
      read: true,
      write: true,
      send: true,
      autoBackup: false,
    });
    const title = `仅题录-${randomUUID()}`;
    const batch = await f.client.call('library.ingest', {
      batchId: randomUUID(),
      origin: 'task-ui-test',
      version: 'catalog-v3',
      json: JSON.stringify([{ title }]),
    });
    await expect
      .poll(async () => (await f.client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    const sourceId = (await f.client.call('library.batch', { batchId: batch.id })).entries[0]
      ?.sourceId;
    assert(sourceId);
    const source = await f.client.call('library.get', { sourceId });
    const libraryId = (await f.client.call('library.status', {})).id;
    await f.detail.getByRole('button', { name: '关联现有材料', exact: true }).click();
    const form = uiPage.getByRole('form', { name: '关联任务材料' });
    await form
      .getByRole('combobox', { name: '关联对象', exact: true })
      .selectOption('library-source');
    await form.getByRole('textbox', { name: '查找题录', exact: true }).fill(title);
    await form.getByRole('button', { name: '读取题录候选', exact: true }).click();
    const chooseCandidate = async (candidateTitle: string) => {
      const select = form.getByRole('combobox', { name: '来源题录', exact: true });
      const candidate = select.getByRole('option').filter({ hasText: candidateTitle });
      await expect(candidate).toHaveCount(1);
      await expect(candidate).toContainText('catalog-v3');
      await expect(candidate).toContainText('附件未取得');
      const value = await candidate.getAttribute('value');
      assert(value);
      await select.selectOption(value);
    };
    await chooseCandidate(title);
    await uiPage.screenshot({ path: info.outputPath('catalog-picker-light.png') });
    await f.client.call('library.update', {
      sourceId,
      revision: source.revision,
      metadata: { ...source.metadata, title: `${title}-修订` },
      tags: source.tags,
      collectionIds: source.collectionIds,
      relatedIds: source.relatedIds,
    });
    await form.getByRole('button', { name: '保存关联', exact: true }).click();
    await expect(form.getByRole('alert')).toContainText('变化');
    expect(
      (await f.client.call('tasks.read', { task: f.read.task })).metadata.links ?? [],
    ).toHaveLength(0);
    await form.getByRole('button', { name: '读取题录候选', exact: true }).click();
    await chooseCandidate(`${title}-修订`);
    await form.getByRole('button', { name: '保存关联', exact: true }).click();
    await expect(form).toHaveCount(0);
    const entry = await f.client.call('tasks.read', { task: f.read.task });
    expect(entry.metadata.links).toEqual([
      expect.objectContaining({
        role: 'source',
        basis: 'catalog-v3',
        target: { kind: 'library-source', libraryId, sourceId },
      }),
    ]);
    await f.detail.getByRole('button', { name: '打开来源题录', exact: true }).click();
    const catalog = f.detail.getByRole('region', { name: '来源题录详情' });
    await expect(catalog).toContainText(`${title}-修订`);
    await expect(catalog).toContainText('附件未取得');
    await uiPage.emulateMedia({ colorScheme: 'dark' });
    await uiPage.screenshot({ path: info.outputPath('catalog-details-dark.png') });
    await f.client.call('library.grant', {
      read: false,
      write: true,
      send: true,
      autoBackup: false,
    });
    await expect(catalog).toHaveCount(0);
    await f.detail.getByRole('button', { name: '打开来源题录', exact: true }).click();
    await expect(f.detail.getByRole('alert')).toBeVisible();
    expect((await f.client.call('tasks.read', { task: f.read.task })).metadata.links).toEqual(
      entry.metadata.links,
    );
    expect(f.requests.filter((request) => request.method === 'tasks.runGraph')).toHaveLength(0);
  } finally {
    await f.client.call('library.grant', {
      read: true,
      write: true,
      send: false,
      autoBackup: false,
    });
    f.client.dispose();
  }
});

test('a static saved unknown request remains intact without an old graph form or replay', async ({
  uiPage,
}, info) => {
  const f = await openTask(uiPage, info.outputPath('i1'));
  try {
    const selected = uiPage.getByRole('button', { name: /^打开会话 /, pressed: true });
    const sessionId = await selected.evaluate((button) =>
      button.closest('li')?.getAttribute('data-session-id'),
    );
    assert(sessionId);
    const input: TaskGraphInputs['tasks.runGraph'] = {
      task: f.read.task,
      basis: f.read.entry.basis,
      sessionId,
      invocationId: randomUUID(),
      instructionId: randomUUID(),
      processOperationId: randomUUID(),
      graphId: 'previous-call',
      version: '1',
      config: { goal: '核查原请求' },
      sourceLinkIds: [],
    };
    const directory = process.env.SCHOOLOOM_UI_DATA_DIR;
    assert(directory);
    // TaskGraphAction appended this suffix to the stable task-create draft scope.
    const storageKey = [
      'scholoom.draft.v1:',
      [directory, f.project.id, 'task-create', f.read.task.taskId, f.read.task.fileId].join('|'),
      'graph-call',
    ].join('|');
    const saved = JSON.stringify({
      open: true,
      graphId: input.graphId,
      version: input.version,
      config: JSON.stringify(input.config),
      sourceLinkIds: [],
      attempt: { input },
    });
    await uiPage.evaluate(({ key, value }) => localStorage.setItem(key, value), {
      key: storageKey,
      value: saved,
    });
    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('tab', { name: '任务', exact: true }).click();
    await uiPage.getByRole('option', { name: new RegExp(`^${f.title} `) }).click();
    await expect(f.detail.getByRole('button', { name: '运行科研图', exact: true })).toHaveCount(0);
    await expect(f.detail.getByRole('form', { name: '运行科研图', exact: true })).toHaveCount(0);
    await expect(f.detail.getByRole('textbox', { name: 'JSON 配置' })).toHaveCount(0);
    expect(f.requests.filter((request) => request.method === 'tasks.runGraph')).toHaveLength(0);
    await createSession(uiPage, { projectId: f.project.id });
    await expect(uiPage.getByRole('form', { name: '运行科研图', exact: true })).toHaveCount(0);
    expect(await uiPage.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(saved);
    expect(f.requests.filter((request) => request.method === 'tasks.runGraph')).toHaveLength(0);
  } finally {
    f.client.dispose();
  }
});
