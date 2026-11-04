// Generated from researchModuleOperations; regenerate with pnpm generate:contracts.
import type { FromSchema } from 'json-schema-to-ts';
import type { researchModuleOperations } from './research-module-contracts.js';

export type Inputs = {
  'research.invoke': FromSchema<(typeof researchModuleOperations)['research.invoke']['params']>;
  'research.literatureRuntime': FromSchema<
    (typeof researchModuleOperations)['research.literatureRuntime']['params']
  >;
  'research.progress': FromSchema<(typeof researchModuleOperations)['research.progress']['params']>;
  'research.startGraph': FromSchema<
    (typeof researchModuleOperations)['research.startGraph']['params']
  >;
};
export type Outputs = {
  'research.invoke': FromSchema<(typeof researchModuleOperations)['research.invoke']['result']>;
  'research.literatureRuntime': FromSchema<
    (typeof researchModuleOperations)['research.literatureRuntime']['result']
  >;
  'research.progress': FromSchema<(typeof researchModuleOperations)['research.progress']['result']>;
  'research.startGraph': FromSchema<
    (typeof researchModuleOperations)['research.startGraph']['result']
  >;
};
