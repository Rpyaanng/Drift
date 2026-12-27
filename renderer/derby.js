/* Drift — the Cat Derby scene's table (docs/plans/token-grind.md §2.2). It only draws: the rules are in derby.js, played in
   main.js alone or on the hub with friends, and what it gets is the table as you see it (view). Your moves go back through
   send({ op, ... }), which app.js passes on.
     const t = window.driftDerby(holder, send, { face, me })   t.view(v, mode)   t.note(text)   t.colors({ colorOf, self, vars })   t.box()   t.tokens(n)
   On the felt, under the lamp: the track across the top, side-on, five lanes with a cat in each (Drift's cat, flat, each in
   its own fur), the gate on the left and the finish post on the right; under it the odds board (each cat's form, what a
   win and a place pay, and a column to pick your forecast in order), and beside that the forecast slip and how the race
   stands. Everyone at the table is down the left. The race comes in as positions a little at a time (view.track: a
   checkpoint every step ms), and the screen runs lag ms behind so it always has the next one: nothing here knows who wins
   until the winner is at the line. Names come from the hub: textContent only. */
(() => {
  const CHIPS = [10, 25, 100, 500];
  const FURS = [['#22c08a', '#128a62'], ['#ff9a3c', '#c2611a'], ['#ff8fc0', '#c9548a'], ['#b98cff', '#7451c4'], ['#f6e7b0', '#c4a964'], ['#8fb6e0', '#55779e'], ['#4a4458', '#25212f']];       // (renderer/crane.js)
  const INK = '#1a1230';
  const PLACES = ['1st', '2nd', '3rd', '4th', '5th'];
  // Sample the same positions as the canvas. Give every runner a turn before
  // returning to the battle for first on the home stretch.
  function raceCaller() {
    let race, previous, next, finished;
    const heard = new Set();
    return (v, ms, posAt, revealed) => {
      if (race !== v.race) {
        race = v.race;
        heard.clear();
        previous = null;
        next = v.gate + 700;
        finished = false;
      }
      if (finished || !v.track?.pts.length) return;
      const name = i => v.cats[i].name;
      if (v.phase === 'done') {
        if (!revealed) return;
        finished = true;
        const [a, b] = v.order.map(name);
        if (v.dead) return `Dead heat! ${a} and ${b} split the sardines!`;
        if (v.photo) return `${a} edges ${b} by a whisker!`;
        return `${a} wins! ${b} takes second.`;
      }
      if (v.phase !== 'racing' || ms < next) return;
      const x = v.cats.map((_, i) => posAt(i, ms));
      const order = x.map((_, i) => i).sort((a, b) => x[b] - x[a]);
      const [first, second] = order;
      if (x[first] === x[second] && !previous) return;
      next = v.stretch ? Infinity : ms + 2350;
      const last = previous;
      previous = { order, x };
      if (!last) {
        heard.add(first);
        return ms < v.gate + 1800 ? `They’re off! ${name(first)} breaks fastest!` : `${name(first)} leads the pack!`;
      }
      const gain = i => last.order.indexOf(i) - order.indexOf(i);
      const gap = x[first] - x[second];
      if (heard.size === order.length) {
        const a = name(first), b = name(second);
        if (gain(first)) return `${a} snatches the lead from ${name(last.order[0])}!`;
        if (gap < .012) return `${a} and ${b}, whisker to whisker!`;
        if (gap < last.x[first] - last.x[second] - .004) return `${b} is reeling in ${a}!`;
        return v.stretch ? `Home stretch! ${a} still leads!` : `${a} sets the pace. ${b} in pursuit!`;
      }
      const unseen = order.filter(i => !heard.has(i));
      const i = unseen.sort((a, b) => Math.abs(gain(b)) - Math.abs(gain(a)))[0];
      heard.add(i);
      const cat = name(i), rank = order.indexOf(i), place = PLACES[rank];
      if (!rank) return `${cat} takes the lead! There goes my money.`;
      const ahead = order[rank - 1];
      if (gain(i) > 0) {
        const passed = order.slice(rank + 1).find(j => last.order.indexOf(j) < last.order.indexOf(i));
        return `${cat} slips past ${name(passed)} into ${place}!`;
      }
      if (gain(i) < 0) return `${cat} drops to ${place}. Wake up, darling!`;
      if (x[ahead] - x[i] < .012) return `${cat} is on ${name(ahead)}’s tail!`;
      if (x[ahead] - x[i] < last.x[ahead] - last.x[i]) return `${cat} gains on ${name(ahead)} from ${place}!`;
      return rank === order.length - 1 ? `${cat} brings up the rear. Paid by the hour?` : `${cat} holds ${place} behind ${name(ahead)}.`;
    };
  }
  if (typeof window === 'undefined') { module.exports = { raceCaller }; return; }
  const { el, fmt, btn } = window.driftKit;       // (renderer/game-kit.js)
  const fx = (x) => (x >= 10 ? String(Math.round(x)) : String(Math.round(x * 100) / 100)) + '×';       // (3.4×, 1.35×, 12×)
  const roll = window.driftRoll;       // (roll.js: chip counts and winnings counting up)

  // ---------- Drift's cat, flat (renderer/whats-new/1.9.1/hero.svg catFlat, from #coCat): tail, body, ears, paws, face ----------
  const P = (d) => new Path2D(d);
  const CAT = {
    tail: P('M1150 800C1300 812 1452 730 1456 590C1459 494 1400 440 1335 448C1284 455 1266 502 1284 532C1300 558 1334 582 1327 640C1319 702 1268 742 1196 762Z'),
    body: P('M345 355C340 250 380 150 440 125C510 105 590 160 645 225C710 205 790 205 845 225C900 160 980 105 1050 125C1110 150 1145 250 1140 355C1220 430 1260 560 1245 660C1230 760 1170 820 1080 835C900 860 600 860 420 835C320 820 250 740 240 620C235 520 270 420 345 355Z'),
    earL: P('M425 335C425 262 445 205 468 198C508 194 552 224 580 258C524 274 474 300 425 335Z'),
    earR: P('M1059 335C1059 262 1039 205 1016 198C976 194 932 224 904 258C960 274 1010 300 1059 335Z'),
    pawL: P('M408 820C400 760 450 722 512 722C576 722 620 762 618 812C616 850 560 858 510 858C450 858 412 852 408 820Z'),
    pawR: P('M918 820C910 760 960 722 1022 722C1086 722 1130 762 1128 812C1126 850 1070 858 1020 858C960 858 922 852 918 820Z'),
    toes: P('M478 790v40M548 790v40M988 790v40M1058 790v40'),
    mouth: P('M690 552C690 594 738 596 750 562C762 596 810 594 810 552'),
    shut: P('M478 522Q545 586 612 522M883 522Q950 586 1017 522'),
  };
  const CAT_L = 240, CAT_R = 1456, CAT_T = 105, CAT_B = 860;       // (its box: the nose side is x 240, the tail's end 1456)
  // Cached cat body+face sprite (everything above the paws) per (fur, happy, height bucket)
  const catBodySprites = new Map();
  function catBodySprite(fur, happy, hPx) {
    const fi = fur % FURS.length, hb = Math.max(16, Math.round(hPx / 4) * 4), key = `${fi}:${happy ? 1 : 0}:${hb}`;
    let sp = catBodySprites.get(key); if (sp) return sp;
    if (catBodySprites.size > 48) catBodySprites.clear();
    const s = hb / (CAT_B - CAT_T), pad = 40, w = Math.ceil((1260 - CAT_L + pad * 2) * s), h = Math.ceil((CAT_B - CAT_T + pad * 2) * s);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d'), [f, deep] = FURS[fi], dark = fi === 6;
    c.scale(s, s); c.translate(-(CAT_L - pad), -(CAT_T - pad));
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.fillStyle = f; c.strokeStyle = INK;
    c.lineWidth = 34; c.fill(CAT.body); c.stroke(CAT.body);
    c.fillStyle = deep; c.fill(CAT.earL); c.fill(CAT.earR);
    c.save(); c.globalAlpha = 0.7; c.lineWidth = 12; c.stroke(CAT.toes); c.restore();
    c.fillStyle = 'rgba(255,143,184,.45)';
    c.beginPath(); c.ellipse(470, 630, 58, 30, 0, 0, Math.PI * 2); c.ellipse(1025, 630, 58, 30, 0, 0, Math.PI * 2); c.fill();
    const face = dark ? '#ffe08a' : INK;       // (the black cat's face is gold, as at the crane)
    c.strokeStyle = face; c.lineWidth = 22; c.stroke(CAT.mouth);
    if (happy) { c.lineWidth = 28; c.stroke(CAT.shut); }
    else {
      for (const ex of [545, 950]) {
        c.beginPath(); c.arc(ex, 530, 70, 0, Math.PI * 2); c.fillStyle = '#f4fff4'; c.fill(); c.lineWidth = 26; c.strokeStyle = INK; c.stroke();
        c.beginPath(); c.arc(ex - 8, 536, 32, 0, Math.PI * 2); c.fillStyle = '#1b1030'; c.fill();       // (looking ahead: mirrored, so - is right)
        c.beginPath(); c.arc(ex + 4, 522, 10, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
      }
    }
    sp = { cv, ox: CAT_L - pad, oy: CAT_T - pad, uw: w / s, uh: h / s };
    catBodySprites.set(key, sp);
    return sp;
  }
  // a cat on the canvas: its front at (x, base), h tall, facing right (the tail trailing), bob 0..1 up off the ground, stride
  // the paws' swing (-1..1), happy: eyes shut in a smile
  function drawCat(c, x, base, h, fur, o) {
    const s = h / (CAT_B - CAT_T), [f] = FURS[fur % FURS.length];
    c.save();
    c.translate(x, base - (o.bob || 0) * h * 0.12);
    c.rotate((o.lean || 0) * 0.06);
    c.scale(-s, s); c.translate(-CAT_L, -CAT_B);       // (mirrored: the nose to the right, at x)
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.fillStyle = f; c.strokeStyle = INK;
    c.lineWidth = 34; c.fill(CAT.tail); c.stroke(CAT.tail);
    const sw = o.stride || 0;
    c.save(); c.translate(sw * 60, -Math.max(0, sw) * 70);
    c.lineWidth = 30; c.fillStyle = f; c.fill(CAT.pawL); c.stroke(CAT.pawL); c.restore();
    c.save(); c.translate(-sw * 60, -Math.max(0, -sw) * 70);
    c.lineWidth = 30; c.fillStyle = f; c.fill(CAT.pawR); c.stroke(CAT.pawR); c.restore();
    const sp = catBodySprite(fur, !!o.happy, h);
    c.drawImage(sp.cv, sp.ox, sp.oy, sp.uw, sp.uh);
    c.restore();
  }
  // a small cat for the board and the slip (fixed markup: no names in it)
  const catSvg = (fur) => {
    const [f, deep] = FURS[fur % FURS.length];
    return `<svg viewBox="200 90 1300 800" class="dyIcon" aria-hidden="true"><g transform="translate(1696 0) scale(-1 1)" stroke-linejoin="round"><path d="M1150 800C1300 812 1452 730 1456 590C1459 494 1400 440 1335 448C1284 455 1266 502 1284 532C1300 558 1334 582 1327 640C1319 702 1268 742 1196 762Z" fill="${f}" stroke="${INK}" stroke-width="40"/>`
      + `<path d="M345 355C340 250 380 150 440 125C510 105 590 160 645 225C710 205 790 205 845 225C900 160 980 105 1050 125C1110 150 1145 250 1140 355C1220 430 1260 560 1245 660C1230 760 1170 820 1080 835C900 860 600 860 420 835C320 820 250 740 240 620C235 520 270 420 345 355Z" fill="${f}" stroke="${INK}" stroke-width="40"/>`
      + `<path d="M425 335C425 262 445 205 468 198C508 194 552 224 580 258C524 274 474 300 425 335Z M1059 335C1059 262 1039 205 1016 198C976 194 932 224 904 258C960 274 1010 300 1059 335Z" fill="${deep}"/>`
      + `<circle cx="545" cy="530" r="70" fill="#f4fff4" stroke="${INK}" stroke-width="26"/><circle cx="950" cy="530" r="70" fill="#f4fff4" stroke="${INK}" stroke-width="26"/><circle cx="537" cy="536" r="32" fill="#1b1030"/><circle cx="942" cy="536" r="32" fill="#1b1030"/></g></svg>`;
  };
  // What a forecast pays, as derby.js works it out (the same chances, the same rounding)
  function orderChance(p, order) { let left = 1, c = 1; for (const i of order) { c *= p[i] / left; left -= p[i]; if (left <= 1e-9) left = 1e-9; } return c; }
  const forecastPays = (p, order, fc) => Math.min(fc.max, Math.max(5, Math.floor(fc.edge / orderChance(p, order))));

  window.driftDerby = (holder, send, opts = {}) => {
    holder.innerHTML = '';
    const lampEl = el('div', 'bjLamp'), felt = el('div', 'dyFelt'), bar = el('div', 'bjBar'), noteEl = el('div', 'bjNote'), boardEl = el('div', 'bjBoard');
    holder.append(lampEl, felt, bar, noteEl, boardEl);
    felt.append(el('div', 'dyRail'));
    const sign = el('div', 'bjSign dySign'); sign.append(el('div', 'bjMode'), el('div', 'bjLimits'), el('div', 'bjTokHint', '◆ Scene token: call all five in order, 100 or more on it'));
    // the track
    const trackBox = el('div', 'dyTrack'), canvas = el('canvas', 'dyCanvas'), flashEl = el('div', 'dyFlash'), photoEl = el('div', 'dyPhoto', 'Photo finish'), resEl = el('div', 'dyResult');
    const tokBig = el('div', 'dyTokBig'); tokBig.append(el('i', 'dyCoin'), el('b', '', 'Scene token!'), el('span', '', 'You called all five'));
    trackBox.append(canvas, flashEl, photoEl, resEl, tokBig);
    // how the race stands, and the last winners
    const status = el('div', 'dyStatus'), stHead = el('div', 'dyStHead'), stBig = el('div', 'dyStBig'), hist = el('div', 'dyHist');
    status.append(stHead, stBig, hist);
    // the odds board
    const odds = el('div', 'dyOdds'), oddsHead = el('div', 'dyRow dyHead');
    oddsHead.append(el('span', 'nm', 'Runner'), el('span', 'fm', 'Form'), el('span', 'w', 'Win'), el('span', 'p', 'Place'), el('span', 'f', 'Order'));
    odds.append(oddsHead);
    const rows = [];
    for (let i = 0; i < 5; i++) {
      const r = el('div', 'dyRow'), nm = el('span', 'nm'), icon = el('i', 'dyIc'), name = el('b', ''), fm = el('span', 'fm');
      nm.append(el('em', 'ln', String(i + 1)), icon, name);
      const w = el('button', 'dyOdd w'), p = el('button', 'dyOdd p'), f = el('button', 'dyPick');
      for (const b of [w, p, f]) b.type = 'button';
      w.onclick = () => bet('w' + i); p.onclick = () => bet('p' + i); f.onclick = () => pickCat(i);
      r.append(nm, fm, w, p, f); odds.append(r);
      rows.push({ r, icon, name, fm, w, p, f, fur: -1 });
    }
    // the forecast slip
    const slip = el('div', 'dySlip'), slipHead = el('div', 'dySlipHead', 'Forecast: all five in order'), slots = el('div', 'dySlots'), slipPay = el('div', 'dySlipPay'), slipBtns = el('div', 'dySlipBtns'), slipHint = el('div', 'dySlipHint');
    slipHint.textContent = 'Chips, and a scene token with 100 or more on it. Call them in the board\'s order (the favourite first) and it comes in about 1 race in 30; a hunch, about 1 in 120.';
    slip.append(slipHead, slots, slipPay, slipBtns, slipHint);
    const players = el('div', 'dyPlayers');
    const brand = el('div', 'dyBrand'); brand.innerHTML = window.driftMark || ''; brand.append(el('span', '', 'DRIFT DERBY'));       // (fixed markup: Drift's mark, from renderer/blackjack.js)
    felt.append(sign, status, players, trackBox, odds, slip, brand);

    let v = null, mode = '', got = 0, chip = 25, noteTimer = 0, flashTimer = 0, tokTimer = 0, tokSeen = -1, flashedRace = -1;
    let pick = [], pickRace = -1;       // your forecast being picked, in order
    let colorOf = () => '#9fe3c8', selfColor = '#22c08a', pal = {};
    const me = () => (v && v.you >= 0 ? v.seats[v.you] : null);
    const canBet = () => { const m = me(); return !!(v && m && v.phase === 'betting' && !m.outMs && !m.left); };
    const colorFor = (i) => (i === v.you ? selfColor : colorOf((v.seats[i] || {}).name || ''));
    const left = () => (v ? Math.max(0, v.msLeft - (Date.now() - got)) : 0);
    const myForecast = () => { const m = me(); const b = m && m.bets.find(([k]) => k.includes('-')); return b ? { order: b[0].split('-').map(Number), amt: b[1] } : null; };

    function bet(key) {
      if (!canBet()) { if (v && v.phase === 'racing') note('They\'re off: no more bets'); return; }
      if (chip > me().chips) { note('Not enough chips for that one: pick a smaller chip'); return; }
      send({ op: 'tap' }); send({ op: 'move', m: { do: 'bet', key, amount: chip } });
    }
    function pickCat(i) {
      if (!canBet()) return;
      if (myForecast()) { note('One forecast a race: Undo or Clear to change it'); return; }
      const at = pick.indexOf(i);
      if (at >= 0) pick = pick.slice(0, at);       // (picked again: back to before it)
      else { pick.push(i); if (pick.length === 4) pick.push([0, 1, 2, 3, 4].find((k) => !pick.includes(k))); }       // (four called, the fifth is the one left)
      send({ op: 'tap' }); draw();
    }
    const boardOrder = () => [0, 1, 2, 3, 4].sort((a, b) => v.cats[b].p - v.cats[a].p);

    // ---------- the race on the screen: where each cat is at a moment (from the checkpoints, LAG behind) ----------
    const screenMs = () => (v && v.track ? v.msIn + (Date.now() - got) - (v.lag || 0) : 0);
    function posAt(i, ms) {       // 0 at the gate, 1 at the line (a little over in the run-in)
      const tr = v && v.track; if (!tr || !tr.pts.length) return 0;
      const pts = tr.pts, n = pts.length, k = ms / tr.step - tr.from;
      const at = (j) => pts[Math.max(0, Math.min(n - 1, j))][i] / 10000;
      if (k <= 0) return at(0);
      if (k >= n - 1) {
        if (v.phase === 'done' || n < 2) return at(n - 1);
        const vel = at(n - 1) - at(n - 2);       // (past the last checkpoint: carry on at its pace, never onto the line)
        return Math.min(0.999, at(n - 1) + vel * Math.min(1.5, k - (n - 1)));
      }
      const j = Math.floor(k), u = k - j, p0 = at(j - 1), p1 = at(j), p2 = at(j + 1), p3 = at(j + 2);       // (Catmull-Rom between checkpoints: no kinks)
      const x = p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
      return v.phase === 'racing' ? Math.min(0.999, x) : x;
    }

    // ---------- the line: the moment the winner reaches it on this screen, and the photo when it's close ----------
    // Nothing on the table says how it came out before the winner is at the line here (told). On a photo finish (view.photo:
    // the first two under 80 ms apart) the track gives way to a close-up first: the leaders run in to the line in slow motion
    // (CU.slow), the photo is taken as the winner's nose touches it, and it's held (CU.hold) with the margin on it, then the
    // result. main.js DY_CLOSEUP holds the sounds back as long (keep them the same).
    const CU = { slow: 1400, hold: 1300, span: 260, k: 0.0025 };       // span: ms of the race the slow motion covers; k: of the width a ms
    let cu = null, lineTimer = 0;
    const lineMs = () => v.fin[v.order[0]];
    const atLine = () => !!(v && v.phase === 'done' && v.order && v.fin && screenMs() >= lineMs());
    const cuOn = () => !!(cu && v && cu.race === v.race && performance.now() < cu.until);
    const told = () => atLine() && !cuOn();
    const placeOf = (c) => { const k = v.order.indexOf(c); return v.dead && k === 1 ? 0 : k; };       // 0 first (both, in a dead heat)
    const slotRight = (c, k) => { const p = placeOf(c); return v.dead && k <= 1 ? p === 0 : p === k; };       // a forecast's place k called right
    const verdict = () => { if (v.dead) return 'Dead heat!'; const gap = v.fin[v.order[1]] - v.fin[v.order[0]]; return gap < 30 ? 'By a whisker' : 'By a nose'; };
    function flash() { flashEl.classList.remove('on'); void flashEl.offsetWidth; flashEl.classList.add('on'); }
    function lineCheck() {       // true when the table should be drawn again (the winner just reached the line here)
      if (!v || v.phase !== 'done' || !v.order || !v.fin || flashedRace === v.race) return false;
      const ms = screenMs(), first = lineMs();
      clearTimeout(lineTimer);
      if (ms < first) { lineTimer = setTimeout(() => { if (v) draw(); }, first - ms + 20); return false; }       // (no frames in a window nobody's looking at: a timer)
      flashedRace = v.race;
      const late = ms - first;
      if (v.photo && late < 1500) {
        const t0 = performance.now() - late;
        cu = { race: v.race, t0, until: t0 + CU.slow + CU.hold, snapped: false };
        photoEl.textContent = 'Photo finish'; photoEl.classList.add('on');
        lineTimer = setTimeout(() => { photoEl.classList.remove('on'); if (v) draw(); }, cu.until - performance.now() + 20);
      } else if (late < 1500) flash();
      return true;
    }
    // the close-up: the leaders (the first two, and the third if it's near), each in a strip of its own, the line across them
    function paintCloseup(c, W, H, dpr) {
      const now = performance.now(), p = Math.min(1, (now - cu.t0) / CU.slow), e = 1 - (1 - p) * (1 - p);
      const tau = -CU.span * (1 - e), w = v.order[0], f0 = v.fin[w];       // tau: ms before the winner's moment, slowing into it
      if (p >= 1 && !cu.snapped) { cu.snapped = true; flash(); photoEl.textContent = verdict(); }
      const who = v.order.slice(0, 3).filter((cat, k) => k < 2 || v.fin[cat] - f0 <= 180);
      const n = who.length, top = H * 0.07, rowH = (H * 0.86) / n, lineX = W * 0.66, K = W * CU.k;
      c.fillStyle = '#17141d'; c.fillRect(0, 0, W, H);
      for (let r = 0; r < n; r++) { c.fillStyle = r % 2 ? pal.lane2 : pal.lane1; c.globalAlpha = 0.55; c.fillRect(0, top + r * rowH, W, rowH); }
      c.globalAlpha = 1;
      c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = dpr;
      for (let x = lineX % (W * 0.05); x < W; x += W * 0.05) { c.beginPath(); c.moveTo(x, top); c.lineTo(x, top + rowH * n); c.stroke(); }       // the photo's scale
      c.fillStyle = '#f4f1ea'; c.fillRect(lineX - dpr * 1.5, 0, dpr * 3, H);       // the line
      c.font = `700 ${Math.round(H * 0.045)}px "Segoe UI Variable Display", "Segoe UI", system-ui`; c.textBaseline = 'middle';
      who.forEach((i, r) => {
        const cat = v.cats[i], base = top + (r + 1) * rowH - rowH * 0.1, gap = v.fin[i] - f0;
        const x = lineX + (tau - gap) * K, ph = (f0 + tau) / 55 + i * 1.3;
        drawCat(c, x, base, rowH * 0.8, cat.fur, { bob: Math.abs(Math.sin(ph)) * 0.6, stride: Math.sin(ph), lean: 0.6 + 0.4 * Math.cos(ph), happy: cu.snapped && placeOf(i) === 0 });
        c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,.7)';
        c.fillText(`${i + 1}  ${cat.name}`, W * 0.015, top + r * rowH + rowH * 0.16);
        if (cu.snapped) {       // the margin, by the nose
          const txt = placeOf(i) === 0 ? (v.dead ? '1st =' : '1st') : `+${(gap / 1000).toFixed(3)} s`;
          c.textAlign = 'left'; c.fillStyle = placeOf(i) === 0 ? '#f7cf4a' : '#fff';
          c.fillText(txt, Math.max(lineX, x) + H * 0.03, top + r * rowH + rowH * 0.5);
        }
      });
      c.fillStyle = 'rgba(255,236,200,.05)'; c.fillRect(0, 0, W, H);       // (a photo's warmth)
    }

    let raf = 0, cw = 0, ch = 0, turf = null, turfKey = '', trackW = 0, trackH = 0, lastFrame = 0;
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver((entries) => {
        const r = entries[0] && entries[0].contentRect;
        if (r && r.width) { trackW = r.width; trackH = r.height; }
      }).observe(trackBox);
    }
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    function paint() {
      const c = canvas.getContext('2d'); if (!c || !v) return;
      if (!trackW) { const r = trackBox.getBoundingClientRect(); trackW = r.width; trackH = r.height; }
      const dpr = Math.min(2, window.devicePixelRatio || 1);       // (at most twice: as the other tables)
      const W = Math.max(2, Math.round(trackW * dpr)), H = Math.max(2, Math.round(trackH * dpr));
      if (W !== cw || H !== ch) { canvas.width = cw = W; canvas.height = ch = H; }
      c.clearRect(0, 0, W, H);
      if (cuOn()) { paintCloseup(c, W, H, dpr); return; }
      const top = H * 0.06, laneH = (H * 0.9) / 5, x0 = W * 0.11, x1 = W * 0.88;
      // the track itself doesn't move: drawn once for this size and these colours, then copied in each frame
      const key = [W, H, dpr, pal.lane1, pal.lane2].join('|');
      if (key !== turfKey || !turf) {
        turfKey = key;
        if (!turf) turf = document.createElement('canvas');
        turf.width = W; turf.height = H;
        paintTurf(turf.getContext('2d'), W, H, dpr, top, laneH, x0, x1);
      }
      const ms = screenMs(), off = !!v.track && ms >= (v.gate || 0);
      c.save();
      // A tracking shot between the wide gate and finish views. Use only
      // visible positions so the camera never gives away the result.
      let stretch = 1, shift = 0;
      if (off && !reducedMotion.matches) {
        let lead = 0, leadIdx = 0;
        for (let i = 0; i < v.cats.length; i++) {
          const p = posAt(i, ms);
          if (p > lead) { lead = p; leadIdx = i; }
        }
        const u = Math.max(0, Math.min(1, (lead - .05) / .2, (.99 - lead) / .18));
        const zoom = .24 * u * u * (3 - 2 * u);
        const pan = Math.max(0, Math.min(1, (lead - .14) / .68));
        const panY = Math.max(0, Math.min(1, (leadIdx + .5) / 5));
        // Extend the course horizontally without stretching the runners.
        stretch += 2.6 * zoom;
        shift = W * (stretch - 1) * pan;
        window.driftHouse?.track?.(holder, lead, panY);
        c.translate(-W * zoom * pan, -H * zoom * panY);
        c.scale(1 + zoom, 1 + zoom);
      }
      c.drawImage(turf, -shift, 0, W * stretch, H);
      const start = x0 * stretch - shift;
      // the gate: stalls at the start, lifted once they're off
      c.fillStyle = off ? 'rgba(255,255,255,.12)' : pal.gate;
      for (let i = 0; i <= 5; i++) c.fillRect(start - laneH * 0.12, top + i * laneH - dpr * 2, laneH * 0.14, dpr * 4);
      c.fillRect(start + (off ? -laneH * 0.12 : laneH * 0.02), top, laneH * 0.06, laneH * 5);
      paintCats(c, W, H, dpr, top, laneH, start, x1 * stretch - shift, ms);
      c.restore();
      c.font = `700 ${Math.round(laneH * .26)}px "Segoe UI Variable Display", "Segoe UI", system-ui`;
      c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,.55)';
      for (let i = 0; i < 5; i++) c.fillText(String(i + 1), W * .012, top + (i + .5) * laneH);
    }
    function paintTurf(c, W, H, dpr, top, laneH, x0, x1) {
      // the turf: five lanes, a shade apart, under the lamp
      for (let i = 0; i < 5; i++) {
        c.fillStyle = i % 2 ? pal.lane2 : pal.lane1; c.fillRect(0, top + i * laneH, W, laneH);
      }
      c.fillStyle = 'rgba(255,255,255,.035)';       // the mower's stripes across the turf
      for (let k = 0, sw = W * 0.045; k * sw < W; k += 2) c.fillRect(k * sw, top, sw, laneH * 5);
      const glow = c.createRadialGradient(W * 0.5, H * 0.35, 0, W * 0.5, H * 0.35, W * 0.55);
      glow.addColorStop(0, 'rgba(255,240,200,.14)'); glow.addColorStop(1, 'rgba(0,0,0,.25)');
      c.fillStyle = glow; c.fillRect(0, top, W, laneH * 5);
      c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = Math.max(1, dpr); c.setLineDash([10 * dpr, 10 * dpr]);
      for (let i = 1; i < 5; i++) { c.beginPath(); c.moveTo(0, top + i * laneH); c.lineTo(W, top + i * laneH); c.stroke(); }
      c.setLineDash([]);
      c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 2 * dpr;
      for (const y of [top, top + laneH * 5]) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }       // the rails
      c.fillStyle = 'rgba(255,255,255,.42)';       // and their posts
      for (let x = W * 0.015; x < W; x += W * 0.03) for (const y of [top, top + laneH * 5]) c.fillRect(x - dpr, y - laneH * 0.07, 2 * dpr, laneH * 0.14);
      for (let k = 1; k < 4; k++) {       // the furlong posts
        const x = x0 + (x1 - x0) * (k / 4);
        c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(x - dpr, top, 2 * dpr, laneH * 5);
      }
      const cell = laneH / 4;       // the finish line: a checked strip
      for (let y = 0; y < 20; y++) for (let k = 0; k < 2; k++) { c.fillStyle = (y + k) % 2 ? '#f4f1ea' : '#1a1230'; c.fillRect(x1 + k * cell * 0.5 - cell * 0.5, top + y * cell, cell * 0.5, cell); }
    }
    function paintCats(c, W, H, dpr, top, laneH, x0, x1, ms) {
      // the cats
      const done = v.phase === 'done' && v.order, wall = performance.now();
      for (let i = 0; i < 5; i++) {
        const cat = v.cats[i], base = top + (i + 1) * laneH - laneH * 0.1;
        const pos = posAt(i, ms), x = x0 + (x1 - x0) * pos;
        let bob = 0, stride = 0, lean = 0;
        const moving = v.track && ms > (v.gate || 0) && !(done && ms > v.fin[i] + 1400);
        if (moving) { const ph = pos * Math.PI * 2 * 26 + i * 1.3; bob = Math.abs(Math.sin(ph)); stride = Math.sin(ph); lean = 0.6 + 0.4 * Math.cos(ph); }
        else bob = 0.08 * (1 + Math.sin(wall / 420 + i * 1.7)) / 2;       // (waiting: breathing)
        const crossed = done && ms >= v.fin[i];
        if (moving) {       // turf kicked up behind, drifting back and fading (from where it is in the stride: no state kept)
          const tail = x - laneH * 0.78 * 1.6;
          for (let k = 0; k < 3; k++) {
            const q = ((pos * 26 - k / 3 + i * 0.2) % 1 + 1) % 1;
            c.fillStyle = `rgba(235,225,200,${(0.2 * (1 - q)).toFixed(3)})`;
            c.beginPath(); c.arc(tail + laneH * 0.1 - q * laneH * 0.55, base - laneH * (0.04 + q * 0.14), laneH * (0.04 + q * 0.07), 0, Math.PI * 2); c.fill();
          }
        }
        drawCat(c, x, base, laneH * 0.78, cat.fur, { bob, stride, lean, happy: crossed && placeOf(i) === 0 });
        // the lane's number, and once over the line, where it came
        c.font = `700 ${Math.round(laneH * 0.26)}px "Segoe UI Variable Display", "Segoe UI", system-ui`; c.textBaseline = 'middle';
        if (crossed) {
          const k = placeOf(i), tx =Math.min(W - laneH * 0.8, Math.max(x1, x) + laneH * 0.12), ty = top + (i + 0.5) * laneH;       // (past its nose and the post)
          c.fillStyle = k === 0 ? '#f7cf4a' : 'rgba(8,10,16,.7)'; c.beginPath(); c.roundRect(tx, ty - laneH * 0.2, laneH * 0.72, laneH * 0.4, laneH * 0.2); c.fill();
          c.fillStyle = k === 0 ? '#2a1a00' : '#fff'; c.textAlign = 'center'; c.fillText(PLACES[k], tx + laneH * 0.36, ty + dpr);
        }
      }
    }
    let comment = raceCaller();
    function frame(ts) {
      raf = 0;
      if (!holder.classList.contains('on') || !v) return;
      const df = window.driftFrame;
      if (df && df.covered()) { lastFrame = 0; return; }
      const cap = df ? df.fps() : 0;
      if (cap > 0 && lastFrame && ts - lastFrame < (1000 / cap) - 2) { raf = requestAnimationFrame(frame); return; }
      lastFrame = ts;
      if (lineCheck()) draw();       // (the winner at the line: the table says so, or the close-up starts; draw() paints and carries on)
      else { paint(); run(); }
      if (v.phase === 'racing' || v.phase === 'done') {
        const ms = screenMs(), call = comment(v, ms, posAt, told());
        if (call) {
          let lead = 0;
          for (let i = 0; i < v.cats.length; i++) { const p = posAt(i, ms); if (p > lead) lead = p; }
          window.driftHouse?.derbyCall?.(holder, call, .11 + .77 * Math.min(1, lead), v.phase === 'done');
        }
      }
    }
    const run = () => { if (!raf && !(window.driftFrame && window.driftFrame.covered())) raf = requestAnimationFrame(frame); };
    if (window.driftFrame) window.driftFrame.onUncover(() => { if (holder.classList.contains('on') && v) run(); });

    // ---------- the table ----------
    function draw() {
      if (!v) { holder.classList.remove('live'); return; }
      holder.classList.add('live');
      if (pickRace !== v.race) { pick = []; pickRace = v.race; }
      lineCheck();
      sign.children[0].textContent = mode === 'hub' ? 'Room table' : 'Just you';
      sign.children[1].textContent = `Min ${v.min} · Max ${fmt(v.spot)} a bet`;
      statusDraw();
      oddsDraw();
      slipDraw();
      playersDraw();
      board();
      controls();
      if (told()) resultDraw(); else resEl.classList.remove('on');
      if (v.phase !== 'done') photoEl.classList.remove('on');
      holder.classList.toggle('myTurn', canBet() && !me().ready);
      moments();
      paint(); run();
    }
    const winners = () => (v.dead ? `Dead heat: ${v.cats[v.order[0]].name} and ${v.cats[v.order[1]].name}` : `${v.cats[v.order[0]].name} wins`);
    function statusDraw() {
      stHead.textContent = `Race ${v.race + (v.phase === 'betting' || v.phase === 'idle' ? 1 : 0)}`;
      const big = [];
      if (v.phase === 'betting' || v.phase === 'idle') {
        big.push(el('span', '', 'Place your bets'));
        if (v.msLeft) big.push(el('b', 'bjCount', String(Math.ceil(left() / 1000))));
      } else if (v.phase === 'racing') big.push(el('span', 'off', v.stretch ? 'The run for home!' : 'They\'re off!'));
      else if (v.order && !told()) big.push(el('span', 'off', cuOn() ? 'Photo finish…' : 'At the line…'));
      else if (v.order) {
        for (const c of v.order.slice(0, v.dead ? 2 : 1)) { const ic = el('i', 'dyIc'); ic.innerHTML = catSvg(v.cats[c].fur); big.push(ic); }
        big.push(el('span', 'won', winners()));
      }
      stBig.replaceChildren(...big);
      hist.replaceChildren(...v.history.map((c, k) => { const b = el('i', 'dyIc' + (k === 0 ? ' last' : '')); b.innerHTML = catSvg(v.cats[c].fur); b.title = v.cats[c].name; return b; }));
      hist.classList.toggle('empty', !v.history.length);
    }
    function oddsDraw() {
      const m = me(), mine = new Map(m ? m.bets : []), on = canBet(), fc = myForecast(), shown = fc ? fc.order : pick;
      const others = new Map();       // bet key -> how many others have it
      v.seats.forEach((s, i) => { if (s && i !== v.you) for (const [k] of s.bets) others.set(k, (others.get(k) || 0) + 1); });
      const fav = v.phase === 'betting' ? boardOrder()[0] : -1;
      rows.forEach((row, i) => {
        const c = v.cats[i];
        if (row.fur !== c.fur) { row.icon.innerHTML = catSvg(c.fur); row.fur = c.fur; }
        row.name.textContent = c.name;
        row.fm.textContent = c.form.length ? c.form.slice().reverse().join(' ') : '–';       // (oldest first, the last race on the right)
        const res = told() ? placeOf(i) : -1;
        row.r.className = 'dyRow' + (i === fav ? ' fav' : '') + (res === 0 ? ' first' : res === 1 ? ' second' : '');
        for (const [b, key, pays] of [[row.w, 'w' + i, c.win], [row.p, 'p' + i, c.place]]) {
          const amt = mine.get(key) || 0, n = others.get(key) || 0;
          const kids = [el('b', 'x', pays ? fx(pays) : '–')];
          if (amt) kids.push(el('span', 'mine', fmt(amt)));
          if (n) kids.push(el('span', 'oth', `+${n}`));
          b.replaceChildren(...kids);
          b.disabled = !on || !pays;
          b.classList.toggle('on', !!amt);
          b.classList.toggle('won', res >= 0 && !!amt && (key[0] === 'w' ? res === 0 : res <= 1));
          b.title = pays ? `${c.name} to ${key[0] === 'w' ? 'win' : 'come first or second'}: a chip comes back ${fx(pays)}` : `${c.name} is too short a price to back`;
        }
        const k = shown.indexOf(i);
        row.f.textContent = k >= 0 ? PLACES[k] : on && !fc ? '+' : '';
        row.f.disabled = !on || !!fc;
        row.f.className = 'dyPick' + (k >= 0 ? ' in' : '') + (k >= 0 && res >= 0 ? (slotRight(i, k) ? ' right' : ' wrong') : '');
      });
    }
    function slipDraw() {
      const fc = myForecast(), m = me(), on = canBet(), shown = fc ? fc.order : pick, res = told() ? v.order : null;
      slots.replaceChildren(...[0, 1, 2, 3, 4].map((k) => {
        const s = el('div', 'dySlot'), c = shown[k];
        s.append(el('em', '', PLACES[k]));
        if (c !== undefined) { const ic = el('i', 'dyIc'); ic.innerHTML = catSvg(v.cats[c].fur); s.append(ic, el('span', '', v.cats[c].name)); s.classList.add('in'); if (res) s.classList.add(slotRight(c, k) ? 'right' : 'wrong'); }
        else s.append(el('span', 'q', '?'));
        return s;
      }));
      const full = shown.length === 5;
      const pays = fc ? m.fcPays : full && v.cats.every((c) => c.p > 0) ? forecastPays(v.cats.map((c) => c.p), shown, v.fc || { edge: 0.5, max: 500 }) : 0;
      const pay = [];
      if (fc) pay.push(el('span', '', `${fmt(fc.amt)} on · pays `), el('b', '', fx(pays)), el('span', '', ' and a '), el('i', 'dyCoin'), el('span', '', ' token'));
      else if (full) pay.push(el('span', '', 'Pays '), el('b', '', fx(pays)), el('span', '', ' and a '), el('i', 'dyCoin'), el('span', '', ' token'));
      else pay.push(el('span', 'dim', on ? `Pick the ${PLACES[shown.length]} on the board` : 'Pick five on the board while bets are open'));
      if (res && fc) pay.splice(0, pay.length, el('span', m.fc ? 'hit' : 'dim', m.fc ? (v.dead ? 'It came in, in a dead heat!' : 'It came in!') : 'Not this time'));
      slipPay.replaceChildren(...pay);
      const kids = [];
      if (on && !fc) {
        kids.push(btn(`Bet ${fmt(chip)}`, 'primary', () => { bet(shown.join('-')); }, !full || chip > m.chips));
        kids.push(btn('Board\'s order', 'ghost', () => { pick = boardOrder(); send({ op: 'tap' }); draw(); }));
        kids.push(btn('Clear', 'ghost', () => { pick = []; draw(); }, !pick.length));
      }
      slipBtns.replaceChildren(...kids);
      slip.classList.toggle('placed', !!fc);
    }
    function resultDraw() {       // after the line: the first three, big, on the track
      if (!v || !told()) return;
      const kids = v.order.slice(0, 3).map((c) => { const k = placeOf(c), d = el('div', 'dyRes r' + k), ic = el('i', 'dyIc'); ic.innerHTML = catSvg(v.cats[c].fur); d.append(el('em', '', PLACES[k]), ic, el('b', '', v.cats[c].name)); return d; });
      if (v.dead) kids.unshift(el('div', 'dyResDead', 'Dead heat'));
      const m = me();
      if (m && m.played) kids.push(m.net > 0 ? roll.line('dyResNet up', 'You win ', roll.num(`dy:won:${v.race}`, m.net, fmt, { cls: '', from0: true }), '') : el('div', 'dyResNet', m.net < 0 ? `You lose ${fmt(-m.net)}` : 'You break even'));
      resEl.replaceChildren(...kids);
      resEl.classList.add('on');
    }
    const chipsShown = (s) => (v.phase === 'done' && !told() ? s.chips - (s.won || 0) : s.chips);       // (what's won comes in once it's told)
    function playersDraw() {
      const fin = told();
      const tags = v.seats.map((s, i) => {
        if (!s) return null;
        const t = el('div', 'bjTag dyTag' + (i === v.you ? ' me' : '') + (s.outMs ? ' out' : '') + (s.left ? ' gone' : '') + (s.ready && v.phase === 'betting' ? ' ready' : ''));
        t.style.setProperty('--c', colorFor(i));
        const ring = el('i', 'bjRing'), f = mode === 'hub' && !s.blocked && opts.face ? opts.face(s.id) : null;
        if (f) { ring.classList.add('av'); ring.append(f); }
        const up = !s.outMs && fin && s.played && s.net > 0;
        const extra = s.outMs ? 'Out of chips' : fin && s.played ? (s.net < 0 ? `−${fmt(-s.net)}` : 'Even') : s.staked ? `${fmt(s.staked)} on` : '';
        t.append(ring, el('span', 'nm', i === v.you ? 'You' : s.name), roll.num('dy:ch:' + s.id, chipsShown(s), fmt, { cls: 'ch' }),
          ...(up ? [roll.num(`dy:net:${v.race}:${s.id}`, s.net, (n) => '+' + fmt(n), { cls: 'ex up', from0: true })] : extra ? [el('span', 'ex', extra)] : []),
          ...(s.fc && fin ? [el('i', 'dyCoin')] : []), ...(s.ready && v.phase === 'betting' ? [el('span', 'rd', '✓')] : []));
        return t;
      }).filter(Boolean);
      players.replaceChildren(...tags);
    }
    function board() {       // the hub's biggest wins on one race (hub.js gameBoard): a hub's table only
      const list = mode === 'hub' && Array.isArray(v.records) ? v.records : null;
      boardEl.classList.toggle('on', !!list);
      if (!list) return;
      const mine = opts.me ? opts.me() : '';
      const rs = list.map((x, i) => {
        const row = el('div', 'bjBRow' + (x.id === mine ? ' me' : '') + (x.ago < 8000 ? ' fresh' : ''));
        const f = !x.blocked && opts.face ? opts.face(x.id) : null;
        row.append(el('b', 'rk', String(i + 1)), f || el('i', 'nf'), el('span', 'nm', x.id === mine ? 'You' : x.name), el('span', 'amt', '+' + fmt(x.win)));
        return row;
      });
      boardEl.replaceChildren(el('div', 'bjBHead', 'Biggest wins'), ...(rs.length ? rs : [el('div', 'bjBNone', 'None yet. Win a race to get on the board.')]));
    }

    // ---------- what you can do ----------
    const tokEl = el('span', 'bjAmt bjTok ico-tok', '0 tokens');
    tokEl.title = 'Your scene tokens: spend them at Scene Slots to unlock a scene';
    function tokens(n) { const t = `${fmt(n)} token${n === 1 ? '' : 's'}`; if (tokEl.textContent !== t) tokEl.textContent = t; }
    function controls() {
      const m = me(), kids = [];
      const mv = (what) => () => send({ op: 'move', m: { do: what } });
      let line = '';
      if (!m && v.watching >= 0) { line = `The table is full. You're next for a place${v.watching ? ` (${v.watching + 1} in line)` : ''}.`; kids.push(btn('Leave the line', 'ghost', () => send({ op: 'stand' }))); }
      else if (!m) { const full = v.seats.every(Boolean); line = full ? 'You\'re standing. The table is full.' : 'You\'re standing, watching the race.'; kids.push(btn(full ? 'Get in line' : 'Sit down', 'primary', () => send({ op: 'sit' }))); }
      else if (m.left) { line = 'You\'ve stood up. Your bets still run.'; kids.push(btn('Sit back down', 'primary', () => send({ op: 'sit' }))); }
      else if (m.outMs) { line = `Out of chips. Back in with ${fmt(v.back || v.start)} in `; kids.push(el('b', 'bjCount out', String(Math.ceil(m.outMs / 1000)))); }
      else if (v.phase === 'betting') {
        for (const c of CHIPS) {
          const b = el('button', 'chip c' + c + (c === chip ? ' sel' : ''), String(c)); b.type = 'button'; b.title = `Bet ${c} a click`;
          b.disabled = c > m.chips;
          b.onclick = () => { chip = c; send({ op: 'tap' }); controls(); slipDraw(); };
          kids.push(b);
        }
        kids.push(el('span', 'bjAmt', m.staked ? `${fmt(m.staked)} on` : 'Click the odds'));
        kids.push(btn('Undo', 'ghost', mv('undo'), !m.staked), btn('Clear', 'ghost', mv('clear'), !m.staked));
        if (!m.staked && m.again) kids.push(btn('Same again', '', mv('again')));
        const others = v.seats.some((s, i) => s && i !== v.you && !s.outMs && !s.left);
        kids.push(btn(m.ready ? (others ? 'Waiting…' : 'Off they go…') : m.staked ? 'Race' : others ? 'Skip this race' : 'Race', m.ready ? '' : 'primary', mv('race'), !m.staked && !others));
      } else if (v.phase === 'racing') line = m.played ? 'No more bets. Go on…' : 'No more bets. You\'re watching this one.';
      else if (v.phase === 'done' && v.order && !told()) line = cuOn() ? 'Photo finish. Hold on…' : 'At the line…';
      else if (v.phase === 'done' && v.order) {
        const w = winners();
        line = m.played && m.net > 0 ? roll.line('bjLine', `${w}. You win `, roll.num(`dy:bar:${v.race}`, m.net, fmt, { cls: 'bjWon', from0: true }), '!')
          : `${w}. ` + (!m.played ? 'You sat this one out.' : m.net < 0 ? `You lose ${fmt(-m.net)}.` : 'You break even.');
      }
      if (m && !m.outMs && !m.left) kids.push(el('span', 'bjAmt ico-chip', `${fmt(chipsShown(m))} chips`), tokEl);
      if (m && !m.left && (v.phase === 'done' || (v.phase === 'betting' && !m.staked))) kids.push(btn('Stand up', 'ghost', () => send({ op: 'stand' })));
      bar.replaceChildren(...(line ? [typeof line === 'string' ? el('span', 'bjLine', line) : line] : []), ...kids);
      bar.dataset.phase = v.phase;
    }
    function tickTimers() {
      if (!v || !holder.classList.contains('on') || (window.driftFrame && window.driftFrame.covered())) return;
      const c = stBig.querySelector('.bjCount'), cs = String(Math.ceil(left() / 1000)); if (c && c.textContent !== cs) c.textContent = cs;       // (written only when it changes)
      const m = me();
      if (m && m.outMs) { const o = bar.querySelector('.bjCount.out'), ms = Math.max(0, m.outMs - (Date.now() - got)); const os = String(Math.ceil(ms / 1000)); if (o && o.textContent !== os) o.textContent = os; }
    }
    let tickTimer = 0;
    const syncTick = (on) => {
      if (on && !tickTimer) tickTimer = setInterval(tickTimers, 200);
      else if (!on && tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
    };

    // ---------- the moments: the lamp answers how your race went; the token, big ----------
    let lampRace = -1;
    function moments() {
      const m = me();
      if (v.phase === 'done' && !told()) return;       // (the photo's still being looked at: the lamp and the token wait for it)
      if (v.phase === 'done' && m && m.played && lampRace !== v.race) {
        lampRace = v.race;
        lamp(m.fc ? 'fBj' : m.net > 0 ? (m.net >= 500 ? 'fBj' : 'fWin') : m.net < 0 ? 'fLose' : '');
      }
      const n = v.tokens || 0;
      if (tokSeen >= 0 && n > tokSeen) tokenMoment();
      tokSeen = n;
    }
    function lamp(k) {
      holder.classList.remove('fBj', 'fWin', 'fLose');
      if (!k) return;
      void holder.offsetWidth;
      holder.classList.add(k);
      clearTimeout(flashTimer); flashTimer = setTimeout(() => holder.classList.remove(k), 2600);
    }
    function tokenMoment() {       // the point of the game: big, over the track, for a while
      const fc = myForecast();
      tokBig.lastChild.textContent = fc ? `You called all five: ${fc.order.map((c) => v.cats[c].name).join(', ')}` : 'You called all five';
      tokBig.classList.remove('on'); void tokBig.offsetWidth; tokBig.classList.add('on');
      clearTimeout(tokTimer); tokTimer = setTimeout(() => tokBig.classList.remove('on'), 3200);
    }
    function note(text) {
      noteEl.textContent = text; noteEl.classList.add('on');
      clearTimeout(noteTimer); noteTimer = setTimeout(() => noteEl.classList.remove('on'), 3200);
    }
    let lastVars = {};
    function readPalette(vars) {       // the track's colours, from the palette's --bj… (canvas can't read CSS variables itself)
      if (vars) lastVars = vars;
      const get = (k, d) => String(lastVars[k] || '').trim() || d;
      const felt = get('--bjFelt', '#1d5a43'), deep = get('--bjFeltDeep', '#0f3326'), acc = get('--bjAccent', '#22c08a');
      const mix = (a, b, t) => {       // (two hex colours; anything else falls back to the first)
        const h = (s) => { const m = /^#([0-9a-f]{6})$/i.exec(s); return m ? [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16)) : null; };
        const x = h(a), y = h(b); if (!x || !y) return a;
        return '#' + x.map((q, k) => Math.round(q + (y[k] - q) * t).toString(16).padStart(2, '0')).join('');
      };
      pal = { lane1: mix(felt, '#ffffff', 0.06), lane2: mix(felt, deep, 0.35), gate: mix(acc, '#ffffff', 0.4) };
    }
    readPalette();

    const raceSeatKey = (s) => (s ? s.seats.map((x) => (x ? `${x.id}:${x.left ? 1 : 0}:${x.outMs ? 1 : 0}` : '')).join('|') + ':' + s.you + ':' + s.watching : '');
    return {
      view(nv, m) {
        syncTick(!!nv);
        const was = v;
        if (!nv || nv.phase === 'betting') comment = raceCaller();
        v = nv; mode = m || ''; got = Date.now();
        if (!v) { tokSeen = -1; pick = []; flashedRace = -1; cu = null; clearTimeout(lineTimer); resEl.classList.remove('on'); photoEl.classList.remove('on'); draw(); return; }
        // 400 ms racing checkpoints only advance v.track/v.msIn: skip full table DOM rebuild unless phase/race/stretch/seats changed
        if (was && was.phase === 'racing' && v.phase === 'racing' && was.race === v.race && was.stretch === v.stretch && raceSeatKey(was) === raceSeatKey(v)) { run(); return; }
        draw();
      },
      note, tokens,
      colors(c) {
        colorOf = c.colorOf || colorOf; selfColor = c.self || selfColor;
        for (const [k, val] of Object.entries(c.vars || {})) holder.style.setProperty(k, val);
        readPalette(c.vars);
        if (v) draw();
      },
      box() { const r = felt.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; },
      felt,
      state: () => v,
      _posAt: (i, ms) => posAt(i, ms),       // (tests)
    };
  };
})();
