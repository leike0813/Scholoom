# 调查依据

## 当前事实与复用选择

基线为 `d7d9a0a`。上一次交付在 Linux 的 Chromium 和真实 Electron 上验证了面板的独立安装、收展焦点及从同一会话打开结果。它给本次提供可复用的消费者打包和产品回归入口。以下外壳关系来自当前源码静态核对。[面板交付记录](../archive/2026-11-27-embeddable-agent-panel/delivery.md)

```mermaid
flowchart LR
    Session["WorkbenchSession"] -->|项目、文件及草稿操作| WB["WorkbenchContent"]
    WB -->|标签组、领域视图及回调| Tabs["TabGroups"]
    WB -->|大小与收展| Handle["PaneHandle"]
    WB -->|当前会话与呈现方式| Agent["WorkbenchAgentPanel"]
    Agent -->|面板内容| UI["@scholoom/agent-ui"]
    Provider["StatusBarProvider"] -->|每实例贡献服务| WB
```

- [Workbench](../../../apps/desktop/src/renderer/src/workbench/Workbench.tsx) 同时掌握组内活动标签、活动组、各项目标签缓存和共享材料合并。面板宽高在内存中保存。主题写入文档根，快捷键监听整个文档；直接导出此组件会把宿主页面和同页其他实例纳入控制范围。
- [TabGroups](../../../apps/desktop/src/renderer/src/workbench/shell/TabGroups.tsx) 已有标签键盘导航，却还负责按资源类型提供视图控制、设置及项目程序入口。[tab-state](../../../apps/desktop/src/renderer/src/workbench/tab-state.ts) 涉及文件身份、临时标签和旧引用归一化。这些规则属于产品。通用部分只需要稳定的标签身份、标题和宿主内容。
- 离开当前视图可触发 `session.flushResource`。有些回调在 Promise 完成后继续使用原组下标，等待期间项目或活动组可能已更换。拆分时要保留草稿同步并重新检查目标。原文件保存、版本和权限核对仍走[产品会话](../../../apps/desktop/src/renderer/src/workbench/business-session.tsx)。
- [状态栏服务](../../../apps/desktop/src/renderer/src/workbench/statusbar.ts) 已按实例和 owner 管理条目。[状态栏规格](../../specs/ui-workbench-shell/spec.md)区分纯数据和激活动作。迁移其服务与 React 接口即可，信任、执行、通知详情由产品提供。
- [UI 设计](../../../docs/ui-design/README.md)还写有第二组的显式合并按钮。当前两个组的头部均呈现拆分按钮，现有“拆分后合并”用例实际点击关闭右组最后一个标签。本次分别验收显式合并保留所有标签、关闭空组自动合并。[工作台测试](../../../tests/ui/workbench.spec.ts)
- [候选打包器](../../../scripts/pack-workspace.mjs)可复用既有版本、声明、dist 资源与许可证处理。仓外消费者可复用前一阶段的浏览器和 Electron 验收方式。源码入口、workspace 链接或 DEV 样例不足以证明候选可安装。

## 结论与承接

外壳包可直接从现有实现提取；两种实际使用方分别需要文件／任务等领域视图和自定义文档视图。完整稿件排版和交互报告归独立编辑器变更。初设中的四种布局是产品目标，本次以[当前外壳规格](../../specs/ui-workbench-shell/spec.md)为准。仓外依赖树、迟到的草稿回执和双宿主视觉效果交由本次实施实测。
