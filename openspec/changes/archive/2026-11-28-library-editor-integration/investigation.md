# 调查依据

## 当前事实与复用选择

核对提交 `7ff2d82`。编辑器归档记录了真实磁盘稿件、项目书目、源码／可视转换和双宿主验收。新归档的文献界面在仓外通过真实 broker、SQLite 和宿主传输完成题录修改、重启读回及附件下载，读到首片后撤权的用例也已通过。两份交付各自验证了独立消费，本轮要补的是组合后的用户动作。[编辑器交付](../archive/2026-11-28-standalone-editor-consumption/delivery.md) · [文献界面交付](../archive/2026-11-28-embeddable-library-ui/delivery.md)

```mermaid
flowchart LR
    V["VisualEditor"] -->|查询项目书目| E["编辑服务"]
    S["SourceEditor"] -->|共享修改与撤销| D["sourceDocument"]
    C["桌面 LibraryCitationActions"] -->|查询正式键| L["library.record"]
    C -->|复制或导出| O["library.format"]
    A["嵌入 LibraryView"] -->|分片下载| B["library.readAttachment"]
    P["Scholoom 附件行"] -->|attachmentResource| R["共同资源入口"]
```

- **库中正式键有独立权威。** `library.record` 按 libraryId、sourceId 读取当前 revision、正式 citationKey 或 null；`library.list` 适合分页选题录。`LibraryCitationActions` 已能管理键和导出结果。格式化引用输出可能取决于 CSL 样式，部分导出允许用内部身份作输出 id；拿该输出作为稿件标记会混淆含义。基础 Node 提供者和基础界面的读操作组均未包含 record。[领域实现](../../../packages/library/src/catalog.ts) · [记录契约](../../../packages/protocol/src/library-records.ts) · [Node 入口](../../../packages/library/src/node.ts) · [现有输出界面](../../../apps/desktop/src/renderer/src/workbench/library/LibraryCitationActions.tsx)
- **写作视图已有两个编辑入口。** 源码通过 CodeMirror 事务进入共享历史；Quarto 可视编辑通过转换回写同一份稿。可视引文可以读取项目书目，另一个添加来源的回调当前提示先在项目添加条目。既有产品用例从项目书目选择多条引文和页码，验证切回源码后的正文。这里需要接入库选文献，并保住原稿件、选区和一次撤销。[源码事务](../../../packages/editor-ui/src/source-document.ts) · [可视引文](../../../packages/editor-ui/src/VisualEditor.tsx) · [既有写作用例](../../../tests/ui/writing-editor.spec.ts)
- **下载和打开有不同的接线。** 嵌入默认视图提供附件分页和下载，共享附件面板已有行内动作位置。Scholoom 在桌面层构造含原库、附件、材料版本的引用，再由公共资源服务验证实际可读性、选择格式。资源 schema 接受缺 libraryId 的历史引用，但读取端要求核实来源。独立宿主需要从公共入口复用这段打开动作及可信核查。[默认视图](../../../packages/library-ui/src/LibraryView.tsx) · [附件面板](../../../packages/library-ui/src/AttachmentsPanel.tsx) · [桌面资源引用](../../../apps/desktop/src/renderer/src/workbench/resource-controller.ts) · [资源服务](../../../packages/editor/src/resource-access.ts)
- **工程约束。** 两个界面包的允许依赖都只含公共协议。仓外库夹具已区分可信控制进程与 renderer；编辑器夹具可提供磁盘文稿、独立窗口及冻结的静态构建。两边各有自己的候选版本后缀，组合测试须生成能解析同一套公共包的候选并核对实际安装。[依赖策略](../../../architecture.json) · [文献夹具](../../../tests/fixtures/standalone-library-ui/README.md) · [编辑器夹具](../../../tests/fixtures/standalone-editor-consumption/README.md)

## 结论与承接

资源接入还要保留一层产品端已有的保护。内核的 `resourceOperation` 在人工操作前后复核来源库和读权限；`ResourceAccess.describe` 以精确 attachment 查询及一次有界试读区分登记和实际可读，`read` 再核对 basis。仅转发基础 `readAttachment` 时，调用参数中的 attachmentId 不足以表达原库与想看的版本。仓外组合需要这层共享核查，已有下载成功不能替代查看器中的读回证据。[内核资源装配](../../../apps/kernel/src/manual.ts) · [共同资源读取](../../../packages/editor/src/resource-access.ts)

宿主只需绑定库选择器、编辑视图和已有查看器，两个领域可以各自提供可复用入口。按源码阅读可确定权限、身份、格式及安装边界；事务撤销、可视编辑异步回写、换库后的在途读取须在真实组合验证。上阶段记录的 EPUB／HTML 撤权后恢复显示的四项双宿主基线失败，应与本次新增的原件打开及撤权拒绝分别记录；凡影响本次验收路径的失败仍需解决。
