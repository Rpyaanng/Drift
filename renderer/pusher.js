/* Drift — the coin pusher scene (docs/plans/token-grind.md §2.1). It only draws: the rules and the discs are in pusher.js, run
   in main.js alone or on the hub with friends. What it gets is the machine as you see it (view) and the discs as frames (ink:
   every 1/30 s that something moved; a whole one now and then, only what moved between). Your moves go back through
   send({ op, ... }), which app.js passes on.
     const t = window.driftPusher(holder, send, { face, me })   t.view(v, mode)   t.ink({ rev, from, list })   t.note(text)   t.colors(...)   t.box()   t.tokens(n)
   The cabinet is in the middle: through its glass, a shelf of chips seen from a little above and in front, the pusher bar
   sliding at the back, and above and behind it a second, smaller shelf with its own pusher, the dropper sweeping across the top.
   Drop (or Space, or a press on the glass) lets a coin go where the dropper is; it lands on the upper shelf, whose pusher shoves
   chips off its front edge onto the lower shelf, where the lower pusher shoves them into the rest. Slanted walls near the front funnel them in, and whatever goes over the
   front lip pays. Now and then the machine drops a stack of chips in (over the lip whole, every chip in it pays; knocked
   hard, it topples into loose chips), and every so often the prize box, glowing: heavy, slow to shove, and over the lip it pays
   its chips and a scene token. Names
   come from the hub, so they're put in with textContent, never as markup. */
(() => {
  const B = window.driftPusherBoard;
  const LAG = 110;       // ms the discs are drawn behind the newest frame, so a late one doesn't make them stutter
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const fmt = (n) => Math.round(n).toLocaleString();
  const roll = window.driftRoll;
  const INK = '#1a1230';
  const FONT = '"Segoe UI Variable Display", "Segoe UI", system-ui';
  const PARTY = ['#ff4f8b', '#ffd84a', '#6fe8ff', '#b98cff', '#7dff9a', '#ff9a3c'];

  // ---------- the view through the glass: the shelf (seen from above, B's units) as it looks from a little above and in front ----------
  const CW = 900, CH = 900;       // the glass, in drawing units
  const YB = 340, YL = 790, K = 1.42, YD = 118;       // the shelf's back edge and its lip on the glass; how wide it's drawn; the dropper's rail
  // The upper shelf is above and behind, from UY0 (its back) to UY1 (its front edge) on the glass, over the lower pusher's deck.
  // Its y's are given 1000 on (pusher.js frame()): a y of 1000 or more is the upper shelf's, and these all work for either.
  const UY0 = 200, UY1 = 300, UPH = 30;       // (UPH: its pusher's height, at its scale)
  const UPPER = (y) => y >= 1000;
  const U = (y) => y / B.LIP;
  const SC = (y) => (UPPER(y) ? 0.66 + 0.06 * (y - 1000) / B.UP.lip : 0.74 + 0.26 * U(y));       // nearer is bigger
  const PX = (x, y) => CW / 2 + (x - B.W / 2) * K * SC(y);
  const PY = (y) => { if (UPPER(y)) return UY0 + (UY1 - UY0) * (y - 1000) / B.UP.lip; const u = U(y); return YB + (YL - YB) * (u * (0.86 + 0.14 * u)); };
  const RY = (y, r) => (UPPER(y) ? r * (UY1 - UY0) / B.UP.lip : r * (PY(y + 1) - PY(y - 1)) / 2);       // a disc's height on the glass, foreshortened
  const PH = 44;       // the pusher's height (at the lip's scale)

  window.driftPusher = (holder, send, opts = {}) => {
    holder.innerHTML = '';
    const lampEl = el('div', 'bjLamp'), cab = el('div', 'cpCab'), bar = el('div', 'bjBar'), noteEl = el('div', 'bjNote'), boardEl = el('div', 'bjBoard');
    const side = el('div', 'cpSide'), players = el('div', 'cpPlayers');
    holder.append(lampEl, cab, side, players, bar, noteEl, boardEl);
    const trim = el('div', 'cpTrim'), marquee = el('div', 'cpMarquee'), glass = el('div', 'cpGlass'), canvas = el('canvas', 'cpCanvas'), base = el('div', 'cpBase'), tray = el('div', 'cpTray');
    marquee.innerHTML = window.driftMark || ''; marquee.append(el('span', '', 'COIN PUSHER'));       // (fixed markup: Drift's mark, from renderer/blackjack.js)
    tray.append(el('span', '', 'PAYS HERE'));
    const tokBig = el('div', 'cpTokBig'); tokBig.append(el('i', 'cpCoin'), el('b', '', 'Scene token!'), el('span', '', ''));
    glass.append(canvas, tokBig);
    base.append(tray);
    cab.append(trim, marquee, glass, base);
    const sign = el('div', 'bjSign cpSign'); sign.append(el('div', 'bjMode'), el('div', 'bjLimits'));
    const payList = el('div', 'cpPays'), tokEl2 = el('div', 'cpTokState'), histEl = el('div', 'cpHist');
    side.append(sign, tokEl2, payList, histEl);

    let v = null, mode = '', got = 0, noteTimer = 0, colorOf = () => '#9fe3c8', selfColor = '#22c08a', look = {};
    let wonSeen = -1, tokSeen = -1, readyUntil = 0, tokTimer = 0, fxTimer = 0;
    const me = () => (v && v.you >= 0 ? v.seats[v.you] : null);
    const canDrop = () => { const m = me(); return !!(m && !m.left && !m.outMs && m.chips >= v.cost); };

    // ---------- dropping: where the dropper is on this screen when you press ----------
    // The table's clock this screen is showing (worked out at the press, from the frames' clock, not kept from the last picture
    // drawn: a window in the background draws seldom). What goes up is the x the dropper was drawn at then; pusher.js checks
    // the dropper could have been there in the last moment.
    const shownT = () => (off !== null ? performance.now() + off - LAG : 0);
    function drop() {
      if (!v || !canDrop() || performance.now() < readyUntil) return;
      readyUntil = performance.now() + (v.reload || 700);
      const x = B.dropperAt(shownT());
      send({ op: 'move', m: { do: 'drop', amount: Math.round(x * 10) / 10 } });
      holder.classList.remove('dropping'); void holder.offsetWidth; holder.classList.add('dropping');
      setTimeout(() => holder.classList.remove('dropping'), 180);
      readyDraw();
    }
    glass.addEventListener('pointerdown', (e) => { if (e.button === 0 && canDrop()) { e.preventDefault(); drop(); } });
    const typing = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    addEventListener('keydown', (e) => {
      if (!holder.classList.contains('on') || !v || !canDrop() || typing(e.target) || document.querySelector('#panel.open.show')) return;
      if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) drop(); }
    }, true);

    // ---------- the canvas ----------
    const ctx = canvas.getContext('2d');
    let back = null, front = null, scale = 1;       // (front: the slanted walls, drawn over the lower shelf's chips)
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    function size() {
      const r = glass.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      if (!r.width) return false;
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; back = null; sprites.clear(); }
      scale = w / CW;
      return true;
    }
    function layer() { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; const x = c.getContext('2d'); x.setTransform(scale, 0, 0, scale, 0, 0); return [c, x]; }
    const pal = () => ({ acc: look['--bjAccent'] || '#22c08a', hi: look['--bjHi'] || '#f6e7b0', dark: look['--bjDark'] || '#101018', felt: look['--bjFelt'] || '#1d5a45' });
    // The still parts, drawn once: the back wall (deep, a sunburst, polka dots), the dropper's rail, the shelf (brushed metal
    // in the palette), the cabinet's side walls (the lower shelf's slanting in near the front, the dead corners behind them), the lip and the tray under it.
    function paintStill() {
      const { acc, hi, dark } = pal();
      let c;
      [back, c] = layer();
      const g = c.createLinearGradient(0, 0, 0, YB);
      g.addColorStop(0, mix(mix(dark, '#3a1a6a', 0.5), '#ffffff', 0.04)); g.addColorStop(1, mix(dark, acc, 0.22));
      c.fillStyle = g; c.fillRect(0, 0, CW, CH);
      c.save(); c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 18; i++) { const a0 = Math.PI + (i / 18) * Math.PI, a1 = a0 + Math.PI / 36; c.fillStyle = hexA(i % 2 ? acc : hi, 0.07); c.beginPath(); c.moveTo(CW / 2, YB); c.arc(CW / 2, YB, 900, a0, a1); c.closePath(); c.fill(); }
      c.restore();
      for (let y = 30, r = 0; y < YB - 40; y += 28, r++) for (let x = r % 2 ? 14 : 28; x < CW; x += 28) { c.fillStyle = hexA(r % 3 ? hi : acc, 0.07); c.beginPath(); c.arc(x, y, 2.8, 0, 7); c.fill(); }
      cabinet(c);
      // the dropper's rail
      c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(PX(B.DROP.x1, 0) - 40, YD - 10, PX(B.DROP.x2, 0) - PX(B.DROP.x1, 0) + 80, 22);
      const rg = c.createLinearGradient(0, YD - 8, 0, YD + 8); rg.addColorStop(0, '#f2f4f8'); rg.addColorStop(0.5, '#8a93a6'); rg.addColorStop(1, '#d4d8e2');
      c.fillStyle = rg; c.fillRect(PX(B.DROP.x1, 0) - 36, YD - 7, PX(B.DROP.x2, 0) - PX(B.DROP.x1, 0) + 72, 14);
      // the shelf
      const quad = (x0, y0, x1, y1) => { c.beginPath(); c.moveTo(PX(x0, y0), PY(y0)); c.lineTo(PX(x1, y0), PY(y0)); c.lineTo(PX(x1, y1), PY(y1)); c.lineTo(PX(x0, y1), PY(y1)); c.closePath(); };
      const sg = c.createLinearGradient(0, YB, 0, YL);
      sg.addColorStop(0, mix(mix(dark, acc, 0.35), '#000000', 0.25)); sg.addColorStop(1, mix(mix(dark, acc, 0.5), '#ffffff', 0.12));
      c.fillStyle = sg; quad(0, 0, B.W, B.LIP); c.fill();
      c.save(); quad(0, 0, B.W, B.LIP); c.clip();       // brushed lines across it
      for (let y = 6; y < B.LIP; y += 9) { c.strokeStyle = `rgba(255,255,255,${0.025 + 0.02 * ((y * 7) % 3)})`; c.lineWidth = 1; c.beginPath(); c.moveTo(PX(0, y), PY(y)); c.lineTo(PX(B.W, y), PY(y)); c.stroke(); }
      c.restore();
      // the upper shelf's top, above and behind (its front edge goes over the lower pusher: upperFront())
      const u1 = 1000 + B.UP.lip, ug = c.createLinearGradient(0, UY0, 0, UY1);
      ug.addColorStop(0, mix(mix(dark, acc, 0.3), '#000000', 0.3)); ug.addColorStop(1, mix(mix(dark, acc, 0.45), '#ffffff', 0.08));
      c.fillStyle = ug; quad(0, 1000, B.W, u1); c.fill();
      c.save(); quad(0, 1000, B.W, u1); c.clip();
      for (let y = 1004; y < u1; y += 8) { c.strokeStyle = `rgba(255,255,255,${0.025 + 0.02 * ((y * 7) % 3)})`; c.lineWidth = 1; c.beginPath(); c.moveTo(PX(0, y), PY(y)); c.lineTo(PX(B.W, y), PY(y)); c.stroke(); }
      c.restore();
      // behind each slanted wall, the front corner nothing reaches: the cabinet's frame, dark
      const xl = B.WALL.x, lipH = 16;
      for (const side of [0, 1]) {
        const at = (d) => (side ? B.W - d : d);
        const cg = c.createLinearGradient(0, PY(B.WALL.y), 0, YL); cg.addColorStop(0, mix(dark, '#000000', 0.35)); cg.addColorStop(1, mix(mix(dark, acc, 0.15), '#000000', 0.2));
        c.fillStyle = cg; c.beginPath(); c.moveTo(PX(at(0), B.WALL.y), PY(B.WALL.y)); c.lineTo(PX(at(xl), B.LIP), YL); c.lineTo(PX(at(xl), B.LIP), YL + lipH); c.lineTo(PX(at(0), B.LIP), YL + lipH); c.closePath(); c.fill();
      }
      // the lip: a bright band right across between the walls, all of it paying
      c.fillStyle = mix(acc, '#ffffff', 0.35); c.beginPath(); c.moveTo(PX(xl, B.LIP), YL); c.lineTo(PX(B.W - xl, B.LIP), YL); c.lineTo(PX(B.W - xl, B.LIP), YL + lipH); c.lineTo(PX(xl, B.LIP), YL + lipH); c.closePath(); c.fill();
      for (let x = xl + 14; x < B.W - xl - 6; x += 28) { c.fillStyle = hexA('#ffffff', 0.55); const sx = PX(x, B.LIP); c.beginPath(); c.moveTo(sx - 6, YL + 3); c.lineTo(sx + 6, YL + 3); c.lineTo(sx, YL + lipH - 3); c.closePath(); c.fill(); }       // chevrons: over here
      // under the lip: the drop into the tray
      const tg = c.createLinearGradient(0, YL + lipH, 0, CH); tg.addColorStop(0, 'rgba(0,0,0,.85)'); tg.addColorStop(1, mix(dark, '#000000', 0.5));
      c.fillStyle = tg; c.fillRect(0, YL + lipH, CW, CH - YL - lipH);
      c.fillStyle = hexA(hi, 0.18); c.font = `900 26px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('★  PAYS  ★', CW / 2, YL + 60);
      // the side walls, both shelves, right to the front edge (the lower shelf's slanting in near the front): glass panels with
      // a metal rail along the top and a post at the front
      let fc; [front, fc] = layer();
      sideWalls(c, 0, B.LIP, 52, 72, fc);
      sideWalls(c, 1000, 1000 + B.UP.lip, 26, 32);
    }

    // The cabinet's side walls: the plane each shelf's side is on, from the top of the glass down to the shelves, seen in
    // perspective (its front edge at the lower shelf's lip, its back at the upper shelf's back), with panel seams going away,
    // a strip of light in the accent along it, and the frame in front of it (out to the edge of the glass)
    function cabinet(c) {
      const { acc, hi, dark } = pal(), u1 = 1000 + B.UP.lip;
      for (const side of [0, 1]) {
        const sx = (x) => (side ? CW - x : x), xw = side ? B.W : 0;
        const xf = side ? CW - PX(xw, B.LIP) : PX(xw, B.LIP), xb = side ? CW - PX(xw, 1000) : PX(xw, 1000);       // (both measured from the left)
        const pts = [[xf, 0], [xb, 0], [xb, UY0], [side ? CW - PX(xw, u1) : PX(xw, u1), UY1 + 18], [side ? CW - PX(xw, 0) : PX(xw, 0), YB], [xf, YL]];
        const g = c.createLinearGradient(sx(xf), 0, sx(xb), 0);
        g.addColorStop(0, mix(mix(dark, acc, 0.3), '#ffffff', 0.1)); g.addColorStop(1, mix(dark, '#000000', 0.35));
        c.fillStyle = g; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(sx(x), y) : c.moveTo(sx(x), y))); c.closePath(); c.fill();
        c.save(); c.clip();
        for (let k = 1; k < 6; k++) {       // panel seams, closer together further back
          const t = k / 6, x = xf + (xb - xf) * (1 - (1 - t) * (1 - t));
          c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 2; c.beginPath(); c.moveTo(sx(x), 0); c.lineTo(sx(x), CH); c.stroke();
          c.strokeStyle = 'rgba(255,255,255,.05)'; c.lineWidth = 1; c.beginPath(); c.moveTo(sx(x) + (side ? -2 : 2), 0); c.lineTo(sx(x) + (side ? -2 : 2), CH); c.stroke();
        }
        const ly0 = YD + 70, ly1 = UY0 - 10;       // a strip of light along it, going away (from the front, high, to the back, lower)
        const lg = c.createLinearGradient(sx(xf), 0, sx(xb), 0); lg.addColorStop(0, hexA(acc, 0.9)); lg.addColorStop(1, hexA(acc, 0.25));
        c.strokeStyle = lg; c.lineWidth = 5; c.beginPath(); c.moveTo(sx(xf), ly0); c.lineTo(sx(xb), ly1); c.stroke();
        c.strokeStyle = hexA(hi, 0.5); c.lineWidth = 1.5; c.beginPath(); c.moveTo(sx(xf), ly0 - 1); c.lineTo(sx(xb), ly1 - 1); c.stroke();
        const sh = c.createLinearGradient(0, YB - 40, 0, YL); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.35)');       // (darker down by the shelf)
        c.fillStyle = sh; c.fillRect(0, YB - 40, CW, YL);
        c.restore();
        c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 2; c.beginPath(); c.moveTo(sx(xb), 0); c.lineTo(sx(xb), UY0); c.stroke();       // the corner with the back wall
        // the frame in front of it, out to the edge of the glass, with a bevel on its inner edge
        const fg = c.createLinearGradient(sx(0), 0, sx(xf), 0); fg.addColorStop(0, mix(dark, '#000000', 0.2)); fg.addColorStop(1, mix(mix(dark, acc, 0.2), '#ffffff', 0.06));
        c.fillStyle = fg; c.fillRect(Math.min(sx(0), sx(xf)), 0, Math.abs(xf), CH);
        const bg = c.createLinearGradient(sx(xf - 7), 0, sx(xf), 0); bg.addColorStop(0, 'rgba(255,255,255,.05)'); bg.addColorStop(1, 'rgba(255,255,255,.28)');
        c.fillStyle = bg; c.fillRect(Math.min(sx(xf - 7), sx(xf)), 0, 7, CH);
        c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.moveTo(sx(xf), 0); c.lineTo(sx(xf), CH); c.stroke();
      }
    }
    // a shelf's side walls on the still layer: from y0 (back) to y1 (its front edge), h0 tall at the back and h1 at the front.
    // The lower shelf's turn in at WALL.y, slanting in to WALL.x at the lip: those slanted panels go on `lower` (the front
    // layer, drawn over the lower shelf's chips).
    function sideWalls(c, y0, y1, h0, h1, lower) {
      if (lower) {
        const hAt = (y) => h0 + (h1 - h0) * (y - y0) / (y1 - y0);
        for (const side of [0, 1]) {
          const at = (d) => (side ? B.W - d : d);
          wallPanel(c, at(0), y0, at(0), B.WALL.y, h0, hAt(B.WALL.y), side, false);
          wallPanel(lower, at(0), B.WALL.y, at(B.WALL.x), y1, hAt(B.WALL.y), h1, side, true);       // (seen from the front, chips inside the funnel are behind its glass)
        }
        return;
      }
      for (const side of [0, 1]) wallPanel(c, side * B.W, y0, side * B.W, y1, h0, h1, side, true);
    }
    // one glass wall panel standing on the shelf from (x0, y0) at the back to (x1, y1) at the front, h0 and h1 tall, a post at
    // its front end (post)
    function wallPanel(c, x0, y0, x1, y1, h0, h1, side, post) {
      const { hi } = pal();
      {
        const bx = PX(x0, y0), by = PY(y0), fx = PX(x1, y1), fy = PY(y1), out = side ? 1 : -1;
        c.fillStyle = 'rgba(190,230,255,.1)';
        c.beginPath(); c.moveTo(bx, by); c.lineTo(fx, fy); c.lineTo(fx, fy - h1); c.lineTo(bx, by - h0); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(220,245,255,.22)'; c.lineWidth = 1;       // (a glint across the glass)
        c.beginPath(); c.moveTo(bx + (fx - bx) * 0.3, by + (fy - by) * 0.3 - h0 * 0.85); c.lineTo(bx + (fx - bx) * 0.45, by + (fy - by) * 0.45 - h0 * 0.2); c.stroke();
        const rg = c.createLinearGradient(0, fy - h1 - 4, 0, fy - h1 + 4); rg.addColorStop(0, '#f2f4f8'); rg.addColorStop(1, '#7a8296');
        c.strokeStyle = rg; c.lineWidth = 5; c.lineCap = 'round';       // the rail along the top
        c.beginPath(); c.moveTo(bx, by - h0); c.lineTo(fx, fy - h1); c.stroke();
        c.strokeStyle = 'rgba(220,245,255,.5)'; c.lineWidth = 2;       // its foot along the shelf
        c.beginPath(); c.moveTo(bx, by); c.lineTo(fx, fy); c.stroke();
        if (post) {
          const pg = c.createLinearGradient(fx - 5 * out, 0, fx + 5 * out, 0); pg.addColorStop(0, '#f2f4f8'); pg.addColorStop(1, '#6a7286');
          c.fillStyle = pg; c.strokeStyle = INK; c.lineWidth = 1.5;       // the post at the front, with a bulb on top
          c.beginPath(); c.roundRect(fx - 4, fy - h1 - 4, 8, h1 + 8, 3); c.fill(); c.stroke();
          c.fillStyle = hi; c.beginPath(); c.arc(fx, fy - h1 - 6, 4.5, 0, 7); c.fill(); c.stroke();
        }
      }
      c.lineCap = 'butt';
    }
    // A chip at its biggest, drawn once a colour: a casino chip from above (edge spots, an inlay ring, the value), and the gold
    // one; squashed into an ellipse when it's drawn. The prize box is drawn fresh each time (it glows).
    const sprites = new Map(), SR = 40;
    function chipColors() { const { acc, hi, dark, felt } = pal(); return [acc, mix(acc, '#ffffff', 0.35), hi, mix(hi, acc, 0.5), mix(dark, acc, 0.45), mix(felt, '#ffffff', 0.15)]; }
    function chipSprite(k, gold) {
      const key = gold ? 'g' : 'c' + k; let s = sprites.get(key); if (s) return s;
      const px = Math.ceil(SR * 2 * scale * 1.5) + 4;
      s = document.createElement('canvas'); s.width = px; s.height = px;
      const c = s.getContext('2d'), f = px / (SR * 2 + 4);
      c.scale(f, f); c.translate(SR + 2, SR + 2);
      const base = gold ? '#f7c63a' : chipColors()[k % 6];
      const g = c.createRadialGradient(-SR * 0.3, -SR * 0.35, 4, 0, 0, SR);
      g.addColorStop(0, mix(base, '#ffffff', gold ? 0.6 : 0.35)); g.addColorStop(0.7, base); g.addColorStop(1, mix(base, '#000000', 0.3));
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, SR, 0, 7); c.fill();
      c.fillStyle = gold ? '#fff6c8' : 'rgba(255,255,255,.9)';       // the edge spots
      for (let i = 0; i < 6; i++) { c.save(); c.rotate(i * Math.PI / 3); c.fillRect(-5, -SR + 1, 10, 9); c.restore(); }
      c.strokeStyle = gold ? 'rgba(120,70,0,.6)' : 'rgba(255,255,255,.55)'; c.lineWidth = 2.4; c.setLineDash([5, 4]); c.beginPath(); c.arc(0, 0, SR * 0.66, 0, 7); c.stroke(); c.setLineDash([]);
      c.fillStyle = gold ? 'rgba(130,80,0,.85)' : 'rgba(0,0,0,.28)'; c.font = `900 ${gold ? 19 : 17}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(gold ? '500' : '100', 0, 1);
      c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, SR - 1, 0, 7); c.stroke();
      sprites.set(key, s);
      return s;
    }
    // a disc at (x, y) on the glass, rx across and ry down (its edge shows below it: chips are a little thick). Its flags carry its
    // kind, whose coin it was, and its colours (pusher.js colCode: how many chips less one, then each one's colour in base 6,
    // bottom first), so a chip looks the same falling, landed, piled up and knocked over.
    function chip(sx, sy, rx, ry, flags, now, alpha) {
      const kind = flags & 3, seat = ((flags >> 2) & 63) - 1, code = flags >> 8, n = (code & 7) + 1;
      let cols = code >> 3;
      if (kind === 3) {       // a stack: its chips one on another, the bottom first
        const th = Math.max(3, rx * 0.2);
        for (let k = 0; k < n; k++) { chip(sx, sy - k * th, rx, ry, 4 * (seat + 1) + 256 * 8 * (cols % 6), now, alpha); cols = Math.floor(cols / 6); }
        return;
      }
      if (alpha !== undefined) ctx.globalAlpha = alpha;
      const th = Math.max(3, rx * 0.2), base = kind === 1 ? '#c98a10' : mix(chipColors()[0], '#000000', 0.4);
      ctx.fillStyle = base; ctx.beginPath(); ctx.ellipse(sx, sy + th, rx, ry, 0, 0, Math.PI); ctx.lineTo(sx - rx, sy); ctx.ellipse(sx, sy, rx, ry, 0, Math.PI, 0, true); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(sx, sy + th, rx, ry, 0, 0, Math.PI); ctx.stroke();
      const s = chipSprite(cols % 6, kind === 1);
      ctx.drawImage(s, sx - rx * (SR + 2) / SR, sy - ry * (SR + 2) / SR, rx * 2 * (SR + 2) / SR, ry * 2 * (SR + 2) / SR);
      if (mode === 'hub' && seat >= 0 && v && v.seats[seat]) {       // at a hub, whose coin it was: a ring in their colour
        ctx.strokeStyle = seat === v.you ? selfColor : colorOf(v.seats[seat].name || ''); ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(sx, sy, rx + 1.5, ry + 1.5, 0, 0, 7); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // the prize box: the crane machine's grand prize (renderer/crane.js giftBox), seen from a little above and in front (B.BOX:
    // hw across, hh front and back, h tall): gold, a lid a little wider than the box, a pink ribbon both ways and a pink bow, a
    // "GRAND PRIZE" tag, a gold glow that pulses (faster the nearer the lip) and twinkles. lift: drawn that far up the glass
    // (falling in from the top, or over the lip)
    function prizeBox(x, y, now, near, lift = 0) {
      const { hw, hh, h } = B.BOX, x0 = x - hw, x1 = x + hw, yb = y - hh, yf = y + hh;
      const up = (yy) => h * 0.9 * SC(yy), lidH = (yy) => up(yy) * 0.24;
      const P = (xx, yy, top) => [PX(xx, yy), PY(yy) - (top ? up(yy) : 0) - lift];
      const fl = P(x0, yf), fr = P(x1, yf), bl = P(x0, yb), br = P(x1, yb), tfl = P(x0, yf, 1), tfr = P(x1, yf, 1), tbl = P(x0, yb, 1), tbr = P(x1, yb, 1);
      const mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const poly = (pts, fill, stroke = true) => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke(); } };
      const gold = (a, b) => { const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]); g.addColorStop(0, '#fff1a8'); g.addColorStop(0.4, '#ffcf3a'); g.addColorStop(1, '#c98a10'); return g; };
      // the glow and its shadow on the shelf
      const pulse = 0.5 + 0.5 * Math.sin(now / (near > 0.7 ? 90 : near > 0 ? 180 : 300));
      const cx = (tfl[0] + tbr[0]) / 2, cy = (tfl[1] + tbr[1]) / 2 + up(y) * 0.45, rr = hw * K * 2.1;
      const halo = ctx.createRadialGradient(cx, cy, 10, cx, cy, rr); halo.addColorStop(0, `rgba(255,216,74,${0.28 + 0.24 * pulse})`); halo.addColorStop(1, 'rgba(255,216,74,0)');
      ctx.fillStyle = halo; ctx.beginPath(); ctx.ellipse(cx, cy, rr, rr * 0.7, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse((fl[0] + fr[0]) / 2, fl[1] + lift + 4, (fr[0] - fl[0]) * 0.6, 7, 0, 0, 7); ctx.fill();
      // the box: the side you can see, the front (darker gold at the side, lit gold at the front)
      if (x < B.W / 2) poly([fr, br, tbr, tfr], '#b8780c'); else poly([bl, fl, tfl, tbl], '#b8780c');
      poly([fl, fr, tfr, tfl], gold(tfl, fr));
      // the ribbon down the front and round it, both ways (pink, a dark edge)
      const rw = (fr[0] - fl[0]) * 0.13, a = mid(fl, fr, 0.5), b = mid(tfl, tfr, 0.5);
      ctx.fillStyle = '#ff4f8b'; ctx.strokeStyle = '#9c1d55'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.rect(a[0] - rw / 2, b[1], rw, a[1] - b[1]); ctx.fill(); ctx.stroke();
      const bandY = fl[1] - (fl[1] - tfl[1]) * 0.42, bandH = (fl[1] - tfl[1]) * 0.17;
      ctx.beginPath(); ctx.rect(fl[0] + 1, bandY - bandH / 2, fr[0] - fl[0] - 2, bandH); ctx.fill(); ctx.stroke();
      // the lid: a little wider than the box all round, a gold band at the top of the front and a lit top
      const o = hw * 0.1, lfl = P(x0 - o, yf + o, 1), lfr = P(x1 + o, yf + o, 1), lbl = P(x0 - o, yb - o, 1), lbr = P(x1 + o, yb - o, 1), lh = lidH(yf);
      const down = (p) => [p[0], p[1] + lh];
      if (x < B.W / 2) poly([down(lfr), down(lbr), lbr, lfr], '#b8780c'); else poly([down(lbl), down(lfl), lfl, lbl], '#b8780c');
      poly([down(lfl), down(lfr), lfr, lfl], gold(lfl, down(lfr)));
      poly([lfl, lfr, lbr, lbl], gold(lbl, lfr));
      // the ribbon over the lid, both ways, and down the lid's front
      const lw = rw * 0.9;
      const band = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1, nx = -dy / len * lw / 2, ny = dx / len * lw / 2 * 0.5;
        ctx.beginPath(); ctx.moveTo(p[0] + nx, p[1] + ny); ctx.lineTo(q[0] + nx, q[1] + ny); ctx.lineTo(q[0] - nx, q[1] - ny); ctx.lineTo(p[0] - nx, p[1] - ny); ctx.closePath(); ctx.fill(); ctx.stroke(); };
      ctx.fillStyle = '#ff4f8b'; ctx.strokeStyle = '#9c1d55'; ctx.lineWidth = 1.2;
      band(mid(lfl, lfr, 0.5), mid(lbl, lbr, 0.5)); band(mid(lfl, lbl, 0.5), mid(lfr, lbr, 0.5));
      const lm = mid(lfl, lfr, 0.5); ctx.beginPath(); ctx.rect(lm[0] - lw / 2, lm[1], lw, lh); ctx.fill(); ctx.stroke();
      // the bow: two pink loops and a knot, on the middle of the lid
      const k = mid(mid(lfl, lbr, 0.5), mid(lfr, lbl, 0.5), 0.5), s = hw * K * SC(y) / 50;
      ctx.fillStyle = '#ff6fa5'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(k[0], k[1]); ctx.bezierCurveTo(k[0] + sx * 10 * s, k[1] - 26 * s, k[0] + sx * 34 * s, k[1] - 18 * s, k[0] + sx * 26 * s, k[1] - 2 * s); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(k[0], k[1] - 2 * s, 5 * s, 0, 7); ctx.fill(); ctx.stroke();
      // the tag, on the front's left
      const tg = mid(mid(fl, fr, 0.24), mid(tfl, tfr, 0.24), 0.55);
      ctx.save(); ctx.translate(tg[0], tg[1]); ctx.rotate(-0.12); ctx.scale(s * 1.15, s * 1.15);
      ctx.fillStyle = '#fff3d6'; ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.roundRect(-16, -8, 32, 16, 3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#c3313f'; ctx.font = `900 5.6px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('GRAND', 0, -2.6); ctx.fillText('PRIZE', 0, 3.6);
      ctx.restore();
      // twinkles
      if (!calm) for (let i = 0; i < 4; i++) {
        const t = (now / 900 + i * 0.27) % 1, al = Math.sin(t * Math.PI), px = cx + Math.cos(i * 2.3 + 1) * (hw * K * SC(y) + 8), py = cy - up(y) * 0.5 + Math.sin(i * 1.7 + 2) * (up(y) * 0.6 + 6), r = 5.5 * al;
        ctx.fillStyle = `rgba(255,255,255,${al})`; ctx.beginPath(); ctx.moveTo(px, py - r); ctx.lineTo(px + r * 0.25, py - r * 0.25); ctx.lineTo(px + r, py); ctx.lineTo(px + r * 0.25, py + r * 0.25); ctx.lineTo(px, py + r); ctx.lineTo(px - r * 0.25, py + r * 0.25); ctx.lineTo(px - r, py); ctx.lineTo(px - r * 0.25, py - r * 0.25); ctx.closePath(); ctx.fill();
      }
    }
    // the pusher: a bar right across, its top deck going back under the back wall, its front face where it is now
    function pusher(pf) {
      const { acc, dark } = pal(), h0 = PH * SC(0), h1 = PH * SC(pf);
      ctx.fillStyle = mix(mix(dark, acc, 0.25), '#ffffff', 0.15);
      ctx.beginPath(); ctx.moveTo(PX(0, 0), YB - h0); ctx.lineTo(PX(B.W, 0), YB - h0); ctx.lineTo(PX(B.W, pf), PY(pf) - h1); ctx.lineTo(PX(0, pf), PY(pf) - h1); ctx.closePath(); ctx.fill();
      for (let y = 6; y < pf; y += 14) { ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(PX(0, y), PY(y) - PH * SC(y)); ctx.lineTo(PX(B.W, y), PY(y) - PH * SC(y)); ctx.stroke(); }
      const fg = ctx.createLinearGradient(0, PY(pf) - h1, 0, PY(pf)); fg.addColorStop(0, '#e6eaf2'); fg.addColorStop(0.45, '#9aa3b6'); fg.addColorStop(1, '#5a6278');
      ctx.fillStyle = fg; ctx.fillRect(PX(0, pf), PY(pf) - h1, PX(B.W, pf) - PX(0, pf), h1);
      ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(PX(0, pf), PY(pf) - h1, PX(B.W, pf) - PX(0, pf), h1);
      ctx.fillStyle = hexA(acc, 0.9); ctx.fillRect(PX(0, pf), PY(pf) - h1 * 0.62, PX(B.W, pf) - PX(0, pf), h1 * 0.16);       // a stripe in the accent
    }
    // the upper shelf's pusher, like the lower one but smaller, and its front edge: a band over the lower pusher's deck
    function pusherUp(pf) {
      const { acc, dark } = pal(), y = 1000 + pf, h0 = UPH * SC(1000), h1 = UPH * SC(y);
      ctx.fillStyle = mix(mix(dark, acc, 0.25), '#ffffff', 0.15);
      ctx.beginPath(); ctx.moveTo(PX(0, 1000), UY0 - h0); ctx.lineTo(PX(B.W, 1000), UY0 - h0); ctx.lineTo(PX(B.W, y), PY(y) - h1); ctx.lineTo(PX(0, y), PY(y) - h1); ctx.closePath(); ctx.fill();
      const fg = ctx.createLinearGradient(0, PY(y) - h1, 0, PY(y)); fg.addColorStop(0, '#e6eaf2'); fg.addColorStop(0.45, '#9aa3b6'); fg.addColorStop(1, '#5a6278');
      ctx.fillStyle = fg; ctx.fillRect(PX(0, y), PY(y) - h1, PX(B.W, y) - PX(0, y), h1);
      ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(PX(0, y), PY(y) - h1, PX(B.W, y) - PX(0, y), h1);
      ctx.fillStyle = hexA(acc, 0.9); ctx.fillRect(PX(0, y), PY(y) - h1 * 0.62, PX(B.W, y) - PX(0, y), h1 * 0.16);
    }
    function upperFront() {
      const { acc, dark } = pal(), y = 1000 + B.UP.lip, l = PX(0, y), r = PX(B.W, y), h = 18;
      const g = ctx.createLinearGradient(0, UY1, 0, UY1 + h); g.addColorStop(0, mix(acc, '#ffffff', 0.3)); g.addColorStop(1, mix(dark, acc, 0.35));
      ctx.fillStyle = g; ctx.fillRect(l, UY1, r - l, h);
      ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(l, UY1, r - l, h);
      ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillRect(l, UY1 + h, r - l, 6);       // (its shadow on the pusher below)
    }
    // the dropper on its rail, a coin in its mouth when you can drop, and a faint line down to where it'd land (the upper shelf)
    function dropper(T) {
      const x = B.dropperAt(T), sx = PX(x, 0), ready = canDrop() && performance.now() >= readyUntil;
      const ly = 1000 + B.landY(T), lx = PX(x, ly), lyS = PY(ly);
      if (ready) {
        const g = ctx.createLinearGradient(0, YD, 0, lyS); g.addColorStop(0, hexA(selfColor, 0.28)); g.addColorStop(1, hexA(selfColor, 0.04));
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(sx - 8, YD + 16); ctx.lineTo(sx + 8, YD + 16); ctx.lineTo(lx + 22, lyS); ctx.lineTo(lx - 22, lyS); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = hexA(selfColor, 0.6); ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(lx, lyS, B.DISC.r * K * SC(ly), RY(ly, B.DISC.r), 0, 0, 7); ctx.stroke();
      }
      const cg = ctx.createLinearGradient(0, YD - 14, 0, YD + 18); cg.addColorStop(0, '#f2f4f8'); cg.addColorStop(1, '#6a7286');
      ctx.fillStyle = cg; ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(sx - 30, YD - 16, 60, 32, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#16121e'; ctx.fillRect(sx - 18, YD + 10, 36, 6);       // the slot
      if (ready) { ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.ellipse(sx, YD + 13, 14, 4, 0, 0, 7); ctx.fill(); }
      ctx.fillStyle = ready ? hexA(selfColor, 1) : 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.arc(sx, YD - 3, 4.5, 0, 7); ctx.fill();
    }

    // ---------- the frames: each made whole as it comes (a whole one, then only what moved), drawn LAG behind the newest ----------
    let frames = [], cur = null, lastN = -1, off = null, raf = 0, lastTs = 0, fxT = 0;
    function ink(m) {
      if (!m || !Array.isArray(m.list)) return;
      if (!m.list.length && m.from === 0) { frames = []; cur = null; lastN = -1; return; }
      for (const f of m.list) {
        if (!f || !Number.isFinite(f.t) || !Array.isArray(f.d)) continue;
        if (frames.length && f.t <= frames[frames.length - 1].t) continue;
        if (f.k) cur = new Map();
        else if (!cur || f.n !== lastN + 1) { cur = null; lastN = f.n; continue; }       // (missed one: wait for the next whole frame)
        lastN = f.n;
        for (const id of f.x || []) cur.delete(id);
        for (let i = 0; i + 3 < f.d.length; i += 4) cur.set(f.d[i], [f.d[i + 1], f.d[i + 2] / 2, f.d[i + 3] / 2]);
        frames.push({ t: f.t, s: new Map(cur), c: Array.isArray(f.c) ? f.c : [], e: Array.isArray(f.e) ? f.e : [] });
      }
      const newest = frames.length ? frames[frames.length - 1].t : 0, cand = newest - performance.now();
      if (frames.length && (off === null || cand > off || cand < off - 2000)) off = cand;
      if (frames.length > 60) frames.splice(0, frames.length - 60);
      run();
    }
    // things falling off the lip, confetti, "+100"s, shouts: in glass units
    let falls = [], bits = [], pops = [], shoutAt = 0, shoutText = '', shoutBig = false;
    function burst(x, y, n, speed) {
      if (calm) n = Math.ceil(n / 4);
      for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s0 = speed * (0.4 + Math.random() * 0.8); bits.push({ x, y, vx: Math.cos(a) * s0, vy: Math.sin(a) * s0 - speed * 0.5, life: 0, max: 700 + Math.random() * 900, col: PARTY[i % PARTY.length], spin: Math.random() * 6 }); }
      if (bits.length > 500) bits.splice(0, bits.length - 500);
    }
    function pop(x, y, text, col, big) { pops.push({ x, y, text, col, big, life: 0 }); if (pops.length > 14) pops.shift(); }
    function shout(text, big) { shoutText = text; shoutBig = big; shoutAt = performance.now(); }
    const seatColor = (seat) => (seat === (v && v.you) ? selfColor : v && v.seats[seat] ? colorOf(v.seats[seat].name || '') : '#ffd84a');
    function happen(e) {
      const sx = PX(e[1], B.LIP), mine = v && e[3] === v.you && v.you >= 0;
      if (e[0] === 'p') {       // a disc over the lip: paid
        const n = e[2] === 3 ? e[5] || 1 : 1, big = e[2] === 1 || n >= 3;
        falls.push({ x: e[1], kind: e[2], flags: e[6] || e[2], life: 0, lost: false });
        if (mode !== 'hub' || mine) pop(sx, YL - 20, `+${fmt(e[2] === 1 ? v.pays.gold : v.pays.disc * n)}`, e[2] === 1 ? '#ffd84a' : mine || mode !== 'hub' ? selfColor : seatColor(e[3]), big);
        if (e[2] === 1) { burst(sx, YL, 40, 340); if (mine || mode !== 'hub') shout('GOLD!', false); }
        else if (e[2] === 3 && n >= 3) { burst(sx, YL, 24, 280); if (mine || mode !== 'hub') shout('STACK!', false); }       // (a pair of chips: just its pop)
      } else if (e[0] === 's') burst(PX(e[1], e[2]), PY(e[2]) - 10, 10, 120);       // a stack knocked over
      else if (e[0] === 'k') burst(PX(e[1], e[2]), PY(e[2]) - 30, 8, 140);       // a stack dropped in
      else if (e[0] === 'T') {       // the prize box over the lip
        falls.push({ x: e[1], kind: 2, life: 0, lost: false });
        burst(sx, YL, 180, 560); burst(CW / 2, CH * 0.4, 80, 420);
        holder.classList.remove('fWin', 'shake'); void holder.offsetWidth; holder.classList.add('fWin'); if (!calm) holder.classList.add('shake');
        clearTimeout(fxTimer); fxTimer = setTimeout(() => holder.classList.remove('fWin', 'shake'), 2600);
      } else if (e[0] === 'L') { falls.push({ x: e[1], kind: 2, life: 0, lost: true }); shout('SO CLOSE…', false); }
      else if (e[0] === 't') { shout('PRIZE BOX!', false); burst(PX(e[1], e[2]), PY(e[2]) - 80, 30, 260); }
      else if (e[0] === 'h' && e[3] < 2) { burst(PX(e[1], e[2]), PY(e[2]), 4, 60); }
    }
    function frame(ts) {
      raf = 0;
      if (!holder.classList.contains('on') || !v) return;
      if (!size()) { raf = requestAnimationFrame(frame); return; }
      if (!back) paintStill();
      if (lastTs && off !== null) off -= (ts - lastTs) * 0.002;
      const dt = Math.min(100, lastTs ? ts - lastTs : 16);
      lastTs = ts;
      const now = performance.now(), T = off === null ? 0 : now + off - LAG;
      // the discs between the two frames around T
      let list = [], flying = [];
      if (frames.length) {
        let i = frames.length - 1;
        while (i > 0 && frames[i].t > T) i--;
        const a = frames[i], b = frames[Math.min(frames.length - 1, i + 1)], u = b.t > a.t ? Math.max(0, Math.min(1, (T - a.t) / (b.t - a.t))) : 0;
        for (const [id, p] of a.s) { const q = u > 0 ? b.s.get(id) : null; list.push([id, p[0], q ? p[1] + (q[1] - p[1]) * u : p[1], q ? p[2] + (q[2] - p[2]) * u : p[2]]); }
        flying = a.c;
        for (const f of frames) { if (f.t <= fxT || f.t > T) continue; for (const e of f.e) happen(e); }
        fxT = Math.max(fxT, T);
        flyT = a.t;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(back, 0, 0);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      // back to front: the upper shelf's pusher and chips, the lower pusher going under the upper shelf's front edge, the lower chips
      list.sort((p, q) => p[3] - q[3]);
      const discsOn = (upper) => {
        for (const [, f, x, y] of list) {
          if (UPPER(y) !== upper) continue;
          if ((f & 3) === 2) { prizeBox(x, y, now, Math.max(0, (y - (B.LIP - 140)) / 140)); continue; }       // (its glow pulses faster the nearer the lip)
          chip(PX(x, y), PY(y), B.DISC.r * K * SC(y), RY(y, B.DISC.r), f, now);
        }
      };
      pusherUp(B.upperAt(T));
      discsOn(true);
      pusher(B.pusherAt(T));
      upperFront();
      discsOn(false);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(front, 0, 0); ctx.setTransform(scale, 0, 0, scale, 0, 0);
      fallsDraw(dt, now);
      dropper(T);
      flights(flying, T, now);
      confetti(dt);
      bulbs(now);
      shoutDraw(now);
      raf = requestAnimationFrame(frame);
    }
    let flyT = 0;
    // coins on their way down: from the dropper's mouth (the machine's stacks and box: from the top), growing as they come nearer, onto the shelf
    function flights(c, T, now) {
      for (let i = 0; i + 6 < c.length; i += 7) {
        const kind = c[i + 1] & 3, x = c[i + 2] / 2, y = c[i + 3] / 2, ms = c[i + 4] + (T - flyT), spill = c[i + 6] === 1, machine = kind >= 2 && !spill;
        const fall = spill ? B.UP.fall : machine ? 800 : B.DROP.fall, p = Math.max(0, Math.min(1, ms / fall)), e = p * p;
        if (kind === 2) { prizeBox(x, y, now, 0, (1 - e) * (PY(y) + 120)); continue; }       // (the machine's: from above the glass)
        const top = 1000 + B.UP.lip;       // (off the upper shelf: from its front edge, down onto the lower shelf)
        const x0 = spill ? PX(x, top) : machine ? PX(x, y) : PX(x, 0), y0 = spill ? PY(top) : machine ? -40 : YD + 14, x1 = PX(x, y), y1 = PY(y);
        if (spill) {
          const sc = SC(top) + (SC(y) - SC(top)) * e, rx = B.DISC.r * K * sc;
          chip(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e, rx, RY(top, B.DISC.r) + (RY(y, B.DISC.r) - RY(top, B.DISC.r)) * e, c[i + 1] + 4 * (c[i + 5] + 1), now);
          continue;
        }
        const sx = x0 + (x1 - x0) * e, sy = y0 + (y1 - y0) * e, rx = B.DISC.r * K * (0.74 + (SC(y) - 0.74) * e), ry = rx * (0.25 + 0.45 * e);
        chip(sx, sy, rx, ry, c[i + 1] + 4 * (c[i + 5] + 1), now);       // (its colours as it'll have them on the shelf)
      }
    }
    // off the lip: it tips over into the tray
    function fallsDraw(dt, now) {
      for (const f of falls) {
        f.life += dt; const p = f.life / 380; if (p >= 1) continue;
        const rx = B.DISC.r * K, sx = PX(f.x, B.LIP), sy = YL + 4 + p * p * 120;
        if (f.kind === 2) { ctx.globalAlpha = 1 - p * 0.7; prizeBox(f.x, B.LIP - B.BOX.hh, now, 1, -p * p * 140); ctx.globalAlpha = 1; }
        else chip(sx, sy, rx, rx * Math.max(0.1, 0.6 - 0.5 * p), f.flags, now, f.lost ? 0.6 * (1 - p) : 1 - p * 0.6);
      }
      falls = falls.filter((f) => f.life < 380);
    }
    function confetti(dt) {
      const s = dt / 1000;
      for (const q of bits) {
        q.life += dt; q.vy += 520 * s; q.vx *= 0.985; q.x += q.vx * s; q.y += q.vy * s; q.spin += s * 9;
        const f = 1 - q.life / q.max; if (f <= 0) continue;
        ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.spin); ctx.globalAlpha = Math.min(1, f * 1.6); ctx.fillStyle = q.col; ctx.fillRect(-3.5, -1.8, 7, 3.6); ctx.restore();
      }
      bits = bits.filter((q) => q.life < q.max);
      for (const p of pops) {
        p.life += dt; const f = p.life / 1200; if (f >= 1) continue;
        const sc = 1 + 0.4 * Math.sin(Math.min(1, f * 5) * Math.PI);
        ctx.save(); ctx.translate(p.x, p.y - 60 * f); ctx.scale(sc, sc); ctx.globalAlpha = f > 0.7 ? (1 - f) / 0.3 : 1;
        ctx.font = `900 ${p.big ? 30 : 22}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 5; ctx.strokeStyle = INK; ctx.strokeText(p.text, 0, 0); ctx.fillStyle = p.col; ctx.fillText(p.text, 0, 0);
        ctx.restore();
      }
      pops = pops.filter((p) => p.life < 1200);
    }
    // chasing bulbs along the top and down the sides (every colour while the prize box is on the shelf)
    function bulbs(now) {
      const hot = v && v.token && v.token.state === 'on', step = Math.floor(now / (hot ? 120 : 260)), pts = [];
      for (let i = 0; i <= 22; i++) pts.push([12 + i * (CW - 24) / 22, 12]);
      for (let i = 1; i <= 12; i++) { pts.push([12, 12 + i * 52]); pts.push([CW - 12, 12 + i * 52]); }
      const { acc, hi } = pal();
      pts.forEach(([x, y], i) => {
        const on = (i + step) % 3 === 0, col = hot ? `hsl(${(i * 25 + now / 5) % 360},100%,65%)` : i % 2 ? hi : acc;
        if (on) { ctx.globalAlpha = 0.35; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
        ctx.fillStyle = on ? col : 'rgba(255,255,255,.2)'; ctx.beginPath(); ctx.arc(x, y, 2.8, 0, 7); ctx.fill();
      });
    }
    function shoutDraw(now) {
      const len = shoutBig ? 3000 : 1500, t = shoutAt && now - shoutAt < len ? (now - shoutAt) / len : -1;
      if (t < 0) return;
      const inn = Math.min(1, t * 6), bounce = 1 + Math.sin(inn * Math.PI) * 0.3, out = t > 0.8 ? (1 - t) / 0.2 : 1, size = shoutBig ? 66 : 52;
      ctx.save(); ctx.translate(CW / 2, CH * 0.28); ctx.rotate(-0.08); ctx.scale(inn * bounce, inn * bounce); ctx.globalAlpha = out;
      ctx.font = `900 ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 10; ctx.strokeStyle = INK; ctx.strokeText(shoutText, 0, 0);
      const cols = shoutBig ? PARTY.map((c, i) => `hsl(${(i * 60 + now / 3) % 360},100%,62%)`) : shoutText === 'SO CLOSE…' ? ['#6fe8ff', '#b98cff', '#6fe8ff'] : ['#ffd84a', '#fff3d6', '#ffd84a'];
      const g = ctx.createLinearGradient(-220, 0, 220, 0); cols.forEach((c, i) => g.addColorStop(i / (cols.length - 1), c));
      ctx.fillStyle = g; ctx.fillText(shoutText, 0, 0);
      ctx.restore();
    }
    const run = () => { if (!raf) raf = requestAnimationFrame(frame); };

    // ---------- the machine's state ----------
    function draw() {
      if (!v) { holder.classList.remove('live'); return; }
      holder.classList.add('live');
      if (v.board && v.board !== B.rev) note('This machine is from a different Drift: its discs may not sit where you see them. Update Drift to play it properly.');
      if (off === null && Number.isFinite(v.clock)) off = v.clock - performance.now();       // (no frames yet: the pusher and dropper by the table's clock)
      sign.firstChild.textContent = mode === 'hub' ? 'Hub machine' : 'Just you';
      sign.lastChild.textContent = `${fmt(v.cost)} chips a coin`;
      payList.replaceChildren(el('div', 'cpHead', 'Over the lip'), row('Chip', `+${fmt(v.pays.disc)}`), row('Gold chip', `+${fmt(v.pays.gold)}`), row('Stack', `+${fmt(v.pays.disc)} a chip`), row('Prize box', `+${fmt(v.pays.box || 0)} and a scene token`),
        el('div', 'cpSmall', `The dropper sweeps across by itself: press Drop (or Space, or the glass) to let a coin go where it is. It lands on the top shelf, whose pusher shoves chips over its edge onto the bottom shelf, and the bottom pusher shoves them on. Slanted walls at the front funnel chips in towards the middle, and whatever goes over the front lip pays. About 1 coin in ${v.goldOdds} comes out gold. Every ${v.stackEvery || 80} coins the machine drops a stack in: get it over whole and every chip pays, but knock it and it topples. The prize box is heavy: it takes a lot of chips to shove it to the lip.${mode === 'hub' ? ' A disc pays whoever\'s coin last touched it.' : ''}`));
      tokDraw();
      histDraw();
      playersDraw();
      board();
      controls();
      moments();
      run();
    }
    const row = (a, b) => { const r = el('div', 'cpRow'); r.append(el('span', '', a), el('b', '', b)); return r; };
    function tokDraw() {
      const k = v.token || {}, on = k.state === 'on' || k.state === 'fall';
      tokEl2.className = 'cpTokState' + (on ? ' on' : '');
      tokEl2.replaceChildren(el('i', 'cpCoin'), el('span', '', on ? 'The prize box is on the shelf! Push it over the lip.' : k.left > 0 ? `Next prize box in ${fmt(k.left)} coin${k.left === 1 ? '' : 's'}` : 'The prize box is on its way'));
    }
    function histDraw() {
      const rows = (v.recent || []).slice(0, 5).map((r) => { const d = el('div', 'cpRow' + (r.mine ? ' mine' : '')); d.append(el('span', '', `${r.mine ? 'Your coin' : r.name + '\'s coin'}: ${r.box ? 'the prize box, ' : ''}${r.discs} chip${r.discs === 1 ? '' : 's'}${r.gold ? `, ${r.gold} gold` : ''}`), el('b', '', `+${fmt(r.won)}`)); return d; });
      histEl.classList.toggle('on', rows.length > 0);
      histEl.replaceChildren(el('div', 'cpHead', 'Lately'), ...rows);
    }
    function playersDraw() {
      const tags = v.seats.map((s, i) => {
        if (!s) return null;
        const t = el('div', 'bjTag cpTag' + (i === v.you ? ' me' : '') + (s.left ? ' gone' : '') + (s.outMs ? ' out' : ''));
        t.style.setProperty('--c', i === v.you ? selfColor : colorOf(s.name || ''));
        const ring = el('i', 'bjRing'), f = mode === 'hub' && !s.blocked && opts.face ? opts.face(s.id) : null;
        if (f) { ring.classList.add('av'); ring.append(f); }
        t.append(ring, el('span', 'nm', i === v.you ? 'You' : s.name), roll.num('cp:ch:' + s.id, s.chips, fmt, { cls: 'ch' }));
        return t;
      }).filter(Boolean);
      players.replaceChildren(el('div', 'cpHead', 'At the machine'), ...(tags.length ? tags : [el('div', 'cpSmall', 'Nobody. Sit down and drop a coin.')]),
        ...(v.watchers ? [el('div', 'cpSmall', `${v.watchers} waiting for a place`)] : []));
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
      boardEl.replaceChildren(el('div', 'bjBHead', 'Biggest from one coin'), ...(rows.length ? rows : [el('div', 'bjBNone', 'None yet. Push some chips over to get on the board.')]));
    }

    // ---------- what you can do ----------
    const tokEl = el('span', 'bjAmt bjTok ico-tok', '0 tokens');
    tokEl.title = 'Your scene tokens: spend them at Scene Slots to unlock a scene';
    function tokens(n) { const t = `${fmt(n)} token${n === 1 ? '' : 's'}`; if (tokEl.textContent !== t) tokEl.textContent = t; }
    function controls() {
      const m = me(), kids = [];
      const btn = (label, cls, fn, off2) => { const b = el('button', 'bjBtn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.onclick = fn; b.disabled = !!off2; return b; };
      let line = '', key = '';
      if (!m && v.watching >= 0) { line = `The machine is full. You're next for a place${v.watching ? ` (${v.watching + 1} in line)` : ''}.`; kids.push(btn('Leave the line', 'ghost', () => send({ op: 'stand' }))); key = 'w'; }
      else if (!m) { const full = v.seats.every(Boolean); line = full ? 'You\'re watching. The machine is full.' : 'You\'re watching the machine.'; kids.push(btn(full ? 'Get in line' : 'Sit down', 'primary', () => send({ op: 'sit' }))); key = 'n' + full; }
      else if (m.left) { line = 'You\'ve stood up.'; kids.push(btn('Sit back down', 'primary', () => send({ op: 'sit' }))); key = 'l'; }
      else if (m.outMs) { line = `Out of chips. Back in with ${fmt(v.back || v.start)} in `; kids.push(el('b', 'bjCount out', String(Math.ceil(m.outMs / 1000)))); key = 'o'; }
      else {
        const short = m.chips < v.cost;
        key = 'p' + short;
        const d = btn(`Drop · ${fmt(v.cost)}`, 'primary cpDrop', null, short);       // (on the press, not the click: timing is everything)
        d.onpointerdown = (e) => { if (e.button === 0) drop(); };
        d.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); drop(); } };
        if (short) kids.push(el('span', 'bjLine', `A coin is ${fmt(v.cost)} chips`));
        kids.push(d, el('span', 'bjAmt ico-chip', `${fmt(m.chips)} chips`), tokEl, btn('Stand up', 'ghost', () => send({ op: 'stand' })));
      }
      // (rebuilt only when what's in it changes: the views come often while the shelf pays, and rebuilding would drop the button
      // you're pressing)
      if (key === bar.dataset.key) {
        const a = bar.querySelector('.bjAmt.ico-chip'); if (a && m) a.textContent = `${fmt(m.chips)} chips`;
        readyDraw();
        return;
      }
      bar.dataset.key = key;
      bar.replaceChildren(...(line ? [el('span', 'bjLine', line)] : []), ...kids);
      readyDraw();
    }
    function readyDraw() {       // the Drop button dims for the moment till the next coin's ready
      const d = bar.querySelector('.cpDrop'); if (!d) return;
      d.classList.toggle('wait', performance.now() < readyUntil);
    }
    setInterval(() => {
      if (!v || !holder.classList.contains('on')) return;
      readyDraw();
      const m = me(); if (m && m.outMs) { const o = bar.querySelector('.bjCount.out'), ms = Math.max(0, m.outMs - (Date.now() - got)); if (o) o.textContent = String(Math.ceil(ms / 1000)); }
    }, 150);
    function note(text) {
      noteEl.textContent = text; noteEl.classList.add('on');
      clearTimeout(noteTimer); noteTimer = setTimeout(() => noteEl.classList.remove('on'), 3200);
    }

    // ---------- the token moments ----------
    function moments() {
      const k = v.token || {};
      if (wonSeen >= 0 && k.won > wonSeen && k.last) {
        if (k.last.mine) tokenMoment(); else shout(`${k.last.name.slice(0, 14).toUpperCase()} GOT A TOKEN!`, true);
      }
      if (tokSeen >= 0 && (v.tokens || 0) > tokSeen && !(k.last && k.last.mine && k.won > wonSeen)) tokenMoment();
      wonSeen = k.won || 0; tokSeen = v.tokens || 0;
    }
    function tokenMoment() {       // the point of the game: big, over the glass, for a moment
      shout('SCENE TOKEN!!', true);
      tokBig.lastChild.textContent = 'Spend it at Scene Slots to unlock a scene';
      tokBig.classList.remove('on'); void tokBig.offsetWidth; tokBig.classList.add('on');
      clearTimeout(tokTimer); tokTimer = setTimeout(() => tokBig.classList.remove('on'), 2800);
    }

    // colour helpers
    function hexRgb(h) { h = String(h || '#000').trim().replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h.slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    function mix(a, b, t) { const x = hexRgb(a), y = hexRgb(b); return '#' + x.map((v0, i) => Math.round(v0 + (y[i] - v0) * t).toString(16).padStart(2, '0')).join(''); }
    function hexA(h, a) { const [r, g, b] = hexRgb(h); return `rgba(${r},${g},${b},${a})`; }
    addEventListener('resize', () => { back = null; sprites.clear(); });

    return {
      view(nv, m) {
        const was = v;
        // (the view comes LAG ahead of the discs you see: shown when they are, so "+100" and the chips line up)
        const show = () => {
          v = nv; mode = m || ''; got = Date.now();
          if (!v) { frames = []; cur = null; lastN = -1; off = null; wonSeen = tokSeen = -1; holder.classList.remove('live'); return; }
          draw();
        };
        if (!nv || !was) show(); else setTimeout(show, LAG);
      },
      ink, note, tokens,
      colors(c) {
        colorOf = c.colorOf || colorOf; selfColor = c.self || selfColor;
        for (const [k, val] of Object.entries(c.vars || {})) { holder.style.setProperty(k, val); look[k] = val; }
        back = null; sprites.clear();
        if (v) draw();
      },
      box() { const r = cab.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; },
      felt: cab,
      state: () => v,
      _frames: () => frames, _drop: drop,       // (tests)
    };
  };
})();
