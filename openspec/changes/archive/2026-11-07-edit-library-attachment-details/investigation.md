# 调查依据

## 当前事实与复用选择

基线 `5c7809b`，2026-11-07。以下为代码及既有交付的静态核对；本次未运行应用、业务测试或模型，不能据此声称新功能通过。原用户未跟踪工件保留。

| 事实 | 来源及设计影响 |
| --- | --- |
| 现有附件只能摄取、读取、重定位和回收，没有名称／用途／移父接口 | `packages/protocol/src/library.ts` 的 `libraryAttachmentSchema`、`fileSchemas`；`AttachmentsPanel.tsx` 的附件行。`library.update`只改题录，不能复用为附件写入口。 |
| 附件具有稳定id、materialVersionId和必填sourceId，name来自文件基名 | `packages/library/src/catalog.ts:1902–1955`；`material-files.ts` 的StoredMaterial。未给父项时创建旧文件名候选；本片保留这些候选及既有身份。 |
| 用途和父项同时存在索引列与权威JSON，活动附件内容唯一键是sourceId／purpose／storage／hash | `packages/library/src/schema.ts:156–173`。更正须同事务保持列与JSON一致，碰撞拒绝；不能沿摄取的reused分支合并。 |
| 显示名参与格式判断 | `catalog.ts:1320–1322`用name选择EPUB／HTML；`packages/editor/src/resource-access.ts:183–207`用name构造共同资源format；`fulltext.ts:478,666,693`用title选择覆盖及PDF／文档提取分支；`AttachmentsPanel.tsx:307`以name选择阅读入口。需要统一改用不可变原文件名，不能只修解析器或限制用户必须保留显示后缀。 |
| 全文标题和分组从当前附件、父题录联表读取，basis仍是materialVersionId | `packages/library/src/fulltext.ts:61–65`。信息更正递增库修订，当前查询更新名称与归组；正文片段不因显示名更改重建，旧分页须按原修订拒绝。 |
| 阅读历史包含形成时sourceId及独立attachmentId／materialVersionId，分析也有独立父项和来源 | `catalog.ts:1553–1555`、`schema.ts`的readingRecords；`analysis.ts:109–111`。移父只改附件当前关系，不重写已保存阅读、笔记或分析归属。 |
| 分析原文状态将当前父项与历史题录不同直接判为changed | `catalog.ts:223–234`的sourceStatus。独立方案审查发现此P2遗漏；需在只读诊断中按附件／材料版本与当前父项核可用性，历史归属不改写。新分析接纳的original校验仍核实际所属题录，不放宽该发布准入。 |
| 阅读保存当前取解析开始时父项，并在更正旧记录时重写sourceId | `catalog.ts`的saveReadingRecord在异步解析前读取material，提交构造record仍使用该旧值。开放移父前需改为新记录在提交处取当前附件，旧记录保留原sourceId；实际取文和权限复核保持。 |
| 回收／恢复依赖当前父项和同一唯一键 | `trash.ts:377,406–422`；更正只接受活动附件及活动原父项、目标题录；恢复仍检查碰撞。新增更正请求的可清理正文不能漏在永久删除之外。 |
| 库已有稳定请求与跨恢复保护 | `record-receipts.ts`共享请求命名空间和输入核对；`organization.ts`提供原子更正模式；`trash.ts:245–274`清理既有题录更正请求正文。扩展原机制，不另建通用事务／日志系统。 |
| 当前库版本v10，迁移前已有副本，托管文件按附件id归属 | `catalog.ts:282–295,2118–2140,2355–2384`。可用增量JSON迁移填原文件名及信息修订，不重建材料／父关系、不移动文件。独立恢复保旧库出处，不能认领原库写回执。 |

```mermaid
flowchart LR
  U[AttachmentsPanel 现有查询与打开] --> C[同源library契约与宿主]
  C --> L[LiteratureCatalog]
  L --> A[attachments列及StoredMaterial JSON]
  A --> N[name兼作显示与格式依据]
  N --> E[editor共同资源format]
  N --> D[EPUB及HTML解析选择]
  A --> F[全文当前名称与父项归组]
  A --> T[回收恢复及内容唯一键]
  A --> R[阅读记录的形成时来源]
```

图表示当前源码调用和数据依赖，不是新增更正接口已经存在的证明。主线抽查格式判定、全文联表和回执清理；scout补齐接口、UI与测试事实。记忆查询未命中相关经验，不作为设计依据。

可复用测试：`literature-attachments.spec.ts`覆盖材料身份、用途摄取复用、重定位与备份；`library-trash.spec.ts`覆盖附件／父项回收恢复；`resource-access.spec.ts`、`document-reading.spec.ts`及`literature-reading.spec.ts`覆盖真实资源、解析与历史；`library-fulltext*.spec.ts`覆盖当前来源及分页修订；`tests/ui/attachments.spec.ts`覆盖摄取、附件列表、下载和重定位。新增断言针对信息更正和旧引用不变，不重写这些模块测试。

## 影响方案的未知项与实验

方案所需关系方向已经由[C1后续关系决定](../archive/2026-10-30-complete-library-organization/design.md#后续关系方向)确定。本片只移动已有有父附件，sourceId仍必填，不引入可空关系、新材料身份或新ResourceRef形状；新独立附件及其库身份引用迁移保持后续范围。所有更正与核查请求显式带实际libraryId，不以当前窗口替换所属库。

无需额外实验即可选择最小方案：不可变originalName与可编辑name分开；信息修订独立于材料版本；库内同事务CAS与回执；唯一键碰撞拒绝。旧数据的原name可直接作为originalName，首次信息修订从1开始。真正迁移、并发、未知响应、撤权、移父后删除恢复和新显示名下解析效果由实施任务实测。若实际发现另有格式消费者，沿同一原文件名事实源修正，不增加格式推断fallback。

## 结论与承接

选择已有附件的局部更正，不更改原字节、路径、内容hash或材料版本。新增一个库内AttachmentEditor深模块，隐藏事务、授权、修订和回执复杂性；宿主、GUI与Agent共享其契约。复用原迁移、回执、资源和列表接缝，无依赖准备或服务安装前置。

开发说明仍有指向上一轮活动change目录的链接，而当前change已归档；本轮更新所属说明时一并校准该引用，不重写旧交付历史。实际实施仍待本方案确认，验收与未验范围届时写delivery。

独立只读方案审查认为本片可独立实施，发现分析sourceStatus的父项比较遗漏；已补对应`library-analysis-results`增量规格、设计及任务2.2。复核确认该设计P2关闭，历史归属和新接纳保护没有被放宽。该结论仅覆盖方案一致性，不是运行验收。
