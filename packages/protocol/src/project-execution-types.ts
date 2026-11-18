// Generated from projectExecutionOperations; regenerate with pnpm generate:contracts.
import type { FromSchema } from 'json-schema-to-ts';
import type { projectExecutionOperations } from './project-file-contracts.js';

export type Inputs = {
  'project.check': FromSchema<(typeof projectExecutionOperations)['project.check']['params']>;
  'project.creationReceipt': FromSchema<
    (typeof projectExecutionOperations)['project.creationReceipt']['params']
  >;
  'project.editEvidence': FromSchema<
    (typeof projectExecutionOperations)['project.editEvidence']['params']
  >;
  'project.path': FromSchema<(typeof projectExecutionOperations)['project.path']['params']>;
  'project.saveFile': FromSchema<(typeof projectExecutionOperations)['project.saveFile']['params']>;
};
export type Outputs = {
  'project.check': FromSchema<(typeof projectExecutionOperations)['project.check']['result']>;
  'project.creationReceipt': FromSchema<
    (typeof projectExecutionOperations)['project.creationReceipt']['result']
  >;
  'project.editEvidence': FromSchema<
    (typeof projectExecutionOperations)['project.editEvidence']['result']
  >;
  'project.path': FromSchema<(typeof projectExecutionOperations)['project.path']['result']>;
  'project.saveFile': FromSchema<(typeof projectExecutionOperations)['project.saveFile']['result']>;
};
