# 实际交付与交接

## 当前状态与成果

`@scholoom/library-ui` 提供 `LibraryView`、窄通道类型及局部样式。Scholoom 经同一入口使用共享分页和虚拟列表、CSL 录入及更正、附件摄取与下载，在右栏只挂载一套当前对象详情。产品适配器提供原窗口草稿键、资源打开、上下文和选装动作。

基础端口按 `@scholoom/protocol/library` 派生，读操作为 status、list、get、batch、attachments、readAttachment，宿主按通道选择 ingest、update、importFiles，并将其库变化转为无载荷刷新通知。转换、阅读、上下文及其余产品动作由产品适配器接回。授权来源为可信宿主绑定的操作范围和 `LiteratureCatalog` 当前库授权。[设计图](design.md#变更总览)

产品草稿存储前缀为 `scholoom.draft.v1:`，现行范围由 `dataDirectory|workbenchInstanceId|library|libraryId` 组成，后接 `metadata|sourceId`、`error|sourceId`、`import` 等。旧草稿读取入口显式检查 `dataDirectory|library|metadata|sourceId` 和 `dataDirectory|library|import`。

### 完成判据

1. **仓外安装和重启通过。** Chromium 与真实 Electron 挂载同一候选包，经真实库录入并更正 CSL 题录、挂接托管附件。重启后查回原库中的题录、修订、批次和附件版本，下载的 400,000 字节与输入一致。组合安装的生产树排除了桌面、工作台外壳、编辑器、Agent 和正文解析引擎。
2. **并发更正和授权通过。** 两个视图从同一修订编辑，后提交者收到冲突并保留自己的草稿。只读视图可查询，直接调用写入和授权均被拒绝。首片后撤权时，旧选择触发的在途下载中止，两宿主均未交付附件文件。
3. **纯 Node 消费与 Scholoom 双宿主接入通过。** 原 Node 烟测在仓外独立安装后通过。产品定向回归确认同一套题录与附件交互接回原位置，覆盖窗口草稿、右栏详情、实际正文打开、全文材料附加和会话上下文。

[Proposal 完成判据](proposal.md#完成判据)

## 实际验证

验证使用 Linux x64、Node 24.12.0、pnpm 11.10.0、React 19.3.0、Chromium 153.0.8010.12、Electron 44.5.1。下列证据保存在本机 `/home/joshua/.cache/scholoom-embeddable-library-ui.84GH78/`。

- 内核构建后，Playwright 运行 `library-basic-operations`、`catalog-metadata`、`catalog-selection`、`literature-catalog` 用例，共 19 项通过。修订竞争、原记录字段保护、只读和原基础写入范围拒绝越界、库撤权均走真实 broker 与隔离 SQLite。原 `standalone-library-consumer` 在仓外安装候选后通过烟测。证据见 `library-kernel-proof.log` 和 `node-consumer/` 中的锁、生产树及 `evidence/smoke-evidence.json`。
- `node scripts/pack-library-ui.mjs <空目录>` 构建版本为 `0.1.0-library-ui.0` 的协议、平台、broker、库和界面包。实际候选、构建源码及校验和在证据根的 `candidate-delivery/`，配套四个服务归档与原夹具安装的归档字节一致。在 `final-ui-consumer/` 和 `final-combined-consumer/` 运行外部安装、`tsc --noEmit`、`vite build`，保留锁、生产依赖树及预检结果。Node 树无 React，renderer 树无 Node 文献库或原生 SQLite，组合树排除完整产品和正文解析引擎。包归档检查覆盖根入口、样式和类型导出。
- 仓外组合夹具使用 `tests/fixtures/standalone-library-ui/playwright.config.ts`，Chromium 和真实 Electron 各 7 项通过。浏览器通过本地同源 HTTP 及 SSE，Electron 通过受限 preload IPC 到同一真实 broker 和 SQLite。使用每例独立库、Electron profile 和 400,000 字节已知附件。重启后经页面查找和实下载，核对库、题录、修订、摄取批次、附件和材料版本。两个视图分别保留草稿，后提交者得到冲突。只读范围内直接调用写入和授权均被拒，文件来源限定到样例目录。测试运行器在首片后撤销实际库读授权，两宿主都收到下载中止提示且没有下载交付。卸载后订阅归零，挂载和选择只发起当前页和对象需要的基础请求。日志、JSON、原库和下载样本在 `browser-proof*` 与 `electron-proof*`。

- 冻结基线 `16392549096eb5311c5176d4f473e1b4abf5cd91` 先运行 `pnpm build:shared` 和桌面生产构建，再用静态承载和隔离配置运行 `tests/ui/library.spec.ts`、`tests/ui/attachments.spec.ts` 的三条双宿主场景。附件摄取、分页、右栏、原字节下载、窗口草稿、更正和迟到冲突共 4 项通过。类型化题录场景在两宿主均因列表被输入区遮挡而失败，修正布局后在最终定向回归通过。配置、日志和 trace 见 `ui.config.mts`、`baseline.log`、`baseline.json` 和 `baseline-results/`。
- 冻结构建通过隔离的 Playwright 双宿主定向回归，共 18 项。题录更正、滚动和键盘选择、跨窗口草稿、附件分页、下载及迟到回执 10 项通过，见 `product-delivery.config.mts` 与 `product-delivery.{log,json}`。上下文、CSL 和会话工具 6 项通过，模型边界使用受控本地 HTTP，见 `context-proof.{log,json}`。全文、实际打开 HTML 正文、材料附加和会话草稿 2 项通过，见 `fulltext-cold.{log,json}`。检查浅色、深色及 960 × 700 视口，截图见 `fulltext-cold-results/`。
- `pnpm -r typecheck`、工具配置的 `tsc --noEmit`、`pnpm check:architecture`、`openspec validate embeddable-library-ui --strict` 和 `git diff --check` 通过。架构守卫检查 19 个模块和 436 个文件，报告 0 项违规。Biome 检查 49 个文件，报告迁入虚拟列表的 4 条非空断言警告。证据见 `recursive-typecheck-proof.log`、`tools-types-proof.log`、`architecture-proof.log`、`spec-proof.log`、`biome-proof.log`。

## 审查与问题处理

独立复核指出未编辑标签的往返转换、保存与丢弃确认竞态、旧通道触发刷新、撤权后反馈随详情消失四处风险。实现保留原标签数组，使保存与丢弃互斥，刷新按通道及挂载归属，下载停止反馈留在同一库容器。题录与附件仍通过原领域授权和修订检查。

中间宽组选例失败保留在 `product.log`、`product-final.log`、`product-release.log`。全文断言按新增样本判断可读数量，并在协议等待范围内等待冷启动加载结束。交付以最终三组冻结构建结果为准。

## 验证边界

EPUB 与 HTML 阅读器撤权后恢复正文的 4 项失败可在原版本双宿主复现，见 `baseline-probe.log`。本次通过的阅读路径涵盖经文献库打开实际 HTML 正文及附加材料。

仓外验收与产品回归覆盖 Linux x64。其他平台和公开分发未验证，候选包保存在本机。
