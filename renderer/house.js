// Mr. House — a 64 x 64 sprite. Draw at native resolution, including the wheel's 37 pockets.
(() => {
  const scripts = {
    blackjack: [
      'I deal. You make this interesting.',
      'That hand was meant for me.|Counting to 21. A prodigy.|I liked you better before the draw.',
      'The dealer sends his regards.|Fine hand. Shame about the total.|Another donation to the felt fund.'],
    roulette: [
      'Pick a pocket. Preferably yours.',
      'That ball is on thin ice.|I just had that wheel balanced.|The little ivory traitor.',
      'My wheel. My rules. My chips.|You were only one bet away.|The wheel has excellent taste.'],
    poker: [
      'Do try to keep a straight face.',
      'That pot clashes with your outfit.|Fine. I bought the bluff too.|You can stop acting surprised.',
      'Poker face. Very convincing.|A costly lesson in sharing.|At least you got to see the cards.'],
    mines: [
      'Every tile is safe until it isn’t.',
      'Leaving already? How sensible.|You took the money. How dull.|A rare outbreak of restraint.',
      'There it is. My favorite tile.|A little louder than a cash-out.|You really dug deep for that one.'],
    crane: [
      'The claw and I have an agreement.',
      'Put that back. It has a family.|That claw is getting a pay cut.|I was saving that for myself.',
      'A lovely grasp of empty space.|Precision. Just the wrong spot.|The claw respects our agreement.'],
    stacker: [
      'Just one block out of line…',
      'That tower needs a permit.|I preferred the old skyline.|You built that on my dime.',
      'Gravity remains undefeated.|Off by a block. Or a career.|Charming little ruin.'],
    scratch: [
      'A fortune under a little silver.',
      'That card was meant for display.|Who printed that many matches?|I demand a recount.',
      'Nine squares. Zero sympathy.|You can keep the silver dust.|A lovely little receipt.'],
    derby: [
      'I pay the cats in sardines.',
      'That cat owes me a favor.|I should have backed your pick.|My bookie just went very quiet.',
      'Your pick enjoyed the scenery.|A race is no time for a nap.|Perhaps try a faster cat.'],
    pachinko: [
      'Mind the pins. I polished each one.',
      'That pocket was closed.|A very expensive little bounce.|I need a word with those pins.',
      'Straight down the drain.|The pins send their thanks.|That sounded like money. Mine.'],
    pusher: [
      'The edge is closer than it looks.',
      'That shelf is on probation.|Who greased the glass?|A little avalanche at my expense.',
      'One more for the collection.|Room for another, surely.|I do love that clink.'],
  };
  const brokeLines = [
    'Empty pockets? I know a lender.',
    'That was the last one. I counted.',
    'All out? Let me check the vault.',
    'Stay there. I’ll get my checkbook.',
    'You’re tapped out. I’m touched.',
    'That stack had such a short life.',
    'Need a loan? Lucky you. I’m a bank.',
    'Broke already? I just sat down.',
  ];
  const loanLines = [
    'Welcome back. I’ll lend you # chips.',
    'Here, # chips. Try to look solvent.',
    'A little loan of #. Missed me?',
    '# chips. I kept your seat warm.',
    'I’ll spot you #. Make them last.',
    '# chips, on the House. That’s me.',
    'Back for a loan? Here’s # chips.',
    '# chips. I expect to see them soon.',
    'Take #. My vault was getting full.',
    'I’ll lend you #. No sad eyes.',
    '# chips. Even villains have a heart.',
    'Your credit’s good for #. Barely.',
  ];
  const losses = [
    'There go # chips. Wave goodbye.',
    '# chips for me? You shouldn’t have.',
    'I’ll give those # chips a good home.',
    'Down #. Shall I look surprised?',
    '# chips. My compliments to your aim.',
    'Lost #? Check my pockets.',
    'I knew those # would find me.',
    'That cost #. The wink is free.',
  ];
  let lastLoanAt;
  const special = {
    natural: 'An ace and a ten? Show-off.', forecast: 'The whole order? Who tipped you off?',
    slip: 'Butterfingers. Just as ordered.', clear: 'You left me nothing but mines.',
    top: 'The penthouse! I live up there.', token: 'A scene token too? Greedy.',
    g: 'Straight through the gate. Insolent.', cash: 'The line prize. Playing it safe?',
  };
  const bossLines = {
    hello: ['Morning, boss. Saved your seat.', 'There’s my boss! How’ve you been?', 'Boss! I put the good felt out.'],
    win: ['Beautifully done, boss.', 'That’s why you’re the boss.', 'I’d clap, but I’m counting your chips.', 'Look at you go! I taught you that.'],
    loss: ['Tough break, boss. You okay?', 'I was rooting for you, boss.', 'We’ll blame the lighting.', 'Want a breather? I’ll watch your seat.'],
    tie: ['Even, boss. We make a good team.', 'A draw! Lunch is still on me.'],
    broke: ['Sit tight, boss. I’ve got you.', 'I keep a little aside for you, boss.'],
    loan: ['Here’s # chips, boss. Glad you’re back.', 'I saved you # chips, boss.'],
    wall: ['Nice bank shot, boss.', 'Good arm, boss. Still seeing stars.'],
  };
  // Each story fits in two bubbles. Keep the next story across table changes.
  const stories = [
    ['Made a friend at work today, boss.', 'The claw held my hand all the way to the chute.'],
    ['Dad was a revolving door, boss.', 'He left us. Came back. Left us. Came back.'],
    ['Took the day off. Went to the races.', 'One of the cats made me sit on his lap. Fair.'],
    ['Mum was a bungalow. We were close.', 'Then she married a duplex. I got two stepbrothers.'],
    ['Got a raise today, boss!', 'They put a phone book on my chair.'],
    ['I was a little house of cards once.', 'Dad sneezed. I spent third grade in an envelope.'],
    ['Had lunch with the vault today.', 'Took him years to open up.'],
    ['My first love was a slot machine.', 'I gave her a ring. She gave me two cherries and a lemon.'],
  ];
  let nextStory = 0;
  // Only call information already revealed in the player's table view.
  function playByPlay(game, v, seat) {
    const call = (key, text, target, y = .5, big = false) => ({ key, text, target, y, big });
    switch (game) {
      case 'blackjack': {
        if (v.phase === 'insurance') return call('insurance', 'Ace showing. Insurance is open.', '.bjDealer');
        if (v.phase === 'turns') {
          const hand = v.seats?.[v.turn?.seat]?.hands?.[v.turn?.hand];
          if (hand) return call([v.round, v.turn.seat, v.turn.hand, hand.cards.length].join('/'),
            (v.turn.seat === v.you ? 'You have ' : 'Next hand, ') + (hand.soft ? 'a soft ' : '') + hand.n + '. Hit or stand?', '.bjSeat.turn');
        }
        if (v.phase === 'dealer' && v.dealer) {
          const n = v.dealer.total;
          return call('dealer' + v.dealer.cards.length, n > 21 ? 'Dealer busts with ' + n + '!' :
            n === 21 ? 'Dealer has 21. I’ll take a bow.' : 'Dealer shows ' + n + (n < 17 ? '. One more card…' : '. I stand.'), '.bjDealer', .5, n >= 21);
        }
        break;
      }
      case 'roulette':
        if (v.phase === 'spinning') return call('spin', 'Bets closed. The ball’s away!', '.rlWheel');
        if (v.phase === 'done' && Number.isInteger(v.number))
          return call('land' + v.round, 'It lands on ' + v.number + '!' + (seat?.net > 0 ? ' Up ' + seat.net + ' chips!' : ''), '.rlCell.win', .5, true);
        break;
      case 'poker': {
        if (v.phase === 'showdown' && v.pots?.[0]?.hand)
          return call('show' + v.hand, v.pots[0].hand + ' takes the main pot!', '.pkSeat.won', .5, true);
        if (seat?.allin && v.phase === 'preflop') return call('all' + v.hand, 'All in before the flop!', '.pkSeat.me', .5, true);
        const street = { flop: 'Flop', turn: 'Turn', river: 'River' }[v.phase];
        if (street) return call(street + v.hand, (v.phase === 'river' ? 'Last card. ' : street + ' is out! ') + v.pot + ' in the pot.', '.pkBoard');
        break;
      }
      case 'mines': {
        const g = seat?.game;
        if (!g) break;
        const n = g.picked.length;
        const tile = '.mnTile[data-i="' + (g.state === 'boom' ? g.hit : g.picked.at(-1)) + '"]';
        if (g.state === 'boom') return call('boom' + g.n, 'Mine! ' + n + ' safe before the blast.', tile, .5, true);
        if (g.state === 'play' && n) return call(g.n + '/' + n, n + ' safe! ' + g.value + ' chips on the board.', tile);
        if (g.state === 'clear') return call('clear' + g.n, 'Every safe tile! A clean sweep!', tile, .5, true);
        break;
      }
      case 'scratch': {
        const c = seat?.card;
        if (!c?.cells) break;
        if (c.done && c.prize) return call('win' + c.n, 'Three alike! ' + c.prize + ' chips!', '.scGrid', .5, true);
        const pair = c.cells.findIndex((s, i) => s != null && c.cells.indexOf(s) !== i);
        if (!c.done && pair >= 0) return call('pair' + c.n, 'Two alike! One more makes three.', '.scPanel:nth-child(' + (pair + 1) + ')');
        break;
      }
      case 'stacker': {
        const g = seat?.go, n = g?.stack.length;
        if (!n) break;
        if (g.state === 'choose') return call('line' + g.n, 'Prize line! ' + g.held + ' chips in reach.', '.stCanvas', 1 - n/v.rows, true);
        if (g.end === 'top') return call('top' + g.n, 'Roof reached! And a scene token!', '.stCanvas', 0, true);
        if (g.state === 'play') return call(g.n + '/' + n, 'Row ' + n + '! ' + (g.stack.at(-1)[1] === 1 ? 'One block wide!' : (v.rows - n) + ' to the top.'), '.stCanvas', 1 - n/v.rows);
        break;
      }
      case 'crane': {
        const st = v.step || v.phase;
        if (v.play?.slipped) return call('slip' + v.play.n, 'It slipped out of the claw!', '.crCanvas', .7, true);
        if (st === 'down') return call('down' + (v.play?.n ?? ''), 'The claw drops into the pile!', '.crCanvas', .75);
        if (st === 'grab') return call('grab' + (v.play?.n ?? ''), 'Closing in… let’s see what it catches!', '.crCanvas', .78);
        if (v.play?.holding >= 0 && ['up', 'home'].includes(st))
          return call('lift' + v.play.n, (v.play.holding === 1 ? 'The gift box! ' : 'It’s got one! ') + 'Hang on tight!', '.crCanvas', .25, true);
        if (st === 'release') return call('release' + (v.play?.n ?? ''), 'The claw opens over the chute!', '.crCanvas', .45);
        break;
      }
      case 'pachinko':
        if (v.fever) return call('fever' + v.fever.round, 'Fever! Round ' + v.fever.round + ' of ' + v.fever.rounds + '!', '.paCanvas', .7, v.fever.round === 1);
        if (v.spin?.won) return call('win' + v.spin.n, 'Three in a row! Here comes fever!', '.paReels', .5, true);
        if (v.spin?.reach && v.spin.spinning[2]) return call('reach' + v.spin.n, 'Two match! Watch that last reel.', '.paReels', .5, true);
        if (v.spin?.spinning[2]) return call('spin' + v.spin.n, 'The reels are rolling!', '.paReels');
        break;
      case 'pusher': {
        if (v.token?.last?.ago < 1800) return call('token' + v.token.last.n, 'Scene token over the edge!', '.cpCanvas', .9, true);
        const r = v.recent?.[0];
        if (r?.ago < 1800 && r.won) return call('paid' + r.coin + '/' + !!r.gold, (r.gold ? 'Gold over the edge! ' : 'Off the shelf! ') + r.won + ' chips!', '.cpCanvas', .9, !!r.gold);
        if (v.drops && v.readyMs > 0) return call('drop' + v.drops, 'Another drop! Watch the front row.', '.cpCanvas', .35);
        break;
      }
    }
  }
  const panels = new Map();
  let paletteHighlight;
  let muted = false, quipsHidden = false, hidden = false;
  const quiet = () => hidden || (muted && quipsHidden);
  function setPreferences({ houseMuted = false, houseQuipsHidden = false, houseHidden = false } = {}) {
    if (muted === houseMuted && quipsHidden === houseQuipsHidden && hidden === houseHidden) return;
    const wasQuiet = quiet();
    muted = houseMuted;
    quipsHidden = houseQuipsHidden;
    hidden = houseHidden;
    for (const panel of panels.values()) panel.syncControls(wasQuiet !== quiet());
  }
  // Pre-compute the 64x64 roulette wheel pixel map once and resolve sRGB palette mixes in JS
  // so portrait() writes one ImageData instead of ~2,800 fillRect + CSS color-mix parses.
  const WHEEL_N = (() => {
    let n = 0;
    for (let y = 3; y <= 61; y++) for (let x = 1; x < 63; x++) {
      if (Math.hypot(x - 31.5, (y - 32) * 1.045) <= 30) n++;
    }
    return n;
  })();
  const wheelIdx = new Uint16Array(WHEEL_N);
  const wheelZone = new Uint8Array(WHEEL_N);
  const wheelAng = new Float32Array(WHEEL_N);
  {
    let k = 0;
    for (let y = 3; y <= 61; y++) for (let x = 1; x < 63; x++) {
      const u = x - 31.5, v = (y - 32) * 1.045, r = Math.hypot(u, v);
      if (r > 30) continue;
      wheelIdx[k] = y * 64 + x;
      if (r > 28.5) wheelZone[k] = 0;
      else if (r > 26) wheelZone[k] = 1;
      else if (r > 21) { wheelZone[k] = 3; wheelAng[k] = (Math.atan2(u, -v) / (2 * Math.PI) + 1) * 37; }
      else if (r > 19.5) wheelZone[k] = 2;
      else if (r > 17) wheelZone[k] = 4;
      else wheelZone[k] = 5;
      k++;
    }
  }
  const wheelImg = typeof ImageData !== 'undefined' ? new ImageData(64, 64) : null;
  const wheelBuf = wheelImg ? new Uint32Array(wheelImg.data.buffer) : null;
  const parseRgb = (s, fallback = [255, 196, 84]) => {
    if (!s) return fallback;
    if (s[0] === '#') {
      const n = parseInt(s.length === 4 ? s[1]+s[1]+s[2]+s[2]+s[3]+s[3] : s.slice(1, 7), 16);
      return Number.isNaN(n) ? fallback : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(s);
    return m ? [+m[1], +m[2], +m[3]] : fallback;
  };
  const mixRgb = (a, b, p) => [
    Math.round(a[0] * p + b[0] * (1 - p)),
    Math.round(a[1] * p + b[1] * (1 - p)),
    Math.round(a[2] * p + b[2] * (1 - p)),
  ];
  const rgbHex = c => '#' + ((1 << 24) | (c[0] << 16) | (c[1] << 8) | c[2]).toString(16).slice(1);
  const pack32 = c => (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0];
  const INK_RGB = [0x18, 0x0f, 0x21], WHITE_RGB = [255, 255, 255], POCKET_BASE = [0x32, 0x1f, 0x39];
  const INK_32 = pack32(INK_RGB), GREEN_32 = pack32([0x35, 0xda, 0xa2]), RIM_DARK_32 = pack32([0x21, 0x12, 0x29]), CORE_32 = pack32([0x39, 0x21, 0x3f]);
  let cachedPalKey = '', cachedPal = null;
  function getHousePalette(accentStr) {
    const key = accentStr + '|' + (paletteHighlight || '');
    if (key === cachedPalKey && cachedPal) return cachedPal;
    const accRgb = parseRgb(accentStr);
    const hiRgb = paletteHighlight ? parseRgb(paletteHighlight, accRgb) : accRgb;
    const trimRgb = mixRgb(accRgb, WHITE_RGB, .62);
    const lightRgb = mixRgb(accRgb, WHITE_RGB, .18);
    const fabricRgb = mixRgb(hiRgb, accRgb, .70);
    const shadeRgb = mixRgb(fabricRgb, INK_RGB, .55);
    const pocketShadowRgb = mixRgb(hiRgb, POCKET_BASE, .18);
    cachedPalKey = key;
    cachedPal = {
      accent: rgbHex(accRgb), trim: rgbHex(trimRgb), light: rgbHex(lightRgb),
      fabric: rgbHex(fabricRgb), shade: rgbHex(shadeRgb),
      acc32: pack32(accRgb), trim32: pack32(trimRgb), light32: pack32(lightRgb), pocketShadow32: pack32(pocketShadowRgb),
    };
    return cachedPal;
  }
  // Mix packed pixels directly so the wheel keeps its single ImageData upload.
  function lightPixel(color, amount) {
    const tint = amount > 0 ? 0xfffff9f5 : 0xff220b10;
    const a = Math.abs(amount), b = 256 - a;
    return 0xff000000 |
      ((((color & 0xff00ff) * b + (tint & 0xff00ff) * a) >>> 8) & 0xff00ff) |
      ((((color & 0xff00) * b + (tint & 0xff00) * a) >>> 8) & 0xff00);
  }
  function portrait(canvas, mood, phase, blink, talking = false, gaze = 0, accentOverride = '', fearOverride, lampX = 0, lit = false) {
    const c = canvas.getContext('2d'), ink = '#180f21';
    const pal = getHousePalette(accentOverride || getComputedStyle(canvas).color);
    const { accent, trim, light, fabric, shade, acc32, trim32, light32, pocketShadow32 } = pal;
    const down = mood === 'down', hurt = mood === 'hurt', smug = mood === 'smug';
    const fear = down ? 0 : (fearOverride !== undefined ? fearOverride : Number(canvas.closest('.mrHouse').dataset.fear) || 0);
    if (wheelBuf) {
      wheelBuf.fill(0);
      const lampY = Math.sqrt(1 - lampX * lampX);
      for (let k = 0; k < WHEEL_N; k++) {
        const z = wheelZone[k];
        let col;
        if (z === 0) col = INK_32;
        else if (z === 1 || z === 2) col = trim32;
        else if (z === 4) col = RIM_DARK_32;
        else if (z === 5) col = CORE_32;
        else {
          const a = (wheelAng[k] + phase) % 37;
          col = (a % 1) < .15 ? trim32 : a < 1 ? GREEN_32 : (Math.floor(a) & 1) ? acc32 : pocketShadow32;
        }
        if (!lit) {
          wheelBuf[wheelIdx[k]] = col;
          continue;
        }
        // Stepped lighting on the rounded bezel, with a narrower polished
        // reflection and a softer falloff across the recessed velvet face.
        const index = wheelIdx[k], x = index & 63, y = index >> 6;
        const facing = (x - 31.5) * lampX + (32 - y) * 1.045 * lampY;
        let amount = facing > 18 ? 68 : facing > 9 ? 28 : facing < -15 ? -112 : facing < -5 ? -62 : 0;
        if (z === 0) amount = facing > 26 ? 176 : facing > 18 ? 82 : 0;
        else if (z === 1 && facing > 24) col = light32;
        else if (z === 4) amount = facing < -12 ? 76 : -90;
        else if (z === 5) amount = facing > 6 ? 26 : facing < -6 ? -88 : 0;
        // The tilted brim cuts a moving shadow across the top of the wheel.
        const brimX = x + lampX * 7;
        if (brimX >= 5 && brimX < 36 && y < 22 - (brimX - 18) / 5) amount = -142;
        wheelBuf[index] = amount ? lightPixel(col, amount) : col;
      }
      c.putImageData(wheelImg, 0, 0);
    } else {
      c.clearRect(0, 0, 64, 64);
    }
    let lastFill = '';
    function box(x, y, w, h, color) { if (color !== lastFill) { c.fillStyle = color; lastFill = color; } c.fillRect(x, y, w, h); }
    // Scanline ellipses keep the outline crisp even at the smallest dealer size.
    function oval(x, y, rx, ry, color) {
      if (color !== lastFill) { c.fillStyle = color; lastFill = color; }
      for (let i = -ry; i <= ry; i++) {
        const w = Math.round(rx * Math.sqrt(1 - (i / (ry + .25)) ** 2));
        c.fillRect(x - w, y + i, 2*w + 1, 1);
      }
    }

    // A tilted silk hat with an ace of spades tucked behind the band.
    function brim(x, y, w, h, color) {
      for (let i = 0; i < w; i++) box(x+i, y-Math.round((x+i-18)/5), 1, h, color);
    }
    brim(10, 4, 21, 11, ink); brim(12, 5, 17, 7, '#473251'); brim(14, 5, 3, 6, shade);
    const glint = Math.round(lampX * 6);
    brim(12, 5, 17, 1, trim); brim(17 + glint, 5, 6, 1, '#f5fbff');
    brim(19 + glint, 6, 2, 4, trim);
    for (let row = 0; row < 11; row++) {
      const x = 29 - Math.floor(row / 3);
      box(x, row, 10, 1, ink);
      if (row && row < 10) box(x+1, row, 8, 1, '#fff4df');
    }
    box(30, 2, 1, 2, ink); box(33, 2, 1, 1, ink); box(32, 3, 3, 1, ink);
    box(31, 4, 5, 2, ink); box(33, 6, 1, 1, ink); box(32, 7, 3, 1, ink);
    brim(10, 11, 21, 3, fabric); brim(5, 14, 31, 3, ink); brim(7, 16, 27, 1, trim);
    if (lit) brim(15 + glint * 2, 14, 10, 1, '#e1eeff');
    for (let i = -3; i <= 3; i++) box(26-3+Math.abs(i), 10+i, 7-2*Math.abs(i), 1, trim);
    box(25, 9, 2, 2, light);

    // A round velvet bow under the chin.
    for (const x of [24, 39]) {
      oval(x, 58, 7, 5, ink); oval(x, 58, 5, 4, shade);
      oval(x, 57, 4, 3, fabric); box(x-1 + Math.round(lampX * 3), 55, 3, 2, light);
    }
    for (let i = -5; i <= 5; i++) {
      const w = 5 - Math.abs(i);
      box(31-w, 58+i, 2*w+2, 1, ink);
      if (w) {
        box(32-w, 58+i, w, 1, i < 0 ? light : trim);
        box(32, 58+i, w, 1, i < 0 ? accent : shade);
      }
    }
    if (mood === 'neutral') {
      for (const x of [24, 39]) {
        oval(x, 30, 4, 4, light);
        oval(x, 30, 2, 3, ink);
      }
      box(26, 40, 12, 2, light);
      return;
    }
    for (const [x, s] of [[24, 1], [39, -1]]) {
      if (down) {
        for (let i = -3; i <= 3; i++) for (const sign of [-1,1]) box(x+i, 31+i*sign, 2, 2, light);
        continue;
      }
      if (smug || hurt) oval(x-4*s, 37, 3, 1, '#f56788');
      if (blink || (smug && s === -1)) {
        for (let i = -4; i <= 4; i++) box(x+i, 30+Math.round(i*i/8), 1, 2, light);
      } else {
        oval(x, 30, 5, 5, light);
        const pupil = x + (gaze || s), y = gaze ? 31 : 30;
        oval(pupil, y, 3, 4, accent);
        oval(pupil, y-1, 2, 3, ink);
        const catchX = pupil - 1 + Math.round(lampX * 2);
        box(catchX, y-3, 2, 2, '#f5fbff'); box(pupil+1, y+2, 1, 1, light);
        if (!hurt) {
          // Lower the lids toward the nose, leaving the catchlights visible.
          const lift = mood === 'idle' && (fear === 3 || (fear === 2 && s === -1));
          for (let i = -5; i <= 5; i++) {
            const lid = 26 + Math.round(i*s*.2) - (lift ? 1 : 0);
            box(x+i, 25, 1, lid-24, ink);
          }
          box(catchX, 28, 2, 1, '#ffffff');
        }
      }
      // One skeptical eyebrow gives him away even while he's playing it cool.
      const raised = mood === 'idle' && fear && s === -1;
      const slope = hurt ? -.46 : smug ? .54 : raised ? -.08 * fear : .22;
      for (let i = -5; i <= 5; i++) {
        const y = (raised ? 20 : 21) + Math.round(i*s*slope);
        box(x+i, y, 1, 3, trim);
      }
    }
    if (fear >= 2 && mood === 'idle') {
      const y = 30 + phase % 5;
      box(48, y-3, 1, 3, '#86edff');
      oval(48, y, fear === 3 ? 2 : 1, 2, '#36bce7');
      box(47, y-1, 2, 1, '#dcffff');
    }
    if (hurt || down) {
      for (let i = -5; i <= 5; i++) box(31+i, 39+Math.round(i*i/10), 2, 2, light);
      if (hurt) {
        oval(45, 34, 2, 3, '#75eafa');
        if (talking) oval(32, 41, 3, 3, ink);
      }
    } else if (smug) {
      // Save the fang and the wide grin for a win.
      oval(32, 40, 7, talking ? 5 : 3, ink);
      for (let i = -7; i <= 7; i++) box(32+i, 38-Math.round((i+2)**2/30), 1, 2, light);
      box(35, 38, 3, 2, light); box(36, 40, 1, 1, light);
      if (talking) oval(32, 43, 4, 1, '#ff6989');
      else box(29, 41, 5, 1, '#fc6181');
    } else {
      // A slight lift at one corner keeps his resting expression wry.
      if (talking) {
        oval(32, 41, 5, 3, ink);
        box(30, 42, 4, 1, '#fc6181');
      }
      box(27, talking ? 38 : 40, 9, 2, light);
      box(36, talking ? 38 : 39, 2, 2, light);
    }
  }
  // The tables replace their controls and seat tags as play advances. Follow the
  // current balance throughout the flight, even if a button moves or the window resizes.
  function payouts(root, face, hands, motion) {
    const chips = [];
    let frame, started, flash, waiting, pending = 0, tokens = 0;
    let rectAt = 0, cachedBounds = null, cachedEnds = [null, null], cachedTargets = [null, null];
    const target = token => {
      const idx = token ? 1 : 0;
      const el = cachedTargets[idx];
      if (el?.isConnected) return el;
      return (cachedTargets[idx] = token ? root.querySelector('.bjBar .ico-tok') :
        root.querySelector('.bjBar .ico-chip') || root.querySelector('.me .ch'));
    };
    function clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      waiting = false;
      pending = tokens = 0;
      rectAt = 0; cachedBounds = null;
      flash?.cancel();
      for (const hand of hands) hand.action?.cancel();
      for (const chip of chips) chip.node.remove();
      chips.length = 0;
    }
    function burst(amount, token, now) {
      const count = token ? Math.min(amount, 3) : Math.min(9, 2 + Math.floor(Math.log2(1 + amount / 25)));
      const dest = target(token)?.getBoundingClientRect();
      if (!dest?.width) return;
      const hand = hands[dest.left + dest.width / 2 < face.getBoundingClientRect().left + face.offsetWidth / 2 ? 0 : 1];
      if (!quiet()) gesture(hand, 'offer', motion);
      const source = (quiet() ? face : hand).getBoundingClientRect();
      const x = source.left + source.width / 2, y = source.top + source.height * .62;
      for (let i = 0; i < count && chips.length < 20; i++) {
        const node = document.createElement('i');
        node.className = 'mhPayout' + (token ? ' gold' : '');
        node.setAttribute('aria-hidden', 'true');
        root.append(node);
        chips.push({ node, token, x, y, at: now + i * 48, arc: Math.random() * 45 + 50,
          spread: (i % 2 ? -1 : 1) * (24 + Math.random() * 48) });
      }
    }
    function tick(now) {
      frame = 0;
      if (!root.classList.contains('on') || root.inert || !face.isConnected || now - started > 5500) return clear();
      // Cat Derby holds the payout until the photo finish has been revealed.
      if (!waiting || root.querySelector('.dyResult.on')) {
        if (pending) burst(pending, false, now);
        if (tokens) burst(tokens, true, now);
        pending = tokens = 0;
        waiting = false;
      }
      if (!cachedBounds || now - rectAt >= 120) {
        rectAt = now;
        cachedEnds[0] = target(false)?.getBoundingClientRect() || null;
        cachedEnds[1] = target(true)?.getBoundingClientRect() || null;
        cachedBounds = root.getBoundingClientRect();
      }
      const ends = cachedEnds, bounds = cachedBounds;
      for (let i = chips.length - 1; i >= 0; i--) {
        const { node, token, x, y, at, arc, spread } = chips[i];
        const r = ends[Number(token)], t = Math.min(1, (now - at) / 640);
        if (t < 0) continue;
        if (!r?.width || t === 1) {
          node.remove();
          chips.splice(i, 1);
          if (r?.width && !chips.some(c => c.token === token)) {
            flash = target(token)?.animate([{ filter: 'brightness(2) drop-shadow(0 0 6px #ffd66a)' }, { filter: 'none' }], 330);
          }
          continue;
        }
        const curve = 4 * t * (1 - t);
        const dx = r.left + r.width / 2 - x, dy = r.top + r.height / 2 - y;
        const px = x + dx*t + spread*curve - bounds.left;
        const py = y + dy*t - Math.min(arc, Math.max(0, dy/4 + y/2 - 10))*curve - bounds.top;
        const scale = .58 + .57*curve;
        node.style.opacity = Math.min(1, t*10, (1-t)*9);
        node.style.transform = `translate3d(${px}px,${py}px,0) rotate(${t*360}deg) scale(${scale}) rotateY(${t*540}deg)`;
      }
      if (chips.length || pending || tokens) frame = requestAnimationFrame(tick);
    }
    function pay(amount, token = false, photo = false) {
      if (hidden || !motion || !Number.isSafeInteger(amount) || amount <= 0 || root.inert) return;
      if (token) tokens += amount;
      else pending += amount;
      if (!token) waiting = photo;
      started = performance.now();
      if (!frame) frame = requestAnimationFrame(tick);
    }
    return { pay, clear };
  }
  // Only a running gesture reveals a glove. Cancelling one leaves no visible hand.
  // Both animations start on the same document timeline tick. Project the
  // pose after animating it, so rotation and squash use the sprite's pivot.
  function animatePair(node, frames, timing) {
    const body = node.animate(frames, timing);
    const shadow = node.projection.animate(frames, timing);
    return { cancel() { body.cancel(); shadow.cancel(); } };
  }
  function gesture(hand, pose, motion) {
    hand.action?.cancel();
    hand.projection.dataset.pose = hand.dataset.pose = pose;
    if (pose === 'brush') {
      // The right glove is mirrored. Sweep each lapel from the bow outwards.
      const tucked = { opacity: 0, transform: 'translate(10%, 50%) scale(.5)' };
      const reach = { opacity: 1, transform: 'translate(158%, 5%) rotate(32deg)' };
      const flick = { opacity: 1, transform: 'translate(48%, 65%) rotate(-30deg)' };
      hand.action = animatePair(hand.firstElementChild, [tucked, reach, flick, reach, flick, tucked],
        { delay: hand.classList.contains('right') ? 360 : 0, duration: 660, easing: 'ease-in-out' });
      return;
    }
    const wave = pose === 'wave';
    const angles = wave ? [-10, 8, -6] : pose === 'offer' ? [-5, 10, 0] : [-6, 5, 0];
    const hidden = { opacity: 0, transform: 'translateY(35%) scale(.45)' };
    const frames = motion ? [hidden, ...angles.map((angle, i) => ({
      opacity: 1, transform: `translateY(${i % 2 ? -5 : 0}%) rotate(${angle}deg)`,
    })), hidden] : [{ opacity: 1 }, { opacity: 1 }];
    hand.action = animatePair(hand.firstElementChild, frames, {
      duration: wave ? 1050 : 520, easing: 'ease-in-out',
    });
  }
  // A pair of pixel-art dealer gloves. The mirrored outer elements bob separately
  // from the inner gesture, so tossing a chip doesn't restart the hover.
  function glove(side) {
    const hand = document.createElement('i');
    hand.className = 'mhHand ' + side;
    hand.setAttribute('aria-hidden', 'true');
    hand.innerHTML = `<svg viewBox="0 0 64 64" fill="none" stroke-linejoin="round" stroke-linecap="round">
      <g class="mhCuff">
      <path fill="var(--mh-shadow)" stroke="#1c1126" stroke-width="5" d="M14 43H49V56L45 60H18L14 56Z"/>
      <path fill="var(--mh-accent)" d="M17 47H44V56H19L17 54Z"/>
      <path stroke="var(--mh-trim)" stroke-width="3" d="M19 51H24M39 51H43"/>
      <path fill="var(--mh-trim)" stroke="var(--mh-shadow)" stroke-width="2" d="M31 46L38 53L31 60L24 53Z"/>
      <path fill="#fff4af" d="M31 48L34 51L30 55L27 52Z"/>
      </g>
      <g class="mhWave">
        <!-- Spread fingers, raised wrist and an open palm facing the player. -->
        <path fill="#bba7c8" stroke="#211329" stroke-width="4.5" d="M15 46Q7 41 5 30L2 21Q2 14 8 15L15 24L10 10Q10 4 16 5Q19 5 24 20L23 6Q25 0 31 4L34 20L38 8Q43 3 47 9L43 29L51 23Q57 19 61 26L52 38Q48 48 37 49H23Z"/>
        <path fill="#fff4da" d="M17 42Q10 38 8 30L5 19Q6 16 9 21L16 29L19 27L13 10Q14 6 17 11L23 25L27 24L26 7Q27 4 30 7L32 24H36L41 10Q44 7 44 12L40 32L46 31L54 25Q58 23 57 27L49 35Q44 44 32 45Z"/>
        <path stroke="#b593aa" stroke-width="2.8" d="M45 30Q35 32 34 39M19 31Q25 28 32 30"/>
        <path stroke="#fff" stroke-width="3" d="M16 13L19 20M28 9L29 17M41 14L39 20M19 35L23 39"/>
      </g>
      <g class="mhOpen">
        <!-- Back of the glove, with the cuff above the knuckles and the fingers hanging forward. -->
        <path fill="#b69fc0" stroke="#201229" stroke-width="5" d="M15 17Q27 12 44 16Q51 18 53 28L60 37Q63 47 54 47L48 42L47 51Q44 60 37 55Q30 64 24 56Q14 60 12 51Q3 51 4 42L6 30Q7 21 15 17Z"/>
        <path fill="#e7d6df" d="M9 29Q12 19 19 18L42 18Q48 19 51 30L58 39Q59 44 55 44L46 37L44 50Q43 55 38 52L35 49Q32 61 26 53L23 50Q18 57 14 49L13 45Q6 49 7 42Z"/>
        <path fill="#fff4db" d="M10 29Q14 19 21 19H41Q47 20 48 29L54 37L46 33L42 43Q40 48 36 44L33 49Q30 53 26 47L22 45Q19 51 15 43L13 40Q6 44 8 36Z"/>
        <path stroke="#fff" stroke-width="4" d="M14 30Q17 23 24 23M11 37L12 35M18 42L19 40"/>
        <path stroke="#8d7089" stroke-width="3" d="M13 49L15 40M24 55L25 43M37 54L36 43M48 42L45 36"/>
        <path stroke="#b193a6" stroke-width="2.8" d="M22 26L19 33M30 25L29 34M38 26L39 33"/>
      </g>
      <g class="mhFist">
      <!-- Scalloped knuckles over a lavender shadow. -->
      <path fill="#ae94bc" stroke="#1c1126" stroke-width="5" d="M14 46Q4 41 4 29V23Q4 13 13 12Q17 4 26 7Q33 1 41 7Q53 6 55 19L55 25Q63 30 58 40Q54 48 44 49H21Z"/>
      <path fill="#e4cfe0" d="M7 27V22Q7 15 15 14Q19 7 27 10Q33 4 41 10Q53 8 52 26L48 39L36 45H20Q7 41 7 27Z"/>
      <path fill="#fff3d8" d="M7 26V22Q7 15 15 14Q19 7 27 10Q33 4 41 10Q52 9 51 23L43 26L35 33L23 39H16Q8 36 7 26Z"/>
      <path stroke="#fff" stroke-width="4" d="M11 22L14 18M19 15L23 13M30 12L35 10M43 14H45"/>
      <path stroke="#b797ab" stroke-width="3" d="M16 27L18 32M26 24L27 29M37 21L37 24"/>
      <path stroke="#e3bfc1" stroke-width="2" d="M16 14L15 17M27 10L26 14M41 10L40 14"/>
      <!-- Curled thumb across the palm. -->
      <path fill="#e0c6d8" stroke="#775573" stroke-width="3" d="M52 26Q44 22 33 26Q26 29 30 36Q33 40 42 37L48 42"/>
      <path fill="#fff6de" d="M56 33Q54 25 44 26L34 28Q29 30 33 35H43L49 39L54 37Z"/>
      <path stroke="#fff" stroke-width="3" d="M37 30L45 28"/>
      </g>
    </svg>`;
    return hand;
  }
  // Keep the table's layout anchor intact. Drag and inertia share one offset,
  // independent of the dealer's hover and additive reaction animations.
  function movable(root, el, face, motion, onThrow, placeSpeech, cancelVisit) {
    const plaque = el.querySelector('.mhControls'), bar = root.querySelector('.bjBar');
    let x = 0, y = 0, vx = 0, vy = 0, frame, last, drag, bounds;
    const trail = [];
    let lastPrint = -Infinity;
    let angle = 0, spin = 0, settle, shake, airborne = false;
    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const edges = {};
    for (const side of ['left', 'right', 'top', 'bottom']) {
      const edge = document.createElement('div');
      edge.className = 'mhEdge mhEdge-' + side;
      edge.setAttribute('aria-hidden', 'true');
      root.append(edge);
      edges[side] = edge;
    }
    function highlight(side, distance, speed = 0) {
      const edge = edges[side];
      const opacity = .6 * clamp(1 - distance / (bounds.size * .5), 0, 1);
      if (edge.style.opacity !== String(opacity)) edge.style.opacity = opacity;
      if (speed < 160) return;
      const heat = clamp((speed - 350) / 1800, 0, 1);
      for (const effect of edge.getAnimations()) effect.cancel();
      edge.animate([{ offset: 0, opacity: .72 + heat * .28,
        color: 'color-mix(in srgb, #ff2438 ' + heat * 100 + '%, white)' }],
        { duration: 380, easing: 'ease-out' });
    }
    // Reuse a short ring of sprite snapshots. Only the portrait leaves a trail.
    function print(now) {
      if (now - lastPrint < 22 || Math.hypot(vx, vy) < 240) return;
      lastPrint = now;
      let ghost = trail.length === 7 ? trail.shift() : null;
      if (!ghost) {
        ghost = document.createElement('canvas');
        ghost.width = ghost.height = 64;
        ghost.className = 'mhTrail';
        ghost.setAttribute('aria-hidden', 'true');
        el.before(ghost);
      }
      trail.push(ghost);
      const ctx = ghost.getContext('2d');
      ctx.clearRect(0, 0, 64, 64);
      ctx.drawImage(face, 0, 0);
      ghost.style.width = bounds.size + 'px';
      const pose = 'translate3d(' + (bounds.homeX + x) + 'px,' + (bounds.homeY + y) + 'px,0) ' + face.style.transform;
      ghost.animate([{ opacity: .42, transform: pose }, { opacity: 0, transform: pose + ' scale(.55)' }], 150);
    }
    function measure() {
      const scene = root.getBoundingClientRect(), parent = el.offsetParent.getBoundingClientRect();
      const a = el.getBoundingClientRect(), b = plaque.getBoundingClientRect();
      const left = parent.left + el.offsetLeft, top = parent.top + el.offsetTop;
      const bottom = bar?.offsetHeight ? bar.getBoundingClientRect().top : scene.bottom;
      const pad = Math.ceil(a.width * .14) + 3;
      el.style.setProperty('--mh-width', scene.width + 'px');
      bounds = {
        homeX: el.offsetLeft, homeY: el.offsetTop, size: a.width,
        gravity: Math.max(1500, (bottom - scene.top) * 2.8),
        left: scene.left + pad - left - Math.min(-a.width * .3, b.left - a.left),
        right: scene.right - pad - left - Math.max(a.width * 1.3, b.right - a.left),
        top: scene.top + pad - top - Math.min(0, b.top - a.top),
        bottom: bottom - pad - top - Math.max(a.height, b.bottom - a.top),
        center: left + a.width / 2, mid: (scene.top + bottom - a.height) / 2 - top,
        plaqueSide: b.left >= a.right ? 1 : b.right <= a.left ? -1 : 0,
        sceneLeft: scene.left, sceneRight: scene.right,
      };
    }
    function render(returning = false, impactX = 0, impactY = 0) {
      // The rail anchor can be closer to the edge than the bounce limits.
      if (!returning) {
        x = clamp(x, bounds.left, bounds.right);
        y = clamp(y, bounds.top, bounds.bottom);
      }
      el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
      const center = bounds.center + x;
      const leftRoom = center - bounds.sceneLeft, rightRoom = bounds.sceneRight - center;
      const right = bounds.plaqueSide ? bounds.plaqueSide < 0 : rightRoom > leftRoom;
      const room = (right ? rightRoom : leftRoom) - bounds.size - 24;
      el.classList.toggle('mhRight', right);
      el.classList.toggle('mhStack', room < 140);
      el.style.setProperty('--mh-room', Math.floor(room) + 'px');
      el.style.setProperty('--mh-center', leftRoom + 'px');
      el.classList.toggle('mhAbove', y > bounds.mid);
      highlight('left', x - bounds.left, -impactX);
      highlight('right', bounds.right - x, impactX);
      highlight('top', y - bounds.top, -impactY);
      highlight('bottom', bounds.bottom - y, impactY);
    }
    // Reconcile a new anchor with the pose that was actually on screen.
    // Add to the underlying transform so reactions and dragging can continue.
    let glide;
    function cancelGlide() {
      glide?.cancel();
      glide = null;
    }
    function glideFrom(from) {
      cancelGlide();
      if (!motion || !from?.width || el.hidden || !root.classList.contains('on')) return;
      const to = el.getBoundingClientRect();
      if (!to.width) return;
      const dx = from.left - to.left + (from.width - to.width) / 2;
      const dy = from.top - to.top + (from.height - to.height) / 2;
      const scale = from.width / to.width, distance = Math.hypot(dx, dy);
      if (distance < .5 && Math.abs(scale - 1) < .001) return;
      glide = el.animate([
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale + ')' },
        { transform: 'translate(0px,0px) scale(1)' },
      ], { id: 'drift-glide', composite: 'add', duration: clamp(220 + distance * .55, 220, 850), easing: 'ease-in-out' });
      glide.onfinish = placeSpeech;
    }
    function layout() {
      if (!el.classList.contains('mhMoved') || !el.offsetParent) return;
      const from = el.getBoundingClientRect(), oldX = x, oldY = y;
      measure();
      render();
      if (!drag && !airborne && (x !== oldX || y !== oldY)) glideFrom(from);
    }
    function stop() {
      airborne = false;
      cancelAnimationFrame(frame);
      settle?.cancel();
      shake?.cancel();
      if (el.hidden) clearEdges();
      for (const ghost of trail) ghost.remove();
      trail.length = 0;
      lastPrint = -Infinity;
      if (drag && drag.handle.hasPointerCapture(drag.id)) drag.handle.releasePointerCapture(drag.id);
      drag = null;
      el.classList.remove('mhMoving');
      face.style.removeProperty('transform');
      placeSpeech();
    }
    function clearEdges() {
      for (const edge of Object.values(edges)) {
        for (const effect of edge.getAnimations()) effect.cancel();
        edge.style.opacity = 0;
      }
    }
    function reset(smooth = false) {
      const from = smooth && el.getBoundingClientRect();
      cancelVisit();
      cancelGlide();
      stop();
      clearEdges();
      x = y = 0;
      el.classList.remove('mhMoved', 'mhAbove', 'mhRight', 'mhStack');
      el.style.removeProperty('--mh-room');
      el.style.removeProperty('transform');
      el.style.removeProperty('--mh-center');
      placeSpeech();
      if (smooth) glideFrom(from);
    }
    function interrupt() {
      if (airborne || (drag?.interrupted && !drag.moved && !el.classList.contains('mhMoved'))) reset(true);
      else stop();
    }
    function recover(now) {
      const fromX = x, fromY = y;
      const remaining = (angle + 540) % 360 - 180;
      settle = animatePair(face, [{ transform: 'rotate(' + remaining + 'deg)' }, { transform: 'rotate(0deg)' }],
        { duration: 320, easing: 'cubic-bezier(.18,.8,.3,1.2)' });
      face.style.removeProperty('transform');
      function glide(time) {
        if (el.hidden || !root.classList.contains('on')) return reset();
        const t = clamp((time - now - 320) / 680, 0, 1);
        if (t === 1) {
          reset();
          onThrow('recover');
          return;
        }
        const progress = t * t * (3 - 2 * t);
        x = fromX * (1 - progress);
        y = fromY * (1 - progress) ** 1.5;
        render(true);
        frame = requestAnimationFrame(glide);
      }
      frame = requestAnimationFrame(glide);
    }
    function tick(now) {
      if (el.hidden || !root.classList.contains('on')) return reset();
      const dt = clamp((now - last) / 1000, 0, .04);
      last = now;
      print(now);
      x += vx * dt;
      y += vy * dt + .5 * bounds.gravity * dt * dt;
      vy += bounds.gravity * dt;
      const hitX = x < bounds.left || x > bounds.right;
      const floor = y >= bounds.bottom, ceiling = y < bounds.top;
      // Remove the speed gained beyond the floor during a long frame.
      if (floor) vy = Math.sqrt(Math.max(0, vy * vy - 2 * bounds.gravity * (y - bounds.bottom)));
      angle = (angle + spin * dt) % 360;
      if (hitX) spin *= -.8;
      if (ceiling) spin *= -.65;
      const wall = hitX && Math.abs(vx) > 230;
      const vertical = ceiling || (floor && vy > 480);
      if (wall || vertical) {
        onThrow(wall ? 'wall' : ceiling ? 'ceiling' : 'floor');
        // A corner strike kicks both axes, with one recoil and one sound.
        if (motion && !root.inert) {
          const dx = wall ? clamp(vx / 450, -7, 7) : 0;
          const dy = vertical ? clamp(vy / 450, -7, 7) : 0;
          shake?.cancel();
          shake = root.animate([0, 1, -.65, .35, -.15, 0].map(k => ({
            translate: k * dx + 'px ' + k * dy + 'px'
          })), { duration: 160, composite: 'add' });
        }
      }
      render(false, hitX ? vx : 0, floor || ceiling ? vy : 0);
      if (hitX) vx *= -.9;
      if (ceiling) vy *= -.84;
      if (floor) vy = vy < Math.max(160, bounds.gravity * .045) ? 0 : -vy * .74;
      if (floor && vy) spin = spin * .6 + vx * .13;
      spin *= Math.exp((floor && !vy ? -5 : -.62) * dt);
      vx *= Math.exp((floor && !vy ? -6 : -.85) * dt);
      vy *= Math.exp(-.65 * dt);
      face.style.transform = 'rotate(' + angle + 'deg)';
      if (floor && !vy && Math.abs(vx) < 35) return recover(now);
      frame = requestAnimationFrame(tick);
    }
    face.title = 'Drag to move · Flick to throw · Double-click to reset';
    plaque.title = 'Drag to move · Double-click to reset';
    function begin(e) {
      if (e.button !== 0 || !e.isPrimary || drag) return;
      e.preventDefault();
      e.stopPropagation();
      const from = el.getBoundingClientRect();
      cancelVisit();
      cancelGlide();
      stop();
      const base = el.getBoundingClientRect();
      const dx = from.left - base.left + (from.width - base.width) / 2;
      const dy = from.top - base.top + (from.height - base.height) / 2;
      const interrupted = Math.hypot(dx, dy) > .5 || Math.abs(from.width - base.width) > .5;
      measure();
      if (interrupted) {
        x += dx;
        y += dy;
        render(true);
        glideFrom(from);
      }
      const handle = e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      drag = { handle, interrupted, id: e.pointerId, start: e, x, y, samples: [e] };
      el.classList.add('mhMoving');
      delete el.querySelector('q').dataset.side;
    }
    function move(e) {
      if (drag?.id !== e.pointerId) return;
      e.stopPropagation();
      const dx = e.clientX - drag.start.clientX, dy = e.clientY - drag.start.clientY;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      el.classList.add('mhMoved');
      x = drag.x + dx;
      y = drag.y + dy;
      render();
      const samples = drag.samples;
      samples.push(e);
      while (samples.length > 1 && e.timeStamp - samples[0].timeStamp > 100) samples.shift();
    }
    function release(e) {
      if (drag?.id !== e.pointerId) return;
      move(e);
      if (!drag.moved) return interrupt();
      const sample = drag.samples[0];
      drag = null;
      const dt = Math.max(12, e.timeStamp - sample.timeStamp) / 1000;
      vx = (e.clientX - sample.clientX) / dt;
      vy = (e.clientY - sample.clientY) / dt;
      const speed = Math.hypot(vx, vy);
      if (e.currentTarget === plaque || !motion || speed < 320) return stop();
      const gain = Math.min(1.35, 6000 / speed);
      vx *= gain;
      vy *= gain;
      angle = 0;
      airborne = true;
      spin = Math.sign(vx || -vy) * clamp(speed * gain * .48, 420, 1100);
      onThrow('launch');
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
    for (const handle of [face, plaque]) {
      handle.addEventListener('pointerdown', begin);
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', release);
      for (const type of ['pointercancel', 'lostpointercapture']) {
        handle.addEventListener(type, e => { if (drag?.id === e.pointerId) interrupt(); });
      }
      handle.addEventListener('click', e => e.stopPropagation());
      handle.addEventListener('dblclick', e => {
        e.stopPropagation();
        if (!e.target.closest('button')) reset(true);
      });
    }
    window.addEventListener('blur', interrupt);
    const observer = new ResizeObserver(layout);
    for (const node of [root, el, plaque, el.parentElement]) observer.observe(node);
    return { layout, glideFrom, cancelGlide, stop: interrupt, get airborne() { return airborne; } };
  }
  function create(root, game) {
    const el = document.createElement('aside');
    el.className = 'mrHouse';
    el.innerHTML = '<section class="mhActor"><canvas width="64" height="64"></canvas></section><div class="mhControls"><span class="mhBank"></span><div class="mhTrack" role="meter" aria-label="Mr. House BANK" aria-valuemin="0"><i></i></div></div><q><strong>MR. HOUSE</strong></q>';
    const controls = el.querySelector('.mhControls');
    const words = document.createTextNode('');
    el.querySelector('q').append(words);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'mhMute';
    toggle.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2 7h3l5-4v14l-5-4H2z" fill="currentColor"/>
      <path class="mhSound" d="M13 7q3 3 0 6M16 4q5 6 0 12"/>
      <path class="mhSilent" d="M13 8l5 5m0-5-5 5"/>
    </svg>`;
    const bubble = document.createElement('button');
    bubble.type = 'button';
    bubble.className = 'mhQuips';
    bubble.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 3h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H9l-5 3v-3a3 3 0 0 1-2-3V6a3 3 0 0 1 3-3Z"/>
      <path class="mhSound" d="M6 9h.1M10 9h.1M14 9h.1"/>
      <path class="mhSilent" d="M2 2l16 16"/>
    </svg>`;
    const eye = document.createElement('button');
    eye.type = 'button';
    eye.className = 'mhVisibility';
    eye.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
      <path d="M1.5 10Q10 -3 18.5 10Q10 23 1.5 10Z"/><circle cx="10" cy="10" r="2.7"/>
      <path class="mhSilent" d="M3 3l14 14"/>
    </svg>`;
    controls.prepend(toggle, bubble, eye);
    for (const button of [toggle, bubble, eye]) {
      button.addEventListener('pointerdown', e => e.stopPropagation());
      button.addEventListener('click', e => {
        e.stopPropagation();
        const change = button === toggle ? { houseMuted: !muted } : button === eye ? { houseHidden: !hidden } : { houseQuipsHidden: !quipsHidden };
        setPreferences({ houseMuted: muted, houseQuipsHidden: quipsHidden, houseHidden: hidden, ...change });
        window.drift.patch({ sfx: change });
      });
    }
    const hands = [glove('left'), glove('right')];
    const actor = el.querySelector('.mhActor');
    const floorShadow = document.createElement('i');
    floorShadow.className = 'mhFloorShadow';
    floorShadow.setAttribute('aria-hidden', 'true');
    const beam = document.createElement('i');
    beam.className = 'mhBeam';
    const projection = document.createElement('i');
    projection.className = 'mhProjection';
    const face = actor.querySelector('canvas');
    const silhouette = face.projection = face.cloneNode(false);
    const shadowCtx = silhouette.getContext('2d');
    projection.append(silhouette);
    for (const hand of hands) {
      const copy = hand.projection = hand.cloneNode(true);
      copy.classList.replace('mhHand', 'mhShadowHand');
      hand.firstElementChild.projection = copy.firstElementChild;
      projection.append(copy);
    }
    floorShadow.append(projection);
    actor.append(...hands, beam, floorShadow);
    // Map the top centre of the 100vh shaft to a fixed lamp above the screen.
    // Measure the rendered actor so throws and animated visit scales count too.
    let lightFrame = 0, lampX = 0, lastPose, lampTimer;
    function switchLamp(on, silent = false) {
      clearTimeout(lampTimer);
      if (on) lampTimer = setTimeout(() => switchLamp(el.classList.contains('mhMoving')), 4700);
      if (actor.classList.contains('lit') === on) return;
      actor.classList.toggle('lit', on);
      if (on) syncLight();
      if (lastPose) drawFace(...lastPose);
      if (!silent && !muted && !root.inert && root.classList.contains('on')) {
        window.drift.cmd({ type: 'sfx', name: on ? 'bjLampOn' : 'bjLampOff' });
      }
    }
    function lightAction() {
      // Pointer release, impact quips and reactions can all request the lamp.
      if (!movement.airborne && !el.hidden && !quiet() && mood !== 'down') switchLamp(true);
    }
    function syncLight() {
      if (!actor.classList.contains('lit') || movement.airborne || hidden || el.hidden ||
          !el.isConnected || !root.classList.contains('on')) return;
      const box = actor.getBoundingClientRect();
      if (!box.width || !innerHeight) return;
      const scale = box.width / parseFloat(getComputedStyle(actor).width);
      const height = innerHeight * scale;
      const anchorX = box.left + box.width / 2, anchorY = box.top + box.height * .96;
      const toLamp = innerWidth / 2 - anchorX;
      const angle = Math.atan2(toLamp, anchorY + innerHeight * .35);
      // The beam and pool share the actor's local foot point. Only the
      // direction to the overhead source changes as he travels.
      const shear = -toLamp / height;
      const stretch = (anchorY + innerHeight * .35) / height;
      beam.style.transform = `matrix(1,0,${shear},${stretch},0,0)`;
      projection.style.transform = 'skewX(' + (-angle) + 'rad) scaleY(-.3024)';
      // Quantize to pixel-sized changes and preserve the current expression.
      const direction = Math.round(16 * Math.sin(angle)) / 16;
      if (direction !== lampX) {
        lampX = direction;
        actor.style.setProperty('--mh-lamp-x', lampX);
        if (lastPose) drawFace(...lastPose);
      }
      if (el.getAnimations().length || root.getAnimations().length) queueLight();
    }
    function queueLight() {
      if (lightFrame || !actor.classList.contains('lit')) return;
      lightFrame = requestAnimationFrame(() => {
        lightFrame = 0;
        syncLight();
      });
    }
    new MutationObserver(queueLight).observe(el, { attributes: true, attributeFilter: ['style', 'hidden'] });
    const lightSize = new ResizeObserver(queueLight);
    lightSize.observe(actor);
    lightSize.observe(root);
    const felt = root.querySelector('.bjFelt,.rlFelt,.pkFelt,.scFelt,.dyFelt,.mnFelt');
    (felt || root).append(el);
    let positionCabinet, tableSide = game === 'roulette' || game === 'derby' ? 1 : -1;
    if (!felt) {
      // Keep the mascot below a cabinet panel with room for him, including when players join.
      const side = root.querySelector('.paSide,.stSide,.cpSide,.crSide');
      const players = root.querySelector('.paPlayers,.stPlayers,.cpPlayers,.crPlayers');
      const cab = root.querySelector('.paCab,.stCab,.cpCab,.crCab');
      function place() {
        if (el.hidden || !root.clientWidth) return;
        const r = root.getBoundingClientRect(), machine = cab.getBoundingClientRect();
        const options = [side, players].map(p => p.getBoundingClientRect());
        if (game === 'stacker' || game === 'crane') options.reverse();
        const free = options.find(p => p.bottom + el.offsetHeight + 100 < r.top + r.height * .83);
        const x = free ? free.left + free.width/2 : (machine.right + r.right)/2;
        const half = Math.max(el.offsetWidth * 1.62, controls.offsetWidth)/2 + 8;
        const center = Math.max(half, Math.min(r.width - half, x - r.left));
        tableSide = r.left + center < machine.left + machine.width / 2 ? 1 : -1;
        el.classList.toggle('mhCabRight', center < r.width / 2);
        const top = free ? free.bottom - r.top + 18 : machine.top - r.top + machine.height * .32;
        // Keep the old anchor in proportion when the window itself changes size.
        if (!r.width || !r.height) return;
        if (Math.abs(parseFloat(el.style.left) * r.width / 100 - center) < .5 &&
            Math.abs(parseFloat(el.style.top) * r.height / 100 - top) < .5) return;
        const from = el.style.left && el.getBoundingClientRect();
        if (from) {
          cancelVisit();
          movement.cancelGlide();
        }
        el.style.left = center * 100 / r.width + '%';
        el.style.top = top * 100 / r.height + '%';
        movement.layout();
        placeSpeech();
        if (from) movement.glideFrom(from);
      }
      positionCabinet = place;
      window.addEventListener('resize', place);
      const observer = new ResizeObserver(place);
      for (const node of [root, side, players, cab, el]) observer.observe(node);
    }
    const line = el.querySelector('q'), track = el.querySelector('.mhTrack'), bankEl = el.querySelector('.mhBank');
    let phase = 0, mood = '', seq, spoke = -Infinity, lastHp, timer, fear = 0, cachedAccent = '', idleTimer = 0;
    const drawFace = (m, ph, bl, talk = false, gz = 0) => {
      if (!cachedAccent) cachedAccent = getComputedStyle(face).color;
      lastPose = [m, ph, bl, talk, gz];
      const lit = actor.classList.contains('lit');
      portrait(face, m, ph, bl, talk, gz, cachedAccent, fear, lit ? lampX : 0, lit);
      if (lit) {
        shadowCtx.clearRect(0, 0, 64, 64);
        shadowCtx.drawImage(face, 0, 0);
      }
    };
    const worries = [
      [],
      ['I should check the books.', 'Is it warm in here?', 'Still plenty in the vault. Plenty.'],
      ['My hands are shaking.', 'Who turned off the air?', 'That was my rainy day fund!'],
      ['Please. Just one small bet.', 'I can hear the vault echo!', 'Do you take IOUs?'],
    ];
    const counts = {};
    let out = false, lossCount = 0, boss = false, storyTimer;
    function quip(key, lines, amount) {
      const i = counts[key] ?? Math.floor(Math.random() * lines.length);
      counts[key] = (i + 1) % lines.length;
      return lines[i].replace('#', amount?.toLocaleString('en-US') || '');
    }
    let streak = 0;
    const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const movement = movable(root, el, face, motion, thrown, placeSpeech, cancelVisit);
    face.addEventListener('pointerdown', lightAction);
    face.addEventListener('pointerup', lightAction);
    const voices = { idle: 'bjHouse', smug: 'bjHouseLaugh', hurt: 'bjHouseHurt', down: 'bjHouseDown' };
    const flight = payouts(root, face, hands, motion);
    let hideSpeech, mouthTimer, paid, restTimer;
    let bounce, tilt, wheelTimer, gaze = 0, lastCue, lastBeat = -Infinity;
    let lastOuch = -Infinity;
    const throwSounds = { launch: 'bjThrow', wall: 'bjWall', ceiling: 'bjCeiling', floor: 'bjLand' };
    const impacts = {
      wall: ['Ow! That’s a load-bearing wall.', 'That’s coming out of your chips.', 'I just had that painted!', 'I said hit the table!', 'My hat! Mind the hat!'],
      ceiling: ['So that’s where the dust went.', 'I can see the chandelier!', 'There goes the security deposit.'],
      floor: ['The House always lands. Eventually.', 'Who put the floor there?', 'I liked it better up there.', 'The felt looked softer.'],
    };
    function thrown(kind) {
      if (kind === 'launch') switchLamp(false);
      else if (kind === 'recover') lightAction();
      if (quiet() || root.inert || mood === 'down') return;
      stopMotion();
      if (kind === 'recover') {
        if (mood === 'hurt') draw('idle');
        for (const hand of hands) gesture(hand, 'brush', motion);
        tilt = animatePair(face, [{ rotate: '0deg' }, { rotate: '8deg' }, { rotate: '-8deg' },
          { rotate: '4deg' }, { rotate: '0deg' }], { duration: 1020, easing: 'ease-in-out' });
        return;
      }
      const launch = kind === 'launch', wall = kind === 'wall';
      if (!muted && root.classList.contains('on')) window.drift.cmd({ type: 'sfx', name: throwSounds[kind] });
      if (launch) {
        draw('hurt');
        for (const hand of hands) gesture(hand, 'wave', motion);
      }
      const squash = launch ? '.85 1.16' : wall ? '.66 1.22' : '1.22 .66';
      tilt = animatePair(face, [{ scale: '1' }, { scale: squash, offset: .18 },
        { scale: wall ? '1.12 .9' : '.9 1.12' }, { scale: '1' }], 290);
      if (launch || performance.now() - lastOuch < 1550) return;
      lastOuch = performance.now();
      draw('hurt');
      speak(boss && wall ? quip('bossWall', bossLines.wall) : quip(kind, impacts[kind]));
    }
    function stopMotion() {
      bounce?.cancel();
      tilt?.cancel();
      clearInterval(wheelTimer);
      gaze = 0;
    }
    function react(kind, direction = 1) {
      if (!motion || quiet() || root.inert || !root.classList.contains('on')) return;
      // Let a reaction finish across rapid payouts instead of resetting the
      // portrait and the nameplate halfway through a tilt.
      const hurt = kind === 'hurt', down = kind === 'down', watch = kind === 'watch';
      if (!down && bounce?.playState === 'running') return;
      const startTilt = getComputedStyle(face).transform;
      stopMotion();
      const dx = direction * (hurt ? -9 : watch ? 7 : 3);
      const duration = down ? 850 : watch ? 720 : 560;
      const dip = down ? 8 : hurt ? 5 : 3;
      // Keep the reaction independent of the visit's transform animation.
      bounce = el.animate(['0px 0px', '0px 2px', dx + '% ' + dip + 'px',
        (-dx / 3) + '% 0px', '0px 0px'].map(translate => ({ translate })),
        { duration, easing: 'ease-in-out', composite: 'add' });
      syncLight();
      const angle = direction * (down ? 32 : hurt ? -19 : watch ? 10 : 14);
      tilt = animatePair(face, [
        { transform: startTilt }, { transform: 'scale(1.08,.89)' },
        { transform: 'rotate(' + angle + 'deg) scale(.95,1.04)' },
        { transform: 'rotate(' + (-angle / 2) + 'deg)' }, { transform: 'none' },
      ], duration);
      if (down) return;
      gaze = watch ? direction * 2 : 0;
      let step = 0;
      wheelTimer = setInterval(() => {
        phase = (phase + direction * (step < 4 ? 2 : 1) + 37) % 37;
        if (++step === 10) { clearInterval(wheelTimer); gaze = 0; }
        if (!mouthTimer) drawFace(mood, phase, false, false, gaze);
      }, 78);
    }
    // Trigger once per visible play, even when a machine streams physics updates.
    let visit, visitCue, trackShot, closeup;
    // Enlarge the reveal inside its own table or cabinet. Never move live
    // aiming surfaces, the betting bar or a tile the player can still pick.
    function framePlay(call) {
      if (!motion || root.inert || !root.classList.contains('on')) return;
      let selector, zoom = 1.24, origin = '50% 50%', duration = 1550;
      if (game === 'blackjack') {
        if (call.target === '.bjDealer') { selector = '.bjDealer .bjCards'; zoom = call.big ? 1.32 : 1.24; }
        else if (call.target === '.bjSeat.turn') { selector = '.bjSeat.turn .bjCards'; zoom = 1.16; duration = 1150; }
      }
      if (game === 'poker') {
        selector = call.target === '.pkBoard' ? '.pkBoard' : call.target + ' .pkCards';
        zoom = call.big ? 1.32 : call.key.startsWith('River') ? 1.28 : 1.22;
      }
      if (game === 'roulette' && call.big && call.target === '.rlCell.win') {
        selector = '.rlCell.win';
        zoom = 1.36;
        duration = 1650;
      }
      if (game === 'mines') {
        selector = call.target + ' .mnFace';
        zoom = call.big ? 1.38 : 1.2;
        duration = call.big ? 1550 : 900;
      }
      if (game === 'scratch') {
        if (call.big) {
          selector = '.scGrid';
          origin = '0% 50%'; // scale before the grid's translateX(-50%)
          zoom = 1.14;
          duration = 1650;
        } else {
          selector = call.target;
          zoom = 1.14;
          duration = 1000;
        }
      }
      if (game === 'pachinko') {
        if (call.target === '.paReels') { selector = '.paReels'; zoom = call.big ? 1.34 : 1.16; }
        else if (call.target === '.paCanvas') { selector = '.paCanvas'; origin = '50% 68%'; zoom = 1.24; }
      }
      if (game === 'stacker' && call.big) {
        selector = call.target;
        origin = '50% ' + (call.y * 100) + '%';
        zoom = 1.42;
        duration = 1650;
      }
      if (!selector || closeup?.playState === 'running' && game === 'blackjack' && !call.big) return;
      const subject = root.querySelector(selector);
      if (!subject) return;
      closeup?.cancel();
      closeup = subject.animate([1, zoom, zoom * 1.03, 1].map((scale, i) => ({
        scale: String(scale), transformOrigin: origin, offset: [0, .25, .66, 1][i], easing: 'ease-in-out',
      })), { duration, id: 'drift-closeup' });
    }
    function cancelVisit() {
      if (!visit) return;
      visit.cancel();
      visit = visitCue = trackShot = null;
      el.style.transition = '';
      el.style.translate = '';
      queueLight();
    }
    function recall() {
      if (!visit) return;
      const from = el.getBoundingClientRect();
      cancelVisit();
      movement.glideFrom(from);
    }
    window.addEventListener('resize', recall);
    // Glide Mr. House, his controls/HP bar and speech bubble together toward
    // the play, staying on his side of the table and clear of hands and controls.
    function followPlay(call) {
      if (hidden || !motion || el.matches('.mhMoved,.mhMoving') || root.inert || !root.classList.contains('on')) return;
      lightAction();
      // A cascade can pay several coins before he reaches the shelf. Keep
      // the approach in flight and only extend the stationary part of the visit.
      if (game === 'pusher' && visit?.playState === 'running' &&
          visitCue.y === call.y && visitCue.big === call.big) {
        const duration = visit.effect.getTiming().duration;
        if (visit.currentTime <= duration * .76) {
          if (visit.currentTime > duration * .24) visit.currentTime = duration * .24;
          return;
        }
      }
      const target = root.querySelector(call.target)?.getBoundingClientRect();
      if (!target?.height) return;
      const from = el.getBoundingClientRect();
      cancelVisit();
      movement.cancelGlide();
      const box = el.getBoundingClientRect(), ctrl = controls.getBoundingClientRect();
      const scene = root.getBoundingClientRect(), size = box.width;
      const x = box.left + size / 2, y = box.top + size / 2;
      const aimX = target.left + target.width * (call.x ?? .5), aimY = target.top + target.height * call.y;
      const dx = aimX - x, dy = aimY - y;
      const direction = Math.sign(dx) || tableSide;
      if (mood === 'idle') react('watch', direction);
      gesture(hands[direction > 0 ? 1 : 0], 'offer', motion);
      const hardBlocks = [];
      const bar = root.querySelector('.bjBar');
      if (bar?.offsetHeight) hardBlocks.push(bar.getBoundingClientRect());
      if (game === 'blackjack') {
        for (const node of root.querySelectorAll('.bjSeat,.bjDealer')) {
          const r = node.getBoundingClientRect();
          if (r.width && r.height) hardBlocks.push(r);
        }
      }
      const softBlocks = [];
      for (const node of root.querySelectorAll('.bjBoard,.pkSeat,.pkMiddle,.rlWheel,.rlLayout,.dyTrack,.mnGrid,.scTicket,.paCab,.crCab,.cpCab,.stCab')) {
        const r = node.getBoundingClientRect();
        if (r.width && r.height && node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) softBlocks.push(r);
      }
      // Footprint of the whole panel (sprite + gloves + controls/HP bar) around (x, y).
      const leftExt = Math.max(size * .78, x - ctrl.left);
      const rightExt = Math.max(size * .78, ctrl.right - x);
      const topExt = Math.max(size * .54, y - ctrl.top);
      const botExt = Math.max(size * .54, ctrl.bottom - y);
      const inHard = (cx, cy, scale = 1) => {
        const l = cx - leftExt * scale, r = cx + rightExt * scale;
        const t = cy - topExt * scale, b = cy + botExt * scale;
        return l > scene.left + 6 && r < scene.right - 6 &&
          t > scene.top + 6 && b < scene.bottom - 6 &&
          !hardBlocks.some(h => r > h.left && l < h.right && b > h.top && t < h.bottom);
      };
      const overlapsSoft = (cx, cy, scale = 1) => {
        const w = size * scale * .55, h = size * scale * .48;
        return softBlocks.some(r => cx > r.left - w && cx < r.right + w && cy > r.top - h && cy < r.bottom + h);
      };
      const vertical = game === 'crane' || game === 'stacker' || game === 'pachinko' || game === 'pusher';
      const railGame = ['blackjack', 'roulette', 'derby', 'mines', 'scratch'].includes(game);
      const live = game === 'crane' || game === 'derby' || game === 'roulette';
      const targetScale = call.big ? 1.14 : 1.06;
      const maxX = game === 'blackjack' ? size * 1.4 : live ? size * 2 : size * 1.5;
      const maxDown = game === 'blackjack' ? size * .22 : railGame ? size * .4 : size * 1.4;
      const maxUp = railGame ? size * .18 : size * 1.4;
      const bound = (cx, cy) => [
        Math.max(scene.left + leftExt + 6, Math.min(scene.right - rightExt - 6, x + Math.max(-maxX, Math.min(maxX, cx - x)))),
        Math.max(scene.top + topExt + 6, Math.min(scene.bottom - botExt - 6, y + Math.max(-maxUp, Math.min(maxDown, cy - y)))),
      ];
      const pad = size * targetScale * .65;
      const candidates = railGame ? [
        [aimX, y],
        [aimX, y + maxDown],
        [x + dx * .5, y],
        [aimX, target.top - pad],
      ] : [
        [target.left - pad, aimY],
        [target.right + pad, aimY],
        [aimX, target.top - pad],
        [x + dx * .45, y + dy * .45],
        [x + dx * .7, y + dy * .7],
      ];
      let tx = 0, ty = 0, bestScore = Infinity;
      for (const [cx, cy] of candidates) {
        const [bx, by] = bound(cx, cy);
        if (!inHard(bx, by, targetScale)) continue;
        const dist = Math.hypot(bx - aimX, by - aimY);
        const travel = Math.hypot(bx - x, by - y);
        const softPenalty = overlapsSoft(bx, by, .95) ? size * 4 : 0;
        const stallPenalty = travel < size * .22 ? size * 1.2 : 0;
        const score = dist + softPenalty + stallPenalty;
        if (score < bestScore) { bestScore = score; tx = bx - x; ty = by - y; }
      }
      if (!Number.isFinite(bestScore)) {
        const step = vertical ? [0, Math.sign(dy) || 1] : [direction, 0];
        for (let d = size * .25; d <= maxX; d += 8) {
          const [bx, by] = bound(x + step[0] * d, y + step[1] * d);
          if (inHard(bx, by, 1.04)) { tx = bx - x; ty = by - y; }
        }
      }
      let scale = 1.02;
      while (scale < targetScale && inHard(x + tx, y + ty, scale + .04)) scale += .04;
      const room = sign => {
        let d = 0;
        const maxPan = size * 1.5;
        while (d < maxPan && inHard(x + tx + (vertical ? 0 : sign * (d + 6)), y + ty + (vertical ? sign * (d + 6) : 0), scale)) d += 6;
        return d;
      };
      const pose = (a, b, s) => `translate(${a}px,${b}px) scale(${s})`;
      // Aim from the portrait, but interpolate around the whole panel's transform
      // origin. On cabinet tables and poker the menu adds height below the face.
      const start = pose(from.left - box.left + (from.width - box.width) / 2,
        from.top - box.top + (from.height - box.height) / 2, from.width / size);
      const arrive = pose(tx, ty, scale);
      const duration = game === 'derby' ? 4000 : live ? 4400 : 3000;
      visitCue = call;
      visit = el.animate([start, arrive, arrive, 'none'].map((transform, i) => ({
        transform, offset: [0, .24, .76, 1][i], easing: 'ease-in-out',
      })), { duration, id: 'drift-visit' });
      syncLight();
      if (live) {
        el.style.transition = 'translate 160ms ease-out';
        const lo = -room(-1), hi = room(1);
        let lastOffset;
        trackShot = (u, v) => {
          if (!visit || visit.playState !== 'running') return;
          const t = visit.currentTime / duration;
          const weight = Math.max(0, Math.min(1, (t - .18) / .1, (.82 - t) / .1));
          const span = Math.max(0, Math.min(1, vertical ? v : u));
          const d = Math.round(weight * (lo + (hi - lo) * span));
          if (d === lastOffset) return;
          lastOffset = d;
          el.style.translate = vertical ? '0 ' + d + 'px' : d + 'px 0';
        };
        visit.onfinish = e => { if (visit === e.target) recall(); };
      }
    }
    function announce(call) {
      const now = performance.now();
      if (root.inert || el.classList.contains('mhMoving')) return;
      if (now - spoke < (call.big ? 1500 : 4100)) {
        followPlay(call);
        return;
      }
      spoke = now;
      speak(boss && call.big ? 'Boss! ' + call.text : call.text);
      followPlay(call);
    }
    function syncControls(reset) {
      toggle.title = muted ? 'Unmute Mr. House and casino music' : 'Mute Mr. House and casino music';
      toggle.setAttribute('aria-label', toggle.title);
      toggle.setAttribute('aria-pressed', String(muted));
      bubble.title = quipsHidden ? 'Show Mr. House’s quips' : 'Hide Mr. House’s quips';
      bubble.setAttribute('aria-label', bubble.title);
      bubble.setAttribute('aria-pressed', String(quipsHidden));
      eye.title = hidden ? 'Show Mr. House' : 'Hide Mr. House';
      eye.setAttribute('aria-label', eye.title);
      eye.setAttribute('aria-pressed', String(hidden));
      const wasHidden = actor.getAttribute('aria-hidden') === 'true';
      actor.setAttribute('aria-hidden', String(hidden));
      if (quiet()) switchLamp(false, true);
      else if (wasHidden && lastHp > 0) lightAction();
      syncLight();
      line.hidden = quipsHidden || hidden;
      if (hidden) {
        movement.stop();
        stopMotion();
        flight.clear();
      }
      if (quiet()) recall();
      if (hidden || quipsHidden) clearTimeout(storyTimer);
      else if (boss && lastHp) scheduleStory();
      if (!reset) return;
      clearInterval(mouthTimer); mouthTimer = null;
      clearTimeout(hideSpeech);
      line.classList.remove('speaking');
      for (const hand of hands) hand.action?.cancel();
      stopMotion();
      draw(lastHp === 0 ? 'down' : 'idle');
    }
    // Compare the open space on each side of the dealer at two wrapping widths.
    // During a throw the existing movement code keeps the bubble on screen.
    function placeSpeech() {
      if (el.hidden || line.hidden || !line.textContent || el.classList.contains('mhMoving') || !el.offsetWidth) return;
      const scene = root.getBoundingClientRect();
      // Cabinet layout can swap sides on resize. Measure at the new rail
      // even if the actor is still gliding there from the opposite edge.
      const a = !felt && !el.classList.contains('mhMoved')
        ? new DOMRect(scene.left + el.offsetLeft, scene.top + el.offsetTop, el.offsetWidth, el.offsetHeight)
        : el.getBoundingClientRect();
      const cx = a.left + a.width/2, cy = a.top + a.width*.46;
      const left = Math.max(0, scene.left) + 10, right = Math.min(innerWidth, scene.right) - 10;
      const top = Math.max(0, scene.top) + 10, bottom = Math.min(innerHeight, scene.bottom) - 12;
      const blocks = [controls, ...root.querySelectorAll(
        '.bjBar,.bjNote,.bjBoard,.paCab,.stCab,.cpCab,.crCab,.paSide,.stSide,.cpSide,.crSide,.paPlayers,.stPlayers,.cpPlayers,.crPlayers'
      )];
      if (felt) for (const child of felt.children) {
        if (child !== el && !child.matches('[class$="Rail"],[class$="Brand"],.pkLine,.mhPayout')) blocks.push(child);
      }
      const obstacles = blocks.filter(node => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
        .map(node => node.getBoundingClientRect()).filter(r => r.width && r.height);
      const preferred = tableSide > 0 ? 'right' : 'left';
      let best;
      line.dataset.side = preferred;
      for (const limit of [Math.min(340, right-left), Math.min(170, right-left)]) {
        line.style.setProperty('--wrap', limit + 'px');
        const w = line.offsetWidth, h = line.offsetHeight;
        const gap = a.width * .94 + 10;
        function trySide(side, x, y, tail) {
          if (tail < 12 || tail > (side === 'left' || side === 'right' ? h : w) - 12) return;
          const clipped = Math.max(0, left-x, x+w-right, top-y, y+h-bottom);
          let score = clipped * 100000 + h + (side === preferred ? 0 : 18);
          for (const r of obstacles) {
            const dx = Math.min(x+w, r.right+7) - Math.max(x, r.left-7);
            const dy = Math.min(y+h, r.bottom+7) - Math.max(y, r.top-7);
            if (dx > 0 && dy > 0) score += dx * dy + 100;
          }
          if (!best || score < best.score) best = { side, x, y, tail, limit, score };
        }
        for (const f of [.5, .2, .8]) {
          const y = Math.max(top, Math.min(bottom-h, cy-h*f));
          const x = Math.max(left, Math.min(right-w, cx-w*f));
          trySide('left', cx-gap-w, y, cy-y);
          trySide('right', cx+gap, y, cy-y);
          trySide('above', x, a.top-18-h, cx-x);
          trySide('below', x, a.bottom+18, cx-x);
        }
      }
      if (!best) { delete line.dataset.side; return; }
      line.dataset.side = best.side;
      for (const [name, value] of Object.entries({wrap: best.limit, x: best.x-a.left, y: best.y-a.top, tail: best.tail}))
        line.style.setProperty('--' + name, value + 'px');
    }
    const speechObserver = new ResizeObserver(() => placeSpeech());
    for (const node of [root, el, line]) speechObserver.observe(node);
    function scheduleStory(part = 0) {
      clearTimeout(storyTimer);
      if (!boss || quipsHidden || out || mood === 'down') return;
      storyTimer = setTimeout(() => {
        if (el.hidden || root.inert || !root.classList.contains('on') || mood !== 'idle') return;
        const text = stories[nextStory][part];
        if (part) nextStory = (nextStory + 1) % stories.length;
        speak(text, false, part ? 0 : 1);
      }, part ? 4500 : 18000);
    }
    function speak(text, greeting = false, storyPart = 0) {
      if (quiet()) return;
      lightAction();
      scheduleStory(storyPart);
      clearTimeout(hideSpeech);
      clearInterval(mouthTimer); mouthTimer = null;
      words.data = text;
      positionCabinet?.();
      line.classList.remove('speaking');
      placeSpeech();
      void line.offsetWidth;
      line.classList.add('speaking');
      hideSpeech = setTimeout(() => line.classList.remove('speaking'), 4300);
      if (!muted && !root.inert && root.classList.contains('on')) window.drift.cmd({ type: 'sfx', name: voices[mood] });
      if (mood === 'down') {
        for (const hand of hands) hand.action?.cancel();
        return;
      }
      if (greeting) { react('greet'); gesture(hands[0], 'wave', motion); }
      else if (mood === 'smug') gesture(hands[1], 'fist', motion);
      if (!motion) return;
      // The voice in sfx.js starts a syllable every 104 ms.
      const frames = mood === 'hurt' ? 5 : 7;
      let frame = 0;
      drawFace(mood, phase, false, true, gaze);
      mouthTimer = setInterval(() => {
        frame++;
        drawFace(mood, phase, false, frame % 2 === 0, gaze);
        if (frame === frames) { clearInterval(mouthTimer); mouthTimer = null; }
      }, 52);
    }
    function draw(next) {
      if (quiet()) next = 'neutral';
      clearTimeout(restTimer);
      if (next === 'hurt' || next === 'smug') restTimer = setTimeout(() => draw('idle'), 2600);
      mood = next;
      if (mood === 'smug' || mood === 'hurt') lightAction();
      el.dataset.mood = mood;
      drawFace(mood, phase, false);
    }
    function armIdle(delay = (2100 + Math.random()*1900) / (1 + fear * .12)) {
      clearTimeout(idleTimer);
      idleTimer = motion && !el.hidden ? setTimeout(idle, delay) : 0;
    }
    function idle() {
      idleTimer = 0;
      if (!el.isConnected || el.hidden) return;
      if (!quiet() && !mouthTimer && root.classList.contains('on') && mood !== 'down') {
        phase = (phase + 2) % 37;
        drawFace(mood, phase, true);
        setTimeout(() => {
          if (!mouthTimer && mood === 'idle') drawFace(mood, phase, false, false, gaze || (fear && phase % 4 ? -2 : 2) * tableSide);
          else if (!mouthTimer) drawFace(mood, phase, false);
        }, 125);
      }
      armIdle();
    }
    if (motion) armIdle(2500);
    function update(h, v) {
      if (el.hidden !== !h) el.hidden = !h;
      boss = h?.won === true;
      if (!boss) clearTimeout(storyTimer);
      if (!h) {
        switchLamp(false, true);
        clearTimeout(idleTimer); idleTimer = 0;
        closeup?.cancel();
        cancelVisit();
        movement.cancelGlide();
        lastCue = undefined;
        spoke = -Infinity;
        movement.stop();
        clearTimeout(timer); clearTimeout(restTimer); clearTimeout(hideSpeech); clearInterval(mouthTimer); mouthTimer = null;
        line.classList.remove('speaking');
        stopMotion();
        for (const hand of hands) hand.action?.cancel();
        flight.clear();
        out = false;
        paid = undefined;
        lastHp = undefined;
        return;
      }
      const arriving = lastHp === undefined;
      const seat = v?.seats?.[v.you];
      const broke = !out && seat?.outMs > 0;
      if (v) out = seat?.outMs > 0;
      const loan = seat && !out && h.loan?.at !== lastLoanAt &&
        Number.isSafeInteger(h.loan?.amount) && h.loan.amount > 0 ? h.loan : null;
      if (loan) {
        lastLoanAt = loan.at;
        flight.pay(loan.amount);
      }
      if (Number.isSafeInteger(h.paid)) {
        if (paid !== undefined && h.paid > paid) flight.pay(h.paid - paid, false, game === 'derby' && v.phase === 'done');
        paid = h.paid;
      }
      if (arriving) {
        if (motion && !idleTimer) armIdle(2500);
        positionCabinet?.();
        movement.layout();
      }
      const cue = v && playByPlay(game, v, seat);
      const call = !arriving && cue && cue.key !== lastCue && cue;
      lastCue = cue?.key;
      if (call) framePlay(call);
      if (game === 'stacker' && !cue?.big || game === 'scratch' && !seat?.card?.done ||
          game === 'mines' && seat?.game?.state === 'play') closeup?.cancel();
      if (h.hp !== lastHp) {
        clearTimeout(timer);
        const ratio = h.hp / h.max;
        const level = !ratio || ratio > .6 ? 0 : ratio > .35 ? 1 : ratio > .15 ? 2 : 3;
        if (level !== fear) {
          fear = level;
          el.dataset.fear = fear;
          if (h.hp && lastHp) recolor();
        }
        track.classList.toggle('damage', h.hp < lastHp);
        const width = (100*h.hp/h.max) + '%';
        track.firstChild.style.width = width;
        track.style.setProperty('--trail', width);
        track.setAttribute('aria-valuemax', h.max);
        track.setAttribute('aria-valuenow', h.hp);
        bankEl.textContent = 'BANK ' + h.hp.toLocaleString('en-US');
        el.classList.toggle('critical', h.hp <= h.max / 5);
        if (!h.hp) timer = setTimeout(() => update({ hp: h.max, max: h.max, won: boss }), h.remaining);
        if (h.hp && !lastHp) {
          draw('idle');
          if (!loan && !broke && (!h.seq || h.seq === seq))
            speak(boss ? (arriving ? quip('bossHello', bossLines.hello) : 'Back on duty, boss!') :
              fear ? quip('fear' + fear, worries[fear]) : arriving ? scripts[game][0] : 'Fresh chips. Same management.', boss || !fear);
        }
        lastHp = h.hp;
      }
      if (!h.hp) switchLamp(false);
      else if (arriving) lightAction();
      if (quiet()) { seq = h.seq ?? seq; return; }
      if (!h.hp) {
        recall();
        if (arriving || mood !== 'down') {
          draw('down');
          speak(boss ? 'You beat me fair and square, boss.' : 'Bankrupt. I’ll be back.');
          streak = 0;
          react('down');
        }

        return;
      }
      // Going broke and returning take priority over a stale result or a dealer call.
      if (loan || broke) {
        recall();
        seq = h.seq ?? seq;
        streak = 0;
        spoke = performance.now();
        draw(loan || boss ? 'idle' : 'smug');
        if (boss) speak(loan ? quip('bossLoan', bossLines.loan, loan.amount) : quip('bossBroke', bossLines.broke));
        else speak(loan ? quip('loan', loanLines, loan.amount) : quip('broke', brokeLines));
        return;
      }
      if (out) return;
      if (!h.seq || seq === h.seq) {
        if (call) announce(call);
        return;
      }
      seq = h.seq;
      const net = h.net ?? -h.delta;
      if (h.net !== undefined) streak = Math.sign(net) === Math.sign(streak) ? streak + Math.sign(net) : Math.sign(net);
      draw(boss ? 'idle' : net > 0 ? 'hurt' : net < 0 ? 'smug' : 'idle');
      if (performance.now() - lastBeat > 600) {
        lastBeat = performance.now();
        react(mood);
      }
      // The track calls the finish after any slow-motion replay.
      if (game === 'derby' && v?.phase === 'done' && v.order) return;
      if (call) { announce(call); return; }
      if (performance.now() - spoke < (special[h.detail] ? 3500 : 6000)) return;
      spoke = performance.now();
      if (boss) {
        if (h.net === undefined) speak('I’ll mind the other tables, boss.');
        else if (streak === 3) speak('Three straight! That’s my boss!');
        else if (net >= 5000) speak('Boss, we’re gonna need a bigger tray.');
        else {
          const result = net > 0 ? 'win' : net < 0 ? 'loss' : 'tie';
          speak(quip('boss' + result, bossLines[result]));
        }
        return;
      }
      const bank = h.net === undefined ? (net > 0 ? 'Someone is raiding my vault.' : 'Business is good elsewhere.') :
        !net ? 'A tie. All that work.|Even. How very diplomatic.' : scripts[game][net > 0 ? 1 : 2];
      const choices = bank.split('|');
      counts[bank] = (counts[bank] ?? Math.floor(Math.random()*choices.length)) + 1;

      let remark = Object.hasOwn(special, h.detail) ? special[h.detail] : '';
      if (!remark && h.net !== undefined) {
        if (streak === 3) remark = 'Three wins? I’m calling accounting.';
        if (h.net < 0 && (++lossCount % 2 === 0 || h.net <= -500)) remark = quip('loss', losses, -h.net);
        if (streak === -2) remark = 'Twice in a row. We have a system.';
        if (streak === -3) remark = 'Three losses. Shall I start a tab?';
        if (streak === -5) remark = 'Five straight. I’ll name a wing after you.';
        if (h.net >= 5000) remark = 'That was the chandelier budget.';
        if (h.hp <= 5000 && h.net > 0) remark = 'Fine. Take the cufflinks too.';
      }
      if (h.net !== undefined && game === 'roulette' && v?.number === 0)
        remark = net > 0 ? 'You backed zero? That’s my number.' : net < 0 ? 'Green. My favorite shade of profit.' : '';
      if (h.net !== undefined && game === 'poker' && seat?.allin)
        remark = net > 0 ? 'All in? A rather expensive dare.' : net < 0 ? 'All in. And now all out.' : '';
      if (game === 'blackjack' && net < 0 && seat?.hands?.some(hand => hand.result === 'bust'))
        remark = 'Twenty-one was the ceiling, dear.';
      if (fear && net > 0 && (fear === 3 || !remark)) remark = quip('fear' + fear, worries[fear]);
      speak(remark || choices[counts[bank] % choices.length]);
    }
    syncControls(true);
    function recolor() {
      cachedAccent = '';
      if (!el.hidden) drawFace(mood, phase, false);
    }
    function derbyCall(text, x, finish) {
      if (el.hidden || quiet() || out || mood === 'down' || (!finish && performance.now() - spoke < 2000)) return;
      spoke = performance.now();
      speak(text);
      followPlay({ target: '.dyTrack', x, y: .5, big: finish });
    }
    return { update, flight, syncControls, recolor, derbyCall, track: (x, y) => trackShot?.(x, y) };
  }
  window.driftHouse = (root, game, v) => {
    const h = v?.house?.max === 200000 && Number.isInteger(v.house.hp) ? v.house : null;
    if (!scripts[game]) return;
    if (!panels.has(root) && h) panels.set(root, create(root, game));
    panels.get(root)?.update(h, v);
  };
  window.driftHouse.setPreferences = setPreferences;
  window.driftHouse.track = (root, x, y) => panels.get(root)?.track(x, y);
  window.driftHouse.derbyCall = (root, text, x, finish) => panels.get(root)?.derbyCall(text, x, finish);
  window.driftHouse.recolor = (highlight = paletteHighlight) => {
    paletteHighlight = highlight;
    for (const panel of panels.values()) panel.recolor();
  };
  window.driftHouse.token = (root, n) => panels.get(root)?.flight.pay(n, true);
})();
