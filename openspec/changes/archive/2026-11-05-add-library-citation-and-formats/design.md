# 实现设计

## 变更总览

```mermaid
flowchart LR
  Toolbar[库工具栏与导入区] --> Client[共同 client]
  Agent[library tools] --> Broker[broker]
  Client --> Broker
  Broker --> Library[题录选择与格式操作]
  Library --> Ingest[既有 ingest 与 commitRecords]
  Library -->|格式窄契约| Broker
  Broker --> Editor[受管书目转换 Module]
  Editor --> Pandoc[Quarto Pandoc]
  Editor --> Project[既有项目书目与资源快照]
```

## 方案与接口

采用 codebase-design 的 Interface 作为测试 seam：editor.bibliographyConvert 只负责有限格式文本，editor.references 只负责所给 CSL 题录、显式本地样式及语言；共享 schema 位于 protocol/editor。临时 style.csl 和题录由 EditorRuntime 保管，沿既有 workspace/run/release，Agent workspace 绑定原可信工作域。纯文本结果避免富文本注入。Pandoc sandbox 用于普通转换边界；实际探针证明 citeproc 的父样式读取不受它限制。editor 经用户明确授权，声明并离线绑定项目既有 @xmldom/xmldom 0.9.12；DOMParser 负责 XML 结构、根命名空间及解码后所有 link/rel 的父样式拒绝，DOCTYPE 一律拒绝。另补 XML 1.0 字符／数字引用及裸 CDATA 结束符检查，拒绝解析器未报告的非法输入；rel 比较去除空白，避免 Pandoc 删除裸 CR 造成差异。字符检查不替代结构解析，样式失败不 fallback，不自动取父样式。

库操作用 protocol/library 声明格式 ingest 可选输入、library.format 所选 sourceId/revision 与输出用途。库读取共同正式键，选择修订前后核对；只有格式输入显式带键时才作为候选，摄取条目和 commitRecords 在同一逐项事务。原输入保存在现有批次 request，normalized 条目进入既有 entries，无 schema/migration 变化。原值 BBT 导出仍独立。

格式损失由导出再转换核对 CSL 字段，保守报告改变与缺失，不承诺语义无损；CSL JSON 保留未知字段。BibTeX 必须有可表达正式键，不自动改名。RIS 无 writer，明确 unavailable。项目 RIS 读取沿现有 convertDocument，完整排版复用 Pandoc 对 RIS 的实际支持，保留原资源。

```mermaid
sequenceDiagram
  participant UI as GUI或Agent
  participant L as 库权威
  participant B as broker
  participant E as editor
  UI->>L: 原始格式输入及稳定batchId
  L->>B: 有界转换
  B->>E: 受管Pandoc
  E-->>L: CSL或结构化失败
  L->>L: 原输入持久化及逐项事务
  L-->>UI: 批次及逐项结果
  UI->>L: 所选修订及明确样式
  L->>L: 核读权、正式键和修订
  L->>B: 转换或渲染
  B->>E: 明确CSL与语言
  E-->>L: 文本及损失诊断
  L->>L: 再核权限及修订
  L-->>UI: 输出；失败不发布旧结果
```

## 文件变化

- protocol/editor.ts、library.ts 及生成 business-types：唯一 schema、派生类型、Agent 工具方法传播。
- editor/bibliography.ts（新增）、runtime.ts、conversion.ts：转换、字段诊断、样式渲染和项目 RIS 读取；复用资源与受管命令。
- library/catalog.ts 及 formats.ts（按实际需要）：格式摄取、选择快照、候选键共同提交，不改存储定义。
- kernel/manual.ts、architecture.json、harness/runtime.ts：broker 消费及注册、可信上下文与共同工具。
- desktop/library/LibraryTab、LibraryToolbar 与 LibraryCitationActions（新增）：原导入区格式选择，现有菜单／Dialog 提供样式、引用、书目和下载；不新增骨架或解析器。
- docs/ui-design/README.md 先定义交互；docs/development.md 更新实际能力及运行入口。
- 定向 kernel/UI 测试、固定独立样本及静态双宿主配置；OpenSpec 工件保持实际状态。

## 验证与风险

复用实际 ManualApplication／broker／library／受管 Pandoc 和生产 renderer，外部网络与模型不参与。确定输入 oracle 核中文、多作者、DOI、日期、键、扩展字段损失；验证键冲突逐项回滚、权限和修订、格式及样式失败、文件保护。双宿主从 UI 导入、选择、样式切换、复制、下载并读回库；测试服务仅生产静态资源、隔离目录和端口。执行相关 kernel、类型、架构、构建和格式检查。平台证据限实际本机，不宣称分发与三平台。

## 待办边界

主线接入时，Agent批次授权回调由ingest与resume共用，每项写入前复查原执行、项目信任及库read/send。全局书目操作在editor临时workspace绑定宿主可信workDomain；受管命令只接受同application会话及完整执行身份的绑定，普通工具／程序workspace无此声明仍拒绝全局执行，targetRead继续拒绝。固定Pandoc参数和原容量／取消／未知结果保证保持。

RIS writer 的两个复用候选、精确依赖范围及实际缓存验证见 [investigation 的任务1.4](investigation.md)。首次核定时六包仅获准在缓存准备，32例原始探针明确了键截断／碰撞、CRLF标签注入、70单元折行与非BMP损坏；未修改的 Citation.js 0.9.0 文本 writer 不直接接入产品。后续修复原型及项目离线授权见下节；单独拒绝长键与输入换行不足以闭合自动折行风险，不得篡改正式键或自造整套 writer。项目依赖及受管入口未接入，RIS 导出仍不可用，任务1.4保持未完成。样式在线获取与资源发布更新、Office 插件不在本片补造。样式从用户所选文件取得，不维护另一个库表。

## RIS 修复原型后的生产接入方案（依赖离线范围已授权，未实施）

依据同一investigation的47例缓存修复证据，采用**原发布包＋唯一固定补丁＋固定CSL数据入口**。未修改text writer的拒收结论继续成立。2026-11-05用户已明确允许下列六包在项目内离线声明、锁定及登记现有补丁，范围见缓存project-integration-approval.md；这不代表运行能力已经实现或验收。原型已有完整长键、长中文／非BMP输入可用和控制字符结构化拒绝；reader／未知字段表达损失仍须诊断。

```mermaid
flowchart LR
  Library["library.format：修订与正式键权威"] -->|broker| Editor["editor.bibliographyConvert"]
  Editor -->|"broker: platform.editorRisWriter"| Host["宿主固定命令装配"]
  Host --> Managed["ManagedCommands / ManagedNode"]
  Managed --> Entry["固定 Node entry：仅 CSL JSON"]
  Entry --> Writer["patched Citation.js text writer"]
  Editor -->|"既有受管读回及诊断"| Pandoc["Pandoc RIS reader"]
```

### 准确依赖与补丁范围

- `packages/editor/package.json`仅拟新增`@citation-js/core: 0.9.0`和`@citation-js/plugin-ris: 0.9.0`；仍为原0.9.0版本，不冒称上游已发布修复版。四个传递版本锁为date0.5.1、name0.4.2、sync-fetch-undici0.7.1、whatwg-mimetype5.0.0，整个运行闭包恰六包。复用已核验缓存归档进行离线接入准备，不能因此恢复／升级其它依赖或再次联网安装。
- 根`pnpm-workspace.yaml::patchedDependencies`仅拟给`@citation-js/plugin-ris@0.9.0`登记一个实际补丁，如`patches/@citation-js__plugin-ris@0.9.0.patch`；内容为本change的[审查工件](artifacts/citation-js-plugin-ris-0.9.0.patch)，保留[原MIT许可](artifacts/citation-js-plugin-ris-0.9.0.LICENSE)和来源。其它五包不制作补丁，不加聚合包、第三writer或Zotero宿主。
- `pnpm-lock.yaml`只涉及editor importer、必要的六包解析／snapshots及原生pnpm patch path/hash/peer绑定；hash须由实际项目工具生成核对，不手填猜测。四个传递声明原为caret，实际解析必须与上述精确闭包一致；若离线准备无法满足则先报阻塞，不扩大范围。当前manifest、workspace配置和lock完全未改，也未运行pnpm安装／patch命令。
- date/name仅有MIT声明、无独立许可正文的来源／归属仍须取得可审查依据，不补写“看起来应有”的许可。六包与补丁的第三方说明、真实Node24解包加载及分发资源核对均为**生产接入前置**；本原型不能替代这些证据。

### 固定入口、共用执行与必要文件

| 文件／位置 | 拟实施的最小变化 |
| --- | --- |
| `packages/protocol/src/editor.ts::editorPlatformOperations` | 新增内部`platform.editorRisWriter`，参数仅workspaceId及有界CSL JSON。复用现有书目结果text／warnings schema和共同errorInfo；不接受executable、script、argv、env、cwd、URL输入探测、插件、spec或调用方超时。类型从同源schema推导 |
| `packages/editor/src/ris-writer.ts`、固定`ris-writer-entry.ts`（拟新增）、`src/node.ts` | 从缓存原型收敛CSL树／字符／键校验、固定text writer、损失诊断；不复制serializer。entry限长读取stdin再JSON.parse，只消费数组、输出有界固定JSON结果或共同错误。node公共入口只暴露宿主需要的固定entry URL，避免私有路径导入和在普通kernel启动时加载候选依赖 |
| `packages/editor/src/bibliography.ts`／`runtime.ts::EditorPorts` | RIS分支调用窄端口；沿现有transient/workspace/原上下文。保留256KiB／1000条、完整1MiB结果、warnings预算，校验失败不能发布text。candidateRoundTrip诊断与既有受管Pandoc读回诊断分别标明来源；复用／参数化现有exportLossWarnings，不新建一套字段权威 |
| `apps/kernel/src/manual.ts` | InternalInputs/Outputs、command-platform提供者、editor ports及commandWorkspace装配。宿主固定当前独立Node的process.execPath和应用分发entry路径，不能指向cache。解码固定JSON／共同errorInfo并保留错误码，不能把一切吞成普通成功文本 |
| `apps/kernel/src/commands.ts::CommandWorkspace/ManagedCommands` | 为现有executables项增加固定argv描述（普通string项语义不变），共享prepare/execute/start强制执行。固定项拒绝所有调用方附加／替换argv，使用宿主预定entry；通用platform.command与programStart同样不能绕过。排队后复核可执行程序、固定参数与原workspace绑定，不能只把Node字符串加入可执行map |
| `architecture.json`、protocol生成／注册核对 | editor consumes／宿主provides登记新内部方法；新entry的实际系统适配API精确到文件声明。现有library→editor消费不变。`packages/protocol/scripts/contract-types.mjs --patch`是既有派生入口；内部editorPlatformOperations不进入businessSchemas，预期公共business-types键不变，仍须核生成差异及所有消费者类型，不手写镜像DTO |
| `packages/library/src/catalog.ts::format` | 继续原库授权、实际选择修订和前后核对；建议RIS同BibTeX要求已有正式键，缺键明确失败，经已有commitRecords显式设置，不用sourceId或Cite临时键补位。RIS仅核自身字符可表达性，不套用BibTeX全部字符限制；不改schema／migration／笔记或键权威 |
| `apps/desktop/src/renderer/src/workbench/library/LibraryCitationActions.tsx`、`docs/ui-design/README.md` | 只有真实接入及验收后才更新所属UI规范、增加ris下载扩展名并解除不可用；复用原弹窗和失败／迟到结果保护，不新增布局或前端转换 |
| `apps/desktop/electron-builder.yml`／`package-runtime.mjs`及editor构建 | 核固定编译entry、patched六包及许可进入真实app.asar.unpacked路径，可被独立Node24加载；不引用缓存、不因renderer构建通过就宣称worker已分发。现有目录包不自带Node可执行程序，沿真实宿主前置诊断 |

私有entry失败的reason／path可留在有界内部结果并形成可操作错误消息，公共错误仍沿现有OperationError code/message，不为本切片扩大所有模块的公共错误协议。公开editor／library方法和GUI／Agent继续同一权威，内部新操作不加入客户端公共工具集合。

固定entry优先使用与原型一致的Node CJS发布入口；ESM补丁有相同源改动但当前未独立加载，若改用该入口须补验。固定argv描述在prepare时规范为宿主可执行路径与参数值，排队后逐项核对该绑定，不依赖每次重建的描述对象引用相等。writer不复刻库的NFC／大小写唯一规则，只拒绝不安全或未提供的输入，不建立第二套正式键。

执行保证继续用ManagedCommands→runCommand→ManagedNode，不用裸child_process或任意脚本回退。宿主固定书目命令时限（现有30s层级），沿共同等待／取消／unknown处理；原型runner不是生产监督替代。bibliographyProject、原application会话与run/instance绑定、targetRead拒绝、原项目／库逐项授权均保留；未知停止仍标记uncertain并保留workspace／容量，macOS不可用声明不改变。

### 接入验证与批准范围

后续验收以已修代码的实际生产入口为准：扩展`tests/kernel/bibliography-conversion.spec.ts`／`library-formats.spec.ts`，将当前47例中关键根因样本迁入；外部模型不参与，不能mock固定writer或broker冒充闭合。验证真实库保存修订与正式键、超限／结构化拒绝、普通及全局会话、排队撤权、取消／unknown及缺包不可用。`managed-commands.spec.ts`／`platform-command-contracts.spec.ts`须覆盖固定argv在通用命令／programStart下不可绕过，新增EditorPorts还需更新`editor-runtime.spec.ts`等现有fixture。

使用现有Node／本地bin入口执行派生核对、相关tsc、`node scripts/check-architecture.ts`、定向Biome及生产构建；内核沿`node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts <上述定向文件>`。实际产物冻结后经既有`tests/fixtures/library-citation-formats/playwright.config.ts`运行Browser／真实Electron路径，读回下载字节和正式键／诊断，再核真实解包产物。更新所属delta、tasks／delivery的实际结果；未完成目标平台和许可前置不冒称分发通过。

用户已批准上述六包的**项目内离线声明／锁定＋唯一补丁登记**，不下载或升级其它依赖；持续开发授权覆盖固定受管内部契约、装配／共享执行限制、共同库RIS输出与原UI、相应规格和验证。当前先交付固定argv公共补充，再经主线接收／同步推进RIS接线；活动工作树不更换基线。许可来源仍需用真实上游声明补证，不能编造版权或把原型通过当分发通过。当前未执行项目依赖接入，1.4保持未完成。

授权补记（2026-11-05）：用户已回复“允许按该范围离线接入”，精确范围保存于 `/home/joshua/.cache/scholoom-ris-writer-verification-20261105/project-integration-approval.md`。允许 editor 两个直接依赖 `@citation-js/core@0.9.0`／`@citation-js/plugin-ris@0.9.0`，四个传递包仅 `@citation-js/date@0.5.1`、`@citation-js/name@0.4.2`、`sync-fetch-undici@0.7.1`、`whatwg-mimetype@5.0.0`；仅复用已核验缓存归档，禁下载／升级／恢复其它包、安装脚本、audit／fund。允许根 workspace 唯一 plugin-ris 补丁登记和实际工具核对必要 importer／六包 snapshot／patch 绑定，不猜 hash。许可来源补证及生产分发验收仍须独立完成，不编造 date/name 缺失版权或许可。本次先独立交付共享固定 argv；六包授权持续有效，不再询问，但本轮不执行项目安装或RIS产品接线，待主线接收并同步后再下发工作。

后续实施先把独立于RIS业务的固定argv描述／共享执行检查和定向合同测试做成可独立验证的公共补充提交，再接依赖补丁、领域提供者和UI路径，避免将通用Node权限作为临时绕行。文件清单以本轮`59bff43`为调查基线，主线接入时核对当时同源契约与调用方，不覆盖并行期间已接收的身份或授权修复。

## 独立公共补充：宿主固定 argv（本次授权）

`CommandWorkspace.executables` 的值扩展为原 string 或只读 `{ executable: string; fixedArgs: readonly string[] }`。string 保留调用方 argv；固定项仅接受空调用方 args，由宿主固定 args 包含 entry 及全部参数。该描述只在宿主内部，公共协议不开放 executable／entry／fixedArgs 字段。输入在受理时复制，避免等待期间修改请求改换 workspace 或参数。

共享 prepare 按值保存程序路径、固定项类别、参数及工作空间／调用者／授权执行身份（含 module、principal、role、project、session、run、instance、workDomain），在排队后及原 runCommand 派发检查处重新解析并比较；等值重建允许，原对象原地修改不能逃逸。保留原授权回调、targetRead 拒绝和宿主 beforeLaunch 资源复核，两种执行路径均在该异步检查后再次确认。真实程序路径来自当前宿主登记，不由 executableId 字符串推断；文件身份等领域资源检查继续由宿主 beforeLaunch 负责，不新增文件哈希或进程管理器。

写集为 `apps/kernel/src/commands.ts`、原 `managed-commands.spec.ts`／`platform-command-contracts.spec.ts` 和本 change 的 design／tasks／delivery。用已有 process.execPath 与固定合成 command.mjs 验证真实受管启动，不安装 Citation.js 或增加 RIS entry。既有 broker 两条通用入口必须同样拒绝固定项参数替换／追加；队列绑定、权限／实例、取消、容量和未知效果沿实际内核／进程路径验证。仅重建受影响内核产物并跑定向测试、类型、架构和格式；不重复 UI／真实模型验收，不改变1.4状态。

## 第1.4片：受管执行、共同库与产品导出

独立writer已接入后，生态线拥有原上表的platform.editorRisWriter内部schema／类型、EditorPorts／bibliography、manual装配／固定CommandWorkspace、architecture、catalog.format正式键核对、LibraryCitationActions及对应内核／双宿主测试；不改分析资源／接纳UI、其原调用查询、公共styles或UI规范。docs/ui-design/README.md的RIS产品约定由主线维护，避免并行写入。既有六包／补丁版本固定，不再扩大依赖。

内部操作只接workspaceId及有界CSL JSON输入，结果复用书目text／warnings schema，不接受可执行程序、entry、args、cwd、env、URL、插件或调用方超时。宿主用当前独立Node的process.execPath和分发内固定risWriterEntry装配fixedArgs；ManagedCommands调用方args固定为空，复用原30s书目时限和准入／取消／unknown。真实entry的退出、共同errorInfo与有界JSON结果须核验，不将非零退出、signal、缺包／缺entry或坏输出变成成功，不用裸进程回退。普通内核仍只导出entry URL，不提前加载writer。

RIS分支沿原EditorRuntime transient/workspace和上下文，收敛writer／bibliography共有的输入／条数／结果／warnings预算和逐字段损失诊断，保留职责不同的RIS纯JSON及字符校验；不复制serializer或另造CSL映射。成熟writer实际生成后，沿原受管Pandoc独立读回并标明其日期／空白等归一；候选reader诊断与独立reader分别说明。单次保存／格式转换不调用模型。catalog.format以已保存修订和正式键组装CSL；RIS也必须已有正式键，缺键失败，不用sourceId／临时键补位，不套BibTeX专用字符限制。输出后再次核所选修订和原权限。

人工、项目Agent及application会话经同一内部提供者；targetRead保持拒绝，排队后重查原workspace、完整执行身份及read/send，不向通用Node命令开放自由参数。未知停止继续保留容量／workspace，不因根进程消失假定成功。原弹窗只增加已接通的RIS选项及.ris下载，保原选择／样式／语言／用途变化失效和草稿／未知键回执保护。真实双宿主从选择题录、设置正式键、导出到下载字节及独立reader核对；实际内部ManagedNode／broker／库接线，外部模型仅在Agent测试受控。再核实际Linux目录包entry及六包CJS资源；现有许可缺项如实保留，不因此称对外分发已通过。完成1.4才勾选并独立提交，主线接入前不归档。

### 本片实际落点与接入限制

`platform.editorRisWriter` 从 editor 唯一内部 schema 派生 EditorPlatformInputs／Outputs，只接受 workspaceId／json，不进入 businessSchemas。EditorRuntime 的 RIS transient 保存原 authorizationContext 和 application workDomain；宿主登记固定 `process.execPath`／entry，所有调用仍经 ManagedCommands，args 为空且30s上限由宿主提供。共享授权回调收到当前消费上下文以核原工作区绑定，普通旧无参回调继续有效；按值复核 role／principal／project／session／run／instance／workDomain，拒绝 targetRead。RIS 工作区以宿主私有 WeakMap 记录 Node、entry、目录的既有文件依据，beforeLaunch 在共用派发点复核；不另建业务／进程权威。库读取／外发及项目授权在排队和交付处复查，原资源／analysis 的身份保护不变。

`bibliography-data.ts` 收敛同一预算、流式逐字段比较、warnings 截断及完整结果校验，结果继续引用原 editor 输出类型；entry 私有 JSON 失败外壳只引用共同 errorInfo。非零、缺能力、坏 JSON／结果或过限不发布 text，无回退。RIS 纯 JSON／字符／键校验仍在 writer；独立 Pandoc 读回另记 `Pandoc RIS`，候选自读仍为 `candidateRoundTrip`。未知停止沿原 workspace uncertain 标记、owner 收据和容量保留。catalog.format 只加 RIS 正式键必需条件，既有逐项 commit／修订权威不变。UI 沿原选项／下载及失效机制，长键换行仅限本弹窗表单。

实现、内核／双宿主与实际 Linux 解包组合已验证，见 delivery。一次辅助执行违反禁令触发 pnpm 隐式恢复，安装树仍与根锁不一致；不以当前环境证据冒充规范依赖环境的最终验收，因此1.4暂保持未勾，待主线在合规依赖环境复核。六包当前内容已逐文件匹配原离线原型，manifest／根锁／补丁未改；没有擅自恢复／删除环境。docs/development 的精确更新候选留缓存交主线，不并写该文件。

## 下一片：离线依赖与独立 writer 模块

固定argv公共补充已由fdc8a3c接收。为避免与库成果3.2的共同ResourceRef／宿主资源授权并写，zotero-ecosystem本轮独占精确六包manifest／lock／补丁、`ris-writer.ts`与固定`ris-writer-entry.ts`、`node.ts`的entry URL导出、必要分发资源及第三方说明、模块接口测试及本change工件。`node.ts`只导出固定URL，不从常规内核加载writer依赖；固定模块按Node24实际包入口复用CJS writer，不自行重写serializer。stdin限长后JSON.parse，有界树／字符串／键校验和有界结果均沿已核验原型与现有256KiB／1000条／1MiB预算；结果只有固定text/warnings或共同结构化错误，不能接受脚本／argv／URL／插件或配置。

可复用bibliography中的输入／输出预算及诊断职责；需要共享时仅提取职责相同的小片段，所有原调用保持，不另造字段权威。此片保留现有bibliography.ts/runtime.ts完全不变，新增模块的writer及reader损失分别诊断。对上游CJS入口的真实import行为、缺包、非法Unicode／控制字符、长正式键、长中文／非BMP、循环／共享输入放大及被signal终止均核实际模块／entry结果；预期来自原47例及独立Pandoc，不用候选自读作为唯一oracle。授权不包括联网下载依赖、恢复其它node_modules或新包；需要第三方资料时以真实上游来源记录，许可证据不足不编造。

生态线不改protocol／architecture／kernel、editor runtime／bibliography或renderer；必要公共注册差异先保存为cache候选交主线顺序接收，不以豁免或绕过检查推进。本片验证独立Node24入口及现有可用分发资源，不宣称ManagedNode／broker／库／UI的RIS路径已交付。第5节独立提交接收后，再在3.2实际公共资源接缝基础上沿上表完成1.4；保持整体功能与模块交付分别可核查。

### 第5节的独立接口与落点

`ris-writer.ts::writeRis(unknown)` 只接受非空纯 CSL JSON 对象数组，异步返回原 `EditorOutputs['editor.bibliographyConvert']` 的 text／warnings；失败抛共同 OperationError。校验在候选加载和 JSON 序列化之前拒绝控制字符／非法 Unicode、访问器／函数／符号、非 JSON 原型、共享／循环引用和缺失／重复正式键。保留原型的深度64、键1024单元与256KiB／1000条预算；字符串及节点预预算防止序列化放大，最终以真实 UTF-8 JSON 字节复核。JSON 数组索引不计作序列化字段名。输入经 JSON 副本进入 writer，不修改调用方对象或正式键。

ESM 动态 import 按两包实际 main 加载 CJS `lib/index.js`，仅在 writeRis 的固定数据路径内发生。固定 forceType、target、strict、maxChainLength 和关闭 graph 的选项来自已核对的上游实现；调用方不能改变 spec／format／插件。仍调用实际 patched `format('ris', { spec: 'mixed', format: 'text' })`，没有复制 serializer。经预校验的值没有换行，可按物理 ID／TY／ER 行核完整键和数量；候选 reader 会截断值内 `  - `，不能用它否决实际可表达键。其字段／键变化、异常或条数变化只记 candidateRoundTrip 诊断，不归结为 writer 的单独损失。warnings 含截断诊断，限1000项／64KiB；完整 JSON 结果限1MiB。独立 Pandoc 的日期／空白归一在测试分开核对，生产受管读回待下一片收敛，不声称本模块无损。

固定 `ris-writer-entry.js` 拒绝额外 argv，先限长读取 stdin、严格解码 UTF-8 后 JSON.parse；成功仅 text／warnings，失败仅共同 `{ error: { code, message } }` 且退出1，不返回 text 或内部异常／路径。invoker 必须同时核查退出码和 signal；原型及独立 entry 的 SIGTERM 不是成功结果。`node.ts` 仅导出 `risWriterEntry` URL，普通导入不加载候选六包，不增加 package exports 或公共 broker 操作。

精确六包和唯一补丁由隔离 pnpm 工具生成 registry lock 片段及 patch hash；项目只接入原片段，保留其它 importer／package／snapshot。已核验归档在独立六包 file 项目由 pnpm 离线应用同一补丁，再仅复制六个实际包及项目内相对链接，不运行工作区依赖安装；项目 filtered frozen lockfile-only 核对实际策略。该方式不把缓存绝对路径带入项目 manifest／lock 或运行链接。实际失败、安装命令和绑定方式以 delivery／缓存证据为准。

`packages/editor/third-party/ris-writer/` 保留随包 MIT 正文、date/name 官方固定 manifest 声明、作者字段与标准文本来源；明确未提供的版权行及外部来源限制。desktop 原 afterPack 只增加 entry 存在检查及第三方目录复制，实际目录包中再用独立 Node24 读取六包和已补丁 CJS 文件。本片不改变 desktop UI 构建、宿主命令装配或停止保证。

预算及逐字段比较与 bibliography 的复用职责已明确，本片按所有权保留该文件完全不变；后续1.4由主线在现有书目结果／受管 Pandoc 读回接缝收敛这些职责，不在这里建立另一套 CSL 字段映射或库键权威。
