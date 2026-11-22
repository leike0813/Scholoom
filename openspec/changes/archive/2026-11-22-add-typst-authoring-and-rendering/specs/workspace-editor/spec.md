# workspace-editor Specification

## ADDED Requirements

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
