const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeOcrText,
  cleanScreenOcrText,
  isSimilarText,
  isLikelySubtitle,
  isGrowingSubtitle,
  evaluateOcrResult
} = require('../../../src/shared/ocr/text-utils');

test('normalizeOcrText normalizes whitespace, dash prefix, and case', () => {
  assert.equal(normalizeOcrText('  - Hello\r\n   WORLD  '), 'hello world');
});

test('isSimilarText detects slightly changed similar subtitle', () => {
  const a = 'this is a longer subtitle line with several repeated useful words';
  const b = 'this is a longer subtitle line with several useful words';
  assert.equal(isSimilarText(a, b), true);
});

test('isSimilarText rejects unrelated short text', () => {
  assert.equal(isSimilarText('hello', 'world'), false);
});

test('isLikelySubtitle rejects empty OCR', () => {
  assert.equal(isLikelySubtitle(''), false);
});

test('isLikelySubtitle rejects single OCR noise', () => {
  assert.equal(isLikelySubtitle('&&&&===='), false);
});

test('isGrowingSubtitle detects progressively growing replica', () => {
  assert.equal(isGrowingSubtitle('hello brave new world', 'hello brave'), true);
});

test('evaluateOcrResult keeps short valid game subtitles and rejects artifacts', () => {
  for (const text of ['No.', 'Go!', 'Wait!', 'Run!', 'Help!', 'Yes.']) assert.equal(evaluateOcrResult({ text, confidence: 40 }).accepted, true, text);
  assert.equal(evaluateOcrResult({ text: 'x q z @@@ ###', confidence: 80 }).accepted, false);
  assert.equal(evaluateOcrResult({ text: 'A normal looking subtitle', confidence: 10 }).reason, 'low-confidence');
});

test('evaluateOcrResult accepts a normal long YouTube subtitle with line breaks and repeated words', () => {
  const text = 'the takeaway still makes me angry when I shoot like this.\nThe king, the king of flicks.';
  assert.deepEqual(evaluateOcrResult({ text, confidence: 70 }), { accepted: true, reason: 'valid' });
});

test('evaluateOcrResult rejects isolated Latin OCR glyph artifacts', () => {
  assert.equal(evaluateOcrResult({ text: 'A A H', confidence: 90 }).accepted, false);
});

test('rejects mixed-script lookalikes and desktop fragments even at high OCR confidence', () => {
  const noise = 'Mure OfHOMy NOKa3sanocs, TO y fappu NOB3SPOCNeNO NULLO B NEpBOU Cepuu, Kora OH';
  for (const text of [noise, noise.toLowerCase(), noise.split(',')[0], 'G gregergerg 26.12.26',
    noise + ' 1@ © @ ) 119 13 13 12 G gregergerg 26.12.26', 'X M Y g x W two lots']) {
    assert.equal(evaluateOcrResult({ text, confidence: 96 }).reason, 'artifact', text);
  }
  for (const text of ["Meet R2D2 and C3PO at 12:45.", "DON'T GO. THERE ARE 2 DOORS.",
    "I can't figure out what's going on.", 'OpenAI ChatGPT', 'The code is 10 11 12 13.',
    'Talk to McDonald on 26.12.26.', 'Hahaha!', 'OK']) {
    assert.equal(evaluateOcrResult({ text, confidence: 90 }).accepted, true, text);
  }
});

test('a standalone pipe is an I only with supporting English context', () => {
  assert.equal(cleanScreenOcrText("Well | don’t know about that."), "Well I don't know about that.");
  assert.equal(cleanScreenOcrText("|’ll go."), "I'll go.");
  assert.equal(cleanScreenOcrText("Left | right |"), "Left right");
  assert.equal(cleanScreenOcrText("x| can"), "x can");
});

test('short dialogue can include an English one-letter word', () => {
  for (const text of ['I am.', "I can't!", 'I know.', 'A trap!']) {
    assert.equal(evaluateOcrResult({ text, confidence: 90 }).accepted, true, text);
    assert.equal(evaluateOcrResult({ text, confidence: 15 }).accepted, false, text);
  }
  assert.equal(evaluateOcrResult({ text: 'X noise', confidence: 95 }).accepted, false);
});

test('cleanup preserves legitimate subtitle words, numbers and short low confidence is rejected', () => {
  assert.equal(cleanScreenOcrText('Start speaking English in 2026.'), 'Start speaking English in 2026.');
  assert.equal(cleanScreenOcrText('42 people arrived.'), '42 people arrived.');
  assert.equal(evaluateOcrResult({ text: 'Go!', confidence: 5 }).accepted, false);
});
test('semantic changes in negation, numbers and word order are not OCR duplicates', () => {
  for (const verb of ['should', 'did', 'could', 'would', 'have', 'must']) {
    const line = 'We ' + verb + ' go all the way to the old house by the river tonight';
    assert.equal(isSimilarText(line, line.replace(verb, verb + "n't")), false);
  }
  assert.equal(isSimilarText('We should go to the large house now', 'We should not go to the large house now'), false);
  assert.equal(isSimilarText('There are 20 people in the room', 'There are 30 people in the room'), false);
  assert.equal(isSimilarText('The dog follows the cat outside today', 'The cat follows the dog outside today'), false);
});
test('a growing accepted subtitle is considered new content even when most words match', () => {
  const { compareSubtitleText } = require('../../../src/shared/ocr/text-utils');
  assert.equal(compareSubtitleText('This is a fairly long sentence already finished now', 'This is a fairly long sentence already finished'), 'growing');
});
