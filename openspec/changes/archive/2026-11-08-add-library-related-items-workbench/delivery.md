# 实际交付与交接

## 当前状态与成果

2026-11-08已完成本片Linux实施与验收，用户授权来自明确回复“实施”。实际接线与[design](design.md)模块图一致；任务以[tasks](tasks.md)为准，未提交、同步正式规格或归档。

- 私有SourceRelations集中互反增删、旧不可用指针整理和永久删除的入向清理；保原公开DTO、同库事务、题录历史及材料身份，无新表或迁移。
- 普通编辑不再被原有回收对端阻断。永久清理包括活动及可恢复对端，失败保留原pending并支持接续，回收站查询投影当前source修订而不改原删除历史。
- 主线已接入有界相关文献分区、单条定位和返回原列表，原rangeKey、唯一题录草稿及明确保存仍复用。候选跨页选择不受主列表筛选限制，两端草稿、原条件／页码及未发指令保持；定位期间不贡献虚构的Agent搜索范围。

| proposal完成判据 | 实际依据 |
| --- | --- |
| 页外选择、双方可见、定位及返回 | 每组31条合成题录，候选两页、集合筛选外定位、精确单条范围与返回原范围；双宿主主路径通过。 |
| 唯一草稿、原页与指令保持 | 两端不同草稿、重载、反向关系修订使旧稿拒绝、未发指令保持；高级搜索第2页定位保存后返回仍为原页，双宿主通过。 |
| 互反、非传递和取消 | 领域测试核A-B、B-C不产生A-C；UI保存与取消均经真实共同客户端核对两端持久记录。 |
| 回收、恢复和永久清理 | 真实SQLite核隐藏期间普通更正、恢复原关系、活动／回收对端清边、材料保护、独立备份恢复及失败后原请求接续；普通UI隐藏及只读浏览双宿主通过。项目引用不在本片写入范围。 |

## 实际验证

环境Linux、既有Node24、TypeScript和Playwright，合成隔离库，不操作用户库或模型。缓存根`/home/joshua/.cache/scholoom-related-20261108/`。

- `node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/literature-catalog.spec.ts --grep 'related papers stay' --output /home/joshua/.cache/scholoom-related-20261108/kernel-red`：先复现objectDeleted，确认B回收后A普通题名不能保存；修复后`kernel-green`同项通过。
- library直接tsc构建通过；`kernel-related`的literature-catalog及library-trash共17项通过，含互反／非传递、回收期间更正、对端100项容量拒绝、撤权、原题录／删除和恢复回归。
- `kernel-legacy`单项通过：旧单向入边永久清理，真实SQLite触发器制造最终删除失败，对端及历史一起回滚，原请求接续后成功；旧已删除及未知指针可明确移除。
- `kernel-integrated`：题录、回收、独立附件及批量组织28项通过。desktop及tools类型检查通过，最新架构检查14模块／351文件／0 findings，现有相关Biome检查通过。

  ```sh
  node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/literature-catalog.spec.ts tests/kernel/library-trash.spec.ts tests/kernel/library-standalone-attachments.spec.ts tests/kernel/library-organization.spec.ts --output /home/joshua/.cache/scholoom-related-20261108/kernel-integrated
  ```
- 初步Biome发现格式和一个region元素语义问题，已通过内置apply_patch整理。初步desktop类型因尚未交付的新组件导入失败，工具类型因新测试缺少数组解构后的非空校验失败，均已修正后通过。
- `product-build.log`及`product-final-build.log`均构建成功；后者含共用useLibraryRead、库身份／读取权限前后复查及继续编辑草稿的最终实现，测试期间产物冻结。
- `ui-first`四项在测试准备阶段失败：夹具把完整LibrarySource展开传给窄library.update，额外字段被共同schema正确拒绝。已改为明确提交允许字段，不修改生产校验；该轮不作为UI验收。
- `ui-fixed`、`ui-path`初验暴露测试未打开右栏“文献详情”及重载后遗漏页签选择；已更正真实操作。`ui-final`的两宿主迟到读取／回收隐藏／只读路径通过，主路径取消勾选因行即时卸载而令uncheck等待超时，改为实际click并核行移除和真实库持久化。
- `ui-accepted`的Browser主路径及两宿主原组织／选择草稿回归通过；Electron主路径在最后普通列表旧CAS核查时受窄窗布局遮挡。测试改为窄窗沿现有按钮折叠左区，最后恢复常规宽度操作主列表，不使用force点击或放宽业务断言。
- `ui-review-red`在旧冻结产品复现A→C→A后迟到定位抢走选择。高级搜索首验误数了原生select选项和虚拟列表已挂载行，改核首项及实际第二页；`ui-search-red`随即复现第2页定位保存后返回报“库内容已变化”，原页为空。两项分别修复为选择／范围变化同步失效定位代次，以及返回开启新读取、保原页码并先核当前库修订；后端分页校验保持。
- 最终`product-review-build.log`构建成功（`apps/desktop`下`../../node_modules/.bin/electron-vite build`）；随后冻结该产物，运行以下命令：**10项全部通过**，其中新增相关文献4场景×2宿主，原组织／选择／跨窗口草稿回归1场景×2宿主。Browser与真实Electron均使用正式组件、session、WebSocket及内核SQLite；RPC gate仅用于确定性延迟指定响应，题录与关系没有业务替身。

  ```sh
  SCHOOLOOM_UI_DATA_DIR=/home/joshua/.cache/scholoom-related-20261108/ui-review-final-data SCHOOLOOM_UI_PORT=6491 node_modules/.bin/playwright test --config tests/fixtures/library-related-items/playwright.config.ts --grep '相关文献|library object drafts and selection' --output /home/joshua/.cache/scholoom-related-20261108/ui-review-final
  ```

- 类型检查：`node_modules/.bin/tsc -p packages/library/tsconfig.json`、`node_modules/.bin/tsc --noEmit -p apps/desktop/tsconfig.json`、`node_modules/.bin/tsc --noEmit -p tsconfig.tools.json`通过。9个变更代码／夹具的`node_modules/.bin/biome check`通过；`node scripts/check-architecture.ts`为14模块／351文件／0 findings；`openspec validate add-library-related-items-workbench --strict`及`git diff --check`通过。依赖清单与锁文件无变化。
- 截图保存在`ui-review-final/library-related-items-相关文献跨页整理与定位返回保留两端草稿和原列表-ui-{browser,electron}/`：`related-light.png`、`related-dark.png`、`related-narrow-dark.png`。浅深主题实际属性已断言；960窄窗沿既有按钮折叠左区，键盘Tab／Shift+Tab后Enter完成定位。测试结束原teardown已执行，6491无监听，最终及两轮复现的隔离数据目录无存活关联进程。

## 审查与问题处理

库关系、回收和并发的只读独立审查未发现阻塞问题，检查指定改动、隐藏关系、修订／历史及同事务清理；补充内存探针不替代材料文件测试。新增回收站修订投影用于关系清理后正确恢复对端，原删除历史及旧回执不重写。内部读取回收对象只维护库关系，不向普通资源读取或模型开放其正文。

UI独立审查提出高级搜索原修订失效与A→C→A迟到定位两个P2；修复后由原审查者只读复核，确认闭合且无新增发现，最终双宿主均通过对应回归。视觉复核逐张检查Browser三图，主线另核真实Electron窄深图：右栏无横向截断，题名／复选框／定位键可读，窄图焦点环可辨；宽图只检查主题，拍摄时未做键盘聚焦。页码等下方内容需在原详情滚动区滚动查看，不要求整张长表单同时留在视口；没有据此新增全局布局或改变既有最小窗口约定。

## 未完成事项与下一步

本片无剩余实施任务或已知阻塞。后续仍保留笔记／附件参与通用关联、关系批量、拖放、合并、完整题录请求回执、Windows／macOS、干净安装和实际分发；范围以[基础计划](../../../.scratch/domain-development/library-foundation-plan.md)为准，不宣称完整C批或全部Zotero关系能力完成。科研模型调用不适用于这条人工整理路径。

本轮缓存结果、失败trace和合成库保留为验证依据，未进入产品运行依赖；正式实现、测试与固定上游调查随本change保留。用户原有`artifacts/development-progress-2026-11-03_13-24-50.md`未修改。后续同步正式规格、归档及提交按用户授权另行处理。
