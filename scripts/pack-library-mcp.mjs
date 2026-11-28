import { packWorkspaceCandidate } from './pack-workspace.mjs';

packWorkspaceCandidate({
  usage: 'Usage: pnpm library-mcp:pack <empty candidate directory>',
  roots: ['@scholoom/library-mcp', '@scholoom/broker'],
});
