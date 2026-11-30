// The scenes' pictures (renderer/scenes/<id>.png and terms.js; renderer/scene-pics.js): each scene drawn ahead as the five
// pictures the picker's tiles and Scene Slots' reels are summed from, in any palette. Then each is checked: summed from the
// files just written, in every palette and a few made up, against the scene drawn live. Run it again when a scene's look
// changes (a few seconds; no copy of Drift, just a hidden window).
//   timeout 120 node scripts/scene-pics.js
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'renderer', 'scenes');

if (!process.versions.electron) {       // run from node: start Electron on this same file
  const { spawnSync } = require('child_process');
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(require('electron'), [__filename], { env, stdio: 'inherit' });
  process.exit(r.status == null ? 1 : r.status);
}

const { app, BrowserWindow, ipcMain } = require('electron');
const page = (async () => {
  const W = window.driftScenePics, ids = window.SCENES.filter((s) => !s.game).map((s) => s.id);
  const send = (m) => require('electron').ipcRenderer.send('pics', m);
  try {
    const baked = await W.bake(ids), terms = {};
    for (const id of ids) terms[id] = baked[id].a;
    send({ write: Object.fromEntries(ids.map((id) => [id, baked[id].png.split(',')[1]])), terms });
    await new Promise((r) => require('electron').ipcRenderer.once('written', r));
    const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pals = [...Object.values(window.PALETTES).map((p) => p.c.map(hex)), ...Array.from({ length: 6 }, () => [0, 1, 2, 3].map(() => [rnd(), rnd(), rnd()]))];
    const c = W.composer(terms, (id) => `scenes/${id}.png?${Date.now()}`); await c.ready;
    const lines = []; let worst = 0;
    for (const id of ids) {
      if (!c.has(id)) { lines.push(`${id}: picture didn't load`); worst = 999; continue; }
      let mx = 0, sum = 0, n = 0;
      for (const pal of pals) {
        const a = c.pixels(id, pal), b = baked[id].live(pal);
        for (let i = 0; i < a.length; i++) if (i % 4 !== 3) { const e = Math.abs(a[i] - b[i]); if (e > mx) mx = e; sum += e; n++; }
      }
      worst = Math.max(worst, mx);
      lines.push(`${id.padEnd(12)} off by at most ${mx}/255, ${(sum / n).toFixed(3)} on average  (a ${terms[id].join(' ')})`);
    }
    send({ done: lines.join('\n'), worst });
  } catch (e) { send({ done: 'failed: ' + (e && e.stack || e), worst: 999 }); }
}).toString();

app.whenReady().then(() => {
  const html = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'drift-scenepics-')), 'bake.html');
  const src = (f) => `<script src="${require('url').pathToFileURL(path.join(ROOT, 'renderer', f)).href}"></script>`;
  fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><base href="${require('url').pathToFileURL(path.join(ROOT, 'renderer')).href}/"><body>`
    + ['shaders.js', 'sims.js', 'scene-pics.js'].map(src).join('') + `<script>(${page})()</script>`);
  const w = new BrowserWindow({ show: false, width: 300, height: 200, webPreferences: { nodeIntegration: true, contextIsolation: false } });
  const quit = (code) => { app.exitCode = code; app.quit(); };
  const t = setTimeout(() => { console.log('timed out'); quit(1); }, 100000);
  ipcMain.on('pics', (e, m) => {
    if (m.write) {
      fs.mkdirSync(OUT, { recursive: true });
      for (const [id, b64] of Object.entries(m.write)) if (/^[a-z]+$/.test(id)) fs.writeFileSync(path.join(OUT, id + '.png'), Buffer.from(b64, 'base64'));
      fs.writeFileSync(path.join(OUT, 'terms.js'), '// Made by scripts/scene-pics.js: each scene\'s five pictures\' curves (renderer/scene-pics.js)\n'
        + `window.SCENE_TERMS = ${JSON.stringify(m.terms)};\n`);
      for (const f of fs.readdirSync(OUT)) if (/\.jpg$/.test(f)) fs.unlinkSync(path.join(OUT, f));       // (the pictures before these: one palette's, turned round the colour wheel)
      console.log(`${Object.keys(m.write).length} scenes drawn into ${path.relative(ROOT, OUT)}`);
      e.sender.send('written');
    } else if (m.done) {
      clearTimeout(t); console.log(m.done);
      console.log(m.worst <= 3 ? 'All within 3/255 of the live scenes.' : 'Some pictures are off from the live scenes (above).');
      quit(m.worst <= 3 ? 0 : 1);
    }
  });
  w.webContents.on('render-process-gone', () => { console.log('the page crashed'); quit(1); });
  w.loadFile(html);
});
