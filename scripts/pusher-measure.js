#!/usr/bin/env node
// The coin pusher's payback and token rate, measured (pusher.js): hours of steady dropping with a fake clock, one bot alone at
// the machine. Slow-ish (a minute or so for a few simulated hours); not part of the engine test.
//   node scripts/pusher-measure.js [hours] [ms between coins] [aim: token | any | meteor | surge] [jitter across]
// any: drops whenever its next coin is due, wherever the dropper is. token: while the prize box is on the shelf, waits for the
// dropper to come over it (within `jitter` across, either way) and drops there; otherwise drops whenever it's due.
// meteor / surge: wait for each unlit star, then aim the charged shot at a banking stripe.
// Env: SEED (the random numbers), RULES (JSON, over pusher.js RULES: e.g. RULES='{"tokenEvery":200}').
const { createTable, RULES } = require('../pusher.js');
const B = require('../renderer/pusher-board.js');
const { createWallet } = require('../wallet.js');

const HOURS = +process.argv[2] || 2, EVERY = +process.argv[3] || 2500, AIM = process.argv[4] || 'token', JIT = process.argv[5] !== undefined ? +process.argv[5] : 14;
const SEED = +process.env.SEED || 7;
const clock = { t: 1e6 };
let r = SEED;
const rand = (n) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor((r / 2147483648) * n); };
const wallet = createWallet({ start: 1e9 });
const t = createTable({ now: () => clock.t, rand, wallet, rules: process.env.RULES ? JSON.parse(process.env.RULES) : undefined, onSettle: (l) => { for (const x of l) best = Math.max(best, x.score); } });
let best = 0;
t.sit('a', 'Ann');
const start = wallet.peek('a').chips, t0 = clock.t, end = t0 + HOURS * 3600e3;
let read = 0, next = clock.t, coins = 0, tokens = 0, cpu = 0, lostSide = 0, paid = 0, waited = 0, stacksIn = 0, toppled = 0, stacksPaid = 0, landed = 0, piled = 0;
const tokenTimes = [];
while (clock.t < end) {
  clock.t += 50;
  const c0 = process.hrtime.bigint();
  t.tick();
  cpu += Number(process.hrtime.bigint() - c0) / 1e6;
  for (const f of t.ink(read)) for (const e of f.e) { if (e[0] === 'l') lostSide++; else if (e[0] === 'p') { paid++; if (e[2] === 3) stacksPaid++; } else if (e[0] === 'k') stacksIn++; else if (e[0] === 's') toppled++; else if (e[0] === 'h' && e[3] === 0) { landed++; if (e[4]) piled++; } }
  read = t.inkLen;
  if (clock.t < next) continue;
  const tok = AIM === 'token' && t._token().state === 'on' ? t._discs().find((d) => d.kind === 2) : null;
  const x = B.dropperAt(clock.t);
  if (tok && Math.abs(x - tok.x) > JIT && clock.t - next < 8000) { waited += 50; continue; }       // (waits for it to come over, a few passes at most)
  const power = AIM === 'meteor' || AIM === 'surge';
  if (power) {
    const stars = t.view('a').stars, charged = stars === B.METEOR.full, target = B.starAt(x, charged);
    if (target < 0 || (!charged && (stars & (1 << target)))) continue;
  }
  const res = t.move('a', { do: 'drop', key: power ? AIM : '', amount: x });
  if (res.error) { next = clock.t + 100; continue; }
  coins++; next = clock.t + EVERY;
  const v = t.view('a');
  if (v.tokens > tokens) { tokens = v.tokens; tokenTimes.push(clock.t); }
}
for (let i = 0; i < 200; i++) { clock.t += 50; t.tick(); }
const v = t.view('a');
if (v.tokens > tokens) { tokens = v.tokens; tokenTimes.push(clock.t); }
const spent = coins * RULES.cost, back = wallet.peek('a').chips - start + spent, mins = (clock.t - t0) / 60000;
const gaps = tokenTimes.map((x, i) => (x - (i ? tokenTimes[i - 1] : t0)) / 60000).sort((a, b) => a - b);
console.log(`${HOURS} h, a coin every ${EVERY} ms aiming "${AIM}" (±${JIT}): ${coins} coins (${(coins / mins).toFixed(1)} a minute)  payback ${(back / spent * 100).toFixed(1)}%  (${Math.round(spent - back)} chips lost)`);
console.log(`tokens ${tokens} (lost to a gutter ${t._token().lost}): ${tokens ? (mins / tokens).toFixed(1) : '-'} min a token, ${tokens ? Math.round(coins / tokens) : '-'} coins a token, ${tokens ? Math.round((spent - back) / tokens) : '-'} chips lost a token; gaps ${gaps.length ? `${gaps[0].toFixed(1)} / ${gaps[Math.floor(gaps.length / 2)].toFixed(1)} / ${gaps[gaps.length - 1].toFixed(1)} min (shortest, middle, longest)` : '-'}`);
console.log(`stacks: ${stacksIn} dropped in, ${toppled} knocked over, ${stacksPaid} over the lip whole; coins landing on another chip: ${piled} of ${landed} (${(piled / Math.max(1, landed) * 100).toFixed(0)}%)`);
console.log(`discs paid ${paid}, lost to the gutters ${lostSide} (${(lostSide / Math.max(1, paid + lostSide) * 100).toFixed(1)}%); on the shelf now ${t._discs().length}; biggest from one coin ${best}; physics ${(cpu / (mins * 60)).toFixed(2)} ms a second`);
