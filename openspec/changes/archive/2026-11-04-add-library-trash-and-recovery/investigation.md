# 调查依据

## 当前事实与复用选择

代码基线 5e414b4。LiteratureCatalog 的 source/material 是题录与附件的共同读取入口，get/list、阅读、资源打开和导入消费它们。schema.ts 与增量 SQL 维护库数据库，当前 user_version=5。备份复制实际 SQLite 与托管附件，恢复写入独立目录。OrganizationEditor 已示范事务内条件写入与持久请求结果。

```mermaid
flowchart LR
  UI[文献工作台] --> RPC[protocol libraryOperations]
  RPC --> Host[内核 manual handlers]
  Host --> Catalog[LiteratureCatalog]
  Catalog --> DB[SQLite sources 与 attachments]
  Catalog --> Files[MaterialFiles]
  Catalog --> Backup[独立备份与恢复]
```

现有 DOI/版本唯一索引会使回收对象被再次收录复用，需将唯一性限制到活动对象，并同步摄取与编辑的重复查询。附件内容去重同样需排除回收对象。附件异步读操作在完成后须复核对象仍可用，避免删除期间返回迟到内容。

## 结论与承接

复用原库、稳定对象、授权、备份及调用身份。新增独立 Trash 模块集中管理状态、历史与回执，不移动外部文件，不保存项目反向引用。源对象保留内部记录，永久删除清除可恢复业务内容并保留最小删除事实；托管文件清理必须核对自有路径，失败保持可查询状态。新增接口通过同源协议传播。实际迁移、重启、并发和双宿主验证由任务承接。
