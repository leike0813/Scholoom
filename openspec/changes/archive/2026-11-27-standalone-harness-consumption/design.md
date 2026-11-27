# 实现设计

## 变更总览

```mermaid
flowchart LR
    T["终端宿主"] -->|选择目录工具、配套模型| H["公开 Node 会话入口"]
    E["嵌入宿主"] -->|选择草稿操作、自有模型| H
    K["Scholoom 内核"] -->|装配领域工具、科研图及项目仓储| H
    H -->|保存指令、消费确认与运行状态| S["HarnessRecords 与 checkpoint"]
    H -->|准入和监督| W["受管执行 worker"]
    W -->|有界 IPC、按次申请模型名额| H
    W -->|使用受信入口注册的工厂| M["所选模型适配"]
    H -->|绑定实例与能力范围| B["broker"]
    B -->|调用时核权| D["目录、草稿或 Scholoom 领域提供者"]
```

## 方案与接口

**会话与存储。** 在 `@scholoom/harness/node` 上提供一个面向受信装配者的会话入口。宿主给出工作域、私有状态位置、模型及所选工具；创建或打开会话后，用同源的会话和指令身份发送、读取快照、有界订阅、取消、关闭。区分订阅解除与宿主关闭。沿用 `Harness` 的受理、实际进程归属、收据和 checkpoint 逻辑。独立模式从 harness 自有表定义生成初始化资源；产品模式继续由内核管理物理容器迁移，通过现有 `HarnessStorage` 打开原表。对既有不兼容存储报告原因并保留原件，不能把打开失败当作首次创建。公开入口不要求消费方手写 SQL 或实现科研空端口。

**工具与数据。** 工具组在受信宿主注册，描述与参数来自相应操作声明；worker 可见清单和实际可调用范围来自同一次选择。调用回到宿主，绑定当前运行实例，再经 broker 到所属领域核查授权、依据和效果。为 SDK 内置的文件、委派与执行工具同样应用选取范围；嵌入宿主不配目录时仍可运行普通会话。保留执行所需的私有临时空间，与用户可访问的目录分开。将 `ProjectBackend` 中通用的搜索、读取及修改前依据处理与实际文件提供者分开：Scholoom 继续使用原项目文件端口；独立目录组合使用宿主选定的根及平台文件能力，复用已有路径、身份及条件写入保护。读、搜索、创建、覆盖分别检查权限，拒绝链接逃逸和过期依据。草稿读取及版本由消费方负责，harness 只保存工具收据。

**模型与进程。** 保留静态 worker 入口、`ExecutionGraphs` 及受管 IPC。在 worker 启动时注册可信模型工厂，宿主绑定适配标识和本次执行的模型选择。跨进程仅传经 schema 校验的初始化数据；客户端及模型均不能指定可执行模块路径。将供应商专有配置、凭据读取、错误翻译和 SDK 构造留给适配。公共契约沿用模型标识、支持的能力及准入/释放操作，往返凭据仅限必要的私有执行通道。新增适配不用修改公共 provider 枚举或源码，既有 Scholoom 配置与旧记录照原语义读取。普通会话、压缩及图内模型均用同一准入，按实际请求计费额，重试重新申请，流结束、失败、取消或进程退出时释放相应名额。宿主实现的适配属于受信代码。

```mermaid
sequenceDiagram
    participant C as 消费宿主
    participant H as Harness
    participant W as 执行进程
    participant D as 宿主领域
    C->>H: 发送带稳定身份的指令
    H-->>C: 持久受理回执
    H->>W: 启动受管执行与所选工具
    W->>H: 为实际模型请求申请名额
    H-->>W: 授权与预算检查结果
    W->>H: 申请调用选定工具
    H->>D: 持久记录后以有效身份调用
    alt 领域确认效果
        D-->>H: 结果与实际依据
        H-->>W: 持久确认的结果
    else 取消与调用竞争
        C->>H: 取消当前执行
        H->>W: 撤销新动作资格并停止
        H->>D: 核查已受理效果
        H-->>C: 已确认的收尾或未知状态
    end
```

**产品接线。** 内核在自己的装配层提供科研提示、研究任务、文献、程序、Zotero 及注册图所需的材料核查和回执。执行器继续负责指令消费、预算与收据；对旧执行按原调用身份找到领域核查入口。保留产品的 `session.send`、订阅及工作台快照。产品与仓外夹具都调用新的公开入口；两者共享同一个执行循环。

## 文件变化

| 位置 | 实施内容 |
| --- | --- |
| `packages/harness/src/{node,runtime,records,schema}.ts`、该包初始化资源 | 导出普通宿主入口，收拢会话装配、订阅和独立存储初始化。现有项目继续使用原容器。 |
| `packages/harness/src/{execution-driver,remote-agent,project-backend,files}.ts`、`packages/platform/src/resources.ts` | 注入 worker 模型工厂，按实际选择约束工具和文件后端；复用平台范围校验，必要的目录写操作留在平台适配。 |
| `packages/harness/src/{task-tools,zotero-tools,program-tools}.ts`、`apps/kernel/src/{application,execution-worker,execution-graphs}.ts` | 将产品工具构造和核查迁至产品装配，删除原位置的重复实现；保持图版本、委派和项目授权路径。 |
| `packages/models/src/{execution-model,execution}.ts`、`packages/protocol/src/{models,execution-graph}.ts` 及相关执行契约映射 | 将内置供应商接成可选适配，同源校验普通/图执行初始化和准入；修改声明后用现有生成入口同步映射。 |
| `packages/{harness,models}/package.json`、相关 tsconfig、`architecture.json`、根 `package.json`、`scripts/pack-library.mjs` 旁的候选打包入口 | 消除 harness 对产品模型实现的强制依赖。复用清洁构建、内部版本替换及完整性检查，保留原文献库打包命令行为。 |
| `tests/kernel/`、`tests/types/contracts.ts`、新增 `tests/fixtures/standalone-harness-consumer/`、`docs/development.md` | 扩展现有验证，从包名编译消费端并运行两个独立安装组合。更新开发说明中关于 harness facade 待迁入的现状与新的宿主接入方法。 |

## 验证与风险

以隔离数据目录上的实际进程、文件及持久回执为依据。复用 `harness-module`、`project-backend`、`execution-isolation`、`harness-recovery`、`model-admission-integration`、`registered-graph` 及真实 CLI 路径。用受控模型验证一次工具往返、流式输出、撤权、额度拒绝和取消释放，独立核对输入材料、落盘内容及旧会话身份。Scholoom 使用改动前的隔离项目和 checkpoint 复验；保持历史可读，不自动重放未知副作用。

在工作区外从空目录按版本安装候选，编译消费端类型，记录锁文件及生产依赖树。检查真实 worker、SQLite 原生绑定、初始化与 checkpoint 资源，并核对内部依赖的版本和实际导出。首批已发布的 protocol 等包必须按已打包内容检查子路径；如需新契约，提供同批新版本候选，不能假定仓内 manifest 等于已发布内容。受控模型验证宿主契约；记录实测操作系统、Node 和 ABI。科研质量评估、其他平台及新增包公开发布各自另行验收。
