import { HtmlRenderView as SharedHtmlRenderView } from '@scholoom/editor-ui';
import type { ComponentProps } from 'react';
import { EditorProductActions } from './EditorProductActions';

export function HtmlRenderView(props: ComponentProps<typeof SharedHtmlRenderView>) {
  return (
    <EditorProductActions>
      <SharedHtmlRenderView {...props} />
    </EditorProductActions>
  );
}
