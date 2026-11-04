# 文献与知识维护 Specification

初设参考；适用方式见 [总入口](README.md)。

## Purpose

定义文献从发现、收录到阅读、分析和持续综合的渐进可用行为，使人和 Agent 共用同一材料及研究成果，能够识别实际覆盖、来源版本和更新限制，并在部分失败时继续利用已有内容。

依据：[文献 PRD](../prd/literature.md)、[文献管理 #32](../../.scratch/scholoom-foundations/issues/32-literature-management-behavior.md#answer)、[分层知识 #33](../../.scratch/scholoom-foundations/issues/33-layered-literature-knowledge.md#answer)、[维护 #34](../../.scratch/scholoom-foundations/issues/34-analysis-synthesis-maintenance.md#answer)、[定位范围 #44](../../.scratch/scholoom-foundations/issues/44-defer-continuous-precise-source-location.md#answer)。

## Requirements

### Requirement: L-01 多入口摄取与渐进可用

本地题录的手动/CSL JSON 批次、逐项结果及接续已转入[题录库规格](../../openspec/specs/literature-catalog/spec.md)；本地文件、托管/外链和引用读取见[附件规格](../../openspec/specs/literature-attachments/spec.md)。在线入口、Connector 和迁入继续沿本节未实现范围推进。

系统 SHALL 支持 Agent 在线检索、自有 Connector、标识符添加、文件及标准题录导入、既有库迁入和手动管理，保留来源与实际查询覆盖。摄取 SHALL 分别表达题录收录、全文地址、附件取得和分析状态；长批次返回可查询的执行引用并逐项提供结果，不要求调用方保持原请求等待全部完成。

#### Scenario: 批量摄取时部分附件下载失败
- **WHEN** 多篇文献的题录已收录，仅部分附件取得成功
- **THEN** 题录可查询整理，成功附件可阅读；逐项说明缺失和失败，允许补取，不等待整批分析完成

#### Scenario: 来源查询未完成
- **WHEN** 某一在线来源不可用而其他来源返回候选
- **THEN** 保留可用候选及来源，说明实际覆盖和失败，不宣称检索完整

首批在线来源范围见文献 PRD；网页搜索供应商和各来源的真实可用程度仍需实施调查。

### Requirement: L-02 身份、分组与删除保护

题录稳定身份、明确版本的去重/冲突、版本关联、集合标签及回收删除事实见[题录库规格](../../openspec/specs/literature-catalog/spec.md)，附件回收、恢复及外链保护见[附件规格](../../openspec/specs/literature-attachments/spec.md)，实现范围见[交付记录](../../openspec/changes/archive/2026-11-04-add-library-trash-and-recovery/delivery.md)。疑似重复 SHALL 交由人或获授权 Agent 判断合并。

既有条目集合成员与标签的原子更正、撤销重做及独立恢复语义已转入[题录库规格](../../openspec/specs/literature-catalog/spec.md#requirement-有界原子组织更正)。

#### Scenario: 预印本与正式版同时存在
- **WHEN** 收录已知预印本对应的正式发表版
- **THEN** 保留版本差异并关联来源，不把二者当成完全相同材料覆盖

### Requirement: L-03 人与 Agent 共享阅读成果

PDF 阅读、无窗口取文、共同书签／高亮／笔记及可信作者见[正式阅读规格](../../openspec/specs/literature-reading/spec.md)；原字节读取见[附件规格](../../openspec/specs/literature-attachments/spec.md)。EPUB 2／3 重排版及单文件 HTML 快照的章节、搜索、选区和文本位置沿[正式阅读规格](../../openspec/specs/literature-reading/spec.md)；GUI 与 Agent 复用共同记录和材料版本，原文摘录、批注作者及解释分别呈现。在线获取、配套资源目录、固定版式及受保护材料继续沿对应未实施范围推进。

#### Scenario: 阅读器关闭后继续分析批注
- **WHEN** Agent 读取用户保存的文献批注
- **THEN** 可获得批注内容、作者、摘录及来源关系，不要求打开人类阅读器

### Requirement: L-04 材料位置失效时保留依据

PDF 记录失效、版本隔离及独立恢复见[正式阅读规格](../../openspec/specs/literature-reading/spec.md#requirement-版本失效与独立恢复)。其他格式和证据引用 SHALL 沿同一原则保留原摘录及材料版本，旧位置不重绑新版；重新核查时建立新记录。关键证据及重要交付的材料留存沿[数据规格 D-01](data.md#requirement-d-01-权威归属与稳定身份)。

#### Scenario: PDF 换为最终发表版
- **WHEN** 旧批注所依赖的 PDF 与当前附件版本不同
- **THEN** 显示版本差异，保留原摘录；可读则查看旧版，缺失则明确不能定位，不把旧批注呈现为已核对新版

#### Scenario: 用户重新核查新版
- **WHEN** 用户在新版本找到相关内容并重新作出判断
- **THEN** 保存指向新版本的新记录，旧记录及其原始依据保持可辨

### Requirement: L-05 分层取用与分析产物

系统 SHALL 提供题录／元数据、Digest 和原文三层取用，并支持 Digest、参考文献提取、引用分析与文献评价。分析 SHALL 区分作者主张、分析者解释、材料限制与依据；基础理解随来源保存，定向分析按研究语境归属。不同方法、用途或观点可并存，不因生成时间较晚就覆盖旧分析。

#### Scenario: 只有题录与摘要
- **WHEN** 文献原文尚不可读取
- **THEN** 可使用题录和摘要，说明不能据此完成的分析维度，不把摘要分析报告为全文分析

### Requirement: L-06 有界混合检索与直接读取

统一检索 SHALL 结合词法和语义发现，覆盖实际可用的题录、分析、原文与主题综合，同来源跨层命中归组。结果 SHALL 有界并包含层级、来源引用和覆盖说明，支持按引用继续读取、局部展开和分批读取；图表公式等可访问关联原材料页面或区域进行视觉核验。

#### Scenario: 解析或索引尚不完整
- **WHEN** 查询范围内部分材料尚未解析或建立索引
- **THEN** 返回实际可用命中并说明缺少的覆盖，不报告为完整范围内无相关材料

#### Scenario: 一个来源命中多个原文片段
- **WHEN** 长论文有大量匹配片段
- **THEN** 按来源组织命中并保留可展开引用，避免一个来源挤占全部初始结果

### Requirement: L-07 持续维护与旧成果保护

材料就绪后基础分析 SHALL 在有效授权和资源限制内自动维护。主题保存目的与发现范围，综合保存实际依赖；程序识别变化与候选影响，Agent 判断科研意义。更新 SHALL 保留上次可用成果，显示未纳入变化和障碍；新结果满足该用途交付要求后才更新当前成果。

#### Scenario: 只更正展示性题录字段
- **WHEN** 更正未改变分析所用材料的题录展示字段
- **THEN** 更新展示和检索，不因此重做所有分析；未使用的批注变化同样不默认触发全量重算

#### Scenario: 综合更新中断
- **WHEN** 更新失败或缺必要材料
- **THEN** 旧综合仍可读取，并能辨认采用材料、尚未纳入变化和本次障碍

### Requirement: L-08 项目复核由用户启动

无人工作的项目 SHALL 保存材料变化及候选影响线索，重新打开时提示相关变化，由用户手动启动复核；候选影响不自动成为原结论已失效的判断。

#### Scenario: 项目关闭期间基础分析更正
- **WHEN** 用户重新打开采用过该分析的项目
- **THEN** 可查看变化提示和相关成果，不自动运行项目复核或修改正式判断
