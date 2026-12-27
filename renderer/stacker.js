/* Drift — the Stacker scene (docs/plans/token-grind.md §2.3). It only draws: the rules are in stacker.js, played in main.js
   alone or on the hub with friends, and what it gets is the table as you see it (view). Your moves go back through
   send({ op, ... }), which app.js passes on.
     const t = window.driftStacker(holder, send, { face, me })   t.view(v, mode)   t.note(text)   t.colors({ colorOf, self, vars })   t.box()   t.tokens(n)
   An arcade light tower in the middle: a grid of bulbs 7 wide and 12 high, the prize line at row 8 and the token row at the
   top. Put in a go and a row of lit blocks slides back and forth: Drop (or Space, or a press on the glass) puts it on the
   stack, and whatever hangs over the row below is cut off and falls away. Everyone at the table plays their own tower at
   once; theirs are drawn small beside yours, live. Names come from the hub, so they're put in with textContent, never as
   markup.
   The row's place is a sum of the table's clock (stacker.js pos: its start, its speed, where it set off), so it's drawn
   here with no frames sent, and a press sends the column this screen showed: the table takes it if the row was there a
   moment ago (the press was on its way). */
(() => {
  const { el, fmt, btn, typing, mix, hexA } = window.driftKit;       // (renderer/game-kit.js)
  const FALL = 200;       // ms a cut-off piece takes to fall away
  // Where a row is (its left column) at table time t: the same sum as stacker.js pos
  function pos(row, t, cols) {
    const L = cols - row.w; if (L <= 0) return 0;
    const k = t < row.t0 ? 0 : Math.floor((t - row.t0) / row.step);
    const i = (row.k0 + k) % (2 * L);
    return i <= L ? i : 2 * L - i;
  }

  window.driftStacker = (holder, send, opts = {}) => {
    holder.innerHTML = '';
    const lampEl = el('div', 'bjLamp'), cab = el('div', 'stCab'), side = el('div', 'stSide'), players = el('div', 'stPlayers'), bar = el('div', 'bjBar'), noteEl = el('div', 'bjNote'), boardEl = el('div', 'bjBoard');
    holder.append(lampEl, cab, side, players, bar, noteEl, boardEl);
    const trim = el('div', 'stTrim'), marquee = el('div', 'stMarquee'), glass = el('div', 'stGlass'), canvas = el('canvas', 'stCanvas'), base = el('div', 'stBase');
    marquee.innerHTML = window.driftMark || ''; marquee.append(el('span', '', 'DRIFT STACKER'));       // (fixed markup: Drift's mark, from renderer/blackjack.js)
    const big = el('div', 'stBig'), bigT = el('b', 'stBigT'), bigS = el('span', 'stBigS');
    big.append(bigT, bigS);
    const rowTag = el('div', 'stRowTag');       // which row you're on, big on the glass
    glass.append(canvas, big);
    base.append(rowTag, el('span', 'stBaseL', 'PRESS'), el('i', 'stButton'), el('span', 'stBaseL', 'TO DROP'));
    cab.append(trim, marquee, glass, base);
    const sign = el('div', 'bjSign stSign'); sign.append(el('div', 'bjMode'), el('div', 'bjLimits'), el('div', 'bjTokHint', '◆ Scene token: stack to the top row'));
    const payList = el('div', 'stPays'), histEl = el('div', 'stHist');
    side.append(sign, payList, histEl);

    let v = null, mode = '', got = 0, off = 0, noteTimer = 0, flashTimer = 0, bigTimer = 0, colorOf = () => '#9fe3c8', selfColor = '#22c08a';
    let look = { acc: '#22c08a', hi: '#b58cff', lamp: '#a8f0d2', dark: '#040816' };
    const me = () => (v && v.you >= 0 ? v.seats[v.you] : null);
    const myGo = () => { const m = me(); return m && m.go; };
    const tNow = () => Date.now() + off;       // the table's clock, as this screen has it
    const colorFor = (i) => (i === v.you ? selfColor : colorOf((v.seats[i] || {}).name || ''));
    const rowKey = (g) => (g && g.row ? g.n + ':' + g.row.n : '');

    // ---------- the press: Drop, Space, or the glass ----------
    // What goes with it is the column this screen is showing now (the same sum the picture is drawn from), and the row's
    // number, so a press that comes after the row has already landed (left too long) can't land the next one.
    let dropped = '', frozen = null;       // frozen: { k, col } the row you pressed, held where you saw it until the table answers
    const canDrop = () => { const g = myGo(); return !!(g && g.state === 'play' && g.row && dropped !== rowKey(g)); };
    function drop() {
      if (!canDrop()) return;
      const g = myGo(), k = rowKey(g), col = pos(g.row, tNow(), v.cols);
      dropped = k; frozen = { k, col };
      send({ op: 'move', m: { do: 'drop', key: String(g.row.n), amount: col } });
      holder.classList.add('dropping'); setTimeout(() => holder.classList.remove('dropping'), 160);
      controls();
    }
    glass.addEventListener('pointerdown', (e) => { if (e.button === 0 && canDrop()) { e.preventDefault(); drop(); } });
    // The keys are the machine's while your row is moving (otherwise they do what they always do)
    addEventListener('keydown', (e) => {
      if (holder.inert || !holder.classList.contains('on') || !v || typing(e.target) || document.querySelector('#panel.open.show')) return;
      const g = myGo();
      if (!g || g.state !== 'play' || !g.row) return;
      if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) drop(); }
    }, true);

    // ---------- the tower (canvas): the bulbs and the stack drawn once into `back` when they change, the moving row and
    // the falling pieces over it every frame ----------
    const ctx = canvas.getContext('2d');
    let back = null, backDirty = true, geo = null, raf = 0, glassW = 0, glassH = 0, lastFrame = 0;
    const falls = [];       // [{ x, y, w, t }] cut-off pieces falling (canvas px), t = when they started
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver((entries) => {
        const r = entries[0] && entries[0].contentRect;
        if (r && r.width) { glassW = r.width; glassH = r.height; backDirty = true; }
      }).observe(glass);
    }
    function size() {
      if (!v) return false;
      if (!glassW) { const r = glass.getBoundingClientRect(); if (!r.width) return false; glassW = r.width; glassH = r.height; }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(glassW * dpr), h = Math.round(glassH * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; backDirty = true; }
      const cols = v.cols, rows = v.rows, cell = Math.min(w / (cols + 0.9), h / (rows + 0.9));
      geo = { w, h, cols, rows, cell, ox: (w - cols * cell) / 2, oy: (h - rows * cell) / 2 };
      return true;
    }
    const cx = (c) => geo.ox + c * geo.cell, ry = (n) => geo.oy + (geo.rows - n) * geo.cell;       // a column's left, a row's top (row 1 at the bottom)
    function bulb(g2, x, y, color, lit, glow) {
      const s = geo.cell, p = s * 0.09, r = s * 0.16;
      g2.beginPath(); g2.roundRect(x + p, y + p, s - 2 * p, s - 2 * p, r);
      if (!lit) { g2.fillStyle = hexA(color, 0.07); g2.fill(); g2.strokeStyle = hexA(color, 0.14); g2.lineWidth = Math.max(1, s * 0.03); g2.stroke(); return; }
      g2.save();
      g2.shadowColor = color; g2.shadowBlur = s * (glow || 0.45);
      const gr = g2.createLinearGradient(0, y + p, 0, y + s - p);
      gr.addColorStop(0, mix(color, '#ffffff', 0.55)); gr.addColorStop(0.45, color); gr.addColorStop(1, mix(color, '#000000', 0.25));
      g2.fillStyle = gr; g2.fill();
      g2.restore();
      g2.beginPath(); g2.roundRect(x + p * 2, y + p * 1.6, s - 4 * p, s * 0.18, r * 0.6); g2.fillStyle = 'rgba(255,255,255,.35)'; g2.fill();       // (the shine across the top)
    }
    // A lit bulb drawn each frame (the waiting wave, the moving row, falling pieces) is copied from a picture of it made once per
    // colour, glow and size: drawn afresh, each was a blurred shadow and a new gradient, up to twenty-odd every frame.
    const sprites = new Map();
    function litBulb(g2, x, y, color, glow) {
      const s = geo.cell, pad = Math.ceil(s * 1.2), k = `${color}|${glow}|${s}`;
      let sp = sprites.get(k);
      if (!sp) {
        if (sprites.size > 48) sprites.clear();
        sp = document.createElement('canvas'); sp.width = sp.height = Math.ceil(s) + 2 * pad;
        bulb(sp.getContext('2d'), pad, pad, color, true, glow);
        sprites.set(k, sp);
      }
      g2.drawImage(sp, x - pad, y - pad);
    }
    function drawBack(g) {
      if (!backDirty && back) return;
      backDirty = false;
      if (!back) back = document.createElement('canvas');
      back.width = canvas.width; back.height = canvas.height;
      const b = back.getContext('2d'), s = geo.cell, gold = mix(look.hi, '#ffd84a', 0.55);
      b.clearRect(0, 0, back.width, back.height);
      // the prize rows' bands, under the bulbs: the line (row v.line) and the top
      const band = (n, color, text) => {
        b.fillStyle = hexA(color, 0.16); b.fillRect(cx(0) - s * 0.2, ry(n), geo.cols * s + s * 0.4, s);
        b.font = `800 ${Math.round(s * 0.34)}px "Segoe UI Variable Display", "Segoe UI", system-ui`; b.textAlign = 'center'; b.textBaseline = 'middle';
        b.fillStyle = hexA(color, 0.75); b.fillText(text, cx(geo.cols / 2), ry(n) + s / 2);
      };
      band(geo.rows, gold, '◆ SCENE TOKEN');
      band(v.line, look.hi, `${fmt(v.linePay)} · CASH OUT OR PLAY ON`);
      for (let n = 1; n <= geo.rows; n++) for (let c = 0; c < geo.cols; c++) bulb(b, cx(c), ry(n), n === geo.rows ? gold : n === v.line ? look.hi : look.acc, false);
      // the line marks: a dashed rule over the line and over the top, and ticks out to the sides
      b.save(); b.setLineDash([s * 0.22, s * 0.14]); b.lineWidth = Math.max(1.5, s * 0.05);
      for (const [n, color] of [[v.line, look.hi], [geo.rows, gold]]) {
        b.strokeStyle = color; b.shadowColor = color; b.shadowBlur = s * 0.3;
        b.beginPath(); b.moveTo(cx(0) - s * 0.35, ry(n)); b.lineTo(cx(geo.cols) + s * 0.35, ry(n)); b.stroke();
      }
      b.restore();
      if (!g) return;
      const color = g.state === 'over' && g.end === 'miss' ? mix(selfColor, '#5a5a6e', 0.55) : selfColor;
      g.stack.forEach(([l, w], i) => { for (let c = l; c < l + w; c++) bulb(b, cx(c), ry(i + 1), i + 1 === geo.rows ? gold : color, true); });
    }
    function frame(ts) {
      raf = 0;
      if (!holder.classList.contains('on') || !v) return;
      const df = window.driftFrame;
      if (df && df.covered()) { lastFrame = 0; return; }
      const cap = df ? df.fps() : 0;
      if (cap > 0 && lastFrame && ts - lastFrame < (1000 / cap) - 2) { raf = requestAnimationFrame(frame); return; }
      lastFrame = ts;
      if (!size()) { raf = requestAnimationFrame(frame); return; }
      const g = myGo(), s = geo.cell;
      drawBack(g);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(back, 0, 0);
      if ((!g || g.state === 'over') && !calm) {       // nobody stacking: a slow wave of light rolls up the unlit bulbs, like an arcade cabinet waiting
        const from = g ? g.stack.length + 1 : 1, gold = mix(look.hi, '#ffd84a', 0.55), mid = (geo.cols - 1) / 2;
        for (let n = from; n <= geo.rows; n++) for (let c = 0; c < geo.cols; c++) {
          const w = Math.sin(ts / 700 - n * 0.45 - Math.abs(c - mid) * 0.3);
          if (w < 0.6) continue;
          ctx.globalAlpha = (w - 0.6) * 0.55;
          litBulb(ctx, cx(c), ry(n), n === geo.rows ? gold : n === v.line ? look.hi : look.acc, 0.2);
        }
        ctx.globalAlpha = 1;
      }
      if (g && g.state === 'choose') {       // the line waiting for your answer: it breathes
        const a = 0.25 + 0.2 * Math.sin(ts / 160);
        ctx.fillStyle = hexA(look.hi, a); ctx.fillRect(cx(0) - s * 0.2, ry(v.line), geo.cols * s + s * 0.4, s);
      }
      if (g && g.state === 'play' && g.row) {       // the moving row, bright
        const r = g.row, col = frozen && frozen.k === rowKey(g) ? frozen.col : pos(r, tNow(), v.cols);
        const bright = mix(selfColor, '#ffffff', 0.35);
        for (let c = col; c < col + r.w; c++) litBulb(ctx, cx(c), ry(r.n), r.n === geo.rows ? mix(look.hi, '#ffd84a', 0.55) : bright, 0.8);
      }
      const now = performance.now();
      for (let i = falls.length - 1; i >= 0; i--) {       // cut-off pieces dropping away
        const f = falls[i], p = (now - f.t) / FALL;
        if (p >= 1) { falls.splice(i, 1); continue; }
        ctx.globalAlpha = 1 - p;
        for (let c = 0; c < f.w; c++) litBulb(ctx, cx(f.x + c), ry(f.n) + p * p * s * 1.6, mix(selfColor, '#ff5a6e', 0.35), 0.3);
        ctx.globalAlpha = 1;
      }
      minis();
      raf = requestAnimationFrame(frame);
    }
    const run = () => { if (!raf && !(window.driftFrame && window.driftFrame.covered())) raf = requestAnimationFrame(frame); };
    if (window.driftFrame) window.driftFrame.onUncover(() => { if (holder.classList.contains('on') && v) run(); });
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    addEventListener('resize', () => { backDirty = true; });

    // ---------- the others' towers, small and live, in the players' list ----------
    const miniOf = new Map();       // seat id -> canvas
    function mini(id) {
      let c = miniOf.get(id);
      if (!c) { const dpr = Math.min(2, window.devicePixelRatio || 1), q = Math.round(7 * dpr); c = el('canvas', 'stMini'); c.width = 7 * q; c.height = 12 * q; miniOf.set(id, c); }
      return c;
    }
    function minis() {
      if (!v) return;
      const t = tNow();
      const dpr = Math.min(2, window.devicePixelRatio || 1), q = Math.round(7 * dpr), gap = Math.max(1, Math.round(dpr)), lineH = Math.max(1, Math.round(dpr));
      v.seats.forEach((s, i) => {
        if (!s || i === v.you) return;
        const c = miniOf.get(s.id); if (!c || !c.isConnected) return;
        const cols = v.cols, rows = v.rows, g = s.go;
        const active = !!(g && g.state === 'play' && g.row);
        const stKey = active ? '' : `${dpr}:${cols}:${rows}:${look.hi}:${colorFor(i)}:${g ? g.n + ':' + g.state + ':' + g.end + ':' + g.stack.length : '-'}`;
        if (!active && c._stKey === stKey) return;
        c._stKey = stKey;
        if (c.width !== cols * q || c.height !== rows * q) { c.width = cols * q; c.height = rows * q; }
        const m = c.getContext('2d'), color = colorFor(i);
        m.clearRect(0, 0, c.width, c.height);
        m.fillStyle = hexA(color, 0.08);
        for (let n = 1; n <= rows; n++) for (let k = 0; k < cols; k++) m.fillRect(k * q + gap, (rows - n) * q + gap, q - gap * 2, q - gap * 2);
        m.fillStyle = hexA(look.hi, 0.7); m.fillRect(0, (rows - v.line) * q - lineH / 2, c.width, lineH);
        m.fillStyle = hexA('#ffd84a', 0.7); m.fillRect(0, 0, c.width, lineH);
        if (!g) return;
        m.fillStyle = g.state === 'over' && g.end === 'miss' ? hexA(color, 0.45) : color;
        g.stack.forEach(([l, w], n) => m.fillRect(l * q + gap, (rows - n - 1) * q + gap, w * q - gap * 2, q - gap * 2));
        if (active) { const col = pos(g.row, t, cols); m.fillStyle = mix(color, '#ffffff', 0.45); m.fillRect(col * q + gap, (rows - g.row.n) * q + gap, g.row.w * q - gap * 2, q - gap * 2); }
      });
    }

    // ---------- the table ----------
    function draw() {
      if (!v) { holder.classList.remove('live', 'busy'); return; }
      holder.classList.add('live');
      const g = myGo();
      holder.classList.toggle('busy', !!(g && g.state === 'play'));
      sign.children[0].textContent = mode === 'hub' ? 'Room machine' : 'Just you';
      sign.children[1].textContent = `A go ${fmt(v.cost)} · ${v.cols} wide`;
      rowTag.textContent = g && g.state === 'play' && g.row ? `ROW ${g.row.n}` : g && g.state === 'choose' ? `ROW ${v.line}!` : '';
      rowTag.classList.toggle('on', !!rowTag.textContent);
      paysDraw(); histDraw(); playersDraw(); board(); controls();
      run();
    }
    function paysDraw() {
      const k = `${v.rows}:${v.line}:${v.linePay}:${v.topPay}`;
      if (payList.dataset.k === k) return;
      payList.dataset.k = k;
      const row = (label, amt, cls) => { const r = el('div', 'stRow' + (cls ? ' ' + cls : '')); r.append(el('span', '', label), el('b', '', amt)); return r; };
      payList.replaceChildren(el('div', 'stHead', 'Prizes'),
        row(`Row ${v.rows}: the top`, `◆ + ${fmt(v.linePay + v.topPay)}`, 'top'),
        row(`Row ${v.line}: the line`, fmt(v.linePay), 'line'),
        el('div', 'stSmall', `At row ${v.line}, cash out ${fmt(v.linePay)} or play on for the top: a scene token and ${fmt(v.linePay + v.topPay)} chips in all. Miss after playing on and the ${fmt(v.linePay)} goes too.`),
        el('div', 'stSmall', 'Drop (or Space, or the glass) to stop the row. What hangs over the row below is cut off; miss it completely and the go is over. It gets faster as you go up.'));
    }
    function histDraw() {
      const list = v.last || [];
      histEl.classList.toggle('on', !!list.length);
      const say = (x) => (x.end === 'top' ? `◆ +${fmt(x.won)}` : x.end === 'cash' ? `+${fmt(x.won)}` : `row ${x.rows}`);
      histEl.replaceChildren(el('div', 'stHead', 'Last goes'), ...list.map((x) => { const r = el('div', 'stRow' + (x.won > 0 ? ' won' : '') + (x.mine ? ' me' : '')); r.append(el('span', '', x.mine ? 'You' : x.name), el('b', '', say(x))); return r; }));
    }
    function statusOf(s) {
      const g = s.go;
      if (s.outMs) return 'Out of chips';
      if (!g) return 'Ready';
      if (g.state === 'play') return g.row ? `Row ${g.row.n}` : 'Stacking';
      if (g.state === 'choose') return `At the line: ${fmt(g.held)}`;
      if (g.end === 'top') return `◆ The top! +${fmt(g.won)}`;
      if (g.end === 'cash') return `Cashed ${fmt(g.won)}`;
      return `Missed at row ${g.stack.length + 1}`;
    }
    function playersDraw() {
      const kids = [el('div', 'stHead', mode === 'hub' ? 'At the machine' : 'You')];
      v.seats.forEach((s, i) => {
        if (!s) return;
        const row = el('div', 'stPl' + (i === v.you ? ' me' : '') + (s.go && s.go.state === 'play' ? ' playing' : '') + (s.go && s.go.end === 'top' && s.go.state === 'over' ? ' topped' : ''));
        row.style.setProperty('--c', colorFor(i));
        const ring = el('i', 'bjRing'), f = mode === 'hub' && !s.blocked && opts.face ? opts.face(s.id) : null;
        if (f) { ring.classList.add('av'); ring.append(f); }
        const info = el('div', 'stPlInfo');
        info.append(el('span', 'nm', i === v.you ? 'You' : s.name), el('span', 'ex', statusOf(s)), el('span', 'ch', `${fmt(s.chips)} chips${s.tokens ? ` · ◆ ${s.tokens}` : ''}`));
        row.append(ring, info);
        if (i !== v.you) row.append(mini(s.id));
        kids.push(row);
      });
      if (v.watchers) kids.push(el('div', 'stSmall', `${v.watchers} waiting for a place`));
      for (const id of [...miniOf.keys()]) if (!v.seats.some((s) => s && s.id === id)) miniOf.delete(id);
      players.replaceChildren(...kids);
      players.classList.toggle('solo', v.seats.filter(Boolean).length <= 1 && mode !== 'hub');
    }
    function board() {       // the hub's biggest wins in one go (hub.js gameBoard): a hub's machine only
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
      boardEl.replaceChildren(el('div', 'bjBHead', 'Biggest goes'), ...(rows.length ? rows : [el('div', 'bjBNone', 'None yet. Win a go to get on the board.')]));
    }

    // ---------- what you can do ----------
    // your scene tokens, beside your chips: kept on your own Drift, not the table's (app.js passes them in: tokens())
    const tokEl = el('span', 'bjAmt bjTok ico-tok', '0 tokens');
    tokEl.title = 'Your scene tokens: spend them at Scene Slots to unlock a scene';
    function tokens(n) { const t = `${fmt(n)} token${n === 1 ? '' : 's'}`; if (tokEl.textContent !== t) tokEl.textContent = t; }
    const msLeftOf = (ms) => Math.max(0, ms - (Date.now() - got));
    function controls() {
      const m = me(), g = m && m.go, kids = [];
      const mv = (what) => () => send({ op: 'move', m: { do: what } });
      const chipsEl = () => el('span', 'bjAmt ico-chip', `${fmt(m.chips)} chips`);
      let line = '', key = '';
      if (!m && v.watching >= 0) { key = 'wait' + v.watching; line = `The machine is full. You're next for a place${v.watching ? ` (${v.watching + 1} in line)` : ''}.`; kids.push(btn('Leave the line', 'ghost', () => send({ op: 'stand' }))); }
      else if (!m) { const full = v.seats.every(Boolean); key = 'stand' + full; line = full ? 'You\'re watching. The machine is full.' : 'You\'re watching the towers.'; kids.push(btn(full ? 'Get in line' : 'Sit down', 'primary', () => send({ op: 'sit' }))); }
      else if (m.outMs) { key = 'out'; line = `Out of chips. Back in with ${fmt(v.back || v.start)} in `; kids.push(el('b', 'bjCount out', String(Math.ceil(msLeftOf(m.outMs) / 1000)))); }
      else if (g && g.state === 'play') {
        key = 'play:' + rowKey(g) + (dropped === rowKey(g) ? 'd' : '');
        const d = btn('Drop!', 'primary stDrop', null, !canDrop());       // (on the press, not the click: a click comes when the button's let go, and timing is everything)
        d.onpointerdown = (e) => { if (e.button === 0) drop(); };
        d.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); drop(); } };
        kids.push(el('span', 'bjLine', g.row ? (g.held ? `Row ${g.row.n} of ${v.rows}: ${fmt(g.held)} riding on it` : `Row ${g.row.n} of ${v.rows}`) : 'Stacking…'), d, chipsEl(), tokEl);
      } else if (g && g.state === 'choose') {
        key = 'choose' + g.n;
        line = `Row ${v.line}! Take ${fmt(g.held)}, or play on for the top: ◆ and ${fmt(v.linePay + v.topPay)}?`;
        kids.push(btn(`Cash out · ${fmt(g.held)}`, '', mv('cash')), btn('Play on', 'primary stOn', mv('on')), el('b', 'bjCount', String(Math.ceil(msLeftOf(g.msLeft) / 1000))));
      } else {
        const short = m.chips < v.cost;
        key = 'ready' + (short ? 's' : '') + (g ? g.n + g.end : '');
        if (short) line = `A go is ${fmt(v.cost)} chips: win a few more at the other tables.`;
        else if (g && g.end === 'top') line = `The top! A scene token and ${fmt(g.won)} chips.`;
        else if (g && g.end === 'cash') line = `Cashed out ${fmt(g.won)}.`;
        else if (g && g.end === 'miss') line = g.stack.length >= v.line ? `Missed at row ${g.stack.length + 1}. The ${fmt(v.linePay)} goes with it.` : `Missed at row ${g.stack.length + 1}.`;
        kids.push(btn(g ? `Again · ${fmt(v.cost)}` : `Play · ${fmt(v.cost)}`, 'primary stPlay', () => send({ op: 'move', m: { do: 'play' } }), short), chipsEl(), tokEl, btn('Stand up', 'ghost', () => send({ op: 'stand' })));
      }
      // The views come whenever anyone at the table drops: rebuilding the bar each time would drop the button you're pressing.
      // So it's only rebuilt when what's in it changes; otherwise the counts are brought up to date.
      key += '|' + (line ? line.replace(/\d[\d,]*/g, '#') : '');
      if (key === bar.dataset.key) {
        const a = bar.querySelector('.bjAmt.ico-chip'); if (a && m) a.textContent = `${fmt(m.chips)} chips`;
        return;
      }
      bar.dataset.key = key;
      bar.replaceChildren(...(line ? [el('span', 'bjLine', line)] : []), ...kids);
    }
    function tickTimers() {
      if (!v || !holder.classList.contains('on') || (window.driftFrame && window.driftFrame.covered())) return;
      const m = me(), c = bar.querySelector('.bjCount');
      if (!m || !c) return;
      const ms = m.outMs ? m.outMs : m.go && m.go.state === 'choose' ? m.go.msLeft : 0;
      const cs = String(Math.ceil(msLeftOf(ms) / 1000)); if (c.textContent !== cs) c.textContent = cs;       // (written only when it changes)
    }
    let tickTimer = 0;
    const syncTick = (on) => {
      if (on && !tickTimer) tickTimer = setInterval(tickTimers, 200);
      else if (!on && tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
    };

    // ---------- the moments: what changed in your own go between two views ----------
    let seen = null;       // { n, state, end, seq } of your go as last drawn
    function moments(was) {
      const g = myGo();
      const now = g ? { n: g.n, state: g.state, end: g.end, seq: g.cut ? g.cut.seq : 0 } : null;
      const prev = seen; seen = now;
      if (!was || !g || !prev) return;
      const sameGo = prev.n === g.n;
      if (g.cut && g.cut.seq !== (sameGo ? prev.seq : 0) && size()) {       // pieces cut off: they drop away
        const t = performance.now();
        for (const [x, w] of g.cut.pieces) falls.push({ x, w, n: g.cut.n, t });
      }
      if (sameGo && prev.state !== 'over' && g.state === 'over') {
        if (g.end === 'top') { flash('fBj'); bigMoment('◆ SCENE TOKEN!', `To the top: +${fmt(g.won)} chips`, 'top'); }
        else if (g.end === 'cash') { flash('fWin'); bigMoment(`+${fmt(g.won)}`, 'Cashed out', 'cash'); }
        else if (g.end === 'miss') flash('fLose');
      } else if (sameGo && prev.state === 'play' && g.state === 'choose') { flash('fWin'); bigMoment(`ROW ${v.line}!`, `${fmt(g.held)} is yours: cash out or play on`, 'line'); }
      else if (sameGo && prev.state === 'choose' && g.state === 'play') hideBig();
    }
    function flash(k) {
      holder.classList.remove('fBj', 'fWin', 'fLose');
      void holder.offsetWidth;
      holder.classList.add(k);
      clearTimeout(flashTimer); flashTimer = setTimeout(() => holder.classList.remove(k), 2600);
    }
    function bigMoment(title, sub, kind) {
      bigT.textContent = title; bigS.textContent = sub;
      big.className = 'stBig';
      void big.offsetWidth;
      big.classList.add('on', kind);
      glass.classList.toggle('topped', kind === 'top');
      clearTimeout(bigTimer); bigTimer = setTimeout(hideBig, kind === 'top' ? 3600 : kind === 'line' ? 1800 : 1600);
    }
    function hideBig() { big.classList.remove('on'); glass.classList.remove('topped'); }
    function note(text) {
      noteEl.textContent = text; noteEl.classList.add('on');
      clearTimeout(noteTimer); noteTimer = setTimeout(() => noteEl.classList.remove('on'), 3200);
      // a press the table turned down (the row had already dropped): let the next one through
      const g = myGo(); if (frozen && g && frozen.k === rowKey(g)) { frozen = null; dropped = ''; controls(); }
    }

    return {
      view(nv, m) {
        syncTick(!!nv);
        const was = v;
        v = nv; mode = m || ''; got = Date.now();
        backDirty = true;
        if (!v) { seen = null; frozen = null; dropped = ''; falls.length = 0; hideBig(); draw(); return; }
        if (typeof v.now === 'number') off = v.now - got;
        const g = myGo();
        if (frozen && (!g || frozen.k !== rowKey(g))) frozen = null;       // the table has answered the press
        moments(was);
        draw();
      },
      note, tokens,
      colors(c) {
        colorOf = c.colorOf || colorOf; selfColor = c.self || selfColor;
        const vars = c.vars || {};
        for (const [k, val] of Object.entries(vars)) holder.style.setProperty(k, val);
        const get = (k, d) => String(vars[k] || '').trim() || d;
        look = { acc: get('--bjAccent', look.acc), hi: get('--bjHi', look.hi), lamp: get('--bjLamp', look.lamp), dark: get('--bjDark', look.dark) };
        backDirty = true;
        if (v) draw();
      },
      box() { const r = cab.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; },
      felt: cab,
      state: () => v,
      _drop: drop, _pos: pos,       // (tests)
    };
  };
})();
