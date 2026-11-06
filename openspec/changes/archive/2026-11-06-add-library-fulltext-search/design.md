# 实现设计

## 变更总览

依据[investigation](investigation.md)，在library中新增`LibraryFulltext`深模块，把任务、覆盖、派生索引、查询和生命周期收在同一职责内。外部理解明确范围、任务引用、来源命中及覆盖即可，不接触SQL、缓存表或解析实现。题录查询及保存搜索继续沿原`CatalogQuery`／`SavedSearches`，不把两种结果塞进同一DTO。人工能力独立于harness，Agent消费同源接口。

```mermaid
flowchart LR
  UI[LibraryTab 正文模式] --> Client[共同client]
  Agent[通用文献工具] --> Broker[broker与可信调用身份]
  Client --> Broker
  Contract[protocol 全文schema] --> UI
  Contract --> Agent
  Broker --> Catalog[LiteratureCatalog 窄装配]
  Catalog --> Search[LibraryFulltext 任务覆盖查询]
  Search --> Notes[LibraryNotes 当前权威读取]
  Search --> Reading[MaterialReading与受管解析]
  Search --> DB[library.sqlite 派生全文表]
  Search --> Guard[当前版本活动状态及授权]
  DB --> Backup[备份快照清除派生数据]
  UI --> Open[原附件或笔记资源视图]
```

## 方案与接口

### 1. 单一契约与首片语义

新增叶契约`library-fulltext-contracts.ts`保存范围、任务、命中、覆盖schema和容量常量；`library-fulltext.ts`声明操作、派生Inputs／Outputs及校验。全文资源引用只允许既有附件及笔记两类，抽取并复用`resource-contracts.ts`中的相应叶schema，不复制等价DTO或引入聚合循环；原导出保持。位置沿现有PDF／文档类型，笔记使用正文范围与basis。

查询定义为`{version:1, text, kinds:['note'|'attachment'], sourceIds?}`。kinds非空、唯一；sourceIds省略表示全库所选种类，提供时1—100个唯一稳定题录身份，仅取这些父题录的子对象。先核对存在性和当前活动状态，不把缺失／已删范围当成全库或静默跳过。首片不增加集合条件树、全文保存搜索或任意路径；原题录搜索仍可用于发现后显式给定题录范围。

text去除两端空白后1—200个Unicode码点且不含NUL，定义最多16KiB。匹配一个连续字面片段，内部空白保留；正文及输入按NFC和默认Unicode小写比较。Markdown索引已保存源码，不解析为另一份富文本；PDF／文档使用原解析器文字。文件名和父题名不进入正文候选，只用于标签。PDF页和文档章节是逻辑边界；原文切片内部保留重叠，避免技术分片造成合法长度查询漏检。

| 操作 | 输入／返回 | 语义与权限 |
| --- | --- | --- |
| `library.searchFulltext` | 明确libraryId、definition、limit、可选cursor；返回libraryRevision、indexRevision、groups、coverage及nextCursor | read，5秒等待；无索引可返回空组及明确未准备覆盖，不能报告全文无命中。 |
| `library.fulltextStatus` | libraryId、kinds／sourceIds及分页；返回统计、核对时点、当前任务摘要和当页逐对象覆盖 | read，5秒；不读取全库正文或触发准备。 |
| `library.prepareFulltext` | libraryId、requestId、mode=`refresh/rebuild`、kinds／sourceIds；返回持久任务摘要 | read＋write，5秒受理；requestId即任务身份，冻结输入与可信操作者。 |
| `library.fulltextJob` | libraryId、requestId、逐项结果cursor／limit；返回原任务状态及当页逐项结果，确实无记录才notFound | read，5秒；仅查询，不继续执行。 |
| `library.cancelFulltext` | libraryId、requestId；返回当前任务摘要 | read＋write，5秒受理；幂等取消原任务，实际退出未确认保持stopping／interrupted。 |

所有操作经既有library聚合、业务映射、broker与工具注册。手写业务类型映射不另维护；按现有`generate:contracts`产生patch、用内置编辑工具应用并做一致性核对。Agent前后及后台每项边界复核原项目、运行有效性和库read/send，写操作另核write。新工具记住显式libraryId，沿现有最终模型准入及重启恢复核对，不能只设“用过库”的布尔值。全局会话沿既有系统工作域规则，不开放Shell。

### 2. 存储与派生内容

使用现有`library.sqlite`，迁移v9→v10：

- `fulltext_documents`保存kind／objectId、parentSourceId、当前期望依据、已发布依据、提取规则版本、覆盖及最近尝试原因，不以路径、题名或内容hash产生对象身份。
- `fulltext_fragments`保存已发布正文片段、规范化比较文本、原引用及当次位置，索引父组键与对象键。FTS5 trigram表只用于查找片段rowid；定义为参数化固定SQL，不允许客户端指定MATCH表达式。
- `fulltext_jobs`及逐项表保存originLibraryId、请求、可信操作者、当前游标、状态和逐项结果；当前对象暂存片段与任务关联。稳定请求碰撞要先比较来源库、操作输入和操作者，不能将旧任务当新准备。
- 独立`indexRevision`表示片段发布／清理和覆盖依据变化；纯索引进度不递增领域库revision，不将每个片段进度广播为全部库列表刷新。

首片不拆额外数据库、索引守护进程或依赖包。索引错误只禁用全文入口，普通题录／正式材料仍按原权威可用；派生表的初始化及健康检查与主库初始化错误区分，不能因缓存恢复失败整库停用。FTS不可用明确报告，不在宿主偷偷启用另一套不受预算扫描服务。

暂存与已发布内容分开，每16片短事务暂存并让出，每批核当前对象、版本和授权。对象提取到完整或明确有界的部分结果后，再核相同库／对象／版本和授权，于同一短事务发布该对象片段及覆盖、推进indexRevision、确认逐项结果和processed；事务后才通知／供查询。旧片段先转retired键，再分批清理，暂存和retired均不参与发现。中断前未发布的暂存不作为成功命中。refresh跳过仍有相同依据及规则且覆盖完整的对象；rebuild重新准备，但不预先删除所有其它有效对象，同basis重读暂时失败保留旧有效发布并单列本次障碍。旧已发布内容与本次更新障碍分开保存，旧版本不能作为当前新版结果。

每个正文片段保留最多1024 UTF-16单元原文、完整来源位置和独立folded表达；按字符边界切分且为最长合法查询保留重叠，逐段去重相同位置。返回整个有界原文片段，避免把NFC／小写后的偏移当成原文精确命中区间。PDF及文档范围指向片段的原文字范围；不制造跨版本高亮或自动迁移位置。

单笔记沿现有256KiB，单附件提取最多8MiB UTF-8，单对象最多32768片段，库派生原文总量最多512MiB；达到容量明确partial／resourceLimit及原因，不截断为complete。规范化和FTS额外体积须测量记录；插入前核总量，不能靠SQLite磁盘错误控制容量。容量常量统一归叶契约，不在UI复制。

### 3. 有界任务、覆盖与取消

每库最多一个活动准备任务，多出的新请求返回busy类现有错误，不建立另一个调度器或无界队列。枚举notes与attachments用稳定键分页，每批最多100条且让出事件循环；查询与准备均联查父题录active。任务按对象和原有页／章节／offset逐步读取，单次解析沿现有MaterialReading的容量及30秒期限，不在宿主拼出整个库正文。普通读取／取消共用原ProcessAdmission，不用worker线程绕过受管进程。

先复用`LibraryNotes.read`、`pdfInfo/readPdfPage`及`documentInfo/readDocumentSection`。长页／章节沿nextOffset读取。若实测反复打开同一文档形成明显开销，在原解析模块内合并同一次有界提取请求并复用其parse逻辑，不另造PDF或HTML实现；同源内部请求与停止仍由原MaterialReading维护。索引持续时间用于诊断，宿主响应及停止确认必须满足下节门槛。

覆盖状态为pending、ready、stale、partial、noText、unsupported、failed。ready只表示当前登记版本在记录时点已完整提取；无文字页不整体推定整篇noText，只有所有页确认无可提取文字才如此。超限、文件缺失、内容变化、权限与解析失败原因沿原结构化错误码，不能合并为空文成功。

原请求重复仅返回原任务，不再次执行。崩溃或停机后queued／running／stopping变为interrupted，保留已确认对象及未完成游标；不自动启动。用户明确再次准备使用新requestId和当前范围，refresh复用仍有效已发布对象。任务查询有界，返回原libraryId及逐项元数据，不含旧正文。原运行／项目身份失效时停止后续处理；后台闭包不得因人工后续查看而提升原Agent任务授权。

cancel先持久stopping，abort当前解析及剩余枚举，等原解析进程实际退出、当前事务核查和暂存收尾后标cancelled。不能确认停止／提交时保留interrupted及outcomeUnknown，不释放未知占用再启动下一项。`close()`在关闭库数据库前等待本模块停止和自有任务结清，之后沿原MaterialReading收尾，不碰无关执行。

```mermaid
sequenceDiagram
  participant U as 工作台或Agent
  participant H as 宿主授权与broker
  participant F as LibraryFulltext
  participant R as 当前笔记或受管材料读取
  participant D as 库数据库
  U->>H: prepareFulltext 稳定请求
  H->>F: 绑定可信调用与持续核验
  F->>D: 持久受理及范围
  F-->>U: 原任务引用
  loop 有界对象及分段
    F->>R: 按原身份与版本取文
    R-->>F: 正文片段或结构化失败
    alt 对象及授权仍匹配
      F->>D: 短事务发布片段和逐项结果
    else 删除或撤权或版本变化
      F->>D: 保留障碍及已确认部分
    end
  end
  U->>H: searchFulltext
  H->>F: 同源查询
  F->>D: 当前身份及版本过滤后归组
  F->>R: 核查本页命中的真实来源
  alt 来源及当前许可有效
    F-->>U: 原文片段及来源覆盖
  else 原文件失效
    F-->>U: 无旧正文的障碍及覆盖缺口
  end
```

### 4. 查询、分页与实际来源复核

三及以上码点把folded查询完整转义为FTS带引号字面查询，FTS只缩小候选，最终仍以相同folded字面包含验证。一／两码点通过`instr`逐片扫描，SQL预算UDF在每片调用，固定片段大小使单步有界；不静默把短词改成全文分词AND或丢弃符号。

结果按`source:<sourceId>`或`note:<独立noteId>`归组，按组键升序，再按kind／objectId／原文字位置排序，每组最多3个去重片段。不引入相关度评分、BM25字段权重或“最相关”承诺。页默认25组、最多100组，整个响应不超过512KiB，首组超限明确resourceLimit，允许按实际可返回组数生成下一页。组成员、活动／版本过滤和排序在分页前落实，不先取100片段在前端猜成一页文献。

cursor携带本次definition、lastGroupKey、所观察libraryRevision／indexRevision，schema限制总量并复核同一查询范围；它是观察依据而非授权，不能用客户端cursor扩大访问。库或索引变化要求contentChanged后重新查询。SQLite阶段使用250ms协作预算，片段扫描、候选筛选及结果组装均检查，超限整体resourceLimit，不发布伪完整页；这不是SQLite原生硬取消承诺。验证本页对象的异步IO有独立取消及总时限，原文复查超限明确unavailable，不以缓存回退。

只对本页有界命中对象复查当前权威：笔记走原read及basis，附件走材料状态／当前字节核验及原位置取文。相同附件多片复用同次验证，不重复全文件核验。确保所示原文片段仍在当前同版本位置，再返回摘录；不只比数据库revision或文件名。文件missing／changed／deleted时隐藏该对象旧正文，返回无正文的来源障碍和覆盖不完整；若失去任何适用权限则整个响应拒绝。查询后半段若库／索引观察依据变化也整体拒绝，避免迟到结果拼页。

fulltextStatus通过当前登记元数据和索引依据联查计算统计，逐项分页；不全库打开文件。coverage包含scope、observedLibraryRevision、indexRevision、lastCheckedAt、各状态计数、原文件本次未全量核实的事实。物理文件变化未推进库revision时，非命中材料只声明上次观察；来源失败计入本次响应的障碍，不持久改写覆盖或推进indexRevision，保持查询只读，也不给出“全库原文没有”的结论。

### 5. 修订、回收与备份

查询始终联查活动对象及父题录，并比较笔记revision／file依据和附件materialVersionId。增量失效从权威版本联查导出，避免在每个保存入口复制dirty映射；同内容重定位保持材料版本，重新核实后可复用索引，不自动认领同名新材料。普通通知只使当前全文结果失效，不遍历项目引用。

永久清理在原`LibraryTrash`拥有的事务中删除相关索引、暂存及对象正文型诊断，只保留必要身份和错误码；同库恢复允许原身份重新准备，独立回收状态仍由原权威决定。查询无需等待物理索引清理就必须排除已删对象。索引清理不能删原文件或让纯缓存错误破坏权威删除结果，必要时保留可核查待清理状态，不把旧缓存对外可见。

v10迁移前保存`before-migration-v9.sqlite`，保留授权；不在迁移／启动时后台解析。备份使用既有数据库backup取得私有临时快照后，清空快照的全文片段、暂存、覆盖及任务，删除FTS表及其shadow数据，再对快照执行VACUUM，消除空闲页中的派生正文，并沿原清单复制权威材料。FTS在运行时初始化，备份允许没有FTS表，恢复后覆盖明确未准备。清理成功后才确认备份，失败不发布为可用备份；当前库不动。验收既查SQL逻辑内容，也用独立外链正文标记核最终数据库及其WAL等附带文件，不能仅DELETE后声称没有复制正文。这不承诺操作系统或磁盘层面的法证擦除。恢复端即使收到含缓存的备份也清空相同派生区，更换库身份后不得认领原任务。副本read沿原恢复政策，write/send关闭，明确重新授权才准备。原材料及分析成果／保存搜索仍原样恢复。

### 6. 产品接线

实施前在`docs/ui-design/README.md`文献段落写入本模式。原库tab工具栏提供“题录／正文”模式，正文模式有文字、笔记／附件范围和明确查询动作，不逐键发全库请求。索引未准备时解释覆盖并提供“准备正文搜索”，有写权限才可启动；状态区显示正在准备／停止、已覆盖和需处理对象，详细失败逐页展开。默认打开库不自动建索引或重建。

新`FulltextSearch.tsx`只承接当前库的有限状态、请求及结果；复用既有按钮／表单／token和附件／笔记打开回调。命中显示题名、材料名／种类、原文片段及页／章节，不显示内部ID、SQL或索引JSON。打开使用原资源端口，先在阅读器核查；本片不新增“直接综合”或自动发送动作。正文模式停止贡献隐藏题录选择，切回后按原真实范围重新核对；库内题录草稿及当前composer仍由原状态拥有。

全文草稿、已执行定义和冻结任务请求按现有window/library键存入tab状态；迟到响应以请求世代丢弃，关闭tab再开可查询原任务但不重发准备。只在正文面板可见且有活动任务时合并轮询状态，最多每秒一次，逐项失败明确展开后读取；不订阅全库正文或全DOM。布局继续使用原tab、库内导航及独立滚动，窄空间折叠原导航，浅深主题与键盘焦点随真实页面核对。

## 文件变化

| 新增／修改文件 | 目的 |
| --- | --- |
| 新增`packages/protocol/src/library-fulltext-contracts.ts`、`library-fulltext.ts` | 同源scope／命中／覆盖／任务及五项操作；容量常量一处定义。 |
| 修改`resource-contracts.ts`及必要叶契约、`library.ts`、生成业务映射 | 复用附件／笔记引用并避免循环；类型、运行时校验、工具集合与同源声明传播一致。 |
| 新增`packages/library/src/fulltext.ts`、`migrations/0009_fulltext.sql`，修改迁移journal | 深模块及任务持久化；私有派生表和FTS使用同模块的固定SQL，不为未使用的Drizzle访问新增schema导出；FTS运行时单独初始化，以隔离缓存能力失败。 |
| 修改`catalog.ts`、`trash.ts` | 窄装配、持续检查、close顺序、v10、备份／恢复与本对象永久清理；不重写现有读取权威。 |
| 修改`material-reading.ts`／`pdf-execution.ts`／`document-parser.ts`，仅在读取合并实测需要时 | 在原解析器中复用有界抽取，保持原公开读取与位置，不创建第二套解析逻辑。 |
| 修改`apps/kernel/src/manual.ts`、`application.ts`所属注册与`architecture.json` | 手工及Agent提供者装配与允许消费范围，不扩大模块权限。 |
| 修改`packages/harness/src/runtime.ts` | 新同源工具、原调用持续检查、显式库身份追踪及当前用途说明。 |
| 新增`apps/desktop/src/renderer/src/workbench/library/FulltextSearch.tsx`，修改`LibraryTab.tsx`、`library-state.ts`及必要`library.css` | 单一正文模式、独立草稿／冻结请求、结果／覆盖及原资源打开；复用原样式token。 |
| 新增`tests/kernel/library-fulltext.spec.ts`及必要全文RPC用例，扩原migration／trash／backup用例 | 跨对象查询、任务、权限及派生内容保护；不新增规范文本断言或重复原解析单测。 |
| 新增`tests/ui/library-fulltext.spec.ts`及`tests/fixtures/library-fulltext/playwright.config.ts` | 复用静态生产构建夹具，Browser及真实Electron的产品路径与实际画面。 |
| 修改`tests/ui/rpc-gate.ts`及原迁移／PDF隔离测试 | 共同失联夹具显式支持outcomeUnknown，默认拒绝语义保持；升级预期跟随v10；Agent完成轮询沿现有30秒窗口，不改变确定性操作性能门槛。 |
| 修改`docs/development.md`、`docs/ui-design/README.md`、文献／并行计划 | 更新运行诊断入口、UI模式及准确归档引用；进度只由本tasks维护。 |

无计划删除权威文件、安装／升级依赖、操作用户库、启动开发服务器或调用真实模型。既有未跟踪进度文件保持。

## 验证与风险

- 先扩现有笔记／材料／库搜索夹具，用独立手写正文确定命中及位置，不以索引输出反推预期。代表样本覆盖四种来源、独立／子笔记、空正文、中文短词、NFC、特殊字符、分片边界、长页、无文字层及损坏／不支持材料；排序／归组／分页验稳定成员，文案只验关键语义或错误码。
- 独立核对保存后旧词消失、新词需更新、父子回收／恢复／永久清理、外链移位／外改、笔记外改、同名新对象及查询交付前变化。故障注入覆盖准备／查询中撤权、原Agent结束、解析崩溃／停止未确认、受理或发布后丢回执、同身份异参、任务重启只读及迟到取消。
- 真实v9库升级、备份后的原库更正、独立恢复及新身份授权。备份SQL逻辑读取核派生正文为空，副本原任务notFound，缺失外链不靠缓存返回；重建得到相同存活权威材料引用。派生索引损坏不能破坏普通目录／笔记读取。
- 公共RPC测试走真实broker／client／library及真实内部解析进程。Agent工具走真实harness和受控模型HTTP，仅核工具结果、最终库send及原项目身份；不运行付费模型或称科研质量通过。Browser和Electron经真实入口准备→查找→打开→分页→取消／重启核查，核原composer、题录草稿及当前选择，按UI流程保留浅深／窄空间画面。
- 负载使用1千／1万正文对象、每份约8KiB、固定中文／英文及低选择性短词，另有受控长PDF／EPUB。记录硬件、Node／SQLite、分片数、索引体积、冷／热、并发及进程归属。5次校准后20次温查询，预设普通查询SQLite阶段P95≤250ms、并发短库RPC P95≤300ms、两宿主搜索到结果P95≤1000ms；取消受理P95≤300ms，既有解析升级停止等待本机测试≤5秒且必须确认实际退出。低选择性短词允许明确resourceLimit，但不得导致宿主超过响应预算或报无命中。索引总耗时／峰值内存／增长率记录为诊断，不以没有固定吞吐门槛规避交互与取消验收。
- 运行实际变化包构建、desktop及tools类型、契约映射一致性、变更文件Biome、架构守卫、定向kernel和双宿主UI，再严格OpenSpec校验和diff检查。使用已安装node入口，避免触发依赖同步；全仓已知lint问题与本改动分开。关键授权、删除和备份清理由独立审查核对真实代码及运行结果。

短词是有界扫描，正文量大时需缩小范围；协作SQL预算是软期限，若实测原生FTS或归组超过宿主门槛，则在本change交付前改为复用受管进程机制执行重查询，并补同源IPC及独立验收，不以“已做超时检查”宣布通过。需要新增依赖或扩大架构授权时先交回具体方案，不隐式安装。

## 待办边界

分析成果／主题检索、嵌入融合、跨层条件、全文保存搜索及检索结果直接交给综合均由后续有界change承接。本片不关闭整个F批，也不扩展Windows／macOS或实际分发包承诺。实际成果与验证范围见[交付记录](delivery.md)，任务进度见[tasks](tasks.md)。
