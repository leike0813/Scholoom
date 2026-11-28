import { useEffect, useMemo, useState } from 'react';
import { draftKey, type LibraryDrafts, readLibraryNavigation } from './drafts.js';
import type { LibraryReads } from './ports.js';
import { useLibraryRead } from './useLibraryRead.js';

export const CATALOG_PAGE_SIZE = 25;

export function useCatalogNavigation(scope: string, drafts: LibraryDrafts) {
  const key = draftKey(scope, 'navigation');
  const [initial] = useState(() => readLibraryNavigation(drafts.read(key)));
  const [query, setQuery] = useState(initial.query);
  const [activeQuery, setActiveQuery] = useState(initial.query.trim());
  const [collectionFilter, setCollectionFilter] = useState(initial.collectionId);
  const [tagFilter, setTagFilter] = useState(initial.tag);
  const [offsets, setOffsets] = useState(initial.offsets);
  useEffect(() => {
    const timer = setTimeout(() => setActiveQuery(query.trim()), query.trim() ? 150 : 0);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    drafts.write(
      key,
      JSON.stringify({ query, collectionId: collectionFilter, tag: tagFilter, offsets }),
    );
  }, [drafts, key, query, collectionFilter, tagFilter, offsets]);
  return {
    query,
    setQuery,
    activeQuery,
    setActiveQuery,
    collectionFilter,
    setCollectionFilter,
    tagFilter,
    setTagFilter,
    offsets,
    setOffsets,
    offset: offsets.at(-1) ?? 0,
  };
}

type ListResult = Awaited<ReturnType<LibraryReads['library.list']>> & { libraryRevision?: number };

export function useCatalogPage({
  reads,
  rangeKey,
  readable,
  offset,
  query,
  collectionId,
  tag,
  revision,
  loadPage,
}: {
  reads: Pick<LibraryReads, 'library.list'>;
  rangeKey: string;
  readable: boolean;
  offset: number;
  query: string;
  collectionId?: string;
  tag?: string;
  revision: number;
  loadPage?: (() => Promise<ListResult>) | undefined;
}) {
  const key = useMemo(() => ({ reads, rangeKey, readable }), [reads, rangeKey, readable]);
  return useLibraryRead<ListResult>(
    key,
    readable
      ? (loadPage ??
          (() =>
            reads['library.list']({
              offset,
              limit: CATALOG_PAGE_SIZE,
              ...(query ? { query } : {}),
              ...(collectionId ? { collectionId } : {}),
              ...(tag ? { tag } : {}),
            })))
      : undefined,
    revision,
  );
}

export function useCatalogDetail(
  reads: LibraryReads,
  readable: boolean,
  sourceId: string,
  revision: number,
) {
  const key = useMemo(() => ({ reads, readable, sourceId }), [reads, readable, sourceId]);
  return useLibraryRead(
    key,
    readable && sourceId ? () => reads['library.get']({ sourceId }) : undefined,
    revision,
  );
}
