# 变更提议

## Why

共同题录库已有摄取、修订和正式引用键权威，但普通用户还不能直接导入 BibTeX／RIS、导出所选 CSL 题录或用明确 CSL 样式复制引用和生成书目。项目编辑器已有受管 Pandoc 和资源读取，重复在工作台解析格式会制造另一份规则。本变更把格式转换和排版复用到库操作中，保持共同授权、逐项摄取及文件保护，并明确格式表达损失和实际工具缺项。

## What Changes

- editor 提供有界格式转换、明确本地 CSL 及语言的纯文本引文／书目渲染，复用受管命令；项目书目支持 RIS。
- library 的共同摄取接入格式选择，候选键经 commitRecords；所选已保存题录的格式输出与引用渲染通过 broker 使用 editor。
- 现有库管理与工具栏接入导入、引用、书目及下载，GUI／Agent 共用权威。
- 不改库 schema／migrations，不涉及笔记、去重、在线摄取和插件原值导出。RIS 导出复用经用户单独授权、固定六包及唯一补丁的成熟 writer，经共同受管入口执行并独立读回，损失来源明确。

## 完成判据

中文、多作者、DOI、日期与正式引用键的独立样本可实际转换与入库；候选键冲突不覆盖；导出报告损失且已有文件受保护；无效输入、CSL 和转换器不可用可诊断。浏览器／Electron 从当前选择生成、复制引用和书目并切换样式；相关内核、类型、架构和构建检查有实际记录。

## Capabilities

### Modified Capabilities

- literature-catalog：格式摄取、候选键、所选题录输出与样式引用。
- manuscript-rendering：受管书目转换和明确 CSL 渲染。
- workspace-editor：项目 RIS 书目读取与接续。

## 决策与授权依据

本轮用户明确授权在 zotero-ecosystem 直接规划、实施、必要隔离测试和本分支提交；不操作 dev／其他树、不 push、不归档。依据 library-foundation-plan G、领域 #02／#08、模块依赖决议及现有正式规格。RIS writer 缺口按用户已允许的依赖缺口处理；不安装依赖。codebase-design 采用本机 /home/joshua/.cc-switch/skills/codebase-design/SKILL.md 副本。
