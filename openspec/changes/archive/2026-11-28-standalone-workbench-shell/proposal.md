# 可独立安装的工作台外壳

## Why

Agent 面板已能放进自有页面。反过来，一个只需要写作界面的产品仍要从 Scholoom 桌面代码中取出标签组、侧栏和状态栏，连同项目导航与会话状态一起拆解。把这部分交互交付为可安装的外壳，消费方就能用自己的窗口、文档和预览组成工作台，Scholoom 也能沿同一入口装配现有产品。

## What Changes

- 提供 React 包 `@scholoom/workbench-shell`，承载双标签组、侧栏折叠与尺寸、可选停靠区、焦点与键盘操作、实例级状态栏。窗口、导航内容、资源身份、打开和保存由消费方提供。
- 将 Scholoom 的三区工作台接到包的公开入口。项目切换、共同文献、编辑草稿、Agent dock／overlay 和通知继续由原业务方提供内容及行为。
- 仓外消费使用本地打包候选。用一份文稿的编辑和预览视图验证布局，完整跨仓编辑器另按写作产品决议交付。

## 完成判据

1. 在工作区外从空前端安装候选，编译并在浏览器及真实 Electron 中打开宿主文稿，修改草稿，拆分、预览、合并后保存并重开核对。安装树允许省去 Agent 面板、harness、文献库、编辑器工具链和 Scholoom 产品。应用入口和文档读写均由宿主提供。
2. Scholoom 的两种宿主使用同一外壳，能切换项目恢复标签、编辑真实文件、从 Agent 结果打开资源，并继续使用状态栏和原会话草稿。沿既有产品用例核对旧布局、焦点和回执归属。

## Capabilities

### Modified Capabilities

- `ui-workbench-shell` 增加外部宿主的装配、标签操作、可选区域与实例隔离契约。

## 决策与授权依据

外壳与产品的分工来自[外壳决议](../../../.scratch/reusable-workbench/issues/04-ui.md#answer)。先交付外壳是本次阶段划分，完整编辑器仍覆盖写作、实时预览、排版导出和交互报告。[独立编辑器决议](../../../.scratch/reusable-workbench/issues/05-domains.md#answer)

用户本轮要求起草下一阶段 change。候选验证沿[面板实际交付](../archive/2026-11-27-embeddable-agent-panel/delivery.md)的仓外方法；既有 npm 发布授权适用于[首批四个文献包](../../../.scratch/reusable-workbench/issues/06-delivery.md#answer)。
