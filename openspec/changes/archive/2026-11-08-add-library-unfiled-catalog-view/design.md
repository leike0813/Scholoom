# 实现设计

## 变更总览

沿[调查](investigation.md)，补查询条件与导航预设，复用原模块深度，不增加未分类仓储、查询服务或跨对象适配层。

```mermaid
flowchart LR
  Nav[现有集合导航 未分类题录预设] --> Apply[LibraryTab应用原查询定义]
  Editor[原高级搜索及保存搜索] --> Definition[protocol唯一CatalogQuery契约]
  Apply --> Definition
  Definition --> Query[既有library.search及CatalogQuery]
  Query --> Active[同源活动集合判据]
  Active --> DB[原SQLite分页与库修订]
  DB --> Selection[唯一列表选择与题录草稿]
  Selection --> Organize[原library.organize条件提交]
  Organize --> DB
  Apply --> Context[原structured工作台范围]
```

## 方案与接口

### 同源条件与领域规则

在`packages/protocol/src/library-search-contracts.ts`的现有fieldRules增加`collectionId / exists / boolean`；has仍为明确id。原`CatalogQuery`、保存搜索、选择范围及工具schema直接派生，不另造DTO、查询端口或特殊集合id；原library.list形状不变，无数据迁移或新依赖。

`CatalogQuery.checkCollections`只对has读取明确集合，避免把false转为字符串身份。`predicate`在原集合分支按操作符区分：has保原语义；exists查询持久成员中是否存在非回收归属，复用`collection-state.ts`的`activeCollection`，布尔false取反。只查库成员和回收状态，不读取正文或依赖投影后的数组长度，不先分页再过滤。缺失集合的候选在两种布尔条件中均保留到当前页，交既有成员投影报错，避免因过滤而掩盖损坏关系；不按名称补位或主动全库修复。

独立Module仍是既有CatalogQuery，Interface新增一个已有形状的条件，隐藏SQL和回收判断。领域测试可只装配真实库而不启动工作台／harness；失败复用invalidRequest、permissionDenied、contentChanged及resourceLimit诊断。原预算和页容量守卫继续执行，无需新增观测端口。

### 导航预设与唯一状态

在`CollectionNavigation`提供单独预设回调，当前态消费从LibraryTab已应用定义派生的导航种类，真实集合selectedId保持原含义；不把字符串`unfiled`塞进集合id，也不持久化第二份当前查询。只识别预设的明确条件形状，不推断任意嵌套布尔树语义等价。

点击预设经`applyDefinition`使用`{version:1, where:{field:'collectionId',operator:'exists',value:false}}`，退出单条定位、重置当前查询页码并清旧观察修订；不隐式叠加普通集合／标签／快查条件，清晰显示已应用范围。查询编辑继续使用原高级区域，可加题名、标签等条件并保存搜索。若原searchDraft含未应用内容，先用现有确认控件让用户选择保留或采用预设，再替换同一草稿，不无声丢弃输入。选择“全部题录”或具体集合沿原导航退出高级范围。

高级编辑器已从schema探测可用操作符，布尔输入可复用；集合的布尔选项呈现“有活动集合／无活动集合”，保留其他字段现有措辞。新增exists不能因枚举顺序改变原新建集合条件默认has；在原默认选择处明确保留合法的has优先，不复制操作符规则。

查询定义及searchDraft仍用原持久化；列表选择键、对象草稿和structured range继续沿原实现。批量组织不修改，提交后库通知重查当前页并协调退出的选择，未保存题录稿保留。相关文献定位复用上一片`locatedId`与返回读取代次，原页重读仍核当前库修订；不新增一个独立详情拥有者。独立笔记／附件仍由已有分区呈现，未分类入口不扫描它们。

```mermaid
sequenceDiagram
  participant U as 用户
  participant W as 现有文献库工作台
  participant L as 共同文献权威
  U->>W: 点击未分类题录
  W->>W: 保护未应用查询稿后应用同一定义
  W->>L: library.search 无活动集合条件
  alt 授权身份或分页依据失效
    L-->>W: 原结构化错误 保留草稿
  else 合法当前范围
    L-->>W: 当前页及库修订
  end
  U->>W: 沿原整理入口加入集合并确认
  W->>L: library.organize 原修订和稳定请求
  L-->>W: 原持久结果及变化通知
  W->>L: 重读当前有界查询页
  L-->>W: 已归类题录退出 未保存对象稿保留
```

## 文件变化

| 文件 | 新增或修改的内容 |
| --- | --- |
| `packages/protocol/src/library-search-contracts.ts` | 扩集合exists布尔契约，保has与同源派生。 |
| `packages/library/src/catalog-query.ts` | 分流布尔条件核查，复用活动集合SQL判据及原分页，不改持久成员。 |
| `apps/desktop/src/renderer/src/workbench/library/CollectionNavigation.tsx` | 新预设入口与明确导航当前态，真实集合身份保持。 |
| `LibraryTab.tsx` | 原applyDefinition接预设、保护未应用查询草稿、复用现有选择／范围／定位。 |
| `CatalogSearchEditor.tsx` | 复用布尔控件，集合语义文案及原has默认值保护。 |
| `tests/kernel/library-search.spec.ts`、`library-search-protection.spec.ts`、`catalog-context-contracts.spec.ts`、必要时`library-search-rpc.spec.ts` | 扩现有契约、分页、保存搜索和授权用例；以代表性场景覆盖新条件。 |
| `tests/kernel/library-collection-trash.spec.ts` | 扩集合回收／恢复／清理时的当前分类，保隐藏成员与材料。 |
| `tests/ui/library-unfiled.spec.ts`（新增）、原`library-search.spec.ts`及`library-related-items.spec.ts`回归 | 本片双宿主路径独立成组，复用原静态夹具、RPC gate及真实入口；保留原查询／关联回归。 |
| `tests/fixtures/library-unfiled/playwright.config.ts`（新增） | 复用静态产品夹具，选择本片及必要旧回归，不复制服务实现。 |
| `docs/ui-design/README.md`、`docs/development.md` | 实施前更新导航及查询交互规范；保统一UI入口，修正上一片已归档交付链接。 |
| `.scratch/domain-development/library-foundation-plan.md`、`research/zotero-unfiled-items.md` | 方案与上游依据链接，完整基础库缺口保持。 |

不删除现有文件，不新增包或数据库结构；必要小型内部函数放回原拥有模块。

## 验证与风险

优先扩已有测试：先用无归属、仅回收归属、混合活动／回收、活动子集合及已回收题录样本固定新条件失败，再实现在分页前查询。真实SQLite验证集合恢复和清理后的动态分类、组合条件、超过25项的分页、保存搜索重启与原修订保护；契约测试核布尔类型及原has。复用现有RPC授权场景让Agent消费相同新条件，无send时明确拒绝，以受控模型响应验证工具接线，不需要真实外发。

Browser和真实Electron用隔离配置／库及独立端口，先构建完成再冻结产物。经导航与原整理入口加入集合后核持久成员及结果退出，另核未应用搜索稿保护、题录原稿、未发指令、撤权、迟到结果和未分类第2页定位返回；可扩现有场景，避免照抄内部调用顺序或精确文案断言。截图检查浅深主题、窄窗折叠、键盘／焦点和当前范围，测试结束仅回收自有单元。

直接调用既有`node_modules/.bin`完成类型、相关格式、受影响构建及测试；架构检查、OpenSpec严格检查和diff检查沿原入口。不用pnpm重解析锁文件，不安装依赖、不启动开发服务器。未运行的必要验证不勾任务。

## 待办边界

用户已确认实施，实际结果沿[delivery](delivery.md)。完整标签选择器、跨对象未分类列表、My Publications、关系批量／拖放／合并及完整题录请求回执沿基础计划分别承接。本片本地验收不表示Windows／macOS、干净安装或分发通过。
