// node scripts/test-surf-youtube.js [--no-adblock]
// One mirrored YouTube tab, then three independently playing tabs on three displays.
// Uses a fresh local profile and muted, visible, click-through windows.
exports.measure = async function measure({ app, visWins, web, pageRun, patch, screen }) {
  const { sharedTexture } = require('electron');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  if (visWins.length !== 3) throw Error('Expected three active display windows');
  const primary = screen.getPrimaryDisplay().bounds;
  const source = visWins.find(v => v.bounds.x === primary.x && v.bounds.y === primary.y) || visWins[0];
  const videoId = 'aqz-KE-bpKQ';
  const adblock = process.env.DRIFT_YT_NO_ADBLOCK !== '1';
  const url = seconds => 'https://www.youtube.com/watch?v=' + videoId + '&t=' + seconds + 's';
  const send = sharedTexture.sendSharedTexture;
  const times = new Map(visWins.map(({ win }) => [win.webContents.mainFrame, []]));
  let recording = false;
  sharedTexture.sendSharedTexture = function (options, ...args) {
    const list = times.get(options.frame);
    const result = send.call(this, options, ...args);
    if (recording && list) result.then(() => { if (recording) list.push(performance.now()); }, () => {});
    return result;
  };
  const probe = () => {
    const player = document.querySelector('#movie_player'), v = player?.querySelector('video');
    const ad = player?.classList.contains('ad-showing');
    const error = [...document.querySelectorAll('.ytp-error-content-wrap,yt-playability-error-supported-renderers')]
      .find(el => el.getClientRects().length && el.innerText.trim())?.innerText.slice(0, 200);
    if (!v) return { title: document.title, error };
    if (!window.driftMon || window.driftMon.v !== v) {
      const mon = window.driftMon = { v, waits: 0, stalls: 0 };
      v.addEventListener('waiting', () => mon.waits++);
      v.addEventListener('stalled', () => mon.stalls++);
    }
    const q = v.getVideoPlaybackQuality();
    let buffer = 0;
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 0.1 && v.buffered.end(i) >= v.currentTime) buffer = v.buffered.end(i) - v.currentTime;
    }
    const data = player.getVideoData?.();
    return { title: document.title, id: data?.video_id, error, ad, full: !!document.fullscreenElement,
      size: v.videoWidth + 'x' + v.videoHeight, paused: v.paused, time: +v.currentTime.toFixed(3),
      buffer: +buffer.toFixed(2), frames: q.totalVideoFrames, drops: q.droppedVideoFrames,
      waits: window.driftMon.waits, stalls: window.driftMon.stalls };
  };
  const ready = async ({ key }) => {
    let last;
    for (let i = 0; i < 150; i++) {
      await wait(500);
      const page = web.pageWc(key);
      if (!page || !page.getURL().startsWith('https://www.youtube.com/watch')) continue;
      last = await pageRun(page, probe).catch(() => null);
      if (!last || last.ad) continue;
      if (last.id === videoId && last.paused) await pageRun(page, () => {
        const v = document.querySelector('#movie_player video');
        v.muted = true; v.play().catch(() => {});
      });
      if (last.id === videoId && last.frames > 10 && !last.paused) {
        if (last.size !== '1920x1080') {
          await pageRun(page, () => document.querySelector('.ytp-settings-button')?.click());
          await wait(350);
          await pageRun(page, () => [...document.querySelectorAll('.ytp-settings-menu .ytp-menuitem')]
            .find(el => /quality/i.test(el.innerText))?.click());
          await wait(350);
          const choices = await pageRun(page, () => {
            const items = [...document.querySelectorAll('.ytp-settings-menu .ytp-menuitem')];
            const labels = items.map(el => el.innerText);
            items.find(el => /1080p/i.test(el.innerText) && !/premium/i.test(el.innerText))?.click();
            return labels;
          });
          console.log('[quality]', key, JSON.stringify(choices));
          await wait(1000);
        }
        if (!last.full) {
          await pageRun(page, () => { document.querySelector('#movie_player')?.focus(); });
          page.sendInputEvent({ type: 'keyDown', keyCode: 'F' });
          page.sendInputEvent({ type: 'keyUp', keyCode: 'F' });
        }
        return page;
      }
    }
    throw Error('YouTube playback unavailable on ' + key + ': ' + JSON.stringify(last || web.info(key).title));
  };
  async function sample(screens, seconds) {
    const pages = screens.map(({ key }) => web.pageWc(key));
    if (new Set(pages).size !== screens.length) throw Error('Missing independent Surf tabs');
    const read = () => Promise.all(pages.map(p => pageRun(p, probe)));
    await wait(2500);
    const snapshots = [await read()];
    times.forEach(t => { t.length = 0; });
    app.getAppMetrics();
    const start = performance.now();
    recording = true;
    for (let i = 1; i <= seconds; i++) {
      await wait(Math.max(0, start + i * 1000 - performance.now()));
      snapshots.push(await read());
    }
    recording = false;
    const ms = performance.now() - start, cpu = app.getAppMetrics().reduce((s, x) => s + x.cpu.percentCPUUsage, 0);
    const tabs = screens.map(({ key }, i) => {
      const rows = snapshots.map(x => x[i]), a = rows[0], b = rows.at(-1);
      const index = rows.findIndex((x,j) => x.id !== videoId || x.ad || x.paused || x.error || (j && x.frames < rows[j-1].frames));
      const issue = index < 0 ? undefined : { second: index, ...rows[index] };
      const end = issue ? rows[Math.max(0, index - 1)] : b;
      return { key, sizes: [...new Set(rows.map(x => x.size))], full: rows.every(x => x.full),
        played: +(end.time - a.time).toFixed(2), frames: end.frames - a.frames, drops: end.drops - a.drops,
        waits: end.waits - a.waits, stalls: end.stalls - a.stalls, minBuffer: Math.min(...rows.map(x => x.buffer)),
        issue, valid: !issue && b.frames > a.frames };
    });
    const outputs = visWins.map(({ win, key }) => {
      const t = times.get(win.webContents.mainFrame);
      const gaps = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
      return { key, size: win.getContentSize(), fps: +(1000 * t.length / ms).toFixed(2),
        p95: +gaps[Math.ceil(gaps.length * 0.95) - 1]?.toFixed(1), max: +gaps.at(-1)?.toFixed(1), over50: gaps.filter(x => x > 50).length };
    });
    return { ms: Math.round(ms), cpu: +cpu.toFixed(2), tabs, outputs };
  }
  try {
    await wait(1200);
    patch({ surfGpu: true, surfFit: 'sharpest', surfMirror: false, surfPin: false, cat: false, share: { adblock } });
    await wait(400);
    for (const { win } of visWins) {
      win.setIgnoreMouseEvents(true);
      await pageRun(win.webContents, () => { window.appUI.closePanel(); });
    }
    web.act({ do: 'go', text: url(90) }, source.key, source.key);
    await ready(source);
    patch({ surfMirror: true });
    await wait(500);
    if (!visWins.every(v => web.tabOf(v.key) === web.tabOf(source.key))) throw Error('Not all windows share the source tab');
    for (const { win } of visWins) win.showInactive();
    const shared = await sample([source], 60);
    console.log('[shared]', JSON.stringify(shared));
    const others = visWins.filter(v => v !== source);
    const old = web.pageWc(source.key);
    await pageRun(old, () => document.querySelector('#movie_player video')?.pause());
    web.act({ do: 'go', newTab: true, text: url(90) }, source.key, source.key);
    others.forEach(({ key }, i) => web.act({ do: 'go', newTab: true, text: url(210 + i * 120) }, source.key, key));
    await Promise.all(visWins.map(ready));
    const triple = await sample(visWins, 60);
    return { videoId, adblock, shared, triple, ok: [shared, triple].every(r => r.tabs.every(t => t.valid && t.full && t.sizes.length === 1 && t.sizes[0] === '1920x1080') && r.outputs.every(o => o.fps > 0)) };
  } finally {
    sharedTexture.sendSharedTexture = send;
    for (const { win } of visWins) if (!win.isDestroyed()) win.hide();
  }
};

if (require.main === module) {
  const fs = require('fs'), path = require('path');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'drift-yt-mirror-'));
  const env = { ...process.env, DRIFT_TESTSURFMIRRORPERF: 'youtube', DRIFT_USERDATA: path.join(dir, 'profile'),
    DRIFT_YT_NO_ADBLOCK: process.argv.includes('--no-adblock') ? '1' : '0',
    DRIFT_SHOTS: path.join(dir, 'shots'), DRIFT_FAKE_DISPLAYS: '0', DRIFT_HIDDEN: '1', DRIFT_MUTE: '1' };
  fs.mkdirSync(env.DRIFT_USERDATA);
  fs.writeFileSync(path.join(env.DRIFT_USERDATA, 'settings.json'), JSON.stringify({ settingsVersion: 7, video: { foldersInit: true } }));
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('child_process').spawn(require('electron'), [path.resolve(__dirname, '..')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = '';
  child.stderr.on('data', d => { errors = (errors + d).slice(-1600); });
  require('readline').createInterface({ input: child.stdout }).on('line', line => {
    if (/^\[(quality|shared|surf-mirror)\]/.test(line)) console.log(line);
  });
  const timer = setTimeout(() => child.kill(), 310000);
  child.on('exit', code => { clearTimeout(timer); if (code !== 0) console.error(errors); process.exitCode = code === 0 ? 0 : 1; });
}
