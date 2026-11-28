# 调查依据

## 当前事实与复用选择

以下为提交 `8a91db1` 的静态核对，已有运行结论取自注明的交付记录。

[库的基础操作](../../../packages/library/src/basic-operations.ts) 已按用途提供窄操作组，list/get 使用已有题录查询。[目录实现](../../../packages/library/src/catalog.ts) 会检查库读权限，但这些 handler 没有逐一绑定外部接收方，整组 read 操作还包含批次和读附件。把该组直接作为工具目录会多开放接口。

```mermaid
flowchart LR
    A["人工宿主"] -->|选操作| B["broker"]
    B -->|list / get| C["LiteratureCatalog"]
    C -->|读取前核对| D["库读权限"]
```

## 结论与承接

[初设](../../../docs/initial-spec/kernel.md)和[对外决议](../../../.scratch/runtime-architecture/issues/07-external-interfaces-and-extensions.md#answer)已经区分领域查询与工作请求。本切片取前者中的书目元数据，以整库书目范围、两种操作和明确接收方作为最小授权单位。适配的 SDK 和具体认证器属于接线选择，需在实施时用实际客户端验证互操作，已有 [库消费夹具](../../../tests/fixtures/standalone-library-consumer/README.md) 可复用真实数据目录和安装检查。
