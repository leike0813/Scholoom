import { useMemo } from 'react';
import { lineDiff } from './line-diff.js';

export function ContentDiff({ before, after }: { before: string; after: string }) {
  const differences = useMemo(() => lineDiff(before, after), [before, after]);
  if (!differences)
    return (
      <>
        <section aria-label="修改前内容">
          <pre>{before}</pre>
        </section>
        <section aria-label="修改后内容">
          <pre>{after}</pre>
        </section>
      </>
    );
  return (
    <section aria-label="内容差异">
      <pre>
        {differences.map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 只读差异行允许重复内容。
          <div key={`${index}-${row.kind}`} className={`diff-${row.kind}`}>
            {row.kind === 'add' ? '+ ' : row.kind === 'remove' ? '- ' : '  '}
            {row.text}
          </div>
        ))}
      </pre>
    </section>
  );
}
