# 实现设计

## 变更总览

```mermaid
flowchart LR
  Agent -->|自然对话选择版本2| Harness
  Harness -->|原调用| Synthesis
  Synthesis -->|实际读取范围| EvidenceReview
  EvidenceReview -->|共同codec与受保护创建| Report
  Report -->|既有系统隔离| ReportView
  ReportView -->|单个可信对象和有界选择| Composer
  Composer -->|持久指令| Wait
  Wait -->|核原报告并保存选择快照| Synthesis
```

## 方案与接口

复用综合图保存队列、错误等待、原调用和InstructionSaver。以明确源码工厂组合选择审核策略，版本1不装配审核，版本2装配；不按旧checkpoint猜测版本。科研审核模块负责可信页面生成、选择解析及校验，通用报告与harness不认识纳入规则。共同protocol的ReportManifest、ContextItem和GraphWait继续作唯一传输事实源，无需新增通用协议字段。

最多15份候选，每份只展示实际已读的一个有界正文片段，未读范围仍明确。确认对象加所选材料对象共用最多16项上下文；完整报告沿原清单核查全部来源，不重复附加每份材料的资源项。普通界面提供材料标题、摘录、纳入复选框和批注。图从原ContextItem取得报告Evidence，核查存储的原报告与候选清单，不能把对象字符串当资源权限。选择快照与审核报告分别使用`evidence-selection`、`evidence-review`角色，连同report/process一起核查，普通卡片使用中文角色标签。

共享综合实现仅增加明确审核接点：acquire离开取材时先报告等待；采用选择后移除排除来源的历史消息，保留可追溯过程与checkpoint；后续新取材重新审核，不能把含未核材料的模型报告直接保存为最终结果。材料有效性仍沿broker资源端口、模型准入及最终读取核查。

重建模型消息时保留持久用户文字和各附加项的用户批注，不恢复对象语义或旧摘录。版本2首次更新调用开始前已有的报告时，旧正文不能安全重入当前证据范围，保存因此暂停，原文件及候选保留，调用方可另选新报告文件发起调用；本次调用已经生成的报告仍可按当前集合及原回执修订。版本1的既有更新路径保持。

```mermaid
sequenceDiagram
  participant U as 用户
  participant P as ReportView与Composer
  participant H as Harness
  participant G as 综合图
  participant R as 资源权威
  G->>R: 核查实际来源并保存审核报告
  G->>H: 持久interrupt
  U->>P: 选择材料并附加，确认发送
  P->>H: 原报告ContextItem及新指令身份
  H->>G: 原wait匹配接续
  G->>R: 核报告basis及来源，保存选择快照与过程
  alt 有效且非空
    G->>G: 仅选中来源继续综合
  else 陈旧、失效或空选
    G->>H: 保留等待与错误
  end
```

## 文件变化

- `apps/kernel/src/research-graphs/project-literature-synthesis.ts`：复用保存和等待接点，显式工厂组合，保留旧版。
- 新增 `synthesis-evidence-review.ts`：版本2描述与工厂装配所用审核策略、固定有界HTML、原报告选择校验。
- `research-graphs/index.ts`：宿主与worker同源登记两版。
- `workbench/MessageContent.tsx`、`shell/AgentDock.tsx`及`AgentOverlay.tsx`：新增两种输出的科研用户标签，流程进展使用科研语言。
- `docs/ui-design/README.md`：先定义综合审核交互、空选、草稿与共同发送。
- `docs/development.md`：版本、报告入口、快照和诊断入口。
- `tests/kernel/`：复用真实综合夹具，覆盖选择、旧版、失效及恢复。
- `tests/fixtures/report-product/`：扩展静态产品runner与双宿主生产综合用例，外部模型受控，其余真实。
- 本变更规划、tasks及执行后的delivery。

## 验证与风险

直接使用已有Node、tsc、Playwright入口，禁止自动恢复依赖。构建完后固定产物，再串行跑双宿主系统报告测试；相关原综合／报告／交付内核测试、类型与架构守卫。系统安装资格和DISPLAY先预检，不安装或修改系统服务。模型只在HTTP边界受控，不能声称真实模型科研质量。Linux实跑不代表三平台分发。
