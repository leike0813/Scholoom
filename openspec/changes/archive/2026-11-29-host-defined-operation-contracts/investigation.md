# 调查依据

## 当前事实与复用选择

以下为提交 `8a91db1` 的静态核对，已有运行结论取自注明的交付记录。

[Broker](../../../packages/broker/src/index.ts) 已从契约推导参数与结果并限制消费端口。[RpcPeer](../../../packages/broker/src/rpc.ts) 处理关联、通道关闭和有界等待。变动点在 [KernelClient](../../../packages/client/src/index.ts) 的 call 和通知分发，前者绑定 businessSchemas，后者只识别产品通知。核心 [CallContext](../../../packages/protocol/src/core.ts) 还引用产品工作域与工作台来源类型。

```mermaid
flowchart LR
    A["Scholoom 操作总表"] -->|类型与运行校验| B["KernelClient"]
    B -->|请求| C["RpcPeer"]
    D["宿主所选契约"] -->|注册与限权| E["Broker"]
```

## 结论与承接

保留产品根导出及生命周期语义。在通用子入口提取调用／订阅所需的最小共同部分，产品拥有具体领域声明的装配和通知投影。同一过程还要核对声明文件中的类型依赖。可复用 [客户端测试](../../../tests/kernel/client.spec.ts) 与 [broker 测试](../../../tests/kernel/broker.spec.ts)；缺少的证据是第二个仓库从已安装版本定义新事件。
