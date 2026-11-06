# 实际交付与交接

## 本轮收尾及分发边界（2026-11-06）

七棵开发工作树的成果均已进入dev，本轮保全测试证据后回收；最终只保留主工作区。固定Linux包的合成v7→v8升级、备份独立恢复及普通桌面入口两轮完整冷启动已接收，实际命令、初次夹具失败、隔离与正常退出依据统一见[库成果交付](../2026-11-05-persist-library-analysis-results/delivery.md#主工作区收尾升级恢复与桌面冷启动2026-11-06)。本轮没有修改RIS运行字节、依赖或包体，不重复已有writer／产品及双宿主矩阵。

回收证据位于`/home/joshua/.cache/scholoom-main-closeout-20261106/worktree-archive/`：七树准确HEAD／分支／状态、ignored清单、完整test-results归档、终端及端口快照、停止与移除回执；生态树另存安装元数据、相关包manifest及原越权安装回执。回收前均在0015f47且无未提交改动，19个终端确认停止，随后核无树内活动进程；Orca与Git最终均只登记主树，七个目录已不存在，主线技能符号链接目标完好。未运行回收hooks或强制删除，已合并本地工作分支随Orca回收。

公开分发边界仍未闭合：date/name精确版本的版权通知、name称谓表外部来源授权、date发布edtf文件与所指源码提交的对应关系仍缺依据。已补Apache原文及来源记录不等于这些缺项已解决；生态树安装偏差已保全，不据回收消除记录。主线历史手工六包绑定尚未登记到安装元数据，完整干净安装可复现性仍未验证。Windows／macOS、签名安装包及公开发布不在本轮结论内。后续应在明确的分发任务中处理这些缺口，保持本变更完成／已归档，不为内部验收解除分发限制。

## 包内完整产品路径及随包材料接收（2026-11-06）

本轮用户继续授权检查、接收及推进。生态树9c64fb8已由主线快进保全接收，仅新增Apache2.0官方原文和name词表来源记录、更新本目录README；准确原文11,358字节与既有官方缓存逐字一致。项目、包体、唯一补丁、依赖与运行源码均未改，公开分发限制保持。

生态树实际调用原`package-runtime.mjs`，只将packager资源目录与平台参数指向新cache最小appOutDir；原access／cp／SDK解析未替换。实际复制7份材料及32份SDK嵌套文件，39文件与来源逐字一致，原entry及process-scope保持。该结果只验证afterPack复制，不冒充完整重新打包；证据为`/home/joshua/.cache/scholoom-packaged-path-next-20261105/zotero-ecosystem/RESULT.md/json`及`byte-comparison.json`。主线接收后，仅向此前固定目录包同步README及两个新材料文件，7份材料再逐字核对，回执`/home/joshua/.cache/scholoom-delivery-reception-20261106/packaged-materials.json`；运行字节不变，不为文档补齐重复绿色矩阵。

### 固定Linux目录包的真实业务闭环

项目执行树没有代码提交，始终在7d112ca且Git干净，交付是持久cache证据。实际执行`node /home/joshua/.cache/scholoom-packaged-path-next-20261105/project-execution/product-path.mjs`，成功轮`run-2026-11-05T15-18-23.914Z/facts.json`。main业务根、renderer和Python流程源码均来自上节固定`package-clean/linux-unpacked`，不是源码业务fallback；原外部模型HTTP由合成fixture受控响应，Node24、已准备Python及Quarto/Pandoc仍是包外前置。

真实Electron经研究指令发起full分析、普通Agent调用注册图、真实Python／worker／broker／SQLite完成项目成果；完成时库成果数仍为0，成果区一次明确保存后为1，采用记录另存。随后另一项目／会话从文献详情发现并重开同一Digest修订，原项目analysis目录移走后仍可读取库正文，未发送草稿保持。对同题录经UI保存正式pinned键，实际下载181字节RIS，与UI输出逐字节一致；独立Pandoc读回完整中文／非BMP长键及值内分隔形状，候选reader归一另有诊断。样本是txt摄取生成题录，不推及复杂题录日期／字段矩阵。

原实例收到绑定身份的shutdown、child正常close及profile stopped后，从同包重新serveKernel；库成果仍为原ID／revision，重开正文成功。外部模型HTTP共11次，明确保存、重开、RIS及重启读回均未增加请求，不重新分析。两个自有内核、Electron均正常退出，持久执行实例为exited、controller退出诊断成功；99个本轮观察后代最终不存在，未用kill或只凭根PID消失推断归属已停止。

成功轮的`provenance.json`／`kernel-loads.json`记录宿主真实包内模块及拒绝包外file模块的观察；worker沿包内application默认入口及注册图，不注入workerEntry／executionGraphs替身，宿主hook不声称覆盖worker每一次import。21,572份常规运行文件前后清单一致，科研md/txt另有十份依据；这些清单是验证记录，不增加生产hash门禁。持久截图、下载和profile均在指定cache；Playwright默认瞬态artifacts目录由启动器自行清理，Electron HOME/XDG/TMPDIR另行隔离。默认`--no-sandbox`意味着此处preload/contextIsolation设置不能当OS进程sandbox验收。

独立原生Agent审查交叉核验cache脚本与原始facts、loads、请求、落盘样本：每轮1807个宿主包内模块、13项关键文件与provenance对应；七份库角色文件与移走的原成果逐字节一致，未见夹具代写成果。结论为可接收上述有界证据，无确证P1/P2产品缺陷。审查未重跑产品；它指出重启场景只有内核停启及原Electron页面重载，不证明桌面完全退出后的冷启动，UI正文重开只覆盖Digest。后续不得把此结果扩写为全角色界面或全进程导入覆盖。

首轮在已完成full／保存／跨项目读取后，夹具未从digest tab切回文献库便查找“引用与导出”，locator超时且未发送RIS请求。只对cache脚本补该导航，第二轮全新profile通过；原失败facts／attempt-1.log及两轮正常收尾均保留，不改产品逻辑。主线本轮核对报告、下载诊断、源码加载依据及生命周期材料；此项不重计为137内核或双宿主矩阵重跑。

### 下一项验收边界

本次闭合固定Linux包的一条full产品路径；score_only、Browser、BBT、活动报告、完整冷安装、Windows／macOS、OS进程sandbox及签名发布未在本片验证，真实科研质量沿既有用户样本接受结果。许可来源未决项需具体上游资料，不自动联系或反复同一搜索。下一片补同一固定包的合成v7→v8升级及备份独立恢复，以及桌面完全退出后的无模型冷启动读回；复用已有契约和样本，保护原库后续成果、旧请求与副本身份，不新增功能change。

## 主线目录包补验与来源说明修正（2026-11-05）

用户要求检查各树并继续推进。文献计划校准4f58c0c已由主线快进接收，纯文档验证通过；目录包树在9485a0a按约定停止于缺依赖／旧产物，未生成包，其`RESULT.md/json`在`/home/joshua/.cache/scholoom-product-next-20261105/project-execution/`。主线实际具备这些既有授权内容，因此直接在主线生成新缓存目录包，没有在工作树补装依赖，也没有复用有安装偏差的生态树安装目录或旧包。

本轮证据根`/home/joshua/.cache/scholoom-product-closeout-20261105/`。源码4f58c0c相对此前已验a9a8077仅文档变化，生产代码保持；复用上轮完整生产构建，不把其它树旧dist当本轮依据。219项直接声明均按锁定版本或workspace真实目标核对通过。首轮审计误按包名核workspace别名导致8项误报，改按link真实目标后通过，原审计保留。安装元数据仍未登记历史获准手工绑定六包，未改写它来制造一致；本轮可证明当前内容与运行，不宣称全新frozen-lock安装可复现。

在`apps/desktop`执行`npm_config_offline=true npm_config_ignore_scripts=true npm_config_manage_package_manager_versions=false ELECTRON_SKIP_BINARY_DOWNLOAD=1 node ../../node_modules/electron-builder/out/cli/cli.js --dir --linux --publish never --config electron-builder.yml -c.electronDist=<主线>/node_modules/electron/dist -c.npmRebuild=false -c.directories.output=<证据根>/package-clean`，exit0。复用本机Electron44.5.1，afterPack实际核固定entry／process-scope并复制第三方说明及SDK嵌套资源，没有安装或下载。产物二进制名为`@scholoomdesktop`，不按productName猜路径。打包器的重复引用、缺author／repository提示保留，不据此引入依赖或无关元数据修改。

- `node <证据根>/verify-package.mjs`：包内真实六包CJS、固定Node24 entry、中文／非BMP完整长正式键、独立Pandoc读回及实际ManualApplication→broker→ManagedNode→library→Pandoc通过，`packaged-proof.json`。六包realpath全部位于新包，四个patched发布文件与已核源码一致。首次helper仍指旧`package-final`目录，加载前失败；改为新`package-clean`后通过，未用源码resolver兜底。
- `SCHOOLOOM_PACKAGED_DESKTOP=<证据根>/package-clean/linux-unpacked/@scholoomdesktop TMPDIR=<证据根> node node_modules/@playwright/test/cli.js test --config playwright.config.ts tests/smoke/entrypoints.spec.ts --grep 'desktop loads React|desktop closes without' --reporter=list,json --output <证据根>/packaged-smoke-corrected`：2/2，真实新包Electron启动／sandbox preload、关闭后独立内核驻留及再开重连通过。首轮误用不存在的`scholoom`名导致两项ENOENT，保留`packaged-smoke.json`；修正实际路径后`packaged-smoke-corrected.json`无失败／跳过。既有Playwright启动器默认传`--no-sandbox`，此处sandbox仅指renderer/preload配置，不声称操作系统进程sandbox已独立验收。
- 新包独立CLI从cache cwd执行status→start→status→stop→status，通过，`cli-proof.json`保存原instance/PID和终态；只操作本轮新profile。受管RIS验证关闭自有ManualApplication，Electron沿原fixture关闭自身窗口及应用，并由隔离profile核停止。无用户库或其它运行实例被接管。
- 新包library迁移12、kernel迁移5、分析source47及skill_graph7文件与源码逐字一致，architecture一致，`resource-proof.json`。首次清单漏排.git文件导致缺项，按生产build-resources同一过滤后通过，未补造包内.git。没有执行科研Python或新增真实模型质量评价；Node24／Quarto／Python依然是明确包外前置。

第三方调查的主模型429中断已核终端，原材料由主线接续整理；name编译文件未保留外部词表出处的事实偏差已修正，date/name通知及外部来源／edtf对应仍未闭合，见同目录investigation新增首节。新目录包在打包后仅用apply_patch同步这份README修正并逐字核对，`notice-sync.json`记录该操作；运行字节未改，运行验证不因文档修正重复。未将这个内部目录包宣称可公开发布。

当前只补足包内加载、受管RIS、资源及启动生命周期证据。包内分析→入库→跨项目重开→RIS下载的完整产品验收尚未运行，由下一独占工作包承接；不把既有开发UI4+4重计为包内通过。本轮没有源码、DTO、依赖或正式契约变化，不新开功能change；Windows／macOS、签名安装包、完整冷安装和公开发布仍未验。

## 主线RIS产品路径最终接收（2026-11-05）

本变更11/11完成。生态树被502服务错误中断，主线核对未提交实现后保全为f1e21ab，由a9a8077接入；与文献UI合并后的主线在既有授权六包环境完成独立复核。下列历史切片的“尚未接线”描述记录当时状态，当前以本节和tasks为准。

design第1.4片已落实：内部固定Node/entry、空argv，经broker／ManagedCommands／ManagedNode执行；排队与实际启动前核原工作域及授权。editor复用容量及损失诊断，非零／畸形／超限结果不发布text。库输出核已保存修订和正式键，缺键拒绝，RIS不套BibTeX字符限制。候选reader与实际Pandoc独立读回的归一分开报告。人工、项目Agent及全局Agent共享权威；原弹窗启用.ris及真实下载，不修改题录草稿或用户文件。

### 主线实际验证与分发边界

证据根`/home/joshua/.cache/scholoom-product-main-final-20261105/`。准确构建、137项组合内核及内部／外部边界见另一变更的“主线产品路径最终接收”。本轮137/137包括8项真实RIS产品及15项writer、原书目、权限、固定命令及取消／unknown回归；普通和全局Agent仅在外部模型HTTP替换，受管进程、broker、库和Pandoc真实。`kernel.json`无失败／跳过／flaky。

`TMPDIR=<证据根>/ris-tmp SCHOOLOOM_UI_TMPDIR=<同目录> SCHOOLOOM_UI_PORT=6484 SCHOOLOOM_UI_DATA_DIR=<证据根>/ris-ui-profile SCHOOLOOM_UI_OUTPUT_DIR=<证据根>/ris-ui PLAYWRIGHT_JSON_OUTPUT_FILE=<证据根>/ris-ui.json node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-citation-formats/playwright.config.ts --reporter=list,json`：4/4。Browser／真实Electron各验证格式导入、CSL引用／书目、实际剪贴板、RIS下载字节、损失提示、无效样式、撤权、原键请求未知及切对象迟到回执；浅／深／窄和RIS截图保留。不调用模型完成格式转换；原生保存对话框的覆盖确认未自动化。

两轴独立审查均无确证P1/P2；类型／架构及定向Biome通过。六张视觉检查及父Agent对窄窗滚动取景的核对见另一变更最终接收：主动作可见，独立滚动不当作控件丢失。主线未运行安装器、未复制生态树node_modules、未新增依赖。此前独立writer真实Linux解包资源／CJS加载证据及本轮生态树完整受管运行证据可证明资源路径可运行，不能证明干净整包发布。源码及普通运行验收完成，最终干净目录包、date/name版权通知／外部来源／date完整源码对应关系和其它平台沿发布限制保留。

### 生态树依赖操作偏差

生态树执行一次被禁止的`pnpm exec biome check`，触发workspace依赖恢复。原始回执`/home/joshua/.cache/scholoom-ris-product-20261105/unauthorized-install-receipt.json`显示all20 workspace projects、+9/-2、resolved907/reused775/downloaded9/added9；安装窗口manifest包括既定六包及semver5.7.3、semver6.3.2、tslib2.9.1。每包网络事件与全局store写入范围未完全核清，不能将manifest列表等同逐包下载证明。tracked根锁文件已恢复，安装树元数据／链接未还原；现场保留，不擅自删改。

该树`package-final`及`packaged-proof.json`标记`installationTreeDeviation=true`，仅作Node24包内CJS、固定entry／broker／ManagedNode／library／Pandoc运行证据。该偏差已向用户明确报告，不从此前六包许可推定获准。主线使用此前已批准精确六包绑定，标准构建及本轮验证均直接Node运行，无新的安装行为；不把生态树目录包当作规范依赖环境或公开发布通过。

### 后续

正式规格同步后归档本功能变更；后续独立处理干净环境分发证据和上游许可来源。没有升级任何包、开放任意参数或网络输入，也没有Windows／macOS、签名安装包、三平台发布或新增真实模型质量结论。历史失败／修复及前片授权保留于下文。

## 主线独立 writer 模块接收（2026-11-05）

84e1b50由4d57112无冲突接入，第5节完成、整体10/11，公开RIS导出仍未接线，1.4不勾、不归档。用户的精确六包离线授权持续有效；主线从已核验树只复制六个新包目录及两个editor相对链接，不覆盖现有路径、不下载或恢复其它依赖。实际主线lock与旧importer／package／snapshot核对、唯一补丁逐字核对及证据见[persist主线3.2接收](../2026-11-05-persist-library-analysis-results/delivery.md#主线第32片接收修复及产品入口安排2026-11-05)。

主线真实writer15项、原Pandoc书目6项均在118组合首轮通过；首轮109/118及9项旧worker就绪超时、后续77项资源／报告修复复验及双宿主4项结果分别保留，不以合并统计掩盖失败。规范／契约独审对RIS模块无确证P1/P2；资源外发P2已在所属路径修复。已有Linux解包目录writer/entry与主线dist一致，独立Node24完整含分隔形状的中文／非BMP键冒烟通过；未在主线重新打包或宣称对外发布。date/name的真实许可／外部来源限制沿third-party README保留。

下一片由生态线按design“第1.4片”交付内部固定受管端口、共享预算／损失诊断、原正式键与修订核查、普通／全局Agent授权、库输出和真实双宿主下载。主线已更新共同UI规范，生态线不并写文献分析UI、research查询或公共styles。只在实际全部接通并验收后勾1.4；不新增或升级依赖、不运行真实模型或开发服务器，完整许可证据和其它平台分发不冒称通过。

## 主线固定 argv 接入验收（2026-11-05）

主线以fdc8a3c接收b9c60bb，保留已合入库笔记、库成果及3.1；只处理design中同一依赖授权的文档冲突，代码无冲突。直接Node/tsc重建受影响kernel及共同protocol／harness／research，刷新运行资产。实际组合命令和模拟边界详见[persist主线3.1验收](../2026-11-05-persist-library-analysis-results/delivery.md#主线第31片接入验收2026-11-05)，证据在`/home/joshua/.cache/scholoom-analysis-acceptance-main-20261105/`。

本轮88/88通过、0跳过，含固定argv两通用入口、排队绑定／有效执行变化、异步beforeLaunch、真实进程树取消、故障后停止unknown及库／科研接纳原回归。类型、架构、定向格式、OpenSpec及diff通过；无新的RIS产品／UI测试。规范与契约两轴独立审查均无确证P1/P2，原普通命令与同源授权保持。

精确六包及唯一RIS补丁授权持续有效，主线本轮未安装／下载依赖。为避免与库成果共同资源片并写manual及editor装配，下一工作包先落实第5节离线依赖、独立固定writer／entry、许可说明与实际分发资源证据；新模块独立提交后，再接内部平台契约、受管装配、库及双宿主产品路径。新增独立模块任务后为9/11，1.4仍未完成，RIS导出仍unavailable，不归档，不称已完成分发。

## 主线接收修复原型及后续授权（2026-11-05）

49ad779的五份文档／补丁／原许可已由主线保留历史接入，未作为RIS产品交付。主线核缓存final-assessment及原补丁：47例、27接受／20结构化拒绝，三项已定位根因在缓存闭合；CJS实际入口与ESM源补丁核对、字段损失和许可证据分别保留，productionComplete=false。

用户随后明确回复“允许按该范围离线接入”。准确范围为/home/joshua/.cache/scholoom-ris-writer-verification-20261105/project-integration-approval.md中的六包固定版本、editor两个直接声明、四个传递解析、唯一补丁登记及必要锁文件变化；不下载、不升级其它包，不将其扩大为任意安装／恢复。主线已把该许可交接生态线，不重复询问。当前工作包先实施固定argv公共约束，独立提交并接收后再同步推进RIS产品接线；六包尚未在项目准备，任务1.4仍未完成，change不归档。

## 当前状态与成果

交付已完成的 CSL JSON／BibTeX 双向、RIS 导入及安全样式引用切片，RIS 导出缺口保留，整个 change 不归档、不 push。原起点为 `1be5fc33f5a7164dd141122997750d05cec41bbe`，本树 `leike0813/zotero-ecosystem` 起始干净；没有操作 dev 或其他工作树，也未接入主线 `8f9c471`。用户授权本树实施与独立提交，后续明确回复“允许复用并离线绑定现有版本”，仅授权 editor 声明及离线绑定项目既有 @xmldom/xmldom@0.9.12。

实际实现沿 design 图：GUI／Agent → broker → library → editor → 受管 Quarto Pandoc。唯一 schema、派生 business-types、消费策略和注册已接通。库原输入沿既有 batch request 保存，逐项题录及正式键共同提交；不改 library schema／migrations，不改 literature-analysis 上游快照。格式为 CSL JSON／BibTeX 双向、RIS 导入；RIS DA 月日及 BibTeX DOI／日期日精度损失明确诊断，扩展字段不宣称无损。RIS 原文逐记录明确 ID 才可作为正式键候选，转换器生成 ID 不晋升。

“引用与导出”复用库工具栏／Dialog，绑定实际选择和已保存修订；本地 CSL 文件及语言明确提供，复制纯文本及下载共用两宿主路径。正式键显式提交使用共同 commitRecords；未知请求保存于原库／窗口／条目草稿并订阅变化，不自动重放。接续、权限、迟到回执与本地草稿独立。输出仅产生 Blob 下载，不直接写入用户路径；真实下载字节已验证，原生保存对话框的覆盖确认未自动化。

CSL 生产源码已接入 DOMParser，结构解析后检查根命名空间、DOCTYPE 和所有命名空间下解码后的 link/rel；另补 XML 1.0 字符／数字引用语法与码点、裸 `]]>` 校验。rel 去空白拒绝 Pandoc 删除裸 CR 造成的父样式混淆。普通文档链接不获取，样式失败不 fallback。正则仅补字符级检查，不取代 XML 结构边界；非 CDATA／注释／PI 中的字面 `]]>` 保守拒绝，属性值同样需转义。

离线绑定：先核对 `/home/joshua/.cache/scholoom-citation-formats-20261104/csl-reuse.patch` 的实际源码，再以 apply_patch 修改 editor manifest、唯一 editor lock importer 和实现。现有 lock package resolution/snapshot 未改；以 Node fs 核对已安装包名称／版本后，仅创建相对符号链接 `packages/editor/node_modules/@xmldom/xmldom` → `../../../../node_modules/.pnpm/@xmldom+xmldom@0.9.12/node_modules/@xmldom/xmldom`，拒绝覆盖冲突链接。未调用包管理器、未联网、未下载／升级；该包 MIT 许可保留在既有安装中。bibliojson 4.1.0（LGPL-3.0）仅核 exports，不复制或改写其源码；当前转换复用已有受管 Pandoc。

## 实际验证

本机 Linux，Node 24.12.0、Quarto 1.9.37／Pandoc 3.8.3。独立样本见 `tests/bibliography-fixture.ts`，由 CSL／BibTeX／RIS 字段定义人工写成，预期不取转换结果自行生成。未调用真实模型；Agent 机械接线只替换外部 Anthropic HTTP 为现有受控模型，内部执行、工具、broker、库与授权真实。

所有直接 Node 命令均从本工作树运行。隔离根 `/home/joshua/.cache/scholoom-citation-formats-20261104`，测试端口 6393，只由现有静态 server 和 fixture／teardown 管理自有进程；DISPLAY 经 `xdpyinfo` 确认可用。

- 生产构建：临时 `/home/joshua/.cache/scholoom-citation-formats-20261104/build.mjs` 按依赖顺序执行已声明 package build 脚本，PATH 指向现有本地二进制，无安装。实际覆盖 protocol、broker、platform、client、models、projects、programs、library、editor、harness、research、kernel、desktop、zotero-host，均通过；原审查修复构建日志 `build-review.log`。XML 接入后再执行 `node <该 helper> packages/editor apps/kernel apps/desktop`，日志见新隔离根 `/home/joshua/.cache/scholoom-citation-formats-xml-20261104/build-final.log`，通过。最后数字引用语法补丁仅影响 editor Node 端，另以 `node node_modules/typescript/bin/tsc -p packages/editor/tsconfig.json` 重编译最终生产 dist；静态 renderer／Electron main 无该实现内嵌。
- `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.tools.json`、desktop／kernel／editor／harness／library／research 类型检查及四个 report fixture tsconfig 均通过；其余共享包实际 build 包含 tsc。曾因旧 dist 缺主线新增导出失败，刷新全体产物后通过。
- `node scripts/check-architecture.ts`：14 modules、312 files、0 findings、0 exceptions；新增临时文件写入已移到 editor 原 runtime adapter，不扩大系统访问例外。
- `TMPDIR=<隔离根> node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/library-formats.spec.ts tests/kernel/bibliography-conversion.spec.ts tests/kernel/literature-catalog.spec.ts tests/kernel/manual-application.spec.ts tests/kernel/editor-runtime.spec.ts tests/kernel/catalog-context-contracts.spec.ts tests/kernel/public-contract-baseline.spec.ts`：最终 58/58 通过。
- 同入口运行 `tests/kernel/architecture.spec.ts tests/kernel/library-organization-contract.spec.ts`：12/12 通过。
- 同入口 `tests/kernel/literature-integration.spec.ts --grep 'shared clients observe'`：1/1 通过，真实 Agent 摄取及 send 撤权。`editor.spec.ts --grep 'visual|bibliography'` 和 `--grep 'actual html'` 分别 1/1 通过。
- `TMPDIR=<隔离根> node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-citation-formats/playwright.config.ts --output <隔离根>/ui-review`：Browser／真实 Electron 各两个场景，最终 4/4 通过。包括选择样式、引用／书目、实际系统剪贴板、下载字节、无效 CSL、撤权、重挂载后原条目的旧键回执清理及换对象迟到回执。RPC gate 只暂扣消息以控制时序，实际领域操作不替换。
- UI 画面位于 `ui-review/.../citation-output-{light,dark,narrow}.png`。初轮“dark”图其实 system→light，已改为实际选择 dark 并核主题后补验；窄图滚动到实际下载操作。父 Agent 实看初轮、visual_reader 核六图，容器裁切为可滚动内容，未发现需要改共享布局的问题。
- `openspec validate add-library-citation-and-formats --strict`、`git diff --check` 通过；最终 20 个任务源码／配置／夹具的 Biome check 通过（harness 中 9 个既有非空断言警告，不新增）。库 schema／migrations、上游快照未改变；manifest／lock 仅为上述已授权的精确复用。测试样本由字段定义独立手写并保留来源链接，未复制上游业务实现。

XML 接入后的最终增量证据（隔离根 `/home/joshua/.cache/scholoom-citation-formats-xml-20261104`）：

- `TMPDIR=<新隔离根> node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/citation-security.spec.ts tests/kernel/bibliography-conversion.spec.ts tests/kernel/library-formats.spec.ts --output <新隔离根>/kernel-final`：16/16 通过，真实 ingest／broker／受管 Pandoc／项目 RIS 排版继续通过。
- 独立审查最后补丁编译为实际 editor dist 后，同入口仅运行 `tests/kernel/citation-security.spec.ts --output <新隔离根>/security-final`：1/1 通过，31 个拒绝样本返回 invalidRequest；有效独立样式（含合法编码字符、普通 HTTP 文档链接及注释中的声明文本）成功，整个真实本机 HTTP server 请求计数为 **0**。无 loader、无内部模块替身，入口为生产 ManualApplication。
- 最后生产编译后，`TMPDIR=<新隔离根> node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-citation-formats/playwright.config.ts --output <新隔离根>/ui-verified`：Browser／真实 Electron 共4/4通过，使用同一生产 dist；普通样式、复制／下载、失效样式／撤权与未知键接续均实跑。先前 XML 轮 `ui-final` 也为4/4，最终依据为 `ui-verified`。
- 最终 `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.tools.json`、`-p apps/kernel/tsconfig.json`、`-p apps/desktop/tsconfig.json` 通过，editor 最终生产 tsc 通过；`node scripts/check-architecture.ts` 再核为14 modules／312 files／0 findings／0 exceptions。没有重复旧绿色全矩阵。

保留的首次失败：旧库 dist 没复制迁移、旧内核没有格式分派；引用误带书目、JSON nocite 为空；测试把项目放在 profile 内；UI 管理区展开遮住列表、双宿主重复 DOI 正确复用、Playwright option disabled 匹配误判。分别修构建准备、实际 AST 及 fixture 后补验，不当作未修业务失败。没有放宽领域授权或修改依赖来让这些测试通过。

## 审查与问题处理

独立审查发现四项，已修并补定向验证：harness 库端口采用 checkpoint 处理后的完整 fileContext；RIS 生成键不晋升；待核查键订阅原草稿；warnings 64KiB 及完整结果 1MiB 字节预算。并发同 batch 转换不得重绑首个受理者授权；逐项写边界保留该上下文，失效即 interrupted，显式 resume 只处理 pending。候选键内部提交延迟通知到外层事务完成。

安全独立审查另发现裸 CR 父样式绕过、xmldom 漏报 NUL／非法数字引用和裸 CDATA 结束符，均修正；第二轮指出带符号／空白／缺分号等非法数字引用语法遗漏，已补齐。最终只读复核确认已报告问题闭合，无剩余已知 must-fix。审查的离线 Pandoc／源码探针不替代生产回归；实际 HTTP 计数与最终产物验证见上节。

执行偏差如实保留：一次 `pnpm --config.optimisticRepeatInstall=false --filter @scholoom/library build` 仍自动恢复 3 个包（无下载、当时锁文件和 manifest 无改动）；后续主构建全部直接 Node。曾运行一次 Biome `check --write` 和一次生成物 `format --write`，修改局限本任务文件；后续格式化只以 stdin 取得结果再 apply_patch。子 Agent 回报使用 pnpm typecheck／exec；最终结论使用主侧直接 Node 的实际结果，不依赖其报告。最终补充字符引用检查最初有 TypeScript 可选捕获组错误、import 排序错误，修复后类型／格式通过，不影响最终通过证据。

## 未完成事项与下一步

1. RIS writer 仍缺失，任务 1.4 保持未完成；下一步须核定成熟 writer 的可用来源与许可，经另行授权准备依赖后复用，不自造大型解析器。当前 GUI 明示不可用，GUI／Agent 同一领域入口返回 unavailable。其余已完成切片按本次授权提交，不冒充全8项完成、不归档。
2. macOS、Windows、真实模型科研质量、分发包和原生覆盖确认没有实跑。BibTeX DOI／日期日精度与 RIS DA 月日已有实际损失诊断；不能宣称无损往返。
3. 原始安全失败证据保留：`--sandbox` 下编码父关系请求曾计数 1；临时候选／loader 验证仅属调查，当前生产回归不再替换内部源码。所有日志与截图留在上述缓存隔离根，不进入提交；本树之外无变更，服务由各 fixture 回收其自有进程。

## 主线接入与复核（2026-11-04）

来源提交`f2843cf`通过保留历史的合并`8e80c0c`接入dev。主线独立审查发现两项P2：批次未重查原项目信任及库读权；合法全局会话被项目专属书目路径拒绝。现由ingest／resume共用逐项授权回调，固定书目workspace绑定可信application会话，受管命令继续核模块、会话、完整执行身份、容量及取消。未绑定workspace、目标只读和通用程序权限保持原限制。独立源码复核确认两项闭合；运行补验如下。

主线沿用户授权核对既有包版本后离线绑定同一xmldom，没有下载、安装器或版本升级。生产产物按protocol、library、editor、harness、research、kernel依赖顺序重编译，桌面`electron-vite build`通过。首轮UI因主线漏复制宿主策略资产而报告“模块未获准消费该操作”，刷新唯一`architecture.json`的内核构建副本后重跑，不修改策略绕过授权。

- `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/managed-commands.spec.ts tests/kernel/bibliography-conversion.spec.ts tests/kernel/citation-security.spec.ts --workers 1`：21/21通过，含绑定全局workspace、异会话／失效实例／只读拒绝、排队撤权、原转换及31种危险XML拒绝／HTTP零请求。
- 同入口`tests/kernel/library-formats.spec.ts`原9项9/9通过；新增`--grep 'agent ingest rechecks|application agent imports'`3/3通过。前两项使用真实broker／库／项目，仅执行实例资格为受控提供者，人工撤权在原Agent异步上下文之外触发，核已完成项保留及显式resume只处理pending。第三项是真实harness／worker／受控HTTP的全局BibTeX摄取、实际题录修订输出CSL书目，并验证项目文件摄取仍拒绝。初次辅助夹具的上下文与轮询错误已修复，不作为生产失败。
- `SCHOOLOOM_UI_PORT=6394 node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-citation-formats/playwright.config.ts`：Browser／真实Electron共4/4通过，真实剪贴板、下载及迟到回执；只提供静态生产页面。完整证据根`/home/joshua/.cache/scholoom-citation-main-acceptance/`，分别为`editor-command`、`library`、`auth-final`、`ui-policy-refreshed`；失败轮`ui`和辅助`auth`保留。
- `tsc --noEmit -p tsconfig.tools.json`、kernel／desktop类型、定向Biome及`git diff --check`通过；架构14模块／313文件／0问题。三份delta已逐块同步正式规格并比对，正式规格25/25通过。

本次仅接收已完成切片，RIS writer仍无实现；任务保持7/8，change保持活动，不归档，不宣称跨平台或真实模型科研质量通过。

## RIS writer 缓存候选验证（2026-11-05）

本轮基线为 `6ff9e9a`，用户授权以缓存 `prepare-plan.md` 限定六包准备与验证；没有同步dev、修改项目源码／manifest／lock、运行真实模型或开发服务器。项目写集仅 investigation／design／本交付记录；tasks不变，1.4未完成。实际字段结果与承接判断以 [investigation 的缓存验证](investigation.md) 为准，未修改的 Citation.js 0.9.0 text writer 不满足直接产品接入条件。

证据根 `/home/joshua/.cache/scholoom-ris-writer-verification-20261105/`，Node24.12.0／npm11.6.2／实际Quarto Pandoc3.8.3。按顺序实际执行：

1. `node <证据根>/metadata-check.mjs` → `metadata-check.log`／`closure.json`，0：官方发布元数据核完整运行／optional／peer闭包，恰6个已授权版本、7条有效边，无额外包；core/plugin gitHead匹配固定上游。只有metadata GET。
2. `node <证据根>/prepare.mjs` → `prepare.log`／`tarball-receipts.json`，0：获取6个精确发布归档，全部SHA-512匹配，生成缓存install/package.json，无项目写入。
3. `npm install --prefix <证据根>/install --cache <证据根>/npm-cache --userconfig <证据根>/user.npmrc --globalconfig <证据根>/global.npmrc --offline --ignore-scripts --no-audit --no-fund --workspaces=false --package-lock=true` → `install-offline.log`，0：6包。本机项目既有依赖未新增／升级。首次user/global均为`/dev/null`时npm在配置阶段退出，失败留`install.log`；改为两份缓存空配置后通过，未绕过安装脚本限制。
4. `node <证据根>/audit-install.mjs` → `installed-inventory.json`，0：已安装manifest／锁与完整闭包一致。六包声明MIT，4份随包许可正文保留；date/name无独立正文，如实保留分发前归属补证限制。最初临时inventory遇缺正文中断，未伪称全部许可文本齐备。
5. `node <证据根>/verify.mjs` → `verify.log`／`probe-summary.json`／`results/`／`network-result.json`，0：实际候选API运行32例，预先写定兼容预期无偏差，但17例部分完整性检查失败；退出0仅为实验复现口径。原始RIS、独立reader stdout/stderr均保留，未加入自制writer或mock内部实现。HTTP正对照1、候选加载与固定对象数组写出阶段请求0／API观察0；仅说明本轮样本，fixture自有接收器和子进程正常退出。
6. `node <证据根>/assess.mjs` → `assessment.log`／`final-assessment.json`，**2（有意拒收）**：`NOT_ACCEPTABLE_FOR_DIRECT_PRODUCT_ADOPTION`，不是基础设施故障。该结论区分writer缺字段、reader读回损失、键／注入／Unicode失败，不将其余局部检查true当安全或无损。完整命令和不覆盖原结果的缓存重放方式见缓存README。

独立 `gpt-6.1-sol high` 只读复核确认主要边界有证据，并要求上述退出码、兼容预期、字段损失与网络范围口径校正，已纳入同一记录。没有候选源码修复、生产受管入口／broker／库／UI验收、分发或跨平台证据；现有主线P2修复及既有回归保持。到本轮候选可行性与未闭合边界明确即停止，不自动扩展其它功能。

收尾实际检查：`openspec validate add-library-citation-and-formats --strict`、`git diff --check`通过；9个本地文档链接存在，文档秘密模式扫描无匹配。写集仅上述3份文档，根／editor manifest、pnpm-lock及tasks逐字与`6ff9e9a`核对一致，7/8且1.4未勾；只读核对自有回环端口已释放。不重建旧产物或重复旧内核／双宿主矩阵。

## RIS 三根因修复原型与接入方案（2026-11-05）

本轮基线`59bff43`，没有同步dev或接入其它树变更。用户明确授权在既有缓存下新建隔离副本、用apply_patch做最小修复和可审查方案；未运行安装器／下载／模型／服务。项目写集为本change三份文档及补丁／原MIT许可工件，未登记patchedDependencies或改生产源码／依赖／锁，tasks保持7/8、1.4未完成。生产待批准文件、封闭内部入口及验证方案见同一 [design](design.md)，实验事实及损失归属见 [investigation](investigation.md)。

新证据根`/home/joshua/.cache/scholoom-ris-writer-verification-20261105/repair-prototype-v1/`。只以Node fs.cp复制原六包到新目录，先记录原件哈希，再用apply_patch改CJS／ESM各两行语义：完整ID和去掉70单元折行；没有重写text formatter。最小补丁与原许可证在`artifacts/`可审查，未装进产品。固定纯JSON数组入口在序列化前拒绝控制字符／非法Unicode／缺键等，保留错误码、原因和字段路径；不静默清洗用户文字。候选及独立reader的损失分别诊断，不用基线true冒充无损。

实际命令／结果：

- `node <新证据根>/run.mjs` → `run-3-controller.log`／`run-3/`，0：最终47例、27接受／20结构化拒绝；所有接受例使用本机既有Quarto Pandoc3.8.3独立解析，此缓存runner不是生产ManagedNode验收。完整长键不碰撞、长中文／非BMP文本正常可用，原注入输入不发布text；实际方法观察到HTTP/TCP/DNS/fetch/undici调用0，观察器在候选加载前载入，不启动监听服务或mock响应，范围限该固定路径。
- 首轮`run.log`／根results为46例中两条reader空格预期失败，`round1-sources/`和结果均保留。用手写RIS经真实Pandoc确认空格归一；Cite自带reader另截断值内分隔形状。更正诊断层次与reader预期后`run-2/`46例通过，未改写writer文本；保留`round2-sources/`。不能把候选自读改变都归因于writer，也不隐去这些失败。
- `node <新证据根>/run.mjs --signal-check` → `signal-check/`，**1（预期拒绝成功）**：只让自有child接收SIGTERM，明确code=null／signal=SIGTERM不能通过。独立只读审查发现的另一个问题是对象共享引用在JSON.stringify前可放大；现已前置拒绝重复／循环引用，并以小型共享图回归，未运行内存膨胀样本。最终源码复核确认两项must-fix闭合。
- 在原发布包目录执行`git apply --check <新证据根>/citation-js-plugin-ris-0.9.0.patch`，0。`node <新证据根>/verify-originals.mjs` → `source-receipt.json`，0：251原文件未变，六包副本仅四个发布文件有声明改动；patch SHA-256为`57356cd0e84fa3f2423e07c4bac32820a2d85a792c89c9d365135dba84908f17`。版权及已有许可原文不改，date/name许可正文缺项不编造。
- `node <新证据根>/assess-prototype.mjs` → `final-assessment.json`／`assessment.log`，0：`THREE_IDENTIFIED_ROOT_CAUSES_CLOSED_IN_CACHE_PROTOTYPE`，productionComplete=false／task14Complete=false／lossless=false。CJS实际入口已测；ESM仅源补丁核对。缓存README保留实际命令、重放方法和未覆盖边界。

本轮达到“已定位三根因有真实修复、原型／生产差距与具体批准范围可审查”的停止条件。原发布text writer直接拒收的历史结论不撤回，修复版仅为下一实施候选；date/name归属／许可正文、项目六包与patch锁定、固定受管入口注册、权限／容量／取消／unknown、真实库／双宿主和分发仍是生产前置。未重跑旧绿色矩阵，不归档、不push，不自动继续产品接入。

收尾检查：`openspec validate add-library-citation-and-formats --strict`、`git diff --check`通过；16个本地文档链接存在，秘密模式扫描无匹配。工件逐字匹配已测cache patch和原包MIT许可；再核251个原文件哈希不变。根／editor manifest、workspace配置、pnpm锁及tasks与`59bff43`一致，当前写集仅三文档＋patch／许可，不包含生产文件或缓存运行工件。

## 独立公共补充：宿主固定 argv（2026-11-05）

活动基线保持 `49ad779f3b11981d61dc86f9e986c818bcc839b7`，本轮未同步／切分支，未操作 dev 或其它树。按用户明确授权实施 design 末节的独立公共补充，写集仅 `apps/kernel/src/commands.ts`、原 `tests/kernel/managed-commands.spec.ts`／`platform-command-contracts.spec.ts` 和本 change 的 design／tasks／delivery。没有改 protocol、manual、library、schema／migrations、manifest、lock、patchedDependencies 或 RIS entry，没有安装／下载包。

实际行为：宿主 executable 登记支持原 string 或 `{ executable, fixedArgs }`。string 保留普通 caller argv；固定项要求 caller args 为空，宿主 args 包含固定 entry 和全部参数，连原样重传也拒绝。prepare／execute／start 共用解析和按值复核；受理时复制请求，等待后及实际派发前重新核对程序路径、固定类别／参数、workspace 和原调用／授权执行身份。等值描述／身份重建可用，原对象参数修改、程序切换、固定项降为 string、workspace／有效实例／caller 身份变化均拒绝。execute 和 start 共用 beforeLaunch 后再次确认，沿原 ProcessAdmission、runCommand、ManagedNode，未新增进程管理或任意 Node 入口。原 beforeLaunch 的真实资源检查责任不改变，不承诺对外部文件替换作完整 OS 级拦截。

证据根 `/home/joshua/.cache/scholoom-fixed-argv-20261105/`；本机 Linux、Node v24.12.0。所有命令在本树执行，使用已安装入口，无 pnpm exec／依赖恢复。受影响生产构建为 `node node_modules/typescript/bin/tsc -p apps/kernel/tsconfig.json`（0），测试实际导入重建后的 `apps/kernel/dist/commands.js`。

实际验证与可复放入口（下列 `<cache>` 指上述证据根；测试均设 `TMPDIR=<cache>`）：

- `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/managed-commands.spec.ts tests/kernel/platform-command-contracts.spec.ts --output <cache>/targeted-final`：**44/44**，日志 `targeted-final.log`。覆盖空参数合法固定执行、替换／追加／caller 脚本拒绝、两个真实 broker 通用入口、队列绑定／撤权／取消、等值重建／请求修改、异步 beforeLaunch／launchInput 后复核；原普通合法命令、application 绑定、真实执行失效与启动期间拒绝继续通过。固定 command／program 的实际进程树取消确认、故意仅杀本轮自有 controller 后 outcomeUnknown／占用保留通过，不从根 PID 消失推断停止。
- `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/command-observation.spec.ts tests/kernel/process-admission.spec.ts tests/kernel/program-runtime.spec.ts --output <cache>/related`：**23/23**，日志 `related.log`。普通 string 的流式 Unicode 输出、programCancel／停止、容量准入和未知归属回归通过。program-runtime 使用其既有领域端口替身，只证明相应独立模块行为；真实命令停止证据来自上项及 command-observation。
- `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/program-runs.spec.ts --grep 'manual program runs|a silent program|moving a queued entry|Agent parent cancellation and handoff' --output <cache>/program-integration`：**7/7**，日志 `program-integration.log`。真实宿主程序／CSV、静默程序取消后代、排队入口替换拒绝、Agent 父取消与 handoff 四种既有场景保持；未选会准备 Python 环境的用例。
- `node node_modules/typescript/bin/tsc --noEmit -p apps/kernel/tsconfig.json`、`node node_modules/typescript/bin/tsc --noEmit -p tsconfig.tools.json`：均0，日志 `kernel-types.log`／`tools-types.log`。
- `node scripts/check-architecture.ts`：0，**14 modules／313 files／0 findings／0 exceptions**，日志 `architecture.log`；无新增原生适配或系统访问豁免。
- `node node_modules/@biomejs/biome/bin/biome check apps/kernel/src/commands.ts tests/kernel/managed-commands.spec.ts tests/kernel/platform-command-contracts.spec.ts`：0，3文件无警告，日志 `biome.log`。`openspec validate add-library-citation-and-formats --strict`、`git diff --check` 通过。

首次结果与审查：首轮41项全部通过（`playwright-first/.last-run.json`），独立审查建议后加异步 bootstrap 变更、program 实际取消／unknown，最终44项通过。首次 Biome check 因测试排版失败，并报告一个新增非空断言及四个既有未使用导入；已用 apply_patch 修排版、改显式断言并移除该文件无用导入，最终无警告。格式化补丁转换首次因 hunk 标记不兼容被 apply_patch 拒绝、未落盘；规范标记后接入成功。无业务测试失败被隐去或用 mock 放行。

独立只读审查使用 `gpt-6.1-sol / high`：未发现必须修复的绕过或回归；其54条内存断言只作补充，不当作真实进程证据。补充回归再次只读审查无实质问题，实际执行结果以上述正式测试为准。源码自查覆盖共享入口、所有直接调用者及原授权／停止路径。

真实／替身：固定程序是宿主提供的当前 `process.execPath`＋仓库既有合成 `tests/fixtures/domain-execution-worker/command.mjs`；执行、broker、队列、原生监督及停止是真实生产路径，fixture workspace 授权是受控替身。已有 KernelApplication 的 Agent 测试仅外部模型使用 `createModelServer` 本机隔离动态端口与 synthetic key；没有真实模型调用或开发服务器，测试自行关闭所拥有服务与进程，未知故障仅核查／收尾本轮拥有的 ManagedNode。

后续授权：用户本轮明确补充“允许按该范围离线接入”，已读取 `/home/joshua/.cache/scholoom-ris-writer-verification-20261105/project-integration-approval.md`，精确六包／唯一 plugin-ris 补丁、离线与禁脚本／其它包限制已写入 design 授权补记。该许可持续有效，不再次索取；本轮依然不执行项目依赖准备。date/name 官方许可／归属补证本轮未做，不把既有缺项或依赖授权当作分发已通过。

停止于本公共补充：tasks 第4节完成后整体 **9/10**，仅1.4未完成；RIS 产品导出仍 unavailable，未运行真实 RIS entry、未重建 UI／分发包、未重跑 Browser／Electron 或三平台矩阵。本轮无 UI 改动，这些不替代后续产品接线／分发验收。后续由主线接收本独立提交并同步后再下发完整接入，保持原库键／权限权威及并行写集边界；不归档、不 push、不继续安装或产品接线。

提交前核对：写集恰为上述6文件，`git diff --check`及秘密模式扫描通过；根／editor manifest、pnpm-lock、workspace配置与49ad779逐字一致。`receipt.json`保存范围及实际结果摘要，`apply-final.json`为9/10且仅1.4未完成；提交仅显式暂存该6文件，缓存日志／构建产物不进入Git。

## 第5节：离线六包与独立 RIS writer（2026-11-05）

本轮起点 `2591257bf33213908d17afeadb079d37006d05e4`，开始时 clean，与主线源码 tree 一致；未再次同步或切分支。只实施5.1，不改变3.1／4已接收语义，不并写 literature 的资源／宿主接线。原1.4仍未完成，公开书目转换／库／UI仍保持 RIS 导出 unavailable。本轮没有改 protocol、architecture、kernel、editor bibliography／runtime／resource-access／report-resources、library、renderer 或其它 change；没有服务、真实模型、用户材料、push 或归档。

实际成果对应 design 第5节：editor 两个精确直接依赖、原生 pnpm 补丁声明和锁、唯一补丁；独立 `ris-writer.ts`／`ris-writer-entry.ts`；`node.ts`只导出固定 URL；原 desktop afterPack 核 entry 并保留第三方说明；独立模块／entry 回归。成熟 CJS text writer 原样复用，只应用已接收的四处发布文件补丁。验证先于候选加载及序列化，正式键完整输出、不改名；成功只 text／warnings，失败共同 errorInfo、退出1且不发布 text。诊断保留 candidateRoundTrip 归属，独立 Pandoc 日期／空白归一另核，不宣称无损。没有新 CSL 字段映射或 serializer；后续预算／诊断复用职责按 design 留主线接线时收敛。

### 精确闭包、离线方式与首次失败

用户明确“允许按该范围离线接入”的授权及原 `project-integration-approval.md` 已读，不重复索取。实际新增闭包恰六包：`@citation-js/core@0.9.0`、`@citation-js/plugin-ris@0.9.0`、`@citation-js/date@0.5.1`、`@citation-js/name@0.4.2`、`sync-fetch-undici@0.7.1`、`whatwg-mimetype@5.0.0`。仅 editor 前两包为直接依赖；其余四包仍为传递解析，plugin-ris peer 绑定相同 core0.9.0。唯一 `patches/@citation-js__plugin-ris@0.9.0.patch` 逐字等于本 change 已接收 artifact，pnpm 实际生成 hash `57356cd0e84fa3f2423e07c4bac32820a2d85a792c89c9d365135dba84908f17`，未猜填。

新证据根 `/home/joshua/.cache/scholoom-ris-writer-module-20261105/`（下称 `<cache>`），沿用原验证缓存的六份 `.tgz` 与固定版本 metadata，先 SHA-512 核归档，见 `archives-verified.json`。所有安装操作只在新隔离目录执行；未联网下载依赖、升级／恢复其它包，未运行安装脚本、audit／fund。

- `pnpm --dir <cache>/lock-project --store-dir <cache>/pnpm-store --config.cache-dir=<cache>/pnpm-cache --config.manage-package-manager-versions=false --config.offline=true --config.ignore-scripts=true store add <原缓存>/tarballs/*.tgz`：0，仅导入六份本地归档，`store-add-config.log`。
- 用固定缓存 metadata 建立隔离 pnpm11元数据，只包含六个精确版本；`pnpm --dir <cache>/lock-project --store-dir <cache>/pnpm-store --cache-dir <cache>/pnpm-cache --registry=https://registry.npmjs.org --config.manage-package-manager-versions=false install --offline --ignore-scripts --lockfile-only --no-frozen-lockfile --reporter append-only`：0，得到 `registry-generated-lock.yaml`。四个传递范围只在上述固定版本集合解析，patch hash／peer／snapshots 均由实际工具产生；缺发布 time 的缓存仅能跳过该次临时 release-age 判定，不推断其它版本或放宽项目策略。
- pnpm11把本地归档与 registry 内容索引分开，registry 安装尝试返回 `ERR_PNPM_NO_OFFLINE_TARBALL`；缓存候选尝试将 registry resolution 改为 file 时又被 `ERR_PNPM_RESOLUTION_SHAPE_MISMATCH` 拒绝，未关闭策略或把该候选放入项目。改在独立 `file-project` 以准确六份本地归档及同一补丁执行 `pnpm --dir <cache>/file-project --store-dir <cache>/pnpm-store --config.cache-dir=<cache>/pnpm-cache --registry=https://registry.npmjs.org --config.manage-package-manager-versions=false install --offline --ignore-scripts --no-frozen-lockfile --reporter append-only`，`file-install.log`为 **resolved6／reused6／downloaded0／added6**。没有在工作区运行完整依赖安装。
- 将已生成 registry lock 的六包片段、editor importer 与 patch 绑定用 apply_patch 接入，旧内容保持。隔离 pnpm 已应用补丁的六个实际 package 复制至项目 `.pnpm` 中由工具生成的相应目录，拒绝覆盖；只补各自闭包与 editor 两个相对链接。`project-bindings.json` 保存源／目标，运行不链接缓存。最终以 `pnpm --filter @scholoom/editor --config.manage-package-manager-versions=false --config.offline=true --config.ignore-scripts=true install --lockfile-only --frozen-lockfile --offline --ignore-scripts --reporter append-only` 核项目：0，**904 entries supply-chain policies passed**，`project-lock-check.log`；没有下载或恢复 node_modules。`dependency-audit.json` 再核旧 importer／package／snapshot 全不变，只加6 package／6 snapshot，补丁逐字及 hash 匹配。

首轮 `store add` 错用了仅 install 接受的 cache-dir／offline／ignore-scripts 选项，工具拒绝；改用 config 形式。首轮元数据放在旧 v1.3位置且受本机默认镜像配置影响，返回 `ERR_PNPM_NO_OFFLINE_META`；改为隔离 v11 metadata、明确 registry，始终 offline。上述日志保留。AST 全量重序列化锁的候选会改3182行，未接入；最终只接工具生成片段，项目 lock 为57行纯新增。一次缓存补丁 hunk 顺序和一次只读 audit 命令语法错误均未落盘，修正后重核通过。

### 生产构建、真实接口与分发验证

本机 Linux、Node24.12.0、pnpm11.10.0、Quarto Pandoc3.8.3。命令从本树执行，直接已有 Node／tsc／Playwright，未用 pnpm exec。首轮 editor tsc 遇同步后旧 protocol dist 缺 note 契约，以及新模块对上游必填 InputOptions 的类型差异；分别刷新既有构建产物及显式固定上游选项后通过。随后全工具类型检查暴露旧 platform／library／kernel 等 dist；按依赖刷新 protocol、platform、library、projects、harness、research、kernel 的现有 tsc 产物后全量工具类型检查通过，没有修改这些模块源码。首次失败日志 `build-first.log`、`library-build.log`、`tools-types-first.log`／`tools-types-2.log` 保留。

- `node node_modules/typescript/bin/tsc -p packages/editor/tsconfig.json`：最终0，`build-final.log`，测试导入实际 dist 模块／entry；`node node_modules/typescript/bin/tsc --noEmit -p packages/editor/tsconfig.json`为0，`editor-types-final.log`；`node node_modules/typescript/bin/tsc --noEmit -p tsconfig.tools.json`最终0，`tools-types-complete.log`。
- `TMPDIR=<cache> node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/ris-writer.spec.ts tests/kernel/bibliography-conversion.spec.ts --output <cache>/module-review`：**21/21**，`module-review.log`。覆盖独立 writer／entry 及原实际受管 Pandoc 书目转换，不替换 writer／内部转换模块。补数组索引预预算检查后，同入口仅 `tests/kernel/ris-writer.spec.ts --output <cache>/module-complete`：**15/15**，`module-complete.log`。
- 固定输入验证包含中文／多作者／DOI／日期、21单元碰撞键与长中文／非BMP不断行、值内分隔键、标签／跨记录注入、NUL／CRLF／C1／非法Unicode、缺键／独立重复键、共享／循环引用／访问器、不改输入、1000条成功／1001拒绝、256KiB输入和完整1MiB结果边界。实际 warnings 达到条数截断1000项／58924字节及字节截断413项／64979字节，均含 diagnosticsTruncated；`keyword='x,'.repeat(120000)` 的240KiB左右输入触发完整结果 tooLarge，无text。独立 Pandoc核实际ID／题名／作者／DOI及独立确认的年份／空白预期；候选字段丢失与归一逐项诊断。HTTP／TCP／DNS／fetch观察器在真实候选加载前挂入，固定URL数据路径计数0；没有启动监听服务或模拟内部writer。
- 首轮13项及加普通 Node URL 导出后的组合回归均通过，审查仍发现有效键 `A  - B` 被候选自读误截断而拒绝，已修为仅按实际物理 ID／TY／ER 行核身份，自读损失只诊断；新增完整键和独立 Pandoc回归。审查指出原容量测试只测一个嵌套字段、原重复键输入先被共享引用拒绝，已改为顶层字段、两棵独立树及真实 JSON entry，补完整结果超限。独立 `gpt-6.1-sol/high` 复核三项闭合，无新发现。SIGTERM测试只停止本轮自有 child，明确 code=null／signal=SIGTERM、无成功文本；缺候选包 fixture 仅复用真实 protocol，不以mock writer冒充缺包行为。
- `node scripts/check-architecture.ts`：**14 modules／322 files／0 findings／0 granted exceptions**，`architecture-final.log`。未加系统适配豁免或公共注册；当前 stdin entry 尚无宿主平台装配。定向 Biome 6文件最终无警告，`biome-complete.log`；首次控制字符正则 lint失败，改为码元／码点边界检查后通过，没有禁用规则。
- 在 `apps/desktop` 运行 `npm_config_offline=true npm_config_ignore_scripts=true npm_config_manage_package_manager_versions=false node ../../node_modules/electron-builder/out/cli/cli.js --dir --linux --publish never -c.electronDist=<本树>/node_modules/electron/dist -c.directories.output=<cache>/package-final`：0，`package-final.log`。复用已有 desktop out及本机 Electron，npmRebuild=false，没有恢复依赖或下载 Electron。原 afterPack 实际执行，entry与六包进入真实 `linux-unpacked/resources/app.asar.unpacked/node_modules`，第三方说明随包。修复后的最终 writer／entry 及四个 patched 发布文件与实际生产文件逐字核对。
- `node <cache>/verify-packaged-entry.mjs`：0，`packaged-verification.log`、`packaged-final-proof.json`／输入JSON／实际RIS。独立 Node24实际解析包内两包 **CJS lib/index.js**，六包版本和所有解析位置均在包内；完整长键、`A  - B/C`、中文／非BMP、独立 Pandoc读回、完整结果tooLarge、固定URL路径网络计数0通过。不以ESM等价源码或renderer构建代替这项实测。

### 许可、未验边界与接续

第三方说明及同 investigation 已补固定官方 manifest／作者来源、随包 MIT 原文与 OSI／SPDX标准条款来源。没有制造 date/name 缺失版权行：特定通知、name 外部材料义务、date 发布包与指向提交的完整对应关系仍是对外分发前限制。此次 Linux目录包仅供资源与独立entry验证，不作最终发布结论；Node运行时本身仍依赖已有宿主前置，不声称包内自带独立Node。

本片真实边界是生产独立模块／stdin entry、实际 patched 六包、独立Pandoc及真实目录包。网络仅作外部调用计数与拒绝观察，不mock内部接线。没有 ManagedNode／broker／库 RIS 产品操作、Browser／Electron用户路径、目标Windows／macOS、签名安装包或三平台验收；这些继续属于1.4及发布工作。普通 Node 导入只暴露 URL且不加载候选已实测。本轮达到5.1独立模块停止条件，后续须待主线接收3.2及本模块后另行下发平台契约／装配／库与双宿主任务，不能据六包授权自动连做。

最终范围核查：`final-scope.json`记录19个授权文件、秘密模式扫描0匹配、随包许可逐字一致、baseline仍2591257及tasks **10/11，仅1.4未完成**；`openspec validate add-library-citation-and-formats --strict`和`git diff --check`通过。仅显式暂存这19文件，缓存／node_modules／构建／目录包证据均不进入Git；独立提交完成后停止。
