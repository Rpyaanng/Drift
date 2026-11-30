#!/usr/bin/env node
// Pachinko's payback and scene tokens, measured (pachinko.js): one player alone holding the handle at one power for a
// number of simulated minutes, with a fake clock. Slow-ish (about a minute per simulated hour); not part of the engine test.
//   node scripts/pachinko-measure.js [minutes] [power]
const { createTable } = require('../pachinko.js');
const { createWallet } = require('../wallet.js');

const MIN = +process.argv[2] || 120, POWER = +process.argv[3] || 60;
const clock = { t: 1e6 };
let r = 77;
const rand = (n) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor((r / 2147483648) * n); };
const wallet = createWallet({ start: 1e9 });
const t = createTable({ now: () => clock.t, rand, wallet });
t.sit('a', 'Ann');
const start = wallet.peek('a').chips;
let fired0 = 0, tokens = 0, lastFilled = t.view('a').filled || 0, fevers = 0, inFever = false;
const step = t.tickMs || 50;
for (let ms = 0; ms < MIN * 60000; ms += step) {
  if (ms % 1000 === 0) t.move('a', { do: 'hold', amount: POWER });
  clock.t += step; t.tick();
  if (ms % 500 === 0) {
    const v = t.view('a');
    if (Number.isFinite(v.filled) && v.filled > lastFilled) { tokens += v.filled - lastFilled; lastFilled = v.filled; }
    const f = !!v.fever; if (f && !inFever) fevers++; inFever = f;
  }
}
const v = t.view('a'), me = v.seats[v.you], fired = me.fired - fired0;
const spent = fired * 25, back = wallet.peek('a').chips - start + spent;
console.log(`${MIN} min at power ${POWER}: ${fired} balls, payback ${(100 * back / spent).toFixed(1)}%, ${fevers} fevers (one every ${(MIN / Math.max(1, fevers)).toFixed(1)} min), ${tokens} tokens (one every ${(MIN / Math.max(1, tokens)).toFixed(1)} min)`);
