# 单会话面板的实现设计

## 变更总览

```mermaid
flowchart LR
    W["Scholoom Workbench"] -->|选择形态、会话及产品呈现| P["@scholoom/agent-ui"]
    E["独立 React 宿主"] -->|绑定会话及结果打开方式| P
    P -->|当前会话的快照、草稿与动作| A["宿主绑定的前端接口"]
    A -->|Scholoom 适配| C["已有 client / useBusinessSession"]
    A -->|独立宿主的受限桥| H["Node 宿主 callSession / watchSession"]
    C -->|已认证的产品操作| K["Scholoom 内核及其 harness"]
    P -->|原结果引用| O["当前宿主的资源打开回调"]
```

## 方案与接口

**会话接口。** 公开一个 React 面板和必要类型、样式入口。宿主传入一个已选择的会话绑定，包含稳定的接收者键、该会话已加载的消息及执行/连接状态、受理和取消动作、可选的历史翻页。接收者键覆盖宿主配置、工作域和会话。沿用已有协议的消息、执行、指令与资源身份；显示字段从权威快照派生，不定义第二种线协议。将现有 assistant-ui 外部存储适配和 runtime 放在面板内部，React/React DOM 由消费方提供兼容 peer。同一实例切换紧凑／完整呈现时复用会话和草稿。

**宿主适配。** Scholoom 的适配取 `useBusinessSession` 现有的有界投影和命令；工作台保有导航、页签、状态栏、dock 尺寸、遮层定位和 Esc 优先级。独立宿主在可信 Node 侧绑定实际 scope，先订阅 `watchSession` 再用 `callSession('session.snapshot', …)` 分页获取当前值。合并积压提示，每个接收者至多一个在途刷新，期间再变更则补读最新状态；历史页按原游标和身份合并。释放观察器用迭代器的 `return()`，宿主自己管理 harness 生命周期。浏览器沿宿主已有连接，Electron 经受限 preload；渲染器只取得所选会话的操作。前端包不提供通用 RPC 转发、凭据或后台进程。

**输入归属。** 草稿读写与提交通过同一绑定。基础宿主可使用由宿主会话绑定持有的内存草稿，面板卸载后再挂载仍能恢复；Scholoom 接入原 `drafts.ts`、pending 请求及显式材料存储，保留旧键、窗口隔离和仅批注发送。发送在点击时固定 scope、正文、附加项、草稿版本及稳定指令身份，由宿主提交和核查。受理仅清除本次提交的输入；随后编辑保留。失败/回执未知可见，重试使用原身份。迟到事件不能恢复旧视图，组件重挂也不能自动补交。等待问题从实际运行状态投影，回答仍用普通发送。取消绑定实际显示的会话；宿主在提交前复核当前执行仍适用，不让过期控件停止新一轮。

```mermaid
sequenceDiagram
    participant P as 面板
    participant A as 会话 A 的绑定
    participant B as 会话 B 的绑定
    participant H as 宿主执行方
    P->>A: 提交 A 的输入及原指令身份
    A->>H: 发送
    P->>A: 解除观察
    P->>B: 读取 B 的草稿及快照
    H-->>A: A 的受理回执或更新
    A->>A: 仅核对 A 的 pending 与草稿版本
    B-->>P: B 的消息和可用动作
```

**呈现与资源。** 从 dock／overlay 抽出共同输入、消息、工具状态和运行提示。默认提供可读正文、发送、等待、取消及结果入口。Scholoom 通过有实际消费者的插槽接入正文富文本、工具/结果类型、附加对象与模型配置，保留 Markdown、公式、Mermaid、委派卡片和科研图结果。注册表由宿主代码构建，消息只携带数据。结果打开回传所点结果的原类型及引用，宿主核对版本、读权限及可用性；不支持的结果用可读描述。外链交给宿主现有安全策略。焦点目标用实例 ref 或实例 ID；内嵌的完整形态在宿主给定区域排版，只有产品 overlay 使用 dialog 和收起键。样式限定在面板根，允许宿主映射浅深语义 token，包提供可独立使用的默认值；共享 token 由同一来源构建，保留工作台的主题映射和可访问名。

## 文件变化

实施时确认现有会话级取消存在竞态。经用户在本轮 apply 明确授权，`packages/protocol` 的会话快照与取消请求增加可选依据，由 `packages/harness` 在改变状态或中止前核对。每次调度与图等待各有自己的依据。已绑定面板提交所见依据，原会话级 CLI 可继续省略该字段。仓外真实执行使用包含此接口的本地 harness 候选。

| 文件或目录 | 变化 |
| --- | --- |
| 新增 `packages/agent-ui/` | 浏览器入口、类型、受控面板、通用消息/输入呈现和局部样式。构建产物检验 JS、声明及 CSS，应用只需导入公开入口。 |
| `apps/desktop/src/renderer/src/workbench/{Workbench.tsx,session.ts,business-session.tsx,drafts.ts,projection.ts}` | 组合选定会话，复用发送恢复和原存储。移动通用投影，产品保留专属字段及选择逻辑。 |
| 同目录 `shell/{AgentDock,AgentOverlay,InstructionComposer}.tsx`、`MessageContent.tsx`、`styles.css`（renderer 根） | 将通用实现迁入包，清除重复组件和重复 CSS。宿主留下形态容器、资源/分析/委派操作与格式渲染；逐项核查跨组件 context 的消费者。 |
| `apps/desktop/package.json`、根构建与类型检查入口、锁文件、`architecture.json`、`scripts/pack-workspace.mjs` | 注册 workspace 依赖及单向守卫，复用清洁打包并支持 CSS 导出；现有打包器默认逐项检查 JS 和类型，要按真实导出形状核对资源。 |
| `docs/ui-design/README.md`、`docs/ui-design/foundations.md`、`docs/development.md` | 实现前明确基础面板与产品双形态的交互、主题所有者；记录最小宿主接线、安装、验证和适用范围。 |
| `tests/ui/`、新增 `tests/fixtures/embeddable-agent-panel/` | 复用产品行为测试；增加薄 React 消费页、受限宿主适配和双宿主外部安装验收，不交付第二个产品应用。 |

## 验证与风险

- **区分三种实跑。** 前端空目录只装面板及必要 UI 依赖，用包名编译、构建、装载，核对锁和生产树。另起受信 Node 夹具，使用归档 harness 的固定候选及受控模型，驱动仓外页面和真实 Electron，核对实际指令、消息、工具状态和取消。共享会话测试则把仓外页面与 Scholoom 默认工作台接到同一隔离内核和原会话，运行已有可等待的科研图；不能让两个 harness 重开同一状态目录来模拟多端。
- **检验呈现与归属。** 先留存当前产品基线，再从冻结构建在两种宿主核对会话切换、迟到发送、已保存草稿、重连、dock 展开和焦点。仓外页在面板旁放一个宿主输入框，检查快捷键、窄容器和浅深主题，留存实际画面。流式长回复期间键盘可用，分页更新不重复消息。用已知内容/身份验证宿主实际打开对应成果；记录模型替身和平台范围。
- **已知基线。** 上次留下的两个浏览器日志指向 `tests/kernel/delegation-components.spec.ts` 的三个用例，涉及展开工具详情、迟到读取和模型配置分页。它们与 DEV 示例不是同一组测试。原失败不能充当通过依据；优先复测与工具呈现和会话切换直接相关的两项。包候选的实际消费和 UI 结果在实施后记录。
