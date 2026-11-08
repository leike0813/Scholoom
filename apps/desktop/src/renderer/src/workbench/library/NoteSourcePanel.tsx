import type { KernelClient } from '@scholoom/client';
import type { LibraryOutputs, ResourceRef } from '@scholoom/protocol';
import { useEffect, useState } from 'react';
import type { ResourceTarget } from '../resource-controller';

type NoteRef = Extract<ResourceRef, { source: 'note' }>;
type NoteResult = LibraryOutputs['library.note'];

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '来源读取或打开失败。';

const KIND_LABEL = { bookmark: '书签', highlight: '高亮', note: '笔记' } as const;

export function NoteSourcePanel({
  client,
  noteRef,
  enabled,
  onOpenResource,
}: {
  client: KernelClient;
  noteRef: NoteRef;
  enabled: boolean;
  onOpenResource: (target: ResourceTarget) => void | Promise<void>;
}) {
  const [revision, setRevision] = useState(0);
  const [received, setReceived] = useState<{
    identity: string;
    value?: NoteResult;
    error?: string;
  }>();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState('');
  const identity = `${noteRef.libraryId}:${noteRef.noteId}`;

  useEffect(() => {
    if (!enabled) return;
    return client.subscribeChanges((change) => {
      if (change.libraryChanged) setRevision((value) => value + 1);
    });
  }, [client, enabled]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: library changes refresh the current source.
  useEffect(() => {
    if (!enabled) {
      setReceived(undefined);
      return;
    }
    let active = true;
    void client.call('library.note', { libraryId: noteRef.libraryId, noteId: noteRef.noteId }).then(
      (value) => {
        if (active) setReceived({ identity, value });
      },
      (reason: unknown) => {
        if (active) setReceived({ identity, error: messageOf(reason) });
      },
    );
    return () => {
      active = false;
    };
  }, [client, enabled, identity, noteRef.libraryId, noteRef.noteId, revision]);

  if (!enabled) return <p className="empty-hint">需先授权库读取才能查看来源。</p>;

  const current = received?.identity === identity ? received : undefined;
  if (!current) return <p className="empty-hint">正在读取笔记来源…</p>;
  if (current.error)
    return (
      <p className="business-error" role="alert">
        {current.error}
      </p>
    );

  const origin = current.value?.note.origin;
  if (!origin)
    return (
      <section className="note-source" aria-label="笔记来源">
        <p className="empty-hint">此笔记没有阅读批注来源。</p>
      </section>
    );

  const open = async () => {
    if (origin.deleted || opening) return;
    setOpening(true);
    setOpenError('');
    try {
      const locator = {
        source: 'library' as const,
        libraryId: noteRef.libraryId,
        attachmentId: origin.attachmentId,
        materialVersionId: origin.materialVersionId,
      };
      const descriptor = await client.call('resources.describe', { locator });
      if (
        descriptor.ref.source !== 'library' ||
        descriptor.ref.attachmentId !== origin.attachmentId ||
        descriptor.ref.materialVersionId !== origin.materialVersionId
      )
        throw new Error('来源材料身份或版本不匹配，无法打开。');
      if (descriptor.unavailableReason) throw new Error(descriptor.unavailableReason);
      if (!descriptor.capabilities.read) throw new Error('来源材料当前不可读取。');
      await onOpenResource({ locator: descriptor.ref, name: descriptor.name });
    } catch (reason) {
      setOpenError(messageOf(reason));
    } finally {
      setOpening(false);
    }
  };

  return (
    <section className="note-source" aria-label="笔记来源">
      <div className="catalog-section-header">
        <span>来源</span>
      </div>
      <p>{KIND_LABEL[origin.kind]} · 材料版本：保存时版本</p>
      {origin.quote ? <blockquote>{origin.quote}</blockquote> : null}
      {origin.body ? <p>{origin.body}</p> : null}
      {!origin.quote && !origin.body ? <p className="empty-hint">来源没有摘录或说明。</p> : null}
      {origin.deleted ? (
        <p className="business-error" role="alert">
          来源阅读记录已删除，仍保留保存时的摘录与说明。
        </p>
      ) : null}
      {openError ? (
        <p className="business-error" role="alert">
          {openError}
        </p>
      ) : null}
      <button
        type="button"
        className="btn"
        aria-busy={opening}
        disabled={origin.deleted || opening}
        onClick={() => void open()}
      >
        打开来源
      </button>
    </section>
  );
}
