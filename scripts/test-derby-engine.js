#!/usr/bin/env node
// Cat Derby's rules (derby.js), in plain Node with a fake clock: the bets, the race's flow, the payback of a win bet over
// many races, how often a forecast wins a token, and that no view carries the finishing order before the finish.
//   node scripts/test-derby-engine.js
const { createTable, RULES, RACE, CATS, placeChance, orderChance, forecastPays, isForecast } = require('../derby.js');

let fails = 0, passes = 0;
const ok = (name, cond, extra) => { if (cond) passes++; else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } };

function table(opts = {}) {
  const clock = { t: 1000000 };
  const t = createTable({ now: () => clock.t, ...opts });
  t.clock = clock;
  t.wait = (ms) => { clock.t += ms; t.tick(); };
  t.me = (id = 'a') => { const v = t.view(id); return v.seats[v.you]; };
  t.go = () => { for (const id of t.seated()) if (!t.me(id).ready) t.move(id, { do: 'race' }); t.tick(); };
  t.runOut = () => { for (let i = 0; i < 400 && t.phase === 'racing'; i++) t.wait(100); };       // to the finish
  return t;
}
const short = (c) => c.win.map((w, i) => [w, i]).filter(([w]) => w).sort((a, b) => a[0] - b[0]);       // [pays, cat], the favourite first
const longShot = (t) => 'w' + short(t._card()).pop()[1];       // a win bet that's always offered

// the board
{
  const { raceCaller } = require('../renderer/derby');
  const call = raceCaller();
  const v = { race: 1, phase: 'racing', cats: CATS, gate: RACE.gate, track: { pts: [[0,0,0,0,0]] } };
  let x = [.05, .04, .03, .02, .01];
  const at = (ms, revealed = false) => call(v, ms, i => x[i], revealed);
  ok('no commentary at the gate', !at(RACE.gate));
  const lines = [at(2000)];
  ok('opening leader and no duplicate on next frame', lines[0].includes('Clover') && !at(2016));
  x = [.14, .17, .13, .16, .12];
  lines.push(at(4400));
  ok('simultaneous passes name a runner now behind', lines[1].includes('Velvet slips past Clover'));
  for (const ms of [6800, 9200, 11600]) lines.push(at(ms));
  ok('all five runners get a call', CATS.every(c => lines.some(line => line.includes(c.name))));
  Object.assign(v, { phase: 'done', photo: true, order: [3,1,0,2,4] });
  ok('photo finish waits for replay', !at(19000));
  ok('winner called once', at(22000, true).includes('Velvet edges Marmalade') && !at(22016, true));
  v.race++;
  v.dead = true;
  ok('next race can announce joint winners', at(22000, true).includes('Velvet and Marmalade'));
}
ok('five cats with names and furs', CATS.length === 5 && CATS.every((c) => c.name && Number.isInteger(c.fur)));
ok('forecast keys', isForecast('3-1-4-0-2') && !isForecast('3-1-4-0-0') && !isForecast('3-1-4-0') && !isForecast('w1'));
{
  const p = [0.4, 0.25, 0.15, 0.12, 0.08];
  ok('place chance: the win chance and more', placeChance(p, 0) > 0.4 && placeChance(p, 4) > 0.08 && Math.abs(p.reduce((s, _, i) => s + placeChance(p, i), 0) - 2) < 1e-9);
  let all = 0; const go = (pre) => { if (pre.length === 5) { all += orderChance(p, pre); return; } for (let i = 0; i < 5; i++) if (!pre.includes(i)) go([...pre, i]); }; go([]);
  ok('the 120 orders add up to 1', Math.abs(all - 1) < 1e-9, all);
  ok('a forecast pays at least 5, at most the cap', forecastPays(p, '0-1-2-3-4') >= 5 && forecastPays(p, '4-3-2-1-0') === RULES.forecastMax);
}

{ // one player: betting, the race, the result
  const t = table(); t.sit('a', 'Ann');
  const v0 = t.view('a');
  ok('sitting starts betting', t.phase === 'betting' && t.me().chips === 1000);
  ok('the board has odds', v0.cats.length === 5 && v0.cats.every((c) => c.p > 0) && Math.abs(v0.cats.reduce((s, c) => s + c.p, 0) - 1) < 1e-6);
  ok('no clock before a bet', v0.msLeft === 0);
  const [fav] = short(t._card());
  ok('a win bet', !t.move('a', { do: 'bet', key: 'w' + fav[1], amount: 10 }).error && t.me().chips === 990);
  ok('...the clock starts', t.view('a').msLeft === 25000);
  ok('not a bet', !!t.move('a', { do: 'bet', key: 'w7', amount: 10 }).error && !!t.move('a', { do: 'bet', key: '1-1-2-3-4', amount: 10 }).error);
  ok('under the minimum', !!t.move('a', { do: 'bet', key: 'w0', amount: 5 }).error);
  ok('over the maximum', !!t.move('a', { do: 'bet', key: 'p2', amount: 1001 }).error);
  t.move('a', { do: 'bet', key: '0-1-2-3-4', amount: 20 });
  ok('a forecast has its price', t.me().fcPays === forecastPays(t._card().p, '0-1-2-3-4'));
  ok('one forecast a race', !!t.move('a', { do: 'bet', key: '4-3-2-1-0', amount: 20 }).error);
  ok('undo takes the last back', !t.move('a', { do: 'undo' }).error && t.me().chips === 990 && t.me().fcPays === 0);
  t.move('a', { do: 'bet', key: 'p' + fav[1], amount: 30 });
  t.go();
  ok('alone, Race starts it', t.phase === 'racing');
  ok('no bets while they run', !!t.move('a', { do: 'bet', key: 'w0', amount: 10 }).error);
  const pk = t._peek();
  t.runOut();
  const v = t.view('a');
  ok('done, with the order', t.phase === 'done' && v.order.join() === pk.order.join() && v.fin.length === 5);
  const want = 960 + (pk.order[0] === fav[1] ? Math.floor(10 * fav[0]) : 0) + (pk.order.slice(0, 2).includes(fav[1]) ? Math.floor(30 * t._card().place[fav[1]]) : 0);
  ok('pays by the board', t.me().chips === want && t.me().net === want - 1000, { want, me: t.me(), order: pk.order });
  ok('form and history', v.cats[pk.order[0]].form[0] === 1 && v.cats[pk.order[4]].form[0] === 5 && v.history[0] === pk.order[0]);
  ok('the race takes about 20 s', pk.fin[pk.order[0]] >= 18000 && pk.fin[pk.order[0]] <= 21000, pk.fin);
  t.wait(8000);
  ok('next race', t.phase === 'betting' && t.me().bets.length === 0 && t.me().again && t.view('a').race === 1);
  ok('again: last race\'s bets', !t.move('a', { do: 'again' }).error && t.me().staked === 40);
  ok('clear', !t.move('a', { do: 'clear' }).error && t.me().chips === want);
}
{ // two players: the race waits for both, or for the clock
  const t = table(); t.sit('a', 'Ann'); t.sit('b', 'Bo');
  t.move('a', { do: 'bet', key: 'p1', amount: 100 }); t.move('a', { do: 'race' }); t.tick();
  ok('waits for the other', t.phase === 'betting');
  t.wait(25000);
  ok('the clock starts it', t.phase === 'racing');
  t.runOut();
  ok('a player who didn\'t bet is untouched', t.me('b').chips === 1000 && t.me('b').net === 0);
  const u = table(); u.sit('a', 'Ann'); u.sit('b', 'Bo');
  u.move('a', { do: 'bet', key: 'p1', amount: 100 }); u.move('a', { do: 'race' }); u.move('b', { do: 'race' }); u.tick();
  ok('goes when everyone is ready (one sitting out)', u.phase === 'racing');
  u.leave('a');
  ok('leaving mid-race keeps the place till the finish', u.view('b').seats.some((s) => s && s.id === 'a' && s.left));
  u.runOut(); u.wait(8000);
  ok('...then it goes', !u.view('b').seats.some((s) => s && s.id === 'a'));
}
{ // the board of records and tokens
  const got = [];
  const t = table({ onSettle: (l) => got.push(...l) }); t.sit('a', 'Ann');
  for (let r = 0; r < 60 && !got.length; r++) {
    const [fav] = short(t._card());
    t.move('a', { do: 'bet', key: 'w' + fav[1], amount: 10 }); t.go(); t.runOut(); t.wait(8000);
    if (t.me().chips < 20) { t.leave('a'); t.sit('a', 'Ann', { chips: 1000 }); }
  }
  ok('settle reports a win', got.length === 1 && got[0].id === 'a' && got[0].score > 0 && got[0].score === got[0].net, got);
  // a forecast that comes in: one forecast a seat, so eight people each call one of the likeliest orders, race after race,
  // until one of them hits
  const f = table();
  const ids = []; for (let i = 0; i < 8; i++) { ids.push('p' + i); f.sit('p' + i, 'P' + i, { chips: 100000 }); }
  let hit = null;
  for (let r = 0; r < 200 && !hit; r++) {
    const p = f._card().p, byP = [0, 1, 2, 3, 4].sort((x, y) => p[y] - p[x]);
    const tries = [byP, [byP[1], byP[0], ...byP.slice(2)], [byP[0], byP[2], byP[1], byP[3], byP[4]], [byP[0], byP[1], byP[3], byP[2], byP[4]], [byP[0], byP[1], byP[2], byP[4], byP[3]],
      [byP[1], byP[0], byP[2], byP[4], byP[3]], [byP[2], byP[0], byP[1], byP[3], byP[4]], [byP[0], byP[2], byP[1], byP[4], byP[3]]];
    ids.forEach((id, i) => f.move(id, { do: 'bet', key: tries[i].join('-'), amount: 100 }));       // (100 or more for the token: RULES.tokenMin)
    for (const id of ids) f.move(id, { do: 'race' }); f.tick();
    const order = f._peek().order.join('-');
    const before = ids.map((id) => f.view(id).tokens);
    f.runOut();
    ids.forEach((id, i) => { if (tries[i].join('-') === order) hit = { id, before: before[i], key: order, pays: f.me(id).fcPays }; });
    if (hit) {
      const m = f.me(hit.id), v = f.view(hit.id);
      ok('a forecast that comes in wins a token', v.tokens === hit.before + 1 && m.fc, { hit, tokens: v.tokens });
      ok('...and its chips', m.won === 100 * hit.pays && m.net === 100 * hit.pays - 100, m);
      ok('only the one who called it', ids.filter((id) => id !== hit.id).every((id) => f.view(id).tokens === 0 || f.view(id).tokens === before[ids.indexOf(id)]));
      f.leave(hit.id); f.sit(hit.id, 'Again');
      ok('tokens survive standing up', f.view(hit.id).tokens === hit.before + 1);
    }
    f.wait(8000);
  }
  ok('a forecast came in within 200 races', !!hit);
}
{ // a dead heat (every race one here): win bets on either cat paid on half the stake, place in full, a forecast either way round
  const t = table({ rand: (n) => (n === 4 ? 0 : require('crypto').randomInt(n)), rules: { deadOdds: 1 } });
  t.sit('a', 'Ann', { chips: 100000 }); t.sit('b', 'Bo', { chips: 100000 });
  let checked = 0;
  for (let r = 0; r < 12 && checked < 3; r++) {
    const c = t._card(), byP = [0, 1, 2, 3, 4].sort((x, y) => c.p[y] - c.p[x]);
    const wins = byP.filter((i) => c.win[i]);
    for (const i of wins) t.move('a', { do: 'bet', key: 'w' + i, amount: 100 });
    t.move('b', { do: 'bet', key: 'p' + byP[0], amount: 100 });
    t.go();
    const pk = t._peek(), [x, y] = pk.order;
    t.runOut();
    const v = t.view('a');
    ok('a dead heat: the two share the time', pk.fin[x] === pk.fin[y] && v.dead && v.photo, pk.fin);
    const want = (c.win[x] ? Math.floor(50 * c.win[x]) : 0) + (c.win[y] ? Math.floor(50 * c.win[y]) : 0);
    ok('...win bets on either pay on half the stake', t.me('a').won === want, { won: t.me('a').won, want });
    const pb = pk.order.slice(0, 2).includes(byP[0]) ? Math.floor(100 * c.place[byP[0]]) : 0;
    ok('...a place bet is paid in full', t.me('b').won === pb, { won: t.me('b').won, pb });
    ok('...both are down as winners in their form', v.cats[x].form[0] === 1 && v.cats[y].form[0] === 1);
    checked++;
    t.wait(8000);
  }
  // a forecast with the tied two the other way round still comes in (with its token), on half the stake
  const f = table({ rand: (n) => (n === 4 ? 0 : require('crypto').randomInt(n)), rules: { deadOdds: 1 } });
  const ids = []; for (let i = 0; i < 8; i++) { ids.push('p' + i); f.sit('p' + i, 'P' + i, { chips: 100000 }); }
  let hit = null;
  for (let r = 0; r < 300 && !hit; r++) {
    const p = f._card().p, byP = [0, 1, 2, 3, 4].sort((x, y) => p[y] - p[x]);
    const tries = [byP, [byP[1], byP[0], ...byP.slice(2)], [byP[0], byP[2], byP[1], byP[3], byP[4]], [byP[2], byP[0], byP[1], byP[3], byP[4]],
      [byP[0], byP[1], byP[3], byP[2], byP[4]], [byP[1], byP[0], byP[3], byP[2], byP[4]], [byP[0], byP[1], byP[2], byP[4], byP[3]], [byP[1], byP[0], byP[2], byP[4], byP[3]]];
    ids.forEach((id, i) => f.move(id, { do: 'bet', key: tries[i].join('-'), amount: 100 }));
    for (const id of ids) f.move(id, { do: 'race' }); f.tick();
    const o = f._peek().order, sw = [o[1], o[0], ...o.slice(2)].join('-'), before = ids.map((id) => f.view(id).tokens);
    f.runOut();
    ids.forEach((id, i) => { if (tries[i].join('-') === sw) hit = { id, before: before[i], pays: f.me(id).fcPays }; });
    if (hit) ok('a forecast with the dead heat the other way round wins, on half the stake', f.view(hit.id).tokens === hit.before + 1 && f.me(hit.id).won === Math.floor(50 * hit.pays), { hit, me: f.me(hit.id) });
    f.wait(8000);
  }
  ok('a swapped forecast came in within 300 races', !!hit);
}
{ // out of chips, and coming back
  const t = table(); t.sit('a', 'Ann', { chips: 10 });
  ok('kept chips', t.me().chips === 10);
  // bet the long shot to win until it loses (it nearly always does)
  for (let r = 0; r < 20 && t.me().chips >= 10 && !t.me().outMs; r++) {
    const [, w] = short(t._card()).pop();
    t.move('a', { do: 'bet', key: 'w' + w, amount: t.me().chips }); t.go(); t.runOut(); t.wait(8000);
  }
  ok('out of chips', t.me().outMs > 0 && t.me().outMs <= 8000 && t.me().chips === 0, t.me());
  ok('can\'t bet while out', !!t.move('a', { do: 'bet', key: 'w0', amount: 10 }).error);
  t.leave('a'); t.sit('a', 'Ann');
  ok('standing up doesn\'t skip the wait', t.me().outMs > 0);
  t.wait(9000);
  ok('back with 500', t.me().chips === 500 && !t.me().outMs);
}
{ // leaving with bets down, a full table
  const t = table(); t.sit('a', 'Ann');
  t.move('a', { do: 'bet', key: longShot(t), amount: 100 });
  ok('mine gives back bets not raced', t.me().chips === 900 && t.mine('a').chips === 1000);
  t.leave('a');
  ok('empty table goes idle', t.phase === 'idle');
  const u = table();
  for (let i = 0; i < 8; i++) u.sit('p' + i, 'P' + i);
  ok('ninth waits', u.sit('x', 'X').watching && u.view('x').watching === 0);
  u.leave('p3');
  ok('takes the free place', u.view('x').you >= 0);
}

{ // a view never carries the finishing order before the finish
  let leaks = 0, checked = 0, races = 0, sawStretch = 0, sawPts = 0;
  for (let r = 0; r < 60; r++) {
    const t = table(); t.sit('a', 'Ann'); t.sit('b', 'Bo');
    t.move('a', { do: 'bet', key: longShot(t), amount: 10 }); t.go(); races++;
    const pk = t._peek(), first = pk.fin[pk.order[0]], key = pk.order.join('-');
    while (t.phase === 'racing') {
      for (const id of ['a', 'b', 'x']) {
        const v = t.view(id), s = JSON.stringify(v); checked++;
        const pts = v.track ? v.track.pts : [];
        const last = v.track ? (v.track.from + pts.length - 1) * v.track.step : 0;
        if (v.order || v.fin || v.photo || s.includes(key) || pts.some((row) => row.some((x) => x >= 10000)) || last >= first) leaks++;
        if (v.stretch) sawStretch++;
        if (pts.length) sawPts++;
      }
      t.wait(50 + (r % 7) * 30);
    }
    const v = t.view('a');
    if (!(t.phase === 'done' && v.order.join('-') === key)) leaks++;
  }
  ok('no view during a race has the order, the finish times or a cat at the line', leaks === 0, { leaks, checked });
  ok('the race is sent as it goes (checkpoints, the run for home)', sawPts > checked / 2 && sawStretch > 0);
  // and the done view comes only once the screen (LAG behind) has the winner at the line
  const t = table(); t.sit('a', 'Ann'); t.move('a', { do: 'bet', key: longShot(t), amount: 10 }); t.go();
  const pk = t._peek(), first = pk.fin[pk.order[0]];
  t.wait(first + RACE.lag - 10);
  ok('not done a moment before the screen reaches the line', t.phase === 'racing');
  t.wait(20);
  ok('done once it has', t.phase === 'done' && t.view('a').track.pts.length === pk.pts.length);
  void races;
}

{ // the numbers over many races: the win bet's payback, the token rate of a forecast every race
  const RACES = 30000;
  const t = table({ rules: { start: 1e12 } }); t.sit('a', 'Ann');
  let winIn = 0, winOut = 0, placeIn = 0, placeOut = 0, favHits = 0, anyHits = 0, fcIn = 0, fcOut = 0, favFirst = 0;
  const perms = []; const go = (pre) => { if (pre.length === 5) { perms.push(pre); return; } for (let i = 0; i < 5; i++) if (!pre.includes(i)) go([...pre, i]); }; go([]);
  for (let r = 0; r < RACES; r++) {
    const c = t._card(), p = c.p, byP = [0, 1, 2, 3, 4].sort((x, y) => p[y] - p[x]);
    t.move('a', { do: 'bet', key: longShot(t), amount: 10 });       // (something on, so it runs: settled below by hand from the order)
    t.go();
    const o = t._peek().order, rnd = perms[r % 120];
    for (let i = 0; i < 5; i++) {
      if (c.win[i]) { winIn++; if (o[0] === i) winOut += Math.floor(100 * c.win[i]) / 100; }       // (a chip of 100 on every cat offered)
      if (c.place[i]) { placeIn++; if (o[0] === i || o[1] === i) placeOut += Math.floor(100 * c.place[i]) / 100; }
    }
    fcIn++;
    if (o.join() === byP.join()) { favHits++; fcOut += forecastPays(p, byP.join('-')); }
    if (o.join() === rnd.join()) anyHits++;
    if (o[0] === byP[0]) favFirst++;
    // straight to the next race (the fake clock jumps; the run itself is checked above)
    t.clock.t += 40000; t.tick(); t.clock.t += 10000; t.tick();
  }
  const winBack = winOut / winIn, placeBack = placeOut / placeIn, favEvery = RACES / favHits, anyEvery = RACES / anyHits;
  const minutes = (favEvery * 35) / 60;
  console.log(`  ${RACES} races: win pays back ${(winBack * 100).toFixed(1)}%, place ${(placeBack * 100).toFixed(1)}%; the favourite wins ${(favFirst / RACES * 100).toFixed(0)}%`);
  console.log(`  forecast in the board's order: 1 race in ${favEvery.toFixed(1)} (a token every ${minutes.toFixed(1)} min at 35 s a race), chips back ${(fcOut / fcIn * 100).toFixed(0)}%; any order: 1 in ${anyEvery.toFixed(0)}`);
  ok('a win bet pays back about 92%', winBack > 0.89 && winBack < 0.95, winBack);
  ok('a place bet pays back about 90% (and under 100)', placeBack > 0.86 && placeBack < 0.95, placeBack);
  ok('the board\'s forecast wins a token every 15 to 20 minutes', minutes > 14 && minutes < 21, { favEvery, minutes });
  ok('a forecast in any order is a long shot', anyEvery > 80, anyEvery);
}

console.log(fails ? `${fails} failed, ${passes} passed` : `all ${passes} passed`);
process.exit(fails ? 1 : 0);
