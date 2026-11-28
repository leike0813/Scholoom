# 可嵌入的文献管理界面

## Why

基础文献库已能在另一个仓库录入题录、保存附件并按原身份读回。想在自己的软件里加一个文献标签页，今天仍要移植 Scholoom 的桌面组件、草稿作用域和详情栏，或者重新写一遍管理界面。编辑器与工作台外壳已经独立交付，现在可以用一个没有这两者的宿主检验文献界面的最小依赖。

## What Changes

- 提供可选的 React 包 `@scholoom/library-ui`。宿主给它挂载位置、已绑定的人工文献操作和界面实例范围，即可分页查找、录入和更正题录、摄取并取回托管附件。基础库继续支持纯 Node 调用。
- Scholoom 通过同一入口装配这段人工路径。右栏、上下文贡献、阅读器、全文检索、引用输出和科研动作按现有产品配置接回。独立宿主可在本地呈现详情。
- 以仓外安装的本地候选验证；消费方维护自己的应用入口。库与编辑器之间的引用插入、第三方 Agent 接入和科研 Graph 装配分别有独立的验收路径，留待后续变更。

## 完成判据

1. 仓外宿主在 Chromium 与真实 Electron 挂载相同界面，通过真实库录入 CSL 题录、更正字段、挂接托管附件。重启后按原身份查回，下载的字节与输入文件一致。实际生产安装可省去 Scholoom 桌面、工作台外壳、编辑器、Agent 和正文解析引擎。
2. 两个界面基于同一题录修订更正，后提交者能核对冲突和自己的草稿。只读宿主可查询；撤权后旧选择及在途读取不能交付新的附件内容，操作也不能自行提升授权。
3. 纯 Node 消费方继续单装基础库。Scholoom 双宿主在原位置使用同一套题录与附件交互，原有草稿、右栏详情、阅读和会话上下文接续通过定向回归。

## Capabilities

### Modified Capabilities

- `module-runtime` 增加与现有「独立消费基础文献库」相配的可选管理界面消费契约。题录及附件的数据规则仍由 `literature-catalog`、`literature-attachments` 维护。

## 决策与授权依据

沿用[独立消费者](../../../.scratch/reusable-workbench/issues/01-consumer.md#answer)、[文献库与编辑器分工](../../../.scratch/reusable-workbench/issues/05-domains.md#answer)及[分发决定](../../../.scratch/reusable-workbench/issues/06-delivery.md#answer)。用户本轮要求起草 change；既有 npm 公开发布授权覆盖首批四个基础包。
