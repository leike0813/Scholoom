# 实际交付与交接

## 当前状态与成果

本变更已完成，任务8/8。`scholoom.literature-analysis@1` 沿宿主及worker同源注册，TypeScript LangGraph落实阶段、等待与保存；语义经共同AgentConsumer、根预算和指令消费，确定性Python桥复用源runtime，项目领域保存实际成果。完整分析、score_only、无可映射引文及源校验失败后的明确接续已有真实内核证据，浏览器／Electron自然对话入口已通过；该层外部模型边界为受控响应。独立CLI另以真实MiniMax完成评分、缺源错误及无模型重新渲染，不将合成内容的成功扩张为新增科研质量结论。

独立应用位于 `packages/research/workflows/literature-analysis-graph`，保留完整源包快照、实际StateGraph、源runtime调用、独立批次模型上下文、Python／CLI共用工厂、运行说明与契约映射。模型额度恢复后，完整分析与score_only均从原失败现场接续完成，源运行时返回error:{}。用户审阅原文及结果后确认效果可接受、继续开发，本次真实样本任务1.4据此验收；下节内容审查观察保留，不作为后续开发阻塞，也不将所有观察归因为模型。

源包独立提交 `c5951a302ef052dee67f8acec2ca570eda4b7851`，runner 1.2.0；上层 zotero-agents 检查时提交 `2b4d611c8`，许可 AGPL-3.0。源文件未为通过测试而修改。框架适配保留源四字段、阶段、公开产物与失败停止；第三方解析诊断的通道适配见应用 CONTRACT.md。

## 实际验证

缓存验证环境经用户授权建立于 `/home/joshua/.cache/scholoom/literature-analysis-graph/venv`；未更改共享 Python 环境或在项目创建虚拟环境。已安装 LangGraph 1.2.16、LangChain 1.4.7、LangChainAnthropic 1.7.9、CLI 0.4.37 及源运行依赖。

- 技能的 inspect、copy、check_graph 已执行，check_graph 通过。
- 缓存解释器运行 `-B -m pytest -q tests/test_literature_analysis_graph.py tests/test_model.py`：最终12项通过，覆盖真实源 runtime 的受控 score_only、缺源失败、重新渲染，参考文献候选作者选择及显式语义修正，以及替身覆盖的分批推进、错误和恢复控制。替身不证明科学内容或完整实际调用通过。
- 源包既有 unittest：5 项通过；源测试有 SQLite ResourceWarning，源快照保持不变。
- 缓存环境的 `langgraph validate --config packages/research/workflows/literature-analysis-graph/langgraph.json` 通过。后续临时CLI服务已按用户对明确启动请求的“继续”答复运行，具体实跑如下。

### 独立CLI实跑

仅本机 `127.0.0.1:6395` 运行 `langgraph dev --no-browser --no-reload --host 127.0.0.1 --port 6395`，关闭LangSmith tracing。首次factory同步`os.getcwd`被服务BlockingError拒绝，未调用模型，现场 `/home/joshua/.cache/scholoom/literature-analysis-graph/runs/cli-score-6lo5jwd7/state.json` 保留。将CLI工厂改为async并通过asyncio.to_thread装配同一make_graph，保持阻塞检查启用。

修复后 `/runs/wait` 使用用户指定MiniMax中国区端点、环境变量Key和MiniMax-M3.1-Flash，分析明确无实证结果的合成methods note，`result.error:{}`、公开评分schema校验通过，其他分析产物路径为空。1次实际模型调用，8688输入／2083输出token，模型20.151秒；6.0分仅为该合成样本输出，不作科研质量结论。原文在 `cli-score-6lo5jwd7/paper.txt`，请求／成功state／literature_score.json位于同目录 `retry-async/`。沿完整state显式finalize重新渲染，结果相等且新增模型调用0；`rerender-state.json`保留。缺源样本 `cli-missing-ubtx6enn/state.json` 返回FILE_NOT_FOUND，模型调用0，无公开评分。CLI测试覆盖评分及错误／渲染，完整论文分析证据沿Python独立实跑与产品内核分层提供。

本轮服务已按实际PID收到SIGINT并正常退出，端口已释放；`.langgraph_api`为CLI生成缓存并加入忽略，不清理或提交其内容。应用check_graph复验通过，Python16项回归通过。

### 生产接入验证

- `protocol/literature-runtime.ts` 为窄命令及有界JSON输出事实源，execution/research内部映射与生成类型同源。research原生适配只接受所属执行身份，沿原Evidence复查版本／授权；过程目录归项目／会话／原指令，受理前保存pending，同身份只核原回执。解释器由宿主 `literature-runtime.json` 显式配置，无凭据下发或自动依赖安装。`node_contract.py` 复用确定性表单映射，产品桥不导入LangGraph／模型SDK。
- `pnpm --filter @scholoom/protocol build`、research／harness／kernel对应build通过；`pnpm exec tsc --noEmit -p tsconfig.tools.json`、`pnpm check:architecture`及`openspec validate convert-literature-analysis-to-graph`通过。定向Biome覆盖本次接线，未以先前存在的全仓lint错误认定本次新增失败。
- 缓存解释器 `-B -m pytest -q tests/test_literature_product_runtime.py tests/test_literature_analysis_graph.py tests/test_model.py`：**16 passed**。产品桥覆盖实际源评分、拒绝覆盖原DB、非法批次key、空语义finalize及无效plan后的修正准备。
- 设置 `SCHOOLOOM_LITERATURE_PYTHON=/home/joshua/.cache/scholoom/literature-analysis-graph/venv/bin/python` 后，Playwright内核定向运行 `literature-analysis.spec.ts`、`literature-runtime.spec.ts`、`managed-process-stop.spec.ts`、`managed-commands.spec.ts`、`process-admission.spec.ts`、`research-module.spec.ts`、`resource-creation.spec.ts`：**36 passed**，输出 `test-results/literature-integration`。内部图、进程、broker、SQLite和项目文件真实；HTTP模型为明确合成外部替身。完整样本含Alice Example (2024)一条合成文献，按源预切包复核core／metadata／citation并保存六公开产物与process。unmapped变体保留参考文献、正文使用未映射[999]，源正式空引文提交后交付仍可用。评分非法{}先等待，查询不触发模型，明确“继续核查”后完成；全部模式核模型实际收到启动正文。
- 窄runtime实跑核原输入版本变化、权限撤回、原操作不同输入拒绝、取消后名额释放及未知回执不重放；重复等待者自身取消不影响原操作。失联控制器仍保留unknown及占用，脱离父进程的后代仍在释放前停止。已发布创建在登记／完成回执丢失、重启及文件替换时保持核查边界。
- `SCHOOLOOM_LITERATURE_PYTHON=... node node_modules/@playwright/test/cli.js test --config tests/fixtures/literature-analysis/playwright.config.ts`：**2 passed**，最终复验浏览器29.2秒、Electron37.9秒。使用6393静态产品夹具，真实renderer、自然对话、流程发现／交接、工作台状态及领域文件读回；无需用户选择图或填写JSON。截图位于 `test-results/literature-ui/literature-analysis-score--a2fbf-s-from-natural-conversation-ui-{browser,electron}/literature-analysis-completed.png`，主代理已看Electron画面。未启动项目开发服务器，未新增UI结构。

源码主要变化为kernel注册图及宿主配置、protocol窄契约与生成映射、research的确定性原生适配和构建资源、harness可信回调／收尾，以及共同platform的停止回执确认。完整模式检查全部六类源产物，每个已返回角色均经领域保存、关联及读回核查；score_only只保存score与process。目录须已存在，项目文件不覆盖；未实现库级Digest。

真实模型严格使用用户指定的 `MiniMax-M3.1-Flash`、`https://api.minimax.cn/anthropic` 和 `MINIMAX_CN_API_KEY`，无供应商替换。适配采用服务所需 adaptive thinking、effort low，模型技术重试0。样本为 Sandve 等（2013）Ten Simple Rules for Reproducible Computational Research 的公开 PDF，SHA256 `35648a3880bdd8bf30e8212a3847b7bd35f504ee5ccbd1ad3856d206acd181db`。

真实运行与失败现场均保留在 `/home/joshua/.cache/scholoom/literature-analysis-graph/runs/`：

| 现场 | 实际结果与范围 |
| --- | --- |
| `full-pdf-clean-uvoriosz` | 计划、Digest、评分已在源过程库保存，公开最终产物尚未完成；参考文献校验曾拒绝作者边界。不能将内部评分或草稿计为完整科研交付。 |
| `score-pdf-64vmen5q` | score_only 首次语义提交的两处证据摘录不匹配原文，源校验拒绝；未通过。 |
| 两目录旧 `graph-live-repair-state.json`／`graph-evidence-repair-state.json` | 初次接续均返回429，供应商明确报告 Token Plan 用量达到上限（2056）；当时停止继续调用。后续恢复后的新现场见下表，未覆盖这些旧证据。 |

### 额度恢复后的真实接续

用户撤回临时改用 Responses／gpt-6.1-sol 的要求，确认 MiniMax 额度恢复后要求重跑。实际仍使用原 MiniMax 配置，没有切换供应商或端点。先检查无遗留图执行，再接续两个独立过程库；每次模型请求的输入上下文、原始语义草稿、耗时与用量均保留在对应 reruns 目录，不含密钥。

| 现场（位于上述 runs 目录） | 实际结果 |
| --- | --- |
| `full-pdf-clean-uvoriosz/reruns/20261104T053422Z` | 模型请求成功，作者边界校验仍拒绝，保留失败。 |
| `score-pdf-64vmen5q/reruns/20261104T053421Z` | 两处摘录修正为剩一处原文匹配失败，保留失败。 |
| `full-pdf-clean-uvoriosz/reruns/20261104T053742Z-a296d9` | 显式候选作者选择适配后，core→metadata→两个引文批次→全局总结→源最终渲染完成，六个公开文件均实际生成；本次5次模型调用，70666输入／4816输出token，模型耗时43.396秒。 |
| `score-pdf-64vmen5q/reruns/20261104T053740Z-07b8b1` | 仅修正剩余失败摘录，沿源锁定表单提交后完成；仅评分路径非空，其余四路径为空。1次模型调用，8324输入／141输出token，模型耗时2.259秒。 |

本轮含前两次失败共8次模型调用，98571输入／6008输出token；不将以前被终止执行的未知消耗加进来。上述成功是原流程的显式修正接续，未声称新目录首次从头执行通过。

已按源原有 schema 核对最终 result、references、citation_analysis、literature_matching_metadata 与 literature_score；评分校验沿源使用 `{literature_score:公开评分对象}` 包装，全部通过。所有非空产物路径绝对且可读，两份 result mirror 均与图最终 result 相等。完整产物包括 digest.md、references.json、citation_analysis.json／md、literature_matching_metadata.json、literature_score.json。引文分析仅覆盖声明的 Introduction 第11–23行，包含14项，不表示全篇引文分析。

先前多栏纯文本中的摘录不连续、评分草稿缺字段、源 next_action 内外命名不同、PDF 解析器污染 JSON 输出通道均有失败依据；已分别调整输入转换、语义表单填充、源 status 路由及通道适配。早期参考文献控制错误导致重复 prepare 和大量重复提交，该自有执行已终止，未完成调用的累计消耗无法可靠重建，不补造总量。当前按成功提交返回上下文推进，并新增相关控制回归；修复后的真实接续结果与内容审查分别记录，不扩大验收结论。

## 审查与问题处理

生产接入经过辅助代理的原生边界只读诊断、继承主模型配置的独立图审查及父代理实际验收。已修正：Python命令先停净再登记主执行停止、重复等待者响应自身取消、旧／新回执统一UTF-8字节校验、空可映射引文沿源正式空提交推进、启动指令正文进入语义上下文。独立审查复核这些改动无未决P1／P2；静态审查不代替上述执行证据。

组合验证曾26项通过、1项score_only因停止未确认而失败，保留源pending且未重放。最小实验为短进程自然退出时宿主忙100ms，旧机制20/20错误判unknown；将exit改close的尝试会等待不结束，已撤回。最终修复是控制端发送stopped后保持IPC，宿主收到回执再断连确认，控制端随后退出；5次短进程回归及最终36项组合通过，原无回执失联保护仍通过。失败与取消现场未以自动重跑业务操作掩盖。

合成空参考文献样本暴露源版本无法推进references／metadata的问题，未改源快照或造假空成果，改用明确含一条合成引用的样本验证完整生产接线。该源限制与“有参考文献但无可映射引文”的自有适配缺陷分别处理。首轮完整夹具metadata漏status导致源拒绝，按源明确枚举修正夹具后通过。

独立审查代理只读核对 PDF 第4页、归一化原文、全部产物及源过程 DB；主代理抽查其关键结论。审查曾建议不通过整套产物质量验收，摘要主体可单独接受。用户随后确认本次效果可接受并授权继续开发；以下作为后续质量与源实现评估依据保留，机械执行结果和科学判断分别记录：

- **参考文献错误**：共25条，与原文数量一致；19条多作者条目只保留第一作者，15条页码范围退为首页。原文[14] Piwowar、Day、Fridsma三人仅剩HA Piwowar；[15]丢失Heroux姓氏；[20]三位作者合为一个元素。这些缺陷已在源 reference_api_resolutions／reference_items 存在，模型只复核源分配的4个未解决条目，对自动接受的API结果未纠正。源 reference_api.py 使用 first-page 优先，原候选边界校验还会拒绝无损拆分，需与转换适配问题区分。
- **评分适用性错误**：两次都识别为 other／社论，但完整评分仍因缺少未声称的实验对照／定量规模扣分；score_only则以建议读者公开数据代码的段落评价本文数据代码可用性，并将参数记录建议计作实际参数披露。78.8／80.8均不能作为可靠质量结论。61处评分摘录中60处可原样定位，另1处把As a minimum改成At a minimum，源匹配校验仍接受，不意味着所有摘录逐字准确。
- **匹配元数据错误**：datasets包含GenePattern、Galaxy、Sweave等框架或工具；原文没有在这些数据集上进行实验。
- **引文用途与范围**：14项均有声明引言范围内的正文标记；局部用途把同段论述扩张给某条引用，时间线文字与所属条目有错配。未读被引论文全文，不能将这些用途当作独立论文摘要。
- **源公开字段丢失**：14个role_in_context均为null，关键引用的key_reference_reason也丢失，而citation_items.metadata_json.metadata内有非空内容；源citations.py嵌套保存与runtime_db.py取顶层字段不一致。生成图没有覆盖原产物来掩盖此问题，完整源快照保持不变。

候选作者适配增加 reuse_prepared_authors 语义选择，避免模型声称保留边界却重新拆分数组；不改写模型明确提供的作者修正，不证明候选科学正确。独立审查还证明模型在含漏姓的候选上错误选择了直接复用，因此这一适配解决了运行时边界失败，未解决参考内容质量。引用 API 的 Semantic Scholar 429 是来源警告，已与恢复后的模型调用情况分开记录。

参考文献适配控制记录原子替换保存成功源响应，支持新适配器接续；与源 SQLite 提交之间仍有崩溃窗口，见应用 README。评分证据修正需完整原 state/payload。未把单独应用直接注册成绕过生产权限、预算或进程隔离的工具。

## 未完成事项与下一步

本变更tasks已完成并按用户要求归档；全阶段后续范围如下：

1. 模型额度阻塞已解除，用户已验收本次样本并要求继续。后续质量评估保留上节观察；源快照保持保真，不手改产物／DB，源实现修订与本项目适配问题分别处理。产品接入已交付，运行入口及限制见开发说明。
2. CLI已取得实际加载、真实MiniMax评分、缺源和重新渲染证据，仅收尾本轮服务。
3. 生产接入及Linux内核／双宿主验收已完成。解释器仍由宿主显式准备；Windows、macOS、实际分发包及额外真实模型产品任务未验，不将本轮Linux合成样本推广为跨平台或新增科研质量结论。
4. 全阶段计划中的库笔记与合并、格式／引用、在线摄取及持久 Digest、交互报告生产整合尚未完成，本变更不替代这些任务。

用户已授权继续开发及缓存依赖安装，以上授权继续有效；未提交代码、未切换分支。
