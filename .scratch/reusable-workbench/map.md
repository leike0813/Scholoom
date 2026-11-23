# 跨产品复用 Agent 工作台的包边界

Labels: wayfinder:map

## Destination

确定自有产品从不同仓库按需安装并组合 Agent harness、Agent UI、工作台外壳、编辑器、文献库和科研工作流的方式。完成时能说明 Scholoom 如何通过这些公开入口装配，以及其他产品只取其中一部分时需要提供什么，并据此起草实施规格。

## Notes

- 用户确认 Agent 面板优先支持单独嵌入，同时保留复用完整工作台外壳的路径。消费方可以位于不同仓库。
- 用户确认文献库和编辑器均提供可独立消费的服务以及可选的现成界面。以无界面的调用方和嵌入现成视图的调用方分别检验接口。
- 以用户给出的[代表性消费场景](issues/01-consumer.md#代表性消费场景)检验包边界。每个包须在自身声明的最小依赖下可用；仿真是未来产品的一个例子。
- 用户选定 Pi Agent 作为总体架构的参考。Pi 的执行核心依赖模型层，终端 UI 可单独使用，编码产品装配执行核心与 TUI 并提供文件工具。讨论接口时按各包实际职责对照已确认的消费场景。[Pi 包清单](https://github.com/earendil-works/pi/tree/69a6993486acee850d14a4a1547daa4a167228ad/packages) · [Pi SDK 工具选择示例](https://github.com/earendil-works/pi/blob/69a6993486acee850d14a4a1547daa4a167228ad/packages/coding-agent/examples/sdk/05-tools.ts)
- 沿用[模块依赖方向、装配职责与数据权威](../runtime-architecture/issues/01-module-dependencies-and-authority.md#answer)。每个领域负责自身记录与授权，宿主组装模块。跨模块动作经过 broker；UI 和 Agent 访问相同的领域能力，人工操作可脱离 harness。新目标要求从消费方检查安装和运行时依赖。
- 现有例子包括[宿主注册科研 Graph](../../apps/kernel/src/execution-graphs.ts)、[harness 内的科研任务工具](../../packages/harness/src/task-tools.ts)、[操作契约汇总](../../packages/protocol/src/operations.ts)和[工作台装配](../../apps/desktop/src/renderer/src/workbench/Workbench.tsx)。结合[架构策略](../../architecture.json)区分声明依赖和产品语义。
- 按[本地 Markdown tracker](../../.agents/skills/setup-matt-pocock-skills/issue-tracker-local.md)领取开放、未阻塞的票。讨论使用 grilling、domain-modeling 和 codebase-design；具体决定记入对应票。

## Decisions so far

- [确定独立消费者按需安装的最小组合](issues/01-consumer.md#answer)确定了四种消费组合的入口归属、必装依赖边界与验收动作。
- [确定跨产品契约、broker 与宿主的装配边界](issues/02-contracts.md#answer)明确由领域维护契约，宿主按能力组合装配，并单独选择向 Agent 开放的工具。
- [确定通用 harness 的执行接口与业务工具归属](issues/03-harness.md#answer)明确了普通会话与业务图的分工，以及目录工具、宿主领域工具和模型适配的接入方式。
- [确定可嵌入的 Agent 面板与可选工作台外壳](issues/04-ui.md#answer)确定首批 React 面板一次接入一个会话，宿主负责资源打开，外壳按需提供标签页与停靠等交互。
- [确定文献库与编辑器各自可独立消费的能力](issues/05-domains.md#answer)确立完整写作产品、可独立管理题录与附件的文献库，以及可选的引用联动。
- [确定跨仓库分发、迁移顺序与验收依据](issues/06-delivery.md#answer)确定源码同仓，首批以统一版本公开发布到 npm，先用独立文献库验证实际安装与升级。

## Not yet specified

规划已收束。宿主环境、数据目录和原生资源的实际要求随各消费路径在实施中核实。

## Out of scope

- 产品代码迁移、发布实际包和开发一套完整的仿真产品留给后续实施。本轮面向自有产品，公开 SDK 的维护承诺另议。
