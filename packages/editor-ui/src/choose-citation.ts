import { useLayoutEffect, useRef, useState } from 'react';
import { isMarkdownPath, isTypstPath } from './editor-target.js';

export type ChooseCitation = (signal: AbortSignal) => Promise<string | null>;

export function citationFormat(path: string) {
  if (isMarkdownPath(path)) return 'markdown';
  if (isTypstPath(path)) return 'typst';
  if (/\.(?:tex|stex)$/iu.test(path)) return 'latex';
}

const pandocKey = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_:.#$%&+?<>~/-]*[\p{L}\p{N}_])?$/u;
const typstKey = /^[\p{XID_Continue}_-](?:[\p{XID_Continue}_.:-]*[\p{XID_Continue}_-])?$/u;
const latexKey = /^[\p{L}\p{N}\p{M}_.:/+!?'()*=<>;|-]+$/u;

export function citationText(format: NonNullable<ReturnType<typeof citationFormat>>, key: string) {
  if (format === 'markdown' && pandocKey.test(key)) return `[@${key}]`;
  if (format === 'latex' && latexKey.test(key)) return `\\cite{${key}}`;
  if (format === 'typst' && typstKey.test(key)) return `@${key}`;
  throw new Error('正式引用键无法在此稿件格式中安全表示。');
}

export function useCitationChoice(choose: ChooseCitation | undefined) {
  const request = useRef<AbortController | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new chooser invalidates the pending request.
  useLayoutEffect(() => {
    setPending(false);
    return () => {
      request.current?.abort();
      request.current = undefined;
    };
  }, [choose]);

  const run = async (
    insert: (key: string) => void,
    focus: () => void,
    prepare?: () => Promise<boolean>,
  ) => {
    if (!choose || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError('');
    try {
      if (prepare && !(await prepare())) return;
      if (controller.signal.aborted) return;
      const key = await choose(controller.signal);
      if (key !== null && !controller.signal.aborted) insert(key);
    } catch (reason) {
      if (!controller.signal.aborted)
        setError(reason instanceof Error ? reason.message : '无法插入引文。');
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined;
        setPending(false);
        requestAnimationFrame(() => {
          if (!request.current) focus();
        });
      }
    }
  };
  return { run, pending, error };
}

export function citationPositionChanged() {
  return new Error('编辑位置已变化，请在当前位置重新插入引文。');
}
