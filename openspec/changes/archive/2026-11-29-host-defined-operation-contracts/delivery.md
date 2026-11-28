# 实际交付与交接

## 当前状态与成果

本次按用户的 apply 请求完成宿主自定义操作和事件。消费方从 `@scholoom/protocol/contracts` 声明操作及事件，用 `@scholoom/client/contracts` 的 `ContractClient` 调用、订阅，再用 `@scholoom/broker/contracts` 注册受限提供者、绑定调用方范围。`@scholoom/broker/rpc` 提供两端共用的有界传输和事件发送。后续消费方可直接安装同批三个包，候选版本为 `0.1.0-contracts.0`。[开发说明](../../../docs/development.md#宿主自定义操作与事件) · [候选包清单](/tmp/scholoom-contract-delivery.i2g4QB/packages/candidate.json)

Scholoom 的 `KernelClient` 保留原有调用接口。内核在凭据验证成功后调用 `connectProduct()` 绑定工作台身份，按当前观察范围发送变化。客户端和仓外宿主都通过同一 RPC 机制关联响应、校验结果和处理断线。设计中的装配图对应下述两个宿主，调用时序图中的断线分支由真实消息通道和产品停机回执用例覆盖。[设计图](design.md) · [产品接线](../../../apps/kernel/src/server.ts)

## 实际验证

- 在 Linux x64、Node 24.12.0、pnpm 11.10.0 上运行 `node scripts/pack-contracts.mjs` 和夹具的 `prepare.mjs`。仓外目录从 tarball 安装，通过含类型反例的严格 TypeScript 检查（`skipLibCheck: false`），再编译、运行。夹具用真实 `MessageChannel` 连接两端，用内存记录仿真领域效果，工具由宿主显式选装。安装锁、生产依赖树和本次运行结果随仓外目录保留。[复现命令](../../../tests/fixtures/operation-contract-host/README.md) · [依赖树](/tmp/scholoom-contract-delivery.i2g4QB/host/production-tree.json) · [锁文件](/tmp/scholoom-contract-delivery.i2g4QB/host/pnpm-lock.yaml)
- 人工主体 `alice` 和工具主体 `selected-tool` 调用同一 `simulation.run` 提供者，即使请求自称管理员，效果仍记在宿主绑定的主体名下。越权请求在产生效果前被拒。两条授权连接各收到本次运行的两帧进度，受限连接收到零帧。消费方仅在宿主内增加第二项 `simulation.status`。已受理的 `run-disconnect` 留下一条实际效果，物理断线后写入方得到 `outcomeUnknown`，宿主释放连接。[执行证据](/tmp/scholoom-contract-delivery.i2g4QB/host/evidence.json)
- 通过 Node ESM 加载钩子检查仓外客户端实际加载的 JS，并用 `pnpm exec tsc --listFilesOnly -p tsconfig.json` 核对声明。两者各涉及六个 Scholoom 模块，分别为 protocol 的 contracts、error-contracts，broker 的 contracts、rpc，以及 client 的 contracts、contract-connection。列表中均无产品业务表、握手或工作台模块。
- `pnpm typecheck` 通过。`pnpm check:architecture` 检查 19 个模块、444 个文件，发现 0 项违规。`pnpm test:kernel tests/kernel/{broker,rpc,client,contract-client,architecture}.spec.ts` 通过 24/24，包括真实内核重连、停机回执丢失和无效结果。实施前的 client、broker、rpc 基线通过 16/16。[内核结果](/tmp/scholoom-contract-tests-delivery.log)
- 文件浏览器用例从工作台读取项目，核对外部新增和原子替换文件后的事件刷新。首次按默认 30 秒运行超时，最终在隔离端口 5343 以 `--timeout=180000` 分别跑 Chromium 和真实 Electron，两端均通过。另有两个会话用例在默认 5 秒轮询时仍处于排队状态，以临时配置延长等待到 45 秒后均通过。[双宿主结果](/tmp/scholoom-contract-ui-delivery.log) · [会话结果](/tmp/scholoom-contract-sessions-extended.log)
- 本次涉及的 27 个代码与配置文件通过 Biome 错误级别检查。全仓 `pnpm lint` 检出 728 个错误，其中 705 个在本机 Typst 的 `target/` 构建目录，另外 23 个分布在本次改动之外。对 HEAD 归档快照运行相同版本 Biome 也检出 23 个错误。[工作树结果](/tmp/scholoom-contract-lint-current-final.json) · [快照结果](/tmp/scholoom-contract-lint-base.iFozWv/lint.log)
- `openspec validate host-defined-operation-contracts --strict` 和 `git diff --check` 通过。

## 审查与问题处理

独立审查复核了断线、发送顺序和依赖边界。修正后，非法入站帧关闭连接时保留在途写入的未知结果，事件校验错误进入发送方的失败处理，旧连接的延迟回调只处理原连接。工作台在确认范围切换前等待旧通知发完，停机通知在既有期限内等待发送。公共入口按 JSON-RPC 约束使用对象或数组作为参数，架构守卫覆盖内联类型导入。主 Agent 核对了认证到身份绑定的顺序，并在仓外核对了接收方实际收到的帧。[契约客户端测试](../../../tests/kernel/contract-client.spec.ts) · [RPC 测试](../../../tests/kernel/rpc.spec.ts) · [架构测试](../../../tests/kernel/architecture.spec.ts)

## 未完成事项与下一步

本变更的实施及验收项已完成。候选包保存在本机临时目录，尚未发布到 registry。后续消费方可按夹具说明重新生成同版本 tarball，再验证各自的业务路径。本次运行证据覆盖 Linux x64，其他平台的分发验收留给对应交付。[任务清单](tasks.md) · [仓外夹具](../../../tests/fixtures/operation-contract-host/README.md)
