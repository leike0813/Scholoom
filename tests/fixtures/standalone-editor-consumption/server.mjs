import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createEditorReportService,
  createEditorService,
  encodeReportHeader,
  ReportResources,
} from '@scholoom/editor/node';
import { businessSchemas } from '@scholoom/protocol';
import { compileContract, OperationError } from '@scholoom/protocol/core';
import { diskProject } from './disk-project.mjs';

const directory = resolve(process.argv[2]);
const port = Number(process.argv[3]);
const installationFile = process.argv[4];
const projectPath = join(directory, 'project');
const staticRoot = fileURLToPath(new URL('./dist/', import.meta.url));
await mkdir(projectPath, { recursive: true });
const seeded = {
  'main.qmd':
    '---\ntitle: Evidence\nbibliography: refs.bib\n---\n\n# Initial manuscript\n\nSavedFixture [@sample] and $E=mc^2$.\n\n![Sample](plot.png)\n',
  'main.md': '# Markdown\n\nSavedFixture Markdown text.\n',
  'native.tex': '\\documentclass{article}\n\\begin{document}\n\\input{chapter}\n\\end{document}',
  'chapter.tex': 'SavedFixture multi-file chapter.',
  'native.typ': '#set text(11pt)\n= Native\nSavedFixture Typst.\n',
  'refs.bib': '@article{sample,title={{Evidence Source}},author={Lopez, Ana},year={2026}}\n',
  'plain.html':
    '<h1>StaticFixture</h1><script>document.body.textContent="unexpected script"</script>',
  'plot.png': Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jHfd+AAAAAElFTkSuQmCC',
    'base64',
  ),
};
for (const [name, value] of Object.entries(seeded))
  await writeFile(join(projectPath, name), value, { flag: 'wx' }).catch((error) => {
    if (error.code !== 'EEXIST') throw error;
  });
const project = await diskProject(
  projectPath,
  (path) => path !== 'main.md' || !existsSync(join(directory, 'revoke-source')),
);
const { projectId, documents, resources } = project;
const editor = createEditorService({
  directory: join(directory, 'editor'),
  documents,
  principalId: 'writer',
});
const report = await createEditorReportService({
  projectId,
  resources,
  ...(installationFile ? { installationFile } : {}),
  original: (entry) => project.original(entry),
});
const reportResources = new ReportResources(resources);
const connection = report.connect('writer');
const connectionStatus = { dataDirectory: projectId, instanceId: randomUUID() };
const locator = (path) => ({ source: 'project', projectId, path });
const describe = async (input) => {
  if (input.source === 'render') return editor.describeOutput(input);
  const value = await resources.describe(input);
  if (value.format === 'html' && (await reportResources.isReport(value)))
    return { ...value, report: true };
  return value;
};
const reportScript = `(() => {
  const filter = document.getElementById('filter');
  const note = document.getElementById('note');
  const row = document.getElementById('row');
  const draftState = document.getElementById('draft-state');
  function render() {
    if (row.textContent.toLowerCase().includes(filter.value.toLowerCase()))
      row.removeAttribute('hidden');
    else row.setAttribute('hidden', '');
    draftState.textContent = note.value;
  }
  function update() {
    render();
    scholoomReport.postMessage({type:'state',browse:{filter:filter.value},draft:{note:note.value},dirty:!!note.value});
  }
  filter.addEventListener('input', update);
  note.addEventListener('input', update);
  document.getElementById('choose').addEventListener('click', () => {
    note.value = 'Selected source';
    update();
    scholoomReport.postMessage({type:'select',objectIds:['source'],request:note.value});
  });
  scholoomReport.addEventListener('message', ({data:message}) => {
    if(message.type==='restore'){
      filter.value=message.browse?.filter??'';
      note.value=message.draft?.note??'';
      render();
    }
    if(message.type==='queued') document.getElementById('selection').textContent = 'Selection accepted';
  });
  render();
})();`;
await writeFile(join(projectPath, 'report.js'), reportScript, { flag: 'wx' }).catch((error) => {
  if (error.code !== 'EEXIST') throw error;
});
const script = await resources.describe(locator('report.js'));
const source = await resources.describe(locator('main.md'));
const makeReport = (version) =>
  encodeReportHeader({
    version: 1,
    resources: [
      { ref: script.ref, basis: script.basis, path: 'report.js', mediaType: 'text/javascript' },
    ],
    sources: [{ ref: source.ref, basis: source.basis }],
    objects: [
      { objectId: 'source', name: 'Source', semantics: 'Selected row', sourceIndexes: [0] },
    ],
  }) +
  `<!doctype html><html><body><h1>Report ${version}</h1><label>Filter <input id="filter"></label><p id="row">Source row</p><button id="choose">Choose source</button><label>Note <textarea id="note"></textarea></label><output id="draft-state"></output><output id="selection"></output><script src="./report.js"></script></body></html>`;
await writeFile(join(projectPath, 'report.html'), makeReport('R1'), { flag: 'wx' }).catch(
  (error) => {
    if (error.code !== 'EEXIST') throw error;
  },
);
const handlers = {
  'resources.describe': ({ locator }) => describe(locator),
  'resources.read': (input) =>
    input.ref.source === 'render' ? editor.readOutput(input) : resources.read(input),
  'resources.save': (input) => resources.save(input),
  'files.resource': (input) => project.image(input),
  'files.watch': async ({ projectId }) => {
    await documents.check(projectId, 'read');
    return { watchId: randomUUID() };
  },
  'files.unwatch': async () => ({ ok: true }),
  'files.transferStatus': (input) => project.transferStatus(input),
};
const call = async ([method, input]) => {
  if (typeof method !== 'string' || !Object.hasOwn(businessSchemas, method))
    throw new OperationError('invalidRequest', '未知操作。');
  const contract = compileContract(businessSchemas[method]);
  if (!contract.params(input)) throw new OperationError('invalidRequest', '请求不完整。');
  const result = await (Object.hasOwn(handlers, method)
    ? handlers[method](input)
    : method.startsWith('editor.')
      ? editor.call(method, input)
      : connection.call(method, input));
  if (!contract.result(result)) throw new OperationError('outcomeUnknown', '结果不完整。');
  return result;
};
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
};
const server = createServer((request, response) => {
  const origin = `http://127.0.0.1:${port}`;
  const pathname = new URL(request.url, origin).pathname;
  void (async () => {
    if (pathname === '/operation') {
      if (
        request.method !== 'POST' ||
        request.headers.origin !== origin ||
        request.headers['content-type'] !== 'application/json'
      ) {
        response.writeHead(403).end();
        return;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 1048576) {
          response.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const args = JSON.parse(Buffer.concat(chunks).toString());
      if (!Array.isArray(args) || args.length !== 2)
        throw new OperationError('invalidRequest', '请求结构无效。');
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ result: await call(args) }));
      return;
    }
    if (request.method !== 'GET') {
      response.writeHead(405).end();
      return;
    }
    if (pathname === '/connection') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(connectionStatus));
      return;
    }
    const file = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
    const path = resolve(staticRoot, file);
    if (!path.startsWith(resolve(staticRoot) + sep)) {
      response.writeHead(403).end();
      return;
    }
    const bytes = await readFile(path);
    response.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream');
    response.end(bytes);
  })().catch((error) => {
    if (pathname !== '/operation') {
      response.writeHead(404).end();
      return;
    }
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({ error: { code: error.code ?? 'unavailable', message: error.message } }),
    );
  });
});
server.listen(port, '127.0.0.1', () => console.log(`Ready at 127.0.0.1:${port}`));
const stop = async () => {
  server.close();
  connection.close();
  await Promise.all([editor.close(), report.close()]);
};
process.once(
  'SIGTERM',
  () =>
    void stop().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    }),
);
