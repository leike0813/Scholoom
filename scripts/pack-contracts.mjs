import { packWorkspaceCandidate } from './pack-workspace.mjs';

packWorkspaceCandidate({
  usage: 'Usage: node scripts/pack-contracts.mjs <empty output directory>',
  roots: ['@scholoom/client'],
  versionSuffix: '-contracts.0',
});
