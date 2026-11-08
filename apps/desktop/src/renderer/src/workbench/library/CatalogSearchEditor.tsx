import type { LibraryCollection } from '@scholoom/protocol/library';
import {
  type CatalogCondition,
  type CatalogQuery,
  catalogSearchFields,
  catalogSearchLimits,
  catalogSearchOperators,
  checkCatalogQuery,
} from '@scholoom/protocol/library';
import { useId, useState } from 'react';

type Field = (typeof catalogSearchFields)[number]['field'];
type FieldInfo = (typeof catalogSearchFields)[number];
type Operator = (typeof catalogSearchOperators)[number]['value'];
type LeafValue = string | number | boolean;
type CompleteLeaf = { field: Field; operator: Operator; value: LeafValue };
type CompleteGroup = { kind: 'all' | 'any'; conditions: CatalogCondition[] };
type GroupNode = CatalogCondition & { conditions: CatalogCondition[] };

const MAX_DEPTH = catalogSearchLimits.groups;
const MAX_NODES = catalogSearchLimits.nodes;
const sortFields = [
  { value: 'title', label: '题名' },
  { value: 'issuedYear', label: '发表年' },
  { value: 'createdAt', label: '创建时间' },
  { value: 'updatedAt', label: '更新时间' },
] as const;
type SortField = (typeof sortFields)[number]['value'];
const attachmentOptions = [
  { value: 'recorded', label: '已有附件登记' },
  { value: 'unavailable', label: '附件未取得' },
] as const;
const analysisOptions = [
  { value: 'generated', label: '已有分析成果' },
  { value: 'scoreOnly', label: '仅有评分' },
  { value: 'notGenerated', label: '尚未生成' },
] as const;

const isGroup = (condition: CatalogCondition): condition is GroupNode =>
  'conditions' in condition && !!condition.conditions;
const groupKind = (condition: CatalogCondition): 'all' | 'any' =>
  condition.kind === 'any' ? 'any' : 'all';

const fieldInfo = (field: Field): FieldInfo =>
  catalogSearchFields.find((item) => item.field === field) ?? catalogSearchFields[0];

const operatorLabel = (operator: Operator) =>
  catalogSearchOperators.find((item) => item.value === operator)?.label ?? '当前条件需要更正';

const sampleValue = (field: Field, operator: Operator): string | number | boolean => {
  if (operator === 'exists') return true;
  if (field === 'issuedYear') return 2000;
  if (field === 'attachmentState') return 'recorded';
  if (field === 'analysisState') return 'generated';
  return 'value';
};

const accepts = (field: Field, operator: Operator, value: unknown) => {
  try {
    checkCatalogQuery({ version: 1, where: { field, operator, value } });
    return true;
  } catch {
    return false;
  }
};

let supportedOperators: Partial<Record<Field, Operator[]>> | undefined;
const operatorsFor = (field: Field): Operator[] => {
  if (!supportedOperators) {
    supportedOperators = Object.fromEntries(
      catalogSearchFields.map(({ field }) => [
        field,
        catalogSearchOperators
          .filter(({ value }) => accepts(field, value, sampleValue(field, value)))
          .map(({ value }) => value)
          .sort((a, b) => Number(b === 'has') - Number(a === 'has')),
      ]),
    ) as Partial<Record<Field, Operator[]>>;
  }
  return supportedOperators[field] ?? [];
};

const leaf = (field: Field, operator: Operator, value: LeafValue): CompleteLeaf => ({
  field,
  operator,
  value,
});
const isLeafValue = (value: unknown): value is LeafValue =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

const valueFor = (
  field: Field,
  operator: Operator,
  previous: unknown,
  collections: LibraryCollection[],
): LeafValue => {
  if (operator === 'exists') return true;
  if (isLeafValue(previous) && accepts(field, operator, previous)) return previous;
  if (field === 'issuedYear') return '';
  if (field === 'attachmentState') return 'recorded';
  if (field === 'analysisState') return 'generated';
  if (field === 'collectionId') return collections[0]?.id ?? '';
  return typeof previous === 'string' ? previous : '';
};

const newLeaf = (collections: LibraryCollection[]): CompleteLeaf => {
  const field = catalogSearchFields[0].field;
  const operator = operatorsFor(field)[0] ?? 'equals';
  return leaf(field, operator, valueFor(field, operator, '', collections));
};

const newGroup = (collections: LibraryCollection[]): CompleteGroup => ({
  kind: 'all',
  conditions: [newLeaf(collections)],
});

const countNodes = (condition: CatalogCondition): number =>
  isGroup(condition)
    ? 1 + condition.conditions.reduce((count, child) => count + countNodes(child), 0)
    : 1;

interface CatalogSearchEditorProps {
  value: CatalogQuery;
  onChange: (value: CatalogQuery) => void;
  onApply: (value: CatalogQuery) => void;
  collections: LibraryCollection[];
  disabled?: boolean;
  error?: string;
}

function ConditionValue({
  field,
  operator,
  value,
  collections,
  disabled,
  onChange,
}: {
  field: FieldInfo;
  operator: Operator;
  value: LeafValue;
  collections: LibraryCollection[];
  disabled: boolean;
  onChange: (value: LeafValue) => void;
}) {
  if (operator === 'exists')
    return (
      <label>
        要求
        <select
          value={value === false ? 'false' : 'true'}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value === 'true')}
        >
          <option value="true">{field.kind === 'collection' ? '有活动集合' : '有可用值'}</option>
          <option value="false">{field.kind === 'collection' ? '无活动集合' : '没有可用值'}</option>
        </select>
      </label>
    );

  if (field.kind === 'year')
    return (
      <label>
        {field.label}
        <input
          type="number"
          min={1}
          max={9999}
          step={1}
          value={typeof value === 'number' ? value : ''}
          disabled={disabled}
          onChange={(event) =>
            onChange(event.target.value === '' ? '' : Number(event.target.value))
          }
        />
      </label>
    );

  if (field.kind === 'collection') {
    const current = typeof value === 'string' ? value : '';
    const known = collections.some((collection) => collection.id === current);
    return (
      <label>
        {field.label}
        <select
          value={current}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">选择集合</option>
          {current && !known ? <option value={current}>当前集合不可用</option> : null}
          {collections.map((collection) => (
            <option key={collection.id} value={collection.id}>
              {collection.name}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const options =
    field.kind === 'attachment'
      ? attachmentOptions
      : field.kind === 'analysis'
        ? analysisOptions
        : undefined;
  if (options) {
    const current = typeof value === 'string' ? value : '';
    const known = options.some((option) => option.value === current);
    return (
      <label>
        {field.label}
        <select
          value={current}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        >
          {!known ? <option value="">选择状态</option> : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <label>
      {field.label}
      <input
        value={typeof value === 'string' ? value : ''}
        maxLength={field.kind === 'text' ? 512 : field.kind === 'member' ? 100 : 1024}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function ConditionLeaf({
  condition,
  collections,
  disabled,
  onChange,
}: {
  condition: CatalogCondition;
  collections: LibraryCollection[];
  disabled: boolean;
  onChange: (value: CatalogCondition | undefined) => void;
}) {
  const field = fieldInfo(condition.field ?? 'title');
  const operators = operatorsFor(field.field);
  const operator =
    condition.operator && operators.includes(condition.operator)
      ? condition.operator
      : (operators[0] ?? 'equals');
  const value = condition.value ?? '';

  const replace = (next: CompleteLeaf) => onChange(next);
  const changeField = (nextField: Field) => {
    const nextOperator = operatorsFor(nextField)[0] ?? operator;
    const previous = field.kind === fieldInfo(nextField).kind ? value : '';
    replace(
      leaf(nextField, nextOperator, valueFor(nextField, nextOperator, previous, collections)),
    );
  };
  const changeOperator = (nextOperator: Operator) => {
    replace(
      leaf(field.field, nextOperator, valueFor(field.field, nextOperator, value, collections)),
    );
  };

  return (
    <div className="ui-form">
      <label>
        字段
        <select
          value={field.field}
          disabled={disabled}
          onChange={(event) => changeField(event.target.value as Field)}
        >
          {catalogSearchFields.map((item) => (
            <option key={item.field} value={item.field}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        条件
        <select
          value={operator}
          disabled={disabled}
          onChange={(event) => changeOperator(event.target.value as Operator)}
        >
          {operators.map((value) => (
            <option key={value} value={value}>
              {operatorLabel(value)}
            </option>
          ))}
        </select>
      </label>
      <ConditionValue
        field={field}
        operator={operator}
        value={value}
        collections={collections}
        disabled={disabled}
        onChange={(nextValue) => replace(leaf(field.field, operator, nextValue))}
      />
      <div className="ui-actions">
        <button
          type="button"
          className="btn btn-sm"
          disabled={disabled}
          aria-label={`移除${field.label}条件`}
          onClick={() => onChange(undefined)}
        >
          移除条件
        </button>
      </div>
    </div>
  );
}

function ConditionGroup({
  condition,
  depth,
  total,
  collections,
  disabled,
  onChange,
}: {
  condition: GroupNode;
  depth: number;
  total: number;
  collections: LibraryCollection[];
  disabled: boolean;
  onChange: (value: CatalogCondition | undefined) => void;
}) {
  const kind = groupKind(condition);
  const append = (child: CatalogCondition) =>
    onChange({ kind, conditions: [...condition.conditions, child] });
  const replace = (index: number, child: CatalogCondition | undefined) => {
    const conditions = condition.conditions
      .map((item, itemIndex) => (itemIndex === index ? child : item))
      .filter((item): item is CatalogCondition => item !== undefined);
    onChange(conditions.length ? { kind, conditions } : undefined);
  };

  return (
    <fieldset>
      <legend>条件组</legend>
      <div className="ui-form">
        <label>
          组内关系
          <select
            value={kind}
            disabled={disabled}
            onChange={(event) =>
              onChange({
                kind: event.target.value === 'any' ? 'any' : 'all',
                conditions: condition.conditions,
              })
            }
          >
            <option value="all">全部满足</option>
            <option value="any">任一满足</option>
          </select>
        </label>
        {condition.conditions.map((child, index) =>
          isGroup(child) ? (
            <ConditionGroup
              // biome-ignore lint/suspicious/noArrayIndexKey: Conditions have no IDs; these rows have no local state.
              key={`group-${index}`}
              condition={child}
              depth={depth + 1}
              total={total}
              collections={collections}
              disabled={disabled}
              onChange={(next) => replace(index, next)}
            />
          ) : (
            <ConditionLeaf
              // biome-ignore lint/suspicious/noArrayIndexKey: Conditions have no IDs; these rows have no local state.
              key={`leaf-${index}`}
              condition={child}
              collections={collections}
              disabled={disabled}
              onChange={(next) => replace(index, next)}
            />
          ),
        )}
        {!condition.conditions.length ? <p className="empty-hint">这个条件组还没有条件。</p> : null}
        <div className="ui-actions">
          <button
            type="button"
            className="btn btn-sm"
            disabled={disabled || total + 1 > MAX_NODES}
            onClick={() => append(newLeaf(collections))}
          >
            添加条件
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={disabled || depth >= MAX_DEPTH || total + 2 > MAX_NODES}
            onClick={() => append(newGroup(collections))}
          >
            添加条件组
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={disabled}
            onClick={() => onChange(undefined)}
          >
            移除条件组
          </button>
        </div>
      </div>
    </fieldset>
  );
}

export function CatalogSearchEditor({
  value,
  onChange,
  onApply,
  collections,
  disabled = false,
  error,
}: CatalogSearchEditorProps) {
  const errorId = useId();
  const [localError, setLocalError] = useState('');
  const where = value.where;
  const total = where ? countNodes(where) : 0;
  const rootAppendCost = (childNodes: number) =>
    where ? (isGroup(where) ? childNodes : childNodes + 1) : childNodes;
  const change = (next: CatalogQuery) => {
    setLocalError('');
    onChange(next);
  };
  const update = (nextWhere: CatalogCondition | undefined) => {
    const next = { ...value };
    if (nextWhere) next.where = nextWhere;
    else delete next.where;
    change(next);
  };
  const appendAtRoot = (child: CatalogCondition) => {
    if (!where) update(child);
    else if (isGroup(where))
      update({ kind: groupKind(where), conditions: [...where.conditions, child] });
    else update({ kind: 'all', conditions: [where, child] });
  };
  const sort = value.sort ?? { field: 'updatedAt' as const, direction: 'desc' as const };
  const shownError = localError || error;

  return (
    <form
      className="ui-form"
      aria-label="高级检索条件"
      aria-describedby={shownError ? errorId : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        try {
          checkCatalogQuery(value);
        } catch (reason) {
          setLocalError(reason instanceof Error ? reason.message : '查询条件不完整。');
          return;
        }
        setLocalError('');
        onApply(value);
      }}
    >
      <label>
        题名或 DOI
        <input
          value={value.quickText ?? ''}
          maxLength={200}
          disabled={disabled}
          onChange={(event) => change({ ...value, quickText: event.target.value })}
        />
      </label>
      {where ? (
        isGroup(where) ? (
          <ConditionGroup
            condition={where}
            depth={1}
            total={total}
            collections={collections}
            disabled={disabled}
            onChange={update}
          />
        ) : (
          <ConditionLeaf
            condition={where}
            collections={collections}
            disabled={disabled}
            onChange={update}
          />
        )
      ) : (
        <p className="empty-hint">尚未添加高级条件。</p>
      )}

      {!where || !isGroup(where) ? (
        <div className="ui-actions">
          <button
            type="button"
            className="btn btn-sm"
            disabled={disabled || total + rootAppendCost(1) > MAX_NODES}
            onClick={() => appendAtRoot(newLeaf(collections))}
          >
            添加条件
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={disabled || total + rootAppendCost(2) > MAX_NODES}
            onClick={() => appendAtRoot(newGroup(collections))}
          >
            添加条件组
          </button>
        </div>
      ) : null}

      <div className="ui-form">
        <label>
          排序字段
          <select
            value={sort.field}
            disabled={disabled}
            onChange={(event) =>
              change({
                ...value,
                sort: { ...sort, field: event.target.value as SortField },
              })
            }
          >
            {sortFields.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          排序方向
          <select
            value={sort.direction}
            disabled={disabled}
            onChange={(event) =>
              change({
                ...value,
                sort: {
                  ...sort,
                  direction: event.target.value === 'asc' ? 'asc' : 'desc',
                },
              })
            }
          >
            <option value="asc">升序</option>
            <option value="desc">降序</option>
          </select>
        </label>
      </div>

      {shownError ? (
        <p id={errorId} className="business-error" role="alert">
          {shownError}
        </p>
      ) : null}
      <div className="ui-actions">
        <button type="submit" className="btn btn-primary" disabled={disabled}>
          应用查询
        </button>
      </div>
    </form>
  );
}
