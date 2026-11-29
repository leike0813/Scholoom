# 开发说明

## 模块与入口

| 包 | 当前职责 | 后续实现边界 |
| --- | --- | --- |
| `apps/kernel` | 内核宿主装配、CLI、物理容器升级和投影 | 绑定所属仓储与窄端口，不保留领域副本 |
| `packages/projects` | 项目、文件身份、条件保存、回收及成果关联 | 受控原生入口 `/node`，宿主注入容器初始化 |
| `packages/library` | 题录、附件、阅读记录、批次及材料解析适配 | 受控原生入口 `/node`，项目材料经窄端口取得 |
| `packages/harness` | 会话仓储、执行监督、工具收据、checkpoint 和受管执行桥 | `/node` 装配会话，`/worker` 启动受管执行 |
| `packages/research` | 方法内容、尝试、实际读取与交付检查 | 仅访问自身表，生产经 broker 使用领域与 harness 契约 |
| `packages/editor` | 人工科研写作的开放格式转换、受管排版与产物 | `ManualApplication` 独立装配，不加载 harness、会话或模型；行为以当前 editor OpenSpec 为准 |
| `packages/programs` | 项目程序环境、计划授权、持久运行、日志及输出观察 | 人工与 Agent 共用同源契约，运行机制复用 platform，记录仅访问自有表 |
| `packages/models`、`packages/platform`、`packages/broker` | 模型及凭据、资源与进程机制、能力路由及共同 RPC | 具体迁入及验收范围见当前 change |
| `apps/desktop` | Electron main、sandbox preload、React renderer | 人类工作台，经共同客户端调用内核 |
| `apps/zotero-host` | 独立 Electron main 与隐藏 Chromium 页面 | 固定 Zotero 10 基线的通用兼容层与选定插件适配 |
| `packages/protocol` | JSON Schema 与推导的 DTO、协议版本 | 客户端和内核共同使用的调用及事件契约 |
| `packages/client` | 共同 WebSocket、认证、类型化业务调用、范围订阅及重连 | 后续领域能力 |

共享包与内核构建为 ESM；Electron main/preload 构建为 CJS。根 `pnpm build` 按工作区依赖顺序构建。`pnpm typecheck` 先生成共享包声明，确保刚安装的工作区也能解析共享接口。

Electron 工作台和 CLI 共用独立 Node 内核，浏览器开发入口经同一客户端连接。关闭或退出工作台只关闭界面；兼容宿主已有认证监督及固定原包的共同文献接线，Linux隔离库中的普通冷启动、重启和双宿主消费者已验。兼容宿主默认禁用，启用使用下文固定资源及叶设置；真实用户库仍受保护，不因隔离验收而开放。

协议 schema 是 DTO 的事实源，类型从 schema 推导；客户端和内核使用 Ajv 校验消息、认证、状态及引导结果。连接状态不代表研究指令已经可执行。

客户端与内核 WebSocket 入口共用双向 RPC peer，业务请求经 KernelApplication 的类型化提供者映射与 broker。协议版本为 4；操作载荷、等待策略及副作用由分域 schema 提供。Agent 和 PDF 已接受管 Node 子进程及 IPC；兼容宿主经受管Electron及回环WebSocket运行固定原包，共享准入及恢复屏障。按角色发现、普通模块迁包和完整实例资格的实际覆盖见[运行架构迁移交付](../openspec/changes/archive/2026-10-19-migrate-runtime-architecture/delivery.md)。

`pnpm check:architecture` 使用唯一 `architecture.json` 检查包依赖、循环、私有路径及普通模块系统访问，并在 CI 运行。精确迁移例外注明退出任务；当前检查通过不代表这些旧调用已迁完。`pnpm generate:contracts` 用 Node 24 装载 protocol 声明源，输出业务、执行及项目内部操作的类型映射更新 patch，映射继续引用原 schema；映射过期导致完整编译失败时仍可生成。`pnpm typecheck` 检查实际装配和编译期反例。

执行控制映射也由 `generate:contracts` 产生 schema 引用。名额申请／释放、健康、停止、checkpoint 消费确认、图初始化、模型事件及工具接续共用声明派生的参数、提供者签名、结果和等待语义，并在 IPC 两侧校验。动态工具的输入仍从原注册 schema 解析，Zod 默认值在宿主执行前应用；模型描述复用 models schema。SDK 消息与 Command 的原生类型适配留在 harness 内。

`startExecutionWorker` 管理 IPC、健康和停止。内核用同一公开会话入口注入项目仓储，并在 `harness-tools.ts` 装配科研提示和领域工具。根执行及能力子执行使用内核的静态 `execution-worker.ts`，其中注册配套模型适配和 `execution-graphs.ts` 的源码图。宿主绑定适配身份及模型，适配凭据只经过私有执行通道。普通执行、图内 Agent 和压缩使用同一请求准入，供应商适配负责逐次申请并释放名额。固定 StateGraph 由 `tests/fixtures/domain-execution-worker` 注册，相关检查见 `graph-registration.spec.ts`、`registered-graph.spec.ts`。

宿主经内部 broker `harness.startGraph` 选择 registered 图，后续沿普通 `session.send` 发送新指令。尝试保存图身份、版本、配置、材料依据、状态格式及 checkpoint 绑定；公共 `workbench.watch/snapshot` 返回 `graphProgress` 和 waiting／waitId。工厂的 `resume` 将新消息映射为已声明等待 schema 的输入与指令身份；不匹配时保留等待和未消费消息，不转为默认 Agent。图使用宿主提供的 `InstructionSaver`，先保存 `instructionIds`／`graphResume` 再确认消费；等待须对应实际 checkpoint 的 interrupt。重启只读取记录，不自动推进；旧版本不可用或 checkpoint 缺失时保留原尝试与成果，显式新版本另建尝试。registered 执行共用当前实例授权、进程准入、模型额度、取消和真实资源端口，无模型图不要求模型凭据。

等待已落 checkpoint 而运行投影未发布时，显式接续从当前根的同身份、合法等待及匹配 interrupt 恢复投影，再处理待消费指令；残留等待通道不能代替真实 interrupt。已持久采用的决定仍优先按原 `graphResume` 和消费凭证恢复，不重放已确认操作。定向回归覆盖首次有效答复及等待投影与消费确认同时丢失的组合。

内部宿主通过 `harness.executions` 按所属 projectId/sessionId 及 runId、instructionId、originInstructionId 之一查询历史，默认25、最多100项，响应最多512KiB；按指令命中时还返回原Message用于核对输入，消息缺失明确unavailable。源码图来源由宿主从显式启动指令生成，并传入registered初始化；普通接续继承，同配置显式新启动另起来源。查询不执行或补造旧历史，不扩大材料授权。定向验证入口为 `tests/kernel/execution-history.spec.ts`。

registered 图的消息接续复用 `InstructionContext`，保留文字、原项目材料路径／身份、显式项和服务端持久来源。工厂 `resume` 收到完整上下文及原 `id/text`，已匹配指令经原 IPC 交给 worker 的 `create(input, context)`；源码启动材料继续使用独立的 `execution.materials`。worker 的 `InstructionSaver` 将完整上下文及 run 归属写入 checkpoint，宿主按服务端原消息核对后才确认消费；只保存身份不能确认。实际取材仍使用共同资源端口，受理、恢复、消费确认及模型排队前后／最终同步准入均复查授权。

等待映射按游标每批最多 100 条核对，未匹配项保留，后续有效输入仍可进入匹配。registered 指令在初始化前经所属 IPC 逐条传递，当前指令与 checkpoint 历史分开重建，避免将整个批次挤入单帧；传输未完成不会构造图或确认消费。checkpoint 可保留跨等待累计的完整上下文，消费确认每批最多 100 条，同一尝试的确认凭证累计保存，部分确认后重启仍可核查；历史材料授权依据沿原会话记录保留。普通 Agent 显式切图另建尝试并保留旧 checkpoint。缺少持久 checkpoint 的图仍拒绝非空初始化指令，普通 Agent 直接初始化的保护也保留；三线最终组合另沿工作台 change 的 4.5 验收。定向入口为 `tests/kernel/registered-context.spec.ts`，真实内部 worker／资源／SQLite，模型边界为受控 HTTP。

框架文件上传／下载已加入同一内部契约映射，以 base64 传输 SDK 字节并保留帧上限；连续压缩的历史追加经过实际 IPC 验证。会话临时资源位于 `.scholoom/harness/sessions/<sessionId>/scratch`；旧共享资源复制后保留原件，清单无法核对时持续提示 `context_incomplete`，新会话失败重试不继承旧共享目录。恢复核查最多 1000 个已保存引用，超限明确未完整核查，临时资源缺失不抹去摘要和领域成果。

框架文件桥仍使用同源声明，SDK 适配同时接受 `BackendProtocolV2` 类型检查。`ProjectBackend` 消费项目契约派生的六个方法，生产端口由宿主经 broker 绑定项目范围。预期文件身份传到 projects 的原有保存临界区。独立目录端口复用同一后端的搜索和编辑依据，由平台能力核对目录范围、文件身份和条件发布。

模型并发与 32 次根预算由宿主持有，父子进程、框架压缩和每次安全重试共用计数；子执行结束不返还已用预算。受控 HTTP／IPC 测试覆盖两会话串行、流结束释放、排队期间撤权及实例失效。凭据只交对应执行的内部模型适配，受管进程使用环境白名单；合成秘密测试核对 argv、环境、公开状态、运行记录、checkpoint 和项目备份，真实凭据与跨平台分发仍需各自验收。

共同 peer 默认普通在途、入站及发送等待各 64，控制保留 8，单帧仍为 2 MiB。Linux Node 24 的受控 1 KiB 载荷样本中，64 个普通等待加 8 个控制等待共发送 72 帧、70,079 字节，约 3 ms 内明确拒绝第 65 个普通等待；该测量用于本地容量依据，不是网络性能或三平台承诺。小容量慢发送测试核对普通积压受限、控制优先及过载关闭不产生未处理拒绝。

会话统一通过 `send` 推进。中断后的兼容接续沿原尝试及模型配置；正常新轮取得当前配置，从上一尝试的私有图状态导入上下文。checkpoint 位于项目 `.scholoom/harness/checkpoints/<runId>.sqlite`，独立 SQLite claim 锁与持久运行实例共同限制写者；不能排除旧进程时拒绝相关接续，不按旧 PID 终止其他进程。旧共享及独立 checkpoint 按线程惰性导入 namespace、pending writes，源数据保留；损坏则保留原件和诊断，使用新尝试核查持久指令及成果。临时恢复资料仍不计入成果备份。

项目和文件原生适配位于私有 `@scholoom/projects/node`，只依赖项目契约及所需平台能力；物理 SQLite 容器初始化由内核宿主注入，项目包不反向导入内核、harness 或科研仓储。文件路径、身份、条件保存、串行协调、回收、备份与成果关联仍由同一项目实现负责。独立测试直接组合该包与初始化适配，无需启动 Agent 或模型。

`ManualApplication` 是不装配模型、harness 或科研运行时的宿主组合，提供项目、文件、题录、附件和阅读记录操作；`KernelApplication` 在其上注册执行能力。认证状态中的 `capabilities` 来自实际注册的公共操作，内部控制不进入该集合；缺少可选提供者时仅对应调用返回 `unavailable`。人工组合不注册需要各模块共同恢复的 `project.restore`，该操作由完整宿主协调。library 通过同一 broker 的 `project.checkRead`／`project.material` 取得材料，消费范围来自 `architecture.json`；模块独立测试可替换这些契约派生端口。

Agent、能力子执行与 PDF 共用宿主持有的进程容量，默认活动 4、等待 8、等待期限 30 秒，参数集中在 protocol 的 `limits`。父进程等待子执行时继续计占用；子执行不足即时拒绝，根执行可有限排队，取消排队不创建进程。容量在材料加载前取得，实际执行进程停止后释放；每个执行另有一个控制辅助进程，辅助开销不算作执行名额。Linux Node 24 的受控样本实际启动 4 对控制／执行进程，另排队 8 项，启动约 222 ms、收尾约 34 ms（测试升级期限 20 ms）；该样本只支持默认容量选择，不代表框架内存预算或跨平台性能。

宿主按 5 秒间隔检查执行事件循环，单次健康请求最多等待 5 秒；模型等待期间仍应能回应。健康失败按归属停止，已受理工具失联保留效果未知；controller 退出不能代替实际停止确认。迟到事件及状态先核对尝试，旧尝试只补自己的历史。真实故障样本覆盖忙循环、模型等待、写入后暂停进程、实例撤权和另一会话／文献查询继续可用。

执行沿 [#07](../.scratch/scholoom-foundations/issues/07-agent-runtime-boundaries.md#answer) 的 Deep Agents／LangChain／LangGraph 路线。当前支持单 Agent 材料任务与内置材料分析方法／能力；插件 MCP、受管 shell 和多 Agent 尚未接入。

### 宿主自定义操作与事件

宿主从 `@scholoom/protocol/contracts` 导入公共契约类型，声明操作的参数、结果、读写语义和等待时间，以及各事件的 JSON Schema。将同一张操作表交给 `@scholoom/broker/contracts` 的 `Broker` 和 `@scholoom/client/contracts` 的 `ContractClient`。后者同时接受该连接的事件表和 `RpcTransport`，提供类型化的 `call`、`subscribe`。传输收到文本帧时调用 `receive`，断开时调用 `close` 释放在途请求与订阅。订阅返回的函数可以单独释放监听。

JSON-RPC 请求参数与事件载荷使用对象或数组。受信宿主为每条连接绑定主体、模块、角色、允许的方法和资源范围，将 `broker.consumer(context, methods).request` 交给服务端 `RpcPeer`。上下文元数据采用普通对象、数组和标量，绑定时复制并冻结；宿主提供的取消信号随调用生效。用 `broker.provider(owner, methods)` 将注册权限限定到指定操作。提供者在处理请求时核对资源权限。人工入口和显式选装的工具可以共用该提供者。宿主按连接范围选择要发送的事件，再用 `peer.notifyEvent` 按声明校验并发送。已受理写入失联返回 `outcomeUnknown`，应按领域记录核查实际效果。

Scholoom 在认证成功后由 `connectProduct()` 绑定工作台来源，并按 `workbench.watch` 筛选和合并变化。产品客户端负责握手、停机与重连刷新。公共入口及其内部依赖由 `architecture.json` 的 `productIndependent` 列表约束，类型导入也接受检查。候选包构建和仓外运行命令见[最小宿主夹具](../tests/fixtures/operation-contract-host/README.md)。

## 工作区文件树与传输

文件树由 `apps/desktop/src/renderer/src/workbench/file-explorer/Explorer.tsx` 提供，浏览器与 Electron 共用；业务操作经共同 protocol/client，`files.transfer`、`files.transferStatus`、`files.transferDecide`、`files.transferCancel` 及 `files.importBegin`／`files.importChunk`／`files.importFinish` 是同一契约。导入按 256 KiB 分块，单任务最多 10000 项。目录列表按版本分页，每页最多 100 项，可用 anchor 定位；`ProjectFileWatches` 只监听显式项目路径范围，并在连接释放时清除订阅。

传输日志写入现有 projects meta 记录，不涉及物理 schema 迁移；暂存文件位于项目 `.scholoom/transfers`。备份恢复到独立副本，不承接原传输日志。中断后的 status 仅核查原操作及实际位置：能排除回收受理且目标已完成时收束为 `partial`，结果仍无法确认时保留 `unknown`；查询不重放写入。

定向诊断运行 `pnpm test:kernel tests/kernel/file-transfers.spec.ts tests/kernel/file-watch.spec.ts` 和 `pnpm test:ui tests/ui/file-explorer.spec.ts`；UI 准备及宿主范围见下文验证说明。

## 本地工作

### 领域独立接入

公共基础及七域的启动条件、共享文件归属和 dev 接入责任以[公共实施规划](../.scratch/domain-development/public-foundation-plan.md)为准。模块测试沿现有窄端口替换未完成依赖，替身须符合所属同源 schema；实际 broker、进程、文件和仓储接线分别核对。各域可从以下已有入口构造自己的小样例：

| 开发线 | 接入口及独立检查 |
| --- | --- |
| 文献 | 沿共同 `ResourceRef`／材料版本提供所属读取；参考 `resource-access.spec.ts` 的真实项目、库及解析组合，以及 `literature-integration.spec.ts` 的摄取路径，仅替换外部摄取来源 |
| 项目 | 沿 `HarnessProjectPort`／`ProjectFilePort` 取用项目能力；`project-backend.spec.ts` 提供窄端口替身，`resource-creation.spec.ts` 验证真实 `resources.create/creation` 的首次创建与原操作核查 |
| 科研方法 | 宿主与 worker 共用 `ExecutionGraphs` 的定义及工厂；照 `registered-graph.spec.ts` 向测试 `KernelApplication` 注入 `executionGraphs/workerEntry`，引用同一 `graphs.mjs`，等待输入按声明 schema 适配；`research-module.spec.ts` 独立检查方法仓储 |
| Agent | 沿 [独立 Agent 会话](#独立-agent-会话)组合。回环模型替身见 `tests/model-server.ts` |
| 科研计算 | `ProgramRuns`／`ProgramEnvironments` 在 ManualApplication 装配；`program-runs.spec.ts` 验证真实 Node／Python、运行记录与输出，`program-environments.spec.ts` 以相同端口替换执行和记录依赖；共同命令机制参考 `managed-commands.spec.ts` |
| 阅读交互 | 沿共同资源和 editor 端口接入，参考 `resource-access.spec.ts`、`editor-runtime.spec.ts` 及 `tests/ui/resource-opening.spec.ts`；UI 使用共同 renderer URL 配置 |
| Zotero 生态 | `host-connection.spec.ts`验证公共监督及初始化恢复；`zotero-host-supervision.spec.ts`验证原包监督；`zotero-host.spec.ts`的可信注入组合已验最多100条普通期刊补键／两格式／回执，Linux普通离线布局已验CLI／共用bootstrap、补键／重启导出及完整关闭。`cli-runtime.spec.ts`验证私有设置的普通冷启动／题名／接续及N1；真实用户库仍禁用，Windows原包及正式分发另验 |

表中内核用例位于 `tests/kernel/`，UI 与宿主外壳用例分别在 `tests/ui/`、`tests/smoke/`。窄端口内存替身受 TypeScript 检查，跨 broker／IPC 的输入输出继续经过原同源 schema；资源、文件及仓储的真实组合使用所属提供者，不用成功替身代替。

七线公共接入见[正式领域交接规格](../openspec/specs/domain-execution-handoffs/spec.md)、[平台规格](../openspec/specs/platform-access/spec.md)及[工作台上下文规格](../openspec/specs/workbench-agent-context/spec.md)。资源声明位于`protocol/resource-contracts.ts`，原`resources`导出保留；ContextItem可携带当次位置、区域基准及草稿对象标识。图片消费者和只读render产物链路已接入共同源码，各能力仍按真实提供者声明可用性。集合查询支持`parentId: null`根范围、明确父身份的直接子范围及未指定时的原扁平分页，CSL编辑声明不封闭合法metadata。

组织更正通过共同客户端的`library.organize/organizationResult/organizationEdit/revertOrganization`进入宿主broker及唯一library。显式提交libraryId、requestId与最多100项sourceId／revision，仅更正集合成员与标签；省略不改、空数组清空，纯重排不增加条目修订。请求及捕获的可逆依据各限256KiB，差异分页最多100项且整包不超过512KiB。撤销／重做再次核对整条题录修订、记录代次及原库身份；恢复副本可查询旧回执，重新授予write仍不能撤销原库记录。unknown仅按原ID查询，notFound不自动重放。handler核可信Agent执行上下文，领域持续核read／write，模型外发仍沿原send授权；root工具面保持。工作台“整理所选文献”复用当前页选择，逐篇增减集合／标签，预览后一次提交；本地包按配置／窗口／库保存，写前存储失败停止发送，未知重开后只核原请求。局部结果提供有界差异与本次撤销／重做，后续更正使旧动作失效；原单条草稿不自动保存或推进修订。library v4→v5保留原authority回执，组织／撤销重做复用唯一record_operations。真实CLI重启／备份恢复验收入口为`tests/kernel/library-organization-rpc.spec.ts`，既有工作台单一选择／CSL草稿兼容性沿`tests/ui/library.spec.ts`的organization场景，领域范围及证据见[组织变更](../openspec/changes/archive/2026-10-30-complete-library-organization/delivery.md)。

批量整理的局部意图／恢复包测试为`tests/kernel/library-organization-workbench.spec.ts`，产品验收为`tests/ui/library-organization.spec.ts`。静态双宿主命令：`node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-organization/playwright.config.ts`；配置同时选择相关集合编辑、选择及原组织草稿回归，隔离配置、端口和输出沿测试环境变量传入，不启动开发服务器。实际执行、模拟边界及未验范围见[整理交付](../openspec/changes/archive/2026-11-07-add-library-batch-organization-workbench/delivery.md)。

题录与附件回收经 `library.changeTrash/trash/trashHistory/trashResult` 共用同一库。宿主绑定操作者，普通读取与异步返回均核对删除状态；`objectDeleted` 后 Agent 查询删除事实并等待用户选择，不替换引用。回收后再摄取使用新身份，恢复保留原身份并拒绝活动对象冲突。v5→v6迁移保留旧数据和受保护副本。永久删除先持久保存 `purging`／`pending`，有界清理自有文件、业务正文及历史，保留必要删除事实与请求幂等；中断后查询原回执，用户明确接续原请求。独立备份使用新库身份，旧请求只查询；副本可明确创建自己的清理请求。外链原文件及既有备份保持，不承诺安全擦除。

相关题录继续使用`relatedIds`和原`library.update`统一修订保存，互反且非传递，既有版本关联保持。回收对端时保留关系，普通更正不新增回收关系；永久清理在最终数据库事务清理入向边并保存对端历史，回收站当前修订与原删除历史分开投影。相关文献分区展开后按页取题名，查找独立于主列表，跨页选择进入同一草稿；单条定位保留原列表条件、页码和两端草稿，返回重读原范围。定位期间不虚构搜索范围贡献，模型继续经原库端口核查题录。原update没有持久请求回执，传输未知保原修订与草稿，不根据当前值猜测原请求结果。验收入口为`tests/kernel/literature-catalog.spec.ts`、`library-trash.spec.ts`及`tests/fixtures/library-related-items/playwright.config.ts`；实际结果沿[本片交付](../openspec/changes/archive/2026-11-08-add-library-related-items-workbench/delivery.md)。

未分类题录沿原`library.search`的`collectionId / exists / boolean`条件：false为没有活动集合，true为至少一个活动集合；仅属于已回收集合的活动题录属于未分类，恢复集合后动态退出。原has继续核明确集合身份，未知成员在当前页沿原诊断报错，不按空关系处理。导航预设应用同一结构化定义，进一步组合与保存沿高级搜索；替换未应用的查询草稿前先确认，批量整理复用原组织接口。独立笔记／附件不在该题录结果中。验证入口为`tests/kernel/library-search.spec.ts`、`library-search-protection.spec.ts`、`library-collection-trash.spec.ts`、`library-search-rpc.spec.ts`及`tests/fixtures/library-unfiled/playwright.config.ts`，实际范围与结果见[本片交付](../openspec/changes/add-library-unfiled-catalog-view/delivery.md)。

回收工作台入口在题录／附件行和分页回收站，具体契约与当前验证见[回收交付](../openspec/changes/archive/2026-11-04-add-library-trash-and-recovery/delivery.md)。定向测试为 `library-trash.spec.ts`、`library-trash-rpc.spec.ts` 和迁移用例。冻结产品构建后的双宿主验证使用 `node node_modules/@playwright/test/cli.js test --config tests/fixtures/library-trash/playwright.config.ts`；该配置建立隔离数据目录，默认在6391端口复用产品静态服务并由 teardown 收尾，不启动开发服务器。

`ManagedCommands.start/cancel` 使用宿主登记的工作区和有界观察端口，启动意图先确认，输出分片确认后放行，`started` 不代表应用 ready；日志、退出和 `stopped` 分别核对，观察失败保留原占用。有限长时限由 `command-deadline` 分段，null 无总期限。宿主私有`launchInput`只经有界stdin供应并在发送前再次核对授权，产品参数不能颁发凭据。`HostConnection`复用此机制提供独立认证listener／双向RPC／应用ready及正常shutdown；消费端口在装配时注入，不依赖programs或BBT业务。定向入口为`host-connection.spec.ts`、`command-observation.spec.ts`、`managed-commands.spec.ts`。

项目容器统一为 v4→v5 委派结构→v6 程序运行结构，各步保留保护源副本并事务推进。旧未发布 program-only v5 明确拒绝且保留现场，不自动改写；领域记录恢复钩子等实际模块合入后组合。相关回归为 `project-container.spec.ts`、`project-migration-chain.spec.ts`、`project-recovery.spec.ts`。这些结构已准备不代表领域业务或界面已交付。

固定样例位于 `tests/fixtures/domain-execution-worker/`：`fixed-counter` 只检查实际两节点图及 IPC，其 `execution.custom` 回报由内联测试提供者接收；`fixed-resource` 检查真实材料与首次创建；`durable-resource` 沿完整 KernelApplication 跑真实 SQLite checkpoint、interrupt 和新消息恢复。`worker-v2.mjs`／`worker-model.mjs` 分别提供升级及模型额度边界，额度用例只调用真实 acquire/release，不据此宣称模型生成通过。固定图不注册为科研方法；生产图沿 `apps/kernel/src/execution-graphs.ts` 的共用集合登记。

同目录 `command.mjs` 的 echo／overflow／tree 模式实际运行 Node、输出边界和后代进程。机制用例的工作空间和授权回调是明确替身，broker 用例使用活动会话和真实实例授权。各组合的实跑范围见[领域交接交付](../openspec/changes/archive/2026-10-24-establish-domain-execution-handoffs/delivery.md)。定位失败时，先区分协议拒绝、注册校验、准入等待、实际执行及结果交付，再沿对应测试和所属记录核查。

先按根命令完成构建，再选择表中相应 spec；已有运行时无需重新执行安装脚本。例如：

```bash
node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/graph-registration.spec.ts tests/kernel/registered-graph.spec.ts tests/kernel/managed-commands.spec.ts
SCHOOLOOM_UI_PORT=5341 node node_modules/@playwright/test/cli.js test tests/smoke/development.spec.ts --grep 'two renderer instances'
SCHOOLOOM_UI_PORT=5343 node node_modules/@playwright/test/cli.js test --config playwright.ui.config.ts tests/ui/resource-opening.spec.ts tests/ui/resource-lifecycle.spec.ts tests/ui/writing-editor.spec.ts
```

依赖和工具版本以 `package.json`、`pnpm-lock.yaml`、`.nvmrc` 为准。pnpm 的依赖安装脚本授权集中在 `pnpm-workspace.yaml`。Electron 42 起取消依赖的自动运行时下载，项目使用官方 `install-electron` 命令显式准备二进制，见 [上游安装说明](https://github.com/electron/electron/blob/main/docs/tutorial/installation.md)。

`pnpm dev:desktop` 使用 electron-vite；`pnpm dev:browser` 使用同一 React renderer。浏览器入口没有 Electron bridge，界面业务功能经共同客户端实现。

### 独立 Agent 会话

受信 Node 宿主从 `@scholoom/harness/node` 调用 `createHarness`。独立组合提供稳定的 `projectId`、单独的私有状态目录、静态 worker 入口和模型。宿主用 `callSession` 创建、查询、发送和取消，通过 `watchSession` 得到限于当前会话的更新提示，再读取分页快照。停止观察会释放订阅，`close()` 会收尾活动执行并关闭仓储。重开用原工作域和状态目录，新方向用新指令 ID，重复发送原指令会返回原受理回执。

宿主可单独选择目录读、搜索、新建和条件覆盖，也可以只注册草稿等自有工具。目录工具按宿主选择公开，实际访问按当前调用身份和授权核对。私有状态目录与工具目录须各自独立，已有文件修改使用完整读取依据。产品项目继续沿内核的原有容器迁移与 broker 授权。

独立模型通过本宿主的静态 worker 注册 `ModelAdapter`。配套模型可用 `@scholoom/models/execution` 的 `ModelAccess` 和 `anthropicAdapter`，自有适配可通过 `createHostModel` 接入共同的默认预算，每次推进最多 32 次请求。自有适配应为每次真实请求及重试申请名额，在流结束、失败或取消时释放。宿主监督 worker 退出并清理其余名额。仓外安装、类型编译与两个组合的运行入口见 [消费夹具](../tests/fixtures/standalone-harness-consumer/README.md)。

## 文件研究任务

项目任务由 `packages/projects` 的 `ProjectTasks` 提供，人和 Agent 共用 `tasks.list/read/create/save`。入口是公开 `tasks/` 下的 `*.task.md`：`---` 包围标准 JSON 元信息，后接开放 Markdown 正文。元信息契约以 `packages/protocol/src/task-contracts.ts` 为准；正文保存目标、当前完成条件、约束、进展、障碍和下一步，长计划、比较过程和成果独立成文并在入口引用。当前入口编辑上限为256 KiB UTF-8字节，未创建任务时查询不创建目录。

`TaskRef` 包含 projectId、taskId、入口 fileId；路径不替代身份。发现默认每页扫描25项、上限100项，原目录页可能包含非任务文件，因此任务不足一页仍可能返回nextOffset；分页版本只说明目录项，读取和保存仍核对实际入口。损坏、重复、超限及未知格式分别返回诊断，不能回退到另一份正文。入口及关系只以文件为权威，没有任务正文表。

任务通过右侧任务面板创建和发现，详情在中间标签打开，正文沿共同编辑器保存。研究状态为进行中、待处理、已完成，与执行状态分别表达；任务选择不改变会话接收者，明确附加入口才进入共同指令。关联现有材料只编辑引用字段，提交前检查入口未保存草稿，并沿原强依据条件保存；失败保留材料与候选，不覆盖入口。任务内部项目材料只记录本地fileId，独立恢复副本在副本中核对；库材料记录附件及材料版本指针，正文仍由库提供。

首次创建必须使用稳定operationId；创建未知时通过 `resources.creation` 查询原操作，不另建任务或重写成果。Agent工具为 `list_research_tasks`、`read_research_task`、`create_research_task`、`save_research_task` 及 `read_task_creation`，沿当前可信工作域、实例和项目信任；人工组合无需会话或模型。全局及跨项目任务材料继续经已有目标只读文件入口读取，任务操作不授予目标登记／写入权。

诊断沿TaskRef、入口basis、原创建operationId、ErrorInfo及既有工具记录核查。来源读取异常保留原引用与项目材料；需要用户决定时Agent询问并等待，缺库删除历史提供者时明确不可用，不将missing或notFound冒充删除事实，不用替代材料回填。I1固定图已交付真实broker、库／项目资源、worker及持久化的机械接线与新会话接续；完整主题知识、删除恢复仍待所属提供者，生产科研Graph／角色与科研质量不由该机械验证覆盖。范围及结果见 `openspec/changes/establish-file-backed-research-tasks/` 的tasks与delivery。

定向检查：`tests/kernel/research-tasks.spec.ts`（文件任务／人工组合／恢复）、`task-tools.spec.ts`（工具范围）、`research-task-agent.spec.ts`（真实内部执行与受控模型接续）、双宿主 `tests/ui/research-tasks.spec.ts`。构建与UI仍须分开，隔离配置及临时服务只收尾本轮归属。

普通任务详情通过“附加到指令”把当前对象送入共同对话，Agent 读取实际任务与材料，选择应用预设科研流程。`tasks.graphs/runGraph`继续保留为底层人工编排端口：项目重读完整TaskRef、入口basis、workItemId及sourceLinkIds，派生实际材料依据，默认TaskResearchPort经broker调用科研所属`research.graphs/requestGraph`。普通工作台不再挂载该端口的图／版本／JSON配置表单。Manual仍可独立使用，校准图仅在测试装配。

启动前通过原资源创建操作保存`tasks/<processOperationId>.graph-input.md`，操作身份为`<processOperationId>_input`。输入快照记录原TaskRef／入口Evidence、session／invocation／instruction、工作项、来源指针和入口正文，只作本次历史输入；库正文不复制，入口自己不能重复选择为实时来源。快照完整确认且入口重读未变后，Graph读取快照及所选来源的真实Evidence，容量沿实际图声明。调用回执再保存为独立process材料，包含原调用及快照引用，最后条件关联任务入口。启动未知保留原请求身份；过程保存与任务关联分别核查，不能重跑代替补关联。任务详情有界读取历史输入时保持原ref/basis，外部修改后明确拒绝。

## 文件修改记录与来源

项目的FileEdit可包含`origin`、实际`beforeEvidence/afterEvidence`及撤销的`revertsEditId`，和正文历史同事务登记。宿主从实际CallContext绑定人工／系统身份或活动执行的project/session/run/instance；Kernel默认经broker等待`harness.executionFacts`，只记录已核实的委派父子关系，instructionContext与tool保持unknown。额外的`fileExecutionFacts`可同步或异步注入，只接受与执行四元组匹配的可信事实。等待完成后复核执行资格，再进入projects原保存锁／CAS，不在SQLite事务等待；取消及撤权沿原授权检查。普通保存参数不接受来源。旧历史没有origin即未知，外部未登记修改也不推断作者。

`files.changes({projectId,fileId,afterEditId?,limit?})`返回有界摘要和coverage，默认25，上限100；`files.edit({projectId,fileId,editId})`读取指定完整记录。续页只传cursor及limit，不再传顶层锚点；cursor固定项目／fileId、初始锚点状态、首屏保留上下界和续页位置，窗口下界被裁剪后明确失效。anchor missing、retention unknown/pruned及current changedOrUnrecorded分别表示覆盖缺口，不能把空页当完整无变化。负责Agent的`get_file_changes/read_file_edit`只读当前可信项目，子实例暂不开放任意历史正文。

`files.undo`仍撤销一次完整编辑。它核对稳定实体、完整after和原byteBasis，再按当前强依据发布；正常内部改名不会因ctime变化丢失撤销资格，后续内容／实体变化仍拒绝。成功形成新记录及revertsEditId；落盘或移至撤销保留区后历史登记失败返回outcomeUnknown。项目资源创建／执行保存只在实际登记可核查时返回可选editId，旧结果不猜，association仍表示执行成果关联。阅读差异消费者沿实际MaterialChangeView使用同一提供者；真实父子worker、人工重叠拒绝、整次undo及负责会话的新指令工具读回见`tests/ui/material-delegation-history.spec.ts`，来源事实见`tests/kernel/execution-facts.spec.ts`。单次指令／工具及科研理由缺证据仍未知。

库附件正文在本批材料交互中保持只读，即使库write已授权也不开放`resources.save`。已有阅读记录沿原库记录和材料版本保存，不是正文修订，也不自动复制成项目替代。`tests/ui/document-reading.spec.ts`及`tests/kernel/resource-access.spec.ts`核对真实保存拒绝、原字节／版本、记录、重开与失效；未来正文写回须另有正式提供者及授权。
## BBT 独立验收

隔离共同库可由可信宿主构造 `KernelApplication`／`serveKernel` 时供应 `isolatedZotero` 进行专用测试，普通入口则由持锁的serve读取私有 `host-settings.json`，在library初始化后核实际库ID；默认禁用。schema唯一源为`apps/kernel/src/host-settings.ts`，首版只支持显式隔离期刊库、单一固定Linux x64离线资源登记，资源目录固定在本配置`native-resources/zotero-journals-v1/`，不接受业务请求的程序、env或root，不执行grant或创建第二份库／键权威。没有settings写端口或安装器，可信操作者须在确认停机后离线准备；真实用户库仍未开放。

所有配置分支在programs／harness恢复前先核`zotero/host-supervision.json`。原生scope未知按原command实例保留共同容量；原生已停而插件／领域未决只保护生态启动门和profile，不虚占原生槽。坏记录保留原证据，不以设置、PID或notFound清unknown。设置变化只阻止新动作／启动，已受理回调继续按真实库身份及实时授权收尾。原包路径依赖受信固定资源及实际可用的Chromium sandbox；kernel私有日志记录同次失败及scope／plugin／callback事实。

Linux离线布局仅允许`electron/chrome-sandbox`这一槽位链接到既有`/opt/google/chrome/chrome-sandbox`。链接须当前操作者拥有；系统目标须root:root、4755普通文件，目标及root拥有且不可被组／其他人写入的祖先均不得为链接。扫描末及每次启动前复核同一身份和权限，其他资源不开放链接；系统升级或资源变化要求重新核查，不在运行中修权限、安装helper或加入no-sandbox。没有这个安全系统依赖且原生userns也不可用时，保留拒绝。普通原包CLI与桌面共用bootstrap入口已在隔离合成库通过，正式打包桌面、其他平台及真实用户库未由此验收。

固定BBT的缓存删除收到IndexedDB blocked时，宿主桥保留诊断并等待同一原生请求的success／error，仍受原30秒启动期限约束；blocked不表示成功，不重试删除、不改原XPI。Worker debug与dump进入原有界诊断，查询`ZoteroHost.status()`可核缓存阶段；永久阻塞或原生错误仍失败并沿原监督保留unknown。资源与事件边界入口为`zotero-resources.spec.ts`、`zotero-worker-bridge.spec.ts`。普通持久原包校准先预检现有DISPLAY，使用持久TMPDIR，并显式设置`SCHOOLOOM_ZOTERO_NATIVE_COLD=1`及`SCHOOLOOM_BBT_XPI`运行`tests/kernel/zotero-host.spec.ts --grep 'ordinary persistent host settings'`；默认测试不复制或启用该布局。

`zotero.fillKeys` 接受 `libraryId`、稳定 `operationId` 及1–100个 `sourceId/revision`；已有操作返回`state: queried`及原回执，不执行新的选择，`notification: notRun`不恢复历史通知状态。`zotero.result` 使用共同 `requestId` 查询实际提交，未知时不得重放。`zotero.export` 接受同一选择及 `bibtex`／`biblatex`，返回文本和采用的条目修订／正式键／固定状态；宿主关闭后交付前重查权限和依据。文本最多256KiB，不隐式写入文件或补键。

`zotero.inspect({libraryId,sources:[{sourceId,revision}]})`读取同修订的共同CSL及唯一原值，返回identity、正式键和题名equal/different；其余字段始终notComparable。`zotero.export`未选表达时返回selectionRequired及核对依据，不启动宿主或返回文本。明确采用原值时，每个source传`expression:{kind:'zotero-original',identity:{instanceId,libraryLocator,objectKey}}`；成功返回exported及实际表达依据。Agent可按用户明示指令选择，不确定先询问，boolean不能代替表达选择。仅题名相同不表示全条目一致。`zotero.replaceTitle({libraryId,requestId,sourceId,revision,identity,title})`独立替换准确原题名，保留CSL及其他原值／身份／正式键；使用共同CAS和稳定回执，未知只按原requestId查询。

人工 CLI 为 `node apps/kernel/dist/cli.js zotero.inspect|zotero.replaceTitle|zotero.fillKeys|zotero.export|zotero.result --data-dir <隔离配置> --input '<同源JSON>'`，消费已运行的内核。其中只读 `zotero.result` 不要求native配置：先普通 `start --data-dir <隔离配置>`，再 `zotero.result --data-dir <同一配置> --input '{"libraryId":"<原库ID>","requestId":"<原请求ID>"}'`；普通stop/start后仍查唯一library.commitResult。查询前后核read／当前库身份，Agent另核send及有效执行；committed／rejected保留原修订，notFound不证明无效果，不启动host或重放／清unknown。其他四项仍需可信隔离构造或私有设置绑定；inspect／独立replaceTitle不启动原包，显式补键／导出还需上述资源和sandbox前置。harness 的 `inspect_zotero_originals`／`replace_zotero_original_title`／`fill_zotero_keys`／`export_zotero`／`read_zotero_result` 使用同一broker及执行主体，成功返回继续登记共同库身份供后续模型准入和重启核查read/send。缺原值、非schema44普通期刊、复杂关系／字段形态均明确unavailable，不从CSL猜测；来源副本需共同新实例。Item与真实SQLite查询均为可丢弃投影，正式键只归共同库；一次补键汇集为一次共同事务，读回及通知失败与已提交结果分开。

固定资源与原包来源记录在 `apps/zotero-host/resources/versions.json`；原 XPI 不随仓提交、不在启动时下载。准备指定 BBT 9.0.68 原发布包后执行：

```sh
pnpm --filter @scholoom/zotero-host build
SCHOOLOOM_BBT_XPI=/absolute/path/zotero-better-bibtex-9.0.68.xpi xvfb-run -a node node_modules/@playwright/test/cli.js test --config playwright.config.ts tests/smoke/zotero-host.spec.ts --output test-results/zotero-host
node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/zotero-host-scope.spec.ts
node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/host-connection.spec.ts
SCHOOLOOM_BBT_XPI=/absolute/path/zotero-better-bibtex-9.0.68.xpi node node_modules/@playwright/test/cli.js test --config playwright.kernel.config.ts tests/kernel/zotero-host-supervision.spec.ts
```

第一组需要现有 `unzip`、Electron及Linux图形会话／Xvfb；有图形会话可省去 `xvfb-run -a`。资产未指定时用例明确跳过。每轮创建独立临时profile及SQLite样本，运行真实原bootstrap、主包、Worker、IndexedDB和两个translator，核对包及执行成员不变；数据库Adapter只在 `tests/fixtures/zotero-host`，没有产品库路径。默认显式补键，保留已有键；缓存失效反例、正常通知、重启、版本失败、启动取消、迟到保存、卡住的renderer与悬空链接分别核查。

`ZoteroHost.status()`返回版本、阶段、有界脱敏诊断及结构化`pluginErrors`；原包吞下shutdown任务错误时保持unknown。Electron不提供Gecko profiling，profiler状态明确inactive。`closed/localResourcesClosed`不是OS进程树确认；公共监督另核对`pluginClosed/scopeStopped/unresolved`，`production.available`保持false。相同profile不同时启动两个host；该私有Module只接受可信Adapter和固定资源，不开放任意插件、路径或程序入口。

归属与原包监督组合仅在Linux运行。前者实际创建renderer／忙Worker再取消；后者通过真实准入、stdin认证、双向WS、原包补键及两格式导出，分别核对正常关闭和注入错误后原生已停但插件unknown。Xvfb／`--no-sandbox`仅用于固定测试，不证明产品sandbox或分发。公共监督记录读写同限，坏记录保留，未知scope经`ProcessAdmission.retainUnknown`幂等占用；已确认scope停止时仅保护不明profile。装配者持有kernel配置锁，不按旧PID自行清除恢复门。Windows未跑，macOS保持不可用；任务及证据见同一change的tasks／delivery。

## 共同资源打开

文件树、消息文件链接和文献附件均进入 `resource-controller.ts` 的资源引用及工作台 `renderResource`，由 `ResourceView` 选择同一文本、PDF、EPUB／HTML或栅格图片组件。图片限PNG／JPEG／GIF／WebP、8MiB及解码后1600万像素，沿原资源分片和身份／权限核对，不提供正文写回。库 tab 和库附件跨项目保留，项目切换恢复各自文件组及草稿；资源导航不切换 Agent 会话或项目信任。

排版PDF／HTML采用只读`{source:'render',projectId,outputId}`，basis为产物文件自身指纹，`ResourceDescriptor.render`返回生产jobId和实际输入`{ref,basis,dependencies}`。editor runtime提供真实格式描述与字节，宿主注入`ResourcePorts.render`；ResourceAccess复用原分片、文档解析和读取前后授权。首批只同项目，拒绝targetRead跨项目及正文保存；输出淘汰、生产证据缺失或basis变化不回退源码／同名新版。lastSuccess始终沿原成功产物及输入，失败新job不能解释旧产物。旧记录没有basis/input时直接附加不可用，既有PDF预览／导出保持。

HTML排版与历史产物共用HtmlRenderView，复用renderedHtml的静态清理和CSP。frame禁用页面脚本，仅授予同源DOM供可信宿主读取当次Range；不会启用活动报告脚本。只读取所选子树，跨frame沿所属DOM处理文字／表格／公式边界，摘录不伪造源码位置。完整新版读取成功才替换；相关附加批注或源码草稿使排版区保留旧输出并提供“查看新版”，旧显式项保持原outputId。权限失效和缓存淘汰有就地诊断。

公共 `resources.describe/read/document/save` 由 editor 的 `ResourceAccess` 经窄端口组合项目与库权威，`ManualApplication` 可在无模型、无 harness 时使用。项目引用使用稳定 fileId，库附件引用包含附件和材料版本；库笔记使用独立的`{source:'note',libraryId,noteId}`，响应不含 nativePath。UTF-8 文字读取位置以 UTF-16 为单位，base64 以字节为单位，单片最多 256 KiB。项目字节读取绑定内容依据并在读取前后复查；正文保存复用所属领域条件保存和身份保护。附件正文只读，笔记按当前授权可写，阅读记录仍保存到原库。

独立组合宿主可给 `LibraryView` 传入 `onOpenAttachment` 接收带原库及版本的引用，按可信端返回的格式选择查看器。可信端从 `@scholoom/editor/node` 装配 `AttachmentResourceAccess`，经 broker 绑定 `libraryAttachmentReadOperations` 所列的库只读端口。描述和读取核对原库、材料版本、内容依据及当前权限。查看器订阅原通道，失权时清除原件，视图关闭或换库时丢弃在途结果。仓内复验见 `tests/kernel/resource-access.spec.ts` 和 `tests/ui/resource-opening.spec.ts`。

库分析正文使用`{source:'analysis',libraryId,analysisId,revision,role}`，必须指定正修订和已有合法角色，不接受latest。角色、修订及容量schema由`packages/protocol/src/library-analysis-contracts.ts`共用；basis取该角色manifest。ResourceAccess经`library.analysis/readAnalysis`读取指定版本，Markdown／JSON复用共同文本源码和轻量预览；保存、执行、阅读记录及文档解析资格均不扩大。读取片后和返回前复核身份、依据、授权及父子回收状态，原附件失效或原项目产物移走不阻断库内历史正文。人工仅需库read，Agent另核原项目send、执行有效性和库send，后续模型请求继续复核；targetRead不能扩大到库分析。资源key包含库、成果、修订、角色，打开不切换会话或工作域。定向入口为`tests/kernel/analysis-resources.spec.ts`、`tab-state.spec.ts`及报告资源测试；文献详情发现和人工接纳产品入口沿persist变更3.3后续接入。

资源正文保存将原 strong basis 作为内部 `project.saveFile.resourceBasis` 传入所属项目，串行保存内核对原读取句柄与发布前的实际版本，不能仅在资源层核验后降为文本相等判断。同路径同内容的替换也拒绝旧版本保存；原文本读取令牌、fileId 及创建收据仍各自核验。`resource-identity.spec.ts` 的 queued／publishing 用例控制真实替换时序并核对文件未被覆盖；这不表示锁住外部编辑器。

宿主通过 `executionResources(context)` 为活动执行装配同源 `ExecutionResourcePort`，无需打开资源视图。本项目沿原条件保存，其他项目只经 `project.readTarget` 读取已登记 fileId，按路径描述不能登记目标身份。资源交付前后复核工作域、实例与外发授权；读过的库和目标沿会话已有上下文记录，在后续模型请求前再次核查。相同执行信号共享目标实例绑定，项目重开不能悄悄替换原来源；嵌套项目操作和排队后的保存也保留当前执行检查。

`resources.create` 使用稳定 operationId，在项目原有 `file_operations` 中保存创建主体、输入、editId／fileId、候选及发布身份，原子发布到不存在的路径。`resources.creation` 核对原收据，不重新写文件；同身份不同输入拒绝。发布后登记失败保留候选，只有目标物理身份和内容依据均符合原候选时才能确认，同路径同内容的替换文件保持 unknown。JSON 收据字段为可选扩展，沿原项目数据库和备份；恢复副本不重放未确认创建，缺失候选在备份清单中说明。

执行保存及 worker 的 `resources.save` 返回实际 resource 与独立 association；人工资源保存继续返回原 descriptor。文件保存回执包含实际 basis，普通 Agent 和能力子执行一并传给原 `pending-artifacts` 回执。关联失败保留文件和回执，`artifacts.reconcile` 只补关联，必须核对原 fileId／basis；旧回执缺少依据时保持 unknown。创建核查也可补原执行的关联，不能用当前路径替代原成果。

解析复用宿主注入的 `MaterialReading`，项目与库采用同一受管进程机制。每个视图给文档请求生成独立 requestId，关闭时以 `resources.cancel` 中止自己未完成的请求；权限或材料变化在交付前再次核对。材料不可用时描述保留实际能力及 `unavailableReason`，库记录仍可独立核查。

定向诊断入口为 `tests/kernel/resource-access.spec.ts`、`resource-identity.spec.ts` 和 `tab-state.spec.ts`，产品接线为双宿主 `tests/ui/resource-opening.spec.ts`、`resource-lifecycle.spec.ts` 及原 PDF、文档、文件工作台和写作编辑用例。各项实际执行结果见[本变更交付](../openspec/changes/archive/2026-10-20-unify-workbench-resource-opening/delivery.md)，不能以接口存在替代运行验证。

## 科研写作与排版

写作服务由 `@scholoom/editor/node` 提供，人工工作台经 `ManualApplication` 使用共同 broker 和同一服务装配。独立可信 Node 宿主通过 `createEditorService` 绑定私有数据目录、调用主体、文档授权、材料读取和条件导出。宿主管理文件及其版本，服务管理作业与产物。宿主按数据目录独占装配，等待关闭后即可从同一目录重开，查询持久作业并读取原产物。未确认停止的旧工作空间在准入前恢复占用。Quarto、配套 Pandoc、LaTeX 及可选的 rsvg-convert 由宿主提供。Typst 及其许可证随目标平台的候选交付，能力通过 `editor.tools` 查询。

宿主可把 `FileEditor.chooseCitation` 接到 `@scholoom/library-ui` 的 `LibraryCitationPicker`。选择器分页读题录，确认时经可选的 `libraryRecordReadOperations` 核对所选记录修订，只把正式键交给编辑器。每次选择绑定原回调，取消返回 `null`，视图切换时宿主按回调的 `AbortSignal` 关闭选择器。正文分别使用 Pandoc、LaTeX 或 Typst 引文语法，插入进入原编辑历史，稿件由作者显式保存。项目书目沿独立入口维护。问题定位可先核对库读授权、所选修订和正式键，再核对编辑视图、当前位置和格式。

浏览器和 Electron renderer 可用 `@scholoom/editor-ui` 的 `FileEditor`、`createEditorDocuments` 和 `styles.css`。同一文档的视图传入同一个文档对象，宿主在离开前等待 `document.flush()`。宿主提供存储键、读写和文件观察，独立主题容器使用 `scholoom-editor-ui` 和 `data-theme`。产品在入口适配中接回文献、选区与共同输入。报告视图经 `@scholoom/editor-ui/reports` 装配，需要可信端的 `createEditorReportService` 或产品原连接。客户端状态提供与视图 `directory` 一致的配置身份 `dataDirectory`，并用 `instanceId` 区分连接实例。每个独立报告服务绑定一个项目，历史版本由宿主文档权威按原依据提供，受保护安装由可信宿主核对。

本地候选入口为 `pnpm editor:pack <空目录>`，使用已构建的服务和界面产物。仓外安装、运行与证据入口见[独立编辑器夹具](../tests/fixtures/standalone-editor-consumption/README.md)。

`packages/platform/src/managed-commands.ts` 的 `ManagedCommands` 统一解析宿主私有工作空间和程序登记，管理进程准入、排队后再次授权及实际停止。产品 editor 消费内部 `platform.command`，独立服务复用相同的编辑工作空间和命令执行。programs 经内部 `platform.programStart/programCancel` 使用同一执行核心。editor 工作空间登记 Quarto、latexmk、Typst 和可选的固定 rsvg-convert 版本探测。全局工作域及目标只读范围不获命令权限；Agent 必须具有相符 principal／session／项目工作域，宿主在排队前后核对 harness 当前运行实例和项目授权。命令失败和停止未知继续由 editor 保留原工作空间、诊断及最后成功预览。

`tests/kernel/managed-commands.spec.ts` 的机制用例使用固定工作空间及授权替身；broker 用例在隔离真实 KernelApplication／活动执行中使用宿主源码登记的固定 Node 程序，核对排队撤权、取消、失效实例及全局范围拒绝。进程树、输出边界和控制丢失沿原真实进程用例，`process-admission.spec.ts` 另核对未确认停止保留占用。实际结果见[领域交接交付](../openspec/changes/archive/2026-10-24-establish-domain-execution-handoffs/delivery.md)。

受管执行由 `packages/platform/native/process-scope.c` 的私有原生监督程序持有归属：Linux 使用 subreaper 接管孤儿后代，Windows 使用禁止 breakaway 的 Job Object。原 worker 先停在最小 bootstrap，归属确认后才取得显式环境并载入业务模块；调用方环境不能在登记前执行代码。取消或根程序退出后，监督程序清理剩余后代，仅在原生范围为空时确认停止；确认失败保留 unknown 和容量占用。`managed-commands.spec.ts` 的 detached 用例以实际后代心跳核对取消及根程序正常退出，不能以进程组为空代替全范围停止。

执行接续及项目仓储释放同样要求原实例已确认 exited；根 PID 消失不构成完整归属停止的证据。普通 Agent 与 registered 图接续核对同一会话的全部未确认归属，连续重试不能绕过更早的未知实例；其他会话的正常并发保持。控制器异常退出后，即使监督程序实际清理了 worker，确认丢失仍保留未知状态，重启也不从根 PID 推断安全。当前没有自动消除这类未知归属的入口，须先核查并处理原归属。

platform 的 build 会先使用系统 C 编译器构建监督程序，Windows 使用已安装的 Visual Studio C 工具链；Electron 打包核对该文件已解包。`ManagedNode.availability` 是平台受管执行可用性的唯一来源，经 `KernelStatus.managedExecution` 发布给客户端；以实际内核平台为准。当前 macOS 明确不可用：普通 Agent、源码图、外部命令、材料解析及完整排版在创建 worker 前返回 unavailable，命令不进入容量等待，解析不加载材料快照。工作台状态栏提示原因，禁止新执行发送并保留草稿；人工文件编辑、题录／附件管理、已有成果和会话查询仍可用，不切换到无隔离执行。已有未知停止及容量占用仍受保护。

macOS 完整能力恢复另立变更：Darwin 不支持 kqueue 自动后代跟踪，ES 后代客户端／系统服务需核对系统范围、entitlement、签名、安装授权与完整停止；VM 需证明 macOS 工具语义和材料／成果传输。需有目标 Mac、必要 Apple 权限及真实分发验证，候选 API 不构成交付。调查与实际边界见[领域交接交付](../openspec/changes/archive/2026-10-24-establish-domain-execution-handoffs/delivery.md)。

源码与 QMD／Markdown 可视编辑共用同一草稿。Markdown／QMD 轻量预览读取未保存草稿；完整排版读取已保存稿件，打开预览或保存时更新当前选择格式。QMD 默认 HTML，切换 PDF 后更新 PDF；LaTeX 保留原生多文件工程并编译 PDF。HTML、PDF、DOCX 均可通过显式导出生成到工作区，沿用既有文件冲突与传输保护。

打开 `.typ` 主稿可编辑源码、并排查看 PDF 和导出。QMD 的 PDF 可选择 LaTeX 或 Typst。两种 PDF 沿各自的最后成功记录恢复；既有 PDF 记录保留原入口。Typst 路径先在任务私有目录生成 QMD 中间稿，原生稿直接进入同一受管编译程序。项目相对资源经 `project.material` 核对，版本随 job 记录；诊断区区分原稿与 Quarto 中间稿。原生书目使用 BibLaTeX 或 Hayagriva，QMD 沿 Pandoc 引文处理。

用 `editor.tools` 查看私有 Typst 编译器的版本及可用性。普通排版仅读取已暂存材料和固定版本包；缺包时，工作台的“获取”操作经 `editor.acquireTypstPackage` 请求对应 Universe 包。包具备后重新编译，传递依赖同样需要显式获取。排版用字体取自内核工作机，中文样稿需有对应 CJK 字体。Linux 和 Windows 由既有受管命令执行；macOS 沿内核公布的不可用原因保留人工编辑和已有成果。

Linux 和 Windows 开发机需要支持 Rust 2024 edition 的 Rust 工具链。编辑器构建会使用提交的 Cargo.lock 编译 Typst 0.14.2，同时收集 crate 和内置字体的许可文件。单独更新编译器可运行 `node packages/editor/build-typst.mjs`，验证编译边界用 `cargo test --locked --manifest-path packages/editor/native/typst/Cargo.toml`。编译所需的 Cargo 依赖与科研项目批准的 Universe 包分别管理。

可视编辑尚未转换成源码时，刷新或卸载先记录当前编辑状态；重开经同一转换服务恢复到草稿，不隐式保存到磁盘。载入与恢复期间正文只读，转换失败仍保留恢复记录；多个视图共享恢复发布和转换占用。

`editor.job` 返回排版状态、diagnostics、有限 `log` 及 `lastSuccess`。排版失败或取消时核对最后成功产物及其输入版本，不把旧产物说成当前稿件的结果。实施及实际验证范围见[科研写作编辑器交付](../openspec/changes/archive/2026-10-20-add-research-writing-editor/delivery.md)和同目录的 `tasks.md`。

产物缓存按项目限制为 256 MiB／64 份；单个产物最多 128 MiB、单文件最多 64 MiB、资源最多 1000 个。已有稿件按替换后的净占用准入，提交余量最多 128 MiB／1 份，切换成功后回收可淘汰旧版。缓存保护最后成功产物、最近 5 分钟读取的产物及导出；受保护的暂留产物仍计入后续准入，历史收据保留，过期产物查询返回 `notFound`。

相关验证入口为 `pnpm build`、`pnpm test:kernel tests/kernel/editor.spec.ts tests/kernel/editor-runtime.spec.ts tests/kernel/editor-source.spec.ts` 和 `pnpm test:ui tests/ui/writing-editor.spec.ts tests/ui/writing-editor-recovery.spec.ts tests/ui/writing-editor-pdf.spec.ts tests/ui/file-workbench.spec.ts`。`test:ui` 使用项目既有 Chromium 与真实 Electron 双宿主场景，覆盖学术内容往返、待转换草稿恢复、QMD／多文件 TeX PDF 预览及导出；文件工作台场景核对共享草稿、冲突、结构变化、主题与长稿输入性能。BibTeX 题名沿 Pandoc 的书目语义转换，需要保留大小写的题名使用花括号保护，例如 `title={{Independent Evidence}}`。独立组件与实际内核产物验证另有对应测试；各层实际结果及平台边界见交付记录。

### 独立 Linux 受限原生提供者

系统服务路线的采证／停止校准入口见[固定系统范围夹具](../tests/fixtures/report-system-manager/README.md)。每个报告独占保持active的父slice，确认其原范围populated0后才能结清；service的cgroup提前回收及读取错误不作停止凭证。真实root固定native校准已通过跨UID采证、实际配额、原调用停止及准确清理；通用报告的C/M启动／许可、持久停止至K容量释放及产品接线另有系统和双宿主证据，原失败现场及各层边界见[报告交付](../openspec/changes/archive/2026-11-02-add-interactive-research-reports/delivery.md)。

`@scholoom/platform/node` 的 `IsolatedReportProvider` 是宿主专用深模块，行为见[Linux 隔离规格](../openspec/specs/linux-isolated-report-provider/spec.md)，接口从 `@scholoom/protocol/isolation` 派生；六个 `platform.reportIsolation.*` 操作保持私有。产品ReportViews经ReportControlClient接入，不向harness或报告页面开放程序、策略或原生路径。宿主注入同一 `ProcessAdmission`、私有目录、固定登记程序／策略及当前授权闭包，按 `initialize → stage → put → start/get/stop → close` 使用；重启先恢复原记录及占用，不自动重放。

普通用户systemd scope路线以Linux x86_64固定原生程序校准；跨身份system service路线已接固定Node/data及通用报告bootstrap。二者均使用bwrap、seccomp、pidfd与可信controller exec观察。`check`检查登记及工具前置；每次启动仍在G前核真实CPU／memory／swap／pids与完整门策略，缺任何条件不放行。预算必须显式登记，native测试的20%／64MiB／swap0／16tasks不成为产品默认。字节仅存私有准备视图，原`ReportResources`／`ResourceAccess`仍负责ref／basis／read/send。`prepare`在同一真实`ProcessAdmission`租约内接入`ReportResources.freeze`；固定原生、Node/data、通用bootstrap及Linux Browser／真实Electron产品主路径各自的实际结果见报告交付，固定校准与完整产品证据分别记录。

原生适配随 `packages/platform/build-process-scope.mjs` 构建，保留普通命令及其他平台原分支。先通过 `SCHOOLOOM_ISOLATION_TEST_CACHE` 与 `TMPDIR` 指定自己的 cache，再用 `node tests/fixtures/isolated-report-native/rebuild.mjs` 编译独立固定输入，然后运行 `isolated-report-provider.spec.ts`、`isolated-report-records.spec.ts`、`isolation-contracts.spec.ts` 与 `process-admission.spec.ts`。真实OS组需要明确提供该cache及已有systemd／bwrap／委托条件；没有设置时默认内核组合只跑其不可用保护，跳过OS组不代表隔离验收通过。实际命令、首次失败及范围见[提供者交付](../openspec/changes/archive/2026-10-30-add-linux-isolated-report-provider/delivery.md)。浏览器进程图、报告 UI、文本／可访问性、分发及 Windows／macOS 均不由该原生模块声明通过。

## 项目程序运行

项目中间区“项目程序运行”提供环境选择、运行、日志、取消与实际输出打开，人工路径不要求模型或会话。仅运行用户信任的代码；当前执行保证是受管进程归属，不能拦截可信代码所有文件和网络访问。Agent 只能在当前可信项目启动，默认随父执行停止；用户对正在运行的程序逐次点击“移交后台”后由宿主接管，关闭 tab 不取消后台。当前 macOS 禁止新受管执行，保留历史与输出查询。

| 环境 | 支持与保护 |
| --- | --- |
| Node | 内核实际 Node，JS／MJS 入口；不自动启用 TS／加载器 |
| 已有 Python／Conda | 人工登记绝对解释器路径，经受管版本探测保存身份收据；不猜测环境名、不 activate 或修改原环境。使用前复核解释器是否被替换 |
| uv 受管 Python | 已有 uv、Python 3.11+ 与项目根 `pyproject.toml`／`uv.lock`；标准库 tomllib 检查锁定来源和 wheel hash。仅接受能核对的 registry wheel／项目内 wheel，禁源码构建、git、editable／目录依赖；不能解释的声明明确拒绝 |

环境检查不安装依赖。先形成计划（解释器、声明依据、私有目标、依赖、来源、网络及实际动作），人工授权后才准备。`uv sync` 使用 locked／no-build／no-config／no-python-downloads，显式私有 `UV_PROJECT_ENVIRONMENT`／cache；无网络来源时 offline。不修改项目 lock／`.venv`、已有解释器／Conda；工具本体及 Python 自动下载不支持。部分准备目录保留供诊断，失败不标 ready。已支持 registry 计划和显式联网范围；本轮只验收离线本地 wheel 安装，未实跑公网下载。

`programs.start` 以稳定 operationId 受理，回执不明时按原身份查询／补交，不另启重复程序。`programs.run/runs/logs` 分开提供执行、完整停止、退出及输出观察：退出0不证明结果完整，缺失／变化／部分文件仍独立呈现。日志最多保留1MiB，单次读取默认64KiB，有截断游标；程序输出持续排空，界面仅刷新当前项目和所选运行。工具等待为5秒，程序期限单独配置，长计算可无总期限，无日志不等于失败。

运行写入项目 `program_runs`；公共容器链明确为v4→v5 delegations→v6 program_runs，每步保护原版本并在事务内建表／推进版本，保留授权和两域历史。旧未发布的program-only v5隔离profile不属于这条支持入口，保留原件供明确转换或重新建隔离样本，不按表猜历史或删除数据。环境及授权保存应用私有 `programs/environments.json`，不随项目备份复制机器配置。重启核查启动／停止收据，不重跑；无完整停止证据保留 unknown 和统一占用，核查按钮仅更新实际输出，不按PID消失消除未知。独立恢复副本保留历史但不控制原进程；宿主已组合真实HarnessRecords、ResearchRecords和ProgramRecords恢复，原快照适配条件已移除。

后台移交先核对资格、保存人类授权，再同步接管；backgroundOwner.state区分authorized／active／failed，完成收据写入失败单列outcomeUnknown。环境配置读写均限4MiB，活动项为回执及恢复诊断预留元数据容量；容量不足不丢弃原计划、授权或可用状态。准备先保存意图再派发，回执不明按原操作身份核查，拒绝重复准备。旧近上限配置可先恢复查询并保留原文件，未腾出容量前新写明确tooLarge。程序时限以单调时钟分段调度，超过原生timer的2147483647ms边界仍等待完整时限，null无总期限。

KernelApplication为harness仅装配同源 `ProgramToolsPort`，不传人工登记、批准环境或后台移交入口；这些动作继续由人类产品端口承担，broker和领域层分别核对权限。普通程序 `started` 只表示启动，退出码与完整 `stopped` 分别记录；环境ready由环境模块确认，应用级ready监督由生态提供。任务／委派／programs完整提供者已在共同基线接入，真实联合操作仍按对应测试及交付证据验收，不由公共表结构或补丁上下文检查代替。

受管退出诊断复用IPC failure detail及现有错误消息，末行JSON保留instanceId（最多256字符）、controller code／signal、stoppedReceived、native最后状态及退出结果、固定reason。原生状态P／R／E／invalid分别表示已报告PID、已确认准入、明确失败、无效状态；unobserved表示没有取得状态。controller被杀时只保留此前观察，不推断native已退出。诊断不包含env／argv／entry／RPC正文或私有bootstrap，不改变停止证明、unknown、占用或时限。定向入口为platform-processes及managed-commands的故障用例；历史nativeTeX首次unknown仍无根因结论。

诊断先区分发送、受理、环境检查、准入／启动、执行、停止与结果刷新；读取 run 的phase/error/stop/exit、环境计划及实际输出依据。内核定向入口：`program-runs.spec.ts`、`program-runtime.spec.ts`、`program-environments.spec.ts`、`managed-commands.spec.ts`；双宿主入口 `tests/ui/program-runs.spec.ts`。实际覆盖与跨线未决见[本变更交付](../openspec/changes/archive/2026-10-30-add-project-program-runs/delivery.md)。

## 内核配置与生命周期

CLI 和普通产品实例默认使用仓库根 `.scholoom-dev/`；`pnpm dev:browser` 与 `pnpm dev:desktop` 默认使用 `.scholoom-dev/debug/`。`--data-dir` 优先于 `SCHOOLOOM_DATA_DIR`，未指定时使用对应默认目录；开发入口同样可用该环境变量覆盖调试配置。数据配置限定本机文件系统，不将运行目录放在 NFS 等网络文件系统。

当前发现、认证引导与目录选择仍是本机接线，尚无产品化 SSH 准备、隧道、传包与远端升级路径。[远程部署决议](../.scratch/runtime-architecture/issues/05-local-and-remote-deployment.md#answer)已确认本机或远端完整环境及目标行为；它不改变本节现有命令的含义，具体能力由后续 OpenSpec 实施并在真实远端验证，不能通过开放开发服务器监听地址代替。

```sh
pnpm kernel start --data-dir /path/to/isolated-profile
pnpm kernel status --data-dir /path/to/isolated-profile
pnpm kernel stop --data-dir /path/to/isolated-profile
```

命令输出结构化状态，公开运行信息不包含凭据；`--help`、`--info` 仍可单独使用。查询和停止不会初始化缺失配置。`start` 在并发请求下连接同一实例；内核仍占用配置但不可达时报告失败，保留原实例。

运行区的 `lifecycle.sqlite` 只承载系统排他锁，内核持锁至退出；`endpoint.json` 原子保存本次实例和连接资料，`kernel.log` 记录不含凭据的初始化诊断。锁文件持续保留，不能通过删除它来重启仍占用配置的进程。Node 24.12.0 会输出 `node:sqlite` 实验性告警。

生命周期失败沿原错误码返回，错误消息末行JSON记录已观察到的阶段、发现／锁／PID存活事实或Node引导退出结果；不含token、连接URL、参数或私有bootstrap正文。`runtime/kernel.log` 的固定阶段可区分应用加载、初始化、监听、发现发布、服务关闭和锁释放。初始化另按library、projects、program-records、program-environments、harness、research的实际装配调用记录开始／完成，同一实例及PID下可核对等待区间；采样缺少完成标记不证明永久阻塞。定向生命周期／入口测试附件只取安全字段和有界日志尾，并发启动及来源校准JSON显式保留在测试输出目录；窗口轮次和WS认证／状态回执分别记录，监听前缺事件不能证明未发生。`connecting` 本身不能区分引导与连接，也不证明macOS受管执行可用。

Electron 通过窄 preload 桥请求内核引导：开发态主进程把请求转发给 electron-vite renderer 的 Vite 引导端点，生产态调用独立 Node CLI。内核使用 PATH 中的 `node`，也可由 `SCHOOLOOM_NODE_EXECUTABLE` 明确指定 Node 24；缺失或错误运行时显示启动失败，不使用 Electron 充当内核。目录包将 Node 入口和运行依赖保留在 `app.asar.unpacked/node_modules`，引导适配转换到真实路径；LangGraph SDK 内自带的打包代码由 afterPack 保留。目录包不附带 Node 可执行程序。已打包桌面默认使用 Electron `userData` 配置目录，显式 `SCHOOLOOM_DATA_DIR` 仍优先。

Vite 启动时发现或启动受管调试内核；浏览器页面初次只查询，用户重试才允许重新启动。引导只接受本机同源请求，运行资料不写入 URL 或构建产物；静态文件与模块入口拒绝读取运行凭据。意外断线会有界重连并重新查询状态，认证或协议错误直接停止尝试。

开发调试内核由实际 Vite／electron-vite 宿主进程持有经认证的所有权，同一配置的多个调试宿主共享实例；页面刷新或 renderer 重载不回收内核，普通页面与业务连接也不延长其寿命。最后一个调试宿主退出或异常失联后，内核沿正常停机路径中止在途调用、保存并回收，调试配置、文献库和项目数据保留；启动后未完成所有权登记的实例在有界时间内自行退出。下一轮调试启动当前构建的新实例，内核代码不做热替换，需全部调试宿主结束后重新打开。独立 CLI 与普通产品实例继续默认驻留并在关窗后续跑；调试配置已被独立内核占用时，调试入口报告归属冲突并保留该实例，改用其他配置或先显式停止独立内核。

工作台不再提供“停止内核”入口；停机经 CLI（`pnpm kernel stop`）或内核 RPC 完成，调试内核仍随最后一个调试宿主退出回收。受理或连接关闭不代表退出，界面和 CLI 核对实际状态后才显示停止；不能确认时显示结果未知并提供查询。收到明确停机后客户端不会自动重启，用户可重试连接。真实来源的指令、材料选择与未保存文件草稿按配置／项目／会话或文件保存在本地，可跨停机、断线及刷新恢复；本地存储不可用时退回内存。

`pnpm dev:host` 启动默认隐藏宿主页面；显式隔离验收使用上述受管managed入口装载固定BBT原包。宿主内部DOM用于兼容适配，不作为产品工作台；不加载外部Zotero应用。

格式和静态检查使用 Biome；`pnpm format` 会写回格式，`pnpm lint` 检查格式、lint 和 import 组织。生成目录及临时研究材料不纳入源码检查。

## 共享工作台与日常交互

UI 变更按[设计入口](ui-design/README.md)、[基础规范](ui-design/foundations.md)及[开发流程](ui-design/development.md)执行。公共按钮和 opt-in 表单样式统一由 styles.css 提供，领域样式只承接局部布局。普通UI使用研究语言，内部身份、协议字段与原始调用保留在后台记录，不能以折叠业务详情代替产品设计。

中间区至右区底部共用状态栏，与左下内核状态区同高。执行状态常驻，归档恢复、待核查指令和全局错误从“工作台通知”打开详情；项目信任由独立状态入口打开居中确认弹窗。局部编辑、阅读和表单反馈保留原位。布局及交互以 [UI 设计](ui-design/README.md#全局状态栏) 为准。

Scholoom 与独立 React 页面使用 `@scholoom/workbench-shell` 及其 `@scholoom/workbench-shell/styles.css`。宿主持有 `TabLayout`，用 `useTabLayout` 提交布局操作，提供标签、内容和所需区域。编辑与预览各有稳定视图 ID，可共享宿主的同一个文档与草稿。宿主需要在离开前同步草稿时，可提供 `beforeLeave`，失败反馈由原编辑器呈现。切换整个布局的宿主同时传入工作上下文的 `contextKey`，避免原操作回执改变新布局。当布局使用可选侧栏或停靠区时，宿主提供展开触发控件及所需初始焦点。独立页面给外壳容器指定高度，通过实例的 `theme` 或实例根的语义 token 控制主题。

组件从同一包导入 `useStatusBarItem(owner, item, activate?)`，在实例内注册纯数据条目和可选动作。hook 自动更新并在卸载时释放，`useStatusBar()` 提供实例服务。每个 owner 内 id 唯一，同侧 priority 较大的项靠外排列，同优先级按 owner/id 排序。

候选打包使用根脚本 `workbench-shell:pack`，仓外安装及双宿主验证见[消费夹具](../tests/fixtures/standalone-workbench-shell/README.md)。Scholoom 冻结产品验证使用 `tests/fixtures/standalone-workbench-shell/playwright.product.config.ts`。

```tsx
useStatusBarItem('reading', {
  id: 'progress',
  text: '第 3 / 20 页',
  alignment: 'right',
  priority: 10,
  ariaLabel: '阅读进度',
}, openReadingProgress);
```

非 React 接入使用 `registerItem(owner, item, activate?)` 返回的句柄更新、显隐及释放；`update` 第二参数为 `null` 时清除动作，省略则保留。停用整个贡献者时调用 `disposeOwner`；工作台实例销毁时服务终结。订阅快照只包含当前可见条目，禁止把研究事实存入注册表。

日常反馈和最终产品都在 `apps/desktop/src/renderer/src/workbench/Workbench.tsx` 上演进，共用 `styles.css`（语义 token + 浅色/深色双主题，默认跟随系统，左区标题行可手动切换）。工作台为三区骨架：左区（操作菜单、项目一级与会话二级导航树、内核状态）、中间区（tab 组 + Agent 面板）、右区（文件树、材料、任务）；左右区可折叠为图标轨（`Ctrl/Cmd+B`、`Ctrl/Cmd+Alt+B`）。Agent 面板固定在中间区：折叠态 dock 在底部（tool 消息固定顶部、最新 agent 消息截头留尾、精简 composer），点击展开为占满中间区的 overlay（完整消息流与 composer，Esc 收起）。tab 组支持激活、关闭与"向右拆分"按钮，文件、设置和题录库 tab 已接入真实内容，PDF 阅读器及共享阅读记录也已接入。外壳组件在 `workbench/shell/`，布局与视觉契约见 `docs/ui-design/`。`main.tsx` 只选择 session 来源。`workbench/session.ts` 定义界面输入：连接状态、材料及选择、可选的会话／文件树／任务数据和公共面板绑定。Workbench 用同一个 `AgentPanel` 渲染两种形态。原 `drafts.ts` 保存每个接收者的输入，`useBusinessSession` 继续负责受理、待确认请求和附加项。真实来源经 `packages/client` 获取业务事实；领域 DTO 仍以 `packages/protocol` 的 schema 为准。

真实首页默认空 tab；连接不等于模型及授权就绪。设置 tab 集中模型、授权、备份与归档会话管理。左区顶部动作提供查找会话、添加项目、文献库与设置；查找会话打开跨最近项目的弹窗搜索，添加项目打开弹窗并以“打开／新建”两种模式完成，每个项目行在扩展菜单右侧提供新建所属会话按钮；菜单支持打开项目与从侧栏移除（经确认，不删目录、不停止执行）；会话、文件编辑、发送和取消复用共同客户端。开发态显式打开 `?scenario=ui-foundation` 才加载隔离样例；它仍只保留最新一轮，使用固定材料和回复，不读文件、不调模型、不持久化；生产构建忽略样例参数。

添加项目弹窗的目录选择按宿主分路：Electron 经窄 preload 桥 `pickDirectory` 调用主进程系统目录选择器（只启用打开／新建目录，取消返回 `null`）；浏览器宿主没有系统路径选择能力，使用内核 `project.browseDirectories` RPC 在弹窗内浏览目录——只列目录不列文件，realpath 后要求普通目录，排除符号链接、隐藏项与应用私有配置目录，按名称排序并受单页上限约束，返回真实路径。目录浏览、项目准入和写作产物读取均以真实根核对范围，系统目录别名不改变访问权限。跨最近项目的会话查找走 `session.search`，由内核一次有界合并返回，UI 不做逐项目查询。

项目目录移动后经“打开项目”重新定位，宿主先协调原项目执行收尾，再关闭并重建 harness／research 仓储及私有目录绑定；会话、工具记录和成果身份随项目保留。无法排除旧执行写者时拒绝替换仓储，保留停止未知诊断。Windows 对打开中的 SQLite 文件有系统移动限制，移动前应关闭使用该项目的内核；Linux 的实跑不代表其他平台已验收。

### 独立嵌入会话面板

`@scholoom/agent-ui` 提供 React 面板和独立样式入口 `@scholoom/agent-ui/styles.css`。宿主传入一个已选会话的消息、执行状态、草稿读写和显式动作。草稿的 `version()` 随内容修改变化，受理后仅清除发送时的版本。结果卡片由宿主按角色或资源类型注册，打开回调收到原引用，由宿主核对权限和版本后处理。前端包可独立安装，连接、凭据和实际执行由受信宿主提供。

工作台通过 `WorkbenchAgentPanel` 接入同一面板，保留窗口草稿键、待确认指令、业务 Markdown、委派和科研成果。工作台订阅用 `includeCancelToken` 取得当前可取消执行的依据，再经 `session.cancel` 提交。执行方在取消前复核依据，迟到请求返回 `instanceMismatch`。独立 Node 会话的 `session.snapshot` 直接提供同一依据。

本地候选、仓外安装及静态双宿主测试入口见[嵌入验收夹具](../tests/fixtures/embeddable-agent-panel/README.md)。

## 本地文献库

### 独立 Node 宿主接入

从 `@scholoom/library/node` 创建 `LiteratureCatalog(profile, notify)`，等待 `initialize()`，退出时等待 `close()`。宿主显式提供自己的 profile，库使用其下的 `library/`。同一宿主应复用已打开的库实例，升级时继续打开原 profile。首次验收应使用隔离样本。

宿主从同一入口取得 `libraryBasicOperations` 和 `libraryBasicHandlers(catalog)`，经 `@scholoom/broker` 注册。只读端口只绑定 `libraryReadOperations` 中的操作，读写端口另绑定 `library.ingest` 与 `library.importFiles`。需要变更库授权的宿主另行注册 `libraryGrantOperations` 和 `libraryGrantHandlers(catalog)`，只向信任的人工管理入口绑定 `library.grant`。应用业务代码持有绑定身份和范围的端口。库本身继续核对实时授权。消费者使用 `library.batch` 确认摄取结果，再使用 `library.attachments` 和 `library.readAttachment` 按返回的 `nextOffset` 获取原字节。

同时注册基础操作和授权时，TypeScript 宿主可将两组操作声明合并为 `operations`，使用 `new Broker<typeof operations, BasicLibraryInputs, BasicLibraryOutputs>(operations)`。两个类型与处理器从同一 Node 入口导入。

基础摄取接受 CSL JSON。Scholoom 向同一提供者注入编辑器的格式转换端口及 Agent 批次授权核对，内核另行装配 `@scholoom/material-reading` 并保留工作台文件预览的独立生命周期。基础库依然维护同一库格式、迁移历史和全文索引一致性。未装配解析器时，显式 PDF／文档解析请求返回 `unavailable`。

### 外部 MCP 书目查询

`@scholoom/library-mcp` 是选装的 Node 包。基础库独立安装，适配只有在宿主调用 `startLibraryMcpStdio` 或 `startLibraryMcpHttp` 并传入 `enabled: true` 时才启动。独立宿主用 `externalLibraryQueries` 绑定同一库实例的 `checkSelection`、broker 的 `library.list`／`library.get` 及实时 `authorize`。产品的受信 Node 启动程序可从 `@scholoom/kernel/host` 调用 `serveKernel(profile, { libraryMcp })`，传入 `enabled: true`、`authorize(identity, operation)` 和 `start(queries, libraryId)`。`start` 将产品提供的窄查询端口交给选装适配，并返回其关闭句柄。内核关停时先失效外部授权并关闭适配，再释放领域服务。普通 CLI 和工作台启动路径没有启用配置。

stdio 使用宿主为启动进程选定的 `callerId`、`libraryId` 与 `recipientId`，stdout 留给 MCP 帧。Streamable HTTP 默认监听 `127.0.0.1` 的动态端口，句柄的 `url` 指向 `/mcp`。每个请求由宿主的 `authenticate` 从 `Authorization: Bearer …` 取得绑定。远程模式显式提供 `https.hostname`、标准化的 `https.origin` 和 `https.tls` 的证书与密钥或 PFX。使用代理时，后端仍用受保护的 HTTPS 连接，代理保留配置中的目标 Host。HTTP 只接受配置的 Host，浏览器请求的 Origin 须等于服务 Origin 或宿主明确列入的 `allowedOrigins`。协议采用无会话的 POST JSON 响应。本次互操作验证使用 MCP SDK `1.32.2`，协商版本为 `2025-11-25`。

`library_list` 接收可选 `query`（最多 200 个字符，匹配题名或 DOI）、`limit`（默认 25，最多 100）和 `offset`（默认 0），返回 `{ libraryId, items, nextOffset? }`。下一页用相同搜索词与返回的 `nextOffset`。分页读取当前库，期间有人工修改时可从首页重读。`library_get` 接收 `sourceId`，返回 `{ libraryId, item }`。每项包含 `sourceId`、`title`，以及已有且可解析的 `type`、`doi`、`authors`（`family`／`given` 或 `literal`）、`year`。MCP 同时提供 `structuredContent` 和文本 JSON。单结果的书目 JSON 上限为 128 KiB，入口请求上限为 16 KiB，超过 5 秒的查询结果不予交付。宿主以可信的 `agent` 主体绑定外部 broker 读操作，题录列表沿用 250ms 的 SQLite 协作计算预算。

工具发现和调用都核对宿主为具体调用方、原库、操作和接收方提供的授权，以及库当前的 `read`／`send`。从宿主授权表撤销范围或停用 HTTP 凭据即生效。适配在写出前复核，库替换或授权变化时丢弃尚未发出的结果。工具错误以 `isError` 和 `structuredContent.code` 报告。`permissionDenied` 核对调用方与 `read`／`send`，`instanceMismatch` 核对原库身份，`notFound` 核对题录，`invalidRequest` 核对工具和参数，`resourceLimit` 可缩小页长，`unavailable` 核对宿主状态和查询等待。HTTP 401 核对凭据，403 核对 Host／Origin。用 JSON-RPC 请求 ID 关联客户端诊断，产品启动可查看 `starting-library-mcp` 和 `library-mcp-ready` 阶段。失败响应只携带固定诊断码或消息。

候选打包用 `pnpm library-mcp:pack <空目录>`。仓外安装、双传输、HTTPS 和产品接线的复现见[文献 MCP 消费夹具](../tests/fixtures/standalone-library-mcp/README.md)。

### 独立 React 界面接入

React 宿主可从 `@scholoom/library-ui` 导入 `LibraryView`，并加载 `@scholoom/library-ui/styles.css`。传入稳定且各窗口不同的 `instanceScope`，以及由宿主绑定到一座库的 `channel`。默认在同一挂载区域展示当前题录详情，实例支持浅色、深色或跟随系统。Scholoom 经同一入口使用自己的草稿存储和右栏投影。

通道的 `reads` 由 `@scholoom/protocol/library` 派生，包含 status、list、get、batch、attachments 和 readAttachment。可选 `writes` 逐项提供 ingest、update 和 importFiles。宿主将所属库变化订阅映射为刷新通知，并返回取消函数。换库时传入新通道，旧通道及在途操作保持原库归属。可信宿主负责库目录、允许摄取的文件来源及授权，通过 broker 显式选入 `libraryUpdateOperations` 和 `libraryUpdateHandlers` 后才提供更正；纯读取入口沿用 `libraryReadOperations`。产品的全文、阅读、引用、外链等行为由产品适配器装配。

`pnpm library-ui:pack <空目录>` 构建版本相同的本地候选。安装和诊断入口覆盖样式及类型导出、隔离库批次回执、修订冲突和可读授权变化。见 [仓外双宿主夹具](../tests/fixtures/standalone-library-ui/README.md)。

### 独立文献库候选

使用 Node 24 和 pnpm 11 运行 `pnpm library:pack <空输出目录>`。脚本在新的构建目录执行库、协议、平台和 broker 的现有构建，使用 npm 生成 tarball，并检查版本、声明、入口、许可、迁移 SQL 和原生程序执行权限。平台、架构和版本记录在输出的 `candidate.json`。Linux 原生候选需在目标 libc 上验证。旧库验证使用同一 profile 就地升级，启动迁移会保存独立的升级前数据库。

使用[外部消费夹具](../tests/fixtures/standalone-library-consumer/)在仓外安装候选并验证。消费环境需按包管理器规则允许 `better-sqlite3` 的安装脚本。没有与 Node ABI、系统和架构匹配的预构建时，需准备 Node 头文件、Python 和本机 C/C++ 工具链。

基础库的 `protocol`、`platform`、`broker` 和 `library` 已在 `https://registry.npmjs.org/` 公开发布 `0.1.1`。四包的 `preview` 指向 `0.1.1`，`latest` 指向 `0.1.0`。在仓外可用 `pnpm add --save-exact @scholoom/library@0.1.1 @scholoom/broker@0.1.1` 安装配套闭包。发行验证覆盖 Linux x64、glibc 2.43 和 Node 24，公开源码附件含四包的构建入口及锁文件。 [0.1.1 对应源码](https://github.com/leike0813/Scholoom/releases/tag/reusable-packages-0.1.1)

公开发行沿同批候选入口构建，四个 tarball 的 README 随附可匿名下载的对应源码地址。用拥有 `@scholoom` 发布权限且已启用 2FA 的账号核对 `candidate.json` 中的精确版本、registry、`public` 和归档完整性，再按依赖顺序上传。

需要在 npm 网页统一确认时，可使用 npm CLI 11.15.0 或更高版本，对同一组 tarball 执行 `npm stage publish <tarball> --access public --tag <发行标签> --registry=https://registry.npmjs.org/`。下载并核对暂存归档，等待 npm 完成检查，再由维护者在 Staged Packages 审批。 [npm 暂存发布](https://docs.npmjs.com/staged-publishing/)

发布后在仓外空目录按精确版本匿名安装 `@scholoom/library` 和 `@scholoom/broker`，运行消费夹具。记录实际包来源、依赖树、平台和升级结果。

### 可复用包同批候选

从同一源码提交准备干净的构建目录，按工作区锁文件安装构建依赖。在目标环境运行 `node scripts/pack-release.mjs <发行配置.json> <空输出目录>`。配置的 `roots` 列出消费方直接安装的 `@scholoom/*` 包，`version` 指定全批精确版本，`registry` 指定 HTTPS 渠道，`sourceUrl` 指向接收方可取得的对应源码快照。`publicPackages` 列出经确认公开的包，其余候选写入 `restricted`。脚本按依赖顺序构建所选闭包，生成逐包标明可见性、内部依赖、完整性和原生平台约束的 `candidate.json`。

核对清单和源码访问后提交维护者审批。按清单顺序查 registry 的精确版本和下载内容。一致的归档可沿用，确认缺失的包方可上传，内容冲突时暂停该批。受限包需核实渠道提供的权限和套餐，并在仓外仅给指定 registry 配置读取凭据。若同一 scope 跨渠道，先验证干净配置能解析完整闭包。

用隔离缓存按精确版本安装各消费组合，保存锁文件、生产依赖树和实际下载来源。升级验证用旧版写入隔离资料，保存原库后让新版在副本上读回题录、附件原字节和授权，再从另一仓库按原锁文件复验旧版。环境、版本和验证证据随各批交付记录保存。

### 文献库功能

独立附件使用原文件摄取入口的显式`sourceId:null`创建，`library.attachments({sourceId:null})`按页浏览，可带`collectionId`缩小范围；省略导入父关系继续保留文件名候选语义。`library.editAttachment`的`changes.sourceId`传题录身份挂接、传null脱离，复用信息修订及原请求核查。挂接把独立附件活动集合并入目标题录；脱离只复制原父活动集合，不复制父标签。旧候选、附件及材料版本、阅读记录形成时来源保持；独立时形成的记录保留null。库v12→v13迁移保升级前副本并保旧对象，正文与源级分析模型不因关系整理而改变。

新库附件ResourceRef携`libraryId`，共同取材和报告读前读后核对原库。历史无库身份的引用仍可解析并保留，但实际取用返回`instanceMismatch`要求核查来源；不绑定当前库，独立恢复副本也不能认领原引用。当前附件查询返回实际库身份供新引用使用。定向验证见`library-standalone-attachments.spec.ts`、原附件／资源／迁移组及`tests/fixtures/library-attachment-details/playwright.config.ts`；本片实际范围沿[交付](../openspec/changes/archive/2026-11-08-add-standalone-library-attachments/delivery.md)。

正文检索使用`library.searchFulltext`，与只查题录的`library.search`分开。传`libraryId`和`definition:{version:1,text,kinds:['note','attachment'],sourceIds?}`；text为1—200码点字面片段，NFC／小写比较，默认25、最多100组，每组最多3段。按题录归组，独立笔记及独立附件各自单列；同版本页／章节／笔记basis和原始摘录保留，返回前实际核材料，不用旧索引代替失效正文。后续页携带原`nextCursor`，库或索引revision变化需重查。英文长词沿FTS5 trigram候选，中文短词有界扫描，SQL阶段250ms协作预算，超限`resourceLimit`需缩小范围；不承诺原生硬中断。

`library.prepareFulltext`以稳定requestId、mode=`refresh/rebuild`及kinds／可选sourceIds明确准备，read/write均需授权；每库一个活动任务。`fulltextJob`只读核查原请求及逐项分页，`cancelFulltext`受理取消，实际解析退出确认后才终止。`fulltextStatus`有界读取覆盖和失败；ready表示记录时版本已完整提取，pending/stale/partial/noText/unsupported/failed分别表达，非命中原文件不会每次全库核验。Agent复查原项目、原库read/send及运行有效性，模型最终准入和重启保原库身份。

索引为v10库内可重建数据，正式笔记Markdown与PDF文字层／EPUB／HTML附件是当前来源；无OCR、分析／主题层或语义召回。v9升级前保`before-migration-v9.sqlite`，启动不自动准备。正文按对象分批暂存，当前版本／权限核对后短事务发布并确认逐项回执；中断任务只读保留，明确新请求接当前范围。索引异常限制全文能力，原题录与材料仍按自身健康使用，可明确rebuild。备份快照删除派生正文／任务及FTS并VACUUM，独立恢复保原有正文、新库身份和重新授权，索引需重建；不通过缓存暗中复制已排除的外链正文。

产品从文献库“正文查找”进入，输入后明确查询，“准备正文搜索”更新当前范围；草稿、已应用范围和未确认任务按窗口／库隔离，未知结果只核原任务。打开命中沿原阅读器或笔记编辑器，浏览不切换会话，不自动综合。验证入口为`tests/kernel/library-fulltext*.spec.ts`及双宿主`tests/ui/library-fulltext.spec.ts`，静态产物配置在`tests/fixtures/library-fulltext/playwright.config.ts`。

正文命中旁的“附加到指令”把该笔记或附件的原 ref／basis 加入共同资源草稿，不复制搜索摘录；同身份及版本的多个片段只附加一次，同名独立材料保持独立。已附加项可在共同检查器移除或补充说明，继续使用16项／64KiB容量及原接收者保护。附加不会取正文或启动图；用户明确发送后，普通Agent经既有工作流发现、加载及稳定交接选择综合，实际读取和审核仍由原图负责。无工作台查询后交接的定向入口为 `tests/kernel/library-search-synthesis.spec.ts`，与产品审核组合的实际通过范围见[检索到综合交付记录](../openspec/changes/archive/2026-11-07-connect-library-search-to-synthesis/delivery.md)。

高级题录搜索和保存搜索使用`packages/protocol/src/library-search-contracts.ts`的同源字段契约。`library.search`传明确`libraryId`和完整`definition`（version 1、可选quickText／where／sort），只查询题录与登记状态；条件最多4层组／64节点／16KiB，默认25／最多100项，结果最多512KiB。后续页带首轮`libraryRevision`作为`observedLibraryRevision`；`contentChanged`需重查首轮，`notFound`检查集合引用，`resourceLimit`需缩小条件或结果。查询计算预算为250ms协作式检查，不能视为SQLite原生硬中断。

工作台高级条件须明确“应用查询”；收起保留草稿，已应用范围随当前题录选择贡献。库导航“保存搜索”按页读摘要，明确打开才取完整定义并查询；保存为新搜索、保存更正及删除沿稳定requestId／searchId和expectedRevision，结果未知只用`library.searchResult`核原请求。`library.savedSearches`／`library.savedSearch`用于诊断当前名称、定义与修订，不自动执行图。五个保存操作与搜索共用人工／Agent接线；Agent另核原项目外发及库read/send，写入核write，操作者由宿主绑定。v8→v9迁移`0008_saved_searches`保留升级前副本；备份恢复保定义但更换库身份，不认领原请求。

定向验证入口为`tests/kernel/library-search*.spec.ts`、`catalog-context-contracts.spec.ts`和`library-record-migration.spec.ts`；真实双宿主产品路径为`tests/ui/library-search.spec.ts`，静态生产构建使用`tests/fixtures/library-search/playwright.config.ts`，按原双宿主要求隔离配置／端口／输出。

库分析成果的同源声明在`packages/protocol/src/library-analysis.ts`。`library.analyses`按库／可选题录分页，默认25、最多100，列表只含摘要；`library.analysis`按成果及可选内容修订读取元数据、角色依据、独立`sourceStatus`和与所示内容同次观察的`trashRevision`，旧版本的token不能回收当前新版本；`library.readAnalysis`按精确修订／角色分段取原始文本，UTF-16位置、单片最多256KiB；`library.analysisReceipt`只查询原请求，不触发提交。Agent只读工具与公共RPC使用这四个操作，仍核原项目外发、执行有效性及库read/send。

内部`library.acceptAnalysis`只在`libraryModuleOperations`声明，由`ManualApplication.acceptVerifiedAnalysis`宿主接缝绑定research身份、原human/agent操作者与即时核验闭包，不在businessSchemas、公开RPC或Agent工具中。完整七角色及仅score/process模式、用途／方法、实际模型公开配置和原库材料读取证明沿同源schema，容量常量由共同leaf契约维护。库独立保存成果身份、不可变修订和Markdown／JSON原字符串，候选先sync再按授权和CAS发布，稳定回执与版本同事务；失败候选及未知准备结果可按原requestId核查，重复查询／补交不会自动重放。科研图原调用核验与显式接纳已沿research.acceptLibraryAnalysis接入，实际入口及边界见“科研Graph”一节；独立库测试的受控宿主输入仍不是真实科研出处证明。

库v7→v8使用`0007_analysis`，升级前保留`before-migration-v7.sqlite`，原题录及笔记身份、修订和开放正文保持。分析正文在`library/analyses/<analysisId>/<库生成文件名>.md|json`；来源附件失效或单独删除只改变sourceStatus，不抹掉历史正文。`analysisState`从本域活动已提交成果派生，完整成果优先于仅评分，不修改题录revision。成果沿原LibraryTrash独立回收、父回收及精确清理，正常回收操作使用读取到的trashRevision；内容修订与回收修订分别保护，恢复不伪造正文版本。快照备份复制已登记修订及候选并报告缺项；独立恢复换库身份、重新授权，保留历史出处但不认领旧请求。模块、RPC、异常保护及迁移验证入口为`tests/kernel/library-analysis*.spec.ts`和`library-record-migration.spec.ts`，共同资源和产品入口已接通：分析成果区可一次保存到文献库，文献详情“分析成果”按页发现并展开角色；正文以明确修订从共同只读资源重开，跨项目打开不改变当前会话。

库笔记通过`library.notes/note/createNote/saveNote`维护，同一操作供GUI和Agent使用。库tab“独立笔记”和题录详情“笔记”按页查询；共同资源源码／Markdown预览使用原FileEditor及持久草稿，关闭重开与切项目保留身份和原依据。正文最多256KiB，以`library/notes/<noteId>/<修订文件>.md`开放保存，SQLite保存唯一当前指针和已提交版本登记；修改原文件会明确报内容变化，不回退旧文件。新候选先sync再条件发布，失败候选留在所属笔记目录供核查，不能据其存在判定提交成功。笔记永久删除会清理该对象修订与候选；已有备份保持。

库v6→v7通过0006_notes迁移，升级前保留`before-migration-v6.sqlite`，不迁移`readingRecords.kind:'note'`。阅读记录“转为库笔记”按观测修订保存完整来源快照，摘录和说明进入新Markdown，原记录不变；来源只打开原附件／材料版本，失效及删除明确报错，不承诺持续精确定位。父题录回收阻断子笔记，恢复不改变单独回收状态；永久删除题录按页清理所属笔记。备份复制快照登记的Markdown版本并列明缺项，恢复为新库身份的独立副本，重新授权。确定性领域与真实RPC入口为`tests/kernel/library-notes*.spec.ts`，静态产品双宿主入口为`tests/fixtures/library-notes/playwright.config.ts`。

工作台的“文献库”打开共同 library tab，题录库保存在配置的 `library/library.sqlite`，独立于研究项目。读取默认开启，写入与将库题录发送到模型分别授权；Agent 库工具还受当前会话外发授权约束，不提供修改授权、恢复或任意本机文件路径工具。库内写入采用 Drizzle 管理的独立表与迁移。

工具栏的新建题录打开同一手动表单；授权与备份、JSON／本地材料导入、集合及摄取批次在同一 tab 的限高管理区展开。题录更正保留所读修订与按库／条目保存的草稿，范围刷新及迟到保存回执不覆盖后续输入；备份恢复仅创建独立配置副本。定向双宿主入口为 `tests/ui/library.spec.ts`、`tests/ui/attachments.spec.ts`。

手动建项和右侧“文献详情”页签内的类型化题录共用CSL局部表单，32种类型、44个直接文本字段、22组姓名角色及四日期键来自protocol的唯一编辑声明；详情表单与完整JSON共用对象草稿。中间tab保留管理、集合和列表，右栏由同一LibraryContents发布派生视图，沿原CatalogItemPane提供附件／标签／关联及多选数量／主选摘要，不另存草稿或保存状态。折叠、切辅助页签保留选择；离开库tab释放详情视图，重开按库／窗口身份恢复，附件继续共同资源打开。新角色按CSL类型呈现，既有不适用角色只读保留，原四角色保持开放。日期支持literal及一个或两个数字date-parts端点，各端独立为年／年月／年月日，范围沿共享声明；circa支持布尔和0／1，显式更正保持既有数值类型，其他属性原样保留。只删除尾部精度、明确移除结束端或清除整日期，不补齐／重排端点；非法输入不破坏原草稿。已有格式不自动转换，不解析原文或规范化历法；season／calendar／raw、数字字符串、开放端点及其他复杂值保留JSON核查。类型切换不删不适用值，姓名角色调整保留完整对象及组内顺序，未知嵌套字段完整保留。此表单不提供Zotero原类型逆映射或原始Extra／来源身份／正式键控件；共同库另有原值及键权威，见下文。

题录列表按实际库及条目身份维护主选和多选，范围选择只覆盖当前已载入页；离开范围后清除当前选择，返回后按身份核对。集合导航按父级分页展开，`library.collections` 的 `parentId: null` 读取根集合，具体身份读取直接子项，未指定时读取扁平分页。列表列可调整显示、顺序及宽度，导航／列／滚动偏好和题录草稿按配置、窗口及实际库隔离，关闭tab后可恢复。旧题录及JSON导入草稿可显式恢复到空目标，旧值保留；保存状态跨tab卸载保留，迟到回执只处理原对象，丢弃重读先明确确认。原生CSL表单、题录上下文贡献及单一右栏详情已接线；完整Zotero映射仍开放，不称完整B批。

共同原值／键接口由`protocol/library-records.ts`提供：`library.createSourceInstance`按稳定请求登记新来源实例，`library.record`／`recordHistory`有界读取原值与正式键，`library.commitRecords`同事务提交最多100条已有题录、原值／来源关联／键及历史，`library.commitResult`查询稳定成功或拒绝结果。请求编码最多256KiB、单原值64KiB；键NFC／默认Unicode小写比较冲突，候选只补缺键且不固定，既有正式键只接受显式修改及有效revision。失败不拆成逐条成功，提交后才通知。库自身v3→v4升级保留旧副本，旧CSL扩展键不自动晋升为正式键；生态普通期刊隔离接线见上文，完整BBT SQL／saveTx及原子新建／删除／附件／组织操作继续由后续变更承接。

文献详情的“原值与导出”只消费当前单选：明确核对已保存CSL、准确原值身份／修订及不可比较部分，题名更正先预览再提交，仅改原值title。未保存CSL及旧保存依据保留，随后保存仍沿CAS冲突／明确重读。导出须明确采用所示原值，仅exported返回只读文本，selectionRequired无文本；格式／修订／选择变化清除确认和旧输出。未知更正回执按原requestId调用zotero.result，不重放，notFound仍保留未决操作。普通内核默认仅有授权的只读回执，独立inspect／题名需上述私有隔离绑定，原包操作仍受资源／sandbox前置约束；已验双宿主夹具使用可信构造注入、真实broker／库及未修改BBT，不能代替普通持久原包GUI通过，未开放产品设置开关、真实用户库或macOS受管执行。

首个摄取格式为 CSL JSON（可粘贴或选择本机 JSON 文件），一次不超过256KiB/1000条，单条题录不超过16KiB且有非空 title，其余扩展字段保留。手动建项也走同一摄取入口。批次受理返回稳定身份，逐项保存创建、复用、冲突或失败；合法项可先查用。相同 batchId 不同输入拒绝，内核中断保留记录，显式继续只处理未执行项，不重放成功项；中断原因可查询。

题录格式交换沿 `library.ingest` 的可选 `format`：`csljson`／`bibtex`／`ris`，`json` 承载原格式文本；未指定继续原 CSL JSON 行为。显式格式的条目 `id` 作为候选正式键，经同一逐项事务内 `commitRecords` 核对；已有键及 pinned 保持，键冲突不保留半条新题录。原始输入沿现有批次 request 保存，转换后条目沿 entries，未增加库表或迁移。`batch.warnings` 报告转换范围，RIS 的 DA 月日等表达须核查，不能宣称无损。

Agent摄取和显式接续在每项写入前复查原执行、原项目信任及库读取／外发权；失效保留已完成条目并中断剩余项。全局会话可在库授权内使用书目导入和引用输出，临时转换workspace绑定原application会话，经固定受管Pandoc执行；无绑定的通用命令及目标只读调用仍被拒绝。

`library.format` 按实际库和 `selection[{sourceId,revision}]` 输出已保存 CSL 表达，经 broker 使用 editor 的 `bibliographyConvert`／`references`。前后核对修订，正式键覆盖题录扩展 `id` 的输出表达；BibTeX 无正式键或键不能安全表达时拒绝，不自动改名。引用与书目明确提供本机 CSL 文本及 `language`，返回纯文本和损失诊断，不联网取样式。样式经 XML 结构与字符校验，拒绝依赖型父样式、文档类型／实体和无效根；非 CDATA／注释中的字面 `]]>` 需转义（含属性值）。RIS 导出经固定Node／entry和空argv的受管writer执行，必须有共同权威的正式键；不套BibTeX字符限制，不借sourceId补位。完整text／warnings有界，候选reader与独立Pandoc读回差异分开报告，缺包、授权失效及未知停止均不发布成功文本。随包的 Citation.js 转换源码与 MIT 许可见 [RIS writer 来源](../packages/editor/third-party/ris-writer/README.md)。工作台入口为“引用与导出”，独立于采用 Zotero 原值的原包导出。

规范化 DOI 与明确版本标签同时相同才自动复用条目，`unspecified` 和无 DOI 条目不自动合并。填补空字段时保留已有冲突及候选，预印本与正式版分别保存并可显式关联。题录更正核对修订号；集合支持父级与多重归属，标签和版本关系均沿同一接口保存。库查找、集合、历史及批次分页默认25、最多100条，题录列表还受512KiB响应预算约束；库变化只使相关投影重读。

集合导航的“编辑”提供名称及父关系更正，分层选父每页25项，可明确回根。`library.collection({libraryId,collectionId})`精确读取；`library.editCollection`按原库、原集合、`expectedRevision`及稳定`requestId`原子提交名称／父项，`changes.parentId:null`回根、省略保持；`library.collectionEditResult`只读核原结果。`library.saveCollection`仅创建，不再接受id覆盖已有集合。更正保集合、直接子集合和题录成员身份，保存搜索继续按原集合查询，不改材料或题录修订。旧修订、错库、撤权、自环／后代环或不存在的父项拒绝；祖先核查最多1000项，超限resourceLimit。`library.collections`可显式带libraryId和observedLibraryRevision，返回libraryRevision，旧分页依据变化要求重查。

集合生命周期复用`library.changeTrash/trash/trashHistory/trashResult`，目标为`collection`；提交同时带集合`expectedRevision`和确认时`expectedLibraryRevision`。普通回收与恢复作用于集合树，保原身份、层级和成员关系；正常读取与成员投影排除回收集合，题名／标签和活动成员编辑保留隐藏归属。仅集合trash允许显式`deleteItems:true`，同时回收活动成员题录，即使条目另属其他集合；集合恢复不自动恢复题录。永久清理原子删除集合树及当前成员关联，不删除题录或文件。成员投影变化推进题录修订，旧草稿与旧撤销不能覆盖恢复后的归属；每次集合及成员分别最多1000项，超限明确拒绝、不拆分。回收状态沿原表及备份保存，无物理schema变更；定向领域入口为`tests/kernel/library-collection-trash.spec.ts`，产品入口复用原回收站双宿主夹具。

库v11→v12使用`0011_collection_details`给所有已有集合补`revision:1`，保`before-migration-v11.sqlite`。更正实际变化才递增集合及库修订，unchanged／rejected回执也同事务持久并纳入重启后的自动备份；独立副本保结构和修订但拒绝认领原库请求。人工不依赖harness，Agent另核原信任、执行和库send。未知期间持久保稿和原请求、禁另起保存，notFound只说明暂未查到；折叠、切集合及迟到回执保护后续输入。诊断用精确集合、结构化回执及其before／after／actor，产品页面不展示原始协议。域／RPC入口为`tests/kernel/library-collection-details*.spec.ts`，静态双宿主入口为`tests/fixtures/library-collection-details/playwright.config.ts`，实际证据及依赖现场限制见[交付记录](../openspec/changes/archive/2026-11-07-edit-library-collection-details/delivery.md)。

本地材料通过文献库 tab 输入本机绝对路径批量摄取，每次最多100份，单文件最多128MiB。默认复制到库私有材料目录，也可显式只登记外链；原文件保留。可以添加到既有题录并标明用途，未选题录时按文件名建立待核对候选，不猜测 DOI 或发表版本。附件登记与实际可读分开：详情按页核对文件状态，原字节按引用分段读取，每段最多256KiB。

附件身份、材料版本与路径分开。同来源、用途和托管方式下相同内容可复用；外链移动后可以人工重新指定到同内容文件，内容不同则拒绝覆盖旧版本。材料读取核对记录内容，缓存仅用于同一文件身份、大小和时间戳均未变化的后续分段。外部编辑器不受应用锁约束，读取前后核对不能承诺阻止所有外部竞态。Agent 文件摄取只使用当前已授权项目内路径，批次保存项目归属，准备及提交前重新检查项目读取和库写入权限。

已有附件的“编辑信息”支持显示名称、用途及同库移父，目标题录经有界搜索每页25项明确选择。`library.editAttachment`带`libraryId/requestId/attachmentId/expectedRevision/changes`原子更正；`library.attachmentEditResult`按原库和请求只读核查，区分committed（applied／unchanged）、rejected和notFound。未知期间保留原请求、后续草稿并禁止另起保存；notFound不证明未发生。错库、旧修订、撤权、已回收对象或最终内容唯一键碰撞均拒绝，缺失外链仍可整理登记信息。人工无需harness，Agent另核原工作域信任、有效执行及库send/read/write。

库v10→v11的`0010_attachment_details`为全部现存附件（含回收对象）填`originalName`及初始`metadataRevision:1`，升级前保`before-migration-v10.sqlite`。显示名使用`name`，共同打开、文档解析、图片MIME及全文提取使用不可编辑的`originalName`；信息修订独立于材料版本，原引用／basis、路径及字节保持。移父同事务更新全文当前归组，在途发布核当前父项；旧阅读、笔记及分析保持形成时来源，新阅读记录在提交时取当前父项。永久清理删除新增请求可清理正文，保必要原请求核查；独立恢复保更正后材料但换库身份且不能认领旧回执。领域／RPC入口为`tests/kernel/library-attachment-details*.spec.ts`，双宿主固定产品入口为`tests/fixtures/library-attachment-details/playwright.config.ts`，结果及边界见[交付记录](../openspec/changes/archive/2026-11-07-edit-library-attachment-details/delivery.md)。

库提供手动和默认五分钟的可关闭自动备份，保留最近十份。新备份包含数据库快照引用的托管材料，清单列出未复制的外链依赖和缺失材料；旧备份仍标明仅题录数据库。恢复要求新的独立配置目录，可在副本核查来源、历史及原字节；副本使用新库身份、关闭写入/外发且不自动接续批次，当前库和备份后的成果保留。恢复配置可通过已有 `--data-dir` 入口独立检查。v1 题录库升级到 v2 前保存数据库副本，并撤销旧写入和外发授权；用户需重新确认扩大后的文件管理及材料外发能力。

附件详情的“阅读记录”只展开所选材料，用户可保存整份材料的文献笔记、更正说明、查看旧修订或移除记录；摘录与说明分别显示。列表和历史每页25条，草稿按配置、材料版本与记录保存；冲突保留说明，明确重读后核对再保存。创建回执未知时保留原身份及原提交输入，提供核查与按原输入重试，不因输入变化重复建项。材料失效时旧摘录仍可查，说明可更正，新建笔记需材料可读。笔记与历史保存在库 v3 数据库中，随现有备份恢复；v2升级前保存 `before-migration-v2.sqlite`，保留原库身份与授权。

共同客户端入口为 `library.status/grant/list/get/ingest/batch/batches/resume/update/collections/saveCollection/history/backup/backups/restore`、`library.importFiles/importProjectFiles/attachments/readAttachment/relocateAttachment/editAttachment/attachmentEditResult`、`library.pdfInfo/readPdfPage` 及 `library.readingRecords/readingRecord/readingHistory/saveReadingRecord/removeReadingRecord`。Agent 使用同一入口对应的工具，创建者取实际会话身份；文件摄取只接受当前授权项目路径，不开放任意本机路径或重定位工具。

附件“打开 PDF”进入共享 reader tab，可翻页、缩放、搜索和选择文字；选区按页进入记录草稿，明确保存后才显示持久高亮，书签和独立笔记沿同一面板。内核无需窗口即可取文：每次一页，默认16Ki字符、最多32Ki，可按 nextOffset 续取。材料解析在受管操作系统进程执行，串行、最多8项等待、自受理起30秒；超时及停机确认退出后释放容量。解析调用及带位置保存等待35秒，普通笔记沿原请求时限。无文字层不做OCR，加密材料不提供密码流程，原文件不写回。SDK、字体与许可见[第三方资源说明](third-party/pdf-reading.md)。

EPUB 2／3 重排版与单文件 HTML 快照复用 reader tab 和共同记录。`library.documentInfo` 分页读取章节，`library.readDocumentSection` 返回规范化正文及安全节点（默认16Ki／最多32Ki UTF-16单元，`textOnly` 可只取正文），`library.searchDocument` 每次至多扫描16章节并返回覆盖及继续位置，`library.readDocumentResource` 只读取本版本章节引用的栅格图片。位置使用 normalizationVersion=1、sectionId、start/end，不跨版本自动定位。HTML 只使用内嵌图片，EPUB 只使用容器内图片；不执行原始 HTML、脚本、外部实体或原书样式，不读取网页配套目录。固定版式、DRM 和在线获取未接入。依赖及许可见[文档解析说明](third-party/document-reading.md)；科研分析沿 P4c。

## 基本单 Agent harness

### 工作台上下文接入

认证 WebSocket 连接各自拥有当前快照，`workbench.context.publish` 只更新本连接；旧 revision 忽略，清空和断线释放快照。普通 `application.call` 和 CLI 不带窗口来源，不能通过业务参数指定来源连接。`session.send` 已将可信来源保存为消息的可选 `source`；重试保留原来源，重启后的旧关联不可重新激活。

资源视图通过 `workbench/context-contributions.tsx` 的 `useContextContribution()` 贡献纯数据，生命周期沿视图释放。例如已有合法资源 `ref/basis` 的领域组件可调用 `contributeSelection(viewId, { selections: [item] })`，卸载时调用 `contributeSelection(viewId)`；`item` 使用 protocol 的 `ContextItem`，资源、文字、归一化区域和有结构对象共用 `isContextItems`／`isWorkbenchContextSnapshot` 容量校验。只贡献自己已加载的对象，不扫描其他视图或全库。普通选择只发布实时线索，明确按钮才调用 `appendContextItem(item)` 加入共同草稿，不自行发送指令。

源码、PDF、EPUB／HTML、可视正文与轻量Markdown预览接入同一贡献端口。PDF的`text.location`复用同版本页／矩形，文档复用章节及规范化UTF-16位置；图片`region.target`指明整图，区域经旋转／缩放换回图像内容坐标。结构对象只采用当前真实编辑或预览结构，`object.contentState`标明尚未保存的内容。历史无位置／目标字段仍可读且不猜基准；嵌入排版PDF复用PdfReader，选区保留render身份及产物basis，消息历史可沿共同入口重开。共同阅读记录继续保存到library，不因附加选区创建记录或取得附件正文写入权。

各格式工具行的“批注”通过ArtifactAnnotation固定当次显式项，材料旁和共同检查器复用CommentEditor编辑同一comment；关闭保留，移除才删除。正文为空且有非空批注时，dock／overlay发送和Ctrl/Cmd+Enter沿business-session同一可靠发送实现，使用“请处理附加材料中的批注”正文及完整contextItems；无批注材料不单独触发执行。连接、项目信任、凭据、会话归档和待核查条件仍限制发送，迟到回执只清理未更正的原发送项。入口验收复用context-bridge、material-interactions及render-materials，受控模型仅替代外部HTTP响应。

M3定向入口为`tests/kernel/editor-runtime.spec.ts`、`editor.spec.ts`、`render-authorization.spec.ts`及双宿主`tests/ui/render-materials.spec.ts`。harness的`read_context_resource`可读实际base64字节，`read_context_document`通过原资源端口执行PDF／文档解析，前后复查执行与材料授权。诊断按outputId、生产jobId、产物basis、input及读取错误区分缺证据、淘汰、变化、跨项目与撤权；不要用当前稿件basis补旧产物。UI旧记录夹具仅删协议投影的可选依据，真实PDF生成、读取和SDK均未替换。

定向检查为`tests/kernel/image-selection.spec.ts`、`content-selection.spec.ts`、`public-contract-baseline.spec.ts`和`context-instructions.spec.ts`，真实双宿主闭环为`tests/ui/material-interactions.spec.ts`与原PDF／文档阅读用例。Markdown完整公式只附加一份TeX，部分公式选择以`partialFormula`拒绝整次附加；清空原生文字选择会清理实时贡献，已明确附加项及阅读记录草稿独立保留。`MaterialChangeView`复用文件历史和有界`lineDiff`，不从时间或路径推断执行者。写作PDF用例在`pdf-preview-diagnostics.json`保存工具可用性、稿件路径／basis、编译受理／状态／日志／产物读取和renderer错误，保留各阶段摘要及最近100条事件，不保存正文或产物base64；未复现旧CI失败不表示其根因已修复。实际结果和待输入边界见[材料交互交付记录](../openspec/changes/archive/2026-10-30-add-material-annotation-interactions/delivery.md)。

`WorkbenchSession` 的 `contextItems`、`appendContextItem`、`removeContextItem`、`updateContextComment` 供会话来源接入；dock／overlay 共用同一检查和批注入口。输入、材料、显式项和 pending 按工作台实例、配置、项目、会话保存；刷新沿窗口身份恢复，新窗口独立。旧草稿可明确复制到空目标，原值保留；迟到回执只移除原指令中未被继续修改的项。

Agent 的 `read_workbench_context` 工具按本次推进已注入的指令查询连接当前快照。两个窗口或窗口与 CLI 的指令同时参与时，返回 `ambiguous` 和当前 `instructionIds`，只接受明确指定且属于本推进的 ID；新推进不能引用旧推进的 ID。相同连接的多条指令共用当前快照，不自动选择最近窗口；无来源、断线、无快照及接收会话不匹配分别返回不可用原因。来源与显式项经模型前置 IPC 进入实际 worker 的结构化状态／checkpoint，持久来源不重建连接。

七域视图均复用这一贡献入口，以下是接入形状，不表示相应业务已经实现：

| 领域 | 选择／视图贡献 | Agent 取用与授权 |
| --- | --- | --- |
| 文献 | 当前题录以独立catalogSelection贡献实际库、查询范围、主选及最多100个唯一身份／观测修订；附件另用真实资源证据 | `read_workbench_context`经真实库核对存在／read/send并单列当前修订，题录正文另由库工具读取；模型排队后／最终准入及恢复继续核对原库身份与权限，16项显式材料／64KiB快照预算保持 |
| 项目 | 已登记文件及过程材料的 `ref/basis`，沿共同文件／资源 tab 打开 | 全局会话只读可信目标，保存成果使用所属项目执行 |
| 科研方法 | 节点材料及结果资源，Graph 等待仍由源码工厂声明 | `resume` 接收完整 InstructionContext；取材、创建及结果核查复用共同资源端口 |
| Agent | 委派输入只携带明确资源及原来源事实，不自报窗口身份 | 子执行沿所属身份和领域端口，当前快照不提供额外授权 |
| 科研计算 | 已生成日志／成果作为资源项；环境选择由所属模块提供 | 资源读取与受管程序准入各自核查，不从选区推导可执行程序 |
| 阅读交互 | 文字摘录保留 saved/draft 及原 basis；区域／对象使用规范化位置或明确 provider 语义 | 保存阅读记录走原领域，重新读取核对版本；精细命中依赖明确 provider，报告脚本沿受限报告承载 |
| Zotero 生态 | 只贡献已确认身份的题录、附件或导出结果，不猜 SQL／旧宿主对象映射 | 沿共同 broker 和所属授权；原包生产接线与生态身份映射另验 |

例如模型取得 `ambiguous` 后可查询 `read_workbench_context({ instructionId })`，其中身份必须来自本推进返回的引用；取得合法 `ref/basis` 后才调用 `read_context_resource({ ref, basis, encoding: 'utf8' })`。显式项保留用户原载荷，实际读取记录与它分开。完整组合入口为 `tests/kernel/workbench-integration.spec.ts` 和双宿主 `tests/ui/context-bridge.spec.ts`：前者使用真实认证连接、全局取材和固定图创建／结果查询，后者经现有 composer 附加库资源、发送后更换选择并刷新核对持久消息。本夹具验证上下文接线，生产科研 Graph 的实际注册及验收范围见“科研 Graph”一节。

普通 Agent 的大型 beforeModel 更新按实际编码字节分帧，消息及结构化上下文逐项进入当前 worker，完整响应成功后才交给 SDK 保存及消费。分帧用当次 token 绑定，失败后释放临时输入；单 run 的 100 条上限、未消费项原回执和 2 MiB 帧上限保持。beforeModel 的 30 秒期限覆盖真实资源授权及完整传递，超时仍保留待核查输入，不提交半份更新。容量与传递中断回归见 `context-instructions.spec.ts`，正常保存／确认故障仍沿 `harness-recovery.spec.ts`。

服务端保存完整 `contextItems`，原身份重试比较全部载荷，字段顺序不影响相等性；同身份修改摘录、批注、引用或选择内容会被拒绝，重试不替换原来源。SDK 内容适配集中在 harness，明确区分用户草稿摘录、所附摘录与整份材料引用，不把附加当作已实际读取。已使用的资源引用随会话保存，在恢复、模型排队前后及最终准入时复查当前读取／外发权限。历史摘录保留原 basis，版本核对发生在实际重新读取时，不因资源更新而抹去历史或永久阻塞会话。

`KernelApplication.contextResources` 默认绑定已有 `executionResources(context)` 与资源所有者授权。受理前沿私有宿主标记核对接收会话、资源身份及读取／外发权限，只提供描述检查；broker派生的editor上下文核对原受理身份，并使用宿主保留的原上下文复查接收者。活动执行才取得真实执行端口，不建立虚构 run，也不沿人工权限取材。`read_context_resource` 以明确的 `ref/basis` 复用共同资源读取，读取前后复查执行资格，取得的引用进入后续模型请求的授权检查。项目和库材料均已贯通；历史摘录与来源快照始终不构成授权凭证。

`selectedItems` 中的每个 ID 必须对应同一快照 `selections` 的 `itemId`，并逐项通过资源所有者检查。缺少可核对证据的裸 ID 仍报 `unavailable`，不猜对象或退回最近窗口。拒绝发送保留可编辑草稿，结果未知保留原 pending 身份。普通 Agent 的直接初始化仍拒绝非空 `instructions`，实际 Agent 指令沿模型前置端口注入；registered 图沿上文持久指令通道接入，三线最终组合验收继续沿本 change 的 4.5 推进。

项目资源的 `basis` 与目标只读使用同一包含 ctime 的读取版本，等长改写并恢复 mtime 仍使旧版本失效。底层 `files.readBytes` 保留原 `basis` 发布证据及跨移动读取契约，另以显式 `resourceBasis` 返回／核对强读取版本；资源适配器只用强版本，原产物回执保留证据种类。创建的首次读取版本保存在既有操作记录内，之后修改或删除材料不改变原创建回执，重新读取仍须核对版本及身份。

内核代码不会热替换。独立驻留实例在实现更新后需重启；调试内核需结束全部调试宿主，下一轮调试才加载新构建。工作台重连接回原实例。

在“模型设置”填写 MiniMax M Plan 中国区订阅 Key 即可；连接固定使用 `https://api.minimax.cn/anthropic`，不回退到其他接收方。当前模型目录由内核下发：`MiniMax-M3.1-Flash`、`MiniMax-M3.1-Flash-Preview`、`MiniMax-M3`、`MiniMax-M2.7`、`MiniMax-M2.7-highspeed`；出厂默认是正式版 `MiniMax-M3.1-Flash` 与 `medium` 推理强度。设置页保存应用默认，composer 保存会话覆盖或“跟随默认”；正式版与 Preview 的 Flash 发送 `output_config.effort`，可选 `low/medium/high/xhigh/max`。已保存的默认值、会话覆盖和原执行配置保持显式选择，不随出厂默认变化自动迁移；保留旧 ID 不保证供应商仍提供服务。目录外选择直接拒绝，不静默回退；每次新执行钉入并记录实际模型配置。也可在启动独立内核前注入 `MINIMAX_CN_API_KEY`；保存的凭据优先。环境变化需要重启内核才会继承，当前请求保留原凭据。不要将 Key 写入项目或命令参数。

模型出站请求没有统一的正文小字节上限；供应商 HTTP 限额、模型 token 窗口与输出预留分别适用。模型模块为正式 `MiniMax-M3.1-Flash` 与 `MiniMax-M3` 补齐1,000,000-token输入窗口和524,288-token最大输出元数据，SDK已有profile优先；实际每请求输出仍为16,384 tokens。deepagents沿默认85%估算输入量触发摘要、保留约10%的近期上下文，为当前输出留出空间；计量包含system、工具和历史，并非只数用户消息或JSON字节。没有可靠元数据的旧ID继续沿SDK默认机制，不推断其别名路由或窗口。估算及供应商溢出处理不等于精确tokenizer；核查版本、上游依据及验收网关历史限制见[请求大小调查](../.scratch/scholoom-foundations/research/harness-request-size-and-context-budgets.md)。

本机 `credentials/` 保存 AES-256-GCM 密文、独立主密钥与模型默认配置，POSIX 目录／文件权限为 0700／0600，Windows 使用当前用户 ACL。系统不回读 Key，不通过静态服务、项目工具或普通诊断暴露它。主密钥同机自动解锁，不能抵御同权限进程；凭据或默认配置损坏时保留现场，不自动覆盖。

模型设置中的“命名模型配置”在同一供应商内保存最多100项，列表每页25项。保存和移除按修订核对，冲突时保留编辑草稿；配置文件 `model-profiles.json` 位于私有凭据目录，损坏时保留原件。配置不含密钥。委派明确指定配置、角色默认配置、父执行实际配置按此顺序解析，显式缺失报错；受理后钉入身份、修订和实际模型，之后修改／删除配置不改变原执行。不同子模型与父执行共用32次根预算和原全局并发限制。

### 有界 Agent 委派

项目会话的父执行可用 `list_delegation_roles`、`delegate_agent`、`read_delegation`、`wait_delegation`、`cancel_delegation` 交接一个明确工作包。当前内置通用 `worker@1`，research 提供默认科研角色 `evidence-reviewer@1`：按实际来源及版本核查明确断言，区分支持、反证与缺证，只保存独立报告，工具范围不含原材料保存。科研指导以 research 源码为准，宿主可通过 `delegationRoles` 显式替换科研预设；通用 worker 保留。任务关联可选：父用`read_research_task`取得入口及依据，作为原ResourceEvidence交子；子只按受限资源权限保存，父读回成果、重读入口，再用`save_research_task`写入result及workItemId。关联冲突或取消保留成果与未完成关联，不自动建任务、不增加子任务／程序权限。子执行使用独立受管进程，只接收工作包和所选角色指导；自己的 scratch 位于 `.scholoom/harness/sessions/<sessionId>/delegations/<delegationId>/scratch`。不导入父历史或 checkpoint，也不允许递归委派。父退出收尾未完成的子，局部取消只作用于该子；有限等待到期不取消。macOS 仍沿 `managedExecution` 明确不可用。

内部 `harness.executionFacts({})` 由宿主 `KernelApplication.executionFacts(context)` 适配消费，只使用实际CallContext核对当前Agent的principal／project/session/run/instance及持久委派父子关系，不接受模型自报身份、不进入公共操作或模型工具。根返回无父委派，匹配的子返回delegationId及父run／instance，无法匹配的关系为unknown；instructionContext与tool始终明确unknown。已取消或退出／重启后的旧上下文返回unknown，不能用持久history重新授权；权限身份不匹配拒绝。项目M2在实际保存受理时取该快照，FileEdit权威仍由项目维护，当前本线不推断精确工具／指令作者。

材料以稳定 `ref/basis` 指定，输出为明确新路径或可修改资源；宿主落实父权限、角色、请求工具及领域授权的交集。实际成果仅取自领域保存／创建回执，子口述和 scratch 均不算成果。创建操作使用宿主生成且按委派隔离的领域身份。首次修改须精确匹配允许save输出的ref+basis，可读材料的其他版本不授予写权限。修改前持久保存写入意图，效果未核清时保持 `unknown`；先前成功回执不能掩盖后续未知修改。本委派已有保存回执时，后续修改须使用最近保存的 basis。重启只查询、核查原结果，不自动恢复或重放未知保存。

展开会话中的委派工具记录，可查看角色、实际模型、状态、障碍、未完成项和实际成果并取消；成果沿共同资源入口打开，保留输入草稿。公共 `delegation.get/list/cancel` 按父会话查询或取消，列表默认25／最多100；展开行按事件有界刷新，不把子日志或完整工作包放入 snapshot。诊断从 `delegationId`、父 run／instance、子 instance／实际 PID、`run_instances` 停止状态、`reads`、`creations`、`writes` 与 `artifacts` 核对受理、进程、工具效果及刷新失败。停止未知继续保护项目释放，不能凭根 PID 消失认定安全。定向入口为 `tests/kernel/agent-delegation.spec.ts`、`delegation-races.spec.ts`、`model-profiles.spec.ts`、`tests/ui/agent-delegation.spec.ts`；实际覆盖与待验平台见[本变更交付记录](../openspec/changes/archive/2026-10-30-add-bounded-agent-delegation/delivery.md)。

普通会话可直接聊天。项目以 `Project.trust` 的 `pending | trusted | restricted` 状态统一控制 Agent 对项目材料的读取、写入和模型外发；只有 `trusted` 项目允许这些操作。受限项目仍允许人工浏览和编辑。新建或显式添加时先询问信任、受限添加或取消；旧项目首次进入提示一次，之后受限项目普通重开不重复询问。设置中可授信或撤销信任；撤销阻止后续 Agent 操作，不取消在途调用、不回滚已保存内容，也不自动重启。新建会话、附加文件引用后发送，Agent 实际使用材料与成果来自工具记录。流式输出、追加指令的受理／消费、取消与继续均使用内核持久状态。关窗不取消工作；重启将未完成工作标为中断，用户明确继续后才核查 checkpoint 和当前文件。checkpoint 不可用时保留原记录，以新尝试接续；旧指令可由分页工具发现。

普通会话归固定 `application` 工作域，`read_work_domain` 返回宿主确认的项目／会话身份。全局会话的普通项目文件接口仍拒绝读取和写入；临时资料使用本会话的 `/large_tool_results/`，实际目录由 `sessionScratch()` 隔离，不能访问其他会话或应用配置。临时资料缺失按 `context_incomplete` 诊断接续，不代表领域成果丢失，也不能用临时文件证明成果已交付。全局会话没有通用 Shell 或任意代码入口。

内部 `ProjectTargetReadPort` 的 `project.readTarget` 独立于可写文件端口和产品协议，经真实 broker 注册供 harness 消费。Agent 的 `read_target_project` 先用 `list` 分页发现已登记文件，再按 `fileId` 和 `basis` 调用 `describe`、`readText` 或 `readBytes`；列表每页最多100条，正文／字节每片最多256KiB，文件最多128MiB。该入口只读已登记且可信的目标，不登记身份、不写缓存、不关联成果，不返回本机路径。尚未登记身份返回 `unavailable`，文件缺失返回 `notFound`，依据变化返回 `contentChanged`，权限失败返回 `permissionDenied`，旧执行实例返回 `instanceMismatch`。工具消息保留这些结构化错误，原成果不回滚。

来源工作域与目标只读范围分别绑定；异步嵌套只能收紧，目标读权限不能用于保存、回收、传输或程序执行。每次实际取用和交付重新核验项目信任、身份、路径及当前运行实例；模型准入在排队前后重新核验会话已使用目标的授权，接续继续执行这些检查。无 harness 的人工组合仍沿原文件接口；缺少实例提供者时目标执行端口明确不可用。独立验证入口为 `tests/kernel/target-reader.spec.ts`、`work-domains.spec.ts`，原项目保存、scratch 和会话回归沿既有内核测试。

工作台与 CLI 通过 `session.send` 推进，没有独立“继续”入口；旧公开恢复操作已删除。内部兼容接续及新一轮上下文导入使用上文私有 checkpoint 路径。运行记录由 harness 仓储维护；同步保存后经 IPC 幂等确认消费，保存失败、确认提交失败及确认回执丢失已有真实磁盘／子进程验证。完整领域迁包、执行桥协议收口和整合恢复范围以当前 change 的 tasks／delivery 为准。

新会话以首条受理指令生成短标题，可在会话行右键菜单重命名。左侧同时驻留最近项目与 application 会话，项目为一级、会话为二级；项目行只展开或折叠，会话列表按项目分别滚动加载。项目行的加号创建所属会话，菜单仅提供打开项目和确认从侧栏移除；顶部、折叠轨与空态不提供全局新建。名称始终取目录末级名，文件系统改名后重新添加仍保留项目身份及记录。选择会话同时切换所属项目。查找会话经顶部弹窗跨最近项目搜索，归档会话在设置页集中查看与恢复；筛选不切换接收者，当前会话独立读取。排队、运行或取消中的会话需等停止后归档；归档保留历史、成果、指令与草稿，禁止发送、继续及修改模型覆盖，恢复不自动执行。会话变化跨客户端更新列表，连续正文输出只刷新当前消息。文件 tab 按项目切换并恢复各自状态；共同文献库、设置与材料阅读器跨项目保留。

展开会话可阅读 Markdown、代码、表格和公式，复制原始正文或代码；状态和材料引用单独呈现。材料按已记录的稳定文件身份打开，历史无身份记录标明按历史路径打开；相对链接以项目根为基准，复用文件 tab 并保留草稿。消息图片不自动加载，外链只在明确点击后打开，HTML 不执行。消息及文件预览共用有界 Worker 调度，消息只解析可见正文。

输入器显示当前项目、模型、推理强度与项目信任状态。dock 显示最新工具真实状态；展开会话后，可展开每条工具记录查看输入、结果和截断提示，预览各最多 16,384 个 UTF-16 单元。工具失败与图是否结束分别显示；取消或重启遗留调用标为结果未知，不表示已有效果撤销。成果打开入口按执行标识归入结果消息，复用文件 tab，收起会话浮层并保留指令草稿；保存／登记通知及核查补齐动作位于状态栏详情。正文消息记录可选 runId，历史工具沿 tool.runId 关联；只投影已加载消息，缺少明确关联时不挂到其他回复。旧工具记录保留历史说明，不补造输入和结果。

项目的 `.scholoom/` 保存稳定身份、SQLite 事实、执行 checkpoint、有限文件历史及备份；正文以实际文件为准，目录移动后仍可打开。文件和目录的创建、重命名、回收与恢复经同一接口，稳定 fileId 跟随结构变化，历史路径保留；回收载荷保存在项目私有目录，恢复默认原路径，也允许另选路径，不覆盖已有内容；人工操作不依赖项目信任，Agent 结构操作要求 `trusted`。项目容器升到 v4 前保存 `before-migration-v4.sqlite`，旧项目转为 `pending` 并保留 `autoBackup`；恢复副本也为 `pending`。文件接口支持 UTF-8 文本，整份编辑上限 256 KiB；按文件串行核对整份读取依据，变化后重读，不自动合并。新建不覆盖已有文件，撤销保护后续内容。内部目录、凭据文件、越界路径和外部符号链接不在普通文件操作范围内。

文件 tab 使用 CodeMirror 6，提供保存、差异、重新读取及历史撤销；Markdown 的源码、预览与并排视图共享同一草稿，预览由 Worker 按 unified + GFM + KaTeX 渲染，不执行原始 HTML。项目内 PNG／JPEG／GIF／WebP 图片在 1 MiB 上限内按需读取，远程图片不自动请求；相对链接走文件入口，http(s)／mailto 链接仅在用户点击后打开（Electron 经窄宿主桥）。会话草稿、材料选择和文件草稿按数据配置与对象保存在本地浏览器存储；浏览器存储不可用时仅保留本次页面的内存草稿。重新读取保留未保存内容，用户核对差异后再保存。恢复副本中的内容可打开、复制，并通过普通编辑和保存取回到当前项目。

Markdown 与 QMD 预览、库笔记和分析正文以及展开态可见的完整 Agent 正文复用现有 Markdown Worker 与 Pele 1.13.0 图示模块；支持 fenced `mermaid` 和 QMD `{mermaid}` cell，图示在本地生成，不请求网络。消息渲染只处理已加载的可见消息；文件预览沿现有正文预览调度，不做逐图可见性调度。流式消息中的 Mermaid 围栏未闭合时仍显示源码；单图失败保留原文并提供源码复制，迟到消息结果不覆盖更新正文。SVG 在交给视图前清理活动内容与外链，并将 CSS 自定义属性具体化。折叠态 dock 仍显示纯文本尾部。正式 HTML 内嵌 SVG data；PDF 优先由可用的 `rsvg-convert` 保留矢量，缺少时以 `@resvg/resvg-wasm` 2.6.2 和 Noto Latin／SC 生成至多 300 dpi PNG；DOCX 始终同时携带 SVG 与 PNG。工具能力按当前环境报告，排版结果绑定输入 `basis`，失败或取消保留 `lastSuccess` 及其原依据。实现及验收状态见[Mermaid 图示变更](../openspec/changes/archive/2026-11-20-add-pele-mermaid-rendering/)。

备份默认五分钟检查内部与外部文件变化，保留最近十份，可关闭或手动触发；`autoBackup` 独立于项目信任并在容器迁移时保留。备份包含数据库副本、不超过 256 KiB 的文本、不超过 1 MiB 的光栅图片，以及项目私有回收目录中的载荷；不包含外部链接、其他二进制、超限文件或 checkpoint，缺项记录在私有清单中。回收载荷不完整时，恢复该回收项被拒绝并指向缺项清单，不报告完整恢复。文件与数据库不承诺全局瞬时一致。恢复目标必须是新的独立目录，保留当前项目；副本使用独立身份并处于 `pending`，需重新决定信任。

CLI 使用同一接口，例如：

```sh
pnpm kernel project-open --path /path/to/project
pnpm kernel project-grant --project PROJECT_ID --trust
pnpm kernel session-create --project PROJECT_ID
pnpm kernel send --project PROJECT_ID --session SESSION_ID --text '读取材料并保存分析'
pnpm kernel session --project PROJECT_ID --session SESSION_ID
pnpm kernel cancel --project PROJECT_ID --session SESSION_ID
```

请求受理立即返回指令／执行引用；回执丢失时保留原 `--instruction-id` 查询或补交。工作台刷新后会核对持久的待确认输入，未能确认时提供“按原身份补交”，保留当前草稿。缺失用量为未知；单次模型请求期限为600秒，与Anthropic SDK默认一致，由models同一常量约束SDK和完整响应正文；模型并发1，安全临时失败最多额外两次重试，不重放已输出的流或未知副作用。超时不自动重试，保留原成果和checkpoint供显式继续；SDK自身等待与取得准入后的正文期限不构成整项科研总期限。取消只确认本地调度与工具停止，不代表远端已停止计费。当前执行默认最多32次模型请求，触限保留成果并等待继续。

内置科研方法通过 `discover_research_methods` 发现摘要、`load_research_method` 按身份与版本读取正文。普通方法可直接使用；明确能力工具 `invoke_research_capability` 自动核对输入和项目 `trusted` 状态，复用同一模型额度与安全文件工具。首项 `scholoom.material-analysis`（`1.0.0`）接受 `materialPaths`（1–10 个项目文本）、`outputPath` 和 `goal`，例如要求“按材料分析方法读取 input.md，分析结果依据与限制并保存 analysis.md”。无需先创建研究任务。

工具详情返回稳定 `invocationId`、独立尝试、实际读取及保存文件、交付状态和缺项；`usable` 只表示本次报告实际保存、可读且输入已读取，科研充分性为 `notAssessed`。缺产物、失败或取消保留部分成果。明确重试前用 `read_research_attempts` 核查原记录，提供同一 `invocationId` 及原目标/输入；已有文件仍需读取后修改，不盲目重复未知效果。重启只将运行中尝试标为中断，不自动重跑。共同客户端的 `research.methods`、`research.method`、`research.attempts` 提供同一只读事实；尝试默认每页25、上限100条。

材料分析内容与来源位于 `packages/research/src/builtin/`，随科研包构建复制，仍使用内置 JSON 形式 YAML 声明及既有能力入口。科研业务 Graph 采用源码注册，节点指导及资源随整体实现版本维护；用户／项目自定义 Graph 后置。当前能力记录在项目数据库中，沿既有备份与独立副本恢复保存。

### 科研 Graph

新registered调用的原材料包含库附件、库笔记或库分析时，宿主在核验真实材料和授权时绑定`run.graph.libraryId`，随原指令、材料ref／basis及内部worker初始化保存；异步核验后和提交前再核同一库。启动选择、人工`research.requestGraph`和模型配置不能声明该字段。原指令补交只查询原受理，普通接续及原调用新尝试保留原库绑定；当前库不同则拒绝依赖该库的推进，显式新调用另行核验。按`harness.executions`的run／instruction查询跨重启读取原证明，不用当前库或会话题录上下文回填旧执行。旧历史缺字段仍保持其既有执行合同，不能因此宣称具有库成果接纳资格；没有库材料及普通会话不制造证明。这一绑定不增加库成果保存能力，也不改变图stateFormat或源分析包。

`scholoom.literature-analysis@1` 是单篇文献分析生产图，由宿主与 worker 同源注册。Agent 根据自然对话取得唯一原文 Evidence，配置已有项目成果目录 `outputDirectory`、`language`（默认 `zh-CN`）、`scoreOnly`（默认 false）及可选 `identifier`；目录需由已有文件操作创建。首批接受文本或PDF，不接受任务输入快照。完整模式生成 Digest、评分、参考文献、引文JSON／Markdown、匹配元数据及过程文件；仅评分模式只保存评分及过程。产物保存在项目，未替代库级分析记录。

独立宿主可选装 `@scholoom/research-workflows`。宿主向 `ResearchRuntime` 登记导出的 `literatureAnalysis`，并在宿主和实际 worker 两端将同一包版本的 `literatureAnalysisFactory` 交给 `ExecutionGraphs`。宿主经 broker 绑定可信人工入口、原库与项目、受管进程、模型发送授权及领域端口。图、原调用和评分角色沿同一契约，显式保存经 `research.acceptAnalysis` 查原库回执和项目采用。需要共用项目容器的宿主从 `@scholoom/projects/container` 取 `initializeProjectContainer`。单独管理文献或使用通用 harness 时可省去工作流包。[仓外宿主夹具和打包步骤](../tests/fixtures/standalone-research-workflow/README.md)

业务步骤由 TypeScript LangGraph 承载，语义节点复用共同模型配置、根预算及指令消费。确定性 Python 桥只调用固定源 runtime，不取得模型凭据；进程纳入共享准入、取消及停止确认。宿主配置目录的 `literature-runtime.json` 使用 `{ "python": "/absolute/path/to/prepared/python" }`，解释器需预先准备源运行依赖（Jinja2、jsonschema，PDF另需解析器）；未配置时明确不可用，不自动安装依赖。完整 Python 转换图及 CLI 另需应用 `pyproject.toml` 声明的 LangGraph 等依赖。

单篇原文快照最多8MiB、PDF最多100页；准备上下文及单次原生JSON输出最多1MiB，含原文双份视图，超过时明确停止，不能由原文件大小推断一定可分析。公开文件每项最多256KiB。过程目录及原操作回执留在项目私有目录；效果未知时只核查原身份，不自动重放。来源版本变化、删除或源校验失败保留现场，明确核查后用“继续核查：具体处理说明”接续。所有已返回成果角色都参与保存／关联／可读性检查。

`packages/research/workflows/literature-analysis-graph` 同时保留由项目 skill-to-graph 转换的独立 Python 应用，运行入口及源契约映射见其 README／CONTRACT。完整源快照保持不变，Biome 排除第三方内容，Python 缓存不入版本控制。独立 MiniMax 样本、失败与修正现场、内容审查及生产验证范围见[转换交付记录](../openspec/changes/archive/2026-11-04-convert-literature-analysis-to-graph/delivery.md)。定向验证设置 `SCHOOLOOM_LITERATURE_PYTHON` 后运行 `pnpm test:kernel tests/kernel/literature-runtime.spec.ts tests/kernel/literature-analysis.spec.ts`；双宿主静态产品夹具为 `tests/fixtures/literature-analysis/playwright.config.ts`。未设置解释器时相关实跑用例明确跳过。

普通会话的Agent使用 `discover_research_workflows`、`load_research_workflow` 和 `start_research_workflow`，根据对话组装预设流程输入；`read_research_workflow_calls`核查原工作。工具在harness meta保存稳定请求，当前Agent进程与子执行退出后宿主重新核查授权、材料版本与当前会话，再经内部`research.startGraph`交接。取消或当前工作已变化时不启动，未知状态保留原记录，不在重启或新指令时自动重放。派生指令由宿主标记`origin:'agent'`，界面不把它投影为用户输入。流程完成后的新对话不继承业务图checkpoint，仍从持久材料和真实会话承接。

完成分析后，用户明确要求入库时，普通Agent使用`accept_library_analysis`，人工RPC使用同源`research.acceptAnalysis`。公共输入为当前`projectId/sessionId`、原图`originSessionId/invocationId/runId`及`libraryId/requestId/analysisId/expectedRevision/purpose`；工具由宿主绑定当前项目／会话，不能提交正文或自报出处。当前授权与原图身份分别核查，允许同项目新会话采用旧图；只支持有原库绑定、实际模型、同run真实角色保存／关联和原内容依据的`scholoom.literature-analysis@1`，full七角色和score_only两角色分别核。固定@1源包提交及runner版本沿[源包说明](../packages/research/workflows/literature-analysis-graph/README.md)，缺证明明确拒绝，不运行新模型。purpose记录采用用途，不倒推原流程做过问题定向分析。research只冻结选择与发布尝试标记，库正文及回执仍归library；先查原请求及确切修订，prepared／未知不重放，恢复副本不认领。返回`library`和`adoption`两个独立结果；采用文件固定`research/analysis-adoptions/<requestId>.md`，只存库成果／修订、用途及原调用依据。文件冲突保留原内容，提交未知核原创建回执，不凭同文认领或另选路径。库成果已提交时可按原选择补采用文件，原项目分析文件后来移走不阻断库回执查回。人工保存位于分析成果区，先按原instruction精确核调用并冻结用途和请求；待处理索引有界保留，未知先查原结果，库提交与采用文件分别反馈。原会话归档后，同项目当前会话可核查并补原采用关系。文献详情按页发现、展开角色后从库重开，不依赖原项目产物继续存在。定向入口为`tests/kernel/analysis-acceptance.spec.ts`、`analysis-resources.spec.ts`和`tests/ui/library-analysis.spec.ts`；双宿主隔离配置为`tests/fixtures/library-analysis-product/playwright.config.ts`，外部模型可受控。

科研图通过 `research.graphs` 分页发现、`research.graph` 精确读取版本描述；`research.graphCalls` 按项目／会话及可选 invocationId 查询业务调用、真实执行与交付检查，默认每页25条、最多100条，响应最多512KiB。每项执行历史默认25条，`nextExecutionOffset` 可随指定调用的 `executionOffset` 继续读取。查询会按调用者当前资源权限核查材料与成果，保留实际依据和失败诊断，不启动执行或自动补关联；`usable` 不表示科研充分性已评估。恢复副本的旧资源引用保留原来源并提示核查，不自动访问原项目或重新开工。

人工产品请求通过唯一的 `research.requestGraph` 提交：`{projectId,sessionId,invocationId,instructionId,graphId,version,config,materials,text}`，返回 `{invocationId,instructionId,runId}`。仅接受宿主绑定的product/human身份；图、开放配置、会话、read/send权限及材料ref/basis均复核。相同输入补交复用受理，不同请求不能抢占现有等待；worker继续即时授权。最终受理检查在harness指令／run事务写入前同步执行，检查闭包不进入RPC载荷。内部 `research.startGraph` 仍仅供host/system，执行Agent工具没有人工启动操作。TaskRef/workItemId、任务entry basis和sourceLinkIds归项目服务端编排，确认后只交本操作的明确材料；任务详情及 process 导航沿同一项目端口，校准图只由测试静态注入。

宿主内部 `research.startGraph` 接受稳定 invocationId／instructionId、精确图版本、开放配置及 ResourceEvidence，复用 `harness.startGraph`；普通消息仍沿 `session.send` 接续，取消沿原会话入口。`harness.executions` 只供已登记内部宿主消费，按 runId、instructionId 或 originInstructionId 三种明确选择器之一查询同会话历史；按原指令查询同时返回所属原消息，核对未知回执。来源由宿主建立，普通接续继承，显式新启动另起来源，不能凭相同配置推断调用关系。科研记录不复制运行状态、进程或 checkpoint。固定校准图仅在 `tests/fixtures/research-graph-worker` 的科研目录及 worker 同源装配；`research-graphs.spec.ts` 验证其模块接线。

生产 `scholoom.project-literature-synthesis@1` 由 `apps/kernel/src/research-graphs/` 同源装配到宿主和 worker。配置为 `question`、可选 `constraints`、`reportTarget`／`processTarget`（`{kind:'create',path}` 或 `{kind:'update',resource:{ref,basis}}`）、可选 `prior`（最多10项当前项目 Evidence）及必填 `requireIndependentReview`，由 Agent 根据对话和实际材料组织。准备、取材、综合、自查、保存和交付由实际图承载。来源失败的续做沿原来源核查协议，其他可续问题使用“继续核查：具体决定”，含糊继续保持等待。要求独立复核而尚未完成时保持不完整。

`scholoom.project-literature-synthesis@2` 使用相同开放配置，增加综合前的证据审核；版本1及其已持久调用继续按原实现接续。Agent从自然对话选择新版本，用户从研究成果打开`evidence-review.html`，核对真实材料及已读片段、勾选纳入材料并填写说明，“保存选择并附加”后在共同输入框检查发送。单次审核1至15份候选，每份最多展示1024字符的实际已读片段；不代表全文覆盖。原报告Evidence、对象及当前来源核对通过后，图保存`evidence-selection.html`快照并继续原等待；空选／陈旧／未知对象保留等待及原候选。审核文件位于本调用独立的公开`research-review-*`目录，目录及文件创建沿原稳定操作记录，不覆盖其它调用。

审核后的用户文字及各附加项批注继续传给模型，旧摘录和对象语义不重新带入。版本2首次更新已有报告时暂停保存，保留原文件、人工内容和候选，提示另选新报告文件发起调用；本次调用新生成报告的后续修订沿原回执继续。版本1仍提供原有更新行为。

审核后的模型范围只包含选中材料及必要的当前成果；原用户要求和确认消息保持，旧模型／工具历史不继续携带排除证据。新增取材须再次审核；改变材料集合后必须重新保存报告。审核报告、选择快照、研究过程和综合报告全部参与角色交付核查。旧审核报告仍按其完整来源清单核权，排除材料不放宽旧版读取；来源删除／撤权不能用缓存替代。关闭报告或工作台、查询及重启不会消费等待，原版本草稿沿既有报告存储恢复。

审核路径的静态产品验收使用`SCHOOLOOM_UI_PORT=6347 node tests/fixtures/report-product/run.mjs <installed.json> synthesis`，沿已安装系统服务、生产ReportView及真实worker，只在外部模型HTTP使用受控响应。内核回归仍在`project-literature-synthesis.spec.ts`。调用／受理由`research.graphCalls`和原指令查询核对；执行／等待看当前`GraphProgress`及checkpoint绑定；保存看角色回执与`files.changes/edit`；报告载入／隔离／刷新看`resources.report`、`resources.reportGet`、视图错误和夹具的`ui-window-rpc`、`model-kernel-execution`证据。报告就绪、发送受理与综合完成分别诊断。

全文发现到审核综合及新会话接续的组合入口为 `SCHOOLOOM_UI_PORT=6381 node tests/fixtures/report-product/run.mjs <installed.json> search-synthesis`。它先启动受控模型内核，再打开静态 Browser／真实 Electron，复用实际系统报告安装；普通Agent从真实显式项取得原引用，综合@2实际读笔记与HTML，审核排除不同条件样本，新会话重读持久报告／过程并另存新目标。夹具保留有界 `reportEvents` 状态，区分报告打开、启动命令、数据交换及停止；不记录认证帧或完整报告载荷。报告服务失败不能用模拟报告或切@1计为通过，具体结果沿同一交付记录。

节点经源码选择的严格schema及SDK结果工具提交判断；普通文本无效时，原业务图在同职责内只纠正一次，并经正常beforeModel和完整指令消费确认，再次无效则等待。结果工具不注册领域写操作，截断输出不保存候选；SDK终结AI只给简短确认，完整调用及结果回执保留。机械结构化提交不证明研究判断正确，图内自查也不等同独立内容审阅。

新会话补材料由 Agent 读取原任务、报告和过程后建立新调用，明确 prior 和 update Evidence。报告与过程沿原 FileEdit 和所属 run 关联；任务导航需原任务输入快照或明确任务关联操作，自然对话启动不自动改写任务。原调用和历史依据保留。保存先落持久候选与原依据，再进入独立保存节点；回执丢失不能按当前内容认领成功或重写。诊断读取 `research.graphCalls`／当前 `GraphProgress`、所属文件历史及任务链接，分别核实际正文范围、角色保存、关联与当前版本。`tests/kernel/project-literature-synthesis.spec.ts` 覆盖实际图及恢复窗口，`tests/ui/project-literature-synthesis.spec.ts` 覆盖 Browser／Electron 自然对话、真实等待和新会话续做；外部受控 HTTP 的通过不表示真实科研质量已验收。

`pnpm test:kernel` 使用外部 HTTP 模型夹具，内部图、工具、文件和数据库均为真实实现。真实模型验收需显式运行 `SCHOOLOOM_LIVE_MODEL_TEST=1 pnpm test:kernel tests/kernel/minimax-live.spec.ts`，只使用隔离合成样本；默认测试不会使用真实 Key。该验证检查接线及可判定结果，不代表完整科研质量验收。

源码图可通过 `apps/kernel/src/research-graphs/role-save.ts` 的 `saveGraphRole(context, intent)` 保存项目成果。调用图先持久化候选和原创建身份或更新依据，再由自己的任务调用共同资源接口。图负责维护保存队列、核查未知效果和判断是否可交付。

已登记图使用内部 `resources.verifySave` 按原 FileEdit 及修改后依据核查本次执行的保存和关联，也可按原 operationId 读回持久创建回执。同一 run 在恢复后仍可核查。该查询只读取修改元数据与真实关联。图继续负责完整读回并核对冻结候选。声明 `artifactReconciliation: 'explicit'` 的图通过控制端 `artifacts.reconcile` 补齐原关联后继续。共同契约见[角色保存证明](../openspec/changes/verify-graph-role-save/specs/research-capabilities/spec.md)。

`scholoom.review-response-planning@1` 经共同注册从自然对话选择。Agent 绑定当前稿件、原始意见、语言候选和过程／报告目标，用户通过普通消息确认语言、完整覆盖和计划。批准只接受规划。新会话可将上一次可核实的过程文件作为 `prior`，同时把它及当前原始材料纳入受理材料，用新目标保存接续结果。旧操作效果不明时先沿原会话核查，处理完成后再继续。保存及关联核查沿 `resources.verifySave`；执行状态与成果读回经 `research.graphCalls` 区分。定向入口为 `tests/kernel/review-response-persistence.spec.ts`。

本机日常启动：

```sh
pnpm dev:browser --port 5173 --strictPort
```

在本项目 Orca 本地浏览器打开 `http://127.0.0.1:5173/`，交互演示打开 `http://127.0.0.1:5173/?scenario=ui-foundation`。用户直接操作页面，选中元素提交 Design Feedback；Agent 读取随消息附带的组件、selector、页面上下文和意见，修改共同源码，再在同一页面检查 HMR 和行为。操作细节或布局意见可以继续通过对话补充。Orca 是外部开发工具，产品内的科研 Agent 使用内置 harness。

Agent 使用 Orca browser skill，先列出当前项目的标签，核对 URL 与 `browserPageId`；后续命令显式指定 `--worktree path:<本项目绝对路径>` 和 `--page <browserPageId>`。采用 snapshot → interact → snapshot 循环，导航或状态变化后重新读取；PowerShell 中引用元素写成 `'@e7'`。截图必须实际查看，语义快照不能替代视觉验收；检查 console 和 network 的错误。HMR 检查记录刷新前后的草稿、选择、消息和页面加载时间，组件结构变化可能重置状态。

如果 CLI 无法新建本地标签，用户可手动打开上述链接，再列出标签并继续；桌面不在线或页面不可读时记录实际错误。已发送的结构化反馈可读取，独立轮询未发送注释尚未验证。Windows 路径实测见[验证记录](../.scratch/scholoom-foundations/research/orca-ui-windows-validation.md)。服务已有时先确认项目、端口和可达性，避免重复启动；仅停止本轮自行拥有的进程。

新增 UI 行为直接扩展 Workbench，样例只注入状态与回调，验收扩展 `tests/ui/workbench.spec.ts`。材料、消息和事件处理各保留一个来源；跨宿主差异留在薄入口或适配层。题录库沿共同模块继续接入附件，任务等其他 tab 内容按后续需求逐项接入。

模块独立开发时，可在既有 UI harness 中增加专用可视化夹具，接入真实被测模块和交互组件，并明确输入及依赖替身；夹具与整合验收的边界见 [deep module 与独立交付](../.scratch/scholoom-foundations/issues/14-agent-development-discipline.md#deep-module-与独立交付)。

跨主机访问可用 `--host 0.0.0.0` 打开界面或隔离样例；真实内核引导与连接仍限本机，不提供远程内核能力，也不向局域网页面交付凭据。默认只监听 `127.0.0.1`。

## 验证与目录包

已有依赖及生产产物齐备时，目录包可直接运行本地`electron-builder/out/cli/cli.js --dir --linux --publish never`，配置沿`apps/desktop/electron-builder.yml`，使用本机`electronDist`、`npmRebuild=false`和新的隔离输出；不能以`pnpm exec`触发隐式恢复依赖。缺项先核精确版本及既有授权，不以旧工作树dist或有偏差的安装树充当当前依据。`afterPack`负责固定RIS entry、原生监督、第三方说明及SDK嵌套资源。实际可执行文件名以生成目录为准。

`SCHOOLOOM_PACKAGED_DESKTOP=<实际包内可执行文件>`可让`tests/smoke/entrypoints.spec.ts`使用目录包检查真实Electron启动、preload及关窗／重连；测试工具及生命周期查询仍来自测试源码，此项不等同完整包内业务验收。独立Node24、Quarto/Pandoc和科研Python环境是包外前置，Python沿隔离配置`literature-runtime.json`指定。本机目录包补验的范围见[书目交付](../openspec/changes/archive/2026-11-05-add-library-citation-and-formats/delivery.md#主线目录包补验与来源说明修正2026-11-05)。固定 RIS writer 的随包源码与许可见[来源说明](../packages/editor/third-party/ris-writer/README.md)。

固定Linux包的一条完整full分析／入库／跨项目重开／RIS下载／内核重启读回路径已有独立审查后的[包内证据](../openspec/changes/archive/2026-11-05-add-library-citation-and-formats/delivery.md#包内完整产品路径及随包材料接收2026-11-06)，仅外部模型HTTP受控。后续补验已覆盖普通桌面入口两轮完整冷启动读回、合成v7→v8升级和备份独立恢复，命令及原始facts见[主工作区收尾](../openspec/changes/archive/2026-11-05-persist-library-analysis-results/delivery.md#主工作区收尾升级恢复与桌面冷启动2026-11-06)。冷启动复现应从stopped的新隔离profile经包内可执行文件自动引导内核，不先启动测试辅助内核；只停止本轮绑定的原实例。完整冷安装、其余角色UI、跨平台与许可充分性仍需各自验证。

首次准备 UI 测试运行时执行 `pnpm setup:ui`，安装锁定 Playwright 版本的 Chromium headless shell；Linux 可用 `pnpm setup:ui --with-deps` 安装系统依赖。

`pnpm check` 串联 lint、类型检查、构建、内核、smoke 和 UI 交互测试。单独运行测试前先执行 `pnpm build`。`pnpm test:kernel` 验证真实进程、并发启动/重启、配置隔离与别名、认证和协议、传输重连、调试所有权共享与回收、独立驻留及停机结果未知；受控代理只在传输边界丢失或延迟消息，业务请求仍到达真实服务。

`pnpm test:smoke` 启动构建后的应用，核对独立 Node CLI、真实工作台连接、生产样例隔离、sandbox preload、关窗续留和重开，以及宿主隐藏窗口；开发 smoke 运行实际 `dev:browser`／`dev:desktop` 命令，核对共享实例、退出顺序与最后退出后的回收。真实模型 UI 验收显式设置 `SCHOOLOOM_LIVE_MODEL_TEST=1`，只使用合成样本与环境中的模型凭据；默认回归不使用真实模型凭据，只在外部模型边界注入受控响应。Electron fixture 经原生窗口关闭与应用退出核对所拥有进程的退出，再明确停止测试内核。

`pnpm test:ui` 使用 `playwright.ui.config.ts`，同一场景分别驱动 Chromium 和真实 Electron。它覆盖真实连接、内核连接重连、草稿保护、停机与重试、崩溃后用户重试及既有样例行为；浏览器引导和静态凭据访问检查执行一次。`tests/ui/renderer-url.ts` 统一读取 `SCHOOLOOM_UI_PORT`（缺省 5174），供 webServer、baseURL、Electron renderer 和所有导航使用；端口占用即失败，不复用其他实例。并行运行分别指定不同端口，例如 5174 与 5175；输出位于各自的 `test-results/ui-<port>`，配置默认逐轮新建于 `test-results/ui-profile-*`。显式指定 `SCHOOLOOM_UI_DATA_DIR` 时，每轮须使用不同目录；项目、文献库和输出夹具也须按测试实例隔离。结束时关闭本轮应用与服务并确认内核退出，无法确认退出时保留配置供诊断。

`tests/smoke/development.spec.ts` 的 `two renderer instances` 场景复用上述端口来源，从指定端口及下一端口启动两个真实 Vite／内核实例；分别经 UI 创建项目和保存成果，以真实库 API 准备独立材料。它核对不同内核身份和地址、项目及库内容不串用，关闭一个实例后另一个仍可刷新并再次保存。该场景用两个独立浏览器上下文模拟并行开发实例；Electron／preload 的验证仍沿 UI 双宿主及入口 smoke，不操作另一个工作树。

UI 测试期间保持源码和共享包构建产物稳定；改动或重新构建会触发 Vite 热刷新，重置正在验收的组件状态。完成构建后再运行交互测试。

共享`tests/ui/fixture.ts`为每个Electron用例传入独立`--user-data-dir`，启动后核对`userData`、`sessionData`及默认会话`storagePath`均位于该用例输出目录，并保存`electron-profile`附件。内核目录仍由`SCHOOLOOM_UI_DATA_DIR`绑定；仅设置内核目录不能证明浏览器profile已隔离。新开工作台窗口沿同一自有应用的profile，关闭时只等待该应用及自有调试内核收尾。

原值恢复的可信测试进程由`tests/isolated-kernel.ts::startIsolatedKernel(directory, configuration)`提供：父进程先准备隔离库，每次经私有IPC显式注入现有IsolatedZotero，子进程调用真实serveKernel，父持有development owner。停止通过绑定原instanceId的客户端shutdown，等待自有子进程close，再用CLI status核对；不使用重新发现实例的CLI stop，未知时保留配置且不接管接替实例。`tests/kernel/isolated-kernel.spec.ts`只验配置门、身份和进程替换，不运行BBT；原包及GUI恢复由文献场景另验，不代表普通CLI配置持久恢复。

模型UI夹具`tests/model-kernel.ts::startModelKernel`保留可调用的异步stop，真实子进程经私有IPC启动serveKernel；停止绑定原实例并等自有child close。失败或停止时保存`model-kernel-execution`安全附件，按所属project／session／run／instance关联初始化、指令消费、模型准入和首输出；HTTP请求数没有观察者时为null，准入事件不等于已发送HTTP。`tests/ui/fixture.ts`的按需`uiRpc`观察真实uiPage的发送、回执和快照，场景在关闭内核前调用save，保存错误由fixture收尾报告。两端都明确数量／时间上限、丢弃及缺证，不能用早期queued快照推断永久阻塞或将内核PID当worker PID。

报告文件的`resources.report`及普通资源读取核对入口、依赖和声明来源；`ReportResources.freeze`保留同次核准的入口及依赖字节，不复制来源正文。`files.edit/history`核可信历史原Evidence／正文／位置，整组返回前重查全部来源；旧摘录按所指版本受理，不先依赖当前报告清单。公开`files.save`／`files.undo`核查旧报告声明来源，沿原保存临界区核对正文、路径与Evidence，并在发布前及实际写入后、结果返回前复核授权；写入后、返回前撤权时返回`outcomeUnknown`，不交付历史正文，保留已完成修改供核查，不重放或回滚。跨项目报告只读且所有依赖／来源必须在原目标，沿既有登记身份核查，不扩大目标范围；声明库或第三项目来源仍不可用。诊断入口为`report-production.spec.ts`、`report-resources.spec.ts`及`target-reader/target-races/delegated-reports.spec.ts`。

`tests/ui/report-isolation.spec.ts`是未采纳隔离候选的调查入口，仅在`SCHOOLOOM_REPORT_ISOLATION_PROBE=1`时运行。它记录实际HTTP／UDP、宿主访问、桥及CPU样本，包含已知STUN外发反例；用例通过表示调查可重复。正式活动报告使用下述受保护安装及独立执行链，隔离证据沿报告交付核对。

editor的`createReportDOM`接收同源有限帧，`createReportPresentation`在同一可信文档内处理原生输入、实际源确认和消费信用；普通Node的报告源入口由`packages/editor/build-reports.mjs`构建。这些Module的[双宿主结构／输入夹具](../tests/fixtures/report-dom/README.md)与[源程序／事件对照](../tests/fixtures/report-program/README.md)可独立运行，身份和权限替身、合成composition与真实系统部署分开记录。正式ReportView已接入共同ResourceView、源码编辑器、composer和原更新／草稿模块；通用Node跨账户系统链及双宿主产品主路径已有实际证据，局部夹具仍只证明各自范围。

内核的`ReportViews`通过`resources.reportOpen/Get/Exchange/Read/Stop`承接真实工作台连接，以同一ProcessAdmission及ReportControlClient执行；公共请求不能选程序、策略或系统路径。完整核查后的descriptor带`report:true`，内容标识与执行可用性分开；未配置服务时界面明确`unavailable`并保留源码入口及草稿。Read返回同次freeze的字节，原版本由实际文件历史核查，重复open每次重验授权。连接关闭请求原停止，C失联仍等待已受理读取再关闭领域仓储，未知容量不提前释放。入口为`tests/kernel/report-views.spec.ts`、`report-runtime.spec.ts`和双宿主`tests/ui/report-resources.spec.ts`；各自替身及未验证范围见报告delivery。

正常boot从已有私有`host-settings.json`读取可选`reports: { installationFile: "/受保护安装目录/installed.json" }`；沿原version／kernelDirectory／zotero字段，不覆盖已有配置。K只接受root保护的`scholoom-interactive-report@1`及`linux-x64-node-v1`登记和本机K账户绑定，控制socket由安装布局派生。配置有效安装后，Linux Browser与真实Electron可在共同资源tab使用活动HTML／JS报告；普通HTML阅读不执行脚本。报告选择经共同composer由用户确认发送，文件保存、来源授权和执行仍归原领域及harness管理。原fixed-native-t1和fixed-node-t1均是校准程序，不能填作通用报告运行端。实际安装及修复范围见报告delivery；系统部署授权有效，本机sudo认证由用户完成。

报告bootstrap会内嵌protocol的资源验证器；资源Schema扩展后，报告程序须按当前协议重新构建并更新实际安装，与K使用同一资源契约。排查“原报告在K可读、P启动后失败”时，核对实际安装的程序、构建输入与报告头中的来源类型；受保护安装及摘要通过仅说明原字节可信。报告更新沿既有停止与完整库存保护保留旧程序，更新后仍跑真实产品验收。

通用报告支持有界HTML／JS，不承诺完整Web平台兼容；依赖跨进程同步取消原生默认输入的脚本明确`unavailable`，保留已确认成果与未提交草稿。当前活动报告交付范围为Linux双宿主；macOS受管执行明确不可用，Windows后置。

报告start受理不代表数据通道已running；可信runtime沿原视图查询确认后才交换数据。提供者恢复时，未确认停止对象沿原屏障处理，已持久停止对象的OS后清理在有界串行队列推进。原凭据、系统单元和cgroup均核实已结清时，清理只读取状态。关闭仍等待队列完成后释放记录与写锁。内核冷启动的业务／执行及broker校验沿原schema按需编译并复用Ajv缓存，每次调用仍核参数和结果。

ReportView无页面草稿换版时只将当前有界browse交新版作为恢复候选，准确新版自身状态优先；连续换版不要求页面回发state。旧批注draft和共同显式项继续属于原版本，撤权或关闭清空本视图候选。真实系统IME及Orca／AT-SPI至production presentation的Linux双宿主限定验证见报告delivery；读屏采用原生HTML对照及真实语音模块，null音频、辅助功能开启方式和原轮失败分别记录。帧／ACK替身不算完整P或产品验收。

`node tests/fixtures/report-system-service/prepare.mjs --report`准备独立通用报告包，复用正式editor bootstrap与相同Node闭包，随包保留许可／来源；同包`install.mjs <bundle.json>`默认输出准确登记和系统动作计划，管理员追加`--apply`才安装并执行一次有界bootstrap验收。通用P最长8小时，固定校准仍20秒。安装验收用带显式`libraryId`来源的合成报告核对清单兼容性，30秒内主动停止并核持久回执和容量，成功写`bootstrap-passed.json`。具体策略、离线检查及边界见[安装夹具](../tests/fixtures/report-system-service/README.md)；启动验收不代替正式ReportView与完整I5。

正式产品验收入口为`node tests/fixtures/report-product/run.mjs <受保护通用安装的installed.json>`；使用正常boot、真实静态产品及C/M/P，两个宿主串行，模型仅在回环HTTP提供受控响应。文献对比、共同composer→普通worker保存、更新保护、准确原版重开及新会话接续沿同一用例；配置和输出均在独立cache，安装资格失败不回退到无隔离源程序。双宿主主路径及选择／容量组已实际通过，关窗接续等分组结果沿报告交付记录，入口见[夹具说明](../tests/fixtures/report-product/README.md)。产品机械链路、系统隔离、DOM／IME／读屏模块及目录包证据分别记录，受控模型不证明科研质量。

CSS与资源由`report-styles.ts`和`createReportStyleAssets`承接：成熟AST校验、同次冻结资源及有界Blob生命周期，源style/link保持惰性，有限html/head映射不能改变私有CSP或核心容器。这些Module已接正式ReportView及真实K/C/M的冻结资源路径；具体支持范围、许可和分次结果沿报告change的design／delivery，独立样式夹具不能代替完整产品验收。

报告内部控制接线入口为`apps/kernel/src/report-control.ts`及`report-service.ts`，K保留唯一进程准入及可信freeze，C持原provider／records／assets，M只接固定OS动作。Linux原生`report-channel`随platform构建，消费受保护Unix socket及账户凭据，按共同2MiB上限流式接帧；socket activation的监听端凭据按PID1核对。`report-channel.spec.ts`、`report-control.spec.ts`和`report-control-binding.spec.ts`验证真实socket／独立C进程、配置与帧、准备／停止／断线、尝试代次；同UID夹具及OS controller替身与实际跨账户系统证据分开，范围见报告delivery。

原v1用户scope与新v2 `linux-system-service-v1`记录严格分开，根和回执双向拒绝跨路线写入；新根显式provision，旧根不自动迁移。`isolated-report-system-records.spec.ts`验证真实文件／锁、系统记录绑定和缺M时的拒绝。系统helper通过`node packages/platform/build-report-system.mjs <含include/systemd的SDK根> <管理程序输出> [<系统launcher输出>]`独立构建，使用libsystemd；普通开发构建不自动获取SDK或启用服务。SDK及普通UID检查入口为`node --test tests/fixtures/report-system-native/check.mjs`，此前已通过的固定root采证／停止校准见[原夹具](../tests/fixtures/report-system-manager/README.md)，不重复运行原unknown实例。

完整C／M固定native正常路径及取消／K连接恢复的安装与验收见[系统服务接线](../tests/fixtures/report-system-service/README.md)。`check.mjs`只构建独立包并离线检查，具体包的`install.mjs`默认列计划，管理员`--apply`创建独立控制账户、受保护程序和四份固定服务配置，再降到K运行一次有界合成验收，不enable或自动重试。当前change的必要部署已获用户授权，本机sudo认证仍由用户完成。M保存原父范围后才启动服务；恢复携带已有scope，缺scope时只等原root父身份排空，不能采纳接替范围。完整排空凭据先持久，再清理原单元；同boot保留该凭据以便重连。原生flock由实际writer保留的FileHandle持有，短命辅助进程退出不会丢锁；root单元及OS元数据通过完整暂存、`RENAME_NOREPLACE`和目录sync发布，残留tmp不作凭据。真实跨账户的固定正常路径及pre-G代表恢复已通过；[Node／WorkerDOM运行校准](../tests/fixtures/report-node-runtime/README.md)独立核精确文件视图、管道、实际配额和syscall候选。通用安装、初始化恢复、网络拒绝、忙循环停止及恢复代表已取得实际K/C/M/P停止确认与零容量证据；正式ReportView及Linux双宿主产品主路径另有验收。准确分组结果、首次失败及未验收范围沿报告delivery，不从bootstrap或固定样本推断完整产品通过。

同一隔离配置会在多个 UI 用例间重启内核，已登记的测试项目随结果目录保留到该配置退役；删除目录前须先解除空闲项目登记，或确认整个配置及内核已结束。缺失的登记项目仍须按程序恢复规则保留未知占用，测试不能放宽此保护。项目名按用例及宿主区分，项目定位优先稳定身份。

真实开发命令及模型 UI 验收位于 `tests/smoke/development.spec.ts`：普通场景使用浏览器5315／Electron CDP 9315，live 场景使用5316／9316，Electron renderer 使用本轮服务的实际 URL。显式运行 `SCHOOLOOM_LIVE_MODEL_TEST=1 pnpm test:smoke tests/smoke/development.spec.ts --grep 'live MiniMax' --output test-results/development-live`；Key 仅经环境注入，不录 trace，保存合成成果作为验收附件。Linux 命令自动化使用 electron-vite 的 `NO_SANDBOX=1` 环境选项，与既有 Playwright Electron 启动设置一致；产品默认 sandbox 设置不变，本机通过不代表目标平台 OS sandbox 或分发包已验收。

无图形会话的 Linux 需要 Xvfb 和 Electron 所需动态库，使用 `xvfb-run -a pnpm check`。Smoke 检验工程入口，UI 测试检验共同界面行为；业务契约、科研效果、原生能力和插件支持仍须相应真实场景验收。

图形验收先用`xdpyinfo`核对当前DISPLAY；已有可用显示服务时可直接运行测试，只关闭本轮窗口，不停止共享显示服务。新建Xvfb须保留stderr并先验证显示连接。TMPDIR可将Node／Playwright工件迁到独立磁盘目录，但Xvfb锁文件仍写`/tmp`；配额导致锁写入或Electron启动失败属于环境准备失败，不记为业务回归。原失败与环境补验分别保留，不清理其他轮次的工件来掩盖失败。

验收和接续工件使用独立的持久目录：先设置指向该目录的`TMPDIR`，再生成配置、payload、项目、profile及结果；本机使用`/home/joshua/.cache`。静态构建UI的启动脚本、BBT原包和独立oracle也须位于持久目录，不能依赖前轮`/tmp`的内容。第十三轮保全入口及清单见[共同计划](../.scratch/domain-development/parallel-development-plan.md#第十三轮验收后的安排)；BBT通过`SCHOOLOOM_BBT_XPI`显式指定保全原包，oracle保留原输入及独立预期。历史记录中的旧路径仍表示当时证据，接续使用保全副本或固定来源重建。每轮重新预检DISPLAY，不假设共享显示在挂载迁移后仍可用；操作系统新建的临时锁和socket不属于可持久接续输入。

`pnpm package:dir` 构建并分别生成两个 Electron 目录包，输出到 `release/desktop` 和 `release/zotero-host`。桌面包包含内核、执行桥、原生依赖与 PDF WASM，仍要求本机 Node 24；不生成签名安装器或尚未实现的科研执行工具。`SCHOOLOOM_PACKAGED_DESKTOP=<实际桌面可执行文件>` 可让既有入口 smoke 启动该分发包；`SCHOOLOOM_PACKAGED_KERNEL=<解包的 @scholoom/kernel 目录> pnpm test:kernel tests/kernel/cli-runtime.spec.ts` 验证包内实际图、工具、持久化及 PDF 解析。本机目录包通过不替代目标平台签名、安装后及恢复验收。

GitHub Actions 三平台均运行静态检查、构建及目录打包。Linux／Windows 保留受管归属、完整内核与 UI 测试；macOS 运行真实不可用声明、零 worker 拒绝、人工文件／题录、双宿主降级与入口测试，不安装当前不可用的排版工具链。`platform-availability.spec.ts` 在 macOS 使用真实声明，在其他平台只替换能力边界；UI 的非 macOS 用例只替换状态响应，人工操作仍走真实内核。远端结果以实际 workflow 运行为准，降级通过不表示 macOS 全功能或三平台发布验收。

## 实施约定

新功能依项目默认 `scholoom-dev` schema 留下调查、契约、设计、任务和实际交付记录。结构调整以代码和真实运行结果为准，规格与决策解释保持一致。

拆分任务、安排整合和判断完成时，遵循[按实际使用路径开发与交付](../.scratch/scholoom-foundations/issues/14-agent-development-discipline.md#按实际使用路径开发与交付)；原型、基础设施和可用功能按各自目标记录实际验证结果。

模块交付的诊断入口与早期交互反馈沿[开发操作与 UI 调试](../.scratch/scholoom-foundations/issues/14-agent-development-discipline.md#开发操作与-ui-调试)及[人机分工](../.scratch/scholoom-foundations/issues/14-agent-development-discipline.md#人机分工与协作)；测试预期沿[独立验证依据](../.scratch/scholoom-foundations/issues/14-agent-development-discipline.md#e2e-与必要检查)。

设计模块、复用旧实现或重构前，按[架构优先的复用与必要重构](../.scratch/scholoom-foundations/issues/14-agent-development-discipline.md#架构优先的复用与必要重构)评估，并读取相邻的测试 oracle／TDD 与 deep module 约定。

assistant-ui 已用于工作台的消息和 Composer；数据库、LangGraph harness、代码编辑与 Markdown 预览已随项目文件工作台接入。内置材料分析沿共同能力模块执行；受管执行和插件在对应功能接入时安装并验证。范围明确后建立模块，避免提前加入空目录和假实现。
