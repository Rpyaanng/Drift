// node scripts/test-dashboard.js
exports.checkDashboard = async function checkDashboard(withFiles) {
  const $ = (s) => document.querySelector(s);
  const checks = {};
  const waitFor = async (fn) => {
    for (let i = 0; i < 50; i++) {
      if (fn()) return true;
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    return false;
  };
  try {
    const visible = (s) => !!$(s).offsetWidth;
    const home = () => {
      const b = $('#dashHome');
      b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      b.click();
    };
    const hoverHome = async () => {
      $('#dashHome').dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
      return waitFor(() => drawer.open);
    };
    const go = async (id) => {
      if (!drawer.open) await hoverHome();
      $('#dashboard nav [data-go="' + id + '"]').click();
    };
    const drawer = $('#dashboard');
    window.appUI.openTab('scenes');
    window.appUI.openTab('settings');
    checks.classic = visible('.tabs') && !visible('#dashHome') && !drawer.open;
    $('#dashboardMode').click();
    checks.enabled = await waitFor(() => !drawer.open && visible('#dashHome') && !visible('.tabs'));
    const rect = (s) => $(s).getBoundingClientRect();
    const fits = (s) => $(s).scrollWidth <= $(s).clientWidth + 1;
    const layout = {};
    const full = () => Math.abs(rect('#panel').left) <= 1 &&
      Math.abs(rect('#panel').right - innerWidth) <= 1 && Math.abs(rect('#panel').bottom - innerHeight) <= 1 &&
      rect('#content').height > innerHeight / 2 && visible('#dashHeader') &&
      document.elementFromPoint(innerWidth / 2, rect('#panel').top + 20)?.closest('#panel') === $('#panel');
    const key = (el, name) => el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    const popup = $('#settingsDialog');
    checks.settingsPopup = popup.matches(':modal') && rect('#settingsDialog').left > 0 &&
      rect('#settingsDialog').top > 0 && window.appUI.tab() === 'scenes';
    const search = $('#setFind');
    const root = document.documentElement;
    root.classList.add('selfPtr');
    checks.settingsCursor = getComputedStyle($('#selfPtrBox')).display === 'none' &&
      [popup, search, $('#settingsClose')].every(el => getComputedStyle(el).cursor !== 'none');
    search.value = 'clock';
    search.dispatchEvent(new Event('input'));
    key(search, 'Escape');
    checks.clearSearch = !search.value && popup.open;
    const answer = window.driftAsk({ title: 'Confirm changes?' });
    checks.nestedPrompt = $('#confirm').matches(':modal') && document.activeElement === $('#confirmYes');
    checks.promptCursor = getComputedStyle($('#confirmYes')).cursor !== 'none';
    $('#confirmNo').click();
    checks.promptReturn = !(await answer) && popup.matches(':modal') && !$('#confirm').open;
    popup.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 1, clientY: 1 }));
    checks.settingsReturn = !popup.open && full();
    checks.cursorRestored = getComputedStyle($('#selfPtrBox')).display !== 'none' && getComputedStyle(root).cursor === 'none';
    root.classList.remove('selfPtr');
    $('#dashJump').click();
    $('#jumpSearch').value = 'shortcuts';
    $('#jumpSearch').dispatchEvent(new Event('input'));
    key($('#jumpSearch'), 'Enter');
    checks.quickJump = !$('#jumpDialog').open && visible('.setPane[data-cat=keys]');
    $('.setNav [data-cat="display"]').click();
    const packButtons = [...document.querySelectorAll('#iconPacks button')];
    checks.packChoices = packButtons.length === 5 && fits('#iconPacks');
    checks.defaultPack = document.body.dataset.iconPack === 'fluent' && packButtons[0].dataset.iconPack === 'fluent' && packButtons[0].ariaPressed === 'true';
    for (const pack of ['outline', 'duo', 'apex', 'solid', 'fluent']) {
      const choice = $('#iconPacks [data-icon-pack="' + pack + '"]');
      choice.click();
      checks['pack-' + pack] = await waitFor(() => document.body.dataset.iconPack === pack && choice.ariaPressed === 'true') &&
        packButtons.filter(b => b.ariaPressed === 'true').length === 1 &&
        packButtons.every(b => (getComputedStyle(b.querySelector('.iconFluent')).display !== 'none') === (b.dataset.iconPack === 'fluent')) &&
        (getComputedStyle($('#dashboard [data-go="media"] .iconFluent')).display !== 'none') === (pack === 'fluent') &&
        packButtons.every(b => (getComputedStyle(b.querySelector('.iconApex')).display !== 'none') === (b.dataset.iconPack === 'apex')) &&
        (getComputedStyle($('#dashboard [data-go="media"] .iconApex')).display !== 'none') === (pack === 'apex') &&
        (getComputedStyle($('#dashboard [data-go="media"] .iconSolid')).display !== 'none') === ['solid', 'apex'].includes(pack);
    }
    checks.glyphs = !document.querySelector('svg[data-icon]:empty');
    checks.styleGrid = visible('#dashStyles') && !visible('#surfTheme') && fits('#dashStyles') &&
      document.querySelectorAll('#dashStyles button').length === $('#surfTheme').options.length;
    for (const theme of ['aurora', 'day', 'glass']) {
      const choice = $('#dashStyles [data-theme="' + theme + '"]');
      choice.click();
      checks['style-' + theme] = await waitFor(() => document.body.classList.contains('theme-' + theme) &&
        choice.ariaPressed === 'true' && $('#surfTheme').value === theme);
    }
    $('#settingsClose').click();
    await hoverHome();
    checks.presence = visible('#dashPresence') && $('#dashPresence b').textContent === 'Offline';
    $('#dashPresence').click();
    checks.roomShortcut = window.appUI.tab() === 'hub' && $('#dashPresence').closest('button') === $('#dashboard [data-go="hub"]');
    await go('settings');
    checks.autoClose = !drawer.open && popup.matches(':modal') && window.appUI.tab() === 'hub';
    key(document.activeElement, 'Escape');
    checks.settingsEscape = !popup.open && full() && window.appUI.tab() === 'hub';
    await hoverHome();
    checks.overlay = drawer.open && full();
    key(drawer, 'Escape');
    const askedOverPage = !drawer.open && $('#confirm').matches(':modal');
    key(window, 'Escape');
    checks.escapeKeepsPage = askedOverPage && !$('#confirm').open && window.appUI.open() && full();
    home();
    checks.homeFocusOnly = !drawer.open && window.appUI.open() && document.activeElement === $('#dashHome');
    $('#dashBack').click();
    checks.screen = !drawer.open && !window.appUI.open();
    const beforeHover = document.activeElement;
    $('#dashHome').dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    checks.hover = await waitFor(() => drawer.open) && document.activeElement === beforeHover;
    $('#dashHome').dispatchEvent(new PointerEvent('pointerleave'));
    checks.leave = await waitFor(() => !drawer.open);
    await hoverHome();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    checks.outside = !drawer.open && $('#dashHome').ariaExpanded === 'false';
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    checks.stageSearch = $('#jumpDialog').open;
    $('#jumpDialog').close();
    const corner = rect('#dashHome');
    const launcher = $('#dashHome'), surfBar = $('#surfBar');
    const hitLauncher = () => document.elementFromPoint(corner.left + 12, corner.top + 12)?.closest('#dashHome') === launcher;
    const bodyClasses = document.body.className;
    document.body.classList.remove('surf-pinned', 'windowed');
    document.body.classList.add('surfing');
    launcher.blur();
    launcher.getAnimations().forEach(a => a.finish());
    checks.surfPageClear = !hitLauncher() && getComputedStyle(launcher).opacity === '0';
    $('#surfEdge').dispatchEvent(new MouseEvent('mouseenter'));
    checks.surfEdgeMenu = hitLauncher();
    await hoverHome();
    surfBar.classList.remove('show');
    checks.surfMenuHeld = drawer.open && hitLauncher();
    key(drawer, 'Escape');
    if ($('#confirm').open) key(window, 'Escape');
    document.body.classList.add('kb-nav');
    launcher.focus();
    // Hidden Electron windows track activeElement without matching :focus.
    const focused = document.activeElement === launcher;
    if (focused) document.activeElement.click();
    checks.surfKeyboard = focused && !drawer.open && document.activeElement === launcher;
    launcher.blur();
    document.body.classList.add('surf-pinned');
    checks.surfDocked = rect('#dashHome').right <= rect('#sbRail').left &&
      rect('#dashHome').bottom <= rect('#surfBar .sbTop').bottom && getComputedStyle(launcher).pointerEvents === 'auto';
    $('#callBar').classList.add('on');
    checks.roomBelowPinnedSurf = $('#callBar').offsetTop >= rect('#surfBar').bottom + 8;
    const rail = $('#callBar'), interactive = () => getComputedStyle(rail).pointerEvents !== 'none';
    const move = clientX => window.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY: 200 }));
    surfBar.classList.add('show');
    move(4);
    checks.surfRoomClear = !interactive() && !rail.classList.contains('peek');
    move(3);
    checks.surfRoomEdge = interactive() && rail.classList.contains('peek');
    surfBar.classList.remove('show');
    rail.classList.remove('on', 'peek');
    document.body.className = bodyClasses;
    const dockFits = () => {
      const bar = rect('#bar'), source = rect('.dockSource'), controls = rect('.transport'), tools = rect('.dockTools');
      return Math.abs(bar.bottom - innerHeight) < 1 && bar.left === 0 && bar.width === innerWidth &&
        visible('#dashNow b') && source.right <= controls.left && controls.right <= tools.left &&
        Math.abs(controls.left + controls.right - innerWidth) < 2 && !visible('#exit') && fits('#bar');
    };
    checks.screenDock = dockFits();
    const panel = $('#panel'), title = $('#dashNow b'), savedTitle = title.textContent;
    const classes = panel.className, eject = $('#eject'), display = eject.style.display;
    panel.classList.add('hasvideo');
    title.textContent = 'A long video title '.repeat(40);
    eject.style.display = '';
    checks.videoDock = dockFits() && rect('#seek').width > innerWidth * .6 &&
      rect('#eject').right <= rect('.dockTools').left && title.scrollWidth > title.clientWidth;
    panel.className = classes;
    title.textContent = savedTitle;
    eject.style.display = display;
    const bar = $('#callBar');
    bar.classList.add('on');
    const folded = rect('#callBar');
    checks.roomBarCentered = folded.width > 0 && folded.top >= corner.bottom &&
      Math.abs(folded.left + folded.width / 2 - corner.left - corner.width / 2) < 1;
    checks.corner = !drawer.open && corner.left < 20 && corner.top < 20 && !window.appUI.open() &&
      document.elementFromPoint(corner.left + 10, corner.top + 10)?.closest('#dashHome') === $('#dashHome');
    await hoverHome();
    checks.drawer = drawer.open && rect('#dashboard').width < innerWidth / 2 && rect('#dashboard').bottom < innerHeight && rect('#dashboard').top >= corner.bottom;
    // Layout offsets exclude the drawer's brief entrance transform.
    checks.roomBarAligned = bar.offsetTop === drawer.offsetTop &&
      bar.offsetLeft === drawer.offsetLeft + drawer.offsetWidth + 12;
    bar.classList.remove('on');
    checks.compact = drawer.scrollHeight <= drawer.clientHeight;
    checks.offlineHidden = !visible('#dashShare') && !$('#dashWatch') && !visible('#dashStatus');
    checks.nonBlocking = document.elementFromPoint(innerWidth - 20, 100)?.closest('#dashboard') === null;
    checks.exitButton = visible('#dashExit');
    $('#dashExit').click();
    checks.exitPrompt = !drawer.open && $('#confirm').matches(':modal');
    $('#confirmNo').click();
    key(window, 'Escape');
    const escOpenedDrawer = drawer.open && !$('#confirm').open;
    key(document.activeElement, 'Escape');
    const escAskedQuit = !drawer.open && $('#confirm').matches(':modal');
    key(window, 'Escape');
    checks.escape = escOpenedDrawer && escAskedQuit && !$('#confirm').open;
    key(window, 'Tab');
    key(document.activeElement, 'Home');
    checks.keyboard = drawer.open && document.activeElement.dataset.go === 'scenes';
    for (const [view, picker] of [['scenes', 'choose'], ['media', 'library']]) {
      const main = $(`#dashboard [data-go="${view}"]`), side = $(`#dashboard [data-go="${picker}"]`);
      main.focus();
      key(main, 'ArrowRight');
      const a = main.getBoundingClientRect(), b = side.getBoundingClientRect();
      checks[picker + 'Button'] = document.activeElement === side && b.left >= a.right && a.top === b.top &&
        b.width >= 32 && !!side.ariaLabel && !!side.querySelector('svg');
      key(side, 'ArrowLeft');
      checks[picker + 'Return'] = document.activeElement === main;
    }
    $('.tabs [data-tab="hub"]').classList.add('unread');
    checks.unread = getComputedStyle($('#dashHome'), '::after').content === '""';
    $('.tabs [data-tab="broadcast"]').classList.add('onair');
    checks.live = getComputedStyle($('#dashHome'), '::after').backgroundColor === getComputedStyle($('.tabs .onair'), '::after').backgroundColor;
    $('.tabs [data-tab="broadcast"]').classList.remove('onair');
    $('.tabs [data-tab="hub"]').classList.remove('unread');
    $('#dashShare').click();
    checks.offline = !drawer.open && window.appUI.tab() === 'hub' && $('#chat').dataset.pane === 'rooms' && full();
    checks.inviteRow = fits('#chSide') && rect('#chJoin').width < rect('#chCode').width &&
      rect('#chJoin').left >= rect('#chCode').right && rect('#chJoin').width > 0;
    $('#shOptsBtn').click();
    const preview = rect('#meHero'), controls = rect('.cardControls');
    checks.cardFits = preview.width > 0 && fits('#shOpts') && fits('.chMe') && fits('.cardControls');
    const portrait = rect('#meFace .face.big');
    checks.cardPortrait = portrait.width === 96 && portrait.height === 96 &&
      portrait.right < rect('#meHero .chMePreview').left && portrait.bottom <= preview.bottom;
    checks.cardSpacing = rect('.chMeFields').top >= preview.bottom &&
      (controls.top >= preview.bottom || (controls.left >= preview.right && controls.left - preview.right <= 32));
    // The room and player editors share this cropper outside #panel. A plain
    // .click() misses the window's outside-mousedown handler.
    const photo = new DataTransfer();
    const blob = await new Promise(resolve => document.createElement('canvas').toBlob(resolve));
    photo.items.add(new File([blob], 'art.png', { type: 'image/png' }));
    $('#meFaceFile').files = photo.files;
    $('#meFaceFile').dispatchEvent(new Event('change'));
    checks.cropOpened = await waitFor(() => visible('#meCrop'));
    for (const selector of ['#meCropCanvas', '#meCropRange', '#meCropCancel']) {
      $(selector).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    }
    $('#meCropCancel').click();
    checks.cropKeptRooms = !visible('#meCrop') && visible('#shOpts') && window.appUI.tab() === 'hub' && full();
    $('#shOptsDone').click();
    // Exercise the connected layout without creating a room or enabling voice.
    const chat = $('#chat'), banner = $('#chBanner'), voice = document.createElement('button');
    voice.className = 'btn vcJoin join';
    voice.textContent = 'Join voice';
    $('#roomCall').append(voice);
    chat.classList.add('online');
    banner.hidden = false;
    const bounds = rect('#chBanner');
    const shine = () => getComputedStyle(banner).getPropertyValue('--mx');
    const rest = shine();
    banner.dispatchEvent(new PointerEvent('pointermove', { clientX: bounds.left + bounds.width * .75, clientY: bounds.top + 10 }));
    checks.bannerHover = (shine() !== rest) === !matchMedia('(prefers-reduced-motion: reduce)').matches;
    banner.dispatchEvent(new PointerEvent('pointerleave'));
    checks.bannerReset = shine() === rest;
    checks.roomLayout = fits('#chat') && fits('#chSide') && fits('#chMain') && fits('#roomNow') &&
      rect('#chCompose').width > 0 && voice.offsetHeight > 0 && voice.offsetHeight <= 34;
    voice.remove();
    banner.hidden = true;
    chat.classList.remove('online');
    // Simulate eligibility only. No microphone, capture or external room is needed.
    const hub = window.broadcastUI.hub;
    window.broadcastUI.hub = () => 'dashboard-test';
    $('#dashShare').hidden = false;
    await hoverHome();
    $('#dashShare').click();
    checks.watch = !drawer.open && window.appUI.tab() === 'broadcast' && !window.appUI.open();
    window.appUI.openTab('broadcast', true);
    checks.picker = !drawer.open && window.appUI.tab() === 'broadcast' && full();
    // Measure the picker with sample source buttons, without requesting desktop capture.
    const sources = $('#bcScreens'), picker = $('#bcOn'), previous = picker.style.display;
    picker.style.display = 'block';
    const samples = Array.from({ length: 8 }, () => {
      const button = document.createElement('button');
      button.className = 'bcSrc';
      button.textContent = 'Screen';
      sources.append(button);
      return button;
    });
    checks.sources = fits('#bcGo') && fits('#bcScreens') && samples[0].offsetWidth >= 140;
    samples.forEach(b => b.remove());
    picker.style.display = previous;
    $('#dashShare').hidden = true;
    window.broadcastUI.hub = hub;
    for (const id of ['scenes', 'media', 'hub', 'surf', 'settings']) {
      await go(id);
      if (id === 'scenes' || id === 'media') {
        checks[id + 'Screen'] = !drawer.open && !window.appUI.open() && window.appUI.tab() === id;
        await go(id === 'scenes' ? 'choose' : 'library');
      }
      if (id === 'scenes') {
        const pick = (g) => $('#scCats [data-g="' + g + '"]').click();
        pick('all');
        const tiles = [...document.querySelectorAll('#tiles .tile')];
        checks.all = tiles.length > 40 && new Set(tiles.map(t => t.dataset.id)).size === tiles.length &&
          tiles.every(t => t.offsetWidth > 0) && fits('#tiles') && localStorage.getItem('drift.scCat') === 'all';
        layout.all = rect('#tiles .tile').width;
        const groups = [...document.querySelectorAll('#tiles .tgroup')];
        checks.sections = groups.every((group, i) => {
          const h = group.querySelector('h3');
          return h.offsetHeight > 14 && +h.dataset.count === group.querySelectorAll('.tile').length &&
            (!i || h.getBoundingClientRect().top > groups[i - 1].getBoundingClientRect().bottom);
        });
        const first = $('#scCats [data-g="all"]');
        first.focus();
        key(first, 'Tab');
        key(first, 'ArrowDown');
        checks.categoryKeys = $('#scCats [data-g="abstract"]').ariaSelected === 'true';
        pick('abstract');
        layout.abstract = rect('#tiles .tile').width;
        checks.rotation = innerHeight < 700 || rect('.rotRow').bottom <= rect('#content').bottom;
        checks.category = !visible('#tiles .game') && fits('#tiles') && (innerWidth < 1200 || layout.abstract > 240);
        for (const chip of document.querySelectorAll('#scCats button')) {
          chip.click();
          if (!fits('#tiles') || !visible('#tiles .on .tile')) checks['category-' + chip.dataset.g] = false;
        }
        pick('all');
        checks.rotationInAll = rect('#contentClip').height < 500 || rect('.rotRow').bottom <= rect('#content').bottom;
        for (const view of ['sound', 'look', 'pick']) {
          $('#scView [data-v="' + view + '"]').click();
          checks[view] = fits('#content');
        }
        $('#tiles .tile[data-id="silk"]').click();
        await new Promise((r) => setTimeout(r, 100));
        checks.scenePick = !drawer.open && !window.appUI.open() && getComputedStyle($('#stage')).opacity === '1' && getComputedStyle($('#c')).display === 'block';
        await go('scenes');
        checks.repeatScenes = !window.appUI.open() && window.appUI.tab() === 'scenes';
        await go('choose');
      }
      if (id === 'settings') {
        for (const button of document.querySelectorAll('.setNav button[data-cat]')) {
          button.click();
          if (!fits('#settingsDialog > section')) checks['settings-' + button.dataset.cat] = false;
        }
        $('.setNav [data-cat="display"]').click();
        layout.settings = rect('.setPanes').width;
        checks.settingsWidth = layout.settings > rect('#settingsDialog').width * .65;
        checks.settingsOverSurf = popup.matches(':modal') && window.appUI.tab() === 'surf' && !window.appUI.open();
        continue;
      }
      if (id === 'media') {
        checks.mediaWidth = rect('.vlib').width > rect('#panel').width * .9;
        checks.openVFile = visible(withFiles ? '#pickVideo' : '#libOpen') && !$('#openVFile');
        $('#playbackOptions').click();
        checks.playbackOptions = visible('#videoFit');
        $('#playbackOptions').click();
        checks.playbackCollapsed = !visible('#videoFit');
        if (!withFiles) checks.empty = visible('#libWelcome') && visible('#libOpen') && visible('#libAdd');
        else {
          checks.library = await waitFor(() => document.querySelectorAll('.libGroup').length === 3);
          $('#libTools [data-kind="music"]').click();
          checks.music = visible('.libGroup.music') && visible('.libGroup.folder') && !visible('.libGroup.video');
          $('#libTools [data-layout="list"]').click();
          checks.list = rect('.libGroup.music .vt').height < 70 && fits('.vmain');
          $('#libTools [data-kind="video"]').click();
          checks.video = visible('.libGroup.video') && !visible('.libGroup.music');
          $('#libTools [data-kind="all"]').click();
          $('#libTools [data-layout="grid"]').click();
          checks.grid = rect('.libGroup.video .vt').height > 80 && fits('#vgrid');
          if (rect('#panel').width >= 1100) checks.mixed = rect('.libGroup.video').top === rect('.libGroup.music').top;
          for (const check of ['selectVideo', 'reselectVideo']) {
            $('.libGroup.video .vt').click();
            checks[check] = await waitFor(() => !window.appUI.open() && window.appUI.tab() === 'media' &&
              visible('#v') && $('#v').readyState >= 2 && $('#v').currentSrc.endsWith('/Sky.mp4'));
            window.appUI.openTab('media');
          }
        }
      }
      if (id === 'hub') checks.chatWidth = rect('#chat').width > rect('#panel').width * .9;
      if (id === 'surf') checks.surfDock = dockFits() && !visible('#play') && !!$('#prevTrack [data-icon="left"]');
      if (id === 'media') checks.mediaDock = dockFits();
      checks[id] = !drawer.open && window.appUI.tab() === id && (id === 'surf' ? !window.appUI.open() :
        full() && visible('section[data-tab="' + id + '"]') && fits('#content'));
      await hoverHome();
      if (id === 'surf') {
        const covered = document.body.classList.contains('covered');
        document.body.classList.add('covered');
        checks.coveredMenu = getComputedStyle(drawer).opacity === '1';
        document.body.classList.toggle('covered', covered);
      }
      const current = id === 'scenes' ? 'choose' : id === 'media' ? 'library' : id;
      checks[id + 'Current'] = drawer.open && $('#dashboard [aria-current]')?.dataset.go === current;
      key(drawer, 'Escape');
      if ($('#confirm').open) key(window, 'Escape');
      if (window.appUI.open()) $('#dashBack').click();
      checks[id + 'Preserved'] = !drawer.open && !window.appUI.open() && visible('#dashHome') && window.appUI.tab() === id;
    }
    $('#dashboardMode').click();
    checks.restored = await waitFor(() => !visible('#dashStyles') && visible('#surfTheme') && visible('.tabs') && !visible('#dashHome') && !visible('#dashHeader') && !drawer.open);
    if (popup.open) popup.close();
    window.appUI.closePanel();
    key(window, 'Escape');
    const classicNav = $('#panel').classList.contains('show') && !$('#panel').classList.contains('open') && !$('#confirm').open;
    key(document.activeElement, 'Escape');
    const classicQuit = !$('#panel').classList.contains('show') && $('#confirm').matches(':modal');
    key(window, 'Escape');
    checks.classicEscape = classicNav && classicQuit && !$('#confirm').open;
    return { ok: Object.values(checks).every(Boolean), checks, size: [innerWidth, innerHeight], layout };
  } catch (e) { return { ok: false, checks, error: String(e.stack) }; }
};

if (require.main === module) {
  const fs = require('fs'), path = require('path');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'drift-dashboard-'));
  const library = path.join(dir, 'Library');
  fs.mkdirSync(path.join(library, 'Recordings'), { recursive: true });
  for (const file of ['Echo.wav', 'Recordings/Concert.mp4']) fs.writeFileSync(path.join(library, file), '');
  const bundled = path.join(__dirname, '../vendor/ffmpeg.exe');
  require('child_process').execFileSync(process.env.DRIFT_FFMPEG || (fs.existsSync(bundled) ? bundled : 'ffmpeg'),
    ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=blue:s=160x90:r=5:d=60', path.join(library, 'Sky.mp4')]);
  const env = { ...process.env, DRIFT_USERDATA: dir, DRIFT_SHOTS: path.join(dir, 'shots'),
    DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_TESTDASH: library };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = require('child_process').spawnSync(require('electron'), [path.join(__dirname, '..')], { env, timeout: 60000, encoding: 'utf8' });
  const line = result.stdout?.split('\n').find((s) => s.includes('[dashboard]'));
  console.log(line || result.error || result.stderr);
  process.exitCode = result.status || !line ? 1 : 0;
}
