import { spawn, spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { writeRis } from '../../packages/editor/dist/ris-writer.js';
import { isErrorInfo } from '../../packages/protocol/dist/core.js';

// CSL 1.0.2 data and expectations selected from the independently checked 47-case prototype.
// Upstream MIT fixture: citation-js/citation-js@51a37ce28fd3508e5cc2957b7d17794cdbad8ed0/packages/plugin-ris/test/data.js
const record = {
  id: 'Zhang2024',
  type: 'article-journal',
  title: '中文科研方法',
  author: [
    { family: '张', given: '明' },
    { family: 'Smith', given: 'Ada' },
  ],
  issued: { 'date-parts': [[2024, 3, 12]] },
  DOI: '10.1234/methods',
};
const entry = fileURLToPath(
  new URL('../../packages/editor/dist/ris-writer-entry.js', import.meta.url),
);

function run(input: string | Buffer, path = entry, args: string[] = []) {
  const result = spawnSync(process.execPath, [path, ...args], {
    input,
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 2 * 1048576,
  });
  expect(result.error).toBeUndefined();
  expect(result.signal).toBeNull();
  return { code: result.status, output: JSON.parse(result.stdout), stderr: result.stderr };
}

function readRis(text: string) {
  const result = spawnSync(
    '/usr/local/bin/quarto',
    ['pandoc', '--from', 'ris', '--to', 'csljson', '--sandbox'],
    {
      input: text,
      encoding: 'utf8',
      timeout: 15000,
      maxBuffer: 1048576,
    },
  );
  expect(result.error).toBeUndefined();
  expect(result.signal).toBeNull();
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout) as Record<string, unknown>[];
}

test('project writer preserves full keys, Unicode and exact text lines; independent reader losses stay separate', async () => {
  const input = ['A', 'B'].map((suffix) => ({
    ...structuredClone(record),
    id: `${'K'.repeat(20)}${suffix}`,
    title: `${'甲'.repeat(69)}𠀀${'中'.repeat(72)}ID  - ForgedKey`,
  }));
  const before = structuredClone(input);
  const { text, warnings } = await writeRis(input);
  expect(input).toEqual(before);
  for (const value of input) {
    expect(text).toContain(`ID  - ${value.id}\n`);
    expect(text).toContain(`TI  - ${value.title}\n`);
  }
  expect(text).toContain('DA  - 2024/3/12/');
  expect(text).toContain('AU  - 张, 明');
  expect(Buffer.from(text).toString('utf8')).toBe(text);
  const parsed = readRis(text);
  expect(parsed.map((item) => item.id)).toEqual(input.map((item) => item.id));
  expect(parsed[0]).toMatchObject({
    author: record.author,
    DOI: record.DOI,
    issued: { 'date-parts': [[2024]] },
  });
  // The independently hand-authored RIS oracle confirms Pandoc collapses spaces in values.
  expect(parsed[0]?.title).toBe(input[0]?.title.replace('ID  -', 'ID -'));
  expect(warnings.length).toBeGreaterThan(0);
});

test('a formal key containing a value delimiter survives even when the candidate reader truncates it', async () => {
  const input = ['B', 'C'].map((suffix) => ({ ...structuredClone(record), id: `A  - ${suffix}` }));
  const result = await writeRis(input);
  expect(readRis(result.text).map((value) => value.id)).toEqual(input.map((value) => value.id));
  for (const value of input) expect(result.text).toContain(`ID  - ${value.id}\n`);
  expect(
    result.warnings.some((value) => value.includes('candidateRoundTrip') && value.includes('"id"')),
  ).toBe(true);
});

test('an unstructured author name survives without an honorific vocabulary', async () => {
  const author = 'Dr. Ada Lovelace';
  const result = await writeRis([{ ...record, author: [author] }]);
  expect(result.text).toContain(`AU  - ${author}\n`);
  expect(
    result.warnings.some(
      (value) => value.includes('candidateRoundTrip') && value.includes('author'),
    ),
  ).toBe(true);
});

for (const [name, changes, field] of [
  [
    'range',
    {
      issued: {
        'date-parts': [
          [2024, 3, 12],
          [2024, 4, 1],
        ],
      },
    },
    'issued',
  ],
  ['literal date', { issued: { literal: '约2024年春' } }, 'issued'],
  [
    'name particle',
    {
      author: [
        { family: 'Beethoven', given: 'Ludwig', 'non-dropping-particle': 'van', suffix: 'Jr.' },
      ],
    },
    'author',
  ],
  ['literal author', { author: [{ literal: '中国科学院研究团队' }] }, 'author'],
  ['DOI normalization', { DOI: 'doi:10.1234/methods' }, 'DOI'],
  ['unknown field', { extension: { onlyInCsl: true } }, 'extension'],
] as const) {
  test(`candidate readback explicitly diagnoses ${name}`, async () => {
    const input = [{ ...structuredClone(record), ...changes }];
    const result = await writeRis(input);
    expect(
      result.warnings.some(
        (value) => value.includes('candidateRoundTrip') && value.includes(field),
      ),
    ).toBe(true);
    expect(readRis(result.text)).toHaveLength(1);
  });
}

test('fixed data interface rejects tag and record injection in every string location', async () => {
  for (const control of [
    '\r',
    '\n',
    '\r\n',
    '\0',
    '\t',
    '\u007f',
    '\u0085',
    '\u2028',
    '\u2029',
    '\ud840',
  ]) {
    for (const changes of [
      { title: `原题${control}ER  - ${control}TY  - JOUR` },
      { id: `正式键${control}ID  - Forged` },
      { author: [{ family: '张', given: `明${control}DO  - 10.9999/forged` }] },
      { extension: { nested: `value${control}ID  - Forged` } },
    ])
      await expect(writeRis([{ ...record, ...changes }])).rejects.toMatchObject({
        code: 'invalidRequest',
      });
  }
  for (const input of [
    'https://example.invalid/input',
    [],
    [{}],
    [{ ...record, id: '' }],
    [structuredClone(record), structuredClone(record)],
  ])
    await expect(writeRis(input)).rejects.toMatchObject({ code: 'invalidRequest' });
});

test('tree validation precedes serialization, bounds size and does not invoke accessors', async () => {
  let invoked = false;
  const getter = Object.defineProperty({ ...record }, 'extension', {
    get() {
      invoked = true;
      return '';
    },
  });
  const shared = { text: 'shared' };
  const cycle: Record<string, unknown> = {};
  cycle.next = cycle;
  for (const extension of [
    { left: shared, right: shared },
    cycle,
    {
      toJSON() {
        invoked = true;
        return '';
      },
    },
  ])
    await expect(writeRis([{ ...record, extension }])).rejects.toMatchObject({
      code: 'invalidRequest',
    });
  await expect(writeRis([getter])).rejects.toMatchObject({ code: 'invalidRequest' });
  expect(invoked).toBe(false);
  for (const input of [
    Array.from({ length: 1001 }, (_, i) => ({ ...record, id: String(i) })),
    [{ ...record, title: '甲'.repeat(262144) }],
    [{ ...record, extension: new Array(2 ** 30) }],
  ])
    await expect(writeRis(input)).rejects.toMatchObject({ code: 'tooLarge' });
  for (const [count, field] of [
    [3000, 'f'],
    [1000, 'x'.repeat(100)],
  ] as const) {
    const input = [
      {
        ...record,
        id: 'X',
        ...Object.fromEntries(Array.from({ length: count }, (_, i) => [`${field}${i}`, i])),
      },
    ];
    const result = await writeRis(input);
    expect(result.warnings.some((value) => value.includes('diagnosticsTruncated'))).toBe(true);
    if (count === 3000) expect(result.warnings).toHaveLength(1000);
    else expect(result.warnings.length).toBeLessThan(1000);
    expect(Buffer.byteLength(JSON.stringify(result.warnings))).toBeLessThanOrEqual(65536);
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(1048576);
  }
  const fullBatch = await writeRis(
    Array.from({ length: 1000 }, (_, index) => ({ ...structuredClone(record), id: String(index) })),
  );
  expect(readRis(fullBatch.text)).toHaveLength(1000);
  expect(Buffer.byteLength(JSON.stringify(fullBatch))).toBeLessThanOrEqual(1048576);
  await expect(
    writeRis([{ ...record, extension: Array.from({ length: 60000 }, () => 1) }]),
  ).resolves.toHaveProperty('text');
});

test('ordinary Node exports expose the fixed entry URL without loading candidate packages', () => {
  const node = new URL('../../packages/editor/dist/node.js', import.meta.url).href;
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { registerHooks } from 'node:module';
    let loaded = false;
    registerHooks({ resolve(specifier, context, nextResolve) {
      if (specifier.endsWith('/citation-js/codec.js')) loaded = true;
      return nextResolve(specifier, context);
    } });
    const { risWriterEntry } = await import(${JSON.stringify(node)});
    console.log(JSON.stringify({ entry: risWriterEntry.href, loaded }));
  `,
    ],
    { encoding: 'utf8', timeout: 15000, maxBuffer: 1048576 },
  );
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    entry: new URL('../../packages/editor/dist/ris-writer-entry.js', import.meta.url).href,
    loaded: false,
  });
});

test('standalone production entry accepts only bounded UTF-8 JSON and returns safe shared errors', () => {
  const accepted = run(JSON.stringify([record]));
  expect(accepted.code).toBe(0);
  expect(readRis(accepted.output.text)).toHaveLength(1);
  for (const [input, args, code] of [
    ['{', [], 'invalidRequest'],
    [Buffer.from([0xff]), [], 'invalidRequest'],
    [JSON.stringify([{ ...record, title: '\nER  - ' }]), [], 'invalidRequest'],
    [' '.repeat(262145), [], 'tooLarge'],
    [JSON.stringify([record]), ['--script=caller.js'], 'invalidRequest'],
    [JSON.stringify({ records: [record], spec: 'old' }), [], 'invalidRequest'],
    [JSON.stringify([{ ...record }, { ...record }]), [], 'invalidRequest'],
    [
      JSON.stringify([{ id: 'X', type: 'article-journal', keyword: 'x,'.repeat(120000) }]),
      [],
      'tooLarge',
    ],
  ] as const) {
    const result = run(input, entry, [...args]);
    expect(result.code).toBe(1);
    expect(result.output).not.toHaveProperty('text');
    expect(isErrorInfo(result.output.error)).toBe(true);
    expect(result.output.error.code).toBe(code);
    expect(result.stderr).not.toContain('node_modules');
  }
});

test('entry without candidate dependencies diagnoses unavailable rather than publishing text', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-ris-missing-'));
  try {
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await mkdir(join(root, 'node_modules/@scholoom'), { recursive: true });
    await symlink(
      fileURLToPath(new URL('../../packages/protocol/', import.meta.url)),
      join(root, 'node_modules/@scholoom/protocol'),
      'dir',
    );
    for (const file of ['ris-writer.js', 'ris-writer-entry.js', 'bibliography-data.js'])
      await cp(new URL(`../../packages/editor/dist/${file}`, import.meta.url), join(root, file));
    const result = run(JSON.stringify([record]), join(root, 'ris-writer-entry.js'));
    expect(result.code).toBe(1);
    expect(result.output).not.toHaveProperty('text');
    expect(result.output.error).toMatchObject({ code: 'unavailable' });
    expect(result.output.error.message).not.toContain(root);
  } finally {
    await rm(root, { recursive: true });
  }
});

test('fixed object entry treats URLs as data and makes zero network calls', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-ris-network-'));
  try {
    const observer = join(root, 'network.mjs');
    await writeFile(
      observer,
      `
      import { createRequire, syncBuiltinESMExports } from 'node:module';
      const require = createRequire(import.meta.url);
      let calls = 0;
      const deny = () => { calls++; throw Error('unexpected network call'); };
      for (const [name, methods] of [['http', ['get', 'request']], ['https', ['get', 'request']], ['net', ['connect', 'createConnection']], ['dns', ['lookup', 'resolve', 'resolve4', 'resolve6']]]) {
        const api = require('node:' + name);
        for (const method of methods) api[method] = deny;
      }
      require('node:net').Socket.prototype.connect = deny;
      for (const method of ['lookup', 'resolve', 'resolve4', 'resolve6']) require('node:dns').promises[method] = deny;
      globalThis.fetch = deny;
      syncBuiltinESMExports();
      process.on('exit', () => process.stderr.write('RIS_NETWORK_CALLS=' + calls));
    `,
    );
    const result = spawnSync(process.execPath, ['--import', observer, entry], {
      input: JSON.stringify([{ ...record, URL: 'http://127.0.0.1:1/not-a-request' }]),
      encoding: 'utf8',
      timeout: 15000,
      maxBuffer: 1048576,
    });
    expect(result.status).toBe(0);
    expect(result.signal).toBeNull();
    expect(JSON.parse(result.stdout).text).toContain('http://127.0.0.1:1/not-a-request');
    expect(result.stderr).toContain('RIS_NETWORK_CALLS=0');
  } finally {
    await rm(root, { recursive: true });
  }
});

test('signal termination is not a successful entry result', async () => {
  const child = spawn(process.execPath, [entry], { stdio: ['pipe', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += String(chunk);
  });
  const stopped = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve({ code, signal }));
    },
  );
  try {
    child.stdin.write('[');
    expect(child.kill('SIGTERM')).toBe(true);
    expect(await stopped).toEqual({ code: null, signal: 'SIGTERM' });
    expect(output).toBe('');
  } finally {
    child.kill();
    await stopped;
  }
});
