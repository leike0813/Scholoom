# literature-analysis 图

由项目 `skill-to-graph` 转换的 Python LangGraph 应用。源包独立仓库提交 `c5951a302ef052dee67f8acec2ca570eda4b7851`、runner 1.2.0；上层 zotero-agents 当次提交 `2b4d611c8`。源许可 GNU AGPL version 3，应用沿 Scholoom AGPL-3.0-only；完整源快照位于 `source/literature-analysis`。源包完整保留，原 `.git` 文件仅是来源快照资料，不作为运行依赖。源四字段业务输入、七阶段与固定文件保持，框架结果在 `state['result']`；最终 JSON 和文件由源 runtime 渲染。

## 运行

支持应用目录部署；运行前进入本目录，将本目录加入 Python 模块路径。依赖见 pyproject.toml；CLI 与 PDF 是可选运行依赖。应用目录的 `source/` 必须完整携带，不承诺 wheel 包资源部署。凭据由环境变量提供，不复制配置或凭据文件。

```python
from skill_graph.graph import make_graph

config = {"recursion_limit": 100, "configurable": {
    "working_dir": "/absolute/new-run-directory",
    "model": "MiniMax-M3.1-Flash",
    "endpoint": "https://api.minimax.cn/anthropic",
    "credential_env": "MINIMAX_CN_API_KEY",
}}
graph = make_graph(config)
state = graph.invoke({"source_path": "/absolute/paper.md", "language": "zh-CN",
                      "score_only": False, "identifier": ""}, config)
result = state["result"]
```

`source_path` 是论文唯一内容依据，`identifier` 仅用于公开 bibliography 精确查询；其余运行配置不进入业务 payload。新分析使用新工作目录，已有目录必须明确以 `db_path` 接续，不能覆盖原数据库。后续调用保持已固化 source_path/language/score_only/identifier 不变。

`langgraph.json` 的 `literature-analysis` 工厂与 Python 共享装配。CLI 采用已有运行环境中的 `langgraph dev --no-browser --port <独占端口>`，启动前遵循所在环境授权；调用 `/runs/wait`，传 `assistant_id: "literature-analysis"`、`input` 为同一四字段、`config.configurable` 为上述显式配置，响应同样从 `result` 提取。服务负责运行存储，本应用不强制检查点后端。

## 修正与恢复

节点错误返回失败 JSON，`response` 保留源诊断，`last_payload` 保留本次语义提交；不自动补偿或重试模型。明确修正时用同一 `db_path`、`repair_action` 指定源允许阶段，保留先前错误及 payload，模型可据源错误修正重新正式提交。重新渲染使用 `repair_action: "finalize_outputs"`。这是源过程恢复，不能宣称任意崩溃下的外部副作用 exactly-once。运行步数上限属于执行受限，不能当作科研完成。

正式接续优先传入完整的上次 state，并设置 `repair_action`；只传 db_path 会缺少语义失败的原草稿。参考文献每次成功 prepare／submit 的下一批上下文以原子替换保存到过程目录的 `graph_reference_context.json`，新进程可读取它，避免重复 prepare 使已完成的拆分复核失效。数据库提交与该控制记录不是同一事务；崩溃恰好发生在两者之间时需先核查源状态，不能假定任意接续都不重放。

参考文献与引文批次各用独立模型上下文，仅传 runtime 分配批次和实际 language；主图合并并唯一提交。metadata evidence 不提供外部查询工具，批次不获得 DB／shell 写入能力。源 runtime 自身可能按源契约精确请求公开参考文献服务。评分仅读取归一化原文与本次锁定表单。

参考文献 core 的模型草稿可以用 `reuse_prepared_authors:true` 选择已选解析候选的作者数组，并省略 `authors`；应用原样复制该数组，去掉这个框架字段再正式提交。需要修正漏姓等内容时，模型使用 `reuse_prepared_authors:false` 并显式提供 `authors`。这项适配只落实候选选择，不证明候选正确；原文与独立内容审查仍是验收依据。

产品图 `scholoom.literature-analysis@1` 由 TypeScript LangGraph 实现，语义经共同 harness，`product_runtime.py` 只通过 stdin 接收宿主绑定的 initialize／prepare／submit／artifacts。两端共用 `node_contract.py` 的确定性表单映射；该桥不导入 LangGraph 或模型 SDK。源包及桥随 research 构建复制到 `dist/literature-analysis`，解释器由宿主配置，产品入口见项目开发说明的“科研 Graph”。过程和最终成果均有原操作身份，未知操作不自动重放。

完整分析要求源 runtime 能完成 reference 与 citation 工作集。当前源版本在无参考条目的材料上可能停在 reference 阶段，产品图明确等待，不编造参考文献或返回成功。固定源版本的内容质量限制随独立审查保留；用户已接受本次真实样本，具体范围见 OpenSpec delivery。

确定性检查、源既有测试、生成图测试、真实 MiniMax 分析与 Scholoom 产品接入分别记录在所属 OpenSpec delivery。项目成果接入不表示已经完成库级 Digest 管理。
