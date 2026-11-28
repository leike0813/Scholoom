import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { AttachmentResourceAccess, createEditorService } from '@scholoom/editor/node';
import { businessSchemas } from '@scholoom/protocol';
import { compileContract, OperationError } from '@scholoom/protocol/core';
import { createHost } from './host.mjs';

// The runner copies this module and disk-project.mjs to the consumer root.
const { diskProject } = await import('./disk-project.mjs').catch(
  () => import('../standalone-editor-consumption/disk-project.mjs'),
);

const projectFiles = {
  'main.qmd': [
    '---',
    'title: Integration Manuscript',
    'bibliography: refs.bib',
    '---',
    '',
    '# Manuscript draft',
    '',
    'Manuscript draft body for the combined fixture.',
    '',
  ].join('\n'),
  'main.md': ['# Manuscript draft', '', 'Manuscript draft in plain Markdown.', ''].join('\n'),
  'native.tex': [
    '\\documentclass{article}',
    '\\begin{document}',
    'Manuscript draft',
    '\\end{document}',
    '',
  ].join('\n'),
  'native.typ': [
    '#set text(11pt)',
    '= Manuscript draft',
    '',
    'Manuscript draft in Typst.',
    '',
  ].join('\n'),
  'refs.bib': [
    '@article{Smith2024,',
    '  title = {Integration Evidence},',
    '  author = {Smith, Ada},',
    '  year = {2024},',
    '  journal = {Journal of Integration Evidence}',
    '}',
    '',
  ].join('\n'),
};

// The formal key differs from the CSL id; one sample has no key and one key
// cannot be represented in any manuscript format.
const samples = [
  { title: 'Integration Evidence', cslId: 'integration-evidence', key: 'Smith2024' },
  {
    title: 'Integration Evidence Without Key',
    cslId: 'integration-evidence-without-key',
    key: null,
  },
  {
    title: 'Integration Evidence Spaced Key',
    cslId: 'integration-evidence-spaced-key',
    key: 'Key With Space',
  },
];

const editorMethods = Object.keys(businessSchemas).filter((method) => method.startsWith('editor.'));

/**
 * Trusted host for the combined library and editor fixture. It owns the real
 * library broker, the disk manuscript project and the editor service; the
 * renderer only reaches the declared operations.
 */
export async function createIntegrationHost({ profile, sampleDirectory, projectDirectory }) {
  await mkdir(projectDirectory, { recursive: true });
  for (const [name, content] of Object.entries(projectFiles))
    await writeFile(join(projectDirectory, name), content, { flag: 'wx' }).catch((error) => {
      if (error.code !== 'EEXIST') throw error;
    });
  const project = await diskProject(projectDirectory);
  const editor = createEditorService({
    directory: join(projectDirectory, '.editor'),
    documents: project.documents,
    principalId: 'writer',
  });

  let host;
  const attachmentPort = {
    'library.status': (input) => host.call('library.status', input),
    'library.attachment': (input) => host.call('library.attachment', input),
    'library.readAttachment': (input) => host.call('library.readAttachment', input),
  };
  const attachments = new AttachmentResourceAccess(attachmentPort);
  const saveFile = async ({ projectId, path, content }) => {
    const descriptor = await project.resources.describe({ source: 'project', projectId, path });
    const before = await project.resources.read({
      ref: descriptor.ref,
      basis: descriptor.basis,
      encoding: 'utf8',
    });
    await project.resources.save({ ref: descriptor.ref, basis: descriptor.basis, content });
    return {
      id: randomUUID(),
      fileId: descriptor.ref.fileId,
      basis: descriptor.basis,
      path,
      before: before.data,
      after: content,
      createdAt: new Date().toISOString(),
      created: false,
    };
  };
  const handlers = {
    'resources.describe': ({ locator }) => {
      if (locator.source === 'library') return attachments.describe(locator);
      if (locator.source === 'render') return editor.describeOutput(locator);
      return project.resources.describe(locator);
    },
    'resources.read': (input) => {
      if (input.ref.source === 'library') return attachments.read(input);
      if (input.ref.source === 'render') return editor.readOutput(input);
      return project.resources.read(input);
    },
    'resources.save': (input) => {
      if (input.ref.source !== 'project')
        throw new OperationError('permissionDenied', '该来源不可写入。');
      return project.resources.save(input);
    },
    'files.resource': (input) => project.image(input),
    'files.save': (input) => saveFile(input),
    'files.transferStatus': (input) => project.transferStatus(input),
    'files.watch': async ({ projectId }) => {
      await project.documents.check(projectId, 'read');
      return { watchId: randomUUID() };
    },
    'files.unwatch': async () => ({ ok: true }),
  };
  for (const method of editorMethods) handlers[method] = (input) => editor.call(method, input);
  const extension = async (method, input) => {
    const handler = handlers[method];
    if (!handler) throw new OperationError('permissionDenied', '宿主未允许该操作。');
    const contract = compileContract(businessSchemas[method]);
    if (!contract.params(input)) throw new OperationError('invalidRequest', '请求不完整。');
    const result = await handler(input);
    if (!contract.result(result)) throw new OperationError('outcomeUnknown', '结果不完整。');
    return result;
  };

  host = await createHost({
    profile,
    sampleDirectory,
    additionalMethods: ['library.record', 'library.attachment'],
    extension,
  });
  const originalPath = join(host.sampleRoot, 'original.txt');
  await writeFile(originalPath, 'Original attachment evidence', { flag: 'wx' }).catch((error) => {
    if (error.code !== 'EEXIST') throw error;
  });

  const waitForBatch = async (batchId) => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const value = await host.call('library.batch', { batchId, limit: 25 });
      if (value.batch.state === 'interrupted')
        throw new OperationError('outcomeUnknown', '题录批次中断。');
      if (value.batch.state === 'completed') {
        const entry = value.entries.find((item) => item.sourceId || item.attachmentId);
        if (!entry) throw new OperationError('outcomeUnknown', '题录批次没有产出。');
        return entry;
      }
      await delay(50);
    }
    throw new OperationError('outcomeUnknown', '题录批次未完成。');
  };
  const findSource = async (title) => {
    const page = await host.call('library.list', { offset: 0, limit: 100 });
    return page.sources.find((source) => source.metadata?.title === title)?.id;
  };
  const createSource = async (sample) => {
    const batch = await host.call('library.ingest', {
      batchId: randomUUID(),
      json: JSON.stringify([
        {
          id: sample.cslId,
          type: 'article-journal',
          title: sample.title,
          author: [{ family: 'Smith', given: 'Ada' }],
          issued: { 'date-parts': [[2024]] },
        },
      ]),
      version: 'integration-2024',
      origin: 'standalone-library-ui',
    });
    return (await waitForBatch(batch.id)).sourceId;
  };
  const applyKey = (sourceId, key) => {
    const libraryId = host.catalog.status().id;
    const source = host.catalog.get(sourceId);
    const current = host.catalog.record({ libraryId, sourceId, limit: 1 }).citationKey;
    if ((current?.value ?? null) === key && (key === null || current.pinned)) return;
    const receipt = host.catalog.commitRecords({
      libraryId,
      requestId: randomUUID(),
      changes: [
        {
          sourceId,
          revision: source.revision,
          key:
            key === null
              ? { value: null, pinned: false, intent: 'explicit' }
              : { value: key, pinned: true, intent: 'explicit' },
        },
      ],
    });
    if (receipt.state !== 'committed')
      throw new OperationError('outcomeUnknown', receipt.error?.message ?? '正式键未提交。');
  };

  let seeded = [];
  let attachment;
  const seed = async () => {
    seeded = [];
    for (const sample of samples) {
      let sourceId = await findSource(sample.title);
      if (!sourceId) sourceId = await createSource(sample);
      applyKey(sourceId, sample.key);
      const source = host.catalog.get(sourceId);
      seeded.push({
        title: sample.title,
        sourceId,
        revision: source.revision,
        citationKey: sample.key,
        cslId: sample.cslId,
      });
    }
    const listed = await host.call('library.attachments', {
      sourceId: seeded[0].sourceId,
      offset: 0,
      limit: 100,
    });
    attachment = listed.attachments.find((item) => item.originalName === 'original.txt');
    if (!attachment) {
      const batch = await host.call('library.importFiles', {
        batchId: randomUUID(),
        paths: [originalPath],
        purpose: 'integration-evidence',
        version: 'integration-2024',
        origin: 'standalone-library-ui',
        storage: 'linked',
        sourceId: seeded[0].sourceId,
      });
      const entry = await waitForBatch(batch.id);
      attachment = await host.call('library.attachment', { attachmentId: entry.attachmentId });
    }
    seeded[0].attachmentId = attachment.id;
    seeded[0].materialVersionId = attachment.materialVersionId;
    return sampleState();
  };
  const sampleState = () => ({
    libraryId: host.libraryId,
    projectId: project.projectId,
    project: { root: project.root, files: Object.keys(projectFiles) },
    original: { path: originalPath, name: 'original.txt' },
    citationKey: samples[0].key,
    cslId: samples[0].cslId,
    samples: seeded,
  });

  await seed();

  const control = async (action, input = {}) => {
    if (action === 'samples') return sampleState();
    if (action === 'seed') return seed();
    if (action === 'replaceOriginal') {
      await writeFile(originalPath, String(input.content ?? 'Replaced attachment evidence'));
      const current = await host.catalog.attachment(attachment.id);
      return {
        attachmentId: current.id,
        materialVersionId: current.materialVersionId,
        state: current.state,
        ...(current.error ? { error: current.error } : {}),
      };
    }
    return host.control(action, input);
  };

  return {
    ...host,
    projectId: project.projectId,
    control,
    async close() {
      await editor.close();
      await host.close();
    },
  };
}
