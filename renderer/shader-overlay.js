/* Drift — Capture-Through-Shader Overlay (Optimized WebGL GPU Pipeline)
 *
 * Captures the user-picked monitor or game window (with the overlay itself excluded from
 * capture via setContentProtection(true) in main.js) and renders it full-bleed with:
 * - Lazy-compiled, per-shader specialized GLSL programs (zero unused branches/registers)
 * - texSubImage2D texture reuse (no per-frame GPU texture reallocation)
 * - 1/8-res (max 320px) separable bloom (64x fewer pixels than full-res)
 * - requestVideoFrameCallback with presentedFrames deduplication
 * Falls back to the SVG+CSS system shader pipeline only if WebGL cannot initialize.
 */
(() => {
  const api = window.shaderOverlay;
  const video = document.getElementById('feed');
  const canvas = document.getElementById('gl');

  let stream = null;
  let capGen = 0;
  let curShader = 'off';
  let curStrength = 1;
  let curOpts = {};
  let curFps = 60;
  let wantCapture = false;
  let liveSent = false;

  const ID3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const ZERO3 = [0, 0, 0];

  function mixArr(a, b, t) {
    const out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * t;
    return out;
  }

  function hexToRgb(hex, fb = [1, 0, 0]) {
    if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fb;
    return [
      parseInt(hex.slice(1, 3), 16) / 255,
      parseInt(hex.slice(3, 5), 16) / 255,
      parseInt(hex.slice(5, 7), 16) / 255,
    ];
  }

  // Per-shader uniform values for strength t (0..1)
  function getParams(id, t, opts = {}) {
    const p = {
      id: (id === 'off' || t <= 0.005) ? 'off' : id,
      mat: new Float32Array(ID3),
      off: new Float32Array(ZERO3),
      sat: 1.0,
      satBeforeMat: false,
      sharpen: 0.0,
      poster: 0.0,
      chroma: 0.0,
      warp: 0.0,
      bloomGain: new Float32Array(ZERO3),
      bloomCut: 0.0,
      bloomRadius: 0.0,
      bloomWide: false,
      colA: new Float32Array([1, 0, 0]),
      colB: new Float32Array([1, 1, 1]),
      opt1: 0.0,
      opt2: 0.0,
      opt3: 1.0,
      strength: t,
    };
    if (p.id === 'off') return p;

    switch (p.id) {
      case 'night':
        p.mat = mixArr(ID3, [1.05, 0.04, 0.00, 0.02, 0.94, 0.00, 0.00, 0.00, 0.66], t);
        p.off = mixArr(ZERO3, [0.01, 0.00, -0.01], t);
        break;
      case 'crisp': {
        const c = 1 + 0.08 * t, off = -0.04 * t;
        p.sharpen = 0.35 * t;
        p.mat = new Float32Array([c, 0, 0, 0, c, 0, 0, 0, c]);
        p.off = new Float32Array([off, off, off]);
        break;
      }
      case 'custom': {
        const sat = 1 + ((opts.sat ?? 1.45) - 1) * t;
        const contrast = 1 + ((opts.contrast ?? 1.28) - 1) * t;
        const blacks = (opts.blacks ?? 0.10) * t;
        const w = (opts.warmth ?? 0) * t;
        const sharp = (opts.sharpen ?? 0) * 0.45 * t;
        const bl = (opts.bloom ?? 0.35) * t;
        const offBase = 0.35 * (1 - contrast) - blacks * 0.5;
        const rS = contrast * (w >= 0 ? 1 + 0.10 * w : 1 + 0.14 * w);
        const gS = contrast * (w >= 0 ? 1 - 0.03 * w : 1 + 0.02 * w);
        const bS = contrast * (w >= 0 ? 1 - 0.26 * w : 1 - 0.14 * w);
        const rO = offBase + (w >= 0 ? 0.01 * w : -0.005 * w);
        const gO = offBase;
        const bO = offBase + (w >= 0 ? -0.01 * w : 0.012 * w);
        p.sat = Math.max(0, sat);
        p.satBeforeMat = true;
        p.mat = new Float32Array([rS, 0, 0, 0, gS, 0, 0, 0, bS]);
        p.off = new Float32Array([rO, gO, bO]);
        p.sharpen = sharp;
        if (bl > 0.01) {
          const g = bl * 0.72;
          p.bloomGain = new Float32Array([g, g, g]);
          p.bloomCut = 0.14 + 0.10 * bl;
          p.bloomRadius = 2.0 + 5.5 * bl;
          p.opt3 = 1.0;
        } else {
          p.opt3 = 0.0;
        }
        p.opt1 = (opts.vignette ?? 0.35) * t;
        p.opt2 = (opts.grain ?? 0) * t;
        break;
      }
      case 'oled': {
        const s = 1 + 0.24 * t, b = -0.095 * t;
        p.mat = new Float32Array([s, 0, 0, 0, s, 0, 0, 0, s]);
        p.off = new Float32Array([b, b, b]);
        p.sat = 1 + 0.14 * t;
        break;
      }
      case 'matte':
        p.mat = mixArr(ID3, [0.88, 0.03, 0.02, 0.02, 0.88, 0.03, 0.02, 0.03, 0.86], t);
        p.off = mixArr(ZERO3, [0.045, 0.045, 0.050], t);
        p.sat = 1 - 0.18 * t;
        break;
      case 'vivid': {
        const c = 1 + 0.10 * t, off = -0.035 * t;
        p.sat = 1 + 0.36 * t;
        p.satBeforeMat = true;
        p.mat = new Float32Array([c, 0, 0, 0, c, 0, 0, 0, c]);
        p.off = new Float32Array([off, off, off]);
        if (t > 0.05) {
          const g = 0.28 * t;
          p.bloomGain = new Float32Array([g, g, g]);
          p.bloomCut = 0.14;
          p.bloomRadius = 3.2 * t;
        }
        break;
      }
      case 'paper':
        p.mat = mixArr(ID3, [0.35, 0.61, 0.12, 0.32, 0.58, 0.11, 0.26, 0.49, 0.10], t);
        p.off = mixArr(ZERO3, [0.03, 0.02, 0.00], t);
        break;
      case 'bloom': {
        const g = 0.72 * t;
        p.bloomGain = new Float32Array([g, g, g]);
        p.bloomCut = 0.24 * t;
        p.bloomRadius = 7.5 * t;
        p.sat = 1 + 0.18 * t;
        break;
      }
      case 'golden': {
        p.mat = mixArr(ID3, [1.14, 0.08, 0.00, 0.03, 1.00, 0.02, 0.02, 0.00, 0.80], t);
        p.off = mixArr(ZERO3, [0.025, 0.005, 0.045], t);
        const g = 0.45 * t;
        p.bloomGain = new Float32Array([g * 1.15, g * 0.90, g * 0.55]);
        p.bloomCut = 0.18;
        p.bloomRadius = 6.0 * t;
        break;
      }
      case 'film': {
        p.mat = mixArr(ID3, [1.08, 0.04, -0.04, 0.00, 1.02, 0.03, -0.02, 0.06, 0.96], t);
        p.off = mixArr(ZERO3, [0.015, 0.012, 0.028], t);
        const g = 0.36 * t;
        p.bloomGain = new Float32Array([g * 1.20, g * 0.65, g * 0.40]);
        p.bloomCut = 0.22;
        p.bloomRadius = 4.5 * t;
        break;
      }
      case 'noir': {
        p.mat = mixArr(ID3, [0.36, 0.74, 0.14, 0.36, 0.74, 0.14, 0.36, 0.74, 0.16], t);
        p.off = mixArr(ZERO3, [-0.10, -0.10, -0.09], t);
        const g = 0.34 * t;
        p.bloomGain = new Float32Array([g, g, g]);
        p.bloomCut = 0.18;
        p.bloomRadius = 4.0 * t;
        break;
      }
      case 'crt': {
        p.mat = mixArr(ID3, [1.08, 0.00, 0.02, 0.00, 1.10, 0.00, 0.02, 0.02, 1.10], t);
        p.off = mixArr(ZERO3, [-0.02, -0.015, -0.02], t);
        const g = 0.42 * t;
        p.bloomGain = new Float32Array([g, g, g]);
        p.bloomCut = 0.16;
        p.bloomRadius = 3.6 * t;
        break;
      }
      case 'vhs':
        p.chroma = -2.2 * t;
        p.mat = mixArr(ID3, [1.04, 0.04, 0.00, 0.02, 0.96, 0.04, 0.04, 0.00, 0.94], t);
        p.off = mixArr(ZERO3, [0.03, 0.02, 0.04], t);
        break;
      case 'cel':
        p.poster = 6.0;
        p.sat = 1 + 0.42 * t;
        p.sharpen = 0.35 * t * 0.85;
        break;
      case 'cyber': {
        p.chroma = 1.6 * t;
        p.mat = mixArr(ID3, [1.12, 0.00, 0.14, 0.00, 0.96, 0.12, 0.12, 0.10, 1.24], t);
        p.off = mixArr(ZERO3, [-0.02, -0.01, 0.03], t);
        const g = 0.45 * t;
        p.bloomGain = new Float32Array([g, g, g * 1.25]);
        p.bloomCut = 0.18;
        p.bloomRadius = 5.0 * t;
        break;
      }
      case 'neonpink': {
        p.chroma = 1.6 * t;
        p.sat = 1 + 0.85 * t;
        p.satBeforeMat = true;
        p.mat = mixArr(ID3, [1.13, 0.02, 0.03, 0.01, 0.96, 0.01, 0.05, 0.01, 1.07], t);
        p.off = mixArr(ZERO3, [0.012, -0.006, 0.008], t);
        const g1 = 0.78 * t;
        p.bloomGain = new Float32Array([g1 * 1.12, g1 * 0.94, g1 * 1.06]);
        p.bloomCut = 0.18 * t;
        p.bloomRadius = 7.2 * t;
        p.bloomWide = true;
        p.warp = 22.0 * t;
        break;
      }
      case 'gameboy': {
        const [tr, tg, tb] = hexToRgb(opts.tint, [0.608, 0.737, 0.059]);
        const s = 1.25;
        p.mat = mixArr(ID3, [
          0.29 * tr * s, 0.59 * tr * s, 0.12 * tr * s,
          0.29 * tg * s, 0.59 * tg * s, 0.12 * tg * s,
          0.29 * tb * s, 0.59 * tb * s, 0.12 * tb * s,
        ], t);
        p.off = mixArr(ZERO3, [0.06 * tr, 0.06 * tg, 0.06 * tb], t);
        p.poster = 4.0;
        break;
      }
      case 'pixel':
        p.sat = 1 + 0.14 * t;
        p.opt1 = opts.size ?? 6.0;
        p.opt2 = opts.dither ?? 0.52;
        break;
      case 'lowres':
        p.opt1 = opts.size ?? 14.0;
        p.opt2 = opts.levels ?? 7.0;
        break;
      case 'flat':
        p.opt1 = opts.tones ?? 6.0;
        p.opt2 = opts.vib ?? 1.28;
        break;
      case 'motionpixel':
        p.opt1 = opts.size ?? 22.0;
        break;
      case 'censored':
        p.opt1 = opts.size ?? 34.0;
        p.opt2 = opts.target === 'skin' ? 1.0 : (opts.target === 'red' ? 2.0 : (opts.target === 'all' ? 3.0 : 0.0));
        break;
      case 'halftone':
        p.opt1 = opts.pitch ?? 7.5;
        p.opt2 = opts.detail ?? 0.8;
        p.opt3 = (opts.style === 'inverse' ? -1.0 : 1.0) * (opts.spread ?? 1.0);
        break;
      case 'sketch':
        p.colA = new Float32Array(hexToRgb(opts.ink, [0.13, 0.11, 0.095]));
        p.colB = new Float32Array(hexToRgb(opts.paper, [0.955, 0.932, 0.882]));
        break;
      case 'manga':
        p.opt1 = opts.white ?? 0.43;
        p.opt2 = opts.mode === 'color' ? 1.0 : 0.0;
        p.colA = new Float32Array(hexToRgb(opts.ink, [0, 0, 0]));
        p.colB = new Float32Array(hexToRgb(opts.paper, [1, 1, 1]));
        break;
      case 'superhot': {
        const col = hexToRgb(opts.color, [1.0, 0.071, 0.039]);
        p.colA = new Float32Array(col);
        const m = (col[0] + col[1] + col[2]) / 3;
        const dx = col[0] - m + 0.0001, dy = col[1] - m + 0.0001, dz = col[2] - m + 0.0001;
        const len = Math.hypot(dx, dy, dz) || 1;
        p.colB = new Float32Array([dx / len, dy / len, dz / len]);
        p.opt2 = opts.mode === 'hue' ? 1.0 : 0.0;
        p.opt3 = opts.glow ?? 1.0;
        break;
      }
      case 'duotone':
        p.colA = new Float32Array(hexToRgb(opts.dark, [0.071, 0.106, 0.290]));
        p.colB = new Float32Array(hexToRgb(opts.mid, [1.000, 0.302, 0.427]));
        break;
      case 'oil':
      case 'thermal':
        break;
      case 'lsd':
        p.opt1 = opts.warp ?? 0.65;
        p.opt2 = opts.hue ?? 0.75;
        p.opt3 = opts.speed ?? 1.0;
        break;
      default:
        p.id = 'off';
        break;
    }
    return p;
  }

  // ---- WebGL shaders ----
  const VERT_SRC = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  // Pass 1 (1/8 res): grade + extract bloom highlights
  const BLOOM_EXTRACT_FRAG = `
    precision mediump float;
    uniform sampler2D u_tex;
    uniform mat3 u_mat;
    uniform vec3 u_off;
    uniform float u_sat;
    uniform float u_satBeforeMat;
    uniform vec3 u_bloomGain;
    uniform float u_bloomCut;
    varying vec2 v_uv;

    vec3 applySat(vec3 c, float s) {
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      return mix(vec3(l), c, s);
    }

    void main() {
      vec3 c = texture2D(u_tex, v_uv).rgb;
      if (u_satBeforeMat > 0.5) {
        c = clamp(applySat(c, u_sat), 0.0, 1.0);
      }
      c = clamp(c * u_mat + u_off, 0.0, 1.0);
      gl_FragColor = vec4(max(c * u_bloomGain - vec3(u_bloomCut), 0.0), 1.0);
    }
  `;

  // Pass 2 & 3 (1/8 res): 9-tap separable Gaussian blur using 5 hardware-linear fetches
  const BLUR_FRAG = `
    precision mediump float;
    uniform sampler2D u_tex;
    uniform vec2 u_step;
    varying vec2 v_uv;

    void main() {
      vec3 sum = texture2D(u_tex, v_uv).rgb * 0.22702703;
      vec2 o1 = u_step * 1.38461538;
      vec2 o2 = u_step * 3.23076923;
      sum += (texture2D(u_tex, v_uv + o1).rgb + texture2D(u_tex, v_uv - o1).rgb) * 0.31621622;
      sum += (texture2D(u_tex, v_uv + o2).rgb + texture2D(u_tex, v_uv - o2).rgb) * 0.07027027;
      gl_FragColor = vec4(sum, 1.0);
    }
  `;

  // Motion mask pass (1/8 res): frame-to-frame difference with temporal decay
  const MOTION_DETECT_FRAG = `
    precision mediump float;
    uniform sampler2D u_tex;
    uniform sampler2D u_prevTex;
    uniform sampler2D u_prevMask;
    uniform vec2 u_step;
    uniform float u_decay;
    varying vec2 v_uv;

    float frameDiff(vec2 uv) {
      vec3 d = abs(texture2D(u_tex, uv).rgb - texture2D(u_prevTex, uv).rgb);
      return max(d.r, max(d.g, d.b)) * 0.65 + (d.r + d.g + d.b) * 0.117;
    }

    void main() {
      float diff = frameDiff(v_uv);
      diff = max(diff, frameDiff(clamp(v_uv + vec2( u_step.x, 0.0), 0.0, 1.0)));
      diff = max(diff, frameDiff(clamp(v_uv + vec2(-u_step.x, 0.0), 0.0, 1.0)));
      diff = max(diff, frameDiff(clamp(v_uv + vec2(0.0,  u_step.y), 0.0, 1.0)));
      diff = max(diff, frameDiff(clamp(v_uv + vec2(0.0, -u_step.y), 0.0, 1.0)));
      float raw = smoothstep(0.030, 0.115, diff);
      float prev = texture2D(u_prevMask, vec2(v_uv.x, 1.0 - v_uv.y)).r * u_decay;
      float m = max(raw, prev);
      gl_FragColor = vec4(m, m, m, 1.0);
    }
  `;

  // Superhot highlight mask pass (1/8 res): extract matching pixels for separable halo blur
  const SUPERHOT_MASK_FRAG = `
    precision mediump float;
    uniform sampler2D u_tex;
    uniform vec3 u_colB;
    uniform float u_opt2;
    varying vec2 v_uv;

    void main() {
      vec3 col = texture2D(u_tex, v_uv).rgb;
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float span = max(maxC - minC, 0.001);
      float sat = (maxC - minC) / max(maxC, 0.001);
      float m;
      if (u_opt2 > 0.5) {
        vec3 cNorm = normalize(col - vec3((col.r + col.g + col.b) * 0.33333333) + vec3(0.0001));
        float align = dot(cNorm, u_colB);
        m = smoothstep(0.68, 0.90, align) * smoothstep(0.32, 0.56, sat) * smoothstep(0.06, 0.16, maxC);
      } else {
        float redDom = (col.r - max(col.g, col.b)) / max(col.r, 0.001);
        float orangeHue = max(0.0, col.g - col.b) / span;
        float notOrange = 1.0 - smoothstep(0.16, 0.28, orangeHue);
        m = smoothstep(0.56, 0.72, redDom) * smoothstep(0.45, 0.65, sat) * notOrange * smoothstep(0.06, 0.14, col.r);
      }
      gl_FragColor = vec4(m, m, m, 1.0);
    }
  `;

  // Oil Paint Pass 1 (horizontal 3-tap): outputs (meanRGB, meanDotCC) into RGBA16F for exact separable 5x5 Kuwahara
  const OIL_H_FRAG = `
    precision mediump float;
    uniform sampler2D u_tex;
    uniform float u_stepX;
    varying vec2 v_uv;

    void main() {
      vec3 cL = texture2D(u_tex, vec2(clamp(v_uv.x - u_stepX, 0.0, 1.0), v_uv.y)).rgb;
      vec3 c0 = texture2D(u_tex, v_uv).rgb;
      vec3 cR = texture2D(u_tex, vec2(clamp(v_uv.x + u_stepX, 0.0, 1.0), v_uv.y)).rgb;
      vec3 m = (cL + c0 + cR) * 0.33333333;
      float s = (dot(cL, cL) + dot(c0, c0) + dot(cR, cR)) * 0.33333333;
      gl_FragColor = vec4(m, s);
    }
  `;

  // Censored Pass 1 (1 texel per mosaic block): computes block average color + skin/blood mask once per block
  const CENSOR_BLOCK_FRAG = `
    precision mediump float;
    uniform sampler2D u_tex;
    uniform vec2 u_step;
    uniform float u_opt2;
    varying vec2 v_uv;

    float censorScore(vec3 col, vec3 wb, float mode) {
      vec3 c = clamp(col * wb, 0.0, 1.0);
      float y  = dot(c, vec3( 0.299,  0.587,  0.114));
      float cb = dot(c, vec3(-0.168736, -0.331264,  0.500)) + 0.5;
      float cr = dot(c, vec3( 0.500, -0.418688, -0.081312)) + 0.5;
      float yellowRatio = max(0.0, c.g - c.b) / max(c.r - c.b, 0.001);
      float notYellow = 1.0 - smoothstep(0.48, 0.66, yellowRatio);
      float notPurple = smoothstep(-0.025, 0.005, c.g - c.b);
      float rLead = smoothstep(0.020, 0.055, c.r - c.g);
      float warmSkin = smoothstep(0.32, 0.36, cb) * (1.0 - smoothstep(0.48, 0.515, cb))
                     * smoothstep(0.518, 0.542, cr) * (1.0 - smoothstep(0.66, 0.71, cr))
                     * smoothstep(0.15, 0.25, y) * rLead * notYellow * notPurple;
      if (mode > 0.5 && mode < 1.5) return warmSkin;
      float oCr = dot(col, vec3( 0.500, -0.418688, -0.081312)) + 0.5;
      float oCb = dot(col, vec3(-0.168736, -0.331264,  0.500)) + 0.5;
      float oYel = max(0.0, col.g - col.b) / max(col.r - col.b, 0.001);
      float blood = smoothstep(0.60, 0.66, oCr) * (1.0 - smoothstep(0.43, 0.48, oCb))
                  * smoothstep(0.09, 0.17, col.r) * (1.0 - smoothstep(0.18, 0.30, oYel));
      if (mode > 1.5) return blood;
      return max(warmSkin, blood);
    }

    void main() {
      vec2 blockUv = v_uv;
      vec2 q = 0.28 * u_step;
      vec3 sc = texture2D(u_tex, clamp(blockUv, 0.0, 1.0)).rgb;
      vec3 s0 = texture2D(u_tex, clamp(blockUv + vec2(-q.x, -q.y), 0.0, 1.0)).rgb;
      vec3 s1 = texture2D(u_tex, clamp(blockUv + vec2( q.x, -q.y), 0.0, 1.0)).rgb;
      vec3 s2 = texture2D(u_tex, clamp(blockUv + vec2(-q.x,  q.y), 0.0, 1.0)).rgb;
      vec3 s3 = texture2D(u_tex, clamp(blockUv + vec2( q.x,  q.y), 0.0, 1.0)).rgb;
      vec3 blockCol = (sc + s0 + s1 + s2 + s3) * 0.2;

      float mask = 1.0;
      if (u_opt2 <= 2.5) {
        vec3 avgCol = (
          texture2D(u_tex, vec2(0.25, 0.25)).rgb + texture2D(u_tex, vec2(0.75, 0.25)).rgb +
          texture2D(u_tex, vec2(0.25, 0.75)).rgb + texture2D(u_tex, vec2(0.75, 0.75)).rgb
        ) * 0.25;
        float avgM = (avgCol.r + avgCol.g + avgCol.b) * 0.33333333;
        vec3 wbRaw = clamp(vec3(avgM) / max(avgCol, vec3(0.03)), 0.78, 1.32);
        vec3 wb = mix(vec3(1.0), wbRaw, 0.78);
        float mSelf = (censorScore(sc, wb, u_opt2) + censorScore(s0, wb, u_opt2) + censorScore(s1, wb, u_opt2) + censorScore(s2, wb, u_opt2) + censorScore(s3, wb, u_opt2)) * 0.2;
        mask = smoothstep(0.18, 0.38, mSelf);
      }
      gl_FragColor = vec4(blockCol, mask);
    }
  `;

  // Per-shader FX snippets (compiled directly into each shader's specialized program — zero branching)
  const FX_SNIPPET = {
    custom: `
      if (u_opt2 > 0.005) {
        vec2 px = v_uv * u_res;
        c = overlayBlend(c, hash12(floor(px)), 0.12 * u_opt2);
      }
      if (u_opt1 > 0.005) {
        float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
        c = mix(c, vec3(0.0), 0.65 * u_opt1 * smoothstep(0.32, 0.74, dist));
      }`,
    night: `
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      float vig = smoothstep(0.0, 0.72, dist);
      c = mix(c, vec3(1.0, 0.65, 0.27), 0.03 * (1.0 - vig) * u_strength);
      c = mix(c, vec3(0.07, 0.035, 0.008), 0.22 * vig * u_strength);`,
    oled: `
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c = mix(c, vec3(0.0), 0.38 * smoothstep(0.36, 0.74, dist) * u_strength);`,
    paper: `
      vec2 px = v_uv * u_res;
      c = overlayBlend(c, hash12(floor(px)), 0.075 * u_strength);
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c = mix(c, vec3(0.11, 0.094, 0.07), 0.22 * smoothstep(0.40, 0.78, dist) * u_strength);`,
    bloom: `
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c = mix(c, vec3(1.0, 0.957, 1.0), 0.04 * (1.0 - smoothstep(0.0, 0.38, dist)) * u_strength);
      c = mix(c, vec3(0.047, 0.031, 0.11), 0.28 * smoothstep(0.35, 0.72, dist) * u_strength);`,
    golden: `
      float sunDist = length((v_uv - vec2(0.14, 0.08)) * vec2(1.0, 1.15));
      float sun = 1.0 - smoothstep(0.0, 0.62, sunDist);
      c = mix(c, vec3(1.0, 0.808, 0.47), 0.18 * sun * sun * u_strength);
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c = mix(c, vec3(0.11, 0.047, 0.094), 0.34 * smoothstep(0.34, 0.74, dist) * u_strength);`,
    film: `
      vec2 px = v_uv * u_res;
      c = overlayBlend(c, hash12(floor(px)), 0.09 * u_strength);
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c = mix(c, vec3(0.024, 0.039, 0.055), 0.44 * smoothstep(0.32, 0.72, dist) * u_strength);`,
    noir: `
      vec2 px = v_uv * u_res;
      c = overlayBlend(c, hash12(floor(px)), 0.10 * u_strength);
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c = mix(c, vec3(0.0), 0.58 * smoothstep(0.26, 0.70, dist) * u_strength);`,
    crt: `
      vec2 px = v_uv * u_res;
      c *= 1.0 - 0.26 * step(2.0, mod(px.y, 4.0)) * u_strength;
      float gx = mod(floor(px.x), 3.0);
      vec3 grille = gx < 0.5 ? vec3(1.0, 0.235, 0.235) : (gx < 1.5 ? vec3(0.235, 1.0, 0.43) : vec3(0.235, 0.51, 1.0));
      c = mix(c, grille, 0.04 * u_strength);
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c = mix(c, vec3(0.0), 0.56 * smoothstep(0.33, 0.68, dist) * u_strength);`,
    vhs: `
      vec2 px = v_uv * u_res;
      float sy = mod(px.y, 3.0);
      c = mix(c, vec3(1.0), 0.025 * (1.0 - step(1.0, sy)) * u_strength);
      c *= 1.0 - 0.18 * step(2.0, sy) * u_strength;
      c = overlayBlend(c, hash12(floor(px)), 0.11 * u_strength);
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c = mix(c, vec3(0.063, 0.016, 0.094), 0.44 * smoothstep(0.31, 0.72, dist) * u_strength);`,
    cyber: `
      vec2 px = v_uv * u_res;
      float sy = mod(px.y, 4.0);
      c = mix(c, vec3(0.0, 0.94, 1.0), 0.02 * (1.0 - step(1.5, sy)) * u_strength);
      c = mix(c, vec3(0.608, 0.173, 1.0), 0.025 * step(2.5, sy) * u_strength);
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c += vec3(0.18, 0.16, 0.30) * 0.22 * smoothstep(0.34, 0.72, dist) * u_strength;`,
    neonpink: `
      vec2 px = v_uv * u_res;
      float sy = mod(px.y, 4.0);
      float scan = step(2.0, sy);
      c = mix(c, vec3(1.0, 0.647, 0.831), 0.016 * (1.0 - scan) * u_strength);
      c *= 1.0 - 0.25 * scan * u_strength;
      float gx = mod(floor(px.x), 3.0);
      vec3 grille = gx < 0.5 ? vec3(1.0, 0.57, 0.78) : (gx < 1.5 ? vec3(1.0, 0.78, 0.89) : vec3(0.725, 0.608, 1.0));
      c = mix(c, grille, 0.028 * u_strength);
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      float vig = smoothstep(0.32, 0.69, dist);
      c = mix(c, vec3(0.086, 0.031, 0.086), 0.48 * vig * u_strength);
      c += vec3(1.0, 0.61, 0.80) * 0.08 * vig * u_strength;`,
    gameboy: `
      vec2 px = v_uv * u_res;
      float grid = max(1.0 - step(1.0, mod(px.x, 3.0)), 1.0 - step(1.0, mod(px.y, 3.0)));
      c = mix(c, vec3(0.059, 0.22, 0.059), 0.18 * grid * u_strength);
      float dist = length((v_uv - 0.5) * vec2(1.0, 1.05));
      c = mix(c, vec3(0.039, 0.125, 0.039), 0.42 * smoothstep(0.38, 0.74, dist) * u_strength);`,
  };

  // Build a minimal, branch-free fragment shader specialized for a single shader id
  function buildMainFrag(id) {
    if (id === 'off') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        varying vec2 v_uv;
        void main() { gl_FragColor = vec4(texture2D(u_tex, v_uv).rgb, 1.0); }
      `;
    }
    if (id === 'pixel') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform float u_sat;
        uniform float u_opt1;
        uniform float u_opt2;
        uniform float u_strength;
        varying vec2 v_uv;

        vec3 applySat(vec3 c, float s) {
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          return mix(vec3(l), c, s);
        }

        float bayer4(vec2 p) {
          vec2 m = mod(floor(p), 4.0);
          float b2 = mod(m.x, 2.0) * 2.0 + mod(m.y, 2.0);
          float c2 = floor(m.x * 0.5) * 2.0 + floor(m.y * 0.5);
          float q1 = mod(b2, 2.0) < 0.5 ? (b2 < 1.0 ? 0.0 : 2.0) : (b2 < 2.0 ? 3.0 : 1.0);
          float q2 = mod(c2, 2.0) < 0.5 ? (c2 < 1.0 ? 0.0 : 2.0) : (c2 < 2.0 ? 3.0 : 1.0);
          return (q1 * 4.0 + q2 + 0.5) / 16.0 - 0.5;
        }

        void main() {
          vec2 uv = v_uv;
          float maxB = u_opt1 > 1.0 ? u_opt1 : 6.0;
          float blockSize = mix(2.0, maxB, u_strength);
          vec2 grid = max(vec2(1.0), u_res / blockSize);
          vec2 cellId = floor(uv * grid);
          vec2 blockUv = (cellId + 0.5) / grid;
          vec2 q = 0.25 / grid;
          vec3 c = (
            texture2D(u_tex, clamp(blockUv + vec2(-q.x, -q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2( q.x, -q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2(-q.x,  q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2( q.x,  q.y), 0.0, 1.0)).rgb
          ) * 0.25;

          c = clamp(applySat(c, u_sat), 0.0, 1.0);
          float levels = 24.0;
          vec3 dithered = floor(clamp(c + bayer4(cellId) / levels, 0.0, 1.0) * levels + 0.5) / levels;
          c = mix(c, dithered, u_opt2 * u_strength);

          vec2 cell = fract(uv * grid);
          float edge = (1.0 - smoothstep(0.0, 0.14, min(cell.x, cell.y))) * 0.085 * u_strength;
          c = mix(c, c * 0.84, edge);
          float dist = length((uv - 0.5) * vec2(1.0, 1.05));
          c = mix(c, vec3(0.047, 0.031, 0.086), 0.18 * smoothstep(0.38, 0.76, dist) * u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'lowres') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform float u_opt1;
        uniform float u_opt2;
        uniform float u_strength;
        varying vec2 v_uv;

        vec3 applySat(vec3 c, float s) {
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          return mix(vec3(l), c, s);
        }

        float bayer4(vec2 p) {
          vec2 m = mod(floor(p), 4.0);
          float b2 = mod(m.x, 2.0) * 2.0 + mod(m.y, 2.0);
          float c2 = floor(m.x * 0.5) * 2.0 + floor(m.y * 0.5);
          float q1 = mod(b2, 2.0) < 0.5 ? (b2 < 1.0 ? 0.0 : 2.0) : (b2 < 2.0 ? 3.0 : 1.0);
          float q2 = mod(c2, 2.0) < 0.5 ? (c2 < 1.0 ? 0.0 : 2.0) : (c2 < 2.0 ? 3.0 : 1.0);
          return (q1 * 4.0 + q2 + 0.5) / 16.0 - 0.5;
        }

        void main() {
          vec2 uv = v_uv;
          float maxB = u_opt1 > 2.0 ? u_opt1 : 14.0;
          float blockSize = mix(4.0, maxB, u_strength);
          vec2 grid = max(vec2(1.0), u_res / blockSize);
          vec2 cellId = floor(uv * grid);
          vec2 blockUv = (cellId + 0.5) / grid;
          vec2 q = 0.25 / grid;
          vec3 c = (
            texture2D(u_tex, clamp(blockUv + vec2(-q.x, -q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2( q.x, -q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2(-q.x,  q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2( q.x,  q.y), 0.0, 1.0)).rgb
          ) * 0.25;

          c = clamp(applySat(c, 1.0 + 0.18 * u_strength), 0.0, 1.0);
          float levels = max(2.0, u_opt2);
          vec3 dithered = floor(clamp(c + bayer4(cellId) / levels, 0.0, 1.0) * levels + 0.5) / levels;
          c = mix(c, dithered, 0.78 * u_strength);

          vec2 cell = fract(uv * grid);
          float edge = (1.0 - smoothstep(0.0, 0.12, min(cell.x, cell.y))) * 0.14 * u_strength;
          c = mix(c, c * 0.80, edge);
          float dist = length((uv - 0.5) * vec2(1.0, 1.05));
          c = mix(c, vec3(0.047, 0.031, 0.086), 0.16 * smoothstep(0.40, 0.78, dist) * u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'flat') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_texel;
        uniform float u_opt1;
        uniform float u_opt2;
        uniform float u_strength;
        varying vec2 v_uv;

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          vec2 stepUv = u_texel * mix(1.0, 2.6, u_strength);
          vec3 acc = orig;
          float wSum = 1.0;
          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              if (x == 0 && y == 0) continue;
              vec3 s = texture2D(u_tex, clamp(uv + vec2(float(x), float(y)) * stepUv, 0.0, 1.0)).rgb;
              vec3 d = s - orig;
              float t = 1.0 + dot(d, d) * 2.5;
              float w = 1.0 / (t * t);
              w *= w;
              acc += s * w;
              wSum += w;
            }
          }
          vec3 sm = acc / max(wSum, 0.0001);
          float lum = dot(sm, vec3(0.2126, 0.7152, 0.0722));
          float bands = max(2.0, u_opt1);
          float qLum = floor(lum * bands + 0.5) / bands;
          qLum = max(qLum, lum * 0.25);
          float scale = lum > 0.002 ? clamp(qLum / lum, 0.0, 1.85) : 0.0;
          vec3 toned = clamp(sm * scale, 0.0, 1.0);
          float tLum = dot(toned, vec3(0.2126, 0.7152, 0.0722));
          vec3 flatCol = clamp(mix(vec3(tLum), toned, u_opt2), 0.0, 1.0);
          flatCol = clamp((flatCol - 0.5) * 1.18 + 0.5, 0.0, 1.0);
          vec3 c = mix(orig, flatCol, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'motionpixel') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform sampler2D u_motion;
        uniform vec2 u_res;
        uniform float u_opt1;
        uniform float u_strength;
        varying vec2 v_uv;

        void main() {
          vec2 uv = v_uv;
          float maxB = u_opt1 > 1.0 ? u_opt1 : 22.0;
          float blockSize = mix(4.0, maxB, u_strength);
          vec2 grid = max(vec2(1.0), u_res / blockSize);
          vec2 blockUv = (floor(uv * grid) + 0.5) / grid;
          float m = texture2D(u_motion, vec2(blockUv.x, 1.0 - blockUv.y)).r;
          float mask = smoothstep(0.08, 0.28, m);
          vec3 sharp = texture2D(u_tex, uv).rgb;
          vec3 pix = texture2D(u_tex, blockUv).rgb;
          vec2 cell = fract(uv * grid);
          float edge = (1.0 - smoothstep(0.0, 0.09, min(cell.x, cell.y))) * 0.14;
          pix = mix(pix, pix * 0.84, edge * mask);
          vec3 c = mix(sharp, pix, mask);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'censored') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform sampler2D u_aux;
        uniform vec2 u_auxGrid;
        uniform float u_strength;
        varying vec2 v_uv;

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          vec4 blk = texture2D(u_aux, vec2(uv.x, 1.0 - uv.y));
          vec3 blockCol = blk.rgb;
          float mask = blk.a;

          vec2 cell = fract(uv * u_auxGrid);
          float edge = (1.0 - smoothstep(0.0, 0.07, min(cell.x, cell.y))) * 0.11;
          vec3 mosaic = mix(blockCol, blockCol * 0.82, edge);

          float blend = smoothstep(0.0, 0.35, u_strength);
          vec3 c = mix(orig, mosaic, mask * blend);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'halftone') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform vec2 u_texel;
        uniform float u_opt1;
        uniform float u_opt2;
        uniform float u_opt3;
        uniform float u_strength;
        varying vec2 v_uv;

        vec3 halftoneOctave(vec2 p, float gridPitch, mat2 invRot, vec2 invRes, float inv, float spread) {
          float invPitch = 1.0 / gridPitch;
          vec2 pGrid = p * invPitch;
          vec2 baseCell = floor(pGrid);
          vec2 f = pGrid - (baseCell + 0.5);
          float aa = clamp(0.65 * invPitch, 0.06, 0.22);

          vec2 centerCell = (baseCell + 0.5) * gridPitch;
          vec2 baseUv = (invRot * centerCell) * invRes;
          vec3 cCol = texture2D(u_tex, clamp(baseUv, 0.0, 1.0)).rgb;
          float cLum = dot(cCol, vec3(0.2126, 0.7152, 0.0722));
          vec3 cInk = clamp(mix(vec3(cLum), cCol, 1.42), 0.0, 1.0);

          if (spread <= 1.02) {
            float dist = length(f);
            if (inv > 0.5) {
              float energy = max(cLum, max(cCol.r, max(cCol.g, cCol.b)) * 0.75);
              float dotRadius = sqrt(clamp(energy, 0.0, 1.0)) * 0.56 * spread;
              float dotMask = 1.0 - smoothstep(dotRadius - aa, dotRadius + aa, dist);
              vec3 bg = mix(vec3(0.045, 0.045, 0.06), cInk * 0.10, 0.35);
              vec3 dotCol = clamp(cInk * 1.12 + vec3(0.03), 0.0, 1.0);
              return mix(bg, dotCol, dotMask);
            }
            float dotRadius = sqrt(clamp(1.0 - cLum, 0.0, 1.0)) * 0.54 * spread;
            float dotMask = 1.0 - smoothstep(dotRadius - aa, dotRadius + aa, dist);
            vec3 paper = mix(cInk * vec3(1.04, 1.02, 0.94) + vec3(0.10, 0.09, 0.05), vec3(0.97, 0.94, 0.88), 0.28);
            return mix(paper, cInk * 0.24, dotMask * 0.82);
          }

          // Branch-free closest 2x2 cell quad (4 taps instead of 10): exact for spread <= 1.65 and zero warp divergence
          vec2 stepX = (invRot * vec2(gridPitch, 0.0)) * invRes;
          vec2 stepY = (invRot * vec2(0.0, gridPitch)) * invRes;
          float sx = f.x >= 0.0 ? 1.0 : -1.0;
          float sy = f.y >= 0.0 ? 1.0 : -1.0;

          vec3 colSum = vec3(0.0);
          float wSum = 0.0;
          float cov = 0.0;

          // Cell (0, 0) — reuses cCol/cLum/cInk
          {
            float dist = length(f);
            float r = inv > 0.5
              ? sqrt(clamp(max(cLum, max(cCol.r, max(cCol.g, cCol.b)) * 0.75), 0.0, 1.0)) * 0.56 * spread
              : sqrt(clamp(1.0 - cLum, 0.0, 1.0)) * 0.54 * spread;
            float m = 1.0 - smoothstep(r - aa, r + aa, dist);
            colSum += cInk * m;
            wSum += m;
            cov = inv > 0.5 ? m : m * 0.82;
          }
          // Cell (sx, 0)
          {
            float dist = length(vec2(sx, 0.0) - f);
            vec3 col = texture2D(u_tex, clamp(baseUv + sx * stepX, 0.0, 1.0)).rgb;
            float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
            vec3 ink = clamp(mix(vec3(lum), col, 1.42), 0.0, 1.0);
            float r = inv > 0.5
              ? sqrt(clamp(max(lum, max(col.r, max(col.g, col.b)) * 0.75), 0.0, 1.0)) * 0.56 * spread
              : sqrt(clamp(1.0 - lum, 0.0, 1.0)) * 0.54 * spread;
            float m = 1.0 - smoothstep(r - aa, r + aa, dist);
            colSum += ink * m;
            wSum += m;
            cov = inv > 0.5 ? max(cov, m) : 1.0 - (1.0 - cov) * (1.0 - m * 0.82);
          }
          // Cell (0, sy)
          {
            float dist = length(vec2(0.0, sy) - f);
            vec3 col = texture2D(u_tex, clamp(baseUv + sy * stepY, 0.0, 1.0)).rgb;
            float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
            vec3 ink = clamp(mix(vec3(lum), col, 1.42), 0.0, 1.0);
            float r = inv > 0.5
              ? sqrt(clamp(max(lum, max(col.r, max(col.g, col.b)) * 0.75), 0.0, 1.0)) * 0.56 * spread
              : sqrt(clamp(1.0 - lum, 0.0, 1.0)) * 0.54 * spread;
            float m = 1.0 - smoothstep(r - aa, r + aa, dist);
            colSum += ink * m;
            wSum += m;
            cov = inv > 0.5 ? max(cov, m) : 1.0 - (1.0 - cov) * (1.0 - m * 0.82);
          }
          // Cell (sx, sy)
          {
            float dist = length(vec2(sx, sy) - f);
            vec3 col = texture2D(u_tex, clamp(baseUv + sx * stepX + sy * stepY, 0.0, 1.0)).rgb;
            float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
            vec3 ink = clamp(mix(vec3(lum), col, 1.42), 0.0, 1.0);
            float r = inv > 0.5
              ? sqrt(clamp(max(lum, max(col.r, max(col.g, col.b)) * 0.75), 0.0, 1.0)) * 0.56 * spread
              : sqrt(clamp(1.0 - lum, 0.0, 1.0)) * 0.54 * spread;
            float m = 1.0 - smoothstep(r - aa, r + aa, dist);
            colSum += ink * m;
            wSum += m;
            cov = inv > 0.5 ? max(cov, m) : 1.0 - (1.0 - cov) * (1.0 - m * 0.82);
          }
          cov = clamp(cov, 0.0, 1.0);

          vec3 blendInk = wSum > 0.001 ? colSum / wSum : cInk;
          float overlap = clamp(wSum - 1.0, 0.0, 1.0);
          if (inv > 0.5) {
            vec3 bg = mix(vec3(0.045, 0.045, 0.06), cInk * 0.10, 0.35);
            vec3 dotCol = clamp(blendInk * (1.12 + 0.16 * overlap) + vec3(0.03), 0.0, 1.0);
            return mix(bg, dotCol, cov);
          }
          vec3 paper = mix(cInk * vec3(1.04, 1.02, 0.94) + vec3(0.10, 0.09, 0.05), vec3(0.97, 0.94, 0.88), 0.28);
          vec3 inkCol = blendInk * mix(0.24, 0.14, overlap);
          return mix(paper, inkCol, cov);
        }

        void main() {
          vec2 uv = v_uv;
          float maxP = u_opt1 > 2.0 ? u_opt1 : 7.5;
          float pitch = mix(3.5, maxP, u_strength);
          float adapt = clamp(u_opt2, 0.0, 1.0);
          float inv = u_opt3 < 0.0 ? 1.0 : 0.0;
          float spread = abs(u_opt3);
          if (spread < 0.1) spread = 1.0;
          mat2 rot = mat2(0.8660254, -0.5, 0.5, 0.8660254);
          mat2 invRot = mat2(0.8660254, 0.5, -0.5, 0.8660254);
          vec2 invRes = 1.0 / u_res;
          vec2 p = rot * (uv * u_res);

          vec3 orig = vec3(0.0);
          vec3 printed;
          if (adapt <= 0.01) {
            if (u_strength < 0.995) orig = texture2D(u_tex, uv).rgb;
            printed = halftoneOctave(p, pitch, invRot, invRes, inv, spread);
          } else {
            orig = texture2D(u_tex, uv).rgb;
            vec2 tFine = u_texel * 1.8;
            vec3 cR = texture2D(u_tex, clamp(uv + vec2(tFine.x, 0.0), 0.0, 1.0)).rgb;
            vec3 cD = texture2D(u_tex, clamp(uv + vec2(0.0, tFine.y), 0.0, 1.0)).rgb;
            float fineC = (length(cR - orig) + length(cD - orig)) * 1.35;

            vec2 tWide = u_texel * max(2.4, pitch * 0.42);
            vec3 w1 = texture2D(u_tex, clamp(uv + vec2( tWide.x, tWide.y), 0.0, 1.0)).rgb;
            vec3 w2 = texture2D(u_tex, clamp(uv + vec2(-tWide.x, tWide.y), 0.0, 1.0)).rgb;
            float wideC = (length(w1 - orig) + length(w2 - orig)) * 1.25;

            float contrast = max(fineC * 1.35, wideC * 0.95);
            float gain = mix(1.0, 3.2, adapt);
            float level = clamp(smoothstep(0.05, 0.55, contrast * gain) * 2.0 * adapt, 0.0, 2.0);

            float pCoarse = pitch;
            float pMid = max(2.6, pitch * 0.5);
            float pFine = max(1.85, pitch * 0.25);

            if (level <= 0.12) {
              printed = halftoneOctave(p, pCoarse, invRot, invRes, inv, spread);
            } else if (level < 0.88) {
              vec3 c0 = halftoneOctave(p, pCoarse, invRot, invRes, inv, spread);
              vec3 c1 = halftoneOctave(p, pMid, invRot, invRes, inv, spread);
              printed = mix(c0, c1, smoothstep(0.12, 0.88, level));
            } else if (level <= 1.12) {
              printed = halftoneOctave(p, pMid, invRot, invRes, inv, spread);
            } else if (level < 1.88) {
              vec3 c1 = halftoneOctave(p, pMid, invRot, invRes, inv, spread);
              vec3 c2 = halftoneOctave(p, pFine, invRot, invRes, inv, spread);
              printed = mix(c1, c2, smoothstep(1.12, 1.88, level));
            } else {
              printed = halftoneOctave(p, pFine, invRot, invRes, inv, spread);
            }
          }

          float vig = smoothstep(0.38, 0.76, length((uv - 0.5) * vec2(1.0, 1.05)));
          printed = inv > 0.5
            ? printed * (1.0 - 0.22 * vig)
            : mix(printed, vec3(0.14, 0.08, 0.05), 0.22 * vig);
          vec3 c = u_strength < 0.995 ? mix(orig, printed, u_strength) : printed;
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'sketch') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform vec2 u_texel;
        uniform vec3 u_colA;
        uniform vec3 u_colB;
        uniform float u_strength;
        varying vec2 v_uv;

        float luma(vec2 uv) {
          return dot(texture2D(u_tex, clamp(uv, 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
        }

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          vec2 t = u_texel * 1.25;
          float tl = luma(uv + vec2(-t.x, -t.y));
          float tc = luma(uv + vec2( 0.0, -t.y));
          float tr = luma(uv + vec2( t.x, -t.y));
          float ml = luma(uv + vec2(-t.x,  0.0));
          float mc = dot(orig, vec3(0.299, 0.587, 0.114));
          float mr = luma(uv + vec2( t.x,  0.0));
          float bl = luma(uv + vec2(-t.x,  t.y));
          float bc = luma(uv + vec2( 0.0,  t.y));
          float br = luma(uv + vec2( t.x,  t.y));
          float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
          float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
          float edge = clamp(length(vec2(gx, gy)) * 1.45, 0.0, 1.0);

          vec2 px = uv * u_res;
          float h1 = smoothstep(0.65, 0.95, abs(sin((px.x + px.y) * 0.72)));
          float h2 = smoothstep(0.68, 0.95, abs(sin((px.x - px.y) * 0.72)));
          float hatch = h1 * smoothstep(0.55, 0.18, mc) * 0.42 + h2 * smoothstep(0.28, 0.05, mc) * 0.36;

          vec3 paper = u_colB;
          vec3 ink = u_colA;
          vec3 wash = mix(paper, mix(vec3(mc), orig, 0.55), 0.24);
          vec3 drawn = mix(wash, ink, clamp(edge * 0.92 + hatch, 0.0, 1.0));
          float vig = smoothstep(0.40, 0.78, length((uv - 0.5) * vec2(1.0, 1.05)));
          drawn = mix(drawn, ink * 1.25, 0.20 * vig);
          vec3 c = mix(orig, drawn, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'manga') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform vec2 u_texel;
        uniform vec3 u_colA;
        uniform vec3 u_colB;
        uniform float u_opt1;
        uniform float u_opt2;
        uniform float u_strength;
        varying vec2 v_uv;

        float luma(vec2 uv) {
          return dot(texture2D(u_tex, clamp(uv, 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
        }

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          vec2 t = u_texel;
          float tl = luma(uv + vec2(-t.x, -t.y));
          float tc = luma(uv + vec2( 0.0, -t.y));
          float tr = luma(uv + vec2( t.x, -t.y));
          float ml = luma(uv + vec2(-t.x,  0.0));
          float mc = dot(orig, vec3(0.299, 0.587, 0.114));
          float mr = luma(uv + vec2( t.x,  0.0));
          float bl = luma(uv + vec2(-t.x,  t.y));
          float bc = luma(uv + vec2( 0.0,  t.y));
          float br = luma(uv + vec2( t.x,  t.y));
          float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
          float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
          float ring = (2.0 * (tc + ml + mr + bc) + tl + tr + bl + br) / 12.0;
          float valley = ring - mc;
          float darkSide = smoothstep(-0.04, 0.02, valley);
          float sobelEdge = smoothstep(0.16, 0.40, length(vec2(gx, gy)) * 1.35) * darkSide;
          float strokeEdge = smoothstep(0.07, 0.20, valley);
          float edge = max(sobelEdge, strokeEdge);

          float avgL = (tl + tc + tr + ml + mc * 2.0 + mr + bl + bc + br) * 0.1;
          float lit = pow(max(avgL, 0.0), 0.60);
          float wCut = u_opt1 > 0.1 ? u_opt1 : 0.43;

          vec2 px = uv * u_res;
          if (u_opt2 > 0.5) {
            // Diffuse pigment separately from the sharp G-pen edge mask.
            vec2 r = t * 2.0;
            vec3 bleed = (texture2D(u_tex, uv + r).rgb + texture2D(u_tex, uv - r).rgb
                        + texture2D(u_tex, uv + vec2(r.x, -r.y)).rgb
                        + texture2D(u_tex, uv - vec2(r.x, -r.y)).rgb) * 0.25;
            vec3 pigment = mix(orig, bleed, 0.42 * (1.0 - edge));
            float light = smoothstep(0.18, 0.96, avgL);
            float density = 0.84 - 0.32 * light;
            density += 0.12 * smoothstep(0.02, 0.16, abs(valley));
            vec3 wash = u_colB * mix(vec3(1.0), pigment, clamp(density, 0.0, 1.0));
            float coverage = smoothstep(wCut - 0.24, wCut + 0.04, lit);
            vec3 painted = mix(u_colA, wash, coverage * (1.0 - edge));
            gl_FragColor = vec4(mix(orig, painted, u_strength), 1.0);
            return;
          }

          mat2 rot45 = mat2(0.70710678, -0.70710678, 0.70710678, 0.70710678);
          vec2 sp = (rot45 * px) / 4.5;
          float d = length(fract(sp) - 0.5);

          float shade = 1.0;
          float lightBand = smoothstep(wCut + 0.02, wCut - 0.025, lit);
          float lightDot = 1.0 - smoothstep(0.16, 0.24, d);
          shade = mix(shade, mix(0.84, 0.62, lightDot), lightBand);

          float dCut = wCut - 0.085;
          float darkBand = smoothstep(dCut + 0.02, dCut - 0.025, lit);
          float darkDot = 1.0 - smoothstep(0.26, 0.34, d);
          shade = mix(shade, mix(0.44, 0.18, darkDot), darkBand);

          float bCut = wCut - 0.175;
          float blackBand = smoothstep(bCut + 0.02, bCut - 0.025, lit);
          shade = mix(shade, 0.0, blackBand);

          shade = mix(shade, 0.0, edge);

          vec3 manga = mix(u_colA, u_colB, shade);
          vec3 base = mix(orig, vec3(mc), smoothstep(0.0, 0.35, u_strength));
          vec3 c = mix(base, manga, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'superhot') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform sampler2D u_bloom;
        uniform vec2 u_res;
        uniform vec2 u_texel;
        uniform vec3 u_colA;
        uniform vec3 u_colB;
        uniform float u_opt2;
        uniform float u_opt3;
        uniform float u_strength;
        varying vec2 v_uv;

        float matchScore(vec3 col) {
          float maxC = max(col.r, max(col.g, col.b));
          float minC = min(col.r, min(col.g, col.b));
          float span = max(maxC - minC, 0.001);
          float sat = (maxC - minC) / max(maxC, 0.001);
          if (u_opt2 > 0.5) {
            vec3 cNorm = normalize(col - vec3((col.r + col.g + col.b) * 0.33333333) + vec3(0.0001));
            float align = dot(cNorm, u_colB);
            return smoothstep(0.68, 0.90, align) * smoothstep(0.32, 0.56, sat) * smoothstep(0.06, 0.16, maxC);
          }
          float redDom = (col.r - max(col.g, col.b)) / max(col.r, 0.001);
          float orangeHue = max(0.0, col.g - col.b) / span;
          float notOrange = 1.0 - smoothstep(0.16, 0.28, orangeHue);
          return smoothstep(0.56, 0.72, redDom) * smoothstep(0.45, 0.65, sat) * notOrange * smoothstep(0.06, 0.14, col.r);
        }

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          float lum = dot(orig, vec3(0.2126, 0.7152, 0.0722));

          float lift = pow(max(lum, 0.0), 0.55);
          float worldShade = mix(0.66, 0.99, lift);
          float deepBlack = smoothstep(0.02, 0.13, lum);
          worldShade = mix(0.05, worldShade, deepBlack);
          vec3 world = vec3(worldShade * 0.96, worldShade * 0.985, worldShade);

          vec2 t = u_texel * 1.4;
          float lC = dot(orig, vec3(0.299, 0.587, 0.114));
          float lR = dot(texture2D(u_tex, clamp(uv + vec2(t.x, 0.0), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
          float lD = dot(texture2D(u_tex, clamp(uv + vec2(0.0, t.y), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
          float edge = clamp(length(vec2(lR - lC, lD - lC)) * 1.55, 0.0, 1.0);
          world = mix(world, world * 0.80, edge * 0.45 * deepBlack);

          float mMask = matchScore(orig);
          float glow = u_opt3 > 0.005
            ? clamp(texture2D(u_bloom, vec2(uv.x, 1.0 - uv.y)).r * 1.15, 0.0, 1.0) * u_opt3
            : 0.0;

          float chMax = max(orig.r, max(orig.g, orig.b));
          float rLift = pow(clamp(chMax, 0.0, 1.0), 0.55);
          vec3 hiDark = u_colA * 0.72;
          vec3 hiMid  = clamp(u_colA * 1.12, 0.0, 1.0);
          vec3 hiHot  = mix(u_colA, vec3(1.0, 0.94, 0.78), 0.45);
          vec3 hiCol = rLift < 0.65
            ? mix(hiDark, hiMid, smoothstep(0.18, 0.65, rLift))
            : mix(hiMid, hiHot, smoothstep(0.65, 0.98, rLift));

          vec3 styled = mix(world, hiCol, mMask);
          styled = mix(styled, mix(u_colA, vec3(1.0), 0.14), clamp(glow * (1.0 - mMask) * 0.42, 0.0, 0.75));
          styled += u_colA * (mMask * 0.28 + glow * 0.26) * u_opt3;

          float vig = smoothstep(0.44, 0.84, length((uv - 0.5) * vec2(1.0, 1.08)));
          styled = mix(styled, vec3(0.58, 0.64, 0.68), 0.30 * vig * (1.0 - mMask * 0.7));

          vec3 c = mix(orig, styled, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'oil') {
      if (oilFloatSupported) {
        return `
          precision mediump float;
          uniform sampler2D u_tex;
          uniform sampler2D u_aux;
          uniform vec2 u_res;
          uniform vec2 u_texel;
          uniform float u_strength;
          varying vec2 v_uv;

          void main() {
            vec2 uv = v_uv;
            vec2 stepUv = u_texel * mix(1.0, 1.8, u_strength);
            vec2 oUv = vec2(uv.x, 1.0 - uv.y);
            float lx = clamp(oUv.x - stepUv.x, 0.0, 1.0);
            float rx = clamp(oUv.x + stepUv.x, 0.0, 1.0);
            float y0 = clamp(oUv.y + 2.0 * stepUv.y, 0.0, 1.0);
            float y1 = clamp(oUv.y + stepUv.y, 0.0, 1.0);
            float y2 = oUv.y;
            float y3 = clamp(oUv.y - stepUv.y, 0.0, 1.0);
            float y4 = clamp(oUv.y - 2.0 * stepUv.y, 0.0, 1.0);

            vec4 l0 = texture2D(u_aux, vec2(lx, y0));
            vec4 l1 = texture2D(u_aux, vec2(lx, y1));
            vec4 l2 = texture2D(u_aux, vec2(lx, y2));
            vec4 l3 = texture2D(u_aux, vec2(lx, y3));
            vec4 l4 = texture2D(u_aux, vec2(lx, y4));

            vec4 r0 = texture2D(u_aux, vec2(rx, y0));
            vec4 r1 = texture2D(u_aux, vec2(rx, y1));
            vec4 r2 = texture2D(u_aux, vec2(rx, y2));
            vec4 r3 = texture2D(u_aux, vec2(rx, y3));
            vec4 r4 = texture2D(u_aux, vec2(rx, y4));

            vec4 q0 = (l0 + l1 + l2) * 0.33333333;
            vec4 q1 = (r0 + r1 + r2) * 0.33333333;
            vec4 q2 = (l2 + l3 + l4) * 0.33333333;
            vec4 q3 = (r2 + r3 + r4) * 0.33333333;

            float v0 = abs(q0.a - dot(q0.rgb, q0.rgb));
            float v1 = abs(q1.a - dot(q1.rgb, q1.rgb));
            float v2 = abs(q2.a - dot(q2.rgb, q2.rgb));
            float v3 = abs(q3.a - dot(q3.rgb, q3.rgb));

            vec3 best = q0.rgb; float minV = v0;
            if (v1 < minV) { minV = v1; best = q1.rgb; }
            if (v2 < minV) { minV = v2; best = q2.rgb; }
            if (v3 < minV) { best = q3.rgb; }

            float lum = dot(best, vec3(0.2126, 0.7152, 0.0722));
            best = clamp(mix(vec3(lum), best, 1.28), 0.0, 1.0);
            vec2 px = uv * u_res;
            float weave = (sin(px.x * 1.57) * 0.5 + sin(px.y * 1.57) * 0.5) * 0.024;
            best = clamp(best + vec3(weave), 0.0, 1.0);
            float vig = smoothstep(0.36, 0.76, length((uv - 0.5) * vec2(1.0, 1.05)));
            best = mix(best, vec3(0.08, 0.05, 0.025), 0.26 * vig);
            vec3 c = u_strength < 0.995 ? mix(texture2D(u_tex, uv).rgb, best, u_strength) : best;
            gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
          }
        `;
      }
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform vec2 u_texel;
        uniform float u_strength;
        varying vec2 v_uv;

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          vec2 stepUv = u_texel * mix(1.0, 1.8, u_strength);
          float o2 = dot(orig, orig);

          vec3 m0 = orig, m1 = orig, m2 = orig, m3 = orig;
          float s0 = o2, s1 = o2, s2 = o2, s3 = o2;

          for (int y = -2; y <= 2; y++) {
            for (int x = -2; x <= 2; x++) {
              if (x == 0 && y == 0) continue;
              vec3 c = texture2D(u_tex, clamp(uv + vec2(float(x), float(y)) * stepUv, 0.0, 1.0)).rgb;
              float c2 = dot(c, c);
              if (x <= 0 && y <= 0) { m0 += c; s0 += c2; }
              if (x >= 0 && y <= 0) { m1 += c; s1 += c2; }
              if (x <= 0 && y >= 0) { m2 += c; s2 += c2; }
              if (x >= 0 && y >= 0) { m3 += c; s3 += c2; }
            }
          }

          float invN = 0.11111111;
          m0 *= invN; float v0 = abs(s0 * invN - dot(m0, m0));
          m1 *= invN; float v1 = abs(s1 * invN - dot(m1, m1));
          m2 *= invN; float v2 = abs(s2 * invN - dot(m2, m2));
          m3 *= invN; float v3 = abs(s3 * invN - dot(m3, m3));

          vec3 best = m0; float minV = v0;
          if (v1 < minV) { minV = v1; best = m1; }
          if (v2 < minV) { minV = v2; best = m2; }
          if (v3 < minV) { best = m3; }

          float lum = dot(best, vec3(0.2126, 0.7152, 0.0722));
          best = clamp(mix(vec3(lum), best, 1.28), 0.0, 1.0);
          vec2 px = uv * u_res;
          float weave = (sin(px.x * 1.57) * 0.5 + sin(px.y * 1.57) * 0.5) * 0.024;
          best = clamp(best + vec3(weave), 0.0, 1.0);
          float vig = smoothstep(0.36, 0.76, length((uv - 0.5) * vec2(1.0, 1.05)));
          best = mix(best, vec3(0.08, 0.05, 0.025), 0.26 * vig);
          vec3 c = mix(orig, best, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'duotone') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform vec3 u_colA;
        uniform vec3 u_colB;
        uniform float u_strength;
        varying vec2 v_uv;

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          vec2 off = vec2(2.0, -1.0) / u_res * u_strength;
          float lDark = dot(texture2D(u_tex, clamp(uv - off, 0.0, 1.0)).rgb, vec3(0.26, 0.62, 0.12));
          float lLite = dot(texture2D(u_tex, clamp(uv + off, 0.0, 1.0)).rgb, vec3(0.26, 0.62, 0.12));
          float lum = clamp(lDark * 0.5 + lLite * 0.5, 0.0, 1.0);

          vec3 indigo = u_colA;
          vec3 coral  = u_colB;
          vec3 paper  = vec3(1.000, 0.953, 0.875);
          vec3 riso = lum < 0.55
            ? mix(indigo, coral, smoothstep(0.05, 0.55, lum))
            : mix(coral, paper, smoothstep(0.55, 0.96, lum));
          float n = hash12(floor(uv * u_res)) - 0.5;
          riso = clamp(riso + vec3(n * 0.08), 0.0, 1.0);
          float vig = smoothstep(0.38, 0.76, length((uv - 0.5) * vec2(1.0, 1.05)));
          riso = mix(riso, indigo, 0.24 * vig);
          vec3 c = mix(orig, riso, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'thermal') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform float u_strength;
        varying vec2 v_uv;

        vec3 ironbow(float x) {
          vec3 c0 = vec3(0.04, 0.02, 0.22);
          vec3 c1 = vec3(0.42, 0.05, 0.58);
          vec3 c2 = vec3(0.90, 0.18, 0.26);
          vec3 c3 = vec3(1.00, 0.70, 0.08);
          vec3 c4 = vec3(1.00, 0.98, 0.86);
          if (x < 0.25) return mix(c0, c1, x * 4.0);
          if (x < 0.50) return mix(c1, c2, (x - 0.25) * 4.0);
          if (x < 0.78) return mix(c2, c3, (x - 0.50) / 0.28);
          return mix(c3, c4, (x - 0.78) / 0.22);
        }

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          float lum = clamp(dot(orig, vec3(0.25, 0.65, 0.10)), 0.0, 1.0);
          vec3 heat = ironbow(lum);
          vec2 px = uv * u_res;
          heat *= 1.0 - 0.12 * step(2.0, mod(px.y, 3.0));
          float vig = smoothstep(0.34, 0.74, length((uv - 0.5) * vec2(1.0, 1.05)));
          heat = mix(heat, vec3(0.03, 0.01, 0.10), 0.40 * vig);
          vec3 c = mix(orig, heat, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'lsd') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform float u_opt1;
        uniform float u_opt2;
        uniform float u_opt3;
        uniform float u_time;
        uniform float u_strength;
        varying vec2 v_uv;

        vec3 hueRotate(vec3 col, float angle) {
          const vec3 k = vec3(0.57735);
          float c = cos(angle);
          return col * c + cross(k, col) * sin(angle) + k * dot(k, col) * (1.0 - c);
        }

        void main() {
          vec2 uv = v_uv;
          float warpAmt = clamp(u_opt1, 0.0, 1.0) * u_strength;
          float hueAmt = clamp(u_opt2, 0.0, 1.0) * u_strength;
          float t = u_time * max(0.0, u_opt3);

          vec2 centered = (uv - 0.5) * vec2(u_res.x / max(1.0, u_res.y), 1.0);
          float r2 = dot(centered, centered);
          float invR = inversesqrt(max(r2, 1e-6));
          float r = r2 * invR;
          vec2 dir = centered * invR;

          vec2 p1 = centered.yx * vec2(7.5, 7.2) + vec2(t * 1.15, -t * 1.05);
          vec2 w1 = sin(p1 + vec2(0.0, 1.5708));
          vec2 w2 = sin(centered.yx * vec2(16.0, 15.0) + centered * vec2(9.0, -9.5) + vec2(-t * 1.7, t * 1.6) + w1 * 0.65 + vec2(0.0, 1.5708)) * 0.35;
          float petal = dir.x * dir.y * 2.0;
          float breatheWave = sin(r * 11.0 - t * 1.6 + petal * 1.2);
          vec2 flow = (w1 + w2) * 0.0115 + dir * (breatheWave * 0.0055);
          vec2 wUv = uv + flow * warpAmt;

          vec2 disp = (vec2(-flow.y, flow.x) * 0.85 + (uv - 0.5) * 0.012) * (0.35 + 0.85 * hueAmt) * u_strength;
          vec3 sR = texture2D(u_tex, wUv + disp).rgb;
          vec3 sG = texture2D(u_tex, wUv).rgb;
          vec3 sB = texture2D(u_tex, wUv - disp).rgb;
          vec3 col = vec3(sR.r, sG.g, sB.b);
          col = mix(col, max(col, (sR + sB) * 0.48), 0.24 * u_strength);

          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          vec3 shifted = col;
          if (hueAmt > 0.005) {
            float wavePhase = breatheWave * 0.55 + (w1.x + w1.y) * 0.32;
            float hueAngle = (t * 0.85 + wavePhase * 1.35 + lum * 1.6) * hueAmt * 1.75;
            shifted = hueRotate(col, hueAngle);
            shifted = clamp(mix(vec3(lum), shifted, 1.0 + 0.65 * hueAmt), 0.0, 1.0);

            float edge = min(dot(abs(sR - sG) + abs(sB - sG), vec3(1.12)), 1.0);
            float pPhase = t * 1.8 + r * 14.0 + petal * 2.5;
            float pc = cos(pPhase), ps = sin(pPhase);
            vec3 prism = 0.5 + 0.5 * vec3(pc, -0.5 * pc - 0.8660254 * ps, -0.5 * pc + 0.8660254 * ps);
            shifted = clamp(shifted + prism * edge * (0.30 * hueAmt), 0.0, 1.0);
          }

          float vig = smoothstep(0.20, 0.85, r2);
          shifted *= 1.0 - vig * 0.20 * u_strength;

          vec3 outCol = u_strength < 0.995
            ? mix(texture2D(u_tex, uv).rgb, shifted, u_strength)
            : shifted;
          gl_FragColor = vec4(clamp(outCol, 0.0, 1.0), 1.0);
        }
      `;
    }
    const hasWarp = id === 'neonpink';
    const hasChroma = id === 'vhs' || id === 'cyber' || id === 'neonpink';
    const hasSharpen = id === 'crisp' || id === 'cel' || id === 'custom';
    const hasPoster = id === 'cel' || id === 'gameboy';
    const hasSat = id === 'oled' || id === 'matte' || id === 'vivid' || id === 'bloom' || id === 'cel' || id === 'neonpink' || id === 'custom';
    const satBeforeMat = id === 'vivid' || id === 'neonpink' || id === 'custom';
    const satAfterBloom = id === 'bloom';
    const hasBloom = id === 'vivid' || id === 'bloom' || id === 'golden' || id === 'film' || id === 'noir' || id === 'crt' || id === 'cyber' || id === 'neonpink' || id === 'custom';
    const hasWideBloom = id === 'neonpink';
    const hasGrain = id === 'paper' || id === 'film' || id === 'noir' || id === 'vhs' || id === 'custom';
    const hasMat = id !== 'bloom' && id !== 'cel';
    const isCustom = id === 'custom';
    const fx = FX_SNIPPET[id] || '';

    return `
      precision mediump float;
      uniform sampler2D u_tex;
      ${hasBloom ? 'uniform sampler2D u_bloom;' : ''}
      uniform vec2 u_res;
      ${hasSharpen ? 'uniform vec2 u_texel;' : ''}
      ${hasMat ? 'uniform mat3 u_mat; uniform vec3 u_off;' : ''}
      ${hasSat ? 'uniform float u_sat;' : ''}
      ${hasSharpen ? 'uniform float u_sharpen;' : ''}
      ${hasPoster ? 'uniform float u_poster;' : ''}
      ${hasChroma ? 'uniform float u_chroma;' : ''}
      ${hasWarp ? 'uniform float u_warp;' : ''}
      ${isCustom ? 'uniform float u_opt1; uniform float u_opt2; uniform float u_opt3;' : ''}
      uniform float u_strength;
      varying vec2 v_uv;

      ${hasSat ? 'vec3 applySat(vec3 c, float s) { float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return mix(vec3(l), c, s); }' : ''}
      ${hasBloom ? 'vec3 screenBlend(vec3 a, vec3 b) { return 1.0 - (1.0 - a) * (1.0 - b); }' : ''}
      ${hasGrain ? `
      vec3 overlayBlend(vec3 base, float n, float alpha) {
        vec3 ov = mix(2.0 * base * n, 1.0 - 2.0 * (1.0 - base) * (1.0 - n), step(0.5, base));
        return mix(base, ov, alpha);
      }
      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }` : ''}

      void main() {
        vec2 uv = v_uv;
        ${hasWarp ? `
        vec2 wp = uv * 2.0 - 1.0;
        uv = clamp(uv + wp * dot(wp, wp) * 0.25 * (u_warp / u_res), 0.0, 1.0);` : ''}

        ${hasChroma ? `
        float dx = u_chroma / u_res.x;
        vec3 c = vec3(
          texture2D(u_tex, vec2(clamp(uv.x - dx, 0.0, 1.0), uv.y)).r,
          texture2D(u_tex, uv).g,
          texture2D(u_tex, vec2(clamp(uv.x + dx, 0.0, 1.0), uv.y)).b
        );` : 'vec3 c = texture2D(u_tex, uv).rgb;'}

        ${hasSharpen ? (isCustom ? `
        if (u_sharpen > 0.001) {
          vec3 sn = texture2D(u_tex, uv + vec2(0.0, -u_texel.y)).rgb;
          vec3 ss = texture2D(u_tex, uv + vec2(0.0,  u_texel.y)).rgb;
          vec3 se = texture2D(u_tex, uv + vec2( u_texel.x, 0.0)).rgb;
          vec3 sw = texture2D(u_tex, uv + vec2(-u_texel.x, 0.0)).rgb;
          c = clamp(c * (1.0 + 4.0 * u_sharpen) - (sn + ss + se + sw) * u_sharpen, 0.0, 1.0);
        }` : `
        vec3 sn = texture2D(u_tex, uv + vec2(0.0, -u_texel.y)).rgb;
        vec3 ss = texture2D(u_tex, uv + vec2(0.0,  u_texel.y)).rgb;
        vec3 se = texture2D(u_tex, uv + vec2( u_texel.x, 0.0)).rgb;
        vec3 sw = texture2D(u_tex, uv + vec2(-u_texel.x, 0.0)).rgb;
        c = clamp(c * (1.0 + 4.0 * u_sharpen) - (sn + ss + se + sw) * u_sharpen, 0.0, 1.0);`) : ''}

        ${hasSat && satBeforeMat ? 'c = clamp(applySat(c, u_sat), 0.0, 1.0);' : ''}
        ${hasMat ? 'c = clamp(c * u_mat + u_off, 0.0, 1.0);' : ''}
        ${hasPoster ? 'c = mix(c, floor(c * u_poster + 0.5) / u_poster, u_strength);' : ''}
        ${hasSat && !satBeforeMat && !satAfterBloom ? 'c = clamp(applySat(c, u_sat), 0.0, 1.0);' : ''}

        ${hasBloom ? (isCustom ? `
        if (u_opt3 > 0.5) {
          vec3 bl = texture2D(u_bloom, vec2(uv.x, 1.0 - uv.y)).rgb;
          c = screenBlend(c, bl);
        }` : `
        vec3 bl = texture2D(u_bloom, vec2(uv.x, 1.0 - uv.y)).rgb;
        c = screenBlend(c, bl);
        ${hasWideBloom ? 'c = screenBlend(c, bl * 0.55);' : ''}`) : ''}
        ${hasSat && satAfterBloom ? 'c = clamp(applySat(c, u_sat), 0.0, 1.0);' : ''}

        ${fx}

        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }
    `;
  }

  // ---- WebGL state ----
  let gl = null;
  let glOk = false;
  let quadBuf = null;
  let videoTex = null;
  let texAllocW = 0, texAllocH = 0;
  let prevVideoTex = null;
  let prevTexAllocW = 0, prevTexAllocH = 0;
  let hasPrevFrame = false;
  let progExtract = null, progBlur = null, progMotion = null;
  let locExtract = null, locBlur = null, locMotion = null;
  let progSuperhotMask = null, locSuperhotMask = null;
  let progOilH = null, locOilH = null;
  let oilFbo = null, oilTex = null, oilW = 0, oilH = 0, oilFloatSupported = null;
  let progCensorBlock = null, locCensorBlock = null;
  let censorFbo = null, censorTex = null, censorW = 0, censorH = 0;
  const mainProgs = new Map(); // shaderId -> { prog, loc }
  let fboA = null, texA = null, fboB = null, texB = null;
  let bloomW = 0, bloomH = 0;
  let motionFbo0 = null, motionTex0 = null, motionFbo1 = null, motionTex1 = null;
  let motionFboTmp = null, motionTexTmp = null, motionFboOut = null, motionTexOut = null;
  let motionW = 0, motionH = 0, motionPing = 0, lastMotionTime = 0;
  let curParams = getParams('off', 1);
  let hasFrame = false;
  let lastPresentedFrames = -1;
  let vfcHandle = 0;
  let rafHandle = 0;
  let animRafHandle = 0;
  let lastUploadAt = 0;
  let lastDrawAt = 0;
  let videoW = 0, videoH = 0;
  let winW = 1, winH = 1;
  let paramsRev = 1;
  let lastMainProg = null, lastMainRev = -1, lastMainResW = 0, lastMainResH = 0, lastMainVidW = 0, lastMainVidH = 0;
  let lastExtractRev = -1;

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Shader compile: ' + log);
    }
    return sh;
  }

  function link(vsSrc, fsSrc) {
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error('Program link: ' + log);
    }
    return prog;
  }

  function getMainProg(id) {
    let entry = mainProgs.get(id);
    if (entry) return entry;
    const prog = link(VERT_SRC, buildMainFrag(id));
    const names = [
      'u_tex', 'u_bloom', 'u_motion', 'u_aux', 'u_auxGrid', 'u_res', 'u_texel', 'u_mat', 'u_off', 'u_sat',
      'u_sharpen', 'u_poster', 'u_chroma', 'u_warp', 'u_colA', 'u_colB',
      'u_opt1', 'u_opt2', 'u_opt3', 'u_time', 'u_strength',
    ];
    const loc = Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(prog, n)]));
    entry = { prog, loc };
    mainProgs.set(id, entry);
    return entry;
  }

  function makeTex() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  function ensureBloomBuffers(cw, ch) {
    // 1/8-res bloom capped to 480px on the long side -> crisp 4K glow with low fill cost
    let bw = Math.max(2, Math.round(cw * 0.125));
    let bh = Math.max(2, Math.round(ch * 0.125));
    const maxDim = 480;
    if (bw > maxDim || bh > maxDim) {
      const s = maxDim / Math.max(bw, bh);
      bw = Math.max(2, Math.round(bw * s));
      bh = Math.max(2, Math.round(bh * s));
    }
    if (bw === bloomW && bh === bloomH && fboA && fboB) return;
    bloomW = bw;
    bloomH = bh;
    if (!texA) texA = makeTex();
    if (!texB) texB = makeTex();
    if (!fboA) fboA = gl.createFramebuffer();
    if (!fboB) fboB = gl.createFramebuffer();

    gl.bindTexture(gl.TEXTURE_2D, texA);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, bw, bh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texA, 0);

    gl.bindTexture(gl.TEXTURE_2D, texB);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, bw, bh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texB, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function ensureSuperhotMaskProg() {
    if (progSuperhotMask) return;
    progSuperhotMask = link(VERT_SRC, SUPERHOT_MASK_FRAG);
    locSuperhotMask = {
      u_tex: gl.getUniformLocation(progSuperhotMask, 'u_tex'),
      u_colB: gl.getUniformLocation(progSuperhotMask, 'u_colB'),
      u_opt2: gl.getUniformLocation(progSuperhotMask, 'u_opt2'),
    };
  }

  function ensureOilBuffers(cw, ch) {
    if (oilFloatSupported === false) return false;
    if (oilW === cw && oilH === ch && oilFbo && oilTex && oilFloatSupported === true) return true;
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    let internalFmt, type;
    if (isWebGL2) {
      if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
        oilFloatSupported = false;
        return false;
      }
      internalFmt = gl.RGBA16F;
      type = gl.HALF_FLOAT;
    } else {
      const extHf = gl.getExtension('OES_texture_half_float');
      const extLin = gl.getExtension('OES_texture_half_float_linear');
      const extCb = gl.getExtension('EXT_color_buffer_half_float');
      if (!extHf || !extLin || !extCb) {
        oilFloatSupported = false;
        return false;
      }
      internalFmt = gl.RGBA;
      type = extHf.HALF_FLOAT_OES;
    }
    if (!oilTex) oilTex = makeTex();
    if (!oilFbo) oilFbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, oilTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, cw, ch, 0, gl.RGBA, type, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, oilFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, oilTex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      gl.deleteFramebuffer(oilFbo); oilFbo = null;
      gl.deleteTexture(oilTex); oilTex = null;
      oilFloatSupported = false;
      return false;
    }
    if (!progOilH) {
      progOilH = link(VERT_SRC, OIL_H_FRAG);
      locOilH = {
        u_tex: gl.getUniformLocation(progOilH, 'u_tex'),
        u_stepX: gl.getUniformLocation(progOilH, 'u_stepX'),
      };
    }
    oilW = cw;
    oilH = ch;
    oilFloatSupported = true;
    return true;
  }

  function ensureCensorBuffers(gw, gh) {
    if (!progCensorBlock) {
      progCensorBlock = link(VERT_SRC, CENSOR_BLOCK_FRAG);
      locCensorBlock = {
        u_tex: gl.getUniformLocation(progCensorBlock, 'u_tex'),
        u_step: gl.getUniformLocation(progCensorBlock, 'u_step'),
        u_opt2: gl.getUniformLocation(progCensorBlock, 'u_opt2'),
      };
    }
    if (gw === censorW && gh === censorH && censorFbo && censorTex) return;
    censorW = gw;
    censorH = gh;
    if (!censorTex) {
      censorTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, censorTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, censorTex);
    }
    if (!censorFbo) censorFbo = gl.createFramebuffer();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gw, gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, censorFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, censorTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function clearFbo(fbo, w, h) {
    if (!gl || !fbo) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  function resetMotionState() {
    hasPrevFrame = false;
    lastMotionTime = 0;
    motionPing = 0;
    if (glOk && motionW > 0 && motionH > 0) {
      clearFbo(motionFbo0, motionW, motionH);
      clearFbo(motionFbo1, motionW, motionH);
      clearFbo(motionFboTmp, motionW, motionH);
      clearFbo(motionFboOut, motionW, motionH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  function ensureMotionBuffers(cw, ch) {
    let mw = Math.max(2, Math.round(cw * 0.125));
    let mh = Math.max(2, Math.round(ch * 0.125));
    const maxDim = 480;
    if (mw > maxDim || mh > maxDim) {
      const s = maxDim / Math.max(mw, mh);
      mw = Math.max(2, Math.round(mw * s));
      mh = Math.max(2, Math.round(mh * s));
    }
    if (!progMotion) {
      progMotion = link(VERT_SRC, MOTION_DETECT_FRAG);
      locMotion = {
        u_tex: gl.getUniformLocation(progMotion, 'u_tex'),
        u_prevTex: gl.getUniformLocation(progMotion, 'u_prevTex'),
        u_prevMask: gl.getUniformLocation(progMotion, 'u_prevMask'),
        u_step: gl.getUniformLocation(progMotion, 'u_step'),
        u_decay: gl.getUniformLocation(progMotion, 'u_decay'),
      };
    }
    if (mw === motionW && mh === motionH && motionFbo0 && motionFbo1 && motionFboTmp && motionFboOut) return;
    motionW = mw;
    motionH = mh;
    if (!motionTex0) motionTex0 = makeTex();
    if (!motionTex1) motionTex1 = makeTex();
    if (!motionTexTmp) motionTexTmp = makeTex();
    if (!motionTexOut) motionTexOut = makeTex();
    if (!motionFbo0) motionFbo0 = gl.createFramebuffer();
    if (!motionFbo1) motionFbo1 = gl.createFramebuffer();
    if (!motionFboTmp) motionFboTmp = gl.createFramebuffer();
    if (!motionFboOut) motionFboOut = gl.createFramebuffer();

    const pairs = [
      [motionFbo0, motionTex0],
      [motionFbo1, motionTex1],
      [motionFboTmp, motionTexTmp],
      [motionFboOut, motionTexOut],
    ];
    for (const [fbo, tex] of pairs) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, mw, mh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.viewport(0, 0, mw, mh);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function ensureSuperhotMaskProg() {
    if (progSuperhotMask) return;
    progSuperhotMask = link(VERT_SRC, SUPERHOT_MASK_FRAG);
    locSuperhotMask = {
      u_tex: gl.getUniformLocation(progSuperhotMask, 'u_tex'),
      u_colB: gl.getUniformLocation(progSuperhotMask, 'u_colB'),
      u_opt2: gl.getUniformLocation(progSuperhotMask, 'u_opt2'),
    };
  }

  function ensureOilBuffers(cw, ch) {
    if (oilFloatSupported === false) return false;
    if (oilW === cw && oilH === ch && oilFbo && oilTex && oilFloatSupported === true) return true;
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    let internalFmt, type;
    if (isWebGL2) {
      if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
        oilFloatSupported = false;
        return false;
      }
      internalFmt = gl.RGBA16F;
      type = gl.HALF_FLOAT;
    } else {
      const extHf = gl.getExtension('OES_texture_half_float');
      const extLin = gl.getExtension('OES_texture_half_float_linear');
      const extCb = gl.getExtension('EXT_color_buffer_half_float');
      if (!extHf || !extLin || !extCb) {
        oilFloatSupported = false;
        return false;
      }
      internalFmt = gl.RGBA;
      type = extHf.HALF_FLOAT_OES;
    }
    if (!oilTex) oilTex = makeTex();
    if (!oilFbo) oilFbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, oilTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, cw, ch, 0, gl.RGBA, type, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, oilFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, oilTex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      gl.deleteFramebuffer(oilFbo); oilFbo = null;
      gl.deleteTexture(oilTex); oilTex = null;
      oilFloatSupported = false;
      return false;
    }
    if (!progOilH) {
      progOilH = link(VERT_SRC, OIL_H_FRAG);
      locOilH = {
        u_tex: gl.getUniformLocation(progOilH, 'u_tex'),
        u_stepX: gl.getUniformLocation(progOilH, 'u_stepX'),
      };
    }
    oilW = cw;
    oilH = ch;
    oilFloatSupported = true;
    return true;
  }

  function ensureCensorBuffers(gw, gh) {
    if (!progCensorBlock) {
      progCensorBlock = link(VERT_SRC, CENSOR_BLOCK_FRAG);
      locCensorBlock = {
        u_tex: gl.getUniformLocation(progCensorBlock, 'u_tex'),
        u_step: gl.getUniformLocation(progCensorBlock, 'u_step'),
        u_opt2: gl.getUniformLocation(progCensorBlock, 'u_opt2'),
      };
    }
    if (gw === censorW && gh === censorH && censorFbo && censorTex) return;
    censorW = gw;
    censorH = gh;
    if (!censorTex) {
      censorTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, censorTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, censorTex);
    }
    if (!censorFbo) censorFbo = gl.createFramebuffer();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gw, gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, censorFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, censorTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function initWebGL() {
    if (!canvas) return false;
    const opts = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      desynchronized: true,
    };
    gl = canvas.getContext('webgl2', opts) || canvas.getContext('webgl', opts);
    if (!gl) return false;
    try {
      progExtract = link(VERT_SRC, BLOOM_EXTRACT_FRAG);
      progBlur = link(VERT_SRC, BLUR_FRAG);
      getMainProg('off');
    } catch {
      gl = null;
      return false;
    }

    const u = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
    locExtract = u(progExtract, ['u_tex', 'u_mat', 'u_off', 'u_sat', 'u_satBeforeMat', 'u_bloomGain', 'u_bloomCut']);
    locBlur = u(progBlur, ['u_tex', 'u_step']);

    // Full-screen triangle (covers clip space with 3 vertices, zero diagonal seam)
    quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    videoTex = makeTex();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    glOk = true;
    return true;
  }

  // Heavy multi-tap / kernel shaders cap their internal backing resolution to 2560px (1920px @ 0.75x for Oil Paint)
  // so 4K games stay sharp while avoiding extreme multi-tap fragment shader cost; lightweight shaders run at native res.
  const HEAVY_SHADERS = new Set([
    'oil', 'halftone', 'flat', 'sketch', 'manga', 'superhot', 'lsd',
  ]);

  function resizeCanvas() {
    if (!glOk) return;
    winW = Math.max(1, window.innerWidth || 1);
    winH = Math.max(1, window.innerHeight || 1);
    const dpr = window.devicePixelRatio || 1;
    let w = Math.max(1, Math.round(winW * dpr));
    let h = Math.max(1, Math.round(winH * dpr));
    // Never shade above the captured source's own resolution
    if (videoW > 1 && videoH > 1 && (w > videoW || h > videoH)) {
      const s = Math.min(videoW / w, videoH / h);
      w = Math.max(2, Math.round(w * s));
      h = Math.max(2, Math.round(h * s));
    }
    const id = curParams.id;
    if (id === 'oil') {
      const s = Math.min(0.75, 1920 / Math.max(w, h));
      if (s < 1) { w = Math.max(2, Math.round(w * s)); h = Math.max(2, Math.round(h * s)); }
    } else if (id === 'lsd' && Math.max(w, h) > 1920) {
      const s = 1920 / Math.max(w, h);
      w = Math.max(2, Math.round(w * s));
      h = Math.max(2, Math.round(h * s));
    } else if (HEAVY_SHADERS.has(id)) {
      const maxLong = 2560;
      if (Math.max(w, h) > maxLong) {
        const s = maxLong / Math.max(w, h);
        w = Math.max(2, Math.round(w * s));
        h = Math.max(2, Math.round(h * s));
      }
    }
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function drawFrame(uploadVideo) {
    if (!glOk || document.hidden || !video || video.readyState < 2) return false;
    if (uploadVideo) {
      const vw = video.videoWidth || 0;
      const vh = video.videoHeight || 0;
      if (vw > 1 && vh > 1 && (vw !== videoW || vh !== videoH)) {
        videoW = vw;
        videoH = vh;
        resizeCanvas();
      }
    }
    const cw = canvas.width, ch = canvas.height;
    if (cw < 1 || ch < 1) {
      resizeCanvas();
      if (canvas.width < 1 || canvas.height < 1) return false;
    }
    const drawW = canvas.width, drawH = canvas.height;

    const p = curParams;
    const isMotion = p.id === 'motionpixel';

    if (uploadVideo) {
      const vw = video.videoWidth || drawW;
      const vh = video.videoHeight || drawH;
      if (isMotion && hasFrame) {
        if (!prevVideoTex) prevVideoTex = makeTex();
        const tmpTex = prevVideoTex;
        prevVideoTex = videoTex;
        videoTex = tmpTex;
        const tmpW = prevTexAllocW, tmpH = prevTexAllocH;
        prevTexAllocW = texAllocW;
        prevTexAllocH = texAllocH;
        texAllocW = tmpW;
        texAllocH = tmpH;
        hasPrevFrame = true;
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, videoTex);
      // Reuse existing GPU texture storage with texSubImage2D when dimensions match
      if (vw === texAllocW && vh === texAllocH) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        texAllocW = vw;
        texAllocH = vh;
      }
      videoW = vw;
      videoH = vh;
      hasFrame = true;
    }
    if (!hasFrame) return false;

    if (isMotion) {
      ensureMotionBuffers(drawW, drawH);
      if (uploadVideo && hasPrevFrame && prevVideoTex && videoW === prevTexAllocW && videoH === prevTexAllocH) {
        const now = performance.now();
        const dt = lastMotionTime > 0 ? Math.max(0.004, Math.min(0.1, (now - lastMotionTime) / 1000)) : 1 / 60;
        lastMotionTime = now;
        const decay = Math.pow(0.01, dt / 0.35);

        const prevMaskTex = motionPing === 0 ? motionTex0 : motionTex1;
        const nextMaskFbo = motionPing === 0 ? motionFbo1 : motionFbo0;
        const nextMaskTex = motionPing === 0 ? motionTex1 : motionTex0;

        gl.viewport(0, 0, motionW, motionH);
        gl.bindFramebuffer(gl.FRAMEBUFFER, nextMaskFbo);
        gl.useProgram(progMotion);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, videoTex);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, prevVideoTex);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, prevMaskTex);
        gl.uniform1i(locMotion.u_tex, 0);
        gl.uniform1i(locMotion.u_prevTex, 1);
        gl.uniform1i(locMotion.u_prevMask, 2);
        gl.uniform2f(locMotion.u_step, 0.5 / motionW, 0.5 / motionH);
        gl.uniform1f(locMotion.u_decay, decay);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        motionPing ^= 1;

        // Dilate/smooth motion mask into motionFboOut (2 passes preserve Y orientation)
        gl.bindFramebuffer(gl.FRAMEBUFFER, motionFboTmp);
        gl.useProgram(progBlur);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, nextMaskTex);
        gl.uniform1i(locBlur.u_tex, 0);
        gl.uniform2f(locBlur.u_step, 1.5 / motionW, 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindFramebuffer(gl.FRAMEBUFFER, motionFboOut);
        gl.bindTexture(gl.TEXTURE_2D, motionTexTmp);
        gl.uniform2f(locBlur.u_step, 0.0, 1.5 / motionH);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    const refH = 1080;
    const refW = Math.max(1, refH * (winW / Math.max(1, winH)));
    const useBloom = p.bloomRadius > 0.05 && (p.bloomGain[0] > 0.001 || p.bloomGain[1] > 0.001 || p.bloomGain[2] > 0.001);
    const useSuperhotHalo = p.id === 'superhot' && p.opt3 > 0.005;
    let useOilSep = false;
    let censorGridW = 0, censorGridH = 0;

    if (useBloom) {
      ensureBloomBuffers(drawW, drawH);
      gl.viewport(0, 0, bloomW, bloomH);

      // 1. Extract bright highlights into fboA (1/8 res)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
      gl.useProgram(progExtract);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, videoTex);
      if (lastExtractRev !== paramsRev) {
        lastExtractRev = paramsRev;
        gl.uniform1i(locExtract.u_tex, 0);
        gl.uniformMatrix3fv(locExtract.u_mat, false, p.mat);
        gl.uniform3fv(locExtract.u_off, p.off);
        gl.uniform1f(locExtract.u_sat, p.sat);
        gl.uniform1f(locExtract.u_satBeforeMat, p.satBeforeMat ? 1.0 : 0.0);
        gl.uniform3fv(locExtract.u_bloomGain, p.bloomGain);
        gl.uniform1f(locExtract.u_bloomCut, p.bloomCut);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Normalize blur step to 1080p-reference space so bloom radius stays consistent across 1080p/1440p/4K & DPI scales
      const stepScale = Math.max(0.55, p.bloomRadius * 0.42);

      // 2. Horizontal blur fboA -> fboB
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
      gl.useProgram(progBlur);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texA);
      gl.uniform1i(locBlur.u_tex, 0);
      gl.uniform2f(locBlur.u_step, stepScale / refW, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 3. Vertical blur fboB -> fboA
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
      gl.bindTexture(gl.TEXTURE_2D, texB);
      gl.uniform2f(locBlur.u_step, 0.0, stepScale / refH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else if (useSuperhotHalo) {
      ensureBloomBuffers(drawW, drawH);
      ensureSuperhotMaskProg();
      gl.viewport(0, 0, bloomW, bloomH);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
      gl.useProgram(progSuperhotMask);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, videoTex);
      gl.uniform1i(locSuperhotMask.u_tex, 0);
      gl.uniform3fv(locSuperhotMask.u_colB, p.colB);
      gl.uniform1f(locSuperhotMask.u_opt2, p.opt2);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
      gl.useProgram(progBlur);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texA);
      gl.uniform1i(locBlur.u_tex, 0);
      gl.uniform2f(locBlur.u_step, 2.2 / refW, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
      gl.bindTexture(gl.TEXTURE_2D, texB);
      gl.uniform2f(locBlur.u_step, 0.0, 2.2 / refH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else if (p.id === 'oil') {
      useOilSep = ensureOilBuffers(drawW, drawH);
      if (useOilSep) {
        const texelScale = Math.max(1, videoH / 1080);
        const stepX = (texelScale / Math.max(1, videoW)) * (1.0 + 0.8 * p.strength);
        gl.viewport(0, 0, drawW, drawH);
        gl.bindFramebuffer(gl.FRAMEBUFFER, oilFbo);
        gl.useProgram(progOilH);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, videoTex);
        gl.uniform1i(locOilH.u_tex, 0);
        gl.uniform1f(locOilH.u_stepX, stepX);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    } else if (p.id === 'censored') {
      const maxB = p.opt1 > 4.0 ? p.opt1 : 34.0;
      const blockSize = 10.0 + (maxB - 10.0) * p.strength;
      censorGridW = Math.max(1, Math.round(refW / blockSize));
      censorGridH = Math.max(1, Math.round(refH / blockSize));
      ensureCensorBuffers(censorGridW, censorGridH);
      gl.viewport(0, 0, censorGridW, censorGridH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, censorFbo);
      gl.useProgram(progCensorBlock);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, videoTex);
      gl.uniform1i(locCensorBlock.u_tex, 0);
      gl.uniform2f(locCensorBlock.u_step, 1.0 / censorGridW, 1.0 / censorGridH);
      gl.uniform1f(locCensorBlock.u_opt2, p.opt2);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 4. Final full-res composite pass using this shader's specialized branch-free program
    const { prog, loc } = getMainProg(p.id);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, drawW, drawH);
    gl.useProgram(prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, videoTex);

    if (loc.u_bloom) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, (useBloom || useSuperhotHalo) ? texA : videoTex);
    }
    if (loc.u_motion) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, motionTexOut || videoTex);
    }
    if (loc.u_aux) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, useOilSep ? oilTex : (censorGridW > 0 ? censorTex : videoTex));
    }

    const progChanged = prog !== lastMainProg;
    if (progChanged || lastMainRev !== paramsRev) {
      lastMainProg = prog;
      lastMainRev = paramsRev;
      gl.uniform1i(loc.u_tex, 0);
      if (loc.u_bloom) gl.uniform1i(loc.u_bloom, 1);
      if (loc.u_motion) gl.uniform1i(loc.u_motion, 1);
      if (loc.u_aux) gl.uniform1i(loc.u_aux, 1);
      if (loc.u_mat) gl.uniformMatrix3fv(loc.u_mat, false, p.mat);
      if (loc.u_off) gl.uniform3fv(loc.u_off, p.off);
      if (loc.u_sat) gl.uniform1f(loc.u_sat, p.sat);
      if (loc.u_sharpen) gl.uniform1f(loc.u_sharpen, p.sharpen);
      if (loc.u_poster) gl.uniform1f(loc.u_poster, p.poster);
      if (loc.u_chroma) gl.uniform1f(loc.u_chroma, p.chroma);
      if (loc.u_warp) gl.uniform1f(loc.u_warp, p.warp);
      if (loc.u_colA) gl.uniform3fv(loc.u_colA, p.colA);
      if (loc.u_colB) gl.uniform3fv(loc.u_colB, p.colB);
      if (loc.u_opt1) gl.uniform1f(loc.u_opt1, p.opt1);
      if (loc.u_opt2) gl.uniform1f(loc.u_opt2, p.opt2);
      if (loc.u_opt3) gl.uniform1f(loc.u_opt3, p.opt3);
      if (loc.u_strength) gl.uniform1f(loc.u_strength, p.strength);
    }
    if (loc.u_auxGrid && censorGridW > 0) {
      gl.uniform2f(loc.u_auxGrid, censorGridW, censorGridH);
    }
    if (progChanged || lastMainResW !== refW || lastMainResH !== refH) {
      lastMainResW = refW;
      lastMainResH = refH;
      if (loc.u_res) gl.uniform2f(loc.u_res, refW, refH);
    }
    if (progChanged || lastMainVidW !== videoW || lastMainVidH !== videoH) {
      lastMainVidW = videoW;
      lastMainVidH = videoH;
      const texelScale = Math.max(1, videoH / 1080);
      if (loc.u_texel) gl.uniform2f(loc.u_texel, texelScale / Math.max(1, videoW), texelScale / Math.max(1, videoH));
    }
    if (loc.u_time) gl.uniform1f(loc.u_time, (Date.now() % 86400000) * 0.001);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    lastDrawAt = performance.now();
    return true;
  }

  function cancelLoop() {
    if (vfcHandle && video && typeof video.cancelVideoFrameCallback === 'function') {
      try { video.cancelVideoFrameCallback(vfcHandle); } catch { /* ignore */ }
    }
    vfcHandle = 0;
    if (rafHandle) cancelAnimationFrame(rafHandle);
    rafHandle = 0;
    if (animRafHandle) cancelAnimationFrame(animRafHandle);
    animRafHandle = 0;
  }

  function syncAnimLoop(g) {
    const needAnim = !!(glOk && wantCapture && stream && curParams.id === 'lsd' && curParams.opt3 > 0.001);
    if (!needAnim) {
      if (animRafHandle) { cancelAnimationFrame(animRafHandle); animRafHandle = 0; }
      return;
    }
    if (animRafHandle) return;
    const step = () => {
      animRafHandle = 0;
      if (g !== capGen || !wantCapture || !glOk || curParams.id !== 'lsd' || curParams.opt3 <= 0.001) return;
      const capFps = Math.max(24, Math.min(60, curFps || 60));
      const now = performance.now();
      if (hasFrame && !document.hidden && now - lastDrawAt >= (1000 / capFps) - 2 && now - lastUploadAt > 14) {
        drawFrame(false);
      }
      animRafHandle = requestAnimationFrame(step);
    };
    animRafHandle = requestAnimationFrame(step);
  }

  function startLoop(g) {
    cancelLoop();
    if (!glOk) return;
    lastPresentedFrames = -1;
    if (typeof video.requestVideoFrameCallback === 'function') {
      const onFrame = (_now, meta) => {
        if (g !== capGen) return;
        vfcHandle = 0;
        const pf = meta && typeof meta.presentedFrames === 'number' ? meta.presentedFrames : -1;
        if (pf < 0 || pf !== lastPresentedFrames) {
          lastPresentedFrames = pf;
          const drew = drawFrame(true);
          if (drew) lastUploadAt = performance.now();
          if (drew && !liveSent) {
            liveSent = true;
            api.status({ state: 'live' });
          }
        }
        vfcHandle = video.requestVideoFrameCallback(onFrame);
      };
      vfcHandle = video.requestVideoFrameCallback(onFrame);
    } else {
      const tick = () => {
        if (g !== capGen) return;
        const drew = drawFrame(true);
        if (drew) lastUploadAt = performance.now();
        if (drew && !liveSent) {
          liveSent = true;
          api.status({ state: 'live' });
        }
        rafHandle = requestAnimationFrame(tick);
      };
      rafHandle = requestAnimationFrame(tick);
    }
    syncAnimLoop(g);
  }

  function stopStream() {
    capGen++;
    cancelLoop();
    liveSent = false;
    hasFrame = false;
    texAllocW = 0;
    texAllocH = 0;
    prevTexAllocW = 0;
    prevTexAllocH = 0;
    resetMotionState();
    lastPresentedFrames = -1;
    if (stream) {
      for (const t of stream.getTracks()) {
        try { t.stop(); } catch { /* ignore */ }
      }
      stream = null;
    }
    if (video) {
      video.srcObject = null;
      video.hidden = true;
    }
    if (canvas) canvas.hidden = true;
  }

  function applyShader() {
    if (glOk) {
      const prevId = curParams.id;
      curParams = getParams(curShader, Math.max(0, Math.min(1, curStrength)), curOpts);
      if (curParams.id === 'motionpixel' && prevId !== 'motionpixel') resetMotionState();
      if (curParams.id !== prevId) resizeCanvas();
      paramsRev++;
      if (hasFrame) drawFrame(false);
      syncAnimLoop(capGen);
    } else if (window.DriftSysShaders) {
      window.DriftSysShaders.apply(curShader, curStrength, 'all', curOpts);
    }
  }

  async function startCapture(fps) {
    stopStream();
    const g = ++capGen;
    const rate = Math.max(15, Math.min(240, +fps || 60));
    let st = null;
    try {
      st = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: rate, max: rate },
          cursor: 'never',
        },
        audio: false,
      });
    } catch (e) {
      if (g === capGen) api.status({ state: 'error', error: String(e && e.message || 'Capture failed') });
      return;
    }
    if (g !== capGen) {
      for (const t of st.getTracks()) { try { t.stop(); } catch { /* ignore */ } }
      return;
    }
    const track = st.getVideoTracks()[0];
    if (!track) {
      api.status({ state: 'error', error: 'No video track returned.' });
      return;
    }
    track.contentHint = 'motion';
    track.addEventListener('ended', () => {
      if (g !== capGen) return;
      stopStream();
      api.status({ state: 'ended' });
    });
    stream = st;
    video.srcObject = st;
    if (glOk) {
      video.classList.add('gl-src');
      video.hidden = false;
      canvas.hidden = false;
      resizeCanvas();
    } else {
      video.classList.remove('gl-src');
      video.hidden = false;
    }
    try { await video.play(); } catch { /* autoplay muted */ }
    if (g !== capGen) return;
    applyShader();
    if (glOk) {
      startLoop(g);
      setTimeout(() => {
        if (g === capGen && !liveSent) {
          drawFrame(true);
          liveSent = true;
          api.status({ state: 'live' });
        }
      }, 300);
    } else {
      liveSent = true;
      api.status({ state: 'live' });
    }
  }

  if (canvas) {
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      glOk = false;
      cancelLoop();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      mainProgs.clear();
      fboA = fboB = texA = texB = null;
      bloomW = bloomH = texAllocW = texAllocH = 0;
      prevVideoTex = null;
      prevTexAllocW = prevTexAllocH = 0;
      hasPrevFrame = false;
      progMotion = locMotion = null;
      progSuperhotMask = locSuperhotMask = null;
      progOilH = locOilH = null;
      oilFbo = oilTex = null;
      oilW = oilH = 0;
      oilFloatSupported = null;
      progCensorBlock = locCensorBlock = null;
      censorFbo = censorTex = null;
      censorW = censorH = 0;
      motionFbo0 = motionTex0 = motionFbo1 = motionTex1 = null;
      motionFboTmp = motionTexTmp = motionFboOut = motionTexOut = null;
      motionW = motionH = motionPing = lastMotionTime = 0;
      lastMainProg = null;
      lastMainRev = lastExtractRev = -1;
      if (initWebGL()) {
        resizeCanvas();
        paramsRev++;
        if (wantCapture && stream) startLoop(capGen);
      }
    });
  }

  initWebGL();
  resizeCanvas();
  window.addEventListener('resize', () => {
    resizeCanvas();
    if (glOk && hasFrame) drawFrame(false);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && glOk && wantCapture && stream) {
      resizeCanvas();
      drawFrame(true);
      lastUploadAt = performance.now();
    }
  });
  let dprMql = null;
  function watchDpr() {
    if (dprMql) dprMql.removeEventListener('change', onDprChange);
    dprMql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprMql.addEventListener('change', onDprChange);
  }
  function onDprChange() {
    watchDpr();
    resizeCanvas();
    if (glOk && hasFrame) drawFrame(false);
  }
  watchDpr();

  api.on((m) => {
    if (!m || typeof m !== 'object') return;
    if ('shader' in m) curShader = String(m.shader || 'off');
    if ('strength' in m) curStrength = Number.isFinite(+m.strength) ? +m.strength : 1;
    if ('opts' in m) curOpts = (m.opts && typeof m.opts === 'object') ? m.opts : {};
    const fpsChanged = 'fps' in m && +m.fps !== curFps;
    if ('fps' in m) curFps = +m.fps || 60;

    applyShader();

    if (m.cmd === 'stop') {
      wantCapture = false;
      stopStream();
      return;
    }
    if (m.cmd === 'start' || m.cmd === 'switch') {
      wantCapture = true;
      startCapture(curFps);
      return;
    }
    if (fpsChanged && wantCapture) {
      startCapture(curFps);
    }
  });
})();
