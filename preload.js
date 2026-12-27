const { contextBridge, ipcRenderer, sharedTexture, webUtils } = require('electron');

let gpuFrameCb = null;

contextBridge.exposeInMainWorld('drift', {
  init: () => ipcRenderer.invoke('init'),
  activity: () => ipcRenderer.invoke('activity'),
  patch: (p) => ipcRenderer.send('patch', p),
  cmd: (c) => ipcRenderer.send('cmd', c),
  levels: (l) => ipcRenderer.send('levels', l),
  now: (n) => ipcRenderer.send('now', n),
  listDir: (d, kind) => ipcRenderer.invoke('list-dir', d, kind),
  searchLib: (kind, root, q) => ipcRenderer.invoke('search-lib', kind, root, q),
  readFile: (p) => ipcRenderer.invoke('read-file', p),
  songTags: (p, big) => ipcRenderer.invoke('song-tags', p, !!big),
  artistBio: (artist) => ipcRenderer.invoke('artist-bio', artist),       // who sings it, from Wikipedia (main.js artistBio): { name, desc, about, url, pic, band, bandUrl } or null
  artistShows: (artist) => ipcRenderer.invoke('artist-shows', artist),       // their coming concerts from Ticketmaster (main.js artistShows)
  songStats: (title, artist) => ipcRenderer.invoke('song-stats', title, artist),       // the song's numbers from Deezer, or null (main.js deezerStats)
  songAbout: (title, artist) => ipcRenderer.invoke('song-about', title, artist),       // a sentence or two on the song from Wikipedia, '' for none (main.js songAbout)
  songLyrics: (title, artist, dur) => ipcRenderer.invoke('song-lyrics', title, artist, dur),       // its words from LRCLIB, timed when it can be: { kind, lines } or null (main.js findLyrics)
  gameInfo: (name, proc) => ipcRenderer.invoke('game-info', name, proc),       // active video game background, cover & summary from Steam / Wikipedia (main.js gameInfo)
  appArt: () => ipcRenderer.invoke('app-art'),       // { key, url }: the cover of what another app plays, a data: URL or '' (main.js appNowWatch)       // { title, artist, album, art: data: URL or '' } (tags.js)
  subCues: () => ipcRenderer.invoke('sub-cues'),
  subSearch: (q) => ipcRenderer.invoke('sub-search', q),
  subDownload: (item) => ipcRenderer.invoke('sub-download', item),
  on: (channel, fn) => {
    if (['state', 'levels', 'now', 'cmd', 'chat'].includes(channel)) ipcRenderer.on(channel, (_e, data) => fn(data));
  },
  chat: (op, ...args) => ipcRenderer.invoke('chat', op, ...args),       // chat.js, through main.js (see CHAT_OPS there)
  notes: () => ipcRenderer.invoke('notes'),       // What's new: { current, seen, list: [{ version, text }] }, newest first (renderer/whats-new/)
  pickWallpaper: () => ipcRenderer.invoke('wallpaper-pick'),
  setWallpaperFile: (p) => ipcRenderer.invoke('wallpaper-set-file', p),
  addWallpaperFiles: (paths) => ipcRenderer.invoke('wallpaper-add-files', paths),
  setWallpaperData: (bytes, ext) => ipcRenderer.invoke('wallpaper-set-data', bytes, ext),
  readWallpaper: (file) => ipcRenderer.invoke('wallpaper-read', file),
  exportWallpaper: (bytes) => ipcRenderer.invoke('wallpaper-export', bytes),
  exportLoop: (loop, name) => ipcRenderer.invoke('loop-export', loop, name),
  importLoop: () => ipcRenderer.invoke('loop-import'),
  shaderOverlaySources: () => ipcRenderer.invoke('shader-overlay-sources'),
  shaderOverlayStart: (id, fps) => ipcRenderer.invoke('shader-overlay-start', id, fps),
  shaderOverlayStop: () => ipcRenderer.invoke('shader-overlay-stop'),
  shaderOverlayFps: (fps) => ipcRenderer.invoke('shader-overlay-fps', fps),
  shaderOverlaySnap: () => ipcRenderer.invoke('shader-overlay-snap'),
  gameShaderOverlay: (on) => ipcRenderer.send('game-shader-overlay', !!on),
  onGameShaderOverlay: (fn) => { if (typeof fn === 'function') ipcRenderer.on('game-shader-overlay-live', (_e, on) => fn(!!on)); },
  onGpuFrame: (fn) => { gpuFrameCb = typeof fn === 'function' ? fn : null; },
  pathOf: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch { return ''; } },       // where a dropped or picked file is on this PC ('' for one pasted from memory)
});

// A Surf page drawn offscreen (web.js, "Draw Surf on the graphics card") arrives here frame by frame as a texture on the graphics
// card. It is drawn into the page's canvas (#webGpu, made by app.js while this window shows the page), whole, with bars beside it if
// this monitor's shape differs. The frame's size goes on the canvas (data-fw, data-fh) so app.js can tell where on the page the mouse is.
if (sharedTexture && sharedTexture.setSharedTextureReceiver) {
  let g = null, gc = null, ro = null;
  let cssW = 0, cssH = 0, lastCw = 0, lastCh = 0, lastFw = 0, lastFh = 0;
  let dx = 0, dy = 0, dw = 0, dh = 0, exact = false;
  const measure = () => { if (gc && gc.isConnected) { cssW = gc.clientWidth || 1; cssH = gc.clientHeight || 1; } };
  window.addEventListener('resize', measure, { passive: true });
  sharedTexture.setSharedTextureReceiver(async ({ importedSharedTexture: tex }) => {
    try {
      const c = gc && gc.isConnected ? gc : document.getElementById('webGpu');
      if (!c) {
        if (ro) { ro.disconnect(); ro = null; }
        gc = null; g = null;
        return;
      }
      const f = tex.getVideoFrame();
      try {
        if (c !== gc) {
          if (ro) { ro.disconnect(); ro = null; }
          gc = c;
          // Standard GPU-composited 2D context (no desynchronized: true, which uses a low-latency
          // DXGI swapchain on Windows that stalls/stutters with sharedTexture VideoFrames and DOM overlays)
          g = c.getContext('2d', { alpha: false });
          lastCw = lastCh = lastFw = lastFh = 0;
          measure();
          if (typeof ResizeObserver === 'function') {
            ro = new ResizeObserver((entries) => {
              const r = entries[entries.length - 1]?.contentRect;
              if (r && r.width > 0 && r.height > 0) { cssW = r.width; cssH = r.height; }
            });
            ro.observe(c);
          }
        }
        const dpr = window.devicePixelRatio || 1;
        const cw = Math.max(1, Math.round((cssW || c.clientWidth || 1) * dpr));
        const ch = Math.max(1, Math.round((cssH || c.clientHeight || 1) * dpr));
        const fw = f.displayWidth, fh = f.displayHeight;
        if (cw !== lastCw || ch !== lastCh || fw !== lastFw || fh !== lastFh) {
          lastCw = cw; lastCh = ch; lastFw = fw; lastFh = fh;
          if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
          c.dataset.fw = fw; c.dataset.fh = fh;
          const k = Math.min(cw / fw, ch / fh);
          dw = Math.round(fw * k); dh = Math.round(fh * k);
          dx = Math.round((cw - dw) / 2); dy = Math.round((ch - dh) / 2);
          exact = dw === fw && dh === fh;
          if (dx > 0 || dy > 0) { g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch); }
          g.imageSmoothingEnabled = !exact;
          if (!exact) g.imageSmoothingQuality = 'low';
        }
        if (exact) g.drawImage(f, dx, dy);
        else g.drawImage(f, dx, dy, dw, dh);
        if (gpuFrameCb) { try { gpuFrameCb(fw, fh); } catch { /* ignore */ } }
      } finally { f.close(); }
    } catch { /* a frame that couldn't be drawn: the next one will be */ } finally { tex.release(); }
  });
}
