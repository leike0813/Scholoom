# 确定通用 harness 的执行接口与业务工具归属

Labels: wayfinder:grilling
Type: grilling
Mode: HITL
Status: resolved
Assignee: Codex，与用户讨论
Parent: [跨产品复用 Agent 工作台的包边界](../map.md)
Blocked by: 01, 02

## Question

宿主如何接入模型、工具和 LangGraph 工作流，使同一 harness 可运行第二种产品？对照已有 executionGraphs 注册入口与 buildAgent 中的任务、文献和 Zotero 接线，分别确定业务规则、资源范围、执行监督、预算和恢复记录归谁维护。用移除科研工具后的一次完整执行检验边界。

## Comments

第一轮用两个消费方检验接口：通用 CLI 在用户选定的目录读写文件；嵌入式 Agent 通过宿主操作读取当前文档，包括尚未落盘的修改。待讨论普通会话的接入层次、宿主如何选择资源访问方式，以及新增模型供应商是否需要改动 harness。

现有宿主已通过[注册入口](../../../apps/kernel/src/execution-graphs.ts)提供科研图，[模型构造](../../../packages/models/src/execution-model.ts)仍有具体供应商实现。执行进程准入、监督及取消沿[既有进程决议](../../runtime-architecture/issues/03-session-execution-processes.md#answer)，执行记录与工作成果的归属沿[持久化与恢复决议](../../runtime-architecture/issues/04-execution-persistence-and-recovery.md#answer)。

## Answer

用户确认以下三项消费接口。

- **会话与工作流。** 普通宿主提供模型、工具和资源范围，经会话接口发送指令、订阅输出、取消和接续。harness 承担通用 Agent 循环。需要固定步骤、分支或人工等待的业务流程由产品注册 LangGraph，与普通会话共用执行监督、预算和取消机制。宿主负责全局准入；harness 保存执行记录，领域保存工作成果并核对已受理操作的实际效果。
- **文件与领域工具。** 目录型宿主可直接选用限定工作目录的读取、搜索与写入工具。嵌入宿主可以只提供当前文档、修改建议等领域操作，由编辑器掌握草稿、版本和撤销。两类接口可以分别使用。已有[项目文件后端](../../../packages/harness/src/project-backend.ts)可作为目录工具的实现依据；现有 [harness 内组装的科研提示、科研工具和文献库工具](../../../packages/harness/src/runtime.ts)应由 Scholoom 侧接入，继续通过宿主绑定身份并由领域核对授权。
- **模型接入。** 消费方可选用配套模型适配，也可提供自己的供应商或内部网关适配。适配承担凭据及供应商协议，按执行需要支持流式输出、工具调用和取消；所有模型调用服从同一宿主准入与执行预算。新增供应商可沿用已发布的 harness。

实施时从两个独立消费者验证。TUI 仅接入普通会话、模型和通用文件工具，在授权目录读取材料、写入摘要，并从磁盘核对结果。编辑器只开放当前文档的领域工具，用磁盘旧稿和内容不同的未保存草稿验证 Agent 实际读到当前草稿。两条路径使用同一 harness，其中一条接入宿主自己的模型适配，以检验替换范围。
