import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { runningKernel } from '../kernel-fixture.js';
import { createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';

test('library trash and restore use the real shared authority from user controls', async ({
  uiPage,
}) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  const title = `回收验证-${randomUUID().slice(0, 8)}`;
  try {
    await client.connect();
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const batch = await client.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify([{ title }]),
      version: 'published',
      origin: 'isolated-ui-trash',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    const source = (await client.call('library.list', { query: title })).sources[0];
    if (!source) throw new Error('Missing UI source');
    const materialPath = test.info().outputPath('trash-attachment.txt');
    await writeFile(materialPath, 'Linked attachment stays on disk.');
    const fileBatch = await client.call('library.importFiles', {
      batchId: randomUUID(),
      paths: [materialPath],
      sourceId: source.id,
      purpose: 'body',
      storage: 'linked',
      version: 'published',
      origin: 'isolated-ui-trash',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: fileBatch.id })).batch.state)
      .toBe('completed');
    const attachment = (await client.call('library.attachments', { sourceId: source.id }))
      .attachments[0];
    if (!attachment) throw new Error('Missing UI attachment');
    const libraryId = (await client.call('library.status', {})).id;
    await uiPage.goto(rendererUrl);
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await createSession(uiPage);
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    const pane = uiPage.getByRole('region', { name: '文献库', exact: true });
    await pane.getByLabel('查找题录', { exact: true }).fill(title);
    await pane.getByRole('option', { name: `查看题录 ${title}`, exact: true }).click();
    const expand = uiPage.getByRole('button', { name: '展开右区', exact: true });
    if (await expand.isVisible()) await expand.click();
    await uiPage.getByRole('tab', { name: '文献详情', exact: true }).click();
    const details = uiPage.getByRole('region', { name: '题录详情', exact: true });
    await details
      .getByRole('button', { name: `移到回收站 ${attachment.name}`, exact: true })
      .click();
    await details.getByRole('button', { name: '取消', exact: true }).click();
    const attachmentTarget = { kind: 'attachment' as const, id: attachment.id };
    await client.call('library.changeTrash', {
      libraryId,
      requestId: randomUUID(),
      target: attachmentTarget,
      expectedRevision: 0,
      action: 'trash',
    });
    await client.call('library.changeTrash', {
      libraryId,
      requestId: randomUUID(),
      target: attachmentTarget,
      expectedRevision: 1,
      action: 'restore',
    });
    await details
      .getByRole('button', { name: `移到回收站 ${attachment.name}`, exact: true })
      .click();
    await details.getByRole('button', { name: '确认移到回收站', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await client.call('library.trashHistory', { libraryId, target: attachmentTarget }))
            .records[0]?.revision,
      )
      .toBe(3);
    await details.getByRole('button', { name: `移到回收站 ${title}`, exact: true }).click();
    await details.getByRole('button', { name: '确认移到回收站', exact: true }).click();
    await expect
      .poll(async () => (await client.call('library.list', { query: title })).sources.length)
      .toBe(0);
    await pane.getByText('回收站', { exact: true }).click();
    const row = pane.locator('li').filter({ hasText: title });
    await row.getByText('操作历史', { exact: true }).click();
    await expect(row.getByText(/^人 ·/)).toBeVisible();
    await uiPage.screenshot({
      path: test.info().outputPath('library-trash-deleted.png'),
      fullPage: true,
    });
    await row.getByRole('button', { name: `恢复 ${title}`, exact: true }).click();
    await row.getByRole('button', { name: '确认恢复', exact: true }).click();
    await expect
      .poll(async () => (await client.call('library.get', { sourceId: source.id })).metadata.title)
      .toBe(title);
    expect(
      (await client.call('library.attachments', { sourceId: source.id })).attachments,
    ).toHaveLength(0);
    expect(
      (
        await client.call('library.trashHistory', {
          libraryId,
          target: { kind: 'source', id: source.id },
        })
      ).records.map((r) => r.state),
    ).toEqual(['active', 'trashed']);
    await uiPage.screenshot({
      path: test.info().outputPath('library-trash-restored.png'),
      fullPage: true,
    });
  } finally {
    client.dispose();
  }
});
