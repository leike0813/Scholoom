import { CatalogLookup } from '@scholoom/library-ui/workbench';
import type { LibraryCollection } from '@scholoom/protocol';
import type { ReactNode } from 'react';
import { IconPlus, IconTune } from '../shell/icons';

interface LibraryToolbarProps {
  query: string;
  onQueryChange: (value: string) => void;
  collectionId: string;
  collections: LibraryCollection[];
  onCollectionChange: (value: string) => void;
  tag: string;
  onTagChange: (value: string) => void;
  currentPage: number;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onNewEntry: () => void;
  citationActions: ReactNode;
  managementId: string;
  managementOpen: boolean;
  onToggleManagement: () => void;
  readable: boolean;
  structured?: boolean;
}

export function LibraryToolbar(props: LibraryToolbarProps) {
  return (
    <CatalogLookup
      query={props.query}
      onQueryChange={props.onQueryChange}
      readable={props.readable}
      structured={props.structured}
      currentPage={props.currentPage}
      hasNext={props.hasNext}
      onPrevious={props.onPrevious}
      onNext={props.onNext}
      filters={
        <>
          <select
            className="ui-control"
            aria-label="按集合筛选"
            value={props.collectionId}
            disabled={props.structured}
            onChange={(event) => props.onCollectionChange(event.target.value)}
          >
            <option value="">全部集合</option>
            {props.collectionId &&
            !props.collections.some((item) => item.id === props.collectionId) ? (
              <option value={props.collectionId}>当前集合</option>
            ) : null}
            {props.collections.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <input
            className="ui-control"
            aria-label="按标签筛选"
            placeholder="标签"
            maxLength={100}
            value={props.tag}
            disabled={props.structured}
            onChange={(event) => props.onTagChange(event.target.value)}
          />
        </>
      }
    >
      <button
        type="button"
        className="icon-btn icon-btn--sm icon-btn--bordered"
        title="文献库管理"
        aria-label="文献库管理"
        aria-expanded={props.managementOpen}
        aria-controls={props.managementId}
        onClick={props.onToggleManagement}
      >
        <IconTune />
      </button>
      {props.citationActions}
      <button
        type="button"
        className="icon-btn icon-btn--sm icon-btn--primary"
        title="新建题录"
        aria-label="新建题录"
        onClick={props.onNewEntry}
      >
        <IconPlus />
      </button>
    </CatalogLookup>
  );
}
