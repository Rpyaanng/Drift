// Offscreen mirrored scene host: renders one WebGL scene for Mirror mode and fans
// zero-copy GPU SharedTexture frames out to every visible monitor window (#sceneGpu).
const { BrowserWindow } = require('electron');
const path = require('path');

module.exports = function createSceneHost(hooks) {
  const { sharedTexture } = hooks;
  let win = null, ready = false, active = false;
  let out = null, next = null;
  let lastState = null, lastFps = 0, curW = 0, curH = 0;
  let failed = false;

  const live = () => !!(win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed());

  function releasePending() {
    if (next) { try { next.release(); } catch {} next = null; }
  }

  function resizeTo(w, h, force = false) {
    if (!live()) return;
    w = Math.max(320, Math.min(3840, Math.round(w || 1920)));
    h = Math.max(180, Math.min(2160, Math.round(h || 1080)));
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
        { channel: 'scene', fit: 'cover' }
      ).catch(() => {}))
    ).then(() => {
      imp.release();
      if (out !== mine) return;
      out = null;
      const n = next; next = null;
      if (n) hand(n);
    });
  }

  function ensureWindow(size) {
    if (live()) return true;
    if (failed || !sharedTexture || !sharedTexture.importSharedTexture || !sharedTexture.sendSharedTexture) {
      failed = true;
      return false;
    }
    const w = Math.max(320, Math.min(3840, Math.round(size.width || 1920)));
    const h = Math.max(180, Math.min(2160, Math.round(size.height || 1080)));
    curW = w; curH = h; ready = false;
    try {
      win = new BrowserWindow({
        width: w, height: h, useContentSize: true,
        show: false, frame: false, skipTaskbar: true, backgroundColor: '#000000',
        webPreferences: {
          offscreen: { useSharedTexture: true, deviceScaleFactor: 1 },
          backgroundThrottling: false,
          preload: path.join(__dirname, 'scene-host-preload.js'),
        },
      });
      win.setFullScreenable(false);
      win.setContentSize(w, h);
    } catch {
      failed = true;
      win = null;
      if (hooks.onFail) hooks.onFail();
      return false;
    }
    win.webContents.on('paint', (e) => {
      const tex = e.texture;
      if (!tex) return;
      if (tex.textureInfo.widgetType !== 'frame') { tex.release(); return; }
      if (out) { releasePending(); next = tex; return; }
      hand(tex);
    });
    win.webContents.on('did-finish-load', () => {
      ready = true;
      resizeTo(curW, curH, true);
      if (live() && lastState) {
        win.webContents.send('sstate', lastState);
        win.webContents.startPainting();
      }
    });
    win.webContents.on('render-process-gone', () => {
      destroy();
      if (hooks.onFail) hooks.onFail();
    });
    win.loadFile(path.join(__dirname, 'renderer', 'scene-host.html')).catch(() => {
      failed = true;
      destroy();
      if (hooks.onFail) hooks.onFail();
    });
    return true;
  }

  // Keep the last resolved palette across host creation and ordinary state pushes.
  let content = null;
  function setContent(pal, luma, surfVideo) {
    if (content && content.luma === luma && content.surfVideo === surfVideo && content.pal.join() === pal.join()) return;
    content = { pal, luma, surfVideo };
    if (lastState?.palette !== 'content') return;
    lastState.content = content;
    if (ready && live()) win.webContents.send('sstate', lastState);
  }

  function sync(stateObj, fps = 60) {
    if (stateObj.palette === 'content') stateObj.content = content;
    active = true;
    lastState = stateObj;
    const size = hooks.maxSize();
    if (!ensureWindow(size)) return false;
    const f = Math.max(15, Math.min(120, Math.round(fps || 60)));
    if (f !== lastFps) { lastFps = f; try { win.webContents.setFrameRate(f); } catch {} }
    resizeTo(size.width, size.height);
    if (ready) {
      win.webContents.send('sstate', stateObj);
      if (!win.webContents.isPainting()) win.webContents.startPainting();
    }
    return true;
  }

  function sendLevels(l) {
    if (active && ready && live()) win.webContents.send('slevels', l);
  }

  function destroy() {
    active = false;
    ready = false;
    lastState = null;
    lastFps = 0;
    curW = 0; curH = 0;
    releasePending();
    out = null;
    if (win) {
      const w = win; win = null;
      try { if (!w.isDestroyed()) { w.webContents.stopPainting(); w.destroy(); } } catch {}
    }
  }

  return {
    sync,
    sendLevels,
    setContent,
    destroy,
    dispose: destroy,
    isLive: live,
    isFailed: () => failed,
    webContents: () => (live() ? win.webContents : null),
  };
};
