// Drift — Mines, the rules (docs/plans/token-grind.md §2.5). A 5×5 grid hiding some mines, one grid each: up to eight people
// at the table, each playing their own game at their own pace, the others' multipliers shown small. Pure, like roulette.js:
// no Electron, no DOM, no timers of its own. Whoever runs the table (main.js alone, hub.js for a hub) calls tick() a few
// times a second and after every move, and sends view(id) to whoever is looking when version changes.
//
//   const t = createTable({ now, rand });  t.sit(id, name)
//   t.move(id, { do: 'start', amount: 100, key: '5' })   a stake (10 to 1,000) and how many mines (1 to 20)
//   t.move(id, { do: 'pick', key: '12' })                a tile, 0..24 (row by row from the top left)
//   t.move(id, { do: 'cash' })                           take stake × multiplier (after one safe tile at least)
//
// The mines are placed here when the game starts (rand: crypto) and never put in a view until that game is over. After k
// safe tiles with m mines the multiplier is the fair odds of getting that far, times the house's 0.95:
//   mult(m, k) = 0.95 × Π(i < k) (25 − i) / (25 − m − i)      (rounded down to the cent)
// so every way of playing pays back about 95%. A scene token for reaching 30× in one game (once a game; then keep going
// or cash out as usual). Chasing it at ~20 s a go, the best ways to play get one about every 12 to 15 minutes, most others
// every 13 to 22 (scripts/test-mines-engine.js measures it); with 1 mine it can't be reached (24 safe tiles make 23.75×).
const TILES = 25;
const RULES = { start: 1000, back: 500, min: 10, max: 1000, minMines: 1, maxMines: 20, edge: 0.95, tokenAt: 30, seats: 8 };       // min, max: the stake; tokenAt: the multiplier that wins a scene token
const TIMES = { out: 8000 };       // ms: out of chips, before you're back in with R.back

// The multiplier after k safe tiles with m mines, rounded down to the cent (renderer/mines.js works it out the same way,
// in the same order, for the ladder before a game starts)
function multOf(m, k, edge = RULES.edge) {
  let x = edge;
  for (let i = 0; i < k; i++) x = (x * (TILES - i)) / (TILES - m - i);
  return Math.floor(x * 100 + 1e-9) / 100;
}

function createTable(opts = {}) {
  const now = opts.now || (() => Date.now());
  const rand = opts.rand || ((n) => require('crypto').randomInt(n));
  const T = { ...TIMES, ...(opts.times || {}) }, R = { ...RULES, ...(opts.rules || {}) };
  const seats = new Array(R.seats).fill(null);
  const watchers = [];       // [{ id, name }] waiting for a place, in order
  const outs = new Map();       // id -> until: out of chips, remembered across standing up and sitting down again
  const tokens = new Map();       // id -> scene tokens won at this table (only ever goes up)
  let version = 0, games = 0;

  const changed = () => { version++; };
  const seatOf = (id) => seats.findIndex((s) => s && s.id === id);
  const playing = (s) => !!(s && s.game && s.game.state === 'play');
  const mult = (g) => multOf(g.count, g.picked.length, R.edge);
  const payout = (g) => Math.floor(g.stake * mult(g));
  const phase = () => (seats.some(Boolean) ? 'open' : 'idle');

  // ------------------------------------------------------------------ places
  function sit(id, name, keep) {       // keep: { chips, outUntil } for a single-player table that carries over
    id = String(id); name = String(name || '').slice(0, 24);
    const at = seatOf(id);
    if (at >= 0) { const s = seats[at]; s.name = name; if (s.left) { s.left = false; changed(); } return { seat: at }; }
    const free = seats.indexOf(null);
    if (free < 0) { if (!watchers.some((w) => w.id === id)) { watchers.push({ id, name }); changed(); } return { watching: true }; }
    if (opts.wallet && opts.wallet.owns(id)) keep = opts.wallet.keep(id);       // (the casino's one wallet: wallet.js)
    const out = Math.max(outs.get(id) || 0, keep && +keep.outUntil || 0);
    const s = { id, name, chips: keep && Number.isFinite(+keep.chips) ? Math.max(0, Math.floor(+keep.chips)) : R.start, outUntil: out > now() ? out : 0, left: false,
      game: null, stake: 100, count: 3, best: 0 };
    if (s.outUntil) s.chips = 0;
    else if (s.chips < R.min) s.chips = R.back;
    if (opts.wallet) opts.wallet.bind(s);
    seats[free] = s;
    changed();
    return { seat: free };
  }
  function leave(id) {
    id = String(id);
    const w = watchers.findIndex((x) => x.id === id);
    if (w >= 0) { watchers.splice(w, 1); changed(); }
    const at = seatOf(id); if (at < 0) return;
    const s = seats[at];
    if (playing(s)) settleLeaving(s);       // a game going: the stake back with no tile turned, else cashed out where it stands
    if (s.outUntil) outs.set(id, s.outUntil);
    seats[at] = null;
    const nx = watchers.shift();
    if (nx) sit(nx.id, nx.name);
    changed();
  }
  function settleLeaving(s) {
    const g = s.game;
    if (!g.picked.length) { s.chips += g.stake; s.game = null; return; }
    cash(s);
  }

  // ------------------------------------------------------------------ playing
  function start(s, amount, count) {
    if (playing(s)) return { error: 'Finish this grid first' };
    amount = Math.floor(+amount); count = Math.floor(+count);
    if (!(count >= R.minMines && count <= R.maxMines)) return { error: `Pick ${R.minMines} to ${R.maxMines} mines` };
    if (!(amount >= R.min)) return { error: `Stakes start at ${R.min}` };
    if (amount > R.max) return { error: `At most ${R.max.toLocaleString()} a grid` };
    if (amount > s.chips) return { error: 'Not enough chips' };
    const pool = []; for (let i = 0; i < TILES; i++) pool.push(i);
    for (let i = TILES - 1; i > 0; i--) { const j = rand(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }       // (Fisher–Yates: the first `count` are the mines)
    s.chips -= amount; s.stake = amount; s.count = count; games++;
    s.game = { n: games, stake: amount, count, mines: new Set(pool.slice(0, count)), picked: [], state: 'play', hit: -1, won: 0, token: false, at: now() };
    return { ok: true };
  }
  function pick(s, key) {
    const g = s.game;
    if (!playing(s)) return { error: 'Press Start first' };
    const i = Number(key);
    if (!(Number.isInteger(i) && i >= 0 && i < TILES) || String(key).trim() === '') return { error: 'That isn\'t a tile' };
    if (g.picked.includes(i)) return { error: 'Already turned' };
    if (g.mines.has(i)) { g.hit = i; g.state = 'boom'; g.won = 0; ended(s); return { ok: true, boom: true }; }
    g.picked.push(i);
    if (!g.token && mult(g) >= R.tokenAt) { g.token = true; tokens.set(s.id, (tokens.get(s.id) || 0) + 1); }       // the scene token: the moment it's reached
    if (g.picked.length === TILES - g.count) cash(s, 'clear');       // every safe tile turned: it cashes itself out
    return { ok: true };
  }
  function cash(s, how = 'cashed') {
    const g = s.game;
    g.won = payout(g); g.state = how;
    s.chips += g.won; s.best = Math.max(s.best, g.won);
    ended(s);
    if (opts.onSettle) try { opts.onSettle([{ id: s.id, name: s.name, score: g.won, net: g.won - g.stake }]); } catch { /* theirs to get right */ }
  }
  function ended(s) {       // out of chips, with nothing riding: a short wait, then back in with R.back
    if (s.chips < R.min && !s.outUntil) { s.outUntil = now() + T.out; outs.set(s.id, s.outUntil); s.chips = 0; }
  }
  function move(id, m) {
    m = m && typeof m === 'object' ? m : {};
    const s = seats[seatOf(String(id))];
    if (!s) return { error: 'Sit down first' };
    if (s.left) return { error: 'Sit back down first' };
    const what = String(m.do || '');
    let r;
    if (what === 'start') { if (s.outUntil) return { error: 'Out of chips for a moment' }; r = start(s, m.amount, m.key); }
    else if (what === 'pick') r = pick(s, m.key);
    else if (what === 'cash') {
      if (!playing(s)) return { error: 'No grid going' };
      if (!s.game.picked.length) return { error: 'Turn a tile first' };
      cash(s); r = { ok: true };
    } else return { error: 'Not a move' };
    if (r.error) return r;
    changed();
    return r;
  }

  // ------------------------------------------------------------------ time
  function tick() {
    const t = now(), v0 = version;
    for (const s of seats) if (s && s.outUntil && t >= s.outUntil) { s.outUntil = 0; s.chips = R.back; outs.delete(s.id); changed(); }       // back in with fresh chips
    for (const [id, until] of outs) if (t >= until) outs.delete(id);
    return version !== v0;
  }

  // ------------------------------------------------------------------ what someone sees
  function gameView(g) {       // the mines only once that game is over
    if (!g) return null;
    const k = g.picked.length, left = TILES - g.count - k, over = g.state !== 'play';
    return {
      n: g.n, stake: g.stake, count: g.count, picked: g.picked.slice(), state: g.state, hit: g.hit, token: g.token,
      mult: multOf(g.count, k, R.edge), next: left > 0 ? multOf(g.count, k + 1, R.edge) : null,
      risk: left > 0 && !over ? g.count / (TILES - k) : 0,       // the chance the next tile is a mine
      value: k ? Math.floor(g.stake * multOf(g.count, k, R.edge)) : 0,       // what cashing out now would pay
      won: over ? g.won : 0,
      mines: over ? [...g.mines].sort((a, b) => a - b) : null,
    };
  }
  function view(id) {
    const t = now(), me = seatOf(String(id));
    return {
      phase: phase(), tiles: TILES, min: R.min, max: R.max, minMines: R.minMines, maxMines: R.maxMines, edge: R.edge, tokenAt: R.tokenAt,
      start: R.start, back: R.back,
      tokens: tokens.get(String(id)) || 0,
      you: me, watching: watchers.findIndex((w) => w.id === String(id)), watchers: watchers.length,
      seats: seats.map((s) => s && {
        id: s.id, name: s.name, chips: s.chips, left: s.left, stake: s.stake, count: s.count, best: s.best,
        outMs: s.outUntil ? Math.max(0, s.outUntil - t) : 0,
        game: gameView(s.game),
      }),
    };
  }
  // What to keep for a single-player table between runs: the chips, with a grid still going settled as leaving would
  function mine(id) {
    const s = seats[seatOf(String(id))]; if (!s) return null;
    let chips = s.chips;
    if (playing(s)) chips += s.game.picked.length ? payout(s.game) : s.game.stake;
    return { chips, outUntil: s.outUntil };
  }

  return {
    sit, leave, move, tick, view, mine,
    get version() { return version; }, get phase() { return phase(); },
    seated: () => seats.filter(Boolean).map((s) => s.id),
  };
}

module.exports = { createTable, multOf, RULES, TIMES, TILES };
