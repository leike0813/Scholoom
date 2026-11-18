import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { compileContract, OperationError } from '../../packages/protocol/dist/core.js';
import { taskGraphInputSnapshotSchema } from '../../packages/protocol/dist/projects.js';
import type { ResourceSaveResult } from '../../packages/protocol/dist/resources.js';
import {
  graphArtifactOperation,
  type ReviewResponsePlan,
} from '../../packages/research/dist/node.js';
import { persistenceFixture } from '../fixtures/review-response-planning/persistence.js';

test('a schema-valid task snapshot with mismatched entry cannot overwrite the real task', async () => {
  test.setTimeout(120000);
  const f = await persistenceFixture();
  try {
    const created = await f.app.call('tasks.create', {
      projectId: f.project.id,
      operationId: 'mismatched-entry-task',
      path: 'tasks/protected.task.md',
      content:
        '---\n' +
        JSON.stringify({
          kind: 'research-task',
          formatVersion: 1,
          id: 'protected',
          title: 'Protected task',
          status: 'waiting',
        }) +
        '\n---\n\nHuman task T must remain.\n',
    });
    assert(created.state === 'complete');
    const task = {
      projectId: f.project.id,
      taskId: 'protected',
      fileId: created.resource.ref.fileId,
    };
    const original = await f.app.call('tasks.read', { task });
    await f.app.call('files.save', {
      projectId: f.project.id,
      path: 'ordinary-x.txt',
      content: 'Unrelated X must remain.',
    });
    const x = await f.app.call('resources.describe', {
      locator: { source: 'project', projectId: f.project.id, path: 'ordinary-x.txt' },
    });
    const snapshot = {
      kind: 'research-task-graph-input',
      formatVersion: 1,
      task,
      entry: { ref: x.ref, basis: x.basis },
      sessionId: f.scope.sessionId,
      invocationId: f.input.invocationId,
      instructionId: f.input.instructionId,
      sources: [],
      content: original.content,
    };
    expect(
      compileContract({ params: taskGraphInputSnapshotSchema, result: true }).params(snapshot),
    ).toBe(true);
    await f.app.call('files.save', {
      projectId: f.project.id,
      path: 'invalid-task-input.json',
      content: JSON.stringify(snapshot),
    });
    const saved = await f.app.call('resources.describe', {
      locator: { source: 'project', projectId: f.project.id, path: 'invalid-task-input.json' },
    });
    assert(saved.ref.source === 'project');
    const material = { ref: saved.ref, basis: saved.basis, role: 'task-input' };
    f.input.materials.push(material);
    Object.assign(f.input.config, { processTarget: { kind: 'update', resource: original.entry } });
    const tHistory = f.app.projects.get(f.project.id).history(original.path);
    const xHistory = f.app.projects.get(f.project.id).history('ordinary-x.txt');
    await f.start();
    await expect
      .poll(async () => (await f.app.snapshot(f.scope)).run?.graphProgress?.kind, {
        timeout: 30000,
      })
      .toBe('graph.waiting');
    expect(f.app.projects.get(f.project.id).history(original.path)).toEqual(tHistory);
    expect(f.app.projects.get(f.project.id).history('ordinary-x.txt')).toEqual(xHistory);
    expect(await readFile(`${f.project.path}/${original.path}`, 'utf8')).toBe(original.content);
    expect(await readFile(`${f.project.path}/ordinary-x.txt`, 'utf8')).toBe(
      'Unrelated X must remain.',
    );
    await f.wait('source');
    expect(f.model.requests).toHaveLength(0);
    expect(f.app.projects.get(f.project.id).history('review-plan.md')).toEqual([]);
  } finally {
    await f.close();
  }
});

test('real review worker restores the wait and continues an accepted plan in a new session', async () => {
  test.setTimeout(180000);
  const f = await persistenceFixture(true);
  try {
    expect((await f.app.call('research.graphs', {})).descriptions).toContainEqual(
      expect.objectContaining({
        definition: expect.objectContaining({ graphId: f.input.graphId }),
      }),
    );
    await f.start();
    const language = await f.wait('language');
    const roles = language.graphProgress?.evidence.roleResults;
    assert(roles?.length === 2);
    for (const { role, result } of roles) {
      assert(result.resource.ref.source === 'project' && result.editId);
      const edit = await f.app.call('files.edit', {
        projectId: f.project.id,
        fileId: result.resource.ref.fileId,
        editId: result.editId,
      });
      expect(edit.afterEvidence).toMatchObject({
        ref: result.resource.ref,
        basis: result.resource.basis,
      });
      expect(edit.origin).toMatchObject({ kind: 'execution', runId: language.id });
      expect(result.association?.state).toBe('confirmed');
      const original = await f.app.call('resources.creation', {
        projectId: f.project.id,
        operationId: graphArtifactOperation(f.input.instructionId, role),
      });
      assert(original.state === 'complete');
      expect(original.resource.ref).toEqual(result.resource.ref);
      expect(original.editId).toBe(result.editId);
    }
    await f.restart();
    const restored = await f.wait('language');
    expect(restored.graphProgress).toEqual(language.graphProgress);
    expect(f.model.requests).toHaveLength(0);
    await f.send('Accept the languages.');
    await f.wait('coverage');
    await f.send('Accept complete coverage.');
    await f.wait('plan');
    const plan = await f.process();
    expect(plan.workboard).toHaveLength(2);
    expect(plan.decisions.map((item) => item.kind)).toEqual(['language', 'coverage']);
    const acceptedInstruction = 'accept-plan-once';
    await f.send('Accept the complete plan.', acceptedInstruction);
    await expect
      .poll(async () => (await f.app.snapshot(f.scope)).run?.state, { timeout: 30000 })
      .toBe('completed');
    expect((await f.process()).decisions.map((item) => item.kind)).toEqual([
      'language',
      'coverage',
      'plan',
    ]);
    const requests = f.model.requests.length;
    const history = f.app.projects.get(f.project.id).history('review-plan.json');
    await f.send('Accept the complete plan.', acceptedInstruction);
    expect(f.model.requests).toHaveLength(requests);
    expect(f.app.projects.get(f.project.id).history('review-plan.json')).toEqual(history);
    const view = await f.app.call('research.graphCalls', {
      ...f.scope,
      invocationId: f.input.invocationId,
    });
    expect(view.calls[0]?.executions[0]?.check).toMatchObject({
      delivery: 'usable',
      researchAssessment: 'notAssessed',
    });
    const priorPlan: ReviewResponsePlan = await f.process();
    await f.app.call('session.archive', { ...f.scope, archived: true });
    await f.app.call('files.save', {
      projectId: f.project.id,
      path: 'notes.txt',
      content: 'A documented gap appeared in the protocol notes.',
    });
    const evidence = async (path: string) => {
      const { ref, basis } = await f.app.call('resources.describe', {
        locator: { source: 'project', projectId: f.project.id, path },
      });
      assert(ref.source === 'project');
      return { ref, basis };
    };
    const prior = await evidence('review-plan.json');
    const supplement = await evidence('notes.txt');
    const session = await f.app.call('session.create', { projectId: f.project.id });
    const scope = { projectId: f.project.id, sessionId: session.id };
    const request = {
      ...f.input,
      ...scope,
      invocationId: randomUUID(),
      instructionId: randomUUID(),
      text: 'Continue the existing plan using the new notes. Defer the threshold explanation.',
      materials: [...f.input.materials, prior, supplement],
      config: {
        ...f.input.config,
        goal: 'Recheck missing readings using the new notes. Defer the threshold explanation.',
        prior,
        inputs: [...priorPlan.inputs, { id: 'notes', kind: 'supplement', resource: supplement }],
        processTarget: { kind: 'create', path: 'continued.json' },
        reportTarget: { kind: 'create', path: 'continued.md' },
      },
    };
    await expect(
      f.start({
        ...request,
        invocationId: randomUUID(),
        instructionId: randomUUID(),
        materials: [...f.input.materials, supplement],
      }),
    ).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    expect((await f.app.snapshot(scope)).run).toBeUndefined();
    const start = await f.start(request);
    const answer = (text: string) =>
      f.app.call('session.send', {
        ...scope,
        instructionId: randomUUID(),
        materials: [],
        text,
      });
    await f.wait('language', undefined, scope);
    expect(f.model.requests).toHaveLength(requests);
    await answer('Accept the languages.');
    await f.wait('coverage', undefined, scope);
    await answer('Accept complete coverage.');
    const continued = await f.wait('plan', undefined, scope);
    expect(continued.id).toBe(start.runId);
    const actual = JSON.parse(
      await readFile(`${f.project.path}/continued.json`, 'utf8'),
    ) as ReviewResponsePlan;
    expect(actual.threads).toEqual(priorPlan.threads);
    expect(actual.atomics).toEqual(priorPlan.atomics);
    expect(actual.relations).toEqual(priorPlan.relations);
    expect(actual.decisions.slice(0, 3)).toEqual(priorPlan.decisions);
    expect(actual.workboard.find((row) => row.commentId === 'threshold')?.state).toBe('deferred');
    expect(actual.workboard.find((row) => row.commentId === 'gaps')).toMatchObject({
      state: 'planned',
      existingEvidence: [
        { sourceId: 'notes', quote: 'A documented gap appeared in the protocol notes.' },
      ],
    });
    expect(f.nodeRequests().slice(requests)).toEqual([
      'review_response_decision',
      'review_response_decision',
      'review_response_workboard',
    ]);
    await answer('Accept the complete plan.');
    await expect
      .poll(async () => (await f.app.snapshot(scope)).run?.state, { timeout: 30000 })
      .toBe('completed');
    expect(f.app.projects.get(f.project.id).history('review-plan.json')).toEqual(history);
  } finally {
    await f.close();
  }
});

for (const boundary of ['cas-conflict', 'committed-reply-lost'] as const) {
  test(`task navigation recovers ${boundary} without another role edit or research-node call`, async () => {
    test.setTimeout(120000);
    const f = await persistenceFixture();
    try {
      const { task, original, started } = await f.startTask();
      assert(started.inputSnapshot?.state === 'complete');
      const snapshot = await f.app.call('resources.read', {
        ref: started.inputSnapshot.resource.ref,
        basis: started.inputSnapshot.resource.basis,
        encoding: 'utf8',
        limit: 262144,
      });
      expect(JSON.parse(snapshot.data)).toMatchObject({
        task,
        entry: original.entry,
        workItemId: 'planning',
        instructionId: f.input.instructionId,
        content: original.content,
      });
      await f.wait('language');
      await f.send('Accept the languages.');
      await f.wait('coverage');
      await f.send('Accept complete coverage.');
      await f.wait('plan');
      const tasks = f.app.projectTasks.bind(f.app);
      let inject = true;
      f.app.projectTasks = (context) => {
        const port = tasks(context);
        return {
          ...port,
          save: async (input) => {
            if (inject) {
              inject = false;
              if (boundary === 'committed-reply-lost') {
                await port.save(input);
                throw new OperationError('outcomeUnknown', 'Synthetic lost task reply');
              }
              const current = await f.app.call('tasks.read', { task });
              await f.app.call('tasks.save', {
                task,
                basis: current.entry.basis,
                content: current.content + '\nHuman concurrent note.\n',
              });
            }
            return port.save(input);
          },
        };
      };
      await f.send('Accept the complete plan.');
      await f.wait('delivery');
      const history = ['review-plan.json', 'review-plan.md'].map((path) => ({
        path,
        edits: f.app.projects.get(f.project.id).history(path),
      }));
      const before = await f.app.call('tasks.read', { task });
      const taskHistory = f.app.projects.get(f.project.id).history(before.path);
      const requests = f.model.requests.length;
      await f.restart();
      await f.wait('delivery');
      expect(f.model.requests).toHaveLength(requests);
      let saves = 0;
      const reopened = f.app.projectTasks.bind(f.app);
      f.app.projectTasks = (context) => {
        const port = reopened(context);
        return {
          ...port,
          save: async (input) => {
            saves++;
            return port.save(input);
          },
        };
      };
      await f.send('Retry original effects.');
      await expect
        .poll(async () => (await f.app.snapshot(f.scope)).run?.state, { timeout: 30000 })
        .toBe('completed');
      expect(f.model.requests).toHaveLength(requests + 1);
      expect(f.nodeRequests().slice(requests)).toEqual(['review_response_decision']);
      for (const item of history)
        expect(f.app.projects.get(f.project.id).history(item.path)).toEqual(item.edits);
      const current = await f.app.call('tasks.read', { task });
      expect(current.metadata.status).toBe('waiting');
      expect(current.metadata.links).toEqual(expect.arrayContaining(original.metadata.links ?? []));
      expect(saves).toBe(boundary === 'cas-conflict' ? 1 : 0);
      if (boundary === 'cas-conflict') expect(current.content).toContain('Human concurrent note.');
      else {
        expect(current).toEqual(before);
        expect(f.app.projects.get(f.project.id).history(before.path)).toEqual(taskHistory);
      }
      const roles = (await f.app.snapshot(f.scope)).run?.graphProgress?.evidence.roleResults;
      assert(roles?.length === 2);
      for (const { role, result } of roles) {
        const ref = result.resource.ref;
        assert(ref.source === 'project');
        expect(
          current.metadata.links?.filter(
            (link) => link.target.kind === 'project-file' && link.target.fileId === ref.fileId,
          ),
        ).toEqual([
          expect.objectContaining({
            role: role === 'process' ? 'process' : 'result',
            workItemId: 'planning',
            basis: result.resource.basis,
          }),
        ]);
      }
      expect(
        (
          await f.app.call('resources.read', {
            ref: started.inputSnapshot.resource.ref,
            basis: started.inputSnapshot.resource.basis,
            encoding: 'utf8',
            limit: 262144,
          })
        ).data,
      ).toBe(snapshot.data);
    } finally {
      await f.close();
    }
  });
}

test('cancel after a committed create leaves its file and missing link with the original run', async () => {
  test.setTimeout(120000);
  const f = await persistenceFixture();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered = false;
  let signal: AbortSignal | undefined;
  let heldOnce = false;
  try {
    const originalStore = f.app.projects.get(f.project.id);
    originalStore.linkArtifact = () => {
      throw new OperationError('unavailable', 'Synthetic actual artifact-link failure');
    };
    const resources = f.app.executionResources.bind(f.app);
    f.app.executionResources = (context) => {
      const port = resources(context);
      return {
        ...port,
        create: async (input) => {
          const result = await port.create(input);
          if (!heldOnce) {
            heldOnce = true;
            entered = true;
            signal = context.signal;
            await held;
          }
          return result;
        },
      };
    };
    const original = await f.start();
    await expect.poll(() => entered, { timeout: 30000 }).toBe(true);
    const cancelled = f.app.call('session.cancel', f.scope);
    await expect.poll(() => signal?.aborted).toBe(true);
    release();
    await cancelled;
    await expect.poll(async () => (await f.app.snapshot(f.scope)).run?.state).toBe('cancelled');
    const text = await readFile(`${f.project.path}/review-plan.json`, 'utf8');
    const history = f.app.projects.get(f.project.id).history('review-plan.json');
    expect(history).toHaveLength(1);
    await f.restart();
    expect((await f.app.snapshot(f.scope)).run?.state).toBe('cancelled');
    await f.send('Continue the work.');
    const next = await f.wait('save');
    expect(next.id).not.toBe(original.runId);
    expect(next.graphProgress?.evidence.roleResults ?? []).toEqual([]);
    const reopened = f.app.projects.get(f.project.id);
    expect(reopened.artifacts(f.scope.sessionId)).toEqual([]);
    expect(reopened.history('review-plan.md')).toEqual([]);
    expect(await readFile(`${f.project.path}/review-plan.json`, 'utf8')).toBe(text);
    expect(reopened.history('review-plan.json')).toEqual(history);
    expect(f.model.requests).toHaveLength(0);
  } finally {
    release();
    await f.close();
  }
});

test('a committed create reply is recovered by its original identity after reopening without another write', async () => {
  test.setTimeout(120000);
  const f = await persistenceFixture();
  let writes = 0;
  try {
    const resources = f.app.executionResources.bind(f.app);
    f.app.executionResources = (context) => {
      const port = resources(context);
      return {
        ...port,
        create: async (input) => {
          const result = await port.create(input);
          writes++;
          if (writes === 1)
            throw new OperationError('outcomeUnknown', 'Synthetic lost committed create reply');
          return result;
        },
      };
    };
    await f.start();
    const stopped = await f.wait('save');
    const text = await readFile(`${f.project.path}/review-plan.json`, 'utf8');
    const history = f.app.projects.get(f.project.id).history('review-plan.json');
    expect(history).toHaveLength(1);
    expect(writes).toBe(1);
    await f.restart();
    const restored = await f.wait('save');
    expect(restored.id).toBe(stopped.id);
    expect(f.model.requests).toHaveLength(0);
    await f.send('Retry original effects.');
    await f.wait('language');
    expect(await readFile(`${f.project.path}/review-plan.json`, 'utf8')).toBe(text);
    expect(f.app.projects.get(f.project.id).history('review-plan.json')).toEqual(history);
    expect(writes).toBe(1);
    expect(f.model.requests).toHaveLength(1);
    expect(f.nodeRequests()).toEqual(['review_response_decision']);
  } finally {
    await f.close();
  }
});

test('a human process edit at confirmation survives reopening and cannot become a new save basis', async () => {
  test.setTimeout(120000);
  const f = await persistenceFixture();
  try {
    await f.start();
    const first = await f.wait('language');
    const saved = first.graphProgress?.evidence.roleResults?.find(
      (item) => item.role === 'process',
    )?.result;
    assert(saved);
    await f.app.call('resources.save', {
      ref: saved.resource.ref,
      basis: saved.resource.basis,
      content: 'Human edit must remain.',
    });
    const history = f.app.projects.get(f.project.id).history('review-plan.json');
    await f.send('Accept the languages.');
    await f.wait('source');
    await f.restart();
    await f.wait('source');
    await f.send('Retry original effects.');
    await f.wait('save');
    expect(await readFile(`${f.project.path}/review-plan.json`, 'utf8')).toBe(
      'Human edit must remain.',
    );
    expect(f.app.projects.get(f.project.id).history('review-plan.json')).toEqual(history);
    const view = await f.app.call('research.graphCalls', {
      ...f.scope,
      invocationId: f.input.invocationId,
    });
    expect(view.calls[0]?.executions[0]?.check.delivery).toBe('incomplete');
  } finally {
    await f.close();
  }
});

test('original create facts can be checked before a changed source stops dependent saves', async () => {
  test.setTimeout(120000);
  const f = await persistenceFixture();
  try {
    const resources = f.app.executionResources.bind(f.app);
    let lost = false;
    f.app.executionResources = (context) => {
      const port = resources(context);
      return {
        ...port,
        create: async (input) => {
          const result = await port.create(input);
          if (!lost) {
            lost = true;
            throw new OperationError('outcomeUnknown', 'Synthetic lost create reply');
          }
          return result;
        },
      };
    };
    await f.start();
    await f.wait('save');
    const history = f.app.projects.get(f.project.id).history('review-plan.json');
    const draft = await f.app.call('resources.describe', {
      locator: { source: 'project', projectId: f.project.id, path: 'draft.txt' },
    });
    await f.app.call('resources.save', {
      ref: draft.ref,
      basis: draft.basis,
      content: 'Changed manuscript; original save must still be checked.',
    });
    await f.send('Retry original effects.');
    const stopped = await f.wait('source');
    expect(stopped.graphProgress?.evidence.roleResults).toContainEqual(
      expect.objectContaining({
        role: 'process',
        result: expect.objectContaining({ editId: history[0]?.id }),
      }),
    );
    expect(f.app.projects.get(f.project.id).history('review-plan.json')).toEqual(history);
    expect(f.app.projects.get(f.project.id).history('review-plan.md')).toEqual([]);
  } finally {
    await f.close();
  }
});

test('a lost create reply and missing association wait for the original control repair', async () => {
  test.setTimeout(120000);
  const f = await persistenceFixture();
  const store = f.app.projects.get(f.project.id);
  const link = store.linkArtifact.bind(store);
  const resources = f.app.executionResources.bind(f.app);
  let result: ResourceSaveResult | undefined;
  let blocked = true;
  store.linkArtifact = (...args) => {
    if (blocked) throw new OperationError('unavailable', 'Synthetic actual artifact-link failure');
    return link(...args);
  };
  f.app.executionResources = (context) => {
    const port = resources(context);
    return {
      ...port,
      create: async (input) => {
        const creation = await port.create(input);
        if (input.path !== 'review-plan.json') return creation;
        assert(creation.state === 'complete');
        result = creation;
        throw new OperationError(
          'outcomeUnknown',
          'Synthetic lost create reply after missing link',
        );
      },
    };
  };
  try {
    await f.start();
    const stopped = await f.wait('save');
    assert(result?.editId);
    const original = result;
    expect(result.association?.state).toBe('unknown');
    const history = store.history('review-plan.json');
    expect(history).toHaveLength(1);
    const next = await f.app.call('session.create', { projectId: f.project.id });
    const scope = { projectId: f.project.id, sessionId: next.id };
    assert(original.resource.ref.source === 'project');
    const prior = { ref: original.resource.ref, basis: original.resource.basis };
    await f.start({
      ...f.input,
      ...scope,
      invocationId: randomUUID(),
      instructionId: randomUUID(),
      materials: [...f.input.materials, prior],
      config: {
        ...f.input.config,
        prior,
        processTarget: { kind: 'create', path: 'unresolved.json' },
        reportTarget: { kind: 'create', path: 'unresolved.md' },
      },
    });
    const awaiting = await f.wait('source', undefined, scope);
    assert(awaiting.graphProgress?.kind === 'graph.waiting');
    expect(f.model.requests).toHaveLength(0);
    await f.app.call('session.send', {
      ...scope,
      instructionId: randomUUID(),
      materials: [],
      text: 'Adjust the plan before checking.',
    });
    await f.wait('source', awaiting.graphProgress.wait.waitId, scope);
    expect(store.history('unresolved.json')).toEqual([]);
    expect(store.history('unresolved.md')).toEqual([]);
    expect(store.artifacts(f.scope.sessionId)).toEqual([]);
    const before = await f.app.call('research.graphCalls', {
      ...f.scope,
      invocationId: f.input.invocationId,
    });
    expect(before.calls[0]?.executions[0]?.check.delivery).toBe('incomplete');
    expect(f.nodeRequests()).toEqual(['review_response_decision']);
    blocked = false;
    assert(stopped.graphProgress?.kind === 'graph.waiting');
    await f.send('Retry original effects.');
    await f.wait('save', stopped.graphProgress.wait.waitId);
    expect(store.artifacts(f.scope.sessionId)).toEqual([]);
    expect(store.history('review-plan.json')).toEqual(history);
    const linked = await f.app.call('artifacts.reconcile', {
      ...f.scope,
      runId: stopped.id,
      paths: ['review-plan.json'],
    });
    expect(linked[0]?.state).toBe('linked');
    expect(store.history('review-plan.json')).toEqual(history);
    await f.restart();
    await f.wait('save');
    expect(f.nodeRequests()).toEqual(['review_response_decision', 'review_response_decision']);
    await f.send('Retry original effects.');
    const language = await f.wait('language');
    expect(
      language.graphProgress?.evidence.roleResults?.find((item) => item.role === 'process')?.result,
    ).toMatchObject({
      editId: original.editId,
      resource: { ref: original.resource.ref, basis: original.resource.basis },
    });
    expect(f.app.projects.get(f.project.id).history('review-plan.json')).toEqual(history);
    expect(f.nodeRequests()).toEqual([
      'review_response_decision',
      'review_response_decision',
      'review_response_decision',
    ]);
  } finally {
    blocked = false;
    await f.close();
  }
});

test('a committed update with a lost reply resumes only after its real association is repaired', async () => {
  test.setTimeout(120000);
  const f = await persistenceFixture();
  let writes = 0;
  try {
    const path = 'review-plan.json';
    await f.app.call('files.save', {
      projectId: f.project.id,
      path,
      content: 'Original process file',
    });
    const { ref, basis } = await f.app.call('resources.describe', {
      locator: { source: 'project', projectId: f.project.id, path },
    });
    Object.assign(f.input.config, { processTarget: { kind: 'update', resource: { ref, basis } } });
    const store = f.app.projects.get(f.project.id);
    store.database.exec(
      "CREATE TRIGGER reject_review_update_link BEFORE INSERT ON artifacts BEGIN SELECT RAISE(ABORT, 'association unavailable'); END",
    );
    const resources = f.app.executionResources.bind(f.app);
    f.app.executionResources = (context) => {
      const port = resources(context);
      return {
        ...port,
        save: async (input) => {
          await port.save(input);
          writes++;
          throw new OperationError('outcomeUnknown', 'Synthetic lost update reply');
        },
      };
    };
    const started = await f.start();
    await f.wait('save');
    const history = store.history(path);
    expect(writes).toBe(1);
    const committed = history.find(
      (item) => item.beforeEvidence && item.origin?.kind === 'execution',
    );
    assert(committed);
    store.database.exec('DROP TRIGGER reject_review_update_link');
    await f.restart();
    const restored = await f.wait('save');
    assert(restored.graphProgress?.kind === 'graph.waiting');
    await f.send('Retry original effects.');
    await f.wait('save', restored.graphProgress.wait.waitId);
    const reopened = f.app.projects.get(f.project.id);
    expect(reopened.artifacts(f.scope.sessionId)).toEqual([]);
    expect(reopened.history(path)).toEqual(history);
    await expect(
      f.app.call('artifacts.reconcile', { ...f.scope, runId: started.runId, paths: [path] }),
    ).resolves.toMatchObject([{ fileId: committed.fileId, state: 'linked' }]);
    await f.send('Retry original effects.');
    const recovered = await f.wait('language');
    expect(recovered.id).toBe(started.runId);
    expect(
      recovered.graphProgress?.evidence.roleResults?.find((item) => item.role === 'process')
        ?.result,
    ).toMatchObject({ editId: committed.id, resource: committed.afterEvidence });
    expect(reopened.history(path)).toEqual(history);
    expect(reopened.history('review-plan.md')).toHaveLength(1);
  } finally {
    await f.close();
  }
});
