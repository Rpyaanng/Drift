const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sceneHost', {
  onState: (fn) => ipcRenderer.on('sstate', (_e, s) => fn(s)),
  onLevels: (fn) => ipcRenderer.on('slevels', (_e, l) => fn(l)),
  readWallpaper: (file) => ipcRenderer.invoke('wallpaper-read', file),
});
