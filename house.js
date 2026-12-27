// One opponent per solo profile or hub. Resolve an entire table together so seat order
// never decides the finishing blow. Only the viewer's own result leaves the hub.
const MAX = 200000;
const games = new Set(['blackjack', 'roulette', 'poker', 'mines', 'crane', 'pusher', 'pachinko', 'scratch', 'stacker', 'derby']);
function createHouse(saved, owns, save, now = Date.now) {
  let hp = Number.isInteger(saved?.hp) ? Math.max(0, Math.min(MAX, saved.hp)) : MAX;
  let downUntil = Number(saved?.downUntil) || 0;
  const winners = new Set(Array.isArray(saved?.winners) ? saved.winners : []);
  // A player's running winnings survive several balls settling between two views.
  // This is only an animation counter, reset when the table host restarts.
  const paid = new Map();
  let last = null, seq = 0;
  function settle(game, rows) {
    if (!games.has(game)) return;
    const plays = rows.filter(r => !r.bot && owns(r.id) && Number.isSafeInteger(r.net));
    if (!plays.length) return;
    for (const r of plays) if (r.net > 0) {
      const key = game + ':' + r.id;
      paid.set(key, (paid.get(key) || 0) + r.net);
    }
    resolve(game, plays);
  }
  // A refill costs the House exactly what the player receives. It has its own
  // dialogue and chip flight, so keep it out of the winnings counter.
  function lend(id, amount) {
    if (owns(id) && Number.isSafeInteger(amount) && amount > 0) resolve(null, [{ id, net: amount }]);
  }
  function resolve(game, plays) {
    if (now() < downUntil) return;
    const before = hp || MAX;
    hp = Math.min(MAX, Math.max(0, before - plays.reduce((n, r) => n + r.net, 0)));
    if (!hp) for (const r of plays) if (r.net > 0) winners.add(r.id);
    downUntil = hp ? 0 : now() + 15000;
    last = game ? { game, plays, delta: hp - before, at: now(), seq: ++seq } : null;
    if (hp !== before || saved?.downUntil) {
      saved = { hp, downUntil, winners: [...winners] };
      save(saved);
    }
  }
  function view(game, id, wallet) {
    if (!games.has(game)) return;
    const health = hp || (now() >= downUntil ? MAX : 0);
    const v = { hp: health, max: MAX, paid: paid.get(game + ':' + id) || 0, remaining: health ? 0 : downUntil - now(), won: winners.has(id) };
    const loan = wallet?.recentRefill(id);
    if (loan) v.loan = loan;
    if (last && now() - last.at < 8000) {
      const mine = last.game === game && last.plays.find(r => r.id === id);
      Object.assign(v, { seq: last.seq, delta: last.delta });
      if (mine) Object.assign(v, { net: mine.net, detail: mine.detail || (mine.blackjack ? 'natural' : '') });
    }
    return v;
  }
  return { settle, lend, view };
}
module.exports = { createHouse, MAX };
