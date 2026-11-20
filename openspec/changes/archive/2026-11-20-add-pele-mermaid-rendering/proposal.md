# Pele Mermaid 图示渲染提议

## Why

Markdown、QMD、库正文和 Agent 回复中的 Mermaid 目前不能作为图示一致阅读；正式排版也缺少可靠的 SVG、PDF 与 DOCX 产物路径。Pele 生成的 SVG 可能残留宿主 CSS 变量，必须在展示前形成独立且安全的图示。PDF 需要在系统矢量转换工具缺失时仍可离线产出，DOCX 则需同时携带 SVG 与 PNG。此次将消息阅读行为并入工作台既有契约，将正式格式行为并入稿件排版契约。

## What Changes

- 在展开态实际可见的 Agent 消息中，用本地 Pele 1.13.0 将闭合 fenced Mermaid 与 QMD `{mermaid}` cell 渲染为安全独立 SVG；沿用消息 Worker 和调度，不为文件预览增加逐图可见性调度。
- 流式未闭合代码保持源码；单图失败保留原稿并提供源码复制。dock 保持纯文本尾部。
- 正式 HTML 使用 SVG data；PDF 有 `rsvg-convert` 时保留矢量，否则使用 `@resvg/resvg-wasm` 2.6.2 与 Noto Latin／SC 字体生成不超过 300 dpi 的 PNG；DOCX 同时包含 SVG 与 PNG。
- `editor.tools` 报告当前 `rsvg-convert` 可用性；结果沿用排版输入 `basis` 和 `lastSuccess` 保护。

## 完成判据

工作台消息及正式排版行为分别符合 `ui-workbench-shell` 与 `manuscript-rendering` 的增量规格。验证覆盖安全独立 SVG、流式消息、复制与旧结果隔离，并直接检查 HTML、PDF、DOCX 产物及其输入依据。已有实测为正式规格 61/61、归档规格 288/290；当前机器缺少 `rsvg-convert`，纯 SVG 经 Quarto 的 DOCX 仅含 SVG。这些是基线和待解决的验收情形，不代表实现通过。

## Capabilities

### Modified Capabilities

- `ui-workbench-shell`：扩展可阅读与可复制的消息行为，覆盖可见 Agent 消息中的 Mermaid 图示及 dock 边界。
- `manuscript-rendering`：扩展共同转换与格式输出及最后成功产物行为，覆盖 Mermaid HTML、PDF、DOCX 和转换工具可用性。

## 决策与授权依据

- 用户指定实施 Pele 1.13.0、本地 SVG、PDF 的矢量／wasm fallback、Noto Latin／SC、最高 300 dpi、DOCX 双资源及 `basis`／`lastSuccess` 保护。
- 用户确认采用内置位图回退，并要求实施完整方案。
- 依赖现有 `ui-workbench-shell` 与 `manuscript-rendering` capability，不新增重复的图示 capability。
