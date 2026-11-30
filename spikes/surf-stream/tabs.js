// Spike S5 (throwaway): can the hub's Surf stream show different tabs to different people at once?
// Three offscreen pages (as web.js makes the hub browser's tabs), each with its own moving canvas and its own tone (440, 660,
// 880 Hz). One hidden capture window (as renderer/surf-stream.js) calls getDisplayMedia three times at once; the handler
// answers each call with the next page's own frame. For each capture it measures the frames a second that arrive, the
// picture's size, and which tone is loudest in its sound, so we see whether each tab's capture has only that tab's sound.
// Runs: all three painting; two of them stopped (stopPainting, as web.js does for tabs not in front); then the processes'
// CPU with one capture against three.
//   SPIKE_OUT=out.json electron spikes/surf-stream/tabs.js
const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const OUT = process.env.SPIKE_OUT || path.join(os.tmpdir(), 'surf-tabs-spike.json');
app.setPath('userData', path.join(os.tmpdir(), 'drift-surf-tabs-spike'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const res = {};
const FREQ = [440, 660, 880];
const page = (i) => `<!doctype html><body style="margin:0;background:#123"><canvas id=c width=1920 height=1080></canvas><script>
const g = c.getContext('2d'); let n = 0;
(function f() { n++; g.fillStyle = 'hsl(' + ((n * 3 + ${i * 120}) % 360) + ' 80% 50%)'; g.fillRect(0, 0, 1920, 1080); g.fillStyle = '#fff'; g.font = '200px sans-serif'; g.fillText('tab ${i} ' + n, 100, 400); requestAnimationFrame(f); })();
const ctx = new AudioContext(), o = ctx.createOscillator(), gg = ctx.createGain(); gg.gain.value = 0.2; o.frequency.value = ${FREQ[i]}; o.connect(gg).connect(ctx.destination); o.start();
</script>`;
const CAP = `<!doctype html><script>
const FREQ = ${JSON.stringify(FREQ)};
window.streams = [];
window.grab = async (n) => {
  for (const s of streams) s.getTracks().forEach((t) => t.stop());
  streams = await Promise.all(Array.from({ length: n }, () => navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })));
  return streams.length;
};
// which of the three tones is loudest in a stream's sound, and how loud each is
async function tone(st) {
  const a = st.getAudioTracks()[0];
  if (!a) return null;
  const ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 8192;
  ctx.createMediaStreamSource(new MediaStream([a])).connect(an);
  await new Promise((r) => setTimeout(r, 1000));
  const buf = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(buf);
  const bin = (f) => Math.round(f / (ctx.sampleRate / an.fftSize));
  const db = FREQ.map((f) => +Math.max(buf[bin(f) - 1], buf[bin(f)], buf[bin(f) + 1]).toFixed(1));
  ctx.close();
  return { loudest: FREQ[db.indexOf(Math.max(...db))], db };
}
async function fps(st) {
  const v = document.createElement('video'); v.muted = true; v.srcObject = st; await v.play();
  let frames = 0; const t0 = performance.now();
  await new Promise((r) => { const f = () => { frames++; if (performance.now() - t0 < 3000) v.requestVideoFrameCallback(f); else r(); }; v.requestVideoFrameCallback(f); setTimeout(r, 4000); });
  const out = { fps: +(frames / ((performance.now() - t0) / 1000)).toFixed(1), size: v.videoWidth + 'x' + v.videoHeight };
  v.srcObject = null;
  return out;
}
window.measure = async () => Promise.all(streams.map(async (st) => ({ ...(await fps(st)), sound: await tone(st) })));
</script>`;

app.whenReady().then(async () => {
  try {
    const tmp = (n, html) => { const f = path.join(os.tmpdir(), n); fs.writeFileSync(f, html); return f; };
    const pages = [];
    for (let i = 0; i < 3; i++) {
      const w = new BrowserWindow({ show: false, width: 1920, height: 1080, useContentSize: true, frame: false,
        webPreferences: { partition: 'persist:spike-hub', offscreen: { useSharedTexture: true, deviceScaleFactor: 1 }, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
      w.webContents.setFrameRate(30);
      w.webContents.on('paint', (e) => { if (e.texture) e.texture.release(); });
      w.webContents.setAudioMuted(true);       // (as the hub's pages are on the host's PC: the capture still has the sound, S1)
      await w.loadFile(tmp(`spike-tab-${i}.html`, page(i)));
      pages.push(w.webContents);
    }
    // Each getDisplayMedia call gets the next page in turn (the real one would say which tab it wants first, over IPC)
    let next = 0;
    const asked = [];
    session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => { const p = pages[next++ % pages.length]; asked.push(p.id); cb({ video: p.mainFrame, audio: p.mainFrame }); });
    const cap = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
    await cap.loadFile(tmp('spike-tabs-cap.html', CAP));
    await wait(1500);
    const js = (c) => cap.webContents.executeJavaScript(c);
    // every process's CPU over `ms` while the captures are played (as the stream window's connections would read them), in % of one core
    const cpu = async (ms) => {
      const sum = (m) => Object.fromEntries(m.map((x) => [x.pid, { type: x.type, s: x.cpu.cumulativeCPUUsage || 0 }]));
      const a = sum(app.getAppMetrics()), t0 = Date.now();
      const play = js('measure()').catch(() => null);
      await wait(ms);
      const b = sum(app.getAppMetrics()), secs = (Date.now() - t0) / 1000, by = {};
      for (const [pid, x] of Object.entries(b)) if (a[pid]) by[x.type] = +((by[x.type] || 0) + (100 * (x.s - a[pid].s)) / secs).toFixed(1);
      await play;
      return by;
    };

    res.pageIds = pages.map((p) => p.id);
    next = 0; res.grab3 = await js('grab(3)').catch((e) => ({ error: e.message }));
    res.answeredWith = [...asked];
    res['three captures, all painting'] = await js('measure()').catch((e) => ({ error: e.message }));
    res['cpu, three captures'] = await cpu(2500);

    pages[1].stopPainting(); pages[2].stopPainting(); await wait(300);
    res['three captures, tabs 1 and 2 stopped painting'] = await js('measure()').catch((e) => ({ error: e.message }));
    pages[1].startPainting(); pages[2].startPainting();

    next = 0; asked.length = 0; res.grab1 = await js('grab(1)').catch((e) => ({ error: e.message }));
    res['one capture'] = await js('measure()').catch((e) => ({ error: e.message }));
    res['cpu, one capture'] = await cpu(2500);
    await js('grab(0)');
    res['cpu, no capture'] = await cpu(2500);
  } catch (e) { res.error = e.stack; }
  fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
  app.quit();
});
