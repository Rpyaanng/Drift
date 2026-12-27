/* Drift — System Shaders (Minecraft-style visual shader packs for the whole app)
 *
 * Combines real GPU SVG <filter> pipelines (color grading matrices, highlight bloom,
 * unsharp-mask sharpen, RGB chromatic aberration, cel posterization) with lightweight
 * full-screen CSS overlays (scanlines, film grain, vignettes, sunbeams, LCD grid).
 * Every shader smoothly scales from 0% to 100% strength.
 */
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const ID_MATRIX = [
    1, 0, 0, 0, 0,
    0, 1, 0, 0, 0,
    0, 0, 1, 0, 0,
    0, 0, 0, 1, 0,
  ];

  // Linearly blend a 4x5 SVG feColorMatrix with the identity matrix by amount `t` (0..1).
  function mixMatrix(target, t) {
    const out = new Array(20);
    for (let i = 0; i < 20; i++) {
      out[i] = (ID_MATRIX[i] + (target[i] - ID_MATRIX[i]) * t).toFixed(4);
    }
    return out.join(' ');
  }

  // Blend a 3x3 convolution kernel with identity [0,0,0, 0,1,0, 0,0,0].
  function mixKernel3(target, t) {
    const id = [0, 0, 0, 0, 1, 0, 0, 0, 0];
    return target.map((v, i) => (id[i] + (v - id[i]) * t).toFixed(4)).join(' ');
  }

  // Build a quantized discrete transfer table blended with identity for cel-shading.
  function posterTable(steps, t) {
    const N = 16;
    const vals = [];
    for (let i = 0; i <= N; i++) {
      const lin = i / N;
      const q = Math.round(lin * (steps - 1)) / (steps - 1);
      vals.push((lin + (q - lin) * t).toFixed(4));
    }
    return vals.join(' ');
  }

  // Sample a multi-stop 0..1 gradient ramp and blend with linear identity by amount `t`.
  function rampTable(stops, t) {
    const N = 16, last = stops.length - 1, vals = [];
    for (let i = 0; i <= N; i++) {
      const lin = i / N;
      const pos = lin * last;
      const idx = Math.min(last - 1, Math.floor(pos));
      const f = pos - idx;
      const v = stops[idx] + (stops[idx + 1] - stops[idx]) * f;
      vals.push((lin + (v - lin) * t).toFixed(4));
    }
    return vals.join(' ');
  }

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  // Crisp square-block SVG pixelation (odd block size guarantees zero overlap and zero gaps).
  function appendPixelate(f, blockPx, srcIn, resName) {
    const b = Math.max(3, Math.min(29, Math.round(blockPx) | 1));
    const r = (b - 1) >> 1;
    f.appendChild(svgEl('feFlood', { x: 0, y: 0, width: 1, height: 1, 'flood-color': '#000', 'flood-opacity': 1, result: 'pxDot' }));
    f.appendChild(svgEl('feComposite', { in: 'pxDot', in2: 'pxDot', operator: 'over', x: 0, y: 0, width: b, height: b, result: 'pxCell' }));
    f.appendChild(svgEl('feTile', { in: 'pxCell', result: 'pxGrid' }));
    f.appendChild(svgEl('feComposite', { in: srcIn, in2: 'pxGrid', operator: 'in', result: 'pxSample' }));
    f.appendChild(svgEl('feMorphology', { in: 'pxSample', operator: 'dilate', radius: r, result: resName }));
  }

  const DOM_STAGE_SEL = '#mediaBack.on, #bjTable.on, #rlTable.on, #pkTable.on, #skTable.on, #paTable.on, #crTable.on, #cpTable.on, #stTable.on, #scTable.on, #dyTable.on, #mnTable.on, #plTable.on, #slTable.on';
  function isDomStageActive() {
    if (typeof document === 'undefined' || !document.querySelector) return false;
    if (document.body && document.body.classList.contains('dash-open')) return false;
    return !!document.querySelector(DOM_STAGE_SEL);
  }

  let gameOvWanted = false;
  function setGameOverlayWanted(on) {
    const want = !!on;
    if (want === gameOvWanted) return;
    gameOvWanted = want;
    if (window.drift && typeof window.drift.gameShaderOverlay === 'function') {
      window.drift.gameShaderOverlay(want);
    }
    if (!want && typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.removeAttribute('data-sys-shader-game-ov');
    }
  }
  if (typeof window !== 'undefined' && window.drift && typeof window.drift.onGameShaderOverlay === 'function') {
    window.drift.onGameShaderOverlay((live) => {
      if (typeof document === 'undefined' || !document.documentElement) return;
      if (live && gameOvWanted) document.documentElement.dataset.sysShaderGameOv = '1';
      else document.documentElement.removeAttribute('data-sys-shader-game-ov');
    });
  }

  function hexToRgb(hex, fb = [1, 0, 0]) {
    if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fb;
    return [
      parseInt(hex.slice(1, 3), 16) / 255,
      parseInt(hex.slice(3, 5), 16) / 255,
      parseInt(hex.slice(5, 7), 16) / 255,
    ];
  }

  function resolveOpts(sh, raw) {
    const out = {};
    if (!sh || !Array.isArray(sh.opts)) return out;
    const bag = raw && typeof raw === 'object' ? raw : {};
    for (const d of sh.opts) {
      const v = bag[d.key];
      if (d.type === 'range') {
        const n = Number(v);
        out[d.key] = Number.isFinite(n) ? Math.max(d.min, Math.min(d.max, n)) : d.def;
      } else if (d.type === 'color') {
        out[d.key] = typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : d.def;
      } else if (d.type === 'seg') {
        out[d.key] = d.options.some((o) => o.v === v) ? v : d.def;
      }
    }
    return out;
  }

  // Generate a reusable 256x256 barrel-distortion displacement map (R = dx, G = dy) for CRT tube warping.
  let crtWarpUrl = null;
  function getCrtWarpUrl() {
    if (crtWarpUrl) return crtWarpUrl;
    if (typeof document === 'undefined' || !document.createElement) return '';
    const N = 256;
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const ctx = c.getContext && c.getContext('2d');
    if (!ctx) return '';
    const img = ctx.createImageData(N, N);
    const d = img.data;
    for (let y = 0; y < N; y++) {
      const v = (y / (N - 1)) * 2 - 1;
      for (let x = 0; x < N; x++) {
        const u = (x / (N - 1)) * 2 - 1;
        const r2 = u * u + v * v;
        // Classic CRT barrel curve: corners pull inward more than mid-edges, bowing lines outward gently
        const dx = u * r2 * 0.25;
        const dy = v * r2 * 0.25;
        const idx = (y * N + x) * 4;
        d[idx]     = Math.max(0, Math.min(255, Math.round((0.5 + dx) * 255)));
        d[idx + 1] = Math.max(0, Math.min(255, Math.round((0.5 + dy) * 255)));
        d[idx + 2] = 128;
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    crtWarpUrl = c.toDataURL('image/png');
    return crtWarpUrl;
  }

  // Curated shader packs: Practical (comfort, clarity, OLED, e-ink) + Cinematic & Stylized (Minecraft shader vibes)
  const SYS_SHADERS = [
    {
      id: 'off',
      name: 'Off (Vanilla)',
      group: 'none',
      tag: 'Default',
      desc: 'Unfiltered Drift exactly as rendered.',
      swatch: 'linear-gradient(135deg, #0b1930 0%, #165e6b 52%, #22c08a 100%)',
      accent: '#22c08a',
      overlay: false,
      build: null,
    },

    // ---- Practical ----
    {
      id: 'custom',
      name: 'Custom Studio',
      group: 'practical',
      tag: 'Universal',
      desc: 'Combine OLED blacks, vibrancy, bloom, sharpness, warmth, vignette & grain in one fast pass.',
      swatch: 'linear-gradient(135deg, #02050d 0%, #165e7a 44%, #22d3a8 76%, #ffd166 100%)',
      accent: '#22d3a8',
      overlay: true,
      presets: [
        { label: 'OLED + Vibrant', vals: { sat: 1.45, contrast: 1.28, blacks: 0.10, warmth: 0, sharpen: 0, bloom: 0.35, vignette: 0.35, grain: 0 } },
        { label: 'OLED Crisp',     vals: { sat: 1.15, contrast: 1.24, blacks: 0.10, warmth: 0, sharpen: 0.55, bloom: 0, vignette: 0.38, grain: 0 } },
        { label: 'Vibrant Glow',   vals: { sat: 1.40, contrast: 1.12, blacks: 0.04, warmth: 0.05, sharpen: 0, bloom: 0.70, vignette: 0.15, grain: 0 } },
        { label: 'Warm Cinema',    vals: { sat: 1.10, contrast: 1.14, blacks: 0.05, warmth: 0.40, sharpen: 0, bloom: 0.40, vignette: 0.42, grain: 0.55 } },
        { label: 'Neutral',        vals: { sat: 1.00, contrast: 1.00, blacks: 0, warmth: 0, sharpen: 0, bloom: 0, vignette: 0, grain: 0 } },
      ],
      opts: [
        { key: 'sat',      type: 'range', label: 'Saturation',  desc: 'Colour vibrancy (100% is neutral).',                     min: 0,    max: 2.0,  step: 0.05, def: 1.45, unit: '%' },
        { key: 'contrast', type: 'range', label: 'Contrast',    desc: 'Punch and highlight pop (100% is neutral).',             min: 0.7,  max: 1.6,  step: 0.02, def: 1.28, unit: '%' },
        { key: 'blacks',   type: 'range', label: 'Black crush', desc: 'Positive crushes greys to OLED black; negative lifts.',  min: -0.1, max: 0.2,  step: 0.01, def: 0.10, unit: '%' },
        { key: 'warmth',   type: 'range', label: 'Temperature', desc: 'Negative cools to crisp blue; positive warms to amber.', min: -1,   max: 1,    step: 0.05, def: 0,    unit: '%' },
        { key: 'sharpen',  type: 'range', label: 'Sharpness',   desc: 'Subtle GPU unsharp mask for fine detail.',               min: 0,    max: 1,    step: 0.05, def: 0,    unit: '%' },
        { key: 'bloom',    type: 'range', label: 'Bloom glow',  desc: 'Soft highlight halo (0% skips bloom for max speed).',    min: 0,    max: 1,    step: 0.05, def: 0.35, unit: '%' },
        { key: 'vignette', type: 'range', label: 'Vignette',    desc: 'Dark corner framing around the screen edges.',           min: 0,    max: 1,    step: 0.05, def: 0.35, unit: '%' },
        { key: 'grain',    type: 'range', label: 'Film grain',  desc: 'Fine analog texture overlay.',                           min: 0,    max: 1,    step: 0.05, def: 0,    unit: '%' },
      ],
      build(f, t, opts = {}) {
        const sat = 1 + ((opts.sat ?? 1.45) - 1) * t;
        const contrast = 1 + ((opts.contrast ?? 1.28) - 1) * t;
        const blacks = (opts.blacks ?? 0.10) * t;
        const w = (opts.warmth ?? 0) * t;
        const sharp = (opts.sharpen ?? 0) * t;
        const bl = (opts.bloom ?? 0.35) * t;

        let cur = 'SourceGraphic';
        if (sharp > 0.005) {
          const k = [0, -0.45, 0, -0.45, 2.8, -0.45, 0, -0.45, 0];
          f.appendChild(svgEl('feConvolveMatrix', {
            in: cur,
            order: '3',
            kernelMatrix: mixKernel3(k, sharp),
            preserveAlpha: 'true',
            result: 'cSharp',
          }));
          cur = 'cSharp';
        }
        if (Math.abs(sat - 1) > 0.005) {
          f.appendChild(svgEl('feColorMatrix', {
            in: cur,
            type: 'saturate',
            values: Math.max(0, sat).toFixed(3),
            result: 'cSat',
          }));
          cur = 'cSat';
        }
        const offBase = 0.35 * (1 - contrast) - blacks * 0.5;
        const rS = contrast * (w >= 0 ? 1 + 0.10 * w : 1 + 0.14 * w);
        const gS = contrast * (w >= 0 ? 1 - 0.03 * w : 1 + 0.02 * w);
        const bS = contrast * (w >= 0 ? 1 - 0.26 * w : 1 - 0.14 * w);
        const rO = offBase + (w >= 0 ? 0.01 * w : -0.005 * w);
        const gO = offBase;
        const bO = offBase + (w >= 0 ? -0.01 * w : 0.012 * w);
        if (
          Math.abs(rS - 1) > 0.002 || Math.abs(gS - 1) > 0.002 || Math.abs(bS - 1) > 0.002 ||
          Math.abs(rO) > 0.002 || Math.abs(gO) > 0.002 || Math.abs(bO) > 0.002
        ) {
          const m = [
            rS, 0,  0,  0, rO,
            0,  gS, 0,  0, gO,
            0,  0,  bS, 0, bO,
            0,  0,  0,  1, 0,
          ];
          f.appendChild(svgEl('feColorMatrix', {
            in: cur,
            type: 'matrix',
            values: m.map((n) => n.toFixed(4)).join(' '),
            result: 'cGrade',
          }));
          cur = 'cGrade';
        }
        if (bl > 0.01) {
          const g = bl * 0.72;
          const cut = (-(0.14 + 0.10 * bl)).toFixed(4);
          f.appendChild(svgEl('feColorMatrix', {
            in: cur,
            type: 'matrix',
            values: `${g.toFixed(4)} 0 0 0 ${cut}  0 ${g.toFixed(4)} 0 0 ${cut}  0 0 ${g.toFixed(4)} 0 ${cut}  0 0 0 1 0`,
            result: 'cHi',
          }));
          f.appendChild(svgEl('feGaussianBlur', {
            in: 'cHi',
            stdDeviation: (2.0 + 5.5 * bl).toFixed(2),
            result: 'cBlur',
          }));
          f.appendChild(svgEl('feBlend', { in: cur, in2: 'cBlur', mode: 'screen' }));
        }
      },
    },
    {
      id: 'night',
      name: 'Warm Night',
      group: 'practical',
      tag: 'Eye care',
      desc: 'Soft amber blue-light reduction for comfortable late-night viewing.',
      swatch: 'linear-gradient(135deg, #1d1007 0%, #7a3e14 55%, #f5b35c 100%)',
      accent: '#f5b35c',
      overlay: true,
      build(f, t) {
        // Warm temperature shift: gently trim blue, keep reds/greens natural and readable
        const m = [
          1.05, 0.04, 0.00, 0, 0.01,
          0.02, 0.94, 0.00, 0, 0.00,
          0.00, 0.00, 0.66, 0, -0.01,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(m, t) }));
      },
    },
    {
      id: 'crisp',
      name: 'Crisp & Clear',
      group: 'practical',
      tag: 'Sharpness',
      desc: 'Subtle GPU unsharp mask and micro-contrast that makes detail pop.',
      swatch: 'linear-gradient(135deg, #081326 0%, #1c587a 50%, #7de8ff 100%)',
      accent: '#7de8ff',
      overlay: false,
      build(f, t) {
        const k = [
          0, -0.35, 0,
          -0.35, 2.4, -0.35,
          0, -0.35, 0,
        ];
        f.appendChild(svgEl('feConvolveMatrix', {
          order: '3',
          kernelMatrix: mixKernel3(k, t),
          preserveAlpha: 'true',
          result: 'sharp',
        }));
        const c = 1 + 0.08 * t, off = -0.04 * t;
        const m = [
          c, 0, 0, 0, off,
          0, c, 0, 0, off,
          0, 0, c, 0, off,
          0, 0, 0, 1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'sharp', type: 'matrix', values: m.map((n) => n.toFixed(4)).join(' ') }));
      },
    },
    {
      id: 'oled',
      name: 'OLED Deep',
      group: 'practical',
      tag: 'Contrast',
      desc: 'Crushes milky greys into true inky blacks with punchy highlights.',
      swatch: 'linear-gradient(135deg, #000000 0%, #091326 55%, #37c7ff 100%)',
      accent: '#37c7ff',
      overlay: true,
      build(f, t) {
        const s = 1 + 0.24 * t;
        const b = -0.095 * t;
        const m = [
          s, 0, 0, 0, b,
          0, s, 0, 0, b,
          0, 0, s, 0, b,
          0, 0, 0, 1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: m.map((n) => n.toFixed(4)).join(' '), result: 'deep' }));
        f.appendChild(svgEl('feColorMatrix', { in: 'deep', type: 'saturate', values: (1 + 0.14 * t).toFixed(3) }));
      },
    },
    {
      id: 'matte',
      name: 'Soft Matte',
      group: 'practical',
      tag: 'Low glare',
      desc: 'Gentle lifted shadows and calm tones that reduce glare on tired eyes.',
      swatch: 'linear-gradient(135deg, #1d2028 0%, #4b5563 55%, #b8c0cc 100%)',
      accent: '#b8c0cc',
      overlay: false,
      build(f, t) {
        const m = [
          0.88, 0.03, 0.02, 0, 0.045,
          0.02, 0.88, 0.03, 0, 0.045,
          0.02, 0.03, 0.86, 0, 0.050,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(m, t), result: 'm' }));
        f.appendChild(svgEl('feColorMatrix', { in: 'm', type: 'saturate', values: (1 - 0.18 * t).toFixed(3) }));
      },
    },
    {
      id: 'vivid',
      name: 'Vibrant Plus',
      group: 'practical',
      tag: 'Vanilla+',
      desc: 'Richer colour, clean contrast, and a hint of glow — enhanced default.',
      swatch: 'linear-gradient(135deg, #0c1f4a 0%, #1ab69d 52%, #ffd166 100%)',
      accent: '#1ab69d',
      overlay: false,
      build(f, t) {
        f.appendChild(svgEl('feColorMatrix', { type: 'saturate', values: (1 + 0.36 * t).toFixed(3), result: 'sat' }));
        const c = 1 + 0.10 * t, off = -0.035 * t;
        const m = [
          c, 0, 0, 0, off,
          0, c, 0, 0, off,
          0, 0, c, 0, off,
          0, 0, 0, 1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'sat', type: 'matrix', values: m.map((n) => n.toFixed(4)).join(' '), result: 'graded' }));
        if (t > 0.05) {
          const glow = 0.28 * t;
          f.appendChild(svgEl('feColorMatrix', {
            in: 'graded',
            type: 'matrix',
            values: `${glow} 0 0 0 -0.14  0 ${glow} 0 0 -0.14  0 0 ${glow} 0 -0.14  0 0 0 1 0`,
            result: 'hi',
          }));
          f.appendChild(svgEl('feGaussianBlur', { in: 'hi', stdDeviation: (3.2 * t).toFixed(2), result: 'blur' }));
          f.appendChild(svgEl('feBlend', { in: 'graded', in2: 'blur', mode: 'screen' }));
        }
      },
    },
    {
      id: 'paper',
      name: 'E-Ink Paper',
      group: 'practical',
      tag: 'Focus',
      desc: 'Calm warm monochrome with subtle paper fibre grain for zero distraction.',
      swatch: 'linear-gradient(135deg, #272420 0%, #7d7668 55%, #e8e1d1 100%)',
      accent: '#e8e1d1',
      overlay: true,
      build(f, t) {
        // Warm sepia-tinted luminance monochrome
        const m = [
          0.35, 0.61, 0.12, 0, 0.03,
          0.32, 0.58, 0.11, 0, 0.02,
          0.26, 0.49, 0.10, 0, 0.00,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(m, t) }));
      },
    },

    // ---- Cinematic & Stylized ----
    {
      id: 'bloom',
      name: 'Dreamy Bloom',
      group: 'cool',
      tag: 'Glow',
      desc: 'Soft luminous highlight bloom and atmospheric halo — classic BSL shader feel.',
      swatch: 'linear-gradient(135deg, #16103a 0%, #5b48c7 48%, #ffbe98 100%)',
      accent: '#b58cff',
      overlay: true,
      build(f, t) {
        const g = 0.72 * t;
        const cut = (-0.24 * t).toFixed(4);
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: `${g.toFixed(4)} 0 0 0 ${cut}  0 ${g.toFixed(4)} 0 0 ${cut}  0 0 ${g.toFixed(4)} 0 ${cut}  0 0 0 1 0`,
          result: 'bright',
        }));
        f.appendChild(svgEl('feGaussianBlur', { in: 'bright', stdDeviation: (7.5 * t).toFixed(2), result: 'glow' }));
        f.appendChild(svgEl('feBlend', { in: 'SourceGraphic', in2: 'glow', mode: 'screen', result: 'lit' }));
        f.appendChild(svgEl('feColorMatrix', { in: 'lit', type: 'saturate', values: (1 + 0.18 * t).toFixed(3) }));
      },
    },
    {
      id: 'golden',
      name: 'Golden Hour',
      group: 'cool',
      tag: 'Sunlight',
      desc: 'Warm sunlit amber highlights, cool violet shadows, and a soft sunbeam glow.',
      swatch: 'linear-gradient(135deg, #27133a 0%, #b85334 52%, #ffd479 100%)',
      accent: '#ffd479',
      overlay: true,
      build(f, t) {
        const m = [
          1.14, 0.08, 0.00, 0, 0.025,
          0.03, 1.00, 0.02, 0, 0.005,
          0.02, 0.00, 0.80, 0, 0.045,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(m, t), result: 'grade' }));
        const g = 0.45 * t;
        f.appendChild(svgEl('feColorMatrix', {
          in: 'grade',
          type: 'matrix',
          values: `${(g * 1.15).toFixed(4)} 0 0 0 -0.18  0 ${(g * 0.9).toFixed(4)} 0 0 -0.18  0 0 ${(g * 0.55).toFixed(4)} 0 -0.18  0 0 0 1 0`,
          result: 'sun',
        }));
        f.appendChild(svgEl('feGaussianBlur', { in: 'sun', stdDeviation: (6.0 * t).toFixed(2), result: 'halo' }));
        f.appendChild(svgEl('feBlend', { in: 'grade', in2: 'halo', mode: 'screen' }));
      },
    },
    {
      id: 'film',
      name: '35mm Film',
      group: 'cool',
      tag: 'Cinema',
      desc: 'Teal shadows, warm filmic highlights, gentle halation, and fine 35mm grain.',
      swatch: 'linear-gradient(135deg, #0c262d 0%, #3d5d5c 50%, #e5a96b 100%)',
      accent: '#e5a96b',
      overlay: true,
      build(f, t) {
        const m = [
          1.08, 0.04, -0.04, 0, 0.015,
          0.00, 1.02,  0.03, 0, 0.012,
         -0.02, 0.06,  0.96, 0, 0.028,
          0,    0,     0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(m, t), result: 'stock' }));
        const g = 0.36 * t;
        f.appendChild(svgEl('feColorMatrix', {
          in: 'stock',
          type: 'matrix',
          values: `${(g * 1.2).toFixed(4)} 0 0 0 -0.22  0 ${(g * 0.65).toFixed(4)} 0 0 -0.22  0 0 ${(g * 0.4).toFixed(4)} 0 -0.22  0 0 0 1 0`,
          result: 'hal',
        }));
        f.appendChild(svgEl('feGaussianBlur', { in: 'hal', stdDeviation: (4.5 * t).toFixed(2), result: 'hblur' }));
        f.appendChild(svgEl('feBlend', { in: 'stock', in2: 'hblur', mode: 'screen' }));
      },
    },
    {
      id: 'noir',
      name: 'Noir Cinema',
      group: 'cool',
      tag: 'Monochrome',
      desc: 'Dramatic high-contrast silver-gelatin black & white with glowing highlights.',
      swatch: 'linear-gradient(135deg, #050507 0%, #3a3d45 55%, #f0f2f7 100%)',
      accent: '#d9dde6',
      overlay: true,
      build(f, t) {
        const m = [
          0.36, 0.74, 0.14, 0, -0.10,
          0.36, 0.74, 0.14, 0, -0.10,
          0.36, 0.74, 0.16, 0, -0.09,
          0,    0,    0,    1,  0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(m, t), result: 'bw' }));
        const g = 0.34 * t;
        f.appendChild(svgEl('feColorMatrix', {
          in: 'bw',
          type: 'matrix',
          values: `${g.toFixed(4)} 0 0 0 -0.18  0 ${g.toFixed(4)} 0 0 -0.18  0 0 ${g.toFixed(4)} 0 -0.18  0 0 0 1 0`,
          result: 'hi',
        }));
        f.appendChild(svgEl('feGaussianBlur', { in: 'hi', stdDeviation: (4.0 * t).toFixed(2), result: 'gl' }));
        f.appendChild(svgEl('feBlend', { in: 'bw', in2: 'gl', mode: 'screen' }));
      },
    },
    {
      id: 'crt',
      name: 'CRT Monitor',
      group: 'cool',
      tag: 'Retro',
      desc: 'Phosphor glow, crisp scanlines, RGB grille shimmer, and classic tube vignette.',
      swatch: 'linear-gradient(135deg, #091318 0%, #1c5a4d 50%, #72ffcf 100%)',
      accent: '#72ffcf',
      overlay: true,
      build(f, t) {
        // Subtle phosphor bloom + slight punchy contrast
        const m = [
          1.08, 0.00, 0.02, 0, -0.02,
          0.00, 1.10, 0.00, 0, -0.015,
          0.02, 0.02, 1.10, 0, -0.02,
          0,    0,    0,    1,  0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(m, t), result: 'crtBase' }));
        const g = 0.42 * t;
        f.appendChild(svgEl('feColorMatrix', {
          in: 'crtBase',
          type: 'matrix',
          values: `${g.toFixed(4)} 0 0 0 -0.16  0 ${g.toFixed(4)} 0 0 -0.16  0 0 ${g.toFixed(4)} 0 -0.16  0 0 0 1 0`,
          result: 'ph',
        }));
        f.appendChild(svgEl('feGaussianBlur', { in: 'ph', stdDeviation: (3.6 * t).toFixed(2), result: 'phBlur' }));
        f.appendChild(svgEl('feBlend', { in: 'crtBase', in2: 'phBlur', mode: 'screen' }));
      },
    },
    {
      id: 'vhs',
      name: 'VHS Drift',
      group: 'cool',
      tag: 'Analog',
      desc: 'Horizontal RGB chromatic bleed, warm analog tint, soft tape lines, and grain.',
      swatch: 'linear-gradient(135deg, #1b0e29 0%, #8c2f6b 50%, #57e0e6 100%)',
      accent: '#ff6ba8',
      overlay: true,
      build(f, t) {
        const dx = (2.2 * t).toFixed(2);
        // Split RGB channels and offset R left / B right for authentic analog chroma bleed
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
          result: 'r',
        }));
        f.appendChild(svgEl('feOffset', { in: 'r', dx: '-' + dx, dy: '0', result: 'rOff' }));
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
          result: 'g',
        }));
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
          result: 'b',
        }));
        f.appendChild(svgEl('feOffset', { in: 'b', dx, dy: '0', result: 'bOff' }));
        f.appendChild(svgEl('feBlend', { in: 'rOff', in2: 'g', mode: 'screen', result: 'rg' }));
        f.appendChild(svgEl('feBlend', { in: 'rg', in2: 'bOff', mode: 'screen', result: 'rgb' }));
        // Slight lifted analog shadows + warm tape fade
        const m = [
          1.04, 0.04, 0.00, 0, 0.03,
          0.02, 0.96, 0.04, 0, 0.02,
          0.04, 0.00, 0.94, 0, 0.04,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'rgb', type: 'matrix', values: mixMatrix(m, t) }));
      },
    },
    {
      id: 'cel',
      name: 'Cel Shade',
      group: 'cool',
      tag: 'Stylized',
      desc: 'Illustrated posterized colour bands with bold saturation and crisp edges.',
      swatch: 'linear-gradient(135deg, #1b1b4b 0%, #e04f7b 50%, #ffcf56 100%)',
      accent: '#ffcf56',
      overlay: false,
      build(f, t) {
        const tbl = posterTable(7, t);
        const ct = svgEl('feComponentTransfer', { result: 'quant' });
        for (const ch of ['feFuncR', 'feFuncG', 'feFuncB']) {
          ct.appendChild(svgEl(ch, { type: 'table', tableValues: tbl }));
        }
        f.appendChild(ct);
        f.appendChild(svgEl('feColorMatrix', { in: 'quant', type: 'saturate', values: (1 + 0.42 * t).toFixed(3), result: 'sat' }));
        const k = [
          0, -0.35, 0,
          -0.35, 2.4, -0.35,
          0, -0.35, 0,
        ];
        f.appendChild(svgEl('feConvolveMatrix', {
          in: 'sat',
          order: '3',
          kernelMatrix: mixKernel3(k, t * 0.85),
          preserveAlpha: 'true',
        }));
      },
    },
    {
      id: 'flat',
      name: 'Flat Tones',
      group: 'cool',
      tag: 'Flat',
      desc: 'Minimal posterized colour bands with smoothed shading for a clean flat-art look.',
      swatch: 'linear-gradient(135deg, #24305e 0%, #376e6f 48%, #f76c6c 100%)',
      accent: '#f76c6c',
      overlay: false,
      opts: [
        { key: 'tones', type: 'range', label: 'Tone bands', desc: 'Fewer bands look flatter; more bands keep softer shading.', min: 2, max: 12, step: 1, def: 6 },
        { key: 'vib', type: 'range', label: 'Vibrancy', desc: 'Boost or calm colour saturation.', min: 0.6, max: 1.8, step: 0.05, def: 1.28, unit: '%' },
      ],
      build(f, t, opts = {}) {
        const tones = Math.round(opts.tones ?? 6);
        const vib = opts.vib ?? 1.28;
        f.appendChild(svgEl('feGaussianBlur', {
          in: 'SourceGraphic',
          stdDeviation: (1.1 * t).toFixed(2),
          result: 'sm',
        }));
        const tbl = posterTable(Math.max(3, tones + 3), t * 0.78);
        const ct = svgEl('feComponentTransfer', { in: 'sm', result: 'q' });
        for (const ch of ['feFuncR', 'feFuncG', 'feFuncB']) {
          ct.appendChild(svgEl(ch, { type: 'table', tableValues: tbl }));
        }
        f.appendChild(ct);
        f.appendChild(svgEl('feColorMatrix', {
          in: 'q',
          type: 'saturate',
          values: (1 + (vib - 1) * t).toFixed(3),
          result: 'vib',
        }));
        const m = [
          1.16, 0,    0,    0, -0.08,
          0,    1.16, 0,    0, -0.08,
          0,    0,    1.16, 0, -0.08,
          0,    0,    0,    1,  0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'vib', type: 'matrix', values: mixMatrix(m, t) }));
      },
    },
    {
      id: 'cyber',
      name: 'Cyber Prism',
      group: 'cool',
      tag: 'Neon',
      desc: 'Electric cyan-magenta split, deep indigo shadows, and neon prism bloom.',
      swatch: 'linear-gradient(135deg, #0c0624 0%, #9b2cff 50%, #00f0ff 100%)',
      accent: '#00f0ff',
      overlay: true,
      build(f, t) {
        const dx = (1.6 * t).toFixed(2);
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
          result: 'r',
        }));
        f.appendChild(svgEl('feOffset', { in: 'r', dx, dy: '0', result: 'rOff' }));
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
          result: 'g',
        }));
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
          result: 'b',
        }));
        f.appendChild(svgEl('feOffset', { in: 'b', dx: '-' + dx, dy: '0', result: 'bOff' }));
        f.appendChild(svgEl('feBlend', { in: 'rOff', in2: 'g', mode: 'screen', result: 'rg' }));
        f.appendChild(svgEl('feBlend', { in: 'rg', in2: 'bOff', mode: 'screen', result: 'rgb' }));
        const m = [
          1.12, 0.00, 0.14, 0, -0.02,
          0.00, 0.96, 0.12, 0, -0.01,
          0.12, 0.10, 1.24, 0,  0.03,
          0,    0,    0,    1,  0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'rgb', type: 'matrix', values: mixMatrix(m, t), result: 'grade' }));
        const g = 0.45 * t;
        f.appendChild(svgEl('feColorMatrix', {
          in: 'grade',
          type: 'matrix',
          values: `${g.toFixed(4)} 0 0 0 -0.18  0 ${g.toFixed(4)} 0 0 -0.18  0 0 ${(g * 1.25).toFixed(4)} 0 -0.18  0 0 0 1 0`,
          result: 'hi',
        }));
        f.appendChild(svgEl('feGaussianBlur', { in: 'hi', stdDeviation: (5.0 * t).toFixed(2), result: 'gl' }));
        f.appendChild(svgEl('feBlend', { in: 'grade', in2: 'gl', mode: 'screen' }));
      },
    },
    {
      id: 'neonpink',
      name: 'Pink CRT',
      group: 'cool',
      tag: 'Pink CRT',
      desc: 'Cute blush-pink prism bloom, rich colour, RGB chromatic split, and crisp CRT scanlines.',
      swatch: 'linear-gradient(135deg, #211022 0%, #d46b9e 52%, #ffb3d9 100%)',
      accent: '#ff99cc',
      overlay: true,
      build(f, t) {
        const dx = (1.6 * t).toFixed(2);
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
          result: 'r',
        }));
        f.appendChild(svgEl('feOffset', { in: 'r', dx, dy: '0', result: 'rOff' }));
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
          result: 'g',
        }));
        f.appendChild(svgEl('feColorMatrix', {
          in: 'SourceGraphic',
          type: 'matrix',
          values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
          result: 'b',
        }));
        f.appendChild(svgEl('feOffset', { in: 'b', dx: '-' + dx, dy: '0', result: 'bOff' }));
        f.appendChild(svgEl('feBlend', { in: 'rOff', in2: 'g', mode: 'screen', result: 'rg' }));
        f.appendChild(svgEl('feBlend', { in: 'rg', in2: 'bOff', mode: 'screen', result: 'rgb' }));
        // Rich picture saturation so scenes stay vivid and lively
        f.appendChild(svgEl('feColorMatrix', {
          in: 'rgb',
          type: 'saturate',
          values: (1 + 0.85 * t).toFixed(3),
          result: 'sat',
        }));
        // Soft, cute blush-pink tint (~40% gentler than neon magenta, natural warm highlights)
        const m = [
          1.13, 0.02, 0.03, 0,  0.012,
          0.01, 0.96, 0.01, 0, -0.006,
          0.05, 0.01, 1.07, 0,  0.008,
          0,    0,    0,    1,  0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'sat', type: 'matrix', values: mixMatrix(m, t), result: 'grade' }));
        // Dual-pass dreamy bloom: soft creamy blush-pink core + wide airy halo
        const g1 = 0.78 * t;
        const cut1 = (-0.18 * t).toFixed(4);
        f.appendChild(svgEl('feColorMatrix', {
          in: 'grade',
          type: 'matrix',
          values: `${(g1 * 1.12).toFixed(4)} 0 0 0 ${cut1}  0 ${(g1 * 0.94).toFixed(4)} 0 0 ${cut1}  0 0 ${(g1 * 1.06).toFixed(4)} 0 ${cut1}  0 0 0 1 0`,
          result: 'hi1',
        }));
        f.appendChild(svgEl('feGaussianBlur', { in: 'hi1', stdDeviation: (4.5 * t).toFixed(2), result: 'glTight' }));
        f.appendChild(svgEl('feGaussianBlur', { in: 'hi1', stdDeviation: (12.0 * t).toFixed(2), result: 'glWide' }));
        f.appendChild(svgEl('feBlend', { in: 'grade', in2: 'glTight', mode: 'screen', result: 'lit1' }));
        const warpUrl = getCrtWarpUrl();
        if (warpUrl) {
          f.appendChild(svgEl('feBlend', { in: 'lit1', in2: 'glWide', mode: 'screen', result: 'bloomed' }));
          const img = svgEl('feImage', {
            x: '0%', y: '0%', width: '100%', height: '100%',
            preserveAspectRatio: 'none',
            href: warpUrl,
            result: 'warpMap',
          });
          img.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', warpUrl);
          f.appendChild(img);
          f.appendChild(svgEl('feDisplacementMap', {
            in: 'bloomed',
            in2: 'warpMap',
            scale: (22 * t).toFixed(2),
            xChannelSelector: 'R',
            yChannelSelector: 'G',
          }));
        } else {
          f.appendChild(svgEl('feBlend', { in: 'lit1', in2: 'glWide', mode: 'screen' }));
        }
      },
    },
    {
      id: 'gameboy',
      name: "Handheld '89",
      group: 'cool',
      tag: 'Pixel LCD',
      desc: 'Classic 4-tone olive dot-matrix LCD palette with crisp pixel grid.',
      swatch: 'linear-gradient(135deg, #0f380f 0%, #306230 48%, #9bbc0f 100%)',
      accent: '#9bbc0f',
      overlay: true,
      opts: [
        { key: 'tint', type: 'color', label: 'Screen colour', desc: 'Tint the retro LCD matrix palette.', def: '#9bbc0f', presets: ['#9bbc0f', '#a8d8ff', '#ff9ecd', '#ffd269', '#d8dce6'] },
      ],
      build(f, t, opts = {}) {
        const [tr, tg, tb] = hexToRgb(opts.tint, [0.608, 0.737, 0.059]);
        const s = 1.25;
        const m = [
          0.29 * tr * s, 0.59 * tr * s, 0.12 * tr * s, 0, 0.06 * tr,
          0.29 * tg * s, 0.59 * tg * s, 0.12 * tg * s, 0, 0.06 * tg,
          0.29 * tb * s, 0.59 * tb * s, 0.12 * tb * s, 0, 0.06 * tb,
          0,             0,             0,             1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(m, t), result: 'gb' }));
        const tbl = posterTable(5, t);
        const ct = svgEl('feComponentTransfer', { in: 'gb' });
        for (const ch of ['feFuncR', 'feFuncG', 'feFuncB']) {
          ct.appendChild(svgEl(ch, { type: 'table', tableValues: tbl }));
        }
        f.appendChild(ct);
      },
    },
    {
      id: 'pixel',
      name: 'Pixel Art',
      group: 'cool',
      tag: 'Pixel',
      desc: 'Crisp low-res pixel grid with gentle ordered dithering and rich indie-game colour.',
      swatch: 'linear-gradient(135deg, #161030 0%, #5b3cc4 48%, #f59e6c 100%)',
      accent: '#f59e6c',
      overlay: true,
      liveGl: true,
      opts: [
        { key: 'size', type: 'range', label: 'Pixel size', desc: 'Size of each pixel block at full strength.', min: 2, max: 14, step: 1, def: 6, unit: 'px' },
        { key: 'dither', type: 'range', label: 'Dithering', desc: 'Ordered retro Bayer dither intensity.', min: 0, max: 1, step: 0.05, def: 0.52, unit: '%' },
      ],
      build(f, t, opts = {}) {
        const rawB = 2 + ((opts.size ?? 6) - 2) * t;
        let cur = 'SourceGraphic';
        if (rawB >= 2.2) {
          appendPixelate(f, rawB, cur, 'pix');
          cur = 'pix';
        }
        f.appendChild(svgEl('feColorMatrix', { in: cur, type: 'saturate', values: (1 + 0.14 * t).toFixed(3), result: 'sat' }));
        const dither = opts.dither ?? 0.52;
        if (dither > 0.05) {
          const tbl = posterTable(18, t * dither * 0.9);
          const ct = svgEl('feComponentTransfer', { in: 'sat' });
          for (const ch of ['feFuncR', 'feFuncG', 'feFuncB']) ct.appendChild(svgEl(ch, { type: 'table', tableValues: tbl }));
          f.appendChild(ct);
        }
      },
    },
    {
      id: 'lowres',
      name: 'Low-Res Pixel',
      group: 'cool',
      tag: '8-Bit',
      desc: 'Chunky ultra-low-res pixel blocks with crisp retro dithering and bold 8-bit colour.',
      swatch: 'linear-gradient(135deg, #1b1138 0%, #c83e6b 48%, #ffcf56 100%)',
      accent: '#ffcf56',
      overlay: true,
      liveGl: true,
      opts: [
        { key: 'size', type: 'range', label: 'Pixel size', desc: 'Chunkiness of the 8-bit pixel grid.', min: 6, max: 28, step: 1, def: 14, unit: 'px' },
        { key: 'levels', type: 'range', label: 'Palette steps', desc: 'Colour levels per channel.', min: 3, max: 16, step: 1, def: 7 },
      ],
      build(f, t, opts = {}) {
        const rawB = 4 + ((opts.size ?? 14) - 4) * t;
        appendPixelate(f, rawB, 'SourceGraphic', 'pix');
        f.appendChild(svgEl('feColorMatrix', { in: 'pix', type: 'saturate', values: (1 + 0.18 * t).toFixed(3), result: 'sat' }));
        const tbl = posterTable(Math.max(3, Math.round(opts.levels ?? 7)), t * 0.85);
        const ct = svgEl('feComponentTransfer', { in: 'sat' });
        for (const ch of ['feFuncR', 'feFuncG', 'feFuncB']) ct.appendChild(svgEl(ch, { type: 'table', tableValues: tbl }));
        f.appendChild(ct);
      },
    },
    {
      id: 'motionpixel',
      name: 'Motion Pixel',
      group: 'cool',
      tag: 'Motion',
      desc: 'Pixelizes moving objects in real time while still areas stay razor sharp.',
      swatch: 'linear-gradient(135deg, #0d1629 0%, #2563eb 50%, #38f2af 100%)',
      accent: '#38f2af',
      overlay: true,
      liveGl: true,
      opts: [
        { key: 'size', type: 'range', label: 'Block size', desc: 'Size of the pixel blocks over moving areas.', min: 6, max: 40, step: 2, def: 22, unit: 'px' },
      ],
      build(f, t, opts = {}) {
        const rawB = 3 + Math.min(10, (opts.size ?? 22) * 0.35) * t;
        appendPixelate(f, rawB, 'SourceGraphic', 'pix');
      },
    },
    {
      id: 'censored',
      name: 'Censored',
      group: 'cool',
      tag: 'Mosaic',
      desc: 'TV broadcast mosaic that pixelizes skin tones and gore while keeping scenes sharp.',
      swatch: 'linear-gradient(135deg, #1b1c22 0%, #c98a6b 52%, #e8c4a8 100%)',
      accent: '#e0a080',
      overlay: true,
      liveGl: true,
      opts: [
        { key: 'size', type: 'range', label: 'Mosaic size', desc: 'Chunkiness of the broadcast censor tiles.', min: 12, max: 60, step: 2, def: 34, unit: 'px' },
        { key: 'target', type: 'seg', label: 'Censor', desc: 'Choose what gets mosaic-censored.', def: 'both', options: [
          { v: 'both', label: 'Skin & red' },
          { v: 'skin', label: 'Skin only' },
          { v: 'red', label: 'Red only' },
          { v: 'all', label: 'Whole screen' },
        ] },
      ],
      build(f, t, opts = {}) {
        const rawB = 9 + ((opts.size ?? 34) - 9) * t;
        appendPixelate(f, rawB, 'SourceGraphic', 'pix');
        if (opts.target === 'all') return;
        const maskVals = opts.target === 'red'
          ? '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  3.6 -1.9 -1.9 0 -0.35'
          : '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.8 -0.9 -1.9 0 -0.25';
        f.appendChild(svgEl('feColorMatrix', { in: 'SourceGraphic', type: 'matrix', values: maskVals, result: 'cMask' }));
        f.appendChild(svgEl('feComposite', { in: 'pix', in2: 'cMask', operator: 'in', result: 'cMasked' }));
        f.appendChild(svgEl('feComposite', { in: 'cMasked', in2: 'SourceGraphic', operator: 'over' }));
      },
    },
    {
      id: 'halftone',
      name: 'Halftone Print',
      group: 'cool',
      tag: 'Print',
      desc: 'Comic-book halftone dot screen with punchy ink colour and warm newsprint tone.',
      swatch: 'linear-gradient(135deg, #1b1736 0%, #e63962 52%, #ffd97d 100%)',
      accent: '#ff6b7a',
      overlay: true,
      liveGl: true,
      opts: [
        { key: 'pitch', type: 'range', label: 'Dot size', desc: 'Base spacing of the comic halftone screen in smooth areas.', min: 3.5, max: 14, step: 0.5, def: 7.5, unit: 'px' },
        { key: 'spread', type: 'range', label: 'Dot scale', desc: 'Over 100% makes dots oversized so they overlap and intersect neighbors.', min: 0.5, max: 1.85, step: 0.05, def: 1.0, unit: '%' },
        { key: 'detail', type: 'range', label: 'Contrast detail', desc: 'Shrinks dots around edges and fine detail for sharper clarity.', min: 0, max: 1, step: 0.05, def: 0.8, unit: '%' },
        { key: 'style', type: 'seg', label: 'Dot style', desc: 'Classic dark ink on paper, or inverted coloured dots on a dark backdrop.', def: 'classic', options: [
          { v: 'classic', label: 'Paper' },
          { v: 'inverse', label: 'Colour dots' },
        ] },
      ],
      build(f, t, opts = {}) {
        f.appendChild(svgEl('feColorMatrix', { type: 'saturate', values: (1 + 0.42 * t).toFixed(3), result: 'sat' }));
        const inv = opts.style === 'inverse';
        const m = inv
          ? [1.18, 0, 0, 0, -0.09, 0, 1.18, 0, 0, -0.09, 0, 0, 1.18, 0, -0.08, 0, 0, 0, 1, 0]
          : [1.04, 0.03, 0, 0, 0.04, 0.02, 1.02, 0, 0, 0.035, 0, 0.01, 0.94, 0, 0.02, 0, 0, 0, 1, 0];
        f.appendChild(svgEl('feColorMatrix', { in: 'sat', type: 'matrix', values: mixMatrix(m, t), result: 'graded' }));
        const tbl = posterTable(10, t * 0.45);
        const ct = svgEl('feComponentTransfer', { in: 'graded' });
        for (const ch of ['feFuncR', 'feFuncG', 'feFuncB']) ct.appendChild(svgEl(ch, { type: 'table', tableValues: tbl }));
        f.appendChild(ct);
      },
    },
    {
      id: 'sketch',
      name: 'Ink Sketch',
      group: 'cool',
      tag: 'Drawing',
      desc: 'Hand-drawn charcoal ink outlines and crosshatch shading on warm sketchbook paper.',
      swatch: 'linear-gradient(135deg, #1f1b18 0%, #7c7265 50%, #f4eee1 100%)',
      accent: '#e6dcc8',
      overlay: true,
      liveGl: true,
      opts: [
        { key: 'ink', type: 'color', label: 'Ink colour', desc: 'Linework and crosshatch ink.', def: '#211c18', presets: ['#211c18', '#0f172a', '#3b1518', '#143322', '#2b1a40'] },
        { key: 'paper', type: 'color', label: 'Paper colour', desc: 'Sketchbook page tint.', def: '#f4eee1', presets: ['#f4eee1', '#ffffff', '#e8edf2', '#f2e4d0'] },
      ],
      build(f, t, opts = {}) {
        const ink = hexToRgb(opts.ink, [0.13, 0.11, 0.095]);
        const pap = hexToRgb(opts.paper, [0.955, 0.932, 0.882]);
        const lum = [
          0.26, 0.62, 0.12, 0, 0,
          0.26, 0.62, 0.12, 0, 0,
          0.26, 0.62, 0.12, 0, 0,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(lum, t), result: 'lum' }));
        f.appendChild(svgEl('feConvolveMatrix', {
          in: 'lum', order: '3',
          kernelMatrix: '-1 -1 -1 -1 8 -1 -1 -1 -1',
          preserveAlpha: 'true', result: 'edge',
        }));
        const invM = [
          -1.45, 0, 0, 0, 1,
          0, -1.45, 0, 0, 1,
          0, 0, -1.45, 0, 1,
          0, 0, 0, 1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'edge', type: 'matrix', values: invM.join(' '), result: 'invEdge' }));
        const liftM = [
          0.55, 0, 0, 0, 0.45,
          0, 0.55, 0, 0, 0.45,
          0, 0, 0.55, 0, 0.45,
          0, 0, 0, 1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'lum', type: 'matrix', values: mixMatrix(liftM, t), result: 'lifted' }));
        f.appendChild(svgEl('feBlend', { in: 'lifted', in2: 'invEdge', mode: 'multiply', result: 'sk' }));
        const ct = svgEl('feComponentTransfer', { in: 'sk' });
        ct.appendChild(svgEl('feFuncR', { type: 'table', tableValues: rampTable([ink[0], (ink[0] + pap[0]) * 0.55, pap[0]], t) }));
        ct.appendChild(svgEl('feFuncG', { type: 'table', tableValues: rampTable([ink[1], (ink[1] + pap[1]) * 0.55, pap[1]], t) }));
        ct.appendChild(svgEl('feFuncB', { type: 'table', tableValues: rampTable([ink[2], (ink[2] + pap[2]) * 0.55, pap[2]], t) }));
        f.appendChild(ct);
      },
    },
    {
      id: 'manga',
      name: 'Manga Ink',
      group: 'cool',
      tag: 'Manga',
      desc: 'G-pen outlines with monochrome screentones or watercolour washes.',
      swatch: 'linear-gradient(135deg, #09090b 0%, #7a7d85 48%, #f8f8fa 100%)',
      accent: '#f0f2f7',
      overlay: true,
      liveGl: true,
      opts: [
        { key: 'mode', type: 'seg', label: 'Style', desc: 'Choose monochrome screentones or soft watercolour washes.', def: 'mono', options: [
          { v: 'mono', label: 'Monochrome' },
          { v: 'color', label: 'Colour' },
        ] },
        { key: 'white', type: 'range', label: 'White balance', desc: 'Lower = more pure white; higher = deeper shadows.', min: 0.28, max: 0.65, step: 0.02, def: 0.43 },
        { key: 'ink', type: 'color', label: 'Ink colour', desc: 'Outlines and solid shadow fills.', def: '#000000', presets: ['#000000', '#161b33', '#2b1218', '#0d261e', '#241438'] },
        { key: 'paper', type: 'color', label: 'Paper colour', desc: 'Highlight page colour.', def: '#ffffff', presets: ['#ffffff', '#f5efe2', '#eef4fa', '#fceef2'] },
      ],
      build(f, t, opts = {}) {
        const ink = hexToRgb(opts.ink, [0, 0, 0]);
        const pap = hexToRgb(opts.paper, [1, 1, 1]);
        const wBal = opts.white ?? 0.43;
        const lum = [
          0.26, 0.62, 0.12, 0, 0,
          0.26, 0.62, 0.12, 0, 0,
          0.26, 0.62, 0.12, 0, 0,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(lum, t), result: 'lum' }));
        f.appendChild(svgEl('feConvolveMatrix', {
          in: 'lum', order: '3',
          kernelMatrix: '1.2 1.2 1.2 1.2 -9.6 1.2 1.2 1.2 1.2',
          preserveAlpha: 'true', result: 'edge',
        }));
        const invM = [
          -1.8, 0, 0, 0, 1,
          0, -1.8, 0, 0, 1,
          0, 0, -1.8, 0, 1,
          0, 0, 0, 1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'edge', type: 'matrix', values: invM.join(' '), result: 'invEdge' }));
        const gain = 1.65;
        const off = 0.5 - wBal * gain;
        const hiM = [
          gain, 0, 0, 0, off,
          0, gain, 0, 0, off,
          0, 0, gain, 0, off,
          0, 0, 0, 1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'lum', type: 'matrix', values: mixMatrix(hiM, t), result: 'hi' }));
        f.appendChild(svgEl('feBlend', { in: 'hi', in2: 'invEdge', mode: 'multiply', result: 'mg' }));
        const ct = svgEl('feComponentTransfer', { in: 'mg' });
        ct.appendChild(svgEl('feFuncR', { type: 'table', tableValues: rampTable([ink[0], ink[0], (ink[0] + pap[0]) * 0.55, pap[0], pap[0]], t) }));
        ct.appendChild(svgEl('feFuncG', { type: 'table', tableValues: rampTable([ink[1], ink[1], (ink[1] + pap[1]) * 0.55, pap[1], pap[1]], t) }));
        ct.appendChild(svgEl('feFuncB', { type: 'table', tableValues: rampTable([ink[2], ink[2], (ink[2] + pap[2]) * 0.55, pap[2], pap[2]], t) }));
        f.appendChild(ct);
        if (opts.mode === 'color') {
          ct.setAttribute('result', 'print');
          f.appendChild(svgEl('feGaussianBlur', {
            in: 'SourceGraphic', stdDeviation: 0.9 * t, edgeMode: 'duplicate', result: 'wash',
          }));
          const tint = 0.72 * t;
          f.appendChild(svgEl('feComposite', {
            in: 'print', in2: 'wash', operator: 'arithmetic',
            k1: tint, k2: 1 - tint, k3: 0, k4: 0,
          }));
        }
      },
    },
    {
      id: 'superhot',
      name: 'Superhot',
      group: 'cool',
      tag: 'Red Pop',
      desc: 'Stark whited-out minimalist world where reds blaze in crystalline crimson.',
      swatch: 'linear-gradient(135deg, #e8eff2 0%, #ffffff 52%, #e61610 100%)',
      accent: '#ff2a1f',
      overlay: true,
      liveGl: true,
      opts: [
        { key: 'color', type: 'color', label: 'Highlight colour', desc: 'Pick the glowing crystalline accent colour.', def: '#ff120a', presets: ['#ff120a', '#0a7cff', '#00e068', '#ffb800', '#c026ff', '#ff2ea6'] },
        { key: 'mode', type: 'seg', label: 'Match', desc: 'Recolour reds in the scene, or isolate the chosen hue itself.', def: 'recolor', options: [
          { v: 'recolor', label: 'Recolour reds' },
          { v: 'hue', label: 'Isolate colour' },
        ] },
        { key: 'glow', type: 'range', label: 'Glow', desc: 'Intensity of the glowing colour halo.', min: 0, max: 2, step: 0.1, def: 1, unit: '%' },
      ],
      build(f, t, opts = {}) {
        const [hr, hg, hb] = hexToRgb(opts.color, [1.0, 0.071, 0.039]);
        const glow = opts.glow ?? 1.0;
        const baseM = [
          0.18, 0.42, 0.08, 0, 0.30,
          0.18, 0.42, 0.08, 0, 0.31,
          0.18, 0.42, 0.08, 0, 0.33,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(baseM, t), result: 'base' }));
        let wr = 3.8, wg = -2.0, wb = -2.0;
        if (opts.mode === 'hue') {
          const avg = (hr + hg + hb) / 3;
          const dr = hr - avg, dg = hg - avg, db = hb - avg;
          const len = Math.hypot(dr, dg, db);
          if (len > 0.05) {
            const k = 4.6 / len;
            wr = dr * k; wg = dg * k; wb = db * k;
          }
        }
        const maskVals = `0 0 0 0 ${hr.toFixed(4)}  0 0 0 0 ${hg.toFixed(4)}  0 0 0 0 ${hb.toFixed(4)}  ${(wr * t).toFixed(4)} ${(wg * t).toFixed(4)} ${(wb * t).toFixed(4)} 0 ${(-0.35 * t).toFixed(4)}`;
        f.appendChild(svgEl('feColorMatrix', { in: 'SourceGraphic', type: 'matrix', values: maskVals, result: 'rMask' }));
        if (glow > 0.05) {
          f.appendChild(svgEl('feGaussianBlur', { in: 'rMask', stdDeviation: (4.5 * glow * t).toFixed(2), result: 'rGlow' }));
          f.appendChild(svgEl('feComposite', { in: 'rGlow', in2: 'base', operator: 'over', result: 'baseGlow' }));
          f.appendChild(svgEl('feComposite', { in: 'rMask', in2: 'baseGlow', operator: 'over' }));
        } else {
          f.appendChild(svgEl('feComposite', { in: 'rMask', in2: 'base', operator: 'over' }));
        }
      },
    },
    {
      id: 'oil',
      name: 'Oil Paint',
      group: 'cool',
      tag: 'Painterly',
      desc: 'Lush impressionist brush strokes, rich impasto colour, and fine linen canvas weave.',
      swatch: 'linear-gradient(135deg, #1a243b 0%, #c8643c 48%, #f2c97d 100%)',
      accent: '#f2c97d',
      overlay: true,
      liveGl: true,
      build(f, t) {
        f.appendChild(svgEl('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: (1.35 * t).toFixed(2), result: 'sm' }));
        const tbl = posterTable(9, t * 0.65);
        const ct = svgEl('feComponentTransfer', { in: 'sm', result: 'q' });
        for (const ch of ['feFuncR', 'feFuncG', 'feFuncB']) ct.appendChild(svgEl(ch, { type: 'table', tableValues: tbl }));
        f.appendChild(ct);
        f.appendChild(svgEl('feColorMatrix', { in: 'q', type: 'saturate', values: (1 + 0.45 * t).toFixed(3), result: 'sat' }));
        const m = [
          1.12, 0.02, 0,    0, -0.04,
          0.01, 1.10, 0,    0, -0.04,
          0,    0.01, 1.06, 0, -0.03,
          0,    0,    0,    1,  0,
        ];
        f.appendChild(svgEl('feColorMatrix', { in: 'sat', type: 'matrix', values: mixMatrix(m, t) }));
      },
    },
    {
      id: 'duotone',
      name: 'Risograph',
      group: 'cool',
      tag: 'Duotone',
      desc: 'Indie zine two-ink print in deep cobalt indigo and vibrant coral with soy-ink grain.',
      swatch: 'linear-gradient(135deg, #121b4a 0%, #ff4d6d 55%, #fff3df 100%)',
      accent: '#ff4d6d',
      overlay: true,
      opts: [
        { key: 'dark', type: 'color', label: 'Shadow ink', desc: 'Deep ink colour for shadows.', def: '#121b4a', presets: ['#121b4a', '#1b1138', '#0c2e28', '#380e1c', '#18181b'] },
        { key: 'mid', type: 'color', label: 'Accent ink', desc: 'Vibrant midtone risograph ink.', def: '#ff4d6d', presets: ['#ff4d6d', '#00c2ff', '#ff9f1c', '#22c55e', '#a855f7'] },
      ],
      build(f, t, opts = {}) {
        const lum = [
          0.26, 0.62, 0.12, 0, 0,
          0.26, 0.62, 0.12, 0, 0,
          0.26, 0.62, 0.12, 0, 0,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(lum, t), result: 'mono' }));
        const d = hexToRgb(opts.dark, [0.071, 0.106, 0.290]);
        const m = hexToRgb(opts.mid, [1.000, 0.302, 0.427]);
        const p = [1.000, 0.953, 0.875];
        const ct = svgEl('feComponentTransfer', { in: 'mono' });
        ct.appendChild(svgEl('feFuncR', { type: 'table', tableValues: rampTable([d[0], (d[0] + m[0]) * 0.5, m[0], p[0]], t) }));
        ct.appendChild(svgEl('feFuncG', { type: 'table', tableValues: rampTable([d[1], (d[1] + m[1]) * 0.5, m[1], p[1]], t) }));
        ct.appendChild(svgEl('feFuncB', { type: 'table', tableValues: rampTable([d[2], (d[2] + m[2]) * 0.5, m[2], p[2]], t) }));
        f.appendChild(ct);
      },
    },
    {
      id: 'thermal',
      name: 'Thermal Vision',
      group: 'cool',
      tag: 'Infrared',
      desc: 'Ironbow infrared heat-map palette from midnight indigo shadows to white-hot highlights.',
      swatch: 'linear-gradient(135deg, #0b0630 0%, #9b1d7a 36%, #f96b1f 70%, #fff7c2 100%)',
      accent: '#ff7b29',
      overlay: true,
      build(f, t) {
        const lum = [
          0.25, 0.65, 0.10, 0, 0,
          0.25, 0.65, 0.10, 0, 0,
          0.25, 0.65, 0.10, 0, 0,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(lum, t), result: 'heat' }));
        // 5-stop ironbow thermal ramp: midnight blue -> purple -> crimson -> orange-gold -> white-hot
        const ct = svgEl('feComponentTransfer', { in: 'heat' });
        ct.appendChild(svgEl('feFuncR', { type: 'table', tableValues: rampTable([0.04, 0.38, 0.88, 1.00, 1.00], t) }));
        ct.appendChild(svgEl('feFuncG', { type: 'table', tableValues: rampTable([0.02, 0.05, 0.18, 0.68, 0.98], t) }));
        ct.appendChild(svgEl('feFuncB', { type: 'table', tableValues: rampTable([0.22, 0.56, 0.30, 0.08, 0.84], t) }));
        f.appendChild(ct);
      },
    },
    {
      id: 'lsd',
      name: 'LSD Trip',
      group: 'cool',
      tag: 'Psychedelic',
      desc: 'Breathing liquid distortion, iridescent hue cycling, chromatic dispersion, and kaleidoscopic edge tracers.',
      swatch: 'linear-gradient(135deg, #3b0a7a 0%, #ff1e9c 32%, #00f5d4 66%, #ffe600 100%)',
      accent: '#ff3dc8',
      overlay: true,
      liveGl: true,
      opts: [
        { key: 'warp', type: 'range', label: 'Melt & breathe', desc: 'Organic liquid warping and radial breathing waves.', min: 0, max: 1, step: 0.05, def: 0.65, unit: '%' },
        { key: 'hue', type: 'range', label: 'Colour shift', desc: 'Iridescent hue cycling, prism split, and rainbow edge tracers.', min: 0, max: 1, step: 0.05, def: 0.75, unit: '%' },
        { key: 'speed', type: 'range', label: 'Trip speed', desc: 'Flow speed of the breathing waves and colour cycle (0% freezes).', min: 0, max: 2, step: 0.1, def: 1.0, unit: '%' },
      ],
      build(f, t, opts = {}) {
        const warp = (opts.warp ?? 0.65) * t;
        const hue = (opts.hue ?? 0.75) * t;
        // Prismatic RGB chromatic dispersion (safe GPU primitives — no feTurbulence / feDisplacementMap)
        const dx = ((1.8 + 2.8 * warp) * (0.4 + 0.6 * hue) * t).toFixed(2);
        const dy = ((0.8 + 1.4 * warp) * (0.4 + 0.6 * hue) * t).toFixed(2);
        f.appendChild(svgEl('feColorMatrix', { in: 'SourceGraphic', type: 'matrix', values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', result: 'r' }));
        f.appendChild(svgEl('feOffset', { in: 'r', dx, dy, result: 'rOff' }));
        f.appendChild(svgEl('feColorMatrix', { in: 'SourceGraphic', type: 'matrix', values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', result: 'g' }));
        f.appendChild(svgEl('feColorMatrix', { in: 'SourceGraphic', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', result: 'b' }));
        f.appendChild(svgEl('feOffset', { in: 'b', dx: '-' + dx, dy: '-' + dy, result: 'bOff' }));
        f.appendChild(svgEl('feBlend', { in: 'rOff', in2: 'g', mode: 'screen', result: 'rg' }));
        f.appendChild(svgEl('feBlend', { in: 'rg', in2: 'bOff', mode: 'screen', result: 'rgb' }));
        if (hue > 0.005) {
          f.appendChild(svgEl('feColorMatrix', { in: 'rgb', type: 'hueRotate', values: (hue * 65).toFixed(1), result: 'hued' }));
          f.appendChild(svgEl('feColorMatrix', { in: 'hued', type: 'saturate', values: (1 + 0.85 * hue).toFixed(3), result: 'sat' }));
          const g = 0.38 * hue;
          f.appendChild(svgEl('feColorMatrix', {
            in: 'sat', type: 'matrix',
            values: `${(g * 1.15).toFixed(4)} 0 0 0 -0.18  0 ${(g * 0.95).toFixed(4)} 0 0 -0.18  0 0 ${(g * 1.25).toFixed(4)} 0 -0.18  0 0 0 1 0`,
            result: 'hi',
          }));
          f.appendChild(svgEl('feGaussianBlur', { in: 'hi', stdDeviation: (4.2 * t).toFixed(2), result: 'gl' }));
          f.appendChild(svgEl('feBlend', { in: 'sat', in2: 'gl', mode: 'screen' }));
        }
      },
    },
  ];

  // ---- In-app GPU WebGL shader engine (Live GL shaders + fast WebGL path for Surf & Media video) ----
  // Renders all shaders with lazy-compiled branch-free GLSL, 1/8-res separable bloom, frame deduplication
  // (requestVideoFrameCallback / preload onGpuFrame), shared <webview> capture, and source-capped resolution.
  const motionEngine = (() => {
    const ID3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const ZERO3 = [0, 0, 0];
    const LIVE_GL_IDS = new Set(['pixel', 'lowres', 'motionpixel', 'censored', 'halftone', 'sketch', 'manga', 'superhot', 'oil', 'lsd']);

    function mixArr(a, b, t) {
      const out = new Float32Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * t;
      return out;
    }

    function getGlParams(id, t, opts = {}) {
      const p = {
        id: (!id || id === 'off' || t <= 0.005) ? 'off' : id,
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

    const VERT = `
      attribute vec2 a_pos;
      varying vec2 v_uv;
      void main() {
        v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;
    const BLOOM_EXTRACT = `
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
    const DETECT = `
      precision mediump float;
      uniform sampler2D u_tex;
      uniform sampler2D u_prevTex;
      uniform sampler2D u_prevMask;
      uniform vec2 u_step;
      uniform float u_decay;
      uniform float u_hasDiff;
      varying vec2 v_uv;

      float frameDiff(vec2 uv) {
        vec3 d = abs(texture2D(u_tex, uv).rgb - texture2D(u_prevTex, uv).rgb);
        return max(d.r, max(d.g, d.b)) * 0.65 + (d.r + d.g + d.b) * 0.117;
      }

      void main() {
        float raw = 0.0;
        if (u_hasDiff > 0.5) {
          float diff = frameDiff(v_uv);
          diff = max(diff, frameDiff(clamp(v_uv + vec2( u_step.x, 0.0), 0.0, 1.0)));
          diff = max(diff, frameDiff(clamp(v_uv + vec2(-u_step.x, 0.0), 0.0, 1.0)));
          diff = max(diff, frameDiff(clamp(v_uv + vec2(0.0,  u_step.y), 0.0, 1.0)));
          diff = max(diff, frameDiff(clamp(v_uv + vec2(0.0, -u_step.y), 0.0, 1.0)));
          raw = smoothstep(0.030, 0.115, diff);
        }
        float prev = texture2D(u_prevMask, vec2(v_uv.x, 1.0 - v_uv.y)).r * u_decay;
        float m = max(raw, prev);
        gl_FragColor = vec4(m, m, m, 1.0);
      }
    `;
    const BLUR = `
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
    const COMP = `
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
        if (mask <= 0.004) {
          gl_FragColor = vec4(0.0);
          return;
        }
        vec3 pix = texture2D(u_tex, blockUv).rgb;
        vec2 cell = fract(uv * grid);
        float edge = (1.0 - smoothstep(0.0, 0.09, min(cell.x, cell.y))) * 0.14;
        pix = mix(pix, pix * 0.84, edge * mask);
        gl_FragColor = vec4(pix * mask, mask);
      }
    `;
    const SUPERHOT_MASK = `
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
    const OIL_H = `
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
    const OIL_SEP = `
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
    const CENSOR_BLOCK = `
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

    const SINGLE_FRAGS = {
      pixel: `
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
          c = clamp(applySat(c, 1.0 + 0.14 * u_strength), 0.0, 1.0);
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
      `,
      lowres: `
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
      `,
      flat: `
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
      `,
      censored: `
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
      `,
      halftone: `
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
      `,
      sketch: `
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
      `,
      manga: `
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
      `,
      superhot: `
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
      `,
      // Fallback single-pass 25-tap Kuwahara filter (used only if RGBA16F separable FBO is unavailable)
      oil: `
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
      `,
      duotone: `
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
      `,
      thermal: `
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
      `,
      lsd: `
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

          // 1. Domain-warped organic liquid flow + radial breathing (inversesqrt, no atan)
          vec2 p1 = centered.yx * vec2(7.5, 7.2) + vec2(t * 1.15, -t * 1.05);
          vec2 w1 = sin(p1 + vec2(0.0, 1.5708));
          vec2 w2 = sin(centered.yx * vec2(16.0, 15.0) + centered * vec2(9.0, -9.5) + vec2(-t * 1.7, t * 1.6) + w1 * 0.65 + vec2(0.0, 1.5708)) * 0.35;
          float petal = dir.x * dir.y * 2.0;
          float breatheWave = sin(r * 11.0 - t * 1.6 + petal * 1.2);
          vec2 flow = (w1 + w2) * 0.0115 + dir * (breatheWave * 0.0055);
          vec2 wUv = uv + flow * warpAmt;

          // 2. 3 texture taps total (CLAMP_TO_EDGE handles bounds in hardware)
          vec2 disp = (vec2(-flow.y, flow.x) * 0.85 + (uv - 0.5) * 0.012) * (0.35 + 0.85 * hueAmt) * u_strength;
          vec3 sR = texture2D(u_tex, wUv + disp).rgb;
          vec3 sG = texture2D(u_tex, wUv).rgb;
          vec3 sB = texture2D(u_tex, wUv - disp).rgb;
          vec3 col = vec3(sR.r, sG.g, sB.b);
          col = mix(col, max(col, (sR + sB) * 0.48), 0.24 * u_strength);

          // 3. Iridescent hue rotation & edge-reactive rainbow shimmer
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
      `,
    };

    function buildMainFrag(id) {
      if (id === 'oil' && oilFloatSupported) return OIL_SEP;
      if (SINGLE_FRAGS[id]) return SINGLE_FRAGS[id];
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

    let active = false;
    let mode = '';
    let isLiveGl = false;
    let baseOverlay = false;
    let curScope = 'all';
    let glEngaged = false;
    let strength = 1;
    let curParams = getGlParams('off', 1);
    let paramsRev = 1;
    let paramsDirty = false;
    let canvas = null;
    let gl = null;
    let progDetect = null, progBlur = null, progComp = null, progExtract = null;
    let locD = null, locB = null, locC = null, locE = null;
    let progSuperhotMask = null, locSuperhotMask = null;
    let progOilH = null, locOilH = null;
    let oilFbo = null, oilTex = null, oilW = 0, oilH = 0, oilFloatSupported = null;
    let progCensorBlock = null, locCensorBlock = null;
    let censorFbo = null, censorTex = null, censorW = 0, censorH = 0;
    const singleProgs = new Map();
    let curTex = null, prevTex = null;
    let curW = 0, curH = 0, prevW = 0, prevH = 0;
    let hasCur = false, hasPrev = false;
    let fbo0 = null, tex0 = null, fbo1 = null, tex1 = null;
    let fboTmp = null, texTmp = null, fboOut = null, texOut = null;
    let mw = 0, mh = 0, ping = 0;
    let bloomFboA = null, bloomTexA = null, bloomFboB = null, bloomTexB = null;
    let bloomW = 0, bloomH = 0;
    let lastExtractRev = -1;
    let lastMainProg = null, lastMainRev = -1, lastMainResW = 0, lastMainResH = 0, lastMainCurW = 0, lastMainCurH = 0;
    let lastSource = null;
    let lastFrameAt = 0;
    let lastDecayAt = 0;
    let lastLsdDrawAt = 0;
    let rafId = 0;
    let idleTimer = 0;
    let rectL = 0, rectT = 0, rectW = 0, rectH = 0;
    // Cached DOM refs & bounding rect to avoid per-frame DOM queries and forced layout syncs
    let elSysFx = null, elWebStream = null, elWebMirror = null, elWebGpu = null, elVideo = null;
    let rectCacheEl = null, rectCacheAt = 0, rectCacheVal = null, rectCacheVw = 0, rectCacheVh = 0;
    const HEAVY_SHADERS = new Set(['oil', 'halftone', 'flat', 'sketch', 'manga', 'superhot', 'lsd']);
    const getSysFx = () => (elSysFx && elSysFx.isConnected ? elSysFx : (elSysFx = document.getElementById('sysShaderFx')));
    const getByIdCached = (cur, id) => (cur && cur.isConnected ? cur : document.getElementById(id));
    function invalidateRectCache() { rectCacheAt = 0; rectCacheEl = null; rectCacheVal = null; }
    window.addEventListener('resize', () => { invalidateRectCache(); wake(); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

    // Frame deduplication state
    let gpuFrameSeq = 0;
    let lastGpuFrameSeq = -1;
    let lastVidSeq = -1;
    const vidWatch = new WeakMap(); // HTMLVideoElement -> { seq, active, lastT, lastF }

    if (window.drift && typeof window.drift.onGpuFrame === 'function') {
      window.drift.onGpuFrame(() => { gpuFrameSeq++; });
    }

    function watchVideo(el) {
      if (!el) return null;
      let m = vidWatch.get(el);
      if (!m) {
        m = { seq: 0, active: false, lastT: -1, lastF: -1 };
        vidWatch.set(el, m);
      }
      if (typeof el.requestVideoFrameCallback === 'function') {
        if (!m.active) {
          m.active = true;
          const onF = () => {
            m.seq++;
            if (active && el.isConnected && (el.srcObject || !el.paused)) {
              el.requestVideoFrameCallback(onF);
            } else {
              m.active = false;
            }
          };
          el.requestVideoFrameCallback(onF);
        }
      } else {
        const q = typeof el.getVideoPlaybackQuality === 'function' ? el.getVideoPlaybackQuality() : null;
        const f = q ? q.totalVideoFrames : -1;
        const t = el.currentTime || 0;
        if (f !== m.lastF || t !== m.lastT) {
          m.lastF = f;
          m.lastT = t;
          m.seq++;
        }
      }
      return m;
    }

    // Live capture for local Surf <webview class="web on"> tabs.
    // Reuses window.driftWebCapture (shared with Surf mirroring in app.js) so there is never a duplicate capture.
    let wvTarget = null;
    let wvStream = null;
    let wvOwnedStream = null;
    let wvVid = null;
    let wvBusy = false;
    let wvHeld = false;
    let wvUnsub = null;
    let wvGen = 0;
    let wvRetryAt = 0;

    function attachWvStream(st) {
      wvStream = st || null;
      if (!wvStream) {
        if (wvVid) wvVid.srcObject = null;
        return;
      }
      if (!wvVid) {
        wvVid = document.createElement('video');
        wvVid.muted = true;
        wvVid.playsInline = true;
        wvVid.autoplay = true;
      }
      if (wvVid.srcObject !== wvStream) {
        wvVid.srcObject = wvStream;
        wvVid.play().catch(() => {});
      }
    }

    function stopWvCapture() {
      wvGen++;
      wvTarget = null;
      wvBusy = false;
      wvRetryAt = 0;
      if (wvUnsub) { wvUnsub(); wvUnsub = null; }
      if (wvHeld && window.driftWebCapture) {
        wvHeld = false;
        window.driftWebCapture.release();
      }
      if (wvOwnedStream) {
        for (const t of wvOwnedStream.getTracks()) { try { t.stop(); } catch {} }
        wvOwnedStream = null;
      }
      wvStream = null;
      if (wvVid) wvVid.srcObject = null;
    }

    function ensureWvCapture(wv) {
      if (wvTarget === wv && (wvStream || wvBusy)) return;
      if (wvTarget !== wv) {
        stopWvCapture();
        wvTarget = wv;
      }
      const now = performance.now();
      if (wvBusy || now < wvRetryAt) return;
      if (window.driftWebCapture) {
        if (!wvUnsub) {
          wvUnsub = window.driftWebCapture.onChange((st) => {
            if (!active || wvTarget !== wv) return;
            attachWvStream(st);
            if (!st) {
              if (wvHeld) { wvHeld = false; window.driftWebCapture.release(); }
              wvRetryAt = performance.now() + 250;
            }
          });
        }
        const existing = window.driftWebCapture.stream();
        if (existing) {
          if (!wvHeld) {
            wvHeld = true;
            window.driftWebCapture.acquire();
          }
          attachWvStream(existing);
          return;
        }
        if (!wvHeld) {
          wvHeld = true;
          wvBusy = true;
          const g = ++wvGen;
          window.driftWebCapture.acquire().then((st) => {
            if (!active || g !== wvGen || wvTarget !== wv) return;
            wvBusy = false;
            if (st) {
              attachWvStream(st);
            } else {
              if (wvHeld) { wvHeld = false; window.driftWebCapture.release(); }
              wvRetryAt = performance.now() + 350;
            }
          }).catch(() => {
            if (g === wvGen) {
              wvBusy = false;
              if (wvHeld) { wvHeld = false; window.driftWebCapture.release(); }
              wvRetryAt = performance.now() + 350;
            }
          });
        }
        return;
      }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') return;
      wvBusy = true;
      const g = ++wvGen;
      navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 } },
        audio: false,
      }).then((st) => {
        if (!active || g !== wvGen || wvTarget !== wv) {
          for (const t of st.getTracks()) { try { t.stop(); } catch {} }
          return;
        }
        wvBusy = false;
        wvOwnedStream = st;
        const track = st.getVideoTracks()[0];
        if (track) {
          track.contentHint = 'motion';
          track.addEventListener('ended', () => {
            if (g !== wvGen) return;
            wvOwnedStream = null;
            attachWvStream(null);
            wvRetryAt = performance.now() + 250;
          });
        }
        attachWvStream(st);
      }).catch(() => {
        if (g === wvGen) {
          wvBusy = false;
          wvRetryAt = performance.now() + 350;
        }
      });
    }

    function setGlEngaged(on) {
      const want = !!(active && on);
      if (want === glEngaged) return;
      glEngaged = want;
      const root = document.documentElement;
      const fx = getSysFx();
      root.dataset.sysShaderGl = want ? '1' : '0';
      if (canvas) canvas.hidden = !want;
      if (fx && active) {
        if (want) {
          fx.className = `sh-fx sh-${mode} sh-live-gl sh-scope-${curScope}`;
          fx.hidden = false;
        } else {
          fx.className = baseOverlay ? `sh-fx sh-${mode} sh-scope-${curScope}` : '';
          fx.hidden = !baseOverlay;
        }
      }
    }

    // Match the centered picture, including any part cropped by object-fit: cover.
    function cachedRect(el, isVideo) {
      const now = performance.now();
      const vw = isVideo ? (el.videoWidth || 0) : 0;
      const vh = isVideo ? (el.videoHeight || 0) : 0;
      if (rectCacheEl === el && rectCacheVal && now - rectCacheAt < 200 && vw === rectCacheVw && vh === rectCacheVh) {
        return rectCacheVal;
      }
      const r = el.getBoundingClientRect();
      let out = r;
      if (isVideo) {
        const fit = el.style.objectFit || 'contain'; // Surf streams use contain via CSS.
        if (fit !== 'fill' && vw && vh && r.width >= 2 && r.height >= 2) {
          const k = (fit === 'cover' ? Math.max : Math.min)(r.width / vw, r.height / vh);
          const w = vw * k, h = vh * k;
          out = {
            left: r.left + (r.width - w) * 0.5,
            top: r.top + (r.height - h) * 0.5,
            width: w,
            height: h,
          };
        }
      }
      rectCacheEl = el;
      rectCacheAt = now;
      rectCacheVw = vw;
      rectCacheVh = vh;
      rectCacheVal = out;
      return out;
    }
    function videoRect(el) { return cachedRect(el, true); }

    function applyCanvasRect(r) {
      if (!canvas) return { winW: 1, winH: 1 };
      const l = r ? r.left : 0;
      const t = r ? r.top : 0;
      const w = Math.max(1, r ? r.width : (window.innerWidth || 1));
      const h = Math.max(1, r ? r.height : (window.innerHeight || 1));
      if (Math.abs(l - rectL) > 0.5 || Math.abs(t - rectT) > 0.5 || Math.abs(w - rectW) > 0.5 || Math.abs(h - rectH) > 0.5) {
        rectL = l; rectT = t; rectW = w; rectH = h;
        canvas.style.left = l + 'px';
        canvas.style.top = t + 'px';
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
      }
      return { winW: w, winH: h };
    }

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        throw new Error('Shader compile failed');
      }
      return s;
    }

    function link(vs, fs) {
      const p = gl.createProgram();
      const s1 = compile(gl.VERTEX_SHADER, vs);
      const s2 = compile(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, s1);
      gl.attachShader(p, s2);
      gl.bindAttribLocation(p, 0, 'a_pos');
      gl.linkProgram(p);
      gl.deleteShader(s1);
      gl.deleteShader(s2);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        gl.deleteProgram(p);
        throw new Error('Program link failed');
      }
      return p;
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

    function clearFbo(fbo, w, h) {
      if (!gl || !fbo) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    function resetHistory() {
      hasCur = false;
      hasPrev = false;
      lastSource = null;
      lastGpuFrameSeq = -1;
      lastVidSeq = -1;
      lastFrameAt = 0;
      lastDecayAt = 0;
      ping = 0;
      if (gl && !gl.isContextLost()) {
        if (mw > 0 && mh > 0) {
          clearFbo(fbo0, mw, mh);
          clearFbo(fbo1, mw, mh);
          clearFbo(fboTmp, mw, mh);
          clearFbo(fboOut, mw, mh);
        }
        if (canvas && canvas.width > 0 && canvas.height > 0) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      }
    }

    function dropGlState() {
      gl = null;
      progDetect = progBlur = progComp = progExtract = null;
      locD = locB = locC = locE = null;
      progSuperhotMask = locSuperhotMask = null;
      progOilH = locOilH = null;
      oilFbo = oilTex = null;
      oilW = oilH = 0;
      oilFloatSupported = null;
      progCensorBlock = locCensorBlock = null;
      censorFbo = censorTex = null;
      censorW = censorH = 0;
      singleProgs.clear();
      curTex = prevTex = null;
      tex0 = tex1 = texTmp = texOut = null;
      fbo0 = fbo1 = fboTmp = fboOut = null;
      bloomFboA = bloomFboB = bloomTexA = bloomTexB = null;
      bloomW = bloomH = mw = mh = curW = curH = prevW = prevH = 0;
      lastExtractRev = -1;
      lastMainProg = null;
      lastMainRev = -1;
      lastMainResW = lastMainResH = lastMainCurW = lastMainCurH = 0;
      hasCur = hasPrev = false;
      lastSource = null;
    }

    function ensureInit(fx) {
      if (gl && !gl.isContextLost() && canvas && canvas.parentNode === fx) return true;
      if (gl && gl.isContextLost()) dropGlState();
      if (!fx) return false;
      if (!canvas) {
        canvas = document.getElementById('sysShaderMotion') || document.createElement('canvas');
        canvas.id = 'sysShaderMotion';
        canvas.hidden = !glEngaged;
        canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          dropGlState();
          setGlEngaged(false);
        });
        canvas.addEventListener('webglcontextrestored', () => {
          dropGlState();
          paramsDirty = true;
        });
      }
      if (canvas.parentNode !== fx) fx.appendChild(canvas);
      if (gl) return true;
      const opts = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
      gl = canvas.getContext('webgl2', opts) || canvas.getContext('webgl', opts);
      if (!gl) return false;
      try {
        progDetect = link(VERT, DETECT);
        progBlur = link(VERT, BLUR);
        progComp = link(VERT, COMP);
        progExtract = link(VERT, BLOOM_EXTRACT);
      } catch {
        gl = null;
        return false;
      }
      const u = (p, ks) => Object.fromEntries(ks.map((k) => [k, gl.getUniformLocation(p, k)]));
      locD = u(progDetect, ['u_tex', 'u_prevTex', 'u_prevMask', 'u_step', 'u_decay', 'u_hasDiff']);
      locB = u(progBlur, ['u_tex', 'u_step']);
      locC = u(progComp, ['u_tex', 'u_motion', 'u_res', 'u_opt1', 'u_strength']);
      locE = u(progExtract, ['u_tex', 'u_mat', 'u_off', 'u_sat', 'u_satBeforeMat', 'u_bloomGain', 'u_bloomCut']);

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      curTex = makeTex();
      prevTex = makeTex();
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      return true;
    }

    function ensureBloomBuffers(cw, ch) {
      let bw = Math.max(2, Math.round(cw * 0.125));
      let bh = Math.max(2, Math.round(ch * 0.125));
      const maxDim = 480;
      if (bw > maxDim || bh > maxDim) {
        const s = maxDim / Math.max(bw, bh);
        bw = Math.max(2, Math.round(bw * s));
        bh = Math.max(2, Math.round(bh * s));
      }
      if (bw === bloomW && bh === bloomH && bloomFboA && bloomFboB) return;
      bloomW = bw;
      bloomH = bh;
      if (!bloomTexA) bloomTexA = makeTex();
      if (!bloomTexB) bloomTexB = makeTex();
      if (!bloomFboA) bloomFboA = gl.createFramebuffer();
      if (!bloomFboB) bloomFboB = gl.createFramebuffer();
      for (const [f, t] of [[bloomFboA, bloomTexA], [bloomFboB, bloomTexB]]) {
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, bw, bh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function ensureSuperhotMaskProg() {
      if (progSuperhotMask) return;
      progSuperhotMask = link(VERT, SUPERHOT_MASK);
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
        progOilH = link(VERT, OIL_H);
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
        progCensorBlock = link(VERT, CENSOR_BLOCK);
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

    function ensureSize(targetRect, srcW, srcH) {
      const { winW, winH } = applyCanvasRect(targetRect);
      const dpr = window.devicePixelRatio || 1;
      let w = Math.max(1, Math.round(winW * dpr));
      let h = Math.max(1, Math.round(winH * dpr));
      // Never shade above the source texture's own resolution (GPU compositor scales to screen for free)
      if (srcW > 1 && srcH > 1 && (w > srcW || h > srcH)) {
        const s = Math.min(srcW / w, srcH / h);
        w = Math.max(2, Math.round(w * s));
        h = Math.max(2, Math.round(h * s));
      }
      // Cap heavy multi-tap shaders so 4K stays crisp without wasting GPU fill rate
      if (mode === 'oil') {
        const oilScale = Math.min(0.75, 1920 / Math.max(w, h));
        if (oilScale < 1) {
          w = Math.max(2, Math.round(w * oilScale));
          h = Math.max(2, Math.round(h * oilScale));
        }
      } else if (mode === 'lsd' && Math.max(w, h) > 1920) {
        const s = 1920 / Math.max(w, h);
        w = Math.max(2, Math.round(w * s));
        h = Math.max(2, Math.round(h * s));
      } else if (HEAVY_SHADERS.has(mode) && Math.max(w, h) > 2560) {
        const s = 2560 / Math.max(w, h);
        w = Math.max(2, Math.round(w * s));
        h = Math.max(2, Math.round(h * s));
      }
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (mode === 'motionpixel') {
        let nmw = Math.max(2, Math.round(w * 0.125));
        let nmh = Math.max(2, Math.round(h * 0.125));
        const maxDim = 360;
        if (nmw > maxDim || nmh > maxDim) {
          const s = maxDim / Math.max(nmw, nmh);
          nmw = Math.max(2, Math.round(nmw * s));
          nmh = Math.max(2, Math.round(nmh * s));
        }
        if (nmw !== mw || nmh !== mh || !fbo0) {
          mw = nmw;
          mh = nmh;
          if (!tex0) tex0 = makeTex();
          if (!tex1) tex1 = makeTex();
          if (!texTmp) texTmp = makeTex();
          if (!texOut) texOut = makeTex();
          if (!fbo0) fbo0 = gl.createFramebuffer();
          if (!fbo1) fbo1 = gl.createFramebuffer();
          if (!fboTmp) fboTmp = gl.createFramebuffer();
          if (!fboOut) fboOut = gl.createFramebuffer();
          for (const [f, t] of [[fbo0, tex0], [fbo1, tex1], [fboTmp, texTmp], [fboOut, texOut]]) {
            gl.bindTexture(gl.TEXTURE_2D, t);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, mw, mh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, f);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
            gl.viewport(0, 0, mw, mh);
            gl.clearColor(0, 0, 0, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);
          }
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
      }
      return { winW, winH, w, h };
    }

    function runPasses(hasDiff, dt, targetRect) {
      const { winW, winH, w, h } = ensureSize(targetRect, curW, curH);
      const decay = Math.pow(0.01, dt / 0.35);

      const prevMaskTex = ping === 0 ? tex0 : tex1;
      const nextMaskFbo = ping === 0 ? fbo1 : fbo0;
      const nextMaskTex = ping === 0 ? tex1 : tex0;

      gl.viewport(0, 0, mw, mh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, nextMaskFbo);
      gl.useProgram(progDetect);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, curTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, hasPrev ? prevTex : curTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, prevMaskTex);
      gl.uniform1i(locD.u_tex, 0);
      gl.uniform1i(locD.u_prevTex, 1);
      gl.uniform1i(locD.u_prevMask, 2);
      gl.uniform2f(locD.u_step, 0.5 / mw, 0.5 / mh);
      gl.uniform1f(locD.u_decay, decay);
      gl.uniform1f(locD.u_hasDiff, hasDiff ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      ping ^= 1;

      gl.bindFramebuffer(gl.FRAMEBUFFER, fboTmp);
      gl.useProgram(progBlur);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, nextMaskTex);
      gl.uniform1i(locB.u_tex, 0);
      gl.uniform2f(locB.u_step, 1.5 / mw, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fboOut);
      gl.bindTexture(gl.TEXTURE_2D, texTmp);
      gl.uniform2f(locB.u_step, 0.0, 1.5 / mh);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(progComp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, curTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texOut);
      gl.uniform1i(locC.u_tex, 0);
      gl.uniform1i(locC.u_motion, 1);
      const refH = 1080;
      const refW = Math.max(1, refH * (winW / Math.max(1, winH)));
      gl.uniform2f(locC.u_res, refW, refH);
      if (locC.u_opt1) gl.uniform1f(locC.u_opt1, curParams.opt1);
      gl.uniform1f(locC.u_strength, strength);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function getMainEntry(id) {
      let entry = singleProgs.get(id);
      if (entry) return entry;
      const frag = buildMainFrag(id);
      if (!frag) return null;
      let prog;
      try {
        prog = link(VERT, frag);
      } catch {
        return null;
      }
      const names = [
        'u_tex', 'u_bloom', 'u_aux', 'u_auxGrid', 'u_res', 'u_texel', 'u_mat', 'u_off', 'u_sat',
        'u_sharpen', 'u_poster', 'u_chroma', 'u_warp', 'u_colA', 'u_colB',
        'u_opt1', 'u_opt2', 'u_opt3', 'u_time', 'u_strength',
      ];
      entry = { prog, loc: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(prog, n)])) };
      singleProgs.set(id, entry);
      return entry;
    }

    function runSinglePass(targetRect) {
      if (!gl || gl.isContextLost()) return;
      const { winW, winH, w, h } = ensureSize(targetRect, curW, curH);
      const p = curParams;
      const refH = 1080;
      const refW = Math.max(1, refH * (winW / Math.max(1, winH)));
      const useBloom = p.bloomRadius > 0.05 && (p.bloomGain[0] > 0.001 || p.bloomGain[1] > 0.001 || p.bloomGain[2] > 0.001);
      const useSuperhotHalo = mode === 'superhot' && p.opt3 > 0.005;
      let useOilSep = false;
      let censorGridW = 0, censorGridH = 0;

      if (useBloom) {
        ensureBloomBuffers(w, h);
        gl.viewport(0, 0, bloomW, bloomH);

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA);
        gl.useProgram(progExtract);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, curTex);
        if (lastExtractRev !== paramsRev) {
          lastExtractRev = paramsRev;
          gl.uniform1i(locE.u_tex, 0);
          gl.uniformMatrix3fv(locE.u_mat, false, p.mat);
          gl.uniform3fv(locE.u_off, p.off);
          gl.uniform1f(locE.u_sat, p.sat);
          gl.uniform1f(locE.u_satBeforeMat, p.satBeforeMat ? 1.0 : 0.0);
          gl.uniform3fv(locE.u_bloomGain, p.bloomGain);
          gl.uniform1f(locE.u_bloomCut, p.bloomCut);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        const stepScale = Math.max(0.55, p.bloomRadius * 0.42);

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboB);
        gl.useProgram(progBlur);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, bloomTexA);
        gl.uniform1i(locB.u_tex, 0);
        gl.uniform2f(locB.u_step, stepScale / refW, 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA);
        gl.bindTexture(gl.TEXTURE_2D, bloomTexB);
        gl.uniform2f(locB.u_step, 0.0, stepScale / refH);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else if (useSuperhotHalo) {
        ensureBloomBuffers(w, h);
        ensureSuperhotMaskProg();
        gl.viewport(0, 0, bloomW, bloomH);

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA);
        gl.useProgram(progSuperhotMask);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, curTex);
        gl.uniform1i(locSuperhotMask.u_tex, 0);
        gl.uniform3fv(locSuperhotMask.u_colB, p.colB);
        gl.uniform1f(locSuperhotMask.u_opt2, p.opt2);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboB);
        gl.useProgram(progBlur);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, bloomTexA);
        gl.uniform1i(locB.u_tex, 0);
        gl.uniform2f(locB.u_step, 2.2 / refW, 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA);
        gl.bindTexture(gl.TEXTURE_2D, bloomTexB);
        gl.uniform2f(locB.u_step, 0.0, 2.2 / refH);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else if (mode === 'oil') {
        useOilSep = ensureOilBuffers(w, h);
        if (useOilSep) {
          const texelScale = Math.max(1, curH / 1080);
          const stepX = (texelScale / Math.max(1, curW)) * (1.0 + 0.8 * p.strength);
          gl.viewport(0, 0, w, h);
          gl.bindFramebuffer(gl.FRAMEBUFFER, oilFbo);
          gl.useProgram(progOilH);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, curTex);
          gl.uniform1i(locOilH.u_tex, 0);
          gl.uniform1f(locOilH.u_stepX, stepX);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      } else if (mode === 'censored') {
        const maxB = p.opt1 > 4.0 ? p.opt1 : 34.0;
        const blockSize = 10.0 + (maxB - 10.0) * p.strength;
        censorGridW = Math.max(1, Math.round(refW / blockSize));
        censorGridH = Math.max(1, Math.round(refH / blockSize));
        ensureCensorBuffers(censorGridW, censorGridH);
        gl.viewport(0, 0, censorGridW, censorGridH);
        gl.bindFramebuffer(gl.FRAMEBUFFER, censorFbo);
        gl.useProgram(progCensorBlock);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, curTex);
        gl.uniform1i(locCensorBlock.u_tex, 0);
        gl.uniform2f(locCensorBlock.u_step, 1.0 / censorGridW, 1.0 / censorGridH);
        gl.uniform1f(locCensorBlock.u_opt2, p.opt2);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      const entry = getMainEntry(mode);
      if (!entry) return;
      const { prog, loc } = entry;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, curTex);
      if (loc.u_bloom) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, (useBloom || useSuperhotHalo) ? bloomTexA : curTex);
      }
      if (loc.u_aux) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, useOilSep ? oilTex : (censorGridW > 0 ? censorTex : curTex));
      }
      const progChanged = prog !== lastMainProg;
      if (progChanged || lastMainRev !== paramsRev) {
        lastMainProg = prog;
        lastMainRev = paramsRev;
        gl.uniform1i(loc.u_tex, 0);
        if (loc.u_bloom) gl.uniform1i(loc.u_bloom, 1);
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
      if (progChanged || lastMainCurW !== curW || lastMainCurH !== curH) {
        lastMainCurW = curW;
        lastMainCurH = curH;
        const texelScale = Math.max(1, curH / 1080);
        if (loc.u_texel) gl.uniform2f(loc.u_texel, texelScale / Math.max(1, curW), texelScale / Math.max(1, curH));
      }
      if (loc.u_time) gl.uniform1f(loc.u_time, (Date.now() % 86400000) * 0.001);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (mode === 'lsd') lastLsdDrawAt = performance.now();
    }

    function pushSource(src, targetRect, upload = true) {
      if (!active || !src) return;
      const fx = getSysFx();
      if (!ensureInit(fx)) return;
      const sw = src.videoWidth || src.width || 0;
      const sh = src.videoHeight || src.height || 0;
      if (sw < 2 || sh < 2) return;
      if (lastSource !== src) {
        resetHistory();
        lastSource = src;
        upload = true;
      }
      if (upload) {
        if (mode === 'motionpixel' && hasCur) {
          const t = prevTex; prevTex = curTex; curTex = t;
          const tw = prevW, th = prevH; prevW = curW; prevH = curH; curW = tw; curH = th;
          hasPrev = true;
        }
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, curTex);
        try {
          if (sw === curW && sh === curH) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
          } else {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
            curW = sw;
            curH = sh;
          }
        } catch {
          return;
        }
        hasCur = true;
      }
      if (!hasCur) return;
      paramsDirty = false;
      setGlEngaged(true);
      const now = performance.now();
      const dt = lastFrameAt > 0 ? Math.max(0.004, Math.min(0.1, (now - lastFrameAt) / 1000)) : 1 / 60;
      if (upload) {
        lastFrameAt = now;
        lastDecayAt = now;
      }
      if (mode === 'motionpixel') {
        runPasses(upload && hasPrev && curW === prevW && curH === prevH, dt, targetRect);
      } else {
        runSinglePass(targetRect);
      }
    }

    function lsdReadyToDraw(now) {
      const capFps = Math.max(24, Math.min(60, (window.driftFrame && window.driftFrame.fps ? window.driftFrame.fps() : 60) || 60));
      return now - lastLsdDrawAt >= (1000 / capFps) - 2;
    }

    function pushVideo(el, rect) {
      const m = watchVideo(el);
      const isNewSource = lastSource !== el;
      const hasNewFrame = !m || m.seq !== lastVidSeq || isNewSource;
      if (!hasNewFrame && !paramsDirty) {
        if (mode === 'lsd' && curParams.opt3 > 0.001 && hasCur && glEngaged) {
          if (lsdReadyToDraw(performance.now())) runSinglePass(rect);
          else applyCanvasRect(rect);
        } else {
          applyCanvasRect(rect);
        }
        return;
      }
      if (m) lastVidSeq = m.seq;
      pushSource(el, rect, hasNewFrame);
    }

    function scheduleNext(fast) {
      if (!active) return;
      if (fast) {
        if (idleTimer) { clearTimeout(idleTimer); idleTimer = 0; }
        if (!rafId) rafId = requestAnimationFrame(tick);
      } else {
        if (!rafId && !idleTimer) {
          idleTimer = setTimeout(() => { idleTimer = 0; if (active && !rafId) tick(); }, 250);
        }
      }
    }

    function wake() {
      if (!active) return;
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = 0; }
      if (!rafId) rafId = requestAnimationFrame(tick);
    }

    function tick() {
      rafId = 0;
      if (!active) return;
      if (document.hidden || (window.driftFrame && window.driftFrame.covered && window.driftFrame.covered())) { scheduleNext(false); return; }

      // 1. Surf views (hub stream, local mirror, GPU offscreen canvas, or active <webview>)
      elWebStream = getByIdCached(elWebStream, 'webStream');
      if (elWebStream && !elWebStream.classList.contains('parked') && elWebStream.readyState >= 2 && elWebStream.videoWidth > 0) {
        if (gameOvWanted) setGameOverlayWanted(false);
        if (wvStream || wvTarget) stopWvCapture();
        pushVideo(elWebStream, videoRect(elWebStream));
        scheduleNext(true);
        return;
      }
      elWebMirror = getByIdCached(elWebMirror, 'webMirror');
      if (elWebMirror && elWebMirror.readyState >= 2 && elWebMirror.videoWidth > 0) {
        if (gameOvWanted) setGameOverlayWanted(false);
        if (wvStream || wvTarget) stopWvCapture();
        pushVideo(elWebMirror, videoRect(elWebMirror));
        scheduleNext(true);
        return;
      }
      elWebGpu = getByIdCached(elWebGpu, 'webGpu');
      if (elWebGpu && elWebGpu.width > 1 && elWebGpu.height > 1) {
        if (gameOvWanted) setGameOverlayWanted(false);
        if (wvStream || wvTarget) stopWvCapture();
        const rect = cachedRect(elWebGpu, false);
        const isNewSource = lastSource !== elWebGpu;
        const hasNewFrame = isNewSource || gpuFrameSeq !== lastGpuFrameSeq;
        if (hasNewFrame || paramsDirty) {
          lastGpuFrameSeq = gpuFrameSeq;
          pushSource(elWebGpu, rect, hasNewFrame);
        } else if (mode === 'lsd' && curParams.opt3 > 0.001 && hasCur && glEngaged) {
          if (lsdReadyToDraw(performance.now())) runSinglePass(rect);
          else applyCanvasRect(rect);
        } else {
          applyCanvasRect(rect);
        }
        scheduleNext(true);
        return;
      }
      const wv = document.body.classList.contains('web') ? document.querySelector('webview.web.on') : null;
      if (wv) {
        if (gameOvWanted) setGameOverlayWanted(false);
        ensureWvCapture(wv);
        if (wvVid && wvStream && wvVid.readyState >= 2 && wvVid.videoWidth > 0) {
          pushVideo(wvVid, cachedRect(wv, false));
        }
        scheduleNext(true);
        return;
      } else if (wvStream || wvTarget) {
        stopWvCapture();
      }

      // 2. Media video player (#v)
      elVideo = getByIdCached(elVideo, 'v');
      const vidShown = !!(elVideo && !elVideo.hidden && elVideo.style.display !== 'none');
      const vidVisible = !!(vidShown && elVideo.readyState >= 2 && elVideo.videoWidth > 0);
      if (vidVisible && (!elVideo.paused || mode !== 'motionpixel')) {
        if (gameOvWanted) setGameOverlayWanted(false);
        pushVideo(elVideo, videoRect(elVideo));
        scheduleNext(!elVideo.paused || (mode === 'lsd' && curParams.opt3 > 0.001));
        return;
      }
      // Keep the shader canvas alive seamlessly across brief video seeks (readyState dips to 1) instead of flashing unshaded video
      if (vidShown && elVideo.seeking && hasCur && lastSource === elVideo && glEngaged) {
        if (mode === 'lsd' && curParams.opt3 > 0.001 && lsdReadyToDraw(performance.now())) {
          runSinglePass(videoRect(elVideo));
        }
        scheduleNext(true);
        return;
      }

      // No Surf or Media video active: drop any stale Surf/video frame left on #sysShaderMotion
      // (e.g. switching from Surf to Media with Dashboard open or a paused video).
      if (lastSource && lastSource.id !== 'c') {
        if (glEngaged) setGlEngaged(false);
        resetHistory();
      }

      // No Surf or Media video active: built-in games and Media music/artwork screens use the
      // child WebGL shader overlay (with SVG+CSS fallback) so #sysShaderMotion never covers them.
      if (isDomStageActive()) {
        if (glEngaged) {
          setGlEngaged(false);
          resetHistory();
        }
        setGameOverlayWanted(isLiveGl);
        scheduleNext(false);
        return;
      }
      if (gameOvWanted) setGameOverlayWanted(false);

      // No Surf or Media video active: non-liveGl shaders hand back to the SVG+CSS pipeline
      if (!isLiveGl) {
        if (glEngaged) {
          setGlEngaged(false);
          resetHistory();
        }
        scheduleNext(false);
        return;
      }

      // 3. For Motion Pixel: smoothly decay remaining blocks away when motion/frames stop
      if (mode === 'motionpixel') {
        const now = performance.now();
        if (hasCur && lastFrameAt > 0 && now - lastFrameAt > 45 && now - lastFrameAt < 650) {
          const dt = lastDecayAt > 0 ? Math.max(0.004, Math.min(0.1, (now - lastDecayAt) / 1000)) : 1 / 60;
          lastDecayAt = now;
          runPasses(false, dt, rectW > 0 ? { left: rectL, top: rectT, width: rectW, height: rectH } : null);
          scheduleNext(true);
          return;
        } else if (hasCur && lastFrameAt > 0 && now - lastFrameAt >= 650 && lastDecayAt > 0) {
          lastDecayAt = 0;
          if (gl && canvas) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
          }
        }
        scheduleNext(hasCur && lastFrameAt > 0 && now - lastFrameAt < 650);
        return;
      } else if (mode === 'lsd' && curParams.opt3 > 0.001 && hasCur && glEngaged && !document.body.classList.contains('dash-open')) {
        const now = performance.now();
        if (now - lastFrameAt > 28 && lsdReadyToDraw(now)) {
          runSinglePass(rectW > 0 ? { left: rectL, top: rectT, width: rectW, height: rectH } : null);
        }
        scheduleNext(true);
        return;
      }
      scheduleNext(false);
    }

    return {
      set(shaderId, amt, fx, opts = {}) {
        const nextMode = shaderId || '';
        const on = !!nextMode;
        const modeChanged = nextMode !== mode;
        mode = nextMode;
        isLiveGl = !!opts.liveGl;
        baseOverlay = !!opts.overlay;
        curScope = opts.scope || 'all';
        strength = amt;
        curParams = getGlParams(mode, strength, opts.opts || {});
        paramsRev++;
        paramsDirty = true;

        const gameUp = isDomStageActive();
        setGameOverlayWanted(on && isLiveGl && gameUp);
        if (on && !active) {
          active = true;
          ensureInit(fx);
          resetHistory();
          setGlEngaged(isLiveGl && !gameUp);
          wake();
        } else if (on && active) {
          ensureInit(fx);
          if (modeChanged && mode === 'motionpixel') resetHistory();
          if (isLiveGl) setGlEngaged(!gameUp);
          if (glEngaged && fx) {
            fx.className = `sh-fx sh-${mode} sh-live-gl sh-scope-${curScope}`;
            fx.hidden = false;
          }
          if (hasCur && glEngaged && mode !== 'motionpixel') {
            paramsDirty = false;
            runSinglePass(rectW > 0 ? { left: rectL, top: rectT, width: rectW, height: rectH } : null);
          }
          wake();
        } else if (!on && active) {
          active = false;
          if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
          if (idleTimer) { clearTimeout(idleTimer); idleTimer = 0; }
          stopWvCapture();
          setGlEngaged(false);
          resetHistory();
          if (canvas) canvas.hidden = true;
        }
      },
      onSceneFrame(src) {
        if (!active || !isLiveGl || document.body.classList.contains('web')) return;
        if (isDomStageActive()) {
          if (glEngaged) {
            setGlEngaged(false);
            resetHistory();
          }
          setGameOverlayWanted(true);
          return;
        }
        if (gameOvWanted) setGameOverlayWanted(false);
        pushSource(src, null, true);
        if (mode === 'motionpixel' && !rafId) wake();
      },
      onGameState() {
        if (!active) return;
        const gameUp = isDomStageActive();
        setGameOverlayWanted(isLiveGl && gameUp);
        if (gameUp) {
          if (wvStream || wvTarget) stopWvCapture();
          if (glEngaged) {
            setGlEngaged(false);
            resetHistory();
          }
        }
        wake();
      },
      wake,
      sceneCap(id) {
        if (!id || !LIVE_GL_IDS.has(id)) return null;
        if (id === 'oil') return { scale: 0.75, maxLong: 1920 };
        if (id === 'lsd') return { scale: 1, maxLong: 1920 };
        if (HEAVY_SHADERS.has(id)) return { scale: 1, maxLong: 2560 };
        return null;
      },
    };
  })();

  const BY_ID = Object.fromEntries(SYS_SHADERS.map((s) => [s.id, s]));
  const IDS = SYS_SHADERS.map((s) => s.id);
  let lastKey = '';

  function ensureSvgFilter() {
    let svg = document.getElementById('sysShaderDefs');
    if (!svg) {
      svg = svgEl('svg', { id: 'sysShaderDefs', width: 0, height: 0, 'aria-hidden': 'true' });
      svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
      const defs = svgEl('defs');
      const filter = svgEl('filter', {
        id: 'driftSysShaderFilter',
        x: '0%', y: '0%', width: '100%', height: '100%',
        'color-interpolation-filters': 'sRGB',
      });
      defs.appendChild(filter);
      svg.appendChild(defs);
      document.body.appendChild(svg);
    }
    return document.getElementById('driftSysShaderFilter');
  }

  function apply(id, strength = 1, scope = 'all', allOpts = null) {
    const sh = BY_ID[id] || BY_ID.off;
    const amt = Math.max(0, Math.min(1, Number.isFinite(+strength) ? +strength : 1));
    const sc = scope === 'content' ? 'content' : 'all';
    const active = sh.id !== 'off' && amt > 0.005;
    const rawOpts = allOpts && typeof allOpts === 'object' ? (allOpts[sh.id] || allOpts) : null;
    const opts = resolveOpts(sh, rawOpts);
    const optKey = Object.keys(opts).length ? JSON.stringify(opts) : '';
    const key = `${sh.id}|${amt.toFixed(3)}|${sc}|${active ? 1 : 0}|${optKey}`;
    if (key === lastKey) return sh;
    lastKey = key;

    const root = document.documentElement;
    const fx = document.getElementById('sysShaderFx');

    if (!active) {
      root.removeAttribute('data-sys-shader');
      root.removeAttribute('data-sys-shader-scope');
      root.removeAttribute('data-sys-shader-filter');
      root.removeAttribute('data-sys-shader-gl');
      root.style.removeProperty('--sh-amt');
      root.style.removeProperty('--sh-lsd-hue');
      root.style.removeProperty('--sh-lsd-dur');
      root.style.removeProperty('--sh-lsd-play');
      root.style.removeProperty('--sh-custom-vig');
      root.style.removeProperty('--sh-custom-grain');
      motionEngine.set('', 0, fx);
      if (fx) { fx.className = ''; fx.hidden = true; }
      return sh;
    }

    const filterEl = ensureSvgFilter();
    filterEl.replaceChildren();
    let hasFilter = false;
    if (typeof sh.build === 'function') {
      sh.build(filterEl, amt, opts);
      hasFilter = filterEl.childNodes.length > 0;
    }

    root.dataset.sysShader = sh.id;
    root.dataset.sysShaderScope = sc;
    root.dataset.sysShaderFilter = hasFilter ? '1' : '0';
    root.style.setProperty('--sh-amt', amt.toFixed(3));
    if (sh.id === 'lsd') {
      const spd = opts.speed ?? 1.0;
      const hue = (opts.hue ?? 0.75) * amt;
      root.style.setProperty('--sh-lsd-hue', hue.toFixed(3));
      root.style.setProperty('--sh-lsd-dur', spd > 0.01 ? (7.5 / spd).toFixed(2) + 's' : '0s');
      root.style.setProperty('--sh-lsd-play', spd > 0.01 && hue > 0.01 ? 'running' : 'paused');
    } else {
      root.style.removeProperty('--sh-lsd-hue');
      root.style.removeProperty('--sh-lsd-dur');
      root.style.removeProperty('--sh-lsd-play');
    }
    if (sh.id === 'custom') {
      const vig = Math.max(0, Math.min(1, (opts.vignette ?? 0.35) * amt));
      const gr = Math.max(0, Math.min(1, (opts.grain ?? 0) * amt));
      root.style.setProperty('--sh-custom-vig', vig.toFixed(3));
      root.style.setProperty('--sh-custom-grain', gr.toFixed(3));
    } else {
      root.style.removeProperty('--sh-custom-vig');
      root.style.removeProperty('--sh-custom-grain');
    }

    if (fx) {
      const useGlNow = !!(sh.liveGl && !isDomStageActive());
      fx.className = sh.overlay ? `sh-fx sh-${sh.id}${useGlNow ? ' sh-live-gl' : ''} sh-scope-${sc}` : '';
      fx.hidden = !sh.overlay;
    }
    motionEngine.set(sh.id, amt, fx, { liveGl: !!sh.liveGl, overlay: !!sh.overlay, scope: sc, opts });
    return sh;
  }

  window.DriftSysShaders = {
    list: SYS_SHADERS,
    ids: IDS,
    get: (id) => BY_ID[id] || BY_ID.off,
    resolveOpts: (id, raw) => resolveOpts(BY_ID[id] || BY_ID.off, raw),
    apply,
    onSceneFrame: (src) => motionEngine.onSceneFrame(src),
    onGameState: () => motionEngine.onGameState(),
    wake: () => motionEngine.wake(),
    sceneCap: (id) => motionEngine.sceneCap(id),
  };
})();
