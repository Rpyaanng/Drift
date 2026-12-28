/* Drift — the coin pusher scene (docs/plans/token-grind.md §2.1). It only draws: the rules and the discs are in pusher.js, run
   in main.js alone or on the hub with friends. What it gets is the machine as you see it (view) and the discs as frames (ink:
   every 1/30 s that something moved; a whole one now and then, only what moved between). Your moves go back through
   send({ op, ... }), which app.js passes on.
     const t = window.driftPusher(holder, send, { face, me })   t.view(v, mode)   t.ink({ rev, from, list })   t.note(text)   t.colors(...)   t.box()   t.tokens(n)
   The cabinet is in the middle: through its glass, a shelf of chips seen from a little above and in front, the pusher bar
   sliding at the back, and above and behind it a second, smaller shelf with its own pusher, the dropper sweeping across the top.
   Drop (or Space, or a press on the glass) lets a coin go where the dropper is. Hit each rail star to send the next coin
   straight into the lower shelf as a Meteor or Surge. An ordinary drop lands on the upper shelf, whose pusher shoves
   chips off its front edge onto the lower shelf, where the lower pusher shoves them into the rest. Slanted walls near the front funnel them in, and whatever goes over the
   front lip pays. Now and then the machine drops a stack of chips in (over the lip whole, every chip in it pays; knocked
   hard, it topples into loose chips), and every so often the prize box, glowing: heavy, slow to shove, and over the lip it pays
   its chips and a scene token. Names
   come from the room, so they're put in with textContent, never as markup. */
(() => {
  const B = window.driftPusherBoard;
  const LAG = 110;       // ms the discs are drawn behind the newest frame, so a late one doesn't make them stutter
  const { el, fmt, btn, typing, mix, hexA, INK, FONT, PARTY } = window.driftKit;       // (renderer/game-kit.js)
  const CAB = window.driftCabinet;       // (renderer/cabinet-fx.js)
  const roll = window.driftRoll;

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
    const heat = el('i', 'cpHeat');
    tray.append(el('span', '', 'PAYS HERE'), heat);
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
    let surge = false;
    const wide = () => charged() && v.surge && surge;
    function swapShot() {
      surge = !surge;
      controls();
    }
    function drop() {
      if (!v || !canDrop() || performance.now() < readyUntil) return;
      readyUntil = performance.now() + (v.reload || 700);
      const x = B.dropperAt(shownT());
      send({ op: 'move', m: { do: 'drop', key: wide() ? 'surge' : '', amount: Math.round(x * 10) / 10 } });
      holder.classList.remove('dropping'); void holder.offsetWidth; holder.classList.add('dropping');
      setTimeout(() => holder.classList.remove('dropping'), 180);
      readyDraw();
    }
    glass.addEventListener('pointerdown', (e) => { if (e.button === 0 && canDrop()) { e.preventDefault(); drop(); } });
    addEventListener('keydown', (e) => {
      if (holder.inert || !holder.classList.contains('on') || !v || !canDrop() || typing(e.target) || document.querySelector('#panel.open.show')) return;
      if (charged() && v.surge && e.code === 'KeyQ' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) swapShot(); return;
      }
      if (e.target.closest?.('.cpSwap')) return;
      if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) drop(); }
    }, true);

    // ---------- the canvas ----------
    const ctx = canvas.getContext('2d');
    let back = null, front = null, scale = 1;       // (front: the slanted walls, drawn over the lower shelf's chips)
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    function size() {
      const k = CAB.fit(canvas, glass);
      if (!k) return false;
      if (k === 2) { back = null; sprites.clear(); }
      scale = canvas.width / CW;
      return true;
    }
    const layer = () => CAB.layer(canvas, scale);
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
    let chipColsCache = null, chipRimCache = '';
    function chipColors() {
      if (chipColsCache) return chipColsCache;
      const { acc, hi, dark, felt } = pal();
      chipColsCache = [acc, mix(acc, '#ffffff', 0.35), hi, mix(hi, acc, 0.5), mix(dark, acc, 0.45), mix(felt, '#ffffff', 0.15)];
      chipRimCache = mix(acc, '#000000', 0.4);
      return chipColsCache;
    }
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
      c.fillStyle = gold ? 'rgba(130,80,0,.85)' : 'rgba(0,0,0,.28)'; c.font = `900 ${gold ? 19 : 17}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(gold ? v.pays.gold : v.pays.disc), 0, 1);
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
      if (!chipColsCache) chipColors();
      const th = Math.max(3, rx * 0.2), base = kind === 1 ? '#c98a10' : chipRimCache;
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
    const M = B.METEOR;
    const charged = () => v.stars === M.full;
    function targets(x, ready) {
      if (v.stars == null || !me()) return;
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (charged() && !v.surge) {
        ctx.fillStyle = '#ffdf83'; ctx.font = `900 34px ${FONT}`;
        ctx.fillText('★  AIM YOUR METEOR  ★', CW / 2, 52);
      } else M.targets.forEach((cx, i) => {
        const active = ready && B.starAt(x, charged()) === i, lit = charged() ? active : v.stars & (1 << i);
        const sx = PX(cx, 0), w = PX(cx + M.radius, 0) - sx;
        const color = lit ? '#ffda56' : active ? '#81ffef' : '#c1b5fa';
        ctx.fillStyle = hexA(color, active ? 0.36 : 0.13);
        ctx.fillRect(sx - w, 60, w * 2, 87);
        ctx.strokeStyle = color; ctx.lineWidth = active ? 5 : 3;
        ctx.beginPath(); ctx.roundRect(sx - w, 34, 2 * w, 113, 15); ctx.stroke();
        if (charged()) {
          const half = PX(cx + M.bank, 0) - sx;
          ctx.fillStyle = active ? '#ffdb64' : '#ffc35b99';
          ctx.fillRect(sx - half, 88, 2 * half, 59);
        }
        ctx.fillStyle = lit ? color : '#211936';
        ctx.beginPath(); ctx.roundRect(sx - w, 34, 2 * w, 55, 14); ctx.fill(); ctx.stroke();
        ctx.fillStyle = lit ? '#542d18' : color; ctx.font = `900 42px ${FONT}`;
        ctx.fillText(lit ? '★' : '☆', sx, 62);
      });
      ctx.restore();
    }
    // Use the same boundaries as the physics. Clip the lane at the sloping walls.
    let wave = null, dropperGrad = null, eventT = 0;
    const onEvent = (e) => happen(e, eventT);
    function lane(x, shot, progress) {
      const color = shot === M ? '#ffb344' : '#54f6ff';
      const edge = (y, side) => {
        const wall = Math.max(0, (y - B.WALL.y) * B.WALL.x / (B.LIP - B.WALL.y));
        return PX(Math.min(B.W - wall, Math.max(wall, x + side * shot.width)), y);
      };
      const y = shot.y + progress * (shot.end - shot.y);
      ctx.save();
      ctx.beginPath();
      for (const side of [-1, 1]) {
        for (let k = 0; k <= 8; k++) {
          const row = y + (shot.end - y) * (side < 0 ? k : 8 - k) / 8;
          ctx.lineTo(edge(row, side), PY(row));
        }
      }
      ctx.closePath(); ctx.fillStyle = hexA(color, progress ? 0.28 : 0.13); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 3;
      if (!progress) { ctx.setLineDash([10, 7]); ctx.stroke(); }
      ctx.setLineDash([]); ctx.lineWidth = progress ? 9 : 4;
      ctx.beginPath(); ctx.moveTo(edge(y, -1), PY(y)); ctx.lineTo(edge(y, 1), PY(y)); ctx.stroke();
      ctx.restore();
    }
    function dropper(T) {
      const x = B.dropperAt(T), sx = PX(x, 0), ready = canDrop() && performance.now() >= readyUntil;
      targets(x, ready);
      const shot = wide() ? B.SURGE : M;
      if (wave && T - wave.time >= 320) wave = null;
      if (wave && !calm) lane(wave.x, wave.shot, (T - wave.time) / 320);
      if (v.surge && charged() && ready) lane(x, shot, 0);
      const aim = wide() ? '#54f6ff' : charged() ? '#ffb344' : selfColor;
      const ly = charged() ? shot.y : 1000 + B.landY(T), lx = PX(x, ly), lyS = PY(ly);
      if (ready) {
        const g = ctx.createLinearGradient(0, YD, 0, lyS); g.addColorStop(0, hexA(aim, 0.28)); g.addColorStop(1, hexA(aim, 0.04));
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(sx - 8, YD + 16); ctx.lineTo(sx + 8, YD + 16); ctx.lineTo(lx + 22, lyS); ctx.lineTo(lx - 22, lyS); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = hexA(aim, 0.8); ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(lx, lyS, B.DISC.r * K * SC(ly), RY(ly, B.DISC.r), 0, 0, 7); ctx.stroke();
      }
      const cg = dropperGrad || (dropperGrad = (() => {
        const g = ctx.createLinearGradient(0, YD - 14, 0, YD + 18);
        g.addColorStop(0, '#f2f4f8'); g.addColorStop(1, '#6a7286');
        return g;
      })());
      ctx.fillStyle = cg; ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(sx - 30, YD - 16, 60, 32, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#16121e'; ctx.fillRect(sx - 18, YD + 10, 36, 6);       // the slot
      if (ready) { ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.ellipse(sx, YD + 13, 14, 4, 0, 0, 7); ctx.fill(); }
      ctx.fillStyle = ready ? hexA(selfColor, 1) : 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.arc(sx, YD - 3, 4.5, 0, 7); ctx.fill();
    }

    // ---------- the frames: each made whole as it comes (a whole one, then only what moved), drawn LAG behind the newest ----------
    let frames = [], cur = null, lastN = -1, off = null, raf = 0, lastTs = 0, fxT = 0;
    const AT = { a: null, b: null, u: 0 };
    function ink(m) {
      if (!m || !Array.isArray(m.list)) return;
      if (!m.list.length && m.from === 0) { wave = null; clearRun(); frames = []; cur = null; lastN = -1; off = null; fxT = 0; return; }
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
    let falls = [], shoutAt = 0, shoutText = '', shoutBig = false;
    const { burst, pop, confetti, shoutText: shoutLine, bulbs: bulbRow } = CAB.effects(ctx, { calm, spread: 900, cap: 500, keep: 14, flake: [-3.5, -1.8, 7, 3.6],
      pop: { ms: 1200, rise: 60, grow: 0.4, growK: 5, wobble: false, size: 22, big: 30, line: 5 }, shout: { inn: 6, bounce: 0.3, line: 10, half: 220 } });
    function shout(text, big) { shoutText = text; shoutBig = big; shoutAt = performance.now(); }
    const seatColor = (seat) => (seat === (v && v.you) ? selfColor : v && v.seats[seat] ? colorOf(v.seats[seat].name || '') : '#ffd84a');
    let chain = 0, total = 0;
    const hits = [];
    function clearRun() {
      hits.length = chain = total = 0;
      tray.firstChild.textContent = 'PAYS HERE';
      tray.classList.remove('hot');
      heat.style.transform = 'scaleX(0)';
    }
    function updateRun(now, added = false) {
      const before = chain;
      while (hits.length && now - hits[0].at >= B.STREAK.ms) {
        const hit = hits.shift();
        chain -= hit.n;
        total -= hit.amount;
      }
      if (!chain) { clearRun(); return; }
      const mult = v.hotStreak ? B.multiplier(chain) : 1;
      if (added || before !== chain) {
        const label = mult > 1 ? `HOT STREAK ${mult.toFixed(2)}×` : chain > 1 ? 'CASCADE' : 'PAID';
        tray.firstChild.textContent = `${label}  ·  ${chain} CHIP${chain === 1 ? '' : 'S'}  +${fmt(total)}`;
        tray.classList.toggle('hot', mult > 1);
      }
      // Time until the current tier drops, even when extra chips keep it active.
      let spare = chain - Math.min(B.STREAK.cap, chain - chain % B.STREAK.step);
      let i = 0;
      while (i + 1 < hits.length && spare >= hits[i].n) spare -= hits[i++].n;
      heat.style.transform = `scaleX(${Math.min(1, 1 - (now - hits[i].at) / B.STREAK.ms)})`;
    }
    function happen(e, time) {
      const sx = PX(e[1], B.LIP), mine = v && e[3] === v.you && v.you >= 0;
      if (e[0] === 'p') {       // a disc over the lip: paid
        const n = e[2] === 3 ? e[5] || 1 : 1, big = e[2] === 1 || n >= 3;
        const amount = e[7] ?? (e[2] === 1 ? v.pays.gold : v.pays.disc * n), mult = e[8] || 1;
        if (mine) {
          hits.push({ at: e[9] ?? time, n, amount });
          chain += n; total += amount;
          updateRun(time, true);
          if (mult > 1 && B.multiplier(chain - n) < mult) burst(sx, YL, 48, 380);
        }
        falls.push({ x: e[1], kind: e[2], flags: e[6] || e[2], life: 0, lost: false });
        if (mode !== 'hub' || mine) pop(sx, YL - 20, `+${fmt(amount)}`, mult > 1 ? '#ffab42' : e[2] === 1 ? '#ffd84a' : mine || mode !== 'hub' ? selfColor : seatColor(e[3]), big || mult > 1);
        if (e[2] === 1) { burst(sx, YL, 40, 340); if (mine || mode !== 'hub') shout('GOLD!', false); }
        else if (e[2] === 3 && n >= 3) { burst(sx, YL, 24, 280); if (mine || mode !== 'hub') shout('STACK!', false); }       // (a pair of chips: just its pop)
      } else if (e[0] === 'bank' && mine) {
        pop(PX(e[1], 0), YD + 85, '★ BANKED', '#ffe081', true);
      } else if (e[0] === 'meteor' || e[0] === 'surge') {
        const isWide = e[0] === 'surge';
        wave = { x: e[1], time, shot: isWide ? B.SURGE : M };
        burst(PX(e[1], e[2]), PY(e[2]), 64, 390);
        if (mine) pop(PX(e[1], e[2]), PY(e[2]) - 40, isWide ? 'SURGE!' : 'METEOR!', isWide ? '#54f6ff' : '#ffcd55', true);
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
    const discPool = [];
    let drawList = [];
    function frame(ts) {
      raf = 0;
      if (!holder.classList.contains('on') || !v) return;
      const df = window.driftFrame;
      if (df && df.covered()) { lastTs = 0; return; }
      const cap = df ? df.fps() : 0;
      if (cap > 0 && lastTs && ts - lastTs < (1000 / cap) - 2) { raf = requestAnimationFrame(frame); return; }
      if (!size()) { raf = requestAnimationFrame(frame); return; }
      if (!back) paintStill();
      if (lastTs && off !== null) off -= (ts - lastTs) * 0.002;
      const dt = Math.min(100, lastTs ? ts - lastTs : 16);
      lastTs = ts;
      const now = performance.now(), T = off === null ? 0 : now + off - LAG;
      // the discs between the two frames around T
      let listLen = 0, flying = [];
      if (frames.length) {
        const { a, b, u } = CAB.around(frames, T, AT);
        for (const [id, p] of a.s) {
          const q = u > 0 ? b.s.get(id) : null;
          let item = discPool[listLen];
          if (!item) { item = { f: 0, x: 0, y: 0 }; discPool[listLen] = item; }
          item.f = p[0]; item.x = q ? p[1] + (q[1] - p[1]) * u : p[1]; item.y = q ? p[2] + (q[2] - p[2]) * u : p[2];
          drawList[listLen++] = item;
        }
        drawList.length = listLen;
        flying = a.c;
        eventT = T;
        fxT = CAB.events(frames, fxT, T, onEvent);
        flyT = a.t;
      } else drawList.length = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(back, 0, 0);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      // back to front: the upper shelf's pusher, the lower pusher going under the upper shelf's front edge, that edge, then the
      // upper shelf's chips (over its edge, so a chip hanging off it isn't cut by it) and the lower chips
      drawList.sort((p, q) => p.y - q.y);
      const discsOn = (upper) => {
        for (let i = 0; i < drawList.length; i++) {
          const d = drawList[i], y = d.y;
          if (UPPER(y) !== upper) continue;
          if ((d.f & 3) === 2) { prizeBox(d.x, y, now, Math.max(0, (y - (B.LIP - 140)) / 140)); continue; }       // (its glow pulses faster the nearer the lip)
          chip(PX(d.x, y), PY(y), B.DISC.r * K * SC(y), RY(y, B.DISC.r), d.f, now);
        }
      };
      pusherUp(B.upperAt(T));
      pusher(B.pusherAt(T));
      upperFront();
      discsOn(true);
      discsOn(false);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(front, 0, 0); ctx.setTransform(scale, 0, 0, scale, 0, 0);
      if (hits.length) updateRun(T);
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
        if (c[i + 6] >= 2 && !calm) {
          const blue = c[i + 6] === 3;
          const tail = ctx.createLinearGradient(sx, sy, sx, sy - 145);
          tail.addColorStop(0, blue ? '#deffff' : '#fff19a'); tail.addColorStop(0.38, blue ? '#24e4ffcc' : '#ff883bcc'); tail.addColorStop(1, blue ? '#188aff00' : '#ff366000');
          ctx.fillStyle = tail; ctx.beginPath(); ctx.moveTo(sx - rx, sy);
          ctx.lineTo(sx - (x1 - x0) * 0.3, sy - 145); ctx.lineTo(sx + rx, sy); ctx.fill();
        }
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
    // chasing bulbs along the top and down the sides (every colour while the prize box is on the shelf)
    const BULBS = [];
    for (let i = 0; i <= 22; i++) BULBS.push([12 + i * (CW - 24) / 22, 12]);
    for (let i = 1; i <= 12; i++) { BULBS.push([12, 12 + i * 52]); BULBS.push([CW - 12, 12 + i * 52]); }
    let bulbNow = 0, bulbHot = false, bulbAcc = '', bulbHi = '';
    const bulbCol = (i) => (bulbHot ? `hsl(${(i * 25 + bulbNow / 5) % 360},100%,65%)` : i % 2 ? bulbHi : bulbAcc);
    function bulbs(now) {
      const hot = charged() || chain >= 3 || (v && v.token && v.token.state === 'on'), step = Math.floor(now / (hot ? 120 : 260));
      const { acc, hi } = pal();
      bulbNow = now; bulbHot = !!hot; bulbAcc = acc; bulbHi = hi;
      bulbRow(BULBS, step, 3, bulbCol, 7, 2.8, 'rgba(255,255,255,.2)');
    }
    const CLOSE = ['#6fe8ff', '#b98cff', '#6fe8ff'], GOLD = ['#ffd84a', '#fff3d6', '#ffd84a'];
    function shoutDraw(now) {
      const len = shoutBig ? 3000 : 1500, t = shoutAt && now - shoutAt < len ? (now - shoutAt) / len : -1;
      if (t < 0) return;
      const cols = shoutBig ? PARTY.map((c, i) => `hsl(${(i * 60 + now / 3) % 360},100%,62%)`) : shoutText === 'SO CLOSE…' ? CLOSE : GOLD;
      shoutLine(shoutText, t, CW / 2, CH * 0.28, -0.08, shoutBig ? 66 : 52, cols);
    }
    const run = () => { if (!raf && !(window.driftFrame && window.driftFrame.covered())) raf = requestAnimationFrame(frame); };
    if (window.driftFrame) window.driftFrame.onUncover(() => { if (holder.classList.contains('on') && v) run(); });

    // ---------- the machine's state ----------
    function draw() {
      if (!v) { holder.classList.remove('live'); return; }
      holder.classList.add('live');
      if (v.board && v.board !== B.rev) note('This machine is from a different Drift: its discs may not sit where you see them. Update Drift to play it properly.');
      if (off === null && Number.isFinite(v.clock)) off = v.clock - performance.now();       // (no frames yet: the pusher and dropper by the table's clock)
      sign.firstChild.textContent = mode === 'hub' ? 'Room machine' : 'Just you';
      sign.lastChild.textContent = `${fmt(v.cost)} chips a coin`;
      const payKey = `${v.hotStreak}:${v.surge}:${v.stars != null}:${mode}:${v.pays.disc}:${v.pays.gold}:${v.pays.box}:${v.goldOdds}:${v.stackEvery}`;
      if (payList.dataset.k !== payKey) {
        payList.dataset.k = payKey;
        sprites.clear();
        payList.replaceChildren(el('div', 'cpHead', 'Over the lip'), row('Chip', `+${fmt(v.pays.disc)}`), row('Gold chip', `+${fmt(v.pays.gold)}`), row('Stack', `+${fmt(v.pays.disc)} a chip`), row('Prize box', `+${fmt(v.pays.box || 0)} and a scene token`),
          ...(v.hotStreak ? [el('div', 'cpSmall', `Hot streak · Collect ${B.STREAK.step} chips in ${B.STREAK.ms / 1000}s for an extra ${B.STREAK.percent}% per set, up to ${B.multiplier(B.STREAK.cap).toFixed(2)}×. Each chip in a stack counts.`)] : []),
          el('div', 'cpSmall', `Press Space, Drop or the glass to release a coin. ${v.surge ? 'Light all three stars. Press Q to switch between Meteor (hard, narrow hit) and Surge (gentle, wide push). Line up a row of chips beyond the outlined area to push them over. Hit the narrow gold stripe to keep a star. ' : v.stars != null ? 'Hit all three stars in any order. Aim your next drop to slam a Meteor straight into the lower shelf. ' : ''}Push chips over the front edge to collect. About 1 in ${v.goldOdds} coins is gold. A stack drops every ${v.stackEvery || 80} coins.${mode === 'hub' ? ' A disc pays whoever\'s coin last touched it.' : ''}`));
      }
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
      let line = '', key = '';
      if (!m && v.watching >= 0) { line = `The machine is full. You're next for a place${v.watching ? ` (${v.watching + 1} in line)` : ''}.`; kids.push(btn('Leave the line', 'ghost', () => send({ op: 'stand' }))); key = 'w'; }
      else if (!m) { const full = v.seats.every(Boolean); line = full ? 'You\'re watching. The machine is full.' : 'You\'re watching the machine.'; kids.push(btn(full ? 'Get in line' : 'Sit down', 'primary', () => send({ op: 'sit' }))); key = 'n' + full; }
      else if (m.left) { line = 'You\'ve stood up.'; kids.push(btn('Sit back down', 'primary', () => send({ op: 'sit' }))); key = 'l'; }
      else if (m.outMs) { line = `Out of chips. Back in with ${fmt(v.back || v.start)} in `; kids.push(el('b', 'bjCount out', String(Math.ceil(m.outMs / 1000)))); key = 'o'; }
      else {
        const short = m.chips < v.cost;
        key = 'p' + short + charged() + wide() + v.surge;
        const d = btn(`${wide() ? '≈ Surge' : charged() ? '★ Meteor' : 'Drop'} · ${fmt(v.cost)}`, 'primary cpDrop', null, short);       // (on the press, not the click: timing is everything)
        d.onpointerdown = (e) => { if (e.button === 0) drop(); };
        d.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); drop(); } };
        if (short) kids.push(el('span', 'bjLine', `A coin is ${fmt(v.cost)} chips`));
        kids.push(d);
        if (charged() && v.surge) {
          d.classList.add('charged');
          d.classList.toggle('wide', surge);
          const swap = btn(surge ? 'Q · Meteor' : 'Q · Surge', 'ghost cpSwap', swapShot);
          swap.title = 'Switch shot without spending chips';
          kids.push(swap);
        }
        kids.push(el('span', 'bjAmt ico-chip', `${fmt(m.chips)} chips`), tokEl, btn('Stand up', 'ghost', () => send({ op: 'stand' })));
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
    let tickTimer = 0;
    const tickPusher = () => {
      if (!v || !holder.classList.contains('on') || (window.driftFrame && window.driftFrame.covered())) return;
      readyDraw();
      const m = me(); if (m && m.outMs) { const o = bar.querySelector('.bjCount.out'), ms = Math.max(0, m.outMs - (Date.now() - got)); if (o) o.textContent = String(Math.ceil(ms / 1000)); }
    };
    const syncTick = (on) => {
      if (on && !tickTimer) tickTimer = setInterval(tickPusher, 150);
      else if (!on && tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
    };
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

    addEventListener('resize', () => { back = null; sprites.clear(); });

    let viewGen = 0;
    return {
      view(nv, m) {
        syncTick(!!nv);
        const gen = nv ? viewGen : ++viewGen;
        // (the view comes LAG ahead of the discs you see: shown when they are, so "+100" and the chips line up)
        const show = () => {
          if (gen !== viewGen) return;
          v = nv; mode = m || ''; got = Date.now();
          if (!v) { wave = null; surge = false; clearRun(); frames = []; cur = null; lastN = -1; off = null; fxT = 0; wonSeen = tokSeen = -1; holder.classList.remove('live'); return; }
          draw();
        };
        if (!nv || !v) show(); else setTimeout(show, LAG);
      },
      ink, note, tokens,
      colors(c) {
        colorOf = c.colorOf || colorOf; selfColor = c.self || selfColor;
        for (const [k, val] of Object.entries(c.vars || {})) { holder.style.setProperty(k, val); look[k] = val; }
        back = null; chipColsCache = null; sprites.clear();
        if (v) draw();
      },
      box() { const r = cab.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; },
      felt: cab,
      state: () => v,
      _frames: () => frames, _drop: drop,       // (tests)
    };
  };
})();
