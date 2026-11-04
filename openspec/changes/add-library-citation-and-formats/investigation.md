# 调查依据

## 当前事实与复用选择

- 本树起始干净，无 .codegraph；OpenSpec root 为当前树，无活动变更。读取开发说明、正式 literature-catalog／workspace-editor／manuscript-rendering 规格、领域 #02／#08、模块依赖与 UI 规范。
- editor/conversion.ts 的 run/read seam 已有参数限制、容量和受管 Quarto Pandoc；runtime.ts 掌握临时 workspace、取消与未知进程保护。resources.ts 的 snapshot 收集 bibliography/csl/reference-doc。复用此 Module，不在 desktop 建解析器。
- 本机实际 Quarto 1.9.37／Pandoc 3.8.3 的输入列表含 ris，输出无 ris。bibliojson 4.1.0 实际 lib/index.d.ts、src/index.ts 及运行时 exports 只有 RISParser／parseRIS，无 writer；许可 LGPL-3.0。RIS 导入优先直接用受管 Pandoc，无需额外模型转换。
- library/catalog.ts 的 ingest 持久批次与逐项事务可复用；commitRecords 已落实 NFC＋Unicode 小写冲突、candidate 保留已有键及历史。为摄取增加可选候选键输入，仍由同一事务内 commitRecords 处理，不改 schema／migrations。
- 当前 citationHtml 在普通转换失败时拼接假引用；新样式渲染接口必须直接报告失败。现有项目 bibliography 仅 .bib/.bibtex/.json，需同步扩展 RIS 白名单及格式判定。
- editor 没有内置 CSL 资源；本片用户显式选择本地 CSL 文本，并指定语言，受管 workspace 固定文件名读取。不联网、不执行任意过滤器。

```mermaid
flowchart LR
  GUI[LibraryTab] --> Broker[共同 broker]
  Agent[库工具] --> Broker
  Broker --> Catalog[LiteratureCatalog]
  Catalog --> Ingest[逐项 ingest 与 commitRecords]
  Broker --> Editor[EditorRuntime]
  Editor --> Command[受管 Quarto Pandoc]
```

图示为已核实的现有职责，Catalog 到 Editor 的格式消费尚待本变更接入。

## 结论与承接

支持 CSL JSON／BibTeX 双向与 RIS 导入；RIS 导出因无 writer 明确不可用。不自造解析器或安装依赖。固定格式定义的中文作者、日期、DOI 和键样本作为独立 oracle，核对输出字段及损失；实际入库、权限、冲突、工具失败、样式与双宿主验证由 tasks 承接。源代码及生成类型是接口事实源。
