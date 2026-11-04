# 调查依据

## 当前事实与复用选择

源包为 zotero-agents 中独立 literature-analysis 仓库，提交 c5951a302ef052dee67f8acec2ca570eda4b7851，runner 1.2.0，AGPL-3.0。inspect 已通过，copy 已完整复制到 packages/research/workflows/literature-analysis-graph/source/literature-analysis；原仓库未修改。七阶段将语义判断交给模型，确定性归一化、校验、SQLite 与模板渲染归源脚本。完整输入仅 source_path/language/score_only/identifier；runtime 路径及模型配置属于运行封装。

```mermaid
flowchart LR
  Input[源文献与四项业务参数] --> Init[init_runtime]
  Init --> Plan[persist_analysis_plan]
  Plan --> Digest[persist_digest]
  Digest --> Score[persist_literature_score]
  Init -->|score_only| Score
  Score --> Ref[persist_references]
  Ref --> Citation[persist_citation_analysis]
  Citation --> Render[源 runtime 渲染]
  Score -->|score_only| Render
```

本项目 material-analysis 是 agent 方法，尚非该七阶段生产图；已有综合图使用 TS LangGraph 与共同 harness。源包测试提供渲染和 score-only 样本，但不能证明实际模型分析质量。研究领域记录与文件权威继续归 Scholoom，源 SQLite 仅服务独立转换验证的内部过程，不直接替代库 schema。

## 影响方案的未知项与实验

共享 Python 环境缺少 LangGraph。用户已明确允许缓存目录隔离安装验证依赖；环境位于 /home/joshua/.cache/scholoom/literature-analysis-graph/venv。真实模型明确指定 MiniMax M Plan 中国区、MINIMAX_CN_API_KEY 与 MiniMax-M3.1-Flash，复用本项目 https://api.minimax.cn/anthropic 端点。

## 结论与承接

先落实保真 Python 转换，按源职责保留运行时脚本和有界子任务。产品接入须单独沿既有受管执行、资源、模型与领域接口实施，不用复制的 SQLite 冒充库知识权威；该项单列 tasks。依赖加载、源失败、真实模型内容与产品入口均由实际验证承接。
