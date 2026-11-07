# 实际交付与交接

## 当前状态与成果

2026-11-07，用户明确“开始实现”，沿本change方案实施。基线`cc285ad`，主工作区推进，保留此前三份计划／链接更正及用户原未跟踪进度工件。尚未提交或归档。

本轮既定Linux范围已完成：集合revision、v11→v12迁移、CollectionEditor、精确读取／更正／原结果查询，收敛saveCollection为创建；原集合、子集合和成员身份保持。人工及受控Agent实际接线通过，导航单一编辑表单、分层目标分页、草稿和未知核查已接入；最终新6项及原导航2项双宿主场景分组通过。独审、相关静态检查及进程收尾完成，进度以[tasks](tasks.md)为准。

对照proposal：更名／移父／回根由真实产品入口及重启RPC核对；集合／成员／材料／保存搜索保持由独立输入和领域接口核对；并发与防环、拒绝旧覆盖、稳定回执与副本保护由库及真实RPC核对；目标25+2分页、旧页拒绝、草稿、信任／撤权及迟到结果由两宿主与受控Agent路径核对。没有把全部C批或平台发布认领为完成。

已核[design](design.md)的总览与时序。实现补充：不改变库查询修订的集合回执也必须在重启后进入自动备份，因此在原库meta保存集合回执的内部备份进度，和回执同事务递增；备份捕获该进度，结束时核当前进度及库修订，防备份期间新回执丢dirty。未新增公共修订、历史模块或第二套回执权威。

## 实际验证

本轮证据根为`/home/joshua/.cache/scholoom-collection-details-20261107/`。使用已装Node入口及Playwright 1.63.0、TypeScript 7.0.2、Biome 2.5.15、Electron 44.5.1。隔离库／配置／项目／TMPDIR／端口及输出，不使用用户库、开发服务器或真实模型；模型边界为本机受控HTTP。

| 证据 | 实际结果 |
| --- | --- |
| `red-migration.log`、`red-edit.log` | 先红：旧集合缺revision及新更正方法 |
| `green-core.log` | 迁移＋原子更正2/2通过 |
| `core-second.log` | 8通过1失败，旧v7迁移夹具还期待11 |
| `core-third.log` | 10通过1失败，新保存搜索夹具字段／创建修订不合约 |
| `protection-fourth.log` | 6/6通过，含迁移失败保全、CAS／防环／深链／授权／写异常、成员及材料／保存搜索保持、重启后仅unchanged／rejected回执的自动备份及独立恢复 |
| `domain-final.log` | 补回收题录保持和跨回执种类核查后，受影响5/5通过 |
| `rpc-first.log` | 人工双客户端交叉移动、已提交丢响应后真实内核重启核查2通过；Agent1失败因项目测试目录放在配置目录内 |
| `agent-second.log`、`agent-final.log` | 修夹具为独立项目目录，真实Agent更正／撤send／撤信任1/1通过；工具说明补齐创建／更正语义并重建后，定向1/1再次通过 |
| `regression.log`、`migration-final.log` | 35通过1失败；旧搜索迁移夹具期待10，校准为12后定向1/1通过 |
| `ui-first.log`、`ui-final.log`及对应输出 | 首轮4/4；补真实撤权、切集合迟到成功及键盘焦点后6/6通过，含更名／分层25+2分页／移父／回根／保持筛选与指令、冲突和未知刷新恢复 |
| `ui-pagination.log` | 增补并发更正后的旧分页拒绝／重新浏览恢复，以及冻结原requestId的实际只读核查，受影响4/4通过 |
| `ui-regression.log`、`ui-regression-second.log` | 首次因配置grep和CLI grep相交未选到旧测试，未执行测试；修定向配置筛选后原集合树／主选多选／列设置2/2通过 |
| `build-*-final.log`、`types-desktop-final.log`、`types-tools-last.log`、`biome-final.log`、`architecture-final.log` | 相关包、固定desktop构建及类型通过；22个变更代码／配置文件Biome 0错误、9个既有harness非空断言警告，架构14模块345文件0 findings；strict OpenSpec及git diff --check通过 |
| `lifecycle-final.log` | 5轮隔离UI配置只读核stopped，无携带本证据目录路径的存活自有执行；RPC真实重启亦核停止。未接管用户实例 |

命令沿根package.json，直接使用现有工具：

```sh
node node_modules/typescript/bin/tsc -p packages/protocol/tsconfig.json
node node_modules/typescript/bin/tsc -p packages/library/tsconfig.json
node node_modules/typescript/bin/tsc -p packages/harness/tsconfig.json
node node_modules/typescript/bin/tsc -p apps/kernel/tsconfig.json
node node_modules/typescript/bin/tsc --noEmit -p apps/desktop/tsconfig.json
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.tools.json
node scripts/check-architecture.ts
openspec validate edit-library-collection-details --strict --no-interactive
git diff --check
```

库构建后按原脚本复制src/migrations到dist；内核复制storage/migrations和architecture.json。desktop在apps/desktop执行`node ../../node_modules/electron-vite/bin/electron-vite.js build`，最后构建输出为`build-desktop-final.log`，后续UI使用同一固定构建。

内核使用`node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts`，分组选择本表的集合、迁移、RPC、catalog、组织及search/protection文件，相关失败只定向复验。UI命令为`node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-collection-details/playwright.config.ts`，通过SCHOOLOOM_UI_DATA_DIR／TMPDIR／OUTPUT_DIR的对应变量指定本证据根内隔离轮次，DISPLAY=:99；first／final／pagination／regression-second端口为6401／6402／6403／6404，全部为原静态产品server。最终6项默认新场景；pagination筛选`集合结构编辑保留|集合结构编辑冲突`，旧导航筛选`library selection, collection navigation`。Biome通过Node入口对Git变更及新增ts／tsx／json文件只读check；候选格式化文本保存在缓存，再由apply_patch落盘，没有write模式修改源文件。

视觉辅助查看6张首轮浅深及960图，主线直接复核Browser浅色字段与960保存区：名称／摘要与保存按钮位于原集合导航的窄滚动区域内，滚动后可达，不是新浮层；成员表沿原横向滚动，不以截图裁切冒充数据丢失。两宿主实际选择父项、分页和保存行为由e2e独立验证。浅色960未单独截图，浅深常规视口及深色960已检查，不扩大为全部布局矩阵。

## 审查与问题处理

独立只读审查已覆盖最新协议、迁移、库装配／事务、防环、原请求／副本、备份dirty及UI迟到结算，未发现确证P1/P2；不将静态审查当运行证明。主线已核对数据库写失败必须回滚事务，不能在对象写入后吞异常变成rejected，并以真实SQLite拒写触发器验证对象保持及无伪终态。

UI辅助交回前，主线发现并修正同代次迟到成功的广播顺序、当前编辑集合在刷新后的持久入口，以及旧集合结果更新另一集合标题的风险；补验切集合迟到成功、折叠未知后续草稿及刷新恢复均通过。此前迁移、搜索夹具和项目目录错误见表，保留原日志，不拿旧版本验收替代本次实跑。

辅助执行发生依赖流程偏差：`pnpm exec`触发锁文件解析改动，含semver及tslib版本漂移。主线通过apply_patch仅撤回本轮锁文件副作用，核锁文件相对基线无差异，后续统一已装Node入口；没有更改package.json依赖声明。node_modules现场出现新解析版本，不能据此宣称原依赖环境或干净安装已验证；未再运行安装／卸载来修改现场。工具固定版本核查结果如上。夹具辅助的默认目录14项通过报告仅作参考，正式证据采用主线隔离输出。

## 未完成事项与下一步

本change既定成果、必要验收、独立审查和文档收尾已完成。开发说明已记录v12、共同接口、旧覆盖拒绝、回执诊断及产品／测试入口，两份计划沿本记录校准；原用户进度工件保持。生成缓存、失败日志和截图保留作调查依据，未进入生产依赖。不自动提交、归档或重跑无变化的通过矩阵。

集合移除、独立附件、批量整理等仍是后续C余项。本轮不覆盖Windows／macOS、真实模型质量、干净安装或实际分发包；不自动提交、归档或发布。
