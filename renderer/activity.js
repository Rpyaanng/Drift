(() => {
  const $ = selector => document.querySelector(selector);
  const notice = $('#achievementNotice'), awards = [];
  function showNextAward() {
    const { badge, credited } = awards[0];
    notice.className = 'earned tier-' + badge.tier;
    notice.querySelector('.achArt').innerHTML = window.driftIcons.svg(badge.icon, 28);
    notice.querySelector('.awardLabel').textContent = badge.id === 'goldenSwirl' ? 'All achievements unlocked' : 'Achievement unlocked';
    notice.querySelector('.awardTitle').textContent = badge.name;
    notice.querySelector('.awardCardTitle').replaceChildren('New title', window.driftTitle(badge));
    notice.querySelector('strong').textContent = credited ? '+1 scene token' : 'Scene token limit reached (999)';
    notice.showPopover();
    setTimeout(() => {
      notice.hidePopover();
      awards.shift();
      if (awards.length) showNextAward();
    }, 4500);
  }
  document.addEventListener('DOMContentLoaded', () => {
    window.drift.on('cmd', c => {
      if (c.type !== 'achievements') return;
      const idle = !awards.length;
      awards.push(...c.awards);
      if (idle) showNextAward();
    });
    window.drift.cmd({ type: 'achievements-ready' });
  });
  const pane = $('#activityPane'), dialog = $('#settingsDialog');
  const sinceEl = $('#activitySince'), summaryEl = $('#activitySummary'), progressEl = $('#achProgress'), listEl = $('#achList');
  const filters = pane.querySelectorAll('[data-filter]');
  let filter = 'all', snapshot, timer, lastKey = '';
  const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  const date = time => dateFmt.format(time);
  const num = n => (Number(n) || 0).toLocaleString();
  function duration(ms) {
    const mins = Math.floor(ms / 60000);
    if (!mins) return ms ? '<1m' : '0m';
    return mins < 60 ? mins + 'm' : Math.floor(mins / 60) + 'h' + (mins % 60 ? ' ' + mins % 60 + 'm' : '');
  }
  const meter = percent => `<div class="achMeter" aria-hidden="true"><i style="width:${Math.min(100, Math.max(0, percent))}%"></i></div>`;
  const TIER_LABEL = { rare: 'Rare', epic: 'Epic', secret: 'Secret', gold: 'Gold' };
  function render() {
    if (!snapshot) return;
    const key = filter + '|' + JSON.stringify(snapshot);
    if (key === lastKey) return;
    lastKey = key;
    const { stats: s, since, saving, week, badges } = snapshot;
    sinceEl.textContent = saving ? 'Saved on this PC since ' + date(since) + ' · Times can overlap.'
      : 'Drift couldn’t save your activity. New progress may be lost when you quit.';
    const peak = Math.max(1, ...week.map(day => day.time));
    const bars = week.map(({ date: at, time }) => {
      const label = date(at) + ' · ' + duration(time);
      return `<div title="${label}" aria-label="${label}" role="img"><i style="height:${100 * time / peak}%"></i>
        <span>${dayFmt.format(at)}</span></div>`;
    }).join('');
    const tiles = [
      ['Days active', num(s.days)], ['Launches', num(s.launches)], ['Scenes seen', num(s.scenes)], ['Games opened', num(s.games)],
      ['Ambient sound', duration(s.ambient)], ['Video playback', duration(s.video)],
      ['Cat time', duration(s.cats)], ['Breathing', duration(s.breathing)],
      ['Tokens won', num(s.tokensWon)], ['Games w/ token', `${s.tokenGames || 0} / ${s.tokenGamesTotal || 12}`],
      ['Peak chips', num(s.peakChips)], ['Best BJ streak', num(s.bjBestStreak)],
    ];
    summaryEl.innerHTML = `
      <div class="actHero">
        <div title="Time with Drift open, including background time. Multiple monitors count once.">Time in Drift<strong>${duration(s.total)}</strong></div>
        <div class="actWeek">Last 7 days · ${duration(week.reduce((sum, day) => sum + day.time, 0))}
          <div class="actBars">${bars}</div>
        </div>
      </div>
      <div class="actTiles">${tiles.map(([name, value]) => `<div><b>${value}</b>${name}</div>`).join('')}</div>`;
    const count = badges.filter(b => b.earned).length, pct = Math.round(count / badges.length * 100);
    progressEl.innerHTML = `<div>${count} of ${badges.length} unlocked <b>${pct}%</b></div>${meter(pct)}`;
    const shown = badges.filter(b => {
      if (filter === 'all') return true;
      if (filter === 'secret') return !!b.secret;
      return !!b.earned === (filter === 'earned');
    }).sort((a, b) => {
      const ae = a.earned ? 1 : 0, be = b.earned ? 1 : 0;
      if (ae !== be) return be - ae;
      if (ae && be) return b.earned - a.earned;
      const as = a.secret ? 1 : 0, bs = b.secret ? 1 : 0;
      if (as !== bs) return as - bs;
      return (b.value / b.target) - (a.value / a.target);
    });
    const emptyMsg = filter === 'locked' ? 'All achievements unlocked!'
      : filter === 'earned' ? 'No achievements unlocked yet.'
      : filter === 'secret' ? 'No secret achievements found.' : 'No achievements yet.';
    listEl.innerHTML = shown.map(b => {
      const format = b.unit === 'ms' ? duration : num;
      const secretLocked = b.secret && !b.earned;
      const status = b.earned ? 'Unlocked · ' + date(b.earned)
        : secretLocked ? 'Hidden'
        : b.target > 1 ? `${format(b.value)} / ${format(b.target)}` : 'Locked';
      const tag = TIER_LABEL[b.tier] ? `<em class="achTag tag-${b.tier}">${TIER_LABEL[b.tier]}</em>` : '';
      const cls = ['achRow', `tier-${b.tier || 'common'}`, b.earned ? 'earned' : '', secretLocked ? 'secret-locked' : ''].filter(Boolean).join(' ');
      const showMeter = !b.earned && !secretLocked && b.target > 1;
      return `<div class="${cls}">
        <div class="achArt">${window.driftIcons.svg(b.icon, 26)}${b.earned || secretLocked ? '' : window.driftIcons.svg('lock', 15)}</div>
        <div class="achDetail"><div><b>${b.name}${tag}</b><span>${status}</span></div>${b.description}
        ${showMeter ? meter(100 * b.value / b.target) : ''}</div>
      </div>`;
    }).join('') || `<p>${emptyMsg}</p>`;
  }
  for (const button of filters) button.onclick = () => {
    filter = button.dataset.filter;
    for (const b of filters) b.setAttribute('aria-pressed', String(b === button));
    render();
  };
  async function refresh() {
    try { snapshot = await window.drift.activity(); }
    catch { $('#activitySince').textContent = 'Couldn’t load your stats. Retrying…'; return; }
    render();
  }
  // Also works when Settings search reveals this category or restores it on launch.
  const observer = new MutationObserver(() => {
    const visible = dialog.open && pane.getClientRects().length > 0;
    if (visible && !timer) {
      refresh();
      timer = setInterval(refresh, 15000);
    } else if (!visible && timer) {
      clearInterval(timer);
      timer = null;
    }
  });
  observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
  observer.observe(pane, { attributes: true, attributeFilter: ['class'] });
  observer.observe(pane.closest('section'), { attributes: true, attributeFilter: ['class'] });
})();
