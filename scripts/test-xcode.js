// node --test scripts/test-xcode.js — exercise replay and backpressure without a GPU or a large video.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

test('late viewers share the new conversion while the original keeps playing', async (t) => {
  const processes = [], cp = require('child_process');
  t.mock.method(cp, 'execFile', (_bin, args, _opts, cb) => cb(null, args.includes('-encoders') ? ' V..... libx264' : '', ''));
  t.mock.method(cp, 'spawn', () => {
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { pause() { this.paused = true; }, resume() { this.paused = false; } });
    child.stderr = new EventEmitter();
    child.kill = () => { child.killed = true; };
    processes.push(child);
    return child;
  });
  const xc = require('../xcode')(() => 'ffmpeg');
  t.after(() => xc.stopAll());
  async function join(key = 'movie') {
    const res = Object.assign(new EventEmitter(), {
      bytes: 0, writeHead(code) { assert.equal(code, 200); },
      write(chunk) { this.bytes += chunk.length; return !this.blocked; },
      end() { this.writableEnded = true; },
    });
    await xc.serve({}, res, { key, input: 'video.mp4' });
    return res;
  }
  const a = await join(), chunk = Buffer.alloc(1e6);
  const send = (i, n) => { for (let j = 0; j < n; j++) processes[i].stdout.emit('data', chunk); };
  send(0, 49);
  const b = await join();
  send(1, 2);
  const c = await join(), d = await join();
  assert.equal(processes.length, 2);
  assert.equal(c.bytes, b.bytes);
  assert.equal(d.bytes, b.bytes);
  send(0, 1);
  assert.equal(a.bytes, 50e6);
  c.blocked = true;
  send(1, 8);
  assert.ok(processes[1].stdout.paused);
  c.blocked = false;
  c.emit('drain');
  assert.equal(c.bytes, 10e6);
  assert.ok(!processes[1].stdout.paused);
  a.emit('close');
  assert.equal(xc.active(), 1);
  assert.ok(processes[0].killed);
  const e = await join();
  assert.equal(e.bytes, b.bytes);
  assert.equal(processes.length, 2);
  const other = await join('different');
  assert.equal(other.bytes, 0);
  assert.equal(xc.active(), 2);
  send(2, 1);
});
