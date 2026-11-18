import assert from 'node:assert/strict';
import { expect, test } from '@playwright/test';
import { reusePriorPlan } from '../../apps/kernel/src/research-graphs/review-response/prior-plan.js';
import {
  assessReviewResponsePlan,
  type ReviewResponseDecision,
  type ReviewResponsePlan,
  reviewCommentCoverage,
} from '../../packages/research/dist/node.js';
import { reviewFixture } from '../fixtures/review-response-planning/plan.js';

function at<T>(items: readonly T[], index: number): T {
  const value = items[index];
  assert(value !== undefined);
  return value;
}

function decision(
  plan: ReviewResponsePlan,
  kind: ReviewResponseDecision['kind'],
  outcome: ReviewResponseDecision['outcome'] = 'accepted',
): ReviewResponseDecision {
  const { decisions: _history, ...snapshot } = structuredClone(plan);
  return {
    kind,
    outcome,
    snapshot,
    candidate: {
      ref: { source: 'project', projectId: 'synthetic-project', fileId: 'plan' },
      basis: `saved-${kind}`,
    },
    instructionId: `user-${kind}-${outcome}`,
    waitId: `wait-${kind}`,
    reply: 'I accept the complete candidate.',
  };
}

test('coverage counts source characters, whitespace and duplicate-filtered spans once', () => {
  expect(
    reviewCommentCoverage(
      [{ id: 'comments', text: ' 甲😀乙\n丙丁 ' }],
      [
        { sourceId: 'comments', start: 1, end: 4, role: 'primary' },
        { sourceId: 'comments', start: 3, end: 6, role: 'primary' },
        { sourceId: 'comments', start: 6, end: 8, role: 'duplicate_filtered' },
      ],
    ),
  ).toEqual({
    unit: 'unicode-code-point',
    total: 8,
    covered: 7,
    nonDuplicateCovered: 5,
    percent: 87.5,
    nonDuplicatePercent: 62.5,
    band: 'pass',
  });
});

test('a real source supports split and merged requirements without certifying a decision', () => {
  const fixture = reviewFixture();
  const result = assessReviewResponsePlan(fixture.plan, fixture);
  expect(result.issues).toEqual([]);
  expect(result.accepted).toEqual({ language: false, coverage: false, plan: false });
  expect(result.coverage).toMatchObject({ total: 49, covered: 49, percent: 100 });
});

test('coverage keeps rounded 30/50 diagnostics, zero denominator and Python even ties', () => {
  for (const [count, size, percent, band] of [
    [0, 0, 0, 'not_applicable'],
    [2999, 10000, 29.99, 'hard_fail'],
    [29996, 100000, 30, 'soft_warn'],
    [4999, 10000, 49.99, 'soft_warn'],
    [49996, 100000, 50, 'pass'],
    [1, 32, 3.12, 'hard_fail'],
    [3, 32, 9.38, 'hard_fail'],
  ] as const) {
    expect(
      reviewCommentCoverage(
        [{ id: 's', text: ' '.repeat(size) }],
        [{ sourceId: 's', start: -1, end: count, role: 'primary' }],
      ),
    ).toMatchObject({ percent, band });
  }
});

test('current reads and real excerpts reject stale, unavailable and invented relationships', () => {
  const cases: [string, (fixture: ReturnType<typeof reviewFixture>) => void, string][] = [
    [
      'missing provider',
      (f) => {
        f.reads = [];
      },
      'unavailable',
    ],
    [
      'changed basis',
      (f) => {
        at(f.reads, 1).basis = 'new';
      },
      'contentChanged',
    ],
    [
      'two source versions',
      (f) => {
        f.reads.push({ ...at(f.reads, 1), basis: 'new' });
      },
      'contentChanged',
    ],
    [
      'partial read',
      (f) => {
        at(f.reads, 1).truncated = true;
      },
      'incompleteRead',
    ],
    [
      'invented quote',
      (f) => {
        at(f.plan.relations, 0).source.quote = 'Invented threshold.';
      },
      'invalidSpan',
    ],
    [
      'unknown source',
      (f) => {
        at(f.plan.relations, 0).source.sourceId = 'unknown';
      },
      'invalidSpan',
    ],
    [
      'manuscript masquerading as comment',
      (f) => {
        at(f.plan.threads, 0).source.sourceId = 'draft';
      },
      'invalidSpan',
    ],
    [
      'orphan atomic',
      (f) => {
        f.plan.atomics.push({ id: 'invented', request: 'Do an experiment.' });
      },
      'invalidRelation',
    ],
    [
      'orphan thread',
      (f) => {
        f.plan.relations = f.plan.relations.filter((r) => r.threadId !== 'b1');
      },
      'invalidRelation',
    ],
    [
      'cross-source duplicate excerpt',
      (f) => {
        at(f.plan.threads, 0).additionalSources = [
          {
            sourceId: 'b',
            start: 0,
            end: 18,
            quote: 'Explain threshold.',
            role: 'duplicate_filtered',
          },
        ];
      },
      'invalidRelation',
    ],
    [
      'blank reason',
      (f) => {
        at(f.plan.relations, 0).reason = '   ';
      },
      'invalidPlan',
    ],
    [
      'duplicate atomic',
      (f) => {
        f.plan.atomics.push({ ...at(f.plan.atomics, 0) });
      },
      'duplicateId',
    ],
    [
      'structure missing',
      (f) => {
        f.plan.structure.complete = false;
      },
      'incompleteStructure',
    ],
  ];
  for (const [name, mutate, code] of cases) {
    const fixture = reviewFixture();
    mutate(fixture);
    const result = assessReviewResponsePlan(fixture.plan, fixture);
    expect(result.issues, name).toContainEqual(expect.objectContaining({ code }));
    expect(result.accepted, name).toEqual({ language: false, coverage: false, plan: false });
  }
});

test('Unicode quotes produce current UTF16 locations across lines and reject lone surrogates', () => {
  const fixture = reviewFixture();
  at(fixture.reads, 1).data = '甲😀\n意见';
  at(fixture.reads, 1).size = 6;
  fixture.plan.threads = [
    {
      id: 'a1',
      reviewer: 'A',
      label: '1',
      originalText: '😀\n意见',
      source: { sourceId: 'a', start: 1, end: 5, quote: '😀\n意见', role: 'primary' },
    },
  ];
  fixture.plan.atomics = [{ id: 'one', request: 'Explain the issue.' }];
  fixture.plan.relations = [
    {
      threadId: 'a1',
      commentId: 'one',
      reason: 'Full request.',
      source: { ...at(fixture.plan.threads, 0).source },
    },
  ];
  const result = assessReviewResponsePlan(fixture.plan, fixture);
  expect(result.issues).toEqual([]);
  expect(result.locations).toContainEqual({
    path: 'threads.0.source',
    sourceId: 'a',
    start: 1,
    end: 6,
    unit: 'utf16',
  });
  for (const text of ['\ud800', '\udc00', 'ok\ud800x']) {
    at(fixture.reads, 1).data = text;
    at(fixture.reads, 1).size = text.length;
    expect(assessReviewResponsePlan(fixture.plan, fixture).issues).toContainEqual(
      expect.objectContaining({ code: 'invalidUnicode' }),
    );
  }
});

test('decision rows need host user receipts and apply only to their frozen scope', () => {
  const fixture = reviewFixture();
  fixture.plan.decisions.push(
    decision(fixture.plan, 'language'),
    decision(fixture.plan, 'coverage'),
  );
  const decisionReceipts = fixture.plan.decisions.map((decision) => ({
    decision: structuredClone(decision),
    origin: 'user' as const,
  }));
  expect(assessReviewResponsePlan(fixture.plan, fixture).accepted.coverage).toBe(false);
  expect(assessReviewResponsePlan(fixture.plan, { ...fixture, decisionReceipts }).accepted).toEqual(
    { language: true, coverage: true, plan: false },
  );
  expect(
    assessReviewResponsePlan(fixture.plan, {
      ...fixture,
      decisionReceipts: decisionReceipts.map((receipt) => ({ ...receipt, origin: 'agent' })),
    }).accepted.coverage,
  ).toBe(false);
  fixture.plan.workboard = fixture.plan.atomics.map((atomic) => ({
    commentId: atomic.id,
    state: 'blocked',
    priority: 'normal',
    rationale: 'No observations.',
    targets: ['methods'],
    claimOrSection: 'methods',
    existingEvidence: [],
    evidenceGap: 'No observations.',
    dependencies: [],
    confirmationNeeded: true,
    nextAction: 'Request materials.',
  }));
  fixture.plan.nextActions = ['Review the full plan.'];
  expect(
    assessReviewResponsePlan(fixture.plan, { ...fixture, decisionReceipts }).accepted.coverage,
  ).toBe(true);
  const acceptedPlan = decision(fixture.plan, 'plan');
  fixture.plan.decisions.push(acceptedPlan);
  decisionReceipts.push({ decision: structuredClone(acceptedPlan), origin: 'user' });
  expect(
    assessReviewResponsePlan(fixture.plan, { ...fixture, decisionReceipts }).accepted.plan,
  ).toBe(true);
  at(fixture.plan.workboard, 0).nextAction = 'Ask for threshold rationale first.';
  const changed = assessReviewResponsePlan(fixture.plan, { ...fixture, decisionReceipts });
  expect(changed.accepted).toEqual({ language: true, coverage: true, plan: false });
  fixture.plan.constraints = [
    { instructionId: 'priority', text: 'Explain first.', sourceIds: ['a'], scope: 'plan' },
  ];
  expect(assessReviewResponsePlan(fixture.plan, { ...fixture, decisionReceipts }).accepted).toEqual(
    { language: true, coverage: true, plan: false },
  );
  at(fixture.plan.constraints, 0).scope = 'mapping';
  expect(
    assessReviewResponsePlan(fixture.plan, { ...fixture, decisionReceipts }).accepted.coverage,
  ).toBe(false);
  fixture.plan.constraints = [];
  expect(changed.decisions.at(-1)?.status).toBe('historical');
  at(fixture.plan.decisions, 0).candidate.ref.projectId = 'other-project';
  at(decisionReceipts, 0).decision = structuredClone(at(fixture.plan.decisions, 0));
  expect(
    assessReviewResponsePlan(fixture.plan, { ...fixture, decisionReceipts }).accepted.language,
  ).toBe(false);
});

test('a workboard preserves local missing evidence and rejects dangling or cyclic plans', () => {
  const fixture = reviewFixture();
  fixture.plan.workboard = fixture.plan.atomics.map((atomic) => ({
    commentId: atomic.id,
    state: atomic.id === 'threshold' ? 'explanation-only' : 'blocked',
    priority: 'normal',
    rationale: 'Plan only the available explanation.',
    targets: ['methods'],
    claimOrSection: 'methods',
    existingEvidence: [],
    evidenceGap: 'No observations.',
    dependencies: [],
    confirmationNeeded: true,
    nextAction: 'Ask the user for evidence.',
  }));
  expect(assessReviewResponsePlan(fixture.plan, fixture).issues).toEqual([]);
  at(fixture.plan.workboard, 0).claimOrSection = 'nonexistent-claim';
  expect(assessReviewResponsePlan(fixture.plan, fixture).issues).toContainEqual(
    expect.objectContaining({ code: 'incompleteWorkboard' }),
  );
  at(fixture.plan.workboard, 0).claimOrSection = 'methods';
  at(fixture.plan.workboard, 0).dependencies = ['gaps'];
  at(fixture.plan.workboard, 1).dependencies = ['threshold'];
  expect(assessReviewResponsePlan(fixture.plan, fixture).issues).toContainEqual(
    expect.objectContaining({ code: 'invalidDependency' }),
  );
  at(fixture.plan.workboard, 1).dependencies = ['missing'];
  expect(assessReviewResponsePlan(fixture.plan, fixture).issues).toContainEqual(
    expect.objectContaining({ code: 'invalidDependency' }),
  );
  fixture.plan.workboard.pop();
  expect(assessReviewResponsePlan(fixture.plan, fixture).issues).toContainEqual(
    expect.objectContaining({ code: 'incompleteWorkboard' }),
  );
  const forged = {
    ...fixture.plan,
    workboard: [{ ...fixture.plan.workboard[0], state: 'completed' }],
  };
  expect(assessReviewResponsePlan(forged, fixture).issues).toContainEqual(
    expect.objectContaining({ code: 'invalidPlan' }),
  );
});

test('replacing a supplement invalidates its evidence and dependencies without rebuilding the review', () => {
  const { plan, reads } = reviewFixture();
  const old = {
    id: 'supplement',
    kind: 'supplement' as const,
    resource: {
      ref: { source: 'project' as const, projectId: 'synthetic-project', fileId: 'supplement' },
      basis: 'old',
    },
  };
  plan.inputs.push(old);
  plan.workboard = plan.atomics.map(({ id }) => ({
    commentId: id,
    state: 'planned',
    priority: 'normal',
    rationale: 'Old evidence was available.',
    targets: ['methods'],
    claimOrSection: 'proposal',
    existingEvidence:
      id === 'gaps' ? [{ sourceId: old.id, start: 0, end: 3, quote: 'old', role: 'primary' }] : [],
    evidenceGap: 'Check the source at acceptance.',
    dependencies: id === 'threshold' ? ['gaps'] : [],
    confirmationNeeded: true,
    nextAction: 'Confirm the plan.',
  }));
  const current = structuredClone(plan);
  current.workboard = [];
  const replacement = { ...old.resource, basis: 'new' };
  current.inputs = current.inputs.map((source) =>
    source.id === old.id ? { ...source, resource: replacement } : source,
  );
  const result = reusePriorPlan(plan, current, [
    ...reads,
    { ...replacement, data: 'new', unit: 'utf16', size: 3, offset: 0, truncated: false },
  ]);
  expect(result.plan.atomics).toEqual(plan.atomics);
  expect(result.plan.relations).toEqual(plan.relations);
  expect(result.plan.workboard).toMatchObject([
    { commentId: 'threshold', state: 'blocked' },
    { commentId: 'gaps', state: 'blocked', existingEvidence: [] },
  ]);
});

test('malformed candidates, source IDs, Unicode and capacity never become empty success', () => {
  const fixture = reviewFixture();
  const circular: { self?: unknown } = {};
  circular.self = circular;
  for (const value of [undefined, null, {}, circular, { ...fixture.plan, schemaVersion: 2 }])
    expect(assessReviewResponsePlan(value, fixture).issues).toContainEqual(
      expect.objectContaining({ code: 'invalidPlan' }),
    );
  fixture.plan.goal = 'x'.repeat(262144);
  expect(assessReviewResponsePlan(fixture.plan, fixture).issues).toContainEqual(
    expect.objectContaining({ code: 'tooLarge' }),
  );
  fixture.plan.goal = '\ud800';
  expect(assessReviewResponsePlan(fixture.plan, fixture).issues).toContainEqual(
    expect.objectContaining({ code: 'invalidUnicode' }),
  );
  expect(() =>
    reviewCommentCoverage([], [{ sourceId: 'missing', start: 0, end: 1, role: 'primary' }]),
  ).toThrow();
  expect(() => reviewCommentCoverage([{ id: 'a', text: '\udc00' }], [])).toThrow();
});

test('domain coverage uses raw-thread spans, including same-source duplicate-filtered positions', () => {
  const fixture = reviewFixture();
  at(fixture.reads, 1).data = 'Explain threshold.\nExplain threshold.';
  at(fixture.reads, 1).size = at(fixture.reads, 1).data.length;
  fixture.plan.threads = [
    {
      ...at(fixture.plan.threads, 0),
      originalText: 'Explain threshold.',
      source: { sourceId: 'a', start: 0, end: 18, quote: 'Explain threshold.', role: 'primary' },
      additionalSources: [
        {
          sourceId: 'a',
          start: 19,
          end: 37,
          quote: 'Explain threshold.',
          role: 'duplicate_filtered',
        },
      ],
    },
  ];
  fixture.plan.atomics = [at(fixture.plan.atomics, 0)];
  fixture.plan.relations = [
    at(fixture.plan.relations, 0),
    {
      ...at(fixture.plan.relations, 0),
      reason: 'Retain the repeated source relation.',
      source: {
        sourceId: 'a',
        start: 19,
        end: 37,
        quote: 'Explain threshold.',
        role: 'duplicate_filtered',
      },
    },
  ];
  fixture.plan.coverage = {
    semanticReviewed: false,
    findings: ['Missing-readings request is not mapped.'],
    exclusions: [],
  };
  const result = assessReviewResponsePlan(fixture.plan, fixture);
  expect(result.issues).toEqual([]);
  expect(result.coverage).toMatchObject({
    total: 55,
    covered: 36,
    nonDuplicateCovered: 18,
    percent: 65.45,
    nonDuplicatePercent: 32.73,
  });
  expect(result.accepted.coverage).toBe(false);
});

test('low character coverage can accompany a confirmed semantic mapping, without a hard gate', () => {
  const fixture = reviewFixture();
  at(fixture.reads, 1).data = `${'Journal header '.repeat(30)}${at(fixture.reads, 1).data}`;
  at(fixture.reads, 1).size = at(fixture.reads, 1).data.length;
  at(fixture.plan.threads, 0).source.start += 450;
  at(fixture.plan.threads, 0).source.end += 450;
  fixture.plan.relations
    .filter((relation) => relation.source.sourceId === 'a')
    .forEach((relation) => {
      relation.source.start += 450;
      relation.source.end += 450;
    });
  fixture.plan.coverage.exclusions = [
    {
      reason: 'Repeated journal header, not a reviewer request.',
      source: {
        sourceId: 'a',
        start: 0,
        end: 450,
        quote: 'Journal header '.repeat(30),
        role: 'supporting',
      },
    },
  ];
  fixture.plan.decisions = [decision(fixture.plan, 'language'), decision(fixture.plan, 'coverage')];
  const result = assessReviewResponsePlan(fixture.plan, {
    ...fixture,
    decisionReceipts: fixture.plan.decisions.map((decision) => ({ decision, origin: 'user' })),
  });
  expect(result.issues).toEqual([]);
  expect(result.coverage).toMatchObject({
    total: 499,
    covered: 49,
    percent: 9.82,
    band: 'hard_fail',
  });
  expect(result.accepted.coverage).toBe(true);
  fixture.plan.goal = '研'.repeat(90000);
  expect(assessReviewResponsePlan(fixture.plan, fixture).issues).toEqual([]);
});

test('reordering or removing JSON history cannot resurrect a conflicting user acceptance', () => {
  const fixture = reviewFixture();
  const language = decision(fixture.plan, 'language');
  const accept = decision(fixture.plan, 'coverage');
  const reject = decision(fixture.plan, 'coverage', 'rejected');
  const decisionReceipts = [language, accept, reject].map((decision) => ({
    decision,
    origin: 'user' as const,
  }));
  for (const history of [
    [language, accept, reject],
    [language, reject, accept],
    [language, accept],
  ]) {
    fixture.plan.decisions = history;
    expect(
      assessReviewResponsePlan(fixture.plan, { ...fixture, decisionReceipts }).accepted.coverage,
    ).toBe(false);
  }
});

test('language confirmation precedes manuscript understanding and planning errors affect only the plan', () => {
  const fixture = reviewFixture();
  fixture.plan.structure.complete = false;
  fixture.plan.structure.sections = [];
  fixture.plan.threads = [];
  fixture.plan.atomics = [];
  fixture.plan.relations = [];
  fixture.plan.decisions = [decision(fixture.plan, 'language')];
  const result = assessReviewResponsePlan(fixture.plan, {
    ...fixture,
    decisionReceipts: [{ decision: at(fixture.plan.decisions, 0), origin: 'user' }],
  });
  expect(result.issues).toContainEqual(expect.objectContaining({ code: 'incompleteStructure' }));
  expect(result.accepted).toEqual({ language: true, coverage: false, plan: false });
});
