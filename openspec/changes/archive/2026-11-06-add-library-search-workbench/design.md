# 实现设计

## 变更总览

以[investigation](investigation.md)核实的library／broker／工作台路径为基础。在现有library内形成`CatalogQuery`和`SavedSearches`两个深模块：前者封装字段语义、查询编译、派生状态及分页，后者封装定义、修订、事务和回执。外部只需理解查询定义与库操作，不需要SQL、库表或本地存储细节。人工搜索不加载harness，Agent消费同一操作；不新拆包、进程或索引服务。

```mermaid
flowchart LR
  UI[LibraryContents 条件草稿与导航] --> Client[KernelClient]
  Tools[Agent 同源工具] --> Broker[broker 可信调用]
  Client --> Broker
  Contract[protocol 搜索及选择schema] --> UI
  Contract --> Tools
  Broker --> Catalog[LiteratureCatalog 窄接线]
  Catalog --> Query[CatalogQuery 字段与排序分页]
  Catalog --> Searches[SavedSearches 定义及CAS]
  Searches --> Receipts[RecordReceipts 原请求结果]
  Query --> DB[library SQLite]
  Searches --> DB
  Receipts --> DB
  DB --> Backup[既有备份与独立恢复]
  UI --> Context[实际查询及当前页选择]
  Context --> Check[library.selection 原身份授权核对]
```

## 方案与接口

### 1. 同源查询定义

新增叶契约`packages/protocol/src/library-search-contracts.ts`，同时供library操作、catalog-selection和UI使用。现有`librarySourceSchema`和其strings／状态片段提取到`library-source-contracts.ts`，library.ts保持原导出；搜索结果及状态枚举直接复用该叶契约，避免新搜索声明反向导入聚合library形成循环或重写状态枚举。完整操作声明放`library-search.ts`并由library汇入businessSchemas；所有Inputs／Outputs继续从schema派生，不手写第二套DTO或允许任意JSON路径。

`CatalogQuery`为`{version:1, quickText?:string, where?:Condition, sort?:{field,direction}}`。`quickText`仍表达题名／DOI的普通快速子串，和where为AND；省略where表示无附加条件。Condition为字段叶或`{kind:'all'|'any', conditions:[...]}`，组非空。schema展开最多4层组，另在共同校验处计总节点最多64；树定义最大16KiB UTF-8，quickText沿原200字符，单文本值最多512字符，集合／标签沿已有id及标签限制。不设置任意脚本、正则、NOT组或用户函数。

有限层schema用同一构造器展开，类型沿FromSchema取得，不用无限递归引用或不同的手工递归类型。组和叶的排他字段及合法字段组合用JSON Schema条件校验表达，避免四层联合在下游业务映射中产生指数级类型展开；派生类型中的可选成员由运行时共同校验收窄。business调用判别器接受unknown并核完整二元组，保留方法与参数的返回类型关联。协议校验、直接库调用和UI读取持久定义都调用同一语义校验；能力目录的字段／操作和界面标签也从叶契约取得。结构／字段／操作不符返回invalidRequest，节点或字节预算超限返回resourceLimit，均不部分执行。

| 字段 | 操作与值 | 明确解释 |
| --- | --- | --- |
| title、doi | contains／equals字符串、exists布尔 | 对当前CSL的title／DOI字符串进行NFC＋默认Unicode小写比较；空白／非字符串无可用值；输入中的百分号、下划线、引号仅为字面值。 |
| author | contains／equals字符串、exists布尔 | 仅CSL author数组中的有效对象；literal机构名或family与given以单空格相接后比较，每个作者独立，任一匹配即可，不跨作者拼接。 |
| issuedYear | equals／gte／lte整数、exists布尔 | issued.date-parts首端首个元素为1—9999整数才有可识别年份；日期区间用首端，raw／literal／非数字不猜测。exists=false表示没有可识别数字年。 |
| type、version | equals字符串；type另支持exists | CSL未知type及既有自定义发表版本仍可按原字符串查询，不受UI类型目录限制；version沿当前领域id字符串约束，不人为收窄成新枚举。 |
| collectionId、tag | has成员 | 集合按稳定身份且为直接成员，不隐式含后代；标签精确字符串、不改大小写。结构化查询引用不存在集合返回notFound；未出现的标签正常无命中。 |
| attachmentState、analysisState | equals既有状态枚举 | 复用活动attachments和LibraryAnalyses派生规则，不扫描文件或正文；full优先于scoreOnly，不把历史full当当前full。 |

新字段字符串判断先做类型检查，不把数组或对象字符串化；NFC／小写只影响比较，不写回原数据。不做拼音、词干或locale排序承诺。旧`library.list`保持已有快速查询lower／instr及集合／标签精确成员语义、未知集合为空结果、默认排序；它转换成同一CatalogQuery执行计划的内部旧输入分支，不在公开新schema暴露兼容标记。新`library.search`及新UI的文本条件使用上述Unicode规则。旧入口不增加新错误或改变工具DTO。

排序允许title、issuedYear、createdAt、updatedAt，方向asc／desc，默认updatedAt desc；只选一个主键，不开放任意多键。题名按NFC小写后的SQLite二进制顺序，年份数值，时间沿已保存规范时间字符串；不可用主值统一置后，同值sourceId desc。UI按契约显示排序字段，列配置与数据排序分开。

### 2. 查询与保存搜索操作

| 操作 | 输入要点 | 结果／权限 |
| --- | --- | --- |
| `library.search` | libraryId、definition、offset／limit、可选observedLibraryRevision | 当前活动sources、libraryId／libraryRevision、scope='catalog'、nextOffset；read。首次观察后继续分页必须带原库修订，变化返回contentChanged，不维持长事务。 |
| `library.savedSearches` | libraryId、offset／limit | 活动搜索摘要id／name／revision／时间及nextOffset；read，不预执行各定义。 |
| `library.savedSearch` | libraryId、searchId | 当前完整定义及搜索修订；read，已删／不存在返回notFound。 |
| `library.saveSearch` | libraryId、requestId、searchId、expectedRevision、name、definition | 搜索写回执；read＋write，创建expectedRevision=0，更新须正修订且活动。 |
| `library.deleteSavedSearch` | libraryId、requestId、searchId、expectedRevision | 搜索写回执；read＋write，保留最小删除身份及递增修订，不触碰材料。 |
| `library.searchResult` | libraryId、requestId | 原搜索写回执或notFound；read，严格校验来源库和操作种类。 |

搜索写回执含libraryId、requestId、searchId、operation、state(committed／rejected)、适用revision／error。名称trim后1—200字符，名称不要求唯一。searchId与requestId由发起者生成UUID并冻结，主键不按名称或查询哈希推导；不会为未知请求另换身份。

查询页沿已有limit默认25／最大100和512KiB整体结果预算，nextOffset按实际发回条目数推进；超大首项明确resourceLimit。分页前全部条件和排序在SQL内完成，不先读取全库到JavaScript筛选。offset大于0时必须提供observedLibraryRevision，并在入口及返回前复核；实际查询保持同步短操作。变更通知使UI重查当前条件，原页不可继续混拼。旧list返回及调用方式保持，不强行增加其快照承诺。

结构化查询使用250毫秒协作式计算预算，从边界校验前计时，在题录、成员／作者／派生状态扫描、Unicode折叠及返回前核查；超限返回resourceLimit且不发布部分页。复用SQLite用户函数，不增加线程、依赖或服务。检查点之间的SQLite排序和单步原生处理不能硬中断；实际事件循环门槛仍需测量，不以错误返回替代性能验收。普通样本预设查询P95≤250ms／事件循环P95≤300ms；完整内核并发短请求及查询P95≤300ms，工作台应用到新结果≤1000ms。极端合法条件树另测超限及随后普通请求恢复。

保存搜索执行方式是先读取定义，在发起一次search时冻结完整definition；不在search内部按搜索ID自动解析可能变化的定义。UI记录所选searchId／revision，改条件成为未保存草稿；只有明确保存才改变共享定义。重复名称仅靠列表上下文区分，不用内部ID作为普通UI标签。删除后再次新建用新searchId，旧请求返回原回执但不将已删对象复活。

### 3. 库内实现及数据保护

`CatalogQuery`接受当前库连接、既有页投影及领域状态表达，生成参数化Drizzle／SQLite表达式。字段路径和排序表达来自固定表，用户值仅绑定参数；不能借元数据键构造SQL标识符。注册已有better-sqlite3支持的确定性Unicode比较函数；未实现额外全文索引。将活动附件存在规则和分析状态表达供旧行投影及查询共同使用，保持单一事实源；这属于库内部复用，不把SQL暴露给其它包。

`SavedSearches`使用Catalog提供的库内访问、数据库、修订推进及通知接点；不持有harness、client、文件系统或后台任务。定义保存前验证schema、预算和集合引用；查询时再核当前集合存在。已保存定义中的集合后来删除，不级联删除或改写搜索；仍可读取定义并由用户更正。旧list未知集合的空结果语义只留其原入口，不能因此吞掉结构化查询的失效条件。

新增`saved_searches`表，保存id、revision、active及有界value（名称、definition、创建／更正时间和可信操作者）；删除保留id／revision／active=false最小记录，活动value不再作为查询入口。下一条库迁移为`0008_saved_searches.sql`、user_version=9，更新journal和Catalog版本常量，沿既有迁移前副本处理。不回填旧UI navigation草稿为共享搜索；原草稿继续可恢复。

复用`record_operations`和RecordReceipts，新增`search-save`／`search-delete`两种typed receipt，冻结输入及操作者参与重复请求核对。事务内核read/write、库身份、目标修订、集合引用及预算；定义／删除标记、库revision和结果一起提交。结构有效的CAS或缺对象拒绝可记录rejected；结构／授权预检失败直接错误。提交后才notify，同请求再查不推进修订或再通知。同定义的显式更新仍按一次新修订提交，不另加深相等跳过分支。

`RecordReceipts.organization()`收窄到明确两种organization种类；搜索结果查询也只接受两种search种类，authority查询维持原拒绝规则，跨种类身份冲突直接invalidRequest。新增搜索回执明确存libraryId，结果查询先核当前库身份，再核回执libraryId；恢复副本遇来源库回执返回notFound，不能返回原库成功或自动重放。变更操作拿来源库请求重试返回instanceMismatch／invalidRequest，不拿副本新身份重绑定旧回执。

数据库级backup自动纳入新表与回执，不新增备份清单或文件树。restore保留定义和搜索身份／修订，沿既有新libraryId及write/send=false；definition内集合ID随同一数据库保留，无路径或库ID可盲目替换。副本获授权后使用新请求可改副本定义；原库备份后的更正受保护。搜索删除不扩展TrashTarget，不借题录回收／永久清理删除搜索定义或把它当研究材料对象。

```mermaid
sequenceDiagram
  participant U as 工作台或Agent
  participant B as broker
  participant S as SavedSearches
  participant D as SQLite及RecordReceipts
  U->>B: 冻结saveSearch或deleteSavedSearch
  B->>S: 可信主体及同源请求
  S->>D: 核原请求种类和输入
  alt 原请求存在
    D-->>S: 原持久结果
    S-->>U: 原回执不重做
  else 新请求
    S->>D: 事务内核身份授权修订并提交结果
    D-->>S: committed或rejected
    S-->>B: 提交后的变化通知
    S--xU: 响应可能丢失
    U->>B: searchResult原requestId
    B->>S: 当前库read核查
    S->>D: 仅查原回执
    D-->>U: 当前库结果或notFound
  end
```

### 4. 工具、上下文和工作台

manual在原library操作表装配六方法，broker与client继续用同源声明；`architecture.json`只补实际消费操作，不放宽模块原生访问。libraryToolMethods开放相同操作；harness继续现有前后project send／library read-send检查，新方法返回时沿`rememberCatalog`记住明确libraryId，使模型排队、最终准入及恢复核原库，不能只依赖旧library-used布尔标记。global／普通／registered执行使用同一条授权路径。共享工具说明补搜索及原请求核查语义，并纠正同段已失效的RIS不可用说明，不新改格式功能。

`catalogSelection.range`增加与原形态不重叠的结构化分支：`kind:'structured'`、definition、libraryRevision、offset、limit，以及可选`savedSearch:{id,revision}`。旧无kind的range保持。schema从搜索叶契约复用，不复制条件类型。renderer发布当次已应用定义，只取当前页实际sourceId／revision；不让draft、仅searchId或迟到结果替代。rangeKey及navigation持久键纳入完整已应用定义与排序，不新增hash；新range仍计入整体64KiB预算，旧选择和容量规则保持。

UI继续`LibraryContents`为唯一查询和题录状态实例。工具栏新增“高级搜索”展开区及排序选择；条件编辑用原生select/input和AND／OR组的嵌套列表，显式“应用”后才改变当前结果。快速搜索沿原防抖；切高级模式时把当前快速条件、集合和标签明确并入定义，不暗中保留隐藏筛选。撤回到快速模式若无法表达原树，须显式“清除高级条件”，保持原高级草稿，不静默丢条件。

保存搜索位于现有库导航的独立可折叠段，按页只读摘要。打开读取定义再查询；“保存为新搜索”使用新ID，更新／改名用原修订。删除使用现有ConfirmAction，说明不删除材料；删除失败或未知维持原请求，不提前假装消失。原保存已发出后的新输入按草稿版本保留，迟到成功只推进其原保存依据；有未保存编辑时外部definition变化只提示重读，不覆盖草稿。

缺read不查询，缺write仍可编辑本地条件及搜索，保存动作显示权限原因；条件错误贴近编辑处，列表区区分加载、无题录、无匹配、缺集合、权限、连接和查询失败。保存未知在所属搜索附近核查结果，浏览／关闭面板本身不重试。页变化、条件及排序变化重置offset栈并按当前可见身份reconcile，题录编辑草稿和composer保持。数据读取与列表绘制均使用原useLibraryRead和有界列表，不逐行扫DOM或正文。

实施UI前更新`docs/ui-design/README.md`所属文献段落；现有基础规范和token足够，不新增视觉框架或数值。浅深主题、窄tab、键盘组编辑、焦点归还和导航折叠需实看。普通页面仅呈字段和条件，不呈schema版本、内部ID或原始请求。

## 文件变化

以下为实施写集，当前规划阶段只写本change及必要规划入口。文件名为可执行设计定位，不要求机械拆出空文件；可以在同一职责内合并，不能把逻辑散回UI或产生第二套规则。

| 新增／修改位置 | 实施变化 |
| --- | --- |
| 新增`packages/protocol/src/library-source-contracts.ts`、`library-search-contracts.ts`、`library-search.ts`；修改`library.ts`、`catalog-selection.ts` | 提取现有来源叶schema并保持原导出，搜索能力目录、六操作、派生类型与结构化range；同源校验和预算，无聚合回环。 |
| 原契约生成器涉及的映射（以`contract-types.mjs`实际patch为准） | 重生成新增操作及range相关映射，逐项核键／schema；不手写DTO。 |
| 新增`packages/library/src/catalog-query.ts`、`saved-searches.ts`；修改`catalog.ts`、`analysis.ts`、`schema.ts`、`record-receipts.ts` | 查询深模块、状态规则复用、保存搜索CAS／回执与最小Catalog装配；删除原list重复SQL，精确回执种类分派。 |
| 新增`packages/library/src/migrations/0008_saved_searches.sql`；修改`migrations/meta/_journal.json`及对应生成元数据 | v8→v9搜索表，保留原迁移及升级前副本；按既有构建复制迁移。 |
| `apps/kernel/src/manual.ts`、`architecture.json`；harness `runtime.ts` | 真实broker接线、最小消费声明、同源工具、明确库身份追踪与提示漂移修正。 |
| `LibraryTab.tsx`、`LibraryToolbar.tsx`、`library-state.ts`；新增所属目录`CatalogSearchEditor.tsx`、`SavedSearchNavigation.tsx` | 条件草稿／应用、排序、保存搜索导航及持久请求核查；旧选择／详情／草稿复用，不复制CatalogSelection或CollectionNavigation。 |
| `tests/kernel/literature-catalog.spec.ts`、`library-record-migration.spec.ts`、`library-organization.spec.ts`、`library-context.spec.ts`、`catalog-context-contracts.spec.ts` | 扩原快速查询、迁移恢复、回执种类隔离和上下文授权代表。 |
| 新增`tests/kernel/library-search.spec.ts`、`library-search-rpc.spec.ts`；UI扩`tests/ui/library.spec.ts`、`context-bridge.spec.ts` | 表驱动语义及持久行为、真实人工／Agent同源路径、双宿主用户闭环；复用既有fixture，不造另一个工作台。 |
| `docs/ui-design/README.md`、`docs/development.md`、文献实施计划F批及本change工件 | 实施前采纳新交互，交付时更新运行／诊断入口和实际范围；旧阶段“不开新change”只校准规划入口，不改历史交付结论。 |

## 验证与风险

1. **查询模块独立交付：** 真实Catalog／better-sqlite3，不加载harness；表驱动样本预先列明结果身份和顺序，覆盖AND／OR嵌套、分页前过滤、同值排序、中文机构／姓名、组合重音、特殊字面值、缺日期／literal／区间、未支持类型、集合缺失、标签无命中、活动与回收状态、full／scoreOnly及原文失效。核边界与不读正文，不以新实现输出反推oracle。
2. **保存搜索与恢复：** 真实事务、两个Catalog客户端或同库调用，核CAS、冻结输入、同请求异种类、同请求异输入、组织结果不认搜索回执、提交后丢响应和重启核查。构造含v8原值／正式键／笔记／分析的合成库，核升级前副本及v9；备份后原搜索再更正，恢复副本核定义／新身份／只读、旧请求不认领，重新授权的新请求只影响副本。数据库／备份失败保留实际现场。
3. **真实宿主与Agent：** 默认worker／broker／SQLite，外部模型边界可用现有受控HTTP；人工read可用而send关闭时Agent拒绝。新工具明确库身份，在排队后撤send及换库、重启恢复时仍拒绝外发。查询不触发分析／图，也不改工作台选择。原task题录选择器、list及上下文上限用已有回归代表，不整组重复无关RIS矩阵。
4. **双宿主产品：** 静态生产构建后固定产物，Browser及真实Electron用同一fixture操作组合查询、排序、保存、重启重开、动态新命中、改名／删除、冲突／未知、切对象／项目后迟到结果和查询／题录／composer草稿；核真实持久记录及当前上下文。捕获浅深／窄屏画面并检查键盘和焦点，不写完整文案／DOM快照测试。测试只停本轮自有执行。
5. **确定性性能：** 在实际实现初期用1千／1万条混合题录及多作者／集合／分析状态合成数据校准，记录硬件、冷暖条件、查询到结果、工作台输入与内核其它短请求延迟。依据#15在优化前固定本次必要门槛，再于交付前重复代表测量，首次基线不记为合格。若同步JSON／Unicode扫描不能满足门槛，先缩小原因并在同change更新设计，优先使用现有SQLite派生列／索引，不默认迁入新服务或忽略响应阻塞；改变交付范围才返回用户讨论。
6. **检查命令：** 复用直接已安装Node／tsc／Playwright／Biome入口，按实际受影响依赖构建后运行上述测试；tools和desktop类型、architecture守卫、契约生成一致性及`openspec validate add-library-search-workbench --strict`、`git diff --check`。禁止借pnpm exec准备依赖；缺项沿既有实际授权处理。性能、目标平台和真实模型质量分开记录。

风险集中在查询成本、复杂CSL投影、共享回执分派、库副本身份及UI迟到结果。均有具体模块接点和稳定行为验证，不用新增静态字符串门禁代替。独立审查针对schema／编译参数、CAS和副本／授权跨模块路径进行，主线负责最终接收。

## 待办边界

本change只交付F批题录查询与保存搜索子集。全文与语义检索、附件／批注／笔记结果层级、跨层条件、保存搜索互相引用、持续通知、自动分析、研究主题、合并、在线获取和新科研图留所属后续change。不新增包或依赖，不需要模型凭据或真实文献库；Linux双宿主是本轮验收目标，Windows／macOS和公开分发不从本片推定通过。
