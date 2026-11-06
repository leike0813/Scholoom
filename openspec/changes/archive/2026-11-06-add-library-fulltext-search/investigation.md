# 调查依据

## 当前事实与复用选择

本轮基线为`dev/e266ece`，上一[搜索change](../archive/2026-11-06-add-library-search-workbench/delivery.md)已归档，`openspec list`起始无活动变更。调查为当前源码静态核对，只有下节SQLite内存探针属于本轮实跑；历史用例仅作为实施时复用入口，不能算本轮通过。

| 已核实事实 | 来源及本片选择 |
| --- | --- |
| `CatalogQuery`只查题录及登记状态，不读正文；结构化查询、保存搜索及其选择范围已有同源契约 | `packages/library/src/catalog-query.ts`、`packages/protocol/src/library-search.ts`、`catalog-selection.ts`。保留原行为；全文使用明确独立操作，不能给`scope='catalog'`塞正文结果。 |
| 正式笔记有独立／父题录关系，正文为已发布Markdown；`LibraryNotes.read`返回当前revision及`basis=revision:file`，读取前后核对对象、权限、digest及文件 | `packages/library/src/notes.ts:76,109`、`content-files.ts`、`schema.ts:199`。直接复用，不索引未保存草稿、旧修订或孤立候选；Markdown源码本身是本片可搜索文本，不另造富文本转换器。 |
| PDF有页数和逐页文字／继续位置，EPUB／HTML有目录、章节及规范化文本继续位置；无文字层与失败分别表达 | `catalog.ts:1185-1289`、`pdf-execution.ts`、`document-parser.ts`。复用当前支持格式和文字规范化；不加OCR或新格式解析器。 |
| 解析已在独立受管OS进程执行，串行、最多8项等待，自受理起30秒，结束前复核材料并确认实际退出 | `material-reading.ts`、`material-execution.ts`及正式`literature-reading`。索引逐步调用现有读取，复用`ProcessAdmission`，不创建线程替代所需隔离或无界解析队列。 |
| 附件及笔记都有活动标志，父题录回收也阻断读取；外链变化可能不推进库revision | `catalog.ts:1111,1185`、`notes.ts:68-74`、`material-files.ts:235`、`trash.ts`。查询必须联查当前对象；不能只相信索引版本或库revision。实际命中交付前再次验证原材料。 |
| 备份复制整个`library.sqlite`，随后按登记另拷正文及托管文件；外链和缺失正文列为排除项，恢复产生新库身份 | `catalog.ts:2080-2340`。索引若直接跟数据库复制，会把外链派生正文带进原本不含外链文件的备份。本片选择在备份快照中清除全文派生内容／任务，并在恢复端再次清除；不扩大现有备份材料范围。 |
| 当前library使用`better-sqlite3@12.11.1`、Drizzle，库版本9，启动前备份旧版本；没有全文表及调度 | `packages/library/package.json`、`catalog.ts:251-307`、`schema.ts`和migrations。复用现有数据库，新增v10迁移，不另建服务、向量库或新依赖。 |
| 文献tab已有唯一状态、题录／高级查询草稿、独立笔记列表和打开回调；双宿主走同一renderer和client | `LibraryTab.tsx`、`ReadingSection.tsx`、`library-state.ts`，UI设计入口的文献段落。全文模式新增有界结果区，复用打开附件／笔记；不伪造题录选择range，不改变接收会话。 |
| Agent通用文献工具已前后复查项目和库send，新搜索类还显式记住libraryId供最终准入及恢复 | `packages/harness/src/runtime.ts:3500-3570`、`apps/kernel/src/application.ts`及manual装配。新增操作接同一链，不另开读取通路。 |

```mermaid
flowchart LR
  UI[LibraryTab与阅读器] --> Client[共同client与broker]
  Agent[通用文献工具] --> Client
  Client --> Catalog[LiteratureCatalog]
  Catalog --> Query[CatalogQuery 仅题录]
  Catalog --> Notes[LibraryNotes 当前正文]
  Catalog --> Read[MaterialReading]
  Read --> Parser[受管PDF或文档解析进程]
  Notes --> Files[登记正文与实际字节]
  Read --> Files
  Catalog --> DB[library.sqlite v9]
  DB --> Backup[数据库快照]
  Files --> Backup
```

图中均为已存在调用，全文索引尚未实现。正式要求已完整核对`literature-catalog`、`literature-reading`、`literature-attachments`、`library-notes`、`library-analysis-results`及`workbench-agent-context`；新增全文capability只补本片行为，不改原有题录或分析契约。

## 影响方案的未知项与实验

问题：现有SQLite是否支持FTS5，默认分词能否处理中文子串及短词？判据为独立已知文本命中；仅使用内存数据库，获得足以选定方案的结果即停，不碰项目依赖或用户数据。

实跑环境：Linux，Node `v24.12.0`，`better-sqlite3@12.11.1`内置SQLite `3.53.2`，`ENABLE_FTS5=1`。从library的`createRequire`解析既有包，以`node --input-type=module`创建内存表，插入中文连续句、英文、组合重音和特殊符号，分别用`unicode61`、`trigram`的带引号MATCH以及参数化`instr`查询。完整输入和结果保存在`/home/joshua/.cache/scholoom-fulltext-planning-20261106/sqlite-probe.json`。

| 输入 | unicode61 MATCH | trigram MATCH | 参数化字面instr |
| --- | --- | --- | --- |
| `中文` | 不命中 | 不命中 | 命中中文样本 |
| `中文检索` | 不命中 | 命中 | 命中 |
| `biology` | 命中 | 命中 | 命中 |
| `café`，源为分解重音、双方NFC | 命中 | 命中 | 命中 |
| `%_` | 不命中 | 不命中 | 只命中特殊符号样本 |

结论：采用trigram作三及以上Unicode码点查询的候选索引，参数化字面验证统一语义；一／两码点使用有预算的片段扫描，不声称FTS本身支持中文短词。任意FTS／SQL操作符不开放；短词扫描超限返回`resourceLimit`，允许显式缩小对象范围。本探针只证明当前目标环境的可用性和语义差异，不证明大库性能、取消、其他平台或分发包可用。

第二个隔离探针核对备份快照清理路径：新建含权威样本表和FTS缓存的临时SQLite，把只属于外链派生正文的独立标记写入FTS，经数据库backup后在副本删除／重建空FTS表并VACUUM。原文件能找到该标记，清理后的数据库字节不含该标记，权威样本记录保持。结果为`/home/joshua/.cache/scholoom-fulltext-planning-20261106/snapshot-probe.json`，只支持采用该清理策略；实际库备份／WAL／中断与恢复接线仍须任务3.2验证。两个探针及生成数据库保留为调查依据，不进入生产依赖或正式业务夹具。

## 结论与承接

无改变产品目标或模块职责的阻塞问题。以当前笔记及附件读取为唯一内容权威，新增library私有全文深模块，封装派生数据、任务、覆盖、查询及失效处理。来源／版本清单和逐项结果可持久，正文索引可随时重建；不把索引或会话记录当作研究材料。

现有测试优先复用`library-notes.spec.ts`、`literature-reading.spec.ts`、`document-reading.spec.ts`、`library-trash.spec.ts`、`library-record-migration.spec.ts`、`literature-attachments.spec.ts`和`library-search.spec.ts`的夹具。新测试仅补跨对象全文、索引任务及缓存不能越过引用保护的行为；RPC／Agent和双宿主补真实接线。性能、索引体积、长材料的分段抽取成本及备份快照清理由实施任务实测，未达设计门槛不得交付；不在规划阶段反复跑已绿产品矩阵。

发现的文档漂移：`library-foundation-plan.md`与`parallel-development-plan.md`仍链接已归档搜索的活动目录，前者还有“当前未实施”；UI文献主界面段落仍把保存搜索并列为未实施。规划更新准确归档链接与后续入口，全文产品模式在实施前写入UI设计唯一事实源。
