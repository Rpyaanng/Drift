// node scripts/test-music-maker.js — hidden Electron, muted output, temporary settings.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const MusicLoop = require('../renderer/music-loop');

function checkMix() {
  const { rows, barSize, clean, inspect, mixNotes } = MusicLoop;
  const base = clean({ sustain: 100 });
  assert.equal(clean().bpm, 54);
  assert.equal(clean().sustain, 75);
  assert.equal(clean({ bpm: 20 }).bpm, 30);
  assert.equal(clean({ bpm: 200 }).bpm, 200);
  assert.equal(clean({ bpm: 999 }).bpm, 240);
  assert.equal(clean({ bpm: 72, sustain: 40 }).bpm, 72);
  // 404 drums & FX mask cleaning and helpers
  assert.equal(clean().drums, MusicLoop.emptyDrums);
  assert.equal(clean().fx, MusicLoop.emptyFx);
  const withKickHat = MusicLoop.setBit(MusicLoop.emptyDrums, 0, MusicLoop.drumBits.kick | MusicLoop.drumBits.hat, true);
  assert.equal(withKickHat[0], '5');
  assert.deepEqual(MusicLoop.drumHits(withKickHat[0]), ['kick', 'hat']);
  assert(MusicLoop.hasNotes(MusicLoop.empty, withKickHat));
  assert.equal(inspect(MusicLoop.empty, withKickHat).first, 0);
  assert.equal(clean({ bpm: 72, sustain: 40 }).sustain, 40);
  assert.equal(base.smartMix, true);
  assert.equal(inspect(base.grid).emptyEnds, 0);
  const full = '3'.repeat(rows);
  const dense = mixNotes(base, full);
  assert.equal(dense.length, rows);
  assert(dense.every(n => n.hold < 2.6 && n.level > 0));
  assert(dense[0].level < dense.at(-1).level);
  const off = clean({ ...base, smartMix: false });
  assert(mixNotes(off, full).every(n => n.hold === 2.6 && n.level === 1 / Math.sqrt(rows)));
  // Different grid rows can sound in unison because voices use different octaves.
  const column = Array(rows).fill('0');
  column[0] = '3';
  column[MusicLoop.easyRow] = '5';
  column[rows - 1] = '1';
  const unison = mixNotes(base, column);
  assert(unison.every(n => n.pitch === 60 && n.level < 1 / Math.sqrt(3)));
  const edge = '4'.padEnd(rows, '0');
  const grid = edge.padEnd(barSize - rows, '0') + edge;
  const loop = clean({ ...base, grid });
  assert.equal(mixNotes(loop, edge, 0)[0].hold, 2.6);
  const seam = mixNotes(loop, edge, MusicLoop.barSteps - 1)[0];
  assert.equal(seam.fadeAt, 1);
  assert.equal(seam.hold, 1);
  const easy = clean({ grid: edge.padEnd(barSize, '0') });
  const connected = mixNotes(easy, edge, MusicLoop.barSteps - 2)[0];
  assert.equal(connected.fadeAt, 2);
  assert.equal(connected.hold, 2);
  assert(connected.attack > 0.05 && connected.attack < 0.1);
  assert.equal(mixNotes(easy, edge, 0)[0].fadeAt, undefined);
  assert.equal(mixNotes({ ...easy, sustain: 0 }, edge, 6)[0].hold, 0.6);
  assert.equal(mixNotes({ ...easy, smartMix: false }, edge, 6)[0].attack, undefined);
  assert.equal(loop.grid, grid);
  // Exercise the full 512-bar wrap at the slowest tempo without waiting 68 minutes.
  const slow = clean({ bpm: 30, grid: edge.padEnd(MusicLoop.maxBars * barSize, '0') });
  const times = [];
  const transport = MusicLoop.transport((_, t) => times.push(t), () => {});
  const steps = slow.grid.length / rows;
  for (let now = 0; now <= steps; now++) transport.tick(slow, now);
  assert.equal(times.length, 2);
  assert.equal(times[1] - times[0], steps);
  const rest = '0'.repeat(barSize);
  assert.deepEqual(inspect(rest + grid + rest.repeat(2) + grid + rest),
    { first: 1, last: 4, emptyEnds: 2, gapStart: 2, gapBars: 2, largestChord: 1 });
  // Scales, Spark, and Remix
  assert.equal(clean().scale, 'sunny');
  assert.equal(clean({ scale: 'dreamy' }).scale, 'dreamy');
  assert.equal(clean({ scale: 'nope' }).scale, 'sunny');
  assert.notEqual(MusicLoop.soundingPitch(0, 1, 'sunny'), MusicLoop.soundingPitch(0, 1, 'dreamy'));
  assert.equal(MusicLoop.sparkStyles.length, 8);
  let sparkAllGrid = '', sparkHasDrums = false, sparkHasFx = false, sparkHasScratch = false;
  for (let s = 0; s < MusicLoop.sparkStyles.length; s++) {
    const easyPat = MusicLoop.spark(2, { easy: true, style: s });
    assert.equal(easyPat.grid.length, 2 * barSize);
    assert.equal(easyPat.drums.length, 2 * MusicLoop.barSteps);
    assert.equal(easyPat.fx.length, 2 * MusicLoop.barSteps);
    assert.equal(easyPat.scratch.length, 2 * MusicLoop.barSteps);
    assert(MusicLoop.hasNotes(easyPat.grid));
    assert(MusicLoop.fitsEasy(easyPat.grid), 'easy spark style ' + s);
    assert.equal(MusicLoop.sanitizeGrid(easyPat.grid), easyPat.grid, 'clean easy spark style ' + s);
    const fullPat = MusicLoop.spark(2, { easy: false, style: s });
    assert.equal(fullPat.grid.length, 2 * barSize);
    assert(MusicLoop.hasNotes(fullPat.grid));
    assert.equal(MusicLoop.sanitizeGrid(fullPat.grid), fullPat.grid, 'clean full spark style ' + s);
    sparkAllGrid += fullPat.grid;
    if (MusicLoop.hasDrums(fullPat.drums)) sparkHasDrums = true;
    if (MusicLoop.hasFx(fullPat.fx)) sparkHasFx = true;
    if (MusicLoop.hasScratch(fullPat.scratch)) sparkHasScratch = true;
  }
  assert(sparkAllGrid.includes('-') && sparkAllGrid.includes('8') && sparkAllGrid.includes('9') && sparkAllGrid.includes('a') && sparkAllGrid.includes('b'), 'spark uses holds and modern voices');
  assert(sparkHasDrums && sparkHasFx && sparkHasScratch, 'spark generates 404 drums, FX, and scratches');
  const seed = MusicLoop.spark(2, { easy: true, style: 0 });
  const remixed = MusicLoop.remix(seed, { easy: true });
  assert.equal(remixed.grid.length, seed.grid.length);
  assert(MusicLoop.hasNotes(remixed.grid));
  assert(MusicLoop.fitsEasy(remixed.grid));
  assert.equal(MusicLoop.sanitizeGrid(remixed.grid), remixed.grid);
  assert.notEqual(remixed.grid, seed.grid);
  const seed404 = MusicLoop.spark(2, { easy: false, style: 3 });
  const remixed404 = MusicLoop.remix(seed404, { easy: false, include404: true });
  assert.equal(MusicLoop.sanitizeGrid(remixed404.grid), remixed404.grid);
  assert(remixed404.grid !== seed404.grid || remixed404.drums !== seed404.drums || remixed404.fx !== seed404.fx || remixed404.scratch !== seed404.scratch);
  const drumOnly = { grid: MusicLoop.empty, drums: MusicLoop.setBit(MusicLoop.emptyDrums, 0, MusicLoop.drumBits.kick, true), fx: MusicLoop.emptyFx, scratch: MusicLoop.emptyScratch };
  const remixedDrums = MusicLoop.remix(drumOnly, { easy: false, include404: true });
  assert(remixedDrums.drums !== drumOnly.drums || remixedDrums.fx !== drumOnly.fx || remixedDrums.scratch !== drumOnly.scratch);
  const remixedStr = MusicLoop.remix(seed.grid, { easy: true });
  assert.equal(typeof remixedStr, 'string');
  assert(MusicLoop.fitsEasy(remixedStr));
  // Mario Paint Cat (8), 8-Bit (9), Guitar (10), Piano (11), track mixer, and Demo songs
  assert.equal(MusicLoop.voices[8], 'Cat');
  assert.equal(MusicLoop.voices[9], '8-Bit');
  assert.equal(MusicLoop.voices[10], 'Guitar');
  assert.equal(MusicLoop.voices[11], 'Piano');
  assert.equal(MusicLoop.voiceChar(10), 'a');
  assert.equal(MusicLoop.voiceId('b'), 11);
  assert.equal(MusicLoop.demos.length, 10);
  const pacing = MusicLoop.demos[0];
  assert(pacing.name.includes('Pacing') && MusicLoop.fitsEasy(pacing.grid) && pacing.grid.includes('-'));
  const slowDemo = MusicLoop.demos.find(d => d.name.includes('Slow Tempo'));
  assert(slowDemo && slowDemo.bpm <= 60 && MusicLoop.hasFx(slowDemo.fx) && MusicLoop.hasDrums(slowDemo.drums));
  const timingDemo = MusicLoop.demos.find(d => d.name.includes('Timing'));
  assert(timingDemo && MusicLoop.hasDrums(timingDemo.drums) && MusicLoop.hasScratch(timingDemo.scratch));
  const fastDemo = MusicLoop.demos.find(d => d.name.includes('Fast Tempo'));
  assert(fastDemo && fastDemo.bpm >= 160 && fastDemo.view === 'catwalk' && MusicLoop.hasFx(fastDemo.fx));
  const acapellaDemo = MusicLoop.demos.find(d => d.name.includes('Acapella'));
  assert(acapellaDemo && !MusicLoop.hasDrums(acapellaDemo.drums) && !MusicLoop.hasFx(acapellaDemo.fx));
  assert(/^[05678-]+$/.test(acapellaDemo.grid), 'Acapella uses only vocal voices');
  const mixerDemo = MusicLoop.demos.find(d => d.name.includes('Mixer'));
  assert(mixerDemo && mixerDemo.openMixer && mixerDemo.tracks[10].pan < 0 && mixerDemo.tracks[1].pan > 0);
  const opus = MusicLoop.demos.at(-1);
  assert(opus && opus.name.includes('Grand Opus') && opus.grid.length === 16 * barSize && MusicLoop.hasDrums(opus.drums) && MusicLoop.hasFx(opus.fx));
  const allDemoGrid = MusicLoop.demos.map(d => d.grid).join('');
  for (const ch of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', '-']) {
    assert(allDemoGrid.includes(ch), 'demos showcase voice/hold ' + ch);
  }
  assert.equal(MusicLoop.decode('not a loop'), null);
  for (const d of MusicLoop.demos) {
    assert(d.lesson && d.lesson.length > 10, d.name + ' has lesson');
    assert(MusicLoop.hasNotes(d.grid, d.drums), d.name + ' has notes');
    const cleaned = clean({ grid: d.grid, drums: d.drums, fx: d.fx, scratch: d.scratch, scale: d.scale, bpm: d.bpm, sustain: d.sustain, space: d.space, tracks: d.tracks });
    assert.equal(cleaned.grid, d.grid, d.name + ' grid clean');
    if (d.drums) assert.equal(cleaned.drums, d.drums, d.name + ' drums clean');
    if (d.fx) assert.equal(cleaned.fx, d.fx, d.name + ' fx clean');
    if (d.scratch) assert.equal(cleaned.scratch, d.scratch, d.name + ' scratch clean');
    const code = MusicLoop.encode(d);
    assert(code.startsWith('DRIFTLOOP1:'));
    const roundtrip = MusicLoop.decode(code);
    assert.equal(roundtrip.grid, d.grid, d.name + ' share grid');
    assert.equal(roundtrip.drums, cleaned.drums, d.name + ' share drums');
    assert.equal(roundtrip.fx, cleaned.fx, d.name + ' share fx');
    assert.equal(roundtrip.scratch, cleaned.scratch, d.name + ' share scratch');
    assert.equal(roundtrip.bpm, d.bpm, d.name + ' share bpm');
    const extracted = MusicLoop.extractCode('check out my beat ' + code + ' !');
    assert.equal(extracted?.loop.bpm, d.bpm);
  }
  const mutedTracks = MusicLoop.cleanTracks({ 8: { mute: true }, 3: { volume: 120, pan: -35 } });
  assert.equal(MusicLoop.trackGains(mutedTracks)[8], 0);
  assert.equal(MusicLoop.trackGains(mutedTracks)[3], 1.2);
  const soloTracks = MusicLoop.cleanTracks({ 3: { solo: true } });
  assert.equal(MusicLoop.trackGains(soloTracks)[3], 1);
  assert.equal(MusicLoop.trackGains(soloTracks)[8], 0);
  const mixLoop = clean({ grid: mixerDemo.grid, tracks: mutedTracks });
  assert.equal(mixNotes(mixLoop, '8'.padEnd(rows, '0'), 0).length, 0);
  assert.equal(mixNotes(mixLoop, '8'.padEnd(rows, '0')).length, 1);
  // Combined / held notes ('-'): span, sustain duration, lookAhead, Easy mode, sanitization, and share-code roundtrip
  const heldCells = Array(barSize).fill('0');
  heldCells[0 * rows + MusicLoop.easyRow] = '4';
  heldCells[1 * rows + MusicLoop.easyRow] = '-';
  heldCells[2 * rows + MusicLoop.easyRow] = '-';
  const heldGrid = heldCells.join('');
  const heldLoop = clean({ grid: heldGrid, sustain: 50 });
  assert.equal(heldLoop.grid, heldGrid);
  assert.equal(MusicLoop.fitsEasy(heldGrid), true);
  assert.equal(MusicLoop.noteSpan(heldGrid, MusicLoop.easyRow), 3);
  assert.equal(MusicLoop.noteVoiceAt(heldGrid, 2 * rows + MusicLoop.easyRow), 4);
  const heldMixed = mixNotes(heldLoop, heldGrid.slice(0, rows), 0);
  assert.equal(heldMixed.length, 1);
  assert.equal(heldMixed[0].span, 3);
  assert.equal(heldMixed[0].hold, 2 + (0.6 + 50 / 50));
  assert.equal(mixNotes(heldLoop, heldGrid.slice(rows, 2 * rows), 1).length, 0);
  // Orphan '-' cells are cleaned up safely
  assert.equal(clean({ grid: '-'.padEnd(barSize, '0') }).grid, '0'.repeat(barSize));
  // Full-grid 2-step hold does not claim to fit Easy mode
  const fullHold = Array(barSize).fill('0');
  fullHold[0 * rows + MusicLoop.easyRow] = '1';
  fullHold[1 * rows + MusicLoop.easyRow] = '-';
  assert.equal(MusicLoop.fitsEasy(fullHold.join('')), false);
  // Share-code roundtrip preserves held notes and recorded vinyl scratches
  const heldScratch = MusicLoop.setStepChar(MusicLoop.emptyScratch, 4, '1');
  const heldCode = MusicLoop.encode({ ...heldLoop, grid: heldGrid + '0'.repeat(barSize), scratch: heldScratch });
  const heldDecoded = MusicLoop.decode(heldCode);
  assert.equal(heldDecoded.grid, heldGrid + '0'.repeat(barSize));
  assert.equal(heldDecoded.scratch, heldScratch);
  assert.equal(MusicLoop.scratchKind(heldDecoded.scratch[4]), 'baby');
  assert(MusicLoop.hasScratch(heldDecoded.scratch));
  // Multi-track orchestration: independent layers, overlapping unisons, per-channel crossfade, octave/depth/drums tracks, share roundtrip & arranger
  const multiLayers = MusicLoop.makeLayers(2, [
    [0, MusicLoop.easyRow, 4, 4], // Chime held 4 steps on row 5
    [0, MusicLoop.easyRow, 11, 1], // Piano unison on the exact same cell
    [1, MusicLoop.easyRow, 11, 1], // Piano melody crossing through held Chime
  ]);
  const multiLoop = clean({
    layers: multiLayers,
    sustain: 75,
    tracks: { 4: { volume: 90, pan: -40, space: 95 }, 11: { volume: 105, pan: 20, octave: 1, space: 50 }, drums: { volume: 85, mute: true, space: 30 } },
  });
  assert(MusicLoop.hasOverlaps(multiLoop), 'detects multi-track overlap');
  assert.deepEqual(MusicLoop.activeChannels(multiLoop), [4, 11]);
  assert.deepEqual(MusicLoop.cellVoices(multiLoop, MusicLoop.easyRow), [4, 11]);
  const step0Notes = MusicLoop.mixStep(multiLoop, 0);
  assert.equal(step0Notes.length, 2, 'both overlapping tracks play simultaneously');
  const chimeNote = step0Notes.find(n => n.voice === 4);
  const pianoNote = step0Notes.find(n => n.voice === 11);
  assert(chimeNote && pianoNote);
  assert.equal(chimeNote.span, 4);
  assert.equal(chimeNote.fadeAt, undefined, 'Piano on step 1 does not choke held Chime pad');
  assert.equal(pianoNote.octave, 1);
  assert.equal(pianoNote.pitch - chimeNote.pitch, 12, 'octave +1 transposes pitch up 12 semitones');
  assert.equal(MusicLoop.trackGains(multiLoop.tracks).drums, 0, 'drums track respects mute');
  assert.equal(multiLoop.tracks[11].space, 50);
  // Lossless multi-track share-code roundtrip
  const multiCode = MusicLoop.encode(multiLoop);
  const multiDecoded = MusicLoop.decode(multiCode);
  assert(MusicLoop.hasOverlaps(multiDecoded));
  assert.equal(multiDecoded.layers[4], multiLoop.layers[4]);
  assert.equal(multiDecoded.layers[11], multiLoop.layers[11]);
  assert.equal(multiDecoded.tracks[11].octave, 1);
  assert.equal(multiDecoded.tracks[11].space, 50);
  assert.equal(multiDecoded.tracks.drums.mute, true);
  assert(MusicLoop.summarize(multiDecoded).includes('2 tracks'));
  // Grand Opus uses real multi-track overlapping layers
  assert(MusicLoop.hasOverlaps(opus), 'Grand Opus includes true multi-track unison layers');
  assert(MusicLoop.activeChannels(opus).length >= 7);
  const opusDecoded = MusicLoop.decode(MusicLoop.encode(opus));
  assert.deepEqual(opusDecoded.layers, opus.layers);
  // Per-track bar operations, track duplication, single-part generator, and full ensemble orchestration
  const arrLoop = clean({ layers: MusicLoop.makeLayers(2, [[0, MusicLoop.easyRow, 11, 1], [4, MusicLoop.easyRow + 1, 11, 1]]) });
  assert(MusicLoop.copyTrackBar(arrLoop, 11, 0, 1));
  assert.equal(MusicLoop.barSummary(arrLoop, 11)[1].count, 2);
  assert(MusicLoop.clearTrackBar(arrLoop, 11, 1));
  assert.equal(MusicLoop.barSummary(arrLoop, 11)[1].count, 0);
  assert(MusicLoop.duplicateTrack(arrLoop, 11, 2, { octaveShift: 1 }));
  assert.equal(MusicLoop.layerNoteCount(arrLoop.layers[2]), 2);
  assert.equal(arrLoop.tracks[2].octave, 1);
  const partGen = MusicLoop.generatePart(arrLoop, 3, { startBar: 0, barCount: 2, easy: true });
  assert(MusicLoop.hasNotes(partGen.layers[3]) && MusicLoop.fitsEasy(partGen.grid, partGen.layers));
  assert.equal(partGen.layers[11], arrLoop.layers[11], 'generatePart preserves existing tracks');
  for (const ens of MusicLoop.ensembles) {
    const orch = MusicLoop.orchestrate(arrLoop, { ensemble: ens.id, startBar: 0, barCount: 2, easy: true });
    assert(MusicLoop.activeChannels(orch).length >= 3, ens.id + ' creates multiple tracks');
    assert.equal(orch.layers[11], arrLoop.layers[11], ens.id + ' preserves user piano track');
    assert(MusicLoop.fitsEasy(orch.grid, orch.layers), ens.id + ' respects Easy mode');
  }
}

exports.run = async ({ visWins, pageRun, patch, ipcMain, state, audioWin, getAudio }) => {
  checkMix();
  const wc = visWins[0].win.webContents;
  const page = (fn, ...args) => pageRun(wc, fn, ...args);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(check, name, limit = 5000) {
    for (let t = 0; t < limit; t += 75) { if (await check()) return; await wait(75); }
    throw Error('Timed out waiting for ' + name);
  }
  let clock, preview, meter, fxCmd, padCmd, scratchCmd;
  ipcMain.on('cmd', (_, c) => {
    if (c.type === 'loop-clock') clock = c.clock;
    if (c.type === 'loop-preview') preview = c;
    if (c.type === 'loop-meter' && c.peak) meter = c;
    if (c.type === 'loop-fx') fxCmd = c;
    if (c.type === 'loop-pad') padCmd = c;
    if (c.type === 'loop-scratch') scratchCmd = c;
  });
  await until(() => page(() => !!window.appUI), 'panel');
  await page(() => { appUI.openTab('scenes'); driftScView('sound'); document.querySelector('#openMaker').click(); });
  await wait(550);
  const click = selector => page(s => document.querySelector(s).click(), selector);
  const undoKey = (shiftKey = false) => page(shiftKey => {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey, bubbles: true }));
  }, shiftKey);
  assert.equal(await page(() => document.querySelectorAll('.loopCell').length), MusicLoop.empty.length);
  assert(await page(() => document.querySelector('#loopPlay').disabled));
  const countCells = () => page(() => [...document.querySelectorAll('.loopCell')].filter(b => b.offsetWidth > 0).length);
  assert.equal(await countCells(), 48);
  const index = MusicLoop.easyRow + 2, cell = '.loopCell[data-index="' + index + '"]';
  await until(() => visWins[0].loopMeter, 'meter subscription');
  await page(() => {
    window.makerPeak = 0;
    drift.on('cmd', c => { if (c.type === 'loop-meter') window.makerPeak = Math.max(window.makerPeak, c.peak); });
  });
  await click('#loopViews [data-view="scope"]');
  await page(i => document.querySelectorAll('.loopPitch')[i].click(), index);
  await until(() => preview?.voice === 4 && preview.row === index, 'audition');
  await until(() => meter?.bands && Math.max(...meter.bands) > 0 && page(() => window.makerPeak > 0), 'preview signal on display');
  assert(meter.bands.length === 64 && Math.max(...meter.bands) > 0);
  assert(meter.wave.length === 128 && Math.max(...meter.wave) > Math.min(...meter.wave));
  if (process.env.DRIFT_MAKER_IMAGE) {
    await wc.capturePage();
    await wait(100);
    fs.writeFileSync(process.env.DRIFT_MAKER_IMAGE + '.scope.png', (await wc.capturePage()).toPNG());
  }
  await click('#loopViews [data-view="ripples"]');
  assert(await page(() => document.querySelector('#loopViews [data-view="ripples"]').getAttribute('aria-pressed') === 'true'));
  await click('#loopViews [data-view="off"]');
  await until(() => !visWins[0].loopMeter, 'meter disabled');
  assert(await page(() => document.querySelector('#loopSky').hidden && !document.querySelector('#loopGrid.motion')));
  await click('#loopViews [data-view="aurora"]');
  await until(() => visWins[0].loopMeter, 'meter restored');
  await wait(200);
  assert.equal(state.music.loop.grid, MusicLoop.empty);
  const point = await page(s => {
    const rect = document.querySelector(s).getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  }, cell);
  for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 });
  await until(() => state.music.loop.grid[index] === '4', 'pointer entry');
  const firstEdit = state.music.loop.grid;
  assert(await page(() => !document.querySelector('#loopTrim').hidden));
  await click('#loopTrim');
  await until(() => state.music.loop.grid === firstEdit.slice(0, MusicLoop.barSize), 'trim trailing silence');
  await undoKey();
  await until(() => state.music.loop.grid === firstEdit, 'keyboard undo');
  await undoKey(true);
  await until(() => state.music.loop.grid.length === MusicLoop.barSize, 'keyboard redo');
  await undoKey();
  await until(() => state.music.loop.grid === firstEdit, 'restore whole loop');
  await click('#loopRepeat');
  const copied = index + MusicLoop.empty.length / 2;
  await until(() => state.music.loop.grid[copied] === '4', 'copy bar');
  assert(await page(() => document.querySelector('#loopRepeat').disabled));
  await click('#loopUndo');
  await until(() => state.music.loop.grid[copied] === '0', 'undo copy');
  await click('#loopRedo');
  await until(() => state.music.loop.grid[copied] === '4', 'redo copy');
  await click('#loopUndo');
  await until(() => state.music.loop.grid[copied] === '0', 'restore first bar');
  await click('#loopFull');
  assert.equal(await countCells(), MusicLoop.empty.length);
  await click('.loopCell');
  assert(await page(() => document.querySelector('#loopEasy').disabled));
  await click('#loopUndo');
  await until(() => state.music.loop.grid[0] === '0', 'undo high pitch');
  await click('#loopEasy');
  assert.equal(await countCells(), 48);
  await click('#loopVoices [data-voice="2"]');
  const drag = await page(i => {
    const cells = document.querySelectorAll('.loopCell');
    return [i - 1, i + 1].map(j => {
      const rect = cells[j].getBoundingClientRect();
      return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
    });
  }, index);
  for (const [type, pos] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 1], ['mouseUp', 1]]) {
    const modifiers = type === 'mouseMove' && pos ? ['leftButtonDown'] : [];
    wc.sendInputEvent({ type, ...drag[pos], button: 'left', modifiers, clickCount: 1 });
    await wait(40);
  }
  await until(() => state.music.loop.grid.slice(index - 1, index + 2) === '242', 'drag across a different instrument');
  await click('#loopUndo');
  await until(() => state.music.loop.grid === firstEdit, 'undo drag');
  await click(cell);
  await until(() => state.music.loop.grid[index] === '2', 'instrument replacement');
  await click('#loopUndo');
  await until(() => state.music.loop.grid[index] === '4', 'restore chime');
  await click('#loopClear');
  await until(() => state.music.loop.grid === MusicLoop.empty, 'clear');
  await click('#loopUndo');
  await until(() => state.music.loop.grid[index] === '4', 'undo');
  const setTune = value => page(amount => {
    const el = document.querySelector('#loopTune');
    el.value = amount; el.dispatchEvent(new Event('input'));
    return el.nextElementSibling.value;
  }, value);
  const original = state.music.loop.grid;
  assert.equal(state.music.loop.smartMix, true);
  await pageRun(audioWin.webContents, () => {
    const create = AudioContext.prototype.createWaveShaper;
    AudioContext.prototype.createWaveShaper = function () {
      return window.lastGuard = create.call(this);
    };
  });
  assert.equal(state.music.loop.tune, 60);
  assert.equal(MusicLoop.clean({ grid: original }).tune, 0);
  assert.equal(await setTune(0), 'Off');
  await until(() => state.music.loop.tune === 0, 'disable auto-tune');
  assert(await page(() => document.querySelector('#loopSmooth').disabled));
  await page(() => {
    const tempo = document.querySelector('#loopTempo');
    tempo.value = 72; tempo.dispatchEvent(new Event('input'));
    const sustain = document.querySelector('#loopSustain');
    sustain.value = 40; sustain.dispatchEvent(new Event('input'));
  });
  await click('#loopMix');
  await until(() => !state.music.loop.smartMix && state.music.loop.bpm === 72, 'saved feel');
  const previous = { ...state.music.loop };
  await click('#loopSmooth');
  await until(() => state.music.loop.bpm === 54 && state.music.loop.sustain === 75, 'slow and smooth');
  assert.deepEqual(state.music.loop, { ...previous, bpm: 54, sustain: 75, smartMix: true });
  assert.equal(await page(() => document.querySelector('#loopDuration').textContent), '0:09');
  await click('#loopPlay');
  await until(() => Math.abs(clock?.ms - 30000 / 54) < 0.01, 'slower audio clock');
  await click('#loopSmooth');
  await until(() => Math.abs(clock?.ms - 30000 / 72) < 0.01, 'live tempo restore');
  assert.deepEqual(state.music.loop, previous);
  await click('#loopPlay');
  await until(() => !clock, 'stop after comparison');
  await click('#loopMix');
  const setTempo = n => page(bpm => {
    const el = document.querySelector('#loopTempo');
    el.value = bpm; el.dispatchEvent(new Event('input'));
  }, n);
  await setTempo(30);
  await click('#loopPlay');
  await until(() => clock?.ms === 1000, 'minimum tempo');
  const highlighted = () => page(() => document.querySelector('.loopColumn.now .loopCell')?.dataset.index);
  await until(async () => await highlighted() === '0', 'first slow beat');
  assert.equal(await page(() => document.querySelector('#loopDuration').textContent), '0:16');
  await setTempo(120);
  await until(() => clock?.ms === 250, 'change tempo mid-beat');
  assert.equal(await highlighted(), '0');
  await click('#loopPlay');
  await until(() => !clock, 'stop after tempo change');
  await page(() => {
    const space = document.querySelector('#loopSpace');
    space.value = 78; space.dispatchEvent(new Event('input'));
    const sustain = document.querySelector('#loopSustain');
    sustain.value = 85; sustain.dispatchEvent(new Event('input'));
  });
  await click('#loopSmooth');
  await until(() => state.music.loop.bpm === 54 && state.music.loop.sustain === 85, 'keep longer sustain');
  await click('#loopSmooth');
  await until(() => state.music.loop.bpm === 120, 'restore fast tempo');
  await click('#loopPlay');
  await until(() => clock?.ms === 250, 'audio clock');
  await until(() => page(() => !!document.querySelector('.loopColumn.now')), 'visible playhead');
  const anchor = clock.at;
  const guarded = () => pageRun(audioWin.webContents, () => {
    const curve = window.lastGuard?.curve;
    return !!curve && curve[2048] === 0 && curve[4096] <= 0.201 && curve[2090] === 42 / 2048;
  });
  await until(guarded, 'peak guard active');
  await click('#loopMix');
  await until(() => !state.music.loop.smartMix && pageRun(audioWin.webContents, () => window.lastGuard.curve === null), 'original mix');
  assert(await page(() => document.querySelector('#loopMix').getAttribute('aria-pressed') === 'false'));
  await click('#loopMix');
  await until(() => state.music.loop.smartMix && guarded(), 'restore smart mix');
  assert.equal(await setTune(100), '100%');
  await until(() => state.music.loop.tune === 100, 'enable auto-tune during playback');
  assert.equal(state.music.loop.grid, original);
  assert.equal(clock.at, anchor);
  if (process.env.DRIFT_MAKER_IMAGE) {
    await wc.capturePage();
    await wait(350);
    fs.writeFileSync(process.env.DRIFT_MAKER_IMAGE, (await wc.capturePage()).toPNG());
  }
  await click('#openMaker');
  await until(() => !visWins[0].loopMeter, 'meter released after leaving maker');
  assert(await page(() => document.querySelector('.preset[data-id="loop"]').offsetWidth > 0));
  await page(() => appUI.closePanel());
  await wait(2600);
  const start = clock.at;
  // Inspect the Chime layer in the audio renderer. The regular visualizer may follow PC audio.
  await pageRun(audioWin.webContents, () => {
    const start = OscillatorNode.prototype.start;
    window.padStarts = [];
    OscillatorNode.prototype.start = function (...args) {
      if (this.type === 'triangle') window.padStarts.push({ hz: this.frequency.value, cents: this.detune.value });
      return start.apply(this, args);
    };
  });
  await until(() => clock.at > start && pageRun(audioWin.webContents, () => window.padStarts.length >= 2), 'repeat with panel closed');
  const pad = await pageRun(audioWin.webContents, () => window.padStarts.slice(0, 2));
  const expected = 440 * 2 ** ((60 - 69) / 12) * 1.5;
  assert(pad.every(o => o.cents === 0 && Math.abs(o.hz - expected) < 0.001));
  assert(Math.abs(clock.at - start - 4000) < 150);
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.DRIFT_USERDATA, 'settings.json'), 'utf8'));
  assert.deepEqual(saved.music.loop, state.music.loop);
  assert.equal(saved.music.loop.space, 78);
  assert.equal(saved.music.loop.sustain, 85);
  assert.equal(saved.music.loop.tune, 100);
  for (const { win } of visWins.slice(1)) {
    // A hidden panel defers preference updates until it reopens.
    assert(await pageRun(win.webContents, () => {
      appUI.openTab('scenes'); driftScView('sound');
      return document.querySelector('.preset[data-id="loop"]').offsetWidth > 0;
    }));
  }
  audioWin.webContents.send('cmd', { type: 'house-score', cue: { game: 'blackjack', level: 0, fear: 0 } });
  await until(() => !clock, 'Mr. House takes over Ambient');
  const housePlaying = () => pageRun(audioWin.webContents, () => !!window.houseBeat());
  await until(housePlaying, 'casino music starts');
  patch({ sfx: { houseMuted: true } });
  await until(async () => !(await housePlaying()), 'Mr. House mute stops casino music');
  assert(!clock, 'saved loop stays paused at a muted table');
  patch({ sfx: { houseMuted: false } });
  await until(housePlaying, 'unmute resumes casino music at the same table');
  patch({ sfx: { houseHidden: true } });
  await wait(150);
  assert(await housePlaying() && !clock, 'hiding Mr. House keeps casino music playing');
  patch({ sfx: { houseMuted: true } });
  await until(async () => !(await housePlaying()), 'hidden and muted');
  patch({ sfx: { houseHidden: false } });
  await wait(150);
  assert(!(await housePlaying()), 'showing Mr. House respects mute');
  patch({ sfx: { houseMuted: false } });
  await until(housePlaying, 'unmute after showing Mr. House');
  const racePlaying = () => pageRun(audioWin.webContents, () => window.driftSfx.raceActive() && !window.houseBeat());
  audioWin.webContents.send('cmd', { type: 'house-score', cue: { game: 'derby', level: 1, fear: 0 } });
  audioWin.webContents.send('cmd', { type: 'sfxLoop', loops: { dyRun: { lvl: 1 } }, vol: .5 });
  await until(racePlaying, 'original Derby music takes over');
  audioWin.webContents.send('cmd', { type: 'house-score', cue: { game: 'derby', level: 2, fear: 0 } });
  audioWin.webContents.send('cmd', { type: 'sfxLoop', loops: { dyRun: { lvl: 2 } }, vol: .5 });
  await wait(150);
  assert(await racePlaying(), 'gallop continues through the home stretch');
  audioWin.webContents.send('cmd', { type: 'sfxLoop', loops: {}, vol: .5 });
  await until(() => pageRun(audioWin.webContents, () => !window.driftSfx.raceActive() && !!window.houseBeat()), 'House music resumes');
  audioWin.webContents.send('cmd', { type: 'house-score', cue: null });
  await until(() => clock, 'return to the saved loop after leaving the table');
  audioWin.webContents.send('state', { ...getAudio(), ambientYield: 'pause', ambientYields: true, extMedia: true });
  await until(() => !clock, 'yield to other media');
  patch({ ambientYields: false });
  await until(() => clock, 'play under media');
  patch({ mixer: { ambientMute: true } });
  await until(() => !clock, 'mute');
  patch({ mixer: { ambientMute: false } });
  await until(() => clock, 'unmute');
  patch({ music: { playing: false } });
  await until(() => !clock, 'pause');
  patch({ music: { playing: true } });
  await until(() => clock, 'resume');
  await page(() => { appUI.openTab('scenes'); driftScView('sound'); });
  await click('#openMaker');
  await click('#loopPlay');
  await until(() => !clock && state.music.source === 'off', 'stop');
  assert.equal(state.music.loop.grid[index], '4');
  await click('#openMaker');
  await click('.preset[data-id="loop"]');
  await until(() => clock, 'restart saved preset');
  await click('#openMaker');
  await click('#loopClear');
  await until(() => !clock && state.music.source === 'off', 'clear active loop');
  const { barSize, barSteps, maxBars } = MusicLoop;
  const setBars = n => page(value => {
    const el = document.querySelector('#loopBars');
    el.value = value; el.dispatchEvent(new Event('change'));
  }, n);
  await click('#loopVoices [data-voice="5"]');
  for (const id of [5, 6, 7]) {
    await click('#loopVowels [data-vowel="' + id + '"]');
    await until(() => preview?.voice === id, 'robot vowel preview ' + id);
  }
  await click(cell);
  await until(() => state.music.loop.grid[index] === '7', 'robot entry');
  await click('#loopDouble');
  await until(() => state.music.loop.grid.length === 4 * barSize, 'duplicate song');
  assert.equal(state.music.loop.grid[index + 2 * barSize], '7');
  await click('#loopAdd');
  await until(() => state.music.loop.grid.length === 5 * barSize, 'append bar');
  await click('#loopPrev');
  await click('#loopCopy');
  await click('#loopNext');
  await click('#loopPaste');
  await until(() => state.music.loop.grid[4 * barSize + index] === '7', 'copy and paste a section');
  await click('#loopUndo');
  await until(() => state.music.loop.grid[4 * barSize + index] === '0', 'undo pasted section');
  await setBars(maxBars);
  await until(() => state.music.loop.grid.length === maxBars * barSize, 'maximum song length');
  assert.equal(await countCells(), 48);
  await page(() => {
    const scroll = document.querySelector('#loopScroll');
    scroll.value = scroll.max; scroll.dispatchEvent(new Event('input'));
  });
  const tail = (maxBars - 2) * barSize + index;
  await click('.loopCell[data-index="' + tail + '"]');
  await until(() => state.music.loop.grid[tail] === '7', 'last page entry');
  await click('#loopZoomOut');
  await click('#loopZoomOut');
  assert.equal(await countCells(), 192);
  await click('#loopFull');
  assert.equal(await countCells(), 8 * barSize);
  await click('#loopEasy');
  await click('#loopZoomIn');
  await click('#loopZoomIn');
  await click('#loopZoomIn');
  assert.equal(await countCells(), 24);
  await click('#loopZoomOut');
  await click('#loopNext');
  await click('#loopNext');
  await click('#loopNext');
  await pageRun(audioWin.webContents, () => {
    const start = OscillatorNode.prototype.start;
    window.robotStarts = 0;
    OscillatorNode.prototype.start = function (...args) {
      if (this.type === 'sawtooth') window.robotStarts++;
      return start.apply(this, args);
    };
  });
  await click('#loopHere');
  await until(() => clock?.step === (maxBars - 2) * barSteps, 'seek to last page');
  await until(() => pageRun(audioWin.webContents, () => !!window.robotStarts), 'robot playback');
  await wait(600);
  const longSong = JSON.parse(fs.readFileSync(path.join(process.env.DRIFT_USERDATA, 'settings.json'), 'utf8')).music.loop;
  assert.equal(longSong.grid.length, maxBars * barSize);
  assert.equal(MusicLoop.clean(longSong).grid[tail], '7');
  if (process.env.DRIFT_MAKER_IMAGE) {
    await page(() => { appUI.openTab('scenes'); driftScView('sound'); });
    await wait(450);
    await wc.capturePage(); await wait(350);
    fs.writeFileSync(process.env.DRIFT_MAKER_IMAGE + '.long.png', (await wc.capturePage()).toPNG());
  }
  await click('#loopPlay');
  await until(() => !clock, 'stop long song');
  await setBars(1);
  await until(() => state.music.loop.grid.length === barSize, 'trim to one bar');
  await click('#loopUndo');
  await until(() => state.music.loop.grid[tail] === '7', 'undo trim');
  await setBars(0);
  assert.equal(await page(() => document.querySelector('#loopBars').valueAsNumber), maxBars);
  assert.equal(state.music.loop.grid, longSong.grid);
  await click('#loopGap');
  assert.equal(await page(() => +document.querySelector('#loopScroll').value), 4);
  await click('#loopGap');
  assert.equal(await page(() => +document.querySelector('#loopScroll').value), maxBars - 1);
  await click('#loopTrim');
  await until(() => state.music.loop.grid === longSong.grid.slice(0, -barSize), 'trim keeps all interior rests');
  await click('#loopUndo');
  await until(() => state.music.loop.grid === longSong.grid, 'restore entire long song');
  await page(() => {
    const scroll = document.querySelector('#loopScroll');
    scroll.value = 100; scroll.dispatchEvent(new Event('input'));
  });
  assert.equal(await page(() => document.querySelector('.loopCell').dataset.index), String(99 * barSize));
  // Extended track zoom: 16 & 32 bars, ultraDense, zoom slider, Fit toggle, Ctrl+Wheel, keyboard shortcuts & rail edge drag
  await click('#loopZoomOut'); // 2 -> 4
  await click('#loopZoomOut'); // 4 -> 8
  await click('#loopZoomOut'); // 8 -> 16
  assert.equal(await countCells(), 16 * 24);
  await click('#loopFull');
  assert.equal(await countCells(), 16 * barSize);
  assert(await page(() => document.querySelector('#loopGrid').classList.contains('ultraDense')), '16-bar full grid uses ultraDense mode');
  await click('#loopZoomOut'); // 16 -> 32
  assert.equal(await countCells(), 32 * barSize);
  assert(await page(() => document.querySelector('#loopZoomOut').disabled), '32 bars is max zoom out');
  await click('#loopScale'); // reset to 100% (2 bars)
  assert.equal(await countCells(), 2 * barSize);
  assert.equal(await page(() => document.querySelector('#loopScale').textContent), '100%');
  await click('#loopEasy');
  await setBars(16);
  await until(() => state.music.loop.grid.length === 16 * barSize, '16-bar track for zoom controls');
  // Smooth zoom slider selects custom bar counts (e.g. 6 bars)
  await page(() => {
    const sl = document.querySelector('#loopZoomSlider');
    sl.value = 16 + 1 - 6; // inverted: right = zoomed in, left = zoomed out
    sl.dispatchEvent(new Event('input'));
  });
  assert.equal(await countCells(), 6 * 24);
  // Fit button fits all 16 bars and toggles back to 6 bars
  await click('#loopZoomFit');
  assert.equal(await countCells(), 16 * 24);
  assert.equal(await page(() => document.querySelector('#loopZoomFit').getAttribute('aria-pressed')), 'true');
  await click('#loopZoomFit');
  assert.equal(await countCells(), 6 * 24);
  // Ctrl+Wheel zooms in and out on the grid
  await page(() => {
    const g = document.querySelector('#loopGrid');
    const r = g.getBoundingClientRect();
    g.dispatchEvent(new WheelEvent('wheel', { deltaY: -60, ctrlKey: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
  });
  assert.equal(await countCells(), 4 * 24); // 6 -> 4 via wheelZoomStops
  await page(() => {
    const g = document.querySelector('#loopGrid');
    const r = g.getBoundingClientRect();
    g.dispatchEvent(new WheelEvent('wheel', { deltaY: 60, ctrlKey: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
  });
  assert.equal(await countCells(), 6 * 24); // 4 -> 6 via wheelZoomStops
  // Keyboard shortcuts: - zooms out, = zooms in, 0 resets to 2 bars
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true })));
  assert.equal(await countCells(), 8 * 24);
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', bubbles: true })));
  assert.equal(await countCells(), 4 * 24);
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true })));
  assert.equal(await countCells(), 2 * 24);
  // Drag right edge & left edge of overview window on #loopRail to zoom out (2 -> 8) and zoom in (8 -> 4)
  await page(() => {
    const scroll = document.querySelector('#loopScroll');
    scroll.value = 1; scroll.dispatchEvent(new Event('input'));
  });
  const railRightPts = await page(() => {
    const railEl = document.querySelector('#loopRail');
    railEl.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = railEl.getBoundingClientRect();
    return [
      { x: Math.round(r.left + (2 / 16) * r.width), y: Math.round(r.top + r.height / 2) },
      { x: Math.round(r.left + (8 / 16) * r.width), y: Math.round(r.top + r.height / 2) },
    ];
  });
  for (const [type, pos] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 1], ['mouseUp', 1]]) {
    const modifiers = type === 'mouseMove' && pos ? ['leftButtonDown'] : [];
    wc.sendInputEvent({ type, ...railRightPts[pos], button: 'left', modifiers, clickCount: 1 });
    await wait(35);
  }
  assert.equal(await countCells(), 8 * 24);
  const railLeftPts = await page(() => {
    const r = document.querySelector('#loopRail').getBoundingClientRect();
    return [
      { x: Math.round(r.left + 2), y: Math.round(r.top + r.height / 2) },
      { x: Math.round(r.left + (4 / 16) * r.width), y: Math.round(r.top + r.height / 2) },
    ];
  });
  for (const [type, pos] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 1], ['mouseUp', 1]]) {
    const modifiers = type === 'mouseMove' && pos ? ['leftButtonDown'] : [];
    wc.sendInputEvent({ type, ...railLeftPts[pos], button: 'left', modifiers, clickCount: 1 });
    await wait(35);
  }
  assert.equal(await countCells(), 4 * 24);
  assert.equal(await page(() => document.querySelector('#loopRange').textContent), 'Bars 5–8');
  await click('#loopScale');
  assert.equal(await countCells(), 2 * 24);
  // Spark, Remix, Scale mood, Keyboard play, and Live Rec
  await setBars(2);
  await until(() => state.music.loop.grid.length === 2 * barSize, 'back to two bars');
  await click('#loopClear');
  await until(() => state.music.loop.grid === MusicLoop.empty, 'clear before spark');
  await click('#loopSpark');
  await until(() => MusicLoop.hasNotes(state.music.loop.grid), 'spark generates notes');
  assert(MusicLoop.fitsEasy(state.music.loop.grid));
  assert(await page(() => document.querySelector('#loopTip').textContent.includes('Spark: Starlight Piano')));
  const sparked = state.music.loop.grid;
  await click('#loopRemix');
  await until(() => state.music.loop.grid !== sparked && MusicLoop.hasNotes(state.music.loop.grid), 'remix mutates pattern');
  assert(MusicLoop.fitsEasy(state.music.loop.grid));
  await click('#loopUndo');
  await until(() => state.music.loop.grid === sparked, 'undo remix');
  // Second Spark loads Lo-Fi 404 (with held notes, 404 drums & Vinyl Sim) and opens the 404 deck
  await click('#loopSpark');
  await until(() => MusicLoop.hasDrums(state.music.loop.drums) && MusicLoop.hasFx(state.music.loop.fx), 'spark 404 style generates drums and FX');
  assert(await page(() => !document.querySelector('#loopDeck').hidden));
  const sparked404 = { grid: state.music.loop.grid, drums: state.music.loop.drums, fx: state.music.loop.fx, scratch: state.music.loop.scratch };
  await click('#loopRemix');
  await until(() => state.music.loop.grid !== sparked404.grid || state.music.loop.drums !== sparked404.drums || state.music.loop.fx !== sparked404.fx || state.music.loop.scratch !== sparked404.scratch, 'remix mutates 404 spark');
  await click('#loopUndo');
  await until(() => state.music.loop.grid === sparked404.grid && state.music.loop.drums === sparked404.drums, 'undo 404 remix');
  await click('#loopDeckBtn');
  assert(await page(() => document.querySelector('#loopDeck').hidden));
  await click('#loopScales [data-scale="dreamy"]');
  await until(() => state.music.loop.scale === 'dreamy', 'switch scale mood');
  assert.equal(await page(() => document.querySelectorAll('.loopPitch')[MusicLoop.rows - 1].textContent), 'A2');
  await click('#loopScales [data-scale="sunny"]');
  await until(() => state.music.loop.scale === 'sunny', 'restore sunny scale');
  preview = null;
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })));
  await until(() => preview?.row === MusicLoop.rows - 1 && preview?.hold === true, 'keyboard jam note hold');
  await page(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true })));
  await until(() => preview?.release === true && preview?.key === 'a', 'keyboard jam note release');
  await click('#loopClear');
  await until(() => state.music.loop.grid === MusicLoop.empty, 'clear before live rec');
  await setTempo(200);
  await until(() => state.music.loop.bpm === 200, 'fast tempo for hold rec test');
  await click('#loopRec');
  assert(await page(() => document.querySelector('#loopRec').getAttribute('aria-pressed') === 'true'));
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })));
  await until(() => MusicLoop.hasNotes(state.music.loop.grid) && !!clock, 'live rec stamps first note and starts loop');
  await until(() => state.music.loop.grid.includes('-'), 'holding key during live rec records sustained note');
  await page(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true })));
  assert(MusicLoop.fitsEasy(state.music.loop.grid), 'recorded keyboard hold in Easy mode stays valid Easy grid');
  await click('#loopPlay');
  await until(() => !clock, 'stop after live rec');
  await click('#loopUndo');
  await until(() => state.music.loop.grid === MusicLoop.empty, 'single undo removes entire recorded held note');
  await click('#loopRedo');
  await until(() => state.music.loop.grid.includes('-'), 'redo restores recorded held note');
  await setTempo(120);
  // SP-404 FX, drum pads, DJ filter/pitch & vinyl scratching
  await click('#loopDeckBtn');
  assert(await page(() => !document.querySelector('#loopDeck').hidden));
  await click('.fx404 [data-fx="vinyl"]');
  await until(() => fxCmd?.vinyl === true, '404 vinyl sim on');
  await click('.fx404 [data-fx="crush"]');
  await until(() => fxCmd?.crush === true, '404 crush on');
  await page(() => {
    const f = document.querySelector('#loopFilter');
    f.value = -50; f.dispatchEvent(new Event('input'));
    const p = document.querySelector('#loopPitch');
    p.value = 12; p.dispatchEvent(new Event('input'));
    const punch = document.querySelector('#loopDrumPunch');
    punch.value = 90; punch.dispatchEvent(new Event('input'));
    const tune = document.querySelector('#loopDrumTune');
    tune.value = -2; tune.dispatchEvent(new Event('input'));
    const depth = document.querySelector('#loopFxDepth');
    depth.value = 88; depth.dispatchEvent(new Event('input'));
  });
  await until(() => fxCmd?.fxDepth === 88, '404 fine-tune sliders');
  assert.equal(await page(() => document.querySelector('output[for="loopFilter"]').value), 'LP 50%');
  assert.equal(await page(() => document.querySelector('output[for="loopPitch"]').value), '+12%');
  assert.equal(await page(() => document.querySelector('output[for="loopDrumPunch"]').value), '90%');
  assert.equal(await page(() => document.querySelector('output[for="loopDrumTune"]').value), '-2 st');
  assert.equal(await page(() => document.querySelector('output[for="loopFxDepth"]').value), '88%');
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true })));
  await until(() => padCmd?.pad === 'kick', '404 kick pad hotkey');
  await click('#loopSpinBack');
  await until(() => scratchCmd?.spinback === true, 'vinyl spin-back');
  const vinylPt = await page(() => {
    const el = document.querySelector('#loopVinyl');
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return [
      { x: Math.round(r.x + r.width * 0.8), y: Math.round(r.y + r.height * 0.5) },
      { x: Math.round(r.x + r.width * 0.5), y: Math.round(r.y + r.height * 0.2) },
    ];
  });
  scratchCmd = null;
  for (const [type, pos] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 1], ['mouseUp', 1]]) {
    const modifiers = type === 'mouseMove' && pos ? ['leftButtonDown'] : [];
    wc.sendInputEvent({ type, ...vinylPt[pos], button: 'left', modifiers, clickCount: 1 });
    await wait(35);
  }
  await until(() => scratchCmd && scratchCmd.active === false, 'vinyl scratch drag and release');
  await click('#loopDeckReset');
  await until(() => fxCmd?.filter === 0 && fxCmd?.pitch === 0 && fxCmd?.drumPunch === 65 && fxCmd?.drumTune === 0 && fxCmd?.fxDepth === 75, 'deck reset');
  // Higher tempo (up to 240 BPM) and recording 404 drums & FX
  await setTempo(200);
  await until(() => state.music.loop.bpm === 200, 'high tempo 200 BPM');
  await click('#loopClear');
  await until(() => state.music.loop.grid === MusicLoop.empty && !MusicLoop.hasDrums(state.music.loop.drums), 'clear before 404 rec');
  await click('#loopRec404');
  assert(await page(() => document.querySelector('#loopRec404').getAttribute('aria-pressed') === 'true'));
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true })));
  await until(() => MusicLoop.hasDrums(state.music.loop.drums) && clock?.ms === 150 && page(() => document.querySelector('#loopPlay').classList.contains('playing')), '404 rec stamps kick drum and plays at 200 BPM');
  await click('#loopPlay');
  await until(() => !clock, 'stop after 404 rec');
  await click('#loopRec404');
  await click('#loopDrums .drumCell[data-pad="snare"][data-step="2"]');
  await until(() => (parseInt(state.music.loop.drums[2], 16) & MusicLoop.drumBits.snare) !== 0, 'drum step grid toggle');
  // Recorded vinyl scratches: SCRT sequencer lane + Baby cut button + Clear 404 / Undo
  await click('#loopDrums .drumCell[data-pad="scratch"][data-step="4"]');
  await until(() => state.music.loop.scratch[4] === '1', 'SCRT lane sets baby scratch');
  await click('#loopDrums .drumCell[data-pad="scratch"][data-step="4"]');
  await until(() => state.music.loop.scratch[4] === '2', 'SCRT lane cycles to chirp scratch');
  await click('#loopDrums .drumCell[data-pad="fx"][data-step="3"]');
  await until(() => state.music.loop.fx[3] === '1', '404 FX lane sets DJFX');
  await click('#loopDrums .drumCell[data-pad="fx"][data-step="3"]');
  await until(() => state.music.loop.fx[3] === '2', '404 FX lane cycles to Tape Stop');
  await click('.vinylCuts [data-scratch="baby"]');
  await until(() => scratchCmd?.gesture === 'baby', 'baby scratch cut button');
  await click('#loopClear404');
  await until(() => !MusicLoop.hasDrums(state.music.loop.drums) && !MusicLoop.hasScratch(state.music.loop.scratch) && !MusicLoop.hasFx(state.music.loop.fx), 'clear 404 drums, fx and scratches');
  await click('#loopUndo');
  await until(() => MusicLoop.hasDrums(state.music.loop.drums) && state.music.loop.scratch[4] === '2' && state.music.loop.fx[3] === '2', 'undo restores 404 drums, fx and scratches');
  await click('#loopClear404');
  await until(() => !MusicLoop.hasDrums(state.music.loop.drums) && !MusicLoop.hasScratch(state.music.loop.scratch) && !MusicLoop.hasFx(state.music.loop.fx), 're-clear 404 drums, fx and scratches');
  await setTempo(108);
  // Mario Paint features: Cat & 8-Bit stamps, Eraser tool, and Demo songs
  await click('#loopVoices [data-voice="8"]');
  await until(() => preview?.voice === 8, 'cat meow voice preview');
  await click('#loopVoices [data-voice="9"]');
  await until(() => preview?.voice === 9, '8-bit voice preview');
  await click('#loopVoices [data-voice="10"]');
  await until(() => preview?.voice === 10, 'guitar voice preview');
  await click('#loopVoices [data-voice="11"]');
  await until(() => preview?.voice === 11, 'piano voice preview');
  await click('#loopDemo');
  await until(() => state.music.loop.grid === MusicLoop.demos[0].grid, 'load Pacing & Space demo');
  assert(await page(() => document.querySelector('#loopTip').textContent.includes('Pacing & Space')));
  await click('#loopEraser');
  assert(await page(() => document.querySelector('#loopEraser').getAttribute('aria-pressed') === 'true'));
  const firstNoteIdx = MusicLoop.demos[0].grid.search(/[1-9ab]/);
  await click('.loopCell[data-index="' + firstNoteIdx + '"]');
  await until(() => state.music.loop.grid[firstNoteIdx] === '0', 'eraser removes stamped note');
  await click('#loopUndo');
  await until(() => state.music.loop.grid === MusicLoop.demos[0].grid, 'undo dog restores note');
  // Cycle through Slow Tempo, Timing & Pocket (404 drums + scratches), Making Melodies, and Fast Tempo Rush
  await click('#loopDemo'); // 2. Slow Tempo Drift
  await click('#loopDemo'); // 3. Timing & Pocket
  const timingDemo = MusicLoop.demos[2];
  await until(() => state.music.loop.drums === timingDemo.drums && state.music.loop.scratch === timingDemo.scratch, 'load Timing & Pocket demo with 404 scratches');
  await click('#loopDemo'); // 4. Making Melodies
  const preFast = { bpm: state.music.loop.bpm, scale: state.music.loop.scale, grid: state.music.loop.grid };
  await click('#loopDemo'); // 5. Fast Tempo Rush
  const fastDemo = MusicLoop.demos[4];
  await until(() => state.music.loop.grid === fastDemo.grid && state.music.loop.bpm === fastDemo.bpm, 'load Fast Tempo Rush demo');
  assert.equal(state.music.loop.scale, 'starlight');
  assert(await page(() => document.querySelector('#loopViews [data-view="catwalk"]').getAttribute('aria-pressed') === 'true'));
  await click('#loopUndo');
  await until(() => state.music.loop.grid === preFast.grid && state.music.loop.bpm === preFast.bpm && state.music.loop.scale === preFast.scale, 'undo restores pre-demo tempo and scale');
  // Next demo is 6. Acapella Choir (vocals only, no drums/fx)
  await click('#loopDemo');
  const acapellaDemo = MusicLoop.demos[5];
  await until(() => state.music.loop.grid === acapellaDemo.grid && !MusicLoop.hasDrums(state.music.loop.drums), 'load Acapella Choir demo');
  // Share & Export panel: load the 16-bar Grand Opus via share code and undo
  await click('#loopShareBtn');
  assert(await page(() => !document.querySelector('#loopShare').hidden));
  const opusDemo = MusicLoop.demos.at(-1);
  const sharedCode = MusicLoop.encode(opusDemo);
  await page(code => {
    const inp = document.querySelector('#loopCodeIn');
    inp.value = code;
    document.querySelector('#loopLoadCode').click();
  }, sharedCode);
  await until(() => state.music.loop.bpm === opusDemo.bpm && state.music.loop.drums === opusDemo.drums && state.music.loop.grid === opusDemo.grid, 'load shared Grand Opus code');
  await click('#loopUndo');
  await until(() => state.music.loop.bpm === acapellaDemo.bpm && state.music.loop.grid === acapellaDemo.grid, 'undo shared loop load');
  // Cycle to 9. Mixer Soundstage and confirm it opens the Instrument Mixer automatically
  await click('#loopDemo'); // 7. Layering Stack
  await click('#loopDemo'); // 8. The Build-Up
  await click('#loopDemo'); // 9. Mixer Soundstage
  const mixerDemo = MusicLoop.demos[8];
  await until(() => state.music.loop.grid === mixerDemo.grid && state.music.loop.tracks[10].pan === -58, 'load Mixer Soundstage demo');
  assert(await page(() => !document.querySelector('#loopMixer').hidden));
  await click('#loopTracks [data-voice="8"] [data-act="mute"]');
  await until(() => state.music.loop.tracks[8].mute === true, 'mute cat track');
  await click('#loopTracks [data-voice="3"] [data-act="solo"]');
  await until(() => state.music.loop.tracks[3].solo === true, 'solo bass track');
  await page(() => {
    const pan = document.querySelector('#loopTracks [data-voice="4"] [data-field="pan"]');
    pan.value = 45; pan.dispatchEvent(new Event('input'));
  });
  await until(() => state.music.loop.tracks[4].pan === 45, 'pan chime track');
  await click('#loopMixReset');
  await until(() => state.music.loop.tracks[8].mute === false && state.music.loop.tracks[3].solo === false && state.music.loop.tracks[4].pan === 0, 'reset instrument mixer');
  // Combined / held notes: Hold tool drag in Easy mode, undo, and right-edge stretch in Full grid
  await click('#loopClear');
  await until(() => state.music.loop.grid === '0'.repeat(4 * MusicLoop.barSize), 'clear before held notes');
  await setBars(2);
  await until(() => state.music.loop.grid === MusicLoop.empty, 'back to two bars before held notes');
  await click('#loopEasy');
  await click('#loopVoices [data-voice="1"]');
  await click('#loopHold');
  assert(await page(() => document.querySelector('#loopHold').getAttribute('aria-pressed') === 'true'));
  const holdDrag = await page(row => {
    document.querySelector('#loopGrid').scrollIntoView({ block: 'center', behavior: 'instant' });
    const a = document.querySelector('.loopCell[data-index="' + row + '"]').getBoundingClientRect();
    const b = document.querySelector('.loopCell[data-index="' + (2 * 11 + row) + '"]').getBoundingClientRect();
    return [
      { x: Math.round(a.x + a.width / 2), y: Math.round(a.y + a.height / 2) },
      { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) },
    ];
  }, MusicLoop.easyRow);
  for (const [type, pos] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 1], ['mouseUp', 1]]) {
    const modifiers = type === 'mouseMove' && pos ? ['leftButtonDown'] : [];
    wc.sendInputEvent({ type, ...holdDrag[pos], button: 'left', modifiers, clickCount: 1 });
    await wait(40);
  }
  await until(() => state.music.loop.grid[MusicLoop.easyRow] === '1'
    && state.music.loop.grid[MusicLoop.rows + MusicLoop.easyRow] === '-'
    && state.music.loop.grid[2 * MusicLoop.rows + MusicLoop.easyRow] === '-', 'held note drag in Easy mode');
  assert.equal(await page(row => document.querySelector('.loopCell[data-index="' + row + '"]').dataset.hold, MusicLoop.easyRow), 'start');
  assert.equal(await page(row => document.querySelector('.loopCell[data-index="' + (2 * 11 + row) + '"]').dataset.hold, MusicLoop.easyRow), 'end');
  assert(MusicLoop.fitsEasy(state.music.loop.grid));
  // Verify unified solid held-note bar spans from start cell to end cell and highlights as a whole on hover
  const barInfo = await page(row => {
    const bar = document.querySelector('.loopHeldBar');
    const first = document.querySelector('.loopCell[data-index="' + row + '"]').getBoundingClientRect();
    const last = document.querySelector('.loopCell[data-index="' + (2 * 11 + row) + '"]').getBoundingClientRect();
    const rect = bar?.getBoundingClientRect();
    return rect ? {
      count: document.querySelectorAll('.loopHeldBar').length,
      hasTex: !!bar.querySelector('.heldTex svg'),
      leftDiff: Math.abs(rect.left - first.left),
      rightDiff: Math.abs(rect.right - last.right),
      tailCenter: { x: Math.round(last.x + last.width / 2), y: Math.round(last.y + last.height / 2) },
    } : null;
  }, MusicLoop.easyRow);
  assert(barInfo && barInfo.count === 1 && barInfo.hasTex && barInfo.leftDiff <= 2 && barInfo.rightDiff <= 2);
  wc.sendInputEvent({ type: 'mouseMove', ...barInfo.tailCenter });
  await until(() => page(() => document.querySelector('.loopHeldBar')?.classList.contains('hover')), 'whole-note hover highlight');
  await click('#loopPlay');
  await until(() => page(() => document.querySelector('.loopHeldBar')?.classList.contains('playing')), 'whole-note playback highlight');
  await click('#loopPlay');
  await until(() => !clock, 'stop after held-note highlight check');
  await click('#loopHold');
  // Click and drag a held note vertically & horizontally to move it and preview held pitches live
  const heldRow = MusicLoop.easyRow, movedRow = MusicLoop.easyRow + 2;
  const moveHeldPts = await page((r0, r1) => {
    document.querySelector('#loopGrid').scrollIntoView({ block: 'center', behavior: 'instant' });
    const a = document.querySelector('.loopCell[data-index="' + r0 + '"]').getBoundingClientRect();
    const b = document.querySelector('.loopCell[data-index="' + (2 * 11 + r1) + '"]').getBoundingClientRect();
    return [
      { x: Math.round(a.x + a.width * 0.35), y: Math.round(a.y + a.height / 2) },
      { x: Math.round(b.x + b.width * 0.35), y: Math.round(b.y + b.height / 2) },
    ];
  }, heldRow, movedRow);
  const dragPreviews = [];
  const onDragPreview = (_, c) => { if (c.type === 'loop-preview') dragPreviews.push(c); };
  ipcMain.on('cmd', onDragPreview);
  wc.sendInputEvent({ type: 'mouseMove', ...moveHeldPts[0] });
  await wait(30);
  wc.sendInputEvent({ type: 'mouseDown', ...moveHeldPts[0], button: 'left', clickCount: 1 });
  await wait(40);
  wc.sendInputEvent({ type: 'mouseMove', ...moveHeldPts[1], button: 'left', modifiers: ['leftButtonDown'] });
  await until(() => dragPreviews.some(p => p.hold === true && p.voice === 1 && p.row === movedRow), 'held note drag previews new pitch while held');
  assert(await page(() => document.querySelector('.loopHeldBar')?.classList.contains('dragging')), 'dragged held bar shows dragging highlight');
  wc.sendInputEvent({ type: 'mouseUp', ...moveHeldPts[1], button: 'left', clickCount: 1 });
  await until(() => dragPreviews.some(p => p.release === true), 'releasing dragged held note stops held preview');
  ipcMain.removeListener('cmd', onDragPreview);
  await until(() => state.music.loop.grid[heldRow] === '0'
    && state.music.loop.grid[2 * MusicLoop.rows + movedRow] === '1'
    && state.music.loop.grid[3 * MusicLoop.rows + movedRow] === '-'
    && state.music.loop.grid[4 * MusicLoop.rows + movedRow] === '-', 'dragging held note moves full span to new pitch and beat');
  assert(MusicLoop.fitsEasy(state.music.loop.grid), 'moved held note stays valid Easy grid');
  await click('#loopUndo');
  await until(() => state.music.loop.grid[heldRow] === '1'
    && state.music.loop.grid[2 * MusicLoop.rows + heldRow] === '-'
    && state.music.loop.grid[2 * MusicLoop.rows + movedRow] === '0', 'single undo restores dragged held note');
  // Click (without dragging) a placed single note still toggles it off, while dragging moves and previews it
  const singleStep = 4 * MusicLoop.rows;
  await click('.loopCell[data-index="' + (singleStep + heldRow) + '"]');
  await until(() => state.music.loop.grid[singleStep + heldRow] === '1', 'stamp single note');
  const singlePts = await page((i0, i1) => {
    const a = document.querySelector('.loopCell[data-index="' + i0 + '"]').getBoundingClientRect();
    const b = document.querySelector('.loopCell[data-index="' + i1 + '"]').getBoundingClientRect();
    return [
      { x: Math.round(a.x + a.width * 0.35), y: Math.round(a.y + a.height / 2) },
      { x: Math.round(b.x + b.width * 0.35), y: Math.round(b.y + b.height / 2) },
    ];
  }, singleStep + heldRow, singleStep + movedRow);
  preview = null;
  for (const [type, pos] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 1], ['mouseUp', 1]]) {
    const modifiers = type === 'mouseMove' && pos ? ['leftButtonDown'] : [];
    wc.sendInputEvent({ type, ...singlePts[pos], button: 'left', modifiers, clickCount: 1 });
    await wait(35);
  }
  await until(() => state.music.loop.grid[singleStep + heldRow] === '0'
    && state.music.loop.grid[singleStep + movedRow] === '1'
    && preview?.voice === 1 && preview?.row === movedRow, 'dragging single note moves and previews new pitch');
  for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type, ...singlePts[1], button: 'left', clickCount: 1 });
  await until(() => state.music.loop.grid[singleStep + movedRow] === '0', 'clicking note without dragging still toggles it off');
  // Multi-note select: marquee drag, group move with live chord preview, Undo, Delete, Ctrl+A & Esc
  await click('.loopCell[data-index="' + (singleStep + heldRow + 1) + '"]');
  await until(() => state.music.loop.grid[singleStep + heldRow + 1] === '1', 'stamp second note for multi-select');
  await click('#loopSelect');
  assert(await page(() => document.querySelector('#loopSelect').getAttribute('aria-pressed') === 'true'));
  const marqueePts = await page((r0, s2) => {
    const a = document.querySelector('.loopCell[data-index="' + (r0 + 2) + '"]').getBoundingClientRect();
    const b = document.querySelector('.loopCell[data-index="' + (s2 + r0) + '"]').getBoundingClientRect();
    return [
      { x: Math.round(a.left + 2), y: Math.round(a.bottom - 2) },
      { x: Math.round(b.right - 2), y: Math.round(b.top + 2) },
    ];
  }, heldRow, singleStep);
  for (const [type, pos] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 1], ['mouseUp', 1]]) {
    const modifiers = type === 'mouseMove' && pos ? ['leftButtonDown'] : [];
    wc.sendInputEvent({ type, ...marqueePts[pos], button: 'left', modifiers, clickCount: 1 });
    await wait(35);
  }
  await until(() => page(() => document.querySelectorAll('.loopHeldBar.selected, .loopCell.selected').length === 2), 'marquee selects both held and single note');
  const groupDragPts = await page((r0, r1) => {
    const a = document.querySelector('.loopCell[data-index="' + r0 + '"]').getBoundingClientRect();
    const b = document.querySelector('.loopCell[data-index="' + (2 * 11 + r1) + '"]').getBoundingClientRect();
    return [
      { x: Math.round(a.x + a.width * 0.35), y: Math.round(a.y + a.height / 2) },
      { x: Math.round(b.x + b.width * 0.35), y: Math.round(b.y + b.height / 2) },
    ];
  }, heldRow, heldRow + 1);
  const multiPreviews = [];
  const onMultiPreview = (_, c) => { if (c.type === 'loop-preview') multiPreviews.push(c); };
  ipcMain.on('cmd', onMultiPreview);
  wc.sendInputEvent({ type: 'mouseMove', ...groupDragPts[0] });
  await wait(30);
  wc.sendInputEvent({ type: 'mouseDown', ...groupDragPts[0], button: 'left', clickCount: 1 });
  await wait(40);
  wc.sendInputEvent({ type: 'mouseMove', ...groupDragPts[1], button: 'left', modifiers: ['leftButtonDown'] });
  await until(() => multiPreviews.some(p => p.hold === true && p.row === heldRow + 1)
    && multiPreviews.some(p => !p.hold && p.row === heldRow + 2), 'multi-note drag previews both moved pitches');
  wc.sendInputEvent({ type: 'mouseUp', ...groupDragPts[1], button: 'left', clickCount: 1 });
  await until(() => multiPreviews.some(p => p.release === true), 'releasing multi-note drag releases held preview');
  ipcMain.removeListener('cmd', onMultiPreview);
  await until(() => state.music.loop.grid[heldRow] === '0'
    && state.music.loop.grid[2 * MusicLoop.rows + heldRow + 1] === '1'
    && state.music.loop.grid[4 * MusicLoop.rows + heldRow + 1] === '-'
    && state.music.loop.grid[6 * MusicLoop.rows + heldRow + 2] === '1', 'multi-note drag moves both notes preserving relative offset & hold span');
  // Delete key removes all selected notes in one undoable edit
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })));
  await until(() => state.music.loop.grid === MusicLoop.empty, 'Delete removes all selected notes');
  await click('#loopUndo');
  await until(() => state.music.loop.grid[2 * MusicLoop.rows + heldRow + 1] === '1'
    && state.music.loop.grid[6 * MusicLoop.rows + heldRow + 2] === '1', 'undo restores deleted multi-selection');
  await click('#loopUndo');
  await until(() => state.music.loop.grid[heldRow] === '1'
    && state.music.loop.grid[singleStep + heldRow + 1] === '1', 'undo restores pre-drag multi-note positions');
  // Ctrl+A selects all visible notes, Escape clears selection
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true })));
  await until(() => page(() => document.querySelectorAll('.loopHeldBar.selected, .loopCell.selected').length === 2), 'Ctrl+A selects all visible notes');
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await until(() => page(() => document.querySelectorAll('.loopHeldBar.selected, .loopCell.selected').length === 0), 'Escape clears selection');
  await click('#loopSelect');
  // Remove the temporary second note so subsequent edge-stretch test sees the original single held note
  await click('#loopUndo');
  await until(() => state.music.loop.grid[singleStep + heldRow + 1] === '0', 'remove temporary second note');
  // Click and drag across the left piano-roll pitch keys to slide held previews across pitches
  const pitchPts = await page((r0, r1) => {
    document.querySelector('#loopGrid').scrollIntoView({ block: 'center', behavior: 'instant' });
    const keys = document.querySelectorAll('.loopPitch');
    return [r0, r1].map(r => {
      const rect = keys[r].getBoundingClientRect();
      return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
    });
  }, heldRow, movedRow);
  const pitchPreviews = [];
  const onPitchPreview = (_, c) => { if (c.type === 'loop-preview') pitchPreviews.push(c); };
  ipcMain.on('cmd', onPitchPreview);
  wc.sendInputEvent({ type: 'mouseMove', ...pitchPts[0] });
  await wait(30);
  wc.sendInputEvent({ type: 'mouseDown', ...pitchPts[0], button: 'left', clickCount: 1 });
  await until(() => pitchPreviews.some(p => p.hold === true && p.row === heldRow), 'pitch key hold preview starts');
  wc.sendInputEvent({ type: 'mouseMove', ...pitchPts[1], button: 'left', modifiers: ['leftButtonDown'] });
  await until(() => pitchPreviews.some(p => p.hold === true && p.row === movedRow), 'dragging pitch keys glides held preview to new pitch');
  assert(await page((r0, r1) => {
    const keys = document.querySelectorAll('.loopPitch');
    return !keys[r0].classList.contains('lit') && keys[r1].classList.contains('lit');
  }, heldRow, movedRow), 'lit highlight follows pitch key drag');
  wc.sendInputEvent({ type: 'mouseUp', ...pitchPts[1], button: 'left', clickCount: 1 });
  await until(() => pitchPreviews.at(-1)?.release === true, 'releasing pitch key drag stops held preview');
  ipcMain.removeListener('cmd', onPitchPreview);
  await click('#loopFull');
  // Stretch the existing held note one more step via its right edge without Hold mode active
  const edgeDrag = await page(row => {
    document.querySelector('#loopGrid').scrollIntoView({ block: 'center', behavior: 'instant' });
    const a = document.querySelector('.loopCell[data-index="' + (2 * 11 + row) + '"]').getBoundingClientRect();
    const b = document.querySelector('.loopCell[data-index="' + (3 * 11 + row) + '"]').getBoundingClientRect();
    return [
      { x: Math.round(a.right - 2), y: Math.round(a.y + a.height / 2) },
      { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) },
    ];
  }, MusicLoop.easyRow);
  for (const [type, pos] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 1], ['mouseUp', 1]]) {
    const modifiers = type === 'mouseMove' && pos ? ['leftButtonDown'] : [];
    wc.sendInputEvent({ type, ...edgeDrag[pos], button: 'left', modifiers, clickCount: 1 });
    await wait(40);
  }
  await until(() => state.music.loop.grid[3 * MusicLoop.rows + MusicLoop.easyRow] === '-', 'right-edge stretch extends held note');
  await click('#loopUndo');
  await until(() => state.music.loop.grid[3 * MusicLoop.rows + MusicLoop.easyRow] === '0', 'undo restores shorter held note');
  // Multi-Track Orchestration: Focus editing with ghost notes, true overlapping unisons, Track Lanes, Ensemble Orchestrate & Mixer extensions
  await click('#loopClear');
  await until(() => state.music.loop.grid === MusicLoop.empty, 'clear before multi-track test');
  // Grand Opus share load earlier auto-opened the Multi-Track Orchestrator; toggle closed then open via #loopTracksBtn
  assert(await page(() => !document.querySelector('#loopOrchestra').hidden), 'multi-track share load auto-opened orchestrator');
  await click('#loopTracksBtn');
  assert(await page(() => document.querySelector('#loopOrchestra').hidden));
  await click('#loopTracksBtn');
  assert(await page(() => !document.querySelector('#loopOrchestra').hidden));
  await click('#loopVoices [data-voice="4"]');
  await click('#loopFocus');
  assert(await page(() => document.querySelector('#loopFocus').getAttribute('aria-pressed') === 'true'));
  const overlapIdx = MusicLoop.easyRow;
  await click('.loopCell[data-index="' + overlapIdx + '"]');
  await until(() => state.music.loop.layers?.[4]?.[overlapIdx] === '4', 'stamp Chime on focused layer');
  // Switch to Piano while Focused -> Chime renders as a ghost note, and stamping the same cell layers Piano without overwriting Chime
  await click('#loopVoices [data-voice="11"]');
  await until(() => page(() => document.querySelectorAll('.loopGhostNote').length === 1), 'ghost note shown for Chime layer');
  await click('.loopCell[data-index="' + overlapIdx + '"]');
  await until(() => state.music.loop.layers?.[4]?.[overlapIdx] === '4' && state.music.loop.layers?.[11]?.[overlapIdx] === 'b', 'layer Piano on same cell as Chime');
  // Exit Focus mode -> cell shows layered stack badge (+2)
  await click('#loopFocus');
  assert.equal(await page(idx => document.querySelector('.loopCell[data-index="' + idx + '"]')?.dataset.stack, overlapIdx), '2');
  // Run Ensemble Orchestrator -> adds complementary tracks & concert-hall stereo mix, undo restores cleanly
  await click('#loopOrchestrate');
  await until(() => MusicLoop.activeChannels(state.music.loop).length >= 4 && state.music.loop.layers?.[4]?.[overlapIdx] === '4' && state.music.loop.layers?.[11]?.[overlapIdx] === 'b', 'orchestrate fills ensemble while keeping existing layers');
  assert(await page(() => document.querySelectorAll('.orchLane').length >= 4));
  // Test per-track Octave shift & Duplicate button in Track Lanes
  await click('.orchLane[data-voice="11"] [data-act="oct"]');
  await until(() => state.music.loop.tracks[11].octave === 1, 'lane octave button transposes Piano +1');
  await click('.orchLane[data-voice="11"] [data-act="mute"]');
  await until(() => state.music.loop.tracks[11].mute === true, 'lane mute toggles Piano mute');
  // Verify Mixer includes Drums strip + Depth slider + Octave buttons
  if (await page(() => document.querySelector('#loopMixer').hidden)) await click('#loopMixerBtn');
  assert(await page(() => !!document.querySelector('#loopTracks [data-voice="drums"]') && !!document.querySelector('#loopTracks [data-voice="11"] [data-field="space"]')));
  await page(() => {
    const d = document.querySelector('#loopTracks [data-voice="11"] [data-field="space"]');
    d.value = 35; d.dispatchEvent(new Event('input'));
  });
  await until(() => state.music.loop.tracks[11].space === 35, 'mixer stage depth slider updates track space');
  await click('#loopUndo');
  await until(() => MusicLoop.activeChannels(state.music.loop).length === 2, 'undo restores pre-orchestration multi-track state');
  // Drift's default shortcuts (1-9, h, g, c, p, b, n, etc.) must not fire while Music Maker is open — including on key repeat
  const snapBefore = { scene: state.scene, palette: state.palette, sysShader: state.sysShader, clock: state.clock, breathing: state.breathing };
  await page(() => {
    const fire = (key, repeat = false) => window.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }));
    fire('2'); fire('2', true);
    fire('h'); fire('h', true); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'h', bubbles: true }));
    fire('g'); fire('g', true); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'g', bubbles: true }));
    fire('c'); fire('c', true);
    fire('p'); fire('b'); fire('n');
  });
  await wait(80);
  assert.equal(await page(() => document.querySelector('#panel').matches('.show.open')), true, 'h jam key does not close panel while Music Maker is open');
  assert.equal(await page(() => document.querySelector('#loopVoices [aria-pressed="true"]')?.dataset.voice), String(MusicLoop.instruments[1]), 'number key 2 selects instrument 2 in Music Maker');
  assert.equal(state.scene, snapBefore.scene, 'number key 2 does not switch Drift scene while Music Maker is open');
  assert.equal(state.sysShader, snapBefore.sysShader, 'g jam key does not cycle system shader while Music Maker is open');
  assert.equal(state.clock, snapBefore.clock, 'c drum pad key does not toggle clock while Music Maker is open');
  assert.equal(state.palette, snapBefore.palette, 'p does not change palette while Music Maker is open');
  assert.equal(state.breathing, snapBefore.breathing, 'b does not toggle breathing guide while Music Maker is open');
  // Once Music Maker is closed, Drift's default shortcuts work normally again
  await click('#openMaker');
  assert.equal(await page(() => document.querySelector('#musicMaker').hidden), true, 'Music Maker closes');
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true })));
  await until(() => state.clock !== snapBefore.clock, 'c toggles clock again after closing Music Maker');
  await page(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true })));
  await until(() => state.clock === snapBefore.clock, 'c restores clock');
  await click('#openMaker');
  await page(() => appUI.closePanel());
  await until(() => !visWins[0].loopMeter, 'meter released after closing panel');
};

if (require.main === module) {
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'drift-maker-'));
  const env = { ...process.env, DRIFT_USERDATA: profile, DRIFT_SHOTS: path.join(profile, 'shots'),
    DRIFT_TESTMAKER: '1', DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_FAKE_DISPLAYS: process.argv.includes('--dual') ? '2' : '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ settingsVersion: 7, dashboard: !process.argv.includes('--classic'),
    ambientYields: false, music: { source: 'off', ambientOff: true, foldersInit: true }, video: { foldersInit: true } }));
  const result = require('node:child_process').spawnSync(require('electron'), [path.join(__dirname, '..')], { env, timeout: 55000, encoding: 'utf8' });
  console.log(result.stdout);
  if (result.error || result.status !== 0 || !result.stdout?.includes('[music-maker] passed')) {
    console.error(result.error || result.stderr);
    process.exitCode = 1;
  }
}
