# 实际交付与交接

## 当前状态与成果

本变更的实施和约定验收已完成，未提交或归档。用户“实现吧”及后续“继续”授权产品实现和隔离验证；未调用真实模型或操作用户文献库。基线为 `d13eeec`，原未跟踪进度工件保留。一次辅助验证意外触发 pnpm 自动解析，处理见下。

`FulltextSearch` 已接共同资源草稿：明确点击才附加原 ref／basis；按字段比较身份及版本去重，同名独立对象保持；失败沿共同容量保护反馈，保留原打开入口。没有增加协议、领域仓储或图版本。实际路径仍见 [design](design.md) 的变更总览和交接时序图。

对应 proposal 完成判据：

| 判据 | 当前证据与边界 |
| --- | --- |
| 1：明确附加与草稿保护 | 全文 UI 扩展和最终状态样式在 Browser／真实 Electron 2/2 通过，浅深／窄空间截图保留；窄屏按钮已核完整进入视口。任务 1.2 完成。 |
| 2：产品对话、真实审核与成果 | 最终第十一轮 Browser／真实 Electron 2/2通过：实际附加笔记／HTML、普通对话交接@2、真实正文、人工排除999、等待重启及四角色usable。实际正文回执分别核A=42／B=17及条件甲，不以预设结论替代读取。 |
| 3：无工作台查询后交接 | 新内核组合 8/8 通过，真实库／broker／worker，仅控制外部 HTTP；实际查询消费 ref／basis，再进入精确@1验证取材与交付。此证据不替代产品@2审核。 |
| 4：来源及授权、取消保护 | 内核覆盖改修订、删除、撤 send、撤项目信任、交接前取消及相同原指令重复核查。共同草稿／来源、原 handoff 及综合@1/@2保护组合 52/52 通过，任务 2.2 完成。 |
| 5：新会话接续 | 最终两宿主均重读首轮report／process的不同原ref及basis，实际读C=100条件乙，再次审核、另存continued成果；旧报告和过程均逐字保持，两个调用的原身份及来源分别核对。 |

## 实际验证

证据根为 `/home/joshua/.cache/scholoom-search-synthesis-implementation-20261106/`；Linux、Node 24.12.0、既有项目依赖。测试使用隔离库、项目、配置及合成 HTTP 模型，产品使用固定静态 desktop 构建和实际安装的 C/M/P 报告服务，未启动开发服务器。

| 检查 | 命令／入口与结果 |
| --- | --- |
| desktop 构建 | 在 `apps/desktop` 执行 `node ../../node_modules/electron-vite/bin/electron-vite.js build` 通过；最终局部状态样式构建见 `build-desktop-readable.log`，之后未改生产源码。 |
| 全文 UI | `SCHOOLOOM_UI_PORT=6393 node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-fulltext/playwright.config.ts --reporter line`，配置、TMPDIR及output均指向本轮cache，使用现有Electron二进制及DISPLAY=:99；最终 `ui-readable` 两宿主 2/2 通过（2.5分钟），见 `ui-readable.log`。首轮错误依赖条件性按钮，改为明确查询；HTML 关键词与题名按各测试隔离。 |
| 无窗口组合 | `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/library-search-synthesis.spec.ts --workers=1`，`kernel-final` 8/8 通过，见 `kernel-final.log`。早期对完整模型请求查找工具名误将工具目录当调用，已改只核实际 tool_use。 |
| 取消收尾 | 原 `research-handoff-lifecycle.spec.ts` 三项及新取消项，`cancellation` 4/4 通过。 |
| 受影响回归 | `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/context-drafts.spec.ts tests/kernel/context-resources.spec.ts tests/kernel/project-literature-synthesis.spec.ts tests/kernel/research-handoff-lifecycle.spec.ts --workers=2 --output <cache>/regressions --reporter line`，52/52通过（13.4分钟），见 `regressions.log`。涵盖精确取材、来源变化、审核后排除、原报告保护、等待重启、未知创建及消费回执、保存失败和取消。 |
| 数据及文件模块 | 原 `isolated-report-data.spec.ts` 17/17通过，见 `report-data.log`；`node tests/fixtures/report-program/files-check.mjs` 的9个文件加载代表通过，证据 `/home/joshua/.cache/scholoom-report-program-files/run-whiCmK`。它们不替代实际报告产品验收。 |
| 内核夹具收尾 | `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/model-kernel.spec.ts --workers=1 --output <cache>/model-kernel-stop --reporter line`，4/4通过（1.1分钟），见 `model-kernel-stop.log`；覆盖旧stop不能关接替实例、初始化失败只收自己的child、诊断IPC丢失仍保已受理执行。带真实报告安装的第十、十一轮产品复验也通过，核原child正常退出及配置stopped。 |
| 类型与格式 | harness、desktop、tools 的既有 tsc 入口通过；主线直接运行 `node node_modules/typescript/bin/tsc --noEmit -p apps/desktop/tsconfig.json` 及 `-p tsconfig.tools.json` 通过。最终正文／旧成果断言补强后tools再次通过，见`types-product-bodies.log`。10个变更代码文件只读Biome无错误、19个测试非空断言告警，见`biome-delivery.log`；最终产品文件另核无错误、13个同类告警，见`biome-product-bodies.log`。 |
| 架构 | `node scripts/check-architecture.ts` 通过：14 模块、339 文件、0 findings、0 exceptions。 |
| 产品组合 | `SCHOOLOOM_UI_PORT=6381 node tests/fixtures/report-product/run.mjs /opt/scholoom-report-ad38d42c-1e99-44ea-b1d3-2b41e8f4cfcf/installed.json search-synthesis`，最终第十一轮2/2通过（9.2分钟），见`product-eleventh.log`及`/home/joshua/.cache/scholoom-report-product/run-bXMCqs/`。两端各27次受控请求、原综合及新综合均completed／四角色／usable，cleanupErrors为空。原child四次均phase=stopped、childClosed=true、exit code=0／signal=null，全局kernel-stop最终stopped。第十轮2/2通过（9.3分钟），最终断言补强后才以十一轮签收。 |
| 规格及差异 | `openspec validate connect-library-search-to-synthesis --strict` 与 `git diff --check` 通过；当前任务进度仍不表示完整交付。 |

## 审查与问题处理

原生独立只读审查未发现生产改动的确证 P1/P2；早期发现组合测试只核来源数量、固定结论可能绕过选材，已收紧到 A/B 精确 ref／basis 集合、各来源真实正文读取及 C=100 回执。最终独审进一步发现三项测试P2：旧报告与过程可能重复指向同一身份、未核旧过程不变、首轮正文仅核共同marker。已分别补首轮真实两角色ref／basis与新会话prior的严格比较、两份旧文件原文保护、按实际读取调用ID解码正文并核各来源样本及条件。独立静态复核确认三项关闭、无新增确证P1/P2；最终第十一轮两宿主全部新增断言通过。

真实报告产品试验保留所有失败：`product-first`／`second` 的普通内核替换与控制记录锁竞争；`third` 还受到本轮诊断探针占用影响。已把新增场景的静态 bootstrap 延迟到实际请求，并先启动模型内核再打开产品，避免多启动普通内核。`fourth` 已进入页面，但动态 nth 定位在按钮改为“已附加”后移位，改为逐次点击当前 first。`fifth`（`/home/joshua/.cache/scholoom-report-product/run-qTHzPX`）到达@2证据审核等待，报告显示“报告数据通道已关闭或对象不可核查”；Browser 未通过，随后的 Electron 因前实例收尾未明而未进入业务。

第六轮 `product-sixth`（`/home/joshua/.cache/scholoom-report-product/run-236xNR`）加入有界、脱敏报告RPC观察：报告启动成功、11153字节的start命令成功，随后数据轮询不可用。重开同一真实报告的 `review-channel-ready.log` 证明实际P先running／gateReleased，几秒后以失败状态停止；不是所有FIFO始终不可用。最小无来源报告可运行并收到DOM回包。最早探针在starting直接交换，另一次误用项目identity字段及一次前M尚未退出的锁冲突均保留，不能作为P缺陷证据。

已定位根因：受保护安装内的 `program.bin` 内嵌旧 `resourceRefSchema`，只支持project/library/render；同一真实审核报告包含note/note/library，安装codec明确以invalidRequest拒绝。现行源码已支持note和analysis；从当前源码重编译的候选对该报告头成功，不需要放宽schema或改图。旧 `packages/editor/dist/report-program.cjs` 同样滞后，不能直接复制它作候选。对照记录、构建输入及最小替换脚本位于 `/home/joshua/.cache/scholoom-report-resource-protocol-20261107/`。普通子进程factory机械诊断返回2个真实DOM帧及ready，仅用于定位，不替代真实OS/P或产品验收。

现有安装启动还会对约132条已终止记录逐项调用OS清理，C/M收尾缓慢。`tests/model-kernel.ts`原只按普通子进程10秒等退出，现复用既有`waitForKernelStop`，按已安装报告75秒关闭合同核原实例后，再确认原child正常退出；没有放宽产品时限、锁或unknown。该夹具修正原4项回归及最终带安装产品场景均通过。未修改系统服务或记录清理实现，也未停止未知归属。部分重启后诊断采样到达既有120秒观察上限，`execution.timedOut`只说明采样截断；完整业务断言及正常退出由产品RPC、持久成果和外层child收尾分别核查，不据截断轨迹声称所有执行阶段均已采集。

视觉只读检查确认宽屏两个来源动作不重叠；首轮“已附加”对比度低、窄屏未滚到结果。补状态类及语义token后，实图发现与全局禁用规则优先级相同，进一步增加所属容器限定。`ui-readable`最终双宿主截图确认960×700下按钮完整可见、文字可读、无相邻动作重叠，原disabled防重复保持。

辅助代理误用`pnpm exec`触发自动解析，输出downloaded 0／added 0，但改写了锁文件，主线已用apply_patch精确撤回。核到semver和tslib对应实际链接及包文件的修改时间为11月6日10:16，早于本次23:20解析，未发现新增下载或重连这些依赖；node_modules元数据被刷新且与仓库锁文件仍有既存版本差异，不以此声称锁定的干净安装已验。后续主线均直接调用现有Node工具。

## 安装更新与产品复验

系统报告程序已由用户完成替换并经主线核查，随后双宿主完整验收通过。此前候选默认只读核查通过，但实际替换需要本机管理员认证；`sudo -n`只读诊断被操作系统拒绝，主线未通过该命令读取C私有材料或修改安装。候选只替换program.bin并保原程序，不改service／账户／隔离策略／私有记录；具体计划及命令见缓存README。

更新包经独立只读窄审发现两项P2：只读索引会漏掉未登记目录、job筛选原先漏掉实际config命名的service／slice。已补全目录与索引的一致性及类型／唯一性检查，并覆盖installation、config service及去连字符config slice三类命名；简单边界自检与默认只读预检通过，审查复核关闭两项。审查未运行特权分支，实际库存和job状态由明确执行的脚本当场核验；不能把离线通过称为系统替换成功。

用户已执行入口：`sudo /home/joshua/.nvm/versions/node/v24.12.0/bin/node /home/joshua/.cache/scholoom-report-resource-protocol-20261107/update.mjs --apply`。已核 `/opt/scholoom-report-ad38d42c-1e99-44ea-b1d3-2b41e8f4cfcf/resource-protocol-update.json`、原安装程序摘要及备份；后续直接运行产品验收，不重复执行更新脚本。

2026-11-07用户执行该命令并返回成功输出。主线已核真实更新回执：configId保持，138条库存均已确认停止；四项socket／角色／job操作均正常。新program摘要为`3dfb042cd2e9caa60abf2f8b6ac202c8e4ff9bd46cd318d68ee42b799c2bed5f`，备份仍是原`09e676339298fd1ceb41d7e792b7eee50765a9a894d0984f5ac01735d3fd1dd3`。第七轮真实产品组合已开始，证据`/home/joshua/.cache/scholoom-report-product/run-tD1FQq`；完成状态待本轮实际结果，不把替换成功计作产品通过。

第七轮Browser已实际打开审核、排除999、填写说明，关报告及原K后正常重启，原run及选择草稿保持；原K的childClosed=true、exit code=0。随后组合夹具在桥选择尚未附加到共同草稿时便发送，实际持久审核指令contextItems为0，图正确保留等待。已对照原synthesis用例补“附加项已进入共同输入”的可见确认，并核最终持久指令的准确选择对象；没有调整生产等待保护。只读证据为`selection-race-evidence.json`。为避免重复已知夹具竞态，第七轮Electron由本轮Playwright CLI的SIGINT优雅中断；全局收尾最终stopped，不能算Electron业务通过。第八轮补此等待及窄屏审核说明截图后重新运行，实际结果待记录。

第八轮`/home/joshua/.cache/scholoom-report-product/run-GH8Jyx`的Browser已完成原调用，四类角色均保存、`research.graphCalls`核usable，原材料集合及正文读取检查通过。随后读回选择快照时，新夹具把完整ResourceDescriptor展开到严格的`resources.read`请求，客户端拒绝多余字段；已改显式ref/basis，与原synthesis用例相同。为避免重跑已知夹具问题，Electron由本轮CLI SIGINT优雅停止；全局最终stopped。窄屏真实图已见纳入checkbox、审核说明和保存按钮，可滚动到达；顶部主题图没有覆盖这些下部控件，不能单凭顶部截图判定裁切故障。第九轮修正读回参数后继续完整验收，生产代码未改。

第九轮`/home/joshua/.cache/scholoom-report-product/run-BsiAhy`完整跑完两宿主，但未通过。Browser 在原审核发送后的60秒完成等待到期；重启后执行观察显示前约40秒用于准入，随后实际读取、模型响应及报告／过程保存持续推进，到期仍running。Electron 的原综合及新会话综合均completed，分别具备四角色，27次受控模型请求，所有业务断言通过；finally关闭报告时两份不同目录的同名审核标签被严格定位器同时匹配，收尾夹具失败。该轮两宿主的内核child均正常关闭，全局kernel-stop最终stopped。修正为仅completed等待120秒（waiting仍60秒，整项400秒及runner900秒保持），按开始时的有限标签数量逐次关闭first，并在失败证据中保留模型请求计数。第十轮`/home/joshua/.cache/scholoom-report-product/run-uMgCEs`已2/2通过；这些夹具修正不改变生产准入、超时、授权或未知效果保护。随后按独审补强正文及旧成果断言，第十一轮`/home/joshua/.cache/scholoom-report-product/run-bXMCqs`再次2/2通过，生产代码在这几轮之间未改。

已结束的产品服务及探针逐轮核自有归属：第六轮kernel-stop.json最终stopped，最小探针及同报告探针均经原配置确认stopped；最后一份 `review-channel-ready.log` 在约98秒记录closed=stopped。核到该安装本轮C/M进程均已退出。不得把内核stop受理或根PID消失当作完整停止。

## 验收范围与后续

最终按 `openspec-verify-change` 核对当前变更；检查范围是本change的两项新增Requirement及七个Scenario，不把后置能力列为遗漏。

| 维度 | 核对结果 |
| --- | --- |
| 完整性 | 八项任务对应来源动作、局部双宿主、内核交接、保护回归、产品审核、接续、审查及交付；两项要求和七个场景均有实现与相关证据。 |
| 正确性 | 原ref／basis交接与来源范围、真实正文读取、授权／取消／未知保护、@2审核、旧成果身份与文件保护分别核对；最终双宿主补强断言通过。 |
| 一致性 | 复用共同ContextItem、库资源权威及既有Graph；仅新增局部UI动作及测试夹具，没有新Schema、领域仓储、调度器或图版本。设计文件清单已按实际新增模型夹具校准。 |

本change约定范围未发现剩余确证问题；格式检查仍有测试非空断言告警，不表示无告警。范围外未验项保留如下。

约定功能及必要检查完成，任务登记见[tasks](tasks.md)，正文来源动作、交接和诊断入口已同步开发说明；变更总览与时序沿[design](design.md)，无新增Schema、图版本或依赖。所有本轮临时输入、失败试验、更新候选及实跑结果保留在缓存作调查／验收依据，不进入产品依赖；安装中保留旧P备份。

未验真实模型科研质量、Windows／macOS、干净安装及分发；现有报告服务清理库存较慢仍是已知诊断限制，本变更没有修其系统实现。不关闭整个F批。Git提交、归档、发布和新的系统安装变化仍须相应明确授权。
