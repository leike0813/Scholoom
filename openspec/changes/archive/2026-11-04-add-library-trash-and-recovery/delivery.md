# 实际交付与交接

## 当前状态与成果

本变更完成题录／附件的回收、恢复、永久删除及删除历史；不包含笔记、重复项合并、完整检索、在线获取或持久 Digest。源码接线与 design.md 中的变更图一致：UI／harness→同源契约→宿主可信身份→唯一 LibraryTrash／LiteratureCatalog→现有文件与独立备份。

`protocol/library-trash.ts` 提供四项公共方法；`LibraryTrash` 保存状态、历史和请求回执。`catalog.ts` 在普通读取、选择核查、摄取及异步返回处使用共同删除状态。永久删除的清理意图先保存，支持 pending 原请求明确接续；混合批次及记录只抹去目标对象的业务内容，清理按页推进并复查授权。库迁移为未发布的0005_trash，版本5→6。源对象回收后再摄取使用新身份，恢复保留原身份；独立备份使用新库身份，旧请求不冒充当前执行。

宿主从 CallContext 绑定操作者；Agent 工具遇到 objectDeleted 应查询删除事实，暂停等待用户选择。工作台的题录和附件行有回收确认，回收站分页显示恢复、永久删除及操作历史；未知结果保留草稿并查询原回执。附件每次显式打开确认重新取得当前修订，取消或重启不沿用旧修订。永久删除仅处理自有托管文件，外链原文件及已有备份保持。

## 实际验证

环境：本机 Linux、Node 24.12.0、项目锁定工具链；使用隔离 profile／library／原文件。模型外部边界只在既有执行授权用例中使用受控响应；回收、迁移、文件、SQLite、RPC 与双宿主为真实内部接线。

| 命令／操作 | 结果及边界 |
| --- | --- |
| `pnpm build:shared` | 共享包及内核构建通过。 |
| `pnpm --filter @scholoom/library build`、`pnpm --filter @scholoom/harness build`、`pnpm --filter @scholoom/kernel build` | 最后相关源码更新后构建通过。 |
| `pnpm --filter @scholoom/desktop typecheck`、`pnpm --filter @scholoom/desktop build` | 类型及实际生产构建通过。 |
| `pnpm exec tsc --noEmit -p tsconfig.tools.json` | 包含新测试和配置的工具类型检查通过。 |
| `node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/library-trash.spec.ts tests/kernel/library-trash-rpc.spec.ts tests/kernel/literature-integration.spec.ts` | 最终9项通过：迟到字节拒绝、空附件返回复查、混合请求抹除与幂等、重新摄取身份、恢复冲突、外链原文件、备份托管字节、清理中断／副本接续、可信RPC身份及执行授权。 |
| 同配置加跑 `library-record-migration`、`library-records`、`library-organization`、`literature-catalog`、`literature-attachments` | 前轮38项中37项通过；模型执行用例的5秒默认等待失败，诊断及修正后已在上行9项中通过。未声称整仓kernel suite通过。 |
| `node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-trash/playwright.config.ts` | 最终浏览器／Electron 2项通过：附件取消确认后外部回收恢复，再次确认使用新修订；题录回收、可见可信历史、恢复原身份，并保留单独回收的附件。静态产品服务使用独占6391端口，teardown收尾。 |
| 截图检查 | 已实际查看 `test-results/trash-ui/...ui-browser/library-trash-deleted.png` 与 `...ui-electron/library-trash-restored.png`，核对真实页面、操作、历史及恢复条目；内部ID和协议字段未呈现在普通页面。 |
| `pnpm check:architecture` | 14模块、307文件，0 findings／granted exceptions。 |
| 对全部新增／修改的TS、TSX、JSON、JS运行Biome，及 `git diff --check` | 25个相关文件无错误，diff检查通过。源快照作为第三方内容从Biome范围排除，不改写其格式。 |
| `pnpm lint` | 未通过：排除本次已修复项后仍有18个既有错误，位于未修改的 report-system 构建脚本及 report-async-dom、report-node-runtime、report-program、report-worker-dom、report-control 夹具；包括格式、导入排序及有意属性自赋值。未扩大本变更修复这些文件。 |
| `openspec validate add-library-trash-and-recovery` | 通过。 |

截图和trace属于可再生成验证工件，不作为产品实现。临时诊断测试已从工作区移除，最终静态UI配置归入 tests/fixtures/library-trash；首次用户提供的时间戳进度文件保持原样。

## 审查与问题处理

由独立代理只读审查数据保护、异步读取、幂等及组织撤销。发现并修复：删除后的批次／原请求正文残留；组织差异抹除时保留参与身份以阻止缺失对象的整组撤销；题录清理附件时修订保持递增；空附件页返回前漏查父对象；原文件批次查询被父对象删除提前阻断。最终静态复核无新增交付阻塞。相关回归检查的是稳定状态和数据保护，未锁定提示全文或内部调用顺序。

既有执行授权集成用例最初在5秒内仍为 queued／running。隔离运行确认最终工具授权和模型请求数正确，Playwright全路径约18秒；将三个进程执行等待统一为15秒，保留完成／失败和请求数断言，最终该用例17.7秒通过。未将科研整体耗时当作性能验收阈值。

## 限制与后续

本变更已完成任务清单并按用户要求归档；完整下一阶段计划仍在执行。永久删除不承诺SQLite页、WAL或历史备份的安全擦除；既有备份可能含原内容。仅验证当前Linux浏览器与Electron，未做其他平台分发验收、整仓kernel suite或高并发压力测试。回收草稿保存在同配置、同库、同对象作用域，存储损坏会报告并保留现场，不自动重放未知操作。

后续按原批准计划处理库笔记／合并、格式与引用、在线摄取及持久Digest，以及交互报告整合；文献分析图的转换、产品接入及独立CLI实跑见[转换交付](../2026-11-04-convert-literature-analysis-to-graph/delivery.md)，不以本变更代替其验收。
