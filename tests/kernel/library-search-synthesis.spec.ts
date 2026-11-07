import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import type { ResourceEvidence } from '../../packages/protocol/dist/resources.js';
import { modelToolCalls, searchSynthesisResponse } from '../fixtures/search-synthesis-model.js';
import { createModelServer, type ModelServer } from '../model-server.js';

const marker = 'SEARCH_SYNTHESIS_SHARED_741';

async function fixture(
  info: ReturnType<typeof test.info>,
  options: {
    prepare?: boolean;
    skipBody?: boolean;
    beforeHandoff?: (
      app: KernelApplication,
      projectId: string,
      sources: ResourceEvidence[],
    ) => Promise<void>;
  } = {},
) {
  const root = info.outputPath('isolated');
  await mkdir(root, { recursive: true });
  let libraryId = '';
  let app: KernelApplication;
  let model: ModelServer;
  model = await createModelServer({
    respond: searchSynthesisResponse({
      model: () => model,
      libraryId: () => libraryId,
      marker,
      ...(options.skipBody ? { skipBody: true } : {}),
      beforeHandoff: async (sources) => options.beforeHandoff?.(app, project.id, sources),
    }),
  });
  app = new KernelApplication(join(root, 'profile'), {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
  });
  await app.initialize();
  const project = await app.call('project.create', {
    path: join(root, 'project'),
    trust: 'trusted',
  });
  const session = await app.call('session.create', { projectId: project.id });
  const scope = { projectId: project.id, sessionId: session.id };
  await app.call('library.grant', { read: true, write: true, send: true, autoBackup: false });
  libraryId = (await app.call('library.status', {})).id;
  for (const value of [42, 17])
    await app.call('library.createNote', {
      libraryId,
      noteId: randomUUID(),
      title: `样本${value}`,
      content: `${marker}：结果${value}，条件甲，n=1。`,
    });
  if (options.prepare !== false) {
    const requestId = randomUUID();
    await app.call('library.prepareFulltext', {
      libraryId,
      requestId,
      mode: 'refresh',
      kinds: ['note'],
    });
    await expect
      .poll(async () => (await app.call('library.fulltextJob', { libraryId, requestId })).job.state)
      .toBe('completed');
  }
  const instructionId = randomUUID();
  const start = () =>
    app.call('session.send', {
      ...scope,
      instructionId,
      text: `请查找${marker}并比较研究，保存报告与过程。`,
      materials: [],
    });
  const wait = async () => {
    await expect
      .poll(
        async () => {
          const current = await app.snapshot(scope);
          return ['completed', 'failed', 'waiting', 'cancelled'].includes(current.run?.state ?? '');
        },
        { timeout: 60000 },
      )
      .toBe(true);
    return app.snapshot(scope);
  };
  return {
    app,
    model,
    project,
    scope,
    libraryId,
    start,
    wait,
    close: async () => {
      await app.close();
      await model.close();
    },
  };
}

test('an Agent without a workbench consumes real fulltext hits before synthesis reads and saves', async () => {
  const f = await fixture(test.info());
  try {
    const accepted = await f.start();
    await expect
      .poll(
        async () =>
          (await f.app.call('research.graphCalls', f.scope)).calls[0]?.executions[0]?.run.state,
        { timeout: 60000 },
      )
      .toBe('completed');
    const call = (await f.app.call('research.graphCalls', f.scope)).calls[0]!;
    expect(call.executions[0]?.check.delivery).toBe('usable');
    const run = call.executions[0]!.run;
    expect(run.graph?.libraryId).toBe(f.libraryId);
    expect(
      run.graphProgress?.evidence.contentReads?.filter((item) => item.content.kind === 'text'),
    ).toHaveLength(2);
    expect(await readFile(join(f.project.path, 'report.md'), 'utf8')).toContain('相差25');
    expect(await readFile(join(f.project.path, 'process.md'), 'utf8')).toContain('n=1');
    const calls = modelToolCalls(f.model);
    expect(calls).toContain('library_searchFulltext');
    expect(calls).not.toContain('library_prepareFulltext');
    expect(calls).not.toContain('read_workbench_context');
    const before = f.model.requests.length;
    expect(await f.start()).toEqual(accepted);
    await f.app.call('research.graphCalls', f.scope);
    expect(f.model.requests).toHaveLength(before);
  } finally {
    await f.close();
  }
});

test('unprepared coverage does not prepare or start a synthesis automatically', async () => {
  const f = await fixture(test.info(), { prepare: false });
  try {
    await f.start();
    await expect
      .poll(async () => (await f.app.snapshot(f.scope)).run?.state, { timeout: 30000 })
      .toBe('completed');
    expect((await f.app.call('research.graphCalls', f.scope)).calls).toHaveLength(0);
    const coverage = await f.app.call('library.fulltextStatus', {
      libraryId: f.libraryId,
      kinds: ['note'],
    });
    expect(coverage.coverage.counts.pending).toBe(2);
    expect(modelToolCalls(f.model)).not.toContain('library_prepareFulltext');
  } finally {
    await f.close();
  }
});

test('search excerpts cannot satisfy the graph body-read requirement', async () => {
  const f = await fixture(test.info(), { skipBody: true });
  try {
    await f.start();
    await expect
      .poll(async () => (await f.app.snapshot(f.scope)).run?.graphProgress?.kind, {
        timeout: 45000,
      })
      .toBe('graph.waiting');
    const call = (await f.app.call('research.graphCalls', f.scope)).calls[0]!;
    expect(call.executions[0]?.check.delivery).not.toBe('usable');
    expect(call.executions[0]?.run.graphProgress?.evidence.contentReads ?? []).toHaveLength(0);
  } finally {
    await f.close();
  }
});

for (const change of ['revision', 'delete', 'send', 'trust'] as const)
  test(`search-to-workflow refuses a source after ${change} changes before handoff`, async () => {
    const f = await fixture(test.info(), {
      beforeHandoff: async (app, projectId, sources) => {
        const ref = sources[0]!.ref;
        assert(ref.source === 'note');
        if (change === 'revision') {
          const read = await app.call('library.note', {
            libraryId: ref.libraryId,
            noteId: ref.noteId,
          });
          await app.call('library.saveNote', {
            libraryId: ref.libraryId,
            noteId: ref.noteId,
            basis: read.basis,
            expectedRevision: read.note.revision,
            content: 'Current changed material',
          });
        } else if (change === 'send') {
          await app.call('library.grant', {
            read: true,
            write: true,
            send: false,
            autoBackup: false,
          });
        } else if (change === 'trust') {
          await app.call('project.grant', { projectId, trust: 'restricted', autoBackup: false });
        } else {
          const read = await app.call('library.note', {
            libraryId: ref.libraryId,
            noteId: ref.noteId,
          });
          await app.call('library.changeTrash', {
            libraryId: ref.libraryId,
            requestId: randomUUID(),
            target: { kind: 'note', id: ref.noteId },
            expectedRevision: read.note.revision,
            action: 'trash',
          });
        }
      },
    });
    try {
      await f.start();
      await f.wait();
      expect((await f.app.call('research.graphCalls', f.scope)).calls).toHaveLength(0);
    } finally {
      await f.close();
    }
  });

test('cancelling the original advancement before handoff starts no replacement graph', async () => {
  let entered = false;
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const f = await fixture(test.info(), {
    beforeHandoff: async () => {
      entered = true;
      await gate;
    },
  });
  try {
    await f.start();
    await expect.poll(() => entered, { timeout: 30000 }).toBe(true);
    f.app.harness.cancel(f.scope.projectId, f.scope.sessionId);
    release();
    await expect
      .poll(async () => (await f.app.snapshot(f.scope)).run?.state, { timeout: 30000 })
      .toBe('cancelled');
    expect((await f.app.call('research.graphCalls', f.scope)).calls).toHaveLength(0);
  } finally {
    release();
    await f.close();
  }
});
