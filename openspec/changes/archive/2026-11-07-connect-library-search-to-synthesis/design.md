# 实现设计

## 变更总览

```mermaid
flowchart LR
  F[FulltextSearch 明确来源动作] -->|原ref及basis| C[共同ContextItem草稿]
  L[library 全文权威] -->|真实命中| F
  C -->|用户明确发送| H[harness 普通Agent]
  H -->|按用户范围查询| L
  H -->|既有工作流请求| K[kernel 交接核验]
  K --> G[已注册综合Graph及审核]
  G -->|按当前授权读取| R[共同资源权威]
  R -->|实际正文及范围| G
  G -->|受保护创建保存| P[项目报告及过程]
```

方案依据见[investigation](investigation.md)。本片补结果入口与整合证据，复用既有深模块：共同草稿隐藏接收者与可靠受理复杂性，库隐藏版本和读取复杂性，综合Graph隐藏取材、审核及交付检查。模块Interface均已有实际消费者，不增加交接仓储、统一搜索包装器或空的能力层。

## 方案与接口

### 1. 来源动作及草稿

`FulltextSearch`调用既有`useContextContribution`。每项命中旁增加普通“附加到指令”按钮，包含可访问的来源名称；点击同步构造`{kind:'resource',itemId:crypto.randomUUID(),ref:hit.ref,basis:hit.basis}`，经`appendContextItems`追加。此动作不读取整个材料，不带quote、position、用户未填写的comment或手写研究问题；资源项在原检查器可说明／移除。保持原结果排序、分页、来源打开和正文／题录模式职责。

从`context.items`检查同ref且同basis的任何已附加项，存在则显示“已附加”且不再次追加；用各ref类型的身份字段与basis比较，不依赖JSON字段顺序、题名或只比较hit.key。不同basis保留原项，可另附当前版本，不自动替换。只遍历最多16项与当前页结果，不扫库或其它DOM。不要为这一局部转换建立公用抽象，若实现只需一个局部纯比较函数则留组件文件。

共同provider不可用时禁用动作；实际接收者、连接、归档及发送准入继续归共同session。附加与可发送分别表达，不把写草稿当成发送授权。失败依据append返回值及现有contextError，显示行内反馈；成功不清指令、不切会话、不打开overlay遮挡来源。切接收者后按当前provider重新派生状态，旧闭包由原session拒绝。不为此修改Workbench骨架或引入查询结果实时贡献，正文模式继续清除隐藏题录贡献。

协议事实源保持`fulltextHitSchema`、`contextItemSchema`和`resourceEvidenceSchema`。尤其附件ref只有attachmentId／materialVersionId，不能私加libraryId；原库身份仍由现有宿主原材料核验绑定，不从UI自述建立可信证明。笔记ref保留自身libraryId。无Schema、生成映射、迁移、架构授权或依赖变化。

### 2. 现有Agent与科研交接

按需要在`runtime.ts`既有全文工具描述内补充：命中是材料发现线索，明确研究问题后经原工作流发现／加载／启动，材料取`ref/basis`，不从quote构造“已读”。不把完整科研流程塞进工具描述，不以精确字符串测试提示词。实际步骤、审核和交付继续由原Graph承载。

产品整合选择已注册`scholoom.project-literature-synthesis@2`，开放配置不变。显式资源项由普通Agent提取；直接检索分支必须先收到真实`library_searchFulltext`返回，再从其中提取合法来源，不能从测试预置materials绕过消费。原启动materials仅1—10项，@2审核最多15份候选（含运行中新增），共同指令仍可附16项；超相应容量时由Agent解释并澄清／缩小，不静默截断、分裂成多个调用或改用@1。原图@1不变，不重写现有记录。

```mermaid
sequenceDiagram
  participant U as 用户与全文结果
  participant C as 共同指令
  participant A as 普通Agent
  participant K as 宿主
  participant G as 既有综合Graph
  participant R as 材料及项目权威
  U->>C: 明确附加原资源项
  C-->>U: 原草稿与可检查引用
  U->>C: 研究问题及明确发送
  C->>A: 原指令与显式引用
  A->>K: 原稳定工作流请求
  K->>K: 原执行退出后核当前授权与材料
  alt 已取消或依据失效
    K-->>C: 原请求诊断与已有成果
  else 核验通过
    K->>G: 精确既有版本与ResourceEvidence
    G->>R: 实际正文读取及过程保存
    G-->>U: 证据审核报告与等待
    U->>C: 原审核选择明确发送
    C->>G: 原等待接续
    G->>R: 保存选择、综合报告及过程
    G-->>C: 实际角色及交付检查
  end
```

新会话续做引用原报告／过程和新发现材料，重读后解释影响；@2对调用开始前既有报告更新的保护保持，采用新报告目标和新过程目标保存后续成果，原成果放`prior`并如实保留限制。不能把测试切@1当作@2安全接续通过。仅在用户明确要求时关联既有研究任务，普通综合不自动建任务。

### 3. 诊断与独立交付

局部入口以共同草稿检查器、行内成功／失败及现有材料打开诊断；内核沿原工作流请求、`research.graphCalls`、真实run、contentReads和角色保存回执。报告审核沿原ReportView日志及等待／消费事实。查询保持只读，无新增诊断端点。测试中分别核草稿、可靠受理、工作流交接、图实际取材、审核消费和保存，避免将“Agent说安排了”当作完成。

## 文件变化

| 新增／修改 | 目的 |
| --- | --- |
| `apps/desktop/src/renderer/src/workbench/library/FulltextSearch.tsx` | 逐项原资源附加、同版本去重及共同失败反馈；原打开动作保持。 |
| `fulltext-search.css`（确有布局需要时） | 两个来源动作的有限换行，复用现有token，不为按钮造新视觉系统。 |
| `packages/harness/src/runtime.ts`（必要时） | 沿现有工具说明澄清搜索与综合取材的交接，保持工具及权限装配。 |
| `tests/ui/library-fulltext.spec.ts` | 扩附加、重复命中、满草稿、移除／刷新／切换与原来源打开，复用现有静态夹具。 |
| 新`tests/kernel/library-search-synthesis.spec.ts` | 真实普通Agent查询→消费结果→交接、来源保护及无工作台分支；复用受控HTTP与原图夹具。 |
| 新`tests/fixtures/report-product/search-synthesis.spec.ts`；修改同目录`run.mjs`、`playwright.config.ts` | 给现有真实报告产品runner增一个组合场景，双宿主验证附加→@2审核→保存及新会话接续，不复制安装和服务接线。 |
| `tests/fixtures/report-product/server.mjs`、`README.md` | 新场景先启动模型内核、首次bootstrap请求才装配既有产品中间件，避免启动普通内核后再替换；记录场景及有界诊断入口。 |
| `tests/model-kernel.ts` | 受控内核停止时复用既有配置停止核查，尊重已安装报告的关闭期限，再确认原子进程退出；不以普通10秒子进程期限替代报告收尾合同。 |
| 新`tests/fixtures/search-synthesis-model.ts` | 复用既有模型夹具，解码实际工具结果并消费真实搜索命中；生产结果不能由预置材料身份直接满足。 |
| `docs/ui-design/README.md`、`docs/development.md` | 实施时先写来源动作规范，再更新诊断与真实验证入口。 |
| `.scratch/domain-development/library-foundation-plan.md`、`parallel-development-plan.md` | 本轮链接到本change；实施后以同一tasks／delivery追踪，不改整个F批完成边界。 |

不计划删除文件，不变更权威正文、数据库和协议。已有用户未跟踪进度工件保留；历史归档delivery含当时“未提交”状态，提交事实由当前Git及计划链接核对，不重写历史以制造一致。

## 验证与风险

- 先扩现有全文UI用例，笔记／HTML命中实际附加并检查持久指令ref／basis，重复同资源片段不增加计数，同名独立对象保持；满16项时追加失败且原文与项不变。复用共同草稿既有延迟、刷新和接收者闭包测试，不重复为内部实现写测试。
- 内核组合用真实库、broker、harness及worker，先通过原权限明确准备合成索引，测试模型只能从实际检索工具结果选来源。无工作台分支必须不依赖context快照。缺覆盖时验证没有prepare调用和伪完成；反例只给搜索摘录、没有图正文读取，不能usable。撤send／撤项目信任、修改笔记basis、删除材料及交接前取消分别核原请求、模型请求次数和无替代新图。
- 主产品场景用同一关键词发现可判定笔记与HTML附件（例如可比条件下42与17、差值25及各n=1限制），并有同词不同条件的排除来源。用户经结果附加、共同发送、@2实际审核与选择后核真实contentReads、原库绑定、4角色、独立读回报告及过程。测试外部HTTP响应从实际发送上下文及读取回执组装，不直接写项目产物。
- 关闭／重开审核报告核原选择草稿，确认期间至少一次重启核原调用等待、不自动推进；新会话补一份来源、读取旧成果，并按@2新目标及再次审核交付、原文件保持。组合覆盖中失败项不能仅用旧单模块通过替代。
- 使用`tests/fixtures/report-product/run.mjs <installed.json> search-synthesis`扩展入口，复用已安装报告系统服务。实施前核安装健康、隔离目录、端口及进程归属；不可用时保留具体阻塞，不降版或改用模拟报告，不自动安装。无需启动开发服务器。
- 画面检查浅深主题、窄空间、键盘焦点、结果独立滚动、长题名动作和成功／容量错误。静态构建后固定产物，Browser及真实Electron串行，结束只停止本轮自有执行并核stopped。
- 检查实际变化包构建、desktop／tools类型、变更文件只读Biome、架构及严格OpenSpec和diff；定向回归为原全文、context贡献／草稿、研究handoff和@2选择保护。无底层性能路径修改时不重复1k／10k负载；若引入新读取、订阅或扫描则先消除，再按实际风险复验确定性门槛。
- 主Agent负责跨模块整合与最终验收；原生只读独立审查重点为来源保真、后台授权、取消／未知和无缓存替代。真实模型质量、Windows／macOS、分发及干净安装分别保留未验边界。

## 待办边界

本阶段不增加语义召回、分析／主题检索、结果自动综合、自动准备索引或图版本，不完成整个F批。其它文献基础余项沿原文献计划；新产品范围和任何依赖／系统安装变化先交回具体方案。
