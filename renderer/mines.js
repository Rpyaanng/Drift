/* Drift — the Mines scene's table (docs/plans/token-grind.md §2.5). It only draws: the rules are in mines.js, played in main.js
   alone or on the hub with friends, and what it gets is the table as you see it (view). Your moves go back through
   send({ op, ... }), which app.js passes on.
     const t = window.driftMines(holder, send, { face, me })   t.view(v, mode)   t.note(text)   t.colors({ colorOf, self, vars })   t.box()   t.tokens(n)
   On the felt, under the lamp: your 5×5 grid of glossy tiles in the middle (click one: a gem, or a bomb), the multiplier
   ladder climbing at its right with the scene token's rung marked, and at its left how this grid stands (the multiplier,
   what cashing out pays, the next rung and the chance of a mine) with everyone else at the table below it, each with a
   small copy of their grid and their multiplier. Your stake, your mines, Start and Cash out are on the bar. The mines are
   never in the view until a grid is over, so there's nothing here to peek at. Names come from the hub: textContent only. */
(() => {
  const TILES = 25, SIDE = 5;
  const STAKES = [10, 25, 50, 100, 250, 500, 1000];
  const { el, fmt, btn } = window.driftKit;       // (renderer/game-kit.js)
  const fx = (x) => (x >= 100 ? fmt(Math.floor(x)) :x >= 10 ? x.toFixed(1) : x.toFixed(2)) + '×';
  const roll = window.driftRoll;       // (roll.js: chip counts and winnings counting up)
  // The multiplier after k safe tiles with m mines, as mines.js works it out (same order, same rounding)
  function multOf(m, k, edge = 0.95) {
    let x = edge;
    for (let i = 0; i < k; i++) x = (x * (TILES - i)) / (TILES - m - i);
    return Math.floor(x * 100 + 1e-9) / 100;
  }
  // Fixed markup (no names in it): the gem, the bomb, the token coin. The gem's colours come from the palette (mines.css)
  const GEM = '<svg viewBox="0 0 100 100" class="mnGem" aria-hidden="true"><path class="g0" d="M50 8 L86 34 L50 92 L14 34 Z"/><path class="g1" d="M14 34 L32 34 L50 92 Z"/><path class="g2" d="M68 34 L86 34 L50 92 Z"/>'
    + '<path class="g3" d="M32 34 L68 34 L50 92 Z"/><path class="g4" d="M50 8 L68 34 L32 34 Z"/><path class="g5" d="M50 8 L32 34 L14 34 Z"/><path class="g6" d="M50 8 L86 34 L68 34 Z"/><path class="gl" d="M40 20 L48 14 L44 28 Z"/></svg>';
  const BOMB = '<svg viewBox="0 0 100 100" class="mnBomb" aria-hidden="true"><path class="fuse" d="M62 30 Q70 14 82 16"/><circle class="spark" cx="83" cy="15" r="6"/><rect class="cap" x="54" y="26" width="16" height="12" rx="3" transform="rotate(35 62 32)"/>'
    + '<circle class="body" cx="46" cy="58" r="30"/><ellipse class="shine" cx="36" cy="46" rx="9" ry="6" transform="rotate(-35 36 46)"/></svg>';

  window.driftMines = (holder, send, opts = {}) => {
    holder.innerHTML = '';
    const lampEl = el('div', 'bjLamp'), felt = el('div', 'mnFelt'), bar = el('div', 'bjBar'), noteEl = el('div', 'bjNote'), boardEl = el('div', 'bjBoard');
    holder.append(lampEl, felt, bar, noteEl, boardEl);
    felt.append(el('div', 'mnRail'));
    const sign = el('div', 'bjSign mnSign'); sign.append(el('div', 'bjMode'), el('div', 'bjLimits'));
    // how your grid stands
    const stat = el('div', 'mnStat'), bigEl = el('div', 'mnBig'), subEl = el('div', 'mnSub'), nextEl = el('div', 'mnNext'), hint = el('div', 'mnHint');
    stat.append(bigEl, subEl, nextEl, hint);
    // the grid
    const gridWrap = el('div', 'mnGridWrap'), grid = el('div', 'mnGrid'), tiles = [];
    for (let i = 0; i < TILES; i++) {
      const b = el('button', 'mnTile'); b.type = 'button'; b.dataset.i = String(i);
      b.setAttribute('aria-label', `Tile ${Math.floor(i / SIDE) + 1}, ${(i % SIDE) + 1}`);
      const face = el('span', 'mnFace'); b.append(face);
      b.onclick = () => pick(i);
      grid.append(b); tiles.push({ b, face, shown: '' });
    }
    const flashEl = el('div', 'mnFlash'), tokBig = el('div', 'mnTokBig');
    tokBig.append(el('i', 'mnCoin'), el('b', '', 'Scene token!'), el('span', '', ''));
    gridWrap.append(grid, flashEl, tokBig);
    // the ladder
    const ladder = el('div', 'mnLadder'), ladHead = el('div', 'mnLadHead', 'Multiplier'), ladRows = el('div', 'mnRungs');
    ladder.append(ladHead, ladRows);
    const players = el('div', 'mnPlayers');
    const brand = el('div', 'mnBrand'); brand.innerHTML = window.driftMark || ''; brand.append(el('span', '', 'DRIFT MINES'));       // (fixed markup: Drift's mark, from renderer/blackjack.js)
    felt.append(sign, stat, gridWrap, ladder, players, brand);

    let v = null, mode = '', got = 0, noteTimer = 0, flashTimer = 0, tokTimer = 0, shakeTimer = 0;
    let stake = 0, count = 0, set = false;       // your stake and mines, from your seat the first time, then yours to change
    let lastGame = '', tokSeen = -1, colorOf = () => '#9fe3c8', selfColor = '#22c08a';
    const me = () => (v && v.you >= 0 ? v.seats[v.you] : null);
    const game = () => { const m = me(); return m ? m.game : null; };
    const playing = () => { const g = game(); return !!(g && g.state === 'play'); };
    const colorFor = (i) => (i === v.you ? selfColor : colorOf((v.seats[i] || {}).name || ''));

    function pick(i) {
      const m = me();
      if (!m || m.left || m.outMs) return;
      if (!playing()) { note('Pick a stake and how many mines, then Start'); return; }
      if (game().picked.includes(i)) return;
      send({ op: 'move', m: { do: 'pick', key: String(i) } });
    }

    // ---------- the table ----------
    function draw() {
      if (!v) { holder.classList.remove('live'); return; }
      holder.classList.add('live');
      const m = me();
      if (m && !set) { stake = m.stake || 100; count = m.count || 3; set = true; }
      if (!stake) { stake = 100; count = 3; }
      sign.firstChild.textContent = mode === 'hub' ? 'Room table' : 'Just you';
      sign.lastChild.textContent = `Stake ${fmt(v.min)} to ${fmt(v.max)} · ${v.minMines} to ${v.maxMines} mines`;
      gridDraw();
      statDraw();
      ladderDraw();
      playersDraw();
      board();
      controls();
      moments();
    }
    function gridDraw() {
      const g = game(), on = playing() && !me().left && !me().outMs;
      grid.classList.toggle('live', on);
      grid.classList.toggle('over', !!(g && g.state !== 'play'));
      const picked = new Set(g ? g.picked : []), mines = new Set(g && g.mines ? g.mines : []);
      const newest = g && g.picked.length ? g.picked[g.picked.length - 1] : -1;
      tiles.forEach((t, i) => {
        let k = '';
        if (g) {
          if (i === g.hit) k = 'hit';
          else if (picked.has(i)) k = 'gem';
          else if (mines.has(i)) k = 'bomb';
          else if (g.state !== 'play') k = 'left';       // a safe tile you didn't turn, shown faintly at the end
        }
        if (k !== t.shown) {
          t.face.innerHTML = k === 'hit' || k === 'bomb' ? BOMB : k === 'gem' || k === 'left' ? GEM : '';       // (fixed markup)
          t.pop = (k === 'gem' && i === newest) || k === 'hit';       // just turned: a short pop, once (kept on, so a view for someone else's move doesn't cut it)
          t.shown = k;
        }
        t.b.className = 'mnTile' + (k ? ' ' + k : '') + (t.pop ? ' pop' : '');
        t.b.disabled = !on || !!k;
      });
    }
    function statDraw() {
      const g = game(), m = me();
      const big = [], sub = [], next = [];
      if (!m) { big.push(el('span', 'x idle', 'Mines')); sub.push(el('span', '', 'Sit down to play')); }
      else if (!g) { big.push(el('span', 'x idle', 'Ready')); sub.push(el('span', '', 'Pick your stake and mines, then Start')); }
      else if (g.state === 'play') {
        big.push(el('span', 'x', g.picked.length ? fx(g.mult) : '1×'));
        sub.push(g.picked.length ? roll.line('', 'Cash out for ', el('b', '', fmt(g.value))) : el('span', '', 'Turn your first tile'));
      } else if (g.state === 'boom') {
        big.push(el('span', 'x boom', 'Boom'));
        sub.push(el('span', 'lost', `Lost ${fmt(g.stake)} after ${g.picked.length} gem${g.picked.length === 1 ? '' : 's'}`));
      } else {
        big.push(el('span', 'x won', fx(g.mult)));
        sub.push(roll.line('', g.state === 'clear' ? 'Cleared! Won ' : 'Cashed out ', roll.num(`mn:won:${g.n}`, g.won, fmt, { cls: 'won', from0: true })));
      }
      if (g && g.state === 'play' && g.next) {
        next.push(el('span', '', 'Next '), el('b', '', fx(g.next)), el('span', 'risk', `${Math.round(g.risk * 100)}% chance of a mine`));
      } else if (m && (!g || g.state !== 'play')) {
        next.push(el('span', '', `${count} mine${count === 1 ? '' : 's'}: first gem `), el('b', '', fx(multOf(count, 1, v.edge))), el('span', 'risk', `${Math.round(count / TILES * 100)}% chance of a mine`));
      }
      bigEl.replaceChildren(...big); subEl.replaceChildren(...sub); nextEl.replaceChildren(...next);
      const n = g ? g.count : count, can = multOf(n, TILES - n, v.edge) >= v.tokenAt;
      hint.replaceChildren(el('i', 'mnCoin'), el('span', '', g && g.token ? 'Scene token won this grid!' : `Reach ${v.tokenAt}× for a scene token`), ...(can || (g && g.token) ? [] : [el('em', '', ' (not with 1 mine)')]));
      hint.classList.toggle('got', !!(g && g.token));
    }
    function ladderDraw() {
      const g = game(), n = g ? g.count : count, k = g ? g.picked.length : 0, top = TILES - n;
      const lk = `${n}:${k}:${g ? g.state : ''}:${v.tokenAt}:${v.edge}`;
      if (ladRows.dataset.k === lk) return;
      ladRows.dataset.k = lk;
      let tokRung = 0; for (let j = 1; j <= top; j++) if (multOf(n, j, v.edge) >= v.tokenAt) { tokRung = j; break; }
      const rows = [];
      for (let j = 1; j <= top; j++) {
        const r = el('div', 'mnRung' + (j <= k ? ' got' : '') + (j === k ? ' now' : '') + (j === k + 1 && g && g.state === 'play' ? ' next' : '') + (j === tokRung ? ' tok' : '')
          + (g && g.state === 'boom' && j === k + 1 ? ' boom' : ''));
        r.append(el('span', 'k', String(j)), ...(j === tokRung ? [el('i', 'mnCoin')] : []), el('b', 'm', fx(multOf(n, j, v.edge))));
        rows.push(r);
      }
      ladRows.replaceChildren(...rows);
      ladRows.style.setProperty('--rows', String(top));
    }
    function playersDraw() {
      const tags = v.seats.map((s, i) => {
        if (!s || i === v.you) return null;
        const t = el('div', 'bjTag mnTag' + (s.outMs ? ' out' : '') + (s.left ? ' gone' : ''));
        t.style.setProperty('--c', colorFor(i));
        const ring = el('i', 'bjRing'), f = mode === 'hub' && !s.blocked && opts.face ? opts.face(s.id) : null;
        if (f) { ring.classList.add('av'); ring.append(f); }
        const g = s.game, mini = el('i', 'mnMini');
        const picked = new Set(g ? g.picked : []), mines = new Set(g && g.mines ? g.mines : []);
        for (let j = 0; j < TILES; j++) mini.append(el('i', g && j === g.hit ? 'h' : picked.has(j) ? 'p' : mines.has(j) ? 'b' : ''));
        const what = s.outMs ? 'Out of chips' : !g ? 'Choosing' : g.state === 'play' ? (g.picked.length ? fx(g.mult) : 'Started') : g.state === 'boom' ? 'Boom' : `+${fmt(g.won)}`;
        t.append(ring, el('span', 'nm', s.name), mini, el('span', 'ex' + (g && g.state === 'play' && g.picked.length ? ' up' : g && g.state === 'boom' ? ' boom' : ''), what));
        return t;
      }).filter(Boolean);
      players.replaceChildren(...(tags.length ? [el('div', 'mnPHead', 'At the table'), ...tags] : []));
    }
    function board() {       // the hub's biggest cash-outs (hub.js gameBoard): a hub's table only
      const list = mode === 'hub' && Array.isArray(v.records) ? v.records : null;
      boardEl.classList.toggle('on', !!list);
      if (!list) return;
      const mine = opts.me ? opts.me() : '';
      const rows = list.map((x, i) => {
        const row = el('div', 'bjBRow' + (x.id === mine ? ' me' : '') + (x.ago < 8000 ? ' fresh' : ''));
        const f = !x.blocked && opts.face ? opts.face(x.id) : null;
        row.append(el('b', 'rk', String(i + 1)), f || el('i', 'nf'), el('span', 'nm', x.id === mine ? 'You' : x.name), el('span', 'amt', '+' + fmt(x.win)));
        return row;
      });
      boardEl.replaceChildren(el('div', 'bjBHead', 'Biggest cash-outs'), ...(rows.length ? rows : [el('div', 'bjBNone', 'None yet. Cash out a grid to get on the board.')]));
    }

    // ---------- what you can do ----------
    // your scene tokens, beside your chips: kept on your own Drift, not the table's (app.js passes them in: tokens())
    const tokEl = el('span', 'bjAmt bjTok ico-tok', '0 tokens');
    tokEl.title = 'Your scene tokens: spend them at Scene Slots to unlock a scene';
    function tokens(n) { const t = `${fmt(n)} token${n === 1 ? '' : 's'}`; if (tokEl.textContent !== t) tokEl.textContent = t; }
    function controls() {
      const m = me(), kids = [];
      let line = '';
      if (!m && v.watching >= 0) { line = `The table is full. You're next for a place${v.watching ? ` (${v.watching + 1} in line)` : ''}.`; kids.push(btn('Leave the line', 'ghost', () => send({ op: 'stand' }))); }
      else if (!m) { const full = v.seats.every(Boolean); line = full ? 'You\'re standing. The table is full.' : 'You\'re standing, watching.'; kids.push(btn(full ? 'Get in line' : 'Sit down', 'primary', () => send({ op: 'sit' }))); }
      else if (m.left) { line = 'You\'ve stood up.'; kids.push(btn('Sit back down', 'primary', () => send({ op: 'sit' }))); }
      else if (m.outMs) { line = `Out of chips. Back in with ${fmt(v.back || v.start)} in `; kids.push(el('b', 'bjCount out', String(Math.ceil(m.outMs / 1000)))); }
      else if (playing()) {
        const g = game();
        kids.push(el('span', 'bjLine', g.picked.length ? `${fmt(g.stake)} on, ${g.count} mine${g.count === 1 ? '' : 's'}` : 'Pick a tile'));
        kids.push(btn(g.picked.length ? `Cash out · ${fmt(g.value)}` : 'Cash out', 'primary mnCash', () => send({ op: 'move', m: { do: 'cash' } }), !g.picked.length));
        kids.push(el('span', 'bjAmt ico-chip', `${fmt(m.chips)} chips`), tokEl);
      } else {
        const step = (dir) => () => {       // up to the next stake on the list, or down to the one before (a stake off the list from before lands on it)
          const to = dir > 0 ? STAKES.find((s) => s > stake) : [...STAKES].reverse().find((s) => s < stake);
          if (to === undefined) return;
          stake = Math.max(v.min, Math.min(v.max, to)); send({ op: 'tap' }); controls();
        };
        const mines = (dir) => () => { count = Math.max(v.minMines, Math.min(v.maxMines, count + dir)); controls(); statDraw(); ladderDraw(); };
        const short = stake > m.chips;
        const sBox = el('span', 'mnStep'); sBox.append(btn('−', 'mnPm', step(-1), stake <= v.min), el('span', 'mnVal', ''), btn('+', 'mnPm', step(1), stake >= v.max));
        sBox.children[1].append(el('small', '', 'Stake'), el('b', '', fmt(stake)));
        const mBox = el('span', 'mnStep'); mBox.append(btn('−', 'mnPm', mines(-1), count <= v.minMines), el('span', 'mnVal', ''), btn('+', 'mnPm', mines(1), count >= v.maxMines));
        mBox.children[1].append(el('small', '', 'Mines'), el('b', '', String(count)));
        kids.push(sBox, mBox, btn('Start', 'primary mnStart', () => send({ op: 'move', m: { do: 'start', amount: stake, key: String(count) } }), short));
        if (short) kids.push(el('span', 'bjLine', 'Not enough chips for that stake'));
        kids.push(el('span', 'bjAmt ico-chip', `${fmt(m.chips)} chips`), tokEl, btn('Stand up', 'ghost', () => send({ op: 'stand' })));
      }
      bar.replaceChildren(...(line ? [el('span', 'bjLine', line)] : []), ...kids);
    }
    function tickTimers() {
      if (!v || !holder.classList.contains('on') || (window.driftFrame && window.driftFrame.covered())) return;
      const m = me();
      if (m && m.outMs) { const o = bar.querySelector('.bjCount.out'), ms = Math.max(0, m.outMs - (Date.now() - got)); if (o) o.textContent = String(Math.ceil(ms / 1000)); }
    }
    let tickTimer = 0;
    const syncTick = (on) => {
      if (on && !tickTimer) tickTimer = setInterval(tickTimers, 200);
      else if (!on && tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
    };

    // ---------- the moments: a mine (a flash and a short shake), a cash-out (the lamp warms), the token (big) ----------
    function moments() {
      const g = game(), key = g ? `${g.n}:${g.state}` : '';
      if (key !== lastGame) {
        const was = lastGame; lastGame = key;
        if (g && was && g.state !== 'play') {
          if (g.state === 'boom') { lamp('fLose'); boom(); }
          else lamp(g.token || g.mult >= v.tokenAt ? 'fBj' : 'fWin');
        }
      }
      const n = v.tokens || 0;
      if (tokSeen >= 0 && n > tokSeen) tokenMoment();
      tokSeen = n;
    }
    function lamp(k) {
      holder.classList.remove('fBj', 'fWin', 'fLose');
      void holder.offsetWidth;
      holder.classList.add(k);
      clearTimeout(flashTimer); flashTimer = setTimeout(() => holder.classList.remove(k), 2600);
    }
    function boom() {       // ≤ 200 ms: a white-hot flash over the grid and a shake, once
      gridWrap.classList.remove('shake'); flashEl.classList.remove('on');
      void gridWrap.offsetWidth;
      gridWrap.classList.add('shake'); flashEl.classList.add('on');
      clearTimeout(shakeTimer); shakeTimer = setTimeout(() => { gridWrap.classList.remove('shake'); flashEl.classList.remove('on'); }, 220);
    }
    function tokenMoment() {       // the point of the game: big, over the grid, for a moment (it doesn't stop you playing on)
      const g = game();
      tokBig.lastChild.textContent = g ? `${fx(g.mult)} reached. Keep going or cash out` : '';
      tokBig.classList.remove('on'); void tokBig.offsetWidth; tokBig.classList.add('on');
      clearTimeout(tokTimer); tokTimer = setTimeout(() => tokBig.classList.remove('on'), 2400);
    }
    function note(text) {
      noteEl.textContent = text; noteEl.classList.add('on');
      clearTimeout(noteTimer); noteTimer = setTimeout(() => noteEl.classList.remove('on'), 3200);
    }

    return {
      view(nv, m) {
        syncTick(!!nv);
        v = nv; mode = m || ''; got = Date.now();
        if (!v) { lastGame = ''; tokSeen = -1; set = false; }
        draw();
      },
      note, tokens,
      colors(c) {
        colorOf = c.colorOf || colorOf; selfColor = c.self || selfColor;
        for (const [k, val] of Object.entries(c.vars || {})) holder.style.setProperty(k, val);
        if (v) draw();
      },
      box() { const r = felt.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; },
      felt,
      state: () => v,
      _multOf: multOf,       // (tests)
    };
  };
})();
