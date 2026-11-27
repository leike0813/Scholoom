# 通用 Agent harness 的独立消费

## Why

文献库已从另一个仓库安装并完成读写。要让自己的下一个产品也能复用 Agent 执行能力，消费方需要能用自己的模型与工具启动普通会话。现有 harness 虽已独立成包，但创建实例、打开存储和启动执行进程仍依赖 Scholoom 的装配方式，终端和嵌入宿主很难直接使用。

## What Changes

- 为 Node 宿主提供按会话发送、观察、取消、重开后继续发送的入口。复用现有记录、checkpoint 和受管进程。
- 允许选择受限目录工具，或单独提供宿主领域工具；模型可由配套适配或宿主自己的适配提供。Scholoom 在内核装配科研工具、提示及已注册的图。
- 使用两个薄消费夹具检验同一版本的包。TUI、编辑器、React 面板和独立桌面应用的产品入口由消费方负责。

## 完成判据

1. 仓外终端宿主从空数据目录启动，在授权目录搜索和读取给定材料，写出可从磁盘独立核对的摘要。
2. 第二个仓外宿主只开放当前草稿的读取操作，使用自有模型适配。模型收到未保存内容，磁盘旧稿保持原样；取消、重开和新消息接续可从原会话核对。
3. 两个消费方可锁定同一候选版本，无工作区链接或内核源码依赖。Scholoom 原有会话和科研图经产品入口使用同一执行机制，原工具授权、模型额度和恢复语义可回归。

## Capabilities

### Modified Capabilities

- `agent-harness` 增补独立宿主的会话装配、模型和工具选择，以及仓外安装后的可观察行为。现有进程、指令、取消和持久化要求继续适用。

## 决策与授权依据

[通用 harness 决议](../../../.scratch/reusable-workbench/issues/03-harness.md#answer)给出两种验收宿主，[装配决议](../../../.scratch/reusable-workbench/issues/02-contracts.md#answer)确定工具选择与领域授权。[首批分发决议](../../../.scratch/reusable-workbench/issues/06-delivery.md#answer)与[文献库交付](../archive/2026-11-23-standalone-library-consumption/delivery.md)覆盖已公开的四包。将 harness 排在文献库之后是本次提案的顺序选择。用户本轮授权起草；仓外验证可使用固定 tarball，新增包的实际发布渠道和发布操作另行确认。
