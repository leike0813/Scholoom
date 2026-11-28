# 第三方 Agent 只读查询独立文献库

## Why

文献库服务和管理视图已有仓外消费者。第三方 Agent 还需要受控的协议入口，才能查询获准接收的文献。库当前的全库开关和内部工具可见性都不足以表达某个外部调用方可以接收哪一份题录。

## What Changes

提供可选的只读文献 MCP 适配。消费者自行编写进程入口并选择 stdio 或 Streamable HTTP，初批提供有界题录列表和单条题录详情。附件原件、写入和向内置 Agent 提交工作请求另有各自的领域要求。

## 完成判据

从仓外安装产物启动真实客户端，沿两种传输读到同一原库的题录。验证两个调用方的不同接收范围、在途撤权和越权拒绝。单独安装基础库可以省去 MCP 依赖，查询宿主可以省去 harness。

## Capabilities

### New Capabilities

- `external-library-query` — 外部调用方按身份、库、操作和接收方范围查询书目元数据。

## 决策与授权依据

[独立文献库](../../../.scratch/reusable-workbench/issues/05-domains.md#answer)和[外部接口 Q3–Q7、Q10](../../../.scratch/runtime-architecture/issues/07-external-interfaces-and-extensions.md#answer)。接入第一项的契约入口，可与科研图并行。 本次用户请求授权起草规划工件。
