import { packWorkspaceCandidate } from './pack-workspace.mjs';

packWorkspaceCandidate({
  usage: 'Usage: pnpm library:pack <empty output directory>',
  roots: ['@scholoom/library', '@scholoom/broker'],
  sourceUrlVariable: 'SCHOOLOOM_LIBRARY_SOURCE_URL',
});
