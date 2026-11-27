import { packWorkspaceCandidate } from './pack-workspace.mjs';

packWorkspaceCandidate({
  usage: 'Usage: pnpm harness:pack <empty output directory>',
  roots: ['@scholoom/harness', '@scholoom/models'],
  versionSuffix: '-harness.1',
});
