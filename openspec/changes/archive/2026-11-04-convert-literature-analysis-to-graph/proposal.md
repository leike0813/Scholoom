# 文献分析流程转换与接入

## Why

本项目已有材料读取、科研图与模型执行基础，但材料分析方法主要保存项目报告，尚未承接 zotero-agents 核心 literature-analysis 的完整分析流程。用户要求以新增 skill-to-graph 技能转换该流程并实际测试，形成后续库级 Digest 的可验证方法基础，避免只迁入提示词或以结构检查代替科研效果。

## What Changes

- 固定并完整快照源 literature-analysis 包，建立输入输出、七阶段、批次委派和恢复契约映射。
- 生成独立 Python LangGraph 应用及 Python、CLI 入口，固定控制进入图，自主判断进入局部节点。
- 对齐 Scholoom 的材料身份、模型配置、授权及成果记录；源 runtime SQLite 只承载源流程内部过程，不另建领域事实权威。
- 以隔离样本执行，区分确定性检查、替身接线、真实模型质量和产品入口证据。

## 完成判据

转换包可加载并执行完整分析与 score_only，保留源失败及修正路径、batch 权限和主执行者唯一提交。Python 与 CLI 共享图装配并各有执行证据；产品接入及真实论文质量分别验收，不用独立 Python 实验代替生产接入。

## Capabilities

### Modified Capabilities

- `research-capabilities`：显式文献分析流程、实际分析成果与来源核查。

## 决策与授权依据

用户明确新增并指定 skill-to-graph，随后确认执行下一阶段计划。沿既定业务 Graph 与原项目抽取规则实施，保持本项目引用异常暂停语义。依赖安装尚需本轮明确确认，已异步询问；不操作真实用户库、Git 历史或其他工作树。
