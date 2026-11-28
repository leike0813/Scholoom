import { packWorkspaceCandidate } from './pack-workspace.mjs';

packWorkspaceCandidate({
  usage: 'Usage: pnpm library-ui:pack <empty candidate directory>',
  roots: ['@scholoom/library', '@scholoom/broker', '@scholoom/library-ui'],
  versionSuffix: '-library-ui.0',
});
