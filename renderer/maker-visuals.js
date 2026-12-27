// Music maker visuals. The scene reacts to its own audio tap, including effect tails.
function mountMakerVisuals(api, grid, onPlay) {
  const canvas = document.getElementById('loopSky');
  const buttons = [...document.querySelectorAll('#loopViews button')];
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = canvas.getContext('2d', { alpha: false });
  const { colors, rows } = MusicLoop;
  const bands = new Float32Array(64), wave = new Float32Array(128);
  const particles = [], rings = [];
  const stars = Array.from({ length: 135 }, () => [Math.random(), Math.random() * 0.7, Math.random()]);
  const fireflies = Array.from({ length: 22 }, () => [Math.random(), Math.random(), 0.3 + Math.random() * 0.7, Math.random() * 6.28]);
  let mode = 'aurora', inView = false, covered = false, running = false;
  let w = 0, h = 0, frame = 0, last = 0, signal = null, peak = 0, received = 0;
  let terrain, horizon, spectrum, sky, pond, velvet, reflection, strumId = null;
  // A narrow gradient texture for each curtain lets adjacent strips share the same paint.
  const curtains = ['#25dfcd', '#7075ff', '#ec69de'].map(color => {
    const strip = document.createElement('canvas');
    strip.width = 4; strip.height = 128;
    const g = strip.getContext('2d'), light = g.createLinearGradient(0, 0, 0, strip.height);
    light.addColorStop(0, color + '00'); light.addColorStop(0.5, color + '30'); light.addColorStop(1, color + 'eb');
    g.fillStyle = light; g.fillRect(0, 0, strip.width, strip.height);
    return strip;
  });

  function gradient(x, y, endX, endY, colors) {
    const g = ctx.createLinearGradient(x, y, endX, endY);
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
    return g;
  }
  function glow(x, y, radius, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, color); g.addColorStop(1, color.slice(0, 7) + '00');
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  function size() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(2, devicePixelRatio, 2400 / w);
    if (terrain && canvas.width === Math.round(w * scale) && canvas.height === Math.round(h * scale)) return;
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    horizon = Math.round(h * 0.76);
    sky = gradient(0, 0, 0, horizon, ['#080d26', '#252153', '#366494', '#efa7a6']);
    pond = gradient(0, 0, 0, h, ['#070c1e', '#0d1a38', '#12284a', '#091428']);
    velvet = gradient(0, 0, 0, h, ['#120620', '#2b0d42', '#6a1b5c', '#180928']);
    spectrum = gradient(0, 0, w, 0, ['#56bfff', '#59ffd2', '#a6eaff', '#cf99ff', '#ffaaca', '#ffcf78']);
    const lake = document.createElement('canvas');
    lake.width = w; lake.height = horizon;
    reflection = lake.getContext('2d', { alpha: false });
    // Cache the distant ridges and pine silhouettes at display resolution.
    terrain = document.createElement('canvas');
    terrain.width = canvas.width; terrain.height = canvas.height;
    const g = terrain.getContext('2d');
    g.scale(scale, scale);
    for (let layer = 0; layer < 3; layer++) {
      g.fillStyle = ['#423766a6', '#1e224cd9', '#091329'][layer];
      g.beginPath(); g.moveTo(0, horizon);
      for (let x = 0; x <= w + 2; x += 2) {
        const u = x / w, v = 15 * u + layer * 2.3;
        const ridge = 0.17 - layer * 0.075 + Math.abs(u - 0.5) * 0.3 + 0.055 * Math.sin(v)
          + 0.032 * Math.sin(v * 2.8) + 0.014 * Math.cos(v * 7) + 0.008 * Math.sin(v * 23);
        const y = horizon - Math.max(0.008, ridge) * h;
        if (layer === 2 && x % 4 === 0) {
          const tree = (0.018 + Math.random() * 0.075) * h;
          g.lineTo(x - 2, y); g.lineTo(x, y - tree); g.lineTo(x + 2, y);
        } else g.lineTo(x, y);
      }
      g.lineTo(w, horizon); g.fill();
    }
    if (running) render(performance.now());
  }

  function aurora(t) {
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    // Billowing light curtains, lifted by the spectrum from bass to treble.
    for (let layer = 0; layer < curtains.length; layer++) {
      for (let x = 0; x < w; x += 3) {
        const u = x / w, a = u * 8 + t * 0.38 + layer * 1.6;
        const strength = bands[Math.floor(u * 64)];
        const y = h * (0.36 + 0.16 * Math.sin(a) + 0.065 * Math.cos(2.25 * a - t * 0.8) + layer * 0.055 - strength * 0.09);
        ctx.globalAlpha = (0.27 + 0.085 * Math.sin(x * 0.15 + t) + 0.06 * Math.cos(x * 0.41) + strength * 0.48) * (1 - layer * 0.18);
        ctx.drawImage(curtains[layer], x, y - h * 0.52, 3.2, h * 0.52);
      }
    }
    ctx.fillStyle = '#e7faff';
    for (const [x, y, k] of stars) {
      const r = k > 0.94 ? 1.6 : 0.5 + k * 0.6;
      ctx.globalAlpha = 0.48 + 0.38 * Math.sin(t * (1 + k) + x * 64);
      ctx.fillRect(x * w, y * h, r, r);
      if (k > 0.94) { ctx.fillRect(x * w - 2, y * h + 0.5, 5, 0.6); ctx.fillRect(x * w + 0.5, y * h - 2, 0.6, 5); }
    }
    ctx.globalAlpha = 1;
    const x = w * 0.51, y = h * 0.34, r = h * (0.105 + 0.016 * peak);
    glow(x, y, h * (0.43 + peak * 0.25), '#fed4ac80');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff6dc'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 2; i++) {
      ctx.strokeStyle = '#fff8cb55';
      ctx.beginPath(); ctx.arc(x, y, r * (1.4 + i * 0.4 + peak * 0.3), 0, 2 * Math.PI); ctx.stroke();
    }
    ctx.drawImage(terrain, 0, 0, w, h);
    // Reflect the sky into a lake in narrow, independently moving strips.
    ctx.fillStyle = '#09122b'; ctx.fillRect(0, horizon, w, h - horizon);
    // Snapshot once instead of reading back from the destination for every strip.
    reflection.drawImage(canvas, 0, 0, w, h);
    for (let d = 0; d < h - horizon; d += 2) {
      ctx.globalAlpha = 0.7 - d / h * 1.9;
      const shift = (2 + d * 0.22) * Math.sin(t * 1.6 + d * 1.41);
      ctx.drawImage(reflection.canvas, 0, horizon - 2 - d * 2.7, w, 2, shift, horizon + d, w, 2);
    }
    ctx.globalAlpha = 1;
  }

  function scope() {
    ctx.fillStyle = '#090f22'; ctx.fillRect(0, 0, w, h);
    glow(w * 0.5, h / 2, w * 0.45, '#23476b75');
    ctx.fillStyle = '#9dc9ff15';
    for (let x = 0; x < w; x += w / 32) ctx.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += h / 6) ctx.fillRect(0, y, w, 1);
    ctx.beginPath();
    wave.forEach((v, i) => ctx.lineTo(w * i / (wave.length - 1), h * (0.5 - v * 0.39)));
    ctx.strokeStyle = spectrum;
    for (const width of [10, 4, 1.7]) {
      ctx.lineWidth = width; ctx.globalAlpha = width > 2 ? 0.13 : 1; ctx.stroke();
    }
  }

  function bars() {
    const full = mode === 'scope', y = full ? h / 2 : horizon;
    ctx.fillStyle = spectrum;
    const count = full ? 64 : 128, spacing = w / count;
    for (let i = 0; i < count; i++) {
      const index = Math.floor(i * 64 / count);
      const power = full || !(i % 2) ? bands[index] : (bands[index] + (bands[index + 1] || 0)) / 2;
      const height = 1 + power * h * (full ? 0.44 : 0.35);
      const x = spacing * (i + 0.2), width = Math.max(1, spacing * (full ? 0.6 : 0.42));
      ctx.globalAlpha = full ? 0.3 : 0.6 + power * 0.4;
      ctx.fillRect(x, y - height, width, height);
      ctx.globalAlpha = full ? 0.23 : 0.38;
      ctx.fillRect(x, y, width, height * (full ? 1 : 0.5));
      if (power > 0.08) {
        ctx.globalAlpha = 1;
        ctx.fillRect(x, y - height - 3, width, 1.5);
      }
    }
    ctx.globalAlpha = 1;
  }

  function ripples(t) {
    ctx.fillStyle = pond; ctx.fillRect(0, 0, w, h);
    glow(w * 0.5, h * 0.45, Math.max(w, h) * (0.48 + peak * 0.16), '#1f4f7344');
    // Subtle reflected stars & drifting fireflies
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#d7f4ff';
    for (const [x, y, k] of stars) {
      if (k < 0.45) continue;
      ctx.globalAlpha = 0.22 + 0.26 * Math.sin(t * (0.9 + k) + x * 40);
      ctx.fillRect(x * w, y * h * 1.35, 1.2, 1.2);
    }
    for (const [fx, fy, speed, phase] of fireflies) {
      const x = ((fx + Math.sin(t * 0.18 * speed + phase) * 0.05) % 1 + 1) % 1 * w;
      const y = ((fy + Math.cos(t * 0.14 * speed + phase) * 0.06) % 1 + 1) % 1 * h;
      const pulse = 0.3 + 0.45 * (0.5 + 0.5 * Math.sin(t * 1.8 * speed + phase)) + peak * 0.45;
      ctx.globalAlpha = Math.min(1, pulse * 0.55);
      glow(x, y, 6 + peak * 6, '#9cf8ff88');
    }
    // Soft spectrum shimmer along the bottom edge of the pond
    ctx.fillStyle = spectrum;
    const count = 64, spacing = w / count;
    for (let i = 0; i < count; i++) {
      const power = bands[i];
      if (power < 0.02) continue;
      const height = 2 + power * h * 0.22;
      ctx.globalAlpha = 0.16 + power * 0.34;
      ctx.fillRect(spacing * (i + 0.15), h - height, Math.max(1, spacing * 0.7), height);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function catwalk(t) {
    const floor = Math.round(h * 0.62);
    ctx.fillStyle = velvet; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    // Pulsing disco horizon sun
    const sx = w * 0.5, sy = floor;
    glow(sx, sy, h * (0.48 + peak * 0.25), '#ff68a899');
    ctx.fillStyle = '#ffd59c';
    ctx.globalAlpha = 0.78 + peak * 0.22;
    ctx.beginPath(); ctx.arc(sx, sy, h * (0.13 + peak * 0.03), Math.PI, 0); ctx.fill();
    // Sweeping velvet spotlights from both corners
    for (let side = 0; side < 2; side++) {
      const originX = side ? w * 0.92 : w * 0.08;
      const sway = Math.sin(t * 1.15 + side * 2.1) * 0.28;
      const targetX = w * (0.5 + sway + (side ? 0.14 : -0.14));
      const beam = ctx.createLinearGradient(originX, 0, targetX, floor);
      beam.addColorStop(0, side ? '#ff8ad648' : '#75d7ff44');
      beam.addColorStop(1, '#ffffff00');
      ctx.fillStyle = beam;
      ctx.globalAlpha = 0.55 + peak * 0.4;
      ctx.beginPath();
      ctx.moveTo(originX - 4, 0); ctx.lineTo(originX + 4, 0);
      ctx.lineTo(targetX + w * 0.11, floor); ctx.lineTo(targetX - w * 0.11, floor);
      ctx.closePath(); ctx.fill();
    }
    // Neon perspective runway grid below the horizon
    ctx.strokeStyle = '#ff72b8';
    ctx.lineWidth = 1;
    const vanishX = w * 0.5;
    for (let i = -8; i <= 8; i++) {
      ctx.globalAlpha = 0.22 + (1 - Math.abs(i) / 9) * 0.35;
      ctx.beginPath();
      ctx.moveTo(vanishX + i * w * 0.035, floor);
      ctx.lineTo(vanishX + i * w * 0.16, h);
      ctx.stroke();
    }
    const scroll = (t * 0.7) % 1;
    for (let row = 0; row < 6; row++) {
      const p = ((row + scroll) / 6) ** 1.75;
      const y = floor + p * (h - floor);
      ctx.globalAlpha = 0.16 + p * 0.52;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    // Live neon spectrum along the runway horizon
    ctx.fillStyle = spectrum;
    const count = 64, spacing = w / count;
    for (let i = 0; i < count; i++) {
      const power = bands[i];
      if (power < 0.02) continue;
      const height = 2 + power * h * 0.36;
      ctx.globalAlpha = 0.55 + power * 0.45;
      ctx.fillRect(spacing * (i + 0.2), floor - height, Math.max(1.2, spacing * 0.55), height);
      ctx.globalAlpha = 0.26;
      ctx.fillRect(spacing * (i + 0.2), floor, Math.max(1.2, spacing * 0.55), height * 0.45);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function render(now) {
    if (!w || !h || !terrain) return;
    const t = still.matches ? 0 : now / 1000;
    const input = signal && now - received < 230 ? signal : null;
    peak += ((input?.peak || 0) - peak) * 0.4;
    for (let i = 0; i < bands.length; i++) {
      const value = (input?.bands?.[i] || 0) / 255;
      bands[i] = Math.max(value, bands[i] * 0.84);
    }
    for (let i = 0; i < wave.length; i++) wave[i] += ((input?.wave?.[i] || 0) / 127 - wave[i]) * 0.6;
    if (mode === 'scope') { scope(); bars(); }
    else if (mode === 'ripples') ripples(t);
    else if (mode === 'catwalk') catwalk(t);
    else { aurora(t); bars(); }
    if (still.matches) return;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i], age = (now - r.start) / r.life;
      if (age >= 1) { rings.splice(i, 1); continue; }
      const ease = 1 - (1 - age) ** 2.2;
      const radius = 5 + ease * r.maxR;
      const rx = r.x * w, ry = r.y * h;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(0.7, (1 - age) * 2.4);
      ctx.globalAlpha = (1 - age) ** 1.35 * (mode === 'ripples' ? 0.88 : 0.6);
      ctx.beginPath();
      ctx.ellipse(rx, ry, radius, radius * (mode === 'ripples' ? 0.62 : 1), 0, 0, Math.PI * 2);
      ctx.stroke();
      if (r.echo && age > 0.12) {
        const a2 = (age - 0.12) / 0.88;
        const rad2 = 4 + (1 - (1 - a2) ** 2.2) * r.maxR * 0.72;
        ctx.lineWidth = Math.max(0.5, (1 - a2) * 1.5);
        ctx.globalAlpha = (1 - a2) ** 1.5 * 0.55;
        ctx.beginPath();
        ctx.ellipse(rx, ry, rad2, rad2 * (mode === 'ripples' ? 0.62 : 1), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (age < 0.25) {
        ctx.globalAlpha = (1 - age * 4) * 0.7;
        glow(rx, ry, 14, r.color + 'aa');
      }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i], age = (now - p.start) / p.life;
      if (age >= 1) { particles.splice(i, 1); continue; }
      const x = p.x * w + p.vx * age, y = p.baseY * h - h * p.rise * age * (2 - age);
      ctx.globalAlpha = Math.min(1, age * 9) * (1 - age) ** 1.4;
      glow(x, y, 8, p.color + '86');
      ctx.fillStyle = p.color;
      ctx.fillRect(x - 2.5, y - 0.5, 5, 1); ctx.fillRect(x - 0.5, y - 2.5, 1, 5);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  function draw(now) {
    if (!running) return;
    const fps = still.matches ? 5 : (signal?.peak || particles.length || rings.length ? 30 : 12);
    if (now - last >= 1000 / fps - 1) { last = now; render(now); }
    frame = requestAnimationFrame(draw);
  }
  function update() {
    grid.classList.toggle('motion', mode !== 'off' && !still.matches && !covered);
    const on = inView && mode !== 'off' && !covered;
    if (on === running) return;
    running = on;
    api.cmd({ type: 'loop-watch', on });
    if (on) {
      size();
      frame = requestAnimationFrame(draw);
    } else {
      cancelAnimationFrame(frame);
      signal = null; peak = 0; particles.length = 0; rings.length = 0;
      bands.fill(0); wave.fill(0);
    }
  }
  function select(view) {
    mode = view;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.view === mode));
    canvas.hidden = mode === 'off';
    update();
    if (running) render(performance.now());
  }
  for (const b of buttons) b.onclick = () => {
    select(b.dataset.view);
    try { localStorage.setItem('drift.loopVisual', mode); } catch {}
  };
  if (onPlay) {
    const playAt = (e, drag) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const v = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      onPlay(u, v, drag);
    };
    canvas.onpointerdown = e => {
      if (e.button !== 0) return;
      strumId = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      playAt(e, false);
    };
    canvas.onpointermove = e => { if (strumId === e.pointerId) playAt(e, true); };
    canvas.onlostpointercapture = e => { if (strumId === e.pointerId) strumId = null; };
  }
  try { mode = localStorage.getItem('drift.loopVisual') || mode; } catch {}
  select(buttons.some(b => b.dataset.view === mode) ? mode : 'aurora');
  new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; update(); }).observe(canvas);
  new ResizeObserver(() => { if (running) size(); }).observe(canvas);
  window.addEventListener('pagehide', () => { inView = false; update(); });
  still.addEventListener('change', update);
  return {
    meter(data) { if (running) { signal = data; received = performance.now(); } },
    covered(on) { covered = on; update(); },
    select(view) { if (mode !== 'off' && buttons.some(b => b.dataset.view === view)) select(view); },
    sweep(beat, duration) {
      if (!grid.classList.contains('motion')) return;
      const dot = beat.querySelector('i') || beat.appendChild(document.createElement('i'));
      dot.animate([{ left: '0%' }, { left: 'calc(100% - 5px)' }], { duration, easing: 'linear', fill: 'forwards' });
    },
    hit(el, voice, row, x, y) {
      if (!grid.classList.contains('motion')) return;
      el?.animate([{ transform: 'scale(.94)', filter: 'brightness(1.5)' }, { transform: 'scale(1.04)', offset: 0.26 },
        { transform: 'scale(1)', filter: 'brightness(1)' }], { duration: 430, easing: 'ease-out' });
      if (!running) return;
      const now = performance.now();
      const px = 0.03 + Math.max(0, Math.min(1, x)) * 0.94;
      const py = y != null ? Math.max(0.08, Math.min(0.92, y)) : (0.15 + (row / (rows - 1)) * 0.7);
      if ((mode === 'ripples' || y != null) && rings.length < 48) {
        rings.push({
          x: px, y: py, start: now, life: mode === 'ripples' ? 1450 : 720,
          maxR: (mode === 'ripples' ? 66 : 36) + (rows - row) * 2.2,
          color: colors[voice], echo: mode === 'ripples',
        });
      }
      const baseY = y != null ? py : (mode === 'scope' ? 0.5 : horizon / h);
      const count = mode === 'ripples' ? 3 : 7;
      for (let i = 0; i < count && particles.length < 100; i++) particles.push({
        x: px, baseY, vx: (Math.random() - 0.5) * 96, start: now,
        rise: (0.26 + Math.random() * 0.36) * (1 - row * 0.033), life: 700 + Math.random() * 850, color: colors[voice],
      });
    },
  };
}
