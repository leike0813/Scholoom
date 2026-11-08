# 实现设计

## 变更总览

沿[调查](investigation.md)复用现有数组关系与唯一草稿，先修复共享关系维护，再交付题录之间的有界UI路径。

```mermaid
flowchart LR
  Section[原详情相关文献分区] --> Read[既有library.list get及删除事实查询]
  Section --> Draft[LibraryContents唯一题录草稿]
  Section --> Locate[同库单条定位及返回原范围]
  Draft --> Update[既有library.update]
  Update --> Relations[library私有关系维护]
  Purge[既有LibraryTrash永久清理] --> Relations
  Relations --> DB[同一SQLite 关系 历史 修订]
  DB --> Events[原变化通知及有界刷新]
```

## 方案与接口

### 共同权威与兼容

公开DTO仍为`LibrarySource.relatedIds`及`library.update{sourceId,revision,metadata,tags,collectionIds,relatedIds}`。不增加关系表、关系种类、迁移或第二个写入口，旧版本关联完全保留。跨端类型仍从protocol派生，原同库、信任及read／write／send边界保持；人工整理独立于harness。

在library内集中维护两类动作：`reconcile(before, requestedIds)`完成旧新边核对、隐藏旧边保留及互反更新；`erase(sourceId)`在原purge最终数据库事务内清理入向边。这是私有Module的Interface，不对外暴露数据库或新增包；复用原source历史／写入适配，不另造当前题录仓储。公开读取继续使用原活动检查；维护隐藏关系时只内部读取已存关系字段，不能借此向用户或模型交付已回收正文。

reconcile先计算实际新增和移除，原有已回收／已删除身份可保留或明确移除，新增身份必须活动。只对实际变化的对端修改relatedIds，保其其他当前字段；保持原统一题录保存语义。预检双方现有100项限额和安全修订，在任何写入前完成校验。任一失败回滚完整题录和关系更正。缺失旧对端不创建替代记录，不用同名题录补位。

永久清理按真实入向关系筛选身份和关系字段，包含已回收对端，不假设旧数据一定对称；不把全库完整题录拉入JavaScript。对不符合既有限额的异常旧关系明确诊断，不能静默截断清理。实际更正经原历史写入并递增对端修订；清边与删除目标正文／记录的最终数据库阶段同事务。复用原purging／pending／稳定回执和接续机制，不新增清理任务系统。已有旧悬空数据不在启动时批量修复；读取按删除事实诊断，用户可明确移除。

### 有界UI和唯一草稿

新增`RelatedItemsSection.tsx`替换当前页复选框拼装。它消费当前库、题录身份、`chosenRelated`和回调，只拥有查询、分页、已读题名及加载状态；所有可编辑关系仍由LibraryContents的同一草稿拥有。删除旧`relatedCandidates`占位构造，标题改为“相关文献”。已有关系与候选分别每页25项，候选用原library.list的有界查找；按身份去重，跨页选择不丢失。已知回收项从普通关联行隐藏但保留在草稿；旧缺失项用原删除事实区分已删除和需核查，提供明确移除，不显示内部ID。

读取固定库和对象，发出前、返回后核对原库身份与当前读取代次。get/list原端口没有本片新增的库参数，消费端使用当前连接状态及library.status核查，不能把重连后的同ID副本当原结果。只读当前关系页及候选页；折叠取消消费，通知只重读当前页，错误不清空关系。题名只是当前页读取投影，不成为可编辑关系权威或持久证据。

定位沿唯一选择及原CatalogItemPane：明确单条定位模式，主列表当前可见范围为精确get得到的一条题录，不把隐藏题录塞进原筛选选择。保留进入前的原查询／分页；返回退出定位并重读原范围。原CatalogSelection继续以当前明确可见身份管理唯一选择；现有对外range仅支持普通／结构化搜索，定位期间不贡献虚构的搜索范围，返回后恢复原查询贡献，不增加协议形状。定位时优先读已保存原relatedIds中的明确对象；新增未保存关系不冒充已确认关系。

相关勾选继续进入metadataDraft、chosenRelated及saveDetail；不触发写入，不在导航时重基原修订。原library.update没有持久请求回执：本片保存失败保稿，原修订不自动推进，显式重读仍需保护输入；不增加自动重试或根据当前值猜测某次请求成功。完整请求核查机制仍属未来题录保存专片，不用新关系界面虚构该能力。

```mermaid
sequenceDiagram
  participant U as 用户
  participant S as 相关文献分区
  participant D as 唯一题录草稿
  participant C as 共同客户端及library
  U->>S: 明确查找并选择页外B
  S->>C: 当前库有界list及get
  C-->>S: 当前页题录或实际错误
  S->>D: 更新A的chosenRelated
  U->>D: 明确保存题录
  D->>C: library.update 原修订及完整草稿
  alt 依据失效或对端不可新增
    C-->>D: 原子拒绝 保留草稿
  else 提交成功
    C-->>D: 实际题录修订
  end
  U->>S: 点击已关联B
  S->>C: 核原库及B活动状态
  C-->>S: 明确单条定位或失败
  U->>S: 返回原列表
  S->>C: 按原条件及页码重读
```

## 文件变化

| 文件 | 变化 |
| --- | --- |
| `packages/library/src/source-relations.ts`（新增） | 集中互反、隐藏旧关系、两端容量／历史及永久清理；内部复用同库写入适配。 |
| `packages/library/src/catalog.ts` | 原update接入维护规则，保持公开DTO、统一CAS及其他字段；删除重复边更新循环。 |
| `packages/library/src/trash.ts` | 原purge最终事务接入关系清理，保护已回收对端恢复及原接续。 |
| `apps/desktop/src/renderer/src/workbench/library/RelatedItemsSection.tsx`（新增） | 有界关系题名、查找及跨页选择，原草稿回调和明确定位。 |
| `LibraryTab.tsx`、必要时`CatalogSelection.ts`／`CatalogItemPane.tsx` | 替换原候选拼装，接入单条定位／返回；保留唯一选择、右栏拥有者及草稿，不新增工作台骨架。 |
| `tests/kernel/literature-catalog.spec.ts`、`library-trash.spec.ts` | 扩互反移除、非传递、隐藏关系保存、永久清理、容量、旧草稿及备份恢复。 |
| `tests/ui/library-related-items.spec.ts`、`tests/fixtures/library-related-items/playwright.config.ts`（新增） | 复用原静态产品服务和双宿主夹具，验证页外选择、定位返回及草稿保护。 |
| `docs/ui-design/README.md`、`docs/development.md` | 实施时更新相关文献称谓、界面动作和验证入口；正式规格只在完成后的sync流程更新。 |
| `.scratch/domain-development/library-foundation-plan.md` | 仅维护本change链接和完整C批剩余边界，不另存进度。 |

不删除现有文件。预计无protocol字段或schema迁移；若实施发现必须新增公开接口或迁移，先回到方案核对，不用临时全库投影掩盖缺口。

## 验证与风险

先扩原领域测试形成明确失败，再修复共享关系维护；外部Zotero只作为固定源码和测试定义oracle，不加载旧应用为依赖。使用真实SQLite验证互反增删、A-B-C非传递、隐藏B期间保存A并恢复、活动及回收对端的永久清理、晚到CAS、容量与撤权；备份恢复确认身份、材料和关系随副本保持，旧备份不被清理修改。模拟旧悬空或单向边只用于兼容诊断场景，不以新实现自身输出定义预期。

UI用至少超过一页的题录，跨集合及筛选外目标，验证两端草稿、未发送指令、定位返回、刷新、加载失败和迟到结果。先构建且等待完成，再冻结产品运行Browser和真实Electron；静态服务使用隔离数据目录及独立端口，结束核自有进程。实看浅深主题、窄右栏、键盘和焦点，沿现有token，不新增视觉系统。

类型／构建直接调用既有node_modules/.bin，避免pnpm重新解析依赖；运行相关Biome、架构及OpenSpec严格检查。关系删除和反向修订安排独立审查，依据真实结果再写delivery。Windows/macOS、干净安装、分发与真实模型不在本片本地验收范围。

## 待办边界

用户已确认实施，实际成果和验证沿[delivery](delivery.md)。题录之外的note／attachment关系、批量关系、拖放、合并及完整题录请求回执，继续保留在基础计划，不能以本片完成宣称Zotero全部关联能力已齐。
