import { useState } from 'react';

interface MarkdownCopyButtonProps {
  /** 复制内容；正文随流式输出变化后，反馈自动回到初始态。 */
  text: string;
  /** 未复制时的按钮名称。 */
  label: string;
}

export function MarkdownCopyButton({ text, label }: MarkdownCopyButtonProps) {
  const [copied, setCopied] = useState<{ text: string; ok: boolean } | null>(null);
  const current = copied?.text === text ? (copied.ok ? '已复制' : '复制失败') : label;
  return (
    <button
      type="button"
      className="markdown-copy"
      onClick={() => {
        const pending = navigator.clipboard?.writeText(text);
        if (!pending) {
          setCopied({ text, ok: false });
          return;
        }
        void pending.then(
          () => setCopied({ text, ok: true }),
          () => setCopied({ text, ok: false }),
        );
      }}
    >
      {current}
    </button>
  );
}
