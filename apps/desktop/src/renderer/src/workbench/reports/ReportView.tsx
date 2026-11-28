import type { KernelClient } from '@scholoom/client';
import {
  type ReportContributionOptions,
  ReportView as SharedReportView,
} from '@scholoom/editor-ui/reports';
import type { ResourceDescriptor } from '@scholoom/protocol';
import { useCallback, useSyncExternalStore } from 'react';
import { useContextContribution } from '../context-contributions';
import { workbenchInstanceId } from '../context-drafts';
import { readDraft, subscribeDraft } from '../drafts';
import { createReportContext } from '../report-context';
import { reportStorage } from './report-drafts';

/** Product composition of the verified resource, isolated runtime and the existing composer. */
export function ReportView({
  client,
  directory,
  resource,
  enabled,
  composerKey,
  onDirty,
}: {
  client: KernelClient;
  directory: string;
  resource: ResourceDescriptor;
  enabled: boolean;
  composerKey?: string | undefined;
  onDirty?: (() => void) | undefined;
}) {
  const context = useContextContribution();
  const append = context.appendContextItems;
  const composer = useSyncExternalStore(
    (listener) => (composerKey ? subscribeDraft(composerKey, listener) : () => {}),
    () => (composerKey ? readDraft(composerKey) : ''),
  );
  const createContribution = useCallback(
    (options: ReportContributionOptions) =>
      createReportContext({ ...options, appendContextItems: append }),
    [append],
  );
  return (
    <SharedReportView
      client={client}
      directory={directory}
      resource={resource}
      enabled={enabled}
      windowId={workbenchInstanceId()}
      storage={reportStorage}
      scope={composerKey}
      composerDraft={composer}
      contextItems={context.items}
      createContribution={createContribution}
      onDirty={onDirty}
    />
  );
}
