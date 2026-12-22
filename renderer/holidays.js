/* Dates use the device's local calendar, including after a time-zone change. */
(() => {
  const themes = {
    newYear: { title: 'Happy New Year', days: [1231, 101], sky: '#29204e', glow: '#ffda81' },
    hearts: { title: "Valentine’s Day", days: [214], sky: '#531e40', glow: '#ffacc6' },
    clover: { title: "St. Patrick’s Day", days: [317], sky: '#093d36', glow: '#82edb3' },
    spooky: { title: 'Happy Halloween', days: [1031], sky: '#39204a', glow: '#ffae58' },
    snow: { title: 'Merry Christmas', days: [1225], sky: '#123759', glow: '#99edff' },
  };
  function current(date = new Date()) {
    const day = (date.getMonth() + 1) * 100 + date.getDate();
    return Object.keys(themes).find(key => themes[key].days.includes(day));
  }
  if (typeof module !== 'undefined') {
    module.exports = { themes, current };
    return;
  }

  // Small vector ornaments, drawn in a 40-unit square around the origin.
  const heart = '<path d="M0 15C-28 -3 -12 -22 0 -10C12 -22 28 -3 0 15"/>';
  const spokes = (n, path) => Array.from({ length: n }, (_, i) =>
    '<path transform="rotate(' + i * 360 / n + ')" d="' + path + '"/>').join('');
  const ornaments = {
    newYear: '<g stroke="currentColor" stroke-width="2" stroke-linecap="round">' + spokes(10, 'M0 -5V-14M0 -18v.4') + '</g>',
    hearts: heart,
    clover: '<path d="M0 0Q1 12 -7 18L-4 19Q3 12 2 0"/>' +
      [0, 120, 240].map(a => '<g transform="rotate(' + a + ') translate(0 -8) scale(.57)">' + heart + '</g>').join(''),
    spooky: '<path d="M-2 -10Q0 -16 5 -18L7 -15Q2 -14 2 -9"/><path fill-rule="evenodd" d="M0 -10C-22 -17 -23 18 0 14C23 18 22 -17 0 -10M-11 1L-8 -5L-3 1ZM11 1L8 -5L3 1ZM-10 4L-3 6V8H0V6L10 4Q0 17 -10 4"/>',
    snow: '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' + spokes(6, 'M0 0V-18M-5 -13L0 -8L5 -13') + '</g>',
  };
  function art(key) {
    const group = [[26, 39, .55, -15], [83, 22, .74, 14], [148, 35, 1.23, -8], [212, 17, .5, 12], [257, 37, .85, 9]];
    return '<svg aria-hidden="true" viewBox="0 0 300 64" fill="currentColor">' +
      group.map(([x,y,s,a], i) => '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ') rotate(' + a + ')" opacity="' + (i === 2 ? 1 : .65) + '">' + '<g>' + ornaments[key] + '</g></g>').join('') +
      '<path fill="white" d="M52 8l1 5 5 1-5 1-1 5-1-5-5-1 5-1ZM186 38l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM110 44l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z"/></svg>';
  }

  window.mountHolidays = (api) => {
    const banner = document.querySelector('#holidayBanner'), toggle = document.querySelector('#holidayTheme');
    const play = banner.querySelector('button');
    toggle.onchange = () => api.patch({ holidayTheme: toggle.checked });
    const timer = banner.querySelector('[role="timer"]'), heading = banner.querySelector('strong');
    let active, enabled, reset, tick;
    function refresh() {
      const now = new Date();
      const key = enabled ? current(now) : undefined;
      const counting = key === 'newYear' && now.getMonth() === 11;
      clearTimeout(tick);
      if (counting) {
        const year = now.getFullYear() + 1;
        const seconds = Math.ceil((new Date(year, 0, 1) - now) / 1000);
        const days = Math.floor(seconds / 86400);
        const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
        heading.textContent = 'Countdown to ' + year;
        timer.textContent = (days ? days + 'd ' : '') + clock.map(n => String(n).padStart(2, '0')).join(':');
        tick = setTimeout(refresh, 1000 - now.getMilliseconds());
      } else if (!timer.hidden && key === 'newYear') {
        heading.textContent = themes.newYear.title;
      }
      timer.hidden = !counting;
      if (active === key) return;
      active = key;
      window.HolidayArt.apply(themes[key] ? key : null);
      clearTimeout(reset);
      play.disabled = false;
      banner.hidden = !themes[key];
      if (banner.hidden) return;
      const { title, sky, glow } = themes[key];
      banner.style.setProperty('--sky', sky);
      banner.style.setProperty('--glow', glow);
      if (!counting) heading.textContent = title;
      banner.querySelector('.ornaments').innerHTML = art(key);
    }
    play.onclick = () => {
      if (!themes[active]) return;
      api.cmd({ type: 'sfx', name: 'holiday_' + active, preview: true });
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        // The five ornaments take turns bouncing along with the jingle.
        banner.querySelectorAll('.ornaments svg > g > g').forEach((ornament, i) => {
          ornament.animate([
            { translate: '0 0' }, { translate: '0 -7px', rotate: '-9deg' },
            { translate: '0 2px', rotate: '5deg' }, { translate: '0 0' },
          ], { duration: 720, delay: i * 150, iterations: 2, easing: 'ease-in-out' });
        });
      }
      play.disabled = true;
      reset = setTimeout(() => { play.disabled = false; }, 2300);
    };
    // Drift can stay running across midnight or resume after days asleep.
    setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return value => {
      if (enabled === value) return;
      enabled = value;
      toggle.checked = enabled;
      refresh();
    };
  };
})();
