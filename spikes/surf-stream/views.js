// Spike S6 (throwaway): your own Surf on several monitors, each on a tab of its own, drawn on the graphics card.
// Offscreen pages (as web.js makes them with "Draw pages on the graphics card") paint at 60 frames a second. Each frame is handed
// to the windows showing that tab the way web.js hand() does (imported once, sent to each window), and a preload like Drift's
// preload.js draws it into a canvas. Measures the frames each window gets a second and every process's CPU, for:
// one tab on one window; N windows each on its own tab; N windows all on the same tab (one page painting, its frames shared).
//   SPIKE_OUT=out.json electron spikes/surf-stream/views.js
const { app, BrowserWindow, sharedTexture, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const OUT = process.env.SPIKE_OUT || path.join(os.tmpdir(), 'surf-views-spike.json');
app.setPath('userData', path.join(os.tmpdir(), 'drift-surf-views-spike'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const res = {};
const W = 1920, H = 1080, FPS = 60, N = 3;
const page = (i) => `<!doctype html><body style="margin:0;background:#123"><canvas id=c width=${W} height=${H}></canvas><script>
const g = c.getContext('2d'); let n = 0;
(function f() { n++; g.fillStyle = 'hsl(' + ((n * 3 + ${i * 120}) % 360) + ' 80% 50%)'; g.fillRect(0, 0, ${W}, ${H}); g.fillStyle = '#fff'; g.font = '200px sans-serif'; g.fillText('tab ${i} ' + n, 100, 400); requestAnimationFrame(f); })();
</script>`;
// the receiving window's preload: as preload.js, plus a count of the frames drawn
const PRELOAD = `const { sharedTexture, ipcRenderer } = require('electron');
let g = null, n = 0;
ipcRenderer.on('count', () => { ipcRenderer.send('count', n); n = 0; });
ipcRenderer.send('ready', !!(sharedTexture && sharedTexture.setSharedTextureReceiver));
if (sharedTexture && sharedTexture.setSharedTextureReceiver) sharedTexture.setSharedTextureReceiver(async ({ importedSharedTexture: tex }) => {
  try {
    const c = document.getElementById('webGpu'); if (!c) return;
    const f = tex.getVideoFrame();
    try { if (!g) { c.width = ${W}; c.height = ${H}; g = c.getContext('2d', { alpha: false, desynchronized: true }); } g.drawImage(f, 0, 0, c.width, c.height); n++; } finally { f.close(); }
  } catch {} finally { tex.release(); }
});`;

app.whenReady().then(async () => {
  try {
    const tmp = (n, s) => { const f = path.join(os.tmpdir(), n); fs.writeFileSync(f, s); return f; };
    const pre = tmp('spike-views-preload.js', PRELOAD);
    const wins = [];
    res.receiver = [];
    ipcMain.on('ready', (_e, ok) => res.receiver.push(ok));
    for (let i = 0; i < N; i++) {
      const w = new BrowserWindow({ show: false, width: 960, height: 540, webPreferences: { preload: pre, backgroundThrottling: false } });       // (as Drift's own windows: sandboxed, the default)
      await w.loadFile(tmp('spike-views-win.html', '<!doctype html><body style="margin:0"><canvas id=webGpu style="width:100vw;height:100vh"></canvas>'));
      wins.push(w.webContents);
    }
    // tab i's page, and the windows it is shown in (its viewers): web.js keeps one such set; this is one per tab
    const tabs = [];
    for (let i = 0; i < N; i++) {
      const pw = new BrowserWindow({ show: false, width: W, height: H, useContentSize: true, frame: false,
        webPreferences: { partition: 'persist:spike-views', offscreen: { useSharedTexture: true, deviceScaleFactor: 1 }, backgroundThrottling: false } });
      const t = { wc: pw.webContents, viewers: new Set(), out: null, next: null };
      pw.webContents.setFrameRate(FPS);
      pw.webContents.on('paint', (e) => { const tex = e.texture; if (!tex) return; if (!t.viewers.size || tex.textureInfo.widgetType !== 'frame') { tex.release(); return; } if (t.out) { if (t.next) t.next.release(); t.next = tex; return; } hand(t, tex); });
      await pw.loadFile(tmp(`spike-views-tab-${i}.html`, page(i)));
      pw.webContents.stopPainting();
      tabs.push(t);
    }
    function hand(t, tex) {       // as web.js hand(): one frame on its way at a time, a newer one replacing any waiting
      let imp;
      try { imp = sharedTexture.importSharedTexture({ textureInfo: tex.textureInfo, allReferencesReleased: () => tex.release() }); } catch { tex.release(); return; }
      const mine = t.out = Promise.all([...t.viewers].map((v) => sharedTexture.sendSharedTexture({ frame: v.mainFrame, importedSharedTexture: imp }).catch(() => {})))
        .then(() => { imp.release(); if (t.out !== mine) return; t.out = null; const n = t.next; t.next = null; if (n) hand(t, n); });
    }
    // shows: for each window, the tab it is on (-1: none). Only tabs someone is on paint.
    function layout(shows) {
      for (const t of tabs) t.viewers.clear();
      shows.forEach((ti, wi) => { if (ti >= 0) tabs[ti].viewers.add(wins[wi]); });
      for (const t of tabs) { if (t.viewers.size) { t.wc.stopPainting(); t.wc.startPainting(); } else t.wc.stopPainting(); }
    }
    const counts = () => {
      const got = new Map();
      const on = (e, n) => got.set(e.sender, n);
      ipcMain.on('count', on);
      for (const w of wins) w.send('count');
      return wait(500).then(() => { ipcMain.removeListener('count', on); return wins.map((w) => (got.has(w) ? got.get(w) : -1)); });
    };
    const save = () => fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
    async function measure(tag, shows) {
      layout(shows);
      await wait(1500); await counts();       // settle, and zero the counts
      const sum = (m) => Object.fromEntries(m.map((x) => [x.pid, { type: x.type, s: x.cpu.cumulativeCPUUsage || 0 }]));
      const a = sum(app.getAppMetrics()), t0 = Date.now();
      await wait(4000);
      const n = await counts(), b = sum(app.getAppMetrics()), secs = (Date.now() - t0) / 1000, by = {};
      for (const [pid, x] of Object.entries(b)) if (a[pid]) by[x.type] = +((by[x.type] || 0) + (100 * (x.s - a[pid].s)) / secs).toFixed(1);
      by.total = +Object.values(by).reduce((s, v) => s + v, 0).toFixed(1);
      res[tag] = { fpsPerWindow: n.map((x, i) => (shows[i] >= 0 ? +(x / secs).toFixed(1) : null)), cpu: by };
      save();
    }
    await measure('nothing shown', [-1, -1, -1]);
    await measure('1 window, 1 tab', [0, -1, -1]);
    await measure('2 windows, different tabs', [0, 1, -1]);
    await measure('2 windows, same tab', [0, 0, -1]);
    await measure('3 windows, different tabs', [0, 1, 2]);
    await measure('3 windows, same tab', [0, 0, 0]);
    await measure('3 windows, two on one tab', [0, 0, 1]);
  } catch (e) { res.error = e.stack; }
  fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
  app.quit();
});
