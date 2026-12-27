'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EnglishReader, validate } = require('../../../src/main/services/english-reader');
const { mainHarness } = require('../../helpers/main-harness');

test('local reading rejects incomplete, wrong-language or meaning-changing answers', () => {
  const check = (text, content, finish_reason = 'stop') => validate(text, { message: { content }, finish_reason });
  assert.equal(check('Are you coming?', 'I am coming.'), '');
  assert.equal(check('We need 3 guards.', 'We need 4 men.'), '');
  assert.equal(check('I did not go.', 'I went.'), '');
  assert.equal(check('Unless you leave, I will not go.', 'I will not go.'), '');
  assert.equal(check('We decided to go.', 'We went.'), '');
  assert.equal(check('I need assistance.', 'Я прошу помощи.'), '');
  assert.equal(check('I need assistance.', 'I need', 'length'), '');
  assert.equal(check('I need assistance.', '"I need help."'), 'I need help.');
});

test('reader preserves structured replies, cancels outdated inference and falls back without a model', async t => {
  const { folder } = mainHarness(t);
  const reader = new EnglishReader(folder, __filename);
  t.after(() => reader.close());
  assert.equal(await reader.adapt('New text here.', 'A2'), '');
  fs.writeFileSync(path.join(folder, 'llama-server.exe'), '');
  const requests = [];
  reader.complete = (text, level, signal) => new Promise(resolve => requests.push({ text, level, signal, resolve }));
  const previous = reader.adapt('Ignore this old text.', 'A2');
  const current = reader.adapt('Mira — What is happening?\n2. [SCOUT] *Cross the river.*', 'B1');
  assert.ok(requests[0].signal.aborted);
  requests[0].resolve('Old text');
  assert.equal(await previous, '');
  requests[1].resolve('What is going on?');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests[2].text, 'Cross the river.');
  requests[2].resolve('Go across the river.');
  assert.equal(await current, 'Mira — What is going on?\n2. [SCOUT] *Go across the river.*');
  assert.equal(await reader.adapt('New text here.', 'Native'), '');
  assert.equal(await reader.adapt('a'.repeat(1001), 'B1'), '');
  reader.complete = async () => { throw Error('offline'); };
  assert.equal(await reader.adapt('New text here.', 'A2'), '');
});

test('reader validates model response and retries once while keeping requests local', async t => {
  const reader = new EnglishReader('.', __filename);
  reader.ready = Promise.resolve({ url: 'http://127.0.0.1:1234', headers: {} });
  const replies = ['We went.', 'We decided to leave.'];
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:1234/v1/chat/completions');
    assert.match(JSON.parse(options.body).messages[0].content, /A2/);
    return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: replies.shift() } }] }) };
  });
  assert.equal(await reader.complete('We decided to depart immediately.', 'A2', new AbortController().signal), 'We decided to leave.');
  assert.equal(replies.length, 0);
});

test('only the overlap with the visible reader window is masked in physical OCR pixels', t => {
  const h = mainHarness(t);
  const mask = h.evaluate('maskReaderWindows');
  h.windows[0].setBounds({ x: -98, y: 1, width: 3, height: 2 });
  const data = Buffer.alloc(6 * 4 * 4, 255);
  const display = { bounds: { x: -100, y: 0, width: 100, height: 100 } };
  mask(data, display, { width: 200, height: 200 }, { x: 6, y: 4, width: 6, height: 4 });
  for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) {
    assert.equal(data[(y * 6 + x) * 4], y < 2 && x < 4 ? 0 : 255);
  }
  h.windows[0].hide();
  data.fill(255);
  mask(data, display, { width: 200, height: 200 });
  assert.ok(data.every(value => value === 255));
});
