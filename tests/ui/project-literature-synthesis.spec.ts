import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createKernelClient } from '../../packages/client/dist/index.js';
import type { TaskMetadata } from '../../packages/protocol/dist/projects.js';
import type { ResourceEvidence } from '../../packages/protocol/dist/resources.js';
import { synthesisModelResponse } from '../fixtures/project-literature-synthesis-model.js';
import {
  requestedToolNames,
  type WorkflowRequest,
  workflowHandoff,
} from '../fixtures/research-workflow-model.js';
import { runningKernel } from '../kernel-fixture.js';
import { startModelKernel } from '../model-kernel.js';
import { createModelServer, type ModelServer, type ModelServerOptions } from '../model-server.js';
import { addProject, createSession, expect, test } from './fixture.js';
import { rendererUrl } from './renderer-url.js';

test('project literature synthesis starts from conversation and continues with new evidence in a new session', async ({
  uiPage: ui,
  uiRpc,
}, info) => {
  test.setTimeout(180000);
  const path = info.outputPath('project');
  await mkdir(info.outputDir, { recursive: true });
  const materials: ResourceEvidence[] = [];
  const resumeMaterials: ResourceEvidence[] = [];
  let respond = synthesisModelResponse(() => materials);
  let asked = false;
  let supplement = false;
  const prompt = '请明确是否只比较当前合成样本。发送“继续核查：只比较当前合成样本”。';
  const impact =
    '新增来源C=100来自不同条件的单样本，不能并入A与B的差值；保留42与17相差25的判断，条件覆盖仍不足，下一步独立复验。';
  const graphId = 'scholoom.project-literature-synthesis';
  const version = '1';
  const initialConfig = {
    question: '比较合成样本42与17及限制。',
    reportTarget: { kind: 'create', path: 'report.md' },
    processTarget: { kind: 'create', path: 'process.md' },
    requireIndependentReview: false,
  };
  const firstInstruction = '请比较合成样本42与17，说明材料条件、限制和下一步，并保存报告与过程。';
  const secondInstruction =
    '接着综合比较任务：加入新增来源C，重读已有报告和过程，解释保留或修订判断的理由，并更新原有文件。';
  let workflow: WorkflowRequest | undefined;
  let model!: ModelServer;
  const graphRespond: NonNullable<ModelServerOptions['respond']> = async (input) => {
    // Only the external HTTP response chooses a real business-node question.
    if (
      !asked &&
      input.calls.filter((name) => name === 'read_context_resource').length === materials.length
    ) {
      asked = true;
      return {
        text: JSON.stringify({ process: '已有合成样本，比较范围须明确。', next: 'wait', prompt }),
      };
    }
    const plan = await respond(input);
    if (!supplement || !plan || !('text' in plan)) return plan;
    const answer = JSON.parse(plan.text);
    return {
      text: JSON.stringify({
        ...answer,
        process: `${answer.process}\n${impact}`,
        ...(answer.report ? { report: `${answer.report}\n\n${impact}` } : {}),
      }),
    };
  };
  const handoff = workflowHandoff(() => {
    assert(workflow);
    return workflow;
  });
  model = await createModelServer({
    respond: async (input) => {
      const tools = requestedToolNames(model);
      if (tools.has('submit_literature_synthesis')) {
        assert(tools.has('read_context_resource'));
        return graphRespond(input);
      }
      assert(tools.has('start_research_workflow'));
      assert(!tools.has('submit_literature_synthesis'));
      return handoff(input);
    },
  });
  const directory = process.env.SCHOOLOOM_UI_DATA_DIR;
  assert(directory);
  const stop = await startModelKernel(directory, model.url);
  const client = createKernelClient(await runningKernel(directory));
  await client.connect();
  try {
    await client.call('provider.configure', { apiKey: 'synthetic-ui-synthesis' });
    const project = await client.call('project.create', { path, trust: 'trusted' });
    const sourceText = '合成来源：样本A=42；样本B=17。两组各n=1。';
    await client.call('files.save', {
      projectId: project.id,
      path: 'source.txt',
      content: sourceText,
    });
    const source = await client.call('resources.describe', {
      locator: { source: 'project', projectId: project.id, path: 'source.txt' },
    });
    materials.push({ ref: source.ref, basis: source.basis });
    assert(source.ref.source === 'project');
    const metadata: TaskMetadata = {
      kind: 'research-task',
      formatVersion: 1,
      id: 'synthesis',
      title: '综合比较任务',
      status: 'active',
      workItems: [{ id: 'comparison', title: '比较工作项' }],
      links: [
        {
          id: 'original-source',
          role: 'source',
          workItemId: 'comparison',
          note: '原合成来源',
          target: { kind: 'project-file', fileId: source.ref.fileId },
          basis: source.basis,
        },
      ],
    };
    const created = await client.call('tasks.create', {
      projectId: project.id,
      operationId: randomUUID(),
      path: 'tasks/synthesis.task.md',
      content: `---\n${JSON.stringify(metadata)}\n---\n\n比较合成样本，保留采用条件、局限和下一步。\n`,
    });
    assert(created.state === 'complete');
    const task = {
      projectId: project.id,
      taskId: metadata.id,
      fileId: created.resource.ref.fileId,
    };
    const taskBefore = await client.call('tasks.read', { task });

    const methods: string[] = [];
    ui.on('websocket', (socket) =>
      socket.on('framesent', ({ payload }) => {
        methods.push(String(JSON.parse(payload.toString()).method));
      }),
    );
    await ui.goto(rendererUrl);
    await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await addProject(ui, path);
    await createSession(ui, { projectId: project.id });
    const sessionId = async () => {
      const id = await ui
        .getByRole('button', { name: /^打开会话 /, pressed: true })
        .evaluate((button) => button.closest('li')?.getAttribute('data-session-id'));
      assert(id);
      return id;
    };
    const snapshot = (scope: { projectId: string; sessionId: string }) =>
      client.call('workbench.snapshot', scope);
    const waitState = async (
      scope: { projectId: string; sessionId: string },
      state: 'waiting' | 'completed',
    ) => {
      await expect
        .poll(
          async () => {
            const run = (await snapshot(scope)).run;
            if (run?.state === 'failed') throw new Error(JSON.stringify(run));
            return run?.state;
          },
          { timeout: 30000 },
        )
        .toBe(state);
    };
    const openGraph = async () => {
      const expand = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
      if (await expand.count()) await expand.click();
      return ui.getByRole('region', { name: '研究进展', exact: true });
    };

    const firstScope = { projectId: project.id, sessionId: await sessionId() };
    const composer = ui.getByRole('textbox', { name: '研究指令', exact: true });
    const firstMaterial = materials[0];
    assert(firstMaterial);
    workflow = {
      graphId,
      version,
      config: initialConfig,
      materials: [firstMaterial],
      text: firstInstruction,
    };
    await composer.fill(firstInstruction);
    await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    await waitState(firstScope, 'waiting');
    const waitingRun = (await snapshot(firstScope)).run;
    assert(waitingRun);
    const waiting = waitingRun;
    expect(waiting.graph).toMatchObject({ graphId, version });
    assert(waiting.graphProgress?.kind === 'graph.waiting');
    expect(waiting.graphProgress.wait.prompt).toContain('当前合成样本');
    const firstCallResult = (await client.call('research.graphCalls', firstScope)).calls[0];
    assert(firstCallResult);
    const firstCall = firstCallResult;
    expect(firstCall.call).toMatchObject({ graphId, version, config: initialConfig });
    expect(firstCall.executions[0]?.run.id).toBe(waiting.id);
    const waitingMessages = (await snapshot(firstScope)).messages;
    expect(
      waitingMessages
        .filter((message) => message.role === 'user' && !message.origin)
        .map((message) => message.text),
    ).toEqual([firstInstruction]);
    expect(
      waitingMessages.find(
        (message) => message.role === 'assistant' && message.text.includes('已安排研究'),
      )?.state,
    ).toBe('complete');

    const dock = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
    await expect(dock).toContainText('当前合成样本');
    await dock.click();
    const graph = ui.getByRole('region', { name: '研究进展', exact: true });
    await ui.screenshot({ path: info.outputPath('synthesis-conversation-waiting.png') });
    await expect(graph).toContainText('研究进展');
    await expect(ui.getByRole('form', { name: '运行科研图', exact: true })).toHaveCount(0);
    await expect(ui.getByRole('textbox', { name: 'JSON 配置', exact: true })).toHaveCount(0);

    const draft = '保留未提交的比较要求';
    await composer.fill(draft);
    await ui.reload();
    await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await expect(composer).toHaveValue(draft);
    await openGraph();
    await composer.fill('继续核查：只比较当前合成样本');
    await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    await expect(composer).toHaveValue('');
    await composer.fill(draft);
    await waitState(firstScope, 'completed');
    const completedRun = (await snapshot(firstScope)).run;
    assert(completedRun);
    const firstRun = completedRun;
    expect(firstRun.id).toBe(waiting.id);
    const firstCompletedResult = (await client.call('research.graphCalls', firstScope)).calls[0];
    assert(firstCompletedResult);
    const firstCompleted = firstCompletedResult;
    expect(firstCompleted.executions).toHaveLength(1);
    expect(firstCompleted.executions[0]?.check).toMatchObject({
      delivery: 'usable',
      researchAssessment: 'notAssessed',
    });
    const firstRoles = firstRun.graphProgress?.evidence.roleResults;
    assert(firstRoles);
    const reportRole = firstRoles.find((item) => item.role === 'report');
    const processRole = firstRoles.find((item) => item.role === 'process');
    assert(reportRole && processRole);
    const report = reportRole.result.resource;
    const process = processRole.result.resource;
    const oldReport = await readFile(join(path, 'report.md'), 'utf8');
    const oldProcess = await readFile(join(path, 'process.md'), 'utf8');
    expect(oldReport).toContain('相差25');
    expect(oldProcess).toContain('只比较当前合成样本');
    expect(firstRun.graphProgress?.evidence.contentReads).toContainEqual({
      resource: materials[0],
      content: {
        kind: 'text',
        offset: 0,
        length: sourceText.length,
        size: sourceText.length,
        truncated: false,
      },
    });
    const completedGraph = await openGraph();
    await expect(completedGraph.getByRole('region', { name: '研究成果' })).toBeVisible();
    await completedGraph
      .getByRole('button', { name: '打开当前成果 report.md', exact: true })
      .click();
    await expect(
      ui.getByRole('textbox', { name: '文件内容 report.md', exact: true }),
    ).toContainText('相差25');
    await expect(composer).toHaveValue(draft);
    const taskAfterFirst = await client.call('tasks.read', { task });
    expect(taskAfterFirst.content).toBe(taskBefore.content);
    expect(taskAfterFirst.metadata).toEqual(taskBefore.metadata);

    await client.call('files.save', {
      projectId: project.id,
      path: 'supplement.txt',
      content: '新增合成来源C=100，来自不同条件，n=1，不能直接合并。',
    });
    const extra = await client.call('resources.describe', {
      locator: { source: 'project', projectId: project.id, path: 'supplement.txt' },
    });
    materials.push({ ref: extra.ref, basis: extra.basis });
    supplement = true;
    resumeMaterials.push(...[report, process].map(({ ref, basis }) => ({ ref, basis })));
    respond = synthesisModelResponse(() => [...materials, ...resumeMaterials]);
    await createSession(ui, { projectId: project.id });
    const nextScope = { projectId: project.id, sessionId: await sessionId() };
    expect(nextScope.sessionId).not.toBe(firstScope.sessionId);
    await composer.fill(draft);
    const prior = [report, process].map(({ ref, basis }) => ({ ref, basis }));
    const continuedConfig = {
      ...initialConfig,
      question: '加入不同条件来源C，重读旧过程和报告，解释保留或修订判断的理由。',
      prior,
      reportTarget: { kind: 'update', resource: prior[0] },
      processTarget: { kind: 'update', resource: prior[1] },
    };
    workflow = {
      graphId,
      version,
      config: continuedConfig,
      materials: materials.map(({ ref, basis }) => ({ ref, basis })),
      text: secondInstruction,
    };
    const modelBefore = model.requests.length;
    await composer.fill(secondInstruction);
    await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    await expect(composer).toHaveValue('');
    await composer.fill(draft);
    await waitState(nextScope, 'completed');
    const completedSecond = (await snapshot(nextScope)).run;
    assert(completedSecond);
    const secondRun = completedSecond;
    assert(secondRun.graph);
    expect(secondRun.graph.materials).toEqual(workflow.materials);
    const secondCallResult = (await client.call('research.graphCalls', nextScope)).calls[0];
    assert(secondCallResult);
    const secondCall = secondCallResult;
    expect(secondCall.executions[0]?.check).toMatchObject({
      delivery: 'usable',
      researchAssessment: 'notAssessed',
    });
    const secondProgress = secondRun.graphProgress;
    assert(secondProgress);
    const evidence = secondProgress.evidence;
    for (const material of materials)
      expect(evidence.contentReads).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            resource: material,
            content: expect.objectContaining({ kind: 'text', length: expect.any(Number) }),
          }),
        ]),
      );
    const modelContext = JSON.stringify(model.requests.slice(modelBefore));
    for (const content of [sourceText, '新增合成来源C=100', '形成比较维度', '相差25'])
      expect(modelContext).toContain(content);
    const received = model.requests
      .slice(modelBefore)
      .flatMap((request) =>
        (request.messages as { content: { type: string; content?: string }[] }[]).flatMap(
          (message) =>
            Array.isArray(message.content)
              ? message.content
                  .filter((block) => block.type === 'tool_result' && block.content)
                  .map((block) => JSON.parse(String(block.content)))
              : [],
        ),
      );
    expect(received).toContainEqual(expect.objectContaining({ ...prior[0], data: oldReport }));
    expect(received).toContainEqual(
      expect.objectContaining({ ...resumeMaterials[1], data: expect.stringContaining(oldProcess) }),
    );
    const currentTask = await client.call('tasks.read', { task });
    expect(currentTask.content).toBe(taskBefore.content);
    expect(currentTask.metadata).toEqual(taskBefore.metadata);
    for (const [index, role] of ['report', 'process'].entries()) {
      const priorEvidence = prior[index];
      const resultRole = evidence.roleResults?.find((item) => item.role === role);
      assert(priorEvidence && resultRole);
      const result = resultRole.result;
      expect(result.resource.ref).toEqual(priorEvidence.ref);
      expect(result.resource.basis).not.toBe(priorEvidence.basis);
      assert(result.editId);
      const name = `${role}.md`;
      const history = await client.call('files.history', { projectId: project.id, path: name });
      const edit = history.find((item) => item.id === result.editId);
      expect(edit).toMatchObject({
        afterEvidence: { ref: result.resource.ref, basis: result.resource.basis },
        origin: {
          kind: 'execution',
          projectId: project.id,
          sessionId: nextScope.sessionId,
          runId: secondRun.id,
        },
      });
      expect(history).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            beforeEvidence: priorEvidence,
            before: index === 0 ? oldReport : oldProcess,
            origin: expect.objectContaining({
              kind: 'execution',
              sessionId: nextScope.sessionId,
              runId: secondRun.id,
            }),
          }),
        ]),
      );
      expect(history.some((item) => item.afterEvidence?.basis === priorEvidence.basis)).toBe(true);
      expect(await readFile(join(path, name), 'utf8')).toContain(impact);
    }
    const historicalResult = (
      await client.call('research.graphCalls', {
        ...firstScope,
        invocationId: firstCall.call.invocationId,
      })
    ).calls[0];
    assert(historicalResult);
    const historical = historicalResult;
    expect(historical.call).toEqual(firstCall.call);
    expect(historical.executions[0]?.run.graphProgress).toEqual(firstRun.graphProgress);
    expect(secondCall.call.config).toEqual(continuedConfig);
    expect(methods).not.toContain('tasks.runGraph');
    await expect(composer).toHaveValue(draft);

    await ui.getByRole('tab', { name: /^report\.md 关闭/ }).click();
    const reportEditor = ui.getByRole('textbox', { name: '文件内容 report.md', exact: true });
    const humanReport = `${await readFile(join(path, 'report.md'), 'utf8')}\n人工后续备注：等待独立复验。\n`;
    await reportEditor.fill(humanReport);
    await ui.getByRole('button', { name: '保存文件', exact: true }).click();
    await expect.poll(() => readFile(join(path, 'report.md'), 'utf8')).toBe(humanReport);
    const humanEdit = (
      await client.call('files.history', { projectId: project.id, path: 'report.md' })
    )[0];
    assert(humanEdit);
    const finalReportRole = evidence.roleResults?.find((item) => item.role === 'report');
    assert(finalReportRole);
    expect(humanEdit).toMatchObject({
      origin: { kind: 'human' },
      beforeEvidence: {
        ref: finalReportRole.result.resource.ref,
        basis: finalReportRole.result.resource.basis,
      },
    });
    await expect(composer).toHaveValue(draft);
    await ui.reload();
    await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await expect(composer).toHaveValue(draft);
    await writeFile(
      info.outputPath('synthesis-evidence.json'),
      JSON.stringify(
        {
          task,
          firstCall,
          secondCall,
          oldReport,
          oldProcess,
          currentTask,
        },
        null,
        2,
      ),
    );
    await ui.screenshot({ path: info.outputPath('synthesis-completed.png') });
  } finally {
    await writeFile(info.outputPath('model-requests.json'), JSON.stringify(model.requests));
    try {
      await uiRpc.save(info);
    } finally {
      client.dispose();
      await stop();
      await model.close();
    }
  }
});
