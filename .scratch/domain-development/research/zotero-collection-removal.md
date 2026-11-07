# Zotero 集合删除、回收与恢复行为调查

调查日期：2026-11-08。范围是集合生命周期与成员关系，不涉及同步、群组及完整 Zotero 功能清单。

## 基线与方法

项目的文献库方向已在[领域职责决定](../issues/02-literature-knowledge-scope.md#首步完整个人桌面文献管理)确认：按固定 Zotero 基线核对功能和操作行为，界面结合现有工作台布局。此次不将上游已有行为重新交给用户选择。

固定基线来自 [versions.json](../../../apps/zotero-host/resources/versions.json)：Zotero **10.0.5**，源码提交 **ca61760225d25191d0c65acbfd0c4f12a172d263**。以下源码和测试链接均固定到该提交；官方支持页作为用户操作说明，不能替代固定版本源码。支持页标注最后更新为 2025-07-29，集合回收等细节须另外核对源码。

方法：阅读官方文档、固定提交的 UI 入口、领域实现及测试定义。没有运行 Zotero GUI 或上游测试，没有访问用户文献库。测试定义只是上游预期证据，不记为实跑通过。

## 已核实的行为

| 操作 | 集合与子集合 | 条目及其他集合关系 |
| --- | --- | --- |
| 从集合移除条目 | 集合保持 | 只解除当前集合的成员关系；库条目及其他集合归属保留。 |
| 删除集合 | 所选集合及其后代集合进入回收站 | 不回收成员条目；条目仍可从库及其他有效集合访问。 |
| 删除集合及条目 | 同样回收集合树 | 同时回收该树中的成员条目；不会因条目也属于其他集合而跳过。 |
| 从回收站恢复集合 | 恢复原集合，UI 同时恢复其后代集合 | 原有成员归属重新可见；仅恢复集合不会自动恢复被另行回收的成员条目。 |
| 永久删除集合 | 彻底删除集合及后代集合 | 清除这些集合的成员关联；普通集合清理本身不删除成员条目。 |

前三项操作区别见[官方集合与标签说明](https://www.zotero.org/support/collections_and_tags#deleting_collections)及[从集合移除条目](https://www.zotero.org/support/collections_and_tags#removing_items_from_a_collection)。回收、恢复及永久清理细节见下面的固定源码。

### 产品删除入口确实使用回收

- [`zoteroPane.js:2702–2797`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/zoteroPane.js#L2702-L2797)：`deleteSelectedCollection(deleteItems)` 区分普通删除和连同条目删除，展示对应确认后调用 `collectionsView.deleteSelection(deleteItems)`。
- [`zoteroPane.js:3785–3796`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/zoteroPane.js#L3785-L3796)：两个菜单命令分别不传参数和传入 `true`。
- [`collectionTree.jsx:1330–1364`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/collectionTree.jsx#L1330-L1364)：选中集合设置 `deleted = true`，再 `save({ deleteItems, undoAction, undoActionArgs })`，不是直接 `erase()`。

因此不能把普通“删除集合”实现为立即清除集合行、解除全部成员关系，或要求先清空子集合。

### 回收保留身份、层级与成员关系

- [`collection.js:348–358`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/collection.js#L348-L358)：保存删除状态时调用 `trash()`，恢复时删除 `deletedCollections` 标记。
- [`collection.js:601–685`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/collection.js#L601-L685)：收集后代集合并写入删除标记，保留集合及成员记录；仅 `deleteItems` 为真时对后代条目执行回收。这里没有“仅回收不属于其他集合的条目”的条件。
- [`item.js:4903–4920`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/item.js#L4903-L4920)：`getCollections()` 默认过滤已回收集合，`includeTrashed` 才返回包含它们的完整归属。
- [`collectionTest.js:80–121`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/collectionTest.js#L80-L121)：定义了整棵集合树回收、普通归属隐藏、完整归属保留和恢复后归属重新可见的预期。

例：条目 P 同时属于 A 的子集合 A1 和集合 B。普通删除 A 后，A、A1 被回收，P 仍在库和 B 中；P 与 A1 的关系保留用于恢复。选择“删除集合及条目”则 P 本身也被回收，不能继续作为 B 中的正常条目显示。

### 恢复集合与恢复条目是不同动作

[`zoteroPane.js:2835–2907`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/zoteroPane.js#L2835-L2907) 的回收站恢复入口：选择集合时收集其后代集合，将所选集合及后代的 `deleted` 设为 `false`。集合分支不把成员条目加入恢复列表，因此不能承诺“恢复集合就恢复曾连同删除的全部条目”。

该结论描述此入口的行为；单独选择子集合、祖先已被永久清理等边界的完整 UI 呈现未实跑确认，不自行补充推断。

### 永久清理才移除成员关联

[`collection.js:688–744`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/collection.js#L688-L744) 的 `_eraseData()` 才删除整棵集合树的 `collectionItems` 和 `collections`，并更新条目缓存。

[`collectionTest.js:16–63`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/collectionTest.js#L16-L63) 与 [`123–136`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/collectionTest.js#L123-L136) 分别定义普通清理保留条目、显式 `deleteItems` 回收条目，以及永久移除集合归属的预期。不可把内部支持的 `eraseTx({ deleteItems: true })` 当作普通菜单实际调用路径。

### 撤销机制已有接线

删除 UI 保存时传入 undo action；`collection.js` 的 `trash()` 为尚未回收的后代集合记录删除状态变化；恢复入口也 stage undo action。可确认集合回收／恢复接入了上游撤销机制，不能据此次静态阅读承诺所有操作均可撤销、撤销历史跨重启保留，或永久清理可撤销。

## 对 Scholoom 下一阶段的影响

下一片应按“集合回收与恢复”细化，而非无条件物理删除集合：

1. 普通删除按集合树回收，保持身份、层级和成员关联；正常导航、选父、成员组织等入口排除已回收集合。
2. 复用现有库回收、恢复、永久清理与请求核查机制，接入集合对象；恢复后原归属可见，永久清理才清除集合关联。
3. “从集合移除条目”“删除集合”“删除集合及条目”按上述不同效果设计；若拆成多个实施片，在所属规格明确已交付范围，不把缺项改成自定行为。
4. UI 按现有工作台重呈现这些操作，GUI 与 Agent 共用文献域权威；本轮不据此实施同步、群组或全局快捷键。

当前代码尚无集合删除入口；集合编辑、成员组织及回收能力分别已有基础，见 [collections.ts](../../../packages/library/src/collections.ts)、[organization.ts](../../../packages/library/src/organization.ts) 与 [trash.ts](../../../packages/library/src/trash.ts)。成员关系存于题录数据，不能靠删除集合行自动得到正确效果。

Scholoom 已确认的[题录库规格](../../../openspec/specs/literature-catalog/spec.md)还要求保存搜索引用的集合缺失时明确报告条件不可用，并保留原搜索定义。后续需区分集合已回收与已永久清理，核对该契约和上游行为；本次未调查 Zotero 保存搜索在这些边界的完整行为，不声称已确认一致或冲突。

本笔记保存上游静态调查依据；Scholoom 的实施范围、保护规则和实际验证见[集合生命周期变更](../../../openspec/changes/archive/2026-11-08-add-library-collection-lifecycle/delivery.md)，不将本笔记当作上游 GUI 实跑证据。
