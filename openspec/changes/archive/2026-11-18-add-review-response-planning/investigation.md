# C1 调查依据

## 2026-11-09 任务3.2实施发现：当前执行只读保存证明待F接入

真实保存、创建核查、并发／取消／重开及可选任务导航的独立部分已有本树KernelApplication／worker／SQLite／FileEdit证据，统一见delivery。源版本与作者授权不变，本片没有重新复制源字节或运行旧数据库。下面是技术前置，不能再解释为来源许可阻塞。

- 本树`packages/harness/src/file-change-tools.ts`已开放`get_file_changes`／`read_file_edit`。图可以按原before Evidence、原run／session读取真实更新历史和具体FileEdit；同文、无来源或其他run的编辑不证明本次写入。一次只核有界100项摘要，找不到或历史不足仍为未知，不能解释为未写或安全重试。
- `apps/kernel/src/application.ts`的`graphs.verifySave`已有宿主权威：分别查原FileEdit及`project.artifacts`，核afterEvidence、原执行归属和当前关联。当前worker的execution控制契约没有该只读入口。FileEdit.origin证明保存来源，不证明当前关联；C不能从计划、历史正文或测试外侧reconcile成功构造confirmed回执。
- 原控制端`artifacts.reconcile`可以沿原执行补关系，C真实样本已复用此路径；`resources.creation`沿原创建记录可重新取得其真实结果及关联。更新回执丢失后，图只有历史诊断而缺当前关联读回，必须保留save等待，不换basis／身份重放。

协调者在`msg_8de4a40e5882`／`msg_bc5d35e32791`确认唯一分工：**F**后续提供绑定可信当前context的内部只读保存核查，复用原FileEdit＋project.artifacts；不递归graphCalls，不补关系，不接受任意run/path。**C**只消费并验证更新／关联未知后的图等待恢复。原控制端继续承担补关系。公共protocol／harness／生产index本片不改，完整tasks 3.2保持未勾；后续3.3及产品登记另行推进。

以下保留规划阶段来源及检查；2026-11-09 第1组实际实施结果转见 [delivery](delivery.md)，当前进度仅由 [tasks](tasks.md) 维护。此前“未实施／不创建delivery”属于相应规划轮次的证据边界。

第2组接续已实跑独立factory、精确F helper及LangGraph等待，真实／替身证据统一见delivery。F保存实现已同步到本树；固定资源分发缺口经本轮Orca ask授权用ResearchContent和build-resources窄增量闭合。此前“本树尚无helper”等均是当时调查状态，不作为当前阻塞。新的F `GraphFactory.validateInput(selection)` 尚待稳定同步，当前保留私有factory内严格材料核查，4.1须将同一规则接到受理前钩子；本次不抢改harness或公共index。

调查始于2026-11-08，2026-11-09续核。当前结论：**作者直接授权已关闭 L1，C1 技术方案可进入实施任务准备；实际 ready 以文末本次 CLI 结果为准**。本文件保留此前授权等待与检查的历史事实，后续当前状态以本次续核节为准；未实施，不创建 delivery。

## 固定来源与证据等级

- Scholoom：`62adea2d10c6eba10ebb24123248ea35fde4a01f`；调查前仅本路线规划未跟踪，无既有业务改动。没有 `.codegraph/`，本树使用文件与符号检索。
- ResearchSpec：`62e442d07acb078c91fabe7e8f96da8e13033e8e`，`git status --short` 为空；根目录 `/home/joshua/Workspace/Code/JavaScript/ResearchSpec`，下文源路径相对此根。该仓库有 `.codegraph/`，先运行 `codegraph explore` 定位，再读精确文件。
- revision-master：`vendor/revision-master/SOURCE.json:1` 固定 `https://github.com/leike0813/agent-skills`、提交 `13e69610f216f816f106d1a2a1672eedfa01ac9a`、子目录 `skills/revision-master`，快照 `snapshot-13e69610`。不跟随上游 HEAD。
- zotero-agents 为允许只读的来源，本片没有需从中抽取的代码；不把另一仓库许可或既往成功结果移作本片依据。
- 下列源控制／语义为静态阅读；本轮实跑仅含五包 inspect、Git／CodeGraph 与 OpenSpec 结构检查。没有运行源业务脚本、源测试、转换图、产品业务图或真实科研模型。

## 五包与 profile 的契约盘点

以下相对路径均在 `skills/capabilities/` 下；源 `SKILL.md` 的 Tools／Knowledge 明确列出随包资源，Procedure 给出实际调用条件。本轮使用项目 `skill-to-graph` 的 inspect 盘点完整包，未裁剪或修改源。

| 包 | inspect 文件数 | 源约束与 C1 去向 |
| --- | ---: | --- |
| `design-review-response-intake` | 53 | `SKILL.md:87` 起：`.tex`／LaTeX 工程与 MD/TXT 意见；明确语言；多入口询问；数据库及源快照／工作稿初始化。C1 采用明确项目资源，语言确认保留；不先复制工作稿。 |
| `analysis-review-response-manuscript-analysis` | 46 | `SKILL.md:79` 起：先理解完整章节结构、主要主张及支撑、高风险区域；不能只列标题，不编辑正文。C1 保留。 |
| `transform-review-response-comment-atomization` | 52 | `SKILL.md:82–109`：先原线程，后独立可回答／操作／检查的原子意见，保守合并；双向映射与实际原文片段；覆盖确认前停止。C1 保留语义，存储改编。 |
| `design-review-response-workboard-planning` | 54 | `SKILL.md:82–105`：每项意见有状态、优先级、缺证、确认需要、下一步、目标位置与主张／证据分析，依赖明确；工作板确认与外层 graph Gate 分开。C1 保留计划及真实确认，见设计差异表。 |
| `generation-review-response-round` | 62 | `SKILL.md:98` 起：逐项策略确认后才写候选；最终修订只改 working_manuscript，真实修改日志、原线程回复与导出。仅作为 C1 输出消费方调查，实际执行属 C2。 |

共同外部运行依赖：Python 3、PyYAML、Jinja2；语义判断需要运行环境提供模型；workbench 使用浏览器／loopback 交接、SQL 回执及原始模板。完整保真转换还需要 Python LangGraph／LangChain、模型／工具适配和持久 checkpoint，不能将 inspect 成功当作这些能力存在。

`src/arsu-converter/workflow/graph-profiles/review-response.ts:5–178` 为 profile `review-response@0.1.0`：intake → manuscript-analysis → comment-atomization → comment-coverage-gate → workboard → strategy-gate → round；之后 evidence／response-coverage／final-assembly gates 汇入 outcome，选择 continue／complete。`parallel_groups` 与 `subgraphs` 为空；源没有授权把五节点随意并行。C1 截到工作板接受；后续逐项策略、轮次及 outcome 不迁入本片。

```mermaid
flowchart LR
  I[源 intake] --> A[源 manuscript-analysis]
  A --> T[源 comment-atomization]
  T --> C[源覆盖确认与 graph gate]
  C --> W[源 workboard 与用户确认]
  W --> G[源 strategy gate]
  G --> R[C2 才承接 round 与轮次核查]
  DB[revision-master.db] --> V[派生 Markdown 与 resume_packet]
  I --> DB
  T --> DB
  W --> DB
  H[源 loopback 接收结果] --> P[Agent 核对冻结候选并写回]
  P --> DB
```

箭头依据上述五包 Procedure 和 profile；图不表示已在 Scholoom 接线。源接收服务不直接写业务数据库，页面访问、提交结果、seen 标记均不等于确认。

## 来源许可：L1 的原始缺口与关闭依据

`LICENSE:1` 是 Mixed-License Notice：ResearchSpec 自有代码／测试／文档为 MIT，ARS 派生内容另列 CC BY-NC；完整 MIT 文本在 `LICENSES/MIT.txt`。五包元数据均写 `license: MIT`；profile 的 TS 文件不在该 notice 列出的 CC BY-NC 路径内，但发布投影 `skills/arsu/**` 的许可范围需分别核对，不能把 TS 与投影混用。

`vendor/revision-master/SOURCE.json:8` 同时声明：`root-license-absent;per-skill-no-license-statement;upstream-author-equals-researchspec-contributor`。这是维护者来源记录，**作者相同、包元数据 MIT 和根目录自有代码许可均不能单独证明上游固定字节已获再分发授权**。尤其全包快照含搬入脚本、模板及 runtime 素材；不能只许可外层新写的 SKILL 包装。

补查 `NOTICE:92–115`：维护者明确主张以同作者身份发布，并说授权文本位于 published Skill 的 `LICENSE`；`audits/revision-master/snapshot-13e69610/capability-audit.json:21–39` 仍记 `license_evidence: absent`、`status: implicit-only`，指出这是 ResearchSpec 的发布主张而非上游许可授予。已在当前源树排除 `.git`、node_modules、dist 后检索 LICENSE／NOTICE 文件名，没有找到 review-response／revision-master 对应文件；五包及 vendor 也未携带。该缺口及 NOTICE 与当前树的不一致须向来源维护者核实，不能凭缺文件断言对方没有任何权利，也不能凭主张替本项目签收固定字节。

首轮据此将源快照复制、保真 Python 转换和生产源字节吸纳标为 L1 阻塞，仅保存路径与事实调查。2026-11-09 当前派发已带来作者直接授权，原始缺口不再构成本项目吸纳的授权阻塞；具体范围见本文件末节及 proposal 的授权追加。源树缺许可文件的事实保留，不能倒写为发现上游 MIT。

首轮可独立推进的是项目既有机制、原生对象职责、行为 delta、验收样本及接口需求；没有通过改语言、换文件名或重述提示绕开许可，也没有放弃用户吸纳源项目的方向。当前沿同一原生改编方案补 tasks。

## 重复状态与复用判定

五包都声明 `scripts/workspace_db.py`、`gate_and_render_workspace.py`、`runtime_localization.py`、schema 与大量相同 Jinja 视图模板；入口包另有初始化／主稿检测，轮次包另有实际修订及导出。包声明的相同业务表、SQL recipes 与 `revision-master.db` 指向同一工作区语义，不是五个独立领域。

只读 scout 的跨五包比较确认：上述三脚本、24 个模板与 schema 逐字节相同；schema 亦与 vendor 对应文件相同。主 Agent 另抽核 intake／round 的 workspace_db、schema、raw-review-thread-list 模板，均相同，两个包各有24个模板且无 LICENSE／NOTICE。`workspace_db.py:35,103–108,387–389,2528–2579` 固定数据库及渲染路径；`init_artifact_workspace.py:118–119` 建立同一 DB。`gate_and_render_workspace.py:2790–2923,3083–3090` 即使发现问题仍可能生成视图并返回 issues_found，因此“有报告文件”不能作为 gate 通过证据。

源可区分三层：SQLite 为原线程／原子意见／计划等业务真源；Markdown 与 `instruction_payload.resume_packet` 为派生；ResearchSpec 外层 graph-run 掌握 gate／decision／轮次控制。另有 workbench 冻结候选及收据，用于输入核对，不能和当前业务事实互相冒充。

Scholoom 不迁入这些独立数据库、SQL 状态机、Jinja 运行时和 loopback 控制器。生产 C1 的唯一当前业务权威是一份项目计划材料，历史确认快照只证明当时决定；图 checkpoint／执行由 harness 掌握，科研表只关联调用与真实执行。不得在五包适配器中各存一份 workflow_state／resume_brief。

## 30%／50% 的准确含义与产品映射

源 `transform-review-response-comment-atomization/scripts/workspace_db.py:193–194,865–999`：

- 分母是各 `review_comment_source_documents.original_text` 的 Python `len()` 总和，**包括空白、抬头和非评审正文**；不是原线程数或原子要求数。
- 分子是各来源文档 source-span 区间并集的字符数；先限制在文档范围，再去区间重叠，不重复累计。正式 gate 使用包括 `duplicate_filtered` 的值，另报告排除重复标记的比例。
- Unicode 按 Python 字符计数；UTF-16 页面标注不是同一坐标系。总数为零时 `not_applicable`；非零比例先保留两位小数，再按 `<30` 为 `hard_fail`、`30≤x<50` 为 `soft_warn`、`≥50` 为 `pass`。
- `gate_and_render_workspace.py:1472–1495` 将 hard_fail 加入 dependency_errors；源 SKILL 要求展示硬／软阈值并等待覆盖确认。原文切片与 primary 来源关系另有结构检查；高比例不替代这些检查。

保真转换必须保留上述数值、比较符、字符单位、零分母、软硬行为及允许修正路径；没有执行保真转换，不声称通过。

生产 C1 选择：保留同口径字符比例及 30／50 的**诊断分段**，同时明确它不是语义覆盖判据；不把字符阈值设为原生全局硬门禁。原生推进条件为原线程完整、每线程及原子意见双向映射、来源片段真实、排除部分有说明、语义覆盖核查及用户明确确认。低比例必须解释遗漏或非意见区段，不能静默跳过；高比例也不能绕过未覆盖要求。确认不了则真实等待。这是有意的生产改编，不能标为源保真。

## Scholoom 现有能力与准确接缝

| 已核文件／符号 | 已有能力 | C1 如何使用 |
| --- | --- | --- |
| `packages/research/src/graphs.ts:16` `ResearchGraphs` | 精确图／版本、开放配置与有界发现 | 增加 C1 描述，不增第二目录。 |
| `packages/harness/src/graph-registry.ts:31–75` `GraphFactory` | 同源工厂、schema、AgentConsumer、resume | 业务路由由 C 图定义，模型只接本节点材料／工具。 |
| `packages/harness/src/runtime.ts:1560–1690` | 从所属持久 user 消息取原 instructionId／origin／正文，核持久 wait、interrupt 与恢复 schema | C 过滤 `origin:'agent'`，接收真实普通用户输入；不得从模型输出自造确认。 |
| `packages/protocol/src/graph-contracts.ts:49–94` | GraphWait、GraphResumeInput 关联 attempt、wait、checkpoint、消费指令 | 用现有承载，不新建公共审批数据库。 |
| `apps/kernel/src/research-graphs/project-literature-synthesis.ts:264,731,1248` | 保存与暂停分开、原创建核查、持久 interrupt、实际内容范围 | 借鉴已验证接口模式；不整份复制综合业务大图。 |
| `packages/protocol/src/resources.ts:29–47,178` | 受保护创建、按原 operationId 查询、basis 保存 | 计划文件首次创建／更新／未知核查。执行端保存结果沿 `ResourceSaveResult`，不混同普通描述接口返回。 |
| `packages/research/src/graph-runtime.ts`、`graph-delivery.ts` | 调用关联实际 run、角色保存及交付核查、只读历史查询 | 必需角色和保存关联分别核对，不新增任务字段／执行状态权威。 |
| `apps/kernel/src/research-graphs/task-navigation.ts:26` | 真实任务下 report／process 链接补全、CAS 与 unknown | C1 输出角色采用 report／process；任务关联可选，不自动建任务。 |
| `apps/kernel/src/research-graphs/index.ts` | 当前三组生产描述／工厂，同源进入 host 与 worker | F 协调登记；本轮只写接口要求，不写共享索引。 |

源读取、材料外发、文件写入仍经项目权限与资源端口。没有提供者必须报告 unavailable／具体诊断；不能返回空数组表示“没有意见”。普通支持证据不足与原引用被删／读不到分别处理。

## 源测试与真实运行证据

- 源测试定义：`tests/revision-master-workspace.test.ts:13–227` 覆盖多对多、精确确认、冻结源和恶意内容；`tests/revision-master-runtime.test.ts:265,296,351,388,468,595` 覆盖只读投影、依赖漂移、语义收据及中断核查；另有 `tests/revision-master-audit.test.ts`、`tests/review-response.test.ts`。这些是可借鉴的行为 oracle 候选，本轮未运行，不能写作实跑通过。
- 历史真实运行与目标成功分开：`.dogfood/campaigns/20260927T154400Z-a01722/assessments/codex--df-t2-two-capabilities--01/report.md:3,40–56` 明确给出 **invalid**，缺少入口必需的 LaTeX 主稿，改走另一 Markdown 整理路线，失败类型为 invalid_precondition／wrong_route。该会话实际发生并产出部分材料，但没有证明五包或 revision-master SQLite 路径跑通。主 Agent已抽核该完整评估；其他五个相关会话的 verdict 未逐一复核，不外推全部失败或成功。本轮没有新增科研运行证据。
- 现有产品测试定义：`tests/kernel/registered-graph.spec.ts`、`graph-registration.spec.ts`、`research-graphs.spec.ts`、`project-literature-synthesis.spec.ts`、`resource-creation.spec.ts`、`task-graph-continuation.spec.ts`；可复用等待、撤权、未知效果、角色保存、历史查询和新会话材料承接模式。只为意见语义关系及 C1 实际串接补稳定行为测试，不复制已有机制测试。

## 首轮确定性检查（历史）

只读 inspect 命令模板：

```sh
uv run --project /home/joshua/.ar --locked -- python .agents/skills/skill-to-graph/scripts/skill_package.py inspect /home/joshua/Workspace/Code/JavaScript/ResearchSpec/skills/capabilities/<包名>
```

五包均退出 0、`ok:true`、`issues:[]`，文件数见盘点表。到此停止包结构实验：已足以形成映射，不运行会初始化数据库或写视图的源脚本。没有生成图，`check_graph.py` 不适用；没有以检查源包替代图加载、暂停恢复或科研内容验收。

本树没有 `node_modules`；本轮既无代码也未获安装授权，未运行 pnpm 构建、kernel/UI 测试。

规划校验已实跑：

| 命令 | 实际结果与范围 |
| --- | --- |
| `openspec validate add-review-response-planning --strict --json --no-interactive` | valid:true，1 passed，0 failed，issues为空；只证明变更／delta结构。 |
| `openspec schema validate scholoom-dev` | schema valid；不证明图示渲染或业务行为。 |
| `openspec instructions apply --change add-review-response-planning --json` | state:blocked，missingArtifacts／missingPrerequisites 为 tasks；不是 all_done。 |
| `openspec status --change add-review-response-planning --json` | proposal／investigation／specs／design 文件存在；tasks ready但未创建，delivery blocked且未创建。CLI将调查显示done只表示文件存在，L1仍在。 |
| 共享 uv 解释器执行只读 Markdown 链接及范围检查 | 本路线及change共5份Markdown，本地链接缺失0；tasks／delivery均不存在，实施完成勾选0。`git status --short --untracked-files=all` 仅列本路线和本change文件；`git diff --check` 无输出（这些文件未跟踪，不能据该命令声称已校验其全部文本）。 |

Mermaid 已按节点、连线与文字逐图自查，未运行渲染器。未生成 Python 图，未获得 Python／CLI 图加载或真实模型结果，均不能计通过。

## 首轮结论与承接（历史）

L1 仍阻塞来源吸纳与实施任务定案。`specs`／`design` 是可独立审阅的原生契约和方案草案；本轮**保留 tasks.md 未创建**，使 CLI 的 apply.requires 也反映缺项，不把文件齐全当成已解决许可。许可依据或独立实现范围确定后，重取 tasks instructions 才能形成实施任务。

首轮向 F 提出注册、类型出口和普通消息接续核对；后续已收窄为复用既有承载与真实保存 helper，无新增公共 schema 请求。具体需求和所有者以当前 design 为准，C2/C3 不成为前置。

## 2026-11-09 上轮派发：原生边界与来源依赖复核（历史）

本次授权来自proposal追加记录的真实Task／Dispatch。协调者已询问用户固定来源授权，当前没有许可答复；不以实施授权覆盖L1，也不将源流程翻译／重述后称自研。以下区分**既有平台合同**、**C1候选设计**和**尚不能吸纳的源材料**。

| 类别 | 已核本项目依据或源依赖 | 本次结论 |
| --- | --- | --- |
| 稳定文件引用与当前授权 | `packages/protocol/src/resource-contracts.ts` 的ResourceEvidence；正式 `research-capabilities`“科研图的材料与业务交付核查” | 可原样复用项目既有接口，不需要源schema／数据库；实际fileId和basis由隔离项目建立，不用样本伪造。 |
| 指令、持久等待与原调用核查 | 正式 `research-capabilities`“科研图调用关联实际执行事实”“科研图等待与取消后的业务记录保持”；GraphFactory及harness现有实现 | 可沿原生入口设计确认承载和恢复测试；不需要源graph-run或SQLite控制状态。C1具体覆盖／计划确认语义仍是本change候选，不称平台已实现。 |
| 角色保存与独立结果 | 正式 `workbench-resources`“项目资源保存与修改历史关联分别可核查”；本项目原综合保存task | 可消费F确定Interface，保留真实FileEdit／association／导航差异；没有源runtime依赖。 |
| 当前计划权威布局 | 正式项目文件／任务权威约束与本change设计 | 单份JSON及派生报告是C1候选选择，平台并没有既成ReviewResponsePlan类型；不把自己草拟的DTO反称已确认公共契约。 |
| 结构分析、独立要求拆并、覆盖与工作板流程 | 首轮五包及profile的源契约映射 | 是用户拟吸纳业务方向；节点指导、源schema、SQL recipes、模板及其改编继续受L1约束。本次不编码或改写这些内容来绕开授权。 |
| 字符覆盖诊断及30／50映射 | 首轮已定位workspace_db及gate实现 | 源统计实现、边界对照及生产改编保留待授权范围；不单独抄出一段算法或翻成TS先实现。已有调查不是生产源字节授权。 |
| 完整保真参照与源测试 | 五包完整快照、原脚本／资源、测试定义 | 不复制、不运行保真图；源成功证据仍未取得。自制样本不能替代源oracle或将L1移除。 |

本项目正式合同足以确定资源、保存、等待及权威边界；它不意味着C1细节已经是现有功能。可独立实施的原生部分是已有端口的使用、候选保存保护和实际角色核验；本次派发限定在准备材料，许可一到再补tasks和业务实现，不为这些已存在的能力新造一个测试用业务框架。

### F保存合同与共享请求的收窄

只读核对F的 [design](/home/joshua/orca/workspaces/Scholoom/research-workflow-foundation/openspec/changes/extend-research-workflow-runtime-ports/design.md)及tasks：确定内部函数为 `saveGraphRole(context,intent)`，资源port只有read/save/create/creation；输入携带冻结content及原create操作或update依据，输出是原result或ErrorInfo和可选creation。角色、队列、checkpoint、恢复选择、关联核查均留调用图。C1与B／原综合都是该Interface消费者，不要求复制其中实现。

本次读取时F `apps/kernel/src/research-graphs/role-save.ts`尚不存在；F规划合同不等于实际交付，不从其他树运行产物取证。C1中schema仅供自身图消费，generic configSchema／waitSchemas已经满足承载，因此撤去首轮对新增protocol schema／导出的泛化请求。当前跨线增量仅为F共同保存真实交付，以及后续C提供description／factory、F顺序协调公共index登记；既有resume／资源身份不提新接口。

### 最小待决项及当前可交结果

L1仍是唯一改变吸纳范围的待决项：等待用户对固定来源、拟用资源和改编的授权答复。F实现完成与本树依赖准备分别是未来真实接入、测试条件，不合并成新的产品决定，也不要求重复询问已经明确的实施授权。

本次新增完全自制的 [manuscript.md](fixtures/manuscript.md)、[review-comments.md](fixtures/review-comments.md) 与 [acceptance.md](fixtures/acceptance.md)。前两者是标注为虚构的科研输入；后者将已有正式合同的保存／等待／未知效果验收和待授权C1语义场景分开，不指定尚未定案的源字段或假模型输出。它们没有执行结果，也不能据此勾选任何业务任务。

### 本次检查与交接

- `openspec validate add-review-response-planning --strict --json --no-interactive`：通过，1项有效、issues为空。
- `openspec schema validate scholoom-dev`：通过，仅schema结构。
- 共享uv `--locked --no-sync`执行只读UTF-8／本地链接检查：8份Markdown可读，缺失本地文件链接0；tasks／delivery不存在、实施勾选0；本树node_modules仍不存在。未检验链接的锚点渲染。
- `openspec instructions apply --change add-review-response-planning --json`：仍为blocked，缺tasks；没有用本次样本准备伪造apply-ready。
- 已查收并ack协调者关于pnpm包装层自动安装的提醒；本次未运行pnpm、未安装依赖、未借其他树dist、未运行源或产品业务图及真实模型。源仓库和F工作树只读，当前修改仅路线、同一change文档和自制样本。

本次有界准备可交回协调者；不是C1业务交付。下一步由协调者转交已有L1问询的真实答复，再沿同一change补tasks／实施；F实际保存模块交付及本树依赖准备另按证据核查，不能据其接口设计当作已经通过整合。当前未开始业务实施，不创建delivery。

## 2026-11-09 当前派发：作者授权关闭与实施前置

当前 Task `task_7fa628742bfe`／Dispatch `ctx_d3d254fb6eda` 已转达作者对复制／改编／分发的直接答复：“这两个技能都是我写的，当然可以”。完整范围及安装授权见 [proposal](proposal.md#2026-11-09-作者直接授权及实施前工件补齐)。L1 据此关闭，不再等待另附许可文件，不擅自改走放弃来源的路线；这是本项目使用授权，不是新公开许可证或上游 MIT 证明。固定 ResearchSpec `62e442d07acb078c91fabe7e8f96da8e13033e8e` 和 revision-master 上游 `13e69610f216f816f106d1a2a1672eedfa01ac9a` 不变。

### 实际子资源来源

本次只读复核 `src/arsu-converter/authoring/revision-master-sources.ts` 与 `authoring/revision-master/extraction-index.json`，不将发布包全部误记为原上游单一文件：

| 资源类别 | 固定 ResearchSpec 中的来源链 | C1 拟议使用 |
| --- | --- | --- |
| 五包 Procedure／元数据 | `src/arsu-converter/authoring/procedures/review-response/{intake,manuscript-analysis,comment-atomization,workboard-planning,round}.md` 及 authoring 配置 → 五包 SKILL；提取索引 RM-CAP-01…04 对应 `authoring/revision-master/capabilities/stage-{1-entry-and-bootstrap,2-manuscript-analysis,3-comment-atomization,4-workboard-planning}.md`，各记录 vendor 对应 references 全文来源 | 前四阶段按职责改编为 TS 局部节点指导；round 仅作 C2 消费约束参照。 |
| 术语及知识 | RM-KP 提取索引与 `authoring/revision-master/knowledge/`；例如 RM-KP-03 → vendor `references/workflow-glossary.md` | 仅选节点所需语义，实际迁入文件逐项在未来 SOURCE 登记，不能以翻译宣称脱离来源。 |
| 脚本／schema／模板 | RM-SCRIPT-04 → `authoring/revision-master/scripts/workspace_db.py` → vendor 同名脚本；RM-ASSET-01 → schema；RM-ASSET-04…27 → 模板，例如 RM-ASSET-13 raw-review-thread-list | 作为统计口径及业务字段对照；不携带 SQLite／Jinja 运行时或整套模板。提取索引的 verification 是源记录，不是本轮实跑。 |
| 本地化消息 | authoring 配置直接取 `vendor/revision-master/upstream/skills/revision-master/assets/localization/messages/{en,zh-CN}.json` | 不为 C1 引入该本地化运行时；如后续实际选择字节，保留此路径链。 |
| 新编工作台及恢复资源 | `authoring/revision-master/workbench/{review_workbench.py,receipts.sql,README.md}`、`review-workspace/{revision-master,index,v1}.html`，其中后两者标 recovery_only | 不迁入 loopback、页面及收据库；不能误归为 vendor 原脚本。 |
| 外层 profile | `src/arsu-converter/workflow/graph-profiles/review-response.ts`，`review-response@0.1.0` | 顺序及 gate 对照；运行身份和状态按 Scholoom harness 改编。 |

作者授权覆盖所述作者资源；源中已有独立第三方来源和权利说明必须随具体资源保留，不能改贴 MIT 或以本授权覆盖第三方权利。本轮未复制任何源运行代码或模板。未来 SOURCE 记录实际资产，不把上述候选参照清单说成全部已迁入。

### F 实际实现与本树前置

已只读核对 F 的 [role-save.ts](/home/joshua/orca/workspaces/Scholoom/research-workflow-foundation/apps/kernel/src/research-graphs/role-save.ts)：`GraphRoleSaveIntent` 用原 create operationId/path 或 update before Evidence，content 与可选 previousResult；context 绑定 projectId/signal/read/save/create/creation。返回实际 result 或 ErrorInfo 及可选 creation。create 仅在查询 notFound 后调用 create，complete 后完整读回；update 保留 before.basis，contentChanged 进入 outcomeUnknown，不能换新 basis 重试。previousResult 仅能由图的真实保存回执提供。

该实现不负责角色、队列、checkpoint、确认、修改历史查询及关联补写，C 仍需履行这些职责。F 文件存在不等于本树已接入：本次 `test -f apps/kernel/src/research-graphs/role-save.ts` 未发现本地文件，后续第2组保存实施以前由协调者同步 F 真实模块；不从 F 工作树跨树 import 或借其 dist 验证。第1组领域成果无此前置。共享 index／文档写入由 F 顺序协调，C 交付自己的 description/factory。无需新增公共协议或确认服务。

协调者报告锁文件安装成功；本次独立确认本树 node_modules 存在、`git diff -- pnpm-lock.yaml` 无输出。这只证明目录及锁差异状态，不等于构建或测试已通过；本次未安装、升级或运行业务验证。

### 当前结论与规划检查

无剩余会改变 C1 目标、权威或模块选择的阻塞性事实；原生方案、唯一写集和首份实施分发范围见 [design](design.md)，全部执行及验证前置见 [tasks](tasks.md)。保留语言、覆盖及计划三类真实决定；用户修订理由须继续传递，失效来源语境清理不能丢新决定或真实保存依据。来源授权关闭不等于这些行为已经实现。

本次只补规划，不新增源转换／模型结果，不创建 delivery。实际检查如下，均在本树执行，未安装依赖：

| 命令／检查 | 实际结果及边界 |
| --- | --- |
| `openspec validate add-review-response-planning --strict --json --no-interactive` | valid:true；1 passed、0 failed，issues为空，只证明结构。 |
| `openspec schema validate scholoom-dev` | scholoom-dev valid，只证明schema／模板。 |
| `openspec status --change add-review-response-planning --json` | apply.requires 的 proposal／investigation／specs／design／tasks 全部 done，其 requires 传递闭包无缺项；delivery 显示ready但未创建，isPlanningComplete:false符合本schema规划阶段。 |
| `openspec instructions apply --change add-review-response-planning --json` | **state:ready**，13项任务、complete:0、remaining:13；无缺失工件／前置。仅为实施准备就绪，不是业务交付。 |
| `openspec instructions delivery --change add-review-response-planning --json` | 指引仅在实际执行后创建，本轮遵守，文件不存在。 |
| Node标准库只读UTF-8／本地链接／任务检查 | 9份Markdown，37条本地文件链接全部存在；13项未勾选、已完成0、delivery不存在。未验证锚点或Mermaid渲染。 |

本次写集仅路线、proposal、investigation、design、fixtures/acceptance及新增tasks；既有合成稿件／意见、delta spec和元数据保持。下一步由协调者分发 tasks 第1组；F真实helper同步后再分发Graph保存接入，公共登记由F协调。没有剩余来源授权问询；真实保存、持久等待、新会话／双宿主和科研效果仍须按各任务取得独立证据。
