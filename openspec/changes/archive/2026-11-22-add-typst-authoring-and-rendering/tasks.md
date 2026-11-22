# 执行任务

```mermaid
flowchart TD
  p11["1.1 协议"] --> p12["1.2 World"]
  p12 --> p13["1.3 有界执行"]
  p11 --> tw1["2.1 包获取"]
  tw1 --> tw2["2.2 包边界测试"]
  p12 --> rt1["3.1 快照与 Quarto"]
  p11 --> rt1
  tw1 --> rt1
  rt1 --> rt2["3.2 引擎历史"]
  rt2 --> rt3["3.3 平台 gate"]
  p12 --> host1["4.1 宿主打包"]
  host1 --> linux["4.2 Linux 目录包验收"]
  host1 --> windows["4.3 Windows 目录包验收"]
  p11 --> ui1["5.1 同稿布局"]
  rt2 --> ui2["5.2 引擎选项"]
  tw2 --> ui3["5.3 状态与获取"]
  rt3 --> ui3
  p13 --> integ["6.1 整体接线"]
  ui1 --> integ
  ui2 --> integ
  ui3 --> integ
  integ --> docs["6.2 文档与检查"]
  integ --> delivery["6.4 delivery"]
  docs --> review["6.3 独立审查"]
```

## 1. 协议与 Typst 编译器

- [x] 1.1 在 packages/protocol/src/editor.ts 增加可选 pdfEngine，取值仅 latex 或 typst；在 job、output、lastSuccess、compiler evidence 中保存实际引擎，补齐 Typst 工具与精确包获取契约。交付：生成后的类型与 schema 可供 editor、client 与 UI 共用。完成依据：协议测试核对省略/非法值、同 operationId 冲突，以及无 pdfEngine 的旧记录仍可解析；无独立 quarto 值。
- [x] 1.2 完成 packages/editor/native/typst 的固定 0.14.2 worker：从 global 与 std 移除 plugin，只按逻辑身份读取快照、授权依赖、批准包和受管字体索引；World 不调用 PackageStorage，也不读取稿件给出的宿主路径。字体由受管程序登记 Typst 上游内置及内核工作机系统字体，并按索引惰性加载。交付：可解析多文件、图片、书目及公式的 PDF。完成依据：固定输入 worker 测试、plugin 拒绝用例、跨目录访问拒绝用例，以及内置字体与工作机字体按登记索引加载的定向用例通过。
- [x] 1.3 为 worker 增加文件、包、输入、时间、输出上限，返回结构化缺项和超限状态；取消及停止 unknown 继续由宿主既有进程归属和停止机制处理，不新增 worker 回执或能力要求。交付：资源耗尽时不发布截断 PDF。完成依据：cargo fmt --check、cargo test 及伪造超限的定向用例通过，取消与 unknown 沿用宿主既有进程用例。

## 2. 精确 Universe 包获取

- [x] 2.1 在 editor 增加 project-private 包缓存和显式 editor.acquireTypstPackage：只处理精确 name／version，限制传输与解压规模，拒绝越界归档路径，核对 manifest 与入口后原子发布。交付：用户确认的 showybox 2.0.4 可进入批准缓存，失败不留下可见半包。完成依据：操作授权、重复获取和失败恢复测试通过。
- [x] 2.2 证明普通预览和编译不联网：编译缺包只返回 missingPackages，传递依赖逐个报告，获取请求不启动排版，排版请求也不触发下载。交付：断网固定夹具的缺包、获批后编译和失败诊断。完成依据：无自动网络调用、原缓存保持及 job 不被获取操作改写的测试通过。可与 3.1 并行，整合点在 runtime。

## 3. 快照、运行时与历史

- [x] 3.1 扩展 packages/editor/src/resources.ts 与 runtime 的任务私有快照，保留 Typst／QMD 相对模板、include、图片、多文件正文和书目；QMD 两种 PDF 都经 Quarto，typst 路径保留同名 .typ 中间稿供受控 worker 使用。交付：完整排版只读取已保存输入。完成依据：多文件、书目、资源变化与缺少越界依赖的编辑器和内核用例通过。
- [x] 3.2 按 pdf（默认／latex）与 pdf-typst 隔离队列、latest、lastSuccess、幂等依据和历史；job／output 保存实际引擎，UI 仅在同文件的预览与导出间共享当前选项。交付：同一 QMD 两种引擎可并存，旧 pdf 与缺少 pdfEngine 的记录可直接读取。完成依据：双引擎并发、迟到结果、旧记录、重启后历史及 operationId 冲突测试通过；不执行迁移，不写跨进程偏好。
- [x] 3.3 在任务受理和创建 worker 前核对 managedExecution 与固定 Typst 程序；字体由受管程序登记上游内置及内核工作机系统字体并按索引惰性加载。当前 macOS 返回 unavailable，保留源码、草稿、查询与旧成果。交付：不可用原因不进入容量等待且不回退无隔离执行。完成依据：manual／editor 集成用例区分平台不可用、程序缺失和 plugin 拒绝；字体登记覆盖内置与工作机字体。

## 4. 宿主分发与目标平台验收

- [x] 4.1 通过固定构建脚本与宿主私有登记分发 Typst 二进制、上游内置字体和编辑器资源；apps/desktop/package-runtime.mjs 从实际包路径解包，运行时采用登记版本。受管程序同时登记上游内置及内核工作机系统字体，消费端按索引惰性加载，稿件不得提供宿主路径。交付：目录包不依赖开发机 PATH；内置字体随包，工作机系统字体经登记可读。完成依据：构建可重复，应用入口读取实际登记的工具与字体，直跑目录包不要求签名或安装。
- [x] 4.2 在真实 Linux 目标环境直接运行本轮目录包，以断网条件使用包内固定 Typst 程序运行原生多文件 Typst、QMD latex、QMD typst、本地批准包、中文、书目、取消与导出。交付：记录操作系统、目录包标识、工具版本、样本和可读取产物。完成依据：上述排版入口通过；不要求签名、安装器或该系统全部产品链路，受控开发环境实跑不计完成。
- [x] 4.3 在真实 Windows 目标环境直接运行同一轮目录包，重复 4.2 的排版入口、字体、无网络、进程停止与显式导出检查。交付：Windows 目录包运行证据。完成依据：上述检查通过并记录版本与样本；不要求签名、安装器或该系统全部产品链路。实跑见 [Windows 目录包验收](delivery.md#windows-目录包验收)。

## 5. 双宿主工作台

- [x] 5.1 在 language.ts 将 .typ 映射为 Typst，并在 RenderPane／ResourceView 的同一文件视图中提供源码与 PDF 并排预览，复用现有 PDF 阅读器、导出和可访问名。交付：文件身份与草稿不变，窄宽度沿用既有分割行为。完成依据：Chromium 与真实 Electron 的 writing-editor、file-workbench 定向用例通过。
- [x] 5.2 为 QMD PDF 提供 latex／typst 选项并传给预览及导出；选择只存于当前文件视图，切换引擎读取各自历史，不提供 quarto 选项且不持久化偏好。交付：同一视图预览与导出使用同一引擎。完成依据：两种引擎交替、导出目标、重新打开与迟到结果的双宿主用例通过。
- [x] 5.3 在工作台呈现 missingPackages 精确坐标及获取入口，成功后仅对同稿重新发起本地编译；分别呈现既有 PDF、macOS unavailable、程序缺失、plugin 拒绝，以及宿主机既有的取消和 unknown 状态。交付：失败保留编辑上下文与旧结果。完成依据：缺包成功、缺包失败、传递依赖、旧 PDF 和平台不可用的双宿主用例通过；取消与 unknown 以宿主既有 job 状态和进程归属为准。

## 6. 整合、审查与交付

- [x] 6.1 从实际产品入口完成真实内部接线：保存后同稿并排、QMD 双引擎、精准缺包、离线批准包、旧 PDF、失败恢复、取消和显式导出；另跑协议、editor、kernel、双宿主及固定 worker 检查。交付：失败或未运行检查逐项记录。完成依据：相关命令与用户路径均有实际结果，不以文件存在或类型检查代替。
- [x] 6.2 更新 architecture、development、UI design 和 PRD 中已变化的引擎 key、Quarto 双路径、包获取、平台边界与验证入口；复用现有测试，仅补覆盖稳定行为缺口的最小用例。交付：事实源与实现一致。完成依据：文档引用、测试名和实际命令可执行。
- [x] 6.3 对包获取、快照越界、plugin 拒绝、旧历史兼容、双引擎隔离及进程停止进行独立审查，核对规格、代码与实际结果。交付：问题处理记录及剩余风险。完成依据：阻止交付的问题已修复并复验。
- [x] 6.4 在实现或中途交接后读取 delivery 指引，创建或更新同一 delivery，记录实现成果、必要验证、审查及 Linux／Windows 目录包验收的实际状态；尚未执行的平台检查记为待验。任务复选框始终反映实际状态。规划阶段保持本项未完成，且不创建 delivery.md。

## 续做入口

先运行 openspec instructions apply --change add-typst-authoring-and-rendering --json，从 1.1 开始。协议、编译器和包路径可在共享接口 settled 后并行；运行时必须先协调当前工作树中相应文件的所有者，避免覆盖并行修改。Linux／Windows 目录包验收不能由受控开发机替代；签名与安装器不属于本轮。
