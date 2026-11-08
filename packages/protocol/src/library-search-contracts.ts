import type { FromSchema, JSONSchema } from 'json-schema-to-ts';
import { compileContract, OperationError } from './core.js';
import { librarySourceSchema } from './library-source-contracts.js';
import { id, object } from './schema.js';

export const catalogSearchLimits = {
  definitionBytes: 16384,
  nodes: 64,
  groups: 4,
  pageBytes: 524288,
} as const;
const term = { type: 'string', minLength: 1, maxLength: 512 } as const;
const field = <
  const F extends readonly string[],
  const O extends readonly string[],
  const V extends JSONSchema,
>(
  fields: F,
  operators: O,
  value: V,
) =>
  object({ field: { enum: fields }, operator: { enum: operators }, value }, [
    'field',
    'operator',
    'value',
  ]);
const fieldRules = [
  field(['title', 'doi', 'author'], ['contains', 'equals'], term),
  field(['title', 'doi', 'author', 'type', 'issuedYear', 'collectionId'], ['exists'], {
    type: 'boolean',
  }),
  field(['type', 'version'], ['equals'], id),
  field(['issuedYear'], ['equals', 'gte', 'lte'], { type: 'integer', minimum: 1, maximum: 9999 }),
  field(['collectionId'], ['has'], id),
  field(['tag'], ['has'], { type: 'string', minLength: 1, maxLength: 100 }),
  field(['attachmentState'], ['equals'], librarySourceSchema.properties.attachmentState),
  field(['analysisState'], ['equals'], librarySourceSchema.properties.analysisState),
] as const;
const leaf = {
  ...object(
    {
      field: { enum: [...new Set(fieldRules.flatMap((rule) => [...rule.properties.field.enum]))] },
      operator: { enum: ['contains', 'equals', 'exists', 'gte', 'lte', 'has'] },
      value: { anyOf: [id, { type: 'integer', minimum: 1, maximum: 9999 }, { type: 'boolean' }] },
    },
    ['field', 'operator', 'value'],
  ),
  if: { required: ['field'] },
  // biome-ignore lint/suspicious/noThenProperty: JSON Schema conditional keyword.
  then: { anyOf: fieldRules },
} as const;
const group = <const C extends JSONSchema>(child: C) =>
  ({
    ...object(
      {
        ...leaf.properties,
        kind: { enum: ['all', 'any'] },
        conditions: { type: 'array', items: child, minItems: 1, maxItems: 64 },
      },
      [],
    ),
    if: { required: ['kind'] },
    // biome-ignore lint/suspicious/noThenProperty: JSON Schema conditional keyword.
    then: {
      required: ['kind', 'conditions'],
      not: {
        anyOf: [{ required: ['field'] }, { required: ['operator'] }, { required: ['value'] }],
      },
    },
    else: {
      required: ['field', 'operator', 'value'],
      not: { required: ['conditions'] },
      anyOf: fieldRules,
    },
  }) as const;
export const catalogConditionSchema = group(group(group(group(leaf))));
export const catalogSortSchema = object(
  {
    field: { enum: ['title', 'issuedYear', 'createdAt', 'updatedAt'] },
    direction: { enum: ['asc', 'desc'] },
  },
  ['field', 'direction'],
);
export const catalogQuerySchema = object(
  {
    version: { const: 1 },
    quickText: { type: 'string', maxLength: 200 },
    where: catalogConditionSchema,
    sort: catalogSortSchema,
  },
  ['version'],
);
export type CatalogQuery = FromSchema<typeof catalogQuerySchema>;
export type CatalogCondition = FromSchema<typeof catalogConditionSchema>;
export type CatalogSort = FromSchema<typeof catalogSortSchema>;

export const catalogSearchFields = [
  { field: 'title', label: '题名', kind: 'text' },
  { field: 'doi', label: 'DOI', kind: 'text' },
  { field: 'author', label: '作者', kind: 'text' },
  { field: 'issuedYear', label: '可识别发表年', kind: 'year' },
  { field: 'type', label: '文献类型', kind: 'value' },
  { field: 'version', label: '发表版本', kind: 'value' },
  { field: 'collectionId', label: '集合', kind: 'collection' },
  { field: 'tag', label: '标签', kind: 'member' },
  { field: 'attachmentState', label: '附件登记', kind: 'attachment' },
  { field: 'analysisState', label: '分析成果', kind: 'analysis' },
] as const;
export const catalogSearchOperators = [
  { value: 'contains', label: '包含' },
  { value: 'equals', label: '等于' },
  { value: 'gte', label: '不早于' },
  { value: 'lte', label: '不晚于' },
  { value: 'exists', label: '有可用值' },
  { value: 'has', label: '属于／含有' },
] as const;
let validate: ReturnType<typeof compileContract>['params'] | undefined;
export function checkCatalogQuery(value: unknown): asserts value is CatalogQuery {
  let encoded: string;
  try {
    encoded = JSON.stringify(value);
  } catch {
    throw new OperationError('invalidRequest', '查询定义无效。');
  }
  if (!encoded) throw new OperationError('invalidRequest', '查询定义无效。');
  if (new TextEncoder().encode(encoded).length > catalogSearchLimits.definitionBytes)
    throw new OperationError('resourceLimit', '查询定义超过容量。');
  validate ??= compileContract({ params: catalogQuerySchema, result: true }).params;
  if (!validate(value)) throw new OperationError('invalidRequest', '查询条件不符合字段契约。');
  const query = value as CatalogQuery;
  const pending: CatalogCondition[] = query.where ? [query.where] : [];
  let count = 0;
  while (pending.length) {
    const item = pending.pop();
    if (++count > catalogSearchLimits.nodes)
      throw new OperationError('resourceLimit', '查询条件过多。');
    if (item && 'conditions' in item && item.conditions) pending.push(...item.conditions);
    else if (item && typeof item.value === 'string' && !item.value.trim())
      throw new OperationError('invalidRequest', '查询条件不能为空白。');
  }
}
