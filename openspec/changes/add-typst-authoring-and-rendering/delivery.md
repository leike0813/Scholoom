# 实际交付与交接

## 已接入的业务路径

工作台可以编辑项目中的 `.typ`，用“并排排版”打开同稿 PDF，保存后重新编译。QMD 的两个 PDF 引擎均经 Quarto。Typst 路径将 Quarto 中间稿放在任务私有目录，由固定的 Typst 0.14.2 程序生成 PDF。两个引擎分别保存最后成功成果，导出从选定引擎的成果读取。协议沿用原 PDF 历史入口。

包获取和排版按[规格状态图](specs/manuscript-rendering/spec.md)分开。工作台获取单个精确版本，内核核对人工身份与项目写权限，校验归档后发布到项目私有目录。编译程序只获得本次输入和已批准的包。文稿的动态资源通过项目材料接口重新取用，发布前核对全部依赖的保存版本。

## 已执行的验证

- Linux、Node 24.12、Quarto 1.9.37、Pandoc 3.8.3、Typst 0.14.2。运行 `cargo test --release --locked --manifest-path packages/editor/native/typst/Cargo.toml`，10 个用例通过，包含动态 include、缺包、真实 PDF、字体、越界链接、超限和 plugin。运行 `node packages/editor/build-typst.mjs`，分发产物报告版本 0.14.2。
- 通过真实 `ManualApplication` 读回原生与 QMD 的 PDF 正文、引文书目，再将两份 PDF 导出并逐字节核对。失败后保留同引擎成功产物，QMD 临时文件未覆盖同名原稿。运行 `playwright test -c playwright.kernel.config.ts tests/kernel/editor-runtime.spec.ts tests/kernel/typst-packages.spec.ts tests/kernel/editor.spec.ts`，56 项通过，1 项联网用例按默认设置跳过。
- 使用独立项目依次编译缺少 showybox 的中文稿、调用人工获取接口、重新编译并读回“科研结果 forty two”。两次编译的 `strace -f -e trace=connect` 均无 AF_INET/AF_INET6 连接，获取步骤单独联网。证据保存在本机 `~/.cache/scholoom-typst/acceptance-gZZ9IGOi/`。
- 协议与平台命令契约 4 项通过。既有进程准入等相关测试 14 项通过。Agent 授权用例的默认 5 秒等待在本机超时，单独使用临时 30 秒观察窗口复跑通过。合成模型仅用于该授权测试。
- Chromium 与真实 Electron 通过传统 Quarto／LaTeX 保存预览与导出，以及同一 QMD 切换引擎时延迟请求隔离，共 4 项。两种宿主使用本轮构建的 renderer、本地静态服务及隔离的真实内核。
- 双宿主均通过原生 Typst 的同标签双栏、草稿与已保存 PDF 区分、缺包后旧 PDF 保留、显式导出旧预览，以及 QMD 导出跟随所选引擎。显式设置 `SCHOOLOOM_TYPST_NETWORK_TEST=1` 后，分别从两个宿主点击获取真实 showybox 包，均自动重新编译成功。获取失败采用受控 RPC 拒绝，传递包缺失由 Rust 用例核对第二个精确坐标。宿主平台不可用在 Linux 替换能力声明进行验证，程序缺失通过指定不存在的编译器位置验证，两者都在创建任务前拒绝。
- 工作台、内核、编辑器与测试类型检查通过。Biome 对修改范围无错误，架构检查零发现，OpenSpec 严格校验和 `git diff --check` 通过。
- Chromium 和 Electron 的定向 `file-workbench`、`writing-editor` 回归 4 项通过，复核受限项目人工编辑、可视与源码共用草稿及已保存版本排版。真实内核也并发排版了同一 QMD 的两个 PDF 引擎，两个任务均成功且产物身份独立。

## 审查与问题处理

独立审查指出编译器模块和受理前平台检查缺项，现已接入两处。项目快照字节数在整个动态依赖重试循环中累计，动态依赖添加到与 job 共用的依赖数组，发布前逐项复核。幂等根据协议比较同一文件、格式和实际引擎，fileId 与其对应路径可以指向同一稿件。包获取回归覆盖取消等待者后仍有活动前驱、被替换的缓存路径以及缺失或不安全的 manifest 入口。

在浏览器窄视口，缺包提示曾将旧 PDF 的高度挤到零。现在双栏属于当前文件标签，排版区可单独滚动，缺包后的旧 PDF 仍可阅读和导出。测试同时核对只存在一个该稿件的标签。

## 平台验收

Ubuntu 26.04.1 LTS x64 上实际启动 Electron 44.5.1 目录包，工作台连接该包启动的独立内核后，通过其公开 client 请求运行三种路径。原生多文件 Typst 使用真实批准的 showybox 2.0.4、中文系统字体与 BibLaTeX，QMD 分别经 Typst 和 LaTeX 排版。三份 PDF 都经过页面文本核对及显式导出，取消单独的活动排版得到 cancelled。随后用该目录包的内核和同一隔离项目重跑三路排版，在 strace 令子进程全部 connect 返回 ENETUNREACH 的条件下，三份 PDF 再次导出成功。样本、完整输出和跟踪分别见本机验收目录中的 `pack-run-rMqkk9/project/`、`final-package-paths.log`、`final-offline.strace`。包内编译器 SHA-256 为 `42a0a2b2b5eca285df755da0ea122dc5c9439b037b22d4b4b666ba0d4a85b254`。

构建随包复制各 crate 自带的许可与通知，并保存锁文件和来源目录。对 488 份上游原文逐字节核对通过；其中 27 个依赖的 crate 压缩包缺少独立许可正文，来源清单已注明，公开分发前仍需核查其许可材料。

最终 renderer 和内核重新构建并打包至本机验收目录的 `distribution/linux-unpacked/`，再次实际启动后通过同组三路导出和取消。记录见 `distribution-test.log`，最终样张在 `pack-run-IN71sj/project/`。默认跳过的真实 Universe 获取用例已单独启用并通过。

macOS 继续依照内核公布的 managedExecution 状态处理编辑与历史成果。Windows 尚无本轮真实目录包运行证据。[任务清单](tasks.md)记录已取得的验收范围；未验平台保持续做。
