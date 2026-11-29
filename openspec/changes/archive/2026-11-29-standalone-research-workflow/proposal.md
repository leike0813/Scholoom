# 仓外宿主选装既有文献分析图

## Why

Scholoom 已经能够分析文献并按用户选择把成果接纳进库，但图工厂位于内核应用中。其他产品需要一个可安装的工作流入口，能够使用同一张图、原库授权及成果回执，并由自己的宿主决定启用哪些能力。

## What Changes

首条路径选择既有 `scholoom.literature-analysis@1`。向消费方提供图注册、所需运行资源和宿主操作的公开入口，产品使用同一实现。仓外以 `scoreOnly` 模式贯通真实运行、显式接纳、库重开读回。

## 完成判据

Linux x64 仓外消费方仅安装此路径实际需要的包和声明的宿主工具，无桌面应用或内核应用源码。真实受管 worker 和分析桥处理选定材料，按图规定保存评分角色文件；显式接纳后可按原库身份、成果修订与来源复核。

## Capabilities

### Modified Capabilities

- `research-capabilities` — 宿主选装内建分析工作流并沿相同领域入口交付。

## 决策与授权依据

[工作流装配决议](../../../.scratch/reusable-workbench/issues/05-domains.md#answer)和[通用 harness](../../../.scratch/reusable-workbench/issues/03-harness.md#answer)。使用第一项的公开装配能力，独立于外部 MCP。 本次用户请求授权起草规划工件。
