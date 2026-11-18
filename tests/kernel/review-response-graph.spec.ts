import assert from 'node:assert/strict';
import { expect, test } from '@playwright/test';
import { reviewGraphFixture } from '../fixtures/review-response-planning/graph.js';

test('the factory saves the input/language candidate before a real LangGraph interrupt', async () => {
  const fixture = reviewGraphFixture();
  const first = await fixture.step();
  assert.equal(first.kind, 'graph.waiting');
  if (first.kind !== 'graph.waiting') throw Error('Expected language wait');
  expect(first.wait.nodeKey).toBe('language');
  expect(first.evidence.roleResults?.map((item) => item.role)).toEqual(['process', 'report']);
  expect(fixture.calls).toHaveLength(0);
  expect(fixture.process().atomics).toEqual([]);
  const creates = fixture.creates.length;
  const again = await fixture.step();
  expect(again).toEqual(first);
  expect(fixture.creates).toHaveLength(creates);
});

test('actual node inputs reach coverage confirmation then save a complete workboard before plan waiting', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  const coverage = await fixture.step('Accept the languages.');
  assert(coverage.kind === 'graph.waiting');
  expect(coverage.wait.nodeKey).toBe('coverage');
  expect(fixture.process().atomics.map((item) => item.id)).toEqual(['threshold', 'gaps']);
  expect(fixture.process().decisions.map((item) => item.kind)).toEqual(['language']);
  expect(fixture.process().workboard).toEqual([]);
  const sources = fixture.calls.find((call) => call.phase === 'review_response_analysis')?.payload
    .sources as { id: string; data: string }[];
  expect(sources.find((source) => source.id === 'draft')?.data).toBe(
    'Proposed method. No observations exist.',
  );
  const done = await fixture.step('Accept complete coverage.');
  assert(done.kind === 'graph.waiting');
  expect(done.wait.nodeKey).toBe('plan');
  expect(fixture.process().decisions.map((item) => item.kind)).toEqual(['language', 'coverage']);
  expect(fixture.process().workboard.map((item) => [item.commentId, item.state])).toEqual([
    ['threshold', 'explanation-only'],
    ['gaps', 'blocked'],
  ]);
  expect(fixture.creates).toHaveLength(2);
  expect(fixture.calls.filter((call) => call.phase === 'review_response_workboard')).toHaveLength(
    1,
  );
  const report = [...fixture.files.values()].find(
    (file) => file.resource.name === 'review-plan.md',
  );
  expect(report?.text).toContain('Ask for available readings.');
  const accepted = await fixture.step('Accept the complete plan.');
  expect(accepted.kind).toBe('graph.completed');
  expect(fixture.process().decisions.map((item) => item.kind)).toEqual([
    'language',
    'coverage',
    'plan',
  ]);
  const acceptedDecision = fixture.process().decisions.at(-1);
  assert(acceptedDecision);
  expect(
    done.evidence.roleResults?.find((item) => item.role === 'process')?.result.resource,
  ).toMatchObject(acceptedDecision.candidate);
  expect(fixture.calls.filter((call) => call.phase === 'review_response_workboard')).toHaveLength(
    1,
  );
});

test('plan-only revision retains coverage but requires the newly saved candidate and a fresh real reply', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  await fixture.step('Accept the languages.');
  const old = await fixture.step('Accept complete coverage.');
  assert(old.kind === 'graph.waiting');
  const oldEvidence = old.evidence.roleResults?.find((item) => item.role === 'process')?.result
    .resource;
  const unaffected = fixture.process().workboard.find((item) => item.commentId === 'gaps');
  const revised = await fixture.step('Prioritize explanation without new experiments.');
  assert(revised.kind === 'graph.waiting');
  expect(revised.wait.nodeKey).toBe('plan');
  expect(revised.wait.waitId).not.toBe(old.wait.waitId);
  expect(
    revised.evidence.roleResults?.find((item) => item.role === 'process')?.result.resource,
  ).not.toEqual(oldEvidence);
  expect(fixture.process().decisions.map((item) => item.kind)).toEqual(['language', 'coverage']);
  expect(fixture.process().workboard.find((item) => item.commentId === 'threshold')?.priority).toBe(
    'high',
  );
  expect(fixture.process().workboard.find((item) => item.commentId === 'gaps')).toEqual(unaffected);
  expect(fixture.calls.filter((call) => call.phase === 'review_response_atomization')).toHaveLength(
    1,
  );
  const latest = fixture.calls.filter((call) => call.phase === 'review_response_workboard').at(-1);
  expect(JSON.stringify(latest?.payload)).toContain(
    'Prioritize explanation without new experiments.',
  );
  await fixture.step('Continue.');
  await fixture.step('Accept the complete plan.', 'agent');
  expect(fixture.process().decisions.some((item) => item.kind === 'plan')).toBe(false);
  const before = fixture.updates.length;
  const stale = await fixture.step(undefined, undefined, {
    attemptId: 'attempt',
    waitId: old.wait.waitId,
    instructionIds: ['old'],
    value: { instructionId: 'old', messageId: 'old', text: 'Accept the complete plan.' },
  });
  expect(stale.kind).toBe('graph.failed');
  expect(fixture.updates).toHaveLength(before);
  await fixture.step();
  await fixture.step('Accept the complete plan.');
  expect(fixture.process().decisions.at(-1)?.kind).toBe('plan');
});

test('plan acceptance rechecks source authorization and basis before consulting the consumer', async () => {
  for (const fault of ['denied', 'changed'] as const) {
    const fixture = reviewGraphFixture();
    await fixture.step();
    await fixture.step('Accept the languages.');
    await fixture.step('Accept complete coverage.');
    fixture.faults[fault] = 'b';
    const calls = fixture.calls.length;
    const stopped = await fixture.step('Accept the complete plan.');
    assert(stopped.kind === 'graph.waiting');
    expect(stopped.wait.nodeKey).toBe('source');
    expect(fixture.calls).toHaveLength(calls);
    expect(fixture.process().decisions.some((item) => item.kind === 'plan')).toBe(false);
    fixture.faults[fault] = '';
    const restored = await fixture.step('Retry current inputs.');
    assert(restored.kind === 'graph.waiting');
    expect(restored.wait.nodeKey).toBe('plan');
    expect(fixture.process().decisions.filter((item) => item.kind === 'coverage')).toHaveLength(1);
  }
});

test('an empty model workboard cannot be presented for acceptance', async () => {
  const fixture = reviewGraphFixture();
  fixture.faults.emptyWorkboard = true;
  await fixture.step();
  await fixture.step('Accept the languages.');
  const stopped = await fixture.step('Accept complete coverage.');
  assert(stopped.kind === 'graph.waiting');
  expect(stopped.wait.nodeKey).toBe('problem');
  expect(fixture.process().decisions.map((item) => item.kind)).toEqual(['language', 'coverage']);
});

test('mapping adjustments from plan waiting discard the old board and require coverage again', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  await fixture.step('Accept the languages.');
  await fixture.step('Accept complete coverage.');
  const oldCoverage = fixture.process().decisions.find((item) => item.kind === 'coverage');
  const revised = await fixture.step('Explain missing readings first.');
  assert(revised.kind === 'graph.waiting');
  expect(revised.wait.nodeKey).toBe('coverage');
  expect(fixture.process().workboard).toEqual([]);
  expect(fixture.process().decisions.find((item) => item.kind === 'coverage')).toEqual(oldCoverage);
  expect(fixture.calls.filter((call) => call.phase === 'review_response_workboard')).toHaveLength(
    1,
  );
  const again = await fixture.step('Accept complete coverage.');
  assert(again.kind === 'graph.waiting');
  expect(again.wait.nodeKey).toBe('plan');
  expect(fixture.calls.filter((call) => call.phase === 'review_response_workboard')).toHaveLength(
    2,
  );
});

test('exclusion after a saved board removes old plan semantics before regeneration', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  await fixture.step('Accept the languages.');
  await fixture.step('Accept complete coverage.');
  fixture.faults.denied = 'b';
  await fixture.step('Accept the complete plan.');
  const start = fixture.calls.length;
  const narrowed = await fixture.step('Exclude b because access was withdrawn.');
  assert(narrowed.kind === 'graph.waiting');
  expect(narrowed.wait.nodeKey).toBe('language');
  expect(fixture.process().workboard).toEqual([]);
  await fixture.step('Accept the languages.');
  await fixture.step('Accept complete coverage.');
  for (const call of fixture.calls.slice(start)) {
    expect(JSON.stringify([call.payload, call.instructions])).not.toMatch(
      /OLD_INSTRUCTION_17|OLD_GOAL_17|DERIVED_B_17/,
    );
    expect(
      call.materials.some((item) => item.ref.source === 'project' && item.ref.fileId === 'b'),
    ).toBe(false);
  }
  expect(fixture.creates).toHaveLength(2);
  expect(fixture.process().inputs.map((item) => item.id)).toEqual(['draft', 'a']);
});

test('forged approval and oversized workboards never reach plan acceptance waiting', async () => {
  for (const fault of ['forgedWorkboard', 'oversizedWorkboard'] as const) {
    const fixture = reviewGraphFixture();
    fixture.faults[fault] = true;
    await fixture.step();
    await fixture.step('Accept the languages.');
    const stopped = await fixture.step('Accept complete coverage.');
    assert(stopped.kind === 'graph.waiting');
    expect(stopped.wait.nodeKey).toBe(fault === 'forgedWorkboard' ? 'problem' : 'capacity');
    expect(fixture.process().workboard).toEqual([]);
    expect(fixture.process().decisions.map((item) => item.kind)).toEqual(['language', 'coverage']);
  }
});

test('ambiguous and Agent-derived messages do not approve, while adjustments reach the next mapping', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  const agent = await fixture.step('Accept the languages.', 'agent');
  assert(agent.kind === 'graph.waiting');
  expect(agent.wait.nodeKey).toBe('language');
  expect(fixture.calls).toHaveLength(0);
  const ambiguous = await fixture.step('Continue.');
  assert(ambiguous.kind === 'graph.waiting');
  expect(ambiguous.wait.nodeKey).toBe('language');
  expect(fixture.process().decisions).toEqual([]);
  await fixture.step('Accept the languages.');
  const adjusted = await fixture.step('Explain missing readings first.');
  assert(adjusted.kind === 'graph.waiting');
  expect(adjusted.wait.nodeKey).toBe('coverage');
  const latest = fixture.calls
    .filter((call) => call.phase === 'review_response_atomization')
    .at(-1);
  expect(latest?.payload.notes).toContain('Explain missing readings first.');
  expect(
    fixture.process().nextActions.some((text) => text.includes('Explain missing readings first.')),
  ).toBe(true);
  expect(fixture.process().decisions.map((item) => item.kind)).toEqual(['language']);
});

test('scope withdrawal and exclusion remove old body, derived understanding and instructions, keeping the new decision and CAS receipts', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  await fixture.step('Accept the languages.');
  await fixture.step('Explain missing readings first.');
  fixture.faults.denied = 'b';
  const withdrawn = await fixture.step('Accept complete coverage.');
  assert(withdrawn.kind === 'graph.waiting');
  expect(withdrawn.wait.nodeKey).toBe('source');
  expect(fixture.process().decisions.map((item) => item.kind)).toEqual(['language']);
  const before = fixture.calls.length;
  const narrowed = await fixture.step('Exclude b because access was withdrawn.');
  assert(narrowed.kind === 'graph.waiting');
  expect(narrowed.wait.nodeKey).toBe('language');
  await fixture.step('Accept the languages.');
  const subsequent = fixture.calls.slice(before);
  expect(subsequent.some((call) => call.phase === 'review_response_analysis')).toBe(true);
  for (const call of subsequent) {
    expect(JSON.stringify([call.payload, call.instructions])).not.toMatch(
      /OLD_INSTRUCTION_17|OLD_GOAL_17|DERIVED_B_17/,
    );
    expect(
      call.materials.some((source) => source.ref.source === 'project' && source.ref.fileId === 'b'),
    ).toBe(false);
  }
  const mapping = subsequent.find((call) => call.phase === 'review_response_atomization');
  expect(mapping?.payload.notes).toContain('Exclude b because access was withdrawn.');
  expect(mapping?.payload.notes).toContain('Explain missing readings first.');
  expect(fixture.process().inputs.map((item) => item.id)).toEqual(['draft', 'a']);
  expect(fixture.creates).toHaveLength(2);
  expect(fixture.updates.length).toBeGreaterThan(0);
});

test('stale source basis and revocation between nodes stop dependent analysis without rebinding', async () => {
  for (const afterAnalysis of [false, true]) {
    const fixture = reviewGraphFixture();
    await fixture.step();
    if (afterAnalysis) fixture.faults.revokeAfterAnalysis = true;
    else fixture.faults.changed = 'draft';
    const stopped = await fixture.step('Accept the languages.');
    assert(stopped.kind === 'graph.waiting');
    expect(stopped.wait.nodeKey).toBe('source');
    expect(fixture.calls.some((call) => call.phase === 'review_response_atomization')).toBe(false);
    expect(fixture.process().inputs[0]?.resource.basis).toBe('draft-v1');
    if (afterAnalysis) {
      fixture.faults.denied = '';
      const restored = await fixture.step('Retry current inputs.');
      assert(restored.kind === 'graph.waiting');
      expect(restored.wait.nodeKey).toBe('coverage');
      expect(
        fixture.calls.filter((call) => call.phase === 'review_response_analysis'),
      ).toHaveLength(1);
    }
  }
});

test('an opinion changed during reply interpretation cannot receive a coverage acceptance', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  await fixture.step('Accept the languages.');
  const edits = fixture.updates.length;
  fixture.faults.changeDuringDecision = 'b';
  const stopped = await fixture.step('Accept complete coverage.');
  assert(stopped.kind === 'graph.waiting');
  expect(stopped.wait.nodeKey).toBe('source');
  expect(fixture.updates).toHaveLength(edits);
  expect(fixture.process().decisions.map((decision) => decision.kind)).toEqual(['language']);
});

test('capacity overflow preserves an incomplete slice and never reaches atomization', async () => {
  const fixture = reviewGraphFixture();
  fixture.faults.oversizedAnalysis = true;
  await fixture.step();
  const stopped = await fixture.step('Accept the languages.');
  assert(stopped.kind === 'graph.waiting');
  expect(stopped.wait.nodeKey).toBe('capacity');
  expect(fixture.calls.some((call) => call.phase === 'review_response_atomization')).toBe(false);
  expect(fixture.process().atomics).toEqual([]);
});

test('unknown create effects query the original identity before saving the other role', async () => {
  const fixture = reviewGraphFixture();
  fixture.faults.unknownCreate = true;
  const stopped = await fixture.step();
  assert(stopped.kind === 'graph.waiting');
  expect(stopped.wait.nodeKey).toBe('save');
  expect(fixture.creates).toHaveLength(1);
  await fixture.step();
  expect(fixture.creates).toHaveLength(1);
  const recovered = await fixture.step('Retry current inputs.');
  assert(recovered.kind === 'graph.waiting');
  expect(recovered.wait.nodeKey).toBe('language');
  expect(fixture.creates).toHaveLength(2);
  expect(new Set(fixture.creates).size).toBe(2);
  expect(fixture.calls.map((item) => item.phase)).toEqual(['review_response_decision']);
});

test('configured sources must also be authorized host materials and must not be output targets', async () => {
  const missing = reviewGraphFixture();
  missing.initial.graph.materials = [];
  await expect(missing.step()).rejects.toMatchObject({ code: 'permissionDenied' });
  const overwrite = reviewGraphFixture();
  overwrite.initial.graph.config.processTarget = {
    kind: 'update',
    resource: overwrite.initial.graph.materials[0],
  };
  await expect(overwrite.step()).rejects.toMatchObject({ code: 'permissionDenied' });
});

test('model-produced decision fields cannot be smuggled through atomization output', async () => {
  const fixture = reviewGraphFixture();
  fixture.faults.forgedOutput = true;
  await fixture.step();
  const stopped = await fixture.step('Accept the languages.');
  assert(stopped.kind === 'graph.waiting');
  expect(stopped.wait.nodeKey).toBe('problem');
  expect(fixture.process().decisions.map((item) => item.kind)).toEqual(['language']);
  expect(fixture.process().structure.complete).toBe(true);
});

test('a consumed resume survives interruption before projecting the next wait without replay', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  fixture.saver.failProjection = true;
  await expect(fixture.step('Accept the languages.')).rejects.toMatchObject({
    code: 'unavailable',
  });
  const resume = fixture.lastResume();
  assert(resume);
  const before = fixture.updates.length,
    calls = fixture.calls.length;
  const recovered = await fixture.step(undefined, undefined, resume);
  assert(recovered.kind === 'graph.waiting');
  expect(recovered.wait.nodeKey).toBe('coverage');
  expect(fixture.updates).toHaveLength(before);
  expect(fixture.calls).toHaveLength(calls);
});

test('stale wait identity cannot consume a decision or write another candidate', async () => {
  const fixture = reviewGraphFixture();
  const language = await fixture.step();
  assert(language.kind === 'graph.waiting');
  await fixture.step('Accept the languages.');
  const updates = fixture.updates.length;
  const result = await fixture.step(undefined, undefined, {
    attemptId: 'attempt',
    waitId: language.wait.waitId,
    instructionIds: ['stale'],
    value: { instructionId: 'stale', messageId: 'stale', text: 'Accept complete coverage.' },
  });
  assert(result.kind === 'graph.failed');
  expect(result.error.code).toBe('invalidRequest');
  expect(fixture.updates).toHaveLength(updates);
  expect(fixture.process().decisions.map((item) => item.kind)).toEqual(['language']);
});

test('a human edit invalidates the saved candidate and never becomes a new write basis', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  await fixture.step('Accept the languages.');
  const process = [...fixture.files.values()].find(
    (file) =>
      file.resource.ref.source === 'project' &&
      file.resource.ref.fileId === 'output-review-plan.json',
  );
  assert(process);
  process.resource.basis = 'manual-edit';
  process.text = 'Manual text must remain.';
  const before = fixture.updates.length;
  const result = await fixture.step('Accept complete coverage.');
  assert(result.kind === 'graph.waiting');
  expect(result.wait.nodeKey).toBe('source');
  await fixture.step('Retry current inputs.');
  expect(process.text).toBe('Manual text must remain.');
  expect(fixture.updates).toHaveLength(before);
});

test('mixed-source constraints can be explicitly replaced before narrowing the scope', async () => {
  const fixture = reviewGraphFixture();
  await fixture.step();
  await fixture.step('Accept the languages.');
  await fixture.step('Compare A and B jointly.');
  const ambiguous = await fixture.step('Exclude b because access was withdrawn.');
  assert(ambiguous.kind === 'graph.waiting');
  expect(fixture.process().inputs.some((item) => item.id === 'b')).toBe(true);
  await fixture.step('Replace the joint constraint with an A-only explanation.');
  const narrowed = await fixture.step('Exclude b because access was withdrawn.');
  assert(narrowed.kind === 'graph.waiting');
  expect(narrowed.wait.nodeKey).toBe('language');
  expect(fixture.process().inputs.map((item) => item.id)).toEqual(['draft', 'a']);
  expect(
    fixture.process().constraints?.some((item) => item.text === 'Compare A and B jointly.'),
  ).toBe(false);
  expect(
    fixture
      .process()
      .constraints?.some(
        (item) => item.text === 'Replace the joint constraint with an A-only explanation.',
      ),
  ).toBe(true);
});
