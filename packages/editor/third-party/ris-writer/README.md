# RIS writer 的固定复用来源

本目录随独立 writer entry 分发，记录实际使用的六包闭包。库／工作台 RIS 导出经固定受管入口执行；Linux开发产品路径与三平台分发验收分别记录。

| 包 | 精确版本 | 上游来源及许可 |
| --- | --- | --- |
| @citation-js/core | 0.9.0 | [固定提交](https://github.com/citation-js/citation-js/tree/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/core)，MIT，原文见 citation-js.LICENSE |
| @citation-js/plugin-ris | 0.9.0 | [固定提交](https://github.com/citation-js/citation-js/tree/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/plugin-ris)，MIT，同一仓库原文见 citation-js.LICENSE；项目唯一补丁保留原 text writer，修复 ID 截断及70个 UTF-16单元自动折行 |
| @citation-js/date | 0.5.1 | [发布元数据指向的 manifest](https://github.com/citation-js/date/blob/fb39b251c731bb08cba64ea5e93e3b1adcf06d86/package.json)：license=MIT、author=Lars Willighagen |
| @citation-js/name | 0.4.2 | [发布元数据指向的 manifest](https://github.com/citation-js/name/blob/5f9c40db372eec65913344e8b6815be4de3c26ca/package.json)：license=MIT、author=Lars Willighagen |
| sync-fetch-undici | 0.7.1 | [官方仓库](https://github.com/larsgw/sync-fetch)，MIT，归档原文见 sync-fetch-undici.LICENSE |
| whatwg-mimetype | 5.0.0 | [固定提交](https://github.com/jsdom/whatwg-mimetype/tree/7614048e8bc775796bdaf623cdfe28c4b97fdab9)，MIT，归档原文见 whatwg-mimetype.LICENSE |

date/name 的对应发布包及上述源码树没有独立 LICENSE 或明确版权行。作者字段仅作来源事实，不作为版权声明，不借用其它包的版权人或年份。MIT 的标准条款见 [OSI](https://opensource.org/license/mit)及[SPDX](https://spdx.org/licenses/MIT.html)；附录 MIT-standard.txt 是标准授权／通知条件／免责条款，不冒充上游随包提供的许可证，也不填入版权占位项。

name 的[固定 input 源码](https://github.com/citation-js/name/blob/5f9c40db372eec65913344e8b6815be4de3c26ca/src/input.js)记录三份外部词表来源，npm 0.4.2 的 `lib/input.js` 保留词表，但没有保留这些来源注释；固定 Babel 配置为 `comments:false`。后缀及姓氏粒子表来自[JavaScript Name Parser 的固定提交](https://github.com/joshfraser/JavaScript-Name-Parser/blob/7cf29b8c20329a5150249f2c3736941f3febba79/parse-names.js)，其源码、README 和 manifest 声明 Apache 2.0，并说明基于 Josh Fraser 的 PHP Name Parser、由 Mark Pemburn 移植。name 源码记录取用日期2017-09-10；后缀数组增加 JavaScript 字面量 `'Ph\\.D'`，粒子表调整大小写。[Apache 2.0 官方正文副本](Apache-2.0.txt)与[来源及修改核查记录](name-parser-SOURCES.md)随本目录分发；后者由本项目整理，不是上游原通知或上游 NOTICE，也不表示修改文件通知、归属保留及全部许可条件已经满足。包级 MIT 声明不替代外部来源条件。

称谓表被 name 源码标注为改自 [Boing Boing 原链接](https://boingboing.net/2004/04/28/brit-airways-honorif.html)。本次原页返回403，没有取得其授权或归属条款，不能推定其许可。date 0.5.1 归档含 `lib/formats/edtf.js`，所指提交的完整树没有对应源码路径；入口 `lib/index.js` 没有直接引用该文件，这不说明所有调用路径或文件来源已查明。发布归档完整性与官方元数据对应，未宣称逐文件等同于源码提交。

版本专属版权通知、name 外部来源条件和 date 完整源码对应关系仍是对外分发前需核清的限制。上述一手材料及准确归档的静态比对见书目变更的 investigation；现有开发运行与内部目录包验证不解除这些限制。

模块仅从固定 CSL 对象数组加载已声明的 CJS main，不接受 URL 输入探测、插件或调用方配置。warnings 的 candidateRoundTrip 比较来自 Citation.js 自带 reader，可能同时反映 writer 损失和 reader 归一；不称为独立无损证明。受管产品路径另用独立 Pandoc reader 读回，日期和空白归一单独报告。普通内核只取得固定 entry URL，不因此加载六包。
