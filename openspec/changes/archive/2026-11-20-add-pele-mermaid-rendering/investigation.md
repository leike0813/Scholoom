# 调查依据

## 当前事实与复用选择

### 静态阅读

- `MarkdownPreview.tsx` 已把 Markdown／QMD 正文提交给共享 `markdown-queue.ts`，由单一 `markdown-worker.ts` 调用 `markdown-render.ts`。当前处理链只保留 GFM、数学和 KaTeX 语义，`mermaid` 围栏仍作为普通代码块进入展示树。
- `MessageContent.tsx` 只在 assistant 正文中使用 `MarkdownText.tsx`。该组件通过 `IntersectionObserver` 延迟解析实际可见正文，并复用同一 Markdown 队列。现有队列已实现每消费方只保留最新待处理版本、单 Worker 在途请求、迟到响应丢弃和最后一个引用释放时终止。
- 展开态 `AgentOverlay.tsx` 展示完整消息流。折叠态 dock 另按纯文本尾部呈现消息，因此图示接入必须保留两条呈现边界，避免固定高度、摘要截断和滚动性能受到 SVG 影响。
- 正式稿件由 `packages/editor/src/runtime.ts` 读取已保存输入，`resources.ts` 生成包含 `basis` 与 dependencies 的快照，再交给 Quarto。`RenderOutput` 已带本次输入，`RenderJob` 已带 `lastSuccess`，失败或取消后的旧产物保护有现成生命周期可复用。
- `packages/editor/src/report-dom.ts` 与 `report-styles.ts` 已使用 XML／CSS 解析和安全边界思路，可作为实施参考。Pele 输出仍需独立白名单、尺寸检查和样式具体化，不能因为来源固定就跳过清理。

### 当前数据流

```mermaid
flowchart LR
  Files["Markdown／QMD／库笔记／分析正文"] --> Preview["MarkdownPreview"]
  Agent["展开态 Agent 完整正文"] --> Text["MessageContent／MarkdownText"]
  Dock["折叠态 dock"] --> Plain["纯文本尾部"]
  Preview --> Queue["markdown-queue.ts"]
  Text --> Queue
  Queue --> Worker["markdown-worker.ts"]
  Worker --> Renderer["markdown-render.ts"]
  Renderer --> Code["Mermaid 围栏作为代码"]
  Saved["已保存稿件"] --> Snapshot["editor runtime／snapshot"]
  Snapshot --> Quarto["Quarto"]
  Quarto --> Formats["HTML／PDF／DOCX 尚无共享图示链"]
```

图中关系来自对上述源码的静态阅读。正式产物如何取得 SVG、PDF 如何取矢量或后备 PNG、DOCX 如何保留双资源，属于本次待实现部分。

### 复用选择

- Markdown 阅读继续复用现有共享队列与 Worker。图示解析属于同一正文树生成过程，不能为文件预览和消息另建两套调度或第二套 Markdown 解析器。
- 新增 `@scholoom/editor/diagrams` 作为 Pele 1.13.0 的窄接口，供浏览器 Worker 与 Node 正式排版共同取得同一屏幕／打印 SVG、尺寸及栅格结果。
- 正式排版中的临时图文资产、源稿替换、输入快照和输出发布继续归 `packages/editor`。图示不能另建持久业务权威。
- `editor.tools`、命令准入和现有 `lastSuccess` 记录继续作为工具可用性与成果状态的共同来源。

## 影响方案的未知项与实验

### 已完成的受控证据

| 层次 | 输入与环境 | 判据 | 已有结果 | 可支持的结论 |
| --- | --- | --- | --- | --- |
| 仓库 Mermaid 图源 | 当前及归档规格中的围栏 | Pele 能否绘制原图 | 当前 61／61，归档 288／290 | 归档中有两张历史图与本版引擎的语法不兼容。 |
| Pele 原始输出 | 受控 Mermaid 输入 | 返回可解析 SVG，并检查实际标记 | 已取得 SVG | Pele 1.13.0 能生成所需图，但输出样式不能直接信任。 |
| 样式独立 | 原始 SVG 检查 | 是否残留宿主变量引用 | 观察到 `style="...var(--pele-bg,#fff)..."`、`fill="var(--_fg)"` 等 | 发布前必须把 CSS 自定义属性具体化，并清理不允许的活动内容与外链。 |
| HTML | 受控 HTML 实验 | SVG 能否作为 data 进入 HTML | 已取得 data SVG | HTML 的 SVG 数据路径可先行成立。 |
| PDF 工具分支 | 当前 Quarto 环境 | 查询 `rsvg-convert` 并生成 PDF | 当前环境没有 `rsvg-convert`，该轮未生成 PDF | 必须实测 wasm 栅格后备。现有结果不能证明产品 PDF 链。 |
| DOCX | 当前 Quarto 实验产物 | 包内是否同时有 SVG 与 PNG | `unzip -l` 仅见一个 `word/media/*.svg` | Quarto 当前路径未满足 DOCX 双资源要求，后续必须显式补齐 PNG 后备。 |
| wasm 栅格 | 临时 SVG 与 `@resvg/resvg-wasm` 2.6.2 | 是否生成可解析 PNG 并读取尺寸 | 临时样本为 `1494x1338`，另有 `500x448` 检查图 | 栅格工具可运行，但样本未证明产品 DPI、字体、容量或分发可用性。 |

上述结果均来自受控临时输入。它们足以选择 Pele、共享 Worker、样式具体化及显式 PDF／DOCX 分支，不足以宣称真实产品接线已经完成。

### 尚未验证的产品事实

- 真实 Markdown 入口、库正文、流式 Agent 围栏和展开／折叠切换尚未接入图示。
- 浏览器与 Electron 的 Worker 打包、Pele 依赖解析、CSP 和大量消息可见性尚无实际证据。
- 最终 HTML、PDF 与 DOCX 尚未通过产品 `editor.render` 取得并逐项检查。
- `rsvg-convert` 存在与缺失两条真实 PDF 路径、内置字体的打包可用性及不同平台行为尚未验收。
- DOCX 的 SVG 主资源、PNG 后备资源、关系文件、内容类型和普通文字工具回读尚未完成。
- 输入变化、取消、失败、迟到 Worker 结果以及 `lastSuccess` 的新行为尚无集成证据。

## 结论与承接

方案选择的阻塞事实已经具备。实现采用共享 Markdown Worker 与 `@scholoom/editor/diagrams`，在生成时具体化 CSS 并验证安全独立 SVG。正式排版按 HTML、PDF 工具分支和 DOCX 双资源分别落地，同时保持原稿快照、`basis` 和 `lastSuccess` 语义。

当前没有改变行为契约或模块边界的未知项。依赖安装、代码接入、浏览器／Electron 实跑和最终产物核验由 `tasks.md` 中对应成果承接，未完成结果不得由上述受控实验代签。
