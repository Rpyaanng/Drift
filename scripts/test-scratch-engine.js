#!/usr/bin/env node
// Scratch cards' rules (scratch.js), in plain Node with a fake clock: a second or two, no Electron. Ends with 100,000 cards
// bought and scratched with the real random numbers, to check the payback and the token rate against the paytable.
//   node scripts/test-scratch-engine.js
const { createTable, RULES, SYMBOLS, PAYTABLE, WEIGHT_ALL, expected } = require('../scratch.js');
const { createWallet } = require('../wallet.js');

let fails = 0, passes = 0;
const ok = (name, cond, extra) => { if (cond) passes++; else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } };

// rand: a queue of numbers to hand out first (for the outcome draw), then 0s, or Math.random-ish for the simulation
function table(opts = {}) {
  const clock = { t: 1000000 }, queue = [];
  const t = createTable({ now: () => clock.t, rand: (n) => (queue.length ? queue.shift() % n : 0), ...opts });
  t.clock = clock; t.queue = queue;
  t.wait = (ms) => { clock.t += ms; t.tick(); };
  t.me = (id = 'a') => { const v = t.view(id); return v.seats[v.you]; };
  t.scratchAll = (id = 'a') => { for (let k = 0; k < 9; k++) t.move(id, { do: 'reveal', key: String(k) }); };
  return t;
}
const weightBefore = (sym) => { let w = 0; for (const p of PAYTABLE) { if (p.sym === sym) return w; w += p.weight; } return -1; };
const count = (a) => a.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {});

// the paytable
{
  const e = expected();
  ok('paytable weights fit', PAYTABLE.reduce((n, p) => n + p.weight, 0) < WEIGHT_ALL);
  ok('every prize is a symbol', PAYTABLE.every((p) => SYMBOLS.includes(p.sym)) && new Set(PAYTABLE.map((p) => p.sym)).size === PAYTABLE.length);
  ok('about 85% back', e.payback > 0.83 && e.payback < 0.87, e);
  ok('a token about 1 card in 150', Math.abs(e.tokenOdds - 150) < 1, e);
  ok('the paytable is in RULES', RULES.paytable === PAYTABLE && RULES.weightAll === WEIGHT_ALL && RULES.cost === 250);
  ok('one token line', PAYTABLE.filter((p) => p.token).length === 1 && PAYTABLE.find((p) => p.token).sym === 'token');
}

{ // one player: buying, scratching, a loss
  const t = table(); t.sit('a', 'Ann');
  ok('sitting', t.me().chips === RULES.start && t.view('a').phase === 'open' && !t.me().card);
  ok('can\'t scratch without a card', !!t.move('a', { do: 'reveal', key: '0' }).error);
  t.queue.push(WEIGHT_ALL - 1);       // the last weight: a loss
  ok('buy', !t.move('a', { do: 'buy' }).error && t.me().chips === RULES.start - RULES.cost);
  const c = t.me().card;
  ok('nine hidden panels', c.cells.length === 9 && c.cells.every((x) => x === null) && c.left === 9 && !c.done);
  ok('the symbols aren\'t in the view', !/"(cat|moon|star|bell|wave|note|seven|token)"/.test(JSON.stringify({ ...t.view('a'), paytable: null })));
  ok('nobody else sees them either', JSON.stringify(t.view('b').seats[0].card.cells) === JSON.stringify(new Array(9).fill(null)));
  ok('can\'t buy another first', !!t.move('a', { do: 'buy' }).error);
  const syms = t._peek('a');
  ok('a loss: no three of a kind', Object.values(count(syms)).every((n) => n <= 2), syms);
  ok('reveal one panel', !t.move('a', { do: 'reveal', key: '4' }).error && t.me().card.cells[4] === syms[4] && t.me().card.cells.filter(Boolean).length === 1);
  ok('the same panel twice is fine', !t.move('a', { do: 'reveal', key: '4' }).error && t.me().card.left === 8);
  ok('not a panel', !!t.move('a', { do: 'reveal', key: '9' }).error && !!t.move('a', { do: 'reveal', key: 'x' }).error && !!t.move('a', { do: 'reveal' }).error);
  ok('panel by amount', !t.move('a', { do: 'reveal', amount: 0 }).error && t.me().card.cells[0] === syms[0]);
  ok('not settled yet', !t.me().card.done && t.me().card.prize === undefined);
  t.scratchAll();
  const d = t.me().card;
  ok('settles when all nine are shown', d.done && d.prize === 0 && !d.token && d.win.length === 0 && d.cells.join() === syms.join(), d);
  ok('a loss costs the card', t.me().chips === RULES.start - RULES.cost && t.me().cards === 1);
  ok('no tokens', t.view('a').tokens === 0);
  ok('can\'t scratch a finished card', !!t.move('a', { do: 'reveal', key: '1' }).error);
  ok('next card', !t.move('a', { do: 'buy' }).error && t.me().card.n === d.n + 1 && !t.me().card.done);
}

{ // every winning line: lays three, and only three, and pays
  for (const p of PAYTABLE) {
    const got = [];
    const t = table({ onSettle: (l) => got.push(...l) }); t.sit('a', 'Ann', { chips: 1000 });
    t.queue.push(weightBefore(p.sym));
    t.move('a', { do: 'buy' });
    const syms = t._peek('a'), n = count(syms);
    ok(`${p.sym}: three on the card`, n[p.sym] === 3, syms);
    ok(`${p.sym}: nothing else three times`, Object.entries(n).every(([k, v]) => k === p.sym || v <= 2), syms);
    t.move('a', { do: 'all' });
    const c = t.me().card;
    ok(`${p.sym}: pays ${p.prize}`, c.done && c.prize === p.prize && c.sym === p.sym && t.me().chips === 1000 - RULES.cost + p.prize, c);
    ok(`${p.sym}: lights the three`, c.win.length === 3 && c.win.every((i) => c.cells[i] === p.sym));
    ok(`${p.sym}: token`, t.view('a').tokens === (p.token ? 1 : 0) && c.token === !!p.token);
    ok(`${p.sym}: on the board`, got.length === 1 && got[0].score === p.prize && got[0].id === 'a');
    ok(`${p.sym}: in the feed`, t.view('b').feed[0].name === 'Ann' && t.view('b').feed[0].prize === p.prize);
  }
}

{ // tokens only go up, and stay through standing up
  const t = table(); t.sit('a', 'Ann');
  t.queue.push(weightBefore('token')); t.move('a', { do: 'buy' }); t.move('a', { do: 'all' });
  t.queue.push(weightBefore('token')); t.move('a', { do: 'buy' }); t.move('a', { do: 'all' });
  ok('two tokens', t.view('a').tokens === 2);
  t.leave('a'); t.sit('a', 'Ann');
  ok('kept after standing up', t.view('a').tokens === 2);
  ok('others don\'t share them', t.view('b').tokens === 0);
}

{ // leaving with a card on the go scratches it; mine counts it
  const t = table(); t.sit('a', 'Ann');
  t.queue.push(weightBefore('moon')); t.move('a', { do: 'buy' }); t.move('a', { do: 'reveal', key: '0' });
  ok('mine counts the open card', t.mine('a').chips === RULES.start - RULES.cost + 2500);
  ok('mine of nobody', t.mine('zz') === null);
  t.leave('a');
  ok('empty table idles', t.phase === 'idle');
  t.sit('a', 'Ann', { chips: RULES.start - RULES.cost + 2500 });
  ok('back with the prize', t.me().chips === RULES.start - RULES.cost + 2500 && !t.me().card);
  const u = table(); u.sit('a', 'Ann'); u.queue.push(weightBefore('token')); u.move('a', { do: 'buy' }); u.leave('a'); u.sit('a', 'Ann');
  ok('a token on a card left behind still counts', u.view('a').tokens === 1);
}

{ // out of chips, and back
  const t = table(); t.sit('a', 'Ann', { chips: 300 });
  t.queue.push(WEIGHT_ALL - 1); t.move('a', { do: 'buy' });
  t.tick();
  ok('not out with a card on the go', !t.me().outMs && t.me().chips === 50);
  t.scratchAll(); t.tick();
  ok('out of chips', t.me().outMs === 8000 && t.me().chips === 0, t.me());
  ok('can\'t buy while out', !!t.move('a', { do: 'buy' }).error);
  t.leave('a'); t.sit('a', 'Ann');
  ok('standing up doesn\'t skip the wait', t.me().outMs > 0 && t.me().chips === 0);
  t.wait(8000);
  ok('back with 500', t.me().chips === 500 && !t.me().outMs);
  const u = table(); u.sit('a', 'Ann', { chips: 100 });
  ok('sitting short comes back with 500', u.me().chips === 500);
}

{ // several at once, and a full table
  const t = table(); t.sit('a', 'Ann'); t.sit('b', 'Bo');
  t.queue.push(WEIGHT_ALL - 1); t.move('a', { do: 'buy' });
  t.queue.push(weightBefore('bell')); t.move('b', { do: 'buy' });
  t.move('a', { do: 'reveal', key: '2' });
  ok('each their own card', t.me('a').card.n !== t.me('b').card.n && t.me('b').card.left === 9 && t.me('a').card.left === 8);
  ok('others see what you revealed', t.view('b').seats[t.view('a').you].card.cells[2] !== null);
  t.move('b', { do: 'all' });
  ok('a win in everyone\'s feed', t.view('a').feed.length === 1 && t.view('a').feed[0].name === 'Bo' && t.view('a').feed[0].sym === 'bell');
  for (let i = 0; i < 6; i++) t.sit('p' + i, 'P' + i);
  ok('ninth waits', t.sit('x', 'X').watching && t.view('x').watching === 0 && t.view('a').watchers === 1);
  t.leave('p3');
  ok('takes the free place', t.view('x').you >= 0);
  t.queue.push(weightBefore('seven')); t.move('x', { do: 'buy' });
  ok('a card not scratched shows nobody its symbols', !/"seven"/.test(JSON.stringify({ ...t.view('a'), paytable: null })));
}

{ // the wallet
  const w = createWallet({ start: 1000 });
  const t = table({ wallet: w }); t.sit('a', 'Ann');
  t.queue.push(WEIGHT_ALL - 1); t.move('a', { do: 'buy' });
  ok('the wallet pays for the card', w.peek('a').chips === 750);
}

{ // 100,000 cards with real random numbers: payback and token rate
  const crypto = require('crypto');
  const t = createTable({ rand: (n) => crypto.randomInt(n), rules: { start: 1e12 } });
  t.sit('a', 'Ann');
  const N = 100000; let spent = 0, back = 0, toks = 0, wins = 0, extra = 0;
  const pays = Object.fromEntries(PAYTABLE.map((p) => [p.sym, p.prize]));
  for (let i = 0; i < N; i++) {
    const before = t.view('a').seats[0].chips;
    t.move('a', { do: 'buy' });
    const syms = t._peek('a'), n = count(syms), threes = Object.keys(n).filter((k) => n[k] >= 3);
    if (threes.length > 1) extra++;
    t.move('a', { do: 'all' });
    const c = t.view('a').seats[0].card;
    if (threes.length === 1 && c.prize !== pays[threes[0]]) extra++;
    spent += RULES.cost; back += c.prize; if (c.prize) wins++;
    if (t.view('a').seats[0].chips !== before - RULES.cost + c.prize) extra++;
  }
  toks = t.view('a').tokens;
  const pb = back / spent, odds = N / Math.max(1, toks);
  console.log(`  ${N.toLocaleString()} cards: ${(pb * 100).toFixed(1)}% back, a win 1 in ${(N / wins).toFixed(2)}, a token 1 in ${odds.toFixed(0)} (${toks})`);
  ok('simulated payback 80–91%', pb > 0.80 && pb < 0.91, pb);       // (the sevens' 25,000 swing it a point or two either way)
  ok('simulated token 1 in 115–200', odds > 115 && odds < 200, odds);
  ok('no card ever pays what it shouldn\'t', extra === 0, extra);
}

console.log(fails ? `${fails} failed, ${passes} passed` : `all ${passes} passed`);
process.exit(fails ? 1 : 0);
