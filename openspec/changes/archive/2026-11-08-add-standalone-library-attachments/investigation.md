# 调查依据

## 当前事实与复用选择

基线`7b644e2`。本轮沿上一轮只读调查补核实际源码：attachments列与JSON的sourceId必填；acceptFiles生成候选ID，commitMaterial创建文件名题录；material读取强制父项。AttachmentEditor已有独立信息修订、事务与RecordReceipts，可直接扩展空父项，不另造关系编辑器。全文Current及documents已有可空父项，独立笔记的归组可复用。LibraryTrash、材料存取、备份和双宿主夹具可复用。

固定Zotero提交`ca61760225d25191d0c65acbfd0c4f12a172d263`的[attachments.js](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/attachments.js#L77-L158)支持无parentItemID导入；[zoteroPane.js](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/zoteroPane.js#L5810-L5891)在原附件上更改父项，脱离复制原父集合。元数据识别是后续操作，本片不接入。以上是源码阅读及上游测试定义依据，未实跑Zotero。

ResourceRef的library分支未绑定库，note和analysis已有libraryId。restore保留附件及版本ID而生成新库ID。新引用须加入libraryId；历史文档的旧形状需要能保留、显示诊断，而不是反序列化时丢弃。实际取材必须明确库；带已保存外层库身份的历史分析可以据此外层核查，不从当前库推断。无依据的任务、报告及tab旧引用保留待核，用户可从原库重新明确选择，不自动改写历史。

```mermaid
flowchart LR
  Import[文件导入] --> Candidate[缺父项时创建文件名题录]
  Candidate --> Attachment[附件稳定ID及材料版本]
  Edit[已有信息更正] --> Attachment
  Attachment --> Parent[读取强制核父项]
  Parent --> Reader[共同阅读及全文]
  Attachment --> Ref[未带库身份的旧资源引用]
  Ref --> Task[任务及报告持久证据]
  Attachment --> Backup[独立恢复保附件ID而换库ID]
```

## 影响方案的未知项与实验

采用显式`sourceId:null`创建独立附件，省略仍保留原候选语义；新UI明确提交null。既有批次无须重写。附件独立集合随附件保存，脱离保父集合，旧条目、材料、历史均保留。独立重复导入保不同附件身份，不按NULL父项合并；挂接到父项仍核原内容碰撞。NULL不参与原父项唯一索引符合该行为，无需人为全库去重。

源级分析继续要求题录：本片只维护原分析来源可核查，不增加无题录分析记录或自动候选。迁移只调整attachments父项列、补附件集合；阅读记录sourceId在JSON中可为null，新记录取提交时父项，旧记录用存在性判断保原null而非空值fallback。

## 结论与承接

上游补核：[item.js1944–1971](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/item.js#L1944-L1971)将独立附件集合加入新父项并从附件移除；脱离复制原父活动集合，`getCollections()`排除已回收集合。附件自身标签两方向保留，不继承父标签。本片保存附件集合及标签，关系动作不新增标签编辑入口；集合回收生命周期必须同时维护独立附件成员。已有方向足够实施，真实迁移、并发、旧ref拒绝与双宿主行为交tasks验收。无新依赖、用户数据操作或真实模型调用。
