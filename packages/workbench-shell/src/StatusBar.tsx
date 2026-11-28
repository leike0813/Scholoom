import { Fragment, type ReactNode, useSyncExternalStore } from 'react';
import { useStatusBar } from './StatusBarContext.js';
import type { StatusBarEntry, StatusBarIcon } from './status-bar-service.js';

const paths: Record<StatusBarIcon, string> = {
  info: 'M8 7v5M8 4.5v.5M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0',
  warning: 'M8 2 1.5 13h13L8 2M8 6v3M8 11v.5',
  error: 'M6 6l4 4M10 6l-4 4M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0',
  activity: 'M1 8h3l2-5 4 10 2-5h3',
  lock: 'M5 7V5a3 3 0 0 1 6 0v2M3 7h10v7H3V7M8 10v2',
  notifications: 'M3 11h10l-1.5-2V6a3.5 3.5 0 0 0-7 0v3L3 11M6.5 13h3',
};

function ItemContent({ item }: { item: StatusBarEntry }) {
  return (
    <>
      {item.icon ? (
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            d={paths[item.icon]}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
      {item.announce ? (
        <span
          className="statusbar__text"
          role="status"
          aria-label={item.actionable ? undefined : item.ariaLabel}
        >
          {item.text}
        </span>
      ) : (
        <span className="statusbar__text">{item.text}</span>
      )}
    </>
  );
}

export interface StatusBarProps {
  label?: string;
  renderItem?: (item: StatusBarEntry, content: ReactNode) => ReactNode | undefined;
}

/** 实例内全部可见条目；宿主可用 renderItem 接管特殊条目的呈现与交互。 */
export function StatusBar({ label = 'Status bar', renderItem }: StatusBarProps) {
  const service = useStatusBar();
  const entries = useSyncExternalStore(service.subscribe, service.getSnapshot);
  const render = (item: StatusBarEntry) => {
    const content = <ItemContent item={item} />;
    const custom = renderItem?.(item, content);
    if (custom !== undefined) return <Fragment key={item.key}>{custom}</Fragment>;
    const className = `statusbar__item statusbar__item--${item.tone ?? 'neutral'}`;
    return item.actionable ? (
      <button
        key={item.key}
        type="button"
        className={className}
        title={item.tooltip}
        aria-label={item.ariaLabel ?? item.text}
        onClick={() => service.activate(item.owner, item.id)}
      >
        {content}
      </button>
    ) : (
      // biome-ignore lint/a11y/useSemanticElements: 状态栏条目按图标与文本分组提供可访问名
      <span
        key={item.key}
        className={className}
        title={item.tooltip}
        role="group"
        aria-label={item.announce ? undefined : item.ariaLabel}
      >
        {content}
      </span>
    );
  };

  return (
    <section className="statusbar" aria-label={label}>
      <div className="statusbar__group statusbar__group--left">
        {entries.filter((item) => item.alignment !== 'right').map(render)}
      </div>
      <div className="statusbar__group statusbar__group--right">
        {entries.filter((item) => item.alignment === 'right').map(render)}
      </div>
    </section>
  );
}
