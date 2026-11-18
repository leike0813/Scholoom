import { isDeepStrictEqual } from 'node:util';
import type { RpcPeer } from '@scholoom/broker/rpc';
import { callExecutionControl } from '@scholoom/harness/worker';
import { compileContract, OperationError } from '@scholoom/protocol/core';
import { type FileChangesResult, fileChangeOperations } from '@scholoom/protocol/projects';
import {
  assessReviewResponsePlan,
  completeTextRead,
  type ReviewResponsePlan,
} from '@scholoom/research/node';
import { type ReviewResponseConfig, sameEvidence } from './config.js';

const historyContract = compileContract(fileChangeOperations['files.changes']);

export function includeDependentRows(plan: ReviewResponsePlan, changed: Set<string>) {
  for (let size = -1; size !== changed.size; ) {
    size = changed.size;
    for (const row of plan.workboard)
      if (row.dependencies.some((id) => changed.has(id))) changed.add(row.commentId);
  }
  return changed;
}

export async function readPriorPlan(
  peer: RpcPeer,
  prior: NonNullable<ReviewResponseConfig['prior']>,
) {
  const { projectId, fileId } = prior.ref;
  const raw: unknown = JSON.parse(
    await callExecutionControl(peer, 'execution.custom', {
      name: 'get_file_changes',
      args: { projectId, fileId, limit: 1 },
    }),
  );
  if (!historyContract.result(raw))
    throw new OperationError('unavailable', '原计划文件历史不可核查。');
  const history = raw as FileChangesResult;
  const edit = history.changes[0];
  if (
    history.coverage.current !== 'matchesLatest' ||
    !edit?.afterEvidence ||
    !sameEvidence(edit.afterEvidence, prior)
  )
    throw new OperationError('outcomeUnknown', '当前计划缺少对应的原保存依据，请先核查原计划。');
  const proof = await callExecutionControl(peer, 'resources.verifySave', {
    priorReviewPlan: { resource: { ref: prior.ref, basis: prior.basis }, editId: edit.editId },
  });
  if (proof.saved !== 'confirmed' || !proof.associated)
    throw new OperationError('outcomeUnknown', '原计划保存或成果关联待核，请先核查原执行。');
  const actual = await callExecutionControl(peer, 'resources.read', {
    ref: prior.ref,
    basis: prior.basis,
    encoding: 'utf8',
    limit: 262144,
  });
  if (!sameEvidence(actual, prior) || !completeTextRead(actual))
    throw new OperationError('unavailable', '原计划未完整读回。');
  let decoded: unknown;
  try {
    decoded = JSON.parse(actual.data);
  } catch {
    throw new OperationError('invalidRequest', '原计划不是有效 JSON。');
  }
  const { plan } = assessReviewResponsePlan(decoded, { projectId, reads: [] });
  if (!plan) throw new OperationError('invalidRequest', '原计划格式不可接续。');
  return { plan, actual };
}

export function reusePriorPlan(
  prior: ReviewResponsePlan,
  current: ReviewResponsePlan,
  reads: Parameters<typeof assessReviewResponsePlan>[1]['reads'],
) {
  const unchanged = (id: string) => {
    const source = prior.inputs.find((item) => item.id === id);
    return !!source && current.inputs.some((item) => isDeepStrictEqual(item, source));
  };
  const sameSources = (...kinds: ReviewResponsePlan['inputs'][number]['kind'][]) =>
    current.inputs.filter((item) => kinds.includes(item.kind)).length ===
      prior.inputs.filter((item) => kinds.includes(item.kind)).length &&
    prior.inputs.filter((item) => kinds.includes(item.kind)).every(({ id }) => unchanged(id));
  const sameOld = prior.inputs.every(({ id }) => unchanged(id));
  const preserveStructure =
    prior.structure.complete &&
    sameSources('manuscript') &&
    isDeepStrictEqual(prior.language, current.language) &&
    prior.structure.sections.every((section) =>
      section.claims.every((claim) => claim.support.every(({ sourceId }) => unchanged(sourceId))),
    );
  const preserveMapping =
    preserveStructure &&
    sameSources('comments', 'editor') &&
    prior.threads.length > 0 &&
    prior.atomics.length > 0;
  const constraints = [
    ...(prior.constraints ?? []).filter((constraint) =>
      constraint.sourceIds.length
        ? constraint.sourceIds.every(unchanged)
        : sameOld && prior.goal === current.goal,
    ),
    ...(current.constraints ?? []),
  ];
  const plan: ReviewResponsePlan = {
    ...current,
    decisions: prior.decisions,
    ...(constraints.length ? { constraints } : {}),
    ...(preserveStructure ? { structure: prior.structure } : {}),
    ...(preserveMapping
      ? {
          threads: prior.threads,
          atomics: prior.atomics,
          relations: prior.relations,
          coverage: prior.coverage,
        }
      : {}),
  };
  if (!preserveMapping || !prior.workboard.length)
    return { plan, refreshRows: [], newSupplements: [], reuseBoard: false };
  const refreshRows = [
    ...includeDependentRows(
      prior,
      new Set(
        prior.workboard
          .filter((row) => row.existingEvidence.some((span) => !unchanged(span.sourceId)))
          .map((row) => row.commentId),
      ),
    ),
  ];
  const newSupplements = current.inputs
    .filter((item) => item.kind === 'supplement' && !unchanged(item.id))
    .map((item) => item.id);
  const withBoard = {
    ...plan,
    workboard: prior.workboard.map((row) =>
      refreshRows.includes(row.commentId)
        ? {
            ...row,
            state: 'blocked' as const,
            rationale: '引用的材料或前置条目已变化。',
            existingEvidence: row.existingEvidence.filter((span) => unchanged(span.sourceId)),
            evidenceGap: '需要核查变更的材料及依赖。',
            nextAction: '核对现有材料后再确定修订计划。',
          }
        : row,
    ),
    blockers: prior.blockers.filter((item) =>
      item.commentId ? !refreshRows.includes(item.commentId) : sameOld,
    ),
    nextActions: sameOld ? prior.nextActions : [],
  };
  const evidence = { projectId: current.inputs[0]?.resource.ref.projectId ?? '', reads };
  if (assessReviewResponsePlan(plan, evidence).issues.length)
    throw new OperationError('contentChanged', '原计划映射的依据变化，需核查后继续。');
  if (assessReviewResponsePlan(withBoard, evidence).issues.length)
    throw new OperationError('contentChanged', '原计划条目的依据无法核查。');
  return {
    plan: withBoard,
    refreshRows,
    newSupplements,
    reuseBoard:
      !refreshRows.length &&
      !newSupplements.length &&
      prior.goal === current.goal &&
      isDeepStrictEqual(prior.constraints ?? [], constraints),
  };
}
