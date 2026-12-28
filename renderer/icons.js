// Drift glyphs share a 24-unit grid. Only these local paths enter the markup.
(() => {
  const line = d => '<path d="' + d + '"/>';
  const solid = d => '<path fill="currentColor" stroke="none" d="' + d + '"/>';
  const box = (x,y,w,h,r) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
  const ring = (x,y,r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const dot = (x,y,r=1.4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
  const tint = shape => '<g fill="currentColor" fill-opacity=".13">' + shape + '</g>';
  const accent = shape => '<g class="detail">' + shape + '</g>';
  const screen = tint(box(2.5,4,19,13.5,3.5));
  const spark = solid('M17 1q.7 5.1 6 6-5.3.9-6 6-.8-5.1-6-6 5.2-.9 6-6Z');
  const triangle = solid('M10 9.5q0-1.3 1.2-.7l5 3q1 .7 0 1.4l-5 3q-1.2.6-1.2-.7Z');
  const speaker = tint(line('M3 10q0-1.6 1.6-1.6H7l4-3.2q1.5-1 1.5.8v12q0 1.8-1.5.8l-4-3.2H4.6Q3 15.6 3 14Z'));
  const wave = line('M15.8 9a4.5 4.5 0 0 1 0 6');
  const cursor = tint(line('M4 4q-.4-1.4 1-1l15 7q1 .6-.2 1.2l-6.8 2-2.7 6.6q-.5 1.1-1.1 0Z'));
  const reload = line('M20.6 10A8.7 8.7 0 1 0 19 17M21 4.5V10h-5.5');
  const icons = {
    sceneToken: tint(line('M12 2 21 7v10l-9 5-9-5V7Z')) + solid('M12 5.5Q13 11 18.5 12 13 13 12 18.5 11 13 5.5 12 11 11 12 5.5Z'),
    casinoChip: ring(12,12,10) + tint(ring(12,12,6)) + line('M12 2v4m0 12v4M2 12h4m12 0h4M5 5l2.8 2.8m8.4 8.4L19 19M5 19l2.8-2.8m8.4-8.4L19 5'),
    scenes: line('M20.5 13.5A9 9 0 1 1 10.5 3M3.7 16q4-6 9-2t7 1') + accent(spark),
    media: tint(box(2.5,6,19,14,4)) + accent(triangle + line('M7 3h10')),
    surf: tint(ring(12,12,9.5)) + accent(solid('M17.6 6.4 14 14l-7.6 3.6L10 10Z')) + dot(12,12,1),
    broadcast: screen + accent(line('M8 13a5 5 0 0 1 5 5M8 9a9 9 0 0 1 9 9')) + dot(7,17,1.8),
    hub: tint(line('M3 11a9 8 0 1 1 5 7.2L3.4 20l.9-4.8A8 8 0 0 1 3 11Z')) + accent(line('M8 10v1m7-1v1M10 14q1.6 1.5 3.2 0')),
    settings: tint(line('M10 2.8q2-1.2 4 0l5.3 3q2 1 2 3.4v5.6q0 2.4-2 3.4l-5.3 3q-2 1.2-4 0l-5.3-3q-2-1-2-3.4V9.2q0-2.4 2-3.4Z')) + accent(ring(12,12,3.7)),
    all: tint(box(3,3,7,7,2.2)+box(3,14,7,7,2.2)+box(14,14,7,7,2.2)) + accent(spark),
    abstract: line('M2 12c5-14 7 14 12 0q4-10 8-4') + accent(line('M3 18c5-6 11 8 18-3')),
    land: tint(line('M2 19 8 7q1-2 2 0l6 12ZM14 15l2-3q1-1.5 2 0l4 7h-6')) + accent(dot(17.5,5,2.6)),
    retro: tint(box(2,6,20,15,4)) + line('m8 2 4 4 4-4') + accent(box(5.5,9.5,9,8,2)+dot(18,11)+dot(18,16)),
    weather: tint(line('M6 15a4.5 4.5 0 1 1 .7-9 6 6 0 0 1 11 2A3.6 3.6 0 0 1 18 15Z')) + accent(line('m8 18-1 2m6-2-1 3m6-3-1 2')),
    algo: line('M4 15V9m5 11V4m10 12V8') + accent(line('M14 17V7')),
    '3d': tint(line('m10.5 3-7 4q-1 .5-1 2v7q0 1 1.3 1.7l7 4q1.2.6 2.4 0l7-4q1.3-.7 1.3-1.7V9q0-1.5-1-2l-7-4q-1.5-1-3 0Z')) + accent(line('m3 8 9 5 9-5m-9 5v8')),
    geo: tint(line('m3 19 6-12 6 12Z')) + accent(ring(15.5,9,5.5)),
    studio: tint(box(2.5,3.5,19,17,4)) + line('m3 16 4-4q1.5-1.5 3 0l4 4 3-3q1-1 2 0l2 2') + accent(dot(15.5,8,2)),
    games: tint(line('M8 5.5h8q4.5 0 5.6 9.5c1 7-3 6-6 2H8.4c-3 4-7 5-6-2Q3.5 5.5 8 5.5Z')) + line('M6 11.5h4m-2-2v4') + accent(dot(15,12.5)+dot(18,10)),
    multi: ring(9,8,3.8) + tint(line('M2 20q.4-6 7-6t7 6Z')) + accent(line('M16 5a3 3 0 0 1 0 6m1 3q5 1 5 6')),
    waves: line('M2 7q2.5-3 5 0t5 0 5 0 5 0M2 17q2.5 3 5 0t5 0 5 0 5 0') + accent(line('M2 12q2.5-3 5 0t5 0 5 0 5 0')),
    wind: line('M3 8h9a3 3 0 1 0-3-3M3 16h8a3 3 0 1 1-3 3') + accent(line('M6 12h12a3 3 0 1 0-2.5-4.5')),
    fire: tint(line('M11 2Q23 10 19 17a8 8 0 0 1-15-3q0-3 3-6l1 4q5-4 3-10Z')) + accent(solid('M12 12q-6 7 0 9 6-2 0-9Z')),
    screen: screen + accent(line('M12 18v3m-4 0h8')),
    shaders: tint(line('M12 3 21 8.5 12 14 3 8.5Z')) + line('M3 13.5 12 19l9-5.5') + accent(spark),
    onscreen: tint(box(2,4,20,16,4)) + accent(ring(12,12,4.5)+line('M12 10v2l1.5 1')),
    keys: tint(box(2,5,20,14,3)) + [6,10,14,18].map(x=>dot(x,9,1.1)+dot(x,12.5,1.1)).join('') + accent(line('M9 16h6')),
    power: line('M6.5 5A9 9 0 1 0 17.5 5') + accent(line('M12 2v10')),
    sliders: line('M3 7h8m6 0h4M3 17h3m6 0h9') + accent(tint(ring(14,7,3)+ring(9,17,3))),
    reset: line('M3 10a9 9 0 1 1 2 8M3 4v6h6'),
    update: reload + accent(line('M12 16V9m-3 3 3-3 3 3')),
    reload, history: line('M3 10a9 9 0 1 1 2 8M3 4v6h5m4-3v5l3 2'),
    info: tint(ring(12,12,9.5))+dot(12,8)+line('M11 12h1v4h1'),
    search: tint(ring(10.5,10.5,7.5))+accent(line('m16 16 5 5')),
    zoom: ring(10.5,10.5,7.5)+line('m16 16 5 5M8 10.5h5m-2.5-2.5v5'),
    home: tint(line('M3 11q0-1.5 1-2.5l6-5q2-1.7 4 0l6 5q1 1 1 2.5v7q0 3-3 3H6q-3 0-3-3Z'))+accent(line('M10 16h4')),
    star: line('m12 2 3.1 6.3 7 1-5.1 5 1.2 7L12 18l-6.2 3.3 1.2-7-5.1-5 7-1Z'),
    pin: tint(line('M8 3h8l-1 7 4 4v1H5v-1l4-4Z'))+line('M12 15v7'),
    download: line('M3 16v2q0 3 3 3h12q3 0 3-3v-2') + accent(line('M12 3v12m-5-5 5 5 5-5')),
    external: line('M10 4H7q-4 0-4 4v9q0 4 4 4h9q4 0 4-4v-3') + accent(line('M14 3h7v7m0-7L11 13')),
    more: dot(5,12,1.9)+dot(12,12,1.9)+dot(19,12,1.9),
    plus: line('M4 12h16M12 4v16'), close: line('M5.5 5.5l13 13m0-13-13 13'),
    left: line('m15 5-7 7 7 7'), right: line('m9 5 7 7-7 7'),
    up: line('m5 15 7-7 7 7'), down: line('m5 9 7 7 7-7'),
    back: line('M21 12H3m7-7-7 7 7 7'), forward: line('M3 12h18m-7-7 7 7-7 7'),
    expand: line('M3 9V6q0-3 3-3h3m6 0h3q3 0 3 3v3m0 6v3q0 3-3 3h-3m-6 0H6q-3 0-3-3v-3'),
    shrink: line('M9 3v4q0 2-2 2H3m12-6v4q0 2 2 2h4M3 15h4q2 0 2 2v4m6 0v-4q0-2 2-2h4'),
    min: line('M4 12h16'), max: box(4,4,16,16,3),
    restore: box(3,8,13,13,3)+line('M8 5q0-2 3-2h7q3 0 3 3v7q0 3-2 3'),
    newWindow: box(2,4,20,16,3.5)+accent(line('M8 12h8m-4-4v8')),
    displays: box(2,4,14,11,2.5)+accent(tint(box(10,10,12,10,2.5))),
    play: solid('M6 5.6q0-3.5 3-1.8l11 6.5q2.6 1.7 0 3.4L9 20.2q-3 1.7-3-1.8Z'),
    pause: solid('M5 6a2.5 2.5 0 0 1 5 0v12a2.5 2.5 0 0 1-5 0Zm9 0a2.5 2.5 0 0 1 5 0v12a2.5 2.5 0 0 1-5 0Z'),
    stop: solid('M8 5h8q3 0 3 3v8q0 3-3 3H8q-3 0-3-3V8q0-3 3-3Z'),
    next: solid('M4 6q0-2.8 2.5-1.2l9 6q1.8 1.2 0 2.4l-9 6Q4 21 4 18Z') + line('M19 5v14'),
    prev: solid('M20 6q0-2.8-2.5-1.2l-9 6q-1.8 1.2 0 2.4l9 6Q20 21 20 18Z') + line('M5 5v14'),
    eject: solid('M10.5 5q1.5-2 3 0l7 8q1 1.7-1 1.7h-15q-2 0-1-1.7Z') + line('M4 19h16'),
    shuffle: line('M3 6h2q3 0 6 5l2 3q2.5 4 5 4h3m-3-3 3 3-3 3M3 18h2q2 0 4-3m5-7q1.8-2 4-2h3m-3-3 3 3-3 3'),
    captions: tint(box(2,4,20,16,4))+line('M10 10a2.5 3 0 1 0 0 4m8-4a2.5 3 0 1 0 0 4'),
    videos: tint(box(2,5,20,15,3.5)) + triangle + line('M7 2h10'),
    volume: speaker + accent(wave + line('M18.5 5.5a9 9 0 0 1 0 13')),
    quiet: speaker + wave, mute: speaker + line('m16.5 9.5 5 5m0-5-5 5'),
    list: line('M9 5h12M9 12h12M9 19h12') + accent(dot(4,5)+dot(4,12)+dot(4,19)),
    grid: tint(box(3,3,7,7,2)+box(3,14,7,7,2)+box(14,3,7,7,2)+box(14,14,7,7,2)),
    folder: tint(line('M2 7q0-3 3-3h4l3 3h7q3 0 3 3v7q0 3-3 3H5q-3 0-3-3Z')) + accent(line('M3 10h10')),
    lock: tint(box(4.5,10,15,11,3.5)) + line('M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 15v1.5'),
    mic: tint(box(8,2,8,13,4)) + accent(line('M4.5 11a7.5 7.5 0 0 0 15 0M12 19v3')),
    micOff: line('M16 10V6a4 4 0 0 0-7-2M8 8v3a4 4 0 0 0 6.5 3M4 11a8 8 0 0 0 13 6M20 11v2M12 19v3M3 3l18 18'),
    join: line('M3 15v-3a9 9 0 0 1 18 0v3')+accent(tint(box(2.5,12,5,9,2.5)+box(16.5,12,5,9,2.5))),
    hangup: tint(line('M3 12q9-7 18 0 2 2-1 5l-4-1-1-3H9l-1 3-4 1q-3-3-1-5Z')),
    plug: line('M9 3v5m6-5v5m-3 9v5')+tint(line('M5 8h14v2a7 7 0 0 1-14 0Z')),
    door: line('M10 3h7q3 0 3 3v12q0 3-3 3h-7M3 12h12m-7-5-5 5 5 5'),
    chat: tint(line('M3 8q0-5 5-5h8q5 0 5 5v5q0 5-5 5h-5l-6 3v-4q-2-1-2-4Z'))+accent(dot(8,10.5,1.1)+dot(12,10.5,1.1)+dot(16,10.5,1.1)),
    cursor, cursorOff: cursor + line('M3 21 21 3'),
    cards: line('M6 6 4 6.5q-2 .5-1.5 3l2 10q.5 2 3 1.5l5-1') + tint(line('M11 3 20 5q2 .4 1.5 3l-2 10q-.5 2-3 1.5L8 17q-1.5-.5-1-3l2-9q.4-2 2-2Z')) + dot(14,11,2),
    pencil: tint(line('M3 21l1-6L16 3q1-1 3 1l1 1q2 2 1 3L9 20Z')) + line('m13 6 5 5M4 15l5 5'),
    smile: tint(ring(12,12,9.5))+dot(8.5,10)+dot(15.5,10)+line('M8 14q4 5 8 0'),
    camera: tint(line('M3 10q0-3 3-3h1l2-3h6l2 3h1q3 0 3 3v7q0 3-3 3H6q-3 0-3-3Z')) + accent(ring(12,13,3.5)),
    attach: line('M15 8 8 15a2 2 0 0 0 3 3l8-8a4 4 0 0 0-6-6l-9 9a6 6 0 0 0 9 8l8-8'),
    eye: line('M2 12Q12-3 22 12 12 27 2 12Z') + accent(tint(ring(12,12,3.2))),
    eyeOff: line('M3 3l18 18M4 9l-2 3q6 9 14 6M9 5q7-2 13 7l-2 3'),
    pick: line('M3 9V5q0-2 2-2h4m6 0h4q2 0 2 2v4M3 15v4q0 2 2 2h4')+accent(tint(line('M10 10l11 4-5 2-2 5Z'))),
    puzzle: tint(line('M4 8a2 2 0 0 1 2-2h3a2 2 0 1 1 4 0h3a2 2 0 0 1 2 2v3a2 2 0 1 1 0 4v3a2 2 0 0 1-2 2h-3a2 2 0 1 0-4 0H6a2 2 0 0 1-2-2v-3a2 2 0 1 0 0-4Z')),
    trash: line('M3 6h18M9 3h6M6 6l1 13q0 2 2 2h6q2 0 2-2l1-13m-8 5v5m4-5v5'),
    link: line('M9 8l3-3a5 5 0 0 1 7 7l-3 3M8 9l-3 3a5 5 0 0 0 7 7l3-3M9 15l6-6'),
    swirl: tint(line('M4.5 18.5q0-2.5 3.5-2.5h8q3.5 0 3.5 2.5T16 21H8q-3.5 0-3.5-2.5ZM6.5 13.5q0-2.2 3-2.2h5q3 0 3 2.2T14.5 16h-5q-3 0-3-2.5Z'))
      + line('M9 11.3q0-2.3 2.8-2.3 1.4-2.5.4-5 3.3 1.6 3.3 5 0 1.4-.9 2.3')
      + accent(solid('M18.5 2q.4 2.2 2.5 2.5-2.1.4-2.5 2.5-.4-2.1-2.5-2.5 2.1-.3 2.5-2.5Z')),
  };
  // Filled silhouettes use real cutouts so video, glass and light surfaces show through.
  const cut = d => `<path fill="currentColor" fill-rule="evenodd" stroke="none" d="${d}"/>`;
  const disc = (x,y,r) => `M${x-r} ${y}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0Z`;
  const slab = (x,y,w,h,r) => `M${x+r} ${y}h${w-2*r}q${r} 0 ${r} ${r}v${h-2*r}q0 ${r} ${-r} ${r}h${2*r-w}q${-r} 0 ${-r} ${-r}v${2*r-h}q0 ${-r} ${r} ${-r}Z`;
  const player = cut(slab(1,6,22,15.8,4.5)+'M9.5 10.8q0-1.3 1.2-.6l5.4 3.1q1 .6 0 1.2l-5.4 3.1q-1.2.7-1.2-.6Z');
  const display = cut(slab(1,3,22,15,4)+slab(7.5,14,9,1.8,.9));
  const balloon = 'M1.5 11C1.5 5.5 6.1 1.8 12 1.8S22.5 5.5 22.5 11 18 20.2 12 20.2q-1.7 0-3-.4l-5.6 2.4q-1 .3-.7-1l1.2-4.3Q1.5 14.5 1.5 11Z';
  const filled = {
    scenes: solid('M10 2a10.2 10.2 0 1 0 12 12c-4 2.8-9.4 2.2-12-1.8Q7 7 10 2Z') + spark,
    media: player + line('M6 2.5h12'),
    videos: player + line('M6 2.5h12'),
    surf: cut(disc(12,12,10.8)+'M18 6 14 14 6 18 10 10Z') + dot(12,12,1.15),
    hub: cut(balloon + slab(7,8,2.3,3.3,1.1) + slab(14.7,8,2.3,3.3,1.1) + 'M8 13q4 2.8 8 0-4 7-8 0Z'),
    chat: cut(balloon + disc(7,11,1.4)+disc(12,11,1.4)+disc(17,11,1.4)),
    settings: cut('M10 1.8q2-1.2 4 0l6 3.4q2 1 2 3.4v6.8q0 2.4-2 3.4l-6 3.4q-2 1.2-4 0l-6-3.4q-2-1-2-3.4V8.6q0-2.4 2-3.4Z'+disc(12,12,4.4)),
    broadcast: cut(slab(1,3,22,17,4)+'M4 6A13 13 0 0 1 17 19h-2A11 11 0 0 0 4 8ZM4 11a8 8 0 0 1 8 8h-2a6 6 0 0 0-6-6Z'+disc(5.5,17.5,1.6)),
    screen: display + solid(slab(6,19.5,12,3,1.5)),
    onscreen: cut(slab(1,3,22,18,4)+disc(12,12,6))+line('M12 9.5V12l2 1'),
    keys: cut(slab(1,4,22,16,4)+[6,10,14,18].map(x=>disc(x,8.5,1.1)+disc(x,12,1.1)).join('')+slab(7,15,10,2,1)),
    all: solid(slab(1.8,2,8.8,8.8,2.6)+slab(1.8,13,8.8,8.8,2.6)+slab(13,13,8.8,8.8,2.6))+spark,
    grid: solid([2,13].flatMap(x=>[2,13].map(y=>slab(x,y,9,9,2.6))).join('')),
    land: solid('M1 20 8 6q1-2 2 0l7 14ZM15 12l2-3q1-1 2 1l4 10h-4Z')+dot(18,4,2.6),
    weather: solid('M6 15a5 5 0 1 1 .2-10 6.5 6.5 0 0 1 12 2 4 4 0 0 1 0 8Z')+line('m7 18-1 2m6-2-1 3m6-3-1 2'),
    geo: solid('M1 20 8 6l7 14ZM12 9a5.8 5.8 0 1 1 4 5Z'),
    '3d': solid('M12 1 2 6.5 12 12 22 6.5ZM2 9l9 5v9l-9-5ZM22 9l-9 5v9l9-5Z'),
    retro: cut(slab(1,6,22,16,4)+slab(4,9,11,10,2.5)+disc(19,11,1.2)+disc(19,16,1.2))+line('m8 2 4 4 4-4'),
    studio: cut(slab(1,2.5,22,19,4)+disc(16,7.7,2.2)+'M4 17l5-6 5 5 3-3 3 4v1H4Z'),
    games: cut('M8 4.5h8q5 0 6.6 10.5c1.2 8-4 7-7.5 3H8.9c-3.5 4-8.7 5-7.5-3Q3 4.5 8 4.5Z'+'M4.5 10.5H7V8h2v2.5h2.5v2H9V15H7v-2.5H4.5Z'+disc(15,12.5,1.45)+disc(18.5,10,1.45)),
    multi: dot(8.5,7,4.7)+solid('M1 21q0-8 7.5-8t7.5 8ZM15 4a4 4 0 0 1 0 7q2-3.5 0-7M16 13q7 0 7 8h-5q0-5-2-8'),
    folder: solid('M1 9V6q0-3 3-3h5l3 3h8q3 0 3 3ZM1 11h22v7q0 3-3 3H4q-3 0-3-3Z'),
    lock: cut(slab(3,9,18,13,4)+slab(10.7,13,2.6,5,1.3))+line('M7 10V7a5 5 0 0 1 10 0v3'),
    camera: cut('M1 9q0-3 3-3h3l2-3h6l2 3h3q3 0 3 3v9q0 3-3 3H4q-3 0-3-3Z'+disc(12,13,4.5)),
    home: cut('M2 11q0-2 1.5-3l7-6q1.5-1.2 3 0l7 6q1.5 1 1.5 3v8q0 3-3 3H5q-3 0-3-3Z'+slab(8,16,8,2.5,1.2)),
    mic: solid(slab(8,1,8,14,4))+line('M4 11a8 8 0 0 0 16 0M12 19v3'),
    join: line('M3.5 15v-3a8.5 8.5 0 0 1 17 0v3')+solid(slab(1,11,7,11,3.5)+slab(16,11,7,11,3.5)),
    pin: solid('M6 2h12l-2 8 4 4v2H4v-2l4-4Z')+line('M12 15v7'),
    smile: cut(disc(12,12,10.7)+disc(8,10,1.55)+disc(16,10,1.55)+'M6 14q6 4 12 0-6 10-12 0Z'),
    info: cut(disc(12,12,10.5)+disc(12,7.5,1.45)+slab(10.8,11,2.4,6,1.2)),
    sliders: line('M3 7h18M3 17h18')+dot(14,7,4)+dot(9,17,4),
    star: solid('M12 1 15.5 8l7.5 1.1-5.5 5.4 1.3 7.6L12 18.5l-6.8 3.6 1.3-7.6L1 9.1 8.5 8Z'),
    fire: cut('M11 1Q24 10 20 18a9 9 0 0 1-17-4q0-4 4-7l1 4q5-4 3-10ZM12 12q-6 7 0 8 6-1 0-8Z'),
  };
  // Apex uses clipped corners, swept fins and slanted vents. Cutouts stay transparent.
  const hull = (x,y,w,h,b=3) => `M${x+b} ${y}h${w-b}v${h-b}l${-b} ${b}h${b-w}v${b-h}Z`;
  const fin = 'M2 16Q7 6 19 1q-4 8 .5 14Q16 17 12 15q-5-2-10 1Z';
  const tide = line('M2 20q5-2.5 10-.5t10-1');
  const vents = 'M9 9h1.8l-2 4H7ZM12.5 8h1.8l-2 5h-1.8Z';
  const visor = cut(hull(1,5,22,16,4)+'M9 8.8 17 13l-9 4.5Z');
  const apex = {
    scenes: cut(fin+vents) + accent(tide),
    media: visor + accent(line('M7 2h5m4 0h4')),
    videos: visor + accent(line('M7 2h5m4 0h4')),
    surf: cut('M12 1 23 12 12 23 1 12ZM17.6 6.4l-3.3 8-8 3.2 3.4-8Z') + accent(dot(12,12,1.3)),
    hub: cut('M5 4H23L21 15l-5 4H9l-6 4 1-5-3-3 1-8ZM5 8l6 2-2 2H6Zm14 0-6 2 2 2h3Z') + accent(line('M9 15h6')),
    settings: cut('M12 1 22 6.5v11L12 23 2 17.5v-11ZM12 6l5 3v6l-5 3-5-3V9Z') + accent(solid('M9 14l3-6 3 6-3-1Z')),
    broadcast: cut(hull(1,3,22,17,4)+'M5 7l12 4-5 2-2 4Z')+accent(line('M15 16h4')),
    screen: solid(hull(1,3,22,14,4)) + accent(line('M6 21h9m4 0h.5')),
    onscreen: cut(hull(1,3,22,18,4)+disc(12,12,6))+accent(line('M12 8v4l3 1')),
    keys: cut(hull(1,4,22,16,4)+[6,10,14,18].map(x=>slab(x-1,8,2,2,0)+slab(x-1,12,2,2,0)).join(''))+accent(line('M8 17h8')),
    power: line('M7 5 3 8v9l9 5 9-5V8l-4-3')+accent(solid('M12 1h3l-4 12H9Z')),
    all: solid(hull(2,2,9,9)+hull(2,13,9,9)+hull(13,13,9,9)) + accent(solid('M13 11 22 2v9Z')),
    abstract: solid('M1 16 7 4h4L5 16ZM7 20 16 2h4l-9 18Z')+accent(solid('M13 20l7-14h4l-7 14Z')),
    land: solid('M1 20 12 3l2 9-5 8ZM12 20l7-11 4 11Z')+accent(dot(19.5,4,2.2)),
    weather: solid('M1 14 5 6h4l3-4h6l5 12H14l2-5h-4l-3 5Z') + accent(solid('M11 11h3l-2 4h4L8 23l2-6H7Z')),
    algo: line('M3 16 5 9m3 10 4-15m7 12 2-7')+accent(line('M14 17l2-8')),
    '3d': solid('M2 9l9 5v9l-9-5ZM22 9l-9 5v9l9-5Z')+accent(solid('M12 1 2 6.5 12 12 22 6.5Z')),
    geo: line('M12 2 2 20h19L12 2Z')+accent(solid('M11 10h3l-2 6H8Z')),
    retro: cut(hull(1,5,22,15,4)+hull(4,8,12,9,2))+accent(line('M9 2h7m2 13 2-5')),
    studio: cut(hull(1,3,22,18,4)+'M4 17l6-9 4 6 3-3 3 6Z')+accent(dot(17,7,1.8)),
    games: cut('M6 5h12l5 12-2 4-6-4H9l-6 4-2-4ZM5 10h2V8h2v2h2v2H9v2H7v-2H5Z')+accent(line('m14 13 2-4m1.5 4 1-2')),
    multi: solid('M5 4l4-2 4 2v5l-4 2-4-2ZM1 21l2-6 6-2 6 2 2 6Z')+accent(solid('M15 4l5 2v4l-4 2-1-1ZM17 14l4 1 2 6h-4Z')),
    folder: solid('M1 21V10h22l-3 11Z')+accent(solid('M1 8l2-5h6l3 3h9v2Z')),
    lock: cut(hull(3,9,18,13)+'M12 12h2l-2 7h-2Z')+accent(line('M7 9V5l3-3h7v7')),
    chat: cut('M5 3h18v12l-4 4H9l-7 4V6ZM7 8h12v2H5Zm-1 5h9l-2 2H5Z'),
    play: solid('M7 3 22 12 3 21Z'),
    pause: solid('M7 4h5L8 20H3ZM16 4h5l-4 16h-5Z'),
    prev: solid('M21 4 8 12l10 8ZM5 4h3L5 20H2Z'),
    next: solid('M6 4 16 12 3 20ZM19 4h3l-3 16h-3Z'),
    eject: solid('M3 15 14 4l7 11Z')+accent(line('M4 19h16')),
    expand: line('M2 9V6l4-4h4m5 0h7v7m0 6v3l-4 4h-4m-5 0H2v-7'),
    volume: solid('M1 9h5l7-6-2 18-5-6H1Z')+accent(line('m15 16 2-8m2 10 3-12')),
    quiet: solid('M1 9h5l7-6-2 18-5-6H1Z')+accent(line('m15 16 2-8')),
    mute: solid('M1 9h5l7-6-2 18-5-6H1Z')+line('m15 15 7-6m-6 0 5 6'),
    search: cut('M6 2h9l4 4v8l-5 5H6l-4-4V6ZM7 5 5 7v7l2 2h6l3-3V7l-2-2Z')+accent(line('m17 17 5 5')),
    smile: cut('M12 1 22 6v11l-10 6-10-6V6ZM5 8l6 2-2 2H6Zm14 0-6 2 2 2h3ZM6 14q6 4 12 0-6 10-12 0Z'),
    mic: solid(hull(8,1,8,14,3))+accent(line('M4 11v4l4 4h8l4-4v-4M12 19v3')),
    sliders: line('M2 7h20M2 17h20')+accent(solid('M13 3h5l-3 8h-5ZM8 13h5l-3 8H5Z')),
    info: cut('M12 1 22 6v12l-10 5-10-5V6ZM12 6h3l-.5 3h-3ZM11 11h3l-2 7H9Z'),
    grid: solid(hull(2,2,9,9)+hull(2,13,9,9)+hull(13,13,9,9)+hull(13,2,9,9)),
    list: line('M9 5h13M8 12h13M7 19h13')+accent(line('M5 4 4 6m0 5-1 2m0 5-1 2')),
  };
  // Fluent uses open contours and compact radii. Filled accents keep the main
  // action legible in small controls, even when drawn over moving video.
  const panel = box(2, 4, 20, 14, 2);
  const panes = box(3,3,7,7,1) + box(14,3,7,7,1) + box(3,14,7,7,1) + box(14,14,7,7,1);
  const landscape = box(2,3,20,18,2) + line('M3 16l5-5 6 6 3-3 5 5') + dot(15.5,8,1.8);
  const cone = line('M3 9h4l5-4v14l-5-4H3Z');
  const sound = line('M16 9a4.5 4.5 0 0 1 0 6');
  const bubble = line('M5 3h14q2 0 2 2v10q0 2-2 2h-8l-6 4v-4q-2 0-2-2V5q0-2 2-2Z');
  const fluent = {
    scenes: line('M10 4q1.2 7.8 8 9-6.8 1.1-8 9-1.2-7.9-8-9 6.8-1.2 8-9Z') + solid('M18.5 1q.6 3.9 4.5 4.5-3.9.6-4.5 4.5-.6-3.9-4.5-4.5Q17.9 4.9 18.5 1Z'),
    media: box(2,4,20,16,2.5) + solid('M9.5 7.8 16.5 12l-7 4.2Z'),
    surf: ring(12,12,9.5) + line('M2.5 12h19M12 2.5c-5.2 5.3-5.2 13.7 0 19 5.2-5.3 5.2-13.7 0-19Z'),
    hub: line('M4 3h11q2 0 2 2v7q0 2-2 2H8l-5 4v-4q-1 0-1-2V5q0-2 2-2ZM21 8v13l-5-3h-6'),
    broadcast: line('M2 9V5q0-2 2-2h16q2 0 2 2v12q0 2-2 2h-5M2.5 11A9.5 9.5 0 0 1 12 20.5M2.5 15.5a5 5 0 0 1 5 5') + dot(3,20,1.5),
    settings: line('M3 7h9m6 0h3M3 17h3m6 0h9') + ring(15,7,3) + ring(9,17,3),
    all: panes, grid: panes, studio: landscape,
    abstract: line('M2 14c4-12 7-12 10-2s6 10 10-2'),
    land: line('M2 20 10 5l8 15ZM15 14l2-4 5 10h-4') + dot(18.5,5,2),
    retro: box(2,6,20,15,2) + line('m8 2 4 4 4-4m-1 4v15') + dot(18.5,10,1.1) + dot(18.5,14,1.1),
    weather: line('M6 15a4.5 4.5 0 1 1 .5-9 6 6 0 0 1 11 2 3.5 3.5 0 0 1 .5 7m-9 2-1.5 4m6.5-4-1.5 4'),
    algo: line('M3 19v-6m6 6V5m6 14V9m6 10V3'),
    '3d': line('M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10'),
    geo: line('M2 20 10 6l8 14ZM14 4a5 5 0 1 1 5 9'),
    games: line('M7 6h10q3 0 4 6l1 5c.4 3-2.3 4-4 2l-3-3H9l-3 3c-1.7 2-4.4 1-4-2l1-5q1-6 4-6ZM6 11h4m-2-2v4') + dot(15,12,1.2) + dot(18,10,1.2),
    multi: ring(9,7.5,3.5) + line('M2 20v-1q0-5 7-5t7 5v1m0-16a3.5 3.5 0 0 1 0 7m2 3q4 1 4 5v1'),
    waves: line('M2 8q2.5 2 5 0t5 0 5 0 5 0M2 15q2.5 2 5 0t5 0 5 0 5 0'),
    screen: panel + line('M12 18v3m-5 0h10'),
    onscreen: box(2,3,20,18,2) + line('M2 8h20M8 8v13'),
    keys: box(2,5,20,14,2) + [6,10,14,18].map(x=>dot(x,9,1)+dot(x,12,1)).join('') + line('M9 15.5h6'),
    sliders: line('M6 3v3m0 6v9M18 3v9m0 6v3') + ring(6,9,3) + ring(18,15,3),
    search: ring(10.5,10.5,7.5) + line('m16 16 5.5 5.5'),
    info: ring(12,12,9.5) + dot(12,7.8,1.25) + line('M12 11.5V17'),
    home: line('M2 11 12 2l10 9M5 9v12h5v-7h4v7h5V9'),
    pin: line('M8 3h8m-7 0v7l-4 4h14l-4-4V3m-3 11v8'),
    download: line('M12 2v13m-5-5 5 5 5-5M3 16v4h18v-4'),
    external: line('M10 4H5q-2 0-2 2v13q0 2 2 2h13q2 0 2-2v-5M14 3h7v7m0-7L10 14'),
    more: dot(5,12,1.55)+dot(12,12,1.55)+dot(19,12,1.55),
    expand: line('M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6'),
    shrink: line('M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6'),
    max: box(4,4,16,16,1), restore: box(3,8,13,13,1)+line('M8 5V3h13v13h-2'),
    newWindow: box(2,4,20,16,2)+line('M8 12h8m-4-4v8'),
    displays: line('M7 15H2V4h15v3')+box(10,10,12,10,1.5),
    play: solid('M6 4.6q0-1.6 1.4-.8l13 7.4q1.4.8 0 1.6l-13 7.4q-1.4.8-1.4-.8Z'),
    pause: solid(slab(5.5,4,4.5,16,.8)+slab(14,4,4.5,16,.8)),
    stop: solid(slab(5,5,14,14,1)),
    next: solid('M4 5 16 12 4 19Z'+slab(17.5,5,2.5,14,.5)),
    prev: solid('M20 5 8 12l12 7Z'+slab(4,5,2.5,14,.5)),
    eject: solid('M3 15 12 4l9 11Z')+line('M4 19h16'),
    captions: box(2,4,20,16,2)+line('M10 9.5a3 3 0 1 0 0 5m8-5a3 3 0 1 0 0 5'),
    videos: box(2,7,20,14,2)+line('M6 3h12')+solid('M10 10 16 14 10 18Z'),
    volume: cone + sound + line('M18.5 5.5a9 9 0 0 1 0 13'),
    quiet: cone + sound, mute: cone + line('m16 9 6 6m0-6-6 6'),
    folder: line('M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM2 10h20'),
    lock: box(4.5,10,15,11,1.75)+line('M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14v3'),
    mic: box(8.5,2,7,12,3.5)+line('M5 11a7 7 0 0 0 14 0M12 18v4'),
    chat: bubble + line('M7 8h10M7 12h6'),
    join: line('M3 17v-5a9 9 0 0 1 18 0v5')+box(3,13,4.5,7,1)+box(16.5,13,4.5,7,1),
    camera: line('M2 7h5l2-3h6l2 3h5v13H2Z') + ring(12,13,3.5),
    trash: line('M3 6h18M9 3h6M6 6l1 15h10l1-15m-8 4v7m4-7v7'),
  };
  const aliases = { film: 'media', globe: 'surf', users: 'multi', sparkle: 'scenes' };
  function body(name) {
    const key = aliases[name] || name;
    const standard = filled[key]
      ? `<g class="iconLine">${icons[key]}</g><g class="iconSolid">${filled[key]}</g>`
      : icons[key];
    const variants = apex[key]
      ? `<g class="iconStandard">${standard}</g><g class="iconApex">${apex[key]}</g>`
      : standard;
    if (!fluent[key]) return variants;
    return `<g class="iconFluent">${fluent[key]}</g><g class="iconOther">${variants}</g>`;
  }
  function svg(name, size = 18, audioTab = false) {
    if (!Object.hasOwn(icons, name) && !Object.hasOwn(aliases, name)) return '';
    const attrs = audioTab ? `class="sbAud" aria-label="${name === 'mute' ? 'Tab muted' : 'Playing sound'}"` : 'aria-hidden="true"';
    return `<svg data-icon="${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${attrs}>${body(name)}</svg>`;
  }
  if (typeof document === 'undefined') {
    // Surf's isolated pages have no access to the host renderer or its styles.
    // Only substitute tokens from the bundled templates, before any page data arrives.
    module.exports = function renderIcons(html, pack = 'fluent') {
      const sharp = pack === 'apex', bold = sharp || pack === 'solid';
      return html.replace(/__DRIFT_ICON_(\w+)__/g, (_, name) => {
        const path = (pack === 'fluent' && fluent[name]) || (sharp && apex[name]) || (bold && filled[name]) || icons[name];
        if (!path) throw new Error('Unknown Surf icon: ' + name);
        const detail = sharp ? '#33dff8' : pack === 'duo' ? 'var(--accent)' : 'currentColor';
        const art = path.replaceAll('class="detail"', `style="color:${detail};stroke:currentColor"`)
          .replaceAll('fill-opacity=".13"', pack === 'outline' || pack === 'fluent' ? 'fill-opacity="0"' : 'fill-opacity=".15"');
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${bold ? 2.4 : 1.9}" stroke-linecap="${sharp ? 'square' : 'round'}" stroke-linejoin="${sharp ? 'bevel' : 'round'}" aria-hidden="true">${art}</svg>`;
      });
    };
    return;
  }
  for (const el of document.querySelectorAll('svg[data-icon]')) el.innerHTML = body(el.dataset.icon);
  window.driftIcons = { svg };
})();
