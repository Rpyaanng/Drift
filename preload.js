const { contextBridge, ipcRenderer, sharedTexture, webUtils } = require('electron');

const gpuFrameCbs = new Map();
const gpuAllCbs = new Set();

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
  onGpuFrame: (fn, channel) => {
    if (typeof fn !== 'function') {
      if (channel) gpuFrameCbs.delete(channel); else gpuAllCbs.clear();
      return;
    }
    if (channel) gpuFrameCbs.set(channel, fn);
    else gpuAllCbs.add(fn);
  },
  pathOf: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch { return ''; } },       // where a dropped or picked file is on this PC ('' for one pasted from memory)
});

// Offscreen GPU textures (Surf via web.js, shared video via video-host.js, shared mirrored scenes via scene-host.js)
// arrive here frame by frame and are routed by channel ('surf' | 'video' | 'scene') to their target canvas
// (#webGpu, #videoGpu, #sceneGpu) with per-monitor fit ('cover' | 'contain') and optional Span crop rectangles.
if (sharedTexture && sharedTexture.setSharedTextureReceiver) {
  const CHANNELS = { surf: 'webGpu', video: 'videoGpu', scene: 'sceneGpu' };
  const slots = {};
  for (const [ch, id] of Object.entries(CHANNELS)) {
    slots[ch] = {
      id, gc: null, g: null, ro: null,
      cssW: 0, cssH: 0, lastKey: '',
      sx: 0, sy: 0, sw: 0, sh: 0, dx: 0, dy: 0, dw: 0, dh: 0,
      exact: false, empty: false, frames: 0,
    };
  }
  const measureSlot = (s) => {
    if (s.gc && s.gc.isConnected) { s.cssW = s.gc.clientWidth || 1; s.cssH = s.gc.clientHeight || 1; }
  };
  window.addEventListener('resize', () => { for (const s of Object.values(slots)) measureSlot(s); }, { passive: true });

  sharedTexture.setSharedTextureReceiver(async ({ importedSharedTexture: tex }, meta) => {
    try {
      const ch = (meta && typeof meta === 'object' && CHANNELS[meta.channel]) ? meta.channel : 'surf';
      const s = slots[ch];
      const c = s.gc && s.gc.isConnected ? s.gc : document.getElementById(s.id);
      if (!c) {
        if (s.ro) { s.ro.disconnect(); s.ro = null; }
        s.gc = null; s.g = null; s.lastKey = '';
        return;
      }
      const f = tex.getVideoFrame();
      try {
        if (c !== s.gc) {
          if (s.ro) { s.ro.disconnect(); s.ro = null; }
          s.gc = c;
          // Standard GPU-composited 2D context (no desynchronized: true, which uses a low-latency
          // DXGI swapchain on Windows that stalls/stutters with sharedTexture VideoFrames and DOM overlays)
          s.g = c.getContext('2d', { alpha: false });
          s.lastKey = '';
          measureSlot(s);
          if (typeof ResizeObserver === 'function') {
            s.ro = new ResizeObserver((entries) => {
              const r = entries[entries.length - 1]?.contentRect;
              if (r && r.width > 0 && r.height > 0) { s.cssW = r.width; s.cssH = r.height; }
            });
            s.ro.observe(c);
          }
        }
        const dpr = window.devicePixelRatio || 1;
        const cw = Math.max(1, Math.round((s.cssW || c.clientWidth || 1) * dpr));
        const chPx = Math.max(1, Math.round((s.cssH || c.clientHeight || 1) * dpr));
        const fw = f.displayWidth, fh = f.displayHeight;
        const fit = (meta && meta.fit) || c.dataset.fit || 'contain';
        const spanStr = (meta && meta.span) || c.dataset.span || '';
        const crop = meta && meta.crop && typeof meta.crop === 'object' ? meta.crop : null;
        const cropKey = crop ? `${crop.sx},${crop.sy},${crop.sw},${crop.sh}` : (c.dataset.crop || '');
        const key = `${cw}|${chPx}|${fw}|${fh}|${fit}|${spanStr}|${cropKey}`;
        if (key !== s.lastKey) {
          s.lastKey = key;
          if (c.width !== cw || c.height !== chPx) { c.width = cw; c.height = chPx; }
          c.dataset.fw = fw; c.dataset.fh = fh;
          s.empty = false;
          let needFill = false;
          if (spanStr) {
            const p = spanStr.split(',').map(Number);
            if (p.length === 6 && p[2] > 0 && p[3] > 0 && p[4] > 0 && p[5] > 0) {
              const [bx, by, bw, bh, uw, uh] = p;
              const k = fit === 'cover' ? Math.max(uw / fw, uh / fh) : Math.min(uw / fw, uh / fh);
              const vx = (uw - fw * k) / 2, vy = (uh - fh * k) / 2, vw = fw * k, vh = fh * k;
              const ix0 = Math.max(bx, vx), iy0 = Math.max(by, vy);
              const ix1 = Math.min(bx + bw, vx + vw), iy1 = Math.min(by + bh, vy + vh);
              if (ix1 <= ix0 || iy1 <= iy0) {
                s.empty = true; needFill = true;
              } else {
                s.sx = (ix0 - vx) / k; s.sy = (iy0 - vy) / k;
                s.sw = (ix1 - ix0) / k; s.sh = (iy1 - iy0) / k;
                s.dx = Math.round((ix0 - bx) * (cw / bw));
                s.dy = Math.round((iy0 - by) * (chPx / bh));
                s.dw = Math.max(1, Math.round((ix1 - ix0) * (cw / bw)));
                s.dh = Math.max(1, Math.round((iy1 - iy0) * (chPx / bh)));
                needFill = s.dx > 0 || s.dy > 0 || s.dx + s.dw < cw || s.dy + s.dh < chPx;
              }
            }
          } else if (crop || cropKey) {
            const cr = crop || (() => { const a = cropKey.split(',').map(Number); return { sx: a[0] || 0, sy: a[1] || 0, sw: a[2] || fw, sh: a[3] || fh }; })();
            s.sx = cr.sx; s.sy = cr.sy; s.sw = cr.sw; s.sh = cr.sh;
            s.dx = 0; s.dy = 0; s.dw = cw; s.dh = chPx;
          } else if (fit === 'cover') {
            const k = Math.max(cw / fw, chPx / fh);
            s.sw = cw / k; s.sh = chPx / k;
            s.sx = (fw - s.sw) / 2; s.sy = (fh - s.sh) / 2;
            s.dx = 0; s.dy = 0; s.dw = cw; s.dh = chPx;
          } else {
            const k = Math.min(cw / fw, chPx / fh);
            s.sx = 0; s.sy = 0; s.sw = fw; s.sh = fh;
            s.dw = Math.round(fw * k); s.dh = Math.round(fh * k);
            s.dx = Math.round((cw - s.dw) / 2); s.dy = Math.round((chPx - s.dh) / 2);
            needFill = s.dx > 0 || s.dy > 0;
          }
          s.exact = !s.empty && s.sx === 0 && s.sy === 0 && s.sw === fw && s.sh === fh && s.dw === fw && s.dh === fh;
          if (needFill) { s.g.fillStyle = '#000'; s.g.fillRect(0, 0, cw, chPx); }
          s.g.imageSmoothingEnabled = !s.exact;
          if (!s.exact) s.g.imageSmoothingQuality = 'low';
        }
        if (!s.empty) {
          if (s.exact) s.g.drawImage(f, s.dx, s.dy);
          else if (s.sx === 0 && s.sy === 0 && s.sw === fw && s.sh === fh) s.g.drawImage(f, s.dx, s.dy, s.dw, s.dh);
          else s.g.drawImage(f, s.sx, s.sy, s.sw, s.sh, s.dx, s.dy, s.dw, s.dh);
        }
        s.frames++;
        c.dataset.frames = String(s.frames);
        const chCb = gpuFrameCbs.get(ch);
        if (chCb) { try { chCb(fw, fh, ch); } catch { /* ignore */ } }
        if (gpuAllCbs.size) { for (const fn of gpuAllCbs) { try { fn(fw, fh, ch); } catch { /* ignore */ } } }
      } finally { f.close(); }
    } catch { /* a frame that couldn't be drawn: the next one will be */ } finally { tex.release(); }
  });
}
