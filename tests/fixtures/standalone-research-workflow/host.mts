import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { Broker } from '@scholoom/broker/contracts';
import {
  createHarness,
  ExecutionGraphs,
  type Harness,
  HarnessRecords,
} from '@scholoom/harness/node';
import { LiteratureCatalog } from '@scholoom/library/node';
import { factoryDefaults } from '@scholoom/models';
import { ModelAccess } from '@scholoom/models/execution';
import { ProcessAdmission } from '@scholoom/platform/node';
import { initializeProjectContainer } from '@scholoom/projects/container';
import { type ProjectStore, Projects } from '@scholoom/projects/node';
import type { ContractInputs, ContractOutputs } from '@scholoom/protocol/contracts';
import { type CallArguments, type CallContext, OperationError } from '@scholoom/protocol/core';
import { harnessModuleOperations } from '@scholoom/protocol/harness';
import { libraryModuleOperations, libraryOperations } from '@scholoom/protocol/library';
import {
  type FileEditOrigin,
  projectExecutionOperations,
  projectHarnessOperations,
} from '@scholoom/protocol/projects';
import {
  type ResearchInputs,
  type ResearchOutputs,
  researchModuleOperations,
  researchOperations,
} from '@scholoom/protocol/research';
import {
  type ExecutionResourcePort,
  type ResourceEvidence,
  type ResourceInputs,
  type ResourceOutputs,
  type ResourceRef,
  resourceCreationOperations,
  resourceOperations,
} from '@scholoom/protocol/resources';
import { graphArtifactOperation, ResearchRecords, ResearchRuntime } from '@scholoom/research/node';
import {
  LiteratureRuntime,
  literatureAnalysis,
  literatureAnalysisFactory,
} from '@scholoom/research-workflows';
import {
  literatureAnalysisSource,
  literatureScoringResponse,
} from './tests/fixtures/literature-analysis-model.js';
import { createModelServer, type ModelServer } from './tests/model-server.js';

const contracts = {
  'library.attachment': libraryOperations['library.attachment'],
  'library.readAttachment': libraryOperations['library.readAttachment'],
  'library.analysis': libraryOperations['library.analysis'],
  'library.analysisReceipt': libraryOperations['library.analysisReceipt'],
  'library.acceptAnalysis': libraryModuleOperations['library.acceptAnalysis'],
  'project.check': projectHarnessOperations['project.check'],
  'project.artifacts': projectHarnessOperations['project.artifacts'],
  'project.linkArtifact': projectHarnessOperations['project.linkArtifact'],
  'project.editEvidence': projectExecutionOperations['project.editEvidence'],
  'files.read': projectHarnessOperations['files.read'],
  'files.readBytes': projectHarnessOperations['files.readBytes'],
  'files.resolve': projectHarnessOperations['files.resolve'],
  'resources.describe': resourceOperations['resources.describe'],
  'resources.read': resourceOperations['resources.read'],
  ...resourceCreationOperations,
  'harness.executions': harnessModuleOperations['harness.executions'],
  'harness.startGraph': harnessModuleOperations['harness.startGraph'],
  'session.check': harnessModuleOperations['session.check'],
  'research.requestGraph': researchOperations['research.requestGraph'],
  'research.graphCalls': researchOperations['research.graphCalls'],
  'research.acceptAnalysis': researchOperations['research.acceptAnalysis'],
  'research.startGraph': researchModuleOperations['research.startGraph'],
  'research.literatureRuntime': researchModuleOperations['research.literatureRuntime'],
};

const python = process.env.SCHOOLOOM_LITERATURE_PYTHON;
const failureMode = process.argv[3];
assert(process.argv[2], 'Pass an evidence directory.');
assert(python || failureMode === 'missing-python', 'Select a prepared Python interpreter.');
const root = resolve(process.argv[2]);
const profile = join(root, 'profile');
await mkdir(root);
const product: CallContext = {
  role: 'product',
  moduleId: 'consumer',
  principal: { kind: 'human', id: 'reviewer' },
};
const system: CallContext = {
  role: 'host',
  moduleId: 'consumer',
  principal: { kind: 'system', id: 'consumer' },
};
const workerEntry = new URL('./workflow-worker.mjs', import.meta.url);
const grant = { read: true, write: true, send: true, autoBackup: false };
let server: ModelServer;
server = await createModelServer({ respond: (input) => literatureScoringResponse(server)(input) });

type HumanMethod =
  | 'research.requestGraph'
  | 'research.graphCalls'
  | 'research.acceptAnalysis'
  | 'resources.describe';
type HumanInputs = Pick<ResearchInputs & ResourceInputs, HumanMethod>;
type HumanOutputs = Pick<ResearchOutputs & ResourceOutputs, HumanMethod>;
type OpenedHost = {
  project: ProjectStore;
  projectId: string;
  library: LiteratureCatalog;
  libraryId: string;
  harness: Harness;
  caller: {
    call<A extends CallArguments<HumanInputs, HumanMethod>>(
      ...args: A
    ): Promise<HumanOutputs[A[0]]>;
  };
  publicationCalls: number;
  loseAcknowledgment: Set<string>;
  close(): Promise<void>;
};

async function open(initial: boolean): Promise<OpenedHost> {
  const projects = new Projects(profile, initializeProjectContainer);
  const library = new LiteratureCatalog(profile, () => {});
  await projects.initialize();
  await library.initialize();
  const project = initial
    ? await projects.create(join(root, 'project'))
    : await projects.open(join(root, 'project'));
  const projectId = project.project.id;
  if (initial) {
    project.grant({ trust: 'trusted', autoBackup: false });
    library.grant(grant);
  }
  const libraryId = library.status().id;
  const broker = new Broker<
    typeof contracts,
    ContractInputs<typeof contracts>,
    ContractOutputs<typeof contracts>,
    CallContext
  >(contracts);
  const port = <K extends keyof typeof contracts>(context: CallContext, ...methods: K[]) =>
    broker.consumer(context, methods);
  const checks = new WeakMap<AbortSignal, () => void>();
  const publishing = new WeakMap<AbortSignal, { caller: CallContext; check: () => void }>();
  const projectRecord = {
    id: projectId,
    internal: project.internal,
    records: new HarnessRecords(project.internal),
  };
  const processes = new ProcessAdmission();
  const deny = () =>
    new OperationError('permissionDenied', 'Host operation is outside the selected scope.');
  const unavailable = () =>
    new OperationError('unavailable', 'This text-only host has no provider for this operation.');
  const unsupported = async () => {
    throw unavailable();
  };
  const changed = () =>
    new OperationError('contentChanged', 'The selected material or result changed.');

  function checkProject(id: string, context: CallContext) {
    context.signal?.throwIfAborted();
    if (id !== projectId || (context.projectId && context.projectId !== id)) throw deny();
    if (context.role === 'execution') {
      harness.checkExecutionContext(context);
      project.check('send');
    }
    return project;
  }

  function checkMaterial(ref: ResourceRef, context: CallContext, send: boolean) {
    checkProject(projectId, context);
    if (
      ref.source !== 'library' ||
      ref.libraryId !== libraryId ||
      library.status().id !== libraryId
    )
      throw new OperationError(
        'instanceMismatch',
        'The reference must identify the original library.',
      );
    library.check('read');
    if (send) {
      project.check('send');
      library.check('send');
    }
    return ref;
  }

  function resourcePorts(context: CallContext): ExecutionResourcePort {
    const selected = port(
      context,
      'resources.describe',
      'resources.read',
      'resources.create',
      'resources.creation',
    );
    return {
      describe: (locator) => selected.call('resources.describe', { locator }),
      read: (input) => selected.call('resources.read', input),
      create: (input) => selected.call('resources.create', input),
      creation: (input) => selected.call('resources.creation', input),
      save: unsupported,
      document: unsupported,
    };
  }

  async function authorizeMaterials(materials: readonly ResourceEvidence[], context: CallContext) {
    const check = () => {
      checkProject(projectId, context);
      for (const item of materials) checkMaterial(item.ref, context, true);
    };
    check();
    for (const item of materials) {
      const descriptor = await resourcePorts(context).describe(item.ref);
      if (
        !descriptor.capabilities.read ||
        descriptor.basis !== item.basis ||
        !isDeepStrictEqual(descriptor.ref, item.ref)
      )
        throw changed();
    }
    check();
    return check;
  }

  const harness = createHarness({
    projects: {
      get: (id) => {
        if (id !== projectId) throw deny();
        return projectRecord;
      },
      all: () => [projectRecord],
      touch: () => project.touch(),
    },
    model: new ModelAccess(
      {
        get: async () => ({ key: 'synthetic', source: 'environment' }),
        status: async () => ({ configured: true, source: 'environment' }),
      },
      { load: async () => ({ ...factoryDefaults }), save: async () => {} },
      server.url,
    ),
    processes,
    workerEntry,
    graphs: new ExecutionGraphs([literatureAnalysisFactory]),
    executionResources: resourcePorts,
    contextBridge: {
      read: () => {
        throw unavailable();
      },
      resources: (context) => ({
        port: resourcePorts(context),
        check: (materials, usedLibrary) => {
          checkProject(projectId, context).check('send');
          if (usedLibrary) {
            library.check('read');
            library.check('send');
          }
          for (const item of materials)
            if (item.ref.source === 'library') checkMaterial(item.ref, context, true);
        },
      }),
    },
    graphMaterials: async (graph, context, bind) => {
      if (!bind && graph.libraryId !== libraryId)
        throw new OperationError('instanceMismatch', 'The original library is unavailable.');
      // Harness resolves the saved binding before the new worker acquires an instance.
      const check = await authorizeMaterials(graph.materials, {
        ...system,
        ...(context.signal ? { signal: context.signal } : {}),
      });
      return { libraryId, check };
    },
    literatureRuntimePort: (input, context) =>
      port(context, 'research.literatureRuntime').call('research.literatureRuntime', input),
    projectPort: (context) => {
      const selected = port(
        context,
        'project.check',
        'project.artifacts',
        'project.linkArtifact',
        'files.readBytes',
        'files.resolve',
      );
      return {
        'project.check': (input) => selected.call('project.check', input),
        'project.artifacts': (input) => selected.call('project.artifacts', input),
        'project.linkArtifact': (input) => selected.call('project.linkArtifact', input),
        'files.readBytes': (input) => selected.call('files.readBytes', input),
        'files.resolve': (input) => selected.call('files.resolve', input),
        'files.changes': unsupported,
        'files.edit': unsupported,
        'project.path': unsupported,
        'project.material': unsupported,
        'files.read': unsupported,
        'files.operation': unsupported,
        'files.mkdir': unsupported,
        'files.rename': unsupported,
        'files.trash': unsupported,
        'files.restore': unsupported,
        'files.trashList': unsupported,
        'projects.list': unsupported,
      };
    },
  });

  const bridge = new LiteratureRuntime({
    python,
    processes,
    directory: (context, origin) =>
      join(
        project.internal,
        'literature-analysis',
        graphArtifactOperation(origin, context.sessionId!),
      ),
    check: async (context) => {
      checkProject(projectId, context).check('send');
      library.check('send');
    },
    resources: resourcePorts,
  });
  const research = new ResearchRuntime(
    () => project.touch(),
    {
      records: () => new ResearchRecords(project.internal),
      files: () => {
        throw unavailable();
      },
      session: (input) => port(system, 'session.check').call('session.check', input),
      execute: unsupported,
      graphs: {
        start: (input, context) =>
          port(context ?? system, 'harness.startGraph').call('harness.startGraph', input),
        executions: (input) => port(system, 'harness.executions').call('harness.executions', input),
        read: (input, context) => resourcePorts(context).read(input),
        verifySave: async ({ projectId: id, sessionId, run, result }, context) => {
          const { resource, editId } = result;
          if (
            resource.ref.source !== 'project' ||
            resource.ref.projectId !== id ||
            run.sessionId !== sessionId ||
            !editId
          )
            return { saved: 'unknown', associated: false };
          const evidence = port(context, 'project.editEvidence', 'project.artifacts');
          const edit = await evidence.call('project.editEvidence', {
            projectId: id,
            fileId: resource.ref.fileId,
            editId,
          });
          const associated = (
            await evidence.call('project.artifacts', {
              projectId: id,
              sessionId,
              item: { runId: run.id, fileId: resource.ref.fileId },
            })
          ).some((link) => link.state === 'linked');
          const origin = edit.origin;
          const exact =
            origin?.kind === 'execution' &&
            origin.projectId === id &&
            origin.sessionId === sessionId &&
            origin.principal.id === sessionId &&
            origin.runId === run.id &&
            !!origin.instanceId &&
            isDeepStrictEqual(edit.afterEvidence, { ref: resource.ref, basis: resource.basis });
          return { saved: exact ? 'confirmed' : 'unknown', associated };
        },
        request: {
          authorize: (input, context) => authorizeMaterials(input.materials, context),
          start: async (input, context, check) => {
            const signal = AbortSignal.any(context.signal ? [context.signal] : []);
            checks.set(signal, check);
            try {
              return await port(
                { ...system, projectId, sessionId: input.sessionId, signal },
                'research.startGraph',
              ).call('research.startGraph', input);
            } finally {
              checks.delete(signal);
            }
          },
        },
      },
      analyses: {
        authorize: (input, context) => () => {
          if (
            context.role !== 'product' ||
            context.principal.kind !== 'human' ||
            input.libraryId !== libraryId ||
            harness.getSession(projectId, input.sessionId).archived
          )
            throw deny();
          checkProject(input.projectId, context).check('send');
          library.check('read');
          library.check('write');
        },
        analysis: (input, context) =>
          port(context, 'library.analysis').call('library.analysis', input),
        receipt: (input, context) =>
          port(context, 'library.analysisReceipt').call('library.analysisReceipt', input),
        source: async ({ ref, basis }, context) => {
          const original = checkMaterial(ref, context, false);
          const item = await port(context, 'library.attachment').call('library.attachment', {
            attachmentId: original.attachmentId,
          });
          if (
            item.materialVersionId !== basis ||
            basis !== original.materialVersionId ||
            item.state !== 'available'
          )
            throw changed();
          if (!item.sourceId)
            throw new OperationError('notFound', 'The original has no catalog record.');
          return item.sourceId;
        },
        publish: async (input, caller, check) => {
          const signal = AbortSignal.any(caller.signal ? [caller.signal] : []);
          publishing.set(signal, { caller, check });
          try {
            return await port({ ...system, signal }, 'library.acceptAnalysis').call(
              'library.acceptAnalysis',
              input,
            );
          } finally {
            publishing.delete(signal);
          }
        },
        adopt: async (input, revision, context, check) => {
          const path = `research/analysis-adoptions/${input.requestId}.md`;
          const operationId = graphArtifactOperation(input.requestId, 'analysis-adoption');
          const owner = `research-analysis:${input.requestId}`;
          const link = {
            libraryId,
            analysisId: input.analysisId,
            revision,
            purpose: input.purpose,
            originSessionId: input.originSessionId,
            invocationId: input.invocationId,
            runId: input.runId,
          };
          check();
          if (!project.creations.find(operationId, owner)) {
            await project.save(
              path,
              `# Analysis adoption\n\n${JSON.stringify(link)}\n`,
              undefined,
              undefined,
              undefined,
              {
                operationId,
                owner,
                origin: {
                  kind: 'human',
                  projectId,
                  moduleId: context.moduleId,
                  principal: { kind: 'human', id: context.principal.id },
                },
                sessionId: input.sessionId,
              },
            );
          }
          const receipt = await project.creations.query(operationId, owner);
          check();
          return {
            path,
            operationId,
            state: receipt.value.state === 'complete' ? 'confirmed' : 'unknown',
            ...(receipt.value.fileId ? { fileId: receipt.value.fileId } : {}),
          };
        },
      },
    },
    [literatureAnalysis],
  );

  function executionOrigin(context: CallContext): Extract<FileEditOrigin, { kind: 'execution' }> {
    checkProject(projectId, context);
    if (
      context.role !== 'execution' ||
      context.principal.kind !== 'agent' ||
      context.principal.id !== context.sessionId ||
      !context.runId ||
      !context.instanceId
    )
      throw deny();
    return {
      kind: 'execution',
      projectId,
      moduleId: context.moduleId,
      principal: { kind: 'agent', id: context.sessionId },
      sessionId: context.sessionId,
      runId: context.runId,
      instanceId: context.instanceId,
      instructionContext: { state: 'unknown', reason: 'notCaptured' },
      tool: { state: 'unknown', reason: 'notToolOperation' },
    };
  }

  async function describeProject(fileId: string, context: CallContext) {
    const { resourceBasis: basis, path } = await port(context, 'files.readBytes').call(
      'files.readBytes',
      {
        projectId,
        fileId,
        limit: 1,
      },
    );
    return {
      basis,
      path,
      name: path.split('/').at(-1)!,
      format: 'text' as const,
      ref: { source: 'project' as const, projectId, fileId },
      capabilities: { read: true, write: true, render: false, readingRecords: false },
    };
  }

  async function creation(operationId: string, context: CallContext) {
    const origin = executionOrigin(context);
    const row = await project.creations.query(operationId, `workflow:${origin.sessionId}`);
    if (row.details.creation?.runId !== origin.runId) throw deny();
    const edit = row.details.creation.edit;
    if (row.value.state !== 'complete' || !edit.fileId)
      return { operationId, state: 'unknown' as const };
    const resource = await describeProject(edit.fileId, context);
    if (edit.afterEvidence?.basis !== resource.basis) throw changed();
    const association = await harness.recordSavedResource(
      projectId,
      origin.sessionId,
      origin.runId,
      resource.path,
      edit.fileId,
      { resourceBasis: resource.basis },
      operationId,
    );
    return { operationId, state: 'complete' as const, resource, editId: edit.id, association };
  }

  let publicationCalls = 0;
  const loseAcknowledgment = new Set<string>();
  broker.register('library', {
    'library.attachment': ({ attachmentId }, context) => {
      if (context.role === 'execution') checkProject(projectId, context).check('send');
      return library.attachment(attachmentId);
    },
    'library.readAttachment': (input, context) => {
      if (context.role === 'execution') {
        checkProject(projectId, context);
        library.check('send');
      }
      return library.readAttachment(input);
    },
    'library.analysis': (input) => library.analysis(input),
    'library.analysisReceipt': (input) => library.analysisReceipt(input),
    'library.acceptAnalysis': async (input, context) => {
      const authorization = context.signal && publishing.get(context.signal);
      if (!authorization) throw deny();
      authorization.check();
      publicationCalls++;
      const receipt = await library.acceptAnalysis(
        input,
        authorization.caller.principal,
        authorization.check,
      );
      if (loseAcknowledgment.has(input.requestId))
        throw new OperationError(
          'outcomeUnknown',
          'Controlled response loss after library commit.',
        );
      return receipt;
    },
  });
  broker.register('project', {
    'project.check': ({ projectId: id, access }, context) => {
      checkProject(id, context).check(access);
      return { ok: true };
    },
    'project.artifacts': ({ projectId: id, sessionId, item }, context) =>
      checkProject(id, context).artifacts(sessionId, item),
    'project.linkArtifact': ({ projectId: id, sessionId, artifact }, context) => {
      checkProject(id, context).linkArtifact(sessionId, artifact);
      return { ok: true };
    },
    'project.editEvidence': ({ projectId: id, fileId, editId }, context) => {
      const { id: edit, origin, afterEvidence } = checkProject(id, context).edit(fileId, editId);
      return {
        id: edit,
        fileId,
        ...(origin ? { origin } : {}),
        ...(afterEvidence ? { afterEvidence } : {}),
      };
    },
    'files.read': ({ projectId: id, path, offset }, context) =>
      checkProject(id, context).read(path, offset),
    'files.resolve': ({ projectId: id, fileIds }, context) =>
      checkProject(id, context).files.resolve(fileIds),
    'files.readBytes': ({ projectId: id, fileId, ...options }, context) =>
      checkProject(id, context).files.readBytes(fileId, options),
  });
  broker.register('resources', {
    'resources.describe': async ({ locator }, context) => {
      if (locator.source === 'project') {
        checkProject(locator.projectId, context);
        if (!locator.fileId) throw deny();
        return describeProject(locator.fileId, context);
      }
      const ref = checkMaterial(locator, context, context.role === 'execution');
      const item = await port(context, 'library.attachment').call('library.attachment', {
        attachmentId: ref.attachmentId,
      });
      checkMaterial(ref, context, context.role === 'execution');
      if (item.materialVersionId !== ref.materialVersionId || item.state === 'changed')
        throw changed();
      return {
        ref,
        basis: item.materialVersionId,
        name: 'original.txt',
        format: 'text',
        capabilities: {
          read: item.state === 'available',
          write: false,
          render: false,
          readingRecords: false,
        },
      };
    },
    'resources.read': async ({ ref, basis, encoding, offset = 0, limit = 65536 }, context) => {
      if (ref.source === 'project' && encoding === 'utf8') {
        checkProject(ref.projectId, context);
        const descriptor = await describeProject(ref.fileId, context);
        if (descriptor.basis !== basis) throw changed();
        const { content, truncated } = await port(context, 'files.read').call('files.read', {
          projectId,
          path: descriptor.path,
        });
        if (truncated || (await describeProject(ref.fileId, context)).basis !== basis)
          throw changed();
        const data = content.slice(offset, offset + limit);
        const next = offset + data.length;
        return {
          ref,
          basis,
          offset,
          data,
          unit: 'utf16',
          size: content.length,
          truncated: false,
          ...(next < content.length ? { nextOffset: next } : {}),
        };
      }
      const original = checkMaterial(ref, context, context.role === 'execution');
      if (basis !== original.materialVersionId) throw changed();
      const chunk = await port(context, 'library.readAttachment').call('library.readAttachment', {
        attachmentId: original.attachmentId,
        offset: encoding === 'base64' ? offset : 0,
        limit: encoding === 'base64' ? limit : 262144,
      });
      checkMaterial(original, context, context.role === 'execution');
      if (chunk.materialVersionId !== basis) throw changed();
      if (encoding === 'utf8') {
        if (chunk.nextOffset !== undefined) throw unavailable();
        const content = new TextDecoder('utf-8', { fatal: true }).decode(
          Buffer.from(chunk.base64, 'base64'),
        );
        const data = content.slice(offset, offset + limit);
        const next = offset + data.length;
        return {
          ref,
          basis,
          offset,
          data,
          unit: 'utf16',
          size: content.length,
          truncated: false,
          ...(next < content.length ? { nextOffset: next } : {}),
        };
      }
      return {
        ref,
        basis,
        offset: chunk.offset,
        data: chunk.base64,
        unit: 'byte',
        size: chunk.byteLength,
        truncated: false,
        ...(chunk.nextOffset !== undefined ? { nextOffset: chunk.nextOffset } : {}),
      };
    },
    'resources.create': async ({ projectId: id, operationId, path, content }, context) => {
      checkProject(id, context);
      const origin = executionOrigin(context);
      await projects.withAccess(
        context,
        () =>
          project.save(path, content, undefined, undefined, undefined, {
            operationId,
            owner: `workflow:${origin.sessionId}`,
            origin,
            sessionId: origin.sessionId,
            runId: origin.runId,
          }),
        () => harness.checkExecutionContext(context),
      );
      return creation(operationId, context);
    },
    'resources.creation': ({ projectId: id, operationId }, context) => {
      checkProject(id, context);
      return creation(operationId, context);
    },
  });
  broker.register('harness', {
    'harness.executions': (input, context) => {
      if (context.role !== 'host' || context.principal.kind !== 'system') throw deny();
      checkProject(input.projectId, context);
      return harness.executions(input);
    },
    'harness.startGraph': (input, context) => {
      const check = context.signal && checks.get(context.signal);
      if (!check) throw deny();
      return harness.send(
        {
          projectId: input.projectId,
          sessionId: input.sessionId,
          instructionId: input.instructionId,
          text: input.text,
          materials: [],
        },
        undefined,
        input.execution,
        check,
      );
    },
    'session.check': ({ projectId: id, sessionId }, context) =>
      harness.getSession(checkProject(id, context).project.id, sessionId),
  });
  broker.register('research', {
    'research.requestGraph': (input, context) => research.graphCalls.request(input, context),
    'research.startGraph': (input, context) => research.graphCalls.start(input, context),
    'research.graphCalls': (input, context) => research.graphCalls.list(input, context),
    'research.acceptAnalysis': (input, context) => research.analyses.accept(input, context),
    'research.literatureRuntime': async (input, context) => {
      const origin = executionOrigin(context);
      const [run] = (
        await port(system, 'harness.executions').call('harness.executions', {
          projectId,
          sessionId: origin.sessionId,
          runId: origin.runId,
          limit: 1,
        })
      ).runs;
      const graph = run?.graph;
      if (
        graph?.graphId !== literatureAnalysis.definition.graphId ||
        graph.version !== literatureAnalysis.definition.version ||
        graph.originInstructionId !== input.originInstructionId ||
        (input.source && !graph.materials?.some((item) => isDeepStrictEqual(item, input.source)))
      )
        throw deny();
      const result = await bridge.call(input, context);
      if (input.command === 'prepare' && result.requests?.length) {
        if (failureMode === 'revoke-before-model') library.grant({ ...grant, send: false });
        if (failureMode === 'change-before-model')
          await writeFile(join(root, 'original.txt'), 'Replacement content signed by no source.\n');
      }
      return result;
    },
  });
  await harness.initialize();
  return {
    project,
    projectId,
    library,
    libraryId,
    harness,
    caller: port(
      product,
      'research.requestGraph',
      'research.graphCalls',
      'research.acceptAnalysis',
      'resources.describe',
    ),
    get publicationCalls() {
      return publicationCalls;
    },
    loseAcknowledgment,
    async close() {
      await harness.close();
      research.close();
      await library.close();
      await projects.close();
    },
  };
}

async function until<T>(read: () => T | Promise<T>, ready: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 90_000;
  for (;;) {
    const value = await read();
    if (ready(value)) return value;
    if (Date.now() >= deadline) throw new Error(`Timed out: ${JSON.stringify(value)}`);
    await delay(100);
  }
}

let host: OpenedHost | undefined;
try {
  host = await open(true);
  const { library, libraryId, harness, project, projectId, caller } = host;
  for (const directory of ['analysis', 'research', 'research/analysis-adoptions'])
    await project.files.mutate('mkdir', randomUUID(), { path: directory });
  const originalPath = join(root, 'original.txt');
  await writeFile(originalPath, literatureAnalysisSource);
  const batch = library.importFiles({
    batchId: randomUUID(),
    paths: [originalPath],
    storage: failureMode === 'change-before-model' ? 'linked' : 'managed',
    purpose: 'body',
    version: 'published',
    origin: 'standalone-workflow',
  });
  const completed = await until(
    () => library.batch({ batchId: batch.id }),
    (result) => result.batch.state === 'completed',
  );
  const sourceId = completed.entries[0]?.sourceId;
  assert(sourceId);
  const [attachment] = (await library.attachments({ sourceId })).attachments;
  assert(attachment);
  const descriptor = await caller.call('resources.describe', {
    locator: {
      source: 'library',
      libraryId,
      attachmentId: attachment.id,
      materialVersionId: attachment.materialVersionId,
    },
  });
  assert(descriptor.ref.source === 'library');
  const original = { ref: descriptor.ref, basis: descriptor.basis };
  const session = await harness.callSession('session.create', { projectId });
  const scope = { projectId, sessionId: session.id };
  const request = {
    ...scope,
    invocationId: randomUUID(),
    instructionId: randomUUID(),
    graphId: literatureAnalysis.definition.graphId,
    version: '1',
    config: { outputDirectory: 'analysis', scoreOnly: true, language: 'en-US' },
    materials: [original],
    text: 'Score the synthetic original and save the actual roles.',
  };
  const modelBefore = server.requests.length;
  await assert.rejects(
    caller.call('research.requestGraph', {
      ...request,
      materials: [
        { ref: { ...descriptor.ref, materialVersionId: randomUUID() }, basis: randomUUID() },
      ],
    }),
    { code: 'contentChanged' },
  );
  library.grant({ ...grant, send: false });
  await assert.rejects(caller.call('research.requestGraph', request), { code: 'permissionDenied' });
  library.grant(grant);
  assert.equal(server.requests.length, modelBefore);
  const accepted = await caller.call('research.requestGraph', request);
  const finished = await until(
    async () => (await harness.snapshot(projectId, session.id)).run,
    (run) => !!run && ['completed', 'waiting', 'failed', 'interrupted'].includes(run.state),
  );
  assert(finished);
  if (failureMode) {
    switch (failureMode) {
      case 'missing-bridge':
        assert.equal(finished.state, 'waiting', JSON.stringify(finished));
        assert.match(JSON.stringify(finished.graphProgress), /Python.*资源缺失/);
        break;
      case 'missing-python':
        assert.equal(finished.state, 'waiting', JSON.stringify(finished));
        assert.match(JSON.stringify(finished.graphProgress), /Python环境/);
        break;
      case 'revoke-before-model':
        assert.equal(finished.state, 'failed', JSON.stringify(finished));
        assert.match(finished.error ?? '', /send/);
        assert.equal(library.status().send, false);
        break;
      case 'change-before-model':
        assert.equal(finished.state, 'waiting', JSON.stringify(finished));
        assert.equal((await library.attachment(attachment.id)).state, 'changed');
        break;
      default:
        throw new Error(`Unknown fixture mode ${failureMode}`);
    }
    assert.equal(server.requests.length, modelBefore);
    assert.equal(library.analyses({ libraryId, sourceId }).analyses.length, 0);
    assert.equal((await library.attachment(attachment.id)).id, attachment.id);
    await writeFile(
      join(root, 'result.json'),
      JSON.stringify(
        {
          state: finished.state,
          progress: finished.graphProgress,
          error: finished.error,
          modelCalls: server.requests.length,
        },
        null,
        2,
      ),
    );
  } else {
    assert.equal(finished.state, 'completed', JSON.stringify(finished));
    assert.equal(finished.graph?.stateFormatVersion, '1');
    assert.equal(finished.graph?.libraryId, libraryId);
    assert(server.requests.length > modelBefore);
    assert.equal(library.analyses({ libraryId, sourceId }).analyses.length, 0);
    const proof = await caller.call('research.graphCalls', {
      ...scope,
      invocationId: request.invocationId,
    });
    assert.equal(proof.calls[0]?.executions[0]?.check.delivery, 'usable', JSON.stringify(proof));
    const selection = {
      ...scope,
      originSessionId: session.id,
      invocationId: request.invocationId,
      runId: accepted.runId,
      libraryId,
      requestId: randomUUID(),
      analysisId: randomUUID(),
      expectedRevision: 0,
      purpose: { kind: 'general' as const },
    };
    // Lose the write acknowledgment and make the first post-write read temporarily unavailable.
    host.loseAcknowledgment.add(selection.requestId);
    const receipt = library.analysisReceipt.bind(library);
    library.analysisReceipt = (input) =>
      host?.publicationCalls && input.requestId === selection.requestId
        ? { libraryId, requestId: input.requestId, state: 'notFound' }
        : receipt(input);
    const unknown = await caller.call('research.acceptAnalysis', selection);
    assert.equal(unknown.library.state, 'unknown');
    assert.equal(unknown.adoption.state, 'notAttempted');
    assert.equal(host.publicationCalls, 1);
    const modelCalls = server.requests.length;
    await host.close();
    host = undefined;
    host = await open(false);
    const queried = await host.caller.call('research.graphCalls', {
      ...scope,
      invocationId: request.invocationId,
    });
    assert.equal(queried.calls[0]?.executions[0]?.run.id, accepted.runId);
    const creationReceipt = host.project.creations.query.bind(host.project.creations);
    const adoptionOperation = graphArtifactOperation(selection.requestId, 'analysis-adoption');
    host.project.creations.query = async (operationId, owner) => {
      const receipt = await creationReceipt(operationId, owner);
      if (operationId === adoptionOperation)
        throw new OperationError('outcomeUnknown', 'Controlled response loss after project save.');
      return receipt;
    };
    const partial = await host.caller.call('research.acceptAnalysis', selection);
    assert.equal(partial.library.state, 'committed');
    assert.equal(partial.adoption.state, 'unknown');
    const firstPointer = await readFile(join(project.project.path, partial.adoption.path), 'utf8');
    host.project.creations.query = creationReceipt;
    const recovered = await host.caller.call('research.acceptAnalysis', selection);
    assert.equal(host.publicationCalls, 0);
    assert.equal(server.requests.length, modelCalls);
    assert.equal(recovered.library.state, 'committed');
    assert.equal(recovered.library.revision, 1);
    assert.equal(recovered.adoption.state, 'confirmed');
    const { analysis } = await host.library.analysis({
      libraryId,
      analysisId: selection.analysisId,
      revision: 1,
    });
    assert.deepEqual(analysis.provenance.original, original);
    assert.equal(analysis.provenance.runId, accepted.runId);
    assert.equal(analysis.provenance.instructionId, request.instructionId);
    assert.equal(analysis.provenance.sourceId, sourceId);
    assert.deepEqual(analysis.contents.map(({ role }) => role).sort(), ['process', 'score']);
    for (const [role, file] of [
      ['process', 'process.md'],
      ['score', 'literature_score.json'],
    ] as const) {
      const { text } = await host.library.readAnalysis({
        libraryId,
        analysisId: selection.analysisId,
        revision: 1,
        role,
      });
      assert.equal(text, await readFile(join(project.project.path, 'analysis', file), 'utf8'));
      if (role === 'score') assert.equal(JSON.parse(text).schema, 'literature_score.v1');
    }
    const bytes = await host.library.readAttachment({ attachmentId: attachment.id });
    assert.equal(bytes.materialVersionId, attachment.materialVersionId);
    assert.equal(Buffer.from(bytes.base64, 'base64').toString('utf8'), literatureAnalysisSource);
    const pointer = await readFile(join(project.project.path, recovered.adoption.path), 'utf8');
    assert.equal(pointer, firstPointer);
    assert(pointer.includes(selection.analysisId) && pointer.includes(accepted.runId));
    await writeFile(
      join(root, 'result.json'),
      JSON.stringify(
        {
          request,
          accepted,
          unknown,
          partial,
          recovered,
          analysis,
          modelCalls,
          worker: workerEntry.pathname,
          node: process.version,
          python,
        },
        null,
        2,
      ),
    );
  }
} finally {
  await host?.close();
  await server.close();
}
