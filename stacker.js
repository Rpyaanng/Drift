// Drift — Stacker, the rules (docs/plans/token-grind.md §2.3). A light tower: a row of blocks slides back and forth across a
// grid 7 wide, you press to drop it on the stack, and whatever overhangs the row below is cut off. Pure, like roulette.js: no
// Electron, no DOM, no timers of its own. Whoever runs the table (main.js alone, hub.js for a hub) calls tick() a few times a
// second and after every move, and sends view(id) to whoever is looking when version changes.
//
//   const t = createTable({ now, rand, times, rules, wallet, onSettle });  t.sit(id, name)  t.move(id, { do: 'play' })  t.tick()
//
// A go costs `cost` chips (the casino's wallet: wallet.js). Every seat plays its own stack, all at once: at a hub a race is
// just everyone playing, with no pot. Row 1 lands anywhere; each row after it keeps only what sits on the row below, and a
// row that misses it entirely ends the go. Prize lines: row `line` (8) holds `linePay` and asks: Cash out (take it) or Play
// on. Row `rows` (12, the top) pays what was held plus `topPay`, and a scene token (the view's `tokens` goes up). Lose after
// playing on and the held prize goes too.
//
// The timing is fair: a row's place is a pure function of the table's clock (its start t0, its speed `step` ms a cell, where
// it starts k0), and the view carries all three and the table's clock (`now`), so the screen draws exactly where it is. On a
// press the screen sends the column it showed (amount): it's taken if the row was there at any moment in the last
// `late` ms (the press was on its way), otherwise the row lands where it is now.
const RULES = {
  start: 1000, back: 500, cost: 500, seats: 8,
  cols: 7, rows: 12, width: 3,       // the grid, and how wide the first row is
  line: 8, linePay: 400, topPay: 600,       // the prize lines: cash out or play on at `line`; the top pays the held prize, topPay and a token
  // (capped, integrator's call: the bot's payback climbs off a cliff with skill, 83% at a 35 ms timing error and 176% at 30,
  // so no speeds keep a sharp hand from farming chips. With the line under a go's cost and the top 1,000 in all, even
  // never missing pays back at most 200%, and most of the top's worth is the token, which the fast last rows guard.)
  // ms a row takes to move one cell, row 1 to row 12 (tuned with scripts/test-stacker-engine.js's bot: a practised hand,
  // pressing with a timing error of about 35 ms, reaches the line a bit over 1 go in 2 and the top about 1 in 8; chip payback
  // about 85% whichever they choose at the line. Only about 1 in 4.4 of those who reach the line go on to the top, so a bigger
  // line prize would pay more than it costs: cashing out at 3,000 would pay back over 300%.)
  steps: [82, 78, 74, 70, 66, 63, 60, 57, 50, 42, 36, 30],       // (after the line, quicker: it was 54 down to 46 before the cap)
};
const TIMES = { out: 8000, late: 250, lead: 350, row: 20000, choose: 20000 };       // ms: out of chips; how late a press may say what it saw; a new row holds still before it moves; a row left alone drops itself; Cash out or Play on, then it's cashed for you

// Where a row is (its left column) at table time t: still at its start until t0, then a cell every `step` ms, back and
// forth between column 0 and cols - w. (The screen has the same sum: renderer/stacker.js pos.)
function pos(row, t, cols) {
  const L = cols - row.w; if (L <= 0) return 0;
  const k = t < row.t0 ? 0 : Math.floor((t - row.t0) / row.step);
  const i = (row.k0 + k) % (2 * L);
  return i <= L ? i : 2 * L - i;
}

function createTable(opts = {}) {
  const now = opts.now || (() => Date.now());
  const rand = opts.rand || ((n) => require('crypto').randomInt(n));
  const T = { ...TIMES, ...(opts.times || {}) }, R = { ...RULES, ...(opts.rules || {}) };
  const seats = new Array(R.seats).fill(null);
  const watchers = [];       // [{ id, name }] waiting for a place, in order
  const outs = new Map();       // id -> until: out of chips, remembered across standing up and sitting down again
  const tokens = new Map();       // id -> scene tokens won at this table (only ever goes up)
  let version = 0, goes = 0, cuts = 0, last = [];       // last: the table's latest finished goes, newest first
  const changed = () => { version++; };
  const seatOf = (id) => seats.findIndex((s) => s && s.id === id);

  // ------------------------------------------------------------------ places
  function sit(id, name, keep) {
    id = String(id); name = String(name || '').slice(0, 24);
    const at = seatOf(id);
    if (at >= 0) { const s = seats[at]; s.name = name; if (s.left) { s.left = false; changed(); } return { seat: at }; }
    const free = seats.indexOf(null);
    if (free < 0) { if (!watchers.some((w) => w.id === id)) { watchers.push({ id, name }); changed(); } return { watching: true }; }
    if (opts.wallet && opts.wallet.owns(id)) keep = opts.wallet.keep(id);       // (the casino's one wallet: wallet.js)
    const out = Math.max(outs.get(id) || 0, keep && +keep.outUntil || 0);
    const s = { id, name, chips: keep && Number.isFinite(+keep.chips) ? Math.max(0, Math.floor(+keep.chips)) : R.start, outUntil: out > now() ? out : 0,
      left: false, goes: 0, best: 0, go: null };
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
    const s = seats[at], g = s.go;
    if (g && g.state === 'choose') finish(s, 'cash');       // standing up at the line takes the prize
    else if (g && g.state === 'play') {
      if (!g.stack.length) { s.chips += R.cost; s.go = null; }       // nothing dropped yet: the go comes back
      else finish(s, 'quit');
    }
    if (s.outUntil) outs.set(id, s.outUntil);
    seats[at] = null;
    const nx = watchers.shift();
    if (nx) sit(nx.id, nx.name);
    changed();
  }

  // ------------------------------------------------------------------ a go
  function newRow(g, n, w) {
    const L = R.cols - w;
    g.row = { n, w, t0: now() + T.lead, step: R.steps[Math.min(R.steps.length - 1, n - 1)], k0: L > 0 ? rand(2 * L) : 0 };
  }
  function start(s) {
    s.chips -= R.cost; s.goes++;
    s.go = { n: ++goes, state: 'play', stack: [], row: null, held: 0, won: 0, end: '', cut: null, until: 0 };
    newRow(s.go, 1, R.width);
    changed();
  }
  // The row lands with its left edge at column `l`
  function land(s, l) {
    const g = s.go, r = g.row, below = g.stack[g.stack.length - 1];
    const a = below ? Math.max(l, below[0]) : l, b = below ? Math.min(l + r.w, below[0] + below[1]) : l + r.w;
    const pieces = [];       // what's cut off: [left, width]
    if (b <= a) pieces.push([l, r.w]);
    else { if (a > l) pieces.push([l, a - l]); if (l + r.w > b) pieces.push([b, l + r.w - b]); }
    g.cut = pieces.length ? { n: r.n, pieces, seq: ++cuts } : null;
    g.row = null;
    if (b <= a) { finish(s, 'miss'); return; }
    g.stack.push([a, b - a]);
    if (r.n >= R.rows) { g.won += g.held + R.topPay; g.held = 0; tokens.set(s.id, (tokens.get(s.id) || 0) + 1); finish(s, 'top'); return; }
    if (r.n === R.line) { g.held = R.linePay; g.state = 'choose'; g.until = now() + T.choose; changed(); return; }
    newRow(g, r.n + 1, b - a);
    changed();
  }
  function finish(s, end) {
    const g = s.go;
    if (end === 'cash') { g.won += g.held; g.held = 0; }
    if (end === 'miss' || end === 'quit') g.held = 0;
    g.state = 'over'; g.end = end; g.row = null; g.until = 0;
    s.chips += g.won;
    s.best = Math.max(s.best, g.stack.length);
    last.unshift({ name: s.name, id: s.id, end, rows: g.stack.length, won: g.won }); last = last.slice(0, 6);
    if (s.chips < R.cost && !s.outUntil) { s.outUntil = now() + T.out; outs.set(s.id, s.outUntil); s.chips = 0; }       // out of chips
    changed();
    if (g.won > 0 && opts.onSettle) try { opts.onSettle([{ id: s.id, name: s.name, score: g.won }]); } catch { /* theirs to get right */ }
  }

  // ------------------------------------------------------------------ moves
  function move(id, m) {
    m = m && typeof m === 'object' ? m : {};
    const s = seats[seatOf(String(id))];
    if (!s) return { error: watchers.some((w) => w.id === String(id)) ? 'Wait for a place' : 'Sit down first' };
    if (s.left) return { error: 'Sit back down first' };
    const what = String(m.do || ''), g = s.go;
    if (what === 'play') {
      if (g && g.state !== 'over') return { error: 'Finish this go first' };
      if (s.outUntil) return { error: 'Out of chips for a moment' };
      if (s.chips < R.cost) return { error: `A go is ${R.cost.toLocaleString('en-US')} chips` };
      start(s);
      return { ok: true };
    }
    if (what === 'drop') {
      if (!g || g.state !== 'play' || !g.row) return { error: 'Nothing to drop' };
      const r = g.row;
      if (m.key !== undefined && m.key !== '' && String(m.key) !== String(r.n)) return { error: 'That row has dropped' };
      // what the screen showed, if the row was there in the last `late` ms; otherwise where it is now
      const t = now(), seen = typeof m.amount === 'number' ? Math.floor(m.amount) : NaN;
      let l = pos(r, t, R.cols);
      if (Number.isFinite(seen) && seen !== l) {
        const lo = Math.max(r.t0, t - T.late);
        const k1 = lo <= r.t0 ? 0 : Math.floor((lo - r.t0) / r.step), k2 = t < r.t0 ? 0 : Math.floor((t - r.t0) / r.step);
        for (let k = k1; k <= k2; k++) if (pos(r, r.t0 + k * r.step, R.cols) === seen) { l = seen; break; }
      }
      land(s, l);
      return { ok: true, at: l };
    }
    if (what === 'cash' || what === 'on') {
      if (!g || g.state !== 'choose') return { error: 'Nothing to choose' };
      if (what === 'cash') finish(s, 'cash');
      else { g.state = 'play'; g.until = 0; const top = g.stack[g.stack.length - 1]; newRow(g, R.line + 1, top[1]); changed(); }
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
      const g = s.go;
      if (g && g.state === 'play' && g.row && t >= g.row.t0 + T.row) land(s, pos(g.row, t, R.cols));       // left alone: it drops where it is
      else if (g && g.state === 'choose' && t >= g.until) finish(s, 'cash');       // no answer: the prize is taken for you
    }
    for (const [id, until] of outs) if (t >= until) outs.delete(id);
    return version !== v0;
  }

  // ------------------------------------------------------------------ what someone sees
  function view(id) {
    id = String(id);
    const t = now(), me = seatOf(id);
    return {
      phase: phase(), now: t, cost: R.cost, start: R.start, back: R.back, cols: R.cols, rows: R.rows, width: R.width,
      line: R.line, linePay: R.linePay, topPay: R.topPay, late: T.late,
      tokens: tokens.get(id) || 0,
      you: me, watching: watchers.findIndex((w) => w.id === id), watchers: watchers.length,
      last: last.map((x) => ({ name: x.name, mine: x.id === id, end: x.end, rows: x.rows, won: x.won })),
      seats: seats.map((s) => s && {
        id: s.id, name: s.name, chips: s.chips, left: s.left, goes: s.goes, best: s.best, tokens: tokens.get(s.id) || 0,
        outMs: s.outUntil ? Math.max(0, s.outUntil - t) : 0,
        go: s.go && {
          n: s.go.n, state: s.go.state, stack: s.go.stack.map((x) => x.slice()), row: s.go.row && { ...s.go.row },
          held: s.go.held, won: s.go.won, end: s.go.end, cut: s.go.cut && { n: s.go.cut.n, seq: s.go.cut.seq, pieces: s.go.cut.pieces.map((x) => x.slice()) },
          msLeft: s.go.state === 'choose' ? Math.max(0, s.go.until - t) : 0,
        },
      }),
    };
  }
  const phase = () => (seats.some(Boolean) ? 'open' : 'idle');
  // What to keep between runs: the chips, with a go not started yet given back and a prize waiting at the line taken
  function mine(id) {
    const s = seats[seatOf(String(id))]; if (!s) return null;
    const g = s.go;
    return { chips: s.chips + (g && g.state === 'play' && !g.stack.length ? R.cost : 0) + (g && g.state === 'choose' ? g.held : 0), outUntil: s.outUntil };
  }

  return {
    sit, leave, move, tick, view, mine,
    get version() { return version; }, get phase() { return phase(); },
    seated: () => seats.filter(Boolean).map((s) => s.id),
    _seat: (id) => seats[seatOf(String(id))], _rules: R,       // (tests)
  };
}

module.exports = { createTable, RULES, TIMES, pos };
