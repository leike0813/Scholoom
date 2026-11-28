import { packWorkspaceCandidate } from './pack-workspace.mjs';

const service = '@scholoom/editor';
const views = '@scholoom/editor-ui';
packWorkspaceCandidate({
  usage: 'Usage: node scripts/pack-editor.mjs <empty-candidate-directory>',
  roots: [service, views],
  builtPackages: [service, views],
  versionSuffix: '-editor.0',
});
