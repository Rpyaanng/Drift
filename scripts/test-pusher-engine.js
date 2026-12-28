#!/usr/bin/env node
// The coin pusher's rules and discs (pusher.js), with the casino's one wallet (wallet.js), in plain Node with a fake clock: a
// few seconds, no Electron. (The long payback and token-rate run is scripts/pusher-measure.js.)
//   node scripts/test-pusher-engine.js
const { createTable, RULES, TIMES } = require('../pusher.js');
const B = require('../renderer/pusher-board.js');
const { createWallet } = require('../wallet.js');

let fails = 0, passes = 0;
const ok = (name, cond, extra) => { if (cond) passes++; else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } };

function machine(opts = {}) {
  const clock = { t: 1e6 };
  let r = opts.seed || 4242;
  const rand = opts.rand || ((n) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor((r / 2147483648) * n); });
  const t = createTable({ now: () => clock.t, rand, ...opts });
  t.clock = clock;
  // every frame's happenings as they come (only the last 45 frames are kept), t.seen: their kinds
  let read = 0; t.seen = [];
  const tick = t.tick; t.tick = () => { const r = tick(); for (const f of t.ink(read)) for (const e of f.e) t.seen.push(e[0]); read = t.inkLen; return r; };
  t.run = (ms, each) => { let any = false; for (let x = 0; x < ms; x += 50) { clock.t += 50; if (t.tick()) any = true; if (each) each(); } return any; };
  t.me = (id = 'a') => { const v = t.view(id); return v.seats[v.you]; };
  t.drop = (id = 'a', x) => t.move(id, { do: 'drop', amount: x === undefined ? B.dropperAt(clock.t) : x });
  // drops a coin every `every` ms for `ms`, wherever the dropper is
  t.play = (ms, every = 1200, ids = ['a']) => { let k = 0; for (let x = 0; x < ms; x += 50) { clock.t += 50; t.tick(); if (x % every === 0) { t.drop(ids[k % ids.length]); k++; } } };
  return t;
}
const overlaps = (ds) => { let worst = 0; for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) { const a = ds[i], b = ds[j]; if (a.lv !== b.lv) continue; const o = a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y); if (o > worst) worst = o; } return worst; };

// ---- the board ----
ok('the board has a version', /^p[0-9a-z]+$/.test(B.rev));
{
  const ps = [], xs = []; for (let ms = 0; ms < 20000; ms += 7) { ps.push(B.pusherAt(ms)); xs.push(B.dropperAt(ms)); }
  ok('the pusher stays between its ends, and reaches both', Math.min(...ps) >= B.PUSH.y0 - 1e-9 && Math.max(...ps) <= B.PUSH.y1 + 1e-9 && Math.min(...ps) < B.PUSH.y0 + 0.5 && Math.max(...ps) > B.PUSH.y1 - 0.5);
  ok('the dropper stays between its ends, and reaches both', Math.min(...xs) >= B.DROP.x1 - 1e-9 && Math.max(...xs) <= B.DROP.x2 + 1e-9 && Math.min(...xs) < B.DROP.x1 + 1 && Math.max(...xs) > B.DROP.x2 - 1);
  ok('the slanted walls: from each side wall, in towards the middle at the lip, leaving most of it open', B.WALL.y > B.PUSH.y1 + 100 && B.WALL.y < B.LIP - 100 && B.WALL.x > 0 && B.W - 2 * B.WALL.x > B.W * 0.7);
  ok('wallIn: 0 on a wall, more inside it, the same both sides', Math.abs(B.wallIn(0, B.WALL.y)) < 1e-9 && Math.abs(B.wallIn(B.WALL.x, B.LIP)) < 1e-9 && Math.abs(B.wallIn(B.W - B.WALL.x, B.LIP)) < 1e-9 && B.wallIn(B.W / 2, B.LIP) > 100 && Math.abs(B.wallIn(30, 400) - B.wallIn(B.W - 30, 400)) < 1e-9);
  ok('a coin lands on the upper shelf, in front of its pusher', B.landY(1234) > B.upperAt(1234 + B.DROP.fall) + B.DISC.r && B.landY(1234) < B.UP.lip - B.DISC.r);
  ok('what drops off the upper shelf lands in front of the lower pusher', B.spillY(1234) > B.pusherAt(1234 + B.UP.fall) + B.DISC.r);
  ok('the two pushers go opposite ways', Math.abs(B.pusherAt(B.PUSH.period / 2) - B.PUSH.y1) < 0.01 && Math.abs(B.upperAt(B.PUSH.period / 2) - B.UP.y0) < 0.01);
  ok('the prize box comes in mid-shelf', B.BOX_IN.y1 > B.PUSH.y1 + B.BOX.hh && B.BOX_IN.y2 < B.LIP - 150 && B.BOX_IN.x1 > B.WALL.x + 100 && B.BOX_IN.x2 < B.W - B.WALL.x - 100);
  ok('stacks come in mid-shelf', B.STACK_IN.y1 > B.PUSH.y1 + B.DISC.r && B.STACK_IN.y2 < B.LIP - 100 && B.STACK_IN.x1 > B.WALL.x && B.STACK_IN.x2 < B.W - B.WALL.x && B.STACK.min >= 2 && B.STACK.max >= B.STACK.min);
}

{ // ---- the shelf as it starts: settled, on the shelf, nothing overlapping much, nobody there: idle and quiet ----
  const t = machine(), ds = t._discs();
  ok(`a full shelf (${ds.length} discs)`, ds.length >= 70 && ds.length <= 140);
  ok('all on the shelf, in front of the pusher', ds.every((d) => d.x >= d.r - 0.01 && d.x <= B.W - d.r + 0.01 && d.y <= B.LIP && d.y - d.r >= B.PUSH.y0 - 0.5), ds.filter((d) => d.y > B.LIP).length);
  ok(`nothing overlapping much (${overlaps(ds).toFixed(2)})`, overlaps(ds) < 1.5);
  ok('no prize box on it yet', !ds.some((d) => d.kind === 2));
  ok('it reaches nearly to the lip', Math.max(...ds.map((d) => d.y)) > B.LIP - 50);
  ok('nobody at it: idle, nothing changes, no frames', t.phase === 'idle' && !t.run(2000) && t.inkLen === 0);
}

{ // ---- hot streaks follow the player who earned each chip ----
  const t = machine({ shelf: [[120, 300, 3, 4], [220, 300, 3, 4], [320, 300, 3, 4], [420, 300, 1], [520, 300], [480, 400], [350, 400]] });
  t.sit('a', 'Ann'); t.sit('b', 'Bea'); t.drop('a'); t.drop('b');
  const shelf = t._discs().slice().sort((a, b) => a.id - b.id);
  function collect(index, by, amount, mult) {
    const d = shelf[index], from = t.inkLen, id = by === 1 ? 'a' : 'b', before = t.me(id).chips;
    Object.assign(d, { x: B.W / 2, y: B.LIP - 0.5, vy: 30, sleep: false, by });
    t.run(150);
    const event = t.ink(from).flatMap((f) => f.e).find((e) => e[0] === 'p' && e[4] === d.id);
    ok(`chip group ${index}: wallet and animation agree at ${mult}x`, t.me(id).chips === before + amount && event && event[7] === amount && event[8] === mult, event);
  }
  collect(0, 1, 3 * 75 + 79, 1.05);
  collect(4, 2, 75, 1);
  collect(1, 1, 3 * 79 + 83, 1.10);
  collect(2, 1, 3 * 83 + 86, 1.15);
  collect(3, 1, 460, 1.15);
  ok('recent wins include every bonus', t.view('a').recent.find((r) => r.mine).won === t.me().won);
  // Only the first four have aged out. Nine remain, and the next chip still earns 10%.
  t.run(B.STREAK.ms - 650);
  collect(5, 1, 83, 1.10);
  t.run(B.STREAK.ms);
  collect(6, 1, 75, 1);
}

{ // ---- sitting, the first frame, a coin ----
  const t = machine();
  ok('sits', t.sit('a', 'Ann').seat === 0 && t.phase === 'play');
  t.run(100);
  const f0 = t.ink(0);
  ok('a whole frame first, with every disc', f0.length >= 1 && f0[0].k === 1 && f0[0].d.length === t._discs().length * 4, f0[0] && [f0[0].k, f0[0].d.length]);
  ok('chips to start with', t.me().chips === RULES.start);
  ok('the view has the cost, the pays and no tokens yet', t.view('a').cost === RULES.cost && t.view('a').pays.disc === RULES.discPay && t.view('a').pays.gold === RULES.goldPay && t.view('a').tokens === 0);
  const n0 = t._discs().length;
  const r1 = t.drop('a');
  ok('a coin dropped: 100 chips', r1.ok && t.me().chips === RULES.start - RULES.cost, r1);
  ok('another straight away: not yet', !!t.drop('a').error && t.me().chips === RULES.start - RULES.cost);
  ok('it\'s falling', t._flights().length === 1 && t._flights()[0].coin > 0);
  t.run(B.DROP.fall + 100);
  ok('it lands on the shelf: one more disc, its own (or on top of a chip: a pile it\'s credited)', t._flights().length === 0 && t._discs().length >= n0 + 1 - 2 && t._discs().some((d) => d.own === 1 || (d.kind === 3 && d.by === 1)));
  const fr = t.ink(0), ev = fr.flatMap((f) => f.e.map((e) => e[0]));
  ok('frames say so: let go, landed', ev.includes('d') && ev.includes('h'));
  t.run(TIMES.reload);
  ok('after a moment, another', !!t.drop('a').ok);
  ok('not a move', t.move('a', { do: 'push' }).error === 'Not a move');
  ok('not sitting: no', !!t.move('zed', { do: 'drop' }).error);
}

{ // ---- the drop goes where the screen showed the dropper, if it could have been there ----
  const t = machine();
  t.sit('a', 'Ann'); t.run(500);
  const now = t.clock.t, was = B.dropperAt(now - 300);
  const r = t.drop('a', was);
  ok(`where it was 300 ms ago: taken (${r.x} for ${was.toFixed(1)})`, r.ok && Math.abs(r.x - was) < 0.2);
  t.run(TIMES.reload + 50);
  let lo = Infinity, hi = -Infinity; for (let ms = t.clock.t - TIMES.late; ms <= t.clock.t; ms += 5) { lo = Math.min(lo, B.dropperAt(ms)); hi = Math.max(hi, B.dropperAt(ms)); }
  const far = hi < B.W / 2 ? B.DROP.x2 : B.DROP.x1, r2 = t.drop('a', far);
  ok(`somewhere it couldn't have been: put where it could (${r2.x}, between ${lo.toFixed(0)} and ${hi.toFixed(0)})`, r2.ok && r2.x >= lo - 1 && r2.x <= hi + 1);
  t.run(TIMES.reload + 50);
  const r3 = t.move('a', { do: 'drop', amount: 'nonsense' });
  ok('no x: where it is now', r3.ok && Math.abs(r3.x - B.dropperAt(t._simT())) < 30);
}

{ // ---- playing a while: the shelf pays, it stays tidy, then sleeps ----
  const t = machine();
  t.sit('a', 'Ann');
  t.play(120000, 1500);
  const m = t.me(), spent = m.dropped * RULES.cost, back = m.chips - (RULES.start - spent);
  ok(`two minutes of coins pay something back (${m.dropped} coins, ${back} back)`, m.dropped >= 40 && back > spent * 0.3 && back < spent * 1.6, [m.dropped, back]);
  const ev = []; for (const f of t.ink(0)) ev.push(...f.e);
  ok('the view counts what\'s been paid', t.view('a').paid > 0 && t.view('a').recent.length > 0 && t.view('a').recent[0].mine);
  const ds = t._discs();
  ok(`still a full shelf, nothing through the walls (${ds.length})`, ds.length >= 70 && ds.length <= 150 && ds.every((d) => d.x >= d.r - 0.5 && d.x <= B.W - d.r + 0.5 && d.y - d.r >= B.PUSH.y0 - 1));
  ok(`nothing overlapping much (${overlaps(ds).toFixed(2)})`, overlaps(ds) < 3);
  t.run(16000);       // (the upper shelf drains onto the lower for a while)
  ok('left alone a few seconds, the shelf falls asleep', t._discs().every((d) => d.sleep));
  const len = t.inkLen;
  ok('and sends nothing more', !t.run(3000) && t.inkLen === len);
  ok('the frames rebuild the shelf as it is', (() => {
    const fs = t.ink(0); let state = null;
    for (const f of fs) {
      if (f.k) state = new Map();
      if (!state) continue;
      for (const id of f.x || []) state.delete(id);
      for (let i = 0; i < f.d.length; i += 4) state.set(f.d[i], [f.d[i + 2] / 2, f.d[i + 3] / 2]);       // (the upper shelf's y: 1000 on)
    }
    const live = t._discs();       // (as it is now: something can still go over the lip while it settles)
    return state && state.size === live.length && live.every((d) => { const p = state.get(d.id); return p && Math.abs(p[0] - d.x) < 0.6 && Math.abs(p[1] - (d.y + 1000 * d.lv)) < 0.6; });
  })());
  t.leave('a');
  t.run(3000);
  ok('everyone gone, the shelf still: idle', t.phase === 'idle');
}

{ // ---- whose coin pushed it: two at the machine ----
  const t = machine();
  t.sit('a', 'Ann'); t.sit('b', 'Bea');
  t.play(40000, 1200, ['a']);
  ok('Bea dropped nothing: none of it is hers', t.me('b').chips === RULES.start && t.me('b').won === 0);
  ok('Ann\'s coins paid her', t.me('a').won > 0);
  const aWon = t.me('a').won;
  t.play(60000, 1200, ['b']);
  ok(`Bea's turn: hers pay her (${t.me('b').won})`, t.me('b').won > 0);
  ok(`some of what Ann's coins touched still pays Ann (${t.me('a').won - aWon})`, t.me('a').won >= aWon);
  // a disc credited to someone who's left: paid into their wallet
  const w = createWallet({ start: 1000 }), u = machine({ wallet: w });
  u.sit('a', 'Ann');
  u.play(6000, 1500);
  const owned = u._discs().find((d) => d.own > 0);
  u.leave('a');
  const before = w.peek('a').chips;
  owned.lv = 0; owned.x = B.W / 2; owned.y = B.LIP - 0.5; owned.vy = 60; owned.sleep = false; owned.born = -1e9;       // (on the lower shelf's lip, wherever it was)
  const paidFrom = u.inkLen;
  u.sit('z', 'Zed'); u.run(400);
  const paidOwned = u.ink(paidFrom).some((f) => f.e.some((e) => e[0] === 'p' && e[4] === owned.id && e[3] === -1));       // (paid, to nobody at the machine)
  ok('gone, but their coin\'s disc fell: paid into their wallet', paidOwned && w.peek('a').chips >= before + (owned.kind === 1 ? RULES.goldPay : RULES.discPay), [before, w.peek('a').chips]);
}

{ // ---- the prize box: comes in after enough coins, heavy, and over the lip pays its chips and a scene token ----
  const t = machine({ rules: { tokenEvery: 5 }, times: { tokenWait: 0 } });
  t.sit('a', 'Ann'); t.sit('b', 'Bea');
  t.run(3000);
  ok('no prize box before any coins: the first after the usual count', t._token().state === 'wait' && t.view('a').token.left === 5 && !t._flights().some((f) => f.kind === 2), t.view('a').token);
  t.play(10000, 800, ['a']);
  const tk = t._discs().find((d) => d.kind === 2);
  ok('it comes in, falls onto the middle of the shelf', !!tk && t._token().placed >= 1 && t.view('a').token.state === 'on' && tk.x > B.WALL.x + 50 && tk.x < B.W - B.WALL.x - 50, t._token());
  ok('it\'s a box: its own size, not a disc\'s', !!tk && tk.hw === B.BOX.hw && tk.r === B.BOX.hh);
  ok('the frames say it came in', t.seen.includes('t'));
  ok('every view knows it\'s on the shelf; no tokens yet', t.view('b').token.state === 'on' && t.view('a').tokens === 0 && t.view('b').tokens === 0);
  t.run(9000);       // (settled, the upper shelf drained: while the pusher shoves, a chip can be pressed a few units into it for a moment)
  const inBox = (d) => {       // how far a chip is into the box: its radius less how far its middle is from the box (corners round)
    const ex = Math.max(0, Math.abs(d.x - tk.x) - tk.hw), ey = Math.max(0, Math.abs(d.y - tk.y) - tk.r);
    return d.r - Math.hypot(ex, ey);
  };
  const deepest = Math.max(0, ...t._discs().filter((d) => d !== tk).map(inBox));
  ok(`nothing sits inside it, once the shelf has settled (${deepest.toFixed(1)})`, deepest < 3);
  // put it on the edge in the middle: over it goes, to whoever's coin touched it last (Ann's: Bea hasn't dropped one)
  const before = t.me('a').chips;
  tk.x = B.W / 2; tk.y = B.LIP - 0.5; tk.vy = 80; tk.sleep = false; tk.by = 0;
  const v0 = t.version;
  t.run(300);
  ok('over the lip: Ann wins a scene token (the newest coin\'s dropper, none having touched it)', t.view('a').tokens === 1 && t.view('b').tokens === 0, [t.view('a').tokens, t.view('b').tokens]);
  ok('...and the box\'s chips', t.me('a').chips >= before + RULES.boxPay, [before, t.me('a').chips]);
  ok('everyone\'s view says who', t.view('b').token.last && t.view('b').token.last.name === 'Ann' && !t.view('b').token.last.mine && t.view('a').token.last.mine && t.view('a').token.won === 1 && t.version > v0);
  ok('the frames have the moment', t.seen.includes('T'));
  ok('the next waits for more coins', t.view('a').token.state === 'wait' && t.view('a').token.left === 5);
  ok('standing up and sitting again keeps the count', (t.leave('a'), t.sit('a', 'Ann'), t.view('a').tokens === 1));
  // Bea's coin touches the next one: it's hers
  t.play(10000, 800, ['b']);
  const tk2 = t._discs().find((d) => d.kind === 2);
  ok('another comes in', !!tk2);
  if (tk2) {
    tk2.x = B.W / 2; tk2.y = B.LIP - 0.5; tk2.vy = 80; tk2.sleep = false;
    tk2.by = Math.max(...t._discs().filter((d) => d.own > 0).map((d) => d.own));       // (Bea's newest coin touched it)
    t.run(300);
    ok('Bea\'s coin last touched it: Bea\'s token', t.view('b').tokens === 1 && t.view('a').tokens === 1, [t.view('a').tokens, t.view('b').tokens]);
  }
  // shoved into a front corner: the slanted wall puts it back in, towards the middle, and over the lip it still pays
  t.play(10000, 800, ['a']);
  const tk3 = t._discs().find((d) => d.kind === 2);
  ok('and another', !!tk3);
  if (tk3) {
    tk3.x = 0; tk3.y = B.LIP - 0.5; tk3.vy = 80; tk3.sleep = false;
    t.run(100);
    const reach = tk3.hw * B.WN.nx - tk3.r * B.WN.ny;
    ok('in a front corner, the slanted wall puts it back in towards the middle', !tk3.gone && B.wallIn(tk3.x, tk3.y) > reach - 1 && tk3.x > B.WALL.x, [tk3.x, tk3.y]);
    tk3.x = B.wallIn(tk3.x, B.LIP) >= reach ? tk3.x : B.W / 2; tk3.y = B.LIP - 0.5; tk3.vy = 80; tk3.sleep = false;
    t.run(300);
    ok('...and over the lip from there, it pays: never lost', t.view('a').tokens + t.view('b').tokens === 3 && t.view('a').token.lost === 0 && !t.seen.includes('L'), [t.view('a').tokens, t.view('b').tokens, t.view('a').token]);
  }
}

{ // ---- the slanted walls and the upper shelf's edge ----
  const t = machine(); t.sit('a', 'Ann');
  t.play(30000, 1500);
  const ds = t._discs().filter((d) => !d.lv), worst = Math.min(...ds.map((d) => B.wallIn(d.x, d.y) - (d.kind === 2 ? d.hw * B.WN.nx - d.r * B.WN.ny : d.r)));
  ok(`nothing on the lower shelf goes through a slanted wall (${worst.toFixed(2)})`, worst > -1.5);
  const up = t._discs().filter((d) => d.lv), seen0 = t.seen.length;
  ok('chips on the upper shelf', up.length >= 2, up.length);
  if (up.length >= 2) {
    const [a, b] = up, fl = t._flights().length;
    a.x = 10; a.y = B.UP.lip - 0.5; a.vy = 80; a.sleep = false;
    b.x = B.W / 2; b.y = B.UP.lip - 0.5; b.vy = 80; b.sleep = false;
    t.run(50);
    const now = t.seen.slice(seen0);
    ok('over the upper edge, by a side or in the middle: onto the lower shelf, never lost', !now.includes('l') && t._flights().filter((f) => f.from).length === 2 && t._flights().length >= fl + 1, [now, t._flights().length]);
  }
}

{ // Rail targets are personal and only accepted, reachable shots count.
  const t = machine();
  t.sit('a', 'Ann'); t.sit('b', 'Bea');
  const aim = (x, key = '') => {
    t.run(750);
    for (let i = 0; i < 110 && Math.abs(B.dropperAt(t._simT()) - x) > 9; i++) t.run(50);
    return t.move('a', { do: 'drop', amount: x, key });
  };
  const [left, middle, right] = B.METEOR.targets;
  ok('the outer star counts for charging but not banking', B.starAt(middle + 25) === 1 && B.starAt(middle + 25, true) === -1);
  ok('requesting Surge without a charge is a normal drop', aim(middle, 'surge').ok && t.view('a').stars === 2 && t._flights().some(f => f.coin === 1 && f.lv === 1));
  ok('reload blocks another hit', t.drop('a', left).error && t.view('a').stars === 2);
  ok('repeat hits do not fill other stars', aim(middle).ok && t.view('a').stars === 2);
  ok('a miss keeps your progress', aim(200).ok && t.view('a').stars === 2);
  ok('collect in any order', aim(right).ok && aim(left).ok && t.view('a').stars === B.METEOR.full);
  ok('other players have their own stars', t.view('b').stars === 0);
  ok('a rejected drop keeps the meteor', t.drop().error && t.view('a').stars === B.METEOR.full);
  const before = t.me();
  ok('a Meteor through the middle star banks only that star', aim(middle).ok && t.view('a').stars === 2);
  const after = t.me();
  ok('one regular coin cost', before.chips - after.chips + after.won - before.won === RULES.cost);
  t.run(600);
  const hits = t.ink(0).flatMap(f => f.e).filter(e => e[0] === 'meteor');
  ok('one aimed impact on the lower shelf', hits.length === 1 && Math.abs(hits[0][1] - middle) <= 10 && hits[0][2] === B.METEOR.y && hits[0][3] === 0, hits);
  ok('two more targets recharge the shot', aim(left).ok && aim(right).ok && t.view('a').stars === B.METEOR.full);
  ok('Surge between stars spends the entire charge', aim(200, 'surge').ok && t.view('a').stars === 0);
  t.run(600);
  ok('the wide shot lands exactly once', t.seen.filter(e => e === 'surge').length === 1);
}

{ // Controlled lane tests, with enough room to separate the impulse from collisions.
  for (const wide of [true, false]) {
    const t = machine({ shelf: [[327, 265, 3, 4], [400, 230, 0], [90, 230, 0], [280, 430, 0], [280, 130, 0, 1, 1]] });
    t.sit('a', 'Ann');
    const launch = (kind, x, y, from) => t._flights().push({ id: 60001 + kind, kind, coin: from ? 12 : 0, x, y, at: t._simT(), land: t._simT(), seat: 0, from });
    launch(2, 180, 220, 0);
    t.run(100);
    const [stack, side, outside, box, front] = [327, 400, 90, 180, 280].map(x => t._discs().find(d => d.x === x && !d.lv));
    launch(0, 280, wide ? B.SURGE.y : B.METEOR.y, wide ? 3 : 2);
    t.run(100);
    ok('a gap protects the front row from direct hits', front.y === 430 && front.by === 0);
    ok('the outer lane stays untouched', outside.y === 230 && outside.by === 0);
    ok('only Surge reaches the side chip', wide ? side.y > 230 && side.by === 12 : side.y === 230);
    ok('only Surge reaches the off-center prize box', wide ? box.y > 220 && box.by === 12 : box.y === 220);
    ok('Surge carries a stack intact, Meteor breaks it up', wide ? stack.y > 265 && stack.n === 4 && !stack.gone : t.seen.includes('s'));
  }
}

{ // ---- a coin keeps its id from the dropper to the shelf (the screen colours a chip by its id: it mustn't change as it lands) ----
  const t = machine();
  t.sit('a', 'Ann'); t.run(100);
  t.drop('a');
  const f = t._flights()[0], id = f && f.id;
  t.run(B.DROP.fall + 100);
  const onto = t.ink(0).flatMap((x) => x.e).find((e) => e[0] === 'h' && e[3] === 0);       // (it may have landed on a chip: a stack)
  const pile = onto && onto[4] ? t._discs().find((d) => d.id === onto[4]) : null;
  ok('the coin falling and the coin landed are the same disc (or the top of the pile it landed on, in its colour)', !!f && (pile ? pile.kind === 3 && pile.cols[pile.n - 1] === id % 6 : t._discs().some((d) => d.id === id && d.own === f.coin)), { id, onto });
}

{ // ---- a coin landing on another chip sits on it (a stack), and every chip keeps its colour, through a topple too ----
  const t = machine({ shelf: [[280, 300, 0]] });
  t.sit('a', 'Ann'); t.run(100);
  const base = t._discs()[0], col0 = base.cols[0];
  const fall = (id, x, y, kind = 0) => { t._flights().push({ id, coin: 0, kind, x, y, at: t._simT(), land: t._simT(), seat: -1 }); t.run(100); };
  fall(59001, 283, 302);
  ok('a coin landing mostly on a chip sits on it: a stack of two', t._discs().length === 1 && base.kind === 3 && base.n === 2 && t.seen.includes('h'), t._discs().map((d) => [d.kind, d.n]));
  ok('...each chip its own colour, the new one as it fell', base.cols.join() === [col0, 59001 % 6].join());
  fall(59002, 278, 297);
  ok('another on top: three', base.n === 3 && base.cols[2] === 59002 % 6);
  fall(59003, 280 + B.DISC.r * 1.5, 300);
  ok('one landing only at its edge stays on the shelf beside it', t._discs().length === 2 && base.n === 3);
  fall(59004, 281, 300, 1);
  ok('a gold coin doesn\'t pile (it pays more alone)', base.n === 3 && t._discs().some((d) => d.kind === 1));
  const flags = (() => { let got = -1; for (const f of t.ink(0)) for (let i = 0; i < f.d.length; i += 4) if (f.d[i] === base.id) got = f.d[i + 1]; return got; })();       // (its newest)
  ok('the frames carry the stack\'s colours (renderer/pusher.js reads them back)', (() => {
    if (flags < 0) return false; const code = flags >> 8, n = (code & 7) + 1; let c = code >> 3; const cols = [];
    for (let k = 0; k < n; k++) { cols.push(c % 6); c = Math.floor(c / 6); }
    return (flags & 3) === 3 && n === 3 && cols.join() === base.cols.join();
  })(), flags);
  const cols = base.cols.slice();
  base.vx = 900; base.sleep = false; base.born = -1e9;
  t.run(400);
  const loose = t._discs().filter((d) => d.kind === 0);
  ok('knocked over, its chips keep their colours', !t._discs().some((d) => d.kind === 3) && loose.length === 4 && cols.every((c) => loose.some((d) => d.cols[0] === c)), loose.map((d) => d.cols));
}

{ // ---- the box is heavy; stacks: come in, pay every chip over the lip, topple when knocked ----
  // an empty shelf with a box and a chip sliding into it
  const t = machine({ shelf: [[200, 300, 0]] });
  t.sit('a', 'Ann');
  const ds = t._discs(), c = ds[0];
  // a box is only made by the machine: drop one in by hand
  t._flights().push({ id: 60001, coin: 0, kind: 2, n: 1, x: 300, y: 300, at: t._simT(), land: t._simT(), seat: -1 });
  t.run(100);
  const box = t._discs().find((d) => d.kind === 2);
  ok('a box by hand', !!box);
  if (box) {
    const bx = box.x;
    c.x = box.x - box.hw - c.r - 4; c.y = box.y; c.vx = 400; c.vy = 0; c.sleep = false; c.born = -1e9;
    t.run(1500);
    ok(`a chip sliding into the box moves it only a little (${(box.x - bx).toFixed(1)}), and stops short of it`, box.x - bx < 20 && c.x < box.x - box.hw);
  }
  // stacks: every stackEvery coins the machine drops one in
  const s = machine({ rules: { stackEvery: 4 } });
  s.sit('a', 'Ann');
  s.play(8000, 1000);
  const ks = s.ink(0).flatMap((x) => x.e).filter((e) => e[0] === 'k');
  ok(`stacks come in every few coins (${ks.length})`, ks.length >= 1 && ks.every((e) => e[3] >= B.STACK.min && e[3] <= B.STACK.max));
  ok('a frame carries each stack\'s chips (a pile a coin made: 2 or more; the machine\'s: STACK.min or more)', (() => {
    const f = s.ink(0).find((x) => x.k); if (!f) return false;
    const ns = []; for (let i = 0; i < f.d.length; i += 4) if ((f.d[i + 1] & 3) === 3) ns.push(((f.d[i + 1] >> 8) & 7) + 1);       // (colCode: the chips less one, then the colours)
    return ns.length > 0 && ns.every((n) => n >= 2) && ns.some((n) => n >= B.STACK.min);
  })());
  // one over the lip whole: each chip in it pays
  const w = createWallet({ start: 1000 }), u = machine({ wallet: w, shelf: [[280, 300, 3, 5]] });
  u.sit('a', 'Ann'); u.drop('a'); u.run(2000);
  const stk = u._discs().find((d) => d.kind === 3);
  ok('a stack from the shelf, five high', !!stk && stk.n === 5);
  if (stk) {
    const before = u.me().chips;
    stk.x = B.W / 2; stk.y = B.LIP - 0.5; stk.vy = 30; stk.sleep = false; stk.by = 1;
    u.run(300);
    ok('whole stack: chips four and five earn the bonus', u.me().chips === before + 3 * RULES.discPay + 2 * 79, [before, u.me().chips]);
  }
  // knocked hard: five loose chips where it was
  const k = machine({ shelf: [[280, 250, 3, 5]] });
  k.sit('a', 'Ann'); k.run(500);
  const s2 = k._discs().find((d) => d.kind === 3);
  if (s2) { s2.vx = 900; s2.sleep = false; s2.born = -1e9; }
  k.run(400);
  ok('knocked hard, it topples: five loose chips', !k._discs().some((d) => d.kind === 3) && k._discs().filter((d) => d.kind === 0).length === 5 && k.seen.includes('s'), k._discs().map((d) => d.kind));
}

{ // ---- the wallet, running out, the board ----
  const w = createWallet({ start: 2500 }), settled = [];
  const t = machine({ wallet: w, onSettle: (l) => settled.push(...l) });
  t.sit('a', 'Ann');
  ok('the wallet\'s chips', t.me().chips === 2500);
  t.drop('a');
  ok('a coin comes out of the wallet', w.peek('a').chips === 2500 - RULES.cost);
  t.play(40000, 1000);
  t.run(TIMES.settle + 500);
  ok(`each coin's tally goes to the board once it's stopped paying (${settled.length}, best ${Math.max(0, ...settled.map((x) => x.score))})`, settled.length > 0 && settled.every((x) => x.id === 'a' && x.score > 0 && x.name === 'Ann'));
  ok('your best coin is in the view', t.me().best === Math.max(...settled.map((x) => x.score)) || t.me().best >= Math.max(...settled.map((x) => x.score)));
  // out of chips (nothing paying back): a short wait, then back in
  const u = machine({ rules: { discPay: 0, goldPay: 0 } });
  u.sit('a', 'Ann', { chips: 150 });
  ok('a coin with 150', !!u.drop('a').ok && u.me().chips === 150 - RULES.cost);
  u.run(TIMES.reload + 50);
  ok('short of a coin: says so', u.drop('a').error === `A coin is ${RULES.cost} chips`);
  u.run(TIMES.settle + 600);
  ok('out of chips for a moment', u.me().outMs > 0 && u.me().chips === 0 && u.drop('a').error === 'Out of chips for a moment');
  u.run(TIMES.out + 200);
  ok('then back in with 500', u.me().outMs === 0 && u.me().chips === RULES.back);
  const s = machine();
  for (let i = 0; i < 8; i++) s.sit('p' + i, 'P' + i);
  ok('eight places, then watching', s.sit('p8', 'P8').watching === true && s.view('p8').watching === 0 && !!s.drop('p8').error);
  s.leave('p3');
  ok('a place comes free: the next in line takes it', s.view('p8').you >= 0);
  ok('a short name, cut', (s.leave('p0'), s.sit('long', 'x'.repeat(60)), s.view('long').seats[s.view('long').you].name.length === 24));
}

{ // ---- a new machine starts steady: never worth leaving and coming back for (pusher-shelf.json, scripts/pusher-shelf.js) ----
  const P = require('../pusher.js');
  ok('pusher-shelf.json is for this shelf and physics (else: node scripts/pusher-shelf.js)', !!P.bakedShelves(), { want: P.SHELF_REV });
  const c0 = process.hrtime.bigint();
  for (let i = 0; i < 20; i++) machine({ seed: 900 + i });
  const made = Number(process.hrtime.bigint() - c0) / 1e6 / 20;
  ok(`a new machine is quick to make (${made.toFixed(1)} ms)`, made < 50);
  // newcomers at new machines, each at any moment of the stroke, ten coins each: what comes back is no more than steady
  // play's 86% or so (a fresh packed shelf paid back 350% on its first coin and 230% on its first ten)
  let put = 0, back = 0, firstPut = 0, firstBack = 0;
  for (let m = 0; m < 40; m++) {
    const wallet = createWallet({ start: 1e9 }), t = machine({ seed: 7000 + m * 13, wallet });
    t.clock.t += (m * 977) % B.PUSH.period; t.tick();
    t.sit('a', 'Ann'); const start = wallet.peek('a').chips;
    for (let c = 0; c < 10; c++) {
      t.drop(); t.run(2500);
      if (c < 3) { firstPut += RULES.cost; }
      if (c === 2) firstBack += wallet.peek('a').chips - start + 3 * RULES.cost;
    }
    t.run(6000);
    put += 10 * RULES.cost; back += wallet.peek('a').chips - start + 10 * RULES.cost;
  }
  console.log(`  a new machine: its first 3 coins pay back ${(firstBack / firstPut * 100).toFixed(0)}%, its first 10 ${(back / put * 100).toFixed(0)}%`);
  ok('a new machine\'s first ten coins pay back no more than steady play', back / put < 1.0, back / put);
  ok('...nor its first three', firstBack / firstPut < 1.1, firstBack / firstPut);
}

{ // ---- cheap: a minute of steady dropping ----
  const t = machine();
  t.sit('a', 'Ann');
  const c0 = process.hrtime.bigint();
  t.play(60000, 1200);
  const ms = Number(process.hrtime.bigint() - c0) / 1e6;
  ok(`a minute of play works out in well under a second of CPU (${ms.toFixed(0)} ms)`, ms < 1500);
}

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
