/* Drift — the scenes' pictures: the picker's tiles and Scene Slots' reels, in any palette, at once.
   Every scene's colour is an affine function of the palette's four colours: scene = k + w0·C0 + w1·C1 + w2·C2 + w3·C3, k and
   each w a picture of its own (checked for every scene and many palettes by scripts/scene-pics.js: the same to the last bit).
   So each scene is drawn ahead, once, as those five pictures (renderer/scenes/<id>.png, stacked top to bottom: k, w0..w3),
   and here they're summed for the palette that's on, then rolled off and dithered as the live scene is (shaders.js main).
   It's one tiny draw a scene, where drawing it live meant building its shader (slow, and in a second WebGL context) first.
   Each term is kept in 8 bits on a curve like the scene's own roll-off, y = v / (1 + a·v), with `a` the least that fits that
   term's brightest pixel (renderer/scenes/terms.js, window.SCENE_TERMS: id -> five a's), so dark gradients keep their steps.
     const c = window.driftScenePics.composer(window.SCENE_TERMS, (id) => `scenes/${id}.png`)
     await c.ready; c.render(colors); c.copy(canvas.getContext('2d'), id)       // (colors: four [r, g, b], 0..1)
   bake(ids) draws the five pictures for each scene (WebGL2, float): scripts/scene-pics.js. */
(() => {
  const W = 256, H = 144, N = 5, TIME = 47;       // (the picture's size and moment: what the picker always drew)
  const A0 = 0.18;                                // (the scenes' own roll-off: the curve, where the term fits under it)
  const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }';
  const HASH = 'float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }';

  function program(gl, fs) {
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram(), f = mk(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, mk(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, f); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('scene-pics: ' + (gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p)));
    return p;
  }
  function triangle(gl) {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  function texture(gl, filter) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  // ---------- the summing, in the app ----------
  // All the scenes into one tall canvas (scene i in rows i·H.., top down), and copied from there into each picture's own canvas
  // (copy). No image made and loaded in between: a picture changes in one go, where a new image each time flickered while it
  // loaded.
  const COMPOSE = `precision highp float;
uniform sampler2D uT;
uniform vec3 uC0, uC1, uC2, uC3;
uniform float uA[5];
uniform vec2 uOrg;               // (where this scene's picture starts in the tall canvas)
${HASH}
vec3 term(vec2 fc, int j, float a){       // term j, off its curve (row 0 of the picture at the top)
  vec3 y = texture2D(uT, vec2(fc.x / ${W}.0, (float(j) * ${H}.0 + ${H}.0 - fc.y) / ${H * N}.0)).rgb;
  return y / max(1.0 - a * y, 1e-4);
}
void main(){
  vec2 fc = gl_FragCoord.xy - uOrg;
  vec3 col = term(fc, 0, uA[0]) + uC0 * term(fc, 1, uA[1]) + uC1 * term(fc, 2, uA[2]) + uC2 * term(fc, 3, uA[3]) + uC3 * term(fc, 4, uA[4]);
  col = col / (1.0 + 0.18 * col);
  col += (hash21(fc + fract(${TIME}.0)) - 0.5) / 255.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;
  function composer(terms, src) {
    const ids = Object.keys(terms), n = ids.length, idx = Object.fromEntries(ids.map((id, i) => [id, i]));
    // Compact 2D grid atlas (e.g. 2048x864 for 48 scenes instead of 256x6912) to stay well below WebGL max renderbuffer height
    const COLS = Math.min(8, Math.max(1, n)), ROWS = Math.ceil(n / COLS);
    const cv = document.createElement('canvas'); cv.width = W * COLS; cv.height = H * ROWS;
    const gl = cv.getContext('webgl', { antialias: false, alpha: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    if (!gl) return null;
    const p = program(gl, COMPOSE); gl.useProgram(p); triangle(gl);
    const U = (k) => gl.getUniformLocation(p, k), uA = U('uA'), uOrg = U('uOrg'), uC = [0, 1, 2, 3].map((i) => U('uC' + i));
    gl.uniform1i(U('uT'), 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const tex = {}, drawn = {};
    const pos = (id) => { const i = idx[id]; return [i % COLS, Math.floor(i / COLS)]; };
    const c = {
      W, H, loaded: false,
      has: (id) => !!tex[id],
      ready: (async () => {
        // Bounded concurrency (6 at a time) avoids a 48-way simultaneous PNG decode burst on the main/decoder threads
        let next = 0;
        const worker = async () => {
          while (next < ids.length) {
            const id = ids[next++];
            const img = new Image(); img.src = src(id);
            try { await img.decode(); } catch { continue; }
            tex[id] = texture(gl, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
          }
        };
        await Promise.all(Array.from({ length: Math.min(6, ids.length) }, worker));
        c.loaded = true;
      })(),
      paint(id, cols) {       // one scene, in these colours (four [r, g, b], 0..1), into its place
        if (!tex[id]) return false;
        const [gx, gy] = pos(id), x = gx * W, y = (ROWS - 1 - gy) * H;       // (drawn bottom-up)
        gl.viewport(x, y, W, H); gl.uniform2f(uOrg, x, y);
        gl.bindTexture(gl.TEXTURE_2D, tex[id]); gl.uniform1fv(uA, terms[id]);
        sceneColors(id, cols).forEach((k, i) => i < 4 && gl.uniform3f(uC[i], k[0], k[1], k[2]));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return (drawn[id] = true);
      },
      render(cols) { for (const id of ids) c.paint(id, cols); },       // every scene (a few ms for all)
      copy(ctx, id) { if (!drawn[id]) return false; const [gx, gy] = pos(id); ctx.drawImage(cv, gx * W, gy * H, W, H, 0, 0, W, H); return true; },       // a scene's picture into a 2D canvas of W × H
      pixels(id, cols) {       // (scripts/scene-pics.js: checked against the scene drawn live) bottom-up rows, as readPixels gives them
        c.paint(id, cols); const [gx, gy] = pos(id), o = new Uint8Array(W * H * 4);
        gl.readPixels(gx * W, (ROWS - 1 - gy) * H, W, H, gl.RGBA, gl.UNSIGNED_BYTE, o); return o;
      },
      dispose() {
        for (const id of Object.keys(tex)) { gl.deleteTexture(tex[id]); delete tex[id]; }
        gl.deleteProgram(p);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        cv.width = cv.height = 0;
      },
    };
    return c;
  }

  // ---------- the drawing ahead (scripts/scene-pics.js): WebGL2, float, so nothing's lost before the five are kept ----------
  async function bake(ids) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const gl = cv.getContext('webgl2', { antialias: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('scene-pics: no float drawing here');
    const target = (fmt, type) => {
      const t = texture(gl, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, fmt, W, H, 0, gl.RGBA, type, null);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return fb;
    };
    const fFloat = target(gl.RGBA32F, gl.FLOAT), fByte = target(gl.RGBA8, gl.UNSIGNED_BYTE);
    triangle(gl);
    const mkData = () => { const t = texture(gl, gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return t; };
    const dataT = mkData(), specT = mkData(), spec = new Uint8Array(64 * 2 * 4);
    for (let i = 0; i < 128; i++) { spec[i * 4] = i < 64 ? 0 : 128; spec[i * 4 + 3] = 255; }       // (no sound: the spectrum flat, the waveform level)
    gl.bindTexture(gl.TEXTURE_2D, specT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, spec);
    const tail = window.SHADER_TAIL, at = tail.indexOf('void main');
    const RAW = tail.slice(0, at) + 'void main(){ vec2 uv = uView.xy + (gl_FragCoord.xy / uRes) * uView.zw; vec2 p = (uv - 0.5) * vec2(uAspect, 1.0); gl_FragColor = vec4(scene(uv, p), 1.0); }';
    const Z = [0, 0, 0], O = [1, 1, 1], BASES = [[Z, Z, Z, Z], [O, Z, Z, Z], [Z, O, Z, Z], [Z, Z, O, Z], [Z, Z, Z, O]];
    const out = {};
    for (const id of ids) {
      const prog = (t) => { const p = program(gl, window.SHADER_HEAD + window.SCENE_SRC[id] + t); gl.useProgram(p); return (n) => gl.getUniformLocation(p, n); };
      const setup = (U) => {
        let sm = null; if (window.SIMS[id]) { sm = new window.SIMS[id](16 / 9); sm.update(TIME); }
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dataT);
        if (sm) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sm.w, sm.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, sm.data); gl.uniform2f(U('uDataSize'), sm.w, sm.h); }
        gl.uniform1i(U('uData'), 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, specT); gl.uniform1i(U('uSpec'), 1); gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(U('uRes'), W, H); gl.uniform4f(U('uView'), 0, 0, 1, 1); gl.uniform1f(U('uAspect'), 16 / 9); gl.uniform1f(U('uTime'), TIME);
        gl.uniform1f(U('uBright'), 1); gl.uniform4f(U('uBeatAge'), 99, 99, 99, 99);
        if (id === 'flipclock') gl.uniform3f(U('uLocal'), 10, 24, 30);
      };
      const draw = (U, cols, fb, Arr, type) => {
        cols.forEach((c, i) => gl.uniform3f(U('uC' + i), ...c));
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, W, H); gl.drawArrays(gl.TRIANGLES, 0, 3);
        const o = new Arr(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, type, o); return o;
      };
      const U = prog(RAW); setup(U);
      const B = BASES.map((c) => draw(U, c, fFloat, Float32Array, gl.FLOAT));
      const T = B.map((b, j) => (j ? b.map((v, i) => v - B[0][i]) : b));       // k, then each colour's own part
      const a = T.map((t) => { let mx = 0; for (let i = 0; i < t.length; i++) if (i % 4 !== 3 && t[i] > mx) mx = t[i]; return Math.max(A0, +(1 - 0.995 / mx).toFixed(4)); });
      const pic = document.createElement('canvas'); pic.width = W; pic.height = H * N;
      const x = pic.getContext('2d'), img = x.createImageData(W, H * N);
      T.forEach((t, j) => {
        for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {       // (read bottom-up; kept top-down, the picture the right way up)
          const s = (r * W + c) * 4, d = (((j + 1) * H - 1 - r) * W + c) * 4;
          for (let ch = 0; ch < 3; ch++) { const v = Math.max(0, t[s + ch]); img.data[d + ch] = Math.min(255, Math.round(v / (1 + a[j] * v) * 255)); }
          img.data[d + 3] = 255;
        }
      });
      x.putImageData(img, 0, 0);
      const live = (cols) => { const U2 = prog(tail); setup(U2); return draw(U2, sceneColors(id, cols), fByte, Uint8Array, gl.UNSIGNED_BYTE); };       // (the scene as the app draws it: to check the pictures against)
      out[id] = { png: pic.toDataURL('image/png'), a, live };
    }
    return out;
  }

  window.driftScenePics = { W, H, composer, bake };
})();
