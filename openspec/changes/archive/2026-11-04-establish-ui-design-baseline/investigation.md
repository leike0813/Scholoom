# 调查依据

## 产品边界复核（2026-11-04）

用户纠正：普通工作台不应是协议调试器，科研流程由源码预设并经Agent自然对话调用。此前把内部身份折叠到业务详情、保留JSON配置的结论不满足该要求。

代码核对：Kernel默认注册真实综合流程；普通Agent的research端口能查询图但尚无调用工具，TaskGraphAction将图选择、版本和JSON交给用户。已有research.startGraph与受管执行可复用，但不能在同会话活动Agent内部直接启动另一根执行，需要在原执行退出后交接。harness已有meta持久化、工具调用防重放、run与实例归属及宿主准入，可用于保存请求、阻止取消后启动及保持未知结果。工作流请求由Agent组装，身份由宿主生成；内部派生指令必须标明来源，不能冒充用户输入。

页面同类问题包含：文献原始CSL编辑优先于类型化表单，工具参数进入dock，程序UUID作标题，任务候选与来源显示内部ID，成果卡与设置显示操作编号。已有类型化题录、文件入口和状态控件可复用，不增加另一套产品调试页。

## 首轮事实与复用依据

- 基线为 dev `1d85603`。`docs/ui-design/README.md` 已约定三区、tab、Agent 双形态、菜单、主题与业务入口，但仍称初步设计，混有“尚未实施”的旧描述。现有原型与截图只证明外壳；原型自己的 CSS 不应成为产品规范。
- `styles.css:490` 与 `library/library.css:289` 同时定义全局 `.btn`。文献样式后载入，实际全局按钮由后者覆盖；因此本轮将有效默认样式收回 styles.css，保留 `.btn` 调用方式，按需新增主动作和紧凑尺寸语义，不新增组件框架或 token 生成器。
- LibraryTab 真实顺序为工具栏、管理区、集合／条目列表。外层 library-management 限高 40%，内部 project-controls 限高 40vh；管理区不可整体折叠。原表单、批次、授权和草稿均有真实权威，添加折叠外壳时保留挂载，避免重建这些状态。新建题录必须同步展开外壳再聚焦原输入。
- TaskGraphAction 的原表单／结果保持在任务详情，使用任务自己的草稿、原请求身份与领域回执。它已有配置 textarea、来源勾选、错误、历史输入及原始请求详情。需要的是共同表单外观、主动作和技术详情层次；本轮不引入配置引擎或改变调用文本。
- `tasks.css` 和 LibraryToolbar 的 select／input 使用不同局部样式。共同表单以 opt-in `.ui-form`、`.ui-control`、`.ui-actions` 与语义 token 复用；原 JSX/native 表单保持标签、disabled、busy 及回执语义。这个 seam 不需要薄 React 包装器。
- 上轮只读审查已在隔离产品静态构建和真实内核中采得浏览器画面，根为 `/home/joshua/.cache/scholoom-ui-audit-P41DUz`；任务图、文献和程序画面支持层级与空间问题，未运行真实模型。本轮实现后必须重新构建并采证，旧图不作最终实现结果。

```mermaid
flowchart LR
  Design["docs/ui-design 设计"] --> Shell["共享 Workbench"]
  Tokens["styles.css 语义 token"] --> Shell
  LibraryCSS["library.css 重定义全局 btn"] --> Shell
  Shell --> Library["LibraryTab 管理区与列表"]
  Shell --> Tasks["TaskGraphAction 原表单与回执"]
  Library --> Client["共同 client 与 broker"]
  Tasks --> Client
  Client --> Domain["原领域授权与仓储"]
```

现状关系由上述源文件与现有双宿主测试核对，样式修改不涉及新的领域端口。

## 影响方案的未知项与实验

本轮不需要新选型或依赖实验。已有共享 menu/dialog、React、CSS 与 Playwright 足够。四种布局预设仍是 PRD 目标，当前三区可以承载其未来实现；本轮只注明当前基线和目标的关系，不擅自取消预设或改写产品决定。

LibraryTab 的新整体折叠会影响直接点击内部 summary 的 UI 用例，检索命中 library、attachments、context-bridge 三组；实现时显式打开管理区，不能通过默认展开或取消保护掩盖回归。任务图已有真实 empty-directory、实际启动／保存／快照测试，应沿用并增加折叠保留与键盘可达的代表检查，而非静态断言规范文本或像素数值。

## 结论与承接

选择小范围公共样式收口、文档分工与两个原页面校准。无阻塞问题；保留原权限、幂等、草稿和范围读取。实现及测试分别由 design／tasks 定界，目标平台、科研质量和人的主观满意度不由本轮本地 UI 校准推定。
