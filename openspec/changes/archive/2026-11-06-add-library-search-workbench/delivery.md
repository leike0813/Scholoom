# 实际交付与交接

## 当前状态与成果

2026-11-06按用户“实现本change”授权，在主工作区完成12项实施与验收；未提交、归档或发布。产品与领域接线已完成，最终检查见下表；任务完成状态以同目录tasks为准。原用户工件`artifacts/development-progress-2026-11-03_13-24-50.md`保留且未纳入本次修改。

实现沿[design总览](design.md#变更总览)，实际仍是protocol→broker→library SQLite；工作台与默认Agent消费同一接口，未增加搜索服务、包或后台科研图。`CatalogQuery`统一新搜索与旧list执行，`SavedSearches`复用RecordReceipts保存定义、修订和结果。叶schema独立于聚合library，JSON Schema条件约束避免四层联合导致TypeScript展开溢出，完整运行时验证保持。实现调整与计算预算已同步design。

| proposal完成判据 | 实际交付与证据 |
| --- | --- |
| 人工、直接库与Agent使用同源查询 | 十类字段、all／any、四种排序、分页及六操作已接通；库独立测试、真实RPC和默认worker测试核身份及结果，Agent操作者来自session可信身份。 |
| 分页前过滤且不读取正文 | 参数化SQL编译；Unicode、独立作者、复杂日期、字面符号、成员、同值排序、活动状态及回收对象有独立样本。当前full／scoreOnly来自同一SQL表达；原文失效不改变附件登记。整页512KiB包含结果信封，分页修订变化明确拒绝。 |
| 保存定义持久化及失败保护 | 创建／更名／更正／删除、稳定回执、CAS、原请求核查、删后不复活、集合失效、独立恢复均有实库依据。UI冻结请求，后续草稿独立；迟到读取和回执不覆盖新选择。 |
| 原快速路径与选择授权保持 | 旧list、组织及100项题录／16项材料／64KiB上下文继续通过；结构化range携带实际定义、排序、库修订及可选保存依据。人工read与Agent read/send分开；排队／最后准入撤权及重启不会继续外发。 |
| 迁移、双宿主及响应依据 | v8→v9及升级前副本核CSL扩展、真实原值、正式键、笔记正文、分析摘要和授权；备份后更正与独立恢复保持原库。Browser和真实Electron完整产品路径及实际深色／窄屏取证通过；性能测量如下。 |

## 实际验证

证据根：`/home/joshua/.cache/scholoom-search-implementation-20261106`。Linux，Node v24.12.0，现有better-sqlite3／Playwright／Electron工具链；性能机器Intel Xeon E5-2697A v4 @ 2.60GHz。均为隔离合成题录、配置和项目。模型边界使用现有createModelServer受控HTTP，真实broker、默认worker、SQLite、持久化和宿主均未替换；没有调用付费模型或真实用户库。

| 操作／命令 | 结果与证据 |
| --- | --- |
| `node node_modules/typescript/bin/tsc -p packages/protocol/tsconfig.json`、library／harness／kernel对应构建，复制既有migrations及architecture产物 | 通过；新增表迁移实际装载。desktop以既有electron-vite入口生产构建；`desktop-bounded-build.log`通过，静态产品验证期间固定产物。 |
| `TMPDIR=<证据根> node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts <九个定向spec> --workers 1 --output <证据根>/final-kernel` | `final-kernel.log`：53通过，1个新增页预算夹具失败；失败因题名超既有字段上限，改用合法短题名与大扩展值，并核批次失败数。`final-boundaries.log`：页预算及补强v8迁移2通过，覆盖原失败项；54个不同用例均已有通过依据。九个文件为library-search三份、catalog-context-contracts、library-context、library-record-migration、library-analysis、library-organization、literature-catalog。 |
| `SCHOOLOOM_UI_PORT=6411 … node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-search/playwright.config.ts --workers 1` | `ui-visual.log`：Browser／Electron各1通过，覆盖组合、排序、分页、真实选择、未应用草稿、未知请求核查、迟到读取、保存基线、冲突、删除、动态命中、内核重启、composer与切项目草稿。两份宿主隔离profile及截图在`ui-visual/results`。 |
| 1千／1万条独立Catalog，5次校准＋20次暖测 | `benchmark.json`／`benchmark-final.log`：查询P95 10.82／58.84ms，事件循环P95 11.06／60.27ms；首轮未优化基线约12.74／47.50ms，首次冷查询约91ms。门槛预设查询250ms／循环300ms。Unicode空白修正后1万条再核，`performance-after-unicode.json` P95 67.54ms。 |
| 1万条完整内核，真实WS search与status并发，5次校准＋20次暖测 | `kernel-performance.json`：查询P95 73.60ms、短请求73.88ms，均低于300ms；结束后核内核stopped。 |
| 63条不命中作者OR、1万条题录 | 审查初始发现无预算时超过10秒。`budget.json`：5次均resourceLimit，循环延迟约250.37—252.15ms，随后普通查询成功；250ms协作式预算从校验前计时，不发布部分结果。 |
| 工作台实际输入到新结果，1千／1万条，5次校准＋20次暖测 | `ui-load-second.log`：Browser两规模均通过预设1000ms门槛。`ui-load-electron.json`及提取的`ui-load-measurements.json`：真实Electron P95分别213.79／248.36ms，同门槛通过。缓存探针为`performance-ui/search-load.spec.ts`，真实生产工作台、实际kernel及SQLite，无产品替身；最初缓存探针缺type=module而未收集测试，修正缓存包类型后实跑，不作为产品失败。 |
| `tsc --noEmit -p apps/desktop/tsconfig.json`与`tsconfig.tools.json` | 实现及测试类型核对；辅助RPC夹具未显式标注CatalogQuery和可选nextOffset的首轮错误已修正。最终记录为`types-final.log`。 |
| `node packages/protocol/scripts/contract-types.mjs --patch`，对生成结果按既有Biome格式规范化后比较 | `contracts-consistency.json`：7份受格式影响映射与生成定义一致；business含六操作，其余无需语义修改，不保留无关格式改动。 |
| `node scripts/check-architecture.ts`、改动文件Biome、`openspec validate add-library-search-workbench --strict`、`git diff --check` | architecture零发现；改动文件Biome无error，原runtime／analysis非空断言warning保持；OpenSpec及空白检查通过。全仓Biome仍有原有未改文件的17项error，主要为report夹具格式／有意自赋值及platform构建脚本；未借本change扩大修复。 |

静态服务沿`tests/fixtures/report-product/server.mjs`，非开发服务器；各轮使用独立配置／端口／输出，仅正常关闭本轮所属执行单元。性能探针保留在缓存作为测量依据，不进入生产依赖或普通测试集。没有新增依赖声明或锁文件改动；组件辅助任务早期误用pnpm exec触发过本地依赖同步，锁文件恢复后仅使用现有直接工具入口，本轮结果不作为干净安装或分发可复现证明。

## 审查与问题处理

独立只读审查核对schema、SQL、回执／事务、恢复副本、人工／Agent授权及UI异步状态，确认五项，均修正：

1. `exists=false`裸OR突破外层AND：完整谓词加括号；不可能题名与缺DOI条件两种顺序的实库用例先红后绿，见`exists-red.log`及后续搜索测试。
2. 合法最大条件树造成同步长阻塞：加入上述协作式预算和各循环检查点；普通样本、极端拒绝及后续普通查询分别验证，不把超时拒绝当正常性能通过。
3. 保存期间继续编辑后本地基线未推进：可信成功回执只推进当前同身份搜索的修订及冻结定义，草稿独立；双宿主“迟到成功后再次更正”通过。
4. 重开高级区重建并丢弃草稿：只在空草稿首次进入时合入快速条件，普通折叠保留；双宿主关闭／重开条件后取值通过。
5. 保存搜索读取迟到覆盖后选集合：范围切换同步使旧读取代次失效，双宿主延迟读取→选全部题录→释放响应保持快速模式。

保留首次失败证据：`query-red`／`saved-red`展示实现前缺操作；初次saved-green把Drizzle事务当better-sqlite3事务再次调用，已修成一次真实Drizzle事务；组合22通过及最后定向矩阵验证旧行为。早期UI定位器未区分select的隐式标签、虚拟行数误当页成员、切项目后的空上下文取证以及一次未等生产构建即开始的中断场次均留在`ui-first`至`ui-fifth`，不记作成功。测试改为可访问角色、等实际页及全选贡献，不固定虚拟DOM行数。初始“dark”截图只切到浅色，已通过实际主题两次切换、主题状态及重拍修正；最终亲看深色及折叠后的窄屏，不把原错误命名图当深色证据。

## 未完成事项与下一步

本片未扩到全文／语义索引、附件／笔记结果层级或检索到综合；F批仍开放，后两项按已确认顺序另立OpenSpec。250ms预算为检查点式软预算，SQLite原生排序和单步处理不能硬中断，较慢机器可能明确拒绝复杂条件；进一步扩量须重新校准。Linux双宿主不代表Windows／macOS或真实分发包通过；未重跑模型科研质量验收。当前没有运行中热换库产品入口；异库上下文拒绝、排队／最后准入撤权及真实恢复的身份／授权分别验证，不将其描述为支持热换配置。

约定成果、必要验证、独立审查及交付记录均已完成，无剩余实施任务。不提交或自动归档，后续可按用户指令走正式规格同步与归档；当前没有需要新增依赖或再次授权的阻塞。
