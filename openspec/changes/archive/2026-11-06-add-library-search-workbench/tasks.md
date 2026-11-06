# 执行任务

按[design](design.md)在主工作区推进。实施与验收证据见同目录delivery；本文件为唯一进度表，不恢复常驻工作树或另建账本。主Agent负责接口定案、library迁移与公共接线、跨模块整合和最终验收；以后如委派有界辅助工作，先明确不重叠的写集，不将当前规划当作新增依赖／服务／模型／Git操作授权。

## 1. 可独立调用的题录查询

- [x] 1.1 在protocol提取原来源叶schema并保持原导出，落单源搜索叶schema／能力目录及library.search、保存搜索五操作，增加可区分的结构化选择range；派生类型和生成映射保持一致且无聚合回环。核4层／64节点／16KiB、非法字段／操作／值、原快速range及64KiB选择预算，复用catalog-context-contracts测试，不写静态规格文本断言。
- [x] 1.2 在library实现CatalogQuery及Catalog.search，旧list委托同一模块并保持原DTO和语义；共享附件登记／分析状态表达，参数化SQL过滤排序后分页。扩literature-catalog及新增library-search表驱动用例，验证design字段语义、Unicode与字面值、日期、状态／回收、稳定排序、页预算及库修订变化，结果来自事先列明的独立样本。
- [x] 1.3 用真实better-sqlite3的1千／1万条代表题录测查询成本及同进程事件循环延迟，记录硬件／冷暖／输入与首轮基线，在必要优化前固定本片门槛并完成相同条件复验。不能仅以返回页有界认定扫描成本通过，未达门槛先按design局部调整并保留实际结果；工作台及完整内核的接线后测量由5.1承接。

## 2. 保存搜索与库保护

- [x] 2.1 实现SavedSearches、saved_searches表及v8→v9迁移、五操作和RecordReceipts两种搜索回执；精确收窄organization结果分派。真实库验证创建／更正／删除、可信操作者、修订CAS、已删身份不复活、集合失效、同请求异参／异种类、原请求结果未知核查及提交后通知，不复制第二套回执权威。
- [x] 2.2 扩library-record-migration及搜索持久化测试：合成v8库升级保原值／正式键／笔记／分析与迁移前副本；重启读回定义，备份后原搜索更正、独立恢复读回旧定义及新库只读身份、拒认原请求、新授权请求只改副本。代表性组织／原值回执、题录回收不误删搜索定义，原库后续成果保持。

## 3. 人工、Agent及工作台上下文

- [x] 3.1 在manual／architecture真实接线六操作并开放同源Agent工具，保project send、library read/write/send及新方法的明确库身份记忆；更新同段搜索工具说明并纠正失效RIS不可用声明。新增library-search-rpc覆盖真实broker／默认worker及受控外部HTTP，人工read可用而Agent send拒绝、排队后撤权／换库及恢复不外发，查询不启动分析或图。
- [x] 3.2 沿现有catalogSelection及上下文桥接完整传递已应用definition／排序／库修订和可选保存搜索依据，扩library-context、catalog-context-contracts及原catalog-selection代表。原range、100项选择／64KiB、主选及真实题录修订继续有效，不让未应用草稿、迟到页、仅搜索ID或其它窗口代替当前范围；旧task题录选择器保持。

## 4. 同一工作台的产品路径

- [x] 4.1 先更新docs/ui-design/README.md所属文献模式，再在原LibraryContents／Toolbar和所属CatalogSearchEditor接字段组、明确应用、排序及模式切换。复用useLibraryRead、navigation草稿、CatalogSelection与现有token，验证条件／排序切换重置分页且不丢题录更正和composer草稿，错误／空态可区分，不呈SQL／JSON配置。
- [x] 4.2 在原库导航接SavedSearchNavigation，完成分页摘要、读取／打开、保存为新搜索、更正／改名／删除和原请求核查；请求及后续编辑分开冻结，迟到回执不盖新草稿。库事件只刷新有界范围，不预执行全部搜索，不改会话接收者。
- [x] 4.3 新增tests/ui/library-search.spec.ts并复用原双宿主／上下文夹具，在固定静态生产构建下实际跑Browser和Electron：组合查询、排序、选择、保存、关闭／重启重开、动态新增命中、冲突／未知、删除及切项目后的草稿保护。核数据库和真实上下文，保首次失败／收尾证据；实看浅深／窄tab、键盘、焦点、滚动及折叠。所用profile／库／项目／端口隔离并只正常停止本轮自有执行。

## 5. 整合与交付

- [x] 5.1 主线核对实际文件及所有消费者，完成查询／保存搜索的独立契约、CAS／副本／权限审查与必要修正；按实际影响完成定向构建、tools／desktop类型、生成映射、architecture、Biome、OpenSpec与diff检查及性能复验。docs/development更新实际操作／诊断入口，文献计划只引用此change，不把F批全文／跨层缺口勾完成；无新增变更时不重复整组已绿测试。
- [x] 5.2 实际执行后获取delivery instructions，填写同一delivery.md，逐项对应proposal完成判据、命令／样本／首败／修复、真实内部接线与外部HTTP替身、独立审查及未验平台。只有必要结果、审查和记录都完成才勾本项；规划阶段保持未完成且不创建delivery。

## 续做入口

功能及必要回归已完成；最终状态和证据读取delivery。既有条件目录、页预算和回执规则以单源契约为准。原未跟踪进度工件保持，不纳入本change。若依赖不足，先核实际已有授权，不运行隐式安装器；Linux双宿主之外的平台与公开分发沿各自后续范围。
