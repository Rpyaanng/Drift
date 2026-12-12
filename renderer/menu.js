// Drift — right-click menus in Drift's own windows, as an OS has them: Cut, Copy and Paste in any text box, Copy for selected text,
// and the things that can be done with what was clicked (a video in Media, a message in the hub's chat, a Surf tab…).
// (A Surf page's own menu is another thing: surf-menu.js draws it inside the page, where friends' pointers can use it too.)
//
// What a thing's menu has comes from whoever drew it, in either of two ways:
//   node.driftMenu = (e) => items                  on the element itself (or any element above the click)
//   driftMenu.on(selector, (el, e) => items)       for elements drawn as HTML (el: the one matching, nearest the click)
// items: [{ label, key (a shortcut, shown dimmed), off (greyed out), danger, act() }, ..., { sep: true }, ...]
// A text box's own menu comes before any of those. Clicks the page has already taken (preventDefault: a game's table, a video
// picture whose right-click goes to a page) get no menu.
// driftMenu.open(x, y, items) opens one anywhere (a button can open its own); driftMenu.isOpen() says whether one is up.
(() => {
  const providers = [];       // [selector, fn]
  let box = null, cover = null, list = [], at = -1, opener = null;
  const api = () => window.drift;
  const edit = (op) => api() && api().cmd({ type: 'edit', op });       // main.js runs it on this window's focused box (webContents.copy() and the rest)

  function close() {
    if (!box) return;
    const back = opener;
    box.remove(); box = null; list = []; at = -1; opener = null;
    // Restore the editing target before an action like Paste runs.
    if (back?.isConnected) back.focus({ preventScroll: true });
  }
  function uncover() { if (cover) { cover.remove(); cover = null; } }
  function mark(i) {
    if (at === i && document.activeElement === box.children[i]) return;
    box.children[at]?.classList.remove('on');
    at = i;
    const el = box.children[i];
    el.classList.add('on');
    el.focus({ preventScroll: true });
  }
  function pick(i) {
    const it = list[i];
    if (!it || it.sep || it.off) return;
    close(); uncover();
    try { it.act && it.act(); } catch (err) { console.error(err); }
  }
  function keys(e) {
    if (!box) return;
    const k = e.key;
    if (k === 'Tab') { e.stopImmediatePropagation(); close(); uncover(); return; }
    e.preventDefault(); e.stopImmediatePropagation();       // (nothing else in the window hears keys while it's up: Esc closes it, not the panel)
    if (k === 'Escape') { close(); uncover(); return; }
    if (k === 'Enter' || k === ' ') { if (at >= 0) pick(at); return; }
    const rows = list.map((it, i) => (it.sep || it.off ? -1 : i)).filter((i) => i >= 0);
    if (!rows.length || !/^(ArrowDown|ArrowUp|Home|End)$/.test(k)) return;
    const now = rows.indexOf(at);
    const next = k === 'Home' ? 0 : k === 'End' ? rows.length - 1 : now < 0 ? (k === 'ArrowDown' ? 0 : rows.length - 1) : (now + (k === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    mark(rows[next]);
    box.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }

  function open(x, y, items, trigger) {
    close(); uncover();
    list = (items || []).filter(Boolean);
    while (list.length && list[0].sep) list.shift();
    while (list.length && list[list.length - 1].sep) list.pop();
    list = list.filter((it, i) => !(it.sep && list[i - 1] && list[i - 1].sep));
    if (!list.length) return;
    opener = trigger || document.activeElement;
    // a click anywhere else closes it and goes no further, as the OS's own menus do; a right-click elsewhere opens that place's menu
    cover = document.createElement('div');
    cover.id = 'driftMenuCover';
    cover.addEventListener('pointerdown', (e) => { e.preventDefault(); close(); setTimeout(uncover, 400); });       // (kept a moment, so the click that follows lands on it)
    cover.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); uncover(); });
    cover.addEventListener('wheel', () => { close(); uncover(); }, { passive: true });
    cover.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation(); close(); uncover();
      const under = document.elementFromPoint(e.clientX, e.clientY);
      if (under) under.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
    });
    box = document.createElement('div');
    box.id = 'driftMenu';
    box.setAttribute('role', 'menu');
    box.setAttribute('aria-label', opener?.getAttribute('aria-label') || 'Actions');
    box.tabIndex = -1;
    list.forEach((it, i) => {
      const el = document.createElement('div');
      if (it.sep) { el.className = 'dmSep'; el.setAttribute('role', 'separator'); box.append(el); return; }
      el.className = 'dmItem' + (it.off ? ' off' : '') + (it.danger ? ' danger' : '');
      el.dataset.i = i;
      el.setAttribute('role', 'menuitem');
      el.tabIndex = -1;
      if (it.off) el.setAttribute('aria-disabled', 'true');
      const t = document.createElement('span'); t.textContent = String(it.label || ''); el.append(t);
      if (it.key) { const k = document.createElement('kbd'); k.textContent = it.key; el.append(k); }
      box.append(el);
    });
    box.addEventListener('pointermove', (e) => { const el = e.target.closest('.dmItem'); if (el && !el.classList.contains('off')) mark(+el.dataset.i); });
    box.addEventListener('pointerdown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => { const el = e.target.closest('.dmItem'); if (el) pick(+el.dataset.i); });
    box.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); const el = e.target.closest('.dmItem'); if (el) pick(+el.dataset.i); });
    document.body.append(cover, box);
    // at the pointer, turned to stay on screen: to the left of it and above it when there's no room to the right or below
    const w = box.offsetWidth, h = box.offsetHeight, left = x + w > innerWidth - 4, up = y + h > innerHeight - 4;
    box.style.left = Math.max(4, left ? x - w : x) + 'px';
    box.style.top = Math.max(4, up ? y - h : y) + 'px';
    box.style.setProperty('--pop-at', (up ? 'bottom ' : 'top ') + (left ? 'right' : 'left'));       // (it grows out of the pointer's corner: style.css "Menus and popups")
    if (up) box.style.setProperty('--pop-y', '4px');
    const first = list.findIndex((it) => !it.sep && !it.off);
    if (first < 0) box.focus({ preventScroll: true });
    else mark(first);
  }

  // ---- a text box's menu ----
  const TEXTY = /^(text|search|url|email|tel|password|number)$/i;
  function editable(t) {
    for (let n = t; n && n !== document.body; n = n.parentElement) {
      if (n.tagName === 'TEXTAREA' || (n.tagName === 'INPUT' && TEXTY.test(n.type || 'text'))) return n;
      if (n.isContentEditable) return n;
    }
    return null;
  }
  function boxItems(el) {
    let some = true;
    try { if (typeof el.selectionStart === 'number') some = el.selectionStart !== el.selectionEnd; else some = !!String(getSelection()).length; } catch { /* (a number box has no selection to read) */ }
    const ro = !!(el.readOnly || el.disabled), pw = el.type === 'password', empty = 'value' in el ? !el.value : !el.textContent;
    return [
      { label: 'Undo', key: 'Ctrl+Z', off: ro, act: () => edit('undo') },
      { label: 'Redo', key: 'Ctrl+Y', off: ro, act: () => edit('redo') },
      { sep: true },
      { label: 'Cut', key: 'Ctrl+X', off: ro || pw || !some, act: () => edit('cut') },
      { label: 'Copy', key: 'Ctrl+C', off: pw || !some, act: () => edit('copy') },
      { label: 'Paste', key: 'Ctrl+V', off: ro, act: () => edit('paste') },
      { label: 'Delete', key: 'Del', off: ro || !some, act: () => edit('delete') },
      { sep: true },
      { label: 'Select all', key: 'Ctrl+A', off: empty, act: () => { el.focus(); if (el.select) el.select(); else edit('selectAll'); } },
    ];
  }

  // What was right-clicked: a text box first, then the thing under it (its own menu), with Copy at the top when text is selected
  function menuFor(t, x, y, e) {
    if (!(t instanceof Element)) return;
    const ed = editable(t);
    if (ed) {
      if (document.activeElement !== ed) ed.focus();
      const base = boxItems(ed);
      open(x, y, typeof ed.driftMenu === 'function' ? ed.driftMenu(e, base) || base : base);
      return;
    }
    let items = [];
    for (let n = t; n && !items.length; n = n.parentElement) if (typeof n.driftMenu === 'function') items = n.driftMenu(e) || [];
    if (!items.length) for (const [sel, fn] of providers) { const hit = t.closest(sel); if (hit) { items = fn(hit, e) || []; if (items.length) break; } }
    const a = t.closest('a[href]'), href = a && /^https?:/i.test(a.getAttribute('href') || '') ? a.href : a && /^https?:\/\//i.test(a.textContent.trim()) ? a.textContent.trim() : '';
    if (href) items = [{ label: 'Copy link address', act: () => api() && api().cmd({ type: 'clip', text: href }) }, { sep: true }, ...items];
    const s = String(getSelection() || '').trim();
    if (s && t.closest && !t.closest('button')) items = [{ label: 'Copy', key: 'Ctrl+C', act: () => edit('copy') }, { sep: true }, ...items];
    open(x, y, items, t.closest('button:enabled, a[href], [tabindex]'));
  }
  addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    menuFor(e.target, e.clientX, e.clientY, e);
  });
  // Register before the window's shortcuts so Escape dismisses only the menu.
  addEventListener('keydown', keys, true);
  addEventListener('blur', () => { close(); uncover(); });
  addEventListener('resize', () => { close(); uncover(); });

  window.driftMenu = { open, close: () => { close(); uncover(); }, isOpen: () => !!box, on: (sel, fn) => providers.push([sel, fn]) };
})();
