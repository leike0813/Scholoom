# 独立编辑器消费

在 Linux x64 构建候选，宿主使用现有的 Quarto、LaTeX、PDF 字符读取工具和已安装的 Electron。构建工作区之前需已按仓库锁文件完成依赖安装。

```sh
pnpm --filter @scholoom/editor... --filter @scholoom/editor-ui... build
node scripts/pack-editor.mjs <候选目录>
node scripts/pack-workbench-shell.mjs <外壳候选目录>
node tests/fixtures/standalone-editor-consumption/prepare.mjs <候选目录> <仓外服务目录> service
node tests/fixtures/standalone-editor-consumption/prepare.mjs <候选目录> <仓外前端目录> ui
node tests/fixtures/standalone-editor-consumption/prepare.mjs <候选目录> <仓外组合目录> combined <外壳候选目录>
SCHOOLOOM_EDITOR_FULL=1 node <仓外服务目录>/service.mjs <隔离项目目录>
```

服务验证使用尚不存在的隔离项目目录，运行真实转换、排版、显式导出、重开及撤权。带 `SCHOOLOOM_EDITOR_FULL=1` 时核对全部格式及两种 QMD PDF 引擎，逐份独立读取产物。准备脚本记录实际锁文件和生产依赖树。服务候选携带固定 RIS writer 源码及 MIT 许可，见 [RIS writer 来源](../../../packages/editor/third-party/ris-writer/README.md)。

组合宿主使用 `node <仓外组合目录>/server.mjs <隔离运行目录> <端口> [已验证安装的 installed.json]` 提供冻结前端。系统报告端点只从已验证的安装记录加载。缺少安装时可验证不可用路径和普通 HTML 静态阅读。浏览器及 Electron 共用 renderer，Electron 启动入口为 `electron <仓外组合目录>/electron.cjs http://127.0.0.1:<端口> <独立 Electron profile>`。

组合夹具验证使用 `SCHOOLOOM_EDITOR_CONSUMER=<仓外组合目录> node node_modules/@playwright/test/cli.js test --config tests/fixtures/standalone-editor-consumption/playwright.consumer.config.ts`。若本机已启动受保护的报告安装，同时传入 `SCHOOLOOM_EDITOR_REPORT_INSTALLATION=<installed.json>` 验证筛选、选择、版本恢复及来源撤权后的停止回执。

仓内产品回归使用 `node node_modules/@playwright/test/cli.js test --config tests/fixtures/standalone-editor-consumption/playwright.product.config.ts`。先冻结桌面产物，按 [报告夹具](../report-product/README.md) 设置图形环境和报告安装。各轮使用独立项目、配置和端口。
