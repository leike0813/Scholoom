import { isDeepStrictEqual } from 'node:util';
import { failure } from '@scholoom/platform/node';
import { type CallContext, compileContract, OperationError } from '@scholoom/protocol/core';
import type { AcceptAnalysis, LibraryInputs, LibraryOutputs } from '@scholoom/protocol/library';
import { analysisLimits, analysisRoles } from '@scholoom/protocol/library';
import {
  type ResearchInputs,
  type ResearchOutputs,
  researchOperations,
} from '@scholoom/protocol/research';
import type { ResourceEvidence } from '@scholoom/protocol/resources';
import { eq } from 'drizzle-orm';
import { completeTextRead } from './graph-delivery.js';
import { graphArtifactOperation, type ResearchGraphPorts } from './graph-runtime.js';
import type { ResearchRecords } from './records.js';
import { attempts } from './schema.js';

type Input = ResearchInputs['research.acceptAnalysis'];
type Result = ResearchOutputs['research.acceptAnalysis'];
export type AnalysisAcceptancePorts = {
  authorize(input: Input, context: CallContext): () => void;
  receipt(
    input: LibraryInputs['library.analysisReceipt'],
    context: CallContext,
  ): Promise<LibraryOutputs['library.analysisReceipt']>;
  analysis(
    input: LibraryInputs['library.analysis'],
    context: CallContext,
  ): Promise<LibraryOutputs['library.analysis']>;
  source(original: ResourceEvidence, context: CallContext): Promise<string>;
  publish(
    input: AcceptAnalysis,
    context: CallContext,
    check: () => void,
  ): Promise<LibraryOutputs['library.analysisReceipt']>;
  adopt(
    input: Input,
    revision: number,
    context: CallContext,
    check: () => void,
  ): Promise<Result['adoption']>;
};
const contract = compileContract(researchOperations['research.acceptAnalysis']);

/** The JSON row freezes selection and dispatch only; library and project receipts own effects. */
export class AnalysisAcceptance {
  private readonly active = new Map<string, Omit<Input, 'sessionId'>>();
  constructor(
    private readonly records: (projectId: string) => ResearchRecords['db'],
    private readonly graphs: ResearchGraphPorts | undefined,
    private readonly ports: AnalysisAcceptancePorts | undefined,
  ) {}

  async accept(input: Input, context: CallContext): Promise<Result> {
    if (!contract.params(input)) throw new OperationError('invalidRequest', '分析接纳选择无效。');
    if (!this.ports || !this.graphs?.verifySave)
      throw new OperationError('unavailable', '分析核验端口未装配。');
    input = structuredClone(input);
    const ports = this.ports;
    const check = ports.authorize(input, context);
    check();
    const db = this.records(input.projectId);
    const id = graphArtifactOperation(input.requestId, 'analysis-acceptance');
    const key = `${input.projectId}:${id}`;
    const { sessionId: _sessionId, ...selection } = input;
    const pending = this.active.get(key);
    if (pending && !isDeepStrictEqual(pending, selection))
      throw new OperationError('invalidRequest', '原接纳身份正在处理不同选择。');
    if (pending) throw new OperationError('outcomeUnknown', '原接纳正在处理，请按原身份查询。');
    this.active.set(key, selection);
    try {
      let row = db.select().from(attempts).where(eq(attempts.id, id)).get()?.value;
      if (
        row &&
        (!('kind' in row) ||
          row.kind !== 'analysis-acceptance' ||
          row.restoredFromProjectId ||
          !isDeepStrictEqual(row.selection, selection))
      )
        throw new OperationError('invalidRequest', '原接纳身份已冻结或来自恢复副本。');
      const request = { libraryId: input.libraryId, requestId: input.requestId };
      let receipt = await ports.receipt(request, context);
      check();
      if (!row) {
        if (receipt.state !== 'notFound')
          throw new OperationError('invalidRequest', '已有库请求缺少本项目接纳证明。');
        row = {
          kind: 'analysis-acceptance',
          projectId: input.projectId,
          selection,
          publicationAttempted: false,
        };
        db.insert(attempts).values({ id, value: row }).run();
      }
      if (!('kind' in row) || row.kind !== 'analysis-acceptance')
        throw new OperationError('invalidRequest', '接纳记录种类无效。');
      input = { ...row.selection, sessionId: input.sessionId };
      if (receipt.state === 'notFound' && !row.publicationAttempted) {
        const snapshot = await this.verify(input, context);
        check();
        db.update(attempts)
          .set({ value: { ...row, publicationAttempted: true } })
          .where(eq(attempts.id, id))
          .run();
        try {
          receipt = await ports.publish(snapshot, context, check);
        } catch (error) {
          check();
          receipt = await ports.receipt(request, context);
          if (receipt.state === 'notFound')
            return this.result(input, {
              libraryId: input.libraryId,
              requestId: input.requestId,
              state: 'unknown',
              error: failure(error),
            });
        }
      }
      check();
      if (receipt.state === 'notFound')
        return this.result(input, {
          libraryId: input.libraryId,
          requestId: input.requestId,
          state: 'unknown',
          error: {
            code: 'outcomeUnknown',
            message: '原发布已尝试，尚无可核查库回执；不自动重放。',
          },
        });
      if (receipt.analysisId !== input.analysisId)
        throw new OperationError('invalidRequest', '原库请求属于不同成果。');
      if (receipt.state !== 'committed') return this.result(input, receipt);
      const { analysis } = await ports.analysis(
        { libraryId: input.libraryId, analysisId: input.analysisId, revision: receipt.revision },
        context,
      );
      check();
      if (
        receipt.revision !== input.expectedRevision + 1 ||
        analysis.revision !== receipt.revision ||
        !isDeepStrictEqual(analysis.purpose, input.purpose) ||
        analysis.provenance.projectId !== input.projectId ||
        analysis.provenance.sessionId !== input.originSessionId ||
        analysis.provenance.invocationId !== input.invocationId ||
        analysis.provenance.runId !== input.runId ||
        analysis.provenance.libraryId !== input.libraryId
      )
        throw new OperationError('invalidRequest', '库回执与原接纳选择不一致。');
      let adoption: Result['adoption'];
      try {
        adoption = await ports.adopt(input, receipt.revision, context, check);
      } catch (error) {
        adoption = {
          ...this.result(input, receipt).adoption,
          state: failure(error).code === 'outcomeUnknown' ? 'unknown' : 'failed',
          error: failure(error),
        };
      }
      check();
      return { library: receipt, adoption };
    } finally {
      this.active.delete(key);
    }
  }

  private result(input: Input, library: Result['library']): Result {
    return {
      library,
      adoption: {
        state: 'notAttempted',
        path: `research/analysis-adoptions/${input.requestId}.md`,
        operationId: graphArtifactOperation(input.requestId, 'analysis-adoption'),
      },
    };
  }

  private async verify(input: Input, context: CallContext): Promise<AcceptAnalysis> {
    const graphPorts = this.graphs!;
    const value = this.records(input.projectId)
      .select()
      .from(attempts)
      .where(eq(attempts.id, graphArtifactOperation(input.invocationId, 'call')))
      .get()?.value;
    if (
      !value ||
      !('kind' in value) ||
      value.kind !== 'graph' ||
      value.restoredFromProjectId ||
      value.projectId !== input.projectId ||
      value.sessionId !== input.originSessionId
    )
      throw new OperationError('unavailable', '原科研调用缺少可核验出处。');
    const call = value;
    if (
      call.graphId !== 'scholoom.literature-analysis' ||
      call.version !== '1' ||
      call.graph.definition.stateFormatVersion !== '1'
    )
      throw new OperationError('unavailable', '尚无该分析方法的接纳核验器。');
    const history = await graphPorts.executions({
      projectId: input.projectId,
      sessionId: input.originSessionId,
      runId: input.runId,
      limit: 1,
    });
    const original = await graphPorts.executions({
      projectId: input.projectId,
      sessionId: input.originSessionId,
      instructionId: call.instructionId,
      limit: 1,
    });
    const run = history.runs[0];
    const binding = run?.graph;
    if (
      !run ||
      run.id !== input.runId ||
      run.sessionId !== input.originSessionId ||
      run.state !== 'completed' ||
      run.graphProgress?.kind !== 'graph.completed' ||
      binding?.libraryId !== input.libraryId ||
      binding.originInstructionId !== call.instructionId ||
      binding.graphId !== call.graphId ||
      binding.version !== call.version ||
      binding.stateFormatVersion !== '1' ||
      !isDeepStrictEqual(binding.materials, call.materials) ||
      !isDeepStrictEqual(binding.config, call.config) ||
      original.instruction?.text !== call.text ||
      original.instruction.materials.length ||
      original.instruction.contextItems?.length ||
      !run.modelConfig?.model
    )
      throw new OperationError('unavailable', '原图执行、库绑定、指令或模型缺少一致证明。');
    if (call.materials.length !== 1 || !call.materials[0])
      throw new OperationError('unavailable', '入库需要原图唯一库原文依据。');
    const source = call.materials[0];
    if (source.ref.source !== 'library')
      throw new OperationError('unavailable', '原文不是库材料。');
    const reads = run.graphProgress.evidence.contentReads;
    if (
      !reads?.length ||
      !run.graphProgress.evidence.reads.some((item) => isDeepStrictEqual(item, source)) ||
      reads.some((item) => !isDeepStrictEqual(item.resource, source)) ||
      !reads.some(
        ({ content }) =>
          (content.kind === 'text' ||
            content.kind === 'document-section' ||
            (content.kind === 'pdf-page' && content.hasText)) &&
          content.length > 0,
      )
    )
      throw new OperationError('unavailable', '缺少原文实际读取证明。');
    const sourceId = await this.ports!.source(source, context);
    const roles =
      call.config.scoreOnly === true
        ? analysisRoles.filter((role) => role === 'score' || role === 'process')
        : analysisRoles;
    const results = run.graphProgress.evidence.roleResults;
    if (
      !results ||
      results.length !== roles.length ||
      roles.some((role) => results.filter((item) => item.role === role).length !== 1)
    )
      throw new OperationError('unavailable', '原图实际角色不符合分析模式。');
    const contents: AcceptAnalysis['contents'] = [];
    const files = new Set<string>();
    for (const role of roles) {
      const result = results.find((item) => item.role === role)!.result;
      if (
        result.resource.ref.source !== 'project' ||
        result.resource.ref.projectId !== input.projectId ||
        files.has(result.resource.ref.fileId)
      )
        throw new OperationError('unavailable', '原图角色身份无效或重复。');
      files.add(result.resource.ref.fileId);
      const saved = await graphPorts.verifySave!(
        { projectId: input.projectId, sessionId: input.originSessionId, run, result },
        context,
      );
      if (saved.saved !== 'confirmed' || !saved.associated)
        throw new OperationError('unavailable', '原图成果保存或关联尚未确认。');
      const read = await graphPorts.read(
        {
          ref: result.resource.ref,
          basis: result.resource.basis,
          encoding: 'utf8',
          limit: analysisLimits.contentLength,
        },
        context,
      );
      if (
        !completeTextRead(read) ||
        read.basis !== result.resource.basis ||
        !isDeepStrictEqual(read.ref, result.resource.ref) ||
        !read.data.trim()
      )
        throw new OperationError('contentChanged', '原图成果实际内容不符合原保存依据。');
      contents.push({ role, text: read.data });
    }
    return {
      libraryId: input.libraryId,
      requestId: input.requestId,
      analysisId: input.analysisId,
      expectedRevision: input.expectedRevision,
      sourceId,
      purpose: input.purpose,
      mode: call.config.scoreOnly === true ? 'score_only' : 'full',
      // The immutable @1 registration ships this source commit and runner (workflow README).
      method: {
        graphId: call.graphId,
        version: call.version,
        packageVersion: 'c5951a302ef052dee67f8acec2ca570eda4b7851',
        runnerVersion: '1.2.0',
      },
      provenance: {
        libraryId: input.libraryId,
        sourceId,
        original: { ...source, ref: source.ref },
        projectId: input.projectId,
        sessionId: input.originSessionId,
        invocationId: input.invocationId,
        instructionId: call.instructionId,
        runId: run.id,
        models: [run.modelConfig],
        contentReads: reads,
      },
      contents,
    };
  }
}
