import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createKernelClient } from '../../packages/client/dist/index.js';
import type { ResourceEvidence } from '../../packages/protocol/dist/resources.js';
import { literatureScoringResponse } from '../fixtures/literature-analysis-model.js';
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

const python = process.env.SCHOOLOOM_LITERATURE_PYTHON;
test.skip(!python, 'Set SCHOOLOOM_LITERATURE_PYTHON to the literature-analysis Python environment');

test('score-only literature analysis runs from natural conversation', async ({
  uiPage: ui,
}, info) => {
  const path = info.outputPath('project');
  await mkdir(info.outputDir, { recursive: true });
  const graphId = 'scholoom.literature-analysis';
  const version = '1';
  const config = { outputDirectory: 'analysis', language: 'en-US', scoreOnly: true };
  const instruction = '请分析当前论文的学术质量，只保存评分和过程，不生成其他分析产物。';
  const materials: ResourceEvidence[] = [];
  let workflow: WorkflowRequest | undefined;
  let model!: ModelServer;
  const handoff = workflowHandoff(() => {
    assert(workflow);
    return workflow;
  });
  model = await createModelServer({
    respond: async (input) => {
      const tools = requestedToolNames(model);
      if (tools.has('submit_literature_analysis')) {
        return literatureScoringResponse(model)(input);
      }
      assert(tools.has('start_research_workflow'));
      return handoff(input);
    },
  });
  const directory = process.env.SCHOOLOOM_UI_DATA_DIR;
  assert(directory);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'literature-runtime.json'), JSON.stringify({ python }));
  const stop = await startModelKernel(directory, model.url);
  const client = createKernelClient(await runningKernel(directory));
  await client.connect();
  try {
    await client.call('provider.configure', { apiKey: 'synthetic-literature-ui' });
    const project = await client.call('project.create', { path, trust: 'trusted' });
    await client.call('files.mkdir', {
      projectId: project.id,
      path: 'analysis',
      operationId: randomUUID(),
    });
    await client.call('files.save', {
      projectId: project.id,
      path: 'paper.txt',
      content: '# Synthetic paper\nWe describe a method without empirical evaluation.\n',
    });
    const source = await client.call('resources.describe', {
      locator: { source: 'project', projectId: project.id, path: 'paper.txt' },
    });
    const material = { ref: source.ref, basis: source.basis };
    materials.push(material);

    await ui.goto(rendererUrl);
    await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await addProject(ui, path);
    await createSession(ui, { projectId: project.id });
    const sessionId = await ui
      .getByRole('button', { name: /^打开会话 /, pressed: true })
      .evaluate((button) => button.closest('li')?.getAttribute('data-session-id'));
    assert(sessionId);
    const scope = { projectId: project.id, sessionId };
    workflow = {
      graphId,
      version,
      config,
      materials,
      text: instruction,
    };
    const composer = ui.getByRole('textbox', { name: '研究指令', exact: true });
    await composer.fill(instruction);
    await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    await expect(composer).toHaveValue('');
    await expect
      .poll(
        async () => {
          const run = (await client.call('workbench.snapshot', scope)).run;
          if (run?.state === 'failed' || run?.state === 'waiting')
            throw new Error(JSON.stringify(run));
          return run?.graph?.graphId === graphId ? run.state : undefined;
        },
        { timeout: 90_000 },
      )
      .toBe('completed');

    const completed = await client.call('workbench.snapshot', scope);
    const run = completed.run;
    assert(run);
    expect(run.graph).toMatchObject({ graphId, version, materials });
    const listed = await client.call('research.graphCalls', scope);
    expect(listed.calls).toHaveLength(1);
    const call = listed.calls[0];
    assert(call);
    expect(call.call).toMatchObject({
      graphId,
      version,
      config,
      materials,
      text: instruction,
    });
    expect(call.executions).toHaveLength(1);
    expect(call.executions[0]?.check).toMatchObject({ delivery: 'usable' });
    expect(call.executions[0]?.run.id).toBe(run.id);
    const progress = run.graphProgress;
    assert(progress?.kind === 'graph.completed');
    expect(progress.evidence.inputs).toEqual(materials);
    expect(progress.evidence.roleResults?.map((item) => item.role).sort()).toEqual([
      'process',
      'score',
    ]);

    const score: unknown = JSON.parse(
      await readFile(join(path, 'analysis/literature_score.json'), 'utf8'),
    );
    expect(score).toMatchObject({ schema: 'literature_score.v1', overall_score: 0 });
    expect(await readFile(join(path, 'analysis/process.md'), 'utf8')).toContain(
      'scholoom.literature-analysis',
    );
    await ui.screenshot({ path: info.outputPath('literature-analysis-completed.png') });
  } finally {
    client.dispose();
    await stop();
    await model.close();
  }
});
