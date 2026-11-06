# 实际交付与交接

## 当前状态与成果

本change已完成约定实现与必要验收，任务以[tasks](tasks.md)为准。用户已明确“开始实施”。主工作区`dev`沿`e266ece`开发，未提交／归档，保留原用户未跟踪进度工件。没有安装依赖、操作用户数据、启动开发服务器或发真实模型请求。

五项全文同源操作、库内索引深模块、v10迁移及原始笔记／附件读取、可信任务／取消／逐项回执、原项目／原库权限接线、永久清理、备份副本排除派生正文及新身份恢复均已实现。UI在原LibraryTab接正文模式、覆盖／进度、原请求核查、分页及原资源打开，原题录查询与保存搜索继续有效。[设计图](design.md#变更总览)的真实内部路径已落地；外部模型仅受控响应，产品及解析接线为真实。

| proposal完成判据 | 验收结论与证据 |
| --- | --- |
| 1. 同源笔记与附件字面正文发现 | `kernel-fourth`及`protection-final`通过正式笔记、PDF／EPUB／HTML、中文／NFC／特殊字符、人工／Agent同源及扫描无文字层。 |
| 2. 归组分页及当前来源保护 | 同组有效对象筛选、当前修订、回收、外链缺失／外改、笔记外改及撤权通过；命中实际回读，不回退旧缓存。 |
| 3. 持久任务、取消及宿主响应 | 原请求核查、取消、重启中断不重放及后台撤权通过；`kernel-performance.json`记录并发短RPC及实际停止。 |
| 4. 升级、删除及备份恢复 | 真实v9升级副本、旧v8升级回归、永久清理及备份外链正文标记检查通过；`health`验证FTS缺失不破坏权威、显式rebuild恢复。 |
| 5. 双宿主真实路径及负载 | Browser最终完整路径见`ui-ninth`，Electron见`ui-electron-final`，分次通过；1k／10k负载及原题录双宿主回归通过，画面核查完成。 |

证据根：`/home/joshua/.cache/scholoom-fulltext-implementation-20261106/`。规划探针在`/home/joshua/.cache/scholoom-fulltext-planning-20261106/`，临时负载脚本／合成库保留为校准依据，不是生产依赖。

## 实际验证

- `node node_modules/typescript/bin/tsc -p packages/protocol/tsconfig.json`，library、harness、kernel相同工具链构建通过；library构建后按原包脚本复制migrations，kernel按原脚本复制`architecture.json`到dist。新业务映射从`contract-types.mjs --patch`生成、通过apply_patch应用，格式采用原Biome。
- `node node_modules/typescript/bin/tsc --noEmit -p apps/desktop/tsconfig.json`及`-p tsconfig.tools.json`通过；`biome-final.log`记录23个变更文件只读检查通过，最后再用`node node_modules/@biomejs/biome/bin/biome check tests/kernel/library-search-protection.spec.ts tests/ui/library-fulltext.spec.ts`核对后续测试调整，2文件通过且无修改。`node scripts/check-architecture.ts`为14模块、339文件、0 findings，未扩架构例外。`openspec validate add-library-fulltext-search --strict`及`git diff --check`最终通过。
- `TMPDIR=<证据根> node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/library-fulltext.spec.ts tests/kernel/library-record-migration.spec.ts tests/kernel/library-search.spec.ts --workers=1 --reporter=list --output=<证据根>/kernel-fourth`：13／13通过。真实PDF／EPUB／HTML进程、正式Markdown、中文／NFC／符号、组内旧子对象、分片边界、备份正文标记、当前修订、取消及旧题录搜索／迁移均覆盖。
- 同一kernel命令运行`library-fulltext-protection.spec.ts`和`library-fulltext-rpc.spec.ts`，输出`protection-final`：8／8通过。含父子回收／永久清理、笔记外改、确认项与待执行项取消、撤write及重启不重放、真实v9副本、人工／Agent同源、缺send拒绝、模型排队撤send、原Agent执行结束后后台准备中断。模型仅为`tests/model-server.ts`受控HTTP，内部broker／client／SQLite及适用解析为真实。
- 其余定向kernel命令同样使用`--config playwright.kernel.config.ts --workers=1 --reporter=list`：`library-fulltext.spec.ts`索引健康单例输出`health`，1／1；`pdf-reading.spec.ts`的`shutdown aborts|cancellation mid-delivery`输出`reading-stop`，2／2；`pdf-isolation.spec.ts`输出`pdf-isolation-recheck`，1／1；`library-search-protection.spec.ts`真实v8升级单例输出`search-migration`，1／1。合计26个不同内核用例分组通过，不表示一次全矩阵26／26。PDF隔离测试初次只等5秒得到queued，原Agent实际约10秒完成；沿现有harness场景改30秒Agent完成轮询后10.4秒通过，未放宽本地RPC／取消门槛。
- `node ../../node_modules/electron-vite/bin/electron-vite.js build`在desktop目录运行，通过；日志`build-desktop-sixth.log`。静态服务只提供该产品构建，双宿主测试不启动Vite开发服务。生产打包及跨平台分发未跑。
- 10k合成正式笔记、每份7386 UTF-8字节，约18万片段，Linux Node v24.12.0／SQLite 3.53.2。`query-performance.json`记录5次校准＋20次热查询：25组端到端P95英文199.76ms、中文短词236.26ms、无命中74.83ms，均返回正确25组／0组。包含原文重新读取，不能只算FTS阶段。旧计划曾使有命中超250ms预算，后改沿片段组索引查询并约束组内当前父或独立对象，独立query计划／结果已核。
- `kernel-performance.json`来自真实KernelApplication／WebSocket／client：10k全文查询P95 329.59ms，并发短库RPC P95 41.86ms，prepare受理21.13ms，cancel受理5.25ms，实际停止确认17.34ms。先前校准把short结果等全文结束后才计时，误记为343ms，已修为各请求实际完成时刻；该旧结果不是产品故障证据。全文整个RPC与250ms SQL软预算不是同一指标。
- `performance-1000.json`：相同7386字节正文1000份，新鲜准备31.17秒，英文／中文两字／无命中温查询P95分别136.23／196.49／8.01ms，事件循环延迟P95 26.12ms、最大66.68ms。10k的最终查询事件循环P95 85.85ms、最大119.08ms。硬件为Linux x86_64、Xeon E5-2697A v4 @2.60GHz，better-sqlite3 12.11.1。`performance.json`的10k准备205.69秒来自SIGINT后refresh承接已确认部分，不能当作从零准备吞吐。
- `ui-load-paint`以10k合成库分别经Browser／Electron入口查询，2／2通过P95≤1000ms断言，未另保存精确P95数字；`ui-load-1000.json`记录1k的Browser P95 385.60ms、Electron 353.40ms，2／2且无flaky。计时为页面submit至DOM结果后下一次RAF，排除Playwright滚动／断言等待，未调整1000ms门槛。
- 10k校准数据库文件640,090,112字节（约610MiB）；FTS、规范化及重叠片段带来额外空间，512MiB限制针对派生原文累计量，不是整库文件大小。长期大库需要继续观察空间增长，不据本样本承诺全量库磁盘上限。临时负载脚本及合成库保留在证据根，未加入生产依赖。

双宿主实跑历史：

1. `ui-first`失败于测试使用textbox定位实际searchbox，未进入正文准备；修正夹具角色。
2. `ui-second/third`遇到准备在途的只读核查／活动任务轮询确认原请求后，测试还强找“待核查”按钮；准备请求现在在发出前登记原身份防重复核查，测试接受真实已核任务的原任务按钮。Electron与Browser共用隔离库，后者留下已准备材料，测试改独立关键词和基线相对计数。
3. `ui-fourth`两端已走完查找、分页、笔记打开、草稿及主题／窄图，失败于重启夹具未等原内核退出就ensure。改沿既有search用例等待stopped，ensure后reload；`ui-fifth`Browser完整通过。
4. `ui-fifth`Electron仍卡原任务核查，根因是`releaseRpcGate(...,true)`实际注入`permissionDenied`，属于明确拒绝，组件合理清理待确认请求。共同夹具增加可选错误码，默认保持原行为，新用例指定`outcomeUnknown`才模拟已提交回执丢失。`ui-sixth`双宿主2／2通过。
5. 继续补实际附件打开、产品取消／refresh、重启、跨项目／会话草稿。`ui-ninth`Browser完整通过，Electron末尾遇到两端创建同名项目引起严格locator歧义；改为每轮独立项目名后`ui-electron-final`Electron完整1／1通过（56.8秒）。最终完整路径是分次双宿主通过，不宣称最近一次2／2。窄截图后恢复标准viewport再操作弹窗，reload只在必要时展开左区，避免夹具遮挡。
6. 原`tests/ui/library-search.spec.ts`经静态夹具输出`ui-catalog-regression`，Browser／Electron 2／2通过，题录高级／保存搜索、丢回执及重启路径保持。
7. 10k UI初跑Browser P95 1021.52ms略超门槛；计时包含Playwright滚动／断言等待。改为页面内时钟后`ui-load-paint`双宿主通过。另一次误复用被共同teardown删除的校准库导致空库，已改每轮重新复制合成库单独校准，调查说明保留在`ui-load-note.txt`。

UI命令使用`node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-fulltext/playwright.config.ts --reporter=list`，按需以`--project=ui-browser`或`--project=ui-electron`定向，输出目录如上；原题录回归用其既有静态夹具。负载用证据根`performance-ui`的临时配置和同一产品构建。RPC gate只替代指定回执／延迟边界，不替代内部库行为。

最后逐一核对本轮`ui-first`至`ui-ninth`、`ui-electron-final`、`ui-load`、`ui-load-1000`、`ui-catalog-regression`隔离profile内核均为stopped；校准服务在finally停止，未留下需持有的产品服务。

## 审查与问题处理

独立只读Agent核契约、实际源码并用内存SQLite及受控读取复现四项P2：永久删除后后台写回旧元数据；发布与逐项确认间取消；旧子对象挤掉同组有效命中；rebuild暂时读取失败清掉同basis旧索引。主线分别修为当前对象复核、发布与逐项／processed同事务、组内当前对象／版本先过滤、保留有效发布及任务障碍分离。后续复核发现stage批次只核权限仍可能在删除后短暂重写；每批再核same(item)后，独立复现确认四项及剩余缺口闭合。原材料回读仍是最终摘录依据，缓存不能提升权限或替代失效材料。

为响应和取消，派生片段每16片短事务暂存／让出，核查后短事务切换可见对象，旧片段转retired后分批清理；confirm随可见切换提交。staging／retired不关联正式对象键，不进发现。重启清理只属于本模块的暂存，任务保持interrupted。FTS创建及初始化异常单独隔离，明确rebuild，不能因缓存缺失停用普通题录。

视觉辅助检查读过两主题及窄图；主线直接复核，区分独立滚动下的纵向视口裁切与不可滚动缺陷。发现题录／正文模式选中态弱，改用已有primary按钮强调当前模式。最终主线复核`ui-electron-final/results/library-fulltext-fulltext--e7b06-known-tasks-remain-isolated-ui-electron/`下`fulltext-light.png`、`fulltext-narrow.png`及`ui-seventh`深色图；深色实际使用`html[data-theme=dark]`。结果及打开入口可见，窄空间折叠原左区、输入可聚焦，统计行完整，结果区可独立滚动。

早期主线曾运行Biome `--write`直接格式化，不符合用户既有文件须通过内置编辑工具修改的规则；已向用户说明，后续格式变换仅取stdout再用apply_patch应用。依赖／锁文件未变。子Agent早期以未复制的dist架构文件运行Agent工具，收到模块消费拒绝；按原构建复制后真实用例通过，不扩大生产模块权限。

## 未完成事项与下一步

本change无剩余实施任务，未结确证P1／P2为零。用户若要求提交／归档，再按相应流程同步当前规格并保留用户工件。下一功能是另立“检索到既有综合”的有界change，复用本次真实来源及既有综合能力；本轮不自行扩范围。

尚未验Windows／macOS、干净安装、实际分发包和真实模型科研质量。全文首片不含OCR、分析／主题索引、语义融合或检索到综合，也不关闭整个F批。
