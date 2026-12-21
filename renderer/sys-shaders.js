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

  // Generate a reusable 128x128 barrel-distortion displacement map (R = dx, G = dy) for CRT tube warping.
  let crtWarpUrl = null;
  function getCrtWarpUrl() {
    if (crtWarpUrl) return crtWarpUrl;
    if (typeof document === 'undefined' || !document.createElement) return '';
    const N = 128;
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
      build(f, t) {
        // Olive-green LCD matrix
        const m = [
          0.22, 0.46, 0.09, 0, 0.04,
          0.29, 0.60, 0.12, 0, 0.08,
          0.06, 0.12, 0.04, 0, 0.02,
          0,    0,    0,    1, 0,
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
      build: null,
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
      build: null,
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
      build: null,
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
      build: null,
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
      build: null,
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
      build(f, t) {
        const lum = [
          0.26, 0.62, 0.12, 0, 0,
          0.26, 0.62, 0.12, 0, 0,
          0.26, 0.62, 0.12, 0, 0,
          0,    0,    0,    1, 0,
        ];
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: mixMatrix(lum, t), result: 'mono' }));
        // 3-stop risograph ramp: deep indigo (#121b4a) -> vibrant coral (#ff4d6d) -> warm paper (#fff3df)
        const ct = svgEl('feComponentTransfer', { in: 'mono' });
        ct.appendChild(svgEl('feFuncR', { type: 'table', tableValues: rampTable([0.07, 0.48, 0.98, 1.00], t) }));
        ct.appendChild(svgEl('feFuncG', { type: 'table', tableValues: rampTable([0.11, 0.19, 0.36, 0.95], t) }));
        ct.appendChild(svgEl('feFuncB', { type: 'table', tableValues: rampTable([0.29, 0.44, 0.46, 0.87], t) }));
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
  ];

  // ---- In-app GPU motion-pixelization overlay (for Drift's live scenes & video) ----
  const motionEngine = (() => {
    const VERT = `
      attribute vec2 a_pos;
      varying vec2 v_uv;
      void main() {
        v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
        gl_Position = vec4(a_pos, 0.0, 1.0);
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
      uniform float u_strength;
      varying vec2 v_uv;
      void main() {
        vec2 uv = v_uv;
        float blockSize = mix(4.0, 22.0, u_strength);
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

    const SINGLE_FRAGS = {
      pixel: `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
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
          vec3 c = (
            texture2D(u_tex, clamp(blockUv + vec2(-q.x, -q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2( q.x, -q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2(-q.x,  q.y), 0.0, 1.0)).rgb +
            texture2D(u_tex, clamp(blockUv + vec2( q.x,  q.y), 0.0, 1.0)).rgb
          ) * 0.25;
          c = clamp(applySat(c, 1.0 + 0.14 * u_strength), 0.0, 1.0);
          float levels = 24.0;
          vec3 dithered = floor(clamp(c + bayer4(cellId) / levels, 0.0, 1.0) * levels + 0.5) / levels;
          c = mix(c, dithered, 0.52 * u_strength);
          vec2 cell = fract(uv * grid);
          float edge = (1.0 - smoothstep(0.0, 0.14, min(cell.x, cell.y))) * 0.085 * u_strength;
          c = mix(c, c * 0.84, edge);
          float dist = length((uv - 0.5) * vec2(1.0, 1.05));
          c = mix(c, vec3(0.047, 0.031, 0.086), 0.18 * smoothstep(0.38, 0.76, dist) * u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `,
      halftone: `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform float u_strength;
        varying vec2 v_uv;

        void main() {
          vec2 uv = v_uv;
          vec3 orig = texture2D(u_tex, uv).rgb;
          float pitch = mix(4.5, 7.5, u_strength);
          mat2 rot = mat2(0.8660254, -0.5, 0.5, 0.8660254);
          mat2 invRot = mat2(0.8660254, 0.5, -0.5, 0.8660254);
          vec2 p = rot * (uv * u_res);
          vec2 cell = (floor(p / pitch) + 0.5) * pitch;
          vec2 sampleUv = clamp((invRot * cell) / u_res, 0.0, 1.0);
          vec3 col = texture2D(u_tex, sampleUv).rgb;
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          vec3 ink = clamp(mix(vec3(lum), col, 1.42), 0.0, 1.0);
          float dist = length((p - cell) / pitch);
          float dotRadius = sqrt(clamp(1.0 - lum, 0.0, 1.0)) * 0.54;
          float dotMask = 1.0 - smoothstep(dotRadius - 0.08, dotRadius + 0.08, dist);
          vec3 paper = mix(ink * vec3(1.04, 1.02, 0.94) + vec3(0.10, 0.09, 0.05), vec3(0.97, 0.94, 0.88), 0.28);
          vec3 printed = mix(paper, ink * 0.24, dotMask * 0.82);
          float vig = smoothstep(0.38, 0.76, length((uv - 0.5) * vec2(1.0, 1.05)));
          printed = mix(printed, vec3(0.14, 0.08, 0.05), 0.22 * vig);
          vec3 c = mix(orig, printed, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `,
      sketch: `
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
          vec2 px = uv * u_res;
          float h1 = smoothstep(0.65, 0.95, abs(sin((px.x + px.y) * 0.72)));
          float h2 = smoothstep(0.68, 0.95, abs(sin((px.x - px.y) * 0.72)));
          float hatch = h1 * smoothstep(0.55, 0.18, mc) * 0.42 + h2 * smoothstep(0.28, 0.05, mc) * 0.36;
          vec3 paper = vec3(0.955, 0.932, 0.882);
          vec3 ink = vec3(0.13, 0.11, 0.095);
          vec3 wash = mix(paper, mix(vec3(mc), orig, 0.55), 0.24);
          vec3 drawn = mix(wash, ink, clamp(edge * 0.92 + hatch, 0.0, 1.0));
          float vig = smoothstep(0.40, 0.78, length((uv - 0.5) * vec2(1.0, 1.05)));
          drawn = mix(drawn, vec3(0.18, 0.14, 0.10), 0.20 * vig);
          vec3 c = mix(orig, drawn, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `,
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
          vec2 px = uv * u_res;
          float weave = (sin(px.x * 1.57) * 0.5 + sin(px.y * 1.57) * 0.5) * 0.024;
          best = clamp(best + vec3(weave), 0.0, 1.0);
          float vig = smoothstep(0.36, 0.76, length((uv - 0.5) * vec2(1.0, 1.05)));
          best = mix(best, vec3(0.08, 0.05, 0.025), 0.26 * vig);
          vec3 c = mix(orig, best, u_strength);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `,
    };

    let active = false;
    let mode = '';
    let strength = 1;
    let canvas = null;
    let gl = null;
    let progDetect = null, progBlur = null, progComp = null;
    let locD = null, locB = null, locC = null;
    const singleProgs = new Map();
    let curTex = null, prevTex = null;
    let curW = 0, curH = 0, prevW = 0, prevH = 0;
    let hasCur = false, hasPrev = false;
    let fbo0 = null, tex0 = null, fbo1 = null, tex1 = null;
    let fboTmp = null, texTmp = null, fboOut = null, texOut = null;
    let mw = 0, mh = 0, ping = 0;
    let lastSource = null;
    let lastFrameAt = 0;
    let lastDecayAt = 0;
    let rafId = 0;
    let rectL = 0, rectT = 0, rectW = 0, rectH = 0;

    // Live capture for local Surf <webview class="web on"> tabs (via main.js setDisplayMediaRequestHandler)
    let wvTarget = null;
    let wvStream = null;
    let wvVid = null;
    let wvBusy = false;
    let wvGen = 0;
    let wvRetryAt = 0;

    function stopWvCapture() {
      wvGen++;
      wvTarget = null;
      wvBusy = false;
      wvRetryAt = 0;
      if (wvStream) {
        for (const t of wvStream.getTracks()) { try { t.stop(); } catch {} }
        wvStream = null;
      }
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
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') return;
      wvBusy = true;
      const g = ++wvGen;
      navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60, max: 60 } },
        audio: false,
      }).then((st) => {
        if (!active || g !== wvGen || wvTarget !== wv) {
          for (const t of st.getTracks()) { try { t.stop(); } catch {} }
          return;
        }
        wvBusy = false;
        wvStream = st;
        const track = st.getVideoTracks()[0];
        if (track) {
          track.contentHint = 'motion';
          track.addEventListener('ended', () => {
            if (g !== wvGen) return;
            wvStream = null;
            if (wvVid) wvVid.srcObject = null;
            wvRetryAt = performance.now() + 250;
          });
        }
        if (!wvVid) {
          wvVid = document.createElement('video');
          wvVid.muted = true;
          wvVid.playsInline = true;
          wvVid.autoplay = true;
        }
        wvVid.srcObject = st;
        wvVid.play().catch(() => {});
      }).catch(() => {
        if (g === wvGen) {
          wvBusy = false;
          wvRetryAt = performance.now() + 350;
        }
      });
    }

    // Compute exact rendered content box for object-fit: contain videos (e.g. #webStream, #webMirror)
    function containRect(el) {
      const r = el.getBoundingClientRect();
      const vw = el.videoWidth || 0, vh = el.videoHeight || 0;
      if (!vw || !vh || r.width < 2 || r.height < 2) return r;
      const k = Math.min(r.width / vw, r.height / vh);
      const w = vw * k, h = vh * k;
      return {
        left: r.left + (r.width - w) * 0.5,
        top: r.top + (r.height - h) * 0.5,
        width: w,
        height: h,
      };
    }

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
        throw new Error('Motion shader compile failed');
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
        throw new Error('Motion program link failed');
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
      lastFrameAt = 0;
      lastDecayAt = 0;
      ping = 0;
      if (gl && mw > 0 && mh > 0) {
        clearFbo(fbo0, mw, mh);
        clearFbo(fbo1, mw, mh);
        clearFbo(fboTmp, mw, mh);
        clearFbo(fboOut, mw, mh);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    }

    function ensureInit(fx) {
      if (gl && canvas && canvas.parentNode === fx) return true;
      if (!fx) return false;
      if (!canvas) {
        canvas = document.getElementById('sysShaderMotion') || document.createElement('canvas');
        canvas.id = 'sysShaderMotion';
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
      } catch {
        gl = null;
        return false;
      }
      const u = (p, ks) => Object.fromEntries(ks.map((k) => [k, gl.getUniformLocation(p, k)]));
      locD = u(progDetect, ['u_tex', 'u_prevTex', 'u_prevMask', 'u_step', 'u_decay', 'u_hasDiff']);
      locB = u(progBlur, ['u_tex', 'u_step']);
      locC = u(progComp, ['u_tex', 'u_motion', 'u_res', 'u_strength']);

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

    function ensureSize(targetRect) {
      const { winW, winH } = applyCanvasRect(targetRect);
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(winW * dpr));
      const h = Math.max(1, Math.round(winH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      let nmw = Math.max(2, Math.round(w * 0.125));
      let nmh = Math.max(2, Math.round(h * 0.125));
      const maxDim = 240;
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
      return { winW, winH, w, h };
    }

    function runPasses(hasDiff, dt, targetRect) {
      const { winW, winH, w, h } = ensureSize(targetRect);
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
      gl.uniform2f(locC.u_res, winW, winH);
      gl.uniform1f(locC.u_strength, strength);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function runSinglePass(targetRect) {
      const { winW, winH, w, h } = ensureSize(targetRect);
      let entry = singleProgs.get(mode);
      if (!entry) {
        const frag = SINGLE_FRAGS[mode];
        if (!frag) return;
        const prog = link(VERT, frag);
        entry = {
          prog,
          loc: {
            u_tex: gl.getUniformLocation(prog, 'u_tex'),
            u_res: gl.getUniformLocation(prog, 'u_res'),
            u_texel: gl.getUniformLocation(prog, 'u_texel'),
            u_strength: gl.getUniformLocation(prog, 'u_strength'),
          },
        };
        singleProgs.set(mode, entry);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(entry.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, curTex);
      gl.uniform1i(entry.loc.u_tex, 0);
      if (entry.loc.u_res) gl.uniform2f(entry.loc.u_res, winW, winH);
      if (entry.loc.u_texel) gl.uniform2f(entry.loc.u_texel, 1.0 / Math.max(1, curW), 1.0 / Math.max(1, curH));
      if (entry.loc.u_strength) gl.uniform1f(entry.loc.u_strength, strength);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function pushSource(src, targetRect) {
      if (!active || !src) return;
      const fx = document.getElementById('sysShaderFx');
      if (!ensureInit(fx)) return;
      const sw = src.videoWidth || src.width || 0;
      const sh = src.videoHeight || src.height || 0;
      if (sw < 2 || sh < 2) return;
      if (lastSource !== src) {
        resetHistory();
        lastSource = src;
      }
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
      const now = performance.now();
      const dt = lastFrameAt > 0 ? Math.max(0.004, Math.min(0.1, (now - lastFrameAt) / 1000)) : 1 / 60;
      lastFrameAt = now;
      lastDecayAt = now;
      if (mode === 'motionpixel') {
        runPasses(hasPrev && curW === prevW && curH === prevH, dt, targetRect);
      } else {
        runSinglePass(targetRect);
      }
    }

    function tick() {
      rafId = 0;
      if (!active) return;
      rafId = requestAnimationFrame(tick);

      // 1. Surf views (hub stream, local mirror, GPU offscreen canvas, or active <webview>)
      const webStream = document.getElementById('webStream');
      if (webStream && !webStream.classList.contains('parked') && webStream.readyState >= 2 && webStream.videoWidth > 0) {
        if (wvStream || wvTarget) stopWvCapture();
        pushSource(webStream, containRect(webStream));
        return;
      }
      const webMirror = document.getElementById('webMirror');
      if (webMirror && webMirror.readyState >= 2 && webMirror.videoWidth > 0) {
        if (wvStream || wvTarget) stopWvCapture();
        pushSource(webMirror, containRect(webMirror));
        return;
      }
      const webGpu = document.getElementById('webGpu');
      if (webGpu && webGpu.width > 1 && webGpu.height > 1) {
        if (wvStream || wvTarget) stopWvCapture();
        pushSource(webGpu, webGpu.getBoundingClientRect());
        return;
      }
      const wv = document.querySelector('webview.web.on');
      if (wv) {
        ensureWvCapture(wv);
        if (wvVid && wvStream && wvVid.readyState >= 2 && wvVid.videoWidth > 0) {
          pushSource(wvVid, wv.getBoundingClientRect());
          return;
        }
      } else if (wvStream || wvTarget) {
        stopWvCapture();
      }

      // 2. Media video player (#v)
      const v = document.getElementById('v');
      const vidVisible = !!(v && !v.hidden && v.style.display !== 'none' && v.readyState >= 2 && v.videoWidth > 0);
      if (vidVisible && (!v.paused || mode !== 'motionpixel')) {
        pushSource(v, null);
        return;
      }

      // Clear overlay if Media music screen covers the stage
      const mb = document.getElementById('mediaBack');
      if (mb && mb.classList.contains('on')) {
        if (gl && canvas && hasCur) resetHistory();
        return;
      }

      // 3. For Motion Pixel: smoothly decay remaining blocks away when motion/frames stop
      if (mode === 'motionpixel') {
        const now = performance.now();
        if (hasCur && lastFrameAt > 0 && now - lastFrameAt > 45 && now - lastFrameAt < 650) {
          const dt = lastDecayAt > 0 ? Math.max(0.004, Math.min(0.1, (now - lastDecayAt) / 1000)) : 1 / 60;
          lastDecayAt = now;
          runPasses(false, dt, rectW > 0 ? { left: rectL, top: rectT, width: rectW, height: rectH } : null);
        } else if (hasCur && lastFrameAt > 0 && now - lastFrameAt >= 650 && lastDecayAt > 0) {
          lastDecayAt = 0;
          if (gl && canvas) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
          }
        }
      }
    }

    return {
      set(shaderId, amt, fx) {
        const nextMode = shaderId || '';
        const on = !!nextMode;
        const modeChanged = nextMode !== mode;
        mode = nextMode;
        strength = amt;
        if (on && !active) {
          active = true;
          ensureInit(fx);
          if (canvas) canvas.hidden = false;
          resetHistory();
          if (!rafId) rafId = requestAnimationFrame(tick);
        } else if (on && active) {
          ensureInit(fx);
          if (canvas) canvas.hidden = false;
          if (modeChanged && mode === 'motionpixel') resetHistory();
          else if (hasCur && mode !== 'motionpixel') {
            runSinglePass(rectW > 0 ? { left: rectL, top: rectT, width: rectW, height: rectH } : null);
          }
        } else if (!on && active) {
          active = false;
          if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
          stopWvCapture();
          resetHistory();
          if (canvas) canvas.hidden = true;
        }
      },
      onSceneFrame(src) {
        if (active && !document.body.classList.contains('web')) pushSource(src, null);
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

  function apply(id, strength = 1, scope = 'all') {
    const sh = BY_ID[id] || BY_ID.off;
    const amt = Math.max(0, Math.min(1, Number.isFinite(+strength) ? +strength : 1));
    const sc = scope === 'content' ? 'content' : 'all';
    const active = sh.id !== 'off' && amt > 0.005;
    const key = `${sh.id}|${amt.toFixed(3)}|${sc}|${active ? 1 : 0}`;
    if (key === lastKey) return sh;
    lastKey = key;

    const root = document.documentElement;
    const fx = document.getElementById('sysShaderFx');

    if (!active) {
      root.removeAttribute('data-sys-shader');
      root.removeAttribute('data-sys-shader-scope');
      root.removeAttribute('data-sys-shader-filter');
      root.style.removeProperty('--sh-amt');
      motionEngine.set('', 0, fx);
      if (fx) { fx.className = ''; fx.hidden = true; }
      return sh;
    }

    const filterEl = ensureSvgFilter();
    filterEl.replaceChildren();
    let hasFilter = false;
    if (typeof sh.build === 'function') {
      sh.build(filterEl, amt);
      hasFilter = filterEl.childNodes.length > 0;
    }

    root.dataset.sysShader = sh.id;
    root.dataset.sysShaderScope = sc;
    root.dataset.sysShaderFilter = hasFilter ? '1' : '0';
    root.style.setProperty('--sh-amt', amt.toFixed(3));

    if (fx) {
      fx.className = sh.overlay ? `sh-fx sh-${sh.id}${sh.liveGl ? ' sh-live-gl' : ''} sh-scope-${sc}` : '';
      fx.hidden = !sh.overlay;
    }
    motionEngine.set(sh.liveGl ? sh.id : '', amt, fx);
    return sh;
  }

  window.DriftSysShaders = {
    list: SYS_SHADERS,
    ids: IDS,
    get: (id) => BY_ID[id] || BY_ID.off,
    apply,
    onSceneFrame: (src) => motionEngine.onSceneFrame(src),
  };
})();
