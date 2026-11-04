import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createModelServer } from '../model-server.js';
import { taskGraphIntegration } from '../task-graph-integration-fixture.js';

for (const scenario of [
  'start',
  'cancel',
  'changed',
  'new-instruction',
  'new-during-prepare',
] as const) {
  test(`conversation hands off a preset workflow after the agent exits (${scenario})`, async () => {
    const info = test.info();
    let request: Record<string, unknown>;
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const model = await createModelServer({
      respond: async ({ calls, user }) => {
        if (user.includes('接下来先讨论')) return { text: '好的，我们继续讨论。' };
        if (!calls.includes('discover_research_workflows'))
          return { tool: { name: 'discover_research_workflows', input: {} } };
        if (!calls.includes('start_research_workflow'))
          return { tool: { name: 'start_research_workflow', input: request } };
        entered();
        if (scenario !== 'start') await held;
        return { text: '我会比较这两份材料，并保存报告和研究过程。' };
      },
    });
    const f = await taskGraphIntegration(info.outputPath('workflow'), model.url);
    if (scenario === 'new-during-prepare') {
      const resources = f.app.executionResources.bind(f.app);
      let first = true;
      f.app.executionResources = (context) => {
        const port = resources(context);
        return {
          ...port,
          describe: async (locator) => {
            if (first) {
              first = false;
              entered();
              await held;
            }
            return port.describe(locator);
          },
        };
      };
    }
    const scope = { projectId: f.project.id, sessionId: f.input.sessionId };
    request = {
      graphId: f.input.graphId,
      version: f.input.version,
      config: f.input.config,
      materials: [f.source, f.library].map(({ ref, basis }) => ({ ref, basis })),
      text: '比较材料中的42和17，保留样本限制。',
    };
    const sent = {
      ...scope,
      instructionId: randomUUID(),
      text: '比较这两份材料并保存报告，注明局限。',
      materials: [],
    };
    try {
      await f.app.call('session.send', sent);
      await ready;
      if (scenario === 'cancel') {
        await f.app.call('session.cancel', scope);
        release();
        await expect
          .poll(async () => (await f.app.snapshot(scope)).run?.state, { timeout: 20000 })
          .toBe('cancelled');
        await f.app.call('session.send', {
          ...scope,
          instructionId: randomUUID(),
          text: '停止研究，接下来先讨论。',
          materials: [],
        });
        await expect
          .poll(async () => (await f.app.snapshot(scope)).run?.state, { timeout: 20000 })
          .toBe('completed');
      } else {
        if (scenario === 'new-instruction' || scenario === 'new-during-prepare') {
          await f.app.call('session.send', {
            ...scope,
            instructionId: randomUUID(),
            text: '先不执行研究，接下来先讨论。',
            materials: [],
          });
          release();
          await expect
            .poll(
              async () => {
                const current = await f.app.snapshot(scope);
                return (
                  current.run?.state === 'completed' &&
                  current.messages.some(
                    (message) =>
                      message.role === 'assistant' && message.text === '好的，我们继续讨论。',
                  )
                );
              },
              { timeout: 20000 },
            )
            .toBe(true);
        } else {
          if (scenario === 'changed') {
            await writeFile(join(f.project.path, 'source.md'), '更正后的样本，须重新核对。');
            release();
          }
          await expect
            .poll(async () => (await f.app.snapshot(scope)).run?.state, { timeout: 20000 })
            .toBe(scenario === 'start' ? 'waiting' : 'interrupted');
        }
      }
      const calls = await f.app.call('research.graphCalls', scope);
      if (scenario !== 'start') {
        expect(calls.calls).toHaveLength(0);
        return;
      }
      expect(calls.calls).toHaveLength(1);
      const snapshot = await f.app.snapshot(scope);
      assert(snapshot.run?.graph);
      const original = snapshot.messages.filter(
        (message) => message.role === 'user' && !message.origin,
      );
      expect(original.map((message) => message.text)).toEqual([sent.text]);
      expect(snapshot.messages.some((message) => message.origin === 'agent')).toBe(true);
      expect(await readFile(join(f.project.path, 'report.md'), 'utf8')).toContain('42');
      expect(await f.app.call('session.send', sent)).toMatchObject({
        instructionId: sent.instructionId,
      });
      expect((await f.app.call('research.graphCalls', scope)).calls).toHaveLength(1);
      await f.app.call('session.send', {
        ...scope,
        instructionId: randomUUID(),
        text: '{"confirm":true}',
        materials: [],
      });
      await expect
        .poll(async () => (await f.app.snapshot(scope)).run?.state, { timeout: 20000 })
        .toBe('completed');
      await f.app.call('session.send', {
        ...scope,
        instructionId: randomUUID(),
        text: '谢谢，接下来先讨论。',
        materials: [],
      });
      await expect
        .poll(
          async () => {
            const current = (await f.app.snapshot(scope)).run;
            return current?.state === 'completed' && !current.graph;
          },
          { timeout: 20000 },
        )
        .toBe(true);
    } finally {
      release();
      await f.app.close();
      await model.close();
    }
  });
}
