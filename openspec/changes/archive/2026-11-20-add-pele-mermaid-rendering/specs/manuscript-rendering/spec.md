## ADDED Requirements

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
