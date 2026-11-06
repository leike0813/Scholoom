# 实际交付与交接

## 主工作区收尾：升级恢复与桌面冷启动（2026-11-06）

本轮按用户要求回收七棵工作树，余项在主工作区完成。没有新增功能、修改生产源码、安装依赖、重新打包或运行模型；沿用固定Linux目录包`/home/joshua/.cache/scholoom-product-closeout-20261105/package-clean/linux-unpacked`。下面补充两类此前未覆盖的验收，不重计已有137项内核及8项双宿主结果。

### 包内升级与独立恢复

接收原生辅助的`node /home/joshua/.cache/scholoom-package-recovery-20261106/literature-workbench/recovery.mjs`，Node24.12.0、exit0，成功目录`run-maVr8d/`。已核脚本、`RESULT.md/json`及实际数据库：Catalog、SQLite、Drizzle及迁移均从固定包加载，没有源码业务fallback。

- 用包内历史迁移0000–0006构造合成v7库，再由当前Catalog升级至v8并重开；库身份、原授权、扩展CSL字段、题录历史及两版Markdown笔记保留。迁移前副本`before-migration-v7.sqlite`仍为v7，原行与历史可核、`quick_check=ok`。
- 摄取真实托管附件，将独立／子笔记及分析成果各保存两版后备份；原库继续产生第三版分析，再恢复到新目录。副本取得新库身份，read=true、write=false、send=false，保留附件字节、第二版笔记正文和分析修订记录，拒绝写入且不认领原请求；原库第三版保持。已有恢复目标拒绝，sentinel逐字保留。分析输入为合成可信宿主夹具，没有执行Graph或模型。初轮辅助报告中的“外发拒绝”实际仅核send=false，未逐份读回分析正文；这两处由下述补验收窄核实。

主线独立只读核查成功目录的5份SQLite，全部`quick_check=ok`，再核v7／v8、原库第三版与副本第二版及不同身份；回执`/home/joshua/.cache/scholoom-main-closeout-20261106/recovery-acceptance.json`。早期缺await、角色不全及同步抛错断言方式的夹具失败保留在原cache，不当产品失败，也未重跑整组已绿测试。

### 恢复正文与外发选择补验

主线执行`node /home/joshua/.cache/scholoom-main-closeout-20261106/recovery-supplement/verify.mjs`，Node24.12.0、exit0，成功证据`recovery-supplement/run-jdLQeY/facts.json`。仅将上述合成原库与恢复库复制到新的cache目录，实际Catalog从同一固定Linux包加载。原库第1／3版各七角色及第2版两角色、恢复库历史第1版七角色及当前第2版两角色，共25份正文按每片16字节读取、56片拼接后与原夹具输入逐字节一致，包含JSON及Markdown的CRLF；两库同修订provenance保持。恢复库读取第3版及第2版不存在的Digest均返回notFound，不以其它修订代替。

同一题录选择在原库通过，在send=false的恢复库经真实`Catalog.selection`入口返回permissionDenied；此项证明领域外发选择准入拒绝，没有调用模型或实际发送网络请求。原接纳请求在副本仍为notFound，原库当前第3版及副本第2版保持。正常关闭两个Catalog后，原证据和工作副本的meta、分析修订及回执行前后相同。没有修改生产源码、依赖或固定包，也不增加其余角色UI读回的结论。

首次补验在25份正文和上述拒绝均通过后，因夹具向`analysisReceipt`多传analysisId，被契约以invalidRequest拒绝；按现有libraryId／requestId契约修正后，新副本整轮通过。失败目录`run-bu8ZqQ/`保留facts和当时脚本；未放宽产品校验。新脚本及两轮合成副本保留为诊断证据，不进入生产依赖。

### 普通打包入口两轮冷启动

主线实际执行`node /home/joshua/.cache/scholoom-main-closeout-20261106/cold-start.mjs`，exit0；证据目录`cold-start/run-2026-11-06T00-57-11.160Z/`包含`facts.json`、两轮readback／renderer信息、截图、stdout／stderr及`cleanup-proof.json`。从前轮成功的合成库只复制SQLite、analyses和materials到新profile，未复制项目注册、凭据、运行锁或endpoint；HOME／XDG／TMPDIR／桌面user-data均隔离，子环境使用白名单。

每轮都从profile stopped开始，经真实`@scholoomdesktop`普通入口自动引导包内CLI，未预先fork测试内核；核包内CLI路径、profile、独立实例及PID。UI添加新隔离项目／会话，从文献详情发现并打开已有Digest，确认为只读、原analysisId及revision1，正文609字节，两轮内容一致。打开正文时各自未发送草稿保持，两轮新项目instructions计数均为0→0；未发研究指令、未配置模型。此项不证明草稿跨进程恢复或其余六角色的UI重开。

第一轮桌面完整退出0后，绑定原instance的client.shutdown停止自有内核；核profile stopped及原进程退出，再启动全新的Electron与内核实例完成第二轮。两轮Electron／内核身份均不同，最终桌面关闭、内核进程退出、profile stopped。Playwright仍默认传`--no-sandbox`，只核preload／contextIsolation配置，不扩写为OS进程sandbox验收。

此前辅助的失败已用最小调用复现：旧`packaged-kernel.mjs`硬性要求profile位于上一轮cache，新的合法隔离路径在serveKernel前触发assert并exit1，产品未启动；原stderr见`cold-start-red.json`。主线新建普通入口夹具，并将正文读取改为contenteditable适用的textContent；原失败脚本、断言及工件保留，没有放宽生产保护。新夹具第一次实跑即完成两轮。脚本和合成profile保留为诊断证据，不进入生产依赖。

上述有界数据保护与冷启动验收已接收，本变更继续保持完成／已归档。完整冷安装、Windows／macOS、签名分发和真实科研质量未在本轮复验；第三方许可未决项沿[书目交付](../2026-11-05-add-library-citation-and-formats/delivery.md#本轮收尾及分发边界2026-11-06)保留。

## 固定Linux目录包完整路径补验（2026-11-06）

主线接收项目执行树的cache交付：固定目录包真实Electron完成full分析→明确保存到库→另一项目发现重开→原项目产物移走后仍读取→正常重启后同修订再读。内部图／Python流程源码／worker／broker／SQLite／库及renderer均来自固定包，外部模型HTTP为原受控响应；共11次请求，保存和重开未增加。未新增生产源码或改变@1合同。

首轮夹具漏切回库tab、第二轮修正导航后成功的事实、原加载及退出证据、RIS下载结果和未验边界统一见[书目交付的包内接收](../2026-11-05-add-library-citation-and-formats/delivery.md#包内完整产品路径及随包材料接收2026-11-06)，不另列第二份验证账本。该证据补产品分发接线，不增加真实科研质量、完整冷安装或跨平台结论；下一片复用所属迁移／备份恢复合同验证固定包数据保护。

## 主线产品路径最终接收（2026-11-05）

本变更10/10完成。文献树被模型容量错误中断后，主线检查实际未提交文件，保全为2fbc545，经1a60c6b无冲突接入；与RIS合入后的a9a8077为本轮实际验证源码。用户持续授权检查、开发、归档、提交及同步；原未跟踪artifacts进度文件保留。下列各片记录保留其当时结果，当前状态以本节及tasks为准。

沿design第3.3片及4.1完成：分析成果区一次“保存到文献库”，用途与请求在发出前冻结；未知状态核查原请求，库提交和项目采用分别反馈。按原instruction精确查询仍核原project/session，当前会话授权与原run出处分开。待处理索引有界保存，原A会话归档后，B会话刷新可补原采用文件而不重跑模型。文献详情按页发现，展开才查角色，确定修订正文走共同只读资源。普通界面不展示内部协议结构。

proposal完成判据1、3的原库证明、幂等、发布、回收、迁移及恢复沿前片已接收结果，并在本轮受影响路径回归；判据2、4经真实产品入口full人工及score对话、跨项目重开、原项目产物移走后仍读取库正文闭合。score不产生Digest；用途只记录采用意图，不声称原模型完成额外定向研究。没有改变源@1图及stateFormat。

### 主线实际验证

证据根`/home/joshua/.cache/scholoom-product-main-final-20261105/`，Linux、Node24.12.0，隔离配置／库／项目／输出。只用已安装直接Node入口，没有安装器、依赖变更或开发服务器。

- 直接`node node_modules/typescript/bin/tsc -p <package>/tsconfig.json`依次重建protocol、platform、broker、client、projects、library、models、programs、editor、harness、research及kernel，刷新research资源、迁移及architecture；各build日志保存在证据根。tools和desktop类型检查通过，desktop既有electron-vite生产构建通过。`node scripts/check-architecture.ts`：14 modules／328 files／0 findings／0 exceptions；37个变更文件Biome检查无error，保留10条既有非空断言warning。
- `TMPDIR=<证据根> SCHOOLOOM_LITERATURE_PYTHON=/home/joshua/.cache/scholoom/literature-analysis-graph/venv/bin/python node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/{ris-product,ris-writer,library-formats,bibliography-conversion,editor-runtime,platform-command-contracts,managed-commands,research-graphs,analysis-acceptance,analysis-resources,citation-security}.spec.ts --workers 1 --reporter=list,json`：137/137、0跳过／失败／flaky，`kernel.json`。包含full/score接纳、稳定原请求、采用部分失败、原产物移动、资源生命周期及最终交付前撤权的回归。花括号是本记录的路径简写。
- 同入口`--config tests/fixtures/library-analysis-product/playwright.config.ts --reporter=list,json --output <证据根>/analysis-ui`，端口6482、独立profile：4/4，Browser／真实Electron各full人工和score对话。`analysis-ui.json`及截图保留浅／深／窄、空态／等待、库详情和跨项目重开。真实Python图、worker、broker、SQLite、资源及用户操作；仅外部模型HTTP受控替换。full还验证未知查询、采用文件冲突、A归档后B恢复原请求。
- 关联RIS双宿主4/4见另一变更的最终接收，不将重复覆盖累加为新的分析用例。没有重新进行真实MiniMax科研质量验收，沿用户已接受样本结论。

### 独立审查与已知边界

Standards与Spec两轴分别由独立原生Agent核完整改动及调用链，均无确证P1/P2；Spec还以最小探针核额外执行参数和失败结果。审查不代替上述实跑。工作树首轮遮罩点击及digest换行断言失败、当前session授权修正后的复验记录分别在`/home/joshua/.cache/scholoom/analysis-product-g3341-20261105/results/`保留；主线最终全四场景通过，没有据失败改写业务契约。

visual_reader逐图检查六张浅／深／窄及重开／RIS截图，保存与下载主动作可见、正文可读；报告的窄弹窗上部控件裁切经父Agent看图及测试代码复核，是先scrollIntoViewIfNeeded到下载动作后的独立滚动区取景。所述品牌首字母裁切与父Agent原图不符；右侧长标签截断沿既有最小尺寸规则，不据截图推断新增布局缺陷。未做数值对比度或整套布局性能验收。

两变更各自严格校验通过；同步后全库普通规格校验27/27，严格模式24/27，agent-harness、research-capabilities及ui-workbench-shell的原有长requirement警告仍保留，不称全库严格通过。七份delta逐项与正式规格核对一致，共同literature-catalog的格式及分析要求均保留；归档后本批Markdown相对链接核查无缺失，diff检查通过。

Linux开发产品路径完成；Windows、macOS、签名安装包和真实模型新质量评价未验。本轮静态生产资源及Electron不等于完整分发验收。生态树未授权隐式安装的独立偏差和目录包限制见书目变更最终接收，不作为本主线依赖准备依据。后续依已确认Linux收口范围处理整合和发布证据，不自动新增搜索或知识维护功能。

## 主线第3.2片接收、修复及产品入口安排（2026-11-05）

以4d9de6a接收bfd2b8e，以4d57112接收独立RIS模块84e1b50，代码无冲突。用户持续授权检查、修复、接入、提交及下一阶段并行；原未跟踪artifacts进度文件保留。3.2整体7/10，3.3／4仍未完成，不归档。下一片沿design“第3.3片与4.1”由literature-workbench实施，主线先维护共享UI规范；RIS生态线只写另一change的执行／书目／导出组件。

证据根`/home/joshua/.cache/scholoom-resources-ris-main-20261105/`，`verification.json`汇总实际范围；Linux、Node24.12.0。直接Node/tsc按依赖重建protocol、platform、broker、client、projects、library、models、programs、editor、harness、research及kernel，刷新research资源、library/kernel迁移和architecture。主线仅按持续有效授权从已核验树的六包目录复制到六个不存在的目标并建立两直接链接，未覆盖、下载、恢复其它依赖或运行安装器；记录见dependency-binding.json。lock-audit.json核旧importer/package/snapshot不变、仅六包及补丁增加。临时audit最初在根导入未声明yaml失败，改为editor createRequire使用已安装依赖后通过，不安装新包。

实际验证：

- 标准`node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts`组合analysis-acceptance、analysis-resources、library-analysis-rpc、library-analysis-protection、ris-writer、bibliography-conversion、report-client、report-resources、resource-access、context-resources、tab-state，设置TMPDIR为证据根及既有SCHOOLOOM_LITERATURE_PYTHON：**118项中109通过、9失败，0跳过**，kernel.json。失败均是旧用例默认5秒尚未见worker首个模型阶段／HTTP；cache expect15.config.mts仅延长expect，定向原9项**9/9通过**，expect15.json，不冒充首轮全绿。
- 契约轴独审发现P2：最终同步资源检查没有核分析／父题录回收及角色basis。主线扩原final-model-admission用例，异步授权后分别回收analysis/source；旧dist均错误completed，**0/2通过**，lifecycle-before.json。514845c由library现有version/row同步核库、活动父子对象、确切修订／角色／basis，宿主最终发送及报告授权复用，不新增公开操作或存储权威。
- 重建library/kernel后以**标准配置**运行analysis-resources、context-resources、resource-access、report-client、report-resources：**77/77通过，0跳过**，kernel-fixed.json。新两项均拒绝发送、模型请求0；同时把原四处worker就绪poll局部改15秒，九种原场景在标准入口通过，业务授权、保存和副作用断言未改。其余不受本修复影响的RIS／库模块等沿首轮真实通过证据，不重复累计成新用例。
- desktop目录直接electron-vite生产构建通过；首命令误从根使用desktop相对路径而无法定位工具，纠正工作目录后通过。静态产品夹具运行resource-opening与library-notes，Browser／真实Electron**4/4通过**，ui.json，端口6456及本轮隔离profile；没有新增analysis发现UI或人工接纳动作。
- tools及desktop类型、定向Biome（无error、保留warning）、架构**14 modules／323 files／0 findings／0 exceptions**、OpenSpec严格校验及diff通过。writer主线dist与已有Linux解包目录逐字一致，Node24额外entry冒烟通过，packaged-spotcheck.json；这是既有目录包复核，不称重新打包主线或发布验收。

规范轴未发现确证P1/P2。契约轴独立静态复核确认P2闭合，无新增确证问题；其审查和entry窄探针不替代主线真实worker／broker／SQLite／Python／库／报告测试。模型HTTP为受控响应，入库resource夹具含受控可信出处；源分析真实内部接纳另由首轮full／score_only实跑覆盖，不算新科研质量验证。未验Windows/macOS、对外分发及3.3完整产品路径。

## 第3.2片：独立只读资源（2026-11-05，工作树交付）

基于2591257，仅完成tasks 3.2，整体7/10，待主线接收。用户本轮授权实施及独立提交，不同步、切分支、push或归档。沿design“第3.2片：独立只读资源”及既有总览图接入，不改library存储／迁移、3.1接纳资格、源图或RIS。

ResourceRef及locator在既有分支末尾追加`{source:'analysis',libraryId,analysisId,revision,role}`；正修订、角色及容量从新leaf契约`library-analysis-contracts.ts`单源复用，无latest、无运行时循环，原附件anyOf索引保持。ResourceAccess通过broker的`library.analysis/readAnalysis`描述和读取确切角色manifest，basis不是修订号；Markdown／JSON原字符串使用共同文本视图。UTF-16文字和base64字节沿共同范围及预算，返回前复核依据、原库、授权和父子回收。保存、执行、阅读记录和文档解析能力不扩大；不因原附件失效或原项目产物移走而替换／阻断历史正文。

manual将两项库只读操作注入资源端口，并为资源及报告落实库read/send、targetRead拒绝和原身份复核。application、harness及content-reads将analysis识别为库材料，记录实际使用并在后续模型请求继续核send；可作为后续材料，但3.1仍只认唯一原文附件。renderer仅完善完整资源key／比较、tab保留、共同文本与报告订阅，不增加发现区或人工接纳动作；不改变会话、工作域或草稿。

| 写集 | 实际职责 |
| --- | --- |
| protocol library-analysis-contracts／library-analysis／resource-contracts／resources | 唯一角色／修订片段、正式ref及窄只读端口；8份生成映射核对一致，无需重写 |
| editor resource-access／report-resources，kernel manual／application／content-reads，harness runtime，architecture | 共同有界读取、报告来源、当前身份及后续模型外发授权 |
| renderer resource-controller／tab-state／Workbench／TabGroups／project-ui／report-client | 完整身份、只读文本及原报告更新／撤权机制适配 |
| analysis-resources、tab-state、report-client、report-resources测试，docs/development及UI规范 | 稳定行为回归、实际入口及本片边界 |

### 实际验证与证据

证据根`/home/joshua/.cache/scholoom/analysis-resource-g32/`，TMPDIR／profile／library／project／output均位于该持久cache，测试文件与原材料均为隔离夹具。Linux、Node24.12.0、TypeScript7.0.2、Playwright1.63.0；使用本机已安装依赖与标准生产worker，无安装／恢复依赖、cache resolver、真实模型或开发服务器。

| 实际命令／入口 | 结果与限制 |
| --- | --- |
| 直接`node node_modules/typescript/bin/tsc -p <包>/tsconfig.json`按依赖重建protocol→platform→broker→client→projects→models→programs→editor→library→harness→research→kernel；运行platform build-process-scope、editor build-visual/build-reports、research build-resources，复制programs inspect-lock、library/kernel migrations及architecture | 通过。最初局部构建因旧dist缺3.1 ResearchPorts.analyses／fixedArgs失败，完整依赖重建后解决，没有修改已接收业务代码。收尾再重建protocol/editor/harness/kernel并刷新architecture，见results/final-build.log |
| `TMPDIR=<根>/tmp PLAYWRIGHT_JSON_OUTPUT_FILE=<根>/results/final-kernel.json node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/analysis-resources.spec.ts tests/kernel/library-analysis-rpc.spec.ts tests/kernel/library-analysis-protection.spec.ts --workers 1 --reporter=list,json --output <根>/results/final-kernel` | **23/23通过，0跳过**。10个新用例核历史修订、不同／缺角色、非法ref、原始JSON、UTF16／base64片、写／解析拒绝、父子及独立回收、源附件缺失／删除、项目产物移动、片后read/send撤权及真实恢复副本换库。真实普通worker核首次contextItem受理、取文、重启无新材料send复核；最终模型准入撤权时HTTP为0。registered夹具核真实worker取文及run.graph.libraryId；另13项既有RPC／特殊文件／发布和关闭保护通过 |
| 同直接Playwright入口运行report-client.spec.ts、report-resources.spec.ts、resource-access.spec.ts，输出results/shared-first | **54/61通过**；7项原resource-access用例在默认5秒expect.poll内未观察到首次worker HTTP。仅用cache expect15.config.mts将expect改15秒，定向重跑这7项，**7/7通过、0跳过**，results/shared-expect15.json；未改测试生产配置或业务代码 |
| 同直接入口运行analysis-resources.spec.ts、tab-state.spec.ts、context-resources.spec.ts，results/resource-final.json | 当时9个新资源＋7个tab均通过，context前2通过，总**18/20**；余2项原上下文用例同样在5秒内未到model acquire。cache context-expect15.config.mts定向重跑`--grep 'real project authorization\|real library authorization'`，**2/2通过、0跳过**，results/context-expect15.json。后来新增项目产物移动用例单跑通过，并已包含最终23项；不重复累计为新增用例数 |
| desktop目录直接`node ../../node_modules/electron-vite/bin/electron-vite.js build`；`TMPDIR=<根>/tmp SCHOOLOOM_UI_PORT=6432 SCHOOLOOM_UI_DATA_DIR=<根>/ui-profile node node_modules/@playwright/test/cli.js test --config <根>/static-ui.config.mts` | 生产构建通过；复用静态产品夹具，Browser／真实Electron各运行resource-opening和library-notes，**4/4通过、0跳过**，results/ui.json。只验证共同资源与笔记／草稿路径；未新增或验收3.3成果发现／人工接纳产品路径 |
| `tsc --noEmit -p <包>/tsconfig.json`：protocol、client、editor、library、harness、research、kernel、desktop；`tsc --noEmit -p tsconfig.tools.json` | 全部通过，results/final-types.log；消费者均按重建后的共享包检查，无同步前旧dist声明 |
| `node scripts/check-architecture.ts`；定向`node_modules/.bin/biome check <本片TS/TSX/JSON>`；`openspec validate persist-library-analysis-results --strict`；`git diff --check` | 架构**14 modules／321 files／0 findings／0 exceptions**；Biome无error（保留既有及测试非空断言warning）；OpenSpec／diff通过。8份Inputs/Outputs实际操作键与schema映射一致，results/final-contract-mappings.log；生成器原始patch只显示格式差异，未应用无行为变化的改写 |

首轮准备失败也保留：换库夹具恢复后默认send=false，补显式授权才核到instanceMismatch；报告header最初未转义UUID的连字符，被原安全codec拒绝，改用encodeReportHeader；registered夹具最初误把执行选择传给harness.send的WorkbenchSource参数，改用宿主startGraph后通过；cache expect15初次相对testDir未收集测试，修为绝对目录后才取得上述实跑结果。标准组合首轮并非全绿；9项旧等待用例延长expect后的结果不能冒充标准入口首轮通过。失败目录和复验JSON保留于证据根。

### 接线边界、独立审查与剩余项

资源／报告／worker／broker／SQLite／文件均使用生产实现。入库由受控可信宿主输入seed，原provenance及受控执行核验不是本片真实科研图质量证据；普通Agent的模型HTTP仅合成工具调用／响应，registered使用固定校准图而非源分析图。晚撤权／换库在真实库读返回处受控暂停，随后使用真实授权、回收或恢复副本执行变化。report-client夹具直接向真实Catalog入库，然后沿真实RPC和报告订阅验撤权，没有替换内部资源接线。

原生独立审查使用用户确认的gpt-6.1-sol／high，沿契约审查权限与跨模块消费者，发现P2：broker派生editor查询时对错误module上下文核受理接收者。已将宿主标记改为保留冻结原受理上下文的WeakMap，先核role／project／session／run／instance／principal／workDomain一致，再用原上下文复查；不接受调用方自报身份，也不伪造moduleId。独审有限复核关闭P2，无其它待报告P1/P2；真实contextItem受理及最终23项补齐运行证据。独审没有代跑完整矩阵。

只勾3.2；3.3及4.1／4.2保留未完成。主线后续接收本片并使用标准入口复验，再推进自然对话／人工动作及有界发现、跨项目用户闭环；本树到此停止。未运行真实模型、源分析图科研质量重验或其它平台分发。没有修改library数据结构、原接纳语义、原图快照或RIS；不将本片只读接口交付解释为整个proposal已完成。

## 主线第3.1片接入验收（2026-11-05）

主线在f92c98b上以7afd377接收810100d，再以fdc8a3c接收宿主固定argv公共补充。两项代码无冲突；RIS设计文档只合并同一授权的不同表述，保留主线方案及精确六包限制。用户原有未跟踪进度工件保留。3.1已接入，整体6/10，3.2／3.3／4保持未完成，不归档。

证据根`/home/joshua/.cache/scholoom-analysis-acceptance-main-20261105/`，`kernel.json`及`receipt.json`保存组合测试与范围。Linux／Node24.12.0，直接Node/tsc依次重建protocol、harness、research、kernel，运行research build-resources并复制kernel migrations及architecture。主线原有xmldom链接有效；不采用工作树cache resolver、替换workerEntry或准备依赖。实际设置`SCHOOLOOM_LITERATURE_PYTHON=/home/joshua/.cache/scholoom/literature-analysis-graph/venv/bin/python`，使用标准生产worker。

`TMPDIR=<证据根> SCHOOLOOM_LITERATURE_PYTHON=<上述解释器> PLAYWRIGHT_JSON_OUTPUT_FILE=<证据根>/kernel.json node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/analysis-acceptance.spec.ts tests/kernel/managed-commands.spec.ts tests/kernel/platform-command-contracts.spec.ts tests/kernel/research-graphs.spec.ts tests/kernel/execution-history.spec.ts tests/kernel/library-analysis.spec.ts tests/kernel/library-analysis-rpc.spec.ts --workers 1 --reporter=list,json --output <证据根>/kernel`：**88/88通过，0跳过，约297秒**。含真实full／score_only、普通Agent与人工认证RPC、原FileEdit／图角色、当前授权、回执优先／精确历史修订、采用关系部分失败、重启／恢复副本、真实受管命令队列及取消／unknown。外部模型HTTP使用受控合成响应，不是真实科研质量重验。

`tsc --noEmit -p tsconfig.tools.json`及desktop类型检查通过；架构14 modules／320 files／0 findings／0 exceptions；12个受影响TS的Biome无error、26条warning；两change严格校验、diff通过。契约生成器8份Inputs/Outputs的键与schema映射核对一致；临时核对脚本先因声明序号及既有属性顺序报错，按映射核对后通过，未因此改写无行为差异的生成文件。标准入口无业务测试失败。

两名原生独立代理沿规范／契约分别核两项diff及连接代码，均未发现确证P1/P2；其固定参数定向测试各25／28项通过，不与主线88项相加作为独立用例数。两者对接纳路径只作静态审查，主线实跑补齐实际整合证据。未重复UI、真实模型或其它平台分发，不能据本片关闭proposal的跨项目发现／重开用户路径。

下一片由literature-workbench独占design“第3.2片”的共同只读资源、宿主权限及union调用方适配；生态并行仅六包及独立writer模块，不并写manual／harness／公共资源。3.3与完整双宿主整合等待3.2实际接口接收。

## 第3.1片：原图核验与显式接纳（2026-11-05）

本树基线`f92c98b`，开工clean；用户明确只实施tasks3.1并授权独立提交，不再次同步／切分支、push或归档。本片已完成本树验证，待主线接入；仅勾3.1，整体为**6/10部分交付**，保留下文既有主线验收、首败及边界。没有修改library存储／迁移、platform、manual适配、editor、renderer、源Skill／Python快照或图@1/stateFormat。

实际接线对应[design第3.1片](design.md#第31片核验原图后显式接纳)：公共`research.acceptAnalysis`输入当前`projectId/sessionId`、原`originSessionId/invocationId/runId`以及目标`libraryId/requestId/analysisId/expectedRevision/purpose`，拒绝自由正文、actor、method、model和provenance。普通Agent工具为`accept_library_analysis`，宿主绑定当前项目／会话，只在明确保存意图下使用；人工经同一认证JSON-RPC操作。图完成本身不入库，保存不再调用模型。purpose是项目采用用途，不能倒推@1执行了问题定向分析。

research从自己的GraphCall、原instruction及指定已完成run核图／配置／材料一致、原`run.graph.libraryId`、唯一库原文ref/basis、实际contentReads和run.modelConfig；每个模式按真实角色复用verifySave核FileEdit.afterEvidence、原execution来源和project.artifacts关联，再按确切basis读取实际完整内容。full七角色、score_only两角色均不得跨run拼接；process只随已核角色保存。方法映射限定已固定的@1：源提交`c5951a302ef052dee67f8acec2ca570eda4b7851`、runner`1.2.0`，依据沿[原包说明](../../../../packages/research/workflows/literature-analysis-graph/README.md)与原转换delivery；没有默认模型、当前库／会话出处回填或历史文件fallback。

当前操作者／执行保留在宿主核验闭包，继续经`acceptVerifiedAnalysis → library.acceptAnalysis`发布，原图出处保持旧session/run；同项目新会话可接纳旧图。Agent读操作沿既有harness身份，当前执行、项目信任和库read/write/send在异步后及发布临界区复核。人工保存不要求启动模型。库回执沿现有公共操作读取，不需要扩大library DTO／回执或增加ledger。

稳定选择与发布尝试标记复用research_attempts JSON，以`analysis-acceptance`独立kind及哈希操作命名空间保存，不保存库正文或第二份回执。并发同身份异参拒绝、同参提示核查；已提交时先查原request和确切revision，后续修订或原项目产物移走不触发重新发布。prepared／已尝试但无回执均只查询，不换身份、不自动重放。graph／material查询严格筛选kind，恢复副本保留来源且拒绝原请求或旧图的新接纳。

项目采用文件固定为`research/analysis-adoptions/<requestId>.md`，只存库成果／确定修订指针、用途和原调用依据。宿主沿当前context与原项目串行保存／创建回执，用稳定research操作owner核原请求；正文由冻结选择生成，等价字段顺序不改创建输入。不覆盖占用文件、不凭同文认领、不另选路径。返回独立`library`与`adoption`结果；库已提交而文件失败／未知时保留库成果，只补原文件操作。该文件不作为库读取的依赖，也没有库到项目反向表。

本片补齐proposal完成判据2中“明确接纳和独立库读取”及判据3的research编排保护；跨项目发现／共同资源重开、UI、完整双宿主路径仍未完成，不能据本片声称整个proposal已验收。

### 实际文件与验证

| 文件范围 | 本片责任 |
| --- | --- |
| protocol research-contracts／business-types | 同源公共操作与生成类型映射；直接复用library原参数／回执schema，不复制DTO |
| research analysis-acceptance／schema／runtime／graph-runtime | 冻结选择、核验原图、回执优先及独立采用结果；旧查询kind收窄，恢复复用原records保护，无新表 |
| kernel application／architecture | 真实材料归属、当前授权、既有受信发布及稳定项目创建接线；补必要harness／research消费声明 |
| harness runtime／tests/kernel/analysis-acceptance.spec.ts／docs/development.md | 一个普通Agent工具、真实Graph／worker／Python／库／人工RPC及异常回归，实际入口说明 |

证据根为`/home/joshua/.cache/scholoom/analysis-acceptance-3.1/`，输入／profile／TMPDIR／输出均在其持久cache下。Linux、Node24.12.0、TypeScript7.0.2、Playwright1.63.0；指定既有`/home/joshua/.cache/scholoom/literature-analysis-graph/venv/bin/python`实际导入Jinja2 3.1.6、jsonschema4.26.0，运行时明确设置`SCHOOLOOM_LITERATURE_PYTHON`，没有解释器缺省skip。

| 实际命令／入口 | 结果与证据 |
| --- | --- |
| 直接Node/tsc按依赖重建protocol、platform、broker、client、projects、models、programs、editor、harness、library、research、kernel；运行editor两项资源构建、research build-resources，复制programs inspect-lock、library及kernel migrations与architecture | 通过；results/build-*.log。最初editor缺少锁定xmldom链接而失败，后使用cache editor.tsconfig.json选择本树已安装0.9.12；不安装或修复node_modules、不据旧dist声称通过 |
| `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/analysis-acceptance.spec.ts --workers 1 --reporter=list,json --output <证据根>/results/accepted`，设置上述Python、TMPDIR、cache resolver及SCHOOLOOM_TEST_WORKER_ENTRY | **2/2通过**，results/accepted.json／accepted。full经真实认证JSON-RPC、score_only经普通Agent工具；两者都由生产TS GraphFactory／worker、共同harness语义consumer及真实Python桥生成角色，再经broker／SQLite／真实库文件发布并逐角色读同文。保存期间模型请求数不增。另核稳定异参／并发、原revision1在revision2之后查回、缺角色／错edit／缺库绑定／缺模型、当前Agent撤权、占用文件保全、库成功但文件失败／提交后回执丢失、重启／恢复副本。prepared仅在读取回执边界替换返回，不宣称本片模拟了库崩溃窗口 |
| 同直接Playwright入口运行research-graphs.spec.ts、execution-history.spec.ts、library-analysis.spec.ts、library-analysis-rpc.spec.ts，`--workers 1 --reporter=list,json --output <证据根>/results/regression` | **42/42通过**，results/regression.json／regression；含既有原run／库身份、保存／关联、取消撤权、稳定库请求与旧历史保护。库模块的synthetic provenance仍只作为其原模块测试，不计作真实Graph接纳证据 |
| 直接tsc --noEmit检查protocol、harness、research、kernel及cache tools.tsconfig.json；定向Biome、architecture、OpenSpec严格检查和git diff --check | 通过；results/accepted-type-*.log、check-*.log。tools配置把已安装xmldom的index.d.ts显式映射；初始根工具类型检查的缺链接错误保留。Biome为26条warning、无error；架构14 modules／320 files／0 findings／0 exceptions |

cache resolver仅把缺链接的xmldom解析到锁定已安装副本；cache worker先加载该resolver，再导入本树重建的原`apps/kernel/dist/execution-worker.js`，未替换图／harness／工具业务。外部模型HTTP使用已有合成文献响应；真实模型、科研语义质量、PDF路径、UI和其他平台分发不在本轮验证范围。没有外部Agent代写角色、构造provenance冒充完整接线、开发服务器或依赖安装。

### 首败、审查与剩余接缝

初始测试导入根目录未声明的better-sqlite3导致未收集用例；改为原测试惯例createRequire(kernel package)后运行。integration-first为1/2，full通过，score_only在已撤权会话再次请求时受控响应把旧工具记录当成已完成；改用独立当前会话后score-second仍0/1，真实失败诊断为harness缺少`library.attachment`消费声明，补相应architecture后integration-final为2/2。随后补真实JSON-RPC和并发异参保护，最终accepted仍2/2。前述JSON、trace和隔离输入均保留，未覆盖或把首轮写为全绿。

原生独立gpt-6.1-sol/high只读接口审查发现Agent读取使用research身份会被现有资源授权拒绝，以及用途字段顺序可改变采用正文；已改为现有harness消费身份、从冻结selection生成输入，并加实际Agent／等价顺序回归。有限复核未见剩余P1/P2或实质契约缺口；审查者没有代跑测试，最终接受来自上述本树实跑。收尾自查另将进行中的选择保存在active Map，同身份异参立即拒绝，相同请求仍提示未知；定向并发回归通过。

下一步由主线接收本提交并独立接入验收，再安排tasks3.2共同只读ResourceRef、3.3产品发现／人工动作及第4组双宿主整合。这里没有提前接renderer、RIS或整个入库维护；prepared真实崩溃窗口沿库既有交付，本片只验证research消费不会重放。缺原库证明／跨run拼接的历史依然不能接纳，保留原项目成果且不自动重跑。本树至此停止，不归档。

## 主线第2组接入验收（2026-11-05）

主线在7bf581f上接入da36c8e及三个公共补充提交，无合并冲突。完成库成果第2组的主线验证，整体仍为5/10，3／4组未交付、不归档。用户持续授权接入、修复、提交及下一阶段分派，原有artifacts进度文件保持不动。

两名原生独立代理分别审文件原语及领域／授权／迁移，复现并处理以下问题：

- 固定目录不能保护临时文件本身；临时symlink置换可改变库外文件权限，等长原地改写也能在错误字节下推进修订。原语在两条路径均改为保留原句柄至发布核对结束，通过句柄设权限，并在rename前后核普通文件身份、长度及有界实际字节；异常不确认写入。新增pinned／unbound×symlink／等长改写回归，核库外权限／正文及旧目标保全。字段不增加hash门禁，直接核对待保存字节。
- `acceptVerifiedAnalysis`原先强制当前session/run等于原分析出处，导致新Agent无法接纳已完成旧分析。现在保留同项目限制，以当前真实操作者／执行检查权限，原图身份交给核验闭包，禁止冒充旧run；新增同项目不同会话的回归。独立复核32条断言通过，原有执行／项目send／库read/write/send及异步撤权保护仍在。

文件原语的最终只读修复审查未发现新确证P1/P2，结论限于源码与现有断言；实际运行由主线完成。一次较早的文件探针代理因自动风险筛查中断，未作为最终复核通过证据；原反例和此前源码／产物窄探针保留在/home/joshua/.cache/scholoom-private-review。没有将原中断或静态审查冒充实跑。

主线证据根：`/home/joshua/.cache/scholoom-analysis-g2-main-20261105/`。

| 主线操作 | 实际结果与边界 |
| --- | --- |
| 直接Node/tsc依次构建protocol、platform、library、harness、editor、research、kernel，刷新库／内核migrations及architecture运行资产 | 通过；最终文件修复后platform再次实际构建，kernel适配修复后kernel再次构建。未安装依赖、未用旧dist代替当前源码 |
| 初始第2组8文件内核组合 | 42/42通过，kernel目录；随后独审发现的两项问题不以此绿色结果掩盖 |
| 修复后领域与文件保护定向组合 | kernel-fixed为21/21，kernel-final为33/33；这是中间修复阶段，最后字节核对以下行作为实际证据 |
| 最终字节修复后原8文件加project-files及program-environments | 91项中90通过、1失败，kernel-integrity-final目录。失败来自旧目录置换夹具仅匹配wx，未触发wx+写入；仅修正夹具触发条件，不改业务期待。原失败及trace保留 |
| 修正夹具后重跑library-analysis-protection及private-file-publication | 11/11通过，protection-final目录；含唯一首轮未完成场景和4项临时文件变动回归。其余90项不重复运行，不把91项原命令写为全绿 |
| desktop生产构建；固定产物后静态产品库笔记／回收用户路径 | Browser／Electron各两项，共4/4通过，ui目录；无成果接纳／发现UI的交付声明。最终文件修复另以库笔记双宿主补验2/2通过，结果见ui-integrity-final |
| tools与desktop／kernel类型、定向Biome、架构及OpenSpec严格校验、diff检查 | 通过，架构14 modules／319 files／0 findings／0 exceptions。最终修改后复验相应类型及格式，警告不误报为错误 |

所有库、项目、输入及进程均为隔离测试所属，受控宿主提供的执行／provenance输入仍是替身；真实科研Graph的接纳留给3.1。没有运行真实模型科研验收、其它平台分发或新的开发服务器。正式的下一片接口与所有权沿design和tasks；旧库成果／当前原文问题分别表达，真实数据保护与恢复语义保持。

## 第2组领域交付（2026-11-05）

基线`7bf581f`，本轮完成tasks **2.1、2.2**，其余第3／4组保持未完成，整体仍为部分交付，不归档。公共文件保护补充分别提交为`6ca2769`、`72baeff`、`2d53467`，可独立接入验证；领域成果随本交付记录所在提交交付。没有切分支／同步／操作其他树、push或真实模型调用。

同源DTO位于`packages/protocol/src/library-analysis.ts`：内部`library.acceptAnalysis`只进入libraryModuleOperations；公开`library.analyses/analysis/readAnalysis/analysisReceipt`提供分页摘要、精确元数据／角色依据、正文片段和稳定回执，并复用既有只读Agent工具注册。每项262144 UTF-16／UTF-8字节、总内容1835008字节、请求元数据65536字节、摘要页524288字节及正文片段262144字节上限由该文件统一声明。列表没有正文；JSON只解析核合法性，字符串及换行原样保存。用途／方法固定，多目的对象并存，full七角色与score_only的score/process分别核对。

`LibraryAnalyses`管理独立analysisId、不可变内容修订、原材料／执行／模型公开配置及实际读取范围。首次await前在analyses预留题录归属；候选内容登记、固定目录写入并sync后，再核原材料、原授权、对象生命周期及CAS，版本和稳定回执同事务。失败保留原成功和可查询候选；同requestId异参拒绝，补交不覆盖后续修订，重启后的prepared请求只查询、不自动重放。宿主`acceptVerifiedAnalysis`通过私有signal绑定research身份、原human/agent上下文及核验闭包；公开调用不能自报actor、路径或宿主身份，原Agent执行、项目send和库read/write/send在异步后、临界区及返回前复核。

唯一新迁移`0007_analysis`把库从v7升级到v8，包含analyses、analysis_versions、analysis_files、analysis_requests；版本门及升级前副本已实测。原笔记和阅读批注不迁移身份。成果接入原LibraryTrash：独立回收、父回收、恢复保留先前独立状态，父永久删除按100项范围清理所属对象及候选，保留最少删除事实／请求指纹，不碰原项目及外链。内容revision与回收依据分开，活动trashRevision由内容revision及回收记录单调派生，描述在await前捕获同次观察；旧内容或旧生命周期不能回收新成果，发布／恢复也核派生整数上限。

`analysisState`只从活动已提交成果投影，full优先、仅score为scoreOnly，不改变题录revision。来源附件缺失／外改／单独删除与结果正文分离；副本的旧来源明确differentLibrary。快照按登记复制内容、历史及候选并列缺项，恢复换新库身份、重新授权，旧请求不认领，原库后续修订保全。笔记与分析共用`content-files.ts`的普通文件／有界读取、FIFO防护、固定root捕获及固定owner写入／精确清理，备份与恢复写入口同样接入。UI仅补共同回收标签／确认及备份缺项类型；未增加成果视图或编辑器ResourceRef。

实际路径对应[design](design.md)的library存储／生命周期部分；科研编排、共同只读资源及用户接纳路径仍未接入。生产library、broker、RPC、SQLite、原文／Markdown／JSON文件、快照和真实Browser／Electron为真实内部接线。受控宿主只提供合成执行／provenance核验输入和有效性开关，不能据此宣称真实科研图已生成这些出处；没有模型请求或科研质量结论。

### 第2组实际验证

Linux、Node24.12.0、TypeScript7.0.2、Playwright1.63.0，使用既有依赖及生产构建。证据根`/home/joshua/.cache/scholoom/library-analysis-g2/`；TMPDIR、profile、项目、输入及输出均隔离在持久cache。测试服务仅为本轮回环RPC及静态产品夹具，端口6423，已由自身夹具收尾；没有开发服务器或批量kill。

| 实际命令／入口 | 结果及证据 |
| --- | --- |
| 直接`node node_modules/typescript/bin/tsc -p packages/<包>/tsconfig.json`，按依赖构建protocol、platform、broker、client、projects、models、programs、editor、harness、research，最后kernel；editor另运行build-visual.mjs、build-reports.mjs，programs复制inspect-lock.py，research运行build-resources.mjs | 通过，library及kernel migrations、kernel architecture显式从本树源码刷新。首次research资源复制从错误cwd调用报`src/builtin`缺失，改在research包目录执行成功；没有据旧dist宣称完成 |
| `node ../../node_modules/electron-vite/bin/electron-vite.js build`（apps/desktop目录） | 生产main/preload/renderer构建通过。未启动Vite开发服务器 |
| `node node_modules/typescript/bin/tsc --noEmit -p` protocol、platform、library、kernel、desktop各tsconfig及根tsconfig.tools.json | 全部通过。初次desktop类型发现备份缺项union漏analysis分支，已补最小标签／key并通过 |
| `TMPDIR=<证据根>/tmp PLAYWRIGHT_JSON_OUTPUT_FILE=<证据根>/results/kernel-accepted.json node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/private-file-publication.spec.ts tests/kernel/library-analysis.spec.ts tests/kernel/library-analysis-protection.spec.ts tests/kernel/library-analysis-rpc.spec.ts tests/kernel/library-notes.spec.ts tests/kernel/library-record-migration.spec.ts tests/kernel/library-trash.spec.ts tests/kernel/library-trash-rpc.spec.ts --reporter=list,json --output <证据根>/results/kernel-accepted` | **42/42通过**。角色／容量／JSON、原字符串与历史、稳定请求异参／后续版本、CAS、准备中及返回前撤权、同次描述token、未知回执查询、重启prepared不重放、关闭收尾、父／独立回收、外链／跨题录保护、真实v7／笔记迁移、快照新身份及FIFO／目录竞态均覆盖 |
| 同直接Playwright入口，literature-attachments.spec.ts、literature-reading.spec.ts，`--grep 'v1 migration\|v2 migration' --output <证据根>/results/legacy-migrations` | **2/2通过**，旧链版本门和独立迁移副本保持 |
| `TMPDIR=<证据根>/tmp SCHOOLOOM_UI_PORT=6423 SCHOOLOOM_UI_DATA_DIR=<证据根>/ui-profile-accepted node node_modules/@playwright/test/cli.js test --config <证据根>/static-ui.config.mts` | **4/4通过**；配置复用现有library-notes静态生产夹具，运行library-notes及library-trash两用例，Browser/Electron各一次。原组件、preload／宿主和持久库真实；没有借此宣称尚未实施的成果接纳／发现UI已验收。JSON为results/ui.json |
| 本任务TS/TSX/JSON直接Biome、`node scripts/check-architecture.ts`、`openspec validate persist-library-analysis-results --strict`、`git diff --check` | 通过；架构14 modules、319 files、0 findings／0 exceptions。Biome保留23条非空断言等warning，无error；未扩大无关清理 |

### 第2组审查、首败及纪律偏差

独立原生代理（gpt-6.1-sol/high）只读审查，先发现被拒请求可污染跨题录清理归属及候选目录替换竞态，再指出根目录捕获／复制入口、max回收依据掩盖内容更新、迟到描述新旧token混合及整数上限。已按上述权威预留、固定root/owner、单调派生与同步观察修复，增加真实回归；最后有限复核未发现新实质问题。独审未代跑最终矩阵，42/42及双宿主结果来自本树实际运行。

首轮RPC为2通过／6失败，夹具把项目放入应用profile，被真实保护拒绝；改为同隔离root下独立项目后7/7通过，后加入准备中撤权／迟到读取最终8项纳入42项。protection首轮10通过／1失败，错误预期停机中接纳必须成功；按现有停机保护核稳定rejected/shuttingDown、可查回执及重开新请求后3/3通过，后加入描述并发。模块首轮6/8的受控撤权错误使用普通Error自带code，沿既有failure被规范为unavailable；改用OperationError表达受控权限撤销后8/8通过。首败分别保留在results/rpc-first、results/protection-rpc及`/home/joshua/.cache/scholoom-library-analysis-module/results/module-first`。联合矩阵39/42的包装回执问题及8项修复证据见下方公共补充记录；最终42/42在独立kernel-accepted目录，不覆盖首败。

辅助代理初期误用pnpm exec触发依赖校验，输出下载／新增均为0，随后全部改为已有Node直接入口；未改锁文件或下载新依赖。平台与其测试两文件曾误用formatter直接写入，后续格式化均通过stdin取得payload再用apply_patch应用；最终diff和工件范围已复核。这些偏差不作为放宽用户约束的授权。

### 剩余范围

第3组负责真实原调用／run／FileEdit／模型事实核验与research接纳编排、共同只读成果资源及用户发现／接纳入口；第4组负责真实worker及产品完整路径整合验收。这里的合成provenance不替代它们。未运行真实模型、科研质量评估、Windows/macOS实际分发或跨平台原生目录夹具。当前没有阻塞本深模块独立交付的问题；本树提交后停止，等待主线接入，不自行同步或扩展后续组。

## 第2组公共文件发布补充（2026-11-05）

本树以`7bf581f`续做第2组，用户授权持续实施及本树提交，不切换或同步工作树。独立只读审查发现候选正文通过可替换父目录按路径写入会外写；本补充为平台`atomicPrivateFile`增加可选目录身份，用私有Node子进程的固定cwd核dev/ino并完成write、sync及rename，沿既有精确unlink机制。不传身份的既有调用保持原行为，library接入在下一提交完成。

公共补充`6ca2769`已提交。后续定向复核指出owner身份也必须从固定root下取得，补充`ownedPrivateDirectory`在固定root的cwd内核原root身份、按单名称创建或捕获普通child；不能通过两次可变原生路径lstat认领外部owner。`private-file-publication.spec.ts`扩为3/3通过，证据为同根`results/pinned-root`；库候选、备份及恢复将在领域提交统一接入。

固定root补充为`72baeff`。联合矩阵首轮39/42，3项在execFile竞态夹具包装下未到达预期文件动作：根捕获使用promisify依赖原execFile的custom属性，包装后结果形状改变。改为与已有精确unlink一致的显式回调读取stdout；原竞态及平台／描述相关定向8/8通过，证据`results/launch-receipt-fixed`。首轮失败保留在`results/kernel-final`及同名JSON，不以修改测试期望掩盖。

`node node_modules/typescript/bin/tsc -p packages/platform/tsconfig.json`及`TMPDIR=/home/joshua/.cache/scholoom/library-analysis-g2/tmp node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/private-file-publication.spec.ts --output /home/joshua/.cache/scholoom/library-analysis-g2/results/pinned-write`通过，2/2。真实磁盘夹具核原字节、坏文件名／错误目录身份拒绝，并在子进程open前替换父目录，外部目录保持空，正文只落入原固定目录。仅Linux实跑；不宣称Windows/macOS验证。此补充不含库业务或科研图接线，第2组仍在实现中，任务不提前勾选。

## 主线首片接入（2026-11-05）

dev在42279ac上接入89a62c9，无内容冲突；用户持续授权审查、接入、提交和下一阶段开发。主线仅接收tasks第1组，后续库接纳、生命周期、资源及UI均未交付，不归档。

主线既有editor已可解析锁定@xmldom/xmldom0.9.12，因此本轮直接使用标准生产worker和测试入口，没有沿用工作树的依赖解析器或替换workerEntry。按protocol→harness→kernel直接tsc重建，刷新kernel migrations及architecture运行资产，通过；tsconfig.tools.json类型、架构0 findings／0 exceptions及OpenSpec严格检查通过。

`TMPDIR=/home/joshua/.cache/scholoom-library-acceptance-next-20261105 node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/execution-history.spec.ts tests/kernel/registered-graph.spec.ts tests/kernel/graph-registration.spec.ts tests/kernel/research-graphs.spec.ts --workers 1`：42项中40通过、2失败，均在5秒内尚未取得首个受控模型HTTP请求。新增原库身份、新旧历史、重启／独立恢复、模型租约守卫、库变化竞态及人工入口防伪全部通过，原cancel／revoke也通过；两项失败分别为原graph-registration资源用例和registered-graph的switch-agent，原错误及trace保留在上述目录的kernel。

缓存`playwright-expect15.config.mjs`只继承原配置并把expect等待改为15秒，仍运行原源码、原标准worker及原断言，仅重跑上述两项：2/2通过，分别10.8秒及18.1秒。证据在同目录kernel-expect15；不把首轮失败记作默认配置全绿，也不为该等待修改业务源码或扩大测试矩阵。两轮均使用隔离配置及真实内部broker／worker／SQLite，外部模型为受控响应。

另派原生独立代理只读复核原提交的protocol、kernel及harness调用链，未发现可复现P1/P2；源码协议窄探针15条断言通过，证据在/home/joshua/.cache/scholoom-89a62c9-review-AMOcRy/result-fixed.log。该独立代理没有复跑主线矩阵，最终接入结论由主线实际运行补齐。未重跑UI、真实模型质量或其他平台分发；本片无renderer变更。用户原有artifacts进度文件保持不动。

## 当前状态与成果

2026-11-05，基线`42279ac`，本包完成第1组“原执行的宿主库身份依据”，属于**部分交付**。主线方案A的正式delta specs和tasks已齐备，严格OpenSpec校验通过；本文件在首片实际实施与验证后创建。进度以tasks为准，整体库接纳功能尚未交付，不归档。

新registered调用初始材料包含库附件或笔记时，宿主沿真实材料ref／basis、read／send核查绑定原`libraryId`；材料异步返回（含抛错）及指令事务提交前复核同一库。证明随原run.graph保存、接续及内部worker初始化传递。原指令补交直接核原结果，普通接续及原调用新尝试保留原证明；旧记录缺省保持，无库材料／普通会话不造证明。恢复副本不将当前库认领为原库，显式新调用独立核验。没有新增表、修改图stateFormat、源Skill快照或library存储。

实际接线与[design的原库身份段](design.md#原库身份先补齐)一致，首片覆盖其Facts入口，不宣称总览中library成果保存、资源／UI路径已完成。proposal完成判据1在本片验证；判据2–4仍由后续片及整合承接。

| 文件 | 本片变化 |
| --- | --- |
| `packages/protocol/src/graph-contracts.ts`、`harness-module-contracts.ts` | 同源声明可选libraryId，启动选择严格拒绝该字段，宿主内部registered初始化及GraphBinding允许携带；既有DTO继续从schema推导，无新增operation或生成映射变化 |
| `packages/harness/src/runtime.ts` | 宿主材料核验窄回调，受理回执优先、跨await核当前工作及最终同步复核；原证明随原调用接续／新尝试传递。实际执行和模型准入保留身份守卫，模型路径重新装配RemoteAgent时同样携带authorize |
| `apps/kernel/src/application.ts` | 从真实当前库捕获新证明、对原绑定仅核对不重绑；材料核查finally及最终提交guard复核，复用原授权／材料入口，人工及Agent预检保持 |
| `tests/kernel/execution-history.spec.ts`、`research-graphs.spec.ts` | 真实库／run／worker／SQLite历史、恢复库新身份、legacy、接续新尝试、模型租约后身份变化、异步／提交竞态及public／内部载荷防伪回归 |
| `docs/development.md`、本change规划工件 | 补实际字段含义及旧历史边界，按主线design落实四项capability规格和分片任务，更新本轮授权范围 |

## 实际验证

环境为Linux、Node24.12.0、TypeScript7.0.2、Playwright1.63.0及既有依赖。测试新profile／library／project／输出全部由`TMPDIR`放在持久目录，未使用用户材料、真实模型或开发服务器；真实进程由测试夹具收尾。没有安装／恢复依赖或修改锁文件、node_modules，也未切分支、再同步、push或操作其它树。

证据根：`/home/joshua/.cache/scholoom-graph-library-O82svS/`，汇总为`verification.json`。

| 命令／操作 | 实际结果与边界 |
| --- | --- |
| 直接`node node_modules/typescript/bin/tsc -p packages/<包>/tsconfig.json`，依次protocol、platform、broker、models、projects、library、harness、editor、research、programs、client及kernel | 已重建本测试宿主所需依赖；首次在editor缺已声明`@xmldom/xmldom`链接而停止，原日志`build.log`保留。缓存确有锁定0.9.12完整安装，用cache的`editor.tsconfig.json`映射其真实类型后editor通过，其余包及kernel继续通过；本包修改后的harness／kernel再次定向构建通过，未用旧dist声明验收 |
| `node packages/platform/build-process-scope.mjs`；复制library及kernel migrations、architecture.json；在research包运行`node build-resources.mjs` | 通过，原生监督及当前v7迁移／运行资产来自当前源码；未重复构建UI或七工作树 |
| `node --import <证据根>/resolve-installed.mjs node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/execution-history.spec.ts tests/kernel/registered-graph.spec.ts tests/kernel/graph-registration.spec.ts --workers=1 --output=<证据根>/kernel` | 初轮**23通过、4失败**。材料失败分支未复核、project-only新增预取令原cancel／revoke持锁用例超时、生产worker缺xmldom链接；这些失败未算通过，下节说明处理 |
| 同入口，只运行新增`model registered execution`，输出`model-before-fix` | 独立审查P2已实证复现：模型租约后换库仍创建文件并进入waiting，20秒期望failed失败；这是修复前反例，不是完成证据 |
| 同入口，`--grep 'model registered execution\|graph material checking\|across cancel\|across revoke'`，输出`kernel-fixed` | 修复后**4/4通过**，含真实worker、模型租约、无模型HTTP和文件无副作用核查；原cancel／revoke语义保持 |
| 同入口，execution-history及research-graphs，`--grep 'execution history\|library graph history\|library identity change\|model registered execution\|research graph reads project and managed library\|human graph requests reject'`，输出`kernel-final` | **10/10通过**。核真实库备份／独立恢复并替换本测试私有库目录、重启按原instruction查回、同指令不触碰当前库、接续及cancel后新attempt保持原绑定、换库拒绝／显式新调用另绑定、legacy缺字段仍可完成、原图恢复副本保护和防伪 |
| cache中`playwright-resolved.config.mjs`运行同一graph-registration断言，输出`kernel-resolved-entry-final` | **2/2通过**。生产worker也导入editor，原命令子进程因缺链接退出；临时workerEntry仅先注册解析器，再加载当前真实`apps/kernel/dist/execution-worker.js`，复用已安装0.9.12。测试副本只调整模块定位及worker入口，不替换业务或断言，expect等待为15秒。初始cache配置缺ESM、绝对`.js`源映射及CJS命名导入的准备失败分别保留，未当作业务失败或通过 |
| `node node_modules/typescript/bin/tsc --noEmit -p <证据根>/tools.tsconfig.json` | 通过。配置extends根tsconfig.tools.json，仅映射已安装xmldom的index.d.ts及本树typeRoots；标准原命令仍受本树缺链接影响，不宣称未经映射的命令已通过 |
| 直接Biome检查本包6份TS、`node scripts/check-architecture.ts`、`openspec validate persist-library-analysis-results --strict`、`git diff --check` | 通过；架构14 modules、316 files、0 findings／0 exceptions。Biome原非空断言警告保留，未扩张为无关修复。暂存提交前再检查实际diff及文件范围 |

真实接线为broker、原科研入口、harness、受管worker、SQLite、原文文件及库备份恢复。身份竞态在现有真实库提供者边界控制返回身份；legacy夹具只移除自己run的新增字段并加入当前会话题录上下文，验证不会回填。模型守卫夹具使用真实模型准入及租约，**不发送模型HTTP**；graph-registration既有普通Agent路径的外部HTTP由受控响应替代。没有新增科研质量、UI或其它平台分发验收结论。

## 审查与问题处理

原生独立审查继承本轮gpt-6.1-sol／high，仅只读核契约、改动、调用链及回归；未修改文件或冒充实跑。

- P2：带模型registered转入execute时没有复制新增authorize，租约后换库仍会读取／创建。先用已有worker-model夹具复现，再在prepared类型和RemoteAgent重装保留原守卫及既有生命周期。修复后回归通过，独立复核确认关闭，无新增确定P1/P2。
- 首轮cancel／revoke超时来自本片把新材料预检扩到project-only图，与既有持锁夹具等待形成阻塞。现仅新库材料或已有原库绑定走新增binder，project-only／legacy保持原路径；两项原行为复验通过。
- 材料异步返回抛错会绕过后置核验。现finally复核原库与权限，库变化不会被迟到结果掩盖，原场景通过。
- 本机缺声明依赖链接属于验证环境问题，保留原失败；只在cache配置与测试启动中复用已安装锁定副本，无下载、安装、生产源码兜底或库数据fallback。主线接入时应在其完整既有依赖环境复核标准入口。

## 未完成事项与下一步

只完成tasks第1组，整体接纳、library成果身份／迁移／发布、回收备份、科研接纳编排、只读资源、UI及整合任务均未完成。没有写library schema／catalog／trash／migrations、editor或UI；也没有引入新的执行权威、模型参数或反向项目映射。

交付主线接收本片后，由主线安排唯一library迁移写者与第2组接口，再顺序接入第3组及第4组真实整合。后续从本任务表、design、当前protocol／harness字段及本次cache证据接续；不得把旧run缺证明改写为当前库或自动重跑来填补。用户持续开发／提交授权仍有效，具体跨树接入和后续库片分派由主线处理；本树本轮停在首片独立提交，不归档。
