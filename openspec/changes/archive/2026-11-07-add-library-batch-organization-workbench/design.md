# 实现设计

## 变更总览

沿[调查依据](investigation.md)，只补现有组织权威的工作台消费者。界面意图是add/remove，领域输入继续是每篇自己的目标数组。当前选择、单条题录草稿及科研会话保持各自权威。

```mermaid
flowchart LR
  Selection[LibraryTab 当前页选择] -->|固定库和身份修订| Actions[LibraryOrganizationActions]
  Browser[CollectionBrowser 分层分页] -->|集合身份及名称| Actions
  Collection[CollectionDetailsEditor] -->|复用浏览| Browser
  Actions -->|基线和意图| Model[library-organization 局部模块]
  Model -->|同一目标数组| Preview[预览与冻结请求]
  Model <-->|原包及本次结果| Drafts[共同 drafts]
  Preview -->|共同 client| Authority[broker 到唯一 library]
  Authority -->|回执和差异分页| Actions
  Actions -->|新请求及当前代次| Revert[原撤销重做入口]
  Revert --> Authority
```

## 方案与接口

### 选择、意图及基线

- `LibraryTab`把现有`catalogSelection.items`及库状态交给整理入口；按钮不依赖主选详情，单条或多条都可用。无选择时不能新建整理，但有本地包仍能重开核查。当前页25条，上层不绕过协议100项限制。
- 打开时固定`libraryId`、`sourceId/observedRevision`及题名，只保当前一份包。列表换页、重新筛选或组织后行消失，不重新绑定包。确定结果可以明确“开始新一轮”；脏输入须确认替换，待核查不可替换。保留本次结果意味着保留其撤销入口；开始新一轮明确结束该局部入口，不建历史栈。
- `library.get`仅按本包所选身份读取完整组织字段，并逐项核对原观测修订；读取前后经公开`library.status`核当前库，连接／库切换使旧读取失效。`library.selection/checkSelection`是模块内部操作，不能由公共客户端调用，本片不为此扩大公共操作面。读取只保留需要的组织基线，不持久化整份CSL、附件或原值。并发写入仍由最终`organize`事务挡住，预览不是锁。
- 意图结构为集合和标签各自`add/remove`唯一值列表。集合由明确身份选取；标签用单值输入加入列表，可包含逗号及前后空格，原样提交；空白值和长度沿同源规则验证。相交值阻止预览，不能用执行顺序猜意图。
- 转换只在一处：原数组移除指定值，保留原有相对顺序，再追加原数组中没有的新增值。未指定字段不输出；有指定动作但结果未变仍参与本组修订核查并报告unchanged。协议仍按集合语义判定纯重排未变。不能裁掉原值来满足目标数组限制。
- 预览显示实际增减和未变项，分页25个差异行；提交复用同一转换产物。修改意图使预览失效。原基线过期时保意图、停提交，明确重新取当前选择并生成新预览；不偷偷更新原revision。

### 局部模块与共同契约

`library-organization.ts`集中意图到`OrganizationChange[]`的转换、恢复包校验及原请求匹配，供组件与小型行为测试跨同一Interface使用；不把状态判断复制到LibraryTab、工具栏和测试。组件持有读取／展示状态，通过注入的共同client执行实际操作，领域回执仍来自library。

DTO与限额从`packages/protocol/src/library-organization.ts`导入。新增的是本地草稿格式，不复制协议schema、不修改公共接口或数据库。library负责事务、身份、授权、修订及可逆依据；工作台负责意图、冻结、呈现和用户确认。无需让内核或兼容宿主掌握界面草稿，也不新增Agent工具。

### 持久原包、结果与迟到返回

复用`draftKey/readDraft/writeDraft/subscribeDraft`，键含数据目录、`workbenchInstanceId()`、库身份及固定的组织槽，和集合／题录草稿分开。包包含当前代次、冻结对象及组织基线、输入意图、已预览请求、可选pending动作及本次确定结果；不保存全库投影或所有历史差异页。

首次组织和每次撤销／重做都先把完整动作及新requestId写入草稿，`writeDraft`返回false就保稿、停发送。恢复解析核结构、同源字段、库身份、项数／请求预算；损坏包保留原存储并显示不可恢复，不当作空槽自动覆盖。storage成功仅说明浏览器写入成功，不等同磁盘落盘。请求及可逆依据预算继续由领域复核，本地不新增另一套业务限额。

成功或拒绝只在`libraryId`、原`requestId`及当前包代次仍匹配时结算；卸载后的返回可核对原存储并结算同一包，不能写入新槽或新意图。未知期间冻结原请求及输入，唯一后续操作是只读核查；notFound仍未知，不能自动重送。明确的写前拒绝可回到可编辑状态，不能把一般异常当确定失败。关闭UI不意味着取消领域已受理写入。

```mermaid
sequenceDiagram
  actor User as 用户
  participant UI as 整理面板
  participant Draft as 共同草稿
  participant Client as 共同客户端
  participant Library as 库权威
  User->>UI: 确认预览
  UI->>Draft: 保存冻结请求和requestId
  alt 本地存储失败
    Draft-->>UI: false
    UI-->>User: 保留输入并停止发送
  else 保存成功
    UI->>Client: library.organize 原输入
    Client->>Library: 同源RPC及事务核查
    Library->>Library: 全部更正和回执原子保存或整组拒绝
    alt 收到确定结果
      Library-->>UI: 原库回执
      UI->>Draft: 匹配原包后保存本次结果
    else 连接或等待结束
      UI->>Draft: 保留原请求待核查
      User->>UI: 重载后明确核查
      UI->>Client: library.organizationResult 原requestId
      Client->>Library: 只读查询
      Library-->>UI: 原outcome或notFound
      UI->>Draft: 匹配才结算；notFound保持待核查
    end
  end
```

### 本次差异与撤销重做

确定提交后用原requestId作为editRequestId读取`organizationEdit`首批；保存返回的editRevision及位置，后续页显式携带该代次。代次变化不追加旧页，提示从首批重读。只保当前页；差异始终显示原before/after，位置说明当前已应用或已撤销。

文献题名来自冻结包，集合名称优先复用本次已选目标／已取名称，对当前页差异缺失名称按不同身份精确读取并缓存；不扫集合全库。名称不可用展示“集合不可读取”等语义，内部身份留诊断。当前页异步解析遵循请求代次，不能串页。

撤销／重做只在原库、实际有变化且最新eligibility允许时提供；新动作携带最新editRevision、方向及新requestId，先持久动作后调用原`revertOrganization`。成功后重读首批明细；拒绝保留结果及原因，旧题录草稿revision不推进。未知动作同样只读核查原动作，确定后才能再执行。

`organizationResult.libraryId`、`outcome.libraryId`及明细`originLibraryId`分别核对，不用包装身份认领来源；副本旧记录仅审计。更换配置或库不自动移入旧包；测试通过副本审计结果检验GUI呈现，副本新操作须明确基于自己的当前选择开始。

### 集合浏览与普通界面

提取`CollectionDetailsEditor`中实际共用的路径浏览、25项分页、库修订绑定及失效重读到`CollectionBrowser`，两个消费者使用同一实现。编辑器仍掌握选父合法性、根目标、原集合草稿及待核请求；整理器只选择真实集合，不把根虚拟项作为成员。浏览模块不负责写入、不接收全库树、不泛化成通用对象选择框。保持原选父的有界性及失败处理。

入口沿现有工具栏，面板复用`Dialog`、`ConfirmAction`、`ui-form`及token。先更新所属UI规范，再实施；不改三区骨架／唯一右栏，不把requestId、JSON或原始协议字段放入普通页面。只读授权可核结果，写动作须read/write；状态与错误在局部可辨，不抢研究输入焦点。窄空间及键盘路径沿共同规范。

## 文件变化

| 文件 | 变化 |
| --- | --- |
| `apps/desktop/src/renderer/src/workbench/library/library-organization.ts`（新增） | 本地意图、冻结／恢复包和唯一转换／匹配逻辑。 |
| `apps/desktop/src/renderer/src/workbench/library/LibraryOrganizationActions.tsx`（新增） | 预览、原子提交、原结果核查、本次差异及撤销重做。 |
| `apps/desktop/src/renderer/src/workbench/library/CollectionBrowser.tsx`（新增） | 从既有编辑器提取实际共用的有界集合浏览。 |
| 同目录`LibraryTab.tsx`、`LibraryToolbar.tsx`、`CollectionDetailsEditor.tsx` | 接现有选择与工具栏，复用集合浏览；不复制单条表单保存逻辑。 |
| `tests/kernel/library-organization-workbench.spec.ts`（新增） | 意图转换、保留原差异、冲突／预算及恢复匹配的小型可观察行为测试。 |
| `tests/ui/library-organization.spec.ts`（新增） | 真实产品入口、两宿主、未知／迟到／草稿与撤销保护的定向场景。 |
| `tests/ui/library.spec.ts`、`tests/kernel/library-organization.spec.ts` | 原选父测试遵循有界分页，草稿测试先收起管理区再操作虚拟列表；扩原原子场景核无效集合使整组拒绝。 |
| `tests/fixtures/library-organization/playwright.config.ts`（新增） | 沿既有静态产品服务配置运行新UI测试；默认总入口也能收集新文件。 |
| `docs/ui-design/README.md` | 本地题录库段增加实际整理交互模式，实施时与画面同步。 |
| `docs/development.md` | 本轮规划先修上轮归档链接；实施后补产品入口、恢复语义及定向诊断命令，校准原“无批量GUI”现状。 |
| `.scratch/domain-development/library-foundation-plan.md`、`parallel-development-plan.md` | 本轮规划校准上轮已归档状态、当前变更与余项；不另建进度账本。 |

不删除文件，不变更依赖、锁文件、公共导出或存储迁移；共享样式已足够，除非实际新语义必需，不新增CSS token。

## 验证与风险

- 转换测试使用独立手算的不同原数组、精确标签和重复／相交意图，断言最终组织值和错误语义，不锁实现顺序或整段文案。当前组织／RPC测试继续作为领域oracle，不重写已有整套矩阵。
- 产品UI用真实共同客户端、broker、SQLite及库权威；从菜单选当前多条并预览／确认，保存后读取持久值及重新打开验证。异常仅在传输边界延迟／丢弃响应或注入受控存储失败，不用成功替身代替内部写入。没有模型调用。
- 代表场景覆盖不同原值的集合／标签增减、全未变、旧修订／回收／撤权／目标失效、请求或依据预算失败、写前存储失败、丢回执重载及notFound、迟到与多窗、撤销重做和后续题名冲突、差异代次分页与副本来源。场景可以合并，但关键保护不可只靠文案断言。
- 复验现有`tests/ui/library.spec.ts`选择／集合树／组织草稿和上轮集合编辑定向组，确认浏览提取保留原能力；每次查询数量随当前选择或当前页有界，集合翻页不混库修订。页面中用名称和语义状态验收。
- 检查按根package脚本对应工具直接执行：已有TypeScript构建／类型检查、`node scripts/check-architecture.ts`、Biome只读检查、Playwright定向内核及静态Browser／真实Electron。不运行pnpm或安装；工具不可用时说明原因，不擅自修环境。静态测试服务仅使用本轮隔离配置、输出和明确端口，不启动开发服务器，完成后收尾所拥有进程。
- 主Agent负责设计、跨模块接线和最终验收；辅助可做纯转换测试或静态夹具等有界任务。关键请求恢复、并发与撤销保护安排独立审查，审查人核契约及实跑证据。

## 待办边界

本片不开放全搜索结果操作、全局历史、Agent工具、元数据批改或集合删除；沿文献基础计划另片承接。Linux双宿主通过不代表Windows／macOS、干净安装、公开分发或既有RIS许可缺项已补齐。实际结果进入本change的delivery，规划时不提前填写。
