const test = require('node:test');
const assert = require('node:assert/strict');
const { FrameChangeDetector } = require('../../../src/shared/ocr/frame-change-detector');
function frame(value, width = 8, height = 8) { const data = Buffer.alloc(width * height * 4, value); for (let i = 3; i < data.length; i += 4) data[i] = 255; return { data, size: { width, height } }; }
test('detects first, identical, minor, significant, appearance, disappearance, and resized frames', () => {
  const detector = new FrameChangeDetector({ threshold: 0.05, forcedIntervalMs: 1000 }); const black = frame(0); const gray = frame(2); const white = frame(255);
  assert.equal(detector.inspect(black.data, black.size, 0).changed, true);
  assert.equal(detector.inspect(black.data, black.size, 1).changed, false);
  assert.equal(detector.inspect(gray.data, gray.size, 2).changed, false);
  assert.equal(detector.inspect(white.data, white.size, 3).changed, true);
  assert.equal(detector.inspect(black.data, black.size, 4).changed, true);
  assert.equal(detector.inspect(black.data, { width: 4, height: 4 }, 5).changed, true);
});
test('reset, forced interval, and invalid buffers are safe', () => {
  const detector = new FrameChangeDetector({ forcedIntervalMs: 10 }); const item = frame(0);
  detector.inspect(item.data, item.size, 0); assert.equal(detector.inspect(item.data, item.size, 11).forced, true);
  detector.reset(); assert.equal(detector.inspect(item.data, item.size, 12).changed, true);
  assert.equal(detector.inspect(Buffer.alloc(1), item.size, 13).changed, true);
});

test('a short caption can appear, change and disappear before the forced refresh', () => {
  const detector = new FrameChangeDetector();
  const { data, size } = frame(20, 1500, 200);
  const inspect = time => detector.inspect(data, size, time);
  function draw(x, color) {
    for (let y = 100; y < 124; y++) for (let i = 0; i < 4; i++) {
      for (let dx = 0; dx < 5; dx++) data.set(color, (y * size.width + x + i * 12 + dx) * 4);
    }
  }
  inspect(0);
  draw(700, [255, 255, 255, 255]);
  const appeared = inspect(200);
  assert.ok(appeared.score < detector.threshold);
  assert.equal(appeared.imageChanged, true);
  assert.equal(inspect(400).changed, false);
  draw(700, [20, 20, 20, 255]);
  draw(760, [10, 205, 255, 255]);
  assert.equal(inspect(600).imageChanged, true);
  draw(760, [20, 20, 20, 255]);
  assert.equal(inspect(800).imageChanged, true);
  draw(760, [150, 150, 150, 255]);
  assert.equal(inspect(900).imageChanged, true);
});

test('isolated specks and a uniform fade across the brightness threshold stay quiet', () => {
  const detector = new FrameChangeDetector();
  const a = frame(204, 500, 140), b = frame(207, 500, 140);
  detector.inspect(a.data, a.size, 0);
  assert.equal(detector.inspect(b.data, b.size, 200).changed, false);
  b.data.fill(0, 0, 32);
  assert.equal(detector.inspect(b.data, b.size, 400).changed, false);
});
