# 调查依据

## 当前事实与复用选择

- 固定基线及上游普通删除、连同条目删除、恢复和清理依据沿[调查笔记](../../../.scratch/domain-development/research/zotero-collection-removal.md)，已抽查 UI 调用及领域实现。仅静态源码／测试定义证据，未实跑 Zotero。
- `packages/library/src/collections.ts` 是集合创建、精确读取、直接父级分页及条件更正权威；集合记录保留独立修订。
- `packages/library/src/trash.ts` 已有通用生命周期、请求幂等、事务内删除事实与历史、错库保护；当前目标不含集合。`trashObjects` 可作为集合活动状态权威，不必新建删除仓储或增加重复 active 字段。
- 题录 `collectionIds` 无数据库级外键；集合清理必须显式处理当前成员，不能靠删行完成。`catalog.ts`、`organization.ts`、`catalog-query.ts` 分别核对写入、整理撤销和搜索集合条件，须统一消费集合状态。
- 现有 `TrashActions` 已有确认、发前保存请求、只读核查和迟到结果保护；`CollectionNavigation` 将编辑对象独立持久化，集合退出导航后仍能承接原动作。`TrashSection` 已有25项分页及逐对象恢复／清理。
- 原回收、集合编辑、组织、搜索保护、备份测试可复用。新增测试覆盖集合树和成员数据保护，避免重复断言文案或实现结构。

```mermaid
flowchart LR
  Navigation[集合导航及信息更正] --> Client[共同 client 与 broker]
  TrashUI[回收站及持久请求核查] --> Client
  Client --> Collections[CollectionEditor]
  Client --> Trash[LibraryTrash]
  Collections --> DB[(同一 library SQLite)]
  Trash --> DB
  Catalog[题录及组织成员字段] --> DB
```

## 影响方案的未知项与实验

本片采用 SQLite 内有界原子集合树操作，不引入文件删除或后台自动清理。永久清理只移除集合与成员关联，材料仍由原对象拥有；无需扩大平台能力或安装依赖。操作影响和库修订在确认时固定，事务前再次核对，避免子集合或成员在确认后变化时被未确认地扩大处理。

保存搜索对不可用集合的处理沿已有正式契约明确失败，不重写其定义；此次不修改保存搜索身份或引入同名重绑定。完整上游搜索边界和通用撤销历史不属于本片交付。

## 结论与承接

复用共同回收接口并增加集合目标；领域内统一活动集合读取、成员保留及永久清理。产品路径、并发保护、独立备份和双宿主画面由 tasks 验证，不把上述静态分析记为执行结果。
