# 调查依据

## 当前事实与复用选择

基线为 `0fb36b2`。前一变更已从 npm 的实际包完成独立文献库验收；记录中的 Linux x64、Node 24 结果仅涉及首批四包。[归档交付](../archive/2026-11-23-standalone-library-consumption/delivery.md)

```mermaid
flowchart LR
    K["KernelApplication"] -->|注入模型与多个领域端口| H["Harness"]
    H -->|会话与执行记录| R["HarnessRecords / project.sqlite"]
    H -->|科研提示、工具与执行配置| A["RemoteAgent"]
    A -->|受管子进程与 IPC| W["startExecutionWorker"]
    W -->|创建具体模型| M["createExecutionModel / ChatAnthropic"]
    W -->|请求工具或模型名额| A
```

- [普通会话装配](../../../packages/harness/src/runtime.ts)要求研究、文献和项目端口。工作流发现、项目任务、Zotero 工具及科研提示与通用会话循环位于同一个包。仅删除 manifest 依赖解决不了这些语义耦合。
- [模型构造](../../../packages/models/src/execution-model.ts)在受管执行侧使用 Anthropic 协议，并逐次获取请求名额。[执行驱动](../../../packages/harness/src/execution-driver.ts)直接导入该构造；[模型描述](../../../packages/protocol/src/models.ts)带 endpoint 和 apiKey。即使宿主替换配置，仍不能仅凭自有适配运行其他协议。普通与已注册图的 Agent 节点复用同一 worker。
- [目录后端](../../../packages/harness/src/project-backend.ts)已实现读取、搜索、写入及修改依据校验，但绑定 `ProjectFilePort` 和项目授权。[宿主接线](../../../apps/kernel/src/application.ts)提供该端口以及会话观察投影。这解释了为何要覆盖两个消费方：只读草稿不能通过这条目录路径取得。
- [记录仓储](../../../packages/harness/src/records.ts)用 `fileMustExist` 打开数据库。已有[模块测试](../../../tests/kernel/harness-module.spec.ts)手建表；项目正式迁移由内核维护。独立消费者需要一个能从空目录初始化的入口，同时兼容已存在的项目容器与 checkpoint。
- [包声明](../../../packages/harness/package.json)有 Node 与执行入口，当前为私有 workspace 包，强制引入 models；框架为 Deep Agents 1.15.0、LangGraph 1.5.0、better-sqlite3 12.11.1。沿用现有框架和许可。通用会话及宿主自有适配应能省去产品模型配置、业务包与界面。框架本身的传递依赖以实际安装树为准。

## 影响方案的未知项与实验

本轮依据为仓库静态调查。上一变更的发布证据不能证明 harness 候选可运行。具体原生绑定、静态 worker 入口及 checkpoint 资源是否随包可用，由两套仓外消费夹具实际加载；取消与已受理操作的竞争由现有执行测试与受控慢模型核对。选用本地 tarball 足以验证本次接口和依赖设计，新增包的发布渠道不影响实施路径。

## 结论与承接

保留现有进程、会话仓储、工具收据和执行图。把产品装配移到受信宿主，把 worker 的模型构造变成受信入口的选择。首次独立使用和既有 Scholoom 项目的重开必须分别验证。
