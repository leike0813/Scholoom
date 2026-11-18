import { isDeepStrictEqual } from 'node:util';
import { compileContract, OperationError } from '@scholoom/protocol/core';
import { type ResourceOutputs, resourceOperations } from '@scholoom/protocol/resources';
import {
  type ReviewResponseDecision,
  type ReviewResponsePlan,
  type ReviewResponseSpan,
  reviewResponsePlanSchema,
} from './review-response-contracts.js';

type CoverageSpan = Pick<ReviewResponseSpan, 'sourceId' | 'start' | 'end' | 'role'>;

function wellFormed(text: string) {
  return !Array.from(text).some((char) => {
    const point = char.codePointAt(0) ?? 0;
    return point >= 0xd800 && point <= 0xdfff;
  });
}

function covered(intervals: { start: number; end: number }[]) {
  let end = 0;
  let count = 0;
  for (const span of intervals.sort((a, b) => a.start - b.start || a.end - b.end)) {
    count += Math.max(0, span.end - Math.max(end, span.start));
    end = Math.max(end, span.end);
  }
  return count;
}

function percent(count: number, total: number) {
  if (!total) return 0;
  const value = (count / total) * 100;
  // Python round(float, 2) uses even ties; exact half-cent ties are odd eighths.
  if (Number.isInteger(value * 8) && (value * 8) % 2 === 1) {
    const lower = Math.floor(value * 100);
    return (lower + (lower % 2)) / 100;
  }
  return Number(value.toFixed(2));
}

/** Source-compatible diagnostic only; semantic coverage and user decisions are separate. */
export function reviewCommentCoverage(
  documents: readonly { id: string; text: string }[],
  spans: readonly CoverageSpan[],
) {
  if (new Set(documents.map((doc) => doc.id)).size !== documents.length)
    throw new OperationError('invalidRequest', '覆盖来源身份重复。');
  for (const span of spans)
    if (!documents.some((doc) => doc.id === span.sourceId))
      throw new OperationError('invalidRequest', '覆盖片段缺少来源。');
  let total = 0;
  let inclusive = 0;
  let nonDuplicate = 0;
  for (const doc of documents) {
    if (!wellFormed(doc.text)) throw new OperationError('invalidRequest', '来源包含孤立代理项。');
    const length = Array.from(doc.text).length;
    const ranges = spans
      .filter((span) => span.sourceId === doc.id)
      .map((span) => {
        if (!Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end))
          throw new OperationError('invalidRequest', '覆盖位置必须为整数。');
        return {
          start: Math.max(0, Math.min(length, span.start)),
          end: Math.max(0, Math.min(length, span.end)),
          role: span.role,
        };
      })
      .filter((span) => span.end > span.start);
    total += length;
    inclusive += covered([...ranges]);
    nonDuplicate += covered(ranges.filter((span) => span.role !== 'duplicate_filtered'));
  }
  const ratio = percent(inclusive, total);
  return {
    unit: 'unicode-code-point' as const,
    total,
    covered: inclusive,
    nonDuplicateCovered: nonDuplicate,
    percent: ratio,
    nonDuplicatePercent: percent(nonDuplicate, total),
    band: !total ? 'not_applicable' : ratio < 30 ? 'hard_fail' : ratio < 50 ? 'soft_warn' : 'pass',
  };
}

export type ReviewResponseEvidence = {
  projectId: string;
  /** Actual authorized reads, never text taken from the candidate or a model. */
  reads: readonly ResourceOutputs['resources.read'][];
  /** Host-selected current wait decisions and saved snapshots; never derive this set from JSON rows. */
  decisionReceipts?: readonly { decision: ReviewResponseDecision; origin: 'user' | 'agent' }[];
};
export type ReviewResponseIssue = {
  code:
    | 'invalidPlan'
    | 'tooLarge'
    | 'invalidUnicode'
    | 'unavailable'
    | 'contentChanged'
    | 'incompleteRead'
    | 'invalidSource'
    | 'invalidSpan'
    | 'invalidRelation'
    | 'duplicateId'
    | 'incompleteStructure'
    | 'invalidDependency'
    | 'incompleteWorkboard';
  path: string;
};
const planContract = compileContract({ params: reviewResponsePlanSchema, result: true });
const readContract = compileContract({
  params: resourceOperations['resources.read'].result,
  result: true,
});

function decisionScope(
  plan: ReviewResponsePlan | ReviewResponseDecision['snapshot'],
  kind: ReviewResponseDecision['kind'],
) {
  const language = { goal: plan.goal, inputs: plan.inputs, language: plan.language };
  if (kind === 'language') return language;
  const mapping = {
    ...language,
    constraints: (plan.constraints ?? []).filter((item) => item.scope !== 'plan'),
    structure: plan.structure,
    threads: plan.threads,
    atomics: plan.atomics,
    relations: plan.relations,
    coverage: plan.coverage,
  };
  return kind === 'coverage'
    ? mapping
    : {
        ...mapping,
        constraints: plan.constraints ?? [],
        workboard: plan.workboard,
        blockers: plan.blockers,
        nextActions: plan.nextActions,
      };
}

/** Deterministic integrity, current evidence and decision applicability, not semantic approval. */
export function assessReviewResponsePlan(candidate: unknown, evidence: ReviewResponseEvidence) {
  const issues: ReviewResponseIssue[] = [];
  const issue = (code: ReviewResponseIssue['code'], path: string) => issues.push({ code, path });
  const accepted = { language: false, coverage: false, plan: false };
  const locations: { path: string; sourceId: string; start: number; end: number; unit: 'utf16' }[] =
    [];
  const decisions: {
    index: number;
    status: 'unverified' | 'historical' | 'current' | 'ambiguous';
  }[] = [];
  const empty = { issues, accepted, locations, decisions, plan: undefined, coverage: undefined };
  let serialized: string;
  try {
    serialized = JSON.stringify(candidate);
  } catch {
    issue('invalidPlan', '$');
    return empty;
  }
  if (serialized === undefined || serialized.length > 262144) {
    issue(serialized === undefined ? 'invalidPlan' : 'tooLarge', '$');
    return empty;
  }
  if (!planContract.params(candidate)) {
    issue('invalidPlan', '$');
    return empty;
  }
  const plan = structuredClone(candidate as ReviewResponsePlan);
  // JSON escapes lone surrogates, so validate the decoded values as well.
  function checkStrings(value: unknown, path: string) {
    if (typeof value === 'string' && !wellFormed(value)) issue('invalidUnicode', path);
    else if (value && typeof value === 'object')
      for (const [key, item] of Object.entries(value)) checkStrings(item, `${path}.${key}`);
  }
  checkStrings(plan, '$');
  const unique = (ids: readonly string[], path: string) => {
    if (new Set(ids).size !== ids.length) issue('duplicateId', path);
  };
  unique(
    plan.inputs.map((input) => input.id),
    'inputs',
  );
  unique(
    plan.threads.map((thread) => thread.id),
    'threads',
  );
  unique(
    plan.atomics.map((atomic) => atomic.id),
    'atomics',
  );
  unique(
    plan.structure.sections.map((section) => section.id),
    'structure.sections',
  );
  unique(
    plan.structure.sections.flatMap((section) => section.claims.map((claim) => claim.id)),
    'structure.claims',
  );
  unique(
    plan.workboard.map((item) => item.commentId),
    'workboard',
  );
  unique(
    plan.decisions.map((decision) => decision.instructionId),
    'decisions',
  );
  unique(
    (plan.constraints ?? []).map((item) => item.instructionId),
    'constraints',
  );
  for (const [index, constraint] of (plan.constraints ?? []).entries())
    if (constraint.sourceIds.some((id) => !plan.inputs.some((source) => source.id === id)))
      issue('invalidSource', `constraints.${index}`);
  const sources = new Map<
    string,
    { text: string; offsets: number[]; kind: ReviewResponsePlan['inputs'][number]['kind'] }
  >();
  for (const [index, input] of plan.inputs.entries()) {
    const path = `inputs.${index}`;
    if (
      input.resource.ref.projectId !== evidence.projectId ||
      plan.inputs
        .slice(0, index)
        .some((prior) => isDeepStrictEqual(prior.resource.ref, input.resource.ref))
    ) {
      issue('invalidSource', path);
      continue;
    }
    const matches = evidence.reads.filter((read) =>
      isDeepStrictEqual(read.ref, input.resource.ref),
    );
    if (matches.some((read) => read.basis !== input.resource.basis)) {
      issue('contentChanged', path);
      continue;
    }
    const read = matches.find((read) => read.basis === input.resource.basis);
    if (!read) {
      issue(matches.length ? 'contentChanged' : 'unavailable', path);
      continue;
    }
    if (
      !readContract.params(read) ||
      read.unit !== 'utf16' ||
      read.offset !== 0 ||
      read.truncated ||
      read.nextOffset !== undefined ||
      read.size !== read.data.length
    ) {
      issue('incompleteRead', path);
      continue;
    }
    if (!wellFormed(read.data)) {
      issue('invalidUnicode', path);
      continue;
    }
    if (!read.data.trim()) issue('invalidSource', path);
    const offsets = [0];
    let offset = 0;
    for (const char of read.data) {
      offset += char.length;
      offsets.push(offset);
    }
    sources.set(input.id, { text: read.data, offsets, kind: input.kind });
  }
  if (
    !plan.inputs.some((input) => input.kind === 'manuscript') ||
    !plan.inputs.some((input) => input.kind === 'comments' || input.kind === 'editor')
  )
    issue('invalidSource', 'inputs');
  const checkSpan = (span: ReviewResponseSpan, path: string, kinds?: readonly string[]) => {
    const source = sources.get(span.sourceId);
    const start = source?.offsets[span.start],
      end = source?.offsets[span.end];
    if (
      !source ||
      start === undefined ||
      end === undefined ||
      span.end <= span.start ||
      source.text.slice(start, end) !== span.quote ||
      (kinds && !kinds.includes(source.kind))
    ) {
      issue('invalidSpan', path);
      return;
    }
    locations.push({ path, sourceId: span.sourceId, start, end, unit: 'utf16' });
  };
  const sections = new Map(plan.structure.sections.map((section) => [section.id, section]));
  const claims = new Set(
    plan.structure.sections.flatMap((section) => section.claims.map((claim) => claim.id)),
  );
  if (
    !plan.structure.complete ||
    !sections.size ||
    !plan.structure.sections.some((section) => section.claims.length)
  )
    issue('incompleteStructure', 'structure');
  for (const [index, section] of plan.structure.sections.entries()) {
    const seen = new Set([section.id]);
    let parent = section.parentId;
    while (parent) {
      if (seen.has(parent) || !sections.has(parent)) {
        issue('invalidDependency', `structure.sections.${index}`);
        break;
      }
      seen.add(parent);
      parent = sections.get(parent)?.parentId;
    }
    for (const [ci, claim] of section.claims.entries())
      for (const [si, span] of claim.support.entries())
        checkSpan(span, `structure.sections.${index}.claims.${ci}.support.${si}`, [
          'manuscript',
          'supplement',
        ]);
  }
  const threads = new Map(plan.threads.map((thread) => [thread.id, thread]));
  const atomics = new Set(plan.atomics.map((atomic) => atomic.id));
  if (!threads.size || !atomics.size) issue('invalidRelation', 'threads');
  for (const [index, thread] of plan.threads.entries()) {
    checkSpan(thread.source, `threads.${index}.source`, ['comments', 'editor']);
    for (const [si, span] of (thread.additionalSources ?? []).entries()) {
      const path = `threads.${index}.additionalSources.${si}`;
      checkSpan(span, path, ['comments', 'editor']);
      if (
        span.sourceId !== thread.source.sourceId ||
        span.quote !== thread.source.quote ||
        span.role !== 'duplicate_filtered'
      )
        issue('invalidRelation', path);
    }
    if (
      thread.source.role !== 'primary' ||
      thread.originalText !== thread.source.quote ||
      !plan.relations.some((relation) => relation.threadId === thread.id)
    )
      issue('invalidRelation', `threads.${index}`);
  }
  for (const id of atomics)
    if (
      !plan.relations.some(
        (relation) => relation.commentId === id && relation.source.role === 'primary',
      )
    )
      issue('invalidRelation', `atomics.${id}`);
  for (const [index, relation] of plan.relations.entries()) {
    const thread = threads.get(relation.threadId);
    checkSpan(relation.source, `relations.${index}.source`, ['comments', 'editor']);
    if (
      !thread ||
      !atomics.has(relation.commentId) ||
      ![thread.source, ...(thread.additionalSources ?? [])].some(
        (source) =>
          relation.source.sourceId === source.sourceId &&
          relation.source.start >= source.start &&
          relation.source.end <= source.end,
      )
    )
      issue('invalidRelation', `relations.${index}`);
  }
  for (const [index, exclusion] of plan.coverage.exclusions.entries())
    checkSpan(exclusion.source, `coverage.exclusions.${index}`, ['comments', 'editor']);
  const board = new Map(plan.workboard.map((item) => [item.commentId, item]));
  if (board.size && (board.size !== atomics.size || [...atomics].some((id) => !board.has(id))))
    issue('incompleteWorkboard', 'workboard');
  for (const [index, item] of plan.workboard.entries()) {
    if (
      !atomics.has(item.commentId) ||
      (!item.targets.length && !item.unresolvedTarget?.trim()) ||
      item.targets.some((id) => !sections.has(id)) ||
      (!sections.has(item.claimOrSection) && !claims.has(item.claimOrSection))
    )
      issue('incompleteWorkboard', `workboard.${index}`);
    for (const [si, span] of item.existingEvidence.entries())
      checkSpan(span, `workboard.${index}.existingEvidence.${si}`, ['manuscript', 'supplement']);
  }
  const remaining = new Map(
    plan.workboard.map((item) => [item.commentId, item.dependencies.length]),
  );
  const dependents = new Map<string, string[]>();
  for (const item of plan.workboard)
    for (const dependency of item.dependencies) {
      const targets = dependents.get(dependency) ?? [];
      targets.push(item.commentId);
      dependents.set(dependency, targets);
    }
  const ready = [...remaining].filter(([, count]) => count === 0).map(([id]) => id);
  for (let index = 0; index < ready.length; index++) {
    for (const target of dependents.get(ready[index] ?? '') ?? []) {
      const count = (remaining.get(target) ?? 0) - 1;
      remaining.set(target, count);
      if (!count) ready.push(target);
    }
  }
  for (const [id, count] of remaining) if (count) issue('invalidDependency', `workboard.${id}`);
  for (const [index, blocker] of plan.blockers.entries())
    if (blocker.commentId && !atomics.has(blocker.commentId))
      issue('invalidRelation', `blockers.${index}`);
  const metrics =
    sources.size === plan.inputs.length
      ? reviewCommentCoverage(
          [...sources]
            .filter(([, source]) => source.kind === 'comments' || source.kind === 'editor')
            .map(([id, source]) => ({ id, text: source.text })),
          plan.threads
            .flatMap((thread) => [thread.source, ...(thread.additionalSources ?? [])])
            .filter((span) =>
              ['comments', 'editor'].includes(sources.get(span.sourceId)?.kind ?? ''),
            ),
        )
      : undefined;
  const currentReceipts = (kind: ReviewResponseDecision['kind']) =>
    evidence.decisionReceipts?.filter(
      (receipt) =>
        receipt.origin === 'user' &&
        receipt.decision.kind === kind &&
        receipt.decision.candidate.ref.projectId === evidence.projectId &&
        isDeepStrictEqual(
          decisionScope(plan, kind),
          decisionScope(receipt.decision.snapshot, kind),
        ),
    ) ?? [];
  for (const [index, decision] of plan.decisions.entries()) {
    const verified =
      decision.candidate.ref.projectId === evidence.projectId &&
      evidence.decisionReceipts?.some(
        (receipt) => receipt.origin === 'user' && isDeepStrictEqual(receipt.decision, decision),
      );
    const current =
      verified &&
      isDeepStrictEqual(
        decisionScope(plan, decision.kind),
        decisionScope(decision.snapshot, decision.kind),
      );
    decisions.push({
      index,
      status: !verified
        ? 'unverified'
        : !current
          ? 'historical'
          : currentReceipts(decision.kind).length === 1
            ? 'current'
            : 'ambiguous',
    });
  }
  for (const kind of ['language', 'coverage', 'plan'] as const) {
    const receipts = currentReceipts(kind);
    const decision = receipts.length === 1 ? receipts[0]?.decision : undefined;
    accepted[kind] = Boolean(
      decision?.outcome === 'accepted' &&
        plan.decisions.some((row) => isDeepStrictEqual(row, decision)),
    );
  }
  const paths = issues.map((item) => item.path.replace(/^\$\./, ''));
  const within = (path: string, field: string) => path === field || path.startsWith(`${field}.`);
  accepted.language &&= !paths.some(
    (path) => path === '$' || ['inputs', 'language', 'goal'].some((field) => within(path, field)),
  );
  accepted.coverage &&=
    accepted.language &&
    plan.coverage.semanticReviewed &&
    !plan.coverage.findings.length &&
    !paths.some(
      (path) =>
        !['workboard', 'blockers', 'nextActions', 'decisions'].some((field) => within(path, field)),
    );
  accepted.plan &&=
    accepted.coverage && !issues.length && board.size === atomics.size && board.size > 0;
  return { plan, issues, accepted, locations, decisions, coverage: metrics };
}
