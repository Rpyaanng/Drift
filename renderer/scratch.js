/* Drift — the Scratch cards scene's table (docs/plans/token-grind.md §2.4, docs/plans/new-games-contract.md). It only draws:
   the rules are in scratch.js, played in main.js alone or on the hub with friends, and what it gets is the table as you see
   it (view). Your moves go back through send({ op, ... }), which app.js passes on.
     const t = window.driftScratch(holder, send, { face, me })   t.view(v, mode)   t.note(text)   t.colors({ colorOf, self, vars })
     t.box()   t.tokens(n)
   On the felt: your ticket in the middle under the lamp (nine panels under a foil in the palette's accent, scratched off
   with the mouse on a canvas), the paytable on the right, and on the left everyone at the table with their own card in
   small and the latest wins. The scratching is only drawn here: once about half of a panel is scratched, it asks the table
   to reveal that panel, and the symbol comes back in the view (the hidden ones never leave the table). Names come from the
   hub, so everything a person types is put in with textContent, never as markup. */
(() => {
  const { el, fmt, btn } = window.driftKit;       // (renderer/game-kit.js)
  const roll = window.driftRoll;       // (roll.js: chip counts and winnings counting up)
  const SVG = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); return e; };
  const INK = '#1a1230';
  const NAMES = { cat: 'Cat', moon: 'Moon', star: 'Star', bell: 'Bell', wave: 'Wave', note: 'Note', seven: 'Seven', token: 'Token' };
  const PLURAL = { cat: 'cats', moon: 'moons', star: 'stars', bell: 'bells', wave: 'waves', note: 'notes', seven: 'sevens', token: 'tokens' };

  // ---------- the symbols: flat and bold, on a 100 x 100 box, outlined in ink ----------
  // The cat is Drift's (#coCat's outline in renderer/index.html, flat: fur #22c08a, ears #128a62, ink #1a1230)
  const CAT = 'M345 355C340 250 380 150 440 125C510 105 590 160 645 225C710 205 790 205 845 225C900 160 980 105 1050 125C1110 150 1145 250 1140 355C1220 430 1260 560 1245 660C1230 760 1170 820 1080 835C900 860 600 860 420 835C320 820 250 740 240 620C235 520 270 420 345 355Z';
  const EAR = 'M450 190Q470 150 520 180L590 245Q500 260 460 310Z';
  const starPts = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r : R; return `${(cx + q * Math.cos(a)).toFixed(1)},${(cy + q * Math.sin(a)).toFixed(1)}`; }).join(' ');
  const LINE = { stroke: INK, 'stroke-width': 4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
  const ART = {
    cat: () => {
      const g = svg('g', { transform: 'translate(50 54) scale(.084) translate(-742 -486)' });
      g.append(svg('path', { d: CAT, fill: '#22c08a', stroke: INK, 'stroke-width': 44, 'stroke-linejoin': 'round' }),
        svg('path', { d: EAR, fill: '#128a62' }), svg('path', { d: EAR, fill: '#128a62', transform: 'translate(1485 0) scale(-1 1)' }),
        svg('circle', { cx: 585, cy: 520, r: 52, fill: INK }), svg('circle', { cx: 900, cy: 520, r: 52, fill: INK }),
        svg('circle', { cx: 570, cy: 500, r: 16, fill: '#fff' }), svg('circle', { cx: 885, cy: 500, r: 16, fill: '#fff' }),
        svg('path', { d: 'M705 590H780L742 632Z', fill: '#ff6fb5' }));
      return [g];
    },
    moon: () => [svg('path', { d: 'M62 14A38 38 0 1 0 88 64A30 30 0 0 1 62 14Z', fill: '#ffe08a', ...LINE }), svg('circle', { cx: 40, cy: 56, r: 4, fill: '#e8bf4e' }), svg('circle', { cx: 52, cy: 74, r: 3, fill: '#e8bf4e' })],
    star: () => [svg('polygon', { points: starPts(50, 54, 42, 18), fill: '#ffc93c', ...LINE })],
    bell: () => [svg('circle', { cx: 50, cy: 14, r: 6, fill: '#ff9a3c', ...LINE }), svg('circle', { cx: 50, cy: 80, r: 8, fill: '#c2611a', ...LINE }),
      svg('path', { d: 'M50 18C33 18 28 31 28 46V60L17 72H83L72 60V46C72 31 67 18 50 18Z', fill: '#ff9a3c', ...LINE }), svg('path', { d: 'M38 34C36 40 36 46 36 52', fill: 'none', stroke: '#ffd2a6', 'stroke-width': 4, 'stroke-linecap': 'round' })],
    wave: () => {
      const d1 = 'M10 42Q24 26 38 42T66 42T94 42', d2 = 'M10 64Q24 48 38 64T66 64T94 64';
      return [d1, d2].flatMap((d, i) => [svg('path', { d, fill: 'none', stroke: INK, 'stroke-width': 15, 'stroke-linecap': 'round' }),
        svg('path', { d, fill: 'none', stroke: i ? '#8fd8ff' : '#3fb0f0', 'stroke-width': 8, 'stroke-linecap': 'round' })]);
    },
    note: () => [svg('path', { d: 'M51 16C64 22 80 30 78 50C74 41 66 37 57 37Z', fill: '#b98cff', ...LINE }), svg('rect', { x: 49, y: 16, width: 8, height: 58, rx: 2, fill: '#b98cff', ...LINE }),
      svg('ellipse', { cx: 40, cy: 74, rx: 16, ry: 11, transform: 'rotate(-22 40 74)', fill: '#b98cff', ...LINE })],
    seven: () => [svg('path', { d: 'M20 16H80V30L53 86H34L61 32H20Z', fill: '#ff4f6b', ...LINE }), svg('path', { d: 'M26 22H72', stroke: '#ffb3c0', 'stroke-width': 3, 'stroke-linecap': 'round' })],
    token: () => [svg('circle', { cx: 50, cy: 52, r: 38, fill: '#f7cf4a', ...LINE }), svg('circle', { cx: 50, cy: 52, r: 27, fill: '#ffe07a', stroke: '#b97a10', 'stroke-width': 3 }),
      svg('polygon', { points: starPts(50, 53, 16, 7), fill: '#d99a14' }), svg('path', { d: 'M30 34Q36 26 46 24', fill: 'none', stroke: '#fff6c8', 'stroke-width': 4, 'stroke-linecap': 'round' })],
  };
  const made = {};
  function symbol(sym, cls) {       // a fresh copy of a symbol's picture (made once, cloned after)
    if (!made[sym]) { const s = svg('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' }); s.append(...(ART[sym] ? ART[sym]() : [])); made[sym] = s; }
    const s = made[sym].cloneNode(true); s.setAttribute('class', 'scSym ' + (cls || '')); return s;
  }

  // ---------- the nine panels: where each sits in the grid, as fractions of it (the foil canvas and the panels share it) ----------
  const GAP = 0.05, CELL = (1 - 2 * GAP) / 3;
  const rectOf = (i) => ({ x: (i % 3) * (CELL + GAP), y: Math.floor(i / 3) * (CELL + GAP), w: CELL, h: CELL });
  const panelAt = (x, y) => { const c = Math.floor(x / (CELL + GAP)), r = Math.floor(y / (CELL + GAP)); if (c < 0 || c > 2 || r < 0 || r > 2) return -1; const p = r * 3 + c, q = rectOf(p); return x - q.x <= q.w && y - q.y <= q.h ? p : -1; };
  const COV = 10, HALF = 0.5, BRUSH = 0.055;       // a panel's coverage counted on a 10 x 10 grid; revealed at half; the brush's radius (of the grid)

  window.driftScratch = (holder, send, opts = {}) => {
    holder.innerHTML = '';
    const lampEl = el('div', 'bjLamp'), felt = el('div', 'scFelt'), bar = el('div', 'bjBar'), noteEl = el('div', 'bjNote'), boardEl = el('div', 'bjBoard');
    holder.append(lampEl, felt, bar, noteEl, boardEl);
    felt.append(el('div', 'scRail'));
    const brand = el('div', 'scBrand'); brand.innerHTML = window.driftMark || ''; brand.append(el('span', '', 'DRIFT SCRATCH'));       // (fixed markup: Drift's mark, from renderer/blackjack.js)
    // the ticket
    const ticket = el('div', 'scTicket'), head = el('div', 'scHead'), grid = el('div', 'scGrid'), foot = el('div', 'scFoot');
    const headMark = el('div', 'scHMark'); headMark.innerHTML = window.driftMark || '';
    head.append(headMark, el('b', 'scTitle', 'LUCKY THREE'), el('span', 'scSub', 'Three alike wins'));
    const panels = [];
    for (let i = 0; i < 9; i++) {
      const p = el('div', 'scPanel'), q = rectOf(i);
      Object.assign(p.style, { left: q.x * 100 + '%', top: q.y * 100 + '%', width: q.w * 100 + '%', height: q.h * 100 + '%' });
      grid.append(p); panels.push(p);
    }
    const foil = el('canvas', 'scFoil'); grid.append(foil);
    const result = el('div', 'scResult'), serial = el('span', 'scSerial'), boom = el('div', 'scBoom');
    boom.append(el('i', 'scRays'), el('i', 'scCoin'), el('b', 'scBoomT', 'SCENE TOKEN!'));
    foot.append(result, serial);
    ticket.append(head, grid, foot, el('i', 'scGloss'), boom);
    const empty = el('div', 'scEmpty');
    // the sides
    const sign = el('div', 'bjSign scSign'); sign.append(el('div', 'bjMode'), el('div', 'bjLimits'));
    const pay = el('div', 'scPay'), players = el('div', 'scPlayers'), feedEl = el('div', 'scFeed');
    felt.append(brand, players, feedEl, ticket, empty, sign, pay);

    let v = null, mode = '', got = 0, noteTimer = 0, flashTimer = 0, colorOf = () => '#9fe3c8', selfColor = '#22c08a', accent = '#22c08a';
    const me = () => (v && v.you >= 0 ? v.seats[v.you] : null);
    const myCard = () => { const m = me(); return m && m.card ? m.card : null; };
    const canScratch = () => { const m = me(), c = myCard(); return !!(m && c && !c.done && !m.outMs); };
    const colorFor = (i) => (i === v.you ? selfColor : colorOf((v.seats[i] || {}).name || ''));

    // ---------- the foil: drawn on a canvas over the panels; your scratches cut through it ----------
    let cardN = -1, strokes = [], cover = [], asked = new Set(), shown = [], lastPt = null, scratching = false, W = 0, H = 0, foilW = 0, foilH = 0, dpr = 1;
    const fctx = foil.getContext('2d');
    let scratchFrame = 0;
    function resetCard(n) { cancelAnimationFrame(scratchFrame); cardN = n; strokes = []; cover = Array.from({ length: 9 }, () => new Uint8Array(COV * COV)); asked = new Set(); shown = new Array(9).fill(false); lastPt = null; }
    const hex = (c) => { fctx.fillStyle = '#22c08a'; fctx.fillStyle = c; const s = fctx.fillStyle; return /^#[0-9a-f]{6}$/i.test(s) ? s : '#22c08a'; };
    const mix = (a, b, t) => { const p = (h, k) => parseInt(h.slice(1 + k * 2, 3 + k * 2), 16); return '#' + [0, 1, 2].map((k) => Math.round(p(a, k) + (p(b, k) - p(a, k)) * t).toString(16).padStart(2, '0')).join(''); };
    function sizeFoil() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      foilW = grid.offsetWidth; foilH = grid.offsetHeight;
      const w = Math.max(1, Math.round(foilW * dpr)), h = Math.max(1, Math.round(foilH * dpr));
      if (w === W && h === H) return false;
      W = w; H = h; foil.width = w; foil.height = h;
      return true;
    }
    function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
    function foilPanel(i) {       // one panel's foil: the accent brushed metal, a sheen across it, a sparkle, a printed mark
      const q = rectOf(i), x = q.x * W, y = q.y * H, w = q.w * W, h = q.h * H, c = fctx;
      c.save(); rr(c, x, y, w, h, w * 0.1); c.clip();
      const g = c.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, mix(accent, '#ffffff', 0.55)); g.addColorStop(0.35, accent); g.addColorStop(0.7, mix(accent, '#0b1220', 0.35)); g.addColorStop(1, mix(accent, '#ffffff', 0.25));
      c.fillStyle = g; c.fillRect(x, y, w, h);
      c.globalAlpha = 0.18; c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(1, w * 0.006);       // the brushing
      for (let k = 0; k < 14; k++) { const yy = y + (k + 0.5) * h / 14; c.beginPath(); c.moveTo(x, yy); c.lineTo(x + w, yy + h * 0.04); c.stroke(); }
      c.globalAlpha = 1;
      const s = c.createLinearGradient(x, y + h, x + w, y);       // the sheen: a bright band under the lamp
      s.addColorStop(0.3, 'rgba(255,255,255,0)'); s.addColorStop(0.47, 'rgba(255,255,255,.5)'); s.addColorStop(0.53, 'rgba(255,255,255,.12)'); s.addColorStop(0.62, 'rgba(255,255,255,0)');
      c.fillStyle = s; c.fillRect(x, y, w, h);
      let seed = 1013 * (i + 1);
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      c.fillStyle = 'rgba(255,255,255,.55)';       // the sparkle
      for (let k = 0; k < 26; k++) { const r = w * (0.004 + rnd() * 0.008); c.beginPath(); c.arc(x + rnd() * w, y + rnd() * h, r, 0, 7); c.fill(); }
      c.fillStyle = mix(accent, '#0b1220', 0.5); c.globalAlpha = 0.45;       // the printed mark: a star
      c.font = `800 ${Math.round(h * 0.34)}px "Segoe UI Variable Display", "Segoe UI", system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('★', x + w / 2, y + h * 0.53);
      c.restore();
    }
    function cut(a, b) {       // a scratch from a to b (grid fractions): through the foil
      const c = fctx;
      c.save(); c.globalCompositeOperation = 'destination-out'; c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = BRUSH * 2 * W;
      c.beginPath(); c.moveTo(a[0] * W, a[1] * H); c.lineTo(b[0] * W + 0.01, b[1] * H); c.stroke();
      c.restore();
    }
    function foilDraw() {
      sizeFoil();
      fctx.clearRect(0, 0, W, H);
      const c = myCard();
      if (!c) return;
      for (let i = 0; i < 9; i++) if (!c.cells[i]) foilPanel(i);
      for (const s of strokes) for (let k = 1; k < s.length; k++) cut(s[k - 1], s[k]);
      for (const s of strokes) if (s.length === 1) cut(s[0], s[0]);
    }
    // Trace the same foil brush used by hand, sweeping back and forth across the panel.
    function autoScratch(i) {
      cancelAnimationFrame(scratchFrame);
      const q = rectOf(i), start = performance.now();
      const point = t => [q.x + q.w * (0.5 - 0.37 * Math.cos(t * Math.PI * 4)), q.y + q.h * (0.12 + 0.76 * t)];
      let prev = 0;
      function sweep(now) {
        const end = Math.min(1, Math.max(0, (now - start) / 400));
        while (prev < end) {
          const next = Math.min(prev + 0.02, end);
          cut(point(prev), point(next));
          prev = next;
        }
        if (end < 1) scratchFrame = requestAnimationFrame(sweep);
        else clearPanel(i);
      }
      scratchFrame = requestAnimationFrame(sweep);
    }
    function clearPanel(i) { const q = rectOf(i), pad = 0.01; fctx.clearRect((q.x - pad) * W, (q.y - pad) * H, (q.w + 2 * pad) * W, (q.h + 2 * pad) * H); }
    function mark(a, b) {       // count what a scratch uncovered, panel by panel; ask for each panel once it's half done
      const c = myCard(); if (!c) return;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(len / (BRUSH * 0.5)));
      const hit = new Set();
      for (let k = 0; k <= n; k++) {
        const px = a[0] + (b[0] - a[0]) * k / n, py = a[1] + (b[1] - a[1]) * k / n;
        for (let i = 0; i < 9; i++) {
          const q = rectOf(i);
          if (px < q.x - BRUSH || px > q.x + q.w + BRUSH || py < q.y - BRUSH || py > q.y + q.h + BRUSH) continue;
          const cv = cover[i];
          for (let gy = 0; gy < COV; gy++) for (let gx = 0; gx < COV; gx++) {
            const cx = q.x + (gx + 0.5) * q.w / COV, cy = q.y + (gy + 0.5) * q.h / COV;
            if (!cv[gy * COV + gx] && (cx - px) ** 2 + (cy - py) ** 2 <= BRUSH * BRUSH) { cv[gy * COV + gx] = 1; hit.add(i); }
          }
        }
      }
      for (const i of hit) {
        if (c.cells[i] || asked.has(i)) continue;
        let on = 0; for (const x of cover[i]) on += x;
        if (on >= COV * COV * HALF) { asked.add(i); send({ op: 'move', m: { do: 'reveal', key: String(i) } }); }
      }
    }
    const ptAt = (e) => {
      if (!foilW) { foilW = foil.clientWidth || 1; foilH = foil.clientHeight || 1; }
      return [e.offsetX / foilW, e.offsetY / foilH];       // (offsetX is in the canvas's own units: the ticket sits a little turned)
    };
    foil.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !canScratch()) return;
      e.preventDefault();
      try { foil.setPointerCapture(e.pointerId); } catch { /* (gone already) */ }
      scratching = true; lastPt = ptAt(e); strokes.push([lastPt]); cut(lastPt, lastPt); mark(lastPt, lastPt);
    });
    foil.addEventListener('pointermove', (e) => {
      foil.classList.toggle('over', canScratch() && panelAt(...ptAt(e)) >= 0);
      if (!scratching || !canScratch()) return;
      const p = ptAt(e);
      if (Math.hypot(p[0] - lastPt[0], p[1] - lastPt[1]) < 0.004) return;
      cut(lastPt, p); mark(lastPt, p); strokes[strokes.length - 1].push(p); lastPt = p;
    });
    const stop = () => { scratching = false; lastPt = null; };
    foil.addEventListener('pointerup', stop); foil.addEventListener('pointercancel', stop); foil.addEventListener('lostpointercapture', stop);
    const onResize = () => { if (sizeFoil()) foilDraw(); };
    if (window.ResizeObserver) new ResizeObserver(onResize).observe(grid);
    if (window.driftKit && window.driftKit.onDprChange) window.driftKit.onDprChange(onResize);

    // ---------- the ticket ----------
    function ticketDraw() {
      const m = me(), c = myCard();
      ticket.classList.toggle('on', !!c); empty.classList.toggle('on', !c);
      if (!c) {
        if (cardN !== -1) { resetCard(-1); foilDraw(); }
        empty.textContent = !m ? 'Sit down to buy a card' : m.outMs ? 'Out of chips for a moment' : `Buy a card: ${fmt(v.cost)} chips`;
        return;
      }
      const fresh = c.n !== cardN;
      if (fresh) resetCard(c.n);
      serial.textContent = 'No. ' + String(c.n).padStart(6, '0');
      const win = new Set(c.done ? c.win || [] : []);
      c.cells.forEach((sym, i) => {
        const p = panels[i];
        if (sym && !shown[i]) {
          shown[i] = true;
          p.replaceChildren(symbol(sym));
          p.classList.add('shown');
          if (!fresh) { p.classList.remove('pop'); void p.offsetWidth; p.classList.add('pop'); }       // (a short pop as it's revealed: not for a card you came back to)
          if (!fresh) {
            if (holder.inert && !matchMedia('(prefers-reduced-motion: reduce)').matches) autoScratch(i);
            else clearPanel(i);
          }
        } else if (!sym && (fresh || shown[i])) { shown[i] = false; p.replaceChildren(); p.classList.remove('shown', 'pop'); }
        p.classList.toggle('win', win.has(i));
        p.classList.toggle('tok', win.has(i) && !!c.token);
      });
      ticket.classList.toggle('done', !!c.done);
      ticket.classList.toggle('won', !!(c.done && c.prize > 0));
      if (fresh) foilDraw();
      if (!c.done) result.replaceChildren(el('span', 'scHint', c.left === 9 ? 'Scratch the foil' : `${c.left} to go`));
      else if (c.prize > 0) result.replaceChildren(el('span', 'scWinSym', `Three ${PLURAL[c.sym] || c.sym}`), roll.num(`sc:won:${c.n}`, c.prize, (n) => '+' + fmt(n), { cls: 'scWinAmt', from0: true }), ...(c.token ? [el('span', 'scWinTok', '+ a token')] : []));
      else result.replaceChildren(el('span', 'scHint', 'No three alike this time'));
    }
    let settledShown = -1;
    function moment(was) {       // how the card went, once, as it settles: the lamp, and for a token the big moment
      const c = myCard();
      if (!c || !c.done || settledShown === c.n) return;
      const wasOpen = was && was.you >= 0 && was.seats[was.you] && was.seats[was.you].card && was.seats[was.you].card.n === c.n && !was.seats[was.you].card.done;
      settledShown = c.n;
      if (!wasOpen) return;       // (came back to a card already finished: no fanfare)
      const k = c.token ? 'scTok' : c.prize >= 2500 ? 'fBj' : c.prize > 0 ? 'fWin' : '';
      holder.classList.remove('fBj', 'fWin', 'fLose', 'scTok');
      if (!k) return;
      void holder.offsetWidth;
      holder.classList.add(k);
      if (k === 'scTok') holder.classList.add('fBj');
      clearTimeout(flashTimer); flashTimer = setTimeout(() => holder.classList.remove(k, 'fBj'), k === 'scTok' ? 1500 : 2600);
    }

    // ---------- the sides: the paytable, the people at the table, the latest wins, the hub's board ----------
    function payDraw() {
      const pt = v.paytable || [], k = pt.map((p) => `${p.sym}:${p.prize}:${p.token ? 1 : 0}:${p.odds}`).join('|');
      if (pay.dataset.k === k) return;
      pay.dataset.k = k;
      const rows = pt.map((p) => {
        const r = el('div', 'scPRow' + (p.token ? ' tok' : ''));
        const three = el('span', 'scThree'); for (let k = 0; k < 3; k++) three.append(symbol(p.sym));
        r.append(three, el('span', 'scPAmt', fmt(p.prize) + (p.token ? ' + a token' : '')));
        r.title = `Three ${PLURAL[p.sym] || p.sym}: ${fmt(p.prize)} chips${p.token ? ' and a scene token' : ''} (about 1 card in ${fmt(p.odds)})`;
        return r;
      });
      pay.replaceChildren(el('div', 'scPHead', 'Three alike pays'), ...rows, el('div', 'scPNote', 'Anywhere on the card'));
    }
    function playersDraw() {
      const tags = v.seats.map((s, i) => {
        if (!s) return null;
        const t = el('div', 'bjTag scTag' + (i === v.you ? ' me' : '') + (s.outMs ? ' out' : ''));
        t.style.setProperty('--c', colorFor(i));
        const ring = el('i', 'bjRing'), f = mode === 'hub' && !s.blocked && opts.face ? opts.face(s.id) : null;
        if (f) { ring.classList.add('av'); ring.append(f); }
        const mini = el('span', 'scMini' + (s.card && s.card.done ? ' done' : ''));
        const win = new Set(s.card && s.card.done ? s.card.win || [] : []);
        for (let k = 0; k < 9; k++) {
          const sym = s.card ? s.card.cells[k] : null, b = el('i', sym ? 'on' : s.card ? '' : 'none');
          if (sym) b.append(symbol(sym));
          if (win.has(k)) b.classList.add('win');
          mini.append(b);
        }
        t.append(ring, el('span', 'nm', i === v.you ? 'You' : s.name), roll.num('sc:ch:' + s.id, s.chips, fmt, { cls: 'ch' }), ...(s.outMs ? [el('span', 'ex', 'Out')] : []), mini);
        return t;
      }).filter(Boolean);
      players.replaceChildren(el('div', 'scSHead', 'At the table'), ...tags);
    }
    function feedDraw() {
      const mine = v.you >= 0 ? v.seats[v.you].id : (opts.me ? opts.me() : '');
      const rows = (v.feed || []).map((f) => {
        const r = el('div', 'scFRow' + (f.id === mine ? ' me' : '') + (f.token ? ' tok' : '') + (f.ago < 6000 ? ' fresh' : ''));
        r.append(symbol(f.sym), el('span', 'nm', f.id === mine ? 'You' : f.name), el('span', 'amt', '+' + fmt(f.prize)), ...(f.token ? [el('b', 'scTokB', 'TOKEN')] : []));
        return r;
      });
      feedEl.replaceChildren(el('div', 'scSHead', 'Latest wins'), ...(rows.length ? rows : [el('div', 'scFNone', 'No wins yet.')]));
    }
    function board() {       // the hub's biggest wins on one card (hub.js gameBoard): a hub's table only
      const list = mode === 'hub' && Array.isArray(v.records) ? v.records : null;
      boardEl.classList.toggle('on', !!list);
      if (!list) return;
      const mine = opts.me ? opts.me() : '';
      const rows = list.map((x, i) => {
        const row = el('div', 'bjBRow' + (x.id === mine ? ' me' : '') + (x.ago < 8000 ? ' fresh' : ''));
        const f = !x.blocked && opts.face ? opts.face(x.id) : null;
        row.append(el('b', 'rk', String(i + 1)), f || el('i', 'nf'), el('span', 'nm', x.id === mine ? 'You' : x.name), el('span', 'amt', '+' + fmt(x.win)));
        return row;
      });
      boardEl.replaceChildren(el('div', 'bjBHead', 'Biggest wins on a card'), ...(rows.length ? rows : [el('div', 'bjBNone', 'None yet. Win on a card to get on the board.')]));
    }

    // ---------- what you can do ----------
    const tokEl = el('span', 'bjAmt bjTok ico-tok', '0 tokens');
    tokEl.title = 'Your scene tokens: spend them at Scene Slots to unlock a scene';
    function tokens(n) { const t = `${fmt(n)} token${n === 1 ? '' : 's'}`; if (tokEl.textContent !== t) tokEl.textContent = t; }
    function controls() {
      const m = me(), c = myCard(), kids = [];
      const mv = (what) => () => send({ op: 'move', m: { do: what } });
      let line = '';
      if (!m && v.watching >= 0) { line = `The table is full. You're next for a place${v.watching ? ` (${v.watching + 1} in line)` : ''}.`; kids.push(btn('Leave the line', 'ghost', () => send({ op: 'stand' }))); }
      else if (!m) { const full = v.seats.every(Boolean); line = full ? 'You\'re standing. The table is full.' : 'You\'re standing, watching.'; kids.push(btn(full ? 'Get in line' : 'Sit down', 'primary', () => send({ op: 'sit' }))); }
      else if (m.outMs) { line = `Out of chips. Back in with ${fmt(v.back || v.start)} in `; kids.push(el('b', 'bjCount out', String(Math.ceil(m.outMs / 1000)))); }
      else if (c && !c.done) {
        line = c.left === 9 ? 'Scratch the foil with the mouse' : `${c.left} panel${c.left === 1 ? '' : 's'} to go`;
        kids.push(btn('Reveal all', '', mv('all')), el('span', 'bjAmt ico-chip', `${fmt(m.chips)} chips`), tokEl);
      } else {
        if (c && c.done) line = c.prize > 0 ? roll.line('bjLine', `Three ${PLURAL[c.sym] || c.sym}! You win `, roll.num(`sc:line:${c.n}`, c.prize, fmt, { cls: 'bjWon', from0: true }), c.token ? ' and a scene token!' : '!') : 'No luck on that one.';
        const short = m.chips < v.cost;
        kids.push(btn(c ? `Another card · ${fmt(v.cost)}` : `Buy a card · ${fmt(v.cost)}`, 'primary', () => { send({ op: 'tap' }); send({ op: 'move', m: { do: 'buy' } }); }, short),
          el('span', 'bjAmt ico-chip', `${fmt(m.chips)} chips`), tokEl, btn('Stand up', 'ghost', () => send({ op: 'stand' })));
      }
      bar.replaceChildren(...(line ? [typeof line === 'string' ? el('span', 'bjLine', line) : line] : []), ...kids);
    }
    function tickTimers() {
      if (!v || !holder.classList.contains('on') || (window.driftFrame && window.driftFrame.covered())) return;
      const m = me();
      if (m && m.outMs) { const o = bar.querySelector('.bjCount.out'), ms = Math.max(0, m.outMs - (Date.now() - got)); if (o) o.textContent = String(Math.ceil(ms / 1000)); }
    }
    let tickTimer = 0;
    const syncTick = (on) => {
      if (on && !tickTimer) tickTimer = setInterval(tickTimers, 200);
      else if (!on && tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
    };

    function draw(was) {
      if (!v) { holder.classList.remove('live'); return; }
      holder.classList.add('live');
      sign.firstChild.textContent = mode === 'hub' ? 'Room table' : 'Just you';
      sign.lastChild.textContent = `${fmt(v.cost)} a card`;
      ticketDraw(); moment(was); payDraw(); playersDraw(); feedDraw(); board(); controls();
      holder.classList.toggle('myTurn', canScratch());
      foil.classList.toggle('live', canScratch());
    }
    function note(text) {
      noteEl.textContent = text; noteEl.classList.add('on');
      clearTimeout(noteTimer); noteTimer = setTimeout(() => noteEl.classList.remove('on'), 3200);
    }

    return {
      view(nv, m) {
        syncTick(!!nv);
        const was = v;
        v = nv; mode = m || ''; got = Date.now();
        if (v && !was) { const a = getComputedStyle(holder).getPropertyValue('--bjAccent').trim(); if (a) accent = hex(a); }       // (the palette, before colors() has come)
        if (!v) { resetCard(-1); foilDraw(); holder.classList.remove('fBj', 'fWin', 'scTok'); }
        draw(was);
      },
      note,
      colors(c) {
        colorOf = c.colorOf || colorOf; selfColor = c.self || selfColor;
        for (const [k, val] of Object.entries(c.vars || {})) holder.style.setProperty(k, val);
        const a = (c.vars && c.vars['--bjAccent']) || '';
        if (a) accent = hex(a);
        if (v) { draw(v); foilDraw(); }
      },
      box() { const r = felt.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; },
      tokens,
      felt,
      state: () => v,
      _rectOf: rectOf, _panelAt: panelAt,       // (tests)
    };
  };
})();
