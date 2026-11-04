import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { KernelApplication } from '../../apps/kernel/dist/application.js';
import {
  literatureAnalysisResponse,
  literatureAnalysisSource,
  literatureScoringResponse,
} from '../fixtures/literature-analysis-model.js';
import { createModelServer, type ModelServer } from '../model-server.js';

for (const mode of ['score-only', 'full', 'unmapped', 'repair'] as const)
  test(`source-registered ${mode} analysis uses the real Python runtime and saves verified project artifacts`, async () => {
    const python = process.env.SCHOOLOOM_LITERATURE_PYTHON;
    test.skip(!python, 'Set SCHOOLOOM_LITERATURE_PYTHON to a prepared validation interpreter.');
    test.setTimeout(120000);
    const full = mode === 'full' || mode === 'unmapped';
    const root = await mkdtemp(join(tmpdir(), 'scholoom-literature-product-'));
    let model: ModelServer;
    let invalid = mode === 'repair';
    model = await createModelServer({
      respond: (input) => {
        const response = full
          ? literatureAnalysisResponse(model)(input)
          : literatureScoringResponse(model)(input);
        if (invalid && response && typeof response === 'object' && 'tool' in response)
          return { tool: { name: 'submit_literature_analysis', input: { payload: '{}' } } };
        return response;
      },
    });
    const app = new KernelApplication(join(root, 'profile'), {
      modelEndpoint: model.url,
      environment: { MINIMAX_CN_API_KEY: 'synthetic' },
      ...(python ? { literaturePython: python } : {}),
    });
    try {
      await app.initialize();
      const project = await app.call('project.create', {
        path: join(root, 'project'),
        trust: 'trusted',
      });
      await app.call('files.mkdir', {
        projectId: project.id,
        path: 'analysis',
        operationId: randomUUID(),
      });
      await app.call('files.save', {
        projectId: project.id,
        path: 'paper.txt',
        content: full
          ? mode === 'unmapped'
            ? literatureAnalysisSource.replace('work [1]', 'work [999]')
            : literatureAnalysisSource
          : '# Synthetic paper\nWe describe a method without empirical evaluation.\n',
      });
      const source = await app.call('resources.describe', {
        locator: { source: 'project', projectId: project.id, path: 'paper.txt' },
      });
      const session = await app.call('session.create', { projectId: project.id });
      const scope = { projectId: project.id, sessionId: session.id };
      const product = app.connectProduct();
      try {
        const input = {
          ...scope,
          invocationId: randomUUID(),
          instructionId: randomUUID(),
          graphId: 'scholoom.literature-analysis',
          version: '1',
          config: { outputDirectory: 'analysis', scoreOnly: !full, language: 'en-US' },
          materials: [{ ref: source.ref, basis: source.basis }],
          text: 'Score this synthetic paper and save the actual result.',
        };
        await product.call('research.requestGraph', input);
        if (mode === 'repair') {
          await expect
            .poll(async () => (await app.call('workbench.snapshot', scope)).run?.state, {
              timeout: 60000,
            })
            .toBe('waiting');
          const before = await app.call('workbench.snapshot', scope);
          const callsBefore = model.requests.length;
          expect(before.run?.graph?.wait?.nodeKey).toBe('repair');
          await app.call('research.graphCalls', { ...scope, invocationId: input.invocationId });
          expect(model.requests.length).toBe(callsBefore);
          invalid = false;
          await app.call('session.send', {
            ...scope,
            instructionId: randomUUID(),
            text: '继续核查：按源表单补齐评分字段后重新提交。',
            materials: [],
          });
        }
        await expect
          .poll(
            async () => {
              const snapshot = await app.call('workbench.snapshot', scope);
              if (snapshot.run?.state === 'waiting' || snapshot.run?.state === 'failed')
                throw new Error(JSON.stringify(snapshot.run));
              return snapshot.run?.state;
            },
            { timeout: 90000 },
          )
          .toBe('completed');
        const score = JSON.parse(
          await readFile(join(project.path, 'analysis/literature_score.json'), 'utf8'),
        );
        expect(score.schema).toBe('literature_score.v1');
        expect(score.overall_score).toBe(0);
        const calls = await app.call('research.graphCalls', {
          ...scope,
          invocationId: input.invocationId,
        });
        const result = calls.calls[0]?.executions[0];
        assert(result);
        expect(result.check.delivery).toBe('usable');
        expect(
          result.run.graphProgress?.evidence.roleResults?.map((item) => item.role).sort(),
        ).toEqual(
          full
            ? [
                'citation-report',
                'citations',
                'digest',
                'matching',
                'process',
                'references',
                'score',
              ]
            : ['process', 'score'],
        );
        if (full) {
          expect(await readFile(join(project.path, 'analysis/digest.md'), 'utf8')).toContain(
            'Synthetic',
          );
          expect(
            JSON.parse(await readFile(join(project.path, 'analysis/references.json'), 'utf8'))
              .references,
          ).toHaveLength(1);
          if (mode === 'unmapped')
            expect(
              JSON.parse(
                await readFile(join(project.path, 'analysis/citation_analysis.json'), 'utf8'),
              ).items,
            ).toEqual([]);
        }
        expect(model.requests.length).toBeGreaterThan(0);
        expect(
          model.requests.some((item) => JSON.stringify(item.messages).includes(input.text)),
        ).toBe(true);
        const tools = (model.requests[0]?.tools ?? []) as { name: string }[];
        expect(tools.map((item) => item.name)).not.toContain('write_file');
      } finally {
        product.close();
      }
    } finally {
      await app.close();
      await model.close();
    }
  });
