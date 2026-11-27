import { packWorkspaceCandidate } from './pack-workspace.mjs';

packWorkspaceCandidate({
  usage: 'Usage: node scripts/pack-workbench-shell.mjs <empty output directory>',
  roots: ['@scholoom/workbench-shell'],
  versionSuffix: '-workbench-shell.0',
});
