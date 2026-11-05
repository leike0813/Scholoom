# 实现设计

## 变更总览

```mermaid
flowchart LR
  LibraryUI[库独立笔记和题录笔记入口] --> Contract[protocol library-notes]
  Tools[harness 文献工具] --> Contract
  Contract --> Host[宿主 broker 可信身份]
  Host --> Notes[LibraryNotes]
  Editor[共同 FileEditor] --> Access[ResourceAccess]
  Access --> Contract
  Notes --> Store[同库元数据与不可变Markdown修订]
  Trash[既有 LibraryTrash] --> Notes
  Backup[既有备份和副本恢复] --> Store
```

## 方案与接口

library提供notes/note/createNote/saveNote，从ReadingRecord创建由createNote可选recordId和recordRevision明确请求。笔记UUID由调用方稳定生成；元数据包含可选sourceId及完整来源快照，正文另存。saveNote要求expectedRevision和正文basis，标题更正可同次提交。协议为唯一DTO源，模块掌握文件与事务，宿主仅绑定可信principal，GUI与Agent共用操作。正式ResourceRef为`{source:'note',libraryId,noteId}`，basis绑定正文文件实际状态及笔记修订。

正文使用库私有notes/<noteId>目录下不可变UUID.md文件；新文件sync后在同步事务中复核CAS及宿主可信授权闭包再发布指针，修订表仅登记已提交文件。未提交候选保留供诊断，不自动重放；永久清理等待本对象在途写入后清理其候选及修订，并核对目录自身归属、拒绝符号链接。每个删除由platform固定短命Node入口执行：子进程工作目录绑定对象目录，先核对BigInt dev/ino，再按单层文件名相对删除；不重新解析原父路径，不继承Node加载变量。启动失败、超时和目录替换保留pending及现场，删除前后继续复核授权和目录，不能将未知结果认定未删除。读取以非阻塞方式打开，随后核普通文件类型、容量及读取前后状态；特殊文件不能阻塞仓储停机。已提交正文摘要用于检测库外改动及核对副本字节，不作为身份或项目反向映射。备份按快照中已提交版本复制，不复制任意目录。历史内容不提供额外产品编辑入口，但纳入恢复与永久删除。

共同笔记视图使用现有源码与Markdown预览。其修订依据随正文草稿持久保存；dirty刷新不重绑同文新修订，保存后只有与原保存回执basis相同的重读结果可以推进依据。项目专用排版与依赖项转换不借笔记取得项目访问权。

```mermaid
sequenceDiagram
  participant V as 共同编辑器
  participant R as ResourceAccess
  participant L as LibraryNotes
  V->>R: ref 原basis 正文
  R->>L: 条件保存和可信调用身份
  L->>L: 写新Markdown候选并sync
  L->>L: 再核授权 父状态 修订和正文依据
  alt 依据有效
    L->>L: 事务发布元数据及修订
    L-->>V: 已保存新依据
  else 冲突或撤权
    L-->>V: 明确拒绝 保留旧权威与草稿
  end
```

父题录回收沿既有读取阻断，恢复不改子笔记独立状态；purge沿LibraryTrash按页处理子笔记文件与元数据，删除历史保留。无反向项目表。副本新库身份使旧ResourceRef失效，笔记身份、修订与来源不变。

## 文件变化

- 新增`packages/protocol/src/library-notes.ts`，修改library、resource-contracts/resources、生成调用映射及architecture相关注册。
- 新增`packages/library/src/notes.ts`和0006_notes.sql；schema/journal/catalog/trash接入持久化、升级、备份恢复和生命周期。
- manual宿主提供者及editor ResourceAccess正式增加笔记资源；harness沿libraryToolMethods注册同源工具。
- 共同resource-controller、tab-state、project-ui增加身份与可写分支；库ReadingSection提供有界独立／子笔记列表及创建，ReadingRecordsPanel提供转换，来源快照在笔记视图核查与打开。
- 先更新docs/ui-design/README所属规范，后实现；更新docs/development实际入口。
- 新增必要notes领域／RPC回归及双宿主用户路径；复用既有trash与资源验证夹具，不新增依赖。

## 验证与风险

从真实SQLite、Markdown、broker和RPC核对创建、CAS、撤权、批注转换、父子删除、永久清理、v6迁移和独立副本。运行相关kernel测试、类型、架构、生产构建，再固定产物做浏览器／Electron操作与画面核对。外部模型可受控替换，仅证明工具接线；不把模型质量当功能判据。Linux本机不代表其他平台分发。旧历史备份可能仍含已永久删除正文，不承诺安全擦除。

## 待办边界

完整阅读专项、全文检索、朗读、重复合并、线上获取及持久Digest由后续独立变更承接。
