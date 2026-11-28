import type { ReactNode } from 'react';

export function CatalogLookup({
  query,
  onQueryChange,
  readable,
  structured,
  filters,
  currentPage,
  hasNext,
  onPrevious,
  onNext,
  children,
  searchRef,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  readable: boolean;
  structured?: boolean | undefined;
  filters?: ReactNode;
  currentPage: number;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  children?: ReactNode;
  searchRef?: React.Ref<HTMLInputElement> | undefined;
}) {
  return (
    <div className="library-toolbar">
      <input
        ref={searchRef}
        type="search"
        className="library-search"
        aria-label="查找题录"
        placeholder="查找题录"
        maxLength={200}
        value={query}
        disabled={!readable || structured}
        onChange={(event) => onQueryChange(event.target.value)}
      />
      {filters}
      <div className="library-pagination">
        <button
          className="btn btn-sm"
          type="button"
          aria-label="上一页题录"
          disabled={!readable || currentPage <= 1}
          onClick={onPrevious}
        >
          ◀
        </button>
        <span className="pagination-info">第 {currentPage} 页</span>
        <button
          className="btn btn-sm"
          type="button"
          aria-label="下一页题录"
          disabled={!readable || !hasNext}
          onClick={onNext}
        >
          ▶
        </button>
      </div>
      {children}
    </div>
  );
}
