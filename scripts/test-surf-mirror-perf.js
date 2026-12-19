// node scripts/test-surf-mirror-perf.js [--4k]
// Three real displays, one GPU Surf tab. Shows muted click-through windows temporarily.
const fs = require('fs'), path = require('path');

exports.measure = async function measure({ app, visWins, web, pageRun, patch, screen, webContents }) {
  if (process.env.DRIFT_TESTSURFMIRRORPERF === 'youtube') {
    return require('./test-surf-youtube').measure({ app, visWins, web, pageRun, patch, screen });
  }
  const { sharedTexture } = require('electron');
  const file = process.env.DRIFT_TESTSURFMIRRORPERF, size = fs.statSync(file).size;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  if (visWins.length !== 3) throw Error('Expected three active display windows');
  const primary = screen.getPrimaryDisplay().bounds;
  const source = visWins.find(v => v.bounds.x === primary.x && v.bounds.y === primary.y) || visWins[0];
  const srv = require('http').createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<!doctype html><style>body{margin:0;background:black}video{width:100vw;height:100vh;display:block}</style><video autoplay muted loop playsinline src="/clip.mp4"></video>');
    }
    if (req.url !== '/clip.mp4') { res.writeHead(404); return res.end(); }
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const start = range ? Number(range[1]) : 0, end = range?.[2] ? Math.min(+range[2], size - 1) : size - 1;
    if (start > end) { res.writeHead(416); return res.end(); }
    res.writeHead(range ? 206 : 200, { 'Content-Type': 'video/mp4', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes',
      ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size } : {}) });
    const stream = fs.createReadStream(file, { start, end });
    res.on('close', () => stream.destroy());
    stream.on('error', () => res.destroy()).pipe(res);
  });
  await new Promise((resolve, reject) => srv.once('error', reject).listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const send = sharedTexture.sendSharedTexture;
  let collecting = false;
  const timings = new Map(visWins.map(v => [v.win.webContents.mainFrame, []]));
  sharedTexture.sendSharedTexture = function (options, ...args) {
    const dest = timings.get(options.frame);
    const sent = send.call(this, options, ...args);
    if (dest && collecting) sent.then(() => { if (collecting) dest.push(performance.now()); }, () => {});
    return sent;
  };
  const probe = () => {
    const v = document.querySelector('video'), q = v.getVideoPlaybackQuality();
    return { size: [v.videoWidth, v.videoHeight], viewport: [innerWidth, innerHeight], frames: q.totalVideoFrames,
      drops: q.droppedVideoFrames, waits: window.waits, time: v.currentTime };
  };
  try {
    await wait(1000);
    patch({ surfGpu: true, surfFit: 'sharpest', surfMirror: false, surfPin: false, cat: false });
    await wait(350);
    for (const { win } of visWins) {
      win.setIgnoreMouseEvents(true);
      await pageRun(win.webContents, () => { window.appUI.closePanel(); });
    }
    web.act({ do: 'go', text: url }, source.key);
    let page;
    for (let i = 0; i < 100; i++) {
      page = webContents.getAllWebContents().find(w => w.getURL() === url);
      if (page && await pageRun(page, () => document.querySelector('video')?.currentTime > 0.2).catch(() => false)) break;
      await wait(150);
    }
    if (!page?.isOffscreen()) throw Error('Offscreen Surf video unavailable');
    await pageRun(page, () => { window.waits = 0; document.querySelector('video').onwaiting = () => window.waits++; });
    const sample = async (targets, duration) => {
      await wait(1500);
      for (const times of timings.values()) times.length = 0;
      const start = await pageRun(page, probe);
      app.getAppMetrics();
      const t0 = performance.now();
      collecting = true;
      await wait(duration);
      collecting = false;
      const ms = performance.now() - t0;
      const cpu = app.getAppMetrics().reduce((n, m) => n + m.cpu.percentCPUUsage, 0);
      const end = await pageRun(page, probe);
      const outputs = targets.map(({ key, win }) => {
        const times = timings.get(win.webContents.mainFrame);
        const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
        return { key, size: win.getContentSize(), fps: +(times.length * 1000 / ms).toFixed(2),
          p95: +gaps[Math.ceil(gaps.length * 0.95) - 1]?.toFixed(1), max: +gaps.at(-1)?.toFixed(1), over50: gaps.filter(g => g > 50).length };
      });
      return { ms: Math.round(ms), size: end.size, viewport: end.viewport, frames: end.frames - start.frames,
        drops: end.drops - start.drops, waits: end.waits - start.waits, cpu: +cpu.toFixed(2), outputs };
    };
    source.win.showInactive();
    const solo = await sample([source], 5000);
    patch({ surfMirror: true });
    for (const v of visWins) if (v !== source) v.win.showInactive();
    const mirrored = await sample(visWins, 10000);
    // Sample the embedded frame number separately so GPU readbacks don't affect throughput.
    const firstRead = Date.now() + 250;
    const codes = await Promise.all(visWins.map(({ win }) => pageRun(win.webContents, async (firstRead) => {
      const c = document.querySelector('#webGpu'), strip = document.createElement('canvas');
      if (!c || !c.dataset.fw) throw Error('Missing mirror canvas');
      strip.width = 12; strip.height = 1;
      const ctx = strip.getContext('2d', { willReadFrequently: true });
      const w = Math.min(c.width, c.height * 16 / 9, c.height * c.dataset.fw / c.dataset.fh);
      const records = [];
      for (let i = 0; i < 20; i++) {
        await new Promise(resolve => setTimeout(resolve, Math.max(0, firstRead + i * 100 - Date.now())));
        const at = performance.timeOrigin + performance.now();
        ctx.drawImage(c, (c.width - w) / 2, c.height / 2, w, 1, 0, 0, 12, 1);
        const pixels = ctx.getImageData(0, 0, 12, 1).data;
        let n = 0;
        for (let b = 0; b < 10; b++) if (pixels[4 * (b + 1)] > 128) n += 2 ** b;
        records.push({ at, n: pixels[0] > 200 && pixels[44] < 55 ? n : -1 });
      }
      return records;
    }, firstRead)));
    const spreads = [];
    for (const a of codes[0]) {
      const group = codes.map(list => list.reduce((x, y) => Math.abs(x.at - a.at) < Math.abs(y.at - a.at) ? x : y));
      if (group.some(x => x.n < 0 || Math.abs(x.at - a.at) > 8)) continue;
      const frames = group.map(x => (x.n - a.n + 1536) % 1024 - 512);
      spreads.push(Math.max(...frames) - Math.min(...frames));
    }
    return { source: source.key, solo, mirrored, spreads, codes: codes.map(rows => rows.map(r => r.n)),
      ok: solo.frames > 0 && mirrored.frames > 0 && mirrored.outputs.every(o => o.fps > 0) && spreads.length >= 10
        && codes.every(rows => new Set(rows.map(r => r.n)).size > 5) };
  } finally {
    sharedTexture.sendSharedTexture = send;
    for (const { win } of visWins) if (!win.isDestroyed()) win.hide();
    srv.close();
  }
};

if (require.main === module) {
  const { execFileSync, spawnSync } = require('child_process');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'drift-mirror-'));
  const file = path.join(dir, 'clip.mp4'), profile = path.join(dir, 'profile');
  fs.mkdirSync(profile);
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ settingsVersion: 7, video: { foldersInit: true } }));
  const size = process.argv.includes('--4k') ? '3840x2160' : '1920x1080';
  const boxes = ['drawbox=x=0:y=ih/2-24:w=iw:h=48:color=black:t=fill', 'drawbox=x=0:y=ih/2-24:w=iw/12:h=48:color=white:t=fill'];
  for (let i = 0; i < 10; i++) boxes.push(`drawbox=x=iw*${i + 1}/12:y=ih/2-24:w=iw/12:h=48:color=white:t=fill:enable='mod(floor(n/${2 ** i}),2)'`);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=' + size + ':r=60:d=25', '-vf', boxes.join(','),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-movflags', '+faststart', file], { windowsHide: true });
  const env = { ...process.env, DRIFT_TESTSURFMIRRORPERF: file, DRIFT_SHOTS: path.join(dir, 'shots'), DRIFT_USERDATA: profile,
    DRIFT_FAKE_DISPLAYS: '0', DRIFT_HIDDEN: '1', DRIFT_MUTE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(require('electron'), [path.resolve(__dirname, '..')], { env, timeout: 55000, encoding: 'utf8' });
  const line = r.stdout?.split('\n').find(s => s.includes('[surf-mirror]'));
  console.log(line || r.error || r.stderr);
  process.exitCode = r.status !== 0 || !line ? 1 : 0;
}
