# 实现设计

## 变更总览

```mermaid
flowchart LR
    H["产品契约与宿主"] -->|装配操作和事件| C["通用客户端入口"]
    H -->|注册提供者与消费范围| B["Broker"]
    C -->|经过有界 RpcPeer| B
    B -->|已授权事件| C
```

## 方案与接口

由领域或消费仓库维护操作表与事件 schema，装配者把选中的表交给公共入口。沿用 RpcPeer 的关联、等待上限、关闭及积压处理，按操作声明区分读失败与写入效果未知。事件也从声明派生类型，接入端按订阅范围过滤并校验，退订或断开后释放监听。宿主握手、凭据、具体产品事件名和重同步投影归产品适配。

为通用调用上下文保留身份与范围所需的共同字段，Scholoom 扩展携带已有工作域与工作台来源，由可信入口创建。保留现有产品调用点和旧类型导出，通过产品适配组合公共能力。仓外包导出的 JS 和类型均须可独立解析。

```mermaid
sequenceDiagram
    participant C as 客户端
    participant H as 受信宿主
    participant B as Broker
    C->>H: 已连接身份发送业务请求
    H->>B: 以绑定主体与范围调用
    B-->>H: 已校验结果或业务错误
    H-->>C: 关联请求结果或允许的通知
    Note over C,H: 在途写入断线按未知处理
```

## 文件变化

在 `packages/client/src/` 抽取通用契约调用与订阅子入口，在 `packages/client/package.json` 导出；`index.ts` 的 KernelClient 继续处理内核发现、连接和工作台专用操作。核对 `packages/protocol/src/{core,operations}.ts`、`packages/broker/src/{index,rpc}.ts` 及内核通知发送侧；保留单一 schema 来源。调整 `architecture.json` 守卫和已有 client/broker 测试。增加最小仓外契约消费夹具，更新 `docs/development.md`。

## 验证与风险

用消费侧的类型检查拒绝错误事件／参数，运行真实 RPC，核对业务处理次数、授权和订阅释放。冻结产品双宿主各走一次真实操作及通知刷新。产品已有重连、过期响应和错误处理沿 client/rpc 用例回归。第一项交付公共 API 与构建入口后，另外两个功能团队各自消费该版本。
