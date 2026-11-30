#!/usr/bin/env node
// Makes pusher-shelf.json: the shelves a new coin pusher starts from (pusher.js). Each is a machine played down from packed
// (pusher.js playDown: hundreds of coins, nothing paid), kept only if it pays its next coins like steady play does, so a new
// machine (leaving the scene and coming back, a new hub) is never worth more than carrying on at the old one, nor much less.
// Like steady play: a newcomer's next 30 coins at the shelf (and 20 s after) against a player carrying on at a machine they've
// played for 15 minutes, measured the same way (STEADY_TRIES of them). Not against the long-run payback: what coins push out
// comes out over a while (on two shelves, a good while), and the prize box (never in a new machine's first coins) is a share
// of it. Nor against other played-down shelves: those are all at rest, chips settled, and a machine being played never is.
// Run it again whenever pusher-board.js, pusher.js PHYS or WARM change (scripts/test-pusher-engine.js says so). A few minutes.
//   node scripts/pusher-shelf.js [how many to keep]
const fs = require('fs');
const path = require('path');
const { createTable, RULES, SHELF_REV } = require('../pusher.js');
const B = require('../renderer/pusher-board.js');
const { createWallet } = require('../wallet.js');

const KEEP = +process.argv[2] || 8, TRIES = 40, CANDS = KEEP * 8, STEADY_TRIES = 40, COINS = 30;       // (CANDS: played-down shelves tried)
let r = 20261129;
const rand = (n) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor((r / 2147483648) * n); };

// `n` coins, one every 2.5 s wherever the dropper is, then 20 s for what they pushed to fall: what comes back of what goes in,
// and of the first coin alone
function window(t, clock, wallet, n) {
  const start = wallet.peek('a').chips; let first = 0;
  for (let c = 0; c < n; c++) {
    t.move('a', { do: 'drop', amount: B.dropperAt(clock.t) });
    for (let i = 0; i < 50; i++) { clock.t += 50; t.tick(); }
    if (c === 0) first = wallet.peek('a').chips - start + RULES.cost;
  }
  for (let i = 0; i < 400; i++) { clock.t += 50; t.tick(); }
  return { back: wallet.peek('a').chips - start + n * RULES.cost, first };
}
// a shelf's newcomers: TRIES of them, each arriving at any moment of the stroke (mirrored half the time)
function check(shelf, n) {
  let back = 0, first = 0;
  for (let k = 0; k < TRIES; k++) {
    const clock = { t: 1e6 + rand(B.PUSH.period) }, wallet = createWallet({ start: 1e9 });
    const t = createTable({ now: () => clock.t, rand, wallet, shelf: k % 2 ? shelf.map(([x, y, kind, c, lv]) => [B.W - x, y, kind, c, lv]) : shelf });
    t.sit('a', 'Ann');
    const w = window(t, clock, wallet, n); back += w.back; first += w.first;
  }
  return { first: first / (TRIES * RULES.cost), ten: back / (TRIES * n * RULES.cost) };
}
// the reference: players carrying on, each at a machine they've played for 15 minutes
function steady(n) {
  let back = 0, first = 0;
  for (let k = 0; k < STEADY_TRIES; k++) {
    const clock = { t: 1e6 + rand(B.PUSH.period) }, wallet = createWallet({ start: 1e9 });
    const t = createTable({ now: () => clock.t, rand, wallet, shelf: 'play' });
    t.sit('a', 'Ann');
    for (let x = 0; x < 15 * 60000; x += 50) { clock.t += 50; t.tick(); if (x % 2500 === 0) t.move('a', { do: 'drop', amount: B.dropperAt(clock.t) }); }
    for (let x = rand(2500); x > 0; x -= 50) { clock.t += 50; t.tick(); }
    const w = window(t, clock, wallet, n); back += w.back; first += w.first;
  }
  return { first: first / (STEADY_TRIES * RULES.cost), ten: back / (STEADY_TRIES * n * RULES.cost) };
}

const seen = [];
for (let c = 0; c < CANDS; c++) {
  const t = createTable({ now: () => 1e6, rand, shelf: 'play' });
  const shelf = t._discs().filter((d) => d.kind !== 2).map((d) => [Math.round(d.x * 10) / 10, Math.round(d.y * 10) / 10, d.kind, d.n, d.lv]);       // (x, y, kind, chips, which shelf)
  const q = check(shelf, COINS);
  seen.push({ shelf, q });
  console.log(`shelf ${c + 1}: ${shelf.length} chips, the first coin pays back ${(q.first * 100).toFixed(0)}%, the first ${COINS} ${(q.ten * 100).toFixed(0)}%`);
}
// kept: the shelves at or a little under carrying on (not a better start, nor a much worse one), the nearest it first
const st = steady(COINS), ref = st.ten, refFirst = st.first;
const kept = seen.filter((x) => x.q.ten <= ref && x.q.ten >= ref - 0.08 && x.q.first <= Math.max(refFirst, 0.5) + 0.15).sort((a, b) => Math.abs(a.q.ten - ref) - Math.abs(b.q.ten - ref)).slice(0, KEEP);
console.log(`carrying on: the first coin pays back ${(refFirst * 100).toFixed(0)}%, the first ${COINS} ${(ref * 100).toFixed(0)}% (${STEADY_TRIES} machines)`);
if (kept.length < Math.min(KEEP, 3)) { console.log(`only ${kept.length} of ${KEEP} shelves were close enough to that: not written`); process.exit(1); }       // (three or more will do: each is mirrored too)
const out = { rev: SHELF_REV, note: 'Made by scripts/pusher-shelf.js: the shelves a new coin pusher starts from. Make it again when the shelf or its physics change.',
  steady: { first: +refFirst.toFixed(3), ten: +ref.toFixed(3) }, checks: kept.map((k) => ({ first: +k.q.first.toFixed(3), ten: +k.q.ten.toFixed(3) })), shelves: kept.map((k) => k.shelf) };
fs.writeFileSync(path.join(__dirname, '..', 'pusher-shelf.json'), JSON.stringify(out) + '\r\n');
console.log(`wrote pusher-shelf.json: ${kept.length} shelves, rev ${SHELF_REV}`);
