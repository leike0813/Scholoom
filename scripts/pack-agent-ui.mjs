import { packWorkspaceCandidate } from './pack-workspace.mjs';

packWorkspaceCandidate({
  usage: 'Usage: pnpm agent-ui:pack <empty output directory>',
  roots: ['@scholoom/agent-ui'],
  versionSuffix: '-agent-ui.0',
});
