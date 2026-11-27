import type { ModelAdmission, ModelSelection } from '@scholoom/protocol/models';
import { createExecutionModel } from './execution-model.js';
import { modelFailure } from './model-access.js';

/** Built-in provider adapter; the host binds its identity and supplies the material. */
export const anthropicAdapter = {
  create: (
    selection: ModelSelection,
    context: { signal: AbortSignal; admission: ModelAdmission },
  ) => createExecutionModel(selection, context.signal, context.admission),
  failure: modelFailure,
};
