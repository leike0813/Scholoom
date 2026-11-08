import type { KernelClient } from '@scholoom/client';
import {
  analysisRoles,
  type ResearchInputs,
  type ResearchOutputs,
  type Run,
  validateBusiness,
} from '@scholoom/protocol';
import { draftKey, readDraft, writeDraft } from './drafts.js';

export type AnalysisSelection = ResearchInputs['research.acceptAnalysis'];
export type AnalysisSaveResult = ResearchOutputs['research.acceptAnalysis'];
export type AnalysisTarget = { title: string; mode: 'full' | 'score_only'; invocationId: string };
export type AnalysisSavePort = {
  directory: string;
  projectId: string;
  sessionId: string;
  currentRunId?: string | undefined;
  prepare(run: Run): Promise<AnalysisTarget>;
  accept(input: AnalysisSelection): Promise<AnalysisSaveResult>;
  receipt(
    input: Pick<AnalysisSelection, 'libraryId' | 'requestId'>,
  ): Promise<AnalysisSaveResult['library']>;
};

export function createAnalysisSavePort(
  client: KernelClient,
  scope: { projectId: string; sessionId: string },
  checkCurrent: () => void,
  currentRunId?: string,
): AnalysisSavePort {
  return {
    ...scope,
    currentRunId,
    directory: client.getSnapshot().status?.dataDirectory ?? '',
    async prepare(run) {
      checkCurrent();
      const graph = run.graph;
      if (run.state !== 'completed' || graph?.graphId !== 'scholoom.literature-analysis')
        throw new Error('仅可保存已完成的文献分析。');
      if (!graph.libraryId || !graph.originInstructionId)
        throw new Error('原分析缺少文献库依据，请保留项目成果并重新核查来源。');
      const status = await client.call('library.status', {});
      if (status.id !== graph.libraryId)
        throw new Error('当前文献库与原分析不同，请打开原文献库。');
      if (!status.read || !status.write) throw new Error('请先在设置中授权文献库读取和写入。');
      const mode = graph.config.scoreOnly === true ? 'score_only' : 'full';
      const roles = mode === 'full' ? analysisRoles : ['score', 'process'];
      const results = run.graphProgress?.evidence.roleResults ?? [];
      if (
        roles.some((role) => {
          const matches = results.filter((item) => item.role === role);
          return (
            matches.length !== 1 ||
            !matches[0]?.result.editId ||
            matches[0].result.association?.state !== 'confirmed'
          );
        })
      )
        throw new Error('原分析的成果或保存依据不完整，请核查研究成果。');
      const listed = await client.call('research.graphCalls', {
        projectId: scope.projectId,
        sessionId: run.sessionId,
        instructionId: graph.originInstructionId,
        limit: 1,
      });
      const view = listed.calls[0];
      if (
        listed.calls.length !== 1 ||
        !view ||
        view.call.instructionId !== graph.originInstructionId ||
        view.call.graphId !== graph.graphId
      )
        throw new Error('未查到原分析调用，请核查原会话。');
      const execution = view.executions.find((item) => item.run.id === run.id);
      if (view.error || execution?.check.delivery !== 'usable')
        throw new Error(view.error?.message ?? '原分析成果尚未核实完整，请核查项目文件与来源。');
      const originals = graph.materials?.filter((item) => item.ref.source === 'library') ?? [];
      const original = originals[0];
      if (originals.length !== 1 || original?.ref.source !== 'library')
        throw new Error('原分析没有唯一的库原文，不能保存为库分析成果。');
      const attachment = await client.call('library.attachment', {
        attachmentId: original.ref.attachmentId,
      });
      if (attachment.materialVersionId !== original.ref.materialVersionId)
        throw new Error('原文版本已变化，请核查原材料。');
      if (attachment.sourceId === null)
        throw new Error('请先将附件挂接到题录，再保存题录分析成果。');
      const source = await client.call('library.get', { sourceId: attachment.sourceId });
      if ((await client.call('library.status', {})).id !== graph.libraryId)
        throw new Error('文献库已变化，请重新核查。');
      checkCurrent();
      return { title: source.metadata.title, mode, invocationId: view.call.invocationId };
    },
    accept(input) {
      checkCurrent();
      // Current session supplies authority; the original source and request selection stay frozen.
      return client.call('research.acceptAnalysis', { ...input, sessionId: scope.sessionId });
    },
    receipt({ libraryId, requestId }) {
      checkCurrent();
      return client.call('library.analysisReceipt', { libraryId, requestId });
    },
  };
}

export const analysisSaveKey = (port: AnalysisSavePort, run: Run, windowId: string) =>
  draftKey(port.directory, windowId, 'analysis-save', run.graph?.libraryId, port.projectId, run.id);

export type AnalysisSaveDraft = {
  question: string;
  input?: AnalysisSelection;
  title?: string;
  mode?: AnalysisTarget['mode'];
};
export type SaveSubject = { id: string; sessionId: string; libraryId?: string | undefined };
export function readAnalysisSaveDraft(
  key: string,
  port: AnalysisSavePort,
  run: SaveSubject,
): AnalysisSaveDraft {
  const text = readDraft(key);
  if (!text) return { question: '' };
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object')
    throw new Error('保存请求草稿损坏，请保留原请求并核查。');
  const draft = value as AnalysisSaveDraft;
  if (
    typeof draft.question !== 'string' ||
    (draft.input &&
      (!validateBusiness('research.acceptAnalysis', 'params', draft.input) ||
        draft.input.projectId !== port.projectId ||
        draft.input.originSessionId !== run.sessionId ||
        draft.input.runId !== run.id ||
        draft.input.libraryId !== run.libraryId ||
        draft.input.expectedRevision !== 0 ||
        typeof draft.title !== 'string' ||
        !['full', 'score_only'].includes(draft.mode ?? '')))
  )
    throw new Error('保存请求草稿与原成果不符，请保留原请求并核查。');
  return draft;
}
export const writeAnalysisSaveDraft = (key: string, draft: AnalysisSaveDraft) =>
  writeDraft(key, JSON.stringify(draft));

export type PendingAnalysisSave = SaveSubject & { key: string; title: string };
export const pendingAnalysisKey = (port: AnalysisSavePort, windowId: string) =>
  draftKey(port.directory, windowId, 'pending-analysis-saves', port.projectId);
export function pendingAnalysisSaves(key: string): PendingAnalysisSave[] {
  const text = readDraft(key);
  if (!text) return [];
  const value: unknown = JSON.parse(text);
  if (
    !Array.isArray(value) ||
    value.length > 25 ||
    value.some(
      (item) =>
        !item ||
        typeof item.key !== 'string' ||
        typeof item.id !== 'string' ||
        typeof item.sessionId !== 'string' ||
        typeof item.libraryId !== 'string' ||
        typeof item.title !== 'string',
    )
  )
    throw new Error('未决保存索引损坏，请保留本机草稿并核查。');
  return value;
}
export function retainAnalysisSave(index: string, pending: PendingAnalysisSave) {
  const items = pendingAnalysisSaves(index).filter((item) => item.key !== pending.key);
  if (items.length >= 25) throw new Error('请先核查已有的未决保存请求，再保存新的分析。');
  if (!writeDraft(index, JSON.stringify([...items, pending])))
    throw new Error('无法持久保存恢复入口，本次尚未发送。');
}
export function releaseAnalysisSave(index: string, key: string) {
  const items = pendingAnalysisSaves(index).filter((item) => item.key !== key);
  writeDraft(index, items.length ? JSON.stringify(items) : '');
}
