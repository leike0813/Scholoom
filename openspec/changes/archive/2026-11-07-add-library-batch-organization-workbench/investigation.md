# 调查依据

## 当前事实与复用选择

调查基线为`dev@eff1fdc`。以下是当前源码与测试定义的静态核对，不是本变更的运行结果。

| 已核事实 | 来源与对本片的影响 |
| --- | --- |
| 选择已有稳定身份与观测修订；普通和结构化查询均贡献同一选择快照，页面大小25，不含其他页 | [LibraryTab](../../../apps/desktop/src/renderer/src/workbench/library/LibraryTab.tsx)、[CatalogSelection](../../../apps/desktop/src/renderer/src/workbench/library/CatalogSelection.ts)。复用现有items，不新建选择系统；虚拟滚动隐藏行仍在本页范围。 |
| 组织四接口已完整注册到人工宿主，共同客户端可调用；未进入Agent工具白名单 | [同源契约](../../../packages/protocol/src/library-organization.ts)、[宿主](../../../apps/kernel/src/manual.ts)、[工具白名单](../../../packages/protocol/src/library.ts)。本片只接人工产品入口，不扩大工具面。 |
| organize接收每条完整目标数组，而非add/remove意图；整组预检后原子提交 | [OrganizationEditor](../../../packages/library/src/organization.ts)。界面应先读取所选条目，在各自原数组上计算指定增减；不能给所有项赋同一数组。 |
| 请求最多100项、256KiB，可逆依据256KiB；差异分页默认25、最多100，响应512KiB | [组织契约](../../../packages/protocol/src/library-organization.ts)。预览与请求共用一份转换结果，过大明确拒绝，不自动拆批。 |
| 原结果查询只读；撤销核整条题录修订、editRevision和原库身份；副本保旧审计且不得撤销原库 | [组织实现](../../../packages/library/src/organization.ts)、[RPC测试](../../../tests/kernel/library-organization-rpc.spec.ts)。结果外包装的当前库身份不能替代outcome.libraryId或originLibraryId。 |
| 标签按精确字符串表达，数组唯一；集合身份稳定，更名不改成员 | [契约](../../../packages/protocol/src/library-organization.ts)、[集合交付](../archive/2026-11-07-edit-library-collection-details/delivery.md)。标签不自动拆逗号、裁空格或折叠大小写；集合目标用身份和名称表达。 |
| 集合编辑已有分层25项分页、浏览路径及原请求核查；不能把编辑集合结构当成员操作 | [CollectionDetailsEditor](../../../apps/desktop/src/renderer/src/workbench/library/CollectionDetailsEditor.tsx)。提取实际第二消费者需要的浏览部分，保留选父约束与原草稿语义。 |
| 共同草稿提供作用域key、订阅和writeDraft成功标记，存储不可用会退内存 | [drafts](../../../apps/desktop/src/renderer/src/workbench/drafts.ts)、[集合编辑器](../../../apps/desktop/src/renderer/src/workbench/library/CollectionDetailsEditor.tsx)。组织包按配置／工作台实例／库隔离；写前必须确认原请求在浏览器存储写入成功，否则不能承诺重载核查。 |
| 现有UI组织场景通过开发客户端提交，检查两窗选择、CSL草稿及迟到单条保存 | [library UI测试](../../../tests/ui/library.spec.ts)。尚无批量整理产品入口、结果明细与撤销重做的GUI验收。 |

```mermaid
flowchart LR
  Selection[CatalogSelection 当前页选择] -->|身份和观测修订| Tab[LibraryTab]
  Tab -->|现有产品入口| Single[library.update 单条保存]
  Test[现有UI测试客户端] -->|直接调用| Organize[library.organize]
  Single --> Broker[宿主 broker]
  Organize --> Broker
  Broker --> Authority[唯一 library 权威]
  Authority -->|libraryChanged| Tab
  Authority --> Receipt[持久回执和可逆依据]
```

图中均为现有已核关系；批量产品入口、预览和结果交互是本片新增，当前图不把它们当已实现。原组织交付沿[原delivery](../archive/2026-10-30-complete-library-organization/delivery.md)，不代替本片验收。

## 影响方案的未知项与实验

无需新依赖或外部调查即可选择接线方案。已闭合的产品选择：首片只处理当前页所选题录；同一值同时添加与移除视为意图冲突；标签逐项录入；只保留本工作台当前一份整理包与本次可逆结果，不建全局历史列表。

完整组织基线通过`library.get`按所选身份有界读取，并与原observedRevision核对；读取前后经公开`library.status`核当前库身份，不能只使用列表投影或单条表单的未保存草稿。实施时类型检查确认`library.selection/checkSelection`只在libraryModuleOperations注册，是内部模块接口，公共client不能调用，故不按原草案直接调用它们。提交仍由领域事务复核，预览不颁发写租约。若读取时已变化，保留意图并要求用户明确重新取当前选择／重读，不能静默采用新修订。

下一步仍需实际证明：持久原包与迟到结果隔离、共享集合浏览提取不破坏选父、真实双宿主路径和容量失败。它们是方案验收项，交给tasks，不作为继续泛化调查的理由。现有`pnpm exec`曾引起安装现场漂移的边界沿上轮交付保留；本次没有运行pnpm、安装依赖或启动开发服务。

## 结论与承接

复用现有选择、共同草稿、组织四接口及集合分页。新增一个集中意图转换与请求状态的局部模块及其工作台入口；不改领域数据库或Agent工具契约。无阻塞问题，异常、数据保护与真实画面由本变更tasks及实际delivery承接。
