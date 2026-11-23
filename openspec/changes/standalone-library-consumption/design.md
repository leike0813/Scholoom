# 实现设计

## 变更总览

```mermaid
flowchart LR
  A[独立 Node 宿主] --> B[绑定人工身份与能力范围的 broker]
  H[Scholoom 人工入口] --> B
  B --> L[基础库操作提供者]
  L --> C[LiteratureCatalog]
  C --> M[库数据库与托管材料]
  H --> R[可选受管解析适配]
  C -.按装配委托.-> R
  R --> W[PDF 与文档 worker]
```

图中两个宿主分别创建自己的实例。库和底层数据的实际归属沿现有生命周期，每个产品入口均由消费方提供。

## 方案与接口

**基础接入。** 在 `@scholoom/library/node` 提供基础操作组、同源契约及其处理器绑定。宿主传入一个已初始化的 LiteratureCatalog，使用既有 broker 注册，并给受信人工入口绑定允许调用的子集。沿用 `new LiteratureCatalog(profile, notify, ...)`、`initialize()` 和 `close()`；消费者显式传入隔离 profile，数据仍落在原有 `profile/library`。保持默认 grants，只有可信管理入口可改变授权。普通端口不持有库实例、管理端口或数据库句柄。

首条路径选择现有 `library.status/grant/list/get/ingest/batch/importFiles/attachments/readAttachment` 所代表的操作，管理授权单独绑定。提供者从 `@scholoom/protocol/library` 选择声明，直接复用领域方法；公共接入不得要求调用者导入产品操作总表。把 `ManualApplication` 中这些处理器的共同行为迁到库侧，Scholoom 注册时可注入原格式转换端口及可信批次授权检查。基础组合接受现有 CSL JSON，其他需转换的格式仅在适配可用时受理。保留 `ingestFormatted` 对同批次不同输入、授权撤回和异步受理的处理，保持人工本地文件与 Agent 项目材料两种输入范围。

**拆出解析实现。** 将 `MaterialReading` 及其 worker、解析依赖迁入可单独安装的 workspace 包（建议 `@scholoom/material-reading`）。库侧只需要类型化的解析请求、`run` 与关闭接口；沿现有协议或库的无实现类型入口共享 DTO。解析包可单向依赖需要的契约，基础包的运行和发布声明都不能反向引用该包。缺少适配时，显式请求解析按原错误通道报告能力不可用，基础附件登记、状态和分段读取保持独立。可选适配继续在读取快照前申请容量，在实际退出后释放，保留取消和资源限制。

Scholoom 显式注入解析实例，并给工作台文件预览装配其现有实例；项目端口和可信上下文仍从宿主取得。全文能力按装配开放，索引初始化、附件移父、回收与备份清理属于现有库一致性逻辑；库继续维护这些记录和同一迁移历史。实现时维持一处索引权威，避免在基础库写入后留下可被完整版当作最新的旧结果。科研、UI 和既有编辑器格式转换只进入选择它们的产品。

```mermaid
sequenceDiagram
  participant H as 可信人工宿主
  participant B as 受限操作端口
  participant C as 文献库
  H->>B: 携稳定批次标识录入题录或附件
  alt 调用范围不足
    B-->>H: 拒绝越界操作
  else 操作在范围内
    B->>C: 按契约转发并绑定真实身份
    alt 库写入授权不足
      C-->>B: 拒绝写入
      B-->>H: 返回授权错误
    else 允许受理
      C-->>B: 返回批次引用
      B-->>H: 受理回执
      H->>B: 按引用查询逐项结果
      B->>C: 核对有效权限并读取
      C-->>B: 返回已确认身份
      B-->>H: 题录与附件引用
      H->>B: 按原身份分段读取附件
    end
  end
```

broker 在调用提供者前可直接拒绝越界操作；库在已获准的请求中继续执行自身检查。调用方重试或断线后沿原批次核查，不能以收到受理回执代替附件交付。

**包与分发。** 以干净构建目录生成 JS、类型、SQL、journal、许可和平台运行资源。四个候选的打包 manifest 使用同一版本、`https://registry.npmjs.org/` 和 `public`。发布权限绑定到 `@scholoom` 的维护者。发布时在各包 README 附上对应源码的公开下载地址。开发预检安装 tarball，正式交付在仓外从 npm 匿名按版本安装并运行。核对实际依赖闭包、Node ABI、SQLite 原生绑定和安装配置。

## 文件变化

| 范围 | 改动 |
| --- | --- |
| `packages/library/src/{catalog,node}.ts`、基础操作绑定、`packages/library/package.json` | 提供基础操作组，移除默认解析构造与解析依赖，按包相对路径交付迁移；维持库格式与旧路径。 |
| `packages/library/src/{material-reading,material-execution,pdf-execution,document-execution,document-parser}.ts`、新解析包 | 移动解析实现与 worker 资源。核对公开类型、测试夹具和所有直接导入；移除旧实现副本。 |
| `apps/kernel/src/manual.ts`、内核包声明及引用旧入口的测试 | 注册同一个基础提供者；保持产品的可选读取、受管进程准入、格式转换和主体检查。 |
| `architecture.json`、各必需包 manifest、工作区 lockfile、根包脚本及发布配置 | 声明真实依赖方向与系统适配，提供干净构建、公开包和候选安装入口。 |
| `tests/kernel/`、工作区外运行的最小消费夹具、`docs/development.md` | 复用原行为测试；新增包级生命周期及升级证据，记录可调用入口、目标环境、缺少解析时的能力范围和发布操作。 |

## 验证与风险

- 用已知题录、跨读取分块的已知字节及原批次标识，分别验证拒绝写入、授权摄取、同批次重查、关闭重开、权限撤回和读回内容。产品侧沿现有[题录整合](../../../tests/kernel/literature-integration.spec.ts)、[附件整合](../../../tests/kernel/literature-attachment-integration.spec.ts)及[库界面](../../../tests/ui/library.spec.ts)走真实接线。解析回归覆盖 PDF／文档 worker 及取消、全文检索和平台不可用；记录实际测试范围。
- 迁移以[现有旧库样本与失败边界](../../../tests/kernel/library-record-migration.spec.ts)为依据。测试使用隔离 profile，确保托管附件实际路径也位于本次隔离目录；需要复用绝对路径的旧样本在专用目录按原布局就地升级并先留副本。核对原库身份、附件版本、字节和 grants。独立恢复会改变库身份，不用恢复操作模拟包升级。
- 保存 npm 候选版本、包清单、对应源码地址、实际安装树、平台、Node 版本和消费命令。首次发布使用受支持旧库样本验证升级，后续从上一实际发布版开始。按声明支持的平台核对实际原生依赖，以仓外实跑确认匿名安装和升级。
