// node scripts/test-game-autoplay.js
// Advance each exhibition for ten minutes, including refills and rematches.
// Scene Slots lives in the renderer and is covered by test-game-ui.js --autoplay.
const assert = require('node:assert/strict');
const { createDemo } = require('../game-autoplay');

const progress = {
  blackjack: v => v.round,
  roulette: v => v.round,
  poker: v => v.hand,
  sketch: v => v.inkRev,
  derby: v => v.race,
  pulse: v => v.round?.n || 0,
  pachinko: (_, s) => s.fired,
  crane: (_, s) => s.tries,
  pusher: (_, s) => s.dropped,
  stacker: (_, s) => s.go?.n || 0,
  scratch: (_, s) => s.card?.n || 0,
  mines: (_, s) => s.game?.n || 0,
};

for (const [game, count] of Object.entries(progress)) {
  let now = 100000;
  const demo = createDemo(game, () => now);
  let v, halfway, frames = 0, lastRev, offset = 0, lastAim;
  for (const end = now + 600000; now < end; now += demo.interval) {
    const update = demo.tick();
    v = update.v || v;
    assert.ok(v.you >= 0, game + ' missing player');
    if (game === 'pulse' && v.aim) {
      const p = v.round?.players.find(player => player.id === 'drift-demo');
      if (p?.alive) {
        const k = [v.round.n, p.activeIdx, p.activeBonus].join(':');
        if (lastAim?.k === k) assert.deepEqual([v.aim.col, v.aim.rot], [lastAim.col, lastAim.rot], 'pulse aim changed mid-drop');
        else lastAim = { k, col: v.aim.col, rot: v.aim.rot };
      }
    }
    if (update.ink) {
      const { rev, from, list } = update.ink;
      if (rev !== lastRev) { lastRev = rev; offset = 0; }
      assert.equal(from, offset, game + ' missing animation frames');
      offset += list.length;
      frames += list.length;
    }
    if (now >= end - 300000 && halfway === undefined) halfway = count(v, v.seats?.[v.you]);
  }
  const final = count(v, v.seats?.[v.you]);
  assert.ok(halfway > 0 && final > halfway, game + ' stalled at ' + final);
  if (['crane', 'pachinko', 'pusher', 'sketch'].includes(game)) assert.ok(frames > 100, game + ' missing animation');
  console.log('ok', game, halfway, '->', final);
}
