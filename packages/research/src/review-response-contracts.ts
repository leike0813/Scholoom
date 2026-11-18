import type { ContractParams, OperationContract } from '@scholoom/protocol/core';
import { resourceEvidenceSchema } from '@scholoom/protocol/resources';

type Schema = OperationContract['params'];
type Value<S extends Schema> = ContractParams<{
  params: S;
  result: true;
  semantics: { effect: 'read'; returns: 'result'; waitMs: 0 };
}>;
const text = { type: 'string', minLength: 1, maxLength: 262144, pattern: '\\S' } as const;
const id = { type: 'string', minLength: 1, maxLength: 1024, pattern: '\\S' } as const;
const count = { type: 'integer', minimum: 0, maximum: 262144 } as const;
const list = <const S extends Schema>(items: S) => ({ type: 'array', items }) as const;
const object = <
  const P extends Record<string, Schema>,
  const R extends readonly (keyof P & string)[],
>(
  properties: P,
  required: R,
) => ({ type: 'object', properties, required, additionalProperties: false }) as const;
const evidence = {
  ...resourceEvidenceSchema,
  properties: {
    ...resourceEvidenceSchema.properties,
    ref: resourceEvidenceSchema.properties.ref.anyOf[0],
  },
} as const;

const span = object(
  {
    sourceId: id,
    start: count,
    end: count,
    quote: { type: 'string', minLength: 1, maxLength: 262144 },
    role: { enum: ['primary', 'supporting', 'duplicate_filtered'] },
  },
  ['sourceId', 'start', 'end', 'quote', 'role'],
);
const inputs = list(
  object(
    { id, kind: { enum: ['manuscript', 'comments', 'editor', 'supplement'] }, resource: evidence },
    ['id', 'kind', 'resource'],
  ),
);
const language = object({ working: id, manuscript: id }, ['working', 'manuscript']);
const structure = object(
  {
    complete: { type: 'boolean' },
    summary: text,
    sections: list(
      object(
        {
          id,
          title: text,
          parentId: id,
          function: text,
          claims: list(
            object({ id, text, support: list(span), gap: text }, ['id', 'text', 'support', 'gap']),
          ),
          risks: list(text),
        },
        ['id', 'title', 'function', 'claims', 'risks'],
      ),
    ),
  },
  ['complete', 'summary', 'sections'],
);
const threads = list(
  object(
    {
      id,
      reviewer: id,
      label: text,
      originalText: text,
      source: span,
      additionalSources: list(span),
    },
    ['id', 'reviewer', 'label', 'originalText', 'source'],
  ),
);
const atomics = list(object({ id, request: text }, ['id', 'request']));
const relations = list(
  object({ threadId: id, commentId: id, reason: text, source: span }, [
    'threadId',
    'commentId',
    'reason',
    'source',
  ]),
);
const coverage = object(
  {
    semanticReviewed: { type: 'boolean' },
    findings: list(text),
    exclusions: list(object({ source: span, reason: text }, ['source', 'reason'])),
  },
  ['semanticReviewed', 'findings', 'exclusions'],
);
const workboard = list(
  object(
    {
      commentId: id,
      state: { enum: ['planned', 'blocked', 'deferred', 'declined', 'explanation-only'] },
      priority: { enum: ['high', 'normal', 'low'] },
      rationale: text,
      targets: list(id),
      unresolvedTarget: text,
      claimOrSection: text,
      existingEvidence: list(span),
      evidenceGap: text,
      dependencies: list(id),
      confirmationNeeded: { type: 'boolean' },
      nextAction: text,
    },
    [
      'commentId',
      'state',
      'priority',
      'rationale',
      'targets',
      'claimOrSection',
      'existingEvidence',
      'evidenceGap',
      'dependencies',
      'confirmationNeeded',
      'nextAction',
    ],
  ),
);
const content = object(
  {
    schemaVersion: { const: 1 },
    goal: text,
    inputs,
    language,
    structure,
    threads,
    atomics,
    relations,
    coverage,
    workboard,
    blockers: list(
      object({ commentId: id, reason: text, nextAction: text }, ['reason', 'nextAction']),
    ),
    nextActions: list(text),
    constraints: list(
      object(
        { instructionId: id, text, sourceIds: list(id), scope: { enum: ['mapping', 'plan'] } },
        ['instructionId', 'text', 'sourceIds'],
      ),
    ),
  },
  [
    'schemaVersion',
    'goal',
    'inputs',
    'language',
    'structure',
    'threads',
    'atomics',
    'relations',
    'coverage',
    'workboard',
    'blockers',
    'nextActions',
  ],
);

export const reviewResponseDecisionSchema = object(
  {
    kind: { enum: ['language', 'coverage', 'plan'] },
    outcome: { enum: ['accepted', 'adjust', 'rejected', 'clarify'] },
    candidate: evidence,
    instructionId: id,
    waitId: id,
    reply: text,
    snapshot: content,
  },
  ['kind', 'outcome', 'candidate', 'instructionId', 'waitId', 'reply', 'snapshot'],
);

/** Only the canonical plan; neither its decision rows nor model output prove user approval. */
export const reviewResponsePlanSchema = {
  ...content,
  properties: { ...content.properties, decisions: list(reviewResponseDecisionSchema) },
  required: [...content.required, 'decisions'],
} as const;

export type ReviewResponsePlan = Value<typeof reviewResponsePlanSchema>;
export type ReviewResponseDecision = Value<typeof reviewResponseDecisionSchema>;
export type ReviewResponseSpan = ReviewResponsePlan['relations'][number]['source'];
