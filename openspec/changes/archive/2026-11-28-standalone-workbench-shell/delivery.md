# 实际交付与交接

## 当前状态与成果

`@scholoom/workbench-shell` 提供受控双标签组、标签动作、可选侧栏和停靠区、实例主题与状态栏。宿主提供内容、稳定视图身份、文档存取和离开视图时的草稿同步。桌面端通过公开入口装配原有导航、文件视图和 Agent 面板，保留项目布局、共同材料、旧资源引用和原草稿存储。

仓外候选已安装并完成双宿主验收。产品最终回归使用同一份冻结输出，两个宿主使用隔离配置。布局、文档和宿主分工见[设计](design.md)，实际进度见[任务](tasks.md)。

## 实际验证

- 环境为 Linux x86_64、Node 24.12.0、pnpm 11.10.0、Playwright 1.63.0、Chromium 153.0.8010.12、Electron 44.5.1。图形用例在 Xvfb 下运行，静态服务器只提供冻结构建。
- 基线 `d7d9a0a` 的状态栏和标签相关内核用例通过 13 项。冻结产品 Chromium 和 Electron 通过 14/16 项，两个宿主在跨项目文件和草稿检查后，等待受控模型的首个请求超过原 5 秒阈值。另从原源码单独构建 `ui-foundation` DEV 样例，Chromium 和 Electron 均确认拆分和关空组可用，右组无显式合并入口；样例无内核。迁入样本为带项目、路径和文件身份的旧文件引用、缺库身份的旧附件引用，以及两个真实项目里内容不同的 `note.md`。[基线结果](../../../test-results/workbench-shell-baseline-kWtd49/results.json)
- `node scripts/pack-workbench-shell.mjs <候选目录>` 生成 `0.1.0-workbench-shell.0`，tarball 含 JS、类型声明、CSS 和 AGPL-3.0-only 许可证。仓外空目录运行 `node tests/fixtures/standalone-workbench-shell/prepare.mjs <候选目录> <消费目录>`，按包名从 tarball 安装，类型检查和 Vite 生产构建通过。生产树为外壳、React 19.3.0、React DOM 19.3.0 和 scheduler 0.28.0。安装路径属于仓外目录，清单和 CSS 无工作区链接、源码别名或外部产品样式依赖。[候选记录](../../../test-results/workbench-shell-candidate-BHH4D3/candidate.json) · [锁文件](../../../test-results/workbench-shell-candidate-BHH4D3/pnpm-lock.yaml) · [生产依赖树](../../../test-results/workbench-shell-candidate-BHH4D3/production-tree.json)
- 仓外 `playwright.config.ts` 在同一生产 renderer 上通过 10 项，Chromium 和 Electron 各 5 项。宿主提供原稿和保存回读，同稿编辑和预览共用一个文档。另验失败后保留输入、上下文更换后旧回执和焦点归属、同页两实例快捷键和状态栏、卸载及浅深主题。窄容器核对单组与折叠控件，双组在宽容器核对。[结果与截图](../../../test-results/workbench-shell-candidate-BHH4D3/integration/)
- 迁移后的标签与状态栏内核用例通过 13 项。首次产品回归通过 16/18，两个宿主都打开了真实 Agent 成果，当时源码编辑器覆盖了面板退回的焦点。实现调整后，打开成果沿面板的焦点归还约定，目录树打开文件保留编辑器原有行为。[首次冻结结果](../../../test-results/workbench-shell-product-zYTPDq/results.json)
- `electron-vite build` 生成冻结工作台，用 `tests/fixtures/standalone-workbench-shell/playwright.product.config.ts` 在两个宿主各通过 11 项。项目文件、文献权限、草稿、会话和实际委派由隔离内核处理，模型 HTTP 使用受控响应。文件保存失败由 RPC 闸门注入，迟到保存回执来自真实写入并由闸门暂扣。检查了打开、并排预览、关闭左组后再次拆分、跨项目文件与草稿、成果打开、通知和面板焦点、状态栏及真实选区。跨项目旧用例的模型启动及执行完成等待调至 20 秒，保留原行为断言。[Chromium 结果](../../../test-results/workbench-shell-verified-ui-browser-VAFj49/results.json) · [Electron 结果](../../../test-results/workbench-shell-verified-ui-electron-9Rx4Se/results.json)
- 键盘切换的焦点修正单独冻结构建，两个宿主各复跑 3 项文件、选区和委派成果用例。真实源码加载后，方向键选中的标签仍保有焦点，打开成果后焦点回到 Agent 展开按钮。独立构建的 DEV 样例在 Chromium 和 Electron 复核了显式合并、键盘拆分及关闭空组。[Chromium 补验](../../../test-results/workbench-shell-keyboard-dmOHCL/ui-browser/results.json) · [Electron 补验](../../../test-results/workbench-shell-keyboard-dmOHCL/ui-electron/results.json) · [样例截图](../../../test-results/workbench-shell-keyboard-dmOHCL/sample/)
- `pnpm typecheck`、`pnpm check:architecture`、`openspec validate standalone-workbench-shell --strict`、改动范围 Biome 和 `git diff --check` 通过。状态栏验证中的一次 pnpm 子进程自动更新了本机安装状态。仓库锁文件恢复到原有第三方版本，只增加工作区包接线。后续根检查关闭自动安装，pnpm 仍报告本地安装状态与锁文件不一致。[类型检查日志](../../../test-results/workbench-shell-typecheck.log)

## 审查与问题处理

独立审查核对了依赖和异步提交条件。桌面视图现使用稳定标签 ID 登记编辑器位置、选区和任务贡献。布局动作在离开原渲染位置前顺序等待宿主回调，每次等待后检查操作及工作上下文；换组会重新挂载视图，移动中的活动视图也同步原草稿。产品编辑与预览仍使用同一文档键。拒绝和迟到回执的仓外用例覆盖提交边界，产品回归核对两份同名文件各自的磁盘内容及草稿。

## 未完成事项与下一步

仓外夹具保存到宿主内存，本次关闭重开在同一应用实例完成。验证范围为 Linux，本轮为本地候选验证。
