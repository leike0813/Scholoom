# C1 实现方案

本文件记录实施前方案；文内“本轮”指规划派发。2026-11-09 第1组实际实施及验证见 [delivery](delivery.md)，当前进度由 [tasks](tasks.md) 维护，未实施部分不因已有领域模块而算交付。

第2组补充：私有factory只到语言／覆盖等待，覆盖接受后保存决定并停在 `coverage-accepted`，不会报告整体完成或生成工作板。稿件结构／主张／支撑在原子化前保存。当前用户约束保存在同份计划可选 `constraints`（实际instructionId、原答复text、适用sourceIds）中，节点notes只从它派生；当前约束同时进入覆盖／计划决定快照。范围收缩保留仍适用约束，完全属于被排除材料的约束从当前范围移除，混合范围先等待真实用户明确重述／替换；原版本及实际指令保留历史，不能回灌模型。受审快照不含历史decisions，异常选择只用当前用户消息和身份元数据。F冻结helper已同步；固定节点资源沿既有ResearchContent装载并随research构建复制，细节与实际证据见delivery。

任务3.1补充（当前实现）：覆盖决定保存并读回后进入workboard节点，领域核已确认覆盖与当前真实来源；本节点只能输出workboard／blockers／nextActions，不能重写映射或决定。完整工作板和可读报告保存、读回之后才进入`plan` interrupt。接受核当前来源、两个保存角色、wait和真实指令，冻结接受前的process Evidence；保存接受事实后停在`plan-accepted`有界终点，不报告整体交付或开放C2。

计划内调整仍记录到单份constraints，新增可选scope（mapping／plan，缺省mapping）。仅明确不改变语言、原意见理解或映射的工作板调整才记plan；覆盖快照投影排除这些约束，计划快照保留全部约束。workboard重新消费当前候选、实际原文和用户原答复，保留未受影响项；整个新计划候选重新保存并确认。scope或替换范围不清先clarify，plan动作不能替换mapping约束。语言变化退回语言确认，映射调整清工作板／阻塞并重新核映射及覆盖；旧决定留历史。当前factory/helper和受控consumer的局部验证不替代3.2／3.3或真实worker/FileEdit接线。

本方案仅覆盖 `add-review-response-planning`。原生对象、固定来源及2026-11-09作者直接授权见 [investigation](investigation.md) 和 [proposal](proposal.md)。L1 已关闭，按 [tasks](tasks.md) 分步实施；本轮仅补规划，以下源码均为后续写集，不表示功能已交付。

任务3.2：在测试专属registry／worker中运行同一factory。计划接受保存后进入deliver，重核当前来源、完整process／report、真实editId／关联及领域接受范围；可选任务通过原task-navigation核原TaskRef／workItem与当前入口CAS。创建未知查原operationId，更新未知经有界原文件历史核对 before Evidence、可信 run 和实际 FileEdit，两者皆消费 F 的 `resources.verifySave` 并按原版本读回。核清后才重核来源；来源变化停止后续队列。宿主仍标记科研充分性为notAssessed。

任务快照由真实材料读取，写入前同时核project／session／originInstructionId及entry.ref与TaskRef一致，禁止把任务入口作为过程或报告更新目标。任务导航失败后单独进入delivery等待，明确核查直接回deliver。C 的源码登记要求显式关联修复；当前 run 由控制端 `artifacts.reconcile` 补原关系后，图继续核查冻结候选。原关联回执丢失时保留实际修改依据，由只读证明确认当前关系。

## 变更总览

```mermaid
flowchart TD
  U[用户自然对话与已有稿件意见] --> E[既有 workflow 发现与交接]
  E --> H[harness 持久指令与受管 worker]
  H --> G[C1 原生 StateGraph]
  G --> N[输入分析与原子化语义节点]
  G --> W[覆盖与计划真实等待]
  W --> H
  G --> D[科研域结构与关系核查]
  G --> R[共同资源端口及保存回执]
  R --> S[review-plan.json 当前业务权威]
  S --> V[review-plan.md 派生可读报告]
  R --> P[项目文件身份与 CAS]
  G --> A[真实角色成果与交付检查]
  A --> T[可选任务 report 与 process 导航]
  F[F 协调 host worker 同源登记与共享保存] --> E
```

## 复用选择与 Module 设计

沿用共同 GraphFactory／AgentConsumer、ResourceEvidence／ResourceSaveResult、checkpoint、文件创建及修改历史、科研交付检查和任务导航。C1 只增加一个领域 Module：意见关系与计划核查；其 Interface 是声明式 schema、文档校验及确认范围核对，内部处理关系完整性、结构依据、覆盖诊断和候选失效。图编排不反复实现这些规则；模型节点不得决定结构校验是否生效。

领域 Module 可用固定输入和资源 Adapter 独立测试，不依赖模型、UI、Python、旧数据库或完整内核。实际 worker 图通过相同 Interface 调用；需要替换的 seam 已存在于 AgentConsumer 和资源端口，不新增通用工作流引擎、确认服务或仓储抽象。诊断复用结构化错误与持久材料，能够指出输入、来源、确认、保存或关联中的实际失败位置。

删除／不新增的重复量：不迁入五份 workspace_db、五套 gate/render、本地化 runtime、SQL 状态机、17 个派生视图及 loopback 服务。C1 不需要新的领域数据库或迁移，也不创建 revision-master 兼容 CLI。

## DTO、权威与材料布局

C1 schema 的语义所有者是 C，源码位置 `packages/research/src/review-response-contracts.ts`，仅由科研域及自己的图通过现有包出口消费。现有图描述的 configSchema／waitSchemas 已能承载声明；当前没有需要新增公共 DTO 的跨域操作，因此不修改 `packages/protocol` 或新增 RPC／公共包。类型由同一 schema 推导，图配置、等待回复、领域核查和测试共用，不再另手写一套 Zod 业务规则。源 schema 仅按来源工作表选取符合本项目权威的语义，不搬入旧存储模型。

| 对象 | 必需内容与唯一权威 |
| --- | --- |
| 输入 | 当前项目的稿件入口与明确关联文件、意见、可选编辑信／补充材料均使用 ResourceEvidence；原文件是正文权威，计划中的摘录是带版本的历史观察。C1 首片支持可实际读取的 UTF-8 MD/QMD/TEX/TXT；不承诺 DOCX 无损转换。 |
| `ReviewResponsePlan` | `schemaVersion:1`、工作目的、输入 Evidence、语言及确认依据、实际读取范围、稿件结构／主张／支撑／高风险区域、threads、atomics、relations、coverage、workboard、decisions、blockers、nextActions。唯一当前业务材料为 `review-plan.json`。 |
| `RawThread` | 工作包内稳定 threadId、reviewer/editor、原编号／顺序、原语言全文、primary 来源片段；线程层不语义合并。ID 在同一计划内稳定，纠错保留历史关系；不以数组下标重新认领。 |
| `AtomicComment`／关系 | 稳定 commentId、独立要求、所属 threadIds、原语言来源摘录与合并／拆分理由。每关系指向明确源 Evidence 及当次范围；线程和原子项双向非空、不能悬空。 |
| 覆盖 | 所有来源关系、未覆盖／排除部分及理由、语义检查结论、辅助字符诊断、待确认范围。源字符单位为 Unicode code point；与资源读取的 UTF-16 单位分开保存并显式换算，拒绝孤立代理项和不匹配的摘录／范围。 |
| 工作板 | 每 commentId 的状态、优先级理由、目标／待定位理由、主张或章节、已有证据、缺证、依赖、确认需要和下一步。依赖引用存在且无循环，不能为缺证写已完成。 |
| 历史决定 | 类型（语言、覆盖、计划）、原候选 Evidence／实际保存依据、冻结的适用字段快照、原来源 Evidence、宿主指令身份、用户原答复及接受／调整／拒绝／待澄清。冻结快照只证明历史，不是可独立编辑的第二份当前计划。 |
| 执行／任务 | checkpoint、wait、已消费指令、run 归 harness；科研调用只关联真实 run。任务入口可选，只链接结果／过程；不复制意见、计划正文或执行状态。 |

一个新的工作包保存到 Agent 根据当前项目组织的明确目录，首次文件分别使用 `graphArtifactOperation(originInstructionId,'process')` 和 `'report'` 等已有稳定派生约定。`review-plan.json` 对应角色 **process**，`review-plan.md` 对应角色 **report**，因此复用 `linkTaskResearchArtifacts`，不为新角色改公共导航。Markdown 只从计划生成，注明其依据；用户修改报告不能反向覆盖结构化权威，图不得静默覆盖该人工版本，应保留并重新选择目标。

JSON 采用格式化可读文本，人和 Agent 可经既有编辑器维护；普通用户在对话里审阅计划摘要和报告，不需要填写 JSON。整份材料必须满足共同文件读写上限（现有保存 content 最多262144字符），超过时停止、保留候选并缩小本次范围，不截断意见冒称完整。可分批的未来格式不在本片预设。

更新后重读实际内容与回执；人工改写 canonical JSON 须重新验证，确认不能因文件里写了 `accepted` 即生效。历史决定须能核对原可信指令与当时的真实保存事实；无证明的手工状态仅作待核候选。当前适用字段与冻结字段／来源 Evidence 不符，则该决定失效待核。覆盖字段不变的计划补充无需重新原子化；来源／映射变化需重核覆盖；只影响某一计划项则保留其他项与历史，更新完整计划候选再确认。

## 图结构与有界输入输出

候选图身份 `scholoom.review-response-planning@1`，`stateFormatVersion:1`，模型由共同配置提供，不固定供应商。开放配置只含 `goal`、语言候选、稿件／意见及可选材料 Evidence、reportTarget／processTarget，以及可选 prior 计划 Evidence；工作域和项目由宿主绑定。所有输入 Evidence 必须同时纳入宿主的 materials 授权检查，不能只藏在 config。目标用既有 create/update 形式，不能注入任意代码、角色或权限。用户对话由 Agent 组装配置。

流程为：准备与语言／入口核对 → 实际结构分析 → 原线程提取与语义原子化 → 确定性关系核查 → 保存候选并等待覆盖 → 处理用户决定 → 计划生成与核查 → 保存候选并等待计划接受 → 保存接受事实、刷新报告、核查交付。每个语义节点只取得其职责的规则及真实材料；不把完整五包再次交给通用 Agent 自由跑全流程。源未授予并行，本片顺序执行，不引入委派前置。

图只在 code 中执行结构合法性、原文切片匹配、映射引用完整性、依赖循环、字段状态和版本核对；独立要求、保守合并、证据充分性、优先级与语义覆盖由模型结合真实材料判断，并向用户暴露不确定项。不得机械分句替代原子化或凭关键词判实验完成。

图状态仅包含当前节点需要的值、待存候选、原保存操作及等待引用；跨会话业务理解从项目材料取得。沿既有 `content-ranges` 取材证据记录实际范围，稿件结构或完整原意见未覆盖不能进入覆盖确认。最终成果角色仍必须完整读回；片段读取支持不能放宽角色交付检查。

## 确认、失效、恢复

| 确认点 | 绑定内容 | 何时失效／结果 |
| --- | --- | --- |
| 语言及入口 | 工作语言、稿件语言、入口与实际输入 Evidence | 用户改变语言／入口或材料不可读；重新询问，不能以默认值冒充已确认。 |
| 覆盖 | 全部 threads／atomics／relations、排除理由、原意见及相关结构依据 | 任一相关内容变化，旧确认保持历史但不接受新候选；通过才可生成工作板。 |
| 计划／工作板 | 完整工作板、依赖、证据缺口、来源及已确认覆盖 | 实质计划调整／相关材料变化重新核查；接受只完成 C1，不启动 C2。 |
| 源外层 strategy Gate | 源 profile 的正式推进控制 | C1 产品不照搬一次额外的空白 gate 问答；同一计划接受经当前领域校验后满足 C1 终点。后续逐项策略确认由 C2 独立承担。此差异不得声称保真。 |

自然对话回复由 GraphFactory.resume 传入真实 message 的 text／instructionId／origin／附加 Evidence，**只接入输入，不直接判批准**。过滤宿主标记 `origin:'agent'` 的派生消息；图中的只读语义决策节点理解用户是否明确接受当前完整候选、要求修改或仍有歧义。无法确认指代当前候选时重新提问；不以等待超时、简单“继续”或模型自批通过。代码再核 waitId／原指令／候选依据，接受事实只在这之后保存。不存在依赖语义判断的裸正则批准路径。

用户要求调整的原答复、理由与新约束须进入后续对应语义节点。来源撤权、排除或范围缩小时，清除受影响的旧原文、派生理解与旧语义指令并重新核查候选；保留仍有效的新用户决定，以及用于 CAS／原操作核查的真实保存回执，不能为清上下文丢弃它们后重复创建或重放。

候选保存节点与 `interrupt()` 节点分开；resume 先核当前 ref/basis、原来源及授权。接受产生新的计划版本，历史决定保留确认前的候选依据与适用快照，不能把写入新版本的 basis 冒充用户看过的版本。重复消费相同指令只能查原决定／保存，不能新增第二次业务效果。

```mermaid
sequenceDiagram
  participant U as 用户普通消息
  participant H as harness
  participant G as C1图
  participant R as 共同资源
  G->>R: 原operationId创建候选或basis更新
  R-->>G: 实际保存及独立关联结果
  G->>R: 读回候选
  G->>H: 持久interrupt及候选引用
  U->>H: 当前候选的明确答复
  H->>G: 原wait绑定与真实指令
  G->>R: 重核来源和候选依据
  alt 依据变化或答复不明
    G->>H: 保留候选并再次等待
  else 答复明确且依据匹配
    G->>R: 保存决定及新版本
    alt 保存或关联未知
      G->>H: 保存诊断并等待核查
      U->>H: 明确要求核查
      H->>G: 原操作核查输入
      G->>R: 查原创建或修改历史及当前文件
    else 全部核查通过
      G->>H: 下一阶段或C1交付
    end
  end
```

保存统一消费 F 的实际 [saveGraphRole](/home/joshua/orca/workspaces/Scholoom/research-workflow-foundation/apps/kernel/src/research-graphs/role-save.ts)。创建未知时通过 `resources.verifySave` 以原 operationId 读已登记回执；已有文件保存未知沿原 edit 和当前文件核查。无法证明保留 unknown。任务链接失败与文件成功分别表达。取消需所属操作确认收尾，停止后查询不唤醒。

新会话以明确 prior 计划、当前原稿及意见重建语境，用户消息推进新调用；不复用旧 checkpoint。先处理未知效果，再核查来源变化与当前决定适用性；保留不受影响的既有工作。不兼容 checkpoint 只影响原尝试恢复，不损坏材料，不自动重放业务。

3.3 接线由 `prior-plan.ts` 读取受理材料及最新 FileEdit。内部 `resources.verifySave` 从修改来源取得原会话与原 run，核同源审稿图、已结束或已保存的普通确认等待，以及过程／报告的准确编辑和实际关联。查询只回证明。效果未知时保留等待并由原控制入口处理。先持久记录旧计划核查，再读当前材料；当前来源短暂不可读，修复后回到原节点或等待。接续用新建的过程和报告保护原计划。仍有可核对依据的结构及意见映射复用；过期的引用先从当前条目剔除，新增证据和变化只重核实际受影响条目及其依赖。旧决定作为历史保留，新会话重新确认语言、当前覆盖和计划。

4.1 由 `research-graphs/index.ts` 同源登记描述与 factory；共同注册器的 `validateInput` 与 worker 复用 `parseReviewSelection`，受理前即检查 prior 与当前材料、项目及目标。

## 源契约工作表与差异

| 源义务／依据 | 执行者与输入 | C1 实现及验证 |
| --- | --- | --- |
| intake 语言、入口及必需材料；`intake/SKILL.md:87` 起 | 准备节点与真实用户；项目 Evidence | 保留确认；实际文件读取；多入口和缺提供者夹具。MD/QMD 是生产扩展，源保真仍限其原输入。 |
| manuscript-analysis 的结构／主张／支撑 | 分析节点；实际稿件及已读范围 | 输出写入唯一计划；不清楚则等待；不以目录替代全文理解。 |
| atomization 原线程／保守拆并／primary 切片 | 语义节点及领域核查；原意见和结构 | 代码核双向关系，模型判拆并；多对多、Unicode 摘录及遗漏用例。 |
| 原30／50字符 gate；详见 investigation | 辅助统计；完整原文和当次区间 | 保真保留硬／软；生产只作同口径诊断，语义覆盖及真实确认才推进；边界和高比例漏要求分别验收。 |
| coverage、board 冻结候选及确认 | 真用户输入、领域核查、harness等待 | 保留完整绑定和修正路径；源 browser／SQLite 收据改为原生指令和真实文件保存依据。 |
| SQL truth 与派生视图 | 原生计划 Module、共同资源 | 一个 canonical JSON 和只读 Markdown 投影；不新增数据库或 SQL 事务承诺。 |
| workboard 独立结果、局部缺证 | 计划节点；已确认映射及当前证据 | 缺口／依赖／理由／下一步完整；计划不伪造实验、改稿或回复。 |
| round 与多轮 continuation | C2 消费 C1 真计划 | 本片不执行；策略、实际修订、response-only 最终决定及回复均保留后续边界。 |

源语言／工具清单、局部资源与原 graph 控制已在五包盘点和 profile 中核对。`skill-to-graph` 在本片用于源契约映射；C1 是有意的原生 TS 生产改编，完整保真 Python 应用不属本次 change 的必要产物。本轮不生成应用、不运行 copy 或 check_graph；若另行交付保真参照，须独立确定新目录、完整快照、依赖和 Python／CLI 加载与暂停证据，不能称本 TS 产品为保真转换。

## 文件级实施范围及所有者

| 文件 | 后续动作及验收 | 所有者 |
| --- | --- | --- |
| `packages/research/src/review-response-contracts.ts` | 本领域计划／关系／确认 schema，供自身图消费；不增加公共操作或protocol导出。 | C |
| `packages/research/src/review-response-planning.ts`、`node.ts` | 新建领域核查及最小导出，隐藏关系／覆盖规则。 | C |
| `apps/kernel/src/research-graphs/review-response/{index,config,graph,node-guidance}.ts` | 图描述／工厂、严格配置、StateGraph、节点局部指导与真实暂停。第2组只到覆盖接受后的待接续等待。 | C |
| `packages/research/src/content.ts`、`build-resources.mjs` | 已获本轮ask明确授权：复用固定资源读取并复制C1目录；不开放任意路径、不覆盖D的并行窄增量。 | C本树实现，dev接入者整合 |
| `packages/research/workflows/review-response/SOURCE.md` | 实施时记录固定提交、实际吸纳资产及子资源来源、作者直接授权、第三方原有说明和保留／改编区别；仅迁入 C1 节点所需素材，不全包复制旧运行时。 | C |
| `apps/kernel/src/research-graphs/index.ts` | 给 descriptions／factories 同源数组加入 C1；`execution-graphs.ts` 现有装配自动消费，原则上不改。 | F 协调，C 提供导出 |
| `tests/kernel/review-response-planning.spec.ts` | 新增领域关系与C1图整合的稳定行为，不复制通用机制测试。 | C |
| `tests/fixtures/review-response-planning/` | 自有合成稿件／意见／期待关系；受控模型只在外部边界，不从未知许可源复制夹具。 | C |
| `tests/ui/review-response-planning.spec.ts` | 在真实 Browser/Electron 对话入口核查交接、两次等待、成果打开与新会话；完整意见工作板UI属于C3。 | C，F提供已有双宿主设施 |
| `docs/development.md` 的科研Graph段 | 记录真实配置、角色、错误核查与定向测试；实施时由F协调共享文档。 | C提供内容，F接入 |

本轮不修改上述文件。没有正式 spec 改写、源文件删除、数据库迁移或依赖调整。既有 `docs/architecture.md` 仍有“业务 Graph 接线尚未实现”的旧现状描述，与当前三组生产图代码不一致；这是公共文档漂移，提交 F 核查更新，本树不抢写。C1 原生对话无需结构／控件变化；C3 才更新所属 UI 规范并实现工作板。

## 跨线接口请求与整合责任

| 提供者 | 具体请求 | 真实依赖及缺失影响 |
| --- | --- | --- |
| F | 协调 `researchGraphs/researchGraphFactories` 同源登记，保留旧三图；提供已定 `saveGraphRole`，C1不要求新增公共schema导出。 | 领域可独立测试，真实 host／worker 启动前必须登记；缺实现报 unavailable，不回退通用Agent。 |
| F／harness | 核对普通消息 resume 中原instructionId、origin、waitId与checkpoint消费语义；保持已有可信 user 消息及 Agent 派生标记。 | 现有源码已具备；要用C1实际夹具证明，不需新审批表。若实际适配丢失身份则阻塞确认。 |
| F／project 资源 | 消费已定的 saveGraphRole(context,intent)；现有资源端口及保存历史核查继续复用，C保留自身候选／队列／角色接纳。 | 不请求额外provider、通用确认接口、幂等更新或跨文件原子事务。未知更新不能转用创建回执证明。 |
| 项目领域（现有能力） | 可选 TaskRef 的 report/process 导航；source及任务正文仍归项目。 | 无任务也可独立C1；关联冲突不阻塞已保存文件使用，但整体交付缺项可诊断。 |
| B／D／E | 本片无硬前置。用户已有稿件可进入；D未来返回审阅意见，E未来提供证据时使用其真实接口。 | 未提供者不能伪造为空结果；不要求先完成其他科研业务线。 |

C 负责领域模块、C1 实际对话到保存及新会话路径、科研内容核查，以及后续 C2/C3 整合；F 负责公共接线协调和旧图／平台回归；dev 接入执行者另负责接入后的受影响测试。本树不修改其他工作树，也不替其他线签收；本次接续仅通过当前真实Task／Dispatch与协调者沟通。

## 稳定行为验收与执行前提

| 检查层 | 输入与预期 | 现有入口／新增缺口 |
| --- | --- | --- |
| 领域独立 | 两审稿人部分重叠、同线程两个要求、非ASCII字符／空白、合并理由、无悬空映射；一项缺证不污染其他项。 | 自有合成期待关系独立写定；新增C1代表性表格用例。 |
| 阈值差异 | 零分母、四舍五入后30／50边界、重叠区间、duplicate_filtered；高比例有漏项、低比例合理非意见内容。 | 统计规则可测；语义覆盖由预置真要求及内容审阅判断，不测试关键词。 |
| 确认与并发 | 未回复、含糊、Agent派生、自述accepted、旧candidate、重复指令、人工改计划、来源换basis。 | 实际持久wait及CAS；只符合范围的真实确认推进，无正文写入。 |
| 保存恢复 | 首次创建回执丢失、更新已写但历史未知、关联失败、等待时重启／取消／撤权。 | 复用 `resource-creation`、`registered-graph`、`research-graphs` 模式；C1只补穿过本图的组合。 |
| 真实业务串接 | 自然对话发现C1→真实worker→读取稿件／意见→覆盖确认→完整计划→计划接受→成果读回。 | 新C1 kernel用例；内部真实，外部模型HTTP替身。 |
| 新会话／双宿主 | 关闭原会话，从项目文件与可选任务导航找到旧计划，增补证据后保留原关系与未完成项。 | 复用 `task-graph-continuation`、现有Browser/Electron路径，新增C1产品用例。 |
| 科研质量 | 独立对照原稿、原意见、拆并、缺证与计划，检查没有错误合并、遗漏或虚假实验。 | C负责；真实模型需另获明确授权。受控模型通过不等于该项通过。 |

将来实施的最小命令入口：`pnpm test:kernel tests/kernel/review-response-planning.spec.ts`；共享接线后运行受影响的 `graph-registration.spec.ts`／`registered-graph.spec.ts`／`research-graphs.spec.ts`，以及 `pnpm check:architecture`、相应类型检查。依赖已由协调者沿锁安装，本次未重复安装，也不运行业务测试或开发服务器。双宿主后续用已有 UI 配置；先核安装状态，`test:ui` 自带 `setup:electron`，缺浏览器／Electron 时如实报告，不能自动扩为安装或服务器授权。不得借其他树 dist，未来命令不记为已通过。

## 实施前置、独立推进与首片写集

作者直接授权已经关闭 L1，没有剩余阻塞性产品选择。第一份实施分发应限定 tasks 第1组：来源清单、本领域 schema／核查及独立行为用例；写集仅 `packages/research/workflows/review-response/SOURCE.md`、`packages/research/src/review-response-{contracts,planning}.ts`、该包 `node.ts` 的最小命名导出及 `tests/kernel/review-response-planning.spec.ts`、自有夹具。若素材另需文件，限上述 workflows/review-response 目录并先登记实际来源。后续 Graph、注册与 UI 不混入首份分发。

第1组可独立验证，无 F 同步前置。第2／3组真实图保存依赖 F helper 经协调者同步到本树及其包依赖可构建；本树尚无该文件，不从 F 树导入或复制私有实现，也不以端口替身冒充真实 FileEdit。第4组依赖 F 顺序协调共享 index／文档和 host／worker 装配；C 提供自己的导出及接入证据。注册前可验收领域与局部图，不能称产品路径贯通。C2/C3 继续后置。

## 保存 Interface 的消费职责（2026-11-09 续核）

业务实施及作者来源使用授权沿 proposal 保留；本次派发仅补实施前规划。下列明确 C 的消费职责，不将来源授权视为实际接线完成。

F 实现是保存 Interface 的代码事实源；不在此维护第二份类型定义。C1只做以下映射：

| C1负责 | 向F接口交接／接收 | 保留责任 |
| --- | --- | --- |
| 冻结process或report候选 | create intent交content、原operationId、path；update intent交content及实际读取的before Evidence | 候选、目标、原身份和阶段在副作用task前持久化；角色不进入公共保存模块。 |
| 绑定真实资源端口 | context使用当前projectId、signal及可信factory绑定的read/save/create/creation | 不允许模型／config提供端口，不引入新的授权来源。 |
| 接收保存结果 | outcome中的result／error及可选creation原样保留 | previousResult仅取真实已确认的role/task回执；不能从模型或计划JSON自报。result仍须核完整读回、关联及角色要求。 |
| 保存失败／未知 | 创建查原operationId，更新查原历史／回执；未知保持等待 | 不在F函数外再加自动重试、重生成或跨文件回滚；中断恢复不能重复副作用。 |
| 后续登记 | C提供自己的description／factory导出，F协调共享index | 不改已有三图版本、task名、checkpoint和注册；任务导航继续复用现有函数。 |

本次已读取 F 实际 role-save.ts：create 先查 creation，仅 notFound 才 create，完成后按实际 Evidence 读回核内容；update 用原 before.basis，contentChanged 转 outcomeUnknown，previousResult 只可取真实回执。函数不负责角色、队列、持久等待、关联补写或 update 历史核查。F树实现存在不等于已同步到本树或通过 C1 整合；本树依赖目录已存在、锁无差异。

剩余的是实施及验收前置：F helper 同步、共享登记、真实保存／关联与持久等待组合，以及有权限环境下的新会话／双宿主验证。它们都有 tasks 和所有者，不是新的授权问询，也不需要新确认平台、数据库或公共 schema。

自制输入与验收设计保存在本change的 [fixtures/acceptance.md](fixtures/acceptance.md)。它们是后续测试材料，不是Graph输出、修改完成证明或源保真oracle；不得将其中的人类期望直接塞给模型后再声称独立科研验收。

本轮只用已有 OpenSpec CLI 及不安装的静态检查；全部实施任务未勾选，不创建 delivery。
