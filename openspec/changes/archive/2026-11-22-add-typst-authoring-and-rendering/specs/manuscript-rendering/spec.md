# manuscript-rendering Specification

## ADDED Requirements

### Requirement: 原生 Typst 与 QMD PDF 引擎选择

编辑调用 SHALL 以可选 pdfEngine 区分实际 PDF 排版引擎，取值仅可为 latex 或 typst。原生 .typ 主稿 SHALL 使用 typst；QMD 与 Markdown 的 PDF SHALL 接受 latex 或 typst，省略时沿用默认 PDF 行为并使用 latex；原生 .tex 只接受 latex。QMD 的两个选项 MUST 都先经过 Quarto，分别由 Quarto 的 LaTeX 路径或 Quarto 生成的 Typst 中间稿完成实际排版。完整产物 SHALL 使用已保存稿件，job、output 与 lastSuccess SHALL 记录实际引擎和输入依据。

#### Scenario: 原生 Typst 排入 PDF

- **WHEN** 用户对已保存的 .typ 主稿请求 PDF
- **THEN** 系统使用 typst 引擎，完成原生多文件排版并返回可读取 PDF 及实际输入依据

#### Scenario: 同一 QMD 选择两种 PDF 引擎

- **WHEN** 用户分别以 latex 和 typst 请求同一 QMD 的 PDF
- **THEN** 两者都经过 Quarto，并分别由 LaTeX 与 Typst 实际排版；结果记录各自引擎，不互相冒充

#### Scenario: 不支持的格式与引擎组合

- **WHEN** 调用方为 HTML／DOCX 提供 pdfEngine，或为 .tex／.typ 选择不适用的引擎
- **THEN** 请求在创建排版任务前以 invalidRequest 拒绝，既有任务和产物不受影响

### Requirement: 私有 Typst 排版快照

完整排版 SHALL 从已保存主稿建立任务私有快照，并保留项目内模板、include、图片、多文件正文及书目的相对路径。排版 World MUST 只读取该快照、经项目授权取得的依赖、已批准包和受管字体索引，不得暴露项目根目录、用户主目录或未登记文件。字体 SHALL 由受管程序登记 Typst 上游内置及内核工作机系统字体，World 按登记索引惰性加载；稿件 SHALL NOT 提供宿主字体路径。QMD typst 路径 MUST 在私有位置调用 Quarto 并保留同名 .typ 中间稿供诊断。缺失或越界依赖 SHALL 返回结构化诊断，不以另一路径的同名文件代替。

#### Scenario: 多文件 Typst 引用项目资源

- **WHEN** .typ 主稿包含相对 include、图片和书目
- **THEN** 私有快照保留相同相对结构，编译只读取已授权且被主稿实际引用的材料

#### Scenario: Quarto 生成同名 Typst 中间稿

- **WHEN** QMD 使用 typst 引擎排版
- **THEN** Quarto 在任务私有目录生成并保留中间稿，后续受控编译不读取项目工作目录

#### Scenario: 依赖越界或缺失

- **WHEN** 稿件引用快照外路径、未授权材料或不存在的依赖
- **THEN** 排版失败并报告具体依赖，保留草稿、旧成功产物及已生成诊断材料

### Requirement: 精确 Universe 包显式获取

普通排版 SHALL NOT 自动下载 Typst 包；缺失包只报告精确名称与版本坐标。用户明确确认后，系统 SHALL 通过独立获取操作取得该精确版本，限制传输、解压与文件规模，拒绝越界归档路径，核对包 manifest 与入口，并在完整校验后原子发布到项目私有批准缓存。获取与编译授权 SHALL 分开；获取后由新的本地编译请求使用包，传递依赖仍需分别获取。

```mermaid
stateDiagram-v2
  [*] --> Unknown: 编译检查
  Unknown --> Missing: 缺少精确包
  Unknown --> Available: 使用已批准缓存
  Missing --> Missing: 普通编译不联网
  Missing --> Acquiring: 用户确认获取
  Acquiring --> Available: 完整校验并发布
  Acquiring --> Missing: 获取或校验失败
  Available --> Compiling: 新的排版请求
  Available --> Missing: 发现传递依赖
  Compiling --> Completed: 发布完整产物
```

#### Scenario: 缺包不隐式下载

- **WHEN** 离线编译遇到未批准的 Universe 包
- **THEN** 返回精确名称和版本及 structured missingPackages，不发出网络请求，也不发布部分包

#### Scenario: 用户获取精确版本

- **WHEN** 用户对 showybox 2.0.4 明确发起获取
- **THEN** 只处理该名称和版本；成功后包进入项目私有批准缓存，失败时保留原缓存及诊断

#### Scenario: 获取与重新编译分离

- **WHEN** 包已成功批准但用户尚未再次请求排版
- **THEN** 已有 job 不被改写；新的同稿请求读取批准包并记录实际输入

### Requirement: 完全离线并拒绝可执行插件

Typst 排版 worker SHALL 在无网络输入下运行，只读取私有快照、已批准包和受管字体索引。缺失包、字体索引或文件可产生结构化诊断，不得回退到自动下载、接收稿件给出的宿主字体路径或项目目录的即时读取。普通预览 MUST 拒绝加载或执行 Typst plugin；受限 Library SHALL 从 global 和 std 移除 plugin。包归档中存在 .wasm 本身不构成违规。

#### Scenario: 已批准输入离线排版

- **WHEN** 稿件及传递依赖均已进入私有快照和批准缓存，且工程机器无网络
- **THEN** 排版可完成并发布 PDF，worker 不发起外部请求

#### Scenario: 稿件调用 plugin

- **WHEN** 稿件或宏尝试加载或执行 Wasm plugin
- **THEN** 编译以明确诊断失败，不执行插件，源码、草稿和旧成功 PDF 保留

#### Scenario: 固定程序不足

- **WHEN** 固定 Typst 程序不可用
- **THEN** 排版在产生完整结果前失败并指出缺项，不切换到未受控系统资源

### Requirement: 有界 Typst 执行输入

Typst 执行边界 SHALL 限制快照文件数、单文件与总输入量、包与传递依赖数量、执行时间及输出容量，并只向编译器提供本次授权的逻辑文件身份。超限 SHALL 返回结构化诊断。取消及进程停止 unknown MUST 沿用宿主既有进程归属和停止机制，不要求 Rust worker 新增回执或能力。上述结果均保留输入快照诊断和最后成功产物；不得开放任意 shell、环境注入或网络工具。

#### Scenario: 输入或输出超过限额

- **WHEN** 稿件、依赖、包数量、执行时间或输出超过登记上限
- **THEN** 排版停止并返回对应 resourceLimit 或 unavailable 诊断，不发布截断 PDF

#### Scenario: 排版取消

- **WHEN** 用户取消正在运行的 Typst 任务
- **THEN** 宿主按既有进程归属收尾，确认停止后标记 cancelled；未知时保持核查状态并保留旧结果

### Requirement: PDF 引擎历史与兼容读取

默认 PDF SHALL 继续使用 pdf 历史 key，Typst PDF SHALL 使用 pdf-typst。两种引擎的队列、latest、lastSuccess、幂等比较和历史 MUST 分开。renderJob 与 renderOutput 中的 pdfEngine SHALL 为可选字段，以兼容没有该字段的既有记录；读取旧记录 SHALL NOT 触发迁移或改写。相同 operationId 对应不同文件、格式或引擎时 SHALL 返回 invalidRequest。

#### Scenario: 两种引擎各自成功

- **WHEN** 同一 QMD 先完成 latex PDF，再完成 typst PDF
- **THEN** pdf 与 pdf-typst 分别保存其 latest 与 lastSuccess，任一成功不覆盖另一引擎历史

#### Scenario: 读取缺少引擎字段的旧记录

- **WHEN** 用户读取 HEAD 时期生成且没有 pdfEngine 的 PDF job 或 output
- **THEN** 记录仍可读取和预览，产物继续属于默认 pdf 历史，系统不改写该记录

#### Scenario: 重用 operationId 改变请求

- **WHEN** 同一 operationId 被用于不同文件、格式或 pdfEngine
- **THEN** 返回 invalidRequest，不创建第二个任务或替换原结果

### Requirement: 平台排版能力边界

完整 Typst 排版 SHALL 在创建 worker 前核对宿主受管执行和固定编译程序。当前 macOS MUST 返回 unavailable，并保留人工编辑、草稿、查询及已有成果，不得回退到无隔离执行。Linux 与 Windows 通过真实目标环境的目录包运行、固定程序、字体登记、离线编译和输出读取完成本轮功能验收；不要求签名、安装器或全部产品链路。

```mermaid
stateDiagram-v2
  [*] --> Checking: 请求完整排版
  Checking --> Unavailable: macOS 或宿主能力不足
  Checking --> Ready: 固定工具与受管执行可用
  Ready --> Running: 创建 worker
  Running --> Completed: 发布完整产物
  Running --> Failed: 编译或停止失败
  Unavailable --> Editing: 保留草稿与既有成果
```

#### Scenario: 当前 macOS 请求排版

- **WHEN** macOS 用户请求完整 Typst PDF
- **THEN** 在创建 worker 前返回 unavailable 及原因，编辑、查询和旧 PDF 保持可用

#### Scenario: 目标平台目录包验收

- **WHEN** 在 Linux 或 Windows 上验收本轮排版功能
- **THEN** 直接运行该目标环境的目录包，完成原生 Typst、QMD 双引擎、离线包、字体登记与显式导出检查，不使用签名或安装器作为前置条件
