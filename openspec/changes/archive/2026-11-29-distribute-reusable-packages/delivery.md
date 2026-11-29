# 实际交付与交接

## 当前状态与成果

公开基础库四包 `0.1.1` 已完成发布和正式消费验收。批量打包沿[设计](design.md#变更总览)构建消费根及内部依赖，按精确版本打包，并逐包记载渠道、可见性、SHA-512 与原生平台限制。 [打包入口](../../../scripts/pack-release.mjs) · [开发说明](../../../docs/development.md#可复用包同批候选)

维护者先批准 `0.1.1` 候选、`https://registry.npmjs.org/` 和 GitHub Releases 源码托管，随后明确要求「不发布私有包，发布公开包」。本次正式发行限原来已公开的四包，目标 Linux x64 glibc。下表均使用 `@scholoom/` scope。

| 本次处置 | 包 |
| --- | --- |
| `public` | `protocol`、`broker`、`platform`、`library` |
| 保留为本地候选 | `client`、`harness`、`models`、`agent-ui`、`workbench-shell`、`editor`、`editor-ui`、`library-ui`、`library-mcp`、`projects`、`research`、`research-workflows` |

| 已调查的仓外消费组合 | 直接使用的包或宿主能力 |
| --- | --- |
| 通用 Agent | `harness`，配套模型宿主再使用 `models`。宿主提供静态 worker 与模型适配。 |
| Agent 面板与工作台外壳 | `agent-ui`、`workbench-shell` 按需装配，界面宿主提供 React 19 和 React DOM 19。 |
| 编辑器 | `editor` 服务及 `editor-ui` 视图按需选装。完整写作使用 Quarto 及配套 Pandoc、LaTeX，`rsvg-convert` 可选。Typst 随包。受保护报告另需支持的系统隔离安装。 |
| 独立库、库 UI 与编辑联动 | `library`、`broker`，可选 `library-ui`、`editor`、`editor-ui` 和工作台外壳。使用 SQLite 原生绑定，目标 ABI 无预编译时需 Node 头文件及本机构建工具链。 |
| 外部查询 | `library-mcp` 和可信文献库宿主，HTTPS 部署需宿主配置证书和访问控制。 |
| 科研工作流 | `research-workflows`、`projects`、`library`、`models` 等。宿主需可用受管执行和含 Jinja2、jsonschema 的 Python，解释器通过 `SCHOOLOOM_LITERATURE_PYTHON` 提供。 |
| 自定义契约 | `client`、`broker`、`protocol`，宿主绑定传输与授权身份。 |

完整候选和 RIS 修订的历史证据在 `/tmp/scholoom-0.1.1-release.F3JFJ4BZ`。本次四个发布候选在 `/tmp/scholoom-0.1.1-public.3f8tyCRx/candidate/`。从上述完整候选的源码快照提取四包与必要构建文件，锁定工具依赖，从对应源码归档解包后执行冻结锁安装和共同打包，四份 SHA-512 均与验收过的原候选一致。对应源码归档 SHA-256 为 `c82478033cfd9eb3ba5248dd40c8bee1e9fe10c80728878da80a9dcdc0236dd4`。源码以同名 GitHub Release 附件为准。

## 实际验证

环境为 Linux x64、glibc 2.43、Node 24.12.0（ABI 137）、pnpm 11.10.0。以 `/tmp/scholoom-release.rhbrfm9G` 为本轮证据目录。

| 验证 | 结果与证据 |
| --- | --- |
| 渠道及旧版锁定 | npm 匿名元数据及 scope 定向解析写入 `registry-preview.json`、`scope-resolution.json`。正式 `0.1.0` 在仓外用空 store 安装，随后另用新 store 按原锁文件运行 `pnpm install --frozen-lockfile`，旧版 smoke 通过。见 `/tmp/scholoom-old-version.0PgN5Dzf` 的锁文件、生产树和 `locked-recheck/smoke-evidence.json`。 |
| 批量构建及归档 | 隔离 `git archive` 源码目录的冻结锁安装完成，首次离线安装因缓存缺少第三方包失败，切到 npm 公共 registry 重试通过。`node scripts/pack-release.mjs <配置> <空目录>` 构建 16 个包。`final-candidate/candidate.json` 给出依赖顺序、精确版本和下载核对依据。逐件在空目录解包，核对导出、声明、内部版本、许可、迁移 SQL、科研资源和原生执行位。见 `final-build.log`、`final-archive-evidence.json`。历史 `pack-library.mjs` 也在隔离目录重跑；首次因 npm 不接受用户与全局配置指向同一个 `/dev/null` 失败，分开配置后通过。 |
| 旧库副本 | 从正式 `0.1.0` 安装写出本轮新样本，`0.1.1` 最终候选从副本查到同一库、题录、附件和材料版本，逐片读回 700,000 字节，保留读／写／外发／自动备份授权与拒绝写入结果。文件复制触发目录项指纹提示 `contentChanged`，实际分段读取核对原材料字节，`strace` 记录打开的均是副本中的托管附件。原 SQLite 文件校验一致。见 `library-consumer-final/upgrade-evidence/upgrade-evidence.json` 及 `final-upgrade-open.trace`。 |
| 文献库与编辑器消费 | 正式旧版和本地最终新版的独立文献库 smoke 均通过，覆盖重开、旧 schema 迁移保护及原字节读回。编辑器组合通过 `tsc --noEmit`、Vite 构建、RIS 单步验证及 `SCHOOLOOM_EDITOR_FULL=1 node service.mjs` 的六项排版。见 `editor-ris-fix-consumer.log` 及其 `manuscript/service-evidence.json`。最终 editor 归档 SHA-512 与该次实跑一致，editor-ui 仅增加许可文件。 |
| 静态检查 | 改动范围通过 `biome check`，`git diff --check` 和 OpenSpec 严格校验通过。架构守卫得到 21 个模块、450 个文件、0 项发现。 |
| RIS 修复与候选复验 | 四个 kernel 文件的 42 项回归通过，覆盖库／broker／受管 Node、Pandoc、正式键、Unicode、字段诊断、缺资源、授权及取消。新源码经 `pnpm install --frozen-lockfile` 和 `pack-release.mjs` 构建，16 份归档核对 SHA-512、入口及内部版本。editor 归档保留完整 codec、映射及原文 MIT 许可，仓外 `prepare.mjs` 与六项排版通过，生产锁无原 Citation.js 六包。见新候选目录同级 `build.log`、`editor-service.log` 与 `editor-service-consumer/manuscript/service-evidence.json`。 |
| 桌面目录包 | 隔离环境执行 `@scholoom/desktop... build` 与 `@scholoom/desktop package:dir`，Electron 44.5.1 Linux x64 目录包通过 `afterPack` 的入口及许可核对。用独立 Node 24 从实际 `app.asar.unpacked` 调用固定 writer，成功输出完整长键和中文／非 BMP 标题。见 `desktop-build.log`、`desktop-package.log`。 |
| GitHub 对应源码 | 四包源码已替换旧附件并由 `gh release edit --draft=false` 公开。候选 README 指向的下载地址可匿名访问，下载归档与本地原件逐字节一致。 [GitHub Release](https://github.com/leike0813/Scholoom/releases/tag/reusable-packages-0.1.1) |
| 公开批次旧版锁定复查 | 仓外 `older-consumer` 携旧版原锁文件及空 store 执行 `pnpm install --frozen-lockfile`，独立文献库 smoke 通过并生成新的 `0.1.0` 数据样本。证据见公开候选同级 `older-consumer/evidence/smoke-evidence.json`。 |
| npm 发布准入 | `npm whoami` 返回 `leike0813`，`npm org ls` 确认 `@scholoom` owner，四个已发布包均有 `read-write`。此前受限包尝试返回 `E402`，未留下暂存版本。本轮四个公开 `0.1.1` 的已发布版本查询均为 `E404`，随后以 `npm stage publish --access=public --tag=preview --ignore-scripts` 暂存。逐件 `npm stage download` 后 SHA-512 匹配。记录见公开候选同级 `stage-list.json`、`verified-staged.json`。 |
| npm 正式发布 | 维护者完成四包审批。匿名查询四个精确版本并逐件从正式 registry 下载归档，元数据和文件的 SHA-512 均与候选一致。四包的 `preview` 为 `0.1.1`、`latest` 为 `0.1.0`。其余十二个候选精确版本匿名查询均返回 404，暂存列表中也无本批 `@scholoom` 版本。证据见公开候选同级的 `registry-results.json`、`official-tags.json`、`non-public-registry-check.json` 与 `stage-after-approval.json`。 [protocol](https://www.npmjs.com/package/@scholoom/protocol/v/0.1.1) · [platform](https://www.npmjs.com/package/@scholoom/platform/v/0.1.1) · [broker](https://www.npmjs.com/package/@scholoom/broker/v/0.1.1) · [library](https://www.npmjs.com/package/@scholoom/library/v/0.1.1) |
| npm 匿名消费与升级 | `registry-consumer` 使用空 store 和无凭据配置，通过 `pnpm install --store-dir ./store` 安装四个精确版本。锁文件和生产树均沿正式 registry，安装树无 workspace 链接或 file 覆盖。独立库 smoke 和从 `older-consumer` 实际 `0.1.0` 生成的副本升级均通过。库、题录、附件与材料版本身份及权限一致，读回 700,000 字节，原 SQLite 校验值一致。`official-upgrade.trace` 证实文件读取来自新版副本，副本触发原有指纹提示。证据在公开候选同级 `registry-consumer/`。 |

## 审查与问题处理

- 新编辑器候选初跑的 RIS 导出被拒。归档基线在同机通过，最小复现确认新 Broker 快照使用空原型冻结调用身份，独立编辑器执行时使用外层原型不同的身份。现沿用 broker 交给 provider 的调用上下文，保留原执行身份约束。最小复现和六项排版通过复验。
- 17 个 Markdown bundle 依赖在 npm 归档中缺少单独的许可文件。按各精确版本的 `gitHead` 找到上游原文，逐件比对后随前端归档附上两份独立正文及版本索引。见[固定许可来源](../../../packages/editor-ui/third-party/markdown-preview/SOURCES.md)。
- 续做时核对最终 editor tarball。`@citation-js/name` 与 `date` 在 manifest 中各由 npm 解析精确版本，包内直接交付的是已打补丁的 `plugin-ris`。官方 npm 元数据仍以 `name@0.4.2` 和 `date@0.5.1` 为最新，官方 `date@0.5.0` 归档没有 `lib/formats/edtf.js`，`0.5.1` 归档包含该文件，仍未取得与该文件对应的源码。两版归档及原始响应在 `ris-provenance.mhWQdj3d/`。 [name 元数据](https://registry.npmjs.org/@citation-js%2fname) · [date 元数据](https://registry.npmjs.org/@citation-js%2fdate)
- Boing Boing 现站返回 403，2017 年归档保留正文和页脚。正文引用 British Airways 的称谓表，按不区分大小写和标点的方式核对，`name` 源码 204 条称谓中有 203 条能在该引用表中找到。页脚注明站点采用 CC BY-NC-SA 3.0，另有说明的情况除外。该声明没有提供 British Airways 词表的再分发授权。 [文章归档](https://web.archive.org/web/20170605113101/http://boingboing.net/2004/04/28/brit-airways-honorif.html) · [许可条款](https://creativecommons.org/licenses/by-nc-sa/3.0/)
- 隔离消费曾验证 `date@0.5.0` 可通过原引用键及六项排版。最终方案直接使用 Citation.js 固定 MIT 源码中的转换文件，已从编辑器移除 `name`、`date` 及通用插件执行链。独立审查和真实归档核查确认原 MIT 正文、格式映射与固定入口随包。结构化姓名仍用原映射，非标准姓名字符串按原文写出。RIS 许可与来源问题据此从本批实际闭包去除。 [新随包来源说明](../../../packages/editor/third-party/ris-writer/README.md)
- 独立静态审查核对了原执行授权仍生效、升级初始化只打开副本。夹具记录附件状态，以原身份、原字节和原授权为升级断言，文件复制后的指纹诊断只在本轮证据中核对。首次从项目目录使用 `pnpm` 调用架构检查时触发隐式同步并刷新一条锁文件记录，已恢复该条记录并用 `node scripts/check-architecture.ts` 直接复验。

## 未完成事项与下一步

本批正式验证范围为 Linux x64、glibc 2.43、Node 24。其余十二包保留本地候选与前期验证记录。 [任务清单](tasks.md)
