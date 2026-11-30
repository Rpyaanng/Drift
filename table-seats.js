// Drift — the places at a casino table, shared by the game engines (mines.js, stacker.js, scratch.js, roulette.js, derby.js,
// pusher.js, pachinko.js, crane.js). Pure like them: no Electron, no timers. It keeps who's sitting where, the line waiting for
// a place, who's out of chips (remembered across standing up and sitting down again), the scene tokens won here, and the
// table's version (bumped by changed(); whoever runs the table sends a new view when it moves). What a seat holds, what
// sitting down starts and what standing up in the middle of a game does are each game's own, through the hooks below.
//
//   const places = createSeats(opts, {          // opts: the table's own (now, rand, wallet)
//     count: R.seats,                            // how many places
//     fresh: (s) => Object.assign(s, {...}),     // a new seat ({ id, name, chips, outUntil }) with the game's own fields
//     refillBelow: R.cost, back: R.back,         // short of this on sitting down: back to `back` (left out: chips as they come)
//     outs: false,                               // don't remember who's out of chips (the default is to)
//     unqueue: true,                             // sitting down takes you out of the line, if you were in it
//     renameChanges: true,                       // a new name on sitting down again is a change on its own
//     seated: (s, at) => {},                     // just sat down (before changed())
//     leaving: (s, at) => true,                  // standing up: settle what's going, and say whether the place goes now
//                                                // (false: the game holds it, s.left, and calls places.free(at) when it's done)
//     freed: (at) => {},                         // a place has just gone, and the next in line has had it (before changed())
//     left: (s, at) => {},                       // the end of leave(), for someone who was sitting
//   });
//   const { now, rand, seats, watchers, outs, tokens, changed, seatOf } = places;   places.version, places.sit/leave/free
function createSeats(opts = {}, cfg = {}) {
  const now = opts.now || (() => Date.now());
  const rand = opts.rand || ((n) => require('crypto').randomInt(n));
  const seats = new Array(cfg.count).fill(null);
  const watchers = [];       // [{ id, name }] waiting for a place, in order
  const outs = cfg.outs === false ? null : new Map();       // id -> until: out of chips, remembered across standing up and sitting down again
  const tokens = new Map();       // id -> scene tokens won at this table (only ever goes up)
  let version = 0;
  const changed = () => { version++; };
  const seatOf = (id) => seats.findIndex((s) => s && s.id === id);

  function sit(id, name, keep) {       // keep: { chips, outUntil } for a single-player table that carries over; a hub's starts fresh
    id = String(id); name = String(name || '').slice(0, 24);
    const at = seatOf(id);
    if (at >= 0) {
      const s = seats[at];
      if (cfg.renameChanges && s.name !== name) changed();
      s.name = name;
      if (s.left) { s.left = false; changed(); }
      return { seat: at };
    }
    const free = seats.indexOf(null);
    if (free < 0) { if (!watchers.some((w) => w.id === id)) { watchers.push({ id, name }); changed(); } return { watching: true }; }
    if (cfg.unqueue) { const w = watchers.findIndex((x) => x.id === id); if (w >= 0) watchers.splice(w, 1); }
    if (opts.wallet && opts.wallet.owns(id)) keep = opts.wallet.keep(id);       // (the casino's one wallet: wallet.js)
    const out = Math.max((outs && outs.get(id)) || 0, keep && +keep.outUntil || 0);
    const s = cfg.fresh({ id, name, chips: keep && Number.isFinite(+keep.chips) ? Math.max(0, Math.floor(+keep.chips)) : cfg.start, outUntil: out > now() ? out : 0 });
    if (cfg.refillBelow != null) {
      if (s.outUntil) s.chips = 0;
      else if (s.chips < cfg.refillBelow) s.chips = cfg.back;
    }
    if (opts.wallet) opts.wallet.bind(s);
    seats[free] = s;
    if (cfg.seated) cfg.seated(s, free);
    changed();
    return { seat: free };
  }
  function leave(id) {
    id = String(id);
    const w = watchers.findIndex((x) => x.id === id);
    if (w >= 0) { watchers.splice(w, 1); changed(); }
    const at = seatOf(id); if (at < 0) return;
    const s = seats[at];
    const go = cfg.leaving ? cfg.leaving(s, at) !== false : true;
    if (outs && s.outUntil) outs.set(id, s.outUntil);
    if (go) free(at);
    if (cfg.left) cfg.left(s, at);
  }
  function free(at) {       // the place goes, to the next in line if there is one
    seats[at] = null;
    const nx = watchers.shift();
    if (nx) sit(nx.id, nx.name);
    if (cfg.freed) cfg.freed(at);
    changed();
  }

  return { now, rand, seats, watchers, outs, tokens, changed, seatOf, sit, leave, free, get version() { return version; } };
}

module.exports = { createSeats };
