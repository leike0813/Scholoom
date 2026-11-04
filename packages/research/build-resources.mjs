import { cpSync } from 'node:fs';

cpSync('src/builtin', 'dist/builtin', { recursive: true });
for (const directory of ['source', 'skill_graph'])
  cpSync(
    `workflows/literature-analysis-graph/${directory}`,
    `dist/literature-analysis/${directory}`,
    {
      recursive: true,
      filter: (path) => !path.split('/').some((part) => part === '__pycache__' || part === '.git'),
    },
  );
