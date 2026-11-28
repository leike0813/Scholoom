# 实现设计

## 变更总览

```mermaid
flowchart LR
    P["Scholoom Workbench"] --> UI["@scholoom/editor-ui"]
    E["仓外宿主与 workbench-shell"] --> UI
    UI -->|绑定本宿主的文档操作| B["受限客户端／preload"]
    B --> H["可信 Node 装配"]
    N["无界面调用方"] --> H
    H --> S["@scholoom/editor 的 Node 服务"]
    S -->|按身份与依据读写| F["宿主文档权威"]
    S -->|登记工具、私有快照| M["受管执行"]
    S -->|按资格接入| R["已安装的受保护报告服务"]
```

## 方案与接口

**两种安装入口。** 沿用 `@scholoom/editor` 作为服务包，以 `./node` 提供可信宿主创建和关闭编辑服务的入口。将旧的可视构建及桌面通用写作视图迁入可选的 `@scholoom/editor-ui`。UI 的前端依赖止于界面、浏览器兼容的契约和渲染资产，React／React DOM 使用宿主 peer。两个包的运行时依赖不互指，宿主选择是否再装 `@scholoom/workbench-shell`。已有 diagram、报告呈现等两端共用的纯逻辑保留单一源码，按目标构建相应入口；核对现有根入口、`/node`、`/visual`、`/visual.css`、`/diagrams` 的工作区调用者，随迁移更新实际导入、类型与依赖守卫。

**文档权威与作业。** 可信宿主传入数据目录、已绑定调用主体的文档读写操作和平台能力。复用协议中的文档 ref、fileId、basis、分页字节、render job／output 和错误码；最终的身份、权限、条件保存与导出落盘仍由文件所有者核对。保留 `EditorRuntime` 的作业与产物记录、快照、取消和恢复。将人工装配中解析私有工作区、登记有限工具、准入后再次核权的通用部分移到已有 editor／platform 模块。仓外宿主只配置获准的根、存取及工具，运行同一受管适配；Scholoom 继续通过 broker 调用项目／平台，受限或跨项目调用仍走其原授权。提供能力、版本、日志及最后成功结果的既有查询。关闭实例按所属作业收尾，原位置重开能查询旧记录，停止未知时沿原规则保留归属。

**同一稿件的多个视图。** 编辑器提供文档会话及视图，绑定宿主给出的稳定身份、读写和草稿存储。源码、学术可视和轻量预览共享正文及撤销依据，视图保存各自选区、滚动和当前 PDF 引擎。迁入待转换 checkpoint、旧草稿键读取及有界文件观察。文档作用域包含宿主实例或显式共享的存储范围；名称或相对路径相同不能合并两个项目的文稿。工作台壳通过已交付的离开视图回调等待草稿同步。工具栏按宿主声明呈现可用操作；项目书目与图像走授权资源，文献选择、附加到 Agent、批注和结果打开由 Scholoom 的适配接回。预览 worker、图示、HTML／PDF 阅读与必要字体随所选界面资产交付。

```mermaid
sequenceDiagram
    actor U as 用户
    participant V as 写作视图
    participant D as 宿主文档
    participant S as 排版服务
    U->>V: 修改 A 的草稿
    V-->>U: 预览草稿，已有 PDF 标示原依据
    V->>D: 按 fileId 和原依据保存本次正文
    alt 依据过期
        D-->>V: 内容已变更
        V-->>U: 保留原草稿供重读与比较
    else 写入成功
        D-->>V: 已保存的新依据
        V->>S: 排版已保存工程及所选格式
        S->>D: 核对稿件与依赖
        S-->>V: 对应作业及产物依据
        V-->>U: 展示原文档结果，保留提交后新增输入
    end
```

**活动报告。** 将产品报告客户端对 `KernelClient` 的依赖收窄为本视图需要的打开、状态、输入、观察及停止操作。可信侧复用 `ReportResources`、现有视图所有者与受保护安装连接，按配置、连接、视图和版本绑定身份。仅能核查本地项目的宿主可打开全为获准项目来源的报告；声明了无法核查的库来源时整份拒绝。报告源程序仍由合格的隔离服务执行，renderer 使用已有可信呈现和输入桥。页面选择及其草稿独立于会话，已有 Agent 接收者的产品才提供显式附加／发送。换版先保护页面及宿主未提交动作，关闭停止自己持有的视图，失联和撤权后旧事件无效。[报告契约](../../specs/interactive-research-reports/spec.md)

## 文件变化

| 涉及位置 | 拟议变化 |
| --- | --- |
| `packages/editor/{src,resources,native,report}`、manifest 与 build 脚本 | 提供服务装配，拆开浏览器专用依赖；保留排版、作业历史、书目和报告快照的原实现与资源定位。 |
| 新增 `packages/editor-ui/`；现有 `apps/desktop/src/renderer/src/workbench/{editor,reports,project-ui.tsx,file-document.ts}` 及预览相关组件 | 迁移现成文稿、预览与报告视图和局部样式，保留桌面领域适配。核对多视图共享、旧缓存与在途转换。 |
| `apps/kernel/src/{manual,commands,report-views,report-installation}.ts`、`packages/platform` | 抽取两个宿主实际共用的可信装配，现有产品复用同一实现；系统控制服务沿既有安装契约运行。 |
| `scripts/pack-workspace.mjs`、候选打包入口、`apps/desktop/package-runtime.mjs`、各方 manifest、锁及 `architecture.json` | 为服务与 renderer 分别生成候选，核对可执行权限、类型、worker、CSS、WASM、编译器和许可证路径，保持桌面打包可用。 |
| `tests/fixtures/`、`tests/kernel/`、`tests/ui/`、`docs/development.md` 和 `docs/ui-design/` | 增加薄仓外消费者，复用已有业务样本及断言；记录宿主提供项、能力诊断、仓外验证命令与视图入口。 |

## 验证与风险

- 服务、前端各自在仓库外的空目录从 tarball 安装、编译声明和生产入口。检查锁和生产依赖树；前端不得靠仓内 Quarto 声明、源码 alias、根 CSS 或工作区补丁才能运行，服务可独立于 UI。按最终闭包携带 Quarto／Pandoc 资源、固定 Typst 程序及字体许可、WorkerDOM 修改与通知等。核对 RIS 读取所需资源，库专用 writer 按原接线保留。外部 Quarto／Pandoc、TeX 工具、系统字体与合格的报告安装在可信宿主探测，记录实际版本和缺项。
- 完整仓外宿主只提供窗口、文档根、权限、存储与通信，业务视图、转换和执行来自候选。Markdown／QMD 以具名正文、公式、引文、相对图片和图示验学术往返；HTML 读可见内容、PDF 核对实际页文字或图、DOCX 打开包体核对正文和嵌入资源。至少检查原生多文件 TeX、原生 Typst 与 QMD 两个 PDF 引擎，失败后可取回原成功版本。目标取实际支持工具的 Linux x64；macOS 受管执行沿现有 unavailable 保护，Windows 适配保持既有契约，记录本次实测平台。
- 报告采用已有通用 HTML／JS 样本，复用受保护安装，实际操作筛选、选择和换版。观察真实关闭或拒绝回执。未具备条件的环境记为缺验，不能以静态截图、模拟 DOM 或直接执行报告正文验收。系统服务安装与 npm 公开分发均独立于本地候选验证。
