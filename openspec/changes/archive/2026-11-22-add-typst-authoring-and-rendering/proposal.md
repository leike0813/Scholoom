# 变更提议

## Why

HEAD 的排版入口只按输出格式受理请求，QMD PDF 沿 Quarto 加 LaTeX 生成，.typ 只是普通文本。用户需要直接编辑原生 Typst 多文件工程，并让 QMD PDF 在当前文件里选择 LaTeX 或 Typst 实际排版引擎。选择只在预览与导出之间共享，不需要跨进程保存偏好。完整 PDF 必须基于已保存稿件，并在源码旁显示与当前输入对应的结果。

离线排版只能读取授权项目材料、受管字体索引和人工获准的同版本 Typst Universe 包，普通预览不得联网、隐式下载或执行 Wasm 插件。默认 PDF 历史继续使用 pdf key，Typst 使用 pdf-typst；job／output 记录实际引擎证据，不迁移既有记录。

## What Changes

- 在编辑协议中增加可选 pdfEngine，取值仅为 latex 或 typst；render job、output、missingPackages 和编译器证据随请求与历史保存。
- 原生 .typ 主稿沿受控 Typst World 编译；QMD 的两种 PDF 都经过 Quarto，latex 交由 Quarto 的 LaTeX 路径，typst 由 Quarto 生成中间稿后交给同一受控 Typst 路径。
- 以任务私有快照保留 QMD／Typst 的相对路径、模板、include、图片、多文件和书目，离线编译只接收授权材料、受管字体索引与已批准包；字体由受管程序登记上游内置及内核工作机系统字体，按索引惰性加载，稿件不能给出宿主路径。
- 增加人工显式获取精确版本 Universe 包的操作，普通预览及编译不自动获取；缺失依赖只给出坐标和诊断。
- 以 pdf（LaTeX）和 pdf-typst 隔离队列、latest、lastSuccess 与历史，同一 operationId 的请求依据保持幂等。
- 在现有文件页面提供 Typst 源码与已保存 PDF 的并排预览，并在同一文件视图的预览和导出间共享 QMD 的 latex／typst 选择。
- 当前 macOS 在创建排版 worker 前返回 unavailable；Linux、Windows 的功能验收在真实目标环境直接运行目录包，签名、安装器及全部产品链路不在本轮范围。

本变更不持久化跨进程引擎偏好，不改变默认 PDF 的 pdf key，不迁移既有记录，也不新增在线排版服务、自动包升级或自定义 Graph。

## 完成判据

- 原生 Typst 主稿可编辑，在保存后于同一文件页面并排查看对应 PDF；未保存草稿保持可见且不会冒充已保存输入。
- QMD PDF 可在 latex 与 typst 间选择，二者实际排版路径不同并分别落到 pdf 与 pdf-typst；预览和导出共享当前文件内的选择。
- 旧 PDF 及缺少引擎字段的历史仍可读取，默认 PDF 不被 Typst 成功结果覆盖；job／output 可核查实际引擎及输入依据。
- 缺少包、固定程序或遇到 plugin 时返回结构化诊断并保留草稿与旧成功结果；普通编译不联网，已批准输入可离线工作。
- 当前 macOS 在创建 worker 前返回 unavailable。Linux 与 Windows 以真实目标环境的目录包运行验证本轮排版功能；受控 Linux 实跑不能替代该验收，签名与安装器不作要求。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- manuscript-rendering：补充原生 Typst、QMD 双引擎、离线输入、显式包获取、引擎历史和兼容读取。
- workspace-editor：补充 Typst 源码身份、草稿与已保存 PDF 的关系、保存后刷新及失败恢复。
- ui-workbench-shell：补充同页源码／PDF、QMD 引擎选项、缺包获取、旧 PDF 和不可用状态。

## 决策与授权依据

- 用户 2026-11-22 的指令及后续纠正确认了 pdfEngine 仅含 latex／typst、QMD 两者均经 Quarto、无跨进程偏好、默认 pdf／Typst pdf-typst、无迁移、受管字体索引及目标平台目录包验收边界。
- 本次规划修订仅修改 openspec/changes/add-typst-authoring-and-rendering/；现有文件用 apply_patch，不提交、不切分支，也不覆盖并行工作者的改动。后续实现或交接按 tasks 6.4 创建或更新 delivery.md。
- 技术依据引自[平台决议](../../../.scratch/runtime-architecture/issues/02-platform-access.md)、[内部接口决议](../../../.scratch/runtime-architecture/issues/06-internal-interfaces-and-ipc.md)、[进程决议](../../../.scratch/runtime-architecture/issues/03-session-execution-processes.md)及[开发说明](../../../docs/development.md#科研写作与排版)。
- 调查以 git show HEAD:path 为准；上游版本、World、自动下载、plugin 和 Quarto 中间稿依据见 investigation.md。
