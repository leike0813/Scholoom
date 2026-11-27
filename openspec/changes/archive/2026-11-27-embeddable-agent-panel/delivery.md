# 实际交付与交接

## 当前状态与成果

Workbench 已通过 `@scholoom/agent-ui` 公开入口装配原会话。公共包提供消息流、紧凑预览、输入器、工具及图进展、宿主成果卡片和局部样式。工作台负责会话选择、布局、焦点、领域成果、显式材料和待核查请求。取消携带会话快照的执行依据，由执行方核对。两种装配沿[设计](design.md)的同一面板接口。

## 实际验证

- 改动前基线为 `55b162e`，Linux x86-64、Node 24.12.0、Playwright 1.63.0、Electron 44.5.1。通过 `pnpm --filter @scholoom/desktop build` 固定产品构建，复用 `report-product/server.mjs` 和双宿主项目，独立配置和端口 5658。Chromium、真实 Electron 共 8 项，收展及焦点、重连草稿、受控回执延迟在两端均通过。两端的长流式样本均在首次正文可见断言的 5 秒窗口超时，已受理消息与取消入口可见，测试未执行到取消断言。日志和 trace 保存于 `/tmp/scholoom-embeddable-baseline.FRgHxtKd`。
- 改动前使用 `playwright.kernel.config.ts` 直接运行 `delegation-components.spec.ts`。三个 Chromium 组件夹具失败，前两项未显示已读取的委派详情，第三项未显示预期的修订文字。夹具没有连接内核或真实 worker。Trace 保存于 `/tmp/scholoom-embeddable-delegation-baseline`。
- 改动后已编译工作台调用方及仓外 React 调用方。使用 `graph-session-view`、`message-artifacts` 和 `context-session` 定向检查原图进展、成果归属及发送保护，8 项通过。日志位于 `/tmp/scholoom-embeddable-projection.log`。
- 委派组件夹具补齐工具记录读取的请求字段，使用与产品相同的 JSX 转换，并通过可观察的删除请求核对模型配置修订。三个 Chromium 用例均通过。日志位于 `/tmp/scholoom-delegation-final.log`。
- `node scripts/pack-agent-ui.mjs <空目录>` 生成 `0.1.0-agent-ui.0` 候选，tarball 包含 JS、声明、CSS 及 AGPL 许可证。外部目录按包名安装，通过 `tsc --noEmit`、`vite build` 以及薄 React 页面用例。生产树仅含界面、协议及其 UI/验证依赖，核对无工作区链接、内核、harness、SQLite、编辑器或 Electron。React 与 React DOM 均通过解析路径确认与宿主共用 19.3.0。候选位于 `/tmp/scholoom-agent-panel-delivered.2sIt08gP/ui`，安装锁、依赖树、日志、截图及结果位于同目录下的 `consumer`。
- 独立执行使用 `/tmp/scholoom-agent-harness-final.1jQ4BoWF/node` 中的 `0.1.0-harness.1`。按[仓外验收入口](../../../tests/fixtures/embeddable-agent-panel/README.md)分别编译前端及受信 Node 宿主。两个宿主都看到部分回复和取消终态，卸载后执行继续，重挂读取完整回复和原草稿。临时断开 SSE 后，可编辑草稿，重连后可发送。双宿主同时核对显式拒绝后可提交新正文、原执行身份及两条持久指令。Electron 用例核对实际 preload 传输。390×750 截图中正文、取消状态及草稿可读，无裁切，宿主输入在浅深主题保持同样外观。日志和截图位于 `/tmp/scholoom-agent-ui-standalone-accept.dN4DGWD1`，Node 侧安装锁和生产依赖树位于 `/tmp/scholoom-agent-ui-node-final.V6PNPfnp`。
- 内核定向验收 `harness-module.spec.ts` 与 `registered-graph.spec.ts` 共 18 项通过，覆盖取消后接续、等待重新进入时拒绝旧依据，以及普通工作台快照省略新增字段。日志位于 `/tmp/scholoom-embeddable-cancel-final.log`。
- DEV 隔离样例用静态 esbuild 夹具加载样例组件和实际 Markdown worker，Chromium 验证空白发送禁用、显式发送、只保留最新一轮和重置。日志位于 `/tmp/scholoom-embeddable-dev-sample-worker.log`。
- `playwright.product.config.ts` 用固定的 Scholoom 生产构建在 Chromium 和真实 Electron 分别运行 12 项。流式输入与取消、追加及按原身份补交、重连、迟到回执、仅批注、收展焦点、真实委派及成果打开已通过。受管 worker 首段及模型请求的等待上限调至 20 秒，流式正文出现后的交互与取消时限沿原用例。归档用例发现输入仍可编辑，恢复原禁用状态后两宿主复跑通过。全量日志分别位于 `/tmp/scholoom-embeddable-browser-final.sr1kNVK3`、`/tmp/scholoom-embeddable-electron-final.0zO4KP9L`，归档复跑位于 `/tmp/scholoom-agent-browser-accept.jQLuG4Ue`、`/tmp/scholoom-agent-electron-accept.WNmw4Oo2`。
- 两宿主的校准图用例均从同一仓外前端构建挂载。各轮使用一个隔离内核及同一会话，工作台显示真实等待，外部页发送回答，两端均看到同一执行结束。持久消息中只出现一条回答，工作台资源标签及独立自有视图都读取了报告中的预期内容。断开外部宿主的内核连接后，尝试打开同一报告有可见错误，两端保留原草稿。第一次用改名模拟错误，报告身份随文件观察发生变化并影响原图交付校验，复跑改用断开外部连接。最终日志和产品／外部页截图位于 `/tmp/scholoom-agent-graph-browser.qhQrheCv`、`/tmp/scholoom-agent-graph-electron.UljWUp37`。
- `pnpm typecheck`、`pnpm check:architecture`、桌面生产构建、OpenSpec 严格校验及改动范围内的 Biome 检查通过。架构守卫检查 16 个模块，零发现。公开协议基线另有 7 项通过，覆盖既有记录和严格输入。日志包括 `/tmp/scholoom-embeddable-typecheck-final.log`、`/tmp/scholoom-embeddable-verified-desktop.log` 和 `/tmp/scholoom-agent-public-contract.log`。

## 审查与问题处理

用户在 apply 中明确批准扩展取消协议并重新打包仓外 harness。新增[执行取消依据](specs/agent-harness/spec.md)，原调用方可继续按会话取消。

独立审查后，运行、等待和交接各使用当前依据。后台续调获取模型配置后复核前一轮和当前活动登记。旧工作台客户端收到原快照结构。受限桥曾在内核重连后漏订阅，已改为重读新页时重新注册 watch。修正仓外报告卡绑定类型、历史页合并、明确拒绝后的待确认状态及同步打开错误。结果核对限定在该会话中已存在的资源身份和保存依据。

## 验证范围

本次运行环境为 Linux x86-64。两个宿主均使用真实 renderer，真实内核／独立 Node harness 和受管 worker。产品模型使用回环协议夹具，独立 worker 使用确定性模型适配。Windows、macOS、跨版本部署和真实科研质量未验收。
