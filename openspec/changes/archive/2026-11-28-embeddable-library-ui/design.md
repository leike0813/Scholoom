# 实现设计

## 变更总览

```mermaid
flowchart LR
    Product["Scholoom 文献标签页"] -->|接回右栏和资源打开| UI["library-ui 管理视图"]
    Other["仓外 React 宿主"] -->|挂载并在页内看详情| UI
    UI -->|当前库的调用及变化订阅| Host["宿主传输适配"]
    Host -->|绑定主体和操作范围| Broker["broker"]
    Broker -->|已选人工操作| Node["library/node"]
    Node -->|核对授权及修订| Data["库记录和托管附件"]
    Headless["纯 Node 消费方"] -->|选择操作| Broker
```

## 方案与接口

**以实际管理路径定端口。** UI 包接受由 `@scholoom/protocol/library` 派生类型的库操作、库变化订阅及宿主实例作用域。基础读取使用 status、list、get、batch、attachments、readAttachment；获授权的人工写入使用 ingest、importFiles 和 update。区分宿主选装的能力与库此刻允许的动作，响应错误沿用原领域契约。React 由宿主提供；界面端只使用浏览器可用的运行时导出，类型声明也能从干净消费者解析。可信宿主掌握库目录、文件来源、授权管理、连接和关闭，renderer 不持有 SQLite、Node 文件句柄、管理凭据或任意操作转发权。

**公开更正操作，沿用原权限。** 在库的 Node 入口提供可单独选入的题录更正 handler，复用原 schema 和 `LiteratureCatalog.update`。保留原基础组、只读组和 grant 组的操作范围；两类宿主通过 broker 注册同一实现。现有 update 的输入以 sourceId 定位，宿主将通道绑定到实际库实例。换库需释放旧通道和订阅，使在途请求始终归原库。CSL JSON 可走基础摄取，BibTeX／RIS 仅随宿主选装的转换能力提供。附件摄取沿用可信人工宿主认可的文件来源与资源范围。

**从现有 tab 提取共用的部分。** 列表、选择、题录表单、单条更正和附件登记／下载由包维护。默认在挂载点呈现详情；Scholoom 适配器可将同一详情投到原右栏并接收当前页选择，避免为两种布局各建一棵有数据订阅的详情树。集合、笔记、全文、分析、阅读等额外读取随所属产品功能挂载。宿主在已有动作位置接回已装配的扩展，按实际需要传入具体回调或视图。保留 Scholoom 已有配置／窗口／库的草稿键及恢复语义；独立宿主提供自己的稳定实例范围。释放监听、迟到响应和旧授权必须随对应实例处理。

```mermaid
sequenceDiagram
    actor U as 用户
    participant V as 管理视图
    participant H as 可信宿主和 broker
    participant L as 文献库
    U->>V: 保存当前题录草稿
    V->>H: 题录身份、原修订及更正字段
    H->>L: 在绑定库及写入范围内更正
    alt 有权且修订一致
        L-->>V: 已保存的题录和新修订经宿主返回
        V-->>U: 更新原对象，保留提交后的新输入
    else 已撤权或修订过期
        L-->>V: 经宿主返回拒绝原因
        V-->>U: 保留原草稿，供核对或重读
    end
```

Scholoom 的题录更正同时提交 metadata、tags、collectionIds 和 relatedIds。基础界面只让用户改其中一部分时，必须从原修订带回其余值，避免把未装配的集合或相关文献区解释成空集合。共享 handler 保留原产品对人工与已授权工具入口的判断；仓外视图只获得人工绑定通道。

## 文件变化

| 位置 | 实施内容 |
| --- | --- |
| `packages/library/src/{basic-operations,node}.ts`、`apps/kernel/src/manual.ts` | 公开人工更正并在内核复用，移除原处重复注册，保持既有调用范围。 |
| 新增 `packages/library-ui/` | 管理视图、窄端口、类型与局部样式导出。复用原 CSL 表单、列表选择、草稿并发保护与附件分片操作；核对公共类和浅深语义 token 在独立挂载点生效。 |
| `apps/desktop/src/renderer/src/workbench/{business-session.tsx,library/,AttachmentsPanel.tsx}` 及样式入口 | 将共有代码迁入包；产品层接回原详情、旧草稿存储、上下文和选装视图。保留已有可访问名称与键盘交互。 |
| 桌面及包 manifests、锁文件、`architecture.json`、打包脚本 | 声明单向依赖，按既有 tarball 流程交付浏览器入口、类型、样式与许可。 |
| `tests/fixtures/standalone-library-consumer/`、新增仓外 React 消费夹具、受影响的 `tests/ui/` | 复用真实 Node 装配与已有双宿主静态运行方式，夹具只实现宿主职责。 |
| `docs/development.md`、`docs/ui-design/README.md` | 交付时注明必需和可选操作、宿主资源与诊断入口；同步文献详情在嵌入宿主中的呈现约定。 |

## 验证与风险

先以 `1639254` 冻结产品的题录／附件路径作为对照。仓外使用 Linux x64 和项目支持的 Node、React、Chromium、Electron，分别检查纯服务、纯 renderer 构建和真实组合的锁文件、产物入口与生产依赖树。浏览器和 Electron 用隔离库、真实 SQLite 及跨分片已知文件，经各自的可信宿主适配取回字节。另从 Node 入口读取落盘题录及原件，核对题录身份、未改的 CSL 字段、材料版本和输入字节。保留只读范围内绕过按钮直接写入的负例，在两片之间撤权或改变材料，观察下载与库状态。

产品定向回归覆盖当前页选择、草稿切页／重开、并发冲突、附件与右栏挂载、可选阅读／全文和会话接收者。特别检查选中题录、挂载基础视图及库变化时的调用范围，避免扫描全库或触发未装配服务；核对窄容器、浅深主题、键盘和可访问名。发布渠道和其他平台支持沿既有交付决议，当前验收以仓外本地候选为准。
