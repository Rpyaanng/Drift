// Artwork is local. Rooms supply the achievement ID and a plain-text name only.
(() => {
  // Frame, lettering, two foil colours and a 24-unit emblem.
  const art = new Map(Object.entries({
    arrival: ['rays', 'book', 'ffda80', 'ff8874', 'M2 16h20M6 16a6 6 0 0 1 12 0M12 3v4M4 7l3 3M20 7l-3 3M6 20h12'],
    explore: ['peak', 'trail', 'a2ffc6', '63bbff', 'M2 19 10 5l4 7 3-4 6 11ZM7 11l3 2 2-3M14 12l4 7'],
    company: ['soft', 'round', 'ffb8a6', 'ff83b8', 'M4 12 3 4l6 4h6l6-4-1 8q2 9-8 9T4 12ZM7 13l2 1m8-1-2 1m-4 3h2'],
    breathe: ['wave', 'book', 'b1ffef', '62d3cb', 'M2 9h11a3 3 0 1 0-3-3M4 13h15a3 3 0 1 0-3-3M2 17h10a3 3 0 1 1-3 3'],
    listen: ['wave', 'round', '91deff', 'b38bff', 'M2 10v4m4-8v12m4-15v18m4-14v10m4-12v14m4-10v6'],
    games: ['bits', 'pixel', 'ff88ef', '64ffff', 'M8 3h8v7H8zM12 10v6M3 16h18v5H3zM6 13h1m10 0h1'],
    movie: ['film', 'caps', 'ffdfaf', 'fa7f74', 'M3 8h18v13H3zM3 8 2 5l18-3 1 4M7 5l3 3m4-4 3 3M10 12l5 3-5 3z'],
    return: ['soft', 'book', 'ffe19c', 'ef98cf', 'M3 11l9-8 9 8M5 10v11h14V10M9 14q3 5 6 0'],
    atlas: ['stars', 'trail', '70f9ec', '569dff', 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20Z'],
    day: ['dial', 'mono', 'b6d6ff', 'ffb677', 'M21 12a9 9 0 1 1-9-9M12 7v6l4 2M18 2v6m-3-3h6'],
    regular: ['peak', 'book', 'd7fc97', '65cc9f', 'M4 9a9 9 0 0 1 16-2l1 3m0-6v6h-6M20 15a9 9 0 0 1-16 2l-1-3m0 6v-6h6'],
    orbit: ['stars', 'caps', 'cdacff', '7deaff', 'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM5 12C-9 29 32 8 19 7M18 2h4m-2-2v4'],
    beatHouse: ['notch', 'pixel', 'ffe388', 'ff586f', 'M2 11 12 3l10 8M5 10v11h14V10M14 6l-5 7h6l-5 8'],
    bjStreak5: ['speed', 'race', 'ffcd57', 'ff5039', 'M12 2q1 6-5 10l-1-5Q-4 20 12 22 28 20 16 6l-1 4ZM12 22q-5-2 0-8 5 6 0 8Z'],
    bjTokenHand: ['notch', 'book', 'ff9ba6', 'fff0d4', 'M12 2C8 7 2 10 3 15q2 6 9 1 7 5 9-1C22 10 16 7 12 2ZM12 16v6m-4 0h8'],
    rlStraight: ['dial', 'caps', 'ff8888', 'ffc673', 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 1v7m0 8v7M1 12h7m8 0h7M12 12h.1'],
    pkMonster: ['peak', 'caps', 'd9fbff', '64bcff', 'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3M4 11l3-2-1-4m14 8-3 2 1 4'],
    pkAllIn: ['speed', 'race', 'ff626e', 'ffacd5', 'M14 2 3 14h8l-2 8 12-13h-8z'],
    paFever: ['rays', 'race', 'ff9e45', 'ff5fb5', 'M12 2l2 6 7-2-4 6 5 4-7 1-3 6-3-6-7-1 5-4-4-6 7 2Z'],
    paBigFever: ['dial', 'race', 'ffe35e', 'ff5377', 'M4 8V4h16L10 21H6l9-13H4Zm4 5h8'],
    paStreak10: ['stars', 'book', 'efadff', '8d83ff', 'M2 21h20l-5-5-6-14-5 14ZM6 16h11M17 5h5m-2-2v5M10 11h1'],
    craneBox: ['soft', 'round', 'ff9fcf', 'ffb653', 'M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C-3 7 8-4 12 9 16-4 27 7 12 9Z'],
    pusherBox: ['speed', 'trail', 'ffe197', 'ef8b47', 'M2 12h10v10M13 6a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM18 10v10m-3-3 3 3 3-3'],
    stackerTop: ['bits', 'pixel', '73ffdb', '7f8aff', 'M2 17h20v5H2zM5 10h14v4H5zM8 3h8v4H8z'],
    scratchBig: ['ticket', 'book', 'fff1a5', 'ffaa37', 'M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4ZM16 6v2m0 3v2m0 3v2M7 12h4m-2-2v4'],
    derbyPhoto: ['finish', 'race', 'ffc79b', 'f599ce', 'M2 6l6 3m-6 4 6-1m-5 7 6-4M22 6l-6 3m6 4-6-1m5 7-6-4M10 10h4l-2 3Z'],
    derbyForecast: ['stars', 'book', 'daaaff', '6cfaff', 'M20 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM8 17l-3 5h14l-3-5M12 5l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z'],
    minesBig: ['notch', 'caps', 'e8f3ff', '809fc4', 'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM12 6v12M7 9h10'],
    pulseWin: ['wave', 'race', 'ff82ac', 'fc4b72', 'M1 13h5l4-10 4 18 4-12 2 4h3'],
    pulseChain: ['speed', 'pixel', 'e3ff61', '31ffdd', 'M8 13l-3 3a3 3 0 0 0 4 4l3-3m4-6 3-3a3 3 0 0 0-4-4l-3 3M3 5l4 3m12 7 3 3M9 2v3m6 14v3'],
    sketchWin: ['peak', 'round', 'ffb3ea', '87ebfc', 'M3 16 16 3l5 5L8 21l-6 1ZM13 6l5 5M3 16l5 5m5 0h9'],
    tokens10: ['dial', 'trail', 'ffde76', '66f4ce', 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l7 7M10 6l3 4-3 4-3-4Z'],
    allTokens: ['rays', 'caps', 'fff296', 'ec964d', 'M6 3h12v6q0 6-6 6T6 9ZM6 5H2q0 7 6 7M18 5h4q0 7-6 7M12 15v5m-5 1h10'],
    highRoller: ['notch', 'book', 'baffe0', '36cc9d', 'M3 3h18v18H3zM7 7h.5M16 7h.5M12 12h.5M7 17h.5M16 17h.5'],
    whale: ['speed', 'caps', 'ff8d83', 'ffdc8f', 'M2 10 12 2l10 8M5 12v8h5m5 0h4v-8M14 9l-4 5h5l-4 8'],
    allScenes: ['stars', 'trail', '94fff0', 'eb9aff', 'M12 2 2 8l10 6 10-6ZM2 12l10 6 10-6M2 16l10 6 10-6'],
    secretCats: ['soft', 'pixel', 'ff9dbf', 'dc9fff', 'M6 17q6-12 12 0 2 6-6 3-8 3-6-3ZM3 9v2m5-7v3m8-3v3m5 2v2'],
    rlZero: ['bits', 'mono', '94ff84', '16efae', 'M18 9v6a6 6 0 0 1-12 0V9a6 6 0 0 1 12 0ZM6 17 18 7M2 9v6m20-6v6'],
    craneHook: ['film', 'book', 'ffe9bf', 'b4a6ff', 'M12 1v9a6 6 0 1 1-6 6l4 3M9 6h6'],
    minesClear: ['peak', 'race', '8ffff6', 'b6ff65', 'M12 2 3 6v6q0 6 9 10 9-4 9-10V6ZM7 12l3 3 7-7'],
    busted: ['ticket', 'mono', 'ffc6aa', 'ff7878', 'M3 5h16v4M3 5v14h18V9H6Q3 9 3 5ZM16 13h5m-13 0 4 4m0-4-4 4'],
    goldenSwirl: ['laurel', 'book', 'fff9b0', 'ffae26', 'M22 11a10 10 0 1 0-10 11c11 0 12-15 1-15-7 0-8 10-1 10 4 0 5-6 1-6q-2 0-2 2'],
  }));

  window.driftTitle = badge => {
    if (!badge?.name) return null;
    const [frame, font, light, edge, path] = art.get(badge.id) || art.get('arrival');
    const el = document.createElement('span');
    el.className = 'ccAchievement';
    el.dataset.frameArt = frame;
    el.dataset.lettering = font;
    el.dataset.tier = badge.tier;
    if (badge.name.length >= 17 || badge.id === 'secretCats') el.classList.add('ccCompact');
    el.style.setProperty('--foil-a', '#' + light);
    el.style.setProperty('--foil-b', '#' + edge);
    el.title = badge.name;
    el.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="' + path + '"/></svg><span></span>';
    el.lastChild.textContent = badge.name;
    return el;
  };
})();
