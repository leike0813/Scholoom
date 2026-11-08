# 实现设计

## 变更总览

```mermaid
flowchart LR
  UI[原附件列表和信息编辑] --> Protocol[同源library及resource契约]
  Agent[原授权Agent端口] --> Protocol
  Protocol --> Catalog[LiteratureCatalog摄取及取材]
  Protocol --> Editor[AttachmentEditor条件更正]
  Editor --> DB[唯一库SQLite及原回执]
  Catalog --> DB
  DB --> Fulltext[当前父项或附件归组]
  Catalog --> Resource[ResourceAccess库身份核查]
  Resource --> Views[共同格式阅读与批注]
  Resource --> Consumers[任务 图及报告证据]
```

## 方案与接口

复用已有Interface：`library.importFiles/importProjectFiles`及`library.attachments`的sourceId扩为string/null；显式null独立、省略导入仍旧候选。`library.editAttachment`的changes.sourceId同样支持null。附件状态携集合归属，脱离在同事务取得原父集合；挂接按基线处理集合。当前父项检查仅在非空时进行，原异常缺失父项继续报错。

存储升级v12→v13重建attachments为nullable sourceId，保原列、JSON、active和索引；补集合及标签数组，不改旧候选、材料、批次、历史。挂接将独立附件活动集合并入目标（保目标隐藏归属、历史并推进题录修订），附件清活动归属；脱离复制父项活动集合；标签留附件、不复制父标签。独立附件不同批次保身份，父项非空才执行现有内容碰撞语义。阅读JSON允许null；更正旧记录使用是否存在current判断，不用`??`把原空值变为新父项。源级分析仍须题录，只保护原成果，不扩领域。

ResourceRef libraryId为历史解析可选字段，实际新生产者均填写原库身份；资源端口和报告读取无身份拒绝，明确身份先后核对当前库。旧持久文本不回填当前库，带可信外层来源的历史分析按外层核查。UI比较与key包含库身份，旧ref保持其未核身份。任务链接增可选库身份以保旧格式，新的显式选材携原身份。

```mermaid
sequenceDiagram
  participant U as 人工或Agent
  participant A as 原附件更正入口
  participant D as 同库事务
  U->>A: 库ID 附件 预期信息修订及新父关系
  A->>D: 核授权 当前附件 目标及碰撞
  alt 依据不符
    D-->>U: 原子拒绝及原回执
  else 合法更正
    A->>D: 附件关系 集合 全文归组 修订及回执
    D-->>U: committed或传输未知
  end
  U->>A: 原请求只读查询
  A-->>U: 原结果 不重放
```

## 文件变化

- protocol/library.ts、library-attachment-details、resource-contracts、task-contracts及必要派生映射：同源输入、可空来源、来源库。
- library/catalog、schema、migrations/0012_standalone_attachments.sql及journal：创建、读取、迁移、阅读保存；attachment-details、fulltext、trash及集合清理：关系及现有消费者；不新增平行仓储。
- editor/resource-access、kernel/manual、projects/task-graphs、harness/research实际取材与任务报告消费者：原库核对，保留未知旧证据。
- desktop/AttachmentsPanel、library/AttachmentDetailsEditor、LibraryTab、resource-controller及现有打开消费者：独立入口、有界浏览、条件更正和库身份。复用styles及控件，不新增依赖。
- tests/kernel既有附件、资源、迁移、全文、回收测试和tests/ui附件夹具：扩稳定行为；docs/development、docs/ui-design及基础计划引用本change。不删除现有文件。

## 验证与风险

领域用合成托管/外链HTML/PDF及真实SQLite：独立创建不生成source、重送同批次保身份、不同批次不合并、CAS/碰撞/撤权/回收、历史null保存、全文重归组、旧v12升级及备份恢复。原文件字节为独立预期。资源单测核错库及缺ID拒绝、异步撤权、任务及报告入口。

先依赖顺序直接调用现有tsc构建并复制迁移，再跑最小领域/RPC测试；不调用pnpm解析依赖。冻结electron-vite产物后用既有静态服务夹具进行Browser及Electron路径、未知回执重载、浅深主题窄屏及焦点核查。迁移和跨模块来源保护须独立审查。

## 待办边界

在线元数据识别、通用合并、无题录源级分析、完整Zotero拖放、其他平台及干净分发依原计划；不影响本片明确的独立附件路径。
