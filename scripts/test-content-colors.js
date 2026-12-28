const assert = require('node:assert/strict');
const { extract, duration, ease, brightness } = require('../renderer/content-colors');
const frame = (rgb, red = 0, options = {}) => {
  const pixels = Buffer.alloc(32 * 18 * 4);
  for (let i = 0; i < 576; i++) {
    const color = i >= 288 && i < 288 + red ? [255, 0, 0] : rgb;
    pixels.set([...(options.bgra ? color.slice().reverse() : color), 255], i * 4);
  }
  return extract(pixels, 32, 18, options);
};
for (const options of [{}, { bgra: true, hud: true }]) {
  for (const [rgb, red, expected] of [
    [[0, 0, 255], 0, '#0000ff'],
    [[128, 128, 128], 0, '#808080'],
    [[90, 120, 150], 12, '#5a7896'],
    [[128, 128, 128], 6, '#808080'],
    [[255, 0, 0], 0, '#ff0000'],
    [[255, 255, 255], 0, '#ffffff'],
  ]) {
    const { pal } = frame(rgb, red, options);
    assert.equal(pal[2], expected);
    if (rgb[0] === rgb[2]) assert.ok(pal.every(x => /^#(..)\1\1$/.test(x)));
    if (red) assert.deepEqual(pal, frame(rgb, 0, options).pal);
    if (rgb[0] === 0) assert.match(pal[3], /^#(..)\1ff$/);
  }
}
assert.notEqual(frame([90, 120, 150], 120).pal[3], frame([90, 120, 150]).pal[3]);
assert.equal(extract(Buffer.alloc(16), 2, 2), null);
const red = [null, null, [1, 0, 0]], blue = [null, null, [0, 0, 1]];
assert.ok(duration(red, blue) < duration(red, red));
assert.ok(duration(red, blue, true) < duration(red, red, true));
assert.ok(duration(red, red, true) + 40 < 250); // ease and accent refresh finish before the next Surf frame
assert.equal(ease(250, duration(red, blue)), 1);
assert.equal(ease(0, 650), 0);
const split = (n, previous) => {
  const pixels = Buffer.alloc(400);
  for (let i = 0; i < 100; i++) pixels.set(i < n ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
  return extract(pixels, 10, 10, { previous });
};
const prior = split(51);
assert.equal(split(49, prior).pal[2], '#ff0000');
assert.equal(split(35, prior).pal[2], '#0000ff');
assert.equal(split(0, prior).pal[2], '#0000ff');
const grey = v => frame([v, v, v]);
for (const stop of [0, 1]) {
  assert.ok(grey(235).pal[stop] > grey(128).pal[stop]);
  assert.ok(grey(128).pal[stop] > grey(40).pal[stop]);
}
const bars = Buffer.alloc(32 * 18 * 4);
for (let i = 0; i < 32 * 18; i++) {
  const v = i < 64 || i >= 512 ? 0 : 128;
  bars.set([v, v, v, 255], 4 * i);
}
assert.deepEqual(extract(bars, 32, 18, { video: true }), grey(128));
for (const vertical of [false, true]) {
  for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) {
    const border = vertical ? x < 5 || x >= 27 : y < 2 || y >= 16;
    const mark = vertical ? y === 10 : x >= 12 && x < 16;
    const v = border ? (mark ? 235 : 14 + (x + y) % 6) : 128;
    bars.set([v, v, v, 255], (32 * y + x) * 4);
  }
  assert.deepEqual(extract(bars, 32, 18, { video: true }), grey(128));
}
// Large flat shadows compete with a subject distributed across many bins.
const dark = Buffer.alloc(32 * 18 * 4);
for (let i = 0; i < 576; i++) {
  dark.set(i % 4 ? [10, 4, 3, 255] : [80 + i % 160, 20, 32, 255], i * 4);
}
const subject = extract(dark, 32, 18, { video: true }).pal[2];
assert.ok(parseInt(subject.slice(1, 3), 16) >= 100);
assert.equal(frame([0, 0, 0], 0, {video: true}).pal[2], '#000000');
assert.equal(frame([0, 0, 32], 0, {video: true}).pal[2], '#000040');
assert.equal(brightness(null, [0, 0, 0], 0, 0), 1);
assert.ok(brightness(.07, [0, 0, 0], 0, 0) >= 1);
console.log('Content palette checks passed');
