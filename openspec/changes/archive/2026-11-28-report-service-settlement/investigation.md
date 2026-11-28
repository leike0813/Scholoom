# 调查依据

原受保护安装的生产认证探针读到 185 条持久停止记录，运行和排队均为零，约 2.3 秒读完整库存，约 75 秒未收到关闭回执。相同时段，系统管理者的子进程反复执行 `systemctl daemon-reload`。证据见 [独立编辑器交付记录](../standalone-editor-consumption/delivery.md)。

```mermaid
flowchart LR
  inventory[IsolatedReports 初始化] -->|逐项核查停止记录| release[systemReport.release]
  close[closePrepared] -->|等待同一工作队列| release
  release -->|零个或多个原对象| originals[cleanupObjects]
  originals -->|当前无条件执行| reload[systemctl daemon-reload]
```

调用源见 [隔离提供者](../../../packages/platform/src/isolated-reports.ts)及[系统适配器](../../../packages/platform/src/system-report-os.ts)。现有 `retired` 会用原持久凭据核对启动身份与 cgroup，`cleanupObjects` 会读取原固定文件并核对内容。二者都通过后仍应观察 PID1 的两个单元。只读 systemd 探针表明，不存在的 service 为 `not-found`，同形状的内建空 slice 为 `loaded`，两者均无 fragment、覆盖、job、invocation 或 cgroup。可复用 `vacantSystemUnit` 区分内建空 slice 与残余的已加载对象。

同机冻结的 `2dabbcb` 和当前产品主样本都在首批数据输出阶段暂停，进程持续约 5.6 秒。仓外轻样本和产品 selection 样本可以完成报告互动。真实 Chromium 记录显示 start 已写入，随后轮询在首帧前收到 C 的数据通道关闭错误。使用产品原样字节和合成授权通过同一受保护安装复现，排除实际项目授权作为失败的必要条件。

将已安装的 `program.bin` 和新候选的 `program.bin` 分别放到普通进程，向二者输入同一产品夹具。已安装程序在启动解析清单时报告 `invalidRequest`，候选发送两帧和 ready。只从同一合成清单中去掉库附件引用的 `libraryId` 后，两个程序均发送两帧和 ready。当前资源契约已在 `4a8ef7a` 引入此属性。源文件、数据通道和授权以真实受保护复验为准，普通进程对照只定位程序和输入的兼容性。
