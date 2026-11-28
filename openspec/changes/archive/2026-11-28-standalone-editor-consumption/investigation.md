# 调查依据

## 当前事实与复用选择

基线为 `2dabbcb`。外壳候选已在 Linux x64 的浏览器和真实 Electron 中用宿主内存文档通过拆分、草稿同步及关闭重开。此次跨进程重启、编译和报告运行需要另取执行证据。[外壳实际交付](../archive/2026-11-28-standalone-workbench-shell/delivery.md)

```mermaid
flowchart LR
    Shell["Workbench 标签"] --> File["FileEditor / fileDocument"]
    File -->|同稿| Views["SourceEditor / VisualEditor / RenderPane"]
    Views -->|资源与转换操作| Manual["ManualApplication 与 broker"]
    Manual --> Runtime["EditorRuntime"]
    Runtime -->|获准材料与私有工作目录| Commands["受管工具"]
    Report["ReportView"] -->|视图请求| Manual
    Manual -->|冻结已授权快照| Protected["受保护的报告服务"]
```

| 当前接线 | 对仓外消费的影响 |
| --- | --- |
| [文稿视图](../../../apps/desktop/src/renderer/src/workbench/project-ui.tsx)同时组织条件保存、可视转换恢复和产品选区。[草稿登记](../../../apps/desktop/src/renderer/src/workbench/file-document.ts)按键复用模块级文稿，读取旧键并处理视图退出时的同步。 | 迁出共享文稿与现成视图，宿主明确提供文档作用域、持久草稿存储和可选产品动作。两个宿主各自的同名文件及迟到转换必须可区分。 |
| [EditorRuntime](../../../packages/editor/src/runtime.ts) 已拥有 job、快照、最后成功记录和导出。它接收授权、文件定位／材料、受管命令与分段导入端口。[人工装配](../../../apps/kernel/src/manual.ts)把它们映射给 broker，同时构造项目、库、程序及报告等能力。 | 可移动写作装配并复用现有接口；把整个 ManualApplication 作为独立消费者的启动条件会引入无关模块。 |
| [编辑器 manifest](../../../packages/editor/package.json)同时声明 React、平台和仓内 Quarto alias。`dist/visual.d.ts` 的来源还引用仓内的 `editor` 类型。[可视构建](../../../packages/editor/build-visual.mjs)已将前端 JS 打包、将 React 外置。 | 单有子路径导出不足以按需安装。候选须让外部 TypeScript 解析完整声明，并能脱离 monorepo 运行 CSS、预览 worker、转换资源及 PDF 视图。 |
| [报告视图](../../../apps/desktop/src/renderer/src/workbench/reports/ReportView.tsx)组合真实报告 runtime、版本草稿、文件观察、工作台上下文和 composer。[受保护安装](../../../apps/kernel/src/report-installation.ts)按工作机平台、配置、账户及安装记录绑定服务。 | 浏览、筛选、换版可以独立提供；领取材料和发送动作由有相应授权的宿主接入。独立宿主须做同一份报告快照及来源核查。 |
| [打包器](../../../scripts/pack-workspace.mjs)按已支持包复制输入、锁定 workspace 依赖并核查产物。[桌面打包](../../../apps/desktop/package-runtime.mjs)另处理解包后可执行的 Typst 及许可。 | 不能直接套用纯 UI 包清单。要区分构建依赖、候选自带的运行资产、宿主提供的外部工具和已安装报告服务，并从最终安装位置定位它们。 |

## 已有运行证据与结论

[产品标签装配](../../../apps/desktop/src/renderer/src/workbench/shell/workbenchTabViews.tsx)经资源描述及写权限选择模式，已核对的范围如下。扩展名用于选择能力，实际读取与保存仍由资源权威核查。

| 稿件 | 可复用的写作与预览 |
| --- | --- |
| Markdown、QMD | 源码／可视编辑及未保存草稿预览；完整 HTML、PDF、DOCX。QMD 视图另外提供 LaTeX／Typst PDF 引擎选择。 |
| LaTeX、Typst | 原生源码及已保存工程的 PDF。Typst 的[语言路由](../../../apps/desktop/src/renderer/src/workbench/editor/language.ts)现只返回语言名，未提供专用高亮扩展。实施时须按正式规格核对语法呈现，仅检查状态栏标签不能证明高亮可用。 |
| BibTeX、脚本及其他受支持的 UTF-8 文本 | 沿原语言支持进行源码编辑。书目与图片作为工程依赖按范围取用。 |
| HTML | 普通 HTML 走原资源阅读与获准的源码操作；完整核准的报告才可打开交互视图。 |

- 既有写作测试和交付覆盖 QMD 学术内容往返、未完成的可视转换、Quarto 输出及多文件 TeX。Typst 交付另验原生稿、QMD 双 PDF 引擎、缺包与旧成果。普通预览用草稿，完整编译用已保存工程，这个区别决定了仓外样本须保留两个不同的版本标记。[写作开发入口](../../../docs/development.md#科研写作与排版) · [Typst 交付](../archive/2026-11-22-add-typst-authoring-and-rendering/delivery.md)
- Linux 产品已有通用 HTML／JS 报告的真实系统服务、隔离程序、浏览器及 Electron 证据，待核的是仓外宿主能否沿同一受保护入口操作。没有绑定该服务的机器只能验证不可用路径；已有通过记录和模拟帧均不能代替仓外正例。[报告交付首节](../archive/2026-11-02-add-interactive-research-reports/delivery.md) · [真实产品夹具](../../../tests/fixtures/report-product/README.md)
- Quarto 已有固定提交、MIT 来源和配套 writer。仓库还记录了 RIS writer 的专用补丁及外部分发限制。项目书目读取／排版与库级 RIS 导出是不同使用路径，打包按实际调用闭包核对，保留 Scholoom 原导出及其来源记录。[Quarto 来源](../../../packages/editor/UPSTREAM.md) · [RIS writer 来源](../../../packages/editor/third-party/ris-writer/README.md)
- 本次源码调查足以确定服务、界面与宿主三方职责。[初设 W-04 至 W-06](../../../docs/initial-spec/workbench.md)已指向正式规格。下一步是从已知入口取得基线，再用安装产物验证；工具版本、安装权限与操作系统能力按实施时的实测登记。
