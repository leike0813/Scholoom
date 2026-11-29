import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { packWorkspaceCandidate } from './pack-workspace.mjs';

const usage = 'Usage: node scripts/pack-release.mjs <release.json> <empty output directory>';
const [configuration, destination, ...extra] = process.argv.slice(2);
assert(configuration && destination && extra.length === 0, usage);
const {
  roots,
  version,
  sourceUrl,
  registry,
  publicPackages = [],
} = JSON.parse(readFileSync(configuration, 'utf8'));
const packageName = /^@scholoom\/[a-z0-9-]+$/u;
assert(Array.isArray(roots) && roots.length && roots.every((name) => packageName.test(name)));
assert(Array.isArray(publicPackages) && publicPackages.every((name) => packageName.test(name)));
assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/u);
assert(sourceUrl, 'Provide the corresponding source URL.');
const endpoint = new URL(registry);
assert(
  endpoint.protocol === 'https:' &&
    !endpoint.username &&
    !endpoint.password &&
    !endpoint.search &&
    !endpoint.hash,
  'Use an HTTPS registry URL without credentials.',
);
packWorkspaceCandidate({
  usage,
  roots,
  release: { version, registry: endpoint.href, sourceUrl, publicPackages },
  args: [destination],
});
