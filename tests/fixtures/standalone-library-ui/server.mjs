import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHost } from './host.mjs';

const directory = resolve(process.argv[2]);
const port = Number(process.argv[3] ?? 6395);
const controlSecret = process.env.SCHOOLOOM_LIBRARY_FIXTURE_CONTROL;
assert(controlSecret && controlSecret.length >= 32, 'The runner must provide a control secret.');
const origin = `http://127.0.0.1:${port}`;
const staticRoot = fileURLToPath(new URL('./dist/', import.meta.url));
await mkdir(directory, { recursive: true });
const integration = process.env.SCHOOLOOM_LIBRARY_EDITOR_INTEGRATION === '1';
const host = integration
  ? await (await import('./integration-host.mjs')).createIntegrationHost({
      profile: join(directory, 'profile'),
      sampleDirectory: join(directory, 'sample-files'),
      projectDirectory: join(directory, 'project'),
    })
  : await createHost({
      profile: join(directory, 'profile'),
      sampleDirectory: join(directory, 'sample-files'),
    });

function inside(root, path) {
  const part = relative(root, path);
  return part === '' || (!part.startsWith(`..${sep}`) && part !== '..');
}

function json(response, status, value) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

async function body(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', origin);
    if (url.pathname === '/ready')
      return json(response, 200, {
        libraryId: host.libraryId,
        ...(host.projectId ? { projectId: host.projectId } : {}),
      });
    if (url.pathname === '/operation' && request.method === 'POST') {
      const [method, input] = await body(request);
      return json(response, 200, { result: await host.call(method, input) });
    }
    if (url.pathname === '/events') {
      response.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      response.write('retry: 500\n\n');
      const listener = () => response.write('data: changed\n\n');
      const unsubscribe = host.subscribe(listener);
      request.on('close', unsubscribe);
      return;
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = resolve(join(staticRoot, path));
    if (!inside(staticRoot, file)) return json(response, 403, { error: 'forbidden' });
    const content = await readFile(file).catch(() => undefined);
    if (!content) return json(response, 404, { error: 'not found' });
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
    };
    response.writeHead(200, {
      'content-type': types[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    response.end(content);
  } catch (error) {
    json(response, 200, {
      error: {
        code: error?.code ?? 'unavailable',
        message: error instanceof Error ? error.message : '请求失败。',
      },
    });
  }
});

server.listen(port, '127.0.0.1', () => console.log(`listening ${origin}`));

// The control surface is runner-only: the secret never reaches the renderer bundle.
const control = createServer(async (request, response) => {
  if (request.headers.authorization !== `Bearer ${controlSecret}`) {
    return json(response, 403, { error: 'forbidden' });
  }
  try {
    const { action, input } = await body(request);
    return json(response, 200, await host.control(action, input));
  } catch (error) {
    json(response, 200, {
      error: {
        code: error?.code ?? 'unavailable',
        message: error instanceof Error ? error.message : '控制失败。',
      },
    });
  }
});
const controlPort = Number(process.env.SCHOOLOOM_LIBRARY_FIXTURE_CONTROL_PORT ?? 0);
control.listen(controlPort, '127.0.0.1', () => {
  const address = control.address();
  if (typeof address === 'object' && address) process.stdout.write(`control ${address.port}\n`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    server.close();
    control.close();
    await host.close();
    process.exit(0);
  });
}
