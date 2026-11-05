# 实际交付与交接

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
