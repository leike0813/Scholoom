import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import { startKernelServer } from '../../apps/kernel/dist/server.js';
import { createKernelClient } from '../../packages/client/dist/index.js';
import { OperationError } from '../../packages/protocol/dist/core.js';
import { protocolVersion } from '../../packages/protocol/dist/index.js';
import type { ResearchInputs } from '../../packages/protocol/dist/research.js';
import {
  literatureAnalysisResponse,
  literatureAnalysisSource,
  literatureScoringResponse,
} from '../fixtures/literature-analysis-model.js';
import { createModelServer, type ModelServer } from '../model-server.js';

type Selection = ResearchInputs['research.acceptAnalysis'];
const Database = createRequire(new URL('../../apps/kernel/package.json', import.meta.url))(
  'better-sqlite3',
);

async function setup(full: boolean) {
  const python = process.env.SCHOOLOOM_LITERATURE_PYTHON;
  assert(python, 'Explicitly select the prepared Python for the actual product bridge.');
  const root = await mkdtemp(join(tmpdir(), 'scholoom-analysis-admission-'));
  let acceptTool: Omit<Selection, 'projectId' | 'sessionId'> | undefined;
  let beforeTool = () => {};
  let model: ModelServer;
  model = await createModelServer({
    respond: (input) => {
      const tools = model.requests.at(-1)?.tools as { name: string }[];
      if (tools?.some((tool) => tool.name === 'accept_library_analysis')) {
        if (!acceptTool || input.calls.includes('accept_library_analysis'))
          return { text: '已核查接纳结果。' };
        beforeTool();
        return { tool: { name: 'accept_library_analysis', input: acceptTool } };
      }
      return full
        ? literatureAnalysisResponse(model)(input)
        : literatureScoringResponse(model)(input);
    },
  });
  const options = {
    modelEndpoint: model.url,
    environment: { MINIMAX_CN_API_KEY: 'synthetic' },
    literaturePython: python,
    ...(process.env.SCHOOLOOM_TEST_WORKER_ENTRY
      ? { workerEntry: new URL(process.env.SCHOOLOOM_TEST_WORKER_ENTRY) }
      : {}),
  };
  let app = new KernelApplication(join(root, 'profile'), options);
  await app.initialize();
  await app.call('library.grant', { read: true, write: true, send: true, autoBackup: false });
  const sourcePath = join(root, 'original.txt');
  await writeFile(sourcePath, literatureAnalysisSource);
  const batch = await app.call('library.importFiles', {
    batchId: randomUUID(),
    paths: [sourcePath],
    storage: 'managed',
    purpose: 'body',
    version: 'published',
    origin: 'analysis-acceptance-test',
  });
  await expect
    .poll(async () => (await app.call('library.batch', { batchId: batch.id })).batch.state)
    .toBe('completed');
  const sourceId = (await app.call('library.batch', { batchId: batch.id })).entries[0]?.sourceId;
  assert(sourceId);
  const attachment = (await app.call('library.attachments', { sourceId })).attachments[0];
  assert(attachment);
  const project = await app.call('project.create', {
    path: join(root, 'project'),
    trust: 'trusted',
  });
  await app.call('files.mkdir', {
    projectId: project.id,
    path: 'analysis',
    operationId: randomUUID(),
  });
  const session = await app.call('session.create', { projectId: project.id });
  const scope = { projectId: project.id, sessionId: session.id };
  const libraryId = (await app.call('library.status', {})).id;
  const source = await app.call('resources.describe', {
    locator: {
      source: 'library',
      libraryId,
      attachmentId: attachment.id,
      materialVersionId: attachment.materialVersionId,
    },
  });
  const graph = {
    ...scope,
    invocationId: randomUUID(),
    instructionId: randomUUID(),
    graphId: 'scholoom.literature-analysis',
    version: '1',
    config: { outputDirectory: 'analysis', scoreOnly: !full, language: 'en-US' },
    materials: [{ ref: source.ref, basis: source.basis }],
    text: 'Analyze the synthetic original. Save project files only.',
  };
  const receipt = await app.call('research.requestGraph', graph);
  await expect
    .poll(
      async () => {
        const run = (await app.call('workbench.snapshot', scope)).run;
        if (run?.state === 'waiting' || run?.state === 'failed')
          throw new Error(JSON.stringify(run));
        return run?.state;
      },
      { timeout: 90000 },
    )
    .toBe('completed');
  const selection: Selection = {
    ...scope,
    originSessionId: session.id,
    invocationId: graph.invocationId,
    runId: receipt.runId,
    libraryId,
    requestId: randomUUID(),
    analysisId: randomUUID(),
    expectedRevision: 0,
    purpose: { kind: 'general' },
  };
  expect((await app.call('library.analyses', { libraryId, sourceId })).analyses).toEqual([]);
  return {
    get app() {
      return app;
    },
    root,
    project,
    sourceId,
    graph,
    selection,
    model,
    tool(input: Selection, before = () => {}) {
      const { projectId: _projectId, sessionId: _sessionId, ...rest } = input;
      acceptTool = rest;
      beforeTool = before;
    },
    async restart() {
      await app.close();
      app = new KernelApplication(join(root, 'profile'), options);
      await app.initialize();
    },
    async close() {
      await app.close();
      await model.close();
    },
  };
}

test('full original graph acceptance freezes revisions and protects partial adoption, retries, restart and copies', async () => {
  test.setTimeout(180000);
  const f = await setup(true);
  let server: Awaited<ReturnType<typeof startKernelServer>> | undefined;
  let client: ReturnType<typeof createKernelClient> | undefined;
  try {
    const { selection, project } = f;
    const session = await f.app.call('session.create', { projectId: project.id });
    const input = {
      ...selection,
      sessionId: session.id,
      purpose: { kind: 'question' as const, question: 'Can this paper support my project?' },
    };
    const status = {
      protocolVersion,
      nodeVersion: process.versions.node,
      processId: process.pid,
      instanceId: randomUUID(),
      dataDirectory: join(f.root, 'profile'),
      startedAt: new Date().toISOString(),
      state: 'running' as const,
    };
    server = await startKernelServer(status, async () => {}, f.app);
    client = createKernelClient({ ...status, url: server.url, token: server.token });
    await client.connect();
    expect((await client.status()).capabilities).toContain('research.acceptAnalysis');
    expect((await client.status()).capabilities).not.toContain('library.acceptAnalysis');
    // A caller cannot smuggle evidence or a trusted identity through the shared RPC contract.
    for (const extra of [
      { actor: { kind: 'human', id: 'forged' } },
      { contents: [] },
      { model: 'invented' },
      { provenance: {} },
      { method: {} },
    ])
      await expect(
        client.call('research.acceptAnalysis', { ...input, ...extra }),
      ).rejects.toMatchObject({ code: 'invalidRequest' });
    const store = f.app.projects.get(project.id);
    const save = store.save.bind(store);
    for (const path of ['research', 'research/analysis-adoptions'])
      await f.app.call('files.mkdir', { projectId: project.id, path, operationId: randomUUID() });
    const occupied = `research/analysis-adoptions/${input.requestId}.md`;
    await f.app.call('files.save', {
      projectId: project.id,
      path: occupied,
      content: 'Existing project decision.\n',
    });
    const calls = f.model.requests.length;
    const partial = await client.call('research.acceptAnalysis', input);
    expect(partial.library).toMatchObject({ state: 'committed', revision: 1 });
    expect(partial.adoption).toMatchObject({ state: 'failed' });
    expect(await readFile(join(project.path, occupied), 'utf8')).toBe(
      'Existing project decision.\n',
    );
    await rename(join(project.path, occupied), join(project.path, 'original-decision.md'));
    const metadata = await f.app.call('library.analysis', {
      libraryId: input.libraryId,
      analysisId: input.analysisId,
      revision: 1,
    });
    expect(metadata.analysis).toMatchObject({
      mode: 'full',
      purpose: input.purpose,
      createdBy: { kind: 'human', id: 'local' },
      provenance: {
        projectId: project.id,
        sessionId: selection.originSessionId,
        runId: selection.runId,
        invocationId: selection.invocationId,
        instructionId: f.graph.instructionId,
        libraryId: input.libraryId,
        sourceId: f.sourceId,
      },
    });
    expect(metadata.analysis.method).toMatchObject({
      packageVersion: 'c5951a302ef052dee67f8acec2ca570eda4b7851',
      runnerVersion: '1.2.0',
    });
    expect(metadata.analysis.provenance.models).toEqual([
      (
        await f.app.call('workbench.snapshot', {
          projectId: project.id,
          sessionId: selection.originSessionId,
        })
      ).run?.modelConfig,
    ]);
    const filenames: Record<string, string> = {
      digest: 'digest.md',
      references: 'references.json',
      citations: 'citation_analysis.json',
      matching: 'literature_matching_metadata.json',
      'citation-report': 'citation_analysis.md',
      score: 'literature_score.json',
      process: 'process.md',
    };
    for (const role of metadata.analysis.contents) {
      const body = await f.app.call('library.readAnalysis', {
        libraryId: input.libraryId,
        analysisId: input.analysisId,
        revision: 1,
        role: role.role,
      });
      expect(body.text).toBe(
        await readFile(join(project.path, 'analysis', filenames[role.role]!), 'utf8'),
      );
    }
    // Repair only the original adoption, including through another current session.
    const repaired = await client.call('research.acceptAnalysis', {
      ...input,
      purpose: { question: input.purpose.question, kind: 'question' },
    });
    expect(repaired.adoption.state).toBe('confirmed');
    client.dispose();
    client = undefined;
    await server.stop();
    server = undefined;
    const pointer = await readFile(join(project.path, repaired.adoption.path), 'utf8');
    expect(pointer).toContain(input.analysisId);
    expect(pointer).toContain(input.purpose.question);
    expect(pointer).not.toContain('# Synthetic');
    for (const changed of [
      { analysisId: randomUUID() },
      { expectedRevision: 1 },
      { purpose: { kind: 'general' as const } },
      { runId: randomUUID() },
    ])
      await expect(
        f.app.call('research.acceptAnalysis', { ...input, ...changed }),
      ).rejects.toMatchObject({ code: 'invalidRequest' });
    store.save = async (...args) => {
      const edit = await save(...args);
      if (args[0].startsWith('research/analysis-adoptions/'))
        throw new OperationError('outcomeUnknown', 'Controlled loss after project commit');
      return edit;
    };
    const update = { ...input, requestId: randomUUID(), expectedRevision: 1 };
    const second = await f.app.call('research.acceptAnalysis', update);
    store.save = save;
    expect(second.library).toMatchObject({ state: 'committed', revision: 2 });
    expect(second.adoption.state).toBe('unknown');
    expect((await f.app.call('research.acceptAnalysis', update)).adoption.state).toBe('confirmed');
    // New attempts require actual original roles, not historical or current unrelated bodies.
    const digestPath = join(project.path, 'analysis/digest.md');
    const digest = await readFile(digestPath, 'utf8');
    await writeFile(digestPath, '# Replaced unrelated body\n');
    await expect(
      f.app.call('research.acceptAnalysis', {
        ...input,
        analysisId: randomUUID(),
        requestId: randomUUID(),
        expectedRevision: 0,
      }),
    ).rejects.toMatchObject({ code: 'contentChanged' });
    await writeFile(digestPath, digest);
    await rename(join(project.path, 'analysis'), join(project.path, 'moved-analysis'));
    await expect(
      f.app.call('research.acceptAnalysis', {
        ...input,
        analysisId: randomUUID(),
        requestId: randomUUID(),
        expectedRevision: 0,
      }),
    ).rejects.toMatchObject({ code: 'notFound' });
    const old = await f.app.call('research.acceptAnalysis', {
      ...input,
      sessionId: selection.sessionId,
    });
    expect(old.library).toMatchObject({ state: 'committed', revision: 1 });
    expect(old.adoption.state).toBe('confirmed');
    expect(f.model.requests.length).toBe(calls);
    const materialQueries = await f.app.call('research.attempts', {
      projectId: project.id,
      sessionId: input.sessionId,
    });
    expect(materialQueries.attempts).toEqual([]);
    expect(
      (
        await f.app.call('research.graphCalls', {
          projectId: project.id,
          sessionId: selection.originSessionId,
        })
      ).calls,
    ).toHaveLength(1);
    await f.restart();
    expect((await f.app.call('research.acceptAnalysis', input)).library).toMatchObject({
      state: 'committed',
      revision: 1,
    });
    const backup = await f.app.projects.get(project.id).backup();
    const copy = await f.app.call('project.restore', {
      projectId: project.id,
      backupId: backup.id,
      destination: join(f.root, 'restored'),
    });
    await expect(
      f.app.call('research.acceptAnalysis', { ...input, projectId: copy.id }),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    await expect(
      f.app.call('research.acceptAnalysis', {
        ...input,
        projectId: copy.id,
        requestId: randomUUID(),
        analysisId: randomUUID(),
        expectedRevision: 0,
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
  } finally {
    client?.dispose();
    await server?.stop();
    await f.close();
  }
});

test('score_only graph acceptance uses one ordinary tool, current authorization and original proof; unknown publish never replays', async () => {
  test.setTimeout(180000);
  const f = await setup(false);
  try {
    const { selection, project } = f;
    let current = await f.app.call('session.create', { projectId: project.id });
    let input = { ...selection, sessionId: current.id };
    const db = new Database(join(project.path, '.scholoom/project.sqlite'));
    try {
      const row = db.prepare('SELECT value FROM runs WHERE id = ?').get(input.runId) as {
        value: string;
      };
      const run = JSON.parse(row.value);
      const legacy = structuredClone(run),
        missingModel = structuredClone(run),
        mixedRole = structuredClone(run);
      delete legacy.graph.libraryId;
      delete missingModel.modelConfig;
      mixedRole.graphProgress.evidence.roleResults[0].result.editId = randomUUID();
      for (const invalid of [legacy, missingModel, mixedRole]) {
        db.prepare('UPDATE runs SET value = ? WHERE id = ?').run(
          JSON.stringify(invalid),
          input.runId,
        );
        await expect(f.app.call('research.acceptAnalysis', input)).rejects.toMatchObject({
          code: 'unavailable',
        });
      }
      db.prepare('UPDATE runs SET value = ? WHERE id = ?').run(row.value, input.runId);
    } finally {
      db.close();
    }
    f.tool(input, () => {
      f.app.library.grant({ read: true, write: true, send: false, autoBackup: false });
    });
    await f.app.call('session.send', {
      projectId: project.id,
      sessionId: current.id,
      instructionId: randomUUID(),
      text: 'Explicitly save the completed paper analysis to the library.',
      materials: [],
    });
    await expect
      .poll(
        async () =>
          (await f.app.call('workbench.snapshot', { projectId: project.id, sessionId: current.id }))
            .run?.state,
        { timeout: 30000 },
      )
      .toMatch(/completed|failed/);
    expect(
      (
        await f.app.call('library.analysisReceipt', {
          libraryId: input.libraryId,
          requestId: input.requestId,
        })
      ).state,
    ).toBe('notFound');
    await f.app.call('library.grant', { read: true, write: true, send: true, autoBackup: false });
    current = await f.app.call('session.create', { projectId: project.id });
    input = { ...input, sessionId: current.id };
    f.tool(input);
    await f.app.call('session.send', {
      projectId: project.id,
      sessionId: current.id,
      instructionId: randomUUID(),
      text: 'Explicitly save now with restored permission.',
      materials: [],
    });
    await expect
      .poll(
        async () =>
          (
            await f.app.call('library.analysisReceipt', {
              libraryId: input.libraryId,
              requestId: input.requestId,
            })
          ).state,
        { timeout: 30000 },
      )
      .toBe('committed');
    await expect
      .poll(
        async () =>
          (await f.app.call('workbench.snapshot', { projectId: project.id, sessionId: current.id }))
            .run?.state,
        { timeout: 30000 },
      )
      .toBe('completed');
    const toolRequest = f.model.requests.find((request) =>
      (request.tools as { name: string }[])?.some(
        (tool) => tool.name === 'accept_library_analysis',
      ),
    );
    assert(toolRequest);
    const tool = (
      toolRequest.tools as {
        name: string;
        input_schema: { properties: Record<string, unknown>; additionalProperties: boolean };
      }[]
    ).find((item) => item.name === 'accept_library_analysis')!;
    expect(tool.input_schema.additionalProperties).toBe(false);
    expect(
      Object.keys(tool.input_schema.properties).filter((key) =>
        ['projectId', 'sessionId', 'provenance', 'actor', 'contents', 'model'].includes(key),
      ),
    ).toEqual([]);
    const metadata = await f.app.call('library.analysis', {
      libraryId: input.libraryId,
      analysisId: input.analysisId,
    });
    expect(metadata.analysis.mode).toBe('score_only');
    expect(metadata.analysis.contents.map((item) => item.role).sort()).toEqual([
      'process',
      'score',
    ]);
    expect(metadata.analysis.createdBy).toEqual({ kind: 'agent', id: current.id });
    expect(metadata.analysis.provenance.sessionId).toBe(selection.originSessionId);
    for (const role of ['process', 'score'] as const)
      expect(
        (
          await f.app.call('library.readAnalysis', {
            libraryId: input.libraryId,
            analysisId: input.analysisId,
            revision: 1,
            role,
          })
        ).text,
      ).toBe(
        await readFile(
          join(
            project.path,
            'analysis',
            role === 'process' ? 'process.md' : 'literature_score.json',
          ),
          'utf8',
        ),
      );
    // The host boundary loses publication before library acceptance: retain dispatch identity.
    const pending = { ...input, requestId: randomUUID(), analysisId: randomUUID() };
    const accept = f.app.library.acceptAnalysis.bind(f.app.library);
    let attempts = 0;
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    f.app.library.acceptAnalysis = async () => {
      attempts++;
      await gate;
      throw new OperationError('outcomeUnknown', 'Controlled publication loss');
    };
    const publishing = f.app.call('research.acceptAnalysis', pending);
    try {
      await expect.poll(() => attempts).toBe(1);
      await expect(
        f.app.call('research.acceptAnalysis', { ...pending, analysisId: randomUUID() }),
      ).rejects.toMatchObject({ code: 'invalidRequest' });
      await expect(f.app.call('research.acceptAnalysis', pending)).rejects.toMatchObject({
        code: 'outcomeUnknown',
      });
    } finally {
      release();
    }
    expect((await publishing).library.state).toBe('unknown');
    f.app.library.acceptAnalysis = accept;
    expect((await f.app.call('research.acceptAnalysis', pending)).library.state).toBe('unknown');
    const query = f.app.library.analysisReceipt.bind(f.app.library);
    // Controlled receipt boundary only: prepared must not trigger publication or verification.
    f.app.library.analysisReceipt = (request) =>
      request.requestId === pending.requestId
        ? {
            libraryId: pending.libraryId,
            requestId: pending.requestId,
            analysisId: pending.analysisId,
            state: 'prepared',
          }
        : query(request);
    expect((await f.app.call('research.acceptAnalysis', pending)).library.state).toBe('prepared');
    f.app.library.analysisReceipt = query;
    expect(attempts).toBe(1);
    await f.restart();
    expect((await f.app.call('research.acceptAnalysis', pending)).library.state).toBe('unknown');
  } finally {
    await f.close();
  }
});
