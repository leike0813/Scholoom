import type { SavedSearch } from '@scholoom/protocol/library';

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const shownTime = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未知' : dateFormat.format(date);
};

interface SavedSearchNavigationProps {
  searches: Pick<SavedSearch, 'id' | 'name' | 'revision' | 'updatedAt'>[];
  selectedId?: string;
  loading?: boolean;
  error?: string;
  onOpen: (id: string) => void;
  onMore?: () => void;
}

export function SavedSearchNavigation({
  searches,
  selectedId,
  loading = false,
  error,
  onOpen,
  onMore,
}: SavedSearchNavigationProps) {
  return (
    <details className="saved-search-nav" open aria-busy={loading || undefined}>
      <summary className="collection-nav-heading">保存搜索</summary>
      {error ? (
        <p className="business-error" role="alert">
          {error}
        </p>
      ) : null}
      {!error && loading ? (
        <p className="empty-hint" role="status">
          {searches.length ? '正在加载更多保存搜索…' : '正在读取保存搜索…'}
        </p>
      ) : null}
      {!error && !loading && !searches.length ? (
        <p className="empty-hint">还没有保存搜索。</p>
      ) : null}
      {searches.length ? (
        <ul className="collection-navigation-list saved-search-list">
          {searches.map((search) => (
            <li key={search.id}>
              <button
                type="button"
                className="collection-nav-item saved-search-item"
                aria-current={selectedId === search.id ? 'page' : undefined}
                aria-label={`打开保存搜索 ${search.name}`}
                onClick={() => onOpen(search.id)}
              >
                <span className="collection-nav-item__label">{search.name}</span>
                <time className="saved-search-item__time" dateTime={search.updatedAt}>
                  {shownTime(search.updatedAt)}
                </time>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {onMore ? (
        <div className="ui-actions">
          <button type="button" className="btn btn-sm" disabled={loading} onClick={onMore}>
            加载更多保存搜索
          </button>
        </div>
      ) : null}
    </details>
  );
}
