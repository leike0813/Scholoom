# 实际交付与交接

## 当前状态与成果

- `@scholoom/editor/node` 提供 `createEditorService` 和 `createEditorReportService`。Scholoom 接回同一编辑装配、受管命令和报告视图所有权。仓外服务单装已按[完成判据 1](proposal.md#完成判据)运行和独立读取产物。
- `@scholoom/editor-ui` 提供共享文稿及源码、Quarto 可视编辑、实时预览、完整排版、导出和报告视图。桌面入口保留选区、共同输入和阅读记录适配。仓外组合使用已打包工作台外壳、宿主 React 和隔离磁盘，已通过判据 2 的写作路径。
- 报告来源核对、缺提供者与普通 HTML 静态阅读已有执行证据。新受保护安装上，Scholoom 产品和仓外消费者均完成 Chromium、真实 Electron 的报告路径。仓外宿主正常结束，27 条已停止记录的独立关闭复验取得确认。

公开入口和宿主提供项见[开发说明](../../../docs/development.md#科研写作与排版)及[消费夹具](../../../tests/fixtures/standalone-editor-consumption/README.md)。实现沿[装配、条件保存与排版图](design.md)划分宿主和包职责。

## 实际验证

Linux x64，Node 24.12.0，pnpm 11.10.0，Playwright 1.63.0，Electron 44.5.1。安装候选使用 Quarto 1.9.37、配套 Pandoc 3.8.3、Latexmk 4.87、随包 Typst 0.14.2；`editor.tools` 如实报告本机没有可选的 `rsvg-convert`。

| 路径 | 实跑与证据 |
| --- | --- |
| 冻结基线 | `2dabbcb` 的内核测试 31 项通过，冻结产品 Chromium／Electron 共 22 项通过、2 项跳过。构建在 `test-results/editor-baseline-kuwMr0/product`，结果在 `test-results/editor-baseline-{kernel,ui}`。报告基线启动失败，见下节。 |
| 最终候选 | `node scripts/pack-editor.mjs` 生成 Linux x64 `0.1.0-editor.0` 候选，最新清单在 `/var/tmp/scholoom-editor-protected-candidate-2mv43L/candidate.json`。服务及组合分别安装在 `/var/tmp/scholoom-editor-protected-service-oclzGR` 和 `/var/tmp/scholoom-editor-protected-combined-A9Vjhn`。前端单装位于 `/var/tmp/scholoom-editor-releasecheck-ui-utuuB0`，两批 UI tarball SHA-256 相同。各安装保留锁和 `production-tree.json`。服务树省去 React 和 UI，前端树使用宿主 React，省去服务与受管平台。三组均省去桌面产品、文献库、模型和 harness。 |
| 纯 Node 排版 | `SCHOOLOOM_EDITOR_FULL=1 node service.mjs <隔离项目>` 通过。QMD HTML、DOCX、LaTeX PDF、Typst PDF，以及多文件原生 TeX 和原生 Typst 共六项，均独立读取导出内容并核对已保存标记。转 AST 和已保存项目书目可用，RIS 保留长引用键。导出冲突、取消、撤权、失败后旧成果与关闭后重开均通过。作业 ID、依据和工具版本见服务项目内的 `service-evidence.json`。 |
| 前端与资产 | 前端和组合消费夹具的严格 `tsc --noEmit` 及 `vite build` 均通过。tarball 中已核对 PDFium、字体、CSS、独立预览 worker、Quarto JS、固定 Typst、报告资产和许可证。服务携带固定 RIS writer，来源与公开分发条件见[来源说明](../../../packages/editor/third-party/ris-writer/README.md)。 |
| 仓外两种界面宿主 | 最终候选的组合 Playwright 在 Chromium 和真实 Electron 各通过一项。覆盖每宿主不同的同名稿件、源码与可视编辑、共享预览和撤销、条件保存、完整 HTML、独立读取 DOCX 正文、重启后回读、Typst 语法呈现、普通 HTML 静态阅读、无提供者时读取报告源码及诊断、正文读权限撤销。服务关闭返回成功。浅色、深色和 Chromium 540px 窗口证据位于 `test-results/editor-consumer-closure`。 |
| Scholoom 产品 | 两组冻结产品各通过 10 项，Typst Universe 联网用例各跳过 1 项。覆盖书目往返、异步转换、外部变更、新旧草稿、已有 PDF、QMD 双引擎和原生 TeX／Typst。此前失败的共享资源用例已在修复后通过 Chromium／Electron 复验。最终桌面 `electron-vite build` 通过。构建、产品测试和复验日志位于 `/var/tmp/scholoom-editor-workspace-J9dKok/test-results/`，文件名分别以 `editor-final-build`、`editor-product-final` 和 `editor-product-releasecheck` 开头。 |
| Agent 成果 | 冻结 Chromium／Electron 的既有 Agent 成果打开用例各通过。初轮长用例在原配置触及整测期限，隔离副本两端通过。日志以 `editor-product-releasecheck-agent`、`editor-product-agent-duration` 开头。 |
| 刷新与显式接续复验 | 冻结 Chromium 和真实 Electron 均通过执行中刷新、取消后刷新、未知发送待核查及人工补交。运行中的刷新未产生第二次模型请求。长 Agent 成果用例本轮在 Chromium 原配置通过，Electron 原 60 秒期限两次超时，隔离副本仅把整测期限改为 120 秒后通过，产品源码和操作级期限相同。证据在 `~/.cache/scholoom-report-product/settlement-kpgnky` 的 `agent-refresh-9hn7ES`、`agent-result-electron-Vytneb` 及 `agent-result-duration-Yi64pK`。 |
| 受保护报告的产品选择 | `run.mjs <installed.json> selection` 在冻结 Chromium 和 Electron 生成了 `/home/joshua/.cache/scholoom-report-product/run-sXzNe6/results/` 下两份 `selection.json` 及截图。两宿主实测保留 R1 摘录、保留待查看的 R2、整批拒绝超限及未知对象。内核日志显示服务及锁已关闭，外层 runner 收到 SIGTERM 并缺少最终结果文件。 |
| 新安装上的产品选择 | 同一 `selection` 用例在 Chromium 和真实 Electron 均通过，整轮及产品内核正常关闭。保留 R1 选择和共同输入，超限及未知对象均整批拒绝，两个窗口的 RPC 观察均无 `session.send`。证据在 `~/.cache/scholoom-report-product/run-6XmpXp`。 |
| 受保护报告主产品流程 | Chromium 的 `run-1Lb4IR` 与 Electron 的单宿主复验 `run-electron-check-3kFOxv` 均从原文献库取得材料，打开产品报告并启动系统隔离程序。两宿主均在报告就绪前暂停，Chromium 追踪另记录数据通道关闭或对象不可核查。两次均未进入报告对象发送与 Agent 更新阶段。systemd 记录两个报告进程分别运行约 5.6 秒并退出。保留 `/home/joshua/.cache/scholoom-report-product/` 下的 `product.log`、`error-context.md` 与追踪。 |
| 新安装上的产品复验 | `run.mjs <新 installed.json> product` 在冻结 Chromium 和真实 Electron 各通过一项，产品内核均正常退出。两宿主都完成显式发送、实际写回新版、准确重开 R1 并恢复草稿、新会话核查原来源、无草稿自动换版及撤权。两份窗口 RPC 记录都观察到两次 `session.send`，对应测试中的两次显式发送。证据在 `~/.cache/scholoom-report-product/run-6eja0P`，安装与清单兼容证据见[报告收尾](../report-service-settlement/delivery.md)。 |
| 同机冻结基线 | `2dabbcb` 的桌面产物与原冻结副本逐文件一致。用相同的主报告夹具、独立数据目录和同一受保护安装运行 `run-RmFGWR`。Chromium 同样在就绪前暂停，追踪显示同一条数据通道错误，systemd 记录隔离程序运行 5.589 秒后退出。这个失败可在编辑器迁移之前复现。基线 Electron 在同一轮检查到前一内核收尾未确认，未启动测试内核。仅向本轮已核对归属的基线夹具子进程发送终止信号后，最终确认该内核已停止。证据在 `/home/joshua/.cache/scholoom-report-product/run-RmFGWR/`。 |
| 空闲控制连接关闭 | 独立探针通过生产认证连接读取完整库存，约 2.3 秒收到 185 条记录，全部已有停止确认，活动和排队均为 0。探针没有打开报告，关闭 RPC 仍在约 75 秒后返回 `outcomeUnknown`。同时对该次 M 进程的子命令采样，观察到反复执行 `systemctl daemon-reload`。两个服务实例随后退出，监听 socket 仍处于活动状态。证据见 `test-results/editor-report-idle-inventory.log`、`test-results/editor-report-idle-manager-samples.log`，探针保存在 `/var/tmp/scholoom-report-inventory-j72FYX.mjs`。 |
| 仓外受保护报告 | 新安装上两宿主各通过一项，完成文稿编辑、排版、读回，以及报告筛选、选择、换版、原版草稿恢复、关报告和撤权。Chromium 与 Electron 均为关报告及撤权核对对应实例的 `stopConfirmed: true`，专用 Node 宿主整体退出码为 0。新日志和截图在 `~/.cache/scholoom-report-product/settlement-kpgnky`。原安装曾在 Node 宿主结束时超过关闭期限，旧证据见 `test-results/editor-protected-verified-browser-fresh` 和 `test-results/editor-protected-verified-electron`。 |
| 内核与静态检查 | 主回归 103 项通过，覆盖写作、Markdown、受管命令和报告边界，日志为隔离工作区中的 `test-results/editor-releasecheck-kernel.log`。本轮再次通过隔离副本 `pnpm typecheck` 及 `electron-vite build`，日志以 `editor-protected-typecheck` 和 `editor-protected-desktop-build` 开头。改动范围 Biome、`git diff --check`、OpenSpec 严格校验通过。仓库架构检查为 0 发现、0 例外，诊断的 4 条相对导入指向由声明、安装及产品构建覆盖的生成入口。 |

文件、排版及报告来源样本使用隔离磁盘。产品的模型响应由回环 HTTP 夹具控制。未启用 Typst Universe 联网用例，实测平台限 Linux x64。

## 审查与问题处理

- 独立审查核对依赖闭包、命令及报告授权、在途保存和关闭归属。已处理授权等待时关闭、断开后的迟到报告回执、进程停止未知占用恢复、关闭等待在途导出及旧草稿迁移写入失败。相关回归包括 `report-views.spec.ts`、`editor-runtime.spec.ts` 和 `editor-source.spec.ts`。
- 仓外初跑暴露 Markdown worker 对 DOM 的引用和 JSX 样式解析闭包丢失。改用独立打包的 worker 和样式解析入口后，双宿主草稿预览通过。随后修正报告消费夹具漏传配置和实例身份，双宿主均取得无提供者的诊断。
- 冻结产品初跑的 QMD PDF 路由缺少 `isTypstPath` 导入，补回后两种宿主的 QMD PDF 用例均通过。共享资源用例随后发现写入拒绝被误作读权限撤销，现使用资源重新读取的授权结果决定是否隐藏正文，保存失败仍保留草稿及提示。
- 根目录运行架构命令时，pnpm 随命令自动刷新了一项在地依赖。锁文件与隔离副本一致，后续验证在隔离副本运行。
- 用户启动了受保护安装的两个 socket，内核及仓外宿主均完成认证握手。首轮产品验收 `/home/joshua/.cache/scholoom-report-product/run-norECT` 在替换空闲内核时触及 75 秒的关闭 RPC 期限。旧的系统管理进程继续持有原记录锁，下一宿主的启动请求被拒，之后旧服务自行退出。历史报告交付记录了关闭等待已停止实例的串行 OS 后清理，日志未指出本轮每一条清理的耗时。报告系统安装和停止期限沿原契约。见[历史验收](../archive/2026-11-02-add-interactive-research-reports/delivery.md#最终实际验证)。
- 新增回归重现了收尾拒绝后旧客户端仍可调用控制通道的问题。客户端现在在关闭结束时断开该通道，只有已确认的关闭才释放原执行占用，并继续等已受理的读取结束。相关报告控制与视图组通过 25 项，日志为隔离副本的 `test-results/editor-report-close-green.log`。
- 产品报告主路径夹具先启动它实际使用的模型内核，并使用文献库返回的原库身份。仓外夹具保持打开时的报告身份，由公开视图接收版本更新；真实执行的打开和停止断言沿同源操作期限。

## 验证范围

- 真实受保护复验使用独立安装 `/opt/scholoom-report-ce327ed9-8ea5-456b-becc-fafdca688d9d/installed.json`。旧安装的历史记录留在原配置。故障定位与新安装关闭结果见[报告收尾交付记录](../report-service-settlement/delivery.md)。
- 双宿主验收的模型使用回环受控响应。实测范围为 Linux x64，Typst Universe 联网用例未启用。公开发布和其他平台验证留待各自授权与目标环境。任务状态见 [tasks.md](tasks.md)。
