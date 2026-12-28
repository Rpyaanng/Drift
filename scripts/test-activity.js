// node scripts/test-activity.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createActivity, CARD_TITLES, TOKEN_GAMES, OTHER_GOAL_IDS, GOALS_COUNT } = require('../activity');

function ledger(file) {
  const start = new Date(2026, 5, 1, 23, 59, 50).getTime();
  const live = { scenes: ['lake', 'lake'], games: ['poker'], cats: true, breathing: true };
  const a = createActivity(file, start);
  a.sample(live, start);
  a.sample(live, start + 20000);
  a.sample(null, start + 30000);
  a.sample({ scenes: ['rain'], games: [] }, start + 3600000);
  a.sample(null, start + 3610000);
  const { stats, week, badges } = a.snapshot();
  assert.equal(stats.total, 40000);
  assert.equal(stats.cats, 30000);
  assert.equal(stats.breathing, 30000);
  assert.equal(stats.scenes, 2);
  assert.equal(stats.games, 1);
  assert.equal(stats.days, 2);
  assert.deepEqual(week.slice(-2).map(d => d.time), [10000, 30000]);

  // Secret achievements are hidden while locked and never leak hints
  const lockedCat = badges.find(x => x.id === 'secretCats');
  assert.equal(lockedCat.earned, null);
  assert.equal(lockedCat.name, 'Hidden achievement');
  assert.ok(!/meow|cat/i.test(lockedCat.name + ' ' + lockedCat.description));

  // Blackjack 5-hand win streak: push preserves streak, loss resets it
  a.bjHand('win', start + 40000);
  a.bjHand('blackjack', start + 41000);
  a.bjHand('push', start + 42000);
  a.bjHand('lose', start + 43000);
  assert.equal(a.snapshot().stats.bjBestStreak, 2);
  assert.equal(a.snapshot().badges.find(x => x.id === 'bjStreak5').earned, null);
  for (let i = 0; i < 5; i++) a.bjHand(i === 2 ? 'blackjack' : 'win', start + 50000 + i * 1000);
  assert.equal(a.snapshot().stats.bjBestStreak, 5);
  assert.ok(a.snapshot().badges.find(x => x.id === 'bjStreak5').earned);

  // Tokens in every game unlock both Token Hunter and Grand Slam
  for (const g of TOKEN_GAMES) a.token(g, 1, start + 60000);
  assert.equal(a.snapshot().stats.tokenGames, TOKEN_GAMES.length);
  assert.equal(a.snapshot().stats.tokensWon, TOKEN_GAMES.length);
  assert.ok(a.snapshot().badges.find(x => x.id === 'tokens10').earned);
  assert.ok(a.snapshot().badges.find(x => x.id === 'allTokens').earned);

  a.event('beatHouse', start + 65000);
  assert.equal(a.snapshot().badges.find(x => x.id === 'beatHouse').name, 'Beat the House');
  assert.ok(a.hasEarned('beatHouse'));

  // Secret cat setting unlocks and reveals its real title
  a.sample({ scenes: [], games: [], catsUnlocked: true, chips: 100000 }, start + 70000);
  const unlockedCat = a.snapshot().badges.find(x => x.id === 'secretCats');
  assert.ok(unlockedCat.earned);
  assert.equal(unlockedCat.name, 'Crazy Cat Person');
  assert.ok(!/meow/i.test(unlockedCat.name + ' ' + unlockedCat.description));
  assert.ok(a.snapshot().badges.find(x => x.id === 'highRoller').earned);
  assert.ok(a.snapshot().badges.find(x => x.id === 'whale').earned);

  a.save();
  const b = createActivity(file, start + 4000000);
  b.sample({ scenes: ['lake', 'stars', 'snow', 'storm'], games: [] }, start + 4000000);
  assert.ok(b.hasEarned('beatHouse'));
  assert.equal(b.snapshot().stats.launches, 2);
  assert.equal(b.snapshot().stats.total, 40000);
  assert.equal(b.snapshot().stats.bjBestStreak, 5);
  assert.equal(b.snapshot().stats.tokenGames, TOKEN_GAMES.length);
  assert.equal(b.snapshot().badges.find(x => x.id === 'arrival').earned, start);
  assert.equal(b.snapshot().badges.find(x => x.id === 'explore').earned, start + 4000000);

  // Backward compatibility: older activity.json without the new fields loads cleanly, and claimTokens grants owed tokens once
  const legacyFile = file + '.legacy.json';
  fs.writeFileSync(legacyFile, JSON.stringify({
    since: start, launches: 3, daily: {}, seen: ['lake'], games: ['poker'], earned: { arrival: start },
    total: 12000, cats: 0, breathing: 0, ambient: 0, video: 0,
  }));
  const c = createActivity(legacyFile, start + 5000000);
  assert.equal(c.snapshot().stats.launches, 4);
  assert.equal(c.snapshot().stats.total, 12000);
  assert.equal(c.snapshot().stats.tokensWon, 0);
  assert.equal(c.claimTokens(), 1);
  assert.equal(c.claimTokens(), 0);
  const c2 = createActivity(legacyFile, start + 5001000);
  assert.equal(c2.claimTokens(), 0);

  // Golden Swirl achievement unlocks only when every other achievement is earned
  const goldenFile = file + '.golden.json';
  const almostAll = {};
  for (const id of OTHER_GOAL_IDS) if (id !== 'busted') almostAll[id] = start;
  fs.writeFileSync(goldenFile, JSON.stringify({
    since: start, launches: 1, daily: {}, seen: [], games: [], earned: almostAll,
    total: 0, cats: 0, breathing: 0, ambient: 0, video: 0,
  }));
  const earnedEvents = [];
  const g = createActivity(goldenFile, start + 6000000, newly => earnedEvents.push(...newly));
  assert.equal(g.hasEarned('goldenSwirl'), false);
  const gBadgeBefore = g.snapshot().badges.find(x => x.id === 'goldenSwirl');
  assert.equal(gBadgeBefore.earned, null);
  assert.equal(gBadgeBefore.value, OTHER_GOAL_IDS.length - 1);
  assert.equal(gBadgeBefore.target, OTHER_GOAL_IDS.length);
  g.event('busted', start + 6001000);
  assert.equal(g.hasEarned('goldenSwirl'), true);
  assert.ok(earnedEvents.includes('busted') && earnedEvents.includes('goldenSwirl'));
  const gBadgeAfter = g.snapshot().badges.find(x => x.id === 'goldenSwirl');
  assert.equal(gBadgeAfter.earned, start + 6001000);
  assert.equal(gBadgeAfter.value, OTHER_GOAL_IDS.length);
}

exports.run = async ({ visWins, pageRun, patch, recordBjActivity, recordGameActivity, state }) => {
  const wc = visWins[0].win.webContents;
  const tokensAtStart = state.tokens;
  assert.equal(tokensAtStart, 2, 'Expected 1 starter token + 1 token from First light');
  const expectAward = async name => {
    const shown = await pageRun(wc, async title => {
      for (let i = 0; i < 120; i++) {
        const el = document.querySelector('#achievementNotice:popover-open');
        if (el?.getClientRects().length && el.querySelector('.awardTitle').textContent === title &&
            el.querySelector('.awardCardTitle .ccAchievement')?.textContent === title)
          return el.querySelector('strong').textContent;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      return document.querySelector('#achievementNotice')?.outerHTML;
    }, name);
    assert.equal(shown, '+1 scene token', name);
  };
  await expectAward('First light');
  for (const scene of ['lake', 'rain', 'snow', 'storm', 'stars']) patch({ mode: 'mirror', scene });

  // Exercise main.js game hooks: Pachinko fever, Crane box, Blackjack 5-in-a-row
  recordGameActivity('pachinko',
    { you: 0, seats: [{ id: 'me', left: false, best: 2 }], fever: null },
    { you: 0, seats: [{ id: 'me', left: false, best: 10 }], fever: { big: true, round: 1 } });
  recordGameActivity('crane',
    { play: { n: 1, mine: true, kinds: [], hooked: true }, last: [] },
    { play: { n: 1, mine: true, kinds: [1], hooked: true }, last: [] });
  for (let r = 1; r <= 5; r++) {
    recordBjActivity(
      { round: r, you: 0, seats: [{ hands: [{ result: '' }] }] },
      { round: r, you: 0, seats: [{ hands: [{ result: 'win' }] }] });
  }

  const result = await pageRun(wc, async () => {
    const $ = s => document.querySelector(s);
    $('button[data-tab="settings"]').click();
    const search = $('#setFind');
    search.value = 'personal stats';
    search.dispatchEvent(new Event('input'));
    const found = $('#activityPane').getClientRects().length > 0;
    $('.setNav [data-cat="activity"]').click();
    for (let i = 0; i < 50 && !$('.achRow'); i++) await new Promise(r => setTimeout(r, 50));
    const count = () => document.querySelectorAll('.achRow').length;
    const all = count();
    $('#settingsDialog').style.width = '580px';
    const pane = $('#activityPane');
    const overflow = pane.scrollWidth - pane.clientWidth;
    $('[data-filter="secret"]').click();
    const secrets = count();
    const secretTextBefore = $('#achList').textContent;
    $('[data-filter="earned"]').click();
    const earned = count();
    const earnedText = $('#achList').textContent;
    $('[data-filter="locked"]').click();
    return {
      found, all, overflow, secrets, earned, locked: count(),
      explored: earnedText.includes('Change of scenery'),
      fever: earnedText.includes('Fever Pitch'),
      crane: earnedText.includes('Inside the Box'),
      bj5: earnedText.includes('Hot Hand'),
      goldenVisible: $('#achList').textContent.includes('Golden Swirl'),
      catHidden: secretTextBefore.includes('Hidden achievement') && !/meow|Crazy Cat Person/i.test(secretTextBefore),
      bars: document.querySelectorAll('.actBars i').length,
    };
  });
  await pageRun(wc, async () => {
    document.querySelector('#settingsDialog').close();
    document.querySelector('button[data-tab="hub"]').click();
    document.querySelector('#panel').classList.add('show');
    const select = document.querySelector('#cardAchievement');
    for (let i = 0; i < 50 && !select.querySelector('[value="bjStreak5"]'); i++) await new Promise(r => setTimeout(r, 50));
    if (select.querySelector('[value="secretCats"]')) throw Error('Locked title exposed');
    const balances = document.querySelector('#mePreviewStatus + .ccBalances');
    if (!balances?.nextElementSibling.matches('.chMeBtns') ||
        !balances.querySelector('[data-icon="sceneToken"]') || !balances.querySelector('[data-icon="casinoChip"]')) {
      throw Error('Expected both balance icons between status and photo controls');
    }
    for (const id of ['bjStreak5', '']) {
      select.value = id;
      select.dispatchEvent(new Event('change'));
      await new Promise(r => setTimeout(r, 150));
      const badge = (await window.drift.chat('info')).me.card?.badge;
      const label = document.querySelector('#meHero .ccAchievement');
      if ((badge?.id || '') !== id || (label?.textContent || '') !== (id ? 'Hot Hand' : '')) throw Error('Title preview or save failed ' + JSON.stringify([id,badge,label?.textContent,select.options.length,select.value,document.querySelector('#panel').className]));
    }
  });
  await pageRun(wc, require('./test-avatar').check);
  await expectAward('Change of scenery');
  const designs = await pageRun(wc, async titles => {
    const gallery = document.createElement('div');
    gallery.style.cssText = 'position:fixed;left:-1000px;width:148px;display:flex;flex-direction:column';
    document.body.append(gallery);
    const labels = titles.map(window.driftTitle);
    gallery.append(...labels);
    await document.fonts.load('600 13px "House Pixel"');
    const clipped = labels.filter(el => el.lastChild.scrollWidth > el.lastChild.clientWidth).map(el => el.title);
    const icons = new Set(labels.map(el => el.querySelector('path').getAttribute('d')));
    gallery.remove();
    return { clipped, count: icons.size };
  }, CARD_TITLES);
  assert.deepEqual(designs.clipped, []);
  assert.equal(designs.count, GOALS_COUNT);
  console.log(result);
  assert.ok(result.found && result.explored && result.fever && result.crane && result.bj5 && result.goldenVisible);
  assert.ok(result.catHidden, 'Secret cat achievement must stay hidden until unlocked');
  assert.equal(result.all, GOALS_COUNT);
  assert.equal(result.secrets, 5);
  assert.equal(result.bars, 7);
  assert.ok(result.overflow <= 1 && result.earned >= 7 && result.locked + result.earned === result.all);
  assert.equal(state.tokens, 1 + result.earned, 'Expected 1 starter token + 1 token per unlocked achievement');
};

if (require.main === module) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-activity-'));
  try {
    ledger(path.join(dir, 'ledger.json'));
    const child = require('node:child_process').spawnSync(require('electron'), ['.'], {
      cwd: path.join(__dirname, '..'), stdio: 'inherit', timeout: 45000, windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DRIFT_USERDATA: dir, DRIFT_SHOTS: path.join(dir, 'shots'),
        DRIFT_TESTACTIVITY: '1', DRIFT_HIDDEN: '1', DRIFT_MUTE: '1' },
    });
    if (child.error) throw child.error;
    assert.equal(child.status, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); }
}
