import { packWorkspaceCandidate } from './pack-workspace.mjs';

packWorkspaceCandidate({
  usage: 'Usage: pnpm research-workflows:pack <empty output directory>',
  roots: [
    '@scholoom/research-workflows',
    '@scholoom/projects',
    '@scholoom/library',
    '@scholoom/models',
  ],
  versionSuffix: '-research-workflows.0',
  builtPackages: ['@scholoom/research-workflows', '@scholoom/projects', '@scholoom/research'],
});
