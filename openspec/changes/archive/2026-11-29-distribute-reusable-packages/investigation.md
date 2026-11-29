# 调查依据

## 当前事实与复用选择

以下为提交 `8a91db1` 的静态核对，已有运行结论取自注明的交付记录。

[首批交付](../archive/2026-11-23-standalone-library-consumption/delivery.md)记录四个 0.1.0 包的 npm 匿名安装。后续[组合交付](../archive/2026-11-28-library-editor-integration/delivery.md)已验证 Linux x64 仓外 tarball 的实际调用。[共同打包脚本](../../../scripts/pack-workspace.mjs)会递归改写内部版本、检查归档文件和平台执行位，同时写入公开 npm 的 publishConfig。

```mermaid
flowchart LR
    A["分场景 pack 脚本"] -->|根包与各自的版本后缀| B["packWorkspaceCandidate"]
    B -->|tarball 与清单| C["仓外本地安装"]
    D["基础库四包 0.1.0"] -->|registry 精确版本| E["已有发行验收"]
```

## 结论与承接

[编辑器打包](../../../scripts/pack-editor.mjs)依赖已构建的资源，旧产物混入是实际风险；[harness 消费夹具](../../../tests/fixtures/standalone-harness-consumer/README.md)用 file overrides 让未发布的间接包可安装。正式渠道验收要从相同源码重建一批版本，并移除消费方覆盖。接收方、渠道和发布权限影响上传，预检可先独立进行。
