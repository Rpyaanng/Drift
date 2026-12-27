/* Drift — the Pulse scene (docs/plans/pulse.md). Theatrical neon Beat-Sweep puzzle & 4–16 player battle royale.
   Features:
   - Calm-black -> system-colored atmospheric 3D stage (Tetris Effect-inspired subtle scrolling grid, floating glowing orbs & peripheral 3D shapes that awaken smoothly with intensity, beat, and game speed)
   - Vivid neon-glass blocks (4 high-contrast polarities, shimmering Prism Wild, pulsing 3x3 Nova Core, cracked Static Crystals)
   - Dedicated Main Menu (Solo Endless Journey with 0 bots, Solo vs Bots Practice, and Hub Multiplayer Battle Royale 2–16)
   - Transparent laser attack beams flying from attacker -> defender + live combat feed + Hold slot (C)
   - Multi-layer procedural C-minor/Dorian Web Audio electronic soundtrack locked to the Beat Sweep clock */
(() => {
  const { el, fmt, btn, typing, mix, hexA } = window.driftKit;
  const COLS = 12, ROWS = 14;
  const CELL_A = 1, CELL_B = 2, CELL_C = 3, CELL_D = 4, CELL_STATIC = 5, CELL_WILD = 6, CELL_NOVA = 7;
  const POLARITIES = [CELL_A, CELL_B, CELL_C, CELL_D];
  const KICKS = [[0, 0], [-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1], [0, -1], [-2, 0], [2, 0]];
  const LOCK_DELAY_MS = 520, MAX_LOCK_RESETS = 10, DAS_MS = 135, ARR_MS = 42;
  const TARGETS = [['ring', '1 Ring'], ['crown', '2 Crown'], ['echo', '3 Echo'], ['nova', '4 Nova']];

  // Phase visual worlds (4 high-contrast neon block polarities per world)
  const WORLDS = [
    { c1: '#18f5ff', c2: '#ff3df0', c3: '#3dff78', c4: '#ff8a24', name: 'NEON ABYSS' },
    { c1: '#28ffbe', c2: '#a864ff', c3: '#ff4f7a', c4: '#ffaa2b', name: 'PRISM AURORA' },
    { c1: '#2cf0ff', c2: '#ff3878', c3: '#7aff3c', c4: '#ff9624', name: 'SOLAR FLARE' },
    { c1: '#42f5ff', c2: '#ff4df0', c3: '#68ff4d', c4: '#ff6e2e', name: 'HYPERNOVA' },
  ];

  // Exact mirror of pulse.js deterministic piece generator & 3-bit board unpacker
  function hash32(seed, idx) {
    let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(idx + 1, 0xc2b2ae35)) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0;
    h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }
  const SHAPES = [
    { kind: 'duo',     pts: [[0, 0], [1, 0]] },
    { kind: 'bar3',    pts: [[0, 0], [1, 0], [2, 0]] },
    { kind: 'corner3', pts: [[0, 0], [0, 1], [1, 1]] },
    { kind: 'quad',    pts: [[0, 0], [1, 0], [0, 1], [1, 1]] },
    { kind: 'plus5',   pts: [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] },
    { kind: 'u5',      pts: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]] },
  ];
  function pieceAt(seed, idx, bonusSpecial = '') {
    const h1 = hash32(seed, idx * 3), h2 = hash32(seed, idx * 3 + 1), h3 = hash32(seed, idx * 3 + 2);
    const roll = h1 % 100;
    const sIdx = roll < 18 ? 0 : roll < 38 ? 1 : roll < 60 ? 2 : roll < 80 ? 3 : roll < 90 ? 4 : 5;
    const shape = SHAPES[sIdx];
    const iA = h2 & 3;
    const iB = (iA + 1 + ((h2 >>> 2) % 3)) % 4;
    const rem = POLARITIES.filter((_, i) => i !== iA && i !== iB);
    const cA = POLARITIES[iA];
    const cB = POLARITIES[iB];
    const cC = rem[(h2 >>> 4) & 1];
    const n = shape.pts.length, pat = (h2 >>> 5) % 100;
    let colors;
    if (n === 2) colors = pat < 38 ? [cA, cA] : [cA, cB];
    else if (n === 3) colors = pat < 18 ? [cA, cA, cA] : pat < 58 ? [cA, cA, cB] : pat < 84 ? [cA, cB, cB] : [cA, cB, cC];
    else if (n === 4) colors = pat < 8 ? [cA, cA, cA, cA] : pat < 40 ? [cA, cA, cB, cB] : pat < 70 ? [cA, cB, cA, cB] : pat < 88 ? [cA, cA, cB, cC] : [cA, cB, cB, cA];
    else colors = pat < 36 ? [cA, cB, cA, cB, cA] : pat < 68 ? [cA, cA, cB, cB, cA] : [cA, cB, cC, cB, cA];
    let special = '';
    if (bonusSpecial === 'wild' || bonusSpecial === 'nova') {
      const slot = n === 5 ? 2 : (h3 >>> 8) % n;
      colors[slot] = bonusSpecial === 'wild' ? CELL_WILD : CELL_NOVA;
      special = bonusSpecial;
    } else if (idx >= 7 && idx % 14 === 7) {
      const isWild = (h3 % 100) < 55;
      const slot = n === 5 ? 2 : (h3 >>> 8) % n;
      colors[slot] = isWild ? CELL_WILD : CELL_NOVA;
      special = isWild ? 'wild' : 'nova';
    }
    return { kind: shape.kind, special, cells: shape.pts.map(([x, y], i) => ({ x, y, c: colors[i] })) };
  }
  function rotatePiece(piece, rot) {
    const r = ((rot % 4) + 4) % 4;
    let pts = piece.cells.map((p) => {
      let x = p.x, y = p.y;
      for (let k = 0; k < r; k++) { const nx = -y; y = x; x = nx; }
      return { x, y, c: p.c };
    });
    let minX = 99, minY = 99, maxX = -99, maxY = -99;
    for (const p of pts) { if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y; }
    pts = pts.map((p) => {
      const x = p.x - minX, y = p.y - minY;
      if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      return { x, y, c: p.c };
    });
    return { kind: piece.kind, special: piece.special || '', w: maxX + 1, h: maxY + 1, cells: pts };
  }
  function unpackBoard(b64) {
    const raw = atob(b64 || '');
    const out = new Uint8Array(COLS * ROWS);
    for (let i = 0; i < out.length; i++) {
      const bit = i * 3, bi = bit >> 3, sh = bit & 7;
      let val = ((raw.charCodeAt(bi) || 0) >> sh) & 7;
      if (sh > 5) val |= (((raw.charCodeAt(bi + 1) || 0) << (8 - sh)) & 7);
      out[i] = val & 7;
    }
    return out;
  }
  const matchesPol = (v, pol) => v === pol || v === CELL_WILD || v === CELL_NOVA;
  function contains2x2(cellSet) {
    for (const idx of cellSet) {
      const r = (idx / COLS) | 0, c = idx % COLS;
      if (r + 1 < ROWS && c + 1 < COLS && cellSet.has(idx + 1) && cellSet.has(idx + COLS) && cellSet.has(idx + COLS + 1)) return true;
    }
    return false;
  }
  function findPrimedSet(board) {
    const primed = new Uint8Array(COLS * ROWS);
    for (const pol of POLARITIES) {
      const seen = new Uint8Array(COLS * ROWS), q = [];
      for (let i = 0; i < board.length; i++) {
        if (seen[i] || !matchesPol(board[i], pol)) continue;
        seen[i] = 1; q.length = 0; q.push(i);
        const cells = [];
        let hasBase = false;
        while (q.length) {
          const cur = q.pop(); cells.push(cur);
          if (board[cur] === pol) hasBase = true;
          const r = (cur / COLS) | 0, c = cur % COLS;
          if (r > 0) { const n = cur - COLS; if (!seen[n] && matchesPol(board[n], pol)) { seen[n] = 1; q.push(n); } }
          if (r + 1 < ROWS) { const n = cur + COLS; if (!seen[n] && matchesPol(board[n], pol)) { seen[n] = 1; q.push(n); } }
          if (c > 0) { const n = cur - 1; if (!seen[n] && matchesPol(board[n], pol)) { seen[n] = 1; q.push(n); } }
          if (c + 1 < COLS) { const n = cur + 1; if (!seen[n] && matchesPol(board[n], pol)) { seen[n] = 1; q.push(n); } }
        }
        if (hasBase && cells.length >= 4) {
          const set = new Set(cells);
          if (cells.length >= 5 || contains2x2(set)) for (const idx of cells) primed[idx] = 1;
        }
      }
    }
    return primed;
  }
  // Rigid landing scan starting from current piece row `fromRow` (so tucked overhang pockets preview accurately!)
  function findRigidLandRowFrom(board, rp, col, fromRow) {
    if (col < 0 || col + rp.w > COLS) return null;
    const start = Math.max(-4, fromRow | 0);
    if (!fitsAt(board, rp, col, start)) return null;
    let landRow = start;
    for (let top = start + 1; top <= ROWS - rp.h; top++) {
      if (!fitsAt(board, rp, col, top)) break;
      landRow = top;
    }
    return landRow;
  }
  function fitsAt(board, rp, col, topRow) {
    if (col < 0 || col + rp.w > COLS || topRow < -4 || topRow + rp.h > ROWS) return false;
    for (const cell of rp.cells) {
      if (topRow + cell.y >= 0 && board[(topRow + cell.y) * COLS + (col + cell.x)] !== 0) return false;
    }
    return true;
  }
  function landingPreview(board, rp, col, fromRow = 0) {
    const landRow = findRigidLandRowFrom(board, rp, col, fromRow);
    if (landRow === null) return { landRow: null, spots: [] };
    return { landRow, spots: rp.cells.map((cell) => ({ r: landRow + cell.y, c: col + cell.x, color: cell.c })) };
  }

  // ---------- Multi-Layer Procedural Electronic Soundtrack (100% Web Audio, C minor / Dorian) ----------
  function createMusicEngine(holder, isDriver) {
    let ac = null, master = null, noiseBuf = null, enabled = true, lastStep = -1;
    // 4-bar progression: Cm9 -> AbMaj7 -> Bb6 -> Gm7
    const ROOTS = [65.41, 51.91, 58.27, 49.00];
    const CHORDS = [
      [261.63, 311.13, 392.00, 466.16, 587.33],
      [207.65, 261.63, 311.13, 392.00, 523.25],
      [233.08, 293.66, 349.23, 392.00, 587.33],
      [196.00, 233.08, 293.66, 349.23, 523.25],
    ];
    const ARP_PATTERN = [0, 2, 3, 4, 2, 3, 1, 4, 0, 3, 2, 4, 3, 1, 2, 0];

    function ctx() {
      if (!enabled || holder.inert || !isDriver()) return null;
      if (!ac && (window.AudioContext || window.webkitAudioContext)) {
        try {
          ac = new (window.AudioContext || window.webkitAudioContext)();
          master = ac.createGain();
          master.gain.value = 0.52;
          const comp = ac.createDynamicsCompressor();
          master.connect(comp).connect(ac.destination);
          noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
          const d = noiseBuf.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        } catch { return null; }
      }
      if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    }

    function kick(a, t, intensity) {
      const o = a.createOscillator(), g = a.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(145, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.24 * intensity, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g).connect(master); o.start(t); o.stop(t + 0.24);
    }
    function hat(a, t, open, lvl) {
      const s = a.createBufferSource(), hp = a.createBiquadFilter(), g = a.createGain();
      s.buffer = noiseBuf; hp.type = 'highpass'; hp.frequency.value = open ? 6500 : 8200;
      const dur = open ? 0.14 : 0.045;
      g.gain.setValueAtTime(lvl, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(hp).connect(g).connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
    }
    function snare(a, t, lvl) {
      const s = a.createBufferSource(), bp = a.createBiquadFilter(), g = a.createGain();
      s.buffer = noiseBuf; bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.9;
      g.gain.setValueAtTime(lvl, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      s.connect(bp).connect(g).connect(master); s.start(t, Math.random() * 0.5); s.stop(t + 0.15);
    }
    function bass(a, t, freq, cut, dur, lvl) {
      const o = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(freq, t);
      f.type = 'lowpass'; f.Q.value = 3.2;
      f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(160, t + dur);
      g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(lvl, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
    }
    function arp(a, t, freq, lvl, dur) {
      const o = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(freq, t);
      f.type = 'lowpass'; f.frequency.setValueAtTime(3400, t); f.frequency.exponentialRampToValueAtTime(900, t + dur);
      g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(lvl, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
    }
    function padChord(a, t, freqs, dur, lvl) {
      for (const f0 of freqs.slice(0, 4)) {
        const o = a.createOscillator(), lp = a.createBiquadFilter(), g = a.createGain();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, t); o.detune.value = (Math.random() - 0.5) * 14;
        lp.type = 'lowpass'; lp.frequency.setValueAtTime(1400, t); lp.frequency.exponentialRampToValueAtTime(520, t + dur);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(lvl, t + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(lp).connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
      }
    }

    return {
      step(stepNum, { phaseIdx, surge, primedCount, beatStreak }) {
        if (stepNum === lastStep) return false;
        lastStep = stepNum;
        const a = ctx(); if (!a) return false;
        const t = a.currentTime;
        const s = ((stepNum % 16) + 16) % 16;
        const bar = Math.floor(stepNum / 16) % 4;
        const root = ROOTS[bar], chord = CHORDS[bar];

        // Layer 1: Four-on-the-floor electronic kick + rolling octave bass
        if (s % 4 === 0) kick(a, t, surge ? 1.25 : 1.0);
        if (s % 2 === 0 || (phaseIdx >= 2 && s % 4 === 3)) {
          const oct = (s % 4 === 2) ? 2 : 1;
          bass(a, t, root * oct, 520 + phaseIdx * 240 + (surge ? 900 : 0) + Math.min(400, beatStreak * 60), 0.16, surge ? 0.14 : 0.11);
        }
        // Layer 2: Hi-hats & snare groove (intensifies with phase & streak)
        if (s % 4 === 2) hat(a, t, true, 0.055 + phaseIdx * 0.01);
        else if (s % 2 === 1 && (phaseIdx >= 1 || beatStreak >= 2 || surge)) hat(a, t, false, 0.032);
        if ((s === 4 || s === 12) && (phaseIdx >= 1 || surge)) snare(a, t, 0.075 + phaseIdx * 0.012);

        // Layer 3: Glowing 16th-note synth arpeggio (blooms when primed clusters exist, streak >= 2, Phase 1+, or Surge!)
        if (primedCount > 0 || phaseIdx >= 1 || beatStreak >= 2 || surge) {
          const n = chord[ARP_PATTERN[s] % chord.length] * (surge && s % 4 === 0 ? 2 : 1);
          arp(a, t, n, (surge ? 0.085 : 0.05) + Math.min(0.03, primedCount * 0.004), 0.18);
        }
        // Layer 4: Warm harmonic pad on bar downbeat
        if (s === 0) padChord(a, t, chord, surge ? 1.8 : 1.35, surge ? 0.045 : 0.022);
        return s % 4 === 0;
      },
      note(col, isBeatSync, isSurge) {
        const a = ctx(); if (!a) return;
        const t = a.currentTime;
        const scale = [261.63, 311.13, 349.23, 392.00, 466.16, 523.25, 622.25, 783.99];
        const f = scale[((col % scale.length) + scale.length) % scale.length];
        arp(a, t, f, isBeatSync ? 0.11 : 0.045, isBeatSync ? 0.28 : 0.1);
        if (isBeatSync) arp(a, t + 0.012, f * 1.5, 0.085, 0.34);
        if (isSurge) arp(a, t + 0.024, f * 2.0, 0.07, 0.38);
      },
      clearChime(count) {
        const a = ctx(); if (!a) return;
        const t = a.currentTime;
        const notes = [523.25, 622.25, 783.99, 932.33, 1046.5, 1244.5];
        const n = Math.min(notes.length, Math.max(2, Math.ceil(count / 2)));
        for (let i = 0; i < n; i++) arp(a, t + i * 0.035, notes[i], 0.09, 0.32);
      },
      koSound() {
        const a = ctx(); if (!a) return;
        const t = a.currentTime;
        // Dramatic descending power-down synth chord for YOU LOST
        [311.13, 261.63, 196.0, 130.81].forEach((f, i) => {
          const o = a.createOscillator(), flt = a.createBiquadFilter(), g = a.createGain();
          o.type = 'sawtooth';
          o.frequency.setValueAtTime(f, t + i * 0.07);
          o.frequency.exponentialRampToValueAtTime(Math.max(40, f * 0.65), t + i * 0.07 + 0.38);
          flt.type = 'lowpass';
          flt.frequency.setValueAtTime(1400, t + i * 0.07);
          flt.frequency.exponentialRampToValueAtTime(180, t + i * 0.07 + 0.42);
          g.gain.setValueAtTime(0.001, t + i * 0.07);
          g.gain.linearRampToValueAtTime(0.11, t + i * 0.07 + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.07 + 0.48);
          o.connect(flt).connect(g).connect(master);
          o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.5);
        });
      },
      get on() { return enabled; },
      toggle() { enabled = !enabled; if (!enabled && ac && ac.state === 'running') ac.suspend().catch(() => {}); return enabled; },
      reset() { lastStep = -1; if (ac && ac.state === 'running') ac.suspend().catch(() => {}); },
    };
  }

  window.driftPulse = (holder, send, opts = {}) => {
    holder.innerHTML = '';
    const lampEl = el('div', 'bjLamp');
    lampEl.style.opacity = '0';
    const bgCanvas = el('canvas', 'plBg');
    const fxCanvas = el('canvas', 'plFx');
    const stage = el('div', 'plStage');
    const wingL = el('div', 'plWing plWingLeft');
    const center = el('div', 'plCenter');
    const wingR = el('div', 'plWing plWingRight');
    const bar = el('div', 'bjBar');
    const noteEl = el('div', 'bjNote');
    const boardEl = el('div', 'bjBoard');

    // Theatrical Main Menu overlay
    const menuEl = el('div', 'plMenu');
    const menuCard = el('div', 'plMenuCard');
    const hero = el('div', 'plHero');
    hero.append(el('div', 'plHeroLogo', 'PULSE'), el('div', 'plHeroTag', 'SYNESTHETIC BEAT-SWEEP PUZZLE & BATTLE ROYALE'));
    const modesGrid = el('div', 'plModes');
    const mkMode = (cls, kicker, name, desc, badge, onClick) => {
      const b = el('button', 'plModeBtn ' + cls);
      b.type = 'button';
      b.append(el('span', 'plModeKicker', kicker), el('span', 'plModeName', name), el('span', 'plModeDesc', desc), el('span', 'plModeBadge', badge));
      b.onclick = onClick;
      return b;
    };
    const btnSolo = mkMode('solo', '1 PLAYER · NO BOTS', 'Solo Journey', 'Endless zen flow through evolving 3D worlds, dynamic music, and high scores.', 'NO ENEMIES · PURE FLOW', () => send({ op: 'move', m: { do: 'start', key: 'solo' } }));
    const btnBots = mkMode('bots', 'PRACTICE BR', 'Arena vs Bots', 'Battle AI rivals with Static attacks, counters, and Harmonic Surge.', '3 OR 7 BOTS', () => send({ op: 'move', m: { do: 'start', key: 'bots' } }));
    const btnMulti = mkMode('multi', '2–16 ROOM ARENA', 'Multiplayer BR', 'Cozy Battle Royale with friends in your Drift room. Last survivor wins!', '◆ WIN = +1 SCENE TOKEN', () => send({ op: 'move', m: { do: 'start', key: 'multi' } }));
    modesGrid.append(btnSolo, btnBots, btnMulti);

    const legend = el('div', 'plLegend');
    const mkLeg = (t, s) => { const d = el('div', 'plLegItem'); d.append(el('b', '', t), el('span', '', s)); return d; };
    legend.append(
      mkLeg('MOVE & DROP', '←/→ move · ↑ or Z rotate · ↓ soft drop · Space hard drop · C hold.'),
      mkLeg('MAKE MATCHES', 'Connect same-color blocks in a 2×2 square or a group of 5+. The passing Pulse Wave clears them.'),
      mkLeg('STAY IN THE BOARD', 'Pieces enter from above. If a piece locks above the top edge, you lose. In battle, the last player standing wins.'),
      mkLeg('PLAY THE BEAT', 'Hard drop on the beat to build Surge and earn wild or Nova pieces with beat streaks.'),
      mkLeg('CHAINS & ATTACKS', 'Clears can cause cascades. Large clears and chains send Static to opponents; clear while warned to counter.'),
      mkLeg('USE SURGE', 'When your Surge meter is full, press Shift to activate it. In battle, use 1–4 to change your target.'),
    );
    const lobbyRow = el('div', 'plLobbyRow');
    const lobbyNames = el('span', 'plLobbyNames', 'Ready in arena...');
    const botToggle = el('button', 'plBotToggle', 'Bots: 3');
    botToggle.type = 'button';
    lobbyRow.append(lobbyNames, botToggle);
    menuCard.append(hero, modesGrid, el('div', 'plRulesTitle', 'HOW TO PLAY'), legend, lobbyRow);
    menuEl.append(menuCard);

    stage.append(wingL, center, wingR);
    holder.append(lampEl, bgCanvas, stage, menuEl, fxCanvas, bar, noteEl, boardEl);

    // Left wing: sign + combat feed + left rivals
    const sign = el('div', 'bjSign');
    const modeEl = el('div', 'bjMode'), limEl = el('div', 'bjLimits');
    const tokHint = el('div', 'bjTokHint', '◆ Scene token: win a multiplayer round');
    sign.append(modeEl, limEl, tokHint);
    const feedEl = el('div', 'plFeed');
    const rivalsL = el('div', 'plRivals');
    const rivalsR = el('div', 'plRivals');
    wingL.append(sign, feedEl, rivalsL);
    wingR.append(rivalsR);

    // Center HUD + Core playfield + Targeting
    const hudTop = el('div', 'plHudTop');
    const titleEl = el('div', 'plTitle');
    titleEl.innerHTML = window.driftMark || '';
    titleEl.append(el('span', '', 'PULSE'));
    const phaseEl = el('div', 'plPhase');
    const phaseDot = el('span', 'plPhaseDot'), phaseTxt = el('span', '', 'NEON ABYSS · 104 BPM');
    phaseEl.append(phaseDot, phaseTxt);
    const aliveEl = el('div', 'plAlive', 'READY');
    hudTop.append(titleEl, phaseEl, aliveEl);

    const core = el('div', 'plCore');

    // Left rail: Hold slot + Incoming Static warning box
    const leftRail = el('div', 'plLeftRail');
    const holdBox = el('div', 'plBox');
    holdBox.append(el('div', 'plLabel', 'HOLD [C]'));
    const holdCanvas = el('canvas', 'plHoldCanvas');
    holdBox.append(holdCanvas);
    const warnBox = el('div', 'plWarnBox');
    warnBox.append(el('div', 'plLabel', 'INCOMING'));
    const warnTrack = el('div', 'plWarnTrack'), warnFill = el('div', 'plWarnFill');
    warnTrack.append(warnFill);
    const warnTxt = el('div', 'plWarnTxt', 'Clear');
    warnBox.append(warnTrack, warnTxt);
    leftRail.append(holdBox, warnBox);

    const wellWrap = el('div', 'plWellWrap');
    const well = el('div', 'plWell');
    const canvas = el('canvas', 'plCanvas');
    const shoutEl = el('div', 'plShout'), shoutT = el('div', 'plShoutT'), shoutS = el('div', 'plShoutS');
    shoutEl.append(shoutT, shoutS);
    const overlay = el('div', 'plOverlay');
    const ovTitle = el('div', 'plOvTitle'), ovSub = el('div', 'plOvSub'), ovCount = el('div', 'plCount');
    const tokBanner = el('div', 'plTokBanner', '◆ SCENE TOKEN EARNED ◆');
    const rosterEl = el('div', 'plRoster');
    overlay.append(ovTitle, ovCount, tokBanner, ovSub, rosterEl);

    // Dramatic in-well "YOU LOST" overlay (slams in on elimination, transitions smoothly to spectating!)
    const lostEl = el('div', 'plLost');
    const lostFlash = el('div', 'plLostFlash');
    const lostTitle = el('div', 'plLostTitle', 'YOU LOST');
    const lostRank = el('div', 'plLostRank', '#—');
    const lostReason = el('div', 'plLostReason', '');
    const lostStats = el('div', 'plLostStats', '');
    const lostBtn = el('button', 'plLostBtn', '👁 Spectate Match');
    lostBtn.type = 'button';
    const lostHint = el('div', 'plLostHint', '');
    lostEl.append(lostFlash, lostTitle, lostRank, lostReason, lostStats, lostBtn, lostHint);

    well.append(canvas, shoutEl, overlay, lostEl);
    wellWrap.append(well);

    const rightRail = el('div', 'plRightRail');
    const nextBox = el('div', 'plBox');
    nextBox.append(el('div', 'plLabel', 'NEXT'));
    const nextCanvas = el('canvas', 'plNextCanvas');
    nextBox.append(nextCanvas);

    const surgeBox = el('div', 'plBox');
    surgeBox.append(el('div', 'plLabel', 'SURGE'));
    const surgeBar = el('div', 'plSurgeBar'), surgeFill = el('div', 'plSurgeFill');
    surgeBar.append(surgeFill);
    const surgeTxt = el('div', 'plSurgeTxt', '0%');
    surgeBox.append(surgeBar, surgeTxt);

    const statBox = el('div', 'plBox');
    const stScore = el('b', '', '0'), stSpeed = el('b', '', '1.0x'), stBeat = el('b', 'plBeatVal', '—'), stChain = el('b', '', '—'), stKos = el('b', '', '0');
    const mkStat = (lbl, b) => { const d = el('div', 'plStat'); d.append(el('span', '', lbl), b); return d; };
    statBox.append(el('div', 'plLabel', 'STATS'), mkStat('Score', stScore), mkStat('Speed', stSpeed), mkStat('Beat', stBeat), mkStat('Chain', stChain), mkStat('KOs', stKos));

    const keyBox = el('div', 'plBox');
    keyBox.append(el('div', 'plLabel', 'KEYS'), el('div', 'plKeys', '←→ Move · ↑/Z Rotate\nSpace Drop · C Hold\nShift Surge · 1–4 Aim'));
    rightRail.append(nextBox, surgeBox, statBox, keyBox);

    core.append(leftRail, wellWrap, rightRail);

    const tgtBar = el('div', 'plTargets');
    const tgtBtns = new Map();
    for (const [k, label] of TARGETS) {
      const b = el('button', 'plTgtBtn', label);
      b.type = 'button';
      b.onclick = () => send({ op: 'move', m: { do: 'target', key: k } });
      tgtBar.append(b);
      tgtBtns.set(k, b);
    }
    const specBar = el('div', 'plSpecBar');
    const specPrev = el('button', 'plSpecBtn', '◀ Prev');
    specPrev.type = 'button';
    const specInfo = el('div', 'plSpecInfo');
    const specDot = el('span', 'plSpecDot'), specName = el('span', '', 'SPECTATING');
    specInfo.append(specDot, specName);
    const specNext = el('button', 'plSpecBtn', 'Next ▶');
    specNext.type = 'button';
    const specRank = el('span', 'plSpecRank', '');
    specBar.append(specPrev, specInfo, specNext, specRank);
    center.append(hudTop, core, tgtBar, specBar);

    // State
    let v = null, mode = '', off = 0, noteTimer = 0, shoutTimer = 0, myTokens = 0;
    let colorOf = () => '#9fe3c8', selfColor = '#22c08a';
    let look = { acc: '#22c08a', hi: '#b58cff', lamp: '#a8f0d2', dark: '#040816' };
    let driver = true, mirrored = false, lastPose = 0;
    const music = createMusicEngine(holder, () => driver);

    const local = {
      roundN: -1,
      activeIdx: -1,
      activeBonus: '',
      col: 5,
      rot: 0,
      y: 0,
      grounded: false,
      lockMs: 0,
      lockResets: 0,
      lastActionSpin: false,
      softDrop: false,
      moveDir: 0,         // -1 left, +1 right, 0 none (for smooth DAS/ARR)
      dasMs: 0,
      arrMs: 0,
      lockedIdx: -1,
      lastDropClientMs: 0,
      wasAlive: false,
      lastBoard: new Uint8Array(COLS * ROWS),
      prevEv: { s: 0, c: 0, a: 0, u: 0, k: 0, b: 0, x: 0, m: 0, p: 0 },
      seenAttackSeq: 0,
    };
    let spectateId = null;
    let lostState = null;     // { roundN, at, dismissed, rank, total, koByName, reason, score, kos, peakChain }

    // Calm-Black -> System-Color Tetris Effect Background FX pools (subtle, peripheral, never distracting)
    const bgOrbs = Array.from({ length: 34 }, (_, i) => {
      const side = (i % 2 === 0) ? -1 : 1;
      return {
        side,
        x: side * (0.26 + ((hash32(131, i) % 1000) / 1000) * 0.72),
        y: ((hash32(149, i) % 1000) / 1000) * 2 - 1,
        z: 0.35 + ((hash32(163, i) % 1000) / 1000) * 1.15,
        vy: -(0.045 + ((hash32(179, i) % 1000) / 1000) * 0.085),
        swayFreq: 0.45 + ((hash32(191, i) % 1000) / 1000) * 0.85,
        swayAmp: 0.02 + ((hash32(197, i) % 1000) / 1000) * 0.05,
        phase: ((hash32(211, i) % 1000) / 1000) * Math.PI * 2,
        r: 4 + ((hash32(223, i) % 1000) / 1000) * 15,
        tone: i % 3,          // 0 = sysBase, 1 = sysHi, 2 = sysSoft
        minInt: (i / 34) * 0.65,   // progressively more orbs awaken as intensity rises!
      };
    });
    const gridBolts = [];     // gentle luminous pulses gliding along perspective floor grid lanes
    const bgShapes = [];      // serene floating 3D wireframe shapes & halo rings in the peripheral depth
    const beatWaves = [];     // soft translucent horizon ripples gliding across the floor on the beat
    const shockwaves = [];    // [{ r, maxR, life, color, lw }]
    const sparks = [];        // board detonation shards
    const trails = [];        // hard-drop laser beams
    const floaters = [];      // [{ gx, gy, text, color, life }]
    const laserArcs = [];     // [{ x0, y0, x1, y1, color, label, life }]
    let energyPulse = 0, kickBump = 0, boardKickY = 0, shakeMag = 0;
    let bgSpeed = 1, bgIntensity = 0, gridScroll = 0, lastBgBeat = -1, boltAccum = 0, shapeAccum = 0;

    function spawnGridBolt(speed, intensity) {
      // Favor outer & mid lanes so trails frame the playfield calmly
      const rawLane = (Math.floor(Math.random() * 15) - 7);
      const lane = rawLane === 0 ? (Math.random() < 0.5 ? -2 : 2) : rawLane;
      const baseV = (0.28 + Math.random() * 0.34) * (0.75 + speed * 0.25);
      gridBolts.push({
        lane,
        z: 0.02 + Math.random() * 0.06,
        vz: baseV,
        len: 0.1 + Math.random() * 0.14,
        tone: Math.floor(Math.random() * 3),
        width: 1.2 + Math.random() * 1.4,
        alpha: 0.25 + intensity * 0.4,
      });
      if (gridBolts.length > 26) gridBolts.shift();
    }

    function spawnBgShape(speed, intensity) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const kinds = ['oct', 'cube', 'tri', 'ring'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      const spd = 0.55 + speed * 0.22;
      bgShapes.push({
        kind,
        side,
        x: side * (0.44 + Math.random() * 0.54),
        y: (Math.random() - 0.5) * 0.92,
        z: 1.55 + Math.random() * 0.4,
        vx: side * (0.015 + Math.random() * 0.035) * spd,
        vy: -(0.02 + Math.random() * 0.05) * spd,
        vz: -(0.14 + Math.random() * 0.16) * spd,
        rx: Math.random() * 6.28,
        ry: Math.random() * 6.28,
        rz: Math.random() * 6.28,
        vrx: (Math.random() - 0.5) * 0.75 * spd,
        vry: (Math.random() - 0.5) * 0.75 * spd,
        vrz: (Math.random() - 0.5) * 0.55 * spd,
        size: 0.048 + Math.random() * 0.052,
        tone: Math.floor(Math.random() * 3),
        life: 1,
        decay: 0.085,
        peakAlpha: 0.18 + intensity * 0.24,
      });
      if (bgShapes.length > 18) bgShapes.shift();
    }

    const tNow = () => Date.now() + off;
    const mySeat = () => (v && v.you >= 0 ? v.seats[v.you] : null);
    const myPlayer = () => {
      if (!v || !v.round || v.you < 0) return null;
      const s = v.seats[v.you];
      return s ? v.round.players.find((p) => p.id === s.id) || null : null;
    };
    const worldNow = () => WORLDS[(v && v.round ? v.round.phaseIdx : 0) % WORLDS.length];

    function blockPalette(tSec) {
      const w = worldNow();
      const prismHue = `hsl(${Math.floor((tSec * 160) % 360)} 100% 68%)`;
      return [null, w.c1, w.c2, w.c3, w.c4, '#4c556e', prismHue, '#ffe55c'];
    }

    function shout(title, sub) {
      shoutT.textContent = title;
      shoutS.textContent = sub || '';
      shoutEl.classList.remove('on');
      void shoutEl.offsetWidth;
      shoutEl.classList.add('on');
      clearTimeout(shoutTimer);
      shoutTimer = setTimeout(() => shoutEl.classList.remove('on'), 1050);
    }

    function spawnShockwave(color, maxR = 0.68, lw = 4) {
      shockwaves.push({ r: 0.04, maxR, life: 1, color, lw });
      if (shockwaves.length > 14) shockwaves.shift();
    }

    function spawnSparks(gx, gy, color, count) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 55 + Math.random() * 190;
        sparks.push({ x: gx, y: gy, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 50, life: 1, color, sz: 2.4 + Math.random() * 3.8, rot: Math.random() * 6 });
      }
      if (sparks.length > 340) sparks.splice(0, sparks.length - 340);
    }

    function addFloater(gx, gy, text, color) {
      floaters.push({ gx, gy, text, color, life: 1 });
      if (floaters.length > 14) floaters.shift();
    }

    // Spectating & Active-Attacker helpers
    function aliveList() {
      if (!v || !v.round) return [];
      const mp = myPlayer();
      const myId = mp ? mp.id : null;
      return v.round.players.filter((p) => p.alive && p.id !== myId);
    }
    function canSpectateNow() {
      if (!v || v.phase !== 'playing' || !v.round || v.round.mode === 'solo') return false;
      const mp = myPlayer();
      if (mp && mp.alive) return false;
      return aliveList().length > 0;
    }
    function isLostBannerUp() {
      return !!(lostState && v && v.phase === 'playing' && v.round && lostState.roundN === v.round.n && !lostState.dismissed);
    }
    function isSpectating() {
      return canSpectateNow() && !isLostBannerUp();
    }
    function viewedPlayer() {
      if (!v || !v.round) return null;
      const mp = myPlayer();
      if (mp && (mp.alive || isLostBannerUp() || v.phase !== 'playing')) return mp;
      const alive = aliveList();
      if (!alive.length) return mp || v.round.players[0] || null;
      let chosen = alive.find((p) => p.id === spectateId);
      if (!chosen) {
        chosen = alive.reduce((best, p) => (p.score > best.score ? p : best), alive[0]);
        spectateId = chosen.id;
      }
      return chosen;
    }
    function enterSpectate(targetId) {
      if (lostState) lostState.dismissed = true;
      if (targetId) spectateId = targetId;
      else {
        const alive = aliveList();
        if (alive.length && !alive.some((p) => p.id === spectateId)) {
          spectateId = alive.reduce((best, p) => (p.score > best.score ? p : best), alive[0]).id;
        }
      }
      renderMenuAndOverlay();
      renderHud();
      renderRivals();
      renderControls();
    }
    function cycleSpectate(dir) {
      const alive = aliveList();
      if (alive.length < 1) return;
      if (lostState && !lostState.dismissed) lostState.dismissed = true;
      const curIdx = alive.findIndex((p) => p.id === spectateId);
      const nextIdx = curIdx < 0 ? 0 : (curIdx + dir + alive.length) % alive.length;
      spectateId = alive[nextIdx].id;
      renderMenuAndOverlay();
      renderHud();
      renderRivals();
      renderControls();
    }
    lostBtn.onclick = () => enterSpectate();
    specPrev.onclick = () => cycleSpectate(-1);
    specNext.onclick = () => cycleSpectate(1);

    // Map<attackerId, { amt, reason }> for rivals actively attacking `target` right now!
    function activeAttackersFor(target) {
      const map = new Map();
      if (!v || !v.round || v.round.mode === 'solo' || !target || !target.alive) return map;
      if (target.pendingAtk > 0 && target.pendingFrom && target.pendingFrom !== target.id) {
        map.set(target.pendingFrom, { amt: target.pendingAtk, reason: target.pendingReason || 'STATIC' });
      }
      for (const a of (v.round.attacks || [])) {
        if (a.kind !== 'attack' || a.to !== target.id || a.from === target.id) continue;
        if (a.ageMs < 3200) {
          const prev = map.get(a.from);
          map.set(a.from, { amt: Math.max(prev ? prev.amt : 0, a.amt || 0), reason: a.reason || (prev && prev.reason) || 'ATTACK' });
        }
      }
      return map;
    }
    function aimingAtSet(target) {
      const set = new Set();
      if (!v || !v.round || v.round.mode === 'solo' || !target || !target.alive) return set;
      for (const p of v.round.players) {
        if (p.alive && p.id !== target.id && Array.isArray(p.targeting) && p.targeting.includes(target.id)) set.add(p.id);
      }
      return set;
    }

    function shatterBoard(board) {
      const pal = blockPalette(performance.now() * 0.001);
      for (let i = 0; i < board.length; i++) {
        if (!board[i]) continue;
        const r = (i / COLS) | 0, c = i % COLS;
        spawnSparks(c + 0.5, r + 0.5, i % 3 === 0 ? '#ff2448' : (pal[board[i]] || '#ff4d6d'), 3);
      }
    }

    // Center point of any player's board on screen (for DANGER red attack lines & laser arcs!)
    const rivalCards = new Map();
    function rectCenterFor(playerId, preferWell = true) {
      const viewed = viewedPlayer();
      const rootRect = holder.getBoundingClientRect();
      if (preferWell && viewed && playerId === viewed.id) {
        const r = well.getBoundingClientRect();
        return { x: r.left + r.width / 2 - rootRect.left, y: r.top + r.height / 2 - rootRect.top, rect: r };
      }
      const entry = rivalCards.get(playerId);
      if (entry) {
        const r = entry.card.getBoundingClientRect();
        return { x: r.left + r.width / 2 - rootRect.left, y: r.top + r.height / 2 - rootRect.top, rect: r };
      }
      return null;
    }

    function spawnLaserArc(atk) {
      const p0 = rectCenterFor(atk.from, false) || rectCenterFor(atk.from, true);
      const p1 = rectCenterFor(atk.to, true);
      if (!p0 || !p1) return;
      const viewed = viewedPlayer();
      const fromMe = !!(viewed && atk.from === viewed.id);
      const toMe = !!(viewed && atk.to === viewed.id);
      const color = atk.kind === 'counter' ? '#ffe566' : atk.kind === 'shield' ? '#4df8ff' : toMe ? '#ff1e42' : fromMe ? '#4df8ff' : '#d66bff';
      const label = atk.kind === 'attack' ? (toMe ? `⚠ DANGER +${atk.amt}` : `+${atk.amt} ${atk.reason}`) : atk.kind === 'counter' ? `-${atk.amt} COUNTER` : atk.reason;
      laserArcs.push({ x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, color, label, life: 1, bold: fromMe || toMe });
      if (laserArcs.length > 16) laserArcs.shift();
    }

    function syncLocalState() {
      const mp = myPlayer();
      if (!v || !v.round) {
        local.activeIdx = -1;
        local.wasAlive = false;
        lostState = null;
        spectateId = null;
        return;
      }
      if (local.roundN !== v.round.n) {
        local.seenAttackSeq = 0;
        local.wasAlive = !!(mp && mp.alive);
        lostState = null;
        spectateId = null;
      }
      // Trigger dramatic "YOU LOST" animation the instant our player is knocked out!
      if (mp && !mp.alive && local.wasAlive) {
        local.wasAlive = false;
        const killer = mp.koBy ? v.round.players.find((p) => p.id === mp.koBy) : null;
        lostState = {
          roundN: v.round.n,
          at: performance.now(),
          dismissed: false,
          rank: mp.rank || Math.max(2, (v.round.alive || 1) + 1),
          total: v.round.total || v.round.players.length,
          koByName: killer ? killer.name : '',
          reason: mp.koReason || 'top',
          score: mp.score,
          kos: mp.kos,
          peakChain: mp.peakChain,
        };
        shatterBoard(local.lastBoard);
        music.koSound();
        shakeMag = Math.max(shakeMag, 14);
        energyPulse = 1;
        spawnShockwave('#ff1e42', 0.95, 9);
      }
      if (!v || v.phase !== 'playing' || !mp || !mp.alive) {
        local.activeIdx = -1;
        // Still spawn laser arcs for spectated matches!
        if (v && v.phase === 'playing') {
          for (const a of (v.round.attacks || [])) {
            if (a.seq > local.seenAttackSeq) {
              local.seenAttackSeq = a.seq;
              if (a.kind === 'attack' || a.kind === 'shield') spawnLaserArc(a);
            }
          }
        }
        return;
      }
      local.wasAlive = true;
      const nextBoard = unpackBoard(mp.board);
      const w = worldNow();
      const tSec = performance.now() * 0.001;
      const pal = blockPalette(tSec);

      if (local.roundN === v.round.n) {
        // Detect cleared tiles & burst neon glass shards + chime!
        if (mp.ev.s > local.prevEv.s) {
          let sumX = 0, sumY = 0, cnt = 0;
          for (let i = 0; i < nextBoard.length; i++) {
            if (local.lastBoard[i] !== 0 && nextBoard[i] === 0) {
              const r = (i / COLS) | 0, c = i % COLS;
              sumX += c + 0.5; sumY += r + 0.5; cnt++;
              spawnSparks(c + 0.5, r + 0.5, pal[local.lastBoard[i]] || '#fff', 7);
            }
          }
          if (cnt > 0) {
            music.clearChime(cnt);
            energyPulse = Math.min(1, energyPulse + 0.72);
            spawnShockwave(cnt >= 7 ? '#ffe566' : w.c1, 0.55 + Math.min(0.4, cnt * 0.04), 4.5);
            addFloater(sumX / cnt, sumY / cnt, `+${cnt * 30}`, cnt >= 6 ? '#ffe566' : '#ffffff');
            if (cnt >= 7) shakeMag = Math.max(shakeMag, 6);
          }
          if (mp.ev.c > local.prevEv.c) {
            shout(`CHAIN x${mp.peakChain + 1}!`, 'RESONANCE CASCADE');
            spawnShockwave('#ff5df2', 0.85, 6);
            shakeMag = Math.max(shakeMag, 8);
          }
        }
        if (mp.ev.b > local.prevEv.b) {
          spawnShockwave('#ffe566', 0.45, 3);
          const earned = mp.beatStreak > 0 && mp.beatStreak % 3 === 0;
          addFloater(local.col + 1, Math.max(1.5, local.y), earned ? `★ BEAT x${mp.beatStreak} CATALYST!` : `♪ BEAT x${mp.beatStreak}`, '#ffe566');
          energyPulse = Math.min(1, energyPulse + 0.38);
        }
        if (mp.ev.m > local.prevEv.m) {
          shout('DISSONANCE', 'SPAMMING DRAINS SURGE · DROP ON BEAT');
          shakeMag = Math.max(shakeMag, 4);
        }
        if (mp.ev.p > (local.prevEv.p || 0)) {
          shout('✦ PHASE SPIN!', '+180 · +12% SURGE · BONUS ATK');
          spawnShockwave('#d66bff', 0.82, 5.5);
          spawnShockwave('#ffe566', 0.56, 3.5);
          energyPulse = Math.min(1, energyPulse + 0.65);
          shakeMag = Math.max(shakeMag, 6);
        }
        if (mp.ev.x > local.prevEv.x) {
          shout('COUNTERED!', 'STATIC DEFLECTED');
          spawnShockwave('#4df8ff', 0.75, 5);
        }
        if (mp.ev.u > local.prevEv.u) {
          energyPulse = 1;
          shakeMag = 9;
          shout('HARMONIC SURGE!', v.round.mode === 'solo' ? '2× SCORE OVERDRIVE' : 'SHIELD & BURST ACTIVE');
          spawnShockwave('#ffe566', 1.0, 8);
        }
        if (mp.ev.a > local.prevEv.a) {
          shakeMag = Math.max(shakeMag, 7);
          shout(`⚠ +${mp.pendingAtk} STATIC`, `${mp.pendingReason || 'ATTACK'} — CLEAR TO COUNTER!`);
        }
      }
      // Spawn visible laser arcs for new combat events
      for (const a of (v.round.attacks || [])) {
        if (a.seq > local.seenAttackSeq) {
          local.seenAttackSeq = a.seq;
          if (a.kind === 'attack' || a.kind === 'shield') spawnLaserArc(a);
          if (a.kind === 'attack' && mp && a.from === mp.id) {
            addFloater(COLS * 0.5, 2.5, `⚡ SENT +${a.amt} → ${a.toName}`, '#4df8ff');
          }
        }
      }

      local.lastBoard = nextBoard;
      local.prevEv = { ...mp.ev };

      if (local.roundN !== v.round.n || local.activeIdx !== mp.activeIdx || local.activeBonus !== (mp.activeBonus || '')) {
        if (local.roundN !== v.round.n) local.seenAttackSeq = 0;
        local.roundN = v.round.n;
        local.activeIdx = mp.activeIdx;
        local.activeBonus = mp.activeBonus || '';
        local.lockedIdx = -1;
        local.rot = 0;
        local.grounded = false;
        local.lockMs = 0;
        local.lockResets = 0;
        local.lastActionSpin = false;
        const pc = pieceAt(v.round.seed, mp.activeIdx, local.activeBonus);
        if (holder.inert && v.aim) local.rot = v.aim.rot;
        const rp = rotatePiece(pc, local.rot);
        local.col = holder.inert && v.aim ? v.aim.col : Math.floor((COLS - rp.w) / 2);
        local.y = -rp.h;
      }
    }

    function currentRotated() {
      if (!v || !v.round || local.activeIdx < 0) return null;
      return rotatePiece(pieceAt(v.round.seed, local.activeIdx, local.activeBonus), local.rot);
    }

    // Current continuous sweepX (0..12) for visual metronome & Beat Sync timing check
    function liveSweepX() {
      if (!v || !v.round) return 0;
      const dt = Math.max(0, tNow() - v.now);
      return (v.round.sweepX + (dt / v.round.sweepMs) * COLS) % COLS;
    }
    function isNearBeatNow() {
      if (!v || !v.round) return false;
      const sx = liveSweepX();
      const beatPos = (sx / COLS) * 8;
      const distMs = Math.abs(beatPos - Math.round(beatPos)) * (v.round.sweepMs / 8);
      return distMs <= 135;
    }

    // Reset lock-delay timer on slide/rotate while grounded (up to MAX_LOCK_RESETS)
    function touchLockReset() {
      const rp = currentRotated();
      if (!rp) return;
      const rNow = Math.max(-4, Math.floor(local.y));
      if (fitsAt(local.lastBoard, rp, local.col, rNow + 1)) {
        // Slid off an edge: resume falling!
        local.grounded = false;
        local.lockMs = 0;
      } else if (local.grounded && local.lockResets < MAX_LOCK_RESETS) {
        local.lockMs = 0;
        local.lockResets++;
      }
    }

    function sharePose(input = true) {
      if (!mirrored || holder.inert || !v?.round || local.activeIdx < 0) return;
      lastPose = performance.now();
      const { roundN, activeIdx, col, rot, y, softDrop, lastActionSpin, lockMs } = local;
      send({ op: 'pose', input, pose: { roundN, activeIdx, col, rot, y, softDrop, lastActionSpin, lockMs } });
    }
    function tryShift(dir) {
      const rp = currentRotated(); if (!rp) return false;
      const rNow = Math.max(-4, Math.floor(local.y));
      const nc = local.col + dir;
      if (nc >= 0 && nc + rp.w <= COLS && fitsAt(local.lastBoard, rp, nc, rNow)) {
        local.col = nc;
        local.lastActionSpin = false;
        touchLockReset();
        sharePose();
        music.note(local.col + (dir > 0 ? 1 : 0), false, false);
        return true;
      }
      return false;
    }

    function tryRotate(dRot) {
      if (!v || !v.round || local.activeIdx < 0) return false;
      const candRot = (local.rot + dRot + 4) % 4;
      const next = rotatePiece(pieceAt(v.round.seed, local.activeIdx, local.activeBonus), candRot);
      const rNow = Math.max(-4, Math.floor(local.y));
      for (const [dx, dy] of KICKS) {
        const nc = local.col + dx, nr = rNow + dy;
        if (fitsAt(local.lastBoard, next, nc, nr)) {
          local.rot = candRot;
          local.col = nc;
          if (dy !== 0) local.y = nr;
          local.lastActionSpin = true;
          touchLockReset();
          sharePose();
          music.note(4 + local.rot, false, false);
          return true;
        }
      }
      return false;
    }

    function commitDrop(hard) {
      if (holder.inert || (!hard && !driver)) return;
      const mp = myPlayer();
      if (!v || v.phase !== 'playing' || !mp || !mp.alive) return;
      if (local.activeIdx < 0 || local.lockedIdx === local.activeIdx) return;
      const nowPerf = performance.now();
      if (hard && nowPerf - local.lastDropClientMs < 225) return;       // matches server minDropMs anti-spam floor
      const rp = currentRotated(); if (!rp) return;
      const col = Math.max(0, Math.min(COLS - rp.w, local.col));
      const curRow = Math.max(-4, Math.floor(local.y));
      const pv = landingPreview(local.lastBoard, rp, col, curRow);
      const landRow = pv.landRow !== null ? pv.landRow : curRow;
      local.lockedIdx = local.activeIdx;
      local.lastDropClientMs = nowPerf;
      local.grounded = false;
      local.lockMs = 0;
      const beatSync = hard && isNearBeatNow();
      const flags = (beatSync ? 1 : 0) | (local.lastActionSpin ? 2 : 0);
      if (hard) {
        boardKickY = 6;
        const pal = blockPalette(nowPerf * 0.001);
        for (const cell of rp.cells) {
          trails.push({ col: col + cell.x, y0: local.y + cell.y, y1: landRow + cell.y, color: pal[cell.c] || '#4df8ff', life: 1 });
        }
        music.note(col, beatSync, mp.surgeBars > 0);
      }
      send({ op: 'move', m: { do: 'drop', key: `${col},${local.rot},${local.activeIdx},${landRow}`, amount: flags } });
    }

    // Keyboard controls with smooth DAS/ARR + Wall-Kick rotation (and Left/Right spectator cycling!)
    addEventListener('keydown', (e) => {
      if (holder.inert || !holder.classList.contains('on') || !v || typing(e.target) || document.querySelector('#panel.open.show')) return;
      const k = e.key;
      if (v.phase === 'playing' && isLostBannerUp() && (k === ' ' || k === 'Enter')) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) enterSpectate();
        return;
      }
      if (v.phase === 'playing' && isSpectating()) {
        if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
          e.preventDefault(); e.stopImmediatePropagation();
          if (!e.repeat) cycleSpectate(-1);
        } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
          e.preventDefault(); e.stopImmediatePropagation();
          if (!e.repeat) cycleSpectate(1);
        }
        return;
      }
      const mp = myPlayer();
      if (v.phase !== 'playing' || !mp || !mp.alive) return;
      const rp = currentRotated(); if (!rp) return;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) { local.moveDir = -1; local.dasMs = 0; local.arrMs = 0; tryShift(-1); }
      } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) { local.moveDir = 1; local.dasMs = 0; local.arrMs = 0; tryShift(1); }
      } else if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === 'x' || k === 'X') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) tryRotate(1);
      } else if (k === 'z' || k === 'Z' || k === 'q' || k === 'Q') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) tryRotate(3);
      } else if (k === 'c' || k === 'C') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat && !mp.usedHold) { send({ op: 'move', m: { do: 'hold' } }); music.note(6, false, false); }
      } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
        e.preventDefault(); e.stopImmediatePropagation();
        local.softDrop = true; sharePose();
      } else if (k === ' ' || k === 'Enter') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) commitDrop(true);
      } else if (k === 'Shift' || k === 'e' || k === 'E') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat && mp.surge >= 100 && mp.surgeBars === 0) send({ op: 'move', m: { do: 'surge' } });
      } else if ((k === '1' || k === '2' || k === '3' || k === '4') && v.round && v.round.mode !== 'solo') {
        e.preventDefault(); e.stopImmediatePropagation();
        send({ op: 'move', m: { do: 'target', key: TARGETS[Number(k) - 1][0] } });
      }
    }, true);

    addEventListener('keyup', (e) => {
      const k = e.key;
      if (local.softDrop && (k === 'ArrowDown' || k === 's' || k === 'S')) { local.softDrop = false; sharePose(); }
      if ((k === 'ArrowLeft' || k === 'a' || k === 'A') && local.moveDir === -1) local.moveDir = 0;
      if ((k === 'ArrowRight' || k === 'd' || k === 'D') && local.moveDir === 1) local.moveDir = 0;
    }, true);

    well.addEventListener('pointermove', (e) => {
      if (!v || v.phase !== 'playing') return;
      const rp = currentRotated(); if (!rp) return;
      const rect = well.getBoundingClientRect();
      if (!rect.width) return;
      const target = Math.max(0, Math.min(COLS - rp.w, Math.floor(((e.clientX - rect.left) / rect.width) * COLS - rp.w / 2 + 0.5)));
      const rowFloor = Math.max(-4, Math.floor(local.y));
      const previous = local.col;
      while (local.col !== target) {
        const nextC = local.col + (target > local.col ? 1 : -1);
        if (!fitsAt(local.lastBoard, rp, nextC, rowFloor)) break;
        local.col = nextC;
        local.lastActionSpin = false;
        touchLockReset();
      }
      if (local.col !== previous) sharePose();
    });
    well.addEventListener('pointerdown', (e) => {
      if (!v || v.phase !== 'playing') return;
      if (e.button === 2) {
        e.preventDefault();
        tryRotate(1);
        return;
      }
      if (e.button === 0) { e.preventDefault(); commitDrop(true); }
    });
    well.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---------- Calm-Black -> System-Color Tetris-Effect Stage Renderer (plBg) ----------
    const bgCtx = bgCanvas.getContext('2d');
    const fxCtx = fxCanvas.getContext('2d');
    const ctx = canvas.getContext('2d');
    const nextCtx = nextCanvas.getContext('2d');
    const holdCtx = holdCanvas.getContext('2d');
    let raf = 0, lastFrame = 0;

    // 3D wireframe polyhedra templates for calm peripheral floating shapes
    const SHAPE_3D = {
      cube: {
        v: [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],
        e: [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]],
      },
      oct: {
        v: [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]],
        e: [[0,2],[0,3],[0,4],[0,5],[1,2],[1,3],[1,4],[1,5],[2,4],[4,3],[3,5],[5,2]],
      },
      tri: {
        v: [[0,-1.15,0],[-1,0.75,-0.85],[1,0.75,-0.85],[0,0.75,1.05]],
        e: [[0,1],[0,2],[0,3],[1,2],[2,3],[3,1]],
      },
    };

    function draw3DBg(nowMs, dt) {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(holder.clientWidth * dpr));
      const h = Math.max(1, Math.round(holder.clientHeight * dpr));
      if (bgCanvas.width !== w || bgCanvas.height !== h) { bgCanvas.width = w; bgCanvas.height = h; }
      bgCtx.clearRect(0, 0, w, h);

      const tSec = nowMs * 0.001;
      const phaseIdx = v && v.round ? v.round.phaseIdx : 0;
      const shown = viewedPlayer();
      const isSurge = !!(shown && shown.surgeBars > 0);
      const bpm = v && v.round ? v.round.bpm : 104;
      const playing = !!(v && v.phase === 'playing' && v.round);

      // Smooth game-speed factor (1.0x at start -> up to ~6.6x at peak gravity)
      const rawSpeed = playing && shown && shown.speedMult ? shown.speedMult : 1;
      const targetSpeed = Math.max(1, Math.min(7, rawSpeed)) * (isSurge ? 1.3 : 1);
      bgSpeed += (targetSpeed - bgSpeed) * Math.min(1, dt * 2.4);

      // Smooth Tetris Effect intensity curve: 0.0 (serene pure black start) -> 1.0 (system-colored glow, orbs & shapes)
      let targetIntensity = 0;
      if (playing && shown) {
        const speedFactor = Math.max(0, Math.min(1, (rawSpeed - 1.0) / 3.4));
        const phaseFactor = phaseIdx / 3;
        const clearFactor = Math.min(0.32, (shown.cleared || 0) / 110);
        const streakFactor = Math.min(0.22, (shown.beatStreak || 0) * 0.04);
        targetIntensity = Math.min(1, speedFactor * 0.52 + phaseFactor * 0.34 + clearFactor + streakFactor + (isSurge ? 0.38 : 0));
      }
      bgIntensity += (targetIntensity - bgIntensity) * Math.min(1, dt * 0.9);
      const inten = bgIntensity;
      // Keep the table's radial lamp asleep at calm start, gently awakening with intensity
      lampEl.style.opacity = (inten * 0.42).toFixed(3);

      // Beat clock: locked directly to the live Beat Sweep during play, or BPM clock in lobby
      let beatCount, beatFrac;
      if (playing) {
        const sx = liveSweepX();
        const totalBeats = v.round.sweepBar * 8 + (sx / COLS) * 8;
        beatCount = Math.floor(totalBeats);
        beatFrac = totalBeats - beatCount;
      } else {
        const totalBeats = (nowMs / 1000) * (bpm / 60);
        beatCount = Math.floor(totalBeats);
        beatFrac = totalBeats - beatCount;
      }

      // Active system color tones from Drift's theme palette (warm gold accent during Harmonic Surge)
      const sysBase = isSurge ? '#ffd866' : look.acc;
      const sysHi = isSurge ? '#fff1a8' : look.hi;
      const sysSoft = isSurge ? '#ffe794' : look.lamp;
      const sysTones = [sysBase, sysHi, sysSoft];

      if (beatCount !== lastBgBeat) {
        lastBgBeat = beatCount;
        // Subtle floor ripple & occasional grid light pulse only as intensity wakes up
        if (inten > 0.08) {
          beatWaves.push({ z: 0.02, spd: 0.38 + bgSpeed * 0.14, tone: beatCount % 2, life: 1, peak: 0.12 + inten * 0.3 });
          if (beatWaves.length > 5) beatWaves.shift();
        }
        if (inten > 0.14) {
          const bolts = 1 + (inten > 0.65 ? 1 : 0);
          for (let b = 0; b < bolts; b++) spawnGridBolt(bgSpeed, inten);
        }
        if (inten > 0.22 && beatCount % 2 === 0) {
          spawnBgShape(bgSpeed, inten);
        }
      }

      // Gentle ambient spawning scaled by intensity & speed
      const bpmRatio = bpm / 104;
      if (inten > 0.18) {
        boltAccum += dt * (0.4 + inten * 1.5 + (bgSpeed - 1) * 0.35) * bpmRatio;
        while (boltAccum >= 1) { boltAccum -= 1; spawnGridBolt(bgSpeed, inten); }
      }
      if (inten > 0.24) {
        shapeAccum += dt * (0.25 + inten * 0.75) * bpmRatio;
        while (shapeAccum >= 1) { shapeAccum -= 1; spawnBgShape(bgSpeed, inten); }
      }

      // Smooth breathing beat pulse (softer & more musical than harsh strobes)
      const beatBreath = Math.pow(1 - beatFrac, 2.8);
      const pulse = beatBreath * (0.14 + inten * 0.45) + energyPulse * 0.38 + kickBump * 0.22;
      energyPulse = Math.max(0, energyPulse - dt * 1.6);
      kickBump = Math.max(0, kickBump - dt * 3.8);

      const cx = w * 0.5;
      const hy = h * 0.56;
      const minDim = Math.min(w, h);

      // 1. Calm Black Backdrop -> Smooth System-Color Atmospheric Bloom as intensity rises
      bgCtx.fillStyle = `rgba(3, 4, 8, ${(0.92 - inten * 0.36).toFixed(3)})`;
      bgCtx.fillRect(0, 0, w, h);

      if (inten > 0.01) {
        // Soft atmospheric gradient in Drift's system color (warm horizon + outer flank wash)
        const atmo = bgCtx.createRadialGradient(cx, hy, minDim * 0.08, cx, hy, Math.max(w, h) * 0.72);
        atmo.addColorStop(0, hexA(sysBase, inten * (0.14 + pulse * 0.1)));
        atmo.addColorStop(0.45, hexA(sysHi, inten * (0.09 + pulse * 0.05)));
        atmo.addColorStop(1, hexA(look.dark, inten * 0.22));
        bgCtx.fillStyle = atmo;
        bgCtx.fillRect(0, 0, w, h);
      }

      // 2. Minimalist Scrolling Perspective Grid (whisper-faint at calm start -> luminous system-colored floor)
      const scrollVel = (0.22 + (bgSpeed - 1) * 0.26 + inten * 0.42 + (isSurge ? 0.35 : 0)) * bpmRatio;
      gridScroll = (gridScroll + scrollVel * dt) % 1;
      const floorSpan = h - hy;
      const mapFloorY = (z) => hy + Math.pow(Math.max(0, z), 2.1) * floorSpan;
      const mapFloorX = (lane, z) => cx + lane * w * (0.026 + Math.pow(Math.max(0, z), 2.1) * 0.2);

      bgCtx.save();
      const gridAlphaBase = 0.055 + inten * 0.22 + pulse * (0.04 + inten * 0.14);
      const ROWS_Z = 13;
      // Floor longitudinal rails
      bgCtx.lineWidth = 1.0 * dpr;
      for (let i = -8; i <= 8; i++) {
        const isMajor = i % 2 === 0;
        const a = gridAlphaBase * (isMajor ? 0.85 : 0.45);
        bgCtx.strokeStyle = hexA(isMajor ? sysBase : sysHi, Math.min(0.42, a));
        bgCtx.beginPath();
        bgCtx.moveTo(mapFloorX(i, 0), hy);
        bgCtx.lineTo(mapFloorX(i, 1), h);
        bgCtx.stroke();
      }
      // Floor horizontal scrolling depth lines
      for (let i = 1; i <= ROWS_Z; i++) {
        const z = (i - 1 + gridScroll) / ROWS_Z;
        const y = mapFloorY(z);
        const a = gridAlphaBase * (0.2 + z * 0.85);
        bgCtx.strokeStyle = hexA(sysBase, Math.min(0.46, a));
        bgCtx.lineWidth = (0.8 + z * 0.65) * dpr;
        bgCtx.beginPath();
        bgCtx.moveTo(0, y);
        bgCtx.lineTo(w, y);
        bgCtx.stroke();
      }

      // Faint upper horizon veil & optional whisper-soft ceiling grid only at higher intensity (> 0.42)
      if (inten > 0.42) {
        const ceilFade = (inten - 0.42) / 0.58;
        const ceilSpan = hy;
        const mapCeilY = (z) => hy - Math.pow(Math.max(0, z), 2.1) * ceilSpan;
        bgCtx.lineWidth = 0.9 * dpr;
        for (let i = 1; i <= 8; i++) {
          const z = (i - 1 + gridScroll) / 8;
          const y = mapCeilY(z);
          bgCtx.strokeStyle = hexA(sysHi, ceilFade * (0.04 + z * 0.11));
          bgCtx.beginPath(); bgCtx.moveTo(0, y); bgCtx.lineTo(w, y); bgCtx.stroke();
        }
      }

      // Soft horizon shimmer line
      const hLine = bgCtx.createLinearGradient(0, hy - h * 0.1, 0, hy + h * 0.1);
      hLine.addColorStop(0, 'rgba(0,0,0,0)');
      hLine.addColorStop(0.5, hexA(sysBase, 0.04 + inten * 0.16 + pulse * inten * 0.12));
      hLine.addColorStop(1, 'rgba(0,0,0,0)');
      bgCtx.fillStyle = hLine;
      bgCtx.fillRect(0, hy - h * 0.1, w, h * 0.2);

      // Gentle beat ripples gliding across the floor grid
      for (let i = beatWaves.length - 1; i >= 0; i--) {
        const bw = beatWaves[i];
        bw.z += bw.spd * dt;
        bw.life = Math.max(0, 1 - bw.z);
        if (bw.z >= 1.05) { beatWaves.splice(i, 1); continue; }
        const y = mapFloorY(bw.z);
        const col = bw.tone === 0 ? sysBase : sysHi;
        const a = bw.peak * bw.life * Math.sin(Math.min(1, bw.z) * Math.PI);
        bgCtx.strokeStyle = hexA(col, a * 0.55);
        bgCtx.lineWidth = (4 + bw.z * 5) * dpr;
        bgCtx.beginPath(); bgCtx.moveTo(0, y); bgCtx.lineTo(w, y); bgCtx.stroke();
        bgCtx.strokeStyle = hexA(sysSoft, a * 0.85);
        bgCtx.lineWidth = 1.2 * dpr;
        bgCtx.beginPath(); bgCtx.moveTo(0, y); bgCtx.lineTo(w, y); bgCtx.stroke();
      }
      bgCtx.restore();

      // 3. Slender Luminous Grid Pulses gliding along floor lanes
      if (gridBolts.length) {
        bgCtx.save();
        bgCtx.lineCap = 'round';
        for (let i = gridBolts.length - 1; i >= 0; i--) {
          const b = gridBolts[i];
          b.z += b.vz * (0.85 + pulse * 0.45) * dt;
          if (b.z > 1.2) { gridBolts.splice(i, 1); continue; }
          const zHead = Math.max(0.01, Math.min(1.06, b.z));
          const zTail = Math.max(0.01, Math.min(1.06, b.z - b.len));
          const x0 = mapFloorX(b.lane, zTail), y0 = mapFloorY(zTail);
          const x1 = mapFloorX(b.lane, zHead), y1 = mapFloorY(zHead);
          const col = sysTones[b.tone] || sysBase;
          const a = b.alpha * Math.sin(Math.min(1, zHead) * Math.PI) * (0.5 + inten * 0.5);
          bgCtx.strokeStyle = hexA(col, a * 0.45);
          bgCtx.lineWidth = b.width * (1.1 + zHead * 1.8) * dpr;
          bgCtx.beginPath(); bgCtx.moveTo(x0, y0); bgCtx.lineTo(x1, y1); bgCtx.stroke();
          bgCtx.strokeStyle = hexA(sysSoft, a * 0.8);
          bgCtx.lineWidth = Math.max(0.9, b.width * 0.45 * dpr);
          bgCtx.beginPath(); bgCtx.moveTo(x0, y0); bgCtx.lineTo(x1, y1); bgCtx.stroke();
        }
        bgCtx.restore();
      }

      // 4. Dreamy Glowing Orbs (Tetris Effect floating bokeh framing the left & right flanks!)
      if (inten > 0.03) {
        bgCtx.save();
        const orbSpdMult = (0.55 + (bgSpeed - 1) * 0.32 + inten * 0.5) * bpmRatio;
        for (const o of bgOrbs) {
          o.y += o.vy * orbSpdMult * dt;
          if (o.y < -1.18) o.y = 1.18;
          const wake = Math.max(0, Math.min(1, (inten - o.minInt) / 0.35));
          if (wake <= 0.01) continue;
          const sway = Math.sin(tSec * o.swayFreq + o.phase) * o.swayAmp;
          const px = cx + (o.x + sway) * w * 0.5;
          const py = hy + o.y * h * 0.52;
          const breathe = 1 + beatBreath * (0.14 + inten * 0.24) * Math.sin(o.phase + tSec * 1.4) * 0.5 + pulse * 0.16;
          const rad = o.r * (0.7 + 0.5 / o.z) * breathe * dpr;
          const col = sysTones[o.tone] || sysBase;
          const edgeFade = Math.sin(Math.max(0, Math.min(1, (o.y + 1.18) / 2.36)) * Math.PI);
          const alpha = wake * edgeFade * (0.22 + inten * 0.36) * (0.85 + beatBreath * 0.3);

          const size = rad * 4.8;
          bgCtx.globalAlpha = Math.max(0, Math.min(1, alpha));
          bgCtx.drawImage(getOrbSprite(col), px - size * 0.5, py - size * 0.5, size, size);
        }
        bgCtx.restore();
      }

      // 5. Graceful Floating 3D Wireframe Shapes & Halo Rings (peripheral depth, never noisy)
      if (bgShapes.length) {
        bgCtx.save();
        bgCtx.lineCap = 'round';
        for (let i = bgShapes.length - 1; i >= 0; i--) {
          const f = bgShapes[i];
          const beatDrift = 1 + pulse * 0.38;
          f.x += f.vx * beatDrift * dt;
          f.y += f.vy * beatDrift * dt;
          f.z += f.vz * beatDrift * dt;
          f.life -= f.decay * dt;
          if (f.life <= 0 || f.z <= 0.2 || Math.abs(f.x) > 1.45 || Math.abs(f.y) > 1.45) {
            bgShapes.splice(i, 1);
            continue;
          }
          const depthScale = 1 / Math.max(0.32, f.z);
          const px = cx + f.x * w * 0.5 * depthScale;
          const py = hy + f.y * h * 0.48 * depthScale;
          // Keep shapes softly faded if they ever near the central playfield
          const centerDist = Math.abs(px - cx) / (w * 0.24);
          const centerMask = Math.max(0.12, Math.min(1, (centerDist - 0.55) / 0.85));
          const fadeInOut = Math.sin(Math.min(1, Math.max(0, 1 - f.life)) * Math.PI);
          const alpha = f.peakAlpha * fadeInOut * centerMask * (0.45 + inten * 0.65);
          if (alpha < 0.01) continue;
          const col = sysTones[f.tone] || sysBase;

          if (f.kind === 'ring') {
            f.rx += f.vrx * dt; f.ry += f.vry * dt;
            const rad = f.size * minDim * depthScale * (1 + pulse * 0.1);
            bgCtx.save();
            bgCtx.translate(px, py);
            bgCtx.rotate(f.rx);
            bgCtx.scale(1, Math.max(0.3, Math.abs(Math.cos(f.ry))));
            bgCtx.strokeStyle = hexA(col, alpha * 0.45);
            bgCtx.lineWidth = 3.2 * dpr;
            bgCtx.beginPath(); bgCtx.arc(0, 0, rad, 0, Math.PI * 2); bgCtx.stroke();
            bgCtx.strokeStyle = hexA(sysSoft, alpha * 0.9);
            bgCtx.lineWidth = 1.1 * dpr;
            bgCtx.beginPath(); bgCtx.arc(0, 0, rad, 0, Math.PI * 2); bgCtx.stroke();
            bgCtx.restore();
          } else {
            f.rx += f.vrx * dt; f.ry += f.vry * dt; f.rz += f.vrz * dt;
            const shape = SHAPE_3D[f.kind];
            const rad = f.size * minDim * depthScale * (1 + pulse * 0.1);
            const cxR = Math.cos(f.rx), sxR = Math.sin(f.rx);
            const cyR = Math.cos(f.ry), syR = Math.sin(f.ry);
            const czR = Math.cos(f.rz), szR = Math.sin(f.rz);
            const pts = shape.v.map(([vx, vy, vz]) => {
              const x1 = vx * cyR - vz * syR, z1 = vx * syR + vz * cyR;
              const y2 = vy * cxR - z1 * sxR, z2 = vy * sxR + z1 * cxR;
              const x3 = x1 * czR - y2 * szR, y3 = x1 * szR + y2 * czR;
              const pSc = 1 / (2.7 - z2 * 0.5);
              return [px + x3 * rad * 2.0 * pSc, py + y3 * rad * 2.0 * pSc];
            });
            bgCtx.strokeStyle = hexA(col, alpha * 0.4);
            bgCtx.lineWidth = 3.0 * dpr;
            bgCtx.beginPath();
            for (const [a, b] of shape.e) { bgCtx.moveTo(pts[a][0], pts[a][1]); bgCtx.lineTo(pts[b][0], pts[b][1]); }
            bgCtx.stroke();
            bgCtx.strokeStyle = hexA(sysSoft, alpha * 0.85);
            bgCtx.lineWidth = 1.1 * dpr;
            bgCtx.beginPath();
            for (const [a, b] of shape.e) { bgCtx.moveTo(pts[a][0], pts[a][1]); bgCtx.lineTo(pts[b][0], pts[b][1]); }
            bgCtx.stroke();
          }
        }
        bgCtx.restore();
      }

      // 6. Soft Expanding Ring Pulses on clears, chains, beat streaks & Surge (low-distraction halo)
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.life -= dt * 1.45;
        sw.r += (sw.maxR - sw.r) * dt * 3.8;
        if (sw.life <= 0) { shockwaves.splice(i, 1); continue; }
        const rad = sw.r * minDim;
        bgCtx.save();
        bgCtx.strokeStyle = hexA(isSurge ? '#ffe566' : sysBase, sw.life * 0.34);
        bgCtx.lineWidth = sw.lw * 0.65 * dpr * sw.life;
        bgCtx.beginPath();
        bgCtx.arc(cx, hy, rad, 0, Math.PI * 2);
        bgCtx.stroke();
        bgCtx.restore();
      }

      // 7. Center Readability Shield: keeps the playfield crisp & uncluttered even at max intensity
      const shield = bgCtx.createRadialGradient(cx, h * 0.48, minDim * 0.14, cx, h * 0.48, minDim * 0.54);
      shield.addColorStop(0, `rgba(2, 3, 7, ${(0.34 + inten * 0.16).toFixed(3)})`);
      shield.addColorStop(0.65, 'rgba(2, 3, 7, 0.12)');
      shield.addColorStop(1, 'rgba(2, 3, 7, 0)');
      bgCtx.fillStyle = shield;
      bgCtx.fillRect(0, 0, w, h);
    }

    // Full-screen DANGER red attack lines + laser attack arcs overlay (plFx)
    function drawFxOverlay(dt) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(holder.clientWidth * dpr));
      const h = Math.max(1, Math.round(holder.clientHeight * dpr));
      if (fxCanvas.width !== w || fxCanvas.height !== h) { fxCanvas.width = w; fxCanvas.height = h; }
      fxCtx.clearRect(0, 0, w, h);

      const nowSec = performance.now() * 0.001;
      const viewed = viewedPlayer();
      const showCombat = !!(v && v.phase === 'playing' && v.round && v.round.mode !== 'solo' && viewed && viewed.alive);

      // 1. Live Red DANGER Attack Lines (and subtle red lock-on sightlines) connecting attacking rivals -> center well!
      if (showCombat) {
        const dst = rectCenterFor(viewed.id, true);
        if (dst) {
          const attackers = activeAttackersFor(viewed);
          const aimers = aimingAtSet(viewed);
          const rootRect = holder.getBoundingClientRect();
          const wellR = well.getBoundingClientRect();
          const wellL = (wellR.left - rootRect.left) * dpr;
          const wellRt = (wellR.right - rootRect.left) * dpr;
          const wellCy = dst.y * dpr;

          // Subtle dashed red lock-on sightline from rivals currently targeting you (once they've started dropping)
          for (const aid of aimers) {
            if (attackers.has(aid)) continue;
            const rp = v.round.players.find((x) => x.id === aid);
            if (!rp || rp.pieceIdx < 1) continue;
            const src = rectCenterFor(aid, false);
            if (!src) continue;
            const x0 = src.x * dpr, y0 = src.y * dpr;
            const x1 = x0 < dst.x * dpr ? wellL : wellRt;
            fxCtx.save();
            fxCtx.setLineDash([7 * dpr, 7 * dpr]);
            fxCtx.lineDashOffset = -nowSec * 36 * dpr;
            fxCtx.strokeStyle = 'rgba(255, 42, 74, 0.24)';
            fxCtx.lineWidth = 1.4 * dpr;
            fxCtx.beginPath();
            fxCtx.moveTo(x0, y0);
            fxCtx.lineTo(x1, wellCy);
            fxCtx.stroke();
            fxCtx.restore();
          }

          // VERY APPARENT pulsing crimson-red DANGER attack lines from every active attacker -> your board!
          for (const [aid, info] of attackers) {
            const src = rectCenterFor(aid, false);
            if (!src) continue;
            const x0 = src.x * dpr, y0 = src.y * dpr;
            const fromLeft = x0 < dst.x * dpr;
            const x1 = fromLeft ? wellL : wellRt;
            const y1 = wellCy;
            const mx = (x0 + x1) * 0.5;
            const my = (y0 + y1) * 0.5 - 26 * dpr;
            const strobe = 0.65 + 0.35 * Math.sin(nowSec * 14);

            fxCtx.save();
            fxCtx.lineCap = 'round';
            // Thick crimson outer danger glow
            fxCtx.strokeStyle = `rgba(255, 20, 52, ${(0.38 + strobe * 0.35).toFixed(3)})`;
            fxCtx.lineWidth = (10 + strobe * 5) * dpr;
            fxCtx.beginPath();
            fxCtx.moveTo(x0, y0);
            fxCtx.quadraticCurveTo(mx, my, x1, y1);
            fxCtx.stroke();

            // Bold bright red laser line
            fxCtx.strokeStyle = '#ff193c';
            fxCtx.lineWidth = (3.4 + strobe * 1.4) * dpr;
            fxCtx.beginPath();
            fxCtx.moveTo(x0, y0);
            fxCtx.quadraticCurveTo(mx, my, x1, y1);
            fxCtx.stroke();

            // Crisp hot-core tracer
            fxCtx.strokeStyle = `rgba(255, 220, 226, ${(0.7 + strobe * 0.3).toFixed(3)})`;
            fxCtx.lineWidth = 1.4 * dpr;
            fxCtx.beginPath();
            fxCtx.moveTo(x0, y0);
            fxCtx.quadraticCurveTo(mx, my, x1, y1);
            fxCtx.stroke();

            // 3 animated glowing red energy packets streaking continuously from attacker -> target!
            for (let k = 0; k < 3; k++) {
              const u = (nowSec * 1.65 + k / 3) % 1;
              const inv = 1 - u;
              const px = inv * inv * x0 + 2 * inv * u * mx + u * u * x1;
              const py = inv * inv * y0 + 2 * inv * u * my + u * u * y1;
              fxCtx.fillStyle = '#ff193c';
              fxCtx.beginPath(); fxCtx.arc(px, py, 6.2 * dpr, 0, Math.PI * 2); fxCtx.fill();
              fxCtx.fillStyle = '#ffffff';
              fxCtx.beginPath(); fxCtx.arc(px, py, 2.8 * dpr, 0, Math.PI * 2); fxCtx.fill();
            }

            // Pulsing red impact beacon at the edge of your well
            fxCtx.strokeStyle = `rgba(255, 40, 74, ${(0.55 + strobe * 0.45).toFixed(3)})`;
            fxCtx.lineWidth = 2.4 * dpr;
            fxCtx.beginPath();
            fxCtx.arc(x1, y1, (8 + strobe * 6) * dpr, 0, Math.PI * 2);
            fxCtx.stroke();

            // Floating crimson "⚠ DANGER" badge along the attack line
            const lbl = info.amt > 0 ? `⚠ DANGER +${info.amt}` : '⚠ DANGER';
            fxCtx.font = `900 ${11 * dpr}px "Segoe UI Variable Display", "Segoe UI", system-ui`;
            const tw = fxCtx.measureText(lbl).width + 14 * dpr;
            const th = 20 * dpr;
            const bx = mx - tw * 0.5, by = my - th - 6 * dpr;
            fxCtx.fillStyle = 'rgba(255, 22, 56, 0.94)';
            fxCtx.beginPath();
            fxCtx.roundRect(bx, by, tw, th, 6 * dpr);
            fxCtx.fill();
            fxCtx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
            fxCtx.lineWidth = 1.1 * dpr;
            fxCtx.stroke();
            fxCtx.fillStyle = '#ffffff';
            fxCtx.textAlign = 'center';
            fxCtx.textBaseline = 'middle';
            fxCtx.fillText(lbl, mx, by + th * 0.52);
            fxCtx.restore();
          }
        }
      }

      if (!laserArcs.length) return;

      for (let i = laserArcs.length - 1; i >= 0; i--) {
        const a = laserArcs[i];
        a.life -= dt * 1.25;
        if (a.life <= 0) { laserArcs.splice(i, 1); continue; }
        const t = 1 - a.life;
        const x0 = a.x0 * dpr, y0 = a.y0 * dpr, x1 = a.x1 * dpr, y1 = a.y1 * dpr;
        const mx = (x0 + x1) * 0.5, my = Math.min(y0, y1) - 90 * dpr;
        const alpha = Math.min(1, a.life * 1.4);
        const coreW = (a.bold ? 4.5 : 2.2) * dpr * a.life;
        fxCtx.save();
        fxCtx.lineCap = 'round';
        fxCtx.beginPath();
        fxCtx.moveTo(x0, y0);
        fxCtx.quadraticCurveTo(mx, my, x1, y1);
        fxCtx.strokeStyle = hexA(a.color, alpha * 0.28);
        fxCtx.lineWidth = coreW + 14 * dpr * a.life;
        fxCtx.stroke();
        fxCtx.strokeStyle = hexA(a.color, alpha);
        fxCtx.lineWidth = coreW;
        fxCtx.stroke();

        // Flying glowing plasma orb traveling along the curve
        const u = Math.min(1, t * 1.6);
        const ox = (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * mx + u * u * x1;
        const oy = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * my + u * u * y1;
        const orbR = (a.bold ? 7 : 4.5) * dpr;
        fxCtx.fillStyle = hexA(a.color, alpha * 0.35);
        fxCtx.beginPath();
        fxCtx.arc(ox, oy, orbR * 2.2, 0, Math.PI * 2);
        fxCtx.fill();
        fxCtx.fillStyle = '#ffffff';
        fxCtx.beginPath();
        fxCtx.arc(ox, oy, orbR, 0, Math.PI * 2);
        fxCtx.fill();

        if (a.bold && a.label) {
          fxCtx.font = `900 ${12 * dpr}px "Segoe UI Variable Display", "Segoe UI", system-ui`;
          fxCtx.textAlign = 'center';
          fxCtx.fillStyle = '#ffffff';
          fxCtx.fillText(a.label, mx, my - 8 * dpr);
        }
        fxCtx.restore();
      }
    }

    // Cached offscreen bokeh orb sprites for background floating orbs (avoids per-orb radial gradients every frame)
    const orbSprites = new Map();
    function getOrbSprite(col) {
      let s = orbSprites.get(col);
      if (s) return s;
      if (orbSprites.size > 32) orbSprites.clear();
      s = document.createElement('canvas');
      s.width = s.height = 64;
      const c = s.getContext('2d');
      const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,0.85)');
      gr.addColorStop(0.28, hexA(col, 0.62));
      gr.addColorStop(0.68, hexA(col, 0.16));
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, 64, 64);
      orbSprites.set(col, s);
      return s;
    }

    // Cached offscreen sprites for static neon-glass cells (avoids per-cell gradient + shadowBlur every frame)
    const cellSprites = new Map();
    function getCellSprite(s, val, primed, col) {
      const sz = Math.max(8, Math.round(s)), key = `${val}|${primed ? 1 : 0}|${sz}|${col}`;
      let entry = cellSprites.get(key);
      if (entry) return entry;
      const pad = primed ? Math.ceil(sz * 0.65) : 2;
      const cv = document.createElement('canvas'); cv.width = sz + pad * 2; cv.height = sz + pad * 2;
      const g = cv.getContext('2d'), x = pad, y = pad, p = sz * 0.075, rad = sz * 0.22;
      g.beginPath(); g.roundRect(x + p, y + p, sz - 2 * p, sz - 2 * p, rad);
      if (val === CELL_STATIC) {
        g.fillStyle = '#24293d'; g.fill();
        g.strokeStyle = 'rgba(255, 110, 145, 0.55)'; g.lineWidth = Math.max(1.2, sz * 0.06); g.stroke();
        g.beginPath(); g.moveTo(x + sz * 0.22, y + sz * 0.76); g.lineTo(x + sz * 0.48, y + sz * 0.46); g.lineTo(x + sz * 0.78, y + sz * 0.24);
        g.strokeStyle = 'rgba(255, 190, 210, 0.5)'; g.lineWidth = Math.max(1.2, sz * 0.055); g.stroke();
      } else {
        const gr = g.createLinearGradient(x, y + p, x, y + sz - p);
        gr.addColorStop(0, mix(col, '#ffffff', primed ? 0.72 : 0.45));
        gr.addColorStop(0.5, col);
        gr.addColorStop(1, mix(col, '#050412', 0.35));
        g.fillStyle = gr;
        if (primed) { g.shadowColor = col; g.shadowBlur = sz * 0.65; }
        g.fill();
        g.strokeStyle = primed ? '#ffffff' : mix(col, '#ffffff', 0.6);
        g.lineWidth = Math.max(1.1, sz * (primed ? 0.085 : 0.05)); g.stroke();
        g.shadowBlur = 0;
        g.fillStyle = 'rgba(255, 255, 255, 0.34)';
        g.beginPath(); g.roundRect(x + p * 2.1, y + p * 1.6, sz - p * 4.2, sz * 0.16, rad * 0.5); g.fill();
        const cx = x + sz * 0.5, cy = y + sz * 0.54, r = sz * 0.18;
        g.strokeStyle = 'rgba(255, 255, 255, 0.9)'; g.lineWidth = Math.max(1.2, sz * 0.065);
        if (val === CELL_A) {
          g.beginPath(); g.moveTo(cx, cy - r); g.lineTo(cx + r, cy); g.lineTo(cx, cy + r); g.lineTo(cx - r, cy); g.closePath(); g.stroke();
        } else if (val === CELL_B) {
          g.beginPath(); g.arc(cx, cy, r * 0.85, 0, Math.PI * 2); g.stroke();
        } else if (val === CELL_C) {
          g.beginPath(); g.moveTo(cx, cy - r * 0.95); g.lineTo(cx + r * 0.95, cy + r * 0.78); g.lineTo(cx - r * 0.95, cy + r * 0.78); g.closePath(); g.stroke();
        } else if (val === CELL_D) {
          const sq = r * 0.82; g.strokeRect(cx - sq, cy - sq, sq * 2, sq * 2);
          g.fillStyle = 'rgba(255, 255, 255, 0.92)'; g.beginPath(); g.arc(cx, cy, r * 0.24, 0, Math.PI * 2); g.fill();
        }
      }
      if (cellSprites.size > 80) cellSprites.clear();
      entry = { cv, pad, sz };
      cellSprites.set(key, entry);
      return entry;
    }

    // Neon-glass block renderer (Cyan Plasma, Magenta Volt, Static, Prism Wild, Nova Core)
    function drawCell(g, x, y, s, val, primed, tSec, pal) {
      const col = pal[val] || '#ffffff';
      if (val !== CELL_WILD && val !== CELL_NOVA) {
        const sp = getCellSprite(s, val, !!primed, col);
        const scale = s / sp.sz;
        g.drawImage(sp.cv, x - sp.pad * scale, y - sp.pad * scale, sp.cv.width * scale, sp.cv.height * scale);
        return;
      }
      const p = s * 0.075, rad = s * 0.22;
      g.save();
      g.beginPath();
      g.roundRect(x + p, y + p, s - 2 * p, s - 2 * p, rad);

      if (val === CELL_STATIC) {
        g.fillStyle = '#24293d';
        g.fill();
        g.strokeStyle = 'rgba(255, 110, 145, 0.55)';
        g.lineWidth = Math.max(1.2, s * 0.06);
        g.stroke();
        g.beginPath();
        g.moveTo(x + s * 0.22, y + s * 0.76);
        g.lineTo(x + s * 0.48, y + s * 0.46);
        g.lineTo(x + s * 0.78, y + s * 0.24);
        g.strokeStyle = 'rgba(255, 190, 210, 0.5)';
        g.lineWidth = Math.max(1.2, s * 0.055);
        g.stroke();
        g.restore();
        return;
      }

      // Vivid neon glass gradient
      const gr = g.createLinearGradient(x, y + p, x, y + s - p);
      gr.addColorStop(0, mix(col, '#ffffff', primed ? 0.72 : 0.45));
      gr.addColorStop(0.5, col);
      gr.addColorStop(1, mix(col, '#050412', 0.35));
      g.fillStyle = gr;
      if (primed || val === CELL_WILD || val === CELL_NOVA) {
        g.shadowColor = val === CELL_NOVA ? '#ffe55c' : col;
        g.shadowBlur = s * (primed ? (0.55 + 0.3 * Math.sin(tSec * 10)) : 0.48);
      }
      g.fill();

      // Crisp neon outer rim
      g.strokeStyle = primed ? '#ffffff' : mix(col, '#ffffff', 0.6);
      g.lineWidth = Math.max(1.1, s * (primed ? 0.085 : 0.05));
      g.stroke();

      // Top glass highlight
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(255, 255, 255, 0.34)';
      g.beginPath();
      g.roundRect(x + p * 2.1, y + p * 1.6, s - p * 4.2, s * 0.16, rad * 0.5);
      g.fill();

      // Distinct glowing emblem inside each block type
      const cx = x + s * 0.5, cy = y + s * 0.54, r = s * 0.18;
      g.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      g.lineWidth = Math.max(1.2, s * 0.065);
      if (val === CELL_A) {
        g.beginPath();
        g.moveTo(cx, cy - r); g.lineTo(cx + r, cy); g.lineTo(cx, cy + r); g.lineTo(cx - r, cy); g.closePath();
        g.stroke();
      } else if (val === CELL_B) {
        g.beginPath();
        g.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
        g.stroke();
      } else if (val === CELL_C) {
        // Luminous neon triangle for 3rd polarity (Emerald Pulse)
        g.beginPath();
        g.moveTo(cx, cy - r * 0.95);
        g.lineTo(cx + r * 0.95, cy + r * 0.78);
        g.lineTo(cx - r * 0.95, cy + r * 0.78);
        g.closePath();
        g.stroke();
      } else if (val === CELL_D) {
        // Crisp hollow neon square + inner spark for 4th polarity (Solar Amber)
        const sq = r * 0.82;
        g.strokeRect(cx - sq, cy - sq, sq * 2, sq * 2);
        g.fillStyle = 'rgba(255, 255, 255, 0.92)';
        g.beginPath();
        g.arc(cx, cy, r * 0.24, 0, Math.PI * 2);
        g.fill();
      } else if (val === CELL_WILD) {
        // Spinning 4-point prismatic star!
        g.translate(cx, cy);
        g.rotate(tSec * 2.6);
        g.fillStyle = '#ffffff';
        g.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4;
          const rr = i % 2 === 0 ? r * 1.35 : r * 0.42;
          if (i === 0) g.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
          else g.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
        }
        g.closePath(); g.fill();
      } else if (val === CELL_NOVA) {
        // Pulsing 3x3 Nova reactor crosshair!
        const pr = r * (0.95 + 0.25 * Math.sin(tSec * 9));
        g.fillStyle = '#ffffff';
        g.beginPath(); g.arc(cx, cy, pr * 0.52, 0, Math.PI * 2); g.fill();
        g.beginPath();
        g.moveTo(cx - pr * 1.35, cy); g.lineTo(cx + pr * 1.35, cy);
        g.moveTo(cx, cy - pr * 1.35); g.lineTo(cx, cy + pr * 1.35);
        g.stroke();
      }
      g.restore();
    }

    function drawWell(nowMs, dt) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(well.clientWidth * dpr));
      const h = Math.max(1, Math.round(well.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.clearRect(0, 0, w, h);

      // Physical board kick & shake
      boardKickY *= Math.pow(0.001, dt);
      shakeMag *= Math.pow(0.0005, dt);
      const sxOff = shakeMag > 0.3 ? (Math.random() - 0.5) * shakeMag : 0;
      const syOff = boardKickY + (shakeMag > 0.3 ? (Math.random() - 0.5) * shakeMag : 0);
      wellWrap.style.transform = (Math.abs(sxOff) > 0.1 || Math.abs(syOff) > 0.1) ? `translate(${sxOff.toFixed(1)}px, ${syOff.toFixed(1)}px)` : '';

      const cw = w / COLS, ch = h / ROWS;
      const tSec = nowMs * 0.001;
      const pal = blockPalette(tSec);
      const world = worldNow();

      // Subtle glowing grid lines
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let c = 1; c < COLS; c++) { ctx.beginPath(); ctx.moveTo(c * cw, 0); ctx.lineTo(c * cw, h); ctx.stroke(); }
      for (let r = 1; r < ROWS; r++) { ctx.beginPath(); ctx.moveTo(0, r * ch); ctx.lineTo(w, r * ch); ctx.stroke(); }

      const mp = myPlayer();
      const shown = viewedPlayer();
      const board = shown ? (shown === mp && mp && mp.alive ? local.lastBoard : unpackBoard(shown.board)) : null;

      // Hard-drop neon laser trails
      for (let i = trails.length - 1; i >= 0; i--) {
        const tr = trails[i];
        tr.life -= dt * 4.2;
        if (tr.life <= 0) { trails.splice(i, 1); continue; }
        const gr = ctx.createLinearGradient(0, tr.y0 * ch, 0, tr.y1 * ch);
        gr.addColorStop(0, 'rgba(255,255,255,0)');
        gr.addColorStop(1, hexA(tr.color, tr.life * 0.52));
        ctx.fillStyle = gr;
        ctx.fillRect(tr.col * cw + cw * 0.1, tr.y0 * ch, cw * 0.8, (tr.y1 - tr.y0 + 1) * ch);
      }

      // Draw settled tiles & primed cluster glow
      let primedCount = 0;
      if (board) {
        const primed = findPrimedSet(board);
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const idx = r * COLS + c;
            const val = board[idx];
            if (!val) continue;
            if (primed[idx]) primedCount++;
            drawCell(ctx, c * cw, r * ch, Math.min(cw, ch), val, !!primed[idx], tSec, pal);
          }
        }
      }

      // Active falling Chord (with dynamic score/time gravity, DAS/ARR glide, and 520 ms Lock Delay for tuck/spins!)
      if (v && v.phase === 'playing' && mp && mp.alive && local.activeIdx >= 0 && local.lockedIdx !== local.activeIdx) {
        if (driver && mirrored && !holder.inert && nowMs - lastPose > 150) sharePose(false);
        // Process held Left/Right DAS/ARR smoothly
        if (local.moveDir !== 0) {
          local.dasMs += dt * 1000;
          if (local.dasMs >= DAS_MS) {
            local.arrMs += dt * 1000;
            while (local.arrMs >= ARR_MS) {
              local.arrMs -= ARR_MS;
              if (!tryShift(local.moveDir)) break;
            }
          }
        }
        const rp = currentRotated();
        if (rp) {
          const baseFall = mp.fallMs || v.round.fallMs || 560;
          const surgeSlow = (v.round.mode === 'solo' && mp.surgeBars > 0) ? 0.55 : 1.0;
          const fallSpeed = (1000 / Math.max(85, baseFall)) * surgeSlow * (local.softDrop ? 8.5 : 1);
          const curRow = Math.max(-4, Math.floor(local.y));
          const pv = landingPreview(local.lastBoard, rp, local.col, curRow);

          if (pv.landRow === null) {
            // A changed board can obstruct the current position.
            commitDrop(false);
          } else {
            if (local.y < pv.landRow) {
              local.y = Math.min(pv.landRow, local.y + (holder.inert ? Math.max(12, fallSpeed) : fallSpeed) * dt);
              local.grounded = false;
            }
            if (local.y >= pv.landRow) {
              local.y = pv.landRow;
              local.grounded = true;
              local.lockMs += dt * 1000;
            }
            const lockLimit = (v.round && v.round.lockDelayMs) || LOCK_DELAY_MS;
            if (local.grounded && local.lockMs >= lockLimit) {
              commitDrop(false);
            } else {
              // Exact rigid silhouette landing ghost
              for (const sp of pv.spots) {
                if (sp.r < 0) continue;
                const gCol = pal[sp.color] || '#ffffff';
                ctx.save();
                ctx.strokeStyle = hexA(gCol, 0.62);
                ctx.fillStyle = hexA(gCol, 0.16);
                ctx.lineWidth = Math.max(1.2, cw * 0.055);
                ctx.beginPath();
                ctx.roundRect(sp.c * cw + cw * 0.14, sp.r * ch + ch * 0.14, cw * 0.72, ch * 0.72, cw * 0.18);
                ctx.fill(); ctx.stroke();
                ctx.restore();
              }
              const lockFrac = local.grounded ? Math.max(0, 1 - local.lockMs / lockLimit) : 0;
              for (const cell of rp.cells) {
                drawCell(ctx, (local.col + cell.x) * cw, (local.y + cell.y) * ch, Math.min(cw, ch), cell.c, local.grounded, tSec, pal);
              }
              // Crisp neon Lock-Delay countdown bar beneath the piece while grounded!
              if (local.grounded) {
                const bx = local.col * cw + cw * 0.12;
                const by = (local.y + rp.h) * ch - 4 * dpr;
                const bw = (rp.w * cw - cw * 0.24) * lockFrac;
                ctx.save();
                ctx.fillStyle = lockFrac < 0.35 ? '#ff547f' : '#ffe566';
                ctx.shadowColor = ctx.fillStyle;
                ctx.shadowBlur = 10 * dpr;
                ctx.fillRect(bx, by, Math.max(0, bw), 3.5 * dpr);
                ctx.restore();
              }
            }
          }
        }
      }

      // Synchronized Pulse Wave + Live Visual Beat Metronome Rail!
      if (v && v.phase === 'playing' && v.round) {
        const sx = liveSweepX();
        const px = sx * cw;
        const isSurge = !!(mp && mp.surgeBars > 0);
        const trailW = cw * 2.4;
        const gr = ctx.createLinearGradient(px - trailW, 0, px + cw * 0.25, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0)');
        gr.addColorStop(0.75, hexA(isSurge ? '#ffe566' : world.c1, 0.34));
        gr.addColorStop(1, 'rgba(255,255,255,0.95)');
        ctx.fillStyle = gr;
        ctx.fillRect(px - trailW, 0, trailW + cw * 0.25, h);

        const glowCol = isSurge ? '#ffe566' : world.c1;
        const glowHalf = 18 * dpr;
        const glowGr = ctx.createLinearGradient(px - glowHalf, 0, px + glowHalf, 0);
        glowGr.addColorStop(0, hexA(glowCol, 0));
        glowGr.addColorStop(0.32, hexA(glowCol, 0.22));
        glowGr.addColorStop(0.5, hexA(glowCol, 0.65));
        glowGr.addColorStop(0.68, hexA(glowCol, 0.22));
        glowGr.addColorStop(1, hexA(glowCol, 0));
        ctx.fillStyle = glowGr;
        ctx.fillRect(px - glowHalf, 0, glowHalf * 2, h);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(px - 2 * dpr, 0, 4 * dpr, h);

        // Top & Bottom Rhythm Timing Pulse Bar (flashes bright gold on every quarter-note beat!)
        const beatPos = (sx / COLS) * 8;
        const dist = Math.abs(beatPos - Math.round(beatPos));
        const onBeatGlow = Math.max(0, 1 - dist * 4.5);
        const barH = (3 + onBeatGlow * 4) * dpr;
        ctx.fillStyle = hexA(onBeatGlow > 0.35 ? '#ffe566' : world.c1, 0.22 + onBeatGlow * 0.72);
        ctx.fillRect(0, 0, w, barH);
        ctx.fillRect(0, h - barH, w, barH);

        // Drive 16th-note procedural soundtrack locked to sweepBar + sx (32 sixteenth steps per 2-bar sweep!)
        const stepNum = Math.floor((sx / COLS) * 32) + v.round.sweepBar * 32;
        if (holder.classList.contains('on')) {
          const hitQuarter = music.step(stepNum, {
            phaseIdx: v.round.phaseIdx,
            surge: isSurge,
            primedCount,
            beatStreak: mp ? mp.beatStreak : 0,
          });
          if (hitQuarter) kickBump = 0.75;
        }
      }

      // Neon shard particles
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life -= dt * 2.1;
        if (sp.life <= 0) { sparks.splice(i, 1); continue; }
        sp.x += (sp.vx * dt) / cw;
        sp.y += (sp.vy * dt) / ch;
        sp.vy += 300 * dt;
        ctx.save();
        ctx.translate(sp.x * cw, sp.y * ch);
        ctx.rotate(sp.rot + (1 - sp.life) * 5);
        ctx.fillStyle = hexA(sp.color, Math.max(0, sp.life));
        const sz = sp.sz * dpr * sp.life;
        ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
        ctx.restore();
      }

      // Floating score / beat / attack callouts inside the playfield
      for (let i = floaters.length - 1; i >= 0; i--) {
        const f = floaters[i];
        f.life -= dt * 1.15;
        f.gy -= dt * 1.8;
        if (f.life <= 0) { floaters.splice(i, 1); continue; }
        ctx.save();
        ctx.font = `900 ${13 * dpr}px "Segoe UI Variable Display", "Segoe UI", system-ui`;
        ctx.textAlign = 'center';
        ctx.fillStyle = hexA(f.color, Math.min(1, f.life * 1.4));
        ctx.shadowColor = f.color;
        ctx.shadowBlur = 10 * dpr;
        ctx.fillText(f.text, f.gx * cw, f.gy * ch);
        ctx.restore();
      }
    }

    function drawMiniPiece(g, cv, piece, pal, tSec) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(cv.clientWidth * dpr));
      const h = Math.max(1, Math.round(cv.clientHeight * dpr));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      g.clearRect(0, 0, w, h);
      if (!piece) return;
      const rp = rotatePiece(piece, 0);
      const cell = Math.min((w * 0.82) / Math.max(2, rp.w), (h * 0.82) / Math.max(2, rp.h));
      const ox = (w - rp.w * cell) / 2, oy = (h - rp.h * cell) / 2;
      for (const c of rp.cells) drawCell(g, ox + c.x * cell, oy + c.y * cell, cell, c.c, false, tSec, pal);
    }

    function drawSidePieces(tSec) {
      const shown = viewedPlayer();
      const pal = blockPalette(tSec);
      drawMiniPiece(holdCtx, holdCanvas, v && v.round && shown && shown.holdIdx >= 0 ? pieceAt(v.round.seed, shown.holdIdx, shown.holdBonus || '') : null, pal, tSec);

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(nextCanvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(nextCanvas.clientHeight * dpr));
      if (nextCanvas.width !== w || nextCanvas.height !== h) { nextCanvas.width = w; nextCanvas.height = h; }
      nextCtx.clearRect(0, 0, w, h);
      if (!v || !v.round || !shown) return;
      const slotH = h / 3;
      for (let k = 1; k <= 3; k++) {
        const bon = k === 1 ? (shown.nextBonus || '') : '';
        const pc = rotatePiece(pieceAt(v.round.seed, shown.pieceIdx + k, bon), 0);
        const cell = Math.min((w * 0.78) / Math.max(2.5, pc.w), (slotH * 0.76) / Math.max(2, pc.h));
        const ox = (w - pc.w * cell) / 2;
        const oy = (k - 1) * slotH + (slotH - pc.h * cell) / 2;
        for (const c of pc.cells) drawCell(nextCtx, ox + c.x * cell, oy + c.y * cell, cell, c.c, false, tSec, pal);
      }
    }

    function drawMiniBoard(cv, g, b64, pal) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(60, Math.round((cv.clientWidth || 120) * dpr));
      const h = Math.max(70, Math.round((cv.clientHeight || 140) * dpr));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      g.clearRect(0, 0, w, h);
      const board = unpackBoard(b64);
      const cw = w / COLS, ch = h / ROWS, pad = 0.5 * dpr;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const val = board[r * COLS + c];
          if (!val) continue;
          g.fillStyle = pal[val] || '#fff';
          g.fillRect(c * cw + pad, r * ch + pad, cw - pad * 2, ch - pad * 2);
        }
      }
    }

    function renderRivals() {
      const mp = myPlayer();
      const myId = mp ? mp.id : (mySeat() ? mySeat().id : null);
      const all = v && v.round && v.round.mode !== 'solo' ? v.round.players.filter((p) => p.id !== myId) : [];
      const big = all.length <= 4;
      rivalsL.classList.toggle('big', big);
      rivalsR.classList.toggle('big', big);

      let crownId = null, topScore = 0;
      if (v && v.round) {
        for (const p of v.round.players) if (p.alive && p.score > topScore) { topScore = p.score; crownId = p.id; }
      }
      const viewed = viewedPlayer();
      const attackers = activeAttackersFor(viewed);
      const aimers = aimingAtSet(viewed);
      const spectateOn = canSpectateNow();
      const watchingId = isSpectating() && viewed ? viewed.id : null;
      const recentHits = new Set((v && v.round ? v.round.attacks : []).filter((a) => a.ageMs < 900 && a.kind === 'attack').map((a) => a.to));
      const pal = blockPalette(performance.now() * 0.001);

      const keep = new Set(all.map((p) => p.id));
      for (const [id, entry] of rivalCards) {
        if (!keep.has(id)) { entry.card.remove(); rivalCards.delete(id); }
      }
      const half = Math.ceil(all.length / 2);
      all.forEach((p, idx) => {
        let entry = rivalCards.get(p.id);
        if (!entry) {
          const card = el('div', 'plRival');
          const head = el('div', 'plRivalHead');
          const nm = el('span', 'plRivalNm');
          const sc = el('span', 'plRivalSc');
          head.append(nm, sc);
          const cv = el('canvas', 'plMiniCanvas');
          const tag = el('div', 'plRivalTag', 'K.O.');
          const dangerOv = el('div', 'plRivalDanger');
          const dangerPill = el('span', 'plDangerPill', '⚠ DANGER');
          const dangerAmt = el('span', 'plDangerAmt', '');
          dangerOv.append(dangerPill, dangerAmt);
          const watchTag = el('div', 'plRivalWatch', '👁 WATCHING');
          card.append(head, cv, tag, dangerOv, watchTag);
          card.onclick = () => { if (canSpectateNow() && entry.alive) enterSpectate(p.id); };
          entry = { card, cv, g: cv.getContext('2d'), nm, sc, tag, dangerAmt, alive: true };
          rivalCards.set(p.id, entry);
        }
        entry.alive = !!p.alive;
        const hostWing = idx < half ? rivalsL : rivalsR;
        if (entry.card.parentNode !== hostWing) hostWing.append(entry.card);
        const atkInfo = p.alive ? attackers.get(p.id) : null;
        entry.card.style.setProperty('--c', p.bot ? '#b59aff' : colorOf(p.name));
        entry.card.classList.toggle('ko', !p.alive);
        entry.card.classList.toggle('crown', p.id === crownId);
        entry.card.classList.toggle('hit', recentHits.has(p.id));
        entry.card.classList.toggle('dangerAtk', !!atkInfo);
        entry.card.classList.toggle('aiming', !atkInfo && p.alive && aimers.has(p.id) && p.pieceIdx >= 1);
        entry.card.classList.toggle('canWatch', spectateOn && p.alive);
        entry.card.classList.toggle('watching', p.id === watchingId);
        entry.card.title = spectateOn && p.alive ? `Click to spectate ${p.name}` : '';
        entry.nm.textContent = (p.id === crownId ? '♛ ' : '') + p.name;
        entry.sc.textContent = fmt(p.score);
        entry.tag.textContent = p.alive ? '' : `#${p.rank || ''}`;
        entry.dangerAmt.textContent = atkInfo && atkInfo.amt > 0 ? `+${atkInfo.amt} STATIC` : '';
        drawMiniBoard(entry.cv, entry.g, p.board, pal);
      });
    }

    let lastFeedKey = '', lastBoardKey = '', lastCtrlKey = '';
    function renderCombatFeed() {
      const solo = !v || !v.round || v.round.mode === 'solo';
      const mp = solo ? null : myPlayer(), myId = mp ? mp.id : '';
      const recent = solo ? [] : (v.round.attacks || []).slice(-3).reverse();
      const key = solo ? 'solo' : myId + '|' + JSON.stringify(recent);
      if (key === lastFeedKey) return;
      lastFeedKey = key;
      feedEl.innerHTML = '';
      if (solo) return;
      for (const a of recent) {
        const row = el('div', 'plFeedRow');
        if (a.kind === 'counter') {
          row.classList.add('ctr');
          row.textContent = `✦ ${a.from === myId ? 'You' : a.fromName} countered -${a.amt} Static!`;
        } else if (a.kind === 'ko') {
          row.classList.add('ko');
          row.textContent = `☠ ${a.fromName} K.O.'d ${a.toName}!`;
        } else if (a.kind === 'shield') {
          row.classList.add('ctr');
          row.textContent = `◈ ${a.to === myId ? 'Your Surge' : a.toName} shielded +${a.amt}!`;
        } else {
          const isMeSrc = a.from === myId, isMeTgt = a.to === myId;
          row.classList.add(isMeTgt ? 'atk' : 'sent');
          row.textContent = `⚡ ${isMeSrc ? 'You' : a.fromName} → ${isMeTgt ? 'YOU' : a.toName} +${a.amt} (${a.reason})`;
        }
        feedEl.append(row);
      }
    }

    function renderMenuAndOverlay() {
      if (!v) { menuEl.classList.remove('on'); overlay.classList.remove('on', 'lost'); lostEl.classList.remove('on'); return; }
      const inLobby = v.phase === 'lobby';
      holder.classList.toggle('inMenu', inLobby);
      menuEl.classList.toggle('on', inLobby);

      if (inLobby) {
        overlay.classList.remove('on', 'lost');
        lostEl.classList.remove('on');
        const seated = v.you >= 0;
        const hCount = v.humans || 0;
        const names = v.seats.filter(Boolean).map((s) => s.name);
        lobbyNames.textContent = names.length ? `Seated (${hCount}/${v.seatsMax}): ${names.join(', ')}` : 'Click Sit below to enter the arena';
        const nextBots = v.botGoal === 0 ? 3 : v.botGoal === 3 ? 7 : 0;
        botToggle.textContent = `Practice Bots: ${v.bots}`;
        botToggle.onclick = () => send({ op: 'move', m: { do: 'bots', amount: nextBots } });
        botToggle.disabled = !seated;

        btnSolo.disabled = !seated || hCount > 1;
        btnBots.disabled = !seated;
        btnMulti.disabled = !seated || (mode !== 'hub' && hCount < 2);
        btnMulti.querySelector('.plModeBadge').textContent = hCount >= 2 ? `◆ ${hCount} HUMANS READY · WIN = +1 TOKEN` : 'JOIN A ROOM WITH FRIENDS (2–16)';
        return;
      }

      tokBanner.classList.remove('on');
      ovCount.style.display = 'none';
      rosterEl.style.display = 'none';
      overlay.classList.remove('lost');

      if (v.phase === 'countdown' && v.round) {
        lostEl.classList.remove('on');
        overlay.classList.add('on');
        ovTitle.textContent = v.round.mode === 'solo' ? 'SOLO JOURNEY' : 'SYNCING BEAT';
        ovCount.textContent = String(Math.max(1, Math.ceil(v.round.countdownMs / 1000)));
        ovCount.style.display = 'block';
        ovSub.textContent = `${v.round.phaseName} · ${v.round.bpm} BPM${v.round.mode === 'solo' ? ' · No bots, pure flow' : ` · ${v.round.total} players`}`;
      } else if (v.phase === 'over' && v.round) {
        lostEl.classList.remove('on');
        overlay.classList.add('on');
        const w = v.round.winner;
        const mp = myPlayer();
        const iWon = !!(w && mp && w.id === mp.id);
        const iLost = !!(mp && !iWon && v.round.mode !== 'solo');
        const soloLost = !!(mp && v.round.mode === 'solo' && !mp.alive);
        overlay.classList.toggle('lost', iLost || soloLost);
        ovTitle.textContent = soloLost ? 'YOU LOST' : (v.round.mode === 'solo' ? 'JOURNEY COMPLETE' : (iWon ? 'VICTORY!' : 'YOU LOST'));
        if (iWon && w.gotToken) tokBanner.classList.add('on');
        ovSub.textContent = v.round.mode === 'solo'
          ? `Reached Level ${v.round.soloLevel} (${v.round.phaseName}) · Peak Beat Streak x${mp ? mp.peakBeat : 0}`
          : (iWon
            ? (w && w.gotToken ? 'Multiplayer champion — +1 Scene Token earned!' : 'Last survivor — Victory!')
            : `${w ? `${w.name} wins the match` : 'Round over'}${mp && mp.rank ? ` · You placed #${mp.rank}/${v.round.total}` : ''}`);
        rosterEl.innerHTML = '';
        for (const st of (v.round.standings || []).slice(0, 8)) {
          const row = el('div', 'plRosRow' + (st.rank === 1 ? ' win' : ''));
          row.append(el('span', '', `#${st.rank} ${st.name}`), el('b', '', `${fmt(st.score)}${v.round.mode !== 'solo' ? ` · ${st.kos} KO` : ` · ${st.cleared} cleared`}`));
          rosterEl.append(row);
        }
        rosterEl.style.display = 'flex';
      } else {
        overlay.classList.remove('on');
        if (isLostBannerUp() && lostState) {
          const wasOn = lostEl.classList.contains('on');
          lostRank.textContent = `FINISHED #${lostState.rank} OF ${lostState.total}`;
          lostReason.textContent = lostState.koByName
            ? (lostState.reason === 'static' ? `Buried by ${lostState.koByName}'s Static` : `K.O.'d by ${lostState.koByName}`)
            : (lostState.reason === 'static' ? 'Buried by incoming Static' : 'Topped out');
          lostStats.textContent = `${fmt(lostState.score)} pts · ${lostState.kos} KOs · Max Chain x${(lostState.peakChain || 0) + 1}`;
          lostBtn.style.display = aliveList().length > 0 ? 'inline-block' : 'none';
          if (!wasOn) {
            // Restart slam/flash CSS animations cleanly on fresh loss
            lostEl.classList.remove('on');
            void lostEl.offsetWidth;
            lostEl.classList.add('on');
          }
        } else {
          lostEl.classList.remove('on');
        }
      }
    }

    function renderBoardRecords() {
      const recs = (v && v.records) || [];
      const hide = !recs.length || (v && v.phase === 'lobby');
      const key = hide ? '' : JSON.stringify(recs);
      if (key === lastBoardKey) return;
      lastBoardKey = key;
      boardEl.innerHTML = '';
      if (hide) { boardEl.classList.remove('on'); return; }
      boardEl.classList.add('on');
      boardEl.append(el('div', 'bjBHead', 'Top Scores'));
      for (const r of recs) {
        const row = el('div', 'bjBRow');
        row.append(el('span', '', r.name), el('b', '', fmt(r.win)));
        boardEl.append(row);
      }
    }

    function renderControls() {
      if (!v) { if (lastCtrlKey !== '') { lastCtrlKey = ''; bar.innerHTML = ''; } return; }
      const seated = v.you >= 0;
      const mp = myPlayer();
      const key = [myTokens, seated, v.phase, v.humans >= v.seatsMax, canSpectateNow(), aliveList().length < 2,
        v.round && v.round.canRematch, v.round && v.round.mode, mp && mp.alive, mp && mp.surge >= 100, mp && mp.surgeBars].join('|');
      if (key === lastCtrlKey) return;
      lastCtrlKey = key;
      bar.innerHTML = '';
      bar.append(el('span', 'bjChips', `◆ ${fmt(myTokens)} tokens`));

      if (!seated) {
        bar.append(btn(v.humans >= v.seatsMax ? 'Join Queue' : 'Sit & Play', 'primary', () => send({ op: 'sit' })));
        if (v.phase === 'playing' && canSpectateNow()) {
          bar.append(btn('◀ Prev Player', '', () => cycleSpectate(-1), aliveList().length < 2));
          bar.append(btn('Next Player ▶', '', () => cycleSpectate(1), aliveList().length < 2));
        }
      } else {
        if (v.phase === 'over') {
          bar.append(btn('Rematch', 'primary', () => send({ op: 'move', m: { do: 'start' } }), !(v.round && v.round.canRematch)));
          bar.append(btn('Main Menu', '', () => send({ op: 'move', m: { do: 'menu' } })));
        } else if (v.phase === 'playing' && mp && mp.alive) {
          const ready = mp.surge >= 100 && mp.surgeBars === 0;
          bar.append(btn(mp.surgeBars > 0 ? `SURGE (${mp.surgeBars})` : 'Surge [Shift]', ready ? 'primary' : '', () => send({ op: 'move', m: { do: 'surge' } }), !ready));
          if (v.round && v.round.mode === 'solo') bar.append(btn('End / Menu', '', () => send({ op: 'move', m: { do: 'menu' } })));
        } else if (v.phase === 'playing' && canSpectateNow()) {
          bar.append(btn('◀ Prev Player', '', () => cycleSpectate(-1), aliveList().length < 2));
          bar.append(btn('Next Player ▶', '', () => cycleSpectate(1), aliveList().length < 2));
        }
        bar.append(btn(music.on ? 'Music: On' : 'Music: Off', '', () => { music.toggle(); renderControls(); }));
        bar.append(btn('Stand', '', () => send({ op: 'stand' })));
      }
    }

    function renderHud() {
      if (!v) return;
      const r = v.round;
      const mp = myPlayer();
      const shown = viewedPlayer();
      const seat = mySeat();
      const isSolo = !!(r && r.mode === 'solo');
      const spec = isSpectating();
      holder.classList.toggle('soloMode', isSolo);
      holder.classList.toggle('spectating', spec);

      modeEl.textContent = isSolo ? `Solo Journey · Lv ${r.soloLevel}` : (spec ? 'Spectating Match' : (mode === 'hub' ? `Room Arena · ${v.humans}/${v.seatsMax}` : 'Practice BR'));
      limEl.textContent = isSolo ? 'No bots · Drop on the beat for Surge' : (spec ? 'Click any rival card or use ← → to switch camera' : '6+ tiles or Chains send Static · Clear to Counter');

      phaseTxt.textContent = r ? `${r.phaseName.toUpperCase()} · ${r.bpm} BPM` : 'NEON ABYSS · 104 BPM';
      aliveEl.textContent = isSolo ? `LV ${r.soloLevel}`
        : (v.phase === 'playing' && r ? `${r.alive} / ${r.total} ALIVE` : v.phase === 'countdown' ? 'STARTING' : 'FINISH');

      // Spectator bar details
      if (spec && shown) {
        const alive = aliveList();
        specName.textContent = `SPECTATING ${shown.name.toUpperCase()}`;
        specPrev.disabled = alive.length < 2;
        specNext.disabled = alive.length < 2;
        if (mp && !mp.alive && mp.rank) {
          specRank.style.display = '';
          specRank.textContent = `YOU: #${mp.rank}`;
        } else {
          specRank.style.display = 'none';
        }
      }

      const warnPct = shown ? Math.min(100, (shown.pendingAtk / 10) * 100) : 0;
      warnFill.style.height = `${warnPct}%`;
      const atkMap = activeAttackersFor(shown);
      const atkFrom = shown && shown.pendingFrom && r ? r.players.find((x) => x.id === shown.pendingFrom) : null;
      warnTxt.textContent = shown && shown.pendingAtk > 0
        ? `⚠ DANGER +${shown.pendingAtk}${atkFrom ? ` from ${atkFrom.name}` : ''}\n${spec ? 'Incoming Static!' : 'Clear to counter!'}`
        : 'No threat';
      holder.classList.toggle('warn', !!(shown && shown.pendingAtk > 0));
      holder.classList.toggle('underAtk', !!(shown && shown.alive && (shown.pendingAtk > 0 || atkMap.size > 0)));

      const surgePct = shown ? (shown.surgeBars > 0 ? 100 : Math.min(100, shown.surge)) : 0;
      surgeFill.style.width = `${surgePct}%`;
      surgeTxt.textContent = shown
        ? (shown.surgeBars > 0 ? `ACTIVE · ${shown.surgeBars} BAR${shown.surgeBars > 1 ? 'S' : ''}` : (shown.surge >= 100 ? (spec ? 'SURGE READY' : 'READY [SHIFT]') : `${shown.surge}%`))
        : '0%';
      holder.classList.toggle('surge', !!(shown && shown.surgeBars > 0));
      holder.classList.toggle('surgeReady', !!(shown && shown.surge >= 100 && shown.surgeBars === 0));
      holder.classList.toggle('dissonant', !!(shown && shown.dissonant));
      if (shown && shown.dissonant) surgeTxt.textContent = 'DISSONANT · ON BEAT!';

      let inDanger = false;
      if (shown && shown.alive && v.phase === 'playing') {
        const bCheck = shown === mp ? local.lastBoard : unpackBoard(shown.board);
        for (let i = 0; i < COLS * 3; i++) if (bCheck[i]) { inDanger = true; break; }
      }
      holder.classList.toggle('danger', inDanger);

      stScore.textContent = fmt(shown ? shown.score : 0);
      stSpeed.textContent = shown && shown.speedMult ? `${shown.speedMult.toFixed(1)}x` : '1.0x';
      stBeat.textContent = shown && shown.beatStreak ? `♪ x${shown.beatStreak}` : '—';
      stChain.textContent = shown && shown.peakChain ? `x${shown.peakChain + 1}` : '—';
      stKos.textContent = String(shown ? shown.kos : 0);

      const curTgt = (mp && mp.target) || (seat && seat.target) || 'ring';
      for (const [k, b] of tgtBtns) b.classList.toggle('on', k === curTgt);
    }

    let nextDraw = 0;
    function loop(ts) {
      if (!holder.classList.contains('on') || !v || (window.driftFrame && window.driftFrame.covered())) { raf = 0; return; }
      raf = requestAnimationFrame(loop);
      const fps = window.driftFrame ? window.driftFrame.fps() : 60, iv = 1000 / Math.max(15, fps);
      if (ts < nextDraw - 2) return;
      nextDraw = ts - nextDraw > iv ? ts + iv : nextDraw + iv;
      const dt = lastFrame ? Math.min(0.1, (ts - lastFrame) / 1000) : 0.016;
      lastFrame = ts;
      // Auto-transition from "YOU LOST" slam banner into live Spectating after 3.4s if match is still running
      if (isLostBannerUp() && lostState) {
        const leftMs = 3400 - (performance.now() - lostState.at);
        if (aliveList().length > 0) {
          if (leftMs <= 0) { enterSpectate(); }
          else { lostHint.textContent = `Spectating match in ${Math.ceil(leftMs / 1000)}s… (or click button)`; }
        } else {
          lostHint.textContent = '';
        }
      }
      draw3DBg(ts, dt);
      if (v.phase !== 'lobby') {
        drawWell(ts, dt);
        drawSidePieces(ts * 0.001);
        drawFxOverlay(dt);
      } else {
        fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
      }
    }
    function startLoop() { if (!raf && !(window.driftFrame && window.driftFrame.covered())) { lastFrame = 0; nextDraw = 0; raf = requestAnimationFrame(loop); } }
    if (window.driftFrame && window.driftFrame.onUncover) window.driftFrame.onUncover(() => { if (holder.classList.contains('on') && v) startLoop(); });

    return {
      display({ driver: key, mirrored: multi, pose }, ownKey) {
        driver = ownKey === key;
        mirrored = multi;
        if (driver) return;
        local.moveDir = 0;
        if (!pose || local.roundN !== pose.roundN || local.activeIdx !== pose.activeIdx) return;
        const { col, rot, y, softDrop, lastActionSpin, lockMs } = pose;
        Object.assign(local, { col, rot, y, softDrop, lastActionSpin, lockMs });
      },
      view(nv, m) {
        v = nv; mode = m || '';
        if (!v) {
          local.activeIdx = -1; local.moveDir = 0; local.softDrop = false;
          if (raf) { cancelAnimationFrame(raf); raf = 0; }
          music.reset();
          lastFeedKey = ''; lastBoardKey = ''; lastCtrlKey = '';
          bgIntensity = 0; bgSpeed = 1; lastBgBeat = -1;
          gridBolts.length = 0; bgShapes.length = 0; beatWaves.length = 0; shockwaves.length = 0;
          lostState = null; spectateId = null; local.wasAlive = false;
          lampEl.style.opacity = '0';
          lostEl.classList.remove('on');
          holder.classList.remove('on', 'live', 'warn', 'underAtk', 'spectating', 'surge', 'surgeReady', 'danger', 'inMenu', 'soloMode');
          return;
        }
        off = v.now - Date.now();
        holder.classList.add('on');
        holder.classList.toggle('live', v.you >= 0);
        syncLocalState();
        renderHud();
        renderMenuAndOverlay();
        renderRivals();
        renderCombatFeed();
        renderBoardRecords();
        renderControls();
        startLoop();
      },
      note(text) {
        noteEl.textContent = text || '';
        noteEl.classList.toggle('on', !!text);
        clearTimeout(noteTimer);
        if (text) noteTimer = setTimeout(() => noteEl.classList.remove('on'), 2800);
      },
      colors(c) {
        if (!c) return;
        if (c.colorOf) colorOf = c.colorOf;
        if (c.self) selfColor = c.self;
        if (c.vars) {
          for (const [k, val] of Object.entries(c.vars)) holder.style.setProperty(k, val);
          look = {
            acc: c.vars['--bjAccent'] || look.acc,
            hi: c.vars['--bjHi'] || look.hi,
            lamp: c.vars['--bjLamp'] || look.lamp,
            dark: c.vars['--bjDark'] || look.dark,
          };
        }
        if (v) renderRivals();
      },
      box() {
        const r = well.getBoundingClientRect();
        return { l: r.left, t: r.top, w: r.width, h: r.height };
      },
      tokens(n) {
        myTokens = +n || 0;
        if (v) renderControls();
      },
    };
  };
})();
