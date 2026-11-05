## ADDED Requirements

### Requirement: 有界书目转换与明确样式渲染

系统 SHALL 在受管转换路径内支持 CSL JSON／BibTeX 双向和 RIS 导入，并按调用方明确提供的本地 CSL 文本及语言生成引用或书目。转换有输入、条数和结果容量限制；不接受任意参数、远程样式或可执行过滤器。无效输入、CSL、工具不可用和未知执行 SHALL 可诊断，不以拼接作者题名冒充成功的样式结果。独立人工库操作无需项目、会话或模型，Agent 保持原可信工作域与授权。

#### Scenario: 工具或样式失败
- **WHEN** 转换器不可用或用户提供无效 CSL
- **THEN** 返回结构化失败，已有题录及成果保持，用户可选择有效样式后重新生成

#### Scenario: 拒绝父样式及不安全 XML
- **WHEN** 样式包含依赖型父关系（含编码、命名空间或空白混淆）、DOCTYPE／实体声明、错误根或畸形 XML
- **THEN** 结构化校验在调用 Pandoc 前拒绝输入，不请求父样式；有效独立样式中的文档链接不被访问

#### Scenario: 全局会话使用书目领域能力

- **WHEN** 有效全局会话在库授权内导入书目或生成引用
- **THEN** 沿原工作域执行固定书目转换并取得结果，不要求伪造项目身份，不开放未绑定的通用命令或目标项目写入；执行失效和目标只读访问仍被拒绝

### Requirement: 独立固定 RIS writer 模块

editor 的独立 writer SHALL 复用指定补丁后的成熟 text writer，仅接受有界纯 CSL JSON 对象数组，保留完整正式键及可表达中文／非 BMP 文本，不自动生成、缩写或重命名键。输入控制字符、非法 Unicode、共享／循环引用、无效键或超限 SHALL 在发布 text 前明确失败；候选 reader 的归一损失仅作诊断，不能据其截断否决实际完整输出的键。成功结果 SHALL 仅含有界 text／warnings，字段损失与诊断截断可识别，不宣称无损。

独立 entry SHALL 只消费有界 UTF-8 JSON stdin，拒绝额外执行参数，错误使用共同 errorInfo 且不返回 text。缺依赖及 signal 终止不能当作成功。普通 Node 接入只取得固定 entry URL，不加载候选依赖；此模块交付不代表公共书目操作、库、broker 或 UI 已支持 RIS 导出。

#### Scenario: 候选 reader 截断可表达的键

- **WHEN** 固定输入的正式键含值内分隔形状或超过旧 writer 的20单元限制
- **THEN** 实际 RIS 输出保持完整且不碰撞，候选 reader 的变化单列诊断，独立读取器按独立预期核对

#### Scenario: 非法输入与完整结果超限

- **WHEN** 输入试图插入记录／标签、不是纯 JSON 树、缺少正式键，或完整 text／warnings JSON 超出容量
- **THEN** 返回有界结构化错误且不发布 text，不改输入、不以替换字符或删字段冒充成功
