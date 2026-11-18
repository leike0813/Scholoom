# C：外部评审修订与回复

规划日期：2026-11-08。路线 C；共同代码基线 `dev@62adea2d10c6eba10ebb24123248ea35fde4a01f`。
状态：2026-11-09 作者已直接授权 revision-master 复制／改编／分发，L1 已关闭；依赖已由协调者按现有锁文件安装。C1 [add-review-response-planning](../../openspec/changes/add-review-response-planning/proposal.md) 已进入分片实施，实际进度和验证由同change的tasks／delivery维护。本次仅工作板及真实计划接受等待，保存恢复、材料接续与产品接线后续；不执行C2/C3。未安装新依赖、修改锁、复制源运行代码、使用真实科研模型／用户数据、启动开发服务器或执行Git写操作。
共同安排见[主工作区并行计划](/home/joshua/Workspace/Code/JavaScript/Scholoom/.scratch/domain-development/parallel-development-plan.md)。本文件列实施切片及验收范围，不记录执行进度；正式启动后由各 change 的 tasks／delivery 承接。

## 已核依据与当前能力

- 源 `ResearchSpec@62e442d0`，工作树干净。五个主要包位于 `skills/capabilities/`：design-review-response-intake、analysis-review-response-manuscript-analysis、transform-review-response-comment-atomization、design-review-response-workboard-planning、generation-review-response-round。
- [意见原子化](/home/joshua/Workspace/Code/JavaScript/ResearchSpec/skills/capabilities/transform-review-response-comment-atomization/SKILL.md)保留原线程与原语言摘录，保守拆分合并，核对覆盖并等待确认。
- [修订轮次](/home/joshua/Workspace/Code/JavaScript/ResearchSpec/skills/capabilities/generation-review-response-round/SKILL.md)先确认逐项策略，再形成稿件／回复候选，记录真实修改，按原线程生成回复和导出。源图 continuation 由外层 profile 掌握。
- [源 profile](/home/joshua/Workspace/Code/JavaScript/ResearchSpec/src/arsu-converter/workflow/graph-profiles/review-response.ts)明确 intake→analysis→atomization→coverage→workboard→strategy→round 与轮次核查。
- 五包只读 inspect 均通过；源 tests/revision-master-* 和 review-response.test.ts 已阅读相关定义但未运行。已核 dogfooding 评估因缺 LaTeX 主稿、替代路线而 invalid；其他会话未逐一签收，不能当完整成功 oracle，具体证据见 C1 investigation。
- 包声明 MIT；[来源记录](/home/joshua/Workspace/Code/JavaScript/ResearchSpec/vendor/revision-master/SOURCE.json)及 audit 的缺许可文件事实保留。2026-11-09 用户以作者身份明确“这两个技能都是我写的，当然可以”，本项目复制／改编／分发依据已闭合；不伪造上游 MIT 或新公开许可，具体子资源沿 C1 investigation 来源链。
- Scholoom 已有[文件任务](../../openspec/specs/research-tasks/spec.md)、[共同资源](../../openspec/specs/workbench-resources/spec.md)、[交互报告](../../openspec/specs/interactive-research-reports/spec.md)、编辑及修改记录。业务处理沿这些权威。

## 本阶段交付与边界

主交付是一轮实际“原稿＋外部意见→覆盖确认→修订计划→正文实际修改→逐条回复与核验”，不是只生成回复信。
可从用户已有稿件进入，与 B 的章节写作无硬依赖。第一片先交付完整的意见整理及修订计划，第二片完成修订和回复，第三片补交互及新会话续做。
保留原意见与原摘录。意见处理进展、实际文件修改、执行状态和交付完成分别表达。不承诺跨版本自动定位，不把阅读页面或意见勾选视为授权。

## 有序实施切片

| 顺序 | 建议 change | 独立结果 | 前置 |
| --- | --- | --- | --- |
| C1 | `add-review-response-planning` | 原意见线程、原子意见、覆盖确认、证据缺口及修订计划 | 作者授权已闭合；F helper 同步及登记；已有项目文件 |
| C2 | `add-review-response-revision-round` | 一轮获授权正文修订、修改依据、回复信及逐条对应核查 | C1；现有条件保存、文件修改记录和受管渲染 |
| C3 | `connect-review-response-workbench` | 原生报告中处理意见／策略／修订结果，关闭后重开及新会话接续 | C1/C2 的真实记录；F 交互与恢复接缝 |

C1/C2 先以自然对话实现真实等待；C3 提供完整交互，不以未完成 GUI 阻止领域独立验收，也不把对话交付当完整界面交付。
未来独立学术审阅可成为外部意见的另一来源，本阶段不需先迁 ARS 审稿器。

## 必须先闭合的契约

1. **对象与权威。** 原意见、原稿、工作稿与补充材料为项目文件引用；原子意见及处理计划以可读项目材料承载。若需结构化侧车，它必须有唯一权威及并发规则，不能同时维护源 SQLite 和项目正文两份事实。
2. **确认范围。** 源有覆盖、工作板、逐条策略及轮次 gate。C1 design 列出每个确认点的输入、绑定材料、失效条件和本项目行为，区分保真验证与原生改编。
3. **源阈值。** 原子化源含 30%／50% 字符覆盖阈值；保真转换保留，产品语义覆盖要求不能仅由字符比例替代。是否保留数值必须在差异表说明，不能机械成为全项目门禁。
4. **修改依据。** 当次摘录和已读 basis 可用于核查；内容变化先重读，不构建长期段落身份或自动位置重绑。
5. **回复依据。** 已写回复、已完成修改、补充验证和 response-only 决定分别核对。未实际运行实验不得在回复中称已验证。
6. **轮次接续。** 当前线程与轮次存于工作材料，graph checkpoint 负责执行控制；新会话以材料及已保存操作事实续做，不重放旧未知动作。

## C1 任务序列

1. 固定五包及 profile 的版本、许可、模板／脚本依赖，核对重复的 workspace_db 与 gate/render 脚本是否同源；不分别迁入五套业务数据库。
2. 对完整源包做 skill-to-graph 输入与契约调查。需要保真参照时使用独立转换目录；多包依赖逐项列出，工具不会递归转换整个 profile。
3. 定义意见线程→原子意见→处理计划的有界输入输出，保留原语言摘录、来源与合并理由。
4. 先读稿件结构，再由模型判断意见拆分和相关段落；脚本只验证结构、映射及实际材料，不用机械分句替代语义。
5. 保存覆盖结果并请求真实确认，未确认不进入依赖策略。局部缺证只阻塞相关意见，整体结构缺失另行表达。
6. 保存计划、所需证据、依赖和下一步；用户可用它继续普通研究，不要求立即启动 C2。

## C2 任务序列

1. 读取已确认计划和当前稿件；冻结本次选择的输入依据，不冻结用户整个项目。
2. 为每项意见确定处理策略、证据需要和修改目标；根据已定确认契约继续，涉及主要主张／结论变化时请求必要决定。
3. 通过共同文件编辑提交实际修改；操作回执未知时保留候选及原请求，先核查，不重新写稿。
4. 记录意见→处理理由→证据→实际修改回执关系；用真保存与读回支持完成声明，不凭模型说“已修改”。
5. 生成按原线程组织的回复；每条说明对应修改／实际验证，或有明确依据的 response-only／未处理结果。
6. 核查正文与回复一致，必要渲染沿现有排版；导出格式以确认的交付目标为准，不承诺所有文稿格式无损转换。

## C3 与交互

- 复用既有报告系统呈现覆盖表、意见处理状态、策略、修改前后摘录及回复，不整体运行旧 loopback server 或复制第二套 workbench。
- 页面只提交有界候选动作；宿主再次核查项目、材料版本、动作身份和当前授权。
- 页面刷新、旧版本提交、重复点击、已关闭会话和结果未知分别有可诊断状态；阅览不意味着确认。
- 无工作台时必要等待可持续；新工作台重开读取持久材料及当前执行事实。新会话续做重新核查来源与未完成项。
- 固定源版本上的摘录可以展示；旧位置不能直接用于新版稿件。

## 所有权与跨线接口

- 独占目录：`packages/research/workflows/review-response/`、`packages/research/src/review-response-{contracts,planning}.ts`、`apps/kernel/src/research-graphs/review-response/` 及对应 kernel／UI 夹具；最小包导出由 C 更新，共享登记／文档由 F 顺序协调。首份分发写集以 C1 design／tasks 第1组为准。
- C 拥有意见、策略、轮次、回复对应关系的业务 schema 与规则；F 只维护公共传输、执行与报告承载，不拥有审稿语义。
- B／用户已有稿件提供普通资源；D 返回审阅意见和核验，不直接修改 C 当前稿件。C 的执行者统一应用获授权修改。
- 同 F 顺序接入 protocol、Graph 注册、kernel 装配、共享报告入口。需要 project／editor 修改时由本线提出窄变更及受影响调用方。
- UI 设计在对应 `docs/ui-design/` 分节先落定；普通 UI 不展示内部 ID、回执 JSON 或调试结构。
- 规划来源与效果写各自 change，不新增跨会话任务数据库或自动重试队列。

## 验收矩阵

| 场景 | 可观察结果 |
| --- | --- |
| 同一意见含两个独立要求；两位审稿人部分重叠 | 分拆／合并有理由，所有原线程仍可追溯，无丢失或错误合并 |
| 意见引用不存在的实验／需要新数据 | 保留缺证和未完成项，不生成假实验结果或完成回复 |
| 只需解释的意见 | 明确 response-only 理由，不伪造正文改动 |
| 并发人工改稿 | 重读当前 basis，保护用户文本；旧候选不能强行应用 |
| 意见已处理但稿件保存／关联未知 | 状态如实分开，按原操作核查，不以旧成功回执顶替 |
| 用户修改策略或拒绝某项 | 仅重新核受影响内容，不整轮无条件重跑 |
| 浏览器旧确认／重复提交 | 过期输入不生效，已确认动作不重复产生效果 |
| 关闭原会话后继续 | 从实际稿件、计划、回复与未完成项继续，不依赖原 transcript |

复用 resource-creation、registered-graph、report-connected、report-lifecycle、file 编辑相关测试；新增仅覆盖意见关系、实际修改和关键异常。
C 负责整合“已有稿件＋意见→修订→回复→新会话续做”；产品内部接线真实，外部模型可替身。最终科研验收用真实模型，独立对照原意见、原稿、修订稿及回复，不以模板字段齐全签收。

## 当前停止点

C1 调查事实及准确阻塞见 [investigation](../../openspec/changes/add-review-response-planning/investigation.md)，权威、确认、阈值改编、文件范围及 F 接缝见 [design](../../openspec/changes/add-review-response-planning/design.md)，稳定行为见 [delta spec](../../openspec/changes/add-review-response-planning/specs/review-response-planning/spec.md)。原意见、原子映射、覆盖与计划采用单份项目材料权威；生产阈值是诊断，不能替代语义覆盖与真实确认。

L1 已由作者直接授权关闭；原始来源文件、固定提交和子资源证据仍保留，实际迁入时逐项登记。五包 inspect 通过和历史 dogfooding 会话发生均不等于目标流程成功。

本次边界复核与 [自制输入及验收设计](../../openspec/changes/add-review-response-planning/fixtures/acceptance.md)沿同一change；F共享需求仅为同步真实saveGraphRole并顺序协调同源登记／文档，不新增protocol schema／公共审批接口。F源码已读取，本树尚无helper，不称已接入；领域首片无此前置。

实施顺序与完成依据见同一change [tasks](../../openspec/changes/add-review-response-planning/tasks.md)：首份分发仅来源清单及领域独立成果，再做输入／覆盖等待、计划接受及恢复，最后F同源接入与C产品路径验收。当前业务实现未开始、不创建delivery；结构ready不代表真实接线、科研效果或双宿主已通过，C2/C3不展开。

