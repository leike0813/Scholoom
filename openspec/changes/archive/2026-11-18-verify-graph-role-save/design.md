# 实现设计

## 变更总览

```mermaid
flowchart LR
  G[已登记科研图] -->|resources.verifySave| H[Harness 活动执行控制]
  H -->|可信项目、会话、run| K[KernelApplication 保存核查]
  K -->|修改元数据、创建回执与关联| P[项目模块]
  R[历史交付查询] --> K
```

## 方案与接口

`resources.verifySave` 输入 `{ resource: { ref, basis }, editId }` 或 `{ operationId }`，输出独立保存与关联证明。后一种输入同时返回已登记的原创建回执。协议只允许项目文件引用，禁止请求指定会话或 run。Harness 仅为已登记图装配处理器，使用与当前 IPC 连接绑定的上下文。项目侧读取 `project.editEvidence` 的修改元数据及 `project.creationReceipt` 的原记录，避开历史正文读取及旧创建查询中的关联修复。未完成登记的创建仍待原控制入口核查。普通 Agent 工具、公开 RPC 和历史交付契约维持原入口。

审稿回复规划另有 `priorReviewPlan` 变体。宿主从已受理的当前调用和原计划的 FileEdit 反查旧执行，再通过同一保存接口核对两个成果。授权范围及接续行为见[审稿回复规划设计](../add-review-response-planning/design.md#确认失效恢复)。

```mermaid
sequenceDiagram
  participant G as 科研图
  participant K as 宿主
  participant P as 项目模块
  G->>K: 原修改及依据，或原创建操作身份
  K->>P: 查询同会话 run/fileId 关联与精确 FileEdit
  P-->>K: 现有记录
  K-->>G: 保存与关联分别确认
  Note over G: 缺证据则继续等待，核清后另做正文读回
```

## 文件变化

- `packages/protocol/src/` 的资源、项目与执行契约定义并派生内部查询。
- `packages/harness/src/{runtime,remote-agent,graph-registry}.ts` 仅在已登记图绑定处理器。C 通过源码声明由控制端显式补关联，宿主按原 run 的登记跳过启动扫描中的补链。原图版本不可用时也保留待核关系。C 的创建预查与等待恢复共用只读证明入口；已取消尝试的回执不能被新 run 认领。
- `apps/kernel/src/application.ts` 复用同一宿主核查，回传前复核执行资格和权限；`manual.ts` 提供仅返回原回执与修改元数据的项目查询，`architecture.json` 声明消费范围。
- 既有 `research-graph-worker` 校准与 `research-graphs.spec.ts` 验证真实查询。C 的业务接续由本轮同步后的 C 工作树验收。

## 验证与风险

沿既有真实 worker 更新校准，检验正常保存、关联写入失败、错误依据和旧 run，并确认查询未写入。C 用已有 FileEdit 与关联故障场景验证同一 run 再起 worker 后接续。保存证明是历史事实；当前内容必须按准确依据重新读回。

若关联回执本身未能写入，`artifacts.reconcile` 无法凭路径重建关联。已登记的创建仍可由控制端用原 operationId 经既有 `resources.creation` 核查并补链；无原回执的更新保持待核。
