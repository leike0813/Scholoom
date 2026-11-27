// Minimal Electron host for the embeddable panel fixture. It opens one loopback page
// and keeps the renderer isolated from Node and from the kernel connection.
const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');

const prefix = '--scholoom-agent-url=';
const argument = process.argv.find((value) => value.startsWith(prefix));
const target = argument ? argument.slice(prefix.length) : process.argv[2];
let page;
try {
  page = new URL(target);
  if (page.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(page.hostname))
    throw new Error('The fixture page must be a loopback HTTP URL.');
} catch {
  app.exit(1);
}

app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({
      width: 1100,
      height: 820,
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        additionalArguments: [`--scholoom-agent-origin=${page.origin}`],
      },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event, url) => {
      if (new URL(url).origin !== page.origin) event.preventDefault();
    });
    await window.loadURL(page.href);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });

app.on('window-all-closed', () => app.quit());
