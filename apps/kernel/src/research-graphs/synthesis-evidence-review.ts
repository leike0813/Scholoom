/// <reference lib="dom" />
import { encodeReportHeader } from '@scholoom/editor/node';
import type { GraphFactory } from '@scholoom/harness/node';
import { compileContract, OperationError } from '@scholoom/protocol/core';
import type { GraphContentRead } from '@scholoom/protocol/execution';
import type { ReportManifest } from '@scholoom/protocol/reports';
import {
  type ResourceDescriptor,
  type ResourceEvidence,
  type ResourceInputs,
  type ResourceOutputs,
  resourceEvidenceSchema,
} from '@scholoom/protocol/resources';
import { z } from 'zod';
import { sameEvidence } from './content-reads.js';

export type ReviewCandidate = {
  resource: ResourceEvidence;
  name: string;
  excerpt: string;
  range: GraphContentRead['content'];
};
const selection = z
  .object({
    entry: z.unknown(),
    objectIds: z.array(z.string()).max(16),
    note: z.string().max(4096),
  })
  .strict();
const evidenceContract = compileContract({ params: resourceEvidenceSchema, result: true });
export const reviewWaitSchema = {
  type: 'object',
  properties: {
    entry: { type: 'object' },
    objectIds: { type: 'array', items: { type: 'string' }, maxItems: 16 },
    note: { type: 'string', maxLength: 4096 },
  },
  required: ['entry', 'objectIds', 'note'],
  additionalProperties: false,
};
const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const id = (index: number) => `material-${index}`;

function html(question: string, candidates: ReviewCandidate[], note?: string): string {
  const manifest: ReportManifest = {
    version: 1,
    resources: [],
    sources: candidates.map(({ resource: { ref, basis } }) => ({ ref, basis })),
    // The report's complete source set is reauthorized; no per-object context duplication.
    objects: [
      { objectId: 'confirm-selection', name: '确认纳入选择', semantics: '确认本页所附材料集合。' },
      ...candidates.map((candidate, index) => ({
        objectId: id(index),
        name: candidate.name,
        semantics: candidate.excerpt,
      })),
    ],
  };
  return `${encodeReportHeader(manifest)}<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>证据审核</title></head><body><main>
<h1>${note === undefined ? '审核综合证据' : '已保存的纳入选择'}</h1><p>${escapeHtml(question)}</p>
<p>以下为已经实际读取的部分证据，不能代表全文覆盖。请按研究目标核对纳入范围。</p>
${candidates.map((candidate, index) => `<section><h2>${escapeHtml(candidate.name)}</h2><blockquote>${escapeHtml(candidate.excerpt)}</blockquote><p>已读片段：${escapeHtml(rangeLabel(candidate.range))}</p>${note === undefined ? `<label><input type="checkbox" id="${id(index)}" checked>纳入 ${escapeHtml(candidate.name)}</label>` : ''}</section>`).join('\n')}
${note === undefined ? `<label for="review-note">审核说明</label><div><textarea id="review-note" aria-label="审核说明" maxlength="1024" rows="3"></textarea></div><p id="review-feedback" role="status"></p><button id="review-submit" type="button">保存选择并附加</button><p>选择先进入当前会话输入框。检查后发送，保存审核快照并继续综合。</p>` : `<p>审核说明：${escapeHtml(note)}</p>`}
</main>${note === undefined ? `<script>(${reviewProgram.toString()})(${JSON.stringify(candidates.map((_, index) => id(index)))})</script>` : ''}</body></html>`;
}

function rangeLabel(range: GraphContentRead['content']) {
  if (!('length' in range)) return range.kind;
  const location =
    range.kind === 'pdf-page'
      ? `第${range.pageIndex + 1}页，`
      : range.kind === 'document-section'
        ? `章节${range.sectionId}，`
        : '';
  return `${location}偏移${range.offset}，${range.length}字符${'nextOffset' in range ? '，尚有后续范围' : ''}`;
}

// This fixed source runs inside the existing isolated report program.
function reviewProgram(ids: string[]) {
  const bridge = (
    globalThis as unknown as {
      scholoomReport: {
        postMessage(message: unknown): void;
        addEventListener(
          type: string,
          callback: (event: {
            data: { type?: string; draft?: { selected?: unknown; note?: unknown } };
          }) => void,
        ): void;
      };
    }
  ).scholoomReport;
  const boxes = ids.map((value) => document.getElementById(value) as HTMLInputElement);
  const note = document.getElementById('review-note') as HTMLTextAreaElement;
  const feedback = document.getElementById('review-feedback') as HTMLElement;
  const selected = () => ids.filter((_, index) => boxes[index]?.checked);
  const publish = () => {
    bridge.postMessage({
      type: 'state',
      browse: {},
      draft: { selected: selected(), note: note.value },
      dirty: true,
    });
    feedback.textContent = `待提交：纳入${selected().length}份材料${note.value ? '，已填写审核说明。' : '。'}`;
  };
  for (const box of boxes) box.addEventListener('change', publish);
  note.addEventListener('input', publish);
  (document.getElementById('review-submit') as HTMLButtonElement).addEventListener('click', () => {
    if (!selected().length) {
      publish();
      feedback.textContent = '请至少纳入一份材料。';
      return;
    }
    publish();
    bridge.postMessage({
      type: 'select',
      objectIds: ['confirm-selection', ...selected()],
      request: note.value || '按本次纳入选择继续文献综合。',
    });
  });
  bridge.addEventListener('message', ({ data }) => {
    if (data.type === 'restore' && data.draft && Array.isArray(data.draft.selected)) {
      const selected = data.draft.selected;
      boxes.forEach((box, index) => {
        box.checked = selected.includes(ids[index]);
      });
      note.value = typeof data.draft.note === 'string' ? data.draft.note.slice(0, 1024) : '';
    }
    if (data.type === 'queued') feedback.textContent = '选择已附加，请检查输入框并发送。';
    if (data.type === 'error') feedback.textContent = '选择未附加，请保留本页并核查当前会话。';
  });
}

export const synthesisEvidenceReview = {
  resume: ((wait, messages) => {
    if (wait.nodeKey !== 'evidence-review-wait') return undefined;
    for (const message of messages) {
      const objects = (message.contextItems ?? []).filter(
        (item) => item.kind === 'object' && item.providerId === 'report',
      );
      const confirmation = objects.find(
        (item) => item.kind === 'object' && item.objectId === 'confirm-selection',
      );
      if (!confirmation) continue;
      return {
        value: {
          entry: { ref: confirmation.ref, basis: confirmation.basis },
          objectIds: objects
            .filter((item) => sameEvidence(item, confirmation))
            .map((item) => (item.kind === 'object' ? item.objectId : '')),
          note: confirmation.comment ?? '',
        },
        instructionIds: [message.id],
      };
    }
    return undefined;
  }) satisfies NonNullable<GraphFactory['resume']>,

  async candidates(
    sources: ResourceEvidence[],
    reads: GraphContentRead[],
    port: {
      describe(ref: ResourceEvidence['ref']): Promise<ResourceDescriptor>;
      read(input: ResourceInputs['resources.read']): Promise<ResourceOutputs['resources.read']>;
      document(
        input: ResourceInputs['resources.document'],
      ): Promise<ResourceOutputs['resources.document']>;
    },
  ): Promise<ReviewCandidate[]> {
    if (!sources.length || sources.length > 15)
      throw new OperationError('resourceLimit', '证据审核需要1至15份材料，请明确缩小本次范围。');
    const candidates: ReviewCandidate[] = [];
    for (const resource of sources) {
      const descriptor = await port.describe(resource.ref);
      if (!sameEvidence(resource, descriptor))
        throw new OperationError('contentChanged', '审核材料版本已变化。');
      const range = reads.find(
        (item) =>
          sameEvidence(item.resource, resource) &&
          (item.content.kind === 'text' ||
            item.content.kind === 'document-section' ||
            (item.content.kind === 'pdf-page' && item.content.hasText)) &&
          item.content.length > 0,
      )?.content;
      if (!range || !('length' in range))
        throw new OperationError('invalidRequest', '审核材料缺少实际正文证据。');
      const limit = Math.min(1024, range.length);
      let excerpt: string;
      if (range.kind === 'text')
        excerpt = (
          await port.read({
            ref: resource.ref,
            basis: resource.basis,
            encoding: 'utf8',
            offset: range.offset,
            limit,
          })
        ).data;
      else {
        const response = await port.document({
          ref: resource.ref,
          basis: resource.basis,
          request:
            range.kind === 'pdf-page'
              ? {
                  method: 'readPdfPage',
                  input: { pageIndex: range.pageIndex, offset: range.offset, limit },
                }
              : {
                  method: 'readDocumentSection',
                  input: {
                    sectionId: range.kind === 'document-section' ? range.sectionId : '',
                    offset: range.offset,
                    limit,
                    textOnly: true,
                  },
                },
        });
        if (!('text' in response)) throw new OperationError('unavailable', '审核证据未返回正文。');
        excerpt = response.text;
      }
      if (!excerpt.trim()) throw new OperationError('unavailable', '审核证据为空。');
      candidates.push({ resource, name: descriptor.name, excerpt, range });
    }
    return candidates;
  },
  html,
  choose(raw: unknown, entry: ResourceEvidence, candidates: ReviewCandidate[]) {
    const parsed = selection.safeParse(raw);
    if (
      !parsed.success ||
      !evidenceContract.params(parsed.data.entry) ||
      !sameEvidence(parsed.data.entry as ResourceEvidence, entry)
    )
      throw new OperationError(
        'contentChanged',
        '选择不属于当前审核报告，请重开原报告核查后重新附加。',
      );
    const { objectIds, note } = parsed.data;
    if (
      new Set(objectIds).size !== objectIds.length ||
      !objectIds.includes('confirm-selection') ||
      objectIds.some(
        (value) =>
          value !== 'confirm-selection' && !candidates.some((_, index) => id(index) === value),
      )
    )
      throw new OperationError('invalidRequest', '选择包含未经核查的材料对象。');
    const chosen = candidates.filter((_, index) => objectIds.includes(id(index)));
    if (!chosen.length) throw new OperationError('invalidRequest', '请至少纳入一份材料。');
    return { chosen, note };
  },
};
export type SynthesisEvidenceReview = typeof synthesisEvidenceReview;
