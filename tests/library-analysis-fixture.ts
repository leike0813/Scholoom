import { randomUUID } from 'node:crypto';
import type { AcceptAnalysis } from '../packages/protocol/dist/library.js';

export const analysisSourceText = 'Synthetic original for library analysis module tests.\n';
export const fullAnalysisContents: AcceptAnalysis['contents'] = [
  { role: 'digest', text: '# Digest\r\n\r\n合成摘要，保留原始换行。\r\n' },
  { role: 'references', text: ' [ { "title": "原值", "year": 2026 } ]\n' },
  { role: 'citations', text: '{ "z": [], "a": "引文" }\n' },
  { role: 'matching', text: '{\n  "matches": [], "limitations": "synthetic"\n}\n' },
  { role: 'citation-report', text: '# Citations\n\nNo scientific claims.\n' },
  { role: 'score', text: ' { "score": 3, "reason": "合成评分" }\n' },
  { role: 'process', text: '# Process\n\nControlled host fixture; no research graph ran.\n' },
];
export const scoreOnlyAnalysisContents = fullAnalysisContents.filter(
  ({ role }) => role === 'score' || role === 'process',
);

/** Synthetic host input for module/RPC tests; this is not research graph acceptance evidence. */
export function analysisInput(
  libraryId: string,
  sourceId: string,
  attachment: { id: string; materialVersionId: string },
  overrides: Partial<AcceptAnalysis> = {},
): AcceptAnalysis {
  const original: AcceptAnalysis['provenance']['original'] = {
    ref: {
      source: 'library',
      libraryId,
      attachmentId: attachment.id,
      materialVersionId: attachment.materialVersionId,
    },
    basis: attachment.materialVersionId,
  };
  return {
    libraryId,
    sourceId,
    requestId: randomUUID(),
    analysisId: randomUUID(),
    expectedRevision: 0,
    purpose: { kind: 'general' },
    method: {
      graphId: 'synthetic-library-analysis',
      version: '1',
      packageVersion: 'synthetic-test',
      runnerVersion: 'synthetic-test',
    },
    mode: 'full',
    provenance: {
      libraryId,
      sourceId,
      original,
      projectId: randomUUID(),
      sessionId: randomUUID(),
      invocationId: randomUUID(),
      instructionId: randomUUID(),
      runId: randomUUID(),
      models: [{ model: 'synthetic-host-model' }],
      contentReads: [
        {
          resource: original,
          content: {
            kind: 'text',
            offset: 0,
            length: analysisSourceText.length,
            size: analysisSourceText.length,
            truncated: false,
          },
        },
      ],
    },
    contents: structuredClone(
      overrides.mode === 'score_only' ? scoreOnlyAnalysisContents : fullAnalysisContents,
    ),
    ...overrides,
  };
}
