import type { EditorFileTarget, EditorTarget } from './ports.js';

export type FileViewMode = 'source' | 'visual' | 'preview' | 'render' | 'split-render';
export const isMarkdownPath = (path: string) => /\.(md|markdown|qmd)$/i.test(path);
export const isTypstPath = (path: string) => /\.typ$/i.test(path);

export function normalizeFileViewMode(path: string, mode: FileViewMode | undefined): FileViewMode {
  const requested = mode ?? 'source';
  if (isTypstPath(path) && (requested === 'visual' || requested === 'preview')) return 'source';
  if (requested === 'visual' && !isMarkdownPath(path)) return 'source';
  return requested;
}

export function resourceKey(target: EditorTarget): string {
  const ref = target.locator;
  if (ref.source === 'analysis')
    return `analysis:${ref.libraryId}:${ref.analysisId}:${ref.revision}:${ref.role}`;
  if (ref.source === 'note') return `note:${ref.libraryId}:${ref.noteId}`;
  return ref.source === 'project'
    ? `${ref.projectId}:${ref.fileId ?? ref.path}`
    : ref.source === 'render'
      ? `render:${ref.projectId}:${ref.outputId}`
      : `reader:${ref.libraryId ?? 'unresolved'}:${ref.attachmentId}:${ref.materialVersionId}`;
}

export function projectTarget(target: EditorTarget): EditorFileTarget | undefined {
  const ref = target.locator;
  if (ref.source !== 'project') return undefined;
  return {
    projectId: ref.projectId,
    path: ref.path ?? target.name,
    ...(ref.fileId ? { fileId: ref.fileId } : {}),
    ...(target.create ? { create: true } : {}),
    ...(target.openMode ? { openMode: target.openMode } : {}),
  };
}
