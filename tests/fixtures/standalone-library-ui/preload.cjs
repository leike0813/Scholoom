const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('scholoomLibraryFixture', {
  transport: 'electron',
  call: (method, input) => ipcRenderer.invoke('scholoom-library:call', method, input),
});
