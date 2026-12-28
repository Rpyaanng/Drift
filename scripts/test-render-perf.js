// node scripts/test-render-perf.js [2] [--startup | --cycles | --clips | --reload | --visible | --heavy]
// 2 splits the primary display into two panes. --visible shows one small window.
// --native and --4k show click-through windows across all displays for about 17 seconds.
// A bounded 4K shader workload for the Surf relay test, independent of hidden
// window animation throttling. Use the same shader source as a real scene.
exports.startGpuLoad = function startGpuLoad(passes = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = 3840; canvas.height = 2160;
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false });
  if (!gl) throw Error('WebGL unavailable');
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, window.SHADER_VERT],
    [gl.FRAGMENT_SHADER, window.SHADER_HEAD + window.SCENE_SRC.nebula + window.SHADER_TAIL]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src); gl.compileShader(shader); gl.attachShader(p, shader);
  }
  gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const uniform = name => gl.getUniformLocation(p, name);
  gl.uniform2f(uniform('uRes'), canvas.width, canvas.height);
  gl.uniform4f(uniform('uView'), 0, 0, 1, 1);
  gl.uniform1f(uniform('uAspect'), 16 / 9); gl.uniform1f(uniform('uBright'), 1);
  window.PALETTES.aurora.c.forEach((hex, i) => gl.uniform3fv(uniform('uC' + i), hex.slice(1).match(/../g).map(c => parseInt(c, 16) / 255)));
  const time = uniform('uTime');
  let count = 0;
  const timer = setInterval(() => {
    for (let i = 0; i < passes; i++) {
      gl.uniform1f(time, performance.now() / 1000 + i);
      gl.drawArrays(gl.TRIANGLES, 0, 3); count++;
    }
    gl.flush();
  }, 17);
  const limit = setTimeout(() => clearInterval(timer), 40000);
  window.stopGpuLoad = () => {
    clearTimeout(limit); clearInterval(timer);
    const ok = !gl.isContextLost() && gl.getError() === gl.NO_ERROR;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    delete window.stopGpuLoad;
    return ok ? count : 0;
  };
};

exports.measure = async function measure(app, windows, pageRun, patch, setVideos) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const all = (fn, ...args) => Promise.all(windows.map(({ win }) => pageRun(win.webContents, fn, ...args)));
  const mode = process.env.DRIFT_RENDER_MODE;
  const launch = Number(process.env.DRIFT_TESTRENDERPERF);
  const windowsCreatedMs = Date.now() - launch;
  await Promise.all(windows.map(({ win }) => new Promise(resolve => {
    if (win.webContents.isLoadingMainFrame()) win.webContents.once('did-finish-load', resolve);
    else resolve();
  })));
  const startup = await all((launch) => {
    const nav = performance.getEntriesByType('navigation')[0];
    if (!nav.loadEventEnd) throw Error('Renderer still loading');
    const proto = WebGLRenderingContext.prototype, draw = proto.drawArrays;
    window.sceneDraws = 0;
    proto.drawArrays = function (...args) {
      if (this.canvas.id === 'c') {
        window.sceneDraws++;
        if (window.frameTimes) window.frameTimes.push(performance.now());
      }
      return draw.apply(this, args);
    };
    window.appUI.closePanel();
    const navigationMs = Math.round(performance.timeOrigin - launch);
    return { width: innerWidth, height: innerHeight, navigationMs, loadMs: navigationMs + Math.round(nav.loadEventEnd) };
  }, launch);
  if (!windows.length) throw Error('No scene windows');
  if (mode === '--startup') return { windowsCreatedMs, startup, ok: true };
  await wait(1500);
  if (mode === '--lsd-mirror') {
    patch({ mode: 'mirror', palette: 'content', sysShader: 'lsd', sysShaderStrength: 1, sysShaderScope: 'all', cat: false, quality: 1 });
    try {
      for (const { win } of windows) { win.setIgnoreMouseEvents(true); win.showInactive(); }
      setVideos([process.env.DRIFT_PERF_CLIP]);
      await wait(2500);
      await all(() => {
        window.__lsdTimes = [];
        window.__lsdUploads = 0;
        window.__rootMut = 0;
        window.__playEvs = [];
        const v = document.querySelector('#v');
        const t0 = performance.now();
        for (const tp of ['playing', 'seeking', 'seeked', 'waiting', 'stalled']) {
          v.addEventListener(tp, () => window.__playEvs.push([tp, Math.round(performance.now() - t0), +v.currentTime.toFixed(3)]));
        }
        for (const P of [WebGLRenderingContext.prototype, typeof WebGL2RenderingContext !== 'undefined' ? WebGL2RenderingContext.prototype : null]) {
          if (!P || P.__lsdHooked) continue;
          P.__lsdHooked = true;
          const origDraw = P.drawArrays;
          P.drawArrays = function (...a) {
            if (this.canvas && this.canvas.id === 'sysShaderMotion' && window.__lsdTimes) window.__lsdTimes.push(performance.now());
            return origDraw.apply(this, a);
          };
          const origSub = P.texSubImage2D;
          P.texSubImage2D = function (...a) {
            if (this.canvas && this.canvas.id === 'sysShaderMotion') window.__lsdUploads++;
            return origSub.apply(this, a);
          };
        }
        window.__mo = new MutationObserver(() => { window.__rootMut++; });
        window.__mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
      });
      app.getAppMetrics();
      const t0 = Date.now();
      const perWin = await all(async () => {
        const v = document.querySelector('#v'), mCv = document.querySelector('#sysShaderMotion');
        const start = performance.now(), q0 = v.getVideoPlaybackQuality();
        window.__lsdTimes = []; window.__lsdUploads = 0; window.__rootMut = 0; window.__playEvs = [];
        await new Promise((r) => setTimeout(r, 6000));
        const ms = performance.now() - start, q1 = v.getVideoPlaybackQuality();
        const times = window.__lsdTimes.slice();
        window.__lsdTimes = null;
        let maxGap = 0, maxGapAt = 0;
        const gaps = [];
        for (let i = 1; i < times.length; i++) {
          const g = times[i] - times[i - 1];
          gaps.push(g);
          if (g > maxGap) { maxGap = g; maxGapAt = Math.round(times[i] - start); }
        }
        gaps.sort((a, b) => a - b);
        return {
          win: [innerWidth, innerHeight],
          glCanvas: mCv ? [mCv.width, mCv.height] : null,
          glEngaged: document.documentElement.dataset.sysShaderGl === '1',
          video: [v.videoWidth, v.videoHeight],
          vidFrames: q1.totalVideoFrames - q0.totalVideoFrames,
          vidDropped: q1.droppedVideoFrames - q0.droppedVideoFrames,
          lsdFps: +(times.length * 1000 / ms).toFixed(1),
          lsdUploads: window.__lsdUploads,
          p95GapMs: gaps.length ? +gaps[Math.ceil(gaps.length * 0.95) - 1].toFixed(1) : null,
          maxGapMs: +maxGap.toFixed(1),
          maxGapAtMs: maxGapAt,
          gapsOver33ms: gaps.filter((g) => g > 33.5).length,
          gapsOver50ms: gaps.filter((g) => g > 50).length,
          rootStyleMuts: window.__rootMut,
          playEvs: window.__playEvs,
        };
      });
      const metrics = app.getAppMetrics();
      const ms = Date.now() - t0;
      const cpu = (type) => +metrics.reduce((sum, m) => sum + (!type || type === m.type ? m.cpu.percentCPUUsage : 0), 0).toFixed(2);
      const workingSetMiB = Math.round(metrics.reduce((sum, m) => sum + m.memory.workingSetSize, 0) / 1024);
      return {
        ms, cpu: cpu(), rendererCpu: cpu('Tab'), gpuProcessCpu: cpu('GPU'), workingSetMiB, windows: perWin,
        ok: perWin.every((w) => w.glEngaged && w.video[0] === 1920 && w.vidFrames > 0 && w.lsdFps > 0),
      };
    } finally { for (const { win } of windows) if (!win.isDestroyed()) win.hide(); }
  }
  if (mode === '--native' || mode === '--4k' || mode === '--scaling') {
    const scaling = mode === '--scaling';
    const sample = async (phase) => {
      const settledVideo = phase === 'video' && process.env.DRIFT_SCALING_SETTLED === '1';
      await wait(scaling ? (settledVideo ? 14000 : 2500) : 1500);
      if (scaling) require('fs').writeFileSync(require('path').join(process.env.DRIFT_SHOTS, phase), String(Date.now()));
      const vhWc = app.__driftVideoHost && app.__driftVideoHost.webContents();
      const vh0 = vhWc ? await pageRun(vhWc, () => window.__videoHostStats ? window.__videoHostStats() : null).catch(() => null) : null;
      const res = await all(async (duration) => {
        const v = document.querySelector('#v'), vg = document.querySelector('#videoGpu'), sg = document.querySelector('#sceneGpu'), canvas = document.querySelector('#c');
        const useGpu = !!(vg && vg.style.display === 'block');
        const useSceneGpu = !!(sg && sg.style.display === 'block');
        const start = performance.now(), q = v.getVideoPlaybackQuality(), rate = v.playbackRate;
        const g0 = useGpu ? +(vg.dataset.frames || 0) : 0;
        const sg0 = useSceneGpu ? +(sg.dataset.frames || 0) : 0;
        window.frameTimes = [];
        await new Promise(resolve => setTimeout(resolve, duration));
        const ms = performance.now() - start, times = window.frameTimes, end = v.getVideoPlaybackQuality();
        window.frameTimes = null;
        const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
        const gpuNow = !!(vg && vg.style.display === 'block');
        const sceneGpuNow = !!(sg && sg.style.display === 'block');
        const gpuFrames = gpuNow ? Math.max(0, +(vg.dataset.frames || 0) - g0) : 0;
        const sceneGpuFrames = sceneGpuNow ? Math.max(0, +(sg.dataset.frames || 0) - sg0) : 0;
        const gpuSize = gpuNow && +vg.dataset.fw > 0 ? [+vg.dataset.fw, +vg.dataset.fh] : null;
        return { canvas: [canvas.width, canvas.height],
          fps: sceneGpuNow ? +(sceneGpuFrames * 1000 / ms).toFixed(1) : +(times.length * 1000 / ms).toFixed(1),
          p95: gaps.length ? +gaps[Math.ceil(gaps.length * 0.95) - 1].toFixed(1) : null,
          sharedVideo: gpuNow, sharedScene: sceneGpuNow,
          video: gpuNow ? gpuSize : (v.paused ? null : [v.videoWidth, v.videoHeight]),
          frames: gpuNow ? gpuFrames : (end.totalVideoFrames - q.totalVideoFrames),
          dropped: gpuNow ? 0 : (end.droppedVideoFrames - q.droppedVideoFrames),
          rate: [rate, v.playbackRate], time: +v.currentTime.toFixed(3),
          events: window.playEvents?.splice(0) };
      }, scaling ? 8000 : 4000);
      const vhWc1 = app.__driftVideoHost && app.__driftVideoHost.webContents();
      if (vh0 && vhWc1) {
        const vh1 = await pageRun(vhWc1, () => window.__videoHostStats ? window.__videoHostStats() : null).catch(() => null);
        if (vh1 && res.length && res[0].sharedVideo) {
          res[0].dropped = Math.max(0, vh1.dropped - vh0.dropped);
          res[0].hostFrames = Math.max(0, vh1.frames - vh0.frames);
        }
      }
      return res;
    };
    patch({ quality: 1, cat: false, mode: scaling ? 'mirror' : 'span', scene: process.env.DRIFT_PERF_SCENE || (scaling ? 'silk' : 'aurora') });
    try {
      for (const { win } of windows) { win.setIgnoreMouseEvents(true); win.showInactive(); }
      const scene = await sample('silk');
      await all(() => {
        window.playEvents = [];
        const v = document.querySelector('#v'), start = performance.now();
        for (const type of ['playing', 'seeking', 'seeked', 'waiting']) v.addEventListener(type, () => {
          window.playEvents.push([type, Math.round(performance.now() - start), +v.currentTime.toFixed(3)]);
        });
      });
      patch({ mode: 'mirror' });
      setVideos([process.env.DRIFT_PERF_CLIP]);
      const mirror = await sample('video');
      if (scaling) return { startup, windowsCreatedMs, displays: windows.map(w => w.key), scene, mirror,
        ok: scene.every(s => s.fps > 0) && mirror.every(s => s.video?.[0] === 1920 && s.frames > 0) };
      patch({ mode: 'mix', perDisplay: Object.fromEntries(windows.map(({ key }, i) => [key, i ? 'aurora' : 'video'])) });
      const mix = await sample();
      const width = mode === '--4k' ? 3840 : 1920;
      return { scene, mirror, mix, ok: scene.every(s => s.fps > 0) && mirror.every(s => s.video?.[0] === width && s.frames > 0)
        && mix.every((s, i) => i ? s.fps > 0 : s.video && s.frames > 0) };
    } finally { for (const { win } of windows) if (!win.isDestroyed()) win.hide(); }
  }
  if (mode === '--heavy') {
    patch({ dashboard: true });
    await wait(500);
    const loads = await all(async () => {
      const waitFor = async test => {
        const end = performance.now() + 60000;
        while (!test()) {
          if (performance.now() > end) throw Error('Timed out waiting for ' + test);
          await new Promise(resolve => setTimeout(resolve, 25));
        }
      };
      const completed = () => document.querySelectorAll('#vgrid [data-i] .th i:not(:empty)').length;
      const ctx = CanvasRenderingContext2D.prototype, draw = ctx.drawImage;
      let copies = 0;
      ctx.drawImage = function (source, ...args) {
        if (source instanceof HTMLVideoElement && this.canvas.width === 320 && this.canvas.height === 180) copies++;
        return draw.call(this, source, ...args);
      };
      try {
        const start = performance.now();
        window.appUI.openTab('media');
        await waitFor(() => completed() >= 10);
        const firstTenMs = Math.round(performance.now() - start);
        window.appUI.closePanel();
        const before = copies;
        await new Promise(resolve => setTimeout(resolve, 2000));
        const hiddenCopies = copies - before;
        window.appUI.openTab('media');
        await waitFor(() => completed() === 320);
        const firstPass = copies;
        const reopen = performance.now();
        document.querySelector('#vfolders .vf').click();
        await waitFor(() => document.querySelector('#vcrumb b') && completed() === 320);
        return { firstTenMs, hiddenCopies, firstPass, reopenCopies: copies - firstPass, reopenMs: Math.round(performance.now() - reopen) };
      } finally { ctx.drawImage = draw; }
    });
    // A real directory change must still rebuild the retained grid.
    const fs = require('fs'), path = require('path');
    const media = path.join(process.env.DRIFT_USERDATA, '..', 'media');
    fs.linkSync(path.join(media, '1.mp4'), path.join(media, '321.mp4'));
    const added = await all(async () => {
      const ctx = CanvasRenderingContext2D.prototype, draw = ctx.drawImage;
      let copies = 0;
      ctx.drawImage = function (source, ...args) {
        if (source instanceof HTMLVideoElement && this.canvas.width === 320 && this.canvas.height === 180) copies++;
        return draw.call(this, source, ...args);
      };
      try {
        const start = performance.now();
        document.querySelector('#vfolders .vf').click();
        while (document.querySelectorAll('#vgrid [data-i] .th i:not(:empty)').length !== 321) {
          if (performance.now() - start > 30000) throw Error('New clip missing after refresh');
          await new Promise(resolve => setTimeout(resolve, 25));
        }
        const pictures = [...document.querySelectorAll('#vgrid [data-i] .th')].filter(el => el.style.backgroundImage).length;
        return { copies, pictures, ms: Math.round(performance.now() - start) };
      } finally { ctx.drawImage = draw; }
    });
    return { loads, added, ok: loads.every(x => x.hiddenCopies <= 4 && x.reopenCopies === 0)
      && added.every(x => x.copies >= 1 && x.copies <= 4 && x.pictures === 321) };
  }
  if (mode === '--visible') {
    const { win } = windows[0];
    win.setBounds({ ...win.getBounds(), width: 640, height: 360 });
    win.showInactive();
    try {
      await wait(1000);
      const pacing = await pageRun(win.webContents, async () => {
        window.frameTimes = [];
        await new Promise(resolve => setTimeout(resolve, 5000));
        const times = window.frameTimes;
        window.frameTimes = null;
        const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
        const percentile = p => +gaps[Math.ceil(gaps.length * p) - 1]?.toFixed(2);
        return { width: innerWidth, height: innerHeight, draws: times.length,
          medianMs: percentile(0.5), p95Ms: percentile(0.95), maxMs: percentile(1), over33ms: gaps.filter(t => t > 33.33).length };
      });
      return { startup, pacing, ok: pacing.draws > 1 };
    } finally { win.hide(); }
  }
  if (['--cycles', '--clips', '--reload'].includes(mode)) {
    const clients = windows.map(({ win }) => win.webContents.debugger);
    for (const client of clients) client.attach();
    const samples = [];
    const snapshot = async (cycles) => {
      await wait(750);
      const pages = await Promise.all(clients.map(async client => {
        await client.sendCommand('HeapProfiler.collectGarbage');
        const { nodes, jsEventListeners } = await client.sendCommand('Memory.getDOMCounters');
        const { usedSize } = await client.sendCommand('Runtime.getHeapUsage');
        return { nodes, jsEventListeners, heapMiB: +(usedSize / 1048576).toFixed(2) };
      }));
      const metrics = app.getAppMetrics();
      const mib = type => Math.round(metrics.reduce((sum, m) => sum + (!type || type === m.type ? m.memory.workingSetSize : 0), 0) / 1024);
      samples.push({ cycles, pages, totalMiB: mib(), tabsMiB: mib('Tab'), gpuMiB: mib('GPU') });
    };
    patch({ dashboard: true });
    await snapshot(0);
    const count = mode === '--reload' ? 100 : 50;
    for (let i = 1; i <= count; i++) {
      await all(() => { window.appUI.openTab('media'); });
      if (mode !== '--cycles') await all(async (reload) => {
        if (reload) document.querySelector('#vfolders .vf').click();
        const end = performance.now() + 12000;
        while (!document.querySelector('#vcrumb b') || document.querySelectorAll('#vgrid [data-i] .th i:not(:empty)').length !== 32) {
          if (performance.now() > end) throw Error('Expected 32 completed thumbnails');
          await new Promise(resolve => setTimeout(resolve, 25));
        }
      }, mode === '--reload' && i > 1);
      await wait(120);
      await all(() => { window.appUI.closePanel(); });
      await wait(80);
      if ([1, 10, 25, 50, 75, 100].includes(i)) await snapshot(i);
    }
    if (mode === '--reload') {
      await wait(5000);
      await snapshot('idle');
    }
    for (const client of clients) client.detach();
    return { windowsCreatedMs, startup, samples, ok: true };
  }
  const sample = async () => {
    await wait(1000);
    await all(() => { window.sceneDraws = 0; });
    app.getAppMetrics();
    const start = Date.now();
    await wait(4000);
    const metrics = app.getAppMetrics();
    const ms = Date.now() - start;
    const draws = await all(() => window.sceneDraws);
    const cpu = (type) => +metrics.reduce((sum, m) => sum + (!type || type === m.type ? m.cpu.percentCPUUsage : 0), 0).toFixed(2);
    const workingSetMiB = Math.round(metrics.reduce((sum, m) => sum + m.memory.workingSetSize, 0) / 1024);
    return { ms, draws, cpu: cpu(), rendererCpu: cpu('Tab'), gpuProcessCpu: cpu('GPU'), workingSetMiB };
  };
  const active = await sample();
  patch({ dashboard: true });
  await wait(500);
  await all(() => { window.appUI.openTab('media'); });
  const covered = await sample();
  return { startup, active, covered, ok: windows.length > 0 && active.draws.every(n => n > 0) && covered.draws.every(n => n === 0) };
};

if (require.main === module) {
  const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'drift-render-'));
  const args = process.argv.slice(2);
  const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile'), DRIFT_SHOTS: path.join(dir, 'shots'),
    DRIFT_RENDER_MODE: args.find(a => a.startsWith('--')) || '',
    DRIFT_FAKE_DISPLAYS: args.includes('2') ? '2' : '0', DRIFT_HIDDEN: '1', DRIFT_MUTE: '1' };
  fs.mkdirSync(env.DRIFT_USERDATA);
  const folders = [];
  if (['--native', '--4k', '--lsd-mirror'].includes(env.DRIFT_RENDER_MODE)) {
    const size = env.DRIFT_RENDER_MODE === '--4k' ? '3840x2160' : '1920x1080';
    env.DRIFT_PERF_CLIP = path.join(dir, 'motion.mp4');
    const vf = env.DRIFT_RENDER_MODE === '--lsd-mirror' ? 'testsrc2=s=' + size + ':r=60:d=15,hue=H=t*1.2' : 'testsrc2=s=' + size + ':r=60:d=15';
    require('child_process').execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', vf,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', env.DRIFT_PERF_CLIP], { windowsHide: true });
  }
  if (['--clips', '--reload', '--heavy'].includes(env.DRIFT_RENDER_MODE)) {
    const heavy = env.DRIFT_RENDER_MODE === '--heavy';
    const media = path.join(dir, 'media'), clip = path.join(media, '1.mp4');
    fs.mkdirSync(media);
    require('child_process').execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', heavy ? 'testsrc2=s=1920x1080:r=24:d=2' : 'testsrc2=s=320x180:r=5:d=2', '-c:v', 'libx264', clip], { windowsHide: true });
    for (let i = 2; i <= (heavy ? 320 : 32); i++) fs.linkSync(clip, path.join(media, i + '.mp4'));
    folders.push(media);
  }
  fs.writeFileSync(path.join(env.DRIFT_USERDATA, 'settings.json'), JSON.stringify({ settingsVersion: 7, video: { foldersInit: true, folders } }));
  delete env.ELECTRON_RUN_AS_NODE;
  const electron = require('electron');
  env.DRIFT_TESTRENDERPERF = String(Date.now());
  const result = spawnSync(electron, [path.join(__dirname, '..')], { env, timeout: ['--heavy', '--reload'].includes(env.DRIFT_RENDER_MODE) ? 90000 : 45000, encoding: 'utf8' });
  const line = result.stdout?.split('\n').find(s => s.includes('[render-perf]'));
  console.log(line || result.error || result.stderr);
  process.exitCode = result.status !== 0 || !line ? 1 : 0;
}
