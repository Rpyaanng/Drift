// Per-display editor. Only the pattern and sound settings are shared between displays.
function mountMusicMaker(api, fill) {
  const { rows, barSteps, barSize, maxBars, voices, colors, holdChar, voiceChar, voiceId, sanitizeGrid, sanitizeLayer, noteHead, noteVoiceAt, noteSpan,
    splitGrid, composeGrid, cleanLayers, getLayer, setLayer, activeChannels, layerNoteCount, hasOverlaps, layersEqual, cellVoices,
    barSummary, clearTrackBar, copyTrackBar, duplicateTrack, channel, channelName, allTracks,
    easyRow, easyCell, fitsEasy, hasNotes, drumPads, drumBits, fxNames, fxBits, fxFlags, hasDrums, hasFx, hasScratch, drumHits, setBit, toggleBit,
    scratchKinds, scratchLabels, scratchId, scratchKind, setStepChar } = MusicLoop;
  const byId = id => document.getElementById(id);
  const editor = byId('musicMaker'), toggle = byId('openMaker'), grid = byId('loopGrid');
  const play = byId('loopPlay'), undo = byId('loopUndo'), clear = byId('loopClear');
  const tile = document.querySelector('.preset[data-id="loop"]');
  const redo = byId('loopRedo'), repeat = byId('loopRepeat'), vowels = byId('loopVowels');
  const barsInput = byId('loopBars'), scroll = byId('loopScroll'), cursor = byId('loopCursor');
  const rail = byId('loopRail'), zoomSlider = byId('loopZoomSlider'), zoomFit = byId('loopZoomFit'), scaleBtn = byId('loopScale');
  const map = byId('loopMap'), art = document.createElement('canvas');
  art.width = 280; art.height = 88;
  tile.querySelector('.pArt').append(art);
  const easyBtn = byId('loopEasy'), fullBtn = byId('loopFull'), tip = byId('loopTip');
  const mix = byId('loopMix'), trim = byId('loopTrim'), gap = byId('loopGap');
  const smooth = byId('loopSmooth'), smoothTitle = smooth.title;
  const rec = byId('loopRec'), sparkBtn = byId('loopSpark'), remixBtn = byId('loopRemix'), demoBtn = byId('loopDemo'), focusBtn = byId('loopFocus'), selectBtn = byId('loopSelect'), holdBtn = byId('loopHold'), eraserBtn = byId('loopEraser'), scaleGroup = byId('loopScales');
  const tracksBtn = byId('loopTracksBtn'), orchestra = byId('loopOrchestra'), orchMeta = byId('loopOrchMeta'), lanesEl = byId('loopLanes'), addTrackEl = byId('loopAddTrack');
  const ensembleSel = byId('loopEnsemble'), orchestrateBtn = byId('loopOrchestrate'), ghostBtn = byId('loopGhostBtn');
  const deckBtn = byId('loopDeckBtn'), deck = byId('loopDeck'), vinylCanvas = byId('loopVinyl');
  const vocalBtn = byId('loopVocalBtn'), vocalPanel = byId('loopVocal');
  const vocalMicBtn = byId('loopVocalMic'), vocalRecBtn = byId('loopVocalRec'), vocalMonBtn = byId('loopVocalMonitor');
  const vocalBypassBtn = byId('loopVocalBypass'), vocalClearBtn = byId('loopVocalClear');
  const vocalStatusEl = byId('loopVocalStatus'), vocalNoteLabel = byId('loopVocalNoteLabel'), vocalAuditionBtn = byId('loopVocalAudition');
  const vocalNotesEl = byId('loopVocalNotes'), vocalOctsEl = byId('loopVocalOcts');
  const vocalDetectedEl = byId('loopVocalDetected'), vocalShiftEl = byId('loopVocalShift'), vocalLevelEl = byId('loopVocalLevel');
  const vocalStrengthIn = byId('loopVocalStrength'), vocalSpeedIn = byId('loopVocalSpeed'), vocalMixIn = byId('loopVocalMix'), vocalGainIn = byId('loopVocalGain');
  const vocalWaveCanvas = byId('loopVocalWave'), vocalTakeInfoEl = byId('loopVocalTakeInfo');
  const vocalBannerEl = byId('loopVocalBanner'), vocalBannerMainEl = byId('loopVocalBannerMain'), vocalBannerSubEl = byId('loopVocalBannerSub'), vocalWaveRowEl = byId('loopVocalWaveRow');
  const vocalState = {
    micOn: false, recording: false, recState: 'idle', countInBeats: 0, recProgress: 0, recLivePeaks: [], justSaved: false,
    monitor: true, bypass: false,
    targetMidi: 60, micGain: 150, strength: 100, speed: 15, mix: 100,
    hasTake: false, takeBars: 2, peaks: [], spectro: null, error: '',
    level: 0, detectedHz: 0, detectedMidi: 0, voiced: false, shiftCents: 0,
  };
  let vocalSavedTimer = 0;
  const rec404 = byId('loopRec404'), clear404 = byId('loopClear404'), drumsGrid = byId('loopDrums');
  const mixerBtn = byId('loopMixerBtn'), mixer = byId('loopMixer'), tracksEl = byId('loopTracks');
  const shareBtn = byId('loopShareBtn'), sharePanel = byId('loopShare'), shareMsg = byId('loopShareMsg');
  const copyCodeBtn = byId('loopCopyCode'), sendChatBtn = byId('loopSendChat'), exportBtn = byId('loopExport'), importBtn = byId('loopImport');
  const codeIn = byId('loopCodeIn'), loadCodeBtn = byId('loopLoadCode');
  const filterInput = byId('loopFilter'), pitchInput = byId('loopPitch');
  const drumPunchInput = byId('loopDrumPunch'), drumTuneInput = byId('loopDrumTune'), fxDepthInput = byId('loopFxDepth');
  const { slowBpm, smoothSustain } = MusicLoop;
  const noteNames = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const jamKeys = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';', "'"];
  const padKeys = { z: 'kick', x: 'snare', c: 'hat', v: 'clap' };
  const padMeta = { kick: [3, 10, 0.18], snare: [1, 6, 0.42], hat: [4, 2, 0.66], clap: [2, 4, 0.84] };
  const voiceOrder = MusicLoop.instruments;
  const perf = { djfx: false, vinyl: false, stop: false, crush: false, filter: 0, pitch: 0, drumPunch: 65, drumTune: 0, fxDepth: 75 };
  let autoFxVisual = { djfx: false, stop: false, crush: false, vinyl: false };
  const trackStrips = new Map();
  let previousFeel = null, recording = false, recording404 = false, focusTrack = false, showGhosts = true, selecting = false, holding = false, erasing = false, sparkIndex = 0, demoIndex = 0, activeDemo = null, lastSkyRow = -1, runner = null, heldLayer = null, ghostLayer = null, marqueeEl = null;
  let heldBars = [], ghostNotes = [], hoveredHead = -1, hoveredEdgeHead = -1, focusedHead = -1, draggingHead = -1;
  const selectedNotes = new Set(), selectedHeads = new Set(), draggingHeads = new Set();
  let vinylAngle = 0, vinylRaf = 0, vinylLast = 0, scratching = false, scratchAngle = 0, scratchSent = 0, spinVel = 0;
  let scratchDragStartStep = -1, scratchLastDir = 0, scratchDirFlips = 0, scratchNet = 0, scratchLiveVel = 0;
  const pitchTimers = new Map();
  const heldKeys = new Map();
  const cells = [], columns = [], instruments = [], pitchKeys = [], history = [], future = [];
  let drumCells = [], drumRenderedStart = -1, drumRenderedSteps = 0;
  const loop = MusicLoop.clean();
  let check = MusicLoop.inspect(loop.grid, loop.drums, loop.layers);
  const visuals = mountMakerVisuals(api, grid, (u, v, drag) => {
    const minRow = easy ? easyRow : 0;
    const row = Math.max(minRow, Math.min(rows - 1, minRow + Math.floor(v * (rows - minRow))));
    if (drag && row === lastSkyRow) return;
    lastSkyRow = row;
    playLive(row, u, v);
  });
  let selected = 4, stroke = null, active = false, easy = true;
  try { easy = localStorage.getItem('drift.loopGrid') !== 'full'; } catch {}
  let clock = null, timer, visible = false, covered = false, current = -1, rawCurrent = -1;
  let lastGrid, lastLayers = null, lastDrums, lastFx, lastScratch, status = '', edit = 0, notes = 0, drumHitsCount = 0, vowel = 5, copied = null;
  const maxZoom = 32;
  const zoomStops = [1, 2, 4, 8, 16, 32];
  const wheelZoomStops = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32];
  let startBar = 0, zoom = 2, preFit = null, follow = true, renderedStart = -1, renderedBars = 0, marked = null;
  const bars = () => loop.grid.length / barSize;
  const maxView = () => Math.min(bars(), maxZoom);
  const viewSize = () => Math.min(bars(), zoom);
  const first = () => startBar * barSize;
  const cellAt = i => cells[i - first()];
  const inView = step => step >= startBar * barSteps && step < (startBar + viewSize()) * barSteps;
  const position = i => (Math.floor((i - first()) / rows) + (easy ? 1 : 0.5)) / (viewSize() * barSteps);
  const cloneLayers = (src = loop.layers) => ({ ...(src || {}) });
  const activeGrid = () => focusTrack ? getLayer(loop, channel(selected)) : loop.grid;
  const recompose = () => { loop.grid = composeGrid(loop.layers, loop.grid.length); };
  const activeTrackCount = () => activeChannels(loop).length + (hasDrums(loop.drums) ? 1 : 0) + (vocalState.hasTake || vocalState.micOn ? 1 : 0);

  function showStep() {
    clearTimeout(timer);
    let rawNext = -1, next = -1;
    const steps = loop.grid.length / rows;
    if (visible && !covered && clock) {
      const elapsed = Date.now() - clock.at;
      // A tempo change is anchored at the next scheduled step. Keep the current
      // highlight until then, even if several new steps fit in the remaining time.
      const offset = Math.max(-1, Math.floor(elapsed / clock.ms));
      rawNext = offset >= 0 ? (clock.step + offset) % steps : rawCurrent < steps ? rawCurrent : -1;
      next = easy && rawNext >= 0 ? rawNext - rawNext % 2 : rawNext;
      timer = setTimeout(showStep, Math.max(1, (offset + 1) * clock.ms - elapsed));
    }
    if (rawNext !== rawCurrent) {
      rawCurrent = rawNext;
      highlightDrumStep(rawCurrent);
      highlightOrchBar(rawCurrent >= 0 ? Math.floor(rawCurrent / barSteps) : -1);
      if (!vocalPanel.hidden && (vocalState.hasTake || vocalState.recState !== 'idle')) drawVocalWave();
      if (rawCurrent >= 0) {
        if (recording || recording404) recordFxAtCurrent();
        extendAllRecordedHolds(18);
        const ch = loop.drums?.[rawCurrent];
        if (ch && ch !== '0') {
          for (const pad of drumHits(ch)) {
            flashPad(pad);
            const [voice, row, x] = padMeta[pad] || [4, 8, 0.5];
            visuals.hit(deck.querySelector('.pads404 [data-pad="' + pad + '"]'), voice, row, x);
          }
        }
        syncAutoFxButtons(loop.fx?.[rawCurrent] || '0');
        const sc = scratchKind(loop.scratch?.[rawCurrent]);
        if (sc) {
          spinVel = sc === 'spinback' ? -18 : sc === 'chirp' ? 11 : sc === 'rev' ? -12 : -10;
        }
      } else {
        syncAutoFxButtons('0');
      }
    }
    if (next >= 0 && follow && !stroke && !inView(next)) {
      moveTo(Math.floor(next / (viewSize() * barSteps)) * viewSize(), false);
    }
    const col = columns[next - startBar * barSteps];
    if (next === current && marked === col) return;
    marked?.classList.remove('now');
    current = next;
    marked = col;
    cursor.hidden = next < 0;
    if (next >= 0) cursor.style.left = (next / steps * 100) + '%';
    if (col && current >= 0) {
      col.classList.add('now');
      visuals.sweep(col.firstElementChild, clock.ms * (easy ? 2 : 1));
      let hitAny = false;
      const viewGrid = activeGrid();
      for (let row = 0; row < rows; row++) {
        const i = current * rows + row;
        const v = voiceId(viewGrid[i]);
        if (v) { hitAny = true; visuals.hit(cellAt(i), v, row, position(i)); }
      }
      if (!focusTrack) {
        for (const id of activeChannels(loop)) {
          const l = loop.layers[id];
          for (let row = 0; row < rows; row++) {
            const i = current * rows + row;
            const v = voiceId(l[i]);
            if (v && v !== voiceId(viewGrid[i])) { hitAny = true; visuals.hit(null, v, row, position(i)); }
          }
        }
      }
      if (runner && grid.classList.contains('motion')) {
        runner.hidden = false;
        runner.style.left = (col.offsetLeft + col.offsetWidth / 2) + 'px';
        if (hitAny) { runner.classList.remove('hop'); void runner.offsetWidth; runner.classList.add('hop'); }
      }
    } else if (runner) {
      runner.hidden = true;
    }
    syncHeldHighlight();
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) api.cmd({ type: 'loop-sync' });
    showStep();
    syncVinylLoop();
  }).observe(grid);
  function flashPitch(row, hold = false) {
    const key = pitchKeys[row] || grid.querySelectorAll('.loopPitch')[row];
    if (!key) return;
    key.classList.add('lit');
    clearTimeout(pitchTimers.get(row));
    if (!hold) pitchTimers.set(row, setTimeout(() => key.classList.remove('lit'), 190));
  }
  function unflashPitch(row) {
    for (const entry of heldKeys.values()) if (entry.row === row) return;
    if (stroke?.mode === 'move' && stroke.moved && stroke.previewHold && stroke.curRow === row) return;
    if (stroke?.mode === 'moveMulti' && stroke.moved && stroke.previewKeys?.length && stroke.litRows?.has(row)) return;
    const key = pitchKeys[row] || grid.querySelectorAll('.loopPitch')[row];
    if (key) key.classList.remove('lit');
  }
  function audition(row, cell, x, y, voice = selected) {
    api.cmd({ type: 'loop-preview', voice, row });
    const px = x != null ? x : cell ? position(+cell.dataset.index) : 1 - row / (rows - 1);
    visuals.hit(cell || pitchKeys[row] || grid.querySelectorAll('.loopPitch')[row], voice, row, px, y);
  }
  function pitchRowAtY(clientY) {
    const minRow = easy ? easyRow : 0;
    let best = minRow, bestDist = Infinity;
    for (let r = minRow; r < rows; r++) {
      const el = pitchKeys[r];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (!rect.height) continue;
      if (clientY >= rect.top && clientY <= rect.bottom) return r;
      const d = Math.abs(clientY - (rect.top + rect.height / 2));
      if (d < bestDist) { bestDist = d; best = r; }
    }
    return best;
  }
  function stampNoteHeadInLayer(layerStr, startStep, row, ch) {
    const arr = [...layerStr];
    const idx = startStep * rows + row;
    arr[idx] = ch;
    for (let cur = idx + rows; cur < arr.length && arr[cur] === holdChar; cur += rows) arr[cur] = '0';
    return arr.join('');
  }
  function recordNote(row, trackHold = false) {
    if (stroke) return null;
    const steps = loop.grid.length / rows;
    const chId = channel(selected);
    const ch = voiceChar(selected);
    const maxEndStep = steps - (easy ? 2 : 1);
    if (clock) {
      const now = Date.now();
      const elapsed = Math.max(0, now - clock.at);
      const qOffset = Math.round(elapsed / clock.ms);
      let step = (clock.step + qOffset) % steps;
      let startTimeMs = clock.at + qOffset * clock.ms;
      if (easy && step % 2 !== 0) {
        step -= 1;
        startTimeMs -= clock.ms;
      }
      const idx = step * rows + row;
      const before = patternState();
      const layer = getLayer(loop, chId);
      const nextLayer = stampNoteHeadInLayer(layer, step, row, ch);
      if (nextLayer !== layer) {
        setLayer(loop, chId, nextLayer);
        drawRow(row);
        commit(before);
      } else if (trackHold) {
        // Ensure Undo captures any subsequent hold extension even if the head was already present.
        history.push(before);
        future.length = 0;
        if (history.length > 50) history.shift();
      }
      const cell = cellAt(idx);
      if (cell) visuals.hit(cell, selected, row, position(idx));
      return trackHold ? { chId, row, startStep: step, lastStep: step, startTimeMs, maxEndStep } : null;
    } else if (!notes && !drumHitsCount) {
      const step = startBar * barSteps;
      const before = patternState();
      const layer = getLayer(loop, chId);
      setLayer(loop, chId, stampNoteHeadInLayer(layer, step, row, ch));
      commit(before);
      active = true;
      api.patch({ music: { source: 'generative', preset: 'loop', ambientOff: false, playing: true } });
      return trackHold ? { chId, row, startStep: step, lastStep: step, startTimeMs: null, maxEndStep } : null;
    }
    return null;
  }
  function extendRecordedHold(rec, now, graceMs = 0) {
    if (!recording || stroke || !clock || !rec) return;
    if (rec.startTimeMs == null) {
      const delta = (clock.step - rec.startStep) * clock.ms;
      rec.startTimeMs = clock.at - delta;
    }
    const steps = loop.grid.length / rows;
    const maxEnd = Math.min(rec.maxEndStep, steps - (easy ? 2 : 1));
    if (rec.lastStep >= maxEnd) return;
    const rawHeld = Math.floor((now + graceMs - rec.startTimeMs) / clock.ms);
    if (rawHeld <= 0) return;
    const alignedHeld = easy ? rawHeld - (rawHeld % 2) : rawHeld;
    const targetEnd = Math.min(maxEnd, rec.startStep + alignedHeld);
    if (targetEnd <= rec.lastStep) return;
    const layer = getLayer(loop, rec.chId);
    const headIdx = rec.startStep * rows + rec.row;
    const headVoice = voiceId(layer[headIdx]);
    if (!headVoice || channel(headVoice) !== rec.chId) return;
    const arr = [...layer];
    let overwroteHead = false;
    for (let s = rec.lastStep + 1; s <= targetEnd; s++) {
      const idx = s * rows + rec.row;
      if (voiceId(arr[idx])) overwroteHead = true;
      arr[idx] = holdChar;
    }
    if (overwroteHead) {
      for (let cur = (targetEnd + 1) * rows + rec.row; cur < arr.length && arr[cur] === holdChar; cur += rows) arr[cur] = '0';
    }
    setLayer(loop, rec.chId, arr.join(''));
    rec.lastStep = targetEnd;
    drawRow(rec.row);
    save();
  }
  function extendAllRecordedHolds(graceMs = 0) {
    if (!heldKeys.size) return;
    const now = Date.now();
    for (const entry of heldKeys.values()) {
      if (entry.rec) extendRecordedHold(entry.rec, now, graceMs);
    }
  }
  function finalizeRecordedHolds() {
    if (!heldKeys.size) return;
    const now = Date.now();
    for (const entry of heldKeys.values()) {
      if (entry.rec) {
        extendRecordedHold(entry.rec, now, 0);
        entry.rec = null;
      }
    }
  }
  function startHoldLive(holdKey, row, x, y) {
    const minRow = easy ? easyRow : 0;
    const clamped = Math.max(minRow, Math.min(rows - 1, row));
    if (heldKeys.has(holdKey)) releaseHoldLive(holdKey);
    flashPitch(clamped, true);
    api.cmd({ type: 'loop-preview', voice: selected, row: clamped, hold: true, key: holdKey });
    const px = x != null ? x : 1 - clamped / (rows - 1);
    visuals.hit(grid.querySelectorAll('.loopPitch')[clamped], selected, clamped, px, y);
    const rec = recording ? recordNote(clamped, true) : null;
    heldKeys.set(holdKey, { row: clamped, voice: selected, rec });
  }
  function releaseHoldLive(holdKey) {
    const entry = heldKeys.get(holdKey);
    if (!entry) return;
    if (entry.rec) extendRecordedHold(entry.rec, Date.now(), 0);
    heldKeys.delete(holdKey);
    unflashPitch(entry.row);
    api.cmd({ type: 'loop-preview', release: true, key: holdKey });
  }
  function releaseAllHeldKeys() {
    if (!heldKeys.size) return;
    finalizeRecordedHolds();
    const rowsToClear = new Set([...heldKeys.values()].map(e => e.row));
    heldKeys.clear();
    for (const r of rowsToClear) unflashPitch(r);
    api.cmd({ type: 'loop-preview', releaseAll: true });
  }
  function playLive(row, x, y) {
    const minRow = easy ? easyRow : 0;
    const clamped = Math.max(minRow, Math.min(rows - 1, row));
    flashPitch(clamped);
    audition(clamped, null, x, y);
    if (recording) recordNote(clamped);
  }

  function open(on = true) {
    editor.hidden = !on;
    byId('presets').hidden = on;
    toggle.setAttribute('aria-expanded', String(on));
    toggle.previousElementSibling.textContent = on ? 'Music maker' : 'Ambient music';
    toggle.querySelector('span').textContent = on ? 'Back to sounds' : 'Music maker';
    if (!on) { if (stroke) finish(); clearSelection(); releaseAllHeldKeys(); }
    if (!on && recording) { recording = false; rec.setAttribute('aria-pressed', 'false'); }
    if (!on && recording404) { recording404 = false; rec404.setAttribute('aria-pressed', 'false'); }
    if (on) { buildGrid(); renderHeldBars(); }
    syncVinylLoop();
  }
  toggle.onclick = () => open(editor.hidden);

  function setMode(simple) {
    easy = simple && fitsEasy(loop.grid, loop.layers);
    grid.classList.toggle('easy', easy);
    const steps = viewSize() * barSteps;
    grid.classList.toggle('ultraDense', (easy ? steps / 2 : steps) > 64);
    grid.setAttribute('aria-label', easy ? 'One octave, quarter notes' : 'Two octaves, eighth notes');
    easyBtn.setAttribute('aria-pressed', String(easy));
    fullBtn.setAttribute('aria-pressed', String(!easy));
    const target = grid.querySelector('.loopCell[tabindex="0"]');
    if (easy && target && !easyCell(+target.dataset.index)) {
      target.tabIndex = -1;
      cells[easyRow].tabIndex = 0;
    }
    showStep();
    renderHeldBars();
  }
  function chooseMode(simple) {
    setMode(simple);
    try { localStorage.setItem('drift.loopGrid', easy ? 'easy' : 'full'); } catch {}
    drawPattern();
  }
  easyBtn.onclick = () => chooseMode(true);
  fullBtn.onclick = () => chooseMode(false);

  function element(parent, tag, cls, text = '') {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function label(row, instrument) {
    const oct = loop.tracks?.[channel(instrument)]?.octave || 0;
    const pitch = MusicLoop.soundingPitch(row, instrument, loop.scale, oct);
    return noteNames[((pitch % 12) + 12) % 12] + (Math.floor(pitch / 12) - 1);
  }
  function drawCell(i) {
    const cell = cellAt(i);
    if (!cell) return;
    const viewGrid = activeGrid();
    const ch = viewGrid[i];
    const isTail = ch === holdChar;
    const value = isTail ? noteVoiceAt(viewGrid, i) : voiceId(ch);
    const hasNext = !!value && i + rows < viewGrid.length && viewGrid[i + rows] === holdChar;
    const holdState = !value ? '' : isTail && hasNext ? 'mid' : isTail ? 'end' : hasNext ? 'start' : '';
    const stacked = !focusTrack ? cellVoices(loop, i) : [];
    cell.dataset.voice = value;
    cell.dataset.vowel = !isTail && value >= 5 && value <= 7 ? voices[value].slice(6) : '';
    cell.dataset.hold = holdState;
    if (!focusTrack && stacked.length > 1 && !holdState) cell.dataset.stack = String(stacked.length);
    else delete cell.dataset.stack;
    cell.classList.toggle('selected', selectedHeads.has(i) && !holdState);
    cell.classList.toggle('dragging', (draggingHead === i || draggingHeads.has(i)) && !holdState);
    cell.setAttribute('aria-pressed', String(!!value));
    const beat = Math.floor(i / rows) % barSteps / 2 + 1;
    const heldTag = holdState ? ' (held)' : '';
    const voiceText = stacked.length > 1 ? stacked.map(v => voices[v]).join(' + ') : voices[value || selected];
    cell.title = label(i % rows, value || selected) + ' · ' + voiceText + heldTag + ' · Bar ' + (1 + Math.floor(i / barSize)) + ', beat ' + beat;
    cell.setAttribute('aria-label', cell.title);
  }
  function drawRow(row) {
    const start = first(), steps = viewSize() * barSteps;
    for (let s = 0; s < steps; s++) drawCell(start + s * rows + row);
    renderHeldBars();
  }
  const heldRibbonSvg = '<svg viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true"><path d="M0 8 Q12.5 3.5 25 8 T50 8 T75 8 T100 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M0 8 Q12.5 12.5 25 8 T50 8 T75 8 T100 8" fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.45"/></svg>';
  function syncHeldHighlight() {
    for (const bar of heldBars) {
      const isPlaying = current >= 0 && current >= bar.startStep && current <= bar.endStep;
      bar.el.classList.toggle('playing', isPlaying);
      bar.el.classList.toggle('hover', hoveredHead === bar.head || focusedHead === bar.head);
      bar.el.classList.toggle('edgeHover', hoveredEdgeHead === bar.head);
      bar.el.classList.toggle('selected', selectedHeads.has(bar.head));
      bar.el.classList.toggle('dragging', draggingHead === bar.head || draggingHeads.has(bar.head));
    }
    for (const g of ghostNotes) {
      const isPlaying = current >= 0 && current >= g.startStep && current <= g.endStep;
      g.el.classList.toggle('playing', isPlaying);
    }
  }
  function positionHeldBars() {
    const place = list => {
      for (const bar of list) {
        const firstCell = cellAt(bar.visStart * rows + bar.row);
        const lastCell = cellAt(bar.visEnd * rows + bar.row);
        if (!firstCell || !lastCell || !firstCell.offsetWidth) continue;
        const firstCol = firstCell.parentElement, lastCol = lastCell.parentElement;
        const left = firstCol.offsetLeft + firstCell.offsetLeft;
        const top = firstCol.offsetTop + firstCell.offsetTop;
        const right = lastCol.offsetLeft + lastCell.offsetLeft + lastCell.offsetWidth;
        bar.el.style.left = left + 'px';
        bar.el.style.top = top + 'px';
        bar.el.style.width = Math.max(firstCell.offsetWidth, right - left) + 'px';
        bar.el.style.height = firstCell.offsetHeight + 'px';
        bar.el.style.setProperty('--cell-w', firstCell.offsetWidth + 'px');
      }
    };
    place(heldBars);
    place(ghostNotes);
  }
  function renderHeldBars() {
    if (!heldLayer || !cells.length) return;
    heldLayer.textContent = '';
    heldBars = [];
    if (ghostLayer) ghostLayer.textContent = '';
    ghostNotes = [];
    const winStartStep = startBar * barSteps;
    const winEndStep = winStartStep + viewSize() * barSteps;
    const stride = easy ? 2 : 1;
    const minRow = easy ? easyRow : 0;
    const viewGrid = activeGrid();
    const seen = new Set();
    for (let r = minRow; r < rows; r++) {
      for (let s = winStartStep; s < winEndStep; s += stride) {
        const idx = s * rows + r;
        const ch = viewGrid[idx];
        if (ch === '0') continue;
        const head = noteHead(viewGrid, idx);
        if (head < 0 || seen.has(head)) continue;
        const span = noteSpan(viewGrid, head);
        if (span <= 1) continue;
        seen.add(head);
        const headStep = Math.floor(head / rows);
        const endStep = headStep + span - 1;
        const visStart = Math.max(winStartStep, headStep);
        let visEnd = Math.min(winEndStep - stride, endStep);
        if (easy) visEnd -= visEnd % 2;
        if (visEnd < visStart) continue;
        const voice = voiceId(viewGrid[head]);
        const clipLeft = headStep < winStartStep;
        const clipRight = endStep >= winEndStep;
        const el = document.createElement('div');
        el.className = 'loopHeldBar';
        el.dataset.head = head;
        el.dataset.voice = voice;
        if (clipLeft) el.dataset.clipLeft = 'true';
        if (clipRight) el.dataset.clipRight = 'true';
        if (!clipLeft) {
          const icon = document.createElement('span');
          icon.className = 'heldIcon';
          icon.dataset.voice = voice;
          if (voice >= 5 && voice <= 7) icon.textContent = voices[voice].slice(6);
          el.append(icon);
        }
        const tex = document.createElement('span');
        tex.className = 'heldTex';
        tex.innerHTML = heldRibbonSvg;
        el.append(tex);
        if (!focusTrack) {
          const stacked = cellVoices(loop, head);
          if (stacked.length > 1) {
            const badge = document.createElement('span');
            badge.className = 'heldStack';
            badge.textContent = '+' + stacked.length;
            el.append(badge);
          }
        }
        if (!clipRight) {
          const grip = document.createElement('span');
          grip.className = 'heldGrip';
          el.append(grip);
        }
        heldLayer.append(el);
        heldBars.push({ el, head, row: r, startStep: headStep, endStep, visStart, visEnd });
      }
    }
    // Render translucent ghost notes for all other audible tracks when in Focus Track mode.
    if (ghostLayer && focusTrack && showGhosts) {
      const focusCh = channel(selected);
      const gains = MusicLoop.trackGains(loop.tracks);
      for (const id of activeChannels(loop)) {
        if (id === focusCh || gains[id] === 0) continue;
        const l = loop.layers[id];
        const seenG = new Set();
        for (let r = minRow; r < rows; r++) {
          for (let s = winStartStep; s < winEndStep; s += stride) {
            const idx = s * rows + r;
            if (l[idx] === '0') continue;
            const head = noteHead(l, idx);
            if (head < 0 || seenG.has(head)) continue;
            seenG.add(head);
            const span = noteSpan(l, head);
            const headStep = Math.floor(head / rows);
            const endStep = headStep + span - 1;
            const visStart = Math.max(winStartStep, headStep);
            let visEnd = Math.min(winEndStep - stride, endStep);
            if (easy) visEnd -= visEnd % 2;
            if (visEnd < visStart) continue;
            const el = document.createElement('div');
            el.className = 'loopGhostNote';
            el.dataset.voice = id;
            ghostLayer.append(el);
            ghostNotes.push({ el, row: r, startStep: headStep, endStep, visStart, visEnd });
          }
        }
      }
    }
    positionHeldBars();
    syncHeldHighlight();
  }
  function drawScales() {
    for (const b of scaleGroup.children) b.setAttribute('aria-pressed', String(b.dataset.scale === loop.scale));
  }
  function drawInstrument() {
    const isRobot = selected >= 5 && selected <= 7;
    grid.dataset.brush = selected;
    grid.dataset.eraser = String(erasing);
    grid.dataset.holdMode = String(holding);
    grid.dataset.selectMode = String(selecting);
    grid.dataset.focusTrack = String(focusTrack);
    focusBtn.setAttribute('aria-pressed', String(focusTrack));
    focusBtn.dataset.voice = channel(selected);
    focusBtn.textContent = focusTrack ? 'Focus: ' + channelName(channel(selected)) : 'Focus';
    if (selectBtn) selectBtn.setAttribute('aria-pressed', String(selecting));
    eraserBtn.setAttribute('aria-pressed', String(erasing));
    holdBtn.setAttribute('aria-pressed', String(holding));
    instruments.forEach(b => {
      const id = +b.dataset.voice;
      b.setAttribute('aria-pressed', String(!erasing && (id === 5 ? isRobot : id === selected)));
    });
    vowels.hidden = erasing || !isRobot;
    for (const b of vowels.children) b.setAttribute('aria-pressed', String(+b.dataset.vowel === selected));
    grid.querySelectorAll('.loopPitch').forEach((el, row) => {
      const key = jamKeys[rows - 1 - row];
      el.dataset.key = key ? key.toUpperCase() : '';
      el.textContent = label(row, selected);
      el.title = 'Hold or drag to preview ' + el.textContent + ' · ' + voices[selected] + (key ? ' (Key ' + key.toUpperCase() + ')' : '');
      el.setAttribute('aria-label', el.title);
    });
    cells.forEach((_, i) => drawCell(first() + i));
    renderHeldBars();
    renderOrchestra();
    navigation();
  }
  vowels.onclick = e => {
    if (!e.target.dataset.vowel) return;
    erasing = false;
    selected = vowel = +e.target.dataset.vowel;
    drawInstrument();
    audition(easyRow);
  };
  function setFocusTrack(on, voiceIdToSelect = null) {
    if (voiceIdToSelect != null && voiceOrder.includes(voiceIdToSelect)) {
      erasing = false;
      selected = voiceIdToSelect === 5 ? vowel : voiceIdToSelect;
    }
    focusTrack = !!on;
    drawInstrument();
  }
  focusBtn.onclick = () => { clearSelection(); setFocusTrack(!focusTrack); };
  if (selectBtn) selectBtn.onclick = () => { selecting = !selecting; if (selecting) { holding = false; erasing = false; } drawInstrument(); };
  holdBtn.onclick = () => { holding = !holding; if (holding) { erasing = false; selecting = false; clearSelection(); } drawInstrument(); };
  eraserBtn.onclick = () => { erasing = !erasing; if (erasing) { holding = false; selecting = false; clearSelection(); } drawInstrument(); };
  function buildGrid() {
    if (cells.length) return;
    for (const id of voiceOrder) {
      const b = element(byId('loopVoices'), 'button', 'btn', id === 5 ? 'Robot' : voices[id]);
      b.type = 'button';
      b.dataset.voice = id;
      b.onclick = () => {
        erasing = false;
        selected = id === 5 ? vowel : id;
        drawInstrument();
        audition(easyRow);
      };
      instruments.push(b);
    }
    const labels = element(grid, 'div', 'loopColumn loopLabels');
    element(labels, 'span', 'loopBeat');
    for (let r = 0; r < rows; r++) {
      const key = element(labels, 'button', 'loopPitch');
      key.type = 'button';
      pitchKeys.push(key);
      let activeHoldId = null;
      key.onpointerdown = e => {
        if (e.button !== 0) return;
        key.setPointerCapture(e.pointerId);
        activeHoldId = 'pitch:' + e.pointerId;
        labels.classList.add('draggingPitch');
        startHoldLive(activeHoldId, r);
      };
      key.onpointermove = e => {
        if (!activeHoldId || !key.hasPointerCapture(e.pointerId)) return;
        const nextRow = pitchRowAtY(e.clientY);
        const entry = heldKeys.get(activeHoldId);
        if (!entry || entry.row !== nextRow) startHoldLive(activeHoldId, nextRow);
      };
      key.onlostpointercapture = () => {
        if (!activeHoldId) return;
        const id = activeHoldId;
        activeHoldId = null;
        labels.classList.remove('draggingPitch');
        releaseHoldLive(id);
      };
      key.onclick = e => { if (e.detail === 0) playLive(r); };
    }
    ghostLayer = document.createElement('div');
    ghostLayer.id = 'loopGhostLayer';
    ghostLayer.setAttribute('aria-hidden', 'true');
    heldLayer = document.createElement('div');
    heldLayer.id = 'loopHeldLayer';
    heldLayer.setAttribute('aria-hidden', 'true');
    new ResizeObserver(() => positionHeldBars()).observe(grid);
    runner = document.createElement('span');
    runner.id = 'loopRunner';
    runner.hidden = true;
    runner.setAttribute('aria-hidden', 'true');
    runner.innerHTML = '<svg viewBox="0 0 16 16" fill="#ff94c2"><path d="M2 2l3.4 2.4a6.4 6.4 0 0 1 5.2 0L14 2v6.6C14 12.1 11.3 14.5 8 14.5S2 12.1 2 8.6z"/><circle cx="5.6" cy="8.4" r="1.1" fill="#101322"/><circle cx="10.4" cy="8.4" r="1.1" fill="#101322"/><path d="M6.8 11h2.4L8 12.4z" fill="#101322"/></svg>';
    marqueeEl = document.createElement('div');
    marqueeEl.id = 'loopMarquee';
    marqueeEl.hidden = true;
    marqueeEl.setAttribute('aria-hidden', 'true');
    renderWindow();
    drawScales();
    drawInstrument();
    setMode(easy);
    drawPattern();
  }

  // Reuse the visible columns when paging. Even at 512 bars there are at most 256 on screen (32 bars).
  function renderWindow() {
    const view = viewSize(), steps = view * barSteps;
    grid.classList.toggle('closeUp', view === 1);
    grid.classList.toggle('ultraDense', (easy ? steps / 2 : steps) > 64);
    if (!instruments.length || (renderedStart === startBar && renderedBars === bars() && columns.length === steps)) return;
    renderedStart = startBar;
    renderedBars = bars();
    marked?.classList.remove('now');
    marked = null;
    grid.style.setProperty('--columns', steps);
    grid.style.setProperty('--beats', steps / 2);
    grid.classList.toggle('dense', steps > 32);
    while (columns.length > steps) columns.pop().remove();
    cells.length = columns.length * rows;
    for (let s = columns.length; s < steps; s++) {
      const col = element(grid, 'div', 'loopColumn');
      columns.push(col);
      element(col, 'span', 'loopBeat');
      for (let r = 0; r < rows; r++) {
        const b = element(col, 'button', 'loopCell');
        b.type = 'button';
        b.tabIndex = -1;
        cells.push(b);
      }
    }
    const barLabelStep = view > 24 ? 4 : view > 16 ? 2 : 1;
    for (let s = 0; s < steps; s++) {
      const beat = columns[s].firstElementChild;
      const barIdx = Math.floor(s / barSteps);
      const bar = startBar + 1 + barIdx;
      const isBarStart = s % barSteps === 0 && bars() > 2;
      const showBar = isBarStart && (barIdx % barLabelStep === 0);
      beat.textContent = s % 2 ? '·' : showBar ? String(bar) : isBarStart ? '' : String(1 + (bars() > 2 ? s % barSteps : s) / 2);
      beat.classList.toggle('barNumber', showBar);
      beat.title = 'Bar ' + bar;
    }
    cells.forEach((b, i) => { b.dataset.index = first() + i; drawCell(first() + i); });
    if (!grid.querySelector('.loopCell[tabindex="0"]')) cells[easy ? easyRow : 0].tabIndex = 0;
    if (ghostLayer) grid.append(ghostLayer);
    if (heldLayer) grid.append(heldLayer);
    if (runner) grid.append(runner);
    if (marqueeEl) grid.append(marqueeEl);
    renderHeldBars();
  }

  function drawMap() {
    const g = map.getContext('2d'), dx = map.width * rows / loop.grid.length;
    g.clearRect(0, 0, map.width, map.height);
    notes = 0;
    drumHitsCount = 0;
    const ids = activeChannels(loop);
    if (ids.length) {
      for (const chId of ids) {
        const l = loop.layers[chId];
        for (let i = 0; i < l.length; i++) {
          const id = voiceId(l[i]);
          if (!id) continue;
          notes++;
          const span = noteSpan(l, i);
          g.fillStyle = colors[id];
          g.fillRect(Math.floor(i / rows) * dx, (i % rows) * 4, Math.max(3, dx * (span - 0.16)), 4);
        }
      }
    } else {
      for (let i = 0; i < loop.grid.length; i++) {
        const id = voiceId(loop.grid[i]);
        if (!id) continue;
        notes++;
        const span = noteSpan(loop.grid, i);
        g.fillStyle = colors[id];
        g.fillRect(Math.floor(i / rows) * dx, (i % rows) * 4, Math.max(3, dx * (span - 0.16)), 4);
      }
    }
    for (let s = 0; s < loop.drums.length; s++) {
      const mask = parseInt(loop.drums[s], 16) || 0;
      if (!mask) continue;
      for (const p of drumPads) if (mask & drumBits[p]) drumHitsCount++;
      g.fillStyle = '#ff9f66';
      g.fillRect(s * dx, map.height - 4, Math.max(3, dx * 0.84), 4);
    }
    const thumb = art.getContext('2d');
    thumb.clearRect(0, 0, art.width, art.height);
    thumb.drawImage(map, 0, 0, art.width, art.height);
  }
  function setFollow(on) {
    follow = on;
    byId('loopFollow').setAttribute('aria-pressed', String(on));
  }
  function navigation() {
    const total = bars();
    if (zoom > Math.max(2, total)) zoom = Math.max(2, total);
    const view = viewSize(), cap = maxView(), end = startBar + view, start = first();
    if (document.activeElement !== barsInput) barsInput.value = total;
    const seconds = Math.round(total * 240 / loop.bpm);
    byId('loopDuration').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    byId('loopRange').textContent = view === 1 ? 'Bar ' + end : 'Bars ' + (startBar + 1) + '–' + end;
    const pct = Math.round(200 / view);
    scaleBtn.textContent = pct + '%';
    scaleBtn.title = 'Showing ' + view + ' of ' + total + (total === 1 ? ' bar' : ' bars') + ' (' + pct + '%) — click or press 0 to reset to 100%';
    scaleBtn.disabled = view === Math.min(2, cap);
    byId('loopPrev').disabled = !startBar;
    byId('loopNext').disabled = end >= total;
    byId('loopAdd').disabled = total >= maxBars;
    byId('loopDouble').disabled = total * 2 > maxBars;
    const viewGrid = activeGrid();
    const viewHasNotes = focusTrack
      ? hasNotes(viewGrid.slice(start, end * barSize))
      : hasNotes(loop.grid.slice(start, end * barSize), loop.drums.slice(startBar * barSteps, end * barSteps));
    const anySound = notes + drumHitsCount;
    byId('loopCopy').disabled = !viewHasNotes;
    remixBtn.disabled = !viewHasNotes;
    const pasteLen = copied ? (copied.trackId != null ? copied.layer.length : copied.grid.length) : 0;
    byId('loopPaste').disabled = !copied || start + pasteLen > loop.grid.length;
    byId('loopPaste').title = !copied ? 'Copy a section first' : start + pasteLen > loop.grid.length
      ? 'Add more bars or move earlier in the song to fit the copied section'
      : 'Replace ' + (pasteLen / barSize) + (pasteLen === barSize ? ' bar' : ' bars') + (copied.trackId != null ? ' on ' + channelName(channel(selected)) : '') + ' starting at bar ' + (startBar + 1);
    clear.textContent = focusTrack ? 'Clear ' + channelName(channel(selected)) : (total > 2 ? 'Clear all' : 'Clear');
    const tCount = activeTrackCount();
    tracksBtn.textContent = tCount >= 2 ? 'Tracks (' + tCount + ')' : 'Tracks';
    deckBtn.dataset.active404 = String(hasDrums(loop.drums) || hasFx(loop.fx) || hasScratch(loop.scratch));
    byId('loopZoomIn').disabled = view <= 1;
    const zoomOutBtn = byId('loopZoomOut');
    zoomOutBtn.disabled = view >= cap;
    zoomOutBtn.title = view >= cap
      ? (total < maxZoom ? 'Already showing all ' + total + (total === 1 ? ' bar' : ' bars') + ' — add more bars to zoom out further' : 'Maximum zoom out (' + maxZoom + ' bars)')
      : 'Zoom out — see more bars & notes (Ctrl+Scroll down or −)';
    if (zoomSlider) {
      zoomSlider.min = 1;
      zoomSlider.max = cap;
      zoomSlider.disabled = cap <= 1;
      if (!zoomSlider.matches(':active')) zoomSlider.value = cap + 1 - view;
      fill(zoomSlider);
      zoomSlider.setAttribute('aria-valuetext', view + (view === 1 ? ' bar' : ' bars') + ' (' + pct + '%)');
    }
    if (zoomFit) {
      const isFit = total > 1 && view >= cap;
      zoomFit.setAttribute('aria-pressed', String(isFit && !!preFit));
      zoomFit.disabled = cap <= 1 || (isFit && !preFit);
      zoomFit.title = isFit && preFit
        ? 'Return to ' + preFit.zoom + (preFit.zoom === 1 ? ' bar' : ' bars')
        : cap < total ? 'Fit ' + cap + ' bars in view' : 'Fit all ' + total + ' bars in view';
    }
    byId('loopHere').disabled = !anySound;
    scroll.max = 1 + total - view;
    scroll.value = startBar + 1;
    scroll.disabled = total <= 1;
    rail.dataset.single = String(total <= 1);
    byId('loopWindow').style.left = (100 * startBar / total) + '%';
    byId('loopWindow').style.width = (100 * view / total) + '%';
    repeat.disabled = startBar + 1 >= total || (focusTrack
      ? (!hasNotes(viewGrid.slice(start, start + barSize)) || hasNotes(viewGrid.slice(start + barSize, start + barSize * 2)))
      : (!hasNotes(loop.grid.slice(start, start + barSize), loop.drums.slice(startBar * barSteps, (startBar + 1) * barSteps))
        || hasNotes(loop.grid.slice(start + barSize, start + barSize * 2), loop.drums.slice((startBar + 1) * barSteps, (startBar + 2) * barSteps))));
    trim.hidden = !check.emptyEnds;
    const gapEnd = check.gapStart + check.gapBars;
    const showNext = end > check.gapStart && end <= gapEnd;
    gap.hidden = check.gapBars < 2 || (startBar <= check.gapStart && end > gapEnd);
    gap.textContent = showNext ? 'Next notes' : 'Show gap';
    gap.dataset.bar = showNext ? gapEnd : check.gapStart;
    const ends = check.first === 0 ? 'at the end' : check.last === total - 1 ? 'at the start' : 'split between both ends';
    const issues = [];
    if (check.emptyEnds) issues.push(check.emptyEnds + ' empty bar' + (check.emptyEnds === 1 ? '' : 's') + ' ' + ends + '.');
    if (check.gapBars >= 2) issues.push('Bars ' + (check.gapStart + 1) + '–' + gapEnd + ' are empty.');
    const message = recording404 ? 'Recording 404! Press Z–V or tap drum pads & 404 FX to record into the loop.'
      : recording ? 'Recording live! Press or hold ' + (easy ? 'A–H' : "A–'") + ' to sustain notes, Z–V for 404 drums, or drag the sky.'
      : selectedNotes.size ? selectedNotes.size + (selectedNotes.size === 1 ? ' note selected' : ' notes selected') + ' — drag to move & preview pitches, Delete to remove, Esc to clear.'
      : selecting ? 'Select mode: drag a box to select multiple notes, Ctrl+click to toggle individual notes, or Ctrl+A to select all.'
      : focusTrack ? 'Focused on ' + channelName(channel(selected)) + ' track — layer freely over ghost notes. Press I to view all tracks.'
      : !anySound ? 'Click Spark for an instant idea, Orchestrate for a full ensemble, or click squares to keep notes.'
      : activeDemo ? activeDemo.name + (activeDemo.lesson ? ' — ' + activeDemo.lesson : '')
      : issues.length ? issues.join(' ')
      : check.largestChord >= 5 ? (loop.smartMix ? 'Smart mix is balancing stacked notes.' : 'Try Smart mix to soften stacked notes.')
      : !repeat.disabled ? 'Repeat bar copies bar ' + (startBar + 1) + ' into bar ' + (startBar + 2) + '.'
      : total > viewSize() ? 'Drag the overview to move through your song. Play here starts at bar ' + (startBar + 1) + '.'
      : easyBtn.disabled ? 'These notes use the full grid. Click a note name to hear it.'
      : easy ? 'All six notes work together. Try Tracks to orchestrate, Remix, or jam with A–H.'
      : 'The small dots between beats give you room for quicker notes.';
    if (tip.textContent !== message) tip.textContent = message;
  }
  function moveTo(bar, manual = true) {
    if (stroke) return;
    if (manual && clock) setFollow(false);
    startBar = Math.max(0, Math.min(bar, bars() - viewSize()));
    renderWindow();
    renderDrums();
    renderOrchestra();
    navigation();
    if (manual) showStep();
  }
  function resize(total, duplicate = false) {
    const before = patternState(), old = bars();
    total = Math.min(maxBars, Math.max(1, Math.round(total)));
    barsInput.value = total;
    if (old === total) return;
    const steps = total * barSteps, len = total * barSize;
    const nextLayers = {};
    for (const id of activeChannels(before)) {
      const src = before.layers[id];
      const resized = sanitizeLayer(duplicate ? src.repeat(2) : src.slice(0, len).padEnd(len, '0'), id);
      if (resized) nextLayers[id] = resized;
    }
    loop.layers = nextLayers;
    loop.grid = composeGrid(nextLayers, len);
    loop.drums = duplicate ? before.drums.repeat(2) : before.drums.slice(0, steps).padEnd(steps, '0');
    loop.fx = duplicate ? before.fx.repeat(2) : before.fx.slice(0, steps).padEnd(steps, '0');
    loop.scratch = duplicate ? before.scratch.repeat(2) : before.scratch.slice(0, steps).padEnd(steps, '0');
    if (total > old) startBar = Math.min(old, total - viewSize());
    if (clock) setFollow(false);
    commit(before);
  }
  barsInput.onchange = () => resize(barsInput.validity.valid && barsInput.value ? barsInput.valueAsNumber : bars());
  barsInput.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') barsInput.value = bars();
    if (e.key === 'Enter' || e.key === 'Escape') barsInput.blur();
  };
  byId('loopAdd').onclick = () => resize(bars() + 1);
  byId('loopDouble').onclick = () => resize(bars() * 2, true);
  mix.onclick = () => { loop.smartMix = !loop.smartMix; save(); };
  trim.onclick = () => {
    if (!check.emptyEnds || stroke) return;
    const before = patternState();
    const sliceStart = check.first * barSize, sliceEnd = (check.last + 1) * barSize, len = sliceEnd - sliceStart;
    const nextLayers = {};
    for (const id of activeChannels(before)) {
      const sliced = sanitizeLayer(before.layers[id].slice(sliceStart, sliceEnd), id);
      if (sliced) nextLayers[id] = sliced;
    }
    loop.layers = nextLayers;
    loop.grid = composeGrid(nextLayers, len);
    loop.drums = before.drums.slice(check.first * barSteps, (check.last + 1) * barSteps);
    loop.fx = before.fx.slice(check.first * barSteps, (check.last + 1) * barSteps);
    loop.scratch = before.scratch.slice(check.first * barSteps, (check.last + 1) * barSteps);
    startBar = Math.max(0, startBar - check.first);
    commit(before);
    undo.focus({ preventScroll: true });
  };
  gap.onclick = () => moveTo(+gap.dataset.bar);
  byId('loopCopy').onclick = () => {
    const p = first(), len = viewSize() * barSize;
    const s = startBar * barSteps, lenSteps = viewSize() * barSteps;
    if (focusTrack) {
      const chId = channel(selected);
      copied = { trackId: chId, layer: getLayer(loop, chId).slice(p, p + len) };
      byId('loopPaste').textContent = 'Paste ' + channelName(chId) + ' (' + viewSize() + ')';
    } else {
      const layersSlice = {};
      for (const id of activeChannels(loop)) {
        const sl = loop.layers[id].slice(p, p + len);
        if (hasNotes(sl)) layersSlice[id] = sl;
      }
      copied = {
        grid: loop.grid.slice(p, p + len),
        layers: layersSlice,
        drums: loop.drums.slice(s, s + lenSteps),
        fx: loop.fx.slice(s, s + lenSteps),
        scratch: loop.scratch.slice(s, s + lenSteps),
      };
      byId('loopPaste').textContent = 'Paste (' + viewSize() + ')';
    }
    navigation();
  };
  byId('loopPaste').onclick = () => {
    const before = patternState(), i = first(), s = startBar * barSteps;
    if (!copied) return;
    if (copied.trackId != null) {
      if (i + copied.layer.length > before.grid.length) return;
      const targetId = channel(selected);
      const src = getLayer(loop, targetId);
      const adapted = copied.trackId === targetId
        ? copied.layer
        : [...copied.layer].map(ch => (ch === '0' || ch === holdChar) ? ch : voiceChar(selected)).join('');
      setLayer(loop, targetId, src.slice(0, i) + adapted + src.slice(i + adapted.length));
      commit(before);
      return;
    }
    if (i + copied.grid.length > before.grid.length) return;
    const len = copied.grid.length;
    const ids = new Set([...activeChannels(before), ...Object.keys(copied.layers || {}).map(Number)]);
    const nextLayers = {};
    for (const id of ids) {
      const base = before.layers[id] || '0'.repeat(before.grid.length);
      const clip = copied.layers?.[id] || '0'.repeat(len);
      const merged = sanitizeLayer(base.slice(0, i) + clip + base.slice(i + len), id);
      if (merged) nextLayers[id] = merged;
    }
    loop.layers = nextLayers;
    loop.grid = composeGrid(nextLayers, before.grid.length);
    loop.drums = before.drums.slice(0, s) + copied.drums + before.drums.slice(s + copied.drums.length);
    loop.fx = before.fx.slice(0, s) + copied.fx + before.fx.slice(s + copied.fx.length);
    loop.scratch = before.scratch.slice(0, s) + copied.scratch + before.scratch.slice(s + copied.scratch.length);
    commit(before);
  };
  function setZoom(nextBars, anchor = null, clearFit = true) {
    if (stroke) return;
    const cap = maxView();
    const clamped = Math.max(1, Math.min(cap, Math.round(nextBars)));
    const oldView = viewSize(), oldStart = startBar;
    if (clamped === oldView && zoom === clamped) return;
    if (clearFit) preFit = null;
    zoom = clamped;
    if (anchor != null) {
      const anchorBar = oldStart + anchor * oldView;
      moveTo(Math.round(anchorBar - anchor * viewSize()));
    } else {
      moveTo(oldStart);
    }
  }
  function stepZoom(dir, stops = zoomStops, anchor = null) {
    const cur = viewSize(), cap = maxView();
    if (dir < 0) {
      let target = 1;
      for (const s of stops) if (s < cur) target = s;
      setZoom(target, anchor);
    } else if (dir > 0) {
      let target = cap;
      for (const s of stops) { if (s > cur) { target = Math.min(cap, s); break; } }
      setZoom(target, anchor);
    }
  }
  function resetZoom() {
    setZoom(Math.min(2, maxView()));
  }
  function toggleFit() {
    const cap = maxView();
    if (viewSize() >= cap && preFit) {
      const prev = preFit;
      preFit = null;
      zoom = Math.max(1, Math.min(cap, prev.zoom));
      moveTo(prev.startBar);
    } else if (cap > viewSize()) {
      preFit = { zoom: viewSize(), startBar };
      zoom = cap;
      moveTo(0);
    }
  }
  byId('loopPrev').onclick = () => moveTo(startBar - viewSize());
  byId('loopNext').onclick = () => moveTo(startBar + viewSize());
  byId('loopZoomIn').onclick = () => stepZoom(-1, zoomStops);
  byId('loopZoomOut').onclick = () => stepZoom(1, zoomStops);
  if (zoomSlider) {
    zoomSlider.oninput = () => setZoom(maxView() + 1 - (+zoomSlider.value));
    zoomSlider.ondblclick = () => resetZoom();
  }
  scaleBtn.onclick = () => resetZoom();
  if (zoomFit) zoomFit.onclick = () => toggleFit();
  byId('loopHere').onclick = () => { setFollow(true); api.cmd({ type: 'loop-cue', step: startBar * barSteps }); };
  byId('loopFollow').onclick = () => { setFollow(!follow); showStep(); };
  scroll.oninput = () => moveTo(+scroll.value - 1);
  function railBarAt(clientX) {
    const rect = rail.getBoundingClientRect();
    return rect.width ? ((clientX - rect.left) / rect.width) * bars() : 0;
  }
  function railHitMode(clientX) {
    const total = bars();
    if (total <= 1) return '';
    const rect = rail.getBoundingClientRect();
    if (!rect.width) return 'jump';
    const winL = rect.left + (startBar / total) * rect.width;
    const winR = rect.left + ((startBar + viewSize()) / total) * rect.width;
    const winW = winR - winL;
    if (winW >= 14) {
      const edge = Math.min(9, Math.max(5, winW * 0.22));
      if (Math.abs(clientX - winL) <= edge) return 'left';
      if (Math.abs(clientX - winR) <= edge) return 'right';
    }
    if (clientX >= winL - 4 && clientX <= winR + 4) return 'pan';
    return 'jump';
  }
  function scrollToPoint(e) {
    moveTo(Math.round(railBarAt(e.clientX) - viewSize() / 2));
  }
  let railDrag = null;
  scroll.onpointerdown = e => {
    if (e.button !== 0 || bars() <= 1) return;
    e.preventDefault();
    scroll.setPointerCapture(e.pointerId);
    const mode = railHitMode(e.clientX);
    railDrag = { mode, startBar, endBar: startBar + viewSize(), grabOffset: railBarAt(e.clientX) - startBar };
    rail.dataset.drag = mode;
    if (mode === 'jump') scrollToPoint(e);
  };
  scroll.onpointermove = e => {
    if (!railDrag || !scroll.hasPointerCapture(e.pointerId)) {
      const hover = railHitMode(e.clientX);
      if (hover) rail.dataset.hover = hover;
      else delete rail.dataset.hover;
      return;
    }
    const barAt = railBarAt(e.clientX);
    if (railDrag.mode === 'left') {
      const minStart = Math.max(0, railDrag.endBar - maxZoom);
      const nextStart = Math.max(minStart, Math.min(railDrag.endBar - 1, Math.round(barAt)));
      preFit = null;
      zoom = railDrag.endBar - nextStart;
      moveTo(nextStart);
    } else if (railDrag.mode === 'right') {
      const maxEnd = Math.min(bars(), railDrag.startBar + maxZoom);
      const nextEnd = Math.max(railDrag.startBar + 1, Math.min(maxEnd, Math.round(barAt)));
      preFit = null;
      zoom = nextEnd - railDrag.startBar;
      moveTo(railDrag.startBar);
    } else if (railDrag.mode === 'pan') {
      moveTo(Math.round(barAt - railDrag.grabOffset));
    } else {
      scrollToPoint(e);
    }
  };
  scroll.onpointerleave = () => { if (!railDrag) delete rail.dataset.hover; };
  scroll.onlostpointercapture = () => {
    railDrag = null;
    delete rail.dataset.drag;
    delete rail.dataset.hover;
  };
  let wheel = 0, zoomWheel = 0;
  function anchorForEvent(e, el) {
    if (el === grid) {
      const firstCol = columns[0], lastCol = columns.at(-1);
      if (firstCol && lastCol) {
        const left = firstCol.getBoundingClientRect().left;
        const right = lastCol.getBoundingClientRect().right;
        if (right > left) return Math.max(0, Math.min(1, (e.clientX - left) / (right - left)));
      }
    }
    const rect = el.getBoundingClientRect();
    return rect.width ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5;
  }
  function handleZoomWheel(e, el) {
    if (stroke || !(e.ctrlKey || e.metaKey)) return false;
    e.preventDefault();
    if (!e.deltaY) return true;
    if (zoomWheel && Math.sign(zoomWheel) !== Math.sign(e.deltaY)) zoomWheel = 0;
    zoomWheel += e.deltaY;
    if (Math.abs(zoomWheel) >= 30) {
      stepZoom(Math.sign(zoomWheel), wheelZoomStops, anchorForEvent(e, el));
      zoomWheel = 0;
    }
    return true;
  }
  grid.addEventListener('wheel', e => {
    if (handleZoomWheel(e, grid)) return;
    if (stroke || bars() === viewSize() || (!e.shiftKey && Math.abs(e.deltaX) <= Math.abs(e.deltaY))) return;
    e.preventDefault();
    wheel += e.deltaX || e.deltaY;
    if (Math.abs(wheel) >= 40) { moveTo(startBar + Math.sign(wheel)); wheel = 0; }
  }, { passive: false });
  for (const el of [rail, drumsGrid, orchestra]) {
    el.addEventListener('wheel', e => { handleZoomWheel(e, el); }, { passive: false });
  }

  function drawPattern() {
    const changed = (lastGrid !== loop.grid || !layersEqual(lastLayers, loop.layers) || lastDrums !== loop.drums || lastFx !== loop.fx || lastScratch !== loop.scratch) && !stroke;
    if (changed) {
      check = MusicLoop.inspect(loop.grid, loop.drums, loop.layers);
      startBar = Math.min(startBar, bars() - viewSize());
      drawMap();
      renderWindow();
      renderDrums();
      renderOrchestra();
      easyBtn.disabled = !fitsEasy(loop.grid, loop.layers);
      if (easyBtn.disabled && easy) setMode(false);
      easyBtn.title = easyBtn.disabled ? 'Your notes need the full grid' : 'One octave and eight beats';
      cells.forEach((_, i) => drawCell(first() + i));
      lastGrid = loop.grid;
      lastLayers = cloneLayers();
      lastDrums = loop.drums;
      lastFx = loop.fx;
      lastScratch = loop.scratch;
      renderHeldBars();
      showStep();
    }
    navigation();
    mix.setAttribute('aria-pressed', String(loop.smartMix));
    if (previousFeel && (loop.bpm !== Math.min(slowBpm, previousFeel.bpm)
      || loop.sustain !== Math.max(smoothSustain, previousFeel.sustain) || !loop.smartMix)) previousFeel = null;
    smooth.disabled = !previousFeel && loop.bpm <= slowBpm && loop.sustain >= smoothSustain && loop.smartMix;
    smooth.textContent = previousFeel ? 'Restore feel' : 'Slow & smooth';
    smooth.title = previousFeel ? 'Restore the previous tempo, sustain and Smart mix settings' : smoothTitle;
    const anySound = notes + drumHitsCount;
    clear404.disabled = !hasDrums(loop.drums) && !hasFx(loop.fx) && !hasScratch(loop.scratch);
    copyCodeBtn.disabled = exportBtn.disabled = sendChatBtn.disabled = !anySound;
    tile.hidden = !anySound;
    undo.disabled = !history.length;
    redo.disabled = !future.length;
    clear.disabled = focusTrack ? !hasNotes(activeGrid()) : (!anySound && !hasFx(loop.fx) && !hasScratch(loop.scratch));
    play.disabled = !anySound && !vocalState.hasTake && !active;
    const countText = notes && drumHitsCount ? notes + ' notes · ' + drumHitsCount + ' drums'
      : drumHitsCount ? drumHitsCount + (drumHitsCount === 1 ? ' drum' : ' drums')
      : notes ? notes + (notes === 1 ? ' note' : ' notes')
      : vocalState.hasTake ? 'Vocal loop' : '0 notes';
    byId('loopStatus').textContent = (!anySound && !vocalState.hasTake) ? 'Add a note to begin' : status || countText;
  }

  function patternState() {
    return { grid: loop.grid, layers: cloneLayers(), drums: loop.drums, fx: loop.fx, scratch: loop.scratch };
  }
  function snapshot() {
    return {
      grid: loop.grid, layers: cloneLayers(), drums: loop.drums, fx: loop.fx, scratch: loop.scratch, scale: loop.scale, bpm: loop.bpm,
      sustain: loop.sustain, space: loop.space, tracks: MusicLoop.cleanTracks(loop.tracks),
    };
  }
  function applySnapshot(snap) {
    if (typeof snap === 'string') { loop.grid = snap; loop.layers = splitGrid(snap); return; }
    loop.layers = snap.layers ? cleanLayers(snap.layers, snap.grid.length) : splitGrid(snap.grid);
    loop.grid = snap.layers ? composeGrid(loop.layers, snap.grid.length) : snap.grid;
    if (snap.drums != null) loop.drums = snap.drums;
    if (snap.fx != null) loop.fx = snap.fx;
    if (snap.scratch != null) loop.scratch = snap.scratch;
    if (snap.scale == null) return;
    loop.scale = snap.scale;
    loop.bpm = snap.bpm;
    loop.sustain = snap.sustain;
    loop.space = snap.space;
    loop.tracks = MusicLoop.cleanTracks(snap.tracks);
    for (const key of ['bpm', 'sustain', 'space']) {
      sliders[key].value = loop[key];
      showValue(key, sliders[key]);
    }
    drawScales();
    drawInstrument();
    drawTracks();
  }
  function save() {
    api.cmd({ type: 'loop-edit', loop: { ...loop, layers: cloneLayers(), tracks: MusicLoop.cleanTracks(loop.tracks) }, edit: ++edit });
    drawPattern();
  }
  function commit(before, keepDemo = false) {
    if (typeof before === 'string' && loop.grid === before) return;
    if (before && typeof before === 'object' && before.scale == null
      && loop.grid === before.grid && layersEqual(loop.layers, before.layers)
      && loop.drums === before.drums && loop.fx === before.fx && loop.scratch === before.scratch) return;
    if (!keepDemo) activeDemo = null;
    const focus = document.activeElement;
    history.push(before);
    future.length = 0;
    if (history.length > 50) history.shift();
    save();
    if (editor.contains(focus) && (focus.disabled || focus.hidden)) undo.focus({ preventScroll: true });
  }
  function restore(from, to) {
    if (stroke || !from.length) return;
    clearSelection();
    activeDemo = null;
    const entry = from.pop();
    to.push(typeof entry === 'string' ? loop.grid : entry.scale != null ? snapshot() : patternState());
    applySnapshot(entry);
    save();
    if (document.activeElement === document.body) (from === history ? redo : undo).focus({ preventScroll: true });
  }
  undo.onclick = () => {
    restore(history, future);
    undo.classList.remove('dog-wiggle'); void undo.offsetWidth; undo.classList.add('dog-wiggle');
  };
  redo.onclick = () => restore(future, history);
  editor.addEventListener('keydown', e => {
    if (e.target === barsInput || e.altKey || !(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    e.stopPropagation();
    (key === 'y' || e.shiftKey ? redo : undo).click();
  });
  repeat.onclick = () => {
    if (repeat.disabled) return;
    const before = patternState();
    const p = first(), s = startBar * barSteps;
    if (focusTrack) {
      const chId = channel(selected);
      const src = getLayer(loop, chId);
      setLayer(loop, chId, src.slice(0, p) + src.slice(p, p + barSize).repeat(2) + src.slice(p + 2 * barSize));
    } else {
      const nextLayers = {};
      for (const id of activeChannels(before)) {
        const src = before.layers[id];
        const rep = sanitizeLayer(src.slice(0, p) + src.slice(p, p + barSize).repeat(2) + src.slice(p + 2 * barSize), id);
        if (rep) nextLayers[id] = rep;
      }
      loop.layers = nextLayers;
      loop.grid = composeGrid(nextLayers, before.grid.length);
      loop.drums = before.drums.slice(0, s) + before.drums.slice(s, s + barSteps).repeat(2) + before.drums.slice(s + 2 * barSteps);
      loop.fx = before.fx.slice(0, s) + before.fx.slice(s, s + barSteps).repeat(2) + before.fx.slice(s + 2 * barSteps);
      loop.scratch = before.scratch.slice(0, s) + before.scratch.slice(s, s + barSteps).repeat(2) + before.scratch.slice(s + 2 * barSteps);
    }
    commit(before);
  };
  clear.onclick = () => {
    clearSelection();
    releaseAllHeldKeys();
    const before = patternState();
    if (focusTrack) {
      setLayer(loop, channel(selected), '0'.repeat(before.grid.length));
    } else {
      loop.layers = {};
      loop.grid = '0'.repeat(before.grid.length);
      loop.drums = '0'.repeat(before.drums.length);
      loop.fx = '0'.repeat(before.fx.length);
      loop.scratch = '0'.repeat(before.scratch.length);
    }
    commit(before);
    grid.classList.remove('bomb-poof'); void grid.offsetWidth; grid.classList.add('bomb-poof');
  };
  play.onclick = () => {
    const next = !(active || !!clock);
    active = next;
    api.patch({ music: next ? { source: 'generative', preset: 'loop', ambientOff: false, playing: true }
      : { source: 'off', ambientOff: true } });
  };
  rec.onclick = () => {
    if (recording) finalizeRecordedHolds();
    recording = !recording;
    rec.setAttribute('aria-pressed', String(recording));
    if (recording && (notes || drumHitsCount) && !active) {
      api.patch({ music: { source: 'generative', preset: 'loop', ambientOff: false, playing: true } });
    }
    navigation();
  };
  scaleGroup.onclick = e => {
    const scale = e.target.dataset?.scale;
    if (!scale || scale === loop.scale) return;
    loop.scale = scale;
    drawScales();
    drawInstrument();
    save();
    audition(easyRow);
  };
  sparkBtn.onclick = () => {
    if (stroke) return;
    const before = patternState(), start = first(), len = viewSize() * barSize;
    const stepStart = startBar * barSteps, stepLen = viewSize() * barSteps;
    if (focusTrack) {
      const chId = channel(selected);
      const gen = MusicLoop.generatePart(loop, chId, { startBar, barCount: viewSize(), easy });
      loop.layers = gen.layers;
      loop.grid = gen.grid;
      activeDemo = { name: 'Sparked ' + channelName(chId), lesson: 'Generated a harmonized ' + channelName(chId) + ' part in the visible bars.' };
      commit(before, true);
      audition(easyRow);
      return;
    }
    const fresh = MusicLoop.spark(viewSize(), { easy, style: sparkIndex++ });
    const ids = new Set([...activeChannels(before), ...Object.keys(fresh.layers || {}).map(Number)]);
    const nextLayers = {};
    for (const id of ids) {
      const base = before.layers[id] || '0'.repeat(before.grid.length);
      const clip = fresh.layers?.[id] || '0'.repeat(len);
      const merged = sanitizeLayer(base.slice(0, start) + clip + base.slice(start + len), id);
      if (merged) nextLayers[id] = merged;
    }
    loop.layers = nextLayers;
    loop.grid = composeGrid(nextLayers, before.grid.length);
    loop.drums = before.drums.slice(0, stepStart) + fresh.drums + before.drums.slice(stepStart + stepLen);
    loop.fx = before.fx.slice(0, stepStart) + fresh.fx + before.fx.slice(stepStart + stepLen);
    loop.scratch = before.scratch.slice(0, stepStart) + fresh.scratch + before.scratch.slice(stepStart + stepLen);
    if ((hasDrums(fresh.drums) || hasFx(fresh.fx) || hasScratch(fresh.scratch)) && deck.hidden) {
      deck.hidden = false;
      deckBtn.setAttribute('aria-expanded', 'true');
      showDeckMix();
      drawVinyl();
      syncVinylLoop();
    }
    activeDemo = { name: 'Spark: ' + fresh.style, lesson: 'Click Spark for another style, or Remix to vary notes, holds & 404s.' };
    sparkBtn.title = 'Sparked: ' + fresh.style + ' — click for another style (Ctrl+Z to undo)';
    commit(before, true);
    const firstNote = fresh.grid.search(/[1-9ab]/i);
    if (firstNote >= 0) {
      const v = voiceId(fresh.grid[firstNote]), r = firstNote % rows;
      api.cmd({ type: 'loop-preview', voice: v, row: r });
      visuals.hit(cellAt(start + firstNote), v, r, position(start + firstNote));
    }
  };
  remixBtn.onclick = () => {
    if (stroke || remixBtn.disabled) return;
    const before = patternState(), start = first(), len = viewSize() * barSize;
    const stepStart = startBar * barSteps, stepLen = viewSize() * barSteps;
    const layersSlice = {};
    for (const id of activeChannels(before)) {
      const sl = before.layers[id].slice(start, start + len);
      if (hasNotes(sl)) layersSlice[id] = sl;
    }
    const slice = {
      grid: before.grid.slice(start, start + len),
      layers: layersSlice,
      drums: before.drums.slice(stepStart, stepStart + stepLen),
      fx: before.fx.slice(stepStart, stepStart + stepLen),
      scratch: before.scratch.slice(stepStart, stepStart + stepLen),
    };
    const trackId = focusTrack ? channel(selected) : null;
    const mutated = MusicLoop.remix(slice, { easy, include404: !deck.hidden, trackId });
    const ids = new Set([...activeChannels(before), ...Object.keys(mutated.layers || {}).map(Number)]);
    const nextLayers = {};
    for (const id of ids) {
      if (trackId != null && id !== trackId) {
        if (before.layers[id]) nextLayers[id] = before.layers[id];
        continue;
      }
      const base = before.layers[id] || '0'.repeat(before.grid.length);
      const clip = mutated.layers?.[id] || '0'.repeat(len);
      const merged = sanitizeLayer(base.slice(0, start) + clip + base.slice(start + len), id);
      if (merged) nextLayers[id] = merged;
    }
    loop.layers = nextLayers;
    loop.grid = composeGrid(nextLayers, before.grid.length);
    if (trackId == null) {
      loop.drums = before.drums.slice(0, stepStart) + mutated.drums + before.drums.slice(stepStart + stepLen);
      loop.fx = before.fx.slice(0, stepStart) + mutated.fx + before.fx.slice(stepStart + stepLen);
      loop.scratch = before.scratch.slice(0, stepStart) + mutated.scratch + before.scratch.slice(stepStart + stepLen);
    }
    commit(before);
    const previewSrc = trackId != null ? (mutated.layers?.[trackId] || '') : mutated.grid;
    const firstNote = previewSrc.search(/[1-9ab]/i);
    if (firstNote >= 0) {
      const v = voiceId(previewSrc[firstNote]), r = firstNote % rows;
      api.cmd({ type: 'loop-preview', voice: v, row: r });
      visuals.hit(cellAt(start + firstNote), v, r, position(start + firstNote));
    } else if (hasDrums(mutated.drums)) {
      const hitStep = mutated.drums.search(/[1-9a-f]/i);
      const pad = hitStep >= 0 ? drumHits(mutated.drums[hitStep])[0] : '';
      if (pad) api.cmd({ type: 'loop-pad', pad });
    }
  };
  demoBtn.onclick = () => {
    if (stroke) return;
    if (recording) { recording = false; rec.setAttribute('aria-pressed', 'false'); }
    if (recording404) { recording404 = false; rec404.setAttribute('aria-pressed', 'false'); }
    const demo = MusicLoop.demos[demoIndex++ % MusicLoop.demos.length];
    const before = snapshot();
    const demoSteps = demo.grid.length / rows;
    loop.layers = demo.layers ? cleanLayers(demo.layers, demo.grid.length) : splitGrid(demo.grid);
    loop.grid = demo.layers ? composeGrid(loop.layers, demo.grid.length) : demo.grid;
    loop.drums = MusicLoop.cleanMask(demo.drums, demoSteps);
    loop.fx = MusicLoop.cleanMask(demo.fx, demoSteps);
    loop.scratch = typeof demo.scratch === 'string' && demo.scratch.length === demoSteps && /^[0-4]+$/.test(demo.scratch)
      ? demo.scratch : '0'.repeat(demoSteps);
    loop.scale = demo.scale || 'sunny';
    loop.bpm = demo.bpm ?? loop.bpm;
    loop.sustain = demo.sustain ?? smoothSustain;
    loop.space = demo.space ?? 60;
    loop.tracks = MusicLoop.cleanTracks(demo.tracks);
    startBar = 0;
    for (const key of ['bpm', 'sustain', 'space']) {
      sliders[key].value = loop[key];
      showValue(key, sliders[key]);
    }
    drawScales();
    drawInstrument();
    drawTracks();
    if (demo.view) visuals.select(demo.view);
    if ((hasDrums(loop.drums) || hasFx(loop.fx) || hasScratch(loop.scratch)) && deck.hidden) {
      deck.hidden = false;
      deckBtn.setAttribute('aria-expanded', 'true');
      showDeckMix();
      drawVinyl();
      syncVinylLoop();
    }
    if (demo.openMixer && mixer.hidden) {
      mixer.hidden = false;
      mixerBtn.setAttribute('aria-expanded', 'true');
      buildTracks();
      drawTracks();
    }
    if (demo.openOrchestra && orchestra.hidden) {
      orchestra.hidden = false;
      tracksBtn.setAttribute('aria-expanded', 'true');
      renderOrchestra();
    }
    activeDemo = demo;
    demoBtn.title = 'Loaded: ' + demo.name + (demo.lesson ? ' — ' + demo.lesson : '') + ' (click for next demo, Ctrl+Z to undo)';
    commit(before, true);
    const firstNote = demo.grid.search(/[1-9ab]/i);
    if (firstNote >= 0) api.cmd({ type: 'loop-preview', voice: voiceId(demo.grid[firstNote]), row: firstNote % rows });
  };
  const isOpen = () => !editor.hidden && !covered && editor.offsetParent !== null && !!editor.closest('#panel.show.open');
  const modalOpen = () => !!document.querySelector('dialog[open], #confirm.on, #meCrop:not([hidden])');
  window.addEventListener('keydown', e => {
    if (!isOpen() || modalOpen() || e.altKey) return;
    if (e.target?.matches?.('input, textarea, select') || e.target?.isContentEditable) return;
    if (e.key === '=' || e.key === '+' || e.key === '-' || e.key === '_' || e.key === '0') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === '=' || e.key === '+') stepZoom(-1, zoomStops);
      else if (e.key === '-' || e.key === '_') stepZoom(1, zoomStops);
      else resetZoom();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === 'a') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) selectAllVisible();
      }
      return;
    }
    if (e.key === 'Escape') {
      if (selectedNotes.size) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) clearSelection(); return; }
      if (selecting) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) { selecting = false; drawInstrument(); } return; }
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNotes.size) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) deleteSelectedNotes();
      return;
    }
    const key = e.key.toLowerCase();
    if (key === ' ' && !e.target?.matches?.('button:not(.loopCell)')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && !play.disabled) play.click();
      return;
    }
    if (key === 'o') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) tracksBtn.click();
      return;
    }
    if (key === 'i') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) { clearSelection(); setFocusTrack(!focusTrack); }
      return;
    }
    if (key === 'm') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) {
        selecting = !selecting;
        if (selecting) { holding = false; erasing = false; }
        drawInstrument();
      }
      return;
    }
    if (key === 'e') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) {
        erasing = !erasing;
        if (erasing) { holding = false; selecting = false; clearSelection(); }
        drawInstrument();
      }
      return;
    }
    if (key === 't') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) {
        holding = !holding;
        if (holding) { erasing = false; selecting = false; clearSelection(); }
        drawInstrument();
      }
      return;
    }
    if (key >= '1' && key <= String(voiceOrder.length)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) {
        erasing = false;
        const id = voiceOrder[+key - 1];
        if (id === 5 && selected >= 5 && selected <= 7) selected = vowel = 5 + ((selected - 4) % 3);
        else selected = id === 5 ? vowel : id;
        drawInstrument();
        audition(easyRow);
      }
      return;
    }
    const pad = padKeys[key];
    if (pad) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) triggerPad(pad);
      return;
    }
    const idx = jamKeys.indexOf(key);
    if (idx < 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    const row = rows - 1 - idx;
    if (easy && row < easyRow) return;
    startHoldLive(key, row);
  });
  window.addEventListener('keyup', e => {
    const key = e.key.toLowerCase();
    if (heldKeys.has(key)) releaseHoldLive(key);
  });
  window.addEventListener('blur', releaseAllHeldKeys);

  // SP-404 FX, drum pads & interactive vinyl turntable
  const labelColors = { sunny: '#ffde85', dreamy: '#bc9bff', starlight: '#75d7ff', night: '#ff8ec6' };
  const padLabels = { kick: 'Kick', snare: 'Snare', hat: 'Hat', clap: 'Clap' };
  const fxLabels = { djfx: 'DJFX', stop: 'Tape Stop', crush: 'Crush', vinyl: 'Vinyl Sim' };
  const fxCycleOrder = [0, fxBits.djfx, fxBits.stop, fxBits.crush, fxBits.vinyl];
  const padTimers = new Map();
  function flashPad(pad) {
    const btn = deck.querySelector('.pads404 [data-pad="' + pad + '"]');
    if (!btn) return;
    btn.classList.add('hit');
    clearTimeout(padTimers.get(pad));
    padTimers.set(pad, setTimeout(() => btn.classList.remove('hit'), 130));
  }
  function syncAutoFxButtons(fxChar) {
    const flags = fxFlags(fxChar);
    autoFxVisual = flags;
    for (const name of fxNames) {
      const btn = deck.querySelector('.fx404 [data-fx="' + name + '"]');
      if (btn) btn.classList.toggle('auto', !!flags[name]);
    }
  }
  function drawDrumStep(step) {
    const rel = step - startBar * barSteps;
    if (rel < 0 || rel >= drumRenderedSteps || !drumCells.length) return;
    const dMask = parseInt(loop.drums[step] || '0', 16) || 0;
    const fxMask = parseInt(loop.fx[step] || '0', 16) || 0;
    const hasStepFx = fxMask !== 0;
    for (let r = 0; r < drumPads.length; r++) {
      const cell = drumCells[r * drumRenderedSteps + rel];
      if (!cell) continue;
      const pad = drumPads[r];
      cell.setAttribute('aria-pressed', String(!!(dMask & drumBits[pad])));
      cell.classList.toggle('hasFx', r === drumPads.length - 1 && hasStepFx);
    }
    const barBeat = 'Bar ' + (1 + Math.floor(step / barSteps)) + ', beat ' + ((step % barSteps) / 2 + 1);
    const scCell = drumCells[drumPads.length * drumRenderedSteps + rel];
    if (scCell) {
      const kind = scratchKind(loop.scratch?.[step]);
      scCell.setAttribute('aria-pressed', String(!!kind));
      scCell.dataset.scratch = kind;
      scCell.title = (kind ? 'Scratch: ' + scratchLabels[kind] : 'Scratch (click to cycle Baby / Chirp / Pull / Spin)') + ' · ' + barBeat;
      scCell.setAttribute('aria-label', scCell.title);
    }
    const fxCell = drumCells[(drumPads.length + 1) * drumRenderedSteps + rel];
    if (fxCell) {
      const activeNames = fxNames.filter(n => fxMask & fxBits[n]);
      const kind = activeNames.length > 1 ? 'mix' : (activeNames[0] || '');
      fxCell.setAttribute('aria-pressed', String(activeNames.length > 0));
      fxCell.dataset.fx = kind;
      fxCell.title = (activeNames.length
        ? '404 FX: ' + activeNames.map(n => fxLabels[n]).join(' + ') + ' (click to cycle, right-click to clear)'
        : '404 FX (click to cycle DJFX / Tape Stop / Crush / Vinyl Sim)') + ' · ' + barBeat;
      fxCell.setAttribute('aria-label', fxCell.title);
    }
  }
  function highlightDrumStep(step) {
    if (!drumCells.length) return;
    const rel = step - startBar * barSteps;
    for (let i = 0; i < drumCells.length; i++) {
      drumCells[i].classList.toggle('now', rel >= 0 && rel < drumRenderedSteps && (i % drumRenderedSteps) === rel);
    }
  }
  function renderDrums() {
    if (deck.hidden) return;
    const steps = viewSize() * barSteps, firstStep = startBar * barSteps;
    drumsGrid.classList.toggle('dense', steps > 32);
    drumsGrid.classList.toggle('ultraDense', steps > 64);
    if (drumRenderedStart !== firstStep || drumRenderedSteps !== steps || !drumCells.length) {
      drumRenderedStart = firstStep;
      drumRenderedSteps = steps;
      drumsGrid.style.setProperty('--drum-cols', steps);
      drumsGrid.textContent = '';
      drumCells = [];
      for (const pad of drumPads) {
        element(drumsGrid, 'span', 'drumLbl', padLabels[pad]);
        for (let s = 0; s < steps; s++) {
          const step = firstStep + s;
          const b = element(drumsGrid, 'button', 'drumCell');
          b.type = 'button';
          b.dataset.pad = pad;
          b.dataset.step = step;
          b.title = padLabels[pad] + ' · Bar ' + (1 + Math.floor(step / barSteps)) + ', beat ' + ((step % barSteps) / 2 + 1);
          b.setAttribute('aria-label', b.title);
          b.onclick = () => {
            const st = +b.dataset.step;
            const before = patternState();
            const updated = toggleBit(loop.drums, st, drumBits[pad]);
            const turningOn = (parseInt(updated[st], 16) || 0) & drumBits[pad];
            loop.drums = updated;
            drawDrumStep(st);
            commit(before);
            if (turningOn) { flashPad(pad); api.cmd({ type: 'loop-pad', pad }); }
          };
          drumCells.push(b);
        }
      }
      element(drumsGrid, 'span', 'drumLbl drumScrtLbl', 'Scrt');
      for (let s = 0; s < steps; s++) {
        const step = firstStep + s;
        const b = element(drumsGrid, 'button', 'drumCell');
        b.type = 'button';
        b.dataset.pad = 'scratch';
        b.dataset.step = step;
        b.onclick = () => {
          const st = +b.dataset.step;
          const before = patternState();
          const cur = parseInt(loop.scratch[st] || '0', 10) || 0;
          const next = (cur + 1) % scratchKinds.length;
          loop.scratch = setStepChar(loop.scratch, st, String(next));
          drawDrumStep(st);
          commit(before);
          if (next) triggerScratch(scratchKinds[next], false);
        };
        b.oncontextmenu = e => {
          e.preventDefault();
          const st = +b.dataset.step;
          if (loop.scratch[st] === '0') return;
          const before = patternState();
          loop.scratch = setStepChar(loop.scratch, st, '0');
          drawDrumStep(st);
          commit(before);
        };
        drumCells.push(b);
      }
      element(drumsGrid, 'span', 'drumLbl drumFxLbl', '404');
      for (let s = 0; s < steps; s++) {
        const step = firstStep + s;
        const b = element(drumsGrid, 'button', 'drumCell');
        b.type = 'button';
        b.dataset.pad = 'fx';
        b.dataset.step = step;
        b.onclick = () => {
          const st = +b.dataset.step;
          const before = patternState();
          const cur = parseInt(loop.fx[st] || '0', 16) || 0;
          const idx = fxCycleOrder.indexOf(cur);
          const nextMask = idx >= 0 ? fxCycleOrder[(idx + 1) % fxCycleOrder.length] : 0;
          loop.fx = setStepChar(loop.fx, st, nextMask.toString(16));
          drawDrumStep(st);
          commit(before);
        };
        b.oncontextmenu = e => {
          e.preventDefault();
          const st = +b.dataset.step;
          if (loop.fx[st] === '0') return;
          const before = patternState();
          loop.fx = setStepChar(loop.fx, st, '0');
          drawDrumStep(st);
          commit(before);
        };
        drumCells.push(b);
      }
    }
    for (let s = 0; s < steps; s++) drawDrumStep(firstStep + s);
    highlightDrumStep(rawCurrent);
  }
  function recordPad(pad) {
    if (stroke) return;
    const steps = loop.drums.length;
    const bit = drumBits[pad];
    if (!bit) return;
    if (clock) {
      const elapsed = Math.max(0, Date.now() - clock.at);
      const step = (clock.step + Math.round(elapsed / clock.ms)) % steps;
      const before = patternState();
      const updated = setBit(loop.drums, step, bit, true);
      if (updated === loop.drums) return;
      loop.drums = updated;
      drawDrumStep(step);
      commit(before);
    } else if (!notes && !drumHitsCount) {
      const step = startBar * barSteps;
      const before = patternState();
      loop.drums = setBit(loop.drums, step, bit, true);
      commit(before);
      active = true;
      api.patch({ music: { source: 'generative', preset: 'loop', ambientOff: false, playing: true } });
    }
  }
  function recordFxAtCurrent() {
    if (stroke || !clock || rawCurrent < 0 || rawCurrent >= loop.fx.length) return;
    const mask = (perf.djfx ? 1 : 0) | (perf.stop ? 2 : 0) | (perf.crush ? 4 : 0) | (perf.vinyl ? 8 : 0);
    if (!mask) return;
    const updated = setBit(loop.fx, rawCurrent, mask, true);
    if (updated === loop.fx) return;
    loop.fx = updated;
    drawDrumStep(rawCurrent);
    save();
  }
  function triggerPad(pad) {
    api.cmd({ type: 'loop-pad', pad });
    flashPad(pad);
    const btn = deck.querySelector('.pads404 [data-pad="' + pad + '"]');
    const [voice, row, x] = padMeta[pad] || [4, 8, 0.5];
    visuals.hit(btn, voice, row, x);
    if (recording || recording404) recordPad(pad);
  }
  function setFx(name, on) {
    perf[name] = !!on;
    const btn = deck.querySelector('.fx404 [data-fx="' + name + '"]');
    if (btn) btn.setAttribute('aria-pressed', String(perf[name]));
    api.cmd({ type: 'loop-fx', [name]: perf[name] });
    if (perf[name] && (recording || recording404)) recordFxAtCurrent();
  }
  rec404.onclick = () => {
    recording404 = !recording404;
    rec404.setAttribute('aria-pressed', String(recording404));
    if (recording404 && (notes || drumHitsCount) && !active) {
      api.patch({ music: { source: 'generative', preset: 'loop', ambientOff: false, playing: true } });
    }
    navigation();
  };
  clear404.onclick = () => {
    if (clear404.disabled || stroke) return;
    const before = patternState();
    loop.drums = '0'.repeat(before.drums.length);
    loop.fx = '0'.repeat(before.fx.length);
    loop.scratch = '0'.repeat(before.scratch.length);
    commit(before);
  };
  for (const btn of deck.querySelectorAll('.fx404 button')) {
    const name = btn.dataset.fx;
    if (btn.dataset.hold) {
      btn.onpointerdown = e => {
        if (e.button !== 0) return;
        btn.setPointerCapture(e.pointerId);
        setFx(name, true);
      };
      btn.onlostpointercapture = () => setFx(name, false);
      btn.onclick = e => { if (e.detail === 0) setFx(name, !perf[name]); };
    } else {
      btn.onclick = () => setFx(name, !perf[name]);
    }
  }
  for (const btn of deck.querySelectorAll('.pads404 button')) {
    btn.onpointerdown = e => { if (e.button === 0) { e.preventDefault(); triggerPad(btn.dataset.pad); } };
    btn.onclick = e => { if (e.detail === 0) triggerPad(btn.dataset.pad); };
  }
  function showDeckMix() {
    fill(filterInput); fill(pitchInput);
    if (drumPunchInput) fill(drumPunchInput);
    if (drumTuneInput) fill(drumTuneInput);
    if (fxDepthInput) fill(fxDepthInput);
    const f = perf.filter;
    filterInput.nextElementSibling.value = Math.abs(f) <= 2 ? 'Flat' : (f < 0 ? 'LP ' + Math.abs(f) + '%' : 'HP ' + f + '%');
    pitchInput.nextElementSibling.value = (perf.pitch > 0 ? '+' : '') + perf.pitch + '%';
    if (drumPunchInput) drumPunchInput.nextElementSibling.value = perf.drumPunch + '%';
    if (drumTuneInput) drumTuneInput.nextElementSibling.value = (perf.drumTune > 0 ? '+' : '') + perf.drumTune + ' st';
    if (fxDepthInput) fxDepthInput.nextElementSibling.value = perf.fxDepth + '%';
  }
  filterInput.oninput = () => { perf.filter = +filterInput.value; showDeckMix(); api.cmd({ type: 'loop-fx', filter: perf.filter }); };
  filterInput.ondblclick = () => { filterInput.value = 0; filterInput.oninput(); };
  pitchInput.oninput = () => { perf.pitch = +pitchInput.value; showDeckMix(); api.cmd({ type: 'loop-fx', pitch: perf.pitch }); };
  pitchInput.ondblclick = () => { pitchInput.value = 0; pitchInput.oninput(); };
  if (drumPunchInput) {
    drumPunchInput.oninput = () => { perf.drumPunch = +drumPunchInput.value; showDeckMix(); api.cmd({ type: 'loop-fx', drumPunch: perf.drumPunch }); };
    drumPunchInput.ondblclick = () => { drumPunchInput.value = 65; drumPunchInput.oninput(); };
  }
  if (drumTuneInput) {
    drumTuneInput.oninput = () => { perf.drumTune = +drumTuneInput.value; showDeckMix(); api.cmd({ type: 'loop-fx', drumTune: perf.drumTune }); };
    drumTuneInput.ondblclick = () => { drumTuneInput.value = 0; drumTuneInput.oninput(); };
  }
  if (fxDepthInput) {
    fxDepthInput.oninput = () => { perf.fxDepth = +fxDepthInput.value; showDeckMix(); api.cmd({ type: 'loop-fx', fxDepth: perf.fxDepth }); };
    fxDepthInput.ondblclick = () => { fxDepthInput.value = 75; fxDepthInput.oninput(); };
  }
  byId('loopDeckReset').onclick = () => {
    for (const k of ['djfx', 'stop', 'crush', 'vinyl']) setFx(k, false);
    perf.filter = perf.pitch = perf.drumTune = 0;
    perf.drumPunch = 65; perf.fxDepth = 75;
    filterInput.value = pitchInput.value = 0;
    if (drumPunchInput) drumPunchInput.value = 65;
    if (drumTuneInput) drumTuneInput.value = 0;
    if (fxDepthInput) fxDepthInput.value = 75;
    showDeckMix();
    api.cmd({ type: 'loop-fx', filter: 0, pitch: 0, drumPunch: 65, drumTune: 0, fxDepth: 75 });
  };
  function currentQuantizedStep() {
    if (!clock) return startBar * barSteps;
    const steps = loop.drums.length;
    const elapsed = Math.max(0, Date.now() - clock.at);
    return (clock.step + Math.round(elapsed / clock.ms)) % steps;
  }
  function recordScratch(kind, stepOverride = -1) {
    if (stroke) return;
    const id = scratchId(kind);
    if (!id) return;
    const step = stepOverride >= 0 ? stepOverride : currentQuantizedStep();
    const before = patternState();
    const updated = setStepChar(loop.scratch, step, String(id));
    if (updated === loop.scratch) return;
    loop.scratch = updated;
    drawDrumStep(step);
    commit(before);
  }
  function triggerScratch(kind, allowRecord = true) {
    spinVel = kind === 'spinback' ? -18 : kind === 'chirp' ? 12 : kind === 'rev' ? -13 : -11;
    api.cmd({ type: 'loop-scratch', spinback: kind === 'spinback', gesture: kind });
    visuals.hit(deck.querySelector('.vinylCuts [data-scratch="' + kind + '"]') || byId('loopSpinBack'), 2, 3, 0.5);
    if (allowRecord && (recording || recording404)) recordScratch(kind);
  }
  for (const btn of deck.querySelectorAll('.vinylCuts button')) {
    btn.onclick = () => triggerScratch(btn.dataset.scratch, true);
  }
  function drawVinyl() {
    const g = vinylCanvas.getContext('2d'), s = vinylCanvas.width, c = s / 2, r = c - 3;
    g.clearRect(0, 0, s, s);
    g.save();
    g.translate(c, c);
    // Outer platter rim (glows when scratching or live/recorded 404 FX active)
    g.beginPath(); g.arc(0, 0, r + 1.5, 0, Math.PI * 2);
    const fxGlow = perf.djfx || autoFxVisual.djfx ? '#ff6e54'
      : perf.stop || autoFxVisual.stop ? '#ffde85'
      : perf.crush || autoFxVisual.crush ? '#72f268'
      : perf.vinyl || autoFxVisual.vinyl ? '#b896ff' : '#2a334e';
    g.fillStyle = scratching ? '#5ccfff' : Math.abs(spinVel) > 1 ? '#ff7eb6' : fxGlow;
    g.fill();
    if (scratching && Math.abs(scratchLiveVel) > 0.05) {
      g.beginPath();
      const sweep = Math.max(-1.4, Math.min(1.4, scratchLiveVel * 1.3));
      g.arc(0, 0, r - 0.5, -Math.PI / 2, -Math.PI / 2 + sweep, sweep < 0);
      g.strokeStyle = sweep < 0 ? '#ff7eb6' : '#46e0b8';
      g.lineWidth = 3;
      g.stroke();
    }
    g.rotate(vinylAngle);
    // Vinyl disc body
    g.beginPath(); g.arc(0, 0, r - 1, 0, Math.PI * 2);
    g.fillStyle = '#11141f'; g.fill();
    // Fine grooves
    g.strokeStyle = '#ffffff14'; g.lineWidth = 0.8;
    for (let gr = 24; gr < r - 4; gr += 4.5) {
      g.beginPath(); g.arc(0, 0, gr, 0, Math.PI * 2); g.stroke();
    }
    // Rotating sheen wedges
    g.fillStyle = '#ffffff10';
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r - 2, -0.35, 0.2); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r - 2, Math.PI - 0.35, Math.PI + 0.2); g.closePath(); g.fill();
    // Center label colored by current scale mood
    g.beginPath(); g.arc(0, 0, 21, 0, Math.PI * 2);
    g.fillStyle = labelColors[loop.scale] || '#ffde85'; g.fill();
    // Strobe / rotation marker line so spin & scratches are clearly visible
    g.strokeStyle = '#101322'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(6, 0); g.lineTo(19, 0); g.stroke();
    g.strokeStyle = scratching ? '#75d7ff' : '#ffffffaa'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(24, 0); g.lineTo(r - 5, 0); g.stroke();
    // Spindle hole
    g.beginPath(); g.arc(0, 0, 4.2, 0, Math.PI * 2);
    g.fillStyle = '#e7f2ff'; g.fill();
    g.restore();
    // Static tonearm stylus dot on upper-right edge
    g.fillStyle = scratching ? '#75d7ff' : '#ff9f66';
    g.beginPath(); g.arc(s - 18, 18, 3.5, 0, Math.PI * 2); g.fill();
  }
  function tickVinyl(now) {
    if (deck.hidden || editor.hidden || !visible || covered) { vinylRaf = 0; return; }
    const dt = vinylLast ? Math.min(0.05, (now - vinylLast) / 1000) : 0.016;
    vinylLast = now;
    if (!scratching) {
      if (Math.abs(spinVel) > 0.2) {
        vinylAngle += spinVel * dt;
        spinVel *= Math.pow(0.04, dt);
      } else {
        spinVel = 0;
        const speed = (active ? 2.1 : 0.25) * (1 + perf.pitch / 100) * (perf.stop || autoFxVisual.stop ? 0.06 : 1);
        vinylAngle += speed * dt;
      }
    }
    drawVinyl();
    vinylRaf = requestAnimationFrame(tickVinyl);
  }
  function syncVinylLoop() {
    if (!deck.hidden && !editor.hidden && visible && !covered) {
      if (!vinylRaf) { vinylLast = 0; vinylRaf = requestAnimationFrame(tickVinyl); }
    } else if (vinylRaf) {
      cancelAnimationFrame(vinylRaf); vinylRaf = 0;
    }
  }
  function pointerAngle(e) {
    const rect = vinylCanvas.getBoundingClientRect();
    return Math.atan2(e.clientY - (rect.top + rect.height / 2), e.clientX - (rect.left + rect.width / 2));
  }
  vinylCanvas.onpointerdown = e => {
    if (e.button !== 0) return;
    vinylCanvas.setPointerCapture(e.pointerId);
    scratching = true;
    scratchAngle = pointerAngle(e);
    scratchSent = performance.now();
    scratchDragStartStep = clock ? currentQuantizedStep() : -1;
    scratchLastDir = 0;
    scratchDirFlips = 0;
    scratchNet = 0;
    scratchLiveVel = 0;
    api.cmd({ type: 'loop-scratch', velocity: 0, active: true });
    drawVinyl();
  };
  vinylCanvas.onpointermove = e => {
    if (!scratching || !vinylCanvas.hasPointerCapture(e.pointerId)) return;
    const angle = pointerAngle(e);
    let delta = angle - scratchAngle;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    scratchAngle = angle;
    vinylAngle += delta;
    scratchNet += delta;
    if (Math.abs(delta) > 0.025) {
      const dir = Math.sign(delta);
      if (scratchLastDir && dir !== scratchLastDir) scratchDirFlips++;
      scratchLastDir = dir;
    }
    const now = performance.now();
    if (now - scratchSent >= 12) {
      const dt = Math.max(0.012, (now - scratchSent) / 1000);
      const velocity = Math.max(-1.25, Math.min(1.25, (delta / dt) / 6.5));
      scratchSent = now;
      scratchLiveVel = velocity;
      api.cmd({ type: 'loop-scratch', velocity, active: true });
    }
    drawVinyl();
  };
  vinylCanvas.onlostpointercapture = () => {
    if (!scratching) return;
    scratching = false;
    scratchLiveVel = 0;
    api.cmd({ type: 'loop-scratch', velocity: 0, active: false });
    if ((recording || recording404) && scratchDragStartStep >= 0 && (scratchDirFlips > 0 || Math.abs(scratchNet) > 0.14)) {
      const kind = scratchDirFlips >= 1 ? 'baby' : scratchNet < 0 ? 'rev' : 'chirp';
      recordScratch(kind, scratchDragStartStep);
    }
    scratchDragStartStep = -1;
    drawVinyl();
  };
  deckBtn.onclick = () => {
    const show = deck.hidden;
    deck.hidden = !show;
    deckBtn.setAttribute('aria-expanded', String(show));
    if (show) { showDeckMix(); drawVinyl(); renderDrums(); }
    syncVinylLoop();
  };
  showDeckMix();

  // Vocal Autotune Track UI (live mic input, single-note target selector, pitch meter & loop-synced take waveform)
  const midiName = m => noteNames[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);
  const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
  const vocalNoteBtns = [];
  if (vocalNotesEl) {
    for (let pc = 0; pc < 12; pc++) {
      const b = element(vocalNotesEl, 'button', noteNames[pc].length > 1 ? 'sharp' : '', noteNames[pc]);
      b.type = 'button';
      b.dataset.pc = String(pc);
      b.onclick = () => {
        const oct = Math.floor(vocalState.targetMidi / 12) - 1;
        vocalState.targetMidi = Math.max(36, Math.min(84, (oct + 1) * 12 + pc));
        renderVocalUi();
        api.cmd({ type: 'loop-vocal', targetMidi: vocalState.targetMidi });
        api.cmd({ type: 'loop-vocal', action: 'audition' });
      };
      vocalNoteBtns.push(b);
    }
  }
  function spectroColor(v) {
    // 0..255 perceptual studio spectrogram ramp: transparent/dark -> violet -> coral-rose -> gold -> white
    if (v < 14) return null;
    const t = Math.min(1, (v - 14) / 241);
    let r, g, b;
    if (t < 0.35) {
      const u = t / 0.35;
      r = Math.round(28 + u * 112);
      g = Math.round(18 + u * 24);
      b = Math.round(68 + u * 96);
    } else if (t < 0.7) {
      const u = (t - 0.35) / 0.35;
      r = Math.round(140 + u * 115);
      g = Math.round(42 + u * 78);
      b = Math.round(164 - u * 18);
    } else {
      const u = (t - 0.7) / 0.3;
      r = 255;
      g = Math.round(120 + u * 125);
      b = Math.round(146 + u * 84);
    }
    const a = (0.28 + t * 0.72).toFixed(2);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }
  function drawVocalWave() {
    if (!vocalWaveCanvas) return;
    const ctx2d = vocalWaveCanvas.getContext('2d');
    const w = vocalWaveCanvas.width, h = vocalWaveCanvas.height;
    ctx2d.clearRect(0, 0, w, h);
    const totalBars = Math.max(1, vocalState.recState !== 'idle' ? bars() : (vocalState.takeBars || bars()));
    const isRec = vocalState.recState === 'recording';
    const isArmed = vocalState.recState === 'armed';

    // When recording live, paint the red progress region + live voice energy from Bar 1 to end of loop
    if (isRec) {
      const progX = Math.max(0, Math.min(w, vocalState.recProgress * w));
      ctx2d.fillStyle = 'rgba(255, 77, 99, 0.16)';
      ctx2d.fillRect(0, 0, progX, h);
      const live = vocalState.recLivePeaks || [];
      if (live.length) {
        const mid = h / 2;
        const barW = w / live.length;
        ctx2d.fillStyle = '#ff5a70';
        for (let i = 0; i < live.length; i++) {
          const v = live[i] || 0;
          if (i / live.length > vocalState.recProgress + 0.015) break;
          const amp = Math.max(1.5, (v / 100) * (h * 0.42));
          ctx2d.fillRect(i * barW + 0.8, mid - amp, Math.max(1.5, barW - 1.6), amp * 2);
        }
      }
      ctx2d.fillStyle = '#ff4d63';
      ctx2d.fillRect(progX - 1.5, 0, 3, h);
    } else if (isArmed) {
      // Amber count-in overlay so it's unmistakable we're waiting for Bar 1
      ctx2d.fillStyle = 'rgba(255, 190, 79, 0.08)';
      ctx2d.fillRect(0, 0, w, h);
    }

    const spec = vocalState.spectro;
    const peaks = vocalState.peaks || [];
    if (!isRec && (spec?.data?.length || peaks.length)) {
      // Draw time-frequency spectrogram showing where recorded vocal audio & harmonics live
      if (spec?.data?.length) {
        const { cols, bands, minHz, maxHz, data } = spec;
        const cellW = w / cols;
        const cellH = h / bands;
        ctx2d.save();
        if (isArmed) ctx2d.globalAlpha = 0.45;
        for (let c = 0; c < cols; c++) {
          const base = c * bands;
          const x = c * cellW;
          for (let b = 0; b < bands; b++) {
            const col = spectroColor(data[base + b]);
            if (!col) continue;
            const y = h - (b + 1) * cellH;
            ctx2d.fillStyle = col;
            ctx2d.fillRect(x, y, Math.ceil(cellW + 0.5), Math.ceil(cellH + 0.5));
          }
        }
        ctx2d.restore();
        // Subtle horizontal guide line at the target autotune note's fundamental frequency
        const tHz = midiHz(vocalState.targetMidi);
        if (tHz >= minHz && tHz <= maxHz) {
          const norm = Math.log(tHz / minHz) / Math.log(maxHz / minHz);
          const ty = Math.round(h * (1 - norm)) + 0.5;
          ctx2d.save();
          ctx2d.strokeStyle = 'rgba(117, 215, 255, 0.55)';
          ctx2d.lineWidth = 1;
          ctx2d.setLineDash([4, 3]);
          ctx2d.beginPath();
          ctx2d.moveTo(0, ty);
          ctx2d.lineTo(w, ty);
          ctx2d.stroke();
          ctx2d.setLineDash([]);
          ctx2d.fillStyle = 'rgba(117, 215, 255, 0.9)';
          ctx2d.font = '600 9px ui-monospace, Consolas, monospace';
          ctx2d.fillText(midiName(vocalState.targetMidi), 4, Math.max(10, ty - 3));
          ctx2d.restore();
        }
      } else if (peaks.length) {
        const mid = h / 2;
        const barW = w / peaks.length;
        ctx2d.fillStyle = '#ff6b9d';
        for (let i = 0; i < peaks.length; i++) {
          const amp = Math.max(2, (peaks[i] / 100) * (h * 0.44));
          ctx2d.fillRect(i * barW + 0.8, mid - amp, Math.max(1.5, barW - 1.6), amp * 2);
        }
      }
    }

    // Bar dividers & Bar 1, Bar 2... labels whenever there's audio, armed, or recording
    if (isRec || isArmed || spec?.data?.length || peaks.length) {
      const labelStep = totalBars > 16 ? 4 : totalBars > 8 ? 2 : 1;
      ctx2d.save();
      ctx2d.font = '600 9px ui-monospace, Consolas, monospace';
      for (let b = 0; b < totalBars; b++) {
        const bx = Math.round((b / totalBars) * w);
        if (b > 0) {
          ctx2d.fillStyle = 'rgba(255, 255, 255, 0.16)';
          ctx2d.fillRect(bx, 0, 1, h);
        }
        if (b % labelStep === 0) {
          ctx2d.fillStyle = 'rgba(255, 255, 255, 0.45)';
          ctx2d.fillText('Bar ' + (b + 1), bx + 4, 11);
        }
      }
      ctx2d.restore();
    }

    if (!isRec && rawCurrent >= 0 && (spec?.data?.length || peaks.length || isArmed)) {
      const steps = loop.grid.length / rows;
      const x = (rawCurrent / steps) * w;
      ctx2d.fillStyle = isArmed ? '#ffbe4f' : '#ffffff';
      ctx2d.fillRect(x - 1, 0, 2, h);
    }
  }
  function renderVocalMeter() {
    if (!vocalLevelEl) return;
    vocalLevelEl.style.width = Math.round(Math.max(0, Math.min(1, vocalState.level)) * 100) + '%';
    const targetName = midiName(vocalState.targetMidi);
    if (vocalState.micOn && vocalState.voiced && vocalState.detectedHz > 0) {
      vocalDetectedEl.textContent = 'Detected: ' + midiName(vocalState.detectedMidi) + ' (' + Math.round(vocalState.detectedHz) + ' Hz)';
      const cents = vocalState.shiftCents;
      const sign = cents > 0 ? '+' : '';
      vocalShiftEl.textContent = vocalState.bypass ? 'Bypassed' : '→ ' + targetName + ' (' + sign + cents + '¢)';
    } else {
      vocalDetectedEl.textContent = vocalState.micOn ? 'Detected: —' : 'Mic off';
      vocalShiftEl.textContent = 'Target: ' + targetName;
    }
  }
  function renderVocalBanner() {
    if (!vocalBannerEl) return;
    const st = vocalState.recState;
    const totalBars = bars();
    const uiState = st !== 'idle' ? st : vocalState.justSaved ? 'saved' : 'idle';
    vocalBannerEl.dataset.state = uiState;
    if (vocalWaveRowEl) vocalWaveRowEl.dataset.state = st;
    if (st === 'armed') {
      const b = Math.max(1, vocalState.countInBeats || 1);
      vocalBannerMainEl.textContent = 'COUNT-IN: ' + b;
      vocalBannerSubEl.textContent = 'Get ready — recording starts automatically on Bar 1 (' + b + (b === 1 ? ' beat' : ' beats') + ' left)';
    } else if (st === 'recording') {
      const pct = Math.min(100, Math.round((vocalState.recProgress || 0) * 100));
      const curBar = Math.min(totalBars, 1 + Math.floor((vocalState.recProgress || 0) * totalBars));
      vocalBannerMainEl.textContent = 'RECORDING NOW · Bar ' + curBar + ' of ' + totalBars + ' (' + pct + '%)';
      vocalBannerSubEl.textContent = 'Sing into your mic — auto-saves at the end of Bar ' + totalBars + ' (or click Stop & Save)';
    } else if (vocalState.justSaved) {
      vocalBannerMainEl.textContent = 'Take saved! Looping now';
      vocalBannerSubEl.textContent = 'Your autotuned vocal is now looping in sync — click Record Take anytime to re-record';
    } else if (vocalState.hasTake) {
      vocalBannerMainEl.textContent = active ? 'Playing recorded vocal loop' : 'Vocal loop ready';
      vocalBannerSubEl.textContent = 'Click Record Take to record a fresh take from Bar 1, or Clear Take to remove it';
    } else {
      vocalBannerMainEl.textContent = 'Ready to record';
      vocalBannerSubEl.textContent = 'Click Record Take — it turns on your mic, counts you in, and records 1 full loop from Bar 1';
    }
  }
  function renderVocalUi() {
    if (!vocalBtn) return;
    const pc = ((vocalState.targetMidi % 12) + 12) % 12;
    const oct = Math.floor(vocalState.targetMidi / 12) - 1;
    const name = midiName(vocalState.targetMidi);
    const st = vocalState.recState;
    vocalBtn.dataset.live = String(vocalState.micOn || st !== 'idle');
    vocalBtn.dataset.hasTake = String(vocalState.hasTake);
    vocalMicBtn.setAttribute('aria-pressed', String(vocalState.micOn));
    vocalMicBtn.textContent = vocalState.micOn ? 'Mic Live' : 'Mic On';
    vocalRecBtn.setAttribute('aria-pressed', String(st === 'recording'));
    vocalRecBtn.dataset.state = st;
    vocalRecBtn.textContent = st === 'armed' ? 'Cancel (' + Math.max(1, vocalState.countInBeats || 1) + ')'
      : st === 'recording' ? 'Stop & Save'
      : vocalState.hasTake ? 'Re-record' : 'Record Take';
    vocalMonBtn.setAttribute('aria-pressed', String(vocalState.monitor));
    vocalBypassBtn.setAttribute('aria-pressed', String(vocalState.bypass));
    vocalClearBtn.disabled = !vocalState.hasTake || st === 'recording';
    vocalNoteLabel.textContent = name + ' · ' + midiHz(vocalState.targetMidi).toFixed(1) + ' Hz';
    for (const b of vocalNoteBtns) b.setAttribute('aria-pressed', String(+b.dataset.pc === pc));
    if (vocalOctsEl) {
      for (const b of vocalOctsEl.children) b.setAttribute('aria-pressed', String(+b.dataset.oct === oct));
    }
    const syncSlider = (el, val) => {
      if (!el) return;
      if (!el.matches(':active')) el.value = val;
      fill(el);
      el.nextElementSibling.value = val + '%';
    };
    syncSlider(vocalGainIn, vocalState.micGain);
    syncSlider(vocalStrengthIn, vocalState.strength);
    syncSlider(vocalSpeedIn, vocalState.speed);
    syncSlider(vocalMixIn, vocalState.mix);
    vocalStatusEl.classList.toggle('err', !!vocalState.error);
    vocalStatusEl.textContent = vocalState.error ? vocalState.error
      : st === 'armed' ? 'Waiting for Bar 1…'
      : st === 'recording' ? 'Recording autotuned vocal to ' + name + '…'
      : vocalState.micOn ? (vocalState.bypass ? 'Mic live (autotune bypassed)' : 'Mic live · Autotuning voice to ' + name)
      : vocalState.hasTake ? 'Recorded vocal loop ready (' + vocalState.takeBars + (vocalState.takeBars === 1 ? ' bar' : ' bars') + ')'
      : 'Mic off · Sing or speak to autotune to a specific note';
    const waveRow = vocalWaveCanvas?.parentElement;
    if (waveRow) waveRow.classList.toggle('hasTake', vocalState.hasTake || st !== 'idle');
    if (vocalTakeInfoEl) {
      vocalTakeInfoEl.textContent = st === 'recording' ? ''
        : st === 'armed' ? 'Starting at Bar 1…'
        : vocalState.hasTake ? 'Vocal take (' + vocalState.takeBars + (vocalState.takeBars === 1 ? ' bar' : ' bars') + ') · Loops with track'
        : 'No recorded take yet — click Record Take to capture a vocal loop';
    }
    renderVocalBanner();
    renderVocalMeter();
    drawVocalWave();
  }
  if (vocalBtn) {
    vocalBtn.onclick = () => {
      const show = vocalPanel.hidden;
      vocalPanel.hidden = !show;
      vocalBtn.setAttribute('aria-expanded', String(show));
      if (show) {
        api.cmd({ type: 'loop-vocal', action: 'sync' });
        renderVocalUi();
      }
    };
    vocalMicBtn.onclick = () => {
      api.cmd({ type: 'loop-vocal', action: 'mic', on: !vocalState.micOn });
    };
    vocalRecBtn.onclick = () => {
      const next = vocalState.recState === 'idle';
      api.cmd({ type: 'loop-vocal', action: 'record', on: next });
    };
    vocalMonBtn.onclick = () => {
      vocalState.monitor = !vocalState.monitor;
      renderVocalUi();
      api.cmd({ type: 'loop-vocal', monitor: vocalState.monitor });
    };
    vocalBypassBtn.onclick = () => {
      vocalState.bypass = !vocalState.bypass;
      renderVocalUi();
      api.cmd({ type: 'loop-vocal', bypass: vocalState.bypass });
    };
    vocalClearBtn.onclick = () => {
      api.cmd({ type: 'loop-vocal', action: 'clear' });
    };
    vocalAuditionBtn.onclick = () => {
      api.cmd({ type: 'loop-vocal', action: 'audition' });
    };
    if (vocalOctsEl) {
      vocalOctsEl.onclick = e => {
        const oct = e.target.dataset?.oct;
        if (oct == null) return;
        const pc = ((vocalState.targetMidi % 12) + 12) % 12;
        vocalState.targetMidi = Math.max(36, Math.min(84, (+oct + 1) * 12 + pc));
        renderVocalUi();
        api.cmd({ type: 'loop-vocal', targetMidi: vocalState.targetMidi });
        api.cmd({ type: 'loop-vocal', action: 'audition' });
      };
    }
    if (vocalGainIn) {
      vocalGainIn.oninput = () => {
        vocalState.micGain = +vocalGainIn.value;
        fill(vocalGainIn);
        vocalGainIn.nextElementSibling.value = vocalState.micGain + '%';
        api.cmd({ type: 'loop-vocal', micGain: vocalState.micGain });
      };
      vocalGainIn.ondblclick = () => { vocalGainIn.value = 150; vocalGainIn.oninput(); };
    }
    vocalStrengthIn.oninput = () => {
      vocalState.strength = +vocalStrengthIn.value;
      fill(vocalStrengthIn);
      vocalStrengthIn.nextElementSibling.value = vocalState.strength + '%';
      api.cmd({ type: 'loop-vocal', strength: vocalState.strength });
    };
    vocalSpeedIn.oninput = () => {
      vocalState.speed = +vocalSpeedIn.value;
      fill(vocalSpeedIn);
      vocalSpeedIn.nextElementSibling.value = vocalState.speed + '%';
      api.cmd({ type: 'loop-vocal', speed: vocalState.speed });
    };
    vocalMixIn.oninput = () => {
      vocalState.mix = +vocalMixIn.value;
      fill(vocalMixIn);
      vocalMixIn.nextElementSibling.value = vocalState.mix + '%';
      api.cmd({ type: 'loop-vocal', mix: vocalState.mix });
    };
    renderVocalUi();
  }

  // Multi-Track Orchestrator (DAW track lanes, per-bar clips, auto-part & ensemble arranger)
  function highlightOrchBar(playingBar) {
    if (orchestra.hidden) return;
    for (const el of lanesEl.querySelectorAll('.orchBar')) {
      el.classList.toggle('playing', playingBar >= 0 && +el.dataset.bar === playingBar);
    }
  }
  function miniClipSvg(hits, color) {
    if (!hits.length) return '';
    let rects = '';
    for (const [s, r, span] of hits) {
      const x = (s / barSteps) * 100;
      const w = Math.max(9, (span / barSteps) * 100 - 1.5);
      const y = (r / rows) * 86 + 7;
      rects += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="7.5" rx="2" fill="' + color + '"/>';
    }
    return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' + rects + '</svg>';
  }
  function renderOrchestra() {
    if (orchestra.hidden) return;
    const totalBars = bars(), activeCh = activeChannels(loop), focusCh = channel(selected);
    const gains = MusicLoop.trackGains(loop.tracks);
    const hasDrumTrack = hasDrums(loop.drums) || !deck.hidden;
    const laneIds = [...activeCh];
    if (!laneIds.includes(focusCh)) laneIds.unshift(focusCh);
    if (hasDrumTrack) laneIds.push('drums');
    const overlapTag = hasOverlaps(loop) ? ' · Layered unisons active' : '';
    orchMeta.textContent = activeTrackCount() + (activeTrackCount() === 1 ? ' active track' : ' active tracks') + overlapTag;
    ghostBtn.setAttribute('aria-pressed', String(showGhosts));
    const maxVisibleBars = Math.min(maxZoom, Math.max(16, viewSize()));
    const winStart = totalBars <= maxVisibleBars ? 0 : Math.max(0, Math.min(totalBars - maxVisibleBars, startBar - Math.floor((maxVisibleBars - viewSize()) / 2)));
    const winCount = Math.min(totalBars, maxVisibleBars);
    const playingBar = rawCurrent >= 0 ? Math.floor(rawCurrent / barSteps) : -1;
    lanesEl.textContent = '';
    for (const id of laneIds) {
      const isDrums = id === 'drums';
      const tr = loop.tracks[id] || { volume: 100, pan: 0, mute: false, solo: false, octave: 0, space: 100 };
      const summary = barSummary(loop, id);
      const totalCount = isDrums ? drumHitsCount : layerNoteCount(loop.layers[id]);
      const lane = element(lanesEl, 'div', 'orchLane');
      lane.dataset.voice = id;
      lane.classList.toggle('focused', !isDrums && focusTrack && focusCh === id);
      lane.classList.toggle('muted', gains[id] === 0);
      const head = element(lane, 'div', 'orchLaneHead');
      const selBtn = element(head, 'button', 'orchTrackSel');
      selBtn.type = 'button';
      selBtn.title = isDrums ? 'Open 404 drum sequencer' : 'Select ' + channelName(id) + ' (click again to toggle Focus)';
      selBtn.append(channelName(id));
      element(selBtn, 'span', 'orchTrackCount', String(totalCount));
      selBtn.onclick = () => {
        if (isDrums) {
          if (deck.hidden) deckBtn.click();
          return;
        }
        if (focusCh === id) setFocusTrack(!focusTrack, id);
        else { setFocusTrack(true, id); audition(easyRow); }
      };
      const btns = element(head, 'div', 'orchLaneBtns');
      if (!isDrums) {
        const fBtn = element(btns, 'button', '', 'F');
        fBtn.type = 'button'; fBtn.dataset.act = 'focus';
        fBtn.setAttribute('aria-pressed', String(focusTrack && focusCh === id));
        fBtn.title = 'Focus piano roll on ' + channelName(id) + ' with ghost notes';
        fBtn.onclick = () => setFocusTrack(!(focusTrack && focusCh === id), id);
      }
      const mBtn = element(btns, 'button', '', 'M');
      mBtn.type = 'button'; mBtn.dataset.act = 'mute';
      mBtn.setAttribute('aria-pressed', String(tr.mute));
      mBtn.title = 'Mute ' + channelName(id);
      mBtn.onclick = () => { loop.tracks[id].mute = !loop.tracks[id].mute; drawTracks(); renderHeldBars(); renderOrchestra(); save(); };
      const sBtn = element(btns, 'button', '', 'S');
      sBtn.type = 'button'; sBtn.dataset.act = 'solo';
      sBtn.setAttribute('aria-pressed', String(tr.solo));
      sBtn.title = 'Solo ' + channelName(id);
      sBtn.onclick = () => { loop.tracks[id].solo = !loop.tracks[id].solo; drawTracks(); renderHeldBars(); renderOrchestra(); save(); };
      if (!isDrums) {
        const octBtn = element(btns, 'button', '', tr.octave > 0 ? '+1' : tr.octave < 0 ? '-1' : '0');
        octBtn.type = 'button'; octBtn.dataset.act = 'oct'; octBtn.dataset.oct = String(tr.octave);
        octBtn.title = 'Octave transpose (' + (tr.octave > 0 ? '+1' : tr.octave) + ') — click to shift register';
        octBtn.onclick = () => {
          const nextOct = tr.octave === 0 ? 1 : tr.octave === 1 ? -1 : 0;
          loop.tracks[id].octave = nextOct;
          drawTracks(); drawInstrument(); save();
          api.cmd({ type: 'loop-preview', voice: id === 5 ? vowel : id, row: easyRow });
        };
      }
      const genBtn = element(btns, 'button', '', '✦');
      genBtn.type = 'button'; genBtn.dataset.act = 'gen';
      genBtn.title = 'Generate harmonized ' + channelName(id) + ' part across the song (Ctrl+Z to undo)';
      genBtn.onclick = () => {
        if (stroke) return;
        const before = patternState();
        const gen = MusicLoop.generatePart(loop, id, { startBar: 0, barCount: bars(), easy });
        loop.layers = gen.layers;
        loop.grid = gen.grid;
        loop.drums = gen.drums;
        if (isDrums && deck.hidden) deckBtn.click();
        commit(before);
        if (!isDrums) api.cmd({ type: 'loop-preview', voice: id === 5 ? vowel : id, row: easyRow });
      };
      if (!isDrums) {
        const dupBtn = element(btns, 'button', '', '⧉');
        dupBtn.type = 'button'; dupBtn.dataset.act = 'dup';
        dupBtn.disabled = totalCount === 0;
        dupBtn.title = 'Layer / double ' + channelName(id) + ' onto the next empty instrument';
        dupBtn.onclick = () => {
          if (stroke || !totalCount) return;
          const emptyTarget = voiceOrder.find(v => v !== id && !loop.layers[v]) || voiceOrder.find(v => v !== id);
          if (!emptyTarget) return;
          const before = snapshot();
          duplicateTrack(loop, id, emptyTarget);
          activeDemo = { name: 'Layered ' + channelName(id) + ' + ' + channelName(emptyTarget), lesson: 'Duplicated onto ' + channelName(emptyTarget) + ' for instant unison orchestration.' };
          commit(before, true);
          api.cmd({ type: 'loop-preview', voice: emptyTarget, row: easyRow });
        };
      }
      const clrBtn = element(btns, 'button', '', '×');
      clrBtn.type = 'button'; clrBtn.dataset.act = 'clear';
      clrBtn.disabled = totalCount === 0;
      clrBtn.title = 'Clear ' + channelName(id) + ' track (Ctrl+Z to undo)';
      clrBtn.onclick = () => {
        if (stroke || !totalCount) return;
        const before = patternState();
        if (isDrums) loop.drums = '0'.repeat(before.drums.length);
        else setLayer(loop, id, '0'.repeat(before.grid.length));
        commit(before);
      };
      const timeline = element(lane, 'div', 'orchTimeline');
      timeline.style.setProperty('--orch-bars', winCount);
      const clipColor = isDrums ? '#ff9f66' : colors[id];
      for (let k = 0; k < winCount; k++) {
        const b = winStart + k;
        const info = summary[b] || { count: 0, hits: [] };
        const barEl = element(timeline, 'button', 'orchBar');
        barEl.type = 'button';
        barEl.dataset.bar = b;
        barEl.dataset.voice = id;
        barEl.classList.toggle('inView', b >= startBar && b < startBar + viewSize());
        barEl.classList.toggle('hasNotes', info.count > 0);
        barEl.classList.toggle('playing', b === playingBar);
        barEl.title = channelName(id) + ' · Bar ' + (b + 1) + (info.count ? ' (' + info.count + ' hits)' : ' (empty)') + ' · Click to focus, Shift+click to copy previous bar, Right-click to clear';
        element(barEl, 'span', 'orchBarNum', String(b + 1));
        if (info.hits.length) barEl.insertAdjacentHTML('beforeend', miniClipSvg(info.hits, clipColor));
        barEl.onclick = e => {
          if (e.shiftKey) {
            let srcBar = -1;
            for (let p = b - 1; p >= 0; p--) if (summary[p]?.count) { srcBar = p; break; }
            if (srcBar < 0) {
              for (let p = 0; p < totalBars; p++) if (p !== b && summary[p]?.count) { srcBar = p; break; }
            }
            if (srcBar >= 0) {
              const before = patternState();
              if (copyTrackBar(loop, id, srcBar, b)) commit(before);
            }
            return;
          }
          if (b < startBar || b >= startBar + viewSize()) moveTo(b);
          if (isDrums) { if (deck.hidden) deckBtn.click(); }
          else setFocusTrack(true, id);
        };
        barEl.oncontextmenu = e => {
          e.preventDefault();
          if (!info.count) return;
          const before = patternState();
          if (clearTrackBar(loop, id, b)) commit(before);
        };
      }
    }
    // Render quick "+ Add track" pills for inactive instruments/drums
    addTrackEl.textContent = '';
    for (const id of allTracks) {
      if (laneIds.includes(id)) continue;
      const b = element(addTrackEl, 'button', '', '+ ' + channelName(id));
      b.type = 'button';
      b.dataset.voice = id;
      b.title = id === 'vocal'
        ? 'Open Vocal Autotune track (live mic tuned to a specific note)'
        : 'Add ' + channelName(id) + ' track (Shift+click to auto-generate a harmonized part)';
      b.onclick = e => {
        if (id === 'vocal') {
          if (vocalPanel.hidden) vocalBtn.click();
          return;
        }
        if (e.shiftKey) {
          const before = patternState();
          const gen = MusicLoop.generatePart(loop, id, { startBar: 0, barCount: bars(), easy });
          loop.layers = gen.layers;
          loop.grid = gen.grid;
          loop.drums = gen.drums;
          if (id === 'drums' && deck.hidden) deckBtn.click();
          commit(before);
          return;
        }
        if (id === 'drums') {
          if (deck.hidden) deckBtn.click();
          renderOrchestra();
        } else {
          setFocusTrack(true, id);
          audition(easyRow);
        }
      };
    }
  }
  tracksBtn.onclick = () => {
    const show = orchestra.hidden;
    orchestra.hidden = !show;
    tracksBtn.setAttribute('aria-expanded', String(show));
    if (show) renderOrchestra();
  };
  ghostBtn.onclick = () => {
    showGhosts = !showGhosts;
    ghostBtn.setAttribute('aria-pressed', String(showGhosts));
    renderHeldBars();
  };
  orchestrateBtn.onclick = () => {
    if (stroke) return;
    const before = snapshot();
    const res = MusicLoop.orchestrate(loop, { ensemble: ensembleSel.value, startBar: 0, barCount: bars(), easy });
    loop.layers = res.layers;
    loop.grid = res.grid;
    loop.drums = res.drums;
    loop.fx = res.fx;
    loop.tracks = res.tracks;
    if ((hasDrums(loop.drums) || hasFx(loop.fx)) && deck.hidden) {
      deck.hidden = false;
      deckBtn.setAttribute('aria-expanded', 'true');
      showDeckMix();
      drawVinyl();
      syncVinylLoop();
    }
    drawTracks();
    drawInstrument();
    activeDemo = { name: 'Orchestrated: ' + res.ensemble.name, lesson: res.ensemble.desc };
    commit(before, true);
    const firstNote = loop.grid.search(/[1-9ab]/i);
    if (firstNote >= 0) api.cmd({ type: 'loop-preview', voice: voiceId(loop.grid[firstNote]), row: firstNote % rows });
  };

  // Per-instrument track mixer (volume, stereo pan, stage depth, octave, mute, solo)
  function panLabel(v) { return Math.abs(v) <= 2 ? 'C' : (v < 0 ? 'L' + Math.abs(v) : 'R' + v); }
  function buildTracks() {
    if (trackStrips.size) return;
    for (const id of allTracks) {
      const noOctave = id === 'drums' || id === 'vocal';
      const name = channelName(id);
      const strip = element(tracksEl, 'div', 'mixStrip');
      strip.dataset.voice = id;
      const top = element(strip, 'div', 'mixTop');
      element(top, 'span', 'mixName', name);
      const muteBtn = element(top, 'button', '', 'M');
      muteBtn.type = 'button'; muteBtn.dataset.act = 'mute'; muteBtn.title = 'Mute ' + name;
      const soloBtn = element(top, 'button', '', 'S');
      soloBtn.type = 'button'; soloBtn.dataset.act = 'solo'; soloBtn.title = 'Solo ' + name;
      const volRow = element(strip, 'label', 'mixRow');
      volRow.append('Vol');
      const vol = document.createElement('input');
      vol.type = 'range'; vol.min = 0; vol.max = 125; vol.value = 100; vol.dataset.field = 'volume';
      const volOut = document.createElement('output');
      volRow.append(vol, volOut);
      const panRow = element(strip, 'label', 'mixRow');
      panRow.append('Pan');
      const pan = document.createElement('input');
      pan.type = 'range'; pan.min = -100; pan.max = 100; pan.value = 0; pan.dataset.field = 'pan';
      const panOut = document.createElement('output');
      panRow.append(pan, panOut);
      const depthRow = element(strip, 'label', 'mixRow');
      depthRow.title = 'Stage depth (reverb & stereo room send). 0% is dry upfront, 100% is full hall.';
      depthRow.append('Depth');
      const depth = document.createElement('input');
      depth.type = 'range'; depth.min = 0; depth.max = 100; depth.value = 100; depth.dataset.field = 'space';
      const depthOut = document.createElement('output');
      depthRow.append(depth, depthOut);
      let octBtns = null;
      if (!noOctave) {
        const octRow = element(strip, 'div', 'mixOctRow');
        octRow.append('Oct');
        const group = element(octRow, 'div', 'mixOctBtns');
        octBtns = [-1, 0, 1].map(o => {
          const b = element(group, 'button', '', o > 0 ? '+1' : String(o));
          b.type = 'button'; b.dataset.oct = String(o);
          b.title = 'Transpose ' + name + ' by ' + o + ' octave';
          b.onclick = () => { loop.tracks[id].octave = o; drawTracks(); drawInstrument(); save(); };
          return b;
        });
      }
      muteBtn.onclick = () => { loop.tracks[id].mute = !loop.tracks[id].mute; drawTracks(); renderHeldBars(); renderOrchestra(); save(); };
      soloBtn.onclick = () => { loop.tracks[id].solo = !loop.tracks[id].solo; drawTracks(); renderHeldBars(); renderOrchestra(); save(); };
      vol.oninput = () => { loop.tracks[id].volume = +vol.value; drawTracks(); save(); };
      vol.ondblclick = () => { vol.value = 100; vol.oninput(); };
      pan.oninput = () => { loop.tracks[id].pan = +pan.value; drawTracks(); save(); };
      pan.ondblclick = () => { pan.value = 0; pan.oninput(); };
      depth.oninput = () => { loop.tracks[id].space = +depth.value; drawTracks(); save(); };
      depth.ondblclick = () => { depth.value = 100; depth.oninput(); };
      trackStrips.set(id, { strip, muteBtn, soloBtn, vol, volOut, pan, panOut, depth, depthOut, octBtns });
    }
  }
  function drawTracks() {
    if (!trackStrips.size) return;
    const gains = MusicLoop.trackGains(loop.tracks);
    for (const [id, ui] of trackStrips) {
      const t = loop.tracks[id];
      ui.strip.classList.toggle('muted', gains[id] === 0);
      ui.muteBtn.setAttribute('aria-pressed', String(t.mute));
      ui.soloBtn.setAttribute('aria-pressed', String(t.solo));
      if (!ui.vol.matches(':active')) ui.vol.value = t.volume;
      fill(ui.vol);
      ui.volOut.value = t.volume + '%';
      if (!ui.pan.matches(':active')) ui.pan.value = t.pan;
      fill(ui.pan);
      ui.panOut.value = panLabel(t.pan);
      if (!ui.depth.matches(':active')) ui.depth.value = t.space;
      fill(ui.depth);
      ui.depthOut.value = t.space + '%';
      if (ui.octBtns) {
        for (const b of ui.octBtns) b.setAttribute('aria-pressed', String(+b.dataset.oct === t.octave));
      }
    }
  }
  mixerBtn.onclick = () => {
    const show = mixer.hidden;
    mixer.hidden = !show;
    mixerBtn.setAttribute('aria-expanded', String(show));
    if (show) { buildTracks(); drawTracks(); }
  };
  byId('loopMixReset').onclick = () => {
    loop.tracks = MusicLoop.cleanTracks();
    drawTracks();
    drawInstrument();
    renderOrchestra();
    save();
  };

  // Share codes, Together chat sharing, and file export/import
  function setShareStatus(text) {
    shareMsg.textContent = text;
  }
  function loadLoop(input, playNow = false) {
    const decoded = MusicLoop.decode(input);
    if (!decoded || !hasNotes(decoded.grid, decoded.drums, decoded.layers)) {
      setShareStatus('That code or file is not a valid Drift loop.');
      return false;
    }
    const before = snapshot();
    Object.assign(loop, decoded);
    startBar = 0;
    for (const key of ['bpm', 'tune', 'sustain', 'space']) {
      sliders[key].value = loop[key];
      showValue(key, sliders[key]);
    }
    drawScales();
    drawInstrument();
    drawTracks();
    if ((hasDrums(loop.drums) || hasFx(loop.fx)) && deck.hidden) {
      deck.hidden = false;
      deckBtn.setAttribute('aria-expanded', 'true');
      showDeckMix();
      drawVinyl();
      syncVinylLoop();
    }
    if (hasOverlaps(loop) && orchestra.hidden) {
      orchestra.hidden = false;
      tracksBtn.setAttribute('aria-expanded', 'true');
      renderOrchestra();
    }
    commit(before);
    setShareStatus('Loaded: ' + MusicLoop.summarize(loop));
    if (playNow) api.patch({ music: { source: 'generative', preset: 'loop', ambientOff: false, playing: true } });
    return true;
  }
  shareBtn.onclick = () => {
    const show = sharePanel.hidden;
    sharePanel.hidden = !show;
    shareBtn.setAttribute('aria-expanded', String(show));
  };
  copyCodeBtn.onclick = () => {
    if (copyCodeBtn.disabled) return;
    const code = MusicLoop.encode(loop);
    api.cmd({ type: 'clip', text: code });
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).catch(() => {});
    setShareStatus('Share code copied! Paste it in Together chat or anywhere.');
  };
  sendChatBtn.onclick = async () => {
    if (sendChatBtn.disabled) return;
    const ui = window.chatUI, sel = ui?.sel?.(), info = ui?.info?.();
    const hub = sel && info?.hubs?.find(h => h.id === sel.hub && h.status === 'connected');
    if (!hub || !sel.ch) {
      setShareStatus('Join a Together chat room first, or use Copy code.');
      return;
    }
    const code = MusicLoop.encode(loop);
    const res = await api.chat('send', sel.hub, sel.ch, code).catch(() => ({ error: 'Could not send to chat.' }));
    setShareStatus(res?.error ? res.error : 'Shared in Together chat!');
  };
  exportBtn.onclick = async () => {
    if (exportBtn.disabled || !api.exportLoop) return;
    const res = await api.exportLoop({ ...loop, tracks: MusicLoop.cleanTracks(loop.tracks) });
    if (res?.canceled) return;
    setShareStatus(res?.ok ? 'Exported ' + res.name : (res?.error || 'Could not export loop.'));
  };
  importBtn.onclick = async () => {
    if (!api.importLoop) return;
    const res = await api.importLoop();
    if (res?.canceled) return;
    if (res?.ok && res.loop) {
      loadLoop(res.loop, false);
      setShareStatus('Imported ' + res.name + ' (' + MusicLoop.summarize(res.loop) + ')');
    } else {
      setShareStatus(res?.error || 'Could not import loop.');
    }
  };
  loadCodeBtn.onclick = () => {
    if (loadLoop(codeIn.value, false)) codeIn.value = '';
  };
  codeIn.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Enter') loadCodeBtn.click();
  };

  function isResizeEdge(cell, clientX) {
    if (!cell?.matches('.loopCell') || cell.getAttribute('aria-pressed') !== 'true') return false;
    const hold = cell.dataset.hold;
    if (hold && hold !== 'end') return false;
    const rect = cell.getBoundingClientRect();
    return clientX >= rect.right - Math.min(9, rect.width * 0.28);
  }
  function gridTargetAt(clientX, clientY) {
    const el = document.elementFromPoint(clientX, clientY);
    if (el?.matches?.('.loopCell')) {
      const idx = +el.dataset.index;
      return { step: Math.floor(idx / rows), row: idx % rows };
    }
    const row = pitchRowAtY(clientY);
    const stride = easy ? 2 : 1;
    let bestStep = startBar * barSteps, bestDist = Infinity;
    for (let s = 0; s < columns.length; s += stride) {
      const rect = columns[s].getBoundingClientRect();
      if (!rect.width) continue;
      if (clientX >= rect.left && clientX <= rect.right) return { step: startBar * barSteps + s, row };
      const d = Math.abs(clientX - (rect.left + rect.width / 2));
      if (d < bestDist) { bestDist = d; bestStep = startBar * barSteps + s; }
    }
    return { step: bestStep, row };
  }
  function findNoteAt(i) {
    if (focusTrack) {
      const layerId = channel(selected);
      const layer = getLayer(loop, layerId);
      const head = noteHead(layer, i);
      if (head < 0) return null;
      return { layerId, layer, head, voice: voiceId(layer[head]), span: noteSpan(layer, head) };
    }
    for (let k = voiceOrder.length - 1; k >= 0; k--) {
      const layerId = voiceOrder[k];
      const layer = loop.layers?.[layerId];
      if (!layer || layer[i] === '0') continue;
      const head = noteHead(layer, i);
      if (head >= 0) return { layerId, layer, head, voice: voiceId(layer[head]), span: noteSpan(layer, head) };
    }
    return null;
  }
  const noteKey = (layerId, head) => layerId + ':' + head;
  function parseNoteKey(k) {
    const idx = k.indexOf(':');
    return { layerId: +k.slice(0, idx), head: +k.slice(idx + 1) };
  }
  function refreshSelectedHeads() {
    selectedHeads.clear();
    const focusCh = focusTrack ? channel(selected) : null;
    for (const k of [...selectedNotes]) {
      const { layerId, head } = parseNoteKey(k);
      const layer = loop.layers?.[layerId];
      if (!layer || head < 0 || head >= layer.length || !voiceId(layer[head]) || (focusCh != null && layerId !== focusCh)) {
        selectedNotes.delete(k);
        continue;
      }
      selectedHeads.add(head);
    }
  }
  function syncSelectionClasses() {
    refreshSelectedHeads();
    const base = first();
    for (let idx = 0; idx < cells.length; idx++) {
      const i = base + idx;
      const cell = cells[idx];
      const holdState = cell.dataset.hold;
      cell.classList.toggle('selected', selectedHeads.has(i) && !holdState);
      cell.classList.toggle('dragging', (draggingHead === i || draggingHeads.has(i)) && !holdState);
    }
    syncHeldHighlight();
    navigation();
  }
  function clearSelection() {
    if (!selectedNotes.size && !selectedHeads.size) return;
    selectedNotes.clear();
    selectedHeads.clear();
    syncSelectionClasses();
  }
  function collectVisibleNotes() {
    const winStartStep = startBar * barSteps;
    const winEndStep = winStartStep + viewSize() * barSteps;
    const stride = easy ? 2 : 1;
    const minRow = easy ? easyRow : 0;
    const ids = focusTrack ? [channel(selected)] : activeChannels(loop);
    const out = [];
    for (const layerId of ids) {
      const layer = loop.layers?.[layerId];
      if (!layer) continue;
      const seen = new Set();
      for (let r = minRow; r < rows; r++) {
        for (let s = winStartStep; s < winEndStep; s += stride) {
          const idx = s * rows + r;
          if (layer[idx] === '0') continue;
          const head = noteHead(layer, idx);
          if (head < 0 || seen.has(head)) continue;
          seen.add(head);
          const span = noteSpan(layer, head);
          const headStep = Math.floor(head / rows);
          const endStep = headStep + span - 1;
          const visStart = Math.max(winStartStep, headStep);
          let visEnd = Math.min(winEndStep - stride, endStep);
          if (easy) visEnd -= visEnd % 2;
          if (visEnd < visStart) continue;
          out.push({ layerId, head, row: r, headStep, span, visStart, visEnd, voice: voiceId(layer[head]) });
        }
      }
    }
    return out;
  }
  function selectAllVisible() {
    const visibleNotes = collectVisibleNotes();
    selectedNotes.clear();
    for (const n of visibleNotes) selectedNotes.add(noteKey(n.layerId, n.head));
    syncSelectionClasses();
  }
  function deleteSelectedNotes() {
    if (stroke || !selectedNotes.size) return;
    refreshSelectedHeads();
    if (!selectedNotes.size) return;
    const before = patternState();
    const byLayer = new Map();
    for (const k of selectedNotes) {
      const { layerId, head } = parseNoteKey(k);
      if (!byLayer.has(layerId)) byLayer.set(layerId, []);
      byLayer.get(layerId).push(head);
    }
    for (const [layerId, heads] of byLayer) {
      const layer = getLayer(loop, layerId);
      const arr = [...layer];
      for (const head of heads) {
        if (!voiceId(arr[head])) continue;
        const span = noteSpan(layer, head);
        const headStep = Math.floor(head / rows), row = head % rows;
        for (let s = 0; s < span; s++) arr[(headStep + s) * rows + row] = '0';
      }
      setLayer(loop, layerId, arr.join(''));
    }
    selectedNotes.clear();
    selectedHeads.clear();
    commit(before);
  }
  function updateMarquee(clientX, clientY) {
    if (!marqueeEl) return;
    const rect = grid.getBoundingClientRect();
    const x1 = Math.max(rect.left, Math.min(rect.right, stroke.startX));
    const y1 = Math.max(rect.top, Math.min(rect.bottom, stroke.startY));
    const x2 = Math.max(rect.left, Math.min(rect.right, clientX));
    const y2 = Math.max(rect.top, Math.min(rect.bottom, clientY));
    const left = Math.min(x1, x2), right = Math.max(x1, x2);
    const top = Math.min(y1, y2), bottom = Math.max(y1, y2);
    marqueeEl.hidden = false;
    marqueeEl.style.left = (left - rect.left) + 'px';
    marqueeEl.style.top = (top - rect.top) + 'px';
    marqueeEl.style.width = Math.max(2, right - left) + 'px';
    marqueeEl.style.height = Math.max(2, bottom - top) + 'px';
    const next = stroke.additive ? new Set(stroke.baseSelection) : new Set();
    for (const n of stroke.candidates) {
      const firstCell = cellAt(n.visStart * rows + n.row);
      const lastCell = cellAt(n.visEnd * rows + n.row);
      if (!firstCell || !lastCell) continue;
      const r1 = firstCell.getBoundingClientRect(), r2 = lastCell.getBoundingClientRect();
      if (r2.right >= left && r1.left <= right && r1.bottom >= top && r1.top <= bottom) {
        next.add(noteKey(n.layerId, n.head));
      }
    }
    selectedNotes.clear();
    for (const k of next) selectedNotes.add(k);
    syncSelectionClasses();
  }
  function releaseMultiPreview(s) {
    if (!s?.previewKeys?.length) return;
    for (const k of s.previewKeys) api.cmd({ type: 'loop-preview', release: true, key: k });
    s.previewKeys = [];
  }
  function previewMultiDragged(dStep, dRow) {
    const prevLit = stroke.litRows ? [...stroke.litRows] : [];
    releaseMultiPreview(stroke);
    stroke.litRows = new Set();
    for (const r of prevLit) unflashPitch(r);
    const seen = new Set();
    let idx = 0;
    for (const n of stroke.items) {
      const row = n.row + dRow;
      const headStep = n.headStep + dStep;
      const pairKey = n.voice + ':' + row + ':' + (n.span > 1 ? 'h' : 's');
      if (seen.has(pairKey)) continue;
      seen.add(pairKey);
      const cell = cellAt(headStep * rows + row);
      if (n.span > 1 && stroke.id != null) {
        const key = 'drag:' + stroke.id + ':' + (idx++);
        stroke.previewKeys.push(key);
        stroke.litRows.add(row);
        flashPitch(row, true);
        api.cmd({ type: 'loop-preview', voice: n.voice, row, hold: true, key });
        const px = cell ? position(headStep * rows + row) : 1 - row / (rows - 1);
        visuals.hit(cell || pitchKeys[row], n.voice, row, px);
      } else {
        flashPitch(row, false);
        audition(row, cell, null, null, n.voice);
      }
    }
  }
  function applyMultiMove(dStep, dRow) {
    const prevDRow = stroke.curDRow, prevDStep = stroke.curDStep;
    const touchedRows = new Set();
    for (const n of stroke.items) {
      touchedRows.add(n.row + prevDRow);
      touchedRows.add(n.row + dRow);
    }
    const nextSelected = new Set();
    draggingHeads.clear();
    for (const [layerId, baseLayer] of stroke.baseLayers) {
      const arr = [...baseLayer];
      const layerItems = stroke.items.filter(n => n.layerId === layerId);
      for (const n of layerItems) {
        const hs = n.headStep + dStep, r = n.row + dRow;
        const headIdx = hs * rows + r;
        if (easy && hs >= 1 && arr[(hs - 1) * rows + r] === holdChar) arr[(hs - 1) * rows + r] = '0';
        arr[headIdx] = n.voiceCh;
        for (let k = 1; k < n.span; k++) arr[(hs + k) * rows + r] = holdChar;
        for (let cur = (hs + n.span) * rows + r; cur < arr.length && arr[cur] === holdChar; cur += rows) arr[cur] = '0';
        nextSelected.add(noteKey(layerId, headIdx));
        draggingHeads.add(headIdx);
      }
      setLayer(loop, layerId, arr.join(''));
    }
    stroke.curDStep = dStep;
    stroke.curDRow = dRow;
    selectedNotes.clear();
    for (const k of nextSelected) selectedNotes.add(k);
    refreshSelectedHeads();
    for (const r of touchedRows) drawRow(r);
    if (dRow !== prevDRow || !stroke.previewed) {
      stroke.previewed = true;
      previewMultiDragged(dStep, dRow);
    }
  }
  function startMultiMove(cell, id, clientX, clientY) {
    refreshSelectedHeads();
    const items = [];
    const byLayer = new Map();
    for (const k of selectedNotes) {
      const { layerId, head } = parseNoteKey(k);
      const layer = loop.layers?.[layerId];
      if (!layer || !voiceId(layer[head])) continue;
      const headStep = Math.floor(head / rows), row = head % rows;
      const span = noteSpan(layer, head);
      const item = { layerId, head, headStep, row, span, voice: voiceId(layer[head]), voiceCh: layer[head] };
      items.push(item);
      if (!byLayer.has(layerId)) byLayer.set(layerId, [...layer]);
    }
    if (!items.length) return false;
    for (const n of items) {
      const arr = byLayer.get(n.layerId);
      for (let k = 0; k < n.span; k++) arr[(n.headStep + k) * rows + n.row] = '0';
    }
    const baseLayers = new Map();
    for (const [layerId, arr] of byLayer) baseLayers.set(layerId, arr.join(''));
    const minRowAllowed = easy ? easyRow : 0;
    const totalSteps = loop.grid.length / rows;
    const minRowBound = Math.min(...items.map(n => n.row));
    const maxRowBound = Math.max(...items.map(n => n.row));
    const minStepBound = Math.min(...items.map(n => n.headStep));
    const maxEndBound = Math.max(...items.map(n => n.headStep + n.span - 1));
    let maxDStep = (totalSteps - 1) - maxEndBound;
    let minDStep = -minStepBound;
    if (easy) {
      if (maxDStep % 2 !== 0) maxDStep -= 1;
      if (minDStep % 2 !== 0) minDStep += 1;
    }
    const i = +cell.dataset.index;
    stroke = {
      id,
      mode: 'moveMulti',
      before: patternState(),
      clickIndex: i,
      startX: clientX,
      startY: clientY,
      anchorStep: Math.floor(i / rows),
      anchorRow: i % rows,
      items,
      baseLayers,
      minDRow: minRowAllowed - minRowBound,
      maxDRow: (rows - 1) - maxRowBound,
      minDStep,
      maxDStep,
      curDStep: 0,
      curDRow: 0,
      moved: false,
      previewed: false,
      previewKeys: [],
      litRows: new Set(),
    };
    return true;
  }
  function previewDraggedNote(row, headStep) {
    const idx = headStep * rows + row;
    const cell = cellAt(idx);
    if (stroke.span > 1 && stroke.previewKey) {
      stroke.previewHold = true;
      flashPitch(row, true);
      api.cmd({ type: 'loop-preview', voice: stroke.voice, row, hold: true, key: stroke.previewKey });
      const px = cell ? position(idx) : 1 - row / (rows - 1);
      visuals.hit(cell || pitchKeys[row], stroke.voice, row, px);
    } else {
      flashPitch(row, false);
      audition(row, cell, null, null, stroke.voice);
    }
  }
  function applyNoteMove(targetHeadStep, targetRow) {
    const prevRow = stroke.curRow, prevStep = stroke.curStep;
    const arr = [...stroke.baseLayer];
    const headIdx = targetHeadStep * rows + targetRow;
    if (easy && targetHeadStep >= 1 && arr[(targetHeadStep - 1) * rows + targetRow] === holdChar) {
      arr[(targetHeadStep - 1) * rows + targetRow] = '0';
    }
    arr[headIdx] = stroke.voiceCh;
    for (let k = 1; k < stroke.span; k++) arr[(targetHeadStep + k) * rows + targetRow] = holdChar;
    for (let cur = (targetHeadStep + stroke.span) * rows + targetRow; cur < arr.length && arr[cur] === holdChar; cur += rows) {
      arr[cur] = '0';
    }
    setLayer(loop, stroke.layerId, arr.join(''));
    stroke.curStep = targetHeadStep;
    stroke.curRow = targetRow;
    draggingHead = headIdx;
    if (prevRow !== targetRow) drawRow(prevRow);
    drawRow(targetRow);
    if (prevRow !== targetRow || prevStep !== targetHeadStep || !stroke.previewed) {
      if (prevRow !== targetRow) unflashPitch(prevRow);
      if (prevRow !== targetRow || !stroke.previewed) {
        stroke.previewed = true;
        previewDraggedNote(targetRow, targetHeadStep);
      }
    }
  }
  function applyHoldSpan(endStep) {
    const clamped = Math.max(stroke.headStep, easy ? endStep - endStep % 2 : endStep);
    if (clamped === stroke.lastEndStep) return;
    const cellsArr = [...stroke.baseLayer];
    const row = stroke.row;
    cellsArr[stroke.headStep * rows + row] = stroke.voice;
    for (let s = stroke.headStep + 1; s <= clamped; s++) cellsArr[s * rows + row] = holdChar;
    setLayer(loop, stroke.layerId, cellsArr.join(''));
    stroke.lastEndStep = clamped;
    drawRow(row);
  }
  function eraseAtInLayer(layerStr, i) {
    const cellsArr = [...layerStr];
    cellsArr[i] = '0';
    if (easy && i >= rows && cellsArr[i - rows] === holdChar) cellsArr[i - rows] = '0';
    for (let cur = i + rows; cur < cellsArr.length && cellsArr[cur] === holdChar; cur += rows) cellsArr[cur] = '0';
    return cellsArr.join('');
  }
  function paint(i, direct = false) {
    const value = stroke.value;
    const chId = channel(selected);
    if (focusTrack) {
      const layer = getLayer(loop, chId);
      if (layer[i] === value) return;
      const next = value === '0' ? eraseAtInLayer(layer, i) : (layer.slice(0, i) + value + layer.slice(i + 1));
      setLayer(loop, chId, next);
      drawRow(i % rows);
      if (value !== '0' && stroke.row !== i % rows) {
        stroke.row = i % rows;
        audition(stroke.row, cellAt(i));
      }
      return;
    }
    if (loop.grid[i] === value) return;
    // A deliberate click can replace an instrument. A drag across it leaves it alone.
    const existing = noteVoiceAt(loop.grid, i);
    if (!direct && !stroke.erase && existing && existing !== selected) return;
    if (value === '0') {
      const targetChannels = stroke.erase ? activeChannels(loop) : [channel(existing || selected)];
      for (const id of targetChannels) {
        const l = loop.layers[id];
        if (!l || l[i] === '0') continue;
        setLayer(loop, id, eraseAtInLayer(l, i));
      }
    } else {
      if (direct && existing && channel(existing) !== chId) {
        const otherId = channel(existing);
        const other = loop.layers[otherId];
        if (other && other[i] !== '0') setLayer(loop, otherId, eraseAtInLayer(other, i));
      }
      const layer = getLayer(loop, chId);
      setLayer(loop, chId, layer.slice(0, i) + value + layer.slice(i + 1));
    }
    drawRow(i % rows);
    if (value !== '0' && stroke.row !== i % rows) {
      stroke.row = i % rows;
      audition(stroke.row, cellAt(i));
    }
  }
  function start(cell, id, erase, stretch = false, clientX = null, clientY = null) {
    const i = +cell.dataset.index, doErase = erase || erasing;
    grid.querySelector('.loopCell[tabindex="0"]').tabIndex = -1;
    cell.tabIndex = 0;
    const viewGrid = activeGrid();
    if (!doErase && stretch) {
      const before = patternState(), row = i % rows, step = Math.floor(i / rows);
      const head = noteHead(viewGrid, i);
      let layerId = channel(selected), headStep = step, voice = voiceChar(selected), initialEnd = step;
      if (head >= 0) {
        headStep = Math.floor(head / rows);
        voice = viewGrid[head];
        layerId = channel(voiceId(voice));
      }
      const srcLayer = getLayer(loop, layerId);
      const layerHead = noteHead(srcLayer, i);
      let baseLayer = srcLayer;
      if (layerHead >= 0) {
        headStep = Math.floor(layerHead / rows);
        voice = srcLayer[layerHead];
        const span = noteSpan(srcLayer, layerHead);
        const arr = [...srcLayer];
        for (let s = headStep + 1; s < headStep + span; s++) arr[s * rows + row] = '0';
        baseLayer = arr.join('');
        initialEnd = Math.max(step, headStep + span - 1);
      }
      stroke = { id, mode: 'hold', before, layerId, baseLayer, row, headStep, voice, lastEndStep: -1 };
      applyHoldSpan(layerHead >= 0 ? initialEnd : step);
      if (layerHead < 0) audition(row, cellAt(i));
      return;
    }
    const existing = noteVoiceAt(viewGrid, i);
    if (!doErase && existing) {
      const hit = findNoteAt(i);
      if (hit) {
        const hitKey = noteKey(hit.layerId, hit.head);
        if (selectedNotes.has(hitKey) && selectedNotes.size > 1 && id != null) {
          if (startMultiMove(cell, id, clientX, clientY)) return;
        }
        if (selecting) {
          selectedNotes.clear();
          selectedNotes.add(hitKey);
          syncSelectionClasses();
        } else if (selectedNotes.size) {
          clearSelection();
        }
        const headStep = Math.floor(hit.head / rows), row = hit.head % rows;
        const arr = [...hit.layer];
        for (let k = 0; k < hit.span; k++) arr[(headStep + k) * rows + row] = '0';
        stroke = {
          id,
          mode: 'move',
          before: patternState(),
          clickIndex: i,
          existing,
          fromSelect: selecting,
          startX: clientX,
          startY: clientY,
          layerId: hit.layerId,
          voice: hit.voice,
          voiceCh: hit.layer[hit.head],
          curStep: headStep,
          curRow: row,
          span: hit.span,
          grabOffset: Math.floor(i / rows) - headStep,
          baseLayer: arr.join(''),
          moved: false,
          previewed: false,
          previewHold: false,
          previewKey: id != null ? 'drag:' + id : null,
        };
        return;
      }
    }
    if (selectedNotes.size) clearSelection();
    stroke = { id, mode: 'paint', erase: doErase, before: patternState(), last: i, value: doErase || existing === selected ? '0' : voiceChar(selected) };
    paint(i, true);
  }
  function finish() {
    const s = stroke;
    if (!s) return;
    if (s.mode === 'marquee') {
      if (marqueeEl) marqueeEl.hidden = true;
      if (!s.moved && !s.additive) clearSelection();
      stroke = null;
      return;
    }
    const { before } = s;
    if (s.mode === 'moveMulti') {
      const litRows = s.litRows ? [...s.litRows] : [];
      stroke = null;
      releaseMultiPreview(s);
      draggingHeads.clear();
      grid.classList.remove('draggingNote');
      for (const r of litRows) unflashPitch(r);
      if (!s.moved) {
        if (selecting) {
          const hit = findNoteAt(s.clickIndex);
          selectedNotes.clear();
          if (hit) selectedNotes.add(noteKey(hit.layerId, hit.head));
          syncSelectionClasses();
        } else {
          clearSelection();
        }
        return;
      }
      syncSelectionClasses();
      commit(before);
      return;
    }
    if (s.mode === 'move' && !s.moved && !s.fromSelect) {
      stroke = { id: s.id, mode: 'paint', erase: false, before, last: s.clickIndex, value: s.existing === selected ? '0' : voiceChar(selected) };
      paint(s.clickIndex, true);
    }
    const releaseKey = s.previewHold ? s.previewKey : null;
    const releaseRow = s.mode === 'move' && s.moved ? s.curRow : -1;
    if (s.mode === 'move' && s.moved) {
      hoveredHead = s.span > 1 ? s.curStep * rows + s.curRow : -1;
      hoveredEdgeHead = -1;
      if (s.fromSelect) {
        selectedNotes.clear();
        selectedNotes.add(noteKey(s.layerId, s.curStep * rows + s.curRow));
        refreshSelectedHeads();
      }
    }
    stroke = null;
    if (releaseKey) api.cmd({ type: 'loop-preview', release: true, key: releaseKey });
    if (draggingHead !== -1) {
      draggingHead = -1;
      grid.classList.remove('draggingNote');
      if (releaseRow >= 0) drawRow(releaseRow);
      syncHeldHighlight();
    } else {
      grid.classList.remove('draggingNote');
    }
    if (releaseRow >= 0) unflashPitch(releaseRow);
    commit(before);
  }
  let hoverEdge = null;
  grid.oncontextmenu = e => e.preventDefault();
  grid.onpointerdown = e => {
    if (stroke || ![0, 2].includes(e.button)) return;
    if (e.target.closest?.('.loopLabels')) return;
    const isCell = e.target.matches('.loopCell');
    const modSelect = e.button === 0 && (e.ctrlKey || e.metaKey);
    const boxSelect = e.button === 0 && !erasing && (selecting || modSelect);
    if (boxSelect) {
      if (isCell) {
        const i = +e.target.dataset.index;
        const hit = findNoteAt(i);
        if (hit && (modSelect || (selecting && e.shiftKey))) {
          const k = noteKey(hit.layerId, hit.head);
          if (selectedNotes.has(k)) selectedNotes.delete(k);
          else selectedNotes.add(k);
          syncSelectionClasses();
          return;
        }
        if (hit && selecting && !modSelect && !isResizeEdge(e.target, e.clientX)) {
          grid.setPointerCapture(e.pointerId);
          start(e.target, e.pointerId, false, false, e.clientX, e.clientY);
          return;
        }
        if (hit && selecting && isResizeEdge(e.target, e.clientX)) {
          grid.setPointerCapture(e.pointerId);
          start(e.target, e.pointerId, false, true, e.clientX, e.clientY);
          return;
        }
      }
      grid.setPointerCapture(e.pointerId);
      stroke = {
        id: e.pointerId,
        mode: 'marquee',
        startX: e.clientX,
        startY: e.clientY,
        additive: e.shiftKey || modSelect,
        baseSelection: new Set(selectedNotes),
        candidates: collectVisibleNotes(),
        moved: false,
      };
      return;
    }
    if (!isCell) return;
    grid.setPointerCapture(e.pointerId);
    const stretch = e.button === 0 && (holding || e.shiftKey || isResizeEdge(e.target, e.clientX));
    start(e.target, e.pointerId, e.button === 2, stretch, e.clientX, e.clientY);
  };
  grid.onpointermove = e => {
    if (!stroke) {
      const overCell = e.target.matches('.loopCell') ? e.target : null;
      const over = overCell && !erasing && isResizeEdge(overCell, e.clientX) ? overCell : null;
      if (hoverEdge !== over) {
        hoverEdge?.classList.remove('resizeEdge');
        hoverEdge = over;
        hoverEdge?.classList.add('resizeEdge');
      }
      const nextHead = overCell && overCell.dataset.hold ? noteHead(activeGrid(), +overCell.dataset.index) : -1;
      const nextEdgeHead = over && over.dataset.hold ? nextHead : -1;
      if (hoveredHead !== nextHead || hoveredEdgeHead !== nextEdgeHead) {
        hoveredHead = nextHead;
        hoveredEdgeHead = nextEdgeHead;
        syncHeldHighlight();
      }
      return;
    }
    if (stroke.id !== e.pointerId) return;
    if (stroke.mode === 'marquee') {
      const dist = Math.hypot(e.clientX - stroke.startX, e.clientY - stroke.startY);
      if (!stroke.moved && dist < 4) return;
      stroke.moved = true;
      updateMarquee(e.clientX, e.clientY);
      return;
    }
    if (stroke.mode === 'moveMulti') {
      const pos = gridTargetAt(e.clientX, e.clientY);
      let rawDStep = pos.step - stroke.anchorStep;
      const rawDRow = pos.row - stroke.anchorRow;
      if (easy) rawDStep = Math.round(rawDStep / 2) * 2;
      const dStep = Math.max(stroke.minDStep, Math.min(stroke.maxDStep, rawDStep));
      const dRow = Math.max(stroke.minDRow, Math.min(stroke.maxDRow, rawDRow));
      const dist = stroke.startX != null ? Math.hypot(e.clientX - stroke.startX, e.clientY - stroke.startY) : 0;
      if (!stroke.moved && dStep === stroke.curDStep && dRow === stroke.curDRow && dist < 5) return;
      if (!stroke.moved) {
        stroke.moved = true;
        grid.classList.add('draggingNote');
      }
      if (dStep !== stroke.curDStep || dRow !== stroke.curDRow || !stroke.previewed) {
        applyMultiMove(dStep, dRow);
      }
      return;
    }
    if (stroke.mode === 'move') {
      const pos = gridTargetAt(e.clientX, e.clientY);
      const minRow = easy ? easyRow : 0;
      const targetRow = Math.max(minRow, Math.min(rows - 1, pos.row));
      const totalSteps = loop.grid.length / rows;
      let rawHead = pos.step - stroke.grabOffset;
      let maxHead = totalSteps - stroke.span;
      if (easy) {
        rawHead = Math.round(rawHead / 2) * 2;
        if (maxHead % 2 !== 0) maxHead = Math.max(0, maxHead - 1);
      }
      const targetHeadStep = Math.max(0, Math.min(maxHead, rawHead));
      const dist = stroke.startX != null ? Math.hypot(e.clientX - stroke.startX, e.clientY - stroke.startY) : 0;
      if (!stroke.moved && targetHeadStep === stroke.curStep && targetRow === stroke.curRow && dist < 5) return;
      if (!stroke.moved) {
        stroke.moved = true;
        grid.classList.add('draggingNote');
      }
      if (targetHeadStep !== stroke.curStep || targetRow !== stroke.curRow || !stroke.previewed) {
        applyNoteMove(targetHeadStep, targetRow);
      }
      return;
    }
    const cell = document.elementFromPoint(e.clientX, e.clientY);
    if (!cell?.matches('.loopCell')) return;
    const i = +cell.dataset.index;
    if (stroke.mode === 'hold') {
      applyHoldSpan(Math.floor(i / rows));
      return;
    }
    // Fast drags can jump over several columns between pointer events.
    const from = stroke.last;
    const stride = easy ? 2 : 1;
    const x = Math.floor(from / rows) / stride, y = from % rows;
    const dx = Math.floor(i / rows) / stride - x, dy = i % rows - y;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    for (let n = 1; n <= distance; n++) {
      paint(Math.round(x + dx * n / distance) * stride * rows + Math.round(y + dy * n / distance));
    }
    stroke.last = i;
  };
  grid.onpointerleave = () => {
    hoverEdge?.classList.remove('resizeEdge');
    hoverEdge = null;
    if (hoveredHead !== -1 || hoveredEdgeHead !== -1) {
      hoveredHead = hoveredEdgeHead = -1;
      syncHeldHighlight();
    }
  };
  grid.addEventListener('focusin', e => {
    const next = e.target?.matches?.('.loopCell') && e.target.dataset.hold ? noteHead(activeGrid(), +e.target.dataset.index) : -1;
    if (focusedHead !== next) { focusedHead = next; syncHeldHighlight(); }
  });
  grid.addEventListener('focusout', () => {
    if (focusedHead !== -1) { focusedHead = -1; syncHeldHighlight(); }
  });
  grid.onlostpointercapture = e => { if (stroke?.id === e.pointerId) finish(); };
  grid.onclick = e => {
    if (e.detail === 0 && !stroke && e.target.matches('.loopCell')) { start(e.target); finish(); }
  };
  grid.onkeydown = e => {
    if (!e.target.matches('.loopCell')) return;
    const i = +e.target.dataset.index, r = i % rows;
    const stride = easy ? 2 * rows : rows;
    const delta = { ArrowLeft: -stride, ArrowRight: stride, ArrowUp: r > (easy ? easyRow : 0) ? -1 : 0, ArrowDown: r < rows - 1 ? 1 : 0 }[e.key];
    if (delta == null) return;
    e.preventDefault();
    if (i + delta < 0 || i + delta >= loop.grid.length) return;
    if (!cellAt(i + delta)) moveTo(startBar + Math.sign(delta) * viewSize());
    e.target.tabIndex = -1;
    cellAt(i + delta).tabIndex = 0;
    cellAt(i + delta).focus();
  };

  const sliders = { bpm: byId('loopTempo'), tune: byId('loopTune'), sustain: byId('loopSustain'), space: byId('loopSpace') };
  function showValue(key, el) {
    fill(el);
    const value = key === 'tune' && el.value === '0' ? 'Off' : el.value + (key === 'bpm' ? ' BPM' : '%');
    el.nextElementSibling.value = value;
    el.setAttribute('aria-valuetext', value);
  }
  for (const [key, el] of Object.entries(sliders)) {
    el.oninput = () => { loop[key] = +el.value; showValue(key, el); save(); };
  }
  smooth.onclick = () => {
    if (previousFeel) {
      Object.assign(loop, previousFeel);
      previousFeel = null;
    } else {
      const { bpm, sustain, smartMix } = loop;
      previousFeel = { bpm, sustain, smartMix };
      loop.bpm = Math.min(slowBpm, bpm);
      loop.sustain = Math.max(smoothSustain, sustain);
      loop.smartMix = true;
    }
    for (const key of ['bpm', 'sustain']) {
      sliders[key].value = loop[key];
      showValue(key, sliders[key]);
    }
    save();
  };

  return {
    open,
    isOpen,
    load: loadLoop,
    covered(on) { covered = on; if (on) { if (stroke) finish(); releaseAllHeldKeys(); } visuals.covered(on); showStep(); syncVinylLoop(); },
    meter: visuals.meter,
    clock(value) {
      clock = value;
      if (!clock) finalizeRecordedHolds();
      else extendAllRecordedHolds(18);
      showStep();
    },
    vocalState(data) {
      if (!data) return;
      if (data.meterOnly) {
        if ('level' in data) {
          vocalState.level = data.level || 0;
          vocalState.detectedHz = data.detectedHz || 0;
          vocalState.detectedMidi = data.detectedMidi || 0;
          vocalState.voiced = !!data.voiced;
          vocalState.shiftCents = data.shiftCents || 0;
          if (!vocalPanel.hidden) renderVocalMeter();
        }
        if ('recState' in data) {
          vocalState.recState = data.recState;
          if (Number.isFinite(data.countInBeats)) vocalState.countInBeats = data.countInBeats;
          if (Number.isFinite(data.recProgress)) vocalState.recProgress = data.recProgress;
          if (Array.isArray(data.recLivePeaks)) vocalState.recLivePeaks = data.recLivePeaks;
          if (vocalState.recState === 'armed') {
            vocalRecBtn.textContent = 'Cancel (' + Math.max(1, vocalState.countInBeats || 1) + ')';
          }
          if (!vocalPanel.hidden) { renderVocalBanner(); drawVocalWave(); }
        }
        return;
      }
      const prevTake = vocalState.hasTake, prevMic = vocalState.micOn, prevRecState = vocalState.recState;
      Object.assign(vocalState, {
        micOn: !!data.micOn,
        recording: !!data.recording,
        recState: data.recState || (data.recording ? 'recording' : 'idle'),
        countInBeats: Number.isFinite(data.countInBeats) ? data.countInBeats : 0,
        recProgress: Number.isFinite(data.recProgress) ? data.recProgress : 0,
        recLivePeaks: Array.isArray(data.recLivePeaks) ? data.recLivePeaks : vocalState.recLivePeaks,
        monitor: data.monitor !== false,
        bypass: !!data.bypass,
        targetMidi: Number.isFinite(data.targetMidi) ? data.targetMidi : vocalState.targetMidi,
        micGain: Number.isFinite(data.micGain) ? data.micGain : vocalState.micGain,
        strength: Number.isFinite(data.strength) ? data.strength : vocalState.strength,
        speed: Number.isFinite(data.speed) ? data.speed : vocalState.speed,
        mix: Number.isFinite(data.mix) ? data.mix : vocalState.mix,
        hasTake: !!data.hasTake,
        takeBars: data.takeBars || vocalState.takeBars,
        peaks: Array.isArray(data.peaks) ? data.peaks : vocalState.peaks,
        spectro: data.spectro !== undefined ? data.spectro : vocalState.spectro,
        error: data.error || '',
      });
      if (data.justSaved) {
        vocalState.justSaved = true;
        clearTimeout(vocalSavedTimer);
        vocalSavedTimer = setTimeout(() => { vocalState.justSaved = false; renderVocalBanner(); }, 3500);
      } else if (vocalState.recState !== 'idle') {
        vocalState.justSaved = false;
        clearTimeout(vocalSavedTimer);
      }
      if ('level' in data) {
        vocalState.level = data.level || 0;
        vocalState.detectedHz = data.detectedHz || 0;
        vocalState.detectedMidi = data.detectedMidi || 0;
        vocalState.voiced = !!data.voiced;
        vocalState.shiftCents = data.shiftCents || 0;
      }
      // When count-in finishes and recording punches in on Bar 1, start the loop if it wasn't playing yet
      if (prevRecState !== 'recording' && vocalState.recState === 'recording' && !active) {
        active = true;
        api.patch({ music: { source: 'generative', preset: 'loop', ambientOff: false, playing: true } });
      }
      renderVocalUi();
      if (prevTake !== vocalState.hasTake || prevMic !== vocalState.micOn) drawPattern();
    },
    sync(state, listening) {
      const m = state.music;
      // Never replace a newer local stroke or slider value with an earlier echo.
      if (!edit || state.loopEdit === edit) {
        loop.smartMix = m.loop.smartMix;
        if (m.loop.tracks) { loop.tracks = MusicLoop.cleanTracks(m.loop.tracks); drawTracks(); renderOrchestra(); }
        if (m.loop.scale !== loop.scale) {
          loop.scale = m.loop.scale;
          if (instruments.length) { drawScales(); drawInstrument(); }
        }
        if (!stroke && !heldKeys.size && (m.loop.grid !== loop.grid || !layersEqual(m.loop.layers, loop.layers) || m.loop.drums !== loop.drums || m.loop.fx !== loop.fx || m.loop.scratch !== loop.scratch)) {
          loop.layers = m.loop.layers ? cleanLayers(m.loop.layers, m.loop.grid.length) : splitGrid(m.loop.grid);
          loop.grid = m.loop.layers ? composeGrid(loop.layers, m.loop.grid.length) : m.loop.grid;
          loop.drums = MusicLoop.cleanMask(m.loop.drums, loop.grid.length / rows);
          loop.fx = MusicLoop.cleanMask(m.loop.fx, loop.grid.length / rows);
          loop.scratch = typeof m.loop.scratch === 'string' && m.loop.scratch.length === loop.grid.length / rows ? m.loop.scratch : '0'.repeat(loop.grid.length / rows);
          history.length = future.length = 0;
        }
        for (const [key, el] of Object.entries(sliders)) {
          if (el.matches(':active')) continue;
          loop[key] = m.loop[key];
          el.value = loop[key];
          showValue(key, el);
        }
      }
      active = m.preset === 'loop' && m.source === 'generative' && m.playing && !m.ambientOff;
      const waiting = listening || (state.ambientYields !== false && (state.extMedia || state.web?.audible || (state.videoLeader && !state.video.paused)));
      const muted = !m.volume || state.mixer?.ambientMute || state.mixer?.mute || state.mixer?.master === 0;
      status = muted ? 'Muted' : !active ? '' : waiting ? 'Waiting for media' : 'Looping';
      play.textContent = active ? 'Stop loop' : 'Play loop';
      play.classList.toggle('playing', active);
      drawPattern();
    },
  };
}
