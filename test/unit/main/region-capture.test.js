'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { RegionCapture } = require('../../../src/main/services/region-capture');

const bounds = { x: 5, y: 7, width: 2, height: 1 };
const size = { width: 1920, height: 1080 };
function setup(t, options = {}) {
  const commands = [];
  const child = new EventEmitter();
  child.stdin = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stdin.write = buffer => commands.push(buffer);
  child.kill = () => { child.killed = true; };
  const capture = new RegionCapture('helper', { launch: () => child, ...options });
  t.after(() => capture.close());
  return { child, capture, commands };
}

test('capture reassembles chunks, repeats bounds, reconfigures and closes when idle', async t => {
  const { child, capture, commands } = setup(t, { idleMs: 5 });
  const first = capture.read(bounds, size);
  assert.deepEqual([0,4,8,12,16,20].map(i => commands[0].readInt32LE(i)), [5,7,2,1,1920,1080]);
  assert.equal(await capture.read(bounds, size), null);
  child.stdout.emit('data', Buffer.from([1, 2]));
  child.stdout.emit('data', Buffer.alloc(6, 3));
  assert.deepEqual([...(await first)], [1,2,3,3,3,3,3,3]);
  const second = capture.read(bounds, size);
  assert.deepEqual([...commands[1]], [1]);
  child.stdout.emit('data', Buffer.alloc(8));
  await second;
  const third = capture.read({ ...bounds, width: 1 }, size);
  assert.equal(commands[2][0], 0);
  assert.equal(commands[2].readInt32LE(9), 1);
  child.stdout.emit('data', Buffer.alloc(4));
  assert.equal((await third).length, 4);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(child.killed, true);
});

test('invalid coordinates, process failure, timeout and malformed replies allow fallback', async t => {
  for (const reason of ['error', 'exit', 'timeout', 'oversize']) {
    const { child, capture, commands } = setup(t, { timeoutMs: 5 });
    assert.equal(await capture.read({ ...bounds, x: -1 }, size), null);
    assert.equal(commands.length, 0);
    const pending = capture.read(bounds, size);
    if (reason === 'oversize') child.stdout.emit('data', Buffer.alloc(9));
    else if (reason !== 'timeout') child.emit(reason);
    assert.equal(await pending, null);
    assert.equal(child.killed, true);
    assert.equal(await capture.read(bounds, size), null);
    assert.equal(commands.length, 1);
  }
  const { capture } = setup(t, { launch() { throw Error('missing'); } });
  assert.equal(await capture.read(bounds, size), null);
});
