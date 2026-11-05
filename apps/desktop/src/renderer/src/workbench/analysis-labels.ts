import type { LibraryAnalysis } from '@scholoom/protocol';

export const analysisRoleLabels = {
  digest: '文献解读',
  references: '参考文献',
  citations: '引文分析',
  matching: '文献匹配',
  'citation-report': '引文分析报告',
  score: '评分',
  process: '分析过程',
} satisfies Record<LibraryAnalysis['contents'][number]['role'], string>;

export const modeLabels = {
  full: '完整分析',
  score_only: '仅评分',
} satisfies Record<LibraryAnalysis['mode'], string>;
