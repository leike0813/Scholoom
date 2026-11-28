# 独立编辑器消费

## Why

其他产品如今可以安装工作台外壳，但上一阶段的文稿和预览由样例宿主自行实现。真正的写作体验仍散在桌面文件视图、内核人工装配和编辑器包中。一个新产品需要能带上自己的文档和窗口，直接复用 Scholoom 的编辑、排版与交互报告；只需要转换或排版的调用方也应能单独安装服务。

## What Changes

- 从可信 Node 宿主公开编辑服务，从 React renderer 公开可选的现成写作及报告视图。两端沿用同源文档、资源、排版及报告契约，宿主绑定文档范围、读写权限和通信。消费方提供应用入口，可装配现有工作台外壳。
- 将当前源码与学术可视编辑、草稿实时预览、保存后完整排版和显式导出接入同一文稿。交互式 HTML 报告沿已有受保护执行路径呈现、更新并处理用户选择。Scholoom 通过相同公开入口接回文献、选区、Agent 与科研动作。
- 生成仓外本地候选，区分候选自带资源与宿主工具或受保护服务。目标环境先取已有实际交付依据的 Linux x64。

## 完成判据

1. 仓外纯 Node 工程只装服务，通过文档授权和受管工具读取一份已保存稿件并导出可读产物。服务生产依赖树可省去 React、界面、桌面产品、文献库和 Agent。
2. 仓外 React 宿主装上外壳与现成编辑器，在浏览器及真实 Electron 编辑同一文稿、撤销、查看未保存预览、条件保存、完整排版、显式导出，再重启宿主从磁盘读回。覆盖 QMD／Markdown、原生 LaTeX 和 Typst 的既有格式能力，以实际产物核对内容和输入版本。
3. 同一消费方在有受保护提供者的目标机上打开已有报告、筛选并选择对象、收到页面更新并恢复原版本草稿；缺少提供者时可查看允许访问的源码并获得原因。Scholoom 产品复验既有报告附加、稿件选区和文献接入。

## Capabilities

### Modified Capabilities

- `workspace-editor` 增加无界面服务、可选写作视图及独立宿主中的报告消费契约。格式、执行和报告生命周期继续引用 [manuscript-rendering](../../specs/manuscript-rendering/spec.md) 与 [interactive-research-reports](../../specs/interactive-research-reports/spec.md)。

## 决策与授权依据

用户在外壳归档后要求起草下一阶段。完整写作产品及可选领域联动见[领域决议](../../../.scratch/reusable-workbench/issues/05-domains.md#answer)，消费方自有入口及按需安装见[消费组合](../../../.scratch/reusable-workbench/issues/01-consumer.md#answer)。沿[交付决议](../../../.scratch/reusable-workbench/issues/06-delivery.md#answer)先验证实际打包产物，本次请求覆盖规划；公开发布及系统级安装另按实际授权办理。
