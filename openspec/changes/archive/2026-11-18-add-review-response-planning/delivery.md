# 实际交付与交接

## 2026-11-18 dev 接入复验

`add-review-response-planning` 的源码、资源与测试，以及 F 的[共同保存证明契约](/home/joshua/Workspace/Code/JavaScript/Scholoom/openspec/changes/verify-graph-role-save/specs/research-capabilities/spec.md)，已接入 `dev` 工作区。接入基线为 `62adea2d10c6eba10ebb24123248ea35fde4a01f`，改动保留在工作区。接入前核对路径无冲突，审稿树的源码与测试在 dev 逐文件一致。开发说明同时补齐公共保存接口和审稿回复入口。

| dev 复验 | 结果与证据 |
| --- | --- |
| 从 dev 源码重建 11 个共享包及内核，运行 `electron-vite build` | 通过。Node 24.12.0、TypeScript 7.0.2、Playwright 1.63.0 和 Electron 44.5.1，使用本机现有依赖。[共享与内核构建](/home/joshua/.cache/scholoom-review-dev-qhyrMf/build.log) · [桌面构建](/home/joshua/.cache/scholoom-review-dev-qhyrMf/desktop-build.log) |
| `node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/review-response-{planning,graph,persistence}.spec.ts tests/kernel/{graph-registration,registered-graph,research-graphs}.spec.ts --fully-parallel --workers 2` | **74 通过**。覆盖原线程与来源映射、确认前后依据变化、旧图与 checkpoint 恢复、真实 FileEdit、关联未知、人工并发及接续。[内核日志](/home/joshua/.cache/scholoom-review-dev-qhyrMf/kernel.log) |
| `SCHOOLOOM_REPORT_PRODUCT_SCENARIO=review-response-planning node_modules/.bin/playwright test --config tests/fixtures/report-product/playwright.config.ts` | **Browser、Electron 各 1 通过**。核对两次会话的语言／覆盖／计划等待、过程与报告的完全读回及关联、打开成果和原会话归档。各宿主的内核均退出码 0，隔离配置确认停机。[产品日志](/home/joshua/.cache/scholoom-review-dev-qhyrMf/ui/product.log) · [关闭证据](/home/joshua/.cache/scholoom-review-dev-qhyrMf/ui/kernel-stop.json) |
| 工具与桌面 TypeScript 检查、架构守卫、定向 Biome、差异检查及两份 OpenSpec 严格校验 | 通过。定向 Biome 有 26 条警告、1 条提示。[检查日志](/home/joshua/.cache/scholoom-review-dev-qhyrMf/biome.log) |

独立规格审查、共同接口审查及问题修复见下节。dev 接入复核确认 F 的共同保存证明随 C 接入，`priorReviewPlan` 经实际会话续做验证；F 的库主题和稿件运行端改动留在各自变更。新会话仍由受控 HTTP 模型选择并接续，内部装配、业务节点、文件、IPC 和数据库使用真实实现。

C1 本轮工程验收完成。真实模型科研质量和其他发布平台待单独验收，接入改动尚未提交。

## 2026-11-18 产品路径与独立审查

C 复用真实 Workbench 和默认内核／worker 注册，新增 `tests/ui/review-response-planning.spec.ts`。浏览器与 Electron 从同一份静态构建进入，用普通会话发现并启动审稿流程。模型夹具读取实际工具返回的资源后发起交接，合成意见、稿件和补充材料来自隔离项目。用例经普通消息确认语言、覆盖和计划，核对已确认关联、原创建身份、最终 FileEdit 的完整正文与执行归属，打开过程和报告，再归档原会话并从原计划及补充材料发起新调用。外部模型 HTTP 使用受控应答，文件、IPC、等待、SQLite、内核和 Electron 实际运行。

修改集中在审稿图的 `graph.ts`／`node-guidance.ts`、`packages/research/src/review-response-planning.ts` 和两份节点指导。三个 C 内核用例及其夹具验证修复。工作台用例复用模型应答夹具和已有静态服务器，在 `tests/fixtures/report-product/playwright.config.ts` 下单独运行；普通 UI 配置跳过这个自行管理内核的场景。

独立规格审查识别三项问题。确认判读后再次核对当前来源，来源变化保留候选并返回核查等待。附加重复摘录须来自同一意见资源且保有同一原文，其他意见文件保留独立原线程及其映射。接续工作板合并同时纳入用户明确要求调整的条目、新增或变化证据所影响的条目及其依赖。旧决定和无关条目保留。相应回归包含判读时改变来源、异源相同文字与同源重复统计、补证同时独立推迟解释条目。

| 验证 | 结果与证据 |
| --- | --- |
| `node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/review-response-{planning,graph}.spec.ts --workers=1` | 33 通过，见 [日志](/home/joshua/.cache/scholoom-review-domain-f4rF7I/kernel.log)。局部图使用资源与模型夹具。 |
| `node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/review-response-{graph,persistence}.spec.ts --grep 'restores the wait\|changed during reply interpretation\|lost create reply and missing association\|committed update with a lost reply' --workers=1` | 4 通过，见 [日志](/home/joshua/.cache/scholoom-review-review-c6rE60/kernel.log)。两条真实故障分别核对创建和更新提交后回执丢失、关联待核及只补原关系。接续用例覆盖用户调整与补证作用于不同条目。 |
| `SCHOOLOOM_REPORT_PRODUCT_SCENARIO=review-response-planning node_modules/.bin/playwright test --config tests/fixtures/report-product/playwright.config.ts` | Browser、Electron 各 1 通过，见 [产品日志](/home/joshua/.cache/scholoom-review-ui-YLoB0F/product.log)。每宿主保存模型应答、两次真实运行的 `review-evidence.json`、成果画面和内核关闭回执。早期轮次修正了内部查询、同一资源的多个打开入口和虚拟编辑器可见范围的断言。 |
| 安全收尾复验 | 占用目录拒绝启动且原实例及 PID 保持相同，见 [证据](/home/joshua/.cache/scholoom-review-occupied-qz1lGU/occupied.json)。Browser 与 Electron 各 1 通过，两个模型内核均退出码 0，配置停机。并行复跑的 Electron 曾在既有 5 秒窗口内超时，单独复跑通过。[Browser](/home/joshua/.cache/scholoom-review-ui-rRQNFk/product.log) · [Electron](/home/joshua/.cache/scholoom-review-ui-TM0dLG/product.log) · [并行超时](/home/joshua/.cache/scholoom-review-ui-Ga5Fp6/product.log) |
| 注册与共同保存证明，`graph-registration.spec.ts` 和 `research-graphs.spec.ts` 定向 | 4 通过，见 [日志](/home/joshua/.cache/scholoom-review-shared-pmF3AZ/kernel.log)。 |
| 本树 Node 24.12.0、Playwright 1.63.0 与现有 Electron 44.5.1 | `electron-vite build`、科研包及 kernel 的 `tsc` 构建、资源分发、`tsc --noEmit -p tsconfig.tools.json`、架构检查、定向 Biome、差异和严格 OpenSpec 检查通过。 |

复跑静态产品路径时，`SCHOOLOOM_REPORT_PRODUCT_RUN` 指向独占证据根，`SCHOOLOOM_UI_DATA_DIR` 指向该根下的空配置目录，`TMPDIR` 指向该根下的临时目录，`SCHOOLOOM_UI_PORT` 使用空闲回环端口，`ELECTRON_OVERRIDE_DIST_PATH` 指向本机已有的 Electron 44.5.1。

独立公共接线复核确认宿主与 worker 使用同源登记，三个旧登记保留，当前执行的保存与关联证明沿 F 共有契约。C 的 `priorReviewPlan` 另核原执行完整性及两角色证明。复核发现测试可能在配置被占用时替换内核，独立静态场景已改为占用时退出，收尾只核停机，本轮内核由其所有权回执关闭。

本节是 C 工作树完成 4.2 时的记录。内核执行采样有 120 秒上限，两次执行的终态与保存回执另由 `review-evidence.json` 记录。dev 接入结果见本页首节。

## 2026-11-18：3.3 新会话接续与 4.1 同源登记

配置接收同项目且纳入材料授权的 `prior`，接续结果写独立过程和报告。从当前计划 FileEdit 查原审稿图、原事实与两角色关联，未知先留在等待；当前合法计划和原始来源读回后，复用可核的结构、原线程和映射。新证据及依据变化只重新核查相应条目及依赖，旧决定留作历史，当前确认通过新会话消息取得。模型消费只读当前候选或真实来源。生产图描述、默认宿主和真实 worker 从同一源码登记，并共享受理前输入核查。

真实内核用例关闭／归档原会话，在新会话补充材料，保持旧成果、旧决定、三条来源关系和无关工作条目。断点用例在旧保存已写入但关联未知时拒绝新会话写入，随后从旧执行恢复；局部用例核对更换补充材料时的受影响依赖，以及来源恢复后回原等待。外部模型使用本地受控 HTTP，业务图、文件、IPC、SQLite 和两次真实会话为实际实现。

验证采用本机既有 Node 24、TypeScript 和 Playwright。三份审稿回复用例回归 41 通过（`/home/joshua/.cache/scholoom-review-followup-wvdHvh`）；独立审查触及的来源恢复／领域回归 32 通过（`/home/joshua/.cache/scholoom-review-source-resume-UoOTD2`），最后源码的受影响分支定向 6 通过（`/home/joshua/.cache/scholoom-review-last-KfzqxW`）。登记扩大回归初跑发现旧文献夹具缺原库 ID、两条既有测试启动等候 5 秒不足，以及本片测试复用已发请求身份的问题；修正夹具后按受影响场景定向复验（`/home/joshua/.cache/scholoom-review-registry-JhjiEN` 后三例与 `/home/joshua/.cache/scholoom-review-check-EWo59I`）。类型、架构、差异及 OpenSpec 检查通过。当前 10/13，真实内容判断、C 双宿主及普通 Agent 从自然对话发起图仍归 4.2／4.3。

## 2026-11-18：3.2 保存未知恢复完成

C 接入 F 的 `resources.verifySave`。回执丢失时，创建按原 operationId 读已持久回执，更新按原 FileEdit 核 before Evidence、正文、after Evidence 及原 run。图比较冻结候选并独立取实际关联证明。关联仍缺失时保持等待；控制端 `artifacts.reconcile` 补原关系后可从同 run 继续，原文件历史不增长。C 显式声明由控制端修复当前 run 的关联。

Node 24 下以独占持久目录运行三份 `review-response-{persistence,graph,planning}.spec.ts`，最终 **41 通过**。其中两例分别制造真实创建／更新成功、关联登记失败及回执丢失，核对补链前后原文件历史、真实 FileEdit 和等待恢复。另验收取消后新 run 不认领原创建或补旧关联。外部模型为本地 HTTP 夹具，worker、IPC、文件与 SQLite 为真实实现。证据根为 `/home/joshua/.cache/scholoom-role-save-closed-sAcJFg`。构建、工具类型、架构和定向 Biome 同通过，保留既有代码警告。

F 的[共同证明交付](/home/joshua/orca/workspaces/Scholoom/research-workflow-foundation/openspec/changes/verify-graph-role-save/delivery.md)记录首次失败、独立审查和构建环境差异。当前8/13，后续为3.3 prior 新调用及第4组产品接入与验收。

## 2026-11-09：3.2 真实保存的独立部分

2026-11-09，Task `task_7e0ffd184b6c`／Dispatch `ctx_0b83cd0b0920`。按协调者`msg_bc5d35e32791`到达本片停止点：交付不依赖新公共接口的真实保存及核查，**完整3.2仍未完成，进度保持7/13**。待F提供worker当前执行只读保存／关联证明后，再完成更新和关联未知的等待恢复；不空等或在C复制公共权威。没有实施3.3 prior新调用、4.1产品登记、双宿主或C2/C3。

### 精确写集、来源与当前行为

修改`apps/kernel/src/research-graphs/review-response/graph.ts`和`tests/kernel/review-response-graph.spec.ts`；新增`tests/kernel/review-response-persistence.spec.ts`及`tests/fixtures/review-response-planning/{registry.mjs,worker.mjs,persistence.ts}`。文档仅本change的proposal／investigation／design／tasks／delivery。没有修改config、node-guidance、领域schema／核查、F role-save／task-navigation、公共protocol／harness、生产index、源仓库或其他树。原全部WIP保留，未安装、改锁、提交／合并／切分支。

ResearchSpec仍固定`62e442d07acb078c91fabe7e8f96da8e13033e8e`，revision-master仍为`13e69610f216f816f106d1a2a1672eedfa01ac9a`，2026-11-09作者复制／改编／分发授权及独立第三方说明不变。本片只是Scholoom原生保存／任务接线，没有新增源运行代码或资源拷贝，没有源业务测试或真实科研模型实跑。B的persistence模式仅作同项目真实测试接线参照，未复制整个图或另建保存状态机。

实际图变化沿design的覆盖→工作板→计划确认：确认契约与历史决定不变；计划接受保存后进入独立deliver，按当前来源、两个角色的完整read／真实editId／关联及领域接受范围核查，正常角色可机械completed，宿主交付为usable／notAssessed。创建未知先只查原operationId并读回冻结内容，核清原效果后才检查来源变化，不为坏来源跳过原效果查询；变化时停止新的后续保存。更新未知经get_file_changes／read_file_edit核原before Evidence、同run／session及实际编辑，只输出具体FileEdit诊断，仍保持等待，**没有用同文或FileEdit来源冒充关联证明**。

可选任务消费服务器生成的原TaskRef／历史输入／workItem，写前交叉核entry身份并保护任务入口；两个成果映射原helper的process／report导航。任务CAS失败或保存已提交但回执未知进入delivery等待，明确核查直接重读／补缺导航，不再写角色或重新生成科研内容，不改变任务waiting状态。语义retry决定本身需要1次decision HTTP调用，analysis／atomization／workboard不重跑；应用重开与只读查询不增加模型请求。

### 实际验证与两次源码稳定点

持久独占证据根：`/home/joshua/.cache/scholoom-c32-persistence-YppkiD/`。`baseline.json`与`before/`保存本Task第一次编辑前源码／文档／锁；初次源码冻结为`source-freeze.json`（07:18:47Z）及`source-increment.patch`，TaskRef保护修复后为`source-freeze-v2.json`（07:27:57Z）及`source-increment-v2.patch`。最后仅补测试资源ref的运行时收窄assert，无生产语义变动；对应最终窄快照和单项复验另保留，不把旧点测试冒称新源码全量结果。

| 命令／入口 | 结果与日志 |
| --- | --- |
| 本树12包按各自package.json的build脚本拓扑构建 | 全部exit0，topology-build.json／.log及逐包build日志；顺序protocol→platform→programs→broker→models→projects→library→client→research→editor→harness→kernel。Node只调用各包原脚本，不用pnpm/npm/npx/yarn包装，不借其他树dist；依赖不重新安装。 |
| `node node_modules/typescript/bin/tsc -p apps/kernel/tsconfig.json` | 受影响图每次变更后重建kernel；最终TaskRef修复构建kernel-build-v2.log退出0，其他包源码未变。 |
| 首个真实成功路径 | first-real.log为1 passed：真实两角色、FileEdit执行归属、三次普通消息确认、应用重开原等待；当时本片终点还是3.1的plan-accepted。 |
| 07:18源码点全量本片回归，下列Playwright命令 | **40 passed（4.2m）**，playwright-final.log：19局部图＋12领域＋9真实persistence。覆盖普通保存／更新basis与完整读回、创建回执丢失、人工竞争、真实任务CAS和已提交未知、提交后取消／重开、先核创建后阻来源变更、真实关联故障控制端补链、更新未知只读历史诊断。该40项不包含后来补的TaskRef保护修复。 |
| 07:27 TaskRef修复后的定向回归，同三文件加`--grep 'schema-valid task snapshot\|task navigation\|review-response-graph\|review-response-planning'` | **34 passed（2.0m）**，playwright-v2.log：31局部／领域＋真实错绑拒绝＋任务CAS／已提交未知两例。最终测试ref收窄assert后单项复验与类型检查另记，不重复旧矩阵。 |
| 定向TypeScript、Biome及架构 | 命令入口见下方；最终结果与未运行范围在末节追加。前轮已有全树editor缺项不作为本轮结果：本轮12包真实构建已通过。 |

```sh
SCHOOLOOM_REVIEW_TEST_ROOT=/home/joshua/.cache/scholoom-c32-persistence-YppkiD \
node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts \
  tests/kernel/review-response-persistence.spec.ts tests/kernel/review-response-graph.spec.ts \
  tests/kernel/review-response-planning.spec.ts \
  --output /home/joshua/.cache/scholoom-c32-persistence-YppkiD/final-results

node node_modules/typescript/bin/tsc --noEmit --target ES2023 --lib ES2023 \
  --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess \
  --exactOptionalPropertyTypes --skipLibCheck --types node \
  tests/kernel/review-response-persistence.spec.ts tests/kernel/review-response-graph.spec.ts \
  tests/kernel/review-response-planning.spec.ts
```

代表样本均使用隔离合成项目/profile、真实任务及文件。真实部分为KernelApplication、实际factory与F helper、独立worker／IPC、SQLite checkpoint、ProjectStore／FileEdit、资源端口、任务编排及执行关联；只有外部模型为合成Anthropic兼容本机HTTP。有限故障包装先调用实际create／save或在真实任务CAS前插人工保存，不替换存储、CAS、可信身份或回执。关联代表在真实ProjectStore.linkArtifact失败后保留原pending记录，原控制端artifacts.reconcile补链，再沿原creation核回；没有直接改checkpoint里的confirmed。finally仅关闭本轮app和HTTP server，不使用用户数据／付费模型／dev服务器。重开指同父测试进程close/new KernelApplication与真实领域存储、worker重建，不是OS断电实验。

### 首败、修复与独审

- red-create.log：旧图save等待不接消息，已提交创建不能恢复；现在明确重试只查原operationId，不新增原文件FileEdit，随后才保存另一个角色。
- red-delivery.log：旧片仍停plan-accepted；现在独立deliver核清角色及任务再机械完成，科研充分性保持notAssessed。
- delivery-recovery.log的取消代表首败是夹具只等5秒、worker尚未进注入点，改为实际启动用的30秒等待后cancel.log通过；不称为业务取消缺陷。source-change首败是测试漏传现有文件basis，修正真实resources.save的basis后再核顺序；history-source.log两项已通过，不把失效夹具当源行为oracle。
- red-update-history.log：旧诊断没有核原FileEdit；现在真实历史诊断包含匹配editId，新的save等待身份已形成后再断言不重放。更新仍缺关联只读证明，测试明确保持等待。
- B独审与自查同点发现TaskRef入口错绑保护：旧07:18构建以合法schema的task=T／entry=X／update=T实复现任务T新增FileEdit并被JSON改写，red-task-binding.log保留。prepare已提前核entry.source／projectId／fileId与TaskRef一致；新样本核T/X正文和FileEdit均不变、0模型、报告未创建。B发现消息`msg_632c88f53cc3`、协调者复核`msg_67b76d339c7e`保留，不能把helper在deliver的晚校验算写前保护。
- 初次定向类型检查暴露默认randomUUID导致instructionId被推成UUID模板类型，已显式string；TaskRef新样本的通用ResourceRef再补project分支收窄，运行时亦assert，不放宽公共类型。Biome格式通过stdin生成patch后apply_patch写回。

B独审Task `task_e88158f595ec`／Dispatch `ctx_6f73ebe037ff`已核本Task起点、冻结窄差异和真实日志；C实际只读核对其[最终审查报告](/home/joshua/orca/workspaces/Scholoom/research-framing/openspec/changes/add-manuscript-framing-plan/c-persistence-review.md)。结论为当前所交切片Standards／Spec均无遗留确证问题，TaskRef防覆盖P2已关闭；完整3.2仍待F只读证明，未签C1或产品路径。B未构建／运行C，只核源码、日志与冻结摘要，最终12项源码／依赖读取前后一致。3.1历史审查及4.3整条路径／科研评价各有范围，不因本片而勾4.3。

### 本片最终检查

最终源码／测试清单为`source-freeze-verified.json`及`source-increment-verified.patch`（07:37:49Z）；生产图与07:27的v2一致，之后仅补测试读取结果的project ref断言。该测试最后版本以`task-binding-verified.log`实跑**1 passed（22.6s）**，不是将07:18的40项计为最终41项。40→34→1三份日志分别对应已说明的源码／测试增量，未为无关路径重跑旧矩阵。

| 最终检查 | 结果及证据 |
| --- | --- |
| 上述定向TypeScript命令 | exit0，typecheck-verified.log为空；kernel-build-v2.log亦exit0。没有声称桌面全树类型或打包验证。 |
| `node node_modules/@biomejs/biome/bin/biome check`，参数为本graph目录及上述5个自有测试／fixture文件 | exit0，biome-verified.log为9文件、0错误、1条既存optional-chain warning及1条测试模板字符串info，未把警告写作无诊断。 |
| `node scripts/check-architecture.ts` | exit0，architecture-final.log为14模块、358文件、0 findings、0 granted exceptions；之后生产仅增加现有prepare中的入口身份比较，未改变依赖。 |
| `openspec validate add-review-response-planning --strict --json --no-interactive`／`openspec schema validate scholoom-dev` | strict为1通过／0失败，schema有效，openspec-strict.json／openspec-schema.log；只证明结构。 |
| `openspec instructions apply --change add-review-response-planning --json` | ready、7/13完成／6未完成，apply-progress.json；本片完整3.2仍未勾，非all_done。 |
| `git diff --check`／锁文件diff／本change本地文件链接 | 全部exit0，diff-check.log／lock-diff.log／link-check.log；未验证Markdown锚点或Mermaid渲染。F两个helper及config／guidance／领域模块摘要沿初始baseline保持，无其他树写入。 |
| 最终冻结及独立审查 | source-freeze-verified.json／source-increment-verified.patch；freeze-check.json核源码／依赖无变化，原helper和锁一致。B报告的独立结果见`/home/joshua/.cache/scholoom-b-review-c32-O1gQDP/`及上述最终报告；仅已交部分签收，非完整3.2。 |

### 剩余前置与下一步

当前唯一公共缺口详见investigation顶部：F提供绑定当前context的**只读**原保存／执行关联证明，复用宿主既有verifySave责任；不收任意run/path、不递归graphCalls、不新建补关系服务。C接入后补更新／关联未知的等待恢复并复验，才可勾完整3.2。当前更新已查到真实FileEdit也不推进或重放；失去历史或无唯一证明时保留未知。

3.3 prior新调用、4.x生产登记／发现／双宿主／新会话、真实科研质量及目标平台均未验。正常测试专属图的usable不能算产品图已登记；本片源码可独立审查和交接，但不是完整C1交付。既有3.1语言／覆盖／计划确认及历史材料保持，未借测试授权开放产品能力。

## 3.1交付记录（历史）：工作板及真实计划接受等待

2026-11-09，Task `task_f3e90d9104f6`／Dispatch `ctx_dd8ff88fffcb`，仅补完3.1，当前7/13。沿用户“继续本阶段实施”及本次有界分发执行；**整体C1未完成**，3.2／3.3和第4组仍未勾选。本片接受计划后保存事实并停在`plan-accepted`，不报告整体交付，也不执行正文、实验、回复或C2。此前第1／2组记录保留在下文。

### 精确增量、来源及权威

- `apps/kernel/src/research-graphs/review-response/graph.ts`、`node-guidance.ts`：复用既有factory、LangGraph等待和F helper。覆盖决定保存并读回后才调用workboard节点，完整候选和Markdown报告保存读回后才进入plan等待；普通用户消息核当前wait、真实instruction、保存角色及来源Evidence，接受冻结用户实际审阅的旧basis，另存接受后的新版本。新增职责schema只允许workboard／blockers／nextActions，不让模型输出覆盖决定或批准。
- `packages/research/src/review-response-contracts.ts`、`review-response-planning.ts`：同份constraints新增可选scope（mapping／plan，缺省mapping）；仅计划约束不改变覆盖适用范围，计划适用范围保留全部约束。语言或映射变化退回对应确认，映射变化清旧工作板和阻塞；历史决定保留。没有第二审批库、公共protocol或公共保存状态机。
- `packages/research/workflows/review-response/workboard-planning.md`、`SOURCE.md`：消费已固定的workboard Procedure，补本项目节点职责和未受影响项保留规则。ResearchSpec仍为`62e442d07acb078c91fabe7e8f96da8e13033e8e`，revision-master仍为`13e69610f216f816f106d1a2a1672eedfa01ac9a`；作者2026-11-09复制／改编／分发授权及独立第三方说明不变。未增加源字节快照或源运行代码，不声称新MIT许可或Python保真转换。
- `tests/kernel/review-response-graph.spec.ts`、`review-response-planning.spec.ts`、`tests/fixtures/review-response-planning/graph.ts`：新增原创工作板及真实消息样本，核局部缺证、计划调整、覆盖保留／失效、未受影响项、旧wait、Agent／歧义拒绝、撤权／旧basis、排除清旧语义、空板／越权字段／容量及批准前basis。来源及用户输入均为自制数据。
- 文档写集仅本change的`design.md`／`tasks.md`／`delivery.md`及本路线文档。`index.ts`／`config.ts`、F `role-save.ts`、公共harness／protocol／registry／构建脚本和其他树均未改。

工作板逐项呈现状态、优先级理由、目标／待定位、已有证据、缺口、依赖、确认需要和下一步；缺数据项为blocked，独立解释项仍可规划。计划只接受完整当前候选，调整后换保存basis和wait；映射未变不再原子化。对应proposal的追溯、唯一计划和真实确认已增加本片局部证据；保存恢复、新会话和产品完成判据不能据此签收。design变更总览的覆盖→工作板→计划等待已由实际StateGraph实现，其host／worker及新调用路径仍待后续。

### 本片实际验证

持久独占日志目录：`/home/joshua/.cache/scholoom-c1-workboard-awNL8u/`。Node `v24.12.0`；直接使用本树既有工具及本树产物，没有pnpm包装、依赖安装或其他树dist。

| 命令／入口 | 实际结果及日志 |
| --- | --- |
| `node_modules/.bin/tsc -p packages/research/tsconfig.json` | 退出0，research-build-final.log；只构建本次改变的领域包，依赖沿本树前轮已构建产物。 |
| 在`packages/research`执行`node build-resources.mjs`，随后Node从本树dist调用`ResearchContent.reviewResponseNode('workboard-planning')` | 退出0，新局部指导实际读到，resources-build-final.log／resource-read-final.log。 |
| `node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/review-response-graph.spec.ts tests/kernel/review-response-planning.spec.ts --output /home/joshua/.cache/scholoom-c1-workboard-awNL8u/verified-results` | **31 passed**（19图＋12领域），playwright-verified.log；最后一次修改测试辅助assert后重新通过。 |
| 下列定向TypeScript命令 | 退出0，typecheck-verified.log；未称全树typecheck通过。 |
| `node_modules/.bin/biome check`，参数为上述2图文件、2领域文件、2测试及graph夹具 | 退出0，7文件、0错误、1条前轮已有useOptionalChain风格warning，biome-final.log；格式由stdin生成补丁后apply_patch写回。 |
| `node scripts/check-architecture.ts` | 退出0，14 modules、358 files、0 findings，architecture-final.log。 |
| `cmp apps/kernel/src/research-graphs/role-save.ts /home/joshua/orca/workspaces/Scholoom/research-workflow-foundation/apps/kernel/src/research-graphs/role-save.ts` | 退出0，F原helper无分叉。 |
| `openspec validate add-review-response-planning --strict --json --no-interactive`／`openspec schema validate scholoom-dev`／`openspec instructions apply --change add-review-response-planning --json` | strict为1通过／0失败，schema通过，apply为ready、7/13完成；openspec-strict-final.json／openspec-schema-final.log／apply-progress-final.json。仅3.1新增勾选，非all_done。 |
| `git diff --check`／锁文件diff／本地Markdown链接核查 | 均退出0；锁无差异，11份所属Markdown的本地目标缺失0，diff-check-final.log／lock-check-final.log／planning-links-final.log。未验证Markdown锚点或渲染Mermaid。 |

```sh
node_modules/.bin/tsc --noEmit --target ES2023 --lib ES2023 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --skipLibCheck --types node apps/kernel/src/research-graphs/review-response/index.ts tests/kernel/review-response-graph.spec.ts tests/kernel/review-response-planning.spec.ts
```

初次红灯red-workboard.log为4失败／12通过：覆盖接受仍停旧终点、没有工作板／计划等待及空板诊断；green-workboard.log为28通过。补边界后的regression-workboard.log为1失败／30通过，失败源于测试将ResourceEvidence与含capabilities等字段的完整ResourceDescriptor严格比较；修正为核实际ref／basis，不改批准逻辑。最终31项通过，失败和过程日志均保留。没有运行源项目测试，不将源定义阅读当实际oracle运行。

### 实际／替身、审查及下一步

真实执行本私有factory、同份领域核查、F原helper及LangGraph interrupt；资源端口为内存替身，AgentConsumer为进程内受控响应，MemorySaver与bindGraph适配亦在同进程。测试穿过真实普通消息resume契约，非直接设置accepted；不声称真实worker、FileEdit、数据库落盘、HTTP模型或Browser/Electron验收。语义模型对优先级、缺口与未受影响项的科研质量判断仍需后续内容审查，结构检查不证明自然语言没有所有虚假陈述。

本片已自查职责输出边界、批准前完整读回、撤权清除、当前／旧候选及计划范围，未新增独立审查结论；第2组B审查仍只覆盖其历史范围，第4.3完整审查未完成。没有新的共享接口缺口或许可阻塞。下一步限定3.2核保存未知／并发／恢复和3.3从材料新调用接续；之后F协调公共登记并由C验真实worker／FileEdit产品路径。查询和未知保存不自动重放，当前save等待仍不开放自动重试。

## 第2组交付记录（历史）：语言与覆盖独立图切片

2026-11-09，Task `task_3660e34960a2`／Dispatch `ctx_aefe3225eca8`，完成2.1–2.3，当前6/13。**整体C1未完成**：覆盖接受后保存决定并停在 `coverage-accepted` 的真实LangGraph interrupt；无工作板生成、计划接受或公共注册。以下为当前结果，第1组原记录保留在后文。

### 成果、数据及共享写集

`apps/kernel/src/research-graphs/review-response/{index,config,graph,node-guidance}.ts` 提供私有description/factory、严格输入／材料范围核对、实际资源读取、职责内consumer、领域核查及保存后等待。稿件结构、主张、支撑、风险先保存，再做原子化；原线程及双向映射保存后才问完整覆盖。语言／覆盖决定绑定当前wait、实际用户instruction、原候选Evidence及重核来源，Agent派生消息、含糊回复、模型额外批准字段和旧wait均不能直接接受。

`role-save.ts` 从F树同路径精确同步，未改实现，cmp为0；不是复制B整图或自造保存状态机。图把冻结意图放在副作用前，以maxAttempts:1的LangGraph task调用F helper。process/report分别保存及读回，保留实际旧回执作为CAS依据；未知保存停在save等待，本片不重放或凭同文认领，主动核查流程留3.2。

当前用户约束由单份计划可选constraints承载（实际instructionId、原答复、适用sourceIds），类型和快照沿同一领域schema；节点notes只派生，不另存当前权威。排除B保留仍作用A的约束、清旧正文／派生理解／历史语义指令，保留真实保存依据。混合A/B约束先待澄清，用户明确重述可通过统一替换既有约束的动作继续，不会永久卡住或无提示删掉A限制。替换只改变当前约束，既有项目文件修改历史和实际指令为历史权威；本片未验证真实FileEdit历史检索。给decision consumer的完整受审快照不含decisions历史；异常选择只发当前用户消息和必要身份元数据，避免历史快照中已撤权内容回流。

两个共享文件获本次Orca ask明确批准并须由接入者合并窄增量：

- `packages/research/src/content.ts`：复用ResearchContent增加固定四节点读取，拒绝任意路径，缺资源返回unavailable。
- `packages/research/build-resources.mjs`：只增加C1目录到dist/review-response的复制，保留其他资源逻辑；不整文件覆盖D的分发增量。

领域最小变更仅review-response-contracts.ts／review-response-planning.ts的可选当前constraints及其完整性／决定范围；SOURCE同步真实消费与F来源。测试为review-response-graph.spec.ts及自有graph.ts夹具，原12项领域测试仍通过。未修改公共protocol、共享index、harness或其他树，未安装／升级、改锁、提交／合并／切分支，未用真实用户数据或付费模型。

### 最终实际验证

全部日志位于持久独占目录 `/home/joshua/.cache/scholoom-c1-graph-0kCHdi/`。语义源码最后修改在下列最终运行之前；其后仅补文档及任务状态。构建直接使用现有工具及package脚本真实命令，未走pnpm包装。

| 实际命令 | 结果／日志 |
| --- | --- |
| `node_modules/.bin/tsc -p packages/research/tsconfig.json` | 退出0，research-build-final.log；所需protocol/platform/broker/client/models/harness本树TS已按依赖顺序编译，models-build.log／harness-build.log保留。 |
| 在packages/research目录执行 `node build-resources.mjs` | 退出0，resources-build.log；实际资源复制，本轮没有借其他树dist。 |
| `node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/review-response-graph.spec.ts tests/kernel/review-response-planning.spec.ts --output /home/joshua/.cache/scholoom-c1-graph-0kCHdi/final-results` | **25 passed**，13图＋12领域，playwright-final.log。 |
| 下列完整定向TypeScript命令 | 退出0，graph-typecheck-final.log；不是全树kernel构建或全树typecheck。 |
| `node_modules/.bin/biome check apps/kernel/src/research-graphs/review-response apps/kernel/src/research-graphs/role-save.ts packages/research/src/content.ts packages/research/build-resources.mjs packages/research/src/review-response-contracts.ts packages/research/src/review-response-planning.ts tests/kernel/review-response-graph.spec.ts tests/fixtures/review-response-planning/graph.ts` | 退出0，biome-final.log，11文件；保留1条useOptionalChain风格warning，无错误。格式通过stdin生成补丁再apply_patch写回。 |
| `node scripts/check-architecture.ts` | 退出0，14 modules、358 files、0 findings，architecture-final.log。 |
| Node实际调用构建后的ResearchContent.reviewResponseNode，读取intake／manuscript-analysis／comment-atomization／workboard-planning并尝试../private | 4项非空实读成功，任意路径以invalidRequest拒绝，resources-read-final.log。这是dist实际读取，不是静态路径检查。 |
| `cmp apps/kernel/src/research-graphs/role-save.ts /home/joshua/orca/workspaces/Scholoom/research-workflow-foundation/apps/kernel/src/research-graphs/role-save.ts` | 退出0，独立审查者亦核对一致；F冻结接口无分叉。 |
| `openspec validate add-review-response-planning --strict --json --no-interactive`／`openspec schema validate scholoom-dev`／`openspec instructions apply --change add-review-response-planning --json` | 结构／schema通过；apply为ready、complete:6／remaining:7，不是all_done，openspec-strict-final.json／openspec-schema-final.log／apply-progress-final.json。14份所属Markdown本地文件链接缺失0，planning-files-final.log；git diff --check无输出，锁无差异。 |

```sh
node_modules/.bin/tsc --noEmit --target ES2023 --lib ES2023 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --skipLibCheck --types node apps/kernel/src/research-graphs/review-response/index.ts tests/kernel/review-response-graph.spec.ts tests/kernel/review-response-planning.spec.ts
```

初次按全packages拓扑编译在editor遇 `Cannot find module 'editor'` 既有提供者缺项，dependency-build.log保留；本片改为所需依赖编译，未扩大安装／构建外部编辑器、未把全树构建列通过。最初缺文件红灯red-language.log，随后调整理由未保存的red-regressions.log、独审三项red-review.log及混合约束red-mixed.log均保留；最终对应回归已绿。不为历史失败覆盖日志。

### 实际、替身与独立审查边界

实际代码是本factory、F helper、共同控制契约校验、领域模块和LangGraph StateGraph／interrupt；MemorySaver及bindGraph适配在同一进程中保留checkpoint。资源端口与AgentConsumer是进程内受控替身，来源、模型结果和用户消息均为合成输入；没有HTTP科研模型、真实worker、FileEdit、SQLite落盘或Browser/Electron路径证据。

恢复反例是在消费语言回复并形成覆盖候选后，注入下一graphWait发布前bindGraph失败；用持久的同一resume输入重建driver，重得覆盖等待且无额外保存或consumer调用。这只证明该MemorySaver中断窗口，不称OS重启或实际worker崩溃恢复。旧basis、撤权、scope收缩、容量、含糊／Agent拒绝、模型伪造字段、旧wait、人工改候选、unknown create均有局部回归。

B受协调者派发做只读双轴审查（Task task_6030e1fdb68e／Dispatch ctx_8e337b84c821），指出结构应先保存、有效约束应保留、已消费resume应接续及混合约束替换路径；均先红后绿。2026-11-09最终消息确认已核稳定源码及25项、类型／资源／架构日志，本片无遗留确定缺陷；没有将该有界审查算作4.3完整跨模块审查。已只读核对[独立审查定稿](/home/joshua/orca/workspaces/Scholoom/research-framing/openspec/changes/add-manuscript-framing-plan/c-review-response-review.md)，该报告保存具体行号、已修Standards1项／Spec3项及未验边界；C未修改B报告。

### 下一步

本次到第2组止。第3组从coverage-accepted补工作板、计划接受及保存未知效果主动核查、新会话材料接续；本片save未知等待不开放自动重试。第4组再由F顺序协调公共index、真实host/worker与产品验收。F将增加受理前 `GraphFactory.validateInput(selection)`，待稳定同步后4.1应复用本片checkReviewInputs，同一材料规则不另写；本次只在私有factory核对，不能称已完成受理前公共接线。最终4.4仍未勾选。

## 第1组交付记录（历史）

## 当前状态与成果

2026-11-09，Task `task_55e4ebb660c6`／Dispatch `ctx_65fcb46f8625`，仅完成 [tasks](tasks.md) 第1组1.1–1.3。整体C1尚未交付，后续10项保持未完成，最终交付记录任务4.4不勾选。本次保留所有已有未提交规划和合成输入，没有提交、合并、切分支、安装／升级依赖、改锁或修改用户数据。

- `packages/research/workflows/review-response/`：SOURCE记录固定ResearchSpec提交 `62e442d07acb078c91fabe7e8f96da8e13033e8e`、revision-master上游 `13e69610f216f816f106d1a2a1672eedfa01ac9a`、实际子资源链和2026-11-09作者复制／改编／分发授权；四份局部指导分别服务输入、稿件理解、原子化和工作板。不声明新公开许可，不搬数据库、Python运行脚本、server、模板或round。
- `packages/research/src/review-response-contracts.ts`：领域独有JSON Schema，复用公共ResourceEvidence；计划、线程、原子关系、覆盖、工作板和决定快照的类型由同一schema推导。没有公共protocol变更或第二份业务状态存储。
- `packages/research/src/review-response-planning.ts`：`assessReviewResponsePlan`核真实调用方传入的完整读取、版本、原文切片、双向映射、章节／主张引用、工作板完整性与依赖；返回领域问题、UTF-16当次位置、字符诊断及决定适用性。输入／结构／计划问题分范围影响确认，不让未完成结构阻塞此前语言决定。`reviewCommentCoverage`复用源统计口径，30／50只作诊断，不替代语义覆盖。
- `packages/research/src/node.ts`：仅增加本模块命名导出，供后续图和同一Interface上的独立测试消费。`tests/kernel/review-response-planning.spec.ts`及自有夹具覆盖稳定行为；不从源测试复制输入或生成假科研结果。

对应proposal：原文及多对多追溯已有确定性核查；唯一材料schema及决定绑定已有领域实现。真实用户等待、实际文件保存、角色关联、新会话与产品入口仍属后续任务，完成判据2–5不能据本片签收。设计[总览](design.md#变更总览)中本片仅实现科研域核查及局部素材，未实现C1 StateGraph或其宿主路径。

调用者传入 `assessReviewResponsePlan(candidate, {projectId, reads, decisionReceipts})`。reads必须是当前授权的实际读取，decisionReceipts必须由宿主核实保存快照、消费消息及当前wait后选择；不得从模型输出或计划JSON反向生成。缺少证明不会变成批准，同范围多项当前证明为ambiguous；JSON重排／删历史行不能恢复接受。此函数不理解用户答复语义，也不执行保存、等待或消息消费。

## 实际验证

环境为本树现有Node／TypeScript／Playwright工具链，直接调用 `node_modules/.bin`，未使用会重解析依赖的pnpm包装。只编译本树protocol、platform、research；未借其他树dist。日志保留目录：`/tmp/scholoom-c1-domain-9lTON4/`。

| 命令／入口 | 结果与证据 |
| --- | --- |
| `node_modules/.bin/tsc -p packages/protocol/tsconfig.json`、同命令platform | 退出0；protocol初次输出为空，platform记录于platform-build.log。只作本模块依赖编译。 |
| `node_modules/.bin/tsc -p packages/research/tsconfig.json` | 退出0，research-build.log；这是TS编译，不冒称完整包资源分发已构建。 |
| `node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/review-response-planning.spec.ts --output /tmp/scholoom-c1-domain-9lTON4/final-results` | **12 passed**，playwright-final.log。通过真实科研域node导出调用，无模型、数据库或服务器；读取结果、身份／basis和宿主决定证明均为明确自制数据，未验证真实资源提供者、FileEdit或wait接线。 |
| `node_modules/.bin/tsc --noEmit --target ES2023 --lib ES2023 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --skipLibCheck --types node tests/kernel/review-response-planning.spec.ts tests/fixtures/review-response-planning/plan.ts` | 退出0，domain-tests-typecheck.log，定向测试与夹具类型通过。 |
| `node_modules/.bin/biome check`，参数为本模块2源码、node.ts、测试及夹具 | 退出0，Checked 5 files，biome-final.log。格式调整通过stdin生成补丁，再apply_patch写回，无绕过既有文件编辑限制。 |
| `node scripts/check-architecture.ts` | 退出0，14 modules、353 files、0 findings，architecture.log。未新增例外。 |
| `openspec validate add-review-response-planning --strict --json --no-interactive`／`openspec schema validate scholoom-dev` | 均通过，strict为1 passed、0 failed；openspec-strict.json／openspec-schema.log，只证明结构。 |
| `openspec instructions apply --change add-review-response-planning --json` | state:ready，total:13、complete:3、remaining:10，apply-progress.json；不是all_done。 |
| 只读本地文件链接／任务／Git范围检查 | 15份Markdown文件链接缺失0；仅1.1–1.3勾选、4.4未勾选；git diff --check无输出、pnpm-lock.yaml无差异。未渲染Mermaid或核锚点，未跟踪文件也已在上述定向Biome范围核查。 |
| 首次 `node_modules/.bin/tsc --noEmit -p tsconfig.tools.json` | **未通过**，tools-typecheck.log：其他kernel/client/editor等包dist未构建；当时夹具的宽ResourceRef类型随后也已修复，并通过上述定向类型检查。未扩大到全树构建／重跑，不能称全树typecheck通过。 |

TDD红绿证据保留：red-coverage.log（缺模块）、red-plan.log（缺导出）、red-evidence.log（混合新旧basis误认）、red-blank.log（空白理由）、red-decisions.log（跨项目决定）、red-domain-duplicates.log及red-secondary-relation.log（线程附加来源及其关系）、red-decision-order.log（JSON顺序）、red-scopes.log（早期语言确认及不存在的关联主张）；对应后续green日志和最终12项通过均保留。中间ES2023不支持String.isWellFormed的类型问题已用显式code point检查修复，没有改编译目标或依赖。

独立预期来自已确认spec和固定源静态阅读：workspace_db.py:865–1031的分母、区间并集、Python round及raw_thread_source_spans口径。含零分母、重叠、duplicate_filtered、30／50圆整边界和偶数舍入；未运行源Python或源业务测试，不把阅读定义当源实跑。

## 审查与问题处理

父协调者在本次编码期间做有界审查，提出两项已闭合问题：

1. 单primary线程模型不能表达包含／排除重复两套统计。对照源1003–1029的SQL，确认为raw-thread来源而非atomic relations；新增线程additionalSources并验证其实际切片，关系可指向该线程任一真实来源。通过assess入口的样本得inclusive36/49=73.47%、nonDuplicate18/49=36.73%，同时保留未映射要求；字符比例高也不确认。含已解释期刊抬头的低比例9.82%样本可据语义及用户证明接受。
2. 当前决定不能归JSON数组顺序所有。改为宿主当前证明集合，无唯一证明时保守待核；同一回执集合下重排或删除reject行仍不恢复accept。计划调整使计划决定历史化，覆盖未变则保留；跨项目证明、Agent来源和手工accepted不形成批准。

容量沿现有共同资源UTF-16完整读取上限：resources create/save schema的maxLength262144、read.unit=utf16及原综合图content.length检查；本模块对序列化计划用262144 UTF-16单元作保守可读回界限。不是新设256KiB字节门槛，中文90,000字符（UTF-8超过256KiB）样本仍可核查；超容量计划停止而不截断。

本片自查还将依赖核查改为有界拓扑遍历，避免在共享依赖路径上反复递归。未进行独立全包审查；后续关键保存、并发和worker整合仍按任务4.3审查，父协调反馈不冒充该最终审查完成。

## 未完成事项与下一步

第2–4组均未执行。下一次有界分发需先核F真实role-save同步；在本schema上接严格配置及语义节点、实际读取、三类真实等待和真实保存。后续图必须保留Annotation的graphResume／graphWait通道，并经真实worker确认，不能以局部图替身通过替代。

本模块不能从文字判断请求是否独立、合并是否恰当或证据是否充分；这些由局部节点结合真实材料判断，用户确认及内容审查仍必需。只有计划状态，不接受completed实验／正文修订状态，不等于能识别所有虚假自然语言科研陈述。

局部指导资源目前在源码目录，未接生产Graph或资源分发加载；后续实际消费时需在所属写集内落实定位及打包。真实保存／关联、未知效果恢复、普通消息wait、新会话、Browser/Electron及真实科研模型均未验证；未调用付费模型、启动开发服务器或使用真实用户数据。此中途交接仅签收领域第一片，不签收整体C1。
