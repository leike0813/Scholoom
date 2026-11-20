# 执行任务

## 1. 图示引擎

- [x] 1.1 实现 `@scholoom/editor/diagrams`，固定 Pele 1.13.0；生成独立 SVG，具体化 CSS 自定义属性并拒绝活动内容、外链和超限输出。依据：对应安全 SVG 规格及可重复的安全边界检查。
- [x] 1.2 实现基于 `@resvg/resvg-wasm` 2.6.2 的 Node 栅格化，显式加载 Noto Latin／SC，按图示物理尺寸生成不超过 300 dpi 的 PNG；验证字体缺失时明确失败。依据：PDF fallback 和 DOCX 后备资源规格。

## 2. 阅读 UI

- [x] 2.1 将 fenced Mermaid 与 QMD `{mermaid}` cell 接入现有 Markdown Worker 渲染树，复用共享队列；未闭合流式块保留源码、单图错误局部呈现、复制返回原 Mermaid 源码。依据：共享 Markdown、流式围栏及局部错误规格。
- [x] 2.2 在文件／QMD 轻量预览、库笔记与分析正文及展开态可见 assistant 正文显示 SVG；保持用户消息纯文本、dock 纯文本尾部及不可见正文释放行为。依据：入口覆盖与 Agent/dock 边界规格，并核对浏览器和 Electron 双宿主。

## 3. 正式排版

- [x] 3.1 将图示准备接入 editor 已保存输入快照及 `basis`。HTML 使用自包含 SVG data；PDF 探测 `rsvg-convert`，可用时保留矢量，不可用时使用内置 wasm PNG；DOCX 始终包含同图 SVG 主资源和 PNG 后备及有效 OOXML 关系。依据：正式 HTML、PDF、DOCX 与工具可用性规格。
- [x] 3.2 将 `rsvg-convert` 当前可用性及原因纳入 `editor.tools`，保持失败／取消时 `lastSuccess` 与原输入依据，并拒绝 basis 已变化的产物发布。依据：工具可用性、输入依据与最后成功产物规格。

## 4. 验收

- [x] 4.1 运行图示模块、Markdown 队列、editor runtime 的定向检查及浏览器／Electron UI 路径；以当前机器缺少 `rsvg-convert` 的真实环境验证 PDF wasm fallback，并直接检查 HTML、PDF、DOCX 产物。DOCX 核对 SVG 与 PNG、关系及普通文字工具回读。依据：对应 specs 与 design 的验证入口。
- [x] 4.2 核对 Pele 输出安全性、流式更新与迟到结果、复制、basis 变化、失败及取消保护；记录实际覆盖边界。正式规格中的图源可绘制 61/61、归档图源可绘制 288/290，当前环境 `rsvg-convert` 缺失且纯 SVG 经 Quarto 的 DOCX 仅有 SVG，均作为基线/已知缺口，不得记作本变更产品验收通过。
