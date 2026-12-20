// Preload for the Capture-Through-Shader overlay window (renderer/shader-overlay.js).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shaderOverlay', {
  on: (fn) => ipcRenderer.on('shader-overlay', (_e, m) => fn(m)),
  status: (m) => ipcRenderer.send('shader-overlay-status', m),
});
