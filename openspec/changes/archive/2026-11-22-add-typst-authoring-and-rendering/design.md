# 实现设计

## 变更总览

```mermaid
flowchart LR
  ui["同一文件视图"] -->|"format + 可选 pdfEngine"| protocol["editor DTO / operations"]
  protocol --> runtime["EditorRuntime"]
  runtime --> gate{"宿主受管能力"}
  gate -->|"macOS / 缺项"| unavailable["worker 前 unavailable"]
  gate -->|"可用"| snapshot["resources 私有快照"]
  snapshot --> quarto["Quarto"]
  quarto -->|"latex"| latex["LaTeX 实际排版"]
  quarto -->|"typst"| intermediate["任务私有 .typ 中间稿"]
  snapshot --> native["原生 .typ 主稿"]
  native --> world["固定 Typst World"]
  intermediate --> world
  packages["项目批准包"] --> world
  fonts["受管字体索引（上游内置＋内核工作机字体）"] --> world
  latex --> records["pdf 历史"]
  world --> typstRecords["pdf-typst 历史"]
  records --> ui
  typstRecords --> ui
  acquire["editor.acquireTypstPackage"] --> packages
```

## 方案与接口

### 协议与身份

packages/protocol/src/editor.ts 是请求、job、output 与 compiler evidence 的唯一 schema 源。pdfEngine SHALL 保持可选，只允许 latex 与 typst；renderJob／renderOutput 增加同一可选证据。没有 pdfEngine 的旧记录保持可读。协议不增加四选一的 PDF 引擎，也不增加跨进程偏好资源。

运行时的有效输出 kind 只增加 Typst 分支：

| 请求 | 有效引擎 | 历史 key |
| --- | --- | --- |
| QMD／Markdown PDF，省略或 latex | latex，经 Quarto＋LaTeX | pdf |
| QMD／Markdown PDF，typst | typst，经 Quarto 中间稿＋Typst | pdf-typst |
| .tex PDF | latex | pdf |
| .typ PDF | typst | pdf-typst |
| HTML／DOCX | 无 | 原 format key |

job、output 与 lastSuccess 保存实际 pdfEngine、compilerVersion、quartoVersion 及涉及的包。队列、latest、lastSuccess 和幂等比较使用 project + stable file identity + kind；同 operationId 对不同文件、format 或 engine 返回 invalidRequest。读取旧 pdf 记录只核对已有字段，不执行迁移或重写。

### 快照、Quarto 与 Typst World

复用 packages/editor/src/resources.ts 的保存输入快照和依赖收集。start 前解析主稿及实际引用，复制模板、include、图片、多文件正文和书目，保留项目相对路径；每个依赖记录路径与 basis，最终 job 使用同一快照。项目根目录和用户目录不进入 World。

QMD 的两种 PDF 都先调用固定 Quarto。latex 走 Quarto 的 LaTeX 实际排版；typst 只让 Quarto 生成 .typ 中间稿，然后交给 Scholoom 的固定 Typst worker。中间稿与生成日志留在任务私有目录，避免 Quarto 清理同名 .typ 后丢失诊断。

packages/editor/src/typst-render.ts 负责合并 missingPackages／missingPaths 并调用私有编译入口。packages/editor/native/typst 建立受限 World，文件 identity 只映射快照、已授权依赖、批准包和受管字体索引；World 不调用 PackageStorage，不读取任意路径或稿件给出的宿主字体路径。字体由受管程序登记 Typst 上游内置及内核工作机系统字体，World 按索引惰性加载。Library 建立时从 global 和 std 移除 plugin。文件数、包数、输入大小、执行时间与输出沿宿主现有有界执行机制；取消和 unknown 沿用宿主既有进程归属及停止机制。

### 显式包获取

editor.acquireTypstPackage 是独立写入操作，参数为 projectId、精确 name 与 version。运行时只访问项目私有缓存，人工调用需具有相应项目写入授权。获取限制传输、解压文件数与总字节，拒绝绝对路径、父目录穿越和超出范围的 manifest／entrypoint，成功后在完整暂存结果上原子发布。获取不启动编译，也不改写 job；后续同稿请求只读取已批准目录。传递依赖逐个报告并等待确认。

### 工作台与宿主

RenderPane 保留现有资源身份、PDF 预览、自动刷新和导出保护，移除 PDF 必须独占 render 模式的结构限制。.typ 与 QMD 选择 PDF 时在现有文件视图内使用分割预览。QMD 的 latex／typst 选项是当前文件视图状态，预览与导出读取同一值；关闭或重启视图不恢复该偏好。旧结果按实际引擎证据或“既有 PDF”标签呈现。

宿主固定 Typst 二进制和上游内置字体，构建脚本把实际文件解包到既有私有 editor 目录。受管程序登记上游内置及内核工作机系统字体，消费端按索引惰性加载；稿件不能提供宿主路径。执行入口在创建 worker 前核对 managedExecution 与固定程序；当前 macOS 返回 unavailable。Linux／Windows 不依据本机是否存在 typst 动态改用系统工具。

## 文件变化

| 文件 | 变化 |
| --- | --- |
| packages/protocol/src/editor.ts | 增加可选 pdfEngine、引擎证据、包操作与 Typst 工具能力；生成对应契约。 |
| packages/editor/src/runtime.ts | 解析引擎、隔离 pdf／pdf-typst 队列与历史、绑定快照、缺项回执和包获取。 |
| packages/editor/src/resources.ts | 扩展 Typst／QMD 私有快照；保留 Quarto 中间稿及依赖依据。 |
| packages/editor/src/typst-render.ts、typst-packages.ts | 新增受控编译适配、缺项协商和精确包获取。 |
| packages/editor/native/typst/、build-typst.mjs、package.json | 固定依赖、构建并分发实际 Typst worker，打包上游内置字体和所需资源；工作机系统字体经受管登记与索引加载。 |
| apps/kernel/src/manual.ts、apps/desktop/package-runtime.mjs | 登记并解包固定工具，保持人工排版授权和平台 gate。 |
| apps/desktop/src/renderer/src/workbench/editor/RenderPane.tsx、language.ts、tab-state.ts、ResourceView.tsx、Workbench.tsx | 同稿分割预览、Typst 语言、QMD 引擎局部状态及状态呈现。 |
| tests/kernel/editor*.spec.ts、tests/ui/writing-editor*.spec.ts、file-workbench.spec.ts | 覆盖协议、快照、离线、历史、双引擎与双宿主交互。 |
| docs/architecture.md、docs/development.md、docs/ui-design/README.md、docs/prd/workbench.md | 同步实际入口、引擎键、平台边界和设计基线。 |

## 关键时序

```mermaid
sequenceDiagram
  actor U as 用户
  participant V as 同一文件视图
  participant E as EditorRuntime
  participant R as 私有快照
  participant Q as Quarto
  participant W as Typst World
  participant S as 历史记录
  U->>V: 保存并请求 PDF
  V->>E: editor.render(format, pdfEngine)
  E->>E: 平台 gate 与操作身份核对
  E->>R: 从已保存输入建立快照
  alt QMD latex
    E->>Q: 固定 Quarto PDF
    Q-->>E: PDF 或诊断
  else QMD typst
    E->>Q: 生成 .typ 中间稿
    Q-->>E: 保留中间稿
    E->>W: 编译快照与中间稿
  else 原生 .typ
    E->>W: 编译快照主稿
  end
  alt 缺少批准包或字体
    W-->>E: 精确缺项
    E->>S: 保存 failed job 与 lastSuccess
    E-->>V: 坐标、诊断及获取入口
  else 完整 PDF
    E->>S: 按 pdf 或 pdf-typst 发布 job／output
    E-->>V: 对应引擎结果
  end
```

## 验证与风险

- 协议与 editor：生成契约后运行 packages/protocol、packages/editor 的 typecheck；定向运行 editor、editor-runtime 与 editor-source 内核用例，核对双引擎 key、旧记录读取、缺项和 operationId 冲突。
- Typst worker：运行 cargo fmt --check、cargo test 与受控离线夹具，核对 plugin 拒绝、越界路径、包／文件／时间／输出上限和字体索引加载；取消与 unknown 按宿主既有进程归属验证。
- UI：运行 writing-editor、writing-editor-recovery、writing-editor-pdf、file-workbench 的浏览器与 Electron 双宿主用例，核对同稿并排、引擎共享、缺包获取和旧 PDF 标签。
- 集成：在断网条件用真实保存稿、多文件 Typst、QMD 双引擎、BibTeX／Hayagriva、图片、中文字体及本地 showybox 2.0.4 完成预览与显式导出。
- 平台验收：分别在真实 Linux 与 Windows 目标环境直接运行目录包并执行真实 Typst 编译；记录二进制、字体登记、Quarto／LaTeX／Typst 版本和结果。不要求签名、安装器或每个系统全部产品链路；当前受控 Linux 实跑只作为实现证据，不计目标系统验收。
- 兼容：pdf 默认历史不迁移；缺少 pdfEngine 的 job／output 只读兼容。新 Typst 成功只写 pdf-typst，不覆盖旧 pdf。引擎选择不跨进程保存。
- 恢复：获取失败不发布部分包；编译失败或取消不替换 lastSuccess；快照、诊断和中间稿保留到按现有归属清理。数据库不增加迁移。
