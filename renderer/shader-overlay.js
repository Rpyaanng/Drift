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

  // Per-shader uniform values for strength t (0..1)
  function getParams(id, t) {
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
      case 'gameboy':
        p.mat = mixArr(ID3, [0.22, 0.46, 0.09, 0.29, 0.60, 0.12, 0.06, 0.12, 0.04], t);
        p.off = mixArr(ZERO3, [0.04, 0.08, 0.02], t);
        p.poster = 4.0;
        break;
      case 'pixel':
        p.sat = 1 + 0.14 * t;
        break;
      case 'motionpixel':
      case 'halftone':
      case 'sketch':
      case 'oil':
      case 'duotone':
      case 'thermal':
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

  // Per-shader FX snippets (compiled directly into each shader's specialized program — zero branching)
  const FX_SNIPPET = {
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
          float blockSize = mix(2.0, 6.0, u_strength);
          vec2 grid = max(vec2(1.0), u_res / blockSize);
          vec2 cellId = floor(uv * grid);
          vec2 blockUv = (cellId + 0.5) / grid;
          vec2 q = 0.25 / grid;
          // 4-tap sub-block average prevents harsh shimmer on thin lines and motion
          vec3 c = (
            texture2D(u_tex, clamp(blockUv + vec2(-q.x, -q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2( q.x, -q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2(-q.x,  q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2( q.x,  q.y), 0.0, 1.0)).rgb
          ) * 0.25;

          c = clamp(applySat(c, u_sat), 0.0, 1.0);
          float levels = 24.0;
          vec3 dithered = floor(clamp(c + bayer4(cellId) / levels, 0.0, 1.0) * levels + 0.5) / levels;
          c = mix(c, dithered, 0.52 * u_strength);

          // Whisper-light pixel micro-grid & soft framing vignette
          vec2 cell = fract(uv * grid);
          float edge = (1.0 - smoothstep(0.0, 0.14, min(cell.x, cell.y))) * 0.085 * u_strength;
          c = mix(c, c * 0.84, edge);
          float dist = length((uv - 0.5) * vec2(1.0, 1.05));
          c = mix(c, vec3(0.047, 0.031, 0.086), 0.18 * smoothstep(0.38, 0.76, dist) * u_strength);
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
        uniform float u_strength;
        varying vec2 v_uv;

        void main() {
          vec2 uv = v_uv;
          float blockSize = mix(4.0, 22.0, u_strength);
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
    if (id === 'halftone') {
      return `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform float u_strength;
        varying vec2 v_uv;

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          float pitch = mix(4.5, 7.5, u_strength);
          // 30-degree rotated comic print screen
          mat2 rot = mat2(0.8660254, -0.5, 0.5, 0.8660254);
          mat2 invRot = mat2(0.8660254, 0.5, -0.5, 0.8660254);
          vec2 p = rot * (uv * u_res);
          vec2 cell = (floor(p / pitch) + 0.5) * pitch;
          vec2 sampleUv = clamp((invRot * cell) / u_res, 0.0, 1.0);
          vec3 col = texture2D(u_tex, sampleUv).rgb;
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          // Punchy comic ink saturation + warm paper highlight
          vec3 ink = clamp(mix(vec3(lum), col, 1.42), 0.0, 1.0);
          vec2 local = (p - cell) / pitch;
          float dist = length(local);
          float dotRadius = sqrt(clamp(1.0 - lum, 0.0, 1.0)) * 0.54;
          float dotMask = 1.0 - smoothstep(dotRadius - 0.08, dotRadius + 0.08, dist);
          vec3 paper = mix(ink * vec3(1.04, 1.02, 0.94) + vec3(0.10, 0.09, 0.05), vec3(0.97, 0.94, 0.88), 0.28);
          vec3 printed = mix(paper, ink * 0.24, dotMask * 0.82);
          float vig = smoothstep(0.38, 0.76, length((uv - 0.5) * vec2(1.0, 1.05)));
          printed = mix(printed, vec3(0.14, 0.08, 0.05), 0.22 * vig);
          vec3 c = mix(orig, printed, u_strength);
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
          float mc = luma(uv);
          float mr = luma(uv + vec2( t.x,  0.0));
          float bl = luma(uv + vec2(-t.x,  t.y));
          float bc = luma(uv + vec2( 0.0,  t.y));
          float br = luma(uv + vec2( t.x,  t.y));
          float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
          float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
          float edge = clamp(length(vec2(gx, gy)) * 1.45, 0.0, 1.0);

          // Diagonal graphite crosshatch in mid-dark shadows
          vec2 px = uv * u_res;
          float h1 = smoothstep(0.65, 0.95, abs(sin((px.x + px.y) * 0.72)));
          float h2 = smoothstep(0.68, 0.95, abs(sin((px.x - px.y) * 0.72)));
          float hatch = h1 * smoothstep(0.55, 0.18, mc) * 0.42 + h2 * smoothstep(0.28, 0.05, mc) * 0.36;

          vec3 paper = vec3(0.955, 0.932, 0.882);
          vec3 ink = vec3(0.13, 0.11, 0.095);
          // Light watercolor hint of original hue
          vec3 wash = mix(paper, mix(vec3(mc), orig, 0.55), 0.24);
          vec3 drawn = mix(wash, ink, clamp(edge * 0.92 + hatch, 0.0, 1.0));
          float vig = smoothstep(0.40, 0.78, length((uv - 0.5) * vec2(1.0, 1.05)));
          drawn = mix(drawn, vec3(0.18, 0.14, 0.10), 0.20 * vig);
          vec3 c = mix(orig, drawn, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `;
    }
    if (id === 'oil') {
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

          // 4-quadrant Kuwahara painterly filter (radius 2 in each quadrant)
          vec3 m0 = vec3(0.0), s0 = vec3(0.0);
          vec3 m1 = vec3(0.0), s1 = vec3(0.0);
          vec3 m2 = vec3(0.0), s2 = vec3(0.0);
          vec3 m3 = vec3(0.0), s3 = vec3(0.0);

          for (int y = -2; y <= 0; y++) {
            for (int x = -2; x <= 0; x++) {
              vec3 c0 = texture2D(u_tex, clamp(uv + vec2(float(x), float(y)) * stepUv, 0.0, 1.0)).rgb;
              m0 += c0; s0 += c0 * c0;
              vec3 c1 = texture2D(u_tex, clamp(uv + vec2(float(x + 2), float(y)) * stepUv, 0.0, 1.0)).rgb;
              m1 += c1; s1 += c1 * c1;
              vec3 c2 = texture2D(u_tex, clamp(uv + vec2(float(x), float(y + 2)) * stepUv, 0.0, 1.0)).rgb;
              m2 += c2; s2 += c2 * c2;
              vec3 c3 = texture2D(u_tex, clamp(uv + vec2(float(x + 2), float(y + 2)) * stepUv, 0.0, 1.0)).rgb;
              m3 += c3; s3 += c3 * c3;
            }
          }

          float invN = 1.0 / 9.0;
          m0 *= invN; s0 = abs(s0 * invN - m0 * m0); float v0 = s0.r + s0.g + s0.b;
          m1 *= invN; s1 = abs(s1 * invN - m1 * m1); float v1 = s1.r + s1.g + s1.b;
          m2 *= invN; s2 = abs(s2 * invN - m2 * m2); float v2 = s2.r + s2.g + s2.b;
          m3 *= invN; s3 = abs(s3 * invN - m3 * m3); float v3 = s3.r + s3.g + s3.b;

          vec3 best = m0; float minV = v0;
          if (v1 < minV) { minV = v1; best = m1; }
          if (v2 < minV) { minV = v2; best = m2; }
          if (v3 < minV) { best = m3; }

          float lum = dot(best, vec3(0.2126, 0.7152, 0.0722));
          best = clamp(mix(vec3(lum), best, 1.28), 0.0, 1.0);
          // Subtle woven linen canvas texture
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
          // Slight 2px risograph plate misregistration between shadow & highlight inks
          vec2 off = vec2(2.0, -1.0) / u_res * u_strength;
          float lDark = dot(texture2D(u_tex, clamp(uv - off, 0.0, 1.0)).rgb, vec3(0.26, 0.62, 0.12));
          float lLite = dot(texture2D(u_tex, clamp(uv + off, 0.0, 1.0)).rgb, vec3(0.26, 0.62, 0.12));
          float lum = clamp(lDark * 0.5 + lLite * 0.5, 0.0, 1.0);

          vec3 indigo = vec3(0.071, 0.106, 0.290);
          vec3 coral  = vec3(1.000, 0.302, 0.427);
          vec3 paper  = vec3(1.000, 0.953, 0.875);
          vec3 riso = lum < 0.55
            ? mix(indigo, coral, smoothstep(0.05, 0.55, lum))
            : mix(coral, paper, smoothstep(0.55, 0.96, lum));
          // Fine soy-ink stipple grain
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
    const hasWarp = id === 'neonpink';
    const hasChroma = id === 'vhs' || id === 'cyber' || id === 'neonpink';
    const hasSharpen = id === 'crisp' || id === 'cel';
    const hasPoster = id === 'cel' || id === 'gameboy';
    const hasSat = id === 'oled' || id === 'matte' || id === 'vivid' || id === 'bloom' || id === 'cel' || id === 'neonpink';
    const satBeforeMat = id === 'vivid' || id === 'neonpink';
    const satAfterBloom = id === 'bloom';
    const hasBloom = id === 'vivid' || id === 'bloom' || id === 'golden' || id === 'film' || id === 'noir' || id === 'crt' || id === 'cyber' || id === 'neonpink';
    const hasWideBloom = id === 'neonpink';
    const hasGrain = id === 'paper' || id === 'film' || id === 'noir' || id === 'vhs';
    const hasMat = id !== 'bloom' && id !== 'cel';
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

        ${hasSharpen ? `
        vec3 sn = texture2D(u_tex, uv + vec2(0.0, -u_texel.y)).rgb;
        vec3 ss = texture2D(u_tex, uv + vec2(0.0,  u_texel.y)).rgb;
        vec3 se = texture2D(u_tex, uv + vec2( u_texel.x, 0.0)).rgb;
        vec3 sw = texture2D(u_tex, uv + vec2(-u_texel.x, 0.0)).rgb;
        c = clamp(c * (1.0 + 4.0 * u_sharpen) - (sn + ss + se + sw) * u_sharpen, 0.0, 1.0);` : ''}

        ${hasSat && satBeforeMat ? 'c = clamp(applySat(c, u_sat), 0.0, 1.0);' : ''}
        ${hasMat ? 'c = clamp(c * u_mat + u_off, 0.0, 1.0);' : ''}
        ${hasPoster ? 'c = mix(c, floor(c * u_poster + 0.5) / u_poster, u_strength);' : ''}
        ${hasSat && !satBeforeMat && !satAfterBloom ? 'c = clamp(applySat(c, u_sat), 0.0, 1.0);' : ''}

        ${hasBloom ? `
        vec3 bl = texture2D(u_bloom, vec2(uv.x, 1.0 - uv.y)).rgb;
        c = screenBlend(c, bl);
        ${hasWideBloom ? 'c = screenBlend(c, bl * 0.55);' : ''}` : ''}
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
      'u_tex', 'u_bloom', 'u_motion', 'u_res', 'u_texel', 'u_mat', 'u_off', 'u_sat',
      'u_sharpen', 'u_poster', 'u_chroma', 'u_warp', 'u_strength',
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
    // 1/8-res bloom capped to 320px on the long side -> 64x fewer pixels than full-res
    let bw = Math.max(2, Math.round(cw * 0.125));
    let bh = Math.max(2, Math.round(ch * 0.125));
    const maxDim = 320;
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
    const maxDim = 320;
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

  function resizeCanvas() {
    if (!glOk) return;
    winW = Math.max(1, window.innerWidth || 1);
    winH = Math.max(1, window.innerHeight || 1);
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(winW * dpr));
    const h = Math.max(1, Math.round(winH * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function drawFrame(uploadVideo) {
    if (!glOk || !video || video.readyState < 2) return false;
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

    const useBloom = p.bloomRadius > 0.05 && (p.bloomGain[0] > 0.001 || p.bloomGain[1] > 0.001 || p.bloomGain[2] > 0.001);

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

      // Scale blur step to match CSS pixel radius in 1/8-res space
      const scaleX = bloomW / winW;
      const scaleY = bloomH / winH;
      const stepScale = Math.max(0.55, p.bloomRadius * 0.42);

      // 2. Horizontal blur fboA -> fboB
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
      gl.useProgram(progBlur);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texA);
      gl.uniform1i(locBlur.u_tex, 0);
      gl.uniform2f(locBlur.u_step, (stepScale * scaleX) / bloomW, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 3. Vertical blur fboB -> fboA
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
      gl.bindTexture(gl.TEXTURE_2D, texB);
      gl.uniform2f(locBlur.u_step, 0.0, (stepScale * scaleY) / bloomH);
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
      gl.bindTexture(gl.TEXTURE_2D, useBloom ? texA : videoTex);
    }
    if (loc.u_motion) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, motionTexOut || videoTex);
    }

    const progChanged = prog !== lastMainProg;
    if (progChanged || lastMainRev !== paramsRev) {
      lastMainProg = prog;
      lastMainRev = paramsRev;
      gl.uniform1i(loc.u_tex, 0);
      if (loc.u_bloom) gl.uniform1i(loc.u_bloom, 1);
      if (loc.u_motion) gl.uniform1i(loc.u_motion, 1);
      if (loc.u_mat) gl.uniformMatrix3fv(loc.u_mat, false, p.mat);
      if (loc.u_off) gl.uniform3fv(loc.u_off, p.off);
      if (loc.u_sat) gl.uniform1f(loc.u_sat, p.sat);
      if (loc.u_sharpen) gl.uniform1f(loc.u_sharpen, p.sharpen);
      if (loc.u_poster) gl.uniform1f(loc.u_poster, p.poster);
      if (loc.u_chroma) gl.uniform1f(loc.u_chroma, p.chroma);
      if (loc.u_warp) gl.uniform1f(loc.u_warp, p.warp);
      if (loc.u_strength) gl.uniform1f(loc.u_strength, p.strength);
    }
    if (progChanged || lastMainResW !== winW || lastMainResH !== winH) {
      lastMainResW = winW;
      lastMainResH = winH;
      if (loc.u_res) gl.uniform2f(loc.u_res, winW, winH);
    }
    if (progChanged || lastMainVidW !== videoW || lastMainVidH !== videoH) {
      lastMainVidW = videoW;
      lastMainVidH = videoH;
      if (loc.u_texel) gl.uniform2f(loc.u_texel, 1.0 / Math.max(1, videoW), 1.0 / Math.max(1, videoH));
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  function cancelLoop() {
    if (vfcHandle && video && typeof video.cancelVideoFrameCallback === 'function') {
      try { video.cancelVideoFrameCallback(vfcHandle); } catch { /* ignore */ }
    }
    vfcHandle = 0;
    if (rafHandle) cancelAnimationFrame(rafHandle);
    rafHandle = 0;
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
        if (drew && !liveSent) {
          liveSent = true;
          api.status({ state: 'live' });
        }
        rafHandle = requestAnimationFrame(tick);
      };
      rafHandle = requestAnimationFrame(tick);
    }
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
      curParams = getParams(curShader, Math.max(0, Math.min(1, curStrength)));
      if (curParams.id === 'motionpixel' && prevId !== 'motionpixel') resetMotionState();
      paramsRev++;
      if (hasFrame) drawFrame(false);
    } else if (window.DriftSysShaders) {
      window.DriftSysShaders.apply(curShader, curStrength, 'all');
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

  api.on((m) => {
    if (!m || typeof m !== 'object') return;
    if ('shader' in m) curShader = String(m.shader || 'off');
    if ('strength' in m) curStrength = Number.isFinite(+m.strength) ? +m.strength : 1;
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
