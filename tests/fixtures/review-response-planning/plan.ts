import type { ResourceOutputs } from '../../../packages/protocol/dist/resources.js';
import type { ReviewResponsePlan } from '../../../packages/research/dist/node.js';

/** Original synthetic observations: there is no experiment or completed revision. */
export function reviewFixture() {
  const inputs = [
    { id: 'draft', kind: 'manuscript', text: 'Proposed method. No observations exist.' },
    { id: 'a', kind: 'comments', text: 'Explain threshold. Handle gaps.' },
    { id: 'b', kind: 'comments', text: 'Explain threshold.' },
  ] as const;
  const reads: ResourceOutputs['resources.read'][] = inputs.map(({ id, text }) => ({
    ref: { source: 'project', projectId: 'synthetic-project', fileId: id },
    basis: `${id}-v1`,
    data: text,
    offset: 0,
    size: text.length,
    unit: 'utf16',
    truncated: false,
  }));
  const plan: ReviewResponsePlan = {
    schemaVersion: 1,
    goal: 'Plan an explanation without inventing observations.',
    inputs: inputs.map(({ id, kind }) => ({
      id,
      kind,
      resource: {
        ref: { source: 'project', projectId: 'synthetic-project', fileId: id },
        basis: `${id}-v1`,
      },
    })),
    language: { working: 'en', manuscript: 'en' },
    structure: {
      complete: true,
      summary: 'Proposal, not an experiment.',
      sections: [
        {
          id: 'methods',
          title: 'Proposed method',
          function: 'Describe proposed procedure.',
          claims: [
            {
              id: 'proposal',
              text: 'Method is proposed.',
              support: [
                {
                  sourceId: 'draft',
                  start: 0,
                  end: 16,
                  quote: 'Proposed method.',
                  role: 'primary',
                },
              ],
              gap: 'No observations.',
            },
          ],
          risks: ['Do not report nonexistent observations.'],
        },
      ],
    },
    threads: [
      {
        id: 'a1',
        reviewer: 'A',
        label: '1',
        originalText: inputs[1].text,
        source: {
          sourceId: 'a',
          start: 0,
          end: 31,
          quote: inputs[1].text,
          role: 'primary',
        },
      },
      {
        id: 'b1',
        reviewer: 'B',
        label: '1',
        originalText: inputs[2].text,
        source: {
          sourceId: 'b',
          start: 0,
          end: 18,
          quote: inputs[2].text,
          role: 'primary',
        },
      },
    ],
    atomics: [
      { id: 'threshold', request: 'Explain threshold.' },
      { id: 'gaps', request: 'Explain missing readings.' },
    ],
    relations: [
      {
        threadId: 'a1',
        commentId: 'threshold',
        reason: 'First independent request.',
        source: {
          sourceId: 'a',
          start: 0,
          end: 18,
          quote: 'Explain threshold.',
          role: 'primary',
        },
      },
      {
        threadId: 'a1',
        commentId: 'gaps',
        reason: 'Separate handling request.',
        source: {
          sourceId: 'a',
          start: 19,
          end: 31,
          quote: 'Handle gaps.',
          role: 'primary',
        },
      },
      {
        threadId: 'b1',
        commentId: 'threshold',
        reason: 'Same requested explanation; preserve both threads.',
        source: {
          sourceId: 'b',
          start: 0,
          end: 18,
          quote: 'Explain threshold.',
          role: 'primary',
        },
      },
    ],
    coverage: { semanticReviewed: true, findings: [], exclusions: [] },
    workboard: [],
    decisions: [],
    blockers: [],
    nextActions: ['Confirm full coverage.'],
  };
  return { plan, reads, projectId: 'synthetic-project' };
}
