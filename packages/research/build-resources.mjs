import { cpSync } from 'node:fs';

cpSync('src/builtin', 'dist/builtin', { recursive: true });
cpSync('workflows/review-response', 'dist/review-response', { recursive: true });
for (const directory of ['source', 'skill_graph'])
  cpSync(
    `workflows/literature-analysis-graph/${directory}`,
    `dist/literature-analysis/${directory}`,
    {
      recursive: true,
      filter: (path) => !path.split('/').some((part) => part === '__pycache__' || part === '.git'),
    },
  );
cpSync('workflows/literature-analysis-graph/SOURCES.md', 'dist/literature-analysis/SOURCES.md');
