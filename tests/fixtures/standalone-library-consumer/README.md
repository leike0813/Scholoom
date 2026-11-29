# 独立文献库消费夹具

此夹具从项目仓库复制到仓外，安装发布 tarball，并验证独立消费者实际使用 `@scholoom/library/node` 与 broker 的路径。`smoke.mjs` 会覆盖原生 SQLite、授权、批次不重放、身份与重新打开、v12 升级及原始字节、备份、迁移失败保留和 v14 拒绝。

## 运行

使用 Node 24 和 pnpm 11。消费方通过夹具的 `allowBuilds` 允许 `better-sqlite3` 安装脚本。没有匹配本机 ABI、系统和架构的预构建时，准备 C/C++ 工具链、Python 和 Node 头文件。

```sh
consumer_dir=$(mktemp -d)
cp -R tests/fixtures/standalone-library-consumer/. "$consumer_dir/"
cd "$consumer_dir"
```

在 `package.json` 用精确版本声明两个 Scholoom 依赖。正式安装将 registry 指向 `https://registry.npmjs.org/`，并使用不含发布凭据的环境。tarball 预检时，把候选四个包放在当前目录，并在 `pnpm-workspace.yaml` 顶层加入以下覆盖。保留 `package.json` 的版本声明。

```yaml
overrides:
  '@scholoom/library': 'file:./scholoom-library-<version>.tgz'
  '@scholoom/broker': 'file:./scholoom-broker-<version>.tgz'
  '@scholoom/platform': 'file:./scholoom-platform-<version>.tgz'
  '@scholoom/protocol': 'file:./scholoom-protocol-<version>.tgz'
```

在空目录和独立 store 安装。第三方依赖由配置的 registry 解析。已有完整缓存时可用 `--offline`。

```sh
pnpm install --store-dir "$consumer_dir/store"
pnpm list --depth Infinity --prod --json > dependency-tree.json
env -u NODE_PATH node smoke.mjs "$consumer_dir/evidence"
```

用 `dependency-tree.json` 和锁文件核对实际依赖及来源。脚本检查公开入口、原生绑定和安装树的解析路径，并在新建的证据目录写入 JSON 及隔离库样本。

## 从实际发布版本升级

在按精确版本安装 `0.1.0` 的仓外消费者运行 `node smoke.mjs <旧版证据目录>`。在另一个已安装候选或正式新版的仓外消费者运行 `node smoke.mjs <空的新版证据目录路径> <旧版证据目录>/smoke-evidence.json`。夹具将旧版写出的 profile 复制到新目录，在副本上按原身份读回题录和托管附件，逐片核对输入字节和读取范围，并检查旧的写入撤权仍生效。复制导致的文件状态提示随 `upgrade-evidence.json` 保存。
