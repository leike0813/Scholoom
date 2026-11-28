# 实际交付与交接

## 当前状态与成果

独立 Node 宿主可选装 `@scholoom/library-mcp`，通过 stdio 或 Streamable HTTP 提供 `library_list` 与 `library_get`。两种传输复用原库的 broker 查询和逐方授权，并将书目字段投影为有界结果。宿主从可信连接绑定调用方、原库及接收方。领域读取前及传输写出前复核当前授权与原库。题录读取成功和数据相关的失败结果都在写出前受同一复核保护。Scholoom 可通过 `@scholoom/kernel/host` 的 `serveKernel` 显式装配适配器，使用正在运行的文献服务。普通产品启动保持关闭。设计图和实际接线方向一致。[实现设计](design.md) · [开发入口](../../../docs/development.md#外部-mcp-书目查询)

## 实际验证

- Linux x64、Node 24.12.0、pnpm 11.10.0 上运行 `node scripts/pack-library.mjs` 和 `node scripts/pack-library-mcp.mjs`，生成 `0.1.0` 候选。`prepare.mjs` 将两组 tarball 安装到独立的仓外目录，核对生产依赖均实际解析到各自安装树。基础库打开空 SQLite 库，生产树无 SDK 或 harness。选装组合包含 MCP SDK `1.32.2` 和 `zod` `4.3.6`，生产树无 harness。[打包及安装入口](../../../tests/fixtures/standalone-library-mcp/README.md) · [基础依赖树](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/base/base-production-tree.json) · [基础锁文件](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/base/pnpm-lock.yaml) · [选装依赖树](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/combined/combined-production-tree.json) · [选装锁文件](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/combined/pnpm-lock.yaml)
- 在仓外运行 `node smoke.mjs --base` 和 `node smoke.mjs`。真实 SDK 客户端经 stdio 与回环 HTTP 协商 `2025-11-25`，连接同一子进程中的真实 SQLite 库。两端看到一次人工更正后的同一题录。分页、两个原库身份的隔离、调用方参数伪造、直接写入或附件读取被拒、无 `send` 被拒，以及两个传输在读出后撤权均通过。stdio 输出结束与延迟写入错误另用受控 Node 流验证。[基础结果](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/base/smoke.log) · [双传输结果](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/combined/smoke.log)
- 在仓外运行 `node https.mjs`。真实客户端用临时证书连接本机非回环 IPv4 上显式启用的 HTTPS。校验凭据、目标 Host、Origin、错误无本机路径、失败结果在写出前遇撤权时被替换，以及未完成 TLS 握手的连接随服务关停。该脚本以受控题录提供者驱动传输条件，SQLite 行为由双传输和产品脚本验证。[HTTPS 结果](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/combined/https.log)
- 在仓外运行 `node product.mjs <workspace>`。产品实例经 `serveKernel` 和选装适配复用内核库。人工产品客户端完成摄取、查询、更正和停机，仓外 MCP 客户端复核原库、外发许可、逐方范围及写出前撤权。关停后 MCP 监听不可达。[产品结果](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/combined/product.log)
- 全仓 `pnpm typecheck`、架构检查、`openspec validate standalone-library-mcp --strict`、改动文件的 Biome 检查和 `git diff --check` 均通过。内核的基础库、题录搜索、broker 和架构定向测试通过 25/25。根锁文件在仓外副本通过冻结校验。[类型检查](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/typecheck.log) · [架构检查](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/architecture.log) · [定向测试](/tmp/scholoom-library-mcp.4ILZZP3D/final-kernel-tests.log) · [严格规格检查](/tmp/scholoom-library-mcp.4ILZZP3D/delivery/openspec.log)

## 审查与问题处理

独立审查发现 TLS 握手期间关停可能等待底层连接，以及查询出错时存在性可能由撤权后的错误码间接暴露。已跟踪和释放原始 TCP 连接，并将数据相关错误交给同一授权复核。列表查询复用 SQLite 协作预算，逾期结果停止交付。复审发现了 stdio 输出结束和延迟写入错误的竞态，已补上流结束处理与回归检查。主 Agent 对照最终候选核对两个传输的身份绑定、写出前复核及固定错误载荷。[授权与投影](../../../packages/library/src/external-queries.ts) · [stdio](../../../packages/library-mcp/src/index.ts) · [HTTP](../../../packages/library-mcp/src/http.ts) · [工具映射](../../../packages/library-mcp/src/tools.ts)

首次 HTTPS Host 反例在 TLS 证书校验处被拦截，调整夹具后在保留实际证书校验的前提下验证了错误 Host 的 HTTP 403。早期一次构建触发 pnpm 自动同步，向项目工作区安装了 68 个包。后续项目检查关闭自动同步，候选和消费验证均在仓外目录完成。

## 未完成事项与下一步

本切片的验收覆盖 Linux x64 和临时受信测试证书。候选包尚未发布，生产证书、代理部署与其他平台分发留待相应验证。附件原件、外部工作请求及 MCP Tasks 扩展由后续变更承接。[任务清单](tasks.md) · [对外接口范围](../../../.scratch/runtime-architecture/issues/07-external-interfaces-and-extensions.md#answer)
