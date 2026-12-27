// Drift — Pulse, the rules (docs/plans/pulse.md). A free-to-play synesthetic Beat-Sweep puzzle game & battle royale
// for Drift hubs (2–16 players), Solo Endless Journey (0 bots), and Solo vs Bots practice. Pure Node: no Electron, no DOM,
// no timers. main.js (alone) or hub.js (at a hub) calls tick() every tickMs (100 ms) and sends view(id) when version changes.
//
// Anti-spam, high-skill copyright-safe mechanics:
// - 12x14 playfield, 6 distinct Chord archetypes: 2-cell Duo, 3-cell Bar, 3-cell Corner, 2x2 Quad, 5-cell Plus (+), 5-cell U-Cradle.
// - 4 vivid neon polarities (1=Cyan Plasma, 2=Magenta Volt, 3=Emerald Pulse, 4=Solar Amber) + Static Crystals (5) + Prism Wild (6) + Nova Core (7).
// - RIGID piece landing: pieces lock as solid silhouettes (overhangs stay suspended until you clear beneath them), so shape
//   fit & rotation matter and random spamming builds fatal towers instead of auto-clearing.
// - Strict Priming rule: a cluster is Primed only when it forms a solid 2x2 square OR 5+ orthogonally connected matching tiles.
// - Localized post-clear collapse: when the Pulse Wave detonates a cluster, only columns that lost cells collapse, rewarding
//   deliberate overhang cascade traps without magically healing unrelated spam holes.
// - Rhythm-driven rewards: On-Beat drops build Beat Streak, charge Surge (+8%), and earn bonus Prism/Nova catalysts at streak 3+.
//   Mindless rapid off-beat spamming triggers Dissonance (drains Surge, 0 attack generation).
// - Free-to-play: winning a multiplayer round (>= 2 human entrants) awards 1 Scene Token.

const { createSeats } = require('./table-seats');

const COLS = 12, ROWS = 14;
const PHASES = [
  { name: 'Neon Abyss',   bpm: 104, fallMs: 780, sweepMs: 4615, atkMult: 1.0 },
  { name: 'Prism Aurora', bpm: 116, fallMs: 610, sweepMs: 4138, atkMult: 1.25 },
  { name: 'Solar Flare',  bpm: 128, fallMs: 460, sweepMs: 3750, atkMult: 1.5 },
  { name: 'Hypernova',    bpm: 142, fallMs: 340, sweepMs: 3380, atkMult: 2.0 },
];
const TARGETS = new Set(['ring', 'crown', 'echo', 'nova']);
const MODES = new Set(['solo', 'bots', 'multi']);
const BOT_NAMES = ['Mochi', 'Lumi', 'Vega', 'Echo', 'Kiko', 'Orion', 'Sora', 'Nyx', 'Taro', 'Zuzu', 'Pip', 'Yuki', 'Boba', 'Rumi', 'Hana'];

// Cell values (3 bits/cell -> 0..7):
// 0 = empty, 1 = Cyan Plasma, 2 = Magenta Volt, 3 = Emerald Pulse, 4 = Solar Amber, 5 = Static Crystal, 6 = Prism Wild, 7 = Nova Core
const CELL_EMPTY = 0, CELL_A = 1, CELL_B = 2, CELL_C = 3, CELL_D = 4, CELL_STATIC = 5, CELL_WILD = 6, CELL_NOVA = 7;
const POLARITIES = [CELL_A, CELL_B, CELL_C, CELL_D];
// Shared wall-kick offsets (dx, dy) for CW/CCW rotations (includes downward/diagonal tuck kicks!)
const KICKS = [[0, 0], [-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1], [0, -1], [-2, 0], [2, 0]];

const RULES = {
  seats: 16,
  cols: COLS,
  rows: ROWS,
  start: 0,
  phaseMs: 45000,
  soloPhaseCells: 36,
  baseFallMs: 560,        // crisp starting gravity (ms/row), ramps down to minFallMs with time & score
  minFallMs: 85,          // peak arcade gravity (~11.8 rows/sec, balanced by 520 ms Lock Delay)
  lockDelayMs: 520,       // time piece may slide/spin on ground before locking
  maxLockResets: 10,      // move/rotate resets allowed during Lock Delay
  surgeMax: 100,
  surgeSweeps: 2,
  surgePerCell: 4,
  beatWindowMs: 135,      // +/- ms around a quarter-note beat for Beat Sync
  minDropMs: 220,         // prevents mindless spacebar macro-mashing while keeping crisp play
  spamWindowMs: 460,      // rapid off-beat drops faster than this accumulate Dissonance
  maxIdleMs: 15000,
  defaultBots: 3,
};
const TIMES = {
  countdown: 3000,
  over: 10000,
  rematchWait: 1800,
};

function hash32(seed, idx) {
  let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(idx + 1, 0xc2b2ae35)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// 6 varied, copyright-safe Chord templates
const SHAPES = [
  { kind: 'duo',     pts: [[0, 0], [1, 0]] },
  { kind: 'bar3',    pts: [[0, 0], [1, 0], [2, 0]] },
  { kind: 'corner3', pts: [[0, 0], [0, 1], [1, 1]] },
  { kind: 'quad',    pts: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  { kind: 'plus5',   pts: [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] },
  { kind: 'u5',      pts: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]] },
];

// Deterministic Chord for (seed, idx, bonusSpecial): { kind, special, cells: [{ x, y, c }] }
// bonusSpecial ('wild' | 'nova' | '') is awarded when a player earns a Beat Streak reward!
function pieceAt(seed, idx, bonusSpecial = '') {
  const h1 = hash32(seed, idx * 3);
  const h2 = hash32(seed, idx * 3 + 1);
  const h3 = hash32(seed, idx * 3 + 2);
  const roll = h1 % 100;
  let sIdx;
  if (roll < 18) sIdx = 0;         // duo (18%) - tight gap filler
  else if (roll < 38) sIdx = 1;    // bar3 (20%) - horizontal/vertical bridge
  else if (roll < 60) sIdx = 2;    // corner3 (22%) - step interlock
  else if (roll < 80) sIdx = 3;    // quad (20%) - 2x2 block
  else if (roll < 90) sIdx = 4;    // plus5 (10%) - 5-cell Cross
  else sIdx = 5;                   // u5 (10%) - 5-cell U-Cradle

  const shape = SHAPES[sIdx];
  // Pick 3 distinct polarities uniformly from the 4 neon colors
  const iA = h2 & 3;
  const iB = (iA + 1 + ((h2 >>> 2) % 3)) % 4;
  const rem = POLARITIES.filter((_, i) => i !== iA && i !== iB);
  const cA = POLARITIES[iA];
  const cB = POLARITIES[iB];
  const cC = rem[(h2 >>> 4) & 1];
  const n = shape.pts.length;
  const pat = (h2 >>> 5) % 100;
  let colors;
  if (n === 2) {
    colors = pat < 38 ? [cA, cA] : [cA, cB];
  } else if (n === 3) {
    if (pat < 18) colors = [cA, cA, cA];
    else if (pat < 58) colors = [cA, cA, cB];
    else if (pat < 84) colors = [cA, cB, cB];
    else colors = [cA, cB, cC];
  } else if (n === 4) {
    if (pat < 8) colors = [cA, cA, cA, cA];
    else if (pat < 40) colors = [cA, cA, cB, cB];
    else if (pat < 70) colors = [cA, cB, cA, cB];
    else if (pat < 88) colors = [cA, cA, cB, cC];
    else colors = [cA, cB, cB, cA];
  } else {
    // 5-cell shapes always use 2–3 colors so they don't hand out instant free 5-clears!
    if (pat < 36) colors = [cA, cB, cA, cB, cA];
    else if (pat < 68) colors = [cA, cA, cB, cB, cA];
    else colors = [cA, cB, cC, cB, cA];
  }

  // Catalysts are rarer naturally (~every 14 pieces) OR directly earned via Beat Streak!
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

  return {
    kind: shape.kind,
    special,
    cells: shape.pts.map(([x, y], i) => ({ x, y, c: colors[i] })),
  };
}

function rotatePiece(piece, rot) {
  const r = ((rot % 4) + 4) % 4;
  let pts = piece.cells.map((p) => {
    let x = p.x, y = p.y;
    for (let k = 0; k < r; k++) { const nx = -y; y = x; x = nx; }
    return { x, y, c: p.c };
  });
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
  }
  pts = pts.map((p) => {
    const x = p.x - minX, y = p.y - minY;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    return { x, y, c: p.c };
  });
  return { kind: piece.kind, special: piece.special || '', w: maxX + 1, h: maxY + 1, cells: pts };
}

// Pack 12x14 Uint8Array (3 bits/cell -> 63 bytes -> 84 base64 chars)
function packBoard(board) {
  const bytes = Buffer.alloc(Math.ceil((board.length * 3) / 8));
  for (let i = 0; i < board.length; i++) {
    const val = board[i] & 7;
    const bit = i * 3;
    const byteIdx = bit >> 3;
    const shift = bit & 7;
    bytes[byteIdx] |= (val << shift) & 0xff;
    if (shift > 5) bytes[byteIdx + 1] |= val >> (8 - shift);
  }
  return bytes.toString('base64');
}

function unpackBoard(b64) {
  const bytes = Buffer.from(b64, 'base64');
  const out = new Uint8Array(COLS * ROWS);
  for (let i = 0; i < out.length; i++) {
    const bit = i * 3;
    const byteIdx = bit >> 3;
    const shift = bit & 7;
    let val = (bytes[byteIdx] >> shift) & 7;
    if (shift > 5) val |= ((bytes[byteIdx + 1] || 0) << (8 - shift)) & 7;
    out[i] = val & 7;
  }
  return out;
}

// Localized column collapse: only collapses columns in `colsSet` (or all columns if omitted)
function applyGravity(board, colsSet) {
  let moved = false;
  for (let c = 0; c < COLS; c++) {
    if (colsSet && !colsSet.has(c)) continue;
    let write = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      const v = board[r * COLS + c];
      if (v !== 0) {
        if (write !== r) {
          board[write * COLS + c] = v;
          board[r * COLS + c] = 0;
          moved = true;
        }
        write--;
      }
    }
  }
  return moved;
}

// Check if rotated piece fits cleanly at (col, topRow) with no overlap
function fitsAt(board, rotated, col, topRow) {
  if (col < 0 || col + rotated.w > COLS || topRow < -4 || topRow + rotated.h > ROWS) return false;
  for (const cell of rotated.cells) {
    if (topRow + cell.y >= 0 && board[(topRow + cell.y) * COLS + (col + cell.x)] !== 0) return false;
  }
  return true;
}

// Rigid landing check: returns lowest valid top-row `landRow` (0..ROWS-h) or -1 if blocked/overflow
function findRigidLandRow(board, rotated, col) {
  if (col < 0 || col + rotated.w > COLS) return -2;
  let landRow = -rotated.h;
  for (let top = landRow + 1; top <= ROWS - rotated.h; top++) {
    if (!fitsAt(board, rotated, col, top)) break;
    landRow = top;
  }
  return landRow < 0 ? -1 : landRow;
}

// Fast BFS reachability check (<0.05 ms on 12x14) verifying a tucked/spun (targetCol, targetRow, targetRot)
// is legally reachable from the top spawn via left/right/down + CW/CCW wall-kicks (prevents teleport cheats).
function isPlacementReachable(board, piece, targetCol, targetRow, targetRot) {
  const rots = [0, 1, 2, 3].map((r) => rotatePiece(piece, r));
  const tRot = ((targetRot % 4) + 4) % 4;
  const targetRp = rots[tRot];
  if (!fitsAt(board, targetRp, targetCol, targetRow)) return false;
  // Must rest on ground or another tile (cannot lock floating in midair)
  if (fitsAt(board, targetRp, targetCol, targetRow + 1)) return false;

  const spawnCol = Math.floor((COLS - rots[0].w) / 2);
  const visited = new Uint8Array(COLS * (ROWS + 4) * 4);
  const q = [];
  const push = (c, r, rot) => {
    const k = ((r + 4) * COLS + c) * 4 + rot;
    if (visited[k]) return;
    visited[k] = 1;
    q.push(c, r, rot);
  };
  if (fitsAt(board, rots[0], spawnCol, -rots[0].h)) push(spawnCol, -rots[0].h, 0);
  // Also allow spawning shifted if spawnCol was partially crowded at row 0
  for (let c = 0; c <= COLS - rots[0].w; c++) {
    if (fitsAt(board, rots[0], c, -rots[0].h)) push(c, -rots[0].h, 0);
  }

  for (let head = 0; head < q.length; head += 3) {
    const c = q[head], r = q[head + 1], rot = q[head + 2];
    if (c === targetCol && r === targetRow && rot === tRot) return true;
    const rp = rots[rot];
    if (fitsAt(board, rp, c - 1, r)) push(c - 1, r, rot);
    if (fitsAt(board, rp, c + 1, r)) push(c + 1, r, rot);
    if (fitsAt(board, rp, c, r + 1)) push(c, r + 1, rot);
    for (const dRot of [1, 3]) {
      const nr = (rot + dRot) % 4;
      const nrp = rots[nr];
      for (const [dx, dy] of KICKS) {
        if (fitsAt(board, nrp, c + dx, r + dy)) { push(c + dx, r + dy, nr); break; }
      }
    }
  }
  return false;
}

// Compute dynamic arcade gravity (ms/row) from elapsed round time, player score, and musical phase
function calcFallMs(score, elapsedMs, phaseIdx, R = RULES) {
  const timeDrop = Math.min(240, Math.floor(Math.max(0, elapsedMs) / 15000) * 28);
  const scoreDrop = Math.min(240, Math.floor(Math.max(0, score) / 1000) * 24);
  const phaseDrop = Math.max(0, phaseIdx) * 32;
  return Math.max(R.minFallMs, Math.round(R.baseFallMs - timeDrop - scoreDrop - phaseDrop));
}

// Drop a rotated piece RIGIDLY into column `col` (or place at tucked `explicitRow`). Returns { ok, overflow, landRow, phaseSpin }.
function dropOntoBoard(board, rotated, col, explicitRow, rawPiece, rotIdx) {
  const straightRow = findRigidLandRow(board, rotated, col);
  if (straightRow === -2) return { ok: false, overflow: false, landRow: -1, phaseSpin: false };

  let landRow = straightRow;
  let phaseSpin = false;
  if (Number.isInteger(explicitRow) && explicitRow >= 0 && explicitRow !== straightRow) {
    if (rawPiece && isPlacementReachable(board, rawPiece, col, explicitRow, rotIdx)) {
      landRow = explicitRow;
      // Tucked or spun underneath an overhang where a straight drop couldn't reach!
      if (landRow > straightRow || !fitsAt(board, rotated, col, landRow - 1)) phaseSpin = true;
    }
  } else if (landRow >= 0 && !fitsAt(board, rotated, col, landRow - 1) && landRow > 0) {
    // Tightly wedged under an overhang even at straightRow (e.g. rotated into a ceiling notch)
    phaseSpin = true;
  }

  if (landRow < 0) return { ok: true, overflow: true, landRow: -1, phaseSpin: false };
  for (const cell of rotated.cells) {
    board[(landRow + cell.y) * COLS + (col + cell.x)] = cell.c;
  }
  return { ok: true, overflow: false, landRow, phaseSpin };
}

const matchesPolarity = (val, pol) => val === pol || val === CELL_WILD || val === CELL_NOVA;

// Check if a connected component contains at least one solid 2x2 square
function contains2x2(cellSet) {
  for (const idx of cellSet) {
    const r = (idx / COLS) | 0, c = idx % COLS;
    if (r + 1 < ROWS && c + 1 < COLS
      && cellSet.has(idx + 1)
      && cellSet.has(idx + COLS)
      && cellSet.has(idx + COLS + 1)) {
      return true;
    }
  }
  return false;
}

// Strict Priming rule: a connected same-polarity group (with Wild/Nova bridges) is Primed ONLY if:
//   - size >= 5 (a deliberate 5+ cluster), OR
//   - size >= 4 AND contains a solid 2x2 square!
// This kills accidental 4-cell random squiggle percolation while keeping 2x2 squares & 5+ chains super rewarding.
function findClusters(board) {
  const raw = [];
  for (const pol of POLARITIES) {
    const seen = new Uint8Array(COLS * ROWS);
    const q = [];
    for (let i = 0; i < board.length; i++) {
      if (seen[i] || !matchesPolarity(board[i], pol)) continue;
      seen[i] = 1; q.length = 0; q.push(i);
      const cells = [];
      let hasBase = false;
      while (q.length) {
        const cur = q.pop();
        cells.push(cur);
        if (board[cur] === pol) hasBase = true;
        const r = (cur / COLS) | 0, c = cur % COLS;
        if (r > 0) { const n = cur - COLS; if (!seen[n] && matchesPolarity(board[n], pol)) { seen[n] = 1; q.push(n); } }
        if (r + 1 < ROWS) { const n = cur + COLS; if (!seen[n] && matchesPolarity(board[n], pol)) { seen[n] = 1; q.push(n); } }
        if (c > 0) { const n = cur - 1; if (!seen[n] && matchesPolarity(board[n], pol)) { seen[n] = 1; q.push(n); } }
        if (c + 1 < COLS) { const n = cur + 1; if (!seen[n] && matchesPolarity(board[n], pol)) { seen[n] = 1; q.push(n); } }
      }
      if (hasBase && cells.length >= 4) {
        const set = new Set(cells);
        if (cells.length >= 5 || contains2x2(set)) raw.push(set);
      }
    }
  }
  // Merge overlapping clusters bridged by a Prism Wild or Nova Core
  const merged = [];
  for (const set of raw) {
    const overlapping = [];
    for (let i = merged.length - 1; i >= 0; i--) {
      let hit = false;
      for (const idx of set) if (merged[i].has(idx)) { hit = true; break; }
      if (hit) overlapping.push(merged.splice(i, 1)[0]);
    }
    for (const o of overlapping) for (const idx of o) set.add(idx);
    merged.push(set);
  }
  return merged.map((set) => {
    const cells = [...set];
    let minCol = COLS, maxCol = -1, hasNova = false, hasWild = false;
    for (const idx of cells) {
      const c = idx % COLS;
      if (c < minCol) minCol = c;
      if (c > maxCol) maxCol = c;
      if (board[idx] === CELL_NOVA) hasNova = true;
      if (board[idx] === CELL_WILD) hasWild = true;
    }
    return { cells, minCol, maxCol, hasNova, hasWild };
  });
}

// Sweep column `col`: detonate primed clusters whose maxCol === col, trigger Nova 3x3 blasts, shatter adjacent Static,
// and collapse ONLY the affected columns so overhangs elsewhere don't heal for free.
function sweepColumn(board, col) {
  let totalCleared = 0, staticCleared = 0, clustersHit = 0, chains = 0, novaBlasts = 0;
  for (let pass = 0; pass < 4; pass++) {
    const clusters = findClusters(board).filter((cl) => cl.maxCol === col);
    if (!clusters.length) break;
    if (pass > 0) chains++;
    const toClear = new Set();
    const novas = [];
    for (const cl of clusters) {
      clustersHit++;
      for (const idx of cl.cells) {
        toClear.add(idx);
        if (board[idx] === CELL_NOVA) novas.push(idx);
      }
    }
    for (const nIdx of novas) {
      novaBlasts++;
      const nr = (nIdx / COLS) | 0, nc = nIdx % COLS;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const r = nr + dr, c = nc + dc;
          if (r >= 0 && r < ROWS && c >= 0 && c < COLS) {
            const bi = r * COLS + c;
            if (board[bi] !== 0) toClear.add(bi);
          }
        }
      }
    }
    const statics = new Set();
    for (const idx of toClear) {
      const r = (idx / COLS) | 0, c = idx % COLS;
      if (r > 0 && board[idx - COLS] === CELL_STATIC) statics.add(idx - COLS);
      if (r + 1 < ROWS && board[idx + COLS] === CELL_STATIC) statics.add(idx + COLS);
      if (c > 0 && board[idx - 1] === CELL_STATIC) statics.add(idx - 1);
      if (c + 1 < COLS && board[idx + 1] === CELL_STATIC) statics.add(idx + 1);
    }
    const touchedCols = new Set();
    for (const idx of toClear) {
      touchedCols.add(idx % COLS);
      if (board[idx] === CELL_STATIC) staticCleared++;
      else if (board[idx] !== 0) totalCleared++;
      board[idx] = 0;
    }
    for (const idx of statics) {
      touchedCols.add(idx % COLS);
      if (board[idx] === CELL_STATIC) { board[idx] = 0; staticCleared++; }
    }
    applyGravity(board, touchedCols);
  }
  return { totalCleared, staticCleared, clustersHit, chains, novaBlasts };
}

// Drop Static Crystals rigidly onto the top of random columns
function dropStatic(board, count, rand) {
  let overflow = false;
  for (let i = 0; i < count; i++) {
    const c = rand(COLS);
    let topOcc = ROWS;
    for (let r = 0; r < ROWS; r++) {
      if (board[r * COLS + c] !== 0) { topOcc = r; break; }
    }
    if (topOcc <= 0) { overflow = true; continue; }
    board[(topOcc - 1) * COLS + c] = CELL_STATIC;
  }
  return { overflow };
}

// Heuristic for AI bots under rigid placement + 4 colors (penalizes overhangs/holes strongly!)
function chooseBotDrop(board, piece, rand) {
  let best = { col: 0, rot: 0, score: -1e9 };
  for (let rot = 0; rot < 4; rot++) {
    const rp = rotatePiece(piece, rot);
    for (let col = 0; col <= COLS - rp.w; col++) {
      const copy = new Uint8Array(board);
      const res = dropOntoBoard(copy, rp, col);
      if (!res.ok) continue;
      let sc = res.overflow ? -5000 : 0;
      const clusters = findClusters(copy);
      for (const cl of clusters) sc += cl.cells.length * 20 + 30 + (cl.hasNova ? 40 : 0);
      let holes = 0, maxH = 0;
      for (let c = 0; c < COLS; c++) {
        let seenTop = false, h = 0;
        for (let r = 0; r < ROWS; r++) {
          const v = copy[r * COLS + c];
          if (v !== 0) {
            if (!seenTop) { seenTop = true; h = ROWS - r; }
            if (POLARITIES.includes(v)) {
              if (c + 1 < COLS && matchesPolarity(copy[r * COLS + c + 1], v)) sc += 3.5;
              if (r + 1 < ROWS && matchesPolarity(copy[(r + 1) * COLS + c], v)) sc += 3.5;
            }
          } else if (seenTop) {
            holes++;
          }
        }
        if (h > maxH) maxH = h;
        sc -= h * h * 0.55;
      }
      sc -= holes * 16 + maxH * 4;
      sc += rand(9) - 4;
      if (sc > best.score) best = { col, rot, score: sc };
    }
  }
  return { col: best.col, rot: best.rot };
}

function createTable(opts = {}) {
  const T = { ...TIMES, ...(opts.times || {}) };
  const R = { ...RULES, ...(opts.rules || {}) };
  const fillTarget = Math.max(0, Math.min(R.seats, Number.isFinite(+opts.fill) ? +opts.fill : 0));

  let phase = 'lobby';
  let roundNum = 0;
  let round = null;
  let botGoal = fillTarget >= 4 ? 3 : 0;
  let lastTickAt = 0;
  let eventSeq = 0;

  const places = createSeats({ now: opts.now, rand: opts.rand }, {
    count: R.seats,
    start: 0,
    outs: false,
    unqueue: true,
    renameChanges: true,
    fresh: (s) => Object.assign(s, { left: false, target: 'ring', wins: 0, best: 0 }),
    leaving: (s) => {
      if (round && (phase === 'countdown' || phase === 'playing')) {
        const p = round.players.get(s.id);
        if (p && p.alive) eliminate(p, null, 'left');
      }
      return true;
    },
    freed: () => {
      if (!seatedCount() && phase !== 'lobby') resetToLobby();
    },
  });
  const { now, rand, seats, watchers, tokens, changed, seatOf, sit, leave } = places;

  const seatedHumans = () => seats.filter(Boolean);
  const seatedCount = () => seatedHumans().length;

  function makePlayer(id, name, bot, seatIdx) {
    return {
      id, name, bot: !!bot, seatIdx,
      board: new Uint8Array(COLS * ROWS),
      pieceIdx: 0,
      holdIdx: -1,
      holdBonus: '',
      usedHold: false,
      activeIdx: 0,
      activeBonus: '',       // 'wild' | 'nova' earned by hitting a 3x Beat Streak!
      nextBonus: '',         // queued bonus catalyst for next spawned piece
      alive: true,
      rank: 0,
      koBy: null,
      koReason: '',
      kos: 0,
      score: 0,
      cleared: 0,
      peakChain: 0,
      beatStreak: 0,
      peakBeat: 0,
      spamCount: 0,          // consecutive rapid off-beat drops (triggers Dissonance at >= 3)
      dissonant: false,
      target: 'ring',
      lastAttacker: null,
      surge: 0,
      surgeBars: 0,
      surgeBank: 0,
      pendingAtk: 0,
      pendingFrom: null,
      pendingReason: '',
      sweepCleared: 0,
      sweepClusters: 0,
      sweepChains: 0,
      sweepNovas: 0,
      sweepSpins: 0,
      lastDropAt: 0,
      pieceAtTime: 0,
      nextBotAt: 0,
      gotToken: false,
      evDrop: 0, evSweep: 0, evChain: 0, evAttack: 0, evSurge: 0, evKo: 0, evBeat: 0, evCounter: 0, evSpam: 0, evSpin: 0,
    };
  }

  function resetToLobby() {
    phase = 'lobby';
    round = null;
    changed();
  }

  function effectiveBotCount(humanCount) {
    const maxBots = Math.max(0, R.seats - humanCount);
    if (humanCount === 1) return Math.min(maxBots, Math.max(1, botGoal || R.defaultBots));
    return Math.min(maxBots, botGoal);
  }

  function startRound(reqMode) {
    const humans = seatedHumans();
    if (!humans.length) return { error: 'Sit down first.' };
    const mode = MODES.has(reqMode) ? reqMode : (humans.length >= 2 ? 'multi' : 'bots');
    if (mode === 'solo' && humans.length > 1) return { error: 'Solo Journey is for 1 seated player.' };

    let nBots = 0;
    if (mode === 'bots') nBots = Math.min(R.seats - humans.length, Math.max(1, botGoal || R.defaultBots));
    else if (mode === 'multi') nBots = humans.length >= 2 ? Math.min(R.seats - humans.length, botGoal) : Math.min(R.seats - 1, Math.max(1, botGoal || R.defaultBots));
    if (mode !== 'solo' && humans.length + nBots < 2) return { error: 'Need at least 2 players (or choose Solo Journey).' };

    roundNum++;
    const t = now();
    const seed = ((rand(0x7fffffff) ^ (roundNum * 2654435761)) >>> 0) || 1;
    const players = new Map();
    const order = [];
    for (let i = 0; i < seats.length; i++) {
      const s = seats[i];
      if (!s) continue;
      const p = makePlayer(s.id, s.name, false, i);
      p.target = TARGETS.has(s.target) ? s.target : 'ring';
      players.set(p.id, p);
      order.push(p.id);
    }
    const usedNames = new Set(humans.map((h) => h.name.toLowerCase()));
    for (let b = 0; b < nBots; b++) {
      let bName = BOT_NAMES[b % BOT_NAMES.length];
      if (usedNames.has(bName.toLowerCase())) bName = `${bName} ${b + 1}`;
      usedNames.add(bName.toLowerCase());
      const id = `bot-${b + 1}`;
      const p = makePlayer(id, bName, true, -1);
      players.set(id, p);
      order.push(id);
    }
    phase = 'countdown';
    round = {
      n: roundNum,
      mode,
      seed,
      humanEntrants: humans.length,
      startedAt: t,
      playAt: t + T.countdown,
      overAt: 0,
      until: t + T.countdown,
      phaseIdx: 0,
      soloLevel: 1,
      sweepX: 0,
      sweepCol: 0,
      sweepBar: 0,
      players,
      order,
      eliminated: [],
      winner: null,
      recentAttacks: [],
      standings: [],
    };
    lastTickAt = t;
    changed();
    return { ok: true };
  }

  function beginPlay(t) {
    phase = 'playing';
    round.playAt = t;
    round.phaseIdx = 0;
    round.sweepX = 0;
    round.sweepCol = 0;
    round.sweepBar = 0;
    lastTickAt = t;
    for (const p of round.players.values()) {
      p.pieceAtTime = t;
      p.lastDropAt = t - R.minDropMs;
      if (p.bot) p.nextBotAt = t + 850 + rand(950);
    }
    changed();
  }

  function alivePlayers() {
    if (!round) return [];
    const out = [];
    for (const id of round.order) {
      const p = round.players.get(id);
      if (p && p.alive) out.push(p);
    }
    return out;
  }

  function pickTargets(attacker) {
    const rivals = alivePlayers().filter((p) => p.id !== attacker.id);
    if (!rivals.length) return [];
    if (attacker.target === 'nova') return rivals;
    if (attacker.target === 'crown') {
      let best = rivals[0];
      for (const r of rivals) if (r.score > best.score || (r.score === best.score && r.kos > best.kos)) best = r;
      return [best];
    }
    if (attacker.target === 'echo' && attacker.lastAttacker) {
      const src = round.players.get(attacker.lastAttacker);
      if (src && src.alive && src.id !== attacker.id) return [src];
    }
    const aliveIds = alivePlayers().map((p) => p.id);
    const idx = aliveIds.indexOf(attacker.id);
    if (idx < 0 || aliveIds.length < 2) return [rivals[0]];
    const dir = (round.sweepBar % 2 === 0) ? 1 : -1;
    const nextId = aliveIds[(idx + dir + aliveIds.length) % aliveIds.length];
    return [round.players.get(nextId)];
  }

  function pushCombatEvent(ev) {
    round.recentAttacks.push(ev);
    if (round.recentAttacks.length > 18) round.recentAttacks.splice(0, round.recentAttacks.length - 18);
  }

  function dispatchAttack(attacker, amount, reason, t) {
    if (amount <= 0 || round.mode === 'solo') return;
    const targets = pickTargets(attacker);
    if (!targets.length) return;
    const isNova = attacker.target === 'nova' && targets.length > 1;
    const perTarget = isNova ? Math.max(1, Math.floor((amount * 1.4) / targets.length)) : amount;
    for (const tgt of targets) {
      if (!tgt.alive) continue;
      if (tgt.surgeBars > 0) {
        pushCombatEvent({ seq: ++eventSeq, kind: 'shield', from: attacker.id, fromName: attacker.name, to: tgt.id, toName: tgt.name, amt: perTarget, reason: 'Surge Shield', at: t });
        continue;
      }
      tgt.pendingAtk = Math.min(24, tgt.pendingAtk + perTarget);
      tgt.pendingFrom = attacker.id;
      tgt.pendingReason = reason;
      tgt.lastAttacker = attacker.id;
      tgt.evAttack = ++eventSeq;
      pushCombatEvent({ seq: eventSeq, kind: 'attack', from: attacker.id, fromName: attacker.name, to: tgt.id, toName: tgt.name, amt: perTarget, reason, at: t });
    }
  }

  function eliminate(p, killerId, reason) {
    if (!p.alive) return;
    p.alive = false;
    p.koBy = killerId || null;
    p.koReason = reason || 'top';
    p.evKo = ++eventSeq;
    const remaining = alivePlayers().length;
    p.rank = round.mode === 'solo' ? 1 : remaining + 1;
    round.eliminated.push({ id: p.id, name: p.name, bot: p.bot, rank: p.rank, score: p.score, kos: p.kos, peakChain: p.peakChain, reason: reason || 'top' });
    if (killerId && killerId !== p.id) {
      const k = round.players.get(killerId);
      if (k) {
        k.kos++;
        k.score += 500;
        k.surge = Math.min(R.surgeMax, k.surge + 25);
        pushCombatEvent({ seq: ++eventSeq, kind: 'ko', from: k.id, fromName: k.name, to: p.id, toName: p.name, amt: 0, reason: 'K.O.!', at: now() });
      }
    }
    if (round.mode === 'solo' ? remaining === 0 : remaining <= 1) finishRound(now());
  }

  function finishRound(t) {
    if (phase === 'over') return;
    phase = 'over';
    round.overAt = t;
    round.until = t + T.over;
    const survivors = alivePlayers();
    let winner = null;
    if (round.mode === 'solo') {
      winner = [...round.players.values()][0] || null;
      if (winner) winner.rank = 1;
    } else if (survivors.length === 1) {
      winner = survivors[0];
      winner.rank = 1;
    } else if (survivors.length > 1) {
      survivors.sort((a, b) => b.score - a.score);
      winner = survivors[0];
      survivors.forEach((p, i) => { p.rank = i + 1; });
    } else if (round.eliminated.length) {
      const last = round.eliminated[round.eliminated.length - 1];
      winner = round.players.get(last.id);
      if (winner) winner.rank = 1;
    }
    round.winner = winner ? { id: winner.id, name: winner.name, bot: winner.bot, score: winner.score, kos: winner.kos } : null;

    if (winner && !winner.bot && round.humanEntrants >= 2 && round.mode !== 'solo') {
      tokens.set(winner.id, (tokens.get(winner.id) || 0) + 1);
      winner.gotToken = true;
      round.winner.gotToken = true;
    }

    const all = [...round.players.values()];
    all.sort((a, b) => (a.rank || 99) - (b.rank || 99) || b.score - a.score);
    round.standings = all.map((p) => ({
      id: p.id, name: p.name, bot: p.bot, rank: p.rank || all.length,
      score: p.score, kos: p.kos, cleared: p.cleared, peakChain: p.peakChain, peakBeat: p.peakBeat, gotToken: !!p.gotToken,
    }));

    const settleList = [];
    for (const p of all) {
      if (p.bot) continue;
      const at = seatOf(p.id);
      if (at >= 0) {
        if (p.rank === 1 && round.mode !== 'solo') seats[at].wins++;
        if (p.score > seats[at].best) seats[at].best = p.score;
      }
      if (p.score > 0) settleList.push({ id: p.id, name: p.name, score: p.score, bot: false });
    }
    if (settleList.length && typeof opts.onSettle === 'function') opts.onSettle(settleList);
    changed();
  }

  function isOnBeat(sweepX, sweepMs) {
    const beatPos = (sweepX / COLS) * 8;
    const distBeats = Math.abs(beatPos - Math.round(beatPos));
    const distMs = distBeats * (sweepMs / 8);
    return distMs <= R.beatWindowMs;
  }

  function doDrop(p, col, rot, expectedActiveIdx, explicitRow, flags, t) {
    if (!p || !p.alive || phase !== 'playing') return { error: 'Not in a live round.' };
    if (expectedActiveIdx != null && expectedActiveIdx !== p.activeIdx) return { error: 'Piece out of sync.' };
    const sinceLast = t - p.lastDropAt;
    if (!p.bot && sinceLast < R.minDropMs) return { error: 'Wait for the beat.' };

    const piece = pieceAt(round.seed, p.activeIdx, p.activeBonus);
    const rp = rotatePiece(piece, rot);
    if (!Number.isInteger(col) || col < 0 || col + rp.w > COLS) return { error: 'Invalid column.' };
    const res = dropOntoBoard(p.board, rp, col, explicitRow, piece, rot);

    p.pieceIdx++;
    p.activeIdx = p.pieceIdx;
    p.activeBonus = p.nextBonus;
    p.nextBonus = '';
    p.usedHold = false;
    p.lastDropAt = t;
    p.pieceAtTime = t;
    p.evDrop = ++eventSeq;

    // flags bitmask: bit 0 (1) = on-beat drop, bit 1 (2) = last action was a rotation/spin
    const onBeatHint = (flags & 1) !== 0;
    const spunHint = (flags & 2) !== 0;
    const isPhaseSpin = !p.bot && res.phaseSpin && (explicitRow != null || spunHint);

    if (isPhaseSpin) {
      p.score += 180;
      if (p.surgeBars === 0) p.surge = Math.min(R.surgeMax, p.surge + 12);
      p.sweepSpins++;
      p.spamCount = 0;
      p.dissonant = false;
      p.evSpin = ++eventSeq;
    }

    // Rhythm & anti-spam evaluation
    const ph = PHASES[round.phaseIdx];
    const hitBeat = !p.bot && (onBeatHint || isOnBeat(round.sweepX, ph.sweepMs));
    if (hitBeat) {
      p.beatStreak++;
      p.spamCount = 0;
      p.dissonant = false;
      if (p.beatStreak > p.peakBeat) p.peakBeat = p.beatStreak;
      p.score += 40 + Math.min(80, p.beatStreak * 12);
      if (p.surgeBars === 0) p.surge = Math.min(R.surgeMax, p.surge + 8);
      if (p.beatStreak > 0 && p.beatStreak % 3 === 0 && !p.nextBonus) {
        p.nextBonus = (p.beatStreak % 6 === 0) ? 'nova' : 'wild';
      }
      p.evBeat = ++eventSeq;
    } else if (!p.bot && !isPhaseSpin) {
      p.beatStreak = 0;
      if (sinceLast < R.spamWindowMs) {
        p.spamCount++;
        if (p.spamCount >= 3) {
          p.dissonant = true;
          p.surge = Math.max(0, p.surge - 5);
          p.evSpam = ++eventSeq;
        }
      } else {
        p.spamCount = 0;
        p.dissonant = false;
        p.score += 10;
      }
    } else {
      p.score += 10;
    }

    if (res.overflow) eliminate(p, p.lastAttacker, 'top');
    changed();
    return { ok: true, beat: hitBeat, dissonant: p.dissonant, phaseSpin: isPhaseSpin, landRow: res.landRow };
  }

  function doHold(p) {
    if (!p || !p.alive || phase !== 'playing') return { error: 'Not playing.' };
    if (p.usedHold) return { error: 'Already swapped this turn.' };
    p.usedHold = true;
    if (p.holdIdx < 0) {
      p.holdIdx = p.activeIdx;
      p.holdBonus = p.activeBonus;
      p.pieceIdx++;
      p.activeIdx = p.pieceIdx;
      p.activeBonus = p.nextBonus;
      p.nextBonus = '';
    } else {
      const tmpIdx = p.activeIdx, tmpBon = p.activeBonus;
      p.activeIdx = p.holdIdx; p.activeBonus = p.holdBonus;
      p.holdIdx = tmpIdx; p.holdBonus = tmpBon;
    }
    p.pieceAtTime = now();
    changed();
    return { ok: true };
  }

  function processSweepColumn(col, t) {
    const ph = PHASES[round.phaseIdx];
    for (const p of alivePlayers()) {
      const res = sweepColumn(p.board, col);
      const clearedAll = res.totalCleared + res.staticCleared;
      if (clearedAll > 0) {
        p.cleared += clearedAll;
        p.sweepCleared += res.totalCleared;
        p.sweepClusters += res.clustersHit;
        p.sweepChains += res.chains;
        p.sweepNovas += res.novaBlasts;
        if (p.sweepChains > p.peakChain) p.peakChain = p.sweepChains;
        const surgeMult = p.surgeBars > 0 ? (round.mode === 'solo' ? 2.0 : 1.5) : 1.0;
        const flowMult = p.dissonant ? 0.6 : (1 + Math.min(0.5, p.beatStreak * 0.1));
        const mult = (1 + 0.55 * p.sweepChains) * surgeMult * flowMult;
        p.score += Math.round((res.totalCleared * 35 + res.staticCleared * 50 + res.novaBlasts * 140) * mult);
        if (p.surgeBars === 0 && !p.dissonant) {
          p.surge = Math.min(R.surgeMax, p.surge + clearedAll * R.surgePerCell);
        }
        p.evSweep = ++eventSeq;
        if (res.chains > 0 || p.sweepClusters >= 2 || res.novaBlasts > 0) p.evChain = ++eventSeq;

        if (round.mode === 'solo') {
          const lvl = 1 + Math.floor(p.cleared / R.soloPhaseCells);
          if (lvl > round.soloLevel) {
            round.soloLevel = lvl;
            round.phaseIdx = (lvl - 1) % PHASES.length;
          }
        }
      }
    }

    if (col === COLS - 1) {
      const toSend = [];
      for (const p of alivePlayers()) {
        let atk = 0;
        let reason = '';
        // Dissonant off-beat spammers don't generate free BR attacks
        if (!p.dissonant && (p.sweepCleared >= 6 || p.sweepClusters >= 2 || p.sweepChains >= 1 || p.sweepNovas >= 1 || (p.sweepCleared >= 4 && p.sweepSpins > 0))) {
          atk = Math.max(1, Math.floor((p.sweepCleared - 4) / 2))
            + (p.sweepClusters > 1 ? p.sweepClusters : 0)
            + (p.sweepChains * 2)
            + (p.sweepNovas * 2)
            + (p.sweepSpins * 2);
          atk = Math.round(atk * ph.atkMult);
          if (p.sweepNovas > 0) reason = 'Nova Blast';
          else if (p.sweepSpins > 0) reason = 'Phase Spin!';
          else if (p.sweepChains > 0) reason = `Chain x${p.sweepChains + 1}`;
          else if (p.sweepClusters >= 2) reason = `${p.sweepClusters}x Cluster`;
          else reason = `${p.sweepCleared}-Tile Clear`;
        }
        if (atk > 0 && p.pendingAtk > 0) {
          const cancel = Math.min(atk, p.pendingAtk);
          p.pendingAtk -= cancel;
          atk -= cancel;
          p.evCounter = ++eventSeq;
          pushCombatEvent({ seq: eventSeq, kind: 'counter', from: p.id, fromName: p.name, to: p.id, toName: p.name, amt: cancel, reason: 'Countered!', at: t });
        }
        if (p.surgeBars > 0) {
          p.surgeBank += atk;
          p.surgeBars--;
          if (p.surgeBars === 0 && p.surgeBank > 0 && round.mode !== 'solo') {
            toSend.push({ p, amt: Math.round(p.surgeBank * 1.5), reason: 'Surge Wave' });
            p.surgeBank = 0;
          }
        } else if (atk > 0 && round.mode !== 'solo') {
          toSend.push({ p, amt: atk, reason });
        }
        p.sweepCleared = 0;
        p.sweepClusters = 0;
        p.sweepChains = 0;
        p.sweepNovas = 0;
        p.sweepSpins = 0;
      }

      if (round.mode !== 'solo') {
        for (const p of alivePlayers()) {
          if (p.pendingAtk > 0) {
            const amt = p.pendingAtk, from = p.pendingFrom;
            p.pendingAtk = 0; p.pendingFrom = null; p.pendingReason = '';
            const res = dropStatic(p.board, amt, rand);
            if (res.overflow) eliminate(p, from, 'static');
          }
        }
        for (const item of toSend) {
          if (item.p.alive && phase === 'playing') dispatchAttack(item.p, item.amt, item.reason, t);
        }
      }
    }
  }

  function tick() {
    const t = now();
    const prevVer = places.version;
    if (phase === 'countdown' && round && t >= round.playAt) {
      beginPlay(t);
    } else if (phase === 'playing' && round) {
      const dt = Math.max(0, Math.min(1000, t - lastTickAt));
      lastTickAt = t;

      if (round.mode !== 'solo') {
        const elapsed = Math.max(0, t - round.playAt);
        const nextPhase = Math.min(PHASES.length - 1, Math.floor(elapsed / R.phaseMs));
        if (nextPhase !== round.phaseIdx) {
          round.phaseIdx = nextPhase;
          changed();
        }
      }

      const ph = PHASES[round.phaseIdx];
      const prevCol = round.sweepCol;
      const step = (dt / ph.sweepMs) * COLS;
      round.sweepX += step;
      while (round.sweepX >= COLS) {
        round.sweepX -= COLS;
        round.sweepBar++;
      }
      const curCol = Math.floor(round.sweepX);
      if (curCol !== prevCol) {
        let c = prevCol;
        let guard = 0;
        while (c !== curCol && guard++ < COLS) {
          processSweepColumn(c, t);
          if (phase !== 'playing') break;
          c = (c + 1) % COLS;
        }
        round.sweepCol = curCol;
        changed();
      }

      if (phase === 'playing') {
        const botDelay = Math.max(760, 1850 - round.phaseIdx * 260);
        for (const p of alivePlayers()) {
          if (p.bot) {
            if (t >= p.nextBotAt) {
              const piece = pieceAt(round.seed, p.activeIdx, p.activeBonus);
              const pick = chooseBotDrop(p.board, piece, rand);
              doDrop(p, pick.col, pick.rot, p.activeIdx, null, 0, t);
              p.nextBotAt = t + botDelay + rand(550);
              if (phase !== 'playing') break;
            }
          } else if (t - p.pieceAtTime >= R.maxIdleMs) {
            const piece = pieceAt(round.seed, p.activeIdx, p.activeBonus);
            const rp = rotatePiece(piece, 0);
            doDrop(p, Math.floor((COLS - rp.w) / 2), 0, p.activeIdx, null, 0, t);
            if (phase !== 'playing') break;
          }
        }
      }

      if (round.recentAttacks.length) {
        const keep = round.recentAttacks.filter((a) => t - a.at < 3600);
        if (keep.length !== round.recentAttacks.length) round.recentAttacks = keep;
      }
    } else if (phase === 'over' && round && t >= round.until) {
      resetToLobby();
    }
    return places.version !== prevVer;
  }

  function move(id, m = {}) {
    id = String(id);
    const t = now();
    const at = seatOf(id);
    if (at < 0) return { error: 'Sit down at the table first.' };
    const seat = seats[at];
    const verb = String(m.do || '');

    if (verb === 'start') {
      if (phase === 'lobby') return startRound(m.key);
      if (phase === 'over') {
        if (t - round.overAt < T.rematchWait) return { error: 'Hold on a moment.' };
        return startRound(m.key || (round && round.mode));
      }
      return { error: 'A round is already underway.' };
    }
    if (verb === 'menu') {
      if (phase === 'over') { resetToLobby(); return { ok: true }; }
      if (phase === 'playing' && round && round.mode === 'solo') {
        const p = round.players.get(id);
        if (p && p.alive) finishRound(t);
        resetToLobby();
        return { ok: true };
      }
      return { error: 'Wait for the round to finish.' };
    }
    if (verb === 'bots') {
      if (phase !== 'lobby' && phase !== 'over') return { error: 'Change bots between rounds.' };
      botGoal = Math.max(0, Math.min(R.seats - 1, Math.floor(+m.amount || 0)));
      changed();
      return { ok: true };
    }
    if (verb === 'target') {
      const k = String(m.key || '');
      if (!TARGETS.has(k)) return { error: 'Unknown target mode.' };
      seat.target = k;
      if (round) { const p = round.players.get(id); if (p) p.target = k; }
      changed();
      return { ok: true };
    }
    if (verb === 'hold') {
      if (phase !== 'playing' || !round) return { error: 'Not playing.' };
      return doHold(round.players.get(id));
    }
    if (verb === 'surge') {
      if (phase !== 'playing' || !round) return { error: 'Not playing.' };
      const p = round.players.get(id);
      if (!p || !p.alive) return { error: 'You are out this round.' };
      if (p.surgeBars > 0) return { error: 'Surge already active.' };
      if (p.surge < R.surgeMax) return { error: 'Surge meter not full yet.' };
      p.surge = 0;
      p.surgeBars = R.surgeSweeps;
      p.surgeBank = 0;
      p.pendingAtk = 0;
      p.pendingReason = '';
      p.dissonant = false;
      p.spamCount = 0;
      p.evSurge = ++eventSeq;
      changed();
      return { ok: true };
    }
    if (verb === 'drop') {
      if (phase !== 'playing' || !round) return { error: 'Not playing.' };
      const p = round.players.get(id);
      const parts = String(m.key || '').split(',');
      const col = parseInt(parts[0], 10);
      const rot = parseInt(parts[1], 10);
      const idx = parts.length >= 3 ? parseInt(parts[2], 10) : p ? p.activeIdx : 0;
      const explicitRow = parts.length >= 4 && parts[3] !== '' ? parseInt(parts[3], 10) : null;
      const flags = Math.floor(+m.amount || 0);
      if (!Number.isInteger(col) || !Number.isInteger(rot)) return { error: 'Bad drop coordinates.' };
      return doDrop(p, col, rot, idx, Number.isInteger(explicitRow) ? explicitRow : null, flags, t);
    }
    return { error: 'Unknown move.' };
  }

  function view(id) {
    id = String(id);
    const t = now();
    const you = seatOf(id);
    const humans = seatedHumans();
    const ph = round ? PHASES[round.phaseIdx] : PHASES[0];
    const out = {
      phase,
      now: t,
      cols: COLS,
      rows: ROWS,
      seatsMax: R.seats,
      you,
      tokens: tokens.get(id) || 0,
      bots: effectiveBotCount(humans.length),
      botGoal,
      humans: humans.length,
      seats: seats.map((s) => (s ? { id: s.id, name: s.name, target: s.target, wins: s.wins, best: s.best } : null)),
      watchers: watchers.map((w) => ({ id: w.id, name: w.name })),
      phases: PHASES.map((x) => ({ name: x.name, bpm: x.bpm })),
      round: null,
    };
    if (round) {
      const alive = alivePlayers().length;
      const elapsedPlay = phase === 'playing' ? Math.max(0, t - round.playAt) : 0;
      const players = round.order.map((pid) => {
        const p = round.players.get(pid);
        const fMs = calcFallMs(p.score, elapsedPlay, round.phaseIdx, R);
        const targeting = p.alive && phase === 'playing' && round.mode !== 'solo' ? pickTargets(p).map((x) => x.id) : [];
        return {
          id: p.id, name: p.name, bot: p.bot, alive: p.alive, rank: p.rank,
          koBy: p.koBy, koReason: p.koReason || '',
          score: p.score, kos: p.kos, cleared: p.cleared, peakChain: p.peakChain,
          beatStreak: p.beatStreak, peakBeat: p.peakBeat, dissonant: p.dissonant,
          fallMs: fMs, speedMult: +(R.baseFallMs / fMs).toFixed(1),
          target: p.target, targeting, surge: p.surge, surgeBars: p.surgeBars, surgeBank: p.surgeBank,
          pendingAtk: p.pendingAtk, pendingFrom: p.pendingFrom, pendingReason: p.pendingReason,
          pieceIdx: p.pieceIdx, activeIdx: p.activeIdx, activeBonus: p.activeBonus, nextBonus: p.nextBonus,
          holdIdx: p.holdIdx, holdBonus: p.holdBonus, usedHold: p.usedHold,
          gotToken: p.gotToken,
          board: packBoard(p.board),
          ev: { d: p.evDrop, s: p.evSweep, c: p.evChain, a: p.evAttack, u: p.evSurge, k: p.evKo, b: p.evBeat, x: p.evCounter, m: p.evSpam, p: p.evSpin },
        };
      });
      out.round = {
        n: round.n,
        mode: round.mode,
        seed: round.seed,
        humanEntrants: round.humanEntrants,
        phaseIdx: round.phaseIdx,
        soloLevel: round.soloLevel,
        phaseName: ph.name,
        bpm: ph.bpm,
        fallMs: calcFallMs(0, elapsedPlay, round.phaseIdx, R),
        lockDelayMs: R.lockDelayMs,
        maxLockResets: R.maxLockResets,
        sweepMs: ph.sweepMs,
        sweepX: +round.sweepX.toFixed(3),
        sweepBar: round.sweepBar,
        alive,
        total: round.order.length,
        countdownMs: phase === 'countdown' ? Math.max(0, round.playAt - t) : 0,
        overMs: phase === 'over' ? Math.max(0, round.until - t) : 0,
        canRematch: phase === 'over' && (t - round.overAt >= T.rematchWait),
        attacks: round.recentAttacks.map((a) => ({ seq: a.seq, kind: a.kind, from: a.from, fromName: a.fromName, to: a.to, toName: a.toName, amt: a.amt, reason: a.reason, ageMs: Math.max(0, t - a.at) })),
        winner: round.winner,
        standings: round.standings,
        players,
      };
    }
    return out;
  }

  return {
    sit,
    leave,
    move,
    tick,
    view,
    mine: () => null,
    tickMs: 100,
    get version() { return places.version; },
    get phase() { return phase === 'lobby' && !seatedCount() ? 'idle' : phase; },
    seated: seatedCount,
  };
}

module.exports = {
  chooseBotDrop,
  createTable,
  RULES,
  TIMES,
  PHASES,
  COLS,
  ROWS,
  CELL_EMPTY,
  CELL_A,
  CELL_B,
  CELL_C,
  CELL_D,
  CELL_STATIC,
  CELL_WILD,
  CELL_NOVA,
  pieceAt,
  rotatePiece,
  packBoard,
  unpackBoard,
  KICKS,
  fitsAt,
  findRigidLandRow,
  isPlacementReachable,
  calcFallMs,
  findClusters,
  dropOntoBoard,
  sweepColumn,
  applyGravity,
};
