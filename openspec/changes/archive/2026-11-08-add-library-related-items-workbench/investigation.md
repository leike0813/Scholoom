# 调查依据

## 当前事实与复用选择

基线`4a8ef7a`，上一轮独立附件已由外部提交归档。本轮为只读代码及上游调查，没有执行产品、测试、构建或模型。

| 依据 | 已核事实及复用 |
| --- | --- |
| `packages/protocol/src/library-source-contracts.ts`、`library.ts` | `relatedIds`是最多100项的通用题录身份，没有版本关系类型；原`library.update`整组更正，同源协议已接入GUI和领域端口。 |
| `packages/library/src/catalog.ts:882` | 原update按题录修订事务保存完整草稿，逐端保存互反关系、历史和修订，不限制双方发表版本。已有的版本关联只是通用关系的一种用途。 |
| `LibraryTab.tsx:738`及原详情分区 | 候选只取当前页，页外既有关联显示未取题名；没有查找和定位。`chosenRelated`与metadataText、集合及标签共用同一草稿和saveDetail，必须继续复用。 |
| `catalog.ts:920`、`trash.ts` | update对旧新关系并集调用活动source读取；回收对端即阻断普通编辑，甚至无法移除此关系。回收保留relatedIds，永久清理当前未维护对端。 |
| `tests/kernel/literature-catalog.spec.ts:199` | 已有预印本和正式版关联测试，只有创建及反向存在断言；没有完整移除、回收和界面关系覆盖，宜扩展而非重写该套测试。 |
| `tests/kernel/library-trash.spec.ts`、`tests/ui/library.spec.ts` | 已有回收、恢复、副本和统一草稿测试，可补有关系的代表场景。静态产品服务、双宿主及RPC gate均可复用。 |

固定Zotero 10.0.5提交及官方文档依据见[调查记录](../../../.scratch/domain-development/research/zotero-related-items.md)。正常UI的Related Items为同库互反、非传递关系；普通关联区隐藏已回收对端，回收保留关系，永久删除清理对端。主线已独立取回`item.js:5614–5636`及`relatedBox.js:234–250`核对永久删除与隐藏逻辑。上游支持note和attachment参与关联，但本项目尚无统一跨这些对象的关系模型，本片只完成已有题录关系路径，不把该差距标为完成。

```mermaid
flowchart LR
  Page[主列表当前页] --> Picker[现有关联复选框]
  Source[当前题录relatedIds] --> Placeholder[页外身份占位]
  Picker --> Draft[唯一题录草稿]
  Draft --> Update[library.update条件保存]
  Update --> Active[读取全部新旧对端且要求活动]
  Active --> Both[双向数组 历史 修订]
  Trash[对端回收] --> Block[普通编辑被活动检查阻断]
  Active --> Block
  Purge[永久清理对端] --> Dangling[现有活动题录遗留指针]
```

## 影响方案的未知项与实验

没有必须通过新原型才能决定的技术未知项。关系语义、旧数据形状及界面缺口均已足够选择方案。回收和永久删除缺口来自静态调用路径，尚不称为已实跑复现；实施先用真实SQLite和原测试固定失败，再修复。

原library.update没有稳定请求回执，本片复用其条件保存；不会把题录状态相同推断为某次未知请求已确认，也不新增自动重放。关联选择只改统一草稿，丢响应时保原修订及草稿，由显式重读核对当前事实；本片不承诺附件／集合专用编辑那种原请求回执查询。扩大整个题录保存机制不是本片的前置。

## 结论与承接

复用relatedIds、原update、唯一题录草稿、library.list/get、原回收及备份路径；不新增关系表、schema迁移或独立关系写入仓储。界面增加有界候选和直接定位，底层只集中修正现有关系维护。旧悬空关系不按题名、DOI或当前库重绑；有删除事实与无依据异常分别表达，显式移除才能清除旧未知指针。实际原子性、隐藏关系保留、两端容量和双宿主草稿验收由tasks承接。
