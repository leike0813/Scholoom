import { EditorActionsProvider } from '@scholoom/editor-ui';
import type { ReactNode } from 'react';
import { ArtifactAnnotation } from './ArtifactAnnotation';
import { useContextContribution } from './context-contributions';

const renderAnnotation = (props: Parameters<typeof ArtifactAnnotation>[0]) => (
  <ArtifactAnnotation {...props} />
);

const openExternal = async (url: string) => {
  if (window.scholoomDesktop) await window.scholoomDesktop.openExternal(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
};

export function EditorProductActions({ children }: { children: ReactNode }) {
  const context = useContextContribution();
  return (
    <EditorActionsProvider
      value={{
        ...context,
        renderAnnotation,
        openExternal,
        isWindowsDesktop: window.scholoomDesktop?.platform === 'win32',
      }}
    >
      {children}
    </EditorActionsProvider>
  );
}
