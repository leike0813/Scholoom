# 实际交付与交接

## 当前状态与成果

实现、必要验收与独立审查完成，提交内容限于本任务，变更保留未归档。沿 design 的真实组合：自然对话选择生产综合`@2`，实际取材后保存可信审核报告，ReportView经已安装C/M/P及WorkerDOM呈现；共同输入器发送选择，经原wait保存选择快照及过程，再在原调用综合。`@1`仍按精确版本登记，配置及既有恢复不切换。未改library schema/migrations、上游分析快照、通用报告协议或harness。

新增`evidence-review`／`evidence-selection`角色，全部经过原受保护保存与交付检查；选择改变使旧报告失去当前交付资格。模型侧移除旧工具／模型上下文、保留持久用户文字和选中真实片段，阻止经旧审核报告、过程、任务快照或题录带回排除证据；展示消息不复用原指令消息ID，持久指令及消费凭证保持原权威。

## 实际验证

Linux x64、Node 24.12.0、现有依赖，未安装或升级。所有模型请求只走本轮回环Anthropic-compatible受控HTTP；实际内核、broker、worker、SQLite、项目／文献权威、报告系统服务、ReportView和双宿主真实。

| 命令／入口 | 实际结果与证据 |
| --- | --- |
| `pnpm --config.optimisticRepeatInstall=false -r build` | 全工作区生产构建通过；日志`/home/joshua/.cache/scholoom-synthesis-review-20261104/build.log` |
| `node node_modules/typescript/bin/tsc -p apps/kernel/tsconfig.json` | 内核构建通过；相关noEmit检查亦通过 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.tools.json` | 测试及工具类型通过 |
| `node node_modules/typescript/bin/tsc --noEmit -p apps/desktop/tsconfig.json` | 桌面类型通过 |
| `../../node_modules/.bin/electron-vite build`（cwd `apps/desktop`） | 最终工作台科研语言标签重建通过；`desktop-final-build.log`同上cache目录 |
| `node node_modules/@biomejs/biome/bin/biome check <本次10个TS/TSX/MJS文件> --max-diagnostics=0`、`git diff --check` | 无错误；Biome保留49项非空断言等warning，主要为测试的已核对象访问。未声称零warning |
| `node scripts/check-architecture.ts` | 14模块、311文件、0问题、0例外 |
| `openspec validate connect-synthesis-review-report --strict` | 通过 |
| `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/project-literature-synthesis.spec.ts --workers 1` | 43项通过，包括原版、正文形式、任务导航、冲突及恢复；`synthesis-kernel.log`同上cache目录 |
| 同一命令加`--grep 'reviewed synthesis preserves\|changed evidence selection'` | 末次身份清理及真实旧版本选择补验2项通过；`final-selection-kernel.log` |
| `SCHOOLOOM_UI_PORT=6347 node tests/fixtures/report-product/run.mjs /opt/scholoom-report-ad38d42c-1e99-44ea-b1d3-2b41e8f4cfcf/installed.json synthesis` | 最终Browser／真实Electron均通过（2项，5.9分钟），证据`/home/joshua/.cache/scholoom-report-product/run-eldEeF`；每宿主10次受控模型请求、同run完成、4角色及usable、空选、关闭／重开草稿、只纳入A、快照重开、撤权及输入保留；两侧cleanupErrors为空，kernel-stop为stopped。此前成功轮`run-rkGJAL`亦保留 |
| `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/report-codec.spec.ts tests/kernel/report-resources.spec.ts tests/kernel/report-version.spec.ts tests/kernel/research-graphs.spec.ts tests/kernel/research-delivery.spec.ts --workers 1` | 额外广泛回归103通过、1失败；失败为既有`human graph final admission protects waiting after the host check waits`，夹具显式`environment:{}`，无模型校准完成后发送普通新消息触发credentialUnavailable，并使pending请求非预期受理。未改该测试／harness，未实跑旧提交基线，不能声称整组通过；不存在的路径过滤项未新增用例 |

报告／选择的身份、来源、保存、调用及消费事实由夹具保存的`synthesis-evidence.json`、`ui-window-rpc`、`model-kernel-execution`及真实项目文件核对。诊断入口见开发说明“科研 Graph”，分别定位发送、受理、执行、保存和报告刷新。

## 审查与问题处理

独立只读审查发现并修复：再次审核后复用旧报告；经审核／过程重读排除证据；清空消息丢失用户追加要求；原消息ID触发共同中间件回填旧摘录。相应真实内核回归覆盖当前选择的新报告资格、旧输出读取拒绝、追加要求保留、真实旧报告basis拒绝及第二轮排除B后无B旧摘录。最终聚焦复核确认无剩余发现；审查本身只读，运行证据来自上述实际测试。

首次真实创建因父目录不存在而暂停，改用既有`mkdir_project_path`及稳定操作身份，不新增目录权威。UI首轮关闭前尚未收到最新草稿状态，且收尾错误遮住原断言；现以源程序的可见状态确认已处理输入，独立记录首错／收尾。第二轮未展开已收起的成果面板造成超时，修正真实产品操作。成功轮证据完整保留，失败轮为`run-R9ooEc`、`run-lDAtVi`。

视觉复核指出默认HTML的textarea标签基线错位，已改为独立标签和块级输入；截图切换从system只到light，补为确认真实dark；填表自动滚动后的截图不能证明顶部，补充顶部和操作区画面。1000px使用既有右栏折叠检查新报告，未改工作台骨架。最终独立图片复核确认上述修正、标题／首材料、标签／输入框、按钮和状态均清楚，无确定遮挡或溢出；深色外壳中报告自身为白色文档。证据为最终轮两个宿主的`evidence-review-light/dark/narrow/actions.png`及`saved-selection.png`。

## 未完成事项与下一步

源工作树完成范围已通过保留历史的合并`fe97e4a`接入dev。单次审核最多15份候选、每份显示1024字符片段；旧报告仍需完整原来源授权，不能因排除而绕过。版本2首次更新调用开始前已有报告时，不能安全合并的原内容与候选保留并暂停，另选新报告文件发起调用；本调用已生成报告可以继续修订，版本1更新路径保留。

未调用真实模型，不评价科研质量；Linux之外的平台未验。审核页面实际样本为文本，PDF／章节的原取材回归通过，但新审核页面未单独实跑这些格式。通用报告的平台、IME和读屏范围沿其原交付，不由本次机械链路扩大。

## 主线接入与复核（2026-11-04）

用户要求检查各工作树并推进下一阶段，沿既有归档、提交和同步授权执行。主线独立审查发现两项P2：消息清理丢失附加对象的用户批注；既有报告被隔离读取后仍能覆盖人工内容。均补为真实内核／worker／受控HTTP的回归，修复前两项失败，修复后保留用户批注、隔离旧摘录并在首次既有报告更新前暂停。独立复核确认两项关闭；原反例在`/home/joshua/.cache/scholoom-review-repro-8f9c471/`，不能作为修复后通过测试。

- `node node_modules/typescript/bin/tsc -p apps/kernel/tsconfig.json`，工具与桌面noEmit、desktop的`electron-vite build`均通过；`node scripts/check-architecture.ts`为14模块／311文件／0问题。定向Biome无error，保留既有测试非空断言warning。
- 原来源树最终源码的`project-literature-synthesis.spec.ts`完整43/43通过；主线修复后`--grep 'reviewed synthesis preserves|changed evidence selection|selected synthesis cannot'`4/4通过，包含原等待重启、附加批注、人工内容保护、排除证据隔离及二次选择重存。输出在`/home/joshua/.cache/scholoom-synthesis-main-acceptance/{kernel,review-red,review-green}`。
- 主线`report-codec.spec.ts`、`report-resources.spec.ts`、`report-version.spec.ts`和`research-delivery.spec.ts`90/90通过。原通用准入失败在旧dev复现，修正fixture为受控在途普通Agent后，`research-graphs.spec.ts`整文件14/14通过（`admission-full`）；独立辅助执行的两次边界重复4/4通过。该修正提交`0500ada`只改测试，不改生产准入。
- 主线报告产品runner（隔离端口6357、相同系统安装、真实内部接线）首次Browser／Electron2/2通过，证据`/home/joshua/.cache/scholoom-report-product/run-6Gufdx`，两侧cleanupErrors为空。修复后Electron通过；Browser在业务开始前的测试内核替换启动失败，`ready-ipc`／`unavailable`及前实例停机耗时保留在`run-FyFESb`。串行独立目录仅复跑Browser1/1通过（3.1分钟），证据`/home/joshua/.cache/scholoom-report-product/browser-recheck-KgrFGP`；保留失败轮，不将其写为通过。
- 三项新增正式要求及既有报告保护场景已同步`research-capabilities`并逐块比对；正式规格25/25通过。当前不宣称整仓check或三平台通过。
