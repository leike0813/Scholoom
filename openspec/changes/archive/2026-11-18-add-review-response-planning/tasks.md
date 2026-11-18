# 执行任务

第1／2／3组及4.1已完成，当前10/13。证据见[delivery](delivery.md)；dev接入者另核接入回归。

```mermaid
flowchart TD
  A[1.1至1.3 领域独立成果] --> B[2.1至2.3 输入与覆盖等待]
  F[F 真实role-save同步到本树] --> B
  B --> C[3.1至3.3 计划接受与恢复]
  C --> D[4.1 F协调同源登记]
  D --> E[4.2至4.3 C真实路径及独立审查]
  E --> G[4.4 实际交付记录]
```

## 1. 首份分发：来源清单与领域独立成果

写集仅 `packages/research/workflows/review-response/` 中 SOURCE 及实际需要的局部素材、`packages/research/src/review-response-{contracts,planning}.ts`、`node.ts` 最小导出、`tests/kernel/review-response-planning.spec.ts` 和自有 `tests/fixtures/review-response-planning/`。C 独占；不改公共 protocol、Graph registry、UI 或其他工作树。无 F 同步前置。

- [x] 1.1 按 investigation 固定提交为实际选取素材建立 `SOURCE.md`，分别记录 ResearchSpec Procedure、提取索引／vendor 子来源、直接资源与 profile；保留作者2026-11-09复制／改编／分发授权及第三方原有说明，明确 TS 生产差异。只吸纳 C1 所需节点规则，不迁入数据库、loopback、整套模板或 round 运行时；逐项对照源契约工作表和原始路径签收，不伪造 MIT 或 Python 保真交付。
- [x] 1.2 实现同源计划／关系／决定 schema 及领域核查 Interface，图和测试使用同一规则与推导类型，最小 node 出口。原始输入 Evidence、原语言线程／摘录、原子关系、覆盖、工作板和历史决定归单份计划；历史快照及 Markdown 均非第二权威。代码核引用、真实切片、依赖、版本和范围；模型负责语义拆并／覆盖。以自有输入核无悬空关系、无虚假实验、局部缺证和无提供者诊断。
- [x] 1.3 先核既有测试再补有价值的领域回归：拆分／保守合并及双向映射；重叠区间并集、含空白分母、duplicate_filtered、零分母、两位小数后30／50分段；Unicode code point／UTF-16位置、孤立代理项及旧basis拒绝。断言稳定结构和来源，不锁定模型措辞或预设机械分句数量。运行本树定向kernel用例和相关类型／架构检查，记录实际结果；本组通过可独立交付，不声称Graph已运行。

## 2. 输入、语言与覆盖真实等待

第1组及F冻结helper已就绪；本轮获准精确同步 `apps/kernel/src/research-graphs/role-save.ts`，cmp一致。C实现自身图、最小领域约束及用例；固定资源读取／复制的两处共享文件增量已获本轮ask批准，沿原保存Interface消费。

- [x] 2.1 接入严格 config、description/factory 和有界节点，所有输入 Evidence 同时走宿主 materials 授权；实际读取稿件与原意见，先确认语言／入口再分析结构、主张、支撑和风险。缺提供者／不完整来源保持诊断，不能空结果代替；受控 consumer 实际收到所用原文，不能只收到模型自报摘录或路径。
- [x] 2.2 完成原线程提取、语义原子化和确定性核查，使用 F 真 helper 保存候选并读回后进入独立 interrupt 节点。GraphFactory.resume 只接收真实消息；核 wait、instructionId、origin、候选及来源 Evidence，拒绝 Agent 自批、歧义、旧候选和无证明的手工 accepted。当前用户修订理由继续传给后续节点，未确认覆盖不能生成工作板。
- [x] 2.3 在局部图穿过真实 factory／helper 验证语言等待、覆盖调整后重新确认、材料变更／撤权／排除和范围收缩：旧原文／派生分析／历史语义指令不回流，新有效用户决定与真实CAS回执仍保留。测试清楚标注资源端口和模型替身；候选超共同容量时保留诊断、不能截断或继续后续节点，不称真实FileEdit或产品路径通过。

## 3. 计划接受、保存未知与材料接续

依赖第2组。C 在同一领域模块、Graph及测试内实现，不另设审批库或执行状态权威。

- [x] 3.1 由已确认完整映射生成工作板，逐项保存状态／理由／目标／证据／缺口／依赖／下一步；局部缺证保留独立可推进项。保存完整候选后真实等待计划接受，调整使受影响候选待重新确认；计划接受不授权 C2、正文修改、实验或回复完成。验收两类真实等待与当前候选绑定，而非直接设置accepted。
- [x] 3.2 验证 process/report 原创建身份、更新原basis、完整读回、真实edit／association及可选任务导航；create未知查原operationId，update未知核原工具／历史，不能凭相同正文、换basis或重放认领。穿过本图验收人工并发、保存成功关联未知、重复指令、取消／重启及等待恢复；保留候选和诊断，只补缺失关系，必需角色未核清不能完整交付。
- [x] 3.3 接入 prior 计划的新调用，从当前计划、原材料和原操作事实核查，未知先核、失效决定保留历史，接续不依赖旧transcript／checkpoint，不整轮重建不受影响项。对照自制输入和独立预期验证无丢意见、无错误合并及虚假实验，复用既有恢复／保存测试覆盖，运行定向kernel和受影响类型／架构检查。

## 4. 同源接入、产品验证与实际交付

- [x] 4.1 C 提供本图导出，由 F 顺序协调共享 `apps/kernel/src/research-graphs/index.ts` 的description/factory登记与 `docs/development.md` 的真实入口／诊断说明，保留其他图版本和既有checkpoint。C 核同步到本树后的 host／worker 同源路径，运行受影响 graph-registration／registered-graph／research-graphs 回归；不把未登记的局部图测试称产品可用。
- [x] 4.2 C 负责隔离项目的真实kernel路径：自然对话发现→真实worker读取→语言／覆盖／计划普通消息决定→真实资源保存及角色读回→关闭原会话后新调用接续；核真实FileEdit与关联并区分未知。外部模型可受控，内部接线真实，不能用端口替身替代本项；按已有Browser/Electron设施核成果打开及新会话路径，不新增C3工作板。缺安装或服务器权限、宿主不可用或必要检查失败均保持本项未完成，说明具体边界，不以规划ready代替验收。
- [x] 4.3 对意见追溯、真实等待、并发／未知及接续安排独立审查，核规格、源码与实际日志，修复确证问题后只补必要回归；C核内容，F核公共接线，dev接入执行者复验接入影响。真实模型科研效果须另获授权，受控模型不能代签；当前有界模块成果和未验产品／平台边界分别记录。
- [x] 4.4 实际执行后获取 `openspec instructions delivery --change add-review-response-planning --json`，根据真实成果填写同一份 delivery.md；核任务完成依据、日志、替身边界、审查、未完项和下一步后再更新本项。中途交接也据实记录，未通过的必要验收保持未勾选，不以CLI all_done宣布整体交付。

## 交付入口

独立审查、dev 接入复验及实际验收范围见 [delivery.md](delivery.md)。真实模型科研效果待单独授权。
