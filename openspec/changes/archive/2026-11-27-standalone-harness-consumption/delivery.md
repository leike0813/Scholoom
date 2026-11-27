# 实际交付与交接

## 当前状态与成果

终端与草稿宿主从同批 `0.1.0-harness.0` 候选在两个仓外空目录安装。终端通过配套适配和回环模型搜索、读取合成材料，写出与预期正文一致的 `summary.md`。草稿宿主用自有适配实际收到未保存标记，磁盘旧稿字节保持原样。仓外实跑还核对了两套工具清单、伪造文件调用、请求预算、取消后的新消息接续，以及 SDK 对长工具结果的私有转存。候选入口见 [消费夹具](../../../tests/fixtures/standalone-harness-consumer/README.md)。

`@scholoom/harness/node` 的 `createHarness` 复用会话及受管执行循环。独立模式拥有 SQLite 初始化、工作域绑定和状态目录写入锁。内核沿同一入口装配原项目容器，由内核绑定科研提示、领域工具、静态模型适配和已注册的图。基线 `0fb36b2` 生成的会话经改动后的产品入口重开，原会话、指令、运行、两条工具收据、checkpoint 和结果文件均可核对。重交原指令返回原回执，发送新指令产生下一次执行。实际接线与设计总览的三条路径一致。 [设计](design.md) · [开发说明](../../../docs/development.md#独立-agent-会话)

## 实际验证

环境为 Linux x64、glibc 2.43、Node 24.12.0、Node ABI 137、pnpm 11.10.0。两套仓外安装均实际加载 SQLite 3.53.2 原生绑定，worker PID 和实例身份取自受管进程启动后的诊断事件。终端生产树包含 harness、broker、platform、protocol 和 models，草稿宿主的 Scholoom 依赖由前四个包组成。

| 检查 | 结果与证据 |
| --- | --- |
| 架构、类型与静态契约 | `pnpm check:architecture` 为 0 项问题。`pnpm typecheck`、修改后的包与测试工具 TypeScript 检查、Biome、契约生成器自检与 `git diff --check` 通过 |
| 会话、目录、契约、模型与执行隔离 | Playwright 复验 72 项通过，见 `/tmp/scholoom-harness-review-isolated.log`。最终变更复验另覆盖目录别名、重定向阻断、队列过期、压缩和输出转存，共 10 项通过，见 `/tmp/scholoom-harness-final-fixes.log` |
| 图、委派、领域工具和恢复 | 产品用例 61 项首次复验通过。两项委派用例隔离复验通过，见 `/tmp/scholoom-harness-review-product.log` 和 `/tmp/scholoom-harness-review-delegation-retry.log`。图覆盖普通 Agent 切换、真实 checkpoint 续做、模型准入、等待、取消与撤权 |
| CLI 和已受理效果 | 实际 CLI 与 Zotero 回执授权 2 项通过。取消与已受理保存竞争、未知创建核查等 5 项通过，见 `/tmp/scholoom-harness-review-cli.log` 和 `/tmp/scholoom-harness-review-effects.log` |
| 旧版实体 | 改动前样本及改动后的核对结果分别见 `/tmp/scholoom-harness-baseline.ZWwp9ee7/baseline.json` 和 `verified.json` |
| 清洁打包 | `node scripts/pack-harness.mjs <空目录>` 生成 5 个带许可证的候选包，检查 JS、类型、worker、SQLite 初始化资源和原生 helper。最终候选在 `/tmp/scholoom-harness-release.jGYBxdDV`。文献库打包回归生成原有四包，见 `/tmp/scholoom-library-recheck.Aqefa3d0/candidate.json` |
| 仓外固定安装 | 使用 tarball overrides、`pnpm install --offline`、`pnpm list --depth Infinity --prod --json`、`tsc` 和 `node dist/{terminal,draft}.mjs evidence`。终端的锁、生产依赖树和证据在 `/tmp/scholoom-terminal-consumer.ZLA9AX`，草稿宿主在 `/tmp/scholoom-draft-consumer.1kuPyT`。各自的 `evidence/installation.json` 记录原生版本、已安装的 Scholoom 包及实际 worker |

模型侧使用回环 Anthropic 协议替身和自有合成适配。实际运行 Node 子进程、IPC、SQLite、模型准入、检查点及目录写入。首次并行批次在冷启动时遇到测试轮询超时，复验配置延长等待。两个固定等待的委派用例仅调整测试时限，保留原行为断言。较宽范围试跑中的三项静态浏览器组件用例仍失败。抽取基线 UI 源码的对照也未通过，失败阶段有差别，原因未确定，浏览器结果单独保留在 `/tmp/scholoom-harness-browser-recheck.log` 和 `/tmp/scholoom-harness-baseline-ui.log`。

## 审查与问题处理

两轮独立只读审查核对了文件范围、模型准入和端点、旧会话偏好、恢复和安装。普通目录工具只调用所选文件后端，框架的历史及长工具结果走单独的私有传输。过期模型申请退出队列，授予名额和计入预算前按绝对截止时间复核。配套适配要求显式端点，阻断 HTTP 重定向。提交新模型偏好执行严格校验，旧会话读取保留原行为。

目录保存按目标路径串行，使用读取依据复核和完整临时文件发布。已固定父目录身份，新建使用不覆盖的链接操作。其他进程的外部写入窗口沿已确认的存储模型处理，文件监听不提供外部互斥。 [存储模型 #13](../../../.scratch/scholoom-foundations/issues/13-storage-and-change-model.md#answer)

首次运行 pnpm 构建命令触发了工作区自动依赖刷新。已撤回无关锁文件差异，后续禁用运行前自动安装。工作区锁文件仅移除了本变更解除的 harness 到 models 引用。

## 未完成事项与下一步

交付范围为本地候选及实测 Linux 环境。候选 platform 声明 Linux x64 和 glibc，原生 helper 包含 `GLIBC_2.38` 链接符号。最低 glibc 版本、macOS、Windows、真实供应商和科研效果尚待对应环境验证。公开发布另行授权。
