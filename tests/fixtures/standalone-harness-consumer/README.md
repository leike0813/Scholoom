# 独立 harness 消费验收

用 Node 24 和 pnpm 11，从项目根目录构建候选。

```sh
candidate_dir=$(mktemp -d)
pnpm harness:pack "$candidate_dir"
```

分别在仓外的两个空目录建立 ESM 消费包。复制本目录的 `evidence.mts` 以及对应的宿主和 worker 文件。终端宿主还需复制 `tests/model-server.ts`，这是仅监听回环地址的 Anthropic 协议替身。把候选 tarball 复制到安装目录，在各自的 `pnpm-workspace.yaml` 中加入 `packages: []`、`allowBuilds: { better-sqlite3: true }`，并通过 `overrides` 把使用的 `@scholoom/*` 依赖指向同批 `file:./*.tgz`。用 `candidate.json` 的版本声明直接依赖。

- 终端直接依赖 `@scholoom/harness` 与 `@scholoom/models`。
- 草稿宿主直接依赖 `@scholoom/harness` 与 `@langchain/core@1.2.17`。

两边使用相同的 TypeScript 7.0.2 和 Node 24 类型声明。安装后分别执行下列命令，将 `terminal` 换成 `draft` 即可运行草稿宿主。

```sh
pnpm install
pnpm list --depth Infinity --prod --json > dependency-tree.json
pnpm exec tsc --module nodenext --target es2023 --strict --skipLibCheck --types node --outDir dist ./*.mts
mkdir evidence
env -u NODE_PATH node dist/terminal.mjs evidence
```

保留两个锁文件、生产依赖树和 `evidence/result.json`。终端核对模型实际读到的材料与保存的摘要。草稿宿主核对自有适配器收到未保存内容、工具限制、请求预算、取消和会话接续，并读取磁盘旧稿确认其内容。
