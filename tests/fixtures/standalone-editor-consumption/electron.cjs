const { app, BrowserWindow } = require('electron');

app.setPath('userData', process.argv[3]);
app.whenReady().then(() => {
  const url = new URL(process.argv[2]);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') {
    app.quit();
    return;
  }
  const view = new BrowserWindow({
    width: 1120,
    height: 820,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  return view.loadURL(url.href);
});
app.on('window-all-closed', () => app.quit());
