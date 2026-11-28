# 调查依据

## 当前事实与复用选择

核对版本为 `1639254`。首批库包 `0.1.0` 曾在 Linux x64、Node 24 上从 npm 匿名安装，基于原生 SQLite 实跑了 CSL 录入、托管附件分片取回、重开和旧库升级。编辑器随后验证了仓外 Chromium 和真实 Electron 的 React 宿主，两套夹具分别能提供真实库与 UI 宿主的验证起点。[文献库交付](../archive/2026-11-23-standalone-library-consumption/delivery.md) · [编辑器交付](../archive/2026-11-28-standalone-editor-consumption/delivery.md)

```mermaid
flowchart LR
    Product["business-session.tsx"] -->|创建并注入详情栏| Tab["LibraryTab"]
    Tab -->|订阅库变化及调用| Client["KernelClient"]
    Tab -->|发布所选条目| Context["工作台上下文"]
    Tab -->|表单与原件下载| Attach["AttachmentsPanel"]
    Attach -->|分片取原文| Client
    Client -->|人工请求经 broker| Manual["内核人工装配"]
    Manual -->|基础操作| Basic["libraryBasicHandlers"]
    Manual -->|单条更正| Catalog["LiteratureCatalog"]
    Basic -->|读写| Catalog
```

- **基本路径已有可迁移的实现。** 题录列表按页取数，原生 CSL 表单保留未编辑的字段，更正携带读取时的修订；附件录入有批次身份，下载逐片检查材料版本。题录、附件登记和原字节始终归库。相关源码在 [LibraryTab](../../../apps/desktop/src/renderer/src/workbench/library/LibraryTab.tsx)、[题录表单](../../../apps/desktop/src/renderer/src/workbench/library/CatalogItemForm.tsx)和[附件操作](../../../apps/desktop/src/renderer/src/workbench/AttachmentsPanel.tsx)。
- **直接导出整个 tab 会扩大宿主。** 挂载即依赖数据目录、窗口草稿键、变化订阅及上下文贡献；可读时还加载集合、保存搜索、批次历史和备份。右栏由产品创建的贡献对象呈现。缺少这些能力的宿主若补空响应，会把“未装配”显示成“库中没有记录”。复用管理交互时，应将这些读取和展示留给实际启用的部分。[产品装配](../../../apps/desktop/src/renderer/src/workbench/business-session.tsx) · [详情贡献](../../../apps/desktop/src/renderer/src/workbench/library/library-details.tsx)
- **Node 端有一个具体缺口。** 基础提供者导出 status、list、get、batch、attachments、readAttachment、ingest 和 importFiles；grant 单独注册。`library.update` 的 schema 和领域实现均已存在，当前由内核直接注册。独立管理界面需要复用这条按修订更正的操作，已获只读或既有基础操作范围的调用方不能因此扩权。[公开入口](../../../packages/library/src/node.ts) · [操作组](../../../packages/library/src/basic-operations.ts) · [内核](../../../apps/kernel/src/manual.ts) · [题录权威](../../../packages/library/src/catalog.ts)
- **现有证据覆盖不同层次。** 仓外基础库夹具可独立读回原字节。现行产品 UI 用例覆盖更正冲突、窗口草稿和附件摄取，但依赖完整产品装配。上述两类测试都无法证明可在其他产品中直接挂载同一界面。[Node 夹具](../../../tests/fixtures/standalone-library-consumer/README.md) · [题录回归](../../../tests/ui/library.spec.ts) · [附件回归](../../../tests/ui/attachments.spec.ts)

## 结论与承接

本轮以普通人工管理作为可独立安装的首段。全文、阅读、笔记、批量整理、回收及引用等已有入口按产品装配保留，并复用抽出的基本交互。UI 包的入口、样式及类型是否真正独立，须用安装产物检查；旧草稿键、跨窗口迟到回执和产品详情投影须在原入口验证。这些属于实施验收。本次调查仅静态核对源码与既有交付记录。
