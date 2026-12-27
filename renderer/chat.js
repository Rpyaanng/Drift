/* Drift — the panel's Rooms tab: rooms, their channels and messages, and who in them is sharing something to watch
   (watch together itself is app.js's #sh… controls; this draws the Join cards). Everything a person typed is put on the page as text
   (textContent), never as HTML: a small set of Markdown (bold, italic, code, spoilers, quotes, links) is turned into
   elements here, one by one. chat.js in the main process does the talking; this only asks it, through window.drift.chat. */
(() => {
  const api = window.drift;
  const $ = (s) => document.querySelector(s);
  const call = (op, ...a) => api.chat(op, ...a).then((r) => r || {}, (e) => ({ error: String(e && e.message || e) }));
  // h('div.cls', { onclick }, child, 'text', ...): an element, with text children always as text
  function h(spec, props, ...kids) {
    const [tag, ...cls] = spec.split('.');
    const el = document.createElement(tag || 'div');
    if (cls.length) el.className = cls.join(' ');
    for (const [k, v] of Object.entries(props || {})) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v); }
    for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) el.append(k instanceof Node ? k : String(k));
    return el;
  }
  function icon(name) {
    const el = h('span.ico');
    el.innerHTML = window.driftIcons.svg(name, 14);
    return el;
  }

  let info = { me: {}, hubs: [], hosting: null, blocked: [] };
  let sel = { hub: '', ch: 0 };
  try { sel = { ...sel, ...JSON.parse(localStorage.getItem('chatSel') || '{}') }; } catch { /* first time, or storage is off */ }
  let lastKept = '';
  const keep = () => {
    const s = JSON.stringify(sel);
    if (s === lastKept) return;
    lastKept = s;
    try { localStorage.setItem('chatSel', s); } catch { /* fine */ }
  };
  const cache = new Map();        // "hub:ch" -> { msgs: [], more: true, loading: false }
  const unread = new Map();       // "hub:ch" -> count
  const typing = new Map();       // "hub:ch" -> Map(member -> until)
  let mode = null;                // { kind: 'reply' | 'edit', msg }
  const keyOf = (hub, ch) => `${hub}:${ch}`;
  const hubNow = () => info.hubs.find((x) => x.id === sel.hub);
  const chanNow = () => { const x = hubNow(); return x && x.channels.find((c) => c.id === sel.ch); };
  const nameOf = (x, id) => {
    const m = x && x.members.find((y) => y.id === id);
    if (m) return m.name;
    const s = x && (x.suspect || []).find((y) => y.id === id);       // someone the hub sent a bad key for: still named, so the warning makes sense
    return s ? s.name : id === info.me.id ? (info.me.name || 'You') : 'Someone who left';
  };
  const hubPanelEl = $('#panel'), hubSecEl = $('section[data-tab="hub"]');
  const hubTabVisible = () => hubPanelEl.classList.contains('show') && hubPanelEl.classList.contains('open') && hubSecEl.classList.contains('active');
  const narrow = matchMedia('(max-width: 1000px)'), compact = matchMedia('(max-width: 680px)');
  function roomPane(pane) {
    $('#chat').dataset.pane = pane;
    for (const b of $('#roomNav').children) b.setAttribute('aria-pressed', String(b.dataset.pane === pane));
  }
  roomPane('chat');
  for (const b of $('#roomNav').children) b.onclick = () => {
    $('#chat').classList.remove('opts', 'help', 'look');
    roomPane(b.dataset.pane);
    onHubVis();
  };
  const looking = () => hubTabVisible() && !$('#settingsDialog')?.open && !$('#jumpDialog')?.open
    && !(narrow.matches && $('#chat').dataset.pane === 'now') && !(compact.matches && $('#chat').dataset.pane === 'rooms')
    && !$('#chat').matches('.opts, .help, .look');
  let hubDirty = false;
  const syncUnreadDot = () => {
    syncBarChat();
    const tabBtn = document.querySelector('.tabs button[data-tab="hub"]');
    if (tabBtn) tabBtn.classList.toggle('unread', [...unread.values()].some((n) => n));
  };
  let p2p = { role: 'off' }, joined = '';       // watch together as main.js reports it; joined: the code of the share we joined from a card

  // ---- faces: a member's picture, or their initial on a colour of their own until it arrives ----
  const faceData = new Map();       // picture id -> data: URL ('' when it couldn't be had, so it isn't asked for again)
  function face(x, id, cls = '', member) {
    const m = member || (x && x.members.find((y) => y.id === id)) || (id === info.me.id ? { name: info.me.name || 'You', av: info.me.av } : null);
    const name = m ? m.name : '?', av = m && m.av;
    const el = h('span.face' + cls, { 'data-av': av || undefined, 'aria-hidden': 'true' });
    el.style.setProperty('--hue', [...String(id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7));
    const d = av && faceData.get(av);
    el.append(d ? h('img', { src: d, alt: '' }) : (name.trim()[0] || '?').toUpperCase());
    if (av && !faceData.has(av)) {
      faceData.set(av, '');
      call('avatar', x ? x.id : '', id, av).then((r) => {
        if (!r.data || !/^data:image\/(webp|jpeg|png);base64,/.test(r.data)) return;
        faceData.set(av, r.data);
        if (faceData.size > 200) faceData.delete(faceData.keys().next().value);
        for (const e of document.querySelectorAll(`.face[data-av="${CSS.escape(av)}"]`)) e.replaceChildren(h('img', { src: r.data, alt: '' }));
      });
    }
    return el;
  }

  // ---- text to elements: the Markdown Drift understands ----
  const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\|\|[^|\n]+\|\|)|(\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)|(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g;
  function inline(text) {
    const out = [];
    let at = 0;
    for (const m of text.matchAll(INLINE)) {
      if (m.index > at) out.push(text.slice(at, m.index));
      const t = m[0];
      if (m[1]) out.push(h('code', {}, t.slice(1, -1)));
      else if (m[2]) out.push(h('b', {}, t.slice(2, -2)));
      else if (m[3]) out.push(h('span.spoiler', { title: 'Spoiler: click to show', onclick: (e) => e.currentTarget.classList.add('shown') }, t.slice(2, -2)));
      else if (m[4]) out.push(h('i', {}, t.slice(1, -1)));
      else out.push(link(t));
      at = m.index + t.length;
    }
    if (at < text.length) out.push(text.slice(at));
    return out;
  }
  // "Are you sure?" in Drift's own box (ask() in renderer/app.js), not the system's
  const ask = (o) => (window.driftAsk ? window.driftAsk(o) : Promise.resolve(false));
  // A link says where it really goes before it opens (the host as the browser sees it, so look-alike letters show up).
  function link(url) {
    let u = null;
    try { u = new URL(url); } catch { return url; }
    return h('a', { href: '#', title: u.hostname, onclick: async (e) => {
      e.preventDefault();
      if (!(await ask({ title: 'Open this link in Surf?', note: `It goes to ${u.hostname}`, detail: u.href, yes: 'Open it', danger: false }))) return;
      api.cmd({ type: 'surf', do: 'new' }); api.cmd({ type: 'surf', do: 'go', text: u.href });
    } }, url);
  }
  function render(text) {
    const out = [], parts = text.split(/```/);
    parts.forEach((p, i) => {
      if (i % 2) { out.push(h('pre', {}, p.replace(/^\w*\n/, '').replace(/\n$/, ''))); return; }       // ```code```
      const lines = p.split('\n');
      let quote = null;
      lines.forEach((ln, j) => {
        if (/^> ?/.test(ln)) { if (!quote) out.push(quote = h('blockquote')); else quote.append('\n'); quote.append(...inline(ln.replace(/^> ?/, ''))); return; }
        quote = null;
        out.push(...inline(ln));
        if (j < lines.length - 1) out.push('\n');
      });
    });
    return out;
  }
  const when = (at) => {
    const d = new Date(at), now = new Date(), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return t;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    return (d.toDateString() === y.toDateString() ? 'Yesterday ' : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ') + t;
  };

  // ---- the side: hubs, channels, people ----
  function drawSide() {
    syncUnreadDot();
    if (!hubTabVisible()) { hubDirty = true; return; }
    const box = $('#chHubs');
    const typing = newChan && document.activeElement === newChan.input, at = typing && newChan.input.selectionStart;
    box.replaceChildren();
    $('#chHubsHead').hidden = !info.hubs.length;
    const online = hubNow()?.status === 'connected';
    $('#chat').classList.toggle('online', online);
    if (!online) {
      if ($('#chat').dataset.pane === 'now') roomPane('chat');
      for (const id of ['roomFaces', 'roomCall', 'roomActivity', 'roomPeople', 'roomVoice', 'roomStart']) $('#' + id).replaceChildren();
    }
    const channels = h('div.roomChannels');
    for (const x of info.hubs) {
      const open = x.id === sel.hub, n = x.channels.reduce((a, c) => a + (unread.get(keyOf(x.id, c.id)) || 0), 0);
      const canWake = x.status === 'away' && !(x.mine && info.canHost), menu = open && hubMenuItems(x).length;       // (no ⋯ when it would open empty)
      // Double-click an offline hub to go online in it. Each click redraws the side, so the two clicks are matched by time, not by element.
      const click = () => {
        const now = Date.now(), twice = lastHubClick.id === x.id && now - lastHubClick.at < 400;
        lastHubClick = twice ? { id: '', at: 0 } : { id: x.id, at: now };
        if (twice && canWake) call('reconnect', x.id).then((r) => { if (r.error) toast(r.error); });
        pick(x.id, open ? sel.ch : (x.channels[0] || {}).id || 0);
      };
      box.append(h('div.chHubRow', {}, h('button.chHub' + (open ? '.on' : ''), { title: x.note || (canWake ? `Double-click to go online in ${x.name || 'this room'}` : ''), onclick: click },
        roomPortrait(x), h('b', {}, x.name || 'Room',
          h('small.dashRoomState', {}, x.status === 'connected' ? (x.room?.in ? 'Online · In voice' : 'Online') : x.status === 'connecting' ? 'Connecting…' : 'Offline')), x.mine ? h('em', {}, 'yours') : null, (x.lives || []).length ? h('span.liveTag', { title: 'Someone here is sharing something to watch' }, '▶') : null,
        !open && n ? h('span.badge', {}, n > 99 ? '99+' : n) : null),
        menu ? h('button.chMenuBtn' + (menuHub === x.id ? '.on' : ''), { title: 'More for this room', onclick: (e) => { e.stopPropagation(); menuHub = menuHub === x.id ? '' : x.id; drawSide(); } }, '⋯') : null));
      if (!online && (lookOf(x).banner || lookOf(x).picture)) {
        const tile = box.lastElementChild.querySelector('.chHub');
        roomArt(x, 'banner').then(url => {
          if (!url || !tile.isConnected) return;
          tile.classList.add('roomTile');
          tile.style.backgroundImage = 'linear-gradient(#080c1466, #080c14cf), url("' + url + '")';
        });
      }
      if (!open) continue;
      if (menuHub === x.id && menu) box.append(hubMenu(x));
      if (x.status === 'connected') {       // what the hub said about people that didn't check out
        for (const w of x.suspect || []) box.append(h('p.warn', {}, `⚠ The room sent a key for ${w.name} that doesn't belong to them, so Drift is ignoring it. The room host may be interfering.`));
        for (const w of x.lookalikes || []) box.append(h('p.warn', {}, `⚠ This ${w.name} has a different key from the ${w.name} you met here before. It may be a new PC, or the room pretending. Click their name in People and compare safety numbers.`));
      }
      if (x.channels.length) channels.append(h('h3.sub', {}, 'Channels'));
      x.channels.forEach((c, i) => {
        const u = unread.get(keyOf(x.id, c.id)) || 0;
        channels.append(h('button.chChan' + (i ? '' : '.first') + (c.id === sel.ch ? '.on' : '') + (u ? '.new' : ''), { onclick: () => pick(x.id, c.id) }, '# ' + c.name, u ? h('span.badge', {}, u > 99 ? '99+' : u) : null));
      });
      if (x.status === 'connected') {
        channels.append(newChan && newChan.hub === x.id ? newChan.input : h('button.chChan.add', { title: 'Make a channel', onclick: () => makeChannel(x) }, '+ New channel'));
        drawRoom(x);
        channels.append(h('button.chChan.add', { title: 'Copies a code friends paste into their Drift. It works for 7 days.', onclick: () => invite(x) }, '+ Copy an invite'));
      }
    }
    box.append(channels);
    drawHostBtn();
    if (typing) { newChan.input.focus(); newChan.input.setSelectionRange(at, at); }       // drawn again while typing: carry on where you were
  }

  // The ⋯ next to the open hub: everything you do to the hub itself, out of the way of the chat.
  let menuHub = '', lastHubClick = { id: '', at: 0 };
  function hubMenuItems(x) {
    const item = (label, title, fn, danger) => h('button.chMenuItem' + (danger ? '.danger' : ''), { title, onclick: () => { menuHub = ''; drawSide(); fn(); } }, label);
    const pinnedHere = voiceSet.pin === x.id, on = x.status === 'connected';
    return [
      on && x.host ? item('Customize room…', 'Change the room artwork, name and style for everyone.', () => lookOpen(true)) : null,
      on && x.host ? item('Withdraw invites', 'Every invite code made so far stops working. People already here stay.', () => withdraw(x)) : null,
      on && activeHubId() === x.id ? item(pinnedHere ? 'Let voice follow the open room' : 'Keep voice in this room', pinnedHere ? 'Voice follows whichever room is open here again' : 'Stay in this room\'s voice chat when you open another room', () => api.patch({ voice: { pin: pinnedHere ? '' : x.id } })) : null,
      on ? item('Disconnect', 'Go offline from this room without leaving it. Double-click the room to come back.', () => call('disconnect', x.id)) : null,
      x.mine ? null       // (Host / Stop hosting is the button at the bottom)
        : item('Leave room', 'You\'ll need a new invite to come back.', async () => { if (await ask({ title: `Leave ${x.name}?`, note: 'You\'ll need a new invite to come back.', yes: 'Leave room' })) call('leave', x.id).then(() => { sel = { hub: '', ch: 0 }; keep(); }); }, true),
    ].filter(Boolean);
  }
  const hubMenu = (x) => h('div.chMenu', {}, ...hubMenuItems(x));
  document.addEventListener('click', (e) => { if (menuHub && !e.target.closest('.chMenu, .chMenuBtn')) { menuHub = ''; drawSide(); } });
  document.addEventListener('keydown', (e) => { if (menuHub && e.key === 'Escape') { e.preventDefault(); menuHub = ''; drawSide(); } });       // (only the menu: app.js leaves a handled Escape alone)

  // ---- the hub's look, which its host picks (hub.js cleanLook): a banner over the chat, a style for the whole tab and a colour ----
  // The banner is a picture the hub checked and main.js keeps (fetched once per id); only a data: URL of one of three raster types
  // ever goes into the page's CSS.
  const LOOKS = [
    { id: 'calm', name: 'Calm', note: 'Drift as it is: soft glass and quiet type.' },
    { id: 'neon', name: 'Neon', note: 'Dark, with glowing edges and big capitals.' },
    { id: 'cozy', name: 'Cozy', note: 'Rounded and warm, with a storybook serif.' },
    { id: 'arcade', name: 'Arcade', note: 'Square corners, chunky borders, monospace.' },
    { id: 'minimal', name: 'Minimal', note: 'Flat and thin: lines, no fills.' },
  ];
  const LOOK_COLORS = ['#22c08a', '#3fa7ff', '#8b7bff', '#ff5fa2', '#ff7a45', '#f2c94c', '#2ee6d6', '#e8e8f0'];
  const BANNER_OK = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/;
  const lookOf = (x) => (x && x.look) || { style: 'calm', accent: '', tagline: '', banner: '', picture: '' };
  // One request per asset, even if the rail, editor and room header render together.
  // Older rooms may have either image or a separately chosen pair.
  const roomImages = new Map();
  function roomArt(x, kind) {
    const l = lookOf(x);
    if (!l[kind]) kind = kind === 'banner' ? 'picture' : 'banner';
    const id = l[kind];
    if (!id) return Promise.resolve('');
    const preset = presetOf[x.id];
    if (kind === 'banner' && preset?.bid === id && /^[a-z]{1,24}$/.test(preset.id)) {
      return Promise.resolve('banners/' + preset.id + '.svg');
    }
    const key = x.id + ':' + kind;
    if (roomImages.get(key)?.id !== id) {
      const request = call('banner', x.id, kind).then(r => {
        if (r.id === id && BANNER_OK.test(r.data)) return r.data;
        if (roomImages.get(key)?.id === id) roomImages.delete(key);
        return '';
      });
      roomImages.set(key, { id, request });
    }
    return roomImages.get(key).request;
  }
  function roomPortrait(x, el, name = x.name) {
    const small = !el, l = lookOf(x);
    el ||= h('span.roomPortrait.small', { 'aria-hidden': 'true' });
    el.dataset.frame = l.frame || 'chrome';
    el.style.setProperty('--pc', l.accent || 'var(--accent)');
    const face = h('span.roomInitial', {}, Array.from(name || 'Room')[0].toUpperCase());
    el.replaceChildren(face, small ? h('span.dot.' + x.status) : h('span.ccCrest', {}, crestIcon(l.crest || 'nova')));
    roomArt(x, 'picture').then(url => {
      if (url && face.isConnected) face.replaceChildren(h('img', { src: url, alt: '', draggable: 'false' }));
    });
    return el;
  }
  // Sample the two ends separately so a multicolour banner keeps its colour direction.
  // Only do this for the active chat, once per artwork change, never per message.
  let chatArtwork = '';
  async function themeChat(url) {
    if (url === chatArtwork) return;
    chatArtwork = url;
    const chat = $('#chat');
    chat.classList.toggle('withArtwork', !!url);
    for (const prop of ['--room-image', '--room-left', '--room-right', '--room-strength']) chat.style.removeProperty(prop);
    if (looking() && follow) list.scrollTop = list.scrollHeight;
    if (!url) return;
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      if (url !== chatArtwork) return;
      const canvas = document.createElement('canvas');
      canvas.width = 48;
      canvas.height = 12;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, 48, 12);
      let bright = 0;
      for (const [side, x] of [['left', 0], ['right', 24]]) {
        const pixels = ctx.getImageData(x, 0, 24, 12).data;
        const rgb = [0, 0, 0];
        let total = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
          if (r * .21 + g * .72 + b * .07 > 180 && pixels[i + 3] > 128) bright++;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const weight = pixels[i + 3] * (chroma + 8) ** 2;
          for (let c = 0; c < 3; c++) rgb[c] += pixels[i + c] * weight;
          total += weight;
        }
        if (!total) continue;
        const colour = rgb.map(v => Math.round(v / total));
        if (Math.max(...colour) - Math.min(...colour) >= 12) {
          chat.style.setProperty('--room-' + side, 'rgb(' + colour.join(' ') + ')');
        }
      }
      // Temper large bright areas without dimming a dark scene with a few stars.
      chat.style.setProperty('--room-strength', String(.38 - .16 * Math.min(1, bright / (48 * 12 * .2))));
    } catch {
      // If pixels are unavailable, the artwork can still use the room accent.
      if (url !== chatArtwork) return;
    }
    chat.style.setProperty('--room-image', 'url("' + url + '")');
  }
  function paintBanner(el, nameEl, tagEl, x, l, name) {
    roomPortrait(x, el.querySelector('.roomPortrait'), name);
    el.dataset.finish = l.finish || 'matte';
    el.classList.toggle('moving', !!l.motion);
    const art = roomArt(x, 'banner');
    el.roomArt = art;
    art.then(url => {
      if (el.roomArt !== art || !el.isConnected) return;
      el.style.backgroundImage = url ? 'url("' + url + '")' : '';
      el.classList.toggle('pic', !!url);
      if (el.id === 'chBanner') themeChat(url);
    });
    el.dataset.look = l.style;
    window.driftSetAccent(el, l.accent);
    nameEl.textContent = name;
    tagEl.textContent = l.tagline;
  }
  function drawBanner() {
    if (!hubTabVisible()) { hubDirty = true; return; }
    const x = hubNow(), l = lookOf(x), el = $('#chBanner');
    // the style and colour are the open hub's, for its side and its chat (Options and Help stay yours)
    $('#chat').dataset.look = x ? l.style : 'calm';
    for (const e of [$('#chSide'), $('#chMain'), $('#roomNow'), $('#hubLook')]) window.driftSetAccent(e, x && l.accent);
    el.hidden = !x;
    if (el.dataset.room !== x?.id) {
      el.dataset.room = x?.id || '';
      el.style.backgroundImage = '';
      themeChat('');
    }
    if (!el.hidden) paintBanner(el, $('#chBnName'), $('#chBnTag'), x, l, x.name || 'Room');
    else { el.roomArt = null; themeChat(''); }
  }

  // The host's editor (⋯ → Customize room…), in the chat's place like Options. Each change goes to the hub at once; the
  // hub sends it back to everyone, this tab included, so what's drawn is always what the hub has.
  const lookHub = () => { const x = hubNow(); return x && x.host && x.status === 'connected' ? x : null; };
  function lookOpen(on) {
    roomPane('chat');
    $('#chat').classList.toggle('look', on);
    if (on) { $('#chat').classList.remove('opts', 'help'); $('#lkName').value = (hubNow() || {}).name || ''; $('#lkTag').value = lookOf(hubNow()).tagline; drawLook(); $('#hubLook').scrollTop = 0; } else markRead();
  }
  async function lookSet(o) {
    const x = lookHub();
    if (!x) { lookOpen(false); return; }
    const r = await call('setLook', x.id, o);
    if (r.error) { toast(r.error); return null; }
    return r;
  }
  function drawLook() {
    if (!$('#chat').classList.contains('look')) return;
    const x = lookHub();
    if (!x) { lookOpen(false); return; }
    const l = lookOf(x);
    paintBanner($('#lkPreview'), $('#lkPvName'), $('#lkPvTag'), x, l, document.activeElement === $('#lkName') ? $('#lkName').value || x.name : x.name);
    if (document.activeElement === $('#lkTag')) $('#lkPvTag').textContent = $('#lkTag').value;
    $('#lkPhotoDrop').hidden = !l.picture && !l.banner;
    $('#lkMotion').checked = !!l.motion;
    $('#lkUndo').hidden = roomUndo?.id !== x.id;
    for (const b of $('#lkDetails').querySelectorAll('button')) b.setAttribute('aria-pressed', String(l[b.dataset.key] === b.value));
    drawPresets(x, l);
    $('#lkStyles').replaceChildren(...LOOKS.map((s) => h('button.lkStyle' + (s.id === l.style ? '.on' : ''), { title: s.note, 'data-look': s.id, 'aria-pressed': String(s.id === l.style), onclick: () => lookSet({ look: { style: s.id } }) },
      h('span.lkSwatch', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('b', {}, s.name), h('span', {}, s.note))));
    const sw = (c, label) => h('button.lkColor' + ((l.accent || '') === c ? '.on' : '') + (c ? '' : '.own'), { title: label, 'aria-label': label, 'aria-pressed': String((l.accent || '') === c), style: c ? `--c: ${c}` : undefined, onclick: () => lookSet({ look: { accent: c } }) });
    const custom = h('input', { type: 'color', value: l.accent && !LOOK_COLORS.includes(l.accent) ? l.accent : '#22c08a', title: 'Any colour', 'aria-label': 'Any colour' });
    custom.addEventListener('change', () => lookSet({ look: { accent: custom.value } }));
    $('#lkColors').replaceChildren(sw('', 'Each person\'s own'), ...LOOK_COLORS.map((c) => sw(c, c)), h('label.lkColor.any' + (l.accent && !LOOK_COLORS.includes(l.accent) ? '.on' : ''), { title: 'Any colour', style: l.accent && !LOOK_COLORS.includes(l.accent) ? `--c: ${l.accent}` : undefined }, custom));
  }
  $('#lkDone').addEventListener('click', () => lookOpen(false));
  for (const id of ['#lkPhoto', '#lkPhotoPick']) $(id).onclick = () => $('#lkPhotoFile').click();
  $('#lkPhotoFile').onchange = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (lookHub()) uploadAvatar(file, lookHub().id);
  };
  $('#lkPreview').ondragover = e => { e.preventDefault(); e.stopPropagation(); };
  $('#lkPreview').ondrop = e => {
    e.preventDefault(); e.stopPropagation();
    if (lookHub()) uploadAvatar(e.dataTransfer.files[0], lookHub().id);
  };
  $('#lkPhotoDrop').onclick = () => lookSet({ picture: '', banner: '' });
  $('#lkMotion').onchange = e => lookSet({ look: { motion: e.target.checked } });
  // name and tagline: sent when you stop typing (or press Enter); the preview follows each key
  let lkTimer = null;
  const lkSend = () => { clearTimeout(lkTimer); lkTimer = null; const x = lookHub(); if (!x) return; const o = { look: { tagline: $('#lkTag').value } }; if ($('#lkName').value.trim()) o.name = $('#lkName').value; lookSet(o); };
  for (const id of ['#lkName', '#lkTag']) {
    $(id).addEventListener('input', () => { drawLook(); clearTimeout(lkTimer); lkTimer = setTimeout(lkSend, 700); });
    $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') lkSend(); });
    $(id).addEventListener('blur', () => { if (lkTimer) lkSend(); });
  }
  // Use the icon's focal point for the wide crop, keeping the source edges inside the image.
  function bannerRect(iw, ih, zoom = 1, cx = iw / 2, cy = ih / 2) {
    const w = Math.min(iw, ih * 4) / zoom, h = w / 4;
    return [Math.max(0, Math.min(iw - w, cx - w / 2)), Math.max(0, Math.min(ih - h, cy - h / 2)), w, h];
  }
  function bannerStrip(src, rect, vector = false) {
    const cv = document.createElement('canvas'), g = cv.getContext('2d');
    const steps = [[2400, 0.88], [1920, 0.85], [1600, 0.82], [1200, 0.82], [1200, 0.7], [960, 0.7], [960, 0.55], [720, 0.55], [640, 0.45]];
    for (const [w, q] of steps) {
      if (!vector && w > rect[2] && w > 1200) continue;
      cv.width = w; cv.height = w / 4;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, ...rect, 0, 0, cv.width, cv.height);
      const data = cv.toDataURL('image/webp', q);
      if (data.length <= 150000) return data;
    }
    return '';
  }
  // Drift's own banners (renderer/banners, drawn by scripts/make-banners.js). Which one a hub has is remembered on this PC
  // (the hub only keeps the picture), by the picture's id, so it's marked for as long as that picture is the banner.
  const PRESETS = Array.isArray(window.DRIFT_BANNERS) ? window.DRIFT_BANNERS : [];
  let presetOf = {};
  try { presetOf = JSON.parse(localStorage.getItem('hubBannerPresets') || '{}') || {}; } catch { /* first time, or storage is off */ }
  function presetSet(x, id, bid) {
    if (!x) return;
    if (id) presetOf[x.id] = { id, bid }; else delete presetOf[x.id];
    try { localStorage.setItem('hubBannerPresets', JSON.stringify(presetOf)); } catch { /* fine */ }
  }
  async function presetPick(p, btn) {
    const x = lookHub();
    if (!x || btn.classList.contains('busy')) return;
    btn.classList.add('busy');
    try {
      const art = await call('bannerArt', p.id);
      if (!art.svg) { toast('That banner couldn\'t be opened.'); return; }
      const img = new Image();
      const hiSvg = art.svg.replace(/width="1200"\s+height="300"/, 'width="2400" height="600"');
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(hiSvg);
      await img.decode();
      const data = bannerStrip(img, bannerRect(img.naturalWidth, img.naturalHeight), true);
      if (!data) { toast('That banner couldn\'t be made.'); return; }
      if (lookHub()?.id !== x.id) return;
      const r = await lookSet({ banner: data, picture: '' });
      if (r) { presetSet(x, p.id, r.look && r.look.banner); drawLook(); drawBanner(); drawCall(); }
    } catch { toast('That banner couldn\'t be opened.'); } finally { btn.classList.remove('busy'); }
  }
  $('#lkPresets').replaceChildren(...PRESETS.map((p) => h('button.lkPreset', { 'data-preset': p.id, title: p.name, 'aria-label': p.name, 'aria-pressed': 'false', onclick: (e) => presetPick(p, e.currentTarget) },
    h('img', { src: `banners/${p.id}.svg`, alt: '', loading: 'lazy', draggable: 'false' }), h('span', {}, p.name))));
  function drawPresets(x, l) {
    const mine = x && presetOf[x.id] && l.banner && presetOf[x.id].bid === l.banner ? presetOf[x.id].id : '';
    for (const b of $('#lkPresets').children) { const on = b.dataset.preset === mine; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  }

  // ---- the middle: one channel's messages ----
  function drawHead() {
    if (!hubTabVisible()) { hubDirty = true; return; }
    const x = hubNow(), c = chanNow();
    const title = $('#chTitle');
    title.textContent = c ? '#' + c.name + ' · ' + x.name : x ? x.name : 'Chat';
    title.title = title.textContent;
    const sub = $('#chSub');
    sub.textContent = !x ? 'Join with an invite or host your own room.'
      : x.mine && info.canHost ? 'Not hosting. Press Host to start it.'
      : x.status !== 'connected' ? ''
      : x.mine ? (shareSet.keepLogs === false ? 'Messages are cleared when Drift closes.' : 'Chat history stays on this PC between sessions.')
      : 'The room host can read and save messages and pictures.';
    sub.title = sub.textContent;
    const input = $('#chInput');
    input.disabled = sending || !c || !x || x.status !== 'connected';
    input.placeholder = input.disabled ? '' : `Message #${c.name}`;
    for (const b of ['#chFileBtn', '#chGifBtn', '#chEmojiBtn']) $(b).disabled = input.disabled;
    if (input.disabled && pickOpen) closePick();
  }
  function buildMsgRow(x, m, prev, byId) {
    const mine = m.from === info.me.id, head = !prev || prev.from !== m.from || m.at - prev.at > 5 * 60e3 || m.reply;
    const row = h('div.chMsg' + (head ? '.head' : '') + (mine ? '.mine' : ''), { 'data-id': m.id });
    if (m.reply) {
      const to = byId ? byId.get(m.reply) : null;
      row.append(h('div.chRe', {}, '↪ ', to ? h('b', {}, nameOf(x, to.from)) : 'a deleted message', to ? ' ' + (to.text || picWord(to)).slice(0, 80) : ''));
    }
    if (head) row.append(Object.assign(face(x, m.from, '.msgFace'), { driftMenu: () => personMenu(x, m.from) }), h('div.chBy', {}, Object.assign(h('b', {}, nameOf(x, m.from)), { driftMenu: () => personMenu(x, m.from) }), h('time', { title: new Date(m.at).toLocaleString() }, when(m.at))));
    const sharedLoop = m.text && window.MusicLoop && window.MusicLoop.extractCode(m.text);
    const plainText = sharedLoop ? m.text.replace(sharedLoop.code, '').trim() : m.text;
    if (plainText || m.edited) row.append(h('div.chText', {}, render(plainText), m.edited ? h('span.chEd', { title: 'Edited ' + new Date(m.edited).toLocaleString() }, ' (edited)') : null));
    if (sharedLoop) {
      row.append(h('div.chLoopCard', {},
        h('div.chLoopMeta', {}, h('b', {}, 'Music Maker loop'), h('span', {}, window.MusicLoop.summarize(sharedLoop.loop))),
        h('div.chLoopBtns', {},
          h('button.btn.primary', { type: 'button', onclick: () => window.driftLoadLoop && window.driftLoadLoop(sharedLoop.loop, true) }, 'Open & Play'),
          h('button.btn.ghost', { type: 'button', onclick: () => { api.cmd({ type: 'clip', text: sharedLoop.code }); toast('Loop code copied'); } }, 'Copy code'))));
    }
    if (m.file) row.append(pic(x, m.file));
    else if (m.offer) row.append(fileCard(x, m));
    else if (!m.text) row.append(h('div.chText.chGone', {}, 'This picture isn\'t available in this room any more.'));
    if (m.reacts && m.reacts.length) row.append(reactRow(x, m));
    const tools = h('div.chTools');
    for (const e of ['👍', '❤️', '😂']) tools.append(h('button.mini.emoMini', { title: `React with ${e}`, onclick: () => toggleReact(x, m, e) }, e));
    tools.append(h('button.mini', { title: 'React with any emoji', onclick: (ev) => openPick('emoji', m, ev.currentTarget) }, 'React'));
    tools.append(h('button.mini', { onclick: () => setMode('reply', m) }, 'Reply'));
    if (mine) tools.append(h('button.mini', { onclick: () => setMode('edit', m) }, 'Edit'));
    const del = async () => { if (await ask({ title: 'Delete this message?', note: 'It\'s deleted for everyone in the room.', yes: 'Delete' })) call('delete', x.id, m.id).then((r) => r.error && toast(r.error)); };
    if (mine || x.host) tools.append(h('button.mini.danger', { onclick: del }, 'Delete'));
    row.append(tools);
    // its right-click menu (menu.js): what the buttons over it do, and Copy
    row.driftMenu = () => [
      { label: 'Reply', act: () => setMode('reply', m) },
      mine ? { label: 'Edit', act: () => setMode('edit', m) } : null,
      { sep: true },
      ...['👍', '❤️', '😂'].map((e) => ({ label: `React ${e}`, act: () => toggleReact(x, m, e) })),
      { label: 'React with any emoji…', act: () => openPick('emoji', m, row) },
      { sep: true },
      m.text ? { label: 'Copy text', act: () => api.cmd({ type: 'clip', text: m.text }) } : null,
      mine || x.host ? { sep: true } : null,
      mine || x.host ? { label: 'Delete message', danger: true, act: del } : null,
    ];
    return row;
  }
  const list = $('#chList');
  const nearEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  let follow = true;
  function drawList(stick) {
    if (stick) follow = true;
    if (!looking()) { hubDirty = true; return; }
    const x = hubNow(), c = chanNow(), k = c && keyOf(x.id, c.id), got = k && cache.get(k);
    const top = list.scrollTop;
    listWas = listKey();
    list.replaceChildren();
    if (!x || x.status !== 'connected') { list.append(drawIntro(x)); list.scrollTop = 0; return; }       // not online in a hub: say what one is
    if (!c) { list.append(h('p.note', {}, 'Choose New channel to start a conversation.')); return; }
    if (!got || (!got.msgs.length && got.loading)) { list.append(h('p.note', {}, 'Loading messages…')); return; }
    if (got.error) list.append(h('p.warn', {}, got.error), h('button.btn.ghost.chMore', { onclick: () => load(x.id, c.id) }, 'Try again'));
    if (got.more && got.msgs.length) list.append(h('button.btn.ghost.chMore', { onclick: () => older(x.id, c.id) }, got.loading ? 'Loading…' : 'Show older messages'));
    if (!got.msgs.length && !got.error) {
      list.append(h('div.roomEmpty', {}, icon('chat'), h('b', {}, 'Welcome to #' + c.name),
        h('span', {}, 'Send the first message or invite friends to join you.'),
        h('button.btn.primary', { onclick: () => invite(x) }, icon('link'), 'Copy invite'),
        x.host && h('button.btn.ghost', { onclick: () => lookOpen(true) }, icon('settings'), 'Customize room')));
    }
    const byId = new Map(got.msgs.map((y) => [y.id, y]));
    let prev = null;
    for (const m of got.msgs) {
      list.append(buildMsgRow(x, m, prev, byId));
      prev = m;
    }
    list.scrollTop = follow ? list.scrollHeight : top;
  }
  const picWord = (m) => (m.file ? (m.file.mime === 'image/gif' ? '(a GIF)' : '(a picture)') : m.offer ? `(a file: ${m.offer.name})` : '');

  // ---- files offered from someone's PC (docs/plans/files.md): a card saying what it is, how its download is doing, and what
  // you can do with it. main.js sends how every transfer is doing (ft); the cards are filled again from that as it changes. ----
  let ft = { runs: [], preps: [], downloads: [], notes: {}, sent: {}, folder: '', awake: false };
  const RELAY_MAX = 500 * 1024 * 1024;       // bigger files connect directly (hub.js LIMITS.relayMax)
  const sizeText = (n) => (n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : n < 1024 ** 3 ? (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + ' MB' : (n / 1024 ** 3).toFixed(1) + ' GB');
  const timeLeft = (s) => (s < 90 ? `about ${Math.max(1, Math.round(s))} s left` : s < 5400 ? `about ${Math.round(s / 60)} min left` : `about ${(s / 3600).toFixed(1)} h left`);
  const pct = (a, b) => `${Math.floor((100 * a) / Math.max(1, b))}%`;
  function fileCard(x, m) {
    const box = h('div.chFile', { 'data-offer': m.offer.id });
    box.msg = m; box.hubId = x.id;
    fillCard(box);
    return box;
  }
  function fillCard(box) {
    const x = info.hubs.find((y) => y.id === box.hubId), m = box.msg, o = m.offer;
    if (!x) return;
    const here = (info.offers || []).includes(o.id), mine = m.from === info.me.id, who = nameOf(x, m.from);
    const run = ft.runs.find((r) => r.offer === o.id && r.role === 'recv'), sends = ft.runs.filter((r) => r.offer === o.id && r.role === 'send');
    // (the same file offered again, under a new message: what came of the last offer counts, as files.js carries on from it)
    const dl = ft.downloads.find((d) => d.offer === o.id) || ft.downloads.find((d) => d.root === o.root && d.size === o.size && (d.path || (d.partial && !ft.runs.some((r) => r.offer === d.offer))));
    const note = ft.notes[o.id] || (dl && dl.offer === o.id && dl.why), owner = x.members.find((y) => y.id === m.from), online = !!(owner && owner.online);
    const lines = [], btns = [];
    let bar = null;
    const btn = (label, fn, cls = '') => h('button.mini' + cls, { onclick: fn }, label);
    if (dl && dl.path) {
      lines.push('Downloaded');
      btns.push(btn('Open', () => call('ftOpen', dl.offer).then((r) => r.error && toast(r.error))), btn('Show in folder', () => call('ftShow', dl.offer).then((r) => r.error && toast(r.error))));
    } else if (run) {
      bar = run.got / Math.max(1, o.size);
      const moving = run.state === 'verified';
      lines.push(moving ? `${sizeText(run.got)} of ${sizeText(o.size)}${run.rate > 1024 ? ` · ${sizeText(run.rate)}/s · ${timeLeft((o.size - run.got) / run.rate)}` : ''}` : run.got ? `Connecting to ${who} to carry on (${pct(run.got, o.size)})…` : `Connecting to ${who}…`);
      if (run.direct) lines.push('Directly between your PCs');
      btns.push(btn('Pause', () => call('ftStop', o.id, false)), btn('Cancel', () => stopDownload(o), '.danger'));
    } else if (here) {
      lines.push(o.gone ? 'No longer offered' : 'Offered from this PC: it stays here, and friends download it from you');
      for (const r of sends) lines.push(`Sending to ${r.peerName}${r.state === 'verified' ? ` · ${pct(r.got, o.size)}` : '…'}`);
      if ((ft.sent[o.id] || []).length) lines.push('Downloaded by ' + ft.sent[o.id].join(', '));
      if (!o.gone && o.size > RELAY_MAX) lines.push('Over 500 MB, so whoever downloads it connects to your PC directly');
      if (!o.gone) btns.push(btn('Stop offering', () => call('offerDrop', x.id, o.id).then((r) => r.error && toast(r.error))));
    } else if (o.gone) {
      lines.push('No longer offered');
      if (dl && dl.partial) {
        lines.push(`${pct(dl.got, o.size)} was downloaded: if ${who} offers it again, it carries on from there`);
        btns.push(btn('Discard what was downloaded', () => call('ftStop', dl.offer, true)));
      }
    } else if (mine) {
      lines.push('Offered from your other PC');
    } else if (dl && dl.partial) {
      bar = dl.got / Math.max(1, o.size);
      const at = `${pct(dl.got, o.size)} (${sizeText(dl.got)} of ${sizeText(o.size)})`;
      if (dl.paused) {       // you paused it, or it failed a check: it waits for you
        lines.push(`Stopped at ${at}${online ? '' : ` · ${who} is offline`}`);
        btns.push(btn('Resume', () => download(x, m)), btn('Discard', () => stopDownload(o, dl.offer), '.danger'));
        if (!online) btns[0].disabled = true;
      } else {       // it dropped (the hub, or their PC): it carries on by itself
        lines.push(online ? `Carrying on from ${at}…` : `Paused at ${at} · it carries on by itself when ${who} is back online`);
        btns.push(btn('Pause', () => call('ftStop', dl.offer, false)), btn('Discard', () => stopDownload(o, dl.offer), '.danger'));
      }
    } else {
      const b = btn(o.size > RELAY_MAX ? 'Download (direct)' : 'Download', () => download(x, m));
      b.title = online ? `Saves to ${ft.folder || 'Downloads\\Drift'}` : `${who} is offline: the file is on their PC`;
      if (!online) { b.disabled = true; lines.push(`${who} is offline`); }
      btns.push(b);
    }
    if (note && !run && !(dl && dl.path)) lines.push(h('span.chFileErr', {}, note));
    box.classList.toggle('gone', !!o.gone && !(dl && dl.path));
    box.replaceChildren(
      h('div.chFileIco', {}, (o.name.match(/\.([A-Za-z0-9]{1,5})$/) || ['', 'file'])[1].toUpperCase()),
      h('div.chFileBody', {}, h('b.chFileName', { title: o.name }, o.name), h('span.chFileSize', {}, sizeText(o.size)),
        bar !== null ? h('div.chFileBar', {}, h('i', { style: `width:${Math.min(100, Math.max(0, bar * 100)).toFixed(1)}%` })) : null,
        lines.map((l) => h('div.chFileLine', {}, l)), btns.length ? h('div.chFileBtns', {}, btns) : null));
  }
  async function download(x, m) {
    const o = m.offer, who = nameOf(x, m.from);
    const direct = () => ask({ title: `Connect directly to ${who}?`, note: `Files over 500 MB go straight between your PCs, not through the room, so ${who}'s PC and yours see each other's IP address.`, yes: 'Download', danger: false });
    let d = false;
    if (o.size > RELAY_MAX) { if (!(await direct())) return; d = true; }
    let r = await call('ftGet', x.id, o, m.from, d);
    if (r.error && r.direct && !d) { if (!(await direct())) return; r = await call('ftGet', x.id, o, m.from, true); }
    if (r.error) toast(r.error);
  }
  async function stopDownload(o, id = o.id) {       // (id: the download's own, when it came of an earlier offer of the same file)
    if (await ask({ title: `Throw away ${o.name}?`, note: 'What was downloaded so far is deleted. Pause keeps it, to carry on later.', yes: 'Throw it away' })) call('ftStop', id, true);
  }
  const folderBtn = $('#ftFolderBtn');
  if (folderBtn) folderBtn.addEventListener('click', () => call('ftFolder').then((r) => { if (r.folder) $('#ftFolderText').textContent = r.folder; }));
  function onFt(next) {
    ft = next || ft;
    if ($('#ftFolderText') && ft.folder) $('#ftFolderText').textContent = ft.folder;
    for (const el of document.querySelectorAll('.chFile')) fillCard(el);
    if (attach && attach.file && attach.sending) {
      const p = ft.preps.find((y) => y.name === attach.name);
      if (p) $('#chAttachText').textContent = `Reading ${attach.name} to make its check… ${pct(p.done, p.size)}`;
    }
  }

  // ---- pictures and GIFs in messages: fetched from the hub through chat.js once, kept here as blob: URLs ----
  // The box is sized from what the sender said the picture measures, so the list doesn't jump when it arrives.
  const picData = new Map(), picWant = new Set();       // file id -> blob:/data: URL ('' when it couldn't be had)
  const PIC_OK = /^data:image\/(gif|png|jpeg|webp);base64,/;
  const PIC_MIME = /^image\/(gif|png|jpeg|webp)$/;
  // (maxW × maxH: in the channel 360 × 260; over the video, smaller)
  function pic(x, f, maxW = 360, maxH = 260) {
    const s = Math.min(1, maxW / f.w, maxH / f.h), box = h('div.chPic' + (f.mime === 'image/gif' ? '.gif' : ''), { 'data-f': f.id });
    box.style.width = Math.max(40, Math.round(f.w * s)) + 'px'; box.style.height = Math.max(40, Math.round(f.h * s)) + 'px';
    fillPic(box);
    if (picData.has(f.id)) { const d = picData.get(f.id); picData.delete(f.id); picData.set(f.id, d); }       // (used again: newest, last to go)
    else if (!picWant.has(f.id)) {
      picWant.add(f.id);
      call('file', x.id, f.id).then((r) => {
        picWant.delete(f.id);
        let url = '';
        if (r.bytes && PIC_MIME.test(String(r.mime || ''))) url = URL.createObjectURL(new Blob([r.bytes], { type: r.mime }));
        else if (r.data && PIC_OK.test(r.data)) url = r.data;
        picData.set(f.id, url);
        // Kept to about 80, the longest unused going first, but never one on screen: in a channel with more pictures than that,
        // each one going let it be fetched from the hub again on the next drawing, pushing out another, round and round
        for (const k of [...picData.keys()]) {
          if (picData.size <= 80) break;
          if (!document.querySelector(`.chPic[data-f="${CSS.escape(k)}"]`)) {
            const old = picData.get(k);
            if (old && old.startsWith('blob:')) URL.revokeObjectURL(old);
            picData.delete(k);
          }
        }
        for (const el of document.querySelectorAll(`.chPic[data-f="${CSS.escape(f.id)}"]`)) fillPic(el);       // in the channel and over the video alike
      });
    }
    return box;
  }
  function fillPic(box) {
    const d = picData.get(box.dataset.f);
    box.classList.toggle('loading', d === undefined);
    if (d === undefined || box.classList.contains('got') || box.classList.contains('bad')) return;
    if (!d) { box.classList.add('bad'); box.textContent = 'Couldn\'t load it'; return; }
    box.classList.add('got'); box.title = 'Click to see it bigger';
    box.replaceChildren(h('img', { src: d, alt: '' }));
    box.addEventListener('click', () => bigPic(d));
  }
  function bigPic(d) {
    const el = h('div.chLight', { title: 'Click or press Esc to close' }, h('img', { src: d, alt: '' }));
    const close = () => { el.remove(); removeEventListener('keydown', esc, true); };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    el.addEventListener('click', close); addEventListener('keydown', esc, true);
    document.body.append(el);
  }

  // ---- reactions: one chip per emoji under a message; yours are lit, and clicking one adds or takes back yours ----
  function reactRow(x, m) {
    return h('div.chReacts', {}, m.reacts.map((r) => {
      const mine = r.who.includes(info.me.id);
      return h('button.chReact' + (mine ? '.on' : ''), { title: `${r.who.map((id) => (id === info.me.id ? 'You' : nameOf(x, id))).join(', ')} reacted with ${r.e}`, onclick: () => toggleReact(x, m, r.e) }, h('span.e', {}, r.e), h('span.n', {}, r.who.length));
    }), h('button.chReact.add', { title: 'Add a reaction', onclick: (ev) => openPick('emoji', m, ev.currentTarget) }, '+'));
  }
  function toggleReact(x, m, e) {
    const on = !(m.reacts || []).some((r) => r.e === e && r.who.includes(info.me.id));
    if (on) useEmoji(e);
    call('react', x.id, m.id, e, on).then((r) => r.error && toast(r.error));
  }

  // ---- the picker over the message box: emoji (into what you're writing, or as a reaction) or a GIF search ----
  const EMO = (window.DRIFT_EMOJI || []).map(([name, tab, list]) => ({ name, tab, items: list.split(';').map((s) => { const i = s.indexOf(' '); return { e: s.slice(0, i), words: s.slice(i + 1) }; }) }));
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem('emojiRecent') || '[]').filter((e) => typeof e === 'string').slice(0, 24); } catch { /* none yet */ }
  function useEmoji(e) { recent = [e, ...recent.filter((y) => y !== e)].slice(0, 24); try { localStorage.setItem('emojiRecent', JSON.stringify(recent)); } catch { /* fine */ } }
  let pickOpen = null, gifKey = '', gifSeq = 0, gifTimer = 0;       // pickOpen: { kind: 'emoji' | 'gif', react: the message reacted to, or null }
  const pickBox = $('#chPick');
  function openPick(kind, react, from) {
    if (pickOpen && pickOpen.kind === kind && pickOpen.react === react) { closePick(); return; }
    pickOpen = { kind, react: react || null };
    pickBox.hidden = false; pickBox.className = kind;
    // a reaction's picker sits by the message; the others over the message box
    const main = $('#chMain').getBoundingClientRect(), at = from && react ? from.getBoundingClientRect() : null;
    pickBox.style.bottom = at ? Math.max(8, Math.min(main.bottom - at.top + 6, main.height - 380)) + 'px' : '';
    const q = kind === 'emoji' ? drawEmoji() : drawGif();
    if (q) q.focus();
  }
  function closePick() { pickOpen = null; pickBox.hidden = true; pickBox.replaceChildren(); clearTimeout(gifTimer); gifSeq++; }
  document.addEventListener('mousedown', (e) => { if (pickOpen && !e.target.closest('#chPick, #chEmojiBtn, #chGifBtn, .chTools, .chReact.add')) closePick(); });
  $('#chEmojiBtn').addEventListener('click', () => openPick('emoji'));
  $('#chGifBtn').addEventListener('click', () => openPick('gif'));
  const pickKeys = (q, first) => q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closePick(); input.focus(); }
    else if (e.key === 'Enter') { const b = first(); if (b) { e.preventDefault(); b.click(); } }
  });
  let emoBaseCache = null;
  function getEmoBase() {
    if (!emoBaseCache) {
      emoBaseCache = document.createElement('div');
      for (const g of EMO) {
        const row = h('div.emoRow');
        for (const it of g.items) row.append(h('button.emo', { title: it.words, 'data-e': it.e }, it.e));
        emoBaseCache.append(h('h4', { 'data-g': g.name }, g.name), row);
      }
    }
    return emoBaseCache;
  }
  function drawEmoji() {
    const q = h('input.pickQ', { type: 'search', placeholder: pickOpen.react ? 'React with…' : 'Find an emoji', spellcheck: 'false', autocomplete: 'off' });
    const grid = h('div.emoGrid'), cell = (it) => h('button.emo', { title: it.words, 'data-e': it.e }, it.e);
    grid.addEventListener('click', (e) => { const b = e.target.closest('button.emo'); if (b) pickEmoji(b.dataset.e || b.textContent); });
    const fill = () => {
      const t = q.value.trim().toLowerCase();
      grid.replaceChildren(); grid.scrollTop = 0;
      if (t) {
        const hits = EMO.flatMap((g) => g.items).filter((it) => it.words.split(' ').some((w) => w.startsWith(t)) || (t.length > 2 && it.words.includes(t)));
        grid.append(hits.length ? h('div.emoRow', {}, hits.slice(0, 200).map(cell)) : h('p.note', {}, 'No emoji found.'));
        return;
      }
      if (recent.length) grid.append(h('h4', {}, 'Recently used'), h('div.emoRow', {}, recent.map((e) => cell({ e, words: e }))));
      grid.append(getEmoBase());
    };
    const tabs = h('div.emoTabs', {}, EMO.map((g) => h('button', { title: g.name, onclick: () => { if (q.value) { q.value = ''; fill(); } const hd = grid.querySelector(`h4[data-g="${g.name}"]`); if (hd) grid.scrollTop = hd.offsetTop; } }, g.tab)));
    q.addEventListener('input', fill);
    pickKeys(q, () => grid.querySelector('.emo'));
    fill();
    pickBox.replaceChildren(q, tabs, grid);
    return q;
  }
  function pickEmoji(e) {
    const m = pickOpen && pickOpen.react;
    closePick();
    if (m) { const x = hubNow(); if (x && !(m.reacts || []).some((r) => r.e === e && r.who.includes(info.me.id))) toggleReact(x, m, e); return; }
    useEmoji(e);
    if (input.disabled) return;
    const a = input.selectionStart ?? input.value.length, b = input.selectionEnd ?? a;
    input.setRangeText(e, a, b, 'end'); input.focus();
  }
  const GIF_OK = /^https:\/\/[a-z0-9]+\.giphy\.com\//;
  function drawGif() {
    if (!gifKey) {
      const k = h('input.pickQ', { type: 'password', placeholder: 'Paste a GIPHY API key', spellcheck: 'false', autocomplete: 'off' });
      k.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closePick(); input.focus(); } else if (e.key === 'Enter' && k.value.trim()) { e.preventDefault(); api.patch({ gif: { key: k.value.trim() } }); } });
      pickBox.replaceChildren(h('div.gifNone', {}, h('b', {}, 'GIF search uses GIPHY, with a key of your own'),
        h('p', {}, 'It\'s free: sign in at developers.giphy.com, press Create an API key, choose API, and paste the key here (or in Options).'),
        h('p', {}, 'Only your PC talks to GIPHY. The GIF you pick is sent through the room like a picture, so friends\' PCs never reach GIPHY.'), k,
        h('p.note', {}, 'You can always send your own: paste or drop a GIF or picture here, or press +.')));
      return k;
    }
    const q = h('input.pickQ', { type: 'search', placeholder: 'Search GIPHY', spellcheck: 'false', autocomplete: 'off' });
    const grid = h('div.gifGrid');
    const run = async () => {
      const my = ++gifSeq;
      if (!grid.children.length) grid.append(h('p.note', {}, 'Looking…'));
      const r = await call('gifSearch', q.value.trim());
      if (my !== gifSeq) return;
      if (r.error) { grid.replaceChildren(h('p.note', {}, r.error === 'nokey' ? 'Add a GIPHY key in Options.' : r.error)); return; }
      const gifs = (r.gifs || []).filter((g) => GIF_OK.test(g.preview) && GIF_OK.test(g.url));
      grid.replaceChildren(...(gifs.length ? gifs.map((g) => h('button.gif', { title: g.title || 'GIF', onclick: () => sendGif(g) }, h('img', { src: g.preview, alt: g.title || 'GIF', loading: 'lazy' })))
        : [h('p.note', {}, 'No GIFs found.')]));
      grid.scrollTop = 0;
    };
    q.addEventListener('input', () => { clearTimeout(gifTimer); gifTimer = setTimeout(run, 350); });
    pickKeys(q, () => grid.querySelector('.gif'));
    pickBox.replaceChildren(q, grid, h('div.gifFoot', {}, q.value ? '' : 'Trending · ', 'Powered by GIPHY'));
    run();
    return q;
  }
  async function sendGif(g) {
    const m = mode && mode.kind === 'reply' ? mode.msg : null, hub = sel.hub, ch = sel.ch;
    closePick();
    toast('Sending the GIF…');
    const r = await call('gifSend', hub, ch, g.url, g.w, g.h, m ? m.id : undefined);
    if (r.error) toast(r.error); else { $('#toast').classList.remove('on'); if (m && mode && mode.msg === m) setMode(null); }
  }
  $('#gifKey').addEventListener('change', (e) => api.patch({ gif: { key: e.target.value.trim() } }));

  // ---- sending a picture or GIF of your own: + , paste, or drop it on the chat. It waits over the box until Enter ----
  // Photos are drawn again as WebP (at most 2560 px on a side): that drops where they were taken and the rest of what the
  // file carried, and keeps them small. GIFs and animated WebPs are sent as they are, so they still move.
  // Anything else (and a picture still over 4 MB) is offered instead: it stays on this PC and friends download it from here
  // (docs/plans/files.md). Enter reads it once to make its check, then sends the message that offers it.
  let attach = null;       // a picture: { bytes: Uint8Array, w, h, gif }; a file: { file: true, path, name, size, sending }
  function prepFile(f) {
    const x = hubNow();
    if (!f || !x || x.status !== 'connected' || !chanNow()) return;
    const p = api.pathOf ? api.pathOf(f) : '';
    if (!p) { toast('Drift couldn\'t tell where that file is. Drop it from a folder, or press + to pick it.'); return; }
    if (attach) dropAttach();
    attach = { file: true, path: p, name: f.name, size: f.size, sending: false };
    $('#chAttachPic').replaceChildren(h('span.chFileIco', {}, (f.name.match(/\.([A-Za-z0-9]{1,5})$/) || ['', 'file'])[1].toUpperCase()));
    $('#chAttachText').textContent = `${f.name} · ${sizeText(f.size)} · Enter offers it: it stays on this PC and friends download it from you${f.size > RELAY_MAX ? ' (directly, so whoever downloads it sees your IP address)' : ''}`;
    $('#chAttach').classList.add('on');
    input.focus();
  }
  async function prepPicture(f) {
    const x = hubNow(), target = sel, previous = attach;
    if (sending || !f || !x || x.status !== 'connected' || !chanNow()) return;
    if (!/^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type) || f.size > 64 * 1024 * 1024) { prepFile(f); return; }
    let bmp = null;
    try { bmp = await createImageBitmap(f); } catch { toast('That picture couldn\'t be opened.'); return; }
    let bytes = new Uint8Array(await f.arrayBuffer()), w = bmp.width, hh = bmp.height;
    const moving = f.type === 'image/gif' || (f.type === 'image/webp' && bytes.length > 21 && String.fromCharCode(...bytes.subarray(12, 16)) === 'VP8X' && (bytes[20] & 2));
    if (!moving) {
      for (const [side, q] of [[2560, 0.9], [1920, 0.8], [1280, 0.75]]) {
        const s = Math.min(1, side / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas');
        cv.width = w = Math.max(1, Math.round(bmp.width * s)); cv.height = hh = Math.max(1, Math.round(bmp.height * s));
        const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, hh);
        const blob = await new Promise((r) => cv.toBlob(r, 'image/webp', q));
        if (!blob) break;
        bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.length <= 4 * 1024 * 1024) break;
      }
    }
    bmp.close();
    if (target !== sel || sending || attach !== previous || hubNow()?.status !== 'connected') return;
    if (bytes.length > 4 * 1024 * 1024) { prepFile(f); return; }       // (a big GIF: offered from this PC instead of kept on the hub)
    if (attach && attach.previewUrl) URL.revokeObjectURL(attach.previewUrl);
    const kind = moving ? f.type : 'image/webp', previewUrl = URL.createObjectURL(new Blob([bytes], { type: kind }));
    attach = { bytes, w, h: hh, gif: f.type === 'image/gif', previewUrl };
    $('#chAttachPic').replaceChildren(h('img', { src: previewUrl, alt: '' }));
    $('#chAttachText').textContent = `${attach.gif ? 'GIF' : 'Picture'} · ${bytes.length < 1024 * 1024 ? Math.max(1, Math.round(bytes.length / 1024)) + ' KB' : (bytes.length / 1024 / 1024).toFixed(1) + ' MB'} · Enter sends it, with anything you write`;
    $('#chAttach').classList.add('on');
    input.focus();
  }
  function dropAttach() { if (attach && attach.previewUrl) URL.revokeObjectURL(attach.previewUrl); attach = null; $('#chAttach').classList.remove('on'); $('#chAttachPic').replaceChildren(); }
  $('#chAttachX').addEventListener('click', () => { dropAttach(); input.focus(); });
  $('#chFileBtn').addEventListener('click', () => $('#chFile').click());
  $('#chFile').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; prepPicture(f); });
  $('#chInput').addEventListener('paste', (e) => {
    const all = [...(e.clipboardData ? e.clipboardData.files : [])], f = all.find((y) => y.type.startsWith('image/')) || all[0];
    if (f) { e.preventDefault(); prepPicture(f); }
  });
  // (anywhere in the window: a file dropped on it would otherwise open in its place)
  addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); $('#chMain').classList.toggle('dropping', !!e.target.closest && !!e.target.closest('#chMain')); } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('#chMain').classList.remove('dropping'); });
  addEventListener('drop', (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault(); $('#chMain').classList.remove('dropping');
    if (!e.target.closest || !e.target.closest('#chMain')) return;
    const f = e.dataTransfer.files[0];
    if (e.dataTransfer.files.length > 1) toast('One at a time: drop the others after this one is sent.');
    if (f) prepPicture(f);
  });
  function connectionNote(x) {
    if (x.status === 'away') return 'You’re offline. Go online to see messages and join friends.';
    if (x.status === 'gone') return x.note || 'Ask a friend for a new invite.';
    if (x.status === 'offline') return x.note === 'Reconnecting...' ? 'Reconnecting…' : x.note || 'The host may be offline.';
    return x.note || 'Connecting…';
  }
  // What fills the middle while you aren't online in a hub: what a hub is, and the next step to get into one.
  function drawIntro(x) {
    const item = (ico, title, text) => h('div.chIntroItem', {}, icon(ico), h('div', {}, h('b', {}, title), h('span', {}, text)));
    const start = info.canHost && (!x || x.mine);
    const joinFriends = () => { if (compact.matches) roomPane('rooms'); $('#chCode').focus(); };
    return h('div.chIntro', {},
      h('h2', {}, x ? x.name : 'Bring your friends together'),
      h('p.lead', {}, !x ? 'Host a private room on your PC or join a friend with an invite. No accounts needed.'
        : start ? 'Start hosting to let your friends back in. Existing invites still work until they expire.' : connectionNote(x)),
      h('div.roomChoices', {},
        start ? h('button.btn.primary', { onclick: () => $('#chHost').click() }, icon('play'), x ? 'Start hosting' : 'Host a room')
          : x?.status === 'away' ? h('button.btn', { onclick: async () => {
            const r = await call('reconnect', x.id); if (r.error) toast(r.error);
          } }, icon('play'), 'Go online') : null,
        h('button.btn.ghost', { onclick: joinFriends }, icon('users'), 'Join with a code')),
      h('div.chIntroGrid', {},
        item('chat', 'Chat', 'Make channels, reply to friends and send pictures or files.'),
        item('mic', 'Voice', 'Join with your microphone on or mute yourself to listen.'),
        item('film', 'Watch together', 'Play a movie or music in sync from Media.'),
        item('globe', 'Surf together', 'Browse and take turns in one shared browser.'),
        item('screen', 'Share a screen', 'Show friends an app or your whole display.'),
        item('cards', 'Play together', 'Meet at a table or try Sketch & Guess.')),
      h('p.chIntroSafe', {}, icon('lock'), 'Voice is end-to-end encrypted. Chat history stays on the host’s PC.'));
  }
  function drawTyping() {
    const k = keyOf(sel.hub, sel.ch), t = typing.get(k), x = hubNow(), now = Date.now();
    const who = t ? [...t].filter(([, until]) => until > now).map(([id]) => nameOf(x, id)) : [];
    $('#chTyping').textContent = !who.length ? '' : who.length === 1 ? `${who[0]} is typing…` : who.length === 2 ? `${who[0]} and ${who[1]} are typing…` : 'Several people are typing…';
  }
  // ---- who is sharing in this hub: a card each, with Join ----
  function drawLives() {
    if (!hubTabVisible()) { hubDirty = true; return; }
    const box = $('#chLives'), x = hubNow(), lives = (x && x.lives) || [];
    box.replaceChildren();
    // When this PC's own session has a card here, the card's button and watcher list stand in for the ones in the side.
    $('#chat').classList.toggle('carded', lives.some((l) => (l.from === info.me.id && p2p.role === 'host') || (p2p.role === 'guest' && joined === l.code)));
    for (const l of lives) {
      const mine = l.from === info.me.id, watching = !mine && p2p.role === 'guest' && joined === l.code;
      const who = mine ? 'You\'re sharing' : `${nameOf(x, l.from)} is sharing`;
      const sub = l.watching.length ? `Watching: ${l.watching.join(', ')}` : mine ? 'Nobody has joined yet' : 'Nobody is watching yet';
      box.append(h('div.liveCard' + (watching || mine ? '.on' : ''), {},
        h('span.spdot'), h('div', {}, h('b', {}, who, l.title ? h('span', {}, ' · ' + l.title) : null), h('span', {}, sub)),
        mine ? h('button.btn.ghost', { onclick: () => api.cmd({ type: 'share-stop' }) }, 'Stop sharing')
          : watching ? h('button.btn.ghost', { onclick: () => api.cmd({ type: 'share-stop' }) }, 'Leave')
          : h('button.btn', { onclick: () => joinLive(x, l) }, 'Join')));
    }
  }
  async function joinLive(x, l) {
    if (p2p.role === 'host' && !(await ask({ title: `Join ${nameOf(x, l.from)}?`, note: 'What you\'re sharing stops first.', yes: 'Stop sharing and join', danger: false }))) return;
    if (hubTabVisible()) window.appUI.closePanel();
    joined = l.code;
    api.cmd({ type: 'share-join', code: l.code });
  }
  function drawAll(stick) { drawSide(); drawBanner(); drawLook(); drawLives(); drawHead(); drawList(stick); drawTyping(); drawMode(); drawCall(); }

  // ---- voice: the hub's voice room, and how far each connection can be trusted ----
  let profile = '';                 // the member whose profile is open in People
  const safetyCodes = new Map();    // "hub:member" -> their safety number with you
  const vEntry = (x, id) => (x && (x.voice || []).find((v) => v.id === id)) || null;
  const inRoomHere = (x) => !!info.call && !!x && info.call.hub === x.id;
  // A lock for each person you're connected to in the room. Only a connection whose signed SDP checked out and whose
  // certificate matches the signed one counts as end-to-end encrypted; anything else says what went wrong.
  function lockOf(x, id) {
    const c = info.call, live = info.live || { peers: {} }, name = nameOf(x, id);
    if (!c || id === info.me.id || !x || c.hub !== x.id || !(c.want || []).includes(id)) return null;
    if (c.verdict[id] === 'mismatch') return { kind: 'bad', text: `The connection to ${name} didn't use the certificate they signed, so Drift closed it. The room host may be interfering.` };
    if (c.refused[id]) return { kind: 'bad', text: `Couldn't verify ${name}. The room host may be interfering.` };
    if (c.told.includes(id)) return { kind: 'bad', text: `${name} couldn't verify your connection. The room host may be interfering.` };
    if (c.verdict[id] === 'verified' && live.peers[id] === 'connected') return { kind: 'ok', text: `Verified: ${name}'s Drift signed this connection and it uses the certificate they signed. End-to-end encrypted: the room passes the sound on but can't hear it.` };
    if (live.peers[id] === 'failed') return { kind: 'bad', text: `Couldn't connect to ${name}.` };
    return { kind: 'wait', text: `Connecting to ${name}…` };
  }
  function e2eNote(x) {
    const ids = ((info.call && info.call.want) || []).filter((id) => id !== info.me.id);
    if (!ids.length) return { text: (x.voice || []).filter((v) => v.listen).length > 1 ? 'Connections are made when someone talks.' : 'Nobody else is listening yet.' };
    const kinds = ids.map((id) => (lockOf(x, id) || { kind: 'wait' }).kind);
    if (kinds.every((k) => k === 'ok')) return { ok: true, text: '🔒 End-to-end encrypted. The room passes the sound on but can\'t hear it.' };
    if (kinds.some((k) => k === 'ok')) return { text: 'Connections with a 🔒 are end-to-end encrypted. The others aren\'t verified.' };
    return { text: kinds.some((k) => k === 'bad') ? 'No voice connection is verified.' : 'Checking each connection…' };
  }
  const activeHubId = () => (voiceSet.pin && info.hubs.some((y) => y.id === voiceSet.pin) ? voiceSet.pin : info.voiceHub || sel.hub);
  // One snapshot drives the banner, activity cards and people list.
  function drawRoom(x) {
    const byName = (a, b) => a.name.localeCompare(b.name);
    const online = presence(x).sort(byName);
    const offline = x.members.filter(m => !m.online).sort(byName);
    const faces = online.slice(0, 5).map(p => h('span.faceWrap', { title: p.name, 'data-speak': p.id }, face(x, p.id, '.small')));
    $('#roomFaces').replaceChildren(...faces, h('span', {}, online.length + ' online'));
    drawVoice($('#roomVoice'), x);
    const box = $('#roomPeople');
    box.replaceChildren(h('h3.sub', {}, 'People · ' + x.members.length));
    if (offline.length) box.append(h('h4.roomGroup', {}, 'Online · ' + online.length));
    for (const p of online) drawPerson(p, p.member);
    if (offline.length) box.append(h('h4.roomGroup', {}, 'Offline · ' + offline.length));
    for (const m of offline) drawPerson({ id: m.id, name: m.name, host: m.host, verified: m.verified }, m);

    function drawPerson(p, m) {
      const activity = p.share ? (p.share.kind === 'bc' ? 'Sharing screen' : 'Sharing media')
        : p.sees ? (p.sees.kind === 'tab' ? SCREEN_NAMES[p.sees.at] : 'Watching together') : '';
      const detail = [activity, p.voice && (p.muted ? 'Muted' : 'In voice'), p.noMic && 'No mic'].filter(Boolean).join(' · ');
      const name = h('b.nm', {}, p.name + (p.isMe ? ' (you)' : ''));
      const menu = () => personMenu(x, p.id);
      const button = h('button.roomPerson', { title: m.online ? presenceText(x, p) : p.name + ' · Offline', 'aria-haspopup': 'menu', onclick: () => {
        const r = button.getBoundingClientRect();
        window.driftMenu.open(r.left, r.bottom, menu(), button);
      } }, h('span.faceWrap', { 'data-speak': m.online ? p.id : undefined }, face(x, p.id, '', m),
        h('span.dot.' + (m.online ? 'connected' : 'offline'), { 'aria-hidden': 'true' })),
      h('span.roomBio', {}, name, p.status && h('span.roomStatus', {}, p.status), detail && h(p.noMic ? 'span.nomic' : 'span.roomAct', {}, detail)),
      p.verified && h('span.ver', { title: 'Verified' }, '✓'), p.host && h('em.roomHost', {}, 'Host'), h('span.roomMore', { 'aria-hidden': 'true' }, '⋯'));
      const vbits = p.voice ? voiceBits(x, m).filter(Boolean) : [];
      const row = h('div.chWho' + (m.online ? '.on' : '.offline') + (p.accent ? '.hasFlair' : ''), { style: p.accent ? `--pc: ${p.accent}` : undefined },
        button, vbits.length ? h('div.roomVoiceRow', {}, ...vbits) : null);
      row.driftMenu = menu;
      box.append(row);
      if (profile === p.id && !p.isMe) box.append(drawProfile(x, m),
        h('button.mini', { onclick: () => { profile = ''; drawSide(); } }, 'Close profile'));
    }

    speaking();

    const active = activeHubId() === x.id, ui = window.appUI;
    const cards = $('#roomActivity');
    cards.replaceChildren();
    const card = (ico, title, sub, label, action) => {
      const el = h('div.liveCard', {}, icon(ico), h('div', {}, h('b', { title }, title), h('span', {}, sub)),
        action && h('button.btn.ghost', { onclick: action }, label));
      cards.append(el);
      return el;
    };
    for (const b of x.bcs || []) {
      const mine = b.from === info.me.id;
      const el = card('screen', b.title || 'Screen share', nameOf(x, b.from) + ' · ' + b.viewers.length + ' watching',
        mine ? 'Manage' : 'Watch', mine ? () => ui.setTab('broadcast') : () => jumpTo(x, { share: { kind: 'bc', b } }));
      const img = h('img', { alt: '', hidden: true, 'data-bc': b.id });
      el.prepend(img);
      refreshStill(img);
    }
    if (x.surf?.on) card('globe', x.surf.title || 'Surf together', ['Surf', ...x.surf.watchers.map(id => nameOf(x, id))].join(' · '),
      'Open', active && (() => ui.setTab('surf')));
    // Presence tells us who is at each game, not seat availability.
    for (const game of AT_TABLE) {
      const names = x.members.filter(m => m.online && m.at === game).map(m => m.name);
      if (names.length) card(TAB_ICONS[game], SCREEN_NAMES[game].replace(/^the /, ''), names.join(', '), 'Play', active && (() => openTable(game)));
    }
    const shortcut = (ico, name, tab) => h('button.btn.ghost', { onclick: () => ui.setTab(tab) }, icon(ico), name);
    $('#roomStart').replaceChildren(...(active ? [h('h3.sub', {}, 'Start something'),
      shortcut('film', 'Watch or listen', 'media'), shortcut('globe', 'Surf together', 'surf'),
      x.room?.in && shortcut('screen', 'Share screen', 'broadcast')].filter(Boolean) : []));
  }

  // Stills arrive independently of the roster, sometimes after the first card is drawn.
  async function refreshStill(img) {
    const src = await call('bcStill', img.dataset.bc);
    if (!img.isConnected || typeof src !== 'string' || !src.startsWith('data:image/')) return;
    if (img.getAttribute('src') !== src) img.src = src;
    img.hidden = false;
  }
  setInterval(() => {
    if (hubTabVisible() && !(window.driftFrame && window.driftFrame.covered()) && $('#roomNow').offsetWidth) {
      for (const img of document.querySelectorAll('#roomActivity img[data-bc]')) refreshStill(img);
    }
  }, 5000);

  function drawVoice(box, x) {
    $('#roomCall').replaceChildren();
    box.replaceChildren();
    const list = x.voice || [], listening = list.filter((v) => v.listen).length, talking = list.filter((v) => v.talk && v.mic).length;
    const here = activeHubId() === x.id, pinnedHere = voiceSet.pin === x.id, live = inRoomHere(x);
    box.append(h('h3.sub', {}, 'Voice' + (list.length ? ` · ${listening} listening${talking ? ` · ${talking} unmuted` : ''}` : '')));
    if (!here) {
      const other = info.hubs.find((y) => y.id === activeHubId());
      box.append(h('p.note.vcNote', {}, `You're in ${other ? other.name : 'another room'}'s voice chat${voiceSet.pin ? ' (kept there)' : ''}. Only one at a time.`),
        h('button.btn', { onclick: () => api.patch({ voice: { pin: x.id } }) }, 'Move voice here'));
      return;
    }
    const names = list.filter(v => v.listen).map(v => nameOf(x, v.id));
    if (names.length) box.append(h('b', {}, names.join(', ')));
    if (x.room && x.room.note) box.append(h('p.warn', {}, x.room.note));
    if (info.voiceNote) box.append(h('p.warn', {}, info.voiceNote));
    if (voiceSet.deaf) box.append(h('p.note.vcNote', {}, 'Voice is off. Joining opens your microphone.'));
    else if (live) {
      if (voiceSet.talk && info.live?.mic === 'none') box.append(h('p.warn', {}, 'Mic unavailable. Check microphone access in Windows Settings, then test your mic in Options.'));
      const n = e2eNote(x);
      box.append(h('p.vcNote' + (n.ok ? '.ok' : ''), {}, n.text));
      for (const id of info.call.want || []) { const l = lockOf(x, id); if (l && l.kind === 'bad') box.append(h('p.warn', {}, l.text)); }       // said in words, not only as a ⚠ in People
    }
    const controls = $('#roomCall');
    controls.append(joinButton('btn', x));
    if (!voiceSet.deaf) controls.append(talkButton('btn'));
    if (pinnedHere) controls.append(h('span.vcPin', { title: 'Voice stays in this room when you open another. Change it in the ⋯ menu.' }, 'Kept here'));
  }
  // Join voice / Disconnect: in or out of the hub's voice room. Out of it you're still online in the hub and its chat.
  function joinButton(cls, x) {
    const out = !!voiceSet.deaf;
    return h(`button.${cls}.vcJoin${out ? '.join' : '.hang'}`, { title: out ? `Join voice in ${x.name || 'the room'} and open your microphone` : 'Leave voice and close your microphone. Chat stays open.',
      onclick: () => api.patch({ voice: { deaf: !out } }) }, icon(out ? 'join' : 'hangup'), out ? 'Join voice' : 'Leave voice');
  }
  // Mute / Unmute: your microphone, while you're in voice.
  function talkButton(cls) {
    const on = !!voiceSet.talk, failed = on && info.live?.mic === 'none';
    const title = failed ? 'Mic unavailable. Mute, then unmute to try again.' : on ? 'Mute your microphone'
      : `Your mic is muted. Unmute${voiceSet.ptt ? `, then hold ${KEY_NAMES[voiceSet.pttKey] || 'the key'} to talk` : ' to talk'}.`;
    return h(`button.${cls}.vcMute${on && !failed ? '.open' : '.muted'}`, { title, onclick: () => api.patch({ voice: { talk: !on } }) },
      icon(on && !failed ? 'mic' : 'micOff'), on ? 'Mute' : 'Unmute');
  }
  // What a person's row in People says about voice: talking, not listening, a lock and a volume.
  function voiceBits(x, p) {
    const v = vEntry(x, p.id), isMe = p.id === info.me.id;
    if (!p.online) return [];
    if (!v || !v.listen) return [];
    const lock = inRoomHere(x) && !isMe ? lockOf(x, p.id) : null, vol = (voiceSet.volumes || {})[p.id];
    return [
      v.talk ? h('span.vcMic' + (v.mic ? '' : '.none'), { title: v.mic ? 'Their microphone is open' : 'Their microphone is unavailable' }, '🎙') : null,
      lock ? h('span.lock.' + lock.kind, { title: lock.text }, lock.kind === 'ok' ? '🔒' : lock.kind === 'bad' ? '⚠' : '…') : null,
      lock && lock.kind !== 'bad' ? h('input.vcVol', { type: 'range', min: '0', max: '100', value: String(Math.round((vol ?? 1) * 100)), title: `${p.name}'s volume, for you only`,
        oninput: (e) => api.patch({ voice: { volumes: { [p.id]: +e.target.value / 100 } } }) }) : null,
    ];
  }
  function drawProfile(x, p) {
    const k = `${x.id}:${p.id}`, code = safetyCodes.get(k);
    if (!safetyCodes.has(k)) {
      safetyCodes.set(k, '');
      call('safety', x.id, p.id).then((r) => { safetyCodes.set(k, r.code || r.error || ''); if (profile === p.id) drawSide(); });
    }
    return h('div.chProfile', {},
      'Safety number with you', h('b.safety', {}, code || '…'),
      h('p.note', {}, `Compare it with ${p.name} in person or on the phone. If yours match, nobody (not even the room) can pretend to be either of you in voice.`),
      h('button.mini', { onclick: () => call('verify', x.id, p.id, !p.verified).then((r) => r.error && toast(r.error)) }, p.verified ? 'Not verified any more' : 'They match: mark as verified'));
  }
  // ---- who's online in a hub, for the hub bar: in voice or not, what they share, and what they're looking at ----
  // share: their broadcast, or their watch-together. sees: someone's broadcast or watch-together they're watching, else the
  // screen their Drift shows (hub.js 'where': Scenes, Media, Surf, which in a hub is its shared browser, or Share).
  const SCREEN_NAMES = { scenes: 'Scenes', media: 'Media', surf: 'Surf', broadcast: 'Share', blackjack: 'the Blackjack table', roulette: 'the Roulette table', poker: 'the Hold\'em table', sketch: 'Sketch & Guess', pachinko: 'the Pachinko machine', crane: 'the crane machine', pusher: 'the coin pusher', stacker: 'Stacker', scratch: 'Scratch Cards', derby: 'Cat Derby', mines: 'Mines', pulse: 'Pulse', slots: 'Scene Slots' };
  const AT_TABLE = new Set(['blackjack', 'roulette', 'poker', 'sketch', 'pachinko', 'crane', 'pusher', 'stacker', 'scratch', 'derby', 'mines', 'pulse']);       // the Games room's tables ("At", and a click sits you down there)
  function presence(x) {
    const bcs = x.bcs || [], lives = x.lives || [];
    return x.members.filter((m) => m.online).map((m) => {
      const id = m.id, isMe = id === info.me.id, who = isMe ? 'You' : nameOf(x, id), v = vEntry(x, id);
      const voice = v && v.listen ? v : null, myBc = bcs.find((b) => b.from === id), myLv = lives.find((l) => l.from === id);
      const share = myBc ? { kind: 'bc', b: myBc } : myLv ? { kind: 'live', l: myLv } : null;
      const inBc = bcs.find((b) => b.from !== id && b.viewers.includes(id)), inLv = lives.find((l) => l.from !== id && l.watching.includes(m.name));
      const sees = inBc ? { kind: 'bc', b: inBc } : inLv ? { kind: 'live', l: inLv } : SCREEN_NAMES[m.at] ? { kind: 'tab', at: m.at } : null;
      const fl = isMe ? info.me : m.flair || {};
      return { id, member: m, isMe, who, name: isMe ? (info.me.name || m.name) : m.name, host: !!m.host, noMic: m.mic === false, verified: !!m.verified,
        card: fl.card, balances: fl.balances, accent: /^#[0-9a-f]{6}$/i.test(fl.accent || '') ? fl.accent : '', status: String(fl.status || '').slice(0, 60),
        voice, muted: !!voice && !(voice.talk && voice.mic), lock: voice && !isMe ? lockOf(x, id) : null, share, sees };
    });
  }
  function presenceText(x, p) {
    const bits = [p.who + (p.voice ? (p.muted ? ' · in voice, muted' : ' · in voice') : '')];
    if (p.share) bits.push(p.share.kind === 'bc' ? `Live: ${p.share.b.title || 'a broadcast'}` : `Sharing to watch together${p.share.l.title ? ': ' + p.share.l.title : ''}`);
    if (p.sees && !p.share) bits.push(p.sees.kind === 'bc' ? `Watching ${p.sees.b.from === info.me.id ? 'your' : nameOf(x, p.sees.b.from) + '\'s'} broadcast` : p.sees.kind === 'live' ? `Watching with ${nameOf(x, p.sees.l.from)}` : `${AT_TABLE.has(p.sees.at) ? 'At' : 'On'} ${SCREEN_NAMES[p.sees.at]}`);
    if (p.lock) bits.push(p.lock.text);
    if (!p.isMe && (p.share || p.sees)) bits.push('Click to go there');
    return bits.join('\n');
  }
  // One face in the hub bar: a headset badge while they're in voice (a red slashed mic, and a red ring, while they're muted),
  // and an outer ring, with a screen badge, while they're sharing. Pointing at it opens their card (cbCard), a click keeps the
  // card open (with a button to go to what they share or see), and a right-click opens their menu (personMenu). No title: the card says it all.
  function personFace(x, p) {
    const tag = p.share ? (p.share.kind === 'bc' ? '.bc' : '.lv') : '';
    const el = h('button.cbFace' + (p.voice ? '.inCall' : '.away') + (p.muted ? '.muted' : '') + (p.share ? '.sharing' + tag : '') + (p.isMe ? '.me' : '') + (pinned === p.id ? '.pinned' : ''),
      { 'data-speak': p.id, 'data-member': p.id, 'aria-label': presenceText(x, p).replace(/\n/g, '. '), 'aria-expanded': pinned === p.id ? 'true' : 'false', style: p.accent ? `--pc: ${p.accent}` : undefined, onclick: () => pinCard(p.id) },
      face(x, p.id, '.small'),
      p.lock && p.lock.kind === 'bad' ? h('i', {}, '!') : null,
      p.share ? h('b.cbShare', {}, icon(p.share.kind === 'bc' ? 'screen' : 'film')) : null,
      p.voice ? h('b.cbCall', {}, icon('join')) : null,
      p.muted ? h('b.cbMuted', {}, icon('micOff')) : p.sees && SEES_ICON(p.sees) ? h('b.cbWhere', {}, icon(SEES_ICON(p.sees))) : null);
    el.driftMenu = () => personMenu(x, p.id);
    return el;
  }

  // ---- Player cards appear beside the room bar on hover or click. ----
  const hueOf = (id) => [...String(id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7);       // (face()'s colour for an initial)
  const seesText = (x, p) => (p.sees.kind === 'bc' ? `Watching ${p.sees.b.from === info.me.id ? 'your' : nameOf(x, p.sees.b.from) + '\'s'} broadcast`
    : p.sees.kind === 'live' ? `Watching with ${p.sees.l.from === info.me.id ? 'you' : nameOf(x, p.sees.l.from)}` : `${AT_TABLE.has(p.sees.at) ? 'At' : 'On'} ${SCREEN_NAMES[p.sees.at]}`);
  const goText = (x, p) => {       // what a click on them does, in words (null: nothing)
    if (p.isMe) return null;
    const t = p.share || p.sees;
    if (!t) return null;
    if (t.kind === 'bc') return t.b.from === info.me.id ? null : `Watch ${t.b.from === p.id ? 'their' : nameOf(x, t.b.from) + '\'s'} broadcast`;
    if (t.kind === 'live') return t.l.from === info.me.id ? null : `Watch together with ${t.l.from === p.id ? 'them' : nameOf(x, t.l.from)}`;
    if (AT_TABLE.has(t.at)) return `Sit with them at ${SCREEN_NAMES[t.at]}`;
    if (t.at === 'slots') return 'Open Scene Slots';
    return `Go to ${SCREEN_NAMES[t.at]}${t.at === 'surf' ? ' (the room\'s browser)' : ''}`;
  };
  const goIcon = (p) => { const t = p.share || p.sees; return (t && SEES_ICON(t)) || 'play'; };       // (the icon on a pinned card's action button)
  const headKey = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pinCard('head'); } };       // (the badge is a span acting as a button)
  let cardFor = '';       // the member whose card is up
  // pinned: a card a click keeps open ('head': the hub's own, or a member id) until clicked again, Escape, or a click elsewhere.
  // While one is pinned, pointing at other faces doesn't swap it; a pinned person's card takes the pointer, with buttons.
  let pinned = '';
  function pinCard(id) {
    pinned = pinned === id ? '' : id;
    cardFor = id === 'head' ? '' : id;
    $('#callBar').classList.toggle('flyPin', pinned === 'head');
    for (const f of document.querySelectorAll('#callBar .cbFace')) { const on = f.dataset.member === pinned; f.classList.toggle('pinned', on); f.setAttribute('aria-expanded', on ? 'true' : 'false'); }
    const head = document.querySelector('#callBar .cbHead'); if (head) head.setAttribute('aria-expanded', pinned === 'head' ? 'true' : 'false');
    drawCard(); placeBubbles();
  }
  const unpin = () => { if (!pinned) return; pinCard(pinned); cardFor = ''; drawCard(); placeBubbles(); };       // (closed, not left up as if pointed at)
  addEventListener('pointerdown', (e) => { if (pinned && !e.target.closest('#callBar .cbFace, #callBar .cbHead, #cbCard, #driftMenu, #driftMenuCover')) unpin(); }, true);
  addEventListener('keydown', (e) => { if (pinned && e.key === 'Escape' && !(window.driftMenu && driftMenu.isOpen())) unpin(); });
  function cardEl() {
    let el = document.getElementById('cbCard');
    if (!el) { el = h('div', { id: 'cbCard', role: 'tooltip' }); document.body.append(el); }
    return el;
  }
  const scenes = ['cosmos', 'metro', 'koi', 'alpine', 'sunset', 'aurora', 'silk', 'plain'];
  const cardChoices = {
    finish: ['prism', 'stardust', 'etched', 'matte'],
    frame: ['chrome', 'gold', 'onyx', 'tint'],
    crest: ['nova', 'crown', 'bolt', 'moon', 'heart', 'flame'],
  };
  const crestPaths = {
    nova: 'M12 0 14 8 21 3 16 10 24 12 16 14 21 21 14 16 12 24 10 16 3 21 8 14 0 12 8 10 3 3 10 8Z',
    crown: 'M2 5 8 10 12 3 16 10 22 5 19 17H5ZM5 19H19V21H5Z',
    bolt: 'M14 0 3 14H10L8 24 21 9H14L17 0Z',
    moon: 'M20 17A10 10 0 1 1 9 2A10 10 0 0 0 20 17M17 2 18 6 22 7 18 8 17 12 16 8 12 7 16 6Z',
    heart: 'M12 22 3 13C-4 5 6 -2 12 6 18 -2 28 5 21 13Z',
    flame: 'M11 0Q23 9 20 17Q18 23 12 23C15 20 15 17 11 13Q12 17 8 19L10 23Q0 19 5 8L7 12Q12 8 11 0Z',
  };
  function crestIcon(key) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', crestPaths[key]);
    svg.append(path);
    return svg;
  }
  const titleCase = s => s[0].toUpperCase() + s.slice(1);
  function decorateCard(el) {
    const strip = el.querySelector('.ccStrip');
    strip.append(h('span.ccFoil'), h('span.ccEdition', {}, h('span.ccTitle')), h('span.ccSerial'));
    trackShine(el);
  }
  function trackShine(el) {
    el.addEventListener('pointermove', e => {
      if (el.dataset.finish === 'matte' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const box = el.getBoundingClientRect();
      el.style.setProperty('--shine-x', ((e.clientX - box.left) / box.width * 100).toFixed(1) + '%');
      el.style.setProperty('--shine-y', ((e.clientY - box.top) / box.height * 100).toFixed(1) + '%');
    });
    const reset = () => {
      el.style.removeProperty('--shine-x');
      el.style.removeProperty('--shine-y');
    };
    el.addEventListener('pointerleave', reset);
    el.addEventListener('pointercancel', reset);
  }
  trackShine($('#lkPreview'));
  trackShine($('#chBanner'));
  function styleCard(el, member, card = {}) {
    if (!el.querySelector('.ccFoil')) decorateCard(el);
    el.dataset.scene = scenes.includes(card?.scene) ? card.scene : 'cosmos';
    for (const [key, choices] of Object.entries(cardChoices)) {
      const value = choices.includes(card?.[key]) ? card[key] : choices[0];
      if (el.dataset[key] === value) continue;
      el.dataset[key] = value;
      if (key === 'crest' && el.id === 'meHero') el.querySelector('.ccCrest').replaceChildren(crestIcon(value));
    }
    el.querySelector('.ccTitle').textContent = String(card?.title || '').trim().slice(0, 18) || el.dataset.scene;
    const serial = [...String(member.id)].reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619), 2166136261);
    el.querySelector('.ccSerial').textContent = '#' + (serial >>> 0).toString(16).slice(-5).padStart(5, '0').toUpperCase();
    el.classList.toggle('moving', card?.motion === true);
    const colour = /^#[0-9a-f]{6}$/i.test(card?.tint) ? card.tint : member.accent;
    el.style.setProperty('--pc', colour || `hsl(${hueOf(member.id)} 55% 52%)`);
  }
  const achievementTitle = window.driftTitle;
  function cardBalances(balances) {
    const { tokens, chips } = balances || {};
    if (!Number.isSafeInteger(tokens) || tokens < 0 || tokens > 999 || !Number.isSafeInteger(chips) || chips < 0) return null;
    const balance = (glyph, count, unit) => {
      const value = count.toLocaleString(), title = value + ' ' + unit + (count === 1 ? '' : 's');
      return h('span.ccBalance', { title, role: 'img', 'aria-label': title }, icon(glyph), h('strong', {}, value));
    };
    return h('div.ccBalances', {}, balance('sceneToken', tokens, 'scene token'), balance('casinoChip', chips, 'chip'));
  }
  function drawCard() {
    const el = cardEl(), x = info.hubs.find((y) => y.id === activeHubId() && y.status === 'connected');
    const p = cardFor && x && presence(x).find((q) => q.id === cardFor), anchor = p && document.querySelector(`#callBar .cbFace[data-member="${CSS.escape(cardFor)}"]`);
    if (!p || !anchor) { el.classList.remove('on', 'pinned'); if (pinned && pinned !== 'head') pinned = ''; cardFor = ''; return; }
    const isPinned = pinned === p.id;
    el.classList.toggle('pinned', isPinned);
    el.setAttribute('role', isPinned ? 'dialog' : 'tooltip');
    if (!el.firstChild) el.append(h('div.ccStrip', {}, h('i')), h('div.ccBody'));
    styleCard(el, p, p.card);
    const row = (ic, text, cls = '') => h('div.ccRow' + cls, {}, icon(ic), h('span', {}, text));
    const go = goText(x, p);
    el.lastChild.replaceChildren(
      h('div.ccTop', {}, h('span.ccPortrait', {}, face(x, p.id, '.ccFace'), h('span.ccCrest', {}, crestIcon(el.dataset.crest))),
        h('div.ccWho', {}, h('b', {}, p.name || p.who), achievementTitle(p.card?.badge),
          h('span.ccTags', {}, p.isMe ? h('em', {}, 'you') : null, p.host ? h('em', {}, 'host') : null, p.verified ? h('em.ok', {}, '✓ verified') : null),
          p.status ? h('p.ccStatus', {}, p.status) : null,
          cardBalances(p.balances))),
      h('div.ccRows', {},
        p.voice ? row(p.muted ? 'micOff' : 'join', p.muted ? 'In voice, muted' : 'In voice', p.muted ? '.red' : '.green') : row('join', 'Not in voice', '.dim'),
        p.share ? row(p.share.kind === 'bc' ? 'screen' : 'film', p.share.kind === 'bc' ? `Live: ${p.share.b.title || 'a broadcast'}` : `Sharing to watch together${p.share.l.title ? ': ' + p.share.l.title : ''}`, p.share.kind === 'bc' ? '.live' : '.green') : null,
        p.sees && !p.share ? row(SEES_ICON(p.sees) || 'globe', seesText(x, p)) : null,
        p.noMic ? row('micOff', 'No microphone: they type instead', '.dim') : null,
        p.lock && p.lock.kind !== 'wait' ? row('lock', p.lock.kind === 'ok' ? 'Voice end-to-end encrypted' : p.lock.text, p.lock.kind === 'ok' ? '.green' : '.red') : null),
      isPinned
        ? h('div.ccFoot.ccActs', {},       // kept open: what a click used to do, as a button, and the right-click menu as More
          p.isMe ? h('button.ccBtn.go', { onclick: () => { unpin(); editPlayerCard(x); } }, 'Edit card') : null,
          go ? h('button.ccBtn.go', { onclick: () => { unpin(); jumpTo(x, p); } }, icon(goIcon(p)), go) : null,
          !p.isMe && x.channels.length ? h('button.ccBtn', { title: 'Mention in room chat', 'aria-label': 'Mention in room chat', onclick: () => mention(x, p.name || p.who) }, icon('chat')) : null,
          h('button.ccBtn', { onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); driftMenu.open(r.left, r.bottom + 6, personMenu(x, p.id)); } }, 'More…'))
        : h('div.ccFoot', {}, h('span', {}, h('b', {}, 'Click'), ' to keep this open'), h('span', {}, h('b', {}, 'Right-click'), ' for more')));
    const r = anchor.getBoundingClientRect(), bar = $('#callBar').getBoundingClientRect();
    el.style.left = Math.round(bar.right + 10) + 'px';
    el.style.top = Math.round(Math.max(8, Math.min(innerHeight - el.offsetHeight - 8, r.top + r.height / 2 - 34))) + 'px';
    el.classList.add('on');
  }
  // (the faces are drawn again whenever anything changes, so the card follows the pointer rather than any one element)
  $('#callBar').addEventListener('pointerover', (e) => {
    if (pinned) return;
    const f = e.target.closest('.cbFace');
    const id = f ? f.dataset.member : '';
    if (id === cardFor) return;
    cardFor = id; drawCard(); placeBubbles();
  });
  $('#callBar').addEventListener('pointerleave', () => { if (cardFor && !pinned) { cardFor = ''; drawCard(); placeBubbles(); } });
  // the keyboard too: tabbing to a face opens their card, tabbing away closes it
  // (only keyboard focus: a click focuses the face too, and mustn't close the card the pointer opened)
  let cardByKey = false;
  $('#callBar').addEventListener('focusin', (e) => {
    if (pinned || !e.target.matches(':focus-visible')) return;
    const f = e.target.closest('.cbFace'), id = f ? f.dataset.member : '';
    cardByKey = !!id;
    if (id !== cardFor) { cardFor = id; drawCard(); placeBubbles(); }
  });
  $('#callBar').addEventListener('focusout', (e) => {
    if (pinned || !cardByKey || (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('#callBar .cbFace'))) return;
    cardByKey = false;
    if (cardFor) { cardFor = ''; drawCard(); placeBubbles(); }
  });

  // ---- speech bubbles: when someone starts sharing or sits down at a game, a bubble says so beside their face for a few seconds.
  // A click on it goes there, as a click on their face does. They live outside the bar, so they show while it's faded. ----
  const BUBBLE_MS = 7000;
  const bubbles = new Map();       // member id -> { text, kind, until, el }
  let seen = null, seenHub = '';   // last drawCall's member id -> what they were doing, to spot what's new
  function bubbleLayer() {
    let el = document.getElementById('cbBubbles');
    if (!el) { el = h('div', { id: 'cbBubbles' }); document.body.append(el); }
    return el;
  }
  const doingKey = (p) => (p.share ? (p.share.kind === 'bc' ? 'bc:' + p.share.b.id : 'lv:' + p.share.l.code) : '') + '|' + (p.sees && p.sees.kind === 'tab' && (AT_TABLE.has(p.sees.at) || p.sees.at === 'slots') ? p.sees.at : '');
  function spotNews(x, people) {
    const now = new Map(people.map((p) => [p.id, doingKey(p)]));
    if (seenHub !== x.id || !seen) { seen = now; seenHub = x.id; return; }       // (a hub just opened: what's going on already isn't news)
    for (const p of people) {
      if (p.isMe) continue;
      const [share, game] = now.get(p.id).split('|'), [wasShare, wasGame] = (seen.get(p.id) || '|').split('|');
      let text = '', kind = '';
      if (share && share !== wasShare) {
        kind = p.share.kind;
        text = p.share.kind === 'bc' ? `went live${p.share.b.title ? ': ' + p.share.b.title : ''}` : `is sharing${p.share.l.title ? ' ' + p.share.l.title : ' something'} to watch together`;
      } else if (game && game !== wasGame) {
        kind = 'game';
        text = game === 'slots' ? 'is spinning Scene Slots' : game === 'sketch' ? 'started Sketch & Guess' : `sat down at ${SCREEN_NAMES[game]}`;
      }
      if (text) bubble(x, p, text, kind);
    }
    seen = now;
  }
  function bubble(x, p, text, kind) {
    const old = bubbles.get(p.id);
    if (old) old.el.remove();
    const go = goText(x, p);
    const el = h('button.cbBubble.' + kind, { style: p.accent ? `--pc: ${p.accent}` : undefined, title: go || '', onclick: () => { dropBubble(p.id); jumpTo(x, p); } },
      h('b', {}, p.name || p.who), ' ' + text, go ? h('span.cbBubGo', {}, kind === 'game' ? 'Join' : 'Watch') : null);
    el.driftMenu = () => personMenu(x, p.id);
    const b = { el, until: Date.now() + BUBBLE_MS };
    el.addEventListener('pointerenter', () => { b.hold = true; });
    el.addEventListener('pointerleave', () => { b.hold = false; b.until = Math.max(b.until, Date.now() + 2000); });
    bubbles.set(p.id, b);
    bubbleLayer().append(el);
    placeBubbles();
    tickBubbles();
  }
  function dropBubble(id) {
    const b = bubbles.get(id);
    if (!b) return;
    bubbles.delete(id);
    b.el.classList.add('out');
    setTimeout(() => b.el.remove(), 160);
  }
  let bubbleTimer = 0;
  function tickBubbles() {
    clearTimeout(bubbleTimer);
    if (!bubbles.size) return;
    const t = Date.now();
    for (const [id, b] of bubbles) if (!b.hold && t >= b.until) dropBubble(id);
    if (bubbles.size) bubbleTimer = setTimeout(tickBubbles, 500);
  }
  // beside their face; someone not shown (a big hub's "+N") gets theirs beside the "+N". Hidden while their card is up.
  function placeBubbles() {
    const bar = $('#callBar');
    for (const [id, b] of bubbles) {
      const f = bar.classList.contains('on') && (bar.querySelector(`.cbFace[data-member="${CSS.escape(id)}"]`) || bar.querySelector('.cbMore'));
      if (!f) { dropBubble(id); continue; }
      const r = f.getBoundingClientRect(), br = bar.getBoundingClientRect();
      b.el.style.left = Math.round(Math.max(br.right, 0) + 10) + 'px';
      b.el.style.top = Math.round(r.top + r.height / 2) + 'px';
      b.el.classList.toggle('hid', id === cardFor);
    }
  }

  // ---- a person's right-click menu (menu.js), wherever their face or name is: the hub bar, People, the chat ----
  function editPlayerCard(x) {
    openMemberRoom(x);
    opts(true);
    $('#meHero').scrollIntoView({ block: 'nearest' });
  }
  function openMemberRoom(x) {
    const ui = window.appUI;
    if (sel.hub !== x.id) pick(x.id, (x.channels[0] || {}).id || 0);
    $('#chat').classList.remove('opts', 'help', 'look');
    roomPane('chat');
    if (ui?.openTab) ui.openTab('hub'); else if (ui) ui.setTab('hub');
    onHubVis();
  }
  function personMenu(x, id) {
    if (!x) return [];
    const p = x.status === 'connected' ? presence(x).find((q) => q.id === id) : null;
    const m = x.members.find((y) => y.id === id) || { id, name: nameOf(x, id) };
    const isMe = id === info.me.id, blocked = info.blocked.includes(id), name = m.name || nameOf(x, id);
    const toHub = () => openMemberRoom(x);
    if (isMe) return [
      { label: 'Edit player card…', act: () => editPlayerCard(x) },
      { label: info.me.status ? 'Change your line…' : 'Add a line about you…', act: () => { toHub(); opts(true); setTimeout(() => $('#meStatus').focus(), 50); } },
      { sep: true },
      { label: 'Copy your name', act: () => api.cmd({ type: 'clip', text: name }) },
    ];
    const go = p && goText(x, p), v = vEntry(x, id), vol = (voiceSet.volumes || {})[id] ?? 1, canVol = inRoomHere(x) && v && v.listen;
    return [
      go ? { label: go, act: () => jumpTo(x, p) } : null,
      { label: 'Profile and safety number', act: () => {
        toHub(); profile = id; roomPane('now'); drawSide();
        $('#roomPeople .chProfile')?.scrollIntoView({ block: 'nearest' });
      } },
      { label: `Mention ${name} in the chat`, act: () => mention(x, name) },
      { sep: true },
      canVol ? { label: vol === 0 ? 'Unmute for me' : 'Mute for me', act: () => api.patch({ voice: { volumes: { [id]: vol === 0 ? 1 : 0 } } }) } : null,
      canVol && vol !== 0 ? { label: vol < 1 ? 'Full volume for me' : 'Half volume for me', act: () => api.patch({ voice: { volumes: { [id]: vol < 1 ? 1 : 0.5 } } }) } : null,
      canVol ? { sep: true } : null,
      { label: 'Copy name', act: () => api.cmd({ type: 'clip', text: name }) },
      { sep: true },
      { label: blocked ? 'Unblock' : 'Block (hide their messages)', act: () => call('block', id, !blocked).then(() => reload()) },
      x.host && !m.host && x.status === 'connected' ? { label: `Remove ${name} from ${x.name}…`, danger: true, act: () => removePerson(x, { id, name }) } : null,
    ];
  }
  // the little icon in the corner the mute badge takes (muted wins): the tab they're on, or what they're watching
  const TAB_ICONS = { scenes: 'sparkle', media: 'film', surf: 'globe', broadcast: 'screen', blackjack: 'cards', roulette: 'cards', poker: 'cards', sketch: 'pencil', pachinko: 'cards', crane: 'cards', pusher: 'cards', stacker: 'cards', scratch: 'cards', derby: 'cards', mines: 'cards', pulse: 'sparkle', slots: 'cards' };
  const SEES_ICON = (s) => (s.kind === 'bc' ? 'screen' : s.kind === 'live' ? 'film' : TAB_ICONS[s.at]);
  function openTable(game) {
    if (hubTabVisible()) window.appUI.closePanel();
    window.appUI.toTable(game);
  }
  async function jumpTo(x, p) {
    if (p.isMe) return;
    const t = p.share || p.sees, ui = window.appUI;
    if (!t) return toast(`${p.who} isn't sharing anything, and their Drift doesn't say what it shows.`);
    if (t.kind === 'bc') {
      if (t.b.from === info.me.id) return toast(`${p.who} is watching your broadcast.`);
      const r = await call('bcWatch', x.id, t.b.id, ui && ui.key, true);
      if (r && r.error) toast(r.error);
      else if (hubTabVisible() && sel.hub === x.id) ui.closePanel();
    } else if (t.kind === 'live') {
      if (t.l.from === info.me.id) return toast(`${p.who} is watching what you share.`);
      if (p2p.role === 'guest' && joined === t.l.code) { if (ui) ui.setTab('media'); return; }       // (already watching it with them)
      joinLive(x, t.l);
    } else if (AT_TABLE.has(t.at)) { if (ui) openTable(t.at); }       // a seat next to them (the hub's table)
    else if (t.at === 'slots') { if (ui) ui.setTab('scenes'); }       // (Scene Slots is their own machine: nothing to join, the scenes are yours)
    else if (ui) ui.setTab(t.at);       // Scenes, Media, Share, or Surf (the hub's shared browser)
  }
  // ---- room bar for chat, sharing and voice ----
  // Join voice / Disconnect, Mute and Leave hub are always one click away. With no input it fades into the scene (style.css, body.idle),
  // but never while your microphone is open (.hot).
  function roomChannel(x) {
    return x.channels.find(c => sel.hub === x.id && c.id === sel.ch)
      || x.channels.find(c => c.id === lastCh[x.id]) || x.channels[0];
  }
  function unreadChannel(x) {
    return x.channels.find(c => unread.has(keyOf(x.id, c.id))) || roomChannel(x);
  }
  function syncBarChat() {
    const button = $('#callBar .cbChat');
    const x = button && info.hubs.find(y => y.id === button.dataset.hub);
    if (!x || !x.channels.length) return;
    const n = x.channels.reduce((sum, c) => sum + (unread.get(keyOf(x.id, c.id)) || 0), 0);
    if (n) button.dataset.n = n > 99 ? '99+' : String(n);
    else delete button.dataset.n;
    button.dataset.tip = (n ? n + ' unread · ' : 'Chat · ') + '#' + unreadChannel(x).name;
    button.setAttribute('aria-label', x.name + ' · ' + button.dataset.tip);
  }
  function openRoomChat(x, channel, action = '', text = '') {
    const room = info.hubs.find(y => y.id === x.id && y.status === 'connected');
    if (!room || !channel || !room.channels.some(c => c.id === channel.id)) return toast('That channel is no longer available.');
    if (sending) return toast('Wait for your message to finish sending.');
    const switching = sel.hub !== x.id || sel.ch !== channel.id;
    if ((action || switching) && (mode?.kind === 'edit' || attach)) {
      window.appUI.openTab('hub');
      roomPane('chat');
      return toast('Finish or cancel your current edit or attachment first.');
    }
    unpin();
    window.appUI.openTab('hub');
    pick(x.id, channel.id);
    input.focus();
    if (action === 'file') $('#chFileBtn').click();
    if (text) {
      const next = input.value + (input.value && !/\s$/.test(input.value) ? ' ' : '') + text;
      if (next.length > input.maxLength) return toast('This would exceed the message length limit.');
      input.value = next;
      input.dispatchEvent(new Event('input'));
    }
  }
  function mention(x, name) { openRoomChat(x, roomChannel(x), 'mention', '@' + name + ' '); }
  let surfUrl = '';
  function shareMenu(button, x) {
    const channel = roomChannel(x), rect = button.getBoundingClientRect();
    const url = document.body.classList.contains('surfing') && /^https?:\/\//i.test(surfUrl) ? surfUrl : '';
    driftMenu.open(rect.right + 14, rect.top, [
      { label: (x.name || 'Room') + ' · #' + channel.name, off: true },
      { label: 'Add a photo or file…', act: () => openRoomChat(x, channel, 'file') },
      url && { label: 'Add current Surf link', act: () => openRoomChat(x, channel, 'link', url) },
      { label: 'Write a message', act: () => openRoomChat(x, channel) },
      { sep: true },
      x.room?.in && { label: 'Share screen or window…', act: () => {
        if (window.broadcastUI?.hub() !== x.id) return toast('The active room changed.');
        window.appUI.openTab('broadcast', true);
      } },
    ], button);
  }
  let lastCbw = -1;
  const setCbw = (w) => { if (w !== lastCbw) { lastCbw = w; document.documentElement.style.setProperty('--cbw', w + 'px'); } };
  function drawCall() {
    const bar = $('#callBar'), c = info.call, live = info.live, x = info.hubs.find((y) => y.id === activeHubId() && y.status === 'connected');
    const inRoom = !!(x && x.room && x.room.in), watching = p2p.role === 'host' || p2p.role === 'guest';
    window.driftSetAccent(bar, lookOf(x).accent);
    const canChat = !!x?.channels.length;
    if (!inRoom && !watching && !canChat) { pinned = ''; bar.classList.remove('on', 'hot', 'flyPin'); bar.replaceChildren(); setCbw(0); seen = null; cardFor = ''; drawCard(); placeBubbles(); return; }
    // A rail down the left edge (style.css #callBar): the room artwork, who's in voice, then the buttons (icons; each one's
    // title says what it does), then what's being shared. Hovering it opens a card beside it that says it all in words.
    let head;
    const fly = [], acts = [], tail = [];
    const ptrOn = shareSet.cursor !== false;       // (on by default: main.js state.share.cursor)
    // named for what a click does, and red while it's off, as Mute / Unmute is
    const cursorBtn = h('button.cbBtn.cbCursor' + (ptrOn ? '' : '.muted'), {
      title: ptrOn ? 'Hide cursor: others see your cursor over broadcasts you watch full screen and over a paused shared video' : 'Show cursor: it\'s hidden from everyone now. Let others see where you point over broadcasts and a paused shared video',
      'aria-pressed': ptrOn ? 'true' : 'false', onclick: () => api.patch({ share: { cursor: !ptrOn } }),
    }, icon(ptrOn ? 'cursor' : 'cursorOff'), ptrOn ? 'Hide cursor' : 'Show cursor');
    if (canChat) {
      acts.push(h('div.cbSocial', {},
        h('button.cbBtn.cbChat', { 'data-hub': x.id, onclick: () => openRoomChat(x, unreadChannel(x)) }, icon('chat'), 'Room chat'),
        h('button.cbBtn.cbShare', { 'data-tip': 'Share in #' + roomChannel(x).name, 'aria-label': 'Share in ' + x.name, 'aria-haspopup': 'menu',
          onclick: e => shareMenu(e.currentTarget, x) }, icon('attach'), 'Share content')));
    }
    if (inRoom || canChat) {
      const n = c && c.hub === x.id ? e2eNote(x) : { text: '' };
      const inVoice = (x.voice || []).filter((v) => v.listen);       // everyone in voice, a red ring and a slashed mic on whoever is muted
      const mic = voiceSet.deaf ? 'Voice off' : !voiceSet.talk ? 'Microphone muted'
        : live?.mic === 'none' ? 'Mic unavailable · Check Rooms options'
        : live?.mic === 'open' ? `Hold ${KEY_NAMES[voiceSet.pttKey] || 'the key'} to talk`
        : live?.mic === 'live' ? 'Microphone on' : info.voiceNote || x.room.note || 'Connecting to voice…';
      const micOpen = voiceSet.talk && live?.micOk;
      // everyone online in the hub, in voice or not: sharing first, then those in voice, then the rest (blocked people left out)
      const people = presence(x).filter((p) => !info.blocked.includes(p.id)), rank = (p) => (p.share ? 0 : p.voice ? 1 : 2);
      people.sort((a, b) => rank(a) - rank(b) || (a.id === info.me.id) - (b.id === info.me.id));
      spotNews(x, people);       // (someone started sharing or sat down at a game: a speech bubble beside them)
      const many = people.length > 6, shown = many ? people.slice(0, 5) : people;       // (a big hub: five faces and "+N")
      const hostP = x.members.find((m) => m.host);
      head = h('span.cbHead', { tabindex: '0', role: 'button', 'aria-label': `${x.name || 'Room'}: about this room`, 'aria-expanded': pinned === 'head' ? 'true' : 'false', onclick: () => pinCard('head'), onkeydown: headKey }, roomPortrait(x, h('span.roomPortrait.railPortrait', { 'aria-hidden': 'true' })));       // (no title: pointing at it, or tabbing to it, opens the card beside the rail)
      const title = h('b'), tagline = h('span');
      const cover = h('div.cfCover.chBannerLike', {},
        h('span.ccFoil', { 'aria-hidden': 'true' }), h('span.roomPortrait', { 'aria-hidden': 'true' }),
        h('div.bnText', {}, title, tagline));
      paintBanner(cover, title, tagline, x, lookOf(x), x.name || 'Room');
      fly.push(cover,
        h('span.cfOwner', {}, icon('hub'), x.mine ? 'Your room' : 'Hosted by ' + (hostP?.name || 'a friend')),
        h('span.cbLine', {}, icon('users'), `${people.length} online`),
        h('span.cbLine', {}, icon('join'), inVoice.length ? `${inVoice.length} in voice` : 'Nobody in voice'),
        inVoice.length && n.text ? h('span.cbLine.cfNote' + (n.ok ? '.ok' : ''), {}, icon('lock'), h('span', {}, n.text.replace(/^🔒\s*/u, ''))) : null,
        h('span.cbLine.cbMic' + (micOpen ? '.open' : ''), {}, icon(micOpen ? 'mic' : 'micOff'), mic));
      if (people.length) acts.push(h('span.cbFaces', {}, shown.map((p) => personFace(x, p)),
        many ? h('span.cbMore', { title: people.slice(5).map((p) => p.who).join('\n') }, '+' + (people.length - 5)) : null), h('span.cbSep'));
      if (inRoom) acts.push(joinButton('cbBtn', x),
        voiceSet.deaf ? null : talkButton('cbBtn'),
        cursorBtn,
        h('button.cbBtn.leave', { title: `Go offline from ${x.name}: stop hearing it and stop showing as online. Double-click the room to come back.`, onclick: () => call('disconnect', x.id) }, icon('door'), 'Leave room'));
    } else head = h('span.cbHead.cbHeadIco', { tabindex: '0', role: 'button', 'aria-label': 'Watching together', 'aria-expanded': pinned === 'head' ? 'true' : 'false', onclick: () => pinCard('head'), onkeydown: headKey }, icon('film'));
    if (inRoom) {       // broadcasts (docs/plans/broadcast.md §5, §12): yours always shows, with Stop one click away
      const mine = info.bc && info.bc.mine && info.bc.mine.hub === x.id ? info.bc.mine : null, others = (x.bcs || []).filter((b) => b.from !== info.me.id);
      if (mine) {
        const n = ((x.bcs || []).find((b) => b.id === mine.id) || { viewers: [] }).viewers.length;
        const what = `Live · ${mine.title}${bcLiveS && bcLiveS.paused ? ' (paused)' : ''}`;
        fly.push(h('span.cbLine.cbLive', {}, h('i.cbPip'), what, h('em', {}, n ? ` · ${n} watching` : ' · nobody watching yet')));
        tail.push(h('button.cbBtn.leave.cbRec', { title: `Stop your broadcast (${what})`, onclick: () => call('bcStop') }, icon('stop'), 'Stop'));
      }
      if (bcViewS) {
        fly.push(h('span.cbLine', {}, `Watching ${bcViewS.who.join(' and ')}`));
        tail.push(h('button.cbBtn', { title: `Stop watching ${bcViewS.who.join(' and ')}`, onclick: () => bcViewS.ids.forEach((id) => call('bcUnwatch', id)) }, icon('stop'), 'Stop watching'));
      } else if (others.length) {
        const b = others[0], who = `${nameOf(x, b.from)} is live${others.length > 1 ? ` (+${others.length - 1})` : ''}`;
        fly.push(h('span.cbLine', { title: others.map((o) => `${nameOf(x, o.from)} · ${o.title}`).join('\n') }, h('i.cbPip'), who));
        tail.push(h('button.cbBtn.cbWatchBc', { title: `${who}: watch it on this screen (the Share tab shows everyone who's live)`, onclick: () => call('bcWatch', x.id, b.id, window.appUI && window.appUI.key, true).then((r) => { if (r && r.error) toast(r.error); }) }, icon('play'), 'Watch'));
      }
    }
    if (watching) {
      const host = p2p.role === 'host', n = (p2p.peers || []).length;
      const what = host ? (n ? `Sharing · ${n} watching` : 'Sharing') : `Watching with ${p2p.host || 'a friend'}`;
      if (!inRoom) fly.push(h('b.cbName', {}, 'Watching together'));
      fly.push(h('span.cbLine.cbWatch', { title: host ? (p2p.peers || []).map((p) => p.name || p).join(', ') : '' }, h('i.cbPip.green'), what));
      if (!inRoom) acts.push(cursorBtn);       // (in the hub's room it's already beside Mute)
      tail.push(h('button.cbBtn.leave' + (host ? '.cbRec' : ''), { title: host ? `Stop sharing with everyone (${what})` : 'Stop watching together', 'data-n': host && n ? String(n) : undefined, onclick: () => api.cmd({ type: 'share-stop' }) },
        icon(host ? 'stop' : 'door'), host ? 'Stop sharing' : 'Leave'));       // (data-n: how many are watching, a badge on it)
    }
    // (drawn again often: whoever had keyboard focus on a face or the badge keeps it, so their card stays up)
    const had = bar.contains(document.activeElement) && document.activeElement.matches(':focus-visible') ? document.activeElement : null;
    const hadKey = had ? (had.classList.contains('cbHead') ? 'head' : had.dataset.member || '') : '';
    const socialFocus = had?.matches('.cbChat') ? '.cbChat' : had?.matches('.cbShare') ? '.cbShare' : '';
    bar.replaceChildren(...[head, h('div.cbFly', {}, ...fly.filter(Boolean)), ...acts, tail.length ? h('span.cbSep') : null, ...tail].filter(Boolean));       // (a null here would show as the word "null")
    if (hadKey) { const again = hadKey === 'head' ? bar.querySelector('.cbHead') : bar.querySelector(`.cbFace[data-member="${CSS.escape(hadKey)}"]`); if (again) again.focus({ focusVisible: true }); }
    syncBarChat();
    bar.classList.add('on');
    if (socialFocus) bar.querySelector(socialFocus)?.focus({ preventScroll: true });
    setCbw(bar.offsetWidth);       // Surf's bar leaves room for it beside them (style.css)
    if (!bar.cbwWatch) (bar.cbwWatch = new ResizeObserver(() => { if (bar.classList.contains('on')) setCbw(bar.offsetWidth); placeBubbles(); })).observe(bar);       // (and again whenever it changes size)
    bar.classList.toggle('hot', inRoom && (!!voiceSet.talk || !!(info.bc && info.bc.mine)));       // never faded while your mic is open or you're live
    if (!inRoom) seen = null;
    if (cardFor) drawCard();       // (the faces were drawn again: the card follows, with what's new)
    placeBubbles();
    speaking();
  }
  const KEY_NAMES = { backquote: '`', rctrl: 'Right Ctrl', mouse4: 'the mouse\'s back button', mouse5: 'the mouse\'s forward button' };
  // The speaking rings change many times a second: set in place, without drawing anything again.
  function speaking() {
    const on = new Set((info.live && info.live.speaking) || []);
    for (const el of document.querySelectorAll('[data-speak]')) el.classList.toggle('speaking', on.has(el.dataset.speak));
  }
  let liveKey = '';
  function onVoice(live) {
    info.live = live;
    const key = JSON.stringify(live && { mic: live.mic, peers: live.peers });
    if (key !== liveKey) { liveKey = key; drawSide(); drawCall(); }
    speaking();
  }
  let voiceSet = {}, bcViewS = null, bcLiveS = null;       // the broadcast you're watching (main.js state), and yours (for Paused)
  function drawVoiceOpts() {
    $('#vcDirect').checked = !!voiceSet.direct; $('#vcPtt').checked = !!voiceSet.ptt; $('#vcKey').value = voiceSet.pttKey || 'backquote'; $('#vcKeep').checked = !!voiceSet.keepMic;
    $('#vcKey').disabled = !voiceSet.ptt;
    $('#vcNs').value = voiceSet.ns || 'strong';
    fillDevices($('#vcMic'), 'audioinput', voiceSet.mic, 'Microphone');
    fillDevices($('#vcOut'), 'audiooutput', voiceSet.out, 'Speakers');
    if (mt && mt.key !== micKey()) micTest(true);       // a new microphone or suppression: test that instead
  }

  // ---- Options' microphone test: opens the microphone as the voice room would (mic.js: the device and the suppression
  // chosen above) and shows its level: faint, what the microphone picks up; green, what the others would hear. Nothing is
  // sent. It closes when you press Stop, when the Voice card goes out of sight, or after two minutes. ----
  let mt = null;       // { key, ctx, mic, raf, timer }
  const micKey = () => JSON.stringify([voiceSet.mic || {}, voiceSet.ns || 'strong']);
  const meter = $('#vcMeter'), testBtn = $('#vcTest'), testNote = $('#vcTestNote');
  const TEST_IDLE = 'See what the others would hear. Nothing is sent.';
  function drawMicTest(note) {
    testBtn.textContent = mt ? 'Stop' : 'Test';
    meter.classList.toggle('on', !!(mt && mt.mic));
    meter.querySelector('.raw').hidden = !(mt && mt.mic && mt.mic.ns === 'strong');
    testNote.textContent = note || (!mt ? TEST_IDLE : !mt.mic ? 'Opening your microphone…'
      : mt.mic.ns === 'strong' ? 'Faint: what your microphone picks up. Green: what the others hear.' : 'Green: what the others hear.');
  }
  async function micTest(on) {
    if (mt) {
      const x = mt; mt = null;
      cancelAnimationFrame(x.raf); clearTimeout(x.timer);
      if (x.mic) x.mic.close();
      x.ctx.close().catch(() => {});
    }
    drawMicTest();
    if (!on) return;
    const x = mt = { key: micKey(), ctx: new AudioContext({ sampleRate: 48000 }), mic: null };       // (RNNoise's rate)
    drawMicTest();
    let mic;
    try { mic = await window.driftMic.open(x.ctx, { mic: voiceSet.mic, ns: voiceSet.ns || 'strong' }); } catch (e) {
      if (mt === x) {
        mt = null; x.ctx.close().catch(() => {});
        drawMicTest(/NotAllowed|Security/.test(e.name) ? 'Allow desktop apps to use your microphone in Windows Settings, then try again.'
          : /NotFound|Overconstrained/.test(e.name) ? 'No microphone found. Connect one or choose another input.'
          : 'Couldn’t open your microphone. Check the device or try another input.');
      }
      return;
    }
    if (mt !== x) { mic.close(); return; }       // stopped while it opened
    x.mic = mic;
    x.timer = setTimeout(() => { if (mt === x) micTest(false); }, 120000);
    const tap = (node) => { const a = x.ctx.createAnalyser(); a.fftSize = 1024; node.connect(a); return a; };
    const aRaw = tap(mic.src), aOut = tap(mic.out), buf = new Float32Array(1024), shown = { raw: 0, out: 0 };
    x.levels = () => ({ raw: level(aRaw), out: level(aOut) });       // (for main.js's checks: hidden windows draw no frames)
    const bars = { raw: meter.querySelector('.raw'), out: meter.querySelector('.out') };
    const level = (a) => {       // 0..1 across -60..0 dB
      a.getFloatTimeDomainData(buf);
      let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      return Math.max(0, Math.min(1, 1 + (10 * Math.log10(s / buf.length + 1e-12)) / 60));
    };
    const frame = () => {
      if (mt !== x) return;
      for (const [k, a] of [['raw', aRaw], ['out', aOut]]) {
        shown[k] = Math.max(level(a), shown[k] - 0.025);       // rises at once, falls gently
        bars[k].style.transform = `scaleX(${shown[k].toFixed(3)})`;
      }
      x.raf = requestAnimationFrame(frame);
    };
    drawMicTest();
    frame();
  }
  testBtn.addEventListener('click', () => micTest(!mt));
  new IntersectionObserver((es) => { if (mt && !es.some((e) => e.isIntersecting)) micTest(false); }).observe(meter);
  // The microphones and speakers Windows has, for the Voice card's lists. Kept by id and name: the voice window
  // (renderer/voice.js) finds the device again by its name if the id changes. A chosen one that's unplugged stays listed.
  let devs = [];
  async function listDevices() {
    try { devs = await navigator.mediaDevices.enumerateDevices(); } catch { devs = []; }
    drawVoiceOpts();
  }
  function fillDevices(sel, kind, want, noun) {
    want = want || {};
    const list = devs.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
      .map((d, i) => ({ id: d.deviceId, label: d.label || `${noun} ${i + 1}` }));
    const hit = list.find((d) => want.id && d.id === want.id) || list.find((d) => want.label && d.label === want.label);
    const gone = !hit && (want.id || want.label) ? want.id || 'gone' : '';
    if (gone) list.push({ id: gone, label: `${want.label || noun} (not connected)` });
    const key = JSON.stringify(list);
    if (sel.dataset.key !== key) {       // (rebuilt only when the list changes, so an open list isn't closed under you)
      sel.dataset.key = key;
      sel.replaceChildren(h('option', { value: '' }, 'Windows default'), ...list.map((d) => h('option', { value: d.id }, d.label)));
    }
    sel.value = hit ? hit.id : gone;
  }
  const pickDevice = (sel, field) => {
    const d = devs.find((x) => x.deviceId && x.deviceId === sel.value);
    api.patch({ voice: { [field]: !sel.value ? { id: '', label: '' } : d ? { id: d.deviceId, label: d.label } : voiceSet[field] } });
  };
  $('#vcMic').addEventListener('change', (e) => pickDevice(e.target, 'mic'));
  $('#vcOut').addEventListener('change', (e) => pickDevice(e.target, 'out'));
  $('#vcNs').addEventListener('change', (e) => api.patch({ voice: { ns: e.target.value } }));
  if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', listDevices);
  listDevices();
  $('#vcDirect').addEventListener('change', (e) => api.patch({ voice: { direct: e.target.checked } }));
  $('#vcPtt').addEventListener('change', (e) => api.patch({ voice: { ptt: e.target.checked } }));
  $('#vcKey').addEventListener('change', (e) => api.patch({ voice: { pttKey: e.target.value } }));
  $('#vcKeep').addEventListener('change', (e) => api.patch({ voice: { keepMic: e.target.checked } }));

  // ---- Hub sounds (renderer/sfx.js plays them; main.js decides when) ----
  let sfxSet = { on: true, volume: 0.7 };
  const SFX_TRY = [['connect', 'Online'], ['disconnect', 'Offline'], ['lost', 'Dropped'], ['join', 'Join voice'], ['leave', 'Leave voice'],
    ['peerJoin', 'Friend joins'], ['peerLeave', 'Friend leaves'], ['mute', 'Mute'], ['unmute', 'Unmute'], ['liveOn', 'Go live'], ['liveOff', 'Stop live'],
    ['viewerJoin', 'Viewer joins'], ['viewerLeave', 'Viewer leaves'], ['bcStart', 'Friend goes live'], ['shareOn', 'Watch together'], ['shareOff', 'Stop watching'], ['message', 'Message']];
  // the games' (their switch, sfx.table, and these are in Scenes → Sound, where the games are picked; the level is shared)
  const SFX_TRY_GAME = [
    ['bjHouse', 'Mr. House'], ['bjHouseLaugh', 'Chuckle'], ['bjHouseHurt', 'Gasp'], ['bjHouseDown', 'Bankrupt'], ['bjDeal', 'Deal'], ['bjShuffle', 'Shuffle'], ['bjChip', 'Chips'], ['bjTurn', 'Your turn'], ['bjWin', 'Win'], ['bjBlackjack', 'Blackjack'], ['bjPush', 'Push'], ['bjLose', 'Lose'], ['bjBust', 'Bust'], ['bjOut', 'Out of chips'], ['bjBack', 'Back in'],
    ['rlSpin', 'Wheel spins'], ['rlDrop', 'Ball drops'], ['rlWin', 'Wheel win'], ['rlBig', 'Big wheel win'], ['pkShuffle', 'New hand'], ['pkCheck', 'Check'], ['pkFold', 'Fold'],
    ['pkRaise', 'Raise'], ['pkAllIn', 'All in'], ['pkRiver', 'The river'], ['pkPot', 'Someone\'s pot'], ['pkBig', 'Big pot'],
    ['skStart', 'Game starts'], ['skRound', 'New round'], ['skTurn', 'Your turn to draw'], ['skPick', 'Word picked'], ['skRight', 'You guessed it'], ['skOther', 'Someone guessed'], ['skClose', 'So close'], ['skHint', 'Hint'],
    ['skTick', 'Clock ticks'], ['skEnd', 'Time\'s up'], ['skAll', 'Everyone got it'], ['skWin', 'You win'], ['skApplause', 'Applause'], ['skLose', 'Last place'],
    ['paLaunch', 'Ball away'], ['paPin', 'Pins'], ['paBounce', 'Trampoline'], ['paBumper', 'Star bumper'], ['paPaddle', 'Rotating paddle'],
    ['paNudge', 'Nudge'], ['paStreak', 'Streak'], ['paBucket', 'Bucket catch'], ['paReset', 'Tulips reopen'],
    ['paStart', 'Start pocket'], ['paTulip', 'Tulip closes'], ['paSpin', 'Reels spin'], ['paReach', 'Reach'], ['paMiss', 'So close'],
    ['paFever', 'Fever'], ['paGate', 'Gate opens'], ['paCatch', 'In the gate'], ['paPay', 'Fever pays'],
    ['crCoin', 'Crane coin'], ['crDrop', 'Claw drops'], ['crGrab', 'Claw grabs'], ['crSlip', 'Slips'], ['crWin', 'Prize'], ['crGrand', 'Grand prize'], ['crMiss', 'Nothing'],
    ['scBuy', 'New card'], ['scReveal', 'Scratch'], ['scPair', 'Two alike'], ['scWin', 'Card wins'], ['scBig', 'Big win'], ['scToken', 'Token card'], ['scLose', 'No win'], ['scOther', 'Someone wins'],
    ['stStart', 'New go'], ['stDrop', 'Row lands'], ['stCut', 'Row cut'], ['stMiss', 'Miss'], ['stLine', 'Prize line'], ['stOn', 'Play on'], ['stCash', 'Cash out'], ['stTop', 'The top'],
    ['dyOff', 'They\'re off'], ['dyStretch', 'Home stretch'], ['dyLine', 'The line'], ['dyPhoto', 'Photo finish'], ['dyDead', 'Dead heat'], ['dyRun', 'Race music'], ['dyWin', 'Your bet wins'], ['dyLose', 'Your bet loses'], ['dyToken', 'Forecast token'],
    ['cpDrop', 'Coin in'], ['cpStar', 'Star lit'], ['cpMeteor', 'Meteor drop'], ['cpPay', 'Chips over'], ['cpGold', 'Gold chip'], ['cpTokenIn', 'Prize box in'], ['cpToken', 'Prize box won'], ['cpTokenOther', 'Someone\'s token'],
    ['mnStart', 'New grid'], ['mnGem', 'Gem'], ['mnGemHi', 'Gem, high'], ['mnBoom', 'Mine'], ['mnCash', 'Cash out'], ['mnBig', 'Big cash-out'], ['mnToken', 'Token reached'],
    ['plStart', 'Match start'], ['plDrop', 'Chord drop'], ['plBeat', 'Beat sync'], ['plSweep', 'Pulse sweep'], ['plChain', 'Chain clear'], ['plAttack', 'Incoming static'], ['plCounter', 'Static counter'], ['plSurge', 'Harmonic surge'], ['plKo', 'K.O.'], ['plWin', 'Victory'],
    ['slToken', 'Scene token'], ['slLever', 'Lever'], ['slReels', 'Reels'], ['slReelStop', 'Reel stops'], ['slR', 'R win'], ['slSR', 'SR win'], ['slSSR', 'SSR win']];
  const tryBtns = (list) => list.map(([name, label]) => h('button.mini', { title: 'Play this sound', onclick: () => api.cmd({ type: 'sfx', name, preview: true }) }, '▶ ' + label));
  $('#sfxTry').replaceChildren(...tryBtns(SFX_TRY));
  // the games' samples, one game at a time (by the names' first two letters), picked from a row of chips like the scene categories
  const SFX_GAMES = [['bj', 'Blackjack'], ['rl', 'Roulette'], ['pk', 'Hold\'em'], ['sk', 'Sketch & Guess'], ['pa', 'Pachinko'], ['cr', 'Crane'], ['cp', 'Coin Pusher'], ['st', 'Stacker'], ['sc', 'Scratch Cards'], ['dy', 'Cat Derby'], ['mn', 'Mines'], ['pl', 'Pulse'], ['sl', 'Scene Slots']];
  const sfxGame = (g) => {
    for (const b of $('#sfxGames').children) { const on = b.dataset.g === g; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }
    $('#sfxTryGame').replaceChildren(...tryBtns(SFX_TRY_GAME.filter(([n]) => n.startsWith(g))));
  };
  $('#sfxGames').replaceChildren(...SFX_GAMES.map(([g, label]) => h('button', { role: 'tab', 'data-g': g, onclick: () => sfxGame(g) }, label)));
  sfxGame('bj');
  function drawSfxOpts() {
    $('#sfxOn').checked = sfxSet.on !== false;
    $('#sfxTable').checked = sfxSet.table !== false;
    for (const [id, out] of [['#sfxVol', '#o-sfxVol'], ['#sfxVolGame', '#o-sfxVolGame']]) {
      const r = $(id);
      if (document.activeElement !== r) r.value = sfxSet.volume;
      r.style.setProperty('--fill', sfxSet.volume * 100 + '%');
      $(out).textContent = Math.round(sfxSet.volume * 100) + '%';
    }
  }
  $('#sfxOn').addEventListener('change', (e) => api.patch({ sfx: { on: e.target.checked } }));
  $('#sfxTable').addEventListener('change', (e) => api.patch({ sfx: { table: e.target.checked } }));
  // let go of a slider: hear how loud that is (a hub sound for the hub's slider, a chip for the games')
  for (const [id, hear] of [['#sfxVol', 'join'], ['#sfxVolGame', 'bjChip']]) {
    $(id).addEventListener('input', (e) => api.patch({ sfx: { volume: +e.target.value } }));
    $(id).addEventListener('change', () => api.cmd({ type: 'sfx', name: hear, preview: true }));
  }

  // ---- loading and keeping up ----
  async function load(hub, ch) {
    const k = keyOf(hub, ch);
    if (!ch || (cache.get(k) || {}).loading) return;
    const got = cache.get(k) || { msgs: [], more: true, loading: false };
    got.loading = true; got.error = ''; cache.set(k, got);
    if (sel.hub === hub && sel.ch === ch) drawList(true);
    const r = await call('history', hub, ch, { limit: 50 });
    if (cache.get(k) !== got) return;
    got.loading = false;
    if (r.error) { got.error = 'Couldn’t load messages.'; got.more = false; }
    else { got.msgs = r.msgs; got.more = r.msgs.length >= 50; }
    if (sel.hub === hub && sel.ch === ch) drawList(true);
  }
  async function older(hub, ch) {
    const got = cache.get(keyOf(hub, ch));
    if (!got || got.loading || !got.msgs.length) return;
    got.loading = true;
    const moreBtn = sel.hub === hub && sel.ch === ch ? list.querySelector(':scope > .chMore') : null;
    if (moreBtn) moreBtn.textContent = 'Loading…'; else drawList();
    const r = await call('history', hub, ch, { before: got.msgs[0].id, limit: 50 });
    if (cache.get(keyOf(hub, ch)) !== got) return;
    got.loading = false;
    const added = !r.error && Array.isArray(r.msgs) ? r.msgs : [];
    if (!r.error) { got.msgs = [...added, ...got.msgs]; got.more = added.length >= 50; }
    if (sel.hub !== hub || sel.ch !== ch) return;
    const from = list.scrollHeight - list.scrollTop;
    const x = hubNow(), btn = list.querySelector(':scope > .chMore');
    if (!r.error && x && x.status === 'connected' && btn) {
      if (added.length) {
        const byId = new Map(got.msgs.map((y) => [y.id, y]));
        const frag = document.createDocumentFragment();
        added.forEach((m, i) => frag.append(buildMsgRow(x, m, i ? added[i - 1] : null, byId)));
        btn.after(frag);
      }
      if (got.more) btn.textContent = 'Show older messages'; else btn.remove();
    } else drawList();
    if (r.error) toast('Couldn’t load older messages. Try again.');
    else if (looking()) list.scrollTop = list.scrollHeight - from;
  }
  let toldHub = null;
  const tellHub = () => { if (sel.hub !== toldHub) { toldHub = sel.hub; call('voiceHub', sel.hub); } };       // the hub open here is your active hub (unless one is kept)
  function pick(hub, ch) {
    $('#chat').classList.remove('opts', 'help', 'look');
    roomPane('chat');
    if (hub !== sel.hub) {
      profile = '';
      $('#roomNow').scrollTop = 0;
    }
    if (hub !== sel.hub || ch !== sel.ch) sel = { hub, ch };
    syncComposer(); keep(); tellHub(); noteCh(hub, ch);
    if (looking()) unread.delete(keyOf(hub, ch));
    drawAll(true);
    if (ch && hubNow()?.status === 'connected' && !cache.has(keyOf(hub, ch))) load(hub, ch);
  }
  function reload() { cache.clear(); refresh().then(() => { if (sel.ch) load(sel.hub, sel.ch); }); }
  async function refresh() {
    const r = await call('info');
    if (!r.error && r.hubs) onInfo(r);
  }
  // A connection to any room makes you visible, even if the selected room is offline.
  function drawPresence() {
    const rooms = info.hubs.filter(x => x.status === 'connected');
    const pending = info.hubs.some(x => x.status === 'connecting' || x.note === 'Reconnecting...');
    const presence = $('#dashPresence'), compactStatus = $('#dashConnection');
    const label = rooms.length ? 'Online' : pending ? 'Connecting…' : 'Offline';
    presence.dataset.state = rooms.length ? 'online' : pending ? 'pending' : 'offline';
    const title = rooms.length ? 'You’re online in ' + rooms.map(x => x.name || 'Room').join(', ') : 'Open rooms';
    const update = (el, text) => { if (el.textContent !== text) el.textContent = text; };
    update(presence.querySelector('b'), label);
    presence.closest('button').title = title;
    compactStatus.hidden = !rooms.length;
    compactStatus.title = title;
    update(compactStatus, rooms.some(x => x.room?.in) ? 'Online · In voice' : 'Online');
  }
  function onInfo(next) {
    const previous = hubNow();
    info = next;
    drawPresence();
    for (const k of unread.keys()) if (!info.hubs.some((h) => k.startsWith(h.id + ':'))) unread.delete(k);
    document.body.classList.toggle('inHub', info.hubs.some((y) => y.status === 'connected'));       // (Surf's bar shows its chat button)
    drawHelp();
    if (!hubNow() && info.hubs.length) sel = { hub: info.hubs[0].id, ch: 0 };
    const x = hubNow();
    if (looking() && previous?.status === 'connected' && x?.status === 'connected' && previous.id === x.id) {
      const online = new Set(x.members.filter((p) => p.online).map((p) => p.id));
      const left = previous.members.filter((p) => p.online && p.id !== info.me.id && !info.blocked.includes(p.id) && !online.has(p.id));
      if (left.length) toast(left.length === 1 ? `${left[0].name} went offline.` : `${left.length} friends went offline.`);
    }
    if (x && !x.channels.some((c) => c.id === sel.ch)) sel = { hub: x.id, ch: (x.channels[0] || {}).id || 0 };
    syncComposer();
    liveKey = JSON.stringify(info.live && { mic: info.live.mic, peers: info.live.peers });
    keep(); tellHub(); drawSide(); drawBanner(); drawLook(); drawLives(); drawHead(); drawTyping(); drawMe(); drawCall(); drawVote();
    if (x && sel.ch && !cache.has(keyOf(x.id, sel.ch)) && x.status === 'connected') load(x.id, sel.ch);
    else if (listKey() !== listWas) drawList();       // (the hub's news comes often, voice and Surf and the rest: the messages are drawn again only when what they show changed)
  }
  // what drawList's picture depends on besides the messages themselves (which draw it again whenever they change): the hub, the
  // channel, who's in it and how they look, who's blocked, and you
  let listWas = '';
  function listKey() {
    const x = hubNow();
    // Only fields that actually affect rendered messages: omit volatile online/mic/at/flair so member heartbeats don't rebuild #chList
    const who = x ? x.members.map((m) => [m.id, m.name, m.av]) : null;
    return JSON.stringify([sel.hub, sel.ch, info.me.id, info.me.name, info.me.av, info.blocked, info.canHost, x && [x.name, x.status, x.host, x.mine, who, x.channels, x.note]]);
  }
  function onEvent(hub, m) {
    if (m.t === 'ready' || m.t === 'cleared') {       // (re)connected or host cleared history: drop cached messages
      for (const k of [...cache.keys()]) if (k.startsWith(hub + ':')) cache.delete(k);
      if (m.t === 'cleared') {
        for (const k of [...unread.keys()]) if (k.startsWith(hub + ':')) unread.delete(k);
        if (hub === sel.hub) setMode(null);
      }
      if (hub === sel.hub && sel.ch) load(hub, sel.ch);
      if (m.t === 'cleared') drawSide();
      return;
    }
    if (m.t === 'msg') {
      const k = keyOf(hub, m.msg.ch), got = cache.get(k);
      let kind = 'other', prev = null;
      if (got) {
        const i = got.msgs.findIndex((y) => y.id === m.msg.id);
        if (i >= 0) { got.msgs[i] = m.msg; prev = i > 0 ? got.msgs[i - 1] : null; kind = 'edit'; }
        else if (!got.msgs.length || m.msg.id > got.msgs[got.msgs.length - 1].id) { prev = got.msgs[got.msgs.length - 1] || null; got.msgs.push(m.msg); kind = 'append'; }
      }
      const t = typing.get(k); if (t && !m.again) t.delete(m.msg.from);
      const here = hub === sel.hub && m.msg.ch === sel.ch && looking() && follow;
      let unreadChanged = false;
      if (!here && m.msg.from !== info.me.id && !m.msg.edited && !m.again) { unread.set(k, (unread.get(k) || 0) + 1); unreadChanged = true; }
      if (hub === sel.hub && m.msg.ch === sel.ch) {
        if (!looking()) { hubDirty = true; }
        else {
          const x = hubNow();
          if (kind === 'append' && m.msg.from === info.me.id && !m.again) follow = true;
          if (kind === 'append' && x && x.status === 'connected' && got && got.msgs.length > 1) {
            const byId = m.msg.reply ? new Map(got.msgs.map((y) => [y.id, y])) : null;
            list.append(buildMsgRow(x, m.msg, prev, byId));
            // Bound DOM & memory in long-lived rooms while following live chat
            if (follow && got.msgs.length > 300) {
              const drop = got.msgs.length - 300;
              got.msgs.splice(0, drop);
              got.more = true;
              const rows = list.querySelectorAll(':scope > .chMsg');
              for (let i = 0; i < drop && i < rows.length; i++) rows[i].remove();
            }
          } else if (kind === 'edit' && x && x.status === 'connected' && got) {
            const oldEl = list.querySelector(`.chMsg[data-id="${m.msg.id}"]`);
            if (oldEl) {
              const byId = m.msg.reply ? new Map(got.msgs.map((y) => [y.id, y])) : null;
              oldEl.replaceWith(buildMsgRow(x, m.msg, prev, byId));
            } else drawList();
          } else drawList();
          if (follow) list.scrollTop = list.scrollHeight;
          drawTyping();
        }
      }
      if (unreadChanged) drawSide(); else syncUnreadDot();
      return;
    }
    if (m.t === 'react') {
      const got = cache.get(keyOf(hub, m.ch)), msg = got && got.msgs.find((y) => y.id === m.id);
      if (msg) msg.reacts = Array.isArray(m.reacts) ? m.reacts : [];
      if (msg && hub === sel.hub && m.ch === sel.ch) {
        if (!hubTabVisible()) { hubDirty = true; return; }
        const row = $(`#chList .chMsg[data-id="${m.id}"]`), x = hubNow();
        if (row && x) {
          const old = row.querySelector('.chReacts');
          if (msg.reacts.length) {
            const fresh = reactRow(x, msg);
            if (old) old.replaceWith(fresh); else row.insertBefore(fresh, row.querySelector('.chTools'));
          } else if (old) old.remove();
          if (follow) list.scrollTop = list.scrollHeight;
        } else drawList();
      }
      return;
    }
    if (m.t === 'gone') {
      const got = cache.get(keyOf(hub, m.ch));
      if (got) got.msgs = got.msgs.filter((y) => y.id !== m.id);
      if (hub === sel.hub && m.ch === sel.ch && mode && mode.msg.id === m.id) setMode(null);
      if (hub === sel.hub && m.ch === sel.ch) {
        if (!hubTabVisible()) { hubDirty = true; return; }
        const row = $(`#chList .chMsg[data-id="${m.id}"]`);
        if (row && got && got.msgs.length) row.remove(); else drawList();
      }
      return;
    }
    if (m.t === 'typing') {
      const k = keyOf(hub, m.ch);
      if (!typing.has(k)) typing.set(k, new Map());
      typing.get(k).set(m.from, Date.now() + 4000);
      if (hubTabVisible()) { drawTyping(); setTimeout(drawTyping, 4100); }
    }
  }
  // A new message, on the one screen main.js picked: a note at the top unless this channel is open right here.
  let toastTimer = null;
  function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3500); }
  function onNotify(hub, msg, over) {
    if (over && overlaySetting !== 'off') {       // watching something of this hub's: over it, if it's for the overlay
      const x = info.hubs.find((y) => y.id === hub);
      if ((overlaySetting === 'all' || !canBeHeard(x, msg.from)) && !(hub === sel.hub && msg.ch === sel.ch && looking())) { overlayShow(x, msg); if (msg.from !== info.me.id) api.cmd({ type: 'sfx', name: 'message' }); }
      return;
    }
    if (msg.from === info.me.id || (hub === sel.hub && msg.ch === sel.ch && looking())) return;
    if (coLogOn(hub, msg.ch)) { overlayShow(info.hubs.find((y) => y.id === hub), msg, COLOG_MS); api.cmd({ type: 'sfx', name: 'message' }); return; }       // its log is up: it joins it
    const x = info.hubs.find((y) => y.id === hub), c = x && x.channels.find((y) => y.id === msg.ch);
    toast(`${nameOf(x, msg.from)} in #${c ? c.name : '?'}: ${(msg.text || picWord(msg)).replace(/\s+/g, ' ').slice(0, 90)}`);
    api.cmd({ type: 'sfx', name: 'message' });       // (main.js sends a new message to one screen only, so it's heard once)
  }

  // ---- writing ----
  const input = $('#chInput');
  let composerKey = '';
  const drafts = new Map();
  function syncComposer() {
    const k = keyOf(sel.hub, sel.ch);
    if (composerKey === k) return;
    if (composerKey && input.value && mode?.kind !== 'edit' && !sending) drafts.set(composerKey, input.value);
    composerKey = k;
    input.value = drafts.get(k) || '';
    drafts.delete(k);
    mode = null; input.dataset.editing = ''; drawMode();
    if (attach) dropAttach();
    if (pickOpen) closePick();
  }
  function setMode(kind, msg) {
    mode = kind ? { kind, msg } : null;
    if (kind === 'edit') input.value = msg.text;
    else if (!kind && input.dataset.editing) input.value = '';
    input.dataset.editing = kind === 'edit' ? '1' : '';
    drawMode(); input.focus();
  }
  function drawMode() {
    const bar = $('#chBar');
    bar.classList.toggle('on', !!mode);
    if (mode) $('#chBarText').textContent = mode.kind === 'edit' ? 'Editing your message · Enter saves, Esc cancels' : `Replying to ${nameOf(hubNow(), mode.msg.from)} · Esc cancels`;
  }
  let lastTyped = 0, sending = false;
  input.addEventListener('input', () => {
    if (Date.now() - lastTyped > 2500 && input.value.trim() && !mode?.kind?.startsWith('edit')) { lastTyped = Date.now(); call('typing', sel.hub, sel.ch); }
  });
  input.addEventListener('keydown', async (e) => {
    if (e.isComposing || sending) return;
    if (e.key === 'Escape' && attach) { e.preventDefault(); dropAttach(); return; }
    if (e.key === 'Escape' && mode) { e.preventDefault(); setMode(null); return; }
    if (e.key === 'ArrowUp' && !input.value) {       // the last thing you said, to fix
      const got = cache.get(keyOf(sel.hub, sel.ch)), mine = got && [...got.msgs].reverse().find((m) => m.from === info.me.id);
      if (mine) { e.preventDefault(); setMode('edit', mine); }
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    const text = input.value.trim(), m = mode, a = m && m.kind === 'edit' ? null : attach;
    if (!text && !a) { if (m && m.kind === 'edit') setMode(null); return; }
    const target = sel;
    sending = true; drawHead();
    if (a) { $('#chAttachText').textContent = a.file ? `Reading ${a.name} to make its check…` : 'Sending…'; a.sending = true; }
    const r = m && m.kind === 'edit' ? await call('edit', sel.hub, m.msg.id, text)
      : a && a.file ? await call('offerFile', sel.hub, sel.ch, a.path, text, m && m.kind === 'reply' ? m.msg.id : undefined)
      : a ? await call('sendFile', sel.hub, sel.ch, a.bytes, a.w, a.h, text, m && m.kind === 'reply' ? m.msg.id : undefined)
      : await call('send', sel.hub, sel.ch, text, m && m.kind === 'reply' ? m.msg.id : undefined);
    sending = false; drawHead();
    if (target === sel && looking() && document.activeElement === document.body) input.focus();
    if (a) a.sending = false;
    if (r.error) { toast(r.error); if (a && attach === a) $('#chAttachText').textContent = 'Not sent · Enter tries again, Esc drops it'; return; }
    if (a && attach === a) dropAttach();
    if (target !== sel || mode !== m || input.value.trim() !== text) return;
    input.value = ''; mode = null; input.dataset.editing = ''; drawMode();
  });
  $('#chBarX').addEventListener('click', () => setMode(null));

  // ---- hubs: joining, hosting, inviting ----
  async function join() {
    const field = $('#chCode'), button = $('#chJoin'), code = field.value.trim();
    if (button.disabled) return;
    if (!code) { field.focus(); return; }
    button.disabled = field.disabled = true; button.textContent = 'Joining…';
    const r = await call('join', code);
    button.disabled = field.disabled = false; button.textContent = 'Join';
    if (r.error) { toast(r.error); field.focus(); field.select(); return; }
    field.value = '';
    roomPane('chat');
    if (r.watching) return;       // an old watch-together code: joined their video, no hub
    sel = { hub: r.id, ch: 0 }; keep(); refresh();
  }
  $('#chJoin').addEventListener('click', join);
  $('#chCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  // Host / Stop hosting, at the bottom: starts this PC's hub and goes online in it (making one the first time).
  function drawHostBtn() {
    const b = $('#chHost'), start = !!info.canHost;
    b.className = 'btn hostBtn ' + (start ? 'start' : 'stop');
    b.title = start ? (info.hostName ? `Start ${info.hostName} and go online in it. Friends can join while it runs.` : 'Make a room of your own: channels to chat in and a place to watch together. It runs in your Drift.')
      : 'Stop your room for everyone. Its invites still work when you host again.';
    b.replaceChildren(icon(start ? 'play' : 'stop'), start ? 'Host' : 'Stop hosting');
    const clr = $('#shClearLogs');
    if (clr) clr.disabled = start;
  }
  $('#shClearLogs').addEventListener('click', async () => {
    if (!(await ask({ title: 'Clear chat logs?', note: 'Deletes all saved messages and pictures in your hosted room for everyone. Channels and members stay.', yes: 'Clear logs' }))) return;
    const r = await call('clearHistory');
    toast(r.error || 'Chat logs cleared.');
  });
  $('#chHost').addEventListener('click', async () => {
    if (!info.canHost) {
      const mine = info.hubs.find((y) => y.mine), others = mine ? mine.members.filter((p) => p.online && p.id !== info.me.id).length : 0;
      if (others && !(await ask({ title: 'Stop hosting?', note: `${others === 1 ? 'The 1 person' : `The ${others} people`} here will be disconnected.`, yes: 'Stop hosting' }))) return;
      const r = await call('unhost'); if (r.error) toast(r.error);
      refresh(); return;
    }
    const r = await call('host', '');
    if (r.error) { toast(r.error); return; }
    if (r.hosting) { roomPane('chat'); sel = { hub: r.hosting.id, ch: 0 }; keep(); }
    refresh();
  });
  async function invite(x) {
    const r = await call('invite', x.id);
    toast(r.error || 'Invite copied. Friends can paste it in the Rooms tab for 7 days.');
  }
  async function withdraw(x) {
    if (!(await ask({ title: 'Withdraw every invite?', note: 'Every invite code made so far stops working. People already in the room stay.', yes: 'Withdraw invites' }))) return;
    const r = await call('withdrawInvites', x.id);
    toast(r.error || 'Every invite so far has stopped working.');
  }
  async function removePerson(x, p) {
    if (!(await ask({ title: `Remove ${p.name} from ${x.name}?`, note: 'They\'re disconnected now and can\'t come back, even with a new invite.', yes: 'Remove' }))) return;
    const r = await call('removeMember', x.id, p.id);
    if (r.error) toast(r.error);
  }
  // + New channel turns into a box for the name, in its place. Enter makes it; Escape or clicking away turns it back.
  // The box is kept across drawSide (which draws the list again whenever anything changes) so typing isn't lost.
  let newChan = null;       // { hub, input }
  function makeChannel(x) {
    const input = h('input.chNew', { type: 'search', placeholder: 'channel-name', maxlength: '32', spellcheck: 'false' });
    const done = () => { if (newChan && newChan.input === input) { newChan = null; drawSide(); } };
    input.addEventListener('keydown', async (e) => {
      if (e.key === 'Escape') { e.preventDefault(); done(); return; }
      if (e.key !== 'Enter' || !input.value.trim()) return;
      const r = await call('channel', x.id, input.value);
      if (r.error) { toast(r.error); return; }
      done(); pick(x.id, r.ch);
    });
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) done(); }, 0));       // (not when drawSide put it back)
    newChan = { hub: x.id, input };
    drawSide(); input.focus();
  }

  // ---- seeing the tab: what's showing counts as read, and flushes any Hub DOM updates deferred while closed ----
  const onHubVis = () => {
    if (hubTabVisible() && hubDirty) {
      hubDirty = false;
      drawSide(); drawBanner(); drawLook(); drawLives(); drawHead(); drawList(); drawTyping(); drawMe();
    }
    if (looking() && follow && sel.ch && hubNow()?.status === 'connected' && unread.delete(keyOf(sel.hub, sel.ch))) drawSide();
  };
  const markRead = onHubVis;
  for (const mq of [narrow, compact]) mq.addEventListener('change', () => { roomPane('chat'); onHubVis(); });
  list.addEventListener('scroll', () => {
    if (!looking() || !list.clientHeight) return;
    follow = nearEnd();
    if (follow && unread.has(keyOf(sel.hub, sel.ch))) markRead();
  });
  // Keep the latest message visible as the composer grows or the panel changes size.
  new ResizeObserver(() => {
    if (looking() && follow && hubNow()?.status === 'connected') list.scrollTop = list.scrollHeight;
  }).observe(list);
  new MutationObserver(onHubVis).observe($('section[data-tab="hub"]'), { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(onHubVis).observe($('#panel'), { attributes: true, attributeFilter: ['class'] });
  for (const dialog of document.querySelectorAll('#settingsDialog, #jumpDialog')) dialog.addEventListener('close', onHubVis);

  // ---- options (name, control, quality...) take the chat's place while open ----
  // Help (forwarding ports for friends elsewhere) takes it the same way, filled in with this PC's own address and ports
  const opts = (on) => { roomPane('chat'); $('#chat').classList.toggle('opts', on); if (on) { $('#chat').classList.remove('help', 'look'); syncMePreview(); } else markRead(); };
  $('#shOptsBtn').addEventListener('click', () => opts(!$('#chat').classList.contains('opts')));
  $('#shOptsDone').addEventListener('click', () => opts(false));
  let shareSet = {};
  const helpVals = () => {
    const ip = p2p.lan || '', hub = (info.hosting && info.hosting.port) || 47900;
    return { ip, router: /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip.replace(/\.\d+$/, '.1') : '192.168.1.1', share: (p2p.role === 'host' && p2p.port) || shareSet.port || 47800,
      hub, voice: (info.hosting && info.hosting.voicePort) || hub };
  };
  const drawHelp = () => {
    if (!$('#chat').classList.contains('help')) return;
    const v = helpVals();
    document.querySelectorAll('.hlIp').forEach((e) => { e.textContent = v.ip || "this PC's address (see Settings → Network & internet in Windows)"; });
    $('.hlRouter').textContent = v.router; $('.hlShare').textContent = v.share; $('.hlHub').textContent = v.hub; $('.hlVoice').textContent = v.voice;
    document.querySelectorAll('.hlCopy').forEach((b) => { b.hidden = !v.ip; });
  };
  const help = (on) => { roomPane('chat'); $('#chat').classList.toggle('help', on); if (on) { $('#chat').classList.remove('opts', 'look'); drawHelp(); $('#shHelp').scrollTop = 0; } else markRead(); };
  $('#shHelpBtn').addEventListener('click', () => help(!$('#chat').classList.contains('help')));
  $('#shHelpDone').addEventListener('click', () => help(false));
  document.querySelectorAll('.hlCopy').forEach((b) => b.addEventListener('click', () => {
    navigator.clipboard.writeText(helpVals().ip).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }, () => {});
  }));
  api.on('state', (s) => {
    surfUrl = s.web?.url || '';
    const was = p2p.role;
    p2p = s.p2p || { role: 'off' };
    const curWas = shareSet.cursor, logsWere = shareSet.keepLogs;
    shareSet = s.share || {}; drawHelp();
    if (logsWere !== shareSet.keepLogs) drawHead();
    if (shareSet.cursor !== curWas) drawCall();
    overlaySetting = (s.share && s.share.overlay) || 'all';
    const vs = JSON.stringify(s.voice || {});
    if (vs !== voiceKey) { voiceKey = vs; voiceSet = s.voice || {}; drawVoiceOpts(); drawSide(); drawCall(); }
    if (s.sfx) {
      const sk = JSON.stringify(s.sfx);
      if (sk !== sfxKey) { sfxKey = sk; sfxSet = s.sfx; drawSfxOpts(); }
    }
    const gk = (s.gif && s.gif.key) || '';
    if (gk !== gifKey) { gifKey = gk; if (document.activeElement !== $('#gifKey')) $('#gifKey').value = gk; if (pickOpen && pickOpen.kind === 'gif') drawGif().focus(); }
    if (p2p.role !== 'guest') joined = '';
    if (p2p.role === 'off' && was !== 'off') { coList.replaceChildren(); closeCompose(); }       // the session is over: so is its chat over the video
    if (was !== p2p.role) drawLives();
    const pk = JSON.stringify([p2p.role, p2p.host, (p2p.peers || []).length]);
    if (pk !== p2pKey) { p2pKey = pk; drawCall(); }
    bcViewHub = s.bcView ? s.bcView.hub : '';
    const on = s.bcView ? s.bcView.tiles.filter((t) => t.live) : [];       // the broadcasts playing in the Broadcast scene
    const bv = on.length ? { ids: on.map((t) => t.bc), who: on.map((t) => t.who) } : null;
    const bvk = bv ? JSON.stringify(bv) : '';
    if (bvk !== bcViewKey) { bcViewKey = bvk; bcViewS = bv; drawCall(); }
  });
  let p2pKey = '', bcViewHub = '', voiceKey = '', sfxKey = '', bcViewKey = '';

  // ---- your picture & status (Options) ----
  let cardStyle = {};
  function previewStyle() {
    const hero = $('#meHero');
    styleCard(hero, info.me, cardStyle);
    hero.querySelector('.ccAchievement')?.remove();
    if (cardStyle.badge) hero.querySelector('.chMePreviewRow').after(achievementTitle(cardStyle.badge));
    const select = $('#cardAchievement'), titles = info.me.titles || [];
    const ids = titles.map(t => t.id).join(',');
    if (select.dataset.ids !== ids) {
      select.replaceChildren(new Option('No title', ''), ...titles.map(t => new Option(t.name, t.id)));
      select.dataset.ids = ids;
    }
    select.value = cardStyle.badge?.id || '';
    const picker = $('#cardScenes');
    $('.chMe .cardControls').style.setProperty('--pc', hero.style.getPropertyValue('--pc'));
    for (const btn of picker.children) btn.setAttribute('aria-pressed', String(btn.dataset.scene === hero.dataset.scene));
    for (const btn of $('#cardDetails').querySelectorAll('button')) {
      btn.setAttribute('aria-pressed', String(hero.dataset[btn.dataset.key] === btn.value));
    }
    if (document.activeElement !== $('#cardTitle')) $('#cardTitle').value = cardStyle.title || '';
    $('#cardMotion').checked = !!cardStyle.motion;
    $('#cardAuto').setAttribute('aria-pressed', String(!cardStyle.tint));
    $('#cardTint').value = cardStyle.tint || info.me.accent || '#86aaff';
  }
  async function saveStyle(change) {
    cardStyle = { scene: 'cosmos', ...cardStyle, ...change };
    previewStyle();
    const result = await call('flair', { card: cardStyle });
    if (result.error) { toast(result.error); cardStyle = info.me.card || {}; previewStyle(); }
  }
  for (const scene of scenes) {
    $('#cardScenes').append(h('button', { type: 'button', 'data-scene': scene, onclick: () => saveStyle({ scene }) },
      h('span.ccStrip', { 'aria-hidden': 'true' }, h('i')), titleCase(scene)));
  }
  function detailControls(target, change) {
    for (const [key, choices] of Object.entries(cardChoices)) {
      const group = h('div.cardOptions', { role: 'group', 'aria-label': titleCase(key) });
      for (const value of choices) {
        group.append(h('button', { type: 'button', 'data-key': key, value, title: titleCase(value),
          'aria-label': titleCase(value), onclick: () => change({ [key]: value }) },
          key === 'crest' ? crestIcon(value) : [h('span.cardSample'), titleCase(value)]));
      }
      target.append(h('div.cardTools', {}, h('strong', {}, titleCase(key)), group));
    }
  }
  detailControls($('#cardDetails'), saveStyle);
  detailControls($('#lkDetails'), look => lookSet({ look }));
  let roomUndo;
  $('#lkShuffle').onclick = () => {
    const x = lookHub();
    if (!x) return;
    const look = {}, previous = {};
    for (const [key, choices] of Object.entries(cardChoices)) {
      previous[key] = x.look[key];
      const options = choices.filter(v => v !== previous[key]);
      look[key] = options[Math.floor(Math.random() * options.length)];
    }
    roomUndo = { id: x.id, look: previous };
    lookSet({ look });
  };
  $('#lkUndo').onclick = () => {
    if (roomUndo && roomUndo.id === lookHub()?.id) {
      lookSet({ look: roomUndo.look });
      roomUndo = null;
    }
  };
  let beforeShuffle;
  $('#cardShuffle').addEventListener('click', () => {
    const random = values => values[Math.floor(Math.random() * values.length)];
    const hero = $('#meHero');
    beforeShuffle = { scene: hero.dataset.scene };
    const next = { scene: random(scenes.filter(s => s !== hero.dataset.scene)) };
    for (const [key, choices] of Object.entries(cardChoices)) {
      beforeShuffle[key] = hero.dataset[key];
      next[key] = random(choices);
    }
    $('#cardUndo').hidden = false;
    saveStyle(next);
  });
  $('#cardUndo').addEventListener('click', () => {
    $('#cardUndo').hidden = true;
    saveStyle(beforeShuffle);
  });
  $('#cardAchievement').addEventListener('change', e => {
    saveStyle({ badge: info.me.titles?.find(t => t.id === e.target.value) || null });
  });
  $('#cardTitle').addEventListener('input', e => styleCard($('#meHero'), info.me, { ...cardStyle, title: e.target.value }));
  $('#cardTitle').addEventListener('change', e => saveStyle({ title: e.target.value.trim() }));
  $('#cardTitle').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('#cardMotion').addEventListener('change', e => saveStyle({ motion: e.target.checked }));
  $('#cardAuto').addEventListener('click', () => saveStyle({ tint: '' }));
  $('#cardTint').addEventListener('input', e => styleCard($('#meHero'), info.me, { ...cardStyle, tint: e.target.value }));
  $('#cardTint').addEventListener('change', e => saveStyle({ tint: e.target.value }));
  function syncMePreview() {
    const nm = ($('#shName').value || info.me.name || 'You').trim();
    const st = $('#meStatus').value.trim();
    $('#mePreviewName').textContent = nm || 'You';
    const stEl = $('#mePreviewStatus');
    stEl.textContent = st || 'No status set';
    stEl.classList.toggle('empty', !st);
    $('#shNameCount').textContent = $('#shName').value ? `${$('#shName').value.length}/24` : 'Default';
    $('#meStatusCount').textContent = `${$('#meStatus').value.length}/60`;
    $('#meStatusClear').hidden = !$('#meStatus').value;
  }
  function drawMe() {
    if (!info.me.accent && !accentAsked) {       // (the panel says its accent when it changes; one said before chat was up is said again here)
      accentAsked = true;
      const a = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      if (/^#[0-9a-f]{6}$/i.test(a)) call('flair', { accent: a });
    }
    if (!hubTabVisible()) { hubDirty = true; return; }
    cardStyle = info.me.card || {};
    previewStyle();
    $('#meHero .ccBalances')?.remove();
    const balances = cardBalances(info.me.balances);
    if (balances) $('#mePreviewStatus').after(balances);
    $('#meFace').replaceChildren(face(null, info.me.id, '.big'));
    $('#meFaceDrop').style.display = info.me.av ? '' : 'none';
    if (document.activeElement !== $('#meStatus')) $('#meStatus').value = info.me.status || '';
    syncMePreview();
  }
  let accentAsked = false;
  // your line on your card in friends' hub bars
  $('#shName').addEventListener('input', syncMePreview);
  $('#meStatus').addEventListener('input', syncMePreview);
  $('#meStatus').addEventListener('change', (e) => call('flair', { status: e.target.value }).then((r) => { if (r.error) toast(r.error); else { e.target.value = r.status || ''; syncMePreview(); } }));
  $('#meStatus').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('#meStatusClear').addEventListener('click', () => {
    $('#meStatus').value = '';
    syncMePreview();
    call('flair', { status: '' }).then((r) => { if (r.error) toast(r.error); });
    $('#meStatus').focus();
  });
  $('#meFacePick').addEventListener('click', () => $('#meFaceFile').click());
  $('#meFaceAvatar').addEventListener('click', () => $('#meFaceFile').click());
  $('#meFaceDrop').addEventListener('click', () => call('setAvatar', '').then((r) => r.error && toast(r.error)));
  // Interactive circular avatar cropper: drag to pan, wheel/slider to zoom, saved as a clean WebP.
  const CROP_SIZE = 260, CROP_R = 112, CROP_D = CROP_R * 2;
  let crop = null;       // { bmp, base, zoom, ox, oy, drag }
  const cropEl = $('#meCrop'), cropCv = $('#meCropCanvas'), cropRange = $('#meCropRange'), cropStage = cropCv.parentElement;
  function cropClamp() {
    if (!crop) return;
    const s = crop.base * crop.zoom;
    const maxX = Math.max(0, (crop.bmp.width * s - CROP_D) / 2);
    const maxY = Math.max(0, (crop.bmp.height * s - CROP_D) / 2);
    crop.ox = Math.max(-maxX, Math.min(maxX, crop.ox));
    crop.oy = Math.max(-maxY, Math.min(maxY, crop.oy));
  }
  function cropDraw() {
    if (!crop) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(CROP_SIZE * dpr);
    if (cropCv.width !== px || cropCv.height !== px) { cropCv.width = cropCv.height = px; }
    const g = cropCv.getContext('2d');
    g.save();
    g.scale(dpr, dpr);
    g.clearRect(0, 0, CROP_SIZE, CROP_SIZE);
    const s = crop.base * crop.zoom, w = crop.bmp.width * s, hh = crop.bmp.height * s;
    g.imageSmoothingQuality = 'high';
    if (crop.roomId) {
      const preview = $('#roomCropPreview'), ctx = preview.getContext('2d');
      crop.banner = bannerRect(crop.bmp.width, crop.bmp.height, crop.zoom,
        crop.bmp.width / 2 - crop.ox / s, crop.bmp.height / 2 - crop.oy / s);
      ctx.clearRect(0, 0, preview.width, preview.height);
      ctx.drawImage(crop.bmp, ...crop.banner, 0, 0, preview.width, preview.height);
    }
    g.drawImage(crop.preview || crop.bmp, (CROP_SIZE - w) / 2 + crop.ox, (CROP_SIZE - hh) / 2 + crop.oy, w, hh);
    g.fillStyle = 'rgba(8, 10, 16, 0.66)';
    g.beginPath();
    g.rect(0, 0, CROP_SIZE, CROP_SIZE);
    g.arc(CROP_SIZE / 2, CROP_SIZE / 2, CROP_R, 0, Math.PI * 2);
    g.fill('evenodd');
    g.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(CROP_SIZE / 2, CROP_SIZE / 2, CROP_R, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }
  function cropSyncRange(z) {
    cropRange.value = z.toFixed(2);
    cropRange.style.setProperty('--fill', (((z - 1) / 3) * 100).toFixed(2) + '%');
  }
  function cropSetZoom(next) {
    if (!crop) return;
    const z = Math.max(1, Math.min(4, +next || 1));
    const ratio = z / crop.zoom;
    crop.zoom = z;
    crop.ox *= ratio;
    crop.oy *= ratio;
    cropClamp();
    cropSyncRange(z);
    cropDraw();
  }
  function cropClose() {
    if (crop) { crop.animation?.close(); crop.bmp.close(); crop = null; }
    $('#meCropSave').disabled = false;
    cropStage.classList.remove('drag');
    cropEl.hidden = true;
  }
  async function uploadAvatar(f, roomId = '') {
    if (!f) return;
    let bmp, animation;
    try {
      if (!roomId) animation = await window.driftAvatar.open(f);
      bmp = await createImageBitmap(f);
    } catch (err) {
      animation?.close();
      toast(err.message.startsWith('Choose a ') ? err.message : 'Couldn’t open that picture. Try a GIF, PNG or JPEG.');
      return;
    }
    cropClose();
    $('#roomCropPreview').hidden = !roomId;
    $('#meCropTitle').textContent = roomId ? 'Adjust room artwork' : animation ? 'Adjust animated profile photo' : 'Adjust profile photo';
    $('#meCropSave').textContent = roomId ? 'Save artwork' : 'Save photo';
    crop = { bmp, animation, roomId, base: CROP_D / Math.min(bmp.width, bmp.height), zoom: 1, ox: 0, oy: 0, drag: null };
    if (animation) {
      const failed = () => {
        if (crop?.animation !== animation) return;
        cropClose();
        toast('Couldn’t play that GIF. Try another animation.');
      };
      animation.play(frame => { crop.preview = frame; cropDraw(); }, failed).catch(failed);
    }
    cropSyncRange(1);
    cropEl.hidden = false;
    cropDraw();
    $('#meCropSave').focus();
  }
  cropCv.addEventListener('pointerdown', (e) => {
    if (!crop) return;
    crop.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: crop.ox, oy: crop.oy };
    cropStage.classList.add('drag');
    cropCv.setPointerCapture(e.pointerId);
  });
  cropCv.addEventListener('pointermove', (e) => {
    if (!crop || !crop.drag || crop.drag.id !== e.pointerId) return;
    crop.ox = crop.drag.ox + (e.clientX - crop.drag.x);
    crop.oy = crop.drag.oy + (e.clientY - crop.drag.y);
    cropClamp();
    cropDraw();
  });
  const cropEndDrag = (e) => {
    if (!crop || !crop.drag || crop.drag.id !== e.pointerId) return;
    crop.drag = null;
    cropStage.classList.remove('drag');
  };
  cropCv.addEventListener('pointerup', cropEndDrag);
  cropCv.addEventListener('pointercancel', cropEndDrag);
  cropStage.addEventListener('wheel', (e) => {
    if (!crop) return;
    e.preventDefault();
    cropSetZoom(crop.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12));
  }, { passive: false });
  cropRange.addEventListener('input', () => cropSetZoom(cropRange.value));
  $('#meCropReset').addEventListener('click', () => { if (!crop) return; crop.zoom = 1; crop.ox = 0; crop.oy = 0; cropSyncRange(1); cropDraw(); });
  $('#meCropCancel').addEventListener('click', cropClose);
  $('#meCropClose').addEventListener('click', cropClose);
  cropEl.addEventListener('click', (e) => { if (e.target === cropEl) cropClose(); });
  document.addEventListener('keydown', (e) => { if (!cropEl.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cropClose(); } }, true);
  $('#meCropSave').addEventListener('click', async () => {
    if (!crop) return;
    const { bmp, base, zoom, ox, oy } = crop, s = base * zoom;
    const sx = (bmp.width / 2) - (CROP_R + ox) / s;
    const sy = (bmp.height / 2) - (CROP_R + oy) / s;
    const sw = CROP_D / s;
    if (crop.animation) {
      const current = crop;
      $('#meCropSave').disabled = true;
      $('#meCropSave').textContent = 'Saving GIF…';
      try {
        const data = await current.animation.save(sx, sy, sw);
        if (current !== crop) return;
        cropClose();
        const r = await call('setAvatar', data);
        toast(r.error || 'Animated profile picture saved.');
      } catch {
        if (current !== crop) return;
        cropClose();
        toast('Couldn’t save this animation. Try a shorter or smaller GIF.');
      }
      return;
    }
    const cv = document.createElement('canvas'), g = cv.getContext('2d');
    let data = '';
    for (const [px, q] of [[128, 0.85], [128, 0.7], [96, 0.7], [96, 0.5], [64, 0.6]]) {
      cv.width = cv.height = px;
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, sx, sy, sw, sw, 0, 0, px, px);
      data = cv.toDataURL('image/webp', q);
      if (data.length <= 13500) break;
    }
    const roomId = crop.roomId;
    const banner = roomId && bannerStrip(bmp, crop.banner);
    if (roomId && !banner) return toast('Try a simpler image for this room.');
    cropClose();
    if (roomId) {
      if (lookHub()?.id !== roomId) return toast('Return to the original room to change its picture.');
      const x = lookHub();
      if (await lookSet({ picture: data, banner })) presetSet(x, '', '');
      return;
    }
    const r = await call('setAvatar', data);
    toast(r.error || 'Your picture is set. Friends see it in every room you\'re in.');
  });
  $('#meFaceFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    uploadAvatar(f);
  });
  $('#meHero').addEventListener('dragover', (e) => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); $('#meHero').classList.add('dropping'); }
  });
  $('#meHero').addEventListener('dragleave', (e) => {
    if (!$('#meHero').contains(e.relatedTarget)) $('#meHero').classList.remove('dropping');
  });
  $('#meHero').addEventListener('drop', (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault(); e.stopPropagation();
    $('#meHero').classList.remove('dropping');
    const f = e.dataTransfer.files[0];
    if (f) uploadAvatar(f);
  });

  // ---- does this PC have a microphone? Hubs show who hasn't, and their messages go over the video ----
  async function checkMic() { try { const d = await navigator.mediaDevices.enumerateDevices(); call('mic', d.some((x) => x.kind === 'audioinput')); } catch { /* can't tell */ } }
  checkMic();
  if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', checkMic);

  // ---- chat over what you're watching: a video together, the hub's Surf stream, or a broadcast ----
  // Messages from that hub show in a corner of the screen main.js picks (the one showing it) and fade after a while. Enter
  // opens a box to answer in, without opening the panel. Which messages: all of them (the setting's default), or only from
  // people you can't hear: someone counts as heard only while you're connected to them in the hub's voice room and they
  // pressed Talk with a working microphone, so what they type stays in the tab (they can just say it).
  let overlaySetting = 'all', coTarget = null, coTyped = 0;
  const co = $('#chatOverlay'), coList = $('#coList'), coInput = $('#coInput');
  const canBeHeard = (x, id) => {
    const v = vEntry(x, id), c = info.call;
    // The local microphone is in the voice roster, never in its own list of remote peers.
    return !!(v?.listen && v.talk && v.mic && c && c.hub === x.id && (id === info.me.id || c.peers?.includes(id)));
  };
  const coFade = (row, ms) => { clearTimeout(row.fadeT); row.classList.remove('old'); row.fadeT = setTimeout(() => row.classList.add('old'), ms); };
  function overlayShow(x, msg, ms = 12000) {
    if (msg.id && [...coList.children].some((r) => r.dataset.id === String(msg.id))) return;       // (already in the log)
    const c = x && x.channels.find((y) => y.id === msg.ch);
    const row = h('div.coMsg', { 'data-id': msg.id || '' }, face(x, msg.from, '.co'),
      h('div.coBody', {}, h('b.coName', {}, nameOf(x, msg.from)), x && x.channels.length > 1 && c ? h('em', {}, '#' + c.name) : null, msg.text ? h('span.coText', {}, render(msg.text)) : null, msg.file && x ? pic(x, msg.file, 240, 160) : msg.offer ? h('span.coText', {}, `📄 ${msg.offer.name}`) : null));
    coList.append(row);
    while (coList.children.length > 8) coList.firstChild.remove();
    coFade(row, ms);
    co.dispatchEvent(new CustomEvent('catperk', { detail: msg.text || '' }));       // the cats look over at it (app.js)
  }
  // The quick box written in while not watching anything of that hub's: the channel's last few messages show above it while
  // it's open, and for a while after sending (with what comes into that channel meanwhile), then fade like the rest.
  let coLog = null;       // { hub, ch, until }: the channel whose log is up over the screen
  const COLOG_MS = 10000;
  const coLogOn = (hub, ch) => !!coLog && coLog.hub === hub && coLog.ch === ch && (co.classList.contains('typing') || Date.now() < coLog.until);
  async function coLogFill(hub, ch) {
    coLog = { hub, ch, until: 0 };
    coList.replaceChildren();
    const x = info.hubs.find((y) => y.id === hub), got = cache.get(keyOf(hub, ch));
    const msgs = got && got.msgs.length ? got.msgs : ((await call('history', hub, ch, { limit: 8 })).msgs || []);
    if (!coLogOn(hub, ch)) return;       // (closed, or moved on, while it loaded)
    for (const m of msgs.slice(-8)) overlayShow(x, m, COLOG_MS);
  }
  function coLinger() {       // after sending: the log stays up a while, then fades
    if (coLog) coLog.until = Date.now() + COLOG_MS;
    for (const r of coList.children) coFade(r, COLOG_MS);
  }
  // The hub the quick box writes to: that of what you're watching (a video together, a broadcast), else your active hub (the
  // one whose voice room you're in, or that's open in the Hub tab), else any hub you're online in. '' when you're in none.
  const upHub = (id) => !!id && info.hubs.some((y) => y.id === id && y.status === 'connected' && y.channels.length);
  const watchHub = () => [p2p.chatHub, document.body.classList.contains('bc') && bcViewHub].find(upHub) || '';
  const composeHub = () => watchHub() || [activeHubId(), sel.hub].find(upHub) || (info.hubs.find((y) => upHub(y.id)) || {}).id || '';
  // the channel last open in each hub, so the box writes where you were (the hub open in the tab: its open channel)
  let lastCh = {};
  try { lastCh = JSON.parse(localStorage.getItem('chatLastCh') || '{}') || {}; } catch { /* first time */ }
  const noteCh = (hub, ch) => { if (!hub || !ch || lastCh[hub] === ch) return; lastCh[hub] = ch; try { localStorage.setItem('chatLastCh', JSON.stringify(lastCh)); } catch { /* fine */ } };
  function openCompose() {
    const x = info.hubs.find((y) => y.id === composeHub());
    if (!x || x.status !== 'connected' || !x.channels.length) return false;
    const ch = roomChannel(x).id;
    coTarget = { hub: x.id, ch, over: !!watchHub() };
    const several = info.hubs.filter((y) => upHub(y.id)).length > 1;
    $('#coWhere').textContent = (several ? (x.name || 'Room') + ' · ' : '') + '#' + x.channels.find((c) => c.id === ch).name;
    coInput.placeholder = 'Say something · Enter sends, Esc closes';
    co.classList.add('typing'); coInput.focus();
    if (coTarget.over) coLog = null;
    else if (!coLogOn(x.id, ch)) coLogFill(x.id, ch);
    return true;
  }
  function closeCompose() { co.classList.remove('typing'); coTarget = null; if (document.activeElement === coInput) coInput.blur(); }
  // Enter, while online in a hub and nothing else is using the key: Drift's window has the keyboard, and it's not in a text box,
  // a list or a web page (a button only counts while it's been reached with the keyboard: one just clicked doesn't, nor does a
  // slider, a tick box or a list of choices just used with the mouse, since Enter does nothing to them). With the Hub tab open
  // that's its own message box; anywhere else, the quick box over the screen. Over a Surf page the page is asked first (web.js
  // "Enter"): it keeps Enter while it has a text box selected, and otherwise main.js opens the box with 'chat-quick' (app.js).
  // The chat button over Surf shows while the mouse moves and for 2.5 s after. Over a web page this window doesn't see the mouse,
  // so main.js says when it moves (pointer-moved).
  let coWakeT = 0, coWakeAt = 0;
  const coWake = () => {
    if (!document.body.classList.contains('surfing') || !document.body.classList.contains('inHub')) return;
    const now = performance.now();
    if (now - coWakeAt < 250 && document.body.classList.contains('coAwake')) return;
    coWakeAt = now;
    document.body.classList.add('coAwake'); clearTimeout(coWakeT);
    coWakeT = setTimeout(() => document.body.classList.remove('coAwake'), 2500);
  };
  // Surf's webview receives its own mouse events. The main process reports the
  // same left-edge approach without putting a hit target over the page.
  const rail = $('#callBar'), railPin = $('#roomPin');
  let railTimer;
  function wakeRoomBar(x) {
    if (!rail.classList.contains('on') || !(x >= 0)) return;
    const surfing = document.body.classList.contains('surfing');
    if (surfing ? x >= 4 : !document.body.classList.contains('bcfull') || x >= 80) return;
    rail.classList.add('peek');
    clearTimeout(railTimer);
    // Allow time to cross the gap to the bar. Hover keeps it open after that.
    railTimer = setTimeout(() => rail.classList.remove('peek'), surfing ? 1000 : 3500);
  }
  railPin.onclick = () => {
    const keep = rail.classList.toggle('keep');
    railPin.setAttribute('aria-pressed', String(keep));
    railPin.title = keep ? 'Unpin the room bar' : 'Keep the room bar visible';
  };
  addEventListener('mousemove', e => {
    coWake();
    wakeRoomBar(e.clientX);
  }, { passive: true });
  api.on('cmd', c => {
    if (c?.type !== 'pointer-moved') return;
    coWake();
    wakeRoomBar(c.clientX);
  });
  const enterFree = () => {
    const a = document.activeElement;
    if (!a || a === document.body || a.classList.contains('bcVid')) return true;
    if (a.closest('#chPick')) return false;
    if (a.closest('#panel') && !$('#panel').classList.contains('show')) return true;       // left in the panel as it went away: nobody can see it
    if (a.tagName === 'INPUT' && /^(range|checkbox|radio)$/.test(a.type)) return true;       // (Enter does nothing to these, however they were reached)
    return ['BUTTON', 'A', 'SELECT'].includes(a.tagName) && !a.matches(':focus-visible');
  };
  addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.defaultPrevented || e.repeat || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    if (!enterFree() || $('#confirm').classList.contains('on') || document.querySelector('.chLight')) return;
    if (looking() && !input.disabled) { e.preventDefault(); input.focus(); return; }
    if (openCompose()) e.preventDefault();
  });
  coInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') { e.preventDefault(); coInput.value = ''; closeCompose(); return; }
    if (e.key !== 'Enter') { if (coTarget && Date.now() - coTyped > 2500) { coTyped = Date.now(); call('typing', coTarget.hub, coTarget.ch); } return; }
    e.preventDefault();
    const text = coInput.value.trim();
    if (!text || !coTarget) { closeCompose(); return; }
    const t = coTarget, r = await call('send', t.hub, t.ch, text);
    if (r.error) { toast(r.error); return; }
    coInput.value = ''; closeCompose();
    if (!t.over && r.msg) overlayShow(info.hubs.find((y) => y.id === t.hub), r.msg);       // (not over anything of that hub's, main.js doesn't send it back here)
    coLinger();
  });
  // A vote to change what's on (main.js "media stream"; the hub counts it): a card over the video on every screen, for
  // everyone online in the hub, until they vote or it's decided. The asker sees how it's going and can call it off.
  let voteTick = 0, voteKey = '';
  const voteBox = $('#coVote');
  function drawVote() {
    clearTimeout(voteTick);
    const x = info.hubs.find((y) => y.status === 'connected' && y.vote), v = x && x.vote, me = info.me.id;
    if (!v) { voteKey = ''; voteBox.hidden = true; voteBox.replaceChildren(); return; }
    const self = v.from === me, said = v.yes.includes(me) ? 'yes' : v.no.includes(me) ? 'no' : '', need = Math.floor(v.voters.length / 2) + 1;
    const left = Math.max(0, Math.ceil((v.at + v.ms - Date.now()) / 1000));
    const vk = `${x.id}|${v.id}|${v.yes.length}|${need}|${said}|${v.voters.includes(me)}`;
    if (vk === voteKey && !voteBox.hidden) {
      const cnt = voteBox.querySelector('.coVoteCount');
      if (cnt) cnt.textContent = `${v.yes.length}/${need} · ${left}s`;
      if (left > 0) voteTick = setTimeout(drawVote, 1000);
      return;
    }
    voteKey = vk;
    const vote = (yes) => call('mediaVote', x.id, v.id, yes).then((r) => r.error && toast(r.error));
    voteBox.hidden = false;
    // One row: who wants what, the tally and time left, and the buttons; a thin line along the bottom fills with yes votes.
    voteBox.replaceChildren(...[face(x, v.from, '.co.small'),
      h('div.coVoteText', { title: `${self ? 'You' : nameOf(x, v.from)} asked to put on ${v.title || 'something else'}. ${v.yes.length} of ${need} needed to switch.` },
        self ? 'You asked for ' : [h('b', {}, nameOf(x, v.from)), ' wants '], h('b', {}, v.title || 'something else')),
      h('span.coVoteCount', {}, `${v.yes.length}/${need} · ${left}s`),
      self ? h('button.btn.ghost', { onclick: () => call('mediaCancel', x.id, v.id) }, 'Cancel')
        : !v.voters.includes(me) ? null
        : [true, false].map((yes) => {       // both stay, so a vote can be changed; the one picked is lit (before voting, Switch is)
          const lit = said ? said === (yes ? 'yes' : 'no') : yes;
          return h(`button.btn.${lit ? 'primary' : 'ghost'}`, { title: yes ? 'Switch to it' : 'Keep watching what\'s on', onclick: () => vote(yes) }, (yes ? 'Switch' : 'Keep') + (said && lit ? ' ✓' : ''));
        }),
      h('div.coVoteBar', {}, h('i', { style: `width: ${Math.min(100, Math.round((v.yes.length / need) * 100))}%` }))].flat().filter(Boolean));       // (replaceChildren doesn't flatten, as h() does)
    if (left > 0) voteTick = setTimeout(drawVote, 1000);
  }
  coInput.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== coInput) co.classList.remove('typing'); }, 100));
  // The overlay (chat and the cat) always shows, sitting on the UI: on top of the panel (or its bar) while that shows,
  // at its left end; otherwise down in the corner. Moving, it fades out and back in, and the cat lands somewhere new
  // along that edge (the chat stays at the left). (Measured from the panel's size, not where it is drawn: it slides in.)
  const panelEl = $('#panel');
  let coAt = '', coMove = 0, coPanel = '';
  const lift = () => {
    const on = panelEl.classList.contains('show');
    const at = on ? `${innerHeight - panelEl.offsetTop}px|${Math.round(innerWidth / 2 - panelEl.offsetWidth / 2 + 22)}px` : '|';
    if (at === coAt) return;
    coAt = at; co.classList.add('moving'); clearTimeout(coMove);
    const pState = on + '/' + panelEl.classList.contains('open');
    if (pState !== coPanel) { coPanel = pState; co.dispatchEvent(new Event('catshoo')); }       // the panel under the cats opened or closed, not just resized (app.js)
    coMove = setTimeout(() => {
      [co.style.bottom, co.style.left] = coAt.split('|');
      co.dispatchEvent(new Event('catmove'));       // the cats land somewhere new along this edge (scatterCats in app.js)
      co.classList.remove('moving');
    }, 220);
  };
  new MutationObserver(lift).observe(panelEl, { attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(lift).observe(panelEl);
  addEventListener('resize', lift);

  // Presence toast: a friend in one of your rooms (or a friend's room itself) just came online.
  function onOnlineToast(c) {
    const wrap = $('#onlineToasts');
    if (!wrap) return;
    const x = info.hubs.find((y) => y.id === c.hub);
    const title = c.roomOnline ? (c.hubName || 'Room') : ((c.member && c.member.name) || 'Someone');
    const sub = c.roomOnline ? 'Room is back online' : `Came online · ${c.hubName || (x && x.name) || 'Room'}`;
    const av = c.roomOnline
      ? h('span.onToastIco', {}, icon('users'))
      : h('span.faceWrap', {}, face(x, c.member.id, '.small'), h('span.dot.connected'));
    const card = h('button.onToast', {
      type: 'button',
      title: `Open ${c.hubName || 'room'}`,
      onclick: () => {
        dismiss();
        if (x) pick(x.id, x.id === sel.hub && sel.ch ? sel.ch : (x.channels[0] || {}).id || 0);
        if (window.appUI && window.appUI.setTab) window.appUI.setTab('hub');
      },
    }, av, h('span.onToastBody', {}, h('b', {}, title), h('span', {}, sub)));
    let gone = false;
    const dismiss = () => {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      card.classList.remove('on');
      setTimeout(() => card.remove(), 220);
    };
    while (wrap.children.length >= 3) wrap.firstElementChild.remove();
    wrap.append(card);
    requestAnimationFrame(() => card.classList.add('on'));
    const timer = setTimeout(dismiss, 4500);
  }
  api.on('chat', (c) => {
    if (c.type === 'info') onInfo(c.info);
    else if (c.type === 'event') onEvent(c.hub, c.m);
    else if (c.type === 'notify') onNotify(c.hub, c.msg, !!c.overlay);
    else if (c.type === 'online') onOnlineToast(c);
    else if (c.type === 'voice') onVoice(c.live);
    else if (c.type === 'ft') onFt(c.ft);
    else if (c.type === 'bclive') { const was = !!(bcLiveS && bcLiveS.paused); bcLiveS = c.live; if (was !== !!(c.live && c.live.paused)) drawCall(); }
  });
  refresh();
  call('ftState').then((r) => { if (r && Array.isArray(r.runs)) onFt(r); });
  window.chatUI = { hub: () => sel.hub,       // app.js shares into this hub
    quick: () => openCompose(), closeQuick: () => closeCompose(),       // over Surf (app.js): the chat button, and Enter the page didn't want
    overlay: () => [...coList.children].map((r) => r.innerText.replace(/\n+/g, ' ')), compose: (t) => { if (!openCompose()) return false; coInput.value = t; coInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); return true; },
    info: () => info, sel: () => sel, pick, micTest: () => mt && { ns: mt.mic ? mt.mic.ns : '', ...(mt.levels ? mt.levels() : {}), btn: testBtn.textContent, note: testNote.textContent }, vote: () => (voteBox.hidden ? null : { text: voteBox.innerText.replace(/\n+/g, ' | '), btns: [...voteBox.querySelectorAll('button')].map((b) => b.textContent) }), voteClick: (label) => { const b = [...voteBox.querySelectorAll('button')].find((x) => x.textContent === label); if (b) b.click(); return !!b; }, activeHub: () => activeHubId(), face: (hub, id, cls) => face(info.hubs.find((y) => y.id === hub), id, cls), nameOf: (hub, id) => nameOf(info.hubs.find((y) => y.id === hub), id), toast: (t) => toast(t), canBeHeard: (hub, id) => canBeHeard(info.hubs.find((y) => y.id === hub), id), send: (t) => { input.value = t; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); } };       // (and main.js's checks)
})();
