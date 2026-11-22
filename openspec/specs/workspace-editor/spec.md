# workspace-editor Specification

## Purpose

为研究项目中的开放文本提供统一的源码与学术可视编辑能力，使用户在同一工作台中完成日常编辑、模式切换、引文及公式操作，并通过共同文件身份、草稿与条件保存机制保护自己和其他调用方已经完成的工作。

## Requirements

### Requirement: 有状态的源码编辑

编辑器 SHALL 提供行号、高亮、折叠、缩进、多光标、括号匹配、查找替换、跳行、撤销重做和保存快捷键，显示当前语言、光标及保存状态。Markdown／QMD、LaTeX／BibTeX、Python／R、JS／TS、JSON／YAML SHALL 有相应语言支持，其他 UTF-8 文本使用普通文本模式。现有整份文本编辑上限继续有效。

#### Scenario: 源码工具与保存
- **WHEN** 用户打开科研源码文件，查找替换并使用保存快捷键
- **THEN** 编辑及撤销可用，实际文件通过共同保存保护写入，语言与保存状态可读

### Requirement: 共享文稿与草稿保护

相同项目及稳定文件身份 SHALL 共享正文草稿和编辑历史，各视图保留自身选区与滚动。切换文件、项目、模式和分屏 SHALL 不丢草稿；编辑固定临时标签。保存过程中产生的新编辑 SHALL 保留；外部修改 SHALL 不覆盖本地草稿，旧依据保存被拒绝后提供重读与差异。

```mermaid
stateDiagram-v2
  [*] --> clean: 读取磁盘
  clean --> dirty: 编辑
  dirty --> saving: 保存当前版本
  saving --> clean: 保存成功且无更新编辑
  saving --> dirty: 保存成功但已有更新编辑
  dirty --> conflict: 磁盘变化或过期保存
  conflict --> dirty: 重读依据并保留草稿
  saving --> dirty: 保存失败且保留草稿
```

#### Scenario: 保存中继续编辑
- **WHEN** 用户提交保存后继续输入，旧保存结果随后返回
- **THEN** 磁盘保存结果与新草稿分别保留，新草稿仍可保存及撤销

#### Scenario: 两个视图编辑同一文件
- **WHEN** 用户在分屏编辑同一身份文件并切换视图
- **THEN** 正文与撤销一致，各视图自己的光标和滚动保持有效

### Requirement: 学术可视编辑与开放格式

QMD／Markdown SHALL 提供源码及可视编辑，支持结构、TeX 公式、表格、图片、脚注、组合引文及页码、交叉引用。源码继续是正文权威；模式切换不得隐式保存或丢失内容。无法安全表示的内容 SHALL 保留原稿及源码入口，不将未识别内容的规范化结果覆盖原文。LaTeX 使用原生源码，不转为可视文稿。

#### Scenario: 学术内容往返
- **WHEN** 用户可视编辑带引文、公式、表格及交叉引用的稿件，切回源码并保存
- **THEN** 内容按原格式语义保留，实际文件可由对应工具渲染

#### Scenario: 不支持的语法
- **WHEN** 可视载入遇到无法安全表示的内容或转换失败
- **THEN** 原文和草稿保留，可继续源码编辑，不发布有损正文

### Requirement: 项目书目与资源

引文选择与补全 SHALL 使用项目 `.bib`、`.bibtex`、CSL JSON 或 RIS，保留既有引用键和人工条目，不自动回写共同库。图片和书目读取 SHALL 经授权且有界，拒绝越界及私有资料；资源不可用不丢正文。资源选择和插入 SHALL 有键盘入口。RIS 以同一转换规则供引文读取及完整排版，快照转换不得修改原书目。

#### Scenario: 插入项目引文
- **WHEN** 用户从已有书目选择多项文献并填写页码
- **THEN** 稿件保存标准引文表达，原书目人工内容和引用键不被整份替换

#### Scenario: 使用 RIS 书目
- **WHEN** 稿件声明已有 RIS 资源并读取引文或排版
- **THEN** 同一受管工具读取实际条目，原文件保持，失败可诊断

### Requirement: Typst 源码身份与语言

工作区编辑器 SHALL 将 .typ 识别为 Typst 源码，并提供与现有源码编辑器一致的语法语义、行号、查找、撤销、保存和草稿状态。文件身份、权限和修改记录 MUST 继续使用项目实际路径及稳定 fileId；不得把 Typst 当成纯文本副本、转换后的 Markdown 或独立工程对象。

#### Scenario: 打开 Typst 主稿

- **WHEN** 用户打开项目内 .typ 文件
- **THEN** 页面显示 Typst 语言状态和源码编辑能力，保存仍写回原文件身份

#### Scenario: Typst 草稿与项目修改记录

- **WHEN** 用户编辑未保存的 Typst 草稿并查看或保存文件
- **THEN** 草稿状态、冲突保护和修改记录沿用现有工作区语义，不以转换文本另建文件

### Requirement: 同稿草稿与已保存 PDF 依据

同一 .typ 文件的源码与 PDF SHALL 属于同一 fileId 和文件视图。源码表达当前草稿；完整 PDF MUST 使用最近一次成功保存的正文、直接及传递依赖，并在保存后刷新当前预览。未保存修改 SHALL 明确可辨，且不得被描述成已进入当前 PDF。排版失败、取消或输入变化 SHALL 保留源码、草稿和对应最后成功 PDF，不以失败结果替换。

```mermaid
stateDiagram-v2
  [*] --> Saved: 打开已保存稿件
  Saved --> Dirty: 编辑
  Dirty --> Saved: 保存成功
  Saved --> Rendering: 请求或刷新 PDF
  Rendering --> Current: 发布对应已保存输入
  Rendering --> Failed: 编译失败或取消
  Current --> Dirty: 继续编辑
  Failed --> Dirty: 保留源码与草稿
  Failed --> Rendering: 修复后重试
```

#### Scenario: 未保存草稿旁查看 PDF

- **WHEN** 用户编辑 .typ 后尚未保存，同时已有成功 PDF
- **THEN** 源码保留未保存内容，PDF 标为已保存版本或既有结果，不宣称包含当前草稿

#### Scenario: 保存后刷新同稿 PDF

- **WHEN** 用户保存 .typ 且 PDF 预览处于打开状态
- **THEN** 系统使用新的已保存正文和依赖刷新同稿 PDF，并让迟到旧任务结果不能覆盖该版本

#### Scenario: 编译失败保留编辑上下文

- **WHEN** Typst 编译因语法、依赖、字体、plugin 或平台不可用失败
- **THEN** 源码和草稿保持可编辑，最后成功 PDF 与失败诊断并列可核查
