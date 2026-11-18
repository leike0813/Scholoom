# 调查依据

## 当前事实与复用选择

- F 工作树基于 `62adea2`。`KernelApplication` 的科研交付核查已经用 `files.edit` 核修改后的 Evidence、文件和可信执行来源，并用带 `runId/fileId` 过滤的 `project.artifacts` 核实际关联。
- C 工作树的 `review-response/graph.ts` 已持久保存候选与原依据。修改回执丢失时，它使用有界 `files.changes` 和精确 `files.edit` 识别原修改，继续等待关联证明。既有 `artifacts.reconcile` 能按原回执补关系，属于控制端写操作。
- `Harness` 为已登记图的 worker 持有可信执行上下文。普通等待接续沿同一 run，更换 worker 实例；子执行与普通 Agent 没有注册图专用控制处理器。

```mermaid
flowchart LR
  R[宿主科研交付查询] -->|现有规则| P[files.edit 与 project.artifacts]
  G[C 图的未知恢复] -->|有界原编辑核查| E[文件历史]
  G -.->|当前缺口| P
  H[控制端 artifacts.reconcile] -->|仅补原关系| P
```

## 结论与承接

宿主复用原规则。worker 提交具体修改与资源依据，原项目、会话、run 和当前实例取自可信上下文。F 用真实控制路径检验核查，C 验证冻结候选、会话等待和业务继续。
