# 实现设计

## 变更总览

```mermaid
flowchart LR
  View[现有文献与附件 UI] --> Contract[protocol library-trash]
  Tools[现有 harness 文献工具] --> Contract
  Contract --> Host[manual 可信身份]
  Host --> Trash[LibraryTrash]
  Catalog[LiteratureCatalog 共同读取与摄取] --> Trash
  Trash --> State[删除状态 历史 请求结果]
  Trash --> Objects[同库题录与附件]
  Objects --> Backup[现有独立备份]
```

## 方案与接口

LibraryTrash 提供 change/list/history/result 与共同 assertActive。单个变更包含 libraryId/requestId、target(kind/id)、expectedRevision、action(trash/restore/purge)；revision 为题录修订或附件删除状态修订（初始0）。历史与结果类型来自 protocol；操作者单独从宿主 CallContext.principal 传入，不接受业务参数伪造。持久失败结果与成功结果都可按请求核查；result 同时提供原请求，供草稿丢失后的明确接续。回收和恢复在同步事务内完成，通知在提交后。

状态表独立于旧对象结构，使未删除对象无需批量重写。题录的活动状态列用于 DOI 唯一索引；永久删除处理对象的内容/关联及托管材料，保留删除事实。父题录状态在附件读取共同核查；每次异步读取返回前复查。删除历史分页及列表只处理当前范围，失败不扩大读取范围。

永久删除先事务保存 purging 意图与 pending 回执，再清理自有文件和业务内容。批次、记录请求、组织差异按100项分页并让出事件循环，各批复查授权；失败保留 pending 和原请求，显式重交同一请求继续。备份副本具有新库身份，旧请求仅供查询；用户可用新请求明确接管来源库遗留的 purging 对象。子附件修订单调递增。最终删除对象与保存 purged 回执同事务完成。

删除同时清除阅读记录、题录历史、原始记录和引用键，并仅抹去混合批次／请求中属于该对象的业务字段。保留组织参与对象身份，使缺少参与者时整组撤销拒绝。为保留业务正文已清除后的原请求幂等，batches/record_operations 保存原请求规范化 SHA256 指纹；这仅用于请求相等性，不是新增材料完整性门禁。未发布迁移0005_trash将库版本5升级到6。

```mermaid
sequenceDiagram
  participant U as 工作台
  participant H as 宿主
  participant L as 文献库
  U->>H: 条件回收及稳定请求身份
  H->>L: 请求和可信操作者
  L->>L: 核对授权 修订 写入状态历史和回执
  L-->>H: 持久结果
  H-->>U: 已确认结果
  Note over U,L: 回执未知先查询原请求 不自动重放
```

## 文件变化

- 新增 protocol/library-trash.ts 与 library/trash.ts；schema.ts、0005_trash.sql及迁移journal保存状态历史与回执。
- 修改 library.ts 协议导出及生成类型、core error 契约增加 objectDeleted；catalog.ts 接共同状态、活动索引、摄取及异步读保护。
- 修改 manual.ts、architecture.json 与 harness 工具注册传播实际权限和调用身份。
- 现有 LibraryTab、AttachmentsPanel 接回收与确认，新建 TrashSection 显示有界回收站和核查入口；docs/ui-design 对应章节先定义交互。
- tests/kernel 复用 catalog/attachments 的实际模块夹具，补删除恢复、冲突、未知结果、重启及备份；tests/ui 按双宿主测试用户路径。
- docs/development.md 和初设条目引用本次正式契约；不改时间戳进度盘点。

## 验证与风险

先构建再冻结产物测试，运行受影响类型、架构和内核用例；双宿主从用户入口操作并核对实际库与文件。数据保护及并发需独立审查。不得永久删除外部原文件或任意目录。永久删除期间已有历史备份可能仍含旧内容，界面说明作用范围不包含既有备份；不承诺安全擦除。合并由独立 change 承接，不能以本 change 宣告合并已交付。
