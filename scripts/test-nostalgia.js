// node scripts/test-nostalgia.js — hidden WebGL smoke test and 1080p draw timings.
const fs = require('fs'), path = require('path'), os = require('os');
const { pathToFileURL } = require('url');
if (!process.versions.electron) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const r = require('child_process').spawnSync(require('electron'), [__filename], { env, stdio: 'inherit', timeout: 90000 });
  process.exit(r.status ?? 1);
}
const { app, BrowserWindow, ipcMain } = require('electron');
function check() {
  const send = (m) => require('electron').ipcRenderer.send('report', m);
  try {
    const cv = document.createElement('canvas'), sheet = document.createElement('canvas');
    cv.width = 1920; cv.height = 1080; sheet.width = 1440; sheet.height = 1890;
    const ctx = sheet.getContext('2d'), gl = cv.getContext('webgl', { antialias: false, alpha: false });
    const details = document.createElement('canvas');
    details.width = 840; details.height = 840;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) send({ log: gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([180,0,0,255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    const scenes = SCENES.filter(s => s.group === 'retro');
    if (scenes.length !== 7) throw Error('Expected seven scenes');
    for (const [index, { id, fps }] of scenes.entries()) {
      const prog = gl.createProgram();
      for (const [kind, src] of [[gl.VERTEX_SHADER, SHADER_VERT], [gl.FRAGMENT_SHADER, SHADER_HEAD + SCENE_SRC[id] + SHADER_TAIL]]) {
        const sh = gl.createShader(kind); gl.shaderSource(sh, src); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(id + gl.getShaderInfoLog(sh));
        gl.attachShader(prog, sh);
      }
      gl.bindAttribLocation(prog, 0, 'a'); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      const u = name => gl.getUniformLocation(prog, name);
      gl.uniform4f(u('uView'), 0, 0, 1, 1); gl.uniform2f(u('uRes'), 1920, 1080);
      gl.uniform1f(u('uAspect'), 16/9); gl.uniform1f(u('uBright'), 1);
      const palette = colors => sceneColors(id, colors.map(hex => hex.slice(1).match(/../g).map(s => parseInt(s,16)/255)))
        .forEach((rgb, i) => gl.uniform3fv(u('uC'+i), rgb));
      palette(PALETTES.aurora.c);
      const time = u('uTime'), draw = t => { gl.uniform1f(time, t); gl.drawArrays(gl.TRIANGLES, 0, 3); };
      const capture = i => {
        const x = i*480, y = index*270;
        ctx.drawImage(cv, x, y, 480, 270);
        return ctx.getImageData(x, y, 480, 270).data;
      };
      const different = (a,b) => a.some((v,i) => Math.abs(v-b[i]) > 6);
      gl.uniform3f(u('uLocal'), 23, 59, 59.9);
      draw(47); const quiet = capture(0);
      palette(['#040816', '#0b3a52', '#63071c', '#b58cff']);
      draw(47);
      if (!different(quiet,capture(1))) throw Error(id + ' ignored accent change');
      palette(PALETTES.aurora.c);
      if (id === 'flipclock') {
        gl.uniform3f(u('uLocal'), 0, 0, 0.2); draw(47); const mid = capture(2);
        gl.uniform3f(u('uLocal'), 0, 0, 1); draw(47); const after = capture(2);
        if (!different(quiet,mid) || !different(mid,after)) throw Error('Midnight flip failed');
        gl.uniform3f(u('uLocal'), 23, 59, 59.9);
      }
      gl.uniform1f(u('uReact'), 1); gl.uniform1f(u('uBeat'), 0.8); gl.uniform3f(u('uAudio'), 0.5, 0.4, 0.3);
      draw(47); const loud = capture(2);
      if (id === 'glowstars') details.getContext('2d').drawImage(cv, 270, 260, 840, 540, 0, 300, 840, 540);
      if (id === 'bounce') {
        details.getContext('2d').drawImage(cv, 920, 620, 840, 300, 0, 0, 840, 300);
        // The disc and top edge should just touch both walls, then move away.
        for (const t of [227, 467]) {
          draw(t);
          const x = t === 227 ? 1919 : 0, y = t === 227 ? 1079 : 0;
          const row = new Uint8Array(1920*4), column = new Uint8Array(1080*4);
          gl.readPixels(0,y,1920,1,gl.RGBA,gl.UNSIGNED_BYTE,row);
          gl.readPixels(x,0,1,1080,gl.RGBA,gl.UNSIGNED_BYTE,column);
          const lit = a => a.some((v,i) => i%4 !== 3 && v > 135);
          if (!lit(row) || !lit(column)) throw Error('Missed corner at ' + t);
        }
      }
      if (!different(quiet,loud)) throw Error(id + ' did not respond');
      const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      sync();
      const start = performance.now();
      for (let i=0; i<30; i++) draw(47+i/fps);
      sync();
      const ms = (performance.now()-start)/30;
      send({ log: id + ' ' + ms.toFixed(2) + ' ms/draw, target ' + fps + ' fps (' + (1000/fps).toFixed(1) + ' ms)' });
      palette(PALETTES.sunset.c);
      gl.uniform3f(u('uLocal'), 14, 7, 2);
      draw(id === 'bounce' ? 227 : 31); capture(1);
      palette(PALETTES.ocean.c);
      gl.uniform3f(u('uLocal'), 16, 28, 2);
      draw(id === 'bounce' ? 227.35 : 39.86); capture(2);
      if (gl.getError() !== gl.NO_ERROR) throw Error(id + ' WebGL error');
    }
    send({ png: sheet.toDataURL().split(',')[1], details: details.toDataURL().split(',')[1] });
  } catch (e) { send({ error: e.stack }); }
}
app.whenReady().then(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-retro-'));
  const html = path.join(dir, 'check.html'), png = path.join(dir, 'check.png');
  const src = pathToFileURL(path.resolve(__dirname, '../renderer/shaders.js')).href;
  fs.writeFileSync(html, '<script src="'+src+'"></script><script>('+check.toString()+')()</script>');
  const w = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false } });
  ipcMain.on('report', (_, m) => {
    if (m.log) console.log(m.log);
    if (m.error) { console.error(m.error); app.exit(1); }
    if (m.png) {
      fs.writeFileSync(path.join(dir, 'details.png'), Buffer.from(m.details, 'base64'));
      fs.writeFileSync(png, Buffer.from(m.png, 'base64')); console.log(png); app.exit(0);
    }
  });
  w.loadFile(html);
});
