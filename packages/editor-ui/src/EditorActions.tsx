import type { ContextItem } from '@scholoom/protocol';
import { createContext, type ReactNode, useContext } from 'react';

interface EditorActions {
  items: readonly ContextItem[];
  available: boolean;
  appendContextItems(items: readonly ContextItem[]): boolean;
  appendContextItem(item: ContextItem): void;
  contributeSelection(viewId: string, value?: { selections: readonly ContextItem[] }): void;
  renderAnnotation?(props: { item: ContextItem | undefined; disabled?: boolean }): ReactNode;
  openExternal?(url: string): void | Promise<void>;
  isWindowsDesktop?: boolean;
}

const Actions = createContext<EditorActions>({
  items: [],
  available: false,
  appendContextItems: () => false,
  appendContextItem: () => {},
  contributeSelection: () => {},
});

export const EditorActionsProvider = Actions.Provider;
export const useEditorActions = () => useContext(Actions);
