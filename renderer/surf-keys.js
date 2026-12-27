// Drift — the Surf browser's keyboard shortcuts: the ones every browser has. One table for both places a key can be pressed:
// web.js, for keys pressed in a page itself, and renderer/app.js, for keys pressed over a picture of a page (drawn offscreen,
// mirrored, or a friend's) and in the Surf bar's address box.
// surfKey(key, mods): what the key does, as one of the browser's actions ({ do, n }: see act() in web.js), or null when it is
// just a key for the page. `key` is a KeyboardEvent's key; `mods` lists any of 'shift', 'control', 'alt', 'meta'.
(function (root) {
  function surfKey(key, mods) {
    const k = String(key || ''), m = Array.isArray(mods) ? mods : [];
    const ctrl = m.includes('control') || m.includes('meta'), shift = m.includes('shift'), alt = m.includes('alt');
    const l = k.length === 1 ? k.toLowerCase() : k;
    if (alt && !ctrl) {       // (Ctrl+Alt is AltGr on many keyboards: those keys type characters)
      if (l === 'ArrowLeft') return { do: 'back' };
      if (l === 'ArrowRight') return { do: 'fwd' };
      if (l === 'Home') return { do: 'home' };
      if (l === 'd') return { do: 'url' };
      if (l === 'g' && !shift) return { do: 'shader' };
      return null;
    }
    if (ctrl && !alt) {
      if (l === 't') return { do: shift ? 'reopen' : 'new' };
      if ((l === 'w' || l === 'F4') && !shift) return { do: 'close' };
      if (l === 'Tab') return { do: 'step', n: shift ? -1 : 1 };
      if ((l === 'PageDown' || l === 'PageUp') && !shift) return { do: 'step', n: l === 'PageDown' ? 1 : -1 };
      if (/^[1-9]$/.test(l) && !shift) return { do: 'nth', n: +l };       // 9 is always the last tab
      if (l === 'r') return { do: shift ? 'hard' : 'reload' };
      if (l === 'F5') return { do: 'hard' };
      if (l === 'l') return { do: 'url' };
      if (l === '=' || l === '+') return { do: 'zoom', n: 1 };
      if (l === '-' || l === '_') return { do: 'zoom', n: -1 };
      if (l === '0' && !shift) return { do: 'zoom', n: 0 };
      // Surf's own pages and tools, at Chrome's keys (the PC's own browser only: web.js says so on the hub's)
      if (l === 'h' && !shift) return { do: 'history' };
      if (l === 'j' && !shift) return { do: 'downloads' };
      if (l === 'o' && shift) return { do: 'bookmarks' };
      if (l === 'b' && shift) return { do: 'bm-bar' };
      if (l === 'd' && !shift) return { do: 'bookmark' };
      if (l === 'f' && !shift) return { do: 'find' };
      if (l === 'g') return { do: shift ? 'find-prev' : 'find-next' };
      if (l === 'm' && !shift) return { do: 'mute' };
      if (l === 'p' && !shift) return { do: 'print' };
      if (l === 's' && !shift) return { do: 'save-page' };
      if (l === 'u' && !shift) return { do: 'source' };
      if (l === 'i' && shift) return { do: 'devtools' };
      if (l === 'Delete' && shift) return { do: 'settings' };
      return null;
    }
    if (!ctrl && !alt) {
      if (l === 'F5') return { do: shift ? 'hard' : 'reload' };
      if (l === 'F6') return { do: 'url' };
      if (l === 'F3') return { do: shift ? 'find-prev' : 'find' };
      if (l === 'F12' && !shift) return { do: 'devtools' };
    }
    return null;
  }
  if (typeof module === 'object' && module.exports) module.exports = surfKey; else root.surfKey = surfKey;
})(this);
