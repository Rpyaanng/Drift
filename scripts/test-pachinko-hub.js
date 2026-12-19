// Local multiplayer integration test. Run with node scripts/test-pachinko-hub.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const createChat = require('../chat');
const { BOARD, RULES } = require('../pachinko');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-pa-hub-'));
let hub;
function player(i) {
  const name = 'Player' + i, frames = new Map();
  let view;
  const chat = createChat({
    dir: path.join(root, name), addrs: () => ['127.0.0.1'], changed: () => {},
    wallet: () => ({ chips: 5000 + i, outUntil: 0 }),
    event(_, m) {
      if (m.g !== 'pachinko') return;
      if (m.t === 'game-view') view = m.v;
      if (m.t === 'game-ink') m.list.forEach((f, k) => frames.set(m.from + k, f));
    },
  });
  chat.setName(name);
  const send = (op, m) => chat.game(hub, { t: 'game-' + op, g: 'pachinko', m });
  return { chat, frames, send, get v() { return view; },
    move: (action, amount) => send('move', { do: action, amount }),
    connected: () => chat.info().hubs.some((h) => h.id === hub && h.status === 'connected') };
}
async function until(check, message, timeout = 10000) {
  const end = Date.now() + timeout;
  while (!check()) {
    assert(Date.now() < end, message);
    await wait(40);
  }
}
async function run() {
  const all = Array.from({ length: RULES.seats + 1 }, (_, i) => player(i));
  const host = all[0], seated = all.slice(0, -1), late = all.at(-1), leaver = seated.at(-1);
  try {
    for (const p of all) await p.chat.start();
    hub = (await host.chat.host({ name: 'Pachinko test', internet: false })).hosting.id;
    await until(host.connected, 'host failed to connect');
    const { code } = await host.chat.invite(hub);
    for (const p of all.slice(1)) await p.chat.join(code);
    await until(() => all.every((p) => p.connected()), 'clients failed to connect');
    for (const p of seated) assert(!(await p.send('sit')).error);
    await until(() => seated.every((p) => p.v?.seats.every(Boolean)), 'full room');
    assert.equal(new Set(seated.map((p) => p.v.you)).size, RULES.seats);
    for (const [i, p] of seated.entries()) {
      assert.equal(p.v.board, BOARD.rev);
      assert.equal(p.v.seats[p.v.you].chips, 5000 + i);
      assert(!(await p.move('hold', 50 + i * 3)).error);
    }
    await until(() => host.frames.size > 75, 'moving board');
    assert((await late.send('sit')).watching);
    await until(() => late.frames.size > 45, 'late joiner got live updates');
    assert(late.frames.keys().next().value > 0);
    assert((await late.move('nudge', 1)).error);
    const pushed = await Promise.all(seated.map((p, i) => p.move('nudge', i % 2 ? -1 : 1)));
    assert(pushed.every((r) => !r.error), JSON.stringify(pushed));
    assert.match((await host.move('nudge', -1)).error, /recharging/);
    await until(() => all.every((p) => p.v.seats.every((s) => s.nudgeLeft > 0)), 'cooldowns');
    await until(() => host.frames.size > 270, 'sustained play');
    const frames = [...host.frames.values()], events = frames.flatMap((f) => f.e);
    assert.equal(new Set(events.filter((e) => e[0] === 'j').map((e) => e[1])).size, RULES.seats);
    const end = host.frames.size - 5;
    for (const p of all) {
      await until(() => p.frames.has(end), 'stream stalled');
      for (let k = end - 120; k <= end; k++) assert.deepEqual(p.frames.get(k), host.frames.get(k));
    }
    console.log('All nine clients agree on 121 consecutive frames, including ball ownership and effects.');
    const seat = leaver.v.you;
    await leaver.chat.stop();
    await until(() => host.v.seats[seat]?.left && !host.v.seats[seat].holding, 'disconnect releases handle');
    await until(() => late.v.you === seat, 'queue promotion after remaining balls settle', 19000);
    assert.equal(late.v.seats[seat].chips, 5000 + RULES.seats);
    assert.equal(late.v.seats[seat].best, 0);
    assert(!(await late.move('hold', 60)).error);
    await until(() => host.v.seats[seat]?.fired > 1, 'replacement player firing');
    const active = all.filter((p) => p !== leaver);
    await Promise.all(active.map((p) => p.move('let go')));
    await until(() => active.every((p) => p.v.seats.every((s) => !s.holding && !s.flying)), 'all balls settled', 19000);
    for (const p of active) {
      assert.equal(p.v.wallet.chips, p.v.seats[p.v.you].chips);
      assert.deepEqual(p.v.tulips, host.v.tulips);
      assert.deepEqual(p.v.seats.map((s) => [s.chips, s.best, s.won]), host.v.seats.map((s) => [s.chips, s.best, s.won]));
    }
    console.log('Disconnect, queue promotion, replacement play and individual wallets passed.');
  } finally {
    for (const p of all.reverse()) await p.chat.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
}
run().catch((err) => { console.error(err); process.exitCode = 1; });
