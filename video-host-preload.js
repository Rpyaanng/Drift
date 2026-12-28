const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('videoHost', {
  onState: (fn) => ipcRenderer.on('vstate', (_e, s) => fn(s)),
  send: (msg) => ipcRenderer.send('vcmd', msg),
});
