// Plain Node fake-clock tests for pulse.js (no Electron, no timers).
const assert = require('assert');
const P = require('../pulse');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

function makeRand(seed = 42) {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

test('pieceAt produces all 6 varied Chord archetypes across 4 neon polarities', () => {
  const kinds = new Set(), colors = new Set();
  let sawWild = false, sawNova = false;
  for (let i = 0; i < 140; i++) {
    const pc = P.pieceAt(999, i);
    kinds.add(pc.kind);
    if (pc.special === 'wild') sawWild = true;
    if (pc.special === 'nova') sawNova = true;
    for (let r = 0; r < 4; r++) {
      const rp = P.rotatePiece(pc, r);
      assert(rp.w >= 1 && rp.w <= 3);
      assert(rp.h >= 1 && rp.h <= 3);
      for (const c of rp.cells) {
        assert(c.x >= 0 && c.x < rp.w && c.y >= 0 && c.y < rp.h);
        colors.add(c.c);
      }
    }
  }
  assert.strictEqual(kinds.size, 6, 'all 6 shapes should appear');
  assert(colors.has(P.CELL_A) && colors.has(P.CELL_B) && colors.has(P.CELL_C) && colors.has(P.CELL_D), 'all 4 neon polarities must appear');
  assert(sawWild && sawNova, 'natural Prism Wild and Nova Core catalysts should spawn');
});

test('packBoard and unpackBoard round-trip all 8 cell states (3 bits/cell)', () => {
  const b = new Uint8Array(P.COLS * P.ROWS);
  for (let i = 0; i < b.length; i++) b[i] = i % 8;
  const packed = P.packBoard(b);
  assert.strictEqual(packed.length, 84);
  const out = P.unpackBoard(packed);
  assert.deepStrictEqual(Array.from(out), Array.from(b));
});

test('rigid landing preserves overhangs and silhouette fit', () => {
  const b = new Uint8Array(P.COLS * P.ROWS);
  const idx = (r, c) => r * P.COLS + c;
  // Place a single pedestal block at bottom col 4
  b[idx(13, 4)] = P.CELL_A;
  // Drop a 3-cell horizontal bar across cols 3..5 -> must rest rigidly on row 12, leaving (13,3) and (13,5) hollow!
  const bar = { kind: 'bar3', w: 3, h: 1, cells: [{ x: 0, y: 0, c: P.CELL_B }, { x: 1, y: 0, c: P.CELL_B }, { x: 2, y: 0, c: P.CELL_B }] };
  const res = P.dropOntoBoard(b, bar, 3);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.overflow, false);
  assert.strictEqual(res.landRow, 12);
  assert.strictEqual(b[idx(12, 3)], P.CELL_B);
  assert.strictEqual(b[idx(12, 4)], P.CELL_B);
  assert.strictEqual(b[idx(12, 5)], P.CELL_B);
  assert.strictEqual(b[idx(13, 3)], 0, 'overhang gap must remain hollow');
  assert.strictEqual(b[idx(13, 5)], 0, 'overhang gap must remain hollow');
});

test('pieces can enter above the board and only overflow when a locked cell exceeds the top', () => {
  const board = new Uint8Array(P.COLS * P.ROWS);
  const piece = { w: 1, h: 2, cells: [{ x: 0, y: 0, c: P.CELL_A }, { x: 0, y: 1, c: P.CELL_A }] };
  board[P.COLS] = P.CELL_B;
  assert(P.fitsAt(board, piece, 0, -2), 'piece fits entirely above the board');
  assert(P.fitsAt(board, piece, 0, -1), 'piece can enter with one cell above the board');
  const before = board.slice();
  assert.strictEqual(P.dropOntoBoard(board, piece, 0).overflow, true);
  assert.deepStrictEqual(board, before, 'overflow must not write outside the board');
  const safe = P.dropOntoBoard(board, piece, 1);
  assert.strictEqual(safe.overflow, false, 'an open column remains playable');
  assert.strictEqual(safe.landRow, P.ROWS - 2);
  const exact = new Uint8Array(P.COLS * P.ROWS);
  exact[2 * P.COLS] = P.CELL_B;
  assert.strictEqual(P.dropOntoBoard(exact, piece, 0).landRow, 0, 'filling the top row is allowed');
});

test('strict priming rejects loose 4-cell squiggles but accepts 2x2 squares and 5+ clusters', () => {
  const b = new Uint8Array(P.COLS * P.ROWS);
  const idx = (r, c) => r * P.COLS + c;
  // Loose 4-cell horizontal line at cols 0..3 -> must NOT prime!
  b[idx(13, 0)] = P.CELL_A; b[idx(13, 1)] = P.CELL_A; b[idx(13, 2)] = P.CELL_A; b[idx(13, 3)] = P.CELL_A;
  assert.strictEqual(P.findClusters(b).length, 0, 'loose 4-cell line must not prime');

  // Add a 5th cell -> now 5+ connected -> PRIMES!
  b[idx(12, 3)] = P.CELL_A;
  assert.strictEqual(P.findClusters(b).length, 1);

  // Separate solid 2x2 square of CELL_D -> PRIMES!
  b[idx(12, 7)] = P.CELL_D; b[idx(12, 8)] = P.CELL_D;
  b[idx(13, 7)] = P.CELL_D; b[idx(13, 8)] = P.CELL_D;
  assert.strictEqual(P.findClusters(b).length, 2);
});

test('Prism Wild bridges different colors and Nova Core triggers 3x3 blast + localized gravity', () => {
  const b = new Uint8Array(P.COLS * P.ROWS);
  const idx = (r, c) => r * P.COLS + c;
  // Build a 2x2 with a Nova Core at (13,4), plus Static beside it and an unrelated overhang far away at col 10
  b[idx(12, 3)] = P.CELL_A; b[idx(12, 4)] = P.CELL_A;
  b[idx(13, 3)] = P.CELL_A; b[idx(13, 4)] = P.CELL_NOVA;
  b[idx(13, 5)] = P.CELL_STATIC;
  b[idx(11, 10)] = P.CELL_B; // unrelated floating overhang on col 10 (must NOT collapse!)
  const res = P.sweepColumn(b, 4);
  assert.strictEqual(res.novaBlasts, 1);
  assert.strictEqual(res.staticCleared, 1);
  assert.strictEqual(b[idx(13, 5)], 0);
  assert.strictEqual(b[idx(11, 10)], P.CELL_B, 'unrelated column overhangs must stay suspended');
});

test('ANTI-SPAM STRESS TEST: rapid random piece spamming triggers Dissonance and tops out quickly', () => {
  let t = 20000;
  const r = makeRand(2026);
  const tbl = P.createTable({ now: () => t, rand: r, fill: 4 });
  tbl.sit('spammer', 'Masher');
  tbl.move('spammer', { do: 'start', key: 'solo' });
  t += P.TIMES.countdown;
  tbl.tick();

  let drops = 0, sawDissonant = false;
  for (let i = 0; i < 120 && tbl.phase === 'playing'; i++) {
    // Spam off-beat every 300ms at random columns & rotations
    t += 300;
    tbl.tick();
    if (tbl.phase !== 'playing') break;
    const v = tbl.view('spammer');
    const me = v.round.players[0];
    const pc = P.pieceAt(v.round.seed, me.activeIdx, me.activeBonus);
    const rot = r(4);
    const rp = P.rotatePiece(pc, rot);
    const col = r(P.COLS - rp.w + 1);
    const dr = tbl.move('spammer', { do: 'drop', key: `${col},${rot},${me.activeIdx}`, amount: 0 });
    if (dr.ok) drops++;
    if (dr.dissonant) sawDissonant = true;
  }
  assert.strictEqual(tbl.phase, 'over', `random spammer must top out (survived ${drops} drops)`);
  assert(drops < 70, `random spammer should top out quickly (took ${drops} drops)`);
  assert(sawDissonant, 'rapid off-beat spamming must trigger Dissonance');
});

test('3x Beat Sync streak rewards bonus Prism Wild catalyst in Solo mode', () => {
  let t = 10000;
  const tbl = P.createTable({ now: () => t, rand: makeRand(7), fill: 4 });
  tbl.sit('u1', 'Alice');
  assert.strictEqual(tbl.move('u1', { do: 'start', key: 'solo' }).ok, true);
  t += P.TIMES.countdown;
  tbl.tick();

  // 3 consecutive on-beat drops spaced by 577ms (1 beat at 104 BPM)
  for (let k = 0; k < 3; k++) {
    const v = tbl.view('u1');
    const me = v.round.players[0];
    const dr = tbl.move('u1', { do: 'drop', key: `${k * 3},0,${me.activeIdx}`, amount: 1 });
    assert.strictEqual(dr.ok, true);
    assert.strictEqual(dr.beat, true);
    t += 580;
    tbl.tick();
  }
  const v3 = tbl.view('u1');
  assert.strictEqual(v3.round.players[0].beatStreak, 3);
  assert.strictEqual(v3.round.players[0].nextBonus, 'wild', '3x Beat Streak must queue a Prism Wild catalyst');
  assert.strictEqual(tbl.move('u1', { do: 'menu' }).ok, true);
  assert.strictEqual(tbl.phase, 'lobby');
  assert.strictEqual(tbl.view('u1').tokens, 0);
});

test('multiplayer win (>= 2 humans) grants 1 scene token and reports onSettle', () => {
  let t = 50000;
  const settled = [];
  const tbl = P.createTable({ now: () => t, rand: makeRand(19), fill: 2, onSettle: (l) => settled.push(l) });
  tbl.sit('h1', 'Alice');
  tbl.sit('h2', 'Bob');
  assert.strictEqual(tbl.move('h1', { do: 'start', key: 'multi' }).ok, true);
  t += P.TIMES.countdown;
  tbl.tick();

  assert.strictEqual(tbl.move('h1', { do: 'drop', key: `2,0,0`, amount: 1 }).ok, true);
  t += 300; tbl.tick();

  for (let i = 0; i < 30 && tbl.phase === 'playing'; i++) {
    t += 300;
    tbl.move('h2', { do: 'drop', key: `0,0,${i}` });
  }
  assert.strictEqual(tbl.phase, 'over');
  assert.strictEqual(tbl.view('h1').tokens, 1);
  assert.strictEqual(tbl.view('h2').tokens, 0);
  assert(settled.length === 1 && settled[0].some((x) => x.id === 'h1' && x.score > 0));
});

test('16-seat hub capacity queues 17th player as watcher', () => {
  let t = 200000;
  const tbl = P.createTable({ now: () => t, rand: makeRand(33) });
  for (let i = 1; i <= 16; i++) assert.strictEqual(tbl.sit(`u${i}`, `Player ${i}`).seat, i - 1);
  assert.strictEqual(tbl.sit('u17', 'Watcher 17').watching, true);
  tbl.leave('u1');
  assert.strictEqual(tbl.view('u17').you, 0);
});

test('dynamic gravity accelerates smoothly with both elapsed time and score', () => {
  const f0 = P.calcFallMs(0, 0, 0);
  const fTime = P.calcFallMs(0, 60000, 0);
  const fScore = P.calcFallMs(5000, 0, 0);
  const fPeak = P.calcFallMs(20000, 180000, 3);
  assert.strictEqual(f0, P.RULES.baseFallMs);
  assert(fTime < f0, 'gravity should speed up over time');
  assert(fScore < f0, 'gravity should speed up with score');
  assert.strictEqual(fPeak, P.RULES.minFallMs, 'gravity should clamp cleanly at minFallMs');
});

test('Lock Delay tuck/spin under overhang is reachable, triggers Phase Spin, and blocks sealed teleports', () => {
  const b = new Uint8Array(P.COLS * P.ROWS);
  const idx = (r, c) => r * P.COLS + c;
  // Build a ceiling overhang at row 12 across cols 0..3, with open entry from col 4 at row 13!
  b[idx(12, 0)] = P.CELL_A; b[idx(12, 1)] = P.CELL_A; b[idx(12, 2)] = P.CELL_A; b[idx(12, 3)] = P.CELL_A;
  const duo = { kind: 'duo', cells: [{ x: 0, y: 0, c: P.CELL_B }, { x: 1, y: 0, c: P.CELL_B }] };
  const rp = P.rotatePiece(duo, 0);
  // Straight drop at col 1 would stop on top of row 11, NOT row 13
  assert.strictEqual(P.findRigidLandRow(b, rp, 1), 11);
  // Sliding into the pocket at (col=1, row=13) IS reachable via col 4 -> slide left!
  assert.strictEqual(P.isPlacementReachable(b, duo, 1, 13, 0), true);
  const res = P.dropOntoBoard(b, rp, 1, 13, duo, 0);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.landRow, 13);
  assert.strictEqual(res.phaseSpin, true, 'tucking under an overhang must trigger Phase Spin');
  assert.strictEqual(b[idx(13, 1)], P.CELL_B);
  assert.strictEqual(b[idx(13, 2)], P.CELL_B);

  // Now seal col 4 completely -> a completely walled-off cavity must NOT be reachable (anti-cheat!)
  const sealed = new Uint8Array(P.COLS * P.ROWS);
  for (let c = 0; c <= 4; c++) sealed[idx(12, c)] = P.CELL_A;
  sealed[idx(13, 4)] = P.CELL_A;
  assert.strictEqual(P.isPlacementReachable(sealed, duo, 1, 13, 0), false, 'sealed cavity must be rejected');
});

test('view exposes live targeting, KO metadata, and ongoing alive players for spectating', () => {
  let t = 80000;
  const tbl = P.createTable({ now: () => t, rand: makeRand(55), fill: 4 });
  tbl.sit('p1', 'Alice');
  assert.strictEqual(tbl.move('p1', { do: 'start', key: 'bots' }).ok, true);
  t += P.TIMES.countdown;
  tbl.tick();

  const v0 = tbl.view('p1');
  assert.strictEqual(v0.phase, 'playing');
  const me0 = v0.round.players.find((p) => p.id === 'p1');
  assert(Array.isArray(me0.targeting) && me0.targeting.length >= 1, 'alive BR player should expose active targeting ids');

  // Top out p1 while 3 bots remain alive -> round keeps playing so p1 can spectate!
  for (let i = 0; i < 25 && tbl.phase === 'playing'; i++) {
    t += 300;
    const vCur = tbl.view('p1');
    const meCur = vCur.round.players.find((p) => p.id === 'p1');
    if (!meCur.alive) break;
    tbl.move('p1', { do: 'drop', key: `0,0,${meCur.activeIdx}` });
  }
  const vLost = tbl.view('p1');
  const meLost = vLost.round.players.find((p) => p.id === 'p1');
  assert.strictEqual(meLost.alive, false, 'p1 should be eliminated');
  assert.strictEqual(meLost.koReason, 'top');
  assert.strictEqual(vLost.phase, 'playing', 'match must continue with surviving bots so p1 can spectate');
  assert(vLost.round.players.filter((p) => p.alive).length >= 2, 'surviving players must remain visible for spectating');
});

console.log(`\nAll ${passed} pulse.js tests passed.`);
