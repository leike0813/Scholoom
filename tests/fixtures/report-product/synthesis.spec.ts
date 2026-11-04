import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createKernelClient } from '../../../packages/client/dist/index.js';
import { decodeReportHeader } from '../../../packages/editor/dist/node.js';
import { businessSchemas } from '../../../packages/protocol/dist/business.js';
import type { ResourceEvidence } from '../../../packages/protocol/dist/resources.js';
import { runningKernel } from '../../kernel-fixture.js';
import { startModelKernel } from '../../model-kernel.js';
import { createModelServer, type ModelServer } from '../../model-server.js';
import { addProject, createSession, expect, test } from '../../ui/fixture.js';
import { rendererUrl } from '../../ui/renderer-url.js';
import {
  requestedToolNames,
  type WorkflowRequest,
  workflowHandoff,
} from '../research-workflow-model.js';

test('production synthesis reviews evidence through the installed report and resumes the original invocation', async ({
  uiPage: ui,
  uiHost,
  uiRpc,
}, info) => {
  test.setTimeout(240000);
  const directory = process.env.SCHOOLOOM_UI_DATA_DIR;
  assert(directory && process.env.SCHOOLOOM_REPORT_PRODUCT_RUN);
  await mkdir(info.outputDir, { recursive: true });
  const root = info.outputPath('project');
  const materials: ResourceEvidence[] = [];
  let selected = false;
  let answers = 0;
  let workflow!: WorkflowRequest;
  let model!: ModelServer;
  const handoff = workflowHandoff(() => workflow);
  model = await createModelServer({
    respond: (input) => {
      if (!requestedToolNames(model).has('submit_literature_synthesis')) return handoff(input);
      const active = selected ? materials.slice(0, 1) : materials;
      const source = active[input.calls.filter((name) => name === 'read_context_resource').length];
      if (source)
        return {
          tool: {
            name: 'read_context_resource',
            input: { ...source, encoding: 'utf8', limit: 1024 },
          },
        };
      answers++;
      return {
        tool: {
          name: 'submit_literature_synthesis',
          input: {
            process:
              answers === 1
                ? '已取得两个不同条件样本，等待人工决定纳入范围。'
                : '只依据已确认纳入的材料复核单样本结论。',
            ...(answers === 2
              ? {
                  report:
                    '# 已审核综合\n只纳入样本A=42，不对未纳入材料作结论；单样本不能推广，下一步独立复验。',
                }
              : {}),
            next: answers === 1 ? 'synthesize' : answers === 2 ? 'review' : 'deliver',
          },
        },
      };
    },
  });
  let stop: (() => Promise<void>) | undefined;
  let client: ReturnType<typeof createKernelClient> | undefined;
  let primaryError: unknown;
  const cleanupErrors: string[] = [];
  const evidence: Record<string, unknown> = {
    host: uiHost,
    model: 'controlled loopback HTTP',
    graph: 'production synthesis@2',
    reports: 'installed C/M/P and WorkerDOM',
    phases: [],
  };
  try {
    stop = await startModelKernel(directory, model.url);
    client = createKernelClient(await runningKernel(directory));
    await client.connect();
    const kernel = client;
    await kernel.call('provider.configure', { apiKey: 'synthetic-synthesis-review' });
    const project = await kernel.call('project.create', { path: root, trust: 'trusted' });
    await kernel.call('library.grant', { read: true, write: true, send: true, autoBackup: false });
    for (const [name, content] of [
      ['a.txt', '纳入样本A=42，条件甲，n=1。'],
      ['b.txt', '排除样本B=17，条件乙，n=1。'],
    ] as const) {
      const path = info.outputPath(name);
      await writeFile(path, content);
      const batch = await kernel.call('library.importFiles', {
        batchId: randomUUID(),
        paths: [path],
        storage: 'linked',
        purpose: '正文',
        version: 'unspecified',
        origin: 'isolated-synthesis-review-test',
      });
      await expect
        .poll(async () => (await kernel.call('library.batch', { batchId: batch.id })).batch.state)
        .toBe('completed');
      const imported = (await kernel.call('library.batch', { batchId: batch.id })).entries[0]!;
      assert(imported.attachmentId);
      const attachment = await kernel.call('library.attachment', {
        attachmentId: imported.attachmentId,
      });
      const descriptor = await kernel.call('resources.describe', {
        locator: {
          source: 'library',
          attachmentId: attachment.id,
          materialVersionId: attachment.materialVersionId,
        },
      });
      materials.push({ ref: descriptor.ref, basis: descriptor.basis });
    }
    await ui.goto(rendererUrl);
    await addProject(ui, root);
    await createSession(ui, { projectId: project.id });
    const sessionId = await ui
      .getByRole('button', { name: /^打开会话 /, pressed: true })
      .evaluate((button) => button.closest('li')?.getAttribute('data-session-id'));
    assert(sessionId);
    const scope = { projectId: project.id, sessionId };
    const snapshot = () => kernel.call('workbench.snapshot', scope);
    const waitFor = async (state: string) =>
      expect
        .poll(
          async () => {
            const current = (await snapshot()).run;
            if (current?.state === 'failed') throw new Error(JSON.stringify(current));
            return current?.state;
          },
          { timeout: 45000 },
        )
        .toBe(state);
    workflow = {
      graphId: 'scholoom.project-literature-synthesis',
      version: '2',
      config: {
        question: '核对两个不同条件的样本，由我审核纳入范围后保存综合。',
        reportTarget: { kind: 'create', path: 'report.md' },
        processTarget: { kind: 'create', path: 'process.md' },
        requireIndependentReview: false,
      },
      materials,
      text: '请综合已有两个样本，先让我审核证据与纳入范围，再继续保存结论。',
    };
    const composer = ui.getByRole('textbox', { name: '研究指令', exact: true });
    await composer.fill(workflow.text);
    await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    await waitFor('waiting');
    const waiting = (await snapshot()).run!;
    expect(waiting.graphProgress).toMatchObject({
      kind: 'graph.waiting',
      wait: { nodeKey: 'evidence-review-wait' },
    });
    assert(waiting.graphProgress?.kind === 'graph.waiting');
    const originalWait = waiting.graphProgress.wait.waitId;
    const entry = waiting.graphProgress!.evidence.roleResults!.find(
      (item) => item.role === 'evidence-review',
    )!.result.resource;
    const original = await kernel.call('resources.report', { ref: entry.ref, basis: entry.basis });
    expect(original.manifest.sources).toEqual(materials);
    const expand = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
    if (await expand.count()) await expand.click();
    await ui
      .getByRole('button', { name: '打开当前成果 evidence-review.html', exact: true })
      .click();
    const frame = ui.frameLocator('iframe[title="交互报告"]');
    await expect(frame.getByRole('heading', { name: '审核综合证据', exact: true })).toBeVisible({
      timeout: businessSchemas['resources.reportOpen'].semantics.waitMs,
    });
    await expect(frame.getByRole('blockquote').nth(0)).toContainText('纳入样本A=42');
    await expect(frame.getByRole('blockquote').nth(1)).toContainText('排除样本B=17');
    const boxes = frame.getByRole('checkbox');
    await boxes.nth(0).uncheck();
    await boxes.nth(1).uncheck();
    await frame.getByRole('button', { name: '保存选择并附加', exact: true }).click();
    await expect(frame.getByRole('status')).toContainText('至少纳入');
    expect((await snapshot()).run?.id).toBe(waiting.id);
    await boxes.nth(0).check();
    await frame
      .getByRole('textbox', { name: '审核说明', exact: true })
      .fill('条件不同，本次只纳入样本A。');
    await expect(frame.getByRole('status')).toContainText('已填写审核说明');
    await ui.screenshot({ path: info.outputPath('evidence-review-actions.png'), fullPage: true });
    await frame
      .getByRole('heading', { name: '审核综合证据', exact: true })
      .scrollIntoViewIfNeeded();
    await ui.screenshot({ path: info.outputPath('evidence-review-light.png'), fullPage: true });
    await ui.getByRole('button', { name: '切换主题', exact: true }).click();
    await ui.getByRole('button', { name: '切换主题', exact: true }).click();
    await expect(ui.locator('html')).toHaveAttribute('data-theme', 'dark');
    await ui.screenshot({ path: info.outputPath('evidence-review-dark.png'), fullPage: true });
    await ui.setViewportSize({ width: 1000, height: 720 });
    await ui.getByRole('button', { name: '折叠右区', exact: true }).click();
    await ui.screenshot({ path: info.outputPath('evidence-review-narrow.png'), fullPage: true });
    await ui.setViewportSize({ width: 1280, height: 720 });
    await ui.getByRole('button', { name: '展开右区', exact: true }).click();
    await ui.getByRole('button', { name: '切换主题', exact: true }).click();
    // Destroy the actual report view; its selected set and note must survive exact-version reopen.
    await ui.getByRole('button', { name: '关闭 evidence-review.html', exact: true }).click();
    const requests = model.requests.length;
    await ui.reload();
    await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    expect((await snapshot()).run?.graphProgress).toMatchObject({
      kind: 'graph.waiting',
      wait: { waitId: originalWait },
    });
    expect(model.requests).toHaveLength(requests);
    const reopenExpand = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
    if (await reopenExpand.count()) await reopenExpand.click();
    await ui
      .getByRole('button', { name: '打开当前成果 evidence-review.html', exact: true })
      .click();
    await expect(frame.getByRole('heading', { name: '审核综合证据', exact: true })).toBeVisible({
      timeout: 35000,
    });
    await expect(boxes.nth(0)).toBeChecked();
    await expect(boxes.nth(1)).not.toBeChecked();
    await expect(frame.getByRole('textbox', { name: '审核说明', exact: true })).toHaveValue(
      '条件不同，本次只纳入样本A。',
    );
    await frame.getByRole('button', { name: '保存选择并附加', exact: true }).click();
    await expect(ui.getByRole('region', { name: '附加上下文', exact: true })).toContainText(
      '2 个附加项',
    );
    await composer.fill('请保存本次审核选择并继续综合。');
    selected = true;
    await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    await waitFor('completed');
    const completed = (await snapshot()).run!;
    expect(completed.id).toBe(waiting.id);
    expect(completed.graphProgress!.evidence.inputs).toEqual([materials[0]]);
    const sent = (await snapshot()).messages.filter((item) => item.role === 'user').at(-1)!;
    expect(
      sent.contextItems?.filter((item) => item.kind === 'object').map((item) => item.objectId),
    ).toEqual(['confirm-selection', 'material-0']);
    const roles = completed.graphProgress!.evidence.roleResults!;
    expect(roles.map((item) => item.role).sort()).toEqual([
      'evidence-review',
      'evidence-selection',
      'process',
      'report',
    ]);
    const selection = roles.find((item) => item.role === 'evidence-selection')!.result.resource;
    const selectionRead = await kernel.call('resources.read', {
      ref: selection.ref,
      basis: selection.basis,
      encoding: 'utf8',
      limit: 262144,
    });
    expect(decodeReportHeader(selectionRead.data).sources).toEqual([materials[0]]);
    expect(selectionRead.data).not.toContain('排除样本B=17');
    expect(await readFile(join(root, 'report.md'), 'utf8')).toContain('样本A=42');
    expect(await readFile(join(root, 'report.md'), 'utf8')).not.toContain('样本B');
    const calls = await kernel.call('research.graphCalls', scope);
    expect(calls.calls).toHaveLength(1);
    expect(calls.calls[0]?.executions[0]?.check.delivery).toBe('usable');
    const showCompleted = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
    if (await showCompleted.count()) await showCompleted.click();
    await ui
      .getByRole('button', { name: '打开当前成果 evidence-selection.html', exact: true })
      .click();
    await expect(frame.getByRole('heading', { name: '已保存的纳入选择', exact: true })).toBeVisible(
      { timeout: 35000 },
    );
    await expect(
      frame.getByText('审核说明：条件不同，本次只纳入样本A。', { exact: true }),
    ).toBeVisible();
    await ui.screenshot({ path: info.outputPath('saved-selection.png'), fullPage: true });
    const count = model.requests.length;
    await composer.fill('撤权后保留这份未发送草稿。');
    await kernel.call('library.grant', {
      read: false,
      write: true,
      send: false,
      autoBackup: false,
    });
    await expect(frame.getByRole('heading', { name: '已保存的纳入选择', exact: true })).toHaveCount(
      0,
    );
    await expect(composer).toHaveValue('撤权后保留这份未发送草稿。');
    await expect(
      kernel.call('resources.report', { ref: selection.ref, basis: selection.basis }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    expect(model.requests).toHaveLength(count);
    Object.assign(evidence, {
      scope,
      waiting,
      completed,
      sent,
      selection,
      calls,
      modelRequests: count,
    });
  } catch (error) {
    primaryError = error;
    evidence.failure = String(error);
  } finally {
    try {
      for (const name of ['evidence-review.html', 'evidence-selection.html']) {
        const close = ui.getByRole('button', { name: `关闭 ${name}`, exact: true });
        if (await close.count()) await close.click();
      }
      await uiRpc.save(info);
    } catch (error) {
      cleanupErrors.push(String(error));
    }
    client?.dispose();
    try {
      await stop?.();
    } catch (error) {
      cleanupErrors.push(String(error));
    }
    await model.close();
    await writeFile(
      info.outputPath('synthesis-evidence.json'),
      JSON.stringify({ ...evidence, cleanupErrors }, null, 2),
      { mode: 0o600 },
    );
  }
  if (primaryError) throw primaryError;
  if (cleanupErrors.length) throw new Error(cleanupErrors.join('\n'));
});
