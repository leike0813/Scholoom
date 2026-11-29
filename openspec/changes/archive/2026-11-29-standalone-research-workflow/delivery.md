# 实际交付与交接

## 当前状态与成果

用户通过 apply 授权实施。本次先在原产品入口建立单篇文献分析基线。固定合成原文导入隔离文献库，可信项目经 `research.requestGraph` 运行 `scholoom.literature-analysis@1`，图状态格式为 `1`。评分和过程实际写入项目，显式接纳后产生库修订和项目采用文件。[基线测试](../../../tests/kernel/analysis-acceptance.spec.ts)

单篇工厂现由 `@scholoom/research-workflows` 导出。产品宿主、产品 worker 和仓外宿主使用相同注册。原图文件、项目容器初始化器及其迁移资源迁移前后均逐字节核对。项目容器通过 `@scholoom/projects/container` 提供装配入口。设计图中的调用、项目角色写入、库接纳和项目采用分别有运行证据。[设计](design.md) · [宿主接入](../../../docs/development.md#科研-graph)

## 实际验证

- Linux x64、Node 24.12.0、pnpm 11.10.0、共享环境 Python 3.12.15。以 `SCHOOLOOM_LITERATURE_PYTHON=/home/joshua/.ar/.venv/bin/python3 node_modules/.bin/playwright test --config playwright.kernel.config.ts --output /tmp/scholoom-standalone-workflow-baseline tests/kernel/analysis-acceptance.spec.ts` 实跑 2/2。真实 worker 和 Python 桥承担执行，回环服务只替换外部模型响应。
- 评分原调用 `b19e63ca-d296-479b-af7f-ddc1f67ffce5` 对应指令 `6a229012-0e38-4f37-a1ca-324b47a66c79` 和执行 `771c0d6e-28aa-438f-9f94-78a5bc4c1bfb`。接纳请求 `5a72ea99-4bdd-4800-b97d-ee58bc11ee8c` 发布成果 `99d9e3bd-8e98-4f30-82ca-24613b30a1b3` 修订 1。库读回两个角色与项目文件一致。[原文](/tmp/scholoom-analysis-admission-eEZ0VC/original.txt) · [评分](/tmp/scholoom-analysis-admission-eEZ0VC/project/analysis/literature_score.json) · [过程](/tmp/scholoom-analysis-admission-eEZ0VC/project/analysis/process.md) · [采用文件](/tmp/scholoom-analysis-admission-eEZ0VC/project/research/analysis-adoptions/5a72ea99-4bdd-4800-b97d-ee58bc11ee8c.md)
- 迁移后的产品使用 Playwright 内核配置运行 `analysis-acceptance`、`literature-analysis`、`literature-runtime`、`project-container`、`project-migration-chain` 和 `program-migration-composition`，17/17 通过。覆盖 full 七角色、仅评分两角色、发布未知、库与项目采用部分成功、原角色及来源核查和迁移重试。另运行 `research-graphs` 的四项受理和权限用例，4/4 通过。在原隔离项目位置用迁移后的内核查回迁移前的调用、状态格式和库修订。库正文与原角色文件逐项一致。[迁移前调用的读回结果](/tmp/scholoom-workflow-old-query.i41U8p/result.json)
- 打包使用 npm 11.6.2、GNU tar 1.35 和 GCC 15.2.0。九个 `0.1.0-research-workflows.0` tarball 含图入口、固定 Python 桥和源资源、来源说明及 AGPL 许可、库与项目迁移、harness SQL 和受管执行程序。仓外用 pnpm 安装两个独立宿主，工作流用 TypeScript 7.0.2 编译。已核对实际加载位置、两份锁文件和生产依赖树。基础宿主实跑创建和读取空库，工作流和基础宿主依赖树均符合选装范围。[最终候选清单](/tmp/scholoom-workflow-final-tarballs.NbvLqJ/candidate.json) · [仓外安装证据](/tmp/scholoom-workflow-final-consumers.bS96bi/prepared.json)
- 仓外使用与产品基线相同的合成文本。人工主体经 broker 提交评分并显式接纳。库提交后注入一次回执丢失，调用返回库结果未知和项目采用未尝试。重开后按原请求查回库修订 1，再单独丢失已保存的项目采用回执，返回库已提交、采用未知。原请求复查确认原采用文件，内容保持一致。重开和复查阶段新增发布及模型请求均为零，原文、两个项目文件、库正文和出处对应原调用。[仓外评分及接纳证据](/tmp/scholoom-workflow-final-consumers.bS96bi/workflow/evidence-acceptance-verified/result.json)
- 缺桥与未配置解释器分别进入带原因的等待。真实 Python 桥准备完评分输入后撤回库外发，实际执行拒绝且回环模型收到零请求。三个用例保留人工附件读取，库中没有新分析。解释器实际使用 Jinja2 3.1.6 与 jsonschema 4.26.0。[缺桥](/tmp/scholoom-workflow-consumers.mRoNxV/missing-bridge/evidence-missing/result.json) · [缺解释器](/tmp/scholoom-workflow-consumers.mRoNxV/workflow/evidence-missing-python/result.json) · [外发撤权](/tmp/scholoom-workflow-consumers.mRoNxV/workflow/evidence-revoked-final/result.json)
- 在同一 Python 准备边界修改实际外链原文，图进入等待并保留原材料依据。库标记附件已变化，回环模型收到零请求，库中没有新分析。[外链变更](/tmp/scholoom-workflow-final-consumers.bS96bi/workflow/evidence-changed-final/result.json)
- 受影响的 projects、research、research-workflows、kernel 及工具配置通过 `tsc --noEmit`。定向 Biome 通过，架构守卫检查 21 个模块、450 个文件，0 项违规。`openspec validate standalone-research-workflow --strict` 和 `git diff --check` 通过。[类型日志](/tmp/scholoom-workflow-types.IlxA8r)

## 审查与问题处理

首轮接纳用例的原文定位缺少 `libraryId`，产品在受理前拒绝。夹具改为读取实际库身份并显式提交，复跑通过。核对迁移前的产物时，复制项目文件会改变原文件依据，因此用原隔离目录的实际产物验证读回。

独立审查核对旧图精确版本、模型发送检查、迁移与回执持久化，指出仓外对采用回执独立丢失和预检后材料变更缺少证据。两项均已补测。主 Agent 核对了库已提交、项目采用未知的中间结果，及按同一原请求复查时的内容、修订和调用计数。首次 pnpm 构建触发了仓内自动依赖校验并刷新链接，自动产生的非本变更锁文件差异已撤回。后续构建在临时目录验证。

## 未完成事项与下一步

交付证据覆盖 Linux x64、本机受管执行和回环模型的文本验收。PDF 仓外路径、其他平台、实际外部模型效果及 registry 发行未验证。候选可按夹具说明重建。[任务清单](tasks.md) · [仓外夹具](../../../tests/fixtures/standalone-research-workflow/README.md)
