# Spec Delta

## ADDED Requirements

### Requirement: 显式文献分析图及源行为验证

文献分析图 SHALL 保持固定源版本的业务输入、阶段约束、score_only 旁路、语言、批次与唯一正式提交要求。计划、Digest、评分、参考文献和引文判断由模型执行；确定性校验与公开产物由源 runtime 执行，模型不得直接改写 SQLite 或拼装公开产物。源文件是论文内容唯一依据，标识符只用于精确查询公开 bibliography。图 SHALL 保留源允许的错误修正与重渲染入口，不用阶段首次成功阻断后续正式修正。

```mermaid
stateDiagram-v2
  [*] --> normalize
  normalize --> plan: 完整分析
  normalize --> score: score_only
  plan --> digest
  digest --> score
  score --> references: 完整分析
  score --> complete: score_only
  references --> citations
  citations --> complete
  plan --> failed: 无法继续
  digest --> failed: 无法继续
  score --> failed: 无法继续
  references --> failed: 无法继续
  citations --> failed: 无法继续
  failed --> plan: 明确修正并重新提交
  complete --> complete: 源许可的重新渲染
```

#### Scenario: 只评分

- **WHEN** score_only 为 true
- **THEN** 只运行归一化与评分，其他分析产物路径为空，不能生成替代 Digest 冒充完整分析

#### Scenario: 批次局部判断

- **WHEN** runtime 生成参考文献或引文审核批次
- **THEN** 子执行者仅取得分配批次、实际语言与适用规则，主执行者核对 stable key 与覆盖后唯一提交；metadata evidence 审核只消费本地证据

#### Scenario: 真实执行验收

- **WHEN** 声明文献分析图可实际执行
- **THEN** Python、CLI、产品接入和真实模型质量分别保留实际证据，结构或替身通过不能代替正文依据及实际保存结果

### Requirement: 生产文献分析复用共同执行与保存权威

生产图 SHALL 使用源码注册的 TypeScript GraphFactory，语义节点经共同 harness 模型及根预算执行。确定性 Python 桥 SHALL 只接受固定命令和阶段，解释器由宿主显式配置；调用者不能指定脚本、工作目录、环境或模型凭据。首批材料为唯一已登记文本或PDF，成果归项目文件，不创建库级Digest副本。

#### Scenario: 源操作失联或取消

- **WHEN** 原生操作受理后结果无法确认，或所属执行退出
- **THEN** 原请求及未知回执保留，查询和接续不重放该操作；已受理子进程按所属信号停止并确认后，主执行才登记停止并释放名额

#### Scenario: 局部语义提交被拒绝

- **WHEN** 源校验拒绝草稿
- **THEN** 原图保存错误及候选并等待明确核查；修正只取得所属阶段／批次的前次草稿和适用反馈，不能更换原材料身份或版本

#### Scenario: 按模式保存并核查成果

- **WHEN** 源运行时完成分析
- **THEN** 完整模式核对全部六类公开产物，仅评分模式只接受评分；图按稳定操作身份创建成果并读回，实际返回的每个成果角色均经领域保存、关联及可读性检查，已存在文件不能覆盖
