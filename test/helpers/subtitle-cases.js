'use strict';
const fs = require('node:fs');
const path = require('node:path');

function captionVariant(PNG, input, scale, brightness) {
  const image = new PNG({ width: Math.floor(input.width / scale), height: Math.floor(input.height / scale) });
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const pixel = (y * image.width + x) * 4;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let i = 0; i < scale; i++) for (let j = 0; j < scale; j++) {
        sum += input.data[((y * scale + i) * input.width + x * scale + j) * 4 + c];
      }
      image.data[pixel + c] = sum / (scale * scale) * brightness(x / image.width, y / image.height);
    }
    image.data[pixel + 3] = 255;
  }
  return image;
}

// Use the runtime's PNG decoder for both source and packaged checks.
function* subtitleCases(PNG) {
  for (const [fixture, expected] of [
    ['subtitle.png', 'Hello world. This is a subtitle.'],
    ['subtitle-noisy.png', "Okay guys, so we're in Vietnam and"],
    ['subtitle-two-lines.png', "Wait! Don't go. There are 2 doors."]
  ]) {
    const input = PNG.sync.read(fs.readFileSync(path.join(__dirname, '../fixtures', fixture)));
    yield { input, fixture, expected };
    if (fixture === 'subtitle.png' || fixture === 'subtitle-two-lines.png') {
      const mixed = (x, y) => (fixture === 'subtitle.png' ? x < 0.3 : y < 0.5) ? 1 : 0.76;
      for (const [name, scale, brightness] of [
        ['dim', 1, () => 0.6], ['mixed', 1, mixed], ['tiny', 3, () => 1],
        ['small', 2, () => 1], ['small dim', 2, () => 0.8], ['small mixed', 2, mixed]
      ]) {
        yield { input: captionVariant(PNG, input, scale, brightness), fixture: fixture + ' ' + name, expected };
      }
    }
    if (fixture === 'subtitle-noisy.png') {
      // Move the scenery inside the crop so that edge filtering alone cannot remove it.
      const padded = new PNG({ width: 1500, height: 200 });
      for (let i = 3; i < padded.data.length; i += 4) padded.data[i] = 255;
      PNG.bitblt(input, padded, 0, 0, input.width, input.height, 50, 12);
      yield { input: padded, fixture: 'wide crop with interior highlights', expected };
    }
  }
}

async function verifyReaderFixtures(PNG, service, prepare, utils) {
  const assert = require('node:assert/strict');
  const expected = { blank: '', clock: '', hud: '', russian: '', short: 'No!',
    sky: 'Take the second path.', choices: '1. Wait for me. 2. Open the door.' };
  for (const [name, value] of Object.entries(expected)) {
    const input = PNG.sync.read(fs.readFileSync(path.join(__dirname, '../fixtures/reader-' + name + '.png')));
    const frame = prepare({ ...input, pixelOrder: 'rgba' });
    const data = frame.empty ? { text: '' } : (await service.recognize(frame.image)).data;
    const text = utils.cleanScreenOcrText(data.text);
    const valid = utils.evaluateOcrResult({ text, confidence: data.confidence }).accepted;
    assert.equal(valid ? text : '', value, name + ' subtitle decision');
  }
}
module.exports = { subtitleCases, verifyReaderFixtures };
