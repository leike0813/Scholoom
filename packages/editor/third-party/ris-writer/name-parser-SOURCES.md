# name 姓名词表的来源核查记录

本文件由 Scholoom 整理，记录固定来源及已核实的修改，随 RIS writer 分发。它不是上游原通知或上游 NOTICE，也不表示全部许可条件已经满足；对外分发限制见 [README](README.md)。

`@citation-js/name@0.4.2` 的[固定 `src/input.js`](https://github.com/citation-js/name/blob/5f9c40db372eec65913344e8b6815be4de3c26ca/src/input.js#L38-L53)注明：后缀表及姓氏粒子表取自 [JavaScript Name Parser 的固定 `parse-names.js`](https://github.com/joshfraser/JavaScript-Name-Parser/blob/7cf29b8c20329a5150249f2c3736941f3febba79/parse-names.js)，取用日期为 2017-09-10，许可为 Apache 2.0。

该 JavaScript 源文件的开头四行原文为：

```text
// based on PHP Name Parser by Josh Fraser (joshfraser.com)
// http://www.onlineaspect.com/2009/08/17/splitting-names/
// ported to JavaScript by Mark Pemburn (pemburnia.com)
// released under Apache 2.0 license
```

这说明 PHP 原实现来自 Josh Fraser，JavaScript 移植来自 Mark Pemburn。姓名、取用日期及发布年份不在此拼成版权声明。

对照上述两个固定文件，name 的后缀数组比原表增加 JavaScript 字面量 `'Ph\\.D'`（正则内容 `Ph\.D`），其它值及顺序一致；姓氏粒子表的 20 项在忽略大小写时一致，name 调整了大小写。准确 npm 0.4.2 发布物的 `lib/input.js` 保留这些词表，但未保留上述来源注释；本记录不证明整个编译文件与固定源码等价。本轮仅新增许可及说明材料，未修改该发布物。

[Apache-2.0.txt](Apache-2.0.txt)逐字保留已缓存的[Apache 官方正文](https://www.apache.org/licenses/LICENSE-2.0.txt)。缓存回执记录 GET 200、取得时间 2026-11-05T12:43:55.775Z、解码后正文 11358 字节；正文附录中的版权占位项保持原样。许可副本与本来源记录的随包复制不构成修改文件通知、归属保留及其它许可义务均已满足的结论。

同一 name 源码还注明称谓表于 2017-09-10 改自 [Boing Boing 原链接](https://boingboing.net/2004/04/28/brit-airways-honorif.html)。该页的缓存响应为 403，未取得原文及授权／归属条件；此表不归入上述已知 Apache 来源。
