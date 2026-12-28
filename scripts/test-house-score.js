// electron scripts/test-house-score.js [optional stereo PCM output path] [--transition | --audience]
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDirector, tension } = require('../house-score');

function checkViews() {
  const events = [], director = createDirector(c => events.push(c));
  const wheel = (seq, net, hp = 200000) => director.update('roulette', {
    phase: 'done', house: { hp, max: 200000, seq, net },
  });
  wheel(1, 42);
  assert.equal(events.at(-1).result, '');
  director.update('roulette', { phase: 'spinning' });
  assert.equal(events.at(-1).level, 2);
  wheel(2, -40);
  wheel(2, -40);
  assert.equal(events.length, 3);
  assert.equal(events.at(-1).result, 'loss');
  wheel(3, 100, 15000);
  assert.equal(events.at(-1).fear, 3);
  assert.equal(events.at(-1).result, 'win');
  wheel(4, undefined, 15000);
  assert.equal(events.length, 4);
  wheel(5, 15000, 0);
  assert.equal(events.at(-1).result, 'defeat');
  assert.equal(director.snapshot().result, '');
  director.update('blackjack', { phase: 'dealer' });
  wheel(6, 12);
  assert.equal(events.at(-1).game, 'blackjack');
  director.update('blackjack', null);
  assert.equal(events.at(-1).game, 'roulette');
  assert.equal(events.at(-1).result, '');
  director.update('roulette', null);
  assert.equal(events.at(-1), null);
  const seat = { game: { state: 'play', picked: [1,2,3,4] }, card: { cells: [2,null,2] }, go: { state: 'choose' } };
  for (const game of ['scratch', 'stacker', 'mines']) assert.equal(tension(game, { seats: [seat], you: 0 }), 2);
  assert.equal(tension('crane', { step: 'up', play: { holding: 0 } }), 2);
  assert.equal(tension('poker', { phase: 'river' }), 2);
  assert.equal(tension('pachinko', { spin: { spinning: [0,0,1], reach: true } }), 2);
  assert.equal(tension('derby', { phase: 'racing', stretch: true }), 2);
  assert.equal(tension('pusher', { drops: 1, readyMs: 300 }), 1);
}

function checkPacing() {
  function session(game, cost) {
    let ms = 0, seq = 0;
    const results = [];
    const director = createDirector(c => { if (c?.result) results.push(c.result); }, () => ms);
    const view = { cost, you: 0, seats: [{ won: 0 }], house: { hp: 200000, max: 200000 } };
    const show = () => director.update(game, view);
    show();
    function settle(net, elapsed = 1000) {
      ms += elapsed;
      Object.assign(view.house, { seq: ++seq, net });
      show();
      show(); // Repeated views cannot advance a streak.
    }
    const misses = n => { for (let i = 0; i < n; i++) settle(-cost); };
    return { settle, misses, results, view, show };
  }
  const shelf = session('pusher', 100);
  for (let i = 0; i < 10; i++) { shelf.misses(7); shelf.settle(-25); }
  shelf.misses(7);
  shelf.view.seats[0].won += 75;
  shelf.show();
  shelf.misses(7);
  assert.deepEqual(shelf.results, []);
  shelf.misses(1);
  shelf.misses(70);
  assert.deepEqual(shelf.results, ['loss']);
  shelf.settle(300);
  shelf.settle(75);
  assert.deepEqual(shelf.results, ['loss', 'win']);
  shelf.misses(15);
  assert.deepEqual(shelf.results, ['loss', 'win', 'loss']);
  shelf.view.house.hp = 0;
  shelf.show();
  assert.equal(shelf.results.at(-1), 'defeat');

  const balls = session('pachinko', 25);
  balls.misses(15);
  balls.settle(-25, 15000);
  balls.misses(14);
  assert.deepEqual(balls.results, []);
  balls.misses(1);
  assert.deepEqual(balls.results, ['loss']);
  for (const game of ['scratch', 'crane']) {
    const s = session(game, 100);
    s.misses(1);
    assert.deepEqual(s.results, []);
    s.misses(12);
    assert.deepEqual(s.results, ['loss']);
  }
  for (const game of ['mines','stacker','blackjack','roulette','poker','derby']) {
    const s = session(game, 100);
    s.misses(3);
    s.settle(100);
    s.settle(-100, 30000);
    assert.deepEqual(s.results, ['loss','win','loss']);
  }
}

async function render(exportPCM, transition, audience) {
  const rate = 44100, duration = audience ? 39 : transition ? 14 : 54;
  const ctx = new OfflineAudioContext(2, rate * duration, rate);
  // Drive the same lookahead scheduler with a virtual transport.
  // Wall-clock cleanup must not disconnect the graph mid-render.
  const later = window.setTimeout;
  window.setTimeout = () => 0;
  let time = 0, active = false;
  const beats = [];
  const clock = new Proxy(ctx, { get(target, key) {
    if (key === 'currentTime') return time;
    // Only the kick uses an unmodified sine oscillator. Check its scheduled
    // onsets, independent of the volume envelope and the noise in the mix.
    if (key === 'createOscillator') return () => {
      const node = target.createOscillator(), start = node.start.bind(node);
      node.start = t => {
        if (node.type === 'sine') beats.push(t);
        start(t);
      };
      return node;
    };
    const value = target[key];
    return typeof value === 'function' ? value.bind(target) : value;
  } });
  const score = window.createHouseMusic(clock, ctx.destination, on => { active = on; });
  const timeline = audience ? [
    [0,'pusher',0], [3,'pusher',0,'win'], [10,'pusher',0,'win'],
    [15,'poker',0], [17,'poker',2], [20,'poker',0,'win'], [27,'poker',0,'defeat'],
  ] : transition ? [
    [0,'pusher',0], [5.12,'pusher',0,'win'],
  ] : [
    [0,'blackjack',0], [16.4,'blackjack',1], [18.5,'blackjack',2], [20.55,'blackjack',0,'loss'],
    [25,'roulette',0], [32.35,'roulette',2], [36.1,'roulette',0,'win'], [40,'roulette',1,'',3],
    [43.15,'roulette',0,'defeat'],
  ];
  const effects = [
    [1,'cpDrop'], [2,'cpPay'], [3,'cpGold','clap'], [4,'cpGold'],
    [10,'cpToken','cheer'], [17,'pkAllIn','gasp'], [20,'pkBig','cheer'], [27,'bjOvation'],
  ];
  const fx = window.driftSfx;
  const react = fx.createAudience(), room = audience && fx.chain(ctx);
  if (react(ctx, ctx.destination, ['cpToken'], 0, 0)) throw Error('Muted audience');
  const probe = fx.createAudience(), silent = ctx.createGain();
  if (probe(ctx, silent, ['cpGold','cpToken'], 0, .5) !== 'cheer') throw Error('Prize priority');
  if (probe(ctx, silent, ['scPair'], 7, .5) !== 'gasp' ||
      probe(ctx, silent, ['scPair'], 9, .5)) throw Error('Breath cooldown');
  let index = 0, cue;
  for (let frame = 0; frame < duration * 25; frame++) {
    time = frame / 25;
    if (timeline[index]?.[0] <= time) {
      const [,game,level,result,fear] = timeline[index++];
      cue = { game, level, result, fear, id: result ? index : 0 };
    }
    score(cue);
    if (audience && effects[0]?.[0] <= time) {
      const [,name,expected] = effects.shift();
      if (!fx.names.includes(name)) throw Error('Missing effect ' + name);
      const beat = score.beat();
      if (!(beat.wait >= 0 && beat.wait < beat.period)) throw Error('Invalid beat');
      if (react(ctx, room, [name], time, .49, beat) !== expected) throw Error('Reaction for ' + name);
      fx.play(ctx, room, name, time, .49);
    }
  }
  if (!active) throw Error('No band');
  const sections = audience ? [[0,15,108],[15,39,82]] : transition ? [[0,14,108]] : [[0,25,102],[25,54,112]];
  for (const [from,to,bpm] of sections) {
    // Allow the outgoing band's lookahead to ring under the next table.
    const times = beats.filter(t => t > from + .2 && t < to);
    if (times.length < (to-from)*bpm/60 - 2) throw Error('Missing beats');
    for (let i = 1; i < times.length; i++) {
      if (Math.abs(times[i] - times[i-1] - 60/bpm) > .00001)
        throw Error('Beat moved at ' + times[i]);
    }
  }
  score(null);
  if (active) throw Error('Band still active');
  window.setTimeout = later;
  const audio = await ctx.startRendering();
  const samples = exportPCM && new Int16Array(audio.length * 2);
  let peak = 0, quietest = Infinity;
  for (let channel = 0; channel < 2; channel++) {
    const data = audio.getChannelData(channel);
    let energy = 0;
    for (let i = 0; i < data.length; i++) {
      const x = data[i];
      peak = Math.max(peak, Math.abs(x));
      energy += x*x;
      if ((i+1) % rate === 0) { quietest = Math.min(quietest, Math.sqrt(energy / rate)); energy = 0; }
      if (samples) samples[2*i + channel] = x * 32767;
    }
  }
  return { peak, quietest, samples };
}

app.whenReady().then(async () => {
  checkViews();
  checkPacing();
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const run = code => win.webContents.executeJavaScript(code);
  for (const file of ['house-music.js','sfx-pusher.js','sfx.js'])
    await run(fs.readFileSync(path.join(__dirname, '../renderer', file), 'utf8'));
  const output = process.argv.slice(2).find(arg => !arg.startsWith('--'));
  const args = [!!output, process.argv.includes('--transition'), process.argv.includes('--audience')];
  const { peak, quietest, samples } = await run('(' + render + ')(' + args.join(',') + ')');
  assert(peak < .95 && quietest > .005, JSON.stringify({peak, quietest}));
  if (output) fs.writeFileSync(output, Buffer.from(samples.buffer));
  console.log('House score passed', { peak, quietest });
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
