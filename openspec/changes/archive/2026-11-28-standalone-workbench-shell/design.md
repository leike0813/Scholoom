# 实现设计

## 变更总览

```mermaid
flowchart LR
    External["仓外 React 页面／Electron renderer"] -->|导航、文档视图、状态条目| Shell["@scholoom/workbench-shell"]
    Product["Scholoom Workbench"] -->|产品标签与布局内容| Shell
    Product -->|会话与成果| Agent["@scholoom/agent-ui"]
    Product -->|资源存取和草稿| Session["WorkbenchSession"]
    External -->|读取与显式保存| Documents["宿主文档存储"]
    Shell -->|离开视图请求| Host["当前实例的宿主回调"]
```

## 方案与接口

**布局和标签。** 包导出外壳组件、组／标签的布局操作和已有状态栏贡献接口。宿主按需填入左右栏及图标轨、中央标签内容和空态、停靠区的紧凑与展开内容。公共标签描述只约定视图 id、标题和渲染所需展示属性。宿主可按 id 渲染正文、标题动作及可选工具栏。正文、预览可以指向同一文档的不同视图。

组、顺序、活动组及活动标签组成一份布局值。宿主持有这份值，包提供操作和布局变化回调；产品可以整体切换到某项目已存在的布局。打开、激活、关闭、拆分和合并均按稳定身份更新这一份值。右组显式合并时保留两组内的相对顺序及仍有效的活动标签；拆分不可用时控件表达实际状态。针对仅剩右组后再拆分的情形，沿用唯一组身份，产品源码与预览并排也走同一组操作。侧栏宽高与折叠等瞬时呈现保存在实例内。

**宿主拥有文档。** Scholoom 保留共同标签与项目标签的分类、旧标签归一化、项目切换、临时标签固定、文档草稿与原保存依据。宿主映射资源到标签身份，向包提供内容及离开视图前的异步操作。普通外部宿主没有待同步工作时可直接完成布局动作。包只保留当前导航意图，完成后以源组、视图和当前布局核对。失败反馈由拥有草稿的宿主呈现。多视图合并等操作须先保护所有将退出活动状态的草稿；一次操作只提交一次布局变化。

```mermaid
sequenceDiagram
    actor User as 用户
    participant Shell as 工作台外壳
    participant Host as 宿主
    User->>Shell: 关闭当前文稿标签
    Shell->>Host: 按原视图身份同步草稿
    alt 同步成功且仍是原布局与意图
        Host-->>Shell: 已同步
        Shell->>Host: 提交关闭后的布局
    else 同步失败
        Host-->>Shell: 拒绝离开并显示原因
        Shell-->>User: 保留标签与草稿
    else 等待期间已切换项目或发出更新动作
        Host-->>Shell: 原操作完成
        Shell-->>User: 保留最新布局和焦点
    end
```

**呈现和依赖。** 迁移实例级状态栏服务、可见条目与布局；内置通知和信任弹窗仍由 Scholoom 贡献。快捷键只响应当前实例中尚未处理的事件；产品的页面级快捷键（包括正文没有焦点时）由其入口路由给该实例。展开时由宿主提供具体初始焦点，收起后回到该实例的触发控件。样式限于壳根及其可识别的元素，使用现有语义 token；产品继续从桌面主题映射取值，仓外仅引入包的 CSS 即有可读的系统／浅深主题。复用 PaneHandle 在指针移动时只更新本地 CSS 变量的做法。React／React DOM 由宿主提供 peer。通用外壳与 Agent 面板之间无依赖，二者由产品直接装配。[当前实现与复用依据](investigation.md)

## 文件变化

| 位置 | 变动 |
| --- | --- |
| `packages/workbench-shell/` | 新增 manifest、构建配置、公共类型、组件及局部 CSS；迁入通用布局、标签动作和状态栏实现。 |
| `apps/desktop/src/renderer/src/workbench/` | 修改 Workbench、tab-state、shell/TabGroups、shell/StatusBar 与侧栏装配；迁走 PaneHandle、状态栏服务与 Context 的通用部分，更新已有贡献者导入，移除重复实现。WorkbenchAgentPanel 和领域页面提供各自内容。 |
| `apps/desktop/src/renderer/src/styles.css`、`docs/ui-design/` | 收回已迁入包的布局规则，保留产品主题和领域样式。核对显式合并与组清空两种操作、快捷键作用域和空区域行为。 |
| `architecture.json`、根及 desktop 的 `package.json`、工作区锁文件 | 声明单向依赖、接入类型检查和现有构建，不引入新布局框架。 |
| `scripts/`、`tests/fixtures/` | 复用 pack-workspace 和前一阶段仓外安装方式。新增外壳候选入口与薄宿主夹具，宿主仅含自有窗口／页面、两个文档视图和可核对的存取。 |
| `tests/kernel/`、`tests/ui/`、`docs/development.md` | 调整现有测试及文档入口，补上仓外装配、迟到回执和多实例隔离的缺口。 |

## 验证与风险

- 从空目录按包名安装候选，编译类型与生产 renderer，检查实际包文件、许可证、锁、生产依赖树和 React 实例。宿主保留独立于视图的原稿与存储，确认拆分／合并只改布局，显式保存后重开能读回输入。浏览器与真实 Electron 加载同一构建，检查键盘、两个实例、浅深主题及窄容器实图。
- 产品检查复用 `tests/kernel/{tab-state,statusbar}.spec.ts` 及 `tests/ui/{workbench,statusbar,file-workbench,resource-opening}.spec.ts`。用实际隔离内核验证编辑、跨项目恢复与结果打开；产品模拟数据用例单列。核对撤权、旧资源和保存失败仍由原领域反馈。草稿冲突与焦点保护应检查真实用户可见结果。
- 冻结构建可沿[双宿主产品夹具](../../../tests/fixtures/report-product/server.mjs)提供静态资源。交付记录区分真实文档读写、受控响应及实际平台。跨进程布局持久化、编辑器候选打包和公开发布各有独立目的，本次仅验收外壳。
