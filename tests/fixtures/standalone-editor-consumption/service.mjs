import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createEditorReportService,
  createEditorService,
  encodeReportHeader,
} from '@scholoom/editor/node';
import { diskProject } from './disk-project.mjs';

const root = resolve(process.argv[2]);
await mkdir(root);
const project = await diskProject(root);
const { projectId, documents } = project;
const directory = join(root, '.editor');
const open = () => createEditorService({ directory, documents, principalId: 'writer' });
const source = 'DraftFixture main (do not export)\n';
const saved = [
  '---',
  'title: Writing sample',
  'bibliography: refs.bib',
  '---',
  '',
  '# Results',
  '',
  'SavedFixture combines $E=mc^2$ with [@paper].',
  '',
].join('\n');
await writeFile(
  join(root, 'refs.bib'),
  '@article{paper,title={{Source Evidence}},author={Lopez, Ana},year={2026}}',
);
await writeFile(join(root, 'main.qmd'), saved);
await writeFile(join(root, 'native.typ'), '= Native Typst\nSavedFixture\n');
await writeFile(
  join(root, 'native.tex'),
  '\\documentclass{article}\n\\begin{document}\n\\input{chapter}\n\\end{document}',
);
await writeFile(join(root, 'chapter.tex'), 'SavedFixture multi-file text');

let service = open();
const wait = async (job) => {
  const deadline = Date.now() + 120_000;
  while (['queued', 'running', 'cancelling'].includes(job.state)) {
    assert(Date.now() < deadline, 'Timed out waiting for the editor job.');
    await delay(100);
    job = await service.call('editor.job', { projectId, jobId: job.id });
  }
  return job;
};
const render = (path, format, pdfEngine) =>
  service.call('editor.render', {
    projectId,
    path,
    format,
    ...(pdfEngine ? { pdfEngine } : {}),
    operationId: randomUUID(),
  });
try {
  const tools = await service.call('editor.tools', {});
  const ast = await service.call('editor.convert', {
    projectId,
    path: 'main.qmd',
    kind: 'markdownToAst',
    content: source,
    format: 'markdown',
  });
  assert.match(ast.text, /DraftFixture/u);
  const references = await service.call('editor.convert', {
    projectId,
    path: 'main.qmd',
    kind: 'bibliography',
  });
  assert.match(references.text, /Source Evidence/u);
  const citationKey = 'standalone-citation-key-that-exceeds-twenty';
  const ris = await service.call('editor.bibliographyConvert', {
    from: 'csljson',
    to: 'ris',
    content: JSON.stringify([
      { id: citationKey, type: 'article-journal', title: 'Independent source' },
    ]),
  });
  assert(ris.text.includes(citationKey));

  const items = process.env.SCHOOLOOM_EDITOR_FULL
    ? [
        ['main.qmd', 'html'],
        ['main.qmd', 'docx'],
        ['main.qmd', 'pdf', 'latex'],
        ['main.qmd', 'pdf', 'typst'],
        ['native.tex', 'pdf'],
        ['native.typ', 'pdf'],
      ]
    : [['native.typ', 'pdf']];
  const evidence = [];
  for (const [path, format, engine] of items) {
    const job = await wait(await render(path, format, engine));
    assert.equal(job.state, 'completed', job.log);
    assert(job.output);
    const extension = format;
    const outputPath = `${path}-${engine ?? 'default'}.${extension}`;
    const request = { projectId, outputId: job.output.id, path: outputPath };
    const result = await service.call('editor.export', { ...request, operationId: randomUUID() });
    assert.equal(
      project.transferStatus({ projectId, operationId: result.transferId }).state,
      'complete',
    );
    const readback = join(root, outputPath);
    const content =
      format === 'pdf'
        ? execFileSync('pdftotext', [readback, '-'], { encoding: 'utf8' })
        : format === 'docx'
          ? execFileSync('quarto', ['pandoc', readback, '--to', 'plain'], { encoding: 'utf8' })
          : await readFile(readback, 'utf8');
    assert.match(content, /SavedFixture/u);
    assert(!content.includes('DraftFixture'));
    const conflict = await service.call('editor.export', { ...request, operationId: randomUUID() });
    assert.equal(
      project.transferStatus({ projectId, operationId: conflict.transferId }).state,
      'conflict',
    );
    evidence.push({
      path,
      format,
      engine: job.pdfEngine,
      jobId: job.id,
      outputId: job.output.id,
      basis: job.output.basis,
    });
  }
  const lastSuccess = evidence.at(-1);
  await writeFile(join(root, 'native.typ'), '#include "missing.typ"');
  const failure = await wait(await render('native.typ', 'pdf'));
  assert.equal(failure.state, 'failed');
  assert.equal(failure.lastSuccess?.id, lastSuccess.outputId);
  const pending = await render('main.qmd', 'docx');
  await service.call('editor.cancel', { projectId, jobId: pending.id });
  assert.equal((await wait(pending)).state, 'cancelled');
  project.setRead(false);
  await assert.rejects(service.call('editor.job', { projectId, jobId: lastSuccess.jobId }), {
    code: 'permissionDenied',
  });
  project.setRead(true);
  await service.close();
  service = open();
  const reopened = await service.call('editor.job', { projectId, jobId: lastSuccess.jobId });
  assert.equal(reopened.output?.id, lastSuccess.outputId);
  const descriptor = await service.describeOutput({
    source: 'render',
    projectId,
    outputId: lastSuccess.outputId,
  });
  const data = await service.readOutput({
    ref: descriptor.ref,
    basis: descriptor.basis,
    encoding: 'base64',
    limit: 5,
  });
  assert.equal(Buffer.from(data.data, 'base64').toString(), '%PDF-');

  const report = await createEditorReportService({
    projectId,
    resources: project.resources,
    original: (entry) => project.original(entry),
  });
  try {
    const caller = report.connect('reader');
    const declared = await project.resources.describe({
      source: 'project',
      projectId,
      path: 'refs.bib',
    });
    const reportBasis = { ref: declared.ref, basis: declared.basis };
    const page = (version) =>
      encodeReportHeader({
        version: 1,
        resources: [],
        sources: [reportBasis],
        objects: [],
      }) + `<h1>Report ${version}</h1>`;
    await writeFile(join(root, 'original.html'), page('R1'));
    const r1 = await project.resources.describe({
      source: 'project',
      projectId,
      path: 'original.html',
    });
    const entryR1 = { ref: r1.ref, basis: r1.basis };
    const baseline = await caller.call('resources.report', entryR1);
    assert.deepEqual(baseline.manifest.sources, [reportBasis]);
    await project.resources.save({ ...entryR1, content: page('R2') });
    assert.deepEqual(await caller.call('resources.reportVersion', entryR1), {
      state: 'available',
      snapshot: {
        ...baseline,
        resource: {
          ...baseline.resource,
          capabilities: { ...baseline.resource.capabilities, write: false },
        },
      },
    });
    await writeFile(
      join(root, 'report.html'),
      encodeReportHeader({
        version: 1,
        resources: [],
        sources: [
          {
            ref: {
              source: 'library',
              libraryId: 'unknown',
              attachmentId: 'attachment',
              materialVersionId: 'version',
            },
            basis: 'version',
          },
        ],
        objects: [],
      }) + '<h1>Report fixture</h1>',
    );
    const entry = await project.resources.describe({
      source: 'project',
      projectId,
      path: 'report.html',
    });
    await assert.rejects(caller.call('resources.report', { ref: entry.ref, basis: entry.basis }), {
      code: 'permissionDenied',
    });
    await assert.rejects(
      caller.call('resources.reportOpen', {
        entry: { ref: { source: 'project', projectId, fileId: 'report.html' }, basis: 'fixture' },
        viewId: 'view',
        generation: 1,
      }),
      { code: 'unavailable' },
    );
    caller.close();
  } finally {
    await report.close();
  }
  await writeFile(
    join(root, 'service-evidence.json'),
    JSON.stringify({ tools, evidence, lastSuccess, cancelled: pending.id }, null, 2),
  );
} finally {
  await service.close();
}
