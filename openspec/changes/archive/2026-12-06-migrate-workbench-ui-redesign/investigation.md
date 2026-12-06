# 调查依据

## 当前事实与复用选择

以下结论基于对 Scholoom 仓库代码与规范的静态阅读（2026-12-02），以及用户定稿的暗色/浅色双主题交互原型快照（[prototype-dark.html](references/prototype-dark.html)、[prototype-light.html](references/prototype-light.html)）：

1. **样式事实源与跨包 Token 失配**
   - 桌面端语义 token 统一定义在 `apps/desktop/src/renderer/src/styles.css`（2356 行），四个独立 UI 包各自维护局部回退样式：`packages/workbench-shell/src/styles.css`、`packages/agent-ui/src/styles.css`、`packages/library-ui/src/styles.css`、`packages/editor-ui/src/styles.css`，桌面端另有 `apps/desktop/src/renderer/src/workbench/library/library.css`、`fulltext-search.css` 与 `tasks/tasks.css`。
   - **已核实缺陷**：
     - `packages/agent-ui/src/styles.css` 第 12 行引用 `--status-err`、第 223 行引用 `--action-primary-fg`，而桌面端 `styles.css` 实际定义为 `--status-error` 与 `--action-primary-text`，导致错误色与发送按钮文字色在宿主覆写链路中脱节。
     - `packages/library-ui/src/styles.css` 第 18、57–63 行中 `--action-primary-bg: var(--text-primary)`，且 `.btn-primary:enabled:hover` 将文字色改回 `var(--text-primary)`，导致独立包模式下主按钮悬停时文字与底色重合。
     - 浅色主题在 `apps/desktop/src/renderer/src/styles.css` 中将 `--bg` 与 `--elevated` 同设为 `#ffffff`，辅助表面 `--surface` 为 `#f3f3f3`，卡片/表格/输入器/阅读纸面缺少独立分层 token，导致浅色下卡片与画布景深发平。

2. **折叠态 Agent 面板与三区骨架挤压根因**
   - `packages/workbench-shell/src/WorkbenchShell.tsx` 硬编码初始侧栏宽度 `left=260`、`right=300`、折叠轨 `48px`（`packages/workbench-shell/src/styles.css` 第 89 行 `calc(var(--space-unit) * 12)`）、停靠高 `dockHeight=180`、底栏高 `--statusbar-h: 40px`。
   - `packages/workbench-shell/src/PaneHandle.tsx` 第 53–57 行已内置 `reserve` 回调，但仅按 `shell.getBoundingClientRect().width - spare` 限制横向拖拽；`WorkbenchShell.tsx` 中水平 `dock` 手柄未传入高度保护 `reserve`，在较矮视口下拖拽 dock 可挤压上方 tab 内容。
   - `apps/desktop/src/renderer/src/styles.css` 第 1302–1419 行将 `.agent-dock` 覆写为 `flex-wrap: nowrap`，同时对 `.dock-composer` 设置硬最小宽度 `min-width: var(--dock-composer-min)`（300px），而 `.dock-transcript` 未设置容器查询与纵向堆叠回退；当中间区较窄或开启双 tab 组时，输入区将左侧进展预览压扁。
   - `packages/workbench-shell/src/styles.css` 中 `.center` 与 `.tab-group` 尚未声明 `container-type: inline-size`，导致文献库、并排编辑、PDF 阅读器与程序运行页只能依赖整页视口宽度，双分屏模式下无法按单组实际宽度自适应。

3. **圆角、胶囊、按钮形态与阅读器密度现状**
   - `apps/desktop/src/renderer/src/styles.css` 当前几何 token 为 `--radius: 8px`、`--radius-sm: 6px`、`--radius-pill: 999px`、`--radius-composer: 14px`、`--control-height: 32px`、`--control-height-sm: 28px`；`.thread-msg--user` 硬编码 `border-radius: 12px`，`.pill` 与各类状态标签广泛使用 `999px` 胶囊形态。
   - `apps/desktop/src/renderer/src/workbench/shell/AuxiliaryPane.tsx` 与 `library.css` 第 142–149 行在出现四个页签（文件/材料/任务/文献详情）时依赖 `flex-wrap: wrap` 折行；右侧栏较窄时表头折为两行挤压树高度。
   - `apps/desktop/src/renderer/src/workbench/PdfReader.tsx`、`DocumentReader.tsx`、`ReadingRecordsPanel.tsx` 与 `packages/editor-ui/src/styles.css` 对阅读画布与正文层叠了多层 `padding`（如 `.document-reader` 与 `.document-prose` 叠加 `24px`），且工具栏大量操作仍为带边框长文字 `.btn`；共享 SVG 图标入口 `apps/desktop/src/renderer/src/workbench/shell/icons.tsx` 已存在（329 行），可直接补充所需操作图标而非引入外部图标库。

4. **宿主契约、测试锚点与当前工作树约束**
   - `AGENTS.md` 与 `tests/ui/*.spec.ts`（共 45 个 UI 测试文件）以可访问名（如 `连接状态`、`研究指令`、`发送指令`、`重试连接` 等 `getByRole(..., { name })`）作为双宿主（Browser + Electron）回归锚点；按钮图标化必须保留完整 `aria-label` 与键盘焦点秩序。
   - 四个 UI 子包支持独立消费（`pnpm workbench-shell:pack`、`agent-ui:pack`、`library-ui:pack`、`editor:pack`），各自 CSS 须保持合法局部回退 token，且不引入外部字体网络强依赖（定稿原型中的 Google Fonts 仅作静态预览参考，产品内继续沿系统/本地字体栈回退）。
   - 当前工作树存在用户未提交改动（含 `docs/ui-design/README.md`、`packages/agent-ui/src/AgentPanel.tsx`、`packages/agent-ui/src/styles.css`、`tests/ui/workbench.spec.ts`、`apps/kernel/*`、`packages/protocol/*`），实施阶段须在其基础上增量合并，严禁覆盖或回滚既有改动。

```mermaid
flowchart LR
  Tokens["styles.css 桌面端语义 Token\n(--status-error / --action-primary-text)"] --> Shell["@scholoom/workbench-shell\n固定初始宽 260/300、轨 48、底栏 40\n无容器查询 / dock 无高度保护"]
  Tokens --> Agent["@scholoom/agent-ui + 桌面覆写\n--status-err/--action-primary-fg 错配\ndock nowrap + composer 300px 硬底线压扁左侧"]
  Tokens --> Library["@scholoom/library-ui + library.css\n主按钮 hover 对比度冲突\n四辅助页签折行 / 工具栏偏松"]
  Tokens --> Editor["@scholoom/editor-ui + Pdf/DocumentReader\n阅读器多层留白嵌套\n工具栏文字按钮占高"]
  Icons["workbench/shell/icons.tsx\n共享 SVG 图标入口（可复用扩展）"] -.-> Library
  Icons -.-> Editor
  Icons -.-> Agent
```

（来源：上述四个包与桌面端源码静态阅读；已核实关系以实线标出，待补充图标复用方向以虚线标出。）

## 影响方案的未知项与实验

本次迁移不涉及新协议、原生能力或未知运行时机制，不存在会阻塞架构选择或规格定义的未知项；不需要额外探索性实验。

## 结论与承接

- **已足够作出的选择**：复用现有 `@scholoom/workbench-shell`、`@scholoom/agent-ui`、`@scholoom/library-ui`、`@scholoom/editor-ui` 与 `shell/icons.tsx` 架构边界，不引入任何新依赖或组件库；以 `apps/desktop/src/renderer/src/styles.css` 为统一语义 token 真源并同步四包回退定义；在 `WorkbenchShell` / `PaneHandle` 中补齐紧凑默认尺寸、中心保护与 dock 高度上限，通过 CSS 容器查询重构防挤压与紧凑阅读器布局。
- **后续承接**：各业务页面在真实 Browser 与 Electron 宿主下的可访问名回归、窄视口（960px/1080px）与双分屏渲染核验、以及浅深双主题真实截图复核，均在 `tasks.md` 与执行后的 `delivery.md` 中逐项落实。
