# 实际交付与交接

## 2026-11-05 主线接入验收

dev在6749cb2上接入f8237ee，protocol/library.ts的两处冲突保留主线引用格式、题录提交及新笔记注册。主线已有libraryBatchAuthorization、全局书目工作域及完整fileContext保留，报告@2修复保持。用户已授权主线审查、合并、提交和归档；下文“不合并、不归档”仅描述原工作树交付范围。

两名原生独立代理分别审查持久化／迁移／回收及资源／授权／UI，确认四项新增可复现缺陷并在主线修复：

- 永久清理在lstat与unlink之间可被目录替换重定向。platform增加固定短命Node文件删除入口，子进程cwd绑定目录，核BigInt dev/ino后相对删除单层文件；两个清理循环共用，前后核授权及目录，失败保留pending。无动态程序／代码入口、不继承Node加载变量，不依赖procfs。独立源码探针及strace确认父目录或祖先路径置换后库外同名文件保留。
- FIFO替换正文可阻塞打开及停机。沿MaterialFiles使用非阻塞打开，随后普通文件检查明确拒绝。
- 批注转换在首次等待前没有稳定身份。复用面板已取得的库身份，同步持久冻结创建输入并订阅原草稿，失效视图不再发起创建，重开核原身份。
- 保存A期间输入B，A确认后原先仅更新内存依据。现将新source和当前B草稿一起持久化，重载后可继续条件保存。

旧分支普通Agent创建／保存缺run/instance/workDomain的发现由6749cb2的完整fileContext修复覆盖；主线进一步以真实worker工具创建和保存验证，不只检查守卫源码。

| 主线入口 | 实际结果 |
| --- | --- |
| 依次直接tsc构建protocol、library、editor、harness、research、kernel，复制migrations及architecture运行资产；platform最后重建 | 通过，无依赖安装。 |
| 直接tsc检查desktop与tsconfig.tools.json；node scripts/check-architecture.ts；openspec validate add-library-notes-workbench --strict | 通过，架构0 findings／0 exceptions。 |
| Playwright kernel：library-notes、notes-rpc、trash、record-migration、formats，workers=1 | 27/27通过；包含主线引用格式和旧库迁移组合。证据目录：/home/joshua/.cache/scholoom-notes-main-acceptance/kernel。 |
| 修复后notes、notes-rpc及trash组合 | 15/15通过；新增真实FIFO及两个清理循环的子进程校验后／unlink前目录替换回归。目录：同上/kernel-fixed。 |
| platform最终重建后notes | 8/8通过。目录：同上/kernel-file-final。 |
| 扩展原notes-rpc，受控模型调用真实library_note/createNote/saveNote及撤权 | 1/1通过，真实已保存内容为独立预期。目录：同上/agent-write。 |
| desktop electron-vite生产构建；固定产物后SCHOOLOOM_UI_PORT=6396运行library-notes静态产品夹具 | 构建通过；Browser20.1秒、Electron20.6秒，2/2通过。新增A确认后B重载再保存、转换回执被持有时关闭重开核原身份；原陈旧／撤权／来源／深色窄屏场景保持。目录：同上/ui-fixed；初次主线原场景2/2位于同上/ui。 |
| 本次8份修复TS/TSX的Biome、diff检查 | 通过。初次新增测试的类型重载及格式问题已修正，最终tools类型检查通过。 |

独立文件修复复核确认两项发现关闭，无新增明确P1/P2；窄探针在/home/joshua/.cache/scholoom-notes-independent-review/final-source-wLSvRJ。最初反例和系统调用证据保留在同目录父级的run-AwnGce与cwd-helper-pFaZPg。UI两项先经源码回调探针复现，再以真实产品双宿主补验；原探针位于/home/joshua/.cache/scholoom-notes-readonly-review-7WKAzW。

本次实际范围为Linux源码及双宿主接线；Windows／macOS的目录删除与实际分发未验收，不能从本机结果推断。真实模型科研质量未重跑；受控模型仅验证工具和授权。旧备份的已删正文不安全擦除，仍沿原限制。用户原有artifacts进度文件未改动、未纳入提交。

## 当前状态与成果

本切片完成库笔记领域、正式note资源、共同编辑／草稿、独立及题录子笔记入口、批注转换和来源回看；双宿主业务验收、视觉核对及独立审查已通过。实际接线沿design中的总览与时序图，无第二份库正文或项目反向引用表。任务进度仅见tasks.md，不归档本变更。

Markdown正文归库私有notes/<noteId>/不可变修订文件，SQLite发布当前指针及已提交版本。旧readingRecords身份与来源保持；转换保留完整原记录快照。Agent与GUI共用领域操作，经宿主绑定可信身份；资源、来源及笔记导航保持原会话／项目。库迁移v6→v7保留升级前副本；备份及独立恢复纳入正文和来源，回收与永久清理复用LibraryTrash。

## 实际验证

环境：Linux、Node24.12.0、既有锁定依赖及真实SQLite／文件。采用已有生产构建、静态产品服务、隔离profile/library/output与6393端口。未安装依赖、运行开发服务器、操作其它工作树或调用真实模型。模型外部边界使用本机受控Anthropic响应，内部broker、RPC、进程执行、文件和库均为真实接线。

- 领域首条回归先在旧实现报createNote不存在，实施后通过。notes+trash+reading共14项通过；新增发布授权与目录替换后，notes领域及真实RPC6项通过。
- `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/library-notes-rpc.spec.ts tests/kernel/resource-access.spec.ts tests/kernel/library-trash-rpc.spec.ts`：10项通过，7项未通过，均在默认5秒内未取得首个模型请求。以独立临时配置仅把expect等待改为15秒后，原7项全部通过（每项4.9—6.8秒）；不改变业务断言或源码，初次失败保留。
- protocol/library/harness/editor/kernel及desktop相关`node_modules/.bin/tsc`检查通过，工具配置`tsconfig.tools.json`通过。初次editor因本树缺基线已声明css-tree及类型而失败；后复查依赖已由外部恢复，声明和锁文件未变，检查及report资源构建通过；本Agent未运行安装。
- `node scripts/check-architecture.ts`与`openspec validate add-library-notes-workbench`通过；新增深层module的原生文件访问按library受控适配登记。
- 直接Node入口运行platform原生构建、editor build-visual/build-reports及research资源构建；research首轮从根目录执行相对路径脚本报src/builtin不存在，改在其包目录执行后通过。`electron-vite build`生产构建通过，日志在`/home/joshua/.cache/scholoom-notes-check-mpLU9A/desktop-build.log`。
- 双宿主首轮在重开库后测试未展开默认折叠的独立笔记分区，Browser90秒／Electron30秒动作等待失败；创建、保存及后端内容核对已通过。已修正测试导航；首轮证据保留`test-results/notes-ui`，第二轮在`test-results/notes-ui-r2`两宿主通过。

后续真实验证：

| 入口／命令 | 实际结果 |
| --- | --- |
| `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/library-notes.spec.ts tests/kernel/library-notes-rpc.spec.ts` | 最后6项通过：空与独立笔记、CAS、批注快照及原材料备份副本、父子回收／永久清理、外改和撤权、真实v6迁移、可信发布guard、目录符号链接与目录缺失保护、真实Agent工具读取和send撤权。 |
| `node node_modules/@playwright/test/cli.js test --config /home/joshua/.cache/scholoom-notes-check-mpLU9A/playwright.config.mjs tests/kernel/library-notes.spec.ts tests/kernel/library-notes-rpc.spec.ts tests/kernel/library-trash.spec.ts tests/kernel/literature-reading.spec.ts tests/kernel/library-record-migration.spec.ts tests/kernel/tab-state.spec.ts` | 24项中22通过；两项旧迁移断言仍期待版本6。更新期望为7、未来版本样本为8，再按下行复验；不把初次失败计为通过。 |
| `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/library-record-migration.spec.ts tests/kernel/literature-catalog.spec.ts tests/kernel/literature-attachments.spec.ts tests/kernel/library-records.spec.ts tests/kernel/library-organization.spec.ts` | 30项全部通过，包含修正后的3项真实旧库／未来版本验证。 |
| `TMPDIR=/home/joshua/.cache/scholoom-notes-validation node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-notes/playwright.config.ts --output test-results/notes-ui-accepted` | 浏览器／Electron2项完整用户入口通过：独立／子笔记创建保存与关闭重开、A保存回执被持有且B继续保存、陈旧同文修订、read撤权与重授权、页面重载草稿及旧basis、批注转换和来源删除。 |
| 同一静态产品服务，临时`ui-regression.config.mjs`运行`file-workbench`与`resource-opening` | 12项中10通过；两个多项目用例在切换后立刻填入研究指令，源码编辑器挂载聚焦争用导致发送未启用。测试改为先确认目标文件草稿恢复，再输入；没有修改产品聚焦逻辑。 |
| `TMPDIR=/home/joshua/.cache/scholoom-notes-validation node node_modules/@playwright/test/cli.js test --config /home/joshua/.cache/scholoom-notes-check-mpLU9A/ui-resident.config.mjs --grep 'resident project sessions'` | 浏览器28.1秒、Electron35.3秒均通过。原10项不因这两行等待修改重跑，原失败证据保留`test-results/notes-common-ui`，补验在`test-results/notes-resident-ui`。 |
| 对`packages/*`、`apps/*`存在的tsconfig逐包运行`node_modules/.bin/tsc --noEmit -p ...`，再检查`tsconfig.tools.json` | 全部通过；共享声明按依赖顺序实际构建，编辑器视觉与报告资源和desktop生产构建均已执行。 |
| 对本次全部TS／TSX／JSON／CSS运行Biome、`git diff --check`及常见凭据模式检查 | 无本次格式错误、diff空白错误或疑似凭据。全仓Biome仍有18项既有错误，位于未修改的report-system构建脚本和report-*夹具；不扩大本片修复。 |
| `TMPDIR=/home/joshua/.cache/scholoom-notes-validation node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-notes/playwright.config.ts --output test-results/notes-ui-final-visual` | 最后生产构建后浏览器16.5秒／Electron16.9秒均通过，包含实际深色主题、1024×768窄视口及页面重载草稿。实际查看Electron的`notes-dark-narrow.png`，确认来源有界滚动、正文可见和原会话草稿；此前查看浅色来源与子笔记画面。静态服务及本轮窗口经夹具收尾，6393端口已释放。 |

## 审查与问题处理

独立只读审查发现三项并修复：保存后重读仅在basis等于原保存回执时推进草稿依据，防止采纳另一端后续成果；笔记发布在异步准备后及事务内调用宿主授权闭包，重新核对项目／库外发及执行身份；永久清理检查notes根与笔记目录自身，拒绝符号链接并逐文件复核dev/ino，失败保留pending及现场。增加可信guard撤权、外部sentinel保护与明确接续的领域回归；UI增加持有实际保存回执、另一端保存新成果再释放的并发路径。

持久草稿原来只保存正文，重载可能绑定新版；现在一并保留原source依据，dirty刷新不采纳同文新修订，显式重读后才能重新决定。共同阅读器adapter补入同一客户端，使批注转换入口在附件详情与共同阅读器一致。独立复核进一步指出目录最初缺失时不能再尝试遍历；已改为只清理版本登记并立即返回，后续文件操作不可达，审查确认阻塞关闭。真实目录替换、外部sentinel、目录缺失及明确接续均有回归。

补验曾发现来源打开错误被libraryChanged刷新清除；已保留操作错误直到用户明确再试，双宿主重验通过。实际查看浅色来源与子笔记画面后收紧来源区，使用既有token、有界滚动及笔记专用正文最小空间；转笔记标题改用原摘录／说明，避免原始时间戳占据标题。主题首轮只切换一次仍为浅色，后续按真实主题状态取得深色样本，不把浅色截图冒充深色验证。

## 未完成事项与下一步

本树基线始终为1be5fc3，未同步dev6749cb2或其它树。共享接线只增加note资源、授权及草稿分支；后续主线接入应保留其报告@2与引用read撤权修复。本片未引入独立通用新能力，protocol／注册／共同编辑调整均为笔记切片接线，一并提交。用户已授权本树提交，不push、不合并、不归档。

本片不包含全文搜索、朗读、重复合并、线上获取、持久Digest或阅读专项；笔记使用共同源码／Markdown预览，不借笔记取得项目专用排版和依赖文件访问。已有备份不随永久删除清除，不承诺安全擦除。未验证其它操作系统实际分发或真实模型科研质量。
