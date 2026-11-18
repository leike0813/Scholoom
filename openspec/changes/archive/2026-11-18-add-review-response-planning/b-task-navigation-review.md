# B 3.2 任务导航／CAS独立审查

2026-11-09，C审查 Task `task_8eedcae5c0b9`／Dispatch `ctx_7bae7d7929d2`；被审B实施 Task `task_b6d75393ce2f`／Dispatch `ctx_9e2df513f9aa`。本报告只覆盖本轮3.2窄增量及直接调用路径，不签收B整个change，也不改变C的7/13进度。

## 固定范围与证据

固定HEAD为`62adea2d10c6eba10ebb24123248ea35fde4a01f`，目标树`/home/joshua/orca/workspaces/Scholoom/research-framing`。按本树code-review分别核Standards与Spec；WIP文件未提交，按派发要求比较B提供的本Task第一编辑前完整快照，而非把HEAD至今全部WIP混作本轮差异。遵守不再启动worker的限制，由C独立完成两轴核对。

B在`msg_c4b88926a483`确认源码／测试冻结，后续仅补change文档。证据根`/home/joshua/.cache/scholoom-b1-task-nav-Fc60WZ/`：`baseline.json`、`before/`、`source-increment.patch`、`increment-summary.json`及`final-source-manifest.json`。已重算起点两文件摘要并实际diff核对：graph新增1行，persistence测试新增203行，无删除。源码最后修改时间为06:08:03Z，测试为06:13:21Z；读取前后两文件及role-save／task-navigation／config／registry共6项均未变化，并与B冻结清单一致。C核对输出位于`/home/joshua/.cache/scholoom-c-review-b32-4bEBXm/`的`read-start.json`、`read-end.json`和`verified-source-diff.patch`。

规范依据为B树AGENTS、开发说明“文件研究任务”及其同源保存／任务状态约定；未发现额外CONTRIBUTING／CODING_STANDARDS文件。规格依据为B change的[spec](</home/joshua/orca/workspaces/Scholoom/research-framing/openspec/changes/add-manuscript-framing-plan/specs/manuscript-framing-plan/spec.md:150>)、[design](</home/joshua/orca/workspaces/Scholoom/research-framing/openspec/changes/add-manuscript-framing-plan/design.md:126>)及tasks 3.2；其中spec:154、161–164要求原TaskRef／历史快照／工作项／入口CAS，冲突或未知只核查补关系，保留文件与执行关联，不重新生成或自动完成任务。

## Standards

生产源码未发现新增规范缺陷或有依据的代码异味。唯一行为增量为[graph.ts:708](</home/joshua/orca/workspaces/Scholoom/research-framing/apps/kernel/src/research-graphs/manuscript-framing/graph.ts:708>)的`retry === 'deliver'`直接回原交付节点；复用原资源、保存与任务helper，没有第二状态权威、公共接口扩张或重复保存逻辑。新增测试经真实任务操作及本机受控模型运行，测试输入和故障注入边界明确；未修改源素材或许可，原zotero-agents固定版本仍为`460db6a7b457f4e7c002b5ff61ed766d80b284db`。

一处非阻塞记录精度问题已关闭：原[delivery.md:35](</home/joshua/orca/workspaces/Scholoom/research-framing/openspec/changes/add-manuscript-framing-plan/delivery.md:35>)把3条既存Biome警告统称非空断言，实际`biome-final.log`分别为non-null assertion、unused import和optional-chain，各1条。已回B，B在`msg_4b96ae60789b`确认仅修正文档；C已实际读回该行，分类与日志一致。退出0／零错误的结论不变；C未改B文件，不把既存lint警告列作本轮新增源码缺陷。

## Spec

本轮范围未发现确证行为缺陷。

| 契约／风险 | 核对路径与结果 |
| --- | --- |
| 明确核查后只补导航，不能重写过程或调用模型 | graph:649–660仍要求等待动作合法；新708分支仅在已记录retry=deliver时触发，跳过709的过期anchors及814的过程queue，直达822的原deliver。deliver只读来源／角色并调用任务helper，不调用语义节点或角色save。 |
| 当前来源与原三角色依据仍须核查 | graph:824–842先核实际正文读取，834对当前sources执行current；current:173–179经真实describe比ref／basis。835–842要求三个active角色各有editId、confirmed执行关联和按原Evidence的完整read；未以旧anchors或同文认领代替。执行资源Interface继续绑定可信context，源码[execution-resources.ts:29](</home/joshua/orca/workspaces/Scholoom/research-framing/apps/kernel/src/execution-resources.ts:29>)，没有借新分支扩大权限。 |
| 原TaskRef／workItem及历史快照保持 | graph:526–555按实际task-input读取并校验历史快照；[task-navigation.ts:34](</home/joshua/orca/workspaces/Scholoom/research-framing/apps/kernel/src/research-graphs/task-navigation.ts:34>)至75核snapshot、原入口、当前TaskRef／metadata.id及workItem。测试315–330独立核服务端生成快照中的原入口Evidence、正文、session／invocation／instruction及来源，438–447核任务改动后原快照仍为原字节。 |
| CAS冲突保护人工任务入口 | helper:90读当前入口，122–128只合并links并沿其basis保存，保留其他metadata及正文；测试351–358先真实人工tasks.save，再让原port按旧basis保存，产生真实CAS冲突。重开后403发送明确核查，408–420核三角色正文／FileEdit历史不变、人工注记及原来源链接保留，任务仍waiting。 |
| 已提交、回执未知不能重放 | 测试347–349先await原port.save提交，再抛outcomeUnknown；helper:97–121沿原fileId／角色／工作项／basis发现链接已具备即确认，不再保存。测试388–418核重开不多调模型，CAS仅补1次task save、已提交未知为0次，后者任务全文及历史不变；423–435核三成果每个恰有一个正确角色／workItem／basis导航。 |
| 机械可用与科研充分性、任务状态分开 | 测试376先核incomplete，452–455恢复后核usable／notAssessed；419核任务状态仍waiting。两个report映射result、process映射process，graph原三角色及其执行回执保持。 |

## 实跑证据与验证边界

只读核源码、快照、构建产物中的对应分支和已有日志，C没有运行B测试、模型、服务器或构建，也没有修改B及其测试数据。

- `red-cas.log`：旧实现真实CAS冲突、应用重开、明确核查后仍waiting，最终30秒轮询失败；`green-cas.log`：单行修复后CAS用例1 passed。
- `tasks-final.log`：最终两个参数化样本均通过，**2 passed（1.6m）**，名称分别是cas-conflict与committed-reply-lost。测试定义[manuscript-framing-persistence.spec.ts:307](</home/joshua/orca/workspaces/Scholoom/research-framing/tests/kernel/manuscript-framing-persistence.spec.ts:307>)至460与日志相符，C没有把阅读定义冒充自己实跑。
- `topology-build.json`／`.log`记录本树12包拓扑构建各exit0；`typecheck-final.log`为空诊断，`biome-final.log`为0错误／3既存警告，`architecture.log`为0 findings；OpenSpec strict为1通过／0失败。均为B已有证据，未借其他树dist或重复跑旧矩阵。

真实部分为KernelApplication、任务编排、TaskRef／workItemId、独立worker／IPC、领域存储、SQLite checkpoint、ProjectStore／FileEdit、原helper及执行关联。替身为合成Anthropic兼容本机HTTP模型和任务port.save两处有限故障包装；包装调用原save，未替换身份、CAS或存储。重开指同父测试进程close/new KernelApplication及真实存储／worker重建，不是OS断电实验。

本轮未新增动态撤权／源basis变化／角色改写／workItem删除的恢复注入；上述保护的本片结论来自静态调用路径保留，不能说这些动态边界已由两例实跑覆盖。3.1更广保存取消及4.x发现／双宿主／新会话／真实科研质量在本次范围外，不作为3.2缺陷，也未签收。无任务成功路径只引用原有证据，不称本轮重跑。

两轴结论：Standards遗留发现0（文档分类1项已纠正），Spec确证缺陷0；当前CAS及提交未知恢复两项证据支持本轮3.2有界交付。
