// Drift — Cat Derby, the rules (docs/plans/token-grind.md §2.2). Five of Drift's cats race across the table, about 20 s.
// Everyone at the table bets on the same race: a cat to win, a cat to place (first or second), or a forecast of all five in
// the exact order (a long shot that wins a scene token). Pure, like roulette.js: no Electron, no DOM, no timers of its own.
// Whoever runs the table (main.js alone, hub.js for a hub) calls tick() a few times a second and after every move, and sends
// view(id) to whoever is looking when version changes.
//
//   const t = createTable({ now, rand, times });  t.sit(id, name)  t.move(id, { do: 'bet', key: 'w2', amount: 25 })  t.tick()
//
// Bets are keys: 'w0'..'w4' a cat to win, 'p0'..'p4' a cat to place, '3-1-4-0-2' a forecast (the cats in finishing order).
//
// Each race, every cat gets a hidden strength (mostly fresh, a little carried over from its last finish). Its chance to win
// is its share of the strengths, and the finishing order is drawn from them (first from all five by strength, second from
// the rest, and so on). The odds on the board come straight from those chances, less the house's cut: a win bet pays back
// about 92% over many races, a place bet about 90%, a forecast about half in chips plus the token. About 1 race in 4 is a
// photo finish (the first two under 80 ms apart), and about 1 in 24 a dead heat for first (finish(): the dead-heat rule).
// The forecast is the token's way in, so the field is kept close (RULES.strength): calling the board's order (the favourite
// first, the long shot last) comes in about 1 race in 30, so about one token every 17 minutes at ~35 s a race; a hunch
// (any order) is 1 in 120. scripts/test-derby-engine.js measures both.
//
// The order is drawn when the race starts and kept here. What the view carries while they run is the race as positions over
// time, a checkpoint every STEP ms, only up to a little ahead of now (LEAD) and never past the moment the winner crosses the
// line; the drawing runs LAG ms behind so it always has the next checkpoint. Once the winner is over the line on the screen
// (LAG after the engine's moment) the race is done, and the view carries the rest of the run-in, the finishing order and the
// finish times.
const RULES = { start: 1000, back: 500, min: 10, spot: 1000, seats: 8, edge: 0.92, placeEdge: 0.90, forecastEdge: 0.5, forecastMax: 500, strength: 1.15, tokenMin: 100, deadOdds: 6 };       // deadOdds: of the photo finishes (1 race in 4), 1 in this many a dead heat: about 1 race in 24       // (tokenMin: the least on a forecast for its token, integrator's call: at the table minimum, betting the board's order every race was a token every 17 minutes for about 150 chips)       // strength: how far apart the cats can be (a strength is exp(strength * z), z in -1..1)
const TIMES = { bet: 25000, done: 7000, out: 8000 };       // ms: betting once someone has bet, the result on the table (from the winner crossing), out of chips
const RACE = { step: 400, lead: 800, lag: 450, gate: 1200, first: 18500, spread: 1200, window: 10 };       // the race's checkpoints (see above); gate: the cats held at the start; first: the winner's time, + up to spread
const CATS = [       // our own cats: a name and a fur (renderer/crane.js FURS index)
  { name: 'Clover', fur: 0 }, { name: 'Marmalade', fur: 1 }, { name: 'Peony', fur: 2 }, { name: 'Velvet', fur: 3 }, { name: 'Inkwell', fur: 6 },
];
const N = CATS.length;

const isWin = (k) => /^w[0-4]$/.test(k), isPlace = (k) => /^p[0-4]$/.test(k);
function isForecast(k) {
  if (!/^[0-4](-[0-4]){4}$/.test(k)) return false;
  return new Set(k.split('-')).size === N;
}
const validKey = (k) => isWin(k) || isPlace(k) || isForecast(k);

// The chances, from the race's weights (which are the board's p, so the drawing can work out the same numbers)
function placeChance(p, i) {       // first or second
  let s = p[i];
  for (let j = 0; j < p.length; j++) if (j !== i && p[j] < 1) s += p[j] * p[i] / (1 - p[j]);
  return s;
}
function orderChance(p, order) {       // all five in this order
  let left = 1, c = 1;
  for (const i of order) { c *= p[i] / left; left -= p[i]; if (left <= 1e-9) left = 1e-9; }
  return c;
}
const round1 = (x) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
function winPays(p, i, R = RULES) { const raw = R.edge / p[i]; return raw < 1.05 ? null : Math.min(99, Math.max(1.1, round1(raw))); }       // what a chip comes back as (stake included); null: not offered
function placePays(p, i, R = RULES) { const raw = R.placeEdge / placeChance(p, i); return raw < 1.05 ? null : Math.min(50, Math.max(1.05, Math.floor(raw * 20) / 20)); }
function forecastPays(p, key, R = RULES) { return Math.min(R.forecastMax, Math.max(5, Math.floor(R.forecastEdge / orderChance(p, key.split('-').map(Number))))); }

function createTable(opts = {}) {
  const now = opts.now || (() => Date.now());
  const rand = opts.rand || ((n) => require('crypto').randomInt(n));
  const T = { ...TIMES, ...(opts.times || {}) }, R = { ...RULES, ...(opts.rules || {}) };
  const seats = new Array(R.seats).fill(null);
  const watchers = [];       // [{ id, name }] waiting for a place, in order
  const outs = new Map();       // id -> until: out of chips, remembered across standing up and sitting down again
  const tokens = new Map();       // id -> scene tokens won at this table (only goes up)
  const form = CATS.map(() => []);       // each cat's last finishes (1..5), the latest first
  let phase = 'idle', deadline = 0, raceNo = 0, version = 0, history = [];
  let card = null;       // this race's board: { p: [chances], win: [pays], place: [pays] }
  let race = null;       // the race once it's started: { start, order, fin: [ms], pts: [[x...] per checkpoint], shown: checkpoints sent }

  const changed = () => { version++; };
  const seatOf = (id) => seats.findIndex((s) => s && s.id === id);
  const staked = (s) => { let n = 0; for (const v of s.bets.values()) n += v; return n; };
  const able = (s) => s && !s.left && !s.outUntil;
  const unit = () => rand(1000000) / 1000000;       // 0..1

  // ------------------------------------------------------------------ the board for the next race
  function newCard() {
    const w = CATS.map((c, i) => {
      const last = form[i][0], carry = last ? (3 - last) / 2 : 0;       // won last time +1, last -1
      const z = 0.78 * (2 * unit() - 1) + 0.22 * carry;
      return Math.exp(R.strength * z);
    });
    const sum = w.reduce((a, b) => a + b, 0);
    let p = w.map((x) => Math.max(0.0005, Math.round((x / sum) * 10000) / 10000));
    const s2 = p.reduce((a, b) => a + b, 0); p = p.map((x) => x / s2);       // (rounded for the board, then exactly 1 again)
    card = { p, win: p.map((_, i) => winPays(p, i, R)), place: p.map((_, i) => placePays(p, i, R)) };
  }
  function pick(weights) {       // an index, by weight
    const sum = weights.reduce((a, b) => a + b, 0);
    let r = unit() * sum;
    for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r < 0 && weights[i] > 0) return i; }
    for (let i = weights.length - 1; i >= 0; i--) if (weights[i] > 0) return i;
    return 0;
  }

  // ------------------------------------------------------------------ the race: the order first, then a run to fit it
  function plan() {
    const left = card.p.slice(), order = [];
    for (let k = 0; k < N; k++) { const i = pick(left); order.push(i); left[i] = 0; }
    const fin = new Array(N);
    let t = RACE.first + rand(RACE.spread);
    fin[order[0]] = t;
    for (let k = 1; k < N; k++) {
      const close = k === 1 && rand(4) === 0;       // a photo finish now and then, and once in a while not even the photo can split them
      t += close ? (rand(R.deadOdds) === 0 ? 0 : 15 + rand(50)) : 60 + rand(650);
      fin[order[k]] = t;
    }
    const end = t + 1600, dt = 50;
    const pts = [];
    const runs = order.map(() => null);
    for (let i = 0; i < N; i++) {
      // a speed that wanders: two slow waves, a late kick (or fade), a quick start out of the gate
      const a1 = 0.08 + 0.16 * unit(), w1 = (2 * Math.PI) / (5000 + 4000 * unit()), f1 = unit() * 7;
      const a2 = 0.04 + 0.07 * unit(), w2 = (2 * Math.PI) / (2000 + 1500 * unit()), f2 = unit() * 7;
      const kick = -0.25 + 0.6 * unit(), kickAt = fin[i] - 3500 - 1500 * unit();
      const speed = (ms) => {
        if (ms < RACE.gate) return 0;
        const tau = ms - RACE.gate, ramp = Math.min(1, tau / 900);
        const k = ms < kickAt ? 0 : Math.min(1, (ms - kickAt) / 1500);
        return Math.max(0.2, (1 + a1 * Math.sin(w1 * tau + f1) + a2 * Math.sin(w2 * tau + f2) + kick * k * k)) * ramp;
      };
      const D = [0];       // distance run by each 50 ms
      for (let ms = dt; ms <= end + dt; ms += dt) D.push(D[D.length - 1] + speed(ms - dt / 2) * dt);
      const at = (ms) => { const j = ms / dt, a = Math.floor(j), f = j - a; return D[a] + (D[a + 1] - D[a]) * f; };
      const total = at(fin[i]);
      runs[i] = (ms) => {
        if (ms <= fin[i]) return at(ms) / total;
        let x = 1, step = 0, m = fin[i];       // the run-in: slowing down past the line
        for (; m < ms; m += dt) { step = (speed(m) * dt / total) * Math.exp(-(m - fin[i]) / 700); x += step; }
        return x;
      };
    }
    for (let k = 0; k * RACE.step <= end; k++) {
      const ms = k * RACE.step;
      pts.push(runs.map((f, i) => {
        const x = f(ms);
        return ms < fin[i] ? Math.min(9999, Math.floor(x * 10000)) : Math.max(10000, Math.round(x * 10000));
      }));
    }
    return { order, fin, pts, end };
  }
  function startRace() {
    raceNo++; phase = 'racing'; deadline = 0;
    race = { start: now(), ...plan(), shown: 0 };
    for (const s of seats) if (s) { s.played = s.bets.size > 0; s.ready = false; }
    reveal();
    changed();
  }
  function reveal() {       // the checkpoints the view may carry now: up to LEAD ahead, never at or past the winner's time
    const ms = now() - race.start, first = race.fin[race.order[0]];
    let n = 0;
    while (n < race.pts.length && n * RACE.step <= ms + RACE.lead && n * RACE.step < first) n++;
    if (n !== race.shown) { race.shown = n; return true; }
    return false;
  }
  // A dead heat for first (the two at the line at the same moment): as at a real track, a win bet on either is paid as if half
  // the stake were on it, and so is a forecast with the two either way round (its token too); a place bet is paid in full.
  const deadHeat = () => race.fin[race.order[0]] === race.fin[race.order[1]];
  function finish() {
    const first = race.order, list = [], dead = deadHeat();
    const swapped = dead ? [first[1], first[0], ...first.slice(2)].join('-') : '';
    for (const s of seats) {
      if (!s || !s.played) continue;
      let won = 0, stake = 0;
      s.fc = false;
      for (const [k, v] of s.bets) {
        stake += v;
        if (isWin(k) && (+k[1] === first[0] || (dead && +k[1] === first[1]))) won += Math.floor((dead ? v / 2 : v) * card.win[+k[1]]);
        else if (isPlace(k) && (+k[1] === first[0] || +k[1] === first[1])) won += Math.floor(v * card.place[+k[1]]);
        else if (isForecast(k) && (k === first.join('-') || k === swapped)) { won += Math.floor((dead ? v / 2 : v) * s.fcPays); s.fc = true; if (v >= R.tokenMin) tokens.set(s.id, (tokens.get(s.id) || 0) + 1); }
      }
      s.chips += won; s.won = won; s.net = won - stake; s.last = [...s.bets];
      if (s.net > 0) list.push({ id: s.id, name: s.name, net: s.net, score: s.net });
    }
    first.forEach((cat, k) => { form[cat].unshift(dead && k === 1 ? 1 : k + 1); form[cat] = form[cat].slice(0, 5); });
    history.unshift(first[0]); history = history.slice(0, 12);
    phase = 'done'; deadline = now() + T.done;
    changed();
    if (list.length && opts.onSettle) try { opts.onSettle(list); } catch { /* theirs to get right */ }
  }
  function nextRace() {
    for (let i = 0; i < seats.length; i++) {
      const s = seats[i]; if (!s) continue;
      if (s.left) { free(i); continue; }
      clearBets(s); s.ready = false; s.played = false; s.net = 0; s.won = 0; s.fc = false;
      if (s.chips < R.min && !s.outUntil) { s.outUntil = now() + T.out; outs.set(s.id, s.outUntil); s.chips = 0; }       // out of chips
    }
    race = null;
    phase = seats.some(Boolean) ? 'betting' : 'idle'; deadline = 0;
    if (phase === 'betting') newCard();
    changed();
  }

  // ------------------------------------------------------------------ places
  function sit(id, name, keep) {
    id = String(id); name = String(name || '').slice(0, 24);
    const at = seatOf(id);
    if (at >= 0) { const s = seats[at]; s.name = name; if (s.left) { s.left = false; changed(); } return { seat: at }; }
    const free = seats.indexOf(null);
    if (free < 0) { if (!watchers.some((w) => w.id === id)) { watchers.push({ id, name }); changed(); } return { watching: true }; }
    if (opts.wallet && opts.wallet.owns(id)) keep = opts.wallet.keep(id);       // (the casino's one wallet: wallet.js)
    const out = Math.max(outs.get(id) || 0, keep && +keep.outUntil || 0);
    const s = { id, name, chips: keep && Number.isFinite(+keep.chips) ? Math.max(0, Math.floor(+keep.chips)) : R.start, bets: new Map(), order: [], last: [], ready: false,
      net: 0, won: 0, played: false, fc: false, fcPays: 0, outUntil: out > now() ? out : 0, left: false };
    if (s.outUntil) s.chips = 0;
    else if (s.chips < R.min) s.chips = R.back;
    if (opts.wallet) opts.wallet.bind(s);
    seats[free] = s;
    if (phase === 'idle') { phase = 'betting'; deadline = 0; newCard(); }
    changed();
    return { seat: free };
  }
  function leave(id) {
    id = String(id);
    const w = watchers.findIndex((x) => x.id === id);
    if (w >= 0) { watchers.splice(w, 1); changed(); }
    const at = seatOf(id); if (at < 0) return;
    const s = seats[at];
    if (s.outUntil) outs.set(id, s.outUntil);
    if (phase === 'betting' || phase === 'idle' || !s.played) { s.chips += phase === 'done' ? 0 : staked(s); free(at); }       // bets not raced yet come back
    else { s.left = true; changed(); }       // they're running: they settle, and the place goes after
    if (phase === 'betting' && seats.some(Boolean) && !seats.some((x) => x && x.bets.size)) deadline = 0;
  }
  function free(at) {
    seats[at] = null;
    const w = watchers.shift();
    if (w) sit(w.id, w.name);
    if (!seats.some(Boolean)) { phase = 'idle'; deadline = 0; race = null; }
    changed();
  }

  // ------------------------------------------------------------------ betting
  function clearBets(s) { s.bets.clear(); s.order = []; s.fcPays = 0; }
  function place(s, key, amount) {
    if (!validKey(key)) return { error: 'That isn\'t a bet' };
    amount = Math.floor(+amount);
    if (!(amount >= R.min)) return { error: `Bets start at ${R.min}` };
    if ((s.bets.get(key) || 0) + amount > R.spot) return { error: `At most ${R.spot.toLocaleString()} on one bet` };
    if (amount > s.chips) return { error: 'Not enough chips' };
    if (isWin(key) && !card.win[+key[1]]) return { error: `${CATS[+key[1]].name} is too short a price to back to win` };
    if (isPlace(key) && !card.place[+key[1]]) return { error: `${CATS[+key[1]].name} is too short a price to back to place` };
    if (isForecast(key)) {
      const had = [...s.bets.keys()].find(isForecast);
      if (had && had !== key) return { error: 'One forecast a race: take the other back first' };
      s.fcPays = forecastPays(card.p, key, R);
    }
    s.chips -= amount; s.bets.set(key, (s.bets.get(key) || 0) + amount); s.order.push([key, amount]);
    return { ok: true };
  }
  function move(id, m) {
    m = m && typeof m === 'object' ? m : {};
    const s = seats[seatOf(String(id))];
    if (!s) return { error: 'Sit down first' };
    if (phase !== 'betting') return { error: phase === 'racing' ? 'They\'re off: no more bets' : 'No more bets' };
    if (s.outUntil) return { error: 'Out of chips for a moment' };
    if (s.left) return { error: 'Sit back down first' };
    const what = String(m.do || '');
    let r = { ok: true };
    if (what === 'bet') r = place(s, String(m.key || ''), m.amount);
    else if (what === 'undo') {
      const b = s.order.pop(); if (!b) return { error: 'No bets to take back' };
      s.chips += b[1]; const v = s.bets.get(b[0]) - b[1];
      if (v > 0) s.bets.set(b[0], v); else { s.bets.delete(b[0]); if (isForecast(b[0])) s.fcPays = 0; }
    } else if (what === 'clear') { if (!s.bets.size) return { error: 'No bets to take back' }; s.chips += staked(s); clearBets(s); }
    else if (what === 'again') {       // last race's bets, all of them, if they're affordable
      if (!s.last.length) return { error: 'No bets from the last race' };
      if (s.bets.size) return { error: 'Clear your bets first' };
      const need = s.last.reduce((n, [, v]) => n + v, 0);
      if (need > s.chips) return { error: 'Not enough chips for last race\'s bets' };
      for (const [k, v] of s.last) { const x = place(s, k, v); if (x.error) { s.chips += staked(s); clearBets(s); return x; } }
    } else if (what === 'race') { s.ready = !s.ready; changed(); return { ok: true }; }       // done betting (or sitting this one out): they go when everyone is
    else return { error: 'Not a move' };
    if (r.error) return r;
    s.ready = false;
    if (!deadline && seats.some((x) => x && x.bets.size)) deadline = now() + T.bet;
    if (!seats.some((x) => x && x.bets.size)) deadline = 0;
    changed();
    return { ok: true };
  }

  // ------------------------------------------------------------------ time
  function tick() {
    const t = now(), v0 = version;
    for (const s of seats) if (s && s.outUntil && t >= s.outUntil) { s.outUntil = 0; s.chips = R.back; outs.delete(s.id); changed(); }       // back in with fresh chips
    for (const [id, until] of outs) if (t >= until) outs.delete(id);
    if (phase === 'betting') {
      const bets = seats.some((s) => s && s.bets.size), everyone = seats.filter(able).every((s) => s.ready);
      if (bets && (everyone || (deadline && t >= deadline))) startRace();
    } else if (phase === 'racing') {
      if (t - race.start >= race.fin[race.order[0]] + RACE.lag) finish();       // (once the screen, LAG behind, has the winner at the line)
      else if (reveal()) changed();
    } else if (phase === 'done' && deadline && t >= deadline) nextRace();
    return version !== v0;
  }

  // ------------------------------------------------------------------ what someone sees
  function trackView() {
    if (!race) return null;
    if (phase === 'done') return { step: RACE.step, from: 0, pts: race.pts.map((p) => p.slice()) };
    const from = Math.max(0, race.shown - RACE.window);
    return { step: RACE.step, from, pts: race.pts.slice(from, race.shown).map((p) => p.slice()) };
  }
  function view(id) {
    const t = now(), me = seatOf(String(id)), done = phase === 'done';
    return {
      phase, race: raceNo, min: R.min, spot: R.spot, start: R.start, back: R.back, lag: RACE.lag, gate: RACE.gate,
      msLeft: deadline ? Math.max(0, deadline - t) : 0,
      msIn: race ? t - race.start : 0,       // how far into the race (racing and done)
      stretch: phase === 'racing' && t - race.start >= race.fin[race.order[0]] - 4500,       // the run for home (when the winner's about 4 s out: a moment, not who)
      fc: { edge: R.forecastEdge, max: R.forecastMax, tokenMin: R.tokenMin },       // (with p, what a forecast would pay: forecastPays)
      cats: CATS.map((c, i) => ({ name: c.name, fur: c.fur, form: form[i].slice(), p: card ? card.p[i] : 0, win: card ? card.win[i] : null, place: card ? card.place[i] : null })),
      track: phase === 'racing' || done ? trackView() : null,
      order: done ? race.order.slice() : null,       // (never before the winner is over the line)
      fin: done ? race.fin.slice() : null,
      photo: done ? race.fin[race.order[1]] - race.fin[race.order[0]] < 80 : false,
      dead: done ? deadHeat() : false,       // a dead heat for first: order[0] and order[1] share it
      history: history.slice(),
      tokens: tokens.get(String(id)) || 0,
      you: me, watching: watchers.findIndex((w) => w.id === String(id)), watchers: watchers.length,
      seats: seats.map((s) => s && {
        id: s.id, name: s.name, chips: s.chips, bets: [...s.bets], staked: staked(s), ready: s.ready, left: s.left,
        fcPays: s.fcPays, net: done ? s.net : 0, won: done ? s.won : 0, fc: done ? s.fc : false, played: s.played, again: s.last.length > 0,
        outMs: s.outUntil ? Math.max(0, s.outUntil - t) : 0,
      }),
    };
  }
  // What to keep for a single-player table between runs: the chips, with bets not settled yet given back
  function mine(id) {
    const s = seats[seatOf(String(id))]; if (!s) return null;
    return { chips: s.chips + (phase === 'done' ? 0 : staked(s)), outUntil: s.outUntil };
  }

  return {
    sit, leave, move, tick, view, mine,
    get version() { return version; }, get phase() { return phase; },
    seated: () => seats.filter(Boolean).map((s) => s.id),
    _peek: () => (race ? { order: race.order.slice(), fin: race.fin.slice(), pts: race.pts } : null),       // (tests only: never in a view)
    _card: () => card,
  };
}

module.exports = { createTable, RULES, TIMES, RACE, CATS, placeChance, orderChance, winPays, placePays, forecastPays, isForecast };
