# 实际交付与交接

## 当前状态与成果

2026-11-08，本片 Linux 既定范围实现及必要验证完成；任务状态以 [tasks](tasks.md) 为准，尚未归档或提交。普通回收、连同条目回收、恢复、永久清理及失联核查均经真实产品入口完成；本记录不代表完整文献工具或完整 Zotero 行为已复刻。

- 共同 `library.changeTrash` 增加集合目标、确认时库修订及显式连同条目回收；原请求、删除历史和错库核查复用原机制。
- 集合树回收／恢复保身份、层级和持久成员；活动投影隐藏回收集合。题名、标签和活动成员更正保留隐藏归属，成员投影变化推进题录修订，保护旧草稿。
- 连同条目回收包含整树活动条目，不因条目另有归属或子集合已先回收而漏项；恢复集合不自动恢复条目。
- 永久清理仅清集合树及当前成员关联，不删除条目或文件；恢复核祖先，清理拒绝活动后代；全部变更和回执同事务，异常保原对象。
- 集合对象区与回收站复用共同控件。集合确认已改用共享 Dialog／ConfirmAction，使对象、影响、选择及确认／取消摆脱导航滚动裁切；未新增样式或依赖。

实际接线沿 [design 的变更总览](design.md#变更总览)。无物理 schema 迁移；备份沿原库表。科研模型、同步、插件及全局快捷键不在本片。

## 实际验证

环境为 Linux、本机既有 Node 24／TypeScript／Playwright／Electron 工具；所有测试使用合成样本和隔离配置，无真实用户库或模型请求。静态产品服务器沿既有夹具启动，未启动开发服务器。

已完成：

- `node_modules/.bin/tsc -p <packages/protocol,library,client,harness,apps/kernel>/tsconfig.json` 依依赖顺序构建通过；对应 `--noEmit`、desktop 和 `tsconfig.tools.json` 类型检查通过。
- `node scripts/check-architecture.ts`：14模块、349文件、0 findings。
- 改动的13个代码文件 `node_modules/.bin/biome check ...`、`git diff --check` 通过；`openspec validate add-library-collection-lifecycle --strict` 通过。
- `node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/library-collection-trash.spec.ts tests/kernel/library-collection-details.spec.ts tests/kernel/library-trash.spec.ts tests/kernel/library-organization.spec.ts tests/kernel/library-search-protection.spec.ts`：最新整组30项通过；其后新增活动后代清理保护，集合文件6项全部通过。
- 附件更正、原值／引用键及人工 RPC 组11项通过（含当时4项集合用例）；集合更正 RPC／断线重启／Agent 授权组3项通过。去重后覆盖41项领域／RPC用例。
- `../../node_modules/.bin/electron-vite build` 在 `apps/desktop` 运行，最终共享弹窗及焦点修复产物构建通过，日志为 `/home/joshua/.cache/scholoom-collection-lifecycle-build-focus.log`；此后产品产物冻结，最终复验未再构建。
- 原回收产品夹具首次6项中正常路径4项通过；unknown两项因测试把被拦截的响应当请求解析而失败。改为从真实持久回执核原输入后，unknown Browser／真实 Electron 各1项通过。
- `tests/fixtures/library-collection-details/playwright.config.ts` 原集合编辑、冲突、迟到、撤权、选择／导航／列组：Browser／真实 Electron 共8项通过。
- 最终运行 `TMPDIR=<工件根>/tmp SCHOOLOOM_UI_DATA_DIR=<工件根>/ui-accepted-data SCHOOLOOM_UI_PORT=6488 node_modules/.bin/playwright test --config tests/fixtures/library-trash/playwright.config.ts --output <工件根>/ui-accepted-results`：Browser／真实 Electron 共6项全部通过，含原回收、集合全生命周期、发前存储失败零发送、Esc取消及焦点归还、回执丢失重载后原请求核查。与原集合回归合计14项双宿主用例通过。
- 两宿主各保存浅色／深色1280×720及浅色／深色960×700集合确认画面。主线实看最终 Browser 浅色窄屏与 Electron 深色窄屏代表，集合名、完整影响说明、未勾选选择和确认／取消均在弹窗内完整可见；不依赖导航滚动位置。相关控件在窄屏进入viewport的行为断言通过。全部画面保留在最终结果目录的 `collection-trash-{light,dark,narrow,narrow-light}.png`。

工件根目录：`/home/joshua/.cache/scholoom-collection-lifecycle-20261108/`。

| 分组 | 隔离配置／端口 | 结果目录 |
| --- | --- | --- |
| 首次生命周期与旧回收 | `ui-data`／6488 | `ui-results`（保留首次失败及旧截图） |
| unknown 修复后 | `ui-recovery-data`／6488 | `ui-recovery-results` |
| 原集合回归 | `collection-regression-data`／6489 | `collection-regression-results` |
| 弹窗首次焦点补验 | `ui-dialog-data`／6488 | `ui-dialog-results`（保留焦点失败） |
| 焦点修复后取景中断 | `ui-final-data`／6488 | `ui-final-results`（保留测试定位问题及中断） |
| 最终签收 | `ui-accepted-data`／6488 | `ui-accepted-results`，`.last-run.json` 为 passed |

夹具直接使用构建后的产品、真实内部 client／broker／library 和 Electron；仅在 renderer WebSocket 边界拦截或丢弃回执，及在发前存储场景替换浏览器存储写入。最终夹具正常退出，6488／6489无监听；未停止共享显示或其他实例。截图不能证明上游 Zotero GUI 完整一致，测试不证明其他平台或分发包。

## 审查与问题处理

- 独立审查发现“子集合单独恢复后清理祖先误删成果”和“连同条目回收漏掉已回收子集合成员”；已修复，增加对应API回归及异常持久状态的清理拒绝用例。独立复核确认原两问题闭合；最终API用例已实际通过。
- 主线审查确认发前 `writeDraft` 失败会阻止发送并保留确认选择；正常产品用例以存储失败替身核零发包，再恢复实际提交。
- 六张旧截图的视觉审查与主线实际看图确认导航滚动裁切确认内容、窄屏取消按钮不可完整读取；旧图不作为视觉签收。已移至既有共享弹窗，删除重复弱化说明，最终代表画面核查通过。
- 弹窗补验增加 Esc 取消及触发按钮焦点检查，发现准备阶段禁用按钮后共享 Dialog 无法取得原焦点；已由本动作在取消后明确归还焦点。首次弹窗复验的两宿主正常用例因此失败，unknown及旧回收均通过；修复后以独立 `ui-final-data` 和 `ui-final-results` 复验，不覆盖失败证据。
- 焦点修复后的窄屏画面已能完整呈现对象、影响、选择及确认／取消；补拍浅色窄屏时，测试尝试点击已折叠左区中的主题按钮而等待，主线确认后只向本轮测试进程发送 SIGINT 并等待夹具收尾。测试改为先展开左区切主题，再折叠取景；最终独立配置改用 `ui-accepted-data`／`ui-accepted-results`，产品产物未重建。
- 两次早期领域用例失败分别是复用已close实例及恢复目标误放进源配置目录；修正测试输入，未放宽生产保护。
- 首次 `pnpm --filter ... build` 触发本机包管理器的自动重解析，日志显示 downloaded/added 均为0并改写锁文件；已用 apply_patch 撤回本轮锁文件变化，项目依赖声明和锁文件最终无变更。后续均直接调用已有工具。此次不是干净锁文件安装验收。

## 未完成事项与下一步

本片约定实现、必要验证及审查已完成，任务沿 tasks 全部勾选。未进行 Git 提交、规格同步或归档；这些动作不由本轮实现自动触发。后续开发继续从完整工具计划的其余缺口选有界片，不把集合生命周期完成当作完整C批完成。

本片每次集合／成员分别最多1000项，超限明确拒绝。完整通用撤销历史、上游全部边界 GUI 对照、Windows／macOS、干净依赖安装及实际分发包未验证；原基础文献工具的其余缺口保持。
