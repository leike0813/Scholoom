import { packWorkspaceCandidate } from './pack-workspace.mjs';

const editors = ['@scholoom/editor', '@scholoom/editor-ui'];
packWorkspaceCandidate({
  usage: 'Usage: node scripts/pack-library-editor.mjs <empty candidate directory>',
  roots: ['@scholoom/library', '@scholoom/library-ui', '@scholoom/broker', ...editors],
  builtPackages: editors,
  versionSuffix: '-library-editor.0',
});
