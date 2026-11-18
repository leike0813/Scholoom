import { posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { OperationError } from '@scholoom/protocol/core';
import type { GraphExecution } from '@scholoom/protocol/execution';
import type { ResourceEvidence } from '@scholoom/protocol/resources';
import { type ReviewResponsePlan, reviewResponsePlanSchema } from '@scholoom/research/node';
import { z } from 'zod';

const fromSchema = <T>(schema: object) =>
  z.fromJSONSchema(JSON.parse(JSON.stringify(schema))) as z.ZodType<T>;
const resource = fromSchema<ReviewResponsePlan['inputs'][number]['resource']>(
  reviewResponsePlanSchema.properties.inputs.items.properties.resource,
);
const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('create'), path: z.string().min(1).max(1024) }).strict(),
  z.object({ kind: z.literal('update'), resource }).strict(),
]);
export const reviewResponseGraphId = 'scholoom.review-response-planning';
export const reviewResponseConfig = z
  .object({
    goal: z.string().trim().min(1).max(8192),
    inputs: fromSchema<ReviewResponsePlan['inputs']>(
      reviewResponsePlanSchema.properties.inputs,
    ).refine((items) => items.length <= 100),
    language: fromSchema<ReviewResponsePlan['language']>(
      reviewResponsePlanSchema.properties.language,
    ),
    processTarget: target,
    reportTarget: target,
    prior: resource.optional(),
  })
  .strict();
export const reviewResponseConfigSchema = z.toJSONSchema(reviewResponseConfig, {
  target: 'draft-7',
});
export type ReviewResponseConfig = z.infer<typeof reviewResponseConfig>;
export const sameEvidence = (a: ResourceEvidence, b: ResourceEvidence) =>
  a.basis === b.basis && isDeepStrictEqual(a.ref, b.ref);

export function parseReviewSelection(selection: Extract<GraphExecution, { kind: 'registered' }>) {
  if (selection.workDomain.kind !== 'project')
    throw new OperationError('invalidRequest', '评审规划需要当前项目。');
  const parsed = reviewResponseConfig.safeParse(selection.config);
  if (!parsed.success) throw new OperationError('invalidRequest', '评审图配置不符合契约。');
  checkReviewInputs(parsed.data, selection.workDomain.projectId, selection.materials);
  return parsed.data;
}

export function checkReviewInputs(
  settings: ReviewResponseConfig,
  projectId: string,
  materials: readonly ResourceEvidence[],
) {
  const ids = new Set<string>();
  for (const input of settings.inputs) {
    if (
      ids.has(input.id) ||
      settings.inputs.some(
        (other) =>
          other.id !== input.id && isDeepStrictEqual(other.resource.ref, input.resource.ref),
      )
    )
      throw new OperationError('invalidRequest', '来源身份重复。');
    ids.add(input.id);
    if (
      input.resource.ref.projectId !== projectId ||
      !materials.some((item) => sameEvidence(item, input.resource))
    )
      throw new OperationError('permissionDenied', '配置来源必须同时属于宿主授权材料。');
  }
  if (
    !settings.inputs.some((item) => item.kind === 'manuscript') ||
    !settings.inputs.some((item) => item.kind === 'comments' || item.kind === 'editor')
  )
    throw new OperationError('invalidRequest', '需要明确稿件及原始意见。');
  const targets = [settings.processTarget, settings.reportTarget];
  if (settings.prior) {
    const prior = settings.prior;
    if (
      prior.ref.projectId !== projectId ||
      !materials.some((item) => sameEvidence(item, prior)) ||
      settings.inputs.some((item) => isDeepStrictEqual(item.resource.ref, prior.ref))
    )
      throw new OperationError('permissionDenied', '原计划必须是独立的当前项目授权材料。');
    if (targets.some((output) => output.kind !== 'create'))
      throw new OperationError('invalidRequest', '接续需要新建成果目标以保留原计划和报告。');
  }
  for (const output of targets) {
    if (output.kind === 'create') {
      if (
        posix.isAbsolute(output.path) ||
        output.path.includes('\\') ||
        output.path.includes('\0') ||
        output.path.split('/').some((part) => part === '..' || part === '.scholoom')
      )
        throw new OperationError('invalidRequest', '成果路径必须属于当前项目。');
    } else if (
      output.resource.ref.projectId !== projectId ||
      settings.inputs.some((item) => isDeepStrictEqual(item.resource.ref, output.resource.ref))
    )
      throw new OperationError('permissionDenied', '不能覆盖原稿、原意见或其他项目。');
  }
  const [process, report] = targets;
  if (
    (process?.kind === 'create' &&
      report?.kind === 'create' &&
      posix.normalize(process.path) === posix.normalize(report.path)) ||
    (process?.kind === 'update' &&
      report?.kind === 'update' &&
      isDeepStrictEqual(process.resource.ref, report.resource.ref))
  )
    throw new OperationError('invalidRequest', '过程和报告需要不同目标。');
}
