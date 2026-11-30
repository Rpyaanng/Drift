// Drift's own hub banners (Banner and look… → Drift's banners): drawn here as SVG, 1200 × 300, into renderer/banners/.
// The host's Drift turns the one they pick into a WebP picture like any other banner, so a hub never gets an SVG.
// Seeded, so running it again draws the same pictures. The bottom-left is kept quiet: the hub's name sits there.
//   node scripts/make-banners.js
const fs = require('fs');
const path = require('path');

const W = 1200, H = 300;
const OUT = path.join(__dirname, '..', 'renderer', 'banners');
function rng(seed) {       // mulberry32
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const f = (n) => Math.round(n * 10) / 10;
const svg = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">\n<defs>${defs}</defs>\n${body}\n</svg>\n`;
const lin = (id, stops, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
const rad = (id, stops) => `<radialGradient id="${id}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
const blur = (id, s) => `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${s}"/></filter>`;
function stars(r, n, { yMax = H, big = 1.6, color = '#fff' } = {}) {
  let out = '';
  for (let i = 0; i < n; i++) out += `<circle cx="${f(r() * W)}" cy="${f(r() * yMax)}" r="${f(0.4 + r() ** 3 * big)}" fill="${color}" opacity="${f(0.25 + r() * 0.7)}"/>`;
  return out;
}
// A ridge line: a few sines with random phases, as a filled shape down to the bottom
function ridge(r, base, amp, waves = [[1, 1], [2.3, 0.5], [5.1, 0.22], [11, 0.08]], step = 8) {
  const ph = waves.map(() => r() * Math.PI * 2);
  let d = `M0 ${H}`;
  for (let x = 0; x <= W; x += step) {
    const y = base - amp * waves.reduce((a, [k, w], i) => a + w * Math.sin((x / W) * Math.PI * 2 * k + ph[i]), 0);
    d += ` L${x} ${f(y)}`;
  }
  return d + ` L${W} ${H} Z`;
}

const B = {};

B.aurora = { name: 'Aurora', draw() {
  const r = rng(11);
  // curtains: thin vertical rays hanging from a wavy line, bright at the bottom edge and fading upwards
  const curtain = (id, c) => lin(id, [[0, c, 0], [0.7, c, 0.5], [0.92, c, 0.95], [1, c, 0]]);
  const rays = (y0, amp, ph, len, grad, step, x0 = -20, x1 = W + 20) => {
    let out = '';
    for (let x = x0; x <= x1; x += step) {
      const y = y0 + amp * Math.sin(x / 190 + ph) + amp * 0.35 * Math.sin(x / 57 + ph * 2), l = len * (0.6 + 0.4 * Math.sin(x / 33 + ph) ** 2) * (0.8 + r() * 0.4);
      out += `<rect x="${f(x)}" y="${f(y - l)}" width="${f(step * 1.15)}" height="${f(l)}" fill="url(#${grad})"/>`;
    }
    return out;
  };
  const body = `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, 160, { yMax: 230 })}
<g filter="url(#b)">${rays(150, 34, 0.4, 150, 'g', 6)}${rays(120, 26, 2.3, 110, 'v', 7, 300)}${rays(175, 18, 4.1, 70, 'c', 6, 500)}</g>
<g filter="url(#b2)" opacity=".6">${rays(150, 34, 0.4, 40, 'c', 4)}</g>
<path d="${ridge(r, 250, 26)}" fill="#0a1424"/><path d="${ridge(r, 272, 14)}" fill="#050a14"/>`;
  return svg(lin('sky', [[0, '#030714'], [1, '#0c2233']]) + curtain('g', '#2cf2a0') + curtain('v', '#b07dff') + curtain('c', '#8affd4') + blur('b', 6) + blur('b2', 2), body);
} };

B.sunset = { name: 'Ocean sunset', draw() {
  const r = rng(22), hz = 186;
  let lines = '';
  for (let y = hz + 6; y < H; y += 5 + (y - hz) * 0.06) {
    const w = 30 + r() * 160 * (1 - (y - hz) / 220);
    lines += `<rect x="${f(860 - w / 2 + (r() - 0.5) * 40)}" y="${f(y)}" width="${f(w)}" height="${f(1.5 + (y - hz) * 0.02)}" rx="1" fill="#ffd28a" opacity="${f(0.75 - (y - hz) / 170)}"/>`;
  }
  const body = `<rect width="${W}" height="${hz}" fill="url(#sky)"/><circle cx="860" cy="${hz}" r="150" fill="url(#halo)"/>
<circle cx="860" cy="${hz - 12}" r="62" fill="#ffe2a0"/>
<rect y="${hz}" width="${W}" height="${H - hz}" fill="url(#sea)"/>${lines}
<path d="M0 ${hz} C 120 ${hz - 18}, 260 ${hz - 30}, 420 ${hz} Z" fill="#2a1336" opacity=".9"/>`;
  return svg(lin('sky', [[0, '#1d1240'], [0.45, '#7a2f6b'], [0.8, '#e8566b'], [1, '#ffab5c']]) + lin('sea', [[0, '#6b2f5e'], [0.3, '#2c1840'], [1, '#0d0a1e']]) + rad('halo', [[0, '#ffcf7a', 0.55], [1, '#ff8a5c', 0]]), body);
} };

B.ridges = { name: 'Blue ridges', draw() {
  const r = rng(33);
  const cols = ['#a9bfe0', '#7f97c4', '#5a70a3', '#3b4d7d', '#232f55', '#141b36'];
  let hills = '';
  cols.forEach((c, i) => { hills += `<path d="${ridge(r, 110 + i * 34, 30 - i * 2)}" fill="${c}"/>`; if (i < 4) hills += `<rect y="${120 + i * 34}" width="${W}" height="60" fill="url(#mist)" opacity=".5"/>`; });
  const body = `<rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="930" cy="70" r="28" fill="#f4f1e6"/><circle cx="930" cy="70" r="70" fill="url(#glow)"/>${hills}`;
  return svg(lin('sky', [[0, '#d7e1f2'], [1, '#b3c6e4']]) + lin('mist', [[0, '#ffffff', 0], [0.5, '#e8eef8', 0.6], [1, '#ffffff', 0]]) + rad('glow', [[0, '#fff', 0.5], [1, '#fff', 0]]), body);
} };

B.synth = { name: 'Neon horizon', draw() {
  const hz = 190, vx = 840;
  let grid = '';
  for (let i = 0; i < 14; i++) { const y = hz + (H - hz) * (i / 13) ** 1.8; grid += `<line x1="0" y1="${f(y)}" x2="${W}" y2="${f(y)}"/>`; }
  for (let i = -24; i <= 24; i++) grid += `<line x1="${vx}" y1="${hz}" x2="${f(vx + i * 110)}" y2="${H}"/>`;
  let gaps = '';
  for (let i = 0; i < 6; i++) gaps += `<rect x="700" y="${f(hz - 60 + i * 11 + i * i * 0.6)}" width="300" height="${f(2 + i * 1.3)}" fill="#000"/>`;
  const body = `<rect width="${W}" height="${hz}" fill="url(#sky)"/>${stars(rng(44), 70, { yMax: 120 })}
<circle cx="${vx}" cy="${hz - 30}" r="140" fill="url(#halo)"/>
<g mask="url(#cut)"><circle cx="${vx}" cy="${hz - 10}" r="92" fill="url(#sun)"/></g>
<path d="${ridge(rng(45), hz + 2, 22, [[3, 1], [7, 0.4]], 30)}" fill="#1a0533" clip-path="url(#above)"/>
<rect y="${hz}" width="${W}" height="${H - hz}" fill="url(#floor)"/>
<g stroke="#ff3dbb" stroke-width="1.6" opacity=".85" filter="url(#glow)" clip-path="url(#below)">${grid}</g>
<g stroke="#ffb3f0" stroke-width=".8" clip-path="url(#below)">${grid}</g>
<line x1="0" y1="${hz}" x2="${W}" y2="${hz}" stroke="#7df9ff" stroke-width="2" filter="url(#glow)"/>`;
  return svg(lin('sky', [[0, '#0b0020'], [0.6, '#3a0a5e'], [1, '#c2186b']]) + lin('sun', [[0, '#fff36b'], [0.5, '#ff8a3d'], [1, '#ff2d95']]) + lin('floor', [[0, '#2a0646'], [1, '#07000f']])
    + rad('halo', [[0, '#ff4fa8', 0.5], [1, '#ff4fa8', 0]]) + blur('glow', 3)
    + `<mask id="cut"><rect width="${W}" height="${H}" fill="#fff"/>${gaps}</mask><clipPath id="above"><rect width="${W}" height="${hz}"/></clipPath><clipPath id="below"><rect y="${hz}" width="${W}" height="${H - hz}"/></clipPath>`, body);
} };

B.lanterns = { name: 'Lanterns', draw() {
  const r = rng(55);
  let bokeh = '';
  for (let i = 0; i < 26; i++) bokeh += `<circle cx="${f(r() * W)}" cy="${f(40 + r() * 200)}" r="${f(6 + r() * 26)}" fill="${['#ffcf8a', '#ff9f6b', '#ffe4b0'][i % 3]}" opacity="${f(0.06 + r() * 0.14)}"/>`;
  const sx = 300, ex = 1230, sag = (x) => 30 + 70 * Math.sin(((x - sx) / (ex - sx)) * Math.PI);
  let lamps = '';
  for (let i = 0; i < 9; i++) {
    const x = sx + 60 + i * 100, y = sag(x), c = ['#ffb347', '#ff7f5c', '#ffd56b'][i % 3];
    lamps += `<circle cx="${x}" cy="${f(y + 26)}" r="46" fill="url(#lg)"/><line x1="${x}" y1="${f(y)}" x2="${x}" y2="${f(y + 8)}" stroke="#2a1520" stroke-width="2"/>
<rect x="${x - 13}" y="${f(y + 8)}" width="26" height="36" rx="11" fill="${c}"/><rect x="${x - 9}" y="${f(y + 6)}" width="18" height="5" rx="2" fill="#3a1d24"/><rect x="${x - 9}" y="${f(y + 42)}" width="18" height="5" rx="2" fill="#3a1d24"/>
<path d="M${x - 6} ${f(y + 12)} v28 M${x + 6} ${f(y + 12)} v28" stroke="#fff3c4" stroke-width="1.5" opacity=".5"/>`;
  }
  let wire = `M${sx} 30`;
  for (let x = sx; x <= ex; x += 10) wire += ` L${x} ${f(sag(x))}`;
  const body = `<rect width="${W}" height="${H}" fill="url(#sky)"/>${bokeh}
<path d="${ridge(r, 240, 18)}" fill="#3a2030" opacity=".8"/><path d="${ridge(r, 268, 12)}" fill="#211320"/>
<path d="${wire}" fill="none" stroke="#2a1520" stroke-width="2"/>${lamps}`;
  return svg(lin('sky', [[0, '#2b1834'], [0.55, '#6e3a45'], [1, '#d98a5c']]) + rad('lg', [[0, '#ffc36b', 0.55], [1, '#ff8a3d', 0]]), body);
} };

B.pixels = { name: 'Pixel night', draw() {
  const r = rng(66), P = 10;
  const px = (x, y, w, h, c) => `<rect x="${x * P}" y="${y * P}" width="${w * P}" height="${h * P}" fill="${c}"/>`;
  let out = '';
  ['#120c33', '#1a1247', '#22195c', '#2c2272', '#382d88', '#4a3a9c'].forEach((c, i) => { out += px(0, i * 3, W / P, 3, c); });
  out += px(0, 18, W / P, 12, '#4a3a9c');
  for (let i = 0; i < 46; i++) { const x = Math.floor(r() * W / P), y = Math.floor(r() * 15); out += px(x, y, 1, 1, r() > 0.8 ? '#ffe98a' : '#e8e4ff'); }
  // the moon: a pixel disc with a bite out of it
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= 18 && (x + 2) ** 2 + (y - 1) ** 2 > 10) out += px(92 + x, 6 + y, 1, 1, '#fff6c9');
  const cloud = (x, y) => px(x + 1, y, 6, 1, '#6d5fbf') + px(x, y + 1, 9, 1, '#6d5fbf') + px(x + 2, y + 2, 8, 1, '#5a4caf');
  out += cloud(58, 9) + cloud(102, 13) + cloud(30, 5);
  const hills = [['#2f7a4f', 20, 3.5], ['#246340', 23, 2.5], ['#1a4a30', 26, 1.5]];
  for (const [c, base, amp] of hills) { const ph = r() * 6; for (let x = 0; x < W / P; x++) { const top = Math.round(base - amp * Math.sin(x / 9 + ph) - amp * 0.5 * Math.sin(x / 3.7 + ph)); out += px(x, top, 1, 30 - top, c); } }
  for (let i = 0; i < 7; i++) { const x = 70 + i * 7 + Math.floor(r() * 3), y = 19 + Math.floor(r() * 3); out += px(x, y - 3, 1, 3, '#3b2a1c') + px(x - 1, y - 6, 3, 3, '#1f5a36') + px(x, y - 8, 1, 2, '#1f5a36'); }
  return svg('', `<g shape-rendering="crispEdges">${out}</g>`);
} };

B.contours = { name: 'Contours', draw() {
  const r = rng(77);
  let lines = '';
  for (let i = 0; i < 22; i++) {
    const y0 = 20 + i * 13, a = 20 + r() * 30, ph = r() * 6;
    let d = '';
    for (let x = -20; x <= W + 20; x += 15) d += `${d ? 'L' : 'M'}${x} ${f(y0 + a * Math.sin(x / 210 + ph * 0.3 + i * 0.12) + 10 * Math.sin(x / 73 + ph))} `;
    lines += `<path d="${d}" fill="none" stroke="${i === 9 ? '#22c08a' : '#ffffff'}" stroke-width="${i === 9 ? 1.8 : 1}" opacity="${i === 9 ? 0.9 : f(0.06 + (i % 4) * 0.05)}"/>`;
  }
  return svg(lin('bg', [[0, '#101219'], [1, '#0a0b10']], 1, 0), `<rect width="${W}" height="${H}" fill="url(#bg)"/>${lines}`);
} };

B.pines = { name: 'Misty pines', draw() {
  const r = rng(88);
  const tree = (x, y, h, c) => { let d = '', w = h * 0.36; for (let k = 0; k < 4; k++) { const t = y - h + k * h * 0.22; d += `M${f(x)} ${f(t)} L${f(x - w * (0.45 + k * 0.18))} ${f(t + h * 0.34)} L${f(x + w * (0.45 + k * 0.18))} ${f(t + h * 0.34)} Z `; } return `<path d="${d}M${f(x - 2)} ${f(y - h * 0.2)} h4 V${f(y + 4)} h-4 Z" fill="${c}"/>`; };
  const layers = [['#5d7f74', 170, 50, 0.7], ['#3e6157', 205, 70, 0.85], ['#26443c', 240, 95, 1], ['#132823', 285, 130, 1]];
  let out = '';
  layers.forEach(([c, y, h, o], i) => {
    out += `<g opacity="${o}">`;
    for (let x = -20; x < W + 40; x += 14 + r() * (26 + i * 10)) out += tree(x, y + r() * 14, h * (0.7 + r() * 0.5), c);
    out += `<rect y="${y - 10}" width="${W}" height="${H - y + 10}" fill="${c}"/></g>`;
    if (i < 3) out += `<rect y="${y - 40}" width="${W}" height="70" fill="url(#fog)"/>`;
  });
  return svg(lin('sky', [[0, '#a9c4bb'], [1, '#6f9488']]) + lin('fog', [[0, '#d8e8e2', 0], [0.6, '#d8e8e2', 0.45], [1, '#d8e8e2', 0]]),
    `<rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="880" cy="80" r="120" fill="url(#sunG)"/>${out}`).replace('</defs>', rad('sunG', [[0, '#fff8e0', 0.7], [1, '#fff8e0', 0]]) + '</defs>');
} };

B.nebula = { name: 'Nebula', draw() {
  const r = rng(99);
  let glints = '';
  for (let i = 0; i < 6; i++) { const x = 500 + r() * 680, y = 20 + r() * 240, s = 6 + r() * 8; glints += `<path d="M${f(x - s)} ${f(y)} H${f(x + s)} M${f(x)} ${f(y - s)} V${f(y + s)}" stroke="#fff" stroke-width="1" opacity=".7"/><circle cx="${f(x)}" cy="${f(y)}" r="1.8" fill="#fff"/>`; }
  const body = `<rect width="${W}" height="${H}" fill="#05040c"/>
<g filter="url(#b)">
  <ellipse cx="820" cy="140" rx="300" ry="90" fill="#7a2fb8" opacity=".55" transform="rotate(-12 820 140)"/>
  <ellipse cx="960" cy="170" rx="200" ry="70" fill="#ff4f9a" opacity=".45" transform="rotate(8 960 170)"/>
  <ellipse cx="700" cy="110" rx="180" ry="60" fill="#2f6bff" opacity=".5"/>
  <ellipse cx="1040" cy="110" rx="120" ry="50" fill="#38e0ff" opacity=".35"/>
</g>
<g filter="url(#b2)"><ellipse cx="860" cy="150" rx="140" ry="30" fill="#ffd1f0" opacity=".35" transform="rotate(-6 860 150)"/></g>
${stars(r, 260, { big: 1.4 })}${glints}`;
  return svg(blur('b', 38) + blur('b2', 16), body);
} };

B.cats = { name: 'Drift cats', draw() {
  // Drift's cats (renderer/index.html #coCat), filled flat like in the release notes (whats-new/1.9.1/hero.svg catFlat)
  const cat = `<g id="catFlat" stroke-linejoin="round" stroke-linecap="round">
      <path d="M1150 800C1300 812 1452 730 1456 590C1459 494 1400 440 1335 448C1284 455 1266 502 1284 532C1300 558 1334 582 1327 640C1319 702 1268 742 1196 762Z" fill="#22c08a" stroke="#1a1230" stroke-width="34"/>
      <path d="M345 355C340 250 380 150 440 125C510 105 590 160 645 225C710 205 790 205 845 225C900 160 980 105 1050 125C1110 150 1145 250 1140 355C1220 430 1260 560 1245 660C1230 760 1170 820 1080 835C900 860 600 860 420 835C320 820 250 740 240 620C235 520 270 420 345 355Z" fill="#22c08a" stroke="#1a1230" stroke-width="34"/>
      <path d="M425 335C425 262 445 205 468 198C508 194 552 224 580 258C524 274 474 300 425 335Z" fill="#128a62"/>
      <path d="M1059 335C1059 262 1039 205 1016 198C976 194 932 224 904 258C960 274 1010 300 1059 335Z" fill="#128a62"/>
      <path d="M408 820C400 760 450 722 512 722C576 722 620 762 618 812C616 850 560 858 510 858C450 858 412 852 408 820Z" fill="#22c08a" stroke="#1a1230" stroke-width="30"/>
      <path d="M918 820C910 760 960 722 1022 722C1086 722 1130 762 1128 812C1126 850 1070 858 1020 858C960 858 922 852 918 820Z" fill="#22c08a" stroke="#1a1230" stroke-width="30"/>
      <path d="M478 790v40M548 790v40M988 790v40M1058 790v40" fill="none" stroke="#1a1230" stroke-width="12" opacity=".7"/>
      <ellipse cx="470" cy="630" rx="58" ry="30" fill="#ff8fb8" opacity=".45"/><ellipse cx="1025" cy="630" rx="58" ry="30" fill="#ff8fb8" opacity=".45"/>
      <path d="M690 552C690 594 738 596 750 562C762 596 810 594 810 552" fill="none" stroke="#1a1230" stroke-width="22"/>
    </g>
    <g id="catOpen"><circle cx="545" cy="530" r="70" fill="#f4fff4" stroke="#1a1230" stroke-width="26"/><circle cx="950" cy="530" r="70" fill="#f4fff4" stroke="#1a1230" stroke-width="26"/><circle cx="553" cy="536" r="32" fill="#1b1030"/><circle cx="958" cy="536" r="32" fill="#1b1030"/><circle cx="541" cy="522" r="10" fill="#fff"/><circle cx="946" cy="522" r="10" fill="#fff"/></g>
    <g id="catShut" fill="none" stroke="#1a1230" stroke-width="28" stroke-linecap="round"><path d="M478 522Q545 586 612 522"/><path d="M883 522Q950 586 1017 522"/></g>`;
  const put = (x, y, s, eyes, flip = false) => `<g transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s}) translate(-742 -858)"><use href="#catFlat"/><use href="#${eyes}"/></g>`;
  const r = rng(111);
  const hill = 'M560 300 C 640 236, 760 214, 900 218 S 1120 232, 1200 214 L1200 300 Z';
  const body = `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, 140, { yMax: 200 })}
<circle cx="1080" cy="70" r="80" fill="url(#glow)"/><circle cx="1080" cy="70" r="30" fill="#fff6d8"/><circle cx="1092" cy="62" r="26" fill="#1a1a3e"/>
<path d="M0 300 C 200 262, 380 258, 600 270 S 960 250, 1200 262 L1200 300 Z" fill="#141a38"/>
<path d="${hill}" fill="#0c1128"/>
${put(740, 226, 0.14, 'catOpen')}${put(905, 224, 0.12, 'catShut', true)}${put(1060, 230, 0.1, 'catOpen', true)}`;
  return svg(cat + lin('sky', [[0, '#0b0f2a'], [1, '#232a5c']]) + rad('glow', [[0, '#fff3c0', 0.45], [1, '#fff3c0', 0]]), body);
} };

B.felt = { name: 'Card table', draw() {
  const r = rng(122);
  let suits = '';
  const S = ['♠', '♥', '♦', '♣'];
  for (let i = 0; i < 34; i++) { const x = f(r() * W), y = f(r() * H); suits += `<text x="${x}" y="${y}" font-size="${f(16 + r() * 22)}" fill="#ffffff" opacity=".06" transform="rotate(${f((r() - 0.5) * 50)} ${x} ${y})" font-family="Segoe UI Symbol, sans-serif">${S[i % 4]}</text>`; }
  const chip = (x, y, c, n) => { let g = ''; for (let k = 0; k < n; k++) g += `<g transform="translate(${x} ${y - k * 7})"><ellipse rx="34" ry="13" cy="6" fill="#00000055"/><ellipse rx="34" ry="13" fill="${c}"/><ellipse rx="34" ry="13" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="9 9" opacity=".85"/><ellipse rx="22" ry="8" fill="none" stroke="#fff" stroke-width="1.5" opacity=".6"/></g>`; return g; };
  const card = (x, y, a, txt, c) => `<g transform="translate(${x} ${y}) rotate(${a})"><rect x="-44" y="-62" width="88" height="124" rx="9" fill="#00000040" transform="translate(4 5)"/><rect x="-44" y="-62" width="88" height="124" rx="9" fill="#fbf8f0"/>
<text x="-34" y="-36" font-size="22" font-weight="700" fill="${c}" font-family="Georgia, serif">${txt[0]}</text><text x="-35" y="-14" font-size="18" fill="${c}" font-family="Segoe UI Symbol, sans-serif">${txt[1]}</text>
<text x="0" y="22" font-size="46" text-anchor="middle" fill="${c}" font-family="Segoe UI Symbol, sans-serif">${txt[1]}</text></g>`;
  const body = `<rect width="${W}" height="${H}" fill="url(#felt)"/>${suits}
<ellipse cx="900" cy="330" rx="520" ry="150" fill="none" stroke="#f2d27a" stroke-width="2" opacity=".35"/>
${card(860, 150, -12, ['A', '♠'], '#1a1a22')}${card(930, 140, 8, ['K', '♥'], '#c8283c')}
${chip(1060, 210, '#c8283c', 4)}${chip(1130, 236, '#1f5fd1', 3)}${chip(740, 236, '#e8b52c', 2)}`;
  return svg(`<radialGradient id="felt" cx=".7" cy=".45" r=".8"><stop offset="0" stop-color="#23824f"/><stop offset=".7" stop-color="#11502f"/><stop offset="1" stop-color="#0a321d"/></radialGradient>`, body);
} };

B.sunflower = { name: 'Golden spiral', draw() {
  let dots = '';
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 1; i < 800; i++) {
    const rr = 4.6 * Math.sqrt(i), a = i * ga, x = 880 + rr * Math.cos(a), y = 150 + rr * Math.sin(a);
    const t = i / 800;
    dots += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(1 + t * 2.6)}" fill="hsl(${f(40 + t * 140)} 80% ${f(64 - t * 12)}%)" opacity="${f(1 - t * 0.35)}"/>`;
  }
  return svg(`<radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="880" cy="150" r="620"><stop offset="0" stop-color="#211d38"/><stop offset="1" stop-color="#08080f"/></radialGradient>`, `<rect width="${W}" height="${H}" fill="url(#bg)"/>${dots}`);
} };

fs.mkdirSync(OUT, { recursive: true });
const list = [];
for (const [id, b] of Object.entries(B)) {
  fs.writeFileSync(path.join(OUT, id + '.svg'), b.draw());
  list.push({ id, name: b.name });
}
// the list the Hub tab shows (renderer/chat.js loads it with the page)
fs.writeFileSync(path.join(OUT, 'banners.js'), `/* Drift's own hub banners, made by scripts/make-banners.js: don't edit by hand */\r\nwindow.DRIFT_BANNERS = ${JSON.stringify(list)};\r\n`);
console.log(`${list.length} banners in ${OUT}`);
