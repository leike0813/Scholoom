const { app, BrowserWindow, ipcMain } = require('electron');
const { join } = require('node:path');

const prefix = '--scholoom-library-url=';
const argument = process.argv.find((value) => value.startsWith(prefix));
let page;
try {
  page = new URL(argument ? argument.slice(prefix.length) : '');
  if (page.protocol !== 'http:' || page.hostname !== '127.0.0.1') throw new Error('Not loopback.');
} catch {
  app.exit(1);
}

const allowed = new Set([
  'library.status',
  'library.list',
  'library.get',
  'library.batch',
  'library.attachments',
  'library.readAttachment',
  'library.ingest',
  'library.update',
  'library.importFiles',
]);
if (process.env.SCHOOLOOM_LIBRARY_EDITOR_INTEGRATION === '1') {
  for (const method of [
    'library.record',
    'library.attachment',
    'resources.describe',
    'resources.read',
    'resources.save',
    'files.resource',
    'files.save',
    'files.transferStatus',
    'files.watch',
    'files.unwatch',
    'editor.acquireTypstPackage',
    'editor.bibliographyConvert',
    'editor.references',
    'editor.tools',
    'editor.convert',
    'editor.render',
    'editor.job',
    'editor.cancel',
    'editor.output',
    'editor.export',
  ])
    allowed.add(method);
}
let view;
const fromFixture = (event) =>
  (() => {
    if (!view || event.sender !== view.webContents || !event.senderFrame) return false;
    try {
      return new URL(event.senderFrame.url).origin === page.origin;
    } catch {
      return false;
    }
  })();

app.whenReady().then(async () => {
  view = new BrowserWindow({
    width: 1200,
    height: 820,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: [`--scholoom-library-origin=${page.origin}`],
    },
  });
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  view.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== page.origin) event.preventDefault();
  });
  await view.loadURL(page.href);
});

ipcMain.handle('scholoom-library:call', async (event, method, input) => {
  if (!fromFixture(event) || !allowed.has(method))
    return { error: { code: 'permissionDenied', message: '未允许的 IPC 调用。' } };
  try {
    const response = await fetch(`${page.origin}/operation`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([method, input]),
    });
    const value = await response.json();
    return 'error' in value ? { error: value.error } : { result: value.result };
  } catch (error) {
    return {
      error: {
        code: 'unavailable',
        message: error instanceof Error ? error.message : 'IPC 请求失败。',
      },
    };
  }
});

app.on('window-all-closed', () => app.quit());
