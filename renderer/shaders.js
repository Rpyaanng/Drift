// Scene shaders. Each scene defines: vec3 scene(vec2 uv, vec2 p)
//   uv: 0..1 across the reference area (all monitors in Span mode, this monitor otherwise)
//   p : aspect-correct coords, y in -0.5..0.5, x in -aspect/2..aspect/2
window.PALETTES = {
  aurora:   { name: 'Aurora',   c: ['#040816', '#0b3a52', '#22c08a', '#b58cff'] },
  ocean:    { name: 'Ocean',    c: ['#020a18', '#0a3a6e', '#1fa8c9', '#d8f6ff'] },
  sunset:   { name: 'Sunset',   c: ['#12061f', '#6a1b5e', '#f2643d', '#ffd38a'] },
  forest:   { name: 'Forest',   c: ['#04100b', '#14452f', '#6fae4a', '#f1e9b8'] },
  ember:    { name: 'Ember',    c: ['#0a0403', '#5a1208', '#e8601c', '#ffd27a'] },
  lavender: { name: 'Lavender', c: ['#0d0820', '#3d2a78', '#b07ae0', '#ffd9f2'] },
  rose:     { name: 'Rosé',     c: ['#14080e', '#6b2440', '#e58aa0', '#ffe9dc'] },
  mono:     { name: 'Moonlight', c: ['#05070a', '#27323f', '#8496a8', '#f2f6fa'] },
  dark:     { name: 'Dark',     c: ['#000000', '#0a0c11', '#2a3340', '#77818f'] },   // dim on purpose: for a dark room at night
};

window.SCENES = [
  { id: 'aurora',  name: 'Aurora' },
  { id: 'nebula',  name: 'Nebula' },
  { id: 'silk',    name: 'Silk' },
  { id: 'water',   name: 'Deep Water' },
  { id: 'stars',   name: 'Starfield' },
  { id: 'lava',    name: 'Lava Lamp' },
  { id: 'ridges',  name: 'Ridgelines' },
  { id: 'ripples', name: 'Ripples' },
  { id: 'mandala', name: 'Mandala' },
  { id: 'bokeh',   name: 'Bokeh' },
  { id: 'lines',   name: 'Horizon Lines' },
  { id: 'sierpinski', name: 'Sierpiński Zoom', group: 'algo' },
  { id: 'sorting',    name: 'Sorting',         group: 'algo' },
  { id: 'life',       name: 'Game of Life',    group: 'algo' },
  { id: 'maze',       name: 'Maze Solver',     group: 'algo' },
  { id: 'julia',      name: 'Julia Set',       group: 'algo' },
  { id: 'hilbert',    name: 'Hilbert Curve',   group: 'algo' },
  { id: 'voronoi',    name: 'Voronoi',         group: 'algo' },
  { id: 'prim',       name: 'Prim’s Circuit',  group: 'algo' },
  { id: 'automata',   name: 'Rule Engine',     group: 'algo' },
  { id: 'quadtree',   name: 'Quadtree',        group: 'algo' },
  { id: 'fourier',    name: 'Fourier Waves',   group: 'algo' },
  { id: 'polyhedra',  name: 'Platonic Solids', group: '3d' },
  { id: 'globe',      name: 'Wire Globe',      group: '3d' },
  { id: 'tunnel',     name: 'Hex Tunnel',      group: '3d' },
  { id: 'cubes',      name: 'Cube City',       group: '3d' },
  { id: 'lattice',    name: 'Lattice',         group: '3d' },
  { id: 'menger',     name: 'Menger Sponge',   group: '3d' },
  { id: 'goldenswirl', name: 'Golden Swirl', group: '3d', fps: 30 },
  { id: 'quasi',       name: 'Quasicrystal',      group: 'geo' },
  { id: 'hyperbolic',  name: 'Hyperbolic Tiling', group: 'geo' },
  { id: 'apollonian',  name: 'Apollonian Gasket', group: 'geo' },
  { id: 'phyllotaxis', name: 'Phyllotaxis',       group: 'geo' },
  { id: 'rose',        name: 'Rose Curves',       group: 'geo' },
  { id: 'chladni',     name: 'Chladni Plate',     group: 'geo' },
  { id: 'lake',    name: 'Mountain Lake', group: 'land' },
  { id: 'pines',   name: 'Misty Forest',  group: 'land' },
  { id: 'dunes',   name: 'Desert Dunes',  group: 'land' },
  { id: 'seaside', name: 'Ocean Sunset',  group: 'land' },
  { id: 'meadow',  name: 'Rolling Hills', group: 'land' },
  { id: 'canyon',  name: 'Canyon Night',  group: 'land' },
  { id: 'rain',    name: 'Rainy Window',  group: 'weather' },
  { id: 'storm',   name: 'Thunderstorm',  group: 'weather' },
  { id: 'snow',    name: 'Snowfall',      group: 'weather' },
  { id: 'fog',     name: 'Valley Fog',    group: 'weather' },
  { id: 'bounce', name: 'Bouncing Logo', group: 'retro', fps: 60 },
  { id: 'glowstars', name: 'Glow Stars', group: 'retro', fps: 30 },
  { id: 'backseat', name: 'Back Seat', group: 'retro', fps: 30 },
  { id: 'latenight', name: 'Late-Night TV', group: 'retro', fps: 30 },
  { id: 'mystify', name: 'Mystify', group: 'retro', fps: 60 },
  { id: 'flipclock', name: 'Flip Clock', group: 'retro', fps: 30 },
  { id: 'fishtank', name: 'Fish Tank', group: 'retro', fps: 30 },
  { id: 'wallpaper', name: 'Wallpaper Maker', group: 'studio' },
  { id: 'blackjack', name: 'Blackjack', group: 'games', game: true },       // the Games room: never in the rotation (main.js GAMES)
  { id: 'roulette', name: 'Roulette', group: 'games', game: true },
  { id: 'poker', name: "Texas Hold'em", group: 'games', game: true },
  { id: 'sketch', name: 'Sketch & Guess', group: 'multi', game: true },       // (a hub only: it needs people)
  { id: 'pachinko', name: 'Pachinko', group: 'games', game: true },       // (one machine everyone at it plays together)
  { id: 'crane', name: 'Crane Game', group: 'games', game: true },       // (one seat: everyone else watches, in line)
  { id: 'pusher', name: 'Coin Pusher', group: 'games', game: true },       // (one machine everyone drops coins into: pusher.js)
  { id: 'stacker', name: 'Stacker', group: 'games', game: true },       // (everyone their own tower: stacker.js)
  { id: 'scratch', name: 'Scratch Cards', group: 'games', game: true },       // (scratch.js)
  { id: 'derby', name: 'Cat Derby', group: 'games', game: true },       // (one race everyone bets on: derby.js)
  { id: 'mines', name: 'Mines', group: 'games', game: true },       // (everyone their own grid: mines.js)
  { id: 'pulse', name: 'Pulse', group: 'multi', game: true },       // (Beat-Sweep battle royale for 4–16 players or solo practice: pulse.js)
  { id: 'slots', name: 'Scene Slots', group: 'games', game: true },       // (always your own: a scene token in, a locked scene unlocked: renderer/slots.js)
];

window.SHADER_VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

window.SHADER_HEAD = `
precision highp float;
uniform vec2 uRes;
uniform vec4 uView;
uniform float uAspect;
uniform float uTime;
uniform vec3 uAudio;
uniform float uBright;
uniform vec3 uC0, uC1, uC2, uC3;
uniform sampler2D uData;   // algorithm simulation state
uniform vec2 uDataSize;
uniform sampler2D uSpec;   // row 0: 64-band spectrum (low -> high), row 1: waveform
uniform float uReact;      // sound reactivity
uniform float uBeat;       // 1 on a beat, decays to 0
uniform vec4 uBeatAge;     // seconds since each of the last four beats
uniform float uATime;      // a clock that runs faster when the music is loud
uniform float uOverlay;    // 0 none, 1 spectrum bars, 2 waveform

float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash21(i), hash21(i+vec2(1,0)), f.x), mix(hash21(i+vec2(0,1)), hash21(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5; mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++){ v += a * noise(p); p = m * p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
float fbm3(vec2 p){
  float v = 0.0, a = 0.5; mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 3; i++){ v += a * noise(p); p = m * p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
float spec(float x){ if (uReact < 0.001) return 0.0; return texture2D(uSpec, vec2(clamp(x, 0.0, 1.0) * (63.0 / 64.0) + 0.5 / 64.0, 0.25)).r * uReact; }
float wave(float x){ return (texture2D(uSpec, vec2(clamp(x, 0.0, 1.0) * (63.0 / 64.0) + 0.5 / 64.0, 0.75)).r - 0.5) * 2.0; }
float beatRings(vec2 p, vec2 c, float speed){      // a soft ring expands from c on every beat
  if (uReact <= 0.0) return 0.0;
  float r = length(p - c), s = 0.0;
  for (int i = 0; i < 4; i++){
    float a = uBeatAge[i];
    float d = (r - a * speed) * 14.0;
    s += exp(-d*d - a * 1.3) * step(a, 5.0);
  }
  return s * uReact;
}
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0); return length(pa - ba * h); }
vec3 pal(float t){
  t = clamp(t, 0.0, 1.0) * 3.0;
  vec3 c = mix(uC0, uC1, smoothstep(0.0, 1.0, t));
  c = mix(c, uC2, smoothstep(1.0, 2.0, t));
  return mix(c, uC3, smoothstep(2.0, 3.0, t));
}
float stars(vec2 p, float scale){
  vec2 g = p * scale, id = floor(g), f = fract(g) - 0.5;
  float h = hash21(id);
  vec2 o = vec2(hash21(id + 7.13), hash21(id + 3.71)) - 0.5;
  float d = length(f - o * 0.7);
  float tw = 0.55 + 0.45 * sin(uTime * (0.4 + h * 1.6) + h * 40.0);
  return smoothstep(0.085, 0.0, d) * step(0.7, h) * tw;
}
`;

window.SHADER_TAIL_PLAIN = `
void main(){
  vec2 uv = uView.xy + (gl_FragCoord.xy / uRes) * uView.zw;
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  vec3 col = scene(uv, p);
  col *= uBright * (1.0 + 0.22 * uAudio.x + 0.12 * uBeat * uReact);
  col = col / (1.0 + 0.18 * col);                         // gentle roll-off, no harsh clipping
  col += (hash21(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0; // dither: no banding in dark gradients
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

window.SHADER_TAIL = `
// ---- visualizer overlays: drawn over the scene, in its palette, and lighting it up a little where they glow ----
float ovSpec(float x){ return texture2D(uSpec, vec2(clamp(x, 0.0, 1.0) * (63.0 / 64.0) + 0.5 / 64.0, 0.25)).r; }
float ovPeak(float x){ return texture2D(uSpec, vec2(clamp(x, 0.0, 1.0) * (63.0 / 64.0) + 0.5 / 64.0, 0.25)).g; }
float ovWaveAt(float i){ return (texture2D(uSpec, vec2((clamp(i, 0.0, 63.0) + 0.5) / 64.0, 0.75)).r - 0.5) * 2.0; }
vec2 ovWave(float x){ // Catmull-Rom height and slope from the same four samples
  float f = clamp(x, 0.0, 1.0) * 63.0, i = floor(f), t = f - i;
  float a = ovWaveAt(i - 1.0), b = ovWaveAt(i), c = ovWaveAt(i + 1.0), d = ovWaveAt(i + 2.0);
  float j = 2.0 * a - 5.0 * b + 4.0 * c - d, k = 3.0 * (b - c) + d - a;
  return vec2(b + 0.5*t*(c-a + t*(j + t*k)),
              x >= 1.0 ? 0.0 : 31.5*(c-a + t*(2.0*j + 3.0*t*k)));
}
float ovCapsule(vec2 q, float hw, float h){ return length(vec2(q.x, q.y - clamp(q.y, hw, max(h - hw, hw)))) - hw; }   // upright, from y=0 to y=h
float ovBox(vec2 q, float hw, float h){ vec2 d = vec2(abs(q.x), abs(q.y - h * 0.5)) - vec2(hw, h * 0.5); return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }   // sharp, from y=0 to y=h
float ovPill(vec2 q, float hw, float hh){ return length(vec2(max(abs(q.x) - hw + hh, 0.0), q.y)) - hh; }   // flat, centred on 0
float ovEnergy(float a, float b){ return (ovSpec(a) + ovSpec(mix(a, b, 0.33)) + ovSpec(mix(a, b, 0.66)) + ovSpec(b)) * 0.25; }

vec3 overlay(vec3 col, vec2 uv, vec2 p){
  float px = uView.w / uRes.y;                           // one pixel, in scene units (for AA)
  float refPx = uView.w / 1080.0;                        // 1080p-reference pixel (for consistent physical widths)
  float W = uAspect * 0.5, glowB = 1.0 + 0.6 * uBeat;
  if (uOverlay < 1.5){
    // Spectrum: the same skyline as Media's own screen (style.css #mediaBack .mbBars): 64 bars rising from the bottom edge,
    // mirrored out from the middle (bass in the centre), each a gradient from the palette's third colour to a lightened
    // fourth, see-through and fading out upward, a little brighter on the beat
    float N = 32.0, H = 0.24, padW = W * 0.97;          // 32 bars a side, 24% of the height, a 1.5% margin at each edge
    float m = abs(p.x) / padW;
    if (m < 1.0 && uv.y < H){
      float bi = floor(m * N), cellW = padW / N;
      float lx = (fract(m * N) - 0.5) * cellW, hw = max(cellW * 0.5 - refPx * 1.5, px * 0.5);    // a 3px-equiv gap between bars
      float v = clamp((ovSpec(2.0 * bi / 63.0) + ovSpec((2.0 * bi + 1.0) / 63.0)) * 0.5, 0.0, 1.0);   // two bands to a bar
      float h = (0.02 + 0.98 * v) * H, ly = uv.y;
      float r = min(refPx * 3.0, hw);                                                // rounded top corners
      vec2 q = vec2(abs(lx), abs(ly - (h - r) * 0.5)) - vec2(hw, (h + r) * 0.5) + r;  // a box from y=-r to h
      float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
      float am = max(max(uC2.r, uC2.g), max(uC2.b, 0.001));
      vec3 acc = am < 0.6 ? min(uC2 * 0.6 / am, 1.0) : uC2;                         // Drift's accent (app.js accentHex)
      vec3 bc = mix(acc, mix(uC3, vec3(1.0), 0.2), clamp(ly / h, 0.0, 1.0));
      float fadeUp = 1.0 - clamp((ly - 0.1 * H) / (0.9 * H), 0.0, 1.0);
      col = mix(col, bc, smoothstep(px * 0.5, -px * 0.5, d) * fadeUp * (0.42 + 0.12 * uBeat));
    }
  } else if (uOverlay < 2.5){
    // Waveform: a silk ribbon of three strands across the middle, tapering into the scene at both ends,
    // with a faint fill to the centre line and a glow that swells on the beat
    float env = pow(sin(3.14159 * clamp(uv.x, 0.0, 1.0)), 0.7);
    float fade = smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x);
    float e = ovEnergy(0.0, 0.5);
    col += pal(0.6) * exp(-abs(uv.y - 0.5) * 9.0) * e * 0.18 * glowB;
    for (int k = 0; k < 3; k++){
      float fk = float(k), amp = (k == 0 ? 0.17 : (k == 1 ? -0.09 : 0.06)) * env, sh = fk * 0.012;
      vec2 curve = ovWave(uv.x + sh);
      float y = 0.5 + curve.x * amp, slope = curve.y * amp / uAspect;
      float d = abs(uv.y - y) / sqrt(1.0 + slope * slope);
      vec3 lc = pal(mix(0.5, 0.95, uv.x) - fk * 0.12) * (k == 0 ? 1.25 : 0.8);
      float w = k == 0 ? 2.0 : 0.9;
      col += lc * fade * (smoothstep(refPx * w + px, refPx * w * 0.3, d) * (k == 0 ? 1.0 : 0.6) + exp(-d * (k == 0 ? 35.0 : 70.0)) * 0.45 * glowB);
      if (k == 0){
        float o = uv.y - 0.5, s = y - 0.5;
        col += lc * fade * step(0.0, o * s) * step(abs(o), abs(s)) * (0.05 + 0.1 * abs(o) / max(abs(s), 1e-3));
      }
    }
  } else {
    // Halo: a ring of bars around the middle of the picture (bass at the bottom, treble meeting at the top), breathing with
    // the bass, a soft light inside, and a ripple sent outward on every beat
    float bass = ovEnergy(0.0, 0.18), r = length(p), R0 = 0.19 + 0.025 * bass;
    float ang = atan(p.x, -p.y), m = abs(ang) / 3.14159;
    float N = 52.0, bi = floor(m * N), fc = (bi + 0.5) / N;
    float da = (fract(m * N) - 0.5) * 3.14159 / N, lat = r * sin(da), rad = r * cos(da) - R0;
    float v = ovSpec(fc * 0.8), pk = ovPeak(fc * 0.8), len = 0.006 + v * 0.15, hw = 0.0032;
    vec3 bc = pal(0.4 + 0.55 * clamp(rad / 0.15, 0.0, 1.0)) * (0.9 + 0.8 * v);
    col *= mix(0.72, 1.0, smoothstep(R0 * 0.2, R0 * 1.4, r));                        // a darker lens inside the ring
    col += pal(0.5) * exp(-r * r * 30.0) * (0.08 + 0.4 * bass) * glowB;                // light inside
    col += pal(0.7) * smoothstep(refPx * 1.5, 0.0, abs(r - R0 + 0.012)) * 0.6;       // the inner rim
    col += pal(0.7) * exp(-abs(r - R0 + 0.012) * 60.0) * 0.15 * glowB;
    float d = ovCapsule(vec2(lat, rad), hw, len), a = smoothstep(px, -px, d);
    col = mix(col, bc, a * 0.9);
    col += bc * exp(-max(d, 0.0) * 80.0) * 0.25 * (0.3 + v) * glowB;
    float dc = ovPill(vec2(lat, rad - (0.006 + pk * 0.15 + 0.008)), hw * 1.1, max(refPx * 1.2, 0.0015));
    col = mix(col, pal(0.95) * 1.2, smoothstep(px, -px, dc) * smoothstep(0.03, 0.1, pk) * 0.85);
    for (int i = 0; i < 4; i++){                                                     // beat ripples
      float t = uBeatAge[i], rr = R0 + 0.02 + t * 0.32;
      col += pal(0.85) * exp(-pow((r - rr) * 90.0, 2.0)) * exp(-t * 2.2) * step(t, 3.0) * 0.5;
    }
  }
  return col;
}

void main(){
  vec2 uv = uView.xy + (gl_FragCoord.xy / uRes) * uView.zw;
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  vec3 col = scene(uv, p);
  col *= uBright * (1.0 + 0.22 * uAudio.x + 0.12 * uBeat * uReact);
  if (uOverlay > 0.5) col = overlay(col, uv, p);
  col = col / (1.0 + 0.18 * col);                         // gentle roll-off, no harsh clipping
  col += (hash21(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0; // dither: no banding in dark gradients
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

window.SCENE_SRC = {

// The Blackjack scene's room (the table itself is drawn over it: renderer/blackjack.js). A dark room in the palette's darkest
// colour, one low lamp above the table in the accent (warmed a little, so cards read true), its light falling in a cone
// through slow haze, and a soft dark edge. The music swells the lamp a touch.
blackjack: `
vec3 scene(vec2 uv, vec2 p){
  vec3 lamp = mix(uC2, vec3(1.0, 0.9, 0.76), 0.3);
  vec3 col = uC0 * 0.6 + uC1 * 0.06;
  vec2 q = (p - vec2(0.0, 0.02)) * vec2(0.85, 1.5);
  float pool = exp(-dot(q, q) * 3.4);
  float w = (0.5 - p.y) * 0.34 + 0.1;
  float cone = smoothstep(w, w * 0.4, abs(p.x)) * smoothstep(-0.25, 0.45, p.y);
  float t = uTime * 0.035;
  float haze = fbm3(vec2(p.x * 2.4 + t, p.y * 3.2 - t * 0.7));
  // Fluted side walls catch a narrow rim of coloured light, clear of the play area.
  float side = abs(p.x) / uAspect;
  float rib = fract(side * 42.0);
  float rim = smoothstep(0.65, 1.0, rib) * (1.0 - smoothstep(0.96, 1.0, rib));
  float wash = smoothstep(0.19, 0.42, side) * (1.0 - smoothstep(0.39, 0.52, side));
  col += mix(uC1, uC2, rim * 0.38) * wash * (0.12 + 0.36 * uv.y * uv.y);
  col += lamp * pool * (0.2 + 0.05 * uAudio.x) + lamp * cone * haze * 0.14;
  col += lamp * exp(-dot(p - vec2(0.0, 0.5), p - vec2(0.0, 0.5)) * 30.0) * 0.25;       // the shade itself, glowing at the top
  col *= 1.0 - 0.55 * smoothstep(0.35, 0.95, length(p * vec2(0.6, 1.0)));
  return col;
}`,

aurora: `
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.07;
  vec3 col = mix(uC0 * 0.8 + uC1 * 0.1, uC0 * 1.1 + uC1 * 0.14, uv.y);
  col += vec3(0.9, 0.95, 1.0) * (stars(p, 34.0) + 0.6 * stars(p + 3.3, 61.0)) * 0.8;
  for (int i = 0; i < 3; i++){
    float fi = float(i);
    float x = p.x * (0.75 + fi * 0.22) + fi * 3.7;
    float w = fbm3(vec2(x * 0.7 + t * (1.0 + fi * 0.3), t * 0.6 + fi * 2.0)) + 0.046;
    float eq = spec(uv.x * 0.85 + 0.05 + fi * 0.04);
    float base = -0.36 + fi * 0.11 + (w - 0.5) * 0.42 - 0.09 * eq;
    float d = p.y - base;
    float ray = noise(vec2(x * 13.0 + w * 6.0, t * 1.6 + fi * 5.0));
    float fibre = noise(vec2(x * 86.0 + w * 21.0 - d * 3.0, t + fi));
    float curtain = smoothstep(-0.022, 0.065, d) * exp(-max(d, 0.0) * (2.6 + ray * 3.4));
    curtain *= (0.18 + 0.86 * ray) * (0.58 + 0.84 * fibre);
    float hem = 1.0 - smoothstep(0.0, 0.038, abs(d - 0.026));
    vec3 light = pal(0.42 + 0.115 * fi + d * 0.72) * curtain;
    light += mix(uC2, uC3, fi * 0.24) * hem * (0.055 + 0.24 * ray);
    col += light * (0.75 + 0.6 * uAudio.y + 1.2 * eq);
  }
  col += pal(0.85) * beatRings(p, vec2(0.0, -0.6), 0.5) * 0.25;
  float hz = smoothstep(-0.52, -0.4, p.y);
  return col * (0.55 + 0.45 * hz);
}`,

nebula: `
vec3 scene(vec2 uv, vec2 p){
  vec2 q = p * 0.85; float t = uTime * 0.025;
  vec2 w = vec2(fbm3(q + vec2(t, -t)), fbm3(q + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm3(q + 2.0 * w + vec2(1.7, 9.2) + t * 0.7), fbm3(q + 2.0 * w + vec2(8.3, 2.8) - t * 0.5));
  float f = fbm(q + 2.4 * r);
  float dust = 1.0 - smoothstep(0.0, 0.13, abs(f - 0.48));
  vec3 col = pal(f * f * 1.7 + 0.2 * length(r) - 0.06);
  col *= 1.0 - dust * (0.28 + 0.56 * w.x);
  col += uC3 * smoothstep(0.48, 0.62, f) * (1.0 - smoothstep(0.62, 0.74, f)) * r.y * 0.34;
  col *= 0.1 + 1.9 * f * f * (1.0 + 0.6 * uAudio.x) + 0.6 * spec(f * 0.8) * f;
  float s = stars(p, 30.0) + 0.7 * stars(p + 5.1, 55.0);
  col += vec3(1.0, 0.97, 0.92) * s * (1.0 - 0.75 * f) * (1.0 + 2.5 * uAudio.z);
  col += pal(0.9) * beatRings(p, vec2(0.0), 0.45) * 0.3 * (0.4 + f);
  return col;
}`,

silk: `
vec3 scene(vec2 uv, vec2 p){
  vec2 q = p * 1.35; float t = uTime * 0.12;
  for (int i = 1; i < 6; i++){
    float fi = float(i);
    float amp = 0.34 * (1.0 + 0.7 * uAudio.x);
    q.x += amp / fi * sin(fi * 1.7 * q.y + t + fi * 1.3);
    q.y += amp / fi * cos(fi * 1.5 * q.x + t * 0.8 + fi * 2.1);
  }
  float v = 0.5 + 0.5 * sin(q.x * 1.8 + q.y * 2.1);
  float sheen = pow(0.5 + 0.5 * sin((q.x - q.y) * 5.0 + v * 3.0), 6.0);
  vec3 col = pal(0.08 + v * 0.62);
  col += pal(0.95) * sheen * (0.16 + 0.6 * uAudio.z + 0.8 * spec(v));
  return col * (0.75 + 0.25 * v);
}`,

water: `
float web(vec2 q, float t){
  float v = 0.0, a = 1.0; mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++){
    q = m * q * 1.35 + vec2(sin(t + q.y * 1.3), cos(t * 0.9 + q.x * 1.1)) * 0.42;
    v += a * pow(1.0 - abs(sin(q.x) * sin(q.y)), 9.0);
    a *= 0.62;
  }
  return v;
}
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.22;
  float c = web(p * 3.2 + vec2(0.0, t * 0.15), t);
  float depth = smoothstep(-0.6, 0.6, p.y);
  vec3 col = pal(0.06 + 0.42 * depth);
  float shaft = (p.x + 0.32) / (1.6 - p.y);
  float rays = fbm3(vec2(shaft * 5.0, t * 0.35)) * fbm3(vec2(shaft * 17.0 + 4.0, -t * 0.25));
  col += mix(uC2, uC3, depth * depth) * rays * depth * (0.55 + depth);
  col += uC3 * c * c * depth * depth * 0.065;
  col += pal(0.92) * c * (0.10 + 0.22 * depth) * (1.0 + 1.6 * uAudio.y + 1.2 * spec(uv.x));
  col += pal(0.9) * beatRings(p, vec2(0.0, 0.7), 0.5) * 0.3;
  return col;
}`,

stars: `
vec3 scene(vec2 uv, vec2 p){
  float t = uTime;
  float band = fbm(p * 0.9 + vec2(t * 0.004, 0.0));
  float band2 = fbm(p * 2.3 - vec2(0.0, t * 0.003) + band);
  vec3 col = pal(0.08 + 0.75 * band * band2) * (0.4 + 1.1 * band2);
  vec3 tint = mix(uC3, vec3(1.0), 0.55);
  for (int i = 0; i < 5; i++){
    float fi = float(i);
    float tt = t + uATime * 6.0;
    vec2 q = p + vec2(tt * 0.004 * (1.0 + fi), tt * 0.0015 * fi) + fi * 11.3;
    col += tint * stars(q, 14.0 + fi * 11.0) * (2.0 - fi * 0.3) * (1.0 + 2.2 * uAudio.z + 1.5 * spec(0.55 + fi * 0.09));
  }
  col *= 1.0 + 0.6 * uAudio.x * band2;
  return col;
}`,

lava: `
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.35, f = 0.0;
  for (int i = 0; i < 14; i++){
    float fi = float(i);
    vec2 c = vec2(sin(t * (0.21 + 0.031 * fi) + fi * 2.4) * uAspect * 0.46,
                  sin(t * (0.17 + 0.043 * fi) + fi * 1.3) * 0.44);
    float r = 0.19 + 0.07 * sin(fi * 3.1) + 0.05 * uAudio.x + 0.04 * spec(fi / 14.0);
    f += r * r / (dot(p - c, p - c) + 0.0006);
  }
  float m = smoothstep(0.92, 1.12, f);
  vec3 bg = pal(0.05 + 0.2 * uv.y) + pal(0.5) * min(f, 1.0) * 0.16;
  vec3 blob = pal(0.44 + 0.5 * clamp((f - 1.0) * 0.1, 0.0, 1.0));
  vec3 col = mix(bg, blob * (1.0 + 0.5 * uAudio.y), m);
  return col + pal(0.85) * beatRings(p, vec2(0.0), 0.5) * 0.25;
}`,

ridges: `
float ridge(float x){ return noise(vec2(x, 3.7)) * 0.6 + noise(vec2(x * 2.3, 9.1)) * 0.28 + noise(vec2(x * 5.9, 1.3)) * 0.12; }
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.012;
  vec3 sky = pal(0.34 + 0.52 * smoothstep(-0.25, 0.55, -p.y + 0.3));
  sky = mix(sky, pal(0.2), smoothstep(0.1, 0.6, p.y));
  vec2 sp = p - vec2(0.0, 0.1);
  float sd = length(sp);
  float sr = 0.072 * (1.0 + 0.3 * uAudio.x + 0.25 * uBeat * uReact);
  vec3 col = sky + pal(0.97) * (smoothstep(sr + 0.004, sr, sd) * 0.9 + 0.22 * exp(-sd * 5.0) * (1.0 + 1.6 * uAudio.x));
  col += vec3(1.0) * stars(p, 40.0) * smoothstep(0.1, 0.45, p.y) * 0.6;
  for (int i = 0; i < 6; i++){
    float fi = float(i), depth = fi / 5.0;
    float h = 0.06 - depth * 0.44 + 0.10 * spec(uv.x) * (1.0 - depth) * step(fi, 1.5) + (ridge(p.x * (1.1 + fi * 0.45) + fi * 13.0 + t * (1.0 + fi * 1.4)) - 0.5) * (0.34 - depth * 0.14);
    float m = smoothstep(h + 0.002, h - 0.002, p.y);
    vec3 lc = mix(mix(sky, pal(0.3), 0.45), uC0 * 0.55, depth);
    float mist = exp(-(h - p.y) * 9.0) * (1.0 - depth) * 0.35;
    col = mix(col, lc + sky * mist, m);
  }
  return col;
}`,

ripples: `
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.5, v = 0.0;
  for (int i = 0; i < 6; i++){
    float fi = float(i);
    vec2 c = vec2(sin(t * (0.05 + 0.013 * fi) + fi * 4.0) * uAspect * 0.42, cos(t * (0.06 + 0.017 * fi) + fi * 2.0) * 0.38);
    float d = length(p - c);
    v += sin(d * 26.0 - uTime * 0.9 + fi * 1.7) * exp(-d * 1.5);
  }
  v *= 0.3 + 0.35 * uAudio.x;
  float n = fbm(p * 1.4 + uTime * 0.01);
  vec3 col = pal(0.26 + 0.24 * n + v * 0.5);
  col += pal(0.96) * pow(max(v, 0.0), 3.0) * 1.3;
  col += pal(0.95) * beatRings(p, vec2(0.0), 0.55) * 0.7;
  return col * 0.9;
}`,

mandala: `
vec3 scene(vec2 uv, vec2 p){
  float r = length(p), a = atan(p.y, p.x), n = 8.0;
  a = abs(mod(a + uTime * 0.01, 6.28318 / n) - 3.14159 / n);
  vec2 q = vec2(cos(a), sin(a)) * r;
  float f = fbm(q * 3.0 + vec2(-uTime * 0.045, uTime * 0.02));
  float g = fbm(q * 6.0 - f * 2.2 + uTime * 0.015);
  float rings = 0.5 + 0.5 * sin(r * 13.0 - uTime * 0.25 - uATime * 2.0 + f * 6.0);
  rings *= 0.7 + 1.8 * spec(r * 0.45);
  vec3 col = pal(0.1 + 0.75 * g * (0.55 + 0.45 * rings) + 0.15 * f);
  col *= 0.3 + 1.0 * g + 0.25 * rings * (1.0 + uAudio.y);
  col += pal(0.95) * beatRings(p, vec2(0.0), 0.5) * 0.45;
  return col * (1.0 - 0.25 * smoothstep(0.3, 2.8, r));
}`,

bokeh: `
vec3 scene(vec2 uv, vec2 p){
  float t = uTime;
  vec3 col = pal(0.08 + 0.2 * uv.y + 0.14 * fbm(p * 0.8 + t * 0.01));
  for (int i = 0; i < 4; i++){
    float fi = float(i), s = 2.2 + fi * 1.3;
    vec2 g = (p + vec2(t * 0.006 * (fi + 1.0), t * 0.009 + fi * 0.37)) * s + fi * 17.0;
    vec2 id = floor(g), f = fract(g) - 0.5;
    float h = hash21(id + fi * 7.7), h2 = hash21(id + 31.7), h3 = hash21(id + 77.1);
    vec2 o = 0.14 * vec2(sin(t * 0.18 * (0.5 + h) + h * 30.0), cos(t * 0.15 * (0.5 + h2) + h * 50.0));
    float rad = 0.10 + 0.2 * h2;
    float d = length(f - o);
    float disc = smoothstep(rad, rad * 0.78, d) * (0.85 + 0.15 * smoothstep(rad * 0.6, rad, d));
    float glow = (0.05 + 0.22 * h3) * (0.6 + 0.4 * sin(t * 0.25 + h * 20.0)) * step(0.3, h) * (1.0 + 0.7 * uAudio.x + 2.4 * spec(h));
    col += pal(0.38 + 0.6 * h) * disc * glow;
  }
  return col;
}`,

lines: `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = pal(0.04 + 0.16 * uv.y) * 0.8;
  for (int i = 0; i < 11; i++){
    float fi = float(i);
    float amp = 1.0 + 1.0 * uAudio.x + 3.0 * spec(fi / 11.0 + 0.03);
    float y = -0.44 + fi * 0.085
      + 0.05 * sin(p.x * 1.4 + uTime * 0.16 + fi * 0.7) * amp
      + 0.09 * (noise(vec2(p.x * 1.1 + fi * 5.0, uTime * 0.06 + fi)) - 0.5) * amp;
    float d = p.y - y;
    vec3 c = pal(0.3 + 0.065 * fi);
    col += c * (0.0022 / (abs(d) + 0.0022)) * (0.55 + 0.8 * spec(fi / 11.0 + 0.03));
    col += c * smoothstep(0.0, -0.3, d) * step(d, 0.0) * 0.035;
  }
  return col;
}`,

sierpinski: `
// Infinite zoom: every 8x the view lands on an identical copy of itself (fixed point of corner maps A, B, C).
vec3 scene(vec2 uv, vec2 p){
  vec2 A = vec2(0.0, 0.57735), B = vec2(-0.5, -0.288675), C = vec2(0.5, -0.288675);
  vec2 P = (C + 2.0 * B + 4.0 * A) / 7.0;
  float ph = fract(uTime * 0.03);
  float sc = 0.21 / sqrt(uAspect * uAspect + 1.0) * pow(8.0, -ph) / (1.0 + 0.05 * uAudio.x);
  vec2 w = P + p * sc;
  vec2 v0 = B - A, v1 = C - A, v2 = w - A;
  float d00 = dot(v0, v0), d01 = dot(v0, v1), d11 = dot(v1, v1), d20 = dot(v2, v0), d21 = dot(v2, v1);
  float den = d00 * d11 - d01 * d01;
  float b = (d11 * d20 - d01 * d21) / den, c = (d00 * d21 - d01 * d20) / den, a = 1.0 - b - c;
  vec3 bg = pal(0.04);
  if (min(a, min(b, c)) < 0.0) return bg;
  float level = -1.0, edge = 0.0;
  for (int i = 0; i < 22; i++){
    if (a >= 0.5){ a = 2.0 * a - 1.0; b *= 2.0; c *= 2.0; }
    else if (b >= 0.5){ b = 2.0 * b - 1.0; a *= 2.0; c *= 2.0; }
    else if (c >= 0.5){ c = 2.0 * c - 1.0; a *= 2.0; b *= 2.0; }
    else { level = float(i); edge = 0.5 - max(a, max(b, c)); break; }
  }
  if (level < 0.0) return pal(0.95);
  float k = level - 3.0 * ph;                 // colour follows depth so the loop is seamless
  float band = spec(fract(k / 8.0 + 0.0625));
  vec3 fillc = pal(0.2 + 0.6 * (0.5 + 0.5 * sin(k * 0.75))) * (0.14 + 0.2 * (0.5 + 0.5 * cos(k * 1.3)) + 0.6 * band);
  float es = edge * 0.866 / (pow(2.0, level) * sc);     // distance to the hole's edge, in screen units
  float line = (smoothstep(0.0022, 0.0, es) + 0.35 * exp(-es * 140.0)) * (0.75 + 1.0 * uAudio.x);
  vec3 col = fillc * (0.75 + 0.25 * smoothstep(0.0, 0.08, es)) + pal(0.92) * line;
  return col + pal(0.95) * beatRings(p, vec2(0.0), 0.5) * 0.35;
}`,

sorting: `
vec3 scene(vec2 uv, vec2 p){
  float n = uDataSize.x, x = uv.x * n, i = floor(x), fx = fract(x);
  vec4 d = texture2D(uData, vec2((i + 0.5) / n, 0.5));
  vec3 bg = pal(0.03 + 0.07 * uv.y);
  float gap = n > 140.0 ? 0.14 : 0.2;
  float inBar = step(gap * 0.5, fx) * step(fx, 1.0 - gap * 0.5);
  float base = 0.12, y = uv.y - base;
  float h = (0.05 + 0.76 * d.r) * (1.0 + 0.10 * uAudio.x);
  vec3 c = pal(0.28 + 0.68 * d.r) * (1.0 + 1.1 * spec(d.r));
  c = mix(c, pal(0.98) * 1.35, d.g * 0.85);          // the bars being compared / swapped
  c = mix(c, pal(0.85) * 1.2, d.b * 0.7);            // the "is it sorted?" sweep
  vec3 col = bg;
  if (y >= 0.0 && y < h) col = mix(bg, c * (0.6 + 0.4 * y / h), inBar);
  float ry = -y, rh = h * 0.3;
  if (ry > 0.0 && ry < rh) col = mix(bg, c * 0.22 * (1.0 - ry / rh), inBar);
  col += pal(0.98) * d.g * inBar * exp(-abs(y - h) * 40.0) * 0.6;
  return col;
}`,

life: `
vec3 scene(vec2 uv, vec2 p){
  vec2 n = uDataSize, g = uv * n, cell = floor(g), f = fract(g) - 0.5;
  vec4 d = texture2D(uData, (cell + 0.5) / n);
  vec4 soft = texture2D(uData, uv);
  vec3 col = pal(0.03 + 0.06 * uv.y);
  float aa = clamp((uView.w / uRes.y) * n.y * 0.75, 0.01, 0.16);
  float sq = smoothstep(0.42 + aa, 0.42 - aa, max(abs(f.x), abs(f.y)));
  col += pal(0.25 + 0.3 * d.g) * d.g * 0.3 * sq;
  col += pal(0.62 + 0.36 * d.b) * d.r * sq * (0.85 + 1.0 * uAudio.x + 0.8 * spec(uv.x));
  col += pal(0.8) * soft.r * 0.3 * (1.0 + 1.6 * uAudio.y);
  return col;
}`,

maze: `
vec3 scene(vec2 uv, vec2 p){
  vec2 n = uDataSize, cell = floor(uv * n);
  vec4 d = texture2D(uData, (cell + 0.5) / n);
  vec4 s = texture2D(uData, uv);
  vec3 col = pal(0.02 + 0.04 * uv.y);
  vec3 c = pal(0.2 + 0.3 * d.r) * (0.25 + 0.6 * d.r);
  if (d.g > 0.0) c = pal(0.3 + 0.6 * d.g) * (0.75 + 1.4 * spec(d.g));
  col = mix(col, c, step(0.01, d.r));
  col = mix(col, pal(0.98) * (1.3 + 0.8 * uAudio.y), d.b);
  col += pal(0.95) * (d.a * 1.3 + s.a * 0.8) * (1.0 + uAudio.x);
  col += pal(0.95) * s.b * 0.3;
  return col;
}`,

julia: `
vec3 scene(vec2 uv, vec2 p){
  float tiles = max(1.0, floor(uAspect / 1.78 + 0.5)), tw = uAspect / tiles;
  float tx = (p.x + uAspect * 0.5) / tw, ti = floor(tx);
  vec2 lp = vec2((fract(tx) - 0.5) * tw, p.y);
  float a = uTime * 0.035 + ti * 0.55;
  vec2 e1 = vec2(cos(a), sin(a)), e2 = vec2(cos(2.0 * a), sin(2.0 * a));
  vec2 c = (e1 * 0.5 - e2 * 0.25) * (0.985 - 0.01 * uAudio.x);     // just inside the main cardioid: connected, ornate sets
  vec2 z = lp * 2.4;
  float it = 0.0, trap = 10.0;
  for (int i = 0; i < 120; i++){
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    float r2 = dot(z, z);
    if (r2 > 256.0) break;
    trap = min(trap, abs(r2 - 0.36));
    it += 1.0;
  }
  if (it > 119.0) return pal(0.38 + 0.5 * (0.5 + 0.5 * cos(trap * 18.0 - uTime * 0.4))) * (0.5 + 0.25 * exp(-trap * 4.0) + 0.7 * uAudio.y);   // inside: contour bands
  float sm = (it - log2(log2(dot(z, z))) + 4.0) / 120.0;
  float t = pow(clamp(sm, 0.0, 1.0), 0.5);
  vec3 col = pal(0.04 + 0.92 * t) * (0.12 + 1.6 * t * t) * (1.0 + 1.3 * spec(t));
  col += pal(0.95) * exp(-trap * 14.0) * 0.25;
  return col + pal(0.9) * beatRings(p, vec2(0.0), 0.5) * 0.3;
}`,

hilbert: `
vec2 hrot(float s, vec2 q, float rx, float ry){
  if (ry < 0.5){ if (rx > 0.5) q = s - 1.0 - q; q = q.yx; }
  return q;
}
vec2 d2xy(float n, float d){
  vec2 q = vec2(0.0); float t = d, s = 1.0;
  for (int k = 0; k < 8; k++){
    if (s >= n) break;
    float rx = mod(floor(t / 2.0), 2.0);
    float ry = mod(t + rx, 2.0);
    q = hrot(s, q, rx, ry);
    q += s * vec2(rx, ry);
    t = floor(t / 4.0); s *= 2.0;
  }
  return q;
}
float xy2d(float n, vec2 q){
  float d = 0.0, s = n / 2.0;
  for (int k = 0; k < 8; k++){
    if (s < 1.0) break;
    float rx = mod(floor(q.x / s), 2.0), ry = mod(floor(q.y / s), 2.0);
    d += s * s * mix(ry, 3.0 - ry, rx);
    q = mod(q, s);
    q = hrot(s, q, rx, ry);
    s /= 2.0;
  }
  return d;
}
vec3 scene(vec2 uv, vec2 p){
  float tiles = max(1.0, floor(uAspect + 0.25)), tw = uAspect / tiles;
  float side = min(1.0, tw) * 0.9;
  float tx = (p.x + uAspect * 0.5) / tw, ti = floor(tx);
  vec2 lp = vec2((fract(tx) - 0.5) * tw, p.y) / side + 0.5;
  vec3 col = pal(0.03 + 0.06 * uv.y);
  if (lp.x < 0.0 || lp.x >= 1.0 || lp.y < 0.0 || lp.y >= 1.0) return col;
  float N = 64.0, total = N * N;
  vec2 cell = floor(lp * N), f = fract(lp * N) - 0.5;
  float d = xy2d(N, cell);
  float ph = fract(uTime * 0.02 + ti * 0.29);
  float head = min(ph / 0.8, 1.0) * total;
  float fade = 1.0 - smoothstep(0.9, 1.0, ph);
  float lw = 0.12 + 0.12 * uAudio.x, dist = 10.0;
  if (d >= 1.0){
    vec2 dp = d2xy(N, d - 1.0) - cell;
    float k = clamp((head - d + 0.5) * 2.0, 0.0, 1.0);
    if (k > 0.0) dist = min(dist, sdSeg(f, dp * 0.5, dp * 0.5 * (1.0 - k)));
  }
  if (d < total - 1.0){
    vec2 dn = d2xy(N, d + 1.0) - cell;
    float k2 = clamp((head - d) * 2.0, 0.0, 1.0);
    if (k2 > 0.0) dist = min(dist, sdSeg(f, vec2(0.0), dn * 0.5 * k2));
  }
  float age = clamp((head - d) / total, 0.0, 1.0);
  vec3 lc = pal(0.95 - 0.62 * age) * (1.0 + 1.3 * spec(1.0 - age));
  col += lc * smoothstep(lw, lw - 0.06, dist) * fade;
  col += lc * exp(-dist * 7.0) * 0.18 * fade;
  col += pal(0.98) * exp(-abs(head - d) * 0.08) * exp(-length(f) * 3.0) * (1.0 - step(total, head)) * 1.2;
  return col;
}`,

voronoi: `
vec3 scene(vec2 uv, vec2 p){
  vec2 g = p * 5.5, id = floor(g), f = fract(g);
  float d1 = 8.0, d2 = 8.0; vec2 best = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
    vec2 o = vec2(float(i), float(j));
    vec2 h = vec2(hash21(id + o), hash21(id + o + 19.1));
    vec2 pt = o + 0.5 + 0.42 * sin(uTime * 0.22 + 6.2831 * h + uATime * 0.6);
    float d = length(pt - f);
    if (d < d1){ d2 = d1; d1 = d; best = id + o; } else if (d < d2) d2 = d;
  }
  float hh = hash21(best), border = d2 - d1;
  vec3 col = pal(0.12 + 0.55 * hh) * (0.35 + 0.5 * (1.0 - d1)) * (0.6 + 2.0 * spec(hh));
  col += pal(0.93) * smoothstep(0.07, 0.0, border) * (0.45 + 1.2 * uAudio.x);
  col += pal(0.98) * smoothstep(0.06, 0.0, d1) * (0.7 + uAudio.z);
  return col + pal(0.9) * beatRings(p, vec2(0.0), 0.5) * 0.3;
}`,

prim: `
vec3 scene(vec2 uv, vec2 p){
  vec2 g = uv * uDataSize, f = fract(g) - 0.5;
  vec4 node = floor(texture2D(uData, (floor(g)+0.5)/uDataSize)*255.0+0.5);
  vec4 bits = vec4(1.0,2.0,4.0,8.0);
  vec4 links = mod(floor(node.r/bits),2.0);
  vec4 arms = vec4(f,-f).xzyw;
  float along = max(max(arms.x*links.x,arms.y*links.y),max(arms.z*links.z,arms.w*links.w));
  float back = max(0.0,dot(arms,mod(floor(node.b/bits),2.0)));
  float depth = node.g + along - 2.0*back;
  float d = sqrt(max(0.0,dot(f,f)-along*along));
  float r = length(f);
  float aa = min(0.15,0.7*uDataSize.y*uView.w/uRes.y);
  float t = mod(uTime,32.0);
  float wave = fract((depth-t*6.0)/24.0);
  float pulse = exp(-wave*10.0) + exp((wave-1.0)*60.0);
  float terminal = 1.0-step(1.5,dot(links,vec4(1.0)));
  float pad = 1.0-smoothstep(0.13-aa,0.13+aa,abs(r-0.16)+0.08);
  float wire = 1.0-smoothstep(0.044-aa,0.044+aa,d);
  vec3 ink = pal(0.46+0.22*sin(depth*0.12-t*0.55)+0.28*pulse);
  vec3 col = ink*(wire+0.34*exp(-9.0*d)) + uC2*terminal*pad;
  col += uC3*(pulse*(1.7+uAudio.x)*exp(-5.0*d)+exp(-12.0*r)*(0.65+terminal));
  float fade = smoothstep(0.0,1.0,t)*smoothstep(0.0,1.0,32.0-t);
  return pal(0.06+0.06*exp(-3.0*length(p))) + col*fade;
}`,

automata: `
vec3 scene(vec2 uv, vec2 p){
  float t = mod(uTime,36.0), r = length(p);
  float angle = atan(p.y,p.x+0.000001)/6.2831853;
  float radius = max(0.075,r);
  vec2 g = vec2(fract(angle+0.5+0.011*t+0.035*log(radius))*uDataSize.x,
                31.0*log(radius/0.075)+t*9.0);
  vec2 f = abs(fract(g)-0.5);
  vec2 state = texture2D(uData,(floor(g)+0.5)/uDataSize).rg;
  float aa = clamp(20.0*uView.w/(uRes.y*radius),0.01,0.35);
  float tile = 1.0-smoothstep(0.41-aa,0.41+aa,max(f.x,f.y));
  float band = 0.5+0.5*cos(0.17*g.y-2.3*t);
  vec3 ink = pal(0.36+0.34*state.g+0.26*band);
  vec3 col = ink*state.r*(0.23+tile*(0.74+uAudio.y+0.38*band));
  col += uC1*tile*(0.09+0.25*state.g);
  float rim = abs(r-0.084);
  col *= smoothstep(0.078,0.115,r);
  col += uC3*(0.95*exp(-420.0*rim)+0.35*exp(-36.0*rim))*(1.0+uAudio.x);
  return uC0 + col*smoothstep(0.0,1.2,t)*smoothstep(0.0,1.2,36.0-t);
}`,

quadtree: `
vec3 scene(vec2 uv, vec2 p){
  float t = uTime*0.32;
  vec2 q = rot(0.12*sin(t*0.27))*p + vec2(0.08*t,0.07*sin(t));
  float scale = 5.0, weight = 1.0;
  vec3 col = uC0;
  for(int i=0;i<5;i++){
    vec2 cell = floor(q*scale), f = fract(q*scale)-0.5;
    vec2 c = (cell+0.5)/scale;
    float field = sin(7.0*c.x+t)+sin(8.0*c.y-t)+cos(9.0*length(c-vec2(0.08*t,0.0))-t*1.6);
    float level = float(i);
    float split = i==4 ? 0.0 : smoothstep(-0.23,0.23,field+1.7-0.88*level);
    float aa = min(0.17,scale*uView.w/uRes.y);
    float d = length(f), rad = 0.38+0.045*sin(field*3.0+t)+0.045*uAudio.x;
    float disc = 1.0-smoothstep(rad-aa,rad+aa,d);
    float ring = 1.0-smoothstep(0.012,0.016+aa,abs(d-rad));
    float h = hash21(cell+level*17.0);
    vec3 tint = pal(0.22+0.12*level+0.25*h);
    float light = 0.68+dot(f,vec2(-0.55,0.75));
    vec3 bead = tint*(disc*light+0.16*exp(-5.0*d));
    bead += uC3*(ring*0.4+exp(-95.0*dot(f+vec2(0.12,-0.16),f+vec2(0.12,-0.16)))*0.6);
    col += weight*(1.0-split)*bead;
    weight *= split;
    if(weight<0.001) break;
    scale *= 2.0;
  }
  return col;
}`,

fourier: `
vec3 scene(vec2 uv, vec2 p){
  float x = p.x*6.5-uTime*0.55;
  // Advance each layer by two harmonics, retaining the partial sum.
  vec2 z = vec2(cos(x),sin(x));
  mat2 advance = rot(2.0*x);
  float sum = 0.0, slope = 0.0;
  vec3 col = pal(0.035+0.09*uv.y);
  float amp = 0.112+0.024*uAudio.x;
  float aa = uView.w/uRes.y;
  for(int i=0;i<13;i++){
    float k = float(i), h = k/12.0;
    sum += z.y/(2.0*k+1.0);
    slope += z.x;
    float y = 0.32-0.64*h+amp*sum;
    float dy = abs(p.y-y);
    float d = dy*inversesqrt(1.0+42.25*amp*amp*slope*slope);
    float glow = max(d,0.58*dy);
    float flash = pow(0.5+0.5*cos(6.2831853*h-uTime*0.85+p.x*2.5),6.0);
    vec3 ink = pal(0.34+0.48*h+0.17*flash);
    col *= 1.0-0.28*smoothstep(-aa,aa,y-p.y);
    col += ink*(0.31*exp(-85.0*glow)+0.13*exp(-25.0*glow));
    col += (ink+uC3*flash*0.6)*(1.0-smoothstep(0.001-aa,0.001+aa,d))*(1.0+uAudio.y);
    z = advance*z;
  }
  return col;
}`,

polyhedra: `
// The five Platonic solids, intersected exactly (no ray marching): each is a set of face planes.
vec4 faceN(int i, float k){
  vec3 n = vec3(1.0, 0.0, 0.0); float ok = 1.0;
  const float G = 1.618034, H = 0.618034;
  if (k < 0.5 || (k > 1.5 && k < 2.5)){            // tetrahedron (4 planes) and octahedron (4 pairs)
    if (i == 0) n = vec3(1.0, 1.0, 1.0); else if (i == 1) n = vec3(1.0, -1.0, -1.0); else if (i == 2) n = vec3(-1.0, 1.0, -1.0); else if (i == 3) n = vec3(-1.0, -1.0, 1.0); else ok = 0.0;
  } else if (k < 1.5){                              // cube
    if (i == 0) n = vec3(1.0, 0.0, 0.0); else if (i == 1) n = vec3(0.0, 1.0, 0.0); else if (i == 2) n = vec3(0.0, 0.0, 1.0); else ok = 0.0;
  } else if (k < 3.5){                              // dodecahedron
    if (i == 0) n = vec3(0.0, 1.0, G); else if (i == 1) n = vec3(0.0, 1.0, -G); else if (i == 2) n = vec3(1.0, G, 0.0); else if (i == 3) n = vec3(1.0, -G, 0.0);
    else if (i == 4) n = vec3(G, 0.0, 1.0); else if (i == 5) n = vec3(-G, 0.0, 1.0); else ok = 0.0;
  } else {                                          // icosahedron
    if (i == 0) n = vec3(1.0, 1.0, 1.0); else if (i == 1) n = vec3(1.0, -1.0, -1.0); else if (i == 2) n = vec3(-1.0, 1.0, -1.0); else if (i == 3) n = vec3(-1.0, -1.0, 1.0);
    else if (i == 4) n = vec3(0.0, H, G); else if (i == 5) n = vec3(0.0, H, -G); else if (i == 6) n = vec3(H, G, 0.0); else if (i == 7) n = vec3(H, -G, 0.0);
    else if (i == 8) n = vec3(G, 0.0, H); else n = vec3(-G, 0.0, H);
  }
  return vec4(normalize(n), ok);
}
// distance from the nearest edge at surface point q, and which face it is on
float edgeAt(vec3 q, float k, out float face){
  float d1 = -1e5, d2 = -1e5; face = 0.0;
  for (int i = 0; i < 10; i++){
    vec4 f = faceN(i, k); if (f.w < 0.5) continue;
    float v = dot(q, f.xyz), id = float(i);
    if (k > 0.5){ if (v < 0.0) id += 10.0; v = abs(v); }
    if (v > d1){ d2 = d1; d1 = v; face = id; } else if (v > d2) d2 = v;
  }
  return d1 - d2;
}
vec3 scene(vec2 uv, vec2 p){
  float tiles = max(1.0, floor(uAspect / 1.6 + 0.5)), tw = uAspect / tiles;
  float tx = (p.x + uAspect * 0.5) / tw, ti = floor(tx);
  vec2 lp = vec2((fract(tx) - 0.5) * tw, p.y);
  vec3 col = mix(uC0 * 0.7, uC0 * 1.15 + uC1 * 0.2, uv.y);
  col += vec3(0.9, 0.95, 1.0) * stars(p, 30.0) * 0.5;
  float seq = uTime / 26.0 + ti * 0.37, ph = fract(seq), k = mod(floor(seq) + ti * 2.0, 5.0);
  float grow = smoothstep(0.0, 0.07, ph) * (1.0 - smoothstep(0.93, 1.0, ph));
  float R = 0.42 * grow * (1.0 + 0.1 * uAudio.x * uReact + 0.05 * uBeat * uReact);
  float r = R * (k < 0.5 ? 0.3333 : k < 2.5 ? 0.57735 : 0.79465);     // face distance for a fixed corner distance
  vec3 ro = vec3(0.0, 0.0, -2.2), rd = normalize(vec3(lp, 1.6));
  float a1 = uTime * 0.23 + ti * 1.7 + uATime * 0.15, a2 = uTime * 0.17 + ti;
  ro.yz *= rot(a2); rd.yz *= rot(a2); ro.xz *= rot(a1); rd.xz *= rot(a1);
  float tn = -1e5, tf = 1e5;
  for (int i = 0; i < 10; i++){
    vec4 f = faceN(i, k); if (f.w < 0.5) continue;
    float a = dot(ro, f.xyz), b = dot(rd, f.xyz); if (abs(b) < 1e-5) b = 1e-5;
    if (k < 0.5){ float t = (r - a) / b; if (b > 0.0) tf = min(tf, t); else tn = max(tn, t); }
    else { float t1 = (-r - a) / b, t2 = (r - a) / b; tn = max(tn, min(t1, t2)); tf = min(tf, max(t1, t2)); }
  }
  float dc = length(cross(rd, ro));
  col += pal(0.6) * exp(-max(dc - R * 0.8, 0.0) * 7.0) * 0.16 * grow * (1.0 + 2.0 * uBeat * uReact);
  if (tf > tn && tn > 0.0 && grow > 0.01){
    float ff, fb, w = 0.035 * R;
    float ef = edgeAt(ro + rd * tn, k, ff), eb = edgeAt(ro + rd * tf, k, fb);
    float tone = hash21(vec2(ff, k) + 3.1), toneB = hash21(vec2(fb, k) + 3.1);
    col = mix(col, pal(0.3 + 0.45 * tone), 0.22);                         // glassy front face
    col += pal(0.5 + 0.4 * tone) * spec(tone * 0.8) * 0.9;                 // each face listens to its own band
    col += pal(0.45 + 0.4 * toneB) * spec(toneB * 0.8) * 0.35;
    col += pal(0.7) * smoothstep(w, w * 0.25, eb) * 0.4;
    col += pal(0.95) * smoothstep(w, w * 0.25, ef) * (0.9 + 1.4 * uAudio.x);
    col += pal(0.85) * exp(-ef / w * 0.5) * 0.25;
  }
  return col;
}`,

globe: `
vec3 scene(vec2 uv, vec2 p){
  float tiles = max(1.0, floor(uAspect / 1.6 + 0.5)), tw = uAspect / tiles;
  float tx = (p.x + uAspect * 0.5) / tw, ti = floor(tx);
  vec2 lp = vec2((fract(tx) - 0.5) * tw, p.y);
  vec3 col = mix(uC0 * 0.7, uC0 * 1.15 + uC1 * 0.2, uv.y);
  col += vec3(0.9, 0.95, 1.0) * stars(p, 30.0) * 0.5;
  vec3 ro = vec3(0.0, 0.0, -2.6), rd = normalize(vec3(lp, 1.6));
  float R = 0.4 * (1.0 + 0.08 * uAudio.x * uReact + 0.04 * uBeat * uReact);
  float b = dot(ro, rd), c = dot(ro, ro) - R * R, h = b * b - c, tFront = 1e5;
  float rotY = uTime * 0.16 + ti * 2.1;
  if (h > 0.0){
    float sq = sqrt(h); tFront = -b - sq;
    for (int s = 0; s < 2; s++){                 // back of the sphere first, then the front
      vec3 q = ro + rd * (s == 0 ? -b + sq : -b - sq);
      q.yz *= rot(0.42); q.xz *= rot(rotY);
      float lat = asin(clamp(q.y / R, -1.0, 1.0)), lon = atan(q.z, q.x);
      float dla = abs(fract(lat * 12.0 / 3.14159 + 0.5) - 0.5) * 3.14159 / 12.0;
      float dlo = abs(fract(lon * 24.0 / 6.28318 + 0.5) - 0.5) * 6.28318 / 24.0 * cos(lat);
      float w = 0.012, band = spec(abs(lat) / 1.5708 * 0.85);
      float line = smoothstep(w, w * 0.3, min(dla, dlo)), dot2 = smoothstep(0.035, 0.01, length(vec2(dla, dlo)));
      float gain = s == 0 ? 0.3 : 1.0;
      col += (pal(0.55 + 0.35 * abs(lat) / 1.5708) * line * (0.5 + 2.2 * band) + pal(0.97) * dot2 * (0.6 + 2.0 * band)) * gain;
    }
    col += pal(0.5) * pow(1.0 - sq / R, 3.0) * 0.5;       // soft rim
  }
  float dc = length(cross(rd, ro));
  col += pal(0.6) * exp(-max(dc - R, 0.0) * 9.0) * 0.14 * (1.0 + 2.0 * uBeat * uReact);
  // a tilted ring of bars around it: a circular equaliser
  vec3 n = vec3(0.0, 1.0, 0.0); n.yz *= rot(1.15 + 0.2 * sin(uTime * 0.11 + ti)); n.xy *= rot(0.35 * sin(uTime * 0.07 + ti * 1.3));
  float dn = dot(rd, n);
  if (abs(dn) > 1e-4){
    float t = -dot(ro, n) / dn;
    if (t > 0.0){
      vec3 hp = ro + rd * t, e1 = normalize(cross(n, vec3(0.0, 0.0, 1.0))), e2 = cross(n, e1);
      float rad = length(hp), fa = fract(atan(dot(hp, e2), dot(hp, e1)) / 6.28318 + uTime * 0.012);
      float nb = 72.0, fb = fract(fa * nb), s = spec(abs(fract(floor(fa * nb) / nb + 0.5) * 2.0 - 1.0) * 0.9);
      float r0 = R * 1.35, r1 = r0 + 0.03 + s * 0.3;
      float aaR = max(0.003, (uView.w / uRes.y) * 2.0);
      float bar = smoothstep(r0 - aaR, r0 + aaR, rad) * smoothstep(r1 + aaR, r1 - aaR, rad) * smoothstep(0.16, 0.24, fb) * smoothstep(0.84, 0.76, fb);
      float hidden = (h > 0.0 && t > tFront && rad < R) ? 0.0 : (h > 0.0 && t > tFront ? 0.4 : 1.0);
      col += pal(0.5 + 0.45 * (rad - r0) / 0.33) * bar * hidden * (0.8 + s);
    }
  }
  return col;
}`,

tunnel: `
vec3 scene(vec2 uv, vec2 p){
  vec2 c = p - 0.1 * vec2(sin(uTime * 0.13), 0.6 * cos(uTime * 0.17));
  c.x /= pow(max(1.0, uAspect / 1.78), 0.75);          // across several monitors the tunnel becomes a wide corridor
  float N = 6.0, seg = 6.28318 / N, a = atan(c.y, c.x) + uTime * 0.03;
  float side = floor(a / seg), am = a - (side + 0.5) * seg;
  float r = max(length(c) * cos(am) / cos(seg * 0.5), 1e-3);
  float depth = 0.35 / r, z = depth + uTime * 0.45 + uATime * 0.5;
  float zi = floor(z * 1.5), fz = fract(z * 1.5);
  float pu = (am / seg + 0.5) * 3.0, pi = floor(pu), fu = fract(pu);
  float hh = hash21(vec2(zi, mod(side, N) * 3.0 + pi) + 0.5);
  float aa = 0.012 * depth + 0.01;
  float frame = max(smoothstep(0.5 - 0.05 - aa, 0.5 - 0.02, abs(fz - 0.5)), smoothstep(0.5 - 0.04 - aa, 0.5 - 0.015, abs(fu - 0.5)));
  float band = spec(fract(hh * 7.0) * 0.9);
  float lit = step(0.45, hh) * (0.3 + 2.6 * band);
  vec3 col = pal(0.1 + 0.1 * hh) * 0.5;
  col += pal(0.3 + 0.55 * fract(hh * 3.0)) * lit * (1.0 - frame);
  col += pal(0.9) * frame * (0.35 + 0.8 * uAudio.x);
  float pulse = 0.0;
  for (int i = 0; i < 4; i++){ float ag = uBeatAge[i]; pulse += exp(-pow((depth - ag * 5.0) * 0.9, 2.0)) * exp(-ag * 0.9) * step(ag, 5.0); }
  col += pal(0.95) * pulse * uReact * (0.25 + 0.6 * frame);
  col *= exp(-depth * 0.24);
  col += pal(0.75) * exp(-r * 7.0) * (0.35 + 0.9 * uAudio.x);
  return col;
}`,

cubes: `
float colH(vec2 cell){
  float h = hash21(cell + 0.5), h2 = hash21(cell * 1.7 + 9.3);
  return 0.18 + 0.85 * h * h + 1.4 * spec(h2 * 0.9) + 0.06 * sin(uTime * 0.5 + cell.x * 0.7 + cell.y * 0.5);
}
vec3 scene(vec2 uv, vec2 p){
  vec3 ro = vec3(0.5, 3.1, uTime * 0.55), rd = normalize(vec3(p.x, p.y - 0.02, 1.25));
  rd.yz *= rot(0.36);
  rd.xz *= rot(0.12 * sin(uTime * 0.05));
  vec3 sky = mix(uC0 * 0.8, pal(0.22) * 0.65, exp(-abs(rd.y) * 5.0));
  sky += pal(0.65) * exp(-abs(rd.y) * 18.0) * (0.12 + 0.2 * uAudio.x);
  sky += vec3(0.8, 0.9, 1.0) * stars(rd.xy / (abs(rd.z) + 0.3), 26.0) * step(0.0, rd.y) * 0.35;
  if (rd.y >= -0.001) return sky;

  // Traverse the grid, intersecting an inset box in each cell. The gaps make
  // individual columns readable instead of merging into a solid height field.
  vec2 d2 = vec2(abs(rd.x) < 0.0001 ? (rd.x < 0.0 ? -0.0001 : 0.0001) : rd.x,
                 abs(rd.z) < 0.0001 ? (rd.z < 0.0 ? -0.0001 : 0.0001) : rd.z);
  vec3 invRd = 1.0 / vec3(d2.x, rd.y, d2.y);
  // Jump directly to the ceiling plane (y = 2.5, above all columns) to skip empty-air DDA steps.
  float tJump = max(0.0, (2.5 - ro.y) * invRd.y);
  vec2 startXZ = ro.xz + d2 * tJump;
  vec2 cell = floor(startXZ), stp = sign(d2), inv = abs(invRd.xz);
  vec2 tMax = vec2(tJump) + (cell + 0.5 + 0.5 * stp - startXZ) * invRd.xz;
  float floorT = -ro.y * invRd.y, maxT = min(floorT, 60.0), hitT = floorT, hTop = 0.0;
  vec3 nrm = vec3(0.0, 1.0, 0.0); vec2 hitCell = cell;
  bool hitBox = false;
  for (int i = 0; i < 72; i++){
    if (tJump > maxT) break;
    float t1 = min(tMax.x, tMax.y), hc = colH(cell);
    vec3 lo = vec3(cell.x + 0.09, 0.0, cell.y + 0.09);
    vec3 hi = vec3(cell.x + 0.91, hc, cell.y + 0.91);
    vec3 ta = (lo - ro) * invRd;
    vec3 tb = (hi - ro) * invRd;
    vec3 nearT = min(ta, tb), farT = max(ta, tb);
    float enter = max(max(nearT.x, nearT.y), nearT.z);
    float leave = min(min(farT.x, farT.y), farT.z);
    if (leave >= max(enter, 0.0) && enter < hitT){
      hitT = max(enter, 0.0); hTop = hc; hitCell = cell; hitBox = true;
      if (nearT.y >= nearT.x && nearT.y >= nearT.z) nrm = vec3(0.0, 1.0, 0.0);
      else if (nearT.x >= nearT.z) nrm = vec3(-stp.x, 0.0, 0.0);
      else nrm = vec3(0.0, 0.0, -stp.y);
      break;
    }
    if (t1 > maxT) break;
    if (tMax.x < tMax.y){ tMax.x += inv.x; cell.x += stp.x; }
    else { tMax.y += inv.y; cell.y += stp.y; }
  }
  vec3 q = ro + rd * hitT;
  vec3 col;
  if (hitBox){
    vec2 local = q.xz - hitCell - 0.5;
    float seed = hash21(hitCell + 0.5), lvl = spec(hash21(hitCell * 1.7 + 9.3) * 0.9);
    vec3 base = pal(0.26 + 0.25 * seed + 0.18 * min(hTop / 2.4, 1.0));
    // A narrow bevel-like highlight gives the surfaces a crisp, finished edge.
    float edge = nrm.y > 0.5 ? 0.41 - max(abs(local.x), abs(local.y)) :
                 min(hTop - q.y, 0.41 - (abs(nrm.x) > 0.5 ? abs(local.y) : abs(local.x)));
    float bevel = 1.0 - smoothstep(0.008, 0.035, max(edge, 0.0));
    float light = 0.38 + 0.62 * max(dot(nrm, normalize(vec3(-0.5, 0.85, -0.7))), 0.0);
    col = base * light * (0.75 + 0.35 * lvl);
    col += mix(base, pal(0.92), 0.55) * bevel * (0.20 + 0.45 * lvl);
    if (nrm.y < 0.5) col *= 0.68 + 0.32 * clamp(q.y / max(hTop, 0.01), 0.0, 1.0);
  } else {
    vec2 grid = abs(fract(q.xz) - 0.5);
    float seams = smoothstep(0.47, 0.5, max(grid.x, grid.y));
    col = mix(uC0 * 1.1, pal(0.22) * 0.28, seams);
  }
  return mix(sky, col, exp(-hitT * 0.055));
}`,

lattice: `
// An endless cubic lattice of rods and nodes; each node listens to its own frequency band.
float lnode(vec3 p){ if (uReact < 0.001) return 0.0; vec3 id = floor(p + 0.5); return spec(hash21(id.xy + id.z * 7.31) * 0.9); }
float lmap(vec3 p, float rodR){
  vec3 q = fract(p + 0.5) - 0.5;
  vec3 q2 = q * q;
  float rods = sqrt(min(q2.x + q2.y, min(q2.y + q2.z, q2.z + q2.x))) - rodR;
  float d2 = q2.x + q2.y + q2.z;
  float nd = d2 < 0.09 ? sqrt(d2) - 0.085 - 0.09 * lnode(p) : sqrt(d2) - 0.175;
  return min(rods, nd);
}
vec3 scene(vec2 uv, vec2 p){
  float z = uTime * 0.3 + uATime * 0.15;
  vec3 ro = vec3(0.5 + 0.18 * sin(uTime * 0.07), 0.5 + 0.18 * cos(uTime * 0.09), z);
  vec3 rd = normalize(vec3(p * rot(uTime * 0.03), 1.15));
  rd.xz *= rot(0.45 * sin(uTime * 0.05)); rd.yz *= rot(0.3 * sin(uTime * 0.041));
  float rodR = 0.022 + 0.012 * uAudio.x * uReact;
  float t = 0.0, glow = 0.0; bool hit = false;
  for (int i = 0; i < 68; i++){
    float d = lmap(ro + rd * t, rodR);
    if (d < 0.35) glow += exp(-d * 22.0) * 0.02;
    if (d < 0.0008 * t + 0.0004){ hit = true; break; }
    t += d * 0.96;
    if (t > 15.5) break;
  }
  vec3 fog = mix(uC0 * 0.8, pal(0.16), 0.5), col = fog;
  if (hit){
    vec3 q = ro + rd * t, lq = fract(q + 0.5) - 0.5; vec2 e = vec2(0.002, -0.002);
    vec3 n = normalize(e.xyy * lmap(q + e.xyy, rodR) + e.yyx * lmap(q + e.yyx, rodR) + e.yxy * lmap(q + e.yxy, rodR) + e.xxx * lmap(q + e.xxx, rodR));
    float diff = 0.25 + 0.75 * max(dot(n, -rd), 0.0), rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    float lvl = lnode(q), isNode = smoothstep(0.24, 0.12, length(lq));
    col = mix(pal(0.4 + 0.25 * sin(q.z * 0.6)) * 0.55, pal(0.55 + 0.4 * lvl) * (0.7 + 3.0 * lvl), isNode) * diff;
    col += pal(0.92) * rim * 0.6;
    col += pal(0.97) * exp(-abs(fract(q.z * 0.25 - uTime * 0.1) - 0.5) * 30.0) * (0.3 + uBeat * uReact) * (1.0 - isNode);
    col = mix(fog, col, exp(-t * 0.19));
  }
  return col + pal(0.7) * glow * (0.35 + 0.8 * uAudio.x);
}`,

goldenswirl: `
uniform float uTurn;
mat2 studioRotation;
float goldJoin(float a, float b, float k, float inv4k){
  float h = max(k-abs(a-b),0.0);
  return min(a,b)-h*h*inv4k;
}
// Evaluate all three turns in one radial slice. The ends disappear into
// the foot and the curled finial so the polar cut stays inside the cast.
float goldMap(vec3 p){
  float r = length(p.xz);
  float a = 0.5 + atan(p.x,p.z+0.00001)*0.15915494;
  float d = length(vec2(r-0.56,(p.y-0.105)*1.35))-0.424;
  // Turn 0 (t in [0,1]): only start taper active
  {
    float w = (0.358-0.033*a)*smoothstep(0.0,0.28,a);
    float coil = length(vec2(r-(0.765-0.214*a),(p.y-(0.115+0.51*a))*0.985))-w;
    d = goldJoin(d,coil,0.078,3.2051282);
  }
  // Turn 1 (t in [1,2]): no tapers active
  {
    float t = 1.0+a;
    float coil = length(vec2(r-(0.765-0.214*t),(p.y-(0.115+0.51*t))*0.985))-(0.358-0.033*t);
    d = goldJoin(d,coil,0.078,3.2051282);
  }
  // Turn 2 (t in [2,3]): only end taper + radius pinch active
  {
    float t = 2.0+a;
    float w = (0.358-0.033*t)*(1.0-smoothstep(2.57,3.0,t));
    float radius = 0.765-0.214*t-0.125*smoothstep(2.25,3.0,t);
    float coil = length(vec2(r-radius,(p.y-(0.115+0.51*t))*0.985))-w;
    d = goldJoin(d,coil,0.078,3.2051282);
  }
  float h = clamp((p.y-1.52)*1.6949153,0.0,1.0);
  vec2 bend = vec2(0.025+0.135*sin(4.95*h)-0.06*h,0.055*(1.0-h));
  float cap = length(vec3(p.xz-bend,p.y-1.52-0.59*h))-0.335*pow(1.0-h,1.32)-0.006;
  return goldJoin(d,cap,0.135,1.8518519);
}
vec3 goldNormal(vec3 p){
  vec3 n = vec3(0.0);
  for(int i=0;i<4;i++){
    vec3 e = 0.001*(i==0 ? vec3(1,-1,-1) : i==1 ? vec3(-1,-1,1) : i==2 ? vec3(-1,1,-1) : vec3(1,1,1));
    n += e*goldMap(p+e);
    if(uTime<-1e9) break;
  }
  return normalize(n);
}
float goldBox(vec2 v,vec2 size,float blur){
  vec2 d = abs(v)-size;
  return 1.0-smoothstep(-blur,blur,max(d.x,d.y));
}
// HDR studio probe. Narrow flags break up the long strip reflections.
vec3 goldStudio(vec3 v){
  v.xz = studioRotation*v.xz;
  float a = atan(v.x,v.z);
  float y = v.y;
  float sky = 0.017+0.38*smoothstep(-0.2,0.85,y);
  sky += 0.17*exp(-8.0*abs(y+0.23));
  sky *= 0.28+0.72*smoothstep(-0.06,0.15,abs(y-0.02));
  float key = goldBox(vec2(a+0.92,y-0.48),vec2(0.45,0.36),0.075);
  float strip = goldBox(vec2(a-1.42,y-0.22),vec2(0.105,0.67),0.04);
  strip += goldBox(vec2(a-1.69,y-0.22),vec2(0.028,0.66),0.025);
  float rim = goldBox(vec2(abs(a)-2.44,y-0.28),vec2(0.27,0.58),0.07);
  float roof = smoothstep(0.88,0.99,y);
  float spot = max(0.0,dot(v,vec3(-0.373640,0.599791,0.707949)));
  if(spot>0.7){
    float s2=spot*spot; float s4=s2*s2; float s8=s4*s4; float s16=s8*s8; float s32=s16*s16; float s64=s32*s32;
    roof += 9.0*pow(spot,530.0)+0.48*s64;
  }
  float c = max(0.0,cos(a*8.0+0.4));
  float c2 = c*c; float c4 = c2*c2;
  float fill = c4*c4*c4*0.145;
  return vec3(sky+fill+key*5.0+strip*6.0+rim*8.0+roof*4.0)
       + vec3(1.0,0.73,0.46)*1.25*exp(-32.0*abs(y+0.53));
}
vec3 goldFinish(vec3 light){
  return 1.23*sqrt(light/(light+0.84));
}
vec3 scene(vec2 uv,vec2 p){
  float time = uTime*0.16;
  p *= max(1.0,0.95/uAspect);
  vec3 ro = vec3(0.0,2.24+0.09*sin(time*0.6),5.9);
  vec3 f = normalize(vec3(0.0,0.91,0.0)-ro);
  vec3 rd = normalize(f*2.02+vec3(p.x,-p.y*f.z,p.y*f.y));
  mat2 spin = rot(0.65+uTurn);
  studioRotation = rot(-0.65-uTurn);
  ro.xz = spin*ro.xz;
  rd.xz = spin*rd.xz;
  // Cull empty space with a sphere around the sculpture.
  vec3 oc = ro-vec3(0.0,0.88,0.0);
  float b = dot(rd,oc), disc = b*b-dot(oc,oc)+1.96;
  float floorT = ro.y/max(0.001,-rd.y);
  vec3 x;
  bool hit = false;
  if(disc>0.0){
    float sd = sqrt(disc);
    float t = -b-sd;
    float endT = min(floorT,-b+sd);
    for(int i=0;i<72;i++){
      if(t>=endT) break;
      x = ro+t*rd;
      float d = goldMap(x);
      if(d<0.00065){ hit=true; break; }
      t += d*0.73;
    }
  }
  if(hit){
    vec3 n = goldNormal(x);
    vec3 v = reflect(rd,n);
    float fr = 1.0-max(0.0,dot(-rd,n));
    float fr2 = fr*fr;
    vec3 metal = mix(vec3(1.0,0.49,0.073),vec3(1.0),fr2*fr2*fr);
    // Trace one specular bounce between adjacent coils (normal/studio evaluated outside loop).
    float s = 0.012;
    vec3 origin = x+0.004*n;
    vec3 bq = origin;
    bool bHit = false;
    for(int i=0;i<22;i++){
      vec3 q = origin+v*s;
      if(q.y<0.0 || s>1.6) break;
      float d = goldMap(q);
      if(d<0.002){ bHit=true; bq=q; break; }
      s += d*0.8;
    }
    vec3 light = bHit ? metal*(0.085+0.52*goldStudio(reflect(v,goldNormal(bq)))) : goldStudio(v);
    float ao = clamp(goldMap(x+n*0.19)*5.2631579,0.12,1.0)*smoothstep(-0.03,0.18,x.y);
    return goldFinish(metal*(light+0.008)*ao);
  }
  // Polished black marble with twin inlaid gold bands.
  vec3 top = ro+rd*floorT;
  float radius = length(top.xz);
  float sideB = dot(ro.xz,rd.xz), sideA = dot(rd.xz,rd.xz);
  float det = sideB*sideB-sideA*(dot(ro.xz,ro.xz)-1.7424);
  float sideT = (-sideB-sqrt(max(0.0,det)))/sideA;
  vec3 side = ro+sideT*rd;
  bool lid = radius<1.32;
  if(lid || (det>0.0 && side.y<0.0)){
    vec3 q = lid?top:side;
    vec3 n = lid?vec3(0,1,0):normalize(vec3(q.x,0,q.z));
    vec3 light = goldStudio(reflect(rd,n));
    float z = lid?radius-1.32:q.y;
    float trim = min(abs(z+0.015)-0.009,abs(z+(lid?0.10:0.077))-0.004);
    // Graduations on the rotating marble rim make its speed legible.
    if(lid && radius>1.23 && radius<1.29){
      float a = atan(q.x,q.z);
      float ticks = abs(fract(a*3.81972+0.5)-0.5);
      trim = min(trim,max(ticks*0.32-0.007,abs(radius-1.26)-0.021));
    }
    float veins = abs(fbm(q.xy*3.5+q.z*2.0+fbm3(q.xz*4.0))-0.47);
    vec3 stone = vec3(0.034,0.038,0.046)+0.085*exp(-veins*69.0)+0.04*goldFinish(light);
    if(lid){
      vec3 v = reflect(rd,n);
      float s = 0.0;
      vec3 mq = top;
      bool mHit = false;
      for(int i=0;i<24;i++){
        vec3 q2 = top+s*v;
        float dist = goldMap(q2);
        if(dist<0.003){ mHit=true; mq=q2; break; }
        s += dist*0.78;
        if(s>1.0) break;
      }
      if(mHit){
        vec3 mirror = goldStudio(reflect(v,goldNormal(mq)));
        stone += 0.39*goldFinish(mirror*vec3(1.0,0.49,0.073));
      }
      stone *= smoothstep(0.95,1.13,radius);
    }
    return mix(stone,goldFinish(light*vec3(1.0,0.53,0.1)),1.0-smoothstep(-0.002,0.002,trim));
  }
  float p2 = dot(p,p);
  float halo = exp(-5.6*p2);
  float col = abs(p.x)+0.008*sin(time);
  float fl = 0.5+0.5*cos(82.0*col);
  float fl2 = fl*fl;
  float flutes = fl2*fl2*fl;
  vec3 bg = vec3(0.018,0.014,0.018)+uC0*0.36+uC1*halo*0.32;
  bg += vec3(0.48,0.275,0.09)*halo*(0.55+p.y);
  bg += vec3(0.37,0.23,0.10)*(exp(-100.0*abs(col-0.54))+0.14*flutes)*smoothstep(0.32,0.54,col);
  // Defocused flecks in the light behind the plinth.
  vec2 drift = vec2(0.2*sin(time),-0.32*time);
  for(int i=0;i<3;i++){
    vec2 grid = p*(6.0+float(i)*5.0)+drift+float(i)*7.0;
    vec2 cell = floor(grid);
    float seed = hash21(cell);
    if(seed>0.5){
      vec2 offset = vec2(hash21(cell+4.0),hash21(cell-2.0))-0.5;
      float dist = length(fract(grid)-0.5-0.68*offset);
      float glow = 1.0-smoothstep(0.02,0.12,dist);
      float s2 = seed*seed; float s4 = s2*s2; float s8 = s4*s4;
      bg += vec3(1.0,0.68,0.27)*glow*(s8*seed)*(0.22+0.14*sin(time+seed*83.0));
    }
  }
  return bg*exp(-1.14*p2);
}`,

menger: `
float mmap(vec3 p){
  float d = -1e5, invS = 1.0;
  vec3 q = p;
  for (int m = 0; m < 4; m++){
    vec3 a = fract(q * 0.5) * 2.0 - 1.0;
    q *= 3.0; invS *= 0.33333333;
    vec3 r = abs(1.0 - 3.0 * abs(a));
    float c = (min(max(r.x, r.y), min(max(r.y, r.z), max(r.z, r.x))) - 1.0) * invS;
    d = max(d, c);
  }
  return d;
}
vec3 scene(vec2 uv, vec2 p){
  float z = uTime * 0.22 + uATime * 0.1;
  vec3 ro = vec3(0.12 * sin(uTime * 0.11), 0.12 * cos(uTime * 0.09), z);
  vec2 pr = p * rot(uTime * 0.04);
  vec3 rd = normalize(vec3(pr, 1.2));
  rd.xz *= rot(0.3 * sin(uTime * 0.06)); rd.yz *= rot(0.2 * sin(uTime * 0.045));
  float t = 0.0, steps = 0.0; bool hit = false;
  for (int i = 0; i < 64; i++){
    float d = mmap(ro + rd * t);
    if (d < 0.0007 * t + 0.00035){ hit = true; break; }
    t += d; steps += 1.0;
    if (t > 14.0) break;
  }
  vec3 fog = pal(0.1) * 0.35, col = fog;
  if (hit){
    vec3 q = ro + rd * t; vec2 e = vec2(0.0015, -0.0015);
    vec3 n = normalize(e.xyy * mmap(q + e.xyy) + e.yyx * mmap(q + e.yyx) + e.yxy * mmap(q + e.yxy) + e.xxx * mmap(q + e.xxx));
    float ao = 1.0 - steps / 64.0, diff = 0.3 + 0.7 * max(dot(n, -rd), 0.0);
    float lvl = spec(fract(q.z * 0.25) * 0.9);
    col = pal(0.3 + 0.3 * abs(n.x) + 0.15 * abs(n.y) + 0.2 * sin(q.z * 0.8)) * diff * ao * (0.9 + 1.5 * lvl);
    col += pal(0.95) * exp(-abs(fract(q.z * 0.5 - uTime * 0.1) - 0.5) * 26.0) * (0.2 + 1.8 * lvl + 0.8 * uBeat * uReact) * ao;
    col = mix(fog, col, exp(-t * 0.2));
  }
  return col + pal(0.75) * (steps / 64.0) * (steps / 64.0) * 0.35 * (0.6 + uAudio.x);
}`,

// ---- mathematical geometry ----
// Figures with a centre repeat once per 16:9 of width, so a spanned wall of monitors gets one each.

quasi: `
float qwaves(vec2 q, float n, float ph){            // n plane waves fanned evenly over half a turn
  float s = 0.0;
  for (int k = 0; k < 7; k++){
    if (float(k) >= n) break;
    float a = 3.14159265 * float(k) / n;
    s += cos(dot(q, vec2(cos(a), sin(a))) + ph);
  }
  return s / n;
}
float qcount(float i){ i = mod(i, 4.0); return i < 0.5 ? 5.0 : i < 1.5 ? 7.0 : i < 2.5 ? 4.0 : 6.0; }
vec3 scene(vec2 uv, vec2 p){
  float c = uTime * 0.02, i = floor(c), w = smoothstep(0.86, 1.0, fract(c));
  vec2 q = (p * rot(uTime * 0.012)) * (36.0 + 6.0 * sin(uTime * 0.03));
  float ph = uTime * 0.22 + uATime * 1.4;
  float s = qwaves(q, qcount(i), ph);
  if (w > 0.0) s = mix(s, qwaves(q, qcount(i + 1.0), ph), w);
  float v = 0.5 + 0.5 * s, bands = 0.5 + 0.5 * cos(s * 10.0 + uTime * 0.12);
  vec3 col = pal(0.06 + 0.86 * v * (0.62 + 0.38 * bands)) * (0.18 + 1.05 * pow(v, 1.6) + 0.22 * bands);
  col *= 0.8 + 1.7 * spec(v * 0.8);
  return col + pal(0.92) * beatRings(p, vec2(0.0), 0.5) * 0.35;
}`,

hyperbolic: `
vec2 cmul(vec2 a, vec2 b){ return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 cdiv(vec2 a, vec2 b){ return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / dot(b, b); }
vec3 scene(vec2 uv, vec2 p){
  float tiles = max(1.0, floor(uAspect / 1.78 + 0.5)), tw = uAspect / tiles;
  float tx = (p.x + uAspect * 0.5) / tw, ti = floor(tx);
  vec2 lp = vec2((fract(tx) - 0.5) * tw, p.y);
  float c = uTime / 45.0, ci = mod(floor(c) + ti, 4.0), cf = fract(c);
  float P = ci < 0.5 ? 7.0 : ci < 1.5 ? 5.0 : ci < 2.5 ? 8.0 : 4.0;     // {P,Q}: P-sided tiles, Q meeting at each corner
  float Q = ci < 0.5 ? 3.0 : ci < 1.5 ? 4.0 : ci < 2.5 ? 3.0 : 5.0;
  vec3 bg = pal(0.04) * (0.45 + 0.35 * uv.y);
  vec2 z = lp / 0.465; float r0 = length(z);
  if (r0 >= 1.0) return bg + pal(0.72) * exp(-(r0 - 1.0) * 26.0) * (0.3 + 0.7 * uAudio.x) + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
  float ta = uTime * 0.06 + uATime * 0.25 + ti * 2.1;
  vec2 a = 0.5 * vec2(cos(ta), sin(ta * 0.83));
  z = cdiv(z - a, vec2(1.0, 0.0) - cmul(vec2(a.x, -a.y), z));          // slide the whole plane: a Mobius map of the disc
  z = z * rot(uTime * 0.03);
  float sp = sin(3.14159265 / P), cq = cos(3.14159265 / Q), den = sqrt(cq * cq - sp * sp);
  vec2 cc = vec2(cq / den, 0.0); float cr = sp / den;                 // the circle that is one side of the tile
  vec2 nb = vec2(-sp, cos(3.14159265 / P));
  float n = 0.0;
  for (int i = 0; i < 56; i++){                                        // reflect until the point lands in the first triangle
    bool moved = false;
    if (z.y < 0.0){ z.y = -z.y; n += 1.0; moved = true; }
    float d = dot(z, nb);
    if (d > 0.0){ z -= 2.0 * d * nb; n += 1.0; moved = true; }
    vec2 dz = z - cc; float d2 = dot(dz, dz);
    if (d2 < cr * cr){ z = cc + dz * (cr * cr / d2); n += 1.0; moved = true; }
    if (!moved) break;
  }
  float edge = length(z - cc) - cr, spoke = min(z.y, -dot(z, nb)), par = mod(n, 2.0), zr = length(z) / (cc.x - cr);
  float rim = 1.0 - r0 * r0;
  vec3 col = pal(0.14 + 0.3 * par + 0.3 * zr) * (0.2 + 0.4 * par + 0.5 * zr * zr);
  col += pal(0.95) * smoothstep(0.035, 0.0, edge) * (0.55 + 1.6 * spec(r0 * 0.8));
  col += pal(0.7) * smoothstep(0.012, 0.0, spoke) * 0.22;
  col *= smoothstep(0.0, 0.22, rim) * smoothstep(0.0, 0.03, cf) * smoothstep(1.0, 0.97, cf);
  return mix(bg, col, smoothstep(0.0, 0.02, rim)) + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
}`,

apollonian: `
vec2 cmul(vec2 a, vec2 b){ return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 cdiv(vec2 a, vec2 b){ return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / dot(b, b); }
vec3 scene(vec2 uv, vec2 p){
  float tiles = max(1.0, floor(uAspect / 1.78 + 0.5)), tw = uAspect / tiles;
  float tx = (p.x + uAspect * 0.5) / tw, ti = floor(tx);
  vec2 lp = vec2((fract(tx) - 0.5) * tw, p.y);
  vec3 bg = pal(0.04) * (0.45 + 0.35 * uv.y);
  vec2 z = lp / 0.47; float r0 = length(z);
  if (r0 >= 1.0) return bg + pal(0.72) * exp(-(r0 - 1.0) * 26.0) * (0.3 + 0.7 * uAudio.x) + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
  float ta = uTime * 0.05 + uATime * 0.2 + ti * 1.7;
  vec2 a = 0.52 * vec2(cos(ta), sin(ta * 0.77));
  vec2 den = vec2(1.0, 0.0) - cmul(vec2(a.x, -a.y), z);
  float sc = (1.0 - dot(a, a)) / dot(den, den);                        // how much the map stretches lengths here
  z = cdiv(z - a, den);                                                // a Mobius map: every circle stays a circle
  z = z * rot(uTime * 0.02);
  // Four mutually tangent circles (one outer, three inner). Inverting in the four circles through their
  // touching points maps the packing onto itself, so repeating it carries any point back into one of the first four.
  vec2 c0 = vec2(0.0, -2.0), c1 = vec2(1.7320508, 1.0), c2 = vec2(-1.7320508, 1.0);
  float n = 0.0;
  for (int i = 0; i < 30; i++){
    float d2 = dot(z, z);
    if (d2 < 0.0717968){ float k = 0.0717968 / d2; z *= k; sc *= k; n += 1.0; continue; }
    vec2 dz = z - c0; float e2 = dot(dz, dz);
    if (e2 < 3.0){ float k = 3.0 / e2; z = c0 + dz * k; sc *= k; n += 1.0; continue; }
    dz = z - c1; e2 = dot(dz, dz);
    if (e2 < 3.0){ float k = 3.0 / e2; z = c1 + dz * k; sc *= k; n += 1.0; continue; }
    dz = z - c2; e2 = dot(dz, dz);
    if (e2 < 3.0){ float k = 3.0 / e2; z = c2 + dz * k; sc *= k; n += 1.0; continue; }
    break;
  }
  float d = abs(length(z) - 1.0), which = 0.0;
  for (int j = 0; j < 3; j++){
    float an = 1.5707963 + 2.0943951 * float(j);
    float e = abs(length(z - 0.5358984 * vec2(cos(an), sin(an))) - 0.4641016);
    if (e < d){ d = e; which = float(j) + 1.0; }
  }
  float inner = clamp(d / 0.2, 0.0, 1.0);          // depth inside the circle the point ended in
  d /= sc;                                         // back to distance on screen
  float hue = fract(n * 0.137 + which * 0.21);
  vec3 col = pal(0.12 + 0.6 * hue) * (0.16 + 0.55 * inner) * (0.7 + 1.5 * spec(hue * 0.9));
  col += pal(0.95) * exp(-d * 240.0) * (0.75 + 1.2 * uAudio.x);
  col += pal(0.8) * exp(-d * 40.0) * 0.22;
  return col + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
}`,

phyllotaxis: `
vec3 scene(vec2 uv, vec2 p){
  float tiles = max(1.0, floor(uAspect / 1.78 + 0.5)), tw = uAspect / tiles;
  float tx = (p.x + uAspect * 0.5) / tw, ti = floor(tx);
  vec2 lp = vec2((fract(tx) - 0.5) * tw, p.y);
  float ang = 2.3999632 + 0.004 * sin(uTime * 0.045 + ti * 1.3);       // the golden angle, gently detuned
  vec2 q = lp * rot(-uTime * 0.02 - uATime * 0.05);
  float r = length(q);
  vec3 col = pal(0.04) * (0.45 + 0.35 * uv.y) + pal(0.3) * exp(-r * 5.0) * 0.12;
  if (r > 0.515) return col + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
  float best = 1e3, bn = 0.0;
  float rLo = max(0.0, r - 0.045), rHi = min(0.47, r + 0.045);
  float nMin = max(1.0, floor(260.0 * (rLo / 0.47) * (rLo / 0.47)));
  float nMax = min(260.0, ceil(260.0 * (rHi / 0.47) * (rHi / 0.47)));
  for (int k = 0; k < 56; k++){
    float n = nMin + float(k);
    if (n > nMax) break;
    float f = sqrt(n / 260.0), rn = 0.47 * f, size = 0.0055 + 0.0135 * f;
    if (abs(rn - r) > size * 2.2) continue;
    float th = n * ang;
    float d = length(q - rn * vec2(cos(th), sin(th))) / size;
    if (d < best){ best = d; bn = n; }
  }
  if (best > 2.2) return col + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
  float lvl = spec(bn / 260.0 * 0.9);
  vec3 hue = pal(0.22 + 0.72 * (0.5 + 0.5 * cos(6.28318 * bn / 21.0 + uTime * 0.25)));    // colour runs along the 21 spirals
  col += hue * smoothstep(1.0, 0.72, best) * (0.5 + 0.5 * sqrt(bn / 260.0) + 1.8 * lvl) * (1.0 - 0.35 * best * best);
  col += hue * exp(-best * 1.6) * (0.14 + 0.5 * lvl);
  return col + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
}`,

rose: `
vec3 scene(vec2 uv, vec2 p){
  float tiles = max(1.0, floor(uAspect / 1.78 + 0.5)), tw = uAspect / tiles;
  float tx = (p.x + uAspect * 0.5) / tw, ti = floor(tx);
  vec2 lp = vec2((fract(tx) - 0.5) * tw, p.y);
  float k = 4.0 + 3.0 * sin(uTime * 0.012 + ti * 0.9);                 // r = cos(k * angle), k drifting between 1 and 7
  vec2 q = lp * rot(uTime * 0.03);
  float r = length(q) / 0.45, th = atan(q.y, q.x);
  vec3 col = pal(0.04) * (0.45 + 0.35 * uv.y) + pal(0.25) * exp(-r * 2.2) * 0.1;
  float amp = 1.0 + 0.06 * uAudio.x;
  for (int j = 0; j < 14; j++){                                        // seven full turns of the pen
    float t = th + 3.14159265 * float(j), sgn = mod(float(j), 2.0) < 0.5 ? 1.0 : -1.0;
    float f = r - sgn * amp * cos(k * t);
    float g = sqrt(1.0 + pow(amp * k * sin(k * t) / max(r, 0.04), 2.0));
    float d = abs(f) / g, turn = float(j) / 13.0;
    float lvl = spec(turn * 0.85);
    col += pal(0.34 + 0.6 * turn) * (exp(-d * d * 9000.0) * (0.75 + 1.6 * lvl) + exp(-d * 26.0) * 0.07) * (1.0 - 0.45 * turn);
  }
  return col + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
}`,

chladni: `
float plate(vec2 q, vec2 m){ return cos(m.x * 3.14159265 * q.x) * cos(m.y * 3.14159265 * q.y) - cos(m.y * 3.14159265 * q.x) * cos(m.x * 3.14159265 * q.y); }
vec2 pmode(float i){ float n = 1.0 + mod(i * 3.0, 5.0); return vec2(n, n + 1.0 + mod(i, 3.0)); }
vec3 scene(vec2 uv, vec2 p){
  float tiles = max(1.0, floor(uAspect / 1.78 + 0.5)), tw = uAspect / tiles;
  float tx = (p.x + uAspect * 0.5) / tw, ti = floor(tx);
  vec2 lp = vec2((fract(tx) - 0.5) * tw, p.y);
  float c = uTime / 24.0, ci = floor(c) + ti * 2.0, w = smoothstep(0.78, 1.0, fract(c));
  vec2 q = lp / 0.43;                                                  // the plate spans -1..1
  vec3 bg = pal(0.04) * (0.45 + 0.35 * uv.y);
  float box = max(abs(q.x), abs(q.y));
  if (box > 1.0) return bg + pal(0.7) * exp(-(box - 1.0) * 30.0) * (0.25 + 0.6 * uAudio.x) + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
  float f = mix(plate(q, pmode(ci)), plate(q, pmode(ci + 1.0)), w);    // how hard the plate shakes at this spot
  float still = exp(-abs(f) * (9.0 - 3.0 * min(uAudio.x, 1.0)));       // 1 on the lines that don't move: sand settles there
  vec2 g = floor(q * 230.0);
  float grain = hash21(g + step(0.22, abs(f)) * floor(uTime * 7.0) * 3.17);   // loose grains keep bouncing
  float sand = step(grain, pow(still, 1.4) * 0.96 + 0.012);
  vec3 col = pal(0.16) * (0.3 + 0.12 * abs(f)) + pal(0.45) * abs(f) * abs(f) * 0.05;
  col += pal(0.72 + 0.26 * hash21(g + 5.3)) * sand * (0.8 + 1.4 * spec(0.1 + 0.6 * still));
  col += pal(0.9) * still * still * 0.12;
  return col + pal(0.9) * beatRings(lp, vec2(0.0), 0.5) * 0.25;
}`,

// ---- natural landscapes: layered silhouettes, far to near, with haze between them ----

lake: `
// A cut-paper alpine panorama. Each summit fans into separate planes of
// rock and snow. All depths share the same ripples but have their own waterline.
float lkRidge(float x, float seed){
  float k = floor(x);
  return mix(hash21(vec2(k, seed)), hash21(vec2(k + 1.0, seed)), fract(x)) - 0.5;
}
vec3 lkPeak(vec3 back, vec2 p, vec2 summit, float span, float seed, float haze, float px){
  float x = (p.x - summit.x) / span;
  float drop = (summit.y - p.y) / summit.y;
  if (drop < -0.02 || abs(x) > 1.3) return back;
  float shoulder = abs(x) * (x < 0.0 ? 1.28 : 0.88);
  shoulder += 0.10 * sin(seed * 2.8) * smoothstep(0.04, 0.35, abs(x));
  float contour = 0.18 * lkRidge(x * 6.0, seed) + 0.068 * lkRidge(x * 19.0, seed)
                + 0.023 * lkRidge(x * 54.0, seed);
  float inside = drop - shoulder + contour * smoothstep(0.0, 0.21, abs(x));
  float aa = px / summit.y;
  if (inside < -aa) return back;
  // The seams radiate from the summit, then bend into long spurs.
  float run = max(0.04, drop);
  float u = x / run + 0.19 * sin(5.1 * run + seed) + 0.07 * lkRidge(drop * 16.0, seed);
  float seam = lkRidge(u * 4.6, seed + 7.0);
  float chip = lkRidge(u * 15.0, seed + 2.0);
  float face = smoothstep(-0.024, 0.024, u + 0.48 * seam + 0.09 * chip);
  if (summit.x > 0.0) face = 1.0 - face;
  float facet = smoothstep(-0.026, 0.026, seam + 0.17 * chip);
  float light = clamp(0.07 + 0.53 * face + 0.20 * facet + 0.32 * seam + 0.17 * chip, 0.0, 1.0);
  vec3 stone = mix(pal(0.18), pal(0.54), light) * (0.72 + 0.21 * light);
  float snowline = 0.73 * summit.y + 0.41 * seam + 0.15 * chip + 0.09 * lkRidge(u * 39.0, seed);
  float snow = 1.0 - smoothstep(snowline - aa, snowline + aa, drop - 0.12 * abs(x));
  vec3 ice = mix(mix(pal(0.84), vec3(0.71,0.80,1.0), 0.46), vec3(1.0,0.96,0.85), light);
  vec3 rock = mix(stone, ice, snow);
  rock = mix(rock, pal(0.72), haze + (1.0 - haze) * 0.66 * smoothstep(0.44, 1.06, drop));
  return mix(back, rock, smoothstep(-aa, aa, inside));
}
// A narrow trunk and irregular, drooping sprays of needles.
float lkFir(vec2 p, float seed, float px){
  float v = p.y;
  float dx = p.x - 0.048 * v * v * sin(seed);
  float tier = v * 12.0 + abs(dx) * 4.0 + 0.28 * lkRidge(v * 38.0, seed);
  float bough = hash21(vec2(floor(tier), seed + sign(dx)));
  float width = (1.0 - v) * (0.11 + 0.13 * bough) * (1.0 - 0.64 * fract(tier));
  width *= smoothstep(0.09, 0.25, v);
  width = max(width, 0.016 * (1.0 - v));
  return (1.0 - smoothstep(width - px, width + px, abs(dx))) * (1.0 - smoothstep(0.95, 1.0, v));
}
vec3 scene(vec2 uv, vec2 p){
  float px = uView.w / uRes.y;
  float frame = min(1.0, uAspect * 0.78);
  float y = p.y + 0.042;
  float depth = max(-y, 0.0);
  float t = uTime * 0.12;
  vec2 ripple = vec2(0.0);
  float glitter = 0.0;
  if (y < 0.0){
    vec2 w = vec2(p.x / (0.32 + depth), log(1.0 + 7.0 * depth));
    float a = noise(w * vec2(5.0, 45.0) + vec2(t, -t * 2.7));
    float b = noise(w * vec2(18.0, 102.0) + vec2(-t, t * 4.0));
    glitter = 0.64 * a + 0.36 * b;
    ripple = vec2(b - 0.5, glitter - 0.5) * vec2(0.028, 0.135) * (0.14 + 2.4 * depth) * (1.0 + uAudio.y);
  }
  vec2 q = vec2(p.x, abs(y)) + ripple;
  vec2 sun = vec2(0.305 * frame, 0.246);
  float sd = length(q - sun);
  float radius = 0.074 * (1.0 + 0.16 * uAudio.x + 0.14 * uBeat * uReact);
  vec3 gold = mix(pal(0.96), vec3(1.0, 0.85, 0.59), 0.65);
  vec3 col = mix(pal(0.73), pal(0.16), smoothstep(0.0, 0.61, q.y));
  col += gold * (0.29 * exp(-sd * 4.8) + 0.14 * exp(-q.y * 6.0));
  col += stars(q, 46.0) * smoothstep(0.29, 0.54, q.y) * 0.46;
  col = mix(col, vec3(1.0, 0.97, 0.84), 1.0 - smoothstep(radius - px, radius + px, sd));
  float cloud = fbm3(vec2(q.x * 2.3 + t * 0.09, q.y * 19.0));
  col += gold * smoothstep(0.47, 0.76, cloud) * 0.23;
  float distant = 0.124 + 0.105 * lkRidge(q.x * 7.0, 42.0) + 0.042 * lkRidge(q.x * 27.0, 5.0);
  col = mix(col, mix(pal(0.55), gold, 0.24), smoothstep(-px, px, distant - q.y));
  col = lkPeak(col, q, vec2(-0.69 * frame, 0.275), 0.48, 4.0, 0.42, px);
  col = lkPeak(col, q, vec2(0.71 * frame, 0.367), 0.56, 8.0, 0.36, px);
  col = lkPeak(col, q, vec2(0.535 * frame, 0.224), 0.36, 6.2, 0.23, px);
  col = lkPeak(col, q, vec2(-0.024 * frame, 0.292), 0.38, 2.8, 0.28, px);
  col = lkPeak(col, q, vec2(-0.237 * frame, 0.471), 0.54, 1.3, 0.09, px);
  // Receding headlands. Their projected widths and heights shrink together.
  float water = step(y, 0.0);
  for (int i = 0; i < 5; i++){
    float row = floor(t * 0.12) + float(i);
    float z = 4.0 + t * 0.12 - row;
    float scale = 1.0 / (0.75 + z);
    float side = mod(row, 2.0) * 2.0 - 1.0;
    float shore = 0.072 * scale;
    float reflected = step(y, -shore);
    float x = (p.x + ripple.x * reflected) * side / scale;
    float base = 0.34 + 0.31 * hash21(vec2(row, 1.4));
    float v = abs(y + shore) + ripple.y * reflected;
    float fir = (1.0 - 2.0 * abs(fract(x * 76.0) - 0.5)) * hash21(vec2(floor(x * 76.0), row));
    float h = scale * (0.23 * smoothstep(base, base + 0.85, x)
            + 0.075 * noise(vec2(x * 4.2, row)) + 0.012 * lkRidge(x * 105.0, row) + 0.026 * fir);
    float mask = smoothstep(base, base + 0.28, x);
    float fade = smoothstep(0.0, 0.66, z) * (1.0 - smoothstep(4.0, 5.0, z));
    vec3 land = mix(pal(0.14) * 0.64, pal(0.66), 0.16 * z);
    float cover = smoothstep(-px, px, h * mask - v) * step(base, x) * fade;
    col = mix(col, land, cover);
    water = mix(water, reflected, cover);
  }
  if (y < 0.0){
    vec3 dry = col;
    col = mix(col, pal(0.13), 0.16 + depth * 0.86);
    float shine = exp(-abs(p.x - sun.x) / (0.038 + depth * 0.16));
    col += gold * shine * smoothstep(0.52, 0.8, glitter) * (0.94 + spec(0.28));
    col += pal(0.75) * (glitter - 0.5) * 0.11;
    col += pal(0.85) * beatRings(vec2(p.x, depth * 3.2), vec2(sun.x, 0.75), 0.5) * 0.18;
    col = mix(dry, col, water);
  }
  // A small rocky island and its reflection share the same tree silhouettes.
  float waterline = y + 0.118;
  vec2 island = vec2(p.x - 0.14 * frame, abs(waterline));
  if (waterline < 0.0) island += ripple * 0.88;
  if (abs(island.x) < 0.24 && island.y < 0.24){
    float rock = (0.033 + 0.013 * lkRidge(island.x * 38.0, 5.1)) * (1.0 - smoothstep(0.024, 0.21, abs(island.x)));
    float mask = smoothstep(-px, px, rock - island.y) * step(abs(island.x), 0.21);
    for (int i = 0; i < 7; i++){
      float fi = float(i);
      float x = (fi - 3.0) * 0.039 + 0.018 * lkRidge(fi, 7.0);
      float ht = (0.06 + 0.125 * hash21(vec2(fi, 3.0))) * (1.0 - 5.0 * abs(x));
      vec2 tree = vec2(island.x - x, island.y - 0.011) / ht;
      if (abs(tree.x) < 0.28 && tree.y > 0.0 && tree.y < 1.0) mask = max(mask, lkFir(tree, fi + 2.0, px / ht));
    }
    col = mix(col, pal(0.09) * 0.58, mask * (waterline < 0.0 ? 0.72 : 1.0));
  }
  return col;
}`,

pines: `
// Each bank is a separate painted layer. Sample its height at the trunk
// so the boughs stay upright as the camera glides across the slope.
float pnBank(float x, float layer){
  return 0.18 * sin(x * 2.8 + layer * 1.31) + 0.11 * (noise(vec2(x * 3.0, layer + 9.0)) - 0.5);
}
vec3 scene(vec2 uv, vec2 p){
  float px = uView.w / uRes.y;
  float t = uTime * 0.024;
  vec2 lamp = vec2(-0.035, 0.217);
  vec2 lp = p - lamp;
  float glow = exp(-length(lp * vec2(0.72, 1.0)) * 3.8);
  vec3 ivory = mix(pal(0.95), vec3(0.95, 1.0, 0.87), 0.61);
  vec3 fog = mix(pal(0.68), ivory, glow * 0.67);
  vec3 col = mix(pal(0.71), pal(0.235), smoothstep(-0.06, 0.54, p.y));
  float sr = 0.064 * (1.0 + 0.18 * uAudio.x);
  col += pal(0.98) * (0.36 * glow + 0.85 * (1.0 - smoothstep(sr - px, sr + px, length(lp))));
  float cloud = fbm(vec2(p.x * 1.6 + t, p.y * 6.2) + 2.0);
  col = mix(col, fog, smoothstep(0.45, 0.74, cloud) * 0.61);
  float angle = atan(lp.x, -lp.y);
  float rays = noise(vec2(angle * 6.0, t)) + 0.46 * noise(vec2(angle * 21.0, -t));
  rays = smoothstep(0.5, 1.17, rays) * (1.0 - smoothstep(0.55, 1.52, abs(angle)))
       * smoothstep(0.055, 0.25, length(lp));
  // Project the stands about the horizon. Each passing row shrinks into
  // the fog while new trees enter below the camera.
  float travel = uTime * 0.117;
  for (int i = 0; i < 16; i++){
    float layer = floor(travel) + float(i);
    float f = (layer + 1.0 - travel) / 16.0;
    float scale = 0.07 + 1.58 * f * f * f;
    float scroll = 0.16 * sin(t * 1.7) + 0.4 * layer;
    float x = p.x / scale + scroll;
    float y = (p.y - 0.018) / scale + 0.83;
    float ground = pnBank(x, layer);
    float aa = px / scale;
    float fade = smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(0.91, 1.0, f));
    col += ivory * rays * glow * 0.17 * max(0.0, 1.0 - abs(f - 0.52) * 8.0) * (1.0 + uAudio.y);
    if (y > 1.42) continue;
    float brush = noise(vec2(x * 93.0, layer)) * noise(vec2(x * 237.0, layer + 3.0));
    float mask = smoothstep(-aa, aa, ground + brush * 0.06 - y);
    float slope = (pnBank(x + 0.04, layer) - pnBank(x - 0.04, layer)) * 12.5;
    float sun = smoothstep(-0.37, 0.37, slope * clamp((p.x - lamp.x) * 6.0, -1.0, 1.0));
    vec3 pine = pal(0.34 - 0.13 * f + 0.064 * sun) * (0.48 + 0.35 * sun + 0.22 * brush * exp(-abs(y - ground) * 28.0));
    // Overlapping crowns, shaded by the curvature of each branch tier.
    float spacing = 0.174;
    for (int k = -1; k <= 1; k++){
      float id = floor(x / spacing) + float(k);
      vec2 seed = vec2(id, layer + 1.0);
      float a = hash21(seed), b = hash21(seed + 7.3);
      float base = (id + 0.5 + 0.48 * (a - 0.5)) * spacing;
      float height = (0.42 + 0.61 * b) * (0.73 + 0.27 * smoothstep(0.04, 0.62, abs(base - scroll)));
      float v = (y - pnBank(base, layer) + 0.04) / height;
      if (v < 0.0 || v > 1.0 || a < 0.075) continue;
      float sway = sin(uTime * 0.87 - base * 5.0 + layer) * (0.014 + 0.02 * uAudio.x);
      float dx = (x - base) / height - (sway + 0.035 * (a - 0.5)) * v * v;
      float r = abs(dx), edge = aa / height;
      float crown = (0.131 + 0.068 * a) * pow(1.0 - v, 0.68 + 0.28 * b);
      if (r > crown + edge) continue;
      float trunk = 1.0 - smoothstep(-edge, edge, r - (0.008 + 0.005 * b) * (1.0 - v));
      float toward = clamp((lamp.x - (base - scroll) * scale) * 4.0, -1.0, 1.0);
      float nx = clamp(dx / max(crown, edge), -1.0, 1.0);
      float front = sqrt(max(0.0, 1.0 - nx * nx));
      // Trace the bowed spine of each bough. Short side shoots hang from
      // the spine, with a softer solid core once they are smaller than a pixel.
      float count = 17.0 + floor(a * 9.0);
      float curl = r * (0.64 - 1.65 * r + 0.17 * sin(16.0 * v + a * 9.0));
      float tier = (v + curl + sway * r * 1.7) * count + 0.21 * sign(dx);
      float detail = 1.0 - smoothstep(0.004, 0.021, edge);
      float tuft = noise(vec2(dx * 58.0, v * 96.0) + seed);
      float needles = noise(vec2(dx * 263.0, v * 310.0) + seed);
      float sprig = r * (97.0 + 45.0 * b) + tier * 0.35 + 0.68 * tuft;
      float tip = 1.0 - abs(2.0 * fract(sprig) - 1.0);
      float branch = hash21(vec2(floor(tier) + 31.0 * layer, id + sign(dx)));
      float len = crown * (0.55 + 0.4 * branch + 0.05 * tuft) * smoothstep(0.04 + a * 0.09, 0.22, v);
      float reach = r / max(len, 0.0001);
      float h = fract(tier) - 0.5 + (tuft - 0.5) * 0.23 + (branch - 0.5) * 0.16;
      float spray = (0.15 * tip + 0.21 * needles + 0.07) * detail;
      float width = mix(0.56, 0.34, detail) + spray + 0.26 * (tuft - 0.5);
      float d = min((1.0 - reach) * len, (width - abs(h) - 0.36 * reach) / count);
      float foliage = smoothstep(-edge, edge, d) * smoothstep(0.03, 0.14, v);
      float tree = max(trunk, foliage) * smoothstep(0.0, 0.075, v) * (1.0 - smoothstep(0.97, 1.0, v));
      float diffuse = max(0.0, nx * toward * 0.64 + front * 0.38 + 0.17);
      float light = diffuse * smoothstep(-0.48, 0.39, h + 0.12) * (0.48 + 0.72 * tuft + 0.36 * needles);
      float rim = (1.0 - front) * (0.23 + 0.77 * max(0.0, nx * toward));
      vec3 leaves = pal(0.23 + 0.23 * light) * (0.37 + 0.48 * light + 0.16 * v);
      leaves += pal(0.74) * (rim * 0.21 + light * light * 0.12) * (0.64 + glow);
      vec3 bark = pal(0.14) * (0.34 + 0.28 * smoothstep(-0.007, 0.007, dx * toward));
      pine = mix(pine, mix(bark, leaves, 1.0 - trunk * (1.0 - foliage)), tree);
      mask = max(mask, tree);
    }
    float haze = 0.89 * (1.0 - f) * (1.0 - f);
    col = mix(col, mix(pine, fog, haze), mask * fade);
    float mist = fbm3(vec2(x * 1.75 - t * 1.55, y * 9.0 + layer * 3.7));
    float veil = exp(-abs(y - ground - 0.21 * mist) * 4.6);
    col = mix(col, fog, fade * veil * (0.15 + 0.56 * mist) * (1.0 - f * f) * (1.0 + 0.32 * spec(f)));
  }
  for (int i = 0; i < 18; i++){
    float fi = float(i);
    vec2 c = vec2(sin(t * (1.4 + fi * 0.16) + fi * 4.1) * uAspect * 0.46,
                  -0.22 + 0.24 * sin(t * (2.1 + fi * 0.31) + fi * 2.7));
    float d = dot(p - c, p - c);
    float pulse = 0.5 + 0.5 * sin(uTime * (0.85 + fi * 0.06) + fi * 9.0);
    col += ivory * (exp(-d * 145000.0) + 0.25 * exp(-d * 5900.0)) * pulse * (0.84 + spec(fi / 18.0));
  }
  return col + pal(0.85) * beatRings(p, lamp, 0.5) * 0.2;
}`,

dunes: `
// Unequal windward and slip faces meet along a wandering knife edge.
float dnH(float x, float fi){
  float a = x * 3.6 + fi * 4.3 + 0.85 * sin(x * 1.9 + fi);
  float ridge = sin(a) + 0.29 * sin(2.0 * a + 0.6);
  return 0.56 * ridge + 0.44 * (noise(vec2(x * 2.2, fi + 1.7)) - 0.5);
}
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.01;
  vec3 sky = mix(pal(0.72), pal(0.26), smoothstep(-0.1, 0.55, p.y));
  float sd = length(p - vec2(0.0, 0.12));
  float sr = 0.1 * (1.0 + 0.2 * uAudio.x + 0.2 * uBeat * uReact);
  vec3 col = sky + pal(0.98) * (smoothstep(sr + 0.004, sr, sd) * 0.8 + 0.3 * exp(-sd * 3.5) * (1.0 + 1.3 * uAudio.x));
  col += vec3(1.0) * stars(p, 44.0) * smoothstep(0.2, 0.5, p.y) * 0.35;
  float px = uView.w / uRes.y;
  vec3 glow = mix(pal(0.96), vec3(1.0, 0.85, 0.58), 0.36);
  col += glow * 0.18 * exp(-abs(p.y - 0.04) * 6.0);
  for (int i = 0; i < 6; i++){
    float fi = float(i), near = fi / 5.0;
    float x = p.x * (0.94 + near * 0.82) + t * (0.45 + fi * 0.58);
    float amp = 0.055 + near * 0.12;
    float h = 0.035 - 0.37 * near + amp * dnH(x, fi);
    float d = h - p.y;
    if (d > -px){
      float z = max(0.0, d);
      float xs = x + z * (1.3 + 0.48 * sin(x * 4.0 + fi));
      float slope = (dnH(xs + 0.014, fi) - dnH(xs - 0.014, fi)) * 9.0;
      float sun = smoothstep(-0.18, 0.24, slope) * 0.64 + 0.36 * smoothstep(-1.0, 1.0, slope);
      vec3 sand = mix(pal(0.29), pal(0.72), sun);
      sand = mix(sand, mix(vec3(0.44,0.23,0.18), vec3(1.0,0.74,0.39), sun), 0.48);
      sand *= (1.0 - near * 0.24) * (0.73 + 0.27 * exp(-z * 8.0));
      if (i >= 2){
        // Compress the ripple spacing at the crest. Filter out subpixel furrows.
        vec2 q = vec2(x, z + 0.38 * p.y);
        float warp = noise(q * vec2(6.0, 13.0) + fi) + 0.22 * noise(q * 32.0);
        float freq = 490.0 / (0.45 + near * near);
        float phase = freq * (q.y + 0.07 * x + 0.024 * warp + 0.04 * log(1.0 + z * 17.0));
        float ripple = sin(phase) + 0.42 * sin(phase * 2.0 + 0.8);
        float resolve = 1.0 - smoothstep(0.8, 2.5, px * freq * (1.0 + 0.68 / (1.0 + z * 17.0)));
        sand *= 1.0 + ripple * resolve * near * (0.035 + 0.11 * sun) * (0.35 + 0.75 * warp);
        // Fixed grains move with the dune. Only the glints change in the breeze.
        vec2 grain = vec2(x * 0.6, p.y) * 480.0;
        float g = noise(grain) + 0.55 * noise(grain * 1.93);
        sand *= 1.0 + (g - 0.775) * near * 0.36;
        sand += glow * smoothstep(1.25, 1.51, g) * near * sun * (0.24 + 0.14 * sin(uTime * 2.0 + x * 91.0));
      }
      sand = mix(sand, sky, 0.55 * (1.0 - near));
      sand += glow * exp(-z * 130.0) * 0.19 * (1.0 + 2.5 * spec(uv.x * 0.8 + 0.1));
      col = mix(col, sand, smoothstep(-px, px, d));
    }
    if (abs(d) < 0.09){
      float drift = x - uTime * 0.19;
      float plume = noise(vec2(drift * 4.0, fi * 3.0 + p.y * 18.0));
      float dust = noise(vec2(drift * 15.0, p.y * 155.0 + 3.0 * plume));
      col += glow * plume * plume * (0.08 + 0.38 * dust) * exp(-abs(d) * (d > 0.0 ? 150.0 : 38.0)) * (1.0 + uAudio.y);
    }
  }
  return col + pal(0.85) * beatRings(p, vec2(0.0, 0.12), 0.5) * 0.2;
}`,

// The sea at sunset: long swells rolling in, and the sky (sun, clouds and all) reflected in them. Each point of the water
// reflects what its slope points it at, so the sun's road is just the wave faces tipped towards the sun, and the water reflects
// more the lower we look across it: a mirror near the horizon, dark between the crests at our feet. Swells too fine to see far
// off aren't drawn; they roughen the water there instead, spreading the sun's reflection into a soft glitter.
seaside: `
const vec3 SS_SUN = vec3(0.0, 0.035, 1.0);          // towards the sun (the picture's units: across, up from the horizon, 1)
vec3 ssSwell(vec2 q, float fx, float fz, out float rough){   // the sea's height at q (across, out), and its slope along each
  vec3 h = vec3(0.0);                                // fx, fz: how much sea one pixel spans, across and out
  rough = 0.0;
  for (int i = 0; i < 4; i++){
    float fi = float(i), L = 3.4 * pow(0.56, fi), k = 6.2832 / L;          // longest first; each about half the last
    vec2 dn = normalize(vec2(sin(fi * 2.3 + 0.4) * 0.45, -1.0));         // all rolling in towards us, a little across
    float s = 0.065 * (i > 1 ? 1.0 + 0.8 * uAudio.y : 1.0), A = s / k;    // (as steep as each other; the small ones rise with the mids)
    float on = smoothstep(0.45, 0.2, (fx * abs(dn.x) + fz * abs(dn.y)) / L);
    float ph = k * dot(q, dn) - uTime * sqrt(k) * 0.8 + fi * 1.7 + 1.4 * noise(q * 0.13 + fi * 5.0) * on;   // (crests wander a little)
    float c = 0.5 + 0.5 * sin(ph), sq = sqrt(c);
    h.x += A * (2.0 * c * sq - 1.0) * on;            // sharp crests, wide troughs
    h.yz += 1.5 * A * sq * cos(ph) * k * dn * on;
    rough += s * s * 0.5 * (1.0 - on);
  }
  return h;
}
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.05, y = p.y + 0.06;
  // below the horizon, the point in the sky the water there reflects (the sky is looked up once, here or mirrored: the
  // compiler copies a function into every place it's called)
  vec2 at = vec2(p.x, y);
  float sea = step(y, -1e-6), d = max(-y, 1e-4), F = 0.0, glint = 0.0, crest = 0.0;
  if (sea > 0.0){
    float z = 1.0 / d, px = uView.w / uRes.y, rough;
    vec3 v = normalize(vec3(p.x, -d, 1.0));          // our line of sight, from eyes a unit above the water
    vec3 h = ssSwell(vec2(p.x * z, z), px * z, px * z * z, rough);
    vec3 n = normalize(vec3(-h.y, 1.0, -h.z)), r = reflect(v, n);
    at = vec2(r.x, max(r.y, 0.0)) / max(r.z, 1e-3);
    F = 0.02 + 0.98 * pow(1.0 - clamp(dot(-v, n), 0.0, 1.0), 5.0);
    // the sun off the ripples too small to draw: wherever some of them face it
    vec3 hv = normalize(normalize(SS_SUN) - v);
    vec2 miss = (hv.xz / max(hv.y, 1e-3) + h.yz) * vec2(0.3, 1.0);   // (how far this point's slope is from the one that would show the
                                                     // sun; the small waves are tipped across as well as along, so wider across)
    float s2 = rough + 0.002;
    glint = exp(-dot(miss, miss) / (2.0 * s2)) * 0.004 / s2 * (0.02 + 0.98 * pow(1.0 - dot(hv, -v), 5.0));
    crest = smoothstep(-0.2, 1.0, h.x / 0.03) * exp(-d * 4.0);
  }
  float ay = max(at.y, 0.0), sd = length(vec2(at.x, ay - 0.035));
  float sr = 0.085 * (1.0 + 0.2 * uAudio.x + 0.2 * uBeat * uReact);
  vec3 col = mix(pal(0.78), pal(0.18), smoothstep(0.0, 0.6, ay));
  col += pal(0.98) * (smoothstep(sr + 0.004, sr, sd) * 0.9 + 0.34 * exp(-sd * 3.6) * (1.0 + 1.3 * uAudio.x));
  col += vec3(1.0) * stars(at + vec2(0.0, -0.06), 42.0) * smoothstep(0.25, 0.55, ay) * 0.4;
  float cz = 1.0 / (ay + 0.22);                                       // clouds on a flat layer overhead, drifting this way
  float cl = fbm(vec2(at.x * cz * 0.9, cz * 1.6 + t * 0.6));
  float cm = smoothstep(0.48, 0.78, cl) * smoothstep(0.02, 0.2, ay);
  col = mix(col, mix(pal(0.36), pal(0.9), exp(-sd * 2.2)), cm * 0.7);   // undersides lit near the sun
  if (sea > 0.0){
    // the water itself, seen where it reflects little: dark, its thin crests glowing with the sun behind them
    vec3 body = pal(0.08) * 0.7 + pal(0.5) * 0.12 * crest;
    col = mix(body, col * 0.95, F) + pal(0.98) * glint * (1.0 + 2.5 * spec(0.2 + d));
    col += pal(0.85) * beatRings(vec2(p.x, d * 3.0), vec2(0.0, 0.7), 0.5) * 0.2;
  }
  return col;
}`,

meadow: `
float mdHill(float x, float fi){ return noise(vec2(x * 0.8 + fi * 5.3, fi * 1.9)) * 0.7 + noise(vec2(x * 2.2 + fi * 2.1, 4.4)) * 0.3; }
// Project overlapping rows onto the slope. Exponential spacing keeps the number
// of rows covering a pixel bounded as the blades get larger towards the camera.
vec3 mdGrass(vec3 col, float x, float below, float fi, float px, float light){
  float size = fi == 4.0 ? 0.048 : 0.022;
  float row = log2(1.0 + max(below, 0.0) * 0.36 / size) * 8.0;
  float start = floor(row);
  float haze = fi == 3.0 ? 0.33 : 0.035;
  vec3 mist = pal(0.68) * (0.76 + 0.24 * exp(-max(below, 0.0) * 14.0));
  vec3 root = pal(0.29) * light, leaf = pal(0.59) * light;
  vec3 sun = pal(0.93);
  for (int j = 0; j < 8; j++){
    float id = start + float(j);
    float scale = size * exp2(id * 0.125);
    float depth = (scale - size) / 0.36;
    float y = (depth - below) / scale;
    if (y < -0.18 || y > 1.32) continue;
    // A slow travelling front, followed by shorter ripples and tip flutter.
    float phase = x * 8.0 - uTime * 2.3 + depth * 13.0 + fi * 4.0;
    float gust = smoothstep(-0.65, 0.95, sin(phase + 1.4 * sin(phase * 0.47 + depth * 19.0)));
    float ripple = sin(x * 24.0 - uTime * 5.2 + depth * 54.0);
    float bend = (0.09 + 0.48 * gust + 0.105 * ripple) * (1.0 + 0.25 * uAudio.x);
    float v = max(y, 0.0);
    float cell = (x / scale - bend * v * (0.35 + 0.65 * v)) * 7.0 + id * 13.71;
    float aa = px / scale * (0.65 + abs(bend) * v);
    for (int k = -1; k <= 1; k++){
      float index = floor(cell) + float(k);
      vec2 seed = vec2(index, id + fi * 37.0);
      float a = hash21(seed), b = hash21(seed + 13.2), c = hash21(seed + 41.7);
      float h = (y + 0.29 * (a - 0.5)) / ((0.58 + 0.52 * b) * (1.0 - 0.22 * gust));
      float lean = (c - 0.5) * 0.16 + 0.018 * sin(6.28 * b + uTime * 6.0);
      float d = (cell - index - 0.15 - 0.7 * b) / 7.0 - lean * v;
      float width = (0.032 + 0.04 * a) * max(0.0, 1.0 - h * h);
      float mask = smoothstep(-aa, aa, width - abs(d)) * smoothstep(0.0, 0.23, h)
                 * (1.0 - smoothstep(0.93, 1.0, h)) * min(1.0, width / aa);
      float fold = clamp(d / max(width, aa), -1.0, 1.0);
      vec3 blade = mix(root, leaf, clamp(h, 0.0, 1.0)) * (0.79 + 0.26 * c - 0.13 * fold);
      blade += sun * (0.055 + 0.21 * gust + 0.04 * ripple) * h * h * (0.5 + b);
      col = mix(col, mix(blade, mist, haze), mask);
    }
  }
  return col;
}
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.02;
  vec3 sky = mix(pal(0.7), pal(0.3), smoothstep(-0.1, 0.5, p.y));
  float sd = length(p - vec2(0.0, 0.26));
  float sr = 0.045 * (1.0 + 0.3 * uAudio.x + 0.25 * uBeat * uReact);
  vec3 col = sky + pal(0.98) * (smoothstep(sr + 0.004, sr, sd) * 0.9 + 0.3 * exp(-sd * 4.0) * (1.0 + 1.2 * uAudio.x));
  float cl = fbm(vec2(p.x * 1.45 + t * 1.1, p.y * 4.2) + 2.0);
  col = mix(col, mix(pal(0.6), pal(0.97), smoothstep(0.5, 0.85, cl)), smoothstep(0.52, 0.7, cl) * smoothstep(0.02, 0.16, p.y) * 0.75);
  float px = uView.w / uRes.y;
  for (int i = 0; i < 5; i++){
    float fi = float(i), near = fi / 4.0;
    float groundX = p.x + t * (0.3 + fi * 0.5) / (0.7 + fi * 0.3);
    float x = groundX * (0.7 + fi * 0.3) + fi * 3.0;
    float h = 0.07 - near * 0.36 + (mdHill(x, fi) - 0.5) * (0.29 - near * 0.08);
    float below = h - p.y;
    if (below > -0.07){
      float shade = noise(vec2(x * 1.3 - uTime * 0.09, fi * 7.0 + below * 5.0));
      float rim = exp(-max(below, 0.0) * 16.0);
      float light = (0.73 + 0.35 * shade + 0.19 * rim) * (1.0 - 0.42 * near * near);
      vec3 lc = pal(0.53 - 0.21 * near + 0.10 * shade) * light;
      lc += pal(0.85) * rim * 0.09 * (1.0 + 2.0 * spec(uv.x * 0.8 + 0.1));
      lc = mix(lc, sky, 0.58 * (1.0 - near));
      col = mix(col, lc, smoothstep(-px, px, below));
      if (i > 2) col = mdGrass(col, groundX, below, fi, px, light);
    }
  }
  for (int i = 0; i < 10; i++){                                         // drifting seeds catching the light
    float fi = float(i);
    vec2 c = vec2(sin(t * (1.7 + fi * 0.41) + fi * 3.7) * uAspect * 0.47, -0.12 + 0.24 * sin(t * (2.9 + fi * 0.6) + fi * 1.9));
    vec2 dp = p - c;
    float d2 = dot(dp, dp);
    if (d2 < 0.0008) col += pal(0.97) * exp(-d2 * 14000.0) * (0.45 + 0.4 * sin(uTime * (0.9 + fi * 0.2) + fi * 5.0)) * (0.8 + 2.0 * spec(fi / 10.0));
  }
  return col + pal(0.85) * beatRings(p, vec2(0.0, 0.26), 0.5) * 0.2;
}`,

canyon: `
// Broad outcrops, smaller shelves and broken caprock share one fixed profile.
float cyMesa(float x, float seed){
  float field = 0.64 * noise(vec2(x, seed)) + 0.26 * noise(vec2(x * 2.7, seed + 4.0))
              + 0.10 * noise(vec2(x * 7.1, seed + 9.0));
  float beds = field * 4.6;
  float ledges = floor(beds) + smoothstep(0.34, 0.66, fract(beds));
  return 0.16 * field + 0.17 * ledges + 0.038 * noise(vec2(x * 21.0, seed));
}
// A shallow relief map for the cliff faces. Broad folds carry most of the lighting.
float cyRock(vec2 q){
  float fold = noise(q);
  float detail = noise(q * vec2(2.5, 1.8) + 8.4);
  return 0.86 * fold + 0.14 * detail;
}
vec3 scene(vec2 uv, vec2 p){
  float px = uView.w / uRes.y;
  float span = min(1.0, uAspect * 0.78);
  // Pan the entire view together, including the sky and the valley floor.
  p.x += span * 0.118 * sin(uTime * 0.048);
  vec2 moon = vec2(0.17 * span, 0.247);
  vec2 mp = p - moon;
  vec3 silver = mix(pal(0.95), vec3(0.91), 0.64);
  vec3 mist = mix(pal(0.59), pal(0.93), 0.34);
  vec3 col = mix(mist, pal(0.055), smoothstep(-0.125, 0.51, p.y));
  float band = fbm(rot(0.68) * p * vec2(2.0, 5.0) + 2.0);
  col += silver * band * band * 0.29 * smoothstep(0.0, 0.46, p.y);
  col += silver * (stars(p, 39.0) + 0.46 * stars(p + 1.8, 78.0)) * smoothstep(-0.04, 0.25, p.y) * (0.53 + uAudio.z);
  float mr = 0.074;
  float disc = 1.0 - smoothstep(mr - px, mr + px, length(mp));
  float crescent = smoothstep(mr - px, mr + px, length(mp - vec2(0.029,0.016)));
  float halo = exp(-max(0.0, length(mp) - mr) * 15.0);
  float glow = 0.31 * exp(-length(mp) * 4.5) + 0.19 * halo;
  col += silver * (glow * (1.0 + uAudio.x + 0.35 * uBeat * uReact) + disc * (0.07 + crescent));
  float cloud = fbm3(vec2(p.x * 1.8 + uTime * 0.009, p.y * 9.0));
  col = mix(col, silver, smoothstep(0.52, 0.81, cloud) * (0.1 + 0.38 * glow));
  float x = p.x / span;
  float beam = exp(-abs(x - moon.x / span) * 6.0);
  mist += silver * 0.21 * beam;
  col += silver * 0.18 * beam * exp(-abs(p.y + 0.06) * 9.0);

  // Pools of moonlit dust settle between low sandstone shelves.
  if (p.y < -0.115){
    float z = max(0.0, -p.y - 0.115);
    vec3 dust = mix(mist, silver, 0.25);
    col = mix(pal(0.15), dust, (0.53 + 0.26 * beam) * exp(-z * 6.0));
    for (int j = 0; j < 3; j++){
      float row = float(j);
      float u = x * (5.0 - row) + 4.7 * row;
      float tilt = (j == 1 ? 0.19 : -0.16) * x;
      float ridge = -0.32 - 0.105 * row + tilt + (0.16 + 0.038 * row) * cyMesa(u, 3.4 + row);
      float below = ridge - p.y;
      float fog = exp(-max(0.0, below) * 15.0);
      vec3 shelf = mix(pal(0.14), dust, (0.45 - 0.13 * row) * (1.0 - 0.66 * fog));
      col = mix(col, shelf, smoothstep(-px, px, below));
    }
    float veil = noise(vec2(x * 3.0 + 0.012 * uTime, z * 15.0));
    col += dust * (0.07 + 0.25 * beam) * veil * exp(-z * 2.0);
  }

  // Layer distant mesas behind the basin, then frame the overlook with two near shelves.
  for (int i = 0; i < 6; i++){
    float layer = float(i);
    float near = layer / 5.0;
    float seed = 7.3 * layer + 2.8;
    float u = x * (6.0 - 4.3 * near) + seed;
    float foot = -0.15 - 0.043 * layer;
    float h, outline;
    float edge = 1.0;
    float facing = 0.0;
    float shoulder = 1.0;
    float bed = 0.0;
    if (i < 2){
      h = -0.105 - layer * 0.06 + (0.18 + layer * 0.055) * cyMesa(u, seed);
      outline = h - p.y;
    } else {
      // Flat resistant caprock over a near-vertical wall and a talus skirt.
      // The width grows down the face, with steps at softer sediment beds.
      float center = i == 2 ? 0.38 : i == 3 ? -0.21 : i == 4 ? -0.95 : 1.03;
      float radius = i == 2 ? 0.145 : i == 3 ? 0.106 : 0.33;
      float summit = i == 2 ? 0.045 : i == 3 ? 0.148 : i == 4 ? 0.19 : 0.095;
      if (i >= 4) foot = -0.56;
      float dx = x - center;
      h = summit + 0.012 * (noise(vec2(u * 5.0, seed)) - 0.5) + 0.004 * noise(vec2(u * 28.0, seed));
      if (p.y > h + px) continue;
      float down = max(0.0, summit - p.y);
      float drop = down / (summit - foot);
      // Follow the same tilted sediment beds through the ledges and their colour.
      bed = drop + 0.055 * dx + 0.038 * (noise(vec2(u * 2.4, seed)) - 0.5)
                 + 0.009 * (noise(vec2(u * 12.0, seed)) - 0.5);
      float ledge = 0.014 * smoothstep(0.14, 0.16, bed) + 0.023 * smoothstep(0.48, 0.52, bed);
      float skirt = max(0.0, drop - 0.58);
      float width = radius + 0.09 * down + ledge + 0.95 * skirt * skirt;
      width += 0.013 * noise(vec2(p.y * 18.0, seed + sign(dx)));
      edge = width - abs(dx);
      // A narrow remnant spire on the shoulder of the central butte.
      if (i == 3){
        float spire = 0.016 + 0.048 * down - abs(dx - 0.186);
        if (spire > edge){
          h = mix(h, 0.092 + 0.005 * noise(vec2(u * 11.0, seed)), smoothstep(-0.18, -0.03, p.y));
          dx -= 0.186;
          shoulder = smoothstep(0.0, 0.045, spire - edge) * smoothstep(-0.18, -0.075, p.y);
          edge = min(spire, h - p.y);
        } else {
          shoulder = smoothstep(0.0, 0.045, edge - spire);
        }
      }
      outline = min(h - p.y, edge);
      float corner = 0.027 + 0.012 * noise(vec2(u, seed)) + 0.16 * skirt;
      facing = -clamp(dx * 82.0, -1.0, 1.0) * clamp(mp.x * 14.0, -1.0, 1.0)
             * shoulder * (1.0 - smoothstep(0.02, 0.36, skirt)) * (1.0 - smoothstep(corner - 0.005, corner + 0.005, edge));
    }
    foot -= 0.032 * noise(vec2(u * 2.0, seed));
    if (outline < -px || p.y < foot - 0.06) continue;
    if (p.y < foot + 0.04){
      col *= 1.0 - 0.38 * smoothstep(0.0, 0.055, outline) * exp(-abs(p.y - foot) * 78.0);
      if (p.y < foot) continue;
    }
    float depth = max(0.0, h - p.y);
    // Vertical fluting breaks up the faces. Horizontal seams follow the rock beds.
    float beds = p.y + 0.018 * noise(vec2(u * 1.7, seed)) + 0.026 * x;
    float ribs = u + 0.18 * beds + 0.028 * noise(vec2(u * 4.0, beds * 8.0));
    vec2 q = vec2(ribs * 3.6, beds * 3.4 + seed);
    float face = cyRock(q);
    float left = cyRock(q - vec2(0.12, 0.0));
    float right = cyRock(q + vec2(0.12, 0.0));
    float above = cyRock(q + vec2(0.0, 0.16));
    float strata = noise(vec2(u * 2.0, beds * 52.0 + 1.7 * face + seed));
    vec3 normal = normalize(vec3(left - right, 0.62 * (face - above) + 0.045 * (strata - 0.5), 0.25));
    vec3 lightDir = normalize(vec3(-mp, 0.13));
    float diffuse = max(0.0, dot(normal, lightDir));
    // Approximate sky visibility from higher neighbours and overhanging beds.
    float cavity = max(0.0, left - face) + max(0.0, right - face) + max(0.0, above - face);
    float ao = exp(-2.3 * cavity) * (0.46 + 0.54 * smoothstep(0.08, 0.65, face));
    if (i < 4) ao *= 0.52 + 0.48 * smoothstep(0.0, 0.066, p.y - foot);
    float exposure = 0.28 + 0.72 * exp(-depth * 5.5);
    vec3 rock = mix(pal(0.095), pal(0.41), 0.42 * face);
    rock += mix(pal(0.63), silver, 0.43) * diffuse * exposure * 0.65;
    rock *= ao * (0.91 + 0.14 * strata);
    // Thin sandstone diffuses the moonlight below the rim.
    float scatter = exp(-depth * (23.0 + 24.0 * face)) * (0.35 + 0.65 * ao);
    vec3 sandstone = mix(pal(0.55), silver, 0.32);
    rock += sandstone * scatter * (0.10 + 0.15 * beam + 0.09 * diffuse);
    rock += silver * exp(-depth * 175.0) * (0.05 + 0.10 * beam + 0.08 * diffuse) * (1.0 + spec(uv.x));
    if (i >= 2){
      // Trace towards the moon in the relief map. Raised ribs shade the
      // recessed face behind them, leaving a base level of ambient light.
      vec2 ray = lightDir.xy * vec2(0.38, 0.14);
      float blocker = max(cyRock(q + ray) - 0.075, cyRock(q + 2.0 * ray) - 0.16);
      float visibility = smoothstep(-0.035, 0.035, face - blocker);
      float plane = smoothstep(0.42, 0.48, face + 0.19 * facing);
      // Vary the reflectance of each bed while preserving the selected palette.
      float seam = bed + 0.018 * (face - 0.5);
      float lens = noise(vec2(u * 1.4, seed + 6.0));
      float band = seam + 0.085 * (lens - 0.5);
      float reflectance = mix(0.81, 1.06, smoothstep(0.11, 0.155, bed));
      reflectance = mix(reflectance, 1.27, (0.48 + 0.44 * lens) * smoothstep(0.235, 0.259, band));
      reflectance = mix(reflectance, 0.82, smoothstep(0.267 + 0.052 * lens, 0.303 + 0.052 * lens, band));
      reflectance = mix(reflectance, 1.04, smoothstep(0.46, 0.51, bed));
      reflectance = mix(reflectance, 0.85, smoothstep(0.59, 0.78, seam));
      float bedding = noise(vec2(u * 0.8, seam * 43.0));
      vec3 stone = mix(pal(0.31), silver, 0.14) * (0.42 + 0.50 * ao + 0.40 * diffuse);
      rock = mix(rock, stone, 0.62) * reflectance * (0.91 + 0.17 * bedding);
      rock *= 0.46 + 0.32 * plane + 0.22 * facing + 0.23 * visibility;
      rock += silver * max(0.0, facing) * (0.075 + 0.16 * diffuse) * (0.45 + 0.55 * visibility);
      float lip = 0.005 + 0.012 * near * noise(vec2(u * 3.0, seed));
      float shadowEnd = lip + 0.004 + 0.011 * (1.0 - lightDir.y) + 0.007 * (1.0 - face);
      float penumbra = max(px, 0.002);
      float capShadow = 1.0 - smoothstep(shadowEnd - penumbra, shadowEnd + penumbra, depth);
      float ledgeShadow = smoothstep(0.15, 0.16, bed) * (1.0 - smoothstep(0.17, 0.19, bed))
                        + smoothstep(0.50, 0.51, bed) * (1.0 - smoothstep(0.53, 0.55, bed));
      rock *= 1.0 - 0.50 * capShadow - 0.28 * ledgeShadow;
      rock = mix(rock, mix(pal(0.36), silver, 0.24) * (0.55 + 0.26 * face),
                 1.0 - smoothstep(lip - px, lip + px, depth));
    }
    float haze = (1.0 - near) * (0.49 + 0.17 * smoothstep(0.0, 0.23, depth)) * (0.9 + 0.1 * ao);
    float mask = smoothstep(foot, foot + 0.054, p.y);
    col = mix(col, mix(rock, mist, haze), mask * smoothstep(-px, px, outline));
  }
  return col + pal(0.85) * beatRings(p, moon, 0.5) * 0.2;
}`,

// Weather. Rain on a window at night, the camera focused on the glass. Outside, a street: buildings with lit windows, lamps,
// cars passing, their lights in the wet road, all out of focus, so every point of light opens into a flat disc (bokeh). The
// glass is misted, which blurs and dims it more. Each drop is a little lens: in it the street is small, sharp and upside down,
// with a dark rim where the light bends away and a glint. Running drops cling, then slip in jerks, wander as they go, wipe the
// mist away behind them and leave beads in their trail; the beads they run into are swept up.
rain: `
float rnPx(){ return uView.w / uRes.y; }
float rnDisc(vec2 d, float R){                       // a bokeh disc: flat, a touch brighter at the rim, soft by a pixel or two
  float r = length(d), e = max(R * 0.08, rnPx() * 1.5);
  return smoothstep(R, R - e, r) * (0.85 + 0.25 * smoothstep(R * 0.4, R, r));
}
float rnDot(float d, float r){                       // how much of a pixel a bead r across, d off, covers; one smaller than a pixel is a faint soft spot
  float px = rnPx(), R = max(r, px);
  return smoothstep(R, R - px * 1.5, d) * (r / R) * (r / R);
}
float rnGain(float R){ float k = 0.012 / (R + 0.012); return 2.6 * k * k; }   // a light spread wider is dimmer (as good as: its light is the same)
float rnBox(float x, float a, float b, float w){ return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }   // 1 between a and b, blurred by w
vec3 rnLamps(vec2 p, float blur){                    // lamps, signs and windows far off: points of light, gathered along the street
  vec3 col = vec3(0.0);
  vec2 cs = vec2(0.15, 0.1), id0 = floor(p / cs);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
    vec2 id = id0 + vec2(float(i), float(j));
    vec2 c = (id + 0.5 + (vec2(hash21(id + 5.1), hash21(id + 9.7)) - 0.5) * 0.8) * cs;
    float dy = (c.y + 0.1) / 0.12, dens = dy < 0.0 ? 1.2 : exp(-dy * dy);   // (thinning upwards from the street; below it, all lit)
    // (whether there's a light here fades in over a narrow band of the hash, not a cliff: the hash is only good to about
    // 1/1000, and the same scene compiled twice must not differ by a whole light)
    float wl = smoothstep(dens * 0.9 + 0.02, dens * 0.9 - 0.02, hash21(id + 0.37));
    if (wl <= 0.0) continue;
    float hb = hash21(id + 2.9), R = blur * (0.4 + 0.85 * hash21(id + 4.4)) + 0.002;      // (nearer lights spread wider; at most a cell, the cells round it are all looked at)
    float I = wl * mix(0.7, 3.2, hb * hb) * (0.9 + 0.1 * sin(uTime * (0.4 + 2.0 * hb) + hb * 40.0)) * (1.0 + 0.4 * uBeat * uReact + 1.2 * spec(hb));
    col += pal(0.6 + 0.38 * hash21(id + 7.7)) * rnDisc(p - c, R) * I * rnGain(R);
  }
  return col;
}
vec3 rnCars(vec2 p, float blur, float lane, float dir, float seed, vec3 lc){   // a lane of cars: pairs of lights, and their streaks in the wet road
  vec3 col = vec3(0.0);
  float cs = 0.32, sp = 0.07 * dir * (0.8 + 0.4 * hash21(vec2(seed, 1.0)));
  float id0 = floor((p.x - uTime * sp) / cs);
  for (int i = -1; i <= 1; i++){
    float id = id0 + float(i), h = hash21(vec2(id, seed));
    float wc = smoothstep(0.38, 0.42, h);
    if (wc <= 0.0) continue;
    float cx = (id + 0.2 + 0.6 * hash21(vec2(id, seed + 1.0))) * cs + uTime * sp;
    for (int k = 0; k < 2; k++){
      vec2 c = vec2(cx + (float(k) - 0.5) * 0.024, lane);
      float R = blur * (0.85 + 0.3 * h) + 0.002;
      col += lc * rnDisc(p - c, R) * 2.6 * rnGain(R) * wc;
      float dy = lane - p.y, sw = 0.003 + blur * 0.45;       // its reflection: a streak down the wet road, broken by the rain on it
      if (dy > 0.0) col += lc * wc * smoothstep(0.0, 0.01, dy) * exp(-abs(p.x - c.x) / sw) * exp(-dy * 7.0) * 0.16
           * (0.55 + 0.45 * noise(vec2(p.x * 50.0, p.y * 120.0 + uTime * 2.0)));
    }
  }
  return col;
}
vec3 rnCity(vec2 p, float blur){                     // the street outside, every point of it spread to a disc 'blur' wide
  float w = blur * 0.6 + rnPx();
  vec3 col = mix(pal(0.17), pal(0.04), smoothstep(-0.1, 0.5, p.y)) + pal(0.45) * exp(-abs(p.y + 0.1) * 6.0) * 0.16;   // the night sky, lit by the town
  float bw = 0.19, bid0 = floor(p.x / bw), m = 0.0;  // the buildings across the street: blocks against the sky, windows lit here and there
  vec3 lit = vec3(0.0);
  if (p.y < 0.44 + w){
    for (int k = -1; k <= 1; k++){
      float b = bid0 + float(k), top = 0.0 + 0.42 * hash21(vec2(b, 2.0));
      float cov = rnBox(p.x, b * bw + 0.004, (b + 1.0) * bw - 0.004, w) * smoothstep(top + w, top - w, p.y);
      if (cov <= 0.001) continue;
      m += cov;
      vec2 cw = vec2(0.024, 0.034) * (0.8 + 0.4 * hash21(vec2(b, 4.0)));
      vec2 g = (p - vec2(b * bw, 0.0)) / cw, wid = floor(g), f = fract(g);
      float thr = 0.45 + 0.4 * hash21(vec2(b, 6.0)), on = smoothstep(thr - 0.02, thr + 0.02, hash21(wid + b * 13.0));
      float win = rnBox(f.x, 0.22, 0.78, 0.02) * rnBox(f.y, 0.25, 0.75, 0.02) * on;
      float dens = (1.0 - thr) * 0.4;                  // (the share of the wall that's lit window, on average)
      float k2 = clamp(blur / 0.025, 0.0, 1.0);        // out of focus, the windows run together into a glow
      lit += pal(mix(0.66 + 0.28 * hash21(wid + b * 7.0 + 1.0), 0.8, k2)) * cov * mix(win, dens, k2) * 1.1;
    }
  }
  col = mix(col, pal(0.06) * 0.8, clamp(m, 0.0, 1.0)) + lit;
  if (p.y < 0.38) col += rnLamps(p, blur);
  float road = smoothstep(-0.245 + w, -0.245 - w, p.y);       // the wet road below
  col = mix(col, pal(0.07) * 0.7 + pal(0.4) * 0.05, road);
  if (p.y < -0.10){
    for (int i = 0; i < 2; i++){                       // headlights coming, tail lights going (a loop: see scene())
      bool on = i == 0;
      col += rnCars(p, blur, on ? -0.262 : -0.3, on ? -1.0 : 1.0, on ? 3.0 : 8.0, on ? pal(0.98) * 0.5 + vec3(0.5) : pal(0.62));
    }
  }
  return col;
}
// a running drop's path down the glass, across from its line: it runs straight, then veers to the next bead below and takes it
// in, and on from there. The beads sit at knots every sp up the glass; sl is the path's slope (across per down).
// (pid is whole numbers, and the hashes' keys are only sums of whole numbers: hash21 magnifies its key's last bit into a
// different answer, and a key like a * 3.7 + b can be rounded once or twice depending on how the scene happens to compile)
float rnOff(float k, vec2 pid, float W){ return (hash21(vec2(k + pid.x, pid.y)) - 0.5) * 0.24 * W; }
float rnPath(float y, vec2 pid, float W, out float sl){
  float sp = W * 1.1, kf = y / sp, k = floor(kf), fr = kf - k;
  float o0 = rnOff(k, pid, W), o1 = rnOff(k + 1.0, pid, W);
  // how far above the bead it starts to turn towards it: most of the way back to the last one, so it bends gently, easing
  // into the turn and out of it (smootherstep: no sudden change in how hard it's turning, which read as a kink)
  float j = 0.55 + 0.4 * hash21(vec2(k + pid.x + 0.5, pid.y + 9.0));
  float u = clamp(fr / j, 0.0, 1.0);
  sl = (o1 - o0) * 30.0 * u * u * (1.0 - u) * (1.0 - u) / (j * sp);
  return mix(o0, o1, u * u * u * (u * (u * 6.0 - 15.0) + 10.0));
}
// (a slow meander and a faint quicker one; quicker still, it read as the drop jittering)
float rnWob(float y, float cx, float W, float seed){ return W * 0.05 * (noise(vec2(y * 9.0, cx * 3.1 + seed)) - 0.5) + W * 0.012 * (noise(vec2(y * 20.0, cx)) - 0.5); }
// The running drops run in lanes 0.12 wide: most lanes carry big drops, some are split in two for small ones. Every drop
// stays inside its lane, so a big drop and a small one never meet. (Two sets of drops laid over each other ran straight
// through each other; and since every drop runs the whole height of the glass, merging them instead would leave no small
// drop anywhere a big one runs.) Returns the lane's drop width W, and its clock and seed.
float rnLane(float x, float t, out float tl, out float seed){
  bool split = fract(floor(x / 0.12) * 0.6180339 + 0.27) < 0.4;
  tl = split ? t * 1.13 : t; seed = split ? 7.0 : 1.0;
  return split ? 0.06 : 0.12;
}
// the running drop of the cell at p: where it is in its cell (cy, f the point's place there), its size r, whether it's
// there at all (on), and its path's keys (pid, x0)
void rnDrop(vec2 p, float t, float W, float seed, out vec2 id, out vec2 f, out float n, out float slip, out float cy, out float r, out float on, out vec2 pid, out float x0){
  float H = W * 4.0, colm = floor(p.x / W);
  // this column's rhythm, and each drop's place in it. (From golden-ratio steps, not hash21: time multiplies any error in
  // them, and hash21 is only good to about 1/1000, which would put a running drop a pixel off from one compile to the next.)
  float s = t / (2.4 + 2.6 * fract((colm + seed * 7.0) * 0.6180339 + 0.31));
  vec2 g = vec2(p.x / W, (p.y + s * H) / H);                    // the cells slide down the glass at the drops' average pace
  id = floor(g); f = fract(g) - 0.5;
  n = fract(id.y * 0.6180339 + id.x * 0.4142136 + seed * 0.1);
  float ph = fract(s + n);
  slip = smoothstep(0.55 + 0.25 * n, 1.0, ph);
  cy = -0.42 + (ph - slip) * 0.95;                             // clinging it keeps up with the cell (it's still on the glass), then it runs
  r = W * (0.1 + 0.07 * hash21(id + seed * 3.7 + 2.9)); on = smoothstep(0.23, 0.27, hash21(id + seed * 3.7 + 0.5));
  pid = vec2(id.x * 37.0 + seed * 11.0, id.y + seed * 5.0);    // its path is fixed on the glass, so the trail follows it
  x0 = (id.x + 0.5 + (n - 0.5) * 0.1) * W;                     // (all of it, leaning and running, kept inside its column)
}
// how far the running drop in the lane at x has swept up a bead at c, rb across: gone from the moment the drop touches it,
// back (condensing again) only as the mist returns far above the drop. Judged at the bead's middle, so it goes whole.
float rnSwept(vec2 c, float rb, float x, float t){
  float tl, seed, W = rnLane(x, t, tl, seed), n, slip, cy, r, on, x0, dum; vec2 id, f, pid;
  rnDrop(vec2(x, c.y), tl, W, seed, id, f, n, slip, cy, r, on, pid, x0);
  float cx = x0 + rnPath(c.y, pid, W, dum) + rnWob(c.y, id.x, W, seed), px = rnPx();
  float across = smoothstep(r + rb + px, r + rb, abs(c.x - cx));
  float gap = (cy - f.y) * W * 4.0 - r - rb;                   // (how far the drop's foot still is from it)
  return across * smoothstep(px, 0.0, gap) * pow(smoothstep(0.5, cy, f.y), 1.5) * on;
}
// running drops, one to a cell: q (the drop's shape, |q| < 1 inside), m (how much of the pixel it covers), rad (its size),
// trail (the mist wiped away); qB, mB, rB the same for a bead on its path here, waiting for it or left behind it
void rnRun(vec2 p, float t, float W, float seed, out vec2 q, out float m, out float trail, out float rad, out vec2 qB, out float mB, out float rB){
  float H = W * 4.0, n, slip, cy, r, on, x0, sl, slc; vec2 id, f, pid;
  rnDrop(p, t, W, seed, id, f, n, slip, cy, r, on, pid, x0);
  float cx = x0 + rnPath(p.y, pid, W, sl) + rnWob(p.y, id.x, W, seed);
  float yc = p.y - (f.y - cy) * H;                              // the drop, on its path, leaning the way it's going
  vec2 dw = vec2(p.x - x0 - rnPath(yc, pid, W, slc) - rnWob(yc, id.x, W, seed), p.y - yc);
  vec2 dir = normalize(vec2(clamp(slc * 0.6, -0.5, 0.5), 1.0));
  dw = vec2(dw.x * dir.y - dw.y * dir.x, dot(dw, dir));
  q = dw / r;
  q.y *= dw.y > 0.0 ? mix(0.75, 0.55, slip * (1.0 - slip) * 4.0) : 1.0;       // a round foot and a longer back, longer still as it runs
  float aa = rnPx() * 1.5 / r;
  m = smoothstep(1.0, 1.0 - aa, length(q)) * on; rad = r;
  float above = smoothstep(cy * H, cy * H + r, f.y * H) * pow(smoothstep(0.5, cy, f.y), 1.5);
  trail = smoothstep(r * 0.7, r * 0.35, abs(p.x - cx) / sqrt(1.0 + sl * sl)) * above * on;
  // the beads waiting below it on its path, the ones it'll veer to; gone once it's reached them
  float spk = W * 1.1, kn = floor(p.y / spk + 0.5), yk = kn * spk, dum;
  float hk = hash21(vec2(kn + pid.x + 0.25, pid.y + 4.0));
  vec2 bc = vec2(x0 + rnPath(yk, pid, W, dum) + rnWob(yk, id.x, W, seed), yk);
  float wr = r * (0.3 + 0.3 * hk), fb = f.y + (yk - p.y) / H;
  float gap = (cy - fb) * H - r * 1.05 - wr;                    // (how far the drop's foot still is from it: it's taken in as they touch)
  float wait = smoothstep(0.0, 0.004, gap) * smoothstep(1.5 * wr, 1.5 * wr + 0.004, (fb + 0.5) * H) * smoothstep(0.13, 0.17, hk) * on;
  float wm = rnDot(length(p - bc), wr) * wait;
  mB = wm; qB = (p - bc) / wr; rB = wr;              // (a bead is handed back on its own, not chosen against the drop: where they
                                                     // touch, which covers more is a coin toss from one compile to the next)
  // beads left in the trail, fixed on the glass, smaller the older they are
  float sp = W * 0.2, ky = floor(p.y / sp);                     // (a fixed spacing: one from the hashed size would multiply its slop by ky)
  float hb = hash21(vec2(ky, id.x + seed));
  vec2 bd = vec2(p.x - cx - (hb - 0.5) * r * 0.6, (fract(p.y / sp) - 0.5) * sp);
  float fc = f.y + ((ky + 0.5) * sp - p.y) / H;                  // (judged at the bead's middle, so none is cut in two)
  float bAbove = smoothstep(cy * H + r * 2.25, cy * H + r * 2.25 + 0.004, fc * H) * pow(smoothstep(0.5, cy, fc), 1.5);
  float br = r * (0.16 + 0.22 * hash21(vec2(ky, id.x + seed) + 1.7)) * bAbove + 1e-5;
  float bm = rnDot(length(bd), br) * on * smoothstep(0.18, 0.22, hb);
  if (bm > mB){ qB = bd / max(br, 1e-4); mB = bm; rB = max(br, 1e-4); }   // (a waiting bead and a left one are never near each other)
  float edge = smoothstep(0.0, rnPx() * 1.5, (0.5 - abs(f.x)) * W);   // (nothing's cut at the column's side: it fades out a pixel before)
  m *= edge; mB *= edge; trail *= edge;
}
// beads sitting on the glass: each condenses, sits and slowly dries; clr is the clear ring of glass round it
void rnBeads(vec2 p, float t, float cell, float seed, out vec2 q, out float m, out float clr, out float rad){
  vec2 g = p / cell, id = floor(g), f = fract(g) - 0.5;
  float n = hash21(id + seed);
  float life = fract(t * 0.03 + n);
  float sz = hash21(id + seed + 5.3), rc = 0.06 + 0.28 * sz * sz * sz;     // many small, few big
  float r = cell * rc * smoothstep(0.0, 0.2, life) * smoothstep(1.0, 0.85, life) + 1e-5;
  vec2 c = (vec2(hash21(id + seed + 3.1), hash21(id + seed + 9.2)) - 0.5) * 2.0 * (0.47 - rc);   // (kept inside its cell)
  vec2 dw = (f - c) * cell;
  q = dw / r;
  float on = smoothstep(0.43, 0.47, hash21(id + seed + 0.77)) * smoothstep(0.27, 0.33, noise((id + 0.5) * cell * 7.0 + seed));     // in patches, as rain hits a window
  float edge = smoothstep(0.0, rnPx() * 1.5, (0.5 - max(abs(f.x), abs(f.y))) * cell);   // (fading out a pixel before the cell's edge)
  float keep = on * edge, ql = length(q);
  if (keep > 0.0 && ql < 2.6){ vec2 cw = (id + 0.5 + c) * cell; keep *= 1.0 - rnSwept(cw, r, cw.x, t); }   // a running drop takes it in whole as it reaches it
  m = rnDot(length(dw), r) * keep;
  clr = smoothstep(2.6, 1.0, ql) * 0.3 * keep; rad = r;
}
vec3 rnLens(vec3 city, vec2 q, float e){            // a drop: a lens, the street in it (city) small, sharp and upside down
  vec3 thru = city * 1.25 * (1.0 - 0.65 * smoothstep(0.7, 1.0, e));   // dark at the rim, where the light bends away
  vec2 gl = q - vec2(-0.32, 0.42);
  return thru + (pal(0.95) * 0.5 + vec3(0.35)) * exp(-dot(gl, gl) * 30.0) * 0.45;
}
// the two front-most drops at a pixel, offered front to back: a, then b behind it
void rnTake(vec2 q, float m, float r, inout vec2 qa, inout float ma, inout float ra, inout vec2 qb, inout float mb, inout float rb){
  if (m <= 0.0 || mb > 0.0) return;
  if (ma <= 0.0){ qa = q; ma = m; ra = r; } else { qb = q; mb = m; rb = r; }
}
vec3 scene(vec2 uv, vec2 p){
  float t = uTime;
  vec2 q1, q3, q4, qB1; float m1, m3, m4, t1, c3, c4, r1, r3, r4, mB1, rB1, tl, seed;
  float W = rnLane(p.x, t, tl, seed);
  rnRun(p, tl, W, seed, q1, m1, t1, r1, qB1, mB1, rB1);
  for (int i = 0; i < 2; i++){                       // beads, big and small (each running drop sweeps them up as it reaches them: see rnSwept)
    vec2 qi; float mi, ci, ri;
    rnBeads(p, t, i == 0 ? 0.034 : 0.017, i == 0 ? 3.0 : 5.0, qi, mi, ci, ri);
    if (i == 0){ q3 = qi; m3 = mi; c3 = ci; r3 = ri; } else { q4 = qi; m4 = mi; c4 = ci; r4 = ri; }
  }
  float trail = t1;
  // the two front-most drops here (the running ones are on top): the one behind is drawn, then the one in front over it.
  // (Never "whichever covers more": where two touch, that's a coin toss from one compile of the scene to the next.)
  vec2 qa = vec2(0.0), qb = vec2(0.0); float ma = 0.0, mb = 0.0, ra = 1.0, rb = 1.0;
  rnTake(q1, m1, r1, qa, ma, ra, qb, mb, rb);
  rnTake(qB1, mB1, rB1, qa, ma, ra, qb, mb, rb);
  rnTake(q3, m3, r3, qa, ma, ra, qb, mb, rb);
  rnTake(q4, m4, r4, qa, ma, ra, qb, mb, rb);
  // the glass: misted, but clear where a drop has run, and round each bead
  float clear = clamp(trail + max(c3, c4), 0.0, 1.0);
  float mist = clear < 0.999 ? (1.0 - clear) * (0.7 + 0.3 * fbm3(p * 2.5 + 1.7)) : 0.0;
  // the street is looked at three times: through the glass, then through the drop behind and the one in front, over it.
  // (One loop, so the street is written once: the compiler copies a function into every place it's called, and four
  // copies of the street took seconds to build.)
  vec3 col = vec3(0.0);
  for (int i = 0; i < 3; i++){
    float w = i == 0 ? 1.0 : (i == 1 ? mb : ma);
    if (w <= 0.0) continue;
    vec2 q = i == 1 ? qb : qa;
    float rad = i == 1 ? rb : ra;
    q /= max(1.0, length(q));                        // (a speck smaller than its pixel is all rim: keep q on the drop)
    float e = length(q), K = 0.3 + 0.25 * e * e;    // a wide view: most of the street in every drop
    // the glass: out of focus (the camera's on it), more so where misted; a drop: the street shrunk into it, blurred by what
    // one pixel of the drop takes in, or its lights would fall between pixels
    vec3 c = rnCity(i == 0 ? p : p - q * K, i == 0 ? mix(0.062, 0.1, mist) : rnPx() * 1.5 * K / rad + 0.002);
    if (i == 0){
      col = mix(c, c * 0.66 + pal(0.4) * 0.1 + vec3(0.025), mist);   // misted glass: its light scattered into a grey veil
      col += (pal(0.9) * 0.05 + vec3(0.03)) * trail * (1.0 - trail) * 4.0;   // the wet edge of each trail, catching the light
    } else col = mix(col, rnLens(c, q, e), w);
  }
  return col;
}`,

// A thunderstorm over the sea at dusk. A heavy deck of cloud overhead, seen in perspective, its underside churning slowly; far
// off it breaks, leaving a strip of clear light along the horizon, and grey shafts of rain hang down against it. Lightning
// lights the cloud from inside (brightest where it's thin, so each flash shows its shape), and now and then a bolt comes down:
// jagged, branching, shorter and dimmer the farther off it strikes. The sea reflects all of it. A strike is at most two strokes,
// seconds apart from the next (no strobing).
storm: `
const float ST_YH = -0.12, ST_DECK = 0.25, ST_EYE = 0.03;   // the horizon, the cloud deck's height and ours (in the picture's units)
float stJag(float y, float seed){                    // a lightning channel's sideways wander: straight runs, sharp kinks, at four scales
  float x = 0.0, a = 1.0, L = 0.22;
  for (int k = 0; k < 5; k++){
    float fk = float(k), s = y / L + seed * 17.0 + fk * 3.7, i = floor(s), f = fract(s);
    x += (mix(hash21(vec2(i, seed + fk)), hash21(vec2(i + 1.0, seed + fk)), f) - 0.5) * a * L;
    a *= 1.1; L *= 0.45;                             // (the small kinks sharp for their size: a bolt is tortuous all the way down)
  }
  return x;
}
vec3 stSky(vec2 p, float t, float flash, vec2 sp){   // sp: where on the deck the lightning is (across, how far)
  float a = max(p.y - ST_YH, 0.0), z = ST_DECK / (a + 0.03);   // (the deck curves down to meet the far sea)
  vec2 w = vec2(p.x * z, z);                         // the point on the cloud deck this line of sight meets
  vec2 wd = w * vec2(0.6, 0.45) + vec2(t * 0.5, -t * 0.3);
  vec2 warp = vec2(fbm3(wd + 3.1), fbm3(wd * 1.3 + 7.7));
  float d = fbm(wd + warp * 1.7);
  float d2 = fbm(wd + warp * 1.7 + vec2(0.04, 0.06));
  float lump = smoothstep(0.25, 0.8, d);
  float relief = clamp(0.5 + (d - d2) * 10.0, 0.0, 1.0);       // lumps hanging from the deck, lit on the side towards the light
  float cover = smoothstep(0.035, 0.11, a + (d - 0.5) * 0.12); // its ragged lower edge, the clear strip under it
  float glow = exp(-a * 14.0);                       // the strip's light, falling on the deck's underside near it
  vec3 clear = mix(pal(0.88), pal(0.55), smoothstep(0.0, 0.1, a));
  vec3 cloud = (pal(0.1) * (0.4 + 1.2 * relief) + pal(0.45) * glow * (0.2 + 0.9 * relief)) * (1.35 - 0.75 * lump);
  vec3 col = mix(clear, cloud, cover);
  float thin = smoothstep(0.75, 0.3, d);
  float L = exp(-length((w - sp) * vec2(1.0, 0.55)) * 1.1) * (0.15 + 1.5 * thin);   // lit from inside, through its thin places
  // the bass: lightning far inside the storm, never breaking out, a soft rumble of light deep in the cloud that swells with
  // the music's low end and pulses on its beats. Wide and dim, in the palette's own colour rather than a flash's white, and
  // wandering slowly along the deck so it isn't always in one place.
  float rumble = smoothstep(0.1, 1.2, uAudio.x) * 0.45 + uBeat * uReact * 0.25;
  vec2 rp = vec2(sin(uTime * 0.037) * 1.6 + sin(uTime * 0.011 + 2.0) * 0.6, 2.6);
  float R = exp(-length((w - rp) * vec2(1.0, 0.6)) * 1.5) * (0.04 + 1.2 * thin * thin) * cover;
  return col + (pal(0.9) * 0.5 + vec3(0.35)) * flash * (L * 1.4 + 0.05 * cover) + (pal(0.7) * 0.4 + pal(0.95) * 0.15) * rumble * R;
}
vec3 stShafts(vec3 col, vec2 p, float t, float flash){       // shafts of rain hanging from the deck to the sea
  for (int i = 0; i < 4; i++){
    float fi = float(i), z = 1.4 + fi * 0.9 + hash21(vec2(fi, 3.0));
    float xc = mod((hash21(vec2(fi, 5.0)) - 0.5) * 2.4 + t * 0.9 / z + 1.3, 2.6) - 1.3;   // drifting with the storm
    float top = ST_YH + ST_DECK / z, bot = ST_YH - ST_EYE / z;
    if (p.y > top || p.y < bot) continue;
    float yy = (p.y - ST_YH) * z;                    // height above the sea, in the shaft's own units
    float xs = (p.x - xc) * z - (ST_DECK - yy) * 0.9;            // leaning: the wind carries the rain as it falls
    float hw = 0.25 + 0.35 * hash21(vec2(fi, 8.0));
    if (abs(xs) > hw + 1.1) continue;
    float edge = fbm3(vec2(xs * 1.2, yy * 2.0 - t * 2.0) + fi * 7.0);
    float dens = smoothstep(hw + 0.3, hw - 0.3, abs(xs) + (edge - 0.5) * 1.6);
    dens *= smoothstep(bot, ST_YH + 0.002, p.y) * smoothstep(top, mix(ST_YH, top, 0.4), p.y);   // up top it goes into the cloud
    dens *= 0.7 + 0.3 * noise(vec2(xs * 14.0 + yy * 2.0, yy * 1.5 + t * 6.0));   // streaks in it
    vec3 sc = mix(pal(0.22), pal(0.55), 0.55) + (pal(0.9) * 0.5 + vec3(0.3)) * flash * 0.5;
    col = mix(col, sc, dens * 0.6);
  }
  return col;
}
float stBolt(vec2 p, float xs, float top, float bot, float seed){   // a bolt from the deck (top) to the sea (bot), with branches
  float h = top - bot, px = uView.w / uRes.y;
  if (abs(p.x - xs) > h * 0.7 || p.y < bot - h * 0.1 || p.y > top + h * 0.05) return 0.0;
  float w = px * 0.7 + h * 0.002, b = 0.0;
  float x = xs + stJag((p.y - bot) / h, seed) * h * 1.1;
  float d = abs(p.x - x), inside = smoothstep(bot - px, bot + px, p.y) * smoothstep(top + h * 0.03, top - h * 0.03, p.y);
  b += (smoothstep(w * 2.0, w * 0.4, d) * 1.6 + exp(-d / (h * 0.025)) * 0.35 + exp(-d / (h * 0.15)) * 0.08) * inside;
  for (int i = 0; i < 3; i++){
    float fi = float(i), hb = hash21(vec2(seed, fi + 1.0));
    float y0 = bot + h * (0.35 + 0.55 * hb), len = h * (0.18 + 0.32 * hash21(vec2(seed, fi + 5.0)));
    float dir = hash21(vec2(seed, fi + 9.0)) > 0.5 ? 1.0 : -1.0, sl = (0.35 + 0.7 * hash21(vec2(seed, fi + 13.0))) * dir;
    if (p.y > y0 || p.y < y0 - len) continue;
    float x0 = xs + stJag((y0 - bot) / h, seed) * h * 1.1;
    float xb = x0 + (y0 - p.y) * sl + (stJag((p.y - bot) / h, seed + fi + 1.0) - stJag((y0 - bot) / h, seed + fi + 1.0)) * h * 0.7;
    float db = abs(p.x - xb) / sqrt(1.0 + sl * sl), fade = (p.y - (y0 - len)) / len;
    b += (smoothstep(w * 1.6, w * 0.3, db) * 0.9 + exp(-db / (h * 0.015)) * 0.2) * fade * fade;
  }
  return b;
}
vec3 stScene(vec2 p, float t, float flash, vec2 sp, float bolt, float bx, float btop, float bbot, float seed){   // everything but the sea
  vec3 col = stShafts(stSky(p, t, flash, sp), p, t, flash);
  if (bolt > 0.0) col += (pal(0.95) * 0.45 + vec3(0.6)) * stBolt(p, bx, btop, bbot, seed) * bolt;
  return col;
}
// Rain falling between us and the storm, one layer at one distance: streaks as long as a drop falls while the eye takes it in,
// leaning with the wind as the shafts do. cw: the columns' width, lc: a column's repeat, sl: a streak's length, v: how fast it
// falls (all in the picture's units); wpx: how wide, in pixels (a near drop is out of focus: wider and fainter); dens: how
// many. A layer whose columns are finer than a pixel fades out rather than shimmer.
float stRain(vec2 q, float cw, float lc, float sl, float v, float wpx, float dens, float seed){
  float px = uView.w / uRes.y, refPx = uView.w / 1080.0, cx = floor(q.x / cw), w = max(wpx * refPx, px * 0.9);
  float y = (q.y + uTime * v) / lc + hash21(vec2(cx, seed)) * 9.0, iy = floor(y), fy = fract(y);
  float on = smoothstep(1.0 - dens - 0.03, 1.0 - dens + 0.03, hash21(vec2(cx, iy + seed)));
  float xo = (hash21(vec2(cx, iy + seed + 3.0)) - 0.5) * max(1.0 - 2.5 * w / cw, 0.0);   // (kept a little in from the column's edges)
  float d = abs(fract(q.x / cw) - 0.5 - xo) * cw, f = sl / lc;
  float along = smoothstep(0.0, f * 0.35, fy) * smoothstep(f, f * 0.55, fy);            // soft at both ends, blurred by its speed
  return smoothstep(w, 0.0, d) * along * on * (1.3 / wpx) * (0.45 + 0.55 * hash21(vec2(cx, iy + seed + 7.0))) * smoothstep(0.7, 1.6, cw / px);
}
// Drops landing on the sea close by: each a ring spreading on the water, flattened by how low we look across it. w: the point
// on the sea (across, how far). Returns how much the rings tilt the water here.
float stSplash(vec2 w){
  float s = 0.0;
  for (int i = 0; i < 2; i++){
    float fi = float(i), cs = 0.016;
    vec2 g = w / cs + fi * 0.5, id = floor(g), f = fract(g);
    float ph = uTime * 0.9 + hash21(id + vec2(fi * 17.0, 3.0)), cyc = floor(ph), tt = ph - cyc;
    vec2 c = vec2(hash21(id + vec2(cyc, fi * 17.0 + 5.0)), hash21(id + vec2(cyc, fi * 17.0 + 9.0))) * 0.4 + 0.3;
    float d = length(f - c), r = 0.22 * sqrt(tt);   // (a ring at most 0.27 of a cell across from a centre 0.3 in: it stays inside)
    float on = smoothstep(0.45, 0.5, hash21(id + vec2(cyc, fi * 17.0 + 13.0)));
    s += sin((d - r) * 80.0) * exp(-pow((d - r) * 22.0, 2.0)) * pow(1.0 - tt, 3.0) * on;
  }
  return s;
}
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.03;
  // the lightning: one chance every 5.5 s, at a random moment in it; nothing, a flash inside the cloud, or a bolt to the sea
  float per = 5.5, k = floor(uTime / per), since = uTime - k * per - (0.5 + 3.0 * hash21(vec2(k, 5.1)));
  float hk = hash21(vec2(k, 1.3)), zs = mix(0.7, 3.5, pow(hash21(vec2(k, 7.7)), 1.5));
  float bx = (hash21(vec2(k, 9.7)) - 0.5) * uAspect * 0.8;
  float env = step(0.0, since) * exp(-max(since, 0.0) * 7.0) + step(0.0, since - 0.32) * exp(-max(since - 0.32, 0.0) * 9.0) * 0.6 * step(0.4, hash21(vec2(k, 2.2)));
  float flash = env * step(0.3, hk) * mix(1.0, 0.45, (zs - 0.7) / 2.8);   // (the music's beats: stSky's rumble)
  float bolt = step(0.6, hk) * (env + step(0.0, since) * exp(-max(since, 0.0) * 3.0) * 0.25);   // (the channel glows a moment after)
  vec2 sp = vec2(bx * zs, zs + (step(hk, 0.6) * 3.0));        // (a flash in the cloud: a little farther off)
  float btop = ST_YH + ST_DECK / zs - 0.03, bbot = ST_YH - ST_EYE / zs;      // (from where its line of sight meets the deck)
  // the sky, or below the horizon the sea: the sky mirrored in it, broken by waves (finer and flatter far off), stronger near
  // the horizon. (The sky is looked up once, here or mirrored: the compiler copies a function into every place it's called,
  // and two copies of the sky took seconds to build.)
  vec2 at = p;
  float sea = step(p.y, ST_YH - 1e-6), dd = max(ST_YH - p.y, 1e-6), ring = 0.0;
  if (sea > 0.0){
    float z = ST_EYE / dd;
    if (z < 0.2) ring = stSplash(vec2(p.x * z, z)) * smoothstep(0.2, 0.07, z);   // (only close by: farther off a ring is finer than a pixel)
    vec2 w = vec2(p.x * z, z) * vec2(1.0, 2.5) + vec2(t * 2.0, -t * 6.0), g = vec2(0.0);
    float e = 0.05, h0 = 0.0;
    for (int j = 0; j < 3; j++){                     // the waves' height here, and a little across and along (a loop: see above)
      vec2 o = j == 0 ? vec2(0.0) : (j == 1 ? vec2(e, 0.0) : vec2(0.0, e));
      float h = noise((w + o) * 3.0) + 0.5 * noise((w + o) * 7.0 + 3.0);
      if (j == 0) h0 = h; else if (j == 1) g.x = (h - h0) / e; else g.y = (h - h0) / e;
    }
    float calm = 1.0 / (1.0 + z * 0.5);
    at = vec2(p.x + g.x * 0.006 * calm, ST_YH + dd + (g.y * 0.012 * calm + ring * 0.05) * (1.0 + 2.0 * uAudio.y));
  }
  vec3 col = stScene(at, t, flash, sp, bolt, bx, btop, bbot, k);
  if (sea > 0.0){
    float fres = 0.05 + 0.95 * pow(1.0 - smoothstep(0.0, 0.35, dd), 3.0);
    col = pal(0.05) * 0.6 + col * fres * 0.9 + (pal(0.9) * 0.5 + vec3(0.3)) * flash * 0.04;
    col += (pal(0.55) * 0.07 + vec3(0.012) + (pal(0.9) * 0.5 + vec3(0.3)) * flash * 0.3) * max(ring, 0.0);   // a ring's near side tilts up to the sky
  }
  // rain close by: three layers, farther ones finer, denser and slower across the picture, the nearest out of focus. It comes
  // in gusts sweeping through with the wind. A drop has no light of its own: it scatters what's behind it, most of all looking
  // into the light, so it shows against the clear strip and the lit sea and hardly at all against the dark deck, and every
  // drop lights up with a flash.
  float gust = 0.35 + 0.65 * smoothstep(0.3, 0.75, noise(vec2(p.x * 1.4 - uTime * 0.45, p.y * 0.7 + uTime * 0.12)));
  vec2 rq = mat2(0.9915619, -0.1296341, 0.1296341, 0.9915619) * p;
  float r = stRain(rq, 1.0 / 250.0, 0.35, 0.07, 1.0, 1.0, 0.3, 1.0) * 0.32
          + stRain(rq, 1.0 / 130.0, 0.6, 0.14, 1.7, 1.2, 0.22, 4.0) * 0.4
          + stRain(rq, 1.0 / 55.0, 1.1, 0.26, 2.7, 2.6, 0.14, 8.0) * 0.55;
  vec3 lit = col * 1.1 + pal(0.88) * 0.12 * exp(-abs(p.y - ST_YH) * 5.0) + pal(0.6) * 0.025 + (pal(0.9) * 0.6 + vec3(0.3)) * flash * 0.45;
  col += lit * r * gust * (1.0 + 1.5 * spec(0.6));
  return col * (1.0 - 0.35 * smoothstep(0.45, 1.0, length(p * vec2(0.8, 1.2))));
}`,

// A snowy night in the woods, painted soft and round like a picture book. A big moon behind puffy clouds lined with silver,
// stars twinkling; plump firs with snow heaped on every tier; a little log cabin under a pillowy roof of snow, its arched
// windows glowing, a wreath on its door, puffs of smoke rising from its chimney. Footprints lead past a warm lamp to its door.
// Snow falls in soft round flakes, gold in the lamp's light, and now and then a big crystal turns as it drifts past.
// (Cheap on purpose: shapes and sines rather than summed noise, and each part only worked out where it can be seen.)
snow: `
const vec3 SN_LAMP = vec3(-0.85, 0.72, 3.6);        // the lamp, in the world (x across, y up from our eyes, z away)
const vec3 SN_CAB = vec3(1.25, 0.0, 7.0);           // the cabin: the middle of its front (x), how far (z)
const float SN_EYE = 0.5, SN_Y0 = -0.04;            // our height above the snow; where the horizon is in the picture
const vec2 SN_MOON = vec2(0.5, 0.3);                // the moon, in the picture
vec3 snLight(){ return vec3(1.0, 0.7, 0.36) * 0.85 + pal(0.95) * 0.15; }        // lamplight
vec3 snWarm(){ return vec3(1.0, 0.64, 0.3) * 0.85 + pal(0.9) * 0.15; }          // firelight in the cabin's windows
vec3 snMoon(){ return vec3(0.75, 0.8, 0.88) + pal(0.95) * 0.25; }               // moonlight
vec3 snNight(){ return pal(0.45) * 0.22 + pal(0.75) * 0.08 + vec3(0.06, 0.09, 0.17); }   // the blue of the night
vec3 snHaze(){ return pal(0.4) * 0.28 + pal(0.75) * 0.08 + vec3(0.08, 0.11, 0.2); }
vec3 snSnow(float lit){ return mix(snNight() * 1.3 + vec3(0.04, 0.06, 0.12), snMoon() * 0.42 + snNight() * 0.6, lit); }   // snow, in shadow (0) .. moonlit (1)
float snHood(vec3 q){ vec3 d = SN_LAMP - q; return smoothstep(0.08, 0.4, d.y / max(length(d), 1e-3)); }   // the lamp's light goes down
float snAir(vec3 rd, float T){                       // the lamp's light scattered towards us by the air up to T away
  float t0 = dot(SN_LAMP, rd), h = length(SN_LAMP - rd * t0) + 0.015;
  float a = (atan((T - t0) / h) - atan(-t0 / h)) / h;
  return a * mix(0.06, 1.0, snHood(rd * clamp(t0, 0.0, T)));
}
float snPath(float z){ return 0.15 - 0.6 * smoothstep(0.0, 3.6, z) + 1.7 * smoothstep(3.6, SN_CAB.z, z); }   // the path: past the lamp, to the cabin's door
vec2 snPrints(vec2 g){                               // how trodden the path is here (x), and a footprint (y)
  float dx = g.x - snPath(g.y), end = smoothstep(SN_CAB.z - 0.1, SN_CAB.z - 0.5, g.y);
  float st = g.y / 0.5, k = floor(st), side = mod(k, 2.0) * 2.0 - 1.0;
  vec2 fp = vec2(dx - side * 0.08 - (hash21(vec2(k, 3.0)) - 0.5) * 0.03, (fract(st) - 0.5) * 0.5);
  return vec2(smoothstep(0.28, 0.1, abs(dx)), smoothstep(1.0, 0.7, length(fp / vec2(0.045, 0.085)))) * end;
}
vec3 snGroundN(vec2 g){                              // the snow's soft rolling drifts, as their normal
  float a = g.x * 0.55 + 0.9 * sin(g.y * 0.21), b = g.y * 0.38 + g.x * 0.17;   // (h = 0.5 sin a + 0.3 sin b)
  float hx = 0.275 * cos(a) + 0.051 * cos(b), hz = 0.0945 * cos(a) * cos(g.y * 0.21) + 0.114 * cos(b);
  return normalize(vec3(-hx, 1.0, -hz));
}
float snCrystal(vec2 q, float R, float px){          // a six-armed snow crystal of radius R, q from its middle: 1 on it
  float r = length(q), a = mod(atan(q.y, q.x) + 0.5236, 1.0472) - 0.5236;   // (folded into one arm's sector)
  vec2 u = vec2(cos(a), abs(sin(a))) * r;            // along the arm, across it
  float d = sdSeg(u, vec2(0.0), vec2(R, 0.0)) - R * 0.08;
  d = min(d, sdSeg(u, vec2(R * 0.42, 0.0), vec2(R * 0.68, R * 0.26)) - R * 0.06);   // its branches
  d = min(d, sdSeg(u, vec2(R * 0.68, 0.0), vec2(R * 0.86, R * 0.15)) - R * 0.05);
  d = min(d, r - R * 0.2);
  return smoothstep(px * 0.8, -px * 0.8, d);
}
// a plump fir, w from its foot, in the world's units: 1 inside. Its tiers are fat rounded cones with lobed skirts, each heaped
// with snow, each one's skirt hanging over the snow on the one below. snowy: how much is snow; shade: 0 dark .. 1 moonlit
float snFir(vec2 w, float hgt, float seed, float aa, out float snowy, out float shade){
  float n = 4.0 + step(0.65, seed), base = hgt * 0.16, span = hgt * 0.8 / n, th = span * 1.75;
  float m = floor((w.y - base) / span);
  float cov = smoothstep(hgt * 0.06 + aa, hgt * 0.06 - aa, abs(w.x)) * smoothstep(-aa, aa, w.y) * step(w.y, base + span);   // its trunk
  snowy = 0.0; shade = 0.15;
  for (int j = 0; j < 3; j++){                       // the tiers that can reach this height, lowest first
    float k = m - 1.0 + float(j);
    if (k < 0.0 || k > n - 1.0) continue;
    float yb = base + k * span, wb = hgt * (0.42 - 0.26 * k / n);
    float s = (w.y - yb) / th, u = w.x / wb;         // up the tier 0..1, across it -1..1
    float wp = wb * pow(clamp(1.0 - s, 0.0, 1.15), 1.3);   // (its sides curve in: each tier stands out from the one above)
    float dS = (abs(w.x) - wp) * th / sqrt(th * th + wb * wb * 1.7);
    float dB = (-0.13 * (0.5 + 0.5 * cos(u * 7.85 + seed * 7.0 + k * 2.3)) - 0.12 * min(u * u, 1.2) - s) * th;   // the lobes of its skirt, its tips drooping
    float c = smoothstep(aa, -aa, max(dS, dB));
    float sl = 0.3 + 0.1 * sin(u * 5.5 + k * 1.7 + seed * 11.0) + 0.14 * u * u, ea = aa / th;   // the snow on it, its edge wavy
    float sn = smoothstep(sl - ea, sl + ea, s);
    float sh = clamp(0.5 + 0.6 * u, 0.0, 1.0) * 0.6 + 0.4 * smoothstep(-0.12, 0.45, s);   // lit on the moon's side, dark underneath
    snowy = mix(snowy, sn, c); shade = mix(shade, sh, c); cov = max(cov, c);
  }
  return cov;
}
// a line of snowy hills z away, its crest catching the moonlight
vec3 snHill(vec3 col, vec2 p, float z, float amp, float ph, float px){
  float x = p.x * z;
  float hy = SN_Y0 + (-SN_EYE + amp * (0.55 + 0.3 * sin(x * 0.11 + ph) + 0.15 * sin(x * 0.27 + ph * 2.0))) / z, hb = SN_Y0 - SN_EYE / z;
  float m = smoothstep(hy + px, hy - px, p.y) * smoothstep(hb - px, hb + px, p.y);
  vec3 hc = snSnow(0.3 + 0.55 * smoothstep(hy - 0.03, hy, p.y));
  return mix(col, mix(hc, snHaze(), 1.0 - exp(-z * 0.045)), m);
}
// long low clouds, three bands of them drifting at their own speeds: each a flat-bottomed body heaped with round puffs, the
// puffs biggest in a cloud's middle and dwindling to its ends, lit silver on the moon's side. Each puff is drawn over the ones
// before it, so they read as round heaps.
float snCloudE(float x, float fb){ return clamp((noise(vec2(x * 0.16, fb * 7.0 + 2.0)) - 0.5) / 0.25, 0.0, 1.0); }   // how much cloud, along a band (x in puffs)
vec3 snClouds(vec3 col, vec2 p, float t, float px){
  float y = p.y - SN_Y0;
  vec3 M = snMoon(), dark = snNight() * 1.05 + vec3(0.0, 0.01, 0.03), light = M * 0.38 + snNight() * 0.65;
  for (int b = 0; b < 3; b++){
    float fb = float(b), cw = 0.04 + 0.012 * fb, y0 = 0.09 + 0.1 * fb;
    if (y < y0 - 0.06 || y > y0 + cw * 1.2) continue;
    float xs = p.x - t * (0.003 + 0.002 * fb) + fb * 5.0, gx = xs / cw, c0 = floor(gx);
    float e0 = snCloudE(gx, fb), bot = y0 - cw * 0.5 * e0;
    vec2 cs0 = vec2(p.x, SN_Y0 + y0);
    float nearB = exp(-length(SN_MOON - cs0) * 3.0);
    col = mix(col, mix(dark, light, 0.25) + M * 0.05 * nearB, smoothstep(y0 + px, y0 - px, y) * smoothstep(bot - px, bot + px, y) * smoothstep(0.3, 0.5, e0));   // its body (none past its puffs)
    for (int k = -1; k <= 1; k++){
      float id = c0 + float(k), e = snCloudE(id + 0.5, fb);
      if (e <= 0.0) continue;
      float h = hash21(vec2(id, 7.0 + fb * 13.0));
      float r = cw * (0.5 + 0.6 * e) * (0.85 + 0.15 * h);   // (they overlap: a heap, not a row)
      vec2 c = vec2((id + 0.5 + (h - 0.5) * 0.3) * cw, y0 + r * (0.45 * h - 0.2));
      vec2 d = vec2(xs, y) - c;
      float dl = length(d), a = smoothstep(r + px, r - px, dl) * smoothstep(bot - px, bot + px, y) * smoothstep(0.0, 0.1, e);
      vec2 cs = c + vec2(p.x - xs, SN_Y0);           // its middle, in the picture
      float lit = dot(d / r, normalize(SN_MOON - cs)), near = exp(-length(SN_MOON - cs) * 3.0);
      vec3 pc = mix(dark, light, 0.3 + 0.35 * smoothstep(-0.6, 0.8, lit)) + M * (0.05 + 0.35 * near) * smoothstep(0.55, 0.95, dl / r) * smoothstep(0.0, 0.6, lit);
      col = mix(col, pc, a);
    }
  }
  return col;
}
vec3 snSky(vec2 p, float t, float px){
  float y = p.y - SN_Y0;
  vec3 M = snMoon();
  vec3 col = mix(snHaze() * 1.15, pal(0.05) * 0.45 + pal(0.3) * 0.12 + vec3(0.02, 0.04, 0.11), smoothstep(0.0, 0.5, y));
  vec2 mq = p - SN_MOON;
  float md = length(mq), up = smoothstep(0.04, 0.3, y) * smoothstep(0.07, 0.22, md);
  col += M * (0.07 * exp(-md * 9.0) + 0.05 * exp(-md * 3.0)) * (1.0 + 0.6 * spec(0.1));   // the moon's glow in the air
  col += M * stars(p, 60.0) * 0.5 * up;
  vec2 sg = p * 7.0, sid = floor(sg), sq = (fract(sg) - 0.5) / 7.0;   // a few bright stars: four-pointed glints
  float sh = hash21(sid + vec2(17.0, 0.0));
  if (sh > 0.82){
    vec2 q = abs(sq - (vec2(hash21(sid + vec2(3.0, 9.0)), hash21(sid + vec2(11.0, 5.0))) - 0.5) * 0.06);
    float g = exp(-q.x * 900.0) * exp(-q.y * 150.0) + exp(-q.y * 900.0) * exp(-q.x * 150.0) + exp(-length(q) * 300.0);
    col += M * g * 0.6 * (0.6 + 0.4 * sin(t * 1.3 + sh * 40.0)) * smoothstep(0.83, 0.835, sh) * up;
  }
  float R = 0.05;                                    // the moon: a soft disc, faintly marked
  col = mix(col, (M * 1.05 + pal(0.9) * 0.08) * (1.0 - 0.08 * smoothstep(0.35, 0.7, noise(mq * 45.0 + 3.0))), smoothstep(R + px, R - px, md));
  col = snClouds(col, p, t, px);
  return col + M * 0.03 * exp(-md * 6.0);
}
// the cabin, q from the foot of its front's middle, in the world's units: what colour it is here, how much of it there is (a),
// and how much is lit window (win)
vec3 snCabin(vec2 q, float aa, float t, float lampE, out float a, out float win){
  vec3 W = snWarm(), M = snMoon(), L = snLight();
  float ax = abs(q.x);
  float rt = 1.42 - 0.78 * sqrt(ax * ax + 0.015);    // the roof's line (its ridge rounded)
  // the walls: round logs one above another, their cut ends stacked at the corners
  float walls = smoothstep(0.64 + aa, 0.64 - aa, ax) * smoothstep(rt - 0.04 + aa, rt - 0.04 - aa, q.y) * step(-0.05, q.y);
  float lf = fract(q.y * 8.0);
  vec3 col = (vec3(0.16, 0.085, 0.045) + pal(0.2) * 0.06) * (0.6 + 0.4 * sin(lf * 3.1416)) + M * 0.03 * step(0.0, q.x) + L * lampE * 0.05;
  float le = length(vec2(ax - 0.66, (lf - 0.5) / 8.0));
  float ends = smoothstep(0.055 + aa, 0.055 - aa, le) * step(0.0, q.y) * step(q.y, 0.88);
  col = mix(col, (vec3(0.24, 0.15, 0.08) + pal(0.3) * 0.05) * (0.75 + 0.25 * smoothstep(0.02, 0.035, le)), ends);
  // the windows: arched, a pale frame, glowing, crossed by their bars, snow on the sill
  vec2 wq = vec2(ax - 0.38, q.y - 0.4);
  float wd = wq.y > 0.08 ? length(wq - vec2(0.0, 0.08)) - 0.12 : max(abs(wq.x) - 0.12, -0.15 - wq.y);
  float frame = smoothstep(aa, -aa, wd), glass = smoothstep(aa, -aa, wd + 0.022);
  float bar = max(smoothstep(0.009 + aa, 0.009 - aa, abs(wq.x)), smoothstep(0.009 + aa, 0.009 - aa, abs(wq.y + 0.01)));
  float flick = 0.9 + 0.1 * noise(vec2(t * 3.0, 1.0));
  col = mix(col, vec3(0.3, 0.22, 0.15) + pal(0.8) * 0.05, frame);
  col = mix(col, W * (1.5 - 0.6 * smoothstep(-0.15, 0.2, wq.y)) * flick, glass * (1.0 - bar));
  float sill = smoothstep(1.0 + aa / 0.03, 1.0 - aa / 0.03, length(vec2(wq.x / 0.16, (wq.y + 0.165) / 0.03)));
  col = mix(col, snSnow(0.7), sill);
  // the door: arched, planked, a wreath with a red bow on it
  float dd = q.y > 0.48 ? length(vec2(q.x, q.y - 0.48)) - 0.13 : max(ax - 0.13, -q.y);
  float door = smoothstep(aa, -aa, dd);
  col = mix(col, (vec3(0.1, 0.05, 0.03) + pal(0.15) * 0.05) * (0.75 + 0.25 * smoothstep(0.0, 0.3, abs(fract(q.x * 15.0) - 0.5) * 2.0)) + W * 0.05, door);
  vec2 wr = vec2(q.x, q.y - 0.4);
  float ring = smoothstep(0.016 + aa, 0.016 - aa, abs(length(wr) - 0.05)) * door;
  float bow = smoothstep(0.018 + aa, 0.018 - aa, length(wr + vec2(0.0, 0.052))) * door;
  col = mix(col, vec3(0.06, 0.2, 0.1) + pal(0.6) * 0.04 + W * 0.04, ring);
  col = mix(col, vec3(0.55, 0.08, 0.07) + W * 0.05, bow);
  // the roof's edge, the chimney, and the snow heaped on both: a soft band along the roof, rounded at the eaves, drips hanging
  float board = smoothstep(0.92 + aa, 0.92 - aa, ax) * smoothstep(rt - 0.08 - aa, rt - 0.08 + aa, q.y) * smoothstep(rt + aa, rt - aa, q.y);
  col = mix(col, vec3(0.07, 0.035, 0.02) + pal(0.1) * 0.1, board);
  float chx = q.x - 0.36;
  float chim = smoothstep(0.08 + aa, 0.08 - aa, abs(chx)) * step(rt, q.y) * smoothstep(1.62 + aa, 1.62 - aa, q.y);
  col = mix(col, vec3(0.12, 0.1, 0.11) + pal(0.2) * 0.1 + M * 0.04 * smoothstep(-0.02, 0.06, chx), chim);
  float lobe = pow(max(cos(q.x * 26.0), 0.0), 3.0) * smoothstep(0.2, 0.5, ax);
  float dy = q.y - (rt + 0.07), dyN = dy / (dy < 0.0 ? 0.11 + 0.04 * lobe : 0.11);
  float rsnow = smoothstep(1.0 + aa / 0.1, 1.0 - aa / 0.1, length(vec2(max(ax - 0.8, 0.0) / 0.13, dyN)));
  col = mix(col, snSnow(0.25 + 0.55 * smoothstep(-0.6, 0.9, dyN) + 0.15 * clamp(q.x * 3.0, -1.0, 1.0)) + W * 0.02, rsnow);
  float cap = smoothstep(1.0 + aa / 0.05, 1.0 - aa / 0.05, length(vec2(chx / 0.115, (q.y - 1.62) / 0.06))) * smoothstep(1.6 - aa, 1.6 + aa, q.y);
  col = mix(col, snSnow(0.75), cap);
  // snow banked against its walls, sloping away at the corners (dug out in front of the door)
  float drift = smoothstep(aa, -aa, q.y - 0.1 - 0.05 * sin(q.x * 6.0 + 1.0) + 0.06 * door + 0.35 * max(ax - 0.6, 0.0));
  col = mix(col, snSnow(0.55), drift);
  a = max(max(max(walls, ends), max(board, chim)), max(rsnow, cap));
  a = max(a, drift * smoothstep(-0.06, 0.06, q.y)) * step(-0.06, q.y);   // (the bank's foot fades into the snow round it)
  win = glass * (1.0 - bar) * flick * (1.0 - drift);
  return col;
}
vec3 scene(vec2 uv, vec2 p){
  float t = uTime, px = uView.w / uRes.y, refPx = uView.w / 1080.0;
  vec3 rd = normalize(vec3(p.x, p.y - SN_Y0, 1.0));
  vec3 L = snLight(), W = snWarm(), M = snMoon(), night = snNight(), haze = snHaze();
  float T = rd.y < 0.0 ? SN_EYE / -rd.y : 40.0;
  vec3 col;
  if (rd.y < 0.0){
    // the snow: soft drifts in two tones, shadow and moonlight; the path and the footprints in it; gold under the lamp and
    // in front of the cabin's windows; glittering
    vec3 g = rd * T;
    float fade = smoothstep(16.0, 5.0, T);
    vec3 n = normalize(mix(vec3(0.0, 1.0, 0.0), snGroundN(g.xz), 0.2 + 0.8 * fade));   // (far off, too fine to see)
    vec2 pr = snPrints(g.xz);
    float lit = smoothstep(0.16, 0.36, dot(n, normalize(vec3(SN_MOON.x, SN_MOON.y - SN_Y0, 1.0))));
    col = snSnow(lit * (1.0 - 0.35 * pr.x) * (1.0 - 0.75 * pr.y * fade));
    vec3 q = vec3(g.x, -SN_EYE, g.z), tl = SN_LAMP - q;
    float dl = length(tl), E = max(dot(n, tl / dl), 0.0) / (dl * dl) * snHood(q) * (1.0 - 0.4 * pr.y * fade);
    float Ew = 0.0;
    for (int k = 0; k < 2; k++){
      vec3 wl = vec3(SN_CAB.x + (float(k) * 2.0 - 1.0) * 0.38, -SN_EYE + 0.42, SN_CAB.z - 0.05) - q;
      float d2 = dot(wl, wl), dw = sqrt(d2);
      Ew += max(dot(n, wl / dw), 0.0) / d2 * smoothstep(0.0, 0.5, wl.z / dw);
    }
    col += L * E * 1.2 + W * Ew * 0.22;
    vec2 gc = floor(p / (refPx * 3.0));              // glitter: crystals catching the light, consistent physical size
    float gh = hash21(gc);
    if (gh > 0.995 && T < 9.0){
      float gl = smoothstep(0.995, 0.9965, gh) * pow(0.5 + 0.5 * sin(t * (0.7 + 2.0 * hash21(gc + 1.0)) + hash21(gc + 2.0) * 40.0), 6.0);
      col += (L * min(E, 1.0) * 5.0 + M * 0.5 + W * min(Ew, 2.0) * 0.6) * gl * smoothstep(9.0, 1.5, T);
    }
    col = mix(col, haze, 1.0 - exp(-T * 0.045));     // the falling snow hides what's far off
  } else col = snSky(p, t, px);
  col = snHill(col, p, 30.0, 2.4, 1.0, px);
  // the cabin, worked out here and laid in among the firs below. (Not in their loop: the compiler builds a loop's body as one
  // piece, and the cabin in it made the scene take seconds to build.)
  vec2 cq = vec2(p.x * SN_CAB.z - SN_CAB.x, (p.y - SN_Y0) * SN_CAB.z + SN_EYE);
  float aa = px * SN_CAB.z, ca = 0.0;
  vec3 cc = vec3(0.0);
  if (abs(cq.x) < 1.0 && cq.y > -0.1 && cq.y < 1.75){
    vec3 tlc = SN_LAMP - SN_CAB;
    float cw;
    cc = snCabin(cq, aa, t, 1.0 / dot(tlc, tlc), ca, cw);
    cc = mix(cc, haze, (1.0 - exp(-SN_CAB.z * 0.045)) * (1.0 - cw * 0.7));
  }
  // firs, row behind row (far first), each fainter in the snowfall; nearer hills and the cabin among them, the path clear
  for (int i = 0; i < 4; i++){
    float fi = float(i), z = 22.0 / pow(1.55, fi);   // 22 .. 5.9
    if (i == 1) col = snHill(col, p, 17.0, 1.3, 4.0, px);
    if (i == 3){
      col = mix(col, cc, ca);
      if (cq.x > 0.1 && cq.x < 1.6 && cq.y > 1.55 && cq.y < 3.4){
        for (int k = 0; k < 4; k++){                 // smoke from its chimney: round puffs, rising, growing, fading
          float ph = fract(t * 0.06 + float(k) * 0.25);
          vec2 c = vec2(0.36 + ph * 0.75 + 0.05 * sin(ph * 7.0 + float(k)), 1.7 + ph * 1.35);
          float r = 0.06 + ph * 0.17, dl = length(cq - c);
          float al = smoothstep(r + aa, r - aa, dl) * (1.0 - ph) * smoothstep(0.0, 0.12, ph);
          float lit = dot((cq - c) / r, vec2(0.74, 0.67));
          vec3 pc = mix(M * 0.3 + night * 0.9, M * 0.62 + night * 0.5, smoothstep(-0.4, 0.7, lit));   // (pale, moonlit on one side)
          col = mix(col, pc, al * 0.85);
        }
      }
      for (int k = 0; k < 2; k++){                   // the windows' glow in the snowy air
        vec2 wc = vec2((SN_CAB.x + (float(k) * 2.0 - 1.0) * 0.38) / SN_CAB.z, (-SN_EYE + 0.42) / SN_CAB.z + SN_Y0);
        col += W * exp(-length(p - wc) * 55.0) * 0.14;
      }
    }
    vec2 w = vec2(p.x, p.y - SN_Y0) * z;
    if (w.y + SN_EYE > 3.4 * 1.15 + px * z || w.y + SN_EYE < -px * z) continue;   // (above the tallest fir, or below this row's feet: nearer snow)
    vec3 tq = vec3(w.x, w.y, z), tl = SN_LAMP - tq;
    float E = 1.0 / dot(tl, tl) * snHood(tq);
    float cwd = 1.5, c0 = floor(w.x / cwd + fi * 0.37);
    for (int k = -1; k <= 1; k++){                   // (a big fir is wider than its cell: its neighbours' boughs reach into this one)
      float id = c0 + float(k);
      float hs = hash21(vec2(id, fi)), hgt = 1.6 + 1.8 * hash21(vec2(id, fi + 5.0));
      if (hs < 0.3 + 0.15 * fi) continue;
      float tx = (id - fi * 0.37 + 0.5 + (hs - 0.5) * 0.3) * cwd;
      vec2 tw = vec2(w.x - tx, w.y + SN_EYE);
      if (abs(tw.x) > hgt * 0.52 + px * z || tw.y > hgt * 1.15 + px * z) continue;   // (no fir is wider or taller)
      if (z < SN_CAB.z && (abs(tx - snPath(z)) < 0.5 + hgt * 0.25 || abs(tx - SN_CAB.x * z / SN_CAB.z) < 0.9 + hgt * 0.3)) continue;
      float sn, sh, m = snFir(tw, hgt, hs, px * z, sn, sh);
      vec3 tc = mix((pal(0.2) * 0.3 + vec3(0.05, 0.15, 0.14)) * (0.45 + 0.9 * sh), snSnow(sh), sn) + L * E * (0.08 + 0.9 * sn);
      col = mix(col, mix(tc, haze, 1.0 - exp(-z * 0.045)), m);
    }
  }
  // the lamp: its post, its lantern, a cap of snow on it, a round halo
  vec2 lp = vec2(SN_LAMP.x, SN_LAMP.y) / SN_LAMP.z + vec2(0.0, SN_Y0);
  float post = smoothstep(0.0045 + px, 0.0045, abs(p.x - lp.x)) * step(SN_Y0 - SN_EYE / SN_LAMP.z, p.y) * step(p.y, lp.y - 0.02);
  col = mix(col, pal(0.08) * 0.6 + L * 0.03, post);
  vec2 lq = p - lp;                                  // a lantern: glass panes in a dark frame, a cap and a finial
  if (abs(lq.x) < 0.04 && abs(lq.y) < 0.05){
    float hw = 0.011 + (lq.y + 0.02) * 0.12;         // (wider at the top)
    float glass = smoothstep(hw + px, hw, abs(lq.x)) * smoothstep(-0.02 - px, -0.02, lq.y) * smoothstep(0.016 + px, 0.016, lq.y);
    float frame = glass * (1.0 - smoothstep(0.0012, 0.0012 + px, abs(lq.x))) ;
    float lcw = 0.018 - (lq.y - 0.016) * 0.9;
    float cap = smoothstep(lcw + px, lcw, abs(lq.x)) * smoothstep(0.016, 0.017, lq.y) * smoothstep(0.03 + px, 0.03, lq.y);
    float fin = smoothstep(0.0025 + px, 0.0025, length(lq - vec2(0.0, 0.033)));
    float base = smoothstep(0.009 + px, 0.009, abs(lq.x)) * smoothstep(-0.026, -0.025, lq.y) * smoothstep(-0.019, -0.02, lq.y);
    col = mix(col, L * 2.4, glass);
    col = mix(col, pal(0.08) * 0.5 + L * 0.2, max(frame, base));
    col = mix(col, pal(0.08) * 0.5 + L * 0.06, max(cap, fin));
    float lsn = smoothstep(1.0 + px / 0.008, 1.0 - px / 0.008, length(vec2(lq.x / 0.02, (lq.y - 0.02) / 0.009))) * smoothstep(0.018 - px, 0.018 + px, lq.y);
    col = mix(col, snSnow(0.7) + L * 0.15, lsn);
  }
  col += L * (snAir(rd, T) * 0.085 * (1.0 + 0.4 * uAudio.x) + exp(-length(lq) * 45.0) * 0.18);   // its glow in the snowy air
  // the flakes, far to near: soft and round, each lit by the lamp as near as it is to it
  float gust = (noise(vec2(t * 0.08, 3.0)) - 0.5) * 2.0;
  for (int i = 0; i < 5; i++){
    float fi = float(i), z = 5.5 / pow(1.55, fi);   // 5.5 .. 1.0 (none right in front of us)
    float s = 0.12;
    vec2 w = vec2(p.x, p.y - SN_Y0) * z;
    vec2 g = (w + vec2(t * (0.06 + 0.1 * gust), t * 0.3 + uATime * 0.2)) / s;   // a light, slow fall
    float row = floor(g.y);
    g.x += 0.35 * sin(t * (0.5 + 0.4 * fract(row * 0.618034 + fi * 0.3)) + hash21(vec2(row, fi + 2.0)) * 6.28);   // each one sways as it falls
    vec2 id = floor(g), f = fract(g) - 0.5;
    float h = hash21(id + vec2(fi * 13.0, 0.0)), cut = mix(0.8, 0.93, fi / 4.0);
    if (h < cut - 0.01) continue;                    // (sparse: a few flakes, fewer still near)
    vec2 c = (vec2(hash21(id + vec2(31.0 + fi, 0.0)), hash21(id + vec2(0.0, 79.0 + fi))) - 0.5) * 0.5;
    float rS = (0.004 + 0.005 * fract(h * 7.1)) / z, coc = 0.005 * abs(1.0 / z - 1.0 / SN_LAMP.z);
    float R = max(rS + coc, px * 0.8), d = length(f - c) * s / z;
    float a = smoothstep(R, R * 0.35 - px, d) * min(1.0, pow(rS / R, 1.3) * 1.6 + 0.1) * smoothstep(cut, cut + 0.003, h);
    vec3 fq = vec3(w, z), tl = SN_LAMP - fq;
    float E = 1.0 / (dot(tl, tl) + 0.02) * snHood(fq);
    col += (M * 0.3 + night * 0.4 + L * E * 1.1) * a * exp(-z * 0.06);
  }
  // now and then a big crystal close by, turning slowly as it falls, flashing as a face turns to the light
  {
    float z = 1.6, s = 0.34;
    vec2 w = vec2(p.x, p.y - SN_Y0) * z;
    vec2 g = (w + vec2(t * (0.05 + 0.08 * gust), t * 0.22 + uATime * 0.15)) / s;
    float row = floor(g.y);
    g.x += 0.25 * sin(t * (0.4 + 0.3 * fract(row * 0.618034)) + row * 2.4);
    vec2 id = floor(g), f = fract(g) - 0.5;
    float h = hash21(id + vec2(57.0, 3.0));
    if (h > 0.9){
      vec2 c = (vec2(hash21(id + vec2(5.0, 41.0)), hash21(id + vec2(23.0, 2.0))) - 0.5) * 0.4;
      float Rs = (0.016 + 0.01 * fract(h * 13.7)) / z;
      float spin = t * (fract(dot(id, vec2(0.618034, 0.381966))) - 0.5) * 0.8 + h * 6.28;
      vec2 q = rot(spin) * ((f - c) * s / z);
      float m = snCrystal(q, Rs, px), glow = exp(-length(q) / Rs * 2.5) * 0.25;
      vec3 fq = vec3(w, z), tl = SN_LAMP - fq;
      float E = 1.0 / (dot(tl, tl) + 0.02) * snHood(fq);
      col += (M * 0.25 + night * 0.4 + L * E * 1.2) * (m * (0.65 + 0.35 * pow(0.5 + 0.5 * sin(spin * 6.0), 4.0)) + glow) * smoothstep(0.91, 0.915, h);
    }
  }
  // a painted look: the faint grain of brushwork, and a soft dark edge
  return col * (0.98 + 0.04 * noise(p * vec2(16.0, 22.0))) * (1.0 - 0.25 * smoothstep(0.5, 1.1, length(p * vec2(0.75, 1.15))));
}`,

// Fog in the valleys at sunrise. Ridge behind ridge, the near ones forested, the far ones fading into the sky's own colour, which
// is brighter towards the sun. The fog is thickest on the valley floor and thins with height, summed along each line of sight,
// so it pools in the valleys and the ridges rise out of it; its top billows and drifts. Where the trees on the near ridges
// break, the low sun's light streams through the haze towards us.
fog: `
const float FG_Y0 = 0.03, FG_CAM = 1.0;              // the horizon in the picture; our height above the valley floor
vec2 fgSun(){ return vec2(uAspect * 0.17, 0.1); }
vec3 fgSunCol(){ return pal(0.95) * 0.7 + vec3(0.35); }
float fgShape(float x, float fi){                    // a ridge's line: sharp crests and rough shoulders, 0..1
  float a = 1.0 - abs(noise(vec2(x * 0.35 + fi * 7.3, fi * 1.7)) * 2.0 - 1.0);
  float b = 1.0 - abs(noise(vec2(x * 0.95 + fi * 3.1, fi * 4.9)) * 2.0 - 1.0);
  return a * a * 0.6 + b * 0.3 + noise(vec2(x * 2.7, fi * 2.3)) * 0.1;
}
float fgZ(float fi){ return 1.5 * pow(1.7, fi); }    // how far off ridge i is (1.5 .. 21)
float fgStand(float x, float fi){ return smoothstep(0.3, 0.55, noise(vec2(x * 1.3, fi * 5.0))); }   // where the forest is
float fgGround(float px, float fi){                  // ridge i's line in the picture, its forest's canopy but no single trees
  float z = fgZ(fi), x = px * z;
  float ys = -0.21 + 0.06 * fi + (0.1 + 0.025 * fi) * fgShape(x * (1.4 / (1.0 + fi * 0.5)), fi);
  if (fi < 2.5) ys += fgStand(x, fi) * 0.018 / z;
  return ys;
}
// the firs standing up out of the canopy on a near ridge: how much of this pixel they cover, and how far inside one it is
float fgTrees(vec2 p, float fi, float px, out float din){
  float z = fgZ(fi), cw = 0.03, x = p.x * z, c0 = floor(x / cw), cov = 0.0;
  din = 0.0;
  for (int k = -1; k <= 1; k++){
    float id = c0 + float(k), hr = hash21(vec2(id, fi)), hx = hash21(vec2(id, fi + 9.0));
    float cx = (id + 0.5 + (hx - 0.5) * 0.7) * cw, st = fgStand(cx, fi);
    if (hr < 0.15 || st < 0.05) continue;
    float ht = cw * (1.4 + 2.2 * hr * hr) * st / z, sx = cx / z;
    float base = fgGround(sx, fi) - 0.006 / z;
    float v = (p.y - base) / ht;
    if (v < 0.0 || v > 1.0) continue;
    float tiers = 5.0 + floor(hx * 4.0), tr = fract(v * tiers + hr * 3.0);
    float hw = ht * 0.26 * pow(1.0 - v, 0.85) * (0.62 + 0.38 * pow(1.0 - tr, 0.7));   // boughs in tiers, widest at each tier's foot
    hw *= 0.85 + 0.3 * noise(vec2(p.y * z * 400.0, id * 3.0));                           // ragged with needles
    float dx = abs(p.x - sx), a = smoothstep(hw + px * 0.6, hw - px * 0.6, dx);
    if (a > cov){ cov = a; din = hw - dx; }
  }
  return cov;
}
float fgYs(float px, float fi){                      // ridge i's line, trees and all, roughly: what the sun's rays are blocked by
  float z = fgZ(fi), x = px * z;
  float ys = -0.21 + 0.06 * fi + (0.1 + 0.025 * fi) * fgShape(x * (1.4 / (1.0 + fi * 0.5)), fi);
  if (fi < 2.5){                                     // the near ridges are forested: firs along the crest, in clumps, with gaps
    float cw = 0.03, id = floor(x / cw), f = fract(x / cw) - 0.5;
    float hr = hash21(vec2(id, fi)), stand = smoothstep(0.3, 0.55, noise(vec2(x * 1.3, fi * 5.0)));
    float ht = cw * (1.3 + 1.6 * hr) * step(0.15, hr) * stand;
    float sp = max(0.0, 1.0 - abs(f - (hr - 0.5) * 0.4) * (2.2 + 1.2 * noise(vec2(x * 160.0, fi))));   // ragged with boughs
    ys += ht * pow(sp, 1.6) / z + stand * 0.006 / z * 3.0;
  }
  return ys;
}
vec3 fgSky(vec2 p){                                  // the sky, and the colour of the haze looking that way
  vec2 sv = p - fgSun(); float sd = length(sv * vec2(1.0, 1.4));
  vec3 col = mix(pal(0.62), pal(0.25), smoothstep(-0.1, 0.5, p.y));
  return col + fgSunCol() * (exp(-sd * 5.0) * 0.45 + exp(-sd * 18.0) * 0.6);   // the glow round the sun, as haze scatters it forward
}
// the valley fog between za and zb along this line of sight: thick on the floor, thinning with height, its top billowing.
// (It's looked up where the line of sight comes down to the fog, so its billows lie flat and recede, not hang in columns.)
float fgFog(vec2 p, float za, float zb, float t){
  float k = p.y - FG_Y0, H = 0.2;
  // High above the horizon, valley fog attenuation is negligible: skip fbm3 completely.
  if (k > 0.002 && (-k * za / H) < -6.5) return 0.0;
  float zs = k < -1e-3 ? clamp((0.15 - FG_CAM) / k, za, zb) : za;
  float n = fbm3(vec2(p.x * zs * 0.3 - t * 6.0, zs * 0.6 + t * 2.0));
  float floorH = 0.12 + 0.6 * (n - 0.5) + 0.1 * uAudio.x;
  float base = exp(-(FG_CAM - floorH) / H) * (0.5 + n);
  float tau = abs(k) < 1e-4 ? base * (zb - za) : base * H / k * (exp(min(-k * za / H, 60.0)) - exp(min(-k * zb / H, 60.0)));
  return 1.0 - exp(-tau * 2.2);
}
vec3 scene(vec2 uv, vec2 p){
  float t = uTime * 0.01, px = uView.w / uRes.y, refPx = uView.w / 1080.0;
  vec2 sun = fgSun(), sv = p - sun;
  vec3 sky = fgSky(p), sunCol = fgSunCol();
  vec3 fogc = pal(0.75) * 0.5 + vec3(0.32) + sunCol * exp(-length(sv) * 3.0) * 0.5;   // the fog, lit by the sun, brightest towards it
  vec3 col = sky + sunCol * smoothstep(0.03 + px, 0.03, length(sv)) * 1.2;   // the sun, low and soft
  // far to near: the fog in front of each ridge laid over it, then the next ridge over that, and last the fog this side of
  // the nearest ridge. (Everything looked up once, in the loop: the compiler copies a function into every place it's
  // called, and the copies took seconds to build.)
  float zb = 60.0, fogA = 0.0;
  for (int i = 5; i >= -1; i--){
    float fi = float(i), z = i < 0 ? 0.0 : fgZ(fi);
    fogA = fgFog(p, z, zb, t);
    if (fogA > 0.0005) col = mix(col, fogc, fogA);
    if (i < 0) break;
    zb = z;
    // quick vertical bound: above the tallest possible crest + canopy + trees, this ridge cannot cover p.y
    float yMax = -0.21 + 0.06 * fi + (0.1 + 0.025 * fi) + (fi < 2.5 ? 0.13 / z : 0.0) + px * 2.0;
    if (p.y > yMax) continue;
    // its line here; its slope over a pixel either side (skipped when well below crest); and wide slope for face light
    float ys = fgGround(p.x, fi), dd = ys - p.y, sw = 0.0;
    if (p.y <= ys + 0.04){
      if (dd < 0.015){
        float sl = (fgGround(p.x + px, fi) - fgGround(p.x - px, fi)) / (2.0 * px);
        dd = dd / sqrt(1.0 + sl * sl);
      }
      if (dd >= -px * 0.6){
        float e = px + max(dd, 0.0) * 0.6;
        sw = (fgGround(p.x + e, fi) - fgGround(p.x - e, fi)) / (2.0 * e);
      }
    }
    float cov = smoothstep(-px * 0.6, px * 0.6, dd), din = dd;
    // Trees only rise above the canopy: when the pixel is already fully inside the ridge body (cov >= 1), skip fgTrees!
    if (fi < 2.5 && cov < 1.0){
      float tdin, tc = fgTrees(p, fi, px, tdin);
      if (tc > cov){ cov = tc; din = tdin; }
    }
    if (cov <= 0.0) continue;
    float near = 1.0 - fi / 5.0, x = p.x * z;
    float face = exp(-max(dd, 0.0) * 9.0);           // the slope's light near the crest, spreading and fading down the face
    vec3 rc = mix(pal(0.3), pal(0.1) * 0.7, near) * (0.85 + clamp(-sw * 0.5, -0.25, 0.3) * face);
    rc *= 0.9 + 0.2 * noise(vec2(x * 2.0, p.y * z * 5.0));   // gullies and spurs down the face
    if (fi < 2.5) rc *= 0.8 + 0.25 * noise(vec2(x * 45.0, p.y * z * 45.0)) * smoothstep(refPx * 3.0, refPx * 8.0, max(dd, 0.0)) + 0.1 * smoothstep(refPx * 8.0, refPx * 3.0, max(dd, 0.0));
    rc += sunCol * exp(-max(din, 0.0) / refPx * 0.35) * exp(-length(sv) * 2.5) * 0.35 * (1.0 - near * 0.3);   // backlit: the sun catching every edge
    rc = mix(rc, sky, 1.0 - exp(-z * 0.075));        // far off, the air's own colour
    col = mix(col, rc, cov);
  }
  // shafts of sunlight through the trees on the near ridges, out through the haze towards us
  float svLen = length(sv);
  if (svLen < 1.2){
    float lit = 0.0, j0 = hash21(p * 517.0 + fract(uTime));
    for (int j = 0; j < 6; j++){
      vec2 q = mix(p, sun, (float(j) + j0) / 6.0);
      float open = 1.0;
      for (int i = 0; i < 3; i++){
        float fi = float(i), zi = fgZ(fi);
        float yMaxI = -0.21 + 0.06 * fi + (0.1 + 0.025 * fi) + 0.13 / zi;
        if (q.y <= yMaxI && q.y < fgYs(q.x, fi)){ open = 0.0; break; }
      }
      lit += open;
    }
    float rays = lit / 6.0;
    col += sunCol * rays * exp(-svLen * 2.2) * 0.35 * (0.5 + 0.7 * fogA) * (1.0 + 0.6 * uAudio.y);
  }
  return col + pal(0.85) * beatRings(p, sun, 0.5) * 0.12;
}`,

// Wallpaper Maker: user-uploaded image (uWpTex) with stackable real-time GPU effects (raindrops, particles, ripples,
// sunbeams, aurora veil, bloom, blur, RGB split, CRT, VHS glitch, pixelate, palette tint, color grading, vignette, grain).
// When no image is set (or during thumbnail baking where uWp6.x == 0), draws a layered palette-affine studio backdrop.
wallpaper: `
uniform sampler2D uWpTex;
uniform vec4 uWp0;      // (imgOn, imgAspect, fitMode: 0=cover 1=contain 2=stretch, zoom)
uniform vec4 uWp1;      // (panX, panY, drift, rain)
uniform vec4 uWp2;      // (particleMode: 0=off 1=dust 2=snow 3=embers 4=stars, particleAmt, ripple, rays)
uniform vec4 uWp3;      // (aurora, bloom, blur, chroma)
uniform vec4 uWp4;      // (crt, glitch, pixel, vignette)
uniform vec4 uWp5;      // (grain, tint, sat, contrast)
uniform vec4 uWp6;      // (exposure, temp, hue, 0)
uniform vec2 uWpMouse;  // (-1..1 normalized pointer for subtle parallax when drift > 0)

vec2 wpHash22(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Default studio backdrop: strictly affine in uC0..uC3 so scripts/scene-pics.js bakes cleanly in every palette
vec3 wpBackdrop(vec2 uv, vec2 p, float t){
  float grad = clamp(uv.y * 0.82 + uv.x * 0.18 + 0.04 * sin(t * 0.12), 0.0, 1.0);
  vec3 col = mix(pal(0.08), pal(0.46), grad);
  // Soft glowing studio sun / moon orb with atmospheric rings
  vec2 c = vec2(0.16 * sin(t * 0.07), 0.11 + 0.02 * cos(t * 0.1));
  float d = length(p - c);
  col += pal(0.74) * exp(-d * 2.5) * 0.34;
  col += pal(0.95) * exp(-d * 7.5) * 0.42;
  col += pal(0.98) * smoothstep(0.105, 0.095, d) * 0.62;
  // Subtle concentric framing arcs
  float ring1 = exp(-pow(abs(d - 0.24) * 58.0, 2.0)) * 0.14;
  float ring2 = exp(-pow(abs(d - 0.39) * 44.0, 2.0)) * 0.08;
  col += pal(0.86) * (ring1 + ring2);
  // Soft twilight stars in the upper sky
  col += pal(0.96) * stars(p + vec2(t * 0.002, 0.0), 17.0) * smoothstep(0.0, 0.45, uv.y) * 0.55;
  // Three sweeping layered horizon waves with delicate rim light
  float w1 = -0.10 + 0.055 * sin(p.x * 2.6 + t * 0.09) + 0.025 * cos(p.x * 5.3 - t * 0.06);
  float w2 = -0.21 + 0.048 * sin(p.x * 3.4 - t * 0.11 + 1.4) + 0.02 * sin(p.x * 6.8);
  float w3 = -0.32 + 0.036 * sin(p.x * 2.2 + t * 0.07 + 2.8) + 0.015 * cos(p.x * 4.9);
  float px = max(uView.w / max(uRes.y, 1.0), 0.0001);
  float m1 = smoothstep(px * 2.0, -px * 2.0, p.y - w1);
  float m2 = smoothstep(px * 2.0, -px * 2.0, p.y - w2);
  float m3 = smoothstep(px * 2.0, -px * 2.0, p.y - w3);
  vec3 l1 = pal(0.32) * (0.68 + 0.32 * smoothstep(-0.35, 0.05, p.y));
  vec3 l2 = pal(0.18) * (0.72 + 0.28 * smoothstep(-0.45, -0.1, p.y));
  vec3 l3 = pal(0.06) * 0.85;
  col = mix(col, l1, m1) + pal(0.82) * exp(-abs(p.y - w1) * 42.0) * 0.16;
  col = mix(col, l2, m2) + pal(0.75) * exp(-abs(p.y - w2) * 48.0) * 0.13;
  col = mix(col, l3, m3) + pal(0.66) * exp(-abs(p.y - w3) * 52.0) * 0.10;
  return col;
}

// Precomputed per-frame UV transform (hoisted once per pixel instead of recomputing sin/cos on all 19 taps)
vec4 wpTransform(float fit, float t){
  float imgAsp = max(uWp0.y, 0.05);
  float zoom = max(uWp0.w, 0.2);
  float drift = uWp1.z;
  float r = uAspect / imgAsp;
  vec2 scale = vec2(1.0);
  if (fit < 0.5) scale = r > 1.0 ? vec2(1.0, 1.0 / r) : vec2(r, 1.0);        // cover
  else if (fit < 1.5) scale = r > 1.0 ? vec2(r, 1.0) : vec2(1.0, 1.0 / r);   // contain
  float dZoom = 1.0 + drift * (0.065 + 0.045 * sin(t * 0.15)) + uAudio.x * 0.022;
  vec2 dPan = vec2(sin(t * 0.11), cos(t * 0.085)) * 0.028 * drift + uWpMouse * 0.022 * drift;
  return vec4(scale / (zoom * dZoom), vec2(0.5) - uWp1.xy - dPan);
}

// Fast image-only fetch (no wpBackdrop inlining across 19 blur/bloom taps -> fast compile & low register pressure)
vec3 wpFetchTex(vec2 uv, float extraBlur, vec4 xform, vec4 bgXform){
  vec2 iuv = (uv - 0.5) * xform.xy + xform.zw;
  if (iuv.x < 0.0 || iuv.x > 1.0 || iuv.y < 0.0 || iuv.y > 1.0){
    vec2 buv = clamp((uv - 0.5) * bgXform.xy + bgXform.zw, 0.002, 0.998);
    if (extraBlur > 0.001) return texture2D(uWpTex, buv).rgb * 0.42;
    vec2 r = vec2(0.022 / max(uWp0.y, 0.2), 0.022);
    vec3 bg = texture2D(uWpTex, clamp(buv + vec2(r.x, r.y), 0.002, 0.998)).rgb
            + texture2D(uWpTex, clamp(buv + vec2(-r.x, r.y), 0.002, 0.998)).rgb
            + texture2D(uWpTex, clamp(buv + vec2(r.x, -r.y), 0.002, 0.998)).rgb
            + texture2D(uWpTex, clamp(buv + vec2(-r.x, -r.y), 0.002, 0.998)).rgb;
    return bg * 0.105;
  }
  return texture2D(uWpTex, clamp(iuv, 0.001, 0.999)).rgb;
}

// Sample image (or backdrop) at screen uv — single wpBackdrop call site keeps compile time fast
vec3 wpFetchRaw(vec2 uv, float t, float extraBlur, vec4 xform, vec4 bgXform){
  vec4 tex = vec4(0.0);
  bool needBg = uWp0.x < 0.5;
  if (!needBg){
    vec2 iuv = (uv - 0.5) * xform.xy + xform.zw;
    if (iuv.x < 0.0 || iuv.x > 1.0 || iuv.y < 0.0 || iuv.y > 1.0){
      return wpFetchTex(uv, extraBlur, xform, bgXform);
    }
    tex = texture2D(uWpTex, clamp(iuv, 0.001, 0.999));
    needBg = tex.a < 0.999;
  }
  if (needBg){
    vec3 bg = wpBackdrop(uv, (uv - 0.5) * vec2(uAspect, 1.0), t);
    return uWp0.x < 0.5 ? bg : mix(bg, tex.rgb, tex.a);
  }
  return tex.rgb;
}

vec3 wpSample(vec2 uv, float t, float blurAmt, float chromaAmt, vec4 xform, vec4 bgXform){
  float cAmt = chromaAmt * (0.026 + 0.014 * uBeat * uReact);
  vec2 dir = (uv - 0.5) * cAmt;
  vec3 center = wpFetchRaw(uv, t, blurAmt < 0.004 ? 0.0 : blurAmt, xform, bgXform);
  if (uWp0.x < 0.5) return center;
  if (blurAmt < 0.004){
    if (cAmt < 0.0002) return center;
    float r = wpFetchTex(uv + dir, 1.0, xform, bgXform).r;
    float b = wpFetchTex(uv - dir, 1.0, xform, bgXform).b;
    return vec3(r, center.g, b);
  }
  // 8-tap dual-ring golden-angle bokeh blur via incremental rotation matrix (zero trig, compact loop)
  vec2 sc = vec2(blurAmt * 0.036 / max(uAspect, 0.2), blurAmt * 0.036);
  vec3 acc = center * 1.4;
  float wSum = 1.4;
  mat2 stepRot = mat2(-0.73736888, 0.67549029, -0.67549029, -0.73736888);
  vec2 tap = vec2(1.0, 0.0);
  for (int i = 0; i < 8; i++){
    float rad = i < 3 ? 0.52 : 1.0;
    float w = i < 3 ? 1.0 : 0.75;
    acc += wpFetchTex(uv + tap * (rad * sc), blurAmt, xform, bgXform) * w;
    wSum += w;
    tap = stepRot * tap;
  }
  vec3 col = acc / wSum;
  if (cAmt >= 0.0002){
    float cr = wpFetchTex(uv + dir, 1.0, xform, bgXform).r;
    float cb = wpFetchTex(uv - dir, 1.0, xform, bgXform).b;
    col.r = mix(col.r, cr, 0.72);
    col.b = mix(col.b, cb, 0.72);
  }
  return col;
}

// Raindrops sliding down glass: returns (refrX, refrY, trailClear)
vec3 wpRainLayer(vec2 uv, float t, float scale){
  vec2 asp = vec2(2.0 * uAspect, 1.0);
  vec2 st = uv * scale * asp;
  st.y += t * 0.22;
  vec2 id = floor(st), gv = fract(st) - 0.5;
  float n = hash21(id);
  float tt = t * (0.45 + 0.35 * n) + n * 6.28318;
  float w = uv.y * 10.0;
  float x = (n - 0.5) * 0.72 + (0.4 - abs((n - 0.5) * 0.72)) * sin(3.0 * w) * pow(sin(w), 6.0) * 0.35;
  float y = -sin(tt + sin(tt + sin(tt) * 0.5)) * 0.42;
  y -= (gv.x - x) * (gv.x - x);
  vec2 dropPos = (gv - vec2(x, y)) / vec2(2.0, 1.0);
  float drop = smoothstep(0.085, 0.032, length(dropPos));
  vec2 trailPos = (gv - vec2(x, t * 0.22)) / vec2(2.0, 1.0);
  trailPos.y = (fract(trailPos.y * 8.0) - 0.5) / 8.0;
  float trail = smoothstep(0.042, 0.014, length(trailPos));
  float fogTrail = smoothstep(-0.05, 0.05, dropPos.y);
  fogTrail *= smoothstep(0.5, y, gv.y);
  trail *= fogTrail;
  fogTrail *= smoothstep(0.075, 0.03, abs(dropPos.x));
  vec2 offs = drop * dropPos + trail * trailPos * 0.6;
  return vec3(offs, clamp(fogTrail * 0.75 + drop, 0.0, 1.0));
}

// Static condensation micro-droplets on glass
vec2 wpMicroDrops(vec2 uv, float t){
  vec2 st = uv * vec2(22.0 * uAspect, 22.0);
  vec2 id = floor(st), gv = fract(st) - 0.5;
  vec2 h = wpHash22(id);
  float life = fract(t * 0.04 + h.x);
  float fade = smoothstep(0.0, 0.15, life) * smoothstep(1.0, 0.8, life);
  vec2 p = gv - (h - 0.5) * 0.65;
  float r = 0.08 + 0.14 * h.y;
  float d = smoothstep(r, r * 0.35, length(p)) * fade * step(0.35, h.y);
  return p * d;
}

// Hue rotation around the (1, 1, 1) luminance axis
vec3 wpHueShift(vec3 col, float angle){
  float c = cos(angle), s = sin(angle);
  vec3 k = vec3(0.57735027);
  return col * c + cross(k, col) * s + k * dot(k, col) * (1.0 - c);
}

// Multi-layer animated particles: 1=dust, 2=snow, 3=embers, 4=stars
vec3 wpParticles(vec2 p, float t, float mode, float amt){
  vec3 outCol = vec3(0.0);
  if (mode < 0.5 || amt < 0.005) return outCol;
  if (mode < 1.5){
    // Dust motes: warm luminous bokeh drifting gently
    for (int L = 0; L < 3; L++){
      float fl = float(L), sc = 5.5 + fl * 4.5;
      vec2 q = p * sc + vec2(t * (0.14 + fl * 0.05) + sin(t * 0.25 + fl) * 0.5, -t * (0.08 + fl * 0.03));
      vec2 id = floor(q), gv = fract(q) - 0.5;
      vec2 h = wpHash22(id + fl * 31.7);
      if (h.x > 1.0 - amt * 0.58){
        vec2 pos = (h - 0.5) * 0.55 + vec2(sin(t * 0.7 + h.y * 19.0), cos(t * 0.6 + h.x * 17.0)) * 0.16;
        float rad = (0.045 + 0.085 * h.y) * (1.25 - fl * 0.22);
        float d = length(gv - pos);
        float tw = 0.55 + 0.45 * sin(t * (1.2 + h.y * 2.0) + h.x * 40.0);
        float glow = smoothstep(rad, rad * 0.12, d) * 0.7 + exp(-d / max(rad, 0.01) * 2.4) * 0.35;
        vec3 pc = mix(vec3(1.0, 0.94, 0.8), pal(0.82), 0.38);
        outCol += pc * glow * tw * (0.45 - fl * 0.09);
      }
    }
  } else if (mode < 2.5){
    // Snowfall: layered flakes with wind drift & depth-of-field softness
    for (int L = 0; L < 3; L++){
      float fl = float(L), sc = 6.5 + fl * 5.0;
      float fall = t * (0.55 + (2.0 - fl) * 0.22);
      float sway = sin(t * 0.45 + p.y * 2.2 + fl * 2.1) * 0.35;
      vec2 q = p * sc + vec2(sway + t * 0.12, fall);
      vec2 id = floor(q), gv = fract(q) - 0.5;
      vec2 h = wpHash22(id + fl * 47.3);
      if (h.x > 1.0 - amt * 0.65){
        vec2 pos = (h - 0.5) * 0.55 + vec2(sin(t * 1.4 + h.y * 23.0) * 0.12, 0.0);
        float rad = (0.04 + 0.065 * h.y) * (1.2 - fl * 0.18);
        float d = length(gv - pos);
        float flake = smoothstep(rad, rad * (0.2 + fl * 0.2), d);
        outCol += vec3(0.92, 0.96, 1.0) * flake * (0.78 - fl * 0.16);
      }
    }
  } else if (mode < 3.5){
    // Embers: fiery glowing sparks rising with turbulent swirl
    for (int L = 0; L < 3; L++){
      float fl = float(L), sc = 6.0 + fl * 4.5;
      float rise = -t * (0.65 + fl * 0.25);
      float swirl = sin(t * 0.9 + p.y * 4.5 + fl * 1.7) * 0.4;
      vec2 q = p * sc + vec2(swirl, rise);
      vec2 id = floor(q), gv = fract(q) - 0.5;
      vec2 h = wpHash22(id + fl * 63.1);
      if (h.x > 1.0 - amt * 0.58){
        vec2 pos = (h - 0.5) * 0.5 + vec2(sin(t * 2.4 + h.y * 31.0) * 0.15, 0.0);
        float d = length((gv - pos) * vec2(1.3, 0.85));
        float flick = 0.55 + 0.45 * sin(t * (5.0 + h.y * 7.0) + h.x * 50.0);
        float spark = smoothstep(0.075, 0.01, d) + exp(-d * 24.0) * 0.65;
        vec3 ec = mix(vec3(1.0, 0.34, 0.06), vec3(1.0, 0.88, 0.42), h.y);
        float heightFade = smoothstep(0.65, -0.35, p.y);
        outCol += ec * spark * flick * (0.55 + 0.65 * heightFade) * (0.85 - fl * 0.18);
      }
    }
  } else {
    // Twinkling stars + occasional gliding shooting star
    for (int L = 0; L < 2; L++){
      float fl = float(L), sc = 11.0 + fl * 12.0;
      vec2 q = p * sc + vec2(t * 0.015 * (1.0 + fl), 0.0);
      vec2 id = floor(q), gv = fract(q) - 0.5;
      vec2 h = wpHash22(id + fl * 89.2);
      if (h.x > 1.0 - amt * 0.55){
        vec2 dp = gv - (h - 0.5) * 0.65;
        float d = length(dp);
        float tw = 0.45 + 0.55 * sin(t * (1.5 + h.y * 3.5) + h.x * 60.0);
        float core = exp(-d * (38.0 + fl * 18.0));
        float crossF = exp(-abs(dp.x) * 65.0) * exp(-abs(dp.y) * 9.0) + exp(-abs(dp.y) * 65.0) * exp(-abs(dp.x) * 9.0);
        vec3 scCol = mix(vec3(0.86, 0.92, 1.0), pal(0.92), 0.35);
        outCol += scCol * (core + crossF * 0.28 * step(0.65, h.y)) * tw * (0.95 - fl * 0.25);
      }
    }
    // Shooting star every ~7s
    float ep = floor(t / 7.0), ef = fract(t / 7.0);
    if (ef < 0.22){
      vec2 sh = wpHash22(vec2(ep, 13.7));
      vec2 s0 = vec2((sh.x - 0.5) * uAspect * 0.8, 0.15 + sh.y * 0.3);
      vec2 dir = normalize(vec2(0.75, -0.45));
      float prog = ef / 0.22;
      vec2 head = s0 + dir * prog * 0.75;
      vec2 tail = head - dir * 0.14;
      float sd = sdSeg(p, tail, head);
      float along = clamp(dot(p - tail, dir) / 0.14, 0.0, 1.0);
      float env = sin(prog * 3.14159);
      outCol += vec3(1.0, 0.96, 0.9) * exp(-sd * 220.0) * along * env * amt * 1.4;
    }
  }
  return outCol * (1.0 + 0.3 * uAudio.z);
}

vec3 scene(vec2 uv, vec2 p){
  float t = uTime;
  // During scripts/scene-pics.js baking (uWp6.x unset == 0), return the strictly palette-affine studio backdrop
  if (uWp6.x < 0.001) return wpBackdrop(uv, p, t);

  float rain = uWp1.w;
  float pMode = uWp2.x, pAmt = uWp2.y, ripple = uWp2.z, rays = uWp2.w;
  float auroraAmt = uWp3.x, bloom = uWp3.y, blurAmt = uWp3.z, chroma = uWp3.w;
  float crt = uWp4.x, glitch = uWp4.y, pixel = uWp4.z, vig = uWp4.w;
  float grain = uWp5.x, tint = uWp5.y, sat = uWp5.z, contrast = uWp5.w;
  float exposure = uWp6.x, temp = uWp6.y, hue = uWp6.z;

  vec2 suv = uv;
  float crtMask = 1.0;

  // 1. CRT barrel curvature
  if (crt > 0.005){
    vec2 cc = suv * 2.0 - 1.0;
    vec2 off = cc.yx / (5.2 - 1.8 * crt);
    cc += cc * off * off * crt * 1.35;
    suv = cc * 0.5 + 0.5;
    vec2 edge = smoothstep(0.0, 0.025, suv) * smoothstep(1.0, 0.975, suv);
    crtMask = edge.x * edge.y;
  }

  // 2. Water ripple / liquid shimmer (+ subtle music beat rings)
  if (ripple > 0.005){
    float wt = t * 1.15;
    vec2 flow = vec2(
      sin(suv.y * 20.0 + wt * 2.1 + fbm3(suv * 4.5 + wt * 0.22) * 4.2),
      cos(suv.x * 17.0 - wt * 1.7 + fbm3(suv * 4.5 - wt * 0.18) * 4.2)
    );
    float bRing = beatRings(p, vec2(0.0), 0.42);
    vec2 bPush = normalize(p + 1e-4) * bRing * 0.012;
    suv += (flow * 0.012 * (1.0 + 0.45 * uAudio.x) + bPush) * ripple;
  }

  // 3. VHS / digital glitch slices
  float glitchChroma = 0.0;
  if (glitch > 0.005){
    float gt = floor(t * 14.0);
    float burst = step(0.68 - 0.42 * glitch, hash21(vec2(gt, 9.1)));
    float row = floor(suv.y * mix(16.0, 44.0, hash21(vec2(gt, 2.3))));
    float rowHit = step(0.76 - 0.35 * glitch, hash21(vec2(row, gt)));
    float shift = (hash21(vec2(row, gt + 5.7)) - 0.5) * 0.12 * glitch * burst * rowHit;
    // Rolling VHS tracking distortion bar
    float trackY = fract(t * 0.14);
    float trackBand = exp(-pow((suv.y - trackY) * 26.0, 2.0));
    shift += sin(suv.y * 120.0 + t * 25.0) * 0.014 * trackBand * glitch;
    suv.x += shift;
    glitchChroma = glitch * (0.28 + 0.85 * burst * rowHit + 0.5 * trackBand);
  }

  // 4. Raindrops on glass refraction & condensation clearing
  float rainTrail = 0.0;
  vec2 rainOff = vec2(0.0);
  if (rain > 0.005){
    vec3 r1 = wpRainLayer(suv, t * 0.85, 2.8);
    vec3 r2 = wpRainLayer(suv + vec2(0.37, 0.19), t * 0.65, 4.8);
    vec2 micro = wpMicroDrops(suv, t) * 0.05;
    rainOff = (r1.xy * 0.72 + r2.xy * 0.45 + micro) * rain;
    rainTrail = clamp((r1.z + r2.z * 0.75) * rain, 0.0, 1.0);
    suv -= rainOff;
  }

  // 5. Pixelation / mosaic
  if (pixel > 0.005){
    float cols = mix(240.0, 28.0, pow(pixel, 0.6));
    vec2 grid = vec2(cols, max(12.0, cols / max(uAspect, 0.2)));
    suv = (floor(suv * grid) + 0.5) / grid;
  }

  // 6. Effective blur (user blur + foggy glass condensation where rain hasn't cleared a trail)
  vec4 wpXform = wpTransform(uWp0.z, t);
  vec4 wpBgXform = uWp0.z < 0.5 ? wpXform : wpTransform(0.0, t);
  float effBlur = clamp(blurAmt + rain * 0.24 * (1.0 - rainTrail), 0.0, 1.0);
  float effChroma = clamp(chroma + glitchChroma, 0.0, 1.5);
  vec3 col = wpSample(suv, t, effBlur, effChroma, wpXform, wpBgXform);

  // Subtle wet specular glint on raindrops
  if (rain > 0.005){
    float glint = clamp(length(rainOff) * 32.0, 0.0, 1.0);
    col += mix(vec3(0.82, 0.92, 1.0), pal(0.92), 0.35) * glint * 0.24 * rain;
  }

  // 7. Bloom / dreamy highlight glow (8 alternating inner/outer taps via incremental rotation matrix, zero trig)
  if (bloom > 0.005){
    if (uWp0.x < 0.5){
      col += max(col - 0.42, 0.0) * bloom * (0.95 + 0.35 * uAudio.y + 0.2 * uBeat * uReact);
    } else {
      vec3 bAcc = vec3(0.0);
      vec2 bSc = vec2((0.018 + 0.014 * bloom) / max(uAspect, 0.2), 0.018 + 0.014 * bloom);
      mat2 rot45 = mat2(0.70710678, -0.70710678, 0.70710678, 0.70710678);
      vec2 tap = vec2(0.924909, 0.380188);
      for (int i = 0; i < 8; i++){
        float odd = mod(float(i), 2.0);
        float rMul = odd < 0.5 ? 1.0 : 2.1;
        vec3 s = wpFetchTex(suv + tap * (bSc * rMul), 1.0, wpXform, wpBgXform);
        bAcc += max(s - 0.46, 0.0) * (odd < 0.5 ? 1.3 : 0.7);
        tap = rot45 * tap;
      }
      col += (bAcc * 0.125) * bloom * (1.35 + 0.45 * uAudio.y + 0.25 * uBeat * uReact);
    }
  }

  // 8. Volumetric sunbeams / light rays
  if (rays > 0.005){
    vec2 src = vec2(-uAspect * 0.42, 0.58);
    vec2 rel = p - src;
    float ang = atan(rel.y, rel.x);
    float dist = length(rel);
    float beam = fbm3(vec2(ang * 7.5 + t * 0.08, dist * 1.4 - t * 0.06));
    float beam2 = noise(vec2(ang * 14.0 - t * 0.05, 2.3)) * 0.65 + noise(vec2(ang * 28.0 - t * 0.1, 6.7)) * 0.35;
    float shafts = pow(clamp(beam * 0.7 + beam2 * 0.45, 0.0, 1.0), 2.1);
    float falloff = exp(-dist * 1.15) * smoothstep(-0.55, 0.35, p.y);
    vec3 rayCol = mix(vec3(1.0, 0.93, 0.78), pal(0.9), 0.45);
    col += rayCol * shafts * falloff * rays * (0.85 + 0.35 * uAudio.y);
  }

  // 9. Flowing palette aurora veil
  if (auroraAmt > 0.005){
    vec2 ap = p * vec2(0.85, 1.25);
    float n1 = fbm3(vec2(ap.x * 1.6 + t * 0.07, ap.y * 0.9 - t * 0.04));
    float band1 = exp(-pow((ap.y - 0.12 - (n1 - 0.5) * 0.55) * 4.2, 2.0));
    float n2 = fbm3(vec2(ap.x * 2.3 - t * 0.05 + 4.1, ap.y * 1.2 + t * 0.06));
    float band2 = exp(-pow((ap.y + 0.05 - (n2 - 0.5) * 0.5) * 3.6, 2.0));
    float curtains = 0.55 + 0.45 * sin(ap.x * 9.0 + n1 * 6.0 + t * 0.35);
    vec3 aur = (uC2 * band1 * curtains + uC3 * band2 * (0.7 + 0.3 * n2)) * (0.65 + 0.35 * uAudio.y);
    col = 1.0 - (1.0 - clamp(col, 0.0, 1.0)) * (1.0 - clamp(aur * auroraAmt * 0.75, 0.0, 0.95));
  }

  // 10. Animated particles (dust / snow / embers / stars)
  col += wpParticles(p, t, pMode, pAmt);

  // 11. Color grading (Palette tint, Exposure, Contrast, Saturation, Temperature, Hue)
  if (tint > 0.005){
    float lum = dot(clamp(col, 0.0, 1.5), vec3(0.299, 0.587, 0.114));
    vec3 graded = pal(clamp(lum * 1.05, 0.0, 1.0)) * (0.85 + 0.35 * lum);
    col = mix(col, graded, tint * 0.88);
  }
  col *= exposure;
  col = (col - 0.5) * contrast + 0.5;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, sat);
  if (abs(temp) > 0.005){
    col *= vec3(1.0 + temp * 0.18, 1.0 + temp * 0.03, 1.0 - temp * 0.18);
  }
  if (abs(hue) > 0.002){
    col = wpHueShift(col, hue * 6.2831853);
  }
  col = max(col, 0.0);

  // 12. CRT scanlines & phosphor mask
  if (crt > 0.005){
    float scan = 0.5 + 0.5 * sin(suv.y * 1080.0 * 1.5);
    float grille = 0.5 + 0.5 * sin(suv.x * uAspect * 540.0 * 3.14159);
    col *= 1.0 - crt * (0.28 * scan + 0.08 * grille);
    col *= 1.0 + crt * 0.14;
    col *= crtMask;
  }

  // 13. Film grain
  if (grain > 0.005){
    float gn = hash21(floor(uv * vec2(uAspect, 1.0) * 1080.0) + fract(t * 37.0) * 193.0) - 0.5;
    col += gn * grain * 0.18;
  }

  // 14. Vignette
  if (vig > 0.005){
    vec2 vp = (uv - 0.5) * vec2(1.15, 1.0);
    float v = smoothstep(0.92, 0.24, length(vp));
    col *= mix(1.0, 0.22 + 0.78 * v, vig);
  }

  return max(col, 0.0);
}`,
};
// Roulette's and Hold'em's rooms are the Blackjack table's: the same lamp over a different table (renderer/roulette.js, renderer/poker.js)
SCENE_SRC.roulette = SCENE_SRC.poker = SCENE_SRC.sketch = SCENE_SRC.pachinko = SCENE_SRC.crane = SCENE_SRC.slots = SCENE_SRC.blackjack;
SCENE_SRC.pusher = SCENE_SRC.stacker = SCENE_SRC.scratch = SCENE_SRC.derby = SCENE_SRC.mines = SCENE_SRC.blackjack;       // (1.14.0's games, under the same lamp)       // (Sketch & Guess too: its drawing board under the same lamp)
// Pulse: calm obsidian black -> system-palette horizon grid & soft drifting bokeh (Tetris Effect-inspired)
SCENE_SRC.pulse = `
vec3 scene(vec2 uv, vec2 p){
  vec2 c = p;
  c.x /= pow(max(1.0, uAspect / 1.78), 0.7);
  float t = uTime * 0.28 + uATime * 0.22;

  // Calm near-black base with a whisper of Drift's active system palette
  vec3 sysMain = pal(0.62);
  vec3 sysHi   = pal(0.9);
  vec3 col = mix(vec3(0.008, 0.009, 0.014), pal(0.08) * 0.14, 0.35);

  // Whisper-soft scrolling perspective grid floor (subtle & unobtrusive)
  if (c.y < -0.02) {
    float depth = 0.24 / max(-c.y, 0.03);
    vec2 gp = vec2(c.x * depth * 1.15, depth * 1.25 - t * 1.1);
    vec2 gFrac = abs(fract(gp - 0.5) - 0.5);
    float lineX = smoothstep(0.028, 0.005, gFrac.x);
    float lineZ = smoothstep(0.034, 0.006, gFrac.y);
    float grid = max(lineX, lineZ);
    float fog = exp(-depth * 0.32) * smoothstep(0.02, 0.16, -c.y);
    col += mix(sysMain, sysHi, 0.25) * grid * fog * (0.18 + 0.22 * uAudio.x);
  }

  // Soft horizon glow in the system color
  float hBand = exp(-abs(c.y) * 9.5);
  col += sysMain * hBand * (0.09 + 0.16 * uAudio.x);

  // Gentle floating bokeh motes in the peripheral field
  vec2 sp = c * rot(t * 0.025);
  float flank = smoothstep(0.12, 0.72, abs(c.x));
  col += sysHi * stars(sp * 1.4 + vec2(0.0, -t * 0.05), 16.0) * 0.32 * (0.4 + 0.6 * flank);

  // Subtle audio-reactive beat ring expanding softly from center
  float bp = beatRings(c, vec2(0.0), 0.38);
  col += mix(sysMain, sysHi, 0.5) * bp * 0.18;

  return max(col, 0.0);
}`;

// Use the same minimum accent brightness as the UI, including for custom palettes.
window.driftAccentRGB = c => {
  const peak = Math.max(0.001, ...c);
  return peak < 0.6 ? c.map(v => v * 0.6 / peak) : c;
};
const nostalgiaIds = new Set(SCENES.filter(s => s.group === 'retro').map(s => s.id));
window.sceneColors = (id, colors) => {
  if (!nostalgiaIds.has(id)) return colors;
  const accent = driftAccentRGB(colors[2]);
  return accent === colors[2] ? colors : [colors[0], colors[1], accent, colors[3]];
};

// Nostalgia. Distances are in reference heights, including across a spanned desktop.
const retro = `
float px(){ return uView.w/uRes.y; }
float ink(float d){ return 1.0-smoothstep(-0.7*px(),0.7*px(),d); }
float box(vec2 p, vec2 b, float r){
  vec2 q=abs(p)-b+r;
  return length(max(q,0.0))+min(max(q.x,q.y),0.0)-r;
}
vec2 bounceAt(vec2 q){ return 1.0-abs(mod(q,2.0)-1.0); }
float kick(){ return uBeat*uReact; }
`;

SCENE_SRC.bounce = retro + `
// A slanted, solid DRIFT over a disc. Coordinates in letter heights.
float word(vec2 p){
  p.x-=0.24*p.y;
  // Union all five glyphs before the glow pass. Each counter is a real cutout.
  vec2 q=p-vec2(0.36,0.5);
  float arc=length(vec2(max(q.x,0.0),q.y));
  float d=max(max(arc-0.5,-p.x),min(0.27-arc,p.x-0.29));
  q=p-vec2(0.98,0.0);
  arc=length(vec2(max(q.x-0.48,0.0),q.y-0.66));
  d=min(d,max(max(arc-0.34,-q.x),min(0.12-arc,q.x-0.28)));
  d=min(d,box(q-vec2(0.14,0.5),vec2(0.14,0.5),0.0));
  d=min(d,max(abs(q.x+0.62*q.y-0.736)-0.168,abs(q.y-0.2)-0.2));
  d=min(d,box(p-vec2(2.15,0.5),vec2(0.15,0.5),0.0));
  d=min(d,box(p-vec2(2.58,0.5),vec2(0.14,0.5),0.0));
  d=min(d,box(p-vec2(2.90,0.88),vec2(0.46,0.12),0.0));
  d=min(d,box(p-vec2(2.83,0.51),vec2(0.39,0.11),0.0));
  d=min(d,box(p-vec2(3.83,0.5),vec2(0.15,0.5),0.0));
  return min(d,box(p-vec2(3.83,0.88),vec2(0.39,0.12),0.0));
}
float oval(vec2 p,vec2 radii){
  // Closest point on the ellipse, including the narrow ends of the disc.
  vec2 q=abs(p);
  float angle=acos(clamp(q.x/radii.x,0.0,1.0));
  for(int i=0;i<5;i++){
    vec2 circle=vec2(cos(angle),sin(angle));
    vec2 pt=radii*circle;
    vec2 tangent=radii*vec2(-circle.y,circle.x);
    float slope=dot(tangent,tangent)-dot(pt,pt-q);
    angle=clamp(angle-dot(pt-q,tangent)/max(slope,0.00001),0.0,1.5707963);
  }
  return length(q-radii*vec2(cos(angle),sin(angle)))*sign(length(q/radii)-1.0);
}
vec3 scene(vec2 uv, vec2 p){
  // Coprime traversal counts guarantee a corner every four scene minutes.
  float t=(uTime+0.3*uATime+13.0)/240.0;
  vec2 phase=t*vec2(29.0,47.0);
  float s=min(0.085,uAspect*0.077);
  vec2 q=(p-(bounceAt(phase)-0.5)*(vec2(uAspect,1.0)-s*vec2(4.46,1.58)))/s;
  float n=dot(floor(phase),vec2(1.0))-floor(t);
  float cycle=mod(n,4.0);
  vec3 c=cycle<1.0 ? uC2 : cycle<2.0 ? mix(uC3,uC2,0.24) : cycle<3.0 ? mix(uC2,vec3(0.94,0.31,0.07),0.48) : mix(uC2,vec3(0.16,0.55,1.0),0.56);
  c=1.16*c+0.06;
  float hit=exp(-fract(t)*360.0);
  vec3 bg=uC0*0.12+c*hit*0.14;
  if(hit>0.06){
    vec2 corner=abs(p-(bounceAt(floor(t)*vec2(29,47))-0.5)*vec2(uAspect,1));
    for(int i=0;i<7;i++){
      float a=0.12+0.22*float(i);
      vec2 delta=abs(corner-vec2(cos(a),sin(a))*(1.0-hit)*(0.21+0.17*hash21(vec2(a,1))));
      bg+=(c+0.4)*hit*exp(-110.0*(max(delta.x,delta.y)+4.0*min(delta.x,delta.y)));
    }
  }
  // The mask reaches zero before the fast rejection, even at maximum volume.
  float fade=1.0-smoothstep(0.45,0.83,box(q,vec2(2.23,0.79),0.0));
  if(fade<=0.0) return bg;
  float d=word(q+vec2(2.23,0.21));
  vec2 disc=q+vec2(0,0.54);
  d=min(d,max(oval(disc,vec2(2.23,0.25)),-oval(disc,vec2(0.56,0.083))));
  float bloom=0.0;
  for(int i=0;i<8;i++){
    float a=float(i)*0.785398;
    vec2 v=q+vec2(cos(a),sin(a))*0.093;
    float letters=word(v+vec2(2.23,0.21));
    float plate=max(abs(v.x)-2.23,(length((v+vec2(0,0.54))/vec2(2.23,0.25))-1.0)*0.25);
    bloom+=exp(-7.4*max(0.0,min(letters,plate)))*0.125;
  }
  bloom*=fade;
  return bg+c*(ink(d*s)*(0.96+0.07*q.y+0.19*kick())+bloom*(0.085+0.17*uAudio.x));
}`;

SCENE_SRC.glowstars = retro + `
float starShape(vec2 q,float r,float angle){
  float a=abs(mod(atan(q.x,q.y+0.000001)+angle,1.256637)-0.628319);
  vec2 v=length(q)*vec2(sin(a),cos(a));
  return sdSeg(v,vec2(0,r),r*vec2(0.25,0.344))*sign(dot(v-vec2(0,r),vec2(0.656,0.25)));
}
vec3 scene(vec2 uv, vec2 p){
  float t=mod(uTime+9.0,76.0);
  float lamp=smoothstep(71.0,75.0,t)*(1.0-smoothstep(75.7,76.0,t));
  float sweep=fract(uTime/27.0);
  float beam=p.x+0.52*p.y+(0.5-sweep)*(uAspect+3.0);
  float blinds=smoothstep(-0.8,0.85,sin(45.0*p.y-8.0*p.x));
  float glowTime=0.7+0.46*exp(-t*0.029)+0.12*kick();
  float plaster=noise(p*180.0)*0.09+0.08*noise(p*575.0);
  vec3 base=mix(0.42*uC0+0.12*uC1+vec3(0.009,0.013,0.042),vec3(0.83,0.61,0.39),lamp);
  base+=vec3(0.28,0.21,0.15)*exp(-beam*beam*8.0)*(0.3+0.7*blinds);
  vec3 col=base*(0.75+0.24*noise(p*5.0)+plaster);
  vec2 moon=p-vec2(-0.17*min(1.8,uAspect),0.088);
  float md=max(length(moon)-0.121,0.109-length(moon-vec2(0.051,0.039)));
  vec3 moonlight=0.56*uC2+vec3(0.51,0.53,0.32);
  // Past the cusps the nearest luminous surface is the tip, not the missing arc.
  vec2 axis=normalize(vec2(0.051,0.039));
  vec2 m=vec2(dot(axis,moon),abs(dot(vec2(-axis.y,axis.x),moon)));
  float offset=length(vec2(0.051,0.039));
  float xTip=(0.121*0.121-0.109*0.109+offset*offset)/(2.0*offset);
  vec2 tip=vec2(xTip,sqrt(0.121*0.121-xTip*xTip));
  float halo=md;
  if(m.x*tip.y>m.y*tip.x && (m.x-offset)*tip.y>(tip.x-offset)*m.y) halo=length(m-tip);
  col+=moonlight*0.27*exp(-max(halo,0.0)*22.0)*glowTime;
  col=mix(col,moonlight*(glowTime+0.14*spec(0.12)+plaster-0.11),ink(md));
  // Evaluate neighbours as well. The radial halo falls to zero inside the search radius.
  mat2 rotG=rot(0.31);
  vec2 grid=rotG*p*5.8, moonG=rotG*moon*5.8;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){
    vec2 id=floor(grid)+vec2(float(x),float(y));
    float h=hash21(id+12.2);
    if(h<0.24) continue;
    vec2 q=grid-id-0.5+0.54*(vec2(hash21(id+1.0),hash21(id+4.0))-0.5);
    float r=0.065+0.206*pow(hash21(id+7.6),2.0);
    float l=length(q);
    if(l>0.94 || length(moonG-q)<0.84+r) continue;
    vec3 glow=mix(uC2*0.88+vec3(0.22,0.24,0.09),uC3*0.81+0.22,step(0.73,h));
    float power=glowTime+0.38*spec(h);
    col+=glow*power*0.24*exp(-dot(q,q)/(0.025+1.55*r*r))*(1.0-smoothstep(0.72,0.94,l));
    if(l>r+0.08) continue;
    float d=starShape(q,r,h*6.28);
    float edge=exp(-abs(d)*70.0);
    col*=1.0-0.28*ink((d-0.012)/5.8);
    col=mix(col,mix(glow*power,vec3(0.89,0.86,0.62),lamp)*(0.93+0.11*q.y/r+0.17*edge+plaster*0.4),ink(d/5.8));
  }
  return col*(1.0-0.69*dot(uv-0.5,uv-0.5));
}`;

SCENE_SRC.backseat = retro + `
vec3 scene(vec2 uv, vec2 p){
  float t=uTime+0.32*uATime;
  vec2 q=vec2(p.x/max(1.0,uAspect*0.56),p.y);
  float arch=0.232-0.31*q.x*q.x+0.045*q.x;
  float w=min(arch-q.y,q.y+0.34-0.08*q.x);
  float pass=mod(p.x+t*1.41+1.5,3.0)-1.5;
  float sweep=pass-0.55*q.y;
  float light=exp(-3.6*sweep*sweep);
  float bridge=smoothstep(0.0,0.03,fract(t/23.0))*(1.0-smoothstep(0.89,0.94,fract(t/23.0)));
  vec3 gold=(vec3(1.0,0.45,0.12)+uC2*0.23)*(0.9+0.35*uAudio.x)*bridge;
  if(w<0.0){
    vec3 roof=(vec3(0.037,0.032,0.053)+gold*0.48*light)*(0.87+0.18*noise(q*465.0));
    roof*=1.0-0.68*exp(-abs(w+0.058)*64.0);
    vec2 grip=rot(0.14)*(q-vec2(-0.23,0.32));
    float recess=box(grip,vec2(0.201,0.045),0.043);
    roof*=1.0-0.74*(1.0-smoothstep(-0.012,0.012,recess));
    float handle=box(grip-vec2(0,0.006),vec2(0.173,0.014),0.012);
    float mount=box(vec2(abs(grip.x)-0.156,grip.y),vec2(0.026,0.026),0.009);
    roof=mix(roof,(0.045+gold*light*0.32)*(0.83+10.0*grip.y),ink(mount));
    roof=mix(roof,(0.061+gold*light*0.47)*(0.66+0.46*cos(grip.y*125.0-1.0)),ink(handle));
    roof*=smoothstep(0.004,0.043,-w);
    roof+=gold*light*0.24*exp(-abs(w+0.029)*420.0);
    return roof;
  }
  // Distant haze, two layers of buildings and defocused motorway lights.
  vec3 sky=mix(0.39*uC1+vec3(0.015,0.027,0.071),uC3*0.26+vec3(0.26,0.12,0.082),smoothstep(-0.22,0.35,-q.y));
  sky*=0.71+0.39*fbm3(vec2(p.x*2.7+t*0.039,q.y*9.0));
  for(int i=0;i<2;i++){
    float f=float(i);
    vec2 g=vec2(p.x+t*(0.039+f*0.083),q.y);
    float block=floor(g.x*(12.0-5.0*f));
    float top=hash21(vec2(block,2.1+f))*0.19-0.174-0.104*f;
    vec2 panes=g*vec2(84.0-42.0*f,58.0-26.0*f);
    float lit=hash21(floor(panes));
    float blur=length((fract(panes)-0.5)*vec2(0.87,1.12));
    vec3 city=vec3(0.032,0.041,0.081)+0.16*uC1;
    city+=mix(vec3(1,0.58,0.27),uC2,step(0.94,lit))*step(0.74,lit)*exp(-blur*blur*14.0)*0.73;
    sky=mix(sky,city,(1.0-smoothstep(-0.004,0.004,q.y-top))*(0.65+f*0.31));
  }
  for(int j=0;j<3;j++){
    float f=float(j);
    float x=(p.x+t*(0.24+0.125*f))*(6.0+f);
    float h=hash21(vec2(floor(x),f));
    vec2 v=vec2((fract(x)-0.5)/(6.0+f),q.y+0.203+0.054*f-0.086*h);
    float r=length(v*vec2(0.78,1.0))/(0.008+0.017*h);
    vec3 bulb=mix(uC2*0.79+0.18,vec3(1.14,0.33,0.084),step(0.62,h));
    sky+=(1.0-smoothstep(0.39,0.5,abs(fract(x)-0.5)))*bulb*(0.5*(1.0-smoothstep(0.67,1.17,r))+0.34*exp(-r*r*0.38))*h;
  }
  vec2 lamp=vec2(pass,q.y-0.081+0.05*pass);
  float pole=min(sdSeg(lamp,vec2(-0.11,-0.63),vec2(-0.11,-0.048)),sdSeg(lamp,vec2(-0.11,-0.048),vec2(-0.045,0)));
  sky*=0.22+0.78*smoothstep(0.005,0.013,pole);
  sky*=0.29+0.71*smoothstep(0.007,0.014,sdSeg(lamp,vec2(-0.05,0),vec2(0.025,0)));
  float bulb=length(lamp*vec2(0.41,1.0));
  sky+=gold*(2.4*exp(-bulb*56.0)+0.7*exp(-bulb*7.0)+0.16*light+0.28*exp(-abs(lamp.y)*118.0-abs(lamp.x)*5.0));
  sky+=vec3(1.2,0.96,0.68)*bridge*ink(bulb-0.009);
  // Beads on the glass catch the moving lamp along their lower rim.
  vec2 rain=p*29.0;
  rain.y+=0.23*t+0.42*sin(rain.x*0.32+t*0.12);
  vec2 id=floor(rain);
  float h=hash21(id+5.0);
  vec2 v=(fract(rain)-0.5+0.43*(vec2(hash21(id),hash21(id+2.0))-0.5))/(0.045+0.182*h*h);
  v.y*=0.84;
  float r=length(v);
  float wet=smoothstep(-0.62,0.36,sin(t*0.15))*step(0.32,h)*(1.0-smoothstep(1.01,1.09,r));
  sky*=1.0-wet*0.48*(1.0-smoothstep(0.7,1.08,r));
  sky+=wet*(gold*light+0.29*uC2+0.11)*(0.6*exp(-length(v+vec2(0.16,0.54))*4.0)+0.23*exp(-abs(r-0.87)*9.0));
  sky+=0.12*uC2*exp(-abs(q.y-0.34*q.x+0.15)*18.0)*light;
  return sky*smoothstep(0.0,0.028,w);
}`;

SCENE_SRC.latenight = retro + `
vec3 bars(float x){
  float b=floor(clamp(x,0.0,0.999)*7.0);
  return vec3(1.0-step(2.0,b)+step(4.0,b)-step(6.0,b),1.0-step(4.0,b),1.0-mod(b,2.0));
}
vec3 scene(vec2 uv, vec2 p){
  float s=min(1.0,uAspect/1.32);
  vec2 q=p/s;
  float t=mod(uTime,42.0);
  float on=1.0-smoothstep(39.6,40.1,t)+smoothstep(41.4,42.0,t);
  float snow=smoothstep(24.0,24.3,t)*(1.0-smoothstep(27.0,27.3,t));
  vec3 spill=(vec3(0.092,0.121,0.19)+0.54*uC2)*(0.84+0.27*uAudio.y+0.1*kick())*on;
  float wall=0.89+0.047*noise(q*405.0)+0.085*cos(q.x*64.0);
  vec3 col=uC0*0.38+wall*spill*exp(-dot(q,q)*3.7);
  if(q.y< -0.37){
    float grain=noise(vec2(q.x*4.0,q.y*245.0+2.0*noise(q*7.0)));
    col=(vec3(0.19,0.081,0.049)+0.48*spill)*(0.53+0.42*grain);
    col*=0.22+0.68*smoothstep(0.0,0.13,abs(q.x)*0.13-q.y-0.44);
    col+=0.11*bars((q.x+0.466)*1.32)*on*exp(-abs(q.y+0.402)*12.0)*exp(-6.0*dot(q,q));
  }
  for(int i=0;i<2;i++){
    vec2 a=vec2(float(i)*2.0-1.0,1.0);
    col=mix(col,vec3(0.28),ink(sdSeg(q,vec2(0,0.26),a*vec2(0.29,0.478))-0.003));
    col*=1.0-0.8*ink(box(q-vec2(a.x*0.39,-0.35),vec2(0.062,0.025),0.006));
  }
  q.y+=0.027;
  float shell=box(q,vec2(0.553,0.313),0.043);
  if(shell>0.0) return col;
  float walnut=noise(q*vec2(6,205)+3.8*noise(q*vec2(3,21)));
  col=vec3(0.41,0.201,0.102)*(0.56+0.4*walnut+q.y);
  col+=(0.16+0.36*spill)*exp(-abs(shell+0.006)*460.0);
  float face=box(q,vec2(0.526,0.288),0.029);
  if(face>0.0) return col;
  col=vec3(0.084,0.078,0.076)*(1.0+q.y)+0.31*exp(-abs(face)*235.0);
  col+=spill*exp(-abs(face+0.007)*151.0)*0.24;
  if(q.x>0.333){
    vec2 k=q-vec2(0.428,0.183);
    if(k.y< -0.075) k.y+=0.144;
    float d=length(k);
    float theta=atan(k.y,k.x+0.00001);
    if(d<0.079) col=vec3(0.028+0.53*step(0.071,d)*step(0.87,cos(theta*24.0)));
    if(d<0.065){
      float metal=0.26+0.21*cos(theta*2.0-1.0)+0.12*sin(7.0*theta);
      col=vec3(0.15+0.85*k.y+0.54*exp(-abs(d-0.055)*480.0))+metal*step(0.053,d);
      float tab=box(rot(0.72+step(0.12,q.y)*1.15)*k,vec2(0.009,0.048),0.004);
      col=mix(col,vec3(0.061+0.36*exp(-abs(tab)*285.0)),ink(tab));
    }
    if(q.y< -0.06 && abs(k.x)<0.063 && q.y> -0.242) col*=0.25+0.75*smoothstep(-0.2,0.5,sin(q.y*410.0));
    col+=(uC2+0.19)*exp(-length(q-vec2(0.43,-0.264))*142.0)*(1.0+kick());
    return col;
  }
  vec2 v=(q+vec2(0.095,0))/vec2(0.397,0.266);
  v*=1.0+0.084*dot(v,v);
  float edge=box(v,vec2(1),0.27);
  if(edge>0.0) return col*(1.0-0.75*exp(-edge*14.0))+spill*0.24*exp(-edge*14.0)+0.16*exp(-abs(edge-0.076)*155.0);
  vec2 a=v*0.5+0.5;
  float grain=hash21(floor(a*vec2(460,345))+floor(uTime*23.0));
  vec3 tv=bars(a.x)*0.85+0.055;
  if(a.y<0.29) tv=mix(vec3(0.04),bars(1.0-a.x),mod(floor(a.x*7.0)+1.0,2.0));
  if(a.y<0.21) tv=a.x<0.22 ? vec3(0.04,0.13,0.31) : a.x<0.41 ? vec3(1) : a.x<0.59 ? vec3(0.26,0.055,0.44) : vec3(0.04);
  if(t>26.0){
    vec2 g=v*vec2(4,3);
    float r=length(g);
    tv=vec3(0.34+0.42*step(0.94,max(abs(sin(g.x*3.14159)),abs(sin(g.y*3.14159)))));
    if(r<2.75) tv=abs(g.y)<0.8 ? bars(g.x/5.5+0.5) : vec3(floor((g.x+3.0)*1.3)/7.0);
    if(abs(r-2.75)<0.045 || abs(g.y)<0.024 || abs(g.x)<0.024) tv=vec3(0.015);
  }
  float scan=sin(v.y*628.32)*smoothstep(0.0,1.0,0.003/px());
  tv=mix(tv,vec3(grain),snow)*(1.0-smoothstep(on,on+0.023,abs(v.y)+0.023));
  tv*=0.91+0.082*scan+0.075*grain+0.19*spec(a.x);
  float reflection=exp(-abs(v.x+0.32*v.y+0.58)*13.0)*smoothstep(-0.29,0.92,v.y);
  float roll=exp(-abs(fract(v.y*0.43-uTime*0.11)-0.5)*32.0);
  return tv*(0.98-0.21*dot(v,v)+0.052*roll)+spill*(0.19+0.32*reflection)
    +vec3(0.091)*reflection+0.37*exp(-length(v)*36.0)*(1.0-on);
}`;

SCENE_SRC.mystify = retro + `
vec2 vertexSpeed(float i){ return vec2(0.164+0.093*sin(i*4.32),0.25+0.13*cos(i*1.72)); }
float sdSeg2(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; vec2 d = pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0); return dot(d, d); }
vec3 scene(vec2 uv,vec2 p){
  vec3 col=uC0*0.09;
  float t=uTime+0.43*uATime;
  vec2 asp=vec2(uAspect,1.0);
  float lw=max(0.77*px(),0.00102+0.00055*kick()), aud=1.12+0.43*uAudio.y;
  for(int j=0;j<2;j++){
    float f=float(j), b0=f*4.0;
    float shift=0.5+0.5*sin(t*0.17+f*3.14159);
    vec3 c=mix(uC2,uC3,shift)*1.17+0.048, alt=f<0.5 ? uC3 : uC2;
    vec2 s0=vertexSpeed(b0), s1=vertexSpeed(b0+1.0), s2=vertexSpeed(b0+2.0), s3=vertexSpeed(b0+3.0);
    vec2 o0=vec2(b0*0.537,b0*0.341), o1=o0+vec2(0.537,0.341), o2=o1+vec2(0.537,0.341), o3=o2+vec2(0.537,0.341);
    float fade=1.0, head=1.0;
    for(int k=0;k<9;k++){
      float age=float(k), at=t-age*0.073;
      vec2 a=(bounceAt(s0*at+o0)-0.5)*asp, b=(bounceAt(s1*at+o1)-0.5)*asp;
      vec2 d=(bounceAt(s2*at+o2)-0.5)*asp, e=(bounceAt(s3*at+o3)-0.5)*asp;
      vec2 lo=min(min(a,b),min(d,e))-0.095, hi=max(max(a,b),max(d,e))+0.095;
      if(p.x>=lo.x && p.x<=hi.x && p.y>=lo.y && p.y<=hi.y){
        float d2=min(min(sdSeg2(p,a,b),sdSeg2(p,b,d)),min(sdSeg2(p,d,e),sdSeg2(p,e,a)));
        if(d2<0.009025){
          float dist=sqrt(d2);
          float line=ink(dist-lw);
          float halo=0.22*exp(-dist*254.0)+0.054*exp(-dist*59.0);
          vec3 trail=mix(c,alt,age*0.047);
          col+=(trail*(line+halo)+0.23*line*head)*fade*aud;
        }
      }
      fade*=0.81058425; head*=0.36787944;
    }
  }
  return col;
}`;

// Rounded strokes cut out of two separately shaded leaves per digit.
SCENE_SRC.flipclock = retro + `
uniform vec3 uLocal;
float numeral(vec2 v,float n){
  // Condensed painted numerals, with continuous bowls and diagonal strokes.
  vec2 p=v/0.11;
  float d=10.0;
  if(n==0.0) d=abs(box(p,vec2(0.52,1.067),0.5));
  if(n==1.0) d=min(sdSeg(p,vec2(-0.35,0.71),vec2(0.09,1.06)),sdSeg(p,vec2(0.09,1.06),vec2(0.09,-1.18)));
  if(n==2.0){
    vec2 a=p-vec2(0,0.55);
    d=max(abs(length(a)-0.52),-a.y);
    d=min(d,sdSeg(p,vec2(0.52,0.55),vec2(0.46,0.28)));
    d=min(d,sdSeg(p,vec2(0.46,0.28),vec2(-0.51,-1.035)));
    d=min(d,sdSeg(p,vec2(-0.51,-1.035),vec2(0.57,-1.035)));
  }
  if(n==3.0 || n==8.0){
    vec2 a=vec2(p.x,abs(p.y)-0.535);
    d=abs(length(a)-0.53);
    if(n==3.0) d=max(d,min(-p.x-0.02,-a.y-0.04));
  }
  if(n==4.0){
    d=min(sdSeg(p,vec2(0.32,1.07),vec2(0.32,-1.18)),sdSeg(p,vec2(-0.59,-0.42),vec2(0.61,-0.42)));
    d=min(d,sdSeg(p,vec2(0.26,1.06),vec2(-0.59,-0.42)));
  }
  if(n==5.0){
    d=max(abs(length(p+vec2(0,0.5))-0.56),min(-p.x-0.09,p.y+0.49));
    d=min(d,sdSeg(p,vec2(-0.43,1.04),vec2(-0.49,-0.01)));
    d=min(d,sdSeg(p,vec2(-0.43,1.04),vec2(0.49,1.04)));
    d=min(d,sdSeg(p,vec2(-0.49,-0.01),vec2(-0.09,0.05)));
  }
  if(n==6.0 || n==9.0){
    if(n==9.0) p=-p;
    d=abs(length(p+vec2(0,0.53))-0.54);
    d=min(d,sdSeg(p,vec2(-0.54,-0.51),vec2(-0.54,0.54)));
    d=min(d,max(abs(length(p-vec2(-0.02,0.54))-0.52),0.54-p.y));
  }
  if(n==7.0) d=min(sdSeg(p,vec2(-0.56,1.05),vec2(0.54,1.05)),sdSeg(p,vec2(0.54,1.05),vec2(-0.22,-1.14)));
  return ink(max(d-0.162,abs(v.y/0.11)-1.2)*0.11);
}
float digit(float m,float i){
  float pair=i<2.0 ? floor(mod(m,1440.0)/60.0) : mod(m,60.0);
  return mod(i,2.0)==0.0 ? floor(pair/10.0) : mod(pair,10.0);
}
vec3 scene(vec2 uv,vec2 p){
  vec2 q=p/min(1.0,uAspect/1.29);
  vec3 amber=0.89*uC2+vec3(0.26,0.18,0.10);
  vec3 lamp=amber*(0.44+0.17*uAudio.x+0.08*kick());
  vec3 col=uC0*0.48+lamp*exp(-dot(q*vec2(1.2,1.0),q)*3.9);
  if(q.y< -0.298){
    float wood=noise(q*vec2(4,210)+noise(q*vec2(4,37))*4.0);
    col=(0.43*lamp+vec3(0.112,0.054,0.029))*(0.71+0.34*wood);
    col*=0.19+0.81*smoothstep(0.0,0.18,abs(q.x)*0.19-q.y-0.417);
    col+=lamp*0.21*exp(-abs(abs(q.x)-0.453)*9.0);
  }
  float body=box(q,vec2(0.565,0.265),0.058);
  if(body>0.0){
    if(box(vec2(abs(q.x)-0.408,q.y+0.278),vec2(0.062,0.022),0.007)<0.0) return vec3(0.049)+lamp*0.22;
    return col*(1.0-0.65*exp(-body*12.0));
  }
  if(body< -0.029){
    col=vec3(0.028)+0.56*exp(-abs(body+0.034)*390.0)+lamp*exp(-abs(body+0.039)*179.0);
  } else {
    float grain=noise(q*vec2(9,260)+2.3*noise(q*vec2(5,32)));
    col=vec3(0.38,0.18,0.082)*(0.69+q.y+0.51*grain);
    col+=(0.14+lamp)*exp(-abs(body+0.006)*313.0);
  }
  if(abs(q.x)<0.036){
    float r=length(vec2(q.x,abs(q.y)-0.056));
    return col+amber*(ink(r-0.014)+exp(-r*38.0)*(0.46+kick()));
  }
  float i=floor((q.x-sign(q.x)*0.036)/0.232)+2.0;
  vec2 v=q-vec2((i-1.5)*0.232+sign(q.x)*0.036,0);
  if(i<0.0 || i>3.0 || box(v,vec2(0.112,0.184),0.013)>0.0) return col;
  float m=uLocal.x*60.0+uLocal.y;
  float n=digit(m,i), old=digit(m+1439.0,i);
  float angle=3.14159*smoothstep(0.0,0.47,uLocal.z);
  float leaf=cos(angle);
  float shade=1.0;
  if(n!=old && uLocal.z<0.47){
    if(v.y<0.0) n=old;
    if(v.y*leaf>0.0 && abs(v.y)<abs(leaf)*0.184){
      n=leaf>0.0 ? old : digit(m,i);
      v.y/=max(0.001,abs(leaf));
      shade=0.39+0.61*abs(leaf);
    }
  }
  float edge=box(v,vec2(0.112,0.184),0.013);
  col=vec3(0.083,0.079,0.081)*(1.0+v.y*1.8)+vec3(0.039)*step(0.0,v.y);
  col+=numeral(v,n)*(vec3(0.93,0.89,0.79)+lamp*0.29);
  col*=shade*(0.85+0.15*step(0.0,v.y))*(1.0-0.65*exp(edge*91.0));
  col+=lamp*(0.047+0.25*exp(-abs(v.y-0.176)*53.0));
  col*=1.0-0.94*ink(abs(q.y)-0.003);
  if(abs(v.x)>0.094 && abs(q.y)<0.018) col=vec3(0.19+0.16*cos(q.y*280.0))+lamp*0.32;
  return col+0.027*exp(-abs(q.x+q.y*0.61+0.23)*10.0);
}`;

SCENE_SRC.fishtank = retro + `
vec3 scene(vec2 uv,vec2 p){
  float t=uTime+0.31*uATime;
  vec2 drift=vec2(t*0.11,t*0.052);
  float depth=1.0-uv.y;
  float rays=noise(vec2((p.x+0.38*depth)*12.0+drift.x,t*0.21));
  rays*=0.45+noise(vec2((p.x+0.35*depth)*35.0-drift.x,t*0.14));
  vec3 water=mix(vec3(0.005,0.021,0.054)+0.16*uC0,vec3(0.01,0.17,0.26)+0.31*uC2,uv.y*uv.y);
  water+=uC1*0.23+(uC2+vec3(0.1,0.31,0.37))*rays*0.27*uv.y*(1.0+uAudio.y);
  vec3 col=water;
  float floorY=-0.392+0.054*noise(vec2(7.0*p.x,2.0))+0.082*smoothstep(0.34,0.91,abs(p.x));
  // Successive planes of ribbon plants, with a lit edge and a centre vein.
  for(int i=0;i<4;i++){
    float f=float(i);
    float x=p.x+0.061*f+0.074*sin(6.0*p.y+f+t*0.57)*(p.y+0.5);
    float h=hash21(vec2(floor(x*14.0),f+6.0));
    float a=(p.y-floorY)/(0.08+0.62*h*h*(0.37+0.72*smoothstep(0.22,0.73,abs(p.x))));
    float width=0.19*sin(clamp(a,0.0,1.0)*3.14159);
    float across=fract(x*14.0)-0.5;
    if(a>0.0 && a<1.0){
      float face=clamp(across/max(width,0.001),-1.0,1.0);
      vec3 plant=vec3(0.028,0.19,0.118)+0.15*uC2;
      plant*=0.31+0.38*a+0.22*face+0.13*exp(-abs(face)*23.0);
      col=mix(col,mix(water*0.45,plant,0.19+f*0.26),ink((abs(across)-width)/14.0));
    }
  }
  // Rounded stones in overlapping layers break up the gravel line (only near the floor).
  if(p.y<floorY+0.12){
    float stoneNoise=-1.0;
    for(int i=0;i<4;i++){
      float f=float(i);
      float x=p.x*(6.0+f)+f*0.63;
      float h=hash21(vec2(floor(x),f+31.0));
      vec2 v=vec2(fract(x)-0.5,(p.y-floorY+f*0.029)*(6.0+f));
      v=rot(h*0.66-0.33)*v;
      vec2 r=vec2(0.21+0.18*h,0.11+0.19*h);
      float d=length(v/r);
      if(d<1.15){
        if(stoneNoise<0.0) stoneNoise=noise(p*167.0);
        vec3 stone=mix(vec3(0.09,0.12,0.16),vec3(0.39,0.31,0.23),hash21(vec2(floor(x),f)));
        stone*=max(0.091,0.61+0.44*v.y/r.y-0.3*d+0.18*stoneNoise);
        col=mix(col,stone+uC2*0.11*smoothstep(0.0,0.22,v.y),ink((d-1.0)*0.028));
      }
    }
  }
  if(p.y<floorY){
    float grit=noise(p*vec2(170,248));
    vec3 bed=mix(vec3(0.035,0.058,0.085),vec3(0.37,0.31,0.23),grit*grit);
    bed+=uC2*0.09;
    float ripple=abs(sin(28.0*p.x+2.0*sin(48.0*p.y+t)+t)+sin(52.0*p.y-0.8*t+5.0*p.x));
    bed*=0.61+0.69*exp(-ripple*5.0);
    col=mix(col,bed,smoothstep(0.0,0.065,floorY-p.y));
  }
  for(int i=0;i<8;i++){
    float f=float(i), h=hash21(vec2(f,7.0)), dir=mod(f,2.0)*2.0-1.0;
    float span=uAspect+0.48;
    vec2 center=vec2(dir*(mod(t*(0.043+0.057*h)+f*0.381*span,span)-span*0.5),
                     -0.247+f*0.081+0.043*sin(t*0.7+f*5.0));
    float size=0.048+0.053*h;
    vec2 v=rot(0.087*sin(t*0.7+f*5.0))*(p-center)/size;
    v.x*=dir;
    if(abs(v.x)>2.1 || abs(v.y)>1.21) continue;
    float wag=sin(t*5.1+f+v.x*2.0);
    v.y+=0.068*wag*v.x*v.x;
    float blue=step(0.52,h);
    vec3 scales=mix(vec3(1.17,0.36,0.049)+uC2*0.12,uC2*0.94+vec3(0.028,0.19,0.29),blue);
    float tail=max(abs(v.y)-(-v.x-0.56)*0.59,-v.x-1.52-0.11*wag+0.24*exp(-abs(v.y)*4.0));
    float fin=length((v-vec2(-0.17,0.31))*vec2(1.86,3.12))-1.0;
    float lower=length((v+vec2(0.21,0.35))*vec2(2.49,4.12))-1.0;
    float ribs=sin(atan(v.y,v.x+0.66001)*59.0);
    col=mix(col,scales*(0.66+0.21*ribs),0.76*ink(min(tail,min(lower,fin))*size));
    vec2 local=vec2(v.x,v.y*(1.87+blue*0.48)/(1.0+0.27*v.x));
    float body=length(local);
    float bands=abs(abs(v.x+0.18+0.48*v.y*v.y)-0.44);
    float marking=mix(bands,abs(v.y-0.044-0.1*sin(v.x*3.0)),blue);
    vec3 skin=mix(scales,vec3(0.05,0.041,0.052),1.0-smoothstep(0.14,0.178,marking));
    skin=mix(skin,mix(vec3(1.15,1.06,0.87),uC3+0.33,blue),1.0-smoothstep(0.083,0.114,marking));
    skin*=0.53+0.56*sqrt(max(0.0,1.0-body*body))+0.25*local.y;
    skin+=0.15*exp(-abs(local.y-0.59)*6.0);
    float side=length(rot(-0.23+0.23*wag)*(v+vec2(0.04,0.13))*vec2(3.8,8.4));
    skin=mix(skin,scales*(0.62+0.28*side),0.74*ink((side-1.0)*size*0.16));
    vec2 eye=v-vec2(0.63,0.099);
    skin=mix(skin,vec3(1.0,0.81,0.41),ink((length(eye)-0.122)*size));
    skin=mix(skin,vec3(0.015),ink((length(eye)-0.089)*size));
    skin+=ink((length(eye-0.031)-0.031)*size);
    skin*=1.0-0.68*ink((sdSeg(v,vec2(0.85,-0.113),vec2(1,-0.064))-0.013)*size);
    col=mix(col,skin,ink((body-1.0)*size));
  }
  vec2 b=vec2(p.x*2.1,p.y*8.0-t*1.04);
  float seed=hash21(floor(b)+2.42);
  vec2 v=fract(b)-0.5;
  v.x+=0.09*sin(t*2.6+seed*14.0)+0.38*(seed-0.5);
  float r=length(v/vec2(2.1,8.0));
  float radius=(0.004+0.012*seed)*(1.0+0.18*kick());
  if(p.y>floorY){
    vec2 n=v/vec2(2.1,8.0)/radius;
    float ring=ink(abs(r-radius)-0.00076);
    col+=(vec3(0.18,0.29,0.39)+0.39*uC2)*(ring*(0.42+0.23*n.y)+exp(-length(n-vec2(-0.38,0.56))*4.0));
    vec2 dust=(p+drift*0.14)*39.0;
    col+=0.19*step(0.88,hash21(floor(dust)))*exp(-length(fract(dust)-0.5)*13.0);
  }
  float surface=0.475+0.007*sin(p.x*23.0+t)+0.004*sin(p.x*37.0-t*1.4);
  float caustic=noise(vec2(p.x*31.0+t,p.y*117.0-t));
  col+=(0.48*uC2+vec3(0.11,0.32,0.41))*exp(-abs(p.y-surface)*38.0)*(1.0+uAudio.z)*caustic*caustic*2.7;
  return col*(1.0-0.48*dot(uv-0.5,uv-0.5));
}`;
