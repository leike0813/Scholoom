# 调查依据

## 固定版本许可来源复核（2026-11-05）

本轮按主线限定工作包，只读核对已有准确归档、官方npm元数据、固定源码及其明确引用的外部材料，没有安装、升级或执行上游代码。原主调查被模型服务429中断，未形成最终报告；原始材料在`/home/joshua/.cache/scholoom-product-next-20261105/zotero-ecosystem/`保留，由主线核读及辅助综合为同目录`RESULT.md`。429来自模型服务终端，不是官方GET限流；官方获取中的传输重试、Boing Boing 403及GitHub license API 404分别记录，不能据此声称官方证据穷尽。

date0.5.1及name0.4.2准确归档SHA-512与原固定锁／官方元数据一致。发布包和固定树均未提供独立LICENSE／明确版权行；MIT和作者字段只证明版本声明，不能据此生成版权年份或借用其它包通知。

- name的[固定源码](https://github.com/citation-js/name/blob/5f9c40db372eec65913344e8b6815be4de3c26ca/src/input.js)含三份词表来源注释；准确npm `lib/input.js`的词表值及顺序与源码一致，但注释没有保留，固定Babel配置为`comments:false`。这纠正third-party README原“发布源码原样保留”表述，不声称整份编译文件可重现。静态证据为`name-static-comparison.json`及`name-existing-tarball-inspection.json`。
- 后缀与姓氏粒子来自[JavaScript Name Parser固定文件](https://github.com/joshfraser/JavaScript-Name-Parser/blob/7cf29b8c20329a5150249f2c3736941f3febba79/parse-names.js)。其源码头、README及manifest声明Apache2.0，说明基于Josh Fraser的PHP实现、由Mark Pemburn移植。name源码注记2017-09-10，后缀增加`Ph\\.D`、粒子调整大小写。材料不能证明许可副本、修改及归属通知已随本项目分发充分提供；具体形式仍待审阅，不以包级MIT覆盖外部条件。
- 称谓表被name源码标注为改自[Boing Boing原页](https://boingboing.net/2004/04/28/brit-airways-honorif.html)，该页实际GET返回403 challenge，未取得正文或授权条件；不从链接日期推定发表信息，不推定CC、公共领域或MIT覆盖。
- date的[固定递归树](https://api.github.com/repos/citation-js/date/git/trees/fb39b251c731bb08cba64ea5e93e3b1adcf06d86?recursive=1)无`src/formats/edtf.js`，准确归档却含`lib/formats/edtf.js`。固定入口没有直接引用它，不能据此断言全部调用路径或来源已核清。0.5.0归档未检查，fileCount差异不能证明该文件首次出现的版本；core归档未见同名路径或特征也不能排除其它来源。该文件来源／作者／许可及完整源码对应继续未决。

当前第三方README只修正来源事实并列明限制；内部运行、目录包或已有功能验收不解除公开分发前限制。现有证据达到本轮有界调查的交接点，后续需具体上游说明或新的可核资料，不反复进行相同搜索。未联系或向上游发送消息，也未改动六包、唯一补丁或许可原文。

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
- 本树 `apps/zotero-host/resources` 只含资源说明、版本清单和日期表，没有 `RIS.js`。当前 [Host.export](../../../../apps/zotero-host/src/main/host.ts) 和 [protocol/zotero](../../../../packages/protocol/src/zotero.ts) 仅提供 BBT 的 BibTeX／BibLaTeX；这不是已安装的通用 RIS 导出能力。本轮不读取用户 Zotero 安装／profile 或其他工作树。
- 沿 [bibliography.ts](../../../../packages/editor/src/bibliography.ts)／[runtime.ts](../../../../packages/editor/src/runtime.ts) 复用现有 editor 领域入口：输入 256KiB／1000条、结果 1MiB（含诊断），warnings 有独立预算。现有 [platform.editorCommand](../../../../packages/protocol/src/editor.ts) 只允许 `quarto`／`latexmk`，宿主 [commandWorkspace](../../../../apps/kernel/src/manual.ts) 同样只登记这两项。新增 Node writer 不是改一个格式字符串即可接入，须另行核定固定执行入口和受管注册；不得开放通用 Node／Shell 或撤回主线授权修复。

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

复用本树 [bibliography-fixture.ts](../../../../tests/bibliography-fixture.ts) 的独立手写 `citationRecord`，CSL 字段以 [官方输入 schema](https://github.com/citation-style-language/schema/blob/master/schemas/input/csl-data.json) 为依据。A 的固定标签预期来自上述上游 simple fixture＋converters，而非本项目新 writer 的输出；保留上游 MIT 归属。依赖获准并真实准备后，可从本树执行以下 Node 24 检查；**本轮未运行**：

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

## RIS writer 缓存有界验证（2026-11-05，实际执行）

### 授权、来源与准备结果

本轮沿 `6ff9e9a`，不接入／同步 dev。用户明确授权按 `/home/joshua/.cache/scholoom-ris-writer-verification-20261105/prepare-plan.md` 仅在该缓存目录准备前述六个精确包并验证；这补充了上节的候选准备授权，**不授权改项目依赖或交付产品 writer**。实际发布元数据从 public npm registry 逐包读取，核 name/version/license、core/plugin 的 gitHead、Node engines、完整 dependencies／optionalDependencies／peerDependencies。闭包恰为上节六包、7条有效依赖边，没有额外包，也未用到项目旧版本补充包；六项 MIT 声明均一致。六个归档均经 registry 给出的 SHA-512 integrity 核验后，才进行缓存内安装。

实际安装使用 npm 11.6.2、Node 24.12.0，全部依赖指向已核验的本地 tarball，npm 以 `--offline --ignore-scripts --no-audit --no-fund --workspaces=false` 执行；prefix、cache、user/global config 全在上述缓存根。安装及 post-install inventory 均为6包，运行闭包与发布元数据一致；项目 manifest／lock／tasks 均与 `6ff9e9a` 相同。未执行安装脚本、audit、fund 或包下载后的源码构建。

许可证证据保留 metadata、installed package.json 及四份随包发布的 MIT 正文。date 0.5.1／name 0.4.2 仅声明 MIT，发布包及其固定 gitHead 的源码根目录没有独立许可正文；不能写成“六份许可正文已齐备”。对应源码分别为 [date `fb39b251…`](https://github.com/citation-js/date/tree/fb39b251c731bb08cba64ea5e93e3b1adcf06d86) 和 [name `5f9c40db…`](https://github.com/citation-js/name/tree/5f9c40db372eec65913344e8b6815be4de3c26ca)，分发前还需补清归属／许可正文来源。该缺项不被隐藏为新的安装依赖。

### 原始执行与结论

证据根为 `/home/joshua/.cache/scholoom-ris-writer-verification-20261105/`。`fixtures.mjs` 在执行前写定32个合成 CSL 对象数组及固定预期：标签兼容预期来自原有上游 fixture／converters；键不变、记录与字段归属、Unicode 完整性来自项目契约。这些预期独立于本轮候选输出生成，但不等于独立标准认证。实际加载缓存发布包的公开 Cite API，固定 `spec: mixed`，生成对象与原始文本；独立 reader 为系统实际 Quarto Pandoc 3.8.3，未替换内部转换为 mock，也未接产品 broker。

`probe-summary.json` 的固定兼容预期偏差为0，**17例部分完整性检查失败**。`verify.mjs` 退出0只表示固定预期复现；其余15例检查未失败也不代表无损或安全，姓名／日期／未知字段另有损失。`assess.mjs` 汇总原始结果后明确返回2及 `NOT_ACCEPTABLE_FOR_DIRECT_PRODUCT_ADOPTION`。这是真实候选拒收结果，不是产品通过，也不是基础设施故障。

| 实跑样本 | 原始结果与边界 |
| --- | --- |
| 中文、多作者、DOI、完整日期基线 | TI 为中文题名；两个 AU 为 `张, 明`、`Smith, Ada`；DO、ID 与输入一致，DA 为 `2024/3/12/`、PY 为2024。独立读回核题名／两位作者／DOI／ID成功；Pandoc 只保留年份，是既知 reader 损失，不能归因成 writer 没写月日。输入数组未被修改 |
| 20／21 UTF-16 单元与碰撞 | 20单元键保持；21单元键截为前20。两个同前20的不同正式键写成相同 ID；Pandoc 给第二个重复 ID 自动追加 `a`，不得把该生成键视为权威或“修复成功”。非 BMP 键恰20单元保持；21单元可截断代理对，写字节时出现替换字符 |
| LF／CRLF／单独CR | LF和CRLF题名注入均被独立 reader 读成两条记录，额外 ID 为 InjectedKey；单独CR本次没有新增记录，但题名改变，不能写成三者均成功注入新记录 |
| 同记录标签注入 | 作者 given 内的换行 ID 标签使 reader 在仍只有一条记录时采用 ForgedKey。题名内追加 ID／DO 标签本次未覆盖 reader 的第一个值，但题名丢失且输出含非预期标签；只比较记录数／ID会漏报 |
| 69／70／71／140／141 单元标题与非 BMP | 69保持；70产生额外空行，71及更长产生未缩进续行，现有 reader 均返回64。`69个甲＋𠀀` 的代理对被折行切开，UTF-8变成两个替换字符；未切开代理对的另一折行样本仍无法被 reader 解析 |
| 输入无换行、折行后出现 ID／TY 标签形状 | writer 自行插入 LF 后，题名尾部被 reader 解释为标签而丢失。此样本未新增记录，仍属字段完整性失败；仅拒绝输入 CR/LF 不足以闭合折行风险 |
| 日期表达 | 单年／年月／完整日期分别写出 `2024///`、`2024/3//`、`2024/3/12/`；范围尾端丢失，literal 日期无 DA/PY。season=2写入 `2024///2`，独立 reader 未保留 season，需区分 writer 表达与 reader 损失 |
| 姓名、扩展字段、DOI | `van` 未写入 AU；raw AU 为 `Beethoven, Ludwig, Jr.`，Pandoc 另把 given/suffix读为 Jr./Ludwig。literal机构名写出字符串，但 reader 读成 family。未知 extension 无输出；DOI前缀和尾点被规范化、非法DOI省略。raw writer没有字段损失告警，不能把这些例子的局部检查true当作无损 |
| HTTP零请求 | 候选加载前启动真实回环接收器；父进程正对照计数1。候选模块加载及固定对象数组写出阶段，接收器请求为0，真实网络API观察器记录为0，未mock返回。此证据仅覆盖本轮样本，正对照只校准接收器，不证明所有可能网络路径均不可能发生 |

每例 `results/<name>.json` 保存输入、固定标签预期、Cite数据、tag对象、原始文本／UTF-8结果、实际 reader stdout/stderr/退出码及检查明细；同名 `.ris` 是原始字节。`final-assessment.json` 汇总拒收、损失归属、许可限制及项目文件未变哈希；`README.md` 给出精确命令和在缓存新子目录重放的方式，原结果写入采用不覆盖模式。准备的 metadata／归档／安装锁及许可原文均留缓存，不进入产品或Git。

### 承接决定

**不直接采用未修改的 Citation.js 0.9.0 文本 writer 接入日常产品。** 实验已明确原始候选的可用基础映射和未闭合边界，达到本轮停止条件。主线若继续该候选，需要先核定可复用的上游修复，或明确可诊断的输入限制及其日常可用范围；不能只拒绝长键／输入换行就宣称安全，更不能通过修改正式键、追加生成键、默默改文字或手写整套RIS序列化消解问题。本轮没有实施保护包装器、修改候选包或另换第三个 writer。

项目依赖、受管固定入口／注册、容量、取消、权限、库输出和双宿主产品验收均未新增；现有主线逐项撤权与全局书目修复未改动、不重跑。任务1.4继续未完成，7/8，不归档。独立只读审查已核对缓存材料并校正汇总口径：不得将退出0、上游兼容预期或不完整的字段检查当作产品／标准／无损验收。

## RIS writer 三根因修复原型（2026-11-05，实际执行）

本轮基线为 `59bff43`，沿用户明确授权在原缓存根新建 `repair-prototype-v1/`。只复制既有六包，不运行安装器、下载、真实模型或服务；原包、元数据与全部反例保持。项目只保存本节、design／delivery及供审查的补丁工件，不登记依赖或接入产品，任务1.4仍未完成。

### 最小实际补丁与入口

[补丁工件](artifacts/citation-js-plugin-ris-0.9.0.patch) 基于真实发布包 `@citation-js/plugin-ris@0.9.0`，上游提交仍为 `51a37ce28fd3508e5cc2957b7d17794cdbad8ed0`；[随附许可](artifacts/citation-js-plugin-ris-0.9.0.LICENSE) 是原包 MIT 正文，版权为 Lars Willighagen 2015–2026，没有修改或补写许可。CJS／ESM 各两处语义改动：ID converter移除`.slice(0,20)`；原text formatter移除70个UTF-16单元的折行替换。apply_patch同时为四个原本无末行换行的发布文件补了EOF换行，该机械差异如实进入补丁。`git apply --check` 对原包通过；工件未注册到项目包管理器。

缓存 `writer.mjs` 是固定纯CSL数组原型入口：在构造Cite前验证纯JSON树、输入容量、有效Unicode及C0/C1控制字符／Unicode行分隔符，要求明确字符串正式键，不缩写、不修剪、不生成键；CR/LF、NUL等输入返回`{ok:false,error:{code,reason,path,message}}`，不发布text。序列化仍调用修复后的公开**文本writer**，没有从object输出手写RIS serializer。固定`forceType: @csl/list+object`，只对自身生成的RIS用既有`@ris/file`解析器做逐字段往返比较；对象URL字段只当数据，不接受调用方URL／文件／插件／程序输入。

损失诊断采用`candidateRoundTrip`阶段，不把Cite自带reader的改变全归因于writer；真实独立Pandoc另与原输入比较，记录`independentReaderRoundTrip`。生产结果仍拟沿现有text／warnings契约，原型额外结构化诊断仅供核查。无诊断或基线成功均不是无损证明。

### 实际结果、失败保留与边界

最终 `repair-prototype-v1/run-3/` 为 **47例通过，27接受、20结构化拒绝**。原32输入逐字复用，修复后的键预期使用完整原键；新增回归限实际控制字符、非法Unicode、缺键、长键／长题名、纯数组及共享引用边界。所有接受样本经实际Quarto Pandoc3.8.3解析；输入不变、TI整行及UTF-8完整、记录数和完整正式键均核对，字段损失另行诊断。没有以全部拒绝困难样本过关。

| 根因／样本 | 修复后的实际结果 |
| --- | --- |
| 20／21单元、同前20的两个长键、非BMP键、125单元键 | 完整ID保持，不碰撞、不由reader追加生成键；21单元代理对不再被截断。缺键／空键明确失败 |
| 70／71／140／141单元题名、216单元中文／非BMP题名 | 原值作为完整TI行写出；跨原折行边界的非BMP字节完整，独立reader能解析。值内ID／TY形状不再成为新标签或额外记录 |
| LF／CRLF／单独CR的跨记录、同记录ID／DO及作者字段注入 | 固定入口按字段路径返回invalidRequest，不发布输出；NUL、其它所列控制字符、嵌套未知字段中的控制字符及非法代理项同样拒绝，源输入不变 |
| 字段表达与诊断 | 正常中文、多作者、DOI及完整DA仍保留。姓名粒子、日期范围尾端／literal、DOI规范化／省略、未知字段产生逐字段候选往返诊断；season即使已进入DA也有往返差异。真实Pandoc另丢月日／season、改变测试姓名given/suffix；这些不冒称writer没写出 |
| 值内`  - ` | 原writer文字完整；Cite自身reader会截断该值，Pandoc会合并双空格。手写独立RIS样本确认后，分别保存两种reader差异并诊断；没有通过改写用户文字修复reader |
| 固定纯对象路径网络 | 模块加载、writer及生成RIS的诊断解析过程中，HTTP/TCP/DNS/fetch/undici观察调用为0。真实方法未mock；本轮不启动监听服务／接收器，结论限这些固定样本的零观察调用，不扩大为通用外发证明 |

首轮46例中两项“reader题名字节不变”预期失败，保留于原型根results和`round1-sources/`。追加手写独立reader空格样本后，更正损失归属及reader兼容预期，未改writer输出；第二轮46例保留于`run-2/`／`round2-sources/`。独立复核另发现JSON共享引用可在长度检查前放大、runner将null退出码当成功：前者在序列化前拒绝共享／循环对象图，并加小样本回归；后者显式要求code=0、无signal、观察器已载入且网络调用为0。自有child的SIGTERM回归使runner返回1，结果在`signal-check/`，不将终止当通过。最终复核确认两项闭合，无剩余已知阻塞；未进行无边界安全认证。

证据根：`/home/joshua/.cache/scholoom-ris-writer-verification-20261105/repair-prototype-v1/`。`source-receipt.json`核251个原始文件哈希未变，六包副本仅四个声明的发布文件改变；补丁SHA-256为`57356cd0e84fa3f2423e07c4bac32820a2d85a792c89c9d365135dba84908f17`。实际运行的是CJS发布入口，等价ESM改动仅完成源补丁核对，不宣称单独加载验收。`final-assessment.json`记录三根因在缓存原型闭合、productionComplete=false及lossless=false；README保留命令、复放方式和前两轮失败，原反例不覆盖。

原六包闭包与许可声明不变，date/name缺独立许可正文仍未闭合，没有编造文本。当前仅能进入 [design的待批准生产接入方案](design.md)，不能勾选1.4、开放产品RIS或宣称受管授权／取消／库UI／分发已验收；本轮到此停止。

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

## 第5节补证：固定六包与上游归属（2026-11-05）

本次只读官方来源核查确认：date0.5.1 的发布 gitHead 为 `fb39b251c731bb08cba64ea5e93e3b1adcf06d86`，name0.4.2 为 `5f9c40db372eec65913344e8b6815be4de3c26ca`。各自固定 [date manifest](https://github.com/citation-js/date/blob/fb39b251c731bb08cba64ea5e93e3b1adcf06d86/package.json)、[name manifest](https://github.com/citation-js/name/blob/5f9c40db372eec65913344e8b6815be4de3c26ca/package.json) 均声明 MIT、author 为 Lars Willighagen；发布元数据与归档已有完整性核对。该作者字段不等于具体版权行，不能补写年份或借用 monorepo 的版权声明。

上述提交的递归源码树（[date](https://api.github.com/repos/citation-js/date/git/trees/fb39b251c731bb08cba64ea5e93e3b1adcf06d86?recursive=1)、[name](https://api.github.com/repos/citation-js/name/git/trees/5f9c40db372eec65913344e8b6815be4de3c26ca?recursive=1)）及缓存归档未提供独立 LICENSE／版权行。name input 源码保留外部姓名处理材料来源注释；date 包有该提交未发现同路径源码的 lib/formats/edtf.js。因此确认的是上游发布声明及其指向提交，不声称所有发布文件逐字对应该提交或所有内容归同一版权人。

第三方目录分别保存 core/plugin-ris、sync-fetch-undici、whatwg-mimetype 随包许可；date/name 附 [OSI MIT 标准条款](https://opensource.org/license/mit)，用 [SPDX](https://spdx.org/licenses/MIT.html)核对标识并明确标准文本来源，不冒充上游随包 LICENSE，不填写版权占位项。缺失通知、外部材料义务及完整源码对应关系仍是对外分发前需核清的限制；用户的六包离线授权没有被解释为这些问题已解决。

独立模块审查另核出候选 reader 对键 `A  - B` 截为 `A`，实际 patched writer 输出完整 ID，Pandoc 读回完整键。这是已知 reader 损失的另一个实例，生产模块改以受控输出物理 ID 行核身份，将候选变化仅列诊断。模块、字节／条数截断和真实独立 reader 的实跑结果见同一 delivery；不撤回未修原包拒收结论，不勾1.4。
