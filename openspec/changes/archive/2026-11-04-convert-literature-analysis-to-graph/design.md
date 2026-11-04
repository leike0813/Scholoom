# 实现设计

## 变更总览

```mermaid
flowchart LR
  Python[Python 调用] --> Graph[七阶段 StateGraph]
  CLI[LangGraph CLI] --> Graph
  Graph --> Runtime[完整源快照 run_analysis.py]
  Graph --> Semantic[职责限定的模型判断]
  Semantic --> Model[MiniMax 中国区实际配置]
  Semantic --> Batch[仅本批次的独立模型请求]
  Runtime --> Internal[源过程 SQLite 与模板]
  Runtime --> Artifacts[公开产物]
  Host[Scholoom 受管产品执行] --> Product[TS业务图]
  Product --> Agent[共同AgentConsumer与模型预算]
  Product --> Bridge[受管确定性Python桥]
  Bridge --> Runtime
  Product --> Domain[所属领域保存及核查]
```

## 方案与接口

Python 应用只提供一份图装配，CLI 工厂共享它。业务输入保持源四字段，运行配置显式提供工作目录、模型、端点、凭据环境变量和预算；恢复使用已固化 db_path，不能改写源已保存配置。节点职责按七阶段划分；runtime 结果指示后续合法阶段，错误停止时返回源输出 schema 的失败结果。正式修正允许显式选择原阶段并带入原 runtime 依据，源校验决定是否受理。

runtime adapter 通过当前解释器调用快照脚本，在实际 working_dir 执行，保存语义 payload 后提交，禁止模型执行任意 shell 或写 DB。节点只提供适用 reference 指导及当前原文/表单；批次子请求只接收 runtime 指定的 batch，不取得全量论文或其他 batch。真实模型显式使用 ChatAnthropic 的中国区兼容端点，技术重试默认0，凭据只从指定环境变量读取。

产品接入继续使用已有 harness 的执行身份、预算、取消与领域成果核查；独立 Python 转换不改变现有科研图目录，生产接入在本变更任务2.1有独立完成判据。复用现有接口，不添加另一套长期 Agent 会话或库记录。

### 产品接线

生产图沿既有 TypeScript GraphFactory 注册；语义请求经 AgentConsumer 使用所属模型与根预算。Python 仅提供源 runtime 的初始化、准备、正式提交和渲染，不取得模型凭据。独立 Python 图继续作为转换成果与行为参照，两端共用源 runtime、表单映射和节点素材。

内部 research.literatureRuntime 是窄操作，固定 command 与源 stage，客户端不能选择解释器、脚本、工作目录或环境。harness 只给源码注册文献分析图绑定该端口，经 broker 交给 research 的受控原生适配器。宿主显式提供已准备的 Python；不隐式采用开发缓存路径或安装依赖。每条命令由 runCommand 和共享 ProcessReservation 承载，结束核对完整停止；signal、身份及材料授权在准入后和返回前复查。

受管控制进程的正常退出需等宿主收到最终停止回执并关闭IPC；发送回调不能代替接收确认。该共同修复位于 platform/processes.ts 与 process-controller.ts，以宿主繁忙时已自然退出的短进程验证，失联无回执继续保留未知和占用。

过程目录按宿主绑定项目／会话／原图指令划分，使用私有文件。每个 operationId 保存完整请求与 pending／已知结果；相同请求查原结果，不同参数不能抢用，未知效果不自动重放。初始化只接受当前受理材料的 ResourceEvidence，宿主经共同资源端口分段读取有界快照；后续取材、模型调用和保存继续核对原身份与basis。首批保存项目文件，不声称已有库级Digest。输入支持单篇已登记文本或PDF，过大材料明确拒绝。

桥输出准备好的局部模型请求及源预切批次；TS图在独立节点上下文获得语义草稿，Python只做形状合并、源校验及渲染。共同表单映射提取到node_contract.py，确定性桥不加载模型SDK。计划／Digest／评分／reference／citation为显式阶段，score_only旁路仍生效。批次只取自身包与前次草稿，全局引文节点另取得主执行上下文与已完成批次判断。保存前将候选和每项操作身份落checkpoint，复用resources.creation/create及实际读回；失败或来源删除进入原图等待，不换材料或静默重跑未知提交。源版本对零参考条目不能推进的情形保持明确等待，不伪造空成果。

新增协议／原生适配／graph及其调用方的精确范围：protocol/literature-runtime.ts、research-module-contracts及execution-contracts、生成类型；research/literature-runtime.ts与包构建资源；harness的可信回调及RemoteAgent分派；kernel宿主装配和research-graphs/literature-analysis.ts。验证先沿窄runtime接口与研究请求产品入口，复用已有资源／执行夹具，不测试私有结构或提示全文。

## 文件变化

- 新增 packages/research/workflows/literature-analysis-graph：完整 source、skill_graph/graph.py、runtime.py、model.py、langgraph.json、pyproject.toml、README.md 与契约映射。
- 增加明确行为测试，复用源合成样本验证 score_only、失败与输出，不静态断言指令文本。
- 生产接入修改 apps/kernel/src/research-graphs、packages/research 相关描述、harness 必要受管接线及 tests/kernel、tests/ui 现有夹具，实际文件在接入前按当前接口精确核对。
- 开发入口、来源许可及交付说明随实际证据更新；不改源包、不覆盖已有运行产物。

## 验证与风险

inspect/copy/check_graph 按技能执行；固定版本 Python 环境在缓存目录，声明依赖不在项目内安装。先跑源既有测试、生成图的错误/score_only/完整分析替身，再验证 Python 与 CLI 两入口。实跑使用用户指定 MiniMax 和隔离公开论文，独立审查产物与原文。首次失败与修正分别保留，记录模型、调用与耗时。CLI 测试服务为本轮专属端口，结束只停止自有进程。源后台不询问用户，产品引用异常在进入分析前及取材时沿本项目权限/身份规则处理，不能以源默认行为绕开。
