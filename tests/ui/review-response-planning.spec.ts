import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createKernelClient } from '../../packages/client/dist/index.js';
import type {
  ResourceDescriptor,
  ResourceEvidence,
} from '../../packages/protocol/dist/resources.js';
import {
  graphArtifactOperation,
  type ReviewResponsePlan,
} from '../../packages/research/dist/node.js';
import {
  requestedToolNames,
  type WorkflowRequest,
  workflowHandoff,
} from '../fixtures/research-workflow-model.js';
import { reviewModelResponse } from '../fixtures/review-response-planning/model.js';
import { reviewFixture } from '../fixtures/review-response-planning/plan.js';
import { modelToolResult } from '../fixtures/search-synthesis-model.js';
import { runningKernel } from '../kernel-fixture.js';
import { startModelKernel } from '../model-kernel.js';
import { createModelServer, type ModelServer } from '../model-server.js';
import { addProject, createSession, expect, test as workbenchTest } from './fixture.js';
import { rendererUrl } from './renderer-url.js';

const graphId = 'scholoom.review-response-planning';
const firstText = '请根据 draft.txt、a.txt 和 b.txt 整理审稿回复计划，保留每位审稿人的原始意见。';
const nextText =
  '请从 review-plan.json 接续审稿回复计划，用 notes.txt 重新核查缺失读数，保留旧计划。';
const notes = 'A documented gap appeared in the protocol notes.';
const evidenceOf = ({ ref, basis }: ResourceDescriptor): ResourceEvidence => ({ ref, basis });

const test = workbenchTest.extend<{
  reviewKernel: { directory: string; setProject: (id: string) => void };
}>({
  reviewKernel: async ({ uiHost }, use, info) => {
    const directory = process.env.SCHOOLOOM_UI_DATA_DIR;
    assert(directory);
    const { plan, reads } = reviewFixture();
    let projectId = '';
    let model: ModelServer;
    model = await createModelServer({
      respond: (request) => {
        const tools = requestedToolNames(model);
        const reviewTool = [...tools].find((name) => name.startsWith('review_response_'));
        if (reviewTool) return reviewModelResponse(plan, reviewTool, request.user);
        assert(tools.has('start_research_workflow'));
        const continuing = request.user.includes(nextText);
        assert(continuing || request.user.includes(firstText));
        const paths = plan.inputs.map((item) => `${item.id}.txt`);
        if (continuing) paths.push('notes.txt', 'review-plan.json');
        const body = model.requests.at(-1);
        assert(body);
        const described = request.calls.filter(
          (name) => name === 'describe_program_material',
        ).length;
        const read = request.calls.filter((name) => name === 'read_context_resource').length;
        const path = paths[read];
        if (path && described === read)
          return {
            tool: {
              name: 'describe_program_material',
              input: { locator: { source: 'project', projectId, path } },
            },
          };
        if (path) {
          const descriptor = modelToolResult(
            body,
            'describe_program_material',
          ) as ResourceDescriptor;
          assert(descriptor.path === path);
          return {
            tool: {
              name: 'read_context_resource',
              input: { ...evidenceOf(descriptor), encoding: 'utf8', limit: 262144 },
            },
          };
        }
        const materialReads = paths.map((_, index) => {
          const result = modelToolResult(body, 'read_context_resource', index) as
            | (ResourceEvidence & { data: string; truncated: boolean })
            | undefined;
          assert(result && !result.truncated);
          if (index < reads.length) assert.equal(result.data, reads[index]?.data);
          return result;
        });
        const materials = materialReads.map(({ ref, basis }) => ({ ref, basis }));
        const inputs = plan.inputs.map((item, index) => {
          const resource = materials[index];
          assert(resource);
          return { ...item, resource };
        });
        const stem = continuing ? 'continued' : 'review-plan';
        let config: WorkflowRequest['config'] = {
          goal: plan.goal,
          inputs,
          language: plan.language,
          processTarget: { kind: 'create', path: `${stem}.json` },
          reportTarget: { kind: 'create', path: `${stem}.md` },
        };
        if (continuing) {
          const supplement = materialReads[inputs.length];
          const prior = materialReads[inputs.length + 1];
          assert(supplement?.data === notes && prior);
          assert.equal(
            (JSON.parse(prior.data) as ReviewResponsePlan).decisions.at(-1)?.kind,
            'plan',
          );
          config = {
            ...config,
            inputs: [
              ...inputs,
              { id: 'notes', kind: 'supplement', resource: materials[inputs.length] },
            ],
            prior: materials[inputs.length + 1],
          };
        }
        return workflowHandoff(() => ({
          graphId,
          version: '1',
          config,
          materials,
          text: continuing ? nextText : firstText,
        }))(request);
      },
    });
    try {
      const stop = await startModelKernel(directory, model.url, { requireStopped: true });
      try {
        await use({
          directory,
          setProject: (id) => {
            projectId = id;
          },
        });
      } finally {
        try {
          await writeFile(
            info.outputPath('model-requests.json'),
            JSON.stringify({ uiHost, requests: model.requests }),
          );
        } finally {
          await stop();
        }
      }
    } finally {
      await model.close();
    }
  },
});

test.describe.configure({ timeout: 300_000 });
// Own the model kernel before either product host bootstraps.
test.beforeEach(async ({ reviewKernel }) => {
  assert(reviewKernel.directory);
});

test('review response planning uses three conversation decisions and continues from a saved plan', async ({
  uiPage: ui,
  uiRpc: _rpc,
  reviewKernel,
}, info) => {
  const { plan, reads } = reviewFixture();
  await mkdir(info.outputDir, { recursive: true });
  const path = info.outputPath('project');
  const client = createKernelClient(await runningKernel(reviewKernel.directory));
  try {
    await client.connect();
    await client.call('provider.configure', { apiKey: 'synthetic-review-ui' });
    const project = await client.call('project.create', { path, trust: 'trusted' });
    const projectId = project.id;
    reviewKernel.setProject(projectId);
    for (const [index, item] of plan.inputs.entries()) {
      const read = reads[index];
      assert(read);
      await client.call('files.save', { projectId, path: `${item.id}.txt`, content: read.data });
    }

    await ui.goto(rendererUrl);
    await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
    await addProject(ui, path);
    const selected = ui.getByRole('button', { name: /^打开会话 /, pressed: true });
    const newScope = async () => {
      await createSession(ui, { projectId });
      const sessionId = await selected.evaluate(
        (button) => button.closest('li')?.dataset.sessionId,
      );
      assert(sessionId);
      return { projectId, sessionId };
    };
    const composer = ui.getByRole('textbox', { name: '研究指令', exact: true });
    const graph = ui.getByRole('region', { name: '研究进展', exact: true });
    const send = async (text: string) => {
      await composer.fill(text);
      await ui.getByRole('button', { name: '发送指令', exact: true }).click();
      await expect(composer).toHaveValue('');
    };
    const openGraph = async () => {
      const expand = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
      if (await expand.isVisible()) await expand.click();
      await expect(graph).toBeVisible();
    };
    const complete = async (
      scope: Awaited<ReturnType<typeof newScope>>,
      instruction: string,
      stem: string,
    ) => {
      const snapshot = () => client.call('workbench.snapshot', scope);
      let runId: string | undefined;
      let lastWaitId: string | undefined;
      const waits = [];
      await send(instruction);
      for (const [kind, label, decision] of [
        ['language', '稿件语言', '确认当前稿件、完整意见范围，工作语言和稿件语言均用英语。'],
        ['coverage', '原子意见', '确认完整覆盖，接受当前原线程和全部来源关系。'],
        ['plan', '完整工作板', '确认接受当前完整审稿回复计划。'],
      ] as const) {
        await expect
          .poll(
            async () => {
              const run = (await snapshot()).run;
              if (run?.state === 'failed') throw new Error(JSON.stringify(run));
              const progress = run?.graphProgress;
              return progress?.kind === 'graph.waiting' ? progress.wait.nodeKey : run?.state;
            },
            { timeout: 45000 },
          )
          .toBe(kind);
        const run = (await snapshot()).run;
        assert(run?.graphProgress?.kind === 'graph.waiting');
        runId ??= run.id;
        expect(run.id).toBe(runId);
        expect(run.graphProgress.wait.waitId).not.toBe(lastWaitId);
        lastWaitId = run.graphProgress.wait.waitId;
        waits.push(run.graphProgress.wait);
        await openGraph();
        await expect(graph).toContainText(label);
        if (kind === 'plan') await ui.screenshot({ path: info.outputPath(`${stem}-waiting.png`) });
        await send(decision);
      }
      await expect
        .poll(
          async () => {
            const run = (await snapshot()).run;
            if (run?.state === 'failed') throw new Error(JSON.stringify(run));
            return run?.state;
          },
          { timeout: 45000 },
        )
        .toBe('completed');
      const { run, artifacts } = await snapshot();
      assert(run?.id === runId && run?.graphProgress?.kind === 'graph.completed');
      const { calls } = await client.call('research.graphCalls', scope);
      expect(calls).toHaveLength(1);
      const [call] = calls;
      assert(call);
      expect(call.call).toMatchObject({ graphId, version: '1' });
      expect(call.executions).toHaveLength(1);
      expect(call.executions[0]).toMatchObject({
        run: { id: run.id },
        check: { delivery: 'usable', researchAssessment: 'notAssessed' },
      });
      const graphEvidence = run.graphProgress.evidence;
      expect(graphEvidence.contentReads).toHaveLength(stem === 'review-plan' ? 3 : 5);
      expect(graphEvidence.contentReads).toEqual(
        expect.arrayContaining(
          call.call.materials.map((resource) =>
            expect.objectContaining({
              resource,
              content: expect.objectContaining({ kind: 'text', truncated: false }),
            }),
          ),
        ),
      );
      expect(graphEvidence.roleResults).toHaveLength(2);
      const contents: Partial<Record<'process' | 'report', string>> = {};
      for (const [role, name] of [
        ['process', `${stem}.json`],
        ['report', `${stem}.md`],
      ] as const) {
        const result = graphEvidence.roleResults?.find((entry) => entry.role === role)?.result;
        assert(result?.editId && result.resource.ref.source === 'project');
        const resource = evidenceOf(result.resource);
        const fileId = result.resource.ref.fileId;
        expect(result.association?.state).toBe('confirmed');
        expect(artifacts).toContainEqual(
          expect.objectContaining({ fileId, runId, state: 'linked' }),
        );
        const edit = await client.call('files.edit', { projectId, fileId, editId: result.editId });
        expect(edit).toMatchObject({
          afterEvidence: resource,
          origin: { kind: 'execution', ...scope, runId },
        });
        const creation = await client.call('resources.creation', {
          projectId,
          operationId: graphArtifactOperation(call.call.instructionId, role),
        });
        expect(creation).toMatchObject({ state: 'complete', resource: { ref: resource.ref } });
        const actual = await client.call('resources.read', {
          ...resource,
          encoding: 'utf8',
          limit: 262144,
        });
        expect(actual.truncated).toBe(false);
        expect(actual.data).toBe(await readFile(join(path, name), 'utf8'));
        expect(actual.data).toBe(edit.after);
        contents[role] = actual.data;
        await openGraph();
        // The current role and its original create receipt can both open the same file.
        await graph
          .getByRole('button', { name: `打开当前成果 ${name}`, exact: true })
          .first()
          .click();
        await expect(
          ui.getByRole('textbox', { name: `文件内容 ${name}`, exact: true }),
        ).toContainText(role === 'process' ? plan.goal : '计划已接受');
      }
      assert(contents.process && contents.report);
      await ui.screenshot({ path: info.outputPath(`${stem}-results.png`) });
      return { call, run, waits, contents: { process: contents.process, report: contents.report } };
    };

    const originalScope = await newScope();
    const original = await complete(originalScope, firstText, 'review-plan');
    const oldPlan = JSON.parse(original.contents.process) as ReviewResponsePlan;
    expect(oldPlan.decisions.map(({ kind }) => kind)).toEqual(['language', 'coverage', 'plan']);
    expect(oldPlan.workboard.find(({ commentId }) => commentId === 'gaps')?.state).toBe('blocked');
    const collapse = ui.getByRole('button', { name: '收起会话', exact: true });
    if (await collapse.isVisible()) await collapse.click();
    await selected.click({ button: 'right' });
    await ui
      .getByRole('menu', { name: /^管理会话 / })
      .getByRole('button', { name: '归档会话', exact: true })
      .click();
    await expect(composer).toBeDisabled();
    expect(
      (await client.call('session.list', { projectId, archived: true })).sessions,
    ).toContainEqual(expect.objectContaining({ id: originalScope.sessionId }));

    await client.call('files.save', { projectId, path: 'notes.txt', content: notes });
    const nextScope = await newScope();
    expect(nextScope.sessionId).not.toBe(originalScope.sessionId);
    const continued = await complete(nextScope, nextText, 'continued');
    expect(continued.run.id).not.toBe(original.run.id);
    const newPlan = JSON.parse(continued.contents.process) as ReviewResponsePlan;
    expect(newPlan.decisions.slice(0, 3)).toEqual(oldPlan.decisions);
    expect(newPlan.relations).toEqual(oldPlan.relations);
    expect(newPlan.workboard.find(({ commentId }) => commentId === 'threshold')).toEqual(
      oldPlan.workboard.find(({ commentId }) => commentId === 'threshold'),
    );
    expect(newPlan.workboard.find(({ commentId }) => commentId === 'gaps')).toMatchObject({
      state: 'planned',
      existingEvidence: [{ sourceId: 'notes', quote: notes }],
    });
    expect(await readFile(join(path, 'review-plan.json'), 'utf8')).toBe(original.contents.process);
    expect(await readFile(join(path, 'review-plan.md'), 'utf8')).toBe(original.contents.report);
    expect((await client.call('research.graphCalls', originalScope)).calls).toEqual([
      original.call,
    ]);
    await writeFile(
      info.outputPath('review-evidence.json'),
      JSON.stringify({ original, continued }, null, 2),
    );
  } finally {
    client.dispose();
  }
});
