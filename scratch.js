// Drift — scratch cards, the rules (docs/plans/token-grind.md §2.4, docs/plans/new-games-contract.md). Up to eight people
// at once, each scratching their own cards. Pure, like roulette.js: no Electron, no DOM, no timers of its own. Whoever runs
// the table (main.js alone, hub.js for a hub) calls tick() a few times a second and after every move, and sends view(id) to
// whoever is looking when version changes.
//
//   const t = createTable({ now, rand });  t.sit(id, name)  t.move(id, { do: 'buy' })  t.move(id, { do: 'reveal', key: '4' })
//
// A card costs RULES.cost. When it's bought its outcome is drawn first, from PAYTABLE by weight (or a loss), and then nine
// symbols are laid to match it: three of the winning symbol and the other six with no symbol more than twice, so a card
// never wins more than it was meant to. The symbols stay here: a panel's symbol goes into the view only once that panel is
// revealed. When all nine are, the card settles: three of a kind pays that symbol's prize, three tokens a scene token too.
const SYMBOLS = ['cat', 'moon', 'star', 'bell', 'wave', 'note', 'seven', 'token'];
// The paytable: weight out of WEIGHT_ALL cards (the rest lose). 85.3% back in chips, a token 1 card in 150.
const PAYTABLE = [
  { sym: 'seven', prize: 25000, weight: 3 },
  { sym: 'cat', prize: 5000, weight: 50 },
  { sym: 'moon', prize: 2500, weight: 200 },
  { sym: 'token', prize: 1000, token: true, weight: 200 },
  { sym: 'star', prize: 1250, weight: 900 },
  { sym: 'bell', prize: 750, weight: 2000 },
  { sym: 'note', prize: 500, weight: 3000 },
  { sym: 'wave', prize: 250, weight: 5000 },
];
const WEIGHT_ALL = 30000;
// start: a new player's chips; back: out of chips, what you're back in with; cost: a card; feed: recent wins kept;
// paytable and weightAll: the odds above
const RULES = { start: 1000, back: 500, cost: 250, seats: 8, feed: 8, paytable: PAYTABLE, weightAll: WEIGHT_ALL };
const TIMES = { out: 8000 };       // ms: out of chips, the wait

function createTable(opts = {}) {
  const now = opts.now || (() => Date.now());
  const rand = opts.rand || ((n) => require('crypto').randomInt(n));
  const T = { ...TIMES, ...(opts.times || {}) }, R = { ...RULES, ...(opts.rules || {}) };
  const table = opts.paytable || R.paytable, all = opts.weightAll || R.weightAll;
  const seats = new Array(R.seats).fill(null);
  const watchers = [];       // [{ id, name }] waiting for a place, in order
  const outs = new Map();       // id -> until: out of chips, remembered across standing up and sitting down again
  const tokens = new Map();       // id -> scene tokens won here (only goes up)
  let feed = [];       // [{ id, name, sym, prize, token, at }] the latest wins, newest first
  let version = 0, cardNo = 0;

  const changed = () => { version++; };
  const seatOf = (id) => seats.findIndex((s) => s && s.id === id);
  const open = (s) => !!(s && s.card && !s.card.done);

  // ------------------------------------------------------------------ dealing a card
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function draw() {       // which line of the paytable this card is, or null for a loss
    let r = rand(all);
    for (const p of table) { if (r < p.weight) return p; r -= p.weight; }
    return null;
  }
  function lay(win) {       // nine symbols: three of win's (if any), the rest from the others, none more than twice
    const pool = [];
    for (const s of SYMBOLS) if (!win || s !== win.sym) pool.push(s, s);
    shuffle(pool);
    const cells = win ? [win.sym, win.sym, win.sym, ...pool.slice(0, 6)] : pool.slice(0, 9);
    return shuffle(cells);
  }
  function deal(s) {
    const win = draw();
    s.card = { n: ++cardNo, syms: lay(win), shown: new Array(9).fill(false), win, done: false, at: now() };
  }
  // what three of a kind there are on a card (there's never more than one: lay() makes sure)
  function judge(syms) {
    const count = {};
    for (const x of syms) count[x] = (count[x] || 0) + 1;
    const sym = Object.keys(count).find((k) => count[k] >= 3);
    return sym ? table.find((p) => p.sym === sym) || null : null;
  }
  function settle(s) {
    const c = s.card;
    c.done = true;
    const p = judge(c.syms);
    c.prize = p ? p.prize : 0; c.token = !!(p && p.token); c.sym = p ? p.sym : null;
    c.cells = p ? c.syms.map((x, i) => (x === p.sym ? i : -1)).filter((i) => i >= 0) : [];
    s.chips += c.prize;
    s.cards++; s.won += c.prize;
    if (c.token) tokens.set(s.id, (tokens.get(s.id) || 0) + 1);
    if (c.prize > 0) {
      feed.unshift({ id: s.id, name: s.name, sym: c.sym, prize: c.prize, token: c.token, at: now() });
      feed = feed.slice(0, R.feed);
      if (opts.onSettle) try { opts.onSettle([{ id: s.id, name: s.name, score: c.prize }]); } catch { /* theirs to get right */ }
    }
    changed();
  }
  function broke(s) {       // short of a card with none on the go: out for a moment
    if (s.outUntil || open(s) || s.chips >= R.cost) return;
    s.outUntil = now() + T.out; outs.set(s.id, s.outUntil); s.chips = 0;
    changed();
  }

  // ------------------------------------------------------------------ places
  function sit(id, name, keep) {       // keep: { chips, outUntil } for a single-player table that carries over
    id = String(id); name = String(name || '').slice(0, 24);
    const at = seatOf(id);
    if (at >= 0) { const s = seats[at]; if (s.name !== name) { s.name = name; changed(); } return { seat: at }; }
    const free = seats.indexOf(null);
    if (free < 0) { if (!watchers.some((w) => w.id === id)) { watchers.push({ id, name }); changed(); } return { watching: true }; }
    if (opts.wallet && opts.wallet.owns(id)) keep = opts.wallet.keep(id);       // (the casino's one wallet: wallet.js)
    const out = Math.max(outs.get(id) || 0, keep && +keep.outUntil || 0);
    const s = { id, name, chips: keep && Number.isFinite(+keep.chips) ? Math.max(0, Math.floor(+keep.chips)) : R.start,
      card: null, cards: 0, won: 0, outUntil: out > now() ? out : 0 };
    if (s.outUntil) s.chips = 0;
    else if (s.chips < R.cost) s.chips = R.back;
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
    if (open(s)) { s.card.shown.fill(true); settle(s); }       // a card bought is a card played: it's scratched for you
    if (s.outUntil) outs.set(id, s.outUntil);
    seats[at] = null;
    const nx = watchers.shift();
    if (nx) sit(nx.id, nx.name);
    changed();
  }

  // ------------------------------------------------------------------ moves
  function move(id, m) {
    m = m && typeof m === 'object' ? m : {};
    const s = seats[seatOf(String(id))];
    if (!s) return { error: 'Sit down first' };
    const what = String(m.do || '');
    if (what === 'buy') {
      if (s.outUntil) return { error: 'Out of chips for a moment' };
      if (open(s)) return { error: 'Finish this card first' };
      if (s.chips < R.cost) return { error: 'Not enough chips for a card' };
      s.chips -= R.cost; deal(s);
      changed();
      return { ok: true, card: s.card.n };
    }
    if (what === 'reveal' || what === 'all') {
      if (!open(s)) return { error: 'Buy a card first' };
      const c = s.card;
      if (what === 'all') c.shown.fill(true);
      else {
        const k = Number(m.key !== undefined ? m.key : m.amount);
        if (!Number.isInteger(k) || k < 0 || k > 8) return { error: 'Not a panel' };
        if (c.shown[k]) return { ok: true };
        c.shown[k] = true;
      }
      changed();
      if (c.shown.every(Boolean)) settle(s);
      return { ok: true };
    }
    return { error: 'Not a move' };
  }

  // ------------------------------------------------------------------ time
  function tick() {
    const t = now(), v0 = version;
    for (const s of seats) {
      if (!s) continue;
      if (s.outUntil && t >= s.outUntil) { s.outUntil = 0; s.chips = R.back; outs.delete(s.id); changed(); }       // back in with fresh chips
      else broke(s);
    }
    for (const [id, until] of outs) if (t >= until) outs.delete(id);
    return version !== v0;
  }

  // ------------------------------------------------------------------ what someone sees
  const cardView = (c) => c && {
    n: c.n, done: c.done,
    cells: c.syms.map((x, i) => (c.shown[i] ? x : null)),       // (a panel's symbol only once it's revealed)
    left: c.shown.filter((x) => !x).length,
    ...(c.done ? { sym: c.sym, prize: c.prize, token: c.token, win: c.cells } : {}),
  };
  function view(id) {
    const t = now(), me = seatOf(String(id));
    return {
      phase: seats.some(Boolean) ? 'open' : 'idle', cost: R.cost, start: R.start, back: R.back,
      paytable: table.map((p) => ({ sym: p.sym, prize: p.prize, token: !!p.token, odds: Math.round(all / p.weight) })),
      tokens: tokens.get(String(id)) || 0,
      you: me, watching: watchers.findIndex((w) => w.id === String(id)), watchers: watchers.length,
      seats: seats.map((s) => s && {
        id: s.id, name: s.name, chips: s.chips, cards: s.cards, won: s.won,
        outMs: s.outUntil ? Math.max(0, s.outUntil - t) : 0,
        card: cardView(s.card),
      }),
      feed: feed.map((f) => ({ id: f.id, name: f.name, sym: f.sym, prize: f.prize, token: f.token, ago: t - f.at })),
    };
  }
  // What to keep for a single-player table between runs: the chips, with a card bought but not finished counted as played
  // out (its outcome was drawn when it was bought, and leaving scratches it)
  function mine(id) {
    const s = seats[seatOf(String(id))]; if (!s) return null;
    const owed = open(s) ? (judge(s.card.syms) || { prize: 0 }).prize : 0;
    return { chips: s.chips + owed, outUntil: s.outUntil };
  }

  return {
    sit, leave, move, tick, view, mine,
    get version() { return version; },
    get phase() { return seats.some(Boolean) ? 'open' : 'idle'; },
    seated: () => seats.filter(Boolean).map((s) => s.id),
    _peek: (id) => { const s = seats[seatOf(String(id))]; return s && s.card ? s.card.syms.slice() : null; },       // (tests)
  };
}

// Chips back per chip spent, and how often a token comes, worked out from the paytable (the test checks it by playing)
function expected(table = PAYTABLE, all = WEIGHT_ALL, cost = RULES.cost) {
  let back = 0, token = 0, wins = 0;
  for (const p of table) { back += p.weight * p.prize; wins += p.weight; if (p.token) token += p.weight; }
  return { payback: back / all / cost, tokenOdds: token ? all / token : Infinity, winRate: wins / all };
}

module.exports = { createTable, RULES, TIMES, SYMBOLS, PAYTABLE, WEIGHT_ALL, expected };
