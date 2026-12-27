'use strict';
// Manual semantic review set. Report abstentions separately from valid rewrites.
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const resources = process.argv[2] ? path.resolve(process.argv[2]) : '';
const { EnglishReader } = require(path.join(resources ? path.join(resources, 'app.asar') : root, 'src/main/services/english-reader'));
const reader = new EnglishReader(path.join(resources || path.join(root, 'artifacts/runtime/english-reader'), 'runtime'),
  path.join(root, resources ? 'release' : 'artifacts/runtime/english-reader', 'model.gguf'));
const samples = [
  'Please remain seated until we reach the station.',
  'I cannot recall where I put my glasses.',
  'We have exhausted our supply of food.',
  'If you see Oliver, give him this letter.',
  'We have to leave before the storm arrives.',
  'I am reluctant to leave the village.',
  'The meeting was postponed until Friday.',
  'Can you lend me a hand with this box?',
  'She never told us about the accident.',
  'We need 3 more tickets for tonight.',
  'You should have warned me about the dog.',
  'Unless you hurry, you will miss the train.',
  'I wish I had asked her for directions.',
  'Would you mind keeping an eye on my bag?',
  'You can count on me to keep your secret.',
  'The evidence does not rule out a second suspect.',
  'It took us ages to get the engine running.',
  'I was about to call you when the lights went out.',
  'He managed to finish the job ahead of schedule.',
  'We are running out of options.',
  'I would appreciate it if you could reconsider.',
  'The delay was caused by a shortage of staff.',
  'She made it clear that she would not return.',
  'He declined the invitation without explaining why.',
  'I have no intention of changing my mind.',
  'We are under no obligation to accept this offer.',
  'It is unlikely that they will grant us permission.',
  'Had we left earlier, we might have caught the train.',
  'I would rather discuss this in private.',
  'His remarks were taken out of context.'
];
async function run() {
  assert.ok(reader.available());
  const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  let count = 0;
  try {
    for (const [i, text] of samples.entries()) {
      const level = levels[Math.floor(i / 5)];
      const start = Date.now(), value = await reader.adapt(text, level);
      if (value) count++;
      console.log(level, Date.now() - start, text, '=>', value || '[original]');
    }
    assert.equal(await reader.adapt(samples[0], 'Native'), '');
    console.log('Adapted', count, 'of', samples.length);
    assert.ok(count > 0);
    if (process.env.READER_IDLE_TEST) {
      await new Promise(resolve => setTimeout(resolve, 122000));
      assert.ok(!reader.child);
      const start = Date.now();
      assert.ok(await reader.adapt(samples[1], 'A1'));
      console.log('Reload after idle', Date.now() - start, 'ms');
    }
  } finally { reader.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
