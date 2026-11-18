import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { KernelApplication } from '../../../apps/kernel/dist/application.js';
import type { TaskMetadata } from '../../../packages/protocol/dist/projects.js';
import type { ResearchGraphStart } from '../../../packages/protocol/dist/research.js';
import type { ReviewResponsePlan } from '../../../packages/research/dist/node.js';
import { createModelServer, type ModelServer } from '../../model-server.js';
import { requestedToolNames } from '../research-workflow-model.js';
import { reviewModelResponse } from './model.js';
import { reviewFixture } from './plan.js';

/** Real storage/worker/IPC; only the external HTTP model is synthetic. */
export async function persistenceFixture(useProductionRegistry = false) {
  const parent = process.env.SCHOOLOOM_REVIEW_TEST_ROOT;
  assert(parent, 'Use an exclusive persistent cache directory.');
  // @ts-expect-error Deliberate test-only registration shared with the real worker.
  const { description, graphs } = await import('./registry.mjs');
  const root = await mkdtemp(join(parent, 'review-response-'));
  const base = reviewFixture();
  let model: ModelServer;
  model = await createModelServer({
    respond: ({ user }) => {
      const tool = [...requestedToolNames(model)].find((name) =>
        name.startsWith('review_response_'),
      );
      assert(tool);
      return reviewModelResponse(base.plan, tool, user);
    },
  });
  const profile = join(root, 'profile');
  const options = {
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
    modelEndpoint: model.url,
    ...(useProductionRegistry
      ? {}
      : {
          researchGraphs: [description],
          executionGraphs: graphs,
          workerEntry: new URL('./worker.mjs', import.meta.url),
        }),
  };
  let app = new KernelApplication(profile, options);
  try {
    await app.initialize();
    const project = await app.call('project.create', {
      path: join(root, 'project'),
      trust: 'trusted',
    });
    for (const [index, input] of base.plan.inputs.entries()) {
      const read = base.reads[index];
      assert(read);
      await app.call('files.save', {
        projectId: project.id,
        path: `${input.id}.txt`,
        content: read.data,
      });
      const actual = await app.call('resources.describe', {
        locator: { source: 'project', projectId: project.id, path: `${input.id}.txt` },
      });
      assert(actual.ref.source === 'project');
      input.resource = { ref: actual.ref, basis: actual.basis };
    }
    const session = await app.call('session.create', { projectId: project.id });
    const scope = { projectId: project.id, sessionId: session.id };
    const input = {
      ...scope,
      invocationId: randomUUID(),
      instructionId: randomUUID(),
      graphId: description.definition.graphId,
      version: '1',
      config: {
        goal: base.plan.goal,
        inputs: base.plan.inputs,
        language: base.plan.language,
        processTarget: { kind: 'create', path: 'review-plan.json' },
        reportTarget: { kind: 'create', path: 'review-plan.md' },
      },
      materials: base.plan.inputs.map((item) => item.resource),
      text: 'Plan the supplied synthetic review only.',
    };
    const wait = async (kind: string, previousWaitId?: string, target = scope) => {
      await expect
        .poll(
          async () => {
            const run = (await app.snapshot(target)).run;
            if (run?.state === 'failed') throw new Error(JSON.stringify(run));
            return run?.graphProgress?.kind === 'graph.waiting' &&
              (!previousWaitId || run.graphProgress.wait.waitId !== previousWaitId)
              ? run.graphProgress.wait.nodeKey
              : run?.state;
          },
          { timeout: 30000 },
        )
        .toBe(kind);
      const run = (await app.snapshot(target)).run;
      assert(run?.graphProgress?.kind === 'graph.waiting');
      return run;
    };
    const send = (text: string, instructionId: string = randomUUID()) =>
      app.call('session.send', { ...scope, instructionId, text, materials: [] });
    return {
      root,
      project,
      scope,
      input,
      model,
      nodeRequests: () =>
        model.requests.map(
          (request) =>
            (request.tools as { name: string }[]).find((item) =>
              item.name.startsWith('review_response_'),
            )?.name,
        ),
      wait,
      send,
      get app() {
        return app;
      },
      async start(request: ResearchGraphStart = input) {
        const port = app.connectProduct();
        try {
          return await port.call('research.requestGraph', request);
        } finally {
          port.close();
        }
      },
      async startTask() {
        const metadata: TaskMetadata = {
          kind: 'research-task',
          formatVersion: 1,
          id: 'review',
          title: 'Review planning',
          status: 'waiting',
          workItems: [{ id: 'planning', title: 'Plan only' }],
          links: base.plan.inputs.map((item) => {
            assert(item.resource.ref.source === 'project');
            return {
              id: item.id,
              role: 'source',
              workItemId: 'planning',
              target: { kind: 'project-file', fileId: item.resource.ref.fileId },
              basis: item.resource.basis,
            };
          }),
        };
        const created = await app.call('tasks.create', {
          projectId: project.id,
          operationId: randomUUID(),
          path: 'tasks/review.task.md',
          content: `---\n${JSON.stringify(metadata)}\n---\n\nKeep the human task body.\n`,
        });
        assert(created.state === 'complete');
        const task = {
          projectId: project.id,
          taskId: metadata.id,
          fileId: created.resource.ref.fileId,
        };
        const original = await app.call('tasks.read', { task });
        const started = await app.call('tasks.runGraph', {
          task,
          basis: original.entry.basis,
          sessionId: session.id,
          invocationId: input.invocationId,
          instructionId: input.instructionId,
          processOperationId: randomUUID(),
          graphId: input.graphId,
          version: '1',
          config: input.config,
          sourceLinkIds: base.plan.inputs.map((item) => item.id),
          workItemId: 'planning',
        });
        return { task, original, started };
      },
      async restart() {
        await app.close();
        app = new KernelApplication(profile, options);
        await app.initialize();
      },
      async process() {
        const actual = await app.call('resources.describe', {
          locator: { source: 'project', projectId: project.id, path: 'review-plan.json' },
        });
        return JSON.parse(
          (
            await app.call('resources.read', {
              ref: actual.ref,
              basis: actual.basis,
              encoding: 'utf8',
              limit: 262144,
            })
          ).data,
        ) as ReviewResponsePlan;
      },
      async close() {
        await app.close();
        await model.close();
      },
    };
  } catch (error) {
    await app.close();
    await model.close();
    throw error;
  }
}
