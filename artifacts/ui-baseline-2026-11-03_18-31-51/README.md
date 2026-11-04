# UI 基线画面与验证证据

采集日期：2026-11-03（Asia/Shanghai）。对应 [establish-ui-design-baseline 交付记录](../../openspec/changes/archive/2026-11-04-establish-ui-design-baseline/delivery.md)，此目录保存当次证据，当前设计规范以 [docs/ui-design](../../docs/ui-design/README.md) 为准。

画面来自真实产品构建的 Browser 宿主，使用独立内核、合成项目和题录；未调用模型。截图禁用动画，避免主题切换过渡影响对比判断。常规视口 1440×1000，窄视口 960×800。

| 画面 | 浅色 | 深色 |
| --- | --- | --- |
| 文献列表与详情 | [查看](library-light.png) | [查看](library-dark.png) |
| 科研图启动表单 | [查看](graph-light.png) | [查看](graph-dark.png) |

- [文献管理展开](library-management-dark.png)
- 960px、两侧全展开：[文献](library-narrow-dark.png)、[科研启动](graph-narrow-dark.png)
- 960px、折叠左栏：[文献](library-narrow-collapsed-dark.png)、[科研启动](graph-narrow-collapsed-dark.png)
- [960px 科研启动页顶部](graph-narrow-top-dark.png)，与上述滚动到提交动作的画面互补

现有外壳在 960px、两侧全展开时需要横向滚动，右区不能完整进入当前画面；折叠左栏后可完整显示。科研启动表单在窄视口通过详情区纵向滚动到提交动作。完整科研业务字段、文献详情中原始身份／JSON 的进一步优化仍属后续工作，当前画面不表示整体 UI 已完成。

| 日志 | 结果与用途 |
| --- | --- |
| [最终产品构建](build-icons.log) | 通过；[此前构建](build.log) 也通过 |
| [首轮双宿主](ui-first.log) | 7 通过、3 失败，保留原始问题依据 |
| [最终双宿主](ui-final.log) | 10 通过，包含折叠错误反馈与草稿、持久化和选择路径 |
| [真实科研图启动](graph-launch.log) | 4 通过，含两端完整科研图启动与材料导入；与最终双宿主有 2 项重叠 |
| [图标补修后文献复验](ui-icons.log) | 4 通过，与最终双宿主用例重叠 |
| [最终画面采集](visual-icons.log) | 1 通过、10 张截图，含分区导航操作 |
| [补修前画面采集](visual.log) | 1 通过；随后根据视觉审查补修缺字图标并重采 |
| [导航采集首败](visual-navigation-first.log) | 临时采集脚本未先打开详情 tab，修正操作顺序后通过 |

首轮失败、修复、独立审查及未验范围统一记在交付记录中。截图供复核与体验讨论，不代表用户已认可设计。
