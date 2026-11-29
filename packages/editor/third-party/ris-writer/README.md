# RIS writer 的固定源码与许可

`citation-js/` 保存 Citation.js 0.9.0 中独立 RIS 写出和读回所需的源码，来源为固定提交 `51a37ce28fd3508e5cc2957b7d17794cdbad8ed0`。上游 MIT 原文和版权声明随包保存。构建直接复制这些文件，Node 24 从固定入口按需加载。 [MIT 许可](citation-js.LICENSE) · [上游提交](https://github.com/citation-js/citation-js/tree/51a37ce28fd3508e5cc2957b7d17794cdbad8ed0)

| 文件 | 来源及本地适配 |
| --- | --- |
| `ris.js`、`converters.js`、`dataTypes.json`、`spec/` | 上游 `packages/plugin-ris/src/` 的写出器、读回器、转换和标签映射。保留正式键与正文行的完整值。转换器使用本地数字日期读回逻辑，JSON import 带 Node 24 要求的导入属性。 |
| `translator.js`、`upgrade-csl.js`、`clean-csl.js` | 上游 core 的 `src/util/translator.js`、`src/util/csl.js` 和 `src/plugins/input/csl.js`。结构化人名沿用原字段，非标准姓名字符串保留为 CSL `literal`。 |
| `codec.js` | 固定调用上述模块，按上游 `packages/plugin-ris/src/index.js` 中的标签判据选择读回映射。 |

独立 codec 不加载 Citation.js 的通用插件注册、名称词表、日期包或网络依赖。候选读回诊断用于定位损失，共同书目入口继续用 Pandoc 独立读回。
