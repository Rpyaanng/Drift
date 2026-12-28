/* Drift — per-monitor renderer: WebGL scene + control panel */
(async () => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const api = window.drift;
  // Hub colours can override the scene accent. Keep both properties together, even before init resolves.
  window.driftSetAccent = (el, accent) => {
    if (!accent) {
      el.style.removeProperty('--accent');
      el.style.removeProperty('--on-accent');
      return;
    }
    const light = luminance(accent) + .05, dark = luminance('#0b0d13') + .05;
    el.style.setProperty('--accent', accent);
    el.style.setProperty('--on-accent', light / dark >= 1.05 / light ? '#0b0d13' : '#fff');
  };
  const init = await api.init();
  let S = init.state;
  window.driftHouse.setPreferences(S.sfx);
  const syncHolidays = window.mountHolidays(api);
  const me = { key: init.key, index: init.index, bounds: init.bounds, union: init.union, peers: init.peers || [], displays: init.displays || [] };
  const liveDisplays = () => (Array.isArray(S.displays) && S.displays.length ? S.displays : me.displays);
  let winIsFull = false, winIsMax = false, winMonitor = 0, mediaFull = false;
  // The keyboard shortcuts that can be changed (Settings → Shortcuts; changed ones in S.keys, main.js keys), with the keys they
  // come with. vid: only while a video is on. A key is kept as KeyboardEvent.key, a letter in lower case (normKey).
  const KEY_ACTS = [
    { id: 'panel', name: 'Show controls', def: ['h'] },
    { id: 'play', name: 'Play / pause', def: [' '] },
    { id: 'back', name: 'Back 5 seconds', def: ['ArrowLeft'] },       // (nothing to move through, a scene or a page: previous / next)
    { id: 'fwd', name: 'Forward 5 seconds', def: ['ArrowRight'] },
    { id: 'prev', name: 'Previous', def: [','] },
    { id: 'next', name: 'Next', def: ['n'] },
    { id: 'volUp', name: 'Volume up', def: ['ArrowUp'] },
    { id: 'volDown', name: 'Volume down', def: ['ArrowDown'] },
    { id: 'colour', name: 'Next colour', def: ['p'] },
    { id: 'shader', name: 'Quick shader menu', def: ['g'] },
    { id: 'clock', name: 'Clock', def: ['c'] },
    { id: 'breathing', name: 'Breathing guide', def: ['b'] },
    { id: 'full', name: 'Full screen', def: ['f'], vid: true },
    { id: 'subs', name: 'Subtitles on / off', def: ['s'], vid: true },
    { id: 'subTrack', name: 'Next subtitle track', def: ['v'], vid: true },
    { id: 'subEarlier', name: 'Subtitles earlier', def: ['z'], vid: true },
    { id: 'subLater', name: 'Subtitles later', def: ['x'], vid: true },
  ];
  const FIXED_KEYS = ['Escape', 'Tab', 'F11', 'Enter'];       // (and 1–9: a scene)
  const FIXED_SAY = { Escape: 'opens the menu or leaves Drift', Tab: 'shows the controls', F11: 'makes the window full screen', Enter: 'presses what is picked' };
  const normKey = (k) => (k.length === 1 ? k.toLowerCase() : k);
  const keysOf = (id) => { const o = (S.keys || {})[id]; return Array.isArray(o) ? o : (KEY_ACTS.find((a) => a.id === id) || { def: [] }).def; };
  const keyLabel = (k) => ({ ' ': 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', PageUp: 'Page Up', PageDown: 'Page Down' }[k] || (k.length === 1 ? k.toUpperCase() : k));
  const keyHint = (id) => (keysOf(id).length ? ` (${keyLabel(keysOf(id)[0])})` : '');       // for a button's title
  // the breathing guide's rhythms, in seconds: in, hold, out, rest (the same table as main.js BREATH, which times the tones)
  const BREATH = { relax: [4, 2, 6, 2], box: [4, 4, 4, 4], '478': [4, 7, 8, 0], even: [5, 0, 5, 0] };
  // Is this screen showing HDR right now? (Windows' HDR switch for this monitor.) The main process is told, and told again if it changes.
  const hdrQuery = matchMedia('(dynamic-range: high)');
  const myHdr = () => (init.fakeHdr ? init.fakeHdr === '1' : hdrQuery.matches);
  const tellHdr = () => api.cmd({ type: 'hdr', on: myHdr() });
  const PRESETS = [
    { id: 'pads', name: 'Warm Pads', desc: 'Slow, soft chords' },
    { id: 'space', name: 'Deep Space', desc: 'Low drones, wide and dark' },
    { id: 'bells', name: 'Crystal Bells', desc: 'Sparse chimes with long echoes' },
    { id: 'dawn', name: 'Morning Light', desc: 'Bright, airy and hopeful' },
    { id: 'dusk', name: 'Velvet Dusk', desc: 'Warm felt keys & drifting shimmer' },
    { id: 'loop', name: 'My loop', desc: 'Made in Music maker' },
  ];

  // The cats: main.js decides which screen each one is on (they wander, get shooed, and gather); this shows the ones on this
  // screen. catAt[k] is cat k's screen.
  const CAT_MAX = 12;
  const CAT_NAMES = ['Miso', 'Pebble', 'Biscuit', 'Mochi', 'Juniper', 'Tofu', 'Pickle', 'Clover', 'Noodle', 'Saffron', 'Ziggy', 'Marble'];       // one each, never shared
  const catCount = () => (S.catsUnlocked ? Math.max(1, Math.min(CAT_MAX, Math.round(+S.catCount || 3))) : 1);       // one cat, till "meow" is typed in Settings
  let catAt = Array.isArray(init.cats) ? init.cats : [];

  // ---------- WebGL ----------
  function hex(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
  function makeRenderer(canvas, opts) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', ...opts });
    if (!gl) return null;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // Programs build in the background where the browser allows it (the heavier scenes take a moment to compile),
    // keyed by GLSL source so all 12 game rooms sharing SCENE_SRC.blackjack reuse a single compiled program.
    const progs = {}, pending = {};
    const par = gl.getExtension('KHR_parallel_shader_compile');
    let vertSh = null;
    const finish = (srcKey) => {
      const { p, vs, fs } = pending[srcKey]; delete pending[srcKey];
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        for (const sh of [vs, fs]) if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.log('SHADER ERROR ' + gl.getShaderInfoLog(sh));
        console.log('scene failed: ' + gl.getProgramInfoLog(p));
        gl.deleteShader(fs); gl.deleteProgram(p);
        return (progs[srcKey] = null);
      }
      gl.detachShader(p, fs); gl.deleteShader(fs);
      const u = {};
      for (const n of ['uRes', 'uView', 'uAspect', 'uTime', 'uTurn', 'uLocal', 'uAudio', 'uBright', 'uC0', 'uC1', 'uC2', 'uC3',
        'uData', 'uDataSize', 'uSpec', 'uReact', 'uBeat', 'uBeatAge', 'uATime', 'uOverlay',
        'uWpTex', 'uWp0', 'uWp1', 'uWp2', 'uWp3', 'uWp4', 'uWp5', 'uWp6', 'uWpMouse']) u[n] = gl.getUniformLocation(p, n);
      return (progs[srcKey] = { p, u, c: {} });
    };
    const get = (id, withOverlay = false) => {
      const src = SCENE_SRC[id];
      if (!src) return null;
      const tail = (!withOverlay && typeof SHADER_TAIL_PLAIN === 'string') ? SHADER_TAIL_PLAIN : SHADER_TAIL;
      const srcKey = (withOverlay ? '1:' : '0:') + src;
      if (srcKey in progs) return progs[srcKey];
      if (!pending[srcKey]) {
        const mk = (type, s) => { const sh = gl.createShader(type); gl.shaderSource(sh, s); gl.compileShader(sh); return sh; };
        const vs = vertSh || (vertSh = mk(gl.VERTEX_SHADER, SHADER_VERT)), fs = mk(gl.FRAGMENT_SHADER, SHADER_HEAD + src + tail);
        const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, fs); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
        pending[srcKey] = { p, vs, fs };
      }
      if (par && !gl.getProgramParameter(pending[srcKey].p, par.COMPLETION_STATUS_KHR)) return undefined;
      return finish(srcKey);
    };
    let lastOk = null, lastProg = null, lastW = 0, lastH = 0;
    const mkTex = () => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      return t;
    };
    const dataTex = mkTex(), specTex = mkTex(), wpTex = mkTex(), specBytes = new Uint8Array(64 * 2 * 4);
    let lastSim = null, lastVer = -1, lastSimW = 0, lastSimH = 0, specSized = false;
    let wpLoaded = false, wpAspect = 16 / 9;
    const WP_FIT = { cover: 0, contain: 1, stretch: 2 };
    const WP_PART = { off: 0, dust: 1, snow: 2, embers: 3, stars: 4 };
    const setWallpaper = (img) => {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, wpTex);
      if (!img) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        wpLoaded = false; wpAspect = 16 / 9;
        gl.activeTexture(gl.TEXTURE0);
        return;
      }
      let src = img;
      const w = img.naturalWidth || img.width || 1, h = img.naturalHeight || img.height || 1;
      const maxDim = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096);
      if (w > maxDim || h > maxDim) {
        const sc = maxDim / Math.max(w, h);
        const c2 = document.createElement('canvas');
        c2.width = Math.max(1, Math.round(w * sc));
        c2.height = Math.max(1, Math.round(h * sc));
        const c2Ctx = c2.getContext('2d');
        c2Ctx.imageSmoothingEnabled = true;
        c2Ctx.imageSmoothingQuality = 'high';
        c2Ctx.drawImage(img, 0, 0, c2.width, c2.height);
        src = c2;
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      wpLoaded = true;
      wpAspect = w / Math.max(1, h);
      gl.activeTexture(gl.TEXTURE0);
    };
    return {
      gl,
      setWallpaper,
      warm: (id) => { if (SCENE_SRC[id]) get(id, S.overlay !== 'none'); },       // (start building a scene now, in the background, to draw it later without a stall: Scene Slots' reveal)
      // returns false when it couldn't draw this scene yet (still building); `exact` = draw nothing rather than the last scene
      draw(id, o, exact) {
        const withOv = !!(o.overlay > 0);
        let pr = get(id, withOv);
        if (pr === null) pr = get('aurora', withOv);
        if (!pr) { if (exact || !lastOk) return false; pr = lastOk; } else lastOk = pr;
        if (canvas.width !== lastW || canvas.height !== lastH) { gl.viewport(0, 0, canvas.width, canvas.height); lastW = canvas.width; lastH = canvas.height; }
        if (pr.p !== lastProg) { gl.useProgram(pr.p); lastProg = pr.p; }
        const u = pr.u, c = pr.c;
        if (u.uRes && (c.rw !== canvas.width || c.rh !== canvas.height)) { c.rw = canvas.width; c.rh = canvas.height; gl.uniform2f(u.uRes, canvas.width, canvas.height); }
        const v0 = o.view[0], v1 = o.view[1], v2 = o.view[2], v3 = o.view[3];
        if (u.uView && (c.v0 !== v0 || c.v1 !== v1 || c.v2 !== v2 || c.v3 !== v3)) { c.v0 = v0; c.v1 = v1; c.v2 = v2; c.v3 = v3; gl.uniform4f(u.uView, v0, v1, v2, v3); }
        if (u.uAspect && c.asp !== o.aspect) { c.asp = o.aspect; gl.uniform1f(u.uAspect, o.aspect); }
        if (u.uTime) gl.uniform1f(u.uTime, o.time);
        if (u.uTurn) gl.uniform1f(u.uTurn, o.turn);
        if (u.uLocal) {
          const d = new Date(o.wall);
          gl.uniform3f(u.uLocal, d.getHours(), d.getMinutes(), d.getSeconds() + d.getMilliseconds() / 1000);
        }
        if (u.uAudio) {
          const a0 = o.audio[0], a1 = o.audio[1], a2 = o.audio[2];
          if (c.a0 !== a0 || c.a1 !== a1 || c.a2 !== a2) { c.a0 = a0; c.a1 = a1; c.a2 = a2; gl.uniform3f(u.uAudio, a0, a1, a2); }
        }
        if (u.uBright && c.br !== o.bright) { c.br = o.bright; gl.uniform1f(u.uBright, o.bright); }
        const cs = sceneColors(id, o.colors);
        if (u.uC0 && (c.c00 !== cs[0][0] || c.c01 !== cs[0][1] || c.c02 !== cs[0][2])) { c.c00 = cs[0][0]; c.c01 = cs[0][1]; c.c02 = cs[0][2]; gl.uniform3f(u.uC0, cs[0][0], cs[0][1], cs[0][2]); }
        if (u.uC1 && (c.c10 !== cs[1][0] || c.c11 !== cs[1][1] || c.c12 !== cs[1][2])) { c.c10 = cs[1][0]; c.c11 = cs[1][1]; c.c12 = cs[1][2]; gl.uniform3f(u.uC1, cs[1][0], cs[1][1], cs[1][2]); }
        if (u.uC2 && (c.c20 !== cs[2][0] || c.c21 !== cs[2][1] || c.c22 !== cs[2][2])) { c.c20 = cs[2][0]; c.c21 = cs[2][1]; c.c22 = cs[2][2]; gl.uniform3f(u.uC2, cs[2][0], cs[2][1], cs[2][2]); }
        if (u.uC3 && (c.c30 !== cs[3][0] || c.c31 !== cs[3][1] || c.c32 !== cs[3][2])) { c.c30 = cs[3][0]; c.c31 = cs[3][1]; c.c32 = cs[3][2]; gl.uniform3f(u.uC3, cs[3][0], cs[3][1], cs[3][2]); }
        // simulation state (Sorting / Life / Maze) on texture unit 0 — skipped for scenes that don't use uData
        if (u.uData) {
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dataTex);
          if (o.sim && (o.sim !== lastSim || o.sim.version !== lastVer)) {
            if (o.sim.w === lastSimW && o.sim.h === lastSimH) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, o.sim.w, o.sim.h, gl.RGBA, gl.UNSIGNED_BYTE, o.sim.data);
            else { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, o.sim.w, o.sim.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, o.sim.data); lastSimW = o.sim.w; lastSimH = o.sim.h; }
            lastSim = o.sim; lastVer = o.sim.version;
          }
          if (!c.dataSet) { c.dataSet = true; gl.uniform1i(u.uData, 0); }
          if (o.sim && u.uDataSize && (c.dsw !== o.sim.w || c.dsh !== o.sim.h)) { c.dsw = o.sim.w; c.dsh = o.sim.h; gl.uniform2f(u.uDataSize, o.sim.w, o.sim.h); }
        }
        // live spectrum + waveform on unit 1 (skipped when unused by shader or both reactivity & overlay are off)
        if (u.uSpec) {
          if (!specSized || o.react > 0 || o.overlay) {
            gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, specTex);
            const sp = o.spec;
            let specNew = !specSized;
            for (let i = 0; i < 128; i++) {
              const a = specBytes[i * 4], b = specBytes[i * 4 + 1];
              specBytes[i * 4] = sp ? sp[i] : (i < 64 ? 0 : 128); specBytes[i * 4 + 1] = i < 64 && o.peak ? o.peak[i] : 0; specBytes[i * 4 + 3] = 255;
              if (specBytes[i * 4] !== a || specBytes[i * 4 + 1] !== b) specNew = true;
            }
            if (specNew && specSized) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 2, gl.RGBA, gl.UNSIGNED_BYTE, specBytes);
            else if (specNew) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, specBytes); specSized = true; }
          }
          if (!c.specSet) { c.specSet = true; gl.uniform1i(u.uSpec, 1); }
        }
        const reactVal = o.react || 0;
        if (u.uReact && c.react !== reactVal) { c.react = reactVal; gl.uniform1f(u.uReact, reactVal); }
        const beatVal = o.beat || 0;
        if (u.uBeat && c.beat !== beatVal) { c.beat = beatVal; gl.uniform1f(u.uBeat, beatVal); }
        if (u.uBeatAge) {
          const ba = o.beatAge;
          const b0 = ba ? ba[0] : 99, b1 = ba ? ba[1] : 99, b2 = ba ? ba[2] : 99, b3 = ba ? ba[3] : 99;
          if (c.b0 !== b0 || c.b1 !== b1 || c.b2 !== b2 || c.b3 !== b3) { c.b0 = b0; c.b1 = b1; c.b2 = b2; c.b3 = b3; gl.uniform4f(u.uBeatAge, b0, b1, b2, b3); }
        }
        const atimeVal = o.atime || 0;
        if (u.uATime && c.atime !== atimeVal) { c.atime = atimeVal; gl.uniform1f(u.uATime, atimeVal); }
        const ovVal = o.overlay || 0;
        if (u.uOverlay && c.ov !== ovVal) { c.ov = ovVal; gl.uniform1f(u.uOverlay, ovVal); }
        if (u.uWpTex) {
          const wp = o.wp || {};
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, wpTex);
          if (!c.wpSet) { c.wpSet = true; gl.uniform1i(u.uWpTex, 2); }
          gl.uniform4f(u.uWp0, wpLoaded ? 1 : 0, wpAspect, WP_FIT[wp.fit] || 0, wp.zoom ?? 1);
          gl.uniform4f(u.uWp1, wp.panX ?? 0, wp.panY ?? 0, wp.drift ?? 0.15, wp.rain ?? 0);
          gl.uniform4f(u.uWp2, WP_PART[wp.particles] || 0, wp.particleAmt ?? 0.5, wp.ripple ?? 0, wp.rays ?? 0);
          gl.uniform4f(u.uWp3, wp.aurora ?? 0, wp.bloom ?? 0, wp.blur ?? 0, wp.chroma ?? 0);
          gl.uniform4f(u.uWp4, wp.crt ?? 0, wp.glitch ?? 0, wp.pixel ?? 0, wp.vignette ?? 0.2);
          gl.uniform4f(u.uWp5, wp.grain ?? 0, wp.tint ?? 0, wp.sat ?? 1, wp.contrast ?? 1);
          gl.uniform4f(u.uWp6, wp.exposure ?? 1, wp.temp ?? 0, wp.hue ?? 0, 0);
          const wm = o.wpMouse || [0, 0];
          gl.uniform2f(u.uWpMouse, wm[0], wm[1]);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return true;
      },
    };
  }

  const canvas = $('#c');
  let R = makeRenderer(canvas);
  // Wallpaper Maker multi-image cache, 2D compositor, and pointer parallax state
  let wpCompKey = '', wpLayersHash = '', wpReq = 0, wpHasComposite = false;
  const wpCache = new Map();       // file -> { img, url, name, w, h, loading }
  const wpComp = document.createElement('canvas');
  const wpCompCtx = wpComp.getContext('2d');
  const wpMouse = [0, 0], wpMouseTarget = [0, 0];
  let wpLiveLayers = null;       // non-null while actively dragging/resizing/rotating a layer for 60 fps feedback
  let wpPreviewRaf = 0;

  function makeWpThumb(img) {
    try {
      const iw = img.naturalWidth || img.width || 1, ih = img.naturalHeight || img.height || 1;
      const sc = Math.min(1, 160 / Math.max(iw, ih));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(iw * sc));
      c.height = Math.max(1, Math.round(ih * sc));
      const tctx = c.getContext('2d');
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', 0.82);
    } catch { return ''; }
  }

  function wpLayerBaseFrac(img, fit, canAsp) {
    const imgAsp = (img.naturalWidth || img.width || 1) / Math.max(1, img.naturalHeight || img.height || 1);
    if (fit === 'cover') return imgAsp > canAsp ? [imgAsp / canAsp, 1] : [1, canAsp / imgAsp];
    return imgAsp > canAsp ? [1, canAsp / imgAsp] : [imgAsp / canAsp, 1];
  }
  function wpDrawRoundedRect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  function composeWallpaper(overrideLayers, forceW, forceH) {
    const wp = S.wallpaper || {};
    const layers = overrideLayers || wpLiveLayers || wp.layers || [];
    if (!layers.length) {
      wpHasComposite = false;
      if (R) R.setWallpaper(null);
      stillKey = '';
      return false;
    }
    const vw = Math.max(1, innerWidth), vh = Math.max(1, innerHeight);
    const dpr = window.devicePixelRatio || 1;
    const maxTex = Math.min(4096, (R && R.gl && R.gl.getParameter(R.gl.MAX_TEXTURE_SIZE)) || 4096);
    let targetW = forceW || Math.max(640, Math.round(vw * dpr));
    let targetH = forceH || Math.max(360, Math.round(targetW * vh / vw));
    if (!forceW && !forceH && (targetW > maxTex || targetH > maxTex)) {
      const sc = maxTex / Math.max(targetW, targetH);
      targetW = Math.max(2, Math.round(targetW * sc));
      targetH = Math.max(2, Math.round(targetH * sc));
    }
    if (wpComp.width !== targetW || wpComp.height !== targetH) { wpComp.width = targetW; wpComp.height = targetH; }
    const ctx = wpCompCtx;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, targetW, targetH);
    const canAsp = targetW / targetH;
    let drewAny = false;
    for (const l of layers) {
      if (!l || l.visible === false || !l.file) continue;
      const rec = wpCache.get(l.file);
      if (!rec || !rec.img) continue;
      const [fw, fh] = wpLayerBaseFrac(rec.img, l.fit || 'contain', canAsp);
      const bw = fw * targetW, bh = fh * targetH;
      const sc = Number.isFinite(+l.scale) ? +l.scale : 1;
      const cx = (0.5 + (+l.x || 0)) * targetW;
      const cy = (0.5 + (+l.y || 0)) * targetH;
      const rot = ((+l.rot || 0) * Math.PI) / 180;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, l.opacity === undefined ? 1 : +l.opacity));
      ctx.globalCompositeOperation = l.blend || 'source-over';
      ctx.translate(cx, cy);
      if (rot) ctx.rotate(rot);
      ctx.scale((l.flipX ? -1 : 1) * sc, (l.flipY ? -1 : 1) * sc);
      const rad = (+l.radius || 0) * Math.min(bw, bh);
      if (rad > 0.5) { wpDrawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, rad); ctx.clip(); }
      ctx.drawImage(rec.img, -bw / 2, -bh / 2, bw, bh);
      ctx.restore();
      drewAny = true;
    }
    ctx.restore();
    wpHasComposite = drewAny;
    if (R) R.setWallpaper(drewAny ? wpComp : null);
    stillKey = '';
    return drewAny;
  }
  function pushWpThumbs() {
    if (!window.WallpaperStudio) return;
    const map = {};
    for (const [file, rec] of wpCache.entries()) {
      if (rec && rec.img) map[file] = { url: rec.url, thumbUrl: rec.thumbUrl || rec.url, name: rec.name, w: rec.w, h: rec.h };
    }
    window.WallpaperStudio.setLayerMedia(map);
  }
  async function syncWallpaperImg() {
    const wp = S.wallpaper || {};
    const layers = Array.isArray(wp.layers) ? wp.layers : [];
    const needed = new Set(layers.map((l) => l.file).filter(Boolean));
    // Evict removed files from cache & free object URLs
    let evicted = false;
    for (const [file, rec] of [...wpCache.entries()]) {
      if (!needed.has(file)) {
        if (rec && rec.url) URL.revokeObjectURL(rec.url);
        wpCache.delete(file);
        evicted = true;
      }
    }
    if (evicted) pushWpThumbs();
    const layersHash = JSON.stringify(layers) + '|' + (wp.imageRev || 0) + '|' + innerWidth + 'x' + innerHeight + '|' + (window.devicePixelRatio || 1);
    if (!layers.length) {
      wpLayersHash = '';
      wpCompKey = '';
      wpLiveLayers = null;
      composeWallpaper([]);
      return;
    }
    // Load any uncached layer images
    const missing = [...needed].filter((f) => !wpCache.has(f));
    if (missing.length) {
      const req = ++wpReq;
      for (const f of missing) wpCache.set(f, { img: null, url: '', name: '', w: 0, h: 0, loading: true });
      await Promise.all(missing.map(async (file) => {
        try {
          const r = await api.readWallpaper(file);
          if (!r || !r.data) { wpCache.delete(file); return; }
          const url = URL.createObjectURL(new Blob([r.data], { type: r.mime || 'image/png' }));
          const img = new Image();
          img.src = url;
          await img.decode();
          if (!wpCache.has(file)) { URL.revokeObjectURL(url); return; }
          wpCache.set(file, { img, url, thumbUrl: makeWpThumb(img), name: r.name || '', w: img.naturalWidth || img.width || 1, h: img.naturalHeight || img.height || 1, loading: false });
        } catch {
          wpCache.delete(file);
        }
      }));
      pushWpThumbs();
      if (req === wpReq) {
        wpLayersHash = layersHash;
        composeWallpaper(wpLiveLayers || layers);
      }
      return;
    }
    if (layersHash !== wpLayersHash && !wpLiveLayers) {
      wpLayersHash = layersHash;
      composeWallpaper(layers);
    }
  }
  addEventListener('resize', () => {
    if (S.wallpaper && (S.wallpaper.layers || []).length) { wpLayersHash = ''; composeWallpaper(); }
  }, { passive: true });
  async function exportWallpaperPng() {
    if (!R) return { ok: false, error: 'WebGL renderer unavailable.' };
    const dpr = window.devicePixelRatio || 1;
    const maxTex = Math.min(4096, (R.gl && R.gl.getParameter(R.gl.MAX_TEXTURE_SIZE)) || 4096);
    let fullW = Math.max(2, Math.round(innerWidth * dpr)), fullH = Math.max(2, Math.round(innerHeight * dpr));
    if (fullW > maxTex || fullH > maxTex) {
      const sc = maxTex / Math.max(fullW, fullH);
      fullW = Math.max(2, Math.round(fullW * sc));
      fullH = Math.max(2, Math.round(fullH * sc));
    }
    if (S.wallpaper && (S.wallpaper.layers || []).length) composeWallpaper(null, fullW, fullH);
    const prevW = canvas.width, prevH = canvas.height;
    canvas.width = fullW; canvas.height = fullH;
    const vp = viewParams(), t = sceneTime();
    const colors = currentColors();
    frameDrawOpts.view = vp.view; frameDrawOpts.aspect = vp.aspect; frameDrawOpts.time = t;
    frameDrawOpts.bright = S.brightness; frameDrawOpts.colors = colors; frameDrawOpts.sim = null;
    frameDrawOpts.react = S.reactivity * 1.6; frameDrawOpts.beat = Math.exp(-frameAge[0] * 4);
    frameDrawOpts.atime = aTime; frameDrawOpts.overlay = OVERLAY_NUM[S.overlay] || 0;
    frameDrawOpts.wp = S.wallpaper; frameDrawOpts.wpMouse = wpMouse;
    R.draw('wallpaper', frameDrawOpts, true);
    const dataUrl = canvas.toDataURL('image/png');
    if (canvas.width !== prevW || canvas.height !== prevH) { canvas.width = prevW; canvas.height = prevH; }
    if (S.wallpaper && (S.wallpaper.layers || []).length) composeWallpaper();
    stillKey = '';
    R.draw('wallpaper', frameDrawOpts, true);
    const b64 = dataUrl.split(',')[1] || '';
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return api.exportWallpaper(bytes);
  }
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { R = makeRenderer(canvas); if (wpHasComposite && R) R.setWallpaper(wpComp); stillKey = ''; lastSceneStill = false; resize(); wakeFrame(); });       // (a fresh canvas: drawn again even if paused)

  const sceneFor = (st) => (st.mode === 'mix' ? (st.perDisplay[me.key] || st.scene) : st.scene);
  let shown = sceneFor(S), fading = false;
  let scenePreview = '';       // (Scene Slots' showcase: a scene just won drawn behind the machine for a moment, without switching to it)
  let webUp = false;       // a Surf page covers this screen (syncWeb): the scene under it isn't drawn
  let bjOn = false;        // the Blackjack table is up on this screen (bjSync)
  let gmOn = '';           // Roulette's or Hold'em's table is up on this screen: which (gmSync)
  const audio = [0, 0, 0], audioTarget = [0, 0, 0];
  const specTarget = new Float32Array(128).fill(0), specNow = new Float32Array(128).fill(0);
  for (let i = 64; i < 128; i++) specTarget[i] = specNow[i] = 128;
  let beats = [0, 0, 0, 0], aTime = 0, aTimeTarget = 0;
  // the overlays' peak caps: each band's highest level lately, which hangs a moment and then falls (green channel of the spectrum row)
  const peakNow = new Float32Array(64), peakHeld = new Float32Array(64); let peakT = 0;
  function tickPeaks(now) {
    const dt = Math.min(0.1, (now - (peakT || now)) / 1000); peakT = now;
    for (let i = 0; i < 64; i++) {
      if (specNow[i] >= peakNow[i]) { peakNow[i] = specNow[i]; peakHeld[i] = 0.4; }
      else if ((peakHeld[i] -= dt) < 0) peakNow[i] = Math.max(specNow[i], peakNow[i] - dt * 255 * Math.min(1.6, -peakHeld[i] * 4 + 0.25));
    }
  }

  // simulation for Sorting / Life / Maze — rebuilt if the scene or the screen shape changes
  let simObj = null, simKey = '';
  function simFor(id, aspect) {
    if (!window.SIMS[id]) return null;
    const key = id + '|' + aspect.toFixed(3);
    if (key !== simKey) { simObj = new window.SIMS[id](aspect); simKey = key; }
    return simObj;
  }

  // Cycle has its own colours. The first entry on each line selects the closest pre-rendered game thumbnail.
  const cycleStops = [
    // Glacial blue through electric violet into a warm sunset.
    ['ocean',    '#020d1c', '#064469', '#20d9ec', '#bcfff1'],
    ['ocean',    '#040925', '#182e86', '#458aff', '#94f3ff'],
    ['lavender', '#100628', '#432089', '#985aff', '#ffc1ff'],
    ['rose',     '#1c0521', '#771460', '#fc50ae', '#ffcdc1'],
    ['sunset',   '#200817', '#8d253b', '#ff6651', '#ffe094'],
    ['ember',    '#190b05', '#773211', '#ffa42f', '#fff2af'],
    // Spring greens cool into deep teal, then a second violet swell breaks into seafoam.
    ['forest',   '#0b1306', '#405719', '#bade48', '#fff4a4'],
    ['aurora',   '#03150f', '#09553d', '#36e694', '#c9ffcb'],
    ['ocean',    '#02101b', '#064761', '#14b8ba', '#97eaff'],
    ['lavender', '#080822', '#242775', '#7169f9', '#9bcfff'],
    ['rose',     '#170821', '#64255f', '#ef77cb', '#ffe2bb'],
    ['lavender', '#0d0c25', '#433675', '#ab97ff', '#ffdaef'],
    ['mono',     '#060f1d', '#284568', '#83c8ff', '#edfaff'],
    ['aurora',   '#021412', '#085050', '#30e4b5', '#c2ffe6'],
  ].map(([game, ...colours]) => ({ game, colours: colours.map(hex) }));
  // Highlights lead the accent, then the shadows follow. Offsets are fractions of one stop.
  const cycleOffsets = [-0.18, -0.1, 0, 0.16];
  const PAL_IDS = Object.keys(PALETTES);
  const rgbOf = {}, rgb = (id) => rgbOf[id] || (rgbOf[id] = PALETTES[id].c.map(hex));       // (worked out once: it's asked for every frame. Read only)
  // "What's playing" (palette 'content'): the colours of whatever you're playing or watching (syncContentPal), eased in from the
  // ones before, with shorter transitions for cuts. With no source, the last ones stay (Aurora before there are any).
  // An active video game comes first, then a page open in Surf or a friend's broadcast, then the song's cover: main.js contentTick
  // sends a small picture every few seconds (contentLive: { from, url, name }, null when none is up).
  let contentFor = null, contentPal = null, contentHex = null, contentFrom = null, contentAt = 0, contentLive = null;
  let contentLuma = null, contentLumaFrom = null, contentMs = 240;
  function currentContentLuma() {
    if (contentLuma === null) return null;
    const e = DriftColors.ease(performance.now() - contentAt, contentMs);
    return e >= 1 || contentLumaFrom === null ? contentLuma : contentLumaFrom + (contentLuma - contentLumaFrom) * e;
  }
  function effectiveBright(beatVal, scene) {
    if (S.palette !== 'content') return S.brightness;
    return S.brightness * DriftColors.brightness(currentContentLuma(), audio, beatVal, S.reactivity, scene);
  }
  const blendColorsBuf = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let customColorsKey = '', customColorsCache = null;
  function currentColors(at, reuse = false) {
    if (S.palette === 'custom' && Array.isArray(S.customColors)) {
      const ck = S.customColors.join(',');
      if (ck !== customColorsKey) { customColorsKey = ck; customColorsCache = S.customColors.map(hex); }
      return customColorsCache;
    }
    if (S.palette === 'content') {
      if (!contentPal) return rgb('aurora');
      const e = DriftColors.ease(performance.now() - contentAt, contentMs);
      if (e >= 1 || !contentFrom) return contentPal;
      if (reuse) {
        for (let j = 0; j < 4; j++) for (let n = 0; n < 3; n++) blendColorsBuf[j][n] = contentFrom[j][n] + (contentPal[j][n] - contentFrom[j][n]) * e;
        return blendColorsBuf;
      }
      return contentFrom.map((c, j) => c.map((v, n) => v + (contentPal[j][n] - v) * e));
    }
    if (S.palette !== 'cycle') return rgb(PALETTES[S.palette] ? S.palette : 'aurora');
    const phase = cyclePhase(at), out = reuse ? blendColorsBuf : [[], [], [], []];
    for (let j = 0; j < 4; j++) {
      const t = phase + cycleOffsets[j], i = Math.floor(t), k = cycleEase(t - i);
      const a = cycleStop(i).colours[j], b = cycleStop(i + 1).colours[j];
      for (let n = 0; n < 3; n++) out[j][n] = a[n] + (b[n] - a[n]) * k;
    }
    return out;
  }
  // Use wall time to keep independent monitor windows in sync.
  const cyclePhase = (at = Date.now()) => at / (1000 * Math.max(5, S.cycleSecs || 30)) % cycleStops.length;
  const cycleStop = (i) => cycleStops[(i + cycleStops.length) % cycleStops.length];
  const cycleEase = (t) => t * t * (3 - 2 * t);
  const customNow = () => (Array.isArray(S.customColors) ? [...S.customColors] : [...PALETTES.aurora.c]);
  function rgbToHsl([r, g, b]) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hslToHex(h, s, l) {
    h = ((h % 1) + 1) % 1;
    const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return toHex([f(0), f(8), f(4)]);
  }
  let thumbTimer = 0;
  // the controls take the palette's main colour, lifted when it is too dim to see on the panel (the Dark palette)
  const accentHex = () => toHex(driftAccentRGB(currentColors()[2]));
  const toHex = (c) => '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  function luminance(colour) {
    const [r, g, b] = hex(colour).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return .2126 * r + .7152 * g + .0722 * b;
  }
  // The accent goes to main too, for Surf's start page, which takes it by default (surf-home.js /api/accent), with the palette's
  // lightest colour as its second (Aurora's two are the start page's own green and lilac). Only a change is sent.
  let accentSent = '', accentDomKey = '', accentLastRgb = null, contentAccentTimer = 0, accentPending = false;
  let coverPal = null;       // the cover's colours while Media's screen shows another app's song (coverColors): they're that screen's, in place of the palette
  function setAccent(force = false) {
    const pc = currentColors(), aRgb = driftAccentRGB(pc[2]), a = toHex(aRgb);
    const b = toHex(pc[3]);
    const mbCols = coverPal || [toHex(pc[0]), toHex(pc[1]), a, b];
    const domKey = a + b + '|' + mbCols.join(',');
    // Defer :root CSS variable updates during fullscreen video when no chrome/overlays using --accent are visible
    const deferDom = !force && S.palette === 'content' && videoOn() && !panel.classList.contains('show') && !settingsDialog.open && !S.clock && !S.breathing && !S.cat && !mbOn;
    if (domKey !== accentDomKey) {
      // In content-aware mode, ignore tiny per-tick color jitter so :root CSS recalcs don't stutter every few seconds
      const minorShift = !force && S.palette === 'content' && !coverPal && accentLastRgb
        && Math.max(Math.abs(aRgb[0] - accentLastRgb[0]), Math.abs(aRgb[1] - accentLastRgb[1]), Math.abs(aRgb[2] - accentLastRgb[2])) < 0.04;
      if (!minorShift) {
        if (deferDom) {
          accentPending = true;
        } else {
          accentPending = false;
          accentDomKey = domKey;
          accentLastRgb = aRgb;
          window.driftSetAccent(document.documentElement, a);
          window.driftHouse.recolor(b);
          const mbSt = $('#mediaBack').style;
          mbSt.setProperty('--mbr0', mbCols[0]); mbSt.setProperty('--mbr1', mbCols[1]); mbSt.setProperty('--mbr2', mbCols[2]); mbSt.setProperty('--mbr3', mbCols[3]);
          if (S.cat && window.Cats && window.Cats.sync) window.Cats.sync(false);
        }
      }
    }
    if (a + b !== accentSent) {
      if (!force && S.palette === 'content' && !coverPal && !deferDom && accentDomKey !== domKey) return;
      accentSent = a + b;
      if (me.index === 0 || isCenter) {
        api.cmd({ type: 'accent', a, b });
        api.chat('flair', { accent: a }).catch(() => {});       // (your card in friends' hub bars wears it too: chat.js setFlair)
      }
      for (const el of document.querySelectorAll('.ptr')) if (el.lastChild) el.style.setProperty('--c', el.classList.contains('self') ? window.driftSelfColor(a) : window.driftPtrColor(el.lastChild.textContent, a));       // everyone's pointer takes the new palette (yours is the accent itself)
    }
  }

  // caption for algorithm scenes (bottom-left of the leftmost screen in Span)
  const algoEl = $('#algo'); let capAt = 0;
  function algoCaption(t, sm) {
    const leftmost = S.mode !== 'span' || me.bounds.x === me.union.x;
    const fn = window.ALGO_LABELS[shown];
    const on = S.algoInfo && leftmost && shown !== 'video' && (sm || fn);
    algoEl.classList.toggle('on', !!on);
    if (!on || performance.now() - capAt < 200) return;
    capAt = performance.now();
    const txt = sm ? sm.label() : fn(t);
    if (algoEl.textContent !== txt) algoEl.textContent = txt;
  }

  const vpOut = { view: [0, 0, 1, 1], aspect: 1 };
  function viewParams() {
    if (S.mode === 'span') {
      const b = me.bounds, U = me.union;
      vpOut.view[0] = (b.x - U.x) / U.width;
      vpOut.view[1] = (U.y + U.height - (b.y + b.height)) / U.height;
      vpOut.view[2] = b.width / U.width;
      vpOut.view[3] = b.height / U.height;
      vpOut.aspect = U.width / U.height;
      return vpOut;
    }
    vpOut.view[0] = 0; vpOut.view[1] = 0; vpOut.view[2] = 1; vpOut.view[3] = 1;
    vpOut.aspect = innerWidth / innerHeight;
    return vpOut;
  }
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const q = Number.isFinite(S.sceneQuality) ? S.sceneQuality : S.quality;
    let w = Math.max(2, Math.round(innerWidth * dpr * q)), h = Math.max(2, Math.round(innerHeight * dpr * q));
    // When a heavy live-GL system shader caps its own backing resolution, avoid rendering #c higher only to downsample it
    if (S.sysShader && S.sysShader !== 'off' && (S.sysShaderStrength ?? 1) > 0.005 && window.DriftSysShaders?.sceneCap) {
      const cap = window.DriftSysShaders.sceneCap(S.sysShader);
      if (cap) {
        const s = Math.min(cap.scale, cap.maxLong / Math.max(w, h));
        if (s < 1) { w = Math.max(2, Math.round(w * s)); h = Math.max(2, Math.round(h * s)); }
      }
    }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; stillKey = ''; }
  }
  addEventListener('resize', resize);
  let dprMql = null;
  function watchDpr() {
    if (dprMql) dprMql.removeEventListener('change', onDprChange);
    dprMql = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprMql.addEventListener('change', onDprChange);
  }
  function onDprChange() {
    watchDpr();
    resize();
    if (S.wallpaper && (S.wallpaper.layers || []).length) { wpLayersHash = ''; composeWallpaper(); }
  }
  watchDpr();

  const sceneTime = () => init.freeze ? 47 : S.frozen ? S.time.base : S.time.base + ((Date.now() - S.time.ref) / 1000) * S.speed;
  // Golden Swirl runs on the scene clock until grabbed. Integrate flicks
  // analytically so a missed frame doesn't change how far the platter coasts.
  const turntable = (() => {
    const cruise = 0.28, limit = 8 * Math.PI;
    let angle = 0, speed = cruise, coast = 0, last = null, drag = null;
    const bound = v => Math.max(-limit, Math.min(limit, v));
    function advance(t) {
      if (last === null) angle = (t - 47) * cruise;
      else if (!drag) {
        const dt = Math.max(0, t - last), decay = Math.exp(-0.85 * dt);
        angle += speed * dt + coast * (1 - decay) / 0.85;
        coast *= decay;
      }
      last = t;
      angle %= 2 * Math.PI;
      return angle;
    }
    function active() {
      return shown === 'goldenswirl' && !webUp && !bcOn && !mbOn && !S.frozen;
    }
    function release(e) {
      if (!drag || (e.pointerId != null && e.pointerId !== drag.id)) return;
      if (e.type === 'pointerup' && e.timeStamp - drag.at < 90) coast = drag.velocity - speed;
      const id = drag.id;
      drag = null;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      canvas.style.cursor = active() ? 'grab' : '';
      last = sceneTime();
    }
    canvas.addEventListener('pointerdown', e => {
      if (!active() || drag || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      advance(sceneTime());
      coast = 0;
      drag = { id: e.pointerId, x: e.clientX, at: e.timeStamp, velocity: 0 };
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag || drag.id !== e.pointerId) return;
      const delta = (drag.x - e.clientX) * 6 / Math.max(1, Math.min(innerWidth, innerHeight));
      const dt = Math.max(4, e.timeStamp - drag.at);
      angle += delta;
      drag.velocity += (bound(delta * 1000 / dt) - drag.velocity) * (1 - Math.exp(-dt / 22));
      drag.x = e.clientX;
      drag.at = e.timeStamp;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, release);
    addEventListener('blur', release);
    canvas.addEventListener('wheel', e => {
      if (!active() || drag || e.ctrlKey) return;
      e.preventDefault();
      advance(sceneTime());
      const pixels = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? innerHeight : 1);
      speed = bound(speed + coast - pixels * 0.023);
      coast = 0;
    }, { passive: false });
    canvas.addEventListener('dblclick', () => {
      if (!active()) return;
      angle = coast = 0;
      speed = cruise;
      last = sceneTime();
    });
    function sync() {
      if (!active()) {
        release({ type: 'cancel' });
        if (shown !== 'goldenswirl') { last = null; speed = cruise; coast = 0; }
      }
      if (!drag) canvas.style.cursor = active() ? 'grab' : '';
    }
    return { advance, sync, fast: () => drag || Math.abs(speed + coast) > 0.5 };
  })();
  const OVERLAY_NUM = { none: 0, bars: 1, wave: 2, halo: 3 };
  const frameAge = [99, 99, 99, 99];
  const frameDrawOpts = { view: [0, 0, 1, 1], aspect: 1, time: 0, audio, bright: 1, colors: null, sim: null, spec: specNow, peak: peakNow, react: 0, beat: 0, beatAge: frameAge, atime: 0, overlay: 0, wp: null, wpMouse };
  // Limit only the scene pass. Cats, controls and audio sampling keep their usual cadence.
  const sceneCaps = new Map(SCENES.filter(s => s.fps).map(s => [s.id, s.fps]));
  let cappedId = '', nextSceneDraw = 0, lastSceneStill = false;
  let nextDraw = 0, covered = false, stillKey = '', rafId = 0, idleTimer = 0, gameBgAt = 0;
  const uncoverCbs = new Set();
  function stopFrame() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = 0; }
  }
  function wakeFrame() {
    if (covered) return;
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = 0; }
    lastSceneStill = false;
    nextDraw = 0;
    if (!rafId) rafId = requestAnimationFrame(frame);
  }
  window.driftFrame = {
    fps: () => Math.min(S.fps, S.sceneFps || S.fps),
    covered: () => covered,
    onUncover: (fn) => { uncoverCbs.add(fn); return () => uncoverCbs.delete(fn); },
  };
  function setCovered(on) {
    on = !!on;
    if (on === covered) return;
    covered = on;
    document.body.classList.toggle('covered', covered);
    if (covered) stopFrame();
    else {
      stillKey = ''; lastSceneStill = false;
      wakeFrame();
      if (window.DriftSysShaders && window.DriftSysShaders.wake) window.DriftSysShaders.wake();
      for (const fn of uncoverCbs) try { fn(); } catch {}
    }
    syncBgTimer(); syncSubsTimer();
  }
  function frame(now) {
    rafId = 0;
    if (covered) return;
    const w = S.web || {}, surfPlays = !!w.audible || !!S.surfVideo || (!!w.open && !!w.stream && !!w.live);
    const bcLive = bcOn && bcList.some((t) => t.live);
    const mediaPlays = (!!S.videoLeader && !S.video.paused) || surfPlays || bcLive || !!S.extVideo || !!S.gameMode;
    if (document.body.dataset.holiday) panel.classList.toggle('holidayStill', mediaPlays || webUp || bcOn);
    const panelShown = panel.classList.contains('show');
    // Dashboard pages cover the viewport: pause hidden WebGL, MediaBack and rAF churn while open.
    const dashCovers = !!S.dashboard && panelShown && panel.classList.contains('open') && !panel.classList.contains('notab');
    const catsQuiet = !S.cat || mediaPlays;
    const surfBcIdle = (webUp || bcOn) && !panelShown && catsQuiet;
    const vidIdle = videoOn() && !panelShown && catsQuiet && !S.breathing;
    const sharedSceneActive = !!(S.sharedScene && shown !== 'video' && !mbOn && !webUp && !bcOn);
    const sharedSceneIdle = sharedSceneActive && !panelShown && catsQuiet && !S.breathing && (!S.clock || mediaPlays);
    const sceneIdle = lastSceneStill && !videoOn() && !sharedSceneActive && !mbOn && !webUp && !bcOn && !panelShown && catsQuiet && !S.breathing && S.palette !== 'cycle' && (!S.clock || mediaPlays);
    const opaqueIdle = surfBcIdle || vidIdle || sharedSceneIdle || sceneIdle || dashCovers;
    if (opaqueIdle) {
      // Sleep the host window's rAF loop while video, Surf, Broadcast, an opaque Dashboard page, or a static scene fills the screen
      if (!idleTimer) idleTimer = setTimeout(() => { idleTimer = 0; if (!covered && !rafId) rafId = requestAnimationFrame(frame); }, 250);
    } else {
      rafId = requestAnimationFrame(frame);
    }
    const iv = opaqueIdle ? 250 : 1000 / Math.min(S.fps, S.sceneFps || S.fps);
    if (!opaqueIdle && now < nextDraw - 2) return;
    nextDraw = now - nextDraw > iv ? now + iv : nextDraw + iv;
    if (!webUp && !bcOn && !dashCovers) {
      const needSpec = !videoOn() && (S.reactivity > 0 || S.overlay !== 'none' || mbOn);
      if (needSpec) {
        for (let i = 0; i < 3; i++) audio[i] += (audioTarget[i] * S.reactivity * 1.6 - audio[i]) * 0.12;
        for (let i = 0; i < 128; i++) specNow[i] += (specTarget[i] - specNow[i]) * (i < 64 ? 0.35 : 0.5);
        aTime += (aTimeTarget - aTime) * 0.15;
        tickPeaks(now);
      } else audio.fill(0);
      if (mbOn) tickMediaBack();
    }
    if (R && shown !== 'video' && !sharedSceneActive && !mbOn && !webUp && !bcOn && !dashCovers) {       // (under Media, Surf, Broadcast, shared scene or full-screen Dashboard the local scene rests)
      const drawId = scenePreview && shown === 'slots' ? scenePreview : shown;
      // Behind game tables, the slow blackjack background haze only needs ~8 fps unless Slots is previewing a won scene
      const isGameBg = !scenePreview && GAME_SCENES.includes(drawId);
      const cap = drawId === 'goldenswirl' && turntable.fast() ? 60 : sceneCaps.get(drawId);
      if (drawId !== cappedId) { cappedId = drawId; nextSceneDraw = 0; lastSceneStill = false; }
      if ((!isGameBg || now - gameBgAt >= 125) && (!cap || now >= nextSceneDraw - 2)) {
        if (cap) {
          const interval = 1000 / cap;
          nextSceneDraw = (now - nextSceneDraw >= interval ? now : nextSceneDraw) + interval;
        }
        const vp = viewParams(), t = sceneTime(), sm = simFor(drawId, vp.aspect);
        if (sm) sm.update(t);
        const wall = Date.now(), colors = currentColors(undefined, true);
        for (let i = 0; i < 4; i++) frameAge[i] = beats[i] ? (wall - beats[i]) / 1000 : 99;
        const beatVal = Math.exp(-frameAge[0] * 4), effBright = effectiveBright(beatVal, drawId);
        let still = '';
        // Between flips the clock is static unless the palette, overlays or music move.
        const clockIdle = drawId === 'flipclock' && wall % 60000 > 500 && S.overlay === 'none';
        if (S.frozen || clockIdle) {       // (moving to sound, it isn't still: only when it's quiet or the scene doesn't listen)
          const heard = S.reactivity > 0 && (audio[0] + audio[1] + audio[2] > 0.003 || frameAge[0] < 3 || frameAge[1] < 3 || frameAge[2] < 3 || frameAge[3] < 3);
          if (!heard) still = [drawId, clockIdle && !S.frozen ? Math.floor(wall / 60000) : t, effBright.toFixed(3), S.overlay, innerWidth, innerHeight, devicePixelRatio, vp.aspect.toFixed(4), vp.view.join(','), sm ? sm.version : '', colors.join(), drawId === 'wallpaper' ? JSON.stringify(S.wallpaper || '') + '|' + wpLayersHash + '|' + (wpLiveLayers ? Date.now() : '') : ''].join('|');
        }
        if (drawId === 'wallpaper') {
          wpMouse[0] += (wpMouseTarget[0] - wpMouse[0]) * 0.08;
          wpMouse[1] += (wpMouseTarget[1] - wpMouse[1]) * 0.08;
        }
        if (!still || still !== stillKey) {
          frameDrawOpts.view = vp.view; frameDrawOpts.aspect = vp.aspect; frameDrawOpts.time = t; frameDrawOpts.wall = wall;
          frameDrawOpts.bright = effBright; frameDrawOpts.colors = colors; frameDrawOpts.sim = sm;
          frameDrawOpts.react = S.reactivity * 1.6; frameDrawOpts.beat = beatVal;
          frameDrawOpts.atime = aTime; frameDrawOpts.overlay = OVERLAY_NUM[S.overlay] || 0;
          const wpEditingNow = drawId === 'wallpaper' && window.WallpaperStudio?.isOpen() && ((S.wallpaper && S.wallpaper.layers && S.wallpaper.layers.length) > 0);
          frameDrawOpts.wp = wpEditingNow ? { ...S.wallpaper, drift: 0 } : S.wallpaper;
          frameDrawOpts.wpMouse = wpEditingNow ? [0, 0] : wpMouse;
          if (drawId === 'goldenswirl') frameDrawOpts.turn = turntable.advance(t);
          const drew = R.draw(drawId, frameDrawOpts);
          if (drew !== false && window.DriftSysShaders && window.DriftSysShaders.onSceneFrame) window.DriftSysShaders.onSceneFrame(canvas);
          stillKey = drew === false ? '' : still;
          if (isGameBg && drew !== false) gameBgAt = now;
        }
        lastSceneStill = !!(still && still === stillKey);
        algoCaption(t, sm);
      }
    } else { lastSceneStill = false; if (!webUp && !dashCovers) algoCaption(0, null); }
    tickOverlays(dashCovers);
  }

  function setScene(id) {
    if (id === shown || fading) return;
    if (document.body.classList.contains('dash-open')) {
      shown = id; stillKey = ''; lastSceneStill = false; gameBgAt = 0;
      syncCanvas(); syncVideo(); syncSubsTimer(); syncGames(); wakeFrame();
      stage.style.opacity = 1;
      return;
    }
    fading = true; stage.style.opacity = 0;
    setTimeout(() => {
      try { shown = sceneFor(S); stillKey = ''; lastSceneStill = false; gameBgAt = 0; syncVideo(); syncSubsTimer(); syncGames(); wakeFrame(); }
      finally { stage.style.opacity = 1; fading = false; }
    }, 720);
  }

  // ---------- your own video ----------
  // Every monitor plays the same file and chases one shared timeline, so Span shows one picture across all screens.
  const stage = $('#stage'), video = $('#v'), videoGpu = $('#videoGpu'), sceneGpu = $('#sceneGpu');
  const vbg = $('#vbg'), vbgCtx = vbg.getContext('2d', { alpha: false });
  let bgOn = false, bgAspect = 16 / 9, lastBgTime = -1, bgTimer = 0;
  // soft blurred copy of the picture behind it, so bars beside a vertical video aren't plain black.
  // It is blurred and dimmed here, at its small size, rather than with a CSS filter on a screen-sized layer (a 48px blur over the whole
  // monitor, done again by the GPU every time the picture changed). And it is kept big enough (192 wide) for Chromium to draw it on
  // the GPU: a canvas under 128×129 is drawn by the processor, so each copy pulled the video's whole frame back from the graphics card.
  function drawVbg() {
    if (covered || !bgOn || video.readyState < 2) return;
    if (video.paused && video.currentTime === lastBgTime) return;
    lastBgTime = video.currentTime;
    const w = 192, h = Math.max(16, Math.round(192 / bgAspect));
    if (vbg.width !== w || vbg.height !== h) { vbg.width = w; vbg.height = h; }
    const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(w / vw, h / vh);
    try {
      vbgCtx.filter = 'blur(2.5px) brightness(.45) saturate(1.2)';
      vbgCtx.drawImage(video, (w - vw * k) / 2, (h - vh * k) / 2, vw * k, vh * k);
    } catch { /* frame not ready */ }
  }
  function syncBgTimer() {
    const want = bgOn && !covered;
    if (want && !bgTimer) bgTimer = setInterval(drawVbg, 120);
    else if (!want && bgTimer) { clearInterval(bgTimer); bgTimer = 0; }
  }
  let seekHold = 0, curUrl = '', seeking = false, lastJump = 0;
  // the song from the library: the audio window says where it is (music-pos); the bar shows it when no video is up
  let musicPos = { t: 0, d: 0, at: 0 };
  const musicBar = () => !videoOn() && filesOn() && !theirMusic() && musicPos.d > 0 && ctx() !== 'surf';
  const clockStr =(s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
  const videoActive = () => !!S.videoUrl && (shown === 'video' || S.videoLeader === me.key);
  const videoOn = () => sceneFor(S) === 'video' && !!S.videoUrl;
  // The toolbar's play / previous / next / volume act on whichever tab is selected: Scenes, Media or Surf.
  let lastCtx = 'scene';
  // In Media they act on whichever is up, the video or the music. Spotify gets them only when all of Drift's own media is ejected
  // (main works that out: spotify.lead) and nothing else has the focus: in Media, or in Hub / Settings coming from Media. On Scenes
  // they stay the scene's.
  const filesOn = () => S.music.source === 'files' && S.music.playlist.length > 0;      // music from the library is up (playing or paused)
  const musicOn = () => !!theirMusic() || filesOn();
  const musicPlaying = () => (theirMusic() ? !!theirMusic().on : filesOn() && S.music.playing);
  const spLead = () => !!(S.spotify || {}).lead;
  const mediaCtx = () => (videoOn() ? 'video' : musicPlaying() ? 'music' : spLead() ? 'spotify' : musicOn() ? 'music' : 'video');
  const ctx = () => {
    // Hub, Share and Settings: the bar stays on what's on screen. A video or music that's up (a shared one, say) takes
    // it, and a Media context with nothing left in it goes back to the scene
    if (tab === 'hub' || tab === 'broadcast') {
      if (lastCtx === 'surf') { /* the page stays */ }
      else if (videoOn() || musicOn()) { if (tab === 'hub' || lastCtx === 'scene') lastCtx = mediaCtx(); }
      else if (lastCtx === 'video' || lastCtx === 'music') lastCtx = spLead() ? 'spotify' : 'scene';
    } else lastCtx = tab === 'media' ? mediaCtx() : tab === 'surf' ? 'surf' : 'scene';
    return lastCtx;
  };
  // watching with a friend who has music on: theirs plays here in place of ours, and the Music controls are for theirs
  const theirMusic = () => ((S.p2p || {}).role === 'guest' && S.p2p.music) || null;
  const hostMusic = (what) => api.cmd({ type: 'share-music', do: what });
  const volIsSpotify = () => ctx() === 'spotify';
  const volIsSurf = () => ctx() === 'surf';       // on Surf: the browser's pages, all of them (the mixer's Surf level)
  // a game on screen: the bar's volume is the game's sounds (the hub's sounds' level, sfx.volume: the mixer's Sounds row)
  const GAME_SCENES = ['blackjack', 'roulette', 'poker', 'sketch', 'pachinko', 'crane', 'pusher', 'stacker', 'scratch', 'derby', 'mines', 'pulse', 'slots'];
  const volIsGame = () => ctx() === 'scene' && GAME_SCENES.includes(sceneFor(S));
  const sfxVol = () => (S.sfx ? S.sfx.volume : 0.7);
  const volNow = () => (volIsSurf() ? S.mixer.surf : volIsGame() ? sfxVol() : volIsVideo() ? S.video.volume : volIsSpotify() ? ((S.spotify || {}).vol || 0) : S.music.volume);
  // the volume mixer (the toolbar's speaker): master scales all of Drift's own sound; surf is the pages' (see web.js and surf-volume.js)
  const mixMaster = () => (S.mixer.mute ? 0 : S.mixer.master);
  const mixSurf = () => (S.mixer.surfMute ? 0 : mixMaster() * S.mixer.surf);
  const mixVideo = () => (S.mixer.mediaMute ? 0 : mixMaster() * S.video.volume);       // a video plays at the Media level
  const musicIsMedia = () => (theirMusic() ? theirMusic().src === 'files' : S.music.source === 'files');       // music from the Media tab, not Ambient
  const volIsVideo = () => (ctx() === 'video' ? true : ctx() === 'music' ? musicIsMedia() : ctx() === 'spotify' ? false : videoOn());       // (the Media level: video.volume)
  // A video this screen can't show as it is (HDR on an SDR screen, a codec the player lacks, a smaller copy from a friend's PC)
  // arrives converted, as a live stream that begins at S.xc.start. A stream can't be searched: every jump is a new stream.
  const useX = () => { const x = S.xc || {}; return !!x.base && (x.all || (x.sdr && !myHdr())); };
  let xOn = false, xStart = 0, xBehind = 0, holdTimer = 0, xSetAt = 0, lastTarget = 0, lastTSeq, lastTUrl = '';
  let loadSetAt = 0, noPicAt = 0, loadRetries = 0;
  const vNotice = $('#vNotice'), still = $('#vStill');
  let sourceVideo = '';
  // Keep one frame across a stream replacement. No copying during normal playback.
  function clearStill() {
    if (still.hidden) return;
    still.hidden = true; still.width = still.height = 0;
  }
  function keepStill() {
    if (video.readyState < 2 || !video.videoWidth || !still.hidden) return;
    const dpr = window.devicePixelRatio || 1;
    const maxW = Math.min(3840, Math.max(1920, Math.round(innerWidth * dpr)));
    const maxH = Math.min(2160, Math.max(1080, Math.round(innerHeight * dpr)));
    const k = Math.min(1, maxW / video.videoWidth, maxH / video.videoHeight);
    still.width = Math.round(video.videoWidth * k); still.height = Math.round(video.videoHeight * k);
    try {
      still.getContext('2d').drawImage(video, 0, 0, still.width, still.height);
      still.hidden = false;
    } catch { /* no picture left */ }
  }
  let vNoticeTimer = 0;
  function videoNotice(text, busy = false) {
    clearTimeout(vNoticeTimer);       // (a waiting "Opening video…" never lands on top of a newer notice, an error say)
    vNotice.querySelector('span').textContent = text;
    vNotice.classList.toggle('busy', busy);
    vNotice.hidden = !text || video.style.display !== 'block';
  }
  // (only when it takes a moment: every jump in a converted video is a new stream, and a notice on each would flash)
  video.addEventListener('loadstart', () => { clearTimeout(vNoticeTimer); vNoticeTimer = setTimeout(() => videoNotice(xOn ? 'Converting video…' : 'Opening video…', true), 500); });
  let readySentSeq = -1;
  function reportVideoReady() {
    if (!S.vclock || !S.vclock.barrier || !videoActive() || xOn) return;
    if (readySentSeq === S.vclock.seq) return;
    if (!curUrl || curUrl !== S.videoUrl) return;
    if (video.readyState < 2 || video.videoWidth <= 0 || video.seeking) return;
    const pos = S.vclock.pos || 0;
    if (pos > 0.1 && Math.abs(video.currentTime - pos) > 0.35) return;
    readySentSeq = S.vclock.seq;
    api.cmd({ type: 'video-ready', seq: S.vclock.seq });
  }
  const onVideoReady = () => {
    if (video.readyState >= 2 && video.videoWidth > 0) {
      if (!video.requestVideoFrameCallback) clearStill();
      clearTimeout(vNoticeTimer);
      videoNotice('');
      noPicAt = 0; loadRetries = 0;
      reportVideoReady();
    }
  };
  video.addEventListener('loadeddata', () => {
    onVideoReady();
    if (xOn && xSetAt) { api.cmd({ type: 'xc-started', epoch: S.xc.epoch, ms: performance.now() - xSetAt }); xSetAt = 0; }
  });
  video.addEventListener('canplay', onVideoReady);
  let bufferedSeq = null, bufferedAt = -Infinity;
  video.addEventListener('waiting', () => {
    bufferedSeq = video.currentTime > 0 && !video.seeking ? S.vclock.seq : null;
    if (bufferedSeq != null) bufferedAt = performance.now();
  });
  video.addEventListener('seeking', () => { bufferedSeq = null; bufferedAt = -Infinity; });
  video.addEventListener('playing', () => {
    if (S.vclock.alignStart && S.videoLeader === me.key && !xOn && videoActive() && !video.seeking) {
      api.cmd({ type: 'video-started', seq: S.vclock.seq, lag: Date.now() - S.vclock.startedAt - video.currentTime * 1000 });
    } else if (bufferedSeq === S.vclock.seq && S.localVideoClock && S.videoLeader === me.key && !xOn && videoActive()) {
      const lag = (vClockAt() - video.currentTime) * 1000;
      if (lag > 80 && lag < 1500) api.cmd({ type: 'video-buffered', seq: S.vclock.seq, startedAt: S.vclock.startedAt, lag });
    }
    bufferedSeq = null;
  });
  video.addEventListener('playing', onVideoReady);
  const vTime = () => (S.sharedVideo ? vClockAt() : (xOn ? xStart : 0) + video.currentTime);
  const vDur = () => {
    const d = (S.videoInfo || {}).dur || (S.sharedVideoMeta && S.sharedVideoMeta.dur) || 0;
    return !S.sharedVideo && !xOn && isFinite(video.duration) && video.duration > 0 ? video.duration : d;
  };
  // The clock stays at the jump position while the converter starts, even for a jump into the middle of a file.
  const vClockAt = () => {
    const c = S.vclock || {};
    let t = S.video.paused ? c.pos : Math.max(c.pos, (Date.now() - c.startedAt) / 1000);
    if (!isFinite(t)) return vTime();
    t = Math.max(0, t);
    const d = vDur();
    if (S.video.files.length === 1 && d > 1) t %= d;       // a single video loops
    return t;
  };
  // A friend's video comes over the network, where a jump takes a moment: aim ahead by about that long, then wait for the clock.
  const far = () => (S.p2p || {}).role === 'guest' && !S.p2p.own;
  let farLead = 0.8, farAt = 0;
  video.addEventListener('seeked', () => {
    if (farAt) { farLead = Math.max(0.4, Math.min(6, (performance.now() - farAt) / 1000 * 1.25 + 0.2)); farAt = 0; }
    reportVideoReady();
  });
  const syncCanvas = () => {
    const sharedSc = !!(S.sharedScene && shown !== 'video' && !mbOn && !webUp && !bcOn);
    const want = (shown === 'video' && !!S.videoUrl) || sharedSc || webUp || mbOn || bcOn ? 'none' : 'block';
    if (canvas.style.display !== want) canvas.style.display = want;
    const wantSc = sharedSc ? 'block' : 'none';
    if (sceneGpu.style.display !== wantSc) {
      sceneGpu.style.display = wantSc;
      if (sharedSc) sceneGpu.dataset.fit = 'cover';
    }
  };
  let vidStyleKey = '', vidSyncTimer = 0;
  function syncVideoTimer(on) {
    if (on && !vidSyncTimer) vidSyncTimer = setInterval(syncVideo, 250);
    else if (!on && vidSyncTimer) { clearInterval(vidSyncTimer); vidSyncTimer = 0; }
  }
  function syncVideo() {
    turntable.sync();
    const on = videoActive();
    const visible = on && shown === 'video';
    const shared = !!(on && S.sharedVideo);
    const wantDisp = visible && !shared ? 'block' : 'none';
    if (video.style.display !== wantDisp) {
      video.style.display = wantDisp;
      vNotice.hidden = !visible || shared || !vNotice.querySelector('span').textContent;
      if (!visible || shared) clearStill();
      if (!on && video.error) curUrl = '';       // opening the file again should retry it
    }
    const wantGpu = visible && shared ? 'block' : 'none';
    if (videoGpu.style.display !== wantGpu) videoGpu.style.display = wantGpu;
    syncCanvas();
    syncVideoTimer(on && !shared);
    if (on && window.DriftSysShaders?.wake) window.DriftSysShaders.wake();
    if (!on || shared) {
      clearStill();
      if (!video.paused) video.pause();
      if (shared && curUrl) { curUrl = ''; sourceVideo = ''; video.removeAttribute('src'); video.load(); }
      syncSound(false);
      if (vbg.style.display !== 'none') vbg.style.display = 'none';
      bgOn = false; syncBgTimer(); vidStyleKey = ''; loadSetAt = 0; noPicAt = 0; loadRetries = 0;
      if (!on) {
        if (scrub.src || scrub.frames.size) scrubRelease(true);
        syncSubsTimer();
        if (accentPending) { accentPending = false; setAccent(true); }
        return;
      }
      // Shared GPU video mode: follower windows are pure GPU blitters fed by video-host.js via #videoGpu
      const spanIt = S.mode === 'span' && !mediaFull;
      const ta = spanIt ? me.union.width / me.union.height : innerWidth / innerHeight;
      const mw = (S.sharedVideoMeta && S.sharedVideoMeta.w) || +videoGpu.dataset.fw || 0;
      const mh = (S.sharedVideoMeta && S.sharedVideoMeta.h) || +videoGpu.dataset.fh || 0;
      const va = mw && mh ? mw / mh : ta;
      let fit = S.video.fit;
      if (fit === 'auto') fit = spanIt ? (va < 1 ? 'contain' : 'cover') : (Math.max(va / ta, ta / va) > 1.15 ? 'contain' : 'cover');
      videoGpu.dataset.fit = fit;
      const b = me.bounds, U = me.union;
      videoGpu.dataset.span = spanIt ? `${b.x - U.x},${b.y - U.y},${b.width},${b.height},${U.width},${U.height}` : '';
      return;
    }
    const x = useX(), url = x ? `${S.xc.base}&t=${S.xc.start}&e=${S.xc.epoch}` : S.videoUrl;
    if (curUrl !== url) {
      if (visible && x && sourceVideo === S.videoUrl) keepStill(); else clearStill();
      const sameSource = sourceVideo === S.videoUrl;
      sourceVideo = S.videoUrl; curUrl = url; xOn = x; xStart = x ? S.xc.start : 0; xBehind = 0; farAt = 0;
      loadSetAt = performance.now(); noPicAt = 0; if (!sameSource) loadRetries = 0;
      video.src = url; seekHold = 0; xSetAt = x ? performance.now() : 0; lastBgTime = -1;
    }
    const lead = S.videoLeader === me.key;
    video.loop = !xOn && S.video.files.length === 1 && S.video.autoplay !== false;
    watchVideoFrames();
    const converted = !xOn && S.videoAudio && S.videoAudio.mode === 'transcode' && !!S.audioBase;      // a converted stream carries its own sound
    video.muted = !lead || converted;
    video.volume = mixVideo();
    syncVideoMood(lead && !converted && !S.video.paused, lead && converted && !S.video.paused);
    // Fit: Auto keeps the whole picture when its shape doesn't match the screen (vertical phone video), and fills when it nearly does.
    const spanIt = S.mode === 'span' && !mediaFull;
    const ta = spanIt ? me.union.width / me.union.height : innerWidth / innerHeight;
    const va = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : !still.hidden ? still.width / still.height : ta;
    let fit = S.video.fit;
    if (fit === 'auto') fit = spanIt ? (va < 1 ? 'contain' : 'cover') : (Math.max(va / ta, ta / va) > 1.15 ? 'contain' : 'cover');
    bgOn = visible && fit === 'contain' && Math.max(va / ta, ta / va) > 1.02; bgAspect = ta;
    syncBgTimer();
    const b = me.bounds, U = me.union;
    const sk = `${fit}|${bgOn}|${spanIt}|${spanIt ? `${U.x - b.x},${U.y - b.y},${U.width},${U.height}` : 'full'}`;
    if (sk !== vidStyleKey) {
      vidStyleKey = sk;
      video.style.objectFit = still.style.objectFit = fit;
      vbg.style.display = bgOn ? 'block' : 'none';
      const box = spanIt ? { left: U.x - b.x + 'px', top: U.y - b.y + 'px', width: U.width + 'px', height: U.height + 'px' } : { left: 0, top: 0, width: '100%', height: '100%' };
      Object.assign(video.style, box); Object.assign(vbg.style, box); Object.assign(still.style, box);
    }
    const playing = !S.video.paused, now = performance.now();
    const target = vClockAt();
    const early = playing && Date.now() < S.vclock.startedAt + S.vclock.pos * 1000;
    let hold = early, rate = 1, drift = 0;
    // A new clock (a jump, a skip, a new video) is meant: it seeks straight away, whatever hold the last correction left
    const jumped = S.vclock.seq !== lastTSeq;
    if (jumped) { seekHold = 0; farAt = 0; }
    if (xOn) {
      drift = vTime() - target;
      if (playing && drift > 0.06) hold = true;                                    // ready before the clock got there: wait for it
      else if (playing && Math.abs(drift) > 0.012) rate = Math.max(0.94, Math.min(1.12, 1 - drift * 0.5));
      const looped = playing && S.video.files.length === 1 && lastTarget - target > 1 && lastTSeq === S.vclock.seq && lastTUrl === curUrl;      // a single video went back to its start
      xBehind = playing && (drift < -3 || drift > 9) ? (xBehind || now) : 0;
      if (looped || (xBehind && now - xBehind > 2500)) { xBehind = 0; api.cmd({ type: 'xc-trouble', index: S.video.index }); }     // can't catch up: ask for a stream that starts from here
    } else if (isFinite(video.duration) && video.duration > 0 && (video.loop || target < video.duration)) {      // (past the end: wait for the next one)
      const d = video.duration;
      drift = video.currentTime - target;
      // A seek during a short decoder stall discards buffered frames and can
      // take longer than the stall itself on high-bitrate multi-screen video.
      // Muted follower monitors (!lead) can smoothly catch up at 1.10x without audio pitch artifacts.
      const recWin = lead ? 6000 : 10000;
      const recovering = S.localVideoClock && playing && !jumped && drift < -0.3 && drift > -1.5
        && (now - loadSetAt < recWin || now - bufferedAt < 2500);
      if (recovering) rate = lead ? 1.06 : 1.10;
      else if (jumped ? Math.abs(drift) > 0.01 : Math.abs(drift) > 0.3 && Math.abs(drift) < d - 0.3) {
        if (!jumped && far() && playing && drift > 0 && drift < 6 && !video.seeking) hold = true;       // (a skip back seeks rather than waiting for the clock)
        else if (!jumped && video.seeking && now < seekHold + 6000) { /* let an in-flight seek finish decoding instead of re-seeking in a loop */ }
        else if (!jumped && video.readyState < 2 && target < 2 && now - loadSetAt < 5000) { /* let the first frame decode before seeking */ }
        else if (now > seekHold) {
          const lead2 = far() && playing && !early ? farLead : 0;
          video.currentTime = Math.min(Math.max(0, d - 0.2), target + lead2); seekHold = now + (lead2 ? 5000 : 2000); farAt = lead2 ? now : 0;
        }
      } else if (Math.abs(drift) > 0.012 && Math.abs(drift) < 1) rate = Math.max(0.94, Math.min(1.06, 1 - drift * 0.6));
    }
    // Recovery watchdog: if the player is stuck buffering with no image (or decoded audio/metadata with videoWidth === 0),
    // reload once cleanly and then fall back to ffmpeg conversion so the host never stays on a black buffering screen.
    const hasPic = video.readyState >= 2 && video.videoWidth > 0;
    if (hasPic) { noPicAt = 0; loadRetries = 0; }
    else if (!video.error && curUrl) {
      if (!noPicAt) noPicAt = now;
      const stuckMs = now - noPicAt;
      if (xOn) {
        if (stuckMs > 10000) { noPicAt = now; api.cmd({ type: 'xc-trouble', index: S.video.index }); }
      } else if (!far()) {
        if (video.readyState >= 2 && video.videoWidth === 0 && stuckMs > 1500) {
          noPicAt = now;
          if (S.videoLeader === me.key) api.cmd({ type: 'video-failed', index: S.video.index });
        } else if (video.readyState < 2 && stuckMs > 6000) {
          if (loadRetries < 1) {
            loadRetries++; noPicAt = now; loadSetAt = now; seekHold = now + 2000;
            video.load();
          } else {
            noPicAt = now;
            if (S.videoLeader === me.key) api.cmd({ type: 'video-failed', index: S.video.index });
          }
        }
      }
    }
    lastTarget = target; lastTSeq = S.vclock.seq; lastTUrl = curUrl;
    reportVideoReady();
    if (!playing || hold) { if (!video.paused) video.pause(); } else if (video.paused && !video.ended) video.play().catch(() => {});
    video.playbackRate = rate;
    syncSound(lead && converted);       // after any jump above, so the sound starts from where the picture is going
    clearTimeout(holdTimer);
    if (early) holdTimer = setTimeout(syncVideo, Math.max(10, S.vclock.startedAt + S.vclock.pos * 1000 - Date.now()));
    else if (hold && drift < 0.3) holdTimer = setTimeout(syncVideo, Math.max(10, drift * 1000));      // start again exactly when the clock arrives
  }
  // Watching with a friend: tell their PC when this one has loaded enough to play, so it can wait for us (or carry on).
  let rdySent = '', rdyBadAt = 0;
  function reportReady() {
    const p = S.p2p || {};
    const host = p.role === 'host' && p.peers.length;
    if (!host && (p.role !== 'guest' || p.status !== 'connected')) { rdySent = ''; rdyBadAt = 0; return; }
    const on = videoActive();
    const firstKey = S.windowed ? ((S.winList && S.winList[0] && S.winList[0].key) || me.key) : '';
    if (on ? S.videoLeader !== me.key : (S.windowed ? me.key !== firstKey : me.index !== liveDisplays().filter((d) => !S.displaysOff.includes(d.index)).map((d) => d.index)[0])) {
      rdySent = ''; rdyBadAt = 0; return;
    }     // one window speaks for this PC
    let ahead = 0; const t = video.currentTime, b = video.buffered;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.1 && b.end(i) > t) ahead = b.end(i) - t;
    const ok = !on || (!video.seeking && (video.readyState === 4 || (video.readyState >= 3 && ahead > 1.2)));
    // Readiness governs automatic holds. Clock error is informational only.
    const sync = !on ? 'away' : !ok ? 'buffering' : Math.abs(vTime() - vClockAt()) > 0.5 ? 'adjusting' : 'aligned';
    const source = [p.role, p.file].join('|') + '|';
    const key = source + S.vclock.seq + '|' + sync, now = performance.now();
    if (key === rdySent) { rdyBadAt = 0; return; }
    if (!ok && rdySent.startsWith(source)) { if (!rdyBadAt) rdyBadAt = now; if (now - rdyBadAt < 900) return; }     // a brief hiccup isn't worth pausing everyone for
    rdySent = key; rdyBadAt = 0; api.cmd({ type: 'share-ready', ok, sync, seq: S.vclock.seq, file: p.file });
  }
  setInterval(reportReady, 400);
  // Sound track the built-in player can't decode: play the converted stream from the main process alongside the picture.
  const vaud = $('#va');
  let vaOffset = 0, vaUrl = '', vaHold = 0, vaSeq;
  video.addEventListener('seeked', () => { vaHold = 0; syncVideo(); });       // the picture jumped: the sound may follow straight away
  // Video Sound Shaper (lazy Web Audio chain on the active video/vaud element when "Also shape Media" is enabled)
  let vidFx = null;
  function ensureVidFx(el) {
    if (!vidFx) {
      const ac = new AudioContext({ latencyHint: 'playback' });
      const lp = ac.createBiquadFilter(), low = ac.createBiquadFilter(), air = ac.createBiquadFilter();
      const dry = ac.createGain(), wet = ac.createGain(), rev = ac.createConvolver(), outG = ac.createGain();
      const wowDelay = ac.createDelay(0.1), wowLfo = ac.createOscillator(), wowDepth = ac.createGain(), wowDry = ac.createGain(), wowWet = ac.createGain();
      lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = 0.7;
      low.type = 'lowshelf'; low.frequency.value = 260; low.gain.value = 0;
      air.type = 'highshelf'; air.frequency.value = 1200; air.gain.value = 0;
      dry.gain.value = 1; wet.gain.value = 0; outG.gain.value = 1;
      wowDelay.delayTime.value = 0.018; wowLfo.frequency.value = 0.58; wowDepth.gain.value = 0; wowDry.gain.value = 1; wowWet.gain.value = 0;
      wowLfo.connect(wowDepth); wowDepth.connect(wowDelay.delayTime); wowLfo.start();
      const len = Math.floor(ac.sampleRate * 3.8), ir = ac.createBuffer(2, len, ac.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
      rev.buffer = ir;
      const vLen = Math.floor(ac.sampleRate * 3), vBuf = ac.createBuffer(2, vLen, ac.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = vBuf.getChannelData(c); let l = 0, p = 0;
        for (let i = 0; i < vLen; i++) {
          const w = Math.random() * 2 - 1; l = l * 0.84 + w * 0.16; const h = w - p * 0.72; p = w;
          d[i] = l * 0.08 + h * 0.02 + (Math.random() < 0.0007 ? (Math.random() * 2 - 1) * 0.95 : 0) + (Math.random() < 0.0042 ? h * 0.42 : 0);
        }
      }
      const vSrc = ac.createBufferSource(), vLp = ac.createBiquadFilter(), vGain = ac.createGain();
      vSrc.buffer = vBuf; vSrc.loop = true; vLp.type = 'lowpass'; vLp.frequency.value = 5600; vGain.gain.value = 0;
      vSrc.connect(vLp); vLp.connect(vGain); vGain.connect(outG); vSrc.start();
      lp.connect(low); low.connect(air);
      air.connect(dry); dry.connect(wowDry); wowDry.connect(outG); dry.connect(wowDelay); wowDelay.connect(wowWet); wowWet.connect(outG);
      air.connect(rev); rev.connect(wet); wet.connect(outG); outG.connect(ac.destination);
      vidFx = { ac, lp, low, air, dry, wet, wowDepth, wowDry, wowWet, vGain, els: new WeakSet() };
    }
    if (el && !vidFx.els.has(el)) {
      try { vidFx.ac.createMediaElementSource(el).connect(vidFx.lp); vidFx.els.add(el); } catch {}
    }
    return vidFx;
  }
  function syncVideoMood(vidAudible, vaudAudible) {
    const m = (S.music && S.music.mood) || {};
    const on = !!m.applyToMedia && (vidAudible || vaudAudible);
    const w = isFinite(+m.warmth) ? +m.warmth : 0.5;
    const sp = isFinite(+m.space) ? +m.space : 0.5;
    const pc = isFinite(+m.pace) ? +m.pace : 0.5;
    const dr = isFinite(+m.drift) ? +m.drift : 0;
    const nonNeutral = Math.abs(w - 0.5) > 0.015 || Math.abs(sp - 0.5) > 0.015 || dr > 0.015;
    if (on && nonNeutral) ensureVidFx(vaudAudible ? vaud : video);
    if (vidFx) {
      const t = vidFx.ac.currentTime;
      if (on && vidFx.ac.state === 'suspended') vidFx.ac.resume().catch(() => {});
      const effW = on ? w : 0.5;
      const lpFreq = effW < 0.5 ? 240 * Math.pow(14000 / 240, Math.pow(effW / 0.5, 1.35)) : 20000;
      const lowDb = effW < 0.5 ? (0.5 - effW) * 10 : 0;
      const airDb = effW > 0.5 ? (effW - 0.5) * 22 : 0;
      const extraSp = on && sp > 0.52 ? (sp - 0.52) / 0.48 : 0;
      vidFx.lp.frequency.setTargetAtTime(lpFreq, t, 0.06);
      vidFx.low.gain.setTargetAtTime(lowDb, t, 0.06);
      vidFx.air.gain.setTargetAtTime(airDb, t, 0.06);
      vidFx.dry.gain.setTargetAtTime(1 - extraSp * 0.42, t, 0.1);
      vidFx.wet.gain.setTargetAtTime(extraSp * 1.55, t, 0.1);
      const effDr = on && dr > 0.01 ? dr : 0;
      vidFx.wowDepth.gain.setTargetAtTime(effDr * 0.0055, t, 0.12);
      vidFx.wowWet.gain.setTargetAtTime(effDr > 0 ? Math.min(1, effDr * 1.5) : 0, t, 0.12);
      vidFx.wowDry.gain.setTargetAtTime(effDr > 0 ? Math.max(0.05, 1 - effDr * 0.95) : 1, t, 0.12);
      vidFx.vGain.gain.setTargetAtTime(effDr * 0.28, t, 0.15);
    }
    if (!xOn) {
      const rate = on ? (pc <= 0.5 ? 0.75 + (pc / 0.5) * 0.25 : 1 + ((pc - 0.5) / 0.5) * 0.20) : 1;
      const keepPitch = rate >= 0.96;
      if (Math.abs(video.playbackRate - rate) > 0.002) video.playbackRate = rate;
      if (video.preservesPitch !== keepPitch) video.preservesPitch = keepPitch;
      if (vaudAudible) {
        if (Math.abs(vaud.playbackRate - rate) > 0.002) vaud.playbackRate = rate;
        if (vaud.preservesPitch !== keepPitch) vaud.preservesPitch = keepPitch;
      }
    }
  }
  const MOOD_PRESETS = {
    neutral: { warmth: 0.5, space: 0.5, pace: 0.5, drift: 0 },
    cozy:    { warmth: 0.2, space: 0.62, pace: 0.35, drift: 0.25 },
    slowed:  { warmth: 0.36, space: 0.9, pace: 0.16, drift: 0.12 },
    lofi:    { warmth: 0.28, space: 0.55, pace: 0.42, drift: 0.72 },
    airy:    { warmth: 0.85, space: 0.78, pace: 0.58, drift: 0 },
  };
  function syncMoodUI() {
    const m = (S.music && S.music.mood) || MOOD_PRESETS.neutral;
    const w = isFinite(+m.warmth) ? +m.warmth : 0.5, sp = isFinite(+m.space) ? +m.space : 0.5;
    const pc = isFinite(+m.pace) ? +m.pace : 0.5, dr = isFinite(+m.drift) ? +m.drift : 0;
    const active = Math.abs(w - 0.5) > 0.015 || Math.abs(sp - 0.5) > 0.015 || Math.abs(pc - 0.5) > 0.015 || dr > 0.015 || !!m.applyToMedia;
    if ($('#moodDot')) $('#moodDot').hidden = !active;
    if ($('#moodWarmth')) {
      setVal($('#moodWarmth'), w); setVal($('#moodSpace'), sp); setVal($('#moodPace'), pc); setVal($('#moodDrift'), dr);
      $('#o-moodWarmth').textContent = Math.abs(w - 0.5) < 0.03 ? 'Neutral' : w < 0.5 ? `Warm ${Math.round((0.5 - w) * 200)}%` : `Airy +${Math.round((w - 0.5) * 200)}%`;
      $('#o-moodSpace').textContent = Math.round(sp * 100) + '%';
      const rate = pc <= 0.5 ? 0.75 + (pc / 0.5) * 0.25 : 1 + ((pc - 0.5) / 0.5) * 0.20;
      $('#o-moodPace').textContent = rate.toFixed(2) + '×';
      $('#o-moodDrift').textContent = dr < 0.02 ? 'Off' : Math.round(dr * 100) + '%';
      if ($('#moodMedia')) $('#moodMedia').checked = !!m.applyToMedia;
      for (const b of $$('#moodChips .moodChip')) {
        const p = MOOD_PRESETS[b.dataset.mood];
        const match = p && Math.abs(w - p.warmth) < 0.03 && Math.abs(sp - p.space) < 0.03 && Math.abs(pc - p.pace) < 0.03 && Math.abs(dr - p.drift) < 0.03;
        b.classList.toggle('active', !!match);
      }
    }
  }
  function syncSound(want) {
    if (!want) { if (vaUrl) { vaUrl = ''; vaud.pause(); vaud.removeAttribute('src'); vaud.load(); } return; }
    vaud.volume = mixVideo();
    // Not until the picture is where it is going. On start the video is still at 0 until its length is known and it jumps to where
    // it was left: a stream asked for then began at the start of the video, and stayed wrong for the 4 s before it could be asked again.
    if (video.readyState < 1 || video.seeking) { if (!vaud.paused) vaud.pause(); return; }
    const now = performance.now(), vt = video.currentTime;
    const err = vt - (vaOffset + vaud.currentTime);
    const fresh = vaUrl.split('&t=')[0] !== S.audioBase || vaSeq !== S.vclock.seq;
    const stuck = vaud.error || vaud.ended;
    if (fresh || ((Math.abs(err) > 2.5 || stuck) && now > vaHold)) {
      vaSeq = S.vclock.seq; vaOffset = vt + (!S.video.paused ? 0.6 : 0);     // aim a little ahead to cover start-up time
      vaUrl = `${S.audioBase}&t=${vaOffset.toFixed(2)}&n=${Date.now()}`;
      vaud.src = vaUrl; vaHold = now + 4000;
    }
    if (S.video.paused || video.paused) { if (!vaud.paused) vaud.pause(); return; }
    syncVideoMood(false, true);
    if (vaud.paused) vaud.play().catch(() => {});
    vaud.playbackRate = Math.abs(err) > 0.04 && Math.abs(err) < 2.5 ? Math.max(0.9, Math.min(1.1, 1 + err * 0.25)) : 1;
    if (init.testMode && Math.random() < 0.3) console.log(`fallback audio: video=${vt.toFixed(2)} audio=${(vaOffset + vaud.currentTime).toFixed(2)} ready=${vaud.readyState}`);
  }
  // A copy of Drift without ffmpeg can't convert Dolby / DTS sound, so the picture plays in silence. Say why, once per video.
  let silentFor = '', silentAt = 0;
  function checkSilent() {
    const va = S.videoAudio || {};
    if (va.ffmpeg !== false || S.videoLeader !== me.key || !videoActive() || video.paused) { silentAt = 0; return; }
    if (silentFor === S.videoUrl) return;
    if (!silentAt) { silentAt = performance.now(); return; }
    if (performance.now() - silentAt < 4000 || video.currentTime < 2) return;
    silentFor = S.videoUrl;
    if (!video.webkitAudioDecodedByteCount) toast('No sound? This video may use Dolby or DTS audio, and this copy of Drift is missing ffmpeg.exe to convert it.', 9000);
  }
  // ---------- subtitles ----------
  const subsEl = $('#subs'), subText = $('#subText');
  let cues = [], cueSeq = -1, cueKey = '', cueBusy = false, subAsk = false;
  const subMine = () => { const U = me.union, mid = U.x + U.width / 2; return mid >= me.bounds.x && mid < me.bounds.x + me.bounds.width; };   // a spanned video shows them on the middle screen
  async function syncSubs() {
    const info = S.subsInfo || {}, st = S.subs || {};
    subsEl.style.setProperty('--sub-size', st.size || 1);
    subsEl.style.setProperty('--sub-color', st.color || '#ffffff');
    subsEl.style.setProperty('--sub-lift', st.lift || 0);
    for (const b of ['outline', 'shadow', 'box']) subsEl.classList.toggle('bg-' + b, (st.bg || 'outline') === b);
    if (subAsk && !info.busy) { subAsk = false; const tr = (info.tracks || []).find((t) => t.id === info.sel); toast(info.note || (tr ? 'Subtitles: ' + tr.label : 'Subtitles off'), info.note ? 5000 : 2200); }
    if (info.seq === cueSeq || cueBusy) { if (!cueBusy) syncSubsTimer(); return; }
    cueBusy = true;
    try { const r = await api.subCues(); cues = r.cues || []; cueSeq = r.seq; } catch { cues = []; }
    cueBusy = false; cueKey = '';
    syncSubsTimer();
    if (cueSeq !== (S.subsInfo || {}).seq) syncSubs();
  }
  let subTimer = 0;
  function syncSubsTimer() {
    const info = S.subsInfo || {};
    const want = !covered && shown === 'video' && !!S.videoUrl && !!info.sel && cues.length > 0 && (S.mode !== 'span' || subMine());
    if (want && !subTimer) { drawSubs(); subTimer = setInterval(drawSubs, 50); }
    else if (!want && subTimer) { clearInterval(subTimer); subTimer = 0; drawSubs(); }
    else if (!want && cueKey) drawSubs();
  }
  let lastRaise = '', lastRaiseAt = 0;
  function drawSubs() {
    if (covered) return;
    const info = S.subsInfo || {};
    const spanIt = S.mode === 'span';
    const active = shown === 'video' && !!S.videoUrl && !!info.sel && cues.length > 0 && (!spanIt || subMine());
    if (!active) {
      if (cueKey) { cueKey = ''; subText.innerHTML = ''; subsEl.classList.remove('on', 'top'); }
      return;
    }
    const t = vTime() - (info.offset || 0);
    let lo = 0, hi = cues.length - 1, at = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (cues[mid].s <= t) { at = mid; lo = mid + 1; } else hi = mid - 1; }
    const live = [];
    for (let i = at; i >= 0 && i > at - 8; i--) if (cues[i].e > t) live.unshift(cues[i]);
    const html = live.map((c) => c.t).join('\n'), top = live.length > 0 && live.every((c) => c.top);
    if (html) {
      const now = performance.now(), shownP = panel.classList.contains('show');
      if (!shownP || now - lastRaiseAt > 150) {
        lastRaiseAt = now;
        const r = (shownP ? Math.round(Math.min(innerHeight * 0.66, innerHeight - panel.getBoundingClientRect().top + 16)) : 0) + 'px';
        if (r !== lastRaise) { lastRaise = r; subsEl.style.setProperty('--raise', r); }
      }
    }
    const key = html + '|' + top;
    if (key === cueKey) return;
    cueKey = key; subText.innerHTML = html.replace(/\n/g, '<br>');
    subsEl.classList.toggle('on', !!html); subsEl.classList.toggle('top', top);
  }
  // Is the video being kept waiting for its frames? Chromium's one GPU process draws for every window in turn, so heavy scenes on the
  // other monitors can hold the video's frames back: it shows as frames skipped (the picture jumps further than one frame) or late.
  // The window playing the video counts that, and main slows the other screens' scenes a step at a time until it stops (sceneFps).
  let vfPrev = null, vfDur = 1, vfLate = 0, vfCleanAt = performance.now(), vfPending = false;
  // Only the leader can slow other scenes. Mirror and span have no scenes
  // to slow down, so their missed frames must not penalize a later Mix.
  const trackVideo = () => S.videoWithScenes && S.videoLeader === me.key;
  function watchVideoFrames() {
    // Converted seeks need an existing callback to retire the held picture
    // as soon as the replacement reaches the compositor.
    if (vfPending || !video.requestVideoFrameCallback || (still.hidden && !xOn && !trackVideo())) return;
    vfPending = true;
    video.requestVideoFrameCallback(onVideoFrame);
  }
  const vfReset = () => { vfPrev = null; };
  for (const ev of ['pause', 'play', 'seeking', 'seeked', 'emptied', 'ratechange']) video.addEventListener(ev, vfReset);
  function onVideoFrame(now, md) {
    vfPending = false;
    if (!still.hidden && video.readyState >= 2) clearStill();       // the replacement has reached the compositor
    watchVideoFrames();
    if (!trackVideo()) return;
    // The renderer can miss a callback even when the compositor got every
    // frame. Compare media time per submitted frame, using compositor timing.
    const prev = vfPrev;
    vfPrev = { t: md.presentationTime ?? now, m: md.mediaTime, frames: md.presentedFrames };
    if (!prev) return;
    const media = vfPrev.m - prev.m, wall = (vfPrev.t - prev.t) / 1000;
    if (!(media > 0) || media > 0.5 || wall > 1) return;         // a jump, a loop or a stall that isn't the GPU's doing
    const interval = media / Math.max(1, (vfPrev.frames - prev.frames) || 1);
    vfDur = Math.min(vfDur * 1.01, interval);
    if (interval > vfDur * 1.6 || wall * (video.playbackRate || 1) > media * 1.8 + 0.02) vfLate++;
  }
  setInterval(() => {
    const late = vfLate, now = performance.now(); vfLate = 0;
    const mine = shown === 'video' && trackVideo() && !video.paused && !document.hidden;
    if (!mine) { vfCleanAt = now; return; }
    if (late >= 3) { vfCleanAt = now; api.cmd({ type: 'video-strain', more: true }); }
    else if (late) vfCleanAt = now;
    else if (S.sceneFps < S.fps && now - vfCleanAt > 10000) { vfCleanAt = now; api.cmd({ type: 'video-strain', more: false }); }       // smooth for a while: try more
  }, 2000);
  setInterval(checkSilent, 1000);
  syncSubsTimer();
  video.addEventListener('loadedmetadata', syncVideo);
  video.addEventListener('ended', () => {
    if (xOn && vDur() - vTime() > 4) { videoNotice('The converted video stopped early.'); api.cmd({ type: 'xc-trouble', index: S.video.index, hard: true }); return; }
    if (S.videoLeader === me.key) api.cmd({ type: 'video-next', index: S.video.index, stream: xOn });
  });
  video.addEventListener('error', () => {
    if (!video.getAttribute('src') || !videoActive()) return;
    videoNotice(xOn ? 'Couldn’t convert this video. Try another file.' : 'Couldn’t play this video. Check the file or try another.');
    if (xOn) { api.cmd({ type: 'xc-trouble', index: S.video.index, hard: true }); return; }
    const code = (video.error || {}).code;
    if (far() && (code === 2 || (S.p2p || {}).status !== 'connected')) {
      videoNotice('Reconnecting to the video…', true);
      const failed = curUrl;
      setTimeout(() => { if (curUrl === failed && video.error && videoActive()) { curUrl = ''; syncVideo(); } }, 2000);
      return;
    }
    if (S.videoLeader === me.key) api.cmd({ type: 'video-failed', index: S.video.index });       // the main process converts it if it can, or moves on
  });

  // ---------- overlays ----------
  let cx = me.union.x + me.union.width / 2, cy = me.union.y + me.union.height / 2;
  let isCenter = cx >= me.bounds.x && cx < me.bounds.x + me.bounds.width && cy >= me.bounds.y && cy < me.bounds.y + me.bounds.height;
  function refreshCenter() {
    cx = me.union.x + me.union.width / 2; cy = me.union.y + me.union.height / 2;
    isCenter = cx >= me.bounds.x && cx < me.bounds.x + me.bounds.width && cy >= me.bounds.y && cy < me.bounds.y + me.bounds.height;
  }
  const clockEl = $('#clockFace'), breathEl = $('#breath'), coEl = $('#chatOverlay'), ring = $('#breath .ring'), breathTxt = $('#breath span');
  // when a cat lands (catIn, 1.1 s in style.css) after waiting d seconds, then starts breathing, each cat out of step with the others
  const CAT_IN = 1.1;
  function landAt(c, d) {
    const k = +c.dataset.k || 0;
    c.style.animationDelay = `${d.toFixed(2)}s`;
    c.catT0 = performance.now() / 1000; c.catBreath = d + CAT_IN + (k * 1.1) % 3.6;       // (catMotion: its blinking and tail from now, its breathing once it's down)
    const cs = catState(c); cs.act = null; cs.next = performance.now() + (d + CAT_IN) * 1000 + 5000 + Math.random() * 8000;       // settled in before it gets up to anything
  }
  // 0 → 1 → 0 over one unit of t, easing in and out at both ends (the curve the CSS animations had, near enough)
  const wave = (t) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  // An awake cat breathes (3.6 s), blinks (every 5.2 s), swings its tail (2.8 s) and its fringe glows (4.4 s). Set here, on each
  // frame Drift draws (tickOverlays), rather than as infinite CSS animations: those ran at the monitor's refresh rate and had every
  // window composited that often, two to five times as often as the scene draws. Asleep, or with reduced motion, it holds still.
  // On top of that it gets up to things (catAct): a hop, a curious tilt, a stretch, a flick of the tail, a stroll along the edge,
  // a look at a neighbour, a catnap. It turns to face the mouse, a cat that's just arrived, or the chat when a message comes in;
  // it's pleased to be pointed at and petted (a click), up to a point; it bobs to the music; and it says so in a little picture
  // over its head (catSay). All of it moves and fades the pictures cats.js drew once: nothing about a cat is drawn again.
  // Nobody at this screen for a while (no mouse or keys over it), its cats doze off one by one, and wake when someone's back:
  // asleep, nothing about them moves, so an unattended screen costs less too.
  function catSet(el, prop, v) { if (el.catSet === undefined) el.catSet = {}; if (el.catSet[prop] !== v) { el.catSet[prop] = v; el.style[prop] = v; } }
  function catClass(el, cls, on) { if (el.catCls === undefined) el.catCls = {}; if (el.catCls[cls] !== on) { el.catCls[cls] = on; el.classList.toggle(cls, on); } }
  // each cat's own temper, the same on every screen: how often it gets up to something, whether it bobs to music, how many pets
  // in a row it puts up with
  const catRand = (k, n) => { const v = Math.sin((k + 1) * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v); };
  const CAT_PERS = CAT_NAMES.map((_, k) => ({ energy: 0.6 + catRand(k, 1) * 0.9, bops: catRand(k, 2) < 0.65, patience: 3 + Math.floor(catRand(k, 3) * 4) }));
  const CAT_NAP_AFTER = 4 * 60 * 1000, CAT_SAY = 1300;       // nobody about this long and they doze off; how long a picture over its head lasts
  const CAT_ACTS = { hop: 420, tilt: 1400, stretch: 1500, flick: 800 };       // how long each lasts, ms (a stroll: as long as its walk)
  let catInputAt = performance.now(), catPtr = null, catRow = { left: 0, top: 0, bottom: 0, at: -1e9 }, catW = 36;       // (catW: measured as each lands)
  let coCatsEl = null, mbLyrScrollAt = 0;
  const catRange = document.createRange();
  let catPerchPos = { el: null, x: 0, y: 0, at: -1e9 };
  // singing along: while Media's lyrics are up here and timed, mbLyrTick puts the word being sung (or, timed by the line, the line)
  // in catPerch each time it ticks, and one cat here (catSinger) hops onto it, word to word, and back to its spot when they stop
  let catPerch = { el: null, at: 0 }, catSinger = null, catLyrSent = false;
  function catState(c) {
    return c.cs || (c.cs = { act: null, next: performance.now() + 8000, face: 1, faceTo: 1, lookX: null, lookUntil: 0, joyUntil: 0, say: null,
      pets: [], nap: 0, napAt: 0, greetAt: 0, last: performance.now(), tailPh: 0, beatSeen: 0, beatN: 0 });
  }
  const catRowMeasure = () => { const el = coCatsEl || $('#coCats'); if (!el) return; const r = el.getBoundingClientRect(); catRow = { left: r.left, top: r.top, bottom: r.bottom, at: performance.now() }; catW = catEls[0].offsetWidth || catW; };
  addEventListener('resize', () => { catRow.at = -1e9; catPerchPos.el = null; mbLyrScrollAt = performance.now(); }, { passive: true });
  const catXOf = (c) => parseFloat(c.style.getPropertyValue('--cat-x')) || 0;
  const catAwakeHere = () => catEls.filter((c) => c.classList.contains('here') && !c.classList.contains('leaving') && !catState(c).nap && !coEl.classList.contains('asleep'));
  function catAct(c, kind, o = {}) {
    const cs = catState(c);
    if (cs.nap || (cs.act && (cs.act.kind === 'walk' || !o.force))) return false;       // (one thing at a time, never restarted mid-way; a stroll isn't cut short)
    cs.act = { kind, t0: performance.now(), d: CAT_ACTS[kind] || 1000, ...o }; return true;
  }
  function catSay(c, kind) {       // never restarted mid-way: a second one while one shows is dropped
    const cs = catState(c), now = performance.now();
    if (cs.nap || (cs.say && now - cs.say.t0 < CAT_SAY)) return;
    cs.say = { kind, t0: now };
    const e = c.querySelector('.catEmote');
    if (e.dataset.e !== kind) { e.dataset.e = kind; const u = Cats.emote(kind); if (u) e.src = u; else e.removeAttribute('src'); }
  }
  // the roomiest free spot along the edge, near x if given (within ±near px)
  function catSpot(c, x = null, near = 0) {
    const room = catRoom(), w = (c.getBoundingClientRect().width || 33) + 8;
    const taken = catEls.filter((o) => o !== c && o.classList.contains('here') && !o.classList.contains('leaving')).map(catXOf);
    const pick = () => Math.max(0, Math.min(room, x === null ? Math.random() * room : x + (Math.random() * 2 - 1) * near));
    let best = pick(), bestGap = -1;
    for (let i = 0; i < 24; i++) {       // the roomiest of a few random spots, so it doesn't land on another cat
      const s = pick(), gap = Math.min(Infinity, ...taken.map((t) => Math.abs(t - s)));
      if (gap >= w) return s;
      if (gap > bestGap) { best = s; bestGap = gap; }
    }
    return best;
  }
  // a stroll to x: --cat-x jumps there at once (so other cats and the name tag see where it's going) and a translate walks it over
  function catWalk(c, to) {
    const from = catXOf(c), x = Math.round(to), dx = from - x;
    if (Math.abs(dx) < 8) return false;
    const cs = catState(c); if (cs.nap) return false;
    c.style.setProperty('--cat-x', x + 'px'); catTagOff(+c.dataset.k);
    cs.act = { kind: 'walk', t0: performance.now(), d: Math.min(3200, Math.max(700, Math.abs(dx) / 50 * 1000)), dx };
    return true;
  }
  // nothing going on: something to do, weighted by what makes sense now
  function catIdle(c, cs, now, music) {
    const k = +c.dataset.k || 0, per = CAT_PERS[k], others = catAwakeHere().filter((o) => o !== c);
    const opts = [['tilt', 3], ['flick', 2.5], ['hop', 1], ['stretch', 1.2], ['walk', 2], ['huh', 0.5], ['nap', 0.35], ['look', others.length ? 1.5 : 0], ['note', music && per.bops ? 2.5 : 0]];
    let r = Math.random() * opts.reduce((s, o) => s + o[1], 0), pick = 'tilt';
    for (const [n, w] of opts) { if ((r -= w) < 0) { pick = n; break; } }
    cs.next = now + (7000 + Math.random() * 14000) / per.energy;
    if (pick === 'walk') { if (!catWalk(c, catSpot(c, catXOf(c), 180))) catAct(c, 'flick'); }
    else if (pick === 'huh') { catAct(c, 'tilt', { dir: Math.random() < 0.5 ? -1 : 1 }); catSay(c, 'huh'); }
    else if (pick === 'nap') { cs.nap = now + 40000 + Math.random() * 80000; }       // a catnap: up again by itself
    else if (pick === 'look') { const o = others[Math.floor(Math.random() * others.length)]; cs.lookX = catXOf(o) + catW / 2; cs.lookUntil = now + 2500; }
    else if (pick === 'note') { catAct(c, 'tilt', { dir: Math.random() < 0.5 ? -1 : 1 }); catSay(c, 'note'); }
    else catAct(c, pick, pick === 'tilt' ? { dir: Math.random() < 0.5 ? -1 : 1 } : {});
  }
  // where a singing cat's paws go: on top of the word (a whole line: the middle of its first row of text), in the window
  function catPerchAt(el, now) {
    // Reuse measured coordinates while the lyrics aren't actively scrolling/panning, avoiding 60 fps forced layouts
    if (catPerchPos.el === el && now - mbLyrScrollAt > 350 && now - catPerchPos.at < 500) return catPerchPos;
    let r = el.getBoundingClientRect();
    if (!el.classList.contains('w')) { catRange.selectNodeContents(el); r = catRange.getClientRects()[0] || r; }
    catPerchPos = { el, x: r.left + r.width / 2, y: r.top + r.height * 0.14, at: now };       // (a little into the box: on the letters, not above them)
    return catPerchPos;
  }
  // singing along: where it is on a hop to the word being sung, or sitting on it (following it as the lines scroll), or on its way
  // back to its spot on the edge, as an offset from that spot. Each new word is a new hop from wherever it is, mid-air or not.
  // null: on the edge as usual
  function catSing(c, cs, perch, now) {
    if (!perch && !cs.sing) return null;
    if (now - catRow.at > 500) catRowMeasure();
    const hx = catRow.left + catXOf(c) + catW / 2, hy = catRow.bottom;       // (its paws rest on the row's bottom)
    let to = { x: 0, y: 0 };
    if (perch) {
      const p = catPerchAt(perch, now);
      to = { x: Math.max(catW / 2, Math.min(innerWidth - catW / 2, p.x)) - hx, y: Math.max(catW * 0.7, Math.min(innerHeight, p.y)) - hy };       // (kept on screen while the camera pans)
    }
    const s = cs.sing;
    if (!s || s.el !== perch) {
      const fx = s ? s.ax : 0, fy = s ? s.ay : 0, dist = Math.hypot(to.x - fx, to.y - fy);
      cs.sing = { el: perch, t0: now, d: Math.max(160, Math.min(450, 120 + dist * 0.3)), fx, fy, ax: fx, ay: fy,
        dir: to.x < fx - 2 ? -1 : to.x > fx + 2 ? 1 : 0, lift: Math.min(catW * 0.9, catW * 0.3 + dist * 0.1) };
      if (!s) { cs.act = null; catTagOff(+c.dataset.k); }
      else if (perch && Math.random() < (perch.classList.contains('w') ? 0.04 : 0.15)) catSay(c, 'note');       // (now and then a note over its head)
    }
    const g = cs.sing, q = Math.min(1, (now - g.t0) / g.d), e = ease(q), air = Math.sin(Math.PI * q), since = now - g.t0 - g.d;
    if (q >= 1 && !perch) { cs.sing = null; return null; }       // home
    g.ax = g.fx + (to.x - g.fx) * e; g.ay = g.fy + (to.y - g.fy) * e - air * g.lift;
    return { x: g.ax, y: g.ay, dir: q < 1 ? g.dir : 0, air, squash: since >= 0 && since < 120 ? Math.sin(Math.PI * since / 120) : 0 };       // (a little squash as it lands)
  }
  // asleep: the whole overlay's (a video plays); still: reduced motion; music: { age } of the last beat while music plays; perch:
  // the word it's to sit on (catSing)
  function catMotion(c, asleep, still, music, perch = null) {
    const p = c.catParts || (c.catParts = { eyes: c.querySelectorAll('.cl-eyes'), tail: c.querySelectorAll('.cl-tail, .cl-haloTail'), bang: c.querySelectorAll('.cl-bang, .cl-haloBang'),
      clip: c.querySelector('.catClip'), say: c.querySelector('.catEmote') });
    const cs = catState(c), now = performance.now(), dt = Math.min(200, now - cs.last), k = +c.dataset.k || 0;
    cs.last = now;
    // dozing off with nobody about, one by one over a minute and a half; waking, one by one, when someone's back
    if (!asleep) {
      if (perch && cs.nap > now + 1500) cs.nap = now + 400;       // (singing along: one dozing wakes up for it, and it stays awake)
      const idle = !perch && now - catInputAt > CAT_NAP_AFTER;
      if (idle && !cs.nap) { if (!cs.napAt) cs.napAt = now + Math.random() * 90000; else if (now >= cs.napAt) { cs.nap = Infinity; cs.napAt = 0; } }
      if (!idle) { cs.napAt = 0; if (cs.nap === Infinity) cs.nap = now + 150 + Math.random() * 1300; }
      if (cs.nap && now >= cs.nap) { cs.nap = 0; cs.act = null; catAct(c, 'stretch'); cs.joyUntil = now + CAT_ACTS.stretch; cs.next = now + 6000 + Math.random() * 6000; }
    }
    catClass(c, 'zz', !!cs.nap && !asleep);
    if (asleep || still || cs.nap) {
      catSet(c, 'transform', ''); catSet(p.clip, 'transform', '');
      for (const l of [...p.eyes, ...p.tail]) catSet(l, 'transform', '');
      for (const l of p.bang) catSet(l, 'opacity', '');
      catClass(c, 'joy', false); catClass(p.say, 'on', false); cs.say = null; cs.sing = null;
      if (!cs.nap) cs.act = null;
      return;
    }
    const sg = catSing(c, cs, perch, now);
    if (sg) { cs.next = Math.max(cs.next, now + 3000); if (cs.act && (cs.act.kind === 'walk' || cs.act.kind === 'hop')) cs.act = null; }       // (nothing else to do meanwhile)
    if (!cs.act && now > cs.next) catIdle(c, cs, now, music);
    const t = now / 1000 - (c.catT0 || 0), tb = t - (c.catBreath || 0), br = tb > 0 ? wave(tb / 3.6) : 0;
    let tx = 0, ty = 0, rot = 0, sx = 1 + 0.035 * br, sy = 1 - 0.03 * br, flick = 0, brisk = now < cs.joyUntil;
    // bobbing to the music: a little dip on each beat, leaning one way then the other
    if (music && CAT_PERS[k].bops) {
      if (music.at !== cs.beatSeen) { cs.beatSeen = music.at; cs.beatN++; }
      const e = Math.exp(-music.age * 9);
      sy *= 1 - 0.07 * e; sx *= 1 + 0.045 * e; rot += (cs.beatN % 2 ? 3 : -3) * e;
    }
    const a = cs.act;
    if (a) {
      const q = Math.max(0, Math.min(1, (now - a.t0) / a.d)), env = q < 0.2 ? ease(q / 0.2) : q > 0.8 ? ease((1 - q) / 0.2) : 1;
      if (a.kind === 'hop') {
        const air = Math.sin(Math.PI * q), squash = q < 0.15 ? Math.sin(Math.PI * q / 0.15) : q > 0.85 ? Math.sin(Math.PI * (q - 0.85) / 0.15) : 0;
        ty -= air * catW * 0.3 * (a.big || 1); sy *= (1 - 0.14 * squash) * (1 + 0.06 * air); sx *= 1 + 0.1 * squash;
      } else if (a.kind === 'tilt') rot += (a.dir || 1) * 9 * env;
      else if (a.kind === 'stretch') { sx *= 1 + 0.16 * env; sy *= 1 - 0.14 * env; brisk = true; }
      else if (a.kind === 'flick') flick = 18 * Math.sin(q * 6 * Math.PI) * (1 - q);
      else if (a.kind === 'walk') {
        const steps = Math.max(2, Math.round(a.d / 190));
        tx = a.dx * (1 - ease(q)); ty -= Math.abs(Math.sin(q * steps * Math.PI)) * catW * 0.06; brisk = true;
      }
      if (q >= 1) cs.act = null;
    }
    if (sg) {
      tx = sg.x; ty += sg.y; sy *= (1 - 0.14 * sg.squash) * (1 + 0.06 * sg.air); sx *= 1 + 0.1 * sg.squash;
      if (sg.air > 0.05) brisk = true;       // (pleased mid-hop: happy eyes and a quick tail)
    }
    // which way it faces: where it's hopping or walking, else what it's looking at (a newcomer, the chat), else the mouse when it's near
    const mid = catXOf(c) + tx + catW / 2;
    if (sg && sg.dir) cs.faceTo = sg.dir;
    else if (sg) { /* sitting on a word: it keeps facing the way it hopped */ }
    else if (a && a.kind === 'walk') cs.faceTo = a.dx > 0 ? -1 : 1;
    else if (now < cs.lookUntil && cs.lookX !== null) cs.faceTo = cs.lookX < mid - 4 ? -1 : cs.lookX > mid + 4 ? 1 : cs.faceTo;
    else if (catPtr && now - catPtr.at < 4000 && Math.abs(catPtr.y - catRow.top) < 240) {
      const px = catPtr.x - catRow.left;
      if (Math.abs(px - mid) < 360 && Math.abs(px - mid) > 6) cs.faceTo = px < mid ? -1 : 1;
    }
    const turn = dt / 75;       // all the way round in 150 ms
    cs.face += Math.max(-turn, Math.min(turn, cs.faceTo - cs.face));
    const f = Math.abs(cs.face) < 0.06 ? Math.sign(cs.faceTo) * 0.06 : cs.face;
    catSet(p.clip, 'transform', f > 0.999 ? '' : `scaleX(${f.toFixed(3)})`);
    let tf = '';
    if (Math.abs(tx) > 0.05 || Math.abs(ty) > 0.05) tf += `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) `;
    if (Math.abs(rot) > 0.05) tf += `rotate(${rot.toFixed(2)}deg) `;
    if (Math.abs(sx - 1) > 0.0004 || Math.abs(sy - 1) > 0.0004) tf += `scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    catSet(c, 'transform', tf.trim());
    catClass(c, 'joy', brisk && (!a || a.kind !== 'walk'));
    const b = (t / 5.2) % 1, shut = b < 0.92 ? 0 : b < 0.95 ? (b - 0.92) / 0.03 : 1 - (b - 0.95) / 0.05;       // shut quickly, open a little slower
    const eyes = shut > 0 ? `scaleY(${(1 - 0.92 * shut).toFixed(3)})` : '';
    for (const l of p.eyes) catSet(l, 'transform', eyes);
    cs.tailPh += dt / 1000 / (brisk ? 1.1 : 2.8);       // pleased or walking, the tail goes quicker, and higher
    const tail = `rotate(${(-4 + 10 * wave(cs.tailPh) + (brisk ? 4 : 0) + flick).toFixed(2)}deg)`;
    for (const l of p.tail) catSet(l, 'transform', tail);
    const bang = (1 - 0.65 * wave(t / 4.4)).toFixed(3);
    for (const l of p.bang) catSet(l, 'opacity', bang);
    // what it says: pops up, floats up a little, fades
    if (cs.say) {
      const q = (now - cs.say.t0) / CAT_SAY;
      if (q >= 1) { cs.say = null; catClass(p.say, 'on', false); }
      else {
        const s = q < 0.12 ? 0.4 + 0.75 * (q / 0.12) : q < 0.2 ? 1.15 - 0.15 * ((q - 0.12) / 0.08) : 1;
        catSet(p.say, 'transform', `translateY(${(-q * catW * 0.5).toFixed(1)}px) scale(${s.toFixed(3)})`);
        catSet(p.say, 'opacity', (q > 0.65 ? 1 - (q - 0.65) / 0.35 : 1).toFixed(3));
        catClass(p.say, 'on', true);
      }
    }
  }
  // petted (a click on it): pleased, a heart and a purr, a rub against the hand; one pet too many in a row and it's had
  // enough: a "!" and it walks off. One that's napping just wakes up, puzzled
  function catPet(c) {
    const cs = catState(c), now = performance.now(), per = CAT_PERS[+c.dataset.k || 0];
    if (coEl.classList.contains('asleep')) return;
    if (cs.nap) { cs.nap = now; catInputAt = now; setTimeout(() => catSay(c, 'huh'), 200); return; }
    cs.pets = cs.pets.filter((x) => now - x < 3000); cs.pets.push(now);
    if (cs.pets.length > per.patience) {
      cs.pets = []; cs.joyUntil = 0; catSay(c, 'bang'); catMew('w', 0.6);
      const px = catPtr ? catPtr.x - catRow.left : catXOf(c), away = catXOf(c) + (catXOf(c) + catW / 2 < px ? -1 : 1) * 160;
      setTimeout(() => catWalk(c, catSpot(c, away, 80)), 350);
      return;
    }
    cs.joyUntil = now + 1800; catSay(c, 'heart'); catPurr();
    if (!cs.act) catAct(c, 'tilt', { dir: catPtr && catPtr.x - catRow.left < catXOf(c) + catW / 2 ? -1 : 1 });
  }
  // the cats' own sounds, at the Sounds level (the mixer's Sounds row): a short kitten trill, made with Web Audio like the meows below
  const catVol = () => (S.mixer.sfxMute ? 0 : mixMaster() * sfxVol());
  let purrUntil = 0;
  function catPurr() {
    const vol = catVol(); if (vol <= 0) return;
    const a = mewCtx || (mewCtx = new AudioContext()); if (a.currentTime < purrUntil) return;
    // a kitten's trill, "prrr-rp": a small soft voice fluttering ~30 times a second as it rises, then a little chirp up at the
    // end. Light and high, not a big cat's rumble. j: each one a touch higher or lower than the last
    const t = a.currentTime + 0.01, dur = 0.42, j = 1 + (Math.random() - 0.5) * 0.08; purrUntil = t + 0.5;
    const out = a.createGain(); out.connect(a.destination);
    const tone = a.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 2600; tone.connect(out);       // (soft: no buzz on top)
    const voice = a.createOscillator(), shape = a.createGain(), flutter = a.createOscillator(), depth = a.createGain();
    voice.type = 'triangle';
    voice.frequency.setValueAtTime(520 * j, t); voice.frequency.exponentialRampToValueAtTime(640 * j, t + dur * 0.7); voice.frequency.exponentialRampToValueAtTime(600 * j, t + dur);
    shape.gain.value = 0.55; depth.gain.value = 0.45; flutter.type = 'sine';       // the "rrr": the voice's level fluttering
    flutter.frequency.setValueAtTime(28, t); flutter.frequency.linearRampToValueAtTime(34, t + dur); flutter.connect(depth).connect(shape.gain);
    const env = a.createGain(), v = 0.16 * vol;
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(v, t + 0.04); env.gain.setValueAtTime(v, t + dur - 0.08); env.gain.linearRampToValueAtTime(0.0001, t + dur);
    voice.connect(shape).connect(env).connect(tone);
    // the "rp": a quick sine chirp rising at the end
    const chirp = a.createOscillator(), cg = a.createGain(), c0 = t + dur - 0.02, cd = 0.09;
    chirp.type = 'sine'; chirp.frequency.setValueAtTime(720 * j, c0); chirp.frequency.exponentialRampToValueAtTime(1150 * j, c0 + cd);
    cg.gain.setValueAtTime(0, c0); cg.gain.linearRampToValueAtTime(0.13 * vol, c0 + 0.015); cg.gain.exponentialRampToValueAtTime(0.0001, c0 + cd);
    chirp.connect(cg).connect(tone);
    voice.start(t); flutter.start(t); chirp.start(c0);
    voice.stop(t + dur + 0.02); flutter.stop(t + dur + 0.02); chirp.stop(c0 + cd + 0.02);
  }
  const catMew = (ch, lvl) => { const vol = catVol(); if (vol > 0) mew(ch, lvl * vol); };
  // a message in the chat over this screen: the cats look over at it; a cat whose name is in it is delighted; "meow" gets
  // a hop from each of them in turn
  coEl.addEventListener('catperk', (e) => {
    const text = String(e.detail || ''), now = performance.now(), awake = catAwakeHere();
    catEls.forEach((c, k) => {
      if (!c.classList.contains('here') || c.classList.contains('leaving') || !new RegExp(`\\b${CAT_NAMES[k]}\\b`, 'i').test(text)) return;
      const cs = catState(c);
      if (cs.nap) { cs.nap = now; return; }
      cs.joyUntil = now + 1800; catAct(c, 'hop', { big: 1.3, force: true }); catSay(c, 'heart');
    });
    awake.forEach((c, i) => { const cs = catState(c); cs.lookX = -200; cs.lookUntil = now + 2500 + i * 90; });
    if (/\bmeow\b/i.test(text)) awake.forEach((c, i) => catAct(c, 'hop', { t0: now + i * 130 }));
    else if (awake.length && Math.random() < 0.3) catAct(awake[Math.floor(Math.random() * awake.length)], 'hop');
  });
  // what the mouse and keys are doing over this window: where the cats look, and whether anyone's about
  addEventListener('mousemove', (e) => {
    const now = performance.now(); catInputAt = now; catPtr = { x: e.clientX, y: e.clientY, at: now };
    if (now - catRow.at > 500 && coEl.classList.contains('cat')) catRowMeasure();
  }, { passive: true });
  for (const ev of ['mousedown', 'keydown', 'wheel']) addEventListener(ev, () => { catInputAt = performance.now(); }, { passive: true, capture: true });
  api.on('cmd', (c) => { if (c && c.type === 'pointer-moved') catInputAt = performance.now(); });       // (over a Surf page the window doesn't see the mouse)
  // for the test (DRIFT_TESTCATS): nobody about since long ago, and every cat dozes off now rather than over a minute and a half
  // calm: none of them gets up to anything till told otherwise, so its layers can be looked at at rest
  window.catTest = {
    idle: () => { catInputAt = -1e9; for (const c of catEls) catState(c).napAt = performance.now(); },
    calm: (on) => { catInputAt = performance.now(); for (const c of catEls) Object.assign(catState(c), on ? { next: Infinity, act: null, nap: 0, napAt: 0, joyUntil: 0, lookUntil: 0 } : { next: performance.now() + 2000 }); },
  };
  // the cats: the drawing in index.html is only a template. cats.js draws its pieces once into small images, and each cat is
  // a stack of those (all the cats share them), which CSS only moves. They sit in a row under the chat.
  const catEls = (() => {
    const tpl = $('#coCat'), row = document.createElement('div'), out = [];
    row.id = 'coCats'; coCatsEl = row; tpl.replaceWith(row); Cats.start(tpl);
    for (let k = 0; k < CAT_MAX; k++) out.push(row.appendChild(Cats.make()));
    out.forEach((c, k) => { c.dataset.k = k; landAt(c, 0); });
    // each has its own name (the same cat k on every screen), shown in a little tag above it while the mouse is on it
    const tag = document.createElement('span'); tag.id = 'coCatTag'; row.append(tag);
    out.forEach((c, k) => {
      c.dataset.name = CAT_NAMES[k]; c.setAttribute('role', 'img'); c.setAttribute('aria-label', CAT_NAMES[k]);
      c.addEventListener('mouseenter', () => {
        if (catState(c).sing) return;       // (up on the lyrics: its tag would show back on the edge)
        tag.textContent = CAT_NAMES[k]; tag.dataset.for = k;
        tag.style.left = Math.round((parseFloat(c.style.getPropertyValue('--cat-x')) || 0) + (c.getBoundingClientRect().width || 33) / 2) + 'px';
        tag.classList.add('on');
        // pointed at: pleased to see you (a hop and happy eyes, not more than every 10 s); napping, it stirs and wakes
        const cs = catState(c), now = performance.now();
        if (coEl.classList.contains('asleep') || cs.act) return;
        if (cs.nap) { if (cs.nap !== Infinity) cs.nap = now + 600; return; }
        if (now - cs.greetAt > 10000) { cs.greetAt = now; cs.joyUntil = now + 1200; catAct(c, 'hop'); }
      });
      c.addEventListener('mouseleave', () => tag.classList.remove('on'));
      // (a click on a cat pets it: it doesn't also open or close the panel, which would shoo it)
      c.addEventListener('mousedown', (e) => { if (e.button !== 0) return; e.stopPropagation(); e.preventDefault(); catPet(c); });
    });
    return out;
  })();
  const catTagOff = (k) => { const t = $('#coCatTag'); if (t.dataset.for === String(k)) t.classList.remove('on'); };
  let catWas = '';
  // spread the cats on this screen at random along the edge, never overlapping (called again when the overlay moves: lift in chat.js)
  // where along the edge the cats can sit (the panel's top while it shows, else the bottom of the screen), and a free spot on it
  const catRoom = () => { const pan = $('#panel'); return Math.max(0, (pan.classList.contains('show') ? pan.offsetWidth - 44 : innerWidth - 56) - (catEls[0].getBoundingClientRect().width || 33)); };
  // i: its place among the cats landing at once, so they come one after another (a moment after the overlay fades back in)
  function placeCat(c, i = 0) {
    landAt(c, 0.15 + i * 0.14);
    c.style.setProperty('--cat-x', Math.round(catSpot(c)) + 'px');
    catRow.at = -1e9;       // (measured again at the next mouse move: the edge may have moved)
    catW = c.offsetWidth || catW;
  }
  function fadeOff(c) {       // gone to another screen: it fades away where it sat
    c.classList.add('leaving');
    setTimeout(() => { if (c.classList.contains('leaving')) c.classList.remove('here', 'leaving'); }, 400);
  }
  // Opening or closing the panel (or its bar) the cats sit on shoos them: most of them go to another screen. main.js decides
  // which; the overlay is faded out meanwhile (lift in chat.js), and the ones that stay land somewhere new on the new edge.
  let shooAt = 0;
  coEl.addEventListener('catshoo', () => {
    if (!S.cat || performance.now() < 3000 || performance.now() - shooAt < 800 || !catEls.some((c) => c.classList.contains('here'))) return;
    shooAt = performance.now(); api.cmd({ type: 'cat-shoo', from: me.index });
  });
  function scatterCats() {       // the edge moved (lift in chat.js): every cat here takes a new spot on it
    catRow.at = -1e9;
    const all = catEls.filter((c) => c.classList.contains('here') && !c.classList.contains('leaving'));
    // one up singing on the lyrics stays on its word, and its spot moves to the new edge quietly, for when it hops back down
    const here = all.filter((c) => !catState(c).sing);
    for (const c of all) if (catState(c).sing) c.style.setProperty('--cat-x', Math.round(catSpot(c)) + 'px');
    $('#coCatTag').classList.remove('on');
    here.forEach((c) => c.style.removeProperty('--cat-x'));
    here.forEach((c) => { c.classList.remove('here'); const cs = catState(c); cs.act = null; cs.say = null; });
    void coEl.offsetWidth;       // (seen without 'here' for a moment, so they land again rather than just jump)
    here.forEach((c, i) => { c.classList.add('here'); placeCat(c, i); });
  }
  coEl.addEventListener('catmove', scatterCats);
  $('#catCount').max = CAT_MAX;
  $('#catCount').addEventListener('input', (e) => { fill(e.target); $('#o-catCount').textContent = e.target.value; P({ catCount: +e.target.value }); });
  const ease = (x) => x * x * (3 - 2 * x);
  let lastClock = '', lastClockBucket = -1, lastClockLook = '', accentAt = 0, pgAt = 0, thumbAt = 0, clockRect = null;
  const clockTime = $('#clockFace .time'), clockHm = $('#clockFace .hm'), clockAp = $('#clockFace .ap'), clockDate = $('#clockFace .date'), clockRuleBox = $('#clockFace .rule'), clockRule = $('#clockFace .rule i');
  function measureClockRect() {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const el of [clockTime, clockAp, clockRuleBox, clockDate]) {
      if (!el) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      if (box.left < l) l = box.left;
      if (box.top < t) t = box.top;
      if (box.right > r) r = box.right;
      if (box.bottom > b) b = box.bottom;
    }
    clockRect = l < r ? { l: l - 14, t: t - 14, r: r + 14, b: b + 14 } : null;
  }
  function syncClockHover(x, y) {
    if (!clockEl.classList.contains('on') || x === null) {
      clockEl.classList.remove('hover-hide');
      return;
    }
    if (!clockRect) measureClockRect();
    const hit = !!(clockRect && x >= clockRect.l && x <= clockRect.r && y >= clockRect.t && y <= clockRect.b);
    clockEl.classList.toggle('hover-hide', hit);
  }
  addEventListener('resize', () => { clockRect = null; }, { passive: true });
  const seekBar = $('#seek'), vcurEl = $('#vcur'), vdurEl = $('#vdur');       // (the panel's seek bar, kept up to date each frame by tickOverlays)
  // the clock's format, from Settings (clockOpts): 12 or 24 hours, or Windows' own way; seconds on the big one only
  const fmts = new Map();
  const clockFmt = (secs) => {
    const o = S.clockOpts || {}, key = (o.hours || 'auto') + (secs ? 's' : '');
    if (!fmts.has(key)) fmts.set(key, new Intl.DateTimeFormat([], { hour: o.hours === '24' ? '2-digit' : 'numeric', minute: '2-digit', ...(secs ? { second: '2-digit' } : {}),
      ...(o.hours === '12' ? { hour12: true } : o.hours === '24' ? { hourCycle: 'h23' } : {}) }));
    return fmts.get(key);
  };
  // the small clock in the bottom bar, beside the exit button; the date shows on hover
  const barClock = $('#barClock');
  let barClockWas = '';
  const tickBarClock = () => {
    const d = new Date(), t = clockFmt(false).format(d);
    if (t === barClockWas) return;
    barClockWas = t; barClock.textContent = t;
    barClock.title = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  };
  tickBarClock(); setInterval(tickBarClock, 1000);
  let ringWas = '', ringAt = 0;
  const sleepOut = $('#o-sleep');
  function tickOverlays(dashCovers) {
    if (!dashCovers) {
    const showHere = S.mode !== 'span' || isCenter;
    // Media playing: a video, a Surf page making sound or playing a video, a friend's live Surf stream. Anything here that moves
    // each frame has every window composited again 60 times a second (see the cats below), and the media stutters. So meanwhile
    // the clock holds still (its colon stops pulsing, the minute rule moves once a second) and the breathing ring moves 10 times a second.
    const w = S.web || {}, surfPlays = !!w.audible || !!S.surfVideo || (!!w.open && !!w.stream && !!w.live);       // (surfVideo: a video playing there, sound or not: main.js)
    const bcLive = bcOn && bcList.some((t) => t.live);
    const mediaPlays = (!!S.videoLeader && !S.video.paused) || surfPlays || bcLive || !!S.extVideo || !!S.gameMode;
    const surfFull = document.body.classList.contains('surf-full');
    const medFull = document.body.classList.contains('media-full');
    const showClock = !!(S.clock && showHere && !surfFull && !medFull);
    const stillClock = mediaPlays || webUp || bcOn;
    clockEl.classList.toggle('on', showClock);
    clockEl.classList.toggle('still', stillClock);
    if (showClock) {
      const o = S.clockOpts || {}, look = `p-${o.place || 'top'} s-${o.size || 'm'}${o.date === false ? ' nodate' : ''}`;
      if (clockEl.dataset.look !== look) { clockEl.dataset.look = look; clockEl.className = clockEl.className.replace(/\b(p|s)-\S+|\bnodate\b/g, '').trim() + ' ' + look; clockRect = null; }
      const nowMs = Date.now(), bucket = Math.floor(nowMs / (o.secs ? 1000 : 60000)), lookKey = look + '|' + !!o.secs;
      if (bucket !== lastClockBucket || lookKey !== lastClockLook) {
        lastClockBucket = bucket; lastClockLook = lookKey;
        const d = new Date(nowMs), f = clockFmt(!!o.secs), t = f.format(d) + look;
        if (t !== lastClock) {
          const lenChanged = t.length !== lastClock.length;
          lastClock = t;
          if (lenChanged) clockRect = null;
          const parts = f.formatToParts(d), ap = parts.filter((x) => x.type === 'dayPeriod').map((x) => x.value).join('');
          // the hours and minutes, with the colon wrapped so it can pulse; AM/PM (where the locale uses it) set small beside them
          clockHm.innerHTML = parts.filter((x) => x.type !== 'dayPeriod').map((x) => x.type === 'literal' ? (/[:.]/.test(x.value) ? '<b>' + x.value.trim() + '</b>' : '') : x.value).join('');
          clockAp.textContent = ap; clockDate.textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
        }
      }
      // Over Surf or while media plays (unless seconds are explicitly shown), hold the minute bar steady so nothing mutates over the video every second
      const secInMin = (nowMs % 60000) / 1000;
      const rule = stillClock && !o.secs ? 'scaleX(1)' : `scaleX(${((stillClock ? Math.floor(secInMin) : secInMin) / 60).toFixed(4)})`;      // fills across each minute
      if (clockRule.style.transform !== rule) clockRule.style.transform = rule;
      // the colon breathes (.9 → .3 → .9 every 2 s), on the wall clock so every monitor's pulses together; held at .6 while media plays or over Surf/Broadcast
      const op = stillClock ? '0.6' : (0.9 - 0.6 * wave(nowMs / 2000)).toFixed(2);
      for (const colon of clockHm.children) if (colon.style.opacity !== op) colon.style.opacity = op;
      if (mouse.in && !clockRect) syncClockHover(mouse.x, mouse.y);
    } else {
      clockEl.classList.remove('hover-hide');
    }
    breathEl.classList.toggle('on', S.breathing && showHere && !bcOn);
    const maxCats = S.cat ? catCount() : 0;
    let catKey = '', anyCatWant = false;
    if (maxCats > 0 || catWas) {
      for (let k = 0; k < CAT_MAX; k++) {
        const here = k < maxCats && catAt[k] === me.index;
        if (here) anyCatWant = true;
        catKey += here ? '1' : '0';
      }
      if (!anyCatWant) catKey = '';
    }
    if (catKey !== catWas) {       // one arrived or left. One that's leaving fades away; the ones arriving land in free spots
      if (anyCatWant) Cats.ensure();
      const was = catWas; catWas = catKey;
      let landing = 0;
      const landed = [], settled = catEls.filter((c) => c.classList.contains('here') && !c.classList.contains('leaving'));
      catEls.forEach((c, k) => {
        if (catKey[k] === '1') { c.classList.remove('leaving'); if (!c.classList.contains('here')) { c.classList.add('here'); placeCat(c, landing++); landed.push(c); } }
        else if (c.classList.contains('here') && was[k] === '1' && S.cat && k < catCount()) { fadeOff(c); catTagOff(k); }
        else { c.classList.remove('here', 'leaving'); catTagOff(k); }
      });
      // the ones already here look round at a newcomer (the last to land, if several)
      if (landed.length) { const to = catXOf(landed[landed.length - 1]) + catW / 2, now = performance.now(); for (const c of settled) { const cs = catState(c); cs.lookX = to; cs.lookUntil = now + 2800; } }
    }
    let hasCatHere = false;
    if (anyCatWant || coEl.classList.contains('cat')) {
      for (let k = 0; k < catEls.length; k++) if (catEls[k].classList.contains('here')) { hasCatHere = true; break; }
    }
    coEl.classList.toggle('cat', hasCatHere);       // (one fading away still counts, till it's gone)
    // While a video plays (on any screen: they all draw in Chromium's one GPU process) the cats fall asleep. Awake, their breathing,
    // blinking and tail have every window drawn again 60 times a second, and with a 4K video that left no room for its frames: it
    // froze. Asleep, only their "z Z Z" changes: a letter about once a second, then a beat with none.
    // The same while Surf plays something (a page making sound) or shows a friend's live Surf stream: even drawn once and
    // only moved (cats.js), awake cats have every window composited again each frame, and a 60 fps video in Surf stuttered.
    // (window.catForce: DRIFT_CATCOST in main.js holds them 'awake' or 'asleep' to measure what they cost)
    const asleep = coEl.classList.contains('cat') && (window.catForce ? window.catForce === 'asleep' : mediaPlays), zStep = Math.floor(Date.now() / 1100) % 5;
    coEl.classList.toggle('asleep', asleep);
    // music playing (a beat in the last second and a half, the scenes listening): the cats that like to, bob to it
    const beatAge = beats[0] ? (Date.now() - beats[0]) / 1000 : 99, music = !asleep && beatAge < 1.5 && S.reactivity > 0 ? { age: beatAge, at: beats[0] } : null;
    // singing along to the lyrics (catPerch, kept fresh by mbLyrTick while they're up and timed): the same cat till it goes
    const perch = !asleep && !reduceMotion.matches && catPerch.el && catPerch.el.isConnected && performance.now() - catPerch.at < 400 ? catPerch.el : null;
    const sits = (c) => c && c.classList.contains('here') && !c.classList.contains('leaving');
    if (!perch) catSinger = null; else if (!sits(catSinger) || (catSinger !== catEls[0] && sits(catEls[0]))) catSinger = sits(catEls[0]) ? catEls[0] : catEls.find(sits) || null;       // (Miso, when here)
    // this screen showing a playing song's lyrics: main.js keeps Miso here (catPin)
    const lyrUp = !!S.cat && mbOn && mbScene === 'lyr' && mbLyrHas() && mbEl.classList.contains('playing');
    if (lyrUp !== catLyrSent) { catLyrSent = lyrUp; api.cmd({ type: 'cat-lyrics', from: me.index, on: lyrUp }); }
    let napping = false;
    for (const c of catEls) if (sits(c)) { catMotion(c, asleep, reduceMotion.matches, music, c === catSinger ? perch : null); napping = napping || !!catState(c).nap; catClass(c, 'singing', !!catState(c).sing); }
    const z = asleep || napping ? String(zStep > 3 ? 0 : zStep) : '';
    if (coEl.dataset.z !== z) coEl.dataset.z = z;
    if (S.breathing && showHere && !webUp && !bcOn && !(mediaPlays && performance.now() - ringAt < 100)) {
      ringAt = performance.now();
      // in · hold · out · rest, in seconds (Settings → Breathing guide → Rhythm), from the session's first breath (main.js breathAt):
      // every monitor's ring breathes together, and a new session starts on a breath in
      const o = S.breathOpts || {}, [pi, ph2, po, pr] = o.rhythm === 'custom' && Array.isArray(o.custom) ? o.custom : BREATH[o.rhythm] || BREATH.relax;
      const look = `s-${o.size || 'm'}${o.words === false ? ' nowords' : ''}`;
      if (breathEl.dataset.look !== look) { breathEl.dataset.look = look; breathEl.className = breathEl.className.replace(/\bs-\S+|\bnowords\b/g, '').trim() + ' ' + look; }
      const ph = ((Date.now() - (S.breathAt || 0)) / 1000) % (pi + ph2 + po + pr); let k, label;
      if (ph < pi) { k = ease(ph / pi); label = 'Breathe in'; }
      else if (ph < pi + ph2) { k = 1; label = 'Hold'; }
      else if (ph < pi + ph2 + po) { k = 1 - ease((ph - pi - ph2) / po); label = 'Breathe out'; }
      else { k = 0; label = o.rhythm === 'box' ? 'Hold' : 'Rest'; }
      const sc = `scale(${(0.45 + 0.55 * k).toFixed(4)})`;
      if (sc !== ringWas) { ringWas = sc; ring.style.transform = sc; }       // (still through a hold or a rest: nothing to draw again)
      if (breathTxt.textContent !== label) breathTxt.textContent = label;
    }
    }
    const barMusic = musicBar();
    panel.classList.toggle('hasmusic', barMusic);
    if (panel.classList.contains('show') && (barMusic || (videoOn() && vDur() > 0))) {
      const dur = barMusic ? musicPos.d : vDur();
      const now = barMusic ? musicPos.t + (S.music.playing ? (performance.now() - musicPos.at) / 1000 : 0) : jumpPos ?? vTime();
      // (each frame while the panel is up: only what changed is written)
      const sk = seekBar, at = Math.min(dur, now), title = barMusic ? 'Drag to move through the song' : '';
      if (+sk.max !== dur) sk.max = dur;
      if (sk.title !== title) sk.title = title;
      if (!seeking) { sk.value = at; const c = clockStr(at); if (vcurEl.textContent !== c) vcurEl.textContent = c; }
      fill(sk); const d = clockStr(dur); if (vdurEl.textContent !== d) vdurEl.textContent = d;
    }
    if (vtEl.classList.contains('on')) syncPausedTitle(sceneFor(S));       // (moved while paused: where it is now)
    if (tab === 'media' && panel.classList.contains('show') && videoOn() && performance.now() - pgAt > 1000) { pgAt = performance.now(); paintProgress(lib?.files.get(S.videoPath)); }
    if (S.palette === 'cycle' && performance.now() - accentAt > 1500) { accentAt = performance.now(); setAccent(); }
    if ((bjOn || gmOn || slOn) && S.palette === 'cycle') bjColors();
    if (performance.now() - thumbAt > (S.palette === 'cycle' ? 1000 : S.palette === 'content' ? 2000 : 250)) {
      thumbAt = performance.now();
      // Don't thrash 47 WebGL+2D scene thumbnails mid-ease during live content-aware colour transitions; repaint once the ease settles
      const contentEasing = S.palette === 'content' && contentAt > 0 && performance.now() - contentAt < contentMs;
      if (thumbsWanted() && !contentEasing) { spLastUsed = performance.now(); makeThumbs(); }
      else if (!thumbsWanted() && SP && performance.now() - spLastUsed > 60000) { SP.dispose?.(); SP = null; paintedRows.clear(); thumbDoneKey = ''; }
    }       // (the scenes' pictures, when the colours have moved: Cycle, What's playing)
    if (S.sleepAt > Date.now()) { const m = Math.ceil((S.sleepAt - Date.now()) / 60000); const sTxt = m + ' min left'; if (sleepOut.textContent !== sTxt) sleepOut.textContent = sTxt; } else if (sleepOut.textContent) sleepOut.textContent = '';
  }

  // ---------- thumbnails (created lazily on first Scenes picker / Scene Slots open) ----------
  let SP = null, spLastUsed = 0;
  function getSP() {
    spLastUsed = performance.now();
    if (!SP && window.SCENE_TERMS && window.driftScenePics) {
      SP = window.driftScenePics.composer(window.SCENE_TERMS, (id) => `scenes/${id}.png`);
      SP?.ready.then(() => { if (thumbsWanted()) makeThumbs(); });
    }
    return SP;
  }
  let thumbPalette = null, slOn = false, slViewKey = '', scViewNow = 'pick';
  const thumbsWanted = () => (panel.classList.contains('show') && panel.classList.contains('open') && tab === 'scenes' && scViewNow === 'pick') || slOn;
  const thumbCanvas = (el, w, h) => {       // the picture's canvas, first in el (made the first time)
    let c = el.firstElementChild;
    if (!c || !c.classList.contains('thumb')) { c = document.createElement('canvas'); c.className = 'thumb'; c.width = w; c.height = h; el.prepend(c); }
    return c;
  };
  // Each row stays in the composer's preserved canvas until its palette changes.
  const paintedRows = new Map();
  let thumbColors, thumbDoneKey = '';
  function paintScenePic(el, id) {       // (also Scene Slots' cards: opts.paint) false while there's no picture for it yet
    const sp = getSP();
    if (!sp || !sp.has(id) || thumbPalette === null) return false;
    if (paintedRows.get(id) !== thumbPalette) {
      if (!sp.paint(id, thumbColors)) return false;
      paintedRows.set(id, thumbPalette);
    }
    if (!sp.copy(thumbCanvas(el, sp.W, sp.H).getContext('2d'), id)) return false;
    el.dataset.thumb = thumbPalette; return true;
  }
  // The Games room's tiles: pictures of the tables, taken in every built-in palette (renderer/games/<id>.<palette>.jpg:
  // scripts/game-pics.js), as a table's colours can't be summed like a scene's. The palette that's on; Cycle fades from one
  // to the next as it blends; a palette of your own or What's playing, the built-in one closest to it (its main colour,
  // the accent, counting double: it's most of a table's colour).
  const gamePics = {};       // '<id>.<palette>' -> its Image, once loaded
  let gameKey = '', gamePaintQueued = false;
  function gamePic(id, p) {
    const k = id + '.' + p;
    if (!(k in gamePics)) {
      gamePics[k] = null;
      const i = new Image(); i.src = `games/${k}.jpg`;
      i.decode().then(() => {
        gamePics[k] = i;
        // Coalesce decodes without waiting for the next 250 ms palette check.
        if (!gamePaintQueued) {
          gamePaintQueued = true;
          requestAnimationFrame(() => { gamePaintQueued = false; makeThumbs(); });
        }
      }, () => {});
    }
    return gamePics[k];
  }
  function gameMix() {
    if (S.palette === 'cycle') {
      const t = cyclePhase(), i = Math.floor(t);
      return [cycleStop(i).game, cycleStop(i + 1).game, cycleEase(t - i)];
    }
    if (PALETTES[S.palette]) return [S.palette, S.palette, 0];
    const cols = currentColors(); let best = 'aurora', bd = Infinity;
    for (const id of PAL_IDS) {
      const d = rgb(id).reduce((s, c, j) => s + c.reduce((t, v, n) => t + (v - cols[j][n]) ** 2, 0) * (j === 2 ? 2 : 1), 0);
      if (d < bd) { bd = d; best = id; }
    }
    return [best, best, 0];
  }
  function paintGames() {
    const [a, b, k0] = gameMix(), k = Math.round(k0 * 50) / 50, key = `${a} ${b} ${k}`;       // (the fade in 50 steps: a few a second)
    const groupKey = scCatNow + ':' + key;
    if (groupKey === gameKey) return;
    let all = true;
    for (const el of document.querySelectorAll('#tiles .tgroup.on .tile.game:not([data-id="pulse"])')) {
      if (el.dataset.thumb === key) continue;
      const A = gamePic(el.dataset.id, a), B = k > 0 ? gamePic(el.dataset.id, b) : A;
      if (!A || !B) { all = false; continue; }
      const c = thumbCanvas(el, A.naturalWidth, A.naturalHeight), x = c.getContext('2d');
      x.globalAlpha = 1; x.drawImage(A, 0, 0, c.width, c.height);
      if (B !== A) { x.globalAlpha = k; x.drawImage(B, 0, 0, c.width, c.height); x.globalAlpha = 1; }
      el.dataset.thumb = key;
    }
    gameKey = all ? groupKey : '';       // a partial paint invalidates the previous palette too
  }
  // Give the selected view a frame before drawing the scene atlas. Rapid
  // switches coalesce and makeThumbs checks whether it is still needed.
  let thumbFrame = 0;
  function scheduleDashboardThumbs() {
    if (thumbFrame || !thumbsWanted()) return;
    thumbFrame = requestAnimationFrame(() => {
      thumbFrame = requestAnimationFrame(() => { thumbFrame = 0; makeThumbs(); });
    });
  }
  function makeThumbs() {
    if (!thumbsWanted()) return;
    const picker = panel.matches('.show.open') && tab === 'scenes' && scViewNow === 'pick';
    const games = scCatNow === 'games' || scCatNow === 'multi';
    if (picker && (games || scCatNow === 'all')) paintGames();
    if ((!picker || games) && !slOn) return;
    const sp = getSP();
    if (!sp || !sp.loaded) return;
    // Keep category changes and reel redraws on the same sample while Cycle moves every frame.
    thumbColors = currentColors(S.palette === 'cycle' ? Math.floor(Date.now() / 500) * 500 : undefined);
    thumbPalette = thumbColors.map(toHex).join('');
    const doneKey = `${picker && !games ? scCatNow : ''}|${slOn ? 1 : 0}|${thumbPalette}`;
    if (doneKey === thumbDoneKey) return;
    // Batch all WebGL atlas draws before 2D canvas blits so Chromium flushes the WebGL pipeline once instead of per tile.
    const todo = [], toPaint = new Set();
    if (picker && !games) {
      for (const el of document.querySelectorAll('#tiles .tgroup.on .tile[data-id]:not(.game)')) {
        const id = el.dataset.id;
        if (el.dataset.thumb !== thumbPalette && sp.has(id)) {
          todo.push([el, id, false]);
          if (paintedRows.get(id) !== thumbPalette) toPaint.add(id);
        }
      }
    }
    if (slOn) {
      for (const pic of document.querySelectorAll('#slTable .slPic')) {
        const id = pic.parentNode.dataset.id;
        if (pic.dataset.thumb !== thumbPalette && sp.has(id)) {
          todo.push([pic, id, true]);
          if (paintedRows.get(id) !== thumbPalette) toPaint.add(id);
        }
      }
    }
    let all = true;
    for (const id of toPaint) {
      if (sp.paint(id, thumbColors)) paintedRows.set(id, thumbPalette);
      else all = false;
    }
    for (const [el, id, isSlot] of todo) {
      if (sp.copy(thumbCanvas(el, sp.W, sp.H).getContext('2d'), id)) {
        el.dataset.thumb = thumbPalette;
        if (isSlot) el.classList.remove('none');
      } else all = false;
    }
    thumbDoneKey = all && !slOn ? doneKey : '';
  }

  // ---------- questions: "Close Drift?", and every other "are you sure?" ----------
  // Drift's own box, in place of the system's (confirm()), so it looks like the rest of Drift and stays on Drift's screen.
  // question({ title, note, detail, yes, no, danger, mon }) resolves true for yes, false for anything else: no, Esc, a click outside,
  // or another question taking its place. `detail` is a line shown as it is (a link's whole address); `danger: false` makes yes a
  // plain go-ahead rather than red. Enter answers with the button that has the keyboard (yes, to begin with); chat.js uses it too.
  // `alt` adds a third answer between no and yes: its button resolves 'alt' (a pick in a hub: play it just here).
  // `yesOff` shows yes but greys it out (sharing to a hub friends couldn't watch it in), and the keyboard starts on alt instead.
  const confirmEl = $('#confirm');
  let asking = null;       // { done(answer), quit }
  function question(o) {
    if (asking) asking.done(false);
    $('#confirmTitle').textContent = o.title || 'Are you sure?';
    $('#confirmNote').textContent = o.note || '';
    $('#confirmDetail').textContent = o.detail || ''; $('#confirmDetail').hidden = !o.detail;
    $('#confirmNo').textContent = o.no || 'Cancel';
    const yes = $('#confirmYes'), alt = $('#confirmAlt');
    yes.textContent = o.yes || 'OK'; yes.className = `btn ${o.danger === false ? 'primary' : 'danger'}`;
    yes.title = o.yesTip || ''; alt.textContent = o.alt || ''; alt.title = o.altTip || '';
    alt.style.display = o.alt ? '' : 'none'; alt.hidden = !o.alt;
    yes.disabled = !!o.yesOff;
    $('#confirmMon').style.display = o.mon ? '' : 'none';
    confirmEl.classList.add('on'); confirmEl.showModal(); (o.yesOff ? (o.alt ? alt : $('#confirmNo')) : yes).focus();
    return new Promise((resolve) => {
      asking = { quit: !!o.quit, done: (v) => { asking = null; confirmEl.classList.remove('on'); confirmEl.close(); resolve(v === 'alt' ? 'alt' : !!v); } };
    });
  }
  // A video or music picked while online in a hub (main.js mediaPlay): play it just here, share it to the hub (which asks
  // everyone first when someone else's is on: the vote card), or neither. The answer goes back as 'media-choice'.
  // c.reach (main.js shareCheck): friends elsewhere couldn't watch it (block: Share is greyed out, and says why), or might not.
  function askMedia(c) {
    if (c.download) {
      closeDlPop();
      question({ title: 'Open download', note: c.download, yes: 'Open in Drift', alt: 'Windows default app', danger: false })
        .then((v) => api.cmd({ type: 'media-choice', id: c.id, choice: v === 'alt' ? 'windows' : v ? 'drift' : 'cancel' }));
      return;
    }
    const what = String(c.title || 'this').slice(0, 80), hub = String(c.hub || 'the room').slice(0, 40), r = c.reach || null;
    const about = c.vote ? `${c.on || 'Something'} is on in ${hub}. Sharing asks everyone there to switch to yours.`
      : c.hosting ? `It replaces what you're sharing in ${hub} now.`
      : `Everyone online in ${hub} will watch along with you.`;
    const note = !r ? about : r.block ? String(r.text || '') : `${about}\n\n${String(r.text || '')}`;       // (#confirm p keeps the line breaks)
    question({ title: `Play “${what}”`, note, no: 'Cancel', alt: 'Just for me', altTip: 'Play it on this PC only. Nobody in the room sees it.',
      yes: c.vote ? 'Ask to share' : 'Share to room', yesOff: !!(r && r.block), danger: false,
      yesTip: r && r.block ? 'Friends on other networks can\'t reach this PC' : c.vote ? 'Everyone online votes, and it goes on if more than half agree' : 'Play it for everyone online in the room' })
      .then((v) => api.cmd({ type: 'media-choice', id: c.id, choice: v === 'alt' ? 'private' : v ? 'share' : 'cancel' }));
  }
  window.driftAsk = question;
  // Esc, the ✕ button and Alt+F4 all ask first. Enter closes, Esc (or a click outside) stays.
  function askQuit() {
    const p = S.p2p || {}, n = (p.peers || []).length;
    const note = p.role === 'host' && n ? `${n === 1 ? p.peers[0].name : n + ' friends'} will stop seeing your video.`
      : p.role === 'guest' ? `You'll leave ${p.host || 'your friend'}'s video.` : 'Your settings are saved for next time.';
    const multiWin = S.windowed && (S.screens || 1) > 1;
    const multiMon = !S.windowed && liveDisplays().filter((d) => !S.displaysOff.includes(d.index)).length > 1;
    const monBtn = $('#confirmMon');
    monBtn.textContent = multiWin ? 'Close this window' : 'Close this monitor';
    monBtn.title = multiWin ? 'Close only this Drift window and keep the others open.' : 'Turn Drift off on this monitor only. Turn it back on in Settings.';
    question({ title: 'Close Drift?', note, yes: 'Close Drift', no: 'Stay', quit: true, mon: multiWin || multiMon })
      .then((yes) => { if (yes) api.cmd({ type: 'quit' }); });
  }
  function closeAsk() { if (asking) asking.done(false); }

  // ---------- panel ----------
  const panel = $('#panel');
  const panelOpen = () => panel.matches('.show.open');
  function setPressed(button, on, cls = 'active') {
    button.classList.toggle(cls, on);
    button.ariaPressed = String(on);
  }
  const inControls = (el) => el?.closest?.('#watchList, #panel, #dashboard, #dashHome, #mixer, #subMenu, #shaderQuick, #surfBar, #winBar, #meCrop');
  // Is the user moving through the controls with the keyboard? Tab turns it on, any pointer press turns it off. A button clicked
  // with the mouse keeps focus too, so "focus is in the panel" alone would hold the panel up and steal Space, arrows and Escape.
  let kbNav = false;
  const setKbNav = (on) => { kbNav = on; document.body.classList.toggle('kb-nav', on); };
  addEventListener('pointerdown', () => { setKbNav(false); }, true);
  const kbIn = (el) => kbNav && inControls(el);
  function focusPanelTab() {
    if (S.dashboard) { ($('#dashboard').open ? ($('[aria-current]', $('#dashboard')) || $('[data-go]', $('#dashboard'))) : $('#dashHome'))?.focus(); return; }
    const buttons = $$('.tabs button', panel).filter((b) => !b.hidden && !b.disabled && b.checkVisibility({ visibilityProperty: true }));
    (buttons.find((b) => b.matches('.active')) || buttons.find((b) => b.matches('.showing')) || buttons[0])?.focus();
  }
  function syncSideButtons() {
    for (const b of $$('.tabSide button', panel)) b.ariaPressed = String(panelOpen() && b.dataset.tab === tab);
  }
  let hideTimer = null, ptrIdleTimer = null, overPanel = false;
  const isDashBarMode = () => !!S.dashboard && (!panel.classList.contains('open') || panel.classList.contains('notab'));
  // Share updates its own segmented controls independently of syncUI.
  const shareChoices = new MutationObserver((changes) => {
    for (const { target } of changes) target.ariaPressed = String(target.classList.contains('active'));
  });
  for (const b of $$('#content [data-tab="broadcast"] .seg button')) {
    b.ariaPressed = String(b.classList.contains('active'));
    shareChoices.observe(b, { attributeFilter: ['class'] });
  }
  // The Hub rebuilds these rows and pickers independently of the panel.
  function nameHubIcons(root) {
    const icons = 'button:is(.chMenuBtn, .chReact.add, .emoMini, .emo, .emoTabs button)[title]:not([aria-label])';
    if (root.matches(icons)) root.ariaLabel = root.title;
    for (const b of $$(icons, root)) b.ariaLabel = b.title;
  }
  const hubIcons = new MutationObserver((changes) => {
    for (const change of changes) for (const node of change.addedNodes) if (node instanceof Element) nameHubIcons(node);
  });
  for (const root of $$('#chHubs, #chList, #chPick')) {
    nameHubIcons(root);
    hubIcons.observe(root, { childList: true, subtree: true });
  }
  // After the monitors change, the windows are made again: carry on with the tab this screen was on. Surf if the browser is here;
  // Surf's tab without its browser (that monitor went off and the browser moved) falls back to Scenes.
  const settingsDialog = $('#settingsDialog');
  const settingsPage = $('section[data-tab="settings"]');
  const SETTINGS_MIN_W = 580, SETTINGS_MIN_H = 380, SETTINGS_STORE = 'drift.settingsBox';
  let settingsBox = null, settingsDragAt = 0;
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_STORE) || 'null');
    if (raw && [raw.x, raw.y, raw.w, raw.h].every(Number.isFinite)) settingsBox = raw;
  } catch {}
  const settingsTopMin = () => (document.body.classList.contains('windowed') ? 44 : 8);
  function clampSettingsBox(b) {
    const pad = 8, topMin = settingsTopMin();
    const maxW = Math.max(320, innerWidth - pad * 2);
    const maxH = Math.max(260, innerHeight - topMin - pad);
    const minW = Math.min(SETTINGS_MIN_W, maxW);
    const minH = Math.min(SETTINGS_MIN_H, maxH);
    const w = Math.round(Math.min(maxW, Math.max(minW, b.w)));
    const h = Math.round(Math.min(maxH, Math.max(minH, b.h)));
    const x = Math.round(Math.min(Math.max(pad, innerWidth - w - pad), Math.max(pad, b.x)));
    const y = Math.round(Math.min(Math.max(topMin, innerHeight - h - pad), Math.max(topMin, b.y)));
    return { x, y, w, h };
  }
  function applySettingsBox(b, save) {
    const c = clampSettingsBox(b);
    settingsDialog.classList.add('placed');
    settingsDialog.style.left = c.x + 'px';
    settingsDialog.style.top = c.y + 'px';
    settingsDialog.style.width = c.w + 'px';
    settingsDialog.style.height = c.h + 'px';
    settingsBox = c;
    if (save) try { localStorage.setItem(SETTINGS_STORE, JSON.stringify(c)); } catch {}
    return c;
  }
  function resetSettingsBox() {
    settingsBox = null;
    settingsDialog.classList.remove('placed', 'moving', 'resizing');
    settingsDialog.style.left = settingsDialog.style.top = settingsDialog.style.width = settingsDialog.style.height = '';
    try { localStorage.removeItem(SETTINGS_STORE); } catch {}
  }
  function openSettings() {
    if (settingsDialog.open) return;
    if (!S.dashboard) showPanel();
    else wakePointer();
    clearTimeout(hideTimer);
    if (settingsBox) applySettingsBox(settingsBox, false);
    settingsDialog.showModal();
  }
  $('#settingsClose').onclick = () => settingsDialog.close();
  settingsDialog.onclick = e => {
    if (performance.now() - settingsDragAt < 250) return;
    if (e.target === settingsDialog) {
      const r = settingsDialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) settingsDialog.close();
    }
  };
  settingsDialog.onclose = armHide;
  {
    const hdr = $('#settingsDialog > header');
    hdr.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, input, select, a')) return;
      resetSettingsBox();
    });
    hdr.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button, input, select, a')) return;
      const start = settingsDialog.getBoundingClientRect();
      const sx = e.clientX, sy = e.clientY;
      let moved = false;
      hdr.setPointerCapture(e.pointerId);
      const onMove = (ev) => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        if (!moved) { moved = true; settingsDialog.classList.add('moving'); }
        applySettingsBox({ x: start.left + (ev.clientX - sx), y: start.top + (ev.clientY - sy), w: start.width, h: start.height }, false);
      };
      const onEnd = () => {
        hdr.removeEventListener('pointermove', onMove);
        hdr.removeEventListener('pointerup', onEnd);
        hdr.removeEventListener('pointercancel', onEnd);
        settingsDialog.classList.remove('moving');
        if (moved) {
          settingsDragAt = performance.now();
          if (settingsBox) applySettingsBox(settingsBox, true);
        }
      };
      hdr.addEventListener('pointermove', onMove);
      hdr.addEventListener('pointerup', onEnd);
      hdr.addEventListener('pointercancel', onEnd);
    });
    for (const h of $$('#settingsDialog .dlgResize')) {
      h.addEventListener('dblclick', (e) => { e.stopPropagation(); resetSettingsBox(); });
      h.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const dir = h.dataset.dir, start = settingsDialog.getBoundingClientRect();
        const sx = e.clientX, sy = e.clientY;
        h.setPointerCapture(e.pointerId);
        settingsDialog.classList.add('resizing');
        const onMove = (ev) => {
          const dx = ev.clientX - sx, dy = ev.clientY - sy;
          const pad = 8, topMin = settingsTopMin();
          const maxW = Math.max(320, innerWidth - pad * 2);
          const maxH = Math.max(260, innerHeight - topMin - pad);
          const minW = Math.min(SETTINGS_MIN_W, maxW);
          const minH = Math.min(SETTINGS_MIN_H, maxH);
          let left = start.left, top = start.top, w = start.width, hh = start.height;
          if (dir.includes('e')) w = Math.min(innerWidth - pad - start.left, Math.max(minW, start.width + dx));
          if (dir.includes('w')) { w = Math.min(start.right - pad, Math.max(minW, start.width - dx)); left = start.right - w; }
          if (dir.includes('s')) hh = Math.min(innerHeight - pad - start.top, Math.max(minH, start.height + dy));
          if (dir.includes('n')) { hh = Math.min(start.bottom - topMin, Math.max(minH, start.height - dy)); top = start.bottom - hh; }
          applySettingsBox({ x: left, y: top, w, h: hh }, false);
        };
        const onEnd = () => {
          h.removeEventListener('pointermove', onMove);
          h.removeEventListener('pointerup', onEnd);
          h.removeEventListener('pointercancel', onEnd);
          settingsDialog.classList.remove('resizing');
          settingsDragAt = performance.now();
          if (settingsBox) applySettingsBox(settingsBox, true);
        };
        h.addEventListener('pointermove', onMove);
        h.addEventListener('pointerup', onEnd);
        h.addEventListener('pointercancel', onEnd);
      });
    }
    addEventListener('resize', () => {
      if (settingsDialog.open && settingsBox) applySettingsBox(settingsBox, false);
    });
  }
  const PANEL_MIN_W = 640, PANEL_MIN_H = 300, PANEL_STORE = 'drift.panelSize';
  let panelSize = null;
  try {
    const raw = JSON.parse(localStorage.getItem(PANEL_STORE) || localStorage.getItem('drift.mediaSize') || 'null');
    if (raw && Number.isFinite(raw.w) && Number.isFinite(raw.h)) panelSize = raw;
  } catch {}
  function panelBounds() {
    const bar = $('#bar');
    let barNeed = 0;
    if (bar) {
      for (const ch of bar.children) if (ch.offsetWidth) barNeed += ch.offsetWidth;
      barNeed += 36;
    }
    const maxW = Math.max(360, innerWidth - 24);
    const minW = Math.min(Math.max(PANEL_MIN_W, barNeed), maxW);
    const contentEl = $('#content');
    const chromeH = Math.max(60, panel.offsetHeight - (contentEl ? contentEl.offsetHeight : 0));
    const topClear = document.body.classList.contains('windowed') ? 46 : 16;
    const maxH = Math.max(220, innerHeight - chromeH - 28 - topClear);
    const minH = Math.min(PANEL_MIN_H, maxH);
    return { minW, maxW, minH, maxH };
  }
  function applyPanelSize(s, save) {
    const b = panelBounds();
    const w = Math.round(Math.min(b.maxW, Math.max(b.minW, s.w)));
    const h = Math.round(Math.min(b.maxH, Math.max(b.minH, s.h)));
    panel.style.setProperty('--panel-w', w + 'px');
    panel.style.setProperty('--panel-h', h + 'px');
    panel.classList.add('panelSized');
    panelSize = { w, h };
    if (save) try { localStorage.setItem(PANEL_STORE, JSON.stringify(panelSize)); } catch {}
    return panelSize;
  }
  function resetPanelSize() {
    panelSize = null;
    panel.classList.remove('panelSized', 'resizing');
    panel.style.removeProperty('--panel-w');
    panel.style.removeProperty('--panel-h');
    try { localStorage.removeItem(PANEL_STORE); localStorage.removeItem('drift.mediaSize'); } catch {}
  }
  if (panelSize) applyPanelSize(panelSize, false);
  for (const h of $$('#panel .panelResize')) {
    h.addEventListener('dblclick', (e) => { e.stopPropagation(); resetPanelSize(); placeInk(true); });
    h.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || S.dashboard || !panel.classList.contains('open') || panel.classList.contains('notab')) return;
      e.preventDefault(); e.stopPropagation();
      const dir = h.dataset.dir;
      const sw = panel.getBoundingClientRect().width;
      const sh = $('#content').getBoundingClientRect().height;
      const sx = e.clientX, sy = e.clientY;
      h.setPointerCapture(e.pointerId);
      panel.classList.add('resizing');
      clearTimeout(hideTimer);
      const onMove = (ev) => {
        let w = sw, hh = sh;
        if (dir.includes('e')) w = sw + (ev.clientX - sx) * 2;
        if (dir.includes('w')) w = sw - (ev.clientX - sx) * 2;
        if (dir.includes('n')) hh = sh - (ev.clientY - sy);
        applyPanelSize({ w, h: hh }, false);
        placeInk(true);
      };
      const onEnd = () => {
        h.removeEventListener('pointermove', onMove);
        h.removeEventListener('pointerup', onEnd);
        h.removeEventListener('pointercancel', onEnd);
        panel.classList.remove('resizing');
        if (panelSize) applyPanelSize(panelSize, true);
        placeInk(true);
        armHide();
      };
      h.addEventListener('pointermove', onMove);
      h.addEventListener('pointerup', onEnd);
      h.addEventListener('pointercancel', onEnd);
    });
  }
  addEventListener('resize', () => {
    if (panelSize && !S.dashboard) applyPanelSize(panelSize, false);
  });
  const TAB_IDS = ['scenes', 'media', 'surf', 'hub', 'broadcast'];
  const webHere = () => { const w = S.web || {}; return !!w.open && w.key === me.key; };
  let tab = webHere() ? 'surf' : TAB_IDS.includes(init.tab) && init.tab !== 'surf' ? init.tab : 'scenes';
  // (a game has no rotation tick: the automatic changes never pick one, main.js GAMES. A scene can be locked, S.locked: it shows
  // dimmed under a padlock until a scene token unlocks it at Scene Slots, docs/plans/scene-slots.md)
  const glyph = window.driftIcons.svg;
  const tileHtml = (s) => {
    const i = SCENES.indexOf(s);
    if (s.game) {
      const pulse = '<svg class="pulseArt" viewBox="0 0 200 90" aria-hidden="true"><circle cx="100" cy="45" r="36"/><circle cx="100" cy="45" r="28"/><path d="M10 45h42l6-8 7 16 9-26 9 35 12-50 12 66 10-43 8 19 7-14 6 5h52"/></svg>';
      return `<button class="tile game" data-id="${s.id}">${s.id === 'pulse' ? pulse : ''}<span>${s.name}</span></button>`;
    }
    const tile = `<button class="tile" data-id="${s.id}"><i class="lock" aria-hidden="true">${glyph("lock", 22)}</i><kbd>${i < 9 ? i + 1 : ''}</kbd><span>${s.name}</span></button>`;
    return `<div class="sceneTile">${tile}<button class="rot" role="checkbox" aria-checked="true" aria-label="Include ${s.name} in automatic scene changes" title="Include in automatic scene changes"></button></div>`;
  };
  const isLocked = (id) => (S.locked || []).includes(id);
  const isAchScene = (id) => (S.achievementScenes || []).includes(id);
  const secretTag = () => { const s = document.createElement('span'); s.className = 'secretName'; s.textContent = '????'; return s; };
  const lockedSay = (id) => toast(isAchScene(id)
    ? (S.tempUnlockScenes
      ? [secretTag(), ' costs 1 scene token while Unlock all is active. Win a token in the Games room, or earn every achievement.']
      : ['Locked. Unlock every achievement in Settings → Achievements to earn ', secretTag(), '.'])
    : 'Locked. Win a scene token at any game in the Games room and spend it at Scene Slots.', 4200);
  async function promptGoldenToken() {
    const tokens = S.tokens || 0;
    const ok = await question({
      title: 'Unlock Golden Swirl',
      note: tokens > 0
        ? `Golden Swirl isn’t included in Unlock all scenes. Spend 1 scene token to unlock it for this session? (You have ${tokens} scene ${tokens === 1 ? 'token' : 'tokens'}.)`
        : 'Golden Swirl isn’t included in Unlock all scenes. It costs 1 scene token to unlock for this session — win a token in the Games room, or earn every achievement.',
      yes: 'Pay 1 token',
      no: tokens > 0 ? 'Cancel' : 'Close',
      danger: false,
      yesOff: tokens < 1,
      yesTip: tokens < 1 ? 'You need 1 scene token' : '',
    });
    if (ok) api.cmd({ type: 'unlock-golden-token', key: me.key, open: true });
  }
  // All uses the existing tiles so rotation, locks and thumbnail caches stay in sync.
  const SC_GROUPS = [['abstract', 'Abstract', 'Abstract'], ['land', 'Landscapes', 'Landscapes'], ['weather', 'Weather', 'Weather'], ['algo', 'Algorithms', 'Algorithms'], ['3d', '3D', '3D geometry'],
    ['geo', 'Geometry', 'Mathematical geometry'], ['retro', 'Nostalgia', 'Nostalgia'], ['studio', 'Wallpaper', 'Wallpaper Maker'], ['games', 'Games', 'Games room'], ['multi', 'Multiplayer', 'Multiplayer only']];
  const groupOf = (id) => { const s = SCENES.find((x) => x.id === id); return s && !(s.id === 'video') ? s.group || 'abstract' : null; };       // (a video, or the Broadcast grid: no category)
  const categories = [['all', 'All'], ...SC_GROUPS];
  $('#scCats').innerHTML = categories.map(([g, chip]) => `<button data-g="${g}" role="tab">${glyph(g)}${chip}</button>`).join('');
  $('#tiles').innerHTML = SC_GROUPS.map(([g, , head]) => `<div class="tgroup" data-g="${g}"><h3 class="sub">${head}</h3><div class="tilegrid">${SCENES.filter((s) => (s.group || 'abstract') === g).map(tileHtml).join('')}</div></div>`).join('');
  for (const group of $$('#tiles .tgroup')) {
    const heading = $('h3', group);
    heading.dataset.count = $('.tilegrid', group).childElementCount;
    heading.prepend($('#scCats [data-g="' + group.dataset.g + '"] svg').cloneNode(true));
  }
  let scCatNow = 'all';
  try { const g = localStorage.getItem('drift.scCat'); if (categories.some((x) => x[0] === g)) scCatNow = g; } catch {}
  function scCat(g) {
    if (!categories.some((x) => x[0] === g)) return;
    if (g !== scCatNow) $('#tiles').scrollTop = 0;
    scCatNow = g;
    $('#gameMode').classList.toggle('visible', g === 'games' || g === 'multi');
    for (const b of $$('#scCats button')) { const on = b.dataset.g === g; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }
    $('#tiles').classList.toggle('all', g === 'all');
    for (const t of $$('#tiles .tgroup')) t.classList.toggle('on', g === 'all' || t.dataset.g === g);
    try { localStorage.setItem('drift.scCat', g); } catch {}
    if (thumbsWanted()) makeThumbs();
  }
  // Maximize the picture size for a fixed aspect ratio, including partial last rows.
  function fitPictureGrid(n, width, height, gap, aspect) {
    let best = { w: 0, cols: 1, rows: 1 };
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const w = Math.min((width + gap) / cols - gap, ((height + gap) / rows - gap) * aspect);
      if (w > best.w + .5) best = { w, cols, rows };
    }
    return best;
  }
  scCat(scCatNow);
  $('#scCats').addEventListener('click', (e) => { const b = e.target.closest('button[data-g]'); if (b) scCat(b.dataset.g); });
  // The Scenes tab shows one view at a time: the scenes themselves, Colour & motion, or Sound. The last one picked is remembered
  // on this PC (a convenience: the scenes when it can't be read).
  const SC_VIEWS = ['pick', 'look', 'sound'];
  try { const v = localStorage.getItem('drift.scView'); if (SC_VIEWS.includes(v)) scViewNow = v; } catch {}
  function scView(v) {
    if (!SC_VIEWS.includes(v)) return;
    const moved = v !== scViewNow; scViewNow = v;
    for (const b of $$('#scView button')) { const on = b.dataset.v === v; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }
    for (const p of $$('[data-tab="scenes"] .scPane')) p.classList.toggle('on', p.dataset.v === v);
    if (moved) $('#content').scrollTop = 0;
    try { localStorage.setItem('drift.scView', v); } catch {}
    if (thumbsWanted()) makeThumbs();
  }
  scView(scViewNow);
  $('#scView').addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (b) scView(b.dataset.v); });
  window.driftScView = (v, g) => { scView(v); if (g) scCat(g); };       // (main.js's tests: the view, and category, a picture is of)
  const CYCLED = SCENES.filter((s) => !s.game);       // the scenes the automatic changes, and Next / Previous, go through
  $('#palettes').innerHTML = Object.entries(PALETTES).map(([id, p]) => `<button class="sw" data-id="${id}" aria-label="${p.name}" title="${p.name}" style="background:linear-gradient(90deg,${p.c.join(',')})"></button>`).join('')
    + `<button class="sw cyc" aria-label="Colour cycle" data-id="cycle" title="Colour cycle" style="background:linear-gradient(90deg,${cycleStops.map((p) => toHex(p.colours[2])).join(',')})">↻</button>`
    + `<button class="sw art" aria-label="Use colours from what's playing" data-id="content" title="What's playing: colours from your game, Surf page, broadcast, or song cover">♪</button>`
    + `<button class="sw cus" aria-label="Your own colours" data-id="custom" title="Your own colours">✎</button>`;
  // each a tile with a little picture of its mood (style.css .pArt), drawn from the palette, like the scene tiles
  const ambFileTitle = (p) => (p ? p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '') : '');
  const presetName = (id) => (id === 'custom' ? 'Custom Ambient' : (PRESETS.find((x) => x.id === id) || { name: 'Ambient' }).name);
  $('#presets').innerHTML = PRESETS.map((p) => `<button class="preset" role="radio" data-id="${p.id}"><i class="pArt" aria-hidden="true"></i><b>${p.name}</b><span>${p.desc}</span></button>`).join('')
    + '<button class="preset custom" role="radio" data-id="custom" title="Loop your own audio file as ambient music (click to choose or drop a file)"><i class="pArt" aria-hidden="true"></i><b>Your File</b><span id="ambCustomName">Choose or drop audio…</span></button>'
    + '<button class="preset off" role="radio" data-id="off"><i class="pArt" aria-hidden="true"></i><b>Off</b><span>Silence, or just nature sounds</span></button>';
  let monRenderKey = '', winMgrKey = '';
  function syncMonitorsUI() {
    const ds = liveDisplays(), onWin = !!S.windowed, wl = onWin && Array.isArray(S.winList) ? S.winList : [];
    const mk = JSON.stringify([onWin, ds, S.displaysOff, wl.map((w) => [w.key, w.monitor]), me.index, winMonitor]);
    if (mk !== monRenderKey) {
      monRenderKey = mk;
      $('#monitors').innerHTML = ds.map((d) => {
        if (onWin) {
          const here = wl.filter((w) => w.monitor === d.index);
          const mine = here.some((w) => w.key === me.key);
          const tag = mine ? (here.length > 1 ? `this window + ${here.length - 1}` : 'this window')
            : here.length ? `${here.length} ${here.length === 1 ? 'window' : 'windows'}` : 'click to open here';
          return `<button class="mon${here.length ? ' on' : ''}" data-i="${d.index}" aria-pressed="${here.length > 0}"><b>Monitor ${d.index + 1}</b>${d.width} × ${d.height}<em>${tag}</em></button>`;
        }
        const active = !S.displaysOff.includes(d.index);
        return `<button class="mon${active ? ' on' : ''}" data-i="${d.index}" aria-pressed="${active}"><b>Monitor ${d.index + 1}</b>${d.width} × ${d.height}${d.index === me.index ? '<em>this screen</em>' : ''}</button>`;
      }).join('');
    }
    const mn = $('#monNote');
    if (mn) mn.textContent = onWin
      ? (ds.length > 1 ? 'Click a monitor to open a Drift window on it, or focus one already there.' : 'Open extra windows below to place Drift side by side or move it to another monitor.')
      : 'Turn a monitor off here to keep it free for other things.';
    const mgr = $('#winMgr');
    if (mgr) {
      mgr.hidden = !onWin;
      if (onWin) {
        const allBtn = $('#winAllMons');
        if (allBtn) {
          const occupied = new Set(wl.map((w) => w.monitor));
          allBtn.hidden = ds.length < 2;
          allBtn.disabled = ds.every((d) => occupied.has(d.index));
        }
        const addBtn = $('#winAdd');
        if (addBtn) addBtn.disabled = wl.length >= 6;
        const wk = JSON.stringify([wl, ds.length, me.key]);
        if (wk !== winMgrKey) {
          winMgrKey = wk;
          $('#winList').innerHTML = wl.map((w, idx) => {
            const mine = w.key === me.key;
            const monTxt = ds.length > 1 ? `Monitor ${(w.monitor || 0) + 1}` : `${w.width} × ${w.height}`;
            const badge = w.full ? ' · Full screen' : w.max ? ' · Maximised' : '';
            const moveOpts = ds.length > 1 ? `<button type="button" class="winAct winMove" data-k="${w.key}" title="Move to another monitor" aria-label="Move Window ${idx + 1} to another monitor">Move</button>` : '';
            const closeBtn = wl.length > 1 ? `<button type="button" class="winAct winClose" data-k="${w.key}" title="Close this window" aria-label="Close Window ${idx + 1}">✕</button>` : '';
            return `<div class="winItem${mine ? ' mine' : ''}" role="listitem" data-k="${w.key}"><button type="button" class="winGo" data-k="${w.key}" title="${mine ? 'This window' : 'Focus this window'}"><b>Window ${idx + 1}${mine ? ' <em>this</em>' : ''}</b><span>${monTxt}${badge}</span></button><span class="winItemBtns">${moveOpts}${closeBtn}</span></div>`;
          }).join('');
        }
      }
    }
  }
  syncMonitorsUI();

  // ---------- windowed (Settings → Show Drift → In a window; main.js buildWindows) ----------
  // Drift's own title bar over the top of the scene: it shows with the panel and the pointer, and goes with them (body.idle),
  // so the scene stays whole. It names what's on, and has the window's buttons. Its middle drags the window; a double click
  // there maximises it, as Windows does with any title bar.
  // It follows what you're looking at (data-ctx, and style.css #winBar[data-ctx]): what's on, in words that fit it, a look that
  // suits what's under it (a soft shade over a scene, a deeper one over a video, a solid strip over a web page, the felt's gold over
  // a game), and the two or three controls that matter there, which are the panel toolbar's own (ctx, ctxToggle, ctxStep).
  // Settings and the Hub, open over the screen, name themselves while they're open.
  const winBar = $('#winBar');
  const WB_GAMES = GAME_SCENES;
  const wbHost = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? { host: x.hostname.replace(/^www\./, ''), safe: x.protocol === 'https:' } : null; } catch { return null; } };
  let wbLast = null, wbOnAir = null;       // (null: not heard yet, so S.bcOnAir from the last state)
  api.on('chat', (c) => { if (c && c.type === 'bclive') { wbOnAir = !!c.live; if (S.windowed) syncWinBar(); } });
  function syncMediaFullUI() {
    const vid = videoOn();
    if (!vid && mediaFull) {
      mediaFull = false;
      if (S.windowed && winIsFull) api.cmd({ type: 'win', op: 'full', on: false, source: 'media', auto: true });
    }
    const active = vid && (S.windowed ? winIsFull : mediaFull);
    document.body.classList.toggle('media-full', active);
    if (S.dashboard) syncDashBody();
    const btn = $('#vFull');
    if (btn) {
      btn.hidden = !vid || !S.windowed;
      setPressed(btn, active, 'lit');
      const lbl = active ? 'Exit full screen' : 'Full screen';
      btn.ariaLabel = lbl;
      btn.title = lbl + keyHint('full');
    }
  }
  function toggleMediaFull(want) {
    if (!videoOn()) return;
    if (S.windowed) {
      const next = want !== undefined ? !!want : !winIsFull;
      mediaFull = next;
      if (next) closePanel();
      api.cmd({ type: 'win', op: 'full', on: next, source: 'media' });
      syncMediaFullUI();
      syncVideo();
    } else {
      const next = want !== undefined ? !!want : !mediaFull;
      mediaFull = next;
      if (next) { closePanel(); toast('Full screen' + keyHint('full'), 2200); }
      syncMediaFullUI();
      syncVideo();
      tickOverlays();
    }
  }
  function wbContext(a) {
    const open = panel.classList.contains('show') && panel.classList.contains('open');
    if (open && tab === 'hub') { const pp = S.p2p || {}; return { ctx: 'hub', kind: 'Rooms', title: 'Friends', sub: pp.role === 'guest' ? `with ${pp.host || 'a friend'}` : pp.role === 'host' && (pp.peers || []).length ? `${pp.peers.length} watching with you` : '' }; }
    const bv = S.bcView;
    if (bv && bv.key === me.key) {
      // Live: this PC is really sending your screen (main.js bcLiveInfo, as 'bclive' says it changes), not just the hub listing a broadcast as yours
      const tiles = bv.tiles || [], full = bv.full ? tiles.find((t) => t.bc === bv.full) : null, live = wbOnAir === null ? !!S.bcOnAir : wbOnAir;
      return { ctx: 'share', kind: 'Share', title: full ? (full.mine ? 'Your screen' : `${full.who}'s ${full.kind === 'window' ? 'window' : 'screen'}`) : 'Shared screens',
        sub: full ? full.title || '' : tiles.length ? `${tiles.length} sharing` : 'Nobody is sharing yet', live };
    }
    if (a.c === 'surf') {
      const w = S.web || {}, h = wbHost(w.url || '');
      if (w.hub && w.mine === false) return { ctx: 'surf', kind: 'Surf', title: w.title || (h ? h.host : 'New tab'), sub: `${w.hubName || 'Room'}'s stream`, ctl: 'surf' };
      return { ctx: 'surf', kind: 'Surf', title: w.has ? w.title || (h ? h.host : 'New tab') : 'No page open', sub: h ? h.host : '', safe: !!(h && h.safe), ctl: 'surf' };
    }
    if (WB_GAMES.includes(a.cur)) {
      const pp = S.p2p || {};
      return { ctx: 'game', kind: 'Games room', title: (SCENES.find((s) => s.id === a.cur) || {}).name || 'Game', sub: pp.status === 'connected' ? `at ${pp.role === 'host' ? 'your' : `${pp.host || 'a friend'}'s`} table` : 'Practice table' };
    }
    if (a.c === 'video') {
      const pp = S.p2p || {};
      return { ctx: 'video', kind: 'Video', title: a.nowName, sub: pp.role === 'guest' ? `from ${pp.host || 'a friend'}` : !videoOn() ? '' : S.video.paused ? 'Paused' : '', ctl: 'media' };
    }
    if (a.c === 'music' || a.c === 'spotify') {
      const artist = a.c === 'spotify' || a.tm ? '' : (S.nowPlaying || {}).artist;       // (Spotify's title has the artist in it already)
      return { ctx: 'music', kind: a.c === 'spotify' ? 'Spotify' : 'Music', title: a.nowName, sub: artist || (a.playing ? '' : 'Paused'), ctl: 'media' };
    }
    const contentLabel = contentLive && contentLive.from === 'game' ? (contentLive.name ? `${contentLive.name} colours` : 'Game colours')
      : contentLive?.from === 'surf-video' ? 'Surf video colours'
      : contentLive && contentLive.from === 'video' ? (contentLive.name ? `${contentLive.name.replace(/\.[^.]+$/, '')} colours` : 'Video colours') : 'Cover colours';
    const pal = S.palette === 'cycle' ? 'Colour cycle' : S.palette === 'content' ? contentLabel : S.palette === 'custom' ? 'Your colours' : (PALETTES[S.palette] || {}).name || '';
    return { ctx: 'scene', kind: 'Scene', title: a.nowName || 'Scene', sub: S.frozen ? 'Paused' : pal, ctl: a.cur === 'video' ? '' : 'media' };
  }
  function syncWinBar(a) {
    const on = !!S.windowed, ds = liveDisplays(), nWins = (S.screens || 1);
    document.body.classList.toggle('windowed', on);
    $$('#windowed button').forEach((x) => setPressed(x, x.dataset.v === (on ? 'win' : 'full')));
    $('#winNote').textContent = on
      ? (nWins > 1 ? `${nWins} Drift windows open. Move, resize, or full-screen any window individually.` : 'Movable, resizable window. Open more windows below or press F11 for full screen.')
      : ds.length > 1 ? 'Edge to edge on every monitor that\'s on.' : 'Edge to edge on your monitor.';
    if (a) wbLast = a;
    if (!on || !wbLast) return;
    const k = wbContext(wbLast), w = S.web || {};
    winBar.dataset.ctx = k.ctx;
    winBar.classList.toggle('live', !!k.live);
    const set = (sel, v) => { const el = $(sel); if (el.textContent !== v) el.textContent = v; };
    set('#wbKind', k.kind); set('#wbTitle', k.title || ''); set('#wbSub', k.sub || '');
    $('#wbLock').toggleAttribute('hidden', !k.safe);       // (an <svg>: no .hidden property)
    $('#wbLive').hidden = !k.live;
    // the controls for this context: a scene, a video or music step and pause; a web page goes back, forward and reloads
    const ctl = k.ctl || '';
    $('#wbCtl').dataset.ctl = ctl; $('#wbCtl').hidden = !ctl;
    const surfing = ctl === 'surf';
    $('#wbPrev').title = $('#wbPrev').ariaLabel = surfing ? 'Back' : k.ctx === 'scene' ? 'Previous scene' : 'Previous';
    $('#wbNext').title = $('#wbNext').ariaLabel = surfing ? 'Forward' : k.ctx === 'scene' ? 'Next scene' : 'Next';
    $('#wbPrev').disabled = surfing && !w.back; $('#wbNext').disabled = surfing && !w.fwd;
    $('#wbPlay').hidden = surfing; $('#wbReload').hidden = !surfing;
    $('#wbPlay').classList.toggle('paused', !wbLast.playing);
    $('#wbPlay').title = $('#wbPlay').ariaLabel = wbLast.playing ? (k.ctx === 'scene' ? 'Pause the scene' : 'Pause') : (k.ctx === 'scene' ? 'Play the scene' : 'Play');
    setPressed($('#wbTop'), !!S.onTop, 'lit');
    $('#wbTop').title = S.onTop ? 'Staying above other windows. Click to stop' : 'Stay above other windows';
    setPressed($('#wbFull'), winIsFull, 'lit');
    $('#wbFull').title = $('#wbFull').ariaLabel = winIsFull ? 'Exit full screen (F11)' : 'Full screen this window (F11)';
    $('#wbNew').disabled = nWins >= 6;
    $('#wbSpan').hidden = winIsFull && ds.length <= 1;
    $('#wbSpan').title = $('#wbSpan').ariaLabel = ds.length > 1 ? 'Switch to full screen on every monitor' : 'Switch to full screen mode';
  }
  const drawer = $('#dashboard'), videoButton = $('#videoLibrary');
  const jumpDialog = $('#jumpDialog'), jumpSearch = $('#jumpSearch'), jumpResults = $('#jumpResults');
  const homeBtn = $('#dashHome');
  let hoverMenu = false, menuTimer;
  function syncDrawerCurrent() {
    const page = panelOpen() && tab !== 'surf';
    const live = $('.tabGroup button.showing')?.dataset.tab;
    const current = page ? (tab === 'scenes' ? 'choose' : tab === 'media' ? 'library' : tab) : live;
    for (const b of $$('[data-go]', drawer)) {
      const selected = b.dataset.go === current;
      if (selected) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
      b.classList.toggle('showing', b.dataset.go === live);
    }
  }
  let roomsVisible;
  function syncDashBody() {
    const on = !!S.dashboard;
    if (panel.classList.contains('notab') !== (tab === 'surf')) panel.classList.toggle('notab', tab === 'surf');
    const dashOpen = on && panel.classList.contains('open') && tab !== 'surf';
    // The tab stays selected after Back to screen, but rotation can resume then.
    const inRooms = on && tab === 'hub' && panelOpen();
    if (roomsVisible !== inRooms) {
      roomsVisible = inRooms;
      api.cmd({ type: 'rooms-visible', on: inRooms });
    }
    homeBtn.ariaLabel = 'Drift menu';
    homeBtn.title = 'Hover for Drift menu · Ctrl+K to search';
    const libraryOpen = dashOpen && tab === 'media';
    const videos = videoButton;
    videos.ariaExpanded = String(libraryOpen);
    videos.title = videos.ariaLabel = libraryOpen ? 'Back to video' : 'Browse videos in Media';
    const label = libraryOpen ? 'Back to video' : 'Videos';
    if (videos.querySelector('span').textContent !== label) videos.querySelector('span').textContent = label;
    const dashWas = document.body.classList.contains('dash-open');
    document.body.classList.toggle('dashboard', on);
    document.body.classList.toggle('dash-open', dashOpen);
    if (dashOpen !== dashWas && window.DriftSysShaders && window.DriftSysShaders.onGameState) window.DriftSysShaders.onGameState();
    if (!on || document.body.classList.contains('bcfull')) closeDrawer();
    else if (drawer.open) syncDrawerCurrent();
  }
  new MutationObserver(() => { syncDashBody(); syncSideButtons(); if (S.windowed) syncWinBar(); }).observe(panel, { attributes: true, attributeFilter: ['class'] });       // Settings or the Hub opened or put away
  $('#wbPrev').addEventListener('click', () => ($('#wbCtl').dataset.ctl === 'surf' ? surf('back') : ctxStep(-1)));
  $('#wbNext').addEventListener('click', () => ($('#wbCtl').dataset.ctl === 'surf' ? surf('fwd') : ctxStep(1)));
  $('#wbPlay').addEventListener('click', () => ctxToggle());
  $('#wbReload').addEventListener('click', () => surf('reload'));
  // The parts of the window that drag it (Surf's toolbar, the logo) are worked out from the layout and handed to Windows. After a
  // resize Electron can keep the old ones: part of the address bar, which grew or moved, then sat in a stale drag area, with no hover
  // or click there until something else (maximising) had them worked out again. So once a resize settles they're dropped for a frame
  // and put back, which makes them be worked out afresh from the layout as it is now.
  let wbRegionT = null;
  function wbRegionsFresh() {
    clearTimeout(wbRegionT);
    wbRegionT = setTimeout(() => {
      document.body.classList.add('wbRegionsOff');
      requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('wbRegionsOff')));
    }, 150);
  }
  addEventListener('resize', () => { if (S.windowed) wbRegionsFresh(); });
  function winState(c) {
    wbRegionsFresh();       // (maximised, restored, full screen: the same)
    winIsFull = !!c.full;
    winIsMax = !!c.max && !c.full;
    if (typeof c.monitor === 'number') winMonitor = c.monitor;
    document.body.classList.toggle('win-full', winIsFull);
    document.body.classList.toggle('win-max', winIsMax);
    winBar.classList.toggle('max', winIsMax);
    winBar.classList.toggle('full', winIsFull);
    winBar.classList.toggle('blur', c.focus === false);
    $('#wbMax').title = $('#wbMax').ariaLabel = winIsFull ? 'Exit full screen' : winIsMax ? 'Restore' : 'Maximise';
    setPressed($('#wbFull'), winIsFull, 'lit');
    $('#wbFull').title = $('#wbFull').ariaLabel = winIsFull ? 'Exit full screen (F11)' : 'Full screen this window (F11)';
    $('#wbSpan').hidden = winIsFull && liveDisplays().length <= 1;
    if (!winIsFull && mediaFull) mediaFull = false;
    syncMediaFullUI();
    syncVideo();
  }
  winBar.addEventListener('dblclick', (e) => { if (winIsFull && !e.target.closest('button')) api.cmd({ type: 'win', op: 'unfull' }); });
  winBar.driftMenu = () => {
    const ds = liveDisplays(), multi = (S.screens || 1) > 1;
    return [
      { label: 'New window', off: (S.screens || 1) >= 6, act: () => api.cmd({ type: 'win', op: 'new' }) },
      ...(ds.length > 1 ? [{ label: 'One window per monitor', act: () => api.cmd({ type: 'win', op: 'all-monitors' }) }] : []),
      ...(ds.length > 1 ? [{ sep: true }, ...ds.map((d) => ({
        label: `Move to Monitor ${d.index + 1} (${d.width} × ${d.height})`,
        off: d.index === winMonitor,
        act: () => api.cmd({ type: 'win', op: 'move-display', monitor: d.index }),
      }))] : []),
      { sep: true },
      { label: winIsFull ? 'Exit full screen' : 'Full screen this window', key: 'F11', act: () => api.cmd({ type: 'win', op: 'full' }) },
      { label: winIsMax ? 'Restore' : 'Maximise', off: winIsFull, act: () => api.cmd({ type: 'win', op: 'max' }) },
      { label: S.onTop ? 'Stop staying on top' : 'Stay above other windows', act: () => P({ onTop: !S.onTop }) },
      { label: ds.length > 1 ? 'Full screen on every monitor' : 'Switch to full screen mode', act: () => P({ windowed: false }) },
      { sep: true },
      ...(multi ? [{ label: 'Close this window', act: () => api.cmd({ type: 'win', op: 'close', key: me.key }) }] : []),
      { label: 'Close Drift', danger: true, act: () => askQuit() },
    ];
  };
  $('#wbNew').addEventListener('click', () => api.cmd({ type: 'win', op: 'new' }));
  $('#wbFull').addEventListener('click', () => api.cmd({ type: 'win', op: 'full' }));
  $('#wbMin').addEventListener('click', () => api.cmd({ type: 'win', op: 'min' }));
  $('#wbMax').addEventListener('click', () => api.cmd({ type: 'win', op: 'max' }));
  $('#wbClose').addEventListener('click', () => askQuit());
  $('#wbTop').addEventListener('click', () => P({ onTop: !S.onTop }));
  $('#wbSpan').addEventListener('click', () => P({ windowed: false }));
  $('#windowed').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) P({ windowed: b.dataset.v === 'win' }); });
  $('#vFull').addEventListener('click', () => toggleMediaFull());
  stage.addEventListener('dblclick', (e) => {
    if (!videoOn() || webUp || bcOn || mbOn) return;
    if (e.target.closest('#watchList, #panel, #dashboard, #dashHome, #winBar, #surfBar, #mixer, #subMenu, #shaderQuick, #confirm, #vNotice, #chatOverlay')) return;
    e.preventDefault();
    toggleMediaFull();
  });
  $('#winAdd').addEventListener('click', () => api.cmd({ type: 'win', op: 'new' }));
  $('#winAllMons').addEventListener('click', () => api.cmd({ type: 'win', op: 'all-monitors' }));
  $('#winList').addEventListener('click', (e) => {
    const close = e.target.closest('.winClose');
    if (close) { api.cmd({ type: 'win', op: 'close', key: close.dataset.k }); return; }
    const move = e.target.closest('.winMove');
    if (move) {
      const k = move.dataset.k, w = (S.winList || []).find((x) => x.key === k), ds = liveDisplays();
      if (window.driftMenu && ds.length > 1) {
        const r = move.getBoundingClientRect();
        window.driftMenu.open(r.left, r.bottom + 4, ds.map((d) => ({
          label: `Monitor ${d.index + 1} (${d.width} × ${d.height})`,
          off: w && d.index === w.monitor,
          act: () => api.cmd({ type: 'win', op: 'move-display', key: k, monitor: d.index }),
        })));
      }
      return;
    }
    const go = e.target.closest('.winGo');
    if (go) api.cmd({ type: 'win', op: 'focus', key: go.dataset.k });
  });

  function armIdle() {
    clearTimeout(ptrIdleTimer);
    if (settingsDialog.open || jumpDialog.open || drawer.open || (S.dashboard && panelOpen() && tab !== 'surf')) return;
    ptrIdleTimer = setTimeout(() => {
      if (overPanel || panel.classList.contains('resizing') || !$('#meCrop').hidden || kbIn(document.activeElement) || window.WallpaperStudio?.isOpen() || window.driftMenu?.isOpen() || isTextEntry(document.activeElement) || mixEl.classList.contains('open') || subMenuEl.classList.contains('open')) armIdle();
      else document.body.classList.add('idle');
    }, 3500);
  }
  function wakePointer() {
    document.body.classList.remove('idle');
    armIdle();
  }
  function showPanel(open, hideDelay) {
    panel.classList.add('show'); wakePointer();
    if (open !== undefined) panel.classList.toggle('open', open);
    catPerchPos.el = null; mbLyrScrollAt = performance.now();
    if (panelDirty) syncPanelUI();
    if (accentPending) { accentPending = false; setAccent(true); }
    if (lib?.resumeThumbs) queueMicrotask(resumeMediaThumbs);
    wakeFrame();
    placeInk();
    if (S.dashboard) scheduleDashboardThumbs();
    else if (thumbsWanted()) makeThumbs();
    armHide(hideDelay);
  }
  function hidePanel(keepCursor = false) {
    if (S.dashboard && panelOpen() && tab !== 'surf') return;
    clearTimeout(hideTimer);
    panel.classList.remove('show'); mixOpen(false); subMenuOpen(false);
    catPerchPos.el = null; mbLyrScrollAt = performance.now();
    if (!keepCursor && !isDashBarMode() && !window.WallpaperStudio?.isOpen()) document.body.classList.add('idle');
  }
  function closePanel() {
    document.activeElement?.blur();
    panel.classList.remove('open'); hidePanel(isDashBarMode()); syncUI(); wakeFrame();
  }
  function armHide(delay) {
    clearTimeout(hideTimer);
    if (settingsDialog.open || jumpDialog.open || drawer.open || (S.dashboard && panelOpen() && tab !== 'surf')) return;
    const wait = delay ?? (isDashBarMode() ? 650 : 3500);
    hideTimer = setTimeout(() => {
      if (overPanel || panel.classList.contains('resizing') || !$('#meCrop').hidden || kbIn(document.activeElement) || window.WallpaperStudio?.isHovering() || window.driftMenu?.isOpen() || isTextEntry(document.activeElement) || mixEl.classList.contains('open') || subMenuEl.classList.contains('open')) armHide();
      else hidePanel(isDashBarMode());
    }, wait);       // (not while choosing from a list or typing a message)
  }
  const dashboardScroll = new Map();
  function setTab(t, toggle, openPage) {
    if (t === 'settings') return openSettings();
    if (settingsDialog.open) settingsDialog.close();
    const switched = S.dashboard && tab !== t;
    if (switched && panelOpen()) dashboardScroll.set(tab, $('#content').scrollTop);
    const same = t === tab && panel.classList.contains('open'), bcWas = bcHere();
    tab = t; surfFor(t); bcFor(t); tellTab();
    if (!SIDE_TABS.includes(t)) screenTab = t;       // (Hub and Settings leave the screen as it is)
    pickScreen(t);
    if (t === 'scenes' && sceneFor(S) === 'video') {       // Scenes over a video: the scene that was on before it comes straight back, as picking its tile would
      const back = S.prevScene && S.prevScene !== 'video' ? S.prevScene : 'aurora';
      P(S.mode === 'mix' ? { perDisplay: { [me.key]: back } } : { scene: back });
    }
    // Surf has no page of its own in the panel: the browser is it. Broadcast's grid is its scene, so picking it shows the grid;
    // picking it again (the grid already here) opens its page (Go live, how it's going) over it.
    if (t !== 'surf' && panelSize && !S.dashboard) applyPanelSize(panelSize, false);
    panel.classList.toggle('open', t !== 'surf' && (openPage ?? (t === 'broadcast' ? bcWas && !same : !(toggle && same))));
    syncUI(!!S.dashboard);
    if (panelDirty && panel.classList.contains('open')) syncPanelUI();
    if (switched && panelOpen()) $('#content').scrollTop = dashboardScroll.get(t) || 0;
    if (panel.classList.contains('open')) {
      if (S.dashboard) scheduleDashboardThumbs();
      else makeThumbs();
    }
    else wakeFrame();
  }
  // The Broadcast scene belongs to the Share tab: picking it shows the hub's broadcasts on this screen (moving them from
  // another monitor); picking Scenes, Media or Surf on its screen puts it away, and whatever was playing in it stops.
  const bcHere = () => !!(S.bcView && S.bcView.key === me.key);
  // A paused video shows its name over the frame (top left; in Span only on the leftmost screen), with where it stopped. The name
  // is tidied from the file's: no extension, and dots or underscores between words read as spaces.
  const vtEl = $('#vTitle');
  function syncPausedTitle(cur) {
    const leftmost = S.mode !== 'span' || me.bounds.x === me.union.x;
    const on = cur === 'video' && !!S.videoUrl && !!S.video.paused && leftmost && !document.body.classList.contains('web') && !bcHere();
    vtEl.classList.toggle('on', on);
    if (!on) return;
    let name = (S.videoName || 'Video').replace(/\.[^.\s]{2,4}$/, '');
    if (!/\s/.test(name)) name = name.replace(/[._]+/g, ' ').trim();
    const pp = S.p2p || {}, d = vDur(), at = Math.min(jumpPos ?? vTime(), d || Infinity);
    const meta = [d > 0 ? `${clockStr(at)} of ${clockStr(d)}` : '', pp.role === 'guest' ? `Shared by ${pp.host || 'a friend'}` : ''].filter(Boolean).join('  ·  ');
    const nm = vtEl.querySelector('.vtName'), mt = vtEl.querySelector('.vtMeta');
    if (nm.textContent !== name) nm.textContent = name;
    if (mt.textContent !== meta) mt.textContent = meta;
  }
  function bcFor(t) {
    if (t === 'broadcast') { const h = window.broadcastUI && window.broadcastUI.hub(); if (h) api.chat('bcOpen', h, me.key).catch(() => {}); }
    else if (!SIDE_TABS.includes(t) && bcHere()) api.chat('bcClose').catch(() => {});
  }
  // Friends watching together see how many people are on each tab.
  const tellTab = () => api.cmd({ type: 'tab-focus', tab });
  // The browser belongs to the Surf tab. Choosing Surf shows it on this screen, opening a first tab on Drift's start page if there is
  // none yet. Choosing Scenes or Media on its screen puts it away (its tabs are kept) so they can be seen. Hub and Settings leave it be.
  function surfFor(t) {
    const w = S.web || {};
    if (t === 'surf') {
      // (Mirror: a page already up on another monitor is mirrored here, so it stays where it is; main.js turns mirroring on)
      // (drawn offscreen, it's added here, on the tab already showing, and each monitor can then pick its own tab: web.js "views".
      // A hub's Surf is one picture on this PC: it moves)
      if (w.has) { if (!w.open) surf('show'); else if (w.key !== me.key) surf(S.mode === 'mirror' && !w.hub ? 'show' : w.gpu && !w.hub && !w.stream ? 'add' : 'move'); }
      else surf('new');
    }
    else if (!SIDE_TABS.includes(t) && w.open && (w.key === me.key || S.mode === 'mirror')) surf('hide');       // (Mirror: whichever monitor it was picked on, it comes down on all of them)
    else if (!SIDE_TABS.includes(t) && (w.also || []).includes(me.key)) surf('drop');       // added on this monitor: it comes down here alone
    else if (!SIDE_TABS.includes(t) && (mirEl || (gpuEl && !gpuEl.own))) api.patch({ surfMirror: false });       // on a monitor mirroring the page: Scenes or Media is what was asked for here
  }
  const SIDE_TABS = ['hub'];       // leave the browser or broadcast on screen
  // Mirror: every monitor shows what was last picked on any of them. Scenes and Media are each window's own screen (screenTab),
  // so a pick here is passed to the others (main.js screen-pick; they take it in the 'cmd' handler). Surf has surfMirror.
  // Span is one screen across them all, so a pick there goes up on every monitor too (Media's scenes then fill the monitors around the song: mbSpan)
  const pickScreen = (t) => { if ((S.mode === 'mirror' || S.mode === 'span') && (t === 'scenes' || t === 'media')) api.cmd({ type: 'screen-pick', tab: t }); };
  // ---- Media's own screen. Scenes, Media, Surf and Share each put something on this screen; picking Media with no video up used
  // to leave the scene showing, as if nothing had happened. Now it shows Media's backdrop: what's playing (music, with its
  // spectrum), or how to start. screenTab: the last of those four picked here (Hub and Settings don't change it). ----
  let screenTab = ['scenes', 'media', 'surf', 'broadcast'].includes(tab) ? tab : 'scenes';
  const mbEl = $('#mediaBack');
  const mbBarsCv = document.createElement('canvas'), mbBarsCtx = mbBarsCv.getContext('2d');
  mbEl.querySelector('.mbBars').append(mbBarsCv);       // single canvas for the 64 mirrored spectrum bars (replaces 64 compositor layers)
  let mbOn = false, mbKey = '', whereSent = '';
  // The sleeve shows the song's own cover when it has one (in its tags, or a cover.jpg beside it: main.js song-tags), over the
  // lights drawn from its title. For this PC's own songs, and another app's (Spotify, Apple Music, a browser...: p is then
  // 'app:<n>', its cover's number: main.js appNowWatch, which reads it from Windows' media controls); a friend's music keeps the
  // drawn sleeve. Another app's cover colours the screen as well (coverColors).
  const mbSleeve = mbEl.querySelector('.mbSleeve'), mbCover = mbEl.querySelector('.mbCover'), mbArts = new Map();       // path -> data: URL ('' for none), the last few
  let mbArtFor = null;
  function sleeveArt(p) {
    if (p === mbArtFor) return;
    mbArtFor = p;
    const sp = p.startsWith('app:');
    const show = (url, done) => {
      if (url) mbCover.style.backgroundImage = `linear-gradient(to top, rgba(0,0,0,.42), transparent 34%), url("${url}")`;       // (darker at the foot, for the track number)
      mbSleeve.classList.toggle('art', !!url);       // (going without: it fades out, and the picture stays under it until the next)
      if (!url) mbBack.classList.remove('on');       // the same cover across the screen behind it, once its blurred copy is made
      else coverBackdrop(url).then((b) => { if (mbArtFor !== p) return; if (b) mbBack.style.setProperty('--art', `url("${b}")`); mbBack.classList.toggle('on', !!b); });
      if (done) tintFrom(sp ? url : '');       // (not while the next one loads: the colours stay till it's there)
    };
    if (!p || p === 'app:0') { show('', true); return; }
    if (mbArts.has(p)) { show(mbArts.get(p), true); return; }
    show('', false);
    artFor(p).then((url) => { if (mbArtFor === p) show(url, true); });
  }
  function artFor(p) {       // a song's cover as a data: URL ('' for none): p as for sleeveArt
    if (!p || p === 'app:0') return Promise.resolve('');
    if (mbArts.has(p)) return Promise.resolve(mbArts.get(p));
    return (p.startsWith('app:') ? api.appArt().then((a) => (a && a.url) || '') : api.songTags(p, true).then((t) => (t && t.art) || '')).then((url) => {
      mbArts.set(p, url);
      if (mbArts.size > 12) mbArts.delete(mbArts.keys().next().value);
      return url;
    }).catch(() => '');
  }
  // The song that's on, for its cover: another app's when none of Drift's own is on, as syncMediaBack picks it; a friend's has none
  function nowArtPath() {
    const an = S.appNow, sp = !musicPlaying() && an && an.show && an.title ? an : null;
    // Wait for the picture instead of flashing the video's poster during startup.
    if (sp) return sp.surf && S.web?.open ? '' : 'app:' + (sp.key || 0);
    const list = musicOn() && !theirMusic() && filesOn() ? S.music.playlist : [], at = (S.nowPlaying || {}).index ?? -1;
    return list.length && at >= 0 ? list[at] || '' : '';
  }
  // the "What's playing" palette follows it: each window reads the same cover (or pre-extracted game palette), so every monitor gets the same colours
  function syncContentPal() {
    if (S.palette !== 'content') return;
    const src = contentLive ? contentLive.from : '';
    const art = nowArtPath();
    // Only ordinary Surf pages yield to cover art. A video's poster can be unrelated to its frame.
    const useLive = !!contentLive && (src !== 'surf' || !art || S.appNow?.surf);
    const livePal = useLive && Array.isArray(contentLive.pal) && contentLive.pal.length === 4 ? contentLive.pal : null;
    const liveLuma = useLive && typeof contentLive.luma === 'number' ? contentLive.luma : null;
    const live = useLive ? contentLive.url : '';
    const p = livePal ? 'pal:' + livePal.join(',') + '|' + liveLuma : live ? 'live:' + live : art;
    if (p === contentFor) return;
    contentFor = p;
    (livePal ? Promise.resolve(livePal) : (live ? Promise.resolve(live) : artFor(p)).then((url) => (url ? coverColors(url) : null))).then((pal) => {
      if (contentFor !== p || !pal || S.palette !== 'content') return;
      const nextLuma = livePal ? liveLuma : (typeof pal.luma === 'number' ? pal.luma : null);
      const lumaUnchanged = (nextLuma === null && contentLuma === null) || (nextLuma !== null && contentLuma !== null && Math.abs(nextLuma - contentLuma) < 0.01);
      if (contentHex && pal.join() === contentHex.join() && lumaUnchanged) return;       // (a page that's still, or barely changed: nothing to ease to)
      contentFrom = contentPal ? currentColors() : rgb('aurora');
      const next = pal.map(hex);
      contentLumaFrom = contentLuma !== null ? currentContentLuma() : (nextLuma ?? 0.45);
      const surfVideo = src === 'surf-video';
      contentMs = DriftColors.duration(contentPal, next, surfVideo);
      contentPal = next; contentHex = pal;
      contentLuma = nextLuma;
      contentAt = performance.now();
      api.cmd({ type: 'content-resolved', pal: Array.from(pal), luma: nextLuma, surfVideo });
      // Avoid calling full syncUI() on every live colour tick — only update the swatch gradient when visible, and debounce the :root accent update until the ease settles.
      if (panel.classList.contains('show')) {
        const swArt = $('.sw.art');
        if (swArt) swArt.style.background = `linear-gradient(90deg,${pal.join(',')})`;
      } else panelDirty = true;
      clearTimeout(contentAccentTimer);
      contentAccentTimer = setTimeout(() => { contentAccentTimer = 0; setAccent(); }, contentMs + 40);
    });
  }
  // A cover blurred for the screen's backdrop (style.css .mbBackArt): drawn once into a 64 × 64 canvas with a blur, a little
  // larger than it so the blur's soft edges fall outside, and kept as a small JPEG that the browser scales up across the screen.
  const mbBack = mbEl.querySelector('.mbBackArt'), mbBlurs = new Map();       // cover URL -> its blurred copy ('' if it wouldn't load)
  const mbLive = mbEl.querySelector('.mbBackLive'), mbLiveCtx = mbLive ? mbLive.getContext('2d') : null;
  let mbLiveTmp = null, mbLiveTmpCtx = null, mbLiveImg = null, mbLiveOn = false;
  function clearLiveBack() {
    if (!mbLiveOn) return;
    mbLiveOn = false;
    if (mbLive) mbLive.classList.remove('on');
    mbEl.classList.remove('live-bg');
  }
  function drawLiveBack(buf) {
    if (!mbOn || !mbLiveCtx || musicPlaying() || !(S.appNow && S.appNow.surf && S.appNow.show)) return;
    const u8 = buf instanceof Uint8Array ? buf : (buf && buf.buffer ? new Uint8Array(buf.buffer, buf.byteOffset || 0, buf.byteLength || 0) : null);
    if (!u8 || u8.length !== 48 * 27 * 4) return;
    if (!mbLiveTmp) {
      mbLiveTmp = document.createElement('canvas'); mbLiveTmp.width = 48; mbLiveTmp.height = 27;
      mbLiveTmpCtx = mbLiveTmp.getContext('2d');
      mbLiveImg = mbLiveTmpCtx.createImageData(48, 27);
    }
    mbLiveImg.data.set(u8);
    mbLiveTmpCtx.putImageData(mbLiveImg, 0, 0);
    mbLiveCtx.save();
    mbLiveCtx.globalAlpha = mbLiveOn ? 0.28 : 1;
    mbLiveCtx.filter = 'blur(2.5px) saturate(1.25)';
    mbLiveCtx.drawImage(mbLiveTmp, -6, -4, 60, 35);
    mbLiveCtx.restore();
    if (!mbLiveOn) {
      mbLiveOn = true;
      mbLive.classList.add('on');
      mbEl.classList.add('live-bg');
    }
  }
  function coverBackdrop(url) {
    if (mbBlurs.has(url)) return Promise.resolve(mbBlurs.get(url));
    return new Promise((res) => {
      const done = (b) => { mbBlurs.set(url, b); if (mbBlurs.size > 12) mbBlurs.delete(mbBlurs.keys().next().value); res(b); };
      const img = new Image();
      img.onerror = () => done('');
      img.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = c.height = 64;
          const g = c.getContext('2d'); g.filter = 'blur(3px) saturate(1.2)'; g.drawImage(img, -10, -10, 84, 84);
          done(c.toDataURL('image/jpeg', 0.9));
        } catch { done(''); }
      };
      img.src = url;
    });
  }
  // A cover's colours, for Media's screen (--mbr0..3, which style.css tones down until something plays, as it does the palette's):
  // its strongest colour for the lights and the glow, one of another hue for the second light, and two darks of the first for
  // the background. Read once per cover, from a 32 × 32 copy of it. Only setting them has the screen painted again: once a song.
  let tintFor = '';
  function tintFrom(url) {
    if (url === tintFor) return;
    tintFor = url;
    if (!url) { if (coverPal) { coverPal = null; setAccent(); } return; }
    coverColors(url).then((pal) => { if (tintFor === url) { coverPal = pal; setAccent(); } });
  }
  function coverColors(url) {
    return new Promise((res) => {
      const img = new Image();
      img.onerror = () => res(null);
      img.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = c.height = 32;
          const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 32, 32);
          const result = DriftColors.extract(g.getImageData(0, 0, 32, 32).data, 32, 32);
          if (result) result.pal.luma = result.luma;
          res(result?.pal || null);
        } catch { res(null); }
      };
      img.src = url;
    });
  }
  // Four scenes, the camera panning between them with the arrows at the screen's edges: the song's words on the left (mbLyrics:
  // LRCLIB), the song in the middle, who sings it on the right (mbBio: Wikipedia's page on the artist, or a band's lead singer,
  // main.js artistBio), and its numbers below (mbStats: Deezer). The links open their pages in Surf. A new song brings its own; a
  // scene with nothing to show loses its arrow, and the camera comes back to the song (the lyrics stay put while the next song's
  // are looked for, and say when it has none). (Tour dates, set aside: docs/plans/tour-dates.md)
  // In Span, the monitors are one big screen: the song is on the middle monitor, and a monitor beside it to the left, to the right
  // or below it holds that scene for good (no arrows there), as though the camera had pulled back to show them all. The middle
  // monitor's arrows lead only to scenes with no monitor of their own.
  function computeMbSpan() {
    const ps = me.peers || [], near = (a, c) => Math.abs(a - c) <= 2;
    const mid = ps.find((p) => cx >= p.x && cx < p.x + p.width && cy >= p.y && cy < p.y + p.height);
    if (!mid || ps.length < 2) return { mine: null, taken: new Set() };
    const across = (p) => p.y < mid.y + mid.height && p.y + p.height > mid.y, under = (p) => p.x < mid.x + mid.width && p.x + p.width > mid.x;
    const role = (p) => (p === mid ? 'song' : near(p.x + p.width, mid.x) && across(p) ? 'lyr' : near(p.x, mid.x + mid.width) && across(p) ? 'bio' : near(p.y, mid.y + mid.height) && under(p) ? 'nums' : null);
    const mine = ps.find((p) => p.x === me.bounds.x && p.y === me.bounds.y && p.width === me.bounds.width && p.height === me.bounds.height);
    return { mine: mine ? role(mine) : null, taken: new Set(ps.map(role).filter((r) => r && r !== 'song')) };
  }
  let mbSpan = computeMbSpan();
  const mbRole = () => (S.mode === 'span' ? mbSpan.mine : null);       // this monitor's own scene in Span ('song': the middle one), or null
  const mbElsewhere = (s) => mbRole() === 'song' && mbSpan.taken.has(s);       // a scene that has a monitor of its own
  let mbRoleWas = null;
  const mbWorldCard = mbEl.querySelector('.mbCard'), mbBioEl = mbEl.querySelector('.mbBio'), mbNumsEl = mbEl.querySelector('.mbNums'), mbSongWiki = mbEl.querySelector('.mbInfo .mbWiki');
  const mbLyrEl = mbEl.querySelector('.mbLyr');
  const mbPanR = mbEl.querySelector('.mbPan.r'), mbPanL = mbEl.querySelector('.mbPan.l'), mbPanD = mbEl.querySelector('.mbPan.d');
  let mbBioFor = null, mbBioNow = null, mbStatsNow = null, mbScene = 'song';
  let mbLyrFor = null, mbLyrNow = null, mbLyrAt = -2;       // (mbLyrics: whose words, the words, the line lit)
  const mbLyrHas = () => !!(mbLyrNow && mbLyrNow.lines && mbLyrNow.lines.length);
  mbBioEl.inert = mbNumsEl.inert = mbLyrEl.inert = true;
  const panBtn = (b, label, aria) => { b.hidden = !label; b.querySelector('span').textContent = label || ''; b.setAttribute('aria-label', aria || label || ''); };
  function mbPan(to) {
    const fixed = mbRole() && mbRole() !== 'song' ? mbRole() : '';
    if (fixed) to = fixed; else if (mbElsewhere(to)) to = 'song';
    if ((to === 'bio' && !mbBioNow) || (to === 'nums' && !mbStatsNow) || (to === 'lyr' && !mbLyrHas() && !(mbScene === 'lyr' && mbEl.classList.contains('music')))) to = 'song';
    if (to === 'nums' && mbScene !== 'nums') for (const c of mbNumsEl.querySelectorAll('.mbNum')) { c.style.animation = 'none'; void c.offsetWidth; c.style.animation = ''; }       // (the cards come in again as the camera arrives)
    if (to === 'lyr' && mbScene !== 'lyr') mbLyrAt = -2;       // (the line being sung is found and put in place again)
    if (to !== mbScene) { mbLyrScrollAt = performance.now(); catPerchPos.el = null; }
    mbScene = to;
    mbEl.classList.toggle('bio', to === 'bio'); mbEl.classList.toggle('nums', to === 'nums'); mbEl.classList.toggle('lyr', to === 'lyr');
    for (const [el, s] of [[mbWorldCard, 'song'], [mbBioEl, 'bio'], [mbNumsEl, 'nums'], [mbLyrEl, 'lyr']]) { el.inert = to !== s; el.setAttribute('aria-hidden', String(to !== s)); }
    const off = (s) => !!fixed || mbElsewhere(s);       // (no arrow: this monitor keeps its scene, or that one is on a monitor of its own)
    if (to === 'song') { panBtn(mbPanR, !off('bio') && mbBioNow && mbBioNow.name, mbBioNow && `About ${mbBioNow.name}`); panBtn(mbPanL, !off('lyr') && mbLyrHas() && 'Lyrics'); panBtn(mbPanD, !off('nums') && mbStatsNow && 'By the numbers'); }
    else if (fixed) { panBtn(mbPanR, ''); panBtn(mbPanL, ''); panBtn(mbPanD, ''); }
    else if (to === 'bio') { panBtn(mbPanR, ''); panBtn(mbPanL, 'The song'); panBtn(mbPanD, ''); }
    else if (to === 'lyr') { panBtn(mbPanR, 'The song'); panBtn(mbPanL, ''); panBtn(mbPanD, ''); }
    else { panBtn(mbPanR, ''); panBtn(mbPanL, ''); panBtn(mbPanD, 'The song'); }
  }
  mbPanR.addEventListener('click', () => mbPan(mbScene === 'song' ? 'bio' : 'song'));
  mbPanL.addEventListener('click', () => mbPan(mbScene === 'song' ? 'lyr' : 'song'));
  mbPanD.addEventListener('click', () => mbPan(mbScene === 'song' ? 'nums' : 'song'));
  function mbBio(artist) {
    if (artist === mbBioFor) return;
    mbBioFor = artist; showBio(null);
    if (artist) api.artistBio(artist).then((b) => { if (mbBioFor === artist) showBio(b); }).catch(() => {});
  }
  function showBio(b) {
    mbBioNow = b || null;
    mbSongWiki.hidden = !b;
    if (b) mbSongWiki.querySelector('span').textContent = `${b.band || b.name} on Wikipedia`;
    if (b) {
      mbBioEl.querySelector('.mbBioKick').textContent = b.band ? `Lead singer of ${b.band}` : 'About the artist';
      mbBioEl.querySelector('.mbBioName').textContent = b.name;
      mbBioEl.querySelector('.mbBioDesc').textContent = b.desc;
      mbBioEl.querySelector('.mbAbout').textContent = b.about;
      mbBioEl.querySelector('.mbPicName').textContent = b.band || b.name;
      const pic = mbBioEl.querySelector('.mbPic'), port = mbBioEl.querySelector('.mbPortrait');
      pic.style.backgroundImage = b.pic ? `url("${b.pic}")` : '';
      pic.classList.toggle('on', !!b.pic);
      port.querySelector('.mbInitials')?.remove();
      if (!b.pic) port.prepend(Object.assign(document.createElement('div'), { className: 'mbInitials', textContent: b.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() }));
    }
    mbPan(mbScene);       // (no page: back to the song)
    setMbNote();
  }
  // The line under the artist: what Wikipedia says of the song (main.js songAbout), else of the singer (the bio's first sentence
  // or two), else how it's playing (mbNoteBase, from syncMediaBack). Each fills in as its answer comes.
  let mbNoteBase = '', mbSongFor = null, mbSongText = '';
  function mbSongNote(title, artist) {
    const k = title && artist ? title + '\n' + artist : '';
    if (k === mbSongFor) return;
    mbSongFor = k; mbSongText = '';
    if (k) api.songAbout(title, artist).then((t) => { if (mbSongFor === k) { mbSongText = t || ''; setMbNote(); } }).catch(() => {});
  }
  // The scene below, the song by the numbers, from Deezer (main.js deezerStats): how popular it is there, its artist's fans,
  // when it came out, where it sits on its album, its genre, its length and, when Deezer knows it, its tempo. Each a card. A song
  // Deezer doesn't have has no arrow to it.
  let mbStatsFor = null;
  function mbStats(title, artist) {
    const k = title && artist ? title + '\n' + artist : '';
    if (k === mbStatsFor) return;
    mbStatsFor = k;
    if (!k) { drawStats(null); return; }
    mbNumsEl.querySelector('.mbNumsGrid').replaceChildren();       // (the next song's: the camera stays where it is till they come, or don't)
    api.songStats(title, artist).then((s) => { if (mbStatsFor === k) drawStats(s, title, artist); }).catch(() => { if (mbStatsFor === k) drawStats(null); });
  }
  function drawStats(s, title, artist) {
    mbStatsNow = s || null;
    const grid = mbNumsEl.querySelector('.mbNumsGrid'), dz = mbNumsEl.querySelector('.mbDz');
    dz.hidden = !(s && s.link);
    if (!s) { grid.replaceChildren(); mbPan(mbScene); return; }
    mbNumsEl.querySelector('.mbNumsTitle').textContent = title;
    mbNumsEl.querySelector('.mbNumsArtist').textContent = artist;
    const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
    const card = (label, value, under, wide) => {
      const c = el('div', 'mbNum' + (wide ? ' wide' : ''));
      c.append(el('small', '', label), typeof value === 'string' ? el('b', '', value) : value);
      if (under) c.append(typeof under === 'string' ? el('span', '', under) : under);
      return c;
    };
    const out = [];
    if (s.rank) {       // (Deezer's rank runs to a million: shown out of 100)
      const bar = el('span', 'mbMeter'), fill = el('i');
      fill.style.width = Math.max(3, Math.min(100, s.rank / 10000)).toFixed(1) + '%'; bar.append(fill);
      out.push(card('Popularity on Deezer', `${Math.max(1, Math.round(s.rank / 10000))} / 100`, bar, true));
    }
    if (s.fans) out.push(card('Fans', new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(s.fans), s.albums > 1 ? `${s.albums} albums on Deezer` : ''));
    if (/^\d{4}-\d\d-\d\d$/.test(s.released)) {
      const [y, m, d] = s.released.split('-').map(Number), at = new Date(y, m - 1, d), yrs = Math.floor((Date.now() - at) / (365.25 * 864e5));
      out.push(card('Released', at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }), yrs >= 1 ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-yrs, 'year') : 'This year'));
    }
    if (s.albumType === 'single' || s.of === 1) out.push(card('Released as', 'Single', s.album));
    else if (s.pos && s.of) out.push(card(s.albumType === 'ep' ? 'On the EP' : 'On the album', `${s.pos} of ${s.of}`, s.album));
    if (s.genre) out.push(card('Genre', s.genre));
    if (s.duration) out.push(card('Length', `${Math.floor(s.duration / 60)}:${String(s.duration % 60).padStart(2, '0')}`));
    if (s.bpm) out.push(card('Tempo', `${s.bpm} BPM`));
    out.forEach((c, i) => c.style.setProperty('--i', i));
    grid.replaceChildren(...out);
    mbPan(mbScene);       // (its arrow: there are numbers now)
  }
  mbNumsEl.querySelector('.mbDz').addEventListener('click', (e) => { e.preventDefault(); if (mbStatsNow && mbStatsNow.link) surf('go', { text: mbStatsNow.link }); });
  const firstWords = (s) => { const m = /^[\s\S]{40,260}?[.!?](?=\s+[A-Z]|$)/.exec(s || ''); return m ? m[0] : (s || '').length > 260 ? s.slice(0, 260).replace(/\s+\S*$/, '') + '…' : s || ''; };
  function setMbNote() {
    const el = mbEl.querySelector('.mbNote'), t = mbSongText || (mbBioNow && mbSongFor ? firstWords(mbBioNow.about) : '') || mbNoteBase;
    if (el.textContent !== t) el.textContent = t;
  }
  mbSongWiki.addEventListener('click', (e) => {
    e.preventDefault();
    if (mbEl.classList.contains('game') && mbGameNow && mbGameNow.url) surf('go', { text: mbGameNow.url });
    else if (mbBioNow) surf('go', { text: mbBioNow.bandUrl || mbBioNow.url });
  });
  mbBioEl.querySelector('.mbWiki').addEventListener('click', (e) => { e.preventDefault(); if (mbBioNow) surf('go', { text: mbBioNow.url }); });
  // Active video game on the Media screen (main.js gameInfo): fetches high-res background, cover art, and summary from Steam / Wikipedia
  const mbGames = new Map();       // key -> info
  let mbGameFor = null, mbGameNow = null;
  function showGame(info, fallbackName) {
    if (!mbEl.classList.contains('game')) return;
    mbGameNow = info || null;
    const title = (info && info.title) || fallbackName || 'Game';
    const bg = (info && info.bg) || '', cov = (info && (info.cover || info.bg)) || '';
    mbEl.querySelector('.mbTitle').textContent = title;
    mbEl.querySelector('.mbArtist').textContent = (info && info.sub) || '';
    mbEl.querySelector('.mbNo').textContent = (info && info.source) || 'Game';
    mbEl.querySelector('.mbKickTxt').textContent = 'Now playing';
    mbNoteBase = (info && info.about) || 'Playing on this PC.';
    setMbNote();
    mbSongWiki.hidden = !(info && info.url);
    if (info && info.url) mbSongWiki.querySelector('span').textContent = info.source === 'Steam' ? 'Open on Steam' : 'Read more on Wikipedia';
    if (cov) mbCover.style.backgroundImage = `linear-gradient(to top, rgba(0,0,0,.48), transparent 36%), url("${cov}")`;
    mbSleeve.classList.toggle('art', !!cov);
    if (bg) { mbBack.style.setProperty('--art', `url("${bg}")`); mbBack.classList.add('on'); }
    else mbBack.classList.remove('on');
    tintFrom(cov || bg);
  }
  function mbGame(gn) {
    const k = gn ? `${gn.name}\n${gn.proc || ''}` : '';
    if (k === mbGameFor) return;
    mbGameFor = k; mbGameNow = null;
    if (!k) return;
    if (mbGames.has(k)) { showGame(mbGames.get(k), gn.name); return; }
    showGame(null, gn.name);
    api.gameInfo(gn.name, gn.proc || '').then((info) => {
      if (info && (info.bg || info.cover || info.about)) {
        mbGames.set(k, info);
        if (mbGames.size > 16) mbGames.delete(mbGames.keys().next().value);
      }
      if (mbGameFor === k) showGame(info, gn.name);
    }).catch(() => {});
  }
  // Another app's song (main.js appNowWatch): its buttons and where it's up to, under the title, as far as the app allows them
  // (sp.can). Each goes to that app through Windows' media controls (main.js appNowDo); between the app's reports the bar moves
  // on by the clock (mbCtlTick, from tickMediaBack), and a drag along it seeks once it's let go.
  const mbCtl = mbEl.querySelector('.mbCtl'), mbPlayBtn = mbCtl.querySelector('.mbPlay'), mbShufBtn = mbCtl.querySelector('.mbShuf');
  const mbPrevBtn = mbCtl.querySelector('.mbPrev'), mbFwdBtn = mbCtl.querySelector('.mbFwd'), mbSeekEl = mbCtl.querySelector('.mbSeek'), mbTrack = mbCtl.querySelector('.mbTrack');
  const mbT0 = mbCtl.querySelector('.mbT0'), mbT1 = mbCtl.querySelector('.mbT1');
  let mbCtlFor = null, mbCtlK = '', mbDrag = -1, mbTP = '', mbT0s = '';
  const appMedia = (action, value) => api.cmd({ type: 'app-media', action, value });
  const clockOf = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
  const appPos = (a) => Math.min(a.dur, a.playing ? a.pos + Math.max(0, Date.now() - a.at) : a.pos);
  const canSeek = () => !!(mbCtlFor && mbCtlFor.dur > 0 && mbCtlFor.can.includes('s'));
  function mbCtlSync(sp) {
    mbCtlFor = sp && sp.can ? sp : null;
    const k = mbCtlFor ? [sp.can, sp.playing, sp.shuffle, sp.dur].join() : '';
    if (k === mbCtlK) return;
    mbCtlK = k;
    mbCtl.hidden = !mbCtlFor;
    if (!mbCtlFor) return;
    const can = sp.can;
    mbPlayBtn.disabled = !can.includes('p'); mbPrevBtn.disabled = !can.includes('b'); mbFwdBtn.disabled = !can.includes('n');
    mbPlayBtn.classList.toggle('on', !!sp.playing); mbPlayBtn.title = sp.playing ? 'Pause' : 'Play'; mbPlayBtn.setAttribute('aria-label', mbPlayBtn.title);
    mbShufBtn.hidden = !can.includes('r'); mbShufBtn.setAttribute('aria-pressed', String(!!sp.shuffle)); mbShufBtn.title = sp.shuffle ? 'Shuffle is on' : 'Shuffle';
    mbSeekEl.hidden = !(sp.dur > 0);       // (an app that doesn't say how long the song is: no bar)
    mbTrack.classList.toggle('fixed', !can.includes('s'));
    mbTrack.setAttribute('aria-valuemax', String(Math.round(sp.dur / 1000)));
    mbT1.textContent = clockOf(sp.dur);
    mbTP = mbT0s = '';       // (the bar and the time again on the next frame)
  }
  function mbCtlTick() {
    const a = mbCtlFor;
    if (!a || !(a.dur > 0)) return;
    const ms = mbDrag >= 0 ? mbDrag * a.dur : appPos(a), p = (ms / a.dur).toFixed(3), t = clockOf(ms);
    if (p !== mbTP) { mbTP = p; mbTrack.style.setProperty('--p', p); }
    if (t !== mbT0s) { mbT0s = t; mbT0.textContent = t; mbTrack.setAttribute('aria-valuenow', String(Math.floor(ms / 1000))); mbTrack.setAttribute('aria-valuetext', `${t} of ${clockOf(a.dur)}`); }
  }
  mbPlayBtn.addEventListener('click', () => appMedia('toggle'));
  mbPrevBtn.addEventListener('click', () => appMedia('prev'));
  mbFwdBtn.addEventListener('click', () => appMedia('next'));
  mbShufBtn.addEventListener('click', () => { if (mbCtlFor) appMedia('shuffle', !mbCtlFor.shuffle); });
  const trackAt = (e) => { const r = mbTrack.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))); };
  mbTrack.addEventListener('pointerdown', (e) => { if (e.button !== 0 || !canSeek()) return; mbTrack.setPointerCapture(e.pointerId); mbTrack.classList.add('drag'); mbDrag = trackAt(e); });
  mbTrack.addEventListener('pointermove', (e) => { if (mbDrag >= 0) mbDrag = trackAt(e); });
  const endDrag = (e, go) => {
    if (mbDrag < 0) return;
    const f = go ? trackAt(e) : -1; mbDrag = -1; mbTrack.classList.remove('drag');
    if (go && canSeek()) appMedia('seek', f * mbCtlFor.dur);
  };
  mbTrack.addEventListener('pointerup', (e) => endDrag(e, true));
  mbTrack.addEventListener('pointercancel', (e) => endDrag(e, false));
  mbTrack.addEventListener('keydown', (e) => {
    if (!canSeek()) return;
    const a = mbCtlFor, now = appPos(a);
    const to = e.key === 'ArrowRight' ? now + 5000 : e.key === 'ArrowLeft' ? now - 5000 : e.key === 'Home' ? 0 : e.key === 'End' ? a.dur - 1000 : null;
    if (to == null) return;
    e.preventDefault(); e.stopPropagation();       // (the arrows seek here, not the toolbar's volume)
    appMedia('seek', Math.max(0, Math.min(a.dur, to)));
  });
  // The scene to the song's left: its words (main.js findLyrics, from LRCLIB), asked for once Drift knows how long the song is (or
  // after a couple of seconds without), so the version picked is timed for it. Timed, the line being sung is lit and held a little
  // above the middle, each word filling in as it's sung when they're timed one by one (mbLyrTick, each frame while the scene is
  // up), and a click on a line plays the song from there when it can be moved: Drift's own songs, and another app's that allows
  // it. Words that aren't timed are all there to scroll through. For Drift's own songs and another app's, not a friend's.
  const mbLyrView = mbLyrEl.querySelector('.mbLyrView'), mbLyrLines = mbLyrEl.querySelector('.mbLyrLines'), mbLyrNote = mbLyrEl.querySelector('.mbLyrNote');
  const MB_LYR_LEAD = 150;       // (ms: each line and word lights this much early, as the eye's a little behind the ear)
  let mbLyrAsk = null, mbLyrSp = null, mbLyrPath = '', mbLyrRows = [], mbLyrWi = -2, mbLyrW = '', mbLyrSeek = false;
  function mbLyrics(title, artist) {
    const k = title && artist ? title + '\n' + artist : '';
    mbLyrEl.querySelector('.mbLyrTitle').textContent = title;
    mbLyrEl.querySelector('.mbLyrArtist').textContent = artist;
    if (k === mbLyrFor) { mbPan(mbScene); return; }       // (the music stopped: back to the song)
    mbLyrFor = k; mbLyrNow = null; mbLyrAsk = k ? { title, artist, since: performance.now() } : null;
    drawLyrics(k ? 'Looking for the words…' : '');
  }
  const mbLyrDur = () => (mbLyrSp ? (mbLyrSp.dur > 0 ? mbLyrSp.dur / 1000 : 0) : mbLyrPath && musicPos.path === mbLyrPath && musicPos.d > 0 ? musicPos.d : 0);       // (s; 0: not known yet)
  function mbLyrPos() {       // where the song is up to, in ms (-1: not known)
    if (mbLyrSp) return mbLyrSp.dur > 0 ? appPos(mbLyrSp) : -1;
    if (!mbLyrPath || musicPos.path !== mbLyrPath || !(musicPos.d > 0)) return -1;
    return (musicPos.t + (S.music.playing ? (performance.now() - musicPos.at) / 1000 : 0)) * 1000;
  }
  const mbLyrCanSeek = () => (mbLyrSp ? !!(mbLyrSp.dur > 0 && (mbLyrSp.can || '').includes('s')) : mbLyrPos() >= 0);
  function drawLyrics(wait) {
    const L = mbLyrNow, kind = (L && L.kind) || '', lines = (L && L.lines) || [], timed = kind === 'words' || kind === 'lines';
    const line = (cls, text) => Object.assign(document.createElement('div'), { className: 'mbLyrLine' + (cls ? ' ' + cls : ''), textContent: text || '' });
    const rows = [];       // { t, el, w: [{ t, e, s: its span }] or null, seek }: t in ms
    if (timed) {
      const first = lines.find((l) => l.text);
      if (first && first.t > 4000) rows.push({ t: 0, el: line('gap', '• • •') });       // (the intro)
      lines.forEach((l, i) => {
        const next = lines[i + 1];
        if (!l.text) { rows.push({ t: l.t, el: line('gap', '♪') }); return; }       // (a gap in the words, as the timed lines mark them)
        const r = { t: l.t, el: line(l.w ? 'words' : '', l.w ? '' : l.text), w: null, seek: true };
        if (l.w) { r.w = l.w.map(([t, e, text]) => ({ t, e, s: Object.assign(document.createElement('span'), { className: 'w', textContent: text }) })); r.el.append(...r.w.map((x) => x.s)); }
        rows.push(r);
        if (l.w && next && next.text && l.e && next.t - l.e > 6000) rows.push({ t: l.e, el: line('gap', '♪') });       // (word-timed lines don't mark gaps: a long wait gets one)
      });
    } else for (const l of lines) rows.push({ t: -1, el: line('', l.text) });
    rows.forEach((r, i) => { r.el.dataset.i = String(i); });
    mbLyrRows = rows; mbLyrAt = mbLyrWi = -2; mbLyrW = ''; mbLyrSeek = false;
    mbLyrLines.classList.remove('seek'); mbLyrLines.style.transform = '';
    mbLyrView.classList.toggle('plain', !timed);
    mbLyrLines.replaceChildren(...rows.map((r) => r.el));
    mbLyrView.scrollTop = 0;
    mbLyrNote.textContent = wait || (kind === 'words' ? 'Each word lights up as it\'s sung.' : kind === 'lines' ? 'Each line lights up as it\'s sung.'
      : kind === 'plain' ? 'These aren\'t timed to the song.' : kind === 'instrumental' ? 'No words: it\'s an instrumental.' : mbLyrFor ? 'No lyrics found for this song.'
      : mbLyrEl.querySelector('.mbLyrTitle').textContent ? 'This song needs an artist name to look up lyrics.' : '');
    mbPan(mbScene);       // (its arrow: there are words now, or not)
  }
  mbLyrLines.addEventListener('click', (e) => {
    const el = e.target.closest('.mbLyrLine'), r = el && mbLyrRows[+el.dataset.i];
    if (!r || !r.seek || !mbLyrCanSeek()) return;
    if (mbLyrSp) appMedia('seek', r.t);
    else { api.cmd({ type: 'music-seek', pos: r.t / 1000 }); musicPos = { ...musicPos, t: r.t / 1000, at: performance.now() }; }
  });
  addEventListener('resize', () => { mbLyrAt = -2; }, { passive: true });       // (put in place again: the lines may wrap differently)
  function mbLyrTick() {
    if (mbLyrAsk && (mbLyrDur() > 0 || performance.now() - mbLyrAsk.since > 2000)) {
      const a = mbLyrAsk, k = mbLyrFor; mbLyrAsk = null;
      api.songLyrics(a.title, a.artist, mbLyrDur()).catch(() => undefined).then((lyrics) => {
        if (mbLyrFor !== k) return;
        mbLyrNow = lyrics || null;
        drawLyrics(lyrics === undefined ? 'Couldn’t reach the lyrics service. Check your connection.' : '');
      });
    }
    const rows = mbLyrRows;
    if (mbScene !== 'lyr' || !rows.length || rows[0].t < 0) { catPerch.el = null; return; }
    const seek = mbLyrCanSeek();
    if (seek !== mbLyrSeek) { mbLyrSeek = seek; mbLyrLines.classList.toggle('seek', seek); }
    const ms = mbLyrPos(), now = ms < 0 ? -1 : ms + MB_LYR_LEAD;
    let i = -1;
    if (now >= 0) for (let j = 0; j < rows.length && rows[j].t <= now; j++) i = j;
    if (i !== mbLyrAt) {
      mbLyrAt = i; mbLyrWi = -2; mbLyrW = '';
      // Read geometry before mutating row classes so line transitions never trigger forced synchronous layout
      const at = rows[Math.max(0, i)].el;       // held 40% of the way down (before the first line: the first line there)
      const scrollY = Math.round(mbLyrView.clientHeight * 0.4 - at.offsetTop - at.offsetHeight / 2);
      rows.forEach((r, j) => { r.el.classList.toggle('past', j < i); r.el.classList.toggle('now', j === i); });
      if (rows[i] && rows[i].w) for (const w of rows[i].w) { w.s.classList.remove('sung', 'on'); w.s.style.removeProperty('--w'); }       // (from the last time it was sung)
      mbLyrLines.style.transform = `translateY(${scrollY}px)`;
      mbLyrScrollAt = performance.now(); catPerchPos.el = null;
    }
    const r = rows[i];
    catPerch = { el: r ? r.el : null, at: performance.now() };       // (where a cat sings along: the line, or below, its word; tickOverlays)
    if (!r || !r.w || !r.w.length) return;
    let wi = -1;
    for (let j = 0; j < r.w.length && r.w[j].t <= now; j++) wi = j;
    catPerch.el = r.w[Math.max(0, wi)].s;       // (a new line: onto its first word, ready)
    if (wi !== mbLyrWi) { mbLyrWi = wi; mbLyrW = ''; r.w.forEach((w, j) => { w.s.classList.toggle('sung', j < wi); w.s.classList.toggle('on', j === wi); }); }
    const w = r.w[wi];
    if (!w) return;
    const p = (Math.max(0, Math.min(1, (now - w.t) / Math.max(1, w.e - w.t))) * 100).toFixed(1) + '%';
    if (p !== mbLyrW) { mbLyrW = p; w.s.style.setProperty('--w', p); }
  }
  function syncMediaBack() {
    const surfUp = document.body.classList.contains('web');
    if (surfUp) screenTab = 'surf'; else if (bcHere()) screenTab = 'broadcast';       // (put up some other way: a link, a friend's broadcast)
    else if (screenTab === 'surf' || screenTab === 'broadcast') screenTab = tab === 'media' ? 'media' : 'scenes';       // (put away: back to what's under it)
    const slUp = !!document.querySelector('#slTable.on');       // (Scene Slots: friends see you're there, but it's yours, so there's no sitting down next to you)
    const whereGame = bjOn ? 'blackjack' : gmOn || (slUp ? 'slots' : '');
    const whereNow = screenTab === 'scenes' && whereGame && !isDemoGame(whereGame) ? whereGame : screenTab;       // (at a table: friends who click you sit down next to you)
    if (whereNow !== whereSent) { whereSent = whereNow; api.chat('where', whereNow).catch(() => {}); }       // friends' hub bars jump here when they click you (chat.js drawCall)
    const on = screenTab === 'media' && !videoOn() && !surfUp && !bcHere();
    if (on !== mbOn) { mbOn = on; mbEl.classList.toggle('on', on); syncCanvas(); if (window.DriftSysShaders && window.DriftSysShaders.onGameState) window.DriftSysShaders.onGameState(); if (on) { requestAnimationFrame(measureMbLean); wakeFrame(); } }
    if (!on) { clearLiveBack(); return; }
    if (mbRole() !== mbRoleWas) { mbRoleWas = mbRole(); mbPan(mbScene); }       // (into Span or out of it: this monitor's own scene, or the arrows back)
    mbEl.classList.remove('rest');       // frame() already eases to S.sceneFps (30 fps) when sharing the GPU with a video, so Media animations stay smooth instead of freezing
    // another app's song (Spotify, Apple Music, a browser...: main.js appNowWatch) when none of Drift's own is playing (a paused
    // playlist doesn't hide it) and it has played (appNowShown); or an active video game when no music is playing.
    const tm = theirMusic(), an = S.appNow, sp = !musicPlaying() && an && an.show && an.title ? an : null, music = musicOn() || !!sp;
    const gn = !musicPlaying() && !(sp && sp.playing) && S.gameNow && S.gameNow.name ? S.gameNow : null;
    if (gn) {
      clearLiveBack();
      mbCtlSync(null);
      mbBio('');
      mbSongNote('', '');
      mbStats('', '');
      mbLyrics('', '');
      mbLyrSp = null; mbLyrPath = '';
      mbArtFor = null;
      const gk = JSON.stringify(['game', gn.name, gn.proc || '']);
      if (gk !== mbKey) {
        mbKey = gk;
        mbEl.classList.add('game');
        mbEl.classList.remove('music', 'playing');
        mbPan('song');
        mbEl.querySelector('.mbNext').replaceChildren();
        let hh = 7; for (const ch of gn.name) hh = (Math.imul(hh, 31) + ch.charCodeAt(0)) >>> 0;
        const r = (n) => { hh = (Math.imul(hh ^ (hh >>> 15), 2246822507) + n) >>> 0; return (hh % 1000) / 1000; };
        const sl = mbEl.querySelector('.mbSleeve').style;
        sl.setProperty('--ax', (12 + r(1) * 40).toFixed(1) + '%'); sl.setProperty('--ay', (8 + r(2) * 40).toFixed(1) + '%');
        sl.setProperty('--bx', (52 + r(3) * 40).toFixed(1) + '%'); sl.setProperty('--by', (55 + r(4) * 40).toFixed(1) + '%');
        sl.setProperty('--rot', Math.round(110 + r(5) * 140) + 'deg');
        requestAnimationFrame(measureMbLean);
      }
      mbGame(gn);
      return;
    }
    if (mbEl.classList.contains('game')) {
      mbEl.classList.remove('game');
      mbGame(null);
      mbSongWiki.hidden = !mbBioNow;
    }
    if (!(sp && sp.surf)) clearLiveBack();
    const playingNow = sp ? !!sp.playing : musicPlaying();
    mbCtlSync(sp);
    const title = sp ? sp.title : tm ? (tm.src === 'files' ? tm.title || 'Music' : presetName(tm.preset)) : (S.nowPlaying || {}).title || 'Music';
    const artist = !music ? '' : sp ? sp.artist || '' : tm ? (tm.src === 'files' ? tm.artist || '' : '') : (S.nowPlaying || {}).artist || '';
    const list = !tm && filesOn() ? S.music.playlist : [], at = (S.nowPlaying || {}).index ?? -1;
    sleeveArt(sp ? 'app:' + (sp.key || 0) : music && list.length && at >= 0 ? list[at] || '' : '');
    mbBio(artist);
    mbLyrSp = sp; mbLyrPath = !sp && music && list.length && at >= 0 ? list[at] || '' : '';       // (whose clock the lyrics follow: mbLyrPos)
    const k = JSON.stringify([music, title, artist, playingNow, !!tm, !!sp, !!(sp && sp.surf), sp && sp.album, sp && sp.app, sp && spLead(), at, list.length, !!S.music.shuffle]);
    if (k === mbKey) return;
    mbKey = k;
    mbEl.classList.toggle('music', music);
    if (!music) mbSleeve.style.rotate = '';       // (the lean is only while music plays: tickMediaBack)
    mbEl.querySelector('.mbArtist').textContent = artist;
    mbEl.classList.toggle('playing', music && playingNow);
    // the sleeve's art: where its two lights sit and which way it's lit, from the title, so each song has its own cover
    let hh = 7; for (const ch of music ? title : '') hh = (Math.imul(hh, 31) + ch.charCodeAt(0)) >>> 0;
    const r = (n) => { hh = (Math.imul(hh ^ (hh >>> 15), 2246822507) + n) >>> 0; return (hh % 1000) / 1000; };
    const sl = mbEl.querySelector('.mbSleeve').style;
    sl.setProperty('--ax', (12 + r(1) * 40).toFixed(1) + '%'); sl.setProperty('--ay', (8 + r(2) * 40).toFixed(1) + '%');
    sl.setProperty('--bx', (52 + r(3) * 40).toFixed(1) + '%'); sl.setProperty('--by', (55 + r(4) * 40).toFixed(1) + '%');
    sl.setProperty('--rot', Math.round(110 + r(5) * 140) + 'deg');
    const two = (n) => String(n).padStart(2, '0');
    mbEl.querySelector('.mbNo').textContent = !music ? 'Drift · Media' : sp ? sp.album || sp.app || 'Music' : list.length && at >= 0 ? `Track ${two(at + 1)} / ${two(list.length)}` : tm ? 'Listening along' : 'Ambient';
    mbEl.querySelector('.mbKickTxt').textContent = music ? (playingNow ? (sp && sp.app ? `Now playing on ${sp.app}` : 'Now playing') : 'Paused') : 'Media';
    mbEl.querySelector('.mbTitle').textContent = music ? title : 'Nothing playing';
    const next = mbEl.querySelector('.mbNext');
    if (!music || !list.length || at < 0 || list.length < 2) next.replaceChildren();
    else if (S.music.shuffle) next.replaceChildren(Object.assign(document.createElement('h4'), { textContent: 'Up next: shuffled' }));
    else {
      const rows = [];
      for (let j = 1; j <= Math.min(3, list.length - 1); j++) {
        const n = (at + j) % list.length, row = document.createElement('div');
        row.append(Object.assign(document.createElement('b'), { textContent: two(n + 1) }), Object.assign(document.createElement('span'), { textContent: base(list[n]) }));
        rows.push(row);
      }
      next.replaceChildren(Object.assign(document.createElement('h4'), { textContent: 'Up next' }), ...rows);
    }
    mbSongNote(music && !tm ? title : '', music && !tm ? artist : '');
    mbStats(music && !tm ? title : '', music && !tm ? artist : '');
    mbLyrics(music && !tm ? title : '', music && !tm ? artist : '');
    mbNoteBase = music ? (sp ? `Playing in ${sp.app || 'another app'}.${!sp.surf && spLead() ? ' The toolbar\'s controls are Spotify\'s while it plays.' : ''} Pick a song or a video to play one of yours here instead.`
      : tm ? `${(S.p2p || {}).host || 'Your friend'}'s music, playing along with you` : 'Songs in the same folder play one after another. Pick a video to watch it here.')
      : 'Pick a video or a song in the panel to play it on this screen.';
    setMbNote();
  }
  // Each frame while it's up, the music moves it the way it moves the scenes: the bass swells the light behind it and the treble
  // the other light (uAudio), each beat kicks the sleeve, lifts the bars and washes light up from the floor (uBeat), a ring leaves
  // the record on each of the last four beats (beatRings), and the record turns faster while the music is loud (uATime).
  const mbOrbs = [...mbEl.querySelectorAll('.mbOrb')], mbWaves = [...mbEl.querySelectorAll('.mbWaves i')], mbFlash = mbEl.querySelector('.mbFlash');
  const mbGlow = mbEl.querySelector('.mbGlow'), mbRings = mbEl.querySelector('.mbRings'), mbBarsEl = mbEl.querySelector('.mbBars');
  const mbLabel = mbEl.querySelector('.mbLabel'), stillMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let mbSpin = 0, mbAT = 0, mbT = 0, mbRestAt = 0;
  // The record and the sleeve each lean toward the pointer: aim is where the pointer is from its middle (-1..1 across the screen), tilt the lean so far
  const mbDisc = mbEl.querySelector('.mbDisc'), mbLean = [{ el: mbDisc, aim: [0, 0], tilt: [0, 0], deg: 7, cx: 0, cy: 0 }, { el: mbSleeve, aim: [0, 0], tilt: [0, 0], deg: 8, cx: 0, cy: 0 }];
  let mbBarsCw = 0, mbBarsCh = 0;
  const measureMbLean = () => {
    for (const m of mbLean) { const r = m.el.getBoundingClientRect(); m.cx = r.left + r.width / 2; m.cy = r.top + r.height / 2; }
    mbBarsCw = mbBarsEl.clientWidth || innerWidth;
    mbBarsCh = mbBarsEl.clientHeight || innerHeight * 0.24;
  };
  addEventListener('resize', () => { if (mbOn) measureMbLean(); }, { passive: true });
  addEventListener('mousemove', (e) => {
    if (!mbOn) return;
    const hw = innerWidth / 2 || 1, hh = innerHeight / 2 || 1;
    for (const m of mbLean) {
      if (!m.cx && !m.cy) measureMbLean();
      m.aim[0] = Math.max(-1, Math.min(1, (e.clientX - m.cx) / hw));
      m.aim[1] = Math.max(-1, Math.min(1, (e.clientY - m.cy) / hh));
    }
  }, { passive: true });
  const mbBarPrev = new Float32Array(32).fill(-1);
  let mbBarsGrad = null, mbBarsGradKey = '', mbBarsW = 0, mbBarsH = 0;
  function drawMbBars() {
    const w = Math.min(1280, Math.max(256, Math.round(mbBarsCw || innerWidth)));
    const h = Math.min(320, Math.max(64, Math.round(mbBarsCh || innerHeight * 0.24)));
    let dirty = w !== mbBarsW || h !== mbBarsH;
    if (dirty) { mbBarsW = mbBarsCv.width = w; mbBarsH = mbBarsCv.height = h; mbBarsGrad = null; }
    for (let i = 0; i < 32; i++) {
      const v = Math.round((0.02 + 0.98 * Math.min(1, (specNow[i * 2] + specNow[i * 2 + 1]) / 510)) * 500) / 500;
      if (v !== mbBarPrev[i]) { mbBarPrev[i] = v; dirty = true; }
    }
    const c0 = mbEl.style.getPropertyValue('--mbr2') || '#22c08a', c1 = mbEl.style.getPropertyValue('--mbr3') || '#b58cff';
    const gk = c0 + '|' + c1;
    if (gk !== mbBarsGradKey || !mbBarsGrad) {
      mbBarsGradKey = gk; dirty = true;
      mbBarsGrad = mbBarsCtx.createLinearGradient(0, h, 0, 0);
      mbBarsGrad.addColorStop(0, c0);
      mbBarsGrad.addColorStop(1, c1);
    }
    if (!dirty) return;
    mbBarsCtx.clearRect(0, 0, w, h);
    mbBarsCtx.fillStyle = mbBarsGrad;
    const gap = Math.max(2, Math.round(w / 420)), bw = Math.max(1, (w - gap * 63) / 64), step = bw + gap;
    for (let i = 0; i < 32; i++) {
      const bh = Math.max(2, mbBarPrev[i] * h), y = h - bh;
      mbBarsCtx.fillRect((31 - i) * step, y, bw, bh);
      mbBarsCtx.fillRect((32 + i) * step, y, bw, bh);
    }
  }
  let mbLastGx = '', mbLastGy = '';
  const mbPrev = { glowS: '', glowO: '', sleeveS: '', ringsO: '', barsO: '', orb0T: '', orb0O: '', orb1T: '', orb1O: '', flashO: '', spin: '' };
  let mbDrift = 0; const mbAt = ['', ''];
  const mbEqBars = [...mbEl.querySelectorAll('.mbEq i')], mbEqAt = ['', '', ''], MB_EQ = [[0, 8], [8, 24], [24, 48]];       // (the spectrum's 64 bands, low to high: which each bar follows)
  const thereAndBack = (t, secs) => { const p = (t / secs) % 2, x = p < 1 ? p : 2 - p; return x * x * (3 - 2 * x); };       // 0 → 1 → 0, eased (as CSS's ease-in-out alternate)
  function tickMediaBack() {
    if (!mbOn) return;
    const now = performance.now(), dt = Math.min(0.1, (now - (mbT || now)) / 1000); mbT = now;
    // the lights drift slowly about, there and back over 38 s and 46 s (here, not a CSS animation: that ran at the monitor's rate
    // whatever the frame cap), a whole pixel at a time: a few steps a second, where a fraction of one each frame had it all drawn
    // again for nothing.
    if (!stillMotion.matches) {
      mbDrift += dt;
      const vm = Math.max(innerWidth, innerHeight) / 100, a = thereAndBack(mbDrift, 38), b = thereAndBack(mbDrift, 46);
      const ta = `${Math.round(14 * a * vm)}px ${Math.round(10 * a * vm)}px`, tb = `${Math.round(-12 * b * vm)}px ${Math.round(-8 * b * vm)}px`;
      if (ta !== mbAt[0]) mbOrbs[0].style.translate = mbAt[0] = ta;
      if (tb !== mbAt[1]) mbOrbs[1].style.translate = mbAt[1] = tb;
    }
    if (!mbEl.classList.contains('music')) {
      if (mbEl.classList.contains('game')) {
        const m = mbLean[1];
        m.tilt[0] += (m.aim[0] - m.tilt[0]) * Math.min(1, dt * 5); m.tilt[1] += (m.aim[1] - m.tilt[1]) * Math.min(1, dt * 5);
        const tl = Math.hypot(m.tilt[0], m.tilt[1]), still = tl < 0.002 || stillMotion.matches;
        const rot = still ? '' : `${(-m.tilt[1] / tl).toFixed(3)} ${(m.tilt[0] / tl).toFixed(3)} 0 ${(Math.min(1, tl) * m.deg).toFixed(2)}deg`;
        if (m.el.style.rotate !== rot) m.el.style.rotate = rot;
      }
      return;
    }
    mbCtlTick();
    mbLyrTick();
    // Always-visible stage backdrop (64 spectrum bars on one canvas, reactive orbs, beat flash) sits outside .mbWorld so it stays live on Lyrics / Bio / Numbers too
    drawMbBars();
    const playing = mbEl.classList.contains('playing');
    const beat = beats[0] && playing ? Math.exp(-((Date.now() - beats[0]) / 1000) * 4) * Math.min(1, S.reactivity) : 0;
    const lo = Math.min(1.5, audio[0]), mid = Math.min(1.5, audio[1]), hi = Math.min(1.5, audio[2]);
    const barsO = (0.42 + 0.12 * beat).toFixed(3);
    if (barsO !== mbPrev.barsO) mbBarsEl.style.opacity = mbPrev.barsO = barsO;
    const orb0T = `scale(${(1 + lo * 0.1 + beat * 0.05).toFixed(3)})`, orb0O = (0.5 + lo * 0.18).toFixed(3);
    if (orb0T !== mbPrev.orb0T) mbOrbs[0].style.transform = mbPrev.orb0T = orb0T;
    if (orb0O !== mbPrev.orb0O) mbOrbs[0].style.opacity = mbPrev.orb0O = orb0O;
    const orb1T = `scale(${(1 + hi * 0.12).toFixed(3)})`, orb1O = (0.32 + hi * 0.2).toFixed(3);
    if (orb1T !== mbPrev.orb1T) mbOrbs[1].style.transform = mbPrev.orb1T = orb1T;
    if (orb1O !== mbPrev.orb1O) mbOrbs[1].style.opacity = mbPrev.orb1O = orb1O;
    const flashO = (beat * 0.18).toFixed(3);
    if (flashO !== mbPrev.flashO) mbFlash.style.opacity = mbPrev.flashO = flashO;
    if (mbScene !== 'song') return;       // off-screen song card (disc, sleeve, glow, rings, waves, EQ) rests while on Lyrics / Bio / Numbers
    // the equaliser beside "Now playing": the lows, the mids and the highs, a quarter of its height to all of it (each written only when it changes)
    const eqOn = playing && !stillMotion.matches;
    for (let k = 0; k < 3; k++) {
      let t = '';
      if (eqOn) { const [a, b] = MB_EQ[k]; let s = 0; for (let i = a; i < b; i++) s += specNow[i]; t = `scaleY(${(0.25 + 0.75 * Math.min(1, s / (b - a) / 200)).toFixed(2)})`; }
      if (t !== mbEqAt[k]) mbEqBars[k].style.transform = mbEqAt[k] = t;
    }
    // set on the elements that use them, as scale and opacity (diff-guarded so silent/paused frames don't dirty styles)
    const glowS = (1 + Math.min(0.12, lo * 0.08) * 0.6).toFixed(3), glowO = (0.72 + 0.28 * beat).toFixed(3);
    if (glowS !== mbPrev.glowS) mbGlow.style.scale = mbPrev.glowS = glowS;
    if (glowO !== mbPrev.glowO) mbGlow.style.opacity = mbPrev.glowO = glowO;
    const sleeveS = (1 + 0.018 * beat).toFixed(4);       // a small kick on each beat
    if (sleeveS !== mbPrev.sleeveS) mbSleeve.style.scale = mbPrev.sleeveS = sleeveS;
    const ringsO = (0.4 + 0.6 * Math.min(1, mid * 0.7)).toFixed(3);
    if (ringsO !== mbPrev.ringsO) mbRings.style.opacity = mbPrev.ringsO = ringsO;
    // the record and the sleeve lean a little toward the pointer (eased, so they follow rather than snap); the sleeve's sheen goes with it
    for (const { el, aim, tilt, deg } of mbLean) {
      tilt[0] += (aim[0] - tilt[0]) * Math.min(1, dt * 5); tilt[1] += (aim[1] - tilt[1]) * Math.min(1, dt * 5);
      const tl = Math.hypot(tilt[0], tilt[1]), still = tl < 0.002 || stillMotion.matches;
      const rot = still ? '' : `${(-tilt[1] / tl).toFixed(3)} ${(tilt[0] / tl).toFixed(3)} 0 ${(Math.min(1, tl) * deg).toFixed(2)}deg`;
      if (el.style.rotate !== rot) el.style.rotate = rot;
      if (el === mbSleeve) {
        const gx = still ? '0' : tilt[0].toFixed(3), gy = still ? '0' : tilt[1].toFixed(3);
        if (gx !== mbLastGx) { mbLastGx = gx; el.style.setProperty('--gx', gx); }
        if (gy !== mbLastGy) { mbLastGy = gy; el.style.setProperty('--gy', gy); }
      }
    }
    for (let i = 0; i < 4; i++) {
      const a = ages[i], w = mbWaves[i].style;
      if (a > 3) { if (w.opacity !== '0') w.opacity = '0'; continue; }
      w.transform = `scale(${(1 + a * 0.75).toFixed(3)})`; w.opacity = (Math.exp(-a * 1.3) * 0.4 * Math.min(1, S.reactivity)).toFixed(3);
    }
    // the turn: 33⅓ at rest, gaining a little with every bit the audio clock runs ahead (it only runs while the music is loud)
    const dA = aTime - mbAT; mbAT = aTime;
    if (playing && !stillMotion.matches) {
      mbSpin = (mbSpin + dt * 200 + Math.max(0, Math.min(1, dA)) * 140) % 360;
      const sp = `rotate(${mbSpin.toFixed(1)}deg)`;
      if (sp !== mbPrev.spin) mbLabel.style.transform = mbPrev.spin = sp;
    }
  }
  window.appUI = { closePanel, toTable: (g) => { g = ['roulette', 'poker', 'sketch', 'pachinko', 'crane', 'pusher', 'stacker', 'scratch', 'derby', 'mines', 'pulse'].includes(g) ? g : 'blackjack'; P(S.mode === 'mix' ? { perDisplay: { [me.key]: g } } : { scene: g }); window.appUI.setTab('scenes'); }, tab: () => tab, openTab: (t, page) => { if (t === 'settings') return openSettings(); showPanel(true); setTab(t, false, page); }, setTab: (t) => { if (t === 'settings') return openSettings(); if (panel.classList.contains('open')) setTab(t); else { tab = t; if (!SIDE_TABS.includes(t)) screenTab = t; pickScreen(t); tellTab(); syncUI(); } }, open: () => panel.classList.contains('open'), key: me.key };       // (a closed panel stays closed)       // (broadcast.js: its tab comes and goes)
  panel.addEventListener('mouseenter', () => { overPanel = true; clearTimeout(hideTimer); });
  panel.addEventListener('mouseleave', () => { overPanel = false; armHide(); });
  document.addEventListener('mouseleave', () => { if (isDashBarMode() && panel.classList.contains('show')) { overPanel = false; armHide(350); } });
  let lastMove = [0, 0];
  addEventListener('mousemove', (e) => {
    if (e.target === vidEl || e.target === mirEl || (gpuEl && e.target === gpuEl) || surfBar.contains(e.target) || e.target === surfEdge) return;
    if (document.body.classList.contains('surfing') && winBar.contains(e.target)) return;       // (windowed: the window's buttons over Surf's bar are part of it)       // over a friend's web page the mouse is theirs to follow, not a call for the panel; nor is the browser's own bar
    if (Math.abs(e.screenX - lastMove[0]) + Math.abs(e.screenY - lastMove[1]) < 4) return;   // ignore jitter
    wpMouseTarget[0] = (e.clientX / Math.max(1, innerWidth) - 0.5) * 2;
    wpMouseTarget[1] = (e.clientY / Math.max(1, innerHeight) - 0.5) * -2;
    lastMove = [e.screenX, e.screenY];
    if (isDashBarMode()) {
      wakePointer();
      const nearBottom = !e.buttons && e.clientY >= innerHeight - 36 && !e.target.closest?.('.bjBar');
      if (nearBottom) showPanel();
      else if (panel.classList.contains('show') && !overPanel && e.clientY < innerHeight - 120) armHide();
    } else {
      showPanel();
    }
    noteGameActive();
  });
  // (the mixer belongs to the panel, though it is drawn apart from it)
  addEventListener('mousedown', (e) => {
    // The artwork cropper is rendered outside #panel so it can cover the whole window.
    if ($('#shaderQuick')?.classList.contains('open') && !$('#shaderQuick').contains(e.target) && !e.target.closest?.('#sbShaders')) {
      shaderQuickClose();
      return;
    }
    if ($('#shaderQuick')?.contains(e.target)) return;
    if (e.target.closest('#dashboard, #dashHome, #jumpDialog, #meCrop, #playGame')) return;
    if (e.target === vidEl || e.target === mirEl || (gpuEl && e.target === gpuEl) || surfBar.contains(e.target)) return;
    if ($('#bcView').contains(e.target)) { panel.classList.remove('open'); return; }       // the Broadcast scene's tiles and bar: a click is for them (it only puts the panel's page away)
    if ($('#wpStudio').contains(e.target)) { if (panel.classList.contains('open')) panel.classList.remove('open'); return; }       // Wallpaper Maker studio overlay handles its own clicks
    if (e.target.closest('#mediaBack a, #mediaBack button, #mediaBack .mbTrack, #mediaBack .mbLyrView')) return;       // the Media screen's links, arrows (mbPan), another app's song's controls (mbCtlSync) and the lyrics (a click plays from that line: mbLyrics)
    const demoG = curGame();
    if (demoG && isDemoGame(demoG) && !panel.classList.contains('open') && !panel.contains(e.target) && !confirmEl.contains(e.target) && !$('#mixer').contains(e.target) && !$('#subMenu').contains(e.target)) {
      const box = curGameBox(demoG);
      if (box && e.clientX >= box.l && e.clientX <= box.l + box.w && e.clientY >= box.t && e.clientY <= box.t + box.h) {
        wakeGame(demoG);
        return;
      }
    }
    noteGameActive();
    if (e.target.closest('#bjTable .bjFelt, #bjTable .bjBar, #rlTable .rlFelt, #rlTable .bjBar, #pkTable .pkFelt, #pkTable .bjBar, #skTable .skFelt, #skTable .bjBar, #paTable .paCab, #paTable .bjBar, #crTable .crCab, #crTable .bjBar')) return;       // a game's table and its buttons (the room around it still brings the panel)
    if (!panel.contains(e.target) && !confirmEl.contains(e.target) && !$('#mixer').contains(e.target) && !$('#subMenu').contains(e.target)) { if (panel.classList.contains('open')) { panel.classList.remove('open'); } else if (isDashBarMode()) { if (panel.classList.contains('show')) hidePanel(true); } else showPanel(); } });

  const fill = (el) => { const p = ((el.value - el.min) / (el.max - el.min)) * 100 + '%'; if (el._fill !== p) { el._fill = p; el.style.setProperty('--fill', p); } };
  const maker = mountMusicMaker(api, fill);
  window.driftLoadLoop = (data, playNow = true) => {
    openTab('scenes');
    scView('sound');
    maker.open(true);
    return maker.load(data, playNow);
  };
  const setVal = (el, v) => { if (document.activeElement !== el || el.tagName !== 'INPUT') { el.value = v; } if (el.type === 'range') fill(el); };
  // a nature sound's tile (Scenes → Sound): lit while it plays, with its level
  const syncNat = (x) => { const t = x.closest('.nat'); if (!t) return; const v = +x.value; t.classList.toggle('on', v > 0); t.querySelector('output').textContent = v > 0 ? Math.round(v * 100) + '%' : 'Off'; t.querySelector('.natIcon').setAttribute('aria-pressed', String(v > 0)); };
  const base = (p) => p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
  let plKey = '';

  // The underline in the tabs' pill slides along to the one on screen. It goes straight there (no slide) the first time, after
  // the pill wasn't laid out, and when the pill itself changes size (Share comes or goes, a badge)
  let inkAt = null;
  function placeInk(still) {
    if (S.dashboard || !panel.classList.contains('show')) return;
    const ink = $('.tabInk'), b = $('.tabGroup button.showing');
    if (!b || !b.offsetWidth) { ink.style.opacity = '0'; inkAt = null; return; }
    const r = document.createRange(); r.selectNodeContents(b);       // the icon and the name (not the padding): the line is as wide as them
    const bb = b.getBoundingClientRect(), cb = r.getBoundingClientRect(), w = Math.round(cb.width) || 14;
    const x = Math.round(b.offsetLeft + (cb.left - bb.left) + (cb.width - w) / 2), at = x + ':' + w;
    ink.style.opacity = '1';
    if (at === inkAt) return;
    const put = () => { ink.style.transform = `translateX(${x}px)`; ink.style.width = w + 'px'; };
    if (still || inkAt === null) { ink.classList.add('still'); put(); void ink.offsetWidth; ink.classList.remove('still'); }
    else put();
    inkAt = at;
  }
  new ResizeObserver(() => placeInk(true)).observe($('.tabGroup'));
  let panelDirty = false, panelInited = false, themeWas = '';
  function syncUI(navigating = false) {
    syncHolidays(S.holidayTheme);
    $('#dashHome').hidden = !S.dashboard;
    if (!homeBtn.classList.toggle('videoPlaying', videoOn() && !S.video.paused)) clearHomeReveal();
    panel.classList.toggle('dashboardMode', !!S.dashboard);
    syncDashBody();
    if (!S.dashboard) closeDrawer();
    syncContentPal();
    setAccent();
    const cur = sceneFor(S);
    syncWallpaperImg();
    const pack = S.iconPack || 'fluent';
    if (document.body.dataset.iconPack !== pack) document.body.dataset.iconPack = pack;
    if (window.DriftSysShaders) window.DriftSysShaders.apply(S.sysShader || 'off', S.sysShaderStrength ?? 1, S.sysShaderScope || 'all', S.sysShaderOpts || {});
    const sbTheme = S.surfTheme || 'glass';       // System-wide interface style (Settings → Appearance → Interface style, also drift://settings)
    if (sbTheme !== themeWas) {
      themeWas = sbTheme;
      for (const c of [...$('#surfBar').classList]) if (c.startsWith('t-') && c !== 't-' + sbTheme) $('#surfBar').classList.remove(c);
      $('#surfBar').classList.add('t-' + sbTheme);
      for (const c of [...document.body.classList]) if (c.startsWith('theme-') && c !== 'theme-' + sbTheme) document.body.classList.remove(c);
      document.body.classList.add('theme-' + sbTheme);
    }
    if (S.hubHeld && JSON.stringify(S.hubHeld.map((d) => d.id)) !== JSON.stringify(heldList.map((d) => d.id))) drawHeld(S.hubHeld);       // (a window that opened while one waits)
    $('#scrubPreview').checked = S.video.scrubPreview !== false;
    const vidUp = videoOn();
    document.body.classList.toggle('hasvideo', vidUp);
    panel.classList.toggle('hasvideo', vidUp); panel.classList.toggle('surf', ctx() === 'surf');
    const c = ctx(), sp = S.spotify || { status: 'unsupported', title: '' }, spOn = c === 'spotify';
    const sc = SCENES.find((x) => x.id === cur);
    syncMediaBack();
    if (window.WallpaperStudio) window.WallpaperStudio.sync(S, cur === 'wallpaper' && !mbOn && !webUp && !bcOn);
    syncGames();
    syncWatchParty();
    syncPausedTitle(cur);
    const tm = theirMusic(), tmName = tm ? (tm.src === 'files' ? tm.title || 'Music' : presetName(tm.preset)) : '';
    const playing = c === 'scene' ? !S.frozen : c === 'video' ? videoOn() && !S.video.paused : c === 'surf' ? false : spOn ? sp.status === 'playing' : musicPlaying();
    const nowName = c === 'scene' ? (cur === 'video' ? 'My Video' : sc ? sc.name : '')
      : c === 'video' ? (S.videoName ? S.videoName.replace(/\.[^.]+$/, '') : 'No video chosen')
      : c === 'surf' ? ((S.web || {}).has ? (S.web.title || S.web.url || 'New tab') : 'No page open')
      : spOn ? (sp.title || 'Spotify (paused)') : tm ? `${tmName} · from ${S.p2p.host || 'your friend'}` : filesOn() ? (S.nowPlaying.title || 'Music') : 'No music chosen';
    syncWinBar({ cur, c, nowName, playing, tm, tmName });
    if (S.dashboard) {
      const idleMedia = c === 'video' && !videoOn() || c === 'music' && !musicOn();
      const source = { scene: 'Scene', video: 'Video', music: 'Music', surf: 'Surf', spotify: 'Spotify' }[c];
      const label = bcHere() ? 'Watch live' : idleMedia ? 'Media' : c === 'surf' || playing ? source : source + ' · Paused';
      const title = bcHere() ? 'Shared screens' : nowName;
      const now = $('#dashNow');
      if (now.firstElementChild.textContent !== label) now.firstElementChild.textContent = label;
      if (now.lastElementChild.textContent !== title) now.lastElementChild.textContent = now.title = title;
    }
    syncMediaFullUI();
    if (!panelInited || panel.classList.contains('show') || navigating) syncPanelUI(navigating === true && panelInited && !panelDirty);
    else panelDirty = true;
  }
  let sceneTilesKey = '';
  function syncSceneTiles(cur) {
    // The picker stays mounted across tabs. Media, Surf and volume updates don't change its buttons.
    const key = JSON.stringify([cur, S.locked, S.cycleSkip, S.autoCycle > 0, !!S.tempUnlockScenes, S.achievementScenes]);
    if (key === sceneTilesKey) return;
    sceneTilesKey = key;
    $$('#tiles .tile').forEach((x) => setPressed(x, x.dataset.id === cur));
    { const g = groupOf(cur); $$('#scCats button').forEach((x) => { x.classList.toggle('playing', x.dataset.g === g); x.title = x.classList.contains('playing') ? 'The scene that\'s on is in here' : ''; }); }
    const skip = S.cycleSkip || [];                  // ticks for which scenes the automatic changes may pick
    $('#tiles').classList.toggle('rotating', S.autoCycle > 0);
    $('#cycleShuffle').disabled = !(S.autoCycle > 0);       // (shuffle only means something while the scenes change by themselves)
    $$('#tiles .tile[data-id]').forEach((x) => {
      const id = x.dataset.id, on = !skip.includes(id), lk = isLocked(id), ach = isAchScene(id);
      x.classList.toggle('skip', !on);
      x.classList.toggle('locked', lk);
      x.classList.toggle('secret', ach);
      x.title = lk ? (ach ? (S.tempUnlockScenes ? 'Locked: click to pay 1 scene token to unlock for this session' : 'Locked: unlock every achievement to earn this scene') : 'Locked: unlock it with a scene token at Scene Slots') : '';
      if (ach) {
        const label = x.querySelector('span');
        if (label) label.textContent = lk ? '????' : (SCENES.find((s) => s.id === id)?.name || '');
      }
      const r = x.nextElementSibling;
      if (r?.matches('.rot')) r.setAttribute('aria-checked', String(on));
    });
    const open = CYCLED.filter((s) => !isLocked(s.id)), ticked = open.filter((s) => !skip.includes(s.id)).length;       // (the rotation goes through the open ones only)
    $('#rotNote').textContent = S.autoCycle > 0 ? (ticked < 2 ? 'Tick at least two scenes to rotate between.' : `Rotating through ${ticked} of ${open.length} scenes. Untick a scene to leave it out. Games and locked scenes are never picked.`) : '';
  }
  function syncPanelUI(navigating = false) {
    panelDirty = false; panelInited = true;
    panel.classList.toggle('dashboardMode', !!S.dashboard);
    $('#scCats').ariaOrientation = S.dashboard ? 'vertical' : 'horizontal';
    $('#dashboardMode').checked = !!S.dashboard;
    const cur = sceneFor(S);
    $('#cycleSecs').value = String(S.cycleSecs); $('#cycleSecs').disabled = S.palette !== 'cycle';
    $('#overlay').value = S.overlay; $('#algoInfo').checked = !!S.algoInfo;
    $$('.tabs button').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
    syncSideButtons();
    $$('#content section').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
    panel.classList.toggle('notab', tab === 'surf');
    if (!navigating) syncPreferences(cur);
    const sp = S.spotify || { status: 'unsupported', title: '' }, spOn = ctx() === 'spotify';
    const sc = SCENES.find((x) => x.id === cur);
    if (!navigating || tab === 'media') { renderFolders(); markPlaying(); }
    syncPlaybackControls(cur, sc, sp, spOn);
  }
  // Pure navigation doesn't change the scene, settings, or playback preferences.
  function syncPreferences(cur) {
    syncSceneTiles(cur);
    $$('.sw').forEach((x) => setPressed(x, x.dataset.id === S.palette));
    const cc = customNow();
    $('.sw.cus').style.background = `linear-gradient(90deg,${cc.join(',')})`;
    $('.sw.art').style.background = contentHex ? `linear-gradient(90deg,${contentHex.join(',')})` : '';       // (style.css's rainbow until a cover has been read)
    $('#customRow').classList.toggle('on', S.palette === 'custom');
    $$('#customRow input').forEach((el) => { if (document.activeElement !== el) el.value = cc[+el.dataset.i]; });
    $$('#mode button').forEach((x) => setPressed(x, x.dataset.v === S.mode));
    const onWin = !!S.windowed;
    const multi = onWin ? (S.screens || 1) > 1 : liveDisplays().filter((d) => !S.displaysOff.includes(d.index)).length > 1;
    const unit = onWin ? 'window' : 'monitor', units = onWin ? 'windows' : 'monitors';
    if ($('#modeTitle')) $('#modeTitle').textContent = onWin ? 'Across windows' : 'Across monitors';
    $('#modeHint').textContent = S.mode === 'span' ? `Spanned across ${units}` : S.mode === 'mirror' ? `Mirrored on each ${unit}` : `Mix: picking for this ${unit}`;
    $('#modeHint').style.display = multi ? '' : 'none';
    $('#modeNote').textContent = !multi ? `Only one ${unit} is open, so this changes nothing yet.`
      : S.mode === 'span' ? `Scenes and videos stretch as one picture across all ${units}.`
      : S.mode === 'mirror' ? `Each ${unit} shows the whole scene or video, and a page open in Surf.`
      : `Each ${unit} plays its own scene or video: open the panel on any ${unit} and pick one there.`;
    const ambOn = !S.music.ambientOff && S.music.source !== 'off';       // the ambient choice (it waits while your music plays)
    $$('.preset').forEach((x) => { const on = x.dataset.id === (ambOn ? S.music.preset : 'off'); x.classList.toggle('active', on); x.setAttribute('aria-checked', String(on)); });
    $('#presets').classList.toggle('waiting', S.music.source === 'files' || !!theirMusic());
    maker.sync(S, !!theirMusic());
    const ambFiles = Array.isArray(S.music.ambientFiles) && S.music.ambientFiles.length ? S.music.ambientFiles : (S.music.ambientFile ? [S.music.ambientFile] : []);
    const ambIdx = ambFiles.length ? Math.max(0, Math.min(ambFiles.length - 1, S.music.ambientIndex | 0)) : 0;
    const ambFile = ambFiles[ambIdx] || '', ambTitle = ambFileTitle(ambFile);
    if ($('#ambNow')) {
      const nowEl = $('#ambNow'), txtEl = $('#ambNowText');
      if (!ambOn) {
        nowEl.hidden = true;
      } else {
        const label = S.music.preset === 'custom' ? (ambTitle || 'Your File') : presetName(S.music.preset);
        const paused = !S.music.playing || S.music.source === 'files' || !!theirMusic();
        const rotTag = S.music.autoRotate === 'end' ? ' · Rotate at end' : (S.music.autoRotate > 0 ? ` · ${S.music.autoRotate}m` : '');
        txtEl.textContent = label + rotTag;
        nowEl.classList.toggle('paused', paused);
        nowEl.hidden = false;
      }
    }
    if ($('#ambCustomName')) $('#ambCustomName').textContent = ambFiles.length > 1 ? `${ambTitle} (+${ambFiles.length - 1})` : (ambTitle || 'Choose or drop audio…');
    if ($('#ambFileBar')) {
      $('#ambFileBar').hidden = !ambFiles.length;
      if (ambFiles.length) {
        if ($('#ambFilePath')) { $('#ambFilePath').textContent = ambTitle; $('#ambFilePath').title = ambFile; }
        const multiFiles = ambFiles.length > 1;
        if ($('#ambFileCount')) { $('#ambFileCount').hidden = !multiFiles; $('#ambFileCount').textContent = `${ambIdx + 1} / ${ambFiles.length}`; }
        if ($('#ambTransport')) $('#ambTransport').hidden = !multiFiles;
        if ($('#ambFilePrev')) $('#ambFilePrev').hidden = !multiFiles;
        if ($('#ambFileNext')) $('#ambFileNext').hidden = !multiFiles;
        if ($('#ambFileShuffle')) { $('#ambFileShuffle').hidden = !multiFiles; $('#ambFileShuffle').setAttribute('aria-pressed', String(!!S.music.ambientShuffle)); }
        const xf = isFinite(+S.music.ambientCrossfade) ? +S.music.ambientCrossfade : 4;
        if ($('#ambFileXfade')) { $('#ambFileXfade').setAttribute('aria-pressed', String(xf > 0)); $('#ambFileXfade').textContent = xf > 0 ? `Crossfade ${xf}s` : 'Crossfade off'; }
        const listEl = $('#ambFileList');
        if (listEl) {
          listEl.hidden = !multiFiles;
          if (multiFiles) {
            const key = ambIdx + '|' + ambFiles.join('\n');
            if (listEl.dataset.key !== key) {
              listEl.dataset.key = key;
              listEl.innerHTML = ambFiles.map((fp, i) => `<div class="ambTrackRow${i === ambIdx ? ' active' : ''}" data-idx="${i}"><span class="ambTrackMain"><span class="ambTrackNum">${i === ambIdx ? '♪' : i + 1}</span><span class="ambTrackName" title="${esc(fp)}">${esc(ambFileTitle(fp))}</span></span><button type="button" class="ambTrackDel" data-del="${i}" title="Remove from queue" aria-label="Remove">×</button></div>`).join('');
            }
          }
        }
        if ($('#ambFileHint')) $('#ambFileHint').hidden = multiFiles;
      }
    }
    syncLoopLibUI();
    syncMonitorsUI();
    syncMoodUI();
    for (const k of ['speed', 'brightness', 'reactivity']) setVal($('#' + k), S[k]);
    setVal($('#volume'), S.music.volume);
    const natVol = isFinite(+S.music.natureVolume) ? +S.music.natureVolume : 1;
    if ($('#natureVolume')) { setVal($('#natureVolume'), natVol); $('#o-natureVolume').textContent = Math.round(natVol * 100) + '%'; }
    $$('[data-nature]').forEach((x) => { setVal(x, S.music.nature[x.dataset.nature]); syncNat(x); });
    $('#o-speed').textContent = S.speed.toFixed(2) + '×';
    $('#o-brightness').textContent = Math.round(S.brightness * 100) + '%';
    $('#o-reactivity').textContent = S.reactivity < 0.01 ? 'Off' : Math.round(S.reactivity * 100) + '%';
    $('#o-volume').textContent = Math.round(S.music.volume * 100) + '%';
    if ($('#ambientYield')) {
      const ym = S.ambientYield || (S.ambientYields === false ? 'off' : 'pause');
      for (const b of $$('#ambientYield button')) { const on = b.dataset.v === ym; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); }
    }
    if ($('#ambRotate')) {
      const rv = S.music.autoRotate === 'end' ? 'end' : String(S.music.autoRotate || 0);
      $('#ambRotate').value = rv;
      if ($('#ambRotateBox')) $('#ambRotateBox').classList.toggle('is-on', rv !== '0');
    }
    syncAmbFadeUI();
    setVal($('#catCount'), catCount()); $('#o-catCount').textContent = catCount();
    $('#catCountRow').hidden = !S.catsUnlocked;
    $('#catName').textContent = S.catsUnlocked ? 'Summon the cats' : 'Summon the cat';
    {
      const btn = $('#tempUnlockScenes'), note = $('#tempUnlockNote');
      if (btn) {
        const on = !!S.tempUnlockScenes, allOpen = !on && !(S.locked || []).length;
        btn.disabled = allOpen;
        btn.textContent = on ? 'Restore locks' : allOpen ? 'All unlocked' : 'Unlock all';
        btn.classList.toggle('ghost', on || allOpen);
        if (note) note.textContent = on ? 'All scenes are temporarily unlocked for this session. Locks return when Drift restarts.'
          : allOpen ? 'Every scene is already unlocked.'
          : 'Temporarily try every locked scene until Drift restarts.';
      }
    }
    for (const k of ['autoCycle', 'quality', 'fps']) $('#' + k).value = String(S[k]);
    const sbTheme = S.surfTheme || 'glass';
    $('#surfTheme').value = sbTheme;
    for (const b of $$('#iconPacks button')) setPressed(b, b.dataset.iconPack === document.body.dataset.iconPack, 'active');
    for (const b of $$('#dashStyles button')) setPressed(b, b.dataset.theme === sbTheme, 'active');
    if (window.DriftSysShaders) syncSysShadersUI();
    for (const k of ['cycleShuffle', 'clock', 'breathing', 'cat', 'keepAwake', 'onTop', 'hoverFocus', 'autoUpdate']) $('#' + k).checked = !!S[k];
    {       // the clock's and the breathing guide's Customise options
      const c = S.clockOpts || {}, b = S.breathOpts || {}, ph = b.rhythm === 'custom' && Array.isArray(b.custom) ? b.custom : BREATH[b.rhythm] || BREATH.relax;
      $('#ckHours').value = c.hours || 'auto'; $('#ckPlace').value = c.place || 'top'; $('#ckSize').value = c.size || 'm';
      $('#ckDate').checked = c.date !== false; $('#ckSecs').checked = !!c.secs;
      $('#brRhythm').value = b.rhythm || 'relax'; $('#brMins').value = String(b.mins || 0); $('#brSize').value = b.size || 'm';
      $('#brTones').checked = !!b.tones; $('#brWords').checked = b.words !== false;
      $('#brCustomRow').hidden = b.rhythm !== 'custom';
      $$('[data-br]').forEach((x, i) => { if (document.activeElement !== x) x.value = String((b.custom || [4, 2, 6, 2])[i]); });
      $('#brNote').textContent = ['in', 'hold', 'out', 'rest'].map((w, i) => (ph[i] ? `${ph[i]} ${w}` : '')).filter(Boolean).join(' · ') + ` · ${ph.reduce((x, y) => x + y, 0)} seconds a breath`;
    }
    $('#hsCard').hidden = !S.hosting;       // the hub's Surf stream: its host's to set
    if (S.hubSurf) { $('#hsNoDl').checked = !!S.hubSurf.noDownloads; $('#hsSpecs').checked = !!S.hubSurf.showSpecs; $('#hsBrowsing').checked = !!S.hubSurf.showBrowsing; if (document.activeElement !== $('#hsLan')) $('#hsLan').value = S.hubSurf.allowLan || ''; }
    syncUpdate();
    $('#shuffle').checked = !!S.music.shuffle;
    if (!(S.sleepAt > Date.now())) $('#sleep').value = '0';
    const sp = S.spotify || { status: 'unsupported', title: '' };
    const tm0 = theirMusic();
    const extName = sp.status === 'playing' ? 'Spotify' : ((S.appNow && !S.appNow.surf && S.appNow.app) || 'another app');
    $('#ambNote').textContent = tm0 ? `Waiting while you listen to ${(S.p2p || {}).host || 'your friend'}'s music` : S.music.source === 'files' ? 'Waiting while your music plays — it comes back when you stop it'
      : ambOn && S.music.playing && S.extMedia ? (S.ambientYields !== false ? `Paused while ${extName} plays — it comes back when you pause it` : `${extName} is playing too. Turn on "Pause for other media" or choose Off to hear only ${extName}.`) : '';
    $('#stopMusic').style.display = S.music.source === 'files' ? '' : 'none';
    $('#videoFit').value = S.video.fit; $('#videoAuto').checked = S.video.autoplay !== false;
    $('#stopVideo').style.display = cur === 'video' ? '' : 'none';
    const va = S.videoAudio || {}, vi = S.videoInfo || {}, pp = S.p2p || {}, guest = pp.role === 'guest';
    $('.vmain').classList.toggle('welcome', !S.video.folders?.length && cur !== 'video' && !filesOn() && !guest);
    syncSubUI(); syncShareUI(); syncConvertUI();
    const from = guest ? ` (shared by ${pp.host || 'a friend'})` : '';
    $('#vnote').textContent = !videoOn() ? (guest ? `${pp.host || 'Your friend'} isn't playing a video right now.`
      : filesOn() && S.nowPlaying.failed ? 'Couldn’t play this music. Check the files or choose another song.'
      : filesOn() && S.nowPlaying.title ? `Music: ${S.nowPlaying.title}${S.music.playing ? '' : ' (paused)'} — the scene and its visualizer play along. Songs in the same folder play one after another.`
      : 'Pick a video or a song to play it. Videos fill your monitors; music plays over the scene.' + (S.video.autoplay !== false ? ' Files in the same folder play one after another.' : ' Video autoplay is off, so each video stops when it ends.'))
      : useX() ? `Now playing: ${S.videoName}${from} — ${pp.viaHost ? `${pp.host}'s PC is sending a ${pp.quality === 'original' ? 'converted' : pp.quality + 'p'} copy.`
        : vi.hdr && !vi.force ? 'this HDR video is being converted to SDR for this screen.' : vi.hdr ? 'it is being converted (HDR to SDR) so it can play here.' : 'the built-in player can\'t play this format, so it is being converted live.'}`
      : va.ffmpeg === false && !guest ? `Now playing: ${S.videoName} — this copy of Drift is missing ffmpeg.exe, so Dolby / DTS sound and HDR video can't be converted and subtitles stored inside a video can't be read. Put ffmpeg.exe in Drift's "resources" folder and restart.`
      : va.mode === 'transcode' && va.ffmpeg !== false ? `Now playing: ${S.videoName}${from} — its ${va.codec.toUpperCase().replace('EAC3', 'Dolby Digital Plus (E-AC-3)').replace(/^AC3$/, 'Dolby Digital (AC-3)')} sound is being converted live so you can hear it.`
      : va.mode === 'none' ? `Now playing: ${S.videoName}${from} — this file has no audio track.` : `Now playing: ${S.videoName}${from}${pp.own ? ' — playing your own copy of this file.' : ''}`;
  }
  function syncPlaybackControls(cur, sc, sp, spOn) {
    $('#qvol').disabled = volIsSpotify() && !sp.volMode; $('#qvol').style.opacity = $('#qvol').disabled ? 0.35 : 1;
    syncMixer();
    setVal($('#qvol'), volNow());
    $('#qvol').title = $('#qvol').ariaLabel = volIsSurf() ? 'Surf volume (every web page)' : volIsGame() ? 'Game sounds volume' : volIsVideo() ? 'Media volume (videos and your music)' : !volIsSpotify() ? 'Ambient volume (music and nature sounds)' : sp.volMode === 'app' ? 'Spotify volume' : sp.volMode === 'system' ? 'PC volume (Spotify is not playing yet)' : 'Spotify volume is not available';
    const c = ctx();
    $('#ctxTag').textContent = { scene: 'Scene', video: 'Video', music: 'Music', surf: 'Surf', spotify: 'Spotify' }[c];
    const onScreen = S.bcView && S.bcView.key === me.key ? 'broadcast' : c === 'surf' ? 'surf' : mbOn ? 'media' : c === 'scene' && cur !== 'video' ? 'scenes' : 'media';
    for (const b of $$('.tabGroup button')) setPressed(b, b.dataset.tab === onScreen, 'showing');
    if (S.dashboard) {
      const title = { scenes: 'Scenes', media: 'Media', hub: 'Rooms & chat', broadcast: 'Screen sharing' }[tab] || '';
      if ($('#dashHeader h1').textContent !== title) {
        $('#dashHeader h1').textContent = title;
        const glyph = $('.tabs button[data-tab="' + tab + '"] .tabIco');
        $('#dashGlyph').replaceChildren(...(glyph ? [glyph.cloneNode(true)] : []));
      }
    }
    placeInk();
    $('#play').style.display = c === 'surf' ? 'none' : '';
    // Eject: put away your own video or music and go back to Media's "Nothing playing" screen (not a friend's shared video or
    // music: that's theirs, and stopping their video would leave their session)
    const ej = c === 'video' ? (videoOn() && (S.p2p || {}).role !== 'guest' ? 'video' : '') : c === 'music' && filesOn() && !theirMusic() ? 'music' : '';
    $('#eject').style.display = ej ? '' : 'none'; $('#eject').dataset.what = ej;
    $('#eject').title = $('#eject').ariaLabel = ej === 'video' ? 'Eject: close the video' : 'Eject: stop the music';
    const prevLabel = c === 'surf' ? 'Back' : 'Previous', nextLabel = c === 'surf' ? 'Forward' : 'Next';
    const transport = $('.quick .transport');
    const group = c === 'surf' ? 'Page navigation' : 'Playback';
    if (transport.ariaLabel !== group) {
      transport.ariaLabel = group;
      $('#prevTrack').innerHTML = window.driftIcons.svg(c === 'surf' ? 'left' : 'prev');
      $('#nextTrack').innerHTML = window.driftIcons.svg(c === 'surf' ? 'right' : 'next');
    }
    $('#prevTrack').title = prevLabel + keyHint('prev'); $('#prevTrack').setAttribute('aria-label', prevLabel);
    $('#nextTrack').title = nextLabel + keyHint('next'); $('#nextTrack').setAttribute('aria-label', nextLabel);       // (the keys as set in Settings → Shortcuts)
    const noStep = c === 'scene' && cur === 'video';       // on Scenes with a video on screen: no scene playing to step from
    const wb = S.web || {};       // (on Surf: Back and Forward, when the page has somewhere to go)
    $('#prevTrack').disabled = noStep || (c === 'surf' && !wb.back); $('#nextTrack').disabled = noStep || (c === 'surf' && !wb.fwd);
    const tm = theirMusic(), tmName = tm ? (tm.src === 'files' ? tm.title || 'Music' : presetName(tm.preset)) : '';
    const playing = c === 'scene' ? !S.frozen : c === 'video' ? videoOn() && !S.video.paused : c === 'surf' ? false : spOn ? sp.status === 'playing' : musicPlaying();
    $('#play').classList.toggle('playing', !!playing);
    // what the controls are on: no longer written on the bar (it's on screen), but in Play's tooltip (and data-now, for the tests)
    const nowName = c === 'scene' ? (cur === 'video' ? 'My Video' : sc ? sc.name : '')
      : c === 'video' ? (S.videoName ? S.videoName.replace(/\.[^.]+$/, '') : 'No video chosen')
      : c === 'surf' ? ((S.web || {}).has ? (S.web.title || S.web.url || 'New tab') : 'No page open')
      : spOn ? (sp.title || 'Spotify (paused)') : tm ? `${tmName} · from ${S.p2p.host || 'your friend'}` : filesOn() ? (S.nowPlaying.title || 'Music') : 'No music chosen';
    const playLabel = playing ? 'Pause' : 'Play';
    $('#play').dataset.now = nowName; $('#play').title = playLabel + (nowName ? `: ${nowName}` : '') + keyHint('play');
    $('#play').setAttribute('aria-label', playLabel);
    const pp2 = S.p2p || {}, mine = S.music.source === 'files' || S.music.source === 'generative';
    const sharedVideo = S.videoName && (pp2.role === 'host' ? pp2.peers.length : pp2.status === 'connected');
    $('#mShare').textContent = sharedVideo
      ? [S.videoName, pp2.role === 'host' ? 'Sharing with ' + pp2.peers.length : 'Shared by ' + pp2.host, $('#watchSync').textContent].join('  ·  ')
      : tm ? `You are listening to ${pp2.host || 'your friend'}'s music${tm.on ? '' : ' (paused)'}: ${tmName}. Your own music waits until you leave${pp2.ctrl ? '. Play, pause and skip work on theirs' : `. Only ${pp2.host || 'your friend'} can change it`}.`
      : pp2.role === 'host' ? (spOn ? 'Spotify can\'t be sent to friends. Ambient sound and music from your library can.' : mine ? `Friends${(pp2.peers || []).length ? '' : ' who join'} hear your ${S.music.source === 'files' ? 'music' : 'ambient sound'} with you.` : '') : S.mediaSolo || '';       // (mediaSolo: why what you play isn't on the hub's stream: main.js mediaRefused)
  }

  // ---------- a web page on this screen (watching a web page together): main's web.js loads and steers it ----------
  const webEls = new Map(), surfBar = $('#surfBar'), surfEdge = $('#surfEdge');       // one <webview> for each of the browser's tabs
  let webEl = null, webGen = 0, capSid = '';       // webEl: the tab in front
  let heldList = [], heldTick = 0;       // downloads on the hub's Surf stream waiting for this PC (its host): drawHeld
  let gpuEl = null;       // the canvas a page drawn offscreen is drawn in (web.js), here on its own monitor (gpuEl.own) or mirroring it
  const pageEl = () => webEl || (gpuEl && gpuEl.own ? gpuEl : null);       // what stands for our own page on this screen, for friends' capture
  // Where the hidden controls are, said quietly along the bottom (the bar is peeking at the top at the same moment), for the first few
  // visits only. The start page says it in its own footer.
  let edgeTimer = 0;
  const edgeHint = () => {
    const w = S.web || {};
    if (init.testMode || /^drift:\/\/home/i.test(w.url || '')) return;
    let n = 0; try { n = +localStorage.getItem('drift.edgeHints') || 0; localStorage.setItem('drift.edgeHints', n + 1); } catch { /* shown anyway */ }
    if (n >= 3) return;
    const el = $('#edgeHint');
    const topTools = S.dashboard ? 'Drift menu, tabs and address' : 'tabs and address';
    el.innerHTML = '<span><b>↑</b> Top edge: ' + topTools + '</span><span><b>↓</b> Bottom edge: Drift’s controls</span>';
    el.classList.add('on'); clearTimeout(edgeTimer); edgeTimer = setTimeout(() => el.classList.remove('on'), 5000);
  };
  // A page drawn bigger than this monitor (while mirroring, other monitors' shapes stretch it a little: pageSize in main.js) is shrunk to fit, whole, with
  // black bars where its shape differs. Its layout stays its own; friends and mirrors get its full size.
  // Windowed or pinned in fullscreen, the page sits under Surf's bar, pinned across the top as its tabs and toolbar (and optional bookmarks bar).
  const WB_ROW = 80, BM_ROW = 30;
  let surfWasFull = false;
  const surfTopOffset = () => {
    const w = S.web || {}, own = !w.stream && !w.hub;
    return (S.windowed || surfPinned()) && !w.full ? WB_ROW + (own && w.bmBar ? BM_ROW : 0) : 0;
  };
  function fitPage(el, px) {
    const top = surfTopOffset(), iw = innerWidth, ih = innerHeight - top;
    const dpr = devicePixelRatio || 1, w = px ? px.w / dpr : iw, h = px ? px.h / dpr : ih;
    if (Math.abs(w - iw) < 2 && Math.abs(h - ih) < 2) { el.style.cssText = ''; return; }
    const k = Math.min(iw / w, ih / h);
    el.style.cssText = `top:${top}px;width:${w}px;height:${h}px;right:auto;bottom:auto;transform-origin:0 0;transform:translate(${(iw - w * k) / 2}px,${(ih - h * k) / 2}px) scale(${k})`;
  }
  addEventListener('resize', () => { for (const el of webEls.values()) fitPage(el, (S.web || {}).page); });
  function syncWeb() {
    const w = S.web || {}, here = !!w.open && w.key === me.key, live = !!w.live;       // live: a hub's Surf stream is running (renderer/surf-stream.js on the host's PC)
    const parked = !here && !!w.parked && w.parked === me.key;       // put away on this screen: its pages stay loaded, out of sight (web.js hide)
    const pages = (here || parked) && !w.stream && !w.gpu;
    if (webEls.size && (!pages || w.gen !== webGen)) { for (const el of webEls.values()) el.remove(); webEls.clear(); webEl = null; dropPeers(); }
    if (pages) {
      const first = !webEls.size && here, was = webEl;
      webGen = w.gen;
      for (const [id, el] of webEls) if (!(w.tabs || []).some((t) => t.id === id)) { el.remove(); webEls.delete(id); }
      for (const t of w.tabs || []) {
        if (webEls.has(t.id)) continue;
        const el = document.createElement('webview');
        el.className = 'web'; el.setAttribute('partition', 'persist:web'); el.setAttribute('allowpopups', ''); el.setAttribute('src', 'about:blank');       // which windows a page may open is decided in main (web.js)
        const tell = () => { try { api.cmd({ type: 'surf', do: 'attached', tab: t.id, wc: el.getWebContentsId() }); return true; } catch { return false; } };       // main matches the page to its tab
        el.addEventListener('did-attach', () => { if (!tell()) el.addEventListener('dom-ready', tell, { once: true }); });
        document.body.insertBefore(el, $('#webEdge'));
        webEls.set(t.id, el);
      }
      webEl = here ? webEls.get(w.active) || null : null;
      if (parked && was && document.activeElement === was) { was.blur(); window.focus(); }       // a hidden page keeps no keys
      for (const el of webEls.values()) { el.classList.toggle('on', el === webEl); fitPage(el, w.page); }
      if (webEl && webEl !== was && !$('#dashboard').open && !inControls(document.activeElement)) { try { webEl.focus(); } catch { /* not ready to take the keys yet */ } }
      if (first) { edgeHint(); surfPeek(); }
    }
    if ((w.sid || '') !== capSid) { capSid = w.sid || ''; dropPeers(); }       // another tab came to the front: friends ask for its picture
    if ((S.p2p || {}).role !== 'host') for (const id of [...pcs.keys()]) if (!isLocal(id)) dropPeer(id);       // (this PC's other monitors keep theirs)
    if (!S.surfMirror || !webEl) for (const id of [...pcs.keys(), ...asks.keys()]) if (isLocal(id)) dropPeer(id);
    const gpuWant = !!w.open && !w.stream && !!w.gpu && (here || !!S.surfMirror || (w.also || []).includes(me.key));       // drawn offscreen: shown here, mirrored here, or added here (each on this monitor's own tab)
    if (gpuEl && (!gpuWant || gpuEl.own !== here)) dropGpuView();
    if (gpuWant && !gpuEl) { makeGpuView(here); if (here) { edgeHint(); surfPeek(); } }
    const mirror = mirrorHere(), mirroring = mirror || (!!gpuEl && !gpuEl.own);
    if (mirEl && !mirror) { mirHangUp(); mirEl.remove(); mirEl = null; msid = ''; }
    if (mirror && !mirEl) makeMirrorView();
    if (mirEl && w.sid !== msid) { msid = w.sid; mirAsk(); }       // a new page, or another tab came to the front
    // (a hub's Surf stream put away on this screen, Scenes or Media chosen: its picture goes, its sound plays on, decision §11.1)
    const streamHere = !!w.stream && (here || w.parked === me.key);
    if (vidEl && !streamHere) { vidEl.remove(); vidEl = null; hangUp(); gsid = ''; }
    if (streamHere && !vidEl) { makeStreamView(); if (here) { edgeHint(); surfPeek(); } }
    if (vidEl) { const was = vidEl.classList.contains('parked'); vidEl.classList.toggle('parked', !here); if (was && here) { edgeHint(); surfPeek(); vidEl.focus(); } else if (!here && document.activeElement === vidEl) { vidEl.blur(); window.focus(); } }
    if (vidEl) vidEl.volume = mixSurf();       // the Surf stream: the mixer's Surf level here (it keeps playing on other tabs: decision §11.1)
    if (vidEl && live && (w.sid !== gsid || !gLive)) { gsid = w.sid; ask(); }       // a new page, or the connection came back
    gLive = live;
    webUp = (here && !!webEls.size) || (!!vidEl && here) || !!mirEl || !!gpuEl;       // (each of them fills the screen, opaque: frame() stops drawing the scene under it)
    syncCanvas();
    if (webUp && window.DriftSysShaders?.wake) window.DriftSysShaders.wake();
    const surfing = here || mirroring, full = surfing && !!w.full;
    document.body.classList.toggle('web', webUp);
    document.body.classList.toggle('surfing', surfing);       // the bar: everyone can steer a hub's Surf stream
    document.body.classList.toggle('surf-full', full);        // a page in HTML full screen hides the pinned bar and fills the screen
    document.body.classList.toggle('surf-pinned', !S.windowed && surfPinned() && !full);
    syncDashBody();
    document.body.classList.toggle('surf-bm', !w.stream && !w.hub && !!w.bmBar);
    syncSsLine(w, here);
    if (!surfing) { surfBar.classList.remove('show'); setSurfStatus(''); if (surfWasFull && S.windowed && w.stream) api.cmd({ type: 'win', op: 'full', on: false, source: 'surf' }); }
    else if (full && !surfWasFull) {
      // Close once on entry so playback updates leave the menu and its hover timer alone.
      closeDrawer();
      sbOver = false; surfBar.classList.remove('show'); closeSitePop(); closeDlPop(); sugHide();
      if (document.activeElement === $('#sbUrl')) $('#sbUrl').blur();
      if (S.windowed && w.stream && here && document.hasFocus()) api.cmd({ type: 'win', op: 'full', on: true, source: 'surf' });
    } else if (!full && surfWasFull) {
      if (S.windowed && w.stream) api.cmd({ type: 'win', op: 'full', on: false, source: 'surf' });
    }
    surfWasFull = full;
    syncSurfBar();
  }

  // ---------- other people's pointers over the page: a small arrow in their colour, with their name ----------
  const ptrBox = $('#ptrs'), ptrEls = new Map();
  // A person's colour: their hue from their name (the same on every PC), as light and as strong as this screen's palette (cursors.js)
  const ptrColor = (name) => window.driftPtrColor(name, accentSent.slice(0, 7) || accentHex());       // (accentSent: the accent as last set)
  let ptrGrad = 0;
  // a soft, rounded shape in the person's colour with a white edge (renderer/cursors.js), its hotspot where the element is, and their name
  function ptrShape(el, kind) {
    const c = window.driftCursor(kind || 'default');
    if (el.dataset.k === c.name) return;
    const name = el.lastChild ? el.lastChild.textContent : '';
    el.dataset.k = c.name; el.innerHTML = c.svg + '<b></b>'; el.lastChild.textContent = name;
    const id = 'ptrg' + (++ptrGrad);       // a soft light from above, in the person's colours (style.css --c-hi / --c-lo)
    el.firstChild.insertAdjacentHTML('afterbegin', `<defs><linearGradient id="${id}" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" style="stop-color:var(--c-hi)"/><stop offset=".55" style="stop-color:var(--c)"/><stop offset="1" style="stop-color:var(--c-lo)"/></linearGradient></defs>`);
    el.style.setProperty('--fill', `url(#${id})`);
    el.style.setProperty('--lx', c.lx + 'px'); el.style.setProperty('--ly', c.ly + 'px');
  }
  // where the page is on this screen: all of it here, or the picture inside a friend's stream (which may have bars beside it)
  function pageBox() {
    if (webEl) { const r = webEl.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; }
    const [el, vw, vh] = gpuEl && gpuEl.own ? [gpuEl, +gpuEl.dataset.fw || 0, +gpuEl.dataset.fh || 0] : vidEl ? [vidEl, vidEl.videoWidth, vidEl.videoHeight] : [null, 0, 0];
    if (!vw || !vh) return null;
    const r = el.getBoundingClientRect(), k = Math.min(r.width / vw, r.height / vh), w = vw * k, h = vh * k;
    return { l: r.left + (r.width - w) / 2, t: r.top + (r.height - h) / 2, w, h };
  }
  const showPtrs = (list) => drawPtrs(ptrBox, ptrEls, pageBox(), list);
  function drawPtrs(holder, els, box, list) {
    const now = Date.now();
    if (!box) list = [];
    for (const [id, q] of els) if (!list.some((x) => x.id === id)) { q.el.remove(); els.delete(id); }
    for (const x of list) {
      let q = els.get(x.id);
      if (!q) {
        const el = document.createElement('div'); el.className = 'ptr';
        el.style.setProperty('--c', ptrColor(x.name)); ptrShape(el);
        holder.appendChild(el); els.set(x.id, q = { el, x: -1, y: -1, at: now });
      }
      if (q.x !== x.x || q.y !== x.y) { q.x = x.x; q.y = x.y; q.at = now; }
      if (q.el.lastChild.textContent !== x.name) q.el.lastChild.textContent = x.name;
      q.el.style.transform = `translate3d(${(box.l + x.x * box.w).toFixed(1)}px, ${(box.t + x.y * box.h).toFixed(1)}px, 0)`;
      q.el.classList.toggle('idle', now - q.at > 6000);
    }
  }
  setInterval(() => {       // a pointer that has stopped fades away; one whose page has gone is taken away
    if (!ptrEls.size) return;
    if (!pageBox()) { showPtrs([]); return; }
    for (const q of ptrEls.values()) q.el.classList.toggle('idle', Date.now() - q.at > 6000);
  }, 1000);

  // ---------- our own pointer, drawn as the others see it, in place of the real one. Online in a hub (with the hub bar's cursor
  // toggle on) it's ours everywhere on Drift's screens, from the moment we're online. Over a picture the others see it on it says
  // so (selfCtx): a paused shared video ('vid'), a broadcast watched full screen ('bc'), a hub's Surf page ('surf', in the shape
  // the page asks for: 'web-cursor', surfCur). Anywhere else ('ui') it takes the shape Drift's own CSS gives what's under it. ----------
  const selfBox = document.createElement('div'); selfBox.id = 'selfPtrBox';
  document.body.appendChild(selfBox);
  const selfPtr = document.createElement('div');
  selfPtr.className = 'ptr self'; ptrShape(selfPtr);
  let surfCur = 'default';       // the pointer the hub's page wants while its hover is ours (web.js takeHover)
  let selfCtx = '', selfClaimed = false;       // selfClaimed: this mouse move was seen to by a picture's own handler
  const mouse = { x: 0, y: 0, t: null, in: false };       // where the mouse last was in this window, and over what
  const hubPtr = () => document.body.classList.contains('inHub') && (S.share || {}).cursor !== false;
  let selfX = 0, selfY = 0, selfColFor = '', selfColVal = '';
  function showSelf(ctx, x, y, kind) {
    if (!ctx) { selfCtx = ''; if (selfPtr.isConnected) { selfPtr.remove(); document.documentElement.classList.remove('selfPtr'); } return; }
    selfCtx = ctx; selfPtr.dataset.ctx = ctx; selfX = x; selfY = y;
    if (ctx !== 'ui') selfClaimed = true;
    if (selfPtr.parentNode !== selfBox) selfBox.appendChild(selfPtr);
    const priv = ctx === 'surf' && (S.share || {}).cursor === false;       // over a hub's page with cursor sharing off: nobody sees it, and it says so
    selfPtr.classList.toggle('priv', priv);
    const n = priv ? 'Cursor off · view only' : myPtrName();
    const acc = accentSent.slice(0, 7) || accentHex();
    if (acc !== selfColFor) { selfColFor = acc; selfColVal = window.driftSelfColor(acc); }
    const col = selfColVal;       // yours wears the accent; friends' pointers keep their own colours
    if (selfPtr.lastChild.textContent !== n || selfPtr.dataset.col !== col) { selfPtr.lastChild.textContent = n; selfPtr.dataset.col = col; selfPtr.style.setProperty('--c', col); }       // (the palette may have changed while it was away)
    ptrShape(selfPtr, kind === 'none' ? 'default' : kind);
    selfPtr.style.visibility = kind === 'none' ? 'hidden' : '';       // (a page that hides the pointer, as video players do: none at all)
    selfPtr.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    document.documentElement.classList.add('selfPtr');
  }
  // Fast cursor kind detection without toggling html.selfPtr (which invalidated styles across the entire document on every new hovered element)
  const TEXT_INPUT = /^(text|search|url|email|password|number|tel|)$/;
  function isTextEntry(t) {
    return t && (t.isContentEditable || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && TEXT_INPUT.test(t.type)));
  }
  function uiKind(t) {
    if (!t || t.nodeType !== 1) return 'default';
    if (t === gpuEl || t === vidEl) return surfCur;
    if (t.closest('button:not(:disabled), a[href], select:not(:disabled), summary, [role="button"], [role="menuitem"], [role="option"], .tile, .vt, .sbTab, .sgRow, .dpItem.ok, .coCat, input[type="range"], input[type="checkbox"], input[type="radio"]')) return 'pointer';
    if (t.closest('.sbChip')) return 'default';
    if (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && TEXT_INPUT.test(t.type)) || t.closest('.sbOmni, [contenteditable]:not([contenteditable="false"])')) return 'text';
    if (t.closest('label')) return 'pointer';
    return 'default';
  }
  // a picture is done with our pointer: online it goes on as the plain one where the mouse is, offline the real one is back
  function selfOff() {
    if (hubPtr() && mouse.in && !(mouse.t && mouse.t.tagName === 'WEBVIEW')) showSelf('ui', mouse.x, mouse.y, uiKind(mouse.t));
    else showSelf('');
  }
  addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = e.target; mouse.in = true; syncClockHover(e.clientX, e.clientY); }, true);
  document.addEventListener('mouseleave', () => { mouse.in = false; showSelf(''); syncClockHover(null, null); });
  addEventListener('mouseover', (e) => { if (e.target.tagName === 'WEBVIEW' && selfCtx === 'ui') showSelf(''); });       // (a page of our own browser: the mouse is its, out of our sight)
  addEventListener('blur', () => { mouse.in = false; showSelf(''); syncClockHover(null, null); });
  // going online (or turning the toggle on) puts ours where the mouse is now; going offline gives the real one back
  const selfSync = () => { if (hubPtr()) { if (!selfCtx && mouse.in) selfOff(); } else if (selfCtx === 'ui') showSelf(''); };
  new MutationObserver(selfSync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  const surfSelf = (e) => { if ((S.web || {}).hub) showSelf('surf', e.clientX, e.clientY, surfCur); else if (selfCtx === 'surf') selfOff(); };       // (your own browser, offline: nobody else sees it, so the real pointer)
  setInterval(() => { if (selfCtx === 'surf' && (!document.body.classList.contains('web') || !(S.web || {}).hub)) selfOff(); }, 1000);       // the page went

  // ---------- pointers over a shared video while it's paused (main.js vptrSet): ours goes out, the others' are drawn ----------
  const vptrBox = $('#vptrs'), vptrEls = new Map();
  let vptrList = [];
  function vidBox() {       // the picture inside the video element, as object-fit places it (cover crops: the box runs off the edges)
    if (shown !== 'video' || !S.videoUrl || !video.videoWidth || !video.videoHeight) return null;
    const r = video.getBoundingClientRect(), vw = video.videoWidth, vh = video.videoHeight;
    const k = (video.style.objectFit === 'cover' ? Math.max : Math.min)(r.width / vw, r.height / vh), w = vw * k, h = vh * k;
    return { l: r.left + (r.width - w) / 2, t: r.top + (r.height - h) / 2, w, h };
  }
  const showVptrs = (list) => { vptrList = list; drawPtrs(vptrBox, vptrEls, vidBox(), list); };
  const vptrOn = () => { const p = S.p2p || {}; return !!S.video && S.video.paused && (S.share || {}).cursor !== false && (p.role === 'host' ? (p.peers || []).length > 0 : p.role === 'guest' && p.status === 'connected'); };
  let vptrAt = 0, vptrOut = false;
  addEventListener('mousemove', (e) => {
    const box = vptrOn() && stage.contains(e.target) ? vidBox() : null;       // (over the panel, the hub bar or the chat it isn't over the picture)
    const x = box ? (e.clientX - box.l) / box.w : -1, y = box ? (e.clientY - box.t) / box.h : -1, over = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    if (!over) { if (selfCtx === 'vid') selfOff(); if (vptrOut) { vptrOut = false; api.cmd({ type: 'vid-ptr', x: -1, y: -1 }); } return; }
    showSelf('vid', e.clientX, e.clientY);
    if (Date.now() - vptrAt < 40) return;       // at most 25 a second
    vptrAt = Date.now(); vptrOut = true;
    api.cmd({ type: 'vid-ptr', x: +x.toFixed(4), y: +y.toFixed(4) });
  });
  document.addEventListener('mouseleave', () => { if (vptrOut) { vptrOut = false; api.cmd({ type: 'vid-ptr', x: -1, y: -1 }); } });
  addEventListener('resize', () => { if (vptrEls.size) showVptrs(vptrList); });
  setInterval(() => {
    for (const q of vptrEls.values()) q.el.classList.toggle('idle', Date.now() - q.at > 6000);
    if (selfCtx === 'vid' && !vptrOn()) selfOff();       // it played again, or sharing went off: the plain pointer (or the real one) is back
  }, 1000);
  // online in a hub, everywhere a picture's own handler didn't see to (they run first: on the element, or on the window above)
  addEventListener('mousemove', (e) => {
    if (selfClaimed) { selfClaimed = false; return; }
    if (hubPtr() && e.target.tagName !== 'WEBVIEW') showSelf('ui', e.clientX, e.clientY, uiKind(e.target));
    else if (selfCtx) showSelf('');
  });

  // ---------- the Blackjack scene's table (renderer/blackjack.js; main.js bjMove; docs/plans/blackjack.md) ----------
  // Over the room the shader draws, on this screen while it shows the scene: every screen in Mix and Mirror, the middle one in
  // Span (the others have the room's light without a table). While it's up main.js is told, and seats you: at the active hub's
  // table when you're online in one, at your own otherwise. Online, the others' pointers over the table show on it, and yours goes to them.
  // ---------- On-demand script & stylesheet loader for casino games (saves ~450 KB JS + ~100 KB CSS per window on startup) ----------
  const loadedAssets = new Map();
  function loadScript(src) {
    if (loadedAssets.has('js:' + src)) return loadedAssets.get('js:' + src);
    const p = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = src; s.async = false;
      s.onload = () => res(); s.onerror = () => rej(new Error('Failed to load ' + src));
      document.body.appendChild(s);
    });
    loadedAssets.set('js:' + src, p);
    return p;
  }
  function loadCss(href) {
    if (loadedAssets.has('css:' + href)) return loadedAssets.get('css:' + href);
    const p = new Promise((res) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href;
      l.onload = () => res(); l.onerror = () => res();
      document.head.appendChild(l);
    });
    loadedAssets.set('css:' + href, p);
    return p;
  }
  async function loadGameAssets(jsList, cssList = []) {
    const cssP = Promise.all(cssList.map(loadCss));
    for (const s of jsList) await loadScript(s);
    await cssP;
  }

  const bjEl = $('#bjTable'), bjPtrBox = $('#bjPtrs'), bjPtrEls = new Map();
  let bjPtrList = [], bjColKey = '', bjHub = '', bjT = null, bjLoad = null, bjQueue = [];       // bjHub: the hub whose table it is ('' alone)
  const getBjT = () => {
    if (bjT) return bjT;
    if (typeof window.driftBJ === 'function') {
      bjT = window.driftBJ(bjEl, (m) => !isDemoGame('blackjack') && api.cmd({ type: 'bj', ...m }), { face: (id) => (bjHub && window.chatUI ? window.chatUI.face(bjHub, id, '') : null),
        me: () => (window.chatUI ? window.chatUI.info().me.id || '' : '') });
      return bjT;
    }
    if (!bjLoad) {
      bjLoad = loadGameAssets(['roll.js', 'game-kit.js', 'blackjack.js']).then(() => {
        const t = getBjT();
        if (!t) return;
        if (lastGameLook) t.colors(lastGameLook);
        if (bjOn) { const q = bjQueue; bjQueue = []; for (const c of q) bjCmd(c); } else bjQueue.length = 0;
      }).catch(() => { bjLoad = null; });
    }
    return null;
  };
  const bjHere = () => shown === 'blackjack' && sceneFor(S) === 'blackjack' && !webUp && !mbOn && !bcHere();
  function bjSync() {
    const on = bjHere();
    if (on !== bjOn) {
      bjOn = on; bjEl.classList.toggle('on', on);
      if (on) { const t = getBjT(); if (t && lastGameLook) t.colors(lastGameLook); }
      if (!on) { bjQueue.length = 0; if (bjT) bjT.view(null); window.driftHouse(bjEl, 'blackjack', null); bjPtrList = []; drawPtrs(bjPtrBox, bjPtrEls, null, []); }
      syncMediaBack();       // (where you are, for friends' hub bars)
    }
    if (on) bjColors();
  }
  function bjCmd(c) {
    if (!bjOn) return;
    const t = getBjT();
    if (!t) { bjQueue.push(c); return; }
    if (c.note) t.note(c.note);
    if ('v' in c) { bjHub = String(c.hub || ''); t.view(c.v || null, c.mode); window.driftHouse(bjEl, 'blackjack', c.v); }
    if (Array.isArray(c.ptrs)) { bjPtrList = c.ptrs; drawPtrs(bjPtrBox, bjPtrEls, t.box(), bjPtrList); }
  }
  let bjHeld = false, lastGameLook = null, bjColAt = 0;
  addEventListener('pointerdown', () => { bjHeld = true; }, true);
  for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, () => setTimeout(() => { bjHeld = false; }), true);       // (after the click that follows the release)
  function bjColors(force) {
    if (bjHeld) return;
    if (!force && !bjOn && !gmOn && !slOn) return;
    const now = performance.now();
    if (!force && S.palette === 'cycle' && now - bjColAt < 1500) return;       // debounce heavy canvas/sprite rebuilds during Cycle blends
    const pc = currentColors(), a = accentHex(), key = a + pc.map((c) => toHex(c)).join('');
    if (key === bjColKey && !force) return;
    bjColKey = key; bjColAt = now;
    const [h, s] = rgbToHsl(pc[1]), dh = ((0.44 - h + 1.5) % 1) - 0.5, fh = h + dh * 0.25, fs = Math.max(0.3, Math.min(0.65, s));
    const lamp = toHex(hex(a).map((v, i) => v * 0.7 + [1, 0.91, 0.78][i] * 0.3));
    const look = lastGameLook = { colorOf: (n) => window.driftPtrColor(n, a), self: window.driftSelfColor(a),
      vars: { '--bjAccent': a, '--bjFelt': hslToHex(fh, fs, 0.2), '--bjFeltDeep': hslToHex(fh, fs, 0.075), '--bjHi': toHex(pc[3]), '--bjDark': toHex(pc[0]), '--bjLamp': lamp } };
    if (bjOn && bjT) bjT.colors(look);
    if (gmOn && GM[gmOn] && GM[gmOn].t) GM[gmOn].t.colors(look);
    if (slOn && slT) slT.colors(look);
  }
  addEventListener('resize', () => { if (bjPtrEls.size && bjT) drawPtrs(bjPtrBox, bjPtrEls, bjOn ? bjT.box() : null, bjPtrList); });
  // (your pointer isn't sent from this table: each player sees it turned so their own seat is in the middle, so it wouldn't
  // land where you aimed it. main.js leaves the others' out too.)
  setInterval(() => { if (!bjPtrEls.size) return; for (const q of bjPtrEls.values()) q.el.classList.toggle('idle', Date.now() - q.at > 6000); }, 1000);

  // ---------- the Games room's other tables: Roulette and Hold'em (renderer/roulette.js, renderer/poker.js; main.js gmMove) ----------
  // The same as the Blackjack table's above, one holder each: up on this screen while it shows that scene, seated by main.js at
  // the active hub's table or your own, the others' pointers over the felt and yours to them. The same light from the palette.
  const gmPtrBox = $('#gmPtrs'), gmPtrEls = new Map();
  let gmPtrList = [], gmPtrAt = 0, gmPtrOut = false, gmHub = '';
  const GM = {
    roulette: { el: $('#rlTable'), fn: 'driftRoulette', js: ['roll.js', 'game-kit.js', 'roulette.js'] },
    poker: { el: $('#pkTable'), fn: 'driftPoker', js: ['roll.js', 'game-kit.js', 'poker.js'] },
    sketch: { el: $('#skTable'), fn: 'driftSketch', js: ['game-kit.js', 'sketch.js'] },
    pachinko: { el: $('#paTable'), fn: 'driftPachinko', js: ['roll.js', 'game-kit.js', 'cabinet-fx.js', 'pachinko-board.js', 'pachinko.js'] },
    crane: { el: $('#crTable'), fn: 'driftCrane', js: ['roll.js', 'game-kit.js', 'cabinet-fx.js', 'crane-board.js', 'crane.js'] },
    pusher: { el: $('#cpTable'), fn: 'driftPusher', js: ['roll.js', 'game-kit.js', 'cabinet-fx.js', 'pusher-board.js', 'pusher.js'], css: ['pusher.css'] },
    stacker: { el: $('#stTable'), fn: 'driftStacker', js: ['game-kit.js', 'stacker.js'], css: ['stacker.css'] },
    scratch: { el: $('#scTable'), fn: 'driftScratch', js: ['roll.js', 'game-kit.js', 'scratch.js'], css: ['scratch.css'] },
    derby: { el: $('#dyTable'), fn: 'driftDerby', js: ['roll.js', 'game-kit.js', 'derby.js'], css: ['derby.css'] },
    mines: { el: $('#mnTable'), fn: 'driftMines', js: ['roll.js', 'game-kit.js', 'mines.js'], css: ['mines.css'] },
    pulse: { el: $('#plTable'), fn: 'driftPulse', js: ['game-kit.js', 'pulse.js'], css: ['pulse.css'] },
  };       // (1.14.0's games: docs/plans/new-games-contract.md)
  for (const [g, x] of Object.entries(GM)) if (!x.el) delete GM[g]; else { x.on = false; x.t = null; x.load = null; x.q = []; }
  const getGmT = (g) => {
    const x = GM[g]; if (!x) return null;
    if (x.t) return x.t;
    const make = window[x.fn];
    if (typeof make === 'function') {
      x.t = make(x.el, (m) => !isDemoGame(g) && api.cmd({ type: 'game', g, ...m }), { face: (id) => (gmHub && window.chatUI ? window.chatUI.face(gmHub, id, '') : null),
        me: () => (window.chatUI ? window.chatUI.info().me.id || '' : '') });
      return x.t;
    }
    if (!x.load) {
      x.load = loadGameAssets(x.js, x.css || []).then(() => {
        const t = getGmT(g);
        if (!t) return;
        if (t.tokens) t.tokens(S.tokens || 0);
        if (lastGameLook) t.colors(lastGameLook);
        if (x.on) { bjColors(true); const q = x.q; x.q = []; for (const c of q) gmCmd(c); } else x.q.length = 0;
      }).catch(() => { x.load = null; });
    }
    return null;
  };
  const gmHere = (g) => shown === g && sceneFor(S) === g && !webUp && !mbOn && !bcHere();
  const gmBox = () => (gmOn && GM[gmOn] && GM[gmOn].t ? GM[gmOn].t.box() : null);
  function gmPtrOff() { if (gmPtrOut) { const g = gmPtrOut; gmPtrOut = false; api.cmd({ type: 'game', g, op: 'ptr', x: -1, y: -1 }); } }
  function gmSync() {
    for (const [g, x] of Object.entries(GM)) {
      const on = gmHere(g);
      if (on && x.t && x.t.tokens) x.t.tokens(S.tokens || 0);       // (the crane's and Pachinko's bars show your scene tokens: yours, not the table's)
      if (on === x.on) continue;
      x.on = on; x.el.classList.toggle('on', on);
      if (on) { const t = getGmT(g); gmOn = g; if (t && t.tokens) t.tokens(S.tokens || 0); bjColors(true); } else if (gmOn === g) gmOn = '';
      if (!on) { x.q.length = 0; if (x.t) x.t.view(null); window.driftHouse(x.el, g, null); gmPtrList = []; drawPtrs(gmPtrBox, gmPtrEls, null, []); if (gmPtrOut === g) gmPtrOff(); }
      syncMediaBack();
    }
  }
  function gmCmd(c) {
    const x = GM[c.g]; if (!x) return;
    if (!x.on && !x.t) return;
    const t = x.on ? getGmT(c.g) : x.t;
    if (!t) { if (x.on) x.q.push(c); return; }
    if (c.pulseDisplay && x.on && t.display) t.display(c.pulseDisplay, me.key);
    if (c.note && x.on) t.note(c.note);
    if (c.tokenAward && x.on) window.driftHouse.token(x.el, c.tokenAward);
    if ('v' in c && x.on) { gmHub = String(c.hub || ''); t.view(c.v || null, c.mode); window.driftHouse(x.el, c.g, c.v); }
    if (c.ink && t.ink) t.ink(c.ink);       // (Sketch & Guess: the drawing as it grows)
    if (c.settings && t.settings) t.settings(c.settings);       // (and its settings)
    if (Array.isArray(c.ptrs) && gmOn === c.g) { gmPtrList = c.ptrs; drawPtrs(gmPtrBox, gmPtrEls, gmBox(), gmPtrList); }
  }
  addEventListener('resize', () => { if (gmPtrEls.size) drawPtrs(gmPtrBox, gmPtrEls, gmBox(), gmPtrList); });
  addEventListener('mousemove', (e) => {       // your pointer over the table, for the others at it (main.js sends it only online, with cursor sharing on)
    if (isDemoGame(gmOn) || !gmOn || gmOn === 'poker') return;       // (none from Hold'em's table: it's turned for each player, as Blackjack's is)
    const x0 = GM[gmOn], b = x0 && x0.t ? x0.t.box() : null, over = !!b && x0.el.contains(e.target);
    const x = over ? (e.clientX - b.l) / b.w : -1, y = over ? (e.clientY - b.t) / b.h : -1;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) { gmPtrOff(); return; }
    if (Date.now() - gmPtrAt < 40) return;       // at most 25 a second
    gmPtrAt = Date.now(); gmPtrOut = gmOn;
    api.cmd({ type: 'game', g: gmOn, op: 'ptr', x: +x.toFixed(4), y: +y.toFixed(4) });
  });
  setInterval(() => { if (!gmPtrEls.size) return; for (const q of gmPtrEls.values()) q.el.classList.toggle('idle', Date.now() - q.at > 6000); }, 1000);

  // ---------- Scene Slots (renderer/slots.js; docs/plans/scene-slots.md): always your own machine, never a hub's ----------
  // Up on this screen while it shows the scene, like the tables. It's given your tokens and the scenes still locked (S.tokens,
  // S.locked: main.js), asks main.js for a scene when you pull (slotsSpin), and spins round to the one it's told.
  const slEl = $('#slTable'), SCENE_NAMES = Object.fromEntries(SCENES.filter((s) => !s.game).map((s) => [s.id, s.name]));
  let slT = null, slLoad = null, slQueue = [];
  const getSlT = () => {
    if (slT) return slT;
    if (typeof window.driftSlots === 'function') {
      slT = window.driftSlots(slEl, (m) => {
        const slDemo = isDemoGame('slots');
        if (!slDemo || m.op === 'sfx') api.cmd({ type: 'slots', demo: slDemo, ...m });
      }, {
        names: SCENE_NAMES, preview: (id) => { scenePreview = id && SCENE_NAMES[id] ? id : ''; }, warm: (id) => { if (R && SCENE_NAMES[id]) R.warm(id); },
        paint: (pic, id) => !!SCENE_NAMES[id] && paintScenePic(pic, id),       // (the picker's own pictures, in the palette that's on: makeThumbs)
        go: (id) => P(S.mode === 'mix' ? { perDisplay: { [me.key]: id } } : { scene: id }) });
      return slT;
    }
    if (!slLoad) {
      slLoad = loadGameAssets(['game-kit.js', 'slots.js']).then(() => {
        const t = getSlT();
        if (!t) return;
        slViewKey = '';
        if (slOn) { slSync(); bjColors(true); const q = slQueue; slQueue = []; for (const c of q) t.result(c); } else slQueue.length = 0;
      }).catch(() => { slLoad = null; });
    }
    return null;
  };
  const slHere = () => shown === 'slots' && sceneFor(S) === 'slots' && !webUp && !mbOn && !bcHere();
  let activeTable = '', watchingTable = false, watchingSlots = false;
  function isDemoGame(g) { return !!g && (!!S.gameAutoplay || (Array.isArray(S.gameDemos) && S.gameDemos.includes(g))); }
  function curGame() { return bjOn ? 'blackjack' : gmOn || (slOn ? 'slots' : ''); }
  function slSync() {
    const on = slHere(), slDemo = isDemoGame('slots');
    if (on !== slOn || (on && watchingSlots !== slDemo)) api.cmd({ type: 'slots', op: 'here', on });
    if (on !== slOn) {
      slOn = on; slEl.classList.toggle('on', on); slViewKey = '';
      if (on) { getSlT(); bjColors(true); } else { slQueue.length = 0; if (slT) slT.view(null); }
      syncMediaBack();
    }
    if (on) {
      makeThumbs();
      const t = getSlT();
      if (!t) return;
      if (slDemo) {
        if (slViewKey !== 'demo') {
          slViewKey = 'demo';
          t.demo(Object.keys(SCENE_NAMES).filter(id => id !== 'video' && id !== 'wallpaper' && !isAchScene(id)));
        }
        return;
      }
      const ach = new Set(S.achievementScenes || []);
      const locked = (S.locked || []).filter((id) => SCENE_NAMES[id] && !ach.has(id));
      const slotTotal = Object.keys(SCENE_NAMES).filter((id) => !ach.has(id)).length;
      const vk = `${S.tokens || 0}|${locked.length}|${(S.unlocked || []).length}|${slotTotal}|${JSON.stringify(S.stats || null)}`;
      if (vk !== slViewKey) { slViewKey = vk; t.view({ tokens: S.tokens || 0, locked, unlocked: S.unlocked || [], total: slotTotal, stats: S.stats || null }); }
    }
  }
  function curGameBox(g) {
    if (g === 'blackjack') return bjT ? bjT.box() : null;
    if (g === 'slots') {
      const r = slEl.querySelector('.slStage')?.getBoundingClientRect();
      return r && r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null;
    }
    return GM[g]?.t ? GM[g].t.box() : null;
  }
  let gameActiveAt = 0, playGameTick = 0;
  function stopPlayGameTick() {
    if (playGameTick) { clearInterval(playGameTick); playGameTick = 0; }
  }
  function syncPlayGame() {
    const btn = $('#playGame'), cur = curGame(), demo = isDemoGame(cur);
    const soon = !demo && cur && S.gameSoon ? S.gameSoon[cur] : null;
    const tag = btn.querySelector('.apTag'), hint = btn.querySelector('.apHint');
    if (demo) {
      stopPlayGameTick();
      btn.classList.remove('soon');
      btn.style.removeProperty('--ap-pct');
      if (tag) tag.textContent = 'Autoplay';
      if (hint) hint.textContent = 'Demo mode — click to play';
      btn.hidden = false;
      return;
    }
    if (soon && soon.at > Date.now()) {
      const left = Math.max(0, soon.at - Date.now());
      const secs = Math.max(1, Math.ceil(left / 1000));
      const pct = Math.max(0, Math.min(100, (left / Math.max(1, soon.total || 5000)) * 100));
      btn.classList.add('soon');
      btn.style.setProperty('--ap-pct', pct.toFixed(1) + '%');
      if (tag) tag.textContent = 'Autoplay';
      if (hint) hint.textContent = `Starting in ${secs}s · Move or click to stay`;
      btn.hidden = false;
      if (!playGameTick) playGameTick = setInterval(syncPlayGame, 150);
      return;
    }
    stopPlayGameTick();
    btn.classList.remove('soon');
    btn.style.removeProperty('--ap-pct');
    btn.hidden = true;
  }
  function noteGameActive(force = false) {
    const g = curGame();
    if (!g || isDemoGame(g)) return;
    const btn = $('#playGame'), counting = btn.classList.contains('soon');
    if (counting) {
      stopPlayGameTick();
      btn.classList.remove('soon');
      btn.style.removeProperty('--ap-pct');
      btn.hidden = true;
    }
    const now = Date.now();
    if (!force && !counting && now - gameActiveAt < 2000) return;
    gameActiveAt = now;
    api.cmd({ type: 'game-active', g });
  }
  function wakeGame(g) {
    if (!g) return;
    gameActiveAt = Date.now();
    api.cmd({ type: 'game-wake', g });
  }
  addEventListener('wheel', noteGameActive, { passive: true });
  addEventListener('keydown', (e) => {
    const g = curGame();
    if (!g) return;
    if (!isDemoGame(g)) { noteGameActive(); return; }
    if (panel.classList.contains('open') || settingsDialog.open || jumpDialog.open || drawer.open || isTextEntry(e.target)) return;
    if ([' ', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) wakeGame(g);
  });
  setInterval(() => {
    const g = curGame();
    if (g && !isDemoGame(g) && (panel.classList.contains('open') || settingsDialog.open || jumpDialog.open || drawer.open)) noteGameActive();
  }, 3000);
  function subscribeTable(g, demo, on) {
    if (!g) return;
    if (demo) api.cmd({ type: 'game-demo', g: on ? g : '' });
    else api.cmd({ type: g === 'blackjack' ? 'bj' : 'game', g, op: 'here', on, key: me.key });
  }
  function syncGames() {
    const bjDemo = isDemoGame('blackjack'), slDemo = isDemoGame('slots');
    if (bjOn && bjDemo !== watchingTable) {
      bjQueue.length = 0;
      if (bjT) bjT.view(null);
    }
    if (gmOn && isDemoGame(gmOn) !== watchingTable) {
      const x = GM[gmOn];
      x.q.length = 0;
      if (x.t) x.t.view(null);
      gmPtrOff();
      gmPtrList = [];
      drawPtrs(gmPtrBox, gmPtrEls, null, []);
    }
    if (slOn && slDemo !== watchingSlots) {
      slQueue.length = 0;
      if (slT) slT.view(null);
      slViewKey = '';
    }
    bjEl.inert = bjDemo;
    slEl.inert = slDemo;
    for (const [g, x] of Object.entries(GM)) x.el.inert = isDemoGame(g);
    bjSync(); gmSync(); slSync();
    watchingSlots = slOn ? slDemo : false;
    const g = bjOn ? 'blackjack' : gmOn;
    const gDemo = isDemoGame(g);
    if (g !== activeTable || gDemo !== watchingTable) {
      subscribeTable(activeTable, watchingTable, false);
      activeTable = g;
      watchingTable = gDemo;
      subscribeTable(g, gDemo, true);
    }
    syncPlayGame();
    if (window.DriftSysShaders && window.DriftSysShaders.onGameState) window.DriftSysShaders.onGameState();
  }
  $('#playGame').onclick = () => {
    const g = curGame();
    if (isDemoGame(g)) wakeGame(g);
    else noteGameActive(true);
  };

  // ---------- the browser's bar: tabs, back and forward, home and the address. It floats at the top and keeps out of the way ----------
  function surfPinned() { return S.web?.hub ? !!S.web.surfPin : !!S.surfPin; }
  function toggleSurfPin() {
    if (S.web?.hub) surf('bar-pin', { on: !surfPinned() });
    else api.patch({ surfPin: !surfPinned() });
  }
  const surf = (what, more) => api.cmd({ type: 'surf', do: what, ...more });
  let sbTimer = null, sbOver = false, sbKey = '', bmKey = '';
  function surfHideSoon(ms = 900) {
    clearTimeout(sbTimer);
    sbTimer = setTimeout(() => { if (sbOver || (surfPinned() && !S.windowed && !(S.web || {}).full) || window.driftMenu?.isOpen() || document.activeElement === $('#sbUrl') || (kbNav && surfBar.contains(document.activeElement)) || !$('#sbDlPop').hidden || !$('#sbSitePop').hidden || !$('#sbExtPop').hidden) surfHideSoon(); else surfBar.classList.remove('show'); }, ms);
  }
  const surfPeek = () => { if ((S.web || {}).full) return; surfBar.classList.add('show'); surfHideSoon(3500); };       // a first look at where it is
  surfEdge.addEventListener('mouseenter', () => { surfBar.classList.add('show'); surfHideSoon(1500); });
  surfBar.addEventListener('mouseenter', () => { sbOver = true; surfBar.classList.add('show'); });
  surfBar.addEventListener('mouseleave', () => { sbOver = false; surfHideSoon(); });
  // Link hover preview pill (bottom-left like Chrome/Edge/Firefox; shifts to bottom-right when pointer nears it)
  const sbStatus = $('#sbStatus');
  function setSurfStatus(url) {
    const u = String(url || '').trim();
    if (!u || !document.body.classList.contains('surfing')) { sbStatus.hidden = true; sbStatus.textContent = ''; return; }
    sbStatus.textContent = u.replace(/^https?:\/\//i, '');
    sbStatus.hidden = false;
  }
  addEventListener('mousemove', (e) => {
    if (sbStatus.hidden) return;
    sbStatus.classList.toggle('right', e.clientX < 560 && e.clientY > innerHeight - 72);
  }, { passive: true });
  // A tab's icon: the site's own (web.js favicon, a small PNG), Drift's globe for the start page, or else the first letter of its
  // name on a colour picked from it (the same on every PC)
  const SB_GLOBE = glyph('surf');
  const SB_AUDIO = glyph('volume', 16, true);
  const SB_MUTED = glyph('mute', 16, true);
  // Surf's own pages (drift://downloads…: web.js tabView's `page`), as Chrome draws its own: their page's symbol
  const SB_PAGE = { downloads: 'download', history: 'history', bookmarks: 'star', settings: 'settings' };
  const sbPageIcon = p => glyph(SB_PAGE[p]);
  function sbIcon(t) {
    if (t.home) return SB_GLOBE;
    if (t.page && SB_PAGE[t.page]) return sbPageIcon(t.page);
    if (t.icon && /^data:image\/png;base64,/.test(t.icon)) return `<img src="${t.icon}" alt="">`;
    const name = String(t.title || '?').trim() || '?';
    let h = 0; for (const ch of name) h = (h * 31 + ch.codePointAt(0)) % 360;
    return `<b style="--h:${h}">${esc([...name][0])}</b>`;
  }
  // Where each tab is showing, once Surf shows in more than one place: the numbers of the monitors on it in your own Surf, the faces
  // of the people on it in a hub's (filled in by sbFaces). Each monitor, or person, has a tab of their own (web.js "views").
  const sbHereOn = (w) => (w.tabs || []).reduce((n, t) => n + (t.here || []).length, 0) > 1;
  const sbHere = (w, t) => {
    const ids = t.here || [];
    if (!ids.length || !sbHereOn(w)) return '';
    if (w.hub) return `<span class="sbHere" data-ids="${esc(ids.join(','))}"></span>`;
    return `<span class="sbHere" title="On ${S.windowed ? 'window' : 'monitor'} ${ids.join(', ')}">${ids.map((n) => `<b>${+n}</b>`).join('')}</span>`;
  };
  function sbFaces(w) {
    const ui = window.chatUI;
    if (!ui) return;
    for (const el of $$('#sbTabs .sbHere[data-ids]')) {
      const ids = el.dataset.ids.split(',').slice(0, 4);
      el.replaceChildren(...ids.map((id) => ui.face(w.hubId, id, '.small')).filter(Boolean));
      el.title = ids.map((id) => ui.nameOf(w.hubId, id)).join(', ');
    }
  }
  const tabsHtml = (w) => (w.tabs || []).map((t) => `<button class="sbTab${t.id === w.active ? ' active' : ''}${t.pinned ? ' pinned' : ''}" data-id="${t.id}" data-pin="${t.pinned ? 1 : 0}" title="${esc(t.title)}" aria-label="${esc(t.title || t.url || 'New tab')}" role="tab" aria-selected="${t.id === w.active}">`
    + `<span class="sbFav${t.loading ? ' spin' : ''}">${sbIcon(t)}</span><span class="sbTitle">${esc(t.title)}</span>${sbHere(w, t)}`
    + `${t.audible || t.muted ? `<span class="sbAudBtn${t.muted ? ' muted' : ''}" data-mute="1" title="${t.muted ? 'Unmute tab (Ctrl+M)' : 'Mute tab (Ctrl+M)'}">${t.muted ? SB_MUTED : SB_AUDIO}</span>` : ''}`
    + `<i data-x="1" title="Close tab (Ctrl+W)">${glyph("close")}</i></button>`).join('');
  // the address as a browser shows it until it's clicked: no https:// or www., the site bright and the rest of it dimmed
  function sbPretty(url) {
    let u; try { u = new URL(url); } catch { return ''; }
    if (!/^https?:$/.test(u.protocol)) return '';
    const host = u.host.replace(/^www\./, ''), rest = (u.pathname === '/' ? '' : u.pathname) + u.search + u.hash;
    return `${u.protocol === 'http:' ? '<span class="sbPath">http://</span>' : ''}<b>${esc(host)}</b><span class="sbPath">${esc(rest)}</span>`;       // (the Minimal style shows the site alone)
  }
  const SB_CHIP = {
    search: glyph('search'),
    lock: glyph('lock'),
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.4v.1"/></svg>',
    ext: glyph('external'),
    drift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M3 14c3-4 6-4 9 0s6 4 9 0M3 9c3-4 6-4 9 0s6 4 9 0"/></svg>',
  };
  let sbChipKey = '';
  const bmEl = $('#sbMarks'), sitePop = $('#sbSitePop');
  const tabStrip = $('#sbTabs'), tabScroll = $('#sbScroll');
  const [scrollLeftBtn, scrollRightBtn] = tabScroll.children;
  function tabScrollState() {
    const left = tabStrip.scrollLeft;
    scrollLeftBtn.disabled = left < 1;
    scrollRightBtn.disabled = left + tabStrip.clientWidth >= tabStrip.scrollWidth - 1;
  }
  function fitTabs() {
    if (!tabStrip.clientWidth) return;
    // Measure against the space we'd have without the arrows, so they disappear as soon as the tabs fit.
    tabScroll.hidden = tabStrip.scrollWidth <= tabStrip.clientWidth + tabScroll.offsetWidth;
    tabStrip.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (!tabScroll.hidden) tabScrollState();
  }
  new ResizeObserver(fitTabs).observe($('#sbRail'));
  tabStrip.addEventListener('scroll', tabScrollState);
  scrollLeftBtn.onclick = () => { tabStrip.scrollLeft -= tabStrip.clientWidth * 0.8; };
  scrollRightBtn.onclick = () => { tabStrip.scrollLeft += tabStrip.clientWidth * 0.8; };
  function syncSurfBar() {
    const w = S.web || {}, k = JSON.stringify([w.tabs, w.active, w.hubId]);
    if (k !== sbKey) {
      sbKey = k;
      // Only tab position, pinning and selection affect layout. A favicon or title update
      // should leave the strip where the user scrolled it.
      const layout = (w.tabs || []).map(t => (t.pinned ? 'p' : '') + t.id).join(',');
      const changed = tabStrip.dataset.active !== String(w.active) || tabStrip.dataset.layout !== layout;
      tabStrip.dataset.layout = layout;
      const focused = document.activeElement.closest('#sbTabs .sbTab')?.dataset.id;
      tabStrip.dataset.active = String(w.active);
      tabStrip.innerHTML = tabsHtml(w);
      sbFaces(w);
      if (focused) (tabStrip.querySelector(`[data-id="${focused}"]`) || tabStrip.querySelector('.active'))?.focus({ preventScroll: true });
      if (changed) fitTabs();
    }
    for (const [id, available] of [['#sbBack', w.back], ['#sbFwd', w.fwd]]) {
      const button = $(id);
      button.classList.toggle('off', !available); button.disabled = !available;
    }
    const loadError = w.loadError || '';
    if ($('#sbLoadError').textContent !== loadError) $('#sbLoadError').textContent = loadError;
    const front = (w.tabs || []).find((t) => t.id === w.active) || {}, busy = !!front.loading && !w.out;
    const rb = $('#sbReload');       // reload, or stop while the page is loading
    rb.classList.toggle('stop', busy); rb.title = busy ? 'Stop loading this page' : 'Reload (Ctrl+R)'; rb.setAttribute('aria-label', busy ? 'Stop' : 'Reload');
    surfBar.classList.toggle('loading', busy);
    // what kind of page it is, at the start of the address bar: the start page (a search), a secure page, one that isn't, or one open in the PC's browser
    const raw = w.url || '', isHome = /^drift:\/\/home\//i.test(raw) || !raw;
    const chip = loadError ? ['warn', '', loadError]
      : w.out ? ['ext', `In ${w.out}`, `Open in ${w.out}`] : isHome ? ['search', '', 'Search the web or type an address']
      : /^drift:/i.test(raw) ? ['drift', 'Drift', 'One of Surf\'s own pages']
      : /^https:/i.test(raw) ? ['lock', '', 'Connection is secure'] : /^http:/i.test(raw) ? ['warn', 'Not secure', 'Your connection to this site is not secure'] : ['search', '', ''];
    const ck = chip.join('|') + '|' + (w.canPage && !w.stream && !w.hub ? 1 : 0);
    if (ck !== sbChipKey) { sbChipKey = ck; const c = $('#sbChip'); const can = !!(w.canPage && !w.stream && !w.hub); c.className = 'sbChip' + (chip[0] === 'warn' ? ' warn' : chip[0] === 'ext' || chip[0] === 'drift' ? ' ext' : '') + (can ? ' can' : '') + (!sitePop.hidden ? ' lit' : ''); c.innerHTML = SB_CHIP[chip[0]] + (chip[1] ? `<span>${esc(chip[1])}</span>` : ''); c.ariaLabel = can ? `Site information, ${chip[2]}` : chip[2]; c.title = can ? `${chip[2]} · Click for site info` : chip[2]; }
    const ob = $('#sbOut');       // open the page in the PC's own browser: for the host, when there is one
    ob.hidden = !!w.stream || !w.ext;
    ob.title = w.out ? `Open in ${w.out}: close its window to come back to Surf` : `Open this page in ${w.ext || 'your browser'} (for sign-ins Surf can't do, like Google). Friends watch it but can't click in it`;
    ob.classList.toggle('off', !!w.out);
    ob.disabled = !!w.out;
    $('#sbPick').hidden = !!w.stream || !!w.out || !(S.share || {}).adblock || isHome;       // uBlock Origin's element picker: the host's own, with blocking on, on a web page
    const mb = $('#sbMirror');       // show the page on every other monitor too: this PC's own browser, with more than one monitor
    mb.hidden = !!w.stream || !((S.screens || 0) > 1);
    mb.classList.toggle('lit', !!S.surfMirror);
    mb.ariaPressed = String(!!S.surfMirror);
    const unit = S.windowed ? 'window' : 'monitor', units = S.windowed ? 'windows' : 'monitors';
    mb.title = w.gpu ? (S.surfMirror ? `Surf is on every ${unit}, each on a tab of its own. Click to stop` : `Show Surf on every ${unit}: they start on this tab, and each can pick its own`)
      : S.surfMirror ? `Showing this page on your other ${units} too. Click to stop` : `Show this page on your other ${units} too`;
    const pb = $('#sbPin');
    pb.hidden = !!S.windowed || (w.stream && typeof w.surfPin !== 'boolean');
    const pinned = surfPinned();
    pb.classList.toggle('lit', pinned);
    pb.ariaPressed = String(pinned);
    pb.title = w.hub ? (pinned ? 'Unpin Surf bar for everyone in the room' : 'Pin Surf bar for everyone in the room')
      : pinned ? 'Unpin Surf bar (auto-hide in full screen)' : 'Keep the Surf bar pinned across the top';
    syncSbShaders();
    const u = $('#sbUrl'), url = /^drift:\/\/home\//i.test(w.url || '') ? '' : w.url || '';       // Drift's start page: an empty box to type in
    if (document.activeElement !== u && u.value !== url) u.value = url;
    const view = $('#sbUrlView'), pretty = w.out ? '' : sbPretty(url);
    if (view.dataset.k !== pretty) { view.dataset.k = pretty; view.innerHTML = pretty; }
    $('#sbOmni').classList.toggle('pretty', !!pretty);
    // what only this PC's own Surf has (web.js ownView): the star, the zoom, the downloads, bookmarks bar, Ctrl+F's count and the search engine
    const own = !w.stream && !w.hub;
    const star = $('#sbStar');
    star.hidden = !own || !w.canStar; star.classList.toggle('lit', !!w.star);
    star.title = w.star ? 'Remove this bookmark (Ctrl+D)' : 'Bookmark this page (Ctrl+D)';
    star.ariaPressed = String(!!w.star);
    const zb = $('#sbZoom'), z = +w.zoom || 100;
    zb.hidden = !own || z === 100; zb.lastElementChild.textContent = z + '%';
    u.placeholder = own && w.engine ? `Search ${w.engine} or type a web address` : 'Search or type a web address';
    surfBar.classList.toggle('has-bm', !!(own && w.bmBar));
    syncBmBar(own && w.bmBar ? (w.bookmarks || []) : null);
    if (!sitePop.hidden) { if (!own || !w.canPage) closeSitePop(); else drawSitePop(); }
    syncDl(own ? w.dl : null, w);
    syncExt(own ? (w.exts || []) : null);
    syncFind(own ? w.find : null);
  }
  // ---- optional bookmarks bar beneath the toolbar (Ctrl+Shift+B) ----
  function syncBmBar(list) {
    if (list === null) { bmEl.hidden = true; bmKey = ''; return; }
    bmEl.hidden = false;
    const k = JSON.stringify(list);
    if (k === bmKey) return;
    bmKey = k;
    if (!list.length) {
      bmEl.innerHTML = '<span class="bmEmpty">Press Ctrl+D or the star in the address bar to add bookmarks here</span><button class="bmManage" data-bm-all="1">Manage bookmarks</button>';
      return;
    }
    bmEl.innerHTML = list.map((b) => {
      const name = String(b.t || b.u).trim(), host = (() => { try { return new URL(b.u).hostname.replace(/^www\./, ''); } catch { return name; } })();
      let h = 0; for (const ch of (host || name)) h = (h * 31 + ch.codePointAt(0)) % 360;
      const fav = b.icon && /^data:image\/png;base64,/.test(b.icon) ? `<span class="bmFav"><img src="${b.icon}" alt=""></span>` : `<span class="bmFav" style="--h:${h}">${esc(([...(host || name || '?')][0] || '?').toUpperCase())}</span>`;
      return `<button class="bmItem" data-bmid="${b.id}" data-u="${esc(b.u)}" title="${esc(b.t ? b.t + '\n' + b.u : b.u)}">${fav}<span>${esc(name)}</span></button>`;
    }).join('') + '<button class="bmManage" data-bm-all="1" title="Manage bookmarks (Ctrl+Shift+O)">Manage</button>';
  }
  bmEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-bm-all]')) { surf('bookmarks'); surfHideSoon(300); return; }
    const b = e.target.closest('.bmItem');
    if (!b) return;
    const nt = e.ctrlKey || e.metaKey || e.shiftKey;
    surf('go', { text: b.dataset.u, newTab: nt, behind: (e.ctrlKey || e.metaKey) && !e.shiftKey });
    toPage(); surfHideSoon(300);
  });
  bmEl.addEventListener('auxclick', (e) => {
    const b = e.target.closest('.bmItem');
    if (b && e.button === 1) { e.preventDefault(); surf('go', { text: b.dataset.u, newTab: true, behind: true }); }
  });
  driftMenu.on('#sbMarks .bmItem', (b) => {
    const id = +b.dataset.bmid, u = b.dataset.u;
    return [
      { label: 'Open', act: () => { surf('go', { text: u }); toPage(); } },
      { label: 'Open in new tab', act: () => surf('go', { text: u, newTab: true, behind: true }) },
      { label: 'Copy address', act: () => api.cmd({ type: 'clip', text: u }) },
      { sep: true },
      { label: 'Manage bookmarks', key: 'Ctrl+Shift+O', act: () => surf('bookmarks') },
      { label: 'Delete bookmark', danger: true, act: () => surf('bm-del', { id }) },
    ];
  });
  driftMenu.on('#sbMarks', () => {
    const w = S.web || {};
    return [
      { label: w.star ? 'Remove bookmark' : 'Bookmark this page', key: 'Ctrl+D', off: !w.canStar, act: () => surf('bookmark') },
      { label: 'Manage bookmarks', key: 'Ctrl+Shift+O', act: () => surf('bookmarks') },
      { sep: true },
      { label: 'Hide bookmarks bar', key: 'Ctrl+Shift+B', act: () => surf('bm-bar') },
    ];
  });
  // ---- Site Info popover (clicking the lock / Not secure chip in the address bar) ----
  function drawSitePop() {
    const w = S.web || {}, u = w.url || '', sec = /^https:/i.test(u);
    let host = u; try { host = new URL(u).hostname || u; } catch {}
    const z = +w.zoom || 100, adOn = !!(S.share || {}).adblock;
    sitePop.innerHTML = `<div class="spHead"><span class="spBadge${sec ? '' : ' warn'}">${sec ? SB_CHIP.lock : SB_CHIP.warn}</span>`
      + `<div class="spTitle"><b>${esc(host)}</b><small>${sec ? 'Connection is secure (HTTPS)' : 'Connection is not secure (HTTP)'}</small></div></div>`
      + `<div class="spRow"><span>Zoom</span><span class="spZoom"><button data-sp="z-1" aria-label="Zoom out" title="Zoom out">−</button><span data-sp="z0" title="Reset zoom">${z}%</span><button data-sp="z1" aria-label="Zoom in" title="Zoom in">+</button></span></div>`
      + `<button class="spBtn" data-sp="mute">${w.muted ? SB_MUTED : SB_AUDIO}<span>${w.muted ? 'Unmute this tab' : 'Mute this tab'}</span></button>`
      + (adOn ? `<button class="spBtn" data-sp="pick">${glyph("pick")}<span>Block an element on this page</span></button>` : '')
      + `<button class="spBtn danger" data-sp="clear">${glyph("trash")}<span>Clear cookies &amp; site data</span></button>`
      + `<button class="spBtn" data-sp="settings">${sbPageIcon('settings')}<span>Surf settings</span></button>`;
    const o = $('#sbOmni');
    sitePop.style.left = Math.max(8, o.offsetLeft) + 'px';
  }
  function closeSitePop() { if (sitePop.hidden) return; sitePop.hidden = true; $('#sbChip').classList.remove('lit'); }
  $('#sbChip').addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const w = S.web || {};
    if (w.stream || w.hub || !w.canPage) { $('#sbUrl').focus(); return; }
    if (!sitePop.hidden) { closeSitePop(); return; }
    closeDlPop(); sugHide();
    drawSitePop(); sitePop.hidden = false; $('#sbChip').classList.add('lit'); surfBar.classList.add('show');
  });
  sitePop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sp]');
    if (!b) return;
    const op = b.dataset.sp;
    if (op === 'z-1') surf('zoom', { n: -1 });
    else if (op === 'z0') surf('zoom', { n: 0 });
    else if (op === 'z1') surf('zoom', { n: 1 });
    else if (op === 'mute') surf('mute');
    else if (op === 'pick') { closeSitePop(); surf('pick'); surfHideSoon(300); }
    else if (op === 'clear') { closeSitePop(); surf('clear-site'); surfHideSoon(300); }
    else if (op === 'settings') { closeSitePop(); surf('settings'); surfHideSoon(300); }
  });
  addEventListener('pointerdown', (e) => { if (!sitePop.hidden && !e.target.closest('#sbSitePop, #sbChip, #driftMenu, #driftMenuCover')) closeSitePop(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sitePop.hidden) { e.stopPropagation(); closeSitePop(); } }, true);
  // ---- the downloads button: a ring round it while files are coming, a dot when one has finished and not been looked at, and
  // its list of the latest (web.js dlSummary). A download starting brings the bar down with the list open, for a few seconds. ----
  let dlPopSeen = null, dlPopTimer = null;
  const dlPop = $('#sbDlPop');
  const fmtBytes = (n) => { n = +n || 0; if (n < 1024) return n + ' B'; const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < 3); return (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)) + ' ' + u[i]; };
  const fmtLeft = (s) => { s = Math.max(1, Math.round(s)); return s < 60 ? s + ' s left' : s < 3600 ? Math.round(s / 60) + ' min left' : Math.floor(s / 3600) + ' h ' + Math.round((s % 3600) / 60) + ' min left'; };
  const DL_ICO = { pause: 'pause', resume: 'play', cancel: 'close', show: 'folder', retry: 'reload' };
  const dlBtn = (op, title) => `<button data-dop="${op}" title="${title}" aria-label="${title}">${glyph(DL_ICO[op])}</button>`;
  function dlStatus(d) {
    if (d.state === 'completed') return d.gone ? 'Deleted' : fmtBytes(d.total) + ' · Done';
    if (d.state === 'cancelled') return 'Cancelled';
    if (d.state === 'interrupted') return 'Failed';
    const of = d.total ? `${fmtBytes(d.got)} of ${fmtBytes(d.total)}` : fmtBytes(d.got);
    if (d.state === 'paused') return 'Paused · ' + of;
    return of + (d.total && d.speed > 0 ? ' · ' + fmtLeft((d.total - d.got) / d.speed) : '');
  }
  function drawDlPop(d) {
    let h = `<div class="dpHead"><b>Recent downloads</b>${dlBtn('show', 'Open downloads folder').replace('data-dop="show"', 'data-dop="folder"')}</div><div class="dpList">`;
    for (const x of d.list) {
      const going = x.state === 'progressing' || x.state === 'paused', ok = x.state === 'completed' && !x.gone, bad = !going && !ok;
      const ext = ((x.name.match(/\.([a-z0-9]{1,5})$/i) || [])[1] || 'file').toUpperCase().slice(0, 4);
      let hue = 0; for (const ch of ext) hue = (hue * 31 + ch.codePointAt(0)) % 360;
      const btns = going ? (x.state === 'paused' ? dlBtn('resume', 'Resume') : dlBtn('pause', 'Pause')) + dlBtn('cancel', 'Cancel') : ok ? dlBtn('show', 'Show in folder') : dlBtn('retry', 'Download again');
      h += `<div class="dpItem${ok ? ' ok' : ''}${bad ? ' bad' : ''}" data-id="${x.id}" ${ok ? 'title="Open"' : ''}><span class="dpIco" style="--h:${hue}">${esc(ext)}</span>`
        + `<span class="dpMid"><b>${esc(x.name)}</b><small>${esc(dlStatus(x))}</small>${going ? `<i class="dpBar${x.state === 'paused' ? ' paused' : ''}${x.total ? '' : ' unknown'}"><i style="width:${x.total ? Math.min(100, x.got / x.total * 100) : 0}%"></i></i>` : ''}</span>`
        + `<span class="dpBtns">${btns}</span></div>`;
    }
    h += `</div><button class="dpAll" data-dop="all">Show all downloads<kbd>Ctrl+J</kbd></button>`;
    dlPop.innerHTML = h;
  }
  function openDlPop(brief) {
    const d = (S.web || {}).dl;
    if (!d) return;
    closeSitePop(); closeExtPop();
    drawDlPop(d); dlPop.hidden = false; $('#sbDl').classList.add('lit');
    surfBar.classList.add('show');
    surf('dl', { op: 'seen' });
    clearTimeout(dlPopTimer);
    if (brief) dlPopTimer = setTimeout(function later() { if (dlPop.matches(':hover')) { dlPopTimer = setTimeout(later, 1500); return; } closeDlPop(); surfHideSoon(); }, 5000);
  }
  function closeDlPop() { if (dlPop.hidden) return; clearTimeout(dlPopTimer); dlPop.hidden = true; $('#sbDl').classList.remove('lit'); }
  function syncDl(d, w) {
    const b = $('#sbDl');
    b.hidden = !d;
    if (!d) { closeDlPop(); return; }
    b.classList.toggle('going', d.going > 0); b.classList.toggle('unknown', d.going > 0 && d.pct < 0);
    b.classList.toggle('done', d.done > 0 && !d.going);
    b.style.setProperty('--p', d.going ? Math.round(Math.max(0, d.pct) * 100) : 0);
    b.title = d.going ? `${d.going} download${d.going > 1 ? 's' : ''} in progress` : d.done ? 'Downloads: finished' : 'Downloads';
    if (dlPopSeen === null) dlPopSeen = d.pop;       // (what had started before this window opened doesn't pop up)
    else if (d.pop !== dlPopSeen) { dlPopSeen = d.pop; if (w.open && w.key === me.key) openDlPop(true); }
    if (!dlPop.hidden) drawDlPop(d);
  }
  $('#sbDl').addEventListener('click', () => { if (dlPop.hidden) openDlPop(false); else closeDlPop(); });
  dlPop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-dop]'), row = e.target.closest('[data-id]');
    if (b) {
      const op = b.dataset.dop;
      if (op === 'all') { closeDlPop(); surf('downloads'); surfHideSoon(300); return; }
      if (op === 'folder') { surf('dl', { id: 0, op: 'folder' }); return; }
      if (row) surf('dl', { id: +row.dataset.id, op });
      return;
    }
    if (row && row.classList.contains('ok')) { surf('dl', { id: +row.dataset.id, op: 'open' }); closeDlPop(); surfHideSoon(300); }
  });
  driftMenu.on('#sbDlPop .dpItem', (r) => {
    const id = +r.dataset.id, d = ((S.web || {}).dl || { list: [] }).list.find((x) => x.id === id);
    if (!d) return [];
    const ok = d.state === 'completed' && !d.gone, going = d.state === 'progressing' || d.state === 'paused';
    return [
      { label: 'Open', off: !ok, act: () => surf('dl', { id, op: 'open' }) },
      { label: 'Show in folder', off: !ok, act: () => surf('dl', { id, op: 'show' }) },
      { sep: true },
      { label: 'Copy download link', act: () => surf('dl', { id, op: 'copy' }) },
      going ? { label: 'Cancel', act: () => surf('dl', { id, op: 'cancel' }) } : { label: 'Remove from list', act: () => surf('dl', { id, op: 'remove' }) },
    ];
  });
  addEventListener('pointerdown', (e) => { if (!dlPop.hidden && !e.target.closest('#sbDlPop, #sbDl, #driftMenu, #driftMenuCover')) closeDlPop(); }, true);

  // ---- Extensions toolbar button & popup host (host Surf only) ----
  const extPop = $('#sbExtPop');
  let extPopList = [], extPopView = null;
  function closeExtPop() {
    if (extPop.hidden) return;
    extPop.hidden = true;
    extPop.classList.remove('viewing');
    extPop.innerHTML = '';
    extPopView = null;
    $('#sbExt').classList.remove('lit');
  }
  function drawExtPop() {
    if (extPopView) {
      const x = extPopView;
      extPop.classList.add('viewing');
      extPop.innerHTML = `<div class="epHead"><button type="button" data-ep="back" title="Back" aria-label="Back">${glyph('back')}</button><b>${esc(x.name)}</b>`
        + (x.optionsUrl ? `<button type="button" data-ep="opt" title="Options" aria-label="Options">${glyph('settings')}</button>` : '')
        + `<button type="button" data-ep="close" title="Close" aria-label="Close">${glyph('close')}</button></div>`
        + `<webview class="epView" partition="persist:web" src="${esc(x.popupUrl)}"></webview>`;
      return;
    }
    extPop.classList.remove('viewing');
    let h = `<div class="epHead"><b>Extensions</b></div>`;
    if (!extPopList.length) {
      h += `<div class="epEmpty">No user extensions loaded yet. Install SponsorBlock, Dark Reader, or any Chrome extension from Manage extensions.</div>`;
    } else {
      h += `<div class="epList">`;
      for (const x of extPopList) {
        let hue = 0; for (const ch of String(x.name || '')) hue = (hue * 31 + ch.codePointAt(0)) % 360;
        const ico = x.icon ? `<span class="epIco" style="background:rgba(255,255,255,.08)"><img src="${esc(x.icon)}" alt=""></span>`
          : `<span class="epIco" style="--h:${hue}">${esc(([...(x.name || '?')][0] || '?').toUpperCase())}</span>`;
        h += `<div class="epItem${x.popupUrl ? ' can' : ''}" data-eid="${esc(x.id)}" title="${x.popupUrl ? 'Open popup' : esc(x.name)}">${ico}<span class="epName">${esc(x.name)}</span>`
          + (x.optionsUrl ? `<button class="epOpt" type="button" data-ep="opt-row" data-url="${esc(x.optionsUrl)}" title="Options" aria-label="Options">${glyph('settings')}</button>` : '')
          + `</div>`;
      }
      h += `</div>`;
    }
    h += `<button class="dpAll" type="button" data-ep="manage">Manage extensions</button>`;
    extPop.innerHTML = h;
  }
  function openExtPop() {
    closeSitePop(); closeExtPop(); closeDlPop();
    extPopView = null;
    drawExtPop();
    extPop.hidden = false;
    $('#sbExt').classList.add('lit');
    surfBar.classList.add('show');
  }
  function syncExt(list) {
    const b = $('#sbExt');
    b.hidden = list === null;
    if (list === null) { closeExtPop(); extPopList = []; return; }
    extPopList = list;
    b.title = list.length ? `Extensions (${list.length} active)` : 'Extensions';
    if (!extPop.hidden && !extPopView) drawExtPop();
  }
  $('#sbExt').addEventListener('click', () => { if (extPop.hidden) openExtPop(); else closeExtPop(); });
  extPop.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ep]');
    if (btn) {
      const op = btn.dataset.ep;
      if (op === 'manage') { closeExtPop(); surf('extensions'); surfHideSoon(300); return; }
      if (op === 'back') { extPopView = null; drawExtPop(); return; }
      if (op === 'close') { closeExtPop(); surfHideSoon(); return; }
      if (op === 'opt' && extPopView && extPopView.optionsUrl) { const u = extPopView.optionsUrl; closeExtPop(); surf('ext-open', { url: u }); surfHideSoon(300); return; }
      if (op === 'opt-row' && btn.dataset.url) { const u = btn.dataset.url; closeExtPop(); surf('ext-open', { url: u }); surfHideSoon(300); return; }
      return;
    }
    const row = e.target.closest('.epItem[data-eid]');
    if (row) {
      const x = extPopList.find((it) => it.id === row.dataset.eid);
      if (x && x.popupUrl) { extPopView = x; drawExtPop(); }
      else if (x && x.optionsUrl) { closeExtPop(); surf('ext-open', { url: x.optionsUrl }); surfHideSoon(300); }
    }
  });
  addEventListener('pointerdown', (e) => { if (!extPop.hidden && !e.target.closest('#sbExtPop, #sbExt, #driftMenu, #driftMenuCover')) closeExtPop(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !extPop.hidden) { e.stopPropagation(); closeExtPop(); surfHideSoon(); } }, true);

  // ---- Ctrl+F: the find box (web.js find). It stays put while the bar comes and goes, until Esc or its ✕ ----
  const findEl = $('#sbFind'), findQ = $('#sbFindQ'), findMcBtn = $('#sbFindMc');
  let findT = null, findMc = false;
  const doFind = (dir) => { clearTimeout(findT); surf('find', { text: findQ.value, dir, matchCase: findMc }); };
  function openFind(dir) {
    const w = S.web || {};
    if (w.stream || w.hub) { toast('Find in page is in your own Surf, not on the room\'s Surf stream.'); return; }
    if (dir && !findEl.hidden && findQ.value) { doFind(dir); return; }
    if (webEl) webEl.blur();
    findEl.hidden = false; findQ.focus(); findQ.select();
    if (findQ.value) doFind(dir || 'next');
  }
  function closeFind(back = true) {
    if (findEl.hidden) return;
    findEl.hidden = true; clearTimeout(findT);
    surf('find', { stop: true });
    if (back) toPage();
  }
  function syncFind(f) {
    if (!document.body.classList.contains('surfing') || (S.web || {}).stream || (S.web || {}).hub) { closeFind(false); return; }
    if (findEl.hidden) return;
    const n = $('#sbFindN'), q = findQ.value;
    n.textContent = !q || f?.q !== q ? '' : f.of ? `${f.n}/${f.of}` : 'No matches';
    findEl.classList.toggle('none', !!q && !!f && f.q === q && !f.of);
  }
  findQ.addEventListener('input', () => { syncFind(null); clearTimeout(findT); findT = setTimeout(() => doFind('next'), 120); });
  findQ.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeFind(); return; }
    if (e.key === 'Enter' || e.key === 'F3' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g')) { e.preventDefault(); clearTimeout(findT); doFind(e.shiftKey ? 'prev' : 'next'); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); findQ.select(); }
  });
  findMcBtn.addEventListener('click', () => {
    findMc = !findMc;
    findMcBtn.classList.toggle('on', findMc);
    findMcBtn.setAttribute('aria-pressed', String(findMc));
    if (findQ.value) doFind('next');
    findQ.focus();
  });
  $('#sbFindDown').addEventListener('click', () => doFind('next'));
  $('#sbFindUp').addEventListener('click', () => doFind('prev'));
  $('#sbFindX').addEventListener('click', () => closeFind());

  // ---- the address bar's suggestions as it's typed into: a search first, then open tabs, Surf pages, bookmarks and history (web.js suggest) ----
  const sugEl = $('#sbSuggest');
  let sugList = [], sugAt = 0, sugT = null;
  const SUG_ICO = { search: SB_CHIP.search, mark: sbPageIcon('bookmarks'), page: sbPageIcon('history'), tab: SB_GLOBE, drift: SB_CHIP.drift };
  function sugHide() { sugEl.hidden = true; sugList = []; sugAt = 0; }
  function sugDraw() {
    const v = $('#sbUrl').value.trim(), w = S.web || {};
    if (!v || document.activeElement !== $('#sbUrl')) { sugHide(); return; }
    const rows = [{ search: true, t: v }, ...sugList];
    sugAt = Math.min(sugAt, rows.length - 1);
    sugEl.innerHTML = rows.map((r, i) => {
      const ico = r.search ? SUG_ICO.search : r.tab ? SUG_ICO.tab : r.page ? sbPageIcon(r.page) : r.mark ? SUG_ICO.mark : SUG_ICO.page;
      const body = r.search ? `<b>${esc(r.t)}</b><em>${/^[^\s/]+\.[^\s/.]{2,}(\/\S*)?$/.test(r.t) ? 'Go to this address' : `Search ${esc(w.engine || 'the web')}`}</em>`
        : `<b>${esc(r.t || r.u)}</b><em>${esc(r.u.replace(/^https?:\/\/(www\.)?/i, ''))}</em>${r.tab ? '<span class="sgTag">Switch to tab</span>' : ''}`;
      return `<div class="sgRow${i === sugAt ? ' on' : ''}" data-i="${i}" role="option" aria-selected="${i === sugAt}"><span class="sgIco">${ico}</span>${body}</div>`;
    }).join('');
    const o = $('#sbOmni');       // under the address box, as wide as it
    sugEl.style.left = o.offsetLeft + 'px'; sugEl.style.width = o.offsetWidth + 'px';
    sugEl.hidden = false;
    sugEl._rows = rows;
  }
  function sugGo(i, opts = {}) {
    const r = (sugEl._rows || [])[i];
    if (!r) return false;
    if (r.tab && !opts.newTab) surf('tab', { id: r.tab });
    else surf('go', { text: r.search ? r.t : r.u, newTab: !!opts.newTab, behind: !!opts.behind });
    sugHide(); $('#sbUrl').blur(); toPage(); surfHideSoon();
    return true;
  }
  $('#sbUrl').addEventListener('input', () => {
    const w = S.web || {}, v = $('#sbUrl').value.trim();
    sugAt = 0;
    if (w.stream || w.hub || !v) { sugHide(); return; }
    sugDraw();
    clearTimeout(sugT); sugT = setTimeout(() => surf('suggest', { text: v }), 60);
  });
  $('#sbUrl').addEventListener('blur', () => setTimeout(sugHide, 150));
  sugEl.addEventListener('mousedown', (e) => e.preventDefault());       // (the address box keeps its focus)
  sugEl.addEventListener('click', (e) => { const r = e.target.closest('[data-i]'); if (r) sugGo(+r.dataset.i, { newTab: e.ctrlKey || e.metaKey || e.shiftKey, behind: (e.ctrlKey || e.metaKey) && !e.shiftKey }); });
  sugEl.addEventListener('auxclick', (e) => { const r = e.target.closest('[data-i]'); if (r && e.button === 1) { e.preventDefault(); sugGo(+r.dataset.i, { newTab: true, behind: true }); } });
  sugEl.addEventListener('mousemove', (e) => { const r = e.target.closest('[data-i]'); if (r && +r.dataset.i !== sugAt) { sugAt = +r.dataset.i; for (const el of sugEl.children) el.classList.toggle('on', +el.dataset.i === sugAt); } });

  // ---- the ⋮ menu: Surf's pages, tools, and recently closed tabs, as a browser's has them ----
  $('#sbMenu').addEventListener('click', (e) => {
    const w = S.web || {}, own = !w.stream && !w.hub, r = e.currentTarget.getBoundingClientRect(), z = +w.zoom || 100;
    const closed = own && Array.isArray(w.closed) ? w.closed : [];
    const recentItems = closed.length > 1 ? closed.slice(0, 4).map((c, idx) => ({ label: `Reopen “${String(c.t || c.u).slice(0, 32)}”`, key: idx === 0 ? 'Ctrl+Shift+T' : '', act: () => surf('reopen', { index: idx }) }))
      : [{ label: closed[0] ? `Reopen “${String(closed[0].t || closed[0].u).slice(0, 32)}”` : 'Reopen closed tab', key: 'Ctrl+Shift+T', off: own && !closed.length, act: () => surf('reopen') }];
    driftMenu.open(r.right, r.bottom + 6, [
      { label: 'New tab', key: 'Ctrl+T', act: () => { surf('new'); $('#sbUrl').value = ''; $('#sbUrl').focus(); } },
      { label: 'Duplicate tab', act: () => surf('dup') },
      ...recentItems,
      { sep: true },
      { label: 'History', key: 'Ctrl+H', off: !own, act: () => surf('history') },
      { label: 'Downloads', key: 'Ctrl+J', off: !own, act: () => surf('downloads') },
      { label: 'Bookmarks', key: 'Ctrl+Shift+O', off: !own, act: () => surf('bookmarks') },
      { label: 'Extensions', off: !own, act: () => surf('extensions') },
      { label: w.bmBar ? 'Hide bookmarks bar' : 'Show bookmarks bar', key: 'Ctrl+Shift+B', off: !own, act: () => surf('bm-bar') },
      { label: w.star ? 'Remove bookmark' : 'Bookmark this page', key: 'Ctrl+D', off: !own || !w.canStar, act: () => surf('bookmark') },
      { sep: true },
      { label: 'Find in page…', key: 'Ctrl+F', off: !own, act: () => openFind() },
      { label: w.muted ? 'Unmute tab' : 'Mute tab', key: 'Ctrl+M', act: () => surf('mute') },
      { label: 'Zoom in', key: 'Ctrl++', act: () => surf('zoom', { n: 1 }) },
      { label: 'Zoom out', key: 'Ctrl+−', act: () => surf('zoom', { n: -1 }) },
      { label: own && z !== 100 ? `Reset zoom (${z}%)` : 'Reset zoom', key: 'Ctrl+0', act: () => surf('zoom', { n: 0 }) },
      { sep: true },
      { label: 'Print…', key: 'Ctrl+P', off: !own || !w.canPage, act: () => surf('print') },
      { label: 'Save page as…', key: 'Ctrl+S', off: !own || !w.canPage, act: () => surf('save-page') },
      { label: 'View page source', key: 'Ctrl+U', off: !own || !w.canPage, act: () => surf('source') },
      { label: 'Developer tools', key: 'F12', off: !own, act: () => surf('devtools') },
      { sep: true },
      window.DriftSysShaders ? { label: S.sysShader && S.sysShader !== 'off' ? `Shaders (${window.DriftSysShaders.get(S.sysShader).name})` : 'Quick shader menu', key: 'Alt+G', act: () => shaderQuickOpen() } : null,
      window.DriftSysShaders ? { label: 'Shader settings…', act: () => openShaderSettings() } : null,
      !$('#sbPin').hidden ? { label: (surfPinned() ? 'Auto-hide Surf bar' : 'Always show Surf bar') + (w.hub ? ' for everyone' : ''), act: toggleSurfPin } : null,
      { label: 'Settings', off: !own, act: () => surf('settings') },
    ]);
  });
  $('#sbStar').addEventListener('click', (e) => { e.preventDefault(); surf('bookmark'); });
  $('#sbZoom').addEventListener('click', (e) => { e.preventDefault(); surf('zoom', { n: 0 }); });
  // ---- tab strip: click, mute icon, close, middle-click close, double-click new tab, and drag-to-reorder ----
  let tabDrag = null, tabDragSkip = 0;
  const clearTabDrop = () => { for (const el of $$('#sbTabs .sbTab')) el.classList.remove('dragging', 'drop-before', 'drop-after'); };
  $('#sbTabs').addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('[data-x], [data-mute], [data-new]')) return;
    const b = e.target.closest('.sbTab[data-id]');
    if (!b) return;
    tabDrag = { id: +b.dataset.id, pinned: b.dataset.pin === '1', x0: e.clientX, active: false, el: b, to: -1 };
  });
  addEventListener('pointermove', (e) => {
    if (!tabDrag) return;
    if (!tabDrag.active) {
      if (Math.abs(e.clientX - tabDrag.x0) < 6) return;
      tabDrag.active = true;
      tabDrag.el.classList.add('dragging');
    }
    const all = [...$$('#sbTabs .sbTab')];
    for (const el of all) el.classList.remove('drop-before', 'drop-after');
    const peers = all.filter((el) => (el.dataset.pin === '1') === tabDrag.pinned);
    if (peers.length < 2) return;
    let target = peers[peers.length - 1], after = true;
    for (const el of peers) {
      const r = el.getBoundingClientRect();
      if (e.clientX < r.left + r.width / 2) { target = el; after = false; break; }
    }
    target.classList.add(after ? 'drop-after' : 'drop-before');
    const ti = all.indexOf(target), fi = all.indexOf(tabDrag.el);
    let to = after ? ti + 1 : ti;
    if (fi < to) to--;
    tabDrag.to = to;
  });
  addEventListener('pointerup', () => {
    if (!tabDrag) return;
    const d = tabDrag; tabDrag = null;
    clearTabDrop();
    if (d.active) {
      tabDragSkip = Date.now();
      if (d.to >= 0) surf('move-tab', { id: d.id, to: d.to });
    }
  });
  const tabClick = (e) => {
    if (Date.now() - tabDragSkip < 250) return;
    const b = e.target.closest('[data-id]');
    if (e.target.closest('[data-new]')) { surf('new'); $('#sbUrl').value = ''; $('#sbUrl').focus(); }
    else if (b && e.target.closest('[data-mute]')) { e.stopPropagation(); surf('mute', { id: +b.dataset.id }); }
    else if (b) surf(e.target.closest('[data-x]') ? 'close' : 'tab', { id: +b.dataset.id });
  };
  tabStrip.addEventListener('click', tabClick);
  $('#sbRail .sbAdd').addEventListener('click', tabClick);
  tabStrip.addEventListener('keydown', (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const tabs = tabStrip.children, i = Array.prototype.indexOf.call(tabs, e.target);
    if (i < 0) return;
    const next = { Home: 0, End: tabs.length - 1, ArrowLeft: (i + tabs.length - 1) % tabs.length, ArrowRight: (i + 1) % tabs.length }[e.key];
    if (typeof next !== 'number') return;
    e.preventDefault(); e.stopPropagation();
    tabs[next].focus();
  });
  $('#sbTabs').addEventListener('wheel', (e) => {
    const strip = e.currentTarget;
    if (e.ctrlKey || e.deltaX || strip.scrollWidth <= strip.clientWidth) return;
    e.preventDefault(); strip.scrollLeft += e.deltaY;
  }, { passive: false });
  $('#sbTabs').addEventListener('auxclick', (e) => { const b = e.target.closest('[data-id]'); if (b && e.button === 1) surf('close', { id: +b.dataset.id }); });       // middle click closes
  // ---- Back / Forward: click, long-press or right-click for tab history list, middle-click to open prev/next in new tab ----
  let navHistMode = 'menu', navHoldT = 0, navHoldSkip = 0;
  function askNavHist(dir, el, mode) {
    const w = S.web || {};
    if (w.stream || w.hub || el.classList.contains('off')) return;
    navHistMode = mode;
    const r = el.getBoundingClientRect();
    surf('nav-hist', { dir, x: r.left, y: r.bottom + 6 });
  }
  function openNavHistMenu(c) {
    const h = c.hist || { active: -1, entries: [] }, entries = h.entries || [], active = h.active;
    const list = c.dir === 'fwd' ? entries.filter((e) => e.index > active).slice(0, 12) : entries.filter((e) => e.index < active).reverse().slice(0, 12);
    if (!list.length) return;
    if (navHistMode === 'middle') { surf('nav-to', { index: list[0].index, newTab: true }); return; }
    driftMenu.open(c.x, c.y, [
      ...list.map((e) => ({ label: String(e.title || e.url).slice(0, 48), act: () => surf('nav-to', { index: e.index }) })),
      { sep: true },
      { label: 'Show full history', key: 'Ctrl+H', act: () => surf('history') },
    ]);
  }
  for (const [sel, dir] of [['#sbBack', 'back'], ['#sbFwd', 'fwd']]) {
    const el = $(sel);
    el.addEventListener('click', () => { if (Date.now() - navHoldSkip < 300) return; surf(dir); });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); askNavHist(dir, el, 'menu'); });
    el.addEventListener('pointerdown', (e) => { if (e.button !== 0 || el.classList.contains('off')) return; clearTimeout(navHoldT); navHoldT = setTimeout(() => { navHoldSkip = Date.now(); askNavHist(dir, el, 'menu'); }, 380); });
    el.addEventListener('pointerup', () => clearTimeout(navHoldT));
    el.addEventListener('pointerleave', () => clearTimeout(navHoldT));
    el.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); askNavHist(dir, el, 'middle'); } });
  }
  $('#sbReload').addEventListener('click', (e) => surf(e.currentTarget.classList.contains('stop') ? 'stop' : 'reload'));
  $('#sbReload').addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); surf('dup'); } });       // middle-click Reload duplicates tab
  $('#sbRail').addEventListener('dblclick', (e) => { if (e.target === e.currentTarget || e.target === tabStrip) { surf('new'); $('#sbUrl').value = ''; $('#sbUrl').focus(); } });
  $('#sbHome').addEventListener('click', () => surf('home'));
  $('#sbHome').addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); surf('new'); } });       // middle-click Home opens start page in new tab
  $('#sbOut').addEventListener('click', () => { surf('outside'); surfHideSoon(300); });
  $('#sbPick').addEventListener('click', () => { surf('pick'); surfHideSoon(300); });       // (out of the way: the picker covers the page)
  $('#sbMirror').addEventListener('click', () => api.patch({ surfMirror: !S.surfMirror }));
  $('#sbShaders').addEventListener('click', (e) => {
    if (e.shiftKey) { openShaderSettings(); return; }
    toggleShaderQuick();
  });
  $('#sbShaders').addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation();
    openShaderSettings();
  });
  $('#sbPin').addEventListener('click', toggleSurfPin);
  // The hub chat's quick box (chat.js) over Surf: 💬 in the chat overlay's corner (pressed again, it closes), or Enter pressed in
  // the page while nothing in it was taking typing (web.js "Enter"; main.js sends 'chat-quick'). Once the box closes, the keys
  // go back to the page.
  function quickOverSurf() {
    if ($('#chatOverlay').classList.contains('typing') || !window.chatUI || !window.chatUI.quick()) return;
    $('#coInput').addEventListener('blur', () => setTimeout(() => { if (document.body.classList.contains('surfing') && document.activeElement !== $('#coInput')) toPage(); }, 120), { once: true });
  }
  $('#coBtn').addEventListener('mousedown', (e) => e.preventDefault());       // (so pressing it doesn't first take the box's focus away)
  $('#coBtn').addEventListener('click', () => {
    if ($('#chatOverlay').classList.contains('typing')) { $('#coInput').value = ''; if (window.chatUI) window.chatUI.closeQuick(); return; }
    quickOverSurf();
  });
  const keyMods = (e) => [e.shiftKey && 'shift', e.ctrlKey && 'control', e.altKey && 'alt', e.metaKey && 'meta'].filter(Boolean);
  const toPage = () => { if (webEl) webEl.focus(); else if (vidEl) vidEl.focus(); else if (mirEl) mirEl.focus(); else if (gpuEl) gpuEl.focus(); };       // the keys go back to the page
  // Ctrl+L, Alt+D or F6 (see surf-keys.js): the bar comes down with the address picked, to type over
  function toBar() { if (webEl) webEl.blur(); closeSitePop(); surfBar.classList.add('show'); const u = $('#sbUrl'); u.focus(); u.select(); surfHideSoon(); }
  // Paste and go in the address bar's right-click menu
  $('#sbUrl').driftMenu = (_e, base) => {
    const w = S.web || {};
    if (w.stream || w.hub) return base;
    const out = base.slice(), idx = out.findIndex((x) => x && x.label === 'Paste');
    out.splice(idx >= 0 ? idx + 1 : out.length, 0, { label: 'Paste and go', act: () => { sugHide(); surf('paste-go'); $('#sbUrl').blur(); toPage(); surfHideSoon(); } });
    return out;
  };
  $('#sbOmni').addEventListener('click', (e) => {
    if (!e.target.closest('button, input')) $('#sbUrl').focus();
  });
  $('#sbUrl').addEventListener('focus', (e) => e.target.select());
  $('#sbUrl').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sugEl.hidden) { e.stopPropagation(); sugHide(); return; }       // Esc closes the suggestions first
    if (e.key === 'Escape') { e.stopPropagation(); e.target.blur(); syncSurfBar(); toPage(); surfHideSoon(); return; }       // the address as it was, and back to the page
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !sugEl.hidden) {
      e.preventDefault();
      const n = (sugEl._rows || []).length;
      if (n) { sugAt = (sugAt + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; sugDraw(); }
      return;
    }
    if (e.key === 'Enter' && !sugEl.hidden && sugAt > 0 && sugGo(sugAt, { newTab: e.altKey })) { e.preventDefault(); return; }       // a suggestion picked with the arrows
    const s = surfKey(e.key, keyMods(e));       // the browser's shortcuts work here too (Ctrl+T, Ctrl+W, Ctrl+Tab…)
    if (s && s.do === 'shader') { e.preventDefault(); e.target.blur(); toggleShaderQuick(); return; }
    if (s && (s.do === 'find' || s.do === 'find-next' || s.do === 'find-prev')) { e.preventDefault(); openFind(s.do === 'find-prev' ? 'prev' : s.do === 'find-next' ? 'next' : ''); return; }
    if (s && s.do !== 'url') { e.preventDefault(); surf(s.do, { n: s.n }); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    sugHide();
    let text = e.target.value.trim();
    if (e.ctrlKey && text && !/[\s.:/]/.test(text)) text = `https://www.${text}.com/`;       // Ctrl+Enter: quick .com completion
    surf('go', { text, newTab: e.altKey }); e.target.blur();
    toPage();
    surfHideSoon();
  });

  // The page's picture and sound travel straight between the PCs over WebRTC. The messages that set that up go through
  // main, over the watch-together connection. Friends outside the home network are found with a public STUN server.
  const rtcConf = (stun) => ({ iceServers: stun ? [{ urls: 'stun:stun.l.google.com:19302' }] : [] });
  const stereo = (sdp) => sdp.replace(/useinbandfec=1/g, 'useinbandfec=1;stereo=1;maxaveragebitrate=192000');       // it is a soundtrack, not a phone call
  const signal = (d, to) => api.cmd({ type: 'rtc', to, d });
  const isLocal = (id) => String(id).startsWith('local:');       // another of this PC's monitors, mirroring the page

  // -- sharing: one connection per friend, all fed by a single capture of the page --
  const pcs = new Map(), asks = new Map();
  let cap = null, capAudio = false, capStream = null, capHolders = 0;
  const capListeners = new Set();
  function notifyCap(st) {
    if (capStream === st) return;
    capStream = st || null;
    for (const fn of capListeners) { try { fn(capStream); } catch { /* ignore */ } }
  }
  function capture(needAudio) {
    if (cap && needAudio && !capAudio) {       // upgrade a local-only video capture once a remote friend joins
      const old = cap; cap = null; capAudio = false;
      const up = capture(true);
      up.then((st) => {
        const vt = st && st.getVideoTracks()[0];
        if (vt) for (const pc of pcs.values()) for (const s of pc.getSenders()) if (s.track && s.track.kind === 'video') s.replaceTrack(vt).catch(() => {});
        old.then((ost) => { if (ost) ost.getTracks().forEach((t) => t.stop()); });
      });
      return up;
    }
    if (!cap) {
      const el = pageEl(), withAudio = !!needAudio;
      capAudio = withAudio;
      const got = navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: withAudio ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false });
      const late = new Promise((_r, no) => setTimeout(() => no(new Error('no answer')), 2500));       // it has been known not to answer at all
      got.then((st) => { if (cap !== mine || pageEl() !== el) st.getTracks().forEach((t) => t.stop()); }, () => {});
      const mine = cap = Promise.race([got, late])
        .then((st) => {
          if (cap !== mine || pageEl() !== el) return null;
          if (st) {
            const vt = st.getVideoTracks()[0];
            if (vt) vt.addEventListener('ended', () => { if (cap === mine) { cap = null; capAudio = false; notifyCap(null); } }, { once: true });
            notifyCap(st);
          }
          return st;
        })
        .catch((e) => { console.log('the page could not be captured: ' + e.message); if (cap === mine) { cap = null; capAudio = false; notifyCap(null); } return null; });
    }
    return cap;
  }
  // Shared capture handle for renderer/sys-shaders.js so live WebGL shaders reuse the same single
  // getDisplayMedia stream as Surf mirroring instead of opening a duplicate 60 fps tab capture.
  window.driftWebCapture = {
    stream: () => capStream,
    acquire: () => {
      capHolders++;
      return pageEl() ? capture(false) : Promise.resolve(null);
    },
    release: () => {
      capHolders = Math.max(0, capHolders - 1);
      if (!pcs.size && !asks.size && capHolders === 0) uncapture();
    },
    onChange: (fn) => {
      if (typeof fn !== 'function') return () => {};
      capListeners.add(fn);
      return () => capListeners.delete(fn);
    },
  };
  // The order to offer video codecs in. Left alone, Chromium sends VP8, encoded on the processor, once for every friend. If
  // the graphics card can encode one of the H.264 kinds Chromium offers, that one goes first: on a PC with an NVIDIA card that
  // took a 1080p stream from about 0.7 of a processor core to about 0.45, at the same frame rate and size. Asked once; the
  // answer differs between H.264 kinds, so the one asked about is the one offered. null: no such kind, keep Chromium's order.
  let codecOrder = null;
  function videoCodecs() {
    if (!codecOrder) codecOrder = (async () => {
      const all = (RTCRtpReceiver.getCapabilities && RTCRtpReceiver.getCapabilities('video') || {}).codecs || [];
      const h264 = all.filter((c) => /^video\/h264$/i.test(c.mimeType) && /packetization-mode=1/.test(c.sdpFmtpLine || ''));
      for (const c of h264) {
        const r = await navigator.mediaCapabilities.encodingInfo({ type: 'webrtc', video: { contentType: `${c.mimeType};${c.sdpFmtpLine}`, width: 1920, height: 1080, bitrate: 8e6, framerate: 30 } }).catch(() => null);
        if (r && r.supported && r.powerEfficient) return [c, ...all.filter((x) => x !== c)];
      }
      return null;
    })().catch(() => null);
    return codecOrder;
  }
  function uncapture() { const c = cap; cap = null; capAudio = false; notifyCap(null); if (c) c.then((st) => { if (st) st.getTracks().forEach((t) => t.stop()); }); }
  function dropPeer(id) { asks.delete(id); const pc = pcs.get(id); if (pc) { pcs.delete(id); pc.close(); } if (!pcs.size && !asks.size && capHolders <= 0) uncapture(); }
  function dropPeers() { for (const id of [...pcs.keys(), ...asks.keys()]) dropPeer(id); uncapture(); }
  async function rtcHost(id, d) {
    if (d.type === 'bye') { dropPeer(id); return; }
    if (d.type === 'want') {       // a friend asks for the page (or another monitor, to mirror it)
      if (isLocal(id) && !S.surfMirror) return;
      dropPeer(id);
      if (!pageEl() || d.sid !== (S.web || {}).sid) return;       // not this page: they will ask again when they hear of the new one
      const my = {}, el = pageEl(); asks.set(id, my);
      const local = isLocal(id);
      let st = null;
      for (let i = 0; i < 8 && !st; i++) {       // a page that has only just appeared can't be captured straight away
        if (i) await new Promise((r) => setTimeout(r, 400));
        if (asks.get(id) !== my) return;
        st = await capture(!local);
        if (asks.get(id) !== my) return;
      }
      const codecs = await videoCodecs();
      if (asks.get(id) !== my) return;
      asks.delete(id);
      if (!st || pageEl() !== el) { if (!pcs.size && !asks.size && capHolders <= 0) uncapture(); return; }
      const stun = !local && !!(S.share || {}).internet, pc = new RTCPeerConnection(rtcConf(stun));
      pcs.set(id, pc); pc.early = [];
      for (const t of st.getTracks()) if (!local || t.kind !== 'audio') pc.addTrack(t, st);
      if (codecs) for (const tr of pc.getTransceivers()) if (tr.sender.track && tr.sender.track.kind === 'video') { try { tr.setCodecPreferences(codecs); } catch { /* Chromium's own order then */ } }
      pc.onicecandidate = (e) => { if (e.candidate) signal({ type: 'ice', c: e.candidate.toJSON() }, id); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && pcs.get(id) === pc) dropPeer(id); };       // they ask again
      const offer = await pc.createOffer();
      await pc.setLocalDescription({ type: 'offer', sdp: stereo(offer.sdp) });
      const out = pc.getSenders().find((x) => x.track && x.track.kind === 'video'), prm = out && out.getParameters();
      if (prm && prm.encodings && prm.encodings[0]) { prm.encodings[0].maxBitrate = local ? 25e6 : 8e6; out.setParameters(prm).catch(() => {}); }       // (between monitors of one PC there is room to spare)
      if (pcs.get(id) === pc) signal({ type: 'offer', sdp: pc.localDescription.sdp, sid: d.sid, stun }, id);
      return;
    }
    const pc = pcs.get(id);
    if (!pc) return;
    if (d.type === 'answer') { await pc.setRemoteDescription({ type: 'answer', sdp: String(d.sdp) }); for (const c of pc.early.splice(0)) pc.addIceCandidate(c).catch(() => {}); }
    else if (d.type === 'ice' && d.c) { if (pc.remoteDescription) await pc.addIceCandidate(d.c); else pc.early.push(d.c); }
  }

  // -- watching a hub's Surf stream (docs/plans/streams.md §4): the host's browser is a video here, and this PC's mouse, keyboard and
  // Surf bar go back over the connection's data channel. Set up from SDPs main.js passes on once chat.js has checked them; this
  // window's answer goes back to be signed. Relayed through the hub unless "Connect directly" is on. Once connected, the
  // certificate the host really used goes to chat.js to be checked against the one they signed. --
  let vidEl = null, gpc = null, gdc = null, gsid = '', gLive = false, gAsked = 0, gGood = 0, gCert = null, gGeneration = 0;
  function hangUp() { if (gpc) { const pc = gpc; gpc = null; gdc = null; pc.close(); api.cmd({ type: 'ss', do: 'state', state: '' }); } if (vidEl) vidEl.srcObject = null; }
  function ask() { hangUp(); gAsked = Date.now(); api.cmd({ type: 'surf', do: 'want' }); }
  setInterval(() => {       // no picture for a while (the host's capture restarted, the route failed…): ask again
    if (!vidEl || !gLive) return;
    const now = Date.now();
    if (gpc && gpc.connectionState === 'connected') gGood = now; else if (now - Math.max(gAsked, gGood) > 6000) ask();
  }, 2000);
  async function ssCert(pc, tries = 0) {
    // Relay stats can omit the certificate. Use the same DTLS fallback as
    // the sender and keep the retry deadline if neither source is available.
    const c = await window.driftRtc.remotePrint(pc).catch(() => null);
    if (gpc !== pc) return;
    if (c) { api.cmd({ type: 'ss', do: 'cert', ...c }); return; }
    if (tries < 40) { if (gpc === pc) setTimeout(() => ssCert(pc, tries + 1), 250); return; }
    if (gpc === pc) { console.log('surf stream: the host\'s certificate never showed: asking again'); ask(); }
  }
  async function ssRtc(d) {
    if (d.type === 'bye') { hangUp(); return; }
    if (!vidEl) return;
    if (d.type === 'offer') {
      hangUp();
      if (!gCert) gCert = RTCPeerConnection.generateCertificate({ name: 'ECDSA', namedCurve: 'P-256' });       // fresh each time this window starts watching
      const cert = await gCert;
      const pc = gpc = new RTCPeerConnection({ iceServers: Array.isArray(d.iceServers) ? d.iceServers : [], iceTransportPolicy: d.policy === 'all' ? 'all' : 'relay', certificates: [cert] });
      gGeneration++;
      pc.ontrack = (e) => {
        if (gpc !== pc || !vidEl) return;
        try { e.receiver.jitterBufferTarget = 0; } catch { /* older Chromium */ }       // as little delay as the network allows: clicks should feel close
        if (vidEl.srcObject !== e.streams[0]) vidEl.srcObject = e.streams[0];
      };
      pc.ondatachannel = (e) => {
        if (gpc !== pc) return;
        const dc = gdc = e.channel;
        dc.onopen = () => { if (gdc === dc) dc.send(JSON.stringify({ t: 'hello' })); };
        dc.onmessage = (ev) => { if (gdc !== dc || typeof ev.data !== 'string' || ev.data.length > 65536) return; let m = null; try { m = JSON.parse(ev.data); } catch { return; } api.cmd({ type: 'ss', do: 'dc', m }); };
      };
      pc.onicecandidate = (e) => { if (e.candidate && gpc === pc) api.cmd({ type: 'ss', do: 'signal', d: { c: e.candidate.toJSON() } }); };
      pc.onconnectionstatechange = () => { if (gpc !== pc) return; api.cmd({ type: 'ss', do: 'state', state: pc.connectionState }); if (pc.connectionState === 'connected') ssCert(pc); };
      pc.setRemoteDescription({ type: 'offer', sdp: String(d.sdp) }).catch(() => {});       // candidates that follow wait their turn behind this
      const ans = await pc.createAnswer();
      await pc.setLocalDescription({ type: 'answer', sdp: stereo(ans.sdp) });
      if (gpc === pc) api.cmd({ type: 'ss', do: 'signal', d: { sdp: { type: 'answer', sdp: pc.localDescription.sdp } } });
    } else if (d.type === 'ice' && d.c && gpc) await gpc.addIceCandidate(d.c).catch(() => {});
  }
  // To the host, over the data channel: this PC's mouse and keys over the picture, the Surf bar, where the pointer is (main.js sends them here)
  const ssSend = (m) => { if (gdc && gdc.readyState === 'open') { try { gdc.send(JSON.stringify(m)); } catch { /* closing */ } } };
  window.ssTest = async () => {       // (for main.js's checks)
    const r = { generation: gGeneration, video: vidEl ? vidEl.videoWidth + 'x' + vidEl.videoHeight : '', state: gpc ? gpc.connectionState : '', dc: gdc ? gdc.readyState : '', framesIn: 0, audioIn: 0 };
    const st = gpc ? await gpc.getStats() : new Map();
    for (const x of st.values()) {
      if (x.type === 'inbound-rtp' && x.kind === 'video') { r.framesIn = x.framesDecoded; r.bytesIn = x.bytesReceived; }
      if (x.type === 'inbound-rtp' && x.kind === 'audio') r.audioIn = x.bytesReceived;
      if (x.type === 'transport') { const pair = st.get(x.selectedCandidatePairId); if (pair) { const l = st.get(pair.localCandidateId), rc = st.get(pair.remoteCandidateId); r.path = `${l && l.candidateType} -> ${rc && rc.candidateType}`; } }
    }
    return r;
  };
  // -- the Broadcast scene (docs/plans/broadcast.md §5, §6; changed 2026-11-23). Picking the Share tab turns this screen
  // into a black grid with a tile for each broadcast in the hub: a still (a picture the broadcaster sends every 10 s, signed
  // by them) until it's watched. Watch fills the screen with it, with a slim bar along the top (Back, volume,
  // Stop watching); Back (or Esc) goes to the grid, where it plays on in its tile without reconnecting. With more than one
  // up, "Preview" plays one in its tile, so several can be watched side by side. Each one watched has its own connection,
  // set up from SDPs main.js passes on once chat.js has checked them; this window's answer goes back to be signed. Relayed
  // through the hub unless "Connect directly" is on. Once connected, the certificate the broadcaster really used goes to
  // chat.js to be checked against the one they signed. Your cursor only ever goes to a broadcaster from the full-screen view,
  // while the hub bar's cursor toggle is on, and is only a picture there: nothing you do here clicks or types on their PC. --
  const bcEl = $('#bcView'), bcGridEl = $('#bcGrid'), bcTopEl = $('#bcTop'), bcEmptyEl = $('#bcEmpty'), bcBarEl = $('#bcBar'), bcPtrBox = $('#bcPtrs');
  const bcTiles = new Map();       // broadcast id -> { id, el, img, vid, ph, note, foot, still (the stamp of the still shown), key (what its foot was drawn from) }
  const bcRx = new Map();       // broadcast id -> { pc, dc, early, gen, asked, good, vrx, stream }: the connection to each one watched here
  let bcOn = false, bcCertP = null, bcFull = '', bcList = [], bcHub = '', bcHost = false;
  const bcInfo = (id) => bcList.find((t) => t.bc === id) || null;
  const bcName = (t) => `${t.who} · ${t.title || (t.kind === 'window' ? 'A window' : 'A screen')}`;
  const remotePrint = (pc) => window.driftRtc.remotePrint(pc);       // the certificate the other end really used (rtc-cert.js)
  const bcCmd = (bc, d, more) => api.cmd({ type: 'bc', do: d, bc, ...more });
  const bcAct = (op, ...a) => api.chat(op, ...a).then((r) => { if (r && r.error) toast(r.error, 3200); return r || {}; }, (e) => { toast(String(e && e.message || e), 3200); return {}; });
  const bcWatch = (id, full) => bcAct('bcWatch', bcHub, id, me.key, !!full);
  const bcBack = () => bcAct('bcFull', '');
  // ---- one connection for each broadcast watched ----
  function bcRxFor(id) {
    let r = bcRx.get(id);
    if (!r) { r = { pc: null, dc: null, early: [], gen: 0, asked: Date.now(), good: 0, vrx: null, stream: null }; bcRx.set(id, r); }
    return r;
  }
  function bcDrop(id, r) {       // its connection closes (a new offer is on its way, or it's asked for again)
    r.vrx = null; r.stream = null;
    if (r.pc) { const pc = r.pc; r.pc = null; r.dc = null; pc.close(); bcCmd(id, 'state', { state: '' }); }
    const t = bcTiles.get(id); if (t) t.vid.srcObject = null;
    if (id === bcFull) bcDrawPtrs([]);
  }
  function bcHang(id) { const r = bcRx.get(id); if (!r) return; r.gen++; bcDrop(id, r); bcRx.delete(id); }
  function bcAsk(id, r) { console.log(`broadcast: no picture (${r.pc ? r.pc.connectionState : "no connection"}): asking again`); bcDrop(id, r); r.asked = Date.now(); bcCmd(id, 'want'); }
  setInterval(() => {       // no picture for a while (the monitors changed, the route failed…): ask again
    const now = Date.now();
    for (const [id, r] of bcRx) { if (r.pc && r.pc.connectionState === 'connected') r.good = now; else if (now - Math.max(r.asked, r.good) > 6000) bcAsk(id, r); }
  }, 2000);
  async function bcCheckCert(id, r, pc, tries = 0) {
    const c = await remotePrint(pc);
    if (r.pc !== pc) return;
    if (c) { bcCmd(id, 'cert', c); return; }
    if (tries < 40) { setTimeout(() => bcCheckCert(id, r, pc, tries + 1), 250); return; }
    bcAsk(id, r);       // a connection that can't be checked isn't kept
  }
  async function bcRtc(id, d) {
    if (d.type === 'bye') { bcHang(id); return; }
    const t = bcInfo(id), r = bcOn && t && t.live ? bcRxFor(id) : null;
    if (!r) return;       // only for one this screen is watching
    if (d.type === 'offer') {
      bcDrop(id, r);
      const gen = ++r.gen;
      r.early = [];       // its candidates come right behind it: held until the connection is ready for them
      if (!bcCertP) bcCertP = RTCPeerConnection.generateCertificate({ name: 'ECDSA', namedCurve: 'P-256' });       // fresh each time this screen's scene opens
      const cert = await bcCertP;
      if (gen !== r.gen || bcRx.get(id) !== r) return;       // a newer offer came while waiting, or it stopped
      const pc = r.pc = new RTCPeerConnection({ iceServers: Array.isArray(d.iceServers) ? d.iceServers : [], iceTransportPolicy: d.policy === 'all' ? 'all' : 'relay', certificates: [cert], bundlePolicy: 'max-bundle' });
      pc.ontrack = (e) => {
        if (r.pc !== pc) return;
        if (e.track.kind === 'video') { r.vrx = e.receiver; bcSoundSync(); }
        r.stream = e.streams[0];
        const tl = bcTiles.get(id); if (tl && tl.vid.srcObject !== r.stream) tl.vid.srcObject = r.stream;
      };
      pc.ondatachannel = (e) => {
        if (r.pc !== pc) return;
        const dc = r.dc = e.channel;
        dc.onmessage = (ev) => { if (r.dc !== dc || typeof ev.data !== 'string' || ev.data.length > 8192) return; let m = null; try { m = JSON.parse(ev.data); } catch { return; } bcCmd(id, 'dc', { m }); };
      };
      pc.onicecandidate = (e) => { if (e.candidate && r.pc === pc) bcCmd(id, 'signal', { d: { c: e.candidate.toJSON() } }); };
      pc.onconnectionstatechange = () => { if (r.pc !== pc) return; bcCmd(id, 'state', { state: pc.connectionState }); if (pc.connectionState === 'connected') bcCheckCert(id, r, pc); };
      await pc.setRemoteDescription({ type: 'offer', sdp: String(d.sdp) });
      for (const c of r.early.splice(0)) pc.addIceCandidate(c).catch(() => {});
      const ans = await pc.createAnswer();
      await pc.setLocalDescription({ type: 'answer', sdp: bcStereo(ans.sdp) });       // (the answer is signed as set, by chat.js)
      if (r.pc === pc) bcCmd(id, 'signal', { d: { sdp: { type: 'answer', sdp: pc.localDescription.sdp } } });
    } else if (d.type === 'ice' && d.c) {
      if (r.pc && r.pc.remoteDescription) await r.pc.addIceCandidate(d.c).catch(() => {}); else r.early.push(d.c);
    }
  }
  // A broadcast's sound is music and games, not a voice: ask for stereo Opus at a music bitrate (the receiver's fmtp is
  // what tells the sender it may send stereo).
  function bcStereo(sdp) {
    const pt = (/^a=rtpmap:(\d+) opus\/48000/mi.exec(sdp) || [])[1];
    if (!pt) return sdp;
    return sdp.replace(new RegExp(`^(a=fmtp:${pt} )([^\r\n]*)`, 'm'), (_m, a, b) => a + b.split(';').filter((x) => !/^(stereo|sprop-stereo|maxaveragebitrate)=/.test(x)).concat(['stereo=1', 'sprop-stereo=1', 'maxaveragebitrate=128000']).join(';'));
  }
  // Each one's sound plays from its own tile, at the volume set for that person's broadcasts (apart from their voice) and
  // Drift's master volume. While one fills the screen, only it is heard; in the grid, every one playing is.
  // The sound comes through the broadcaster's helper and arrives about 70–90 ms after the picture (spike A: av-sync.js),
  // so while there's sound the picture is held back 100 ms to match. Without sound it isn't, so nothing is later than it must be.
  const BC_AV_MS = 100;
  function bcSoundSync() {
    for (const [id, tl] of bcTiles) {
      const t = bcInfo(id), on = !!(bcOn && t && t.live && t.audio && (!bcFull || bcFull === id));
      tl.vid.muted = !on;
      if (on) tl.vid.volume = Math.max(0, Math.min(1, +t.vol || 0));
      const r = bcRx.get(id), rx = r && r.vrx;
      if (rx && 'jitterBufferTarget' in rx) { const want = t && t.audio ? BC_AV_MS : null; if (rx.jitterBufferTarget !== want) { try { rx.jitterBufferTarget = want; } catch { /* closing */ } } }
    }
  }
  // ---- the full-screen view: pointers and the bar (your cursor goes while the hub bar's cursor toggle is on) ----
  const bcSend = (m) => { const r = bcRx.get(bcFull); if (r && r.dc && r.dc.readyState === 'open') { try { r.dc.send(JSON.stringify(m)); } catch { /* closing */ } } };
  // where the picture is on the screen (it's letterboxed), and the mouse as fractions of the video frame
  function bcBox() {
    const tl = bcTiles.get(bcFull), v = tl && tl.vid, vw = v ? v.videoWidth : 0, vh = v ? v.videoHeight : 0;
    if (!vw || !vh) return null;
    const r = v.getBoundingClientRect(), k = Math.min(r.width / vw, r.height / vh), w = vw * k, h = vh * k;
    return { l: r.left + (r.width - w) / 2, t: r.top + (r.height - h) / 2, w, h };
  }
  const bcAt = (e) => { const b = bcBox(); if (!b) return null; const x = (e.clientX - b.l) / b.w, y = (e.clientY - b.t) / b.h; return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null; };
  let bcPtrAt = 0, bcPtrSent = false, bcPingAt = 0;
  const bcSharing = () => !!(bcFull && (bcInfo(bcFull) || {}).share);
  DriftColors.sampleVideo(video, () => {
    const active = S.palette === 'content' && !S.sharedVideo && videoOn() && !webUp && !bcOn && !mbOn && S.videoLeader === me.key;
    return active ? S.videoName || '' : null;
  }, msg => api.cmd(msg));
  // The "What's playing" colours: while the broadcast grid is on this screen, a small picture of the one watched full screen (or
  // the first one with a picture) every few seconds, to main.js (content-pic-in), which hands it to every window
  const bcPicCan = document.createElement('canvas'); bcPicCan.width = bcPicCan.height = 32;
  setInterval(() => {
    if (S.palette !== 'content' || !bcHere()) return;
    const ok = (t) => t && ((t.vid && t.vid.videoWidth) || (t.img && t.img.complete && t.img.naturalWidth));
    const tl = ok(bcTiles.get(bcFull)) ? bcTiles.get(bcFull) : [...bcTiles.values()].find(ok);
    if (!tl) return;
    try {
      bcPicCan.getContext('2d').drawImage(tl.vid && tl.vid.videoWidth ? tl.vid : tl.img, 0, 0, 32, 32);
      api.cmd({ type: 'content-pic-in', url: bcPicCan.toDataURL('image/jpeg', 0.85) });
    } catch { /* a picture that can't be read back */ }
  }, 4000);
  function bcPoint(e) {
    if (!bcSharing()) { if (selfCtx === 'bc') selfOff(); return; }
    const q = e && bcAt(e);
    if (!q) { if (selfCtx === 'bc') selfOff(); if (bcPtrSent) { bcSend({ t: 'ptr', gone: true }); bcPtrSent = false; } return; }
    if (e.target) showSelf('bc', e.clientX, e.clientY);       // (not for the tests' made-up moves)
    if (Date.now() - bcPtrAt < 33) return;       // at most 30 a second
    bcPtrAt = Date.now(); bcPtrSent = true;
    bcSend({ t: 'ptr', x: +q.x.toFixed(4), y: +q.y.toFixed(4) });
  }
  function bcPingAtMouse(e) {       // a "look here" ripple where you click, at most one a second (only while sharing your cursor)
    if (!bcSharing() || e.button !== 0) return;
    const q = bcAt(e); if (!q || Date.now() - bcPingAt < 1000) return;
    bcPingAt = Date.now();
    bcSend({ t: 'ping', x: +q.x.toFixed(4), y: +q.y.toFixed(4) });
    bcRipple({ x: q.x, y: q.y, name: myPtrName() });
  }
  let bcBarTimer = null;
  const bcBarShow = () => { bcBarEl.classList.add('show'); clearTimeout(bcBarTimer); bcBarTimer = setTimeout(() => { if (!bcBarEl.matches(':hover')) bcBarEl.classList.remove('show'); }, 2600); };
  bcBarEl.addEventListener('mouseleave', () => bcBarShow());
  const myPtrName = () => String((S.share || {}).name || (S.p2p || {}).defaultName || '').replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 24) || 'You';
  // everyone else's pointers over the full-screen picture (the broadcaster passes on those who share theirs; main.js names them)
  const bcPtrEls = new Map();
  function bcDrawPtrs(list) {
    const box = bcBox(), now = Date.now();
    if (!box) list = [];
    for (const [id, q] of bcPtrEls) if (!list.some((x) => x.id === id)) { q.el.remove(); bcPtrEls.delete(id); }
    for (const x of list) {
      let q = bcPtrEls.get(x.id);
      if (!q) { const el = document.createElement('div'); el.className = 'ptr'; ptrShape(el); bcPtrBox.appendChild(el); bcPtrEls.set(x.id, q = { el, x: -1, y: -1, at: now }); }
      if (q.name !== x.name) { q.name = x.name; q.el.style.setProperty('--c', ptrColor(x.name)); q.el.lastChild.textContent = x.name; }
      if (q.x !== x.x || q.y !== x.y) { q.x = x.x; q.y = x.y; q.at = now; }
      q.el.style.transform = `translate3d(${(box.l + x.x * box.w).toFixed(1)}px, ${(box.t + x.y * box.h).toFixed(1)}px, 0)`;
      q.el.classList.toggle('idle', now - q.at > 6000);
    }
  }
  setInterval(() => { for (const q of bcPtrEls.values()) q.el.classList.toggle('idle', Date.now() - q.at > 6000); }, 1000);
  function bcRipple(p) {
    const box = bcBox(); if (!box) return;
    const r = document.createElement('div'); r.className = 'bcPing';
    r.style.setProperty('--c', ptrColor(p.name));
    r.style.left = (box.l + p.x * box.w).toFixed(1) + 'px'; r.style.top = (box.t + p.y * box.h).toFixed(1) + 'px';
    bcPtrBox.appendChild(r); setTimeout(() => r.remove(), 1200);
  }
  const bcBtn = (cls, text, title, fn, icon) => {
    const el = document.createElement('button'); el.className = cls; el.textContent = text; if (title) el.title = title;
    if (icon) { el.classList.add('ico'); el.insertAdjacentHTML('afterbegin', icon); }       // (an icon's svg has no text: the label is still the button's textContent)
    el.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return el;
  };
  const BC_EYE = glyph('eye'), BC_EYE_OFF = glyph('eyeOff');
  const bcLock = (t) => { const l = document.createElement('span'); l.className = 'lock' + (t.verdict === 'verified' ? ' ok' : ''); l.textContent = t.verdict === 'verified' ? '🔒' : ''; l.title = t.verdict === 'verified' ? `End-to-end encrypted, and checked that it's really from ${t.who}` : ''; return l; };
  let bcBarKey = '';
  function bcBarDraw() {
    const t = bcInfo(bcFull);
    if (!t) { bcBarKey = ''; bcBarEl.replaceChildren(); return; }
    const slider = bcBarEl.querySelector('.bcVol input');
    if (slider && document.activeElement !== slider) slider.value = Math.round((+t.level || 0) * 100);
    const k = JSON.stringify([t.bc, t.who, t.title, t.verdict, t.audio]);
    if (k === bcBarKey) return;
    bcBarKey = k;
    const back = bcBtn('bcBtn bcBack', '← Back', 'Back to every broadcast (Esc). It goes on playing in its tile', bcBack);
    const where = document.createElement('span'); where.className = 'bcWho';
    const dot = document.createElement('span'); dot.className = 'spdot';
    where.append(dot, bcLock(t), bcName(t));
    where.title = 'The name of what they show is what they called it: the room passes it on and can\'t vouch for it';
    const vol = t.audio ? document.createElement('label') : null;
    if (vol) {
      vol.className = 'bcVol'; vol.title = `The sound of ${t.who}'s broadcast (their voice has its own volume, in the Rooms tab)`;
      const r = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 100, step: 1, value: Math.round((+t.level || 0) * 100) });
      r.setAttribute('aria-label', `Volume of ${t.who}'s broadcast`);
      r.addEventListener('input', () => api.patch({ voice: { volumes: { ['bc:' + t.from]: +r.value / 100 } } }));
      vol.append('🔊', r);
    }
    bcBarEl.replaceChildren(...[back, where, vol, bcBtn('bcBtn stop', 'Stop watching', `Stop watching ${t.who}'s broadcast`, () => bcAct('bcUnwatch', t.bc))].filter(Boolean));
  }
  addEventListener('keydown', (e) => { if (bcOn && bcFull && e.key === 'Escape' && !panel.classList.contains('open') && !window.driftMenu?.isOpen() && !inControls(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); bcBack(); } }, true);
  // ---- the grid ----
  // Every tile the same size (16:9) and as large as it can be on this screen: each way of splitting them into rows and
  // columns is tried and the biggest wins. Names and buttons sit over the bottom of each tile, so no room goes on labels.
  // The top edge is left for the hub bar and Go live; one watched full screen covers everything.
  function bcLayout() {
    const areaW = bcEl.clientWidth || innerWidth, areaH = bcEl.clientHeight || innerHeight;
    const BC_GAP = S.dashboard ? Math.round(Math.max(8, Math.min(24, areaW * .007))) : 10;
    const BC_EDGE = S.dashboard ? Math.round(BC_GAP * 1.5) : 16;
    const BC_TOP = 60 + (S.dashboard && S.windowed ? 44 : 0);
    const n = bcList.length, W = areaW - 2 * BC_EDGE, H = areaH - BC_TOP - BC_EDGE;
    if (!n || W <= 0 || H <= 0) return;
    const best = fitPictureGrid(n, W, H, BC_GAP, 16 / 9);
    const w = Math.floor(best.w), h = Math.floor((w * 9) / 16), top = BC_TOP + Math.max(0, (H - (best.rows * h + (best.rows - 1) * BC_GAP)) / 2);
    bcList.forEach((t, i) => {
      const tl = bcTiles.get(t.bc); if (!tl) return;
      const row = Math.floor(i / best.cols), inRow = Math.min(best.cols, n - row * best.cols), col = i % best.cols;
      const left = BC_EDGE + (W - (inRow * w + (inRow - 1) * BC_GAP)) / 2 + col * (w + BC_GAP);
      Object.assign(tl.el.style, { left: Math.round(left) + 'px', top: Math.round(top + row * (h + BC_GAP)) + 'px', width: w + 'px', height: h + 'px' });
    });
  }
  addEventListener('resize', () => { if (bcOn) { bcLayout(); if (bcFull) bcDrawPtrs([]); } });
  // Preview: your own broadcast, live and silent, in your tile. This PC captures what you picked a second time (main.js
  // bcPreview lets this window have exactly that source, picture only); nothing goes through the hub. A Switch source
  // starts it again on the new one. (Previewing the monitor this grid is on shows the grid inside itself, as any screen share does.)
  let bcPrev = null, bcPrevGen = 0;       // { id, src, stream (null while it starts) }
  function bcPreviewOff() {
    bcPrevGen++;
    if (!bcPrev) return;
    if (bcPrev.stream) bcPrev.stream.getTracks().forEach((t) => t.stop());
    const tl = bcTiles.get(bcPrev.id); if (tl) tl.vid.srcObject = null;
    bcPrev = null;
  }
  async function bcPreviewOn(id) {
    bcPreviewOff();
    const g = bcPrevGen; bcPrev = { id, src: '', stream: null };
    const r = await api.chat('bcPreview', me.key).catch(() => null);
    let st = null;
    if (r && r.ok && g === bcPrevGen) { try { st = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false }); } catch { st = null; } }
    if (g !== bcPrevGen) { if (st) st.getTracks().forEach((t) => t.stop()); return; }       // turned off (or started again) meanwhile
    if (!st || !st.getVideoTracks().length) { bcPrev = null; toast('Drift couldn\'t show a preview of your broadcast.'); syncBcView(); return; }
    st.getVideoTracks()[0].addEventListener('ended', () => { if (bcPrev && bcPrev.stream === st) { bcPreviewOff(); syncBcView(); } });
    bcPrev = { id, src: r.src, stream: st };
    syncBcView();
  }
  function bcPreviewSync() {       // (after the tiles are drawn) your broadcast ended: off; you switched source: again, on the new one
    if (!bcPrev) return;
    const t = bcInfo(bcPrev.id);
    if (!t || !t.mine) { bcPreviewOff(); return; }
    if (bcPrev.stream && t.src && t.src !== bcPrev.src) bcPreviewOn(t.bc);
  }
  function bcTileMake(id) {
    const el = document.createElement('div'); el.className = 'bcTile'; el.dataset.bc = id;
    const ph = document.createElement('div'); ph.className = 'bcPh';
    const img = Object.assign(document.createElement('img'), { className: 'bcStill', alt: '', draggable: false });
    const vid = Object.assign(document.createElement('video'), { className: 'bcVid', autoplay: true, playsInline: true, muted: true });
    const note = document.createElement('div'); note.className = 'bcTNote';
    const foot = document.createElement('div'); foot.className = 'bcTFoot';
    el.append(ph, img, vid, note, foot);
    img.addEventListener('load', () => el.classList.add('hasStill'));
    vid.addEventListener('mousemove', (e) => { if (bcFull === id) { bcBarShow(); bcPoint(e); } });
    vid.addEventListener('mouseleave', () => { if (bcFull === id) bcPoint(null); });
    vid.addEventListener('mousedown', (e) => { if (bcFull === id) bcPingAtMouse(e); });
    el.addEventListener('click', (e) => {       // the picture itself: Watch (in the grid)
      if (bcFull || e.target.closest('button, input, label')) return;
      const t = bcInfo(id);
      if (t && !t.mine && !(t.crowded && !t.live)) bcWatch(id, true);
    });
    const tl = { id, el, ph, img, vid, note, foot, still: 0, key: '' };
    const r = bcRx.get(id); if (r && r.stream) vid.srcObject = r.stream;
    return tl;
  }
  function bcTileSync(tl, t, many) {
    const prev = t.mine && bcPrev && bcPrev.id === t.bc ? bcPrev : null;
    tl.el.classList.toggle('live', t.live || !!(prev && prev.stream));
    tl.el.classList.toggle('mine', t.mine);
    if (prev && prev.stream && tl.vid.srcObject !== prev.stream) tl.vid.srcObject = prev.stream;
    if (t.still !== tl.still) {       // a newer still: fetch it (the state only says when it changed)
      tl.still = t.still;
      if (t.still) api.chat('bcStill', t.bc).then((u) => { if (u && tl.still === t.still) tl.img.src = u; }, () => {});
    }
    tl.ph.textContent = t.mine ? 'Your picture shows here in a moment' : `Waiting for a picture from ${t.who}…`;
    tl.note.textContent = t.bad ? `Couldn't check that this broadcast is really from ${t.who}. The room host may be interfering.`
      : t.mine ? (t.paused ? 'Paused' : '')
      : !t.live ? ''
      : t.paused ? `${t.who} paused the broadcast` : t.stalled ? `${t.who}'s picture stopped (the window may be minimised)` : t.state !== 'connected' ? `Connecting to ${t.who}…` : '';
    tl.note.classList.toggle('on', !!tl.note.textContent);
    tl.note.classList.toggle('warn', !!t.bad);
    const k = JSON.stringify([t.who, t.title, t.kind, t.audio, t.viewers, t.crowded, t.live, t.verdict, t.mine, many, bcHost, !!prev]);
    if (k === tl.key) return;
    tl.key = k;
    const who = document.createElement('span'); who.className = 'bcTWho';
    if (t.live || t.mine) { const d = document.createElement('span'); d.className = 'spdot'; who.append(d); }
    const name = document.createElement('b'); name.textContent = bcName(t); name.title = 'What they called it. The room passes the name on and can\'t vouch for it.';
    const meta = document.createElement('em');
    meta.textContent = [t.mine ? 'You\'re live' : '', t.audio ? 'with sound' : 'no sound', t.viewers ? `${t.viewers} watching` : 'nobody watching yet'].filter(Boolean).join(' · ');
    who.append(bcLock(t), name, meta);
    const btns = document.createElement('span'); btns.className = 'bcTBtns';
    if (t.mine) btns.append(prev ? bcBtn('bcBtn', 'Stop preview', 'Back to a still of your broadcast', () => { bcPreviewOff(); syncBcView(); }, BC_EYE_OFF)
      : bcBtn('bcBtn', 'Preview', 'Watch what you\'re sending, live and without sound, here in your tile (only you see it)', () => bcPreviewOn(t.bc), BC_EYE));
    if (t.mine) btns.append(bcBtn('bcBtn', 'Manage', 'What you\'re sending, who\'s watching, Switch source, Pause and Stop', bcPage));
    else if (t.crowded) btns.append(Object.assign(bcBtn('bcBtn', 'Full', 'Seven people are already watching', () => {}), { disabled: true }));
    else {
      btns.append(bcBtn('bcBtn primary', 'Watch', `Fill the screen with ${t.who}'s broadcast`, () => (t.live ? bcAct('bcFull', t.bc) : bcWatch(t.bc, true))));
      if (many) btns.append(t.live ? bcBtn('bcBtn', 'Stop preview', `Stop watching ${t.who}'s broadcast: its tile goes back to a still`, () => bcAct('bcUnwatch', t.bc), BC_EYE_OFF)
        : bcBtn('bcBtn', 'Preview', `Play ${t.who}'s broadcast here in its tile, next to the others`, () => bcWatch(t.bc, false), BC_EYE));
    }
    if (bcHost && !t.mine) btns.append(bcBtn('bcBtn ghost', 'Stop it', 'As the host, you can stop anyone\'s broadcast', async () => { if (await question({ title: `Stop ${t.who}'s broadcast?`, note: 'It stops for everyone watching it.', yes: 'Stop it' })) bcAct('bcHostStop', bcHub, t.bc); }));
    tl.foot.replaceChildren(who, btns);
  }
  // The Share tab's own page (Go live, and while you're live, how it's going) opens in the panel over the grid
  function bcPage() { tab = 'broadcast'; tellTab(); showPanel(true); clearTimeout(hideTimer); syncUI(); }
  bcTopEl.append(bcBtn('bcBtn bcGo', 'Go live', 'Show a screen or an application to everyone here', bcPage));
  bcEmptyEl.append(Object.assign(document.createElement('p'), { textContent: 'Nobody is broadcasting right now.' }), bcBtn('bcBtn primary', 'Go live', 'Show a screen or an application to everyone here', bcPage));
  function bcSetFull(id) {
    if (id === bcFull) return;
    if (bcPtrSent) { bcSend({ t: 'ptr', gone: true }); bcPtrSent = false; }
    bcFull = id;
    bcEl.classList.toggle('full', !!id);
    document.body.classList.toggle('bcfull', !!id);
    syncDashBody();
    for (const [k, tl] of bcTiles) tl.el.classList.toggle('full', k === id);
    bcDrawPtrs([]); bcBarKey = ''; if (selfCtx === 'bc') selfOff();
    if (id) bcBarShow();
  }
  // The scene comes and goes with main.js's word (S.bcView), on the monitor it names.
  function syncBcView() {
    const v = S.bcView, here = !!(v && v.key === me.key);
    if (here !== bcOn) {
      bcOn = here;
      document.body.classList.toggle('bc', here);
      syncDashBody();
      syncCanvas();
      syncGames();
      if (!here) { bcPreviewOff(); for (const id of [...bcRx.keys()]) bcHang(id); for (const tl of bcTiles.values()) tl.el.remove(); bcTiles.clear(); bcList = []; bcSetFull(''); bcCertP = null; bcBarDraw(); }
    }
    if (!here) { bcSoundSync(); return; }
    bcHub = v.hub; bcHost = !!v.host;
    bcList = [...v.tiles].sort((a, b) => a.mine - b.mine);       // yours last
    for (const [id, tl] of bcTiles) if (!bcInfo(id)) { bcHang(id); tl.el.remove(); bcTiles.delete(id); }       // ended
    for (const id of [...bcRx.keys()]) { const t = bcInfo(id); if (!t || !t.live) bcHang(id); }       // no longer watched
    const many = bcList.length > 1;
    for (const t of bcList) {
      let tl = bcTiles.get(t.bc);
      if (!tl) { tl = bcTileMake(t.bc); bcTiles.set(t.bc, tl); bcGridEl.appendChild(tl.el); }
      bcTileSync(tl, t, many);
      if (t.live) bcRxFor(t.bc);       // (its offer is on its way)
    }
    bcPreviewSync();
    const f = bcInfo(v.full);
    bcSetFull(f && f.live ? v.full : '');
    if (bcPtrSent && !bcSharing()) { bcSend({ t: 'ptr', gone: true }); bcPtrSent = false; }       // sharing turned off
    if (selfCtx === 'bc' && !bcSharing()) selfOff();       // (and the real pointer is back)
    bcEmptyEl.classList.toggle('on', !bcList.length);
    bcTopEl.classList.toggle('live', bcList.some((t) => t.mine));
    bcLayout();
    bcSoundSync();
    bcBarDraw();
  }
  window.bcTest = async (want) => {       // (for main.js's checks) one watched here: `want`, else the one full screen, else the first playing
    const id = want || bcFull || (bcList.find((t) => t.live) || {}).bc || '', r = bcRx.get(id) || {}, pc = r.pc || null, tl = bcTiles.get(id), vid = tl ? tl.vid : null;
    const out = { on: bcOn && !!bcRx.get(id), id, full: bcFull, video: vid ? vid.videoWidth + 'x' + vid.videoHeight : '0x0', state: pc ? pc.connectionState : '', dc: r.dc ? r.dc.readyState : '', framesIn: 0, ptrs: [...bcPtrEls.keys()],
      bar: bcBarEl.innerText.replace(/\n+/g, ' | '), note: tl ? tl.note.textContent : '',      barOut: bcBarEl.classList.contains('show') || bcBarEl.classList.contains('hint'), empty: bcEmptyEl.classList.contains('on'),
      tiles: bcList.map((t) => { const x = bcTiles.get(t.bc); const b = x ? x.el.getBoundingClientRect() : {}; return { bc: t.bc, who: t.who, live: t.live, full: t.bc === bcFull, still: !!(x && x.img.naturalWidth), stillW: x ? x.img.naturalWidth : 0,
        shown: !!(x && b.width > 0 && getComputedStyle(x.el).visibility !== 'hidden'), rect: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)], muted: x ? x.vid.muted : true,
        text: x ? x.foot.innerText.replace(/\n+/g, ' | ') : '', btns: x ? [...x.foot.querySelectorAll('button')].map((y) => y.textContent + (y.disabled ? ' (off)' : '')) : [] }; }) };
    const st = pc ? await pc.getStats() : new Map();
    for (const x of st.values()) {
      if (x.type === 'inbound-rtp' && x.kind === 'video') { out.framesIn = x.framesDecoded; out.bytesIn = x.bytesReceived; }
      if (x.type === 'inbound-rtp' && x.kind === 'audio') { out.audioIn = x.bytesReceived; out.audioLevel = x.audioLevel || 0; }
      if (x.type === 'transport') { const pair = st.get(x.selectedCandidatePairId); if (pair) { const l = st.get(pair.localCandidateId), rc = st.get(pair.remoteCandidateId); out.path = `${l && l.candidateType} -> ${rc && rc.candidateType}`; } }
    }
    out.muted = vid ? vid.muted : true; out.volume = vid ? +vid.volume.toFixed(3) : 0; out.avDelay = r.vrx ? r.vrx.jitterBufferTarget : null;
    if (pc && pc.localDescription) out.stereo = /stereo=1/.test(pc.localDescription.sdp);
    const rp = pc && await remotePrint(pc); if (rp) out.dtls = `a=fingerprint:${rp.alg} ${rp.fp}`.toLowerCase();
    if (pc && pc.remoteDescription) out.signed = (pc.remoteDescription.sdp.match(/^a=fingerprint:[^\r\n]*/gm) || []).join('\n').toLowerCase();
    return out;
  };
  window.bcTestClick = (id, label) => {       // press a button on a tile, as a mouse would (for main.js's checks)
    const tl = bcTiles.get(id || (bcList.find((t) => !t.mine) || {}).bc), b = tl && [...tl.foot.querySelectorAll('button')].find((x) => x.textContent === label);
    if (b) b.click();
    return !!b;
  };
  let bcTone = null;
  window.bcTestTone = async (hz, want) => {       // how loud one frequency is in a broadcast's sound, in dB (for the sound checks)
    const tl = bcTiles.get(want || bcFull || (bcList.find((t) => t.live) || {}).bc), st = tl && tl.vid.srcObject;
    if (!st || !st.getAudioTracks().length) return null;
    if (!bcTone || bcTone.st !== st) {
      const ac = new AudioContext(), an = ac.createAnalyser(); an.fftSize = 8192; an.smoothingTimeConstant = 0;
      ac.createMediaStreamSource(st).connect(an);
      bcTone = { st, ac, an };
      await new Promise((r) => setTimeout(r, 400));
    }
    const { ac, an } = bcTone, f = new Float32Array(an.frequencyBinCount);
    if (ac.state !== 'running') await ac.resume().catch(() => {});
    an.getFloatFrequencyData(f);
    const i = Math.round((hz / ac.sampleRate) * an.fftSize);
    return Math.max(f[i - 1], f[i], f[i + 1]);
  };
  window.bcTestPoint =       // a mouse at fractions of the full-screen picture, as the real mousemove handler sends it (for the pointer checks)
    (x, y) => { const b = bcBox(); if (!b) return false; const e = { clientX: b.l + x * b.w, clientY: b.t + y * b.h }; bcPtrAt = 0; bcPoint(e); return true; };

  // While the Surf tab is a hub's Surf stream: whose it is, that everyone can steer it, and who's watching. It sits at the end of the
  // bar's row of tabs, out of sight with the bar. Only "starting…" and a note (something went wrong) float on their own at the top.
  let ssLineKey = '';
  function syncSsLine(w, here) {
    const el = $('#ssLine'), on = here && !!w.hub, loud = !!(w.note || w.waiting);
    el.classList.toggle('on', on);
    if (!on) { ssLineKey = ''; return; }
    const home = loud ? document.body : $('#surfBar .sbTop');
    if (el.parentNode !== home) home.append(el);
    el.classList.toggle('docked', !loud);
    const ids = (w.watchers || []).slice(0, 8), k = JSON.stringify([w.hubId, w.hubName, ids, w.waiting, w.note]);
    if (k === ssLineKey) return;
    ssLineKey = k;
    const ui = window.chatUI, faces = ids.map((id) => { const f = ui ? ui.face(w.hubId, id, '.small') : null; if (f) { f.dataset.who = id; f.title = `${ui.nameOf(w.hubId, id)}: go to their tab`; } return f; }).filter(Boolean);       // (a face clicked: their tab, ssLineClick)
    const text = document.createElement('span');
    text.textContent = w.note || (w.waiting ? `${w.hubName} · starting the stream…` : w.hubName);
    el.title = `Surf stream · ${w.hubName} · everyone can control`;
    el.replaceChildren(...(loud ? [] : [Object.assign(document.createElement('i'), { className: 'live' })]), text, ...faces);
  }
  // A face in it clicked: you go to the tab that person is on (everyone has a tab of their own in the hub's browser)
  $('#ssLine').addEventListener('click', (e) => {
    const f = e.target.closest('[data-who]'), w = S.web || {};
    const t = f && (w.tabs || []).find((x) => (x.here || []).includes(f.dataset.who));
    if (t && t.id !== w.active) surf('tab', { id: t.id });
  });
  const onRtc = (c) => { if (!c.d || typeof c.d !== 'object') return; (c.local ? rtcMirror(c.d) : c.from ? rtcHost(c.from, c.d) : Promise.resolve()).catch((e) => console.log('stream set-up: ' + e.message)); };

  // -- mirroring: this PC's own page, held in the window of another monitor, shown here too. It comes over a WebRTC connection
  // between the two windows (on this PC only), fed by the same single capture friends get. Its sound stays on the page's monitor.
  // The mouse, keyboard and the Surf bar here steer the page as they would there.
  let mirEl = null, mpc = null, msid = '', mAsked = 0, mGood = 0;
  const mirrorHere = () => { const w = S.web || {}; return !!S.surfMirror && !!w.open && !w.stream && !w.gpu && !!w.sid && w.key !== me.key; };       // (a page drawn offscreen is mirrored by gpuEl instead)
  const mirSignal = (d) => api.cmd({ type: 'rtc', local: true, d });
  function mirHangUp() { if (mpc) { const pc = mpc; mpc = null; pc.close(); mirSignal({ type: 'bye' }); } if (mirEl) mirEl.srcObject = null; }
  function mirAsk() { mirHangUp(); mAsked = Date.now(); mirSignal({ type: 'want', sid: msid }); }
  setInterval(() => {       // no picture yet (the page had only just changed, its window was rebuilt...): ask again
    if (!mirEl) return;
    const now = Date.now();
    if (mpc && mpc.connectionState === 'connected') mGood = now; else if (now - Math.max(mAsked, mGood) > 3000) mirAsk();
  }, 1000);
  async function rtcMirror(d) {
    if (!mirEl) return;
    if (d.type === 'offer') {
      if (d.sid !== msid) return;
      if (mpc) { const old = mpc; mpc = null; old.close(); }
      const pc = mpc = new RTCPeerConnection(rtcConf(false));
      pc.ontrack = (e) => {
        if (mpc !== pc || !mirEl) return;
        try { e.receiver.jitterBufferTarget = 0; } catch { /* older Chromium */ }
        if (mirEl.srcObject !== e.streams[0]) mirEl.srcObject = e.streams[0];
      };
      pc.onicecandidate = (e) => { if (e.candidate) mirSignal({ type: 'ice', c: e.candidate.toJSON() }); };
      pc.setRemoteDescription({ type: 'offer', sdp: String(d.sdp) }).catch(() => {});       // candidates that follow wait their turn behind this
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      if (mpc === pc) mirSignal({ type: 'answer', sdp: pc.localDescription.sdp });
    } else if (d.type === 'ice' && d.c && mpc) await mpc.addIceCandidate(d.c);
  }
  function makeMirrorView() {
    const v = mirEl = document.createElement('video');
    v.id = 'webMirror'; v.autoplay = true; v.playsInline = true; v.muted = true; v.tabIndex = 0;
    document.body.insertBefore(v, $('#webEdge'));
    steer(v, () => [v.videoWidth, v.videoHeight]);
  }
  // -- a page drawn offscreen (web.js, "Draw Surf on the graphics card"): its frames come from main as textures on the graphics card and
  // preload.js draws them into this canvas, on the page's own monitor and on any mirroring it. Mouse and keyboard go back to it.
  function makeGpuView(own) {
    const c = gpuEl = document.createElement('canvas');
    c.id = 'webGpu'; c.tabIndex = 0; c.own = own;
    document.body.insertBefore(c, $('#webEdge'));
    steer(c, () => [+c.dataset.fw || 0, +c.dataset.fh || 0]);
    api.cmd({ type: 'surf', do: 'view', on: true });       // main starts sending it frames
    if (own && !$('#dashboard').open && !inControls(document.activeElement)) c.focus();
  }
  function dropGpuView() {
    const c = gpuEl; gpuEl = null;
    api.cmd({ type: 'surf', do: 'view', on: false });
    c.remove();
    if (c.own) dropPeers();       // friends' capture was of this page
  }
  // This PC's mouse and keyboard over a picture of its own page (`el`, showing a page `size()` pixels big) go to the page
  function steer(v, size) {
    const at = (e) => {       // where on the page the mouse is, as fractions of its width and height (the picture may have bars beside it)
      const r = v.getBoundingClientRect(), [vw, vh] = size();
      if (!vw || !vh) return null;
      const k = Math.min(r.width / vw, r.height / vh), w = vw * k, h = vh * k;
      return { x: Math.max(0, Math.min(1, (e.clientX - r.left - (r.width - w) / 2) / w)), y: Math.max(0, Math.min(1, (e.clientY - r.top - (r.height - h) / 2) / h)) };
    };
    const mods = (e) => [e.shiftKey && 'shift', e.ctrlKey && 'control', e.altKey && 'alt', e.metaKey && 'meta'].filter(Boolean);
    const send = (e, p, more) => { if (p) api.cmd({ type: 'web-input', e: { ...p, ...more, m: mods(e) } }); };
    let move = null;
    v.addEventListener('mouseleave', () => { if (selfCtx === 'surf') selfOff(); });
    v.addEventListener('mousemove', (e) => {       // at most one a frame
      if (v.own) surfSelf(e);       // (our own page, the hub's: the others see this pointer too)
      const first = !move; move = e;
      if (first) requestAnimationFrame(() => { const m = move; move = null; if (v.isConnected) send(m, at(m), { k: 'move', bt: m.buttons }); });
    });
    v.addEventListener('mousedown', (e) => { e.preventDefault(); v.focus(); send(e, at(e), { k: 'down', b: e.button, n: e.detail }); });
    v.addEventListener('mouseup', (e) => send(e, at(e), { k: 'up', b: e.button, n: e.detail }));
    v.addEventListener('wheel', (e) => { e.preventDefault(); const u = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1; send(e, at(e), { k: 'wheel', dx: e.deltaX * u, dy: e.deltaY * u }); }, { passive: false });
    v.addEventListener('contextmenu', (e) => e.preventDefault());
    const key = (d) => (e) => {
      if (e.key === 'F11' && S.windowed) { e.preventDefault(); e.stopPropagation(); if (d) api.cmd({ type: 'win', op: 'full' }); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (d) { if ((S.web || {}).full) surf('unfull'); else { v.blur(); tab = 'surf'; openNavMenu(); } } return; }       // Esc leaves the page's full screen first, then opens the menu
      e.preventDefault(); e.stopPropagation();
      const sk = surfKey(e.key, mods(e)) || {};
      if (sk.do === 'url') { if (d) toBar(); return; }       // this screen's bar (the other shortcuts are seen to where the page is: web.js)
      if (sk.do === 'shader') { if (d) { v.blur(); toggleShaderQuick(); } return; }
      if (sk.do === 'find' || sk.do === 'find-next' || sk.do === 'find-prev') { if (d) openFind(sk.do === 'find-prev' ? 'prev' : sk.do === 'find-next' ? 'next' : ''); return; }       // ...and its find box
      api.cmd({ type: 'web-input', e: { k: 'key', d, key: e.key, m: mods(e) } });
    };
    v.addEventListener('keydown', key(true)); v.addEventListener('keyup', key(false));
  }

  function makeStreamView() {
    const v = vidEl = document.createElement('video');
    v.id = 'webStream'; v.autoplay = true; v.playsInline = true; v.tabIndex = 0;
    document.body.insertBefore(v, $('#webEdge'));
    const may = () => (S.share || {}).cursor !== false;       // a hub's Surf stream has no owner and no lock: everyone online can steer it, unless their cursor sharing is off (view-only; main.js web-input says so)    // where on the page the mouse is, as fractions of its width and height (the picture may have bars beside it)
    const at = (e) => {
      const r = v.getBoundingClientRect(), vw = v.videoWidth, vh = v.videoHeight;
      if (!vw || !vh) return null;
      const k = Math.min(r.width / vw, r.height / vh), w = vw * k, h = vh * k;
      return { x: Math.max(0, Math.min(1, (e.clientX - r.left - (r.width - w) / 2) / w)), y: Math.max(0, Math.min(1, (e.clientY - r.top - (r.height - h) / 2) / h)) };
    };
    const mods = (e) => [e.shiftKey && 'shift', e.ctrlKey && 'control', e.altKey && 'alt', e.metaKey && 'meta'].filter(Boolean);
    const send = (e, p, more) => { if (p) api.cmd({ type: 'web-input', e: { ...p, ...more, m: mods(e) } }); };
    // This PC's own mouse is drawn as the others see it (showSelf), in the shape the page asks for (a hand over a link) while the
    // page's hover is ours (web.js takeHover; the host sends it: 'web-cursor'). Its first version was a plain arrow that never
    // changed shape, so nothing on the page looked clickable: renderer/cursors.js has a shape for each.
    let move = null, ptrAt = 0;
    const point = (e, gone) => { const q = gone ? null : at(e); ptrAt = Date.now(); api.cmd(q ? { type: 'web-ptr', x: q.x, y: q.y } : { type: 'web-ptr', x: -1, y: -1 }); };       // so the others can see where this mouse is
    v.addEventListener('mouseleave', (e) => { point(e, true); if (selfCtx === 'surf') selfOff(); });
    v.addEventListener('mousemove', (e) => {       // at most one a frame
      surfSelf(e);
      if (Date.now() - ptrAt > 45) point(e);
      if (!may()) return;
      const first = !move; move = e;
      if (first) requestAnimationFrame(() => { const m = move; move = null; if (vidEl === v) send(m, at(m), { k: 'move', bt: m.buttons }); });
    });
    v.addEventListener('mousedown', (e) => { e.preventDefault(); v.focus(); send(e, at(e), { k: 'down', b: e.button, n: e.detail }); });
    v.addEventListener('mouseup', (e) => { if (may()) send(e, at(e), { k: 'up', b: e.button, n: e.detail }); });
    v.addEventListener('wheel', (e) => { e.preventDefault(); if (!may()) return; const u = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1; send(e, at(e), { k: 'wheel', dx: e.deltaX * u, dy: e.deltaY * u }); }, { passive: false });
    v.addEventListener('contextmenu', (e) => e.preventDefault());
    const key = (d) => (e) => {
      if (e.key === 'F11' && S.windowed) { e.preventDefault(); e.stopPropagation(); if (d) api.cmd({ type: 'win', op: 'full' }); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (d) { if ((S.web || {}).full && may()) surf('unfull'); else { v.blur(); tab = 'surf'; openNavMenu(); } } return; }       // Esc leaves the page's full screen first, then opens the menu
      const sk = surfKey(e.key, mods(e)) || {};
      if (sk.do === 'shader') { e.preventDefault(); e.stopPropagation(); if (d) { v.blur(); toggleShaderQuick(); } return; }
      if (!may()) return;       // Drift's own shortcuts then
      e.preventDefault(); e.stopPropagation();
      if (sk.do === 'url') { if (d) toBar(); return; }       // our bar (the other shortcuts are seen to on their PC: web.js)
      api.cmd({ type: 'web-input', e: { k: 'key', d, key: e.key, m: mods(e) } });
    };
    v.addEventListener('keydown', key(true)); v.addEventListener('keyup', key(false));
    v.focus();
  }

  // ---------- watch together: the Hub tab ----------
  const QNAME = { original: 'Original', 1080: '1080p', 720: '720p', 480: '480p' };
  let watchKey = '';
  const watchBtn = $('#watchSync'), watchPopup = $('#watchList'), watchWait = $('#watchWait');
  const watchWaitName = watchWait.querySelector('strong'), watchRowsEl = $('#watchRows'), shPeopleEl = $('#shPeople');
  function syncWatchParty() {
    const p = S.p2p, peers = p.peers || [];
    const live = p.role === 'host' ? peers.length > 0 : p.role === 'guest' && p.status === 'connected';
    const shared = live && !!S.videoName;
    watchBtn.hidden = !shared || !videoOn();
    if (watchBtn.hidden && watchPopup.matches(':popover-open')) watchPopup.hidePopover();
    const names = shared && S.video.paused ? p.waitingFor || [] : [];
    watchWait.hidden = !names.length || !videoOn() || bcHere() || webUp;
    if (!live) {
      if (watchKey !== 'off') {
        watchKey = 'off';
        watchWaitName.textContent = '';
        watchRowsEl.replaceChildren();
        shPeopleEl.replaceChildren();
      }
      return;
    }
    const key = JSON.stringify([shared, p.host, p.hostSync, peers, names]);
    if (watchKey === key) return;
    watchKey = key;
    watchWaitName.textContent = names.length ? 'Waiting for ' + names.join(', ') : '';
    const viewers = [{ name: p.host || 'Host', sync: p.hostSync, ready: p.hostSync !== 'buffering', host: true }, ...peers];
    let aligned = 0;
    const rows = viewers.map(x => {
      const status = !shared ? 'Connected' : !x.ready ? 'Buffering' : x.sync === 'aligned' ? 'In sync'
        : x.sync === 'adjusting' ? 'Syncing' : x.sync === 'away' ? 'Away' : 'Ready';
      if (status === 'In sync') aligned++;
      const name = document.createElement('b');
      name.textContent = x.name;
      name.title = x.name;
      const row = document.createElement('div');
      row.className = 'watchRow';
      row.dataset.status = status;
      const label = document.createElement('em');
      label.textContent = status;
      row.append(name);
      if (x.host) {
        const tag = document.createElement('small');
        tag.textContent = 'Host';
        row.append(tag);
      }
      row.append(label);
      return row;
    });
    watchBtn.textContent = names.length ? 'Buffering' : aligned + '/' + viewers.length + ' in sync';
    watchBtn.classList.toggle('allReady', aligned === viewers.length);
    watchRowsEl.replaceChildren(...rows);
    const title = document.createElement('h3');
    title.className = 'sub';
    title.textContent = (shared ? 'Playback sync' : 'Connected') + ' · ' + viewers.length;
    shPeopleEl.replaceChildren(title, ...rows.map(r => r.cloneNode(true)));
  }
  function syncShareUI() {
    const p = S.p2p || { role: 'off', peers: [] }, sh = S.share || {}, peers = p.peers || [], n = peers.length;
    $('#shBox').style.display = p.role === 'off' && !p.note ? 'none' : '';       // (nothing to show until something is shared: picking it shares it)
    $('#shHost').style.display = p.role === 'host' ? '' : 'none';
    $('#shGuest').style.display = p.role === 'guest' ? '' : 'none';
    $('.tabs button[data-tab="hub"]').classList.toggle('live', p.role !== 'off');
    $('#shNote').textContent = p.note || '';
    if (p.role === 'host') {
      const wait = p.waitingFor || [];
      $('#shHost .spnow').classList.toggle('live', p.status === 'ready');
      $('#shTitle').textContent = p.status !== 'ready' ? 'Starting…' : wait.length ? `Paused while ${wait.join(' and ')} ${wait.length > 1 ? 'load' : 'loads'}…`
        : n ? `Sharing with ${n === 1 ? peers[0].name : n + ' friends'}` : 'Sharing — waiting for friends to join';
      $('#shSub').textContent = p.settling ? 'Getting ready…' : (p.reach === 'internet' ? 'Everyone in the room can join from the chat.' : p.reach === 'manual' ? 'Everyone in the room on your network can join from the chat. Friends elsewhere can only if your port is open (below).' : 'Only people in the room on your network can join from the chat.')
        + (videoOn() ? '' : ' Play a video, open a page in Surf or put music on, and they get it too.');
    } else if (p.role === 'guest') {
      const live = p.status === 'connected';
      $('#shGuest .spnow').classList.toggle('live', live);
      $('#shGTitle').textContent = live ? `Watching with ${p.host || 'a friend'}` : p.status === 'reconnecting' ? 'Connection lost — trying again…' : 'Connecting…';
      $('#shGSub').textContent = !live ? '' : !S.videoName ? `${p.host || 'Your friend'} isn't playing a video right now.`
        : S.videoName + (p.own ? ' · playing your own copy of this file' : p.viaHost ? ` · ${p.quality === 'original' ? 'converted' : p.quality + 'p'} from ${p.host}'s PC` : '') + (p.ctrl ? '' : ` · only ${p.host} can control it`);
    }
    const nm = $('#shName');
    nm.placeholder = p.defaultName || 'Your name';
    if (document.activeElement !== nm) nm.value = sh.name || '';
    $('#shControl').checked = !!sh.control; $('#shWait').checked = !!sh.wait; $('#shInternet').checked = !!sh.internet;
    $('#shKeepLogs').checked = sh.keepLogs !== false;
    $('#shOnlineNotify').checked = sh.onlineNotify !== false;
    $('#shQuality').value = sh.quality || 'original';
    $('#shOverlay').value = sh.overlay || 'all';
    $('#shQNote').textContent = p.role === 'guest' && sh.quality !== p.quality ? `${p.host || 'Your friend'} is sending ${QNAME[p.quality] || p.quality} at most.` : '';
  }

  // ---------- video conversion: the box in Settings ----------
  let encKey = null;
  function syncConvertUI() {
    const v = S.video, encs = S.encoders || [], vi = S.videoInfo || {}, va = S.videoAudio || {};
    const key = encs.map((x) => x.id).join('|');
    if (key !== encKey) {
      encKey = key;
      const auto = encs.find((x) => x.auto);
      $('#vEnc').innerHTML = `<option value="auto">Automatic${auto ? ' (' + esc(auto.label) + ')' : ''}</option>` + encs.map((x) => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('');
    }
    $('#vEnc').value = encs.some((x) => x.id === v.enc) ? v.enc : 'auto';
    $('#vHdr').value = v.hdr || 'auto'; $('#vTone').value = v.tone || 'hable'; $('#vXq').value = String(v.xq || 'auto');
    const off = va.ffmpeg === false;
    for (const id of ['#vHdr', '#vTone', '#vEnc', '#vXq']) $(id).disabled = off;
    $('#xcNote').textContent = off ? 'Converting video needs ffmpeg.exe, which this copy of Drift is missing. Put it in Drift\'s "resources" folder and restart.'
      : (S.canTonemap === false ? 'This copy of ffmpeg can\'t convert HDR (it was built without the zscale and libplacebo filters). ' : '')
        + `This screen is ${myHdr() ? 'showing HDR, so HDR videos play as they are' : 'not showing HDR'}.`
        + (videoOn() && vi.hdr ? ` The video playing now is HDR${vi.dv ? ' (Dolby Vision)' : vi.hdr === 'hlg' ? ' (HLG)' : ''}${useX() ? ' and is being converted for this screen.' : '.'}` : videoOn() && useX() ? ' The video playing now is being converted.' : '')
        + ' Drift also converts videos in formats the built-in player can\'t play.';
  }

  // ---------- subtitles: the box in the Media tab ----------
  const LANGS = init.langs || [['en', 'English']];
  const langOpts = LANGS.map(([c, n]) => `<option value="${c}">${n}</option>`).join('');
  $('#subPref').innerHTML = langOpts;
  $('#subLang').innerHTML = langOpts + '<option value="">Any language</option>';
  $('#subLang').value = (S.subs || {}).lang || 'en';
  let subTrackKey = null, subFor = null, subRes = null, subJob = 0;
  const subMenuEl = $('#subMenu'), vccBtn = $('#vcc');
  const offStr = (v) => (!v ? 'In sync' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(Math.abs(v * 10 % 1) > 0.01 ? 2 : 1) + ' s');
  function placeSubMenu() {
    if (!subMenuEl.classList.contains('open')) return;
    const b = vccBtn.getBoundingClientRect(), w = subMenuEl.offsetWidth, h = subMenuEl.offsetHeight;
    subMenuEl.style.left = Math.round(Math.max(8, Math.min(innerWidth - w - 8, b.right - w))) + 'px';
    subMenuEl.style.top = Math.round(Math.max(8, b.top - 12 - h)) + 'px';
  }
  const subMenuTab = (name) => {
    subMenuEl.dataset.tab = name;
    for (const b of $$('.subTabs [data-sub-tab]', subMenuEl)) {
      const on = b.dataset.subTab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    }
    placeSubMenu();
    if (name === 'find' && subMenuEl.classList.contains('open')) $('#subQ').focus();
  };
  const subMenuOpen = (on) => {
    if (on) mixOpen(false);
    subMenuEl.classList.toggle('open', on);
    vccBtn.classList.toggle('lit', on);
    vccBtn.setAttribute('aria-expanded', String(on));
    if (on) { syncSubUI(); placeSubMenu(); }
  };
  function syncSubUI() {
    const si = S.subsInfo || { tracks: [] }, sb = S.subs || {}, tracks = si.tracks || [];
    const showVcc = videoOn() && tab === 'media';
    vccBtn.style.display = showVcc ? '' : 'none';
    vccBtn.classList.toggle('on', !!si.sel);
    if (!showVcc && subMenuEl.classList.contains('open')) subMenuOpen(false);
    if (si.file !== subFor) {       // a different video: start the online search over with its name filled in
      subFor = si.file; subRes = null; subJob++; renderSubResults();
      const g = si.guess || {};
      $('#subQ').value = g.title || ''; $('#subS').value = g.season || ''; $('#subE').value = g.episode || '';
    }
    const sel = si.sel || 'off';
    const key = sel + '|' + tracks.map((t) => t.id + t.label + (t.usable ? 1 : 0)).join('|');
    if (key !== subTrackKey) {
      subTrackKey = key;
      const items = [{ id: 'off', label: 'Off', usable: true }, ...tracks];
      $('#subTrackList').innerHTML = items.map((t) => {
        const active = t.id === sel;
        return `<button type="button" class="subTrackBtn${active ? ' active' : ''}" role="radio" aria-checked="${active}" data-id="${esc(t.id)}"${t.usable ? '' : ' disabled'}><span>${esc(t.label)}</span><i></i></button>`;
      }).join('');
    }
    $('#subNote').textContent = si.busy ? 'Reading subtitles…' : si.note ? si.note : !tracks.length ? 'None embedded' : !si.sel && tracks.some((t) => t.usable) ? `${tracks.filter((t) => t.usable).length} available` : '';
    $('#subOff').textContent = offStr(si.offset || 0);
    setVal($('#subSize'), sb.size || 1); setVal($('#subLift'), sb.lift || 0);
    $('#o-subSize').textContent = Math.round((sb.size || 1) * 100) + '%';
    $('#o-subLift').textContent = sb.lift ? '+' + Math.round(sb.lift) + '%' : 'Bottom';
    if (document.activeElement !== $('#subColor')) $('#subColor').value = sb.color || '#ffffff';
    $('#subBg').value = sb.bg || 'outline'; $('#subPref').value = sb.lang || 'en';
    placeSubMenu();
  }
  function renderSubResults() {
    const box = $('#subResults'), row = $('#subMatchRow');
    $('#subGo').disabled = $('#subLang').disabled = !!subRes?.busy;
    row.style.display = 'none';
    if (!subRes) { box.innerHTML = ''; placeSubMenu(); return; }
    if (subRes.busy) { box.innerHTML = '<p class="note">Searching…</p>'; placeSubMenu(); return; }
    if (!subRes.ok) { box.innerHTML = `<p class="note">${esc(subRes.error || 'The search failed.')}</p>`; placeSubMenu(); return; }
    const titles = subRes.titles || [], pk = subRes.picked;
    if (!pk) { box.innerHTML = '<p class="note">Nothing by that name was found. Check the spelling or try a shorter name.</p>'; placeSubMenu(); return; }
    if (titles.length > 1) {
      row.style.display = '';
      $('#subMatch').innerHTML = titles.map((t) => `<option value="${esc(t.id)}" data-type="${t.type}">${esc(t.name)}${t.year ? ' (' + t.year + ')' : ''} — ${t.type === 'series' ? 'show' : 'film'}</option>`).join('');
      $('#subMatch').value = pk.id;
    }
    const want = $('#subLang').value, wantName = (LANGS.find((l) => l[0] === want) || [])[1];
    if (!subRes.subs.length) {
      const others = (subRes.langs || []).map((c) => (LANGS.find((l) => l[0] === c) || [])[1]).filter(Boolean);
      box.innerHTML = `<p class="note">No ${wantName ? esc(wantName) + ' ' : ''}subtitles were found for ${esc(pk.name)}${pk.type === 'series' ? ' — check the season and episode numbers' : ''}.${others.length ? ' Other languages there: ' + esc(others.slice(0, 12).join(', ')) + '.' : ''}</p>`;
      placeSubMenu();
      return;
    }
    box.innerHTML = subRes.subs.map((s, i) => `<button class="subres" data-i="${i}" title="Use these subtitles"><b>${esc(s.langName)}</b><span>${esc(s.name)}</span>${s.score >= 4 ? '<em>Likely match</em>' : ''}</button>`).join('');
    placeSubMenu();
  }
  async function subSearch(id, type) {
    if (subRes?.busy) return;
    const text = $('#subQ').value.trim();
    if (!text) { toast('Type the name of the film or show first', 2400); return; }
    const job = ++subJob;
    subRes = { busy: true }; renderSubResults();
    const r = await api.subSearch({ text, season: parseInt($('#subS').value, 10) || 0, episode: parseInt($('#subE').value, 10) || 0, lang: $('#subLang').value, id, type }).catch(() => null);
    if (job !== subJob) return;
    subRes = r || { error: 'Couldn’t search for subtitles. Try again in a moment.' }; renderSubResults();
  }
  $('#subTrackList').addEventListener('click', (e) => {
    const b = e.target.closest('.subTrackBtn'); if (!b || b.disabled) return;
    subAsk = true;
    api.cmd({ type: 'sub-select', id: b.dataset.id });
  });
  for (const b of $$('.subTabs [data-sub-tab]', subMenuEl)) b.addEventListener('click', () => subMenuTab(b.dataset.subTab));
  $('#subFile').addEventListener('click', () => api.cmd({ type: 'sub-file' }));
  $('#subGo').addEventListener('click', () => subSearch());
  $('#subOnline').addEventListener('input', (e) => {
    if (subRes && e.target.matches('input')) { subJob++; subRes = null; renderSubResults(); }
  });
  for (const id of ['#subQ', '#subS', '#subE']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') subSearch(); });
  $('#subLang').addEventListener('change', () => { if (subRes && !subRes.busy && $('#subQ').value.trim()) subSearch(subRes.picked && subRes.picked.id, subRes.picked && subRes.picked.type); });
  $('#subMatch').addEventListener('change', (e) => subSearch(e.target.value, e.target.selectedOptions[0].dataset.type));
  $('#subResults').addEventListener('click', async (e) => {
    const el = e.target.closest('.subres'); if (!el || el.disabled || !subRes || !subRes.subs) return;
    const it = subRes.subs[+el.dataset.i]; if (!it) return;
    const job = subJob, label = el.querySelector('span');
    for (const b of $$('#subResults .subres')) b.disabled = true;
    label.textContent = 'Downloading…';
    const r = await api.subDownload({ id: it.id, url: it.url, name: it.name, lang: it.lang }).catch(() => null);
    if (job !== subJob) return;
    for (const b of $$('#subResults .subres')) b.disabled = false;
    label.textContent = it.name;
    if (r && r.ok) { $$('.subres.done').forEach((x) => x.classList.remove('done')); el.classList.add('done'); toast('Subtitles added — now showing', 2600); }
    else toast((r && r.error) || 'The download failed.', 5000);
  });
  $('#subPref').addEventListener('change', (e) => {
    api.cmd({ type: 'sub-lang', lang: e.target.value });
    if ($('#subLang').value !== e.target.value) {
      $('#subLang').value = e.target.value; subJob++; subRes = null; renderSubResults();
    }
  });
  $('#subSize').addEventListener('input', (e) => { fill(e.target); api.patch({ subs: { size: +e.target.value } }); });
  $('#subLift').addEventListener('input', (e) => { fill(e.target); api.patch({ subs: { lift: +e.target.value } }); });
  $('#subBg').addEventListener('change', (e) => api.patch({ subs: { bg: e.target.value } }));
  $('#subColor').addEventListener('input', (e) => api.patch({ subs: { color: e.target.value } }));
  $('#subTiming').addEventListener('click', (e) => { const d = e.target.dataset.d; if (d) api.cmd({ type: 'sub-offset', delta: +d }); });
  $('#subOffReset').addEventListener('click', () => api.cmd({ type: 'sub-offset', value: 0 }));
  addEventListener('resize', placeSubMenu);
  panel.addEventListener('transitionend', placeSubMenu);
  subMenuEl.addEventListener('mouseenter', () => { overPanel = true; });
  subMenuEl.addEventListener('mouseleave', () => { overPanel = false; armHide(); });
  vccBtn.addEventListener('click', (e) => {
    subMenuOpen(!subMenuEl.classList.contains('open'));
    if (!e.detail && subMenuEl.classList.contains('open')) subMenuEl.querySelector('.subTrackBtn.active, button:enabled')?.focus();
  });
  addEventListener('mousedown', (e) => { if (subMenuEl.classList.contains('open') && !subMenuEl.contains(e.target) && !vccBtn.contains(e.target)) subMenuOpen(false); }, true);
  subMenuEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { subMenuOpen(false); vccBtn.focus(); }
    if (['Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.stopPropagation();
  });
  const subNudge = (d) => { const v = Math.round((((S.subsInfo || {}).offset || 0) + d) * 20) / 20; api.cmd({ type: 'sub-offset', value: v }); toast('Subtitle timing: ' + offStr(v), 1400); };
  const subCycle = () => {
    const si = S.subsInfo || {}, ids = ['off', ...(si.tracks || []).filter((t) => t.usable).map((t) => t.id)];
    if (ids.length < 2) { toast('No subtitles for this video yet — use "Find online" in the CC menu.', 4000); return; }
    subAsk = true; api.cmd({ type: 'sub-select', id: ids[(ids.indexOf(si.sel || 'off') + 1) % ids.length] });
  };

  // ---------- video library (folders -> videos, with thumbnails) ----------
  let libRoot = '', libDir = '', lib = null, libJob = 0, folderKey = null, vTimer;
  const thumbs = new Map();          // path -> thumbnail and file metadata
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sizeStr = (b) => (b > 1e9 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB');
  const folderName = (p) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
  const vmain = $('.vmain'), mediaGrid = $('#vgrid');
  function libMessage(message) {
    lib = null;
    $('#vcrumb').textContent = '';
    vmain.classList.remove('has-groups');
    mediaGrid.classList.remove('has-groups', 'has-video', 'has-music', 'short-mixed');
    mediaGrid.replaceChildren(Object.assign(document.createElement('p'), { textContent: message }));
  }
  const libUnavailable = 'Can’t open this folder. Check the drive or connection, then select the folder again.';
  $('#libAdd').onclick = () => $('#addVFolder').click();
  $('#libOpen').onclick = () => $('#pickVideo').click();
  $('#playbackOptions').onclick = e => {
    const button = e.currentTarget;
    button.ariaExpanded = String(button.ariaExpanded !== 'true');
    if (button.ariaExpanded === 'true') $('#libPlayback').scrollIntoView({ block: 'nearest' });
  };
  function libraryView(kind, layout) {
    mediaGrid.dataset.kind = kind;
    mediaGrid.dataset.layout = layout;
    for (const b of $$('#libTools button')) b.ariaPressed = String(b.dataset.kind === kind || b.dataset.layout === layout);
    $('#libNoMatch').textContent = kind === 'music' ? 'No music in this selection.' : 'No videos in this selection.';
  }
  let priorLibraryKind, libraryLayout = 'grid';
  try { if (localStorage.getItem('drift.libraryLayout') === 'list') libraryLayout = 'list'; } catch {}
  libraryView('all', libraryLayout);
  $('#libTools').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    libraryView(b.dataset.kind || mediaGrid.dataset.kind, b.dataset.layout || mediaGrid.dataset.layout);
    if (b.dataset.kind) priorLibraryKind = undefined;
    if (b.dataset.layout) try { localStorage.setItem('drift.libraryLayout', b.dataset.layout); } catch {}
    mediaGrid.scrollTop = 0;
  };
  function folderLabel(path) {
    const name = folderName(path);
    const matches = S.video.folders.filter(f => folderName(f).toLowerCase() === name.toLowerCase());
    if (matches.length < 2) return name;
    const parts = path.split(/[\\/]/).filter(Boolean);
    for (let n = 2; n <= parts.length; n++) {
      const suffix = parts.slice(-n).join('/');
      if (matches.every(f => f === path || f.split(/[\\/]/).filter(Boolean).slice(-n).join('/') !== suffix)) return suffix;
    }
    return path;
  }
  function renderFolders() {
    const fs = S.video.folders || [], key = fs.join('|');
    if (key !== folderKey && !fs.includes(libRoot)) {
      clearTimeout(vTimer); libJob++;
      libRoot = fs[0] || ''; libDir = '';
      $('#vsearch').value = ''; $('#vsearch').hidden = !libRoot;
      libMessage(libRoot ? 'Opening folder…' : 'Add a folder to see your videos and music here, or open a file to play it now.');
    }
    if (key !== folderKey) {
      folderKey = key;
      $('#vfolders').innerHTML = fs.length ? fs.map((f) => `<div class="vf" data-p="${esc(f)}" title="${esc(f)}"><button class="folderOpen">${glyph("folder", 17)}<span>${esc(folderLabel(f))}</span></button><button class="folderRemove" aria-label="Remove ${esc(folderName(f))} from this list" title="Remove from this list (files are not deleted)">${glyph("close", 14)}</button></div>`).join('')
        : '<p class="note">No folders yet.</p>';
    }
    $$('#vfolders .vf').forEach((x) => {
      x.classList.toggle('active', x.dataset.p === libRoot);
      x.querySelector('.folderOpen').ariaPressed = String(x.dataset.p === libRoot);
    });       // every time: choosing a folder doesn't wait for new state
    if (tab === 'media' && panel.classList.contains('open') && libRoot && !libDir) openDir(libRoot);
    resumeMediaThumbs();
  }
  // A folder's (or a search's) files, split into videos and music. Each kind plays as its own list.
  function renderLibrary(full, previous) {
    lib.search = full;
    const group = (type, title, items, tile) => items.length
      ? `<div class="libGroup ${type}"><h3 data-count="${items.length}">${title}</h3>${items.map(tile).join('')}</div>` : '';
    const file = (v, i) => {
      const song = v.kind === 'audio';
      return `<button class="vt${song ? ' song' : ''}" data-${song ? 't' : 'i'}="${i}" title="${esc(full ? v.path : v.name)}"><div class="th">${song ? '♪' : '▶'}<i></i>${song ? '' : '<b class="pg"></b>'}</div><div class="nm">${esc(v.name.replace(/\.[^.]+$/, ''))}</div><div class="sz">${sizeStr(v.size)}</div></button>`;
    };
    mediaGrid.innerHTML = group('folder', 'Folders', lib.dirs, (d) => `<button class="vt dir" data-dir="${esc(d.path)}" title="${esc(d.name)}"><div class="th">${glyph("folder", 23)}</div><div class="nm">${esc(d.name)}</div></button>`)
      + group('video', 'Videos', lib.videos, file) + group('music', 'Music', lib.tracks, file)
      || (full ? '<p>No matching videos or songs. Try a shorter file name.</p>' : '<p>No videos or music in this folder.</p>');
    const hasDirs = lib.dirs.length > 0, hasVideos = lib.videos.length > 0, hasMusic = lib.tracks.length > 0;
    const hasGroups = hasDirs || hasVideos || hasMusic;
    vmain.classList.toggle('has-groups', hasGroups);
    mediaGrid.classList.toggle('has-groups', hasGroups);
    mediaGrid.classList.toggle('has-video', hasVideos);
    mediaGrid.classList.toggle('has-music', hasMusic);
    mediaGrid.classList.toggle('short-mixed', hasVideos && hasMusic && lib.dirs.length < 4 && lib.videos.length < 4 && lib.tracks.length < 4);
    mediaGrid.scrollTop = 0;
    // One index per folder or search. Thumbnail completion and playback ticks touch only their own tile.
    lib.files = new Map();
    for (const tile of mediaGrid.querySelectorAll('.vt:not(.dir)')) {
      const v = tile.dataset.t ? lib.tracks[+tile.dataset.t] : lib.videos[+tile.dataset.i];
      v.tile = tile;
      lib.files.set(v.path, v);
      // A new file should not force a seek for every older video that fell
      // out of the cache. Carry its picture over, keeping the new progress bar.
      const old = previous?.get(v.path);
      if (old?.thumbDur && sameFile(v, old) && !thumbs.has(v.path)) {
        const image = old.tile.querySelector('.th').style.backgroundImage;
        if (image) {
          const th = tile.querySelector('.th');
          th.style.backgroundImage = image;
          th.firstChild.textContent = '';
          th.querySelector('i').textContent = clockStr(old.thumbDur);
          v.thumbDur = old.thumbDur;
        }
      }
    }
    markPlaying();
  }
  const splitKinds = (files) => ({ videos: files.filter((f) => f.kind !== 'audio'), tracks: files.filter((f) => f.kind === 'audio') });
  const counted = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  // Back and forward through the folders opened, as in a file browser: ‹ › in the bar, Alt+← →, and the mouse's side buttons.
  // Each step remembers its folder in the list down the side too. Going somewhere new drops what was ahead.
  const libHist = []; let libAt = -1;
  const histOk = (h) => !!h && (S.video.folders || []).includes(h.root);       // (a folder taken off the list is skipped)
  const histStep = (d) => { for (let i = libAt + d; i >= 0 && i < libHist.length; i += d) if (histOk(libHist[i])) return i; return -1; };
  function libGo(d) {
    const i = histStep(d); if (i < 0) return false;
    libAt = i; libRoot = libHist[i].root;
    openDir(libHist[i].dir, true); renderFolders();
    return true;
  }
  const sameFile = (a, b) => a.mtimeMs != null && a.mtimeMs === b.mtimeMs && a.size === b.size;
  function unchangedFolder(next) {
    const sameList = (a, b) => a.length === b.length && a.every((v, i) => v.path === b[i].path && sameFile(v, b[i]));
    return lib.dirs.length === next.dirs.length && lib.dirs.every((d, i) => d.path === next.dirs[i].path)
      && sameList(lib.videos, next.videos) && sameList(lib.tracks, next.tracks);
  }
  async function openDir(dir, fromHist) {
    if (!dir) return;
    clearTimeout(vTimer); $('#vsearch').value = '';
    if (!fromHist) {
      const h = libHist[libAt];
      if (!h || h.dir !== dir || h.root !== libRoot) { libHist.splice(libAt + 1, Infinity, { root: libRoot, dir }); if (libHist.length > 60) libHist.shift(); libAt = libHist.length - 1; }
    }
    libDir = dir; const job = ++libJob;
    // Keep a finished grid while refreshing the listing. It can hold more
    // thumbnails than the cross-folder cache, without retaining a second copy.
    const refresh = lib?.complete && !lib.search && lib.dir === dir;
    if (refresh) $('#vcrumb').textContent = 'Opening folder…';
    else libMessage('Opening folder…');
    const data = await api.listDir(dir, 'media').catch(() => null);
    if (job !== libJob) return;
    if (!data || !data.dir || data.unavailable) { libMessage(libUnavailable); return; }
    const next = { ...data, ...splitKinds(data.videos) };
    const reuse = refresh && unchangedFolder(next);
    const previous = refresh ? lib.files : null;
    if (!reuse) lib = next;
    const what = [lib.videos.length || !lib.tracks.length ? counted(lib.videos.length, 'video', 'videos') : '', lib.tracks.length ? counted(lib.tracks.length, 'song', 'songs') : ''].filter(Boolean).join(' · ');
    $('#vcrumb').innerHTML = histBtns() + (data.parent ? '<button class="icon" data-nav="up" aria-label="Up to the folder this one is in" title="Up a folder">' + glyph("up", 16) + '</button>' : '') + `<b>${esc(data.name || '')}</b><span class="note" style="margin:0">${what}</span>`;
    if (reuse) { mediaGrid.scrollTop = 0; markPlaying(); }
    else renderLibrary(false, previous);
    if (tab === 'media' && panel.classList.contains('open')) $('#content').scrollTop = 0;
    if (!reuse) makeVideoThumbs(job);
  }
  const histBtns = () => {
    const back = histStep(-1) >= 0, fwd = histStep(1) >= 0;
    if (!back && !fwd) return '';
    return `<button class="icon" data-nav="back" aria-label="Back" title="Back (Alt+←)"${back ? '' : ' disabled'}>${glyph("left", 16)}</button>`
      + `<button class="icon" data-nav="fwd" aria-label="Forward" title="Forward (Alt+→)"${fwd ? '' : ' disabled'}>${glyph("right", 16)}</button>`;
  };
  async function searchVideos(q) {
    const job = ++libJob;
    libMessage('Searching this folder…');
    const res = await api.searchLib('media', libRoot, q).catch(() => null);
    if (job !== libJob) return;
    if (!res) { libMessage(libUnavailable); return; }
    lib = { dir: libRoot, name: `Results for "${q}"`, parent: null, dirs: [], ...splitKinds(res) }; libDir = libRoot;
    $('#vcrumb').innerHTML = `<b>${esc(lib.name)}</b><span class="note" style="margin:0">${res.length}${res.length >= 300 ? '+' : ''} found</span>`;
    renderLibrary(true);
    makeVideoThumbs(job);
  }

  function markPlaying() {
    if (!lib) return;
    const song = filesOn() ? S.music.playlist[S.nowPlaying.index] : '';
    const playing = videoOn() && lib.files.get(S.videoPath);
    const active = song ? lib.files.get(song) : playing;
    if (lib.active !== active) {
      if (lib.active) lib.active.tile.classList.remove('active');
      if (active) active.tile.classList.add('active');
      lib.active = active;
    }
    // Saved history is bounded even for huge folders. Include entries that were evicted.
    const saved = S.video.progress;
    if (lib.saved !== saved) {
      for (const path of Object.keys(lib.saved || {})) if (!saved?.[path]) paintProgress(lib.files.get(path));
      for (const path of Object.keys(saved || {})) paintProgress(lib.files.get(path));
      lib.saved = saved;
    }
    if (lib.playing !== playing) paintProgress(lib.playing);
    lib.playing = playing;
    paintProgress(playing);
  }
  // how far each video got (saved between sessions by main; the one playing now is live)
  function paintProgress(v) {
    if (!v || v.kind === 'audio') return;
    const r = S.video.progress?.[v.path];
    let k = 0;
    if (v.path === S.videoPath && videoOn() && vDur() > 0) k = Math.min(1, vTime() / vDur());
    else if (r) { const d = r.dur || v.thumbDur; k = r.done ? 1 : d ? Math.min(1, r.pos / d) : 0; }
    const pct = (k * 100).toFixed(1) + '%', on = k > 0.005;
    if (pct === v.pct && on === v.barOn) return;
    const bar = v.tile.querySelector('.pg');
    bar.style.setProperty('--p', pct);
    bar.classList.toggle('on', on);
    v.pct = pct; v.barOn = on;
  }
  function paintThumb(v, t) {
    const el = v.tile.querySelector('.th');
    if (v.kind === 'audio') {       // a song: its cover, whole, over a blurred copy of itself (style.css); its own title, and the artist by the size
      if (t.img) { el.style.setProperty('--art', `url("${t.img}")`); el.classList.add('art'); el.firstChild.textContent = ''; }
      const tile = el.parentElement, sz = tile.querySelector('.sz');
      if (t.title) tile.querySelector('.nm').textContent = t.title;
      if (t.artist && !sz.dataset.size) { sz.dataset.size = sz.textContent; sz.textContent = `${t.artist} · ${sz.textContent}`; }
    } else if (t.img) { el.style.backgroundImage = `url(${t.img})`; el.firstChild.textContent = ''; }
    if (t.dur) el.querySelector('i').textContent = clockStr(t.dur);
    if (v.kind !== 'audio' && t.dur) {
      v.thumbDur = t.dur;
      if (S.video.progress?.[v.path]) paintProgress(v);
    }
  }
  // one hidden player grabs a frame from each file in turn; results are cached while the app runs
  const tv = document.createElement('video'); tv.muted = true; tv.preload = 'metadata';
  const tcv = document.createElement('canvas'); tcv.width = 320; tcv.height = 180;
  let cancelGrab;
  function grab(url) {
    cancelGrab?.();       // the previous folder's timeout mustn't unload the next thumbnail
    return new Promise((res) => {
      let done = false; const out = { img: '', dur: 0 };
      const fin = () => { if (done) return; done = true; clearTimeout(to); cancelGrab = tv.onloadedmetadata = tv.onseeked = tv.onerror = null; tv.removeAttribute('src'); tv.load(); res(out); };
      const to = setTimeout(fin, 7000);
      cancelGrab = tv.onerror = fin;
      tv.onloadedmetadata = () => { out.dur = isFinite(tv.duration) ? tv.duration : 0; tv.currentTime = Math.min((out.dur || 10) * 0.12, 90); };
      let retries = 0;
      tv.onseeked = function capture() {
        if (done) return;
        try {
          const g = tcv.getContext('2d', { willReadFrequently: true }), vw = tv.videoWidth, vh = tv.videoHeight;
          if (vw && vh) {
            const k = Math.max(320 / vw, 180 / vh);
            g.clearRect(0, 0, 320, 180);
            g.drawImage(tv, (320 - vw * k) / 2, (180 - vh * k) / 2, vw * k, vh * k);
            // Electron can report seeked before a decoded frame reaches the canvas.
            if (g.getImageData(160, 90, 1, 1).data[3]) out.img = tcv.toDataURL('image/jpeg', 0.78);
            else if (retries++ < 3) { setTimeout(capture, 60); return; }
          }
        } catch { /* leave the placeholder */ }
        fin();
      };
      tv.src = url;
    });
  }
  function resumeMediaThumbs() {
    if (lib?.resumeThumbs && tab === 'media' && panelOpen()) {
      lib.resumeThumbs();
      lib.resumeThumbs = null;
    }
  }
  async function makeVideoThumbs(job) {       // a picture and the length for each video; for each song its length, and its cover, title and artist from its tags
    // Paint hits before inserting misses. Otherwise a folder just over capacity
    // evicts the next thumbnail on every insertion as we walk the list.
    const missing = [];
    for (const v of lib.files.values()) {
      if (v.thumbDur) continue;
      const t = thumbs.get(v.path);
      if (t && sameFile(v, t)) paintThumb(v, t);
      else missing.push(v);
    }
    for (const v of missing) {
      // Finish the current seek, then sleep until this grid is visible again.
      // Replacing the grid also drops its pending continuation.
      if (tab !== 'media' || !panelOpen()) await new Promise(resolve => { lib.resumeThumbs = resolve; });
      if (job !== libJob) return;
      const song = v.kind === 'audio';
      const [g, tags] = await Promise.all([grab(v.url), song ? api.songTags(v.path).catch(() => null) : null]);
      if (job !== libJob) return;
      const t = tags ? { ...g, img: tags.art || '', title: tags.title, artist: tags.artist } : g;
      thumbs.set(v.path, { ...t, size: v.size, mtimeMs: v.mtimeMs });
      if (thumbs.size > 200) thumbs.delete(thumbs.keys().next().value);
      paintThumb(v, t);
    }
    lib.complete = true;
  }

  // wiring
  document.addEventListener('change', (e) => { if (e.target.type === 'range' && !e.target.matches(':focus-visible')) e.target.blur(); });
  const P = (p) => api.patch(p);
  $$('.tabs button').forEach((x) => x.addEventListener('click', () => setTab(x.dataset.tab, true)));
  $('#dashboardMode').addEventListener('change', (e) => P({ dashboard: e.target.checked }));
  // Opening the drawer leaves the current page, media and room presence untouched.
  function closeDrawer(restoreFocus = false) {
    clearTimeout(menuTimer);
    hoverMenu = false;
    if (!drawer.open) return;
    drawer.close();
    homeBtn.ariaExpanded = 'false';
    armHide();
    if (restoreFocus) homeBtn.focus({ preventScroll: true });
  }
  function openDrawer(hover = false) {
    clearTimeout(menuTimer);
    if (!S.dashboard || !homeBtn.offsetWidth) return;
    if (drawer.open && !hoverMenu) return closeDrawer(true);
    hoverMenu = hover;
    syncDrawerCurrent();
    homeBtn.ariaExpanded = 'true';
    // Preview without taking keyboard focus from the current page.
    if (hover) { drawer.open = true; return; }
    mixOpen(false);
    if (!drawer.open) drawer.show();
    ($('[aria-current]', drawer) || $('[data-go]', drawer)).focus({ preventScroll: true });
  }
  // Reveal the button nearby without extending the menu's click or hover target.
  let homeBtnRect = null, homeBtnRectAt = 0;
  function clearHomeReveal() { homeBtn.classList.remove('pointerNear'); homeBtnRect = null; }
  addEventListener('resize', () => { homeBtnRect = null; });
  addEventListener('mousemove', e => {
    if (!homeBtn.classList.contains('videoPlaying') || homeBtn.hidden) return;
    const now = performance.now();
    if (!homeBtnRect || now - homeBtnRectAt > 500) {
      homeBtnRect = homeBtn.getBoundingClientRect();
      homeBtnRectAt = now;
    }
    const r = homeBtnRect, margin = 20;
    homeBtn.classList.toggle('pointerNear',
      e.clientX >= r.left - margin && e.clientX <= r.right + margin &&
      e.clientY >= r.top - margin && e.clientY <= r.bottom + margin);
  }, true);
  document.addEventListener('mouseleave', clearHomeReveal);
  addEventListener('blur', clearHomeReveal);
  homeBtn.onpointerenter = e => {
    clearTimeout(menuTimer);
    if (e.pointerType === 'mouse' && !e.buttons && !drawer.open)
      menuTimer = setTimeout(() => openDrawer(true), 180);
  };
  // The drawer shifts the room bar. Keep it still until the click reaches its button.
  const roomBar = $('#callBar');
  roomBar.onpointerenter = drawer.onpointerenter = () => clearTimeout(menuTimer);
  homeBtn.onpointerleave = drawer.onpointerleave = roomBar.onpointerleave = () => {
    clearTimeout(menuTimer);
    if (hoverMenu) menuTimer = setTimeout(closeDrawer, 220);
  };
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('#dashboard, #dashHome, #callBar')) closeDrawer();
  }, true);
  roomBar.addEventListener('click', () => closeDrawer());
  window.addEventListener('blur', () => closeDrawer());
  drawer.onfocusout = e => {
    if (e.relatedTarget && !drawer.contains(e.relatedTarget) && !roomBar.contains(e.relatedTarget) && e.relatedTarget !== homeBtn) closeDrawer();
  };
  const pickerTabs = { choose: 'scenes', library: 'media' };
  function dashNavigate(dest) {
    closeDrawer();
    if (dest === 'settings') return openSettings();
    if (dest === 'choose') scView('pick');
    if (panelOpen() && tab === (pickerTabs[dest] || dest) && (pickerTabs[dest] || dest === 'hub')) return;
    const screenDest = dest === 'scenes' || dest === 'media' || dest === 'surf' || (dest === 'broadcast' && !!window.broadcastUI?.hub() && !(bcHere() && !panelOpen()));
    if (!screenDest && !panel.classList.contains('show')) showPanel();
    if (dest === 'scenes' || dest === 'media') {
      setTab(dest, false, false);
    } else if (dest === 'broadcast') {
      if (!window.broadcastUI?.hub()) {
        setTab('hub');
        const pane = $('#chat').classList.contains('online') ? 'chat' : 'rooms';
        $('#roomNav [data-pane="' + pane + '"]').click();
      } else {
        setTab('broadcast', false, bcHere() && !panelOpen());
      }
    } else setTab(pickerTabs[dest] || dest, false);
    if (screenDest && panel.classList.contains('show')) hidePanel(true);
    if (kbNav) focusPanelTab();
    armHide();
  }
  homeBtn.onclick = () => {
    homeBtn.focus({ preventScroll: true });
  };
  homeBtn.oncontextmenu = () => closeDrawer();
  homeBtn.driftMenu = () => [
    { label: 'Scenes', act: () => dashNavigate('scenes') },
    { label: 'Media', act: () => dashNavigate('media') },
    { label: 'Surf', act: () => dashNavigate('surf') },
    { sep: true },
    { label: 'Choose scene', act: () => dashNavigate('choose') },
    { label: 'Media library', act: () => dashNavigate('library') },
    { sep: true },
    { label: 'Rooms & chat', act: () => dashNavigate('hub') },
    ...(window.broadcastUI?.hub() ? [{ label: $('#dashShare span')?.textContent || 'Share & watch', act: () => dashNavigate('broadcast') }] : []),
    { sep: true },
    { label: 'Settings', act: () => dashNavigate('settings') },
    ...(document.body.classList.contains('dash-open') ? [{ sep: true }, { label: 'Back to screen', key: 'Esc', act: () => closePanel() }] : []),
    { sep: true },
    { label: 'Exit Drift', danger: true, act: () => askQuit() },
  ];
  $('#dashExit').onclick = () => {
    closeDrawer();
    askQuit();
  };
  $('#dashConnection').onclick = () => dashNavigate('hub');
  function browseVideos() {
    closeDrawer();
    priorLibraryKind ??= mediaGrid.dataset.kind;
    showPanel();
    setTab('media', false);
    libraryView('video', mediaGrid.dataset.layout);
    $('.vmain').scrollTop = 0;
    if (kbNav) ($('#libWelcome').offsetWidth ? $('#libOpen') : $('#pickVideo')).focus();
  }
  videoButton.onclick = () => {
    if (panelOpen() && tab === 'media') {
      closePanel();
      showPanel();
      armHide();
      return;
    }
    browseVideos();
  };
  $('#dashBack').onclick = closePanel;
  drawer.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); askQuit(); return; }
    const row = e.target.closest('.dashRow');
    if (row && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      (e.key === 'ArrowLeft' ? row.firstElementChild : row.lastElementChild).focus();
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const items = $$('[data-go], #dashExit', drawer).filter((x) => !x.hidden), i = items.indexOf(document.activeElement);
    items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
      (i + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length].focus();
  };
  for (const b of $$('[data-go]', drawer)) {
    const dest = b.dataset.go;
    if (pickerTabs[dest]) b.innerHTML = glyph(dest === 'choose' ? 'grid' : 'folder', 16);
    else b.prepend($('.tabs button[data-tab="' + dest + '"] .tabIco').cloneNode(true));
    b.onclick = () => dashNavigate(dest);
  }
  // One-step destinations reuse the same controls as the Drift menu.
  function drawJumpResults() {
    const words = jumpSearch.value.toLowerCase().trim().split(/\s+/);
    const results = [];
    function add(view, title, detail, select, keywords = '') {
      const terms = [title, detail, keywords].join(' ').toLowerCase();
      if (!words.every(w => terms.includes(w))) return;
      const b = document.createElement('button'), text = document.createElement('span');
      text.textContent = title;
      const hint = document.createElement('small');
      hint.textContent = detail;
      b.append($('[data-go="' + view + '"] svg', drawer).cloneNode(true), text, hint);
      b.onclick = () => {
        jumpDialog.close();
        dashNavigate(view);
        select?.();
      };
      results.push(b);
    }
    for (const b of $$('[data-go]', drawer)) {
      if (!b.hidden) add(b.dataset.go, b.dataset.go === 'hub' ? 'Rooms & chat' : b.ariaLabel || b.textContent.trim(), 'View');
    }
    for (const b of $$('#scView button:not([data-v=pick])')) add('choose', b.textContent, 'Scenes', () => b.click(), b.dataset.v === 'sound' ? 'audio music' : '');
    add('choose', 'Music maker', 'Scenes · Sound', () => { scView('sound'); maker.open(); }, 'ambient loop sequencer compose jingle');
    for (const b of $$('.setNav button[data-cat]')) {
      const extra = b.dataset.cat === 'display' ? 'appearance theme style dashboard monitor icon pack fluent default sharp apex shark solid duo outline unlock scenes temporary'
        : b.dataset.cat === 'shaders' ? 'shader shaders pack filter post process custom studio universal stack bloom glow crt vhs retro cel flat tones posterize minimalist night oled crisp matte paper golden film noir cyber neon pink synthwave gameboy pixel art low res lowres chunky pixelate dither 8-bit 16-bit motion pixelize censored mosaic blur broadcast halftone dots comic print sketch ink manga screentone black white superhot crimson red pop drawing oil paint painterly risograph duotone thermal infrared heat lsd acid trip psychedelic rainbow warp kaleidoscope trippy' : '';
      add('settings', $('span', b).textContent, 'Settings', () => b.click(), b.dataset.cat === 'activity' ? 'personal stats statistics progress badges' : extra);
    }
    if (window.DriftSysShaders && jumpSearch.value.trim()) {
      for (const sh of window.DriftSysShaders.list) {
        add('settings', sh.name, 'Shader', () => {
          P({ sysShader: sh.id });
          toast(`Shader: ${sh.name}`, 1400);
        }, `shader ${sh.id} ${sh.tag} ${sh.desc}`);
      }
    }
    for (const f of S.video.folders || []) {
      add('library', folderLabel(f), 'Folder', () => {
        libraryView('all', mediaGrid.dataset.layout);
        $$('#vfolders .vf').find(row => row.dataset.p === f)?.click();
      }, f);
    }
    for (const b of $$('#scCats button')) add('choose', b.textContent, 'Collection', () => b.click());
    if (jumpSearch.value.trim()) {
      const query = jumpSearch.value.trim();
      add('settings', 'Search settings for “' + query + '”', 'Settings', () => {
        const input = $('#setFind');
        input.value = query;
        input.dispatchEvent(new Event('input'));
        input.focus();
      });
    }
    jumpResults.replaceChildren(...results);
    jumpResults.scrollTop = 0;
  }
  $('#dashJump').onclick = () => {
    closeDrawer();
    jumpSearch.value = '';
    drawJumpResults();
    clearTimeout(hideTimer);
    jumpDialog.showModal();
    jumpSearch.focus();
  };
  jumpDialog.onclose = armHide;
  jumpSearch.oninput = drawJumpResults;
  jumpDialog.onclick = e => { if (e.target === jumpDialog) jumpDialog.close(); };
  jumpDialog.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); jumpDialog.close(); }
    if (e.key === 'Enter' && e.target === jumpSearch) { e.preventDefault(); $('button', jumpResults)?.click(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const choices = [jumpSearch, ...$$('button', jumpResults)];
      choices[(choices.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length].focus();
    }
  };
  document.addEventListener('keydown', e => {
    if (!S.dashboard || !e.ctrlKey || e.key.toLowerCase() !== 'k' || isTextEntry(e.target) ||
        document.querySelector('dialog:modal, #confirm.on')) return;
    e.preventDefault(); e.stopPropagation(); $('#dashJump').click();
  }, true);
  $('#tiles').addEventListener('click', (e) => {
    const r = e.target.closest('.rot');
    if (r && S.autoCycle > 0) {                       // the corner tick: in or out of the rotation, without switching to the scene
      e.stopPropagation();
      const id = r.previousElementSibling.dataset.id, skip = S.cycleSkip || [];
      P({ cycleSkip: skip.includes(id) ? skip.filter((x) => x !== id) : [...skip, id] });
      return;
    }
    const t = e.target.closest('.tile'); if (!t) return;
    if (isLocked(t.dataset.id)) {
      if (isAchScene(t.dataset.id) && S.tempUnlockScenes) { promptGoldenToken(); return; }
      lockedSay(t.dataset.id);
      return;
    }
    if (t.dataset.id === 'video' && !S.video.files.length) { api.cmd({ type: 'pick-video', key: me.key }); return; }
    if (t.dataset.id === 'wallpaper' && sceneFor(S) === 'wallpaper') { panel.classList.remove('open'); window.WallpaperStudio?.open(); return; }
    const nextScene = t.dataset.id;
    P(S.mode === 'mix' ? { perDisplay: { [me.key]: nextScene } } : { scene: nextScene });
    if (S.dashboard) {
      if (nextScene !== 'video') {
        shown = nextScene; stillKey = ''; lastSceneStill = false; gameBgAt = 0;
        stage.style.opacity = 1; fading = false;
        syncCanvas(); syncGames();
      }
      closePanel();
    }
  });
  $('#palettes').addEventListener('click', (e) => {
    const t = e.target.closest('.sw'); if (!t) return;
    // the first time, Custom starts from the colours on screen right now
    if (t.dataset.id === 'custom' && !Array.isArray(S.customColors)) P({ customColors: currentColors().map(toHex), palette: 'custom' });
    else P({ palette: t.dataset.id });
  });
  let ccTimer = 0, ccPending = null;
  const sendCustom = (cols) => { ccPending = cols; S.customColors = cols; if (!ccTimer) ccTimer = setTimeout(() => { ccTimer = 0; P({ customColors: ccPending, palette: 'custom' }); }, 60); };
  $('#customRow').addEventListener('input', (e) => {
    if (e.target.type !== 'color') return;
    const cols = customNow(); cols[+e.target.dataset.i] = e.target.value; sendCustom(cols);
  });
  $('#customDark').addEventListener('click', () => {      // build a matching dark-to-light ramp from the main colour
    const [h, s] = rgbToHsl(hex(customNow()[2]));
    sendCustom([hslToHex(h, Math.min(s, 0.6), 0.05), hslToHex(h + 0.04, Math.min(1, s * 0.9), 0.22), customNow()[2], hslToHex(h - 0.06, Math.min(1, s + 0.1), 0.86)]);
  });
  $('#cycleSecs').addEventListener('change', (e) => P({ cycleSecs: +e.target.value }));
  $('#overlay').addEventListener('change', (e) => P({ overlay: e.target.value }));
  $('#algoInfo').addEventListener('change', (e) => P({ algoInfo: e.target.checked }));
  $('#modeHint').addEventListener('click', () => { $('.setNav [data-cat="display"]').click(); openSettings(); });       // (setCat: further down, a function declaration)
  $('#mode').addEventListener('click', (e) => { const v = e.target.dataset.v; if (v) P((v === 'mirror' || v === 'span') && S.mode !== v ? { mode: v, mirrorFrom: { key: me.key, tab: screenTab } } : { mode: v }); });       // (into Mirror or Span: every monitor takes what this one shows)
  // Ambient sound, in Scenes: a preset, a custom audio file, or Off. Music from the library takes over from it while it plays, and it comes back after.
  $('#presets').addEventListener('click', (e) => {
    const t = e.target.closest('.preset'); if (!t) return;
    if (t.dataset.id === 'off') P({ music: { ambientOff: true, ...(S.music.source === 'generative' ? { source: 'off' } : {}) } });
    else if (t.dataset.id === 'custom') {
      if (S.music.ambientFile) P({ music: { preset: 'custom', ambientOff: false, source: 'generative', playing: true } });
      else api.cmd({ type: 'pick-ambient' });
    }
    else P({ music: { preset: t.dataset.id, ambientOff: false, source: 'generative', playing: true } });
  });
  const ambDropTargets = [$('.preset[data-id="custom"]'), $('#ambFileBar')].filter(Boolean);
  for (const el of ambDropTargets) {
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('dragover'); });
    el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('dragover'); });
    el.addEventListener('drop', (e) => {
      e.preventDefault(); el.classList.remove('dragover');
      const files = e.dataTransfer && e.dataTransfer.files ? [...e.dataTransfer.files] : [];
      const paths = files.map((f) => api.pathOf(f)).filter(Boolean);
      if (paths.length) api.cmd({ type: 'set-ambient-file', paths, append: !!(S.music.ambientFiles && S.music.ambientFiles.length) });
    });
  }
  if ($('#openMood')) $('#openMood').addEventListener('click', () => {
    const bar = $('#moodBar'); if (!bar) return;
    bar.hidden = !bar.hidden;
    $('#openMood').setAttribute('aria-expanded', String(!bar.hidden));
  });
  if ($('#moodChips')) $('#moodChips').addEventListener('click', (e) => {
    const b = e.target.closest('.moodChip'); if (!b) return;
    const pr = MOOD_PRESETS[b.dataset.mood]; if (!pr) return;
    P({ music: { mood: { ...pr } } });
  });
  if ($('#moodReset')) $('#moodReset').addEventListener('click', () => P({ music: { mood: { ...MOOD_PRESETS.neutral } } }));
  for (const [id, key] of [['moodWarmth', 'warmth'], ['moodSpace', 'space'], ['moodPace', 'pace'], ['moodDrift', 'drift']]) {
    if ($('#' + id)) $('#' + id).addEventListener('input', (e) => { fill(e.target); P({ music: { mood: { [key]: +e.target.value } } }); });
  }
  if ($('#moodMedia')) $('#moodMedia').addEventListener('change', (e) => P({ music: { mood: { applyToMedia: e.target.checked } } }));
  let loopLibRenaming = false;
  function syncLoopLibUI() {
    const bar = $('#loopLibBar'); if (!bar) return;
    const show = S.music.preset === 'loop' || ($('#musicMaker') && !$('#musicMaker').hidden);
    bar.hidden = !show;
    if (!show) return;
    const saved = Array.isArray(S.music.savedLoops) ? S.music.savedLoops : [];
    const activeId = S.music.activeLoopId || '';
    const sel = $('#loopLibSelect');
    if (sel && !loopLibRenaming) {
      const key = activeId + '|' + saved.map((x) => `${x.id}:${x.name}`).join('\n');
      if (sel.dataset.key !== key) {
        sel.dataset.key = key;
        sel.innerHTML = `<option value="">Current (unsaved)</option>` + saved.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
      }
      sel.value = saved.some((x) => x.id === activeId) ? activeId : '';
    }
    const hasActive = saved.some((x) => x.id === activeId);
    if ($('#loopLibRename')) $('#loopLibRename').hidden = !hasActive || loopLibRenaming;
    if ($('#loopLibDel')) $('#loopLibDel').hidden = !hasActive || loopLibRenaming;
  }
  function saveLoopSlot(asNew = false) {
    const saved = Array.isArray(S.music.savedLoops) ? S.music.savedLoops.map((x) => ({ ...x })) : [];
    const cur = S.music.loop;
    const activeId = S.music.activeLoopId || '';
    const existingIdx = !asNew && activeId ? saved.findIndex((x) => x.id === activeId) : -1;
    if (existingIdx >= 0) {
      saved[existingIdx] = { ...saved[existingIdx], updatedAt: Date.now(), loop: cur };
      P({ music: { savedLoops: saved, activeLoopId: saved[existingIdx].id } });
      toast(`Saved "${saved[existingIdx].name}"`);
    } else {
      const id = 'loop-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      const name = `Loop ${saved.length + 1}`;
      saved.unshift({ id, name, updatedAt: Date.now(), loop: cur });
      P({ music: { savedLoops: saved.slice(0, 24), activeLoopId: id } });
      toast(`Saved as "${name}"`);
    }
  }
  if ($('#openMaker')) $('#openMaker').addEventListener('click', () => setTimeout(syncLoopLibUI, 0));
  if ($('#loopLibSelect')) $('#loopLibSelect').addEventListener('change', (e) => {
    const id = e.target.value;
    if (!id) { P({ music: { activeLoopId: '' } }); return; }
    const entry = (S.music.savedLoops || []).find((x) => x.id === id);
    if (entry) P({ music: { loop: entry.loop, activeLoopId: entry.id, preset: 'loop', ambientOff: false, source: 'generative', playing: true } });
  });
  if ($('#loopLibSave')) $('#loopLibSave').addEventListener('click', () => saveLoopSlot(false));
  if ($('#loopLibSaveNew')) $('#loopLibSaveNew').addEventListener('click', () => saveLoopSlot(true));
  if ($('#loopLibRename')) $('#loopLibRename').addEventListener('click', () => {
    const entry = (S.music.savedLoops || []).find((x) => x.id === S.music.activeLoopId);
    const inp = $('#loopLibName'), sel = $('#loopLibSelect');
    if (!entry || !inp || !sel) return;
    loopLibRenaming = true;
    sel.hidden = true; inp.hidden = false; inp.value = entry.name;
    if ($('#loopLibRename')) $('#loopLibRename').hidden = true;
    if ($('#loopLibDel')) $('#loopLibDel').hidden = true;
    inp.focus(); inp.select();
  });
  if ($('#loopLibName')) {
    const commitRename = (saveIt) => {
      if (!loopLibRenaming) return;
      loopLibRenaming = false;
      const inp = $('#loopLibName'), sel = $('#loopLibSelect');
      const nextName = inp.value.trim().slice(0, 60);
      inp.hidden = true; sel.hidden = false;
      if (saveIt && nextName && S.music.activeLoopId) {
        const saved = (S.music.savedLoops || []).map((x) => (x.id === S.music.activeLoopId ? { ...x, name: nextName, updatedAt: Date.now() } : x));
        P({ music: { savedLoops: saved } });
      }
      syncLoopLibUI();
    };
    $('#loopLibName').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitRename(true); }
      else if (e.key === 'Escape') { e.preventDefault(); commitRename(false); }
    });
    $('#loopLibName').addEventListener('blur', () => commitRename(true));
  }
  if ($('#loopLibDel')) $('#loopLibDel').addEventListener('click', () => {
    if (!S.music.activeLoopId) return;
    const saved = (S.music.savedLoops || []).filter((x) => x.id !== S.music.activeLoopId);
    P({ music: { savedLoops: saved, activeLoopId: '' } });
    toast('Saved loop deleted');
  });
  if ($('#ambFilePick')) $('#ambFilePick').addEventListener('click', () => api.cmd({ type: 'pick-ambient', append: !!(S.music.ambientFiles && S.music.ambientFiles.length) }));
  if ($('#ambFileFolder')) $('#ambFileFolder').addEventListener('click', () => api.cmd({ type: 'pick-ambient-folder', append: !!(S.music.ambientFiles && S.music.ambientFiles.length) }));
  if ($('#ambFilePrev')) $('#ambFilePrev').addEventListener('click', () => {
    const files = S.music.ambientFiles || []; if (files.length < 2) return;
    const idx = ((S.music.ambientIndex | 0) - 1 + files.length) % files.length;
    P({ music: { ambientIndex: idx } });
  });
  if ($('#ambFileNext')) $('#ambFileNext').addEventListener('click', () => {
    const files = S.music.ambientFiles || []; if (files.length < 2) return;
    const idx = ((S.music.ambientIndex | 0) + 1) % files.length;
    P({ music: { ambientIndex: idx } });
  });
  if ($('#ambFileShuffle')) $('#ambFileShuffle').addEventListener('click', () => P({ music: { ambientShuffle: !S.music.ambientShuffle } }));
  if ($('#ambFileXfade')) $('#ambFileXfade').addEventListener('click', () => P({ music: { ambientCrossfade: (S.music.ambientCrossfade || 0) > 0 ? 0 : 4 } }));
  if ($('#ambFileList')) $('#ambFileList').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      const i = +del.dataset.del;
      const files = (S.music.ambientFiles || []).filter((_, idx) => idx !== i);
      const curIdx = S.music.ambientIndex | 0;
      const nextIdx = i < curIdx ? curIdx - 1 : Math.min(curIdx, Math.max(0, files.length - 1));
      P({ music: { ambientFiles: files, ambientIndex: nextIdx, ...(files.length === 0 && S.music.preset === 'custom' ? { preset: 'pads' } : {}) } });
      return;
    }
    const row = e.target.closest('.ambTrackRow[data-idx]');
    if (row) P({ music: { ambientIndex: +row.dataset.idx, preset: 'custom', ambientOff: false, source: 'generative', playing: true } });
  });
  if ($('#ambFileClear')) $('#ambFileClear').addEventListener('click', () => {
    P({ music: { ambientFiles: [], ambientFile: '', ambientIndex: 0, ...(S.music.preset === 'custom' ? { preset: 'pads' } : {}) } });
  });
  $('#stopMusic').addEventListener('click', () => P({ music: { source: S.music.ambientOff ? 'off' : 'generative', playing: true } }));
  $('#monitors').addEventListener('click', (e) => {
    const t = e.target.closest('.mon'); if (!t) return; const i = +t.dataset.i;
    if (S.windowed) {
      const existing = (S.winList || []).find((w) => w.monitor === i);
      if (existing) api.cmd({ type: 'win', op: 'focus', key: existing.key });
      else api.cmd({ type: 'win', op: 'new', monitor: i });
      return;
    }
    const off = S.displaysOff.includes(i) ? S.displaysOff.filter((x) => x !== i) : [...S.displaysOff, i];
    if (off.length >= liveDisplays().length) { toast('At least one monitor has to stay on'); return; }
    P({ displaysOff: off });
  });
  for (const k of ['speed', 'brightness', 'reactivity']) $('#' + k).addEventListener('input', (e) => { fill(e.target); P({ [k]: +e.target.value }); });
  $('#volume').addEventListener('input', (e) => { fill(e.target); P({ music: { volume: +e.target.value } }); });
  if ($('#natureVolume')) $('#natureVolume').addEventListener('input', (e) => { fill(e.target); P({ music: { natureVolume: +e.target.value } }); });
  if ($('#ambientYield')) $('#ambientYield').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    P({ ambientYield: b.dataset.v });
  });
  if ($('#ambRotate')) $('#ambRotate').addEventListener('change', (e) => {
    const v = e.target.value;
    P({ music: { autoRotate: v === 'end' ? 'end' : +v } });
  });
  let ambFadeTick = 0;
  function syncAmbFadeUI() {
    const left = (S.ambientFadeAt || 0) - Date.now();
    const el = $('#ambFadeLeft'), sel = $('#ambFade'), box = $('#ambFadeBox');
    if (left > 0) {
      const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
      if (el) { el.textContent = `${m}:${String(s).padStart(2, '0')}`; el.hidden = false; }
      if (box) box.classList.add('is-on');
      if (!ambFadeTick) ambFadeTick = setInterval(syncAmbFadeUI, 1000);
    } else {
      if (el) el.hidden = true;
      if (box) box.classList.remove('is-on');
      if (sel && document.activeElement !== sel) sel.value = '0';
      if (ambFadeTick) { clearInterval(ambFadeTick); ambFadeTick = 0; }
    }
  }
  if ($('#ambFade')) $('#ambFade').addEventListener('change', (e) => {
    const mins = +e.target.value;
    P({ ambientFadeAt: mins > 0 ? Date.now() + mins * 60000 : 0 });
  });
  $$('[data-nature]').forEach((x) => x.addEventListener('input', () => { fill(x); syncNat(x); P({ music: { nature: { [x.dataset.nature]: +x.value } } }); }));
  // a nature tile's picture turns it off, and back on at the level it had (or halfway)
  const natLast = {};
  $$('.nat .natIcon').forEach((b) => b.addEventListener('click', () => {
    const k = b.closest('.nat').dataset.nat, v = +S.music.nature[k] || 0;
    if (v > 0) natLast[k] = v;
    P({ music: { nature: { [k]: v > 0 ? 0 : natLast[k] || 0.5 } } });
  }));
  for (const k of ['autoCycle', 'quality', 'fps']) $('#' + k).addEventListener('change', (e) => P({ [k]: +e.target.value }));
  for (const [pack, label] of [['fluent', 'Fluent'], ['solid', 'Solid'], ['outline', 'Outline'], ['duo', 'Duo'], ['apex', 'Apex']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.iconPack = pack;
    if (pack === 'fluent') b.title = 'Fluent · Default icon pack';
    if (pack === 'apex') b.title = 'Apex · Shark fins and electric cyan';
    b.innerHTML = '<span>' + ['scenes', 'media', 'hub'].map(name => glyph(name, 19)).join('') + '</span>' + label;
    b.onclick = () => P({ iconPack: pack });
    $('#iconPacks').append(b);
  }
  for (const option of $('#surfTheme').options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.theme = option.value;
    b.textContent = option.label.split(' (')[0];
    b.title = option.label;
    b.addEventListener('click', () => P({ surfTheme: option.value }));
    $('#dashStyles').append(b);
  }
  $('#surfTheme').addEventListener('change', (e) => P({ surfTheme: e.target.value }));
  // Settings → Shaders: Minecraft-style visual shader pack browser, strength & scope controls
  let sysShaderFilterCat = 'all';
  let sysShaderUiKey = '';
  const shaderQuickEl = $('#shaderQuick');
  let lastNonOffShader = (S.sysShader && S.sysShader !== 'off') ? S.sysShader : 'bloom';
  function renderSysShaderList() {
    sysShaderUiKey = '';
    const host = $('#sysShaderList');
    if (!host || !window.DriftSysShaders) return;
    const all = window.DriftSysShaders.list;
    const makeCard = (sh) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'shCard';
      b.dataset.shader = sh.id;
      b.setAttribute('aria-pressed', String((S.sysShader || 'off') === sh.id));
      const optCount = Array.isArray(sh.opts) ? sh.opts.length : 0;
      const optLabel = optCount === 1 ? '+1 option' : `+${optCount} options`;
      const optPill = optCount ? `<span class="shPrevOpts" title="${optCount} extra ${optCount === 1 ? 'option' : 'options'} beyond strength">${optLabel}</span>` : '';
      b.innerHTML = `<div class="shPrev" style="background:${sh.swatch}"><span class="shPrevTag">${sh.tag}</span>${optPill}</div>`
        + `<div class="shMeta"><b>${sh.name}</b><em>${sh.desc}</em></div>`;
      b.addEventListener('click', () => {
        const next = sh.id === (S.sysShader || 'off') && sh.id !== 'off' ? 'off' : sh.id;
        P({ sysShader: next });
      });
      return b;
    };
    host.replaceChildren();
    const groups = sysShaderFilterCat === 'all'
      ? [
          { title: 'Default', items: all.filter((s) => s.group === 'none') },
          { title: 'Practical', items: all.filter((s) => s.group === 'practical') },
          { title: 'Cinematic & Stylized', items: all.filter((s) => s.group === 'cool') },
        ]
      : [{ title: sysShaderFilterCat === 'practical' ? 'Practical' : 'Cinematic & Stylized', items: all.filter((s) => s.group === sysShaderFilterCat) }];
    for (const g of groups) {
      if (!g.items.length) continue;
      const h = document.createElement('div');
      h.className = 'shGroupHead';
      h.textContent = g.title;
      const grid = document.createElement('div');
      grid.className = 'shGrid';
      for (const sh of g.items) grid.appendChild(makeCard(sh));
      host.append(h, grid);
    }
  }
  function syncSysShadersUI() {
    if (!window.DriftSysShaders || !$('#sysShaderList')) return;
    const curId = S.sysShader || 'off';
    if (curId !== 'off') lastNonOffShader = curId;
    const sh = window.DriftSysShaders.get(curId);
    const str = Number.isFinite(+S.sysShaderStrength) ? +S.sysShaderStrength : 1;
    const sc = S.sysShaderScope === 'content' ? 'content' : 'all';
    const uiKey = [curId, str.toFixed(3), sc, JSON.stringify((S.sysShaderOpts && S.sysShaderOpts[curId]) || null), JSON.stringify(S.shaderOverlay || null), sysShaderFilterCat].join('|');
    if (uiKey === sysShaderUiKey) return;
    sysShaderUiKey = uiKey;
    $('#sysShaderDot').style.background = sh.swatch;
    $('#sysShaderName').textContent = sh.name;
    $('#sysShaderTag').textContent = sh.tag;
    const optBadge = $('#sysShaderOptBadge');
    if (optBadge) {
      const optCount = Array.isArray(sh.opts) ? sh.opts.length : 0;
      optBadge.hidden = !optCount;
      if (optCount) optBadge.textContent = optCount === 1 ? '+1 option' : `+${optCount} options`;
    }
    $('#sysShaderDesc').textContent = sh.desc;
    $('#sysShaderOff').hidden = sh.id === 'off';
    setVal($('#sysShaderStrength'), str);
    $('#o-sysShaderStrength').textContent = Math.round(str * 100) + '%';
    for (const b of $$('#sysShaderScope button')) setPressed(b, b.dataset.v === sc);
    for (const b of $$('#sysShaderList .shCard')) setPressed(b, b.dataset.shader === sh.id);
    renderSysShaderCustom(sh);
    syncShaderProjUI();
    syncSbShaders();
    if (shaderQuickEl && shaderQuickEl.classList.contains('open')) syncShaderQuick();
  }
  let sysShaderCustomId = '';
  function fmtShaderOpt(d, v) {
    if (d.unit === '%') return Math.round(v * 100) + '%';
    if (d.unit === 'px') return (Number.isInteger(v) ? v : v.toFixed(1)) + 'px';
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  }
  function setSysShaderOpt(shId, key, val) {
    const all = S.sysShaderOpts && typeof S.sysShaderOpts === 'object' ? { ...S.sysShaderOpts } : {};
    all[shId] = { ...(all[shId] || {}), [key]: val };
    P({ sysShaderOpts: all });
  }
  function setSysShaderOptsBag(shId, vals) {
    const all = S.sysShaderOpts && typeof S.sysShaderOpts === 'object' ? { ...S.sysShaderOpts } : {};
    all[shId] = { ...vals };
    P({ sysShaderOpts: all });
  }
  function resetSysShaderOpts(shId) {
    const all = S.sysShaderOpts && typeof S.sysShaderOpts === 'object' ? { ...S.sysShaderOpts } : {};
    delete all[shId];
    P({ sysShaderOpts: all });
  }
  function renderSysShaderCustom(sh) {
    const host = $('#sysShaderCustom');
    if (!host || !window.DriftSysShaders) return;
    if (!sh || !Array.isArray(sh.opts) || !sh.opts.length) {
      host.hidden = true;
      sysShaderCustomId = '';
      return;
    }
    const vals = window.DriftSysShaders.resolveOpts(sh.id, S.sysShaderOpts && S.sysShaderOpts[sh.id]);
    const isDirty = sh.opts.some((d) => vals[d.key] !== d.def);
    host.hidden = false;
    if (sysShaderCustomId !== sh.id) {
      sysShaderCustomId = sh.id;
      host.replaceChildren();
      const head = document.createElement('div');
      head.className = 'shCustomHead';
      const title = document.createElement('span');
      title.className = 'shCustomTitle';
      title.textContent = `Customize ${sh.name}`;
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'shCustomReset';
      reset.textContent = 'Reset';
      reset.addEventListener('click', () => resetSysShaderOpts(sh.id));
      head.append(title, reset);
      host.append(head);

      if (Array.isArray(sh.presets) && sh.presets.length) {
        const bar = document.createElement('div');
        bar.className = 'shPresets';
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', `${sh.name} presets`);
        for (let i = 0; i < sh.presets.length; i++) {
          const pr = sh.presets[i];
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'shPresetBtn';
          btn.textContent = pr.label;
          btn.dataset.presetIdx = String(i);
          btn.addEventListener('click', () => setSysShaderOptsBag(sh.id, pr.vals));
          bar.append(btn);
        }
        host.append(bar);
      }

      for (const d of sh.opts) {
        const row = document.createElement('div');
        row.className = d.type === 'range' ? 'optRow slideRow' : 'optRow';
        row.dataset.optKey = d.key;
        const text = document.createElement('div');
        text.className = 'optText';
        const b = document.createElement('b');
        b.textContent = d.label;
        if (d.type === 'range') {
          const out = document.createElement('output');
          out.dataset.optOut = d.key;
          b.append(out);
        }
        const em = document.createElement('em');
        em.textContent = d.desc || '';
        text.append(b, em);
        row.append(text);

        if (d.type === 'range') {
          const inp = document.createElement('input');
          inp.type = 'range';
          inp.min = String(d.min);
          inp.max = String(d.max);
          inp.step = String(d.step);
          inp.setAttribute('aria-label', d.label);
          inp.dataset.optInp = d.key;
          let optTimer = 0;
          inp.addEventListener('input', () => {
            const v = +inp.value;
            const out = row.querySelector(`[data-opt-out="${d.key}"]`);
            if (out) out.textContent = fmtShaderOpt(d, v);
            const all = S.sysShaderOpts && typeof S.sysShaderOpts === 'object' ? { ...S.sysShaderOpts } : {};
            all[sh.id] = { ...(all[sh.id] || {}), [d.key]: v };
            window.DriftSysShaders.apply(S.sysShader || 'off', S.sysShaderStrength ?? 1, S.sysShaderScope || 'all', all);
            clearTimeout(optTimer);
            optTimer = setTimeout(() => setSysShaderOpt(sh.id, d.key, v), 50);
          });
          inp.addEventListener('change', () => {
            clearTimeout(optTimer);
            setSysShaderOpt(sh.id, d.key, +inp.value);
          });
          row.append(inp);
        } else if (d.type === 'color') {
          const ctrl = document.createElement('div');
          ctrl.className = 'shColorCtrl';
          if (Array.isArray(d.presets) && d.presets.length) {
            const sws = document.createElement('div');
            sws.className = 'shSwatches';
            for (const hex of d.presets) {
              const sw = document.createElement('button');
              sw.type = 'button';
              sw.className = 'shSw';
              sw.style.background = hex;
              sw.title = hex.toUpperCase();
              sw.dataset.optSw = d.key;
              sw.dataset.hex = hex.toLowerCase();
              sw.addEventListener('click', () => setSysShaderOpt(sh.id, d.key, hex.toLowerCase()));
              sws.append(sw);
            }
            ctrl.append(sws);
          }
          const pick = document.createElement('input');
          pick.type = 'color';
          pick.className = 'shColorPick';
          pick.title = `Pick custom ${d.label.toLowerCase()}`;
          pick.setAttribute('aria-label', d.label);
          pick.dataset.optInp = d.key;
          pick.addEventListener('input', () => setSysShaderOpt(sh.id, d.key, pick.value.toLowerCase()));
          ctrl.append(pick);
          row.append(ctrl);
        } else if (d.type === 'seg') {
          const seg = document.createElement('div');
          seg.className = 'seg';
          seg.setAttribute('role', 'group');
          seg.setAttribute('aria-label', d.label);
          for (const o of d.options) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = o.label;
            btn.dataset.optSeg = d.key;
            btn.dataset.v = o.v;
            btn.addEventListener('click', () => setSysShaderOpt(sh.id, d.key, o.v));
            seg.append(btn);
          }
          row.append(seg);
        }
        host.append(row);
      }
    }
    const resetBtn = host.querySelector('.shCustomReset');
    if (resetBtn) resetBtn.hidden = !isDirty;
    if (Array.isArray(sh.presets) && sh.presets.length) {
      for (const btn of host.querySelectorAll('.shPresetBtn')) {
        const pr = sh.presets[+btn.dataset.presetIdx];
        const match = !!(pr && Object.entries(pr.vals).every(([k, pv]) => Math.abs((vals[k] ?? 0) - pv) < 1e-4));
        setPressed(btn, match);
      }
    }
    for (const d of sh.opts) {
      const v = vals[d.key];
      if (d.type === 'range') {
        const inp = host.querySelector(`[data-opt-inp="${d.key}"]`);
        if (inp) setVal(inp, v);
        const out = host.querySelector(`[data-opt-out="${d.key}"]`);
        if (out) out.textContent = fmtShaderOpt(d, v);
      } else if (d.type === 'color') {
        const pick = host.querySelector(`[data-opt-inp="${d.key}"]`);
        if (pick && document.activeElement !== pick) pick.value = v;
        for (const sw of host.querySelectorAll(`[data-opt-sw="${d.key}"]`)) {
          setPressed(sw, sw.dataset.hex === v);
        }
      } else if (d.type === 'seg') {
        for (const btn of host.querySelectorAll(`[data-opt-seg="${d.key}"]`)) {
          setPressed(btn, btn.dataset.v === v);
        }
      }
    }
  }
  let shProjLoading = false;
  function syncShaderProjUI() {
    const box = $('#shProj');
    if (!box) return;
    const ov = S.shaderOverlay || {};
    const active = !!ov.active;
    const live = !!ov.live;
    const armedOnly = !!ov.armedOnly;
    const src = ov.source;
    const fps = ov.fps === 30 ? 30 : (ov.fps === 120 ? 120 : 60);
    box.classList.toggle('live', live);
    const pill = $('#shProjPill');
    pill.hidden = !active;
    pill.classList.toggle('armed', armedOnly || ov.state === 'error');
    pill.textContent = ov.state === 'error' ? 'Error' : (live ? 'Live' : (armedOnly ? 'Armed' : 'Starting'));
    const note = $('#shProjNote');
    if (ov.error) {
      note.textContent = ov.error;
    } else if (active && src) {
      note.textContent = armedOnly
        ? `Armed for ${src.title} — pick any shader below to project it.`
        : `Projecting ${window.DriftSysShaders.get(S.sysShader || 'off').name} over ${src.title} (${fps} fps).`;
    } else {
      note.textContent = 'Send the active shader over another monitor or borderless/windowed game.';
    }
    $('#shProjSnap').hidden = !live;
    $('#shProjStop').hidden = !active;
    $('#shProjPick').textContent = active ? 'Switch target' : 'Pick screen or game';
    for (const b of $$('#shProjFps button')) setPressed(b, +b.dataset.fps === fps);
    for (const b of $$('#shProjList .shProjItem')) setPressed(b, !!(src && b.dataset.id === src.id));
  }
  async function loadShaderProjSources() {
    const list = $('#shProjList');
    if (!list || !window.drift.shaderOverlaySources || shProjLoading) return;
    shProjLoading = true;
    list.innerHTML = '<div class="shProjEmpty">Scanning monitors and windows…</div>';
    try {
      const res = await window.drift.shaderOverlaySources();
      list.replaceChildren();
      const curId = S.shaderOverlay && S.shaderOverlay.source ? S.shaderOverlay.source.id : '';
      const addGroup = (title, items) => {
        if (!items || !items.length) return;
        const h = document.createElement('div');
        h.className = 'shProjGroup';
        h.textContent = title;
        const g = document.createElement('div');
        g.className = 'shProjGrid';
        for (const it of items) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'shProjItem';
          btn.dataset.id = it.id;
          btn.setAttribute('aria-pressed', String(it.id === curId));
          const img = document.createElement('img');
          img.className = 'shProjThumb';
          img.src = it.thumb;
          img.alt = '';
          const lbl = document.createElement('div');
          lbl.className = 'shProjLabel';
          if (it.icon) {
            const ic = document.createElement('img');
            ic.src = it.icon;
            ic.alt = '';
            lbl.append(ic);
          }
          const sp = document.createElement('span');
          sp.textContent = it.title + (it.drift ? ' (Drift)' : '');
          lbl.append(sp);
          btn.append(img, lbl);
          btn.addEventListener('click', async () => {
            const fps = S.shaderOverlay && (S.shaderOverlay.fps === 30 || S.shaderOverlay.fps === 120) ? S.shaderOverlay.fps : 60;
            const r = await window.drift.shaderOverlayStart(it.id, fps);
            if (r && r.error) toast(r.error, 2600);
            else {
              $('#shProjPicker').hidden = true;
              if ((S.sysShader || 'off') === 'off') toast(`Armed for ${it.title} — pick a shader below`, 2400);
              else toast(`Shader live on ${it.title}`, 1800);
            }
          });
          g.append(btn);
        }
        list.append(h, g);
      };
      addGroup('Monitors', res && res.screens);
      addGroup('Games & Windows', res && res.apps);
      if (!list.childNodes.length) {
        list.innerHTML = '<div class="shProjEmpty">No monitors or windows found.</div>';
      }
    } catch {
      list.innerHTML = '<div class="shProjEmpty">Could not list monitors and windows.</div>';
    } finally {
      shProjLoading = false;
    }
  }
  if (window.DriftSysShaders && $('#sysShaderList')) {
    renderSysShaderList();
    $('#sysShaderOff').addEventListener('click', () => P({ sysShader: 'off' }));
    if ($('#shProjPick')) {
      $('#shProjPick').addEventListener('click', () => {
        const picker = $('#shProjPicker');
        const opening = picker.hidden;
        picker.hidden = !opening;
        if (opening) loadShaderProjSources();
      });
      $('#shProjRefresh').addEventListener('click', () => loadShaderProjSources());
      $('#shProjSnap').addEventListener('click', async () => {
        const r = await window.drift.shaderOverlaySnap();
        if (r && r.ok) toast('Shaded screenshot copied to clipboard', 1800);
        else toast((r && r.error) || 'Could not copy screenshot', 2400);
      });
      $('#shProjStop').addEventListener('click', async () => {
        await window.drift.shaderOverlayStop();
        toast('Shader overlay stopped', 1500);
      });
      $('#shProjFps').addEventListener('click', (e) => {
        const fps = +(e.target.closest('button')?.dataset.fps || 0);
        if (fps === 30 || fps === 60 || fps === 120) window.drift.shaderOverlayFps(fps);
      });
    }
    let shStrTimer = 0;
    $('#sysShaderStrength').addEventListener('input', (e) => {
      const v = +e.target.value;
      $('#o-sysShaderStrength').textContent = Math.round(v * 100) + '%';
      window.DriftSysShaders.apply(S.sysShader || 'off', v, S.sysShaderScope || 'all', S.sysShaderOpts || {});
      clearTimeout(shStrTimer);
      shStrTimer = setTimeout(() => P({ sysShaderStrength: v }), 50);
    });
    $('#sysShaderStrength').addEventListener('change', (e) => {
      clearTimeout(shStrTimer);
      P({ sysShaderStrength: +e.target.value });
    });
    $('#sysShaderScope').addEventListener('click', (e) => {
      const v = e.target.closest('button')?.dataset.v;
      if (v) P({ sysShaderScope: v });
    });
    $('#sysShaderFilter').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-f]');
      if (!b) return;
      sysShaderFilterCat = b.dataset.f;
      for (const x of $$('#sysShaderFilter button')) {
        const on = x === b;
        x.classList.toggle('on', on);
        x.setAttribute('aria-selected', String(on));
      }
      renderSysShaderList();
    });
  }

  // Quick shader overlay (#shaderQuick): temporary switcher opened by the shader shortcut key
  let shQFilterCat = 'all';
  let shQHideTimer = 0;
  let shQCloseTimer = 0;
  let shQHover = false;
  let shQDrag = false;
  let shQBuiltCat = '';
  let shQOptsId = '';
  const SHQ_POS_STORE = 'drift.shaderQuickPos';
  let shQPos = null;
  try {
    const raw = JSON.parse(localStorage.getItem(SHQ_POS_STORE) || 'null');
    if (raw && Number.isFinite(raw.x) && Number.isFinite(raw.y)) shQPos = raw;
  } catch {}
  function applyShaderQuickPos(pos, save) {
    if (!shaderQuickEl) return null;
    const pad = 8, topMin = settingsTopMin();
    const w = shaderQuickEl.offsetWidth || Math.min(700, innerWidth - 28);
    const h = shaderQuickEl.offsetHeight || 160;
    const x = Math.round(Math.min(Math.max(pad, innerWidth - w - pad), Math.max(pad, pos.x)));
    const y = Math.round(Math.min(Math.max(topMin, innerHeight - h - pad), Math.max(topMin, pos.y)));
    shaderQuickEl.classList.add('placed');
    shaderQuickEl.style.left = x + 'px';
    shaderQuickEl.style.top = y + 'px';
    shQPos = { x, y };
    if (save) try { localStorage.setItem(SHQ_POS_STORE, JSON.stringify(shQPos)); } catch {}
    return shQPos;
  }
  function resetShaderQuickPos() {
    shQPos = null;
    if (!shaderQuickEl) return;
    shaderQuickEl.classList.remove('placed', 'moving');
    shaderQuickEl.style.left = shaderQuickEl.style.top = '';
    try { localStorage.removeItem(SHQ_POS_STORE); } catch {}
  }
  function renderShaderQuickOpts(sh) {
    const host = $('#shQOpts');
    if (!host || !window.DriftSysShaders) return;
    if (!sh || sh.id === 'off' || !Array.isArray(sh.opts) || !sh.opts.length) {
      host.hidden = true;
      shQOptsId = '';
      return;
    }
    const vals = window.DriftSysShaders.resolveOpts(sh.id, S.sysShaderOpts && S.sysShaderOpts[sh.id]);
    const isDirty = sh.opts.some((d) => vals[d.key] !== d.def);
    host.hidden = false;
    if (shQOptsId !== sh.id) {
      shQOptsId = sh.id;
      host.replaceChildren();
      const head = document.createElement('div');
      head.className = 'shQOptsHead';
      const title = document.createElement('span');
      title.className = 'shQOptsTitle';
      title.textContent = `${sh.name} settings`;
      const right = document.createElement('div');
      right.className = 'shQOptsRight';
      if (Array.isArray(sh.presets) && sh.presets.length) {
        const bar = document.createElement('div');
        bar.className = 'shQPresets';
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', `${sh.name} presets`);
        for (let i = 0; i < sh.presets.length; i++) {
          const pr = sh.presets[i];
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'shPresetBtn';
          btn.textContent = pr.label;
          btn.dataset.presetIdx = String(i);
          btn.addEventListener('click', () => {
            setSysShaderOptsBag(sh.id, pr.vals);
            armShaderQuickHide();
          });
          bar.append(btn);
        }
        right.append(bar);
      }
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'shQReset';
      reset.textContent = 'Reset';
      reset.addEventListener('click', () => {
        resetSysShaderOpts(sh.id);
        armShaderQuickHide();
      });
      right.append(reset);
      head.append(title, right);
      host.append(head);

      const grid = document.createElement('div');
      grid.className = 'shQOptsGrid';
      for (const d of sh.opts) {
        const row = document.createElement('div');
        row.className = d.type === 'range' ? 'shQOptRow' : 'shQOptRow inline wide';
        row.title = d.desc || '';
        if (d.type === 'range') {
          const top = document.createElement('div');
          top.className = 'shQOptTop';
          const lbl = document.createElement('span');
          lbl.textContent = d.label;
          const out = document.createElement('output');
          out.dataset.qOptOut = d.key;
          top.append(lbl, out);
          const inp = document.createElement('input');
          inp.type = 'range';
          inp.min = String(d.min);
          inp.max = String(d.max);
          inp.step = String(d.step);
          inp.setAttribute('aria-label', d.label);
          inp.dataset.qOptInp = d.key;
          let optTimer = 0;
          inp.addEventListener('pointerdown', () => { shQDrag = true; clearTimeout(shQHideTimer); });
          inp.addEventListener('input', () => {
            const v = +inp.value;
            fill(inp);
            out.textContent = fmtShaderOpt(d, v);
            const all = S.sysShaderOpts && typeof S.sysShaderOpts === 'object' ? { ...S.sysShaderOpts } : {};
            all[sh.id] = { ...(all[sh.id] || {}), [d.key]: v };
            window.DriftSysShaders.apply(S.sysShader || 'off', S.sysShaderStrength ?? 1, S.sysShaderScope || 'all', all);
            clearTimeout(optTimer);
            optTimer = setTimeout(() => setSysShaderOpt(sh.id, d.key, v), 50);
            armShaderQuickHide();
          });
          inp.addEventListener('change', () => {
            clearTimeout(optTimer);
            setSysShaderOpt(sh.id, d.key, +inp.value);
            armShaderQuickHide();
          });
          row.append(top, inp);
        } else if (d.type === 'color') {
          const lbl = document.createElement('span');
          lbl.className = 'shQOptTop';
          lbl.textContent = d.label;
          const ctrl = document.createElement('div');
          ctrl.className = 'shColorCtrl';
          if (Array.isArray(d.presets) && d.presets.length) {
            const sws = document.createElement('div');
            sws.className = 'shSwatches';
            for (const hex of d.presets) {
              const sw = document.createElement('button');
              sw.type = 'button';
              sw.className = 'shSw';
              sw.style.background = hex;
              sw.title = hex.toUpperCase();
              sw.dataset.qOptSw = d.key;
              sw.dataset.hex = hex.toLowerCase();
              sw.addEventListener('click', () => {
                setSysShaderOpt(sh.id, d.key, hex.toLowerCase());
                armShaderQuickHide();
              });
              sws.append(sw);
            }
            ctrl.append(sws);
          }
          const pick = document.createElement('input');
          pick.type = 'color';
          pick.className = 'shColorPick';
          pick.title = `Pick custom ${d.label.toLowerCase()}`;
          pick.setAttribute('aria-label', d.label);
          pick.dataset.qOptInp = d.key;
          pick.addEventListener('pointerdown', () => { shQDrag = true; clearTimeout(shQHideTimer); });
          pick.addEventListener('input', () => {
            setSysShaderOpt(sh.id, d.key, pick.value.toLowerCase());
            armShaderQuickHide();
          });
          pick.addEventListener('change', () => { shQDrag = false; armShaderQuickHide(); });
          ctrl.append(pick);
          row.append(lbl, ctrl);
        } else if (d.type === 'seg') {
          const lbl = document.createElement('span');
          lbl.className = 'shQOptTop';
          lbl.textContent = d.label;
          const seg = document.createElement('div');
          seg.className = 'shQSeg';
          seg.setAttribute('role', 'group');
          seg.setAttribute('aria-label', d.label);
          for (const o of d.options) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = o.label;
            btn.dataset.qOptSeg = d.key;
            btn.dataset.v = o.v;
            btn.addEventListener('click', () => {
              setSysShaderOpt(sh.id, d.key, o.v);
              armShaderQuickHide();
            });
            seg.append(btn);
          }
          row.append(lbl, seg);
        }
        grid.append(row);
      }
      host.append(grid);
    }

    const resetBtn = host.querySelector('.shQReset');
    if (resetBtn) resetBtn.hidden = !isDirty;
    if (Array.isArray(sh.presets) && sh.presets.length) {
      for (const btn of host.querySelectorAll('.shPresetBtn')) {
        const pr = sh.presets[+btn.dataset.presetIdx];
        const match = !!(pr && Object.entries(pr.vals).every(([k, pv]) => Math.abs((vals[k] ?? 0) - pv) < 1e-4));
        setPressed(btn, match);
      }
    }
    for (const d of sh.opts) {
      const v = vals[d.key];
      if (d.type === 'range') {
        const inp = host.querySelector(`[data-q-opt-inp="${d.key}"]`);
        if (inp) setVal(inp, v);
        const out = host.querySelector(`[data-q-opt-out="${d.key}"]`);
        if (out) out.textContent = fmtShaderOpt(d, v);
      } else if (d.type === 'color') {
        const pick = host.querySelector(`[data-q-opt-inp="${d.key}"]`);
        if (pick && document.activeElement !== pick) pick.value = v;
        for (const sw of host.querySelectorAll(`[data-q-opt-sw="${d.key}"]`)) {
          setPressed(sw, sw.dataset.hex === v);
        }
      } else if (d.type === 'seg') {
        for (const btn of host.querySelectorAll(`[data-q-opt-seg="${d.key}"]`)) {
          setPressed(btn, btn.dataset.v === v);
        }
      }
    }
  }
  function shQPool() {
    if (!window.DriftSysShaders) return [];
    const all = window.DriftSysShaders.list;
    if (shQFilterCat === 'all') return all;
    return all.filter((s) => s.group === 'none' || s.group === shQFilterCat);
  }
  function renderShaderQuickStrip() {
    const strip = $('#shQStrip');
    if (!strip || !window.DriftSysShaders) return;
    if (shQBuiltCat === shQFilterCat && strip.childElementCount) return;
    shQBuiltCat = shQFilterCat;
    const curId = S.sysShader || 'off';
    strip.replaceChildren();
    for (const sh of shQPool()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'shQChip';
      b.dataset.shader = sh.id;
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(curId === sh.id));
      b.title = `${sh.name} — ${sh.desc}`;
      b.innerHTML = `<span class="shQChipDot" style="background:${sh.swatch}"></span><span>${sh.name}</span>`;
      b.addEventListener('click', () => {
        const next = sh.id === (S.sysShader || 'off') && sh.id !== 'off' ? 'off' : sh.id;
        if (next !== 'off') lastNonOffShader = next;
        P({ sysShader: next });
        syncShaderQuick(next, true);
        armShaderQuickHide();
      });
      strip.appendChild(b);
    }
  }
  function syncShaderQuick(overrideId, scrollIntoView = false) {
    if (!shaderQuickEl || !window.DriftSysShaders) return;
    renderShaderQuickStrip();
    const curId = overrideId !== undefined ? overrideId : (S.sysShader || 'off');
    if (curId !== 'off') lastNonOffShader = curId;
    const sh = window.DriftSysShaders.get(curId);
    const ids = window.DriftSysShaders.ids;
    const idx = ids.indexOf(sh.id);
    const str = Number.isFinite(+S.sysShaderStrength) ? +S.sysShaderStrength : 1;
    const sc = S.sysShaderScope === 'content' ? 'content' : 'all';
    const isOn = sh.id !== 'off';
    $('#shQDot').style.background = sh.swatch;
    $('#shQName').textContent = sh.name;
    $('#shQTag').textContent = sh.tag;
    $('#shQCount').textContent = idx >= 0 ? `${idx + 1} / ${ids.length}` : '';
    const tog = $('#shQToggle');
    tog.setAttribute('aria-pressed', String(isOn));
    tog.title = isOn ? 'Turn shader off' : `Turn ${window.DriftSysShaders.get(lastNonOffShader).name} back on`;
    $('#shQToggleText').textContent = isOn ? 'On' : 'Off';
    const strEl = $('#shQStrength');
    setVal(strEl, str);
    strEl.disabled = !isOn;
    $('#shQStrWrap').classList.toggle('off', !isOn);
    $('#shQStrengthVal').textContent = Math.round(str * 100) + '%';
    for (const b of $$('#shQScope button')) setPressed(b, b.dataset.v === sc);
    renderShaderQuickOpts(sh);
    let activeChip = null;
    for (const b of $$('#shQStrip .shQChip')) {
      const on = b.dataset.shader === sh.id;
      b.setAttribute('aria-selected', String(on));
      if (on) activeChip = b;
    }
    if (scrollIntoView && activeChip) {
      activeChip.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }
  }
  function armShaderQuickHide(ms = 3200) {
    clearTimeout(shQHideTimer);
    if (!shaderQuickEl || !shaderQuickEl.classList.contains('open')) return;
    shQHideTimer = setTimeout(() => {
      const activeInQ = document.activeElement && shaderQuickEl.contains(document.activeElement);
      if (shQHover || shQDrag || (activeInQ && (kbNav || document.activeElement.type === 'color'))) {
        armShaderQuickHide(1400);
        return;
      }
      shaderQuickClose();
    }, ms);
  }
  function syncSbShaders() {
    const sb = $('#sbShaders');
    if (!sb) return;
    const on = !!(S.sysShader && S.sysShader !== 'off');
    const open = !!(shaderQuickEl && shaderQuickEl.classList.contains('open'));
    sb.hidden = !window.DriftSysShaders;
    sb.classList.toggle('lit', on || open);
    sb.setAttribute('aria-expanded', String(open));
    const shName = on && window.DriftSysShaders ? window.DriftSysShaders.get(S.sysShader).name : '';
    sb.title = shName ? `Shaders · ${shName} (Alt+G) · Right-click for full settings` : 'Shaders (Alt+G) · Right-click for full settings';
  }
  function openShaderSettings() {
    shaderQuickClose();
    setCat('shaders');
    openSettings();
  }
  function toggleShaderQuick() {
    if (!window.DriftSysShaders) return;
    if (shaderQuickEl && shaderQuickEl.classList.contains('open')) shaderQuickClose();
    else shaderQuickOpen();
  }
  function shaderQuickOpen(overrideId) {
    if (!shaderQuickEl || !window.DriftSysShaders) return;
    clearTimeout(shQCloseTimer);
    const wasOpen = shaderQuickEl.classList.contains('open');
    shaderQuickEl.hidden = false;
    syncShaderQuick(overrideId, true);
    if (shQPos) applyShaderQuickPos(shQPos, false);
    if (!wasOpen) {
      void shaderQuickEl.offsetWidth;
      shaderQuickEl.classList.add('open');
      // Re-center active chip once visible
      const active = shaderQuickEl.querySelector('.shQChip[aria-selected="true"]');
      if (active) active.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
    }
    syncSbShaders();
    armShaderQuickHide(3200);
  }
  function shaderQuickClose() {
    if (!shaderQuickEl) return;
    clearTimeout(shQHideTimer);
    clearTimeout(shQCloseTimer);
    if (shQHover) { shQHover = false; overPanel = false; armHide(); }
    shQDrag = false;
    if (document.activeElement && shaderQuickEl.contains(document.activeElement)) document.activeElement.blur();
    shaderQuickEl.classList.remove('open');
    syncSbShaders();
    shQCloseTimer = setTimeout(() => {
      if (!shaderQuickEl.classList.contains('open')) shaderQuickEl.hidden = true;
    }, 200);
  }
  function stepShaderQuick(dir = 1) {
    if (!window.DriftSysShaders) return;
    const pool = (shaderQuickEl && shaderQuickEl.classList.contains('open') ? shQPool() : window.DriftSysShaders.list).map((s) => s.id);
    if (!pool.length) return;
    const cur = S.sysShader || 'off';
    const i = pool.indexOf(cur);
    const next = i < 0 ? (dir >= 0 ? pool[0] : pool[pool.length - 1]) : pool[(i + dir + pool.length) % pool.length];
    if (next !== 'off') lastNonOffShader = next;
    P({ sysShader: next });
    shaderQuickOpen(next);
  }
  if (shaderQuickEl && window.DriftSysShaders) {
    const shQHead = shaderQuickEl.querySelector('.shQHead');
    if (shQHead) {
      shQHead.addEventListener('dblclick', (e) => {
        if (e.target.closest('button, input, select, a')) return;
        resetShaderQuickPos();
        armShaderQuickHide();
      });
      shQHead.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button, input, select, a')) return;
        const start = shaderQuickEl.getBoundingClientRect();
        const sx = e.clientX, sy = e.clientY;
        let moved = false;
        shQDrag = true;
        clearTimeout(shQHideTimer);
        shQHead.setPointerCapture(e.pointerId);
        const onMove = (ev) => {
          if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
          if (!moved) { moved = true; shaderQuickEl.classList.add('moving'); }
          applyShaderQuickPos({ x: start.left + (ev.clientX - sx), y: start.top + (ev.clientY - sy) }, false);
        };
        const onEnd = () => {
          shQHead.removeEventListener('pointermove', onMove);
          shQHead.removeEventListener('pointerup', onEnd);
          shQHead.removeEventListener('pointercancel', onEnd);
          shaderQuickEl.classList.remove('moving');
          shQDrag = false;
          if (moved && shQPos) applyShaderQuickPos(shQPos, true);
          armShaderQuickHide(shQHover ? 3200 : 1800);
        };
        shQHead.addEventListener('pointermove', onMove);
        shQHead.addEventListener('pointerup', onEnd);
        shQHead.addEventListener('pointercancel', onEnd);
      });
    }
    addEventListener('resize', () => {
      if (shaderQuickEl.classList.contains('open') && shQPos) applyShaderQuickPos(shQPos, false);
    });
    shaderQuickEl.addEventListener('mouseenter', () => {
      shQHover = true;
      overPanel = true;
      clearTimeout(shQHideTimer);
    });
    shaderQuickEl.addEventListener('mouseleave', () => {
      shQHover = false;
      overPanel = false;
      armHide();
      if (!shQDrag) armShaderQuickHide(1600);
    });
    shaderQuickEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shaderQuickClose(); return; }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target.closest?.('.shQChip')) {
        e.preventDefault();
        const chips = $$('#shQStrip .shQChip');
        const i = chips.indexOf(e.target.closest('.shQChip'));
        if (i < 0 || !chips.length) return;
        const nextChip = chips[(i + (e.key === 'ArrowLeft' ? -1 : 1) + chips.length) % chips.length];
        nextChip.focus();
        nextChip.click();
      }
    });
    $('#shQToggle').addEventListener('click', () => {
      const cur = S.sysShader || 'off';
      const next = cur === 'off' ? (lastNonOffShader && lastNonOffShader !== 'off' ? lastNonOffShader : 'bloom') : 'off';
      if (cur !== 'off') lastNonOffShader = cur;
      P({ sysShader: next });
      syncShaderQuick(next, true);
      armShaderQuickHide();
    });
    $('#shQPrev').addEventListener('click', () => stepShaderQuick(-1));
    $('#shQNext').addEventListener('click', () => stepShaderQuick(1));
    $('#shQSettings').addEventListener('click', () => openShaderSettings());
    $('#shQClose').addEventListener('click', () => shaderQuickClose());
    let shQStrTimer = 0;
    const shQStrEl = $('#shQStrength');
    shQStrEl.addEventListener('pointerdown', () => { shQDrag = true; clearTimeout(shQHideTimer); });
    addEventListener('pointerup', () => { if (shQDrag) { shQDrag = false; armShaderQuickHide(shQHover ? 3200 : 1800); } });
    shQStrEl.addEventListener('input', (e) => {
      const v = +e.target.value;
      fill(shQStrEl);
      $('#shQStrengthVal').textContent = Math.round(v * 100) + '%';
      window.DriftSysShaders.apply(S.sysShader || 'off', v, S.sysShaderScope || 'all', S.sysShaderOpts || {});
      clearTimeout(shQStrTimer);
      shQStrTimer = setTimeout(() => P({ sysShaderStrength: v }), 50);
      armShaderQuickHide();
    });
    shQStrEl.addEventListener('change', (e) => {
      clearTimeout(shQStrTimer);
      P({ sysShaderStrength: +e.target.value });
      armShaderQuickHide();
    });
    $('#shQScope').addEventListener('click', (e) => {
      const v = e.target.closest('button')?.dataset.v;
      if (v) { P({ sysShaderScope: v }); armShaderQuickHide(); }
    });
    $('#shQFilter').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-f]');
      if (!b) return;
      shQFilterCat = b.dataset.f;
      for (const x of $$('#shQFilter button')) {
        const on = x === b;
        x.classList.toggle('on', on);
        x.setAttribute('aria-selected', String(on));
      }
      renderShaderQuickStrip();
      syncShaderQuick(undefined, true);
      armShaderQuickHide();
    });
    $('#shQStrip').addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        $('#shQStrip').scrollLeft += e.deltaY;
        armShaderQuickHide();
      }
    }, { passive: false });
  }
  for (const k of ['cycleShuffle', 'clock', 'breathing', 'cat', 'keepAwake', 'onTop', 'hoverFocus', 'autoUpdate']) $('#' + k).addEventListener('change', (e) => P({ [k]: e.target.checked }));
  $('#shuffle').addEventListener('change', (e) => P({ music: { shuffle: e.target.checked } }));
  // Settings → Updates: what the updater is doing, and the one button that does the next thing
  function syncUpdate() {
    const u = S.update, b = $('#updBtn'), n = $('#updNote');
    $('#updRow').style.display = u && u.supported ? '' : 'none';
    // a newer version is out and hasn't been downloaded: the same download icon on the Settings tab and on the button
    const waiting = !!(u && u.supported && ['available', 'manual'].includes(u.status));
    $('#updTabIcon').classList.toggle('on', waiting);
    $('#updNavIcon').classList.toggle('on', waiting);
    b.querySelector('.updIcon').classList.toggle('on', waiting);
    if (!u || !u.supported) return;
    const pct = Math.round((u.progress || 0) * 100);
    b.querySelector('span').textContent = { available: 'Download update', manual: 'Download update', ready: `Restart to update to ${u.version}`, checking: 'Checking…', downloading: `Downloading ${u.version}… ${pct}%` }[u.status] || 'Check for updates';
    b.classList.toggle('ghost', !['available', 'ready', 'manual'].includes(u.status));
    b.style.pointerEvents = ['checking', 'downloading'].includes(u.status) ? 'none' : '';
    n.textContent = u.error || { latest: `Drift ${u.current} is the latest version`, available: `Drift ${u.version} is out (you have ${u.current})`, ready: 'Or it installs by itself when you close Drift', manual: `Drift ${u.version} is out. This copy can’t update itself here: the button opens the releases page` }[u.status] || `You have Drift ${u.current}`;
  }
  $('#wnBtn').addEventListener('click', () => { if (window.whatsNew) window.whatsNew.open({ since: S.notesSeen || '' }); });       // (whatsnew.js: every version, this one first)
  $('#updBtn').addEventListener('click', () => {
    const u = S.update || {};
    if (u.status === 'ready') api.cmd({ type: 'update-install' });
    else if (u.status === 'available') api.cmd({ type: 'update-download' });
    else if (u.status === 'manual') api.cmd({ type: 'update-page' });
    else api.cmd({ type: 'update-check' });
  });
  $('#sleep').addEventListener('change', (e) => P({ sleepAt: +e.target.value ? Date.now() + +e.target.value * 60000 : 0 }));
  $('#pickVideo').addEventListener('click', () => api.cmd({ type: 'pick-video', key: me.key }));
  for (const [id, k] of [['#vHdr', 'hdr'], ['#vTone', 'tone'], ['#vEnc', 'enc'], ['#vXq', 'xq']]) $(id).addEventListener('change', (e) => P({ video: { [k]: e.target.value } }));
  $('#shStop').addEventListener('click', () => api.cmd({ type: 'share-stop' }));
  $('#shLeave').addEventListener('click', () => api.cmd({ type: 'share-stop' }));
  $('#shName').addEventListener('change', (e) => P({ share: { name: e.target.value.trim() } }));
  $('#shName').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  for (const [id, k] of [['#shControl', 'control'], ['#shWait', 'wait'], ['#shInternet', 'internet'], ['#shKeepLogs', 'keepLogs'], ['#shOnlineNotify', 'onlineNotify']]) $(id).addEventListener('change', (e) => P({ share: { [k]: e.target.checked } }));
  $('#shQuality').addEventListener('change', (e) => P({ share: { quality: e.target.value } }));
  $('#shOverlay').addEventListener('change', (e) => P({ share: { overlay: e.target.value } }));
  $('#videoFit').addEventListener('change', (e) => P({ video: { fit: e.target.value } }));
  $('#videoAuto').addEventListener('change', (e) => P({ video: { autoplay: e.target.checked } }));
  $('#scrubPreview').addEventListener('change', (e) => { P({ video: { scrubPreview: e.target.checked } }); if (!e.target.checked) scrubRelease(true); });
  $('#stopVideo').addEventListener('click', () => api.cmd({ type: 'stop-video', key: me.key }));
  $('#addVFolder').addEventListener('click', () => api.cmd({ type: 'add-video-folder' }));
  $('#vfolders').addEventListener('click', (e) => {
    const f = e.target.closest('.vf'); if (!f) return;
    if (e.target.closest('.folderRemove')) api.cmd({ type: 'remove-video-folder', path: f.dataset.p });
    else { libRoot = f.dataset.p; openDir(libRoot); renderFolders(); }
  });
  $('#vgrid').addEventListener('click', (e) => {
    const t = e.target.closest('.vt'); if (!t || !lib) return;
    if (t.dataset.dir) openDir(t.dataset.dir);
    else if (t.dataset.t) api.cmd({ type: 'play-tracks', files: lib.tracks.map((v) => v.path), index: +t.dataset.t });
    else api.cmd({ type: 'play-videos', files: lib.videos.map((v) => v.path), index: +t.dataset.i, key: me.key });
  });
  $('#vcrumb').addEventListener('click', (e) => {
    const nav = e.target.closest('button')?.dataset.nav;
    if (nav === 'up' && lib && lib.parent) openDir(lib.parent);
    else if (nav === 'back' || nav === 'fwd') libGo(nav === 'back' ? -1 : 1);
  });
  // Alt+← → while Media is up (not while typing in its search box, where Alt+arrows are the box's own)
  addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    if (tab !== 'media' || !panelOpen() || isTextEntry(e.target)) return;
    if (libGo(e.key === 'ArrowLeft' ? -1 : 1)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  // right-click menus (menu.js) for what's in Media: a video, a song or a folder in the grid, and the folders down the side
  const fileMenu = (p) => [{ label: 'Show in folder', act: () => api.cmd({ type: 'show-file', path: p }) }, { label: 'Copy file path', act: () => api.cmd({ type: 'clip', text: p }) }];
  driftMenu.on('#vgrid .vt', (t) => {
    if (!lib) return [];
    if (t.dataset.dir) return [{ label: 'Open', act: () => openDir(t.dataset.dir) }, { sep: true }, ...fileMenu(t.dataset.dir)];
    const item = t.dataset.t ? lib.tracks[+t.dataset.t] : lib.videos[+t.dataset.i];
    if (!item) return [];
    return [{ label: t.dataset.t ? 'Play' : 'Play video', act: () => t.click() }, { sep: true }, ...fileMenu(item.path)];
  });
  driftMenu.on('#vfolders .vf', (f) => [
    { label: 'Open', act: () => { libRoot = f.dataset.p; openDir(libRoot); renderFolders(); } },
    ...fileMenu(f.dataset.p),
    { sep: true },
    { label: 'Remove from list', danger: true, act: () => f.querySelector('button').click() },
  ]);
  // ...and a tab in the Surf bar
  driftMenu.on('#sbTabs .sbTab', (b) => {
    const id = +b.dataset.id, w = S.web || {}, tabs = w.tabs || [], idx = tabs.findIndex((x) => x.id === id), t = tabs[idx] || {};
    const own = !w.stream && !w.hub, closed = own && Array.isArray(w.closed) ? w.closed : [];
    const others = tabs.some((x) => x.id !== id && !x.pinned), toRight = idx >= 0 && tabs.slice(idx + 1).some((x) => !x.pinned);
    return [
      { label: 'New tab', key: 'Ctrl+T', act: () => { surf('new'); $('#sbUrl').value = ''; $('#sbUrl').focus(); } },
      { label: 'Reload', key: 'Ctrl+R', act: () => surf('reload', { id }) },
      { label: 'Duplicate', act: () => surf('dup', { id }) },
      { label: t.pinned ? 'Unpin tab' : 'Pin tab', act: () => surf('pin', { id }) },
      { label: t.muted ? 'Unmute tab' : 'Mute tab', key: 'Ctrl+M', act: () => surf('mute', { id }) },
      { sep: true },
      { label: 'Close tab', key: 'Ctrl+W', act: () => surf('close', { id }) },
      { label: 'Close other tabs', off: !others, act: () => surf('close-others', { id }) },
      { label: 'Close tabs to the right', off: !toRight, act: () => surf('close-right', { id }) },
      { sep: true },
      { label: 'Reopen closed tab', key: 'Ctrl+Shift+T', off: own && !closed.length, act: () => surf('reopen') },
    ];
  });
  // (a game's: turning it up also turns its sounds back on, Scenes → Sound → Game sounds, as the mixer's rows unmute)
  const setGameVol = (v) => P({ sfx: { volume: v, ...(v > 0 && S.sfx && S.sfx.table === false ? { table: true } : {}) }, ...(v > 0 && S.mixer.sfxMute ? { mixer: { sfxMute: false } } : {}) });
  const setVideoVol = (v) => P({ video: { volume: v }, ...(v > 0 && S.mixer.mediaMute ? { mixer: { mediaMute: false } } : {}) });
  const setVol = (v) => { if (volIsSurf()) P({ mixer: { surf: v, ...(v > 0 ? { surfMute: false } : {}) } }); else if (volIsGame()) setGameVol(v); else if (volIsSpotify()) { if ((S.spotify || {}).volMode) { S.spotify.vol = v; api.cmd({ type: 'spotify-volume', value: v }); } } else if (volIsVideo()) setVideoVol(v); else P({ music: { volume: v } }); };
  $('#qvol').addEventListener('input', (e) => { fill(e.target); setVol(+e.target.value); });

  // ---------- the volume mixer: the toolbar's speaker opens it, a row for each of Drift's sounds, as Windows' own mixer ----------
  // Clicking a row's icon mutes it. Drift's row scales all the others but Spotify, which is Spotify's own volume.
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const speaker = v => glyph(v <= 0 ? 'mute' : v > .5 ? 'volume' : 'quiet');
  const MIX = [
    { id: 'master', name: 'Drift', label: 'Drift', note: 'Everything Drift plays', icon: () => speaker(mixMaster()), get: () => S.mixer.master, muted: () => S.mixer.mute,
      set: (v) => P({ mixer: { master: v, ...(v > 0 ? { mute: false } : {}) } }), mute: () => P({ mixer: { mute: !S.mixer.mute } }) },
    { id: 'ambient', name: 'Ambient (music and nature sounds)', label: 'Ambient', icon: () => glyph('weather'),
      get: () => S.music.volume, muted: () => S.mixer.ambientMute,
      set: (v) => P({ music: { volume: v }, ...(v > 0 && S.mixer.ambientMute ? { mixer: { ambientMute: false } } : {}) }), mute: () => P({ mixer: { ambientMute: !S.mixer.ambientMute } }) },
    { id: 'media', name: 'Media (videos and your music)', label: 'Media', icon: () => glyph('media'),
      get: () => S.video.volume, muted: () => S.mixer.mediaMute,
      set: setVideoVol, mute: () => P({ mixer: { mediaMute: !S.mixer.mediaMute } }) },
    { id: 'surf', name: 'Surf (every web page)', label: 'Surf', icon: () => glyph('surf'), get: () => S.mixer.surf, muted: () => S.mixer.surfMute,
      set: (v) => P({ mixer: { surf: v, ...(v > 0 ? { surfMute: false } : {}) } }), mute: () => P({ mixer: { surfMute: !S.mixer.surfMute } }) },
    { id: 'sounds', name: 'Sounds (games and the room)', label: 'Sounds', icon: () => glyph('games'),
      get: sfxVol, muted: () => !!S.mixer.sfxMute,
      set: (v) => P({ sfx: { volume: v }, ...(v > 0 && S.mixer.sfxMute ? { mixer: { sfxMute: false } } : {}) }), mute: () => P({ mixer: { sfxMute: !S.mixer.sfxMute } }) },
    { id: 'spotify', name: 'Spotify', label: 'Spotify', icon: () => svg('<circle cx="12" cy="12" r="9" fill="#1ed760" stroke="none"/><path d="M7.5 9.6c3-.9 6.4-.6 9 .9M8 12.6c2.4-.7 5-.4 7.2.8M8.5 15.3c1.9-.5 3.8-.3 5.5.6" stroke="#0b0d13" stroke-width="1.5"/>'),
      show: () => !!(S.spotify || {}).volMode, get: () => (S.spotify || {}).vol || 0, muted: () => false, nomute: true,
      set: (v) => { S.spotify.vol = v; api.cmd({ type: 'spotify-volume', value: v }); } },
  ];
  const mixEl = $('#mixer'), mixBtn = $('#mixBtn');
  for (const r of MIX) {
    const row = document.createElement('div');
    row.className = 'mixRow' + (r.id === 'master' ? ' master' : ''); row.dataset.id = r.id;
    row.title = r.name;
    row.innerHTML = `<button class="mixIco" aria-label="${r.name}"></button><div class="mixMain"><div class="mixTop"><b>${r.label}</b>${r.note ? `<em>${r.note}</em>` : ''}<output></output></div><input type="range" min="0" max="1" step="0.01" aria-label="${r.name} volume"></div>`;
    const ico = row.querySelector('.mixIco'), sl = row.querySelector('input'), out = row.querySelector('output');
    if (r.nomute) ico.disabled = true; else ico.addEventListener('click', () => r.mute());
    sl.addEventListener('input', () => { fill(sl); out.textContent = Math.round(sl.value * 100) + '%'; r.set(+sl.value); });
    Object.assign(r, { row, ico, sl, out });
    $('#mixRows').append(row);
  }
  function syncMixer() {
    const v = mixMaster(), ico = speaker(v);
    if (mixBtn.dataset.ico !== ico) { mixBtn.dataset.ico = ico; mixBtn.innerHTML = ico; }       // (on every state: only built again when it looks different)
    mixBtn.title = S.mixer.mute ? 'Volume mixer (Drift is muted)' : `Volume mixer (Drift ${Math.round(v * 100)}%)`;
    if (!mixEl.classList.contains('open')) return;
    for (const r of MIX) {
      r.row.style.display = !r.show || r.show() ? '' : 'none';
      const off = r.muted(), ri = r.icon();
      if (r.ico.dataset.ico !== ri) { r.ico.dataset.ico = ri; r.ico.innerHTML = ri; }
      r.ico.classList.toggle('muted', off);
      r.ico.title = r.ico.ariaLabel = r.nomute ? `${r.name} (its own volume)` : `${off ? 'Unmute' : 'Mute'} ${r.name}`;
      r.row.classList.toggle('off', off);
      setVal(r.sl, r.get()); if (document.activeElement !== r.sl) r.out.textContent = Math.round(r.get() * 100) + '%';
    }
    placeMixer();       // (rows come and go: Spotify's)
  }
  // Drawn over everything (not inside the panel, whose blur would show through it): placed above the speaker, its right edge
  // in line with the volume slider's, and kept on screen
  function placeMixer() {
    if (!mixEl.classList.contains('open')) return;
    const b = mixBtn.getBoundingClientRect(), q = $('#qvol').getBoundingClientRect(), w = mixEl.offsetWidth, h = mixEl.offsetHeight;
    const right = Math.max(b.right, q.right);
    mixEl.style.left = Math.round(Math.max(8, Math.min(innerWidth - w - 8, right - w))) + 'px';
    mixEl.style.top = Math.round(Math.max(8, b.top - 12 - h)) + 'px';
  }
  const mixOpen = (on) => { if (on) subMenuOpen(false); mixEl.classList.toggle('open', on); mixBtn.classList.toggle('lit', on); mixBtn.setAttribute('aria-expanded', String(on)); if (on) { syncMixer(); placeMixer(); } };
  addEventListener('resize', placeMixer);
  panel.addEventListener('transitionend', placeMixer);       // (the panel slides a little as it comes up)
  mixEl.addEventListener('mouseenter', () => { overPanel = true; });       // over the mixer is over the panel: it stays up
  mixEl.addEventListener('mouseleave', () => { overPanel = false; armHide(); });
  mixBtn.addEventListener('click', (e) => {
    mixOpen(!mixEl.classList.contains('open'));
    if (!e.detail && mixEl.classList.contains('open')) mixEl.querySelector('button:enabled')?.focus();
  });
  addEventListener('mousedown', (e) => { if (mixEl.classList.contains('open') && !mixEl.contains(e.target) && !mixBtn.contains(e.target)) mixOpen(false); }, true);
  mixEl.addEventListener('keydown', (e) => {       // its keys are its own: arrows move a slider, not the toolbar's volume
    if (e.key === 'Escape') { mixOpen(false); mixBtn.focus(); }
    if (['Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.stopPropagation();
  });
  // A burst has one destination. Keep showing it until the shared clock comes back, including over the network.
  let jumpPos = null, skipFrom = 0, skipTimer = 0, jumpExpiry = 0;
  function clearJump() {
    clearTimeout(skipTimer); clearTimeout(jumpExpiry); skipTimer = 0; jumpPos = null;
  }
  function jumpTo(pos) {
    clearJump();
    if (S.p2p.ctrl) { jumpPos = pos; jumpExpiry = setTimeout(clearJump, 2000); }
    api.cmd({ type: 'video-jump', pos, final: true });
  }
  function skipVideo(dir) {
    if (!S.p2p.ctrl) { toast(`Only ${S.p2p.host || 'the host'} can move through the video`); return; }
    if (!skipTimer) skipFrom = jumpPos ?? vClockAt();
    const pos = Math.max(0, Math.min(vDur() - 0.5, (jumpPos ?? skipFrom) + 5 * dir));
    clearJump();
    const delta = Math.round(pos - skipFrom);
    toast((delta ? (delta > 0 ? '+' : '−') + Math.abs(delta) + 's  ·  ' : '') + clockStr(pos), 750, true);
    if (!seeking && panel.classList.contains('show')) {
      seekBar.max = vDur(); seekBar.value = pos; fill(seekBar); vcurEl.textContent = clockStr(pos);
    }
    if (Math.abs(pos - skipFrom) < 0.001) return;
    jumpPos = pos;
    skipTimer = setTimeout(() => jumpTo(pos), 110);
  }
  const seekTime = $('#seekTime'), seekText = seekTime.querySelector('b');
  // A picture of the moment under the pointer, from a hidden, silent copy of the video. Only this PC's own files: a friend's
  // stream would be fetched a second time. One seek at a time, always to the latest spot, so dragging never queues up;
  // frames already seen are kept (per spot, about 1/400 of the video), so going back over them is instant.
  // Media → Playback → Seek bar previews off: no picture, just the time (no spoilers).
  const scrubCv = $('#seekPic'), scrubG = scrubCv.getContext('2d');
  const scrubStage = document.createElement('canvas'), scrubStageG = scrubStage.getContext('2d');
  const scrubProbe = document.createElement('canvas'); scrubProbe.width = 1; scrubProbe.height = 1;
  const scrubProbeG = scrubProbe.getContext('2d', { willReadFrequently: true });
  const scrub = { v: null, src: '', url: '', want: -1, busy: false, bad: false, probed: false, frames: new Map(), stall: 0, idle: 0, loadT: 0, tries: 0 };
  let scrubFrame = null, scrubFallback = 0;
  function cancelScrubFrame() {
    if (scrubFrame !== null) scrub.v.cancelVideoFrameCallback(scrubFrame);
    scrubFrame = null;
    clearTimeout(scrubFallback);
    scrubFallback = 0;
  }
  const scrubOk = () => S.video.scrubPreview !== false && /^file:/i.test(S.videoUrl || '');
  const scrubKey = (t) => Math.round(t / Math.max(1, vDur() / 400));
  function scrubClearFrames() {
    for (const bmp of scrub.frames.values()) { if (bmp && typeof bmp.close === 'function') bmp.close(); }
    scrub.frames.clear();
  }
  function scrubRelease(forget) {       // let the decoder go (after a while away from the bar); forget: the frames too
    cancelScrubFrame();
    clearTimeout(scrub.idle); clearTimeout(scrub.stall); clearTimeout(scrub.loadT); scrub.loadT = 0;
    if (scrub.v && scrub.src) { scrub.v.removeAttribute('src'); scrub.v.load(); }
    scrub.src = ''; scrub.busy = false; scrub.want = -1; scrub.probed = false;
    if (forget) { scrubClearFrames(); scrub.url = ''; seekTime.classList.remove('pic'); }
  }
  function scrubShow(c) {       // a kept frame onto the preview
    if (scrubCv.width !== c.width || scrubCv.height !== c.height) { scrubCv.width = c.width; scrubCv.height = c.height; }
    scrubG.drawImage(c, 0, 0); seekTime.classList.add('pic');
  }
  function scrubNext() {
    const v = scrub.v;
    cancelScrubFrame();
    if (scrub.want < 0 || !v || v.readyState < 1) { scrub.busy = false; return; }       // (before the metadata: loadedmetadata comes back here)
    scrub.busy = true;
    const target = Math.min(scrub.want, Math.max(0, v.duration - 0.05));
    // Chromium can fire seeked while drawImage still returns the preceding
    // frame. Wait for this seek's picture before caching it under the new time.
    if (v.requestVideoFrameCallback) {
      scrubFrame = v.requestVideoFrameCallback((_, md) => {
        if (Math.abs(md.mediaTime - target) > 0.1) return;
        scrubFrame = null;
        if (scrubFallback) { clearTimeout(scrubFallback); scrubFallback = 0; v.onseeked(); }
      });
    }
    v.currentTime = target; scrub.want = -1;
    clearTimeout(scrub.stall); scrub.stall = setTimeout(() => { scrub.busy = false; scrubNext(); }, 2500);       // (a seek that never lands mustn't stop the rest)
  }
  function scrubLoad() {
    if (!scrub.v) {
      const v = scrub.v = document.createElement('video'); v.muted = true; v.preload = 'metadata';
      v.onloadedmetadata = () => { scrubNext(); };
      v.onerror = () => { if (scrub.src) { scrub.bad = true; scrub.busy = false; seekTime.classList.remove('pic'); } };       // (a file this PC can't play by itself: just the time)
      v.onseeked = () => {
        if (!scrub.busy || v.seeking) return;
        if (scrubFrame !== null) {
          // A hidden window may not present a frame at all.
          clearTimeout(scrubFallback);
          scrubFallback = setTimeout(() => { cancelScrubFrame(); v.onseeked(); }, 80);
          return;
        }
        if (v.readyState < 2) {
          // loadeddata only fires once per media load; on later seeks watch canplay and poll briefly until the frame decodes.
          let left = 20, t = 0;
          const retry = () => {
            clearTimeout(t);
            v.removeEventListener('loadeddata', retry);
            v.removeEventListener('canplay', retry);
            if (!scrub.busy) return;
            if (v.readyState >= 2) v.onseeked();
            else if (left-- > 0) t = setTimeout(retry, 40);
          };
          v.addEventListener('loadeddata', retry, { once: true });
          v.addEventListener('canplay', retry, { once: true });
          t = setTimeout(retry, 40);
          return;
        }       // (the first seek can land before any picture is decoded)
        clearTimeout(scrub.stall);
        const vw = v.videoWidth, vh = v.videoHeight;
        if (vw && vh) {
          const k = Math.min(160 / vw, 120 / vh), w = Math.round(vw * k), h = Math.round(vh * k);       // (160 wide, or 120 tall for a phone video)
          if (scrubStage.width !== w || scrubStage.height !== h) { scrubStage.width = w; scrubStage.height = h; }
          scrubStageG.drawImage(v, 0, 0, w, h);
          // Only probe for an empty first decoded frame once per loaded src, using a 1x1 willReadFrequently canvas
          if (!scrub.probed) {
            scrubProbeG.clearRect(0, 0, 1, 1);
            scrubProbeG.drawImage(scrubStage, w >> 1, h >> 1, 1, 1, 0, 0, 1, 1);
            if (!scrubProbeG.getImageData(0, 0, 1, 1).data[3] && scrub.tries++ < 3) {
              if (scrub.want < 0) scrub.want = v.currentTime;
              scrub.busy = false; setTimeout(() => { if (!scrub.busy) scrubNext(); }, 80); return;
            }
            scrub.probed = true;
          }
          scrub.tries = 0;
          if (!seekTime.hidden) scrubShow(scrubStage);
          const key = scrubKey(v.currentTime), urlAt = scrub.url;
          if (typeof createImageBitmap === 'function') {
            createImageBitmap(scrubStage).then((bmp) => {
              if (scrub.url !== urlAt) { bmp.close(); return; }
              const old = scrub.frames.get(key);
              if (old && typeof old.close === 'function') old.close();
              scrub.frames.set(key, bmp);
              if (scrub.frames.size > 150) {
                const fk = scrub.frames.keys().next().value, fv = scrub.frames.get(fk);
                if (fv && typeof fv.close === 'function') fv.close();
                scrub.frames.delete(fk);
              }
            }).catch(() => {});
          }
        }
        scrub.busy = false; scrubNext();
      };
    }
    if (scrub.url !== S.videoUrl) { scrubClearFrames(); scrub.url = S.videoUrl; scrub.bad = false; seekTime.classList.remove('pic'); }
    if (scrub.src !== S.videoUrl) { clearTimeout(scrub.stall); scrub.src = S.videoUrl; scrub.busy = false; scrub.probed = false; scrub.tries = 0; scrub.v.src = S.videoUrl; }
  }
  function scrubTo(t) {
    if (!scrubOk()) { seekTime.classList.remove('pic'); return; }
    clearTimeout(scrub.idle);
    if (scrub.url === S.videoUrl) {
      if (scrub.bad) return;
      const c = scrub.frames.get(scrubKey(t));
      if (c) { scrubShow(c); return; }       // (otherwise the last picture stays up until this one lands)
    }
    scrub.want = t;
    if (scrub.src !== S.videoUrl) {
      // Brief debounce before spinning up a second hardware video decoder on incidental mouse passes
      if (!scrub.loadT) scrub.loadT = setTimeout(() => { scrub.loadT = 0; if (!seekTime.hidden && scrubOk()) { scrubLoad(); if (!scrub.bad && !scrub.busy) scrubNext(); } }, 60);
      return;
    }
    if (!scrub.busy) scrubNext();
  }
  let seekTipW = 0, seekTipPic = false, seekTipLen = 0;
  function previewTime(e) {
    if (!videoOn() || !vDur()) return;
    // Read bar/container layout before any DOM writes to avoid forced synchronous reflow on every pointermove
    const r = seekBar.getBoundingClientRect(), barLeft = seekBar.offsetLeft, room = seekTime.parentElement.clientWidth;
    const width = Math.max(1, r.width - 14);       // 14px thumb
    const f = seeking ? +seekBar.value / +seekBar.max : Math.max(0, Math.min(1, (e.clientX - r.left - 7) / width));
    const t = seeking ? +seekBar.value : f * +seekBar.max;
    const txt = clockStr(t);
    if (seekText.textContent !== txt) seekText.textContent = txt;
    const wasHidden = seekTime.hidden;
    if (wasHidden) seekTime.hidden = false;
    scrubTo(t);
    const hasPic = seekTime.classList.contains('pic');
    if (wasHidden || !seekTipW || hasPic !== seekTipPic || (!hasPic && txt.length !== seekTipLen)) {
      seekTipPic = hasPic; seekTipLen = txt.length;
      seekTipW = hasPic ? Math.max(scrubCv.width + 8, 60) : (seekTime.offsetWidth || 44);
    }
    const half = seekTipW / 2;       // (kept inside the bar at either end, with a picture)
    seekTime.style.left = Math.max(half + 4, Math.min(room - half - 4, barLeft + 7 + f * width)) + 'px';
  }
  const hideTime = () => { seekTime.hidden = true; clearTimeout(scrub.loadT); scrub.loadT = 0; clearTimeout(scrub.idle); scrub.idle = setTimeout(() => scrubRelease(false), 20000); };
  seekBar.addEventListener('pointermove', previewTime);
  seekBar.addEventListener('pointerleave', () => { if (!seeking) hideTime(); });
  seekBar.addEventListener('pointerdown', (e) => { if (!e.button) { clearJump(); seeking = true; } });
  const endSeek = () => { seeking = false; hideTime(); };
  seekBar.addEventListener('pointerup', endSeek);
  seekBar.addEventListener('pointercancel', endSeek);
  seekBar.addEventListener('input', () => {
    fill(seekBar); vcurEl.textContent = clockStr(+seekBar.value);
    if (seeking && videoOn()) previewTime();
    if (musicBar() && performance.now() - lastJump > 140) { lastJump = performance.now(); api.cmd({ type: 'music-seek', pos: +seekBar.value }); }
  });
  seekBar.addEventListener('change', () => {
    if (musicBar()) { api.cmd({ type: 'music-seek', pos: +seekBar.value }); musicPos = { ...musicPos, t: +seekBar.value, at: performance.now() }; }
    else if (videoOn()) jumpTo(Math.max(0, Math.min(+seekBar.value, vDur() - 0.2)));
    endSeek();
  });
  seekBar.addEventListener('keydown', (e) => {
    if (!videoOn() || !vDur() || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); skipVideo(e.key === 'ArrowRight' ? 1 : -1);
  });
  // play / pause: whatever the toolbar is on (see ctx): the scene, the video, the music, or Spotify
  const ctxToggle = () => {
    const c = ctx();
    if (c === 'scene') P({ frozen: !S.frozen });
    else if (c === 'surf') { /* the page has its own play button */ }
    else if (c === 'video') {
      if (videoOn()) P({ video: { paused: !S.video.paused } });
      else if (S.video.files.length) P({ ...(S.mode === 'mix' ? { perDisplay: { [me.key]: 'video' } } : { scene: 'video' }), video: { paused: false } });   // bring the last video back
      else toast('Pick a video in the Media tab first', 1800);
    }
    else if (c === 'spotify') api.cmd({ type: 'spotify', action: 'toggle' });
    else if (theirMusic()) hostMusic('toggle');
    else if (filesOn()) P({ music: { playing: !S.music.playing } });
    else toast('Pick a song in the Media tab first', 1800);
  };
  const ctxStep = (dir) => {
    const c = ctx();
    if (c === 'scene') { if (sceneFor(S) !== 'video') stepScene(dir); }       // (a video on screen: no scene to step from)
    else if (c === 'surf') { if ((S.web || {}).open) surf(dir < 0 ? 'back' : 'fwd'); }
    else if (c === 'video') {
      if (!videoOn()) toast('Pick a video in the Media tab first', 1800);
      else if (dir < 0 && (jumpPos ?? vTime()) > 4) jumpTo(0);      // first press of "previous" restarts the video
      else { clearJump(); api.cmd({ type: 'video-step', dir }); }
    }
    else if (c === 'spotify') api.cmd({ type: 'spotify', action: dir > 0 ? 'next' : 'prev' });
    else if (theirMusic()) hostMusic(dir > 0 ? 'next' : 'prev');
    else if (filesOn()) api.cmd({ type: dir > 0 ? 'next' : 'prev' });
    else toast('Pick a song in the Media tab first', 1800);
  };
  // ← / →: 5 seconds through the video or the song up in Media; with neither (a scene, a page, Spotify), previous / next
  const ctxSkip = (dir) => {
    const c = ctx();
    if (c === 'video' && videoOn()) { if (vDur() > 0) skipVideo(dir); }
    else if (c === 'music' && musicBar()) {
      const t = Math.max(0, Math.min(musicPos.d - 0.5, musicPos.t + (S.music.playing ? (performance.now() - musicPos.at) / 1000 : 0) + 5 * dir));
      api.cmd({ type: 'music-seek', pos: t }); musicPos = { ...musicPos, t, at: performance.now() };
    }
    else ctxStep(dir);
  };
  $('#vsearch').addEventListener('input', (e) => {
    clearTimeout(vTimer); libJob++;
    const q = e.target.value.trim();
    vTimer = setTimeout(() => { if (q) searchVideos(q); else openDir(libRoot); }, 250);
  });
  $('#reset').addEventListener('click', async () => {       // (main.js 'reset': the settings only; hubs, chat and Surf's data are their own)
    if (await question({ title: 'Reset everything?', note: 'Every setting goes back to how it started, on every monitor, and sharing stops. Your playlist, folders and name stay, and so do your hubs and Surf.', yes: 'Reset everything' })) api.cmd({ type: 'reset' });
  });
  $('#tempUnlockScenes').addEventListener('click', () => api.cmd({ type: 'temp-unlock-scenes', on: !S.tempUnlockScenes }));
  // It signs you out everywhere in Surf, so the first click asks and a second click within a few seconds does it.
  // Settings: the hub's Surf stream, for its host
  $('#hsNoDl').addEventListener('change', (e) => api.patch({ hubSurf: { noDownloads: e.target.checked } }));
  $('#hsLan').addEventListener('change', (e) => api.patch({ hubSurf: { allowLan: e.target.value } }));
  $('#hsSpecs').addEventListener('change', (e) => api.patch({ hubSurf: { showSpecs: e.target.checked } }));
  $('#hsBrowsing').addEventListener('change', (e) => api.patch({ hubSurf: { showBrowsing: e.target.checked } }));
  $('#hsClear').addEventListener('click', async () => {
    if (await question({ title: 'Clear the room\'s browser?', note: 'Its tabs close, and it forgets every sign-in, cookie and page it has visited, for everyone in the room.', yes: 'Clear it' })) api.cmd({ type: 'hub-surf-clear' });
  });
  // drift://settings, in Surf (web.js openPage puts the browser up here, on that tab): Surf's own settings live there. The Surf tab
  // is picked as its button would, without surfFor (which would open a start page first when Surf has none)
  $('#surfSettings').addEventListener('click', () => {
    settingsDialog.close();
    surf('settings');
    tab = 'surf'; screenTab = 'surf'; tellTab(); pickScreen('surf');
    panel.classList.remove('open'); syncUI();
  });
  // Settings categories: the bar on the left shows one category's pane at a time. The last one picked is remembered on this PC
  // (a convenience: Display when it can't be read). Find a setting, below, shows every pane with something that matches.
  const SET_CATS = $$('.setNav button[data-cat]').map((b) => b.dataset.cat);
  let setCatNow = 'display';
  try { const c = localStorage.getItem('drift.setCat'); if (SET_CATS.includes(c)) setCatNow = c; } catch {}
  function setCat(c) {
    if (!SET_CATS.includes(c)) return;
    setCatNow = c;
    for (const b of $$('.setNav button[data-cat]')) { const on = b.dataset.cat === c; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); }
    for (const p of $$('.setPane')) p.classList.toggle('on', p.dataset.cat === c);
    try { localStorage.setItem('drift.setCat', c); } catch {}
  }
  setCat(setCatNow);
  for (const b of $$('.setNav button[data-cat]')) b.addEventListener('click', () => {
    const box = $('#setFind');
    if (box.value) { box.value = ''; box.dispatchEvent(new Event('input')); }       // (picking a category ends a search)
    setCat(b.dataset.cat);
    settingsPage.scrollTop = 0;
  });
  // Find a setting: rows (and whole cards, by their heading) whose words have every word typed. A card's data-k and a row's
  // data-k add words people might look for that aren't on screen ("gpu", "ads"); a select's choices count too ("4K").
  {
    const box = $('#setFind'), sec = settingsPage;
    const words = (el) => [el.textContent, el.dataset.k || '', el.title || '', ...[...el.querySelectorAll('[title],[aria-label]')].map((x) => x.title || x.getAttribute('aria-label'))].join(' ').toLowerCase();
    const find = () => {
      settingsPage.scrollTop = 0;
      const q = box.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
        .map((w) => new RegExp('(^|[^a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));       // from the start of a word: "ads" isn't in "downloads"
      const has = (t) => q.every((w) => w.test(t));
      let any = false;
      for (const card of sec.querySelectorAll('.optCard')) {
        const rows = [...card.querySelectorAll('.optRow, .keyGrid > span, #monitors')];
        const whole = !q.length || has(((card.querySelector('h3') || {}).textContent || '').toLowerCase() + ' ' + (card.dataset.k || '').toLowerCase());
        let n = 0;
        for (const r of rows) { const ok = whole || has(words(r)); r.classList.toggle('findOut', !ok); if (ok) n++; }
        for (const x of card.querySelectorAll('h3.sub, .note')) x.classList.toggle('findOut', !whole);       // (headings and notes in a card: with the whole card only)
        for (const m of card.querySelectorAll('.optMore')) {       // a match among a setting's Customise options opens them, under their switch
          const hit = q.length > 0 && !whole && [...m.querySelectorAll('.optRow')].some((r) => !r.classList.contains('findOut'));
          m.classList.toggle('findOpen', hit);
          if (hit && m.previousElementSibling) m.previousElementSibling.classList.remove('findOut');
        }
        for (const b of card.querySelectorAll('.infoBox')) {       // an open info box follows its setting row in or out of search results
          const owner = card.querySelector(`.infoBtn[aria-controls="${b.id}"]`);
          const hide = owner ? !!owner.closest('.optRow')?.classList.contains('findOut') : !whole;
          b.classList.toggle('findOut', hide);
        }
        const shown = whole || n > 0;
        card.classList.toggle('findOut', !shown);
        if (shown && !card.hidden) any = true;
      }
      for (const p of sec.querySelectorAll('.setPane')) {       // a category with nothing left in it steps out too, and dims in the bar
        const has = [...p.querySelectorAll('.optCard')].some((c) => !c.hidden && !c.classList.contains('findOut'));
        p.classList.toggle('findOut', q.length > 0 && !has);
        const b = sec.querySelector(`.setNav button[data-cat="${p.dataset.cat}"]`);
        if (b) b.classList.toggle('none', q.length > 0 && !has);
      }
      $('#setNone').hidden = any;
      sec.classList.toggle('finding', q.length > 0);
    };
    box.addEventListener('input', find);
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box.value) { box.value = ''; find(); e.preventDefault(); e.stopPropagation(); } });       // (Esc clears it first; again, Drift's own Esc)
  }
  // Customise: a setting's own options, folded away under its switch till asked for (the button sits in the switch's row: a
  // button inside a <label> doesn't flip its checkbox. The label needs for="…": without it, the button, coming first, is what the
  // label points at, and a click anywhere on the row pressed Customise instead of the switch)
  for (const b of $$('.moreBtn')) b.addEventListener('click', (e) => {
    e.preventDefault();
    const m = $('#' + b.dataset.more); m.hidden = !m.hidden;
    b.setAttribute('aria-expanded', String(!m.hidden)); b.classList.toggle('on', !m.hidden);
  });
  // Information boxes: clicking an (i) button opens or closes its explanation box right beneath the setting.
  for (const b of $$('.infoBtn')) b.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const box = $('#' + b.dataset.info);
    if (!box) return;
    const open = box.hidden;
    box.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
    b.classList.toggle('on', open);
    b.title = open ? 'Hide info' : 'More info';
  });
  // the clock's options and the breathing guide's (main.js clockOpts, breathOpts: it checks each)
  for (const [id, k] of [['#ckHours', 'hours'], ['#ckPlace', 'place'], ['#ckSize', 'size']]) $(id).addEventListener('change', (e) => P({ clockOpts: { [k]: e.target.value } }));
  for (const [id, k] of [['#ckDate', 'date'], ['#ckSecs', 'secs']]) $(id).addEventListener('change', (e) => P({ clockOpts: { [k]: e.target.checked } }));
  for (const [id, k] of [['#brRhythm', 'rhythm'], ['#brSize', 'size']]) $(id).addEventListener('change', (e) => P({ breathOpts: { [k]: e.target.value } }));
  $('#brMins').addEventListener('change', (e) => P({ breathOpts: { mins: +e.target.value } }));
  for (const [id, k] of [['#brTones', 'tones'], ['#brWords', 'words']]) $(id).addEventListener('change', (e) => P({ breathOpts: { [k]: e.target.checked } }));
  for (const x of $$('[data-br]')) x.addEventListener('change', () => P({ breathOpts: { custom: $$('[data-br]').map((y) => +y.value || 0) } }));       // (on change, not each keystroke: a new rhythm starts a new first breath)
  // ---------- keyboard shortcuts: changeable ----------
  // Click a shortcut's key in Settings, then press the key it should be. A key does one thing: taken from another, that one is
  // left with whatever else it has. Esc, Tab, F11, Enter and 1–9 stay as they are (always: leave, show controls, full screen, …).
  // Only changed ones are saved (main.js keys); Reset puts them all back.
  let keyWant = '';       // the action waiting for its new key
  function drawKeys() {
    const focused = document.activeElement?.closest('.keyBtn')?.dataset.act;
    const grid = (vid) => KEY_ACTS.filter((a) => !!a.vid === vid).map((a) => {
      const s = document.createElement('span'), b = document.createElement('button');
      b.className = 'keyBtn' + (keyWant === a.id ? ' want' : ''); b.type = 'button'; b.dataset.act = a.id;
      b.title = keyWant === a.id ? 'Press the new key (Esc: keep it, Backspace: no key)' : `Change the key for ${a.name}`;
      const ks = keyWant === a.id ? ['Press a key'] : keysOf(a.id).length ? keysOf(a.id).map(keyLabel) : ['None'];
      b.ariaLabel = `${a.name}: ${ks.join(' or ')}`;
      for (const t of ks) { const k = document.createElement('kbd'); k.textContent = t; b.append(k); }
      s.append(b, a.name); return s;
    });
    $('#keyGrid').replaceChildren(...grid(false)); $('#keyGridVid').replaceChildren(...grid(true));
    for (const el of $$('[data-keyof]')) { const ks = keysOf(el.dataset.keyof); el.textContent = ks.map(keyLabel).join(' / '); const em = el.closest('em'); if (em) em.hidden = !ks.length; }
    $('#vcc').title = `Subtitles${keysOf('subs').length ? ` (${keyLabel(keysOf('subs')[0])} toggles)` : ''}`;
    syncMediaFullUI();
    const box = $('#setFind'); if (box.value) box.dispatchEvent(new Event('input'));       // (a search running: the new rows are looked through too)
    if (focused) $(`.keyBtn[data-act="${focused}"]`)?.focus({ preventScroll: true });
  }
  let keysWas = '';
  const syncKeys = () => { const k = JSON.stringify(S.keys || {}); if (k !== keysWas) { keysWas = k; drawKeys(); } };
  $('#keysCard').addEventListener('click', (e) => {
    const b = e.target.closest('.keyBtn'); if (!b) return;
    keyWant = keyWant === b.dataset.act ? '' : b.dataset.act; drawKeys();
    const again = $(`.keyBtn[data-act="${keyWant}"]`); if (again) again.focus();
  });
  addEventListener('pointerdown', (e) => { if (keyWant && !e.target.closest('.keyBtn')) { keyWant = ''; drawKeys(); } }, true);       // (a click anywhere else: nothing changes)
  addEventListener('keydown', (e) => {
    if (!keyWant) return;
    if (e.key === 'Tab') { keyWant = ''; drawKeys(); return; }
    e.preventDefault(); e.stopImmediatePropagation();       // the key is the new shortcut, not a shortcut (and not a meow)
    const k = e.key, a = KEY_ACTS.find((x) => x.id === keyWant);
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'Dead', 'Unidentified', 'Process'].includes(k)) return;       // (still waiting for a real key)
    keyWant = '';
    const set = (id, ks, next = { ...(S.keys || {}) }) => {       // (back to its default: not saved at all)
      const def = KEY_ACTS.find((x) => x.id === id).def;
      if (String(ks) === String(def)) delete next[id]; else next[id] = ks;
      return next;
    };
    if (k === 'Escape') { drawKeys(); return; }
    if (k === 'Backspace' || k === 'Delete') { P({ keys: set(a.id, []) }); toast(`${a.name} has no key now`, 1800); return; }
    if (FIXED_KEYS.includes(k) || /^[0-9]$/.test(k)) { toast(`${keyLabel(k)} always ${FIXED_SAY[k] || 'picks a scene'}. Pick another key.`, 2400); drawKeys(); return; }
    if (e.ctrlKey || e.altKey || e.metaKey) { toast('A shortcut is one key, without Ctrl or Alt', 2200); drawKeys(); return; }
    const nk = normKey(k), other = KEY_ACTS.find((x) => x.id !== a.id && keysOf(x.id).includes(nk));
    let next = set(a.id, [nk]);
    if (other) next = set(other.id, keysOf(other.id).filter((x) => x !== nk), next);
    P({ keys: next });
    toast(other ? `${keyLabel(nk)}: ${a.name} now, instead of ${other.name}` : `${keyLabel(nk)}: ${a.name}`, 2200);
  }, true);
  $('#keysReset').addEventListener('click', () => { keyWant = ''; P({ keys: {} }); toast('Shortcuts back to how they came', 1800); });
  syncKeys();
  $('#play').addEventListener('click', ctxToggle);
  $('#prevTrack').addEventListener('click', () => ctxStep(-1));
  $('#nextTrack').addEventListener('click', () => ctxStep(1));
  $('#eject').addEventListener('click', (e) => {
    const what = e.currentTarget.dataset.what;
    if (what === 'video') api.cmd({ type: 'stop-video', key: me.key });
    else if (what === 'music') P({ music: { source: S.music.ambientOff ? 'off' : 'generative', playing: true } });       // (as Stop music does)
    if (what) { screenTab = 'media'; pickScreen('media'); syncUI(); }
  });
  $('#exit').addEventListener('click', askQuit);
  $('#confirmYes').addEventListener('click', () => { if (asking) asking.done(true); });
  $('#confirmNo').addEventListener('click', closeAsk);
  $('#confirmAlt').addEventListener('click', () => { if (asking) asking.done('alt'); });
  $('#confirmMon').addEventListener('click', () => { closeAsk(); if (S.windowed) api.cmd({ type: 'win', op: 'close', key: me.key }); else api.cmd({ type: 'monitor-off', index: me.index }); });
  confirmEl.addEventListener('cancel', (e) => { e.preventDefault(); closeAsk(); });
  confirmEl.addEventListener('mousedown', (e) => { if (e.target === confirmEl) closeAsk(); });      // a click outside the box means "stay"

  function stepScene(dir) {
    if (S.mode === 'mix') {       // (from a game: on from where it sits in the list; never onto a locked scene)
      const cur = sceneFor(S), at = SCENES.findIndex((x) => x.id === cur), open = CYCLED.filter((x) => !isLocked(x.id));
      let i = open.findIndex((x) => x.id === cur);
      if (i < 0) i = dir > 0 ? open.filter((x) => SCENES.indexOf(x) < at).length - 1 : open.filter((x) => SCENES.indexOf(x) < at).length;
      if (open.length) P({ perDisplay: { [me.key]: open[(i + dir + open.length * 2) % open.length].id } });
    }
    else api.cmd({ type: 'step-scene', dir });
  }
  let toastTimer;
  // A download on the hub's Surf stream, waiting for the host (main.js "held downloads"): a row on every screen of the host's,
  // whether or not they're in the hub. Only this PC's own windows ever get it; it's never sent over the hub.
  // (heldList, heldTick: declared at the top)
  const bytes = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : n >= 1e3 ? Math.round(n / 1e3) + ' KB' : n > 0 ? n + ' bytes' : '');
  function drawHeld(list) {
    heldList = list; clearTimeout(heldTick);
    const box = $('#heldCard');
    box.hidden = !list.length;
    box.replaceChildren(...list.map((d) => {
      const row = document.createElement('div'); row.className = 'hdRow';
      const text = document.createElement('div'); text.className = 'hdText';
      const b1 = document.createElement('b'), b2 = document.createElement('b');
      b1.textContent = d.name; b2.textContent = d.site || 'a site';
      text.append(`${d.who === 'You' ? 'You want' : (d.who || 'Someone') + ' wants'} to download `, b1, bytes(d.size) ? ` (${bytes(d.size)})` : '', ' from ', b2);
      text.title = text.textContent + '. It saves to your Downloads folder.';
      const left = document.createElement('span'); left.className = 'hdLeft'; left.textContent = Math.max(0, Math.ceil((d.until - Date.now()) / 1000)) + 's';
      const btn = (label, save, cls) => { const x = document.createElement('button'); x.className = 'btn ' + cls; x.textContent = label; x.addEventListener('click', () => api.cmd({ type: 'hub-held', id: d.id, save })); return x; };
      row.append(text, left, btn('Save', true, 'primary'), btn('Refuse', false, 'ghost'));
      return row;
    }));
    if (list.length) heldTick = setTimeout(() => drawHeld(heldList), 1000);
  }
  function toast(msg, ms = 2600, skip = false) { const t = $('#toast'); if (Array.isArray(msg)) t.replaceChildren(...msg); else t.textContent = msg; t.classList.toggle('skip', skip); t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms); }

  let meow = '';
  // four kitten meows, made with Web Audio: a buzzy voice through two "mouth" filters that open and close as the pitch
  // rises and falls. [start, top, end] pitch in Hz, length in seconds, where the top comes (0 to 1)
  const MEOWS = { m: [700, 1150, 760, 0.42, 0.35], e: [880, 1400, 1000, 0.3, 0.3], o: [600, 960, 560, 0.58, 0.45], w: [820, 1250, 620, 0.5, 0.25] };
  let mewCtx = null;
  function mew(ch, vol = 1) {       // (vol: a petted cat's, at the Sounds level: catMew)
    const [f0, f1, f2, dur, top] = MEOWS[ch], a = mewCtx || (mewCtx = new AudioContext()), t = a.currentTime + 0.01, j = 1 + (Math.random() - 0.5) * 0.06;
    const voice = a.createOscillator(); voice.type = 'sawtooth';
    voice.frequency.setValueAtTime(f0 * j, t); voice.frequency.exponentialRampToValueAtTime(f1 * j, t + dur * top); voice.frequency.exponentialRampToValueAtTime(f2 * j, t + dur);
    const vib = a.createOscillator(), vibAmt = a.createGain(); vib.frequency.value = 6.5; vibAmt.gain.value = f1 * 0.012; vib.connect(vibAmt).connect(voice.frequency);
    const out = a.createGain(); out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.22 * vol, t + 0.05); out.gain.setValueAtTime(0.2 * vol, t + dur * 0.7); out.gain.exponentialRampToValueAtTime(0.001, t + dur);
    for (const [from, mid, to, q, lvl] of [[900, 1700, 750, 4, 1], [2400, 3300, 1500, 6, 0.5]]) {       // "m" opening to "ee-ah", closing to "ow"
      const bp = a.createBiquadFilter(), g = a.createGain(); bp.type = 'bandpass'; bp.Q.value = q; g.gain.value = lvl;
      bp.frequency.setValueAtTime(from, t); bp.frequency.linearRampToValueAtTime(mid, t + dur * top); bp.frequency.linearRampToValueAtTime(to, t + dur);
      voice.connect(bp).connect(g).connect(out);
    }
    out.connect(a.destination);
    voice.start(t); vib.start(t); voice.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
  }
  addEventListener('keydown', (e) => {
    if (confirmEl.classList.contains('on')) {       // the question is up: only it gets keys
      e.preventDefault();
      if (e.key === 'Enter' || e.key === ' ') { const b = document.activeElement; if (b && b.matches('#confirm .btn')) b.click(); else $('#confirmYes').click(); }
      else if (e.key === 'Escape') closeAsk();
      else if (e.key === 'Tab' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {      // move between the buttons that are showing
        const bs = $$('#confirm .btn').filter((b) => b.offsetParent), i = bs.indexOf(document.activeElement);
        bs[(i + ((e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) ? -1 : 1) + bs.length) % bs.length].focus();
      }
      return;
    }
    if (e.defaultPrevented || e.isComposing || !$('#meCrop').hidden) return;
    const k = e.key;
    if (k === 'Escape' && $('#watchList').matches(':popover-open')) { e.preventDefault(); $('#watchList').hidePopover(); return; }
    if (k === 'Escape' && settingsDialog.open) { e.preventDefault(); settingsDialog.close(); return; }
    if (k === 'Escape' && drawer.open) { e.preventDefault(); closeDrawer(); askQuit(); return; }
    if (k === 'Escape' && shaderQuickEl && shaderQuickEl.classList.contains('open')) { e.preventDefault(); shaderQuickClose(); return; }
    if (k === 'Tab') {
      // Once inside the controls, even reducing the panel to its bar leaves Tab to the browser.
      const opening = !panelOpen() && !inControls(e.target) && !isTextEntry(e.target);
      setKbNav(true);
      if (opening) keyDo('panel', e);
      return;
    }
    if (isTextEntry(e.target)) {
      // Escape in a box only leaves the box; a second Escape closes the panel
      if (k === 'Escape') { e.preventDefault(); e.target.blur(); }
      return;
    }
    if (k === 'Escape' && !window.WallpaperStudio?.isOpen() && panelOpen() && !panel.classList.contains('notab')) {
      e.preventDefault(); closePanel(); return;
    }
    // Leave activation and range adjustments to the control the keyboard is on, ahead of playback shortcuts. (Not one last clicked
    // with the mouse, and not the tab that's already on, where the keyboard lands on opening: Space there still plays or pauses.)
    if ((k === ' ' || k === 'Enter') && kbIn(e.target) && !(k === ' ' && e.target.closest?.('.tabs') && e.target.ariaPressed === 'true')
      && e.target.closest?.('button, input, a[href], summary, [role="button"], [role="checkbox"]')) return;
    if (e.target.matches?.('input[type=range], [role="slider"]') && /^(Arrow|Home|End|Page)/.test(k)) return;
    const categoryArrow = S.dashboard && e.target.matches?.('#scCats button, .setNav button[data-cat]') && /^(ArrowUp|ArrowDown|Home|End)$/.test(k);
    if (kbIn(e.target) && (categoryArrow || (e.target.matches?.('#panel [role="tab"], #panel [role="radio"], #panel .tabs button') && /^(ArrowLeft|ArrowRight|Home|End)$/.test(k)))) {
      const choices = $$('button:enabled', e.target.parentElement).filter((b) => !b.hidden && b.checkVisibility({ visibilityProperty: true }));
      const i = choices.indexOf(e.target), n = choices.length;
      if (i < 0) return;
      e.preventDefault();
      const next = choices[k === 'Home' ? 0 : k === 'End' ? n - 1 : (i + (k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 1) + n) % n];
      next.focus();
      if (!next.closest('.tabs')) next.click();       // (the panel's own tabs only take focus: Enter or Space picks one, as Hub and Settings open over the page)
      return;
    }
    if (e.key.length === 1 && settingsDialog.open) {
      // in Settings, M E O W each meow like a kitten; typing "meow" unlocks more cats (Summon the cats, and how many)
      const ch = e.key.toLowerCase();
      if (MEOWS[ch]) mew(ch);
      meow = (meow + ch).slice(-4);
      if (meow === 'meow' && !S.catsUnlocked) { P({ catsUnlocked: true }); toast('🐈 🐈 🐈  More cats', 2200); }
    }
    if (settingsDialog.open) return;
    if (k === 'Escape') {
      if (window.WallpaperStudio?.isOpen()) { window.WallpaperStudio.close(); }
      else if (document.body.classList.contains('surf-full') && (!(S.web || {}).stream || (S.share || {}).cursor !== false)) { surf('unfull'); }
      else {
        e.preventDefault();
        if (!S.dashboard && panel.classList.contains('show')) { closePanel(); askQuit(); }
        else openNavMenu();
      }
    }
    else if (k === 'F11' && S.windowed) { e.preventDefault(); api.cmd({ type: 'win', op: 'full' }); }       // the window fills its own monitor, and back
    else if (maker.isOpen()) return;       // Music Maker owns keyboard shortcuts while open (Escape, Tab, F11 still work above)
    else if (/^[1-9]$/.test(k) && SCENES[+k - 1] && (ctx() === 'scene' || tab === 'scenes') && isLocked(SCENES[+k - 1].id)) lockedSay(SCENES[+k - 1].id);
    else if (/^[1-9]$/.test(k) && SCENES[+k - 1] && (ctx() === 'scene' || tab === 'scenes')) P(S.mode === 'mix' ? { perDisplay: { [me.key]: SCENES[+k - 1].id } } : { scene: SCENES[+k - 1].id });
    else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && k.toLowerCase() === 'g' && window.DriftSysShaders) {
      e.preventDefault();
      toggleShaderQuick();
    }
    else if (!e.ctrlKey && !e.altKey && !e.metaKey) {       // (Ctrl+C is a copy, not the clock)
      const a = KEY_ACTS.find((x) => keysOf(x.id).includes(normKey(k)));
      if (a && (!a.vid || videoOn())) keyDo(a.id, e);
    }
  });
  function openNavMenu() {
    if (S.dashboard) {
      openDrawer();
      if (!drawer.open) askQuit();
    } else {
      showPanel(false);
      syncUI();
      focusPanelTab();
    }
  }
  // what each changeable shortcut does (KEY_ACTS)
  function keyDo(id, e) {
    if (id === 'panel') {
      e.preventDefault();
      if (S.dashboard) openDrawer();
      else if (panelOpen()) closePanel();
      else { showPanel(true); syncUI(); focusPanelTab(); }
    }
    else if (id === 'next') ctxStep(1);
    else if (id === 'prev') ctxStep(-1);
    else if (id === 'fwd' || id === 'back') { e.preventDefault(); ctxSkip(id === 'fwd' ? 1 : -1); }
    else if (id === 'volUp' || id === 'volDown') {
      e.preventDefault();
      if (volIsSpotify() && !(S.spotify || {}).volMode) return;
      const v = Math.max(0, Math.min(1, +(volNow() + (id === 'volUp' ? 0.05 : -0.05)).toFixed(2)));
      setVol(v); toast('Volume ' + Math.round(v * 100) + '%', 1200);
    }
    else if (id === 'play') { e.preventDefault(); ctxToggle(); }
    else if (id === 'colour') { const ids = [...Object.keys(PALETTES), 'cycle', 'content', ...(Array.isArray(S.customColors) ? ['custom'] : [])]; const n = ids[(ids.indexOf(S.palette) + 1) % ids.length]; P({ palette: n }); toast(n === 'cycle' ? 'Colour cycle' : n === 'content' ? "What's playing" : n === 'custom' ? 'Your colours' : PALETTES[n].name, 1200); }
    else if (id === 'shader' && window.DriftSysShaders) {
      e.preventDefault();
      toggleShaderQuick();
    }
    else if (id === 'full') { e.preventDefault(); toggleMediaFull(); }
    else if (id === 'subs') { subAsk = true; api.cmd({ type: 'sub-toggle' }); }
    else if (id === 'subTrack') subCycle();
    else if (id === 'subEarlier') subNudge(-0.1);
    else if (id === 'subLater') subNudge(0.1);
    else if (id === 'clock') P({ clock: !S.clock });
    else if (id === 'breathing') P({ breathing: !S.breathing });
  }

  // ---------- state sync ----------
  api.on('state', (ns) => {
    if (priorLibraryKind && (!ns.videoUrl || sceneFor(ns) !== 'video' || !ns.dashboard)) {
      libraryView(priorLibraryKind, mediaGrid.dataset.layout);
      priorLibraryKind = undefined;
    }
    const prevPal = S.palette + (S.customColors || []).join('');
    if (S.videoUrl !== ns.videoUrl || S.p2p.file !== ns.p2p.file || sceneFor(S) !== sceneFor(ns) || S.p2p.ctrl !== ns.p2p.ctrl) { clearJump(); endSeek(); if (S.videoUrl !== ns.videoUrl || sceneFor(ns) !== 'video') scrubRelease(true); }
    // A different jump supersedes a pending burst. A guest can also get the previous burst's echo while typing the next.
    else if (S.vclock.seq !== ns.vclock.seq && !(skipTimer && Math.abs(ns.vclock.pos - skipFrom) < 0.01)) clearJump();
    if (S.videoWithScenes !== ns.videoWithScenes || S.videoLeader !== ns.videoLeader || S.videoUrl !== ns.videoUrl) {
      vfPrev = null; vfDur = 1; vfLate = 0; vfCleanAt = performance.now();
    }
    const locksChanged = ns.locked?.length !== S.locked?.length;
    window.driftHouse.setPreferences(ns.sfx);
    S = ns; resize(); syncWeb(); syncBcView(); selfSync(); syncKeys();
    if (locksChanged) syncSceneTiles(sceneFor(S));
    if (sceneFor(S) !== shown) setScene(sceneFor(S));
    syncVideo();
    syncSubs();
    syncUI();
    wakeFrame();
    if (prevPal !== S.palette + (S.customColors || []).join('') && panel.classList.contains('open')) { clearTimeout(thumbTimer); thumbTimer = setTimeout(makeThumbs, 0); }       // (at once; a colour being dragged is followed by the tick, a few times a second)
  });
  api.on('levels', (m) => {
    const l = Array.isArray(m) ? m : m.l;
    audioTarget[0] = l[0]; audioTarget[1] = l[1]; audioTarget[2] = l[2];
    if (m.s) for (let i = 0; i < 64; i++) { specTarget[i] = m.s[i]; specTarget[64 + i] = m.w[i]; }
    if (m.b) beats = m.b;
    if (m.a !== undefined) { if (Math.abs(m.a - aTimeTarget) > 5) aTime = m.a; aTimeTarget = m.a; }
  });
  api.on('now', (n) => { S.nowPlaying = n; syncUI(); });
  api.on('cmd', (c) => {
    if (c.type === 'hot-css' && c.file) {
      const target = String(c.file).replace(/\\/g, '/');
      for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
        const raw = (link.getAttribute('href') || '').split('?')[0];
        if (raw === target || raw.endsWith('/' + target)) link.href = raw + '?t=' + Date.now();
      }
      return;
    }
    if (c.type === 'win-focus') { winBar.classList.toggle('blur', !c.focus); return; }
    if (c.type === 'win-state') { winState(c); return; }
    if (c.type === 'gpu-recover') {
      const gl = canvas.getContext('webgl');
      if (!R && gl && !gl.isContextLost()) { R = makeRenderer(canvas); if (wpHasComposite && R) R.setWallpaper(wpComp); }
      stillKey = ''; lastSceneStill = false;
      resize(); syncCanvas(); wakeFrame();
      return;
    }
    if (c.type === 'win-layout') {
      if (c.bounds) me.bounds = c.bounds;
      if (c.union) me.union = c.union;
      if (Array.isArray(c.peers)) me.peers = c.peers;
      if (Array.isArray(c.displays)) me.displays = c.displays;
      refreshCenter();
      mbSpan = computeMbSpan();
      syncMonitorsUI();
    syncMoodUI();
      resize();
      syncVideo();
      return;
    }
    if (c.type === 'covered') { setCovered(c.on); maker.covered(c.on); return; }       // (main.js coverWatch: stops rAF + CSS animations while covered)
    if (c.type === 'show-panel' && c.tab === 'settings') return openSettings();
    if (c.type === 'show-panel') { tab = c.tab === 'video' || c.tab === 'music' ? 'media' : c.tab; tellTab(); showPanel(true); clearTimeout(hideTimer); syncUI(); }
    else if (c.type === 'video-paused') {
      if (videoOn() || isCenter || panel.classList.contains('show')) toast(c.by + ' paused the video', 3600);
    }
    else if (c.type === 'toast') { if (isCenter || panel.classList.contains('show')) toast(c.text, Math.max(3200, Math.min(9000, c.text.length * 70))); }     // one screen is enough
    else if (c.type === 'reveal-download') setTab('media', false, false);
    else if (c.type === 'reveal-video') {
      if (S.dashboard && panelOpen() && (tab === 'media' || tab === 'scenes')) {
        if (tab === 'scenes') setTab('media', false);
        closePanel();
      }
    }
    else if (c.type === 'media-ask') askMedia(c);
    else if (c.type === 'media-nav') { if (tab === 'media' && panelOpen()) libGo(c.dir < 0 ? -1 : 1); }       // the mouse's side buttons (main.js app-command)
    else if (c.type === 'content-pic') {       // the active game's palette, or Surf page's / broadcast's picture, for the "What's playing" colours (main.js contentTick)
      const palKey = Array.isArray(c.pal) ? c.pal.join(',') : '';
      const curPalKey = contentLive && Array.isArray(contentLive.pal) ? contentLive.pal.join(',') : '';
      const lumaVal = typeof c.luma === 'number' ? c.luma : null;
      const curLumaVal = contentLive && typeof contentLive.luma === 'number' ? contentLive.luma : null;
      const prevFrom = contentLive ? contentLive.from : '', prevName = contentLive ? contentLive.name : '';
      if ((contentLive ? contentLive.url : '') === (c.url || '') && curPalKey === palKey && curLumaVal === lumaVal && prevFrom === (c.from || '') && prevName === (c.name || '')) return;
      contentLive = (c.url || palKey) ? { from: c.from, url: c.url || '', pal: Array.isArray(c.pal) ? c.pal : null, luma: lumaVal, name: c.name || '' } : null;
      if (S.windowed && (prevFrom !== (c.from || '') || prevName !== (c.name || ''))) syncWinBar();
      syncContentPal();
    }
    else if (c.type === 'media-back-frame') drawLiveBack(c.buf);
    else if (c.type === 'screen-pick') {       // Mirror and Span: Scenes or Media was picked on another monitor (pickScreen): this one shows it too
      if (S.mode !== 'mirror' && S.mode !== 'span' && !c.into) return;
      screenTab = c.tab;
      if (tab !== c.tab && !SIDE_TABS.includes(tab)) { tab = c.tab; tellTab(); }       // (the panel follows, unless it's on Hub or Settings)
      syncUI();
    }
    else if (c.type === 'ask-quit') { if (asking && asking.quit) api.cmd({ type: 'quit' }); else askQuit(); }       // (asked twice: Alt+F4 again closes)
    else if (c.type === 'rtc') onRtc(c);
    else if (c.type === 'ss-rtc') { if (c.d && typeof c.d === 'object') ssRtc(c.d).catch((e) => console.log('Surf stream set-up: ' + e.message)); }
    else if (c.type === 'ss-out') ssSend(c.m);
    else if (c.type === 'bc-rtc') { if (c.d && typeof c.d === 'object') bcRtc(String(c.bc || ''), c.d).catch((e) => console.log('broadcast set-up: ' + e.message)); }
    else if (c.type === 'bc-ptrs') { if (c.bc === bcFull) bcDrawPtrs(Array.isArray(c.list) ? c.list : []); }       // (pointers show only over the one full screen)
    else if (c.type === 'bc-ping') { if (c.p && c.bc === bcFull) bcRipple(c.p); }
    else if (c.type === 'hub-held') drawHeld(Array.isArray(c.list) ? c.list : []);
    else if (c.type === 'web-cursor' && /^[a-z-]{1,24}$/.test(c.c)) {       // the pointer the page wants, while its hover is ours (web.js takeHover)
      const el = gpuEl || vidEl; if (el) el.style.cursor = c.c;       // (the real one, where ours isn't drawn)
      surfCur = c.c;
      if (selfCtx === 'surf') { showSelf('surf', selfX, selfY, surfCur); selfClaimed = false; }       // (a new shape, not a mouse move)
      else if (selfCtx === 'ui' && (mouse.t === gpuEl || mouse.t === vidEl)) showSelf('ui', selfX, selfY, surfCur);
    }
    else if (c.type === 'loop-clock') maker.clock(c.clock);
    else if (c.type === 'loop-meter') maker.meter(c);
    else if (c.type === 'loop-vocal-state') maker.vocalState(c);
    else if (c.type === 'cats') { catAt = Array.isArray(c.at) ? c.at : []; wakeFrame(); }
    else if (c.type === 'music-pos') musicPos = { t: +c.t || 0, d: +c.d || 0, path: String(c.path || ''), at: performance.now() };       // (path: which song, for the lyrics' clock)
    else if (c.type === 'ptrs') showPtrs(Array.isArray(c.list) ? c.list : []);
    else if (c.type === 'vptrs') showVptrs(Array.isArray(c.list) ? c.list : []);
    else if (c.type === 'bj' && !!c.demo === isDemoGame('blackjack')) bjCmd(c);
    else if (c.type === 'game' && !!c.demo === isDemoGame(c.g)) gmCmd(c);
    else if (c.type === 'slots' && slOn && !!c.demo === isDemoGame('slots')) { const t = getSlT(); if (t) t.result(c); else slQueue.push(c); }       // (Scene Slots: the scene won, or why not)
    else if (c.type === 'web-url') toBar();       // Ctrl+L in the web page
    else if (c.type === 'web-shader') { if (webEl) webEl.blur(); window.focus(); toggleShaderQuick(); }       // Alt+G in the web page
    else if (c.type === 'web-find') openFind(c.dir || '');       // Ctrl+F / Ctrl+G in the web page (web.js)
    else if (c.type === 'web-target') setSurfStatus(c.url);       // link hover preview pill (web.js update-target-url)
    else if (c.type === 'web-nav-hist') openNavHistMenu(c);       // Back / Forward right-click or long-press history dropdown
    else if (c.type === 'web-suggest') { if (Array.isArray(c.list) && c.q === $('#sbUrl').value.trim()) { sugList = c.list.slice(0, 7).filter((r) => r && (/^(?:https?|drift):/i.test(r.u) || r.tab)); sugDraw(); } }       // the address bar's suggestions (web.js suggest)
    else if (c.type === 'chat-quick') { if (webEl) webEl.blur(); quickOverSurf(); }       // Enter in a Surf page that wasn't for the page (web.js "Enter")
    else if (c.type === 'web-esc') { if (webEl) webEl.blur(); window.focus(); tab = 'surf'; openNavMenu(); }       // Esc in the web page: open the menu, and the keys come back to us
    else if (c.type === 'share-code') { $('#chCode').value = c.code; $('#chCode').focus(); }
  });
  hdrQuery.addEventListener('change', () => { tellHdr(); syncUI(); });
  tellHdr();

  if (window.WallpaperStudio) {
    window.WallpaperStudio.init($('#wpStudio'), {
      api,
      patch: P,
      toast,
      onExport: exportWallpaperPng,
      onPreviewLayers: (localLayers, committed) => {
        if (committed) {
          if (wpPreviewRaf) { cancelAnimationFrame(wpPreviewRaf); wpPreviewRaf = 0; }
          wpLiveLayers = null;
          if (localLayers) {
            S.wallpaper = { ...(S.wallpaper || {}), layers: localLayers };
            wpLayersHash = '';
            composeWallpaper(localLayers);
          }
          return;
        }
        wpLiveLayers = localLayers || null;
        if (localLayers) {
          if (!wpPreviewRaf) {
            wpPreviewRaf = requestAnimationFrame(() => {
              wpPreviewRaf = 0;
              if (!wpLiveLayers) return;
              const vw = Math.max(1, innerWidth), vh = Math.max(1, innerHeight);
              const dpr = window.devicePixelRatio || 1;
              let dw = Math.max(640, Math.round(vw * dpr));
              let dh = Math.max(360, Math.round(vh * dpr));
              if (dw > 1920 || dh > 1920) {
                const sc = 1920 / Math.max(dw, dh);
                dw = Math.max(2, Math.round(dw * sc));
                dh = Math.max(2, Math.round(dh * sc));
              }
              composeWallpaper(wpLiveLayers, dw, dh);
            });
          }
        } else {
          if (wpPreviewRaf) { cancelAnimationFrame(wpPreviewRaf); wpPreviewRaf = 0; }
          wpLayersHash = '';
          composeWallpaper();
        }
      },
      onOpenChange: (isOpen) => {
        api.cmd({ type: 'wp-editing', key: me.key, on: !!isOpen });
        if (isOpen) { document.body.classList.remove('idle'); panel.classList.remove('open'); }
        else armHide();
      },
    });
  }

  resize(); syncWeb(); syncBcView(); syncUI(); syncSubs(); tellTab(); rafId = requestAnimationFrame(frame);
  if (init.reopen && tab !== 'surf') { showPanel(true); syncUI(); }       // the window in use when the monitors changed: its panel is back where it was
  if (!R) toast('Your graphics driver has WebGL disabled — visuals cannot start.', 10000);
  else if (isCenter && !init.testMode) { toast('Move the mouse for controls  ·  Esc to exit', 5000); }
  document.body.classList.add('idle');
})();
