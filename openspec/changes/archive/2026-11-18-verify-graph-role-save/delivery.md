# 实际交付与交接

## 当前状态与成果

2026-11-18 在现有 F 和 C 工作树交付共同证明及审稿回复图 3.2。F 的 `resources.verifySave` 在协议、Harness IPC 和宿主间按活动执行绑定。项目域返回原修改元数据、已登记创建回执和实际关联。C 核对原修改或操作身份与冻结候选，文件保存和执行关联分别确认。故障情况下控制端可以只补原关系，图从同一 run 的等待继续。

共同证明随 C1 接入 dev 工作区。dev 的注册、保存、等待与接续回归 74 项通过，Browser／Electron 各 1 项通过。构建环境、命令和实际结果见 [C1 的 dev 接入复验](../add-review-response-planning/delivery.md#2026-11-18-dev-接入复验)。

## 实际验证

| 范围 | 命令与结果 |
| --- | --- |
| F 真实图 | `playwright test --config playwright.kernel.config.ts tests/kernel/research-graphs.spec.ts --fully-parallel --workers 2` 15 通过，包含错误依据、旧 run、跨项目及 HTML 历史材料不被登记。证据根 `/home/joshua/.cache/scholoom-role-save-closed-QX0Ztx`。 |
| C 审稿回复 | `SCHOOLOOM_REVIEW_TEST_ROOT=<独占目录> TMPDIR=<独占目录> playwright test --config playwright.kernel.config.ts tests/kernel/review-response-{persistence,graph,planning}.spec.ts --fully-parallel --workers 3` 41 通过。两例在真实写入后丢弃回执并令真实关联写入失败，补链前核查无写入，补链后继续原 run，原文件历史不增长。取消后启动新 run 不认领旧成果或补旧关联。证据根 `/home/joshua/.cache/scholoom-role-save-closed-sAcJFg`。 |
| 构建与契约 | Node 24.12.0、TypeScript 7.0.2、Playwright 1.63.0。两树直接调用现有工具完成 protocol／harness／kernel 构建、工具类型检查、架构检查、定向 Biome 和 `git diff --check`。Biome 留下沿用代码的警告。两份 OpenSpec 严格校验通过。 |

外部模型仅使用本地受控 HTTP；真实 worker、IPC、SQLite 和项目文件经过实际接线。重开指应用关闭后新建内核实例。首轮 C 曾缺独占缓存变量，局部夹具也需接证明查询。补齐后两例显示模型图的宿主启动会主动补关系，按图源码声明排除当前 run 后复验通过。

第一次用 pnpm 构建触发其自动依赖同步，两树已有依赖目录被调整。用内置补丁恢复本轮生成的锁文件差异，最终锁文件与原基线一致。后续直接执行已有工具，本轮未验证干净安装。

## 审查与问题处理

独立审查确认旧创建查询会隐式补链，完整 HTML 修改历史会登记材料上下文。修复改为只读已登记的原创建回执和文件修改元数据。复核另发现保存任务重入、取消后新 run、原图版本不可用三个边界；创建预查与恢复统一走只读查询，正常保存及最终交付都核当前 run，后台补扫按原 run 的登记判定，缺原版本保持待核。后者用两树现有及缺失图版本的登记查询自检。

## 未完成事项与下一步

C 的 prior 新调用、生产图登记和双宿主完成范围见 [C1 交付](../add-review-response-planning/delivery.md)。真实模型科研质量另行验收。关联回执本身未写入的异常沿设计保留控制端处置，缺依据的更新保持未知。
