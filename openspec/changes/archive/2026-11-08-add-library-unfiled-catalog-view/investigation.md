# 调查依据

## 当前事实与复用选择

基线`8c965c4`。本轮只读核对现有代码、测试定义和固定上游源码，没有运行产品、测试或构建。

| 依据 | 已核事实与复用 |
| --- | --- |
| `packages/protocol/src/library-search-contracts.ts:27–35` | 集合条件只支持`collectionId has id`；其他字段已有`exists:boolean`，可扩相同形状而不新增查询端口。条件树同时被保存搜索和工作台structured range引用。 |
| `packages/library/src/catalog-query.ts:58–80,126–242` | `checkCollections`当前把所有集合条件值当身份读取，新增布尔条件时须只检查`has`；过滤、稳定排序、授权、250ms预算与修订分页已集中在CatalogQuery，可直接复用。 |
| `packages/library/src/collection-state.ts:6–36` | `activeCollection`及`visibleCollectionIds`已区分活动与回收集合；持久成员保留恢复关系，不能用数组长度判未分类，也不能把未知集合关系自动清除。 |
| `CatalogSearchEditor.tsx:58–78,144–160` | 操作符由共同契约探测，已有布尔输入。放开集合exists后需保留新建集合条件原先的has默认值，避免操作符枚举顺序改变旧交互。 |
| `LibraryTab.tsx:407–424,541–630`、`library-state.ts:7–14` | `applyDefinition`拥有应用定义、分页重置及退出相关文献定位；applied生成structured range，定义和草稿已有持久化。导航预设应沿此路径，不新增第三套查询状态。 |
| `CollectionNavigation.tsx:8–19,239–248` | 空字符串已代表全部题录。增加独立预设入口和明确当前态，不以`unfiled`等保留字符串冒充集合身份，也不在高级查询时误标全部题录为当前范围。 |
| `tests/kernel/library-search.spec.ts`、`library-search-protection.spec.ts`、`catalog-context-contracts.spec.ts` | 已有条件、权限、预算、保存定义、页依据和上下文契约测试，优先扩现有场景，不重复另一套查询测试。 |
| `tests/kernel/library-collection-trash.spec.ts`、`tests/ui/library-search.spec.ts`、`library-related-items.spec.ts` | 已有真实集合回收及双宿主查询／定位路径，可以扩仅回收集合归属、整理后退出及草稿保护。 |

```mermaid
flowchart LR
  Navigation[集合导航] --> Ordinary[普通集合筛选]
  Advanced[高级搜索与保存搜索] --> Definition[共同CatalogQuery定义]
  Ordinary --> Query[现有CatalogQuery查询]
  Definition --> Query
  Query --> Page[数据库过滤排序分页]
  Page --> Projection[活动成员投影]
  Projection --> Selection[唯一列表选择和题录草稿]
  Trash[集合回收保留成员] --> Projection
```

上图为已核当前调用及投影；未分类查询和导航尚未实现。固定Zotero源码与上游测试定义详见[调查笔记](../../../.scratch/domain-development/research/zotero-unfiled-items.md)：普通未分类排除回收条目和子项，只计算非回收集合；独立笔记／附件也有上游能力，不能将本片题录范围说成完整复刻。

## 影响方案的未知项与实验

已有事实足以选定查询预设方案，无需新运行原型。新增布尔条件必须在调用明确集合读取前分流；SQL应复用活动集合判据，分页前完成。现有集合生命周期已经提供回收／恢复／永久清理的规则，本片只读其当前结果，不改回收记录或保存搜索成员。

未运行的事项是实施验收：布尔条件类型、集合混合归属和回收恢复、筛选先于分页、保存搜索重开、原定位返回及双宿主整理。上述场景进入tasks，不把代码阅读计为通过。

## 结论与承接

采用`collectionId exists:boolean`作为唯一公开条件，在原导航提供明确的未分类题录预设，复用高级查询、保存搜索、工作台选择和原子组织。无新增存储、查询端口、模型请求或依赖；不复制全库题录到客户端判分类。未知集合指针仍沿已有诊断，不为本片猜修。完整标签选择器、统一跨对象顶层列表留在基础计划。
