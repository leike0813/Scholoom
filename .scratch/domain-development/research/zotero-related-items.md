# Zotero Related Items：语义、存储与回收清理

调查边界：Zotero `10.0.5`，固定提交 [`ca61760225d25191d0c65acbfd0c4f12a172d263`](https://github.com/zotero/zotero/commit/ca61760225d25191d0c65acbfd0c4f12a172d263)；该提交的 [`version`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/version#L1) 为 `10.0.5.SOURCE`，Git tag `10.0.5` 指向该提交，也是 `10.0.5` dereference 后的 commit。以下“源码”均指该提交；“测试”指仓库中的测试定义。本轮没有运行 Zotero，也没有安装依赖。

## 结论

证据等级：固定源码、官方文档及测试定义；未启动上游GUI，不作为实跑结论。

Related Items 是通用的 `dc:relation` 关联，可用于连接不同发表版本，但没有版本角色或版本元数据。官方文档承诺 A 与 B 互反，且不传递。实现上，UI 通过在 A、B 上各写一条出向关联来形成互反；底层的 `addRelatedItem()` 本身只写一侧，存储也是按 subject 分条保存。

回收（trash）只标记条目，不删除关系；恢复也保留关系。客户端本地永久删除路径 `eraseTx()`/`_eraseData()` 会清除对端指向该条目的关系，再删除条目本身，由数据库外键级联清掉该条目自己的出向关系。

## 已核事实

### 对象范围、同库与自关联

- 官方文档称关系可建立在同一 library 中任意一对 item 之间，跨 library 不允许；官方使用场景明确包含“不同版本的工作”。[related.md L3、L15](https://github.com/zotero/zotero-docs/blob/fc9722d986ac153efa65a6004dddab5bcc71764c/content/related.md#L3-L15)
- `addRelatedItem(item)` 只要求参数是 `Zotero.Item`，没有 item-type 白名单；它检查同库，跨库直接抛错。[item.js L1534-L1552](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/item.js#L1534-L1552) 测试也断言跨库调用抛错。[itemTest.js L2111-L2124](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/itemTest.js#L2111-L2124)
- 选择器没有启用 `onlyRegularItems`；树默认 `regularOnly: false`，所以 note、attachment 等非 regular 子条目可进入可选择集合。[relatedBox.js L157-L165](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/elements/relatedBox.js#L157-L165)、[selectItemsDialog.js L66-L93](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/selectItemsDialog.js#L66-L93)、[itemTree.jsx L919-L924](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/itemTree.jsx#L919-L924)。未找到直接关联 note/attachment 的专项测试；这是源码支持，不是本轮实跑结果。
- 自关联在同一对象时由 API 记录 debug 信息并返回 `false`，不添加关系。[item.js L1539-L1542](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/item.js#L1539-L1542) 未找到自关联专项测试。

### 互反、存储方向和传递性

- 官方文档明确：关联 A→B 时 B 自动关联 A；A→B、B→C 不会推出 A→C。[related.md L9](https://github.com/zotero/zotero-docs/blob/fc9722d986ac153efa65a6004dddab5bcc71764c/content/related.md#L9)
- UI 添加时在同一个数据库事务里调用两端 `addRelatedItem()` 并分别保存；删除时也同时移除两端。[relatedBox.js L180-L212](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/elements/relatedBox.js#L180-L212) UI 测试断言添加后双方 `relatedItems` 各有一项。[relatedboxTest.js L165-L184](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/relatedboxTest.js#L165-L184)
- 底层关联表以 `itemID, predicateID, object` 为主键，`object` 是 URI 字符串；没有对称边的唯一性约束或自动反向行。[userdata.sql L253-L262](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/resource/schema/userdata.sql#L253-L262)
- `relatedItems` 只取当前条目的 `dc:relation` 出向对象，不读取指向当前条目的反向行。[item.js L6400-L6415](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/item.js#L6400-L6415) 测试直接调用 `addRelatedItem()` 后只断言一侧有一条关系，也证明 API 本身不自动双写。[itemTest.js L2088-L2098](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/itemTest.js#L2088-L2098)
- 由此可得：通过正常 UI 创建的关联表现为双向；绕过 UI 只写一侧时，读取也只会在一侧出现。该后果来自上述源码，不是官方文档承诺。
- 源码没有遍历关联对象再展开下一跳；非传递性由官方文档明确，源码读取也只返回直接 URI。[item.js L6405-L6415](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/item.js#L6405-L6415)

### UI 添加、删除、导航与多选

- 官方 UI 路径：右栏 Related 的 Add 打开同库选择器；支持 Ctrl/Shift（Windows/Linux）或 Cmd/Shift（macOS）多选；点击已关联条目直达该条目。[related.md L5](https://github.com/zotero/zotero-docs/blob/fc9722d986ac153efa65a6004dddab5bcc71764c/content/related.md#L5)
- Related 面板按显示标题排序；点击行执行 `ZoteroPane.selectItem(id)`，切换到主 pane 并聚焦。[relatedBox.js L93-L132](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/elements/relatedBox.js#L93-L132)、[relatedBox.js L216-L222](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/elements/relatedBox.js#L216-L222)
- 每行在可编辑时显示 minus 按钮，移除操作同时删除两端关系。[relatedBox.js L134-L141](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/elements/relatedBox.js#L134-L141)、[relatedBox.js L197-L212](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/elements/relatedBox.js#L197-L212)
- 选择树默认允许多选，确认时取全部选中 item ID，Related 处理循环逐个建立双向关系。[itemTree.jsx L919-L924](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/itemTree.jsx#L919-L924)、[selectItemsDialog.js L171-L173](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/selectItemsDialog.js#L171-L173)、[relatedBox.js L180-L194](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/elements/relatedBox.js#L180-L194)。现有 UI 测试只覆盖选择一个条目；多选路径有官方说明和源码依据，无专项测试定义。

### 回收、恢复与永久删除

- 回收只向 `deletedItems` 表写入或删除条目标记，不触碰 `itemRelations`。[item.js L1996-L2026](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/item.js#L1996-L2026) 因此回收保留边，恢复也不会因恢复动作创建或删除关系。
- 展示层在“当前条目未回收”时过滤掉已回收的相关条目；当前条目本身已在回收站时不做这层过滤。[relatedBox.js L234-L250](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/elements/relatedBox.js#L234-L250) UI 测试覆盖了普通条目隐藏已回收对端。[relatedboxTest.js L117-L141](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/relatedboxTest.js#L117-L141)
- 客户端永久删除路径 `_eraseData()` 先查询所有以该 item URI 为 object 的 `dc:relation`，逐个移除对端关系并保存；随后删除 item 行。[item.js L5614-L5636](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/item.js#L5614-L5636) 删除自身行时，出向关系由 `itemRelations.itemID` 的 `ON DELETE CASCADE` 清除。[userdata.sql L253-L260](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/resource/schema/userdata.sql#L253-L260)
- 测试先建立双向关系，再删除其中一项，断言另一端 `relatedItems` 为空且其 `itemRelations` 行为 0。[itemTest.js L2308-L2323](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/itemTest.js#L2308-L2323) 这覆盖了“入向显式清理 + 自身出向级联清理”的组合。

## 适用条件

- 版本：Zotero `10.0.5`，固定提交 `ca61760225d25191d0c65acbfd0c4f12a172d263`。
- 上述“永久删除会清边”严格指客户端 `Item.eraseTx()` → `_eraseData()` 路径。
- UI 互反严格指 Related 面板的正常添加和删除流程；插件直接调用 API、导入数据或局部失败时可以出现单向数据。
- 正常 UI 只提供同库目标；数据层 API 也拒绝跨库 `addRelatedItem()`。

## 未核与边界

- **Scholoom现状**：本项目的`LibraryTrash`永久清理及`LiteratureCatalog.update`尚有关系生命周期缺口，详见[本片调查](../../../openspec/changes/add-library-related-items-workbench/investigation.md)。这是本地实现差异，不是另一个Zotero清理路径的调查结论。
- 没有启动 Zotero 做真实 UI 操作；对象类型、多选、导航结论分别来自源码、官方文档和测试定义。
- 未找到 note/attachment 直接关联、自关联、多选的专项自动化测试；这些行为不作“已实跑”陈述。
- 官方文档说明互反和非传递，但底层数据没有在数据库层强制双向；两者并不矛盾，适用条件不同。

## 主要来源

- 官方页面：[Related Items](https://www.zotero.org/support/related)，内容固定到文档提交 [`fc9722d986ac153efa65a6004dddab5bcc71764c`](https://github.com/zotero/zotero-docs/blob/fc9722d986ac153efa65a6004dddab5bcc71764c/content/related.md)。
- 固定源码：[`item.js`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/xpcom/data/item.js)、[`relatedBox.js`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/elements/relatedBox.js)。
- 选择器与存储：[`selectItemsDialog.js`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/selectItemsDialog.js)、[`itemTree.jsx`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/chrome/content/zotero/itemTree.jsx)、[`userdata.sql`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/resource/schema/userdata.sql)。
- 测试定义：[`itemTest.js`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/itemTest.js)、[`relatedboxTest.js`](https://github.com/zotero/zotero/blob/ca61760225d25191d0c65acbfd0c4f12a172d263/test/tests/relatedboxTest.js)。

## 对父任务的直接含义

Related Items 的用户语义是通用且互反的关联，但持久化事实是两个有方向的 subject–object 记录；读取只靠当前条目的出向集合。回收保留关系，客户端永久删除`eraseTx()`清理关系。Scholoom应复用自身权威实现这些行为，不需要照搬上游存储或单向底层API。
