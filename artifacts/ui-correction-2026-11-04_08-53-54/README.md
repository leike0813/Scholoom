# UI 方向修正的验证证据

2026-11-04 的实际产品界面、定向验证和审查依据。合成项目、题录、库、配置和模型响应均与用户数据隔离；内部仍经过真实工作台、client、kernel 与受管 worker。

交付范围、失败处理及未验事项见 [delivery](../../openspec/changes/archive/2026-11-04-establish-ui-design-baseline/delivery.md)。上一轮保留 Graph 配置表单的截图不作为本轮产品验收依据。

## 最终画面

| 画面 | 内容 |
| --- | --- |
| [文献浅色](library-light.png)、[深色](library-dark.png) | 列表与默认类型化题录编辑 |
| [窄窗口](library-narrow-dark.png)、[折叠左区](library-narrow-collapsed-dark.png) | 960×800 的实际工作台 |
| [文献管理](library-management-dark.png) | 管理展开与新建题录 |
| [任务浅色](task-light.png)、[深色](task-dark.png)、[窄窗口](task-narrow-dark.png) | 正常摘要只呈现任务，不重复 UUID 文件名或文件格式提示 |
| [程序运行](program-dark.png) | 参数独立编辑，无原始请求配置 |
| [Browser 科研等待](final-browser-synthesis-conversation-waiting.png)、[完成](final-browser-synthesis-completed.png) | 自然对话启动生产综合流程，等待补充与实际成果 |
| [Electron 科研等待](final-electron-synthesis-conversation-waiting.png)、[完成](final-electron-synthesis-completed.png) | 真实 Electron 下的同一路径 |

以 `final-*` 为科研对话的最终画面；`browser-synthesis-*` 是复验中的中间截图。文献、任务、程序图由最终页面调整后的视觉用例重采。外部受控模型的输出不是科研质量 oracle，截图也不表示用户已认可体验。

## 验证结果与日志

[verification-summary.json](verification-summary.json) 按文件、用例名、宿主采用最后结果合并：**60 passed、2 skipped、0 unresolved failures**。两项跳过是两端同一 Zotero／BBT 原包集成，需要本机未提供的 `SCHOOLOOM_BBT_XPI`；未安装该外部依赖。

- [Browser 初轮](ui-browser-before-repairs.log)、[Electron 初轮](ui-electron-before-repairs.log)：各 26 通过、4 失败、1 跳过。
- [修订后 12 项](ui-repaired-paths.log)：失败用例及任务、程序、科研代表复验全部通过。
- [最终 6 项双宿主](ui-workflows-final.log)：准备阶段守卫、成果提示和可访问名调整后的注释附加、生产综合与校准流程。
- [最终 12 项内核](kernel-final.log)：五个科研对话场景、三种交接监督和四个投影／成果场景。
- [此前 48 项科研回归](kernel-workflows.log)、[14 项历史与对话](kernel-history-and-conversation.log)：存在重复，不相加为总数。
- [准备期间新指令的红测](kernel-new-instruction-during-preparation-before-fix.log)：修复前旧流程实际产生了报告；最终内核日志包含修复后的绿测。
- [首轮中断 UI](ui-first-interrupted.log)、[交接测试首版装配失败](kernel-handoff-fixture-first.log)：保留失败证据，原因见 delivery。
- [desktop 构建](desktop-final-build.log)、[host 构建](host-final-build.log)、[desktop 类型](desktop-typecheck.log)、[tools 类型](tools-typecheck.log)、[Biome](biome-final.log)、[架构](architecture-final.log)、[OpenSpec](openspec-final.log)、[画面采集](visual-final.log)。

普通 UI 回归与最终代表复验分轮进行，没有声称 60 项都在最后一轮重新执行。两个宿主共用产品组件和事件路径，Electron 使用独立实际 profile。仅外部模型响应受控，没有替换业务 Graph、领域持久化或 worker。

## 运行与审查边界

临时配置副本为 `browser.config.mts`、`electron.config.mts`、`repair.config.mts`、`workflow-final.config.mts`、`visual.config.mts`；其原运行根及视觉脚本位于 `/home/joshua/.cache/scholoom-ui-correction-XdMb40/`，保留作调查依据。静态服务复用 `tests/fixtures/report-product/server.mjs`，没有启动日常开发服务器；端口分别为 6381、6383、6382。构建完成后固定产物，再运行对应场景。

Kierkegaard（visual_reader，MiniMax M3.1 Flash）检查四张代表图并复核重采结果：正常任务／程序摘要中的 UUID 路径及 glob 已撤，未见 basis、Graph 配置或原始请求 JSON，未见新增控件重叠。Cicero 独立复核交接、取消、上下文和准备阶段竞态修复，限定范围无剩余确证 P1／P2；主线亲看最终 Browser 等待画面。

收尾核查三个端口无监听，未发现本轮配置对应的存活测试、内核或 Electron。真实模型科研效果、外部 Zotero 原包、三平台分发及全产品视觉校准不在本次通过范围。
