import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rename, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import { ManualApplication } from '../../apps/kernel/dist/manual.js';
import { sourceKey } from '../../apps/kernel/dist/research-graphs/content-reads.js';
import { encodeReportHeader } from '../../packages/editor/dist/report-codec.js';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';
import { type CallContext, OperationError } from '../../packages/protocol/dist/core.js';
import type { GraphExecution } from '../../packages/protocol/dist/execution.js';
import type { AcceptAnalysis } from '../../packages/protocol/dist/library.js';
import type {
  ResourceDescriptor,
  ResourceLocator,
  ResourceRef,
} from '../../packages/protocol/dist/resources.js';
import { analysisInput, analysisSourceText } from '../library-analysis-fixture.js';
import { createModelServer } from '../model-server.js';

const human: CallContext = {
  moduleId: 'research',
  role: 'product',
  principal: { kind: 'human', id: 'resource-fixture-human' },
};
// Only ingestion provenance/execution eligibility are controlled here. The resource port,
// broker, catalog, SQLite and all bytes are production implementations, with no research graph run.
class ResourceHost extends ManualApplication {
  readonly instanceId = randomUUID();
  admit(input: AcceptAnalysis) {
    return this.acceptVerifiedAnalysis(input, human, () => {});
  }
  protected override checkExecutionContext(context: CallContext) {
    if (context.instanceId !== this.instanceId || context.runId !== 'resource-fixture-run')
      throw new OperationError('instanceMismatch', 'Controlled execution is not active.');
  }
  context(projectId: string): CallContext {
    const sessionId = randomUUID();
    return {
      moduleId: 'harness',
      role: 'execution',
      principal: { kind: 'agent', id: sessionId },
      projectId,
      sessionId,
      runId: 'resource-fixture-run',
      instanceId: this.instanceId,
      workDomain: { kind: 'project', projectId, sessionId },
    };
  }
}
class ModelHost extends KernelApplication {
  admit(input: AcceptAnalysis) {
    return this.acceptVerifiedAnalysis(input, human, () => {});
  }
}
async function seed(
  app: ManualApplication & { admit(input: AcceptAnalysis): Promise<unknown> },
  root: string,
) {
  await app.call('library.grant', { read: true, write: true, send: true, autoBackup: false });
  const path = join(root, 'original.txt');
  await writeFile(path, analysisSourceText);
  const batch = await app.call('library.importFiles', {
    batchId: randomUUID(),
    paths: [path],
    storage: 'managed',
    purpose: 'body',
    version: 'published',
    origin: 'analysis-resource-fixture',
  });
  await expect
    .poll(async () => (await app.call('library.batch', { batchId: batch.id })).batch.state)
    .toBe('completed');
  const entry = (await app.call('library.batch', { batchId: batch.id })).entries[0];
  assert(entry?.sourceId && entry.attachmentId);
  const attachment = await app.call('library.attachment', { attachmentId: entry.attachmentId });
  const libraryId = (await app.call('library.status', {})).id;
  const input = analysisInput(libraryId, entry.sourceId, attachment);
  input.contents = input.contents.map((content) =>
    content.role === 'digest' ? { ...content, text: '中😀文\r\n# Exact old analysis\n' } : content,
  );
  expect(await app.admit(input)).toMatchObject({ state: 'committed', revision: 1 });
  const ref: Extract<ResourceRef, { source: 'analysis' }> = {
    source: 'analysis',
    libraryId,
    analysisId: input.analysisId,
    revision: 1,
    role: 'digest',
  };
  return { input, ref, attachment, sourceId: entry.sourceId };
}
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-analysis-resources-'));
  const app = new ResourceHost(join(root, 'profile'));
  await app.initialize();
  return { app, root, ...(await seed(app, root)) };
}

test('analysis resources preserve exact revisions/roles, bounded text/bytes and readonly capabilities without a harness', async () => {
  const { app, input, ref } = await fixture();
  try {
    assert(!('harness' in app));
    const descriptor = await app.call('resources.describe', { locator: ref });
    expect(descriptor).toMatchObject({
      ref,
      name: 'digest.md',
      format: 'text',
      capabilities: { read: true, write: false, readingRecords: false, render: false },
    });
    const old = input.contents.find((content) => content.role === ref.role)!.text;
    expect(
      await app.admit({
        ...input,
        requestId: randomUUID(),
        expectedRevision: 1,
        mode: 'score_only',
        contents: input.contents.filter((content) => ['score', 'process'].includes(content.role)),
      }),
    ).toMatchObject({ state: 'committed', revision: 2 });
    const scope = { ref, basis: descriptor.basis };
    expect(
      await app.call('resources.read', { ...scope, encoding: 'utf8', offset: 1, limit: 2 }),
    ).toMatchObject({ data: '😀', offset: 1, nextOffset: 3, size: old.length, unit: 'utf16' });
    const bytes: Buffer[] = [];
    let offset = 0;
    for (;;) {
      const page = await app.call('resources.read', {
        ...scope,
        encoding: 'base64',
        offset,
        limit: 5,
      });
      const chunk = Buffer.from(page.data, 'base64');
      expect(chunk.length).toBeLessThanOrEqual(5);
      expect(page.unit).toBe('byte');
      bytes.push(chunk);
      if (page.nextOffset === undefined) break;
      expect(page.nextOffset).toBe(offset + chunk.length);
      offset = page.nextOffset;
    }
    expect(Buffer.concat(bytes)).toEqual(Buffer.from(old));
    const jsonRef = { ...ref, role: 'score' as const, revision: 2 };
    const json = await app.call('resources.describe', { locator: jsonRef });
    expect(json).toMatchObject({
      name: 'score.json',
      format: 'text',
      capabilities: { write: false, render: false },
    });
    expect(
      (await app.call('resources.read', { ref: jsonRef, basis: json.basis, encoding: 'utf8' }))
        .data,
    ).toBe(input.contents.find((content) => content.role === 'score')!.text);
    expect(
      new Set([
        sourceKey(descriptor),
        sourceKey(json),
        sourceKey({ ref: { ...jsonRef, revision: 1 }, basis: 'irrelevant' }),
      ]).size,
    ).toBe(3);
    await expect(
      app.call('resources.describe', { locator: { ...ref, revision: 2 } }),
    ).rejects.toMatchObject({ code: 'notFound' });
    await expect(
      app.call('resources.read', { ...scope, basis: json.basis, encoding: 'utf8' }),
    ).rejects.toMatchObject({ code: 'contentChanged' });
    await expect(
      app.call('resources.save', { ...scope, content: 'never overwrite' }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    await expect(
      app.call('resources.document', { ...scope, request: { method: 'pdfInfo', input: {} } }),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    for (const revision of [0, -1, 'latest', undefined])
      await expect(
        app.call('resources.describe', {
          locator: { ...ref, revision } as unknown as ResourceLocator,
        }),
      ).rejects.toMatchObject({ code: 'invalidRequest' });
    await expect(
      app.call('resources.describe', {
        locator: { ...ref, role: 'unknown' } as unknown as ResourceLocator,
      }),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    expect((await app.call('resources.read', { ...scope, encoding: 'utf8' })).data).toBe(old);
  } finally {
    await app.close();
  }
});

test('source attachment loss does not erase historical resource bytes; source and analysis trash remain authoritative', async () => {
  const { app, ref, attachment, sourceId } = await fixture();
  try {
    const descriptor = await app.call('resources.describe', { locator: ref });
    const read = () =>
      app.call('resources.read', { ref, basis: descriptor.basis, encoding: 'utf8' });
    const original = await read();
    await unlink(join(app.library.directory, 'materials', attachment.id));
    expect(
      (await app.call('library.analysis', { libraryId: ref.libraryId, analysisId: ref.analysisId }))
        .sourceStatus.state,
    ).toBe('missing');
    expect(await read()).toEqual(original);
    expect(
      await app.call('library.changeTrash', {
        libraryId: ref.libraryId,
        requestId: randomUUID(),
        target: { kind: 'attachment', id: attachment.id },
        expectedRevision: 0,
        action: 'trash',
      }),
    ).toMatchObject({ state: 'committed' });
    expect(
      (await app.call('library.analysis', { libraryId: ref.libraryId, analysisId: ref.analysisId }))
        .sourceStatus.state,
    ).toBe('deleted');
    expect(await read()).toEqual(original);
    const change = async (
      target: { kind: 'source' | 'analysis'; id: string },
      revision: number,
      action: 'trash' | 'restore',
    ) => {
      const result = await app.call('library.changeTrash', {
        libraryId: ref.libraryId,
        requestId: randomUUID(),
        target,
        expectedRevision: revision,
        action,
      });
      assert(result.state === 'committed');
      return result.record.revision;
    };
    const analysis = await app.call('library.analysis', {
      libraryId: ref.libraryId,
      analysisId: ref.analysisId,
    });
    const separate = await change(
      { kind: 'analysis', id: ref.analysisId },
      analysis.trashRevision,
      'trash',
    );
    const source = await app.call('library.get', { sourceId });
    const parent = await change({ kind: 'source', id: sourceId }, source.revision, 'trash');
    await expect(read()).rejects.toMatchObject({ code: 'objectDeleted' });
    await change({ kind: 'source', id: sourceId }, parent, 'restore');
    await expect(app.call('resources.describe', { locator: ref })).rejects.toMatchObject({
      code: 'objectDeleted',
    });
    await change({ kind: 'analysis', id: ref.analysisId }, separate, 'restore');
    expect(await read()).toEqual(original);
    const root = await mkdtemp(join(tmpdir(), 'scholoom-analysis-report-project-'));
    const project = await app.call('project.create', {
      path: join(root, 'project'),
      trust: 'restricted',
    });
    const manifest = {
      version: 1 as const,
      resources: [],
      sources: [{ ref, basis: descriptor.basis }],
      objects: [],
    };
    await app.call('files.save', {
      projectId: project.id,
      path: 'analysis-report.html',
      content: `${encodeReportHeader(manifest)}\n<html><body>Stored analysis source</body></html>`,
    });
    const report = await app.call('resources.describe', {
      locator: { source: 'project', projectId: project.id, path: 'analysis-report.html' },
    });
    const snapshot = await app.call('resources.report', { ref: report.ref, basis: report.basis });
    expect(snapshot.manifest.sources).toEqual(manifest.sources);
    await expect(
      app.call('resources.report', { ref, basis: descriptor.basis }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
  } finally {
    await app.close();
  }
});

test('moving an original project artifact never redirects the stored analysis resource', async () => {
  const { app, root, ref, input } = await fixture();
  try {
    const project = await app.call('project.create', {
      path: join(root, 'origin-project'),
      trust: 'restricted',
    });
    const text = input.contents.find((content) => content.role === 'digest')!.text;
    await app.call('files.save', { projectId: project.id, path: 'digest.md', content: text });
    expect(
      await app.admit({
        ...input,
        requestId: randomUUID(),
        expectedRevision: 1,
        provenance: { ...input.provenance, projectId: project.id },
      }),
    ).toMatchObject({ state: 'committed', revision: 2 });
    const precise = { ...ref, revision: 2 };
    const descriptor = await app.call('resources.describe', { locator: precise });
    await rename(join(project.path, 'digest.md'), join(root, 'moved-digest.md'));
    await expect(
      app.call('files.read', { projectId: project.id, path: 'digest.md' }),
    ).rejects.toBeDefined();
    expect(
      (
        await app.call('resources.read', {
          ref: precise,
          basis: descriptor.basis,
          encoding: 'utf8',
        })
      ).data,
    ).toBe(text);
    expect(
      (
        await app.call('resources.read', {
          ref,
          basis: (await app.call('resources.describe', { locator: ref })).basis,
          encoding: 'utf8',
        })
      ).data,
    ).toBe(text);
  } finally {
    await app.close();
  }
});

for (const boundary of ['read', 'send', 'parent', 'library'] as const) {
  test(`late analysis resource delivery rechecks ${boundary}`, async () => {
    const { app, root, ref, sourceId } = await fixture();
    const originalCatalog = app.library;
    let copy: LiteratureCatalog | undefined,
      release = () => {},
      entered = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const originalRead = originalCatalog.readAnalysis.bind(originalCatalog);
    try {
      const descriptor = await app.call('resources.describe', { locator: ref });
      const project = await app.call('project.create', {
        path: join(root, 'current-project'),
        trust: 'trusted',
      });
      const context = app.context(project.id);
      if (boundary === 'library') {
        const backup = await originalCatalog.backup();
        const restored = await originalCatalog.restore(backup.id, join(root, 'restored'));
        copy = new LiteratureCatalog(restored.directory, () => {});
        await copy.initialize();
        copy.grant({ read: true, write: true, send: true, autoBackup: false });
      }
      let pause = true;
      originalCatalog.readAnalysis = async (input) => {
        const value = await originalRead(input);
        if (pause && (input.limit ?? 0) > 1) {
          pause = false;
          entered();
          await held;
        }
        return value;
      };
      const read = app
        .executionResources(context)
        .read({ ref, basis: descriptor.basis, encoding: 'utf8', limit: 128 });
      const observed = read.then(
        (value) => ({ value }),
        (error) => ({ error }),
      );
      await waiting;
      if (boundary === 'library') Object.defineProperty(app, 'library', { value: copy });
      else if (boundary === 'parent') {
        const source = await app.call('library.get', { sourceId });
        await app.call('library.changeTrash', {
          libraryId: ref.libraryId,
          requestId: randomUUID(),
          target: { kind: 'source', id: sourceId },
          expectedRevision: source.revision,
          action: 'trash',
        });
      } else
        await app.call('library.grant', {
          read: boundary !== 'read',
          write: true,
          send: boundary !== 'send',
          autoBackup: false,
        });
      release();
      expect(await observed).toMatchObject({
        error: {
          code:
            boundary === 'library'
              ? 'instanceMismatch'
              : boundary === 'parent'
                ? 'objectDeleted'
                : 'permissionDenied',
        },
      });
      await expect(
        app
          .executionResources({
            ...context,
            targetRead: { targetProjectId: project.id, access: 'read' },
          })
          .describe(ref),
      ).rejects.toMatchObject({ code: 'permissionDenied' });
    } finally {
      release();
      originalCatalog.readAnalysis = originalRead;
      Object.defineProperty(app, 'library', { value: originalCatalog });
      await copy?.close();
      await app.close();
    }
  });
}

test('real Agent resource reads persist library authority and recheck send after restart without new materials', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-analysis-resource-model-'));
  let resource: ResourceDescriptor;
  const model = await createModelServer({
    respond: ({ calls }) =>
      calls.includes('read_context_resource')
        ? { text: 'Synthetic analysis read.' }
        : {
            tool: {
              name: 'read_context_resource',
              input: { ref: resource.ref, basis: resource.basis, encoding: 'utf8', limit: 128 },
            },
          },
  });
  const options = { modelEndpoint: model.url, environment: { MINIMAX_CN_API_KEY: 'synthetic' } };
  let app = new ModelHost(join(root, 'profile'), options);
  try {
    await app.initialize();
    const { ref } = await seed(app, root);
    resource = await app.call('resources.describe', { locator: ref });
    const project = await app.call('project.create', {
      path: join(root, 'project'),
      trust: 'trusted',
    });
    const session = await app.call('session.create', { projectId: project.id });
    const scope = { projectId: project.id, sessionId: session.id };
    await app.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT read the stored analysis role',
      materials: [],
      contextItems: [{ kind: 'resource', itemId: randomUUID(), ref, basis: resource.basis }],
    });
    await expect
      .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 30000 })
      .toBe('completed');
    const tool = (await app.snapshot(scope)).messages.find(
      (message) => message.tool?.name === 'read_context_resource',
    );
    expect(JSON.parse(tool?.tool?.output ?? '{}')).toMatchObject({
      ref,
      unit: 'utf16',
      data: expect.stringContaining('Exact old analysis'),
    });
    const count = model.requests.length;
    expect(count).toBeGreaterThanOrEqual(2);
    await app.close();
    app = new ModelHost(join(root, 'profile'), options);
    await app.initialize();
    await app.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
    await app.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      text: 'MODEL_CHAT continue without new material',
      materials: [],
    });
    await expect
      .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20000 })
      .toBe('failed');
    expect(model.requests.length).toBe(count);
    expect(
      (await app.call('resources.read', { ref, basis: resource.basis, encoding: 'utf8' })).data,
    ).toContain('Exact old analysis');
  } finally {
    await app.close();
    await model.close();
  }
});

for (const invalidation of ['send', 'analysis', 'source'] as const) {
  test(`analysis material rechecks ${invalidation} at final model admission`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'scholoom-analysis-resource-admission-'));
    const model = await createModelServer();
    const app = new ModelHost(join(root, 'profile'), {
      modelEndpoint: model.url,
      environment: { MINIMAX_CN_API_KEY: 'synthetic' },
    });
    try {
      await app.initialize();
      const { ref, sourceId } = await seed(app, root);
      const material = await app.call('resources.describe', { locator: ref });
      const project = await app.call('project.create', {
        path: join(root, 'project'),
        trust: 'trusted',
      });
      const session = await app.call('session.create', { projectId: project.id });
      const scope = { projectId: project.id, sessionId: session.id };
      const execution = app.models.execution.bind(app.models);
      let checks = 0;
      app.models.execution = (authorize, signal, config, confirm) =>
        execution(
          async () => {
            await authorize?.();
            if (++checks === 2) {
              if (invalidation === 'send')
                app.library.grant({ read: true, write: true, send: false, autoBackup: false });
              else {
                const expectedRevision =
                  invalidation === 'analysis'
                    ? (
                        await app.library.analysis({
                          libraryId: ref.libraryId,
                          analysisId: ref.analysisId,
                        })
                      ).trashRevision
                    : app.library.get(sourceId).revision;
                expect(
                  await app.library.changeTrash(
                    {
                      libraryId: ref.libraryId,
                      requestId: randomUUID(),
                      target: {
                        kind: invalidation,
                        id: invalidation === 'analysis' ? ref.analysisId : sourceId,
                      },
                      expectedRevision,
                      action: 'trash',
                    },
                    human.principal,
                  ),
                ).toMatchObject({ state: 'committed' });
              }
            }
          },
          signal,
          config,
          confirm,
        );
      await app.call('session.send', {
        ...scope,
        instructionId: randomUUID(),
        text: 'MODEL_CHAT never send revoked analysis',
        materials: [],
        contextItems: [{ kind: 'resource', itemId: randomUUID(), ref, basis: material.basis }],
      });
      await expect
        .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20000 })
        .toBe('failed');
      expect(checks).toBe(2);
      expect(model.requests).toHaveLength(0);
    } finally {
      await app.close();
      await model.close();
    }
  });
}

test('registered analysis materials retain the current library binding and use exact persisted content', async () => {
  // @ts-expect-error Source-only graph registration shared with the real fixture worker.
  const { graphs } = await import('../fixtures/domain-execution-worker/graphs.mjs');
  const root = await mkdtemp(join(tmpdir(), 'scholoom-analysis-resource-graph-'));
  const app = new ModelHost(join(root, 'profile'), {
    environment: {},
    executionGraphs: graphs,
    workerEntry: new URL('../fixtures/domain-execution-worker/worker.mjs', import.meta.url),
  });
  try {
    await app.initialize();
    const { ref, input } = await seed(app, root);
    const resource = await app.call('resources.describe', { locator: ref });
    const project = await app.call('project.create', {
      path: join(root, 'project'),
      trust: 'trusted',
    });
    const session = await app.call('session.create', { projectId: project.id });
    const scope = { projectId: project.id, sessionId: session.id };
    const execution: Extract<GraphExecution, { kind: 'registered' }> = {
      kind: 'registered',
      graphId: 'durable-resource',
      version: '1',
      config: { outputPath: 'result.md', operationId: randomUUID() },
      materials: [{ ref, basis: resource.basis }],
      workDomain: { kind: 'project', ...scope },
    };
    await app.startGraph({
      ...scope,
      instructionId: randomUUID(),
      text: 'Read the stored analysis and wait.',
      execution,
    });
    await expect
      .poll(async () => (await app.snapshot(scope)).run?.state, { timeout: 20000 })
      .toBe('waiting');
    expect((await app.snapshot(scope)).run?.graph).toMatchObject({
      libraryId: ref.libraryId,
      materials: [{ ref, basis: resource.basis }],
    });
    expect(
      (await app.call('files.read', { projectId: project.id, path: 'result.md' })).content,
    ).toContain(input.contents.find((content) => content.role === 'digest')!.text);
  } finally {
    await app.close();
  }
});
