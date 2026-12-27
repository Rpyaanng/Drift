/* Drift — the Pachinko scene's machine (docs/plans/pachinko.md). It only draws: the rules and the balls are in pachinko.js,
   run in main.js alone or on the hub with friends. What it gets is the machine as you see it (view) and the balls as frames
   (ink: every 1/30 s, each ball's place). Your moves go back through send({ op, ... }), which app.js passes on.
     const t = window.driftPachinko(holder, send, { face, me })   t.view(v, mode)   t.ink({ rev, from, list })   t.note(text)   t.colors(...)   t.box()
   The cabinet is in the middle: the board on a canvas (pins, rails, pockets, the balls), the reels in its window over it.
   Hold the mouse down on the machine (or Hold in the bar) to send balls up the lane; the dial sets how hard, and so where
   they drop: just beside the window is where the start pocket is likeliest. Everyone at the machine fires into the same pins,
   each ball in its owner's colour. Names come from the hub, so they're put in with textContent, never as markup. */
(() => {
  const B = window.driftPachinkoBoard;
  const LAG = 160;       // ms the balls are drawn behind the newest frame, so a late one doesn't make them stutter (main.js PA_LAG)
  const { el, fmt, btn, mix, hexA, PARTY } = window.driftKit;       // (renderer/game-kit.js)
  const CAB = window.driftCabinet;       // (renderer/cabinet-fx.js)
  const roll = window.driftRoll;
  // The reels' symbols (pachinko.js SYMBOLS), drawn flat on a 40 × 40 box. The cat and the seven are the big ones.
  const SYM = {
    cat: '<path d="M8 33c0-9 4-15 12-15s12 6 12 15z" class="f"/><path d="M9 21l2-13 8 8zM31 21l-2-13-8 8z" class="f"/><circle cx="15.5" cy="25" r="1.8" class="i"/><circle cx="24.5" cy="25" r="1.8" class="i"/><path d="M18.6 28.6h2.8L20 30.2z" class="i"/>',
    moon: '<path d="M26 7a13 13 0 1 0 7 21A11 11 0 0 1 26 7z" class="f"/>',
    wave: '<path d="M5 25c5-8 10-8 15 0s10 8 15 0" class="s"/><path d="M5 16c5-8 10-8 15 0s10 8 15 0" class="s o"/>',
    star: '<path d="M20 5l4.4 9.6 10.4 1.2-7.8 7 2.2 10.3L20 27.9l-9.2 5.2L13 22.8l-7.8-7 10.4-1.2z" class="f"/>',
    note: '<path d="M16 9l14-3v19" class="s"/><path d="M16 9v20" class="s"/><ellipse cx="12.5" cy="29.5" rx="4.5" ry="3.6" class="f"/><ellipse cx="26.5" cy="25.5" rx="4.5" ry="3.6" class="f"/>',
    bell: '<path d="M20 6c-6 0-9 5-9 11v7l-3 4h24l-3-4v-7c0-6-3-11-9-11z" class="f"/><circle cx="20" cy="31.5" r="3" class="f"/>',
    seven: '<path d="M9 8h22l-11 25" class="s b"/><path d="M14 20h12" class="s"/>',
  };
  const NAMES = ['cat', 'moon', 'wave', 'star', 'note', 'bell', 'seven'];
  const symSvg = (k) => `<svg viewBox="0 0 40 40" class="paSym ${NAMES[k] || ''}" aria-hidden="true">${SYM[NAMES[k]] || ''}</svg>`;

  window.driftPachinko = (holder, send, opts = {}) => {
    holder.innerHTML = '';
    const lampEl = el('div', 'bjLamp'), cab = el('div', 'paCab'), bar = el('div', 'bjBar'), noteEl = el('div', 'bjNote'), boardEl = el('div', 'bjBoard');
    const side = el('div', 'paSide'), players = el('div', 'paPlayers');
    holder.append(lampEl, cab, side, players, bar, noteEl, boardEl);
    const glass = el('div', 'paGlass'), canvas = el('canvas', 'paCanvas');
    const win = el('div', 'paWin'), reelsEl = el('div', 'paReels'), winLine = el('div', 'paWinLine'), lights = el('div', 'paLights');
    const reelEls = [0, 1, 2].map(() => { const r = el('div', 'paReel'); r.append(el('div', 'paStrip')); reelsEl.append(r); return r; });
    win.append(reelsEl, winLine);
    const pct = (v, of) => (v / of * 100) + '%';
    Object.assign(win.style, { left: pct(B.WIN.x + 12, B.W), top: pct(B.WIN.y + 40, B.H), width: pct(B.WIN.w - 24, B.W), height: pct(B.WIN.h - 56, B.H) });
    Object.assign(lights.style, { left: pct(B.WIN.x, B.W), top: pct(B.WIN.y + B.WIN.h + 4, B.H), width: pct(B.WIN.w, B.W) });
    for (let i = 0; i < 8; i++) lights.append(el('i'));
    const trim = el('div', 'paTrim'), brand = el('div', 'paBrand');
    brand.innerHTML = window.driftMark || ''; brand.append(el('span', '', 'DRIFT PACHINKO'));       // (fixed markup: Drift's mark, from renderer/blackjack.js)
    glass.append(canvas, win, lights);
    cab.append(trim, brand, glass);
    const sign = el('div', 'bjSign paSign'); sign.append(el('div', 'bjMode'), el('div', 'bjLimits'));
    const payList = el('div', 'paPays'), hotEl = el('div', 'paHot'), histEl = el('div', 'paHist'), feverEl = el('div', 'paFever');
    side.append(sign, feverEl, payList, hotEl, histEl);

    let v = null, mode = '', got = 0, noteTimer = 0, colorOf = () => '#9fe3c8', selfColor = '#22c08a', look = {};
    let power = 60, holding = false, powerSent = 60;
    const me = () => (v && v.you >= 0 ? v.seats[v.you] : null);
    const canPlay = () => { const m = me(); return !!(m && !m.outMs && !m.left && m.chips >= (v.cost || 1)); };
    // With two or more at the machine, each seat's balls are a colour of their own (the same on every screen, and far apart, so
    // you can tell whose is whose at a glance); alone, yours are chrome in your colour.
    const SEAT_COLORS = ['#ff4f6d', '#3aa8ff', '#ffc531', '#3fd68a', '#b46bff', '#ff8a3a', '#2fe0e0', '#ff7ad9'];
    const shared = () => !!(v && v.seats.filter(Boolean).length >= 2);
    const colorFor = (i) => (shared() && i >= 0 ? SEAT_COLORS[i % SEAT_COLORS.length] : v && i === v.you ? selfColor : colorOf((v && v.seats[i] || {}).name || ''));

    const roster = el('div', 'paRoster'), skill = el('div', 'paSkill'), keys = el('div', 'paKeys');
    const charge = el('span'), streak = el('span'), best = el('b'), meter = el('div', 'paMeter'), hint = el('div', 'paSmall');
    const status = el('div', 'paRow'), score = el('div', 'paRow');
    status.append(el('b', '', 'Nudge'), charge);
    score.append(streak, best);
    const left = btn('← A', 'paPush', () => nudge(-1)), right = btn('D →', 'paPush', () => nudge(1));
    left.title = 'Nudge your balls left (A)'; right.title = 'Nudge your balls right (D)';
    keys.append(left, right);
    keys.addEventListener('mousedown', (e) => e.stopPropagation()); // Keep the room menu closed.
    skill.append(status, keys, score, meter, hint);
    players.append(roster, skill);
    const remaining = (ms) => Math.max(0, ms - (Date.now() - got));
    function nudge(dir) {
      const m = me();
      if (!m || m.left || !v.nudgeMs || remaining(m.nudgeLeft)) return;
      send({ op: 'move', m: { do: 'nudge', amount: dir } });
    }
    const setLabel = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    function skillDraw() {
      const m = me();
      skill.hidden = !m || m.left || !v.nudgeMs;
      if (skill.hidden) return;
      const wait = remaining(m.nudgeLeft), time = remaining(m.streakLeft);
      if (left.disabled !== (wait > 0)) left.disabled = right.disabled = wait > 0;
      setLabel(charge, wait ? (Math.ceil(wait / 100) / 10).toFixed(1) + ' s' : 'Ready');
      setLabel(streak, 'Streak · ' + (time ? m.streak : 0));
      setLabel(best, 'Best ' + m.best);
      meter.style.setProperty('--time', (100 * time / v.streakMs) + '%');
      setLabel(hint, `Tap A or D to steer your balls on the pins. Link trampoline saves and pocket hits within ${v.streakMs / 1000}s for a streak.`);
    }

    // ---------- the handle: hold to send balls, the dial for how hard ----------
    function hold(on) {
      if (on && !canPlay()) { if (me() && me().outMs) note('Out of chips for a moment'); return; }
      if (on === holding) return;
      holding = on;
      send({ op: 'move', m: on ? { do: 'hold', amount: power } : { do: 'let go' } });
      powerSent = power;
      holder.classList.toggle('holding', holding);
      controls();
    }
    function setPower(p) {
      power = Math.max(0, Math.min(100, Math.round(p)));
      const dial = bar.querySelector('.paDial input'); if (dial) { if (+dial.value !== power) dial.value = String(power); dial.style.setProperty('--fill', power + '%'); }
      const lab = bar.querySelector('.paDial b'); if (lab) lab.textContent = String(power);
      aimDraw();
      clearTimeout(setPower.t);
      setPower.t = setTimeout(() => { if (power !== powerSent && me()) { powerSent = power; send({ op: 'move', m: { do: 'power', amount: power } }); } }, 250);       // (when it's settled: the hub counts moves)
    }
    const capture = (node, e) => { try { node.setPointerCapture(e.pointerId); } catch { /* (no such pointer: held without it) */ } };
    glass.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; capture(glass, e); hold(true); });
    const up = () => { keyHeld = false; hold(false); };
    glass.addEventListener('pointerup', up); glass.addEventListener('pointercancel', up); glass.addEventListener('lostpointercapture', up);
    cab.addEventListener('wheel', (e) => { if (!me()) return; e.preventDefault(); setPower(power + (e.deltaY < 0 ? 2 : -2)); }, { passive: false });
    // Keyboard controls: hold Space, Enter, or Down Arrow to shoot balls; Left/Right arrows adjust power
    let keyHeld = false;
    const typing = (t) => !!(t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable));
    const isShootKey = (k) => k === ' ' || k === 'Enter' || k === 'ArrowDown';
    addEventListener('keydown', (e) => {
      if (holder.inert || !holder.classList.contains('on') || !v || !me() || typing(e.target) || document.querySelector('#panel.open.show')) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && v.nudgeMs && /^[ad]$/i.test(e.key)) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) nudge(e.key.toLowerCase() === 'a' ? -1 : 1);
      } else if (isShootKey(e.key)) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) { keyHeld = true; hold(true); }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); e.stopImmediatePropagation();
        const step = e.shiftKey ? 5 : 2;
        setPower(power + (e.key === 'ArrowRight' ? step : -step));
      }
    }, true);
    addEventListener('keyup', (e) => {
      if (!isShootKey(e.key)) return;
      if (keyHeld) { e.preventDefault(); e.stopImmediatePropagation(); keyHeld = false; hold(false); }
    }, true);
    addEventListener('blur', up);

    // ---------- the board, drawn once (pins, rails, pockets) and again when the colours or the size change ----------
    const ctx = canvas.getContext('2d');
    let still = null, scale = 1, aim = null;
    function size() {
      const k = CAB.fit(canvas, glass);
      if (!k) return false;
      if (k === 2) { still = null; sprites.clear(); }
      scale = canvas.width / B.W;
      return true;
    }
    // The look: a carnival. The board is two pictures drawn once (the painted face behind, and the chrome, brass and pockets in
    // front), with what moves drawn between and over them each frame: sunburst rays turning behind the pins, a black hole
    // swirling at the drain, pins lighting up as balls hit them, tulips that bloom, a mouth for the gate that chomps in a
    // fever, a striped trampoline on springs, trails behind the balls, confetti and "+40"s where pockets pay, chasing bulbs
    // round the rim, googly eyes over the reels that watch your ball, and a "FEVER!!" right across the glass.
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;       // (no turning, shaking or showers)
    const boardPath = (c) => { c.beginPath(); c.moveTo(B.ARC.x - B.ARC.r, B.ARC.y); c.arc(B.ARC.x, B.ARC.y, B.ARC.r, Math.PI, 0); c.lineTo(B.LANE.out, B.H); c.lineTo(B.ARC.x - B.ARC.r, B.H); c.closePath(); };
    const roofY = B.roofY;       // (the window's roof, as the board has it)
    let back = null, rayLayer = null, bhGrad = null, petalGrad = null;
    const layer = () => CAB.layer(canvas, scale);
    function paintStill() {
      const acc = look['--bjAccent'] || '#22c08a', hi = look['--bjHi'] || '#f6e7b0', dark = look['--bjDark'] || '#101018';
      // ---- behind: the painted face, deep and bright at once ----
      let c;
      [back, c] = layer();
      const g = c.createLinearGradient(0, 0, 0, B.H);
      g.addColorStop(0, mix(mix(dark, '#5a2a8a', 0.55), '#ffffff', 0.06)); g.addColorStop(0.55, mix(dark, '#1a3a6a', 0.5)); g.addColorStop(1, mix(dark, '#000000', 0.35));
      c.fillStyle = g; boardPath(c); c.fill();
      c.save(); boardPath(c); c.clip();
      const glow = c.createRadialGradient(300, 330, 40, 300, 330, 380); glow.addColorStop(0, hexA(hi, 0.28)); glow.addColorStop(0.4, hexA(acc, 0.12)); glow.addColorStop(1, hexA(acc, 0));
      c.fillStyle = glow; c.fillRect(0, 0, B.W, B.H);
      for (let y = 20, r = 0; y < B.H; y += 30, r++) for (let x = r % 2 ? 15 : 30; x < B.W; x += 30) { c.fillStyle = hexA(r % 3 ? hi : acc, 0.06); c.beginPath(); c.arc(x, y, 3.2, 0, 7); c.fill(); }       // polka dots
      const star = (x, y, rr, col) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? rr * 0.45 : rr; c.lineTo(x + q * Math.cos(a), y + q * Math.sin(a)); } c.closePath(); c.fill(); };
      for (const [x, y, rr, col] of [[70, 420, 14, '#ffd84a'], [528, 470, 11, '#ff6fb5'], [96, 610, 9, '#6fe8ff'], [512, 640, 13, '#b98cff'], [150, 250, 10, '#ff6fb5'], [452, 240, 12, '#ffd84a'], [60, 790, 10, '#6fe8ff'], [540, 800, 9, '#ffd84a']]) star(x, y, rr, hexA(col, 0.22));
      c.restore();
      // pre-rendered sunburst rays (non-fever), rotated cheaply each frame
      const rs = Math.min(768, Math.ceil(1400 * scale));
      rayLayer = document.createElement('canvas'); rayLayer.width = rayLayer.height = rs;
      const rc = rayLayer.getContext('2d'), rsc = rs / 1400;
      rc.translate(rs / 2, rs / 2); rc.scale(rsc, rsc);
      for (let i = 0; i < 18; i++) {
        const a0 = (i / 18) * Math.PI * 2, a1 = a0 + Math.PI / 18;
        rc.fillStyle = hexA(i % 2 ? acc : hi, 0.07);
        rc.beginPath(); rc.moveTo(0, 0); rc.arc(0, 0, 700, a0, a1); rc.closePath(); rc.fill();
      }
      if (!bhGrad) { bhGrad = ctx.createRadialGradient(300, B.DRAIN.y + 4, 2, 300, B.DRAIN.y + 4, 46); bhGrad.addColorStop(0, '#000'); bhGrad.addColorStop(0.6, 'rgba(40,0,70,.85)'); bhGrad.addColorStop(1, 'rgba(120,40,200,0)'); }
      if (!petalGrad) { petalGrad = ctx.createLinearGradient(0, -20, 0, 0); petalGrad.addColorStop(0, '#ff9ccc'); petalGrad.addColorStop(1, '#e0246e'); }
      // ---- in front: chrome rails, the window's frame, the pockets, brass pins ----
      [still, c] = layer();
      c.lineCap = 'round'; c.lineJoin = 'round';
      for (const [w, col] of [[6, 'rgba(0,0,0,.55)'], [4, '#9aa3b5'], [1.6, '#ffffff']]) { c.strokeStyle = col; c.lineWidth = w; for (const q of B.segs) { c.beginPath(); c.moveTo(q[0], q[1]); c.lineTo(q[2], q[3]); c.stroke(); } }
      // the window: a thick frame, striped like a circus tent, round its arch
      c.beginPath(); c.moveTo(B.WIN.x - 7, B.WIN.y + B.WIN.h + 5);
      for (let i = 0; i <= 24; i++) { const f = i / 24; c.lineTo(B.WIN.x - 7 + f * (B.WIN.w + 14), roofY(f) - 7); }
      c.lineTo(B.WIN.x + B.WIN.w + 7, B.WIN.y + B.WIN.h + 5); c.closePath();
      c.fillStyle = mix(dark, '#000000', 0.5); c.fill();
      c.save(); c.clip();
      for (let i = -12; i < 30; i++) { c.fillStyle = i % 2 ? hexA('#ff4f8b', 0.85) : hexA('#fff3d6', 0.9); c.beginPath(); c.moveTo(B.WIN.x - 20 + i * 16, B.WIN.roof - 30); c.lineTo(B.WIN.x - 4 + i * 16, B.WIN.roof - 30); c.lineTo(B.WIN.x - 44 + i * 16, B.WIN.y + B.WIN.h + 30); c.lineTo(B.WIN.x - 60 + i * 16, B.WIN.y + B.WIN.h + 30); c.fill(); }
      c.restore();
      c.beginPath(); c.moveTo(B.WIN.x, B.WIN.y + B.WIN.h);
      for (let i = 0; i <= 24; i++) { const f = i / 24; c.lineTo(B.WIN.x + f * B.WIN.w, roofY(f)); }
      c.lineTo(B.WIN.x + B.WIN.w, B.WIN.y + B.WIN.h); c.closePath();
      c.fillStyle = '#07060c'; c.fill(); c.strokeStyle = hi; c.lineWidth = 2; c.stroke();
      // the start pocket: a little striped awning over a gold cup, its sign
      const S0 = B.START;
      c.fillStyle = '#ffcf3a'; c.strokeStyle = '#7a4b00'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(S0.x - S0.half - 2, S0.y - 4); c.lineTo(S0.x - S0.half + 2, S0.y + 13); c.lineTo(S0.x + S0.half - 2, S0.y + 13); c.lineTo(S0.x + S0.half + 2, S0.y - 4); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#1a1230'; c.fillRect(S0.x - S0.half + 2, S0.y - 2, (S0.half - 2) * 2, 4);
      c.save(); c.translate(S0.x, S0.y + 24); c.rotate(-0.06);
      c.fillStyle = '#ff4f8b'; c.strokeStyle = '#fff3d6'; c.lineWidth = 1.5; c.beginPath(); c.roundRect(-20, -7, 40, 14, 4); c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.font = '900 9px "Segoe UI Variable Display", "Segoe UI", system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('START!', 0, 0.5);
      c.restore();
      // the tulips' pots
      for (const t of B.TULIPS) { c.fillStyle = '#3fbf6a'; c.strokeStyle = '#124a26'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(t.x - t.half - 1, t.y + 2); c.lineTo(t.x - t.half + 2, t.y + 13); c.lineTo(t.x + t.half - 2, t.y + 13); c.lineTo(t.x + t.half + 1, t.y + 2); c.closePath(); c.fill(); c.stroke(); }
      // the pins: brass
      for (const p of B.pins) {
        c.fillStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(p[0] + 0.9, p[1] + 1.3, B.PIN, 0, 7); c.fill();
        const pg = c.createRadialGradient(p[0] - 0.8, p[1] - 0.8, 0.2, p[0], p[1], B.PIN); pg.addColorStop(0, '#fff8de'); pg.addColorStop(0.45, '#e5bd5c'); pg.addColorStop(1, '#7c5a1c');
        c.fillStyle = pg; c.beginPath(); c.arc(p[0], p[1], B.PIN, 0, 7); c.fill();
      }
    }
    // a ball in each colour, drawn once: chrome with its owner's colour round it (alone), or a glossy ball in its seat's colour
    // (two or more at the machine), and a hard highlight
    const sprites = new Map();
    function ballSprite(col, solid) {
      const key = (solid ? 's' : 'c') + col;
      let s = sprites.get(key); if (s) return s;
      const r = B.BALL * scale, pad = Math.ceil(4 * scale), n = Math.ceil(r * 2 + pad * 2);
      s = document.createElement('canvas'); s.width = s.height = n;
      const c = s.getContext('2d'), m = n / 2;
      const halo = c.createRadialGradient(m, m, r * 0.8, m, m, r + pad); halo.addColorStop(0, hexA(col, 0.8)); halo.addColorStop(1, hexA(col, 0));
      c.fillStyle = halo; c.beginPath(); c.arc(m, m, r + pad, 0, 7); c.fill();
      const g = c.createRadialGradient(m - r * 0.35, m - r * 0.4, r * 0.05, m, m, r);
      if (solid) { g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, mix(col, '#ffffff', 0.35)); g.addColorStop(0.75, col); g.addColorStop(1, mix(col, '#10121a', 0.55)); }
      else { g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, mix('#eef1f6', col, 0.15)); g.addColorStop(0.8, mix('#a3abbb', col, 0.3)); g.addColorStop(1, mix('#4a505c', col, 0.35)); }
      c.fillStyle = g; c.beginPath(); c.arc(m, m, r, 0, 7); c.fill();
      c.fillStyle = 'rgba(255,255,255,.9)'; c.beginPath(); c.ellipse(m - r * 0.35, m - r * 0.42, r * 0.28, r * 0.17, -0.6, 0, 7); c.fill();
      sprites.set(key, s);
      return s;
    }
    // pins near a ball light up and fade (found through a flat integer grid of the pins, as the table finds them)
    const PGW = Math.ceil(B.W / 20) + 2, PGH = Math.ceil(B.H / 20) + 2, PG = new Array(PGW * PGH);
    B.pins.forEach((p, i) => {
      const gx = Math.max(0, Math.min(PGW - 1, Math.floor(p[0] / 20))), gy = Math.max(0, Math.min(PGH - 1, Math.floor(p[1] / 20))), idx = gy * PGW + gx;
      if (!PG[idx]) PG[idx] = [];
      PG[idx].push(i);
    });
    const lit = new Map();       // pin -> brightness 0..1
    function touch(x, y) {
      const cx = Math.floor(x / 20), cy = Math.floor(y / 20);
      for (let dy = -1; dy <= 1; dy++) {
        const gy = cy + dy; if (gy < 0 || gy >= PGH) continue;
        const row = gy * PGW;
        for (let dx = -1; dx <= 1; dx++) {
          const gx = cx + dx; if (gx < 0 || gx >= PGW) continue;
          const cell = PG[row + gx]; if (!cell) continue;
          for (let k = 0; k < cell.length; k++) {
            const i = cell[k], p = B.pins[i];
            if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < 100) lit.set(i, 1);
          }
        }
      }
    }
    // confetti, sparks and "+40"s, in board units
    let fxT = 0, feverAt = 0, reachAt = 0;
    const { burst, pop, confetti, shoutText, bulbs: bulbRow } = CAB.effects(ctx, { calm, spread: 700, cap: 600, keep: 30, flake: [-3, -1.5, 6, 3],
      pop: { ms: 1100, rise: 46, grow: 0.5, growK: 4, wobble: true, size: 17, line: 4 }, shout: { inn: 5, bounce: 0.35, line: 12, half: 200 } });

    // ---------- the balls: frames from the table, drawn LAG behind the newest, each ball between the two around now ----------
    let frames = [], off = null, raf = 0, lastTs = 0;
    const okFrame = (f) => Array.isArray(f.b), AT = { a: null, b: null, u: 0 };
    function ink(m) {
      if (!m || !Array.isArray(m.list)) return;
      if (!m.list.length && m.from === 0) { frames = []; off = null; fxT = 0; return; }
      off = CAB.inkFrames(frames, m, okFrame, 90, off);
      run();
    }
    // what happened since the last frame drawn: bursts and "+40"s where the pockets paid
    function happen(e) {
      const x = Number.isFinite(e[2]) ? e[2] : null, y = Number.isFinite(e[3]) ? e[3] : null, col = colorFor(e[1]);
      if (e[0] === 'b') {
        bumperHits.set(x, performance.now());
        burst(x, y, 6, 150, 's');
        return;
      }
      if (e[0] === 'j') {
        if (!calm) kicks.push({ x, y, dir: e[4], col, at: performance.now() });
        return;
      }
      if (e[1] === v.you && e[4] >= 2) {
        pop(x, y - 38, `${e[4]} streak!`, '#ffd84a');
        if (e[4] % 5 === 0) burst(x, y, 36, 320, 's');
      }
      if (e[0] === 's') { burst(x ?? B.START.x, y ?? B.START.y, 26, 260, 'c'); pop(x ?? B.START.x, (y ?? B.START.y) - 14, `+${v.pays.start}`, col); }
      else if (e[0] === 'u') { burst(x ?? 300, y ?? 650, 16, 200, 'p'); pop(x ?? 300, (y ?? 650) - 14, `+${v.pays.tulip}`, col); }
      else if (e[0] === 'g') { burst(x ?? 300, y ?? B.GATE.y, 30, 320, 'c'); pop(x ?? 300, (y ?? B.GATE.y) - 18, `+${v.pays.gate}`, col); }
      else if (e[0] === 't' && x !== null) burst(x, y + 4, 6, 120, 's');
      else if (e[0] === 'r') {
        burst(x, y, 12, 180, 'p');
        if (e[5]) {
          pop(Math.max(90, Math.min(490, x)), y - 12, 'Tulips open!', '#72ffdf');
          for (const t of B.TULIPS) burst(t.x, t.y, 12, 160, 'p');
        }
      }
    }
    const nextMap = new Map(), kicks = [];
    function drawKicks(now) {
      for (let i = kicks.length - 1; i >= 0; i--) {
        const k = kicks[i], age = Math.max(0, now - k.at) / 320;
        if (age >= 1) { kicks.splice(i, 1); continue; }
        ctx.save(); ctx.translate(k.x + k.dir * age * 38, k.y - age * 10); ctx.scale(k.dir, 1);
        ctx.globalAlpha = 1 - age;
        ctx.beginPath();
        for (const x of [-9, 0]) { ctx.moveTo(x, -7); ctx.lineTo(x + 7, 0); ctx.lineTo(x, 7); }
        ctx.lineWidth = 6; ctx.strokeStyle = '#121321'; ctx.stroke();
        ctx.lineWidth = 3; ctx.strokeStyle = k.col; ctx.stroke();
        ctx.restore();
      }
    }
    let lastTouchFrame = null;
    function frame(ts) {
      raf = 0;
      if (!holder.classList.contains('on') || !v) return;
      const df = window.driftFrame;
      if (df && df.covered()) { lastTs = 0; return; }
      const cap = df ? df.fps() : 0;
      if (cap > 0 && lastTs && ts - lastTs < (1000 / cap) - 2) { raf = requestAnimationFrame(frame); return; }
      if (!size()) { raf = requestAnimationFrame(frame); return; }
      if (!still) paintStill();
      if (lastTs && off !== null) off -= (ts - lastTs) * 0.01;       // (drifting back a touch, so a fresh frame sets it again)
      const dt = Math.min(100, lastTs ? ts - lastTs : 16);
      lastTs = ts;
      const now = performance.now(), fever = !!(v && v.fever);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(back, 0, 0);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      rays(now, fever);
      blackHole(now);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(still, 0, 0);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      pinGlow(dt);
      dynamic(now, off === null ? Date.now() : now + off - LAG);
      let balls = [];
      if (off !== null && frames.length) {
        const T = now + off - LAG;
        const { a, b, u } = CAB.around(frames, T, AT);
        nextMap.clear();
        for (let k = 0; k < b.b.length; k += 4) nextMap.set(b.b[k], k);
        // the trampoline where the table had it then, the mat dipping just after something lands on it
        // (past the newest frame, the table has stopped sending them while nothing's in play: the same board works it out here)
        const px = T > frames[frames.length - 1].t + 100 || !Number.isFinite(a.p) ? B.trampAt(T).x : (a.p + ((Number.isFinite(b.p) ? b.p : a.p) - a.p) * u) / 2;
        let dip = 0;
        for (let k = frames.length - 1; k >= 0 && frames[k].t > T - 160; k--) if (frames[k].t <= T && frames[k].e && frames[k].e.some((e) => e[0] === 't')) { dip = 1 - (T - frames[k].t) / 160; break; }
        trampoline(px, dip, now);
        fxT = CAB.events(frames, fxT, T, happen);       // (what happened since the last frame drawn)
        const doTouch = a !== lastTouchFrame;
        lastTouchFrame = a;
        for (let k = 0; k < a.b.length; k += 4) {
          let x = a.b[k + 2] / 2, y = a.b[k + 3] / 2;
          const j = nextMap.get(a.b[k]);
          if (j !== undefined && u > 0) { const x2 = b.b[j + 2] / 2, y2 = b.b[j + 3] / 2; if (Math.abs(x2 - x) + Math.abs(y2 - y) < 60) { x += (x2 - x) * u; y += (y2 - y) * u; } }
          balls.push({ id: a.b[k], seat: a.b[k + 1], x, y });
          if (doTouch) touch(x, y);
        }
        if (frames.length > 2 && frames[1].t < T - 1500) frames.shift();
      }
      trails(balls);
      drawKicks(now);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const solid = shared();
      for (const q of balls) { const s = ballSprite(colorFor(q.seat), solid); ctx.drawImage(s, q.x * scale - s.width / 2, q.y * scale - s.height / 2); }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      confetti(dt);
      bulbs(now, fever);
      eyes(now, balls, fever);
      shout(now);
      raf = requestAnimationFrame(frame);
    }
    // sunburst rays from the window, turning (fast and in every colour in a fever)
    function rays(now, fever) {
      const turn = calm ? 0 : now / (fever ? 900 : 9000);
      ctx.save(); boardPath(ctx); ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      if (!fever && rayLayer) {
        ctx.translate(300, 330); ctx.rotate(turn);
        ctx.drawImage(rayLayer, -700, -700, 1400, 1400);
      } else {
        const n = 18;
        for (let i = 0; i < n; i++) {
          const a0 = turn + (i / n) * Math.PI * 2, a1 = a0 + Math.PI / n;
          ctx.fillStyle = `hsla(${(i * 40 + now / 8) % 360}, 90%, 60%, .16)`;
          ctx.beginPath(); ctx.moveTo(300, 330); ctx.arc(300, 330, 900, a0, a1); ctx.closePath(); ctx.fill();
        }
      }
      ctx.restore();
    }
    // the drain: a black hole, swirling
    function blackHole(now) {
      const x = 300, y = B.DRAIN.y + 4, t = calm ? 0 : now / 700;
      ctx.fillStyle = bhGrad; ctx.beginPath(); ctx.ellipse(x, y, 46, 16, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(190,140,255,.5)'; ctx.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) { ctx.beginPath(); for (let s = 0; s < 1; s += 0.05) { const a = t + k * 2.1 + s * 5, r = 40 * (1 - s); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.34); } ctx.stroke(); }
    }
    function pinGlow(dt) {
      if (!lit.size) return;
      const hi = look['--bjHi'] || '#f6e7b0', k = Math.exp(-dt / 260);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const [i, b] of lit) {
        const p = B.pins[i];
        ctx.fillStyle = hexA(hi, 0.55 * b); ctx.beginPath(); ctx.arc(p[0], p[1], B.PIN + 5 * b, 0, 7); ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${0.9 * b})`; ctx.beginPath(); ctx.arc(p[0], p[1], B.PIN * 0.8, 0, 7); ctx.fill();
        if (b * k < 0.04) lit.delete(i); else lit.set(i, b * k);
      }
      ctx.restore();
    }
    const tracks = new Map();       // ball id -> its last places, for a trail
    function trails(balls) {
      const seen = new Set();
      const m = me(), gold = m && m.streak >= 3 && remaining(m.streakLeft) > 0;
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (const q of balls) {
        seen.add(q.id);
        const tr = tracks.get(q.id) || []; tr.push([q.x, q.y]); if (tr.length > 9) tr.shift(); tracks.set(q.id, tr);
        const col = gold && q.seat === v.you ? '#ffbd32' : colorFor(q.seat);
        for (let i = 1; i < tr.length; i++) { if (Math.abs(tr[i][0] - tr[i - 1][0]) + Math.abs(tr[i][1] - tr[i - 1][1]) > 40) continue; ctx.strokeStyle = hexA(col, (i / tr.length) * 0.5); ctx.lineWidth = B.BALL * 1.6 * (i / tr.length); ctx.beginPath(); ctx.moveTo(tr[i - 1][0], tr[i - 1][1]); ctx.lineTo(tr[i][0], tr[i][1]); ctx.stroke(); }
      }
      ctx.restore();
      for (const id of [...tracks.keys()]) if (!seen.has(id)) tracks.delete(id);
    }
    // chasing bulbs round the rim and the window's arch (in a fever: every colour, strobing); where they go worked out once
    const RIM = [], ARCH = [];
    for (let i = 0, n = 46; i <= n; i++) { const a = Math.PI + (i / n) * Math.PI; RIM.push([B.ARC.x + (B.ARC.r - 10) * Math.cos(a), B.ARC.y + (B.ARC.r - 10) * Math.sin(a)]); }
    for (let i = 0; i <= 14; i++) { const f = i / 14; ARCH.push([B.WIN.x + f * B.WIN.w, roofY(f) - 4]); }
    let bulbNow = 0, bulbFever = false;
    const rimCol = (i) => (bulbFever ? `hsl(${(i * 25 + bulbNow / 5) % 360},100%,65%)` : i % 2 ? '#ffd84a' : '#ff6fb5');
    const archCol = (i) => (bulbFever ? `hsl(${(i * 40 + bulbNow / 4) % 360},100%,65%)` : '#fff3d6');
    function bulbs(now, fever) {
      const step = Math.floor(now / (fever ? 70 : 220));
      bulbNow = now; bulbFever = fever;
      bulbRow(RIM, step, 3, rimCol, 6, 2.4, 'rgba(255,255,255,.18)');
      bulbRow(ARCH, step, 2, archCol, 6, 2.4, 'rgba(255,255,255,.18)');
    }
    // googly eyes in the window's arch: they follow your newest ball (anyone's, if you have none), blink now and then, and
    // spin round in a fever
    let blinkAt = 0;
    function eyes(now, balls, fever) {
      const mineB = balls.filter((q) => q.seat === (v ? v.you : -1)), target = (mineB.length ? mineB : balls).reduce((a, q) => (!a || q.id > a.id ? q : a), null);
      if (now > blinkAt + 4200) blinkAt = now + Math.random() * 2000;
      const blink = now > blinkAt && now < blinkAt + 140;
      for (const ex of [266, 334]) {
        const ey = 214, r = 15;
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#1a1230'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(ex, ey, r, 0, 7); ctx.fill(); ctx.stroke();
        if (blink) { ctx.fillStyle = '#ff6fb5'; ctx.beginPath(); ctx.arc(ex, ey, r, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(ex - r + 2, ey); ctx.lineTo(ex + r - 2, ey); ctx.stroke(); continue; }
        let a, d = r - 7;
        if (fever && !calm) a = now / 90 + (ex > 300 ? Math.PI : 0);
        else if (target) a = Math.atan2(target.y - ey, target.x - ex);
        else { a = Math.PI / 2; d = 3; }
        const jig = calm ? 0 : Math.sin(now / 37 + ex) * 0.6;
        ctx.fillStyle = '#1a1230'; ctx.beginPath(); ctx.arc(ex + Math.cos(a) * d + jig, ey + Math.sin(a) * d, 6.5, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ex + Math.cos(a) * d - 2, ey + Math.sin(a) * d - 2, 1.8, 0, 7); ctx.fill();
      }
    }
    // "REACH!" and "FEVER!!" right across the glass, bouncing in
    function shout(now) {
      const f = feverAt && now - feverAt < 2600 ? (now - feverAt) / 2600 : -1, r = reachAt && now - reachAt < 1600 ? (now - reachAt) / 1600 : -1;
      if (f >= 0) shoutText('FEVER!!', f, 300, 560, -0.12 + Math.sin(now / 120) * 0.03, 92, PARTY.map((c, i) => `hsl(${(i * 60 + now / 3) % 360},100%,62%)`));
      else if (r >= 0) shoutText('REACH!', r, 300, 520, -0.12 + Math.sin(now / 120) * 0.03, 70, REACH);
    }
    const REACH = ['#ffd84a', '#ff6fb5', '#ffd84a'];
    const run = () => { if (!raf && !(window.driftFrame && window.driftFrame.covered())) raf = requestAnimationFrame(frame); };
    if (window.driftFrame) window.driftFrame.onUncover(() => { if (holder.classList.contains('on') && v) run(); });
    // what moves on the board itself: the tulips blooming, the gate's mouth, where your shot will drop
    const tulipOpen = [1, 1], bumperHits = new Map();
    function obstacles(now, time) {
      ctx.save();
      const disc = (r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); };
      for (const p of B.BUMPERS) {
        ctx.save(); ctx.translate(p.x, p.y);
        const hit = Math.max(0, 1 - (now - (bumperHits.get(p.x) ?? -1000)) / 300);
        const neon = p.y < 400 ? '#ff588a' : '#ffbc36';
        if (hit && !calm) { ctx.globalAlpha = hit; disc(p.r + 17 * (1 - hit), neon); ctx.globalAlpha = 1; }
        disc(p.r + 2, '#25132f'); disc(p.r, neon); disc(p.r - 3, '#722551'); disc(p.r - 6, hit ? '#fff' : neon);
        ctx.fillStyle = hit ? '#722551' : '#fff9cf'; ctx.beginPath();
        for (let j = 0; j < 10; j++) {
          const a = j * Math.PI / 5, r = (p.r - 8) * (j % 2 ? 0.48 : 1);
          ctx.lineTo(Math.sin(a) * r, -Math.cos(a) * r);
        }
        ctx.fill(); ctx.restore();
      }
      for (const p of B.ROTORS) {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(B.rotorAngle(p, time));
        ctx.strokeStyle = '#a0eaff55'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 6]);
        ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        for (const [width, color] of [[10, '#131429'], [7, '#28acc9'], [3, '#baffff']]) {
          ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(-p.r, 0); ctx.lineTo(p.r, 0); ctx.stroke();
        }
        disc(9, '#16152e'); disc(7, '#ffe28b'); disc(3, '#804430'); ctx.restore();
      }
      const bucket = B.BUCKET, w = bucket.half, ready = v.tulips.includes(false);
      ctx.translate(B.bucketAt(time), bucket.y);
      ctx.fillStyle = ready ? '#67ffda' : '#588e9a'; ctx.strokeStyle = '#112138'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-w, 0); ctx.lineTo(w, 0); ctx.lineTo(w - 10, 28); ctx.lineTo(10 - w, 28); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#101c33'; ctx.fillRect(-w + 3, 0, 2 * w - 6, 5);
      ctx.fillStyle = ready ? '#102634' : '#fff'; ctx.font = '900 16px "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('RESET', 0, 16); ctx.restore();
    }
    function dynamic(now, time) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      obstacles(now, time);
      (v.tulips || []).forEach((open, k) => {
        const t = B.TULIPS[k], o = tulipOpen[k] += ((open ? 1 : 0) - tulipOpen[k]) * 0.2, sway = calm ? 0 : Math.sin(now / 400 + k) * 0.06;
        for (const side of [-1, 1]) {       // two petals, swinging out as it opens (where the table's petals are)
          ctx.save(); ctx.translate(t.x + side * t.half, t.y - 2); ctx.rotate(side * (-0.65 + o * 1.3) + sway);
          ctx.fillStyle = petalGrad; ctx.strokeStyle = '#6a0d34'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(side * 9, -6, side * 7, -18, 0, -21); ctx.bezierCurveTo(-side * 4, -14, -side * 3, -5, 0, 0); ctx.fill(); ctx.stroke();
          ctx.restore();
        }
        if (o > 0.5) { ctx.fillStyle = hexA('#ffd84a', (o - 0.5) * 1.6); ctx.beginPath(); ctx.arc(t.x, t.y - 1, 3, 0, 7); ctx.fill(); }
        else { ctx.strokeStyle = '#fff1ce'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(t.x - 10, t.y - 3); ctx.lineTo(t.x + 10, t.y - 3); ctx.stroke(); }
      });
      mouth(now, !!(v.fever && v.fever.open));
      if (!frames.length) trampoline(B.trampAt(Date.now()).x, 0, now);       // (before any balls: still there)
      if (aim !== null && me()) {       // a mark on the rail: about where this power sends a ball over
        const a = Math.PI * (2 - aim), pulse = calm ? 1 : 0.7 + 0.3 * Math.sin(now / 160);
        ctx.strokeStyle = hexA(selfColor, 0.9 * pulse); ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(B.ARC.x, B.ARC.y, B.ARC.r - 8, a - 0.06, a + 0.06); ctx.stroke();
      }
    }
    // The gate is a big cartoon mouth. Shut, it's asleep: a lazy smile, with a "z" now and then (balls go straight past).
    // Open in a fever, it's wide, with teeth and a tongue, chomping.
    function mouth(now, open) {
      const G = B.GATE, cx = (G.x1 + G.x2) / 2, w = (G.x2 - G.x1) / 2, y = G.y + 4;
      if (!open) {
        ctx.strokeStyle = 'rgba(255,111,181,.55)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(cx - w * 0.7, y); ctx.quadraticCurveTo(cx, y + 10, cx + w * 0.7, y); ctx.stroke();
        if (!calm) { const z = (now % 3000) / 3000; ctx.globalAlpha = Math.sin(z * Math.PI) * 0.6; ctx.fillStyle = '#fff3d6'; ctx.font = '900 12px "Segoe UI Variable Display", "Segoe UI", system-ui'; ctx.fillText('z', cx + w * 0.75 + z * 12, y - 6 - z * 22); ctx.globalAlpha = 1; }
        return;
      }
      const chomp = calm ? 1 : 0.75 + 0.25 * Math.sin(now / 110), hgt = 22 * chomp;
      ctx.fillStyle = '#3a0018'; ctx.strokeStyle = '#ff4f8b'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(cx, y, w + 4, hgt, 0, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ff7aa8'; ctx.beginPath(); ctx.ellipse(cx, y + hgt * 0.55, w * 0.55, hgt * 0.4, 0, 0, 7); ctx.fill();       // the tongue
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 6; i++) { const x = cx - w * 0.75 + i * (w * 1.5 / 5); ctx.beginPath(); ctx.moveTo(x - 6, y - hgt + 3); ctx.lineTo(x + 6, y - hgt + 3); ctx.lineTo(x, y - hgt + 12); ctx.fill(); }       // teeth
      ctx.strokeStyle = 'rgba(255,216,74,.6)'; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) { const r = w + 10 + ((now / 8 + i * 14) % 42); ctx.globalAlpha = 1 - (r - w - 10) / 42; ctx.beginPath(); ctx.ellipse(cx, y, r, r * 0.45, 0, Math.PI, 0); ctx.stroke(); }       // "over here!"
      ctx.globalAlpha = 1;
    }
    // The trampoline at x: two coiled springs, a striped mat between hard ends (dip 0..1: just landed on)
    function trampoline(x, dip, now) {
      const T0 = B.TRAMP, y = T0.y, h = T0.half;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#c8ccd6'; ctx.lineWidth = 1.6;       // the springs, squashed as it takes a ball
      for (const sx of [x - h + 7, x + h - 7]) { ctx.beginPath(); for (let i = 0; i <= 8; i++) ctx.lineTo(sx + (i % 2 ? 4 : -4), y + 2 + dip * 3 + i * (12 - dip * 3) / 8); ctx.stroke(); }
      ctx.save();
      ctx.beginPath(); ctx.moveTo(x - h, y - 2.5); ctx.quadraticCurveTo(x, y - 2.5 + 10 * dip, x + h, y - 2.5); ctx.lineTo(x + h, y + 2.5); ctx.quadraticCurveTo(x, y + 2.5 + 10 * dip, x - h, y + 2.5); ctx.closePath();
      ctx.clip();
      for (let i = -2; i < 12; i++) { ctx.fillStyle = i % 2 ? '#ff4f8b' : '#fff3d6'; ctx.fillRect(x - h + i * 6 - ((now / 30) % 12), y - 6, 6, 22); }
      ctx.restore();
      ctx.fillStyle = '#ffd84a'; ctx.strokeStyle = '#7a4b00'; ctx.lineWidth = 1;
      for (const ex of [x - h, x + h]) { ctx.beginPath(); ctx.arc(ex, y, 3.4, 0, 7); ctx.fill(); ctx.stroke(); }
    }
    // where on the arc a ball at power p leaves it (measured from pachinko.js: soft ones drop beside the lane, hard ones far left)
    function aimDraw() { const p = power / 100; aim = Math.max(0.02, Math.min(0.98, p < 0.4 ? 0.05 + p / 0.4 * 0.25 : 0.3 + (p - 0.4) / 0.6 * 0.7)); }
    aimDraw();

    // ---------- the machine's state ----------
    function draw() {
      if (!v) { holder.classList.remove('live'); return; }
      holder.classList.add('live');
      if (v.board && v.board !== B.rev) note('This machine is from a different Drift: the balls may not match its pins. Update Drift to play it properly.');
      sign.firstChild.textContent = mode === 'hub' ? 'Room machine' : 'Just you';
      const n = v.seats.filter(Boolean).length;
      sign.lastChild.textContent = `${fmt(v.cost || 1)} chips a ball · ${n} at it`;
      reels();
      [...lights.children].forEach((d, i) => d.classList.toggle('on', i < v.spins));
      lights.title = v.spins ? `${v.spins} spin${v.spins === 1 ? '' : 's'} waiting` : '';
      const payKey = `${v.pays.start}:${v.pays.tulip}:${v.pays.gate}`;
      if (payList.dataset.k !== payKey) {
        payList.dataset.k = payKey;
        payList.replaceChildren(el('div', 'paHead', 'Pays'), row('Start pocket', `+${v.pays.start} and a spin`), row('Tulip', `+${v.pays.tulip}`), row('Gate (in a fever)', `+${v.pays.gate}`),
          el('div', 'paSmall', 'Each tulip closes after a catch. Land a ball in the moving RESET bucket to reopen both for everyone.'),
          el('div', 'paSmall', 'Three of a kind starts a fever. Fill the gate before time runs out to earn everyone a scene token. Sevens or the cat make the next spins luckier.'));
      }
      hotEl.classList.toggle('on', v.hot > 0); hotEl.textContent = v.hot > 0 ? `Hot! ${v.hot} lucky spin${v.hot === 1 ? '' : 's'} left` : '';
      feverDraw();
      playersDraw();
      board();
      controls();
      holder.classList.toggle('fever', !!v.fever);
      holder.classList.toggle('big', !!(v.fever && v.fever.big));
      run();
    }
    const row = (a, b) => { const r = el('div', 'paRow'); r.append(el('span', '', a), el('b', '', b)); return r; };
    let shownSpin = -1;
    function reels() {
      const s = v.spin, list = s ? s.reels : v.reels || [6, 0, 6];       // (before the first spin: seven, cat, seven)
      reelEls.forEach((r, i) => {
        const spinning = !!(s && s.spinning[i]);
        r.classList.toggle('spin', spinning);
        r.classList.toggle('reach', !!(s && s.reach && i === 2 && spinning));
        const k = list ? list[i] : null, strip = r.firstChild, key = spinning ? 'spin' : String(k);
        if (strip.dataset.k !== key) { strip.dataset.k = key; strip.innerHTML = spinning ? NAMES.map((_, j) => symSvg(j)).join('') + symSvg(0) : k === null || k === undefined ? '' : symSvg(k); }
      });
      win.classList.toggle('reach', !!(s && s.reach && s.spinning[2]));
      win.classList.toggle('won', !!(s && s.won) || !!v.fever);
      if (s && s.n !== shownSpin && !s.spinning[2]) shownSpin = s.n;
      winLine.textContent = v.fever ? (v.fever.open ? `ROUND ${v.fever.round}/${v.fever.rounds} · ${v.fever.balls}/${v.fever.roundBalls}` : v.fever.round ? 'Next round…' : 'FEVER!')
        : s ? (s.reach && s.spinning[2] ? 'REACH!' : s.mine ? 'Your spin' : `${s.name}'s spin`) : v.spins ? '' : '';
    }
    function feverDraw() {
      const f = v.fever;
      feverEl.classList.toggle('on', !!f);
      if (!f) { feverEl.replaceChildren(); return; }
      const who = f.mine ? 'Your' : `${f.name}'s`;
      feverEl.replaceChildren(el('b', '', f.big ? 'BIG FEVER' : 'FEVER'), el('span', '', `${who} spin opened the gate for everyone.`),
        ...(f.gained ? [roll.num('pa:fv:' + f.name + f.round, f.gained, (n) => `You've won +${fmt(n)}`, { cls: 'paGain' })] : [el('span', 'paGain dim', 'Aim for the gate at the bottom')]));
    }
    function playersDraw() {
      const tags = v.seats.map((s, i) => {
        if (!s) return null;
        const t = el('div', 'bjTag paTag' + (i === v.you ? ' me' : '') + (s.outMs ? ' out' : '') + (s.left ? ' gone' : '') + (s.holding ? ' playing' : ''));
        t.style.setProperty('--c', colorFor(i));
        const ring = el('i', 'bjRing'), f = mode === 'hub' && !s.blocked && opts.face ? opts.face(s.id) : null;
        if (f) { ring.classList.add('av'); ring.append(f); }
        t.append(ring, el('span', 'nm', i === v.you ? 'You' : s.name), roll.num('pa:ch:' + s.id, s.chips, fmt, { cls: 'ch' }), ...(s.outMs ? [el('span', 'ex', 'Out of chips')] : s.holding ? [el('span', 'ex', '●')] : []));
        return t;
      }).filter(Boolean);
      roster.replaceChildren(el('div', 'paHead', 'At the machine'), ...tags);
      skillDraw();
    }
    function board() {
      const list = mode === 'hub' && Array.isArray(v.records) ? v.records : null;
      boardEl.classList.toggle('on', !!list);
      if (!list) return;
      const mine = opts.me ? opts.me() : '';
      const rows = list.map((x, i) => {
        const r = el('div', 'bjBRow' + (x.id === mine ? ' me' : '') + (x.ago < 8000 ? ' fresh' : ''));
        const f = !x.blocked && opts.face ? opts.face(x.id) : null;
        r.append(el('b', 'rk', String(i + 1)), f || el('i', 'nf'), el('span', 'nm', x.id === mine ? 'You' : x.name), el('span', 'amt', '+' + fmt(x.win)));
        return r;
      });
      boardEl.replaceChildren(el('div', 'bjBHead', 'Biggest fevers'), ...(rows.length ? rows : [el('div', 'bjBNone', 'None yet. Win in a fever to get on the board.')]));
    }

    // ---------- what you can do ----------
    // your scene tokens, beside your chips: kept on your own Drift, not the table's (app.js passes them in: tokens())
    const tokEl = el('span', 'bjAmt bjTok ico-tok', '0 tokens');
    tokEl.title = 'Your scene tokens: spend them at Scene Slots to unlock a scene';
    function tokens(n) { const t = `${fmt(n)} token${n === 1 ? '' : 's'}`; if (tokEl.textContent !== t) tokEl.textContent = t; }
    function controls() {
      const m = me(), kids = [];
      let line = '';
      if (!m && v.watching >= 0) { line = `The machine is full. You're next for a place${v.watching ? ` (${v.watching + 1} in line)` : ''}.`; kids.push(btn('Leave the line', 'ghost', () => send({ op: 'stand' }))); }
      else if (!m) { const full = v.seats.every(Boolean); line = full ? 'You\'re watching. The machine is full.' : 'You\'re watching the machine.'; kids.push(btn(full ? 'Get in line' : 'Sit down', 'primary', () => send({ op: 'sit' }))); }
      else if (m.left) { line = 'You\'ve stood up. Your balls still in the air still pay.'; kids.push(btn('Sit back down', 'primary', () => send({ op: 'sit' }))); }
      else if (m.outMs) { line = `Out of chips. Back in with ${fmt(v.back || v.start)} in `; kids.push(el('b', 'bjCount out', String(Math.ceil(m.outMs / 1000)))); }
      else {
        const dial = el('label', 'paDial'), input = el('input'), lab = el('b', '', String(power));
        input.type = 'range'; input.min = '0'; input.max = '100'; input.value = String(power); input.title = 'How hard: softer drops on the right, harder carries round to the left (or the mouse wheel over the machine)';
        input.oninput = () => setPower(+input.value);
        input.style.setProperty('--fill', power + '%');
        dial.append(el('span', '', 'Power'), input, lab);
        const h = btn(holding ? 'Playing…' : 'Hold to play (Space)', 'paHold' + (holding ? '' : ' primary'), null);
        h.onpointerdown = (e) => { if (e.button === 0) { capture(h, e); hold(true); } };
        h.onpointerup = up; h.onpointercancel = up; h.onlostpointercapture = up;
        h.title = `Hold Space, Enter, ↓, or the mouse on the machine to shoot balls (${fmt(v.cost || 1)} chips each). ← / → adjusts power.`;
        kids.push(dial, h, el('span', 'bjAmt ico-chip', `${fmt(m.chips)} chips`), tokEl);
        kids.push(btn('Stand up', 'ghost', () => { hold(false); send({ op: 'stand' }); }));
      }
      // The views come many times a second: rebuilding the bar each time would drop the dial you're dragging or the button
      // you're holding. So it's only rebuilt when what's in it changes; otherwise the count is brought up to date.
      const key = line ? 'l:' + line.replace(/\d+/g, '#') : 'play';
      if (key === bar.dataset.key) {
        const a = bar.querySelector('.bjAmt'); if (a && m) a.textContent = `${fmt(m.chips)} chips`;
        const h = bar.querySelector('.paHold'); if (h) { h.textContent = holding ? 'Playing…' : 'Hold to play (Space)'; h.classList.toggle('primary', !holding); }
        return;
      }
      bar.dataset.key = key;
      bar.replaceChildren(...(line ? [el('span', 'bjLine', line)] : []), ...kids);
    }
    function tickTimers() {
      if (!v || !holder.classList.contains('on') || (window.driftFrame && window.driftFrame.covered())) return;
      skillDraw();
      const m = me();
      if (m && m.outMs) { const o = bar.querySelector('.bjCount.out'), ms = Math.max(0, m.outMs - (Date.now() - got)); if (o) o.textContent = String(Math.ceil(ms / 1000)); }
    }
    let tickTimer = 0;
    const syncTick = (on) => {
      if (on && !tickTimer) tickTimer = setInterval(tickTimers, 200);
      else if (!on && tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
    };
    function note(text) {
      noteEl.textContent = text; noteEl.classList.add('on');
      clearTimeout(noteTimer); noteTimer = setTimeout(() => noteEl.classList.remove('on'), 3200);
    }

    addEventListener('resize', () => { still = null; sprites.clear(); });

    let fxTimer = 0, viewGen = 0;
    return {
      view(nv, m) {
        syncTick(!!nv);
        const gen = nv ? viewGen : ++viewGen;
        // (the view comes LAG ahead of the balls you see: shown when they are, so a pocket's pay lands with its ball)
        const show = () => {
          if (gen !== viewGen) return;
          const was = v;
          v = nv; mode = m || ''; got = Date.now();
          if (!v) { frames = []; off = null; fxT = 0; if (holding) { holding = false; holder.classList.remove('holding'); } holder.classList.remove('live', 'fever', 'big'); return; }
          if (was && !was.fever && v.fever) {       // a fever: the lamp, the banner, a blast of confetti, and the cabinet jumps
            feverAt = performance.now(); burst(300, 330, 140, 560, 'c'); burst(300, 600, 60, 420, 's');
            holder.classList.remove('fWin', 'shake'); void holder.offsetWidth; holder.classList.add('fWin'); if (!calm) holder.classList.add('shake');
            clearTimeout(fxTimer); fxTimer = setTimeout(() => holder.classList.remove('fWin', 'shake'), 2600);
          }
          if (v.spin && v.spin.reach && !(was && was.spin && was.spin.n === v.spin.n && was.spin.reach)) reachAt = performance.now();
          if (holding && !canPlay()) { holding = false; holder.classList.remove('holding'); }
          draw();
        };
        if (!nv || !v) show(); else setTimeout(show, LAG);
      },
      ink, note, tokens,
      colors(c) {
        colorOf = c.colorOf || colorOf; selfColor = c.self || selfColor;
        for (const [k, val] of Object.entries(c.vars || {})) { holder.style.setProperty(k, val); look[k] = val; }
        still = null; sprites.clear();
        if (v) draw();
      },
      box() { const r = cab.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; },
      felt: cab,
      state: () => v,
      _frames: () => frames, _power: () => power, _hold: hold,       // (tests)
    };
  };
})();
