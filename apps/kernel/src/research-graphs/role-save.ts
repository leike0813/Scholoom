import { failure } from '@scholoom/platform/node';
import { type ErrorInfo, OperationError } from '@scholoom/protocol/core';
import type {
  ExecutionResourcePort,
  ResourceCreationOutputs,
  ResourceEvidence,
  ResourceSaveResult,
} from '@scholoom/protocol/resources';
import { completeTextRead } from '@scholoom/research/node';

export type GraphRoleSaveIntent = {
  content: string;
  previousResult?: ResourceSaveResult;
} & (
  | { kind: 'create'; operationId: string; path: string }
  | { kind: 'update'; before: ResourceEvidence }
);

export type GraphRoleSaveOutcome =
  | { result: ResourceSaveResult; creation?: ResourceCreationOutputs['resources.create'] }
  | { error: ErrorInfo; creation?: ResourceCreationOutputs['resources.create'] };

// The caller checkpoints the frozen intent and owns its task identity and unknown-effect recovery.
export async function saveGraphRole(
  context: {
    projectId: string;
    signal: AbortSignal;
    resources: Pick<ExecutionResourcePort, 'read' | 'save' | 'create' | 'creation'>;
  },
  pending: GraphRoleSaveIntent,
): Promise<GraphRoleSaveOutcome> {
  const { projectId, signal, resources } = context;
  const read = (resource: ResourceEvidence) =>
    resources.read({ ref: resource.ref, basis: resource.basis, encoding: 'utf8', limit: 262144 });
  let creation: ResourceCreationOutputs['resources.create'] | undefined;
  try {
    const { content } = pending;
    let result: ResourceSaveResult;
    if (pending.kind === 'update') {
      let before: Awaited<ReturnType<typeof read>>;
      try {
        before = await read(pending.before);
      } catch (error) {
        if (failure(error).code === 'contentChanged')
          throw new OperationError(
            'outcomeUnknown',
            '原保存依据已变化，需核查本次候选及原写入，不能重放。',
          );
        throw error;
      }
      if (!completeTextRead(before)) throw new OperationError('tooLarge', '更新目标未完整读回。');
      if (before.data === content && pending.previousResult)
        return { result: pending.previousResult };
      result = await resources.save({
        ref: pending.before.ref,
        basis: pending.before.basis,
        content,
      });
    } else {
      const { operationId } = pending;
      try {
        creation = await resources.creation({ projectId, operationId });
      } catch (error) {
        if (failure(error).code !== 'notFound') throw error;
        creation = await resources.create({ projectId, operationId, path: pending.path, content });
      }
      if (creation.state !== 'complete')
        throw new OperationError('outcomeUnknown', '原创建操作需要核查，不能重放。');
      result = {
        resource: creation.resource,
        ...(creation.editId ? { editId: creation.editId } : {}),
        ...(creation.association ? { association: creation.association } : {}),
      };
      const saved = await read(result.resource);
      if (!completeTextRead(saved) || saved.data !== content)
        throw new OperationError('outcomeUnknown', '原创建已存在，内容与本次候选不同，需核查。');
    }
    return { result, ...(creation ? { creation } : {}) };
  } catch (error) {
    signal.throwIfAborted();
    return { error: failure(error), ...(creation ? { creation } : {}) };
  }
}
