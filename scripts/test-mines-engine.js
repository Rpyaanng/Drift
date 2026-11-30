#!/usr/bin/env node
// Mines' rules (mines.js), with the casino's one wallet (wallet.js), in plain Node with a fake clock and chosen mines: a
// second or two, no Electron. The last part plays a few hundred thousand grids to check the payback and how often the
// scene token comes.
//   node scripts/test-mines-engine.js
const { createTable, multOf, RULES, TILES } = require('../mines.js');
const { createWallet } = require('../wallet.js');

let fails = 0, passes = 0;
const ok = (name, cond, extra) => { if (cond) passes++; else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } };

// A rand that shuffles so the first `count` tiles of the pool are the chosen mines: Fisher–Yates from the top swaps i with
// rand(i + 1); returning i leaves the pool as it is, so the mines are tiles 0..count-1. (rigged.mines: set to shuffle for real)
function table(opts = {}) {
  const clock = { t: 1e6 };
  let r = opts.seed || 777;
  const lcg = (n) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor((r / 2147483648) * n); };
  const rig = { on: !!opts.rigged };
  const t = createTable({ now: () => clock.t, rand: (n) => (rig.on ? n - 1 : lcg(n)), ...opts });
  t.clock = clock; t.rig = rig;
  t.wait = (ms) => { clock.t += ms; t.tick(); };
  t.me = (id = 'a') => { const v = t.view(id); return v.seats[v.you]; };
  return t;
}

// ------------------------------------------------------------------ the multiplier
ok('25 tiles', TILES === 25);
ok('no picks: the edge', multOf(3, 0) === 0.95);
ok('1 mine, 1 pick: 0.95 × 25/24', multOf(1, 1) === Math.floor(0.95 * 25 / 24 * 100) / 100);
ok('3 mines, 2 picks', multOf(3, 2) === Math.floor(0.95 * (25 / 22) * (24 / 21) * 100) / 100, multOf(3, 2));
ok('24 mines would be 0.95 × 25', Math.abs(multOf(24, 1) - 23.75) < 1e-9);
{ let up = true; for (let m = 1; m <= 20; m++) for (let k = 1; k <= 25 - m; k++) if (!(multOf(m, k) > multOf(m, k - 1))) up = false; ok('always climbs', up); }
ok('1 mine can\'t reach the token', multOf(1, 24) < RULES.tokenAt);
ok('2 mines can', multOf(2, 23) >= RULES.tokenAt);

// ------------------------------------------------------------------ one player: a game
{
  const t = table({ rigged: true }); t.sit('a', 'Ann');
  ok('sits with 1,000', t.me().chips === 1000 && t.phase === 'open');
  ok('no game yet', t.me().game === null);
  ok('pick before start', !!t.move('a', { do: 'pick', key: '5' }).error);
  ok('stake too small', !!t.move('a', { do: 'start', amount: 5, key: '3' }).error);
  ok('stake too big', !!t.move('a', { do: 'start', amount: 1001, key: '3' }).error);
  ok('no mines', !!t.move('a', { do: 'start', amount: 100, key: '0' }).error);
  ok('too many mines', !!t.move('a', { do: 'start', amount: 100, key: '21' }).error);
  ok('not a number', !!t.move('a', { do: 'start', amount: 100, key: 'x' }).error);
  const v0 = t.version;
  ok('start', !t.move('a', { do: 'start', amount: 100, key: '3' }).error && t.version > v0);
  let g = t.me().game;
  ok('the stake is taken', t.me().chips === 900 && g.stake === 100 && g.count === 3 && g.state === 'play');
  ok('the mines aren\'t sent', g.mines === null && !JSON.stringify(t.view('a')).includes('"mines":['));
  ok('another start while playing', !!t.move('a', { do: 'start', amount: 100, key: '3' }).error);
  ok('cash with nothing turned', !!t.move('a', { do: 'cash' }).error);
  ok('next and risk shown', g.next === multOf(3, 1) && Math.abs(g.risk - 3 / 25) < 1e-9 && g.mult === 0.95);
  ok('a tile that isn\'t one', !!t.move('a', { do: 'pick', key: '25' }).error && !!t.move('a', { do: 'pick', key: '' }).error && !!t.move('a', { do: 'pick', key: '1.5' }).error);
  ok('a safe tile', !t.move('a', { do: 'pick', key: '10' }).error);
  g = t.me().game;
  ok('...raises the multiplier', g.picked.length === 1 && g.mult === multOf(3, 1) && g.value === Math.floor(100 * multOf(3, 1)));
  ok('...and the risk', Math.abs(g.risk - 3 / 24) < 1e-9);
  ok('the same tile twice', !!t.move('a', { do: 'pick', key: '10' }).error);
  t.move('a', { do: 'pick', key: '11' });
  ok('cash out', !t.move('a', { do: 'cash' }).error);
  g = t.me().game;
  ok('...pays stake × multiplier', g.state === 'cashed' && g.won === Math.floor(100 * multOf(3, 2)) && t.me().chips === 900 + g.won, g);
  ok('...and shows the mines', JSON.stringify(g.mines) === '[0,1,2]');
  ok('best', t.me().best === g.won);
  ok('pick after it\'s over', !!t.move('a', { do: 'pick', key: '12' }).error);
  // a mine
  const before = t.me().chips;
  t.move('a', { do: 'start', amount: 200, key: '3' }); t.move('a', { do: 'pick', key: '20' });
  ok('a mine', !t.move('a', { do: 'pick', key: '1' }).error);
  g = t.me().game;
  ok('...ends it, stake lost', g.state === 'boom' && g.hit === 1 && g.won === 0 && t.me().chips === before - 200);
  ok('...all mines shown', JSON.stringify(g.mines) === '[0,1,2]');
  ok('stake and count remembered', t.me().stake === 200 && t.me().count === 3);
}

// ------------------------------------------------------------------ clearing the grid, and the token
{
  const t = table({ rigged: true }); t.sit('a', 'Ann');
  t.move('a', { do: 'start', amount: 10, key: '20' });       // mines 0..19, the safe tiles 20..24
  ok('no tokens yet', t.view('a').tokens === 0);
  t.move('a', { do: 'pick', key: '20' }); t.move('a', { do: 'pick', key: '21' });
  const below = multOf(20, 2) < RULES.tokenAt;
  t.move('a', { do: 'pick', key: '22' });
  ok('the token at the threshold', below && multOf(20, 3) >= RULES.tokenAt && t.view('a').tokens === 1 && t.me().game.token === true);
  ok('...and the game goes on', t.me().game.state === 'play');
  t.move('a', { do: 'pick', key: '23' });
  ok('once a game', t.view('a').tokens === 1);
  t.move('a', { do: 'pick', key: '24' });
  const g = t.me().game;
  ok('every safe tile: cashes itself out', g.state === 'clear' && g.won === Math.floor(10 * multOf(20, 5)), g);
  t.move('a', { do: 'start', amount: 10, key: '20' });
  for (const k of [20, 21, 22]) t.move('a', { do: 'pick', key: String(k) });
  ok('another game, another token', t.view('a').tokens === 2);
  t.leave('a'); t.sit('a', 'Ann');
  ok('tokens kept across standing up', t.view('a').tokens === 2);
  ok('others don\'t see your count', t.view('b').tokens === 0);
}

// ------------------------------------------------------------------ out of chips
{
  const t = table({ rigged: true }); t.sit('a', 'Ann');
  t.move('a', { do: 'start', amount: 1000, key: '5' }); t.move('a', { do: 'pick', key: '0' });
  ok('broke: out for a while', t.me().chips === 0 && t.me().outMs === 8000);
  ok('no start while out', !!t.move('a', { do: 'start', amount: 10, key: '3' }).error);
  t.leave('a'); t.sit('a', 'Ann');
  ok('standing up doesn\'t skip the wait', t.me().outMs > 0 && t.me().chips === 0);
  t.wait(8001);
  ok('back with 500', t.me().chips === 500 && !t.me().outMs);
  ok('...and can play', !t.move('a', { do: 'start', amount: 10, key: '3' }).error);
}

// ------------------------------------------------------------------ leaving mid-game, and mine()
{
  const t = table({ rigged: true }); t.sit('a', 'Ann');
  t.move('a', { do: 'start', amount: 100, key: '3' });
  ok('mine() with a grid going and nothing turned: the stake counted', t.mine('a').chips === 1000);
  t.move('a', { do: 'pick', key: '10' });
  ok('mine() after a safe tile: what cashing out pays', t.mine('a').chips === 900 + Math.floor(100 * multOf(3, 1)));
  const settled = []; const t2 = table({ rigged: true, onSettle: (x) => settled.push(...x) });
  t2.sit('b', 'Bo'); t2.move('b', { do: 'start', amount: 100, key: '3' }); t2.leave('b'); t2.sit('b', 'Bo');
  ok('leave with nothing turned: the stake back', t2.me('b').chips === 1000 && settled.length === 0);
  t2.move('b', { do: 'start', amount: 100, key: '3' }); t2.move('b', { do: 'pick', key: '5' }); t2.leave('b');
  ok('leave after a safe tile: cashed out, on the board', settled.length === 1 && settled[0].score === Math.floor(100 * multOf(3, 1)) && settled[0].name === 'Bo');
  ok('nobody: idle', t2.phase === 'idle');
}

// ------------------------------------------------------------------ several at once, and the board
{
  const settled = [];
  const t = table({ rigged: true, onSettle: (x) => settled.push(...x) });
  t.sit('a', 'Ann'); t.sit('b', 'Bo');
  t.move('a', { do: 'start', amount: 100, key: '3' }); t.move('b', { do: 'start', amount: 50, key: '5' });
  t.move('a', { do: 'pick', key: '9' }); t.move('a', { do: 'pick', key: '8' });
  const va = t.view('b').seats[t.view('a').you];
  ok('each their own grid', t.me('a').game.picked.length === 2 && t.me('b').game.picked.length === 0);
  ok('others\' multipliers shown', va.game.mult === multOf(3, 2) && va.name === 'Ann');
  ok('...but not their mines', va.game.mines === null);
  t.move('b', { do: 'pick', key: '0' });
  ok('a boom isn\'t a board score', settled.length === 0);
  t.move('a', { do: 'cash' });
  ok('a cash-out is', settled.length === 1 && settled[0].id === 'a' && settled[0].score === Math.floor(100 * multOf(3, 2)));
  for (let i = 0; i < 6; i++) t.sit('p' + i, 'P' + i);
  ok('a full table: watching', t.sit('z', 'Zed').watching === true && t.view('z').watching === 0);
  t.leave('p0');
  ok('...a place comes free: sits', t.view('z').you >= 0);
}

// ------------------------------------------------------------------ the casino's one wallet
{
  const w = createWallet({ start: 1000 });
  const t = table({ rigged: true, wallet: w }); t.sit('a', 'Ann');
  t.move('a', { do: 'start', amount: 300, key: '3' });
  ok('the wallet pays the stake', w.keep('a').chips === 700);
  t.move('a', { do: 'pick', key: '10' }); t.move('a', { do: 'cash' });
  ok('...and gets the win', w.keep('a').chips === 700 + Math.floor(300 * multOf(3, 1)));
}

// ------------------------------------------------------------------ fair play: crypto by default, and the long run
{
  const t = createTable(); t.sit('a', 'Ann');
  ok('crypto by default', !t.move('a', { do: 'start', amount: 10, key: '5' }).error);
  const v = t.view('a'); ok('...nothing given away', v.seats[v.you].game.mines === null);
}
{
  // Play many grids with Math.random behind the shuffle: a strategy is (mines, picks to cash out at). The payback should be
  // about 95% whatever you do, and chasing the token (picking until it's reached, then cashing out) should get one about
  // every 15 minutes at ~20 s a go.
  const t = createTable({ rand: (n) => Math.floor(Math.random() * n), rules: { start: 1e12 } });
  t.sit('a', 'Ann');
  t.me = () => { const v = t.view('a'); return v.seats[v.you]; };
  const order =Array.from({ length: TILES }, (_, i) => i);
  function play(m, stopAt) {       // stopAt: a number of safe picks, or 'token'
    t.move('a', { do: 'start', amount: 1000, key: String(m) });
    for (const k of order) {
      const r = t.move('a', { do: 'pick', key: String(k) });
      const g = t.me().game;
      if (r.boom || g.state !== 'play') break;
      if (stopAt === 'token' ? g.token : g.picked.length >= stopAt) { t.move('a', { do: 'cash' }); break; }
    }
    const g = t.me().game;
    return { won: g.won, token: g.token };
  }
  const report = [];
  const GOES = 40000;
  for (const [m, stop] of [[3, 3], [5, 5], [10, 2], [1, 10]]) {
    let back = 0;
    for (let i = 0; i < GOES; i++) back += play(m, stop).won;
    const pay = back / (GOES * 1000);
    report.push(`${m} mines, cash at ${stop}: ${(pay * 100).toFixed(1)}%`);
    ok(`payback ${m}/${stop} about 95%`, pay > 0.92 && pay < 0.98, pay);
  }
  const mins = [];
  for (const m of [2, 3, 4, 5, 6, 8, 10, 14, 16]) {
    let tokens = 0, back = 0;
    for (let i = 0; i < GOES; i++) { const r = play(m, 'token'); tokens += r.token; back += r.won; }
    const perToken = tokens ? (GOES * 20) / 60 / tokens : Infinity;
    mins.push([m, perToken]);
    report.push(`${m} mines, chase the token: one every ${perToken.toFixed(1)} min, payback ${(back / GOES / 10).toFixed(1)}%`);
  }
  const best = Math.min(...mins.map((x) => x[1]));
  ok('chasing the token: the best way about every 12 to 15 minutes', best > 10.5 && best < 16.5, best);
  ok('...most ways under 25', mins.filter((x) => x[1] < 25).length >= 7, mins);
  console.log(report.join('\n'));
}

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
