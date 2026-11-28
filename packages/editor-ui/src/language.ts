import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { yaml } from '@codemirror/lang-yaml';
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import { r } from '@codemirror/legacy-modes/mode/r';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import type { Extension } from '@codemirror/state';

const typst: StreamParser<{ commentDepth: number }> = {
  startState: () => ({ commentDepth: 0 }),
  token(stream, state) {
    if (state.commentDepth > 0 || stream.match('/*')) {
      if (state.commentDepth === 0) state.commentDepth++;
      while (!stream.eol() && state.commentDepth > 0) {
        if (stream.match('/*')) state.commentDepth++;
        else if (stream.match('*/')) state.commentDepth--;
        else stream.next();
      }
      return 'blockComment';
    }
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/"(?:[^"\\]|\\.)*"?/u)) return 'string';
    if (stream.match(/#(?:let|set|show|if|else|for|while|import|include|return|context)\b/u))
      return 'keyword';
    if (stream.match(/#[\p{L}_][\p{L}\p{N}_-]*/u)) return 'variableName';
    if (stream.match(/\b\d+(?:\.\d+)?(?:pt|cm|mm|in|em|fr|deg|rad|%)?/u)) return 'number';
    stream.next();
    return null;
  },
};

export function languageForPath(path: string): { label: string; extension?: Extension } {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';
  if (extension === 'md' || extension === 'markdown' || extension === 'qmd')
    return { label: 'Markdown', extension: markdown() };
  if (extension === 'typ') return { label: 'Typst', extension: StreamLanguage.define(typst) };
  if (extension === 'tex' || extension === 'bib' || extension === 'stex')
    return {
      label: extension === 'bib' ? 'BibTeX' : 'LaTeX',
      extension: StreamLanguage.define(stex),
    };
  if (extension === 'py') return { label: 'Python', extension: python() };
  if (extension === 'r') return { label: 'R', extension: StreamLanguage.define(r) };
  if (extension === 'js' || extension === 'jsx' || extension === 'ts' || extension === 'tsx')
    return {
      label: extension.toUpperCase(),
      extension: javascript({
        jsx: extension.endsWith('x'),
        typescript: extension.startsWith('t'),
      }),
    };
  if (extension === 'json') return { label: 'JSON', extension: json() };
  if (extension === 'yaml' || extension === 'yml') return { label: 'YAML', extension: yaml() };
  return { label: '纯文本' };
}
