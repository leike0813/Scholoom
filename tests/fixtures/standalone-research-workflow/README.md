# 独立文献分析工作流验收

使用 Node 24、pnpm 11 和支持受管执行的 Linux x64。预备 Python 解释器需带 Jinja2 和 jsonschema，并通过 `SCHOOLOOM_LITERATURE_PYTHON` 提供绝对路径。仓外夹具使用文本材料、真实项目与文献库、真实受管 worker 和 Python 桥，外部模型由回环服务响应。

从仓库根目录构建和安装候选：

```sh
workflow_candidate=$(mktemp -d)
basic_candidate=$(mktemp -d)
consumer=$(mktemp -d)
pnpm --filter @scholoom/research-workflows... --filter @scholoom/projects... build
node scripts/pack-research-workflows.mjs "$workflow_candidate"
node scripts/pack-library.mjs "$basic_candidate"
node tests/fixtures/standalone-research-workflow/prepare.mjs \
  "$workflow_candidate" "$basic_candidate" "$consumer"
```

在仓外运行评分、显式接纳与重开核查：

```sh
cd "$consumer/workflow"
env -u NODE_PATH pnpm exec tsc
env -u NODE_PATH LANGSMITH_TRACING=false LANGCHAIN_TRACING_V2=false \
  node dist/host.mjs evidence
```

`prepared.json` 记录候选批次与外部安装位置。两个消费者各自保存 `pnpm-lock.yaml` 和 `production-tree.json`。工作流的 `evidence/result.json` 保存原请求、图受理、库回执与项目采用。夹具分别丢失真实库提交和项目采用回执，检查两者独立推进，并在重开后按原请求读回修订和两个角色。单篇图复用生产注册，示例宿主提供有界文本资源操作。

检查缺少 Python 桥时的诊断。在另一个临时目录复制已安装宿主，移走该副本中的单个桥文件，再运行负例：

```sh
missing=$(mktemp -d)
cp -a "$consumer/workflow/." "$missing/"
cd "$missing"
bridge=node_modules/@scholoom/research/dist/literature-analysis/skill_graph/product_runtime.py
mv "$bridge" "$bridge.disabled"
env -u NODE_PATH LANGSMITH_TRACING=false LANGCHAIN_TRACING_V2=false \
  node dist/host.mjs evidence-missing missing-bridge
```

基础文献库消费者位于 `$consumer/basic`。可从该目录导入 `@scholoom/library/node`，用 `LiteratureCatalog` 打开空库并调用 `status()`。安装清单校验基础宿主的生产依赖树仅包含其选装路径所需的 Scholoom 包。

在完整的 `$consumer/workflow` 中，可用 `env -u SCHOOLOOM_LITERATURE_PYTHON node dist/host.mjs evidence-missing-python missing-python` 检查解释器未配置。用 `node dist/host.mjs evidence-revoked revoke-before-model` 在真实 Python 桥准备完评分输入后撤回库外发，用 `node dist/host.mjs evidence-changed change-before-model` 在同一位置修改外链原文。三个用例均核对模型收到零请求及文献库保留原附件登记。
