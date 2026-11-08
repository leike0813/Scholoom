import { failure } from '@scholoom/platform/node';
import { OperationError } from '@scholoom/protocol/core';
import {
  type AttachmentEditReceipt,
  type LibraryInputs,
  type LibraryOutputs,
  type LibrarySource,
  validateLibrary,
} from '@scholoom/protocol/library';
import { and, eq, ne } from 'drizzle-orm';
import { visibleCollectionIds } from './collection-state.js';
import type { StoredMaterial } from './material-files.js';
import { type LibraryStore, RecordReceipts } from './record-receipts.js';
import * as tables from './schema.js';

type Edit = LibraryInputs['library.editAttachment'];
type Store = {
  database(): LibraryStore;
  access(libraryId: string, write?: boolean): void;
  material(id: string): StoredMaterial;
  source(id: string): LibrarySource;
  reparent(id: string, sourceId: string | null): void;
  attachCollections(sourceId: string, ids: string[]): void;
  advance(): void;
  notify(): void;
};

/** Information edits preserve material identity behind one atomic revision and receipt. */
export class AttachmentEditor {
  constructor(private readonly store: Store) {}
  private get db() {
    return this.store.database();
  }
  private check(
    method: 'library.editAttachment' | 'library.attachmentEditResult',
    input: { libraryId: string },
    write = false,
  ) {
    this.store.access(input.libraryId, write);
    if (!validateLibrary(method, 'params', input))
      throw new OperationError('invalidRequest', '附件信息请求无效。');
  }
  result(
    input: LibraryInputs['library.attachmentEditResult'],
  ): LibraryOutputs['library.attachmentEditResult'] {
    this.check('library.attachmentEditResult', input);
    const receipt = new RecordReceipts(this.db).get('attachment-edit', input.requestId);
    if (receipt && receipt.libraryId !== input.libraryId)
      throw new OperationError('instanceMismatch', '请求属于备份来源库。');
    return {
      libraryId: input.libraryId,
      outcome: receipt ?? { requestId: input.requestId, state: 'notFound' },
    };
  }
  edit(input: Edit): AttachmentEditReceipt {
    this.check('library.editAttachment', input, true);
    const receipts = new RecordReceipts(this.db);
    const prior = receipts.get('attachment-edit', input.requestId);
    if (prior) {
      if (prior.libraryId !== input.libraryId)
        throw new OperationError('instanceMismatch', '请求属于备份来源库。');
      receipts.get('attachment-edit', input.requestId, input);
      return prior;
    }
    const receipt = this.db.transaction<AttachmentEditReceipt>(() => {
      this.store.access(input.libraryId, true);
      let result: AttachmentEditReceipt;
      try {
        const before = this.store.material(input.attachmentId);
        if (before.value.metadataRevision !== input.expectedRevision)
          throw new OperationError('contentChanged', '附件信息已变化，请重读。');
        const changes = { ...input.changes };
        if (changes.name !== undefined) changes.name = changes.name.trim();
        if (changes.purpose !== undefined) changes.purpose = changes.purpose.trim();
        if (changes.name === '' || changes.purpose === '')
          throw new OperationError('invalidRequest', '名称和用途不能为空。');
        const after = { ...before.value, ...changes };
        if (after.sourceId !== null) this.store.source(after.sourceId);
        const collision =
          after.sourceId === null
            ? undefined
            : this.db
                .select({ id: tables.attachments.id })
                .from(tables.attachments)
                .where(
                  and(
                    ne(tables.attachments.id, input.attachmentId),
                    eq(tables.attachments.active, true),
                    eq(tables.attachments.sourceId, after.sourceId),
                    eq(tables.attachments.purpose, after.purpose),
                    eq(tables.attachments.storage, after.storage),
                    eq(tables.attachments.hash, before.hash),
                  ),
                )
                .get();
        if (collision)
          throw new OperationError('contentChanged', '目标题录已有相同用途及内容的附件。');
        const changed =
          after.name !== before.value.name ||
          after.purpose !== before.value.purpose ||
          after.sourceId !== before.value.sourceId;
        if (changed) {
          if (!Number.isSafeInteger(after.metadataRevision + 1))
            throw new OperationError('resourceLimit', '附件信息修订达到上限。');
          after.metadataRevision++;
          if (after.sourceId !== before.value.sourceId) {
            const memberships = visibleCollectionIds(this.db, before.value.collectionIds ?? []);
            if (after.sourceId === null) {
              after.collectionIds = visibleCollectionIds(
                this.db,
                this.store.source(before.value.sourceId as string).collectionIds,
              );
            } else if (before.value.sourceId === null) {
              this.store.attachCollections(after.sourceId, memberships);
              after.collectionIds = (before.value.collectionIds ?? []).filter(
                (id) => !memberships.includes(id),
              );
            }
          }
          this.db
            .update(tables.attachments)
            .set({
              sourceId: after.sourceId,
              purpose: after.purpose,
              value: { ...before, value: after },
            })
            .where(eq(tables.attachments.id, input.attachmentId))
            .run();
          this.store.advance();
          if (after.sourceId !== before.value.sourceId)
            this.store.reparent(input.attachmentId, after.sourceId);
        }
        result = {
          libraryId: input.libraryId,
          requestId: input.requestId,
          attachmentId: input.attachmentId,
          state: 'committed',
          status: changed ? 'applied' : 'unchanged',
          metadataRevision: after.metadataRevision,
        };
      } catch (error) {
        if (!(error instanceof OperationError)) throw error;
        result = {
          libraryId: input.libraryId,
          requestId: input.requestId,
          attachmentId: input.attachmentId,
          state: 'rejected',
          error: failure(error),
        };
      }
      receipts.save('attachment-edit', input, result);
      return result;
    });
    if (receipt.state === 'committed' && receipt.status === 'applied') this.store.notify();
    return receipt;
  }
}
