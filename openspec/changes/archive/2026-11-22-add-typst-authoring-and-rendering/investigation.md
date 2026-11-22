# 调查依据

## 当前事实与复用选择

调查基线取 HEAD，相关文件通过 git show HEAD:path 核对；工作树中的并行修改不作为当前事实或完成证据。

- **协议**：HEAD 的 packages/protocol/src/editor.ts 没有 pdfEngine、Typst 引擎证据或包获取操作。editor.render 只接收 format，renderJob／renderOutput 也只按 format 表达产物；本次需要在同一 DTO 源增加可选 pdfEngine 与引擎证据。
- **运行时**：HEAD 的 packages/editor/src/runtime.ts 以 fileId-format.json 维护 latest，current 的 sequencing、queue、lastSuccess 与产物发布逻辑可复用。现有 pdf key 保留给默认 PDF；Typst 使用 pdf-typst，两者请求、latest、lastSuccess 与历史互不替代。
- **稿件资源**：HEAD 的 packages/editor/src/resources.ts 已为 QMD／Markdown 和 TeX 建立私有快照、依赖展开及 Quarto 固定配置。应扩展这层收集授权材料与相对路径，不把项目根目录直接暴露给 Typst。
- **工作台**：HEAD 的 RenderPane.tsx 在独立 render 模式按 format 请求，LaTeX 才有 PDF 初值；language.ts 未识别 .typ。现有 file tab、PDF Reader、导出及资源身份应复用，引擎选择只在同稿预览与导出间共享，不进入跨进程偏好。
- **宿主分发**：HEAD 的 editor 命令工具只登记 Quarto、latexmk 和 rsvg-convert，未登记固定 Typst 进程或字体索引。新增入口沿现有宿主私有工作空间、授权与停止机制，不开放任意客户端路径或程序；字体由受管程序登记上游内置及内核工作机系统字体，按索引惰性加载。
- **平台边界**：现有开发说明已规定 macOS 完整排版在创建 worker 前不可用并保留人工编辑、查询和已有成果。Linux／Windows 的目录包运行行为仍是待执行验收，不能由 HEAD 代码或受控实跑推定；本轮不要求签名、安装器或全部产品链路。

当前 HEAD 到目标方案的主要接线如下。虚线是本次要新增或贯通的路径。

```mermaid
flowchart LR
  ui["同一文件视图"] --> request["editor.render(format, pdfEngine?)"]
  request --> runtime["EditorRuntime"]
  runtime -.-> snapshots["任务私有快照"]
  snapshots --> qmd["QMD / Markdown"]
  qmd --> quarto["Quarto"]
  quarto -->|"pdfEngine: latex"| latex["实际 LaTeX 排版"]
  quarto -.->|"pdfEngine: typst"| qtyp["Typst 中间稿"]
  qtyp -.-> world["受控 Typst World"]
  snapshots -.-> typ["原生 .typ"]
  typ -.-> world
  accepted["已批准包 + 受管字体索引"] -.-> world
  latex --> pdfkey["历史 key: pdf"]
  world -.-> typstkey["历史 key: pdf-typst"]
  runtime --> jobs["job / output / lastSuccess"]
```

## 上游与实跑证据

### 锁定版本的上游结论

- Typst 0.14.2 的 [World trait](https://github.com/typst/typst/blob/v0.14.2/crates/typst-library/src/lib.rs) 只定义 library、book、main、source、file、font、today 等输入，资源、包和插件策略由调用方的 World 实现决定。
- [PackageStorage::prepare_package](https://github.com/typst/typst/blob/v0.14.2/crates/typst-kit/src/package.rs) 在缓存缺包时会下载 preview 包；[CLI 参数](https://github.com/typst/typst/blob/v0.14.2/crates/typst-cli/src/args.rs) 只有 package path／cache path，没有关闭下载的开关。离线保证必须来自不调用自动获取路径且只暴露已批准目录，不能依赖 CLI 参数。
- [plugin 实现](https://github.com/typst/typst/blob/v0.14.2/crates/typst-library/src/foundations/plugin.rs)、[foundations 注册](https://github.com/typst/typst/blob/v0.14.2/crates/typst-library/src/foundations/mod.rs) 与 [typst-library 依赖](https://github.com/typst/typst/blob/v0.14.2/crates/typst-library/Cargo.toml) 表明 plugin 默认进入 global 且运行时依赖 wasmi。受限 World 需要从 global 和 std 移除 plugin；包内存在 .wasm 不违规，加载或执行才必须拒绝。
- [Quarto 1.9.37 的 Typst 输出](https://github.com/quarto-dev/quarto-cli/blob/v1.9.37/src/command/render/output-typst.ts) 生成同名 .typ 中间稿，未保留时 Quarto 会删除。[Typst 调用](https://github.com/quarto-dev/quarto-cli/blob/v1.9.37/src/core/typst.ts) 可转发 root 与包目录，但不能单独证明离线。QMD Typst 路径必须先复制到任务私有目录并保留中间稿用于诊断。
- [Quarto PDF engine 文档](https://quarto.org/docs/output-formats/pdf-engine.html) 说明 QMD PDF 的引擎选择；两种选项都进入 Quarto，随后分别使用 LaTeX 或 Typst 实际排版。[Universe 包格式](https://github.com/typst/packages/blob/main/README.md) 定义 preview 包、版本、manifest 和入口坐标。

### 受控 Linux 实跑

问题：固定版本工具链能否处理原生多文件 Typst、公式／书目、QMD 分阶段中间稿和本地中文包。输入限定为测试项目、本地 BibTeX 和本地 showybox 2.0.4；停止条件是各路径生成可读取 PDF，或出现会改变方案的稳定失败。

- Quarto 1.9.37 与 Typst 0.14.2 可在受控 Linux 环境运行。
- 原生多文件 Typst、BibTeX 引用和公式可生成 PDF。
- QMD 可先由 Quarto 生成 Typst 中间稿，再由固定 Typst 路径生成 PDF。
- 中文本地 showybox 2.0.4 可使用；未保留同名中间稿时 Quarto 会清理它。

该证据只证明受控 Linux 集成，不证明目标系统上的目录包运行、字体登记或 Windows 行为。当前没有 Windows 实跑证据。

## 影响方案的未知项与实验

没有阻塞规格或任务拆分的未知项。包获取使用用户确认的精确名称与版本坐标，并与离线编译分离；编译只读取已批准缓存。剩余实现风险由任务承接，包括 Rust World 的资源上限、Quarto 中间稿保留、字体索引登记与惰性装载及 Linux／Windows 目录包验收；macOS 恢复不在本变更范围。

## 结论与承接

采用现有 editor／工作台边界扩展：pdfEngine 只有 latex 与 typst，QMD 两种路径均先进入 Quarto；默认 PDF 沿用 pdf key，Typst 使用 pdf-typst。UI 选择仅在同一文件的预览与导出之间共享，job／output 持久化实际引擎证据。实施与平台验收见 tasks.md。
