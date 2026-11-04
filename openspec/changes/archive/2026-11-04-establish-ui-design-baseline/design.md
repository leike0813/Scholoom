# 实现设计

## 变更总览

```mermaid
flowchart TD
  Agents["AGENTS 读取指针"] --> Index["docs/ui-design/README 结构与领域设计"]
  Index --> Baseline["foundations 基础组件及页面模式"]
  Index --> Workflow["development 设计实施验收步骤"]
  Baseline --> CSS["styles.css 唯一公共控件与 token"]
  CSS --> Library["原 LibraryTab 与 LibraryToolbar"]
  Baseline --> Conversation["自然对话与当前材料"]
  Conversation --> Tools["Agent 发现预设流程并保存交接请求"]
  Tools --> Host["原执行退出后宿主授权与版本核查"]
  Host --> Graph["原科研运行时与源码业务流程"]
  Workflow --> Tests["既有双宿主产品验证与画面复核"]
  Library --> Tests
  Graph --> Tests
```

## 方案与接口

调查见 investigation。保留当前灰阶、衬线科研正文、语义主题及三区尺寸，不重新选择品牌或 UI 框架。

公共控件通过已有 `.btn` 与 opt-in 表单样式提供 Interface：原生 button 的 disabled／aria-busy、原生 label／input 以及现有 menu/dialog 仍负责行为。默认按钮使用当前后载入的有效样式，删除 library.css 对全局按钮的重复定义；新增 `.btn-primary` 和共同控件／间距 token。`.ui-form` 只负责表单布局和控件主题，`.ui-actions` 组织动作，避免创建仅透传 props 的 React 包装层。公共组件新增消费者必须在同一变更中出现。

LibraryTab 保留唯一状态实例。工具栏增加 `文献库管理` toggle（aria-expanded／aria-controls）；原管理 DOM 用 hidden 保持挂载，样式不覆盖 hidden。新建时展开管理与 manualForm，再聚焦 titleInput。列表、详情贡献及范围读取不变。所有批次和备份操作仍在原位置，相关 UI 用例先显式展开，不替业务调用。

收起管理区时仍呈现批次进度、恢复结果与读取错误。AttachmentImport 在库管理内将失败交给父层现有错误区，附件详情调用方继续就地显示错误；不新增错误仓储或扫描隐藏 DOM。

真实画面发现详情导航 emoji 在当前环境显示缺字方框，改用现有 shell/icons SVG，补充标签和关联两种当前消费者需要的图标；保持分区、可访问名和滚动行为。

普通任务页撤下 TaskGraphAction，不再装配 taskGraphs UI端口。任务附加与共同对话复用现有路径，底层 tasks.runGraph／research.requestGraph 继续保留给内部编排与独立验证，不删除其历史记录或保护。

普通Agent工具发现／读取源码预设流程，并按其schema组织输入。start_research_workflow只保存当前run所属的稳定请求，不在活动Agent内启动第二根执行。harness meta保存queued／starting／accepted／unknown／cancelled及实际回执，原执行和子执行结束、归属确认后才释放准入并交给宿主；宿主沿broker调用research.startGraph，复用当前材料、授权、身份及原请求去重。交接仍归原执行监督，取消信号贯穿材料授权与broker，close／release等待其结束。取消、会话已有新工作、材料变化或未知结果不自动重放。重启保留交接记录，按原调用核查，不自动执行旧队列。

宿主派生的内部指令使用共同消息schema及InstructionContext的可选origin标记，普通session.send不接收该字段；投影不把内部指令伪装成用户发言，模型输入明确派生来源。流程完成后的新消息回到普通Agent，复用最后普通checkpoint并从其中已确认指令边界补入增量与真实成果摘要；边界缺失或超出有界窗口时明确拒绝。等待和取消后的图接续仍沿原session.send核查，原历史／产物保护保持。

文献详情直接显示已有类型化编辑器，未知字段在原草稿中原样保留；普通页移除整份记录JSON、内部身份与修订号。CSL JSON导入／导出保留交换用途。任务来源、程序、设置、成果与上下文以标题、文件、用途和状态呈现；工具活动使用一份可读摘要映射，不输出参数与协议载荷，不新建产品调试页。

异步取材结束、保存交接请求前再次核对待消费指令，避免用户在准备期间改变方向后，旧请求晚于新指令入队。该判定与调度交接复用同一有界查询。成果提示使用已保存、保存待确认及成果记录待更新等用户状态，不要求理解执行关联或内部回执。

## 文件变化

| 文件 | 变化 |
| --- | --- |
| `docs/ui-design/README.md` | 当前设计入口与文档职责；清理文献 B 批旧状态及重复 token 数值说明，链接基础规范与开发流程 |
| `docs/ui-design/foundations.md` | 当前视觉角色、组件状态／复用入口、页面模式和代表页采用范围 |
| `docs/ui-design/development.md` | 设计输入、实现约束、验证与交付步骤；记录哪些情况需要先补设计 |
| `AGENTS.md`、`docs/development.md`、`docs/prd/workbench.md`、`docs/ui-design/prototype/README.md` | 简短指针；解释产品预设与当前外壳、原型与正式实现的关系，不取消产品目标 |
| `styles.css`、`library/library.css`、`tasks/tasks.css` | 收口按钮，新增有消费者的控件 token／表单／动作规则，删除重复定义 |
| `library/LibraryTab.tsx`、`library/LibraryToolbar.tsx`、`CatalogItemForm.tsx`、`CatalogOriginalActions.tsx` | 文献折叠与面向用户字段，复用类型化编辑，保留原草稿与数据 |
| `tasks/TaskGraphAction.tsx` | 删除普通任务配置表单 |
| `tasks/TaskPanel.tsx`、`TaskDetail.tsx`、`TaskCatalogPicker.tsx`、`TaskList.tsx`、`business-session.tsx`、`session.ts` | 撤下人工配置UI接线，保留任务与来源、附加指令、核查动作 |
| `shell/ToolCall.tsx`、`AgentDock.tsx`、`DelegationCall.tsx`、`programs/ProgramRunsTab.tsx`、`ProjectNavigation.tsx`、`MessageContent.tsx` | 清理普通用户区域内部载荷、身份与术语，保留进展和真实操作 |
| `packages/protocol/src/core.ts`、`harness-record-contracts.ts`、`workbench-context-contracts.ts`、`workbench/projection.ts` | 可信派生指令标记、执行上下文及用户消息投影，原历史保持 |
| `packages/harness/src/runtime.ts`、`apps/kernel/src/application.ts` | Agent工具、持久交接、当前授权、原执行退出与已完成流程后普通对话 |
| `apps/kernel/src/research-graphs/project-literature-synthesis.ts` | 初始与恢复输入保留派生来源 |
| `workbench/AttachmentsPanel.tsx` | 库管理的导入错误交给外层，详情调用方保持就地反馈 |
| `library/CatalogItemSidenav.tsx`、`shell/icons.tsx` | 详情导航复用共同 SVG，修复系统 emoji 字形缺失 |
| `tests/ui/library.spec.ts`、`attachments.spec.ts`、`context-bridge.spec.ts`、`task-graphs.spec.ts`、`resource-opening.spec.ts`、`research-tasks.spec.ts`、`zotero-original.spec.ts` | 类型化编辑、草稿与字段保留、管理展开、任务附加与后台来源核查 |
| `tests/ui/task-graph-launch.spec.ts`、`project-literature-synthesis.spec.ts`、`harness.spec.ts`、`agent-delegation.spec.ts`、`program-runs.spec.ts`、`tests/fixtures/research-workflow-model.ts` | 自然对话启动真实流程、等待及成果；可读工具活动、委派及程序参数 |
| `tests/kernel/research-conversation.spec.ts`、`research-handoff-lifecycle.spec.ts`、`graph-session-view.spec.ts` | 真实交接、取消、材料变化、新指令、交接监督及派生来源投影 |
| 本变更 `delivery.md` | 实际检查、审查、截图及未验范围，执行后填写 |

不修改现有 `artifacts/development-progress-*`。

## 验证与风险

- 先相关 Biome、desktop/tools 类型与 desktop 构建，再冻结产物运行定向 UI；所有配置／项目／库／profile／输出位于独立 cache。
- 现有 playwright.ui.config.ts 会启动 Vite 开发服务，本轮用临时配置复用已有 `tests/fixtures/report-product/server.mjs` 静态产品入口及双宿主 fixture，仍是真实 client／kernel／领域持久化。临时配置不成为产品依赖，不运行 setup 或安装工具。
- 复用 `task-graphs`、`library`、`attachments`、`context-bridge` 和一个工作台场景，按影响选择代表。新断言只核管理区展开、草稿保持、焦点和原行为，不锁像素或大段文案。
- 补采浅深主题、960px 窄视口及两个页面的实际画面。视觉独立复核不代替用户认可；代表通过不声称所有页面、平台或科研质量通过。
- 公共按钮收口影响已有消费者，保留当前有效默认几何，只给本轮主动作新增变体。折叠使用 hidden 保留内部状态，并核新建聚焦时机。

## 待办边界

未定义的新科研业务流程、科研判断质量、完整文献管理及审稿能力由后续change承接。本轮修正既有产品入口，不将内部JSON改成另一套人工参数表单，也不新建调试界面；所有未覆盖范围在delivery明确。
