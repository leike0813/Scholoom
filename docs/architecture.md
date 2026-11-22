# Scholoom 架构设计草稿

状态：供评审；起草日期：2026-10-12。

本文把已确认的产品与基础决议组织成系统架构，并提出实施组织建议。**“已决议”不代表已实现；“设计建议”不代表用户已采纳。** 本次不改变既有产品契约，也不关闭未决议题。

阅读顺序：先读本文，再读[技术设计](technical-design.md)和[模块接口设计](module-interfaces.md)。产品行为以 [PRD](prd/README.md) 为准，术语以 [CONTEXT.md](../CONTEXT.md) 为准，决策理由及确认记录以[决策地图](../.scratch/scholoom-foundations/map.md)及对应票的正式结论为准。具体功能通过 OpenSpec 落实；实际工程状态以代码、测试和[开发说明](development.md)为准。

后续实施可从[初设规格书](initial-spec/README.md)选取目标行为与代表性场景，再通过 OpenSpec 调查、细化和交付；初设不替代正式规格或实现证据。

## 1. 目标与范围

Scholoom 是可独立执行完整科研工作的本地 Agent 系统。人类通过 Electron 工作台参与；内核在没有工作台的情况下也能管理文献、开展研究、保存成果并等待必要决定。浏览器开发入口和 CLI 使用同一套内核能力。

harness 是产品核心，其他能力优先服务 Agent，同时供人使用。移除 harness 后，文献管理、人工编辑、预览和编译仍可独立使用；加入 harness 后，Agent 成为这些能力的另一个使用者，科研运行时依托 Agent 运作。模块关系按[模块依赖决议](../.scratch/runtime-architecture/issues/01-module-dependencies-and-authority.md#answer)组织。

首阶段产品范围贯通文献获取、阅读分析、研究综合、问题与方案、研究执行、写作、审阅修订及投稿准备。工程交付可以分步，但不能将仅有文献管理或聊天界面的阶段成果视为完整产品。

架构需要同时支持：

- 跨项目共享的长期文献库，以及能独立移动、恢复的研究项目。
- 人、内置 Agent、兼容插件及对外 MCP 入口复用共同领域事实，按入口角色和有效授权开放操作。
- 持续任务跨会话、跨执行尝试继续；局部失败不抹掉已完成成果。
- QMD／MD 与既有 LaTeX 工程的开放编辑、材料定位、实际科研执行和交付。
- Windows、macOS、Linux，Linux 为主验证平台；三平台成功以实际验收为准。

首阶段不承诺云同步、多人实时协作、移动端、任意插件兼容或任意代码强隔离；不提供金额预算封顶。次数、用量、时长、并发与授权控制仍是运行时职责。依据：[PRD 范围](prd/README.md)、[#01](../.scratch/scholoom-foundations/issues/01-first-product-loop.md)、[#02](../.scratch/scholoom-foundations/issues/02-agent-first-contract.md)。

## 2. 当前实现基线

以下按当前代码整理（2026-10-19 更新）；实际工程状态以代码、测试和[开发说明](development.md)为准，本轮迁入与未完成验收见 [migrate-runtime-architecture](../openspec/changes/migrate-runtime-architecture/delivery.md)。

- 独立 Node 内核（`apps/kernel`）：生命周期排他锁与端点资料、CLI、模块装配和物理容器升级；领域与运行记录分属私有 workspace 包。
- 项目文件模块：稳定项目与文件身份、文本读写保护、结构操作与回收恢复、备份。
- 内置 Agent harness：受管独占进程运行 LangGraph 及模型 SDK，宿主统一准入、持久会话、工具收据及 checkpoint 后消费确认；凭据归 models。
- 共同科研能力：内置材料分析方法、显式调用、持久尝试与实际产物检查，复用同一授权及执行机制。
- 全局文献库：稳定题录、来源与发表版本、集合标签、逐项批次、托管／外链多附件、原字节、PDF 按页及 EPUB／HTML 按章节有界取文；共同阅读记录保存摘录、版本、可信作者及修订历史，随数据库与托管材料备份及独立恢复。材料解析共用有界受管计算进程调度；PDF 由 EmbedPDF 呈现，文档以同源规范化文字与安全结构呈现，界面和 Agent 使用同一版本位置。运行资源本地提供，原材料不写回。
- 共享契约与客户端（`packages/protocol`、`packages/client`）：schema DTO、WebSocket、认证、类型化调用、范围订阅与重连。
- 工作台（`apps/desktop`）：Electron 与浏览器共用 React renderer，经共同客户端接入真实内核；项目与文件工作台、Markdown 源码／预览／并排、设置页已接通，样例只在显式参数下注入。
- 兼容宿主（`apps/zotero-host`）：独立 Electron 入口与隐藏页面原型，未接入内核监督、未加载插件。

行为契约以[当前正式规格](../openspec/specs)为准，项目与文件工作台交付见 [complete-project-file-workbench](../openspec/changes/archive/2026-10-15-complete-project-file-workbench/)，会话管理及消息阅读见 [complete-agent-conversation-workbench](../openspec/changes/archive/2026-10-15-complete-agent-conversation-workbench/)，共同能力见 [establish-research-capability-runtime](../openspec/changes/archive/2026-10-16-establish-research-capability-runtime/)，文献库及附件见[正式题录规格](../openspec/specs/literature-catalog/spec.md)与[附件交付](../openspec/changes/archive/2026-10-16-ingest-local-literature-attachments/)。会话列表分页与当前会话分别读取，归档仅限制后续执行；消息与文件预览复用有界 Markdown Worker。本节只描述现状，不另建进度账本。

## 3. 系统结构与运行部署

### 3.1 应用入口与受管进程

同一应用数据配置保留单内核实例，由应用宿主装配领域能力、Agent 执行与客户端入口。逻辑模块、workspace 包与实际进程分别讨论，模块不机械对应微服务。

模块职责与统一 broker 沿[模块依赖决议](../.scratch/runtime-architecture/issues/01-module-dependencies-and-authority.md#answer)，进程部署与监督沿[执行进程决议](../.scratch/runtime-architecture/issues/03-session-execution-processes.md#answer)。活动 Agent 执行及独立子 Agent、advisor 执行各自独占受管进程，宿主统一准入与监督；会话、持久执行身份与 PID 分别表达。宿主故障允许执行中断并显式接续，首阶段不承诺模块独立升级或宿主故障时持续执行。

私有原生监督程序在载入业务模块前建立进程归属，以完整范围为空确认停止，失败保留未知状态和容量占用。Linux／Windows 机制、构建入口及 macOS 当前不可用边界见[开发说明](development.md#科研写作与排版)。

![Scholoom 部署与数据权威](diagrams/deployment.svg)

[PlantUML 图源](diagrams/deployment.puml)。图与下表表达目标部署，当前实现见第 2 节；统一 broker 的逻辑关系见[模块依赖图](../.scratch/runtime-architecture/issues/01-module-dependencies-and-authority.md#产品构成与依赖方向)。领域操作和变化反馈经 broker 到达共同权威及调用方，相关缓存读到确认结果后才能依其导出。Connector 的本机采集适配是接线建议，配对协议待实施调查。

| 运行位置 | 职责 | 隔离与失败范围 |
| --- | --- | --- |
| Electron main／preload | 窗口、系统集成、发现或启动内核、提供窄桥接 | 不持有领域写入权威；关窗不取消任务 |
| 工作台 renderer | 展示有界领域投影，编辑草稿，提交操作 | 不直接访问数据库、凭据或 Node 能力 |
| 独立 Node 应用宿主 | 领域权威及轻量操作、broker、连接、统一准入与执行监督 | 同一数据配置仅一个实例，同时管理一个库与多个项目 |
| 独占 Agent 执行进程 | LangGraph 推进、上下文、模型 SDK 与工具编排，包括独立子 Agent 及 advisor 执行 | 单执行故障局部处理；执行结束回收，长等待仅在安全暂停边界回收 |
| 受管计算进程 | PDF 解析等阻塞或进程崩溃风险的计算及原生处理 | 人和 Agent 共用，Worker 可用于进程内部；不持有第二份领域权威 |
| 受管程序进程 | 用户 JS／TS、自定义图、Python、CLI、编译渲染及本机插件服务 | 按执行归属管理资源与后代，人工执行不依赖 harness |
| 独立 Electron 兼容宿主 | 原包装载、Zotero 可观察对象语义、DOM 和后台能力 | 按需启动；共享宿主失败时标记所有受影响调用 |

内核与宿主独立于工作台生命周期。不默认开机自启，不新增常驻重启守护进程；无法连接尚存活的内核时不能强制替换。明确停止与连接中断必须区分。开发调试入口（`dev:browser`／`dev:desktop`）共享受管调试内核，所有权随实际开发宿主进程，最后一个宿主退出或异常失联时沿真实停机流程回收并保留数据；独立 CLI 与普通产品入口继续驻留，调试入口不接管被独立实例占用的配置。内核代码不做热替换，调试实例的共享、退出与回收由实际 dev 命令及开发 smoke 核对；运行入口见[开发说明](development.md#内核配置与生命周期)。依据：[#09](../.scratch/scholoom-foundations/issues/09-electron-architecture.md)、[#23](../.scratch/scholoom-foundations/issues/23-kernel-entry-and-lifecycle.md)。

平台负责进程控制机制，harness 负责 Agent 监督；公共执行基础独立于 harness。停止按执行归属收尾，包含已由领域模块受理的本地操作，确认停止后才报告本地取消完成；旧实例与迟到结果不能覆盖新实例状态。共享计算或插件故障只标记依赖调用，系统资源耗尽不承诺全局可用。完整生命周期与保护范围见[进程决议](../.scratch/runtime-architecture/issues/03-session-execution-processes.md#answer)，状态写入、checkpoint 与恢复沿[持久化与恢复决议](../.scratch/runtime-architecture/issues/04-execution-persistence-and-recovery.md#answer)，具体接线由后续 OpenSpec 变更落实。

通信沿[内部接口决议](../.scratch/runtime-architecture/issues/06-internal-interfaces-and-ipc.md#answer)：进程内 broker 直接调用，自有 Node 子进程用独立 IPC，Zotero 插件兼容宿主复用受认证回环 WebSocket，其内部页面使用 Electron 窄桥；客户端 WebSocket 与 SSH 接入沿同一业务契约。跨进程共享双向 JSON-RPC 机制，按角色暴露操作，版本、可用接口与操作等待规则沿同源声明；通道及调度目标见[模块接口](module-interfaces.md#13-通信承载与调用调度)。当前已接入本机 broker、客户端 WebSocket 和自有 Node IPC，真实范围及证据见[迁移交付](../openspec/changes/migrate-runtime-architecture/delivery.md)；SSH 和插件兼容宿主接线仍属后续范围。

### 3.2 七个逻辑模块

| 模块 | 对外提供的能力 | 自身掌握的职责 | 调用关系 |
| --- | --- | --- | --- |
| 文献管理 | 获取与管理、材料读取、分层检索、分析和主题知识访问 | 库来源身份、题录、附件、批注及库内研究关系 | 经 broker 使用平台能力；保存科研运行时提交的库产物 |
| 内置 Agent harness | 通用 Agent 执行、工具调用、工作包委派、等待与恢复 | 调度、会话、执行记录与 checkpoint | 业务适配接入科研方法和工具，跨模块操作经 broker |
| 工作台界面 | 导航、指令、阅读编辑、审查和人类介入 | 展示状态、草稿、选择、布局和暂态交互 | 经共同客户端接入 broker，使用共同领域能力 |
| 科研业务与内容 | 业务 Graph／子图、节点实现与资源、能力入口及交付检查 | 业务步骤与控制、输入产物与检查要求、角色配置 | 科研运行时依托 harness，结果经 broker 交回所属领域 |
| 执行环境与沙箱 | 受管程序、环境供给、资源与取消 | 进程、解释器、工具版本、实际退出与输出 | 人和 Agent 共用执行基础，harness 承担 Agent 监督，平台提供进程机制 |
| Zotero 插件兼容层 | 选定原插件能力、Zotero API／SQL／DOM 兼容 | 兼容对象、插件配置与专属缓存 | 经 broker 接入共同文献权威 |
| 研究项目与研究资产 | 项目、任务、计划、稿件、证据主张、问题决定、上下文与归档 | 项目事实、开放文件定位及有意义的成果版本 | 经 broker 引用库来源并提供共同项目操作 |

这里的“文献分析”包含两个协作面：科研运行时依托 harness 执行方法，文献模块管理库产物及其依赖。对项目问题作出的判断由项目模块保存。跨模块动作统一经 broker，包括使用平台与公共执行能力；模块内部调用、静态类型与普通共享库依赖不经 broker。入口建立可信身份，领域操作核对有效授权；模块不直接访问其他模块的数据库连接或表。

**已确认的组织方向：** 宏观模块采用私有 workspace 包和明确导出，允许共同依赖，使模块可连同必要依赖及宿主适配提取为独立产品；不承诺独立部署。broker 负责注册、路由、模块消费范围约束及可信上下文传递；宿主侧负责装配、生命周期和应用级资源准入；领域模块掌握最终授权、业务规则及持久化顺序。模块通过所需契约和受限消费接口接入，独立测试可替换该接口，具体边界沿[模块依赖决议](../.scratch/runtime-architecture/issues/01-module-dependencies-and-authority.md#包隔离与独立提取)。`packages/protocol` 保持跨边界契约，`packages/client` 保持通用连接与调用；现有功能的包划分和接线由 [migrate-runtime-architecture](../openspec/changes/migrate-runtime-architecture/design.md) 承接。

架构方向通过机器可读依赖策略、源码与包依赖检查，以及同源契约的类型、注册和运行时校验约束实现；具体职责见[接口事实源与实现约束](module-interfaces.md#11-契约事实源与实现约束)。现有模块已接入 `architecture.json`、真实违约夹具、编译期反例和运行时校验；实际覆盖见[迁移交付](../openspec/changes/migrate-runtime-architecture/delivery.md)，不以通用 lint 或文档表述代替检查结果。

平台访问按[平台决议](../.scratch/runtime-architecture/issues/02-platform-access.md#answer)提供有资源范围的能力与受控原生适配，按宿主注册实际保证；领域规则留在所属模块。资源端条件保存、生命周期、能力缺失及真实验证边界见[平台接口组织](module-interfaces.md#12-平台能力与原生适配)，进程位置沿上述执行部署。

### 3.3 本机与 SSH 远程部署

按[远程部署决议](../.scratch/runtime-architecture/issues/05-local-and-remote-deployment.md#answer)支持全部本机，以及客户机工作台通过 SSH 接入工作机完整运行环境两种方式。远端方式下，应用宿主、文献库、项目、Agent、模型配置与凭据、计算及兼容宿主都位于工作机；客户机保留工作台、草稿及 SSH 登录资料。上面的进程部署在对应运行环境内部成立，不因跨机连接复制数据权威。本机库与远端项目混用、仅委派远端计算后置。

工作台负责组件准备、内核发现或启动与 SSH 隧道，工作机内核仍只监听回环地址。文件以远端为准，本机承担交互和展示，材料明确上传或下载，不自动同步两端目录。断线不取消已受理工作，本机保留草稿且不自动补发新操作；重连先核查实际状态。兼容时复用已有内核，升级由用户选择时机，不能强停共享内核以满足当前客户端。

远端核心支持无桌面服务器，插件按实际依赖与显示条件启用；三平台为目标，优先验证 Linux。组件下载、安装范围和实际能力验收沿同一决议，当前本机实现不代表上述远程路径已经交付。

## 4. 领域事实与数据权威

### 4.1 身份、关系与执行分离

术语完整定义见 CONTEXT。架构必须保留以下关系：

- 研究问题与任务多对多；主题与研究问题多对多。任务可以只服务文献库，也可以暂未关联问题。
- 来源覆盖文献及项目数据、代码、实验、结果和图件。证据指向具体材料版本；支持、反驳和限制是带研究语境的关系。
- 项目可以包含多份稿件。稿件共享来源与研究成果，各自保留表述、投稿目标及审稿轮次。
- 研究任务负责持续目标；能力调用记录一次明确科研使用；执行记录描述尝试与恢复；会话承载交流与运行上下文。四者身份不与网络请求或连接绑定。
- Agent 会话统一建模，研究任务是通过工具交互的业务对象，会话不设类型或显式任务绑定，依据 [#43](../.scratch/scholoom-foundations/issues/43-free-agent-conversation-and-research-tasks.md)。运行入口及能力调用契约仍须按此细化，下方领域图只覆盖任务相关工作的部分记录关系，不表示会话所属任务。
- 会话沿用通用 harness 的工作自由度，多个会话可并行操作同一文件或业务对象；不按会话设置对象独占或要求预先建立协作关系。内容保护与冲突协调由实际读写接口承担。
- 发现、主张、正式决定、正文变化、程序退出与任务完成分别表达。任何一项不能自动替代其余状态。

对象按价值渐进建立，不要求逐句结构化正文，也不为一次工具或 Skill 使用自动新建任务。依据：[#06](../.scratch/scholoom-foundations/issues/06-research-domain-boundaries.md)、[#17](../.scratch/scholoom-foundations/issues/17-native-research-capability-model.md)、[#31](../.scratch/scholoom-foundations/issues/31-core-research-business-model.md)。

![研究对象、执行身份与数据归属](diagrams/domain-ownership.svg)

[PlantUML 图源](diagrams/domain-ownership.puml)。这里只画影响接口设计的核心关系；多重性表示候选领域关系，不预定物理表结构。执行会话关联与能力调用记录仍按实际运行需求建立。

### 4.2 权威分配

先按研究语境确定事实属于文献库还是项目，再选择持久化位置；Evidence／Claim 等对象类型本身不决定全局归属。任务、计划和必要执行记录同样跟随其负责的库或项目。

| 事实或内容 | 权威位置 | 其他模块如何使用 |
| --- | --- | --- |
| 库来源、题录、附件记录、批注、文献自身主张、可复用分析 | 全局文献库数据库与对应开放材料 | 项目持引用；引用不转移归属 |
| 项目问题、任务计划、选用证据、项目主张、稿件关系、Issue／Change／Decision | 项目目录内数据库，关联工作区工件 | GUI 与 Agent 调用共同项目接口 |
| 正文、笔记、代码、数据、图件、业务 Graph 源码与节点资源 | 实际源文件或文件组 | 数据库保存身份、关系和必要状态；预览是派生结果 |
| 已保存关键证据、提交稿与审稿轮次 | 按用途留存的材料版本和成果快照 | 表达历史使用内容，不作为另一份当前可编辑库记录 |
| 会话、指令、消息、执行与工具事实 | 宿主侧 harness 持久记录 | 服务交互、诊断与内部恢复；会话可用完即弃，不承担工作事实权威 |
| 执行图 checkpoint | 每执行尝试独立的私有存储，当前有效实例在执行进程独占读写 | 宿主记录归属与位置；不能替代领域事实，也不与业务数据库共享访问权限 |
| 项目位置登记与摘要 | 应用配置／可重建登记 | 项目读取恢复不依赖全局登记 |
| 全文／语义索引、解析缓存、定位视图、工作区概览 | 可重建派生层 | 不覆盖正式决定、身份绑定、合并结果或已建研究关系 |

项目结论经明确整理才能成为跨项目知识，并保留最初来源与成立条件。核对文献确实如此表述，不等于本项目接受其判断。

运行记录的模块归属不预定物理数据库数量。执行进程经 broker 使用宿主侧记录和领域能力，不直接打开库或项目业务数据库；工具收据复用已有 harness 机制，不另建通用业务台账。保存顺序及未知效果核查沿[持久化与恢复决议](../.scratch/runtime-architecture/issues/04-execution-persistence-and-recovery.md#answer)。

数据库使用自身事务。开放文件允许人和 Agent 在授权内直接工作，不建立所有文件与数据库之间的通用事务、事件溯源或版本冻结平台。普通修改直接应用、可看差异和撤销；只有确需先审时走候选提案。共同文件接口内部按文件串行核对与保存，整份内容已变化即返回重读，由 Agent 重新提出修改，不做通用自动合并。目标不明或持续竞争只暂停相关修改，多文件逐项报告结果；外部程序不受内部串行约束。

内部身份与 DOI、Zotero key、citekey、路径分开。项目 `.bib`／CSL JSON 保留手工内容，库导出不整份覆盖；文件修改也不自动写回全局题录。依据：[数据 PRD](prd/data-and-operation.md)、[#13](../.scratch/scholoom-foundations/issues/13-storage-and-change-model.md)。

## 5. Agent 与科研业务的协作

统一使用 LangGraph、LangChain、Deep Agents 的 JavaScript／TypeScript 路线。LangGraph 承担图、checkpoint 和等待恢复；LangChain 提供模型与工具执行基础；Deep Agents 提供可定制 harness 基线。多模型供应商共用这一执行机制，不接入 ACP 外部 Agent 或第三方 harness。具体 SDK 扩展点在实现时核对，不把框架内部状态变成领域模型。

通用 harness 负责会话、上下文、模型与工具执行、子 Agent 和恢复；科研模块提供实际业务 Graph／子图、节点实现、能力入口及交付检查。业务步骤、依赖、分支、必要检查和人工等待由 Graph 表达，节点指导与资源服务具体工作。模块通过自身接口独立验收，按需要替换模型、文件、进程或领域依赖，不要求可替换整个执行引擎。普通会话与科研能力调用分别表达，沿 #43 细化通用入口。

按已采纳的[多 Agent 初设 #46](../.scratch/scholoom-foundations/issues/46-multi-agent-interaction.md)，subagent 委派、已有会话间主动协作与 advisor 共用原生运行设施，分别明确管理责任、上下文和触发方式。跨会话沿持久收件箱、执行边界消费与有界唤醒组织，不强制创建研究任务；通信不取得对方会话控制权，用户暂停或停止后不因来信自动恢复。A2A 沿[外部接口决议](../.scratch/runtime-architecture/issues/07-external-interfaces-and-extensions.md#answer)后置到明确实际对接需求，内部执行方向沿 #07；具体契约和 SDK 接线在实现中打磨。

harness 消费的 MCP 能力由插件声明并由宿主管理配置、启用、连接、生命周期与授权，不提供任意 MCP 服务的独立接入入口。原生领域、图与 UI 扩展可使用各自接口。插件内部操作的状态、取消和恢复按实际契约验证，不能由 MCP 调用或 checkpoint 推断。

Scholoom 对外提供 MCP 已沿[外部接口决议](../.scratch/runtime-architecture/issues/07-external-interfaces-and-extensions.md#answer)采纳：首批开放查询与有限工作请求，支持 stdio、Streamable HTTP 及 Tasks 扩展，保留普通工具路径。服务默认关闭，远程 HTTPS 接入与调用方权限明确配置；插件经宿主明确发布才进入公共能力范围。各路径复用领域权威、协作请求及内置执行，不接入第三方 harness。

工作请求可以推进已有研究任务或完成临时工作，由获准接收请求的已有会话或新建普通会话承接；请求处理、科研交付与协议 Task 状态分别表达。具体授权、撤回、发现及公共契约稳定性以该决议为准，接线与互操作尚待 OpenSpec 实施验证。

普通会话继续调用已授权工具并保存产物，不为每个问题另建业务图。明确调用科研能力时，运行时核对输入并执行对应业务 Graph，自动处理必要调用记录及交付检查；内部节点与子图沿步骤和结果记录，不逐层新建业务调用。科研任务、能力调用、流程执行状态及会话身份分别表达。

流程承载采用[科研业务 Graph 决定](../.scratch/domain-development/issues/04-research-methods-scope.md#graph-承载科研业务流程)：旧 Skill／capability 包拆为 Graph 流程、节点指导、模板、程序和校验素材。提示词或辅助 Skill 可供节点取用，完整业务流程不能继续仅由 `SKILL.md` 指挥通用 Agent 循环。能力声明继续提供身份、输入、交付及 Graph 引用，具体注册与字段由实施规格核对，声明不另建流程定义。首批 Graph 由 Scholoom 的 TypeScript 源码定义并注册，用户／项目使用已开放参数；自定义 Graph 功能后置，配置不扩大授权或绕过必要检查。具体业务流程按用户要求另行设计。

当前内置材料分析交付仍读取 `SKILL.md` 后执行通用 Agent 图，已具备调用记录及实际产物检查，尚未实现本轮要求的科研业务 Graph。现有[正式规格](../openspec/specs/research-capabilities/spec.md)与归档交付保留实际范围，业务 Graph 接线及迁移由后续 OpenSpec 承接。

Agent 在提出方案、完成分析、改变研究条件或明确下一步时，通过文件或领域工具保存相应科研内容。内核负责产物关联、执行记录、上下文发现及实际保存结果核对。科研承接不能依赖 session context 或 transcript；所需研究内容必须能从工作区持久化材料、研究记录与事实取得。执行中断后按实际任务、材料与已完成成果继续，不要求精确重放全部模型调用。

工作区提供概览、发现和读取入口。概览展示目标、约束、稿件、进展、决定、问题及下一步，每项附实际来源引用；它是派生视图，完整分析、研究条件与论证仍沿引用从权威材料读取。

分工使用主 Agent、执行者、学术审阅者和可显式启停的文风 advisor。独立审阅者首轮不接收其他审阅结论，将报告与候选修改保存为工作区产物，默认不直接改稿；主 Agent 汇总并安排获授权执行者修订。汇总保留分歧，不用多数票确认科研结论。advisor 仅监督 Agent 生成文本，向写作 Agent 提建议，由写作 Agent 依据研究材料处理；不形成无限互相触发的润色循环。

依据：[#07](../.scratch/scholoom-foundations/issues/07-agent-runtime-boundaries.md)、[#18](../.scratch/scholoom-foundations/issues/18-native-capability-runtime-and-content.md)、[#25](../.scratch/scholoom-foundations/issues/25-harness-business-integration.md)、[#35](../.scratch/scholoom-foundations/issues/35-research-workspace-context.md)、[#36](../.scratch/scholoom-foundations/issues/36-research-business-methods-workflows.md)、[#37](../.scratch/scholoom-foundations/issues/37-multi-model-research-collaboration.md)。

## 6. 主要跨模块路径

### 6.1 文献获取、理解与维护

检索、Connector、标识符、文件导入和 Zotero 迁入进入共同文献模块。模块处理身份、去重与材料管理；候选、收录、全文可读、分析可用分别表示进展。材料就绪后，harness 运行基础分析，形成 Digest、参考文献提取、引用分析与文献评价。

题录、Digest、原文共同参与有界混合检索。Agent 可以按需要直接读原文，三层是信息组织而非必须逐层通过的关卡。材料服务可无阅读窗口运行；界面选区和 Agent 引用共享材料版本与位置契约。

分析及综合保存实际依赖与发现范围。变化先识别受影响候选，再由 Agent 判断科研影响；维护失败保留旧可用成果并显示过期或来源问题。库级分析与主题综合继续按维护规则运行；对当前没有 Agent 在工作的项目，仅保存影响线索，恢复项目时提示，由用户手动启动复核。未经科研核对的候选影响不能表示为原结论已失效。依据：[文献 PRD](prd/literature.md)、[#32](../.scratch/scholoom-foundations/issues/32-literature-management-behavior.md)、[#33](../.scratch/scholoom-foundations/issues/33-layered-literature-knowledge.md)、[#34](../.scratch/scholoom-foundations/issues/34-analysis-synthesis-maintenance.md)、[#42](../.scratch/scholoom-foundations/issues/42-cross-module-research-walkthrough.md)。

### 6.2 研究执行与成果论证

研究任务保存问题、条件、计划和交付要求；执行环境在项目工作目录运行程序，将数据、代码、报告和图件留在工作区。harness 关联执行记录与实际成果，科研业务检查产物、来源、数值与结论适用条件；程序退出成功仅说明执行结果。

重计算按[进程决议](../.scratch/runtime-architecture/issues/03-session-execution-processes.md#answer)的实际故障范围部署，使用共同取消和资源管理；Worker 不替代所需进程隔离。项目中缺少某个材料或执行失败只影响实际依赖工作；已完成成果可以继续使用。正式决定在共同领域服务中等待授权答复，GUI、CLI 与 Agent 看到同一待处理事项。

### 6.3 写作、审阅和修订

新稿默认 QMD，MD 用于笔记与报告，LaTeX 沿已有工程。源码与可视编辑共用同一源文件权威；无法理解的内容必须保留。编辑器、阅读器、图件及 Agent 面板通过共同对象引用提交指令。

原生 Typst 与 QMD 的 Typst PDF 共用 editor 的私有编译程序。项目域核对其实际请求的每份材料，editor 在私有工作空间准备输入、登记包版本并发布产物。QMD 的中间 Typst 源码只在工作空间内生成。包获取是独立的显式操作。

审阅意见关联实际稿件、当时摘录及可用位置，修改后检查实际差异与回应；意见处理、实际应用与整体交付分别可查看。按 [#44](../.scratch/scholoom-foundations/issues/44-defer-continuous-precise-source-location.md)，当前架构不以持续精确原文定位为前提，不安排逐句持续关联、随编辑跟踪或自动重定位功能。撤销保护后续编辑并回到原任务，通知不等于 Agent 已消费。正文变化不自动改写已确认主张。普通预览读取正文与已有结果，工程计算、构建 hook 和可执行扩展经授权进入受管执行；失败时保留并明确标注最后成功结果。

交付关联实际稿件版本和资源，支持 DOCX、PDF、LaTeX 源文件；外来复杂文稿与批注保留原件，不承诺无损双向编辑。依据：[#27](../.scratch/scholoom-foundations/issues/27-research-results-and-argumentation.md)、[#28](../.scratch/scholoom-foundations/issues/28-manuscript-writing-review-and-revision.md)、[#38](../.scratch/scholoom-foundations/issues/38-workbench-artifact-interaction.md)、[#40](../.scratch/scholoom-foundations/issues/40-research-execution-environment.md)。

### 6.4 续做、迁移与归档

关闭工作台不结束任务，结束会话不结束研究。用户发送消息推进同一会话，恢复与核查由内部处理；重启本身不自动开工。系统先纳入最新要求，再读取当前材料、正式决定、所属模块状态与实际成果，核查遗留程序及未知效果。保留中的会话正常跨轮保持有效上下文；兼容 checkpoint 可辅助恢复，失效时可重新组织执行。会话可用完即弃，工作推进不依赖其记录或上下文，也不为恢复自动创建任务。后台结果由 Agent 判断后续，用户已停止的工作不因结果到达自动重启；必要记录无法保存时停止依赖它的新操作，独立工作可继续。完整契约见[持久化与恢复决议](../.scratch/runtime-architecture/issues/04-execution-persistence-and-recovery.md#answer)与[持续保存和交付](../.scratch/scholoom-foundations/issues/25-harness-business-integration.md#持续保存分批交付与恢复)。

移动项目保留项目内事实，外部材料按实际可达性重连。研究包用于独立交付、迁移或归档，日常写作直接连接库材料与成果，无需先导出包；独立项目包包含选用材料并列出未包含依赖。备份覆盖明确范围并验证恢复。Zotero 单向迁入保持源库原状，保存来源映射，断点续做保护迁入后的编辑；撤回只处理仍可安全撤销部分。依据：[#29](../.scratch/scholoom-foundations/issues/29-research-continuation-and-reuse.md)、[#41](../.scratch/scholoom-foundations/issues/41-zotero-ecosystem-integration.md)。

损坏诊断和旧备份恢复在独立副本上进行，保护当前数据与后续成果，支持选择性取回；合并、批量删除等高影响操作提供专门恢复路径，有冲突时由用户选择，不承诺任意两库自动合并。依据 [#13](../.scratch/scholoom-foundations/issues/13-storage-and-change-model.md#损坏与误操作后的恢复)。

## 7. 外部系统与复用边界

Scholoom 维护自有工作台、daemon 与共同客户端，Paseo 主要提供连接、SSH、生命周期、订阅、诊断及界面组织的借鉴，按具体职责评估可吸纳实现，不整体 fork 或迁入其 daemon／provider 体系。前端继续使用 React DOM＋assistant-ui，依据 [#12](../.scratch/scholoom-foundations/issues/12-technology-stack.md)。

Zotero 兼容层初始固定 Zotero 10.0.5 源码与接口基线，以独立 Electron 宿主提供 Node＋Chromium 环境，支持指定 BBT、茉莉花原包；原插件发布包及代码保持不变，适配由 Scholoom 宿主承担。产品使用不要求另行安装或启动 Zotero。宿主需要保持对象身份、同步属性、异步方法、可修改原型、SQL 与 DOM 等实际可观察语义；跨进程通信使用 DTO 不意味着插件对象可全部退化成 JSON 投影。兼容数据写入最终进入共同文献权威，插件缓存不成为第二份题录主库。

Scholoom Connector 复用采集与 translator 源码，拥有自己的保存交互与配对，与官方 Zotero 扩展共存；不再以官方 Connector 无改动直连作为承诺。迁入后独立维护，默认不双向同步。

旧 zotero-agents、ResearchSpec 和相关代码按语义与成熟方法吸纳，不兼容旧包、CLI 或执行引擎，不复制重复的取材和写回流水线。重计算按已确认 TypeScript 路线组织，旧 Rust 原型指标不作为新架构性能证明。项目采用 AGPL-3.0，仓库当前声明为 AGPL-3.0-only；第三方源码按实际许可、版本与组合记录来源，换语言或分进程不自动解决许可条件。受非商业等限制的内容不成为默认内置依赖。

依据：[#03](../.scratch/scholoom-foundations/issues/03-zotero-plugin-host-research.md)、[#04](../.scratch/scholoom-foundations/issues/04-zotero-ingest-research.md)、[#05](../.scratch/scholoom-foundations/issues/05-zotero-compatibility-policy.md)、[#08](../.scratch/scholoom-foundations/issues/08-existing-project-integration.md)、[#16](../.scratch/scholoom-foundations/issues/16-zotero-host-prototype.md)、[#19](../.scratch/scholoom-foundations/issues/19-existing-source-and-rust-reuse.md)、[#41](../.scratch/scholoom-foundations/issues/41-zotero-ecosystem-integration.md)。

## 8. 工作台、Figma 与开发 harness

按 [#45](../.scratch/scholoom-foundations/issues/45-interactive-research-reports.md)，交互式科研界面作为 Agent 与工作流共用的一等原生接口：调用方呈现和更新界面，工作台承载显示并回传用户选择与输入，后续工作沿共同执行路径处理。zotero-agents 与 ResearchSpec 迁入工作流复用该入口；界面不另立研究事实或执行权威，具体接口及运行隔离待细化。

已有产品契约包含 Agent、文献、写作、审查四种预设，首次进入 Agent 布局。布局切换保留任务、稿件草稿、未发送指令和附加材料，不改变对象归属或授权。具体分区比例、组件造型、面板展开方式由并行 Figma 设计与实际交互评审确定；[#39](../.scratch/scholoom-foundations/issues/39-writing-live-preview.md)的预览布局、刷新与性能要求仍待确认。

导航分别呈现持续任务、Agent、会话与资源，研究对象可以独立查找。会话与对象导航独立，切换会话保留各自草稿和附加材料，不替换正在阅读或编辑的对象。文献库有独立入口；从项目打开库材料时保留原有工作上下文，并明确浏览来源和交给 Agent 的材料。

**协作建议：** Figma 提供整体布局、信息层级及关键状态；本项目 UI harness 在真实 Workbench 上调整间距、键盘、滚动、选择、状态反馈与性能。实现时将采纳的 Frame 链接关联到具体 OpenSpec 变更；设计图中的示例不自动成为领域契约或已实现能力。

工作台继续在 `Workbench.tsx` 及共同样式上演进。浏览器与 Electron 共用组件、session 和事件路径；场景只注入数据与回调。真实状态从共同客户端获得，不为 Figma 稿或测试另造一套消息控制器、研究状态或专用工作台。

需要同时区分两类 harness：**科研 Agent harness** 是产品内核的执行与恢复系统；**UI／开发 harness** 是同一工作台的开发场景和验证设施。Orca 属于外部开发工具，不进入产品科研执行链。依据：[工作台 PRD](prd/workbench.md)、[#10](../.scratch/scholoom-foundations/issues/10-workbench-interaction.md)、[#20](../.scratch/scholoom-foundations/issues/20-ui-debugging-and-e2e-harness.md)、[开发说明](development.md)。

## 9. 实施顺序建议与评审边界

建议顺序、阶段依赖、验收节点及 Figma 并行安排集中在[实施路线图](implementation-roadmap.md)，不在本文维护第二份阶段表。首个变更沿已决议 #23；每步通过项目默认 OpenSpec schema 固化行为、调查具体接口并验收真实接线，路线图不等于已批准的全部实施任务。

Figma 未就绪时，行为已明确的模块可先接入同一工作台，以功能性界面和真实模块夹具获得反馈；视觉与复杂布局分批收敛。最终 UI 交付仍需在同一工作台和真实 Electron 上验证。

评审重点：模块归属是否完整；设计建议是否满足低摩擦协同；技术设计中的订阅、局部修改、恢复和宿主写回是否足以进入首个功能变更。尚需实验或用户决定的部分集中列在[技术设计待决表](technical-design.md#13-待决事项与实施调查)。

## 10. 需求覆盖与证据入口

| 需求面 | 本文 | 技术设计 | 主要来源 |
| --- | --- | --- | --- |
| 全流程、场景与领域 | §1、§4、§6 | §4、§6、§12 | [PRD 总览](prd/README.md)、[#26](../.scratch/scholoom-foundations/issues/26-research-scenarios-and-existing-toolchain.md)、[#30](../.scratch/scholoom-foundations/issues/30-research-scenario-coverage.md) |
| 文献与生态 | §6.1、§7 | §7、§10 | [文献 PRD](prd/literature.md)、#32–34、#41 |
| 科研工作与多模型 | §5、§6.2 | §6、§8 | [科研 PRD](prd/research.md)、#17–18、#25、#35–37 |
| 工作台与写作 | §6.3、§8 | §5、§9 | [工作台 PRD](prd/workbench.md)、[#11](../.scratch/scholoom-foundations/issues/11-reading-writing-format.md)、#38–40 |
| 数据与运行 | §3、§4、§6.4 | §2–5、§8、§11 | [数据 PRD](prd/data-and-operation.md)、#09、#13、[#22](../.scratch/scholoom-foundations/issues/22-model-data-and-execution-policy.md)、#23 |
| 验证与交付 | §2、§9 | §1、§11–13 | [约束 PRD](prd/constraints-and-validation.md)、[#12](../.scratch/scholoom-foundations/issues/12-technology-stack.md)、[#15](../.scratch/scholoom-foundations/issues/15-validation-and-release-discipline.md)、[#21](../.scratch/scholoom-foundations/issues/21-agent-dogfooding-and-evaluation.md) |

起草依据覆盖 `docs/prd` 的六份文档及决议 #01–42。PRD 没有正式需求编号，本稿沿用文件、章节与决议票号，不新增一套竞争编号。研究底稿未全面重跑；本稿的机制建议需要按实施范围验证。
