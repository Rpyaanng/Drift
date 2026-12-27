// One local ledger per Drift profile. Durations are milliseconds, including in the daily totals.
const fs = require('node:fs');
const minute = 60000;
const TOKEN_GAMES = [
  'blackjack', 'roulette', 'poker', 'sketch', 'pachinko', 'crane',
  'pusher', 'stacker', 'scratch', 'derby', 'mines', 'pulse',
];
const TOKEN_GAME_SET = new Set(TOKEN_GAMES);

// [id, name, description, icon, key, target, tier, opts]
const goals = [
  // Core milestones
  ['arrival', 'First light', 'Open Drift', 'star', 'launches', 1, 'common'],
  ['explore', 'Change of scenery', 'Display 5 different scenes', 'land', 'scenes', 5, 'common'],
  ['company', 'Lap warmer', 'Keep a cat on screen for 10 minutes', 'smile', 'cats', 10 * minute, 'common', { unit: 'ms' }],
  ['breathe', 'Inhale, exhale', 'Run the breathing guide for 5 minutes', 'wind', 'breathing', 5 * minute, 'common', { unit: 'ms' }],
  ['listen', 'Sound bath', 'Play ambient sound for 30 minutes', 'waves', 'ambient', 30 * minute, 'common', { unit: 'ms' }],
  ['games', 'Arcade sampler', 'Open 3 different games', 'games', 'games', 3, 'common'],
  ['movie', 'Movie night', 'Play video for 90 minutes', 'videos', 'video', 90 * minute, 'common', { unit: 'ms' }],
  ['return', 'Familiar face', 'Use Drift on 7 different days', 'home', 'days', 7, 'rare'],
  ['atlas', 'World tour', 'Display 20 different scenes', 'geo', 'scenes', 20, 'rare'],
  ['day', 'Around the clock', 'Spend 24 hours in Drift', 'onscreen', 'total', 1440 * minute, 'rare', { unit: 'ms' }],
  ['regular', 'Creature of habit', 'Use Drift on 30 different days', 'fire', 'days', 30, 'epic'],
  ['orbit', 'In orbit', 'Spend 100 hours in Drift', 'abstract', 'total', 6000 * minute, 'epic', { unit: 'ms' }],

  // Game-specific challenges
  ['beatHouse', 'Beat the House', 'Empty Mr. House’s bank with a win or a chip loan', 'cards', 'ev:beatHouse', 1, 'epic'],
  ['bjStreak5', 'Hot Hand', 'Win 5 Blackjack hands in a row', 'cards', 'bjBestStreak', 5, 'rare'],
  ['bjTokenHand', 'Suited & Booted', 'Win a Blackjack token with a suited Ace-Jack or 5-card 21', 'cards', 'ev:bjTokenHand', 1, 'epic'],
  ['rlStraight', 'Dead Center', 'Hit a straight-up single number in Roulette', 'all', 'ev:rlStraight', 1, 'rare'],
  ['pkMonster', 'Cold Deck', 'Win a Poker showdown with a Full House or better', 'cards', 'ev:pkMonster', 1, 'rare'],
  ['pkAllIn', 'No Fear', 'Go all-in and win the showdown in Poker', 'fire', 'ev:pkAllIn', 1, 'rare'],
  ['paFever', 'Fever Pitch', 'Hit a Fever in Pachinko', 'fire', 'ev:paFever', 1, 'rare'],
  ['paBigFever', 'Lucky Sevens', 'Hit a Big Fever (7s or Cats) in Pachinko', 'star', 'ev:paBigFever', 1, 'epic'],
  ['paStreak10', 'Pinball Wizard', 'Reach a 10-hit pocket streak in Pachinko', 'algo', 'paBestStreak', 10, 'rare'],
  ['craneBox', 'Inside the Box', 'Win the gift box in the Crane game', 'pick', 'ev:craneBox', 1, 'rare'],
  ['pusherBox', 'Over the Edge', 'Push the prize box off the shelf in Coin Pusher', '3d', 'ev:pusherBox', 1, 'rare'],
  ['stackerTop', 'Top of the Tower', 'Reach the top row in Stacker', 'algo', 'ev:stackerTop', 1, 'epic'],
  ['scratchBig', 'Golden Ticket', 'Win 2,500+ chips or a token on one Scratch-Off card', 'star', 'ev:scratchBig', 1, 'rare'],
  ['derbyPhoto', 'By a Whisker', 'Win a bet on a photo-finish race in Cat Derby', 'camera', 'ev:derbyPhoto', 1, 'rare'],
  ['derbyForecast', 'Crystal Ball', 'Land a winning Forecast bet in Cat Derby', 'eye', 'ev:derbyForecast', 1, 'rare'],
  ['minesBig', 'Nerves of Steel', 'Cash out at 10x or higher in Mines', 'power', 'ev:minesBig', 1, 'epic'],
  ['pulseWin', 'Last Beat Standing', 'Win a match of Pulse', 'waves', 'ev:pulseWin', 1, 'rare'],
  ['pulseChain', 'Combo Breaker', 'Hit a 4x chain in Pulse', 'shuffle', 'pulseBestChain', 4, 'epic'],
  ['sketchWin', 'Pictionary Pro', 'Win a game of Sketch & Guess', 'pencil', 'ev:sketchWin', 1, 'rare'],

  // Casino mastery & collection
  ['tokens10', 'Token Hunter', 'Win 10 scene tokens across all games', 'star', 'tokensWon', 10, 'rare'],
  ['allTokens', 'Grand Slam', 'Win a scene token in every game', 'games', 'tokenGames', TOKEN_GAMES.length, 'epic'],
  ['highRoller', 'High Roller', 'Hold 25,000 chips in your wallet at once', 'geo', 'peakChips', 25000, 'rare'],
  ['whale', 'House Breaker', 'Hold 100,000 chips in your wallet at once', 'scenes', 'peakChips', 100000, 'epic'],
  ['allScenes', 'Completionist', 'Unlock every locked scene at Scene Slots', 'shaders', 'ev:allScenes', 1, 'epic'],

  // Hidden / secret achievements (concealed until unlocked)
  ['secretCats', 'Crazy Cat Person', 'Unlock the secret multi-cat setting', 'smile', 'ev:secretCats', 1, 'secret', { secret: true }],
  ['rlZero', 'Green Machine', 'Hit a straight-up bet on 0 in Roulette', 'all', 'ev:rlZero', 1, 'secret', { secret: true }],
  ['craneHook', 'By a Thread', 'Win the Crane gift box on a corner hook', 'pick', 'ev:craneHook', 1, 'secret', { secret: true }],
  ['minesClear', 'Not a Scratch', 'Clear every safe tile on a Mines board', 'power', 'ev:minesClear', 1, 'secret', { secret: true }],
  ['busted', 'Cleaned Out', 'Run completely out of chips at the casino', 'reset', 'ev:busted', 1, 'secret', { secret: true }],
];
const OTHER_GOAL_IDS = goals.map(([id]) => id);
goals.push([
  'goldenSwirl', 'Golden Swirl', 'Unlock every other achievement to earn the Golden Swirl scene',
  'swirl', 'otherBadges', OTHER_GOAL_IDS.length, 'gold',
]);

const CARD_TITLES = goals.map(([id, name, , , , , tier]) => ({ id, name, tier }));

const MAX_FIELDS = new Set(['bjBestStreak', 'paBestStreak', 'pulseBestChain', 'peakChips']);

function dayKey(time) {
  const d = new Date(time);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
}

function createActivity(file, now = Date.now(), onEarned = null) {
  const base = {
    since: now, launches: 0, daily: {}, seen: [], games: [], earned: {},
    total: 0, cats: 0, breathing: 0, ambient: 0, video: 0,
  };
  const extras = {
    tokenGames: [], tokensWon: 0, bjStreak: 0, bjBestStreak: 0,
    paBestStreak: 0, pulseBestChain: 0, peakChips: 0, events: {}, rewarded: [],
  };
  let data = { ...base, ...extras };
  let writable = true;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [key, value] of Object.entries(base)) {
      const item = saved[key];
      if (Array.isArray(value) ? !Array.isArray(item) : typeof value === 'number'
        ? !Number.isFinite(item) || item < 0 : !item || typeof item !== 'object' || Array.isArray(item))
        throw new Error('Invalid activity field ' + key);
    }
    const merged = { ...base, ...extras, ...saved };
    for (const [key, value] of Object.entries(extras)) {
      const item = saved[key];
      if (Array.isArray(value) ? !Array.isArray(item) : typeof value === 'number'
        ? !Number.isFinite(item) || item < 0 : !item || typeof item !== 'object' || Array.isArray(item)) {
        merged[key] = Array.isArray(value) ? [] : typeof value === 'object' ? {} : value;
      }
    }
    data = merged;
  } catch (err) {
    if (err.code !== 'ENOENT') writable = false; // preserve unreadable history
  }
  data.launches++;
  const seen = new Set(data.seen), games = new Set(data.games);
  const tokenGames = new Set(data.tokenGames.filter(g => TOKEN_GAME_SET.has(g)));
  const rewarded = new Set(data.rewarded.filter(id => typeof id === 'string'));
  let last = now, previous = null, saving = writable, dirty = true;
  let days = Object.keys(data.daily).length;
  let otherEarned = 0;
  for (const id of OTHER_GOAL_IDS) if (data.earned[id]) otherEarned++;
  let cachedDayStart = 0, cachedDayEnd = 0, cachedDayKey = '';
  function dayInfo(time) {
    if (time < cachedDayStart || time >= cachedDayEnd) {
      const d = new Date(time);
      cachedDayKey = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
      d.setHours(0, 0, 0, 0);
      cachedDayStart = d.getTime();
      d.setDate(d.getDate() + 1);
      cachedDayEnd = d.getTime();
    }
    return cachedDayKey;
  }
  function ensureDay(key) {
    if (!Object.hasOwn(data.daily, key)) {
      data.daily[key] = 0;
      days++;
      dirty = true;
    }
  }
  function valueOf(key, values) {
    if (key === 'otherBadges') return otherEarned;
    if (key.startsWith('ev:')) return data.events[key.slice(3)] ? 1 : 0;
    return values[key] || 0;
  }
  const counts = () => ({
    ...data,
    scenes: seen.size,
    games: games.size,
    tokenGames: tokenGames.size,
    days,
  });
  function evaluate(at) {
    const values = counts();
    const newly = [];
    for (const [id, , , , key, target] of goals) {
      if (!data.earned[id] && valueOf(key, values) >= target) {
        data.earned[id] = at;
        if (id !== 'goldenSwirl') otherEarned++;
        newly.push(id);
      }
    }
    if (newly.length) {
      dirty = true;
      save();
      if (onEarned) onEarned(newly);
    }
  }
  function sample(current, at = Date.now()) {
    // Charge the elapsed interval to the state before the change. Skip sleep and clock jumps.
    if (previous && at > last && at - last <= minute) {
      const elapsed = at - last;
      data.total += elapsed;
      if (previous.cats) data.cats += elapsed;
      if (previous.breathing) data.breathing += elapsed;
      if (previous.ambient) data.ambient += elapsed;
      if (previous.video) data.video += elapsed;
      const today = dayInfo(at);
      const midnight = cachedDayStart;
      ensureDay(today);
      data.daily[today] += Math.min(elapsed, at - midnight);
      if (last < midnight) {
        const prevKey = dayKey(last);
        ensureDay(prevKey);
        data.daily[prevKey] += midnight - last;
      }
      dirty = true;
    }
    last = at;
    previous = current;
    if (current) {
      ensureDay(dayInfo(at));
      if (current.scenes) for (const id of current.scenes) { if (!seen.has(id)) { seen.add(id); dirty = true; } }
      if (current.games) for (const id of current.games) { if (!games.has(id)) { games.add(id); dirty = true; } }
      if (Number.isFinite(current.chips) && current.chips > data.peakChips) { data.peakChips = Math.floor(current.chips); dirty = true; }
      if (current.catsUnlocked && !data.events.secretCats) { data.events.secretCats = 1; dirty = true; }
      if (current.allScenes && !data.events.allScenes) { data.events.allScenes = 1; dirty = true; }
      if (current.tokenStats && typeof current.tokenStats === 'object') {
        let sum = 0;
        for (const [g, count] of Object.entries(current.tokenStats)) {
          const n = Math.max(0, Math.floor(+count) || 0);
          if (n > 0) {
            sum += n;
            if (TOKEN_GAME_SET.has(g) && !tokenGames.has(g)) { tokenGames.add(g); dirty = true; }
          }
        }
        if (sum > data.tokensWon) { data.tokensWon = sum; dirty = true; }
      }
    }
    evaluate(at);
  }
  function event(name, at = Date.now()) {
    if (!name || data.events[name]) return;
    data.events[name] = 1;
    dirty = true;
    evaluate(at);
  }
  function token(game, count = 1, at = Date.now()) {
    const n = Math.max(0, Math.floor(+count) || 0);
    if (!n) return;
    if (TOKEN_GAME_SET.has(game)) tokenGames.add(game);
    data.tokensWon += n;
    dirty = true;
    evaluate(at);
  }
  function bjHand(result, at = Date.now()) {
    if (result === 'win' || result === 'blackjack') {
      data.bjStreak++;
      if (data.bjStreak > data.bjBestStreak) data.bjBestStreak = data.bjStreak;
      dirty = true;
      evaluate(at);
    } else if (result === 'lose' || result === 'surrender') {
      if (data.bjStreak) { data.bjStreak = 0; dirty = true; }
    }
  }
  function max(field, value, at = Date.now()) {
    if (!MAX_FIELDS.has(field)) return;
    const n = Math.floor(+value) || 0;
    if (n > data[field]) {
      data[field] = n;
      dirty = true;
      evaluate(at);
    }
  }
  function claimTokens() {
    let n = 0;
    for (const id of Object.keys(data.earned)) {
      if (data.earned[id] && !rewarded.has(id)) {
        rewarded.add(id);
        n++;
      }
    }
    if (n > 0) { dirty = true; save(); }
    return n;
  }
  function save(ifDirty = false) {
    if (!writable || (ifDirty && !dirty)) return;
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify({
        ...data,
        seen: [...seen],
        games: [...games],
        tokenGames: [...tokenGames],
        rewarded: [...rewarded],
      }));
      fs.renameSync(file + '.tmp', file);
      saving = true;
      dirty = false;
    } catch { saving = false; }
  }
  function snapshot() {
    const values = counts();
    const {
      since, launches, days, total, scenes, games: gamesCount, cats, breathing, ambient, video,
      tokensWon, tokenGames: tokenGamesCount, peakChips, bjBestStreak,
    } = values;
    const stats = {
      launches, days, total, scenes, games: gamesCount, cats, breathing, ambient, video,
      tokensWon, tokenGames: tokenGamesCount, tokenGamesTotal: TOKEN_GAMES.length,
      peakChips, bjBestStreak,
    };
    const week = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(last);
      const date = d.setDate(d.getDate() + i - 6);
      return { date, time: data.daily[dayKey(date)] || 0 };
    });
    const badges = goals.map(([id, name, description, icon, key, target, tier, opts = {}]) => {
      const earned = data.earned[id] || null;
      const secret = !!opts.secret;
      if (secret && !earned) {
        return {
          id, name: 'Hidden achievement',
          description: 'Details for this achievement will be revealed once unlocked.',
          icon: 'lock', target: 1, value: 0, earned: null, tier, secret: true, unit: '',
        };
      }
      return {
        id, name, description, icon, target,
        value: Math.min(target, valueOf(key, values)),
        earned, tier, secret, unit: opts.unit || '',
      };
    });
    return { since, saving, stats, week, badges };
  }
  return { sample, event, token, bjHand, max, claimTokens, save, snapshot, hasEarned: id => !!data.earned[id] };
}
module.exports = { createActivity, CARD_TITLES, TOKEN_GAMES, OTHER_GOAL_IDS, GOALS_COUNT: goals.length };
