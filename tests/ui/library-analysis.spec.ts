import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createKernelClient } from '../../packages/client/dist/index.js';
import type { ResearchInputs, ResourceEvidence } from '../../packages/protocol/dist/index.js';
import {
  literatureAnalysisResponse,
  literatureAnalysisSource,
  literatureScoringResponse,
} from '../fixtures/literature-analysis-model.js';
import {
  requestedToolNames,
  type WorkflowRequest,
  workflowHandoff,
} from '../fixtures/research-workflow-model.js';
import { runningKernel } from '../kernel-fixture.js';
import { startModelKernel } from '../model-kernel.js';
import { createModelServer, type ModelServer } from '../model-server.js';
import { addProject, createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';
import { armRpcGate, installRpcGate, releaseRpcGate } from './rpc-gate.js';

for (const full of [true, false]) {
  test(`${full ? 'full manual' : 'score conversation'} analysis saves once and reopens from another project`, async ({
    uiPage: ui,
  }, info) => {
    const python = process.env.SCHOOLOOM_LITERATURE_PYTHON;
    assert(python, 'The real, prepared Python bridge must be selected.');
    const directory = process.env.SCHOOLOOM_UI_DATA_DIR;
    assert(directory);
    await mkdir(info.outputDir, { recursive: true });
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'literature-runtime.json'), JSON.stringify({ python }));
    let workflow: WorkflowRequest | undefined;
    let acceptance:
      | Omit<ResearchInputs['research.acceptAnalysis'], 'projectId' | 'sessionId'>
      | undefined;
    let converse = false;
    let model!: ModelServer;
    const handoff = workflowHandoff(() => {
      assert(workflow);
      return workflow;
    });
    model = await createModelServer({
      respond(input) {
        const tools = requestedToolNames(model);
        if (tools.has('submit_literature_analysis'))
          return (full ? literatureAnalysisResponse : literatureScoringResponse)(model)(input);
        if (acceptance)
          return input.calls.includes('accept_library_analysis')
            ? { text: '库成果和采用记录已核查。' }
            : { tool: { name: 'accept_library_analysis', input: acceptance } };
        if (converse) return { text: '继续讨论，保留未决的库保存请求。' };
        return handoff(input);
      },
    });
    const stop = await startModelKernel(directory, model.url);
    const client = createKernelClient(await runningKernel(directory));
    await client.connect();
    try {
      await client.call('provider.configure', { apiKey: 'synthetic-library-analysis-product' });
      await client.call('library.grant', {
        read: true,
        write: true,
        send: true,
        autoBackup: false,
      });
      const libraryId = (await client.call('library.status', {})).id;
      const original = info.outputPath(`paper-${randomUUID()}.txt`);
      await writeFile(original, literatureAnalysisSource);
      const batch = await client.call('library.importFiles', {
        batchId: randomUUID(),
        paths: [original],
        storage: 'managed',
        purpose: 'body',
        version: 'published',
        origin: 'analysis-product-test',
      });
      await expect
        .poll(async () => (await client.call('library.batch', { batchId: batch.id })).batch.state)
        .toBe('completed');
      const entry = (await client.call('library.batch', { batchId: batch.id })).entries[0];
      assert(entry?.sourceId && entry.attachmentId);
      const source = await client.call('library.get', { sourceId: entry.sourceId });
      const attachment = await client.call('library.attachment', {
        attachmentId: entry.attachmentId,
      });
      const materials: ResourceEvidence[] = [
        {
          ref: {
            source: 'library',
            attachmentId: attachment.id,
            materialVersionId: attachment.materialVersionId,
          },
          basis: attachment.materialVersionId,
        },
      ];
      const project = await client.call('project.create', {
        path: info.outputPath('origin-project'),
        trust: 'trusted',
      });
      await client.call('files.mkdir', {
        projectId: project.id,
        path: 'analysis',
        operationId: randomUUID(),
      });
      await installRpcGate(ui);
      await ui.goto(rendererUrl);
      await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
      await addProject(ui, project.path);
      await createSession(ui, { projectId: project.id });
      const sessionId = await ui
        .getByRole('button', { name: /^打开会话 /, pressed: true })
        .evaluate((button) => button.closest('li')?.getAttribute('data-session-id'));
      assert(sessionId);
      const scope = { projectId: project.id, sessionId };
      const instruction = full
        ? '请对当前论文做完整文献分析。'
        : '请只评价当前论文并保存评分和过程。';
      workflow = {
        graphId: 'scholoom.literature-analysis',
        version: '1',
        config: { outputDirectory: 'analysis', language: 'en-US', scoreOnly: !full },
        materials,
        text: instruction,
      };
      const composer = ui.getByRole('textbox', { name: '研究指令', exact: true });
      await composer.fill(instruction);
      await ui.getByRole('button', { name: '发送指令', exact: true }).click();
      await expect
        .poll(
          async () => {
            const run = (await client.call('workbench.snapshot', scope)).run;
            if (run?.state === 'failed' || run?.state === 'waiting')
              throw new Error(JSON.stringify(run));
            return run?.graph?.graphId === workflow?.graphId ? run?.state : undefined;
          },
          { timeout: 90000 },
        )
        .toBe('completed');
      const run = (await client.call('workbench.snapshot', scope)).run;
      assert(run?.graph?.libraryId === libraryId && run.graph.originInstructionId);
      expect(
        (await client.call('library.analyses', { libraryId, sourceId: source.id })).analyses,
      ).toEqual([]);
      const expand = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
      if (await expand.count()) await expand.click();
      const graph = ui.getByRole('region', { name: '研究进展', exact: true });
      await expect(graph.getByRole('button', { name: '保存到文献库', exact: true })).toHaveCount(1);
      let selected: ResearchInputs['research.acceptAnalysis'];
      if (full) {
        let beforeRequests = model.requests.length;
        await graph.getByRole('button', { name: '保存到文献库', exact: true }).click();
        const dialog = ui.getByRole('dialog', { name: '保存到文献库', exact: true });
        await expect(dialog).toContainText(source.metadata.title);
        await expect(dialog.getByRole('button', { name: '确认保存', exact: true })).toBeEnabled();
        await dialog
          .getByRole('textbox', { name: '项目采用用途（可选）' })
          .fill('核对可复现研究的采用依据');
        await ui.screenshot({ path: info.outputPath('save-light.png') });
        await dialog.getByRole('button', { name: '关闭保存到文献库' }).press('Escape');
        await expect(dialog).not.toBeVisible();
        await expect(
          graph.getByRole('button', { name: '保存到文献库', exact: true }),
        ).toBeFocused();
        await ui.getByRole('button', { name: '切换主题', exact: true }).click();
        await ui.getByRole('button', { name: '切换主题', exact: true }).click();
        await graph.getByRole('button', { name: '保存到文献库', exact: true }).press('Enter');
        await expect(dialog.getByRole('textbox', { name: '项目采用用途（可选）' })).toHaveValue(
          '核对可复现研究的采用依据',
        );
        await expect(dialog.getByRole('button', { name: '确认保存', exact: true })).toBeEnabled();
        await ui.screenshot({ path: info.outputPath('save-dark.png') });
        const viewport = ui.viewportSize();
        await ui.setViewportSize({ width: 1000, height: 760 });
        await ui.screenshot({ path: info.outputPath('save-narrow.png') });
        if (viewport) await ui.setViewportSize(viewport);
        await armRpcGate(ui, 'research.acceptAnalysis');
        await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
        await expect
          .poll(() => ui.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
          .toBe(true);
        selected = await ui.evaluate(
          () => JSON.parse(Reflect.get(globalThis, '__scholoomRpcGate').held.payload).params,
        );
        const rejected = selected;
        const blocked = join(directory, 'library', 'analyses', selected.analysisId);
        await writeFile(blocked, 'Controlled non-directory blocks publication.');
        await releaseRpcGate(ui);
        await expect(dialog).toContainText('保存被拒绝');
        await rename(blocked, info.outputPath('preserved-publication-obstacle'));
        await dialog.getByRole('button', { name: '放弃已拒绝请求' }).click();
        await graph.getByRole('button', { name: '保存到文献库', exact: true }).click();
        await expect(dialog.getByRole('button', { name: '确认保存', exact: true })).toBeEnabled();
        await armRpcGate(ui, 'research.acceptAnalysis');
        await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
        await expect
          .poll(() => ui.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
          .toBe(true);
        selected = await ui.evaluate(
          () => JSON.parse(Reflect.get(globalThis, '__scholoomRpcGate').held.payload).params,
        );
        expect(selected.requestId).not.toBe(rejected.requestId);
        expect(
          (
            await client.call('library.analysisReceipt', {
              libraryId,
              requestId: rejected.requestId,
            })
          ).state,
        ).toBe('rejected');
        const occupied = join(
          project.path,
          'research',
          'analysis-adoptions',
          `${selected.requestId}.md`,
        );
        await mkdir(join(project.path, 'research', 'analysis-adoptions'), { recursive: true });
        await writeFile(occupied, 'Existing user material must survive.');
        await releaseRpcGate(ui);
        await expect(dialog).toContainText('记录失败，库成果保留');
        expect(await readFile(occupied, 'utf8')).toBe('Existing user material must survive.');
        await rename(occupied, info.outputPath('preserved-user-material.md'));
        expect(model.requests.length).toBe(beforeRequests);
        await dialog.getByRole('button', { name: '关闭', exact: true }).click();
        converse = true;
        await composer.fill('继续讨论，先保留未决的保存请求。');
        await ui.getByRole('button', { name: '发送指令', exact: true }).click();
        await expect
          .poll(
            async () => {
              const current = (await client.call('workbench.snapshot', scope)).run;
              return current?.id !== run.id && !current?.graph ? current?.state : undefined;
            },
            { timeout: 45000 },
          )
          .toBe('completed');
        const recovery = ui.getByRole('button', { name: /^核查文献库保存 ·/ });
        await expect(recovery).toHaveCount(1);
        await recovery.click();
        await dialog.getByRole('button', { name: '核查保存结果' }).click();
        await expect(dialog).toContainText('文献库：已保存');
        beforeRequests = model.requests.length;
        await armRpcGate(ui, 'research.acceptAnalysis', '', true);
        await dialog.getByRole('button', { name: '补全项目采用记录' }).click();
        await expect
          .poll(() => ui.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
          .toBe(true);
        await dialog.getByRole('button', { name: '关闭', exact: true }).click();
        await ui.getByRole('button', { name: '收起会话', exact: true }).click();
        await createSession(ui, { projectId: project.id });
        await releaseRpcGate(ui, true);
        await composer.fill('另一会话草稿不可被迟到回执覆盖');
        await client.call('session.archive', { ...scope, archived: true });
        await ui.reload();
        await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
        if (await expand.count()) await expand.click();
        await recovery.click();
        await expect(dialog.getByRole('textbox', { name: '项目采用用途（可选）' })).toHaveValue(
          '核对可复现研究的采用依据',
        );
        await dialog.getByRole('button', { name: '核查保存结果' }).click();
        await expect(dialog).toContainText('文献库：已保存');
        await dialog.getByRole('button', { name: '补全项目采用记录' }).click();
        await expect(dialog).toContainText('项目采用：已记录');
        await dialog.getByRole('button', { name: '关闭', exact: true }).click();
        expect(model.requests.length).toBe(beforeRequests);
      } else {
        const call = (
          await client.call('research.graphCalls', {
            ...scope,
            instructionId: run.graph.originInstructionId,
            limit: 1,
          })
        ).calls[0];
        assert(call);
        selected = {
          ...scope,
          originSessionId: sessionId,
          invocationId: call.call.invocationId,
          runId: run.id,
          libraryId,
          requestId: randomUUID(),
          analysisId: randomUUID(),
          expectedRevision: 0,
          purpose: { kind: 'general' },
        };
        const { projectId: _project, sessionId: _session, ...tool } = selected;
        acceptance = tool;
        await composer.fill('请把刚才完成的评分明确保存到文献库，作为通用成果。');
        await ui.getByRole('button', { name: '发送指令', exact: true }).click();
        await expect
          .poll(
            async () =>
              (
                await client.call('library.analysisReceipt', {
                  libraryId,
                  requestId: selected.requestId,
                })
              ).state,
            { timeout: 45000 },
          )
          .toBe('committed');
        await expect
          .poll(async () => (await client.call('workbench.snapshot', scope)).run?.state, {
            timeout: 45000,
          })
          .toBe('completed');
      }
      const summaries = (await client.call('library.analyses', { libraryId, sourceId: source.id }))
        .analyses;
      expect(summaries).toHaveLength(1);
      const summary = summaries[0];
      assert(summary);
      expect(summary.id).toBe(selected.analysisId);
      expect(summary.mode).toBe(full ? 'full' : 'score_only');
      const role = full ? 'digest' : 'score';
      const stored = await client.call('library.readAnalysis', {
        libraryId,
        analysisId: summary.id,
        revision: summary.revision,
        role,
      });
      const filename = full ? 'digest.md' : 'literature_score.json';
      expect(stored.text).toBe(await readFile(join(project.path, 'analysis', filename), 'utf8'));
      await rename(join(project.path, 'analysis'), info.outputPath('moved-original-analysis'));
      await client.call('library.changeTrash', {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'attachment', id: attachment.id },
        expectedRevision: 0,
        action: 'trash',
      });
      const collapse = ui.getByRole('button', { name: '收起会话', exact: true });
      if (await collapse.count()) await collapse.click();
      const other = await client.call('project.create', {
        path: info.outputPath('other-project'),
        trust: 'trusted',
      });
      await addProject(ui, other.path);
      await createSession(ui, { projectId: other.id });
      await composer.fill('跨项目保持的指令草稿');
      await ui.getByRole('button', { name: '文献库', exact: true }).click();
      const library = ui.getByRole('region', { name: '文献库', exact: true });
      await library.getByLabel('查找题录', { exact: true }).fill(source.metadata.title);
      await library.getByRole('option').filter({ hasText: source.metadata.title }).click();
      const right = ui.getByRole('button', { name: '展开右区', exact: true });
      if (await right.isVisible()) await right.click();
      await ui.getByRole('tab', { name: '文献详情', exact: true }).click();
      const analyses = ui.getByRole('region', { name: '分析成果', exact: true });
      await analyses.getByRole('button', { name: '分析成果', exact: true }).click();
      await expect(analyses).toContainText(
        full ? '采用用途：核对可复现研究的采用依据' : '通用分析',
      );
      await analyses.getByRole('button', { name: /^查看/ }).click();
      await expect(analyses.getByRole('status', { name: '分析来源状态' })).toContainText(
        '原文已删除',
      );
      if (!full)
        await expect(analyses.getByRole('button', { name: '打开文献解读' })).toHaveCount(0);
      await ui.screenshot({ path: info.outputPath('analysis-details.png') });
      if (full) {
        await armRpcGate(ui, 'resources.describe', '', true);
        await analyses.getByRole('button', { name: '打开文献解读', exact: true }).click();
        await expect
          .poll(() => ui.evaluate(() => !!Reflect.get(globalThis, '__scholoomRpcGate')?.held))
          .toBe(true);
        const emptyTitle = `尚无分析-${randomUUID().slice(0, 8)}`;
        const empty = await client.call('library.ingest', {
          batchId: randomUUID(),
          json: JSON.stringify([{ title: emptyTitle }]),
          version: 'published',
          origin: 'empty-analysis-product',
        });
        await expect
          .poll(async () => (await client.call('library.batch', { batchId: empty.id })).batch.state)
          .toBe('completed');
        await library.getByLabel('查找题录', { exact: true }).fill(emptyTitle);
        await library.getByRole('option').filter({ hasText: emptyTitle }).click();
        await releaseRpcGate(ui);
        await expect(
          ui.getByRole('textbox', { name: '文件内容 digest.md', exact: true }),
        ).toHaveCount(0);
        await armRpcGate(ui, 'library.analyses');
        await analyses.getByRole('button', { name: '分析成果', exact: true }).click();
        await expect(analyses).toContainText('正在读取分析成果');
        await ui.screenshot({ path: info.outputPath('analysis-waiting.png') });
        await releaseRpcGate(ui);
        await expect(analyses).toContainText('还没有已保存的分析成果');
        await ui.screenshot({ path: info.outputPath('analysis-empty.png') });
        await library.getByLabel('查找题录', { exact: true }).fill(source.metadata.title);
        await library.getByRole('option').filter({ hasText: source.metadata.title }).click();
        await analyses.getByRole('button', { name: '分析成果', exact: true }).click();
        await analyses.getByRole('button', { name: /^查看/ }).click();
      }
      await analyses
        .getByRole('button', { name: full ? '打开文献解读' : '打开评分', exact: true })
        .click();
      const editor = ui.getByRole('textbox', {
        name: `文件内容 ${role}.${full ? 'md' : 'json'}`,
        exact: true,
      });
      await expect(editor).toContainText(
        stored.text.split('\n').find((line) => line.trim().length > 10)!,
      );
      await expect(editor).toHaveAttribute('contenteditable', 'false');
      await expect(composer).toHaveValue('跨项目保持的指令草稿');
      await expect(
        ui
          .locator(`[data-project-id="${other.id}"]`)
          .getByRole('button', { name: /^打开会话 /, pressed: true }),
      ).toHaveCount(1);
      await ui.screenshot({ path: info.outputPath('library-reopened.png') });
      await writeFile(
        info.outputPath('acceptance-facts.json'),
        JSON.stringify(
          {
            selected,
            summary,
            runId: run.id,
            libraryId,
            role,
            modelRequests: model.requests.length,
          },
          null,
          2,
        ),
      );
    } finally {
      client.dispose();
      await stop();
      await model.close();
    }
  });
}
