# ui-workbench-shell Specification

## ADDED Requirements

### Requirement: 同文件源码与 PDF 并排预览

工作台 SHALL 让原生 .typ 以及选择 PDF 的 QMD 在同一文件视图中并排呈现源码和 PDF，复用现有文件 tab、分割布局、PDF 阅读器与导出入口。源码区 SHALL 显示当前草稿，PDF 区 SHALL 显示对应已保存输入或明确标注的既有结果。切换模式不得把 PDF 移到独立 render tab，也不得改变文件身份、草稿或其他面板选择。

#### Scenario: 打开 Typst 完整预览

- **WHEN** 用户从 .typ 文件的完整排版入口选择 PDF
- **THEN** 同一文件 tab 内出现源码与 PDF 两栏，两栏独立滚动且保留原工具栏与可访问名

#### Scenario: 窄窗口呈现

- **WHEN** 工作台可用宽度不足以容纳可读源码和 PDF
- **THEN** 沿用现有响应式分割规则保持两者可切换访问，不把预览移动到另一文件或丢失草稿

### Requirement: QMD 引擎选择与同稿导出

QMD PDF 的同一文件视图 SHALL 提供 latex 与 typst 两个实际排版引擎选项。选项 MUST 只在本文件视图内保存，由 PDF 预览和显式导出共同使用；不得写成跨进程用户偏好，也不得提供名为 quarto 的独立选项。两种选择都进入 Quarto。切换引擎后 SHALL 查询或请求该引擎自己的最新结果，导出 MUST 使用同一选中引擎的 current 或 lastSuccess，延续既有下载冲突保护。

```mermaid
stateDiagram-v2
  [*] --> LatexSelected: 默认 PDF
  LatexSelected --> TypstSelected: 选择 typst
  TypstSelected --> LatexSelected: 选择 latex
  LatexSelected --> LatexResult: 读取 pdf 历史
  TypstSelected --> TypstResult: 读取 pdf-typst 历史
  LatexResult --> LatexSelected: 同稿预览／导出
  TypstResult --> TypstSelected: 同稿预览／导出
```

#### Scenario: 预览与导出共享选择

- **WHEN** 用户在同一 QMD 视图选择 typst 并查看 PDF，然后显式导出 PDF
- **THEN** 预览和导出均使用 typst 引擎对应的 present 或 lastSuccess，不切换到 latex 结果

#### Scenario: 切换回另一种引擎

- **WHEN** 同一视图从 typst 切回 latex
- **THEN** 工作台读取 pdf 历史并显示其实际状态，不覆盖或删除 pdf-typst 结果

#### Scenario: 重新打开文件

- **WHEN** 用户关闭并重新打开 QMD 文件，或重启应用
- **THEN** 系统不依赖保存过的跨进程引擎偏好；新视图按默认路径选择并可在打开期间再次切换

### Requirement: 缺包显式获取与续编译

PDF 状态区 SHALL 列出 missingPackages 的精确名称与版本，并为每个坐标提供明确的人工获取入口。普通预览、切换引擎和重新打开文件 MUST NOT 自动联网。用户确认后界面 SHALL 显示获取中、成功或失败；获取成功后只为当前同稿发起一次新的本地编译，失败或发现传递依赖时停止并保留源码、草稿及旧结果。

```mermaid
stateDiagram-v2
  [*] --> Missing: 编译报告缺包
  Missing --> Acquiring: 用户点击获取
  Missing --> Missing: 普通预览不联网
  Acquiring --> Recompiling: 精确包批准成功
  Acquiring --> Missing: 获取或校验失败
  Recompiling --> Current: 新产物成功
  Recompiling --> Missing: 发现更多依赖或再次失败
  Current --> Missing: 后续输入引用新包
```

#### Scenario: 缺包呈现

- **WHEN** 排版结果为 missingPackages
- **THEN** 状态区显示每个精确坐标及获取入口，不显示笼统的联网重试或隐式下载动作

#### Scenario: 获取后继续当前稿

- **WHEN** 用户成功获取报告中的包且当前文件未改选其他稿件
- **THEN** 工作台对同一已保存输入发起一次新的本地编译，完成后显示对应引擎结果

#### Scenario: 获取失败或还有传递依赖

- **WHEN** 获取失败，或新编译报告其他包
- **THEN** 保留原源码、草稿和旧成功 PDF，展示失败原因及剩余精确坐标，等待用户再次选择

### Requirement: 引擎与平台状态可核查

工作台 SHALL 依据 job／output 中实际保存的 pdfEngine 和 pdf-typst／pdf 历史呈现结果，不得根据当前选项猜测旧产物引擎。缺失 pdfEngine 的既有 PDF SHALL 标为“既有 PDF”。当前 macOS 不可用、固定 Typst 程序缺失、plugin 被拒绝，以及宿主机既有的取消及 unknown 状态 SHALL 可辨认，保留已有成果和显式导出入口。

#### Scenario: 读取无引擎字段的旧 PDF

- **WHEN** 旧 job 或 output 没有 pdfEngine
- **THEN** 界面将其显示为既有 PDF，不宣称是当前 latex 或 typst 成功结果

#### Scenario: 当前 macOS 调用排版

- **WHEN** macOS 用户查看完整 Typst 排版
- **THEN** 在任务创建前显示 unavailable 原因，保留编辑、草稿、查询和旧 PDF

#### Scenario: 编译能力缺项

- **WHEN** 固定程序缺失或稿件使用被禁 plugin
- **THEN** 状态区分别呈现对应缺项并保留源码、当前产物及最后成功结果的真实版本
