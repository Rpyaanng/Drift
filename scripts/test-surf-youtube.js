// node scripts/test-surf-youtube.js [--stream=Ws4IXMlcpYk] [--no-adblock] [--shared-only] [--trace] [--webview]
// One mirrored YouTube tab, then three independently playing tabs on three displays.
// Uses a fresh local profile and muted, visible, click-through windows.
exports.measure = async function measure({ app, visWins, web, pageRun, patch, screen }) {
  const { sharedTexture } = require('electron');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  if (visWins.length !== 3) throw Error('Expected three active display windows');
  const primary = screen.getPrimaryDisplay().bounds;
  const source = visWins.find(v => v.bounds.x === primary.x && v.bounds.y === primary.y) || visWins[0];
  const stream = process.env.DRIFT_YT_STREAM;
  const videoId = stream || 'aqz-KE-bpKQ';
  const adblock = process.env.DRIFT_YT_NO_ADBLOCK !== '1';
  const gpu = process.env.DRIFT_YT_WEBVIEW !== '1';
  const url = seconds => 'https://www.youtube.com/watch?v=' + videoId + (stream ? '' : '&t=' + seconds + 's');
  const send = sharedTexture.sendSharedTexture;
  const times = new Map(visWins.map(({ win }) => [win.webContents.mainFrame, []]));
  let recording = false;
  sharedTexture.sendSharedTexture = function (options, ...args) {
    const list = times.get(options.frame);
    const result = send.call(this, options, ...args);
    if (recording && list) result.then(() => { if (recording) list.push(performance.now()); }, () => {});
    return result;
  };
  const traces = new Map();
  async function trace(page) {
    if (!process.env.DRIFT_YT_TRACE || traces.has(page)) return;
    const events = [], active = new Map(), dbg = page.debugger;
    const owned = !dbg.isAttached();
    if (owned) dbg.attach('1.3');
    const listen = (_, method, p, session) => {
      if (method === 'Target.attachedToTarget' && p.targetInfo.type === 'worker')
        dbg.sendCommand('Network.enable', {}, p.sessionId).catch(() => {});
      if (!p.requestId) return;
      const id = session + ':' + p.requestId;
      if (method === 'Network.requestWillBeSent') {
        const u = new URL(p.request.url);
        const kind = /(^|\.)googlevideo\.com$/.test(u.hostname) ? (u.pathname === '/videoplayback' ? 'playback' : 'media') :
          u.pathname === '/youtubei/v1/player' ? 'player' : null;
        if (!kind) return;
        const item = { kind, at: performance.now(), method: p.request.method };
        active.set(id, item);
        events.push(item);
      }
      const item = active.get(id);
      if (!item) return;
      if (method === 'Network.responseReceived') {
        item.status = p.response.status;
        item.mime = p.response.mimeType;
        item.ttfb = Math.round(performance.now() - item.at);
      }
      if (method === 'Network.dataReceived') item.payload = (item.payload || 0) + p.dataLength;
      if (method === 'Network.loadingFailed' || method === 'Network.loadingFinished') {
        item.ms = Math.round(performance.now() - item.at);
        item.bytes = p.encodedDataLength;
        item.error = p.errorText?.match(/net::ERR_[A-Z_]+/)?.[0] || (p.errorText ? 'failed' : undefined);
        active.delete(id);
      }
    };
    traces.set(page, { events, listen, owned });
    dbg.on('message', listen);
    await dbg.sendCommand('Network.enable');
  }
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
    return { title: document.title, id: data?.video_id, live: data?.isLive ?? player.getPlayerResponse?.()?.videoDetails?.isLive, error, ad, full: !!document.fullscreenElement,
      size: v.videoWidth + 'x' + v.videoHeight, paused: v.paused, time: +v.currentTime.toFixed(3),
      buffer: +buffer.toFixed(2), frames: q.totalVideoFrames, drops: q.droppedVideoFrames,
      waits: window.driftMon.waits, stalls: window.driftMon.stalls };
  };
  const ready = async ({ key }) => {
    let last;
    for (let i = 0; i < 150; i++) {
      await wait(500);
      const page = web.pageWc(key);
      if (page) await trace(page);
      if (!page || !page.getURL().startsWith('https://www.youtube.com/watch')) continue;
      last = await pageRun(page, probe).catch(() => null);
      if (!last || last.ad) continue;
      if (last.id === videoId && last.paused) await pageRun(page, () => {
        const v = document.querySelector('#movie_player video');
        v.muted = true; v.play().catch(() => {});
      });
      if (last.id === videoId && last.frames > 10 && !last.paused) {
        if (stream) console.log('[quality]', key, JSON.stringify(last));
        if (!stream && last.size !== '1920x1080') {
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
    const mirrors = gpu ? [] : visWins.filter(v => v !== source);
    const receivers = () => Promise.all(mirrors.map(v => pageRun(v.win.webContents, () => {
      const video = document.querySelector('#webMirror');
      const q = video?.getVideoPlaybackQuality();
      return { frames: q?.totalVideoFrames || 0, drops: q?.droppedVideoFrames || 0, size: [video?.videoWidth, video?.videoHeight] };
    })));
    await wait(2500);
    const snapshots = [await read()];
    const rtc = [await receivers()];
    times.forEach(t => { t.length = 0; });
    app.getAppMetrics();
    const start = performance.now();
    recording = true;
    for (let i = 1; i <= seconds; i++) {
      await wait(Math.max(0, start + i * 1000 - performance.now()));
      snapshots.push(await read());
      rtc.push(await receivers());
    }
    recording = false;
    const ms = performance.now() - start, cpu = app.getAppMetrics().reduce((s, x) => s + x.cpu.percentCPUUsage, 0);
    const tabs = screens.map(({ key }, i) => {
      const rows = snapshots.map(x => x[i]), a = rows[0], b = rows.at(-1);
      const index = rows.findIndex((x,j) => x.id !== videoId || x.ad || x.paused || x.error || (j && x.frames < rows[j-1].frames));
      const issue = index < 0 ? undefined : { second: index, ...rows[index] };
      const end = issue ? rows[Math.max(0, index - 1)] : b;
      const requests = traces.get(pages[i])?.events.map(({ at, ...event }) => ({ second: +((at - start) / 1000).toFixed(2), ...event }));
      return { key, title: a.title, live: a.live, sizes: [...new Set(rows.map(x => x.size))], full: rows.every(x => x.full),
        requests, lastBuffer: end.buffer,
        bufferEvery5s: rows.filter((_, j) => j % 5 === 0).map(x => x.buffer),
        firstEmpty: rows.findIndex(x => x.buffer === 0),
        played: +(end.time - a.time).toFixed(2), frames: end.frames - a.frames, drops: end.drops - a.drops,
        waits: end.waits - a.waits, stalls: end.stalls - a.stalls, minBuffer: Math.min(...rows.map(x => x.buffer)),
        issue, valid: !issue && b.frames > a.frames };
    });
    const activeSeconds = tab => Math.max(0, (tab.issue?.second ?? seconds + 1) - 1);
    const outputs = gpu ? visWins.map(({ win, key }, i) => {
      const until = activeSeconds(tabs.length === 1 ? tabs[0] : tabs[i]);
      const t = times.get(win.webContents.mainFrame);
      const gaps = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
      return { key, size: win.getContentSize(), activeFps: until ? t.filter(x => x < start + until * 1000).length / until : null, fps: +(1000 * t.length / ms).toFixed(2),
        p95: +gaps[Math.ceil(gaps.length * 0.95) - 1]?.toFixed(1), max: +gaps.at(-1)?.toFixed(1), over50: gaps.filter(x => x > 50).length };
    }) : mirrors.map(({ key }, i) => {
      const until = activeSeconds(tabs[0]);
      const a = rtc[0][i], b = rtc[until][i], end = rtc.at(-1)[i];
      return { key, size: b.size, activeFps: until ? (b.frames - a.frames) / until : null, drops: b.drops - a.drops,
        fps: (end.frames - a.frames) * 1000 / ms };
    });
    return { gpu, ms: Math.round(ms), cpu: +cpu.toFixed(2), tabs, outputs };
  }
  try {
    await wait(1200);
    patch({ surfGpu: gpu, surfFit: 'sharpest', surfMirror: false, surfPin: false, cat: false, share: { adblock } });
    await wait(400);
    for (const { win } of visWins) {
      win.setIgnoreMouseEvents(true);
      await pageRun(win.webContents, () => { window.appUI.closePanel(); });
    }
    web.act({ do: 'go', text: url(90) }, source.key, source.key);
    const sourcePage = await ready(source);
    if (sourcePage.isOffscreen() !== gpu) throw Error('Unexpected Surf rendering mode');
    const loaded = sourcePage.session.extensions.getAllExtensions().some(e => /ublock origin/i.test(e.name));
    console.log('[quality] uBlock Origin loaded:', loaded);
    if (adblock && !loaded) throw Error('Requested ad blocker did not load');
    patch({ surfMirror: true });
    await wait(500);
    if (!visWins.every(v => web.tabOf(v.key) === web.tabOf(source.key))) throw Error('Not all windows share the source tab');
    for (const { win } of visWins) win.showInactive();
    const shared = await sample([source], 60);
    const complete = r => r.tabs.every(t => t.valid && t.full && (stream ? t.live === true : (t.sizes.length === 1 && t.sizes[0] === '1920x1080'))) && r.outputs.every(o => o.fps > 0);
    if (!gpu || process.env.DRIFT_YT_SHARED_ONLY === '1') return { videoId, adblock, shared, ok: complete(shared) };
    console.log('[shared]', JSON.stringify(shared));
    const others = visWins.filter(v => v !== source);
    const old = web.pageWc(source.key);
    await pageRun(old, () => document.querySelector('#movie_player video')?.pause());
    web.act({ do: 'go', newTab: true, text: url(90) }, source.key, source.key);
    others.forEach(({ key }, i) => web.act({ do: 'go', newTab: true, text: url(210 + i * 120) }, source.key, key));
    await Promise.all(visWins.map(ready));
    const triple = await sample(visWins, 60);
    return { videoId, adblock, shared, triple, ok: complete(shared) && complete(triple) };
  } finally {
    for (const [page, { listen, owned }] of traces) if (!page.isDestroyed()) {
      page.debugger.removeListener('message', listen);
      if (owned && page.debugger.isAttached()) page.debugger.detach();
    }
    sharedTexture.sendSharedTexture = send;
    for (const { win } of visWins) if (!win.isDestroyed()) win.hide();
  }
};

if (require.main === module) {
  const fs = require('fs'), path = require('path');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'drift-yt-mirror-'));
  const env = { ...process.env, DRIFT_TESTSURFMIRRORPERF: 'youtube', DRIFT_USERDATA: path.join(dir, 'profile'),
    DRIFT_YT_STREAM: process.argv.find(a => a.startsWith('--stream='))?.slice(9) || '',
    DRIFT_YT_SHARED_ONLY: process.argv.includes('--shared-only') ? '1' : '0',
    DRIFT_YT_TRACE: process.argv.includes('--trace') ? '1' : '',
    DRIFT_YT_WEBVIEW: process.argv.includes('--webview') ? '1' : '0',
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
