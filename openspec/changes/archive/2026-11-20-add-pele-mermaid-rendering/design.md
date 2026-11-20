# 实现设计

## 方案

```mermaid
flowchart LR
  Message[可见 Agent 消息] --> Worker[现有 Markdown Worker 与队列]
  Worker --> Pele[Pele 1.13.0 本地 SVG]
  Draft[已保存稿件与 basis] --> Editor[现有 editor 排版]
  Pele --> Editor
  Editor --> HTML[HTML SVG data]
  Editor --> PDF[PDF 矢量或 PNG]
  Editor --> DOCX[DOCX SVG 与 PNG]
```

消息图示沿用 `markdown-queue.ts`、`markdown-worker.ts` 与 `markdown-render.ts`。只对已加载且可见的 Agent 消息进行消息级处理；文件预览不增加逐图可见性调度。支持闭合 fenced Mermaid 与 QMD `{mermaid}` cell，流式未闭合围栏保留源码，错误局限于单图并可复制原稿，dock 保持纯文本尾部。Pele 在本地运行，不请求网络。

Pele 输出在展示前具体化 CSS 自定义属性并拒绝脚本、事件属性、活动内容、外部资源及超限 SVG。不得依赖工作台样式表。

正式排版沿现有 editor 输入快照及 `basis`。HTML 嵌入 SVG data；PDF 通过当前 `rsvg-convert` 能力保留矢量，工具不可用时由 `@resvg/resvg-wasm` 2.6.2 和 Noto Latin／SC 生成至多 300 dpi PNG；DOCX 始终携带同一图示的 SVG 与 PNG。工具状态经现有 `editor.tools` 查询。排版成功记录实际输入，失败或取消沿现有 `lastSuccess` 保留规则处理。

## 验收目标

- 消息入口覆盖可见 Agent 内容、流式闭合、复制原稿、错误局部化及旧结果不覆盖新消息；文件预览维持原有预览调度。
- SVG 无活动内容、外链或未解析 CSS 变量，且不依赖宿主样式。
- 直接检查 HTML 的 SVG data、PDF 的矢量或 PNG fallback，以及 DOCX OOXML 中成对 SVG／PNG 资源和关系。
- 覆盖 `rsvg-convert` 可用与当前机器缺失情形，并核对字体、300 dpi 上限、输入 `basis` 和失败后的 `lastSuccess`。
- 以现有领域检查及浏览器／Electron 产品入口验证实际行为；规格结构校验不能替代产物与双宿主验收。
