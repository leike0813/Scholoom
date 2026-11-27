import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, type ElectronApplication } from '@playwright/test';
import { startKernelServer } from '../../apps/kernel/dist/server.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { protocolVersion } from '../../packages/protocol/dist/index.js';
import { closeDesktop } from '../desktop-fixture.js';
import {
  createKernelSessionPort,
  startEmbeddablePanelFixture,
} from '../fixtures/embeddable-agent-panel/server.mjs';
import {
  requestedToolNames,
  type WorkflowRequest,
  workflowHandoff,
} from '../fixtures/research-workflow-model.js';
import { createModelServer, type ModelServer } from '../model-server.js';
import { taskGraphIntegration } from '../task-graph-integration-fixture.js';
import { createSession, expect, test } from './fixture.js';
import { rendererOrigin } from './renderer-url.js';

// Receipt loss, cancellation, changed materials and competing instructions remain covered by the
// kernel integration specs. This Browser/Electron test owns the natural handoff and graph UI.
test('a natural request hands off to the real calibration worker and preserves the report', async ({
  page,
  uiHost,
}, info) => {
  test.setTimeout(90_000);
  let workflow: WorkflowRequest | undefined;
  let model!: ModelServer;
  model = await createModelServer({
    respond: async (input) => {
      const tools = requestedToolNames(model);
      assert(tools.has('start_research_workflow'));
      assert(!tools.has('submit_literature_synthesis'));
      return workflowHandoff(() => {
        assert(workflow);
        return workflow;
      })(input);
    },
  });
  const f = await taskGraphIntegration(info.outputPath('i1'), model.url);
  const { app, root, project } = f;
  workflow = {
    graphId: f.description.definition.graphId,
    version: f.description.definition.version,
    config: f.input.config,
    materials: [f.source, f.library].map(({ ref, basis }) => ({ ref, basis })),
    text: '核对项目与库中的合成样本，保留样本量限制并保存校准报告。',
  };
  const status = {
    protocolVersion,
    nodeVersion: process.versions.node,
    processId: process.pid,
    instanceId: crypto.randomUUID(),
    dataDirectory: join(root, 'profile'),
    startedAt: new Date().toISOString(),
    state: 'running' as const,
  };
  const kernel = await startKernelServer(status, () => app.close(), app);
  const endpoint = { ...status, url: kernel.url, token: kernel.token };
  const proxy = createServer(async (request, response) => {
    try {
      if (request.url === '/__scholoom/kernel/bootstrap') {
        response
          .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ state: 'running', endpoint }));
        return;
      }
      const result = await fetch(new URL(request.url ?? '/', rendererOrigin));
      response
        .writeHead(result.status, {
          'Content-Type': result.headers.get('content-type') ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
        })
        .end(Buffer.from(await result.arrayBuffer()));
    } catch {
      response.writeHead(502).end();
    }
  });
  let desktop: ElectronApplication | undefined;
  try {
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}/`;
    let ui = page;
    if (uiHost === 'electron') {
      desktop = await _electron.launch({
        args: [
          `--user-data-dir=${info.outputPath('electron-profile')}`,
          fileURLToPath(new URL('../../apps/desktop', import.meta.url)),
        ],
        env: {
          ...process.env,
          ELECTRON_RENDERER_URL: url,
          SCHOOLOOM_DATA_DIR: join(root, 'desktop'),
          SCHOOLOOM_NODE_EXECUTABLE: process.execPath,
        },
      });
      ui = await desktop.firstWindow();
      await ui.waitForURL(url);
    } else await ui.goto(url);
    const submitted: { instructionId: string }[] = [];
    const methods: string[] = [];
    ui.on('websocket', (socket) =>
      socket.on('framesent', ({ payload }) => {
        const frame = JSON.parse(payload.toString());
        methods.push(String(frame.method));
        if (frame.method === 'session.send') submitted.push(frame.params);
      }),
    );
    await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await createSession(ui, { projectId: project.id });
    const sessionId = await ui
      .getByRole('button', { name: /^打开会话 /, pressed: true })
      .evaluate((button) => button.closest('li')?.getAttribute('data-session-id'));
    assert(sessionId);
    const scope = { projectId: project.id, sessionId };
    const taskBefore = await app.call('tasks.read', { task: f.input.task });
    const prompt = '请比较项目来源与库来源里的两个样本，保存校准报告，并说明样本量限制。';
    const composer = ui.getByRole('textbox', { name: '研究指令', exact: true });
    await composer.fill(prompt);
    await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    await expect
      .poll(
        async () => {
          const run = (await app.snapshot(scope)).run;
          if (run?.state === 'failed') throw new Error(JSON.stringify(run));
          return run?.state;
        },
        { timeout: 30000 },
      )
      .toBe('waiting');
    await expect.poll(() => submitted.length).toBe(1);
    const submittedInstruction = submitted[0];
    assert(submittedInstruction);
    const original = await app.harness.executions({
      ...scope,
      instructionId: submittedInstruction.instructionId,
    });
    expect(original.runs).toHaveLength(1);
    expect(original.runs[0]).toMatchObject({ state: 'completed' });
    expect(original.runs[0]?.graph).toBeUndefined();

    const graphCall = (await app.call('research.graphCalls', scope)).calls[0];
    assert(graphCall);
    expect(graphCall.call).toMatchObject({
      projectId: project.id,
      sessionId,
      graphId: workflow.graphId,
      version: workflow.version,
      config: workflow.config,
      materials: workflow.materials,
      text: workflow.text,
    });
    expect(graphCall.executions).toHaveLength(1);
    const execution = graphCall.executions[0];
    assert(execution);
    const graphRun = execution.run;
    expect(graphRun).toMatchObject({ state: 'waiting' });
    expect(graphRun.graph?.originInstructionId).toBe(graphCall.call.instructionId);
    expect(graphRun.graphProgress?.evidence.reads).toEqual(
      expect.arrayContaining([f.source, f.library].map(({ ref, basis }) => ({ ref, basis }))),
    );
    expect(graphRun.graphProgress?.evidence.reads).toHaveLength(2);
    const snapshot = await app.snapshot(scope);
    expect(
      snapshot.messages
        .filter((message) => message.role === 'user' && !message.origin)
        .map((message) => message.text),
    ).toEqual([prompt]);
    expect(snapshot.messages.some((message) => message.origin === 'agent')).toBe(true);

    const dock = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
    await dock.click();
    const graph = ui.getByRole('region', { name: '研究进展', exact: true });
    await expect(graph).toContainText('研究进展');
    await expect(
      graph.getByRole('button', { name: '打开当前成果 report.md', exact: true }),
    ).toBeVisible();
    await expect(ui.getByRole('form', { name: '运行科研图', exact: true })).toHaveCount(0);
    await expect(ui.getByRole('textbox', { name: 'JSON 配置', exact: true })).toHaveCount(0);

    const reportPath = join(project.path, 'report.md');
    const report = await readFile(reportPath, 'utf8');
    for (const fragment of ['Mechanism calibration', '结果42', '结果17'])
      expect(report).toContain(fragment);
    const draft = '等待补充的研究问题';
    await composer.fill(draft);
    await graph.getByRole('button', { name: '打开当前成果 report.md', exact: true }).click();
    await expect(
      ui.getByRole('textbox', { name: '文件内容 report.md', exact: true }),
    ).toContainText('结果42');

    await ui.reload();
    await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await expect(composer).toHaveValue(draft);
    const expand = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
    if (await expand.count()) await expand.click();
    await expect(graph.getByRole('region', { name: '研究成果' })).toBeVisible();

    const frontend = process.env.SCHOOLOOM_AGENT_UI_FRONTEND;
    if (frontend) {
      const client = createKernelClient(endpoint);
      await client.connect();
      const external = await startEmbeddablePanelFixture({
        staticRoot: frontend,
        port: await createKernelSessionPort({
          ...scope,
          client,
        }),
      });
      const outside = await page.context().newPage();
      try {
        await outside.goto(external.url);
        const outsidePanel = outside.getByRole('region', { name: 'Agent 会话', exact: true });
        await expect(outsidePanel).toContainText('等待输入');
        const question = (await app.snapshot(scope)).run?.graph?.wait?.prompt;
        assert(question);
        await expect(graph).toContainText(question);
        await expect(outsidePanel).toContainText(question);
        const otherInput = outsidePanel.getByRole('textbox', { name: '研究指令' });
        await otherInput.fill('{"confirm":true}');
        await outsidePanel.getByRole('button', { name: '发送指令' }).click();
        await expect(outsidePanel).toContainText('执行结束', { timeout: 20_000 });
        await expect(graph).toContainText('执行结束', { timeout: 20_000 });
        await expect(composer).toHaveValue(draft);
        const reportCard = outsidePanel.getByRole('button', { name: '在独立页打开报告' });
        await reportCard.click();
        await expect(outside.getByRole('region', { name: '独立成果视图' })).toContainText('结果42');
        await outside.screenshot({ path: info.outputPath('external-report.png') });
        const messages = (await app.snapshot(scope)).messages;
        expect(
          messages.filter((item) => item.role === 'user' && item.text === '{"confirm":true}'),
        ).toHaveLength(1);
        await expect(otherInput).toHaveValue('');
        await otherInput.fill('打开失败时保留的草稿');
        client.dispose();
        await reportCard.click();
        await expect(outsidePanel.getByRole('alert')).toBeVisible();
        await expect(otherInput).toHaveValue('打开失败时保留的草稿');
        await expect(composer).toHaveValue(draft);
      } finally {
        await outside.close();
        await external.close();
        client.dispose();
      }
    } else {
      await composer.fill('{"confirm":true}');
      await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    }
    await expect
      .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20000 })
      .toBe('completed');
    await expect(graph).toContainText('执行结束');
    const completed = (await app.call('research.graphCalls', scope)).calls[0];
    expect(completed?.executions[0]).toMatchObject({
      run: { id: graphRun.id, state: 'completed' },
      check: { delivery: 'usable', researchAssessment: 'notAssessed' },
    });
    expect(await readFile(reportPath, 'utf8')).toBe(report);
    expect(model.requests).toHaveLength(4);
    expect(methods).not.toContain('tasks.runGraph');

    const taskAfterGraph = await app.call('tasks.read', { task: f.input.task });
    expect(taskAfterGraph.content).toBe(taskBefore.content);
    expect(taskAfterGraph.metadata).toEqual(taskBefore.metadata);
    const collapse = ui.getByRole('button', { name: '收起会话', exact: true });
    if (await collapse.count()) await collapse.click();
    await ui.getByRole('tab', { name: '任务', exact: true }).click();
    await ui.getByRole('option', { name: /^I1比较任务 / }).click();
    const detail = ui.getByRole('region', { name: '研究任务详情', exact: true });
    await expect(detail.getByRole('button', { name: '运行科研图', exact: true })).toHaveCount(0);
    await detail.getByRole('button', { name: '关联现有材料', exact: true }).click();
    const association = ui.getByRole('form', { name: '关联任务材料' });
    await association.getByRole('textbox', { name: '项目内材料路径' }).fill('report.md');
    await association.getByRole('combobox', { name: '材料用途' }).selectOption('result');
    await association.getByRole('button', { name: '保存关联', exact: true }).click();
    await expect(association).toHaveCount(0);
    const associated = await app.call('tasks.read', { task: f.input.task });
    expect(associated.content).toContain('目标：核对两个样本');
    expect(associated.metadata.links?.some((link) => link.role === 'result')).toBe(true);
    await ui.screenshot({ path: info.outputPath('task-graph-i1.png') });
  } finally {
    if (desktop) await closeDesktop(desktop);
    await new Promise<void>((resolve, reject) =>
      proxy.close((error) => (error ? reject(error) : resolve())),
    );
    await kernel.stop();
    await model.close();
  }
});
