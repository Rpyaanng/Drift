// The saved grid is column-major, highest pitch first. Each digit selects a voice, 0 is a rest.
const MusicLoop = (() => {
  const barSteps = 8, maxBars = 512;
  // A quarter note spans two steps. Let adjacent Easy cells overlap slightly.
  const minBpm = 30, maxBpm = 240, slowBpm = 54, smoothSustain = 75;
  const drumPads = ['kick', 'snare', 'hat', 'clap'];
  const drumBits = { kick: 1, snare: 2, hat: 4, clap: 8 };
  const fxNames = ['djfx', 'stop', 'crush', 'vinyl'];
  const fxBits = { djfx: 1, stop: 2, crush: 4, vinyl: 8 };
  const scratchKinds = ['', 'baby', 'chirp', 'rev', 'spinback'];
  const scratchLabels = { baby: 'Baby', chirp: 'Chirp', rev: 'Pull', spinback: 'Spin' };
  const scratchId = kind => { const i = scratchKinds.indexOf(kind); return i > 0 ? i : 0; };
  const scratchKind = ch => scratchKinds[parseInt(ch || '0', 16) || 0] || '';
  const setStepChar = (str, step, ch) => (step < 0 || step >= str.length || str[step] === ch)
    ? str : str.slice(0, step) + ch + str.slice(step + 1);
  const scales = {
    sunny:     { name: 'Sunny',     pitches: [84, 81, 79, 76, 74, 72, 69, 67, 64, 62, 60] },
    dreamy:    { name: 'Dreamy',    pitches: [81, 79, 76, 74, 72, 69, 67, 64, 62, 60, 57] },
    starlight: { name: 'Starlight', pitches: [84, 83, 79, 78, 76, 72, 71, 67, 66, 64, 60] },
    night:     { name: 'Night',     pitches: [84, 80, 79, 75, 74, 72, 68, 67, 63, 62, 60] },
  };
  const scaleList = Object.keys(scales);
  const pitches = scales.sunny.pitches;
  const scalePitches = scale => (scales[scale] || scales.sunny).pitches;
  const rows = pitches.length;
  const barSize = barSteps * rows, empty = '0'.repeat(2 * barSize);
  const emptyDrums = '0'.repeat(2 * barSteps), emptyFx = '0'.repeat(2 * barSteps), emptyScratch = '0'.repeat(2 * barSteps);
  const cleanMask = (value, steps) => typeof value === 'string' && value.length === steps && /^[0-9a-f]+$/i.test(value)
    ? value.toLowerCase() : '0'.repeat(steps);
  const drumHits = ch => {
    const mask = parseInt(ch || '0', 16) || 0;
    return mask ? drumPads.filter(p => mask & drumBits[p]) : [];
  };
  const fxFlags = ch => {
    const mask = parseInt(ch || '0', 16) || 0;
    return { djfx: !!(mask & 1), stop: !!(mask & 2), crush: !!(mask & 4), vinyl: !!(mask & 8) };
  };
  const setBit = (str, step, bit, on) => {
    if (step < 0 || step >= str.length) return str;
    const mask = parseInt(str[step], 16) || 0;
    const next = on ? (mask | bit) : (mask & ~bit);
    return next === mask ? str : str.slice(0, step) + next.toString(16) + str.slice(step + 1);
  };
  const toggleBit = (str, step, bit) => {
    if (step < 0 || step >= str.length) return str;
    const mask = parseInt(str[step], 16) || 0;
    return str.slice(0, step) + (mask ^ bit).toString(16) + str.slice(step + 1);
  };
  const voices = ['', 'Keys', 'Bells', 'Bass', 'Chime', 'Robot Ah', 'Robot Oh', 'Robot Ee', 'Cat', '8-Bit', 'Guitar', 'Piano'];
  const instruments = [4, 1, 2, 3, 5, 8, 9, 10, 11];
  const allTracks = [...instruments, 'drums', 'vocal'];
  const channel = voice => voice === 6 || voice === 7 ? 5 : voice;
  const channelName = id => id === 'drums' ? '404 Drums' : id === 'vocal' ? 'Vocal' : id === 5 ? 'Robot' : (voices[id] || '');
  const holdChar = '-';
  const isHold = ch => ch === holdChar;
  const voiceChar = id => id.toString(36);
  const voiceId = ch => (!ch || ch === holdChar) ? 0 : (parseInt(ch, 36) || 0);
  function sanitizeGrid(grid) {
    if (typeof grid !== 'string') return empty;
    if (!grid.includes(holdChar)) return grid;
    const cells = [...grid];
    let changed = false;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === holdChar && (i < rows || cells[i - rows] === '0')) {
        cells[i] = '0';
        changed = true;
      }
    }
    return changed ? cells.join('') : grid;
  }
  function sanitizeLayer(grid, id) {
    if (typeof grid !== 'string') return '';
    const cells = [...grid.toLowerCase()];
    let changed = false, hasNote = false;
    for (let i = 0; i < cells.length; i++) {
      const ch = cells[i];
      if (ch === '0') continue;
      if (ch === holdChar) {
        if (i < rows || cells[i - rows] === '0') { cells[i] = '0'; changed = true; }
        continue;
      }
      const v = voiceId(ch);
      if (!v || channel(v) !== id) { cells[i] = '0'; changed = true; }
      else hasNote = true;
    }
    if (!hasNote) return '';
    return changed ? cells.join('') : grid.toLowerCase();
  }
  function noteHead(grid, index) {
    if (!grid || index < 0 || index >= grid.length || grid[index] === '0') return -1;
    let cur = index;
    while (cur >= rows && grid[cur] === holdChar) cur -= rows;
    return voiceId(grid[cur]) ? cur : -1;
  }
  function noteVoiceAt(grid, index) {
    const head = noteHead(grid, index);
    return head >= 0 ? voiceId(grid[head]) : 0;
  }
  function noteSpan(grid, headIndex) {
    if (!grid || headIndex < 0 || headIndex >= grid.length || !voiceId(grid[headIndex])) return 0;
    let span = 1;
    for (let cur = headIndex + rows; cur < grid.length && grid[cur] === holdChar; cur += rows) span++;
    return span;
  }
  // Split a composite single grid into independent per-channel sparse layers.
  function splitGrid(grid) {
    const cleanStr = sanitizeGrid(grid);
    const buffers = {};
    for (let i = 0; i < cleanStr.length; i++) {
      const ch = cleanStr[i];
      if (ch === '0') continue;
      const v = ch === holdChar ? noteVoiceAt(cleanStr, i) : voiceId(ch);
      if (!v) continue;
      const id = channel(v);
      if (!buffers[id]) buffers[id] = Array(cleanStr.length).fill('0');
      buffers[id][i] = ch;
    }
    const layers = {};
    for (const id of instruments) {
      if (buffers[id]) {
        const s = sanitizeLayer(buffers[id].join(''), id);
        if (s) layers[id] = s;
      }
    }
    return layers;
  }
  // Merge sparse per-channel layers into one deterministic composite grid.
  function composeGrid(layers, length = empty.length) {
    const out = Array(length).fill('0');
    if (layers && typeof layers === 'object') {
      for (const id of instruments) {
        const layer = layers[id];
        if (typeof layer !== 'string' || layer.length !== length) continue;
        for (let i = 0; i < length; i++) {
          const ch = layer[i];
          if (ch !== '0') out[i] = ch;
        }
      }
    }
    return sanitizeGrid(out.join(''));
  }
  function cleanLayers(value, length) {
    const layers = {};
    if (!value || typeof value !== 'object') return layers;
    for (const id of instruments) {
      const raw = value[id];
      if (typeof raw !== 'string' || raw.length !== length || /[^0-9ab-]/i.test(raw)) continue;
      const s = sanitizeLayer(raw, id);
      if (s) layers[id] = s;
    }
    return layers;
  }
  function getLayer(loop, id) {
    const len = loop?.grid?.length || empty.length;
    const s = loop?.layers?.[id];
    return typeof s === 'string' && s.length === len ? s : '0'.repeat(len);
  }
  function setLayer(loop, id, layerGrid) {
    const len = loop.grid.length;
    const next = { ...(loop.layers || {}) };
    const cleaned = typeof layerGrid === 'string' && layerGrid.length === len ? sanitizeLayer(layerGrid, id) : '';
    if (cleaned) next[id] = cleaned;
    else delete next[id];
    loop.layers = next;
    loop.grid = composeGrid(next, len);
    return loop;
  }
  function activeChannels(loop) {
    const layers = loop?.layers || {};
    return instruments.filter(id => typeof layers[id] === 'string' && /[1-9ab]/i.test(layers[id]));
  }
  function layerNoteCount(grid) {
    if (typeof grid !== 'string') return 0;
    let n = 0;
    for (let i = 0; i < grid.length; i++) if (voiceId(grid[i])) n++;
    return n;
  }
  function hasOverlaps(loop) {
    const layers = loop?.layers;
    if (!layers) return false;
    const ids = activeChannels(loop);
    if (ids.length < 2) return false;
    const len = loop.grid.length;
    for (let i = 0; i < len; i++) {
      let count = 0;
      for (const id of ids) {
        if (layers[id][i] !== '0' && ++count > 1) return true;
      }
    }
    return false;
  }
  function layersEqual(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    for (const id of instruments) {
      if ((a[id] || '') !== (b[id] || '')) return false;
    }
    return true;
  }
  function cellVoices(loop, index) {
    const layers = loop?.layers;
    if (!layers) {
      const v = noteVoiceAt(loop?.grid || '', index);
      return v ? [v] : [];
    }
    const found = [];
    for (const id of instruments) {
      const l = layers[id];
      if (!l || l[index] === '0') continue;
      const v = noteVoiceAt(l, index);
      if (v) found.push(v);
    }
    return found;
  }
  function cleanTracks(value) {
    const tracks = {};
    for (const id of allTracks) {
      const track = value?.[id];
      tracks[id] = {
        volume: Number.isFinite(track?.volume) ? Math.max(0, Math.min(125, Math.round(track.volume))) : 100,
        pan: Number.isFinite(track?.pan) ? Math.max(-100, Math.min(100, Math.round(track.pan))) : 0,
        mute: track?.mute === true,
        solo: track?.solo === true,
        octave: (id === 'drums' || id === 'vocal') ? 0 : (Number.isFinite(track?.octave) ? Math.max(-1, Math.min(1, Math.round(track.octave))) : 0),
        space: Number.isFinite(track?.space) ? Math.max(0, Math.min(100, Math.round(track.space))) : 100,
      };
    }
    return tracks;
  }
  function trackGains(tracks) {
    const solo = allTracks.some(id => tracks?.[id]?.solo);
    const gains = {};
    for (const id of allTracks) {
      const track = tracks?.[id] || { volume: 100, mute: false, solo: false };
      gains[id] = track.mute || (solo && !track.solo) ? 0 : track.volume / 100;
    }
    return gains;
  }
  const colors = ['', '#68e2bf', '#bc9bff', '#ffb376', '#ffde85', '#75d7ff', '#75d7ff', '#75d7ff', '#ff94c2', '#8dff7a', '#ff8c5a', '#b8d4ff'];
  const hasDrums = drums => /[1-9a-f]/i.test(drums || '');
  const hasFx = fx => /[1-9a-f]/i.test(fx || '');
  const hasScratch = scratch => /[1-4]/i.test(scratch || '');
  const hasNotes = (grid, drums = '', layers = null) => {
    if (/[1-9ab]/i.test(grid || '') || hasDrums(drums)) return true;
    if (layers && typeof layers === 'object') {
      for (const id of instruments) if (/[1-9ab]/i.test(layers[id] || '')) return true;
    }
    return false;
  };
  const easyRow = pitches.indexOf(72);  // one octave, C5 down to C4
  const easyCell = i => i % rows >= easyRow && Math.floor(i / rows) % 2 === 0;
  function fitsEasyGrid(grid) {
    for (let i = 0; i < grid.length; i++) {
      const ch = grid[i];
      if (ch === '0') continue;
      if (i % rows < easyRow) return false;
      if (Math.floor(i / rows) % 2 !== 0) {
        if (ch !== holdChar || i < rows || grid[i - rows] === '0' || i + rows >= grid.length || grid[i + rows] !== holdChar) {
          return false;
        }
      }
    }
    return true;
  }
  function fitsEasy(grid, layers = null) {
    if (layers && typeof layers === 'object') {
      const ids = instruments.filter(id => typeof layers[id] === 'string' && layers[id].length > 0);
      if (ids.length) return ids.every(id => fitsEasyGrid(layers[id]));
    }
    return fitsEasyGrid(grid);
  }

  // The grid is already scale-locked. Blend toward just intonation in cents, using
  // the same reference for every octave so sustained notes and echoes stay in tune.
  const ratios = { 0: 1, 1: 16 / 15, 2: 9 / 8, 3: 6 / 5, 4: 5 / 4, 5: 4 / 3, 6: 45 / 32, 7: 3 / 2, 8: 8 / 5, 9: 5 / 3, 10: 16 / 9, 11: 15 / 8 };
  function tunedPitch(row, amount, scale = 'sunny') {
    const list = scalePitches(scale);
    const pitch = list[row];
    const root = list[rows - 1] % 12;
    const semi = (pitch - root + 120) % 12;
    const offset = 12 * Math.log2(ratios[semi]) - semi;
    return pitch + offset * amount / 100;
  }
  const soundingPitch = (row, voice, scale = 'sunny', octave = 0) =>
    scalePitches(scale)[row] - (voice === 3 ? 24 : (voice >= 5 && voice <= 7) || voice === 10 ? 12 : 0) + (octave || 0) * 12;

  // Keep full bars of silence inside a phrase, even when trimming both ends.
  function inspect(grid, drums = '', layers = null) {
    let first = -1, last = -1, gapStart = -1, gapBars = 0, largestChord = 0;
    const activeLayers = layers && typeof layers === 'object'
      ? instruments.map(id => layers[id]).filter(s => typeof s === 'string' && s.length === grid.length)
      : null;
    for (let i = 0; i < grid.length; i += rows) {
      let count = 0;
      if (activeLayers && activeLayers.length) {
        for (const l of activeLayers) for (let r = 0; r < rows; r++) if (l[i + r] !== '0') count++;
      } else {
        for (let r = 0; r < rows; r++) if (grid[i + r] !== '0') count++;
      }
      const step = i / rows;
      const hasDrum = drums && drums[step] && drums[step] !== '0';
      if (!count && !hasDrum) continue;
      largestChord = Math.max(largestChord, count);
      const bar = Math.floor(i / barSize);
      if (first < 0) first = bar;
      if (last >= 0 && bar - last - 1 > gapBars) {
        gapStart = last + 1;
        gapBars = bar - last - 1;
      }
      last = bar;
    }
    const emptyEnds = first < 0 ? 0 : grid.length / barSize - (last - first + 1);
    return { first, last, emptyEnds, gapStart, gapBars, largestChord };
  }

  function applySmartMix(loop, notes, step, lookupGridFor) {
    const scale = loop.scale || 'sunny';
    const gains = step != null && loop.tracks ? trackGains(loop.tracks) : null;
    const audible = voice => voice && (!gains || gains[channel(voice)] > 0);
    const hold = 0.6 + loop.sustain / 50;
    for (const note of notes) {
      note.hold = note.span > 1 ? (note.span - 1) + hold : hold;
      note.level = 1 / Math.sqrt(notes.length);
      if (!loop.smartMix) continue;
      // Soften the attack at longer sustain settings, capped to keep quick notes distinct.
      note.attack = Math.min(0.09, (30 / loop.bpm) * 0.2) * loop.sustain / 100;
      const { pitch, voice } = note;
      // Ease off bright upper notes and give the quieter vocal body a little more weight.
      if (pitch > 72) note.level *= 1 - (pitch - 72) * 0.02;
      if (voice >= 5 && voice <= 7) note.level *= 1.12;
      const doubles = notes.filter(n => n.pitch === pitch).length;
      note.level /= Math.sqrt(doubles);
      // Preserve the lowest bass and the top of close clusters.
      if (voice === 3 && notes.some(n => n.voice === 3 && n.pitch < pitch)) note.level *= 0.58;
      else if (notes.some(n => n.pitch > pitch && n.pitch - pitch <= 2)) note.level *= 0.78;
      if (notes.length >= 5) note.hold = Math.min(note.hold, note.span > 1 ? (note.span - 1) + 1.35 : 1.35);
      if (step == null) continue;
      const srcGrid = lookupGridFor(note);
      if (!srcGrid) continue;
      const oct = loop.tracks?.[channel(voice)]?.octave || 0;
      // Let the next attack begin before fading a nearby voice, even across the loop seam.
      // Stop at the first match so a later note cannot extend the crossfade.
      lookAhead: for (let ahead = note.span; ahead <= Math.ceil(note.hold); ahead++) {
        const i = ((step + ahead) * rows) % srcGrid.length;
        for (let r = 0; r < rows; r++) {
          const next = voiceId(srcGrid[i + r]);
          if (audible(next)) {
            const nextOct = loop.tracks?.[channel(next)]?.octave || 0;
            if (Math.abs(soundingPitch(r, next, scale, nextOct) - pitch) <= 2 || (voice === 3 && next === 3)) {
              note.fadeAt = ahead;
              note.hold = Math.min(note.hold, ahead);
              break lookAhead;
            }
          }
        }
      }
    }
    return notes;
  }

  // A preview uses the same envelope without any surrounding steps.
  function mixNotes(loop, column, step) {
    const scale = loop.scale || 'sunny';
    const gains = step != null && loop.tracks ? trackGains(loop.tracks) : null;
    const audible = voice => voice && (!gains || gains[channel(voice)] > 0);
    const notes = [];
    for (let row = 0; row < rows; row++) {
      const voice = voiceId(column[row]);
      if (audible(voice)) {
        const chId = channel(voice);
        const octave = loop.tracks?.[chId]?.octave || 0;
        const span = step != null ? noteSpan(loop.grid, step * rows + row) : 1;
        notes.push({ row, voice, channel: chId, octave, span, pitch: soundingPitch(row, voice, scale, octave) });
      }
    }
    return applySmartMix(loop, notes, step, () => loop.grid);
  }

  // Multi-track ensemble mixer: collects notes across every independent audible track at `step`.
  function mixStep(loop, step) {
    const layers = loop?.layers;
    if (!layers || typeof layers !== 'object') {
      const column = loop.grid.slice(step * rows, (step + 1) * rows);
      return mixNotes(loop, column, step);
    }
    const scale = loop.scale || 'sunny';
    const gains = loop.tracks ? trackGains(loop.tracks) : null;
    const notes = [];
    const base = step * rows;
    for (const id of instruments) {
      if (gains && gains[id] <= 0) continue;
      const layer = layers[id];
      if (!layer || layer.length <= base) continue;
      const octave = loop.tracks?.[id]?.octave || 0;
      for (let row = 0; row < rows; row++) {
        const voice = voiceId(layer[base + row]);
        if (!voice) continue;
        const span = noteSpan(layer, base + row);
        notes.push({ row, voice, channel: id, octave, span, pitch: soundingPitch(row, voice, scale, octave) });
      }
    }
    // Crossfade against the same track's own layer so sustained pads aren't choked by another instrument's melody.
    return applySmartMix(loop, notes, step, n => layers[n.channel]);
  }

  function clean(value) {
    const { grid, layers: rawLayers, drums, fx, scratch, bpm, space, sustain, tune, scale } = value || {};
    const validGrid = typeof grid === 'string' && grid.length >= barSize && grid.length <= maxBars * barSize
      && grid.length % barSize === 0 && !/[^0-9ab-]/i.test(grid);
    let length = validGrid ? grid.length : 0;
    if (!length && rawLayers && typeof rawLayers === 'object') {
      for (const id of instruments) {
        const l = rawLayers[id];
        if (typeof l === 'string' && l.length >= barSize && l.length <= maxBars * barSize && l.length % barSize === 0 && !/[^0-9ab-]/i.test(l)) {
          length = l.length;
          break;
        }
      }
    }
    if (!length) length = empty.length;
    let layers = cleanLayers(rawLayers, length);
    let pattern;
    if (validGrid) {
      pattern = sanitizeGrid(grid.toLowerCase());
      const composed = composeGrid(layers, length);
      if (rawLayers == null || composed !== pattern) {
        layers = splitGrid(pattern);
      }
    } else {
      pattern = composeGrid(layers, length);
    }
    const steps = pattern.length / rows;
    return {
      grid: pattern,
      layers,
      drums: cleanMask(drums, steps),
      fx: cleanMask(fx, steps),
      scratch: typeof scratch === 'string' && scratch.length === steps && /^[0-4]+$/.test(scratch) ? scratch : '0'.repeat(steps),
      tracks: cleanTracks(value?.tracks),
      scale: typeof scale === 'string' && Object.hasOwn(scales, scale) ? scale : 'sunny',
      smartMix: value?.smartMix !== false,
      bpm: Number.isFinite(bpm) ? Math.max(minBpm, Math.min(maxBpm, Math.round(bpm))) : slowBpm,
      space: Number.isFinite(space) ? Math.max(0, Math.min(100, Math.round(space))) : 60,
      sustain: Number.isFinite(sustain) ? Math.max(0, Math.min(100, Math.round(sustain))) : smoothSustain,
      // Leave previously saved jingles sounding as they did before tuning was added.
      tune: Number.isFinite(tune) ? Math.max(0, Math.min(100, Math.round(tune))) : (hasNotes(pattern, '', layers) ? 0 : 60),
    };
  }

  const sparkStyles = [
    'Starlight Piano',
    'Lo-Fi 404',
    'Arcade 8-Bit',
    'Cat Groove 404',
    'Robot Choir',
    'Acoustic Sunset',
    'Midnight 404',
    'Chamber Ensemble',
  ];
  // Generate a musical, scale-locked idea (grid + optional 404 drums/FX/scratches + held notes). Respects Easy mode bounds.
  function spark(barsCount = 2, { easy = false, style = 0, rng = Math.random } = {}) {
    const count = Math.max(1, barsCount);
    const totalSteps = count * barSteps;
    const cells = Array(totalSteps * rows).fill('0');
    const drums = Array(totalSteps).fill(0);
    const fx = Array(totalSteps).fill(0);
    const scratch = Array(totalSteps).fill('0');
    const minRow = easy ? easyRow : 0;
    const stride = easy ? 2 : 1;
    const pick = arr => arr[Math.floor(rng() * arr.length)];
    const clampRow = r => Math.max(minRow, Math.min(rows - 1, r));
    const put = (step, row, voice, span = 1) => {
      if (step < 0 || step >= totalSteps) return false;
      const s = easy ? step - step % 2 : step;
      const r = clampRow(row);
      if (cells[s * rows + r] !== '0') return false;
      let target = Math.max(1, Math.min(span, totalSteps - s));
      if (easy) {
        if (target > 1 && target % 2 === 0) target = Math.max(1, target - 1);
      }
      let actual = 1;
      while (actual < target && cells[(s + actual) * rows + r] === '0') actual++;
      if (easy && actual > 1 && actual % 2 === 0) actual--;
      cells[s * rows + r] = voiceChar(voice);
      for (let k = 1; k < actual; k++) cells[(s + k) * rows + r] = holdChar;
      return true;
    };
    const hitDrum = (step, bit) => { if (step >= 0 && step < totalSteps) drums[step] |= bit; };
    const hitFx = (step, bit) => { if (step >= 0 && step < totalSteps) fx[step] |= bit; };
    const hitScratch = (step, kind) => {
      const id = scratchId(kind);
      if (step >= 0 && step < totalSteps && id) scratch[step] = String(id);
    };
    const kind = ((style % sparkStyles.length) + sparkStyles.length) % sparkStyles.length;
    const roots = [rows - 1, rows - 3, rows - 2, rows - 4]; // root, 3rd, 2nd, 5th-below-octave
    const bassProg = Array.from({ length: count }, (_, b) =>
      b === 0 ? rows - 1 : pick(roots)
    );
    let cursor = easy ? rows - 3 : Math.floor(rows / 2) - 1;

    for (let b = 0; b < count; b++) {
      const base = b * barSteps;
      const root = bassProg[b];
      const isLast = b === count - 1;
      if (kind === 0) {
        // Starlight Piano: warm held bass & chime bed + singing Piano motif + Bell sparkles
        put(base, root, 3, easy ? 3 : 4);
        if (rng() < 0.72) put(base + 4, clampRow(root - pick([0, 2])), 3, easy ? 3 : 4);
        put(base, clampRow(root - 2), 4, easy ? 3 : 4);
        for (let s = 0; s < barSteps; s += stride) {
          if (s % 2 === 0 ? rng() < 0.72 : rng() < 0.28) {
            cursor = clampRow(cursor + pick([-2, -1, 1, 2]));
            const holdLen = s === 4 || (s === 0 && rng() < 0.4) ? (easy ? 3 : pick([2, 3])) : 1;
            if (put(base + s, cursor, 11, holdLen) && holdLen > 1) s += holdLen - stride;
          }
        }
        if (rng() < 0.7) put(base + 6, clampRow(minRow + pick([0, 1])), 2, 1);
      } else if (kind === 1) {
        // Lo-Fi 404: long held Keys & Bass + Guitar plucks + sleepy drums + Vinyl Sim & Tape Stop
        put(base, root, 3, easy ? 5 : 7);
        put(base, clampRow(root - 2), 1, easy ? 5 : 6);
        put(base, clampRow(root - 3), 1, easy ? 5 : 6);
        put(base + 2, clampRow(root - pick([1, 4])), 10, easy ? 3 : 3);
        if (!easy && rng() < 0.65) put(base + 5, clampRow(root - pick([2, 3])), 10, 2);
        if (rng() < 0.75) put(base + 4, clampRow(minRow + pick([0, 1, 2])), 4, easy ? 3 : 4);
        hitDrum(base, drumBits.kick);
        if (rng() < 0.8) hitDrum(base + 5, drumBits.kick);
        hitDrum(base + 4, drumBits.snare);
        for (let s = 0; s < barSteps; s += 2) hitDrum(base + s, drumBits.hat);
        for (let s = 0; s < barSteps; s++) hitFx(base + s, fxBits.vinyl);
        if (isLast && rng() < 0.85) hitFx(base + 7, fxBits.stop);
      } else if (kind === 2) {
        // Arcade 8-Bit: driving octave Bass + fast 8-Bit arpeggios + breakbeat drums + Crush & DJFX
        put(base, root, 3, 1);
        put(base + 2, root, 3, 1);
        put(base + 4, clampRow(root - pick([0, 2, 5])), 3, 1);
        put(base + 6, root, 3, 1);
        for (let s = 0; s < barSteps; s += stride) {
          const hit = s % 2 === 0 ? 0.86 : 0.68;
          if (rng() < hit) {
            cursor = clampRow(cursor + pick([-2, -1, 1, 2]));
            const holdLen = !easy && s === 4 && rng() < 0.5 ? 2 : 1;
            put(base + s, cursor, 9, holdLen);
          }
        }
        put(base + 4, clampRow(minRow + pick([0, 1])), 2, 1);
        hitDrum(base, drumBits.kick);
        hitDrum(base + (rng() < 0.6 ? 5 : 3), drumBits.kick);
        hitDrum(base + 2, drumBits.snare);
        hitDrum(base + 6, drumBits.snare | drumBits.clap);
        for (let s = 0; s < barSteps; s++) hitDrum(base + s, drumBits.hat);
        if (isLast) {
          for (let s = 0; s < 6; s++) hitFx(base + s, fxBits.crush);
          hitFx(base + 6, fxBits.djfx);
          hitFx(base + 7, fxBits.djfx);
        }
      } else if (kind === 3) {
        // Cat Groove 404: bouncy Bass + sassy held Cat hook + off-beat Guitar/Keys + funky drums & vinyl scratches
        put(base, root, 3, easy ? 1 : 2);
        if (!easy && rng() < 0.7) put(base + 3, root, 3, 1);
        put(base + 4, clampRow(root - pick([1, 2])), 3, easy ? 1 : 2);
        put(base, clampRow(root - pick([2, 3])), 8, easy ? 3 : pick([1, 2]));
        put(base + 4, clampRow(root - pick([1, 4])), 8, easy ? 3 : pick([2, 3]));
        if (rng() < 0.7) put(base + 2, clampRow(root - pick([2, 4])), 8, 1);
        if (!easy) {
          put(base + 1, clampRow(root - 2), 10, 1);
          put(base + 3, clampRow(root - 3), 10, 1);
          put(base + 5, clampRow(root - 1), 1, 1);
          if (rng() < 0.7) put(base + 7, clampRow(minRow + 1), 4, 1);
        } else {
          put(base + 2, clampRow(root - 1), 10, 1);
          put(base + 6, clampRow(root - 2), 1, 1);
        }
        hitDrum(base, drumBits.kick);
        hitDrum(base + 3, drumBits.kick);
        hitDrum(base + 4, drumBits.kick);
        hitDrum(base + 2, drumBits.snare);
        hitDrum(base + 6, drumBits.snare | drumBits.clap);
        for (let s = 0; s < barSteps; s++) hitDrum(base + s, drumBits.hat);
        if (isLast) {
          hitFx(base + 7, fxBits.djfx);
          hitScratch(base + 7, pick(['baby', 'chirp']));
        } else if (rng() < 0.55) {
          hitScratch(base + 7, 'chirp');
        }
      } else if (kind === 4) {
        // Robot Choir: pure acapella-style held Robot Oh/Ah/Ee harmony with optional Cat or Bell echo
        put(base, root, 6, easy ? 5 : 7);
        put(base, clampRow(root - 2), 5, easy ? 5 : 7);
        const vowels = [5, 6, 7];
        for (let s = 0; s < barSteps; s += 2) {
          if (s === 0 || rng() < 0.65) {
            cursor = clampRow(Math.min(root - 3, cursor + pick([-2, -1, 0, 1, 2])));
            const holdLen = s === 4 ? (easy ? 3 : 4) : (easy ? 1 : 2);
            put(base + s, cursor, pick(vowels), holdLen);
          }
        }
        if (isLast && rng() < 0.65) put(base + 6, clampRow(minRow + 1), rng() < 0.5 ? 8 : 2, easy ? 1 : 2);
      } else if (kind === 5) {
        // Acoustic Sunset: warm fingerpicked Guitar + held Piano chords + Chime halo + Bass
        put(base, root, 3, easy ? 3 : 4);
        put(base + 4, clampRow(root - pick([0, 2])), 3, easy ? 3 : 4);
        put(base, clampRow(root - 2), 11, easy ? 3 : 4);
        put(base + 4, clampRow(root - pick([1, 3])), 11, easy ? 3 : 4);
        for (let s = 0; s < barSteps; s += stride) {
          if (s % 2 === 1 || rng() < 0.6) {
            cursor = clampRow(cursor + pick([-2, -1, 1, 2]));
            put(base + s, cursor, 10, 1);
          }
        }
        if (rng() < 0.8) put(base + 4, clampRow(minRow + pick([0, 1])), 4, easy ? 3 : 4);
      } else if (kind === 6) {
        // Midnight 404: moody held Chime & Keys + late-night Piano + half-time 404 drums & spinback/rev scratch
        put(base, root, 3, easy ? 5 : 4);
        if (!easy) put(base + 4, clampRow(root - pick([0, 1, 2])), 3, 3);
        put(base, clampRow(root - 2), 4, easy ? 5 : 6);
        put(base + 2, clampRow(root - pick([2, 4])), 11, easy ? 3 : 2);
        if (rng() < 0.75) put(base + 4, clampRow(root - pick([1, 3])), 1, easy ? 3 : 3);
        if (!easy && rng() < 0.7) put(base + 6, clampRow(minRow + pick([0, 1, 2])), 11, 2);
        hitDrum(base, drumBits.kick);
        hitDrum(base + 3, drumBits.kick);
        if (rng() < 0.5) hitDrum(base + 6, drumBits.kick);
        hitDrum(base + 4, drumBits.snare | drumBits.clap);
        for (let s = 0; s < barSteps; s++) if (s % 2 === 0 || rng() < 0.55) hitDrum(base + s, drumBits.hat);
        if (isLast) {
          hitFx(base + 7, rng() < 0.5 ? fxBits.djfx : fxBits.stop);
          hitScratch(base + 7, pick(['rev', 'spinback', 'baby']));
        }
      } else {
        // Chamber Ensemble: mini orchestral blend of contrabass, sustained Chime strings, Piano theme, Guitar harp & Celesta Bells
        put(base, root, 3, easy ? 7 : 8);
        put(base, clampRow(root - 2), 4, easy ? 5 : 6);
        put(base, clampRow(minRow + pick([1, 2])), 11, easy ? 3 : 2);
        put(base + 2, clampRow(minRow + pick([0, 1, 2])), 11, easy ? 1 : 2);
        put(base + 4, clampRow(minRow + pick([0, 1])), 11, easy ? 3 : 4);
        if (!easy) {
          put(base + 1, clampRow(root - 3), 10, 1);
          put(base + 3, clampRow(root - 2), 10, 1);
          put(base + 5, clampRow(root - 3), 10, 1);
          put(base + 7, clampRow(root - 1), 10, 1);
        } else {
          put(base + 2, clampRow(root - 1), 10, 1);
          put(base + 6, clampRow(root - 1), 10, 1);
        }
        if (rng() < 0.8) put(base + 6, clampRow(minRow), 2, easy ? 1 : 2);
        hitDrum(base, drumBits.kick);
        if (b % 2 === 1) {
          hitDrum(base + 4, drumBits.kick);
          hitDrum(base + 6, drumBits.snare);
        }
      }
    }
    let gridStr = sanitizeGrid(cells.join(''));
    if (!hasNotes(gridStr)) {
      cells[easyRow] = 'b';
      gridStr = sanitizeGrid(cells.join(''));
    }
    return {
      style: sparkStyles[kind],
      grid: gridStr,
      layers: splitGrid(gridStr),
      drums: drums.map(m => m.toString(16)).join(''),
      fx: fx.map(m => m.toString(16)).join(''),
      scratch: scratch.join(''),
    };
  }

  // Playfully mutate a single grid string (used for both combined grids and individual track layers).
  function remixSingleGrid(grid, { easy = false, rng = Math.random, fixedChannel = null } = {}) {
    const totalSteps = Math.max(barSteps, Math.floor(grid.length / rows));
    const cells = [...grid];
    const minRow = easy ? easyRow : 0;
    const stride = easy ? 2 : 1;
    const pick = arr => arr[Math.floor(rng() * arr.length)];
    const swaps = {
      1: [11, 4, 10],
      2: [4, 11, 9],
      3: [3, 10, 1],
      4: [2, 11, 1],
      5: [6, 7, 8],
      6: [5, 7, 4],
      7: [5, 6, 8],
      8: [7, 2, 9],
      9: [2, 10, 8],
      10: [1, 11, 2],
      11: [1, 4, 10],
    };
    const notes = [];
    let occupied = 0;
    for (let s = 0; s < totalSteps; s += stride) {
      for (let r = minRow; r < rows; r++) {
        const idx = s * rows + r;
        const v = voiceId(cells[idx]);
        if (v) {
          const span = noteSpan(grid, idx);
          notes.push({ s, r, v, span });
          occupied += span;
        }
      }
    }
    if (!notes.length) return grid;
    const validSpan = (s, span) => {
      let len = Math.max(1, Math.min(span, totalSteps - s));
      if (easy && len > 1 && len % 2 === 0) len = Math.max(1, len - 1);
      return len;
    };
    const clearNote = n => {
      for (let k = 0; k < n.span; k++) cells[(n.s + k) * rows + n.r] = '0';
    };
    const canPlace = (s, r, span, ignore = null) => {
      if (r < minRow || r >= rows || s < 0 || s + span > totalSteps) return false;
      if (easy && (s % 2 !== 0 || (span > 1 && span % 2 === 0))) return false;
      for (let k = 0; k < span; k++) {
        const cs = s + k;
        if (ignore && r === ignore.r && cs >= ignore.s && cs < ignore.s + ignore.span) continue;
        if (cells[cs * rows + r] !== '0') return false;
      }
      return true;
    };
    const writeNote = (s, r, v, span) => {
      cells[s * rows + r] = voiceChar(v);
      for (let k = 1; k < span; k++) cells[(s + k) * rows + r] = holdChar;
    };
    const maxCells = (totalSteps / stride) * (rows - minRow);
    const nudges = Math.min(notes.length, 1 + Math.floor(rng() * 2));
    for (let i = 0; i < nudges; i++) {
      const note = pick(notes);
      if (!note.span) continue;
      const dir = note.r <= minRow ? 1 : note.r >= rows - 1 ? -1 : pick([-1, 1]);
      const nextR = note.r + dir;
      if (canPlace(note.s, nextR, note.span, note)) {
        clearNote(note);
        note.r = nextR;
        writeNote(note.s, note.r, note.v, note.span);
      }
    }
    if (rng() < 0.72) {
      const target = pick(notes);
      if (target.span > 1 && rng() < 0.5) {
        const shorter = Math.max(1, target.span - stride);
        clearNote(target);
        target.span = validSpan(target.s, shorter);
        writeNote(target.s, target.r, target.v, target.span);
      } else {
        const want = validSpan(target.s, target.span + (easy ? 2 : pick([1, 2])));
        if (want > target.span && canPlace(target.s, target.r, want, target)) {
          clearNote(target);
          target.span = want;
          writeNote(target.s, target.r, target.v, target.span);
        }
      }
    }
    if (occupied / maxCells > 0.36 && notes.length > 4) {
      const drop = pick(notes);
      clearNote(drop);
      drop.span = 0;
    } else {
      const palette = fixedChannel != null
        ? (fixedChannel === 5 ? [5, 6, 7] : [fixedChannel])
        : [...new Set([...notes.map(n => n.v), 1, 2, 4, 8, 9, 10, 11])];
      const additions = 1 + (rng() < 0.45 ? 1 : 0);
      for (let a = 0; a < additions; a++) {
        const s = Math.floor(rng() * (totalSteps / stride)) * stride;
        const anchor = pick(notes);
        const r = Math.max(minRow, Math.min(rows - 1, anchor.r + pick([-2, -1, 1, 2])));
        const wantSpan = validSpan(s, rng() < 0.35 ? (easy ? 3 : pick([2, 3])) : 1);
        if (canPlace(s, r, wantSpan)) {
          const v = pick(palette);
          writeNote(s, r, v, wantSpan);
          notes.push({ s, r, v, span: wantSpan });
        }
      }
    }
    const live = notes.filter(n => n.span > 0);
    if (live.length && rng() < 0.65) {
      const target = pick(live);
      if (fixedChannel == null) {
        const nextV = pick(swaps[target.v] || [11, 4]);
        target.v = nextV;
        cells[target.s * rows + target.r] = voiceChar(nextV);
      } else if (fixedChannel === 5) {
        const nextV = pick([5, 6, 7]);
        target.v = nextV;
        cells[target.s * rows + target.r] = voiceChar(nextV);
      }
    }
    let out = sanitizeGrid(cells.join(''));
    if (out === grid && live.length) {
      const target = live[0];
      if (fixedChannel == null) {
        cells[target.s * rows + target.r] = voiceChar((swaps[target.v] || [11])[0]);
        out = sanitizeGrid(cells.join(''));
      } else {
        const altR = target.r > minRow ? target.r - 1 : Math.min(rows - 1, target.r + 1);
        if (canPlace(target.s, altR, target.span, target)) {
          clearNote(target);
          writeNote(target.s, altR, target.v, target.span);
          out = sanitizeGrid(cells.join(''));
        }
      }
    }
    return hasNotes(out) ? out : grid;
  }

  // Playfully mutate a loop slice (single grid, multi-track layers, or one focused track + 404 drums/FX/scratches).
  function remix(input, { easy = false, include404 = false, rng = Math.random, trackId = null } = {}) {
    const stringMode = typeof input === 'string';
    const rawGrid = stringMode ? input : (input?.grid || '');
    const totalSteps = Math.max(barSteps, Math.floor(rawGrid.length / rows));
    const gridLen = totalSteps * rows;
    const grid = sanitizeGrid(rawGrid.length === gridLen ? rawGrid : '0'.repeat(gridLen));
    const layersIn = !stringMode && input?.layers ? cleanLayers(input.layers, gridLen) : splitGrid(grid);
    const drumsIn = cleanMask(stringMode ? '' : input?.drums, totalSteps);
    const fxIn = cleanMask(stringMode ? '' : input?.fx, totalSteps);
    const scratchIn = !stringMode && typeof input?.scratch === 'string' && input.scratch.length === totalSteps && /^[0-4]+$/.test(input.scratch)
      ? input.scratch : '0'.repeat(totalSteps);
    if (!hasNotes(grid, drumsIn, layersIn)) {
      const fresh = spark(Math.max(1, Math.round(gridLen / barSize)), { easy, style: Math.floor(rng() * sparkStyles.length), rng });
      return stringMode ? fresh.grid : fresh;
    }

    const drums = [...drumsIn].map(ch => parseInt(ch, 16) || 0);
    const fx = [...fxIn].map(ch => parseInt(ch, 16) || 0);
    const scratch = [...scratchIn];
    const pick = arr => arr[Math.floor(rng() * arr.length)];
    let outGrid = grid;
    let outLayers = { ...layersIn };

    if (trackId != null && instruments.includes(trackId)) {
      const src = layersIn[trackId] || '0'.repeat(gridLen);
      if (hasNotes(src)) {
        const nextL = sanitizeLayer(remixSingleGrid(src, { easy, rng, fixedChannel: trackId }), trackId);
        if (nextL) outLayers[trackId] = nextL;
      } else {
        const gen = generatePart({ grid, layers: layersIn, drums: drumsIn, bpm: 100 }, trackId, {
          startBar: 0, barCount: Math.round(gridLen / barSize), easy, rng,
        });
        if (gen.layers[trackId]) outLayers[trackId] = gen.layers[trackId];
      }
      outGrid = composeGrid(outLayers, gridLen);
    } else if (!stringMode && Object.keys(layersIn).length > 1 && hasOverlaps({ grid, layers: layersIn })) {
      for (const id of Object.keys(layersIn).map(Number)) {
        const nextL = sanitizeLayer(remixSingleGrid(layersIn[id], { easy, rng, fixedChannel: id }), id);
        if (nextL) outLayers[id] = nextL;
      }
      outGrid = composeGrid(outLayers, gridLen);
    } else {
      outGrid = remixSingleGrid(grid, { easy, rng });
      outLayers = splitGrid(outGrid);
    }

    // 5. Remix 404 drums, FX & vinyl scratches when 404 layers are active (or the 404 deck is open).
    const active404 = !stringMode && trackId == null && (hasDrums(drumsIn) || hasFx(fxIn) || hasScratch(scratchIn) || include404);
    if (active404) {
      if (hasDrums(drumsIn)) {
        const syncSteps = [];
        for (let s = 1; s < totalSteps; s++) if (s % barSteps !== 0) syncSteps.push(s);
        if (syncSteps.length) {
          const ks = pick(syncSteps.filter(s => s % 2 === 1));
          if (ks != null) drums[ks] ^= drumBits.kick;
          const hs = pick(syncSteps);
          if (hs != null) drums[hs] ^= drumBits.hat;
        }
        const clapStep = Math.min(totalSteps - 1, pick([6, totalSteps - 2]));
        if (clapStep >= 0 && rng() < 0.65) drums[clapStep] ^= drumBits.clap;
      } else if (include404 && rng() < 0.5) {
        for (let b = 0; b < Math.floor(totalSteps / barSteps); b++) {
          const base = b * barSteps;
          drums[base] |= drumBits.kick;
          drums[base + 4] |= drumBits.kick;
          drums[base + 2] |= drumBits.snare;
          drums[base + 6] |= drumBits.snare;
          for (let s = 0; s < barSteps; s += 2) drums[base + s] |= drumBits.hat;
        }
      }
      if (hasFx(fxIn) || (drums.some(Boolean) && rng() < 0.45)) {
        const last = totalSteps - 1;
        const turnBit = pick([fxBits.djfx, fxBits.stop]);
        fx[last] ^= turnBit;
        if (rng() < 0.4 && totalSteps >= barSteps) {
          const texBit = pick([fxBits.crush, fxBits.vinyl]);
          for (let s = totalSteps - 4; s < totalSteps - 1; s++) fx[s] ^= texBit;
        }
      }
      if (hasScratch(scratchIn)) {
        const cuts = [];
        for (let s = 0; s < totalSteps; s++) if (scratch[s] !== '0') cuts.push(s);
        const pos = pick(cuts);
        const cur = parseInt(scratch[pos], 10) || 1;
        const nextKind = 1 + ((cur + Math.floor(rng() * 3)) % (scratchKinds.length - 1));
        if (rng() < 0.55) {
          scratch[pos] = String(nextKind);
        } else {
          scratch[pos] = '0';
          const dest = pick([barSteps - 1, totalSteps - 1, Math.max(0, pos - 2)]);
          scratch[dest] = String(nextKind);
        }
      } else if ((drums.some(Boolean) || fx.some(Boolean)) && rng() < 0.4) {
        const dest = pick([barSteps - 1, totalSteps - 1]);
        scratch[dest] = String(scratchId(pick(['baby', 'chirp', 'rev', 'spinback'])));
      }
    }

    let outDrums = drums.map(m => m.toString(16)).join('');
    let outFx = fx.map(m => m.toString(16)).join('');
    let outScratch = scratch.join('');
    if (outGrid === grid && layersEqual(outLayers, layersIn) && outDrums === drumsIn && outFx === fxIn && outScratch === scratchIn) {
      if (hasDrums(drumsIn)) {
        drums[Math.min(totalSteps - 1, 6)] ^= drumBits.clap;
        outDrums = drums.map(m => m.toString(16)).join('');
      }
    }
    if (!hasNotes(outGrid, outDrums, outLayers)) { outGrid = grid; outLayers = layersIn; }
    return stringMode ? outGrid : { grid: outGrid, layers: outLayers, drums: outDrums, fx: outFx, scratch: outScratch };
  }

  // ---------- Multi-Track Orchestration Helpers & Ensemble Arranger ----------
  function makeLayers(barsCount, entries) {
    const totalSteps = barsCount * barSteps;
    const len = barsCount * barSize;
    const buffers = {};
    for (const [step, row, voice, span = 1] of entries) {
      if (step < 0 || step >= totalSteps || row < 0 || row >= rows || !voice) continue;
      const id = channel(voice);
      if (!buffers[id]) buffers[id] = Array(len).fill('0');
      buffers[id][step * rows + row] = voiceChar(voice);
      for (let k = 1; k < span && step + k < totalSteps; k++) {
        buffers[id][(step + k) * rows + row] = holdChar;
      }
    }
    const layers = {};
    for (const id of instruments) {
      if (buffers[id]) {
        const s = sanitizeLayer(buffers[id].join(''), id);
        if (s) layers[id] = s;
      }
    }
    return layers;
  }

  // Summarize each bar's note events for a single track (or drums) to render DAW arrangement clips.
  function barSummary(loop, id) {
    const totalBars = Math.max(1, Math.round((loop?.grid?.length || empty.length) / barSize));
    const out = Array.from({ length: totalBars }, () => ({ count: 0, hits: [] }));
    if (id === 'drums') {
      const d = loop?.drums || '';
      for (let b = 0; b < totalBars; b++) {
        const base = b * barSteps;
        for (let s = 0; s < barSteps; s++) {
          const mask = parseInt(d[base + s] || '0', 16) || 0;
          if (!mask) continue;
          for (let p = 0; p < drumPads.length; p++) {
            if (mask & drumBits[drumPads[p]]) {
              out[b].count++;
              out[b].hits.push([s, p * 2.5 + 1.5, 1]);
            }
          }
        }
      }
      return out;
    }
    const layer = loop?.layers?.[id];
    if (!layer) return out;
    for (let b = 0; b < totalBars; b++) {
      const baseStep = b * barSteps;
      for (let s = 0; s < barSteps; s++) {
        const step = baseStep + s;
        for (let r = 0; r < rows; r++) {
          const idx = step * rows + r;
          if (voiceId(layer[idx])) {
            const span = Math.min(barSteps - s, noteSpan(layer, idx));
            out[b].count++;
            out[b].hits.push([s, r, span]);
          }
        }
      }
    }
    return out;
  }

  function clearTrackBar(loop, id, bar) {
    const totalBars = loop.grid.length / barSize;
    if (bar < 0 || bar >= totalBars) return false;
    if (id === 'drums') {
      const s = bar * barSteps;
      const next = loop.drums.slice(0, s) + '0'.repeat(barSteps) + loop.drums.slice(s + barSteps);
      if (next === loop.drums) return false;
      loop.drums = next;
      return true;
    }
    const src = loop.layers?.[id];
    if (!src) return false;
    const p = bar * barSize;
    const next = sanitizeLayer(src.slice(0, p) + '0'.repeat(barSize) + src.slice(p + barSize), id);
    if ((next || '') === src) return false;
    setLayer(loop, id, next || '0'.repeat(loop.grid.length));
    return true;
  }

  function copyTrackBar(loop, id, fromBar, toBar) {
    const totalBars = loop.grid.length / barSize;
    if (fromBar < 0 || fromBar >= totalBars || toBar < 0 || toBar >= totalBars || fromBar === toBar) return false;
    if (id === 'drums') {
      const f = fromBar * barSteps, t = toBar * barSteps;
      const clip = loop.drums.slice(f, f + barSteps);
      const next = loop.drums.slice(0, t) + clip + loop.drums.slice(t + barSteps);
      if (next === loop.drums) return false;
      loop.drums = next;
      return true;
    }
    const src = loop.layers?.[id];
    if (!src) return false;
    const f = fromBar * barSize, t = toBar * barSize;
    const clip = sanitizeGrid(src.slice(f, f + barSize));
    const next = sanitizeLayer(src.slice(0, t) + clip + src.slice(t + barSize), id);
    if ((next || '') === src) return false;
    setLayer(loop, id, next || '0'.repeat(loop.grid.length));
    return true;
  }

  function duplicateTrack(loop, fromId, toId, { octaveShift = 0 } = {}) {
    if (!instruments.includes(fromId) || !instruments.includes(toId) || fromId === toId) return false;
    const src = loop.layers?.[fromId];
    if (!src || !hasNotes(src)) return false;
    const targetChar = voiceChar(toId);
    const out = [...src].map(ch => (ch === '0' || ch === holdChar) ? ch : targetChar).join('');
    setLayer(loop, toId, out);
    if (octaveShift && loop.tracks?.[toId]) {
      loop.tracks[toId].octave = Math.max(-1, Math.min(1, octaveShift));
    }
    return true;
  }

  const defaultTrackRole = {
    3: 'bass', 4: 'pad', 1: 'pad', 10: 'arp', 9: 'arp',
    2: 'counter', 11: 'counter', 5: 'choir', 8: 'counter', drums: 'drums',
  };

  const ensembles = [
    {
      id: 'chamber',
      name: 'Chamber Orchestra',
      desc: 'Contrabass, sustained Chime strings, Piano, Harp Guitar, Keys & Celesta Bells across a concert hall.',
      parts: [[3, 'bass'], [4, 'pad'], [10, 'arp'], [11, 'counter'], [2, 'sparkle']],
      tracks: {
        3: { volume: 112, pan: 0, octave: 0, space: 42 },
        11: { volume: 106, pan: -14, octave: 0, space: 68 },
        4: { volume: 86, pan: -40, octave: 0, space: 95 },
        10: { volume: 80, pan: -55, octave: 0, space: 60 },
        1: { volume: 84, pan: 42, octave: 0, space: 72 },
        2: { volume: 74, pan: 58, octave: 0, space: 90 },
        5: { volume: 92, pan: 18, octave: 0, space: 95 },
        drums: { volume: 88, pan: 0, space: 32 },
      },
    },
    {
      id: 'lofi',
      name: 'Lo-Fi Quartet',
      desc: 'Warm Bass, held Keys chords, off-beat Guitar plucks, Chime halo & sleepy 404 drums.',
      parts: [[3, 'bass'], [1, 'pad'], [10, 'arp'], [4, 'sparkle'], ['drums', 'drums']],
      useVinyl: true,
      tracks: {
        3: { volume: 115, pan: 0, octave: 0, space: 30 },
        1: { volume: 94, pan: -36, octave: 0, space: 76 },
        10: { volume: 88, pan: 44, octave: 0, space: 64 },
        4: { volume: 72, pan: 24, octave: 0, space: 92 },
        11: { volume: 96, pan: -12, octave: 0, space: 70 },
        drums: { volume: 108, pan: 0, space: 26 },
      },
    },
    {
      id: 'synth',
      name: 'Synthwave Band',
      desc: 'Driving Bass, wide Keys pad, sparkling 8-Bit arpeggios, Bells & punchy 404 groove.',
      parts: [[3, 'bass'], [1, 'pad'], [9, 'arp'], [2, 'sparkle'], ['drums', 'drums']],
      tracks: {
        3: { volume: 116, pan: 0, octave: 0, space: 25 },
        1: { volume: 88, pan: -46, octave: 0, space: 84 },
        9: { volume: 78, pan: 48, octave: 0, space: 52 },
        2: { volume: 76, pan: -28, octave: 1, space: 90 },
        11: { volume: 100, pan: 12, octave: 0, space: 68 },
        drums: { volume: 112, pan: 0, space: 22 },
      },
    },
    {
      id: 'choir',
      name: 'Celestial Choir',
      desc: 'Lush Robot Ah/Oh/Ee vocal chords, Chime strings, soft Piano & shimmering Bells.',
      parts: [[3, 'bass'], [5, 'choir'], [4, 'pad'], [2, 'sparkle']],
      tracks: {
        3: { volume: 104, pan: 0, octave: 0, space: 55 },
        5: { volume: 106, pan: 0, octave: 0, space: 100 },
        4: { volume: 84, pan: -44, octave: 0, space: 96 },
        2: { volume: 74, pan: 46, octave: 0, space: 94 },
        11: { volume: 96, pan: -16, octave: 0, space: 78 },
        8: { volume: 76, pan: 26, octave: 0, space: 82 },
      },
    },
    {
      id: 'arcade',
      name: 'Chiptune Squad',
      desc: 'Bouncy Bass, fast 8-Bit arps, playful Cat accents, crisp Bells & breakbeat 404 drums.',
      parts: [[3, 'bass'], [9, 'arp'], [8, 'counter'], [2, 'sparkle'], ['drums', 'drums']],
      tracks: {
        3: { volume: 114, pan: 0, octave: 0, space: 22 },
        9: { volume: 94, pan: -30, octave: 0, space: 38 },
        8: { volume: 82, pan: 44, octave: 0, space: 56 },
        2: { volume: 78, pan: -48, octave: 0, space: 70 },
        drums: { volume: 114, pan: 0, space: 20 },
      },
    },
  ];

  // Infer per-bar root rows and rhythmic activity from existing layers so new parts harmonize naturally.
  function analyzeBars(loop, startBar = 0, barCount = null) {
    const totalBars = Math.max(1, Math.round((loop?.grid?.length || empty.length) / barSize));
    const count = Math.max(1, Math.min(totalBars - startBar, barCount ?? totalBars));
    const defaultProg = [rows - 1, rows - 3, rows - 2, rows - 4];
    const layers = loop?.layers || {};
    const ids = instruments.filter(id => layers[id]);
    const barsInfo = [];
    for (let b = 0; b < count; b++) {
      const absBar = startBar + b;
      const baseStep = absBar * barSteps;
      let lowestRow = -1, highestRow = rows, hits = 0;
      for (const id of ids) {
        const l = layers[id];
        for (let s = 0; s < barSteps; s++) {
          const stepIdx = (baseStep + s) * rows;
          for (let r = 0; r < rows; r++) {
            if (voiceId(l[stepIdx + r])) {
              hits++;
              if (r > lowestRow) lowestRow = r;
              if (r < highestRow) highestRow = r;
            }
          }
        }
      }
      let root = lowestRow >= 0 ? Math.max(easyRow + 1, Math.min(rows - 1, lowestRow)) : defaultProg[b % defaultProg.length];
      if (lowestRow >= 0 && lowestRow < easyRow) {
        root = Math.min(rows - 1, lowestRow + 5);
      }
      barsInfo.push({ bar: absBar, root, lowestRow, highestRow: highestRow < rows ? highestRow : easyRow, hits });
    }
    return barsInfo;
  }

  // Generate one complementary orchestral part on `trackId` across [startBar, startBar + barCount) without touching other tracks.
  function generatePart(loop, trackId, { role = null, startBar = 0, barCount = null, easy = false, rng = Math.random } = {}) {
    const totalBars = Math.max(1, Math.round((loop?.grid?.length || empty.length) / barSize));
    const start = Math.max(0, Math.min(totalBars - 1, startBar));
    const count = Math.max(1, Math.min(totalBars - start, barCount ?? totalBars));
    const partRole = role || defaultTrackRole[trackId] || 'counter';
    const pick = arr => arr[Math.floor(rng() * arr.length)];
    const minRow = easy ? easyRow : 0;
    const stride = easy ? 2 : 1;
    const clampRow = r => Math.max(minRow, Math.min(rows - 1, r));
    const barsInfo = analyzeBars(loop, start, count);
    const nextLayers = { ...(loop.layers || {}) };
    let nextDrums = loop.drums || '0'.repeat(totalBars * barSteps);

    if (trackId === 'drums' || partRole === 'drums') {
      const masks = [...nextDrums].map(ch => parseInt(ch, 16) || 0);
      const bpm = loop?.bpm || 100;
      const brisk = bpm >= 120;
      for (let b = 0; b < count; b++) {
        const base = (start + b) * barSteps;
        for (let s = 0; s < barSteps; s++) masks[base + s] = 0;
        masks[base] |= drumBits.kick;
        masks[base + (brisk ? 3 : 4)] |= drumBits.kick;
        if (brisk && rng() < 0.7) masks[base + 5] |= drumBits.kick;
        masks[base + (brisk ? 2 : 4)] |= drumBits.snare;
        if (brisk) masks[base + 6] |= drumBits.snare | (rng() < 0.7 ? drumBits.clap : 0);
        else if (b % 2 === 1 && rng() < 0.65) masks[base + 4] |= drumBits.clap;
        for (let s = 0; s < barSteps; s += brisk ? 1 : 2) {
          if (s % 2 === 0 || rng() < 0.72) masks[base + s] |= drumBits.hat;
        }
      }
      nextDrums = masks.map(m => m.toString(16)).join('');
      return { grid: loop.grid, layers: nextLayers, drums: nextDrums };
    }

    const id = channel(trackId);
    const len = totalBars * barSize;
    const cells = [...(nextLayers[id] || '0'.repeat(len))];
    for (let i = start * barSize; i < (start + count) * barSize; i++) cells[i] = '0';
    const put = (step, row, voice, span = 1) => {
      const absStep = start * barSteps + step;
      const totalSteps = (start + count) * barSteps;
      if (step < 0 || absStep >= totalSteps) return false;
      const s = easy ? absStep - absStep % 2 : absStep;
      const r = clampRow(row);
      if (cells[s * rows + r] !== '0') return false;
      let target = Math.max(1, Math.min(span, totalSteps - s));
      if (easy && target > 1 && target % 2 === 0) target = Math.max(1, target - 1);
      let actual = 1;
      while (actual < target && cells[(s + actual) * rows + r] === '0') actual++;
      if (easy && actual > 1 && actual % 2 === 0) actual--;
      cells[s * rows + r] = voiceChar(voice);
      for (let k = 1; k < actual; k++) cells[(s + k) * rows + r] = holdChar;
      return true;
    };

    for (let b = 0; b < count; b++) {
      const base = b * barSteps;
      const root = barsInfo[b].root;
      const fifth = clampRow(root - 2);
      const third = clampRow(root - 1);
      const oct = clampRow(root - 5);
      if (partRole === 'bass') {
        if (rng() < 0.5) {
          put(base, root, id, easy ? 3 : 4);
          put(base + 4, clampRow(root - pick([0, 2])), id, easy ? 3 : 4);
        } else {
          put(base, root, id, easy ? 1 : 2);
          if (!easy && rng() < 0.65) put(base + 3, root, id, 1);
          put(base + 4, fifth, id, easy ? 1 : 2);
          if (!easy && rng() < 0.55) put(base + 6, third, id, 2);
        }
      } else if (partRole === 'pad') {
        const holdLen = easy ? 7 : 8;
        put(base, fifth, id, holdLen);
        put(base, clampRow(root - 3), id, easy ? 5 : 6);
        if (rng() < 0.45) put(base + 4, clampRow(root - 4), id, easy ? 3 : 4);
      } else if (partRole === 'choir') {
        const vowels = [5, 6, 7];
        const v1 = pick([5, 6]), v2 = pick(vowels);
        put(base, clampRow(root - 2), v1, easy ? 7 : 8);
        put(base, clampRow(root - 4), v2, easy ? 3 : 4);
        put(base + 4, clampRow(root - pick([3, 5])), pick(vowels), easy ? 3 : 4);
      } else if (partRole === 'arp') {
        const chordRows = [root, third, fifth, clampRow(root - 3), oct].map(clampRow);
        for (let s = 0; s < barSteps; s += stride) {
          if (s % 2 === 1 || rng() < 0.72) {
            const r = chordRows[(s + b) % chordRows.length];
            put(base + s, r, id, 1);
          }
        }
      } else if (partRole === 'sparkle') {
        const hi = clampRow(Math.min(easy ? easyRow : 2, oct));
        if (rng() < 0.8) put(base + (easy ? 2 : pick([2, 3])), hi, id, easy ? 1 : 2);
        if (rng() < 0.85) put(base + (easy ? 6 : pick([5, 6])), clampRow(hi + pick([0, 1, 2])), id, easy ? 1 : 2);
      } else {
        let cur = clampRow(root - pick([2, 3, 4]));
        for (let s = 0; s < barSteps; s += stride) {
          const hit = s % 2 === 0 ? 0.62 : 0.25;
          if (rng() < hit) {
            cur = clampRow(cur + pick([-2, -1, 1, 2]));
            const holdLen = (s === 0 || s === 4) && rng() < 0.5 ? (easy ? 3 : pick([2, 3])) : 1;
            if (put(base + s, cur, id, holdLen) && holdLen > 1) s += holdLen - stride;
          }
        }
      }
    }

    const cleaned = sanitizeLayer(cells.join(''), id);
    if (cleaned) nextLayers[id] = cleaned;
    else delete nextLayers[id];
    return {
      grid: composeGrid(nextLayers, len),
      layers: nextLayers,
      drums: nextDrums,
    };
  }

  // Orchestrate the current loop into a full multi-track ensemble arrangement without overwriting existing tracks.
  function orchestrate(loop, { ensemble = 'chamber', startBar = 0, barCount = null, easy = false, rng = Math.random } = {}) {
    const preset = ensembles.find(e => e.id === ensemble) || ensembles[0];
    const totalBars = Math.max(1, Math.round((loop?.grid?.length || empty.length) / barSize));
    const start = Math.max(0, Math.min(totalBars - 1, startBar));
    const count = Math.max(1, Math.min(totalBars - start, barCount ?? totalBars));
    const working = {
      grid: loop.grid,
      layers: { ...(loop.layers || {}) },
      drums: loop.drums || '0'.repeat(totalBars * barSteps),
      fx: loop.fx || '0'.repeat(totalBars * barSteps),
      scratch: loop.scratch || '0'.repeat(totalBars * barSteps),
      tracks: cleanTracks(loop.tracks),
      bpm: loop.bpm,
    };
    const winStart = start * barSize, winEnd = (start + count) * barSize;
    const anyInWindow = Object.values(working.layers).some(l => l && hasNotes(l.slice(winStart, winEnd)));
    if (!anyInWindow) {
      const seedTrack = preset.id === 'choir' ? 5 : preset.id === 'arcade' ? 9 : 11;
      const seeded = generatePart(working, seedTrack, { role: preset.id === 'choir' ? 'choir' : 'counter', startBar: start, barCount: count, easy, rng });
      working.layers = seeded.layers;
      working.grid = seeded.grid;
    }
    for (const [partTrack, role] of preset.parts) {
      if (partTrack === 'drums') {
        const dSlice = working.drums.slice(start * barSteps, (start + count) * barSteps);
        if (!hasDrums(dSlice)) {
          const gen = generatePart(working, 'drums', { role: 'drums', startBar: start, barCount: count, easy, rng });
          working.drums = gen.drums;
        }
        continue;
      }
      const existingSlice = (working.layers[partTrack] || '').slice(winStart, winEnd);
      if (hasNotes(existingSlice)) continue;
      const gen = generatePart(working, partTrack, { role, startBar: start, barCount: count, easy, rng });
      working.layers = gen.layers;
      working.grid = gen.grid;
    }
    if (preset.useVinyl) {
      const fxArr = [...working.fx].map(ch => parseInt(ch, 16) || 0);
      for (let s = start * barSteps; s < (start + count) * barSteps; s++) fxArr[s] |= fxBits.vinyl;
      working.fx = fxArr.map(m => m.toString(16)).join('');
    }
    for (const [idKey, cfg] of Object.entries(preset.tracks)) {
      const id = (idKey === 'drums' || idKey === 'vocal') ? idKey : Number(idKey);
      if (!working.tracks[id]) continue;
      working.tracks[id] = {
        ...working.tracks[id],
        volume: cfg.volume ?? working.tracks[id].volume,
        pan: cfg.pan ?? working.tracks[id].pan,
        octave: (id === 'drums' || id === 'vocal') ? 0 : (cfg.octave ?? working.tracks[id].octave),
        space: cfg.space ?? working.tracks[id].space,
      };
    }
    working.grid = composeGrid(working.layers, totalBars * barSize);
    return {
      ensemble: preset,
      grid: working.grid,
      layers: working.layers,
      drums: working.drums,
      fx: working.fx,
      scratch: working.scratch,
      tracks: working.tracks,
    };
  }

  function makePattern(barsCount, entries) {
    const totalSteps = barsCount * barSteps;
    const cells = Array(barsCount * barSize).fill('0');
    for (const [step, row, voice, span = 1] of entries) {
      if (step < 0 || step >= totalSteps || row < 0 || row >= rows) continue;
      cells[step * rows + row] = voiceChar(voice);
      for (let k = 1; k < span && step + k < totalSteps; k++) {
        cells[(step + k) * rows + row] = holdChar;
      }
    }
    return sanitizeGrid(cells.join(''));
  }
  function makeMask(barsCount, map, bits) {
    const steps = barsCount * barSteps;
    const masks = Array(steps).fill(0);
    for (const [name, list] of Object.entries(map)) {
      const bit = bits[name] || 0;
      for (const s of list) if (s >= 0 && s < steps) masks[s] |= bit;
    }
    return masks.map(m => m.toString(16)).join('');
  }
  function makeScratch(barsCount, map) {
    const steps = barsCount * barSteps;
    const out = Array(steps).fill('0');
    for (const [step, kind] of Object.entries(map)) {
      const s = Number(step), id = scratchId(kind);
      if (s >= 0 && s < steps && id) out[s] = String(id);
    }
    return out.join('');
  }
  const range = (start, end, step = 1) => {
    const out = [];
    for (let i = start; i <= end; i += step) out.push(i);
    return out;
  };

  // Curriculum of starter loops teaching music-making fundamentals, culminating in a short orchestrated opus.
  const demos = [
    // 1. Pacing: sparse held notes with intentional rests (fits Easy mode).
    {
      name: '1. Pacing & Space',
      lesson: 'Leave rests between held notes so each phrase can breathe.',
      scale: 'sunny',
      view: 'ripples',
      bpm: 76,
      sustain: 70,
      space: 58,
      grid: makePattern(2, [
        // Bar 1 (C): held bass & piano with an answering chime, then beat 4 breathes open.
        [0, 10, 3, 5], [0, 8, 11, 3], [2, 7, 4, 3],
        // Bar 2 (G -> C): calm lift and gentle landing home.
        [8, 7, 3, 3], [8, 9, 11, 3], [10, 6, 4, 3], [12, 5, 11, 3],
      ]),
    },

    // 2. Slow Tempo: 52 BPM chill lo-fi with long held chords, warm 404 vinyl sim, and tape-stop breath.
    {
      name: '2. Slow Tempo Drift',
      lesson: 'Slow tempo (52 BPM) — long held chords and 404 Vinyl Sim create an unhurried, cozy pulse.',
      scale: 'dreamy',
      view: 'aurora',
      bpm: 52,
      sustain: 84,
      space: 74,
      grid: makePattern(4, [
        // Bar 1 (Am7)
        [0, 10, 3, 7], [0, 7, 1, 6], [0, 6, 1, 6], [2, 4, 10, 4], [4, 0, 4, 4],
        // Bar 2 (Cmaj9)
        [8, 9, 3, 7], [8, 7, 1, 6], [8, 8, 1, 6], [10, 1, 10, 4], [12, 2, 4, 4],
        // Bar 3 (Dm7)
        [16, 8, 3, 7], [16, 4, 1, 6], [16, 5, 1, 6], [18, 6, 10, 4], [20, 3, 4, 4],
        // Bar 4 (Em7 turnaround)
        [24, 7, 3, 6], [24, 6, 1, 5], [24, 8, 1, 5], [26, 2, 10, 4], [28, 1, 4, 3],
      ]),
      drums: makeMask(4, {
        kick: [0, 5, 8, 13, 16, 21, 24, 29],
        snare: [4, 12, 20, 28],
        hat: range(0, 30, 2),
      }, drumBits),
      fx: makeMask(4, {
        vinyl: range(0, 31),
        stop: [31],
      }, fxBits),
    },

    // 3. Timing & Syncopation: locking kicks & snares to the grid while guitar/bass groove on off-beats + 404 scratches.
    {
      name: '3. Timing & Pocket',
      lesson: 'Timing & syncopation — anchor kicks/snares on the beat, play guitar on the off-beats, and accent with 404 scratches.',
      scale: 'dreamy',
      view: 'scope',
      bpm: 98,
      sustain: 34,
      space: 24,
      grid: makePattern(2, [
        // Bar 1 (Am): beat-1 & syncopated 2& bass, off-beat funk guitar, crisp keys stabs
        [0, 10, 3, 2], [3, 10, 3], [4, 7, 3, 2], [7, 6, 3],
        [1, 5, 10], [3, 4, 10], [5, 2, 10], [6, 3, 10],
        [2, 7, 1], [2, 4, 1], [7, 2, 1],
        // Bar 2 (C -> G turnaround)
        [8, 9, 3, 2], [11, 8, 3], [12, 6, 3, 2], [15, 7, 3],
        [9, 4, 10], [11, 2, 10], [13, 1, 10], [14, 2, 10],
        [10, 4, 1], [10, 1, 1], [14, 6, 1],
      ]),
      drums: makeMask(2, {
        kick: [0, 3, 8, 11, 13],
        snare: [2, 6, 10, 14],
        hat: range(0, 15),
        clap: [6, 14],
      }, drumBits),
      fx: makeMask(2, { djfx: [15] }, fxBits),
      scratch: makeScratch(2, { 7: 'chirp', 15: 'baby' }),
    },

    // 4. Making Melodies: A-B-A'-C call-and-response contour with stepwise motion, a high climax, and held landing notes.
    {
      name: '4. Making Melodies',
      lesson: 'Making melodies — repeat a motif, ask a musical question, climb to one high peak, then resolve home on a held note.',
      scale: 'sunny',
      view: 'ripples',
      bpm: 92,
      sustain: 58,
      space: 44,
      grid: makePattern(4, [
        // Bar 1 (Statement, C): rising E-G-A settling on held G
        [0, 10, 3, 4], [4, 7, 3, 4], [2, 8, 10], [6, 8, 10],
        [0, 3, 11], [1, 2, 11], [2, 1, 11, 2], [4, 2, 11, 3],
        // Bar 2 (Question, Am -> D): stepwise answer pausing on open D
        [8, 6, 3, 4], [12, 9, 3, 4], [10, 8, 10], [14, 6, 10],
        [8, 3, 11], [9, 4, 11], [10, 5, 11, 2], [12, 4, 11, 3],
        [15, 2, 2],
        // Bar 3 (Peak, C -> Am): same rhythm lifted to the high C6 climax
        [16, 10, 3, 4], [20, 6, 3, 4], [18, 8, 10], [22, 5, 10],
        [16, 2, 11], [17, 1, 11], [18, 0, 11, 3], [21, 1, 11], [22, 2, 11, 2],
        // Bar 4 (Resolution, G -> C): gentle descent to a long held C5 home note + bell glow
        [24, 7, 3, 4], [28, 10, 3, 4], [26, 9, 10], [30, 8, 10],
        [24, 3, 11, 2], [26, 4, 11, 2], [28, 5, 11, 4],
        [28, 2, 2, 2], [30, 0, 2, 2],
      ]),
    },

    // 5. Fast Tempo: 176 BPM arcade rush with short sustain, 8-Bit arpeggios, driving drums, and 404 Crush + DJFX.
    {
      name: '5. Fast Tempo Rush',
      lesson: 'Fast tempo (176 BPM) — lower sustain keeps rapid 8-Bit arpeggios, punchy drums, and 404 Crush sharp and clear.',
      scale: 'starlight',
      view: 'catwalk',
      bpm: 176,
      sustain: 22,
      space: 20,
      grid: makePattern(4, [
        // Bar 1 (Cmaj7)
        [0, 10, 3], [2, 10, 3], [4, 5, 3], [6, 10, 3],
        [0, 4, 9], [1, 2, 9], [2, 1, 9], [3, 0, 9], [4, 1, 9, 2], [6, 2, 9], [7, 4, 9],
        // Bar 2 (Em)
        [8, 9, 3], [10, 9, 3], [12, 7, 3], [14, 9, 3],
        [8, 4, 9], [9, 2, 9], [10, 1, 9], [11, 2, 9], [12, 3, 9, 2], [14, 4, 9], [15, 2, 9],
        [12, 1, 2],
        // Bar 3 (Gmaj7)
        [16, 7, 3], [18, 7, 3], [20, 6, 3], [22, 7, 3],
        [16, 2, 9], [17, 1, 9], [18, 0, 9], [19, 1, 9], [20, 2, 9], [21, 3, 9], [22, 4, 9, 2],
        [18, 2, 2],
        // Bar 4 (B -> Em turnaround)
        [24, 6, 3], [26, 6, 3], [28, 7, 3], [30, 6, 3],
        [24, 3, 9], [25, 2, 9], [26, 1, 9, 2], [28, 0, 9], [29, 1, 9], [30, 2, 9], [31, 1, 9],
        [28, 2, 2],
      ]),
      drums: makeMask(4, {
        kick: [0, 5, 8, 13, 16, 21, 24, 27, 29],
        snare: [2, 6, 10, 14, 18, 22, 26, 30],
        hat: range(0, 31),
        clap: [6, 14, 22, 30, 31],
      }, drumBits),
      fx: makeMask(4, {
        crush: range(24, 29),
        djfx: [30, 31],
      }, fxBits),
    },

    // 6. Acapella: pure vocal harmony with Robot Ah/Oh/Ee held chords and a gentle Cat counterpoint — no drums or instruments.
    {
      name: '6. Acapella Choir',
      lesson: 'Acapella — pure vocals with no drums or instruments: held Robot Oh/Ah chords supporting a singing Ee/Ah lead and Cat tag.',
      scale: 'dreamy',
      view: 'aurora',
      bpm: 78,
      sustain: 76,
      space: 66,
      grid: makePattern(4, [
        // Bar 1 (Am7 vocal choir)
        [0, 10, 6, 7], [0, 7, 5, 7], [0, 4, 5, 2], [2, 3, 6, 2], [4, 2, 7, 4],
        // Bar 2 (Cmaj7 vocal answer)
        [8, 9, 6, 7], [8, 6, 5, 7], [8, 2, 5, 2], [10, 1, 7, 2], [12, 2, 6, 3], [15, 3, 5],
        // Bar 3 (Dm7 soaring vocal climax)
        [16, 8, 6, 7], [16, 5, 5, 7], [16, 4, 5, 2], [18, 1, 7, 2], [20, 0, 7, 4],
        // Bar 4 (Em7 cadence + sweet Cat vocal harmony)
        [24, 7, 6, 7], [24, 6, 5, 4], [24, 1, 6, 2], [26, 2, 5, 2], [28, 3, 6, 2], [30, 4, 5, 2],
        [28, 5, 8, 3],
      ]),
      tracks: cleanTracks({
        5: { volume: 112, pan: 0 },
        8: { volume: 78, pan: 22 },
      }),
    },

    // 7. Layering: each instrument stays in its own pitch register (Bass low, Keys mid-low, Guitar mid, Bells high, Drums underneath).
    {
      name: '7. Layering Stack',
      lesson: 'Layering — give every part its own pitch lane: Bass low, held Keys chords in the middle, plucked Guitar, Bells on top, plus drums.',
      scale: 'sunny',
      view: 'aurora',
      bpm: 108,
      sustain: 54,
      space: 40,
      grid: makePattern(4, [
        // Bar 1 (C)
        [0, 10, 3, 4], [4, 7, 3, 4],
        [0, 8, 1, 7],
        [1, 5, 10], [3, 3, 10], [5, 2, 10], [7, 3, 10],
        [0, 2, 2, 2], [2, 1, 2], [4, 0, 2, 2], [6, 1, 2],
        // Bar 2 (Am)
        [8, 6, 3, 4], [12, 8, 3, 4],
        [8, 5, 1, 7],
        [9, 3, 10], [11, 2, 10], [13, 1, 10], [15, 2, 10],
        [8, 2, 2, 2], [10, 3, 2, 2], [12, 4, 2, 3],
        // Bar 3 (Dm)
        [16, 9, 3, 4], [20, 6, 3, 4],
        [16, 7, 1, 7],
        [17, 5, 10], [19, 4, 10], [21, 3, 10], [23, 4, 10],
        [16, 3, 2, 2], [18, 2, 2], [20, 1, 2, 2], [22, 0, 2, 2],
        // Bar 4 (G)
        [24, 7, 3, 4], [28, 7, 3, 2], [30, 9, 3, 2],
        [24, 8, 1, 7],
        [25, 6, 10], [27, 5, 10], [29, 6, 10], [31, 5, 10],
        [24, 1, 2, 2], [26, 2, 2, 2], [28, 3, 2, 2], [30, 4, 2, 2],
      ]),
      drums: makeMask(4, {
        kick: range(0, 28, 4),
        snare: range(2, 30, 4),
        hat: range(1, 31, 2),
        clap: [6, 14, 22, 30],
      }, drumBits),
    },

    // 8. Build-Up: 8-bar tension-and-release arc from sparse intro -> rising snares & 404 Crush -> Tape Stop -> full Drop.
    {
      name: '8. The Build-Up',
      lesson: 'Build-up — start sparse, stack harmonies and accelerating snares, pause with 404 Tape Stop + Spin-back, then hit the drop!',
      scale: 'night',
      view: 'catwalk',
      bpm: 126,
      sustain: 50,
      space: 46,
      grid: makePattern(8, [
        // Bars 1-2: Sparse moody intro (Bass + held Chime)
        [0, 10, 3, 2], [4, 10, 3, 2], [0, 7, 4, 8],
        [8, 6, 3, 2], [12, 7, 3, 2], [8, 8, 4, 4], [12, 9, 4, 4],
        // Bars 3-4: Piano harmony & 8-Bit pulse join
        [16, 10, 3, 2], [20, 10, 3, 2], [22, 8, 3, 2], [16, 7, 4, 8],
        [16, 5, 11, 2], [18, 3, 11, 2], [20, 5, 11, 2], [22, 4, 11, 2],
        [17, 2, 9], [19, 2, 9], [21, 2, 9], [23, 2, 9],
        [24, 6, 3, 2], [26, 6, 3, 2], [28, 7, 3, 2], [30, 7, 3, 2],
        [24, 8, 4, 4], [28, 9, 4, 4],
        [24, 3, 11, 2], [26, 5, 11, 2], [28, 4, 11, 2], [30, 3, 11, 2],
        [25, 1, 9], [27, 2, 9], [29, 2, 9], [31, 1, 9],
        // Bars 5-6: Climbing riser -> silence & Tape Stop on steps 46-47
        [32, 10, 3, 2], [34, 10, 3, 2], [36, 8, 3, 2], [38, 8, 3, 2],
        [32, 7, 4, 4], [36, 6, 4, 4],
        [32, 5, 11, 2], [34, 4, 11, 2], [36, 3, 11, 2], [38, 2, 11, 2],
        [33, 3, 9], [35, 2, 9], [37, 1, 9], [39, 1, 9],
        [40, 7, 3], [41, 7, 3], [42, 7, 3], [43, 7, 3], [44, 7, 3], [45, 7, 3],
        [40, 5, 4, 3], [43, 4, 4, 3],
        [40, 3, 9], [41, 2, 9], [42, 1, 9], [43, 0, 9], [44, 0, 9], [45, 0, 9],
        // Bars 7-8: Full drop!
        [48, 10, 3, 2], [51, 10, 3], [52, 8, 3, 2], [55, 7, 3],
        [48, 8, 11, 2], [50, 7, 11, 2], [52, 6, 11, 2], [54, 7, 11],
        [48, 5, 4, 4], [52, 3, 4, 4],
        [48, 0, 9, 2], [50, 1, 9], [51, 2, 9], [52, 0, 9, 2], [54, 1, 9], [55, 2, 9],
        [56, 6, 3, 2], [59, 6, 3], [60, 7, 3, 2], [62, 7, 3, 2],
        [56, 8, 11, 2], [58, 7, 11, 2], [60, 9, 11, 2], [62, 8, 11, 2],
        [56, 3, 4, 4], [60, 4, 4, 4],
        [56, 1, 9, 2], [58, 2, 9], [59, 1, 9], [60, 2, 9, 2], [62, 1, 9], [63, 0, 9],
      ]),
      drums: makeMask(8, {
        kick: [0, 4, 8, 12, 16, 20, 24, 28, 32, 34, 36, 38, 40, 42, 44, 48, 51, 52, 55, 56, 59, 60, 62],
        snare: [20, 26, 30, 32, 34, 36, 38, 40, 41, 42, 43, 44, 45, 50, 54, 58, 62, 63],
        clap: [42, 43, 44, 45, 50, 54, 58, 62],
        hat: [10, 14, 17, 19, 21, 23, ...range(24, 45), ...range(48, 63)],
      }, drumBits),
      fx: makeMask(8, {
        crush: range(40, 45),
        stop: [46, 47],
        djfx: [63],
      }, fxBits),
      scratch: makeScratch(8, { 47: 'spinback' }),
    },

    // 9. Mixer Use: wide stereo soundstage with Guitar panned left, Keys right, centered Bass & Piano — opens the Mixer automatically.
    {
      name: '9. Mixer Soundstage',
      lesson: 'Mixer use — center Bass & Piano, pan Guitar left (L58) and Keys right (R58) for width, and test Mute/Solo on each strip.',
      scale: 'sunny',
      view: 'scope',
      openMixer: true,
      bpm: 104,
      sustain: 52,
      space: 48,
      grid: makePattern(4, [
        // Bar 1 (C): Guitar answers left, Keys answers right, Piano leads center
        [0, 10, 3, 4], [4, 7, 3, 4], [0, 8, 4, 8],
        [0, 5, 10], [1, 3, 10], [3, 2, 10],
        [4, 5, 1, 2], [6, 4, 1], [7, 5, 1],
        [0, 2, 11, 2], [2, 1, 11, 2], [4, 2, 11, 2], [6, 3, 11, 2],
        [2, 0, 2], [6, 0, 2],
        // Bar 2 (G)
        [8, 7, 3, 4], [12, 9, 3, 4], [8, 9, 4, 4], [12, 7, 4, 4],
        [8, 4, 10], [9, 2, 10], [11, 1, 10],
        [12, 6, 1, 2], [14, 5, 1], [15, 6, 1],
        [8, 3, 11, 2], [10, 4, 11, 2], [12, 2, 11, 3],
        [14, 1, 8, 2], [10, 0, 2],
        // Bar 3 (Am)
        [16, 6, 3, 4], [20, 8, 3, 4], [16, 8, 4, 4], [20, 6, 4, 4],
        [16, 5, 10], [17, 3, 10], [19, 2, 10],
        [20, 5, 1, 2], [22, 4, 1], [23, 5, 1],
        [16, 1, 11, 2], [18, 0, 11, 2], [20, 1, 11, 2], [22, 2, 11, 2],
        [18, 2, 2], [22, 0, 2],
        // Bar 4 (Dm -> G)
        [24, 9, 3, 4], [28, 7, 3, 4], [24, 7, 4, 4], [28, 9, 4, 4],
        [24, 4, 10], [25, 2, 10], [27, 1, 10],
        [28, 6, 1, 2], [30, 5, 1, 2],
        [24, 3, 11, 2], [26, 4, 11, 2], [28, 2, 11, 2], [30, 3, 11, 2],
        [30, 1, 8, 2], [26, 0, 2], [30, 0, 2],
      ]),
      drums: makeMask(4, {
        kick: range(0, 28, 4),
        snare: range(2, 30, 4),
        hat: [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15, 16, 18, 19, 20, 22, 23, 24, 26, 27, 28, 30, 31],
      }, drumBits),
      tracks: cleanTracks({
        3: { volume: 118, pan: 0 },
        11: { volume: 108, pan: 0 },
        10: { volume: 90, pan: -58 },
        1: { volume: 88, pan: 58 },
        4: { volume: 72, pan: -32 },
        2: { volume: 68, pan: 42 },
        8: { volume: 76, pan: -18 },
      }),
    },

    // 10. Grand Opus: 16-bar multi-track orchestrated piece in four movements (Dawn Overture -> Momentum -> Choir Bridge -> Finale & Coda).
    (() => {
      const opusLayers = makeLayers(16, [
        // --- Movement I: Dawn Overture (Bars 1-4) ---
        // Bar 1 (Cmaj7): contrabass pedal, sustained string chimes, harp arpeggios, lyrical piano theme (with unison layering)
        [0, 10, 3, 8], [0, 7, 4, 8], [0, 4, 4, 8],
        [1, 9, 10], [2, 5, 10], [3, 4, 10], [5, 5, 10], [6, 9, 10], [7, 5, 10],
        [0, 4, 11, 2], [2, 2, 11, 2], [4, 1, 11, 4],
        // Bar 2 (Em)
        [8, 9, 3, 8], [8, 6, 4, 8], [8, 2, 4, 8],
        [9, 7, 10], [10, 4, 10], [11, 2, 10], [13, 4, 10], [14, 7, 10], [15, 4, 10],
        [8, 0, 11, 2], [10, 1, 11, 2], [12, 2, 11, 2], [14, 3, 11, 2],
        // Bar 3 (Gmaj7): celesta bells enter softly
        [16, 7, 3, 8], [16, 8, 4, 8], [16, 4, 4, 8],
        [17, 6, 10], [18, 3, 10], [19, 6, 10], [21, 3, 10], [22, 6, 10], [23, 3, 10],
        [16, 2, 11, 4], [20, 4, 11, 2], [22, 2, 11, 2],
        [20, 0, 2, 2], [22, 1, 2, 2],
        // Bar 4 (Bm7 -> G lift)
        [24, 6, 3, 4], [28, 7, 3, 4], [24, 8, 4, 4], [28, 6, 4, 4],
        [25, 5, 10], [26, 4, 10], [27, 5, 10], [29, 5, 10], [30, 4, 10], [31, 5, 10],
        [24, 3, 11, 2], [26, 2, 11, 2], [28, 1, 11, 2], [30, 2, 11, 2],

        // --- Movement II: Gathering Momentum (Bars 5-8) ---
        // Bar 5 (Cmaj7): warm Keys chords, celesta countermelody, orchestral pulse
        [32, 10, 3, 4], [36, 5, 3, 4], [32, 7, 4, 8], [32, 4, 4, 8],
        [32, 9, 1, 4], [36, 6, 1, 4],
        [33, 5, 10], [35, 4, 10], [37, 4, 10], [39, 4, 10],
        [32, 4, 11, 2], [34, 2, 11, 2], [36, 1, 11, 2], [38, 0, 11, 2],
        [34, 0, 2], [36, 2, 2], [38, 1, 2],
        // Bar 6 (Em)
        [40, 9, 3, 4], [44, 7, 3, 4], [40, 6, 4, 8],
        [40, 7, 1, 4], [44, 9, 1, 4],
        [41, 4, 10], [43, 5, 10], [45, 4, 10], [47, 5, 10],
        [40, 1, 11, 2], [42, 2, 11, 2], [44, 3, 11, 2], [46, 2, 11, 2],
        [40, 0, 2], [42, 1, 2], [46, 0, 2],
        // Bar 7 (Gmaj7 -> Bm)
        [48, 7, 3, 4], [52, 6, 3, 4], [48, 8, 4, 8],
        [48, 6, 1, 4], [52, 7, 1, 4],
        [49, 4, 10], [51, 3, 10], [53, 4, 10], [55, 3, 10],
        [48, 2, 11, 2], [50, 1, 11, 2], [52, 0, 11, 2], [54, 1, 11, 2],
        [48, 0, 2], [50, 2, 2], [54, 2, 2],
        // Bar 8 (Cmaj7#11 -> G turnaround)
        [56, 10, 3, 4], [60, 7, 3, 4], [56, 9, 4, 4], [60, 8, 4, 4],
        [56, 7, 1, 4], [60, 6, 1, 4],
        [57, 5, 10], [59, 4, 10], [61, 4, 10], [63, 5, 10],
        [56, 3, 11, 2], [58, 2, 11, 2], [60, 1, 11, 3], [63, 2, 11],
        [56, 1, 2], [58, 0, 2], [62, 0, 2],

        // --- Movement III: Symphonic Choir & Rising Bridge (Bars 9-12) ---
        // Bar 9 (Em9): Robot choir enters with sustained vowels + staccato 8-Bit spiccato
        [64, 9, 3, 4], [68, 9, 3, 4],
        [64, 7, 6, 8], [64, 4, 5, 8], [64, 6, 1, 8], [64, 4, 4, 8],
        [64, 2, 11, 2], [66, 3, 11, 2], [68, 2, 11, 2], [70, 1, 11, 2],
        [65, 0, 9], [67, 1, 9], [69, 0, 9], [71, 2, 9],
        // Bar 10 (Cmaj7#11)
        [72, 10, 3, 4], [76, 10, 3, 4],
        [72, 5, 5, 8], [72, 2, 7, 8], [72, 9, 1, 8],
        [72, 4, 11, 2], [74, 3, 11, 2], [76, 1, 11, 2], [78, 0, 11, 2],
        [73, 1, 9], [75, 0, 9], [77, 0, 9], [79, 1, 9],
        // Bar 11 (Gmaj7 -> descending F# bass)
        [80, 7, 3, 4], [84, 8, 3, 4],
        [80, 6, 5, 4], [84, 6, 6, 4], [80, 1, 7, 8], [80, 9, 1, 8],
        [80, 2, 11, 2], [82, 3, 11, 2], [84, 2, 11, 2], [86, 0, 11, 2],
        [81, 0, 9], [83, 2, 9], [85, 0, 9], [87, 2, 9],
        // Bar 12 (Bm -> dominant crescendo into Finale)
        [88, 6, 3, 2], [90, 6, 3, 2], [92, 7, 3, 2], [94, 6, 3, 2],
        [88, 3, 5, 4], [92, 2, 7, 4], [88, 8, 1, 8], [88, 5, 4, 4], [92, 4, 4, 4],
        [88, 1, 11, 2], [90, 0, 11, 2], [92, 1, 11, 2], [94, 0, 11, 2],
        [89, 2, 9], [91, 1, 9], [93, 0, 9], [95, 1, 9],

        // --- Movement IV: Grand Finale & Starlight Coda (Bars 13-16) ---
        // Bar 13 (Full Tutti Cmaj7): entire orchestra doubles the soaring main theme across independent layers
        [96, 10, 3, 2], [98, 10, 3, 2], [100, 5, 3, 2], [102, 10, 3, 2],
        [96, 7, 4, 8], [96, 4, 4, 8], [96, 9, 1, 8], [96, 6, 5, 8], [96, 4, 5, 8],
        [97, 4, 10], [99, 5, 10], [101, 4, 10], [103, 5, 10],
        [96, 4, 11, 2], [98, 2, 11, 2], [100, 1, 11, 4],
        [96, 2, 2, 2], [100, 1, 2, 4], [100, 0, 2, 4],
        [97, 1, 9], [99, 0, 9],
        // Bar 14 (Full Tutti Em -> Gmaj7)
        [104, 9, 3, 4], [108, 7, 3, 4],
        [104, 6, 4, 4], [108, 8, 4, 4], [104, 7, 1, 4], [108, 6, 1, 4],
        [104, 4, 7, 4], [108, 2, 5, 4],
        [105, 5, 10], [107, 5, 10], [109, 4, 10], [111, 4, 10],
        [104, 0, 11, 2], [106, 1, 11, 2], [108, 3, 11, 2], [110, 1, 11, 2],
        [104, 2, 2, 2], [106, 2, 2, 2], [108, 1, 2, 2], [110, 0, 2, 2],
        [105, 1, 9], [107, 0, 9], [109, 0, 9], [111, 3, 9],
        // Bar 15 (Starlight Coda): grand resolution home to Cmaj7
        [112, 10, 3, 8], [112, 7, 4, 8], [112, 4, 4, 8], [112, 9, 1, 8], [112, 5, 5, 8],
        [113, 4, 10], [115, 6, 10], [117, 4, 10],
        [112, 0, 11, 2], [114, 1, 11, 2], [116, 2, 11, 4],
        [116, 0, 2, 4],
        // Bar 16 (Peaceful Breath): shimmering held chord fades gently back to Bar 1
        [120, 10, 3, 6], [120, 7, 4, 6], [120, 4, 4, 6], [120, 6, 6, 6], [120, 4, 11, 6],
        [122, 2, 2, 4], [124, 0, 2, 2],
      ]);
      return {
        name: '10. Grand Opus: Starlight Overture',
        lesson: 'Multi-track orchestrated opus — 8 independent instrument layers with unison doubling, concert-hall stage depth, and 4 movements.',
        scale: 'starlight',
        view: 'aurora',
        openOrchestra: true,
        bpm: 112,
        sustain: 66,
        space: 62,
        grid: composeGrid(opusLayers, 16 * barSize),
        layers: opusLayers,
        drums: makeMask(16, {
          kick: [
            16, 20, 24, 28,
            32, 36, 40, 44, 48, 52, 56, 60,
            64, 67, 68, 72, 75, 76, 80, 83, 84, 88, 90, 92, 94,
            96, 99, 100, 103, 104, 107, 108, 110,
            112,
          ],
          snare: [
            34, 38, 42, 46, 50, 54, 58, 62,
            66, 70, 74, 78, 82, 86, 88, 90, 92, 93, 94, 95,
            98, 102, 106, 110,
          ],
          clap: [70, 78, 86, 92, 94, 95, 98, 102, 106, 110],
          hat: [...range(32, 62, 2), ...range(64, 111)],
        }, drumBits),
        fx: makeMask(16, { djfx: [95] }, fxBits),
        tracks: cleanTracks({
          3: { volume: 114, pan: 0, space: 42 },
          11: { volume: 108, pan: -12, space: 68 },
          4: { volume: 88, pan: -38, space: 96 },
          10: { volume: 82, pan: -54, space: 62 },
          1: { volume: 86, pan: 42, space: 74 },
          2: { volume: 78, pan: 56, space: 94 },
          5: { volume: 96, pan: 18, space: 100 },
          9: { volume: 58, pan: 32, space: 52 },
          drums: { volume: 104, pan: 0, space: 30 },
        }),
      };
    })(),
  ];

  // The audio clock owns the playhead. Edits affect upcoming steps without restarting the loop.
  function transport(play, sync) {
    let next = 0, step = 0, interval = 0, length = 0, cue = null;
    return {
      cue(step) { cue = step; },
      stop() {
        if (interval) sync(null);
        interval = 0;
      },
      tick(loop, now) {
        // Start on the first sound across all tracks. Leading rests still play on each wrap.
        const steps = loop.grid.length / rows;
        if (!interval || cue !== null) {
          next = now + 0.045;
          let noteStep = Infinity;
          const layerList = loop.layers ? Object.values(loop.layers) : [];
          if (layerList.length) {
            for (const l of layerList) {
              const idx = l.search(/[1-9ab]/i);
              if (idx >= 0) noteStep = Math.min(noteStep, Math.floor(idx / rows));
            }
          } else {
            const noteIdx = loop.grid.search(/[1-9ab]/i);
            if (noteIdx >= 0) noteStep = Math.floor(noteIdx / rows);
          }
          const drumStep = (loop.drums || '').search(/[1-9a-f]/i);
          const firstSound = Math.min(noteStep, drumStep >= 0 ? drumStep : Infinity);
          step = cue ?? (Number.isFinite(firstSound) ? firstSound : 0);
          interval = 0;
          cue = null;
        }
        if (step >= steps) step = 0;
        const duration = 30 / loop.bpm;
        let resync = duration !== interval || steps !== length;
        length = steps;
        interval = duration;
        // Skip elapsed steps after sleep or a long renderer stall.
        if (next < now) {
          const missed = Math.ceil((now - next) / interval);
          next += missed * interval;
          step = (step + missed) % steps;
          resync = true;
        }
        if (resync) sync({ step, next, interval });
        const emptyCol = empty.slice(0, rows);
        const fxActive = hasFx(loop.fx);
        const activeLayerStrs = loop.layers ? instruments.map(id => loop.layers[id]).filter(Boolean) : null;
        while (next <= now + 0.12) {
          if (step % (2 * barSteps) === 0 && !resync) sync({ step, next, interval });
          resync = false;
          const base = step * rows;
          const column = loop.grid.slice(base, base + rows);
          const drumChar = loop.drums?.[step] || '0';
          const fxChar = loop.fx?.[step] || '0';
          const scratchChar = loop.scratch?.[step] || '0';
          let hasLayerStep = column !== emptyCol;
          if (!hasLayerStep && activeLayerStrs) {
            for (const l of activeLayerStrs) {
              if (l.slice(base, base + rows) !== emptyCol) { hasLayerStep = true; break; }
            }
          }
          if (hasLayerStep || drumChar !== '0' || fxActive || scratchChar !== '0') {
            play(column, next, interval, step, drumChar, fxChar, scratchChar);
          }
          step = (step + 1) % steps;
          next += interval;
        }
      },
    };
  }
  const SHARE_PREFIX = 'DRIFTLOOP1:';
  function rleEncode(str) {
    return str.replace(/([0-9a-f-])\1{3,}/gi, (m, ch) => ch + '*' + m.length + '.');
  }
  function rleDecode(str, maxLen) {
    if (typeof str !== 'string') return '';
    let out = '';
    const re = /([0-9a-f-])\*(\d+)\.|([0-9a-f-])/gi;
    let m;
    while ((m = re.exec(str))) {
      if (m[2]) {
        const count = parseInt(m[2], 10);
        if (!Number.isFinite(count) || count < 1 || out.length + count > maxLen) return '';
        out += m[1].repeat(count);
      } else {
        if (out.length + 1 > maxLen) return '';
        out += m[3];
      }
    }
    return out;
  }
  function b64uEncode(str) {
    if (typeof Buffer !== 'undefined') return Buffer.from(str, 'utf8').toString('base64url');
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64uDecode(str) {
    if (typeof Buffer !== 'undefined') return Buffer.from(str, 'base64url').toString('utf8');
    const pad = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - str.length % 4) % 4);
    const bin = atob(pad);
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  function encode(value) {
    const l = clean(value);
    const payload = {
      v: 1, b: l.bpm, s: l.scale, u: l.sustain, p: l.space, t: l.tune, m: l.smartMix ? 1 : 0,
      g: rleEncode(l.grid),
    };
    if (hasOverlaps(l)) {
      const encLayers = {};
      for (const id of activeChannels(l)) encLayers[id] = rleEncode(l.layers[id]);
      payload.l = encLayers;
    }
    if (hasDrums(l.drums)) payload.d = rleEncode(l.drums);
    if (hasFx(l.fx)) payload.f = rleEncode(l.fx);
    if (hasScratch(l.scratch)) payload.c = rleEncode(l.scratch);
    const tr = {};
    for (const id of allTracks) {
      const x = l.tracks[id];
      if (x.volume !== 100 || x.pan !== 0 || x.mute || x.solo || x.octave !== 0 || x.space !== 100) tr[id] = x;
    }
    if (Object.keys(tr).length) payload.k = tr;
    return SHARE_PREFIX + b64uEncode(JSON.stringify(payload));
  }
  function decode(input) {
    try {
      if (input && typeof input === 'object') {
        const raw = input.type === 'drift-loop' && input.loop ? input.loop : input;
        if (typeof raw.grid !== 'string' && !(raw.layers && typeof raw.layers === 'object')) return null;
        return clean(raw);
      }
      if (typeof input !== 'string') return null;
      const trimmed = input.trim();
      if (!trimmed) return null;
      const match = trimmed.match(/DRIFTLOOP1:([A-Za-z0-9_-]+)/);
      if (match) {
        const obj = JSON.parse(b64uDecode(match[1]));
        if (!obj || typeof obj.g !== 'string') return null;
        const grid = rleDecode(obj.g, maxBars * barSize);
        if (!grid || grid.length < barSize || grid.length % barSize !== 0) return null;
        const steps = grid.length / rows;
        let layers = null;
        if (obj.l && typeof obj.l === 'object') {
          layers = {};
          for (const id of instruments) {
            if (typeof obj.l[id] === 'string') {
              const dec = rleDecode(obj.l[id], grid.length);
              if (dec && dec.length === grid.length) layers[id] = dec;
            }
          }
        }
        return clean({
          grid: layers ? composeGrid(layers, grid.length) : grid,
          layers,
          drums: obj.d ? rleDecode(obj.d, steps) : '',
          fx: obj.f ? rleDecode(obj.f, steps) : '',
          scratch: obj.c ? rleDecode(obj.c, steps) : '',
          bpm: obj.b,
          scale: obj.s,
          sustain: obj.u,
          space: obj.p,
          tune: obj.t,
          smartMix: obj.m !== 0,
          tracks: obj.k,
        });
      }
      if (trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        return decode(parsed);
      }
    } catch {}
    return null;
  }
  function extractCode(text) {
    if (typeof text !== 'string') return null;
    const match = text.match(/DRIFTLOOP1:[A-Za-z0-9_-]+/);
    if (!match) return null;
    const loop = decode(match[0]);
    return loop ? { code: match[0], loop } : null;
  }
  function summarize(value) {
    const l = clean(value);
    const barCount = l.grid.length / barSize;
    const trackCount = activeChannels(l).length + (hasDrums(l.drums) ? 1 : 0);
    const parts = [barCount + (barCount === 1 ? ' bar' : ' bars'), l.bpm + ' BPM', (scales[l.scale] || scales.sunny).name];
    if (trackCount >= 2) parts.push(trackCount + ' tracks');
    if (hasDrums(l.drums) || hasFx(l.fx)) parts.push('404');
    return parts.join(' · ');
  }

  return { barSteps, barSize, maxBars, minBpm, maxBpm, slowBpm, smoothSustain, drumPads, drumBits, fxNames, fxBits,
    scratchKinds, scratchLabels, scratchId, scratchKind, setStepChar,
    scales, scaleList, scalePitches, pitches, rows, empty, emptyDrums, emptyFx, emptyScratch, cleanMask, drumHits, fxFlags, setBit, toggleBit,
    voices, colors, holdChar, isHold, voiceChar, voiceId, sanitizeGrid, sanitizeLayer, noteHead, noteVoiceAt, noteSpan,
    splitGrid, composeGrid, cleanLayers, getLayer, setLayer, activeChannels, layerNoteCount, hasOverlaps, layersEqual, cellVoices,
    makeLayers, barSummary, clearTrackBar, copyTrackBar, duplicateTrack, ensembles, analyzeBars, generatePart, orchestrate,
    hasDrums, hasFx, hasScratch, hasNotes, encode, decode, extractCode, summarize,
    instruments, allTracks, channel, channelName, cleanTracks, trackGains, easyRow, easyCell, fitsEasy, tunedPitch, soundingPitch, inspect, mixNotes, mixStep, clean, sparkStyles, spark, remix, demos, transport };
})();
if (typeof module !== 'undefined') module.exports = MusicLoop;
