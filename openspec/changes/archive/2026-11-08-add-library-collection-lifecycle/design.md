# 实施设计

## 变更总览

```mermaid
flowchart LR
  Editor[集合对象操作区] --> Actions[共同 TrashActions]
  TrashUI[既有回收站] --> Actions
  Actions --> Contract[protocol changeTrash 与原请求查询]
  Contract --> Lifecycle[LibraryTrash 集合树事务]
  Lifecycle --> DB[(集合、题录、删除记录及回执)]
  State[共同集合状态与成员投影] --> DB
  Readers[集合编辑、题录、组织、搜索] --> State
```

## 复用及职责

沿 `codebase-design` 将集合生命周期放在原 LibraryTrash 的窄接口后，调用方只提交目标、动作及观测依据。树遍历、条目影响、成员清理和删除事实留在 library；GUI 不遍历树或分条模拟删除。正常读取与成员保护抽为私有集合状态模块，使编辑、搜索、组织和题录共享同一事实源。

复用现有 `trashObjects` 表作为生命周期权威，collection JSON 保存名称、父关系和单调修订。不额外增加 active 字段或第二份回收仓储，无物理 schema 迁移。全部变化随原 SQLite 备份保存。

## 契约与事务

- `packages/protocol/src/library-trash.ts`：target 增加 collection，`changeTrash` 为集合增加确认时 `expectedLibraryRevision`，`deleteItems` 仅允许集合 trash 动作；其他目标保持原行为。既有库状态和集合读取取得确认依据，无新增查询端口。
- `packages/library/src/trash.ts`：集合分支在同一短事务核库身份、read/write、集合修订及库修订；有界递归集合树，回收／恢复保记录，purge清除集合及当前成员关联。写入前核完整范围、修订上限与状态，失败整体回滚；每个实际变更对象保存历史，根请求保存原结果。
- 恢复前逐级核对活动祖先，祖先仍回收时明确要求先恢复祖先；清理预核全部后代均回收，拒绝异常活动后代，避免删除已恢复成果。连同条目回收从完整树取得成员，不遗漏先前已回收的子集合成员。
- 普通回收保留题录成员存储；活动成员投影变化时推进受影响题录修订，阻止旧草稿在恢复前后误删成员。`deleteItems` 只回收活动成员条目，复用既有 source 的 active、修订及删除事实，材料仍由原条目拥有。恢复集合仅恢复集合；回收条目后其附件／笔记等沿原父对象规则不可读。
- 集合树最多1000个集合，本次涉及成员题录最多1000条；命中超限明确 resourceLimit，不自动拆分。只需回收集合的操作不读取成员正文；purge只查询／修改题录关系，不读取附件文件。
- 永久集合清理完全在 SQLite 内完成，直接提交 purged，不产生无实际异步清理的 pending；旧请求核查不再次执行。旧条目历史与组织记录是历史事实，不能覆盖当前修订或重建被清理集合。

## 成员与消费者

新增 `packages/library/src/collection-state.ts`，统一活动集合 SQL、精确读取、活动成员投影和隐藏归属合并。题录普通读取仅投影活动集合；写入活动集合成员时合并仍在回收站的原关系，防止更正题名／标签时丢失隐藏成员。

修改 `collections.ts` 排除回收集合并拒绝已删除父项；`catalog.ts`／`catalog-query.ts` 复用共同读取／投影；`organization.ts` 使用相同合并规则，整理撤销仍核完整原修订及恢复目标的活动状态。保存搜索定义不改，执行遇不可用集合明确 objectDeleted／notFound，恢复原集合后仍按原身份工作。

## 文件与界面

- 修改 `TrashActions.tsx`：集合说明、确认时冻结库修订、普通与连同条目回收选择，继续复用发前持久化、未知查询和迟到结果保护；集合确认复用共享 Dialog 包住 ConfirmAction，避免导航窄列及滚动裁切。
- 修改 `CollectionDetailsEditor.tsx`／必要 `CollectionNavigation.tsx`：集合对象操作区接入生命周期，编辑对象独立于导航列表保留，因此删除响应未知后仍有核查入口。
- 修改 `TrashSection.tsx`：集合类型标记及共同恢复／清理按钮；沿原25项分页和历史。
- 更新 `docs/ui-design/README.md` 中集合／回收所属段落及 `docs/development.md` 的生命周期入口，不另建重复设计规范。
- 继续使用共同按钮、ConfirmAction、语义 token 和三区布局，不新增依赖或单独业务工作台。

## 验证与交付

扩原内核生命周期测试或新增同组集合用例，核普通回收、多重归属、隐藏关系编辑、恢复、清理、过期／撤权／错库、同请求幂等、备份及组织／搜索保护。预期来自固定上游与本 delta，不按实现自身生成预期。

复用 `tests/ui/library-trash.spec.ts` 及其静态产品双宿主夹具，添加集合树正常路径及响应丢失后核查，检查草稿和实际持久结果。相关类型、架构、构建通过后冻结产物，再跑 Browser／真实 Electron；记录浅深主题和窄空间画面。主 Agent 负责跨模块数据保护审查及最终验收，辅助 implementer 仅拥有 UI 和其测试，不修改核心生命周期。
