# C1 来源与生产改编

本目录由 Scholoom 维护，供原生 TypeScript C1 节点按职责消费。独立C1 factory已实际消费稿件理解／原子化／工作板指导，经固定ResearchContent入口从本树构建资源读取；输入指导保留在固定资源集中。不提供完整Python保真转换，也不运行原数据库、server或round。

## 固定来源及授权

- ResearchSpec：`https://github.com/leike0813/ResearchSpec`，固定提交 `62e442d07acb078c91fabe7e8f96da8e13033e8e`，本次只读核对 HEAD 一致。
- revision-master：`https://github.com/leike0813/agent-skills`，提交 `13e69610f216f816f106d1a2a1672eedfa01ac9a`，子路径 `skills/revision-master`，快照 `snapshot-13e69610`。ResearchSpec 的 `vendor/revision-master/SOURCE.json` 是上游定位记录。
- 2026-11-09，用户对 literature-translator／revision-master 复制、改编、分发明确答复：“这两个技能都是我写的，当然可以”。本项目据作者直接授权使用；原话与真实派发记录见本 change 的 [proposal](../../../../openspec/changes/add-review-response-planning/proposal.md)。本轮第1组实施授权为 Task `task_55e4ebb660c6`／Dispatch `ctx_65fcb46f8625`。
- ResearchSpec 包元数据写 MIT，但 vendor SOURCE／audit 记录根及 per-skill 独立许可缺项，NOTICE 指向的 published LICENSE 在所核目录未找到。本文件不声称补获上游 MIT，不新增公开许可。保留源已有独立第三方权利说明；作者直接授权不覆盖第三方权利。本次选取下列作者 Procedure 与统计行为，未携带第三方库或模板。

## 实际选取及位置

以下路径均相对固定 ResearchSpec 根，行号针对上述提交；本目录文字是注明来源的生产改编，不以翻译规避来源。

| Scholoom 产物 | 直接资源来源 | 上游／提取资源关系 |
| --- | --- | --- |
| `intake.md` | `skills/capabilities/design-review-response-intake/SKILL.md:87–113` | authoring `procedures/review-response/intake.md`；RM-CAP-01 的提取链为 `authoring/revision-master/capabilities/stage-1-entry-and-bootstrap.md` ← vendor `references/stage-1-entry-and-bootstrap.md`。 |
| `manuscript-analysis.md` | `skills/capabilities/analysis-review-response-manuscript-analysis/SKILL.md:79–105` | authoring 同阶段 Procedure；RM-CAP-02 `stage-2-manuscript-analysis.md` ← vendor 同名 references。 |
| `comment-atomization.md` | `skills/capabilities/transform-review-response-comment-atomization/SKILL.md:82–109` | authoring 同阶段 Procedure；RM-CAP-03 `stage-3-comment-atomization.md` ← vendor 同名 references。 |
| `workboard-planning.md` | `skills/capabilities/design-review-response-workboard-planning/SKILL.md:82–105` | authoring 同阶段 Procedure；RM-CAP-04 `stage-4-workboard-planning.md` ← vendor 同名 references。 |
| `src/review-response-contracts.ts` 的线程／原子关系／工作板语义 | 上述 atomization 与 workboard Procedure 的字段及约束 | 原 schema／SQL 仅作对照，未复制；计划 JSON、单份关系表、Evidence 和决定快照属于 Scholoom 改编。 |
| `src/review-response-planning.ts` 的字符诊断 | atomization 包 `scripts/workspace_db.py:193–194,865–1031`，gate 脚本 `1472–1495` | RM-SCRIPT-04：`authoring/revision-master/scripts/workspace_db.py` ← vendor 同名脚本；五包该脚本同字节，未搬入 Python 运行代码。 |
| 阶段顺序及 C1 截止点 | `src/arsu-converter/workflow/graph-profiles/review-response.ts`，`review-response@0.1.0` | 保留 intake→analysis→atomization→coverage→workboard；strategy／round 留 C2。 |

authoring 发布资源声明由 `src/arsu-converter/authoring/revision-master-sources.ts` 维护；具体 RM 编号、路径与原文提取关系由 `authoring/revision-master/extraction-index.json` 记录。新编 workbench 脚本、HTML、本地化消息、Jinja 模板与 round 资源未选取，不统一冒称原 vendor 资源。源测试定义只作参照，本轮没有运行源测试／科研模型。

## 保留与有意差异

保留语言确认、实际稿件理解、原语言原线程、独立要求拆并、保守合并理由、双向关系、真实来源摘录、完整覆盖与工作板候选确认；不机械分句。统计保留整份来源 code point 分母（含空白）、raw-thread span 区间并集、duplicate_filtered 包含／排除两种数值、Python 两位小数偶数舍入、零分母及30／50分段。

30／50 在原脚本有硬／软 gate；本项目只输出诊断，推进取决于语义覆盖和真实用户决定。数据权威改为一份项目计划 JSON，报告派生；原稿／原意见归实际资源。原 SQL／冻结浏览器收据改为宿主核查的保存快照与消息依据，计划行不自证批准。源 `.tex` 入口扩为本项目可实际读的 UTF-8 文件，定位明确 code point 到 UTF-16 当次换算，不跨 basis 重绑。

结构／映射／计划的确定性核查归领域模块；本项目可选constraints是原生用户约束事实，绑定实际指令及来源范围，不新增源SQL状态机。可选scope区分映射和仅计划约束，未标注时按映射核查。独立图已承接语言／覆盖／计划等待和候选保存；保存恢复、新调用材料接续和产品接线仍后置。测试输入完全自制，不是源样本或用户真实数据。

2026-11-09任务3.1增量：消费上表同一workboard Procedure；只补本项目节点输出范围、保留未受影响项和真实用户约束规则，不新增上游字节快照／运行代码，也不改变固定来源及作者授权。TS图只允许工作板节点输出workboard／blockers／nextActions，真实批准仍由宿主消息和保存依据核查；计划接受不执行strategy／round或C2。

共同保存代码直接同步本项目F工作树 `apps/kernel/src/research-graphs/role-save.ts`（`research-workflow-foundation`），本轮冻结且cmp逐字节一致，C未改编该实现。该接口沿本项目原资源契约，具体角色、候选及等待由C图负责；它与上述ResearchSpec来源、许可和生产改编分开记录。
