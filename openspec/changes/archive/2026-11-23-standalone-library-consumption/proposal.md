# 独立消费基础文献库

## Why

已有模块支持在 Scholoom 内核中关闭 Agent 后管理文献。第二个产品需要的保证更进一步：在另一个仓库安装版本化的包，录入题录和附件，升级后仍能按原身份读回。当前库包直接依赖 PDFium，迁移文件和解析进程入口随工作区构建。仅在 monorepo 中测试，发现不了未发布的内部依赖、包内缺失的 SQL 或消费方被迫安装的解析引擎。

## What Changes

- 交付基础文献库的 Node 公共接入，包括库的打开与关闭、有效授权下的题录写读、托管附件摄取、状态核对与原字节读取。宿主自行写入口。
- 将解析所需的代码、依赖和资源随可选能力交付。Scholoom 的人工入口使用同一基础能力并装配现有高级功能。
- 源码同仓维护，首批基础库与其配套的 broker、platform、protocol 以统一版本公开发布到 npmjs.com。

## 完成判据

独立仓库从 npmjs.com 匿名按版本安装，无需 Scholoom 源码、工作区链接、Agent、桌面 UI 或 PDF 解析引擎。以已知题录与文件执行摄取、关闭、重开和升级，在隔离库副本上核对库、题录、附件与材料版本身份、原始字节和授权。Scholoom 的人工文献路径及配套解析通过原有回归。

## Capabilities

### Modified Capabilities

- `module-runtime` 新增跨仓消费基础文献库的模块交付契约。既有 `literature-catalog`、`literature-attachments` 和 `library-fulltext-search` 的业务行为沿用现行规格。

## 决策与授权依据

用户已采纳[独立消费组合](../../../.scratch/reusable-workbench/issues/01-consumer.md#answer)、[库与编辑器职责](../../../.scratch/reusable-workbench/issues/05-domains.md#answer)和[分发与迁移决议](../../../.scratch/reusable-workbench/issues/06-delivery.md#answer)。用户确认首批四个包公开分发。实际发布须经授权并使用有 `@scholoom` 发布权限的身份。
