# 调查依据

## 当前事实与复用选择

- 本树起始干净，无 .codegraph；OpenSpec root 为当前树，无活动变更。读取开发说明、正式 literature-catalog／workspace-editor／manuscript-rendering 规格、领域 #02／#08、模块依赖与 UI 规范。
- editor/conversion.ts 的 run/read seam 已有参数限制、容量和受管 Quarto Pandoc；runtime.ts 掌握临时 workspace、取消与未知进程保护。resources.ts 的 snapshot 收集 bibliography/csl/reference-doc。复用此 Module，不在 desktop 建解析器。
- 本机实际 Quarto 1.9.37／Pandoc 3.8.3 的输入列表含 ris，输出无 ris。bibliojson 4.1.0 实际 lib/index.d.ts、src/index.ts 及运行时 exports 只有 RISParser／parseRIS，无 writer；许可 LGPL-3.0。RIS 导入优先直接用受管 Pandoc，无需额外模型转换。
- library/catalog.ts 的 ingest 持久批次与逐项事务可复用；commitRecords 已落实 NFC＋Unicode 小写冲突、candidate 保留已有键及历史。为摄取增加可选候选键输入，仍由同一事务内 commitRecords 处理，不改 schema／migrations。
- 当前 citationHtml 在普通转换失败时拼接假引用；新样式渲染接口必须直接报告失败。现有项目 bibliography 仅 .bib/.bibtex/.json，需同步扩展 RIS 白名单及格式判定。
- editor 没有内置 CSL 资源；本片用户显式选择本地 CSL 文本，并指定语言，受管 workspace 固定文件名读取。不联网、不执行任意过滤器。

```mermaid
flowchart LR
  GUI[LibraryTab] --> Broker[共同 broker]
  Agent[库工具] --> Broker
  Broker --> Catalog[LiteratureCatalog]
  Catalog --> Ingest[逐项 ingest 与 commitRecords]
  Broker --> Editor[EditorRuntime]
  Editor --> Command[受管 Quarto Pandoc]
```

图示为已核实的现有职责，Catalog 到 Editor 的格式消费尚待本变更接入。

## 结论与承接

支持 CSL JSON／BibTeX 双向与 RIS 导入；RIS 导出因无 writer 明确不可用。不自造解析器或安装依赖。固定格式定义的中文作者、日期、DOI 和键样本作为独立 oracle，核对输出字段及损失；实际入库、权限、冲突、工具失败、样式与双宿主验证由 tasks 承接。源代码及生成类型是接口事实源。

## 任务 1.4：RIS writer 复用核定（2026-11-05）

### 调查边界与本机事实

本轮起点为已接收主线修复的 `6749cb2`，工作树干净；上述“当前事实”是首轮调查时点，已实施成果和主线逐项撤权／全局书目修复以同一 delivery 及当前源码为准。本轮只核定复用与依赖准备提案，不安装或升级依赖、不执行获取的上游代码、不运行模型、服务、构建或旧测试矩阵。只修改本 investigation，必要时为 design 增加续做链接；tasks／delivery 保持原样，任务 1.4 未完成，change 保持 7/8，不归档。

- 现有 Quarto Pandoc 有 RIS reader、没有 writer，bibliojson 4.1.0 无 RIS writer 的结论沿原调查；本轮仅静态复核其 `lib/index.d.ts`，未重复运行格式探针。
- 本树 `pnpm-lock.yaml`、`node_modules/.pnpm` 均无 Citation.js 包；从 editor 的 `createRequire(...).resolve()` 核对 `@citation-js/core` 和 `@citation-js/plugin-ris` 均为 `MODULE_NOT_FOUND`。已有 `@babel/runtime@7.29.7` 不表示其它候选依赖已具备。
- 本树 `apps/zotero-host/resources` 只含资源说明、版本清单和日期表，没有 `RIS.js`。当前 [Host.export](../../../apps/zotero-host/src/main/host.ts) 和 [protocol/zotero](../../../packages/protocol/src/zotero.ts) 仅提供 BBT 的 BibTeX／BibLaTeX；这不是已安装的通用 RIS 导出能力。本轮不读取用户 Zotero 安装／profile 或其他工作树。
- 沿 [bibliography.ts](../../../packages/editor/src/bibliography.ts)／[runtime.ts](../../../packages/editor/src/runtime.ts) 复用现有 editor 领域入口：输入 256KiB／1000条、结果 1MiB（含诊断），warnings 有独立预算。现有 [platform.editorCommand](../../../packages/protocol/src/editor.ts) 只允许 `quarto`／`latexmk`，宿主 [commandWorkspace](../../../apps/kernel/src/manual.ts) 同样只登记这两项。新增 Node writer 不是改一个格式字符串即可接入，须另行核定固定执行入口和受管注册；不得开放通用 Node／Shell 或撤回主线授权修复。

### 两个已核定的上游选项

**A．Citation.js RIS 插件：优先进入依赖准备评审，但不能直接当作安全 writer 交付。** 固定候选为 `@citation-js/plugin-ris@0.9.0`＋`@citation-js/core@0.9.0`，官方 [v0.9.0](https://github.com/citation-js/citation-js/releases/tag/v0.9.0) 对应提交 `51a37ce28fd3508e5cc2957b7d17794cdbad8ed0`。两个包的 [manifest][C1]／[core manifest][C2] 与 [MIT 许可正文][C3] 已核对，Node 要求均为 `>=22.12.0`，本机现有 Node 24 满足此最低要求；未验证打包产物。

这是真实 writer：[入口][C4] 注册 `ris` output，[format 实现][C5] 接受 CSL 对象数组，默认 `spec: 'mixed'`、`format: 'text'`；也支持 `format: 'object'` 返回 RIS tag 对象数组，`spec` 可选 `new`／`old`。公开调用为 `require('@citation-js/plugin-ris'); const { Cite } = require('@citation-js/core'); new Cite(records).format('ris', { spec: 'mixed', format: 'text' })`，不需要安装整个 `citation-js` 聚合包或另一个 inputPlugin 包。插件同时注册输入与输出；core 自带 CSL cleaning，不能据此承诺原样透传扩展字段。[Cite.set][C6] 只为没有自有 id 的条目生成临时 ID；必须先由库取得正式键并校验，不把其临时 ID 作为权威。

**B．Zotero 官方 `RIS.js`：成熟映射参考，当前不是最小接入路线。** 固定来源为 [提交 `c7551c1a4d5b9623273119c7fbadf8735731dc92`][Z1]，文件 `lastUpdated: 2026-01-05 18:52:35`、translatorID `32d59d2d-b65a-4da4-b0a3-bdd3cfb979e7`。文件头明确为 **AGPL-3.0-or-later**，需保留版权及许可；不能套用仓库 CI 工具 `translators-check` 的 CC0 标记。

实际 API 是 `doExport()` 消费 `Zotero.nextItem()`，用 `Zotero.write()` 写出，读取 `Zotero.getOption('exportNotes')` 并调用 `ZU.strToDate()`；不是 Node 模块的 CSL writer。[官方调用文档][Z2] 和 [导出源码][Z3] 一致。必须另作 CSL→Zotero item 类型、creators、日期和字段适配；附件分支会调用 `saveFile()`，默认 `exportFileData: false` 不能代替去除文件能力。本任务若抽取，须固定 `notes/tags/attachments` 的范围、禁文件副作用，复用受管隔离而非 `vm` 冒充隔离。现有 BBT 原值导出仅限原值 schema44 期刊，不能转作任意 CSL 表达出口；为一个 writer 加载整个 Zotero 应用或扩大原包兼容范围不合算。

以下为**静态源码／官方夹具证据**，并非本轮实跑结果。A 的列固定 `spec: mixed`，不同 spec 不混作一个预期；B 的列假定 CSL→Zotero item 适配正确：

| 输入／行为 | A：Citation.js 0.9.0 | B：Zotero 固定 RIS.js |
| --- | --- | --- |
| 期刊题名与类型 | `article-journal → TY JOUR`，`title → TI`；期刊名 `T2`。官方 [simple fixture][C7] 直接覆盖 | 类型映射及 exportOrder 决定标签；未识别 itemType 降为 `GEN` |
| 中文、多作者 | `author →` 重复 `AU`，按 `family, given, suffix`；literal 单值保留。无 ASCII 转写；中文保留是字符串路径推论，上游输出夹具有非 ASCII 姓名但无中文／多作者文本完整断言 | creators 逐角色写多个 `AU`，只拼 lastName／firstName；CSL literal、粒子、suffix 需适配或报损失。默认 UTF-8，字节输出仍由宿主负责 |
| 正式引用键 | `id → ID`，但 [ID converter][C8] 执行 `.slice(0, 20)`，按 JS UTF-16 单元截断；长键会变值或碰撞，绝不允许静默接受 | exportOrder 无 `ID`，doExport 不读正式键；导入 fieldMap 的 ID 为忽略项，不能证明写出支持。未修改 writer 无法保留正式键 |
| DOI | `DOI → DO`，经正则提取；不匹配时省略，带前缀／空白／标点的输入可能改变，须诊断 | `DO → DOI` 字段映射，值可写出；仍需 CSL 字段适配 |
| 完整日期 | `issued.date-parts[0] → DA`（如 `2024/3/12/`）及 `PY 2024`，不补零；范围只保留首端点，literal 不写出，season 可进入第四段 | Zotero date 字符串交 ZU.strToDate；PY 为四位年，DA 为 `YYYY/MM/DD/part`。CSL 范围／literal 到字符串的转换另有损失，不能直传对象 |
| 页码 | 官方 fixture 将 `5441-5444` 整体写在 SP；不要求另有 EP，也不将 tag 差异误判为业务损失 | pages 分支可拆 SP／EP |
| 未知字段／姓名结构 | 固定映射之外的 CSL 字段会被丢弃，无告警；姓名粒子等未在 NAME converter 使用。库原记录不变，但导出必须另外报告 | 固定 exportOrder／fieldMap，无未知 CSL 字段透传；没有 extra 的通用写出分支，需另外报告 |
| 换行与长值 | [文本 writer][C5] 直接拼 tag/value，保留已有 CR/LF，并每70个 UTF-16 单元插入 LF。含 `ER  -`／`TY  -` 等行的值可能改变记录结构；折行也可能改变长值读回，需真实边界回归 | addTag 仅 trim 后拼 `TAG  - value\r\n`，同样不能当作字段内容的转义／验证边界 |
| 测试依据 | 官方 [test/data.js][C7] 有文本及对象写出、literal 日期丢失和非 ASCII 样本；未证明中文、长键或注入安全 | 同文件 BEGIN TEST CASES 是导入用例，不能冒充 doExport 的导出验收 |

两者均不能靠 README 的“支持 RIS”直接判定可用。A 的字段映射和独立 Node API 使适配明显少于 B；B 若抽取还要保留／维护 TagMapper、exportOrder、字段／类型表、日期工具及文件级许可，且正式键出口仍缺失。这里不提议修改 BBT 原包或维护一套旧应用运行依赖。

### 推荐的最小路线与依赖准备提案（未授权执行）

推荐主线先评审 **A 的六包精确准备范围**，随后做有界 writer 验证；B 作为不选用的成本对照。当前两者都不是“准备完成即可勾1.4”的方案。A 不改变正式键的前提下，只能先拒绝超过20个 UTF-16 单元的键；是否接受这一可诊断限制，或要求先取得上游可保键修复，由主线／用户决定。不能自动缩键、重命名、复用截断键，不能用对象输出再手写整套 RIS 序列化规避问题。

[上游 v0.9.0 锁文件][C9] 的运行依赖闭包如下；本机逐项检查 `node_modules/.pnpm`，六项均未安装：

| 准备包 | 精确版本 | 依赖来源 |
| --- | --- | --- |
| `@citation-js/plugin-ris` | `0.9.0` | editor 拟新增直接依赖，peer 要求 core `^0.9.0` |
| `@citation-js/core` | `0.9.0` | editor 拟新增直接依赖 |
| `@citation-js/date` | `0.5.1` | 两包声明 `^0.5.0`，上游锁定为此版本 |
| `@citation-js/name` | `0.4.2` | 两包声明 `^0.4.2`，上游锁定为此版本 |
| `sync-fetch-undici` | `0.7.1` | core 声明 `^0.7.1` |
| `whatwg-mimetype` | `5.0.0` | sync-fetch-undici 声明 `^5.0.0` |

锁文件这六项均标记 MIT，没有更深的运行依赖；四个传递版本是**锁文件解析事实**，不是上游 manifest 已精确固定。将来的准备授权应限于获取这六个精确发布产物、核实 integrity／各包实际许可证并离线绑定；只在 editor 声明两个直接依赖并更新其 lock importer 及必要的六包 resolution/snapshot，不升级其它依赖、不加聚合包、CSL 样式包或原应用。若实际发布元数据／解析闭包不同，先重新评审，不将原 xmldom 0.9.12 的授权泛化到这些新包；本轮没有执行该提案，也没有下载包归档或缓存安装。

core 的 [fetchFile 模块][C10] 导入 sync-fetch-undici，网络能力会进入加载面。后续只传已验证的 CSL 对象数组，固定 RIS 插件与 spec，不开放 URL／文件输入探测、动态插件、可执行参数或通用程序。需实际验证模块加载／固定写出路径 HTTP 零请求，不能仅凭“writer 理论上纯函数”宣称无外发。

接入成本为：library 继续提供所选修订与正式键，经 broker 调同一 `editor.bibliographyConvert`；editor 拥有固定 writer、容量和字段损失诊断，不将实现放进 library／desktop。若沿既定受管执行保证，需为随应用分发的固定 Node writer 入口补窄契约、宿主登记、同源生成／注册、受管生命周期和打包；不是调用 Pandoc 的新 writer 参数。应保留 application 会话绑定、项目与库授权、取消／unknown 和前后修订检查。具体入口及是否能沿既有私有受管 Node 承载，在实施 design 由主线定案；本轮不扩写公共协议或平台实现。GUI 仅在真实能力接通后解除 RIS 不可用状态。

尚需决定：是否采用 A 及允许上述精确依赖准备；是否接受长正式键明确拒绝；如何在不维护自制 writer 的前提下闭合换行／70单元折行和 Unicode 边界；是否接受带明确字段损失告警的 RIS 输出。前两项未定或安全边界未通过时，继续 unavailable，任务1.4保持未完成。

### 可执行验收样本与可观察预期（待实现阶段运行）

复用本树 [bibliography-fixture.ts](../../../tests/bibliography-fixture.ts) 的独立手写 `citationRecord`，CSL 字段以 [官方输入 schema](https://github.com/citation-style-language/schema/blob/master/schemas/input/csl-data.json) 为依据。A 的固定标签预期来自上述上游 simple fixture＋converters，而非本项目新 writer 的输出；保留上游 MIT 归属。依赖获准并真实准备后，可从本树执行以下 Node 24 检查；**本轮未运行**：

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { citationRecord } from './tests/bibliography-fixture.ts';
const require = createRequire(new URL('./packages/editor/package.json', import.meta.url));
const { Cite } = require('@citation-js/core');
require('@citation-js/plugin-ris');
const cite = new Cite([structuredClone(citationRecord)]);
const [tags] = cite.format('ris', { format: 'object', spec: 'mixed' });
for (const [tag, value] of Object.entries({
  TY: 'JOUR', TI: '中文科研方法', DO: '10.1234/methods', ID: 'Zhang2024',
  DA: '2024/3/12/', PY: '2024', T2: 'Science Journal', VL: '7', SP: '12-18',
})) assert.equal(tags[tag], value);
assert.deepEqual(tags.AU, ['张, 明', 'Smith, Ada']);
assert.equal(typeof cite.format('ris', { format: 'text', spec: 'mixed' }), 'string');
JS
```

此命令只核候选 API 和固定映射，不是生产路径验收。后续必须扩展既有 `tests/kernel/library-formats.spec.ts`／`bibliography-conversion.spec.ts`，沿真实库选择→broker→editor→固定 writer，复用当前隔离 harness（不启动开发服务器／模型）：

| 样本／动作 | 用户／调用方可观察预期 |
| --- | --- |
| 基础样本＋已保存正式键／pinned，metadata.id 故意不同 | 输出 ID 必须为共同正式键，中文题名及两名作者、DOI、年／月／日可在 RIS 字节中核对；源 CSL、键和 pinned、修订不被改写。用既有 Pandoc reader 独立读回核题名／作者／DOI／ID；它现有 DA 月日损失仍需报告，不能据其只读回年份就否认 writer 写出了月日 |
| 正式键恰20单元、21单元，两个前20单元相同的长键 | 恰20保留；在接受候选限制的方案下，长键整次拒绝且不发布结果，不发生截断／碰撞，不改源键。缺正式键如何处理也须明确，不能让 Cite 自动补键 |
| 单年、年月、完整日期、范围 `[[2024,3,12],[2024,4,1]]`、literal 日期及 season | 基础精度与上游映射一致；范围尾端、literal 及其他改变逐字段报告，不伪造完整日期或无损往返 |
| CSL `extension: {onlyInCsl:true}`、姓名粒子、非标准 DOI、未映射类型 | 未表达／规范化／降级有可诊断结果，未知字段仍在库中，不悄悄改为另一题录类型或覆盖正式键 |
| CR/LF、值中 `ER  -`／`TY  -`／其它 tag 形状、70单元折行边界、跨边界非 BMP 中文 | 拒绝或通过已核定的成熟安全处理后保持同一记录数、相同 ID 和字段归属；不产生额外记录／标签，不能只验输出字符串非空或只验 record 数 |
| writer 缺包／不可用、超限、取消、排队撤权、项目及全局会话 | 返回结构化失败，旧成果保留；不开放通用命令或反转主线修复。固定样本真实本机 HTTP 计数为0；不以 mock 内部 writer／broker 当整合通过 |
| Browser／Electron 从当前选择下载 RIS | 真实生成、下载字节与独立读回一致；既有文件保护、选择变化、权限／修订变化及迟到结果保护仍生效 |

本轮验证仅为官方文本／源码核对、本机只读依赖核实与文档检查；没有 writer 实跑、性能／分发／跨平台验收证据，不撤回同一 delivery 已有的主线真实回归。

文档检查实际结果：`openspec validate add-library-citation-and-formats --strict`、`git diff --check` 通过；8个本地文档链接目标存在。上述样本只经 Node `--check --input-type=module` 语法检查，未载入候选包。写集核对仅本 investigation 与 design，tasks／delivery 与 `6749cb2` 内容完全相同，仍为7/8、1.4未勾选。

[C1]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/plugin-ris/package.json
[C2]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/core/package.json
[C3]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/LICENSE.md
[C4]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/plugin-ris/src/index.js
[C5]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/plugin-ris/src/ris.js#L148-L177
[C6]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/core/src/Cite/set.js
[C7]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/plugin-ris/test/data.js#L77-L127
[C8]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/plugin-ris/src/converters.js
[C9]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/package-lock.json
[C10]: https://github.com/citation-js/citation-js/blob/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/core/src/util/fetchFile.js
[Z1]: https://github.com/zotero/translators/blob/c7551c1a4d5b9623273119c7fbadf8735731dc92/RIS.js#L1-L43
[Z2]: https://www.zotero.org/support/dev/translators/coding
[Z3]: https://github.com/zotero/translators/blob/c7551c1a4d5b9623273119c7fbadf8735731dc92/RIS.js#L1920-L2180
