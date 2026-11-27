// Minimal Electron host for the fixture. It loads the same loopback production page
// as the browser project and keeps the renderer isolated from Node.
const { app, BrowserWindow } = require('electron');

const prefix = '--scholoom-shell-url=';
const argument = process.argv.find((value) => value.startsWith(prefix));
let page;
try {
  page = new URL(argument ? argument.slice(prefix.length) : '');
  if (page.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(page.hostname))
    throw new Error('The fixture page must be a loopback HTTP URL.');
} catch {
  app.exit(1);
}

app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({
      width: 1200,
      height: 800,
      useContentSize: true,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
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
