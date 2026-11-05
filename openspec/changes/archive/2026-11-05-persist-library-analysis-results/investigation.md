# 调查依据

2026-11-05主线补核：笔记已合入e130cfd并于9c4f764同步规格归档，实际库版本为7。主线选择方案A，当前设计及接口责任见[design](design.md)。新增只读调查确认runs.value可持久保存GraphBinding，但graphBindingSchema／registeredGraphSchema没有原库身份；旧材料ref只有attachmentId／materialVersionId，不能用当前library.status或会话级catalog-library-context补造某次旧执行的原库。最小接缝是宿主核材料时为新执行绑定库身份，沿原run持久化、接续及历史查询保留；无需新增表或改变图状态格式。事实入口为packages/protocol/src/graph-contracts.ts、packages/harness/src/runtime.ts的send／executions及apps/kernel/src/application.ts的authorizeGraphMaterials。下文保留2026-11-04调查时的源码快照和候选比较，旧版本与“待主线决定”仅描述当时状态，不覆盖当前design。

## 当前事实与复用选择

### 基线、证据与结论

2026-11-04，本树 HEAD `eb084c1e84a622526411237a794e8e09ccdcc9e0`；`git diff --quiet 6749cb2 HEAD` 确认已跟随 dev 的源码树。调查前 Git 干净，无 `.codegraph/`，使用源码搜索。`openspec list --json` 确认 root 为本树；已取当前 proposal／investigation instructions 并读取 proposal。仅静态调查及文档检查，不使用 dist、不构建、不运行模型、服务或业务测试。

**已足以提出接缝选择：建议先核验 `@1` 的真实项目产物，再由用户明确接纳为 library 知识成果（方案 A）。** library 的成果持久化、来源核查、发现读取、删除及备份覆盖是缺口；分析语义和共同执行已有实现。方案 A／B 都尚未定案，下面列明阻塞最终 design／specs／tasks 的主线决定；本轮不越过该阶段。

依据等级：

- **当前源码事实**：下列路径均在本树，行号仅用于本次基线定位。库部分由只读 scout 调查，父代理抽查了资源引用、schema 版本门、备份和永久清理。
- **历史实跑及用户接受**：[原 delivery](../2026-11-04-convert-literature-analysis-to-graph/delivery.md#实际验证)记录生产接线的受控 HTTP 模型验证和独立应用的真实 MiniMax 验证，两层分开。生产内核定向组合最终 36 passed，Browser／Electron 自然对话 2 passed；真实完整分析与 score_only 从原失败现场接续完成，用户接受当前效果。不能表述成“真实模型在生产 GUI 完整路径已全部实跑”。本轮交接再次确认验收有效，不重开质量阻塞。
- **当时的并行候选**：[笔记 proposal](../2026-11-05-add-library-notes-workbench/proposal.md)和[design](../2026-11-05-add-library-notes-workbench/design.md)用于原冲突调查；观察时仍是活跃未合入工作，文档记录基线 `1be5fc3`。后续实际接入和验收见同一归档delivery，当前接口以代码为准。

### 已确认方向与当前正式契约

已读取 [#33](../../../../.scratch/scholoom-foundations/issues/33-layered-literature-knowledge.md#answer)、[#34](../../../../.scratch/scholoom-foundations/issues/34-analysis-synthesis-maintenance.md#answer)、[#35](../../../../.scratch/scholoom-foundations/issues/35-research-workspace-context.md#answer)，及[文献域 #02](../../../../.scratch/domain-development/issues/02-literature-knowledge-scope.md#answer)、[项目域 #03](../../../../.scratch/domain-development/issues/03-project-research-assets-scope.md#answer)、[科研域 #04](../../../../.scratch/domain-development/issues/04-research-methods-scope.md#answer)的已确认部分：

- 可复用分析归 library；项目保存采用指针、采用理由和自己的判断；research／harness 保存原调用及实际执行，不复制库当前正文。库不保存项目反向引用表。
- Digest 与 abstract 分层；通用及面向问题的分析可以并存，须保留目的、方法、来源、版本与条件。执行完成、可读和科研充分性分别表达。
- 上次成功成果与当前更新障碍分开。正常知识修订不自动改写项目判断；材料异常按唯一[引用矩阵](../../../../.scratch/domain-development/issues/03-project-research-assets-scope.md#材料引用行为矩阵)办理，需要用户决定时暂停等待。禁止 fallback、自动重跑和以临时文件承担接续权威。
- 自动维护是后续方向；本轮明确裁定的首批路径只含手动分析后显式保存、发现、读取和重开。

正式规格已核对：[literature-catalog](../../../specs/literature-catalog/spec.md)、[literature-attachments](../../../specs/literature-attachments/spec.md)、[research-capabilities](../../../specs/research-capabilities/spec.md)、[workbench-resources](../../../specs/workbench-resources/spec.md)。现行科研规格明确首批 `@1` 保存项目文件，资源首次创建明确不创建库分析；库规格中的“分析是否生成”独立表达尚无成果实现。因此本切片需要新增契约，不能把既有 write 授权或 `resources.create` 解释为已经支持库知识写入。

### 当前源码调用链

```mermaid
flowchart TD
  Request[自然对话交接或可信 research.requestGraph] --> Runtime[ResearchGraphRuntime 受理及原调用记录]
  Runtime --> Harness[harness.startGraph 真实 run 与原指令]
  Registry[research-graphs/index.ts 同源描述与工厂] --> Runtime
  Registry --> Factory[literatureAnalysisFactory]
  Harness --> Factory
  Factory -->|ref 与 basis 取文| Resources[executionResources 与 ResourceAccess]
  Resources -->|唯一库附件或项目文本 PDF| Owner[library 或 projects]
  Factory -->|局部语义节点| Consumer[共同 AgentConsumer 模型 预算 指令消费]
  Factory -->|execution.literatureRuntime| Bridge[LiteratureRuntime 受管确定性 Python 桥]
  Bridge --> Source[固定源 runtime 私有过程 SQLite 及渲染]
  Source -->|六类开放产物| Factory
  Factory -->|稳定操作身份创建并读回| Project[项目文件及 FileEdit 成果关联]
  Project --> Query[research.graphCalls 复核原运行及角色交付]
  Query --> Checks[assessGraphDelivery]
  Project -.->|库接纳尚未实现| Knowledge[library 知识成果]
```

实线来自当前源码，虚线只标缺口。来源与复用范围：

| 位置 | 已实现事实与可复用内容 | 接入限制 |
| --- | --- | --- |
| [kernel 注册](../../../../apps/kernel/src/research-graphs/index.ts)、[worker 注册](../../../../apps/kernel/src/execution-graphs.ts) | 描述和 GraphFactory 同源，生产集合含文献分析 `@1`、项目综合 `@1/@2` | 不需要另一套图目录或能力调用；综合审核不成为保存单篇成果前置 |
| [GraphFactory](../../../../apps/kernel/src/research-graphs/literature-analysis.ts)（33、79、191、306、409、442 行） | 项目工作域、唯一原文，取文→固定阶段→共同语义 consumer→确定性桥→受保护保存→等待／交付；开放配置为 outputDirectory、language、scoreOnly、identifier | outputDirectory 必须已存在；不接受 task-input。只有文本／PDF，PDF 最多 100 页；目前不接受全局工作域。purpose 尚非类型化分析配置，不能添加未开放参数 |
| [harness consumer](../../../../packages/harness/src/execution-driver.ts)（331–427 行）、[runtime 桥绑定](../../../../packages/harness/src/runtime.ts)（1897 行） | 用同一模型、额度、checkpoint 和指令消费；宿主绑定 originInstructionId | 不能为保存到库再开一个模型执行器，不能从模型载荷信任执行身份 |
| [宿主装配](../../../../apps/kernel/src/application.ts)（106、184、369 行）、[LiteratureRuntime](../../../../packages/research/src/literature-runtime.ts) | 原目录在项目 `.scholoom` 内，归会话和原指令；核真实执行及原材料，解释器显式配置，源快照最多 8 MiB；pending 先持久化，未知不重放 | Python 工作目录、脚本、凭据不由产品参数指定；源 DB／source.json 不作为 library 仓储 |
| [科研调用查询](../../../../packages/research/src/graph-runtime.ts)（277–445 行）、[交付检查](../../../../packages/research/src/graph-delivery.ts) | 从原 invocation／instruction 找真实 run，核实际输入读取、角色保存、关联和完整读回；科研充分性为 notAssessed | 查询当前仍会复核来源与项目产物；原项目被恢复或产物变化可使当前 check 不完整，不抹除历史保存事实 |
| [verifySave 装配](../../../../apps/kernel/src/application.ts)（184–235 行） | 以原 FileEdit.afterEvidence、可信 execution origin、run 和 project.artifacts 核保存及关联 | 当前只确认 project 资源。`ResourceSaveResult` 虽是共同形状，也不能据此认领库保存；这是方案 B 的实质公共缺口 |

### 源版本、许可与公开产物映射

沿[应用 README](../../../../packages/research/workflows/literature-analysis-graph/README.md)及[源契约映射](../../../../packages/research/workflows/literature-analysis-graph/CONTRACT.md)复用：独立源包提交 `c5951a302ef052dee67f8acec2ca570eda4b7851`，runner **1.2.0**；当时上层 zotero-agents 提交 `2b4d611c8`。源许可 AGPL-3.0，Scholoom 声明 AGPL-3.0-only；源快照保持完整，必要来源和许可继续随分发保留。本次不迁入新上游代码，不修改该快照。

下表的 `references/` 和 `assets/` 均相对 `packages/research/workflows/literature-analysis-graph/source/literature-analysis/`；表格是实际产物映射，**不是拟定库 DTO**。四类知识内容使用六份公开文件表达，另有一份 Scholoom 过程文件。

| 源公开路径字段 | 固定文件／生产角色 | 内容与核查来源 |
| --- | --- | --- |
| digest_path | digest.md／digest | `references/digest_generation.md` 与 `assets/render_schemas/digest.schema.json`：模型提交五槽位和分章节内容，源模板渲染 Markdown；库保存实际公开正文，不把 DB 内部 digest payload 声称为已开放产物，不由 abstract 补造 |
| literature_score_path | literature_score.json／score | `assets/render_schemas/literature_score.schema.json`，公开对象 schema 为 literature_score.v1；模板直接输出对象，源校验时使用 `{literature_score: 对象}` 包装，不能错误地要求公开文件本身有此包装 |
| references_path | references.json／references | `assets/render_schemas/references.schema.json`：source_reference_artifact.v1，含原始参考文献及规范化表达；内部 sourceReferenceId 不能当作 Scholoom 的 sourceId，不自动收录被引条目 |
| citation_analysis_path | citation_analysis.json／citations | `assets/render_schemas/citation_analysis.schema.json`：citation_analysis_artifact.v1，保留 scope、mapping_reliability、reference_extraction、items 及 unresolved；不把局部范围或空映射包装成全文分析 |
| citation_analysis_report_path | citation_analysis.md／citation-report | 源模板的人类可读表达，与 JSON 成对归属同次成果，不独立再分析。output.schema.json 的描述提到 report_md，但当前 canonical JSON schema 无该字段，实际 runtime_db.py 的渲染上下文亦不输出它；接纳应保留实际文件，不能为满足旧描述伪造字段 |
| literature_matching_metadata_path | literature_matching_metadata.json／matching | `assets/render_schemas/literature_matching_metadata.schema.json`：literature_matching_metadata.v1，key_terms／methods／problems／datasets／exclude_terms。保留源数据；存它不等于实现语义索引 |
| 无源字段 | process.md／process | TS 工厂在 314–332 行生成，含原 ResourceEvidence、图身份／版本、源 provenance 和 contentReads；只作原过程依据，不是完整库 manifest 或可信执行收据 |

直接映射见 [product_runtime.py](../../../../packages/research/workflows/literature-analysis-graph/skill_graph/product_runtime.py) 的 ARTIFACTS 与 `_artifacts`（20、591 行）：单公开产物最多 256 KiB，总量及 stdout 最多 1 MiB，检查私有目录归属及 UTF-8，返回角色／文件名／内容。TS 图再次检查模式和数量，完整模式六份加 process，仅评分模式 score 加 process。源 [output.schema.json](../../../../packages/research/workflows/literature-analysis-graph/source/literature-analysis/assets/output.schema.json) 不能代替对实际角色、保存收据和正文的核查。

原 delivery 的真实样本为 Sandve 等（2013）*Ten Simple Rules for Reproducible Computational Research*，使用 MiniMax-M3.1-Flash 中国区；原文、成功及失败现场保存在 `/home/joshua/.cache/scholoom/literature-analysis-graph/runs/`。完整成功目录 `full-pdf-clean-uvoriosz/reruns/20261104T053742Z-a296d9`，评分成功目录 `score-pdf-64vmen5q/reruns/20261104T053740Z-07b8b1`。原验收核过非空绝对产物路径、源 schema 和 result mirror；引文范围为 Introduction 第 11–23 行、14 项。这里引用已归档记录，未重读缓存或重新运行。作者／页码、评分适用性、匹配元数据和源公开引文字段等已知观察照原 delivery 保留，不手改产物或 DB 来提升“质量”，也不以此阻断本切片。

### 库身份、文件、版本与生命周期接缝

| 问题 | 本树已实现事实 | 对知识成果的真实缺口 |
| --- | --- | --- |
| 库／文献／材料身份 | [catalog.ts](../../../../packages/library/src/catalog.ts) 的 initialize／source／material／prepareMaterial 与 [schema.ts](../../../../packages/library/src/schema.ts)：库 identity、sourceId、attachmentId、materialVersionId 分开；材料创建即分配身份，实际字节另核。字段不是 contentVersion | 新成果须有自己的稳定身份及版本语义，不能复用附件／阅读记录身份。分析目的、方法、实际材料版本和局限不能只保存在临时 DB |
| 原库归属证据 | [resource-contracts.ts](../../../../packages/protocol/src/resource-contracts.ts)（4–26 行）：library ref 只有 attachmentId／materialVersionId，basis 为材料版本；没有 libraryId。[harness runtime](../../../../packages/harness/src/runtime.ts) 的 rememberCatalog 为题录上下文另存会话库身份 | 题录上下文绑定不等于每个历史 Graph 材料都已有原库证据。新接纳须明确核验库身份；不能把当前 status.id 回填为旧执行的已知事实。历史缺证支持范围须由主线定，不按 DOI／文件名／内容相似度推定 |
| 附件文件归属 | [material-files.ts](../../../../packages/library/src/material-files.ts) 的 capture／read／relocate／discard；托管路径按附件身份定位，hash 核材料内容，外链同内容重定位保留版本 | 可复用受保护文件原语和版本核验思想，不能为利用附件复制器把知识成果登记成附件；不新增无用途 hash 门禁。知识文件的候选、发布与元数据提交须有同一归属和失败核查 |
| 分层状态 | [library.ts](../../../../packages/protocol/src/library.ts)（54 行）及 catalog.ts（1886 行）固定 analysisState=notGenerated；附件状态独立为 available／missing／changed／unavailable | 尚无分析列表、正文、用途区分、历史成果、当前障碍或材料依赖接口；题录 revision 不代表正文材料或知识成果的版本 |
| 回收及删除证据 | [trash.ts](../../../../packages/library/src/trash.ts) 的 apply、clearAttachment、clearSource；[library-trash.ts](../../../../packages/protocol/src/library-trash.ts) 目标仅 source／attachment。父题录回收阻断附件读取；恢复父不恢复独立回收的子对象；永久删除有 purging／pending、可信操作者和删除历史 | 新成果的可回收对象范围、父题录与依赖材料删除后的行为需定。当前 clearSource 逐表删除、永久清理按附件分页，没有通用级联；不能假设成果会自动清理。不得建立项目反向表 |
| 备份及独立恢复 | catalog.ts（1934–2051 行）SQLite backup 后按快照 attachments 分页复制 managed 字节，外链和缺失记 exclusions；恢复新库身份、默认关闭写入／外发，保留对象身份及材料版本 | 库内新成果文件不会因放进任意目录自动进入备份。需按已提交成果清单纳入内容／版本及缺项，并在独立副本重建；不能依赖原项目或源过程库。成果变更须推进库 revision／dirty，否则自动备份不会发现 |
| 迁移 | catalog.ts（155–168 行）只接受 user_version≤6，迁移前备份，升级至 6；SQL 为 0000–0005，journal 顶层 version="7" 是格式版本 | 不预占 0006 或假定 v7 布局。必须先接入笔记后重查真实迁移链、版本门与备份；当前迁移前副本仅数据库，不自动保护未来正文文件 |
| 资源读取及重开 | [ResourceAccess](../../../../packages/editor/src/resource-access.ts)（72、196、284、368 行）经所属端口 describe／read／document；库只走附件且正文只读。[manual.ts](../../../../apps/kernel/src/manual.ts) 注入窄 library 端口，GUI 与执行共用资源路径 | 当前 ResourceRef 仅 project／library附件／render，无成果分支；descriptor、稳定相等性、库身份、basis、外发授权和工作台重开都需共同契约。不借 project 或 note 引用兜底，不开放成果正文编辑来扩大首批范围 |

内容可读性与来源状态必须分开：已成功成果保留其历史正文，不因一次更新失败被清空；重新取用原材料仍核原身份与版本。来源删除／缺失／撤权时不能把保存的摘要当作已重新读取原文。父对象回收期间是否禁止成果正文读取、独立材料删除是否保留成果但带阻碍、永久删除的清理范围，须由主线明确为行为场景；Agent 的后续依赖工作仍按引用矩阵暂停，不因历史成果可读绕过。

### 并行笔记接入的实际依赖

笔记候选设计包含独立／题录子笔记、Markdown 修订文件、`source:'note'` 引用、LibraryNotes、`0006_notes.sql`，并改 schema／journal／catalog／trash、ResourceAccess、manual、harness 工具注册及 architecture。**这些名称及形状尚非本树可依赖的发布接口。**

接入后可评估复用的是“库文件候选写入→sync→当前授权／CAS 核对→事务发布指针、按快照备份、按对象归属清理、资源读取复核”的机制。笔记身份、编辑历史和 reading record 来源不能兼作分析成果类型、方法或执行出处。只有合入代码显现相同职责时才提取共同实现；不提前新增通用库工件框架。

真实顺序：笔记在原树完成并经 dev 验证接入 → 本树按授权同步后的真实代码复查 → 主线选择成果接缝及共享契约、安排唯一迁移写入者 → 才形成最终 specs／design／tasks 和实施授权。冲突不只在迁移号，还包括父子清理、备份清单、ResourceRef 分派、草稿／tab 相等性、工具和架构消费声明。本轮未改另一工作树。

## 影响方案的未知项与实验

### 至多两种有依据的接缝（候选）

| 比较 | A：原分析完成后显式接纳到库（建议首批） | B：新图版本直接交回库 |
| --- | --- | --- |
| 执行和保存 | 保留 `@1` 生成项目产物。用户明确选择用途及保存，科研／宿主适配核验原调用、run、角色、FileEdit 和当前原产物，向 library 交接受核实的内容及出处；library 负责自己的完整接纳与回执 | 在新的整体图版本中复用当前阶段和确定性桥，用户明确允许保存后，由独立保存节点通过 library 端口交付，不先生成一套项目当前成果 |
| 复用事实 | graphCalls、verifySave、原角色与开放文件已具备；无需更改 `@1` 的状态格式或源快照 | 源桥已经返回角色／内容，GraphFactory 可组织新保存节点；共同 consumer 及等待机制仍复用 |
| 新增职责 | 一个 library deep module 集中承担接纳、版本／用途、发现读取及生命周期；来源核验在科研／宿主 Adapter，library 不直接读 research／harness／project 数据库。GUI 与 Agent 跨同一 Interface | 同一 library deep module 仍需要；另须共同图结果支持库资源的真实保存和交付核查，替换现有仅 project 的 verifySave／关联假设，登记新版本并保护旧调用 |
| 两份正文的含义 | 接纳后库内成果是可复用知识权威；原项目文件仅保留原执行交付的历史依据，后续采用使用库指针。后改原文件不自动更新库，不能使它成为库读取 fallback；这是有意接纳，不做双向同步 | 可少一次项目中间输出，但过程存储、来源／执行追溯、库成果关联及 checkpoint 接续均需重新核对 |
| 失败及回执 | 项目分析交付与库接纳各自可查。库失败不取消已完成分析；库已发布但回执／项目指针关联未知时保留库内容，按原保存身份只查原结果或补原关系，不重跑图、不凭同文认领 | 库保存失败进入本版本真实等待，已成功角色保留；须定义部分库角色交付和整体成功，不得以旧项目成果填补 |
| 首批范围及代价 | 建议仅接纳可核原库身份、唯一库原文及原材料版本的已完成完整分析／score_only；不开放任意项目文件或脱离原收据的文件夹导入。无需为库保存再调模型 | 仍可限项目工作域。若要求全局会话直接分析，还需迁出当前项目目录及执行绑定，明显超出“存已有成果”的最小切片；本轮不顺带承诺 |

两方案共同必须满足的接纳语义：以稳定请求身份冻结本次选择和实际内容，核原库／文献／材料及版本、模式与必需角色、原执行出处，按调用方核当前有效读写及适用的外发权限；并发提交或未知回执先核原结果，同身份异参拒绝。完整模式不能少接纳某个必需角色后仍标整体成功；score_only 不创建 Digest。文件候选、领域发布和后续项目采用关联分别核查，确认完整成果后才切换对应用途的当前成果，失败保持上次成功。目的／方法不同的结果并存，不按最新时间覆盖。

这些是待规格化的语义，不是新操作名或字段定义。既有 `resources.create` 仍仅用于项目；不要求库成果取得 project.artifacts 关联才可读取。library 模块可用明确的已核验输入和可替换来源核验 Adapter 独立测试，不依赖完整 harness 才能查询管理成果。

### 主线须收束的共享契约与阻塞项

| 未决项 | 已有依据／建议 | 负责人与停止条件 |
| --- | --- | --- |
| 选择 A 或 B，首批输入及显式保存入口 | 首批建议 A、库原文、完整及仅评分均按真实角色接纳；自然对话和库详情的具体动作待主线确定，用户不选择 Graph／版本／JSON。任意离线产物导入、全局直接执行不混入 | 主线作产品取舍；本树不把建议写成最终 spec |
| 原库身份及可信出处交接 | 需核原 invocation／instruction、run／实际模型、整体图及源版本、材料 ref／basis 与实际读取范围、原角色保存事实；正文局限沿实际产物。process.md 可读但不是身份凭证，不能仅解析它认领。历史缺原库身份不可默认为当前库 | 主线确定科研→宿主→library 最小同源契约及历史支持范围；不复制执行状态或 transcript，不补造未知字段 |
| 成果身份、版本、用途及替换 | 通用／定向可并存；材料版本、题录修订、成果修订分别有含义。需明确同用途“当前”切换、重复保存及用户更正范围；不预定表、列、目录或枚举 | library 负责业务含义，主线确认公共部分；笔记接入后再定实际存储 |
| 生命周期及授权 | 明确父题录回收／恢复、附件单独删除、成果自身回收范围、永久清理／删除历史、旧成果可读与当前来源阻碍。write 与 send 分开，不以保存按钮追加外发或启动新执行 | 主线确认场景；library 落实清理和备份，research 按唯一矩阵等待。不得把库来源→项目引用反向索引当依赖 |
| 共同资源与关联结果 | 成果需独立 ref／basis、只读 descriptor、有界正文／结构化读取、可重开；保存未知与采用指针未确认分别返回。恢复副本新库身份不能继续认领原请求，源执行引用只作历史出处 | 主线统筹 protocol／client／broker／resource owner；B 额外确定图交付核查，A 保持原图交付独立 |
| 笔记后迁移及机制复用 | 当前 v6、0006 未占；候选笔记拟占该步并扩展文件保护／资源。必须先看其合入结果，不能另抢相同迁移或在两树重复造发布／备份机制 | literature-workbench 完成原交付，dev 接入者验证；主线再指定唯一 schema／migration 写入者和整合负责人 |

本轮没有值得启动服务或真实模型才能回答的调查问题，未做实验。以上属于最终接口和产品取舍的显式前置，静态事实已足以比较方案；不能用试跑绕过主线选择。最终设计前须重新核对笔记及 dev 的实际版本，避免文档快照成为接口依据。

### 影响范围与后续验证依据

仅列后续可能涉及的位置，供主线分配所有权，**不是本轮文件修改清单或实施任务**：

- library：`packages/library/src/catalog.ts`、`schema.ts`、`trash.ts`、所属新成果模块及库迁移；笔记接入后确定实际复用位置。元数据、文件、删除历史、请求回执和备份必须同域维护。
- 共享契约：`packages/protocol/src/library.ts`、新增成果契约、`resource-contracts.ts`／`resources.ts`、生成调用映射；`architecture.json` 的消费范围；`packages/client` 沿同源声明接入。不为省改动复用 note／attachment 名称。
- 宿主及科研：`apps/kernel/src/manual.ts`、`application.ts`；A 的原调用核验 Adapter 和显式接纳编排，B 另涉及新 GraphFactory 注册及 `packages/research/src/graph-runtime.ts`／`graph-delivery.ts`。harness 只接同源领域工具及原授权检查。
- 编辑及工作台：`packages/editor/src/resource-access.ts`，`apps/desktop/src/renderer/src/workbench/resource-controller.ts`、`tab-state.ts`、库详情和共同资源视图。先更新 `docs/ui-design/README.md` 所属模式，再沿现有布局接入有界列表／打开动作；普通界面不展示协议 ID、原调用 JSON 或实现说明。`docs/development.md` 更新实际入口；无须复制全套架构文档。

先复用既有稳定行为测试；当前定义已查看或由 scout 定位，本轮未运行：

| 验证切面 | 可复用入口与新增行为缺口 |
| --- | --- |
| 分析 oracle | `tests/kernel/literature-analysis.spec.ts` 已按完整／score／unmapped／repair 核原角色、读取和交付；`literature-runtime.spec.ts` 核版本、授权、未知及取消。后续只增接纳行为，不复制全套源语义测试或锁定模型正文 |
| 库持久化及生命周期 | `tests/kernel/literature-attachments.spec.ts`、`library-trash.spec.ts`、`library-trash-rpc.spec.ts`、`library-record-migration.spec.ts`；笔记相关新增测试合入后再选。需验证成果重启可读、重复接纳、并发／撤权、文件发布与回执未知、父子回收／恢复及精确清理，实际恢复备份字节及缺项 |
| 原材料变化和质量边界 | 保留上次成功与更新障碍；拒绝同名替换、错误库／材料版本及无原收据的成果；原项目产物改写不能认领为原图输出。新增依据来自确认契约和固定样本，不以新实现自身输出生成预期；科研充分性保持独立 |
| 资源及真实产品路径 | `tests/kernel/resource-access.spec.ts`、`resource-identity.spec.ts`，`tests/ui/resource-opening.spec.ts` 及原文献分析双宿主夹具。核 GUI／Agent 取得同库正文、另一会话发现／重开、原工作域保持、来源异常等待及草稿保护，已接纳正文不依赖原项目文件继续存在 |

实现后由所属树做必要类型／架构／构建及以上定向行为检查；dev 接入者核共享契约和笔记组合，主线另指派整合负责人。受控模型足以核保存和读取接线，不必为本切片重复当前模型质量验收；新平台和实际分发仍只按实跑声明。

文档漂移只作范围内记录：开发说明“工作台上下文接入”末段仍有“生产 Graph 注册集合仍为空”的旧句，与同文后面的科研 Graph 节及当前注册源码不一致；notes 候选基线也早于本树。当前事实按源码和原交付判断，后续更新实际入口时消除该漂移，本轮按授权只写两工件。

## 结论与承接

建议主线选择 **A：保留 `@1`，核真实成果后显式接纳到独立库知识成果**。它以用户要求的最小持久化路径为范围，复用六类开放产物、原科研／执行身份及已有文件保护；新增责任集中在 library 的深模块，避免为了保存先扩展图执行与全局工作域。B 有源码接缝依据，但额外要求库成果的图交付验证，适合明确需要直接库交付时另作取舍。

进入最终设计的阻塞是上表的主线决定、笔记实际合入接口及唯一迁移安排，不是分析模型语义质量。主线确认后再补 specs／design／tasks 并取得实施范围；此处未固定最终 DTO／schema，未创建 delivery，也未实施、归档、同步或修改其他树。当前工件以最小文档检查及本次独立提交收尾，等待主线与笔记接入。

本轮文档核对：Node 检查两工件 UTF-8、代码围栏配对、本地链接存在及仅允许的三份文件，通过；proposal 的 Why 为 253 字符。`openspec status --change persist-library-analysis-results --json` 确认 proposal／investigation 为 done，后续工件未创建。`openspec validate persist-library-analysis-results --json` 返回唯一错误“Change must have at least one delta”，因为按授权尚未写 specs；不以 `skip_specs` 隐去未来行为变更，也不为全变更校验补写未授权工件。暂存后另用 `git diff --cached --check` 核对实际提交内容；本轮未运行业务验证，后续实现仍需上述验证。
