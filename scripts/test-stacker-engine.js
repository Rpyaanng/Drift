#!/usr/bin/env node
// Stacker's rules (stacker.js), in plain Node with a fake clock: a second or two, no Electron.
//   node scripts/test-stacker-engine.js          (add --sim to print the timing bot's numbers at a few skill levels)
const { createTable, RULES, TIMES, pos } = require('../stacker.js');

let fails = 0, passes = 0;
const ok = (name, cond, extra) => { if (cond) passes++; else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } };

function table(opts = {}) {
  const clock = { t: 1000000 }, settled = [];
  const t = createTable({ now: () => clock.t, rand: opts.rand || (() => 0), onSettle: (x) => settled.push(...x), ...opts });
  t.clock = clock; t.settled = settled;
  t.wait = (ms) => { clock.t += ms; t.tick(); };
  t.me = (id = 'a') => { const v = t.view(id); return v.seats[v.you]; };
  t.row = (id = 'a') => t.me(id).go.row;
  // drop the current row with its left edge at column l: wait until it's there, then press
  t.dropAt = (l, id = 'a') => {
    const r = t.row(id);
    for (let i = 0; i < 400 && pos(r, clock.t, RULES.cols) !== l; i++) clock.t += 10;
    return t.move(id, { do: 'drop', key: String(r.n), amount: l });
  };
  return t;
}

// ---------- where a row is ----------
{
  const r = { w: 3, t0: 1000, step: 100, k0: 0 };       // L = 4: 0 1 2 3 4 3 2 1 0 1 ...
  const seq = []; for (let k = 0; k < 10; k++) seq.push(pos(r, 1000 + k * 100 + 50, 7));
  ok('back and forth', seq.join('') === '0123432101', seq);
  ok('still before it starts', pos(r, 500, 7) === 0 && pos({ ...r, k0: 6 }, 500, 7) === 2);
  ok('a full-width row sits still', pos({ w: 7, t0: 0, step: 50, k0: 0 }, 12345, 7) === 0);
}

// ---------- one player: a go ----------
{
  const t = table(); t.sit('a', 'Ann');
  ok('sits with the starting chips', t.me().chips === RULES.start && t.view('a').tokens === 0);
  ok('nothing to drop before a go', !!t.move('a', { do: 'drop' }).error);
  ok('a go', !t.move('a', { do: 'play' }).error && t.me().chips === RULES.start - RULES.cost);
  ok('...one at a time', !!t.move('a', { do: 'play' }).error);
  const r = t.row();
  ok('row 1 is 3 wide with its clock in the view', r.n === 1 && r.w === 3 && r.t0 === t.clock.t + TIMES.lead && r.step === RULES.steps[0] && typeof t.view('a').now === 'number');
  ok('row 1 lands anywhere', !t.dropAt(2).error && t.me().go.stack.length === 1 && t.me().go.stack[0].join() === '2,3');
  ok('...nothing cut', t.me().go.cut === null);
  t.dropAt(3);
  const g = t.me().go;
  ok('row 2 overhanging by one: cut to 2 wide', g.stack[1].join() === '3,2' && g.cut && g.cut.pieces.length === 1 && g.cut.pieces[0].join() === '5,1', g);
  ok('...and the next row is 2 wide', t.row().w === 2 && t.row().n === 3);
  ok('a stale row number is refused', !!t.move('a', { do: 'drop', key: '2', amount: 3 }).error);
  t.dropAt(0);
  ok('a miss ends the go', t.me().go.state === 'over' && t.me().go.end === 'miss' && t.me().go.cut.pieces[0].join() === '0,2');
  ok('...and pays nothing', t.me().chips === RULES.start - RULES.cost && !t.settled.length);
  ok('the table remembers it', t.view('a').last[0].mine && t.view('a').last[0].rows === 2 && t.me().best === 2);
}

// ---------- the line and the top ----------
function climb(t, to, id = 'a') { for (let n = t.row(id).n; n <= to; n++) { const g = t.me(id).go, below = g.stack[g.stack.length - 1]; t.dropAt(below ? below[0] : 2, id); } }
{
  const t = table(); t.sit('a', 'Ann'); t.move('a', { do: 'play' });
  climb(t, RULES.line);
  const g = t.me().go;
  ok('row 8 stops and asks', g.state === 'choose' && g.held === RULES.linePay && g.msLeft === TIMES.choose && !g.row, g);
  ok('mine() counts the prize waiting', t.mine('a').chips === RULES.start - RULES.cost + RULES.linePay);
  ok('cash out', !t.move('a', { do: 'cash' }).error && t.me().chips === RULES.start - RULES.cost + RULES.linePay && t.me().go.end === 'cash');
  ok('...on the board', t.settled.length === 1 && t.settled[0].score === RULES.linePay && t.settled[0].name === 'Ann');
}
{
  const t = table(); t.sit('a', 'Ann'); t.move('a', { do: 'play' });
  t.dropAt(0); climb(t, RULES.line);       // (the stack against the left wall, so a row at column 4 misses it)
  ok('play on', !t.move('a', { do: 'on' }).error && t.row().n === RULES.line + 1 && t.me().go.held === RULES.linePay);
  t.dropAt(4);
  const g = t.me().go;
  ok('lose after playing on: the held prize goes too', g.end === 'miss' && g.won === 0 && g.held === 0 && t.me().chips === RULES.start - RULES.cost, g);
}
{
  const t = table(); t.sit('a', 'Ann'); t.move('a', { do: 'play' });
  climb(t, RULES.line); t.move('a', { do: 'on' }); climb(t, RULES.rows);
  const g = t.me().go, top = RULES.linePay + RULES.topPay;
  ok('the top: a token', g.end === 'top' && t.view('a').tokens === 1 && t.me().tokens === 1, g);
  ok('...and the prize', g.won === top && t.me().chips === RULES.start - RULES.cost + top);
  ok('...on the board', t.settled[0].score === top);
  t.leave('a'); t.sit('a', 'Ann');
  ok('tokens kept across standing up', t.view('a').tokens === 1);
  ok('others don\'t get your tokens', t.view('b').tokens === 0);
}
{ // no answer at the line: cashed for you
  const t = table(); t.sit('a', 'Ann'); t.move('a', { do: 'play' }); climb(t, RULES.line);
  t.wait(TIMES.choose + 10);
  ok('no answer: cashed for you', t.me().go.end === 'cash' && t.me().chips === RULES.start - RULES.cost + RULES.linePay);
}
{ // a row left alone drops itself
  const t = table(); t.sit('a', 'Ann'); t.move('a', { do: 'play' });
  t.wait(TIMES.lead + TIMES.row + 10);
  ok('left alone: it drops itself', t.me().go.stack.length === 1);
}

// ---------- fair timing ----------
{
  const t = table(); t.sit('a', 'Ann'); t.move('a', { do: 'play' });
  const r = t.row();
  t.clock.t = r.t0 + 2 * r.step + 10;       // at column 2 now; it was at 1 a step ago (r.step - 10 ms back)
  ok('what the screen showed a moment ago is taken', t.move('a', { do: 'drop', key: '1', amount: 1 }).at === 1);
  t.move('a', { do: 'cash' });
}
{
  const t = table(); t.sit('a', 'Ann'); t.move('a', { do: 'play' });
  const r = t.row();
  t.clock.t = r.t0 + 4 * r.step + 10;       // at column 4; column 0 was 400+ ms ago
  ok('a column it hasn\'t been at lately isn\'t', t.move('a', { do: 'drop', key: '1', amount: 0 }).at === 4);
}
{
  const t = table(); t.sit('a', 'Ann'); t.move('a', { do: 'play' });
  t.clock.t = t.row().t0 + 1;
  ok('no column sent: where it is', t.move('a', { do: 'drop', amount: null }).at === 0);
}

// ---------- chips, places, several at once ----------
{
  const t = table({ rules: { seats: 2 } }); t.sit('a', 'Ann'); t.sit('b', 'Bo');
  ok('a third watches', !!t.sit('c', 'Cy').watching && t.view('c').watching === 0);
  t.move('a', { do: 'play' }); t.move('b', { do: 'play' });
  ok('everyone plays their own stack at once', t.row('a') && t.row('b') && t.view('c').seats[1].go.row);
  t.dropAt(1, 'a');
  ok('...without touching the others', t.me('b').go.stack.length === 0 && t.me('a').go.stack.length === 1);
  t.leave('b');
  ok('standing before a drop gives the go back, and the watcher sits', t.view('c').you >= 0);
  ok('can\'t start another mid-go', !!t.move('a', { do: 'play' }).error);
}
{
  const t = table(); t.sit('a', 'Ann', { chips: 600, outUntil: 0 });
  t.move('a', { do: 'play' }); t.clock.t = t.row().t0; t.move('a', { do: 'drop', amount: 0 }); t.dropAt(4);
  ok('short of a go after one: out for a moment', t.me().outMs === TIMES.out && t.me().chips === 0 && !!t.move('a', { do: 'play' }).error);
  t.wait(TIMES.out + 10);
  ok('...then back in', t.me().outMs === 0 && t.me().chips === RULES.back);
}
{ // the wallet
  const { createWallet } = require('../wallet.js');
  const w = createWallet({ start: 1000 });
  const t = table({ wallet: w }); t.sit('a', 'Ann');
  t.move('a', { do: 'play' });
  ok('the wallet pays for a go', w.keep('a').chips === 1000 - RULES.cost);
  ok('mine() gives back a go not started', t.mine('a').chips === 1000);
  t.leave('a');
  ok('standing up before a drop: the go comes back', w.keep('a').chips === 1000);
}
ok('idle with nobody there', table().phase === 'idle');

// ---------- the timing bot: tune the speeds and prizes ----------
// A practised hand watches the row come round to sit right over the stack and presses in the middle of that cell, give or take
// a normal error of `sd` ms. Always plays on at the line (for the token) or always cashes out.
function gauss(rng) { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function bot(sd, goes, playOn, seed = 7) {
  const rng = mulberry(seed);
  const t = table({ rand: (n) => Math.floor(rng() * n) });
  t.sit('a', 'Bot');
  let spent = 0, won = 0, line = 0, top = 0;
  for (let i = 0; i < goes; i++) {
    t.me().chips;       // (keep it in chips: top it up, a bot's wallet is bottomless)
    t._seat('a').chips = 1e9; t._seat('a').outUntil = 0;
    t.move('a', { do: 'play' }); spent += RULES.cost;
    for (;;) {
      const g = t.me().go;
      if (g.state === 'over') break;
      if (g.state === 'choose') { line++; t.move('a', { do: playOn ? 'on' : 'cash' }); continue; }
      const r = g.row, below = g.stack[g.stack.length - 1];
      const want = below ? below[0] : Math.floor(rng() * (RULES.cols - r.w + 1));
      let k = Math.ceil((t.clock.t + 400 - r.t0) / r.step);       // the first time it's there after a moment to see it coming
      if (k < 0) k = 0;
      while (pos(r, r.t0 + k * r.step, RULES.cols) !== want) k++;
      const press = r.t0 + (k + 0.5) * r.step + gauss(rng) * sd;
      t.clock.t = Math.max(t.clock.t, Math.round(press));
      t.move('a', { do: 'drop', key: String(r.n) });
    }
    const g = t.me().go; won += g.won; if (g.end === 'top') top++;
  }
  return { sd, playOn, payback: won / spent, line: line / goes, top: top / goes };
}
{
  const N = 6000;
  const pOn = bot(30, N, true), pCash = bot(30, N, false);
  if (process.argv.includes('--sim')) {
    for (const sd of [15, 20, 25, 30, 35, 40, 50, 70]) for (const on of [true, false]) {
      const b = bot(sd, N, on, 11);
      console.log(`sd ${String(sd).padStart(2)} ms ${on ? 'play on ' : 'cash out'}  line 1 in ${(1 / b.line).toFixed(1).padStart(5)}  top 1 in ${(b.top ? 1 / b.top : Infinity).toFixed(1).padStart(6)}  payback ${(b.payback * 100).toFixed(0)}%`);
    }
  }
  // a practised hand (a timing error of about 30 ms): the top about 1 go in 4 to 8, and never more chips back than in, playing
  // on or cashing out (the prizes are capped so the bot's skill cliff can't be farmed: stacker.js RULES); a sharp one (25 ms)
  // still under 100%
  ok('practised hand reaches the top about 1 in 4 to 8', pOn.top > 1 / 8 && pOn.top < 1 / 4, pOn);
  ok('practised hand, playing on: under 100% back', pOn.payback < 0.9, pOn);
  ok('practised hand, cashing out: under 100% back', pCash.payback < 0.9, pCash);
  const casual = bot(50, 3000, true, 3), sharp = bot(25, 3000, true, 3);
  ok('a sharp hand doesn\'t make chips either', sharp.payback < 1, sharp);
  ok('skill pays: sharper timing climbs higher', casual.top < pOn.top && pOn.top < sharp.top, { casual, sharp });
  ok('a new hand rarely reaches the top', casual.top < 0.03, casual);
}

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
