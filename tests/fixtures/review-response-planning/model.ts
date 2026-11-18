import type { ReviewResponsePlan } from '../../../packages/research/dist/node.js';

export function reviewModelResponse(plan: ReviewResponsePlan, name: string, user: string) {
  let input: Record<string, unknown>;
  switch (name) {
    case 'review_response_decision':
      input = {
        action: user.includes('Retry original effects.')
          ? 'retry'
          : user.includes('Adjust the plan before checking.')
            ? 'adjust'
            : 'accept',
        binding: 'complete-current-candidate',
        reason: 'Explicit current user choice.',
      };
      break;
    case 'review_response_analysis':
      input = { structure: plan.structure };
      break;
    case 'review_response_atomization':
      input = {
        threads: plan.threads,
        atomics: plan.atomics,
        relations: plan.relations,
        coverage: plan.coverage,
      };
      break;
    case 'review_response_workboard': {
      const payload = user
        .split('\n')
        .map((line) => {
          try {
            return JSON.parse(line) as unknown;
          } catch {
            return undefined;
          }
        })
        .find((item) => item && typeof item === 'object' && 'candidate' in item) as
        | { goal?: string; sources?: { id: string; kind: string; data: string }[] }
        | undefined;
      const evidence = payload?.sources?.find((item) => item.kind === 'supplement');
      const deferThreshold = payload?.goal?.includes('Defer the threshold explanation.');
      input = {
        workboard: plan.atomics.map((item) => ({
          commentId: item.id,
          state:
            item.id === 'gaps'
              ? evidence
                ? 'planned'
                : 'blocked'
              : deferThreshold
                ? 'deferred'
                : 'explanation-only',
          priority: 'normal',
          rationale: 'Only explain the proposal.',
          targets: ['methods'],
          claimOrSection: 'proposal',
          existingEvidence:
            evidence && item.id === 'gaps'
              ? [
                  {
                    sourceId: evidence.id,
                    start: 0,
                    end: Array.from(evidence.data).length,
                    quote: evidence.data,
                    role: 'primary',
                  },
                ]
              : [],
          evidenceGap: 'No observations exist.',
          dependencies: [],
          confirmationNeeded: true,
          nextAction: 'Ask for materials; do not invent experiments.',
        })),
        blockers: [],
        nextActions: ['Review the current plan only.'],
        ...(deferThreshold ? { requestedChanges: ['threshold'] } : {}),
      };
      break;
    }
    default:
      throw new Error(`Unexpected review tool: ${name}`);
  }
  return { tool: { name, input } };
}
