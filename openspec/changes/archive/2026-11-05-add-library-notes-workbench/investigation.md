# 调查依据

## 当前事实与复用选择

静态核对基线1be5fc3及正式literature-catalog、attachments、reading和workbench-resources规格。`catalog.ts`库版本6，升级前数据库备份、独立副本恢复和权限权威均已存在。`schema.ts/readingRecords`保存绑定材料版本的记录；`readingRecord()`通过原材料核对访问。它们保持原状，不迁移成库笔记。

`LibraryTrash`按对象保存状态、修订、可信操作者和持久请求回执，purging先落库再清理；父题录回收通过读取核查使子附件不可用，恢复不改变独立子状态。本次复用相同规则管理笔记。

`ResourceAccess`经broker注入窄领域接口，当前只有项目文本可写。`project-ui.tsx/FileEditor`已有共享正文草稿、迟到回执保护和源码／可视编辑，但writable及身份匹配限定项目／附件，需要正式扩展。资源key和tab相等判断也须增加笔记分支。不另建编辑器。

```mermaid
flowchart LR
  UI[LibraryTab 和共同 FileEditor] --> Client[共同客户端]
  Client --> Manual[ManualApplication broker]
  Manual --> Catalog[LiteratureCatalog]
  Manual --> Access[ResourceAccess]
  Access --> Catalog
  Catalog --> Trash[LibraryTrash]
  Catalog --> DB[SQLite 和托管材料]
```

协议`libraryToolMethods`及harness runtime按方法装配工具；新增方法需同时更新生成映射、宿主提供者、架构声明和editor资源端口。现有静态产品服务`tests/fixtures/report-product/server.mjs`可复用，双宿主隔离配置参考library-trash，不启动开发服务器。

## 失败边界与结论

正文采用不可变修订Markdown文件，写完文件后在同步事务中复核授权、父状态和修订，再发布元数据指针。失败留下未引用候选，不覆盖既有正文；不以文件存在推断提交成功。读取前后核对实际指针；缺文件、非法编码或外改明确报错。备份从数据库快照复制其引用正文，副本恢复保留对象身份并重新授权。题录永久删除按页清理附属笔记，批注来源快照不建立反向项目引用。

依用户提供绝对路径读取codebase-design及DEEPENING：将文件发布、CAS和读取保护集中在library notes深层module，调用方不管理原生路径。现有测试提供真实SQLite、文件、RPC和双宿主夹具；新增稳定行为回归在tasks落实。无阻塞问题，基于上述已核实事实制定方案。未进行运行验收。
