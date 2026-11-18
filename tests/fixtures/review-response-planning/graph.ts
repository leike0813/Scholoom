import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { MemorySaver } from '../../../apps/kernel/node_modules/@langchain/langgraph/dist/index.js';
import { reviewResponseFactory } from '../../../apps/kernel/src/research-graphs/review-response/index.js';
import type { RpcPeer } from '../../../packages/broker/dist/rpc.js';
import type {
  AgentConsumer,
  AgentState,
  GraphFactory,
} from '../../../packages/harness/dist/node.js';
import { OperationError } from '../../../packages/protocol/dist/core.js';
import type { GraphProgress } from '../../../packages/protocol/dist/execution.js';
import type {
  ResourceCreationOutputs,
  ResourceDescriptor,
  ResourceEvidence,
  ResourceSaveResult,
} from '../../../packages/protocol/dist/resources.js';
import type { ReviewResponsePlan } from '../../../packages/research/dist/node.js';
import { reviewFixture } from './plan.js';

class Checkpoints extends MemorySaver {
  failProjection = false;
  async bindGraph(config: Parameters<MemorySaver['getTuple']>[0], update: object) {
    if ('graphWait' in update && this.failProjection) {
      this.failProjection = false;
      throw new OperationError('unavailable', 'synthetic interruption before wait projection');
    }
    const tuple = await this.getTuple(config);
    assert(tuple?.metadata);
    await this.put(
      tuple.config,
      { ...tuple.checkpoint, channel_values: { ...tuple.checkpoint.channel_values, ...update } },
      tuple.metadata,
    );
  }
}

/** In-memory resource ports and controlled consumer; never a FileEdit or worker claim. */
export function reviewGraphFixture() {
  const base = reviewFixture();
  const factory = reviewResponseFactory;
  const saver = new Checkpoints();
  const files = new Map<string, { resource: ResourceDescriptor; text: string }>();
  const key = (ref: ResourceEvidence['ref']) => JSON.stringify(ref);
  for (const read of base.reads)
    files.set(key(read.ref), {
      resource: {
        ref: read.ref,
        basis: read.basis,
        name: key(read.ref),
        format: 'text',
        capabilities: { read: true, write: true, readingRecords: false, render: false },
      },
      text: read.data,
    });
  const creations = new Map<string, ResourceCreationOutputs['resources.create']>();
  const edits = new Map<string, ResourceSaveResult>();
  const creates: string[] = [],
    updates: string[] = [];
  const calls: {
    phase: string;
    payload: Record<string, unknown>;
    materials: readonly ResourceEvidence[];
    instructions: AgentState['instructions'];
  }[] = [];
  const faults = {
    denied: '',
    changed: '',
    changeDuringDecision: '',
    unknownCreate: false,
    oversizedAnalysis: false,
    forgedOutput: false,
    revokeAfterAnalysis: false,
    emptyWorkboard: false,
    forgedWorkboard: false,
    oversizedWorkboard: false,
  };
  let revision = 0;
  const peer = {
    async request(method: string, args: Record<string, unknown>) {
      if (method === 'resources.read') {
        const ref = args.ref as ResourceEvidence['ref'];
        if (ref.source === 'project' && ref.fileId === faults.denied)
          throw new OperationError('permissionDenied', 'synthetic withdrawn source');
        const file = files.get(key(ref));
        if (!file) throw new OperationError('unavailable', 'synthetic missing provider');
        if (
          args.basis !== file.resource.basis ||
          (ref.source === 'project' && ref.fileId === faults.changed)
        )
          throw new OperationError('contentChanged', 'synthetic old basis');
        return {
          ref,
          basis: file.resource.basis,
          data: file.text,
          size: file.text.length,
          offset: 0,
          unit: 'utf16',
          truncated: false,
        };
      }
      if (method === 'resources.verifySave') {
        const creation = creations.get(args.operationId as string);
        const resource = args.resource as ResourceEvidence | undefined;
        if (!resource && !creation)
          throw new OperationError('notFound', 'synthetic unknown operation');
        const edit = resource
          ? edits.get(args.editId as string)
          : creation?.state === 'complete'
            ? creation
            : undefined;
        const saved =
          !!edit &&
          (!resource ||
            (key(edit.resource.ref) === key(resource.ref) &&
              edit.resource.basis === resource.basis));
        return {
          saved: saved ? 'confirmed' : 'unknown',
          associated: saved && edit.association?.state === 'confirmed',
          ...(creation ? { creation } : {}),
        };
      }
      if (method === 'resources.create' || method === 'resources.save') {
        const prior =
          method === 'resources.create' ? creations.get(args.operationId as string) : undefined;
        if (prior) return prior;
        const ref =
          method === 'resources.create'
            ? {
                source: 'project' as const,
                projectId: base.projectId,
                fileId: `output-${args.path}`,
              }
            : (args.ref as ResourceEvidence['ref']);
        assert(ref.source === 'project');
        const previous = files.get(key(ref));
        if (method === 'resources.save' && (!previous || previous.resource.basis !== args.basis))
          throw new OperationError('contentChanged', 'synthetic human edit');
        if (method === 'resources.create' && previous)
          throw new OperationError('invalidRequest', 'synthetic existing target');
        const resource: ResourceDescriptor = {
          ref,
          basis: `saved-${++revision}`,
          name: String(args.path ?? previous?.resource.name),
          format: 'text',
          capabilities: { read: true, write: true, readingRecords: false, render: false },
        };
        files.set(key(ref), { resource, text: String(args.content) });
        const result = {
          resource,
          editId: `edit-${revision}`,
          association: { state: 'confirmed' as const, operationId: `association-${revision}` },
        };
        edits.set(result.editId, result);
        if (method === 'resources.create') {
          creates.push(String(args.operationId));
          const created = {
            ...result,
            resource: { ...resource, ref },
            state: 'complete' as const,
            operationId: String(args.operationId),
          };
          creations.set(created.operationId, created);
          if (faults.unknownCreate) {
            faults.unknownCreate = false;
            throw new OperationError('outcomeUnknown', 'synthetic lost write reply');
          }
          return created;
        }
        updates.push(key(ref));
        return result;
      }
      throw new OperationError('unavailable', `Unexpected synthetic method ${method}`);
    },
  } as unknown as RpcPeer;
  const choices: Record<string, object> = {
    'Accept the complete plan.': {
      action: 'accept',
      binding: 'complete-current-candidate',
      reason: 'Accept current plan only.',
    },
    'Prioritize explanation without new experiments.': {
      action: 'adjust',
      binding: 'complete-current-candidate',
      scope: 'plan',
      reason: 'Change planning priority only.',
      sourceIds: ['a'],
    },
    'Accept the languages.': {
      action: 'accept',
      binding: 'complete-current-candidate',
      reason: 'Languages explicitly accepted.',
    },
    'Accept complete coverage.': {
      action: 'accept',
      binding: 'complete-current-candidate',
      reason: 'Full coverage explicitly accepted.',
    },
    'Continue.': { action: 'clarify', binding: 'other-or-unclear', reason: 'Ambiguous scope.' },
    'Explain missing readings first.': {
      action: 'adjust',
      binding: 'complete-current-candidate',
      sourceIds: ['a'],
      reason: 'Clarify missing readings first.',
    },
    'Exclude b because access was withdrawn.': {
      action: 'exclude',
      binding: 'complete-current-candidate',
      sourceIds: ['b'],
      reason: 'Current user excluded b.',
    },
    'Retry current inputs.': {
      action: 'retry',
      binding: 'complete-current-candidate',
      reason: 'User requested a read-only recheck.',
    },
    'Use French.': {
      action: 'adjust',
      binding: 'complete-current-candidate',
      language: { working: 'fr', manuscript: 'en' },
      reason: 'Change working language.',
    },
    'Compare A and B jointly.': {
      action: 'adjust',
      binding: 'complete-current-candidate',
      sourceIds: ['a', 'b'],
      reason: 'Joint constraint.',
    },
  };
  const agent: AgentConsumer = {
    async invoke(state, _config, options) {
      const message = state.messages.at(-1);
      assert(message && typeof message.content === 'string');
      const payload = JSON.parse(message.content) as Record<string, unknown>;
      const phase = options.responseFormat?.name ?? '';
      calls.push({
        phase,
        payload,
        materials: options.materials ?? [],
        instructions: structuredClone(state.instructions),
      });
      let output: unknown;
      if (phase === 'review_response_decision') {
        if (faults.changeDuringDecision) faults.changed = faults.changeDuringDecision;
        output = choices[String(payload.text)] ?? choices['Continue.'];
        if (payload.text === 'Replace the joint constraint with an A-only explanation.')
          output = {
            action: 'adjust',
            binding: 'complete-current-candidate',
            reason: 'User explicitly replaces the joint constraint.',
            sourceIds: ['a'],
            replaceConstraintIds: (
              (payload.constraintRefs as { instructionId: string; sourceIds: string[] }[]) ?? []
            )
              .filter((item) => item.sourceIds.includes('b'))
              .map((item) => item.instructionId),
          };
      } else if (phase === 'review_response_analysis') {
        const structure = structuredClone(base.plan.structure);
        if ((payload.sources as { id: string }[]).some((source) => source.id === 'b'))
          structure.summary = `DERIVED_B_17: ${structure.summary}`;
        if (faults.oversizedAnalysis) structure.summary = 'x'.repeat(262000);
        if (faults.revokeAfterAnalysis) faults.denied = 'b';
        output = { structure };
      } else if (phase === 'review_response_workboard') {
        const candidate = payload.candidate as ReviewResponsePlan;
        assert(candidate.atomics.length && candidate.relations.length);
        const support = base.plan.structure.sections[0]?.claims[0]?.support[0];
        assert(support);
        output = {
          workboard: faults.emptyWorkboard
            ? []
            : candidate.atomics.map((item) => ({
                commentId: item.id,
                state: item.id === 'gaps' ? 'blocked' : 'explanation-only',
                priority:
                  item.id === 'threshold' &&
                  candidate.constraints?.some((item) => item.scope === 'plan')
                    ? 'high'
                    : 'normal',
                rationale: 'Explain the proposal; observations remain unavailable.',
                targets: ['methods'],
                claimOrSection: 'proposal',
                existingEvidence: [structuredClone(support)],
                evidenceGap: 'No observations exist.',
                dependencies: [],
                confirmationNeeded: true,
                nextAction:
                  item.id === 'gaps'
                    ? 'Ask for available readings.'
                    : 'Explain the proposed threshold.',
              })),
          blockers: [
            { commentId: 'gaps', reason: 'Missing readings.', nextAction: 'Ask the author.' },
          ],
          nextActions: ['Review planning only; no experiment or manuscript edit authorized.'],
        };
        if (faults.forgedWorkboard)
          (output as Record<string, unknown>).decisions = [{ outcome: 'accepted' }];
        if (faults.oversizedWorkboard)
          (output as Record<string, unknown>).nextActions = ['x'.repeat(262000)];
      } else {
        const selected = payload.sources as { id: string; data: string }[];
        for (const item of selected) {
          const original = base.reads.find(
            (read) => read.ref.source === 'project' && read.ref.fileId === item.id,
          );
          assert(original && original.data === item.data, 'Consumer receives actual source text');
        }
        const ids = new Set(selected.map((source) => source.id));
        const threads = structuredClone(
          base.plan.threads.filter((thread) => ids.has(thread.source.sourceId)),
        );
        output = {
          threads,
          atomics: structuredClone(base.plan.atomics),
          relations: structuredClone(
            base.plan.relations.filter((relation) =>
              threads.some((thread) => thread.id === relation.threadId),
            ),
          ),
          coverage: structuredClone(base.plan.coverage),
        };
        if (faults.forgedOutput)
          (output as Record<string, unknown>).decisions = [{ outcome: 'accepted' }];
      }
      return { ...state, structuredResponse: output };
    },
  };
  const initial: Parameters<GraphFactory['create']>[0] = {
    attemptId: 'attempt',
    originInstructionId: 'origin',
    input: null,
    instructionIds: ['origin'],
    instructions: [{ instructionId: 'origin', text: 'OLD_INSTRUCTION_17: organize the review.' }],
    graph: {
      kind: 'registered',
      graphId: factory.definition.graphId,
      version: '1',
      config: {
        goal: 'OLD_GOAL_17: organize a revision plan.',
        inputs: base.plan.inputs,
        language: base.plan.language,
        processTarget: { kind: 'create', path: 'review-plan.json' },
        reportTarget: { kind: 'create', path: 'review-plan.md' },
      },
      materials: base.plan.inputs.map((input) => input.resource),
      workDomain: { kind: 'project', projectId: base.projectId, sessionId: 's' },
    },
  };
  let last: GraphProgress | undefined,
    sequence = 0;
  let lastResume: typeof initial.input = null;
  const step = async (
    text?: string,
    origin?: 'agent',
    override?: NonNullable<typeof initial.input>,
  ) => {
    const id = `user-${++sequence}`;
    let input = override ?? null;
    if (text && !override) {
      assert(last?.kind === 'graph.waiting');
      const selected = factory.resume?.(last.wait, [
        { id, instructionId: id, text, ...(origin ? { origin } : {}) },
      ]);
      if (!selected) return last;
      input = {
        attemptId: 'attempt',
        waitId: last.wait.waitId,
        value: selected.value as NonNullable<typeof initial.input>['value'],
        instructionIds: selected.instructionIds,
      };
    }
    lastResume = input;
    const driver = await factory.create(
      {
        ...initial,
        input,
        ...(text
          ? { instructions: [{ instructionId: id, text, ...(origin ? { origin } : {}) }] }
          : {}),
      },
      {
        peer,
        signal: new AbortController().signal,
        agent,
        checkpointer: saver as unknown as NonNullable<
          Parameters<GraphFactory['create']>[1]['checkpointer']
        >,
      },
    );
    const result = await driver['execution.next']({});
    assert(result.done && 'graph' in result);
    last = result.graph;
    return last;
  };
  const process = () => {
    const file = [...files.values()].find(
      (entry) =>
        entry.resource.ref.source === 'project' &&
        entry.resource.ref.fileId === 'output-review-plan.json',
    );
    assert(file);
    return JSON.parse(file.text) as ReviewResponsePlan;
  };
  return {
    factory,
    initial,
    saver,
    files,
    calls,
    faults,
    choices,
    creates,
    updates,
    step,
    process,
    key,
    same: isDeepStrictEqual,
    lastResume: () => lastResume,
  };
}
