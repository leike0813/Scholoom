# 实际交付与交接

## 当前状态与成果

本变更已按用户批准的「方案 1（直接收尾交付，在记录中如实披露 Windows 本机内核冷启动超时边界）」完成源码迁移、静态/构建核验、轻量无内核 UI 回归验证、实机画面核查与交付记录。所有改动均保留在当前工作区，未执行 `git commit` / `git push`，且未覆盖或回滚用户工作树中既有的未提交改动（`apps/kernel/`、`packages/protocol/`、`pnpm-lock.yaml`、`scripts/opendesign-*` 等均保持原状）。

### 核心实现成果与入口

1. **唯一设计规范与定稿原型同步**：
   - 更新 [docs/ui-design/README.md](../../../docs/ui-design/README.md)、[docs/ui-design/foundations.md](../../../docs/ui-design/foundations.md) 与 [docs/ui-design/prototype/README.md](../../../docs/ui-design/prototype/README.md)，并将定稿暗色/浅色原型同步落盘至 `docs/ui-design/prototype/dark.html`、`docs/ui-design/prototype/light.html` 及本变更参考目录 `references/prototype-dark.html`、`references/prototype-light.html`。
2. **双主题分层语义 Token、克制圆角与共享图标基线**：
   - 重构 [apps/desktop/src/renderer/src/styles.css](../../../apps/desktop/src/renderer/src/styles.css) 顶部的浅色（高对比冷灰纸面）与深色（深色命令工作台，覆盖 `[data-theme="dark"]` 与 `system` 媒体查询）两套完整分层语义 token，收紧圆角尺度为 2/4/6/8px 并去除状态徽章、标签、聊天气泡与滚动条的胶囊化，统一紧凑高度（底栏 32px、折叠轨 40px、行高 28px、停靠默认高 144px）与四级 `.icon-btn` 样式。
   - 在 [apps/desktop/src/renderer/src/workbench/shell/icons.tsx](../../../apps/desktop/src/renderer/src/workbench/shell/icons.tsx) 扩充高频操作所需的 16×16 线性 SVG 共享图标。
3. **外壳防挤压骨架与 Agent 双形态迁移**：
   - 更新 [packages/workbench-shell/src/WorkbenchShell.tsx](../../../packages/workbench-shell/src/WorkbenchShell.tsx)、[PaneHandle.tsx](../../../packages/workbench-shell/src/PaneHandle.tsx) 与 [styles.css](../../../packages/workbench-shell/src/styles.css)：收敛默认侧栏与停靠尺寸（216 / 268 / 144）、为 `PaneHandle` 增加纵向 `reserve` 与键盘边界保护，并为 `.center`（`wb-center`）和 `.tab-group`（`wb-pane`）建立容器查询作用域，在 `<= 640px` 窄中栏下双分屏自动切换为上下排布。
   - 更新 [packages/agent-ui/src/styles.css](../../../packages/agent-ui/src/styles.css)、[AgentPanel.tsx](../../../packages/agent-ui/src/AgentPanel.tsx) 与桌面端 [WorkbenchAgentPanel.tsx](../../../apps/desktop/src/renderer/src/workbench/WorkbenchAgentPanel.tsx)、[InstructionComposer.tsx](../../../apps/desktop/src/renderer/src/workbench/shell/InstructionComposer.tsx)、[AuxiliaryPane.tsx](../../../apps/desktop/src/renderer/src/workbench/shell/AuxiliaryPane.tsx)：修复 `--status-error` / `--action-primary-text` token 错配，移除折叠态 `nowrap` + `300px` 硬底线挤压根因，落地宽中栏双栏（`1.15fr / 1fr`）与窄中栏（`<= 640px`）上下堆叠自适应、展开态利落指令块、单行底边下划线四段辅助页签及附加上下文/收起动作图标化（保留全部既有 `aria-label` 与焦点契约）。
4. **文献库、阅读器、编辑器与程序运行台紧凑化与图标化**：
   - 修复 [packages/library-ui/src/styles.css](../../../packages/library-ui/src/styles.css) `.btn-primary:enabled:hover` 对比度冲突并移除辅助页签折行覆写，更新 `workbench/library/` 样式与组件（`LibraryToolbar`、`LibraryTab`、`LibraryCitationActions`、`LibraryOrganizationActions`、`TrashSection`、`TrashActions`、`FulltextSearch`），落地窄标签组集合栏自适应、紧凑表行及高频动作图标化。
   - 更新 [packages/editor-ui/src/styles.css](../../../packages/editor-ui/src/styles.css) 与 [PdfReader.tsx](../../../apps/desktop/src/renderer/src/workbench/PdfReader.tsx)、[DocumentReader.tsx](../../../apps/desktop/src/renderer/src/workbench/DocumentReader.tsx)、[ReadingRecordsPanel.tsx](../../../apps/desktop/src/renderer/src/workbench/ReadingRecordsPanel.tsx)、[ResourceView.tsx](../../../apps/desktop/src/renderer/src/workbench/ResourceView.tsx)、[ProgramRunsTab.tsx](../../../apps/desktop/src/renderer/src/workbench/programs/ProgramRunsTab.tsx)、[tasks.css](../../../apps/desktop/src/renderer/src/workbench/tasks/tasks.css)，消除阅读器多层嵌套留白并图标化高频工具栏操作。
   - 同步更新 [tests/ui/workbench.spec.ts](../../../tests/ui/workbench.spec.ts) 中的默认尺寸断言（216px / 144px）并补充 `narrow center stacks collapsed dock without squeezing transcript or composer` 防挤压用例。

### 深度结构返工（第二轮：逐页对齐定稿原型）

针对首轮迁移仅替换样式令牌与间距、未同步重构各业务页 JSX 布局结构的不足，本变更完成了第二轮深度返工，逐页对齐定稿原型结构并保留全部既有协议调用、测试可访问名与键盘契约：

1. **外壳、导航与 Agent 双形态面板精修**：
   - [ActivityPane.tsx](../../../apps/desktop/src/renderer/src/workbench/shell/ActivityPane.tsx)：补齐品牌 SVG 徽标、查找会话 `Ctrl K` 快捷键徽章及项目树嵌套引导线。
   - [packages/agent-ui/src/AgentPanel.tsx](../../../packages/agent-ui/src/AgentPanel.tsx)、[packages/agent-ui/src/styles.css](../../../packages/agent-ui/src/styles.css)、[WorkbenchAgentPanel.tsx](../../../apps/desktop/src/renderer/src/workbench/WorkbenchAgentPanel.tsx)、[InstructionComposer.tsx](../../../apps/desktop/src/renderer/src/workbench/shell/InstructionComposer.tsx)、[MessageContent.tsx](../../../apps/desktop/src/renderer/src/workbench/MessageContent.tsx)：折叠态预览卡增加顶栏状态条、展开图标提示与顶部渐隐遮罩；精修权限与模型微胶囊控件及模型弹层选中高亮态；折叠态通过 `.visually-hidden` 隐藏冗余的项目底栏条（保持无障碍与 DOM 契约不变，展开态完整展示）；展开态顶栏增加状态点、模型徽章与 `Esc` 键提示，并美化消息操作栏与研究进展卡片。
2. **设置页卡片化重构**：
   - [ProjectNavigation.tsx](../../../apps/desktop/src/renderer/src/workbench/ProjectNavigation.tsx)：重构为居中 `740px` 版心、顶部配置状态概览条、卡片式可展开分节（模型设置、项目权限与备份、归档会话、命名模型配置）、双列表单网格与结构化列表行，移除裸露 `<fieldset>` 边框观感（保持 `<details>` 默认收起与精确 `<summary>` 文本契约）。
3. **文献库信息架构与工具栏收束**：
   - [LibraryTab.tsx](../../../apps/desktop/src/renderer/src/workbench/library/LibraryTab.tsx)、[TrashSection.tsx](../../../apps/desktop/src/renderer/src/workbench/library/TrashSection.tsx)、[CollectionNavigation.tsx](../../../apps/desktop/src/renderer/src/workbench/library/CollectionNavigation.tsx)、[SavedSearchNavigation.tsx](../../../apps/desktop/src/renderer/src/workbench/library/SavedSearchNavigation.tsx)、[library.css](../../../apps/desktop/src/renderer/src/workbench/library/library.css)、[packages/library-ui/src/styles.css](../../../packages/library-ui/src/styles.css)：将顶部原六层堆叠条收束为单行统一工具栏（模式分段切换 + 检索筛选 + 分页 + 图标操作）与单行紧凑辅助条（高级搜索 / 回收站 / 独立笔记 / 独立附件，展开时自动扩展至全宽）；集合导航与保存搜索由框线按钮改为平铺侧栏行，并消除无分页时的空白占位条。
4. **编辑器纸面化与阅读器画布优先**：
   - [packages/editor-ui/src/styles.css](../../../packages/editor-ui/src/styles.css)、[PdfReader.tsx](../../../apps/desktop/src/renderer/src/workbench/PdfReader.tsx)、[DocumentReader.tsx](../../../apps/desktop/src/renderer/src/workbench/DocumentReader.tsx)：清除旧包对工具栏按钮的高权重样式覆写；Markdown 预览与可视编辑落地居中 `780px` 学术纸页卡与三线表排版；PDF 与文档阅读器改为顶部紧凑工具栏 + 左右分栏 `.reader-body`（画布占满纵向高度，共同阅读记录停靠右侧 `248px` 栏，窄容器回落底部）。
5. **程序运行台与研究任务页卡片化分栏**：
   - [ProgramRunsTab.tsx](../../../apps/desktop/src/renderer/src/workbench/programs/ProgramRunsTab.tsx)、[TaskDetail.tsx](../../../apps/desktop/src/renderer/src/workbench/tasks/TaskDetail.tsx)、[TaskPanel.tsx](../../../apps/desktop/src/renderer/src/workbench/tasks/TaskPanel.tsx)、[tasks.css](../../../apps/desktop/src/renderer/src/workbench/tasks/tasks.css)：程序运行台重构为顶部双列运行配置卡 + 环境登记折卡 + 下方左右双栏（运行列表卡 + 详情与日志终端卡）；研究任务页重构为居中 `800px` 卡片布局（主次分明工具栏、衬线概览卡、工作项与角色徽章关联材料卡）。

### 与 `proposal.md` 完成判据对应核对

| 判据 | 状态 | 实证与结论边界 |
| --- | --- | --- |
| 1. `docs/ui-design/` 同步、唯一语义 token、浅深双主题层次与主按钮悬停/跨包 token 修复 | 已达成 | `docs/ui-design/` 与 `apps/desktop/src/renderer/src/styles.css`、四 UI 子包 CSS 均已落地；13 张浅/深双主题实机截图已核对无卡片塌陷与对比度异常。 |
| 2. 折叠态 Agent 面板宽/窄容器防挤压、拖拽边界保护、向上弹层定位 | 已达成 | `workbench.spec.ts` 中拖拽重置与 `960×680` 窄中栏堆叠断言在 Browser 宿主全部通过，`verify-narrow-960-*.png`、`polish-15-dock-picker-dark.png`、`polish-17-overlay-picker-light.png` 已核对。 |
| 3. 克制圆角去胶囊化、四段辅助页签不折行、展开态指令块 | 已达成 | `polish-01~06` 与 `verify-*` 实机截图确认 2/4/6/8px 克制几何、单行底边下划线辅助页签与展开态左缘强调线指令块。 |
| 4. 文献库/编辑器/阅读器/程序运行台/Agent 紧凑密度、图标化与可访问名保留 | 代码已落地（部分真内核 E2E 延后） | 全部组件迁移完成且保留精确 `aria-label`，静态检查/类型/构建全部通过；无内核样例与外壳交互在 Browser 宿主 13/13 通过，重型真内核业务页面 E2E 因 Windows 本机内核冷启动超时未全量跑通（详见下节）。 |
| 5. 格式、架构守卫、类型、构建、定向 UI 测试与实机画面证据 | 按方案 1 收口 | 改动文件 Biome、架构守卫、全仓类型检查、全量构建、四 UI 子包 `dist/` 导出校验、13 条无内核 Browser 回归与 13 张浅/深/窄视口/分屏实机截图均已完成；重型真内核及 Electron 夹具超时限制已如实记录。 |

## 实际验证

环境：Windows 本机，Node 24.15.0、pnpm、Electron（工作区锁定版本）、Playwright（Chromium Headless Shell 已通过 `pnpm setup:ui` 安装）。

### 1. 静态检查、构建与子包产物核验

| 命令 / 操作 | 实际结果 | 备注与边界 |
| --- | --- | --- |
| `pnpm exec biome check <29 个本次改动源码文件>` | **通过**（0 errors，11 warnings） | 曾定位并修复 `packages/agent-ui/src/AgentPanel.tsx` 第 299 行换行格式；全仓 `pnpm lint` 在 Windows 检出环境下会因未改动既有文件（如 `tsconfig.base.json`）的 CRLF 行尾报错，故定向核验本次全部改动文件，不擅自格式化未改动文件。 |
| `pnpm check:architecture` | **通过**（21 modules，450 files，0 findings，0 granted exceptions） | 依赖边界与模块约束无违规。 |
| `pnpm typecheck` | **通过** | 覆盖全部工作区包、桌面端与测试类型检查。 |
| `pnpm build` 及增量复建 `@scholoom/agent-ui`、`@scholoom/desktop` | **通过** | 完整产出各包 `dist/` 与桌面端 `out/main`、`out/preload`、`out/renderer`。 |
| 四 UI 子包（`workbench-shell`、`agent-ui`、`library-ui`、`editor-ui`）打包与 `dist/` 导出核验 | **部分通过（产物完整）** | `editor:pack` 与四包 `dist/` 及导出文件完整性均已核对；仓库既有脚本 `scripts/pack-workspace.mjs` 在 Windows `cmd.exe` 下存在含双引号构建命令转义与 `tar` CRLF 换行兼容问题（非本变更引入）。 |
| `openspec validate migrate-workbench-ui-redesign --strict` | **通过** | `Change 'migrate-workbench-ui-redesign' is valid`，`openspec status` 显示 6/6 工件均为 `done`（`isComplete: true`）。 |

### 2. UI 自动化回归验证

运行条件：清除宿主环境注入的 `NODE_ENV=production`、`ELECTRON_RUN_AS_NODE=1` 及本地代理变量，避免关闭 Vite 开发模式或干扰本地回环通信。

| 套件 / 宿主 | 实际结果 | 说明与结论边界 |
| --- | --- | --- |
| `tests/ui/workbench.spec.ts` 中 13 条无内核样例、折叠/展开、左右拖拽重置、停靠拖拽重置、双分屏、`Ctrl+\` 与 `960×680` 窄中栏防挤压用例（`ui-browser`） | **13 / 13 通过** | 耗时约 10–18s/条，核心外壳几何、防挤压堆叠与键盘分屏行为均通过验证。 |
| 上述 13 条用例（`ui-electron`） | **环境超时未通过** | 排查 `tests/ui/fixture.ts:86-89` 确认 `ui-electron` 夹具在进入测试体前固定以默认 5000ms 窗口等待真实内核 `已连接`，而 Windows 本机 `node apps/kernel/dist/cli.js bootstrap --mode inspect` 单次冷启动约 5.35–5.66s，导致夹具前置断言超时，与本次 UI 改动无关。 |
| 需真实内核/模拟模型执行的 E2E 套件（`statusbar`、`conversation`、`context-bridge`、`library*`、`pdf-reading`、`document-reading`、`reading-records`、`writing-editor*`、`program-runs`、`research-tasks`） | **未全量运行 / 延后** | 诊断实测 `context-bridge` 前端检索、附加、输入与点击发送步骤均正常，但本机内核执行子进程冷启动约 13s 触发内核内部 `execution.initialize.rejected` 超时；经用户确认「方案 1」不再阻塞于本机重型真内核 E2E，留待内核启动性能修复或 CI/Linux 环境复跑。 |

### 3. 实机视觉画面核查证据

全部 13 张实机截图保存在 `openspec/changes/migrate-workbench-ui-redesign/references/verification/`（均经人工逐张打开检视）：

- **日常视口（1440×900）与双主题、弹窗/浮层**：
  - `polish-01-light-default.png`（浅色默认三区与折叠态 dock）
  - `polish-02-light-overlay.png`、`polish-03-dark-overlay.png`（浅/深展开态 Agent Overlay 与用户指令块）
  - `polish-04-narrow-dark.png`（960×700 深色窄视口展开态）
  - `polish-05-collapsed-both.png`（左右双侧栏折叠为 40px 图标轨）
  - `polish-06-empty-light.png`（浅色空态工作台）
  - `polish-14-directory-picker-dark.png`（深色目录选择弹窗）
  - `polish-15-dock-picker-dark.png`、`polish-17-overlay-picker-light.png`（折叠态与展开态模型/推理强度向上弹层）
- **窄中栏防挤压与双分屏专项复核（本次新增采集）**：
  - `verify-narrow-960-light.png`、`verify-narrow-960-dark.png`（`960×680` 浅/深双主题：中栏 `<= 640px` 下折叠态 dock 自动上下堆叠，进展预览与输入器均全宽无挤压，底栏 32px 对齐，辅助页签单行无折行）
  - `verify-split-1080-dark.png`、`verify-split-1080-light.png`（`1080×760` 浅/深双主题：向右拆分后中栏 `<= 640px` 自动转为上下双标签组，且下方折叠态 dock 仍保持清晰堆叠不遮挡）

- **第二轮深度返工真页面实机核查（连接真实本地内核与真实项目/文献数据）**：
  - `rework-01-settings-light.png`、`rework-02-settings-dark.png`、`rework-11-settings-project-light.png`（浅/深双主题设置页卡片化布局、顶部状态徽章、双列模型配置表单与项目信任/备份卡片）
  - `rework-03-library-light.png`、`rework-04-library-dark.png`（浅/深双主题文献库单行统一工具栏、单行辅助抽屉条、平铺集合导航与整洁表头）
  - `rework-05-overlay-dark.png`、`rework-06-overlay-light.png`（浅/深展开态 Agent Overlay 顶栏状态点/模型徽章/`Esc` 徽章与底部居中输入盒）
  - `rework-07-editor-preview-light.png`、`rework-08-editor-preview-dark.png`（真实 `evaluation.md` 居中学术纸页预览与三线表排版，并据此修正深色模式纸页边框令牌）
  - `rework-09-programs-dark.png`、`rework-10-programs-light.png`（浅/深双主题程序运行台顶部双列配置卡、环境登记卡与下方双栏运行/日志区，并据此修正内嵌参数标题对齐）

样本边界：上述 `rework-*` 已连接真实本地内核并覆盖真实项目设置、文献库、Markdown 学术预览、程序运行台与 Agent 双形态画面；`verify-*` 与 `polish-01~05` 覆盖窄视口与双分屏防挤压场景。

## 审查与问题处理

本次变更严格限定在视觉规范、样式 token、布局几何、容器查询与高频按钮图标化范围，不涉及领域协议、内核数据持久化或并发写入，按项目规则完成主 Agent 自查并记录以下实施中发现与修复的问题：

1. **主题令牌构建锚点兼容**：`@scholoom/editor-ui` 构建脚本依赖 `apps/desktop/src/renderer/src/styles.css` 顶部的 `.product-workbench {` 选择器锚点同步令牌；已修正选择器写法确保同步脚本与构建稳定通过。
2. **切主题瞬间闪灰与空分隔缝隙**：首轮实机截图核查发现 `.dock-transcript` 在 `background-color` 上的过渡导致切换主题瞬间短暂闪灰，且空 `.turn-separator` 留有微弱缝隙；已移除背景色过渡并收敛空分隔间距。
3. **跨包既有样式缺陷清理**：在迁移中一并修复 `packages/agent-ui/src/styles.css` 的 `--status-err` / `--action-primary-fg` 命名错配，以及 `packages/library-ui/src/styles.css` 的 `.btn-primary:enabled:hover` 对比度冲突与辅助页签折行覆写。
4. **Biome 格式收尾**：修复 `packages/agent-ui/src/AgentPanel.tsx` 一处多行空值合并换行，确保 29 个本次改动文件 Biome 检查 0 错误。

## 未完成事项与下一步

- **tasks 状态**：`tasks.md` 中 `1.1`–`5.2` 已按用户批准的「方案 1」完成收口并标注验证边界，无待继续执行的阻塞开发项。
- **已知环境限制**：
  1. Windows 本机 `node apps/kernel/dist/cli.js` 冷启动耗时（5.35–5.66s）及子进程初始化耗时（约 13s）超过 Playwright 默认 5000ms 断言窗口与内核初始化阈值，影响 `ui-electron` 夹具及重型真内核 E2E 套件运行；仓库工作树中用户既有的 `apps/kernel/` 未提交调参已原样保留。
  2. `scripts/pack-workspace.mjs` 在 Windows `cmd.exe` 下存在引号转义与 `tar` CRLF 兼容问题，建议后续独立修复。
  3. 文献库、PDF/文档阅读器、编辑器与程序运行台在真实内核业务数据下的端到端视觉与交互，建议用户本地运行 `pnpm --filter @scholoom/desktop dev` 实机体验，或待内核冷启动问题解决 / 在 CI 环境中补跑对应 E2E 套件。
- **交接与归档**：工作区改动保持未提交状态；待你本地启动核验最终视觉效果满意后，可按需运行 OpenSpec 同步与归档流程（`openspec-sync-specs` / `openspec-archive-change`）。
