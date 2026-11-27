# 嵌入会话面板验收

从项目根目录生成本地候选。仓外测试使用 Node 24、pnpm 及已安装的 Chromium 和 Electron。

```sh
ui_candidate=$(mktemp -d)
harness_candidate=$(mktemp -d)
node scripts/pack-agent-ui.mjs "$ui_candidate"
node scripts/pack-harness.mjs "$harness_candidate"
```

## 单独安装前端

把 `package.json`、`tsconfig.json`、`index.html`、`entry.tsx`、`draft.ts`、`thin.tsx`、`live.tsx` 和前端候选的 tarball 复制到一个空目录。创建 `pnpm-workspace.yaml`，使用如下配置。

```yaml
packages: []
overrides:
  '@scholoom/agent-ui': file:./scholoom-agent-ui-0.1.0-agent-ui.0.tgz
  '@scholoom/protocol': file:./scholoom-protocol-0.1.0-agent-ui.0.tgz
```

在外部目录运行下列命令，保留 `pnpm-lock.yaml`、依赖树及 `dist`。

```sh
pnpm install --ignore-scripts
pnpm list --prod --depth Infinity --json > production-tree.json
pnpm typecheck
pnpm build
```

回到项目根目录，把 `SCHOOLOOM_AGENT_UI_FRONTEND` 指向这个 `dist` 的绝对路径。薄宿主用例从生产构建验证焦点、主题、只读离线状态、按会话保存草稿和成果打开反馈。

```sh
node node_modules/@playwright/test/cli.js test --config tests/fixtures/embeddable-agent-panel/playwright.config.ts
```

## 真实执行

在另一个空目录安装受信 Node 宿主。复制 `server.mts`、`worker.mts`、前端面板 tarball 及 harness 候选。以 `@scholoom/harness@0.1.0-harness.1`、`@scholoom/protocol@0.1.0-harness.1`、`@scholoom/agent-ui@0.1.0-agent-ui.0` 和 `@langchain/core@1.2.17` 为依赖，添加 TypeScript 7.0.2 和 `@types/node@24.19.1`。按[独立 harness 夹具](../standalone-harness-consumer/README.md)用 `overrides` 绑定各 tarball，并通过 `allowBuilds` 允许 `better-sqlite3`。本夹具使用的 `@scholoom/protocol` 来自 harness 候选，两次候选构建共用同一份协议源。

```sh
pnpm install
pnpm list --prod --depth Infinity --json > production-tree.json
pnpm exec tsc --module nodenext --target es2023 --strict --exactOptionalPropertyTypes --skipLibCheck --types node --outDir dist ./*.mts
```

在项目根目录设置 `SCHOOLOOM_AGENT_UI_NODE` 为刚生成的 `dist/server.mjs`，继续使用同一前端构建。夹具在可信进程中绑定并运行一个真实独立会话，模型由确定性 worker 适配器提供。浏览器用回环测试服务，Electron 用隔离的 preload，宿主只公开该会话的读、写和结果打开动作。

```sh
node node_modules/@playwright/test/cli.js test --config tests/fixtures/embeddable-agent-panel/playwright.standalone.config.ts
```

产品用例复用实际工作台与内核。先构建 `pnpm build:shared` 及 `pnpm --filter @scholoom/desktop build`，使用隔离的 `SCHOOLOOM_UI_DATA_DIR`、空闲的 `SCHOOLOOM_UI_PORT` 及上面的仓外前端。等待图用例在同一内核会话中从外部页面回答，并在两端验证结果。设置 `SCHOOLOOM_AGENT_UI_RESULTS` 可指定截图与追踪的输出目录。

```sh
node node_modules/@playwright/test/cli.js test --config tests/fixtures/embeddable-agent-panel/playwright.product.config.ts
```
