# 变更提议

## Why

`scholoom.literature-analysis@1` 已交付并通过用户对当前 MiniMax 样本效果的验收，能保存 Digest、评分、参考文献、引文分析等开放产物，但成果仍是项目文件。共同文献库尚无独立的分析成果身份、按文献发现和读取入口；换项目或会话后不能直接复用库知识，也不能由库表达所用材料版本、上次成功成果与当前来源问题。仅将这些文件登记为附件或笔记会混淆权威和生命周期。本变更拟补齐用户手动分析后明确保存到库、发现、读取和重开的最小路径，继续复用已接受的源分析语义与共同执行机制。

## What Changes

- 为 library 拟定独立知识成果能力，承接 Digest、文献评价、参考文献提取及引文分析；匹配元数据和引文 Markdown 作为原分析的配套表达保留，不能遗漏或改写源公开产物。
- 保存需核对实际库／文献／材料身份与版本、原分析调用和实际产物依据；通用与面向问题的成果可并存，保留目的、方法、局限和原执行出处。题录 abstract 仍是元数据。
- 人和 Agent 使用同一 library 权威；成果可有界发现、直接读取并经共同资源入口重开，项目只保留采用指针与自身研究判断。科研调用、执行和 checkpoint 仍归 research／harness。
- 成果内容及其来源可用性分别表达；保存／关联部分失败保护已有成果，上次成功成果不被后续障碍覆盖。删除、版本变化、外链及授权异常沿既有材料引用矩阵，不自动换源或重跑。
- 主线已接入并验收库笔记，采用方案A，先补齐宿主在新执行受理时保存的原库身份，再实施独立库成果接纳与读取。具体模块取舍和依赖顺序见design，不为保存另跑模型。
- 自动维护、语义搜索／向量索引、RSS／全文获取、RIS writer、库笔记实施和源分析语义修订均不在本轮范围；不新建知识执行系统，不迁移源过程 SQLite 为库数据库。

## 完成判据

1. 新执行由宿主绑定核验时的原库身份，原指令／run／材料依据跨重启可查；旧执行缺证明不回填、不凭当前库或会话状态认领。
2. 用户手动发起分析并明确保存后，在另一会话／项目能从文献发现、读取和重开同一库成果；原项目文件移走不导致库正文丢失。来源、目的、方法、局限和原执行出处可核查；仅评分不伪装完整分析，通用／定向成果不因时间较新互相覆盖。
3. 稳定请求、版本与内容发布、撤权、回执未知和项目关联部分失败保护已有成果；回收删除、真实v7迁移和备份独立恢复有确定性验证，恢复副本不冒充原库或自动执行。
4. 真实内部接线及Linux双宿主从用户入口完成明确接纳、跨会话发现和读取；实际结果、独立审查和未验边界记录于实施后delivery。规划或单一模块通过不代表整个变更交付。

## Capabilities

以下是后续需要细化的行为范围，本轮不写 delta specs，也不声明 `skip_specs`。

### New Capabilities

- `library-analysis-results`：候选 capability，独立库分析成果的显式接纳、版本／来源核查、有界发现读取和生命周期；名称及与现有规格的拆分由主线确定。

### Modified Capabilities

- `literature-catalog`：分析状态从固定未生成扩展为真实成果及障碍的投影；库授权、回收及备份覆盖新增成果。
- `workbench-resources`：独立库成果的共同资源读取／重开，与普通只读附件和笔记区分。
- `research-capabilities`：交接原图真实角色成果与调用出处；独立表达项目分析交付和库保存结果，不改变既有 `@1` 调用的保存契约。

`literature-attachments` 的材料身份、版本和状态作为依赖复用；是否需要增补行为规格，待主线选择生命周期接缝后确定，不能先赋予附件知识成果语义。

## 决策与授权依据

- 已确认内容与归属：[分层知识 #33](../../../.scratch/scholoom-foundations/issues/33-layered-literature-knowledge.md#answer)、[分析维护 #34](../../../.scratch/scholoom-foundations/issues/34-analysis-synthesis-maintenance.md#answer)、[工作区承接 #35](../../../.scratch/scholoom-foundations/issues/35-research-workspace-context.md#answer)、[文献职责](../../../.scratch/domain-development/issues/02-literature-knowledge-scope.md#answer)、[项目资产及引用矩阵](../../../.scratch/domain-development/issues/03-project-research-assets-scope.md#材料引用行为矩阵)、[科研 Graph 职责](../../../.scratch/domain-development/issues/04-research-methods-scope.md#answer)。自动维护是后续已确认产品方向，本次手动持久化切片不承诺实现它。
- 复用及验收事实：[convert-literature-analysis-to-graph delivery](../archive/2026-11-04-convert-literature-analysis-to-graph/delivery.md)。用户已接受当前样本效果，保留源局限，不再次将语义质量当作本功能开工阻塞。
- 2026-11-04原调查工作包仅授权proposal／investigation，8e16cbc已经交付。2026-11-05用户要求“各工作树已完成工作，请检查并推进下一阶段”，主线完成笔记接入后收束方案A，并沿持续开发、并行、提交及同步授权推进本变更；当前首片为规划齐备后的原库身份依据，后续按实际接口逐片派发，不扩大依赖安装、系统部署或真实模型调用范围。
- 基线：dev `6749cb2`，本树合并提交 `eb084c1e84a622526411237a794e8e09ccdcc9e0`。本轮开始 Git 干净，`openspec list --json` 确认 root 为本工作树，`openspec list --specs --json` 已核对现有 capability。
- `literature-workbench` 独占活跃 `add-library-notes-workbench` 的 notes／schema／migrations；未提交设计只用来识别依赖。本轮不改该树、library schema／migrations、protocol 或其他生产代码，不安装依赖、运行服务／模型、push、同步／切分支、reset 或归档。
