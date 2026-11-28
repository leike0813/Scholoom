# 实际交付与交接

## 当前状态与成果

`system-report-os.ts` 在原停止或未启动核查之后，检查固定文件、两个单元的有效状态及 cgroup。状态已结清时跳过系统变更。PID1 仍有原配置时，继续原清理路径。关闭期限保持 75 秒。范围和关系见[设计](design.md)。

旧报告程序不识别库附件引用的 `libraryId`。新程序从当前契约重建，安装自检包含带库身份的合成来源。新安装的 `service.mjs` 和 `program.bin` 均与候选清单一致。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| 生产 OS 适配器回归 | `node --experimental-test-module-mocks --test tests/fixtures/report-system-service/os-check.mjs`。旧实现重现已结清对象仍执行 reset、sync、reload。修复后 6 项通过，涵盖原范围、已结清、残余配置、待处理 job 及 cgroup 身份不符，OS 副作用由替身记录。 |
| 内核报告组 | `system-report-manager`、`system-report-controller`、`isolated-report-provider`、`isolated-report-system-records` 共 58 项通过，21 项因未配置旧用户 scope 的真实 OS 组而跳过。`isolated-report-data` 的 17 项实际 FIFO 验证通过。 |
| 系统单元及离线三包 | `node --test tests/fixtures/report-system-service/unit-check.mjs` 5 项通过，`node --test tests/fixtures/report-system-service/check.mjs` 4 项通过。后者包含受保护候选构建、预览和非管理员安装拒绝。首次执行读到仓库内旧的 editor 生成文件，重新编译 editor 后通过。最终候选在 `/home/joshua/.cache/scholoom-report-system-service/bundle-OBhLvg/bundle.json`，离线结果在同一 cache 的 `offline-JKY0vr`。 |
| 静态检查 | platform 与 editor TypeScript 编译、修改源文件的 Biome、工作区 `pnpm --config.optimisticRepeatInstall=false check:architecture` 与两个 OpenSpec 严格校验通过。架构有 4 条生成入口相对导入提示，0 条发现。冻结验证副本的架构扫描命中了旧候选留下的 `editor-ui/src/visual.ts`，已在不含该文件的实际工作区复核。 |
| 主样本与真实受保护服务 | 普通账号探针 `/var/tmp/scholoom-report-first-frame-P0L1Lh.mjs` 复用主报告 HTML、JS、CSS 和从 Chromium 采集的 CSS／事件属性。用真实安装 C/M/P 运行，但 K 使用合成授权。10,940 字节的 start 用时 216 ms，随后收到 3,070 和 232 字节的渲染帧及 ready。原实例已确认停止，旧安装的整体关闭仍超时。 |
| 真实 Chromium 和原样字节 | 在 `~/.cache/scholoom-report-product/run-rpc-check-ee02Cx/observed.jsonl`，11,004 字节的产品 start 成功，8 次空轮询后在首帧前出错，真实授权均已返回。原样三文件加合成授权仍复现，原实例取得停止确认，整体关闭超过 75 秒。见同一 cache 的 `first-frame-exact-658Ebn/exchange.jsonl`。 |
| 清单字段单变量对照 | 普通进程分别执行现有安装与候选的报告程序。原样清单上旧程序报 `invalidRequest` 并退出，候选发送两帧及 ready。仅从合成输入删去 `libraryId` 后，二者均就绪。日志在 `/var/tmp/scholoom-report-program-comparison-5GHnVC/result.log` 和 `/var/tmp/scholoom-report-library-ref-yodpmB/result.log`。新候选的报告程序和服务入口与已对照字节一致。 |
| 新受保护安装 | 管理员安装 `ce327ed9-8ea5-456b-becc-fafdca688d9d`。合成库身份的真实 K/C/M/P 自检取得 render、ready、state、select，最后 `stopConfirmed: true` 且容量归零，证据在 `~/.cache/scholoom-report-system-service/acceptance-Zvazvh/result.json`。重接读到自检留下的 1 条停止记录、无活动或排队，关闭 ACK 用时 91 ms，见 `~/.cache/scholoom-report-product/settlement-kpgnky/inventory-before.jsonl`。 |
| Scholoom 产品 | 使用新安装运行 `tests/fixtures/report-product/run.mjs <installed.json> product`，静态产品的 Chromium 和真实 Electron 各通过一项，两个内核正常退出。核对真实库来源、显式发送、Agent 写回、原版草稿、新会话、自动更新及撤权。外部模型响应由本机夹具控制。证据为 `~/.cache/scholoom-report-product/run-6eja0P` 的 `product.log`、`kernel-stop.json` 与两宿主附件。 |
| 仓外报告与历史库存 | 用仓外安装的编辑器及外壳 tarball，向 `playwright.consumer.config.ts` 传入新安装的 `installed.json`，Chromium 和真实 Electron 各通过一项。关报告和撤权均取得原实例停止回执，两个 Node 宿主正常退出。随后认证重接读到 21 条全部已确认停止的记录，活动／排队为零，关闭 ACK 用时 1,906 ms。systemd 记录对应的 C 和 M 均退出，观测窗口未见该 M 请求 reload。见 `~/.cache/scholoom-report-product/settlement-kpgnky` 的 `consumer.log`、`consumer-results`、`inventory-after.jsonl` 与 `inventory-systemd.log`。 |
| 产品选择和容量 | `run.mjs <installed.json> selection` 的 Chromium 和真实 Electron 各通过一项，整轮退出码 0 且内核最终停止。两份 RPC 观察都无 `session.send`。例子覆盖保留原选择及整批拒绝超限或未知对象。证据在 `~/.cache/scholoom-report-product/run-6XmpXp`。完成后再次认证重接，27 条记录全部确认停止，活动和排队均为零，关闭用时 2,430 ms，见 `settlement-kpgnky/inventory-final.jsonl`。 |

## 审查与问题处理

独立复核检查了只读分支的停止凭据、PID1 状态和范围条件。根据复核补验 cgroup 身份不符，以及 PID1 仍加载原配置但 `NeedDaemonReload=no` 的情况。

## 验证范围

新安装使用独立账户、socket 和记录目录。旧安装的 185 条历史记录保留在原配置。Linux x64 上单次实测的最大库存为新安装的 27 条。消费方验证见[独立编辑器交付](../standalone-editor-consumption/delivery.md)。
