# 实际交付与交接

## 当前状态与成果

基础 Node 入口提供同源题录、摄取批次、附件登记与原字节读取操作。宿主可分别绑定只读、读写和授权管理范围。Scholoom 人工入口复用同一提供者，并注入格式转换、Agent 批次授权检查与可选解析器。库继续使用同一数据目录、授权记录、迁移历史和全文索引。实际模块装配与[实现设计](design.md#变更总览)一致。基础候选的构建、包边界和使用方式见[开发说明](../../../docs/development.md#独立-node-宿主接入)。

首批四个包均已在 `registry.npmjs.org` 公开发布为 `0.1.0`。仓外消费者已按精确版本匿名安装并通过写读、重开和迁移验证。 [library](https://www.npmjs.com/package/@scholoom/library/v/0.1.0) · [broker](https://www.npmjs.com/package/@scholoom/broker/v/0.1.0) · [platform](https://www.npmjs.com/package/@scholoom/platform/v/0.1.0) · [protocol](https://www.npmjs.com/package/@scholoom/protocol/v/0.1.0)

## 实际验证

| 验证 | 环境与结果 |
| --- | --- |
| 架构、类型和 OpenSpec | Linux x64，Node 24.12.0、pnpm 11.10.0。运行 `pnpm check:architecture`、`pnpm typecheck`、`openspec validate standalone-library-consumption --strict`。架构守卫检查 15 个模块和 368 个文件，零发现。仓外用 TypeScript 7.0.2 编译从候选入口导入的 provider 与类型。 |
| 内核 | `pnpm test:kernel` 定向 22 个文件，初轮 103 通过、4 失败、1 跳过。全文重开夹具显式注入解析器后通过复测。三个 Agent 执行用例在串行复测及 `4f8599e` 基线隔离副本中同样超过 5 秒断言窗口。领域的题录、原字节、项目撤权、PDF／文档执行、全文索引和 SQLite 迁移用例通过。科研运行时一项因缺少 `SCHOOLOOM_LITERATURE_PYTHON` 跳过。 |
| 双宿主 | `pnpm test:ui` 使用静态产品构建与真实内核，在 Chromium 和 Electron 分别验证附件摄取／下载、格式导入／错误显示、全文搜索、PDF 和 HTML 阅读。全文章节断言在原 5 秒窗口超时，基线 Chromium 同样超时。独立 profile 及 15 秒 UI 断言窗口下双宿主均通过。旧题录整合用例在管理区覆盖题录行时超时，基线 Chromium 复现。 |
| 清洁打包 | 设置 `SCHOOLOOM_LIBRARY_SOURCE_URL` 的合成地址后运行 `pnpm library:pack <空目录>`。核对四份 tarball 的统一版本、npm registry、公开可见性、README 源码链接、入口及类型、AGPL 许可、迁移 journal 和 13 份 SQL，以及平台原生程序的执行位。预检清单位于 `/home/joshua/.cache/scholoom-library-public-check.FpG6kY6G/candidate.json`。 |
| 仓外安装与迁移 | 以四份 tarball override 在新目录和空 pnpm store 安装，`pnpm list --depth Infinity --prod --json` 与锁文件核对包来源。加载了独立安装的 `better-sqlite3@12.11.1` 原生绑定（ABI 137，SQLite 3.53.2）。新库 700,000 字节及 v12 旧库 600,000 字节逐片读回并比对原内容。v12→v13 保留题录、附件和材料版本身份、授权、批次及升级前备份。迁移失败现场保留，v14 按 `unavailable` 拒绝。 |
| npm 公开发布 | 使用 npm CLI 11.21.3 对固定候选运行 `npm stage publish <tarball> --access public --registry=https://registry.npmjs.org/ --ignore-scripts`。暂存记录的版本、可见性和 SHA-1 均与候选相符，组织维护者完成网页审批。匿名读取四份发布元数据和实际下载包，SHA-512 均与正式候选一致。 |
| npm 匿名安装 | 在仓外空目录、空 store 和无 npm 凭据环境运行 `pnpm install --store-dir <独立目录>`。包来源为 npm 公共 registry。用 `pnpm list --depth Infinity --prod --json` 和锁文件核对 51 个生产依赖及四个 `@scholoom` 包的版本与完整性。安装树无工作区链接、内核、Agent、桌面 UI、编辑器或正文解析引擎。pnpm 11 对四个刚发布的精确版本生成了 `minimumReleaseAgeExclude`。`platform` 包随附的四个程序均保留 0755 执行位。 |
| 正式消费夹具 | Linux x64、glibc 2.43、Node 24.12.0（ABI 137）、pnpm 11.10.0。运行 `node smoke.mjs <证据目录>`，加载 `better-sqlite3@12.11.1` 的 SQLite 3.53.2。公开入口验证只读与撤权、题录和附件摄取、批次确认及关闭重开。新库附件 700,000 字节和 v12 旧库附件 600,000 字节均逐字节匹配。v12→v13 保留身份、授权、批次及升级前备份。迁移失败数据保留，v14 按 `unavailable` 拒绝。 |

开发证据保留在以下隔离目录。

- 内核及串行复测为 `/home/joshua/.cache/scholoom-library-kernel.gYbzzCYh`、`/home/joshua/.cache/scholoom-library-kernel-retry.gj0qJLZM`。基线对照为 `/home/joshua/.cache/scholoom-library-baseline.f8UEW0pE`。
- UI 首轮为 `/home/joshua/.cache/scholoom-library-ui.sBSg3gp5`。独立复验为 `/home/joshua/.cache/scholoom-library-product.dLVuXbfH`，基线为 `/home/joshua/.cache/scholoom-library-ui-baseline.yxtaRzn3` 及 `/home/joshua/.cache/scholoom-library-ui-baseline.eRzVKY35`。
- 仓外安装树、锁文件及合成资料位于 `/home/joshua/.cache/scholoom-library-consumer.KWK6DZVy`，最终夹具结果在 `evidence-final/smoke-evidence.json`。
- npm 公开元数据的四份 tarball 在 `/home/joshua/.cache/scholoom-npm-consumer-check.hYAVLVvi` 重跑仓外预检，保存实际安装树及 `evidence/smoke-evidence.json`。
- 发布使用 [源码提交 `7c0b8b3`](https://github.com/leike0813/Scholoom/commit/7c0b8b308dccf4aee2073b5842604b137bcfd98e)。已匿名下载 [对应源码归档](https://github.com/leike0813/Scholoom/archive/7c0b8b308dccf4aee2073b5842604b137bcfd98e.tar.gz)，并逐字节核对许可、打包脚本及四包代表源码。使用该归档地址从空目录生成正式候选，证据位于 `/home/joshua/.cache/scholoom-npm-0.1.0.sQfYFKcd`。
- 同一目录的 `registry-evidence.json` 保存公开 tarball 地址及完整性。`registry-consumer.d10EbDQL/` 保存正式匿名安装日志、锁文件、`dependency-tree.json` 和 `evidence/smoke-evidence.json`。

## 审查与问题处理

独立审查核对了基础／管理操作注册、Agent 原身份和摄取时的授权闭包、无解析组合的索引维护及升级前保护。首批实验发现 pnpm 打包把平台原生程序归一为 0644，改用 npm 打包后独立复核了最终 tarball，仓外安装也保留了执行位。候选从空目录重建，归档 protocol 含实际使用的 `./material` 入口，库包无遗留迁移。HTML 双宿主夹具使用已返回的原库身份构造材料引用，沿用共同引用校验。

## 发布经过与验证范围

直接发布的网页验证遇到 CLI 挂起和链接过期。用户授权改用暂存，待 npm 验证完成后在网页审批四个正式版本。首次暂存产生了 `0.0.0-stage` 占位版本，匿名安装明确锁定 `0.1.0`。

首次发布使用受支持的 v12 合成库验证升级。后续发布应使用实际上一发布版生成样本。实测范围为 Linux x64、glibc 和 Node 24，其余平台的候选构建及原生绑定尚待在目标环境验证。
