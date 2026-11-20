## ADDED Requirements

### Requirement: Agent 消息 Mermaid 图示

工作台 SHALL 在已加载且可见的完整 Agent 消息中，通过现有 Markdown Worker 将闭合 fenced Mermaid 与 QMD `{mermaid}` cell 渲染为 Pele 1.13.0 生成的本地独立 SVG。渲染不得请求网络。流式未闭合围栏继续显示源码；单图错误 SHALL 保留原稿及其他正文，并提供复制原 Mermaid 源码的入口。迟到结果 MUST NOT 覆盖更新后的消息。用户消息及折叠态 dock SHALL 保持既有纯文本呈现。文件预览继续沿现有正文预览调度，不要求逐图可见性调度。

#### Scenario: 可见消息含 Mermaid

- **WHEN** 已加载且可见的 Agent 消息包含闭合 Mermaid 围栏或 QMD `{mermaid}` cell
- **THEN** 对应位置显示本地生成的图示，其他消息内容保持原有呈现

#### Scenario: 阅读文件与库正文

- **WHEN** 用户预览含 Mermaid 的 Markdown、QMD 文件、库笔记或分析正文
- **THEN** 工作台 SHALL 在正文中显示本地图示，保留 QMD 图题并提供图块源码复制

#### Scenario: 流式输出尚未闭合

- **WHEN** Agent 正在输出 Mermaid 围栏且围栏尚未闭合
- **THEN** 当前内容显示源码，闭合后再显示图示

#### Scenario: 图示失败或结果迟到

- **WHEN** 单图渲染失败，或旧消息的渲染结果晚于消息更新到达
- **THEN** 失败仅影响原图位置并可复制原稿；旧结果不替换新消息

#### Scenario: 消息与 dock 复制

- **WHEN** 用户复制图示或在折叠态查看同一 Agent 消息
- **THEN** 复制得到原 Mermaid 源码，dock 仍只显示纯文本尾部
