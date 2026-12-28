/* Reduce table views to musical cues. Keep cards, names and balances out of audio IPC. */
function tension(game, v) {
  const seat = v.seats?.[v.you];
  switch (game) {
    case 'blackjack': return v.phase === 'dealer' ? 2 : +['turns', 'insurance'].includes(v.phase);
    case 'roulette': return v.phase === 'spinning' ? 2 : 0;
    case 'poker': return ['preflop', 'flop', 'turn', 'river'].includes(v.phase)
      ? (seat?.allin || v.phase === 'river' ? 2 : +(v.phase !== 'preflop')) : 0;
    case 'mines': return seat?.game?.state === 'play' ? (seat.game.picked.length >= 4 ? 2 : 1) : 0;
    case 'scratch': {
      const symbols = seat?.card?.cells?.filter(x => x != null);
      return !symbols?.length || seat.card.done ? 0 : new Set(symbols).size < symbols.length ? 2 : 1;
    }
    case 'stacker': return seat?.go?.state === 'choose' ? 2 : seat?.go?.state === 'play'
      ? (seat.go.stack.length >= v.rows / 2 ? 2 : 1) : 0;
    case 'crane': return ['up', 'home'].includes(v.step || v.phase) && v.play?.holding >= 0
      ? 2 : +['down', 'grab', 'release'].includes(v.step || v.phase);
    case 'derby': return v.phase === 'racing' ? (v.stretch ? 2 : 1) : 0;
    case 'pachinko': return v.spin?.spinning?.[2] ? (v.spin.reach ? 2 : 1) : 0;
    case 'pusher': return +(v.drops > 0 && v.readyMs > 0);
    default: return null;
  }
}

// A hand is a complete musical event. A coin or ball is just one part of a run.
// Intervals are in seconds and apply to the music only, never to table effects.
const pacing = {
  pusher:    { misses: 8,  lossGap: 75, winGap: 8, idle: 12 },
  pachinko:  { misses: 16, lossGap: 60, winGap: 7, idle: 6 },
  scratch:   { misses: 2, lossGap: 25 },
  crane:     { misses: 2, lossGap: 25 },
  mines:     { misses: 1, lossGap: 18 },
  stacker:   { misses: 1, lossGap: 18 },
  blackjack: { misses: 1, lossGap: 12 },
  roulette:  { misses: 1, lossGap: 12 },
  poker:     { misses: 1, lossGap: 15 },
  derby:     { misses: 1, lossGap: 10 },
};

function reaction(game, v, state, fresh, now) {
  const rule = pacing[game];
  if (rule.idle) {
    // The shelf can pay before the House settles the coin, or pay again later.
    const won = v.seats?.[v.you]?.won;
    const paid = won > state.won;
    if (won !== state.won || v.fever || now - state.last > rule.idle) state.misses = 0;
    state.won = won;
    if (paid && fresh && v.house.net < 0) return '';
  }
  if (!fresh) return '';
  state.last = now;
  const net = v.house.net;
  if (net >= 0 || (rule.idle && net !== -v.cost)) {
    // Partial returns and ambiguous grouped settlements break a dry spell.
    state.misses = 0;
    if (net <= 0 || now < state.winAt) return '';
    state.winAt = now + (rule.winGap || 0);
    return 'win';
  }
  if (now < state.lossAt || now < state.winAt || v.fever) return '';
  if (++state.misses < rule.misses) return '';
  state.misses = 0;
  state.lossAt = now + rule.lossGap;
  return 'loss';
}

function createDirector(send, clock = Date.now) {
  // Most recently opened table conducts, even if another monitor updates more often.
  const tables = new Map();
  let current = null, serial = 0;
  function update(game, v) {
    const level = v && tension(game, v);
    let result = '';
    if (level == null) tables.delete(game);
    else {
      const old = tables.get(game), h = v.house;
      const ratio = h?.max ? h.hp / h.max : 1;
      const fear = !ratio || ratio > .6 ? 0 : ratio > .35 ? 1 : ratio > .15 ? 2 : 3;
      const fresh = old && h?.seq && h.seq !== old.seq && Number.isFinite(h.net);
      const history = old?.history || { misses: 0, lossAt: 0, winAt: 0 };
      if (!ratio) {
        history.misses = 0;
        if (old && !old.cue.down) result = 'defeat';
      } else result = reaction(game, v, history, fresh, clock() / 1000);
      const cue = { game, level, fear, down: !ratio, fever: game === 'pachinko' && !!v.fever,
        result: '', id: 0 };
      tables.set(game, { cue, seq: h?.seq ?? old?.seq, history });
    }
    const foreground = Array.from(tables.keys()).at(-1);
    const next = tables.get(foreground)?.cue || null;
    // Results only belong to the foreground table. Never replay on reload.
    if (result && game === foreground) {
      current = next;
      send({ ...next, result, id: ++serial });
      return;
    }
    if (next === current || (next && current && Object.keys(next).every(k => next[k] === current[k]))) return;
    current = next;
    send(current);
  }
  return { update, snapshot: () => current };
}
module.exports = { createDirector, tension };
