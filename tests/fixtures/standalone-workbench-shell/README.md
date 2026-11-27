# 仓外工作台外壳验收

从仓库根目录生成本地候选，并在系统临时目录的空消费目录按包名安装、编译和构建生产页面。整个过程不修改仓库依赖。

```sh
candidate=$(mktemp -d)
consumer=$(mktemp -d)
node scripts/pack-workbench-shell.mjs "$candidate"
node tests/fixtures/standalone-workbench-shell/prepare.mjs "$candidate" "$consumer"
```

`prepare.mjs` 复制本夹具的宿主入口与文稿页面，写入指向候选 tarball 的 `pnpm-workspace.yaml`，在消费目录执行 `pnpm install --ignore-scripts`，保留 `pnpm-lock.yaml`、`production-tree.json` 与 `dist/`，随后用已安装的 `tsc` 和 `vite` 做类型检查和生产构建。它同时确认生产依赖树只有 `@scholoom/workbench-shell`、React 及其实际依赖，安装产物不链接回仓库。

## 双宿主

浏览器项目与真实 Electron 宿主加载同一份仓外 `dist`：

```sh
SCHOOLOOM_SHELL_FRONTEND="$consumer/dist" node node_modules/@playwright/test/cli.js test --config tests/fixtures/standalone-workbench-shell/playwright.config.ts
```

用例覆盖文稿打开、编辑、拆分为实时预览、显式合并、保存后关闭重开读回，宿主 `beforeLeave` 的拒绝与迟到回执（含上下文更换与壳外焦点保持），同页双实例的同名标签、状态条目、快捷键、焦点、主题与卸载隔离，以及窄容器双主题截图。截图默认写入 `test-results/standalone-workbench-shell/`，可用 `SCHOOLOOM_SHELL_RESULTS` 指定输出目录。
