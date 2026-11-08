# 类 Zotero 文献管理工具实施计划

状态（2026-11-08）：共同资源 A、公共基础及库管理入口已交付；[B 批][B交付]已按 Linux 浏览器＋真实 Electron 范围签收。[C1][C1交付]已交付集合成员／标签的原子组织及撤销重做，[D 笔记][笔记交付]已交付独立／子笔记及批注转笔记，[E 回收][回收交付]已交付回收、恢复与永久清理，[G][格式交付]已交付书目引用及 CSL JSON／BibTeX／RIS 产品导入导出。[Linux 普通期刊 BBT][BBT交付]也已签收。各项均限于所属契约与实际验证范围，不表示完整 C／D／E／H 或完整基础库完成。

Linux最小收口已完成，七树回收。[题录高级搜索与保存搜索](../../openspec/changes/archive/2026-11-06-add-library-search-workbench/delivery.md)已交付归档，[库级全文检索](../../openspec/changes/archive/2026-11-06-add-library-fulltext-search/delivery.md)已完成正式库笔记及PDF文字层／EPUB／HTML的词法正文首片，含双宿主、来源保护及负载验收，已交付归档。具体范围与证据沿该change维护，不表示整个F批完成。[检索到既有综合](../../openspec/changes/archive/2026-11-07-connect-library-search-to-synthesis/proposal.md)已完成正文来源明确附加、共同对话交接、既有综合审核及新会话接续的Linux双宿主验收，已交付归档；范围及证据见[delivery](../../openspec/changes/archive/2026-11-07-connect-library-search-to-synthesis/delivery.md)。独立附件及挂接脱离已实施，见[本片交付](../../openspec/changes/archive/2026-11-08-add-standalone-library-attachments/delivery.md)；其余关系、阅读专项、选主合并，以及茉莉花、在线获取、RSS、Connector和迁入继续保留缺口。Windows余项后置，macOS保留人工能力／受管不可用；许可、干净安装及分发证据沿原交付限制保留。

## 目标与完成标准

上一轮[已有附件信息更正](../../openspec/changes/archive/2026-11-07-edit-library-attachment-details/delivery.md)已完成名称／用途及同库移父，保原材料、格式、历史和稳定回执，已归档提交`cc285ad`。

上一轮[集合名称与父关系更正](../../openspec/changes/archive/2026-11-07-edit-library-collection-details/delivery.md)已实现从原导航更名、移父及回根，独立修订、原请求核查、有界选父和成员保护已验。Browser与真实Electron的新6项及原集合导航2项分组通过，已由外部归档提交`eff1fdc`；依赖现场限制沿原delivery保留。

当前[批量整理工作台](../../openspec/changes/archive/2026-11-07-add-library-batch-organization-workbench/proposal.md)已把当前页多选接入已有集合成员／标签原子组织，包含预览、结果核查及本次撤销重做。新增双宿主16项及原集合／选择／草稿回归10项通过；实际证据、审查及限制见同一[delivery](../../openspec/changes/archive/2026-11-07-add-library-batch-organization-workbench/delivery.md)，进度沿[tasks](../../openspec/changes/archive/2026-11-07-add-library-batch-organization-workbench/tasks.md)，已归档并提交。集合生命周期现由[集合回收与恢复](../../openspec/changes/archive/2026-11-08-add-library-collection-lifecycle/proposal.md)承接，按[固定 Zotero 调查](research/zotero-collection-removal.md)实现，实际验证及限制沿其[delivery](../../openspec/changes/archive/2026-11-08-add-library-collection-lifecycle/delivery.md)。独立附件及挂接脱离沿[本片交付](../../openspec/changes/archive/2026-11-08-add-standalone-library-attachments/delivery.md)核对；全搜索结果整理及完整C批余项保持后续范围。

完整、可日常使用的个人桌面文献管理工具仍是本计划目标，功能和界面一同落地。知识分析与项目综合已按独立业务路径推进，其中[库分析成果][分析交付]已交付；这不替代下表的基础库余项验收。文献管理基线是项目已选 Zotero 版本的个人桌面行为，逐项核对而非仅做相似外观；官方功能依据见[基线调查](research/zotero-desktop-baseline.md)。

保留工作台总体三区、tab 组及 Agent 双形态。项目文件和库附件使用共同编辑阅读接口；harness 保持所属项目，通过工具取得文献上下文和操作库。云同步、群组、外部 Office 引用插件继续后置，快捷键最后统一规划。

基础交付完成需同时满足：下表内功能均有产品入口及共同操作；重启能读回，失败及部分结果可诊断；双宿主真实接线、数据保护及实际依赖分发检查有证据。任何一批交付不能自动称为整个文献工具已完成。

## 一、当前差距与交付归属

以下现状按当前源码、正式规格及关联交付校准；“已交付”限于链接记录的实际验收范围。余项保留原要求，已交付能力注明复用边界；后续恢复功能扩展时再核对并形成有界规格，不能借“完整”覆盖既有明确后置范围。

| 能力 | 当前事实 | 剩余要求／复用边界 | 批次 |
| --- | --- | --- | --- |
| 共同打开 | 项目文件与库附件已使用共同资源接口及格式视图，见 [A 批交付](../../openspec/changes/archive/2026-10-20-unify-workbench-resource-opening/delivery.md) | 后续复用稳定资源引用及共同阅读编辑接线 | A（已交付） |
| 主界面 | 有界列表／单一右栏详情、按父级分页的集合树、列显示／顺序／宽度及导航偏好已接线，见 [B 交付][B交付]与[题录规格][题录规格] | 复用已交付结构；完整集合管理及后续领域菜单随 C—H 补齐 | B（Linux 既定范围已交付） |
| 手动录入与编辑 | 同一草稿支持 32 种 CSL 类型、44 个文本字段、22 组姓名角色及四日期键，保留未知字段、复杂值和修订保护，见 [B 交付][B交付] | Zotero 完整原类型／字段映射及复杂表达仍待生态扩展；未支持值继续通过完整 JSON 核查 | B 已交付范围＋H 余项 |
| 文献选择与工具 | 稳定身份主选／多选、分页筛选后的范围核对及真实工作台选择贡献已交付，切库不切执行项目，见 [B 交付][B交付]与[选择实现](../../apps/desktop/src/renderer/src/workbench/library/CatalogSelection.ts) | 复用现有选择与授权；后续批量动作接同一能力 | B（既定范围已交付） |
| 未分类导航 | 已接入无活动集合的共同查询、未分类题录预设及原整理入口；Linux双宿主结果见[本片交付](../../openspec/changes/add-library-unfiled-catalog-view/delivery.md) | 包含仅属已回收集合的活动题录；独立笔记／附件的跨对象顶层导航仍另片，不宣称完整未分类条目已复刻 | C 分片，完整C未完 |
| 集合与标签 | B已有集合树和单条更正，C1已有最多100项原子组织；[集合更正](../../openspec/changes/archive/2026-11-07-edit-library-collection-details/delivery.md)已交付更名／移父，[批量GUI](../../openspec/changes/archive/2026-11-07-add-library-batch-organization-workbench/delivery.md)已交付当前页预览、组织及本次撤销重做；集合树回收、恢复及永久清理沿[生命周期交付](../../openspec/changes/archive/2026-11-08-add-library-collection-lifecycle/delivery.md)核对 | 归属拖放及完整标签筛选；全搜索结果整理另片承接，继续复用C1 | C分片已交付，完整C未完 |
| 附件 | 托管／外链、更正及同库移父沿[原交付](../../openspec/changes/archive/2026-11-07-edit-library-attachment-details/delivery.md)；真正独立摄取、挂接脱离、形成时来源及资源库身份保护已实施，验证沿[独立附件交付](../../openspec/changes/archive/2026-11-08-add-standalone-library-attachments/delivery.md)；旧文件名候选保持 | 归属拖放、在线识别及完整附件生态仍另片；不自动清理旧候选或转移已有成果 | C 分片，完整C未完 |
| 关系与批量操作 | 题录间相关文献浏览、跨页选择、定位返回及回收／永久清理保护已实施，实际结果见[本片交付](../../openspec/changes/archive/2026-11-08-add-library-related-items-workbench/delivery.md)；复用单条通用relatedIds、互反保存及唯一题录草稿，C1批量只覆盖集合成员／标签 | 笔记／附件参与通用关系、关系批量及逐项结果与失败核查继续保留；不将题录间关联交付视为关系能力已全部交付 | C 分片，完整C未完 |
| 操作撤销 | C1 组织撤销／重做已交付，核对整条题录修订、记录代次与原库身份，见 [C1 交付][C1交付]与[题录规格][题录规格] | 元数据等其他库操作的撤销／重做及产品入口；不可逆与外部副作用另核，不用整库回滚冒充撤销 | C1 已交付，C／E 余项 |
| 笔记与批注 | 独立／题录子笔记、共同 Markdown 编辑与持久草稿、批注转笔记及来源回看已交付，见[笔记规格][笔记规格]与[笔记交付][笔记交付] | 复用正式库笔记及来源契约；阅读专项不随笔记交付关闭 | D 笔记已交付 |
| 阅读功能完整化 | PDF／EPUB／HTML 有界阅读、搜索与版本化阅读记录已有，见[阅读规格][阅读规格]；批注转笔记已由 [D 笔记][笔记交付]完成 | 逐项核对并补齐基线高亮、下划线、文字／图像批注、批注侧栏、PDF Reading Mode 及朗读等阅读专项，保持材料版本与共同接口 | D 阅读专项未完 |
| 去重与合并 | 摄取只在明确 DOI＋版本一致时复用并保留冲突；无候选选主及通用合并，见[题录规格][题录规格]与[回收交付][回收交付]的排除范围 | 候选重复视图、人工／Agent 选主项与字段、关系和附件合并、旧身份引用保留 | E 合并未完 |
| 回收与恢复 | 条目／附件回收、恢复、永久清理、删除事实及原请求接续已交付；笔记及分析成果沿同一生命周期扩展，见[回收交付][回收交付]、[笔记规格][笔记规格]与[分析成果规格][分析规格] | 保留原身份恢复、重新入库新身份及独立备份语义；永久清理不承诺擦除旧备份，不等于合并完成 | E 回收已交付，合并未完 |
| 快速／高级搜索 | 题录字段、嵌套组合条件、排序与保存搜索已接入，证据见[搜索交付](../../openspec/changes/archive/2026-11-06-add-library-search-workbench/delivery.md) | 按条目／附件／批注／笔记选择结果层级及跨层级条件，核对批注类型、颜色、作者等条件；区分无命中与查询未覆盖 | F 题录首片完成，其余未完 |
| 全文搜索 | 有单附件文档内搜索及覆盖信息，见[阅读规格][阅读规格]；笔记／附件全库索引已按[全文交付](../../openspec/changes/archive/2026-11-06-add-library-fulltext-search/delivery.md)交付 | 可重建词法全文索引，含笔记及可解析附件；索引任务与覆盖状态；语义融合另接知识阶段 | F 全文首片已交付，其余未完 |
| 引用及导入导出 | CSL JSON／BibTeX／RIS 摄取与所选已保存题录导出、本机独立 CSL 样式及语言的纯文本引用／书目、复制和下载已交付，见[格式交付][格式交付]与[题录规格][题录规格]；损失明确报告，不承诺无损往返 | 保留正式键、修订及损失诊断；完整样式管理仍超出本机文件入口，干净分发与第三方许可来源沿交付限制补证 | G 既定产品范围已交付 |
| 既定插件兼容 | Linux 隔离库普通期刊 BBT 原包补键、共同保存、BibTeX／BibLaTeX 原值导出及普通启动／重启／停止已交付，见 [BBT 交付][BBT交付]与[正式规格][BBT规格]；默认禁用，未开放真实用户库 | 茉莉花、复杂映射及 Reader 写回仍未实施，见[暂缓提案][生态暂缓]；其他平台及完整生态分别验收 | H 中 BBT 有界范围已交付 |
| 在线获取 | [现有协议][库协议]与[开发说明][库开发]提供题录／本地材料摄取，标识符保存不含在线识别、元数据或全文获取；[当前开发安排][当前安排]仍列为缺口 | 标识符录入、元数据与全文获取、逐项来源与冲突；完整采集使用共同摄取 | H 未完 |
| Connector／迁入 | 自有 Connector、translators 生产接线及 Zotero 单向迁入仍后置，见[生态职责](issues/08-zotero-ecosystem-constraints.md#answer)与[暂缓提案][生态暂缓] | 自有 Connector、translators 接入、Zotero 单向迁入、中断续做和撤回；保持源库 | H 未完 |
| RSS | [现有协议][库协议]未提供订阅／刷新入口；获取能力仍属[当前开发安排][当前安排]保留缺口 | 订阅、刷新、已读状态、将候选收录到库；网络失败不使已有库不可用 | H 未完 |
| 设置与可靠性 | 授权、自动／手动备份、独立恢复及各次迁移已有，见[库开发说明][库开发]及[题录规格][题录规格]；[格式交付][格式交付]仍保留干净目录包、许可与分发限制 | 集中可用设置、诊断完善、大库负载及真实升级／恢复的整合与实际分发验收 | 各批＋I 未完 |

代码依据：[library protocol][库协议]、[catalog][题录实现]、[库表](../../packages/library/src/schema.ts)、[文献 UI 及题录保存](../../apps/desktop/src/renderer/src/workbench/library/LibraryTab.tsx)、[详情容器](../../apps/desktop/src/renderer/src/workbench/library/CatalogItemPane.tsx)、[选择](../../apps/desktop/src/renderer/src/workbench/library/CatalogSelection.ts)、[集合树](../../apps/desktop/src/renderer/src/workbench/library/CollectionNavigation.tsx)、[tab 状态](../../apps/desktop/src/renderer/src/workbench/tab-state.ts)。各行状态同时核对所属正式规格或归档交付，不以组件文件存在代替真实接线。

## 二、具体界面安排

目标界面随对应变更写入 [UI 设计事实源](../../docs/ui-design/README.md)。这里列操作和交付范围，后续不另维护一套样式规格。

| 区域 | 规划与交互 |
| --- | --- |
| 左侧全局区 | 继续放项目／会话与文献库入口，打开库不切换当前会话。 |
| 中间 library tab 的导航部分 | 可折叠集合树与标签筛选；提供全部条目、未分类、重复项、回收站、保存搜索及订阅入口。切换导航保留各自选择和滚动。 |
| 中间条目表 | 顶部放新增、标识符、导入、搜索与当前选择的批量动作；列支持显示、排序与调整。条目可展开附件／笔记。单选展示详情，多选展示共同值及可用批量动作；双击附件走共同资源入口。 |
| 右侧辅助区的文献详情 | 提供题录、附件、笔记、标签和关联内容；复用现有侧栏切换，不另加第四个全局区域。草稿随稳定条目保存；切项目或会话不误将选择归属改到项目。详情宽度和折叠沿当前 token。 |
| 中间资源 tab | 文件树、附件和笔记均调用共同打开控制器，按格式进入源码／可视／PDF／文档视图。同资源重新打开激活原视图，分屏共用正文与各自选区。 |
| 状态与错误 | 局部保存失败留在对象旁，全局批次、导出和采集进度通过既有状态栏贡献接口接入；明确受理、执行、部分成果和结果未知。 |

窄空间首先折叠库内导航及使用已有侧栏折叠，遵守工作台最小尺寸。列表分页／窗口化、详情惰性读取，只刷新实际可见范围；不通过全库投影同步每个字段。快捷键暂不分配新的全局组合，保留可键盘操作的菜单和焦点路径。

## 三、共同接口先定到什么程度

### 共同资源（A 批）

- 定位输入允许项目路径或稳定身份，解析后只以所属资源的稳定身份识别；库附件同时带材料版本。描述返回名称、格式、内容依据和实际能力。
- 读取、解析、保存及记录访问统一从资源端口进入，项目和库提供者掌握自身规则。项目文本沿既有条件保存；库附件及分析成果只读，正式库笔记已沿[共同资源规格](../../openspec/specs/workbench-resources/spec.md#requirement-正式库笔记资源编辑)条件保存。材料修订能力仍按所属契约增加。
- 读取与解析使用同一内容依据；资料改变后不能把旧结果绑定到新资源。普通客户端不取得 nativePath。
- 首个正式变更见 [unify-workbench-resource-opening](../../openspec/changes/archive/2026-10-20-unify-workbench-resource-opening/proposal.md)，其规格、design 和 tasks 是 A 批实施依据。

### 选择与上下文（B 批）

- 工作台实例发布当前库、当前视图、主选条目、已选条目及可用附件引用；选择由稳定身份表示，筛选／分页后不把旧行号误作新条目。
- 上下文工具读取调用方关联工作台的快照，带是否可用和修订依据；没有工作台时返回无界面上下文，库操作仍能按显式身份调用。多窗口不共享一个“最后选择”的全局变量。
- 查询选择只提供可用上下文，不扩大库读取、写入或外发授权，不替代显式附加材料。工具执行再次经过所属领域授权，harness 的 projectId 保持不变。
- 快照发布在客户端连接生命周期内有界保存，断线／销毁后失效。可信调用方与工作台的关联沿[公共基础接线](issues/10-parallel-design-and-delivery.md#q3公共基础优先补齐四组共同部分)；[B 批][B交付]已接入真实文献选择提供者，库模块不承担连接身份管理。

### 后续领域数据（C—H 批）

库保持题录及材料权威；组织记录、笔记、回收及分析成果已按[题录][题录规格]、[笔记][笔记规格]与[分析成果][分析规格]正式契约持久化，库笔记正文通过共同编辑端口读写。保存搜索的类型化条件树、稳定身份及修订沿[搜索交付](../../openspec/changes/archive/2026-11-06-add-library-search-workbench/design.md)；全文索引及来源／覆盖接口沿[全文设计](../../openspec/changes/archive/2026-11-06-add-library-fulltext-search/design.md)交付，合并关系和订阅仍待各自有界规格，合并保持旧引用可核查，索引只存可重建数据。未实施对象的 schema 在所属变更中核对，不从列表组件反推存储。

## 四、实施批次、文件与验收

下面保留批次与验收边界，已交付部分引用原归档，不另列任务进度。A、B的Linux范围、C1、D笔记、E回收、G及H中BBT的有界范围已交付，完整批次的余项仍开放。F批先按新规划交付题录查询与保存搜索子集，其余子集在实际前置具备后分别形成OpenSpec。

| 批次／建议变更 | 主要新增、修改或复用文件 | 可观察验收与前置 |
| --- | --- | --- |
| **A：`unify-workbench-resource-opening`（已归档）** | 已有 protocol/resources、editor/resource-access、工作台打开控制器及项目／库提供者；复用 FileEditor、PdfReader、DocumentReader 与 tab/session 接线 | 项目与库内同格式资源走共同接口，草稿／版本／撤权及双宿主实际打开已验，见 [A 交付](../../openspec/changes/archive/2026-10-20-unify-workbench-resource-opening/delivery.md)；后续资源沿所属领域契约接入。 |
| **B：`complete-library-catalog-workbench`（Linux 范围已归档）** | 已有 CatalogItemForm／List／Row、CatalogSelection、CollectionNavigation、CatalogColumns 及唯一右栏详情，后续直接复用 | [B 交付][B交付]已验类型化更正、稳定主选／多选、集合树／列、实际工具选择及草稿／授权／重启保护。完整 Zotero 映射、Windows 余项及实际分发不随 Linux 签收完成。 |
| **C：C1、附件及集合更正已归档；批量整理已验收** | 当前页集合成员／标签增减GUI复用选择、组织四接口和分层集合浏览，结果沿[整理交付](../../openspec/changes/archive/2026-11-07-add-library-batch-organization-workbench/delivery.md)；集合生命周期沿[原交付](../../openspec/changes/archive/2026-11-08-add-library-collection-lifecycle/delivery.md)，独立附件及挂接脱离沿[本片交付](../../openspec/changes/archive/2026-11-08-add-standalone-library-attachments/delivery.md)核对 | 归属拖放、关系批量及元数据撤销另分片，不以局部交付充作完整C。 |
| **D：笔记已归档，阅读专项未实施** | `add-library-notes-workbench` 已有 notes 仓储／迁移、正式 note 资源、共同编辑／草稿、ReadingSection 与批注转换；阅读专项复用 ReadingRecordsPanel 及共同视图 | [笔记交付][笔记交付]已验独立／子笔记编辑重开、Agent 共用操作、批注来源、备份恢复与回收。阅读专项仍需核基线批注种类、PDF Reading Mode、朗读与位置行为，按功能细分；不等待完整 C 才认领已交付笔记。 |
| **E：回收已归档，合并未实施** | `add-library-trash-and-recovery` 已有 LibraryTrash、迁移、回收站及共同回执；合并后续复用已有对象、关系、删除及备份权威 | [回收交付][回收交付]已验回收—恢复—永久清理、删除事实、原请求接续及独立副本保护。候选去重—选主／字段／关系／附件合并—旧引用核查仍未实现，须核 C／D 实际关系并独立审查数据保护。 |
| **F：题录搜索首片完成，全文首片已交付** | [题录搜索交付](../../openspec/changes/archive/2026-11-06-add-library-search-workbench/delivery.md)已落实字段／AND-OR／排序／保存搜索；[全文交付](../../openspec/changes/archive/2026-11-06-add-library-fulltext-search/delivery.md)以当前笔记及附件读取建设索引、来源命中与覆盖 | 首片返回题录，已核分析状态、动态命中、草稿、并发与独立恢复；全文进度只看该change。批注条件、跨层级条件、分析／主题及语义检索另行承接，不以局部交付关闭整个F批。 |
| **G：`add-library-citation-and-formats`（既定产品范围已归档）** | 已有共同 ingest/format、editor Pandoc／CSL 及受管 RIS writer、“引用与导出”复制／下载入口 | [格式交付][格式交付]已验三格式摄取／导出、明确本机 CSL 样式／语言的引文与书目、正式键、修订／授权、损失诊断及双宿主产品路径。不承诺字段无损往返；完整样式管理、干净目录包、许可来源及其他平台仍保留原边界。 |
| **H：BBT 已归档，获取与生态余项未实施** | `connect-zotero-host-bbt` 的宿主监督、原包及共同权威已存在；后续来源／全文、RSS、Connector、迁入和茉莉花复用现有 ingest、批次与恢复能力 | [BBT 交付][BBT交付]仅签收 Linux 隔离库普通期刊的补键／共同保存／原值导出与生命周期；[生态扩展提案][生态暂缓]暂缓未实施。其余仍需从标识符／网页实际收录、下载补取、RSS 去重、原包读写／Reader 写回、保持源库及迁入接续，按独立来源和前置分别验收。 |
| **I：基础工具整合验收** | 复用现有测试、补跨路径场景；更新开发入口、分发和真实交付记录 | 真实日常路径贯通、重启／恢复／大库负载／双宿主／目标平台分发有证据，确认功能清单无未说明缺项后再宣布基础工具完整。 |

每批先把可调用契约和必要持久化做实，再接界面并从产品入口验收。共享接线先由公共基础准备，文献领域契约、存储及视图由文献线维护；生态入口由生态线按[已定职责](issues/08-zotero-ecosystem-constraints.md#answer)交付，H 批核对文献侧交接。并行中公共补充及 dev 接入沿[共同工程约定](issues/09-shared-engineering-responsibility.md#answer)，具体写入范围在所属设计中明确。

```mermaid
flowchart LR
  A[A 共同资源] --> B[B 主界面与编辑]
  B --> C[C 组织与附件]
  A --> D[D 笔记]
  C --> D
  C --> E[E 回收与合并]
  D --> E
  C --> F[F 搜索]
  D --> F
  B --> G[G 引用与格式]
  C --> H[H 获取与生态]
  E --> H
  E --> I[I 整合验收]
  F --> I
  G --> I
  H --> I
```

依赖图表示各批所需契约，不要求前置整批完成，也不表示当前启动顺序。G 的有界产品范围及 H 的 BBT 已按独立路径交付；F 的索引实现可替换，实际查询仍走共同文献接口。H 余项的上游调查与生产写入继续核对身份和恢复前置，本阶段不据此启动功能扩展。

BBT／茉莉花的兼容目标沿[生态决议](../scholoom-foundations/issues/41-zotero-ecosystem-integration.md)保留；本阶段仅 BBT 有界范围已签收，茉莉花仍按[暂缓提案][生态暂缓]未实施。正式键与来源身份已有[共同权威][题录规格]，复杂映射、插件保存及 Reader 写回仍须在受影响的后续契约定案前调查，不因 H 的位置推迟风险核对。

## 五、验证入口与质量边界

- 复用 `tests/kernel/tab-state.spec.ts`、`literature-catalog.spec.ts`、`literature-attachments.spec.ts`、`literature-reading.spec.ts`、`document-reading.spec.ts`、`manual-application.spec.ts` 和 `tests/ui/library.spec.ts`、`attachments.spec.ts`、`pdf-reading.spec.ts`、`document-reading.spec.ts`、`file-workbench.spec.ts`。它们的旧交付记录不能替代当前版本复验。
- 共同资源提供者及打开行为沿 A 批既有验证复用；后续只在现有覆盖不能表达关键稳定行为时补充。合并、删除、恢复、冲突和跨界权限需要可复现输入；列表外观和完整提示文本不作为测试目标。
- 类型与真实接线：`pnpm typecheck`、`pnpm check:architecture`、相关内核测试、`pnpm build` 与双宿主 UI 定向用例。启动开发／测试服务、依赖准备和真实模型按已有授权执行；各批实际结果见对应变更的 tasks／delivery。
- 字段编辑、批量整理、搜索、打开、保存和取消测确定性响应；数据量由明确代表样本确定，不能用任意阈值作硬门禁。科研质量与语义召回后续单独验收。
- 每批交付记录区分真实内部接线、替换的外部来源、Linux 本机、其他平台及实际分发范围。最后数据升级和副本恢复从真实格式验证。

## 六、后续调查与未决设计

已闭合部分以正式规格及归档为准，未实施部分在恢复所属批次前继续核对：

| 问题 | 在何时闭合 |
| --- | --- |
| 固定 Zotero 基线的完整类型／字段与创建者映射，未知 CSL 字段保留 | [B][B交付]已闭合原生 CSL 表单与未知值保护；普通期刊原值范围见 [BBT][BBT规格]。复杂原值映射仍沿[生态暂缓提案][生态暂缓]保留，不能回写成 B 表单未交付。 |
| 独立附件、笔记及现有自动题录候选的关系迁移 | [笔记规格][笔记规格]已明确独立／子笔记且不转换旧阅读记录；独立附件、挂接脱离、旧候选保留及材料／引用保护已按 [C 后续关系方向][C后续]实施，实际边界见[本片交付](../../openspec/changes/archive/2026-11-08-add-standalone-library-attachments/delivery.md)，不扩为自动清理候选或转移旧成果。 |
| 合并旧身份、回收保留和永久删除的具体效果 | [回收交付][回收交付]及[题录规格][题录规格]已明确回收／恢复／永久清理；合并旧身份、字段与关系转换仍待独立规格，保留授权和项目引用红线。 |
| 全文索引、CSL 处理器、格式转换及网络适配的复用／依赖选择 | [G][格式交付]已采用受管 Pandoc／CSL 与固定 RIS writer，许可来源及干净分发仍需补证；全文索引与网络适配分别留 F／H 调查。新增依赖仍需单独授权。 |
| 文献 UI 选择在多窗口、断线及后台工具调用中的可信关联 | [B][B交付]及[工作台上下文规格](../../openspec/specs/workbench-agent-context/spec.md)已交付连接所属快照、稳定选择和授权核对；后续消费者复用，不以“最后活动窗口”作全局选择。 |
| PDF Reading Mode、朗读、各类批注等固定基线细节 | D 的共同阅读专项在 specs 前对官方版本与真实目标样本核对，包含平台语音条件、复用及许可，再分步实现；不能以当前局部阅读能力冒充完整基线。 |

职责及分批安排沿[七域并行安排](issues/10-parallel-design-and-delivery.md#answer)，当前阶段按[2026-11-05 开发安排][当前安排]收口已有交付。未实施功能保留要求，恢复时核对所属 OpenSpec 的调查、规格、设计、任务及实际授权，不从历史建议批次或归档名称推定完成或获准启动。

[B交付]: ../../openspec/changes/archive/2026-10-30-complete-library-catalog-workbench/delivery.md
[C1交付]: ../../openspec/changes/archive/2026-10-30-complete-library-organization/delivery.md
[C后续]: ../../openspec/changes/archive/2026-10-30-complete-library-organization/design.md#后续关系方向
[笔记交付]: ../../openspec/changes/archive/2026-11-05-add-library-notes-workbench/delivery.md
[回收交付]: ../../openspec/changes/archive/2026-11-04-add-library-trash-and-recovery/delivery.md
[格式交付]: ../../openspec/changes/archive/2026-11-05-add-library-citation-and-formats/delivery.md
[BBT交付]: ../../openspec/changes/archive/2026-10-30-connect-zotero-host-bbt/delivery.md
[生态暂缓]: ../../openspec/changes/archive/2026-10-30-extend-zotero-ecosystem-compatibility/proposal.md
[分析交付]: ../../openspec/changes/archive/2026-11-05-persist-library-analysis-results/delivery.md
[题录规格]: ../../openspec/specs/literature-catalog/spec.md
[附件规格]: ../../openspec/specs/literature-attachments/spec.md
[阅读规格]: ../../openspec/specs/literature-reading/spec.md
[笔记规格]: ../../openspec/specs/library-notes/spec.md
[分析规格]: ../../openspec/specs/library-analysis-results/spec.md
[BBT规格]: ../../openspec/specs/zotero-host-bbt/spec.md
[库协议]: ../../packages/protocol/src/library.ts
[题录实现]: ../../packages/library/src/catalog.ts
[库开发]: ../../docs/development.md#本地文献库
[当前安排]: parallel-development-plan.md#2026-11-05库成果与书目格式交付后的开发线
