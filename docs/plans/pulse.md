# Pulse — Synesthetic Beat-Sweep Battle Royale

## 1. Concept & IP-Safety Boundaries

**Pulse** is a free-to-play, audio-reactive falling-block battle royale built for Drift's P2P hubs (4–16 players, plus solo practice against AI bots).

To avoid infringing *Tetris* / *Tetris Effect* / *Tetris 99* or *Lumines*, Pulse uses an original combination of board geometry, piece roster, clearing rules, burst mechanics, and battle royale hazards:

- **Playfield:** `12 × 14` grid (`cols: 12`, `rows: 14`).
- **Pieces ("Chords"):** 6 varied non-tetromino shapes (`duo`, `bar3`, `corner3`, `quad`, `plus5`, `u5`) across **4 vivid neon polarities** (`1` Cyan Diamond, `2` Magenta Circle, `3` Emerald Triangle, `4` Solar Amber Square) plus **Static Crystals** (`5`), **Prism Wild** (`6`, bridges all colors), and **Nova Core** (`7`, 3×3 blast).
- **Rigid Placement & Strict Priming:** Pieces land **rigidly** (overhangs remain hollow until you clear beneath them) so shape fit matters and mindless spamming tops out quickly. A cluster is **Primed** only when it forms a solid **2×2 square** or **5+ orthogonally connected matching tiles**.
- **Localized Beat Sweep & Chains:** A synchronized **Pulse Wave** sweeps left-to-right every **2 bars (8 beats)**, detonating Primed clusters on the beat and collapsing **only affected columns** so intentional overhang traps trigger earned Cascade Chains.
- **Rhythm vs. Dissonance:** On-Beat drops charge Surge (+8%) and build Beat Streaks (every 3× streak earns a Prism Wild / Nova Core). Rapid off-beat spamming triggers **Dissonance** (drains Surge, suppresses free BR attacks).
- **Modes:** Dedicated Main Menu with **Solo Journey** (0 bots, endless evolving 3D worlds), **Arena vs Bots**, and **Multiplayer BR** (2–16 hub seats).

## 2. Drift Contract & Economy

- **Scene id:** `pulse` (`group: 'multi'`, `game: true`, `GAME_SOLO.pulse = true`)
- **Prefix:** `pl` (`#plTable`, `window.driftPulse`, `renderer/pulse.css`, `renderer/sfx-pulse.js`)
- **Free-to-play:** Zero chip buy-in (`wallet` untouched).
- **Scene Tokens:** Winning a multiplayer round at a hub (`mode === 'hub'` with ≥ 2 human entrants) grants **1 Scene Token** (`tokens` map in `pulse.js` + `GM_TOKENS.pulse` in `main.js`). Solo practice vs bots does not grant tokens.
- **Hub Leaderboard:** Calls `opts.onSettle([{ id, name, score }])` at round end for `.bjBoard`.
- **Seats:** `RULES.seats = 16` via `table-seats.js`; players 17+ join `watchers` and step in on the next round.

## 3. P2P Networking Model (`hub.js`)

`hub.js` caps `game-move` at 60 moves / 10 s and sanitizes `{ do (≤12), key (≤24), amount (number), text (≤80) }`:

- **Shared Seeded Piece Queue:** `pulse.js` generates a per-round deterministic PRNG seed so every player gets the exact same Chord sequence.
- **Zero-Latency Local Movement:** `renderer/pulse.js` handles Left / Right / Rotate / Soft-Drop locally at 60 fps.
- **Drop-Commit Moves (`~0.5–2/s`):** On lock, the client sends `{ do: 'drop', key: '<col>,<rot>,<idx>', amount: <ts> }`. Other moves: `start`, `target` (`ring|crown|echo|nova`), `surge`, `bots` (`0|3|7`).
- **Deterministic Sweep Clock (`tickMs: 100`):** Both `pulse.js` and `renderer/pulse.js` compute sweep column from `(now - round.t0)` and phase BPM.
- **Compact 16-Player Snapshots:** Each `12×14` board packs 3 bits/cell (8 states: empty, 4 colors, Static, Wild, Nova) into 63 bytes (84 base64 chars), keeping 16 live boards compact per `game-view`.

## 4. Files

- `pulse.js` — Pure Node rules engine (`createTable`, `RULES`, `TIMES`, shared piece/board helpers)
- `renderer/pulse.js` — Canvas + DOM UI (`window.driftPulse`), local 60 fps input, cosmic particle horizon, quantized local synth feedback, adaptive 4–16 rival mini-boards
- `renderer/pulse.css` — `#plTable` and `.pl*` styling
- `renderer/sfx-pulse.js` — C/G-tuned synthesized hub sound kit (`plStart`, `plDrop`, `plSweep`, `plChain`, `plAttack`, `plSurge`, `plKo`, `plWin`)
- `scripts/test-pulse-engine.js` — Plain Node fake-clock engine test suite
