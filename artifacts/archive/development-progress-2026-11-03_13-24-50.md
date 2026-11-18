# Scholoom 开发进度盘点

记录时间：2026-11-03 13:24:50 +08:00（Asia/Shanghai）。

代码基线：`dev@1d85603`，最近提交日期为 2026-11-02。盘点依据为当前源码、正式规格、规划文档及归档交付记录。本次为只读调查，未重新运行测试、真实模型或目标平台验收。

Scholoom 已具备 Linux 上可用的科研工作台和首条真实文献综合路径，距离规划中的完整科研平台仍有明显的业务功能缺口。基础设施和人工操作已覆盖较广，下一阶段的主要工作是扩展科研业务流程、文献知识能力与生态接入，并完成目标平台和发布验证。

当前仓库有 25 份正式规格、44 个带任务及交付记录的归档变更、1 个暂缓提案，没有活动变更。这个状态表示已实施的有界变更完成了本阶段收口，不表示全部 PRD 已实现；归档任务中的 Windows 等后续责任也不因复选框完成而视为通过。

已经实现的主要能力如下，实际验收范围以 Linux 浏览器和真实 Electron 为主。

| 领域 | 当前已实现 | 主要依据 |
| --- | --- | --- |
| 内核与工作台 | 独立后台内核、CLI、认证连接、断线重连；多项目、多会话、双栏标签、Agent dock／overlay、状态栏和草稿恢复 | [开发说明](../../docs/development.md)、[内核规格](../../openspec/specs/kernel-lifecycle/spec.md) |
| 项目与文件 | 文件树、分块导入与传输、稳定文件身份、条件保存、修改历史、安全撤销、回收和独立副本恢复 | [项目文件规格](../../openspec/specs/project-files/spec.md)、[文件树与传输说明](../../docs/development.md#工作区文件树与传输) |
| 研究任务 | `tasks/*.task.md` 文件入口、计划与工作项、来源／过程／成果链接；人工和 Agent 共用操作，可从任务启动科研图 | [任务规格](../../openspec/specs/research-tasks/spec.md)、[任务交付](../../openspec/changes/archive/2026-10-30-establish-file-backed-research-tasks/delivery.md) |
| 本地文献库 | 手动建项、CSL JSON 导入、题录表单、集合／标签、版本关系、有限去重、历史和备份；附件托管、外链及同内容重定位 | [题录规格](../../openspec/specs/literature-catalog/spec.md)、[附件规格](../../openspec/specs/literature-attachments/spec.md)、[题录工作台交付](../../openspec/changes/archive/2026-10-30-complete-library-catalog-workbench/delivery.md) |
| 阅读与批注 | PDF、EPUB、HTML 阅读与取文；搜索、书签、高亮、笔记；文字、结构对象和图片区域可附加到 Agent 输入，保留来源版本 | [阅读规格](../../openspec/specs/literature-reading/spec.md)、[共同上下文规格](../../openspec/specs/workbench-agent-context/spec.md) |
| Agent 运行 | 流式对话、追加指令、取消、checkpoint 接续、授权复查和成果关联；命名模型配置与会话覆盖，目前模型接入为 MiniMax | [harness 规格](../../openspec/specs/agent-harness/spec.md)、[模型目录源码](../../packages/models/src/catalog.ts) |
| 子 Agent 委派 | 有界工作包、独立进程、资源与工具限制、成果核查和局部取消；已有通用 worker、证据审阅角色 | [委派规格](../../openspec/specs/agent-delegation/spec.md)、[委派交付](../../openspec/changes/archive/2026-10-30-add-bounded-agent-delegation/delivery.md) |
| 写作与排版 | Markdown／QMD 源码与可视编辑、LaTeX 工程、预览、Quarto／latexmk 排版、HTML／PDF／DOCX 导出及最后成功产物保护 | [编辑器规格](../../openspec/specs/workspace-editor/spec.md)、[排版规格](../../openspec/specs/manuscript-rendering/spec.md)、[编辑器交付](../../openspec/changes/archive/2026-10-20-add-research-writing-editor/delivery.md) |
| 科研程序运行 | Node、已有 Python／Conda、受管 uv 环境；准备授权、日志、取消、后台移交、输出打开和重启核查 | [程序规格](../../openspec/specs/project-program-runs/spec.md)、[程序交付](../../openspec/changes/archive/2026-10-30-add-project-program-runs/delivery.md) |
| Zotero／BBT | Linux 首批普通期刊路径：原值核对、补引用键、键保护、题名更正、BibTeX／BibLaTeX 导出；兼容宿主默认禁用，真实用户库尚未开放 | [BBT 规格](../../openspec/specs/zotero-host-bbt/spec.md)、[BBT 交付](../../openspec/changes/archive/2026-10-30-connect-zotero-host-bbt/delivery.md) |

最近完成的两项业务交付需要单独说明。

**项目定向文献综合已完成 Linux 阶段交付。** 当前唯一生产科研图为 `scholoom.project-literature-synthesis@1`。它从任务选取材料，实际读取、比较、保存报告与过程，处理来源失败，并支持补材料后的新会话续做。变更任务为 12/12；真实 MiniMax 样本经人工审阅反馈和事实校订后，独立评价达到 C1–C5。这个结果证明限定科研路径可用，仍需要人的介入，不能推定为无人干预首轮成功或所有论文任务均能正确完成。依据见[生产图注册](../../apps/kernel/src/research-graphs/index.ts)和[综合交付记录](../../openspec/changes/archive/2026-10-31-add-project-literature-synthesis/delivery.md)。

**交互式科研报告已完成 Linux 阶段交付。** 变更任务为 27/27，支持保存和打开 HTML／JS 报告、筛选排序、对象选择回传、worker 更新、草稿保护、准确旧版重开及新会话接续。真实系统隔离、浏览器和 Electron 产品链路已有分层验收证据。活动报告需要配置受保护运行安装，未配置时明确不可用；它不承诺完整 Web 平台兼容。正式生产科研图中的报告等待节点和业务输入映射仍需随对应 Graph 实现，不能把机械接续样本当作科研业务已经全部接通。依据见[报告规格](../../openspec/specs/interactive-research-reports/spec.md)、[报告交付记录](../../openspec/changes/archive/2026-11-02-add-interactive-research-reports/delivery.md)和[工作台初设中的接线边界](../../docs/initial-spec/workbench.md#requirement-w-06-交互式科研界面与持久报告)。

规划中尚未实现，或只完成了部分基础的功能主要有以下几类。

| 方向 | 当前边界与剩余缺口 | 主要依据 |
| --- | --- | --- |
| 在线文献获取 | 学术来源检索、标识符添加、在线全文获取、自有 Connector 尚未交付；目前主要依靠本地材料和 CSL JSON | [文献初设 L-01](../../docs/initial-spec/literature.md#requirement-l-01-多入口摄取与渐进可用) |
| 完整文献管理 | 通用格式导入、疑似重复合并、题录／附件回收站及完整删除历史尚未交付；已有有限去重和项目文件回收不替代这些能力 | [文献初设 L-02](../../docs/initial-spec/literature.md#requirement-l-02-身份分组与删除保护)、[科研初设 R-02](../../docs/initial-spec/research.md#requirement-r-02-研究关系与计划) |
| 库内知识系统 | 库级全文／语义混合检索、持久 Digest 与分析管理、研究主题、增量综合、依赖变化和自动维护尚未形成完整产品能力；现有库查找主要匹配题名／DOI，单文档搜索不构成库级检索 | [文献初设 L-05 至 L-08](../../docs/initial-spec/literature.md#requirement-l-05-分层取用与分析产物)、[文献 PRD](../../docs/prd/literature.md) |
| 完整科研业务流程 | 问题与方案设计、实验解释、整篇论文写作、稿件审阅、投稿准备、审稿修订回复等正式 Graph 尚未交付；普通 Agent 文件工具、材料分析能力包和人工编辑器已有基础，当前产品仅注册文献综合图 | [科研初设 R-03／R-04](../../docs/initial-spec/research.md#requirement-r-03-科研业务-graph能力发现与调用)、[科研 PRD](../../docs/prd/research.md)、[生产图注册](../../apps/kernel/src/research-graphs/index.ts) |
| 科研关系与决定 | 主题—研究问题关系、证据—主张管理、多稿件共享研究事实、正式决定的共同管理仍待实施；任务链接与 Graph 等待已实现其局部契约 | [科研初设 R-02／R-06](../../docs/initial-spec/research.md#requirement-r-02-研究关系与计划) |
| 更完整的 Agent 协作 | 跨会话持久收件箱、有界唤醒、文风 advisor、更多模型供应商仍待接入；当前父子委派覆盖明确工作包，不包含这些协作机制 | [科研初设 R-09／R-10](../../docs/initial-spec/research.md#requirement-r-09-持久收件与有界唤醒)、[模型目录](../../packages/models/src/catalog.ts) |
| Zotero 深度生态 | 茉莉花、复杂类型／原值映射、Reader／PDF 写回、自动导出、外部 pull export、既有 Zotero 库单向迁入尚未交付；扩展提案以暂缓、未实施留档 | [生态暂缓提案](../../openspec/changes/archive/2026-10-30-extend-zotero-ecosystem-compatibility/proposal.md)、[生态初设](../../docs/initial-spec/ecosystem.md) |
| 远程与扩展 | SSH 远端完整环境、对外 MCP 服务、harness 消费的插件 MCP 管理尚未接线；当前为本机基线，A2A 另行后置 | [约束与验证 PRD](../../docs/prd/constraints-and-validation.md)、[初设边界](../../docs/initial-spec/README.md#待定事项与验证假设) |
| 发布与环境供给 | 自带 Node／科研工具的完整分发、签名安装包、更新及三平台实际验收仍未完成；当前目录包仍要求本机 Node 24，已有 Python／uv 的运行与有限环境准备不等于工具自动供给已完成 | [开发说明中的目录包边界](../../docs/development.md#验证与目录包)、[发布与更新要求](../../docs/prd/constraints-and-validation.md#发布与更新要求) |

平台状态分别如下。

| 平台 | 已确认状态 | 剩余限制 |
| --- | --- | --- |
| Linux | 已完成上述阶段的浏览器与真实 Electron 验收，报告也有受保护系统安装及当前目录包 smoke 证据 | 仍需完整科研业务、广泛真实任务评价及稳定版发布验证 |
| Windows | 已有构建与部分真实专项验证 | 文献、兼容宿主、程序等完整业务／生命周期及实际分发尚未交付，不能以 Linux 签收替代 |
| macOS | 保留人工编辑、题录／附件管理、历史查询及已有成果访问 | 受管执行明确不可用，Agent、科研图、材料解析、程序运行和完整排版等能力在创建 worker 前拒绝，不回退为无隔离执行 |

平台边界见[开发说明](../../docs/development.md#科研写作与排版)、[Linux 阶段共同安排](../../.scratch/domain-development/parallel-development-plan.md#linux阶段最小收口2026-10-30)及各变更交付记录。

用户／项目自定义 Graph、预览布局和刷新体验进一步打磨属于后置工作；基础预览与排版已经实现。持续精确原文定位、自动重定位、云同步、多人实时协作和移动端不属于当前阶段的待交付承诺。普通程序仍按可信代码执行，其受管进程归属保证与活动报告的专用隔离保证应分别理解。

部分旧计划、PRD 状态描述和交付过程段落保留了历史截点。例如开发说明仍有“多 Agent 尚未接入”的旧概述，而后文及正式委派交付已记录实际实现；综合交付中对交互报告 21/27 的描述也早于报告最终 27/27。当前状态以实际代码、正式规格及对应 delivery 顶部最新结论核对，不沿用这些旧状态。

本次未重跑测试或复验全部缓存证据，也未操作真实用户库、系统服务或其他工作树。现有验收覆盖限定样本与平台，完整论文科研质量和三平台发布仍未完成；本文件是上述代码基线的时间戳快照，不替代所属规格和交付记录。
