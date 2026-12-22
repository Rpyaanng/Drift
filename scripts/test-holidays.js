// Run with electron scripts/test-holidays.js. All audio is rendered offline.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { current, themes } = require('../renderer/holidays');

async function checkBanner(themes) {
  let command;
  const sync = window.mountHolidays({ cmd: c => { command = c; }, patch: p => sync(p.holidayTheme) });
  const toggle = document.querySelector('#holidayTheme');
  const banner = document.querySelector('#holidayBanner');
  const panel = document.querySelector('#panel');
  panel.classList.add('show', 'open');
  banner.closest('section').classList.add('active');
  const RealDate = Date;
  let now = new RealDate(2026, 11, 31, 23, 59, 58, 900);
  window.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
  };
  const timer = banner.querySelector('[role="timer"]');
  sync(true);
  if (timer.hidden || timer.textContent !== '00:00:02') throw Error('Countdown rounding');
  now = new RealDate(2026, 11, 31, 23, 59, 59);
  await new Promise(resolve => setTimeout(resolve, 300));
  if (timer.textContent !== '00:00:01') throw Error('Countdown tick');
  now = new RealDate(2027, 0, 1);
  window.dispatchEvent(new Event('focus'));
  if (!timer.hidden || banner.querySelector('strong').textContent !== 'Happy New Year') throw Error('Midnight rollover');
  if (toggle.type !== 'checkbox' || !toggle.checked) throw Error('Expected enabled holiday switch');
  toggle.click();
  if (toggle.checked || !timer.hidden) throw Error('Switch did not turn off');
  if (!banner.hidden) throw Error('Banner visible when off');
  const template = document.querySelector('#coCat');
  template.remove();
  Cats.start(template);
  const plain = await Cats.reference();
  const costumes = new Set();
  now = new RealDate(2026, 6, 8);
  toggle.click();
  if (!toggle.checked || !banner.hidden || document.body.dataset.holiday) throw Error('Unexpected holiday');
  for (const [key, { days: [day] }] of Object.entries(themes)) {
    now = new RealDate(2026, Math.floor(day / 100) - 1, day % 100, 12);
    window.dispatchEvent(new Event('focus'));
    const fall = panel.querySelector('#holidayFall');
    if (!fall?.childElementCount || document.body.dataset.holiday !== key) throw Error('Missing decorations ' + key);
    if (getComputedStyle(panel, '::after').pointerEvents !== 'none') throw Error('Decorations block input');
    const costume = await Cats.reference();
    if (costume === plain || costumes.has(costume)) throw Error('Missing cat costume ' + key);
    costumes.add(costume);
    if (banner.hidden || !banner.querySelector('svg')) throw Error('Missing artwork ' + key);
    for (const dashboard of [false, true]) {
      document.body.classList.toggle('dashboard', dashboard);
      panel.classList.toggle('dashboardMode', dashboard);
      if (!banner.offsetHeight || banner.scrollWidth > banner.clientWidth) throw Error('Banner layout ' + key);
    }
    banner.querySelector('button').click();
    if (command?.name !== 'holiday_' + key || !command.preview) throw Error('Wrong jingle ' + key);
    const audio = new OfflineAudioContext(1, 3 * 44100, 44100);
    window.driftSfx.play(audio, audio.destination, command.name, 0, 1);
    const samples = (await audio.startRendering()).getChannelData(0);
    const peak = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
    if (!(peak > .01 && peak < 1)) throw Error(key + ' peak ' + peak);
  }
  toggle.click();
  window.Date = RealDate;
  if (panel.querySelector('#holidayFall') || document.body.dataset.holiday || await Cats.reference() !== plain) {
    throw Error('Holiday decorations still active');
  }
}

app.whenReady().then(async () => {
  const expected = { 101: 'newYear', 214: 'hearts', 317: 'clover', 1031: 'spooky', 1225: 'snow', 1231: 'newYear' };
  for (let day = 1; day <= 366; day++) {
    const date = new Date(2028, 0, day);
    assert.equal(current(date), expected[(date.getMonth() + 1) * 100 + date.getDate()], date.toDateString());
  }

  const win = new BrowserWindow({ show: false });
  const read = file => fs.readFileSync(path.join(__dirname, '../renderer', file), 'utf8');
  const html = read('index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link[^>]*>/g, '');
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  for (const file of ['style.css', 'dashboard.css', 'holidays.css']) await win.webContents.insertCSS(read(file));
  for (const file of ['holiday-art.js', 'cats.js', 'holidays.js', 'sfx.js']) await win.webContents.executeJavaScript(read(file));
  await win.webContents.executeJavaScript('(' + checkBanner + ')(' + JSON.stringify(themes) + ')');
  console.log('Holiday calendar, banner and offline audio passed');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
