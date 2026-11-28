# 实现设计

## 变更总览

```mermaid
flowchart LR
  C[IsolatedReports] -->|原停止记录| M[systemReport.release]
  M -->|核对凭据和原文件| Files[系统文件与 cgroup]
  M -->|读取两个原单元状态| PID1[systemd]
  M -->|仍需清理时执行原操作| PID1
  K[产品报告视图] -->|现有数据交换| Data[受保护报告数据通道]
```

## 方案与接口

保留系统管理者的清理顺序及数据权威。只有已有停止或未启动核查通过、无待删除对象，并且两个单元都通过 `vacantSystemUnit` 的原始 PID1 状态检查，才直接返回。内建空 slice 允许处于 `loaded`，其余属性仍须为空且 unit 不能要求重新加载。中断清理沿原重置、删除、同步和重新加载。保留记录、原范围识别、关闭期限以及当前 wire 契约。

报告程序与当前资源契约一起构建。安装验收使用带显式库身份的合成来源，确保该程序能解析当前报告清单。真实授权仍由宿主复验。

## 文件变化

- `packages/platform/src/system-report-os.ts` 增加已结清对象的只读返回路径。
- `tests/fixtures/report-system-service/os-check.mjs` 复用生产适配器和 OS 替身，验证已清净与残余 systemd 配置两种路径。
- `tests/fixtures/report-system-service/run.mjs` 和该目录的开发说明更新安装后的合成启动验收，覆盖带库身份的当前报告清单。
- 更新两个变更的交付记录，供后续安装及验证接续。

## 验证与风险

先运行适配器回归、系统控制相关测试、类型及架构检查。以现有准备脚本构建离线候选。真实验收分别覆盖有历史库存的关闭和主报告首帧，对照已通过的轻样本，确认回执、PID1 状态和产品实际操作。既有受保护安装由管理员控制，离线通过只证明候选和该测试边界。
