import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { type EditorPorts, EditorRuntime } from '../../packages/editor/src/runtime.js';
import { runCommand } from '../../packages/platform/dist/node.js';
import { type CallContext, OperationError } from '../../packages/protocol/dist/core.js';
import type { EditorCommandInput } from '../../packages/protocol/dist/editor.js';
import {
  authorDateStyle,
  citationBibtex,
  citationRecord,
  citationRis,
  numericStyle,
} from '../bibliography-fixture.js';

const human: CallContext = {
  moduleId: 'editor',
  role: 'product',
  principal: { kind: 'human', id: 'bibliography-test' },
};

async function fixture(
  options: {
    files?: Readonly<Record<string, string>>;
    command?: (
      input: EditorCommandInput,
      cwd: string,
      signal?: AbortSignal,
    ) => Promise<{
      code: number;
      stdout: string;
      stderr: string;
    }>;
  } = {},
) {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-bibliography-'));
  const commands: EditorCommandInput[] = [];
  const checks: Array<{ projectId: string; access: 'read' | 'write' }> = [];
  let runtime!: EditorRuntime;
  const ports = (_context: CallContext, signal?: AbortSignal): EditorPorts => ({
    requireRenderAvailable: () => {},
    risWriter: async () => {
      throw new OperationError('unavailable', 'writer is outside this fixture');
    },
    check: async (projectId, access) => {
      checks.push({ projectId, access });
    },
    read: async (_projectId, path) => {
      const content = options.files?.[path];
      if (content === undefined) throw new OperationError('notFound', 'missing fixture file');
      return { fileId: path, path, content, basis: 'fixture', truncated: false };
    },
    material: async () => {
      throw new Error('unused');
    },
    locate: async () => {
      throw new Error('unused');
    },
    command: async (input) => {
      commands.push(input);
      const cwd = runtime.commandWorkspace(input.workspaceId).directory;
      if (options.command) return options.command(input, cwd, signal);
      return runCommand(
        {
          executable: 'quarto',
          args: input.args,
          cwd,
          ...(input.input !== undefined ? { input: input.input } : {}),
          timeoutMs: input.timeoutMs,
        },
        { signal },
      );
    },
    importBegin: async () => {
      throw new Error('unused');
    },
    importChunk: async () => {
      throw new Error('unused');
    },
    importFinish: async () => {
      throw new Error('unused');
    },
  });
  runtime = new EditorRuntime(join(root, 'editor'), ports);
  return {
    root,
    runtime,
    commands,
    checks,
    close: async () => {
      await runtime.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test('actual Pandoc conversions retain import fields and report BibTeX and RIS loss', async () => {
  test.setTimeout(120_000);
  const setup = await fixture();
  try {
    const csl = await setup.runtime.bibliographyConvert(
      {
        content: JSON.stringify([{ ...citationRecord, extension: { onlyInCsl: true } }]),
        from: 'csljson',
        to: 'csljson',
      },
      human,
    );
    expect(JSON.parse(csl.text)[0]).toMatchObject({
      id: citationRecord.id,
      author: citationRecord.author,
      issued: citationRecord.issued,
      DOI: citationRecord.DOI,
      extension: { onlyInCsl: true },
    });

    const importedBib = await setup.runtime.bibliographyConvert(
      { content: citationBibtex, from: 'bibtex', to: 'csljson' },
      human,
    );
    expect(JSON.parse(importedBib.text)[0]).toMatchObject(citationRecord);

    const exportedBib = await setup.runtime.bibliographyConvert(
      {
        content: JSON.stringify([{ ...citationRecord, extension: { onlyInCsl: true } }]),
        from: 'csljson',
        to: 'bibtex',
      },
      human,
    );
    expect(exportedBib.text).toContain(`@article{${citationRecord.id},`);
    expect(exportedBib.warnings.join('\n')).toContain('extension');
    expect(exportedBib.warnings.join('\n')).toContain('DOI');

    const importedRis = await setup.runtime.bibliographyConvert(
      { content: citationRis, from: 'ris', to: 'csljson' },
      human,
    );
    expect(JSON.parse(importedRis.text)[0]).toMatchObject({
      id: citationRecord.id,
      title: citationRecord.title,
      author: citationRecord.author,
      DOI: citationRecord.DOI,
      issued: { 'date-parts': [[2024]] },
    });
    expect(importedRis.warnings.join('\n')).toContain('DA');
    await expect(
      setup.runtime.bibliographyConvert({ content: citationRis, from: 'ris', to: 'ris' }, human),
    ).rejects.toMatchObject({ code: 'unavailable' });
  } finally {
    await setup.close();
  }
});

test('project RIS bibliography uses the ris reader and leaves the source text unchanged', async () => {
  test.setTimeout(120_000);
  const setup = await fixture({ files: { 'main.md': '# Main\n', 'refs.ris': citationRis } });
  try {
    const result = await setup.runtime.convert(
      {
        projectId: 'project',
        path: 'main.md',
        kind: 'bibliography',
        paths: ['refs.ris'],
      },
      human,
    );
    const bibliography = JSON.parse(result.text).bibliography;
    expect(bibliography.sources).toEqual([
      expect.objectContaining({ id: citationRecord.id, DOI: citationRecord.DOI }),
    ]);
    expect(
      setup.commands.some((input) =>
        input.args.some(
          (argument, index) => argument === '--from' && input.args[index + 1] === 'ris',
        ),
      ),
    ).toBe(true);
    expect(bibliography.project_biblios).toEqual(['refs.ris']);
  } finally {
    await setup.close();
  }
});

test('explicit local styles switch rendering and citations suppress the bibliography', async () => {
  test.setTimeout(120_000);
  const setup = await fixture();
  const records = [
    citationRecord,
    {
      id: 'Li2025',
      type: 'book',
      title: '第二文献',
      author: [{ family: '李', given: '华' }],
      issued: { 'date-parts': [[2025]] },
    },
  ];
  try {
    const numeric = await setup.runtime.references(
      { json: JSON.stringify(records), style: numericStyle, language: 'zh-CN', kind: 'citation' },
      human,
    );
    expect(numeric.text).toBe('[1, 2]');

    const citation = await setup.runtime.references(
      {
        json: JSON.stringify(records),
        style: authorDateStyle,
        language: 'en-US',
        kind: 'citation',
      },
      human,
    );
    expect(citation.text).toContain('2024');
    expect(citation.text).not.toContain(citationRecord.title);

    const bibliography = await setup.runtime.references(
      {
        json: JSON.stringify(records),
        style: authorDateStyle,
        language: 'zh-CN',
        kind: 'bibliography',
      },
      human,
    );
    expect(bibliography.text).toContain(citationRecord.title);
    expect(bibliography.text).toContain('第二文献');
    expect(bibliography.text).not.toContain(citation.text);
  } finally {
    await setup.close();
  }
});

test('invalid and dependent CSL fail without the citation fallback or command execution', async () => {
  test.setTimeout(120_000);
  const setup = await fixture();
  const input = {
    json: JSON.stringify([citationRecord]),
    language: 'zh-CN',
    kind: 'citation' as const,
  };
  try {
    await expect(
      setup.runtime.references({ ...input, style: '<invalid/>' }, human),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    const before = setup.commands.length;
    await expect(
      setup.runtime.references(
        {
          ...input,
          style: `<?xml version="1.0"?><style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" class="in-text"><info><title>Dependent</title><id>dependent</id><updated>2024-01-01T00:00:00+00:00</updated><link href="http://127.0.0.1:9/parent.csl" rel="independent&#45;parent"/></info></style>`,
        },
        human,
      ),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
    expect(setup.commands).toHaveLength(before);
  } finally {
    await setup.close();
  }
});

test('unknown command outcomes preserve their workspace and agent scope is checked', async () => {
  let workspace = '';
  const setup = await fixture({
    command: async (input) => {
      workspace = setup.runtime.commandWorkspace(input.workspaceId).directory;
      throw new OperationError('outcomeUnknown', 'unknown bibliography command');
    },
  });
  try {
    await expect(
      setup.runtime.bibliographyConvert(
        { content: JSON.stringify([citationRecord]), from: 'csljson', to: 'bibtex' },
        human,
      ),
    ).rejects.toMatchObject({ code: 'outcomeUnknown' });
    await access(workspace);
    expect(JSON.parse(await readFile(join(workspace, 'owner.json'), 'utf8'))).toMatchObject({
      state: 'unknown',
    });

    const agent: CallContext = {
      ...human,
      role: 'execution',
      principal: { kind: 'agent', id: 'session' },
      projectId: 'project',
      sessionId: 'session',
      runId: 'run',
      instanceId: 'instance',
    };
    await setup.runtime.bibliographyConvert(
      { content: JSON.stringify([citationRecord]), from: 'csljson', to: 'csljson' },
      agent,
    );
    expect(setup.checks).toEqual([
      { projectId: 'project', access: 'read' },
      { projectId: 'project', access: 'read' },
    ]);
    await expect(
      setup.runtime.references(
        {
          json: JSON.stringify([citationRecord]),
          style: numericStyle,
          language: 'zh-CN',
          kind: 'citation',
        },
        { ...agent, targetRead: { targetProjectId: 'other', access: 'read' } },
      ),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
  } finally {
    await setup.close();
  }
});

test('export diagnostics stay within the result byte budget for long keys and many unknown fields', async () => {
  const setup = await fixture();
  try {
    const result = await setup.runtime.bibliographyConvert(
      {
        content: JSON.stringify([
          {
            ...citationRecord,
            id: '键'.repeat(1024),
            ...Object.fromEntries(
              Array.from({ length: 1001 }, (_, index) => [`extra${index}`, 'value']),
            ),
          },
        ]),
        from: 'csljson',
        to: 'bibtex',
      },
      human,
    );
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(1048576);
    expect(Buffer.byteLength(JSON.stringify(result.warnings))).toBeLessThan(66000);
  } finally {
    await setup.close();
  }
});
