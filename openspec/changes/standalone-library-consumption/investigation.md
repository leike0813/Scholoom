# 调查依据

## 当前事实与复用选择

基线为仓库提交 `4f8599e`、pnpm 11.10.0。以下调用关系来自源码，打包实验单列。

```mermaid
flowchart LR
  H[ManualApplication] --> C[LiteratureCatalog]
  H --> R[MaterialReading]
  C --> F[MaterialFiles]
  C --> D[SQLite 与包内迁移]
  C --> I[LibraryFulltext]
  C --> R
  R --> W[受管 PDF 或文档子进程]
  W --> P[PDFium 或文档解析依赖]
```

- [人工宿主](../../../apps/kernel/src/manual.ts)从 `@scholoom/library/node` 装配库，传入项目材料窄端口、通知与共享进程准入。工作台文件预览另有自己的 MaterialReading 实例。场景内应共用库实例，分别保留解析器的归属与关闭责任。
- [库目录与生命周期](../../../packages/library/src/catalog.ts)已有可用 Node 类。构造接收 profile，库在其 `library/` 子目录；`initialize` 读取库自身身份和 grants，新库写入与外发默认关闭。SQLite 当前 user_version 为 13，升级前备份，迁移资源按包内相对 URL 解析，未知新版本会拒绝打开。关闭会收尾活动批次、索引、备份、解析与数据库。独立恢复另建身份；升级同一库保留原身份。
- 基础摄取可复用 `ingestFormatted` 的 CSL JSON 分支、批次幂等检查和异步授权回调；只有格式转换才调用编辑器。附件从 `importFiles` 受理，按 `batch` 查终态，`readAttachment` 经 [MaterialFiles](../../../packages/library/src/material-files.ts) 有界读字节并复核权限。避免让第二个宿主重写人工操作处理器、复制 SQL 或走较弱的内部摄取方法。
- [库包](../../../packages/library/package.json)直接依赖 PDFium、引擎及 XML、HTML、ZIP 解析库；默认构造 MaterialReading。PDF worker 按模块位置加载 WASM，文档 worker 依赖 document-parser。完整打包这些实现会把依赖带给所有基础消费者。全文索引还参与启动恢复、回收和附件移父；裁剪可选查询与解析入口时必须保持这些派生数据的一致性。
- 自有运行依赖目前是同为私有包的 platform 和 protocol；统一 broker 也有现成的范围绑定与校验。[工作区配置](../../../pnpm-workspace.yaml)为原生 SQLite 构建提供许可，外部包管理器有自己的生命周期脚本与 ABI 条件。[架构策略](../../../architecture.json)约束模块导入、系统适配和能力消费；拆包须一起更新守卫。

## 影响方案的未知项与实验

问题是现有包是否缺迁移资源，以及 pnpm 是否保留 workspace 协议。用 `pnpm --filter @scholoom/library pack --pack-destination <临时目录>` 打包当前已有 dist，以 tar 检查打包后的 manifest、入口和 SQL，并与源迁移目录及 journal 比对。未安装依赖、构建或发布。临时 tarball 仅作本次调查样本。

实测包内平台与协议依赖从 `workspace:*` 变为 `0.1.0`，依赖仍包含 PDFium，manifest 仍有 `private: true`。包内含 `dist/node.js`、PDF worker 和迁移 journal。源目录有 13 份 SQL，打包的 dist 有 14 份，多出 `0006_purged_requests.sql`。这说明直接打包现有 dist 会夹带旧文件；没有证据表明 journal 执行了这份旧 SQL。发布预检应从空的构建输出生成候选包，比对 journal 和随附迁移，保留已有库的兼容验证。

## 结论与承接

复用库仓储、身份、权限、迁移与 broker，提取实际解析实现并将内核已有基础操作移至提供方。仓内[迁移测试](../../../tests/kernel/library-record-migration.spec.ts)和[附件测试](../../../tests/kernel/library-standalone-attachments.spec.ts)提供旧库构造和行为依据，会访问源码或本地 dist。实际 npm 安装、平台原生绑定、开库、旧库升级及产品回归在执行阶段验证。
