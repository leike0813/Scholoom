import { OperationError } from '@scholoom/protocol/core';
import {
  type ResourceDescriptor,
  type ResourceInputs,
  type ResourceLibraryPort,
  type ResourceOutputs,
  type ResourceRef,
  resourceFormatForName,
} from '@scholoom/protocol/resources';

type AttachmentRef = Extract<ResourceRef, { source: 'library' }>;
export type AttachmentResourcePort = Pick<
  ResourceLibraryPort,
  'library.status' | 'library.attachment' | 'library.readAttachment'
>;
type ReadInput = ResourceInputs['resources.read'];
type ReadResult = ResourceOutputs['resources.read'];

const changed = () => new OperationError('contentChanged', '资源内容已变化，请重新打开并核对。');
export const resourceChunkLimit = 262144;
const textByteLimit = 8 * 1024 * 1024;

export async function readResourceUtf8(
  input: ReadInput,
  readBytes: (input: ReadInput) => Promise<ReadResult>,
  verify: () => Promise<void>,
  signal?: AbortSignal,
): Promise<ReadResult> {
  const { ref, basis, offset = 0, limit = resourceChunkLimit } = input;
  const parts: Buffer[] = [];
  let byteOffset = 0;
  for (;;) {
    signal?.throwIfAborted();
    const value = await readBytes({
      ref,
      basis,
      encoding: 'base64',
      offset: byteOffset,
      limit: resourceChunkLimit,
    });
    signal?.throwIfAborted();
    if (value.size > textByteLimit)
      throw new OperationError('tooLarge', '资源超过 UTF-8 文本读取上限。');
    parts.push(Buffer.from(value.data, 'base64'));
    if (value.nextOffset === undefined) break;
    if (value.nextOffset <= byteOffset) throw new OperationError('unavailable', '资源读取未推进。');
    byteOffset = value.nextOffset;
  }
  let content: string;
  try {
    content = new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(parts));
  } catch {
    throw new OperationError('invalidRequest', '资源不是有效的 UTF-8 文本。');
  }
  if (content.includes('\0')) throw new OperationError('invalidRequest', '资源不是 UTF-8 文本。');
  if (offset > content.length) throw new OperationError('invalidRequest', '文本位置超出范围。');
  await verify();
  signal?.throwIfAborted();
  const end = Math.min(content.length, offset + limit);
  return {
    ref,
    basis,
    data: content.slice(offset, end),
    offset,
    size: content.length,
    unit: 'utf16',
    truncated: false,
    ...(end < content.length ? { nextOffset: end } : {}),
  };
}

/** Trusted, read-only access for a host bound to one library. */
export class AttachmentResourceAccess {
  constructor(private readonly library: AttachmentResourcePort) {}

  private async checkLibrary(ref: AttachmentRef) {
    if (!ref.libraryId)
      throw new OperationError(
        'instanceMismatch',
        '历史材料缺少来源库依据，请核查原库并重新选择材料。',
      );
    const status = await this.library['library.status']({});
    if (status.id !== ref.libraryId)
      throw new OperationError('instanceMismatch', '材料引用属于另一文献库。');
    if (!status.read) throw new OperationError('permissionDenied', '文献库读取未授权。');
  }

  private async chunk(ref: AttachmentRef, offset: number, limit: number) {
    const value = await this.library['library.readAttachment']({
      attachmentId: ref.attachmentId,
      offset,
      limit,
    });
    if (
      value.attachmentId !== ref.attachmentId ||
      value.materialVersionId !== ref.materialVersionId
    )
      throw changed();
    return value;
  }

  async verify(ref: AttachmentRef, basis: string) {
    await this.checkLibrary(ref);
    if (basis !== ref.materialVersionId) throw changed();
    await this.chunk(ref, 0, 1);
    await this.checkLibrary(ref);
  }

  async describe(
    ref: AttachmentRef,
    options: { requireReadable?: boolean; signal?: AbortSignal | undefined } = {},
  ): Promise<ResourceDescriptor> {
    options.signal?.throwIfAborted();
    await this.checkLibrary(ref);
    const attachment = await this.library['library.attachment']({ attachmentId: ref.attachmentId });
    if (attachment.libraryId !== ref.libraryId)
      throw new OperationError('instanceMismatch', '材料引用属于另一文献库。');
    if (
      attachment.id !== ref.attachmentId ||
      attachment.materialVersionId !== ref.materialVersionId
    )
      throw changed();
    let available = true;
    let unavailableReason: string | undefined;
    try {
      await this.chunk(ref, 0, 1);
    } catch (error) {
      if (
        options.requireReadable ||
        (error instanceof OperationError &&
          ['permissionDenied', 'contentChanged'].includes(error.code))
      )
        throw error;
      available = false;
      unavailableReason = error instanceof Error ? error.message : attachment.error?.message;
    }
    await this.checkLibrary(ref);
    options.signal?.throwIfAborted();
    return {
      ref,
      name: attachment.name,
      basis: ref.materialVersionId,
      format: resourceFormatForName(attachment.originalName),
      ...(!available ? { unavailableReason: unavailableReason ?? '附件材料当前不可读。' } : {}),
      capabilities: { read: available, write: false, readingRecords: true, render: false },
    };
  }

  async read(input: ReadInput & { ref: AttachmentRef }, signal?: AbortSignal): Promise<ReadResult> {
    const { ref, basis, offset = 0, limit = resourceChunkLimit } = input;
    const verify = () => this.verify(ref, basis);
    const readBytes = async ({ offset = 0, limit = resourceChunkLimit }: ReadInput) => {
      signal?.throwIfAborted();
      await verify();
      const value = await this.chunk(ref, offset, limit);
      await verify();
      signal?.throwIfAborted();
      return {
        ref,
        basis,
        data: value.base64,
        offset,
        size: value.byteLength,
        unit: 'byte' as const,
        truncated: false,
        ...(value.nextOffset === undefined ? {} : { nextOffset: value.nextOffset }),
      };
    };
    return input.encoding === 'base64'
      ? readBytes({ ...input, offset, limit })
      : readResourceUtf8(input, readBytes, verify, signal);
  }
}
