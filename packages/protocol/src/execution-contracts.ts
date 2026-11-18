import { executionFileOperations } from './execution-files.js';
import { executionGraphOperations } from './execution-graph.js';
import { executionOperations } from './harness.js';
import { literatureRuntimeOperation } from './literature-runtime.js';
import { modelAdmissionOperations } from './models.js';
import { projectResourceRefSchema, resourceCreationResultSchema } from './resource-contracts.js';
import {
  resourceCreationOperations,
  resourceOperations,
  resourceSaveResultSchema,
} from './resources.js';
import { flag, id, object } from './schema.js';

const savedProjectVersion = object(
  {
    resource: object({ ref: projectResourceRefSchema, basis: id }, ['ref', 'basis']),
    editId: id,
  },
  ['resource', 'editId'],
);

// The host binds instance, run and shared budget through the owned IPC connection.
export const executionControlOperations = {
  'execution.literatureRuntime': literatureRuntimeOperation,
  'resources.describe': resourceOperations['resources.describe'],
  'resources.read': resourceOperations['resources.read'],
  'resources.document': resourceOperations['resources.document'],
  'resources.save': { ...resourceOperations['resources.save'], result: resourceSaveResultSchema },
  'resources.verifySave': {
    semantics: resourceOperations['resources.read'].semantics,
    params: {
      anyOf: [
        savedProjectVersion,
        object({ operationId: id }, ['operationId']),
        object({ priorReviewPlan: savedProjectVersion }, ['priorReviewPlan']),
      ],
    },
    result: object(
      {
        saved: { enum: ['confirmed', 'unknown'] },
        associated: flag,
        creation: resourceCreationResultSchema,
      },
      ['saved', 'associated'],
    ),
  },
  ...resourceCreationOperations,
  ...executionFileOperations,
  ...executionGraphOperations,
  'execution.files.upload': executionOperations['execution.files.upload'],
  'execution.files.download': executionOperations['execution.files.download'],
  'execution.health': executionOperations['execution.health'],
  'execution.stop': executionOperations['execution.stop'],
  'execution.consume': executionOperations['execution.consume'],
  ...modelAdmissionOperations,
} as const;
