import { expect, test } from '@playwright/test';
import {
  emptyOrganizationIntent,
  type OrganizationDraft,
  planOrganization,
  restoreOrganization,
  settleOrganization,
} from '../../apps/desktop/src/renderer/src/workbench/library/library-organization.js';

const items = [
  {
    sourceId: 'alpha',
    observedRevision: 4,
    title: 'Alpha',
    tags: ['Keep', 'Remove'],
    collectionIds: ['one'],
  },
  {
    sourceId: 'beta',
    observedRevision: 7,
    title: 'Beta',
    tags: ['different'],
    collectionIds: ['two'],
  },
];
const intent = {
  tags: { add: [' a,b ', 'keep'], remove: ['Remove'] },
  collectionIds: { add: ['two'], remove: ['absent'] },
};

test('organization delta preserves individual members and exact tags', () => {
  const plan = planOrganization('library', 'request', items, intent);
  expect(plan.changes).toEqual([
    {
      sourceId: 'alpha',
      revision: 4,
      tags: ['Keep', ' a,b ', 'keep'],
      collectionIds: ['one', 'two'],
    },
    { sourceId: 'beta', revision: 7, tags: ['different', ' a,b ', 'keep'], collectionIds: ['two'] },
  ]);
  expect(plan.differences).toContainEqual({
    sourceId: 'alpha',
    field: 'tags',
    value: 'Remove',
    before: true,
    after: false,
  });
  expect(
    plan.differences.filter((row) => row.sourceId === 'beta' && row.field === 'collectionIds'),
  ).toEqual([]);
  const unchanged = planOrganization('library', 'request', items, {
    ...emptyOrganizationIntent(),
    collectionIds: { add: ['one', 'one'], remove: [] },
  });
  expect(unchanged.changes[0]).toEqual({ sourceId: 'alpha', revision: 4, collectionIds: ['one'] });
  expect(unchanged.changes[0]).not.toHaveProperty('tags');
});

test('organization intent rejects ambiguity, incomplete bases and request limits', () => {
  for (const invalid of [
    emptyOrganizationIntent(),
    { ...intent, tags: { add: ['same'], remove: ['same'] } },
    { ...intent, tags: { add: ['   '], remove: [] } },
  ])
    expect(() => planOrganization('library', 'request', items, invalid)).toThrow();
  expect(() =>
    planOrganization(
      'library',
      'request',
      [{ sourceId: 'a', observedRevision: 1, title: 'A' }],
      intent,
    ),
  ).toThrow();
  expect(() => planOrganization('library', 'request', items.concat(items), intent)).toThrow();
  const oversized = Array.from({ length: 100 }, (_, i) => ({
    sourceId: `source-${i}`,
    observedRevision: 1,
    title: 'A',
    collectionIds: [],
    tags: Array.from({ length: 100 }, (_, j) => `${i}-${j}-${'长'.repeat(90)}`),
  }));
  expect(() =>
    planOrganization('library', 'request', oversized, {
      ...emptyOrganizationIntent(),
      tags: { add: [], remove: ['none'] },
    }),
  ).toThrow();
});

test('restored pending package and receipts retain original identity and intent', () => {
  const preview = planOrganization('library', 'generation', items, intent).changes;
  const pending = {
    method: 'library.organize' as const,
    input: { libraryId: 'library', requestId: 'request', changes: preview },
  };
  const draft: OrganizationDraft = {
    libraryId: 'library',
    generation: 'generation',
    items,
    intent,
    names: {},
    preview,
    pending,
  };
  expect(restoreOrganization(JSON.stringify(draft), 'library')).toEqual(draft);
  for (const value of [
    '{',
    JSON.stringify({ ...draft, libraryId: 'another' }),
    JSON.stringify({ ...draft, preview: [preview[1]] }),
    JSON.stringify({ ...draft, pending: { ...pending, input: { ...pending.input, changes: [] } } }),
  ])
    expect(() => restoreOrganization(value, 'library')).toThrow();
  const receipt = {
    libraryId: 'library',
    requestId: 'request',
    state: 'committed' as const,
    results: [
      { sourceId: 'alpha', status: 'applied' as const, revision: 5 },
      { sourceId: 'beta', status: 'applied' as const, revision: 8 },
    ],
  };
  expect(settleOrganization(draft, pending, receipt)).toMatchObject({
    receipt,
    pending: undefined,
  });
  expect(
    settleOrganization(
      { ...draft, auditReceipt: { ...receipt, libraryId: 'origin' } },
      pending,
      receipt,
    ).auditReceipt,
  ).toBeUndefined();
  expect(() => settleOrganization(draft, pending, { ...receipt, libraryId: 'origin' })).toThrow();
  expect(() => settleOrganization(draft, pending, { ...receipt, requestId: 'late' })).toThrow();
});
