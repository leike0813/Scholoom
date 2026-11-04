import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { ResearchGraphStart } from '../../packages/protocol/dist/research.js';
import { createModelServer } from '../model-server.js';
import { taskGraphIntegration } from '../task-graph-integration-fixture.js';

for (const stop of ['cancel', 'close', 'release'] as const) {
  test(`workflow authorization receives cancellation and remains owned through ${stop}`, async () => {
    const info = test.info();
    let request: Record<string, unknown>;
    const model = await createModelServer({
      respond: ({ calls }) =>
        calls.includes('start_research_workflow')
          ? { text: '已安排研究。' }
          : { tool: { name: 'start_research_workflow', input: request } },
    });
    const f = await taskGraphIntegration(info.outputPath('handoff'), model.url);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let signal: AbortSignal | undefined;
    const app = f.app;
    const harness = app.harness;
    let admitted = false;
    let finished = false;
    // Control only the injected host handoff boundary; the ordinary Agent and worker remain real.
    Reflect.set(
      harness,
      'researchHandoff',
      async (_input: ResearchGraphStart, check: () => void, cancellation: AbortSignal) => {
        signal = cancellation;
        try {
          await held;
          check();
          admitted = true;
          throw new Error('Authorization must stop before graph admission');
        } finally {
          finished = true;
        }
      },
    );
    try {
      await harness.initialize();
      const scope = { projectId: f.project.id, sessionId: f.input.sessionId };
      request = {
        graphId: f.input.graphId,
        version: f.input.version,
        config: f.input.config,
        materials: [f.source, f.library].map(({ ref, basis }) => ({ ref, basis })),
        text: '比较两个样本并保留限制。',
      };
      await harness.send({
        ...scope,
        instructionId: randomUUID(),
        text: '请比较材料。',
        materials: [],
      });
      await expect.poll(() => !!signal, { timeout: 20000 }).toBe(true);
      assert(signal);
      let settled = false;
      const stopping =
        stop === 'cancel'
          ? (harness.cancel(scope.projectId, scope.sessionId), Promise.resolve())
          : (stop === 'close' ? harness.close() : harness.releaseProject(scope.projectId)).then(
              () => {
                settled = true;
              },
            );
      expect(signal.aborted).toBe(true);
      if (stop !== 'cancel') expect(settled).toBe(false);
      release();
      await stopping;
      if (stop === 'cancel')
        await expect.poll(async () => (await app.snapshot(scope)).run?.state).toBe('cancelled');
      expect(finished).toBe(true);
      expect(admitted).toBe(false);
    } finally {
      release();
      await harness.close();
      await app.close();
      await model.close();
    }
  });
}
