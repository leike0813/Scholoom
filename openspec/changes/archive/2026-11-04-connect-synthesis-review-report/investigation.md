# 调查依据

## 当前事实与复用选择

- `project-literature-synthesis.ts` 的版本1把真实 ToolMessage 还原为内容读取范围，按角色串行条件保存，经 InstructionSaver / interrupt 接续；新增人工审核会改变持久状态，采用整体版本2。
- `report-codec.ts` 已提供共同头部编码；`report-contracts.ts` 规定清单、对象及桥容量；ReportView / report-context 将可信清单对象和声明来源交共同 composer，持久 InstructionContext 已传给 GraphFactory.resume。
- 报告 `state` 是展示草稿，不能作科研决定权威；采用共同显式对象选择，经原指令保存人工快照，再交综合节点。
- `GraphDeliveryChecks` 已核 declared roles 与 emitted roleResults 并集，无需更改。现有图允许渐进取材；审核之后新增材料必须再次审核，不能绕开选定集合。
- report-product runner 使用静态产品、真实系统报告安装及双宿主，只在外部模型 HTTP 替换；普通 UI config 会启动 Vite，因此本次扩展静态夹具。
- 本树无 CodeGraph；项目技能路径缺失，使用 `/home/joshua/.cc-switch/skills/codebase-design/SKILL.md` 副本。经验检索无匹配。

```mermaid
flowchart LR
  Agent -->|源码流程请求| Harness
  Harness -->|原身份| Synthesis
  Synthesis -->|资源端口| Materials
  Synthesis -->|条件保存| Projects
  Projects --> ReportView
  ReportView -->|可信清单对象| Composer
  Composer -->|持久InstructionContext| Harness
```

## 结论与承接

以上为源码阅读，尚非实跑。复用现有图的保存队列及等待，不增加领域记录、库迁移或通用报告业务规则。选择只依赖原报告Evidence及已核对象；报告模型文字不授予权限。后续以隔离内核和系统报告双宿主实跑核对当前安装资格、恢复和实际产物。
