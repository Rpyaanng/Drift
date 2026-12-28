// Drift — the coin pusher, the rules and the discs (docs/plans/token-grind.md §2.1). One shared machine: a shelf of chips shoved
// back and forth by a pusher bar, and everyone at it drops coins onto the same shelf. Pure, like crane.js: no Electron, no DOM,
// no timers of its own. Whoever runs it (main.js alone, hub.js for a hub) calls tick() often (every 50 ms): the discs are
// worked out up to now, and each 1/30 s that anything moved is kept as a frame for the screens (ink(from), as the crane's
// prizes go out).
//
//   const t = createTable({ now, rand, times, wallet });  t.sit(id, name)  t.move(id, { do: 'drop', amount: x })  t.tick()
//
// A coin costs `cost` chips (the casino's wallet: wallet.js). The dropper sweeps across the top by itself, and Drop lets a coin
// go where it is: the move carries the x the screen showed (`amount`), checked against where the dropper has been in the last
// `late` ms. The coin lands on the upper shelf, just in front of its pusher, and becomes a disc there; 1 in `goldOdds` comes out
// gold (a plain coin landing mostly on another chip sits on top of it: a stack, PILE). The upper pusher (opposite the lower one)
// shoves what's up there over its front edge, and it drops onto the lower shelf in front of the lower pusher (spill). The lower
// pusher shoves the lower shelf forward, its slanted walls (renderer/pusher-board.js WALL) funnel it in, and whatever goes over
// its front lip pays: a chip `discPay`, a gold one `goldPay`. Nothing is ever lost, so the house's share is in the pays: a chip
// over the lip pays less than a coin costs. Every disc remembers the newest coin that touched it, and
// whoever dropped that coin gets what it pays when it falls (a disc no coin has touched yet: whoever dropped the newest coin).
// Every `stackEvery` coins the machine drops a stack of chips in (STACK.min to max of them, as one disc), somewhere middling:
// over the lip whole, it pays each chip in it; knocked hard (moved more than STACK_TIP in a step, and not by the pusher's own
// slow shove), it topples into loose chips. Now and then (after `tokenEvery` coins have gone in since the last one went) the
// machine drops the prize box in, mid-shelf: heavy (BOXP), so the chips shove it on only slowly. Over the front lip, whoever
// it's credited to wins `boxPay` chips and a scene token (the view's `tokens`, main.js GM_TOKENS). (It's only ever on the lower
// shelf, so it can't be lost; the view's token.lost stays for a screen that counts it.)
// Tuned with scripts/pusher-measure.js: before streak bonuses about 86% of the chips come back, and steady dropping alone wins a token about every
// 15 minutes.
const B = require('./renderer/pusher-board.js');

const RULES = {
  start: 1000, back: 500, seats: 8,       // (start: a new player's chips; back: out of chips, what you're back in with)
  cost: 100, discPay: 75, goldPay: 400, goldOdds: 75,       // chips: a coin, what a disc over the lip pays (a gold one more: less than a coin, as nothing's ever lost); 1 coin in goldOdds lands gold
  boxPay: 1000,       // the prize box over the lip: these chips, and a scene token
  tokenEvery: 260,       // coins dropped (by anyone) after the prize box has gone, before the next is dropped in
  stackEvery: 80,       // coins dropped (by anyone) between the machine's stacks
  startGold: 0.06,       // of the shelf as it's first laid out, how much is gold
};
const TIMES = { out: 8000, reload: 700, late: 600, tokenWait: 6000, tokenFall: 800, settle: 3000 };
// dt: a physics step; slide: how much of a disc's speed is left after a step (the shelf's friction); iters: passes over the
// contacts a step; soft: how far a disc just landed (younger than `young` ms) can shove another aside in a step; still,
// calm: a disc moving less than `still` a step for `calm` steps falls asleep; stick: less than this in a step and it doesn't
// move at all (static friction); frame: ms between frames; keep: frames kept;
// key: a whole frame (every disc) every `key` frames, the others only what moved
const PHYS = { dt: 1 / 60, slide: 0.86, iters: 3, soft: 2.5, young: 350, still: 0.03, stick: 0.05, calm: 20, frame: 1000 / 30, keep: 45, key: 15, vMax: 600 };
// The prize box: heavy (a chip that bumps it moves it 1/(heavy+1) of the way, though a row the pusher's shoving moves it all
// the way), sliding less far (slide), and not shifted at all by less than `stick` a step
const BOXP = { heavy: 5, slide: 0.6, stick: 0.25 };
// A coin landing with its middle within PILE.on × a chip's radius of a plain chip's or a stack's lands on top of it (the
// nearest), up to PILE.max chips high; otherwise it lands on the shelf and eases the others aside
const PILE = { on: 0.9, max: 7 };
const STACK_TIP = 4.0;       // a stack jolted more than this in one step (not by the pusher's own shove, nor settling as it lands) topples: about half do before the lip
const RMAX = Math.max(B.DISC.r, B.BOX.hh);
// Playing a packed shelf down to how steady play leaves it (playDown): coins, one every `every` ms, then `settle` ms with none
const WARM = { coins: 300, every: 2500, settle: 4000 };
// What the shelves in pusher-shelf.json are for: the board and the physics they were played on (they're only steady on those)
const SHELF_REV = (() => {
  let h = 0; const s = B.rev + JSON.stringify(PHYS) + JSON.stringify(WARM) + JSON.stringify(BOXP) + JSON.stringify(PILE) + STACK_TIP + RULES.goldOdds + '/' + RULES.stackEvery;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1000000007;
  return 's' + h.toString(36);
})();
let baked;
function bakedShelves() {       // the shelves in pusher-shelf.json, if they're for this board and physics (else null)
  if (baked === undefined) {
    try { const j = require('./pusher-shelf.json'); baked = j && j.rev === SHELF_REV && Array.isArray(j.shelves) && j.shelves.length ? j.shelves : null; } catch { baked = null; }
  }
  return baked;
}

const { createSeats } = require('./table-seats');

function createTable(opts = {}) {
  const T = { ...TIMES, ...(opts.times || {}) }, R = { ...RULES, ...(opts.rules || {}) };
  // ------------------------------------------------------------------ places (table-seats.js). Standing up doesn't wait for
  // anything: coins of theirs still falling, or on the shelf, still pay them (pay())
  const places = createSeats(opts, {
    count: R.seats, start: R.start, refillBelow: R.cost, back: R.back,
    unqueue: true,
    fresh: (s) => Object.assign(s, { left: false, stars: 0, streak: [], dropped: 0, won: 0, best: 0, readyAt: 0, paidAt: 0, dropAt: 0 }),
    seated: () => {
      if (phase === 'idle') { phase = 'play'; simT = now(); frameAt = simT; }
      forceKey = true;       // (a whole frame, so the newcomer's screen has the shelf)
    },
  });
  const { now, rand, seats, watchers, outs, tokens, changed, seatOf, sit, leave } = places;       // (tokens: won at this machine)
  let phase = 'idle';

  // the shelf's own random numbers (where a disc is laid out, where the prize box and the stacks come in): quick, seeded from `rand`
  let seed = (rand(2147483646) + 1) >>> 0;
  const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };

  // ------------------------------------------------------------------ the discs
  // { id, kind: 0 a chip, 1 gold, 2 the prize box, 3 a stack, n: chips in a stack, r: its reach front and back (the box: hh),
  //   hw: across (a disc: r), x, y, vx, vy, own: the coin it was dropped as (its number, 0 for none), by: the newest coin
  //   that's touched it, seat: who dropped it (for its rim's colour), born, sleep, calm, pin }
  let discs = [], nextId = 1;
  const coins = new Map();       // coin number -> { id, name, won, paidAt }: whose each coin was, and what it's paid so far
  let coinN = 0, lastCoin = 0;       // (lastCoin: the newest coin dropped, credited with a disc no coin has touched)
  let flights = [];       // coins (the box, stacks) on their way down: { id, coin, kind, n, x, y, at, land, seat }
  let stackLeft = R.stackEvery;       // coins till the machine drops a stack in
  let simT = now(), frameAt = simT, frames = [], seq = 0, events = [], gone = [], forceKey = true, sinceKey = 0;
  const token = { state: 'wait', left: 0, waitUntil: 0, placed: 0, won: 0, lost: 0, last: null };       // state: 'wait', 'fall' (coming in), 'on' (on the shelf)
  let drops = 0, paidN = 0, recent = [], warm = true;
  const settling = new Map();       // coin number -> its tally, sent to onSettle once it's stopped paying for a while

  const newId = () => { const id = nextId++; nextId %= 60000; if (!nextId) nextId = 1; return id; };
  // a chip's colour (0..5, renderer/pusher.js chipColors) comes with it everywhere: by default from its id, so the coin falling
  // (its id taken when it's let go) and the coin landed look the same; a stack keeps each of its chips' colours, bottom first
  const defCols = (id, n) => Array.from({ length: n }, (_, k) => (id + k) % 6);
  function addDisc(kind, x, y, own, seat, born, n, id, cols, lv) {
    const box = kind === 2;
    id = id || newId();
    const cnt = kind === 3 ? Math.max(2, Math.min(PILE.max, n | 0)) : 1;
    const d = { id, kind, n: cnt, cols: cols && cols.length === cnt ? cols.slice() : defCols(id, cnt), r: box ? B.BOX.hh : B.DISC.r, hw: box ? B.BOX.hw : B.DISC.r, x, y, px: x, py: y, vx: 0, vy: 0, own: own || 0, by: own || 0, seat: seat === undefined ? -1 : seat, born: born === undefined ? -1e9 : born, sleep: false, calm: 0, pin: false, lv: lv ? 1 : 0 };
    discs.push(d);
    return d;
  }
  // The shelf a new machine starts with. Not a fresh one packed to the lip: the first few coins on that pushed a wall of chips
  // over (3.5 times their cost back on average, and leaving and coming back made a new machine), so a new machine starts from
  // a shelf as steady play leaves it: one of the shelves in pusher-shelf.json (scripts/pusher-shelf.js plays a machine for
  // hours to get them, and checks each pays its next coins like any other moment), picked at random and mirrored half the
  // time. When that file is for another shelf (pusher-board.js or the physics changed, SHELF_REV), it's packed and then played
  // down here instead (slower, about a second: scripts/test-pusher-engine.js fails until the file's made again).
  // opts.shelf: [[x, y, kind, chips, level], ...] to start from exactly that (the script, tests); 'packed': the packed shelf, not
  // played down. (A shelf is kept with the lower pusher furthest forward and the upper furthest back: see below.)
  const packed = () => {       // rows of chips from the pusher to the lip, each row over the gaps in the one behind it
    const r = B.DISC.r, dx = 2 * r + 0.6, dy = r * Math.sqrt(3) + 0.6;
    for (let y = B.PUSH.y1 + r + 2, row = 0; y < B.LIP - r * 0.6; y += dy, row++) {
      for (let x = r + 1 + (row % 2 ? dx / 2 : 0); x <= B.W - r - 1; x += dx) if (B.wallIn(x, y) >= r) addDisc(rnd() < R.startGold ? 1 : 0, x + (rnd() - 0.5) * 0.8, y);
    }
  };
  let shelf = opts.shelf;
  if (!shelf) { const baked = bakedShelves(); if (baked) { shelf = baked[rand(baked.length)]; if (rand(2)) shelf = shelf.map(([x, y, k, n, lv]) => [B.W - x, y, k, n, lv]); } }
  if (Array.isArray(shelf)) for (const [x, y, k, n, lv] of shelf) addDisc(k === 1 || k === 3 ? k : 0, +x, +y, 0, -1, undefined, n, 0, null, lv);
  else packed();

  // ------------------------------------------------------------------ moves: drop a coin
  // where the dropper could have been when the screen showed it: no earlier than `late` ago
  function seen(x) {
    const t1 = Math.max(simT, now()), t0 = Math.min(simT, now()) - T.late;
    let lo = Infinity, hi = -Infinity;
    for (let t = t0; t <= t1 + 0.5; t += 10) { const p = B.dropperAt(t); if (p < lo) lo = p; if (p > hi) hi = p; }
    const p = B.dropperAt(t1); lo = Math.min(lo, p); hi = Math.max(hi, p);
    return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : B.dropperAt(simT);
  }
  function move(id, m) {
    m = m && typeof m === 'object' ? m : {};
    const at = seatOf(String(id)), s = seats[at];
    if (!s) return { error: watchers.some((w) => w.id === String(id)) ? 'Wait for a place' : 'Sit down first' };
    if (s.left) return { error: 'Sit back down first' };
    const what = String(m.do || '');
    if (what !== 'drop') return { error: 'Not a move' };
    if (s.outUntil) return { error: 'Out of chips for a moment' };
    if (s.chips < R.cost) return { error: `A coin is ${R.cost} chips` };
    if (simT < s.readyAt - 1) return { error: 'The next coin is on its way' };
    const x = seen(m.amount === undefined || m.amount === null || m.amount === '' ? NaN : +m.amount);

    s.chips -= R.cost; s.dropped++; s.readyAt = simT + T.reload; s.dropAt = simT;
    const n = ++coinN, gold = rand(1000000) < 1000000 / R.goldOdds;
    coins.set(n, { id: s.id, name: s.name, won: 0, paidAt: simT, accounted: R.cost });
    if (opts.onHouse) settling.set(n, coins.get(n));
    if (coins.size > 4000) coins.delete(coins.keys().next().value);       // (the oldest: long gone from the shelf)
    lastCoin = n; drops++; stackLeft--;
    // A charged shot through the center of a star banks it for the next round.
    const charged = s.stars === B.METEOR.full, star = B.starAt(x, charged);
    const shot = charged ? (m.key === 'surge' ? B.SURGE : B.METEOR) : null;
    if (shot) s.stars = 0;
    if (star >= 0) {
      s.stars |= 1 << star;
      if (shot) events.push(['bank', Math.round(x), 0, at]);
    }
    flights.push({ id: newId(), coin: n, kind: gold ? 1 : 0, x, y: shot ? shot.y : B.landY(simT), lv: shot ? 0 : 1,
      from: shot === B.SURGE ? 3 : shot ? 2 : 0, at: simT, land: simT + B.DROP.fall, seat: at });
    events.push(['d', Math.round(x), at, gold ? 1 : 0]);
    if (token.state === 'wait' && token.left > 0) token.left--;
    changed();
    return { ok: true, x: Math.round(x * 10) / 10, gold };
  }

  // ------------------------------------------------------------------ paying out
  function credit(d) {
    const c = coins.get(d.by) || coins.get(lastCoin);
    return c ? { c, n: coins.get(d.by) ? d.by : lastCoin } : null;
  }
  function pay(id, name, n) {
    const s = seats[seatOf(id)];

    if (s) { s.chips += n; s.won += n; s.paidAt = simT; }
    else if (opts.wallet && opts.wallet.owns(id)) { const w = opts.wallet.peek(id); opts.wallet.set(id, { chips: w.chips + n, outUntil: w.outUntil }); }
  }
  function fall(d) {
    d.gone = true;
    gone.push(d.id);
    if (warm) return;       // (the shelf being shaken down before anyone sees it)
    const who = credit(d);       // (the slanted walls keep everything between them: all of it pays)
    if (d.kind === 2) {       // the prize box
      token.state = 'wait'; token.left = R.tokenEvery; token.waitUntil = simT + T.tokenWait;
      if (who) {
        tokens.set(who.c.id, (tokens.get(who.c.id) || 0) + 1);
        token.won++; token.last = { n: token.won, id: who.c.id, name: who.c.name, at: simT };
        events.push(['T', Math.round(d.x), seatOf(who.c.id)]);
        credited(who, R.boxPay, d);
      } else { token.lost++; events.push(['L', Math.round(d.x)]); }
      changed();
      return;
    }
    const seat = who ? seatOf(who.c.id) : -1, player = seats[seat];
    const base = d.kind === 1 ? R.goldPay : R.discPay;
    // Count each chip separately so a stack earns exactly what the same loose chips would.
    const streak = player ? player.streak : [], at = Math.round(simT);
    while (streak.length && at - streak[0] >= B.STREAK.ms) streak.shift();
    let n = 0, mult = 1;
    for (let i = 0; i < d.n; i++) {
      if (player) streak.push(at);
      if (streak.length > B.STREAK.cap) streak.shift();
      mult = B.multiplier(streak.length);
      n += Math.round(base * mult);
    }
    paidN += d.n;
    events.push(['p', Math.round(d.x), d.kind, seat, d.id, d.n, flagOf(d), n, mult, at]);
    if (who) credited(who, n, d);
    changed();
  }
  function credited(who, n, d) {       // what fell over the lip, paid to whoever's coin it's credited to, and counted for "Lately"
    pay(who.c.id, who.c.name, n);
    const c = who.c; c.won += n; c.paidAt = simT;
    const s = seats[seatOf(c.id)]; if (s && c.won > s.best) s.best = c.won;
    settling.set(who.n, c);
    const chips = d.kind === 2 ? 0 : d.n, gold = d.kind === 1 ? 1 : 0, box = d.kind === 2 ? 1 : 0;
    const r = recent.find((q) => q.coin === who.n);
    if (r) { r.won = c.won; r.discs += chips; r.gold += gold; r.box += box; r.at = simT; }
    else recent.unshift({ coin: who.n, id: c.id, name: c.name, won: c.won, discs: chips, gold, box, at: simT });
    recent.sort((a, b) => b.at - a.at); recent = recent.slice(0, 6);
  }
  // each coin's tally to the hub's board (its biggest payout from one coin) once it's stopped paying for a while
  function settleCoins(force) {
    if (!settling.size) return;
    const list = [];
    const net = new Map();
    for (const [n, c] of settling) if (force || simT - c.paidAt >= T.settle) {
      settling.delete(n);
      if (c.won > 0) list.push({ id: c.id, name: c.name, net: c.won, score: c.won });
      // The same coin can pay again later. Charge its cost only on the first settlement.
      if (opts.onHouse) {
        net.set(c.id, (net.get(c.id) || 0) + c.won - c.accounted);
        c.accounted = c.won;
      }
    }
    if (net.size) { opts.onHouse([...net].map(([id, net]) => ({ id, net }))); changed(); }
    if (list.length && opts.onSettle) try { opts.onSettle(list); } catch { /* theirs to get right */ }
  }

  // ------------------------------------------------------------------ the physics: discs on a flat shelf, seen from above
  // Worked out by where things are rather than by forces (a step moves each disc on by its speed, then puts right every overlap,
  // and its speed is how far it actually went): the pusher's face is a wall that moves, the sides are walls, the front is open.
  // The contacts are gone over from the back to the front, so a push from the pusher goes right through the shelf in one pass:
  // a disc the pusher is shoving (or that one of those is shoving forward) is pinned, and doesn't give way to the ones in front.
  // Friction slows everything to a stop within a fraction of a second. Asleep: a disc that's been still a little while doesn't
  // move at all until something pushes into it, so a shelf at rest costs next to nothing and sends nothing.
  const wake = (d) => { if (d.sleep) { d.sleep = false; d.calm = 0; d.px = d.x; d.py = d.y; d.vx = 0; d.vy = 0; } };
  function land(f) {
    const lv = f.lv ? 1 : 0;
    const shot = f.from === 3 ? B.SURGE : f.from === 2 ? B.METEOR : null;
    if (f.kind === 0 && !shot) {       // a plain coin: onto a chip or a stack it lands mostly on, if there is one (gold doesn't pile: it's worth more alone)
      let on = null, best = PILE.on * B.DISC.r;
      for (const q of discs) {
        if ((q.kind !== 0 && q.kind !== 3) || q.n >= PILE.max || q.lv !== lv) continue;
        const dd = Math.hypot(q.x - f.x, q.y - f.y); if (dd < best) { best = dd; on = q; }
      }
      if (on) {
        on.kind = 3; on.n++; on.cols.push(f.cols ? f.cols[0] : f.id % 6);       // (the colour it fell as: defCols, or its own off the upper shelf)
        on.by = Math.max(on.by, f.coin, f.by || 0); on.seat = f.seat; wake(on);
        events.push(['h', Math.round(f.x), Math.round(f.y) + 1000 * lv, f.kind, on.id]);
        return;
      }
    }
    const d = addDisc(f.kind, f.x, f.y, f.coin, f.seat, simT, f.n, f.id, f.cols, lv);       // (the id it was given when it was let go)
    if (shot) {
      // Surge stays below the stack tipping speed on open ground. Collisions can still topple one.
      const surge = shot === B.SURGE;
      for (const q of discs) {
        const dx = Math.abs(q.x - f.x);
        if (q.lv || q.y < f.y || q.y > shot.end || dx > shot.width) continue;
        wake(q);
        const speed = (surge ? 135 : 440) * (1 - 0.4 * dx / shot.width);
        q.vy = Math.max(q.vy, q.kind === 2 ? speed * 0.65 : speed);
        q.by = Math.max(q.by, f.coin);
      }
      events.push([surge ? 'surge' : 'meteor', f.x, f.y, f.seat]);
    }
    if (f.by > d.by) d.by = f.by;
    for (const q of discs) if (q !== d && q.lv === lv && Math.abs(q.x - d.x) < q.hw + d.hw + 2 && Math.abs(q.y - d.y) < q.r + d.r + 2) wake(q);
    events.push(['h', Math.round(f.x), Math.round(f.y) + 1000 * lv, f.kind]);
    if (f.kind === 2) { token.state = 'on'; changed(); }
  }
  // a disc against the box: writes (bhNx, bhNy, bhOver) and returns true if touching
  let bhNx = 0, bhNy = 0, bhOver = 0;
  function boxHit(bx, c) {
    const dx = c.x - bx.x, dy = c.y - bx.y, hw = bx.hw, hh = bx.r;
    const qx = Math.max(-hw, Math.min(hw, dx)), qy = Math.max(-hh, Math.min(hh, dy)), ex = dx - qx, ey = dy - qy, d2 = ex * ex + ey * ey;
    if (d2 > 0) { if (d2 >= c.r * c.r) return false; const dist = Math.sqrt(d2); bhNx = ex / dist; bhNy = ey / dist; bhOver = c.r - dist; return true; }
    const px = hw - Math.abs(dx), py = hh - Math.abs(dy);       // (its middle inside the box: out by the nearest side)
    if (px < py) { bhNx = Math.sign(dx) || 1; bhNy = 0; bhOver = px + c.r; } else { bhNx = 0; bhNy = Math.sign(dy) || 1; bhOver = py + c.r; }
    return true;
  }
  function sortByY() {
    for (let i = 1, len = discs.length; i < len; i++) {
      const d = discs[i], y = d.y;
      let j = i - 1;
      if (discs[j].y <= y) continue;
      while (j >= 0 && discs[j].y > y) { discs[j + 1] = discs[j]; j--; }
      discs[j + 1] = d;
    }
  }
  // a stack knocked hard: its chips, loose, spilled the way it was going (just landed, so they ease apart: PHYS.soft)
  function topple(d) {
    d.gone = true; gone.push(d.id);
    const sp = Math.hypot(d.x - d.px, d.y - d.py) || 1, ux = (d.x - d.px) / sp, uy = (d.y - d.py) / sp;
    for (let k = 0; k < d.n; k++) {
      const q = addDisc(0, d.x + ux * k * d.r * 0.55 + (rnd() - 0.5) * 3, d.y + uy * k * d.r * 0.55 + (rnd() - 0.5) * 3, d.own, d.seat, simT, 1, 0, [d.cols[k]], d.lv);
      q.by = d.by; q.vx = d.vx * 0.5; q.vy = d.vy * 0.5;
    }
    events.push(['s', Math.round(d.x), Math.round(d.y) + 1000 * d.lv, d.n]);
  }
  function spill(d) {
    d.gone = true; gone.push(d.id);
    flights.push({ id: d.id, coin: d.own, by: d.by, kind: d.kind, n: d.n, cols: d.cols, x: d.x, y: B.spillY(simT), lv: 0, from: 1, at: simT, land: simT + B.UP.fall, seat: d.seat });
  }
  function step() {
    const dt = PHYS.dt, pf0 = B.pusherAt(simT), pf1 = B.upperAt(simT), pfMax = Math.max(pf0, pf1);
    if (flights.length) {
      let anyDue = false;
      for (let i = 0; i < flights.length; i++) if (simT >= flights[i].land) { anyDue = true; break; }
      if (anyDue) {
        const due = [], keep = [];
        for (let i = 0; i < flights.length; i++) { if (simT >= flights[i].land) due.push(flights[i]); else keep.push(flights[i]); }
        flights = keep;
        for (let i = 0; i < due.length; i++) land(due[i]);
      }
    }
    let anyAwake = false;
    for (let i = 0; i < discs.length; i++) {
      const d = discs[i];
      d.pin = false;
      if (d.sleep) continue;
      anyAwake = true;
      d.px = d.x; d.py = d.y; d.x += d.vx * dt; d.y += d.vy * dt;
    }
    const n = discs.length;
    for (let k = 0; k < PHYS.iters; k++) {
      sortByY();
      // each pusher's face, right across its shelf: nothing behind it
      for (let i = 0; i < n; i++) {
        const d = discs[i];
        if (d.y - RMAX > pfMax) break;
        const over = (d.lv ? pf1 : pf0) - (d.y - d.r);
        if (over <= 0) continue;
        if (d.sleep) { if (over < 0.5) continue; wake(d); anyAwake = true; }       // (just grazing the back row doesn't wake it)
        d.y += over; d.pin = true;
      }
      if (!anyAwake) break;
      // disc on disc, from the back
      for (let i = 0; i < n; i++) {
        const a = discs[i];
        for (let j = i + 1; j < n; j++) {
          const b = discs[j], dy = b.y - a.y, rr = a.r + b.r;
          if (dy >= rr) break;       // (sorted by y, and r is each one's reach front and back: nothing further on can touch a)
          if ((a.sleep && b.sleep) || a.lv !== b.lv) continue;       // (each shelf its own)
          const dx = b.x - a.x, rw = a.hw + b.hw;
          if (dx >= rw || dx <= -rw) continue;
          let nx, ny, over;
          if (a.kind === 2 || b.kind === 2) {       // the box and a disc: its square sides
            if (!(a.kind === 2 ? boxHit(a, b) : boxHit(b, a))) continue;
            if (a.kind === 2) { nx = bhNx; ny = bhNy; over = bhOver; } else { nx = -bhNx; ny = -bhNy; over = bhOver; }
          } else {
            const d2 = dx * dx + dy * dy; if (d2 >= rr * rr) continue;
            const dist = Math.sqrt(d2) || 0.001; nx = d2 ? dx / dist : 0; ny = d2 ? dy / dist : 1;
            over = rr - dist;
          }
          if (a.sleep !== b.sleep) {
            const z = a.sleep ? a : b, o = z === a ? b : a;
            if (over < (o.pin ? 0.05 : 0.4)) continue;
            wake(z);
          }
          if ((a.born > simT - PHYS.young) || (b.born > simT - PHYS.young)) over = Math.min(over, PHYS.soft);
          let wa = a.kind === 2 ? 1 / BOXP.heavy : 1, wb = b.kind === 2 ? 1 / BOXP.heavy : 1;       // (the box gives way less)
          if (a.pin && !b.pin && ny > 0.3) wa = 0;
          else if (b.pin && !a.pin && ny < -0.3) wb = 0;
          const sum = wa + wb;
          a.x -= nx * over * wa / sum; a.y -= ny * over * wa / sum;
          b.x += nx * over * wb / sum; b.y += ny * over * wb / sum;
          if (!wa && ny > 0.3) b.pin = true;
          // the newest coin to touch each (a coin's own number, not what touched it)
          if (b.own > a.by) a.by = b.own;
          if (a.own > b.by) b.by = a.own;
        }
      }
      // the sides, and the lower shelf's slanted walls (out along the wall's normal: shoved into one, it slides along it inwards)
      for (let i = 0; i < n; i++) {
        const d = discs[i];
        if (d.sleep) continue;
        if (d.x < d.hw) d.x = d.hw; else if (d.x > B.W - d.hw) d.x = B.W - d.hw;
        if (d.lv) continue;
        const reach = d.kind === 2 ? d.hw * B.WN.nx - d.r * B.WN.ny : d.r, over = reach - B.wallIn(d.x, d.y);       // (the box: its nearest corner)
        if (over > 0) { d.x += (d.x < B.W / 2 ? 1 : -1) * B.WN.nx * over; d.y += B.WN.ny * over; }
      }
    }
    if (anyAwake) {
      let fell = false;
      const tipped = [];
      for (let i = 0; i < discs.length; i++) {
        const d = discs[i];
        if (d.sleep) continue;
        const box = d.kind === 2, moved = Math.abs(d.x - d.px) + Math.abs(d.y - d.py);
        if (!d.pin && moved < (box ? BOXP.stick : PHYS.stick)) { d.x = d.px; d.y = d.py; }       // (static friction: a hair's push doesn't move it, so a jammed shelf doesn't creep)
        let vx = (d.x - d.px) / dt, vy = (d.y - d.py) / dt;
        const sp = Math.hypot(vx, vy); if (sp > PHYS.vMax) { vx *= PHYS.vMax / sp; vy *= PHYS.vMax / sp; }
        d.vx = vx * (box ? BOXP.slide : PHYS.slide); d.vy = vy * (box ? BOXP.slide : PHYS.slide);
        if (d.lv ? d.y > B.UP.lip : d.y > B.LIP) { if (d.lv) spill(d); else fall(d); fell = true; continue; }
        if (d.kind === 3 && !d.pin && d.born < simT - PHYS.young && Math.hypot(d.x - d.px, d.y - d.py) > STACK_TIP) { tipped.push(d); continue; }
        if (Math.abs(d.x - d.px) + Math.abs(d.y - d.py) < PHYS.still && !d.pin) { if (++d.calm >= PHYS.calm) { d.sleep = true; d.vx = 0; d.vy = 0; } } else d.calm = 0;
      }
      for (let i = 0; i < tipped.length; i++) topple(tipped[i]);
      if (fell || tipped.length) discs = discs.filter((d) => !d.gone);
    }
    // the prize box: dropped in once enough coins have gone in since the last, and a little while after it went
    if (token.state === 'wait' && token.left <= 0 && simT >= token.waitUntil && !warm) {
      const I = B.BOX_IN, x = I.x1 + rnd() * (I.x2 - I.x1), y = I.y1 + rnd() * (I.y2 - I.y1);
      flights.push({ id: newId(), coin: 0, kind: 2, n: 1, x, y, at: simT, land: simT + T.tokenFall, seat: -1 });
      token.state = 'fall'; token.placed++;
      events.push(['t', Math.round(x), Math.round(y)]);
      changed();
    }
    // a stack, every so many coins
    if (stackLeft <= 0) {
      stackLeft = R.stackEvery;
      const I = B.STACK_IN, x = I.x1 + rnd() * (I.x2 - I.x1), y = I.y1 + rnd() * (I.y2 - I.y1), n = B.STACK.min + Math.floor(rnd() * (B.STACK.max - B.STACK.min + 1));
      flights.push({ id: newId(), coin: 0, kind: 3, n, x, y, at: simT, land: simT + T.tokenFall, seat: -1 });
      if (!warm) events.push(['k', Math.round(x), Math.round(y), n]);
    }
  }

  // ------------------------------------------------------------------ frames
  // (Where a disc is on the upper shelf, its y is given 1000 further on: below, a y of 1000 or more is the upper shelf's.)
  // f: { n, t, k (1: every disc; else only those that moved, and x: the ids gone since the last), d: [id, flags, x, y] each
  // (half units; flags: the kind (0 a chip, 1 gold, 2 the prize box, 3 a stack), plus 4 × (the seat that dropped it + 1), plus
  // 256 × its colours (colCode: how many chips, and each one's colour)), c: the coins falling [id, kind + 256 × colours, x, y
  // (where it lands, half units), ms since let go, seat, from: 1 off the upper shelf's edge, 2 meteor, 3 surge], e: what happened: ['d', x, seat, gold] a coin let go, ['h', x, y, kind,
  // the disc it landed on top of, if it did] one landed, ['p', x, kind, seat paid (-1 nobody), disc id, chips, flags, payout, last chip multiplier, time] over the
  // lip and paid, ['s', x, y,
  // chips] a stack toppled, ['k', x, y, chips] the machine dropped a stack in, ['t', x, y] the prize box dropped in, ['T', x,
  // seat] it went over the lip, ['L', x] it was lost (no longer happens) }
  // a disc's colours, as a number: the chips less one (0..6), then each chip's colour, bottom first, in base 6
  const colCode = (n, cols) => { let c = 0; for (let k = n - 1; k >= 0; k--) c = c * 6 + (cols[k] || 0); return (n - 1) + 8 * c; };
  const flagOf = (d) => d.kind + 4 * (d.seat + 1) + 256 * colCode(d.n, d.cols);
  function frame() {
    const key = forceKey || ++sinceKey >= PHYS.key, list = [];
    for (const d of discs) {
      const hx = Math.round(d.x * 2), hy = Math.round((d.y + 1000 * d.lv) * 2);
      if (key || hx !== d.sx || hy !== d.sy) { list.push(d.id, flagOf(d), hx, hy); d.sx = hx; d.sy = hy; }
    }
    const c = [];
    for (const f of flights) {
      const cnt = f.kind === 3 ? f.n : 1;
      c.push(f.id, f.kind + 256 * colCode(cnt, f.cols || defCols(f.id, cnt)), Math.round(f.x * 2), Math.round((f.y + (f.lv ? 1000 : 0)) * 2), Math.round(simT - f.at), f.seat, f.from || 0);
    }
    const fr = { n: seq, t: Math.round(simT), k: key ? 1 : 0, d: list, c, e: events };
    if (!key && gone.length) fr.x = gone;
    frames.push(fr);
    events = []; gone = [];
    if (key) { forceKey = false; sinceKey = 0; }
    seq++;
    if (frames.length > PHYS.keep) frames.splice(0, frames.length - PHYS.keep);
  }
  // `coins` coins dropped one every WARM.every ms wherever the dropper is, then left to settle with the pusher at its most
  // forward (so a shelf kept from here is in front of the pusher at any moment); nothing's paid (warm), no frames
  function playDown(coins) {
    const sim = (ms) => { for (const end = simT + ms; simT < end; simT += PHYS.dt * 1000) step(); };
    for (let k = 0; k < coins; k++) {
      flights.push({ id: newId(), coin: 0, kind: rand(1000000) < 1000000 / R.goldOdds ? 1 : 0, x: B.dropperAt(simT), y: B.landY(simT), lv: 1, at: simT, land: simT + B.DROP.fall, seat: -1 });
      stackLeft--;
      sim(WARM.every);
    }
    sim(WARM.settle);
    const p = B.PUSH.period, at = Math.ceil(simT / p) * p + p / 2;       // (the pusher's face is furthest forward half way through its stroke)
    sim(at - simT);
    events = []; gone = [];
  }
  const moving = () => forceKey ||flights.length > 0 || events.length > 0 || gone.length > 0 || discs.some((d) => !d.sleep);

  // a packed shelf shaken down before anyone sees it (the pusher going a few times), and unless asked for as it is, played
  // down: coins dropped as steady play drops them, a while, with nothing paid (warm)
  if (!Array.isArray(shelf)) {
    for (let i = 0; i < 6 * 60; i++) { step(); simT += PHYS.dt * 1000; }
    if (shelf !== 'packed') playDown(WARM.coins);
  }
  // a shelf (kept or played down) is as it is with the lower pusher furthest forward, half way through a stroke: from the last
  // such moment before now, the pushers go on to where they are now, still unseen, so neither starts inside its chips
  {
    const p = B.PUSH.period, t0 = now(), back = (((t0 - p / 2) % p) + p) % p;
    for (simT = t0 - back; simT < t0; simT += PHYS.dt * 1000) step();
    for (const f of flights.filter((x) => x.from)) land(f);       // (anything still dropping off the upper edge: down at once)
    flights = flights.filter((f) => !f.from);
  }
  for (const d of discs) { d.vx = 0; d.vy = 0; d.sleep = true; d.calm = 0; d.by = 0; d.born = -1e9; }
  warm = false; events = []; gone = []; simT = now(); frameAt = simT;
  // (the first prize box comes in after the usual count, like every other: main.js makes a new machine each time you come
  // to the scene alone, so a sooner first one could be had by leaving and coming back)
  token.left = R.tokenEvery; token.waitUntil = simT + T.tokenWait;

  // ------------------------------------------------------------------ time
  function tick() {
    const t = now(), v0 = places.version;
    for (const s of seats) if (s && s.outUntil && t >= s.outUntil) { s.outUntil = 0; s.chips += R.back; outs.delete(s.id); changed(); }       // back in with fresh chips (and whatever the shelf paid you meanwhile)
    for (const [id, until] of outs) if (t >= until) outs.delete(id);
    if (phase === 'idle') { simT = t; frameAt = t; return places.version !== v0; }
    if (t - simT > 1500) { simT = t - 1500; frameAt = simT; }       // (a long pause: don't work out a minute in one go)
    while (simT + PHYS.dt * 1000 <= t) {
      step();
      simT += PHYS.dt * 1000;
      if (simT >= frameAt) { if (moving()) frame(); frameAt += PHYS.frame; }
    }
    // out of chips: short of a coin, nothing of yours falling, and the shelf hasn't paid you for a few seconds
    seats.forEach((s, i) => {
      if (!s || s.left || s.outUntil || s.chips >= R.cost) return;
      if (flights.some((f) => f.seat === i) || simT - s.paidAt < T.settle || simT - s.dropAt < T.settle) return;
      s.outUntil = t + T.out; s.chips = 0; outs.set(s.id, s.outUntil); changed();
    });
    settleCoins(false);
    if (!seats.some(Boolean) && !flights.length && !discs.some((d) => !d.sleep) && phase !== 'idle') { settleCoins(true); phase = 'idle'; changed(); }
    return places.version !== v0;
  }

  // ------------------------------------------------------------------ what someone sees
  function view(id) {
    id = String(id);
    const t = now(), me = seatOf(id), s = seats[me];
    return {
      phase, board: B.rev, clock: Math.round(simT), you: me, watching: watchers.findIndex((w) => w.id === id), watchers: watchers.length,
      start: R.start, back: R.back, cost: R.cost, pays: { disc: R.discPay, gold: R.goldPay, box: R.boxPay }, goldOdds: R.goldOdds, stackEvery: R.stackEvery, reload: T.reload,
      tokens: tokens.get(id) || 0,
      token: { state: token.state, left: token.state === 'wait' ? token.left : 0, placed: token.placed, won: token.won, lost: token.lost,
        last: token.last ? { n: token.last.n, name: token.last.name, mine: token.last.id === id, ago: Math.max(0, Math.round(simT - token.last.at)) } : null },
      drops, paid: paidN, hotStreak: true, surge: true, stars: s ? s.stars : 0,
      readyMs: s ? Math.max(0, Math.round(s.readyAt - simT)) : 0,
      recent: recent.map((r) => ({ coin: r.coin, name: r.name, mine: r.id === id, won: r.won, discs: r.discs, gold: r.gold, box: r.box, ago: Math.max(0, Math.round(simT - r.at)) })),
      seats: seats.map((x) => x && { id: x.id, name: x.name, chips: x.chips, left: x.left, dropped: x.dropped, won: x.won, best: x.best,
        outMs: x.outUntil ? Math.max(0, x.outUntil - t) : 0 }),
    };
  }
  const mine = (id) => { const s = seats[seatOf(String(id))]; return s ? { chips: s.chips, outUntil: s.outUntil } : null; };

  return {
    sit, leave, move, tick, view, mine,
    // the discs, as frames: ink(from) is every kept frame from number `from` on (all kept, from 0)
    ink: (from) => { const first = seq - frames.length; return frames.slice(Math.max(0, (from || 0) - first)); },
    get inkRev() { return 1; }, get inkLen() { return seq; },
    get version() { return places.version; }, get phase() { return phase; }, tickMs: 50,
    seated: () => seats.filter(Boolean).map((x) => x.id),
    _discs: () => discs, _flights: () => flights, _token: () => token, _rules: R, _simT: () => simT,       // (tests)
  };
}

module.exports = { createTable, RULES, TIMES, PHYS, WARM, SHELF_REV, BOARD: B, bakedShelves };
