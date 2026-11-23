# 实际交付与交接

## 当前状态与成果

基础 Node 入口提供同源题录、摄取批次、附件登记与原字节读取操作。宿主可分别绑定只读、读写和授权管理范围。Scholoom 人工入口复用同一提供者，并注入格式转换、Agent 批次授权检查与可选解析器。库继续使用同一数据目录、授权记录、迁移历史和全文索引。实际模块装配与[实现设计](design.md#变更总览)一致。基础候选的构建、包边界和使用方式见[开发说明](../../../docs/development.md#独立-node-宿主接入)。

首批候选包含 `@scholoom/library`、`@scholoom/broker`、`@scholoom/platform`、`@scholoom/protocol`，版本统一为 `0.1.0`。候选已配置 npm 公开发布，并在仓外通过 tarball 安装、写读和迁移。实际发布与从 npm 匿名安装待验收。

## 实际验证

| 验证 | 环境与结果 |
| --- | --- |
| 架构、类型和 OpenSpec | Linux x64，Node 24.12.0、pnpm 11.10.0。运行 `pnpm check:architecture`、`pnpm typecheck`、`openspec validate standalone-library-consumption --strict`。架构守卫检查 15 个模块和 368 个文件，零发现。仓外用 TypeScript 7.0.2 编译从候选入口导入的 provider 与类型。 |
| 内核 | `pnpm test:kernel` 定向 22 个文件，初轮 103 通过、4 失败、1 跳过。全文重开夹具显式注入解析器后通过复测。三个 Agent 执行用例在串行复测及 `4f8599e` 基线隔离副本中同样超过 5 秒断言窗口。领域的题录、原字节、项目撤权、PDF／文档执行、全文索引和 SQLite 迁移用例通过。科研运行时一项因缺少 `SCHOOLOOM_LITERATURE_PYTHON` 跳过。 |
| 双宿主 | `pnpm test:ui` 使用静态产品构建与真实内核，在 Chromium 和 Electron 分别验证附件摄取／下载、格式导入／错误显示、全文搜索、PDF 和 HTML 阅读。全文章节断言在原 5 秒窗口超时，基线 Chromium 同样超时。独立 profile 及 15 秒 UI 断言窗口下双宿主均通过。旧题录整合用例在管理区覆盖题录行时超时，基线 Chromium 复现。 |
| 清洁打包 | 设置 `SCHOOLOOM_LIBRARY_SOURCE_URL` 的合成地址后运行 `pnpm library:pack <空目录>`。核对四份 tarball 的统一版本、npm registry、公开可见性、README 源码链接、入口及类型、AGPL 许可、迁移 journal 和 13 份 SQL，以及平台原生程序的执行位。预检清单位于 `/home/joshua/.cache/scholoom-library-public-check.FpG6kY6G/candidate.json`。 |
| 仓外安装与迁移 | 以四份 tarball override 在新目录和空 pnpm store 安装，`pnpm list --depth Infinity --prod --json` 与锁文件核对包来源。加载了独立安装的 `better-sqlite3@12.11.1` 原生绑定（ABI 137，SQLite 3.53.2）。新库 700,000 字节及 v12 旧库 600,000 字节逐片读回并比对原内容。v12→v13 保留题录、附件和材料版本身份、授权、批次及升级前备份。迁移失败现场保留，v14 按 `unavailable` 拒绝。 |

开发证据保留在以下隔离目录。

- 内核及串行复测为 `/home/joshua/.cache/scholoom-library-kernel.gYbzzCYh`、`/home/joshua/.cache/scholoom-library-kernel-retry.gj0qJLZM`。基线对照为 `/home/joshua/.cache/scholoom-library-baseline.f8UEW0pE`。
- UI 首轮为 `/home/joshua/.cache/scholoom-library-ui.sBSg3gp5`。独立复验为 `/home/joshua/.cache/scholoom-library-product.dLVuXbfH`，基线为 `/home/joshua/.cache/scholoom-library-ui-baseline.yxtaRzn3` 及 `/home/joshua/.cache/scholoom-library-ui-baseline.eRzVKY35`。
- 仓外安装树、锁文件及合成资料位于 `/home/joshua/.cache/scholoom-library-consumer.KWK6DZVy`，最终夹具结果在 `evidence-final/smoke-evidence.json`。
- npm 公开元数据的四份 tarball 在 `/home/joshua/.cache/scholoom-npm-consumer-check.hYAVLVvi` 重跑仓外预检，保存实际安装树及 `evidence/smoke-evidence.json`。

## 审查与问题处理

独立审查核对了基础／管理操作注册、Agent 原身份和摄取时的授权闭包、无解析组合的索引维护及升级前保护。首批实验发现 pnpm 打包把平台原生程序归一为 0644，改用 npm 打包后独立复核了最终 tarball，仓外安装也保留了执行位。候选从空目录重建，归档 protocol 含实际使用的 `./material` 入口，库包无遗留迁移。HTML 双宿主夹具使用已返回的原库身份构造材料引用，沿用共同引用校验。

## 未完成事项与下一步

[任务进度](tasks.md)保留实际发布、匿名安装和最终交付。用户已确认首批包公开。待准备可匿名下载的对应源码、具备 `@scholoom` 发布权限的 npm 身份和实际上传授权。以真实源码地址重新打包后发布同一版本，并在仓外空目录匿名按版本安装，复跑同一消费夹具。首次发布沿 v12 合成库验证，后续使用实际上一发布版生成样本。

当前实测范围为 Linux x64、glibc 和 Node 24。其余平台的候选构建及原生绑定需要目标环境验证。最终交付记录随 npm 发布验收补齐。
