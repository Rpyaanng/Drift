// Private exhibition tables. Only views and animation frames leave this module.
// Never use the live wallet, a room connection, or the settlement/reward handlers.
const { createWallet } = require('./wallet');
const ID = 'drift-demo';
const random = n => Math.floor(Math.random() * n);
const pick = a => a[random(a.length)];

// Drawing helpers for Sketch's 1600 × 1000 sheet (palette indices 0..14 from renderer/sketch.js).
const pen = (c, p, w = 2) => ({ k: 'pen', c, w, p: p.map(Math.round) });
const dot = (c, x, y, w = 2) => ({ k: 'pen', c, w, p: [Math.round(x), Math.round(y)] });
const fill = (c, x, y) => ({ k: 'fill', c, p: [Math.round(x), Math.round(y)] });
const arc = (c, cx, cy, rx, ry, a0, a1, n = 14, w = 2) => {
  const p = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * (i / n);
    p.push(Math.round(cx + Math.cos(a) * rx), Math.round(cy + Math.sin(a) * ry));
  }
  return { k: 'pen', c, w, p };
};
const oval = (c, cx, cy, rx, ry, n = 18, w = 2) => {
  const op = arc(c, cx, cy, rx, ry, 0, Math.PI * 2, n, w);
  op.p[op.p.length - 2] = op.p[0];
  op.p[op.p.length - 1] = op.p[1];
  return op;
};
const star = (c, cx, cy, r1, r2, pts = 5, w = 1) => {
  const p = [];
  for (let i = 0; i <= pts * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / pts, r = i % 2 ? r2 : r1;
    p.push(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r));
  }
  p[p.length - 2] = p[0]; p[p.length - 1] = p[1];
  return { k: 'pen', c, w, p };
};
const wave = (c, x0, x1, y, amp, cycles, n = 20, w = 2) => {
  const p = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    p.push(Math.round(x0 + (x1 - x0) * f), Math.round(y + Math.sin(f * Math.PI * 2 * cycles) * amp));
  }
  return { k: 'pen', c, w, p };
};

const pictures = {
  sailboat: [
    oval(6, 260, 190, 65, 65, 16, 2), fill(6, 260, 190),
    pen(14, [400,610,1200,610,1080,750,530,750,400,610]), fill(14, 800, 680),
    pen(0, [800,610,800,130]),
    pen(4, [770,170,450,560,770,560,770,170]), fill(4, 670, 470),
    pen(10, [840,230,1110,560,840,560,840,230]), fill(10, 930, 470),
    pen(4, [800,130,980,175,800,215,800,130]), fill(4, 860, 175),
    wave(11, 130, 1470, 775, 22, 4), wave(10, 320, 1260, 865, 16, 3),
  ],
  cat: [
    pen(0, [460,470,450,170,650,320,950,320,1150,170,1140,470,1170,620,1060,770,900,830,700,830,540,770,430,620,460,470]),
    fill(5, 800, 560),
    pen(13, [495,390,490,240,610,335,495,390]), fill(13, 525, 330),
    pen(13, [1105,390,1110,240,990,335,1105,390]), fill(13, 1075, 330),
    pen(14, [750,335,750,415], 1), pen(14, [800,330,800,430], 1), pen(14, [850,335,850,415], 1),
    pen(0, [560,520,620,465,680,520]), pen(0, [920,520,980,465,1040,520]),
    oval(13, 565, 585, 32, 18, 12, 1), oval(13, 1035, 585, 32, 18, 12, 1),
    pen(13, [755,585,845,585,800,635,755,585]), fill(13, 800, 602),
    pen(0, [685,660,740,695,800,640,860,695,915,660]),
    pen(0, [590,610,250,555], 1), pen(0, [590,655,250,705], 1),
    pen(0, [1010,610,1350,555], 1), pen(0, [1010,655,1350,705], 1),
  ],
  rocket: [
    pen(0, [650,660,650,410,710,230,800,110,890,230,950,410,950,660,650,660]),
    fill(2, 800, 540),
    pen(4, [710,230,800,110,890,230,710,230]), fill(4, 800, 190),
    pen(4, [650,480,510,640,510,760,650,660,650,480]), fill(4, 580, 650),
    pen(4, [950,480,1090,640,1090,760,950,660,950,480]), fill(4, 1020, 650),
    oval(10, 800, 380, 72, 72, 16, 2), fill(10, 800, 380),
    pen(5, [695,670,725,840,770,780,800,945,845,790,890,840,910,670,695,670]), fill(6, 800, 770),
    oval(12, 310, 290, 68, 68, 16, 2), fill(12, 310, 290),
    arc(6, 310, 290, 125, 30, -0.35, Math.PI + 0.35, 14, 1),
    star(6, 1230, 260, 48, 20), star(6, 1180, 520, 32, 14), star(6, 370, 580, 30, 12),
  ],
  ufo: [
    pen(6, [660,440,940,440,1150,920,450,920,660,440], 1), fill(6, 800, 620),
    arc(0, 800, 360, 160, 150, Math.PI, Math.PI * 2, 16, 2),
    pen(0, [640,360,960,360]), fill(10, 800, 270),
    oval(0, 800, 310, 55, 48, 14, 1), fill(7, 800, 310),
    dot(0, 778, 302, 2), dot(0, 822, 302, 2),
    pen(7, [770,265,745,220], 1), dot(7, 742, 215, 1),
    pen(7, [830,265,855,220], 1), dot(7, 858, 215, 1),
    oval(0, 800, 405, 315, 78, 22, 2), fill(1, 800, 415),
    dot(4, 580, 410, 2), dot(7, 690, 435, 2), dot(10, 800, 442, 2), dot(13, 910, 435, 2), dot(6, 1020, 410, 2),
    oval(0, 800, 645, 34, 34, 14, 1), dot(0, 788, 638, 0), dot(0, 812, 638, 0), oval(0, 800, 662, 10, 12, 10, 0),
    pen(0, [800,680,800,790], 1), pen(0, [800,705,720,645], 1), pen(0, [800,705,880,645], 1),
    pen(0, [800,790,745,870], 1), pen(0, [800,790,855,870], 1),
    pen(4, [695,620,665,595], 1), pen(4, [905,620,935,595], 1),
    star(6, 260, 210, 42, 18), star(6, 1340, 230, 46, 20), star(6, 1280, 560, 28, 12),
  ],
  'couch potato': [
    pen(0, [300,380,1300,380,1300,740,300,740,300,380]), fill(4, 420, 500),
    pen(0, [220,510,360,510,360,775,220,775,220,510]), fill(4, 290, 640),
    pen(0, [1240,510,1380,510,1380,775,1240,775,1240,510]), fill(4, 1310, 640),
    pen(0, [360,655,1240,655], 1), pen(0, [360,775,1240,775]),
    pen(14, [295,775,295,845], 2), pen(14, [1305,775,1305,845], 2),
    oval(0, 800, 540, 215, 165, 22, 2), fill(14, 800, 540),
    dot(0, 660, 470, 0), dot(0, 935, 480, 0), dot(0, 680, 625, 0), dot(0, 920, 610, 0),
    pen(0, [705,490,770,490], 1), arc(0, 738, 492, 24, 18, 0, Math.PI, 10, 1),
    pen(0, [830,490,895,490], 1), arc(0, 862, 492, 24, 18, 0, Math.PI, 10, 1),
    oval(13, 680, 540, 24, 14, 10, 1), oval(13, 920, 540, 24, 14, 10, 1),
    arc(0, 800, 550, 55, 32, 0.15, Math.PI - 0.15, 12, 1),
    pen(0, [995,555,1100,515], 1),
    pen(0, [1090,465,1155,465,1155,565,1090,565,1090,465], 1), fill(1, 1122, 515), dot(4, 1122, 485, 1),
    pen(0, [605,565,530,610], 1),
    oval(10, 890, 285, 18, 18, 10, 1), oval(10, 955, 220, 30, 26, 12, 1), oval(10, 1045, 160, 46, 36, 14, 1),
  ],
  pizza: [
    pen(0, [440,250,1160,250,800,880,440,250]), fill(6, 800, 520),
    pen(0, [410,250,410,165,1190,165,1190,250,410,250]), fill(5, 800, 205),
    pen(6, [510,410,475,495,535,455]), pen(6, [1090,410,1125,495,1065,455]),
    oval(4, 650, 330, 44, 44, 14, 1), fill(4, 650, 330),
    oval(4, 965, 340, 42, 42, 14, 1), fill(4, 965, 340),
    oval(4, 805, 675, 44, 44, 14, 1), fill(4, 805, 675),
    dot(8, 795, 320, 2), dot(8, 710, 610, 2), dot(8, 895, 585, 2),
    pen(0, [615,415,775,415,755,495,635,495,615,415]), fill(0, 695, 455),
    pen(0, [825,415,985,415,965,495,845,495,825,415]), fill(0, 905, 455),
    pen(0, [775,435,825,435]), pen(3, [650,435,685,475], 1), pen(3, [860,435,895,475], 1),
    arc(0, 800, 530, 75, 45, 0.2, Math.PI - 0.2, 12, 2),
  ],
  shark: [
    pen(0, [520,760,575,450,710,285,915,295,1055,475,1105,760,520,760]), fill(2, 800, 430),
    pen(0, [1045,480,1235,425,1115,610,1045,480]), fill(2, 1125, 495),
    pen(0, [600,545,1000,545,955,705,645,705,600,545]), fill(4, 800, 625),
    pen(3, [620,552,665,605,710,552,755,608,800,552,845,608,890,552,935,605,980,552], 1),
    pen(3, [665,698,710,648,755,698,800,645,845,698,890,648,935,698], 1),
    oval(3, 700, 425, 34, 34, 12, 1), dot(0, 706, 425, 2),
    oval(3, 915, 425, 34, 34, 12, 1), dot(0, 909, 425, 2),
    pen(0, [735,288,815,105,895,288,735,288]), fill(13, 815, 225),
    dot(6, 815, 95, 2), dot(10, 795, 210, 1), dot(6, 838, 245, 1), dot(3, 818, 175, 1),
    wave(11, 140, 1460, 765, 24, 4), wave(10, 260, 1340, 860, 18, 3),
  ],
  ghost: [
    pen(12, [580,760,580,350,620,235,705,175,800,155,895,175,980,235,1020,350,1020,760,945,700,870,770,800,700,730,770,655,700,580,760]),
    fill(3, 800, 460),
    pen(12, [580,460,465,405,495,525,580,535]),
    pen(12, [1020,460,1135,405,1105,525,1020,535]),
    oval(0, 720, 385, 36, 46, 14, 1), fill(0, 720, 385), dot(3, 732, 368, 1),
    oval(0, 880, 385, 36, 46, 14, 1), fill(0, 880, 385), dot(3, 892, 368, 1),
    oval(13, 650, 455, 26, 15, 10, 1), oval(13, 950, 455, 26, 15, 10, 1),
    oval(0, 800, 505, 32, 42, 14, 2),
    pen(0, [1165,245,1215,205,1245,235,1275,205,1325,245,1275,260,1245,280,1215,260,1165,245], 1),
    star(6, 360, 270, 36, 15), star(10, 1260, 560, 32, 13), star(13, 410, 670, 26, 11),
  ],
  't-rex': [
    pen(0, [740,170,1160,170,1160,340,945,340,945,395,1110,395,1085,460,825,460,740,405,740,170]),
    fill(7, 900, 260),
    pen(0, [740,405,565,560,320,615,525,700,745,735,905,670,905,460,740,405]),
    fill(7, 730, 595),
    pen(0, [685,725,650,860,730,860]), pen(0, [825,705,830,860,910,860]),
    pen(0, [895,515,965,530,980,510], 1), pen(0, [895,560,960,572,975,552], 1),
    oval(6, 855, 240, 28, 28, 12, 1), fill(6, 855, 240), dot(0, 862, 240, 1),
    pen(0, [815,205,895,220], 1),
    pen(3, [965,345,990,382,1015,345,1040,382,1065,345,1090,382,1115,345], 1),
    pen(8, [685,445,635,435,660,485], 1), pen(8, [605,515,555,510,580,555], 1),
    pen(8, [510,575,465,565,485,605], 1),
  ],
  cactus: [
    oval(6, 1300, 195, 68, 68, 16, 2), fill(6, 1300, 195),
    pen(6, [1200,195,1155,195], 1), pen(6, [1300,295,1300,340], 1), pen(6, [1230,265,1195,300], 1),
    wave(5, 140, 1460, 825, 20, 2),
    pen(0, [720,825,720,265,755,210,800,195,845,210,880,265,880,825,720,825]), fill(8, 800, 560),
    pen(0, [720,565,575,565,545,525,545,395,585,365,625,395,625,490,720,490,720,565]), fill(8, 585, 450),
    pen(0, [880,615,1025,615,1055,575,1055,445,1015,415,975,445,975,540,880,540,880,615]), fill(8, 1015, 500),
    oval(13, 770, 165, 24, 24, 10, 1), fill(13, 770, 165),
    oval(13, 830, 165, 24, 24, 10, 1), fill(13, 830, 165),
    oval(13, 800, 135, 24, 24, 10, 1), fill(13, 800, 135),
    dot(6, 800, 168, 2),
    pen(0, [725,320,792,320,785,375,732,375,725,320]), fill(0, 758, 348),
    pen(0, [808,320,875,320,868,375,815,375,808,320]), fill(0, 842, 348),
    pen(0, [792,338,808,338]), arc(0, 800, 410, 38, 22, 0.2, Math.PI - 0.2, 10, 1),
    pen(0, [715,650,685,640], 0), pen(0, [885,685,915,675], 0), pen(0, [540,445,515,435], 0), pen(0, [1060,495,1085,485], 0),
  ],
  octopus: [
    oval(0, 800, 345, 195, 175, 22, 2), fill(12, 800, 290),
    pen(12, [635,445,525,535,435,495,385,590,455,665]),
    pen(12, [675,495,595,635,500,725,555,820,635,775]),
    pen(12, [745,515,720,675,680,795,735,865]),
    pen(12, [855,515,880,675,920,795,865,865]),
    pen(12, [925,495,1005,635,1100,725,1045,820,965,775]),
    pen(12, [965,445,1075,535,1165,495,1215,590,1145,665]),
    oval(3, 725, 360, 48, 48, 14, 1), fill(3, 725, 360), dot(0, 740, 362, 2),
    oval(3, 875, 360, 48, 48, 14, 1), fill(3, 875, 360), dot(0, 860, 362, 2),
    arc(0, 800, 430, 52, 28, 0.15, Math.PI - 0.15, 10, 2),
    dot(13, 470, 560, 1), dot(13, 565, 735, 1), dot(13, 1035, 735, 1), dot(13, 1130, 560, 1),
    oval(10, 355, 295, 34, 34, 12, 1), oval(10, 425, 195, 22, 22, 10, 1),
    oval(10, 1245, 275, 38, 38, 12, 1), oval(10, 1175, 175, 20, 20, 10, 1),
  ],
  robot: [
    pen(0, [800,220,775,185,825,155,800,125], 1), dot(4, 800, 110, 2),
    pen(0, [620,220,980,220,980,450,620,450,620,220]), fill(2, 800, 335),
    oval(0, 725, 315, 38, 38, 14, 1), fill(6, 725, 315), dot(0, 725, 315, 1),
    oval(0, 875, 315, 28, 28, 14, 1), fill(6, 875, 315), dot(0, 875, 315, 1),
    pen(0, [695,395,730,375,765,410,800,375,835,410,870,375,905,395], 1),
    pen(0, [565,485,1035,485,1035,775,565,775,565,485]), fill(10, 800, 630),
    pen(0, [635,545,965,545,965,635,635,635,635,545], 1), fill(0, 800, 590),
    pen(7, [660,590,715,590,745,560,775,620,810,565,840,590,940,590], 1),
    dot(4, 675, 705, 2), dot(6, 755, 705, 2), dot(7, 835, 705, 2), dot(13, 915, 705, 2),
    pen(0, [565,555,485,595,445,545,385,585]), pen(0, [365,545,385,585,355,625], 1),
    pen(0, [1035,555,1115,595,1155,545,1215,585]), pen(0, [1235,545,1215,585,1245,625], 1),
    pen(0, [695,775,695,885,635,885]), pen(0, [905,775,905,885,965,885]),
  ],
  volcano: [
    pen(0, [330,850,645,375,955,375,1270,850,330,850]), fill(14, 800, 720),
    pen(4, [655,375,715,530,770,445,830,595,885,460,945,375,655,375]), fill(5, 800, 445),
    pen(4, [775,370,720,210,615,245]), pen(5, [800,370,800,155]), pen(4, [825,370,885,205,990,245]),
    oval(1, 695, 195, 75, 55, 14, 2), oval(1, 805, 145, 90, 62, 14, 2), oval(1, 915, 195, 75, 55, 14, 2),
    dot(6, 610, 275, 2), dot(5, 1005, 285, 2), dot(4, 710, 295, 2), dot(6, 900, 295, 2),
    oval(0, 1375, 725, 26, 26, 12, 1),
    pen(0, [1375,752,1360,815], 1), pen(0, [1370,770,1325,730], 1), pen(0, [1370,770,1425,735], 1),
    pen(0, [1360,815,1325,865], 1), pen(0, [1360,815,1410,855], 1),
    pen(1, [1295,755,1265,755], 0), pen(1, [1290,795,1255,795], 0),
  ],
  penguin: [
    oval(0, 800, 540, 195, 275, 22, 2), fill(0, 800, 340),
    oval(3, 800, 595, 128, 190, 20, 1), fill(3, 800, 595),
    pen(0, [610,490,495,595,565,645,630,575]), pen(0, [990,490,1105,595,1035,645,970,575]),
    oval(3, 735, 360, 32, 32, 12, 1), fill(3, 735, 360), dot(0, 742, 360, 1),
    oval(3, 865, 360, 32, 32, 12, 1), fill(3, 865, 360), dot(0, 858, 360, 1),
    pen(5, [755,395,845,395,800,450,755,395]), fill(5, 800, 415),
    pen(4, [635,455,965,455,965,505,635,505,635,455]), fill(4, 800, 480),
    pen(4, [945,480,1085,515,1055,580,925,505,945,480]), fill(4, 1020, 530),
    pen(5, [680,815,765,815,750,855,665,855,680,815]), fill(5, 715, 835),
    pen(5, [835,815,920,815,935,855,850,855,835,815]), fill(5, 885, 835),
    star(10, 365, 260, 34, 14), star(10, 1245, 290, 38, 16), star(10, 425, 745, 26, 11),
  ],
  wizard: [
    pen(0, [520,415,745,115,965,415,520,415]), fill(12, 745, 290),
    oval(0, 745, 420, 295, 48, 20, 2), fill(12, 540, 420),
    star(6, 745, 255, 36, 15), star(6, 675, 355, 22, 10), star(6, 820, 350, 22, 10),
    arc(0, 745, 465, 145, 130, 0, Math.PI, 16, 2),
    pen(2, [650,490,715,478], 2), pen(2, [775,478,840,490], 2),
    dot(0, 688, 518, 2), dot(0, 802, 518, 2),
    arc(0, 745, 555, 22, 18, -0.2, Math.PI + 0.2, 10, 1),
    pen(1, [600,565,645,745,745,865,845,745,890,565,815,610,745,590,675,610,600,565]),
    fill(3, 745, 705),
    pen(14, [965,690,1195,465], 2),
    star(6, 1235, 420, 56, 22), star(13, 1335, 315, 34, 14), star(10, 1330, 530, 32, 13),
    arc(10, 1185, 365, 110, 80, -2.4, -0.3, 12, 1),
    dot(6, 1110, 305, 1), dot(13, 1385, 435, 1), dot(10, 1245, 275, 1),
  ],
};

const quips = {
  sailboat: ['big wet triangle', 'floating taco', 'pirate uber', 'shark buffet', 'fancy bathtub'],
  cat: ['angry loaf', 'tiny furry landlord', '3am zoomies', 'keyboard warmer', 'suspicious potato'],
  rocket: ['spicy crayon', 'flying burrito', 'wifi router', 'very loud pencil', 'space carrot'],
  ufo: ['flying sombrero', 'angry pancake', 'my uber is here', 'floating roomba', 'spicy frisbee'],
  'couch potato': ['me on sunday', 'chubby meatball', 'lazy chicken nugget', 'nap champion', 'sentient hashbrown'],
  pizza: ['cool triangle', 'cheesy sunglasses', 'rad dorito', 'italian boomerang', 'party slice'],
  shark: ['birthday fish', 'spicy dolphin', 'pool noodle with teeth', 'party torpedo', 'bitey submarine'],
  ghost: ['floating napkin', 'spooky marshmallow', 'haunted bedsheet', 'lost laundry', 'boo blob'],
  't-rex': ['cannot clap', 'angry pickle', 'tiny arms club', 'big green chicken', 'chonky lizard'],
  cactus: ['forbidden hug', 'spicy cucumber', 'cool pickle', 'desert high five', 'prickly roommate'],
  octopus: ['spaghetti monster', 'eight-armed hug', 'purple mop', 'wiggle boss', 'aquatic noodles'],
  robot: ['angry toaster', 'walking microwave', 'beep boop box', 'smart fridge', 'tin can guy'],
  volcano: ['spicy mountain', 'forbidden fondue', 'angry anthill', 'floor is lava', 'hot potato hill'],
  penguin: ['fancy bowling pin', 'tuxedo chicken', 'chubby torpedo', 'cold waiter', 'waddle buddy'],
  wizard: ['sparkly traffic cone', 'party gnome', 'glitter grandpa', 'magic mop', 'pointy beard'],
};

function createDemo(game, now = Date.now) {
  const rules = require('./' + game);
  const wallet = createWallet({ start: 5000, owns: id => id === ID });
  const times = game === 'sketch' ? { start: 900, reveal: 3200, over: 4500, draw: 18000 }
    : { done: 3500, show: 4000, think: [650, 1450] };
  const table = rules.createTable({ now, wallet, times, fill: 4, autoplay: true, solo: game === 'sketch' ? 'artist' : undefined, words: Object.keys(pictures) });
  const sketchGuessers = [ID, 'milo', 'sunny'];
  if (game === 'sketch') {
    table.sit('artist', 'Pip');
    table.sit(ID, 'Drift');
    table.sit('milo', 'Milo');
    table.sit('sunny', 'Sunny');
  } else {
    table.sit(ID, 'Drift');
  }
  let next = now() + (game === 'sketch' ? 1850 : 850), version = -1, rev = -1, from = 0, target = 0, stroke = 0;
  let quipPool = null, solveOrder = null, nextQuip = 0;
  const move = (action, key, amount) => table.move(ID, { do: action, key, amount });

  // Keep the falling piece and its landing preview aimed at the same place as the bot.
  let plan;
  function pulsePlan(v) {
    const p = v.round?.players.find(player => player.id === ID);
    if (!p?.alive) return null;
    const key = [v.round.n, p.activeIdx, p.activeBonus].join(':');
    if (plan?.key !== key) {
      const piece = rules.pieceAt(v.round.seed, p.activeIdx, p.activeBonus);
      plan = { key, ...rules.chooseBotDrop(rules.unpackBoard(p.board), piece, random) };
    }
    return plan;
  }

  function play(v, t) {
    const seat = v.seats?.[v.you];
    switch (game) {
      case 'blackjack':
        if (v.phase === 'betting' && !seat.bet) table.bet(ID, pick([25,50,100]));
        else if (seat.insure) table.insure(ID, false);
        else if (seat.can.length) {
          const hand = seat.hands[v.turn.hand];
          const hit = hand.n < 12 || (hand.n < 17 && (v.dealer.total >= 7 || v.dealer.total <= 3)) || (hand.soft && hand.n < 18);
          table.act(ID, hand.n === 11 && seat.can.includes('double') ? 'double' : hit ? 'hit' : 'stand');
        }
        return 1450;
      case 'poker':
        return 1500; // The table's own opponents also play the foreground seat.
      case 'derby':
      case 'roulette':
        if (v.phase === 'betting' && !seat.ready) {
          const race = game === 'derby', n = seat.bets.length;
          if (n >= (race ? 2 : 3)) move(race ? 'race' : 'spin');
          else move('bet', race ? (n ? 'p' : 'w') + random(5) : n ? String(random(37)) : pick(['red','black']), n ? 25 : 50);
        }
        return 950;
      case 'pachinko':
        move('hold', undefined, 40 + random(35));
        return 2400;
      case 'pusher':
        move('drop', undefined, Math.round(170 + 110 * Math.sin(t / 2380)));
        return 900 + random(600);
      case 'crane':
        if (v.step === 'ready') {
          target = pick(table._items()).x;
          move('play');
        } else if (v.step === 'move') {
          const c = table._claw(), brake = require('./renderer/crane-board').SWING.brake;
          if (c.cx + c.cv * Math.abs(c.cv) / (2 * brake) >= target) move('drop');
        }
        return v.step === 'move' || v.step === 'ready' ? 50 : 350;
      case 'stacker': {
        const go = seat.go;
        if (!go || go.state === 'over') { move('play'); return 650; }
        if (go.state === 'choose') { move(random(4) ? 'on' : 'cash'); return 800; }
        const r = go.row;
        if (!r) return 100;
        const top = go.stack.at(-1);
        const aim = top ? top[0] : Math.floor((v.cols - r.w) / 2);
        const x = rules.pos(r, t, v.cols);
        if (t > r.t0 + 220 && (x === aim || (Math.abs(x - aim) === 1 && random(10) === 0))) {
          move('drop', String(r.n), x);
          return 850;
        }
        return 25;
      }
      case 'scratch': {
        const c = seat.card;
        if (!c || c.done) move('buy');
        else move('reveal', String([0,1,2,5,4,3,6,7,8].find(i => c.cells[i] === null)));
        return c?.left === 1 ? 3200 : 600;
      }
      case 'mines': {
        const g = seat.game;
        if (g?.state !== 'play') {
          target = 4 + random(6);
          move('start', String(2 + random(4)), 50);
        } else if (g.picked.length >= target) move('cash');
        else move('pick', String(pick(Array.from({ length: 25 }, (_, i) => i).filter(i => !g.picked.includes(i)))));
        return table.view(ID).seats[v.you].game?.state === 'play' ? 900 : 2900;
      }
      case 'pulse':
        if (v.phase === 'lobby' || v.round?.canRematch) move('start', 'bots');
        else if (v.phase === 'playing') {
          const p = v.round.players.find(player => player.id === ID);
          if (p?.alive) {
            const pos = pulsePlan(v);
            if (p.surge >= 100 && !p.surgeBars) move('surge');
            move('drop', [pos.col, pos.rot, p.activeIdx].join(','));
          }
        }
        return 1050 + random(450);
      case 'sketch':
        if (v.phase === 'choosing') {
          stroke = 0;
          quipPool = null; solveOrder = null; nextQuip = 0;
          table.move('artist', { do: 'pick', key: random(3) });
          return 700;
        } else if (v.phase === 'drawing') {
          const word = table.view('artist').word, lines = pictures[word];
          if (!quipPool) {
            quipPool = [...(quips[word] || [])].sort(() => Math.random() - 0.5);
            solveOrder = [...sketchGuessers].sort(() => Math.random() - 0.5);
            nextQuip = Math.max(2, Math.floor(lines.length * 0.25));
          }
          if (stroke < lines.length) {
            const op = lines[stroke++];
            table.move('artist', { do: 'ink', op: { ...op, s: stroke, q: stroke } });
            if (stroke >= nextQuip && quipPool.length) {
              table.move(pick(sketchGuessers), { do: 'guess', text: quipPool.pop() });
              nextQuip = stroke + Math.max(2, Math.floor(lines.length / 4));
            }
            return Math.min(700, Math.max(240, Math.floor(11500 / (lines.length + 1))));
          }
          const who = solveOrder.shift();
          if (who) table.move(who, { do: 'guess', text: word });
          return 650;
        }
        return 950;
    }
  }

  // A new display joins at the current turn without advancing the clock or consuming deltas.
  function view() {
    const v = table.view(ID);
    if (game === 'pulse') v.aim = pulsePlan(v);
    return v;
  }
  function snapshot() {
    const update = { v: view() };
    if (table.ink) {
      const list = table.ink(0);
      update.ink = { rev: table.inkRev, from: table.inkLen - list.length, list };
    }
    return update;
  }
  function tick() {
    table.tick();
    const t = now();
    if (t >= next) {
      if (wallet.peek(ID).chips < 500) wallet.set(ID, { chips: 5000 });
      next = t + play(table.view(ID), t);
    }
    const update = {};
    if (table.ink && (rev !== table.inkRev || from !== table.inkLen)) {
      const list = table.ink(rev === table.inkRev ? from : 0);
      rev = table.inkRev; from = table.inkLen;
      update.ink = { rev, from: from - list.length, list };
    }
    if (version !== table.version) {
      version = table.version;
      update.v = view();
    }
    return update;
  }
  return { tick, snapshot, interval: game === 'stacker' ? 25 : table.tickMs || 150 };
}

module.exports = { createDemo };
