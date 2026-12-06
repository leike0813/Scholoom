# 实现设计

## 变更总览

```mermaid
flowchart TD
  Ref["定稿原型参考\nreferences/prototype-dark.html\nreferences/prototype-light.html"] --> Docs["docs/ui-design/\nREADME / foundations / prototype"]
  Docs --> Tokens["apps/desktop/src/renderer/src/styles.css\n唯一双主题分层语义 Token 与共享控件"]
  Tokens --> ShellPkg["@scholoom/workbench-shell\n紧凑默认尺寸 / 拖拽保护 / 容器查询"]
  Tokens --> AgentPkg["@scholoom/agent-ui\n修复 token 命名 / 折叠态双栏与堆叠自适应"]
  Tokens --> LibPkg["@scholoom/library-ui + library.css\n修复主按钮 hover / 紧凑表格与工具栏"]
  Tokens --> EditorPkg["@scholoom/editor-ui + Reader 组件\n压缩阅读器留白 / 紧凑工具与记录栏"]
  Icons["workbench/shell/icons.tsx\n共享 SVG 图标扩充"] --> DesktopUI["桌面工作台视图组件\nAuxiliaryPane / Library / Editor / Reader / ProgramRuns / Agent"]
  ShellPkg --> DesktopUI
  AgentPkg --> DesktopUI
  LibPkg --> DesktopUI
  EditorPkg --> DesktopUI
  DesktopUI --> Verify["格式 / 架构守卫 / 类型 / 构建\n定向 Browser + Electron UI 回归与双主题画面核对"]
```

## 方案与接口

基于 `investigation.md` 的代码事实与 `proposal.md` 边界，本次迁移不引入新框架、新依赖或协议变更，沿既有四包 + 桌面壳体架构分四层实施：

### 1. 唯一双主题语义 Token 与共享控件基线

- **唯一事实源**：在 `apps/desktop/src/renderer/src/styles.css` 顶部统一维护浅色（高对比冷灰纸面）与深色（深色命令工作台，覆盖 `[data-theme="dark"]` 与 `@media (prefers-color-scheme: dark)` 下的 `[data-theme="system"]`）两套映射。
- **分层表面语义**：保留既有 `--bg`、`--surface`、`--surface-hover`、`--surface-active`、`--elevated`、`--border`、`--border-strong`、`--text-primary`、`--text-secondary`、`--text-tertiary`、`--accent`、`--action-primary-*`、`--status-ok`、`--status-error`、`--await-*`、`--diff-*` 名称以兼容存量消费者；补充有真实消费者的分层 token（`--bg-canvas`、`--tabbar-bg`、`--tab-active-bg`、`--surface-card`、`--surface-subtle`、`--control-bg`、`--input-bg`、`--composer-bg`、`--composer-env-bg`、`--user-msg-bg`、`--user-msg-border`、`--reader-bg`、`--paper-shadow`、`--focus-ring`、`--status-warn` 等），解决浅色下卡片与背景发平的问题。
- **字体策略**：坚持界面无衬线（`--font-ui`）、科研正文衬线（`--font-prose`）、代码/元数据等宽（`--font-mono`）三层字体栈，使用本地/系统字体回退，不引入在线 Google Fonts 强依赖，保证离线与 Electron 打包一致。
- **克制圆角与去胶囊化**：
  - 将几何尺度统一收紧为 `--radius-xs: 2px`（微标签/状态徽章/PDF 页边）、`--radius-sm: 4px`（常规按钮/输入框/卡片/学术预览纸页）、`--radius-md: 6px`（输入器容器/浮层/菜单）、`--radius-lg: 8px`（原生弹窗），并将 `--radius` 映射为 `6px`、`--radius-composer` 映射为 `6px`。
  - `.pill` 与文献标签、任务状态、上下文计数入口取消 `999px` 胶囊形态，改用 `var(--radius-xs)` / `var(--radius-sm)` 轻框微标；仅 `.dot` 状态灯保持 `50%` 圆形。
  - `.thread-msg--user` 取消 `12px` 聊天气泡，改为小圆角带左缘强调线的利落指令块；右侧 `.auxiliary-tabs` 改为与顶栏齐平的底边下划线页签（不折行、不嵌套圆角框）。
- **紧凑桌面尺度与四级图标按钮**：
  - 统一下调全局高度：`--statusbar-h: 32px`、`--rail-w: 40px`、`--row-h: 28px`、`--file-tree-row-height: 26px`、`--control-height: 28px`、`--control-height-sm: 24px`、`--dock-height: 144px`。
  - 在共享样式中扩展 `.icon-btn`（默认透明无边框、`.icon-btn--bordered`、`.icon-btn--primary`、`.icon-btn--danger` 与 `.icon-btn--sm`），统一尺寸、悬停态、禁用态与焦点环。
- **跨包回退对齐与缺陷修复**：
  - `packages/agent-ui/src/styles.css`：将 `--status-err` 修正为 `var(--status-error, ...)`，将 `--action-primary-fg` 修正为 `var(--action-primary-text, ...)`，同步紧凑间距与克制圆角默认值。
  - `packages/library-ui/src/styles.css`：修复 `.btn-primary:enabled:hover` 文字与底色冲突（使用 `--action-primary-hover` 背景并保持 `--action-primary-text` 文字色），对齐浅深主题回退 token 与紧凑高度。
  - `packages/workbench-shell/src/styles.css` 与 `packages/editor-ui/src/styles.css`：对齐 `--statusbar-h`、`--rail-w`、`--radius-sm` 及浅深回退配色，保证独立打包消费时观感一致。

### 2. 防挤压容器查询布局与拖拽保护

- **容器查询作用域**：
  - 在 `packages/workbench-shell/src/styles.css` 中为 `.center`（`container-type: inline-size; container-name: wb-center;`）与每个 `.tab-group`（`container-type: inline-size; container-name: wb-pane;`）建立独立容器查询上下文。
- **折叠态 Agent Dock 防挤压**：
  - 移除 `apps/desktop/src/renderer/src/styles.css` 中导致压扁的 `.agent-dock { flex-wrap: nowrap }` 与 `.dock-composer { min-width: 300px }` 硬约束。
  - 中间区容器宽度 `> 640px` 时，`.agent-dock` 使用双栏网格 `grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr)`，左右均允许平滑收缩，输入区配置行优先省略权限/次要文案而不挤飞发送按钮。
  - 中间区容器宽度 `<= 640px` 时，`@container wb-center (max-width: 640px)` 自动切换为上下堆叠（上方紧凑进展摘要 + 最多 2 行最新回复，下方全宽输入器），同时设置合理 `height: auto; max-height` 防止遮盖上方标签页。
  - 附加上下文与模型/推理强度向上弹层通过容器内定位与 `max-width: min(..., calc(100cqi - 16px))` / 视口边界夹紧（复用现有 `menu.tsx` 约束逻辑），避免在窄中栏或边界处溢出裁切。
- **`WorkbenchShell` 与 `PaneHandle` 边界保护**：
  - `packages/workbench-shell/src/WorkbenchShell.tsx`：调整默认侧栏与停靠尺寸为 `left=216`（范围 `180–320`）、`right=268`（范围 `220–380`）、`dockHeight=144`（范围 `120–300`），折叠轨宽改为由 `--rail-w`（40px）驱动，侧栏 `reserve` 保护中心最小可用宽度（`400px`）。
  - `packages/workbench-shell/src/PaneHandle.tsx`：扩展 `reserve` 计算支持 `orientation === 'horizontal'`（使用 `shell.getBoundingClientRect().height - spare` 或父 `.center` 高度），为 `dock` 手柄传入顶部 tab 最小保留高度（如 `180px`），防止拖拽停靠区压没标签内容。
  - 在 `tab-groups` 容器宽度 `< 640px` 且存在两个分屏组时，通过 `@container wb-center (max-width: 640px)` 转为上下双屏，避免双栏同时挤碎。
- **各业务视图按所属标签组容器自适应（`@container wb-pane`）**：
  - **文献库**：较窄容器下左侧集合/保存搜索导航转为顶部紧凑横向可滚动栏，条目表压缩次要列宽度并防溢出。
  - **编辑/预览**：同文件并排预览（源码 + PDF / 轻量预览）在窄容器下转为上下分栏，学术三线表与公式保持独立横向滚动。
  - **PDF/文档阅读器**：宽容器下文档画布与紧凑记录栏并排或上下低占比排布，窄容器自动上下切换，压缩多层嵌套 `padding`，显著扩大正文实际视口占比。
  - **程序运行与设置页**：窄容器下配置网格单列化，路径与状态安全截断。

### 3. 高频操作图标化与可访问名保留策略

- 在 `apps/desktop/src/renderer/src/workbench/shell/icons.tsx` 补充缺失的 16×16 线性 SVG 图标（保持一致 `strokeWidth` 与 `currentColor`，装饰图标保留 `aria-hidden="true"`），例如：导出/引用、缩放增减、翻页箭头、附加选区、转为笔记、保存、后台移交、停止、恢复/回收、源码/预览/并排/审阅模式图标等。
- **渐进图标化原则（严格不破坏双宿主测试锚点）**：
  - 仅将语义清晰的高频工具栏/行内次要按钮转换为 `.icon-btn`（带 `title` 提示与完整 `aria-label`），主确认动作与危险弹窗按钮仍保留清晰文字。
  - 涉及 `tests/ui/*.spec.ts` 中 `getByRole('button', { name: ... })` 或 `getByRole('tab', { name: ... })` 定位的控件，保持完全一致的可访问名（若原按钮靠文本命名，图标化后将原文本保留为精确 `aria-label`）；在实施前先全仓核对相关测试锚点。
  - `AuxiliaryPane.tsx` 的四段页签（文件/材料/任务/文献详情）保留清晰文字标签与图标（窄宽度下通过更紧凑内边距与按字数分配空间保持单行不折行，不丢可读性）。

## 文件变化

| 文件 | 变化 |
| --- | --- |
| `docs/ui-design/README.md`、`docs/ui-design/foundations.md`、`docs/ui-design/prototype/` | 同步定稿双主题层次、克制圆角、紧凑尺寸、容器查询防挤压、图标按钮体系与最新原型参考 |
| `apps/desktop/src/renderer/src/styles.css` | 重构浅/深分层语义 token、克制圆角与紧凑尺度、去胶囊化、四级图标按钮、容器查询防挤压、紧凑阅读器/编辑/文献/Agent/弹窗样式 |
| `packages/workbench-shell/src/styles.css`、`WorkbenchShell.tsx`、`PaneHandle.tsx` | 对齐紧凑默认宽/高（216/268/144/40/32）、`PaneHandle` 纵向 `reserve` 支持、`.center`/`.tab-group` 容器查询声明与窄中栏分屏自适应 |
| `packages/agent-ui/src/styles.css` | 修复 `--status-error`/`--action-primary-text` 命名对齐、紧凑默认几何、用户指令块样式与折叠态防挤压回退 |
| `packages/library-ui/src/styles.css`、`apps/desktop/src/renderer/src/workbench/library/library.css`、`fulltext-search.css` | 修复 `.btn-primary:hover` 对比度缺陷、消除辅助页签折行、收敛文献工具栏/行高/表头与窄容器集合栏自适应 |
| `packages/editor-ui/src/styles.css`、`apps/desktop/src/renderer/src/workbench/tasks/tasks.css` | 压缩文档/PDF 阅读器、Markdown 预览与任务列表的嵌套留白和控件高度，补充窄容器自适应 |
| `apps/desktop/src/renderer/src/workbench/shell/icons.tsx` | 在唯一图标入口补充工具栏/阅读器/文献/编辑器/程序运行所需共享 SVG 图标 |
| `apps/desktop/src/renderer/src/workbench/shell/AuxiliaryPane.tsx`、`InstructionComposer.tsx`、`WorkbenchAgentPanel.tsx`、`ToolCall.tsx` | 落地单行下划线辅助页签、图标化附加上下文/收起/辅助操作、紧凑输入与工具轨迹呈现（保留全部可访问名与草稿/焦点契约） |
| `apps/desktop/src/renderer/src/workbench/library/LibraryToolbar.tsx`、`LibraryTab.tsx`、`TrashSection.tsx`、`FulltextSearch.tsx` | 高频工具栏与行操作图标化（引用导出、新增、批量操作、正文命中附加等），保留管理区默认折叠与全部可访问名 |
| `apps/desktop/src/renderer/src/workbench/PdfReader.tsx`、`DocumentReader.tsx`、`ReadingRecordsPanel.tsx`、`ResourceView.tsx`、`EditorProductActions.tsx`、`programs/ProgramRunsTab.tsx` | 压缩阅读器/编辑器/程序运行工具栏并图标化高频按钮（翻页、缩放、附加选区、转笔记、模式切换、保存、移交后台/停止），保持原业务状态与草稿保护 |
| `tests/ui/workbench.spec.ts`、`tests/ui/conversation.spec.ts`、`tests/ui/pdf-reading.spec.ts`、`tests/ui/library.spec.ts`（按需扩充） | 复核现有双宿主测试锚点，补充窄中栏折叠态 Agent 防挤压、侧栏/停靠拖拽保护与双主题可辨的稳定行为检查 |
| `openspec/changes/migrate-workbench-ui-redesign/delivery.md` | 实际执行后填写验证命令、通过结果、浅深主题与窄空间真实画面证据及未覆盖范围 |

不修改 `packages/protocol`、`apps/kernel` 与用户工作树中已有的非本次变更改动。

## 验证与风险

- **静态与构建验证**：运行 `pnpm lint`、`pnpm check:architecture`、`pnpm typecheck`、`pnpm build`，以及四个独立 UI 包打包检查（`pnpm workbench-shell:pack`、`agent-ui:pack`、`library-ui:pack`、`editor:pack`），确保跨包依赖与独立消费不被破坏。
- **双宿主行为验证**：冻结构建产物后，定向运行受影响的 Browser + Electron UI 测试（覆盖 `workbench.spec.ts`、`conversation.spec.ts`、`statusbar.spec.ts`、`library.spec.ts`、`pdf-reading.spec.ts`、`document-reading.spec.ts`、`writing-editor.spec.ts`、`program-runs.spec.ts`、`context-bridge.spec.ts`），验证所有既有可访问名、键盘焦点、Esc 层级与草稿保护未回归，并核实窄窗口（960px/1080px）及双分屏下折叠态 Agent 面板无挤压重叠。
- **真实画面复核**：按 `docs/ui-design/development.md` 采集中/窄视口、双分屏、浅色与深色主题下的真实桌面/浏览器画面（覆盖文献库、编辑预览、PDF 阅读器、程序运行、Agent 折叠与展开态），记录视觉样本边界；自动化通过不替代用户主观视觉确认。
- **主要风险与防护**：
  1. *图标化破坏既有 Playwright 选择器*：改造前用 `rg` 扫描 `tests/ui/` 全部 `getByRole` / `getByText` 锚点，保持 `aria-label` 与原名称一致，必要时只对非文案契约断言做最小对齐。
  2. *独立 UI 包缺少宿主新增 token 导致样式异常*：所有新增语义 token 在四包 CSS 中均提供 `var(--new-token, var(--existing-fallback))` 安全回退，防止仓外消费方样式失效。
  3. *工作树已有未提交改动冲突*：编辑 `docs/ui-design/README.md`、`packages/agent-ui/src/styles.css`、`tests/ui/workbench.spec.ts` 时严格基于当前磁盘内容增量修改，绝不覆盖或回滚用户已有变更。

## 待办边界

- 本次迁入聚焦工作台视觉系统、紧凑几何、容器查询防挤压与高频操作图标化，不新增文献库未交付业务功能（如未分类/重复项/订阅的新领域逻辑）或全局自定义快捷键系统；相关业务功能仍由各自领域 change 承接。
