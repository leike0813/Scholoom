import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { createKernelClient, type KernelClient } from '../../packages/client/dist/index.js';
import { runningKernel } from '../kernel-fixture.js';
import { createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

async function seed(client: KernelClient) {
  await client.connect();
  await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
  const libraryId = (await client.call('library.status', {})).id;
  const suffix = randomUUID().slice(0, 8);
  const originTitle = `原文献-${suffix}`;
  const prefix = `候选文献-${suffix}`;
  const batch = await client.call('library.ingest', {
    batchId: randomUUID(),
    version: 'unspecified',
    origin: 'related-ui',
    json: JSON.stringify([
      { title: originTitle },
      ...Array.from({ length: 30 }, (_, i) => ({
        title: `${prefix}-${String(i).padStart(2, '0')}`,
      })),
    ]),
  });
  await expect
    .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
    .toBe('completed');
  const origin = (await client.call('library.list', { query: originTitle })).sources[0];
  const first = (await client.call('library.list', { query: prefix, offset: 0, limit: 25 }))
    .sources[0];
  const second = (await client.call('library.list', { query: prefix, offset: 25, limit: 25 }))
    .sources[0];
  if (!origin || !first || !second) throw new Error('Missing related UI samples');
  return { libraryId, origin, first, second, prefix };
}
async function open(page: Page, title: string) {
  await page.goto(rendererUrl);
  await expect(page.getByRole('status', { name: '连接状态' })).toContainText('已连接');
  await createSession(page);
  await page.getByRole('button', { name: '文献库', exact: true }).click();
  const library = page.getByRole('region', { name: '文献库', exact: true });
  await library.getByRole('searchbox', { name: '查找题录', exact: true }).fill(title);
  await library.getByRole('option', { name: `查看题录 ${title}`, exact: true }).click();
  await page.getByRole('tab', { name: '文献详情', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '题录题名', exact: true })).toHaveValue(title);
  return library;
}
async function related(page: Page) {
  const region = page.getByRole('region', { name: '相关文献', exact: true });
  if ((await region.locator('details').getAttribute('open')) === null)
    await region.locator('summary').click();
  await expect(region.getByRole('textbox', { name: '相关文献查找', exact: true })).toBeVisible();
  return region;
}

test('相关文献跨页整理与定位返回保留两端草稿和原列表', async ({ uiPage }, info) => {
  test.setTimeout(180000);
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    const data = await seed(client);
    const collection = await client.call('library.saveCollection', {
      name: `原范围-${randomUUID().slice(0, 8)}`,
    });
    await client.call('library.update', {
      sourceId: data.origin.id,
      revision: data.origin.revision,
      metadata: data.origin.metadata,
      tags: data.origin.tags,
      relatedIds: data.origin.relatedIds,
      collectionIds: [collection.id],
    });
    const library = await open(uiPage, data.origin.metadata.title);
    await library.getByLabel('按集合筛选', { exact: true }).selectOption(collection.id);
    await library
      .getByRole('option', { name: `查看题录 ${data.origin.metadata.title}`, exact: true })
      .click();
    const instruction = uiPage.getByRole('textbox', { name: '研究指令', exact: true });
    await instruction.fill('关联整理期间保留的研究指令');
    const relation = await related(uiPage);
    await relation.getByRole('textbox', { name: '相关文献查找', exact: true }).fill(data.prefix);
    await relation.getByRole('button', { name: '查找', exact: true }).click();
    await relation
      .getByRole('checkbox', { name: `选择相关文献 ${data.first.metadata.title}`, exact: true })
      .check();
    await relation.getByRole('button', { name: '下一页候选文献', exact: true }).click();
    await relation
      .getByRole('checkbox', { name: `选择相关文献 ${data.second.metadata.title}`, exact: true })
      .check();
    await uiPage.getByRole('button', { name: '保存题录更正', exact: true }).click();
    await expect
      .poll(async () => (await client.call('library.get', { sourceId: data.origin.id })).relatedIds)
      .toEqual([data.first.id, data.second.id]);
    for (const id of [data.first.id, data.second.id])
      expect((await client.call('library.get', { sourceId: id })).relatedIds).toEqual([
        data.origin.id,
      ]);
    const title = uiPage.getByRole('textbox', { name: '题录题名', exact: true });
    const aDraft = `${data.origin.metadata.title} 未保存A`;
    const bDraft = `${data.first.metadata.title} 未保存B`;
    await title.fill(aDraft);
    await relation
      .getByRole('button', { name: `定位相关文献 ${data.first.metadata.title}`, exact: true })
      .click();
    await expect(title).toHaveValue(data.first.metadata.title);
    await expect(library.getByRole('option', { name: /^查看题录 / })).toHaveCount(1);
    await expect(library.getByRole('region', { name: '相关文献定位', exact: true })).toContainText(
      data.first.metadata.title,
    );
    await title.fill(bDraft);
    await library.getByRole('button', { name: '返回原列表', exact: true }).click();
    await expect(title).toHaveValue(aDraft);
    await expect(library.getByLabel('按集合筛选', { exact: true })).toHaveValue(collection.id);
    await expect(library.getByRole('searchbox', { name: '查找题录', exact: true })).toHaveValue(
      data.origin.metadata.title,
    );
    await uiPage.reload();
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await uiPage.getByRole('tab', { name: '文献详情', exact: true }).click();
    await expect(title).toHaveValue(aDraft);
    const again = await related(uiPage);
    for (const theme of ['light', 'dark']) {
      for (
        let i = 0;
        i < 3 &&
        (await uiPage.locator('[data-workbench-shell]').getAttribute('data-theme')) !== theme;
        i++
      )
        await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
      await expect(uiPage.locator('[data-workbench-shell]')).toHaveAttribute('data-theme', theme);
      await again
        .getByRole('button', { name: `定位相关文献 ${data.first.metadata.title}`, exact: true })
        .scrollIntoViewIfNeeded();
      await uiPage.screenshot({ path: info.outputPath(`related-${theme}.png`) });
    }
    await uiPage.setViewportSize({ width: 960, height: 700 });
    await uiPage.getByRole('button', { name: '折叠左区', exact: true }).click();
    const target = again.getByRole('button', {
      name: `定位相关文献 ${data.first.metadata.title}`,
      exact: true,
    });
    await target.focus();
    await target.press('Tab');
    await uiPage.keyboard.press('Shift+Tab');
    await expect(target).toBeFocused();
    await uiPage.screenshot({ path: info.outputPath('related-narrow-dark.png') });
    await target.press('Enter');
    await expect(title).toHaveValue(bDraft);
    await library.getByRole('button', { name: '返回原列表', exact: true }).click();
    await expect(title).toHaveValue(aDraft);
    const current = await related(uiPage);
    await current
      .getByRole('checkbox', { name: `相关文献 ${data.first.metadata.title}`, exact: true })
      .click();
    await expect(
      current.getByRole('checkbox', { name: `相关文献 ${data.first.metadata.title}`, exact: true }),
    ).toHaveCount(0);
    await uiPage.getByRole('button', { name: '保存题录更正', exact: true }).click();
    await expect
      .poll(async () => (await client.call('library.get', { sourceId: data.first.id })).relatedIds)
      .toEqual([]);
    await expect(instruction).toHaveValue('关联整理期间保留的研究指令');
    await uiPage.setViewportSize({ width: 1280, height: 720 });
    await library.getByLabel('按集合筛选', { exact: true }).selectOption('');
    await library
      .getByRole('searchbox', { name: '查找题录', exact: true })
      .fill(data.first.metadata.title);
    await library
      .getByRole('option', { name: `查看题录 ${data.first.metadata.title}`, exact: true })
      .click();
    await expect(title).toHaveValue(bDraft);
    await uiPage.getByRole('button', { name: '保存题录更正', exact: true }).click();
    await expect(
      uiPage.getByRole('region', { name: '题录详情', exact: true }).getByRole('alert'),
    ).toContainText('变化');
    await expect(title).toHaveValue(bDraft);
    expect((await client.call('library.get', { sourceId: data.first.id })).metadata.title).toBe(
      data.first.metadata.title,
    );
  } finally {
    client.dispose();
  }
});

test('相关文献定位期间保存后返回高级搜索原页', async ({ uiPage }) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    const data = await seed(client);
    const title = `${data.prefix}-25`;
    const source = (await client.call('library.list', { query: title })).sources[0];
    if (!source) throw new Error('Missing second-page source');
    await client.call('library.update', {
      sourceId: source.id,
      revision: source.revision,
      metadata: source.metadata,
      tags: source.tags,
      collectionIds: source.collectionIds,
      relatedIds: [data.origin.id],
    });
    const library = await open(uiPage, title);
    const search = library.getByRole('region', { name: '题录搜索', exact: true });
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    const editor = search.getByRole('form', { name: '高级检索条件', exact: true });
    await editor.getByLabel('题名或 DOI', { exact: true }).fill(data.prefix);
    await editor.getByRole('combobox', { name: '排序字段', exact: true }).selectOption('title');
    await editor.getByRole('combobox', { name: '排序方向', exact: true }).selectOption('asc');
    await editor.getByRole('button', { name: '应用查询', exact: true }).click();
    const rows = library.getByRole('option', { name: /^查看题录 / });
    await expect(rows.first()).toHaveAccessibleName(`查看题录 ${data.prefix}-00`);
    await search.getByRole('button', { name: '高级搜索', exact: true }).click();
    await library.getByRole('button', { name: '下一页题录', exact: true }).click();
    await expect(rows).toHaveCount(5);
    await library.getByRole('option', { name: `查看题录 ${title}`, exact: true }).click();
    const relation = await related(uiPage);
    await relation
      .getByRole('button', { name: `定位相关文献 ${data.origin.metadata.title}`, exact: true })
      .click();
    const titleInput = uiPage.getByRole('textbox', { name: '题录题名', exact: true });
    await expect(titleInput).toHaveValue(data.origin.metadata.title);
    const updatedTitle = `${data.origin.metadata.title} 已更正`;
    await titleInput.fill(updatedTitle);
    await uiPage.getByRole('button', { name: '保存题录更正', exact: true }).click();
    await expect
      .poll(
        async () => (await client.call('library.get', { sourceId: data.origin.id })).metadata.title,
      )
      .toBe(updatedTitle);
    await library.getByRole('button', { name: '返回原列表', exact: true }).click();
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toHaveAccessibleName(`查看题录 ${title}`);
    await expect(titleInput).toHaveValue(title);
  } finally {
    client.dispose();
  }
});

test('相关文献迟到定位在切项再返回后失效', async ({ uiPage }) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  const pending = new Set<number>();
  let statusReplies = 0;
  uiPage.on('websocket', (socket) => {
    socket.on('framesent', ({ payload }) => {
      const request = JSON.parse(String(payload));
      if (request.method === 'library.status') pending.add(request.id);
    });
    socket.on('framereceived', ({ payload }) => {
      const reply = JSON.parse(String(payload));
      if (pending.delete(reply.id)) statusReplies++;
    });
  });
  try {
    const data = await seed(client);
    await client.call('library.update', {
      sourceId: data.origin.id,
      revision: data.origin.revision,
      metadata: data.origin.metadata,
      tags: data.origin.tags,
      collectionIds: data.origin.collectionIds,
      relatedIds: [data.first.id],
    });
    await installRpcGate(uiPage);
    const library = await open(uiPage, data.origin.metadata.title);
    const relation = await related(uiPage);
    const target = relation.getByRole('button', {
      name: `定位相关文献 ${data.first.metadata.title}`,
      exact: true,
    });
    await expect(target).toBeVisible();
    await armRpcGate(uiPage, 'library.get', '', true);
    await target.click();
    await expect
      .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
      .toBe(true);
    for (const source of [data.second, data.origin]) {
      await library
        .getByRole('searchbox', { name: '查找题录', exact: true })
        .fill(source.metadata.title);
      await library
        .getByRole('option', { name: `查看题录 ${source.metadata.title}`, exact: true })
        .click();
      await expect(uiPage.getByRole('textbox', { name: '题录题名', exact: true })).toHaveValue(
        source.metadata.title,
      );
    }
    await expect((await related(uiPage)).getByRole('status')).toHaveCount(0);
    const beforeRelease = statusReplies;
    await releaseRpcGate(uiPage);
    await expect.poll(() => statusReplies).toBeGreaterThan(beforeRelease);
    await uiPage.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    await expect(library.getByRole('region', { name: '相关文献定位', exact: true })).toHaveCount(0);
    await expect(uiPage.getByRole('textbox', { name: '题录题名', exact: true })).toHaveValue(
      data.origin.metadata.title,
    );
  } finally {
    client.dispose();
  }
});

test('相关文献迟到读取不串题录，回收隐藏与只读浏览保持真实状态', async ({ uiPage }) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    const data = await seed(client);
    await client.call('library.update', {
      sourceId: data.origin.id,
      revision: data.origin.revision,
      metadata: data.origin.metadata,
      tags: data.origin.tags,
      collectionIds: data.origin.collectionIds,
      relatedIds: [data.first.id],
    });
    await installRpcGate(uiPage);
    const library = await open(uiPage, data.origin.metadata.title);
    await armRpcGate(uiPage, 'library.get', '', true);
    await related(uiPage);
    await expect
      .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
      .toBe(true);
    await library
      .getByRole('searchbox', { name: '查找题录', exact: true })
      .fill(data.second.metadata.title);
    await library
      .getByRole('option', { name: `查看题录 ${data.second.metadata.title}`, exact: true })
      .click();
    await expect(uiPage.getByRole('textbox', { name: '题录题名', exact: true })).toHaveValue(
      data.second.metadata.title,
    );
    await releaseRpcGate(uiPage);
    const empty = await related(uiPage);
    await expect(
      empty.getByRole('button', { name: `定位相关文献 ${data.first.metadata.title}`, exact: true }),
    ).toHaveCount(0);
    const peer = await client.call('library.get', { sourceId: data.first.id });
    await client.call('library.changeTrash', {
      libraryId: data.libraryId,
      requestId: randomUUID(),
      target: { kind: 'source', id: peer.id },
      expectedRevision: peer.revision,
      action: 'trash',
    });
    await library
      .getByRole('searchbox', { name: '查找题录', exact: true })
      .fill(data.origin.metadata.title);
    await library
      .getByRole('option', { name: `查看题录 ${data.origin.metadata.title}`, exact: true })
      .click();
    const hidden = await related(uiPage);
    await expect(hidden.getByRole('status')).toHaveCount(0);
    await expect(
      hidden.getByRole('button', {
        name: `定位相关文献 ${data.first.metadata.title}`,
        exact: true,
      }),
    ).toHaveCount(0);
    await client.call('library.grant', {
      read: true,
      write: false,
      send: false,
      autoBackup: false,
    });
    await expect(uiPage.getByRole('button', { name: '保存题录更正', exact: true })).toBeDisabled();
    await hidden
      .getByRole('textbox', { name: '相关文献查找', exact: true })
      .fill(data.second.metadata.title);
    await hidden.getByRole('button', { name: '查找', exact: true }).click();
    await expect(
      hidden.getByRole('checkbox', {
        name: `选择相关文献 ${data.second.metadata.title}`,
        exact: true,
      }),
    ).toBeDisabled();
    expect((await client.call('library.get', { sourceId: data.origin.id })).relatedIds).toEqual([
      data.first.id,
    ]);
  } finally {
    client.dispose();
  }
});
