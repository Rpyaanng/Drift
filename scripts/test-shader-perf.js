/* Drift — GPU-synced 4K shader performance & compilation benchmark.
 *
 * Measures actual GPU execution time (ms/frame) for every WebGL scene shader in renderer/shaders.js
 * and the full multi-pass WebGL2 pipeline in renderer/shader-overlay.js, and verifies GLSL compile/link
 * health for SHADER_TAIL_PLAIN, SHADER_TAIL, and all 30 system shaders in renderer/sys-shaders.js.
 *
 * Usage:
 *   node scripts/test-shader-perf.js [--res=3840x2160] [--iters=12] [--sys-iters=24] [--scenes-only] [--sys-only]
 *
 * Note: Uses a 1x1 gl.readPixels() barrier to drain Chromium/ANGLE's GPU command queue
 * (gl.finish() on offscreen canvases returns early without waiting for GPU completion).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (prefix, fallback) => {
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};

const [W, H] = argVal('--res=', '3840x2160').split('x').map((n) => Math.max(64, parseInt(n, 10) || 1920));
const sceneIters = Math.max(2, parseInt(argVal('--iters=', '12'), 10) || 12);
const sysIters = Math.max(2, parseInt(argVal('--sys-iters=', '24'), 10) || 24);
const scenesOnly = args.includes('--scenes-only');
const sysOnly = args.includes('--sys-only');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-shader-perf-'));
const cleanup = () => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} };

const rootUrl = 'file:///' + ROOT.replace(/\\/g, '/');
const htmlPath = path.join(tmpDir, 'bench.html');
const mainPath = path.join(tmpDir, 'bench-main.js');

const html = `<!doctype html>
<html>
<body>
<div id="sysShaderFx"></div>
<canvas id="c" width="128" height="128"></canvas>
<script src="${rootUrl}/renderer/shaders.js"></script>
<script src="${rootUrl}/renderer/sims.js"></script>
<script src="${rootUrl}/renderer/sys-shaders.js"></script>
<script>
const { ipcRenderer } = require('electron');
const fs = require('fs');

const W = ${W}, H = ${H};
const SCENE_ITERS = ${sceneIters}, SYS_ITERS = ${sysIters};
const RUN_SCENES = ${!sysOnly};
const RUN_SYS = ${!scenesOnly};

function benchScenes() {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const gl = cv.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const mkTex = (w, h, data) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return t;
  };
  const dataTex = mkTex(64, 64, new Uint8Array(64 * 64 * 4));
  const specBytes = new Uint8Array(64 * 2 * 4);
  for (let i = 0; i < 128; i++) { specBytes[i * 4] = i < 64 ? 90 : 128; specBytes[i * 4 + 3] = 255; }
  const specTex = mkTex(64, 2, specBytes);
  const wpBytes = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < wpBytes.length; i++) wpBytes[i] = (i * 37) & 255;
  const wpTex = mkTex(256, 256, wpBytes);

  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, window.SHADER_VERT);
  gl.compileShader(vs);

  const px = new Uint8Array(4);
  const errors = [];
  const results = [];
  const seenSrc = new Set();

  // Warm up GPU boost clocks with 20 frames of fog before timed runs
  const warmFs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(warmFs, window.SHADER_HEAD + window.SCENE_SRC.fog + (window.SHADER_TAIL_PLAIN || window.SHADER_TAIL));
  gl.compileShader(warmFs);
  const warmP = gl.createProgram();
  gl.attachShader(warmP, vs); gl.attachShader(warmP, warmFs); gl.bindAttribLocation(warmP, 0, 'a'); gl.linkProgram(warmP);
  if (gl.getProgramParameter(warmP, gl.LINK_STATUS)) {
    gl.useProgram(warmP); gl.viewport(0, 0, W, H);
    gl.uniform2f(gl.getUniformLocation(warmP, 'uRes'), W, H);
    gl.uniform4f(gl.getUniformLocation(warmP, 'uView'), 0, 0, 1, 1);
    gl.uniform1f(gl.getUniformLocation(warmP, 'uAspect'), W / H);
    gl.uniform1f(gl.getUniformLocation(warmP, 'uBright'), 1);
    for (let i = 0; i < 20; i++) { gl.uniform1f(gl.getUniformLocation(warmP, 'uTime'), 47 + i * 0.05); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }
  gl.deleteShader(warmFs); gl.deleteProgram(warmP);

  for (const sc of window.SCENES) {
    if (sc.game) continue;
    const src = window.SCENE_SRC[sc.id];
    if (!src || seenSrc.has(src)) continue;
    seenSrc.add(src);

    const tComp0 = performance.now();
    const fsSh = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fsSh, window.SHADER_HEAD + src + (window.SHADER_TAIL_PLAIN || window.SHADER_TAIL));
    gl.compileShader(fsSh);
    const p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fsSh); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    const ok = gl.getProgramParameter(p, gl.LINK_STATUS);
    const compMs = +(performance.now() - tComp0).toFixed(1);
    if (!ok) {
      errors.push({ id: sc.id, mode: 'plain', error: gl.getShaderInfoLog(fsSh) || gl.getProgramInfoLog(p) });
      gl.deleteShader(fsSh); gl.deleteProgram(p);
      continue;
    }

    // Also verify visualizer overlay tail compiles cleanly
    const fsOv = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fsOv, window.SHADER_HEAD + src + window.SHADER_TAIL);
    gl.compileShader(fsOv);
    if (!gl.getShaderParameter(fsOv, gl.COMPILE_STATUS)) {
      errors.push({ id: sc.id, mode: 'overlay', error: gl.getShaderInfoLog(fsOv) });
    }
    gl.deleteShader(fsOv);

    gl.useProgram(p);
    gl.viewport(0, 0, W, H);
    const u = (n) => gl.getUniformLocation(p, n);
    gl.uniform2f(u('uRes'), W, H);
    gl.uniform4f(u('uView'), 0, 0, 1, 1);
    gl.uniform1f(u('uAspect'), W / H);
    gl.uniform3f(u('uAudio'), 0.3, 0.25, 0.2);
    gl.uniform1f(u('uBright'), 1);
    gl.uniform3f(u('uC0'), 0.02, 0.04, 0.1);
    gl.uniform3f(u('uC1'), 0.05, 0.25, 0.35);
    gl.uniform3f(u('uC2'), 0.14, 0.75, 0.54);
    gl.uniform3f(u('uC3'), 0.72, 0.55, 1.0);
    gl.uniform1f(u('uReact'), 0.7);
    gl.uniform1f(u('uBeat'), 0.5);
    gl.uniform4f(u('uBeatAge'), 0.3, 1.2, 2.4, 3.8);
    gl.uniform1f(u('uATime'), 10.0);
    gl.uniform1f(u('uOverlay'), 0);

    if (u('uLocal')) gl.uniform3f(u('uLocal'), 12, 34, 56);
    if (u('uWpTex')) {
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, wpTex);
      gl.uniform1i(u('uWpTex'), 2);
      gl.uniform4f(u('uWp0'), 1, 16 / 9, 0, 1);
      gl.uniform4f(u('uWp1'), 0, 0, 0.3, 0.6);
      gl.uniform4f(u('uWp2'), 1, 0.6, 0.5, 0.5);
      gl.uniform4f(u('uWp3'), 0.5, 0.5, 0.3, 0.4);
      gl.uniform4f(u('uWp4'), 0.3, 0.3, 0, 0.3);
      gl.uniform4f(u('uWp5'), 0.2, 0.2, 1.1, 1.05);
      gl.uniform4f(u('uWp6'), 1, 0.1, 0.1, 0);
      gl.uniform2f(u('uWpMouse'), 0, 0);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dataTex); gl.uniform1i(u('uData'), 0);
    // Use the same simulation snapshot as the picker. An empty texture hides
    // the work on active cells and paths. Keep setup outside the GPU timing.
    if (window.SIMS[sc.id]) {
      const sim = new window.SIMS[sc.id](W / H);
      sim.update(47);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sim.w, sim.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, sim.data);
      gl.uniform2f(u('uDataSize'), sim.w, sim.h);
    }
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, specTex); gl.uniform1i(u('uSpec'), 1);
    const uTime = u('uTime');
    for (let i = 0; i < 3; i++) { gl.uniform1f(uTime, 47 + i * 0.1); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now();
    for (let i = 0; i < SCENE_ITERS; i++) { gl.uniform1f(uTime, 47 + i * 0.05); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const msPerFrame = +((performance.now() - t0) / SCENE_ITERS).toFixed(3);
    results.push({ id: sc.id, compMs, msPerFrame });
    gl.deleteShader(fsSh);
    gl.deleteProgram(p);
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return { results: results.sort((a, b) => b.msPerFrame - a.msPerFrame), errors };
}

function benchSysShaders() {
  const code = fs.readFileSync(${JSON.stringify(path.join(ROOT, 'renderer', 'shader-overlay.js'))}, 'utf8');
  const cv = document.createElement('canvas');
  cv.id = 'gl'; cv.width = W; cv.height = H;
  document.body.appendChild(cv);
  const fakeVid = document.createElement('video');
  fakeVid.id = 'feed';
  Object.defineProperty(fakeVid, 'readyState', { value: 4 });
  Object.defineProperty(fakeVid, 'videoWidth', { value: W });
  Object.defineProperty(fakeVid, 'videoHeight', { value: H });
  document.body.appendChild(fakeVid);

  const wrapped = code.replace(
    'initWebGL();',
    \`window.__BENCH_OV = {
      initWebGL, drawFrame, getParams,
      setState(id, opts) { curParams = getParams(id, 1.0, opts); paramsRev++; },
      setupTex(w, h, data) {
        gl.bindTexture(gl.TEXTURE_2D, videoTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
        texAllocW = videoW = w; texAllocH = videoH = h;
        winW = w; winH = h;
        canvas.width = w; canvas.height = h;
        hasFrame = true;
      },
      getGl() { return gl; },
      oilFloat() { return oilFloatSupported; },
    }; return; initWebGL();\`
  );
  window.shaderOverlay = { on: () => {}, status: () => {} };
  eval(wrapped);
  const ov = window.__BENCH_OV;
  ov.initWebGL();
  const gl = ov.getGl();

  const srcData = new Uint8Array(W * H * 4);
  for (let i = 0; i < srcData.length; i += 4) { srcData[i] = (i * 13) & 255; srcData[i + 1] = (i * 29) & 255; srcData[i + 2] = (i * 7) & 255; srcData[i + 3] = 255; }
  ov.setupTex(W, H, srcData);

  const tests = [
    ['oil', {}],
    ['halftone_default', { _id: 'halftone' }],
    ['halftone_overlap', { _id: 'halftone', spread: 1.5, detail: 0.8 }],
    ['superhot', { glow: 1.0 }],
    ['superhot_hue', { _id: 'superhot', mode: 'hue', glow: 1.0 }],
    ['censored', {}],
    ['flat', {}],
    ['sketch', {}],
    ['manga', {}],
    ['manga_color', { _id: 'manga', mode: 'color' }],
    ['lsd', {}],
    ['pixel', {}],
    ['lowres', {}],
    ['custom_all', { _id: 'custom', sharpen: 0.5, bloom: 0.5, grain: 0.5, vignette: 0.5 }],
    ['neonpink', {}],
    ['crt', {}],
    ['vhs', {}],
  ];

  const results = [];
  const errors = [];
  const px = new Uint8Array(4);
  for (const [label, opts] of tests) {
    const id = opts._id || label;
    try {
      ov.setState(id, opts);
      for (let i = 0; i < 4; i++) ov.drawFrame(false);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t0 = performance.now();
      for (let i = 0; i < SYS_ITERS; i++) ov.drawFrame(false);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const msPerFrame = +((performance.now() - t0) / SYS_ITERS).toFixed(3);
      results.push({ id: label, msPerFrame, ...(id === 'oil' ? { sepFloat: ov.oilFloat() } : {}) });
    } catch (e) {
      errors.push({ id: label, error: String(e) });
    }
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext();

  // Also verify every shader in sys-shaders.js compiles & draws with gl.getError() === 0
  const c2 = document.getElementById('c');
  const ctx2 = c2.getContext('2d');
  ctx2.fillStyle = '#cc3322'; ctx2.fillRect(0, 0, 128, 128);
  let sysCompiled = 0;
  for (const s of window.DriftSysShaders.list) {
    if (s.id === 'off') continue;
    try {
      window.DriftSysShaders.apply(s.id, 1, 'all', {});
      window.DriftSysShaders.onSceneFrame(c2);
      sysCompiled++;
    } catch (e) {
      errors.push({ id: 'sys:' + s.id, error: String(e) });
    }
  }
  const glCv = document.getElementById('sysShaderMotion');
  const sgl = glCv ? (glCv.getContext('webgl2') || glCv.getContext('webgl')) : null;
  const sysGlErr = sgl ? sgl.getError() : 0;
  if (sysGlErr !== 0) errors.push({ id: 'sysGlErr', error: String(sysGlErr) });

  return { results: results.sort((a, b) => b.msPerFrame - a.msPerFrame), sysCompiled, errors };
}

const out = { res: W + 'x' + H, sceneIters: SCENE_ITERS, sysIters: SYS_ITERS };
let allErrs = [];
if (RUN_SCENES) {
  const s = benchScenes();
  out.sceneCount = s.results.length;
  out.scenesTop15 = s.results.slice(0, 15);
  const algorithms = new Set(window.SCENES.filter(sc => sc.group === 'algo').map(sc => sc.id));
  out.algorithms = s.results.filter(sc => algorithms.has(sc.id));
  out.scenesSlowestCompile = [...s.results].sort((a, b) => b.compMs - a.compMs).slice(0, 8);
  allErrs = allErrs.concat(s.errors);
}
if (RUN_SYS) {
  const y = benchSysShaders();
  out.sysShaders = y.results;
  out.sysCompiled = y.sysCompiled;
  allErrs = allErrs.concat(y.errors);
}
out.errors = allErrs;
out.ok = allErrs.length === 0;
ipcRenderer.send('bench-done', JSON.stringify(out));
</script>
</body>
</html>`;

const mainSrc = `'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    show: false, width: 800, height: 600,
    webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
  });
  ipcMain.once('bench-done', (_, json) => {
    console.log('[shader-perf] ' + json);
    app.quit();
  });
  win.loadFile(${JSON.stringify(htmlPath)});
});
`;

fs.writeFileSync(htmlPath, html);
fs.writeFileSync(mainPath, mainSrc);

const electronBin = require('electron');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronBin, [mainPath], {
  cwd: ROOT,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let outBuf = '';
let errBuf = '';
child.stdout.on('data', (d) => { outBuf += d.toString(); });
child.stderr.on('data', (d) => { errBuf += d.toString(); });

const timer = setTimeout(() => {
  try { child.kill(); } catch {}
  cleanup();
  console.error('[shader-perf] timed out after 90s');
  process.exit(1);
}, 90000);

child.on('close', (code) => {
  clearTimeout(timer);
  cleanup();
  const line = outBuf.split(/\r?\n/).find((l) => l.startsWith('[shader-perf] '));
  if (!line) {
    console.error('[shader-perf] failed (code ' + code + '):\n' + errBuf.slice(-2000));
    process.exit(1);
  }
  console.log(line);
  try {
    const parsed = JSON.parse(line.slice('[shader-perf] '.length));
    process.exit(parsed.ok ? 0 : 1);
  } catch {
    process.exit(1);
  }
});
