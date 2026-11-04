# 源契约映射

| 源义务与位置 | 执行者与输入 | 实现 | 验证 |
| --- | --- | --- | --- |
| SKILL 输入输出硬契约：四字段与原文唯一依据 | initialize／原 source_path | graph.initialize，Runtime.call(init_runtime) | 原文缺失、score_only、完整实跑 |
| SKILL 最小主路径：计划、Digest、评分、reference、citation | 图路由／源 next_action | StateGraph 独立阶段与条件边 | 调用追踪及源DB阶段回执 |
| source_and_plan：固化路径、语言、输出与来源 | Runtime／init 输出 | Runtime.inputs，initialize 接续核对 | 不同输入接续拒绝 |
| digest_generation：五槽位与分章节分析 | 模型／归一化原文与大纲 | persist_digest 局部指导 | 原文独立内容审阅与源校验 |
| paper_scoring：锁定表单与仅语义字段 | 模型／本次 prepare form 与原文 | 原 draft 路径提交，源锁定校验 | score_only、无效评分及正式修正 |
| reference_extraction：本地边界、原始标题与metadata证据 | 批次独立请求／原batch及语言 | BATCHES 分配与主图唯一正式提交 | stable keys／覆盖及批次输入核查 |
| citation_analysis：批次语义与全局summary分工 | 子请求处理本批；主请求处理全局 | 独立batch调用后主图汇总 | 实际citation产物与原文核对 |
| finalization_and_recovery：runtime独占DB和渲染 | 原脚本／正式payload | Runtime.call及result mirror | 源测试、实际文件与公开schema |
| SKILL 禁止自动问用户／按源失败与修正策略 | 独立源流程 | 错误返回并保留明示修正入口 | 失败和重新提交；产品引用异常在宿主处理 |
| skill-to-graph：Python及CLI共用入口与可搬移资源 | 应用目录部署 | make_graph／cli_graph／SOURCE | check_graph、两入口加载调用 |

源 SQLite 是独立转换应用的内部过程记录，生产文献与项目成果由 Scholoom 领域接口管理；实际产品接入单列任务，不宣称源数据库就是库知识系统。

源脚本仍由同一解释器执行。`source_cli.py` 仅将第三方 PDF 解析器的 stdout 诊断转到 stderr，保留源正式 JSON 输出通道，不改写源脚本及业务 payload。参考文献控制按提交结果返回的 next workset 推进，`requires_split_review` 优先于仍保留的 package_count；适配器的控制记录只保存源返回值，不成为新的业务权威。

本轮真实样本暴露了源作者候选的限制：部分候选漏姓或将多个作者保留为一个数组元素，源校验拒绝无损拆分该元素。模型仍须核对 source_text，候选不得作为独立证据；作者及标题质量须独立复核。模型的显式 reuse_prepared_authors 选择由 fill_reference_draft 映射到原 authors 数组；该框架字段不提交源 runtime。完整与 score_only 接续已有真实完成证据，用户已接受本次试跑效果。作者缺失、页码截断、评分适用性及公开引文字段丢失等独立审查事实继续保留，不能视为已修复，详见 OpenSpec delivery。
