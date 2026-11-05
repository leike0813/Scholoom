import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { runningKernel } from '../kernel-fixture.js';
import { createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

test('independent and child library notes save and reopen while stale or revoked drafts remain recoverable', async ({
  uiPage,
}) => {
  const client = createKernelClient(
    await runningKernel(process.env.SCHOOLOOM_UI_DATA_DIR as string),
  );
  const title = `笔记验收-${randomUUID().slice(0, 8)}`;
  try {
    await client.connect();
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    const libraryId = (await client.call('library.status', {})).id;
    const batch = await client.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify([{ title: `父题录-${title}` }]),
      version: 'published',
      origin: 'notes-ui',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    const source = (await client.call('library.list', { query: `父题录-${title}` })).sources[0]!;
    await installRpcGate(uiPage);
    await uiPage.goto(rendererUrl);
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await createSession(uiPage);
    const instruction = uiPage.getByRole('textbox', { name: '研究指令', exact: true });
    await instruction.fill('原会话草稿');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await uiPage.getByText('独立笔记', { exact: true }).first().click();
    const independent = uiPage.getByRole('region', { name: '独立笔记', exact: true });
    await independent.getByRole('textbox', { name: '新笔记标题' }).fill(title);
    await independent.getByRole('button', { name: '创建空笔记并打开', exact: true }).click();
    const editor = uiPage.getByRole('textbox', { name: `文件内容 ${title}.md`, exact: true });
    await expect(editor).toBeVisible();
    await editor.fill('# 已保存笔记\n\n来自GUI。\n');
    await uiPage.getByRole('button', { name: '保存文件', exact: true }).click();
    const note = (await client.call('library.notes', { libraryId, sourceId: null })).notes.find(
      (note) => note.title === title,
    )!;
    await expect
      .poll(async () => (await client.call('library.note', { libraryId, noteId: note.id })).content)
      .toBe('# 已保存笔记\n\n来自GUI。\n');
    await expect(instruction).toHaveValue('原会话草稿');
    await uiPage.getByRole('button', { name: `关闭 ${title}.md`, exact: true }).click();
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await uiPage.getByText('独立笔记', { exact: true }).first().click();
    await independent.getByRole('button', { name: `打开笔记 ${title}`, exact: true }).click();
    await expect(editor).toContainText('来自GUI。');
    await editor.fill('本次提交A');
    await armRpcGate(uiPage, 'resources.save', '', true);
    await uiPage.getByRole('button', { name: '保存文件', exact: true }).click();
    await expect
      .poll(async () => (await client.call('library.note', { libraryId, noteId: note.id })).content)
      .toBe('本次提交A');
    await editor.fill('保存期间继续输入B');
    await releaseRpcGate(uiPage);
    await expect(uiPage.getByRole('button', { name: '保存文件', exact: true })).toBeEnabled();
    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await uiPage.getByText('独立笔记', { exact: true }).first().click();
    await independent.getByRole('button', { name: `打开笔记 ${title}`, exact: true }).click();
    await expect(editor).toContainText('保存期间继续输入B');
    await uiPage.getByRole('button', { name: '保存文件', exact: true }).click();
    await expect
      .poll(async () => (await client.call('library.note', { libraryId, noteId: note.id })).content)
      .toBe('保存期间继续输入B');
    await expect(uiPage.getByRole('button', { name: '保存文件', exact: true })).toBeEnabled();
    await editor.fill('A已提交正文');
    await armRpcGate(uiPage, 'resources.save', '', true);
    await uiPage.getByRole('button', { name: '保存文件', exact: true }).click();
    await expect
      .poll(async () => (await client.call('library.note', { libraryId, noteId: note.id })).content)
      .toBe('A已提交正文');
    const firstSave = await client.call('library.note', { libraryId, noteId: note.id });
    await client.call('library.saveNote', {
      libraryId,
      noteId: note.id,
      expectedRevision: firstSave.note.revision,
      basis: firstSave.basis,
      content: 'B后续成果',
    });
    await releaseRpcGate(uiPage);
    await expect(uiPage.getByRole('button', { name: '保存文件', exact: true })).toBeEnabled();
    await uiPage.getByRole('button', { name: '保存文件', exact: true }).click();
    expect((await client.call('library.note', { libraryId, noteId: note.id })).content).toBe(
      'B后续成果',
    );
    await uiPage.getByRole('button', { name: '重新读取', exact: true }).click();
    await editor.fill('本地未保存草稿');
    const current = await client.call('library.note', { libraryId, noteId: note.id });
    await client.call('library.saveNote', {
      libraryId,
      noteId: note.id,
      expectedRevision: current.note.revision,
      basis: current.basis,
      content: current.content,
    });
    await uiPage.getByRole('button', { name: '保存文件', exact: true }).click();
    await expect(editor).toContainText('本地未保存草稿');
    expect((await client.call('library.note', { libraryId, noteId: note.id })).content).toBe(
      current.content,
    );
    await client.call('library.grant', {
      read: false,
      write: false,
      send: false,
      autoBackup: false,
    });
    await expect(editor).toHaveCount(0);
    await client.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    await expect(editor).toContainText('本地未保存草稿');
    await uiPage.screenshot({
      path: test.info().outputPath('notes-draft-protection.png'),
      fullPage: true,
    });
    await uiPage.reload();
    await expect(uiPage.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await uiPage.getByText('独立笔记', { exact: true }).first().click();
    await independent.getByRole('button', { name: `打开笔记 ${title}`, exact: true }).click();
    await expect(editor).toContainText('本地未保存草稿');
    await uiPage.getByRole('button', { name: '保存文件', exact: true }).click();
    expect((await client.call('library.note', { libraryId, noteId: note.id })).content).toBe(
      current.content,
    );
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    const library = uiPage.getByRole('region', { name: '文献库', exact: true });
    await library.getByLabel('查找题录', { exact: true }).fill(`父题录-${title}`);
    await library.getByRole('option', { name: `查看题录 父题录-${title}`, exact: true }).click();
    const expand = uiPage.getByRole('button', { name: '展开右区', exact: true });
    if (await expand.isVisible()) await expand.click();
    await uiPage.getByRole('tab', { name: '文献详情', exact: true }).click();
    const child = uiPage.getByRole('region', { name: '题录笔记', exact: true });
    await child.getByRole('textbox', { name: '新笔记标题' }).fill(`子笔记-${title}`);
    await child.getByRole('button', { name: '创建空笔记并打开', exact: true }).click();
    const childEditor = uiPage.getByRole('textbox', {
      name: `文件内容 子笔记-${title}.md`,
      exact: true,
    });
    await childEditor.fill('题录所属正文');
    await uiPage.getByRole('button', { name: '保存文件', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await client.call('library.notes', { libraryId, sourceId: source.id })).notes.length,
      )
      .toBe(1);
    const childNote = (await client.call('library.notes', { libraryId, sourceId: source.id }))
      .notes[0]!;
    await expect
      .poll(
        async () =>
          (await client.call('library.note', { libraryId, noteId: childNote.id })).content,
      )
      .toBe('题录所属正文');
    await expect(instruction).toHaveValue('原会话草稿');
    await uiPage.screenshot({
      path: test.info().outputPath('notes-child-saved.png'),
      fullPage: true,
    });
    const path = test.info().outputPath('annotation-source.txt');
    await writeFile(path, '原材料摘录。');
    const imported = await client.call('library.importFiles', {
      batchId: randomUUID(),
      sourceId: source.id,
      paths: [path],
      storage: 'managed',
      purpose: 'body',
      version: 'published',
      origin: 'notes-ui',
    });
    await expect
      .poll(async () => (await client.call('library.batch', { batchId: imported.id })).batch.state)
      .toBe('completed');
    const attachment = (await client.call('library.attachments', { sourceId: source.id }))
      .attachments[0]!;
    const annotation = await client.call('library.saveReadingRecord', {
      recordId: randomUUID(),
      attachmentId: attachment.id,
      materialVersionId: attachment.materialVersionId,
      kind: 'note',
      quote: '原材料摘录。',
      body: '来源说明。',
    });
    await uiPage.getByRole('button', { name: '文献库', exact: true }).click();
    await library.getByRole('option', { name: `查看题录 父题录-${title}`, exact: true }).click();
    await uiPage.getByRole('tab', { name: '文献详情', exact: true }).click();
    await uiPage.getByRole('button', { name: `阅读记录 ${attachment.name}`, exact: true }).click();
    const records = uiPage.getByRole('region', { name: '阅读记录', exact: true });
    await armRpcGate(uiPage, 'library.createNote', '', true);
    await records.getByRole('button', { name: '转为库笔记', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await client.call('library.notes', { libraryId, sourceId: source.id })).notes.filter(
            (note) => note.origin?.id === annotation.id,
          ).length,
      )
      .toBe(1);
    await uiPage.getByRole('button', { name: `阅读记录 ${attachment.name}`, exact: true }).click();
    await expect(records).toHaveCount(0);
    await uiPage.getByRole('button', { name: `阅读记录 ${attachment.name}`, exact: true }).click();
    await records.getByRole('button', { name: '核查笔记创建结果', exact: true }).click();
    await expect(
      records.getByRole('button', { name: '按原输入重试创建', exact: true }),
    ).toHaveCount(0);
    await releaseRpcGate(uiPage);
    expect(
      (await client.call('library.notes', { libraryId, sourceId: source.id })).notes.filter(
        (note) => note.origin?.id === annotation.id,
      ),
    ).toHaveLength(1);
    const converted = (
      await client.call('library.notes', { libraryId, sourceId: source.id })
    ).notes.find((note) => note.origin?.id === annotation.id)!;
    expect(converted.origin).toEqual(annotation);
    await child.getByRole('button', { name: `打开笔记 ${converted.title}`, exact: true }).click();
    await uiPage.getByText('阅读批注来源', { exact: true }).click();
    const origin = uiPage.getByRole('region', { name: '笔记来源', exact: true });
    await expect(origin).toContainText('原材料摘录。');
    await client.call('library.changeTrash', {
      libraryId,
      requestId: randomUUID(),
      target: { kind: 'attachment', id: attachment.id },
      expectedRevision: 0,
      action: 'trash',
    });
    await origin.getByRole('button', { name: '打开来源', exact: true }).click();
    await expect(origin.getByRole('alert')).toBeVisible();
    expect(
      (await client.call('library.note', { libraryId, noteId: converted.id })).note.origin
        ?.materialVersionId,
    ).toBe(attachment.materialVersionId);
    await uiPage.screenshot({
      path: test.info().outputPath('notes-original-source.png'),
      fullPage: true,
    });
    await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await uiPage.getByRole('button', { name: '切换主题', exact: true }).click();
    await expect(uiPage.getByRole('button', { name: '切换主题', exact: true })).toHaveAttribute(
      'title',
      /深色/,
    );
    await uiPage.setViewportSize({ width: 1024, height: 768 });
    await expect(origin.getByRole('button', { name: '打开来源', exact: true })).toBeVisible();
    await uiPage.screenshot({
      path: test.info().outputPath('notes-dark-narrow.png'),
      fullPage: true,
    });
  } finally {
    client.dispose();
  }
});
