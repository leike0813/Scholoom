# 调查依据

## 当前事实与复用选择

2026-11-06，基线`d13eeec`。下列为当前源码静态核对，历史实跑明确另列；本轮未启动模型或产品服务，未实施功能。原生scout辅助核对综合路径，主线负责方案和最终事实核查。Experience定向检索未取得相关结果。

| 所属事实源 | 已核事实与复用边界 |
| --- | --- |
| `packages/protocol/src/library-fulltext-contracts.ts:147`及`FulltextSearch.tsx:860` | 命中已有原资源ref／basis、摘录和当次位置；结果只提供“打开当前来源”，不存在明确附加入口。无需为材料交接再造搜索结果DTO。 |
| `packages/protocol/src/workbench-context-contracts.ts:15` | 已有`ContextItem.kind='resource'`，携带itemId／ref／basis及可选comment；最多16项、整体64KiB。全文position与readingLocation并非完全同构，尤其笔记纯文本范围；本片附加整份材料引用，不伪造阅读器位置，也不扩摘录Schema。 |
| `context-contributions.tsx:28`、`business-session.tsx:110` | `appendContextItems`返回成功与否；共同草稿已经按窗口／项目／会话隔离，旧接收者闭包拒绝更新。失败保留原草稿，发送确认只清实际发送且未再编辑项。局部入口直接消费该Interface。 |
| `packages/harness/src/instruction-context.ts:41`及`runtime.ts:1065` | 受理和后续取用复核资源权限，旧附加保留原basis，不把当前版本替换到旧引用。资源项模型编码明确“请实际读取”，适合正文发现后的来源交接。 |
| `packages/harness/src/runtime.ts:3104,3513` | 普通Agent已有工作流发现／加载／启动和五项全文工具；检索描述已说明覆盖与任务核查。无需第二套业务RPC或让全文组件启动Graph。 |
| `apps/kernel/src/research-graphs/config.ts:14`、`index.ts:8`及`packages/protocol/src/research-contracts.ts:120` | 综合开放配置已经明确，@1与证据审核@2均登记；材料通过ResourceEvidence交接，不在配置里声明搜索结果或可信库身份。启动materials为1—10项；@2最多15份审核候选（含运行中新增），共同指令最多16项，三种预算不能互相替代。 |
| `content-reads.ts:75`、`project-literature-synthesis.ts:1027` | 只有真实`read_context_resource`／`read_context_document`回执进入正文范围证据；搜索、目录、base64和来源列表不能替代。note、library等沿共同ResourceEvidence与资源权威处理。 |
| `synthesis-evidence-review.ts:161` | 审核按真实来源及已读范围重新取最多1024字符，支持文本、PDF页和规范化章节；新增来源须再次审核，旧版按原精确版本接续。 |
| `tests/fixtures/research-workflow-model.ts:18` | 可复用外部受控模型来驱动普通Agent发现／加载／交接；但request由夹具直接预置，不能原样作为“Agent消费真实搜索结果”的证据。新增用例必须从实际工具结果提取引用。 |
| `tests/ui/library-fulltext.spec.ts`、`tests/ui/project-literature-synthesis.spec.ts` | 已有全文双宿主产品路径及@1自然对话／新会话综合用例；没有正文结果附加→综合的组合。优先扩现有测试，仅为组合缺口增一个独立产品场景。 |

现有链路（实线为源码已接线，虚线为本轮待补）：

```mermaid
flowchart LR
  UI[FulltextSearch] -->|searchFulltext| L[库全文权威]
  L -->|命中原引用| UI
  UI -->|打开| R[共同资源视图]
  UI -. 明确附加缺口 .-> C[共同指令草稿]
  R -->|既有附加| C
  C -->|session.send| H[普通Agent]
  H -->|既有全文工具| L
  H -->|工作流交接| K[宿主原请求核验]
  K --> G[既有综合Graph]
  G -->|实际正文取材| R
  G -->|审核及保存| P[项目报告与过程]
```

### 已有实跑依据

- [全文交付](../archive/2026-11-06-add-library-fulltext-search/delivery.md)：Linux双宿主、26个定向内核用例分组及1k／10k负载。复用索引及读取保护，不重做性能实现或全仓矩阵；这不证明尚不存在的综合交接通过。
- [综合交付](../archive/2026-10-31-add-project-literature-synthesis/delivery.md)：真实图及项目报告／过程，外部模型受控，科研质量另验。
- [证据审核交付](../archive/2026-11-04-connect-synthesis-review-report/delivery.md)：真实系统报告服务、ReportView、Browser／Electron及@2确认保存，旧成果更新保护和排除证据隔离。原报告UI实际样本为文本，PDF／章节取材有内核回归，不能推定新组合也已验。
- `tests/fixtures/report-product/run.mjs`及`playwright.config.ts`已经支持隔离系统报告安装及双宿主场景。历史已安装描述文件`/opt/scholoom-report-ad38d42c-1e99-44ea-b1d3-2b41e8f4cfcf/installed.json`当前存在；实施前通过原`loadReportInstallation`检查其当前健康，不从文件存在推定服务可用，也不自动安装替代依赖。

scout核对补充：原内核综合用例覆盖项目文本／PDF页／HTML章节及运行中采用库txt；`report-product/synthesis.spec.ts:87—117`另有@2库txt双宿主实跑，不能把内核定义中未出现库材料理解为所有验收均缺失。库笔记及库HTML经搜索进入@2的组合仍缺证，纳入本change。命中对象不是完整启动DTO，但其ref／basis已经符合ResourceEvidence；不需要新增“物化”协议或先复制原文。

## 影响方案的未知项与实验

无需新增实验即可选择复用路径：同源命中可以直接构造合法资源项，原工作流接受同一Evidence，@2现有审核和实际正文读取可以消费。尚需在实施验证的组合风险为：附加期间切接收者、同材料多片重复、满草稿拒绝、材料更新及交接期间撤权／取消、真实搜索结果进入工作流、新会话读取已有成果。分别由tasks的局部产品、内核交接及最终双宿主承担，不把静态阅读列为实跑。

为排除本机安装描述失效这一规划风险，仅在缓存中新建临时host-settings，经已构建`loadReportInstallation(directory)`验证，返回`installationValidated:true`；没有连接报告服务或启动内核，不能据此报告服务运行健康。临时配置保留于`/home/joshua/.cache/scholoom-search-synthesis-planning-20261106/config-KMTYET/`作调查工件。首次探针误传并不存在的第二参数，且目录无配置，返回false；纠正为原单参数入口后通过，前者不构成产品失败。真正服务接线仍由产品验收核对。

## 结论与承接

采用“明确原资源项→共同对话→既有综合”的最小路径。来源权威归library，科研选择与报告过程归原Graph及项目，harness维持受理、权限和执行；UI不维护新研究任务或来源快照仓储。不新增依赖、Schema、迁移、Graph版本或架构消费权限。实现前无需要扩范围才能解决的阻塞；具体方案和验收见design／tasks。
