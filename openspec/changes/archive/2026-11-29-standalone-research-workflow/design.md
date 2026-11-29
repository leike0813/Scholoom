# 实现设计

## 变更总览

```mermaid
flowchart LR
    H["宿主装配"] -->|选同一图版本| W["受管 harness worker"]
    W -->|分析桥与受限领域操作| R["科研运行时"]
    R -->|实际角色文件| P["可信项目"]
    H -->|明确接纳请求| A["AnalysisAcceptance"]
    A -->|发布回执| L["原文献库"]
    A -->|采用指针| P
```

## 方案与接口

将单篇分析图工厂和清单移出内核私有目录，作为选装工作流包导出；共享实现只维护一处。宿主与执行进程显式注册同一图 ID、版本和状态格式。产品注册表继续组合其余图。宿主提供经 broker 的材料、项目文件、科研记录及接纳端口，绑定模型准入、可信项目、原库和受管 worker，消费方拥有启动入口。通用 harness 与基础库均可省去图包。

保留 LiteratureRuntime 与图资源的版本绑定、Python 运行条件和角色文件实际保存依据。复用原 requestGraph 与 AnalysisAcceptance 的业务实现；将产品接线中不可复用的宿主职责通过所选契约暴露。项目采用文件和库回执分别恢复。仓外以受控模型响应、真实 Linux 执行进程和 Python 分析桥检验评分模式，产品用既有全量分析用例保护同一图的另一分支。

```mermaid
sequenceDiagram
    participant H as 消费宿主
    participant W as 已注册执行
    participant P as 项目与科研记录
    participant L as 原库
    H->>W: 在原项目受理图请求
    W->>P: 核查材料并保存实际角色文件和关联
    H->>P: 明确接纳原调用与用途
    P->>L: 核对出处、授权与修订并发布
    alt 已取得库回执
      P-->>H: 库结果及独立的项目采用结果
    else 回执不明
      P->>L: 按原请求只读核查
    end
```

## 文件变化

新增选装工作流包 `packages/research-workflows/` 及仓外消费夹具，迁移单篇图工厂及节点素材引用。产品的 `research-graphs/index.ts` 从新包登记，现有 `execution-graphs.ts` 仍供内核与 worker 共享。`@scholoom/projects/container` 导出原项目容器初始化及迁移链，供两种宿主装配。复用 `packages/research/src/analysis-acceptance.ts` 和 `packages/research/build-resources.mjs`，打包候选包含部署需要的 Python 桥、图资源、迁移和来源许可。接入入口见 `docs/development.md`。

## 验证与风险

在仓外空目录安装，移除源码路径、NODE_PATH 与产品应用依赖，读取真实材料并保存 score/process；重开后以原角色文件、原始样本与独立回执核对库内容。运行产品 literature-analysis 和 analysis-acceptance 的既有用例。输入换版、撤权、重复接纳或部分成功时按原身份核查。缺受管执行或 Python 时保留诊断。外部模型用回环受控响应，结论限集成接线。此路径依赖第一项，不需要 MCP。
