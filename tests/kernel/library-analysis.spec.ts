import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect } from '@playwright/test';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';
import { OperationError } from '../../packages/protocol/dist/core.js';
import {
  type AcceptAnalysis,
  analysisLimits,
  type TrashTarget,
} from '../../packages/protocol/dist/library.js';
import { analysisInput, analysisSourceText } from '../library-analysis-fixture.js';

// Real library, attachments, SQLite and files; provenance is a synthetic host input, not graph evidence.
const actor = { kind: 'agent', id: 'synthetic-analysis-host' } as const;
const grants = { read: true, write: true, send: true, autoBackup: false };

async function accept(
  catalog: LiteratureCatalog,
  input: AcceptAnalysis,
  authorize: () => void = () => {},
) {
  return catalog.acceptAnalysis(input, actor, authorize);
}

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-analysis-'));
  const catalog = new LiteratureCatalog(join(root, 'profile'), () => {});
  await catalog.initialize();
  catalog.grant(grants);
  const path = join(root, 'original.txt');
  await writeFile(path, analysisSourceText, 'utf8');
  const batch = catalog.importFiles({
    batchId: randomUUID(),
    paths: [path],
    storage: 'linked',
    purpose: 'body',
    version: 'published',
    origin: 'synthetic-analysis-module-test',
  });
  await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
  const sourceId = catalog.batch({ batchId: batch.id }).entries[0]?.sourceId;
  if (!sourceId) throw new Error('Missing imported analysis source');
  const attachment = (await catalog.attachments({ sourceId })).attachments[0];
  if (!attachment) throw new Error('Missing imported analysis attachment');
  expect((await catalog.readAttachment({ attachmentId: attachment.id })).base64).toBe(
    Buffer.from(analysisSourceText).toString('base64'),
  );
  const libraryId = catalog.status().id;
  return {
    root,
    path,
    catalog,
    libraryId,
    sourceId,
    attachment,
    input: (overrides: Partial<AcceptAnalysis> = {}) =>
      analysisInput(libraryId, sourceId, attachment, overrides),
    accept: (input: AcceptAnalysis, authorize?: () => void) => accept(catalog, input, authorize),
    change: async (
      target: TrashTarget,
      expectedRevision: number,
      action: 'trash' | 'restore' | 'purge',
    ) => {
      const receipt = await catalog.changeTrash(
        { libraryId, target, requestId: randomUUID(), expectedRevision, action },
        actor,
      );
      if (receipt.state !== 'committed')
        throw new Error('Library trash operation did not commit', { cause: receipt });
      return receipt.record;
    },
  };
}

type LibraryFixture = Awaited<ReturnType<typeof setup>>;
const test = base.extend<{ library: LibraryFixture }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructured fixture dependencies.
  library: async ({}, use) => {
    const fixture = await setup();
    try {
      await use(fixture);
    } finally {
      await fixture.catalog.close();
    }
  },
});

test('moving an attachment preserves historical analysis provenance without weakening new admission', async ({
  library,
}) => {
  const input = library.input();
  expect((await library.accept(input)).state).toBe('committed');
  const batch = library.catalog.ingest({
    batchId: randomUUID(),
    json: JSON.stringify([{ title: 'New parent' }]),
    version: 'published',
    origin: 'move-analysis',
  });
  await expect
    .poll(() => library.catalog.batch({ batchId: batch.id }).batch.state)
    .toBe('completed');
  const sourceId = library.catalog.batch({ batchId: batch.id }).entries[0]?.sourceId;
  if (!sourceId) throw new Error('Missing target source');
  expect(
    library.catalog.editAttachment({
      libraryId: library.libraryId,
      requestId: randomUUID(),
      attachmentId: library.attachment.id,
      expectedRevision: 1,
      changes: { sourceId },
    }).state,
  ).toBe('committed');
  const result = await library.catalog.analysis({
    libraryId: library.libraryId,
    analysisId: input.analysisId,
  });
  expect(result.analysis.provenance).toEqual(input.provenance);
  expect(result.analysis.sourceId).toBe(library.sourceId);
  expect(result.sourceStatus.state).toBe('available');
  expect((await library.accept(library.input())).state).toBe('rejected');
});

async function expectVersion(
  catalog: LiteratureCatalog,
  input: AcceptAnalysis,
  revision: number,
  libraryId = input.libraryId,
) {
  const scope = { libraryId, analysisId: input.analysisId, revision };
  const result = await catalog.analysis(scope);
  expect(result.analysis).toMatchObject({
    id: input.analysisId,
    sourceId: input.sourceId,
    revision,
    purpose: input.purpose,
    method: input.method,
    mode: input.mode,
    provenance: input.provenance,
    createdBy: actor,
    updatedBy: actor,
  });
  expect(result.analysis.contents.map(({ role }) => role).sort()).toEqual(
    input.contents.map(({ role }) => role).sort(),
  );
  for (const content of input.contents) {
    let text = '';
    let offset = 0;
    for (;;) {
      const page = await catalog.readAnalysis({ ...scope, role: content.role, offset });
      expect(page.offset).toBe(offset);
      expect(page.length).toBe(page.text.length);
      expect(page.size).toBe(content.text.length);
      expect(Buffer.byteLength(page.text)).toBeLessThanOrEqual(analysisLimits.readBytes);
      text += page.text;
      if (page.nextOffset === undefined) break;
      expect(page.nextOffset).toBeGreaterThan(offset);
      expect(page.nextOffset).toBeLessThanOrEqual(content.text.length);
      offset = page.nextOffset;
    }
    expect(text).toBe(content.text);
  }
  return result;
}

async function rejectAtCandidate(library: LibraryFixture, input: AcceptAnalysis) {
  const authorize = () => {
    const receipt = library.catalog.analysisReceipt({
      libraryId: library.libraryId,
      requestId: input.requestId,
    });
    // Revoke at the public prepared-candidate milestone, without counting authorization calls.
    if (receipt.state === 'prepared' && receipt.contents?.length)
      library.catalog.grant({ ...grants, send: false });
    if (!library.catalog.status().send)
      throw new OperationError('permissionDenied', 'Synthetic host authority revoked');
  };
  await expect(library.accept(input, authorize)).rejects.toMatchObject({
    code: 'permissionDenied',
  });
  const receipt = library.catalog.analysisReceipt({
    libraryId: library.libraryId,
    requestId: input.requestId,
  });
  expect(receipt).toMatchObject({
    state: 'rejected',
    candidateId: expect.any(String),
    error: { code: 'permissionDenied' },
  });
  if (receipt.state === 'notFound' || !receipt.contents?.length)
    throw new Error('Rejected candidate is not inspectable');
  library.catalog.grant(grants);
  return receipt;
}

async function expectCleared(catalog: LiteratureCatalog, analysisId: string) {
  const files = await readdir(join(catalog.directory, 'analyses', analysisId)).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    },
  );
  expect(files).toHaveLength(0);
}

function expectDeletionReceipt(catalog: LiteratureCatalog, input: AcceptAnalysis) {
  const receipt = catalog.analysisReceipt({
    libraryId: input.libraryId,
    requestId: input.requestId,
  });
  expect(receipt).toMatchObject({
    libraryId: input.libraryId,
    requestId: input.requestId,
    analysisId: input.analysisId,
    state: 'rejected',
    error: { code: 'objectDeleted' },
  });
  expect(receipt).not.toHaveProperty('contents');
  expect(receipt).not.toHaveProperty('candidateId');
}

test('incomplete roles, repeated roles, malformed JSON and oversized bytes publish nothing', async ({
  library,
}) => {
  const valid = library.input();
  const cases = [
    {
      name: 'missing role',
      contents: valid.contents.filter(({ role }) => role !== 'process'),
      code: 'invalidRequest',
    },
    {
      name: 'repeated role',
      contents: valid.contents.map((content) =>
        content.role === 'process' ? { ...content, role: 'digest' as const } : content,
      ),
      code: 'invalidRequest',
    },
    {
      name: 'malformed JSON',
      contents: valid.contents.map((content) =>
        content.role === 'score' ? { ...content, text: '{broken' } : content,
      ),
      code: 'invalidRequest',
    },
    {
      name: 'UTF-8 byte limit',
      contents: valid.contents.map((content) =>
        content.role === 'digest'
          ? { ...content, text: '证'.repeat(analysisLimits.contentBytes / 3 + 1) }
          : content,
      ),
      code: 'tooLarge',
    },
  ];
  for (const { name, contents, code } of cases) {
    await test.step(name, async () => {
      const input = library.input({ contents });
      await expect(library.accept(input)).rejects.toMatchObject({ code });
      expect(
        library.catalog.analysisReceipt({
          libraryId: library.libraryId,
          requestId: input.requestId,
        }),
      ).toMatchObject({ state: 'notFound' });
    });
  }
  expect(library.catalog.analyses({ libraryId: library.libraryId }).analyses).toHaveLength(0);
});

test('full and score-only revisions retain exact strings while stable requests and purpose pages stay independent', async ({
  library,
}) => {
  const { catalog, libraryId, sourceId } = library;
  const sourceRevision = catalog.get(sourceId).revision;
  const full = library.input();
  const first = await library.accept(full);
  expect(first).toMatchObject({ state: 'committed', revision: 1 });
  expect(catalog.get(sourceId).analysisState).toBe('generated');
  const byAnalysis = (state: 'generated' | 'scoreOnly' | 'notGenerated') =>
    catalog
      .search({
        libraryId,
        definition: {
          version: 1,
          where: { field: 'analysisState', operator: 'equals', value: state },
        },
      })
      .sources.map((source) => source.id);
  expect(byAnalysis('generated')).toEqual([sourceId]);
  expect(byAnalysis('notGenerated')).toEqual([]);
  const score = library.input({
    analysisId: full.analysisId,
    expectedRevision: 1,
    mode: 'score_only',
  });
  score.contents = score.contents.map((content) => ({
    ...content,
    text: content.role === 'score' ? ' { "score": 8, "reason": "新修订" }\n' : '证'.repeat(70000),
  }));
  expect(await library.accept(score)).toMatchObject({ state: 'committed', revision: 2 });
  expect(catalog.get(sourceId).analysisState).toBe('scoreOnly');
  expect(byAnalysis('scoreOnly')).toEqual([sourceId]);
  expect(byAnalysis('generated')).toEqual([]);
  await expectVersion(catalog, full, 1);
  await expectVersion(catalog, score, 2);
  await expect(
    catalog.readAnalysis({ libraryId, analysisId: full.analysisId, revision: 2, role: 'digest' }),
  ).rejects.toMatchObject({ code: 'notFound' });
  const page = await catalog.readAnalysis({
    libraryId,
    analysisId: full.analysisId,
    revision: 2,
    role: 'process',
  });
  expect(page.nextOffset).toBeDefined();
  const maximum = await catalog.readAnalysis({
    libraryId,
    analysisId: full.analysisId,
    revision: 2,
    role: 'process',
    limit: analysisLimits.readBytes,
  });
  expect(maximum.text).toBe('证'.repeat(70000));
  await expect(
    catalog.readAnalysis({
      libraryId,
      analysisId: full.analysisId,
      revision: 2,
      role: 'process',
      limit: analysisLimits.readBytes + 1,
    }),
  ).rejects.toMatchObject({ code: 'invalidRequest' });
  expect(await library.accept(full)).toEqual(first);
  expect(
    (await catalog.analysis({ libraryId, analysisId: full.analysisId })).analysis.revision,
  ).toBe(2);
  await expect(library.accept({ ...full, contents: score.contents })).rejects.toMatchObject({
    code: 'invalidRequest',
  });
  const questions = ['是否支持问题甲？', '是否支持问题乙？'].map((question) =>
    library.input({ purpose: { kind: 'question', question } }),
  );
  for (const input of questions)
    expect(await library.accept(input)).toMatchObject({ state: 'committed', revision: 1 });
  const ids: string[] = [];
  let offset = 0;
  for (;;) {
    const result = catalog.analyses({ libraryId, sourceId, offset, limit: 1 });
    expect(result.analyses).toHaveLength(1);
    for (const summary of result.analyses) {
      expect(summary).not.toHaveProperty('contents');
      ids.push(summary.id);
    }
    expect(ids.length).toBeLessThanOrEqual(1 + questions.length);
    if (result.nextOffset === undefined) break;
    expect(result.nextOffset).toBeGreaterThan(offset);
    offset = result.nextOffset;
  }
  expect(ids.sort()).toEqual(
    [full.analysisId, ...questions.map((input) => input.analysisId)].sort(),
  );
  expect(() => catalog.analyses({ libraryId, sourceId, limit: 101 })).toThrow(
    expect.objectContaining({ code: 'invalidRequest' }),
  );
  expect(catalog.get(sourceId)).toMatchObject({
    revision: sourceRevision,
    analysisState: 'generated',
  });
});

test('two requests using the same expected revision commit one complete winner', async ({
  library,
}) => {
  const initial = library.input();
  expect(await library.accept(initial)).toMatchObject({ state: 'committed', revision: 1 });
  const inputs = ['first', 'second'].map((label) =>
    library.input({
      analysisId: initial.analysisId,
      expectedRevision: 1,
      mode: 'score_only',
      contents: [
        { role: 'score', text: JSON.stringify({ label }) },
        { role: 'process', text: `Candidate ${label}\n` },
      ],
    }),
  );
  const results = await Promise.all(inputs.map((input) => library.accept(input)));
  expect(results.filter((result) => result.state === 'committed')).toHaveLength(1);
  expect(results.filter((result) => result.state === 'rejected')).toHaveLength(1);
  for (let index = 0; index < inputs.length; index++) {
    const input = inputs[index],
      result = results[index];
    if (!input || !result) throw new Error('Missing CAS test outcome');
    expect(
      library.catalog.analysisReceipt({ libraryId: library.libraryId, requestId: input.requestId }),
    ).toEqual(result);
    if (result.state === 'committed') {
      expect(result.revision).toBe(2);
      await expectVersion(library.catalog, input, 2);
    } else expect(result).toMatchObject({ error: { code: 'contentChanged' } });
  }
  await expectVersion(library.catalog, initial, 1);
});

test('revoking prepared-candidate authority retains the old version and independent purge clears both', async ({
  library,
}) => {
  const initial = library.input();
  expect(await library.accept(initial)).toMatchObject({ state: 'committed', revision: 1 });
  const update = library.input({
    analysisId: initial.analysisId,
    expectedRevision: 1,
    mode: 'score_only',
  });
  const rejected = await rejectAtCandidate(library, update);
  await expectVersion(library.catalog, initial, 1);
  expect(
    (
      await library.catalog.analysis({
        libraryId: library.libraryId,
        analysisId: initial.analysisId,
      })
    ).analysis.revision,
  ).toBe(1);
  const candidate = rejected.contents?.[0];
  const content = update.contents.find((content) => content.role === candidate?.role);
  if (!candidate || !content) throw new Error('Missing candidate content');
  expect(
    await readFile(
      join(library.catalog.directory, 'analyses', initial.analysisId, candidate.basis),
      'utf8',
    ),
  ).toBe(content.text);
  const target = { kind: 'analysis', id: initial.analysisId } as const;
  const trashed = await library.change(target, 1, 'trash');
  await library.change(target, trashed.revision, 'purge');
  await expectCleared(library.catalog, initial.analysisId);
  expectDeletionReceipt(library.catalog, initial);
  expectDeletionReceipt(library.catalog, update);
  expect(await library.accept(initial)).toMatchObject({
    state: 'rejected',
    error: { code: 'objectDeleted' },
  });
  await expect(
    library.catalog.analysis({
      libraryId: library.libraryId,
      analysisId: initial.analysisId,
      revision: 1,
    }),
  ).rejects.toMatchObject({ code: 'objectDeleted' });
  expect(await readFile(library.path, 'utf8')).toBe(analysisSourceText);
  expect(library.catalog.trashHistory({ libraryId: library.libraryId, target }).records).toEqual(
    expect.arrayContaining([expect.objectContaining({ state: 'purged', actor })]),
  );
});

test('analysis body availability and missing or deleted original attachments remain separate', async ({
  library,
}) => {
  const input = library.input();
  expect(await library.accept(input)).toMatchObject({ state: 'committed', revision: 1 });
  const byAttachment = (state: 'recorded' | 'unavailable') =>
    library.catalog
      .search({
        libraryId: library.libraryId,
        definition: {
          version: 1,
          where: { field: 'attachmentState', operator: 'equals', value: state },
        },
      })
      .sources.map((source) => source.id);
  expect(byAttachment('recorded')).toEqual([library.sourceId]);
  const scope = { libraryId: library.libraryId, analysisId: input.analysisId, revision: 1 };
  const described = await library.catalog.analysis(scope);
  const digest = described.analysis.contents.find((content) => content.role === 'digest');
  if (!digest) throw new Error('Missing full analysis digest');
  const path = join(library.catalog.directory, 'analyses', input.analysisId, digest.basis);
  const held = join(library.root, 'held-digest.md');
  await rename(path, held);
  expect((await library.catalog.analysis(scope)).sourceStatus.state).toBe('available');
  expect(
    library.catalog
      .analyses({ libraryId: library.libraryId })
      .analyses.map((analysis) => analysis.id),
  ).toEqual([input.analysisId]);
  await expect(library.catalog.readAnalysis({ ...scope, role: 'digest' })).rejects.toMatchObject({
    code: 'unavailable',
  });
  await rename(held, path);
  await rename(library.path, `${library.path}.held`);
  expect((await library.catalog.analysis(scope)).sourceStatus.state).toBe('missing');
  expect(byAttachment('recorded')).toEqual([library.sourceId]);
  await expectVersion(library.catalog, input, 1);
  await rename(`${library.path}.held`, library.path);
  const target = { kind: 'attachment', id: library.attachment.id } as const;
  const trashed = await library.change(target, 0, 'trash');
  await library.change(target, trashed.revision, 'purge');
  expect((await library.catalog.analysis(scope)).sourceStatus.state).toBe('deleted');
  await expectVersion(library.catalog, input, 1);
  expect(library.catalog.get(library.sourceId).analysisState).toBe('generated');
  expect(byAttachment('unavailable')).toEqual([library.sourceId]);
  expect(await readFile(library.path, 'utf8')).toBe(analysisSourceText);
});

test('restored backups use a new identity, retain history and never claim source-library requests', async ({
  library,
}) => {
  const first = library.input();
  expect(await library.accept(first)).toMatchObject({ state: 'committed', revision: 1 });
  const second = library.input({
    analysisId: first.analysisId,
    expectedRevision: 1,
    mode: 'score_only',
  });
  expect(await library.accept(second)).toMatchObject({ state: 'committed', revision: 2 });
  const backup = await library.catalog.backup();
  expect(backup.exclusions?.filter((exclusion) => 'analysisId' in exclusion) ?? []).toEqual([]);
  const later = library.input({ analysisId: first.analysisId, expectedRevision: 2 });
  expect(await library.accept(later)).toMatchObject({ state: 'committed', revision: 3 });
  const restored = await library.catalog.restore(backup.id, join(library.root, 'restored'));
  const copy = new LiteratureCatalog(restored.directory, () => {});
  try {
    await copy.initialize();
    const libraryId = copy.status().id;
    expect(libraryId).not.toBe(library.libraryId);
    expect(copy.status()).toMatchObject({ read: true, write: false, send: false });
    expect((await expectVersion(copy, first, 1, libraryId)).sourceStatus.state).toBe(
      'differentLibrary',
    );
    await expectVersion(copy, second, 2, libraryId);
    expect(
      (await copy.analysis({ libraryId, analysisId: first.analysisId })).analysis.revision,
    ).toBe(2);
    for (const input of [first, second])
      expect(copy.analysisReceipt({ libraryId, requestId: input.requestId })).toMatchObject({
        state: 'notFound',
      });
    copy.grant(grants);
    await expect(
      accept(copy, {
        ...first,
        libraryId,
        provenance: { ...first.provenance, libraryId },
      }),
    ).rejects.toMatchObject({ code: 'instanceMismatch' });
    expect(copy.analysisReceipt({ libraryId, requestId: first.requestId })).toMatchObject({
      state: 'notFound',
    });
    expect(
      (await copy.analysis({ libraryId, analysisId: first.analysisId })).analysis.revision,
    ).toBe(2);
  } finally {
    await copy.close();
  }
  await expectVersion(library.catalog, later, 3);
  expect(
    (await library.catalog.analysis({ libraryId: library.libraryId, analysisId: first.analysisId }))
      .analysis.revision,
  ).toBe(3);
});

test('purging source A after a rejected cross-source request preserves source B and its analysis', async ({
  library,
}) => {
  const { catalog, libraryId } = library;
  const ownedByB = library.input();
  const committed = await library.accept(ownedByB);
  expect(committed).toMatchObject({ state: 'committed', revision: 1 });
  const sourceB = catalog.get(library.sourceId);
  const batch = catalog.ingest({
    batchId: randomUUID(),
    json: JSON.stringify([{ title: `Distinct source A ${randomUUID()}` }]),
    version: 'published',
    origin: 'synthetic-analysis-ownership-test',
  });
  await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
  const sourceA = catalog.batch({ batchId: batch.id }).entries[0]?.sourceId;
  if (!sourceA) throw new Error('Missing distinct source A');
  expect(sourceA).not.toBe(sourceB.id);
  const imported = catalog.importFiles({
    batchId: randomUUID(),
    paths: [library.path],
    sourceId: sourceA,
    storage: 'linked',
    purpose: 'body',
    version: 'published',
    origin: 'synthetic-analysis-ownership-test',
  });
  await expect.poll(() => catalog.batch({ batchId: imported.id }).batch.state).toBe('completed');
  const attachmentA = (await catalog.attachments({ sourceId: sourceA })).attachments[0];
  if (!attachmentA) throw new Error('Missing source A attachment');
  const crossSource = analysisInput(libraryId, sourceA, attachmentA, {
    analysisId: ownedByB.analysisId,
    expectedRevision: 1,
  });
  const rejected = await library.accept(crossSource);
  expect(rejected).toMatchObject({ state: 'rejected', error: { code: 'invalidRequest' } });
  expect(catalog.analysisReceipt({ libraryId, requestId: crossSource.requestId })).toEqual(
    rejected,
  );
  const target = { kind: 'source', id: sourceA } as const;
  const trashed = await library.change(target, catalog.get(sourceA).revision, 'trash');
  await library.change(target, trashed.revision, 'purge');
  expect(() => catalog.get(sourceA)).toThrow(expect.objectContaining({ code: 'objectDeleted' }));
  expect(catalog.get(sourceB.id)).toEqual(sourceB);
  expect(
    catalog.analyses({ libraryId, sourceId: sourceB.id }).analyses.map(({ id }) => id),
  ).toEqual([ownedByB.analysisId]);
  expect((await expectVersion(catalog, ownedByB, 1)).sourceStatus.state).toBe('available');
  expect(
    (await catalog.analysis({ libraryId, analysisId: ownedByB.analysisId })).analysis.revision,
  ).toBe(1);
  expect(catalog.analysisReceipt({ libraryId, requestId: ownedByB.requestId })).toEqual(committed);
  expect(
    catalog.trashHistory({ libraryId, target: { kind: 'analysis', id: ownedByB.analysisId } })
      .records,
  ).toHaveLength(0);
});

test('parent restore respects independent trash and parent purge clears history and uncommitted candidates', async ({
  library,
}) => {
  const active = library.input();
  const separate = library.input({
    mode: 'score_only',
    purpose: { kind: 'question', question: '独立用途' },
  });
  for (const input of [active, separate])
    expect(await library.accept(input)).toMatchObject({ state: 'committed', revision: 1 });
  const orphan = library.input({
    mode: 'score_only',
    purpose: { kind: 'question', question: '未发布候选' },
  });
  await rejectAtCandidate(library, orphan);
  const target = { kind: 'source', id: library.sourceId } as const;
  const separateTarget = { kind: 'analysis', id: separate.analysisId } as const;
  const separateTrash = await library.change(separateTarget, 1, 'trash');
  const parentTrash = await library.change(
    target,
    library.catalog.get(library.sourceId).revision,
    'trash',
  );
  expect(library.catalog.analyses({ libraryId: library.libraryId }).analyses).toHaveLength(0);
  for (const input of [active, separate])
    await expect(
      library.catalog.analysis({ libraryId: library.libraryId, analysisId: input.analysisId }),
    ).rejects.toMatchObject({ code: 'objectDeleted' });
  const parentRestore = await library.change(target, parentTrash.revision, 'restore');
  await expectVersion(library.catalog, active, 1);
  await expect(
    library.catalog.analysis({ libraryId: library.libraryId, analysisId: separate.analysisId }),
  ).rejects.toMatchObject({ code: 'objectDeleted' });
  expect(
    library.catalog
      .analyses({ libraryId: library.libraryId })
      .analyses.map((analysis) => analysis.id),
  ).toEqual([active.analysisId]);
  await library.change(separateTarget, separateTrash.revision, 'restore');
  await expectVersion(library.catalog, separate, 1);
  const restored = await library.catalog.analysis({
    libraryId: library.libraryId,
    analysisId: separate.analysisId,
  });
  expect(restored.analysis.revision).toBe(1);
  expect(restored.trashRevision).toBeGreaterThan(restored.analysis.revision);
  const update = {
    ...separate,
    requestId: randomUUID(),
    expectedRevision: 1,
    contents: separate.contents.map((content) =>
      content.role === 'score' ? { ...content, text: '{ "score": 9 }\n' } : content,
    ),
  };
  expect(await library.accept(update)).toMatchObject({ state: 'committed', revision: 2 });
  expect(
    await library.catalog.changeTrash(
      {
        libraryId: library.libraryId,
        requestId: randomUUID(),
        target: separateTarget,
        expectedRevision: restored.trashRevision,
        action: 'trash',
      },
      actor,
    ),
  ).toMatchObject({ state: 'rejected', error: { code: 'contentChanged' } });
  const updated = await library.catalog.analysis({
    libraryId: library.libraryId,
    analysisId: separate.analysisId,
  });
  expect(updated.analysis.revision).toBe(2);
  expect(updated.trashRevision).toBeGreaterThan(restored.trashRevision);
  const separateTrashedAgain = await library.change(separateTarget, updated.trashRevision, 'trash');
  await library.change(separateTarget, separateTrashedAgain.revision, 'restore');
  expect(
    (
      await library.catalog.analysis({
        libraryId: library.libraryId,
        analysisId: separate.analysisId,
      })
    ).analysis.revision,
  ).toBe(2);
  await expectVersion(library.catalog, update, 2);
  await expectVersion(library.catalog, separate, 1);
  const trashAgain = await library.change(target, parentRestore.revision, 'trash');
  await library.change(target, trashAgain.revision, 'purge');
  expectDeletionReceipt(library.catalog, update);
  for (const input of [active, separate, orphan]) {
    await expectCleared(library.catalog, input.analysisId);
    expectDeletionReceipt(library.catalog, input);
    expect(
      library.catalog.trashHistory({
        libraryId: library.libraryId,
        target: { kind: 'analysis', id: input.analysisId },
      }).records,
    ).toEqual(expect.arrayContaining([expect.objectContaining({ state: 'purged', actor })]));
  }
  expect(library.catalog.analyses({ libraryId: library.libraryId }).analyses).toHaveLength(0);
  expect(await readFile(library.path, 'utf8')).toBe(analysisSourceText);
});
