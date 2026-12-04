/* Drift — what the three cabinets drawn on a canvas share (pachinko.js, crane.js, pusher.js): fitting the canvas to its glass,
   the still layers, the frames from the table drawn a little behind the newest, and the carnival on top (confetti and sparks,
   "+40"s rising, a shout right across the glass, chasing bulbs). Each machine passes its own numbers in; nothing here is
   any one machine's look.
     const C = window.driftCabinet
     C.fit(canvas, box)                  0: not laid out yet, 1: the same size, 2: resized to the box at the screen's pixels
     C.layer(canvas, scale)              [canvas, ctx]: a layer the canvas's size, drawing in board units
     off = C.inkFrames(frames, m, ok, keep, off)   the new frames in m.list onto frames (ok(f): one of this machine's), the
                                         newest `keep` kept; the clock offset back
     C.around(frames, T, out)            out.a, out.b: the frames either side of T; out.u: how far between (0..1)
     fxT = C.events(frames, fxT, T, fn)  fn(e) for each event in the frames after fxT up to T
     const fx = C.effects(ctx, { calm, spread, cap, keep, pop, flake, shout })   fx.burst  fx.pop  fx.confetti  fx.shoutText  fx.bulbs
   Loaded after game-kit.js and before the machines (renderer/index.html). */
(() => {
  const { INK, FONT, PARTY } = window.driftKit;

  const boxSizes = new WeakMap();
  const boxRO = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => {
    for (const e of entries) {
      const r = e.contentRect;
      boxSizes.set(e.target, { w: r.width, h: r.height });
    }
  }) : null;
  function fit(canvas, box) {
    let sz = boxSizes.get(box);
    if (!sz) {
      if (boxRO) boxRO.observe(box);
      const r = box.getBoundingClientRect();
      if (!r.width) return 0;
      sz = { w: r.width, h: r.height };
      boxSizes.set(box, sz);
    } else if (!sz.w) {
      const r = box.getBoundingClientRect();
      if (!r.width) return 0;
      sz.w = r.width; sz.h = r.height;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(sz.w * dpr), h = Math.round(sz.h * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; return 2; }
    return 1;
  }
  function layer(canvas, scale) { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; const x = c.getContext('2d'); x.setTransform(scale, 0, 0, scale, 0, 0); return [c, x]; }

  // The frames: each new one (later than the newest) onto the end, the offset from this screen's clock to the table's set
  // from the newest (when it's ahead, or far behind), the oldest let go past `keep`.
  function inkFrames(frames, m, ok, keep, off) {
    for (const f of m.list) if (f && Number.isFinite(f.t) && ok(f) && (!frames.length || f.t > frames[frames.length - 1].t)) frames.push(f);
    if (!frames.length) return off;
    const newest = frames[frames.length - 1].t, cand = newest - performance.now();
    if (off === null || cand > off || cand < off - 2000) off = cand;
    if (frames.length > keep) frames.splice(0, frames.length - keep);
    return off;
  }
  function around(frames, T, out) {
    let i = frames.length - 1;
    while (i > 0 && frames[i].t > T) i--;
    const a = frames[i], b = frames[Math.min(frames.length - 1, i + 1)];
    out.a = a; out.b = b; out.u = b.t > a.t ? Math.max(0, Math.min(1, (T - a.t) / (b.t - a.t))) : 0;
    return out;
  }
  function events(frames, fxT, T, fn) {
    let last = fxT;
    for (const f of frames) {
      if (f.t <= fxT || f.t > T) continue;
      for (const e of f.e || []) fn(e);
      if (f.t > last) last = f.t;
    }
    return last;
  }

  // The carnival, in board units on ctx. o.calm: fewer bits; o.spread: how much longer than 700 ms a bit may live; o.cap: bits
  // kept at most; o.keep: pops kept at most; o.pop: { ms, rise, grow, growK, wobble, size, big, line } for the "+40"s;
  // o.flake: the plain confetti's rect; o.shout: { inn, bounce, line, half }.
  function effects(ctx, o) {
    const bits = [], pops = [], P = o.pop, F = o.flake, S = o.shout;
    const popFont = `900 ${P.size}px ${FONT}`, popBig = P.big ? `900 ${P.big}px ${FONT}` : popFont;
    function burst(x, y, n, speed, kind) {
      if (o.calm) n = Math.ceil(n / 4);
      for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s0 = speed * (0.4 + Math.random() * 0.8); bits.push({ x, y, vx: Math.cos(a) * s0, vy: Math.sin(a) * s0 - speed * 0.5, life: 0, max: 700 + Math.random() * o.spread, col: PARTY[i % PARTY.length], spin: Math.random() * 6, kind }); }
      if (bits.length > o.cap) bits.splice(0, bits.length - o.cap);
    }
    function pop(x, y, text, col, big) { pops.push({ x, y, text, col, big, life: 0 }); if (pops.length > o.keep) pops.shift(); }
    // confetti (or petals 'p', sparks 's') falling, and the pops rising; the finished ones let go in place
    function confetti(dt) {
      const s = dt / 1000;
      let w = 0;
      for (let i = 0; i < bits.length; i++) {
        const q = bits[i];
        q.life += dt; q.vy += 520 * s; q.vx *= 0.985; q.x += q.vx * s; q.y += q.vy * s; q.spin += s * 9;
        const f = 1 - q.life / q.max;
        if (f > 0) {
          ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.spin); ctx.globalAlpha = Math.min(1, f * 1.6); ctx.fillStyle = q.col;
          if (q.kind === 'p') { ctx.beginPath(); ctx.ellipse(0, 0, 4, 2, 0, 0, 7); ctx.fill(); }       // petals
          else if (q.kind === 's') { ctx.fillRect(-1, -3, 2, 6); ctx.fillRect(-3, -1, 6, 2); }       // sparks
          else ctx.fillRect(F[0], F[1], F[2], F[3]);       // confetti
          ctx.restore();
        }
        if (q.life < q.max) bits[w++] = q;
      }
      bits.length = w;
      w = 0;
      for (let i = 0; i < pops.length; i++) {
        const p = pops[i];
        p.life += dt; const f = p.life / P.ms;
        if (f < 1) {
          const sc = 1 + P.grow * Math.sin(Math.min(1, f * P.growK) * Math.PI);
          ctx.save(); ctx.translate(P.wobble ? p.x + Math.sin(p.life / 60) * 2 : p.x, p.y - P.rise * f); ctx.scale(sc, sc); ctx.globalAlpha = f > 0.7 ? (1 - f) / 0.3 : 1;
          ctx.font = p.big ? popBig : popFont; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.lineWidth = P.line; ctx.strokeStyle = INK; ctx.strokeText(p.text, 0, 0); ctx.fillStyle = p.col; ctx.fillText(p.text, 0, 0);
          ctx.restore();
        }
        if (p.life < P.ms) pops[w++] = p;
      }
      pops.length = w;
    }
    // a shout at (x, y), t of the way through (0..1): it bounces in, turned by rot, and fades at the end; cols: its gradient
    function shoutText(text, t, x, y, rot, size, cols) {
      const inn = Math.min(1, t * S.inn), bounce = 1 + Math.sin(inn * Math.PI) * S.bounce, out = t > 0.8 ? (1 - t) / 0.2 : 1;
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(inn * bounce, inn * bounce); ctx.globalAlpha = out;
      ctx.font = `900 ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = S.line; ctx.strokeStyle = INK; ctx.strokeText(text, 0, 0);
      const g = ctx.createLinearGradient(-S.half, 0, S.half, 0); cols.forEach((c, i) => g.addColorStop(i / (cols.length - 1), c));
      ctx.fillStyle = g; ctx.fillText(text, 0, 0);
      ctx.restore();
    }
    // chasing bulbs at pts ([x, y] each, made once): every `every`th one lit, moving on with step; colOf(i): a lit one's colour
    function bulbs(pts, step, every, colOf, glow, r, offCol) {
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i][0], y = pts[i][1], on = (i + step) % every === 0, col = on ? colOf(i) : offCol;
        if (on) { ctx.globalAlpha = 0.35; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, glow, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      }
    }
    return { burst, pop, confetti, shoutText, bulbs };
  }

  window.driftCabinet = Object.freeze({ fit, layer, inkFrames, around, events, effects });
})();
