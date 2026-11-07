# 调查依据

## 当前事实与复用选择

本轮以`cc285ad`源码和正式规格为据，只有只读调查，没有新业务实跑。`openspec list --json`起点无活动change；上一轮附件更正已归档提交。经验记忆查询没有相关命中，不作为依据。

- `packages/protocol/src/library.ts:49`的集合只有id／name／可选parentId；`:663`的saveCollection既创建也按id覆盖，不带观测修订或明确库身份。
- `packages/library/src/catalog.ts:882`按直接父项过滤后分页；`:903`保存核非空200字符及祖先循环，随后覆盖JSON并递增库修订。无集合精确读取、独立修订或稳定更正结果。集合表只有id及权威JSON，见`schema.ts:133`。
- `apps/desktop/src/renderer/src/workbench/library/CollectionNavigation.tsx`逐个展开分支、每页25，按scope保存折叠／页码；只提供导航，没有编辑。`LibraryTab.tsx`的现有创建表单只提交name及可选parentId。不能为选父拉平全树。
- `packages/library/src/catalog-query.ts:57`按集合身份检查条件对象，成员查询来自source.collectionIds，不按父关系递归继承。保存搜索保集合身份；仅更名／移动无需改查询定义、题录或正文索引。库修订变化继续使原结构化查询和全文分页依据失效。
- `organization.ts`仅负责题录成员与标签，不承担集合结构；复用它的成员写法会无谓推进题录修订并伤害后续撤销依据。本片独立结构更正只改集合JSON。
- `record-receipts.ts`已经提供全库请求命名空间、输入相等核查及持久结果；`attachment-details.ts`和`saved-searches.ts`已有小接口深模块，可复用事务及宿主授权接缝，但不抽象通用编辑框架。
- `apps/kernel/src/manual.ts:2517`附近集合操作尚是直接转调；新增精确读取／更正／核查须采用邻近受信任调用保护，Agent不因旧接口可调用而免除工作域信任和库send。创建接线同步核对这一准入。

```mermaid
flowchart LR
  N[集合导航 按分支分页] --> Q[library.collections]
  F[库管理 创建表单] --> S[library.saveCollection]
  Q --> C[LiteratureCatalog]
  S --> C
  C --> T[collections JSON 无独立修订]
  I[题录collectionIds] --> K[CatalogQuery 按稳定身份过滤]
  T --> K
  D[保存搜索definition] --> K
```

图仅表示当前已读源码关系，不是拟议操作已经可用。测试复用`literature-catalog.spec.ts:253`集合／修订用例及后续直接父级分页用例，`library-organization.spec.ts`成员／撤销，`library-search*.spec.ts`条件对象及保存搜索，`library-record-migration.spec.ts`迁移保护，`tests/ui/library.spec.ts:722`附近集合树与双宿主选择。旧测试构造任意父级时用saveCollection(id)覆盖，实施时需改为新受保护更正或直接从父到子创建，不能保留无修订写后门来迁就夹具。

## 影响方案的未知项与实验

本片只更正名称及父关系，不实施集合移除，避免在没有确认的情况下选择删除子树、重挂子集合、清理成员或改写保存搜索。现有按成员身份过滤语义保持，移动不自动包含子集合条目，同名集合不合并。

旧无修订覆盖存在绕开新CAS的路径，必须收敛：saveCollection保名称及可选父项创建，传id不再被接受；已有集合统一走显式新更正。scout只读核对确认，带id静态调用仅在测试，仓库生产UI只创建；但公开RPC／Agent schema原来接受id，仓库外调用仍可能使用，不能声称没有契约影响。实施会明确拒绝这种旧输入，并同步工具描述、映射及夹具，不保留绕过保护的分支。主线抽查catalog、schema、UI创建及查询消费者，与报告一致。

当前事实足够选取JSON增量迁移、同库短事务CAS及既有回执，无新增依赖或外部资料实验。深祖先链、相互并发移动、授权变化、回执丢失、备份副本及UI有界分页属于确定方案后的实施验收，不提前用静态阅读宣称通过。

## 结论与承接

沿[proposal](proposal.md)以已有集合更名及移动形成独立业务片。集合权威留library，单一叶契约、精确读取、更正及结果核查隐藏授权／修订／循环／事务细节；工作台只管理当前编辑及分层目标选择。调查发现开发说明和两份计划仍指向已归档附件change的活动目录，规划时校准链接。没有需要额外产品选择的阻塞，完整文件及验收清单进入design／tasks；实施待方案确认。
