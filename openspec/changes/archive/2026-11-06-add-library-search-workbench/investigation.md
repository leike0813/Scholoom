# 调查依据

## 当前事实与复用选择

基线为dev `4e7d6aa`，Node24.12.0，调查日期2026-11-06。用户原有未跟踪进度文件保留；只读scout分别调查存储与消费者，主Agent核对影响设计的原始实现。本工件的源码与测试结论均为静态核对，不将测试定义当本次实跑。

| 依据 | 当前事实及复用决定 |
| --- | --- |
| `packages/library/src/catalog.ts::list`（660起）、`withAttachments`（647起） | read核查后，SQL按活动题录、题名／DOI子串、单集合／标签过滤，updatedAt／id降序，取limit+1；只有当前页投影附件登记和分析状态。新增查询复用同一权威与分页输出，替换这里的查询实现，不在UI或Agent再筛全库。旧任务题录选择器继续使用list。 |
| `packages/protocol/src/library-metadata.ts`及`library.ts` | CSL开放未知值；作者／日期并不总是字符串或普通数组。已有类型／创建者目录可复用，搜索仅声明本片字段；不将未知CSL、原值、abstract或全文隐式拼成“所有字段”。 |
| `packages/library/src/analysis.ts::state`（456起） | 现有状态由活动analyses派生：存在当前full则generated，否则存在当前成果则scoreOnly，否则notGenerated。查询条件和行投影必须复用这个规则，不能查旧sources.value.analysisState或维护第二份状态。附件登记同理复用活动attachments。 |
| `packages/library/src/record-receipts.ts`、`organization.ts` | 请求命名空间、输入核对、事务内回执及原请求查询已有。新增保存搜索种类须精确分派；`RecordReceipts.organization()`当前只排除authority，新增种类后必须改为只接受organization／organization-history，避免把搜索回执解释成组织结果。旧原值／组织回执保持。 |
| `packages/library/src/catalog.ts::initialize/makeBackup/restore` | 当前user_version=8，迁移前保副本；备份用数据库backup后另复制已登记文件，恢复复制数据库、换库身份并关闭write/send。搜索定义只需库内表和下一条迁移，不引入JSON文件、独立备份协议或调度器。回执保留来源库身份，新副本不能认领旧请求。 |
| `LibraryTab.tsx::LibraryContents`、`library-state.ts`、`useLibraryRead.ts` | 单实例持有快速查询、防抖、集合／标签、offset栈、选择及按库／窗口隔离草稿；过期Promise不覆盖新key。保留这些机制，增加已应用定义与未应用编辑草稿，不能将“输入中”查询当成当前结果范围。 |
| `catalog-selection.ts`、`instruction-context.ts`、`application.ts` | 现有range只有快速query／collectionId／tag／offset／limit；必须表达高级查询的实际定义。选择核查沿library.selection/checkSelection，不凭保存搜索身份、搜索条件或界面贡献授予权限。 |
| `libraryToolMethods`、harness `runtime.ts`、kernel `manual.ts` | 工具生成和schema复用已有，manual操作表仍须显式登记。harness在工具前后核project send、library read/send并保存使用过的库；新增方法必须确认进入同一模型最终准入／恢复链。当前共享工具描述仍含“RIS导出不可用”的旧说明，与已交付产品冲突；修改该描述时一并按现有契约纠正，不改RIS实现。 |

```mermaid
flowchart LR
  Toolbar[LibraryToolbar] --> Contents[LibraryContents 查询与草稿]
  Contents --> List[library.list]
  Agent[Agent library_list] --> Harness[harness 授权包装]
  Harness --> List
  List --> Catalog[LiteratureCatalog SQL过滤分页]
  Catalog --> Projection[当前页题录及派生状态]
  Projection --> Selection[CatalogSelection 当前页身份和修订]
  Selection --> Context[工作台上下文]
  Context --> Check[library.selection及checkSelection]
```

上述为当前已核实调用关系。保存搜索和高级条件尚无实现；图不表示新增路径已经通过。

已有测试复用：`tests/kernel/literature-catalog.spec.ts`、`catalog-metadata.spec.ts`、`library-records.spec.ts`、`library-organization.spec.ts`、`library-record-migration.spec.ts`、`library-analysis.spec.ts`、`library-context.spec.ts`、`catalog-context-contracts.spec.ts`；双宿主入口为`tests/ui/library.spec.ts`、`context-bridge.spec.ts`及`tests/ui/fixture.ts`。只为新增查询语义、保存搜索事务／恢复补测试，不复制整组既有回收或RIS验收。

## 影响方案的未知项与实验

问题：SQLite默认lower对Unicode并非完整小写，若新实现误用LIKE还可能让输入中的百分号／下划线具有通配语义；当前list已经使用字面instr，不把这点当作既有缺陷。先用当前Node内存SQLite注册确定性的NFC＋默认Unicode小写函数，参数化instr测试大小写、组合重音、中文及字面百分号／下划线；另核json_each读取机构作者及带类型检查的数字年份，6项断言通过，回执为`/home/joshua/.cache/scholoom-search-planning-20261106/sqlite-probe.json`。

因生产使用另一SQLite适配，另实际执行`node /home/joshua/.cache/scholoom-search-planning-20261106/sqlite-adapter-probe.mjs`，复用library既有better-sqlite3@12.11.1，对内存库进行同样6项能力核查，exit0，回执`sqlite-adapter-probe.json`。这只证明语言规则和确定性函数能在现有适配表达，不是CatalogQuery、索引或大库性能验收。实施时在真实Catalog连接注册同一规则并由表驱动样本验证；不引入分词器、嵌入模型或依赖。JSON类型和日期可用性在搜索投影层明确处理，不从literal/raw抽取年份。

保存搜索使用新库内记录和既有请求回执。查询直接编译为参数化SQL；活动状态、已确认分析状态在分页前判定。复杂条件成本和中文排序体验需实际测量，但不改变本片题录查询／保存搜索的职责划分。实施任务须在代表数据上记录查询、界面响应及内核调度延迟，先确定门槛再最终复验，不将“分页有界”当作SQL扫描成本已合格。

## 结论与承接

无阻塞问题，基于用户已确认的首批范围制定方案：新增结构化`library.search`，旧`library.list`委托同一查询模块；保存搜索只保存定义及排序，执行时用当前库数据。定义树、容量、字段投影、缺对象及并发／副本行为在本change规格和设计中明确；不开放任意SQL或字段路径。

可直接进入规格和设计。生产better-sqlite3验证、查询成本、迁移恢复、Agent实际工具及Browser／Electron真实路径由tasks承接；本轮未构建、运行业务测试、启动应用、调用模型或更改数据库。详细工作安排从本change继续，不依赖已回收工作树或旧会话。
