# 调查依据

## 当前事实与复用选择

基线为 `55b162e`。harness 上次在 Linux x64、Node 24 用 `0.1.0-harness.0` tarball 验证了两个独立宿主。该候选需要受信 Node 环境和受管 worker；仓外包未公开发布。[归档验证](../archive/2026-11-27-standalone-harness-consumption/delivery.md)

```mermaid
flowchart LR
    K["内核"] -->|workbench watch 与 snapshot| B["useBusinessSession"]
    B -->|消息投影、草稿键及动作| W["Workbench"]
    W -->|同一 assistant-ui runtime| A["AgentDock / AgentOverlay"]
    A -->|输入与附加项| C["InstructionComposer"]
    A -->|消息、科研进展与成果| M["MessageContent"]
    H["独立 Node harness"] -->|watchSession 通知后 callSession 读取快照| F["仓外 Node 夹具"]
```

- [独立宿主](../../../packages/harness/src/node.ts)打开状态目录。[会话观察](../../../packages/harness/src/runtime.ts)仅保存一个未读取的 revision，消息通过带范围和游标的快照获取。释放迭代器和关闭 harness 的效果不同。既有[仓外夹具](../../../tests/fixtures/standalone-harness-consumer/README.md)验证了执行，没有前端消费包。
- [Workbench](../../../apps/desktop/src/renderer/src/workbench/Workbench.tsx)持有 assistant-ui runtime、草稿同步、形态和焦点，展开时切换消息树。当前恢复焦点用固定的 dock DOM id，主题作用于文档根，键盘监听设在 document；这些行为直接搬进嵌入包会影响同页其他控件。
- [WorkbenchSession](../../../apps/desktop/src/renderer/src/workbench/session.ts)已有渲染适配器，也携带文件树、库、任务列表和标签页。[useBusinessSession](../../../apps/desktop/src/renderer/src/workbench/business-session.tsx)维护窗口/配置下的项目与会话选择，生成和恢复待确认指令、提交显式附加项、分页并投影消息。已保存的正文和 pending 请求都必须能用原键继续读取。
- [AgentOverlay](../../../apps/desktop/src/renderer/src/workbench/shell/AgentOverlay.tsx)需要的主体是消息流和输入器，但其中也挂载分析保存和科研图卡片。[MessageContent](../../../apps/desktop/src/renderer/src/workbench/MessageContent.tsx)还使用产品资源引用和桌面外链桥。[MarkdownText](../../../apps/desktop/src/renderer/src/workbench/MarkdownText.tsx)经过渲染队列、公式样式和图示组件。保留这些产品呈现的真实调用方，可以让基础面板用普通正文直接运行。
- [桌面应用依赖](../../../apps/desktop/package.json)包括 React 19.3.0、assistant-ui 0.15.27、PDF、编辑器和内核。复用已经使用的 React 和 assistant-ui；仅从源码中抽出面板，不能证明仓外 CSS、JS、类型及安装依赖完整。

## 影响方案的未知项与实验

本轮是静态调查。上一变更较宽范围试跑有三项静态浏览器组件用例失败，基线对照也未通过，失败阶段有差异。实施前记录与面板相关的最小基线和失败阶段，在同一构建条件下比较；独立组件夹具、双宿主真实产品和仓外安装分别取证。[上次验证范围](../archive/2026-11-27-standalone-harness-consumption/delivery.md)

## 结论与承接

复用现有运行时、投影与发送语义。面板面向一个已绑定会话的前端接口；Node 观察器与 Scholoom 客户端分别在宿主侧适配。独立包的依赖、两种宿主的键盘行为及未确认回执竞争由实施任务实测。
