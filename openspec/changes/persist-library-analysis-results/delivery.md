# 实际交付与交接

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
