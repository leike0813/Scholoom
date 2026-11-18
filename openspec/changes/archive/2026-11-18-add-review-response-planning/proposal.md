# C1：外部评审意见整理与修订计划

## Why

用户已有稿件和外部评审意见，却尚不能在 Scholoom 中沿原意见整理独立问题、核对覆盖、保存可接续的修订计划。ResearchSpec 提供了成熟的拆分、保守合并与确认语义，但其 SQLite 工作区、派生视图和流程状态不能直接成为本项目的另一套权威。本变更只规划首片业务图：基于真实稿件及原意见，形成可核查、可确认、可在新会话继续使用的计划；正文修订和回复信留待 C2。

## What Changes

- 增加 C1 的源码内建业务流程：输入及语言核对、稿件结构分析、原线程与原子意见映射、覆盖确认、修订计划及计划确认。
- 明确原意见文件、单份项目计划材料与 harness 执行事实的分工；保留原语言摘录、实际读取范围、缺证、依赖及下一步。
- 明确覆盖与计划确认的绑定依据、失效、真实等待、取消和新会话接续；未知保存先核查。
- 调查五个源包、profile、revision-master 来源与许可、重复脚本和源阈值；保真转换与原生生产改编分别判定。
- 不包含正文修订、策略卡执行、实验、回复生成、导出或 C3 交互页面；不复制旧数据库及 loopback 服务。

## 完成判据

以下是**后续实施验收目标**，本轮只交调查和规划，不据工件存在宣称功能完成。

1. 每条原意见保持原文与原来源；一对多拆分、多对一合并均可追溯且有理由，无遗失、无无依据合并。
2. 覆盖确认前不规划工作板；计划确认前不报告接受；浏览、过滤、普通含糊回复均不能代替确认。
3. 一份可读项目材料能承接结构理解、原子意见、覆盖决定、修订计划、证据缺口与下一步；无需原会话或源数据库。
4. 引用异常、陈旧输入、保存或关联未知分别表达并保护成果；普通缺证只阻塞相关意见。
5. 注册图、资源保存、普通消息等待和新会话续做经真实内部接线验收；模型可受控，真实科研质量另行核查。

## Capabilities

### New Capabilities

- `review-response-planning`：从明确项目稿件及外部意见形成原子映射、覆盖决定和获确认计划，限定 C1 的权威、等待与接续行为。

既有 `research-capabilities`、`research-tasks`、`project-files`、`workbench-resources` 继续按现有契约复用；本片不修改其正式规格。

## 决策与授权依据

- 路线入口：[路线 C](../../../.scratch/domain-development/research-review-response-plan.md)，C1 唯一 change 为 `add-review-response-planning`。
- 共同基线 `62adea2d10c6eba10ebb24123248ea35fde4a01f`；主工作区[当前六线安排](/home/joshua/Workspace/Code/JavaScript/Scholoom/.scratch/domain-development/parallel-development-plan.md)明确 C 的端到端整合责任及 F 的共同接线责任。
- 遵循 [Graph 承载决定](../../../.scratch/domain-development/issues/04-research-methods-scope.md)、[源码复用决定 #19](../../../.scratch/scholoom-foundations/issues/19-existing-source-and-rust-reuse.md)及 [scholoom-dev 阶段约定](../../schemas/scholoom-dev/README.md)。
- 授权出处：2026-11-08 用户本轮 C1 派发；明确直接调查和正式规划，只写本路线文档及本 change 规划工件。未授权业务实施、依赖变更、开发服务器、真实科研模型、真实用户数据及 Git 提交／合并／切换。
- 许可不明不得按包内 MIT 标签推定原始字节可分发；调查中须给出阻塞及可独立推进部分。CLI 结构状态不构成解除许可、接口或实施授权的依据。

### 2026-11-09 授权追加与本次派发范围

协调者通过 Task `task_6550cb81a8e3`／Dispatch `ctx_bc25f97fd5ad` 转达用户最新要求“查收第一轮结果并继续监督各工作树执行本阶段开发”，明确授权本工作树沿既定路线业务实施，覆盖首轮只规划限制；上面的2026-11-08授权记录保留作为历史。

本次有界任务是：区分本项目既有契约与待吸纳源字节，读取 F 已确定的保存 Interface，收窄共享请求，并可准备完全自制的输入材料和基于本项目正式契约的验收设计。协调者已向用户询问固定来源授权，尚无答复；许可到达前不复制源快照、脚本、模板，不将翻译或重述视为独立来源，也不自行改为放弃源吸纳的实现路线。按本次派发要求，许可到达后才补 tasks 并实施业务图。

依赖安装／升级仍待单独答复，真实科研模型、dev服务器、Git提交／合并／切换及用户真实数据均未授权；允许受控模型和隔离测试进程，但不能借其他树旧dist作为本树验证。当前只做上述准备，不表示C1已经实现或交付，尚不创建delivery。

### 2026-11-09 作者直接授权及实施前工件补齐

Task `task_7fa628742bfe`／Dispatch `ctx_d3d254fb6eda` 转达用户对 `literature-translator` 与 `revision-master` 复制、改编、分发的明确答复：“这两个技能都是我写的，当然可以”。据此关闭 C1 的来源授权阻塞 L1，覆盖本变更固定的 ResearchSpec `62e442d07acb078c91fabe7e8f96da8e13033e8e` 中 revision-master 及五包所含作者资源的拟议吸纳；实际子资源来源逐项沿 investigation 记录。无需另索授权文件。此为作者对本项目使用的直接授权，不改写上游许可事实，不新增公开许可证，不将缺失的 LICENSE 宣称为 MIT；独立第三方原有说明仍保留。

用户对 `pnpm install --frozen-lockfile` 已明确“授权按现有锁文件安装”；协调者报告本树安装成功且锁未改，本次只核查已存在的依赖和锁差异，不重复安装或升级。

本次派发仅补 C1 规划、来源授权记录与路线，补齐 `tasks` 及全部 `apply.requires`，准备后续实施分发；不实施 Graph、不复制源运行代码、不修改公共协议、其他树或源仓库，不预写 delivery、不勾选实施完成。沿用 C1 原生 TS、语言／覆盖／计划确认、真实等待和未知保存核查方案；作者授权不代表技术实现或验收已完成。C2/C3、真实模型、服务器、Git 操作及真实用户数据均不在本次范围。

### 2026-11-09 第1组实施授权追加

Task `task_55e4ebb660c6`／Dispatch `ctx_65fcb46f8625` 明确执行本 change 1.1–1.3：固定来源及局部素材、计划／关系／决定同源 schema、领域核查和真实领域测试，允许本模块最小 node 出口及相应合成夹具；实际执行后更新 tasks／delivery。本次不等待 F，不接 Graph／注册、不改公共 protocol 或其他树；不安装／升级依赖、不改锁、不调用付费真实模型、服务器或用户真实数据，不进行 Git 提交／合并／切分支。上述规划阶段记录保留为历史，实际成果以 delivery 为准。

### 2026-11-09 第2组独立图切片授权追加

Task `task_3660e34960a2`／Dispatch `ctx_aefe3225eca8` 授权2.1–2.3，止于语言／覆盖真实LangGraph等待；明确允许从F冻结工作树精确同步 `apps/kernel/src/research-graphs/role-save.ts`，不造保存状态机。协调者对本轮Orca ask进一步明确允许 `packages/research/src/content.ts` 的固定四节点资源入口及 `build-resources.mjs` 的C1目录复制；这是两个共享文件的窄增量，不整文件替换其他线资源分发。图、领域最小补充、夹具及change由C写，其他树只读；依赖已装不重复、不改锁、不用pnpm包装，不启动服务器或付费模型。实际factory／F helper／LangGraph配资源端口及consumer替身验收，不声称真实worker／FileEdit；第3／4组及公共index不在本次实施。

### 2026-11-09 任务3.2真实保存切片授权追加

Task `task_7e0ffd184b6c`／Dispatch `ctx_0b83cd0b0920`明确实施3.2，允许本线测试专属注册器将实际factory装配到KernelApplication／worker／SQLite／FileEdit，外部边界使用隔离合成本机HTTP模型；不将内存资源／consumer替身当真实保存。写集限本图、领域、本线测试／fixtures及本change，消费原F role-save／task-navigation，不修改公共protocol、harness或生产index，不扩3.3／4.1／双宿主／C2C3。依赖已齐备，不重新安装、解析包装、改锁或升级，不调用付费模型、dev服务器、真实用户数据或Git写操作。

协调者`msg_bc5d35e32791`将本次停止点收敛为不依赖新公共接口的真实保存与核查：更新丢回执虽能读取原FileEdit，worker尚无当前执行关联的只读证明入口，完整3.2保持未勾。关联修补沿原控制端`artifacts.reconcile`，公共只读接缝由F后续接线；C不自行复制关联权威或以同文／FileEdit来源把未知改为confirmed。先交本片真实成果、精确冻结及独审，后续按该真实前置续做。
