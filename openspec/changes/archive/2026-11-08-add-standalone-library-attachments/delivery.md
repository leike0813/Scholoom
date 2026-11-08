# 实际交付与交接

## 当前状态与成果

2026-11-08完成本change约定的Linux交付。双宿主完整回归14项通过，最后修正的增量验收4项通过；任务以[tasks](tasks.md)为准。未提交、同步正式规格或归档。实际模块接线沿[design](design.md)的图，未增加平行数据权威或业务工作台。

- 显式sourceId:null独立摄取、当前库身份及有界独立附件列表；旧候选和批次保持。
- 原AttachmentEditor支持挂接脱离，集合转移、历史null来源、材料及原回执保护；全文和回收支持独立对象。
- v12→v13保护迁移保留原候选、附件与回收数据。新资源带库身份，旧引用可解析但取材缺ID明确拒绝；真实副本不认领原引用。
- 原工作台独立附件区、管理导入选项、空父目标和原草稿／未知核查已接入；无新CSS或依赖声明。
- 原分析仍属题录，当前独立原文须挂接后才能保存题录级分析；既有出处保持，不迁移旧成果。

## 实际验证

环境Linux、既有Node24／TypeScript／Playwright／Electron；合成材料、隔离配置，无用户库或模型请求。工件根`/home/joshua/.cache/scholoom-standalone-20261108/`。

- protocol/library/editor/projects/harness/kernel构建通过；收尾重跑`node_modules/.bin/tsc -p packages/library/tsconfig.json`并复制迁移，`tsc --noEmit -p apps/desktop/tsconfig.json`及`tsc --noEmit -p tsconfig.tools.json`均通过。
- `node scripts/check-architecture.ts`：14模块、349文件、0 findings；`openspec validate add-standalone-library-attachments --strict`及`git diff --check`通过。现有Biome检查39个变更代码／配置文件及单独追加的全文UI测试，0 errors，11项既有非空断言warnings。
- 原摄取与信息更正首组12项11过，唯一失败为原库ID不应匹配恢复副本ID，修正测试后更正两项通过。旧摄取8项均通过。
- `kernel-consumers`45项中42过；三失败分别为取消测试误选列表首项、旧版本12预期及任务样本缺库ID；改为按原批次附件身份取样、升级版本13及显式来源后，`kernel-consumers-fixed`4项均过。
- `kernel-authority-final`：迁移、资源、报告编解码及报告资源共109项全部通过，含缺库ID／错库拒绝、撤权／取消、格式及真实正文。
- `kernel-protection-final`：新增3项全过，包含独立全文／历史／挂接／副本，独立重复及集合回收恢复，导入准备期间集合被清理与脱离不复制已回收集合。
- `kernel-identity-final`：资源tab身份8项全过，核原库／副本／未核引用不合并。此前旧tab测试精确断言内部key失败，已改为核实际资源及格式视图。
- `kernel-graph-identity`：全文到既有综合、任务导航及冲突／未知产物保护14项通过。`kernel-last-regression`：集合生命周期6项、资源tab身份8项通过。
- 最后全文归组修正后，`node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/library-standalone-attachments.spec.ts tests/kernel/library-trash.spec.ts --output /home/joshua/.cache/scholoom-standalone-20261108/kernel-last-source`：9项通过。
- `node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/library-fulltext.spec.ts tests/kernel/library-fulltext-protection.spec.ts --output /home/joshua/.cache/scholoom-standalone-20261108/kernel-fulltext-latest`：11项通过，涵盖全文读者、取消／撤权、备份、缺索引、归组及历史材料保护。
- 冻结产品构建日志`final-product-build.log`成功；其后最后修正的构建日志`accepted-product-build.log`也成功。均由apps/desktop下`../../node_modules/.bin/electron-vite build`生成，测试期间不再重建同树产物。
- `SCHOOLOOM_UI_DATA_DIR=/home/joshua/.cache/scholoom-standalone-20261108/ui-final-data SCHOOLOOM_UI_PORT=6490 node_modules/.bin/playwright test --config tests/fixtures/library-standalone-attachments/playwright.config.ts --output /home/joshua/.cache/scholoom-standalone-20261108/ui-final`：Browser及Electron共14项全部通过，包含两宿主的6项附件路径和全文取材路径。新路径覆盖实际导入、打开、批注、挂接脱离、提交后丢回执、重载后原请求核查、原指令及键盘保持。
- 最后两处修正使用`accepted-product-build.log`对应的冻结产物，`SCHOOLOOM_UI_DATA_DIR=/home/joshua/.cache/scholoom-standalone-20261108/ui-incremental-data SCHOOLOOM_UI_PORT=6490 node_modules/.bin/playwright test --config tests/fixtures/library-standalone-attachments/playwright.config.ts --grep '独立附件导入|fulltext attaches' --output /home/joshua/.cache/scholoom-standalone-20261108/ui-incremental`：两宿主4项全部通过（3.6m）。独立附件、前后来源库核查及全文取材均沿真实模块执行，未知响应仅由受控RPC门模拟。
- `ui-final/attachments-独立附件导入、批注、挂接与脱离保持原材料-ui-{browser,electron}/standalone-attachments-{light,dark,narrow-light,narrow-dark}.png`有实际主题断言；已核Browser深色窄屏及Electron浅色窄屏实际画面，保存／重读按钮及指令草稿可见。
- 同结构截图保存在`ui-incremental`，最终构建的Electron浅色窄屏也已实看。测试正常teardown后`ss -ltnp 'sport = :6490'`无监听，进程列表无本轮静态产品服务及`ui-incremental-data`内核残留。

## 审查与问题处理

独立主模型只读审查发现两项P2：独立导入提交时未复核集合；脱离复制了已回收集合。分别在commitMaterial事务入口复核和脱离时用visibleCollectionIds修复，补受控交错场景，3项新领域用例已通过；独立复核确认两项闭合。

早期UI未等待构建完成，已仅向本轮Playwright进程发SIGINT并正常收尾；该结果不作为验收。其后的测试定位失败是未展开嵌套导入、返回库时未重开独立区、选择器匹配嵌套summary以及展开区遮挡题录；已改为明确用户动作，不用force或放宽生产行为。`ui-accepted`两宿主原移父用例曾精确断言“已移到”失败，已改为按目标题名核实际归属，`ui-final`完整14项复验闭合。旧画面和失败保留；早期`ui-accepted`主题命名不作为深色证据，最终按实际data-theme断言再取景。

最后增量组合`ui-latest`两项独立附件通过、两项全文失败：全文测试只将原ready数加本例31份材料，遗漏前序独立附件仍为pending的1份；Browser实际32而期望31，Electron实际64而期望63。已把测试基数改为原ready加pending再加本例31，保留精确计数、真实取材及未知请求保护；生产代码不变。相同组合在`ui-incremental`4项全部通过，失败证据仍保留。

辅助验证误用pnpm触发锁文件重解析；已用精确apply_patch撤回全部锁差异。项目manifest及lock无本轮变化；后续直接使用node_modules/.bin。未做干净锁文件安装验证，不据本轮现场证明依赖分发。

## 未完成事项与下一步

本change无待实施任务或已知阻塞。新引用明确来源库；历史缺库身份的引用仍须核查原来源，不能因本轮兼容解析而自动可读。约定的独立导入、阅读批注、挂接脱离及全文路径通过双宿主；回收恢复、旧库升级、独立副本、并发及撤权保护通过领域／资源回归。

Windows/macOS、实际分发、干净安装、上游GUI全部边界、归属拖放、在线识别及无题录源级分析不在本片验收范围；本轮没有真实模型请求。临时材料与旧失败作为隔离验收依据保存在上述缓存根目录，不进入生产依赖或用户库。后续提交／正式规格同步及归档须按对应流程另行执行；完整C批余项沿[基础计划](../../../.scratch/domain-development/library-foundation-plan.md)继续核对。
