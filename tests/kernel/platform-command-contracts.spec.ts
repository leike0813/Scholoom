import { expect, test } from '@playwright/test';
import { compileContract } from '../../packages/protocol/dist/core.js';
import { editorOperations, editorPlatformOperations } from '../../packages/protocol/dist/editor.js';
import { businessSchemas } from '../../packages/protocol/dist/operations.js';
import {
  platformCommandOperations,
  platformProgramOperations,
} from '../../packages/protocol/dist/platform.js';
import {
  programsInternalOperations,
  programsOperations,
} from '../../packages/protocol/dist/programs.js';

test('PDF engines are optional for existing clients and persisted render receipts', () => {
  const render = compileContract(editorOperations['editor.render']);
  const request = { projectId: 'project', path: 'paper.qmd', operationId: 'render', format: 'pdf' };
  expect(render.params(request)).toBe(true);
  for (const pdfEngine of ['latex', 'typst'])
    expect(render.params({ ...request, pdfEngine })).toBe(true);
  expect(render.params({ ...request, pdfEngine: 'quarto' })).toBe(false);
  const output = {
    id: 'pdf',
    jobId: 'render',
    name: 'paper.pdf',
    format: 'pdf',
    byteLength: 42,
    createdAt: '',
  };
  expect(
    render.result({
      id: 'render',
      projectId: 'project',
      path: 'paper.qmd',
      format: 'pdf',
      state: 'completed',
      basis: 'basis',
      createdAt: '',
      updatedAt: '',
      diagnostics: [],
      dependencies: [],
      log: '',
      output,
      lastSuccess: output,
    }),
  ).toBe(true);
});

test('RIS writer is internal and accepts only a workspace and bounded JSON', () => {
  const params = compileContract(editorPlatformOperations['platform.editorRisWriter']).params;
  const valid = { workspaceId: 'workspace', json: '[]' };
  expect(params(valid)).toBe(true);
  expect(Object.hasOwn(businessSchemas, 'platform.editorRisWriter')).toBe(false);
  for (const extra of [
    { args: [] },
    { entry: 'caller.js' },
    { executable: 'node' },
    { env: {} },
    { cwd: '.' },
    { URL: 'https://example.invalid' },
    { plugin: 'ris' },
    { spec: 'old' },
    { timeoutMs: 1 },
  ])
    expect(params({ ...valid, ...extra })).toBe(false);
  expect(params({ ...valid, json: 'x'.repeat(262145) })).toBe(false);
});

test('platform command contracts require resolved identities and bounded execution data', () => {
  const validate = compileContract(platformCommandOperations['platform.command']);
  const valid = {
    workspaceId: 'workspace',
    executableId: 'quarto',
    args: ['--version'],
    timeoutMs: 1000,
  };

  expect(validate.params(valid)).toBe(true);
  expect(validate.params({ ...valid, args: Array.from({ length: 128 }, () => '') })).toBe(true);
  for (const invalid of [
    { ...valid, cwd: '/tmp' },
    { ...valid, nativePath: '/usr/bin/quarto' },
    { ...valid, executable: '/usr/bin/quarto' },
    { ...valid, entry: '/caller/script.js' },
    { ...valid, fixedArgs: ['/caller/script.js'] },
    { ...valid, ownerModuleId: 'editor' },
    { ...valid, workDomain: { kind: 'project', projectId: 'project' } },
    { ...valid, principal: { kind: 'agent', id: 'agent' } },
    { ...valid, timeoutMs: -1 },
    { ...valid, timeoutMs: 180001 },
    { workspaceId: 'workspace', args: [], timeoutMs: 1000 },
    { ...valid, args: Array.from({ length: 129 }, () => '') },
    { ...valid, args: ['x'.repeat(4097)] },
  ]) {
    expect(validate.params(invalid)).toBe(false);
  }

  expect(validate.result({ code: 0, stdout: '', stderr: '' })).toBe(true);
  expect(
    validate.result({
      code: 0,
      stdout: 'x'.repeat(1048576),
      stderr: 'x'.repeat(65536),
    }),
  ).toBe(true);
  for (const invalid of [
    { code: -1, stdout: '', stderr: '' },
    { code: 0, stdout: 'x'.repeat(1048577), stderr: '' },
    { code: 0, stdout: '', stderr: 'x'.repeat(65537) },
  ]) {
    expect(validate.result(invalid)).toBe(false);
  }
});

test('program contracts bound data and refuse caller-supplied execution authority', () => {
  const start = compileContract(programsOperations['programs.start']).params;
  const valid = {
    projectId: 'project',
    operationId: 'operation',
    environmentId: 'node',
    entry: { ref: { source: 'project', projectId: 'project', fileId: 'code' }, basis: 'basis' },
  };
  expect(start(valid)).toBe(true);
  for (const invalid of [
    { ...valid, principal: { kind: 'human', id: 'local' } },
    { ...valid, nativePath: '/usr/bin/node' },
    { ...valid, backgroundOwner: { kind: 'human', id: 'local' } },
    { ...valid, args: ['x'.repeat(4097)] },
    { ...valid, timeoutMs: -1 },
    { ...valid, entry: { ...valid.entry, basis: '' } },
  ])
    expect(start(invalid)).toBe(false);
  const platform = compileContract(platformProgramOperations['platform.programStart']).params;
  const command = { workspaceId: 'workspace', executableId: 'node', args: [], timeoutMs: null };
  expect(platform(command)).toBe(true);
  for (const authority of [
    { executable: '/usr/bin/node' },
    { entry: '/caller/script.js' },
    { fixedArgs: ['/caller/script.js'] },
  ])
    expect(platform({ ...command, ...authority })).toBe(false);
  const event = compileContract(programsInternalOperations['programs.commandEvent']).params;
  const observed = {
    programRunId: 'run',
    hostInstanceId: 'host',
    commandInstanceId: 'command',
    seq: 0,
    event: { kind: 'output', stream: 'stdout', text: 'progress' },
  };
  expect(event(observed)).toBe(true);
  for (const change of [
    { kind: 'output', stream: 'stdin', text: '' },
    { kind: 'output', stream: 'stdout', text: 'x'.repeat(16385) },
    { kind: 'stopped', code: 0 },
  ])
    expect(event({ ...observed, event: change })).toBe(false);
});
