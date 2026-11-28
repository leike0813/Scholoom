# 宿主定义操作和事件

## Why

现有 broker 可以注册宿主的操作，但共同客户端的调用类型、结果校验和变化通知都取自 Scholoom 的业务总表。第二个产品要添加自己的操作和事件，还需要一条可随包安装、能同时服务人工和 Agent 的端到端路径。

## What Changes

由消费方组合自己或领域包声明的操作、事件和提供者。抽出可独立导入的客户端入口，把 Scholoom 的声明和握手接回现有产品入口。

## 完成判据

仓外宿主自行声明 `simulation.run` 和进度通知，经真实传输收取结果和事件。换一个自有操作只改消费仓库。人工与显式选用的工具到达同一提供者，越权或无效载荷被拒。现有桌面、内核继续用同一传输和校验机制。

## Capabilities

### Modified Capabilities

- `module-runtime` — 按宿主契约组合客户端、broker 和事件订阅。

## 决策与授权依据

[装配决议](../../../.scratch/reusable-workbench/issues/02-contracts.md#answer)。本项是后两条独立消费路径的共同基础。 本次用户请求授权起草规划工件。
