/* Drift — the coin pusher's shelf (docs/plans/token-grind.md §2.1): where the pusher, the lip and the walls are, how big the
   discs are, and where the pusher and the dropper are at any moment. One file for both sides: pusher.js (main.js alone, hub.js
   at a hub) runs the discs on it, and renderer/pusher.js draws it. Units: seen from straight above, 560 across (x), and from
   the back wall (y 0) to the front lip (LIP), y towards you. `rev` changes whenever the layout does, so a screen can tell a
   hub's machine isn't its own.

     const B = driftPusherBoard   (in Node: require('./renderer/pusher-board.js'))

   The pusher is a bar right across the back, sliding towards you and back (pusherAt: where its front face is). The discs lie on
   the shelf in front of it. Near the front a slanted wall on each side (WALL) funnels them in towards the middle, and
   anything whose middle goes over the lip falls into the tray and pays. The dropper sweeps across the top by itself, and a
   coin let go lands on the upper shelf (UP), just in front of its pusher. */
(function () {
  const W = 560, LIP = 470;
  // The lower shelf's slanted walls: each from its side wall `y` from the back, in to `x` from that side at the lip. What's
  // shoved into one slides along it towards the middle, so everything over the lip pays.
  const WALL = { y: 290, x: 64 };
  // The pusher: its face goes from y0 (back) to y1 (forward) and back, eased, every `period` ms
  const PUSH = { y0: 40, y1: 118, period: 3000 };
  // The discs: chips (some gold), and stacks of them (a stack is one disc of `min` to `max` chips, till it's knocked over)
  const DISC = { r: 22 };
  const STACK = { min: 3, max: 6 };
  // The prize box: a heavy box (seen from above: hw either side of its middle across, hh front and back; h tall) that wins a
  // scene token over the lip. Drawn like the crane machine's grand prize (renderer/pusher.js prizeBox).
  const BOX = { hw: 40, hh: 28, h: 72 };
  // The upper shelf: above and behind the lower one, as wide, from its back wall (y 0) to its front edge (lip), with a pusher of
  // its own going opposite the lower one (furthest back when the lower is furthest forward). Coins land on it; whatever goes
  // over its front edge drops onto the lower shelf just in front of the lower pusher, `fall` ms later.
  const UP = { lip: 170, y0: 16, y1: 66, fall: 300 };
  // The dropper: across the top from x1 to x2 and back, eased into each end, `speed` across at most. A coin falls for `fall` ms.
  const DROP = { x1: 44, x2: 516, speed: 300, fall: 480 };
  // Where the prize box is dropped in, and where the machine drops a stack in now and then: anywhere across these middling patches
  const BOX_IN = { x1: 190, x2: 370, y1: 175, y2: 215 };
  const STACK_IN = { x1: 90, x2: 470, y1: 170, y2: 290 };

  // where the pusher's face is `ms` into the table's clock (the same on the table and every screen)
  function pusherAt(ms) {
    const p = (((ms % PUSH.period) + PUSH.period) % PUSH.period) / PUSH.period;
    return PUSH.y0 + (PUSH.y1 - PUSH.y0) * (1 - Math.cos(2 * Math.PI * p)) / 2;
  }
  // where the dropper is `ms` into the table's clock
  const LEG = (DROP.x2 - DROP.x1) * Math.PI / (2 * DROP.speed) * 1000;       // ms for one way across
  function dropperAt(ms) {
    const p = (((ms % (2 * LEG)) + 2 * LEG) % (2 * LEG)), q = p < LEG ? p / LEG : (p - LEG) / LEG, e = (1 - Math.cos(Math.PI * q)) / 2;
    return p < LEG ? DROP.x1 + (DROP.x2 - DROP.x1) * e : DROP.x2 - (DROP.x2 - DROP.x1) * e;
  }
  // where the upper pusher's face is `ms` into the table's clock (opposite the lower one)
  function upperAt(ms) {
    const p = (((ms % PUSH.period) + PUSH.period) % PUSH.period) / PUSH.period;
    return UP.y0 + (UP.y1 - UP.y0) * (1 + Math.cos(2 * Math.PI * p)) / 2;
  }
  // where a coin let go at `ms` lands on the upper shelf: across where the dropper was, just in front of the upper pusher as it
  // is when it lands; and where a disc going over the upper edge at `ms` lands on the lower shelf: in front of the lower pusher
  const landY = (ms, r) => upperAt(ms + DROP.fall) + (r || DISC.r) + 2;
  const spillY = (ms, r) => pusherAt(ms + UP.fall) + (r || DISC.r) + 2;

  // The lower shelf's slanted walls as lines: inward normal (nx, ny) and offset, so a point's distance in from the left wall is
  // x·nx + y·ny - c (the right wall: the same, mirrored). wallIn(x, y): how far in from the nearer one (negative: through it).
  const WL = Math.hypot(LIP - WALL.y, WALL.x), WN = { nx: (LIP - WALL.y) / WL, ny: -WALL.x / WL };
  WN.c = WALL.y * WN.ny;       // (the wall goes through (0, WALL.y))
  const wallIn = (x, y) => Math.min(x, W - x) * WN.nx + y * WN.ny - WN.c;

  let h = 0;
  h = (h * 13 + W * 7 + LIP * 3) % 1000003;
  for (const o of [WALL, PUSH, UP, DISC, STACK, BOX, DROP, BOX_IN, STACK_IN]) for (const v of Object.values(o)) h = (h * 13 + Math.round(v * 10)) % 1000003;

  // Personal rail targets. These don't change the geometry of baked shelves.
  const METEOR = { targets: [118, 280, 442], radius: 38, bank: 13, full: 7, y: 250, end: 328, width: 54 };
  const SURGE = { y: 180, end: 270, width: 142 };
  const starAt = (x, banking = false) => METEOR.targets.findIndex((cx) => Math.abs(cx - x) <= (banking ? METEOR.bank : METEOR.radius));
  const STREAK = { ms: 3200, step: 4, cap: 12, percent: 5 };
  const multiplier = (count) => 1 + Math.floor(Math.min(count, STREAK.cap) / STREAK.step) * STREAK.percent / 100;
  const B = { STREAK, multiplier, METEOR, SURGE, starAt, W, LIP, WALL, WN, PUSH, UP, DISC, STACK, BOX, DROP, BOX_IN, STACK_IN, LEG, pusherAt, upperAt, dropperAt, landY, spillY, wallIn, rev: 'p' + h.toString(36) };
  if (typeof module !== 'undefined' && module.exports) module.exports = B; else window.driftPusherBoard = B;
})();
