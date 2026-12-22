// Small illustrations for the edges of Drift's controls. All SVG inputs are local constants.
(() => {
  const image = (w, h, content) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" viewBox="0 0 ${w} ${h}" fill="none" stroke-linejoin="round" stroke-linecap="round">${content}</svg>`;
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
  };
  const star = '<path d="M0 -10L3 -3L10 -2L5 3L6 10L0 6L-6 10L-5 3L-10 -2L-3 -3Z" fill="#ffdc65"/>';
  const heart = '<path d="M0 10C-22 -4 -7 -16 0 -7C7 -16 22 -4 0 10" fill="#ff5889"/>';
  const clover = '<path stroke="#3bb96c" stroke-width="3" d="M0 0Q1 9 7 12"/><path fill="#61e797" d="M0 2C-17 12 -17 -9 -5 -4C-12 -18 12 -18 5 -4C17 -9 17 12 0 2"/>';
  const place = (art,x,y,s=1,r=0) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})">${art}</g>`;
  const pumpkin = `
    <path stroke="#91ac50" stroke-width="4" d="M0 -7Q-2 -15 4 -16"/>
    <path fill="#e86121" stroke="#692f39" d="M0 -10C-20 -18 -22 14 0 11C22 14 20 -18 0 -10"/>
    <ellipse rx="10" ry="11" fill="#ff922b"/><ellipse rx="5" ry="11" fill="#ffab35"/>
    <path fill="#53223c" d="M-10 0L-7 -6L-3 0ZM10 0L7 -6L3 0ZM-10 3L-3 4V6H0V4L10 3Q0 15 -10 3"/>
    <path stroke="#ffdb68" d="M-8 0H-5M8 0H5M-6 6Q0 10 6 6"/>`;
  const ghost = `<path fill="#ede9ff" stroke="#ab92dd" d="M-10 11V-2A10 10 0 0 1 10 -2V11L5 7L0 11L-5 7Z"/>
    <path stroke="#42294f" stroke-width="3" d="M-4 -3v3M4 -3v3"/><ellipse cy="4" rx="1.6" ry="2" fill="#42294f"/>`;
  const tree = `<path fill="#168575" stroke="#0d5252" d="M0 -22L-10 -7H-6L-15 4H-9L-19 16H19L9 4H15L6 -7H10Z"/>
    <path stroke="#dbfaff" stroke-width="3" d="M-9 -7Q0 -3 9 -7M-14 4Q0 10 14 4M-17 16Q0 20 17 16"/>
    <path stroke="#ff5967" stroke-width="4" d="M1 -1h.1M-7 11h.1M8 9h.1"/>` + place(star,0,-21,.58);
  const snowman = `<ellipse cy="8" rx="13" ry="10" fill="#caebff"/><circle cy="-6" r="10" fill="#fff"/>
    <path stroke="#263551" stroke-width="2.6" d="M-4 -7h.1M3 -7h.1M0 7h.1M0 12h.1"/>
    <path fill="#ff8736" d="M0 -5L-10 -3L0 -2Z"/><path stroke="#ee364e" stroke-width="4" d="M-9 1Q1 4 10 1M6 3L9 10"/>
    <path fill="#263551" d="M-7 -21H7V-13H-7Z"/><path stroke="#263551" stroke-width="3" d="M-11 -13H11"/>`;
  const gift = '<rect x="-10" y="-8" width="20" height="18" rx="2" fill="#ed365a"/><path stroke="#ffdf73" stroke-width="4" d="M0 -8V10M-10 -4H10"/><path stroke="#ffdf73" stroke-width="2" d="M0 -8C-15 -18 -2 -20 0 -8C15 -18 2 -20 0 -8"/>';
  const burst = Array.from({length:12}, (_,i) => place('<path stroke="#ffdd83" stroke-width="2" d="M0 -5V-13M0 -17v1"/>',0,0,1,i*30)).join('');
  const scenes = {
    snow: place(tree,24,32,1.12) + place(gift,44,42,.9) + place(snowman,75,33) + place(tree,109,36,.85),
    spooky: place(ghost,37,21,1.1,-14) + place(pumpkin,19,42,.8) + place(pumpkin,60,35,1.45) + place(pumpkin,89,41,.95,9) + place(ghost,112,32,.74,14),
    newYear: place(burst,23,27,.9) + place(star,42,43,.7) + place(burst,67,26,1.3) + place(burst,108,34,.8),
    hearts: place(heart,21,37,.9,-18) + place(heart,54,27,1.65,-10) + place(heart,82,36,1.1,14) + place(gift,107,41),
    clover: place(clover,20,38,.9,-24) + place(clover,51,30,1.7,-15) + place(clover,83,34,1.3,20) + place(star,107,41,.7),
  };
  // Cat decorations are in #coCat's native coordinates. The image padding leaves room above the ears.
  const hats = {
    snow: `<g transform="rotate(-10 740 220)" stroke="#692437" stroke-width="24" stroke-linejoin="round">
      <path fill="#f63349" d="M410 216Q540 -330 842 -232Q1060 -192 1160 74L914 10L1042 230Z"/>
      <path fill="#bc1739" stroke="none" d="M900 -110L1040 217L715 166Q864 94 900 -110"/>
      <path fill="#fff9ed" d="M421 155Q730 61 1050 161C1150 192 1106 348 1014 321Q726 246 451 318C335 343 310 188 421 155Z"/>
      <circle cx="1160" cy="85" r="116" fill="#fff9ed"/></g>`,
    spooky: `<path fill="#50287b" stroke="#211531" stroke-width="29" d="M402 216L723 -300L1007 -169L821 -158L1030 221Z"/>
      <path fill="#ff8e2a" d="M466 114H988L1030 222H408Z"/><ellipse cx="726" cy="244" rx="506" ry="90" fill="#2c1748"/>
      <rect x="663" y="85" width="135" height="118" rx="12" fill="#ffe678"/>`,
    newYear: '<path fill="#ffcf49" stroke="#9f4e37" stroke-width="22" d="M487 248L370 -88L602 60L740 -180L885 60L1115 -88L993 248Z"/>' + place(star,740,92,8),
    hearts: place(heart,520,100,19,-18) + place(heart,813,111,18,19),
    clover: '<path fill="#138858" stroke="#073934" stroke-width="24" d="M450 -169H1030L988 186H450Z"/><path stroke="#142a29" stroke-width="100" d="M450 121H998"/><ellipse cx="738" cy="214" rx="452" ry="64" fill="#39bd72"/>' + place(clover,777,90,12),
  };
  const drift = image(240,16,`<path fill="#96c7ec" d="M0 6Q25 -3 57 5T112 4Q147 -3 183 4T240 6V10Q224 13 200 10Q188 22 179 10Q150 8 121 11T60 10Q53 16 47 10H0Z"/>
    <path fill="#f5fdff" d="M0 5Q25 -4 57 4T112 3Q147 -4 183 3T240 5V8Q218 10 200 8Q188 18 179 8Q150 6 121 9T60 8Q53 14 47 8H0Z"/>`);
  const colours = {
    snow: ['#ff5269','#ffd95d','#6cffa2','#75dfff'], spooky: ['#ff8e24','#bd85ff'],
    newYear: ['#ffdc74','#cca3ff'], hearts: ['#ff5285','#ffc4dd'], clover: ['#5df293','#ffdc63'],
  };
  function lights(key) {
    const bulbs = colours[key];
    return image(160,22,'<path stroke="#294457" stroke-width="1.6" d="M0 1Q80 21 160 1"/>' +
      [5,9,11,11,11,11,9,5].map((y,i) => place(`<path stroke="#263450" stroke-width="3" d="M0 -1V3"/><ellipse cy="5" rx="2.6" ry="4" fill="${bulbs[i%bulbs.length]}"/><circle cy="4" r="1" fill="white"/>`,10+i*20,y)).join(''));
  }
  window.HolidayArt = {
    hats,
    apply(key) {
      const body = document.body;
      if (key) body.dataset.holiday = key;
      else delete body.dataset.holiday;
      const props = key ? {
        ledge: image(132,54,scenes[key]), lights: lights(key),
        trim: key === 'snow' ? drift : image(40,40,place(({spooky:pumpkin,newYear:star,hearts:heart,clover})[key],20,22,1.14)),
      } : {};
      for (const prop of ['ledge','lights','trim']) body.style.setProperty('--holiday-' + prop, props[prop] || '');
      document.getElementById('holidayFall')?.remove();
      if (key) {
        const fall = document.createElement('div');
        fall.id = 'holidayFall';
        fall.setAttribute('aria-hidden', 'true');
        const small = key === 'snow' || key === 'spooky';
        const count = key === 'snow' ? 42 : 18;
        for (let i = 0; i < count; i++) {
          const flake = document.createElement('i');
          const period = 8 + i * 7 % 11;
          flake.style.cssText = `left:${(i + .5) * 100 / count}%; --size:${(small ? 2 : 8) + i % 4}px;
            --sway:${(i % 2 ? -1 : 1) * (15 + i % 29)}px; --period:${period}s; animation-delay:-${period * ((i * .618) % 1)}s`;
          fall.append(flake);
        }
        document.getElementById('panel').append(fall);
      }
      window.Cats?.sync(true);
    }
  };
})();
