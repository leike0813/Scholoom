# 可复用包的版本化分发与升级

## Why

基础库四包已经发布过正式版本，其余消费路径主要在仓外使用本地 tarball 验收。多个仓库若要依靠自己的锁文件按需安装并升级，还需要核对同批版本、实际下载来源、随包资源和旧数据在升级后的可用性。

## What Changes

从已验收的独立文献库路径构建 `@scholoom/library`、`@scholoom/broker`、`@scholoom/platform` 和 `@scholoom/protocol` 的统一 `0.1.1` 闭包，通过 npmjs 公开分发。在干净仓库按精确版本安装并升级隔离文献库。其余十二包保留本地候选和既有验收记录。

## 完成判据

各消费仓库可从同一批已分发版本重建锁文件，实际运行所选路径。用已发布的基础库 `0.1.0` 生成隔离样本，升级后按原身份读回题录、托管附件并核对权限和字节。记录真实版本、平台、来源与可修复的部分发布状态。

## Capabilities

### Modified Capabilities

- `development-foundation` — 多个产品按版本选装同批配套产物并独立升级。

## 决策与授权依据

[分发决议](../../../.scratch/reusable-workbench/issues/06-delivery.md#answer)确定独立库四包的公开渠道。维护者在本次执行中明确要求「不发布私有包，发布公开包」，授权范围为上述四包和对应源码。
