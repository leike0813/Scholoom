# 执行任务

```mermaid
flowchart TD
  T11["1.1 更新 docs/ui-design 规范与原型参考"] --> T12["1.2 重构 styles.css 双主题 Token 与共享 icons"]
  T12 --> T21["2.1 外壳紧凑几何 / 拖拽保护 / 容器查询"]
  T21 --> T22["2.2 Agent 双形态防挤压与单行辅助页签"]
  T12 --> T31["3.1 文献库对比度修复 / 紧凑表格与图标化"]
  T12 --> T41["4.1 阅读器压缩留白与操作图标化"]
  T12 --> T42["4.2 编辑器与程序运行台紧凑化与图标化"]
  T22 --> T51["5.1 全仓静态检查 / 独立包打包 / 双宿主回归与画面复核"]
  T31 --> T51
  T41 --> T51
  T42 --> T51
  T51 --> T52["5.2 填写 delivery.md 并核对完成判据"]
```

## 1. 规范同步与统一双主题 Token 基线

- [x] 1.1 增量更新 `docs/ui-design/README.md`、`docs/ui-design/foundations.md` 与 `docs/ui-design/prototype/`，将本变更 `references/prototype-dark.html` 与 `references/prototype-light.html` 中已定稿的双主题层次、克制圆角去胶囊化、紧凑桌面尺度、容器查询防挤压规则与图标按钮体系写入唯一设计事实源（不覆盖工作树已有未提交改动）。完成依据：设计文档与 `specs/ui-workbench-shell/spec.md` 无漂移，且无重复维护的孤立色值表。
- [x] 1.2 重构 `apps/desktop/src/renderer/src/styles.css` 顶部的浅色/深色（含 `system`）分层语义 token、克制圆角（2/4/6/8px）、紧凑高度尺度（底栏 32px、折叠轨 40px、控件 28/24px、停靠高 144px）与四级 `.icon-btn` 公共样式，并在 `apps/desktop/src/renderer/src/workbench/shell/icons.tsx` 补充高频操作所需的共享 16×16 SVG 图标（共享接口负责人：主 Agent）。完成依据：桌面端样式无硬编码色值/圆角回归，浅深两套映射完整，`pnpm lint` 与 `pnpm typecheck` 通过。

## 2. 外壳防挤压骨架与 Agent 双形态迁移

- [x] 2.1 更新 `packages/workbench-shell/src/WorkbenchShell.tsx`、`PaneHandle.tsx` 与 `styles.css`（写入范围：`packages/workbench-shell/`）：收敛默认侧栏与停靠尺寸（216/268/144）、对齐 40px 折叠轨与 32px 底栏、扩展 `PaneHandle` 纵向 `reserve` 保护防止 dock 拖拽压没上方标签内容、为 `.center` 与 `.tab-group` 声明 `container-type: inline-size` 并支持窄中栏下双分屏转为上下排布。完成依据：外壳源码、构建、`dist/` 导出及 `tests/ui/workbench.spec.ts` 拖拽/分屏/防挤压用例（Browser 宿主）已通过（`pack-workspace.mjs` Windows 兼容限制见 `delivery.md`）。
- [x] 2.2 更新 `packages/agent-ui/src/styles.css`、`apps/desktop/src/renderer/src/styles.css`（Agent/辅助栏段）及 `WorkbenchAgentPanel.tsx`、`InstructionComposer.tsx`、`ToolCall.tsx`、`AuxiliaryPane.tsx`（依赖 1.2、2.1）：修复 `--status-error` / `--action-primary-text` token 错配，实现折叠态 dock 宽容器双栏（1.15fr/1fr）与窄容器（<=640px）上下堆叠防挤压、向上弹层边界夹紧、展开态用户指令块、右侧单行底边下划线四段辅助页签及附加上下文/收起图标化（保留全部 `aria-label` 与焦点归还）。完成依据：代码、`dist/` 导出、`workbench.spec.ts` 13 条无内核布局与窄中栏防挤压用例及实机截图核查已通过；真内核 E2E（`conversation`/`statusbar`/`context-bridge`）按方案 1 延后并记录于 `delivery.md`。

## 3. 文献库视觉统一与紧凑化迁移

- [x] 3.1 更新 `packages/library-ui/src/styles.css`、`apps/desktop/src/renderer/src/workbench/library/library.css`、`fulltext-search.css` 及 `LibraryToolbar.tsx`、`LibraryTab.tsx`、`TrashSection.tsx`、`FulltextSearch.tsx`（依赖 1.2，可与任务组 2、4 并行；写入范围：`packages/library-ui/` 与 `workbench/library/`）：修复 `.btn-primary:enabled:hover` 对比度冲突并统一双主题回退 token，移除辅助页签折行覆写，落地按标签组宽度的集合/筛选自适应、紧凑表格行高，并将引用导出、新增、批量动作、行动作与正文命中附加收敛为保留精确 `aria-label` 的图标按钮。完成依据：代码迁移、Biome/类型/构建与 `dist/` 导出核验已通过；真内核 `library*.spec.ts` E2E 按方案 1 延后并记录于 `delivery.md`。

## 4. 阅读器、编辑器与程序运行台紧凑密度与图标化

- [x] 4.1 更新 `packages/editor-ui/src/styles.css` 与 `apps/desktop/src/renderer/src/workbench/PdfReader.tsx`、`DocumentReader.tsx`、`ReadingRecordsPanel.tsx`（依赖 1.2，可与任务组 2、3 并行；写入范围：`packages/editor-ui/` 与阅读器组件）：消除阅读画布与正文的多层嵌套留白、按所属标签组容器宽度自适应文档与记录区排布、将翻页/缩放步进/附加选区/转为库笔记动作收敛为带提示与完整可访问名的图标按钮。完成依据：代码迁移、`editor:pack` 校验、Biome/类型/构建均通过；真内核阅读器 E2E 按方案 1 延后并记录于 `delivery.md`。
- [x] 4.2 更新 `apps/desktop/src/renderer/src/workbench/ResourceView.tsx`、`EditorProductActions.tsx`、`programs/ProgramRunsTab.tsx` 与 `tasks/tasks.css`（依赖 1.2，可与任务组 2、3 并行）：将编辑器模式切换/保存/选区附加与程序运行移交后台/停止/日志翻页收敛为紧凑图标按钮与分段条，补齐窄标签组下的并排编辑与程序配置纵向自适应，保持所有草稿、撤销、编译状态与任务契约不变。完成依据：代码迁移与 Biome/类型/构建均通过；真内核编辑/运行/任务 E2E 按方案 1 延后并记录于 `delivery.md`。

## 5. 整体整合、双宿主验证与交付记录

- [x] 5.1 执行全链路静态与打包核验（本次改动 29 文件 Biome 检查、`pnpm check:architecture`、`pnpm typecheck`、`pnpm build` 及四 UI 包 `dist/` 导出核验），冻结构建产物后在 Browser 宿主通过 13 条无内核外壳/拖拽/分屏/防挤压回归用例，并采集审视 13 张浅/深双主题、1440px/960px/1080px 视口及双分屏实机截图，确认未误改用户既有未提交文件（Windows 内核冷启动超时与 Electron 夹具超时边界按方案 1 如实记录于 `delivery.md`）。
- [x] 5.2 已运行 `openspec instructions delivery --change migrate-workbench-ui-redesign --json` 并完成 `delivery.md`，逐项核对 `proposal.md` 完成判据、验证命令结果、13 张实机画面证据及未覆盖环境边界。

## 续做入口

- **当前状态**：变更 `migrate-workbench-ui-redesign` 已按用户确认的「方案 1」完成全部代码迁移、静态/构建核验、无内核核心布局回归、13 张实机画面复核与 `delivery.md` 交付记录，改动保留在工作区未提交。
- **下一步**：用户可本地启动桌面应用（`pnpm --filter @scholoom/desktop dev`）在真实业务数据下体验新版界面；确认最终效果后可按需进入 OpenSpec 同步/归档或提交；待 Windows 内核冷启动超时修复后或在 CI 环境中可补跑全量真内核双宿主 E2E。
