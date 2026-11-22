import type { FromSchema } from 'json-schema-to-ts';
import { renderInputSchema } from './resource-contracts.js';
import { array, content, count, flag, id, object, text } from './schema.js';

export const renderFormatSchema = { enum: ['html', 'pdf', 'docx'] } as const;
export const supportsManuscriptRendering = (path: string) =>
  /\.(md|markdown|qmd|tex|typ)$/i.test(path);
const pdfEngine = { enum: ['latex', 'typst'] } as const;
const typstPackage = object(
  {
    name: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,63}$' },
    version: {
      type: 'string',
      pattern: '^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$',
      maxLength: 32,
    },
  },
  ['name', 'version'],
);
const compilerEvidence = {
  pdfEngine,
  compilerVersion: id,
  quartoVersion: id,
  packages: array(typstPackage),
};
const location = { projectId: id, path: id, fileId: id } as const;
const diagnostic = object({ code: id, message: text, path: text, line: count }, [
  'code',
  'message',
]);
export const renderOutputSchema = object(
  {
    id,
    jobId: id,
    name: id,
    format: renderFormatSchema,
    ...compilerEvidence,
    byteLength: count,
    createdAt: text,
    basis: id,
    input: renderInputSchema,
  },
  ['id', 'jobId', 'name', 'format', 'byteLength', 'createdAt'],
);
export const renderJobSchema = object(
  {
    id,
    ...location,
    ...compilerEvidence,
    missingPackages: array(typstPackage),
    format: renderFormatSchema,
    state: {
      enum: [
        'queued',
        'running',
        'completed',
        'failed',
        'cancelling',
        'cancelled',
        'interrupted',
        'unknown',
      ],
    },
    basis: text,
    createdAt: text,
    updatedAt: text,
    dependencies: array(object({ path: id, basis: text }, ['path', 'basis'])),
    diagnostics: array(diagnostic),
    log: { type: 'string', maxLength: 65536 },
    output: renderOutputSchema,
    lastSuccess: renderOutputSchema,
  },
  [
    'id',
    'projectId',
    'path',
    'format',
    'state',
    'basis',
    'createdAt',
    'updatedAt',
    'dependencies',
    'diagnostics',
    'log',
  ],
);
const tool = object({ available: flag, version: text, error: text }, ['available']);
const jsonText = { type: 'string', maxLength: 1048576 } as const;
export const bibliographyFormatSchema = { enum: ['csljson', 'bibtex', 'ris'] } as const;
export const bibliographyResultSchema = object(
  { text: jsonText, warnings: { type: 'array', items: text, maxItems: 1000 } },
  ['text', 'warnings'],
);
export const citationStyleSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 262144,
} as const;
export const citationLanguageSchema = {
  type: 'string',
  pattern: '^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$',
  maxLength: 64,
} as const;
export const editorOperations = {
  'editor.acquireTypstPackage': {
    params: object({ projectId: id, ...typstPackage.properties }, ['projectId', 'name', 'version']),
    result: typstPackage,
    semantics: { effect: 'write', returns: 'result', waitMs: 60000 },
  },
  'editor.bibliographyConvert': {
    params: object({ content, from: bibliographyFormatSchema, to: bibliographyFormatSchema }, [
      'content',
      'from',
      'to',
    ]),
    result: bibliographyResultSchema,
    semantics: { effect: 'read', returns: 'result', waitMs: 30000 },
  },
  'editor.references': {
    params: object(
      {
        json: content,
        style: citationStyleSchema,
        language: citationLanguageSchema,
        kind: { enum: ['citation', 'bibliography'] },
      },
      ['json', 'style', 'language', 'kind'],
    ),
    result: bibliographyResultSchema,
    semantics: { effect: 'read', returns: 'result', waitMs: 30000 },
  },
  'editor.tools': {
    params: object({}, []),
    result: object({ quarto: tool, pandoc: tool, latexmk: tool, rsvgConvert: tool, typst: tool }, [
      'quarto',
      'pandoc',
      'latexmk',
    ]),
    semantics: { effect: 'read', returns: 'result', waitMs: 10000 },
  },
  'editor.convert': {
    params: object(
      {
        projectId: id,
        path: id,
        kind: {
          enum: [
            'capabilities',
            'markdownToAst',
            'astToMarkdown',
            'extensions',
            'bibliography',
            'citationHtml',
          ],
        },
        content,
        json: jsonText,
        format: text,
        options: { type: 'array', items: { type: 'string', maxLength: 1024 }, maxItems: 32 },
        paths: { type: 'array', items: id, maxItems: 100 },
      },
      ['projectId', 'path', 'kind'],
    ),
    result: object({ text: jsonText }, ['text']),
    semantics: { effect: 'read', returns: 'result', waitMs: 30000 },
  },
  'editor.render': {
    params: object(
      { ...location, operationId: id, automatic: flag, format: renderFormatSchema, pdfEngine },
      ['projectId', 'path', 'operationId', 'format'],
    ),
    result: renderJobSchema,
    semantics: { effect: 'write', returns: 'reference', waitMs: 10000 },
  },
  'editor.job': {
    params: object({ projectId: id, jobId: id }, ['projectId', 'jobId']),
    result: renderJobSchema,
    semantics: { effect: 'read', returns: 'result', waitMs: 5000 },
  },
  'editor.cancel': {
    params: object({ projectId: id, jobId: id }, ['projectId', 'jobId']),
    result: renderJobSchema,
    semantics: { effect: 'write', returns: 'reference', waitMs: 10000 },
  },
  'editor.output': {
    params: object(
      {
        projectId: id,
        outputId: id,
        resource: text,
        offset: count,
        limit: { type: 'integer', minimum: 1, maximum: 262144 },
      },
      ['projectId', 'outputId', 'offset'],
    ),
    result: object(
      {
        base64: { type: 'string', maxLength: 349528 },
        byteLength: count,
        nextOffset: count,
        name: id,
      },
      ['base64', 'byteLength', 'name'],
    ),
    semantics: { effect: 'read', returns: 'result', waitMs: 10000 },
  },
  'editor.export': {
    params: object({ projectId: id, outputId: id, operationId: id, path: id }, [
      'projectId',
      'outputId',
      'operationId',
      'path',
    ]),
    result: object({ transferId: id }, ['transferId']),
    semantics: { effect: 'write', returns: 'reference', waitMs: 10000 },
  },
} as const;
export type RenderFormat = FromSchema<typeof renderFormatSchema>;
export type RenderOutput = FromSchema<typeof renderOutputSchema>;
export type RenderJob = FromSchema<typeof renderJobSchema>;
export type EditorInputs = {
  [M in keyof typeof editorOperations]: FromSchema<(typeof editorOperations)[M]['params']>;
};
export type EditorOutputs = {
  [M in keyof typeof editorOperations]: FromSchema<(typeof editorOperations)[M]['result']>;
};
export type EditorPort = {
  [M in keyof EditorInputs]: (input: EditorInputs[M]) => Promise<EditorOutputs[M]>;
};

export const editorPlatformOperations = {
  'platform.editorRisWriter': {
    params: object({ workspaceId: id, json: content }, ['workspaceId', 'json']),
    result: bibliographyResultSchema,
    semantics: { effect: 'read', returns: 'result', waitMs: 30000 },
  },
  'platform.editorCommand': {
    params: object(
      {
        workspaceId: id,
        tool: { enum: ['quarto', 'latexmk', 'rsvg-convert', 'typst', 'typst-version'] },
        args: { type: 'array', items: { type: 'string', maxLength: 4096 }, maxItems: 128 },
        input: jsonText,
        timeoutMs: { type: 'integer', minimum: 1, maximum: 180000 },
      },
      ['workspaceId', 'tool', 'args', 'timeoutMs'],
    ),
    result: object(
      { code: count, stdout: jsonText, stderr: { type: 'string', maxLength: 65536 } },
      ['code', 'stdout', 'stderr'],
    ),
    semantics: { effect: 'write', returns: 'result', waitMs: 190000 },
  },
} as const;
export type EditorPlatformInputs = {
  [M in keyof typeof editorPlatformOperations]: FromSchema<
    (typeof editorPlatformOperations)[M]['params']
  >;
};
export type EditorPlatformOutputs = {
  [M in keyof typeof editorPlatformOperations]: FromSchema<
    (typeof editorPlatformOperations)[M]['result']
  >;
};
export type EditorCommandInput = FromSchema<
  (typeof editorPlatformOperations)['platform.editorCommand']['params']
>;
export type EditorCommandResult = FromSchema<
  (typeof editorPlatformOperations)['platform.editorCommand']['result']
>;
