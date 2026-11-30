# More games, and a token grind that's fun

Asked for: a plan for games to add, and balance changes so grinding for scene tokens is more engaging, a bit easier and
more fun.

Status: **built** (1.14.0). What was built, and where it differs from the plan below:

- **Crane (§1.1):** a try 500, a plush 500, a big one 1,000, the box 1,000 and its token; `boxWithin` 6, `cornerGrip` 0.35
  (not 0.5: measured first at 0.5, the bot hooked a tipped box's corner on 30% of tries). Measured: going for the box 35%
  back (the box about 1 try in 6), at a tipped corner 50% (1 in 4), picking off the top 84% skilled, 56% naive. Under 100%
  however it's played, so the box costs chips: docs/plans/crane.md.
- **Card tables (§1.2):** Blackjack a suited A J blackjack or a winning 21 of five cards or more (main.js `bjTokens`, on
  Blackjack's own plumbing); Roulette a straight-up hit with `spot` (1,000) on it; Hold'em a showdown won with four of a
  kind or better, or a full house against two or more shown hands. Each table's sign says which (`.bjTokHint`).
- **Pachinko (§1.3):** fevers 1 in 110 and the gate 460 (not 1 in 90 and 5 balls alone: measured with the new
  scripts/pachinko-measure.js, that was a token every 4 to 5 minutes; the old odds already gave one about every 7 at a good
  aim, not every 11 as §0 guessed). Now: power 60, 98% back, a token every 6 min. docs/plans/pachinko.md.
- **Wallet (§1.4):** back in after 8 s (every table's `out`), a new wallet 1,000; back in with 500 as before.
- **Stats (§1.6):** `state.stats` (minutes and tokens by game), shown at Scene Slots as "Your casino" (slots.js `stats`).
- **The new games (§2)**, each a scene of its own (scratch cards too, not a corner of the deck), on the contract in
  docs/plans/new-games-contract.md, each with its own engine test:
  - **Stacker:** capped, not tuned to 80–90%: the bot's payback falls off a cliff with skill (83% at a 35 ms timing error,
    176% at 30), so no speeds stop a sharp hand farming it. The line pays 400 (under a go's 500), the top 600 more and the
    token, and the rows past the line are quicker (50 down to 30 ms a cell). Under 100% back at any error of 25 ms or more;
    at 30 ms a token about 1 go in 5.6 (about 1,800 chips a token).
  - **Cat Derby:** the forecast is all five in order; the board's order comes in about 1 race in 30 (a token every ~17
    min), any other about 1 in 120. A token needs 100 or more on the forecast (`tokenMin`), or the table minimum made it a
    token for about 150 chips.
  - **Mines:** a token at 30× in one game (not 25×: a token every 9–10 min), about one every 12–14 min chasing it; 95% back.
  - **Scratch cards:** 250 a card, 85% back, three tokens 1 card in 150 (plus 1,000).
  - **Coin pusher:** 100 a coin (two shelves; slanted walls at the lower shelf's front funnel everything to the lip, so all of
    it pays),
    about 92% back (a chip over the lip pays 80, a gold one 400: nothing is lost, so the pays are the house's share), the prize box every 260 coins dropped (1,000 chips and a token over the lip; it replaced a token coin) (a token every ~15 min of steady
    dropping, ~14 aiming at it: scripts/pusher-measure.js). The first prize box on a new machine comes after the usual
    count too (not half: main.js makes a new machine each time you come to it alone).
- Tests: the engine tests, and scripts/test-slots.js now also checks the card tables' token hands and that each new table
  comes up and plays alone with the one wallet.

## 0. Where it stands now

Two currencies:

- **Chips** (wallet.js): one wallet for Blackjack, Roulette, Hold'em, Pachinko and the crane. A new wallet starts at 500
  (main.js `state.wallet`). Out of chips: 20 s out, then back in with 500 (the tables' `back`).
- **Scene tokens** (docs/plans/scene-slots.md): 31 locked scenes, one token a pull. They come from three places only
  (main.js `GM_TOKENS`):
  - **Crane:** the grand prize. A try is 1,000 chips. The bot says a skilled hand wins the box on about 1 try in 3. In
    real play it's far harder: the user once spent 100k without a single win.
  - **Pachinko:** a fever round filled. Rough numbers, alone: about 100 balls a minute, 5% reach the start pocket, so
    about 5 spins a minute. A fever comes 1 spin in 130, so about every 26 minutes. A fever has 6 rounds and about 40% of
    them fill alone, so about 2.4 tokens. That's **about one token every 11 minutes**, in bursts with long gaps.
  - **Sketch & Guess:** winning a game at a hub.

What's wrong with it:

1. **Blackjack, Roulette and Hold'em never give tokens.** Their chips only matter if you then take them to the crane.
   Three of the five casino games don't count toward the grind.
2. **Broke means locked out of the crane.** You come back with 500, and a crane try costs 1,000. A new wallet (500) can't
   play the crane at all.
3. **The crane's box can be farmed.** Going for it pays back 120–220% by the measurements, so camping on it makes chips
   and tokens at once.
4. **Pachinko's tokens come in long droughts.** A fever every 26 minutes on average, often much longer.
5. **Nobody knows the real rate.** The bot's crane numbers and the user's experience don't match. Trust what people see.

## 1. Balance

Ground rules (asked for):

- **The games have to be fun on their own.** No buying tokens with chips, no daily bonus, no daily jobs or streaks.
- **No pity systems.** No hidden counters that make the next go easier after bad luck. Just better numbers.
- **Two currencies, no more.** No shards or partial tokens. A token is always a whole token, won in one moment.

### 1.1 The crane: still paid for, but no longer a money machine

The abuse: going for the box pays back more than it costs (measured 179% for a skilled hand, 219% aiming at a tipped
box's corner, 119–131% even for a naive one). So camping on the box prints chips and tokens at once, and nothing else
in the casino matters. The fix keeps the price and takes away the profit:

- **Cheaper tries, same ratios:** a try 1,000 → **500**, a plush 1,000 → 500, a big plush 2,000 → 1,000, the box
  3,000 → **1,000** plus the token. A try fits in what you come back with after going broke (500), so problem 2 goes away.
  The box is now worth two tries, not three: the token is most of its value.
- **The box is harder to win:** `boxWithin` 8 → 6, `cornerGrip` 0.8 → 0.5. Plush grip stays as it is, so picking off the
  top feels the same as now.
- **Target:** going for the box pays back **70–80%** for a skilled hand (well under 100%, so camping on it loses chips),
  and picking plushes off the top stays about where it is (70–85%). That works out to the box about 1 try in 10 for a
  skilled hand, about 1,000–1,500 chips lost on average per token. Then chips won at the tables are what keep you at the
  crane.
- Measure every setting with `scripts/crane-measure.js` (top, box and corner, skilled and naive) before shipping, then
  check against real play (1.5). If the box-aiming payback is still over 100% anywhere, `boxWithin` is the first number
  to turn.

### 1.2 The tables give tokens for their best moments

Rare, whole-token moments, read from two views like the crane and Pachinko rules (`GM_TOKENS`), so they're the same alone
and at a hub. Each one is something you'd cheer anyway:

| Game | A token for (candidates; pick the hands from the measured rates) |
|---|---|
| Blackjack | a natural blackjack in a suited ace and jack, or 21 from five or more cards |
| Roulette | a straight-up number hit with the most allowed on it (`spot`) |
| Hold'em | winning a showdown with four of a kind or better, or a full house against two or more people |
| Hold'em | knocking out the last other person at a hub table (a whole table won) |

- These are bonuses. Pachinko and the crane stay the main routes.
- Hidden from nobody: each table's paytable or info lists its token hands, so you know what to hope for.
- No tokens against computer players for the "whole table" rule; the hand-rank ones count alone too.
- Tune each to roughly a token an hour of steady play at that table.

### 1.3 Pachinko: fevers more often

- Fever odds 1 in 130 → **1 in 90**. That makes a fever about every 18 minutes alone, so the droughts are shorter.
- To keep the chip edge: the gate pays 500 → 420. Re-measure payback (`pachinko.md` §odds, about 93–96%).
- Alone, a round needs **5 balls** (it's 6). With more people the counts stay as they are.
- Target alone: about **one token every 6 to 8 minutes** on average.

### 1.4 The wallet

- The wait after going broke drops from 20 s to 8 s. Waiting isn't a game.
- A new wallet starts at 1,000, matching the tables' `start: 1000` (the wallet's 500 is the odd one out). Coming back
  from broke stays 500.

### 1.5 Measure real play

- A local tally in `state.stats`: minutes at each game, chips in and out, tokens from each source, crane tries and boxes.
  It's shown on a small "Your casino" card, kept on this PC, never sent anywhere. We tune 1.1–1.3 from it after a week of
  real play, not from bots.

### 1.6 After the last scene

- Open question (§5): stop there, or let leftover tokens buy cosmetics like table felts, the claw's colour or cat hats
  (drawn like `catFlat`). Until that's decided, tokens stay capped at 999 as they are now.

## 2. New games

All built on the same frame as Roulette, Hold'em and Pachinko (docs/plans/games-room.md: a pure rules module, `gm` in
main.js, hub.js `games`, a holder in app.js). They use the one wallet, can give a token in one big moment, and play both
alone and at a hub. All of them are our own designs in common genres, drawn in the palette, with synthesized sounds.

Ordered by token fit ÷ effort:

### 2.1 Coin pusher (arcade; best fit for the grind)

- A shelf of chips shoved back and forth by a pusher. You drop a coin (100 chips) by timing it over a sweep, like the
  crane. Coins pushed off the front lip pay chips, and now and then a **token coin** sits on the shelf. You can see it
  teetering on the edge, and that's the hook.
- Reuses the crane's physics: discs on a plane, sleeping when still, about 0.4 ms of CPU a second. Its own board
  (`coin-board.js`).
- At a hub, one machine and everyone drops in. Whoever's coin pushed something over gets it, and the shelf is shared,
  so a friend can set you up.
- Tuned to about 90% chip payback, with a token roughly every 15 minutes of steady play. Measure it like the crane does.
- Size: medium (most of it is the crane's engine and look).

### 2.2 Cat Derby (betting; Drift's cats race)

- Five of Drift's cats run a short race (about 20 s) across the table. Bet on a winner, a place, or all five in order.
  The odds show on the board, and each cat has its own form from its last few races.
- Each cat has a hidden speed curve, so the race is decided on the hub with `crypto.randomInt` before it starts, and only
  ever shown, never sent ahead. The cats are drawn from `#coCat` in the flat palette style, with a running bob.
- A token for calling all five in order. At a hub everyone bets on the same race and cheers. This is the spectator game
  Roulette is, with characters.
- Size: small to medium (Roulette's shape; the work is the drawing).

### 2.3 Stacker (skill; quick goes)

- A row of blocks slides back and forth. Press to drop it on the stack, and whatever overhangs is cut off. Prize lines at
  rows 8 (a big chip prize) and 12 (a token), with a chance to cash out at row 8 or play on. A go is 500 chips.
- Pure timing, so the more you play the better you get. A good counterweight to luck-only games.
- The speed rises row by row. Tune it so a practised hand reaches row 12 about 1 go in 8.
- Alone, and at a hub as a race: everyone stacks at once, and whoever's highest takes the pot.
- Size: small.

### 2.4 Scratch cards (instant; for a quick moment)

- 250 chips a card. Scratch with the mouse (a canvas mask). Three matching symbols pay, and the top line is a token.
  About 85% payback.
- Lives as a corner of the Games room deck, not a scene of its own. It's what you do while waiting in line for the
  crane.
- Size: small.

### 2.5 Mines (push your luck)

- A 5×5 grid hiding some mines. Each safe tile raises the multiplier. Cash out any time, and a mine loses the stake.
  Clearing every safe tile with 5 or more mines gives a token.
- Size: small. Pure rules, plus a grid and a reveal.

### 2.6 Still planned (docs/plans/games-room.md §2.2, §2.5)

- **Air hockey** and **Chess**: two-player games, not about chips. A token for a win at a hub (like Sketch & Guess) and
  nothing alone against a computer player. They belong after the grind games.

## 3. Order of work

1. **Balance** (1.1 crane, 1.2 table tokens, 1.3 Pachinko, 1.4 wallet, 1.5 stats), as one release, about 1.14.0. All
   numbers and `GM_TOKENS` rules in main.js, plus a line on each table listing its token hands. Measure the crane and
   Pachinko with their scripts before shipping. Tests: extend `scripts/test-slots.js` with made-up views for each new
   token rule (like the crane and Pachinko checks), and a crane try with a wallet of exactly 500.
2. **Coin pusher**, then **Stacker** and **Scratch cards** together (both small), then **Cat Derby**, then **Mines**.
3. Air hockey and Chess after those.

Each release gets `renderer/whats-new/<version>.md` (check-notes.js), with pictures using `catFlat` where cats appear.

## 4. What it should feel like, in numbers (to check with the stats)

- A new player unlocks their **first scene within 15 minutes** of playing (Pachinko's fevers, or a box at the crane,
  which a new wallet can now afford).
- About **one token every 10 minutes** of playing Pachinko or the crane, faster with skill (crane, stacker) or friends
  (Pachinko rounds at a hub). The card tables give one now and then as a surprise.
- Every scene unlocked in **about 6 to 8 hours** of play across a couple of weeks, not one evening and not a month.

## 5. Open questions

1. ~~Prize Counter, daily bonus, daily jobs, pity, shards~~: dropped (asked for). The games have to be fun on their own,
   with two currencies.
2. **After all scenes:** cosmetics for tokens (felts, claw colour, cat hats), or simply stop?
3. **Which new games first:** coin pusher, Cat Derby, Stacker, scratch cards, Mines. All of them, or a subset?
4. **The crane's box payback:** is 70–80% when going for it the right squeeze, or nearer 90% (cheaper tokens, still no
   profit)?
