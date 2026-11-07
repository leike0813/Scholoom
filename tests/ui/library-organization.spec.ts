import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { createKernelClient, type KernelClient } from '../../packages/client/dist/index.js';
import { runningKernel } from '../kernel-fixture.js';
import { createSession, expect, openWorkbenchWindow, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

async function seed(client: KernelClient, count = 2) {
  await client.connect();
  await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
  const libraryId = (await client.call('library.status', {})).id;
  const prefix = `批量样本-${randomUUID().slice(0, 8)}`;
  const a = await client.call('library.saveCollection', { name: `${prefix}-原集合` });
  const b = await client.call('library.saveCollection', { name: `${prefix}-目标集合` });
  const batch = await client.call('library.ingest', {
    batchId: randomUUID(),
    version: 'published',
    origin: 'organization-ui',
    json: JSON.stringify(
      Array.from({ length: count }, (_, i) => ({
        title: `${prefix}-${i}`,
        extension: { nested: [i, '保留'] },
      })),
    ),
  });
  await expect
    .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
    .toBe('completed');
  const initial = (await client.call('library.list', { query: prefix, limit: 25 })).sources;
  const sources = [];
  for (const [index, source] of initial.entries())
    sources.push(
      await client.call('library.update', {
        sourceId: source.id,
        revision: source.revision,
        metadata: source.metadata,
        tags: [`各自标签-${index}`, '待移除'],
        collectionIds: [index % 2 ? b.id : a.id],
        relatedIds: source.relatedIds,
      }),
    );
  const first = sources[0],
    second = sources[1];
  if (!first || !second) throw new Error('Missing organization samples');
  return { libraryId, prefix, a, b, sources, first, second };
}
async function open(page: Page, prefix: string, navigate = true) {
  if (navigate) await page.goto(rendererUrl);
  await expect(page.getByRole('status', { name: '连接状态' })).toContainText('已连接');
  await page.getByRole('button', { name: '文献库', exact: true }).click();
  const panel = page.getByRole('region', { name: '文献库', exact: true });
  await panel.getByLabel('查找题录', { exact: true }).fill(prefix);
  const rows = panel.getByRole('option', { name: /^查看题录 / });
  await expect(rows.first()).toBeVisible();
  await rows.first().click();
  await rows.first().press('ControlOrMeta+A');
  await panel.getByRole('button', { name: '整理所选文献', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '整理所选文献', exact: true });
  await expect(dialog.getByLabel('整理标签值')).toBeEnabled();
  return dialog;
}
async function tag(page: Page, value: string, direction = 'add') {
  const dialog = page.getByRole('dialog', { name: '整理所选文献', exact: true });
  await dialog.getByLabel('整理内容', { exact: true }).selectOption('tags');
  await dialog.getByLabel('整理动作', { exact: true }).selectOption(direction);
  await dialog.getByLabel('整理标签值').fill(value);
  await dialog.getByRole('button', { name: '加入整理内容', exact: true }).click();
}
async function newRound(page: Page) {
  const dialog = page.getByRole('dialog', { name: '整理所选文献', exact: true });
  await dialog.getByRole('button', { name: '开始新一轮', exact: true }).click();
  await dialog.getByRole('button', { name: '使用当前选择', exact: true }).click();
  await expect(dialog.getByLabel('整理标签值')).toBeEnabled();
}

test('批量整理从多选预览保存，保留差异、草稿并撤销重做', async ({ uiPage }, info) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  let other: Page | undefined;
  try {
    const data = await seed(client);
    const instance = await client.call('library.createSourceInstance', {
      libraryId: data.libraryId,
      requestId: randomUUID(),
      label: '整理保留样本',
    });
    const authority = await client.call('library.commitRecords', {
      libraryId: data.libraryId,
      requestId: randomUUID(),
      changes: [
        {
          sourceId: data.first.id,
          revision: data.first.revision,
          original: {
            identity: { instanceId: instance.id, libraryLocator: 'sample', objectKey: 'ORIGINAL' },
            schemaVersion: '44',
            itemType: 'journalArticle',
            fields: { title: '原题名', extension: { keep: true } },
            creators: [],
            relations: {},
          },
          key: { value: `Pinned-${data.prefix}`, pinned: true, intent: 'explicit' },
        },
      ],
    });
    expect(authority.state).toBe('committed');
    const file = info.outputPath('preserved-material.txt');
    const material = '批量整理保留的独立原字节。';
    await writeFile(file, material);
    const imported = await client.call('library.importFiles', {
      batchId: randomUUID(),
      sourceId: data.first.id,
      paths: [file],
      purpose: 'evidence',
      version: 'published',
      origin: 'organization-ui',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: imported.id })).batch.state)
      .toBe('completed');
    const attachment = (await client.call('library.attachments', { sourceId: data.first.id }))
      .attachments[0];
    if (!attachment) throw new Error('Missing preserved material');
    const original = await client.call('library.record', {
      libraryId: data.libraryId,
      sourceId: data.first.id,
    });
    data.sources = await Promise.all(
      data.sources.map((source) => client.call('library.get', { sourceId: source.id })),
    );
    Object.assign(
      data.first,
      data.sources.find((source) => source.id === data.first.id),
    );
    await installRpcGate(uiPage);
    await uiPage.goto(rendererUrl);
    await createSession(uiPage);
    await uiPage.getByRole('textbox', { name: '研究指令' }).fill('整理时保留的研究草稿');
    const dialog = await open(uiPage, data.prefix, false);
    await dialog.getByLabel('整理标签值').fill('尚未加入的标签草稿');
    await dialog.getByRole('button', { name: '关闭整理所选文献', exact: true }).click();
    await uiPage.getByRole('button', { name: '关闭 文献库', exact: true }).click();
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await uiPage.getByRole('button', { name: '整理所选文献', exact: true }).click();
    await expect(dialog.getByLabel('整理标签值')).toHaveValue('尚未加入的标签草稿');
    await expect(dialog.getByRole('status', { name: '整理范围' })).toContainText('2 篇');
    await tag(uiPage, ' 精确,标签 ');
    await tag(uiPage, '待移除', 'remove');
    await dialog.getByLabel('整理内容', { exact: true }).selectOption('collectionIds');
    await dialog.getByLabel('整理动作', { exact: true }).selectOption('add');
    await dialog.getByRole('button', { name: `选择整理集合 ${data.b.name}`, exact: true }).click();
    await dialog.getByLabel('整理动作', { exact: true }).selectOption('remove');
    await dialog.getByRole('button', { name: `选择整理集合 ${data.a.name}`, exact: true }).click();
    await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
    await expect(dialog.getByRole('region', { name: '整理预览' })).toContainText(
      data.first.metadata.title,
    );
    await dialog.getByRole('region', { name: '整理预览' }).scrollIntoViewIfNeeded();
    await uiPage.screenshot({ path: info.outputPath('organization-preview-light.png') });
    await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
    const result = dialog.getByRole('region', { name: '文献整理结果' });
    await expect(result).toContainText('已确认');
    for (const [i, before] of data.sources.entries()) {
      const after = await client.call('library.get', { sourceId: before.id });
      expect(after).toMatchObject({
        id: before.id,
        metadata: before.metadata,
        tags: [`各自标签-${i}`, ' 精确,标签 '],
        collectionIds: [data.b.id],
      });
      expect(after.revision).toBe(before.revision + 1);
      await expect(dialog).not.toContainText(before.id);
    }
    const preservedRecord = await client.call('library.record', {
      libraryId: data.libraryId,
      sourceId: data.first.id,
    });
    expect(preservedRecord.originals).toEqual(original.originals);
    expect(preservedRecord.citationKey).toEqual(original.citationKey);
    expect(
      (await client.call('library.attachments', { sourceId: data.first.id })).attachments,
    ).toEqual([attachment]);
    expect(
      Buffer.from(
        (await client.call('library.readAttachment', { attachmentId: attachment.id })).base64,
        'base64',
      ).toString('utf8'),
    ).toBe(material);
    const detail = dialog.getByRole('region', { name: '本次组织差异' });
    await expect(detail.getByRole('button', { name: '撤销本次整理', exact: true })).toBeEnabled();
    await armRpcGate(uiPage, 'library.revertOrganization', '', true);
    await detail.getByRole('button', { name: '撤销本次整理', exact: true }).click();
    await expect
      .poll(async () =>
        (await client.call('library.get', { sourceId: data.first.id })).tags.includes('待移除'),
      )
      .toBe(true);
    await dialog.getByRole('button', { name: '关闭整理所选文献', exact: true }).click();
    await uiPage.getByRole('button', { name: '关闭 文献库', exact: true }).click();
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await uiPage.getByRole('button', { name: '核查文献整理', exact: true }).click();
    await dialog.getByRole('button', { name: '核查整理结果', exact: true }).click();
    await releaseRpcGate(uiPage);
    await expect(detail.getByRole('button', { name: '重做本次整理', exact: true })).toBeEnabled();
    for (const before of data.sources)
      expect(await client.call('library.get', { sourceId: before.id })).toMatchObject({
        tags: before.tags,
        collectionIds: before.collectionIds,
        metadata: before.metadata,
      });
    await detail.getByRole('button', { name: '重做本次整理', exact: true }).click();
    await expect(detail.getByRole('button', { name: '撤销本次整理', exact: true })).toBeEnabled();
    await dialog.getByRole('button', { name: '关闭整理所选文献', exact: true }).click();
    await expect(uiPage.getByRole('textbox', { name: '研究指令' })).toHaveValue(
      '整理时保留的研究草稿',
    );
    other = await openWorkbenchWindow(uiPage);
    await other.goto(rendererUrl);
    await other.getByRole('button', { name: '文献库', exact: true }).click();
    await expect(other.getByRole('button', { name: '整理所选文献', exact: true })).toBeDisabled();
    await uiPage.getByRole('button', { name: '整理所选文献', exact: true }).click();
    const latest = await client.call('library.get', { sourceId: data.first.id });
    await client.call('library.update', {
      sourceId: latest.id,
      revision: latest.revision,
      metadata: { ...latest.metadata, title: `${data.prefix}-后续题名` },
      tags: latest.tags,
      collectionIds: latest.collectionIds,
      relatedIds: latest.relatedIds,
    });
    await detail.getByRole('button', { name: '撤销本次整理', exact: true }).click();
    await expect(result).toContainText('未应用');
    expect((await client.call('library.get', { sourceId: latest.id })).metadata.title).toBe(
      `${data.prefix}-后续题名`,
    );
    await uiPage.keyboard.press('Escape');
    for (
      let i = 0;
      i < 3 && (await uiPage.locator('html').getAttribute('data-theme')) !== 'dark';
      i++
    )
      await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await expect(uiPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    await uiPage.getByRole('button', { name: '整理所选文献', exact: true }).click();
    await uiPage.setViewportSize({ width: 960, height: 700 });
    await dialog.getByRole('button', { name: '开始新一轮', exact: true }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole('button', { name: '开始新一轮', exact: true })).toBeInViewport();
    await uiPage.screenshot({ path: info.outputPath('organization-result-dark-narrow.png') });
  } finally {
    await other?.close();
    client.dispose();
  }
});

test('批量整理冲突保留整组，存储失败不发送，未变不能撤销', async ({ uiPage }) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    const data = await seed(client);
    const dialog = await open(uiPage, data.prefix);
    await tag(uiPage, 'same');
    await tag(uiPage, 'same', 'remove');
    await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('同时');
    await expect(dialog.getByRole('button', { name: '确认整理', exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: '取消移除 same', exact: true }).click();
    await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
    await uiPage.evaluate(() => {
      const set = Storage.prototype.setItem;
      Reflect.set(globalThis, '__organizationStorage', set);
      Storage.prototype.setItem = function (key, value) {
        if (key.endsWith('|organization') && JSON.parse(value).pending)
          throw new DOMException('quota', 'QuotaExceededError');
        return set.call(this, key, value);
      };
    });
    await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('尚未发送');
    for (const before of data.sources)
      expect(await client.call('library.get', { sourceId: before.id })).toEqual(before);
    await uiPage.evaluate(() => {
      Storage.prototype.setItem = Reflect.get(globalThis, '__organizationStorage');
    });
    const changed = data.second;
    await client.call('library.update', {
      sourceId: changed.id,
      revision: changed.revision,
      metadata: { ...changed.metadata, title: `${data.prefix}-已更正` },
      tags: changed.tags,
      collectionIds: changed.collectionIds,
      relatedIds: changed.relatedIds,
    });
    await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
    const result = dialog.getByRole('region', { name: '文献整理结果' });
    await expect(result).toContainText('阻塞');
    await expect(result).toContainText('整组未应用');
    expect(await client.call('library.get', { sourceId: data.first.id })).toEqual(data.first);
    await newRound(uiPage);
    await tag(uiPage, '待移除');
    await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
    await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
    await expect(result).toContainText('未变');
    await expect(dialog.getByRole('region', { name: '本次组织差异' })).toContainText(
      '没有实际变化',
    );
    await expect(dialog.getByRole('button', { name: '撤销本次整理', exact: true })).toHaveCount(0);
  } finally {
    client.dispose();
  }
});

test('批量整理丢回执重载只核原请求，未送达不补发，迟到不覆盖新意图', async ({ uiPage }) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    const data = await seed(client);
    await installRpcGate(uiPage);
    const dialog = await open(uiPage, data.prefix);
    await tag(uiPage, '已送达');
    await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
    await armRpcGate(uiPage, 'library.organize', '', true);
    await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
    await expect
      .poll(async () =>
        (await client.call('library.get', { sourceId: data.first.id })).tags.includes('已送达'),
      )
      .toBe(true);
    const saved = await client.call('library.get', { sourceId: data.first.id });
    await dialog.getByRole('button', { name: '关闭整理所选文献', exact: true }).click();
    await uiPage.getByRole('button', { name: '关闭 文献库', exact: true }).click();
    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await uiPage.getByRole('button', { name: '核查文献整理', exact: true }).click();
    await dialog.getByRole('button', { name: '核查整理结果', exact: true }).click();
    await expect(dialog.getByRole('region', { name: '文献整理结果' })).toContainText('已确认');
    expect(await client.call('library.get', { sourceId: saved.id })).toEqual(saved);
    await newRound(uiPage);
    await tag(uiPage, '未送达');
    await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
    await armRpcGate(uiPage, 'library.organize');
    await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
    await expect(dialog.getByRole('button', { name: '核查整理结果', exact: true })).toBeEnabled({
      timeout: 15000,
    });
    await dialog.getByRole('button', { name: '核查整理结果', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('尚未查到');
    await expect(dialog.getByRole('button', { name: '开始新一轮', exact: true })).toBeDisabled();
    expect(await client.call('library.get', { sourceId: saved.id })).toEqual(saved);
    await releaseRpcGate(uiPage);
    await expect
      .poll(async () =>
        (await client.call('library.get', { sourceId: saved.id })).tags.includes('未送达'),
      )
      .toBe(true);
    await dialog.getByRole('button', { name: '核查整理结果', exact: true }).click();
    await newRound(uiPage);
    await tag(uiPage, '新输入');
    await expect(dialog.getByRole('list', { name: '已指定整理内容' })).toContainText('新输入');
    await expect(dialog.getByRole('region', { name: '文献整理结果' })).toHaveCount(0);
  } finally {
    client.dispose();
  }
});

test('批量整理差异分页绑定代次，选择变化保留原包', async ({ uiPage }) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    const data = await seed(client, 14);
    await installRpcGate(uiPage);
    const dialog = await open(uiPage, data.prefix);
    await tag(uiPage, '分页新增');
    await tag(uiPage, '待移除', 'remove');
    await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
    const preview = dialog.getByRole('region', { name: '整理预览' });
    await expect(preview.getByRole('listitem')).toHaveCount(25);
    await preview.getByRole('button', { name: '下一页预览', exact: true }).click();
    await expect(preview.getByRole('listitem')).toHaveCount(3);
    await dialog.getByRole('button', { name: '关闭整理所选文献', exact: true }).click();
    const panel = uiPage.getByRole('region', { name: '文献库', exact: true });
    await panel.getByLabel('查找题录', { exact: true }).fill(`${data.prefix}-不存在`);
    await expect(panel.getByRole('option', { name: /^查看题录 / })).toHaveCount(0);
    await panel.getByRole('button', { name: '整理所选文献', exact: true }).click();
    await expect(dialog.getByRole('status', { name: '整理范围' })).toContainText('14 篇');
    await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
    const differences = dialog.getByRole('region', { name: '本次组织差异' });
    await expect(differences.getByRole('listitem')).toHaveCount(25);
    await armRpcGate(uiPage, 'library.organizationEdit', '', true);
    await differences.getByRole('button', { name: '下一页差异', exact: true }).click();
    await expect(
      differences.getByRole('button', { name: '撤销本次整理', exact: true }),
    ).toBeDisabled();
    await releaseRpcGate(uiPage);
    await expect(differences.getByRole('listitem')).toHaveCount(3);
    await differences.getByRole('button', { name: '返回首批差异', exact: true }).click();
    await expect(differences.getByRole('listitem')).toHaveCount(25);
    const record = await uiPage.evaluate(() => {
      const entry = Object.entries(localStorage).find(([key]) => key.endsWith('|organization'));
      return entry ? JSON.parse(entry[1]).receipt : null;
    });
    const edit = await client.call('library.organizationEdit', {
      libraryId: data.libraryId,
      editRequestId: record.requestId,
    });
    await client.call('library.revertOrganization', {
      libraryId: data.libraryId,
      requestId: randomUUID(),
      editRequestId: record.requestId,
      expectedEditRevision: edit.editRevision,
      direction: 'undo',
    });
    await differences.getByRole('button', { name: '下一页差异', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByRole('region', { name: '本次组织差异' })).toHaveCount(0);
    await dialog.getByRole('button', { name: '查看本次差异', exact: true }).click();
    await expect(differences).toContainText('已撤销');
    await differences.getByRole('button', { name: '下一页差异', exact: true }).click();
    await expect(differences.getByRole('listitem')).toHaveCount(3);
  } finally {
    client.dispose();
  }
});

test('批量整理异库回执只审计，保留原请求且不能撤销', async ({ uiPage }) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  try {
    const data = await seed(client);
    await installRpcGate(uiPage);
    const dialog = await open(uiPage, data.prefix);
    await tag(uiPage, '来源核查');
    await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
    await armRpcGate(uiPage, 'library.organize', '', true);
    await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
    await releaseRpcGate(uiPage, true, 'outcomeUnknown');
    await expect(dialog.getByRole('button', { name: '核查整理结果', exact: true })).toBeEnabled();
    await armRpcGate(uiPage, 'library.organizationResult', '', true);
    await dialog.getByRole('button', { name: '核查整理结果', exact: true }).click();
    await expect
      .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
      .toBe(true);
    await uiPage.evaluate(() => {
      const gate = Reflect.get(globalThis, '__scholoomRpcGate');
      const held = gate.held;
      const response = JSON.parse(held.payload);
      // 真实查询的同源结果，仅替换来源字段模拟副本审计回执。
      response.result.outcome.libraryId = 'original-library';
      gate.held = undefined;
      gate.waiting = undefined;
      held.socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(response) }));
    });
    await expect(dialog.getByRole('region', { name: '文献整理结果' })).toContainText('仅供审计');
    await expect(dialog.getByRole('region', { name: '文献整理结果' })).not.toContainText('已确认');
    await expect(dialog.getByRole('button', { name: '开始新一轮', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: '撤销本次整理', exact: true })).toHaveCount(0);
    expect((await client.call('library.get', { sourceId: data.first.id })).tags).toContain(
      '来源核查',
    );
    await dialog.getByRole('button', { name: '核查整理结果', exact: true }).click();
    await expect(dialog.getByRole('region', { name: '文献整理结果' })).toContainText('已确认');
    await expect(dialog.getByRole('region', { name: '文献整理结果' })).not.toContainText(
      '仅供审计',
    );
  } finally {
    client.dispose();
  }
});

for (const cause of ['回收', '撤权', '依据预算'] as const) {
  test(`批量整理${cause}失败保持其他文献`, async ({ uiPage }) => {
    const client = createKernelClient(
      await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
    );
    try {
      const data = await seed(client, cause === '依据预算' ? 20 : 2);
      const values = Array.from({ length: 100 }, (_, i) => `${i}-${'x'.repeat(90)}`);
      if (cause === '依据预算')
        for (const source of data.sources)
          await client.call('library.update', {
            sourceId: source.id,
            revision: source.revision,
            metadata: source.metadata,
            tags: values,
            collectionIds: source.collectionIds,
            relatedIds: source.relatedIds,
          });
      await installRpcGate(uiPage);
      const dialog = await open(uiPage, data.prefix);
      await tag(
        uiPage,
        cause === '依据预算' ? (values[0] as string) : '失败不应用',
        cause === '依据预算' ? 'remove' : 'add',
      );
      await dialog.getByRole('button', { name: '预览整理', exact: true }).click();
      const before = await client.call('library.get', { sourceId: data.first.id });
      if (cause !== '依据预算') {
        await armRpcGate(uiPage, 'library.organize');
        await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
        await expect
          .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
          .toBe(true);
        if (cause === '回收')
          await client.call('library.changeTrash', {
            libraryId: data.libraryId,
            requestId: randomUUID(),
            target: { kind: 'source', id: data.second.id },
            expectedRevision: data.second.revision,
            action: 'trash',
          });
        else
          await client.call('library.grant', {
            read: true,
            write: false,
            send: false,
            autoBackup: false,
          });
        await releaseRpcGate(uiPage);
      } else await dialog.getByRole('button', { name: '确认整理', exact: true }).click();
      if (cause === '撤权') await expect(dialog.getByRole('alert')).toBeVisible();
      else
        await expect(dialog.getByRole('region', { name: '文献整理结果' })).toContainText('未应用');
      expect(await client.call('library.get', { sourceId: before.id })).toEqual(before);
    } finally {
      client.dispose();
    }
  });
}
