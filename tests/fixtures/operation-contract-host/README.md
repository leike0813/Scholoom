# 仓外操作契约宿主

该夹具从同一批候选 tarball 安装 `@scholoom/client`、`@scholoom/broker` 与 `@scholoom/protocol`，在仓外编译并运行一个最小 TypeScript 宿主。它使用 `node:worker_threads` 的真实 `MessageChannel`，不借用仓库源码路径。

```sh
candidate=$(mktemp -d /tmp/scholoom-contracts.XXXXXX)
consumer=$(mktemp -d /tmp/scholoom-contract-host.XXXXXX)
node scripts/pack-contracts.mjs "$candidate"
node tests/fixtures/operation-contract-host/prepare.mjs "$candidate" "$consumer"
```

`prepare.mjs` 只把候选 tarball 和本目录的 `host.mts`、`tsconfig.json` 复制到仓外目录，写入同批 `overrides`，安装后依次执行严格类型检查、编译、运行和证据核对。它保留 `pnpm-lock.yaml`、`production-tree.json`、`prepared.json` 与 `evidence.json`。

宿主声明 `simulation.run`、第二种 `simulation.status` 操作和 `simulation.progress`。人工入口和显式选装的工具适配都调用同一 `simulation.run` 提供者，分别核对运行结果和领域效果。提供者还按主体核查运行资源，工具无法运行未授权的运行；只读连接没有运行方法，会在领域效果前得到范围拒绝。提供者记录的是宿主绑定的主体，请求中的 `claimedActor` 只作为普通参数。

进度事件先按连接的事件与运行范围筛选，再经 `notifyEvent` 按声明校验发送。人工、工具和受限连接都可在客户端订阅，但各自原始入站帧只含获准运行的进度；受限连接即使已订阅也没有任何进度帧。退订后监听释放，无效事件在发送前拒绝。客户端关闭经 MessagePort 物理断开，服务端 peer 随关闭事件释放，在途写操作报告 `outcomeUnknown`。

类型检查包含错误参数、未知操作和错误事件载荷的反例。安装与运行只在仓外临时目录进行。
