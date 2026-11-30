# New games: what each one hands over (for the 1.14.0 games)

Five new Games room games are being built at once, one person each, beside the balance changes in
docs/plans/token-grind.md (read its §2 for your game's design). Each builder writes **only new files** for their game.
The shared files (main.js, hub.js, chat.js, renderer/app.js, renderer/index.html, renderer/style.css, renderer/sfx.js,
renderer/shaders.js, renderer/chat.js, renderer/audio.html, scripts/test-*.js that exist already) are wired up by the
integrator afterwards. Don't edit them; list what you need in your report instead.

Read CLAUDE.md first (Edit tool for code with quotes/backslashes, keep CRLF line endings in new files too).

## The games

| Game | Scene id | Prefix (CSS, sounds) | Rules module | Drawing | Holder | window maker |
|---|---|---|---|---|---|---|
| Coin pusher | `pusher` | `cp` | `pusher.js` (+ `renderer/pusher-board.js` if shared geometry) | `renderer/pusher.js` | `#cpTable` | `window.driftPusher` |
| Stacker | `stacker` | `st` | `stacker.js` | `renderer/stacker.js` | `#stTable` | `window.driftStacker` |
| Scratch cards | `scratch` | `sc` | `scratch.js` | `renderer/scratch.js` | `#scTable` | `window.driftScratch` |
| Cat Derby | `derby` | `dy` | `derby.js` | `renderer/derby.js` | `#dyTable` | `window.driftDerby` |
| Mines | `mines` | `mn` | `mines.js` | `renderer/mines.js` | `#mnTable` | `window.driftMines` |

Each also writes `renderer/<id>.css` (its styles, every class starting with its prefix, except the shared table classes
it reuses from style.css: `bjLamp`, `bjBar`, `bjNote`, `bjBoard`, `bjSign`, `bjMode`, `bjLimits`, …), `renderer/sfx-<id>.js`
(its sounds), and `scripts/test-<id>-engine.js` (plain Node, fake clock, like scripts/test-crane-engine.js and
test-roulette-engine.js). All are every game a scene of its own (scratch cards and Mines too, not a corner of another).

## The rules module (top level, plain Node, pure: no Electron, no DOM, no timers)

Model it on roulette.js (several seats, rounds) or crane.js / pachinko.js (one shared machine with physics and frames).

```js
const t = createTable({ now, rand, times, rules, wallet, fill, onSettle, settings })
t.sit(id, name, keep)   // returns { seat } or { watching: true }
t.leave(id)
t.move(id, m)           // m.do = your verbs; returns { ok: true, ... } or { error: 'Short human message' }
t.tick()                // called every tickMs (default 200) by main.js alone or hub.js at a hub; returns true if anything changed
t.view(id)              // plain JSON for that person; sent when t.version changes
t.mine(id)              // { chips, outUntil } to keep for the wallet: chips including any stake not settled yet, or null
t.version, t.phase ('idle' when nobody's there and nothing is settling), t.seated()
t.tickMs                // optional (Pachinko uses 50 for physics)
t.ink(from), t.inkRev, t.inkLen   // optional: frames for a physics game, exactly like crane.js / pachinko.js
```

- `rand(n)` is an integer 0..n-1 (crypto by default: `require('crypto').randomInt(n)`). Decide every outcome inside the
  module, and never put an outcome in a view before it's shown (a scratch card's hidden symbols, the mines, the race
  result are only sent once revealed).
- **The wallet** (wallet.js): in `sit`, `if (opts.wallet && opts.wallet.owns(id)) keep = opts.wallet.keep(id);`, build
  the seat with `chips` from keep (or `R.start`), then `opts.wallet.bind(s)`. From then on `s.chips -= stake` just works.
  Computer players are not the wallet's.
- **Out of chips:** like roulette.js: short of the smallest stake with nothing riding → `outUntil = now() + T.out` (T.out
  is **8000** ms) and chips 0; on tick after it, chips = `R.back` (**500**). R.start is **1000**.
- **Tokens:** the view includes `tokens`: how many scene tokens *this id* has won at this table, a count that only ever
  goes up (kept in a Map by id, so standing up and sitting again doesn't reset it). main.js gives tokens from the rise in
  that number between two views. Show the token moment big on the table (it's the point of the game).
- **The board:** call `opts.onSettle([{ id, name, score }])` when someone finishes something worth a hub record (score > 0:
  the biggest win). The hub adds `records` to the view; draw it in `.bjBoard` like renderer/roulette.js `board()`.
- At a hub the view has `wallet` added; ignore it.
- `fill` (main.js passes 4 alone, the hub 2) is for computer players; use it only if your game wants them.
- Export `{ createTable, RULES, TIMES }` plus anything tests need.

## The drawing (renderer/<id>.js, an IIFE setting window.drift<Name>)

Model it on renderer/roulette.js and renderer/crane.js (read both).

```js
const t = window.driftX(holder, send, { face, me })
t.view(v, mode)   // v null: put away. mode 'local' (alone), 'hub', 'alone' (v null: a hub-only game without a hub)
t.note(text)      // a short message on the table (errors from moves come this way)
t.colors({ colorOf, self, vars })   // the palette: set each of vars as a CSS custom property on holder, redraw
t.box()           // { l, t, w, h } of the table's main area, for others' pointers
t.tokens(n)       // optional: your scene tokens, to show on the bar
t.ink(x)          // optional, frames
```

- Moves go up as `send({ op: 'move', m: { do: 'verb', key: '...', amount: 25 } })`. **Only these fields get through**
  (main.js and hub.js cut every move to `do` ≤ 12 characters, `key` ≤ 24 characters, `amount` a number, `text` ≤ 80
  characters), so put a tile index, a lane or a position in `key` or `amount`. Sitting and standing are
  `send({ op: 'sit' })` and `send({ op: 'stand' })`, and `send({ op: 'tap' })` plays a chip click at once. Check
  renderer/roulette.js for how it sends them.
- Names come from the hub: always textContent, never innerHTML.
- Lit by the palette like the other tables (the `--bj…` variables they use; check style.css `#rlTable` / `#crTable`).
- Every animation ≤ 200 ms unless it's the game's big reveal; no stacking, no restarting halfway. Hidden test windows
  don't run CSS transitions, so never wait on a transitionend for game logic.
- Drift's cats, when drawn: the `#coCat` outline from renderer/index.html, flat fill (fur `#22c08a`, ears `#128a62`,
  ink `#1a1230`; other cats other furs like renderer/crane.js `FURS`).
- The holder is full screen over the scene's lamp (the scene behind is Blackjack's shader); keep the play area centred and
  the bar at the bottom like the other tables.

## Sounds (renderer/sfx-<id>.js)

```js
(window.driftSfxMore = window.driftSfxMore || []).push((K) => ({
  sounds: { cpDrop: (a, d, t) => { K.chips(a, d, t, 3, 0.7); K.bell(a, d, t + 0.1, K.N.G5, 0.3, 0.6); } },
  levels: { cpDrop: 1.3 },
}));
```

`K` holds sfx.js's instruments (read renderer/sfx.js: `N, E4, E5, G3, voice, noise, mallet, bell, brass, chord, buzzer,
clap, applause, ballRoll, block, celebrate, deflate, rise, suspense, tally, horn, chipAt, chips, slide, riffle, card`).
All synthesized, built on C and G, short. Names start with your prefix. 5 to 9 sounds. In your report, say for each
sound when it should play (what changes between two views), so main.js `GM_SOUNDS` can be written.

## Report back

1. Files written. 2. The view's shape (fields). 3. The move verbs. 4. Each sound and its trigger (as a view change).
5. What a gamepics picture should show (a moment on the table worth a tile). 6. Test result
(`node scripts/test-<id>-engine.js`). 7. Anything the integrator must do beyond the usual wiring.
