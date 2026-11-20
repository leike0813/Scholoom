# 实际交付与交接

## 当前状态与成果

文件预览与可见的 Agent 正文经共享 Markdown Worker 调用 Pele。库笔记和分析正文沿 ResourceView、FileEditor 接入同一预览。正式排版从已保存稿件生成私有快照，保留图题、标签、交叉引用和原稿。HTML 内嵌 SVG，PDF 根据当前环境选择矢量或内置 PNG，DOCX 将 SVG 和 PNG 关联至同一幅图。外部工具状态经 `editor.tools` 查询。

## 实际验证

- 在 Linux、Node 24.12.0、Quarto 1.9.37 上，经内核排版入口用同一份中文 QMD 生成三种格式。缺少 `rsvg-convert` 时，`pdfimages -list` 读到 1500 × 200、300 dpi 的图。临时提供工具后，同一命令显示零张位图，`pdftotext` 能提取图内中文标签。HTML 含内嵌 SVG。解开 DOCX 可见对应 SVG、PNG 与 OOXML 关系，Pandoc 回读得到图题与正文引用。
- Playwright 的 editor runtime、editor 与 Markdown 队列回归一轮共 29 项通过；含图三格式及 DOCX 关系检查的一轮共 8 项通过。随后重跑图示、DOCX、围栏解析与共享队列共 4 项通过。独立加载移除字体依赖的临时模块副本，确认栅格化会报告缺少字体包。
- 浏览器与 Electron 通过工作台打开草稿并展开 Agent 回复，两端均已执行图题、图像、源码复制和外部资源断言。库笔记与分析正文核对了共享入口的接线。测试模型提供受控正文，UI、Worker、Pele 和剪贴板使用真实实现。
- editor、kernel、desktop 与工具类型检查通过，Electron renderer 构建含 Pele 许可文件，架构检查零项。本次变更涉及的源码通过 Biome。全仓 Biome 另有 18 项既有错误，涉及平台构建脚本及报告测试。

## 审查与问题处理

双宿主长路径首轮在模型冷启动等待处超时。调整等待后，浏览器两项与 Electron 文件用例整条通过；Electron 会话通过绘图与复制检查，随后在重命名材料跳转处超时。使用隔离端口单独复跑，完整 Electron 会话通过（46.3 秒）。

补齐引用块中的闭合围栏识别，回归用例覆盖合法嵌套、单图失败和缩进定界符仍属原文的情形。DOCX 测试检查绘图节点实际引用的资源，并覆盖同图多次引用及文件名冲突。核对受管进程时间线后，双宿主测试对模型冷启动预留 30 秒。

## 未完成事项与下一步

本轮验证使用 Linux 开发环境。Windows、macOS 分发包和桌面 Word 的实际显示尚未验收。正式规格中的 61 张图均可绘制；归档中 290 张有 288 张可绘制，余下两张位于 `establish-workbench-shell` 和 `polish-project-session-model-context` 的历史设计稿。不兼容语法在预览中保留源码和错误。
