# 调查依据

## 当前事实与复用选择

以下为提交 `8a91db1` 的静态核对，已有运行结论取自注明的交付记录。

[执行注册](../../../apps/kernel/src/execution-graphs.ts) 从内核的[工厂列表](../../../apps/kernel/src/research-graphs/index.ts)一次装入多张图。单篇分析工厂已使用公开的 harness worker 接口，`scoreOnly` 走现有评分分支。调查时工厂位于内核私有目录，现位于[工作流包](../../../packages/research-workflows/src/literature-analysis.ts)。[资源构建](../../../packages/research/build-resources.mjs)把 Python 源码和 skill_graph 一同带进 dist。

```mermaid
flowchart LR
    A["内核宿主和 worker"] -->|同一工厂表| B["ExecutionGraphs"]
    B -->|选版本| C["单篇分析图"]
    C -->|实际运行材料| D["分析资源与受管桥"]
    E["AnalysisAcceptance"] -->|核来源与保存回执| F["库与项目"]
```

## 结论与承接

[接纳服务](../../../packages/research/src/analysis-acceptance.ts)已有 authorize、receipt、publish 和 adopt 端口。[接纳测试](../../../tests/kernel/analysis-acceptance.spec.ts)用真实 KernelApplication、显式 Python 和回环模型，核对 score/process 角色及发布未知。现有[仓外 harness](../../../tests/fixtures/standalone-harness-consumer/README.md)证明了独立 worker 消费。两份证据合起来仍缺仓外图注册到真实入库的整条链。
