import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ManualApplication } from '../../apps/kernel/dist/manual.js';
import { OperationError } from '../../packages/protocol/dist/core.js';
import type { LibraryInputs } from '../../packages/protocol/dist/library.js';
import {
  authorDateStyle,
  citationBibtex,
  citationRecord,
  citationRis,
  numericStyle,
} from '../bibliography-fixture.js';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-formats-'));
  const app = new ManualApplication(join(root, 'profile'));
  await app.initialize();
  await app.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
  const libraryId = (await app.call('library.status', {})).id;
  return { app, root, libraryId };
}
async function batch(app: ManualApplication, input: LibraryInputs['library.ingest']) {
  const accepted = await app.call('library.ingest', input);
  await expect
    .poll(async () => (await app.call('library.batch', { batchId: accepted.id })).batch.state)
    .toBe('completed');
  return app.call('library.batch', { batchId: accepted.id });
}

for (const [format, json] of [
  ['bibtex', citationBibtex],
  ['ris', citationRis],
] as const) {
  test(`actual ${format} ingestion, shared keys, style rendering and saved-record export`, async () => {
    const { app, root, libraryId } = await fixture();
    try {
      const input = {
        batchId: randomUUID(),
        format,
        json,
        version: 'published',
        origin: 'format-oracle',
      };
      const imported = await batch(app, input);
      expect(imported.batch.failed).toBe(0);
      const sourceId = imported.entries[0]?.sourceId;
      assert(sourceId);
      const source = await app.call('library.get', { sourceId });
      expect(source.metadata).toMatchObject({
        title: citationRecord.title,
        DOI: citationRecord.DOI,
        issued: format === 'ris' ? { 'date-parts': [[2024]] } : citationRecord.issued,
        author: citationRecord.author,
      });
      const record = await app.call('library.record', { libraryId, sourceId });
      expect(record.citationKey).toEqual({ value: citationRecord.id, pinned: false });
      if (format === 'ris') expect(imported.batch.warnings?.join(' ')).toContain('DA');
      expect((await app.call('library.ingest', input)).id).toBe(imported.batch.id);
      await expect(
        app.call('library.ingest', { ...input, json: `${json}\nchanged` }),
      ).rejects.toMatchObject({ code: 'invalidRequest' });
      const selection = [{ sourceId, revision: source.revision }];
      const output = await app.call('library.format', { libraryId, selection, format: 'csljson' });
      expect(JSON.parse(output.text)[0]).toMatchObject({
        id: 'Zhang2024',
        title: citationRecord.title,
      });
      const bib = await app.call('library.format', { libraryId, selection, format: 'bibtex' });
      expect(bib.text).toContain('@article{Zhang2024,');
      expect(bib.warnings.join(' ')).toContain('DOI');
      if (format === 'bibtex') expect(bib.warnings.join(' ')).toContain('issued');
      const cite = await app.call('library.format', {
        libraryId,
        selection,
        format: 'citation',
        style: authorDateStyle,
        language: 'en-US',
      });
      expect(cite.text).toContain('2024');
      expect(cite.text).toContain('张');
      expect(cite.text).not.toContain(citationRecord.title);
      expect(
        (
          await app.call('library.format', {
            libraryId,
            selection,
            format: 'citation',
            style: numericStyle,
            language: 'zh-CN',
          })
        ).text.trim(),
      ).toBe('[1]');
      const references = await app.call('library.format', {
        libraryId,
        selection,
        format: 'bibliography',
        style: authorDateStyle,
        language: 'zh-CN',
      });
      expect(references.text).toContain(citationRecord.title);
      await expect(
        app.call('library.format', {
          libraryId,
          selection,
          format: 'citation',
          style: '<invalid/>',
          language: 'zh-CN',
        }),
      ).rejects.toMatchObject({ code: 'invalidRequest' });
      await expect(
        app.call('library.format', { libraryId, selection, format: 'ris' }),
      ).rejects.toMatchObject({ code: 'unavailable' });
      // Exported bibliography can continue as a real project resource, without replacing existing text.
      const path = join(root, 'project');
      await mkdir(path);
      const project = await app.call('project.open', { path });
      await app.call('project.grant', {
        projectId: project.id,
        trust: 'restricted',
        autoBackup: false,
      });
      await writeFile(join(path, 'refs.bib'), 'User bibliography stays.');
      const transfer = await app.call('files.importBegin', {
        projectId: project.id,
        operationId: randomUUID(),
        destination: '',
        entries: [{ path: 'refs.bib', kind: 'file', size: Buffer.byteLength(bib.text) }],
      });
      if (transfer.state === 'uploading') {
        await app.call('files.importChunk', {
          projectId: project.id,
          operationId: transfer.id,
          path: 'refs.bib',
          offset: 0,
          base64: Buffer.from(bib.text).toString('base64'),
        });
        await app.call('files.importFinish', { projectId: project.id, operationId: transfer.id });
      }
      await expect
        .poll(
          async () =>
            (
              await app.call('files.transferStatus', {
                projectId: project.id,
                operationId: transfer.id,
              })
            ).state,
        )
        .toBe('conflict');
      expect(await readFile(join(path, 'refs.bib'), 'utf8')).toBe('User bibliography stays.');
      await app.call('library.update', {
        sourceId,
        revision: source.revision,
        metadata: { ...source.metadata, title: 'Later saved edit' },
        tags: source.tags,
        collectionIds: source.collectionIds,
        relatedIds: source.relatedIds,
      });
      await expect(
        app.call('library.format', { libraryId, selection, format: 'csljson' }),
      ).rejects.toMatchObject({ code: 'contentChanged' });
    } finally {
      await app.close();
    }
  });
}

test('candidate keys obey Unicode conflicts atomically, preserve pinned keys, and report format loss', async () => {
  const { app, libraryId } = await fixture();
  try {
    const first = await batch(app, {
      batchId: randomUUID(),
      json: JSON.stringify([{ ...citationRecord, id: 'Évidence' }]),
      format: 'csljson',
      version: 'published',
      origin: 'oracle',
    });
    const sourceId = first.entries[0]?.sourceId;
    assert(sourceId);
    const source = await app.call('library.get', { sourceId });
    expect(
      (
        await app.call('library.commitRecords', {
          libraryId,
          requestId: randomUUID(),
          changes: [
            {
              sourceId,
              revision: source.revision,
              key: { intent: 'explicit', value: 'Évidence', pinned: true },
            },
          ],
        })
      ).state,
    ).toBe('committed');
    const collision = await batch(app, {
      batchId: randomUUID(),
      json: JSON.stringify([
        { title: 'Conflicting item', id: 'e\u0301VIDENCE' },
        { title: 'Independent item', id: 'OtherKey' },
      ]),
      format: 'csljson',
      version: 'unspecified',
      origin: 'oracle',
    });
    expect(collision.entries.map((entry) => entry.state)).toEqual(['failed', 'created']);
    expect((await app.call('library.list', { query: 'Conflicting item' })).sources).toEqual([]);
    const reused = await batch(app, {
      batchId: randomUUID(),
      json: JSON.stringify([{ ...citationRecord, id: 'CandidateReplacement' }]),
      format: 'csljson',
      version: 'published',
      origin: 'oracle',
    });
    expect(reused.entries[0]?.sourceId).toBe(sourceId);
    expect(reused.entries[0]?.conflicts).toContain('citationKey');
    expect((await app.call('library.record', { libraryId, sourceId })).citationKey).toEqual({
      value: 'Évidence',
      pinned: true,
    });
    const current = await app.call('library.get', { sourceId });
    await app.call('library.update', {
      sourceId,
      revision: current.revision,
      metadata: { ...current.metadata, extension: { onlyInCsl: true } },
      tags: current.tags,
      collectionIds: current.collectionIds,
      relatedIds: current.relatedIds,
    });
    const selection = [{ sourceId, revision: current.revision + 1 }];
    const csl = await app.call('library.format', { libraryId, selection, format: 'csljson' });
    expect(JSON.parse(csl.text)[0].extension).toEqual({ onlyInCsl: true });
    const bib = await app.call('library.format', { libraryId, selection, format: 'bibtex' });
    expect(bib.warnings.join(' ')).toContain('extension');
    await app.call('library.grant', { read: false, write: false, send: false, autoBackup: false });
    await expect(
      app.call('library.format', { libraryId, selection, format: 'csljson' }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
  } finally {
    await app.close();
  }
});

test('invalid format input and missing or unsafe keys fail without changing library records', async () => {
  const { app, libraryId } = await fixture();
  try {
    await expect(
      app.call('library.ingest', {
        batchId: randomUUID(),
        format: 'bibtex',
        json: '@article{broken',
        version: 'published',
        origin: 'oracle',
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    const imported = await batch(app, {
      batchId: randomUUID(),
      json: JSON.stringify([{ title: 'Manual key required', id: 'MetadataIsNotAuthority' }]),
      version: 'published',
      origin: 'oracle',
    });
    const sourceId = imported.entries[0]?.sourceId;
    assert(sourceId);
    const source = await app.call('library.get', { sourceId });
    expect((await app.call('library.record', { libraryId, sourceId })).citationKey).toBeNull();
    await expect(
      app.call('library.format', {
        libraryId,
        selection: [{ sourceId, revision: source.revision }],
        format: 'bibtex',
      }),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    await app.call('library.commitRecords', {
      libraryId,
      requestId: randomUUID(),
      changes: [
        {
          sourceId,
          revision: source.revision,
          key: { value: 'Key With Space', pinned: true, intent: 'explicit' },
        },
      ],
    });
    await expect(
      app.call('library.format', {
        libraryId,
        selection: [{ sourceId, revision: source.revision + 1 }],
        format: 'bibtex',
      }),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    expect((await app.call('library.record', { libraryId, sourceId })).citationKey).toEqual({
      value: 'Key With Space',
      pinned: true,
    });
  } finally {
    await app.close();
  }
});

test('selection output rechecks concurrent edits and permission changes after the formatter returns', async () => {
  const { app, libraryId } = await fixture();
  try {
    const imported = await batch(app, {
      batchId: randomUUID(),
      json: JSON.stringify([citationRecord]),
      version: 'published',
      origin: 'oracle',
    });
    const sourceId = imported.entries[0]?.sourceId;
    assert(sourceId);
    let source = await app.call('library.get', { sourceId });
    for (const change of ['edit', 'revoke'] as const) {
      let release = () => {};
      const wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      // Only the external formatter is held; the library and its revision authority remain real.
      const convert = async () => {
        await wait;
        return { text: 'stale output must not escape', warnings: [] };
      };
      const output = app.library.format(
        { libraryId, selection: [{ sourceId, revision: source.revision }], format: 'csljson' },
        { 'editor.bibliographyConvert': convert, 'editor.references': convert },
      );
      if (change === 'edit')
        source = await app.call('library.update', {
          sourceId,
          revision: source.revision,
          metadata: { ...source.metadata, title: 'Concurrent edit' },
          tags: source.tags,
          collectionIds: source.collectionIds,
          relatedIds: source.relatedIds,
        });
      else
        await app.call('library.grant', {
          read: false,
          write: false,
          send: false,
          autoBackup: false,
        });
      const rejected = expect(output).rejects.toMatchObject({
        code: change === 'edit' ? 'contentChanged' : 'permissionDenied',
      });
      release();
      await rejected;
    }
  } finally {
    await app.close();
  }
});

test('accepted metadata batches retain their active authorization and explicit resume handles only pending rows', async () => {
  const { app } = await fixture();
  try {
    let valid = true;
    const authorize = () => {
      if (!valid) throw new OperationError('instanceMismatch', 'Execution ended');
    };
    const convert = async () => ({ text: '[]', warnings: [] });
    const accepted = await app.library.ingestFormatted(
      {
        batchId: randomUUID(),
        json: JSON.stringify([{ title: 'First boundary' }, { title: 'Second boundary' }]),
        format: 'csljson',
        version: 'published',
        origin: 'oracle',
      },
      { 'editor.bibliographyConvert': convert, 'editor.references': convert },
      authorize,
    );
    valid = false;
    await expect
      .poll(async () => app.library.batch({ batchId: accepted.id }).batch.state)
      .toBe('interrupted');
    const interrupted = app.library.batch({ batchId: accepted.id });
    expect(interrupted.entries.some((entry) => entry.state === 'pending')).toBe(true);
    const completedIds = interrupted.entries.flatMap((entry) =>
      entry.sourceId ? [entry.sourceId] : [],
    );
    valid = true;
    app.library.resume(accepted.id, authorize);
    await expect
      .poll(async () => app.library.batch({ batchId: accepted.id }).batch.state)
      .toBe('completed');
    const completed = app.library.batch({ batchId: accepted.id });
    expect(completed.entries.flatMap((entry) => (entry.sourceId ? [entry.sourceId] : []))).toEqual(
      expect.arrayContaining(completedIds),
    );
    expect(completed.entries.every((entry) => entry.state === 'created')).toBe(true);
  } finally {
    await app.close();
  }
});

test('concurrent duplicate format imports cannot replace the first accepted caller authorization', async () => {
  const { app } = await fixture();
  try {
    const releases: Array<() => void> = [];
    const convert = async () => {
      await new Promise<void>((resolve) => releases.push(resolve));
      return {
        text: JSON.stringify([{ title: 'Accepted first' }, { title: 'Still pending' }]),
        warnings: [],
      };
    };
    const port = { 'editor.bibliographyConvert': convert, 'editor.references': convert };
    const input = {
      batchId: randomUUID(),
      json: citationBibtex,
      format: 'bibtex' as const,
      version: 'published',
      origin: 'oracle',
    };
    let valid = true;
    const first = app.library.ingestFormatted(input, port, () => {
      if (!valid) throw new OperationError('instanceMismatch', 'First execution ended');
    });
    const duplicate = app.library.ingestFormatted(input, port, () => {});
    releases[0]?.();
    const accepted = await first;
    valid = false;
    releases[1]?.();
    expect((await duplicate).id).toBe(accepted.id);
    await expect
      .poll(async () => app.library.batch({ batchId: accepted.id }).batch.state)
      .toBe('interrupted');
    expect(
      app.library
        .batch({ batchId: accepted.id })
        .entries.some((entry) => entry.state === 'pending'),
    ).toBe(true);
  } finally {
    await app.close();
  }
});

test('RIS project bibliography continues through actual managed manuscript rendering without rewriting sources', async () => {
  test.setTimeout(120000);
  const { app, root } = await fixture();
  try {
    const path = join(root, 'project');
    await mkdir(path);
    const manuscript =
      '---\ntitle: RIS manuscript\nbibliography: refs.ris\ncsl: author-date.csl\nnocite: "@*"\n---\n\n# Findings\n\nA saved manuscript.\n';
    await Promise.all([
      writeFile(join(path, 'main.qmd'), manuscript),
      writeFile(join(path, 'refs.ris'), citationRis),
      writeFile(join(path, 'author-date.csl'), authorDateStyle),
    ]);
    const project = await app.call('project.open', { path });
    await app.call('project.grant', {
      projectId: project.id,
      trust: 'restricted',
      autoBackup: false,
    });
    const accepted = await app.call('editor.render', {
      projectId: project.id,
      path: 'main.qmd',
      operationId: randomUUID(),
      format: 'html',
    });
    let job = accepted;
    await expect
      .poll(
        async () => {
          job = await app.call('editor.job', { projectId: project.id, jobId: accepted.id });
          return ['queued', 'running', 'cancelling'].includes(job.state);
        },
        { timeout: 90000 },
      )
      .toBe(false);
    expect(job.state, job.log).toBe('completed');
    assert(job.output);
    const chunks: Buffer[] = [];
    let offset = 0;
    for (;;) {
      const chunk = await app.call('editor.output', {
        projectId: project.id,
        outputId: job.output.id,
        offset,
      });
      chunks.push(Buffer.from(chunk.base64, 'base64'));
      if (chunk.nextOffset === undefined) break;
      offset = chunk.nextOffset;
    }
    expect(Buffer.concat(chunks).toString('utf8')).toContain(citationRecord.title);
    expect(await readFile(join(path, 'refs.ris'), 'utf8')).toBe(citationRis);
    expect(await readFile(join(path, 'main.qmd'), 'utf8')).toBe(manuscript);
  } finally {
    await app.close();
  }
});

test('RIS-generated IDs do not create formal key conflicts for independent imports', async () => {
  const { app, libraryId } = await fixture();
  try {
    for (const title of ['RIS without ID one', 'RIS without ID two']) {
      const input = `TY  - JOUR\nTI  - ${title}\nPY  - 2024\nER  -\n`;
      const imported = await batch(app, {
        batchId: randomUUID(),
        json: input,
        format: 'ris',
        version: 'unspecified',
        origin: 'oracle',
      });
      expect(imported.batch.failed).toBe(0);
      const sourceId = imported.entries[0]?.sourceId;
      assert(sourceId);
      expect((await app.call('library.record', { libraryId, sourceId })).citationKey).toBeNull();
    }
  } finally {
    await app.close();
  }
});
