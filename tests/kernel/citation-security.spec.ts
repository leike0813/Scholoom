import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ManualApplication } from '../../apps/kernel/dist/manual.js';
import { authorDateStyle, citationRecord } from '../bibliography-fixture.js';

test('production CSL rendering rejects parent styles and unsafe XML without making HTTP requests', async () => {
  test.setTimeout(90000);
  let requests = 0;
  const server = createServer((_request, response) => {
    requests++;
    response.end(authorDateStyle);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  const href = `http://127.0.0.1:${address.port}/parent.csl`;
  const root = await mkdtemp(join(tmpdir(), 'scholoom-csl-security-'));
  const app = new ManualApplication(join(root, 'profile'));
  try {
    await app.initialize();
    const input = {
      json: JSON.stringify([citationRecord]),
      language: 'en-US',
      kind: 'citation' as const,
    };
    const link = (markup: string) => authorDateStyle.replace('</info>', `${markup}</info>`);
    const doctype = (declaration: string) => authorDateStyle.replace('?>', `?>\n${declaration}`);
    const cases = [
      ['parent', link(`<link rel="independent-parent" href="${href}"/>`)],
      ['encoded rel', link(`<link rel="independent&#45;parent" href="${href}"/>`)],
      ['hex encoded rel', link(`<link rel="independent&#x2D;parent" href="${href}"/>`)],
      [
        'namespaced link',
        link(
          `<c:link xmlns:c="http://purl.org/net/xbiblio/csl" rel="independent-parent" href="${href}"/>`,
        ),
      ],
      [
        'namespaced rel',
        link(`<link xmlns:r="urn:relation" r:rel="independent&#45;parent" href="${href}"/>`),
      ],
      [
        'other namespace',
        link(`<link xmlns="urn:other" rel="independent-parent" href="${href}"/>`),
      ],
      ['rel whitespace', link(`<link rel=" independent-parent " href="${href}"/>`)],
      ['bare CR rel', link(`<link rel="independent\r-parent" href="${href}"/>`)],
      ['encoded CR rel', link(`<link rel="independent&#13;-parent" href="${href}"/>`)],
      ['duplicate rel', link(`<link rel="self" rel="independent-parent" href="${href}"/>`)],
      ['external doctype', doctype(`<!DOCTYPE style SYSTEM "${href}">`)],
      ['public doctype', doctype(`<!DOCTYPE style PUBLIC "CSL" "${href}">`)],
      ['external entity', doctype(`<!DOCTYPE style [<!ENTITY parent SYSTEM "${href}">]>`)],
      ['internal entity', doctype('<!DOCTYPE style [<!ENTITY parent "independent-parent">]>')],
      [
        'wrong root',
        authorDateStyle.replaceAll('<style ', '<not-style ').replace('</style>', '</not-style>'),
      ],
      ['wrong namespace', authorDateStyle.replace('http://purl.org/net/xbiblio/csl', 'urn:other')],
      ['missing namespace', authorDateStyle.replace('xmlns="http://purl.org/net/xbiblio/csl"', '')],
      ['malformed closing tag', authorDateStyle.replace('</citation>', '</unexpected>')],
      ['unclosed XML', authorDateStyle.replace('</style>', '')],
      ...[
        '\0',
        '&#0;',
        '&#xD800;',
        '&#x110000;',
        '&#x100000041;',
        '&#-1;',
        '&#+0;',
        '&#;',
        '&#-1',
        '&# 0;',
        '&#x;',
      ].map(
        (value) =>
          [
            `invalid XML character ${JSON.stringify(value)}`,
            authorDateStyle.replace('prefix="("', `prefix="${value}"`),
          ] as const,
      ),
      ['text CDATA end', link('text ]]>')],
    ] as const;
    for (const [name, style] of cases) {
      await test.step(name, async () => {
        await expect(app.call('editor.references', { ...input, style })).rejects.toMatchObject({
          code: 'invalidRequest',
        });
        expect(requests).toBe(0);
      });
    }
    // Documentation links and XML text in comments are data, so a normal standalone style remains usable.
    const valid = link(`<link rel="self" href="${href}"/><!-- <!DOCTYPE style> &#0; -->`).replace(
      'prefix="("',
      'prefix="&#40;"',
    );
    const result = await app.call('editor.references', { ...input, style: valid });
    expect(result.text).toContain('2024');
    expect(result.text).toContain('张');
    expect(requests).toBe(0);
  } finally {
    await app.close();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
