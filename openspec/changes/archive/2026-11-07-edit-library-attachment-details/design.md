# 实现设计

## 变更总览

```mermaid
flowchart LR
  U[原AttachmentsPanel 编辑及目标选择] --> C[protocol 同源更正及核查契约]
  H[人工宿主及Agent工具] --> C
  C --> A[AttachmentEditor 库权威]
  A --> D[附件JSON及索引列同事务CAS]
  A --> R[既有RecordReceipts 原请求结果]
  D --> F[全文当前名称与父项归组]
  D --> P[originalName 不可变格式依据]
  P --> E[editor资源格式及附件阅读入口]
  P --> L[库解析及全文提取]
  D --> T[既有回收恢复及独立备份]
  D --> B[阅读保存 原历史及提交时当前父项]
```

依据见[investigation](investigation.md)，目标见[proposal](proposal.md)。采用C1已选择的身份保留方向；本片只更正已有有父附件，sourceId仍必填。ResourceRef及内容basis保持，所有新增写入和查询均显式带libraryId，不新增材料或在窗口切换时重绑定旧引用。

## 方案与接口

### 1. 权威、格式与迁移

`LibraryAttachment`新增只读`originalName`和`metadataRevision`；既有`name`成为可编辑显示名称。originalName为摄取时的文件基名，信息修订从1开始，独立于materialVersionId；sourceId继续代表当前父题录。新摄取一次保存这些值，旧库v10→v11增量迁移所有现存attachments行（含回收对象），从原value.name填originalName及初始信息修订，不改材料、hash、路径、源候选和历史。这些值只存在权威JSON，不再增加同义修订列。sourceId／purpose的既有索引列与JSON由同一库事务同步维护。

迁移沿既有Drizzle journal及升级前副本流程，失败不报告升级完成；无读时猜测字段或format fallback。备份恢复保信息修订和originalName，但沿现有新库身份及原请求出处检查。附件永久清理扩展到本片新增请求的可清理名称／用途正文，保留请求fingerprint和最小结果以防重复认领，不复制一份更正历史系统。

格式识别只读取originalName，显示和下载建议名使用name。实际消费者包括`catalog.document`、`ResourceAccess`描述及相关解析、`AttachmentsPanel`阅读入口、`LibraryFulltext`覆盖和正文提取分支；全文内部Current投影增加独立原文件名，不再以可编辑title判断提取格式。所有format相关调用方随实现搜索核对，公共格式映射继续复用现有helper。改显示名不改原文件，也不靠保留用户显示后缀保证可读。

### 2. 仅两个共同操作

在leaf契约`packages/protocol/src/library-attachment-details.ts`定义并从library契约聚合，派生LibraryInputs／Outputs、工具与校验，不手写另一套DTO或客户端包装。

| 操作 | 输入与结果 |
| --- | --- |
| `library.editAttachment` | `{libraryId,requestId,attachmentId,expectedRevision,changes:{name?,purpose?,sourceId?}}`；至少一个明确字段。name沿短名称512字符上限、用途沿现有id容量并trim／非空；不允许更改originalName、路径、字节或材料版本。 |
| `library.attachmentEditResult` | `{libraryId,requestId}`，只读查询原结果；原库已确认请求不能由恢复副本认领。 |

更正回执包含原libraryId／requestId、attachmentId及结构化状态：committed返回applied／unchanged和实际metadataRevision；rejected返回error；查询outcome另可为notFound。回执不返回原文件路径，不复制完整附件正文或完整前后材料；UI通过原查询读取当前已保存状态。notFound只表示当前观察未见该请求，未知阶段仍保留原请求，不自动另起保存。

`AttachmentEditor`使用既有库Store、授权入口、source核对及RecordReceipts。Interface只有更正与原结果查询；Implementation隐藏修订、原子性和冲突，库外调用方无需依赖SQLite或了解唯一索引。直接扩用现有回执和事务接缝，不新增通用编辑框架。

事务内顺序：核实际库read／write和原请求身份，已确认同请求返回原回执；核当前活动附件、原活动父项、expectedRevision及目标活动题录；规范化明确字段，检查最终唯一键；无实际变化记unchanged，实际变化同时更新索引列与JSON、递增信息及库修订；与回执同事务提交。旧修订不能因值相同而绕过CAS。错误不局部保存。冲突使用现有contentChanged／invalidRequest等结构化类别表达；错库沿既有instanceMismatch，权限沿permissionDenied，不加错误字符串匹配门禁。

不做异步文件访问或内容hash复算，文件不可读仍可整理登记信息。稳定请求使用既有全库命名空间，跨操作复用requestId或相同身份不同载荷拒绝。正常业务拒绝保存rejected回执；授权／库身份不成立时沿原准入拒绝，不借查询越权。

宿主在ManualApplication注册人工操作，沿broker提供领域端口；Agent进入同一契约，检查原项目信任／执行有效性和库send／read／write，可信身份由宿主绑定。工具不接受raw路径、任意SQL或客户端操作者，不要求人工操作启动执行。

```mermaid
sequenceDiagram
  participant U as 用户或Agent
  participant H as 原宿主及公共调用
  participant A as AttachmentEditor
  participant D as 同一库事务与回执
  U->>H: 明确保存 原库及预期修订
  H->>H: 可信身份及调用方授权
  H->>A: 同源更正输入
  A->>D: 当前对象 目标 唯一键 CAS
  alt 已提交相同原请求
    D-->>A: 原回执 不再更正
  else 旧修订或目标碰撞
    D-->>A: rejected 保原对象
  else 合法更正
    A->>D: 信息与库修订及回执同提交
    D-->>A: committed
  end
  A-->>U: 结果或连接未明
  opt 结果未知
    U->>H: 只读核原requestId
    H->>A: attachmentEditResult
    A-->>U: 原结果或尚未查到
  end
```

### 3. 移父的消费者与历史

原附件id、材料版本、ResourceRef、阅读位置及内容读取证明保持。只改当前附件sourceId，不更改来源题录内容或移走旧题录的其它附件，不创建题录、不批量移动、不触发重新摄取。

`saveReadingRecord`在最终保存事务内重取当前附件，新记录sourceId来自提交时父项；已有记录的更正保留原sourceId，历史也不改写。原异步取文／最终版本和授权核对保持。按附件查询阅读记录及当前读取可用性从当前附件核查，不能把历史sourceId当当前父关系。旧库笔记、分析对象仍属原题录，不随附件移动；其历史来源只保指针，删除事实仍如实报告。

分析只读`sourceStatus`不再以当前附件sourceId与历史provenance.sourceId不同直接返回changed；按原库、附件id、材料版本及basis和当前附件／父项状态核查。仅移父且原材料未变时不误报原文变化，分析本身的原题录回收保护仍保持。这里不修改`original`接纳校验中的sourceId匹配，新分析发布仍核实际父题录和可信出处，不能利用诊断放宽接纳授权。

全文使用当前父项和name联表，更正事务同步派生documents.sourceId及fragments.groupKey；在途索引发布前重新核当前父项、名称及归组，防旧任务回写旧关系。成功更正递增库修订，使旧分页拒绝；现有materialVersionId索引及片段继续复用，显式重建仍按originalName提取。删除原父项仅清理当时仍属它的对象，已移出附件及其阅读记录保留；删除当前父项仍阻断附件。移父／改用途与原恢复唯一键保持一致，恢复碰撞继续明确拒绝。已保存的研究输入／报告不追写当前名称或父项。

### 4. 产品编辑与诊断

在原附件行加入“编辑信息”，复用原表单、按钮和反馈模式，只呈现附件名称、用途及目标文献题名。目标题录经现有library.search按当前库有界查询／分页，不扫全库；选择携带内部稳定sourceId，UI不要求填ID。默认当前父项，明确选择后再保存。沿现有read-only状态禁用未经授权动作，失败与未知保留草稿，恢复只靠原回执。

编辑草稿按配置／libraryId／attachmentId隔离，复用drafts持久化；保存时快照草稿代次与原requestId，晚回执不覆盖后续输入。未知期间允许继续修改草稿，但保留待核原保存并禁用另一次提交；明确拒绝／已提交后才重新读取当前信息修订供下一次明确保存。切行或移出列表不让内嵌卸载丢掉待核请求，重新进入仍能核查。

成功时仅刷新涉及的已加载列表与当前附件，不新增全库projection或高频DOM扫描。已保存、未提交草稿、冲突和未知分别可见。移父后原行消失标为已移到所选文献，不呈现为删除；会话、输入、库tab及共同附加项保持。折叠和刷新不重放写入。

诊断复用附件详情、metadataRevision、库修订、结构化回执及原日志。能区分未发送、准入拒绝、库事务结果与列表刷新失败；UI隐藏内部请求／协议细节，后台核查保留。

## 文件变化

| 新增／修改 | 目的 |
| --- | --- |
| 新`packages/protocol/src/library-attachment-details.ts`；`library.ts`、公共映射及必要生成物 | 两个同源操作、信息修订和原文件名；read/write语义及工具聚合，沿现有生成入口形成可审查patch后用内置编辑落盘。 |
| 新`packages/library/src/attachment-details.ts`；`catalog.ts`、`schema.ts`、`record-receipts.ts` | 深模块事务与CAS、既有回执kind扩展、摄取新字段、库修订及阅读保存；分析sourceStatus区分历史归属与原文可用，不改接纳original校验。 |
| `packages/library/src/migrations/0010_attachment_details.sql`及journal、`catalog.ts`版本入口 | v10→v11增量填充，包括回收对象，保原材料及升级前副本；必要测试规格版本同步。 |
| `packages/library/src/fulltext.ts`、`packages/editor/src/resource-access.ts`及发现的直接格式消费者 | 区分显示title和originalName，保持原格式及旧索引读取。 |
| `packages/library/src/trash.ts` | 保当前父项／恢复冲突语义，永久清理新增更正请求中的可清理正文。共享source清理先核changes的JSON类型，仅遍历原数组操作，兼容新对象字段。 |
| `apps/kernel/src/manual.ts`、必要`packages/harness/src/runtime.ts`工具装配、协议类型映射及`architecture.json` | 同源人工／Agent接线；只有实际新消费权限需要时调整架构，不扩通用能力。 |
| `apps/desktop/src/renderer/src/workbench/AttachmentsPanel.tsx`及必要局部编辑文件、所属CSS | 编辑信息、目标有界选择、持久草稿／未知核查，阅读入口格式使用originalName。局部文件仅在承载独立编辑状态确有必要时拆分。 |
| `resource-controller.ts`、`tab-state.ts`、`ResourceView.tsx`、`ImageResourceView.tsx`、`shell/TabGroups.tsx` | 共同资源目标保原文件名，tab及源码模式不按显示后缀猜格式；库视图等待领域describe后按真实格式分派，图片MIME同源。未改公共样式。 |
| `tests/kernel/literature-attachments.spec.ts`、`library-record-migration.spec.ts`、`resource-access.spec.ts`、`library-trash.spec.ts`、`literature-reading.spec.ts`及受影响全文测试 | 扩现有稳定行为覆盖。深模块更正可新增单个定向测试文件，不复制旧格式／回收矩阵。 |
| `tests/ui/attachments.spec.ts`及新`tests/fixtures/library-attachment-details/playwright.config.ts` | 真实Browser／Electron产品路径；静态fixture复用现有library静态服务配置，只选本组用例及隔离输出。 |
| `docs/ui-design/README.md`、`docs/development.md`、两份文献／并行计划 | 先写编辑交互规范；实施后写实际运行与诊断入口，修上一轮归档链接漂移；计划只链接本tasks／delivery。 |

不计划删除文件或更改依赖，不增加服务安装、系统权限或真实模型调用。

## 验证与风险

- 先扩现有测试：核心案例覆盖三字段原子保存、合法无变化、旧修订、错库、撤权、目标删除、唯一键碰撞、相同请求回执及不同载荷拒绝。不要断言完整错误文案或内部SQL顺序。旧读取权限、原文件和真实材料版本作为独立预期。
- 使用托管及外链样本；原字节由测试输入独立核对。将PDF／EPUB／HTML／文本显示名改为无后缀／不同后缀，核资源format和实际有界正文；全文已准备索引无需重新提取即显示新名称及父项，再显式refresh仍按originalName提取。旧分页因库修订变化拒绝，不重复未变化的全库性能矩阵。
- 移父前保存阅读记录、阅读历史及已引用分析，移父后更正旧记录和创建新记录，受控阻塞解析验证提交时父项；核旧分析provenance不变、sourceStatus不因仅移父误报changed，新接纳仍拒绝与当前父项不符的出处。回收／永久删除旧父项、回收当前父项、恢复碰撞分别核具体原对象，不以新实现输出作为唯一oracle。新更正请求在永久删除后正文清理但原身份仍不能重放。
- 从真实v10数据库样本执行迁移，核活动／回收对象、材料文件及历史；制作更正后的备份并恢复独立副本，核新库身份和旧回执拒绝。文件读取及升级失败沿原保留，不扩破坏性实验到用户数据。
- 静态构建固定后使用真实双宿主、真实库／broker／文件、隔离配置与端口；测试未知回执只在传输边界受控丢响应，不模拟库事务。经实际编辑入口保存、移动、刷新／重启、查询原请求；核窄空间、浅深主题、键盘焦点、分页目标选择和未发指令保持。只有Agent边界的HTTP可以使用合成模型，不调用真实凭据。无需系统报告服务或开发服务器。
- 实际变更包构建、desktop／tools类型、只读Biome、架构、定向单元／内核及产品组；迁移、并发、引用及删除保护独立只读审查，确证问题修复后复验影响范围。测试使用既有Node二进制入口，不用pnpm触发依赖解析；依赖不足时保留具体阻塞并按授权处理。

## 待办边界

独立附件及可空父项、新共同资源引用的显式库绑定迁移、自动候选清理、通用合并、批量整理／撤销、物理文件重命名、正文修订及外部采集仍由后续change承接。当前已绑定身份不换库，本片所有新增写／查入口明确libraryId；不借本片完成整个C或F批。Windows／macOS、公开分发及真实模型质量不从Linux夹具推定。
