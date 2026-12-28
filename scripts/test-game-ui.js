// Test all 13 Drift game UIs across multiple display resolutions and DPI scalings.
// Usage:
//   node scripts/test-game-ui.js
//   node scripts/test-game-ui.js --sync
//   node scripts/test-game-ui.js --autoplay --profile=1080p-100,1080p-150,small-win
//   node scripts/test-game-ui.js --game=blackjack,poker --profile=1080p-150,portrait-100
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const GAMES = [
  { id: 'blackjack', root: '#bjTable' },
  { id: 'roulette', root: '#rlTable' },
  { id: 'poker', root: '#pkTable' },
  { id: 'sketch', root: '#skTable' },
  { id: 'pachinko', root: '#paTable' },
  { id: 'crane', root: '#crTable' },
  { id: 'pusher', root: '#cpTable' },
  { id: 'stacker', root: '#stTable' },
  { id: 'scratch', root: '#scTable' },
  { id: 'derby', root: '#dyTable' },
  { id: 'mines', root: '#mnTable' },
  { id: 'pulse', root: '#plTable' },
  { id: 'slots', root: '#slTable' },
];

// Physical resolution + display scaling -> effective CSS viewport (width x height) and devicePixelRatio
const PROFILES = [
  { name: '1080p-100', label: '1920x1080 @ 100%', width: 1920, height: 1080, dpr: 1 },
  { name: '1080p-125', label: '1920x1080 @ 125%', width: 1536, height: 864, dpr: 1.25 },
  { name: '1080p-150', label: '1920x1080 @ 150%', width: 1280, height: 720, dpr: 1.5 },
  { name: '768p-100', label: '1366x768 @ 100%', width: 1366, height: 768, dpr: 1 },
  { name: '768p-125', label: '1366x768 @ 125%', width: 1093, height: 614, dpr: 1.25 },
  { name: '1440p-100', label: '2560x1440 @ 100%', width: 2560, height: 1440, dpr: 1 },
  { name: '4k-150', label: '3840x2160 @ 150%', width: 2560, height: 1440, dpr: 1.5 },
  { name: '4k-200', label: '3840x2160 @ 200%', width: 1920, height: 1080, dpr: 2 },
  { name: 'ultrawide-100', label: '2560x1080 @ 100%', width: 2560, height: 1080, dpr: 1 },
  { name: 'portrait-100', label: '1080x1920 @ 100%', width: 1080, height: 1920, dpr: 1 },
  { name: 'small-win', label: '1024x640 @ 100%', width: 1024, height: 640, dpr: 1 },
];

// Runs inside the renderer page via pageRun(wc, auditGameUI, rootSel, gameId)
function auditGameUI(rootSel, gameId, firstProfile) {
  const root = document.querySelector(rootSel);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dpr = window.devicePixelRatio;
  const issues = [];

  if (!root) {
    return { vw, vh, dpr, issues: [{ kind: 'missing-root', msg: `Root ${rootSel} not found` }] };
  }

  const rootStyle = getComputedStyle(root);
  const rootRect = root.getBoundingClientRect();
  if (rootStyle.display === 'none' || rootStyle.visibility === 'hidden' || rootRect.width < 10 || rootRect.height < 10) {
    return { vw, vh, dpr, issues: [{ kind: 'not-visible', msg: `Root ${rootSel} is not visible (${Math.round(rootRect.width)}x${Math.round(rootRect.height)})` }] };
  }

  const desc = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    else if (el.className && typeof el.className === 'string') {
      const cls = el.className.trim().split(/\s+/).slice(0, 2).join('.');
      if (cls) s += '.' + cls;
    }
    const txt = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (txt) s += `("${txt}")`;
    return s;
  };

  const isVisible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
    if (el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0.5 || r.height <= 0.5) return false;
    return true;
  };

  if (!root.inert && !['pulse', 'sketch', 'slots'].includes(gameId)) {
    const panel = root.querySelector('.mrHouse');
    const meter = panel?.querySelector('[role=meter]');
    // Finish any cabinet reflow before using its resting position as the reset anchor.
    panel?.getAnimations().find(a => a.id === 'drift-glide')?.finish();
    const rect = panel?.getBoundingClientRect();
    const hands = root.querySelectorAll('.mrHouse .mhHand svg');
    for (const hand of hands) {
      const action = hand.parentElement.action;
      if (action?.playState === 'running' && hand.parentElement.dataset.pose === 'wave' &&
          getComputedStyle(hand.querySelector('.mhWave')).display === 'none')
        issues.push({ kind: 'house-hands', msg: 'Missing greeting pose' });
      if (!hand.getAnimations().length && +getComputedStyle(hand).opacity !== 0)
        issues.push({ kind: 'house-hands', msg: 'Idle hand still visible' });
    }
    if (!panel || !isVisible(panel) || !meter || meter.getAttribute('aria-valuemax') !== '200000' ||
        panel.querySelector('span').textContent !== 'BANK ' + Number(meter.getAttribute('aria-valuenow')).toLocaleString('en-US') ||
        rect.left < -1 || rect.right > vw + 1 || rect.bottom > vh + 1 || hands.length !== 2 || [meter, panel.querySelector('q'), ...hands].some(node => {
          const b = node.getBoundingClientRect();
          return !b.width || b.left < -1 || b.top < -1 || b.right > vw + 1 || b.bottom > vh + 1;
        }))
      issues.push({ kind: 'house', msg: 'Missing or clipped Mr. House panel' });
  }

  // Synthetic pointers have no native capture. Drive a release near the right
  // wall and verify the dealer rebounds, settles and returns to his anchor.
  if (!root.inert && root.querySelector('.mrHouse')) {
    const panel = root.querySelector('.mrHouse'), face = panel.querySelector('canvas');
    const originalFrame = window.requestAnimationFrame;
    let next;
    const menu = panel.querySelector('.mhControls');
    const send = (type, x, y, t, handle = face) => {
      const event = new PointerEvent(type, { pointerId: 9, isPrimary: true, clientX: x, clientY: y });
      Object.defineProperty(event, 'timeStamp', { value: t });
      handle.dispatchEvent(event);
    };
    try {
      menu.setPointerCapture = face.setPointerCapture = () => {};
      window.requestAnimationFrame = cb => { next = cb; return 1; };
      const bar = root.querySelector('.bjBar');
      const start = panel.getBoundingClientRect(), cy = (bar?.offsetHeight ? bar.getBoundingClientRect().top : vh) * .35;
      if (getComputedStyle(menu).pointerEvents === 'none') throw Error('Menu cannot receive drags');
      const bank = menu.querySelector('.mhBank').getBoundingClientRect();
      const mx = bank.left + bank.width / 2, my = bank.top + bank.height / 2;
      send('pointerdown', mx, my, 0, menu);
      send('pointermove', mx + vw/2 - start.left, my + cy - start.top, 25, menu);
      send('pointerup', mx + vw/2 - start.left, my + cy - start.top, 30, menu);
      if (next || Math.abs(panel.getBoundingClientRect().top - cy) > 12) throw Error('Menu drag failed to park');
      const beforeReset = panel.getBoundingClientRect();
      menu.dispatchEvent(new MouseEvent('dblclick'));
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const glide = panel.getAnimations().find(a => a.id === 'drift-glide');
        if (!glide || Math.abs(panel.getBoundingClientRect().top - beforeReset.top) > 1) throw Error('Menu reset jumped');
        glide.currentTime = glide.effect.getTiming().duration / 2;
        const mid = panel.getBoundingClientRect();
        if (Math.hypot(mid.left - (start.left + beforeReset.left)/2, mid.top - (start.top + beforeReset.top)/2) > 2)
          throw Error('Menu reset skipped midpoint');
        glide.finish();
      }
      if (panel.classList.contains('mhMoved')) throw Error('Menu reset failed');
      send('pointerdown', start.left, start.top, 0);
      send('pointermove', vw - 90, cy, 200);
      send('pointerup', vw - 90, cy, 350);
      const parked = panel.getBoundingClientRect();
      const lampOn = () => panel.querySelector('.mhActor').classList.contains('lit');
      if (!lampOn()) throw Error('Slow drag switched off the spotlight');
      if (next || Math.abs(parked.top - cy) > 12) throw Error('Slow release failed to park');
      send('pointerdown', parked.left, parked.top, 400);
      send('pointermove', parked.left + 85, parked.top, 425);
      const beforeHit = panel.querySelector('q').textContent;
      send('pointerup', parked.left + 100, parked.top, 430);
      if (!next && !matchMedia('(prefers-reduced-motion: reduce)').matches) throw Error('Flick did not launch');
      if (next && lampOn()) throw Error('Spotlight stayed on at launch');
      const now = performance.now();
      for (let i = 1; next && i <= 320; i++) {
        const cb = next;
        next = null;
        cb(now + i * 16);
        if (panel.classList.contains('mhMoving') && lampOn()) throw Error('Spotlight relit during throw');
        if (i === 5 && panel.getBoundingClientRect().left >= parked.left) throw Error('No rebound');
        if (i === 5 && !root.querySelector('.mhTrail')) throw Error('Missing throw trail');
        if (i === 5 && panel.dataset.mood !== 'hurt') throw Error('Missing throw reaction');
        // Profiles reuse one live scene 250ms apart, inside the speech cooldown.
        if (i === 5 && firstProfile && panel.querySelector('q').textContent === beforeHit)
          throw Error('Missing wall quip');
        if (i === 12 && panel.getBoundingClientRect().top <= parked.top + 10) throw Error('No gravity');
        if (i === 12 && Math.abs(new DOMMatrix(face.style.transform).b) < .4) throw Error('Missing tumble');
      }
      if (next || face.style.transform || panel.classList.contains('mhMoving') || root.querySelector('.mhTrail'))
        throw Error('Throw did not settle');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const home = panel.getBoundingClientRect();
        if (!lampOn()) throw Error('Spotlight did not return after recovery');
        if (panel.classList.contains('mhMoved') || Math.hypot(home.left - start.left, home.top - start.top) > 1)
          throw Error('Throw did not return to the original anchor');
        const gloves = panel.querySelectorAll('.mhHand[data-pose=brush]');
        if (gloves.length !== 2 || [...gloves].some(g => !g.action || getComputedStyle(g.querySelector('.mhOpen')).display === 'none'))
          throw Error('Missing brush-off gesture');
      }
      const hp = panel.querySelector('[role=meter]').getBoundingClientRect();
      if (hp.left < 0 || hp.right > vw || hp.bottom > vh) throw Error('Bank moved outside scene');
      face.dispatchEvent(new MouseEvent('dblclick'));
      panel.getAnimations().find(a => a.id === 'drift-glide')?.finish();
      if (Math.abs(panel.getBoundingClientRect().left - start.left) > 1) throw Error('Reset lost anchor');
    } catch (err) {
      issues.push({ kind: 'house-drag', msg: err.message });
    } finally {
      delete menu.setPointerCapture;
      delete face.setPointerCapture;
      window.requestAnimationFrame = originalFrame;
      face.dispatchEvent(new MouseEvent('dblclick'));
    }
  }

  // Advance only the payout animation, leaving live timers and the wallet alone.
  if (!root.inert && root.querySelector('.mrHouse') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const originalFrame = window.requestAnimationFrame;
    const hp = Number(root.querySelector('.mrHouse [role=meter]').getAttribute('aria-valuenow'));
    const show = (paid, phase) => window.driftHouse(root, gameId, { phase, house: { hp, max: 200000, paid } });
    let next;
    const start = performance.now();
    const step = ms => { const cb = next; next = null; cb?.(start + ms); };
    try {
      window.requestAnimationFrame = cb => { next = cb; return 1; };
      show(0);
      show(100, gameId === 'derby' ? 'done' : '');
      if (gameId === 'derby') {
        step(0);
        if (root.querySelector('.mhPayout')) throw Error('Paid before the finish');
        show(125);
      }
      const token = root.querySelector('.bjBar .ico-tok');
      if (token) window.driftHouse.token(root, 1);
      step(10);
      step(300);
      const chip = root.querySelector('.mhPayout:not(.gold)');
      if (!chip || !isVisible(chip) || getComputedStyle(chip).pointerEvents !== 'none') throw Error('No flying chip');
      if (token && !root.querySelector('.mhPayout.gold')) throw Error('Missing gold token');
      step(649);
      const target = root.querySelector('.bjBar .ico-chip') || root.querySelector('.me .ch');
      const a = chip.getBoundingClientRect(), b = target.getBoundingClientRect();
      if (Math.hypot(a.left + a.width/2 - b.left - b.width/2, a.top + a.height/2 - b.top - b.height/2) > 8)
        throw Error('Missed player balance');
      step(1250);
      show(gameId === 'derby' ? 125 : 100);
      if (next || root.querySelector('.mhPayout')) throw Error('Payout repeated or left chips on screen');
    } catch (err) {
      issues.push({ kind: 'payout', msg: err.message });
    } finally {
      window.requestAnimationFrame = originalFrame;
      show(0);
    }
  }

  // Feed the dealer public play events without touching the wallet.
  if (!root.inert && root.querySelector('.mrHouse') && gameId !== 'roulette') {
    const panel = root.querySelector('.mrHouse'), actor = panel.querySelector('.mhActor');
    const house = { hp: Number(panel.querySelector('[role=meter]').getAttribute('aria-valuenow')), max: 200000 };
    const [event, expected] = {
      blackjack: [{ phase: 'dealer', dealer: { total: 16, cards: [1, 2] } }, '16'],
      poker: [{ phase: 'river', pot: 317 }, '317'],
      mines: [{ seats: [{ game: { state: 'play', picked: [3], value: 19 } }] }, '19 chips'],
      scratch: [{ seats: [{ card: { cells: ['a', 'a', null] } }] }, 'Two alike'],
      stacker: [{ rows: 12, seats: [{ go: { stack: [[1, 2]], state: 'play' } }] }, '11 to the top'],
      crane: [{ step: 'up', play: { holding: 0 } }, 'Hang on'],
      pachinko: [{ fever: { round: 2, rounds: 8 } }, '2 of 8'],
      pusher: [{ recent: [{ coin: 1, gold: 1, won: 53, ago: 12 }] }, '53 chips'],
      derby: [{}, 'Whiskers leads'],
    }[gameId];
    window.driftHouse(root, gameId, null);
    window.driftHouse(root, gameId, { house });
    const ticket = root.querySelector('.scTicket:not(.on)');
    ticket?.classList.add('on');
    if (gameId === 'derby') window.driftHouse.derbyCall(root, expected);
    else window.driftHouse(root, gameId, { house, you: 0, ...event });
    if (!panel.querySelector('q').textContent.includes(expected)) issues.push({ kind: 'house-call', msg: 'Expected ' + expected });
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const trip = panel.getAnimations().find(a => a.id === 'drift-visit');
    if (!reduced && !trip) issues.push({ kind: 'house-visit', msg: 'No travel' });
    const shot = root.getAnimations({ subtree: true }).find(a => a.id === 'drift-closeup');
    if (['blackjack', 'poker'].includes(gameId) && !!shot === reduced)
      issues.push({ kind: 'camera', msg: 'Reveal zoom did not match motion preference' });
    if (gameId === 'pusher' && shot)
      issues.push({ kind: 'camera', msg: 'Coin pusher should not zoom the live playfield' });
    if (!reduced && ['derby', 'crane'].includes(gameId)) {
      if (trip) {
        trip.currentTime = trip.effect.getTiming().duration / 2;
        window.driftHouse.track(root, .15, .25);
        const before = panel.style.translate;
        window.driftHouse.track(root, .85, .75);
        if (before === panel.style.translate || !trip.effect.getKeyframes().some(k => k.transform.includes('scale')))
          issues.push({ kind: 'camera', msg: 'Missing live dealer tracking or scale' });
        const beam = actor.querySelector('.mhBeam');
        const face = actor.querySelector('canvas'), shadow = actor.querySelector('.mhProjection canvas');
        for (const progress of [.15, .5, .85]) {
          window.driftHouse.track(root, progress, progress);
          for (const node of [face, shadow]) {
            for (const animation of node.getAnimations())
              animation.currentTime = progress * animation.effect.getTiming().duration;
          }
          const box = actor.getBoundingClientRect(), shaft = beam.getBoundingClientRect();
          const matrix = new DOMMatrix(getComputedStyle(beam).transform);
          // The bounding box centre is halfway between the two ends of the shaft.
          const footX = shaft.left + shaft.width / 2 + shaft.height * matrix.c / (2 * matrix.d);
          if (!actor.classList.contains('lit') || !shaft.height ||
              Math.hypot(footX - box.left - box.width / 2, shaft.bottom - box.top - box.height * .96) > 1)
            issues.push({ kind: 'house-light', msg: 'Beam missed the moving dealer at ' + progress });
          const pose = node => {
            const style = getComputedStyle(node);
            return [style.rotate, style.scale, style.transform, style.transformOrigin].join('|');
          };
          if (pose(face) !== pose(shadow) || !shadow.getBoundingClientRect().height)
            issues.push({ kind: 'house-shadow', msg: 'Projected pose differs from dealer' });
        }
      }
    }
    if (!reduced && gameId !== 'derby') {
      // Interrupt the trip mid-tilt, during travel and while returning. Check
      // both the full panel and the portrait on the exact frame of each cue.
      const pose = () => [panel, actor.querySelector('canvas')].flatMap(node => {
        const b = node.getBoundingClientRect();
        return [b.left + b.width/2, b.top + b.height/2, b.width, b.height];
      });
      const cue = (seq, ms) => {
        for (const anim of panel.getAnimations({ subtree: true }))
          if (anim.effect.getTiming().duration > 0) anim.currentTime += ms;
        const before = pose();
        if (gameId !== 'pusher') window.driftHouse(root, gameId, { house });
        const next = gameId === 'pusher' ? { recent: [{ coin: seq + 1, won: 5, ago: 0 }] } : event;
        window.driftHouse(root, gameId, { house: { ...house, seq, net: 5 }, you: 0, ...next });
        const jump = Math.max(...pose().map((v, i) => Math.abs(v - before[i])));
        if (jump > .5) issues.push({ kind: 'house-continuity', msg: 'Cue ' + seq + ' jumped ' + jump.toFixed(2) + 'px' });
      };
      cue(1, 350);
      const approach = panel.getAnimations().find(a => a.id === 'drift-visit');
      cue(2, 200);
      cue(3, 160);
      if (gameId === 'pusher' && (!approach || approach.playState !== 'running' || approach.currentTime < 350))
        issues.push({ kind: 'house-continuity', msg: 'Payout streak restarted the approach' });
      cue(4, 2450);
    }
    if (ticket) ticket.classList.remove('on');
    window.driftHouse(root, gameId, null);
    if (panel.style.translate || panel.getAnimations().some(a => a.id === 'drift-visit') || shot && shot.playState !== 'idle')
      issues.push({ kind: 'camera', msg: 'Shot survived leaving table' });
    window.driftHouse(root, gameId, { house });
  }

  // Exercise the renderer alone, without touching the real wallet or achievement ledger.
  if (gameId === 'roulette' && !root.inert && root.querySelector('.mrHouse')) {
    const panel = root.querySelector('.mrHouse'), meter = panel.querySelector('[role=meter]');
    const show = hp => window.driftHouse(root, gameId, { house: { hp, max: 200000, remaining: 15000 } });
    const original = Number(meter.getAttribute('aria-valuenow'));
    const portrait = panel.querySelector('canvas');
    const hover = portrait.closest('.mhActor').getAnimations().find(a => a.animationName === 'mhHover');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (hover) issues.push({ kind: 'house-hover', msg: 'Hover active with reduced motion' });
    } else if (hover && panel.dataset.mood === 'idle') {
      const start = hover.currentTime;
      const sample = fraction => {
        hover.currentTime = fraction * hover.effect.getTiming().duration;
        return [portrait.getBoundingClientRect(), meter.getBoundingClientRect()];
      };
      const [right, bank] = sample(.18), [left, after] = sample(.58), [low] = sample(.71);
      hover.currentTime = start;
      const travel = right.x - left.x;
      if (travel < 3 || travel > 18 || low.y <= left.y || bank.x !== after.x || bank.y !== after.y)
        issues.push({ kind: 'house-hover', msg: 'Expected a small two-axis hover with a stationary bank' });
    } else if (panel.dataset.mood === 'idle') {
      issues.push({ kind: 'house-hover', msg: 'Missing idle hover' });
    }
    const stages = new Set();
    let smile;
    for (const [balance, level] of [[200000, 0], [120000, 1], [70000, 2], [30000, 3], [200000, 0]]) {
      show(balance);
      // Compare resting portraits, even when the greeting is mid-syllable.
      window.driftHouse.recolor();
      const mouth = portrait.getContext('2d').getImageData(25, 38, 15, 7).data;
      smile ??= mouth;
      if (mouth.some((value, i) => value !== smile[i]))
        issues.push({ kind: 'house-fear', msg: 'Lost the resting smile at ' + balance });
      const pixels = portrait.toDataURL();
      if (Number(panel.dataset.fear || 0) !== level || (stages.has(pixels) && level !== 0))
        issues.push({ kind: 'house-fear', msg: 'Unexpected expression at ' + balance });
      stages.add(pixels);
    }
    if (stages.size !== 4) issues.push({ kind: 'house-fear', msg: 'Expected four distinct expressions and a calm recovery' });
    // Put a table element against the dealer's preferred cheek.
    const blocker = document.createElement('div');
    blocker.style.cssText = 'position:absolute;top:' + (panel.offsetTop - 40) + 'px;height:200px;width:300px;left:' + (panel.offsetLeft + panel.offsetWidth + 10) + 'px';
    panel.parentElement.append(blocker);
    show(0);
    if (panel.querySelector('q').dataset.side === 'right')
      issues.push({ kind: 'house-speech', msg: 'Bubble stayed on the obstructed side' });
    blocker.remove();
    if (!panel.querySelector('q.speaking') || meter.getAttribute('aria-valuenow') !== '0' || panel.dataset.mood !== 'down' || meter.firstChild.style.width !== '0%')
      issues.push({ kind: 'house-defeat', msg: 'Mr. House did not collapse at zero balance' });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const fall = panel.getAnimations().find(a => !a.animationName);
      if (!fall) issues.push({ kind: 'house-motion', msg: 'Missing shared defeat animation' });
      else {
        const face = panel.querySelector('canvas');
        const gap = () => meter.getBoundingClientRect().top - face.getBoundingClientRect().top;
        fall.pause();
        fall.currentTime = 0;
        const initial = gap(), top = meter.getBoundingClientRect().top;
        fall.currentTime = fall.effect.getTiming().duration / 2;
        if (meter.getBoundingClientRect().top <= top || Math.abs(gap() - initial) > 1)
          issues.push({ kind: 'house-motion', msg: 'Bank meter did not move with the dealer' });
      }
    }
    show(original);
    const event = (outMs, loan) => window.driftHouse(root, gameId, {
      you: 0, seats: [{ outMs, chips: outMs ? 0 : 500 }],
      house: { hp: original, max: 200000, loan },
    });
    const speech = panel.querySelector('q');
    event(8000);
    const broke = speech.textContent;
    event(7000);
    if (panel.dataset.mood !== 'smug' || speech.textContent !== broke)
      issues.push({ kind: 'house-broke', msg: 'Missing or repeated out-of-chips remark' });
    const loan = { at: performance.now(), amount: 500 };
    event(0, loan);
    const welcome = speech.textContent;
    event(0, loan);
    if (!welcome.includes('500') || speech.textContent !== welcome || panel.dataset.mood !== 'idle')
      issues.push({ kind: 'house-loan', msg: 'Missing or repeated refill remark' });
    const toggle = panel.querySelector('.mhMute'), bubble = panel.querySelector('.mhQuips');
    const eye = panel.querySelector('.mhVisibility'), bank = panel.querySelector('.mhBank');
    if (speech.querySelector('strong')?.textContent !== 'MR. HOUSE' || meter.parentElement !== toggle?.parentElement ||
        meter.parentElement !== eye?.parentElement || bank?.parentElement !== meter.parentElement ||
        bank.getBoundingClientRect().top < eye.getBoundingClientRect().bottom - 1 ||
        meter.getBoundingClientRect().top < bank.getBoundingClientRect().bottom - 1)
      issues.push({ kind: 'house-label', msg: 'Name, bank label or meter detached' });
    if (!eye || !isVisible(eye)) issues.push({ kind: 'house-visibility', msg: 'Missing visibility button' });
    else {
      eye.click();
      if (isVisible(portrait) || !isVisible(meter) || !speech.hidden || !isVisible(eye) || eye.title !== 'Show Mr. House')
        issues.push({ kind: 'house-visibility', msg: 'Dealer did not hide cleanly' });
      show(0);
      if (panel.dataset.mood !== 'neutral' || speech.classList.contains('speaking') || meter.getAttribute('aria-valuenow') !== '0')
        issues.push({ kind: 'house-visibility', msg: 'Hidden dealer reacted or stopped tracking the bank' });
      show(original);
      eye.click();
      if (!isVisible(portrait) || !isVisible(meter) || speech.hidden || eye.title !== 'Hide Mr. House')
        issues.push({ kind: 'house-visibility', msg: 'Dealer did not return' });
    }
    if (!bubble || !isVisible(bubble) || getComputedStyle(bubble).pointerEvents === 'none') {
      issues.push({ kind: 'house-quips', msg: 'Missing or disabled quip toggle' });
    } else {
      bubble.click();
      show(0);
      if (!speech.hidden || bubble.getAttribute('aria-pressed') !== 'true' ||
          toggle?.getAttribute('aria-pressed') !== 'false' || panel.dataset.mood !== 'down')
        issues.push({ kind: 'house-quips', msg: 'Hiding quips changed voice or failed to hide a new line' });
      show(original);
    }
    if (!toggle || !isVisible(toggle) || getComputedStyle(toggle).pointerEvents === 'none') {
      issues.push({ kind: 'house-mute', msg: 'Missing or disabled Mr. House mute button' });
    } else {
      toggle.click();
      const face = panel.querySelector('canvas');
      const neutral = face.toDataURL();
      show(0);
      if (toggle.getAttribute('aria-pressed') !== 'true' || panel.dataset.mood !== 'neutral' ||
          speech.classList.contains('speaking') || face.toDataURL() !== neutral ||
          meter.getAttribute('aria-valuenow') !== '0' || panel.querySelector('.mhHand svg').getAnimations().length)
        issues.push({ kind: 'house-mute', msg: 'Muted dealer reacted or bank balance did not update' });
      show(original);
      toggle.click();
      if (toggle.getAttribute('aria-pressed') !== 'false' || panel.dataset.mood !== 'idle' || face.toDataURL() === neutral)
        issues.push({ kind: 'house-mute', msg: 'Unmute did not restore the dealer' });
      toggle.click();
      bubble?.click();
      show(0);
      if (speech.hidden || !speech.classList.contains('speaking') || toggle.getAttribute('aria-pressed') !== 'true')
        issues.push({ kind: 'house-quips', msg: 'Text-only mode did not show the new quip' });
      show(original);
      toggle.click();
    }
    // Fast-forward just the dealer's respawn and two quiet stretches at the table.
    const originalTimeout = window.setTimeout, callbacks = new Map();
    try {
      window.setTimeout = (fn, ms, ...args) => {
        if (![15000, 18000, 4500].includes(ms)) return originalTimeout(fn, ms, ...args);
        callbacks.set(ms, fn);
      };
      window.driftHouse(root, gameId, { house: { hp: 0, max: 200000, remaining: 15000, won: true } });
      if (!/boss/i.test(speech.textContent)) throw Error('Missing victory acknowledgment');
      callbacks.get(15000)();
      if (!/boss/i.test(speech.textContent) || panel.dataset.mood !== 'idle') throw Error('Lost winner status on respawn');
      const lines = new Set();
      for (const delay of [18000, 4500, 18000, 4500]) {
        const callback = callbacks.get(delay);
        callbacks.delete(delay);
        callback();
        lines.add(speech.textContent);
      }
      if (lines.size !== 4) throw Error('Expected two different stories with punchlines');
    } catch (err) {
      issues.push({ kind: 'house-boss', msg: err.message });
    } finally {
      window.setTimeout = originalTimeout;
    }
    // Cancel the simulated refill flight before the next display's frame-controlled payout check.
    window.driftHouse(root, gameId, null);
    show(original);
    const spin = () => window.driftHouse(root, gameId, { phase: 'spinning', house: { hp: original, max: 200000 } });
    spin();
    const visit = panel.getAnimations().find(a => a.id === 'drift-visit');
    if (!speech.textContent.includes('ball’s away')) issues.push({ kind: 'house-call', msg: 'Missing spin commentary' });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !visit)
      issues.push({ kind: 'house-visit', msg: 'Missing wheel visit' });
    spin();
    if (panel.getAnimations().find(a => a.id === 'drift-visit') !== visit) issues.push({ kind: 'house-visit', msg: 'Repeated visit on unchanged spin' });
    if (visit) {
      visit.currentTime = visit.effect.getTiming().duration / 2;
      const menu = panel.querySelector('.mhControls');
      const before = panel.getBoundingClientRect();
      menu.setPointerCapture = () => {};
      try {
        const pointer = { pointerId: 8, isPrimary: true, clientX: before.left, clientY: before.top };
        menu.dispatchEvent(new PointerEvent('pointerdown', pointer));
        const grabbed = panel.getBoundingClientRect();
        if (Math.hypot(grabbed.left - before.left, grabbed.top - before.top, grabbed.width - before.width) > 1)
          issues.push({ kind: 'house-visit', msg: 'Grabbing moving dealer caused a jump' });
        menu.dispatchEvent(new PointerEvent('pointerup', pointer));
        const released = panel.getBoundingClientRect();
        if (Math.hypot(released.left - grabbed.left, released.top - grabbed.top) > 1)
          issues.push({ kind: 'house-visit', msg: 'Releasing moving dealer caused a jump' });
      } finally { delete menu.setPointerCapture; }
    }
    window.driftHouse(root, gameId, null);
    if (panel.getAnimations().some(a => a.id === 'drift-visit')) issues.push({ kind: 'house-visit', msg: 'Visit survived table exit' });
    show(original);
  }

  // Check if an element is inside an intentionally scrollable container
  const insideScroller = (el) => {
    let p = el.parentElement;
    while (p && p !== root && p !== document.body) {
      const cs = getComputedStyle(p);
      if (/(auto|scroll)/.test(cs.overflowX + ' ' + cs.overflowY)) return true;
      p = p.parentElement;
    }
    return false;
  };

  const TOL = 2; // 2px subpixel tolerance

  // 1. Check canvases
  const canvases = [...root.querySelectorAll('canvas')].filter(isVisible);
  for (const cv of canvases) {
    const r = cv.getBoundingClientRect();
    if (cv.width === 0 || cv.height === 0) {
      issues.push({ kind: 'canvas-zero', el: desc(cv), msg: `Canvas backing store is ${cv.width}x${cv.height}` });
    } else if (!cv.classList.contains('thumb') && !cv.closest('.mhProjection') && (r.width < 40 || r.height < 40)) {
      issues.push({ kind: 'canvas-tiny', el: desc(cv), msg: `Canvas rect is tiny (${Math.round(r.width)}x${Math.round(r.height)})` });
    }
    if (!insideScroller(cv) && (r.left < -TOL || r.top < -TOL || r.right > vw + TOL || r.bottom > vh + TOL)) {
      issues.push({
        kind: 'canvas-clipped',
        el: desc(cv),
        msg: `Canvas extends outside viewport: [${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)}] vs ${vw}x${vh}`,
      });
    }
  }

  // 2. Check interactive controls (buttons, inputs, selects)
  // If a full-screen in-game modal (e.g. Pulse's start menu) is open, only audit controls inside it
  const activeModal = [...root.querySelectorAll('.plMenu.on, dialog[open]')].find(isVisible) || null;
  const controlScope = activeModal || root;
  const controls = [...controlScope.querySelectorAll('button, input, select, textarea, [role="button"]')].filter((el) => {
    if (el.disabled && getComputedStyle(el).opacity === '0') return false;
    return isVisible(el);
  });

  const controlRects = [];
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const inScroll = insideScroller(el);

    // Off-screen / clipped by viewport
    if (!inScroll && (r.left < -TOL || r.top < -TOL || r.right > vw + TOL || r.bottom > vh + TOL)) {
      issues.push({
        kind: 'control-offscreen',
        el: desc(el),
        msg: `Control outside viewport: [${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)}] vs ${vw}x${vh}`,
      });
    }

    // Too small to click
    if (r.width < 16 || r.height < 16) {
      issues.push({
        kind: 'control-tiny',
        el: desc(el),
        msg: `Control very small: ${Math.round(r.width)}x${Math.round(r.height)}`,
      });
    }

    // Text clipped inside button
    if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 3 && cs.textOverflow !== 'ellipsis') {
      issues.push({
        kind: 'control-text-clip',
        el: desc(el),
        msg: `Button text overflows (${el.scrollWidth}px > ${el.clientWidth}px)`,
      });
    }

    // Occlusion check (center point hit-test)
    if (!root.inert && !inScroll && r.left >= 0 && r.top >= 0 && r.right <= vw && r.bottom <= vh && cs.pointerEvents !== 'none') {
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
        issues.push({
          kind: 'control-occluded',
          el: desc(el),
          msg: `Control center occluded by ${desc(hit)}`,
        });
      }
    }

    controlRects.push({ el, r, inScroll });
  }

  // 4. Pairwise overlap between interactive controls
  for (let i = 0; i < controlRects.length; i++) {
    for (let j = i + 1; j < controlRects.length; j++) {
      const a = controlRects[i];
      const b = controlRects[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (a.inScroll || b.inScroll) continue;
      const ix = Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left));
      const iy = Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top));
      const area = ix * iy;
      if (area <= 0) continue;
      const minArea = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
      if (minArea > 0 && area / minArea > 0.25) {
        issues.push({
          kind: 'control-overlap',
          el: `${desc(a.el)} <-> ${desc(b.el)}`,
          msg: `Controls overlap by ${Math.round((area / minArea) * 100)}%`,
        });
      }
    }
  }

  // Deduplicate noisy identical issues and cap per-profile list
  const seen = new Set();
  const deduped = [];
  for (const it of issues) {
    const k = `${it.kind}|${it.el || ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(it);
  }

  return { vw, vh, dpr, controls: controls.length, canvases: canvases.length, issues: deduped };
}

// Runs inside main.js when DRIFT_TESTGAMEUI=1
exports.run = async function run({ visWins, pageRun, patch, gm, bjAt, sfxSent }) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => {
    for (let t = 0; t < ms; t += 200) {
      if (await fn()) return true;
      await wait(200);
    }
    return !!(await fn());
  };

  const gameFilter = process.env.DRIFT_TESTGAMEUI_GAMES
    ? new Set(process.env.DRIFT_TESTGAMEUI_GAMES.split(',').map((s) => s.trim()).filter(Boolean))
    : null;
  const profileFilter = process.env.DRIFT_TESTGAMEUI_PROFILES
    ? new Set(process.env.DRIFT_TESTGAMEUI_PROFILES.split(',').map((s) => s.trim()).filter(Boolean))
    : null;

  const gamesToRun = gameFilter ? GAMES.filter((g) => gameFilter.has(g.id)) : GAMES;
  const profilesToRun = profileFilter ? PROFILES.filter((p) => profileFilter.has(p.name)) : PROFILES;

  // Keep the House portrait animation available for sampling in the hover check.
  patch({ music: { source: 'off' }, share: { internet: false, cursor: false }, autoCycle: 0, sfx: { on: false, table: false } });
  await wait(400);
  await Promise.all(visWins.map((v) => pageRun(v.win.webContents, () => {
    if (!document.querySelector('#gameUiTestStill')) {
      const s = document.createElement('style');
      s.id = 'gameUiTestStill';
      s.textContent = '*:not(:where(.mrHouse canvas,.mrHouse .mhActor)),*::before,*::after{animation-duration:0s!important;transition-duration:0s!important}.ptr.self{display:none!important}';
      document.head.append(s);
    }
    const panel = document.querySelector('#panel');
    if (panel) panel.classList.remove('show', 'open');
  }).catch(() => {})));

  const findGameWin = async (rootSel) => {
    for (const v of visWins) {
      if (v.win.isDestroyed()) continue;
      const ok = await pageRun(v.win.webContents, (sel) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return getComputedStyle(el).display !== 'none' && r.width > 50 && r.height > 50;
      }, rootSel).catch(() => false);
      if (ok) return v;
    }
    return null;
  };

  const report = { ok: true, totalIssues: 0, games: {} };

  if (process.env.DRIFT_TESTGAMEUI_SYNC) {
    const all = (fn, ...args) => Promise.all(visWins.map(x => pageRun(x.win.webContents, fn, ...args)));
    await all(() => {
      window.seenGames = {};
      window.drift.on('cmd', c => {
        if (c.pulseDisplay?.pose) window.lastPulse = c.pulseDisplay;
        if (!c.demo || (!c.v && !c.won)) return;
        const key = c.g || 'slots';
        const seen = window.seenGames[key] ||= [];
        seen.push(JSON.stringify(c.v || c.won));
        if (seen.length > 6) seen.shift();
      });
    });
    const record = (game, ok, msg) => {
      const issues = report.games[game] ||= { sync: { issues: [] } };
      if (ok) return;
      report.ok = false;
      report.totalIssues++;
      issues.sync.issues.push({ kind: 'sync', msg });
    };
    patch({ gameAutoplay: true, mode: 'span', sfx: { table: true } });
    for (const game of gamesToRun) {
      sfxSent.length = 0;
      patch({ scene: game.id });
      const ready = await until(async () => {
        const data = await all((sel, id) => {
          const root = document.querySelector(sel);
          const live = id === 'slots' ? root.querySelector('.slStage.on') : root.classList.contains('live');
          return root.inert && live ? window.seenGames[id] || [] : [];
        }, game.root, game.id);
        return data.length > 1 && data[0].some(value => data.every(rows => rows.includes(value)));
      }, 6500);
      record(game.id, ready, 'No shared view across active monitors');
      const prefix = { blackjack: 'bj', roulette: 'rl', poker: 'pk', sketch: 'sk', pachinko: 'pa', crane: 'cr',
        pusher: 'cp', stacker: 'st', scratch: 'sc', derby: 'dy', mines: 'mn', pulse: 'pl', slots: 'sl' };
      record(game.id, await until(() => sfxSent.some(n => n.startsWith(prefix[game.id])), 6500), 'Missing game audio');
      if (game.id === 'slots') {
        record(game.id, sfxSent.filter(n => n === 'slReels').length === 1, 'Expected a single reel cue');
        const reels = await all(() => [...document.querySelectorAll('.slFace')].map(card => card.dataset.id).join(','));
        record(game.id, reels.every(r => r && r === reels[0]), 'Reel order differs');
        const [a, b] = visWins;
        patch({ mode: 'mix', perDisplay: { [a.key]: 'slots', [b.key]: 'mines' } });
        const second = b.win.webContents;
        record(game.id, await until(() => pageRun(second, () => !!document.querySelector('#mnTable.on.live'))), 'Mix switch failed');
        patch({ perDisplay: { [b.key]: 'slots' } });
        record(game.id, await until(() => pageRun(second, expected => {
          const faces = [...document.querySelectorAll('#slTable.on .slFace')];
          return faces.some(f => f.classList.contains('win')) && faces.map(f => f.dataset.id).join(',') === expected;
        }, reels[0]), 4000), 'Rejoining display missed the active spin');
        patch({ mode: 'mirror', scene: 'slots' });
        record(game.id, await until(async () => {
          const names = await all(() => document.querySelector('#slTable.on .slStage.show .slBName')?.textContent);
          return names.every(n => n && n === names[0]);
        }), 'Mirrored results differ');
        record(game.id, sfxSent.filter(n => n === 'slReels').length === 1, 'Rejoin duplicated sound');
      }
    }
    patch({ scene: 'scratch', mode: 'mirror', sfx: { table: false } });
    await wait(600);
    sfxSent.length = 0;
    await wait(1600);
    record('scratch', !sfxSent.some(n => n.startsWith('sc')), 'Game sounds switch ignored');
    patch({ sfx: { table: true } });
    record('scratch', await until(() => sfxSent.some(n => n.startsWith('sc')), 3000), 'Unmute failed');
    patch({ gameAutoplay: false, mode: 'mirror' });
    for (const game of gamesToRun) {
      patch({ scene: game.id });
      const manual = await until(async () => (await all(sel => {
        const root = document.querySelector(sel);
        return root.classList.contains('on') && !root.inert && !!root.children.length;
      }, game.root)).every(Boolean), 5000);
      record(game.id, manual, 'Manual game missing on a display');
      if (game.id !== 'pulse' || !manual) continue;
      const pulse = gm.pulse;
      await pageRun(visWins[0].win.webContents, () => window.drift.cmd({ type: 'game', g: 'pulse', op: 'move', m: { do: 'start', key: 'solo' } }));
      record('pulse', await until(() => pulse.last?.v.phase === 'playing'), 'Manual round did not start');
      await wait(500);
      const next = visWins.find(w => w.key !== pulse.driver);
      await pageRun(next.win.webContents, () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft' }));
      });
      record('pulse', await until(async () => (await all(() => window.lastPulse?.driver)).every(k => k === next.key), 3000), 'Control did not follow the second monitor');
    }
    patch({ scene: 'aurora' });
    return report;
  }

  const demo = !!process.env.DRIFT_TESTGAMEUI_AUTOPLAY;
  if (demo) {
    // Stay seated past the idle timeout, then stand up to allow attract mode.
    patch({ scene: 'blackjack' });
    let bjWin = null;
    await until(async () => !!(bjWin = await findGameWin('#bjTable')), 10000);
    const bjWc = (bjWin || visWins[0]).win.webContents;
    await wait(2500);
    const stayedSeated = await pageRun(bjWc, () => {
      const table = document.querySelector('#bjTable');
      const stand = [...table.querySelectorAll('button')].find(b => b.textContent.trim() === 'Stand up');
      if (table.inert || !stand) return false;
      stand.click();
      return true;
    });
    const autoStarted = await until(() => pageRun(bjWc, () => {
      const root = document.querySelector('#bjTable');
      return root.inert && !document.querySelector('#playGame').hidden && root.classList.contains('live');
    }), 8000);
    const wokeByTableClick = autoStarted && await pageRun(bjWc, () => {
      const felt = document.querySelector('#bjTable .bjFelt');
      const r = felt.getBoundingClientRect();
      document.body.dispatchEvent(new MouseEvent('mousedown', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true }));
      return true;
    }) && await until(() => pageRun(bjWc, () => !document.querySelector('#bjTable').inert && document.querySelector('#playGame').hidden), 4000);
    if (!stayedSeated || !autoStarted || !wokeByTableClick) {
      report.games._idleAttract = { idle: { issues: [{ kind: 'idle', msg: !stayedSeated ? 'Seated table unavailable after idle timeout' : !autoStarted ? 'Idle attract mode did not start automatically' : 'Clicking table did not wake from autoplay' }] } };
      report.ok = false;
      report.totalIssues++;
    }
    patch({ gameAutoplay: true });
  }
  for (const game of gamesToRun) {
    patch({ scene: game.id });
    let activeWin = null;
    await until(async () => !!(activeWin = await findGameWin(game.root)), 10000);
    const wc = (activeWin || visWins[0]).win.webContents;
    await wait(350);

    const gameRes = {};
    if (demo) {
      const ready = await until(() => pageRun(wc, sel => {
        const root = document.querySelector(sel);
        return root.inert && !document.querySelector('#playGame').hidden &&
          (sel === '#slTable' ? !!root.querySelector('.slStage.on') : root.classList.contains('live'));
      }, game.root), 5000);
      if (!ready || gm[game.id]?.screens.size || bjAt()) {
        gameRes.autoplay = { issues: [{ kind: 'demo', msg: 'Missing demo view or connected to a live table' }] };
        report.ok = false;
        report.totalIssues++;
      }
    }
    for (const prof of profilesToRun) {
      wc.enableDeviceEmulation({
        screenPosition: 'desktop',
        screenSize: { width: prof.width, height: prof.height },
        viewPosition: { x: 0, y: 0 },
        deviceScaleFactor: prof.dpr,
        viewSize: { width: prof.width, height: prof.height },
        scale: 1,
      });
      await pageRun(wc, () => { window.dispatchEvent(new Event('resize')); });
      await wait(250);

      const res = await pageRun(wc, auditGameUI, game.root, game.id, prof === profilesToRun[0]);
      gameRes[prof.name] = res;
      if (res.issues.length > 0) {
        report.ok = false;
        report.totalIssues += res.issues.length;
      }
    }
    wc.disableDeviceEmulation();
    if (demo) {
      if (game.id === 'slots') {
        const stage = cls => pageRun(wc, c => !!document.querySelector('#slTable .slStage.' + c), cls);
        if (!await until(() => stage('end'), 18000) || !await until(() => stage('clear'), 13000)) {
          gameRes.repeat = { issues: [{ kind: 'demo', msg: 'Slots did not repeat' }] };
          report.ok = false;
          report.totalIssues++;
        }
      }
      const accessible = await pageRun(wc, () => {
        document.body.classList.remove('idle');
        const button = document.querySelector('#playGame');
        const r = button.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        button.click();
        return hit === button;
      });
      const manual = await until(async () => {
        const playing = await pageRun(wc, sel => !document.querySelector(sel).inert && document.querySelector('#playGame').hidden, game.root);
        return playing && (game.id === 'slots' || (game.id === 'blackjack' ? bjAt() : gm[game.id].screens.size));
      }, 4000);
      if (!manual || !accessible) {
        gameRes.manual = { issues: [{ kind: 'manual', msg: 'Unable to resume play' }] };
        report.ok = false;
        report.totalIssues++;
      }
      patch({ gameAutoplay: true });
      await until(() => pageRun(wc, sel => document.querySelector(sel).inert, game.root));
    }
    report.games[game.id] = gameRes;
  }

  return report;
};

// CLI entrypoint: node scripts/test-game-ui.js
if (require.main === module) {
  const electron = require('electron');
  const ROOT = path.resolve(__dirname, '..');
  const args = process.argv.slice(2);
  let gamesArg = '';
  let profilesArg = '';
  for (const a of args) {
    if (a.startsWith('--game=')) gamesArg = a.slice(7);
    if (a.startsWith('--profile=')) profilesArg = a.slice(10);
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-gameui-test-'));
  const env = {
    ...process.env,
    DRIFT_USERDATA: path.join(work, 'user'),
    DRIFT_SHOTS: path.join(work, 'shots'),
    DRIFT_ONLY: 'aurora',
    DRIFT_SHOTWAIT: '300',
    DRIFT_HIDDEN: '1',
    DRIFT_MUTE: '1',
    DRIFT_BJ_FAST: '1',
    DRIFT_TESTGAMEUI: '1',
  };
  if (args.includes('--sync')) {
    env.DRIFT_TESTGAMEUI_SYNC = '1';
    env.DRIFT_FAKE_DISPLAYS = '2';
  }
  if (args.includes('--autoplay')) {
    env.DRIFT_TESTGAMEUI_AUTOPLAY = '1';
    env.DRIFT_GAME_IDLE_MS = '1500';
  }
  if (gamesArg) env.DRIFT_TESTGAMEUI_GAMES = gamesArg;
  if (profilesArg) env.DRIFT_TESTGAMEUI_PROFILES = profilesArg;
  delete env.ELECTRON_RUN_AS_NODE;

  let jsonLine = null;
  const p = spawn(electron, [ROOT], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  p.stdout.on('data', (chunk) => {
    for (const line of String(chunk).split('\n')) {
      if (line.startsWith('[game-ui] ')) {
        jsonLine = line.slice('[game-ui] '.length).trim();
      }
    }
  });
  p.stderr.on('data', (chunk) => { stderr += String(chunk); });

  const timer = setTimeout(() => {
    try { p.kill(); } catch { /* ignore */ }
    console.error('FAIL: timed out waiting for game UI test');
    process.exit(1);
  }, 240000);

  p.on('exit', (code) => {
    clearTimeout(timer);
    if (!jsonLine) {
      console.error(`FAIL: Drift exited (${code}) without producing [game-ui] output.`);
      if (stderr) console.error(stderr.slice(-1000));
      process.exit(1);
    }
    const report = JSON.parse(jsonLine);
    const profMap = Object.fromEntries(PROFILES.map((pr) => [pr.name, pr.label]));
    let badGames = 0;

    for (const [gameId, profs] of Object.entries(report.games)) {
      const badProfs = Object.entries(profs).filter(([, r]) => r.issues.length > 0);
      if (args.includes('--sync') && !badProfs.length) { console.log('ok   ' + gameId + ' (monitor sync and audio)'); continue; }
      if (badProfs.length === 0) {
        console.log(`ok   ${gameId} (${Object.keys(profs).length} display profiles clean)`);
      } else {
        badGames++;
        console.log(`FAIL ${gameId} (${badProfs.length}/${Object.keys(profs).length} profiles have issues):`);
        for (const [pName, r] of badProfs) {
          console.log(`     [${pName} | ${profMap[pName] || pName} -> ${r.vw}x${r.vh} @${r.dpr}x] (${r.issues.length} issues)`);
          for (const it of r.issues.slice(0, 6)) {
            console.log(`       - ${it.kind}${it.el ? ' ' + it.el : ''}: ${it.msg}`);
          }
          if (r.issues.length > 6) console.log(`       ... and ${r.issues.length - 6} more`);
        }
      }
    }

    const outPath = path.join(work, 'report.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log(`\nSummary: ${badGames} game(s) with UI issues, ${report.totalIssues} total issues. Full report: ${outPath}`);
    process.exit(report.ok ? 0 : 1);
  });
}
