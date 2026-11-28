# 实际交付与交接

## 当前状态与成果

写作视图通过 `chooseCitation` 接入正式库引文，在 CodeMirror 或 Quarto 可视编辑历史中保留一次撤销。文献视图通过 `onOpenAttachment` 打开原件，可信端由 `AttachmentResourceAccess` 核查原库、版本和读权限。产品与仓外组合宿主复用这两个入口。任务进度、实际接线和宿主装配方式见 [tasks.md](tasks.md)、[设计总览](design.md#变更总览)和[开发说明](../../../docs/development.md#共同资源打开)。

## 实际验证

- Linux x64，Node 24.12.0，pnpm 11.10.0，Electron 44.5.1。冻结基线使用隔离数据目录和现有静态承载。Chromium 与 Electron 的项目书目引文、资源打开及引文键回执各通过，合计 6 项。引用输出场景在两个宿主均完成引文生成、下载和书目检查，随后因主题断言读取 `html` 而失败。修正定位后在同一冻结产物复跑，两个宿主均通过完整引用输出场景，见 `baseline-theme.log`。
- `library-records`、`library-basic-operations`、`library-standalone-attachments`、`resource-access` 共 24 项通过，覆盖实际内核、原库身份、历史缺项、恢复副本、材料变化、撤权和分片。扩充的独立只读 broker 场景复验通过，覆盖正式键、记录修订、换库及撤权。
- 同批 `0.1.0-library-editor.0` tarball 的三种仓外安装均通过类型检查及 Vite 生产构建，各目录保留 `pnpm-lock.yaml` 与 `production-tree.json`。仅文献宿主通过 14 项，独立编辑器通过 2 项，组合通过 6 项。Chromium 和 Electron 分别经现有 HTTP／SSE 与受限 IPC 使用真实 SQLite 和磁盘稿件。组合核对 Markdown、QMD、LaTeX、Typst 的正文标记、可视 QMD、一次撤销、显式保存及原书目，核对过期、无键、不安全键、Typst 块注释和换稿后的迟到选择。原件换版时只报告原引用失效，撤权后收到预先读出的旧响应也保持隐藏。结果见 `final-library-only-tests.log`、`final-editor-only-tests.log`、`final-combined-tests.log`。
- 产品使用 `pnpm --filter @scholoom/desktop build` 生成的冻结产物，经现有静态承载分别运行 Chromium 和 Electron。两端均从产品入口插入正式引文、撤销、显式保存、打开原件并回到草稿，且在 PDF 响应挂起时撤销授权并验证迟到响应未显示。普通资源打开、PDF 批注后保页、共读记录、项目书目、库引用输出及会话上下文均通过。用例按宿主合计 18 项通过，其中 EPUB 生命周期由修正后的用例复验。证据见 `delivery-product-ui-*.log`、`delivery-regression-ui-*.log` 和 `current-lifecycle-corrected.log`。另实看浅色及 1040×720 深色引文选择器，见 `final-visual-results/`。
- 检查命令包括六个受影响包的 `typecheck`、`pnpm exec tsc --noEmit -p tsconfig.tools.json`、`pnpm check:architecture`、变更文件的 `pnpm exec biome check`、`openspec validate library-editor-integration --strict` 及 `git diff --check`。架构检查报告 0 项违规，并提示四处由构建解析的既有相对导入。验证日志、JSON、截图和失败 trace 位于 `/home/joshua/.cache/scholoom-library-editor.WZGG5U/`。

## 审查与问题处理

独立审查核对了正式键权威、编辑目标与附件授权。选键绑定原回调并在重读后复核库修订，可视编辑在开始转换前登记选择取消，Typst 编辑器识别块注释。产品先前重建查看器时，PDF 翻页和正文／阅读记录回归出现状态丢失。现保留查看器实例，收到库变更通知时遮住内容，确认撤权时停用读取。日志保留基线主题断言、同名测试项目和题录精确匹配的首次失败。

原 EPUB 生命周期用例在冻结基线与当前产物都失败。用例依赖五秒内完成首读，并假定关闭右组阅读器后左组会自动切回原件。调整为允许十五秒完成正文读取，拆分后明确激活左组原件，等两个阅读器都有正文再挂起右组搜索。相同测试在基线和当前产物的 Chromium 与 Electron 各通过一次，验证关闭时发出请求取消、左组仍可搜索以及重开后能取回阅读记录。原失败与复验分别见 `baseline-lifecycle-{browser,electron}.log`、`current-lifecycle-{browser,electron}.log`、`baseline-lifecycle-corrected.log` 和 `current-lifecycle-corrected.log`。

## 验证范围

产品与仓外组合均达到 proposal 判据。实机验证限 Linux x64 的 Chromium 和 Electron。
