import { errorInfoSchema } from './error-contracts.js';
import {
  analysisIdSchema,
  analysisRevisionSchema,
  analysisRoleSchema,
} from './library-analysis-contracts.js';
import { array, flag, id, object, text } from './schema.js';

export const projectResourceRefSchema = object(
  { source: { const: 'project' }, projectId: id, fileId: id },
  ['source', 'projectId', 'fileId'],
);
export const libraryRef = object(
  { source: { const: 'library' }, libraryId: id, attachmentId: id, materialVersionId: id },
  ['source', 'attachmentId', 'materialVersionId'],
);
export const noteRef = object({ source: { const: 'note' }, libraryId: id, noteId: id }, [
  'source',
  'libraryId',
  'noteId',
]);
const renderRef = object({ source: { const: 'render' }, projectId: id, outputId: id }, [
  'source',
  'projectId',
  'outputId',
]);
const analysisRef = object(
  {
    source: { const: 'analysis' },
    libraryId: id,
    analysisId: analysisIdSchema,
    revision: analysisRevisionSchema,
    role: analysisRoleSchema,
  },
  ['source', 'libraryId', 'analysisId', 'revision', 'role'],
);
export const renderInputSchema = object(
  {
    ref: projectResourceRefSchema,
    basis: id,
    dependencies: array(object({ path: id, basis: text }, ['path', 'basis'])),
  },
  ['ref', 'basis', 'dependencies'],
);
export const resourceRefSchema = {
  anyOf: [projectResourceRefSchema, libraryRef, renderRef, noteRef, analysisRef],
} as const;
export const resourceEvidenceSchema = object({ ref: resourceRefSchema, basis: id, role: id }, [
  'ref',
  'basis',
]);
export const resourceLocatorSchema = {
  anyOf: [
    object({ ...projectResourceRefSchema.properties, path: id }, ['source', 'projectId', 'fileId']),
    object({ ...projectResourceRefSchema.properties, path: id }, ['source', 'projectId', 'path']),
    libraryRef,
    noteRef,
    renderRef,
    analysisRef,
  ],
} as const;
export const resourceDescriptorSchema = object(
  {
    ref: resourceRefSchema,
    name: id,
    path: text,
    basis: id,
    unavailableReason: text,
    render: object({ jobId: id, input: renderInputSchema }, ['jobId', 'input']),
    format: { enum: ['text', 'pdf', 'epub', 'html', 'image', 'unsupported'] },
    report: { const: true },
    capabilities: object({ read: flag, write: flag, readingRecords: flag, render: flag }, [
      'read',
      'write',
      'readingRecords',
      'render',
    ]),
  },
  ['ref', 'name', 'basis', 'format', 'capabilities'],
);
export const resourceAssociationSchema = object(
  { operationId: id, state: { enum: ['confirmed', 'pending', 'unknown'] } },
  ['operationId', 'state'],
);
export const resourceCreationLookupSchema = object({ projectId: id, operationId: id }, [
  'projectId',
  'operationId',
]);
export const resourceSaveResultSchema = object(
  { resource: resourceDescriptorSchema, association: resourceAssociationSchema, editId: id },
  ['resource'],
);
const createdResource = {
  ...resourceDescriptorSchema,
  properties: { ...resourceDescriptorSchema.properties, ref: projectResourceRefSchema },
} as const;
export const resourceCreationResultSchema = {
  anyOf: [
    object(
      {
        operationId: id,
        state: { const: 'complete' },
        resource: createdResource,
        association: resourceAssociationSchema,
        editId: id,
      },
      ['operationId', 'state', 'resource'],
    ),
    object(
      {
        operationId: id,
        state: { enum: ['prepared', 'unknown'] },
        resource: createdResource,
        association: resourceAssociationSchema,
        error: errorInfoSchema,
      },
      ['operationId', 'state'],
    ),
    object({ operationId: id, state: { const: 'failed' }, error: errorInfoSchema }, [
      'operationId',
      'state',
      'error',
    ]),
  ],
} as const;
