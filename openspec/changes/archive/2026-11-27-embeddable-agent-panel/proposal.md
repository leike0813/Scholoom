# 独立嵌入 React Agent 面板

## Why

仓外 Node 宿主已经可以用同一套 harness 运行会话。另一个产品若想把这个会话放进现有页面，今天仍要从 Scholoom 工作台拆出消息流、输入器和科研卡片，还要处理全局样式与键盘焦点。让独立页面与 Scholoom 使用同一个面板，可以用真实的宿主差异检验这条复用边界。

## What Changes

- 交付浏览器可加载的 React 包 `@scholoom/agent-ui`。宿主选定一个会话及授权连接；面板显示消息、工具状态与当前提问，支持发送、回答、取消和打开已有结果。
- 会话选择、连接或 IPC、结果导航和领域呈现由宿主提供。Scholoom 的现有工作台复用包内消息流与输入器，保留 dock／overlay、按会话的草稿、附加材料和科研结果操作。
- 实施以本地固定版本 tarball 交付。只选界面的前端安装树可省去 Node harness 和整个工作台；另用实际独立 harness 证明 UI 与执行器可以组合。

## 完成判据

1. 仓外 React 页面在浏览器及真实 Electron 窗口直接挂载同一候选包，在自有布局、浅深主题下只用键盘完成发送、阅读流式回复和取消；后台核对执行身份及结果。
2. 外部页面和 Scholoom 可以观察同一条受权会话；一端回答另一端看见的问题后，两端按原会话看到同一结果。点击结果由所在宿主打开，切换会话、收展面板或卸载观察者均保护原草稿和在途动作。
3. Scholoom 使用包的公开入口继续完成原双宿主路径，包括科研图等待、结果打开、消息格式和显式附加项。仓外类型检查、生产构建及实际安装树证实无源码别名、桌面全局变量或服务端运行时依赖。

## Capabilities

### Modified Capabilities

- `ui-workbench-foundation` 增加独立嵌入单会话面板及产品共用行为。原有 `ui-workbench-shell` 继续定义 Scholoom 的三区和双形态，`agent-harness` 继续定义执行与受理。
- `agent-harness` 增加可见执行的取消依据，供多宿主在同一会话并行操作时核对目标。

## 决策与授权依据

[面板与外壳决议](../../../.scratch/reusable-workbench/issues/04-ui.md#answer)已确认先支持独立嵌入；[已归档的 harness 交付](../archive/2026-11-27-standalone-harness-consumption/delivery.md)提供可组合的本地候选。用户本轮授权起草下一阶段。此处选择先提取面板；可选工作台外壳及完整写作产品按各自消费路径另立变更。新增包的公开发布另行决定。
