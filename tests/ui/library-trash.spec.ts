import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { runningKernel } from '../kernel-fixture.js';
import { createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

const errorCode = (error: unknown) =>
  error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';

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

test('collection tree recycle, restore and purge preserve the visible member scope', async ({
  uiPage,
}, info) => {
  test.setTimeout(240000);
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  const suffix = randomUUID().slice(0, 8);
  const parentName = `集合树-${suffix}`;
  const childName = `子集合-${suffix}`;
  const otherName = `其他集合-${suffix}`;
  const title = `树内题录-${suffix}`;
  try {
    await client.connect();
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const libraryId = (await client.call('library.status', {})).id;
    const parent = await client.call('library.saveCollection', { name: parentName });
    const child = await client.call('library.saveCollection', {
      name: childName,
      parentId: parent.id,
    });
    const other = await client.call('library.saveCollection', { name: otherName });
    const batch = await client.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify([{ title }]),
      version: 'published',
      origin: 'isolated-ui-collection-trash',
      collectionIds: [child.id, other.id],
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    const source = (await client.call('library.list', { query: title })).sources[0];
    if (!source) throw new Error('Missing collection member');

    await installRpcGate(uiPage);
    await uiPage.goto(rendererUrl);
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await createSession(uiPage);
    await uiPage.getByRole('textbox', { name: '研究指令' }).fill('集合生命周期保留的研究草稿');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    const pane = uiPage.getByRole('region', { name: '文献库', exact: true });
    const nav = pane.getByRole('navigation', { name: '文献集合导航' });
    const editor = nav.getByRole('region', { name: '集合编辑', exact: true });
    const trashButton = editor.getByRole('button', {
      name: `移到回收站 ${parentName}`,
      exact: true,
    });
    const confirmButton = editor.getByRole('button', { name: '确认移到回收站', exact: true });
    const deleteItems = editor.getByRole('checkbox', { name: '同时回收集合树内的题录' });
    const openEditor = async () => {
      await nav.getByRole('button', { name: `编辑集合 ${parentName}`, exact: true }).click();
      await expect(editor.getByRole('textbox', { name: '集合名称', exact: true })).toHaveValue(
        parentName,
      );
    };
    const collectionState = async (collectionId: string) => {
      try {
        await client.call('library.collection', { libraryId, collectionId });
        return 'active';
      } catch (error) {
        return errorCode(error);
      }
    };
    const sourceState = async () => {
      try {
        await client.call('library.get', { sourceId: source.id });
        return 'active';
      } catch (error) {
        return errorCode(error);
      }
    };

    await openEditor();
    const setTheme = async (theme: string) => {
      for (
        let i = 0;
        i < 3 && (await uiPage.locator('html').getAttribute('data-theme')) !== theme;
        i++
      )
        await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    };
    const cancel = editor.getByRole('button', { name: '取消', exact: true });
    await setTheme('light');
    await trashButton.click();
    await expect(confirmButton).toBeVisible();
    await uiPage.keyboard.press('Escape');
    await expect(confirmButton).toHaveCount(0);
    await expect(trashButton).toBeFocused();
    await trashButton.click();
    await expect(deleteItems).not.toBeChecked();
    await confirmButton.scrollIntoViewIfNeeded();
    await uiPage.screenshot({
      path: info.outputPath('collection-trash-light.png'),
      fullPage: true,
    });
    await cancel.click();
    await setTheme('dark');
    await trashButton.click();
    await expect(confirmButton).toBeVisible();
    await uiPage.screenshot({
      path: info.outputPath('collection-trash-dark.png'),
      fullPage: true,
    });
    await cancel.click();
    await uiPage.setViewportSize({ width: 960, height: 700 });
    const collapseLeft = uiPage.getByRole('button', { name: '折叠左区', exact: true });
    if (await collapseLeft.isVisible()) await collapseLeft.click();
    await trashButton.click();
    await expect(confirmButton).toBeInViewport();
    await expect(cancel).toBeInViewport();
    await expect(deleteItems).toBeInViewport();
    await uiPage.screenshot({
      path: info.outputPath('collection-trash-narrow.png'),
      fullPage: true,
    });
    await cancel.click();
    const expandLeft = uiPage.getByRole('button', { name: '展开左区', exact: true });
    if (await expandLeft.isVisible()) await expandLeft.click();
    await setTheme('light');
    if (await collapseLeft.isVisible()) await collapseLeft.click();
    await trashButton.click();
    await expect(confirmButton).toBeInViewport();
    await uiPage.screenshot({
      path: info.outputPath('collection-trash-narrow-light.png'),
      fullPage: true,
    });
    await cancel.click();
    await uiPage.setViewportSize({ width: 1280, height: 720 });
    if (await expandLeft.isVisible()) await expandLeft.click();
    await trashButton.click();
    await expect(confirmButton).toBeVisible();

    await uiPage.evaluate(() => {
      const original = Storage.prototype.setItem;
      Reflect.set(globalThis, '__scholoomRestoreSetItem', original);
      Storage.prototype.setItem = function (key, value) {
        if (String(key).includes('library-trash'))
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        return original.call(this, key, value);
      };
    });
    await armRpcGate(uiPage, 'library.changeTrash');
    await confirmButton.click();
    await expect(editor.getByRole('alert')).toContainText('无法持久保存原请求');
    expect(await uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held)).toBe(
      false,
    );
    await uiPage.evaluate(() => {
      Storage.prototype.setItem = Reflect.get(globalThis, '__scholoomRestoreSetItem');
      Reflect.deleteProperty(globalThis, '__scholoomRestoreSetItem');
    });
    await armRpcGate(uiPage, '');
    await confirmButton.click();

    await expect.poll(() => collectionState(parent.id)).toBe('objectDeleted');
    await expect.poll(() => collectionState(child.id)).toBe('objectDeleted');
    expect((await client.call('library.get', { sourceId: source.id })).collectionIds).toEqual([
      other.id,
    ]);

    await pane.getByText('回收站', { exact: true }).click();
    const parentRow = pane.locator('li').filter({ hasText: parentName });
    await parentRow.getByRole('button', { name: `恢复 ${parentName}`, exact: true }).click();
    await parentRow.getByRole('button', { name: '确认恢复', exact: true }).click();
    await expect.poll(() => collectionState(parent.id)).toBe('active');
    await expect.poll(() => collectionState(child.id)).toBe('active');
    expect((await client.call('library.get', { sourceId: source.id })).collectionIds).toEqual(
      expect.arrayContaining([child.id, other.id]),
    );

    await editor.getByRole('button', { name: '关闭编辑器', exact: true }).click();
    await openEditor();
    await trashButton.click();
    await deleteItems.check();
    await confirmButton.click();
    await expect.poll(sourceState).toBe('objectDeleted');
    expect(
      (
        await client.call('library.trashHistory', {
          libraryId,
          target: { kind: 'source', id: source.id },
        })
      ).records[0]?.state,
    ).toBe('trashed');

    await parentRow.getByRole('button', { name: `恢复 ${parentName}`, exact: true }).click();
    await parentRow.getByRole('button', { name: '确认恢复', exact: true }).click();
    await expect.poll(() => collectionState(parent.id)).toBe('active');
    await expect.poll(sourceState).toBe('objectDeleted');

    await editor.getByRole('button', { name: '关闭编辑器', exact: true }).click();
    await openEditor();
    await trashButton.click();
    await expect(deleteItems).not.toBeChecked();
    await confirmButton.click();
    await expect.poll(() => collectionState(parent.id)).toBe('objectDeleted');
    await parentRow.getByRole('button', { name: `永久删除 ${parentName}`, exact: true }).click();
    await parentRow.getByRole('button', { name: '确认永久删除', exact: true }).click();
    await expect
      .poll(
        async () =>
          (
            await client.call('library.trashHistory', {
              libraryId,
              target: { kind: 'collection', id: parent.id },
            })
          ).records[0]?.state,
      )
      .toBe('purged');
    await expect
      .poll(
        async () =>
          (
            await client.call('library.trashHistory', {
              libraryId,
              target: { kind: 'collection', id: child.id },
            })
          ).records[0]?.state,
      )
      .toBe('purged');
    await expect.poll(() => collectionState(parent.id)).toBe('objectDeleted');
    await expect.poll(() => collectionState(child.id)).toBe('objectDeleted');
    await expect.poll(sourceState).toBe('objectDeleted');

    const deletion = (
      await client.call('library.trashHistory', {
        libraryId,
        target: { kind: 'source', id: source.id },
      })
    ).records[0];
    if (deletion?.state !== 'trashed') throw new Error('Missing member deletion');
    await client.call('library.changeTrash', {
      libraryId,
      requestId: randomUUID(),
      target: { kind: 'source', id: source.id },
      expectedRevision: deletion.revision,
      action: 'restore',
    });
    expect((await client.call('library.get', { sourceId: source.id })).collectionIds).toEqual([
      other.id,
    ]);
    expect(await uiPage.getByRole('textbox', { name: '研究指令' }).inputValue()).toBe(
      '集合生命周期保留的研究草稿',
    );
  } finally {
    client.dispose();
  }
});

test('lost collection trash response remains inspectable after reload', async ({
  uiPage,
}, info) => {
  test.setTimeout(180000);
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  const name = `失联集合-${randomUUID().slice(0, 8)}`;
  try {
    await client.connect();
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const collection = await client.call('library.saveCollection', { name });
    await installRpcGate(uiPage);
    await uiPage.goto(rendererUrl);
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await createSession(uiPage);
    await uiPage.getByRole('textbox', { name: '研究指令' }).fill('失联后保留的研究草稿');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    const nav = uiPage
      .getByRole('region', { name: '文献库', exact: true })
      .getByRole('navigation', { name: '文献集合导航' });
    await nav.getByRole('button', { name: `编辑集合 ${name}`, exact: true }).click();
    const editor = nav.getByRole('region', { name: '集合编辑', exact: true });
    await editor.getByRole('button', { name: `移到回收站 ${name}`, exact: true }).click();
    const confirm = editor.getByRole('button', { name: '确认移到回收站', exact: true });
    await expect(confirm).toBeVisible();
    const status = await client.call('library.status', {});
    await armRpcGate(uiPage, 'library.changeTrash', '', true);
    await confirm.click();
    await expect
      .poll(() => uiPage.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
      .toBe(true);
    const requestId = await uiPage.evaluate(
      () =>
        JSON.parse(Reflect.get(globalThis, '__scholoomRpcGate').held.payload).result
          .requestId as string,
    );
    const accepted = await client.call('library.trashResult', {
      libraryId: status.id,
      requestId,
    });
    expect(accepted.request).toMatchObject({
      target: { kind: 'collection', id: collection.id },
      expectedRevision: collection.revision,
      expectedLibraryRevision: status.revision,
      deleteItems: false,
    });
    await releaseRpcGate(uiPage, true, 'outcomeUnknown');
    await expect(editor.getByText('回收请求待核查。', { exact: true })).toBeVisible();
    await expect
      .poll(
        async () =>
          (
            await client.call('library.trashResult', {
              libraryId: status.id,
              requestId,
            })
          ).outcome.state,
      )
      .toBe('committed');

    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await expect(editor.getByText('回收请求待核查。', { exact: true })).toBeVisible();
    await expect(
      editor.getByRole('button', { name: `移到回收站 ${name}`, exact: true }),
    ).toHaveCount(0);
    await uiPage.screenshot({
      path: info.outputPath('collection-trash-unknown-reload.png'),
      fullPage: true,
    });
    await editor.getByRole('button', { name: '核查回收结果', exact: true }).click();
    await expect(editor.getByText('集合树已移到回收站，成员题录保持可用。')).toBeVisible();
    expect(
      (
        await client.call('library.trashHistory', {
          libraryId: status.id,
          target: { kind: 'collection', id: collection.id },
        })
      ).records.map((record) => record.state),
    ).toEqual(['trashed']);
    expect(await uiPage.getByRole('textbox', { name: '研究指令' }).inputValue()).toBe(
      '失联后保留的研究草稿',
    );
  } finally {
    client.dispose();
  }
});
