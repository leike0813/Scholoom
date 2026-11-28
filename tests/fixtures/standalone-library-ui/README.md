# 独立文献管理界面消费夹具

该夹具从发布目录安装候选 tarball，在仓外用真实 SQLite、broker 与宿主传输运行 `@scholoom/library-ui`。它验证纯界面消费、组合安装、浏览器同源 HTTP、Electron contextBridge IPC、授予与撤权、并发更正、附件分片下载和重启后身份。

## 准备

使用 Node 24 和 pnpm 11。候选目录需由负责打包的入口生成，包含 `candidate.json` 与五个 `0.1.0-library-ui.0` 包。消费目录必须为空且位于仓外。

```sh
ui_dir=$(mktemp -d /tmp/scholoom-library-ui-only.XXXXXX)
node tests/fixtures/standalone-library-ui/prepare.mjs \
  /path/to/candidate "$ui_dir" ui

combined_dir=$(mktemp -d /tmp/scholoom-library-ui-combined.XXXXXX)
node tests/fixtures/standalone-library-ui/prepare.mjs \
  /path/to/candidate "$combined_dir" combined
```

`ui` 目录安装 `@scholoom/library-ui`、`@scholoom/protocol`、React 与构建工具。`combined` 目录还安装 `@scholoom/library`、`@scholoom/broker`、`@scholoom/platform` 和 `better-sqlite3` 原生绑定。两轮都保留 `pnpm-lock.yaml`、`production-tree.json` 和 `prepared.json`，并执行严格类型检查与 Vite 生产构建。

## 运行

组合夹具使用本仓库已有的 Playwright 和 headless Chromium。Electron 使用指定的可执行文件。各用例串行复用端口，分别创建独立库及窗口配置。并行运行时通过 `SCHOOLOOM_LIBRARY_UI_PORT` 和 `SCHOOLOOM_LIBRARY_UI_CONTROL_PORT` 指定互不重叠的端口。

```sh
combined_dir=/tmp/scholoom-library-ui-combined.example
SCHOOLOOM_LIBRARY_UI_CONSUMER="$combined_dir" \
SCHOOLOOM_ELECTRON_EXECUTABLE="$PWD/node_modules/electron/dist/electron" \
SCHOOLOOM_LIBRARY_UI_RESULTS=/tmp/scholoom-library-ui-results \
node node_modules/@playwright/test/cli.js test \
  --config tests/fixtures/standalone-library-ui/playwright.config.ts
```

浏览器与 Electron 项目使用相同页面、`LibraryView` 和操作端口。浏览器经同源 `/operation` 与 SSE 刷新；Electron renderer 只获得 contextBridge 暴露的方法调用，可信宿主将请求转给 Node 服务。控制路由使用 runner 生成的随机 bearer 密钥，仅测试进程持有，renderer 没有授权、撤权、读取证据或停止服务的入口。

## 覆盖

- 新建、选择、更正、附件登记、分片下载和同库页面重开。服务重启后核对库、题录、附件与材料版本原身份，以及输入字节摘要。
- 同一题录的两个视图保持各自草稿，后提交的一方得到修订冲突且不覆盖另一方。
- 组件卸载释放通道订阅；列表读取带当前页大小上限，附件读取以题录为范围。
- 只读 broker consumer 直接尝试写操作及 grant 均被范围拒绝，renderer 也不能调用 grant。
- 固定样例目录先解析真实路径，拒绝符号链接逃逸和 outward linked 请求。
- 附件下载已取得首片后撤权，视图根显示告警，不产生下载交付；Electron 还核对没有 `will-download`。
- 浅色与深色主题切换，以及列表行和题录字段的基础键盘/可访问入口。

每次运行使用新的消费目录和端口。测试证据、运行库、样例文件及失败 trace 留在 `SCHOOLOOM_LIBRARY_UI_RESULTS`。

## 文献库与编辑器组合

先构建编辑服务和界面，然后用 `node scripts/pack-library-editor.mjs <空候选目录>` 生成同版本协议、文献库和编辑器包。用本目录的 `prepare.mjs <候选目录> <空仓外目录> integration` 安装组合。沿上方 Playwright 命令并设置 `SCHOOLOOM_LIBRARY_EDITOR_INTEGRATION=1` 运行组合用例。使用同批候选，把 `integration` 改为 `combined` 可验证仅有文献库和文献界面的宿主，独立编辑器沿 [编辑器消费夹具](../standalone-editor-consumption/README.md) 准备和运行。

组合页经真实库选择正式引文。稿件与书目由磁盘项目提供，原件查看使用同一个库附件读取契约。测试从磁盘核对各稿件格式、显式保存和书目内容，分别覆盖换稿、迟到选择、不可用引用键、原件换版和撤权。临时的测试控制端仍只由运行器使用。
