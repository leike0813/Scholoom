# 实现设计

## 变更总览

主线选择investigation的方案A：保留`scholoom.literature-analysis@1`的项目交付，显式核验并接纳为独立库知识成果；保存本身不调用模型。笔记已在dev e130cfd接入、9c4f764同步规格归档，库为v7；后续以实际代码为准。

```mermaid
flowchart LR
  Entry[自然对话明确保存或人工成果入口] --> Research[research 接纳编排]
  Research --> Facts[harness 原指令 run 与宿主原库绑定]
  Research --> Files[projects 原角色 FileEdit 与内容依据]
  Research --> Library[library 分析成果权威]
  Library --> Storage[本库元数据 已提交内容与修订]
  Discover[库详情 与 Agent 同源发现] --> Library
  View[共同只读资源视图] --> Library
  Library --> Lifecycle[原回收 备份 独立恢复]
```

## 方案与接口

### 原库身份先补齐

现有library附件ref没有libraryId，GraphBinding仅保存原材料ref/basis；会话级catalog-library-context不能证明某次旧执行的原库。先在现有graph binding与内部registered初始化契约增加可选原库身份，由宿主在新执行受理核材料时绑定，随现有runs.value持久保存，不新增表、不修改图stateFormat或源包。核查前后库身份必须一致；执行和重启读取不得重新绑定。来源不含库材料时不制造库身份。

该字段不进入人工research.requestGraph或模型可选配置。harness.startGraph由宿主管理，不能信任调用方自述身份；续做、同指令重试和恢复副本沿原绑定核对。旧记录保持可读／可执行的既有契约，但缺原库证明时不能接纳成新库成果；当前library.status、文件相同和会话后来绑定均不补造证明。

首片采用可选`libraryId`，在graph-contracts同源复用到GraphBinding和内部registered初始化；启动选择保持独立严格schema，不接受该字段。harness通过宿主注入的窄材料核验回调取得`libraryId`及同步提交复核闭包；回调不是RPC参数。回调核本次全部材料ref／basis、库read／send及库身份，note资源同样核其显式库身份。原绑定随接续和原调用新尝试传给worker，旧记录缺省保持。异步期间若原指令已被受理先返回原回执，材料选择或工作已变化则拒绝，不把核验结果套到另一调用。已有绑定在实际执行前及后续受保护操作继续核当前库，静态证明不替代实时授权。

### 独立成果及版本

library拥有分析成果稳定身份、单调修订、当前已确认内容、用途、方法、来源与可信操作者。用途明确区分通用和具体问题；同一成果对象的用途与方法固定，更新须显式指向该对象及原修订。不同用途／方法另建对象，不依据最近时间或正文相似度认领。原修订保持可核查，项目采用指针绑定明确库身份、成果身份和修订；正常更新不自动改项目判断。

正文为已核验的开放Markdown／JSON产物，保留digest、评分、参考文献、引文分析及匹配元数据的真实角色文件，配套引文Markdown和process.md按实际输出保留。完整模式与score_only各自沿原图必需角色判断，不能把仅评分标为Digest，也不把候选／缺项标为完整成果。成果不是附件、笔记或题录abstract，不复制源过程SQLite，不提供首批任意编辑正文或任意文件夹导入。

公开接纳入口位于research，输入为稳定请求身份、原调用／run及明确用途或目标成果修订；原执行、材料、模型和角色保存证明由宿主取回核验，调用方不能直接提交可信出处或自由正文冒充原图成果。核验沿graphCalls、harness.executions与verifySave／FileEdit真实内容依据；research不读取其他领域数据库，library不读取项目或harness数据库。库内部接纳端口只接收宿主核验后的有界快照，实际DTO由protocol唯一声明，GUI和Agent共用。

接纳身份冻结选择、用途、目标修订及已核内容；同身份异参拒绝。library先写并sync候选，再在事务中复核授权、对象状态和修订后发布完整版本与回执，失败保持旧版本。库提交和项目采用关联分开核查；关联失败不删除已入库成果，按原请求身份查询并补关联，不重跑原图、不重复新建。项目原输出保留为原执行依据，入库后读取不依赖原项目仍在或当前文件未修改。

```mermaid
sequenceDiagram
  participant U as 用户或Agent明确接纳
  participant R as research宿主编排
  participant H as harness及projects事实端口
  participant L as library
  U->>R: 原调用 run 稳定请求 用途及目标修订
  R->>H: 原库绑定 材料及实际角色保存核查
  alt 缺证明或未核实成果
    H-->>R: 明确缺口
    R-->>U: 拒绝接纳 保留原分析
  else 事实与授权有效
    H-->>R: 同次核验快照
    R->>L: 已核有界内容及出处
    L->>L: 候选sync 授权及CAS 发布回执
    L-->>R: 已保存身份与修订 或可核查失败
    R-->>U: 库结果及项目采用关联分别表达
  end
```

### 第2组的同源接口与独立交付

原库身份首片89a62c9已经由主线接入验收；下一写者为literature-workbench，独占第2组及必要的领域协议、薄宿主注册。先在`packages/protocol/src/library-analysis.ts`声明DTO并从library导出，后实现库深模块；不引入新包，不借笔记／附件身份，不提前接科研编排或共同ResourceRef。下表的名称是本轮确定的接缝，后续调用方复用同一声明。

| 操作 | 输入与结果责任 |
| --- | --- |
| 内部`library.acceptAnalysis` | libraryId、requestId、analysisId、sourceId、expectedRevision（新建0）、purpose、method、provenance及完整模式要求的contents；返回独立成果身份、修订及稳定回执。只列入libraryModuleOperations，不进入公共business操作或Agent工具；宿主核验编排在第3组接入前，不提供人工自由提交正文的入口 |
| 公共`library.analyses` | 明确libraryId，可按sourceId过滤，offset／limit默认25、最多100；返回有界摘要和继续位置，不取正文 |
| 公共`library.analysis` | libraryId、analysisId及可选revision，缺省读取该对象当前已提交版本；返回元数据、各角色内容依据／大小、独立sourceStatus及与所示内容同次观察的trashRevision，不批量返回正文；共同回收条件操作使用trashRevision，旧版本的token不能回收当前新版本，内容revision不因回收／恢复伪造新内容版本 |
| 公共`library.readAnalysis` | 明确libraryId、analysisId、revision、role及文字offset／limit；返回已提交UTF-8正文片段、basis及实际范围／继续位置，单片最多256KiB，位置语义沿共同文本读取 |
| 公共`library.analysisReceipt` | libraryId及原requestId，只查原结果；缺请求明确未找到，不能创建、重放或把同文认作提交成功 |

analysisId／requestId使用调用方稳定UUID；同对象revision由库从1递增，不让调用方指定新修订。purpose为通用或含明确question的定向用途，method保存graphId／version及源包／runner版本，同对象两者固定。provenance保存原库与sourceId、唯一库原文ref／basis、原project/session/invocation/instruction/run、实际模型的公开配置及实际读取范围，复用已有schema；不保存凭据、endpoint或原会话全文。模型缺证不能猜补默认模型。每个版本保留本次真实provenance，历史内容及用途不被后续提交覆盖。

contents按原图角色`digest/references/citations/matching/citation-report/score/process`唯一登记；full需要全部七项，score_only只接受score和process。每项原字符串内容保持，格式由角色确定，JSON先验证可解析，不重排字段或改写正文。沿当前resources.create每项262144 UTF-16单位的产物上限设置同源容量常量，并检查UTF-8字节、总量与元数据预算；超限整体失败，不能截断成成功成果。内部写入为进程内broker，不把全部正文挤入公共RPC帧；公共读取始终分页。文件名由库生成，输入不带原生路径。

库检查当前库／题录／原附件版本及创建时有效授权；候选准备后、发布临界区及回执返回前复核。内部提供者只接受宿主绑定的research身份，并沿宿主保留原human／agent操作者与有效授权闭包；公开RPC和模型不能自行取得该身份。第2组可以用真实broker及受控宿主核验端口独立验证，不将合成provenance算成真实科研端到端验收。

成果内容revision仅随已提交版本递增；活动对象的trashRevision由当前内容revision与最近回收记录revision之和派生，任一变化都使条件依据前进。回收后恢复／永久删除使用回收记录自身revision；恢复后再次操作先读取新的trashRevision。两者沿同一事务核查，不增加第二对象权威，也不以max掩盖较小的内容修订变化。

analysisState从本域当前活动且已提交成果派生：完整成果为generated，仅有评分为scoreOnly，没有为notGenerated；它不代表原材料可读。精确元数据提供sourceStatus，复用现有附件检查和删除证据；已保存正文读取不因原附件单独失效而被抹掉，实际取原文仍遵守原引用矩阵。失败更新不切换原成功版本。该投影不改变题录revision或把笔记／abstract算作分析。

第2组落实v7之后唯一迁移、独立生命周期和快照备份，模块级可独立读取、诊断及恢复；第3组再以真实原调用核验填充内部接纳输入。现有父题录／笔记／批注行为必须保持，字段与上限只在protocol维护一份，不把完整对象复制到项目或建立反向索引。

### 第3.1片：核验原图后显式接纳

第2组接入后，由research-graph-runtime先独占3.1，复用实际`library.acceptAnalysis`和宿主`acceptVerifiedAnalysis`，不再造接纳文件存储。公共操作定为`research.acceptAnalysis`：projectId／sessionId表示当前接纳范围，originSessionId／invocationId／runId指向已完成的原图；另含libraryId目标、requestId、analysisId、expectedRevision和purpose。请求不含正文、actor、method、model或自报provenance。Agent工具按当前可信会话绑定调用；人工RPC消费相同操作，普通页面不要求填写这些内部字段。

当前调用上下文始终是当前操作者和当前有效执行，不能换成原图run来取得授权；只支持同项目接纳，允许原图在同项目的另一会话。原图run／instruction／材料及真实FileEdit由核验端口取得，出处保留原身份，操作者记录当前调用身份。原库缺证、恢复副本未核查、执行不完整或真实角色不符、模型／源版本缺证及内容依据不符均明确拒绝；process.md只能补充已核验原成果的说明，不能独自证明来源或用当前配置猜补模型。full与score_only沿原图配置和真实角色分别核对，不能拼接不同执行的角色。

稳定请求的最少选择元数据由research自身记录维护，复用其现有JSON记录承载、独立kind及命名空间；不存第二份库正文／回执权威，不把接纳记录当新图执行。原图和材料查询严格按原kind筛选，恢复副本保留历史且不自动认领旧接纳。首次接受后冻结目标、原调用、用途及原修订；同request异参拒绝。库已有提交时先核原请求及确切成果修订，不因原项目产物后来移走而重跑或重新发布；prepared／效果未知只查原身份并如实返回，不自动生成新请求。

项目采用关联使用公开过程Markdown，只保存库成果身份、确定修订及采用用途／依据，不复制分析正文。位置固定为`research/analysis-adoptions/<requestId>.md`，使用原项目文件创建／回执保护，已有不同内容不覆盖；同一请求不另选新路径。库结果和该文件关联结果分别返回：库已提交而文件未确认时仍保留库成果，按原操作身份核查，不删除成果或凭同文认领。该文件不是库到项目的反向表，也不要求库依赖它才能读取。后续3.2再接正式analysis资源ref，3.3再给图成果人工动作和库发现入口；本片只交付同源操作、自然对话工具与真实内部接线验证。

3.1拥有research公共契约及生成映射、research编排／自身记录、kernel application实际事实与发布端口、harness的单一新工具入口及对应测试。manual既有适配由主线保持，library存储／迁移不并写；3.2暂不与其并写harness或application。若遇真正缺失的原执行事实，明确报告实际不支持范围，不能靠合成provenance、自报字段或运行新模型掩盖。

### 第3.2片：独立只读资源

在共同ResourceRef及locator追加`{source:'analysis',libraryId,analysisId,revision,role}`，修订必须明确，角色与成果契约共用唯一schema片段；不重排既有分支或制造resource与library-analysis的运行时循环。正文basis直接来自指定角色的manifest，不用当前修订或原项目文件替代。ResourceAccess经既有`library.analysis/readAnalysis`核确切版本与角色、复用UTF-16分片及字节上限，Markdown／JSON按共同文本资源呈现，只读；save、执行、阅读记录等资格不因可取文扩大。正文可用性与原文健康保持分离。

literature-workbench拥有本片protocol资源schema与窄端口、editor ResourceAccess、宿主资源／报告授权及装配、harness资源使用／后续模型外发核查、科研content-read身份键、architecture和必要客户端／资源key适配。显式穷尽新增union的所有调用方，尤其原else默认附件／render及报告分支；分析按库read/send分类，人工读取与Agent外发分别核查，返回前复核原库、有效执行与删除状态。分析作为后续图材料仍不是原分析核验器要求的库原文附件，不能获得新的接纳资格。不改3.1或library存储／迁移权威。

renderer只做共同资源身份、tab key及必要类型穷尽适配，不增加题录发现区或人工接纳动作；这些沿3.3及所属UI规范后续接线。新增key须包含库、成果、修订、角色，不干扰原会话、工作域和草稿。该片不与RIS writer并写editor bibliography/runtime、公共editor契约或生产书目装配；生态线本轮只接六包与独立writer模块。

复用resource-access、library-analysis-rpc／protection、context-resources、tab-state和报告资源测试，按行为补最少回归：确切旧修订及角色、UTF-8／base64有界读取、写入拒绝、父子回收、源附件失效后历史正文、异步撤权／换库与Agent后续send复查。使用真实broker／库／资源；需受信库夹具时明确其边界，不用合成出处冒充新科研验收。源码重建后检查全套消费者类型与架构，3.2通过后独立提交即停，3.3／4不提前勾选。

### 第3.3片与4.1：明确保存和跨项目重开

literature-workbench在既有GraphRunContent的run级成果区接一次人工保存，经MessageFiles／AgentOverlay／当前WorkbenchSession传入真实操作；自然对话继续原accept_library_analysis。默认新建通用成果，可明确填写项目采用用途，原图的分析语义不因此改变。人工操作绑定run.graph.libraryId，不提供目标库／方法／版本选择；当前库不符或原图不具接纳条件时显示真实障碍，不回填证明或自动运行。

从run.graph.originInstructionId查原调用，在既有research.graphCalls增加可选instructionId精确筛选；与invocationId同时给出时取交集，仍限定原project/session及原分页上限，查询不创建执行或接纳。UI只在原成果动作中按确切instruction查一页，不为取得invocationId遍历全会话。冻结原调用、run、当前接纳范围及purpose后生成requestId/analysisId UUID，新建expectedRevision=0；复用现有drafts保存原请求至确认或明确放弃，未知保持原身份，已提交按原库回执与采用关系核查，不以本地草稿作为成果权威。

CatalogItemPane新增惰性“分析成果”块，library.analyses按libraryId/sourceId每页25条，展开时才调library.analysis读取确切修订与角色，正文走3.2资源。默认展示用途、完整／仅评分、保存时间；角色使用科研名称，来源健康独立提示，不输出内部ID或原始provenance。使用现有库选择、事件及共同资源打开回调，不另建library状态或反向项目映射。正常、空、等待、权限／原库缺证、未知、库成功而采用失败、切换／刷新及迟到回执均按所属对象反馈，原composer和文件草稿不动。

本片拥有上述UI、最小graphCalls过滤契约／实现及原测试、本change、相应静态UI夹具；不改manual、editor、library存储、RIS组件、依赖／lock或architecture。UI规范由主线先更新docs/ui-design/README.md，两条产品线不并写该文件或共享样式；先复用既有token和按钮／Dialog，确需共享变更交回主线。复用tests/ui/literature-analysis.spec.ts及既有库／资源路径，真实用户入口运行full与score_only、人工或对话明确接纳、另一会话／项目发现重开、移走原项目产物仍可读库正文。内部Graph／Python／worker／broker／SQLite真实，模型HTTP可受控；新增关键权限／跨模块接口独立审查。分别完成3.3与4.1后独立提交即停，4.2及归档由主线在最终接入后处理。

### 生命周期、资源与用户入口

成果作为独立可回收对象接入原LibraryTrash；父题录回收阻断其正常读取，恢复父不恢复此前独立回收的成果。永久删除成果清理其修订／候选，永久删除题录按页清理所属成果，最少删除事实和可信操作者保留。原附件单独删除、缺失、外改或失联不删除已保存分析；历史正文与原文健康状态分别表达，读历史分析不声称重新读到原文，后续依赖原文的工作继续沿材料引用行为矩阵处理。没有fallback或库到项目的反向映射。

备份只复制快照已登记的成果及修订，缺项明确列出；独立恢复使用新库身份、默认重新授权，保留历史出处而不冒充原库或重新认领接纳请求。恢复结果可作为历史成果读取，新增接纳仍需当前有效来源证明。

新正式只读资源分支包含库身份、成果身份、确定修订及角色，不借note或library附件ref。发现列表有界、不预读全文；正文复用resources.describe/read/document及共同格式视图，精确读取可分页，结果返回前复核授权。Agent取用遵守项目与库send；人工打开不切换harness工作域、会话或指令草稿。

首批用户路径为：从自然对话明确保存已完成分析，必要歧义通过现有会话确认；另一会话／项目在库题录详情发现并打开该成果。人工保存可沿既有科研成果记录提供动作，不要求用户选择Graph／版本、填写JSON或理解内部ID；入口须与同一接纳操作接线。UI模式先更新所属规范。最终操作名、字段和分页／容量沿protocol及已有边界落实，不维护第二DTO来源。

## 文件变化与所有权

- 图／接纳线拥有本change的specs／design／tasks及科研编排实现；首片先交付宿主原库绑定、同指令接续与重启核查。涉及`packages/protocol/src/graph-contracts.ts`、内部初始化、`packages/harness/src/runtime.ts`、`apps/kernel/src/application.ts`及既有execution-history／registered回归。
- library后续唯一写者负责新分析成果module、`schema.ts`、下一迁移、catalog／trash／备份及对应protocol；笔记已占0006，不抢迁移号、不再造笔记机制。实际新职责成立后才提取共同文件发布代码。
- 接纳编排扩展research及宿主窄端口；跨模块装配、共同protocol、architecture和生成映射由主线顺序整合。没有明确交付接口前不让多个树并写这些文件。
- 共同资源／库UI在库领域接口接收后实施，涉及editor ResourceAccess、资源key／tab及题录详情；修改前核对UI规范。界面不展示原始执行JSON及内部ID。
- `docs/development.md`更新真实入口并消除“生产Graph注册集合仍为空”的漂移。正式规格在实际交付后同步归档。

## 验证与风险

复用execution-history、registered-graph／context、literature-analysis、library-notes／trash／迁移／resource-access及双宿主静态产品夹具。先核新执行原库身份、同指令重试、接续和重启持久性、库切换拒绝与旧记录不补造；再核完整与score_only接纳、稳定请求异参、CAS／撤权、文件发布和回执未知、角色依据更改、父子回收及精确删除、备份独立副本、源材料状态与历史正文分离。预期来自已确认契约及独立样本，不用新实现生成期望。

整合从真实产品入口发起分析并明确接纳，另开会话／项目从库发现和重开，原项目文件移走后库正文保持。内部使用真实worker／broker／SQLite／资源，模型边界可受控替换；不重复当前MiniMax科研质量验收，不借外部Agent代写成果。Linux双宿主与其他平台实际分发分别声明，关键数据保护和跨模块接口安排独立审查。

## 待办边界

Graph直接向库交付的新版本、全局直接分析、自动维护、检索索引、线上获取及自由编辑知识成果后置。旧执行缺原库证明时保留原项目成果，用户可明确发起新分析；系统不自动重跑。
