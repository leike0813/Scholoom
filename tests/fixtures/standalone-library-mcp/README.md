# 仓外文献 MCP 验收

使用 Node 24 和仓库声明的 pnpm。HTTPS 检查还需要 OpenSSL。以下命令从仓库根目录运行。

```sh
workspace="$PWD"
base_candidate=$(mktemp -d)
mcp_candidate=$(mktemp -d)
base=$(mktemp -d)
combined=$(mktemp -d)
pnpm library:pack "$base_candidate"
pnpm library-mcp:pack "$mcp_candidate"
node tests/fixtures/standalone-library-mcp/prepare.mjs \
  "$base_candidate" "$mcp_candidate" "$base" "$combined"
(cd "$base" && node smoke.mjs --base)
(cd "$combined" && node smoke.mjs && node https.mjs)
pnpm build:shared
(cd "$combined" && node product.mjs "$workspace")
```

`prepare.mjs` 在两个独立的仓外目录安装 tarball。各目录保留 `pnpm-lock.yaml` 及生产依赖树，选装目录另有 `prepared.json`。基础宿主打开空 SQLite 库。选装宿主在一个子进程对同一原库提供 stdio 和回环 Streamable HTTP。真实 SDK 客户端核对人工改名前后记录、分页、调用方隔离、禁止操作和写出前撤权。人工更正经宿主的 broker 执行。

HTTPS 脚本使用本轮生成的测试证书。可用时通过本机非回环 IPv4 地址访问，验证 Host／Origin、凭据、错误载荷和 TLS 握手期间关停。产品脚本经 `serveKernel` 启动隔离实例，用共同产品客户端人工摄取、改名和关停，再用仓外 MCP 客户端核对同一原库与撤权。脚本输出各隔离证据目录。宿主启用方式与错误码见[开发说明](../../../docs/development.md#外部-mcp-书目查询)。
