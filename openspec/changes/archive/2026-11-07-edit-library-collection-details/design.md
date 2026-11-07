# 实现设计

## 变更总览

```mermaid
flowchart LR
  U[既有集合导航 编辑与选父] --> P[protocol 集合叶契约]
  H[人工宿主与Agent工具] --> P
  P --> E[CollectionEditor]
  E --> C[collections 权威JSON及修订]
  E --> R[RecordReceipts 原请求及before after]
  E --> V[库修订及局部通知]
  C --> Q[直接父范围分页及精确读取]
  Q --> U
  C --> B[迁移前副本及独立备份恢复]
  S[成员与保存搜索 持稳定集合身份] --> C
```

目标见[proposal](proposal.md)，现状与复用依据见[investigation](investigation.md)。主工作区单线实施，原生辅助可承担分离夹具，不重建工作树。主线负责共享契约、迁移、授权、跨模块整合及最终验收。

## 方案与接口

### 集合权威与创建入口

新`packages/protocol/src/library-collections.ts`作为集合schema及操作的唯一事实源；现有`library.ts`聚合并重导出，所有调用方仍用LibraryInputs／Outputs，通用client不新增包装。原`LibraryCollection`加入正safe-integer `revision`，初始1；`parentId`仍可省略表示根，无额外路径、成员、后代副本或结构修订列。

库v11→v12增量迁移在原JSON补revision，沿现有Drizzle journal及`before-migration-v11.sqlite`保护；不改集合身份或source.collectionIds。现有库损坏／迁移失败行为保持，无读时fallback。创建保留`library.saveCollection({name,parentId?})`，删其id入参及覆盖分支，空白／长度沿非空200字符规则。新增集合总是新身份／revision1，显式parentId必须存在并通过祖先核对。旧schema带id请求被拒绝；直接catalog调用也做同源校验，不能绕过broker。测试用旧覆盖构造树的地方改用新更正，唯一UI创建表单继续复用。

同名合法，不引入名称唯一约束。集合移动保原成员与子集合，既有精确成员搜索不变，也不重建全文正文。针对集合祖先的核对在同一短事务进行，跟随实际父链并用visited拒绝循环；一次最多1000个祖先，超出返回resourceLimit，不遍历全库找后代。创建及更正共享此实际规则，避免两处不同防环。UI不必预先加载所有后代来过滤，最终是否合法由权威判断。

### 共同操作与深模块

| 操作 | 输入与结果 |
| --- | --- |
| `library.collection` | `{libraryId,collectionId}` → 当前LibraryCollection。read及精确库身份保护。 |
| `library.editCollection` | `{libraryId,requestId,collectionId,expectedRevision,changes:{name?,parentId?:id|null}}`。至少一个明确字段；省略父项保持，null回根。 |
| `library.collectionEditResult` | `{libraryId,requestId}` → `{libraryId,outcome:CollectionEditReceipt|{requestId,state:'notFound'}}`，只读。 |
| `library.collections`扩展 | 保原分页／parentId，增加可选libraryId／observedLibraryRevision，结果增加libraryRevision；旧调用继续当前库查询，新选父显式绑定库。limit默认25最多100。 |

`CollectionEditReceipt`包含原libraryId／requestId／collectionId；committed含applied或unchanged、revision、有界before／after集合快照、可信actor与时间；rejected含error，不复制题录正文。单个名称及两个小快照有界，不另建集合历史框架。规范化name仅用于保存，稳定请求比较原冻结输入，不把不同原输入归一成同一请求。before／after及actor供后台核查，不直接堆进产品页面。

新`CollectionEditor`隐藏集合读取、创建、祖先校验、更正CAS与回执，接口只承载实际用到的五个操作；`LiteratureCatalog`沿现有装配绑定同一db、recordAccess、advance和notify，不把逻辑散到宿主或UI。它使用RecordReceipts新`collection-edit`种类，复用全库命名空间。旧回执kind及source永久清理需核对：集合请求顶层collectionId，不能误按sourceId清理。新增回执无源删除钩子，集合移除不在本片。

更正顺序为实际库read／write和schema→查原请求／出处→相同请求返回原结果→同一事务重核授权和库身份→精确读集合／expectedRevision→验证最终名称及实际祖先链→更新集合JSON、集合revision和库revision→同事务写回执。业务OperationError在尚无对象写入时记录rejected；数据库写入异常整事务回滚并抛真实错误。结构／授权／身份准入失败直接拒绝，不伪造受理。applied才改变集合／库修订及发布结构变化；所有新增持久回执（含unchanged／rejected）均标dirty进入自动备份，不为它们伪造集合变化。修改catalog的现有dirty seam仅提供所需标记，不依赖额外碰巧发生的写入。

该备份标记采用原meta中的内部`collectionReceiptsRevision`，每次新回执同事务推进，`lastBackupCollectionReceiptsRevision`记录备份起点。启动及备份结束同时比较它与库修订，防无结构变化的回执重启后被遗漏，以及备份期间新回执被错误标为已备份；不作为公共集合或查询修订。

查询和重送先核当前库和原receipt.libraryId，再核相同输入／种类，避免恢复副本认领原结果。Agent actor由CallContext绑定；工具输入不能传操作者。人工不依赖harness，Agent执行前后沿邻近受信任操作检查原信任、有效执行及库send，原生模块最终核read／write。旧创建handler也补齐同一准入，不借其无libraryId参数扩大新编辑能力。harness从同源操作声明生成工具，仅新增实际消费的architecture权限。

```mermaid
sequenceDiagram
  participant U as 工作台或Agent
  participant H as 宿主及broker
  participant E as CollectionEditor
  participant D as SQLite与原请求
  U->>H: 更正 原库 原集合 观测修订
  H->>H: 原调用身份 信任及授权
  H->>E: 冻结输入及可信actor
  E->>D: 核原请求及当前结构
  alt 原请求已有结果
    D-->>E: 原回执
  else 冲突或成环
    E->>D: 仅拒绝结果
  else 可更正
    E->>D: 集合及修订与回执同事务
  end
  E-->>U: 结果或传输未明
  opt 结果未明
    U->>H: collectionEditResult 原请求
    H->>E: 当前read及原库身份核查
    E-->>U: 原结果或notFound 不重放
  end
```

### 现有导航与草稿

在CollectionNavigation的集合行提供具名“编辑集合”，打开导航区域内单一编辑表单；不让每个树节点常驻独立编辑器，不新开第四栏。传真实libraryId、enabled／readable／writable与当前库revision；全部题录不出现集合编辑动作。编辑可针对未成为题录筛选的集合，但不隐式切换当前筛选。

新`CollectionDetailsEditor.tsx`复用`.ui-form`、既有drafts及反馈：名称、当前父项及明确目标，显示保存摘要。选父从根层开始，只读取当前层25个集合；进入子层和返回上层采用当前浏览路径栈，列表分页绑当前库修订，选择某父项或“根集合”后显式保存。不是一次拉取1000项再在DOM筛选；原导航只展开已打开分支。祖先标题用精确读取及已选择路径，不为构建标签扫描全库。长链超过权威预算明确报错，未知父级不自动改根。

草稿key沿配置／workbenchInstanceId／libraryId／collectionId，保存时冻结generation及requestId。未知或协议无法确认时保pending，允许继续改文字但禁新保存，只读核原请求；notFound保pending。旧组件卸载后迟到结果读取最新共享草稿、匹配原请求，只合并原对象结算与修订；不同代次保后续输入。更正移出当前分支后保外层反馈和待核编辑对象，可从原编辑入口继续核查，不以节点卸载丢请求。明确冲突保输入，用户重读可刷新依据，若选择采用当前值会清草稿则先确认。复用既有确认／焦点模式，不提取未被第二消费者需要的通用状态机。

当前筛选集合仍以原id，名称更新，原成员页及选择按现有局部通知重读。编辑成功不得自动选择新父项或清空题录／指令草稿；结构分页依据变化只重取该加载范围，不全树展开。UI规范在实现前更新文献集合段落，浅深和960窄窗口采用既有导航／侧栏折叠。

## 文件变化

| 文件 | 变化 |
| --- | --- |
| 新`packages/protocol/src/library-collections.ts`；`library.ts`、`business-types.ts` | 集合schema与创建／查询扩展、三个共同操作及派生映射；不复制DTO。 |
| 新`packages/library/src/collections.ts`；`catalog.ts`、`schema.ts`、`record-receipts.ts` | CollectionEditor装配、移入原集合实现，统一祖先验证、CAS、快照回执及dirty保护；移除原无修订覆盖。 |
| 新`packages/library/src/migrations/0011_collection_details.sql`及journal | v11→v12集合JSON补revision1，沿升级前副本和现有失败保护。 |
| `apps/kernel/src/manual.ts`、`packages/harness/src/runtime.ts`及必要`architecture.json` | 人工／Agent共同接线、执行与库send保护，只有实际调用需要时更改消费声明。 |
| `workbench/library/CollectionNavigation.tsx`、新`CollectionDetailsEditor.tsx`、`LibraryTab.tsx` | 行编辑、单一持久草稿、分层有界选父、局部刷新及原筛选；现有创建继续原体验。优先复用公共样式。 |
| `tests/kernel/literature-catalog.spec.ts`、`library-record-migration.spec.ts`、`library-organization.spec.ts`、`library-search*.spec.ts` | 迁移／成员／保存搜索保护与旧调用校准；只补相关行为。 |
| 新`tests/kernel/library-collection-details.spec.ts`及必要RPC用例 | 库权威独立验证、双客户端防环／冲突、真实重启与丢响应、权限及副本。优先复用现有RPC夹具。 |
| `tests/ui/library.spec.ts`及最小`tests/fixtures/library-collection-details/playwright.config.ts` | 扩集合树产品路径，复用已有静态产品server和两宿主fixture；隔离输出。 |
| `docs/ui-design/README.md`、`docs/development.md`及两份域计划 | UI先写目标交互，实施后记入口与实际交付；计划只链接本change，不复制任务。校准附件归档链接。 |

没有依赖新增或删除文件计划；既有saveCollection实现搬入深模块后删除catalog冗余逻辑。旧测试fixture和生产调用一起校准，不为过渡保留第二套写路。

## 验证与风险

- 先扩现有测试明确定义旧结构保护，再实现迁移和新操作。真实v11样本覆盖根／多级／同名集合、成员、回收题录、附件及旧回执，核v12、迁移前副本及失败不就绪。
- 域测试核联合更正／回根／省略／trim／unchanged、旧修订值相同仍拒绝、自环／后代环／损坏链／1000祖先预算、跨种类请求冲突、错库与read/write撤权；相互移动用独立客户端经同一权威事务核最终无环。对比原题录revision、成员、子集合、材料字节及保存搜索定义，查询结果仍按同一集合身份。
- 真实RPC覆盖Manual无harness、无窗口Agent（受控模型HTTP）、传输丢已提交回执、进程重启及原结果核查；库send／信任／read撤权不回退为notFound。更正后真实备份到独立副本核原请求拒绝，含仅unchanged／rejected回执之后的备份收录，防dirty遗漏。
- UI从原导航编辑，更名／移动／回根，当前筛选仍同id，至少27个同层目标证明25+2分页且无全树预读；按结构变化核旧分页拒绝。扩现有双宿主测试验证冲突、撤权、未知刷新、切集合与迟到结果、键盘焦点、浅深及窄空间实际画面。
- 使用现有Node工具入口运行相关包构建、desktop／tools类型、只读Biome、架构、strict OpenSpec及diff。固定desktop构建后用静态服务和真实Browser／Electron验收，不启动开发服务器、不装依赖或使用真实模型／用户库，检查并收回本轮拥有的进程。
- 本片有契约变化、迁移和并发风险，安排独立只读审查规格及实现；必要验收前保持tasks未完成。大库验证针对新增祖先读取及分页，以有界访问证据为准，不重复未变化正文负载矩阵。

## 待办边界

集合移除、批量成员产品入口、拖放与复制另行承接C余项；独立附件、合并及在线能力仍按原计划。Linux本地通过不代表Windows／macOS、干净安装及分发包验收。用户已明确“开始实现”，实际状态及验收沿同一delivery维护。
