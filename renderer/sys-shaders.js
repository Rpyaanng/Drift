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
  ];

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
      fx.className = sh.overlay ? `sh-fx sh-${sh.id} sh-scope-${sc}` : '';
      fx.hidden = !sh.overlay;
    }
    return sh;
  }

  window.DriftSysShaders = {
    list: SYS_SHADERS,
    ids: IDS,
    get: (id) => BY_ID[id] || BY_ID.off,
    apply,
  };
})();
