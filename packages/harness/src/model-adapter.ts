import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { OperationError } from '@scholoom/protocol/core';
import type { ModelAdmission, ModelSelection } from '@scholoom/protocol/models';

/**
 * Trusted model adapter registered by the worker entry module. Its identity is bound by the host
 * assembly, so neither a client nor a model can name the adapter it runs on.
 */
export type ModelAdapter = {
  create(
    selection: ModelSelection,
    context: { signal: AbortSignal; admission: ModelAdmission },
  ): BaseChatModel;
  /** Provider-specific failure wording; the harness falls back to a generic message. */
  failure?(error: unknown): string;
};

/** Adapters keyed by their host-bound identity. */
export type ModelAdapters = Readonly<Record<string, ModelAdapter>>;

/** Provider-neutral wording for a failure no adapter translated. */
export function genericFailure(error: unknown): string {
  for (let cause = error; cause instanceof Error; cause = cause.cause as Error | undefined)
    if (cause instanceof OperationError) return cause.message;
  return '模型请求失败；已保留成果和指令，请核对当前材料后继续。';
}
