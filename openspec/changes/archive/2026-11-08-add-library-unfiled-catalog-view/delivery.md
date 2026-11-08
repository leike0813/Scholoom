# 实际交付与交接

## 当前状态与成果

2026-11-08已完成本片Linux实施及验收；授权来自用户“开始实现”。实际接线与[design](design.md)模块图一致，进度以[tasks](tasks.md)为准，未提交、同步正式规格或归档。

- 共同结构化查询增加`collectionId exists:boolean`，复用原活动集合判据、库身份、修订分页和预算；has仍核明确集合。两种条件中保留未知成员的当前页诊断，不创建分类记录或迁移。
- 原导航新增未分类题录预设，复用唯一applied/searchDraft及原组织入口；未应用查询稿替换前确认，原has默认值保留。新增4项双宿主场景及原10项相关搜索／关系回归分组通过。

| proposal完成判据 | 实际依据 |
| --- | --- |
| 无活动集合及回收关系正确判定 | 真实SQLite核32条分页样本、活动子集合、混合归属、回收题录、集合回收／恢复／清理；未知关系在true及false中均明确诊断。 |
| 人和Agent共用查询及保存搜索 | 实际RPC、受控模型工具响应核查询、错库、排队及最终外发撤权；保存定义重启后动态查询，材料字节、隐藏成员及原身份保持。 |
| 实际导航和整理可用且保稿 | 两宿主通过预设确认、真实范围、跨页组合保存、原批量加入集合后退出结果、题名草稿及未发指令保持。 |
| 原定位返回及搜索不退化 | 新路径第2页页外定位返回、两端草稿，以及原相关文献4场景和原高级搜索长场景，两宿主均有通过证据。 |

## 实际验证

Linux、既有Node24／TypeScript／Playwright，隔离合成库，缓存根`/home/joshua/.cache/scholoom-unfiled-20261108/`；无真实用户库或模型调用。

- `kernel-red`：原实现对集合exists条件返回invalidRequest；`kernel-green`相同代表用例通过，32条样本先过滤再分两页，活动子集合不混入未分类。`kernel-source-trash`补核回收题录排除，同用例通过。
- `kernel-integrated`：5个受影响领域／契约／RPC文件共31项，首轮30项通过；唯一失败为旧迁移测试仍期望最新库v12，实际库已在上一片升级至v13。核`catalog.ts`既有迁移代码后只修正该断言及过时测试名，原迁移前副本、身份、正文及键保护断言保留；`kernel-migration-fixed`通过。
- `kernel-orphan-red`复现未知集合仅被判已归类、无分类查询静默空结果；修复后`kernel-orphan-green`通过，true／false都沿原成员投影返回notFound。最终`kernel-final`的5文件32项全部通过。

  ```sh
  node_modules/.bin/playwright test --config playwright.kernel.config.ts tests/kernel/library-search.spec.ts tests/kernel/library-search-protection.spec.ts tests/kernel/catalog-context-contracts.spec.ts tests/kernel/library-collection-trash.spec.ts tests/kernel/library-search-rpc.spec.ts --output /home/joshua/.cache/scholoom-unfiled-20261108/kernel-final
  ```
- 首轮UI `ui-first`两宿主4项均因测试对下拉框使用getByLabel精确匹配而失败；页面实际有对应combobox，改用可访问角色定位，不改变产品语义。测试类型检查的可选数组下标已改明确存在题名。
- `ui-path`Browser主路径通过：预设及未应用稿确认、跨页组合保存、真实工作台范围、原页定位返回、两端草稿、原批量加入集合后退出和搜索重开。第二项失败暴露普通快查的延迟值清空又触发第二次结构化请求，首请求错误被后续成功遮蔽；预设现同步清空query与activeQuery，保持原选择键。
- `product-build.log`、`product-final-build.log`及`product-review-build.log`均构建成功；最后审查修复的`product-accepted-build.log`构建成功，已冻结运行最终UI，不以前轮产物宣称最终通过。
- 冻结产物`ui-final`的14项首轮13项通过：新增两宿主4项、原相关文献8项及Electron原高级搜索通过。Browser原高级搜索在展开长条件后重复点击已由Home键选中的首行，鼠标被滚动区边界拦截；删除重复点击，改核首行实际已选，保原选择、范围及后续业务断言。`ui-search-fixed`两宿主重跑该长场景均通过，含原失联回执核查、内核重启与动态搜索。

  ```sh
  SCHOOLOOM_UI_DATA_DIR=/home/joshua/.cache/scholoom-unfiled-20261108/ui-final-data SCHOOLOOM_UI_PORT=6493 node_modules/.bin/playwright test --config tests/fixtures/library-unfiled/playwright.config.ts --output /home/joshua/.cache/scholoom-unfiled-20261108/ui-final
  SCHOOLOOM_UI_DATA_DIR=/home/joshua/.cache/scholoom-unfiled-20261108/ui-search-fixed-data SCHOOLOOM_UI_PORT=6493 node_modules/.bin/playwright test --config tests/fixtures/library-unfiled/playwright.config.ts --grep 'structured search and saved definitions' --output /home/joshua/.cache/scholoom-unfiled-20261108/ui-search-fixed
  ```

- `node_modules/.bin/tsc -p packages/protocol/tsconfig.json`、library构建、desktop及tools的`tsc --noEmit`通过。13个变更代码／测试／夹具文件的Biome通过，架构14模块／351文件／0 findings，OpenSpec严格检查及diff检查通过。协议和库仅新增查询条件，没有依赖清单、锁文件或数据迁移变化。
- `ui-visual`补充两宿主真实横向／纵向鼠标滚动及纯预设截图，完整主路径均再次通过；版本／附件列和导航下方保存搜索可达，纯预设有当前态，组合题名后按设计不误标为纯预设。三个分组共覆盖14个唯一双宿主测试场景，未把重复通过累计为新增覆盖。

  ```sh
  SCHOOLOOM_UI_DATA_DIR=/home/joshua/.cache/scholoom-unfiled-20261108/ui-visual-data SCHOOLOOM_UI_PORT=6493 node_modules/.bin/playwright test --config tests/fixtures/library-unfiled/playwright.config.ts --grep '未分类题录跨页' --output /home/joshua/.cache/scholoom-unfiled-20261108/ui-visual
  ```

- 真实接线为原工作台组件、session、客户端WebSocket、共同领域及SQLite；UI的RPC gate只延迟／拒绝指定响应，领域和组织没有业务替身。Agent的远端模型边界使用现有受控模型服务器，不作为真实科研模型效果验收。
- 画面位于`ui-visual/library-unfiled-未分类题录跨页搜索保存、定位返回及真实整理保留原稿-ui-{browser,electron}/`：`unfiled-preset.png`、`unfiled-light.png`、`unfiled-dark.png`、`unfiled-narrow-dark.png`、`unfiled-table-right.png`及`unfiled-navigation-bottom.png`。浅深实际主题有断言，960窄窗折叠左栏，键盘焦点和Enter定位返回实跑通过。原静态夹具teardown已完成，6493无监听，五轮UI隔离数据目录无残存关联进程。

## 审查与问题处理

独立只读审查发现两个P2：附加quickText后仍标预设，以及未知成员会被过滤从而掩盖notFound。前者按完整预设范围识别，包含空白quickText的字面过滤；后者在当前叶谓词保留缺失成员候选，原外层AND／OR和查询预算保持，由现有当前页投影诊断，无全库修复或宽查询。新增对应回归；审查者复核后确认两P2闭合，SQL和同步清空快查的静态复核通过，最终领域及双宿主回归通过。

视觉读取代理先查看Browser三主题／视口图，主线抽查宽深图。初看版本列和集合列表的截面疑似裁切，补实际滚动图后代理确认是既有省略及滚动边界，完整版本在右栏可读，没有错误遮挡。纯预设当前态沿原集合导航token；组合题名的高级结果不标预设符合本片契约。窄图右栏完整、定位焦点清晰。没有为此修改全局布局、列宽或主题系统。

## 未完成事项与下一步

本片无剩余实施任务或已知阻塞。笔记／附件统一未分类列表、完整标签选择器、My Publications、关系批量／拖放／合并及完整题录请求回执、Windows／macOS、干净安装和实际分发不在本片；完整基础库余项沿[基础计划](../../../.scratch/domain-development/library-foundation-plan.md)保留，不宣称完整C批或全部Zotero未分类条目完成。

本轮源码、正式测试及固定上游调查进入本change；缓存合成库、失败trace和构建／截图作为验证依据保留，不成为运行依赖。用户原有`artifacts/development-progress-2026-11-03_13-24-50.md`未修改。后续同步正式规格、归档和提交按用户授权另行处理。
