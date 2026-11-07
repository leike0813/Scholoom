import {
  type OrganizationChange,
  type OrganizationInputs,
  type OrganizationReceipt,
  organizationLimits,
  validateOrganization,
} from '@scholoom/protocol';

export type OrganizationItem = {
  sourceId: string;
  observedRevision: number;
  title: string;
  tags?: string[];
  collectionIds?: string[];
};
export type OrganizationIntent = {
  tags: { add: string[]; remove: string[] };
  collectionIds: { add: string[]; remove: string[] };
};
export type OrganizationPending =
  | { method: 'library.organize'; input: OrganizationInputs['library.organize'] }
  | {
      method: 'library.revertOrganization';
      input: OrganizationInputs['library.revertOrganization'];
    };
export type OrganizationDraft = {
  libraryId: string;
  generation: string;
  items: OrganizationItem[];
  intent: OrganizationIntent;
  names: Record<string, string>;
  entry?:
    | { field: 'tags' | 'collectionIds'; direction: 'add' | 'remove'; text: string }
    | undefined;
  preview?: OrganizationChange[] | undefined;
  pending?: OrganizationPending | undefined;
  receipt?: OrganizationReceipt | undefined;
  actionReceipt?: OrganizationReceipt | undefined;
  auditReceipt?: OrganizationReceipt | undefined;
};
export type OrganizationDifference = {
  sourceId: string;
  field: 'tags' | 'collectionIds';
  value: string;
  before: boolean;
  after: boolean;
};

export const emptyOrganizationIntent = (): OrganizationIntent => ({
  tags: { add: [], remove: [] },
  collectionIds: { add: [], remove: [] },
});
const fields = ['tags', 'collectionIds'] as const;
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

export function planOrganization(
  libraryId: string,
  requestId: string,
  items: readonly OrganizationItem[],
  intent: OrganizationIntent,
): { changes: OrganizationChange[]; differences: OrganizationDifference[] } {
  if (!fields.some((field) => intent[field].add.length || intent[field].remove.length))
    throw new Error('请先指定要添加或移除的集合或标签。');
  for (const field of fields) {
    const { add, remove } = intent[field];
    if (add.some((value) => remove.includes(value)))
      throw new Error('同一集合或标签不能同时添加和移除。');
  }
  const differences: OrganizationDifference[] = [];
  const changes = items.map((item): OrganizationChange => {
    const change: {
      sourceId: string;
      revision: number;
      tags?: string[];
      collectionIds?: string[];
    } = { sourceId: item.sourceId, revision: item.observedRevision };
    for (const field of fields) {
      const { add, remove } = intent[field];
      if (!add.length && !remove.length) continue;
      const before = item[field];
      if (!before) throw new Error('文献组织信息尚未完整读取，请重新读取所选文献。');
      const after = [...new Set([...before.filter((value) => !remove.includes(value)), ...add])];
      change[field] = after;
      for (const value of new Set([...before, ...after])) {
        const was = before.includes(value),
          now = after.includes(value);
        if (was !== now)
          differences.push({ sourceId: item.sourceId, field, value, before: was, after: now });
      }
    }
    return change as OrganizationChange;
  });
  const input = { libraryId, requestId, changes };
  if (!validateOrganization('library.organize', 'params', input))
    throw new Error('整理范围或目标值不符合限制，请核对数量、标签和集合。');
  if (bytes(input) > organizationLimits.requestBytes)
    throw new Error('整理请求过大，请明确缩小范围后开始新一轮。');
  return { changes, differences };
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/** 损坏或异库的包不能被当作空槽覆盖。 */
export function restoreOrganization(
  text: string,
  libraryId: string,
): OrganizationDraft | undefined {
  if (!text) return undefined;
  const invalid = () => new Error('本地整理记录无法恢复，已保留原记录，请核查本地存储。');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalid();
  }
  if (
    !record(value) ||
    value.libraryId !== libraryId ||
    typeof value.generation !== 'string' ||
    !Array.isArray(value.items) ||
    !value.items.length ||
    value.items.length > organizationLimits.changes ||
    !value.items.every(
      (item) =>
        record(item) &&
        typeof item.sourceId === 'string' &&
        typeof item.title === 'string' &&
        Number.isSafeInteger(item.observedRevision) &&
        Number(item.observedRevision) >= 0 &&
        (item.tags === undefined || strings(item.tags)) &&
        (item.collectionIds === undefined || strings(item.collectionIds)),
    ) ||
    !record(value.intent) ||
    !record(value.names) ||
    !Object.values(value.names).every((name) => typeof name === 'string')
  )
    throw invalid();
  if (new Set(value.items.map((item) => item.sourceId)).size !== value.items.length)
    throw invalid();
  for (const field of fields) {
    const intent = value.intent[field];
    if (!record(intent) || !strings(intent.add) || !strings(intent.remove)) throw invalid();
  }
  if (
    value.entry !== undefined &&
    (!record(value.entry) ||
      !['tags', 'collectionIds'].includes(String(value.entry.field)) ||
      !['add', 'remove'].includes(String(value.entry.direction)) ||
      typeof value.entry.text !== 'string')
  )
    throw invalid();
  if (
    value.preview !== undefined &&
    !validateOrganization('library.organize', 'params', {
      libraryId,
      requestId: value.generation,
      changes: value.preview,
    })
  )
    throw invalid();
  if (value.pending !== undefined) {
    const pending = value.pending;
    if (
      !record(pending) ||
      (pending.method !== 'library.organize' && pending.method !== 'library.revertOrganization') ||
      !validateOrganization(pending.method, 'params', pending.input) ||
      !record(pending.input) ||
      pending.input.libraryId !== libraryId ||
      bytes(pending.input) > organizationLimits.requestBytes
    )
      throw invalid();
  }
  for (const field of ['receipt', 'actionReceipt', 'auditReceipt'] as const)
    if (
      value[field] !== undefined &&
      !validateOrganization('library.organize', 'result', value[field])
    )
      throw invalid();
  const draft = value as OrganizationDraft;
  if (draft.preview) {
    const plan = planOrganization(libraryId, draft.generation, draft.items, draft.intent);
    if (JSON.stringify(plan.changes) !== JSON.stringify(draft.preview)) throw invalid();
  }
  if (
    draft.pending?.method === 'library.organize' &&
    JSON.stringify(draft.pending.input.changes) !== JSON.stringify(draft.preview)
  )
    throw invalid();
  if (
    draft.pending?.method === 'library.revertOrganization' &&
    draft.pending.input.editRequestId !== draft.receipt?.requestId
  )
    throw invalid();
  return draft;
}

export function settleOrganization(
  draft: OrganizationDraft,
  request: OrganizationPending,
  receipt: OrganizationReceipt,
): OrganizationDraft {
  if (
    draft.pending?.input.requestId !== request.input.requestId ||
    receipt.requestId !== request.input.requestId ||
    receipt.libraryId !== draft.libraryId
  )
    throw new Error('核查结果与本次整理来源不一致，原请求已保留。');
  const expected =
    request.method === 'library.organize'
      ? request.input.changes.map((item) => item.sourceId)
      : (draft.receipt?.results
          .filter((item) => item.status === 'applied')
          .map((item) => item.sourceId) ?? []);
  if (
    receipt.results.length !== expected.length ||
    new Set(receipt.results.map((item) => item.sourceId)).size !== expected.length ||
    receipt.results.some((item) => !expected.includes(item.sourceId))
  )
    throw new Error('核查结果的文献范围不一致，原请求已保留。');
  return {
    ...draft,
    pending: undefined,
    auditReceipt: undefined,
    ...(request.method === 'library.organize' ? { receipt } : { actionReceipt: receipt }),
  };
}
