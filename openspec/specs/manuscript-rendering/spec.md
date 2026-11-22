# manuscript-rendering Specification

## Purpose

为人工写作和共同调用方提供独立于会话及模型的受管格式转换、排版预览和导出能力，让用户从开放稿件得到可实际读取的 HTML、PDF 和 DOCX，并明确输入版本、编译状态、失败原因及最后成功产物的关系。

## Requirements

### Requirement: 共同转换与格式输出

系统 SHALL 在无需 Agent 会话的人工组合中转换 QMD／Markdown，生成 Quarto HTML／PDF／DOCX，并编译原生 LaTeX 多文件工程为 PDF。工具可用性、实际版本和依赖缺项 SHALL 可查询，失败仅影响相关能力。LaTeX 主文件明确选择，依赖路径保持原工程语义。GUI 与其他调用方 SHALL 使用共同契约与授权。

#### Scenario: 人工编译与导出
- **WHEN** 用户没有创建会话，打开稿件并选择排版或导出格式
- **THEN** 可查询真实编译状态并取得完整对应产物，不调用模型或要求会话身份

### Requirement: 草稿预览与保存后编译

轻量预览 SHALL 跟随当前草稿，完整排版 SHALL 基于已保存输入。打开完整预览或保存时自动更新当前查看格式；QMD 默认 HTML，查看 PDF 时更新 PDF，DOCX及其他格式手动导出。正文、书目、图片和实际配置依赖变化只刷新相关稿件；自动请求合并到最新版本，不形成无界积压，迟到结果不能冒充新版本。

#### Scenario: 连续保存及依赖变化
- **WHEN** 连续保存稿件或只修改其书目文件
- **THEN** 有界调度最终更新最新相关内容，当前结果显示实际对应版本

### Requirement: 普通预览执行边界

普通预览及导出 SHALL 使用应用控制的转换与排版配置，读取正文及已有计算结果，不自动运行科研代码、自定义工程钩子、可执行扩展或 shell escape。不能只用禁用代码单元选项代替完整边界。依赖额外工程执行才能生成的内容 SHALL 给出具体诊断及后续执行需要，不假装完整成功。

#### Scenario: 稿件声明工程脚本
- **WHEN** 稿件或项目配置声明自定义渲染钩子、过滤器或科研代码
- **THEN** 自动预览不执行这些步骤，能够保留的已有内容继续可见，必要缺项可诊断

### Requirement: 可核查的编译生命周期

编译 SHALL 立即返回稳定操作身份，可有界查询状态、日志、错误及产物，并支持取消与有限执行时限。仅确认所属进程和后代已停止后标记取消完成；请求等待结束不等于编译结束。内核退出及重启 SHALL 核查遗留归属，不自动重放未知副作用；原成果和无关执行保留。

```mermaid
stateDiagram-v2
  [*] --> queued: 受理
  queued --> running: 准入
  queued --> cancelled: 取消等待
  running --> completed: 完整产物发布
  running --> failed: 编译或发布失败
  running --> cancelling: 取消或超时
  cancelling --> cancelled: 确认停止
  cancelling --> unknown: 不能确认停止
  running --> interrupted: 内核重启核查
```

#### Scenario: 取消与超时
- **WHEN** 编译超时或用户主动取消
- **THEN** 停止后续调度并按归属收尾，确认停止后给出终态及原因，保留已有产物

### Requirement: 最后成功产物与安全导出

成功产物 SHALL 在完整生成后发布，独立保留最后成功版本及其输入依据。失败或取消不得替换为半成品；旧结果 SHALL 明示其版本与当前状态。产物读取及资源传递 SHALL 有界分块，HTML 展示不得取得工作台权限或自动外发资源。显式导出 SHALL 写到用户选择的工作区位置并复用既有冲突、回收及未知回执保护。

#### Scenario: 编译失败后继续查看
- **WHEN** 已有成功 PDF 的稿件随后编译失败
- **THEN** 旧 PDF 仍可读且明确标为旧结果，修复成功后更新为新产物

#### Scenario: 导出目标已存在
- **WHEN** 用户导出到已经存在的路径
- **THEN** 经既有文件保护决定处理，不静默覆盖原目标

### Requirement: 有界书目转换与明确样式渲染

系统 SHALL 在受管转换路径内支持 CSL JSON／BibTeX 双向和 RIS 导入，并按调用方明确提供的本地 CSL 文本及语言生成引用或书目。转换有输入、条数和结果容量限制；不接受任意参数、远程样式或可执行过滤器。无效输入、CSL、工具不可用和未知执行 SHALL 可诊断，不以拼接作者题名冒充成功的样式结果。独立人工库操作无需项目、会话或模型，Agent 保持原可信工作域与授权。

#### Scenario: 工具或样式失败
- **WHEN** 转换器不可用或用户提供无效 CSL
- **THEN** 返回结构化失败，已有题录及成果保持，用户可选择有效样式后重新生成

#### Scenario: 拒绝父样式及不安全 XML
- **WHEN** 样式包含依赖型父关系（含编码、命名空间或空白混淆）、DOCTYPE／实体声明、错误根或畸形 XML
- **THEN** 结构化校验在调用 Pandoc 前拒绝输入，不请求父样式；有效独立样式中的文档链接不被访问

#### Scenario: 全局会话使用书目领域能力

- **WHEN** 有效全局会话在库授权内导入书目或生成引用
- **THEN** 沿原工作域执行固定书目转换并取得结果，不要求伪造项目身份，不开放未绑定的通用命令或目标项目写入；执行失效和目标只读访问仍被拒绝

### Requirement: 独立固定 RIS writer 模块

editor 的独立 writer SHALL 复用指定补丁后的成熟 text writer，仅接受有界纯 CSL JSON 对象数组，保留完整正式键及可表达中文／非 BMP 文本，不自动生成、缩写或重命名键。输入控制字符、非法 Unicode、共享／循环引用、无效键或超限 SHALL 在发布 text 前明确失败；候选 reader 的归一损失仅作诊断，不能据其截断否决实际完整输出的键。成功结果 SHALL 仅含有界 text／warnings，字段损失与诊断截断可识别，不宣称无损。

独立 entry SHALL 只消费有界 UTF-8 JSON stdin，拒绝额外执行参数，错误使用共同 errorInfo 且不返回 text。缺依赖及 signal 终止不能当作成功。普通 Node 接入只取得固定 entry URL，不加载候选依赖；公共书目操作、库、broker 及 UI 的 RIS 支持沿下述共同受管导出契约接线验证。

#### Scenario: 候选 reader 截断可表达的键

- **WHEN** 固定输入的正式键含值内分隔形状或超过旧 writer 的20单元限制
- **THEN** 实际 RIS 输出保持完整且不碰撞，候选 reader 的变化单列诊断，独立读取器按独立预期核对

#### Scenario: 非法输入与完整结果超限

- **WHEN** 输入试图插入记录／标签、不是纯 JSON 树、缺少正式键，或完整 text／warnings JSON 超出容量
- **THEN** 返回有界结构化错误且不发布 text，不改输入、不以替换字符或删字段冒充成功

### Requirement: 共同受管 RIS 导出

书目转换、库选择输出及工作台 SHALL 经同一受管固定writer支持RIS导出；库输出只使用明确保存的题录修订及正式键，缺键失败，不改名、不借sourceId补位。宿主 SHALL 固定Node及entry，内部调用不接受执行参数；工作域、授权、容量、取消和停止未知沿原共同执行契约。字段损失及候选／独立reader的归一 SHALL 分开诊断；失败不发布text，界面保持选择、草稿及旧请求归属。

#### Scenario: 正式键导出与独立读回
- **WHEN** 用户选择有正式键的文献并明确导出RIS
- **THEN** 通过真实受管writer产生可下载.ris，完整键及可表达Unicode保留，独立读回差异明确，不调用模型

#### Scenario: 固定入口与原授权失效
- **WHEN** 调用方试图替换入口或追加参数，或排队期间原workspace／执行身份／权限变化
- **THEN** 拒绝执行或交付；缺包、非零退出和停止未知不得作为成功，保留需核查的原占用及已有成果

### Requirement: Mermaid 图示正式产物

稿件中的 Mermaid 图示 SHALL 通过 Pele 1.13.0 生成不依赖工作台样式表的独立 SVG。发布前 MUST 具体化 CSS 自定义属性，并拒绝脚本、事件属性、活动内容、外部资源及超限输出。HTML SHALL 内嵌 SVG data。PDF 在当前环境可用 `rsvg-convert` 时 SHALL 保留矢量路径；不可用时 SHALL 使用内置 `@resvg/resvg-wasm` 2.6.2 与 Noto Latin／SC 字体栅格化为不超过 300 dpi 的 PNG。DOCX SHALL 始终包含同一图示的 SVG 与 PNG 资源。

#### Scenario: HTML 输出
- **WHEN** 用户排版含 Mermaid 图示的稿件为 HTML
- **THEN** HTML 含可独立读取且无宿主样式依赖的 SVG data

#### Scenario: PDF 工具分支
- **WHEN** 用户排版含 Mermaid 图示的稿件为 PDF
- **THEN** 有 `rsvg-convert` 时使用矢量图示，缺失时使用内置 wasm 与指定字体生成不超过 300 dpi 的 PNG

#### Scenario: DOCX 双资源
- **WHEN** 用户导出含 Mermaid 图示的稿件为 DOCX
- **THEN** OOXML 中包含对应 SVG 主资源、PNG 后备资源及有效关系

### Requirement: Mermaid 排版工具与输入依据

`editor.tools` SHALL 报告当前环境中 `rsvg-convert` 的实际可用性及失败原因。图示生成和产物发布 SHALL 绑定本次已保存输入的 `basis`。成功产物记录其实际依据；失败、取消或输入变化 SHALL 保留 `lastSuccess` 及其原输入依据，不得将旧产物表示为本次成功结果。

#### Scenario: 转换工具不可用
- **WHEN** 当前环境没有可执行的 `rsvg-convert`
- **THEN** 工具能力报告不可用，PDF 可使用内置 PNG 路径继续排版

#### Scenario: 排版失败或输入变化
- **WHEN** 图示生成失败、任务取消或排版期间输入 `basis` 变化
- **THEN** 不发布不完整或依据错配的产物，既有 `lastSuccess` 及其依据保持可读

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
