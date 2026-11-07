# 实际交付与交接

## 当前状态与成果

2026-11-07，用户明确“实施”，沿本 change 已批准范围在主工作区执行，基线 `5c7809b`。本轮既定Linux范围已完成：附件名称、用途及同库移父的共同操作、独立信息修订、v10→v11迁移、原请求回执和原格式依据，以及既有附件列表编辑；未提交或归档。任务进度以 [tasks](tasks.md) 为准。

已核对 [design](design.md) 的变更总览及调用序列：人工与 Agent 共用库权威，编辑不创建材料，格式读取依赖 originalName。阅读历史及分析 provenance 保持形成时来源，新阅读记录在提交时取当前父项。全文派生分组与当前归属同事务更正，在途发布重新核当前归属。共同资源视图及图片 MIME 也使用原格式依据。

对应proposal完成判据：三字段原子保存与碰撞拒绝由领域用例核对；材料、旧引用、阅读历史及分析保护由资源／生命周期／分析用例核对；稳定回执由真实RPC丢响应及重启验证；产品入口、草稿、授权、分页及新归组由下列双宿主路径核对。缺失外链可整理但仍报告不可读，独立恢复不能认领旧请求。实现没有依赖变更、物理文件改名或新材料身份。

## 实际验证

证据根目录为 `/home/joshua/.cache/scholoom-attachment-details-20261107/`。使用现有 Node、TypeScript、Playwright、Chromium及 Electron 44.5.1，未安装依赖。内核、库、项目、模型替身和临时文件均隔离；产品使用固定构建与静态服务，未启动开发服务器或使用用户库。

| 范围 | 证据 | 实际结果 |
| --- | --- | --- |
| 摄取及信息更正先红后绿 | `red-import.log`、`green-import.log`、`red-edit.log`、`green-edit.log` | 原缺字段／操作的失败保留，实施后通过 |
| 附件、迁移、更正 | `core-first.log`、`core-second.log` | 15/15及7/7通过，含回收对象迁移、修订、原子冲突、回执及独立恢复 |
| 资源与分析历史 | `resources-first.log` | 26/26通过，含原格式实际正文、移父只读状态及新接纳父项保护 |
| 阅读、移父、回收、全文 | `lifecycle-third.log`、`protection-second.log` | 2/2及14/14通过，含旧父项永久清理、当前归组及旧分页拒绝 |
| 周边回归 | `regressions.log`、`migration-final.log` | 首轮38通过、1失败；旧v9夹具误混入0010迁移，按前9项修正后定向1/1通过 |
| 真实RPC、重启、丢响应及Agent | `rpc-worker.log`、`rpc-final.log`、`agent-final.log` | 真实RPC重启及丢响应先通过2项；RPC／领域／tab组合11通过、1个Agent预期失败，修正后Agent定向1/1通过，三个RPC场景均已通过。模型仅受控HTTP替身 |
| 原格式四类取用 | `formats-final.log` | PDF、EPUB、HTML、文本改显示后缀后，原格式、原字节、实际正文1/1综合用例通过 |
| Browser／真实Electron | `ui-fourth.log`、`ui-sixth.log`、`ui-seventh.log`及对应输出目录 | 分组覆盖最终10个宿主场景：第四轮8/8；第六轮补充／复验4/4；第七轮扩全文路径2/2。原摄取／下载／重定位、编辑移父、未知刷新、冲突／真实撤权、27目标25+2分页、切行迟到及键盘焦点均通过；已经准备的正文更正后按新名称及新父项从产品全文命中打开原HTML |
| 构建及静态检查 | `build-desktop-third.log`、`types-desktop-last.log`、`types-tools-last.log`、`biome-final.log`、`architecture-final.log`、`openspec-final.log` | 相关包、desktop和tools类型及固定desktop构建通过；34个变更代码／配置文件只读Biome 0错误，9个既有harness非空断言警告；架构14模块342文件0 findings；严格OpenSpec及git diff --check通过 |
| 自有执行收尾 | `lifecycle-final.json` | 7轮隔离UI配置均经inspectKernel只读核为stopped，/proc核无携带本轮缓存路径的存活自有执行；真实Electron fixture等待自有应用退出，开发内核随owner释放。未停止其它实例 |

实际命令入口：

```sh
node node_modules/typescript/bin/tsc -p packages/protocol/tsconfig.json
node node_modules/typescript/bin/tsc -p packages/library/tsconfig.json
node node_modules/typescript/bin/tsc -p packages/editor/tsconfig.json
node node_modules/typescript/bin/tsc -p packages/harness/tsconfig.json
node node_modules/typescript/bin/tsc -p apps/kernel/tsconfig.json
node node_modules/typescript/bin/tsc --noEmit -p apps/desktop/tsconfig.json
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.tools.json
node scripts/check-architecture.ts
openspec validate edit-library-attachment-details --strict --no-interactive
git diff --check
```

内核tsc后按已有package build复制storage/migrations及architecture.json到dist。desktop固定构建在`apps/desktop`目录执行`node ../../node_modules/electron-vite/bin/electron-vite.js build`；相关包、构建和类型输出分别保留在本证据根目录的build／types日志中。

内核测试使用`node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts`，按表中附件、迁移、阅读、资源、回收、分析、全文及RPC文件分组／grep运行，输出保留至表中同名目录。Biome使用`node node_modules/@biomejs/biome/bin/biome check`后接Git变更及新增的ts／tsx／json清单，未使用write模式。

第四轮UI完整运行`attachments.spec.ts`；第六轮grep为`人工更正附件名称|附件更正冲突`，第七轮grep为`人工更正附件名称`，共同命令为`node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-attachment-details/playwright.config.ts`。通过`SCHOOLOOM_UI_DATA_DIR`、`SCHOOLOOM_UI_TMPDIR`、`SCHOOLOOM_UI_OUTPUT_DIR`指定本缓存根内独立轮次目录，`DISPLAY=:99`；第四／六／七轮端口分别为6397／6399／6400，均为静态server，结束后已退出。生成的格式化候选、失败日志及隔离输出保留为调查依据，未成为生产依赖。

视觉辅助查看第四轮6张及第六轮补拍8张，主线抽看窄窗字段并结合真实交互核对。名称、用途、目标和保存按钮可通过详情内滚动到达；长单行输入值在输入框内水平滚动，保存前摘要显示完整值。960宽采用既有“折叠左区”模式，之后真实“展开左区”通过。展开三栏时默认宽度总和会横向裁切、公共禁用控件低对比属于既有布局／样式边界，未借本片修改全工作台样式。图片辅助对中区“表格列设置浮层”的推断经主线实图核对只是原有表格配置区域及滚动，不作为新增附件缺陷。

UI未知场景在发送前截留后返回 outcomeUnknown，只验草稿与原请求保留、notFound只读核查且无盲重发；不把它解释为已提交。已提交后丢响应由真实WebSocket RPC单独验证。旧未知／失败日志保留，不以最近通过覆盖历史。

## 审查与问题处理

独立只读审查覆盖迁移、材料与信息修订、历史来源、稳定回执、权限、清理及UI迟到结果；主线复核并修正：

- 新更正 changes 为对象，旧共享清理把它作为数组遍历导致 malformed JSON。共享查询先核 JSON 类型；真实旧父项永久删除复验通过。
- 全文 fragments.groupKey 为派生存储，单改附件sourceId不足。更正时同步派生归组，在途发布取当前父项，既有材料正文与basis继续复用。
- UI旧实例迟到结果须读取最新持久草稿，只合并同原请求状态，保后续正文；unchanged成功先广播解除pending再清草稿。
- 共同资源tab、格式视图和图片MIME不能仍依赖显示后缀；补齐原格式依据传递。
- RPC首轮Agent因仅tsc后未复制架构产物被拒；按已有构建流程同步架构文件后通过。撤send预期误用complete，改按实际错误状态error断言后通过。
- UI前两轮因管理区展开挤占题录列表导致点击遮挡；夹具经产品按钮关闭整个管理区。第三轮新4项仍失败，分别为反馈查错所在区域及发送前截留的调用数误断言；修夹具后第四轮完整8项通过，无force click或产品CSS放宽。
- 第五轮补验2项均在已完成冲突／撤权／分页后，因把普通题名当heading查找而失败；改用已有“文献选择概况”状态，第六轮补验及编辑组合4/4通过。补拍字段上下两段，避免只凭保存按钮截图宣称全部可见；第七轮进一步从实际全文入口验新名称／归组及原格式2/2通过。

## 未完成事项与下一步

本change既定实施、必要验证、独立审查修复及文档校准均已完成。开发说明已记录v11、共同操作、历史保护、诊断及运行入口，两份计划校准当前成果；上一轮检索到综合的开发说明链接已修为真实归档路径。保留用户原未跟踪进度工件。后续提交或归档须沿用户明确指令，不因tasks全部完成自动执行。

本轮不覆盖Windows／macOS、真实模型科研质量、干净安装、分发包或已有许可缺项；不关闭整个C／F批。独立附件、合并、批量整理及公开分发继续按原计划另行推进。
