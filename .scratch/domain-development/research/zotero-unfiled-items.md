# Zotero 未分类条目行为调查

2026-11-08，沿[文献库复刻方向](../issues/02-literature-knowledge-scope.md#answer)核对下一片导航。固定基线为 Zotero 10.0.5，提交 `ca61760225d25191d0c65acbfd0c4f12a172d263`，与项目 `apps/zotero-host/resources/versions.json` 一致。

## 已核依据

| 来源 | 结论与证据等级 |
| --- | --- |
| [官方集合说明](https://www.zotero.org/support/collections_and_tags#unfiled_items) | Unfiled Items 用于找到不属于任何集合的条目。此为支持文档说明，细边界以下列固定源码为准。 |
| [search.js:1272–1301](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/search.js#L1272-L1301) | 查询默认排除已回收条目及其子项；unfiled 进一步排除属于非回收集合的条目、子附件、子笔记、所有批注及 My Publications 条目。判据是没有活动集合归属，不是持久集合关系为空。 |
| [searchTest.js:1725–1756](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/searchTest.js#L1725-L1756) | 测试定义明确要求排除 My Publications，且条目只属于已回收集合时进入未分类结果。本次仅阅读测试定义，未运行上游测试。 |
| [collectionTreeRow.js:409–424](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/collectionTreeRow.js#L409-L424) | 视图可复用 Zotero.Search；未分类不需要另存一组成员。该对象的身份与普通集合分别表达。 |

主线通过 GitHub 固定提交树核对实际文件位置，并直接读取上述源码；首次尝试少了 `data/` 或 `xpcom/` 的两个路径返回404，随后使用树中真实路径取得源码。没有将404解释为功能缺失。必要源码暂存于 `/home/joshua/.cache/scholoom-unfiled-20261108/`，只是静态调查依据，不是产品依赖。

源码没有将所有笔记和附件都排除：没有父项的笔记／附件也可成为上游未分类条目。本项目目前把它们与题录分别查询，因此题录首片只能称“未分类题录”，不能称完整 Zotero 未分类条目已复刻。此结论来自固定查询排除条件，不是 Zotero GUI 实跑。

## 对 Scholoom 的取舍

1. 按“无活动集合归属”查询活动题录；集合回收时保留成员关系，但不阻止其成为未分类题录。恢复原集合使其重新归类，普通永久清理集合不删除文献。
2. 复用当前结构化题录查询、库修订分页、保存搜索及工作台唯一选择，不建立未分类成员表，不在客户端把全库读完再过滤。
3. 以现有 `collectionId` 条件增加布尔 `exists`，保留 `has` 对明确集合身份的原检查；查询、导航与 Agent 使用同一判据。
4. 独立笔记／附件仍由各自入口承接；统一顶层条目、My Publications 等未有共同模型的范围留在[基础计划](../library-foundation-plan.md)。

本调查未启动 Zotero／Scholoom、未运行产品或上游测试、未访问用户库。Scholoom 行为验证由[本片 tasks](../../../openspec/changes/add-library-unfiled-catalog-view/tasks.md)承接。
