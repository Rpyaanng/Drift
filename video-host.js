// Offscreen single-decoder video host: decodes one hardware <video> element and fans
// zero-copy GPU SharedTexture frames out to every visible monitor window (#videoGpu).
const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');

module.exports = function createVideoHost(hooks) {
  const { sharedTexture } = hooks;
  let win = null, ready = false, active = false;
  let out = null, next = null;
  let lastState = null, lastFps = 0, curW = 0, curH = 0;
  let meta = { w: 0, h: 0, dur: 0 };
  let failed = false;

  const live = () => !!(win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed());

  function releasePending() {
    if (next) { try { next.release(); } catch {} next = null; }
  }

  function targetSize(vw, vh) {
    const cap = hooks.maxSize();
    const mw = Math.max(320, Math.min(3840, Math.round(cap.width || 1920)));
    const mh = Math.max(180, Math.min(2160, Math.round(cap.height || 1080)));
    if (!(vw > 0 && vh > 0)) return { w: mw, h: mh };
    const k = Math.min(1, mw / vw, mh / vh);
    return {
      w: Math.max(2, Math.round((vw * k) / 2) * 2),
      h: Math.max(2, Math.round((vh * k) / 2) * 2),
    };
  }

  function resizeTo(vw, vh, force = false) {
    if (!live()) return;
    const { w, h } = targetSize(vw, vh);
    if (!force && w === curW && h === curH) return;
    curW = w; curH = h;
    try { win.setContentSize(w, h); } catch {}
  }

  function hand(tex) {
    const to = active ? hooks.targets().filter((wc) => wc && !wc.isDestroyed()) : [];
    if (!to.length) { tex.release(); return; }
    let imp;
    try {
      imp = sharedTexture.importSharedTexture({
        textureInfo: tex.textureInfo,
        allReferencesReleased: () => tex.release(),
      });
    } catch {
      tex.release();
      failed = true;
      destroy();
      if (hooks.onFail) hooks.onFail();
      return;
    }
    const mine = out = Promise.all(
      to.map((wc) => sharedTexture.sendSharedTexture(
        { frame: wc.mainFrame, importedSharedTexture: imp },
        { channel: 'video' }
      ).catch(() => {}))
    ).then(() => {
      imp.release();
      if (out !== mine) return;
      out = null;
      const n = next; next = null;
      if (n) hand(n);
    });
  }

  function onVcmd(e, msg) {
    if (!live() || e.sender !== win.webContents || !msg || typeof msg !== 'object') return;
    if (msg.type === 'v-meta') {
      meta = { w: +msg.w || 0, h: +msg.h || 0, dur: +msg.dur || 0 };
      resizeTo(meta.w, meta.h);
      if (hooks.onMeta) hooks.onMeta(meta);
      return;
    }
    if (hooks.onCmd) hooks.onCmd(msg);
  }
  ipcMain.on('vcmd', onVcmd);

  function ensureWindow() {
    if (live()) return true;
    if (failed || !sharedTexture || !sharedTexture.importSharedTexture || !sharedTexture.sendSharedTexture) {
      failed = true;
      return false;
    }
    const { w, h } = targetSize(meta.w, meta.h);
    curW = w; curH = h; ready = false;
    try {
      win = new BrowserWindow({
        width: w, height: h, useContentSize: true,
        show: false, frame: false, skipTaskbar: true, backgroundColor: '#000000',
        webPreferences: {
          offscreen: { useSharedTexture: true, deviceScaleFactor: 1 },
          backgroundThrottling: false,
          preload: path.join(__dirname, 'video-host-preload.js'),
        },
      });
      win.setFullScreenable(false);
      // Windows clips initial frameless window widths (e.g. 1920 -> 1872); re-apply content size once created.
      win.setContentSize(w, h);
    } catch {
      failed = true;
      win = null;
      if (hooks.onFail) hooks.onFail();
      return false;
    }
    if (hooks.muted && hooks.muted()) win.webContents.setAudioMuted(true);
    win.webContents.on('paint', (e) => {
      const tex = e.texture;
      if (!tex) return;
      if (tex.textureInfo.widgetType !== 'frame') { tex.release(); return; }
      if (out) { releasePending(); next = tex; return; }
      hand(tex);
    });
    win.webContents.on('did-finish-load', () => {
      ready = true;
      resizeTo(meta.w, meta.h, true);
      if (live() && lastState) {
        win.webContents.send('vstate', lastState);
        win.webContents.startPainting();
      }
    });
    win.webContents.on('render-process-gone', () => {
      destroy();
      if (hooks.onFail) hooks.onFail();
    });
    win.loadFile(path.join(__dirname, 'renderer', 'video-host.html')).catch(() => {
      failed = true;
      destroy();
      if (hooks.onFail) hooks.onFail();
    });
    return true;
  }

  function sync(stateObj, fps = 60) {
    active = true;
    lastState = stateObj;
    if (!ensureWindow()) return false;
    const f = Math.max(24, Math.min(120, Math.round(fps || 60)));
    if (f !== lastFps) { lastFps = f; try { win.webContents.setFrameRate(f); } catch {} }
    if (meta.w && meta.h) resizeTo(meta.w, meta.h);
    else resizeTo(0, 0);
    if (ready) {
      win.webContents.send('vstate', stateObj);
      if (!win.webContents.isPainting()) win.webContents.startPainting();
    }
    return true;
  }

  function destroy() {
    active = false;
    ready = false;
    lastState = null;
    lastFps = 0;
    curW = 0; curH = 0;
    meta = { w: 0, h: 0, dur: 0 };
    releasePending();
    out = null;
    if (win) {
      const w = win; win = null;
      if (process.env.DRIFT_DEBUG_PERF) console.error('[vh] ensureWindow', w, h);
    try { if (!w.isDestroyed()) { w.webContents.stopPainting(); w.destroy(); } } catch {}
    }
  }

  function dispose() {
    ipcMain.removeListener('vcmd', onVcmd);
    destroy();
  }

  return {
    sync,
    destroy,
    dispose,
    isLive: live,
    isFailed: () => failed,
    getMeta: () => meta,
    webContents: () => (live() ? win.webContents : null),
  };
};
