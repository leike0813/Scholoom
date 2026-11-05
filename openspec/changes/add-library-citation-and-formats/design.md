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

RIS writer 的两个复用候选、精确依赖范围及实际缓存验证见 [investigation 的任务1.4](investigation.md)。六包仅获准在缓存准备，32例原始探针明确了键截断／碰撞、CRLF标签注入、70单元折行与非BMP损坏；未修改的 Citation.js 0.9.0 文本 writer 不直接接入产品。主线后续须核定上游修复或明确可诊断限制，单独拒绝长键与输入换行不足以闭合自动折行风险；不得篡改正式键或自造整套 writer。项目依赖及受管入口未接入，RIS 导出仍不可用，任务1.4保持未完成。样式在线获取与资源发布更新、Office 插件不在本片补造。样式从用户所选文件取得，不维护另一个库表。
