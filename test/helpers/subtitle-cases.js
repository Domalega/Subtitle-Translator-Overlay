'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Use the runtime's PNG decoder for both source and packaged checks.
function* subtitleCases(PNG) {
  for (const [fixture, expected] of [
    ['subtitle.png', 'Hello world. This is a subtitle.'],
    ['subtitle-noisy.png', "Okay guys, so we're in Vietnam and"],
    ['subtitle-two-lines.png', "Wait! Don't go. There are 2 doors."]
  ]) {
    const input = PNG.sync.read(fs.readFileSync(path.join(__dirname, '../fixtures', fixture)));
    yield { input, fixture, expected };
    if (fixture === 'subtitle-noisy.png') {
      // Move the scenery inside the crop so that edge filtering alone cannot remove it.
      const padded = new PNG({ width: 1500, height: 200 });
      for (let i = 3; i < padded.data.length; i += 4) padded.data[i] = 255;
      PNG.bitblt(input, padded, 0, 0, input.width, input.height, 50, 12);
      yield { input: padded, fixture: 'wide crop with interior highlights', expected };
    }
  }
}

module.exports = { subtitleCases };
