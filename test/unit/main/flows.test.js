'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const { PNG } = require('pngjs');
const { mainHarness, makeImage } = require('../../helpers/main-harness');
const flush = () => new Promise(resolve => setImmediate(resolve));

test('source application resolves the bundled model in the project', async t => {
  let model;
  const h = mainHarness(t, { createWorker: async (language, _oem, options) => {
    model = path.join(options.langPath, language + '.traineddata');
    return { setParameters: async () => {}, terminate: async () => {} };
  } });
  await h.evaluate('screenOcrWorker.initialize()');
  assert.equal(model, path.resolve(__dirname, '../../../resources/ocr/eng.traineddata'));
  assert.ok(fs.existsSync(model));
});

test('game capture selects the correct display and scales to actual thumbnail pixels', async t => {
  let cropped;
  const primary = makeImage(640, 360); const crop = primary.crop;
  primary.crop = bounds => { cropped = bounds; return crop(bounds); };
  const h = mainHarness(t, { getSources: async () => [{ display_id: '99', thumbnail: makeImage(1, 1) }, { display_id: '1', thumbnail: primary }] });
  await h.invoke('set-game-mode-enabled', true);
  await h.invoke('complete-capture-translate', { x: 100, y: 200, width: 300, height: 100 });
  assert.deepEqual(JSON.parse(JSON.stringify(cropped)), { x: 50, y: 100, width: 150, height: 50 });
  const result = h.windows[0].messages.find(([channel]) => channel === 'capture-result')?.[1];
  assert.equal(result.original, 'Hello world'); assert.equal(result.translation, 'Translation');
});
test('disabling Game mode suppresses in-flight capture results', async t => {
  let finish;
  const h = mainHarness(t, { createWorker: async () => ({ setParameters: async () => {}, recognize: () => new Promise(resolve => { finish = resolve; }), terminate: async () => {} }) });
  await h.invoke('set-game-mode-enabled', true);
  const capture = h.invoke('complete-capture-translate', { x: 10, y: 10, width: 100, height: 50 });
  await flush(); h.invoke('set-game-mode-enabled', false);
  finish({ data: { text: 'Old game', confidence: 90 } }); await capture;
  assert.equal(h.windows[0].messages.some(([channel]) => channel === 'capture-result'), false);
});
test('one-shot captures keep two-letter replies and curly contractions even if translation fails', async t => {
  const h = mainHarness(t, {
    createWorker: async () => ({ setParameters: async () => {}, terminate: async () => {},
      recognize: async () => ({ data: { text: 'No\nI can’t go.' } }) }),
    fetch: async () => { throw Error('offline'); }
  });
  h.invoke('set-game-mode-enabled', true);
  await h.invoke('complete-capture-translate', { x: 10, y: 10, width: 100, height: 50 });
  const result = h.windows[0].messages.find(([channel]) => channel === 'capture-result')[1];
  assert.equal(result.original, "No\nI can't go.");
  assert.ok(result.error);
  assert.equal(h.evaluate("cleanGameOcrText('Go')"), 'Go');
});
test('failed Game OCR reports a visible error and permits the next attempt', async t => {
  let calls = 0;
  const h = mainHarness(t, { createWorker: async () => ({ setParameters: async () => {}, recognize: async () => { if (++calls === 1) throw Error('test OCR error'); return { data: { text: 'Recovered text' } }; }, terminate: async () => {} }) });
  h.invoke('set-game-mode-enabled', true);
  await h.invoke('complete-capture-translate', { x: 0, y: 0, width: 100, height: 50 });
  await h.invoke('complete-capture-translate', { x: 0, y: 0, width: 100, height: 50 });
  const results = h.windows[0].messages.filter(([c]) => c === 'capture-result').map(([,p]) => p);
  assert.match(results[0].error, /test OCR error/); assert.equal(results[1].original, 'Recovered text');
});
test('changing the OCR area during capture discards the old screen image', async t => {
  let finish;
  const h = mainHarness(t, { getSources: () => new Promise(resolve => { finish = resolve; }) });
  await h.invoke('complete-ocr-area', { x: 0, y: 0, width: 100, height: 50 });
  const capture = h.invoke('capture-screen-subtitle-frame', 'manual');
  await h.invoke('complete-ocr-area', { x: 300, y: 200, width: 100, height: 50 });
  finish([{ display_id: '1', thumbnail: makeImage(1280, 720) }]);
  assert.equal(await capture, null);
});
test('complete OCR frame records diagnostics and rejects stale or invalid updates', async t => {
  const h = mainHarness(t);
  await h.invoke('complete-ocr-area', { x: 100, y: 100, width: 300, height: 60 });
  const frame = await h.invoke('capture-screen-subtitle-frame', 'manual');
  frame.generation = 1;
  const result = await h.invoke('recognize-screen-subtitle-frame', frame);
  assert.equal(result.text, 'Hello world');
  assert.equal(h.invoke('record-ocr-diagnostic-update', { frameId: frame.id, decision: { accepted: true, reason: 'accepted', normalizedText: 'hello world' } }), true);
  assert.equal(h.invoke('record-ocr-diagnostic-update', { frameId: -1 }), false);
  assert.equal(h.invoke('record-ocr-diagnostic-update', { frameId: frame.id, decision: {} }), false);
  assert.equal((await h.invoke('save-ocr-diagnostic-sample')).ok, true);
  assert.equal(await h.invoke('open-ocr-diagnostics-folder'), true);
  await assert.rejects(h.invoke('recognize-screen-subtitle-frame', {}), /Invalid OCR frame/);
  const saved = fs.readdirSync(path.join(h.folder, 'ocr-diagnostics'))[0];
  const metadata = JSON.parse(fs.readFileSync(path.join(h.folder, 'ocr-diagnostics', saved, 'metadata.json')));
  assert.equal(metadata.ocr.text, 'Hello world');
});
test('OCR mask preserves yellow subtitle pixels', async t => {
  const thumbnail = makeImage(1, 1, Buffer.from([20, 190, 255, 255]));
  const h = mainHarness(t, { getSources: async () => [{ display_id: '1', thumbnail }] });
  h.windows[0].hide(); // The entire synthetic display is a single yellow pixel.
  await h.invoke('complete-ocr-area', { x: 0, y: 0, width: 100, height: 50 });
  const frame = await h.invoke('capture-screen-subtitle-frame', 'automatic');
  await h.invoke('recognize-screen-subtitle-frame', { ...frame, generation: 1 });
  const png = PNG.sync.read(h.evaluate('ocrDiagnosticSamples.lastSample.ocrInputImage'));
  assert.equal(png.data[(10 * png.width + 10) * 4], 0);
  assert.equal(png.data[0], 255); // white border
});
test('primary display capture requests physical pixels, handles guarded rows and falls back on failure', async t => {
  const reads = [];
  let fallback = 0, fail = false;
  const h = mainHarness(t, {
    regionCapture: { read: async (bounds, size) => {
      reads.push({ ...bounds, size: { ...size } });
      return fail ? null : Buffer.alloc(bounds.width * bounds.height * 4);
    } },
    getSources: async () => { fallback++; return [{ display_id: '1', thumbnail: makeImage(1280, 720) }]; }
  });
  const display = h.electron.screen.getPrimaryDisplay();
  display.scaleFactor = 1.5;
  await h.invoke('complete-ocr-area', { x: 100, y: 200, width: 300, height: 50 });
  const frame = await h.invoke('capture-screen-subtitle-frame', 'automatic');
  assert.deepEqual(reads[0], { x: 150, y: 300, width: 450, height: 75, size: { width: 1920, height: 1080 } });
  assert.equal((await h.invoke('recognize-screen-subtitle-frame', { ...frame, generation: 1 })).text, '');
  h.evaluate('setAutomaticAreaFromCandidate({ x: 600, y: 900, width: 600, height: 80 }, { width: 1920, height: 1080 }, screen.getPrimaryDisplay())');
  const auto = await h.invoke('capture-screen-subtitle-frame', 'automatic');
  assert.equal(reads[1].height, 156);
  assert.equal(h.evaluate('pendingFrames.get(' + auto.id + ').crop.getSize().height'), 96);
  assert.equal(fallback, 0);
  fail = true;
  assert.ok(await h.invoke('capture-screen-subtitle-frame', 'manual'));
  assert.equal(fallback, 1);
});

test('continuous OCR reuses exact masks across changing backgrounds and skips blank crops', async t => {
  let background = 0, visible = true, calls = 0, encodes = 0;
  const h = mainHarness(t, {
    getSources: async () => {
      const data = Buffer.alloc(100 * 50 * 4, background);
      for (let i = 3; i < data.length; i += 4) data[i] = 255;
      if (visible) data.fill(255, 400, 440);
      const thumbnail = makeImage(100, 50, data);
      thumbnail.crop = () => thumbnail;
      const encode = thumbnail.toPNG;
      thumbnail.toPNG = () => { encodes++; return encode(); };
      return [{ display_id: '1', thumbnail }];
    },
    createWorker: async () => ({ setParameters: async () => {}, terminate: async () => {},
      recognize: async () => { calls++; return { data: { text: 'Hello world', confidence: 90 } }; } })
  });
  h.windows[0].hide(); // This full-display fixture contains only the video.
  await h.invoke('complete-ocr-area', { x: 0, y: 0, width: 1280, height: 720 });
  h.invoke('set-continuous-ocr', true);
  async function read(mode = 'automatic') {
    const frame = await h.invoke('capture-screen-subtitle-frame', mode);
    assert.ok(frame && !('image' in frame));
    return h.invoke('recognize-screen-subtitle-frame', { ...frame, generation: 1 });
  }
  assert.equal((await read()).text, 'Hello world');
  background = 70;
  const repeated = await read();
  assert.equal(repeated.text, 'Hello world');
  assert.equal(repeated.metrics.skipWorker, true);
  h.evaluate('frameChangeDetector.lastOcrAt = -Infinity');
  assert.equal((await read()).metrics.skipWorker, true);
  assert.equal(calls, 1);
  assert.equal(encodes, 0);
  assert.equal(h.windows[0].messages.some(([name]) => name === 'ocr-progress'), false);
  assert.equal((await h.invoke('save-ocr-diagnostic-sample')).ok, true);
  assert.equal(encodes, 1);
  await read('manual');
  assert.equal(calls, 2);
  visible = false;
  background = 140;
  assert.equal((await read()).text, '');
  assert.equal(calls, 2);
  visible = true;
  background = 0;
  assert.equal((await read()).text, 'Hello world');
  assert.equal(calls, 3);
});

test('stop invalidates pending frame IDs and cancels automatic reacquisition', async t => {
  const h = mainHarness(t);
  await h.invoke('complete-ocr-area', { x: 0, y: 0, width: 100, height: 50 });
  h.invoke('set-continuous-ocr', true);
  const frame = await h.invoke('capture-screen-subtitle-frame', 'automatic');
  h.evaluate("subtitleAreaTracker.dispatch('screenChanged'); scheduleTrackedSearch()");
  assert.ok(h.evaluate('subtitleDetectionRetryTimer'));
  h.invoke('set-continuous-ocr', false);
  assert.equal(h.evaluate('subtitleDetectionRetryTimer'), null);
  assert.equal((await h.invoke('recognize-screen-subtitle-frame', { ...frame, generation: 1 })).stale, true);
  h.invoke('set-continuous-ocr', true);
  assert.ok(await h.invoke('capture-screen-subtitle-frame', 'automatic'));
});

test('window controls reuse tool windows and reject invalid sizes and positions', async t => {
  const h = mainHarness(t);
  h.invoke('open-settings-window'); h.invoke('open-settings-window');
  h.invoke('open-dictionary-window'); h.invoke('open-dictionary-window');
  assert.equal(h.windows.length, 3);
  assert.equal(h.invoke('move-window', NaN, 0), false);
  assert.equal(h.invoke('resize-window', 0, Infinity), false);
  assert.equal(h.invoke('set-window-size', NaN, 100), false);
  h.invoke('set-window-size', 100.5, 100);
  assert.deepEqual(h.windows[0].getSize(), [620, 260]);
  h.invoke('move-window', 10.4, 20.6); h.invoke('resize-window', 100, 100);
  assert.deepEqual(h.windows[0].getPosition(), [10, 21]);
  assert.deepEqual(h.windows[0].getSize(), [720, 360]);
  assert.equal(await h.invoke('open-srt'), null);
  assert.equal(await h.invoke('export-dictionary', [], 'csv'), false);
  assert.equal(h.invoke('restore-window'), true);
  h.shortcuts.get('CommandOrControl+Shift+S')();
  assert.ok(h.windows[0].messages.some(([channel]) => channel === 'stop-ocr'));
});
test('save failure leaves the previously active OCR area intact', async t => {
  const h = mainHarness(t);
  await h.invoke('complete-ocr-area', { x: 100, y: 100, width: 200, height: 50 });
  fs.unlinkSync(path.join(h.folder, 'ui-settings.json')); fs.mkdirSync(path.join(h.folder, 'ui-settings.json'));
  await assert.rejects(h.invoke('complete-ocr-area', { x: 500, y: 500, width: 200, height: 50 }));
  assert.equal(h.evaluate('manualOcrArea.x'), 100);
});
test('phonetic and context services handle empty input and valid remote examples', async t => {
  const h = mainHarness(t, { fetch: async url => url.includes('dictionaryapi') ? { ok: true, json: async () => [{ phonetics: [{ text: '/hello/' }], meanings: [{ definitions: [{ example: 'Hello, this is a complete sentence.' }] }] }] } : { ok: true, json: async () => [[['Translation']]] } });
  assert.equal(await h.invoke('get-phonetic', ''), '');
  assert.equal(await h.invoke('get-phonetic', 'Hello'), '/hello/');
  assert.equal((await h.invoke('get-context-sentences', '')).length, 0);
  const context = await h.invoke('get-context-sentences', 'hello');
  assert.equal(context.length, 1); assert.equal(context[0].russian, 'Translation');
});
test('auto detection can find, adopt, visualize, save and release a synthetic subtitle', async t => {
  const data = Buffer.alloc(640 * 480 * 4);
  for (let i = 0; i < 24; i++) for (let y = 370; y < 377; y++) for (let x = 220 + i * 8; x < 225 + i * 8; x++) {
    if (y === 370 || y === 373 || y === 376 || x === 220 + i * 8 || x === 224 + i * 8) data.fill(255, (y * 640 + x) * 4, (y * 640 + x) * 4 + 4);
  }
  const h = mainHarness(t, { getSources: async () => [{ display_id: '1', thumbnail: makeImage(640, 480, data) }] });
  assert.equal((await h.invoke('find-subtitle-area')).error, 'DEVELOPER_MODE_DISABLED');
  await h.invoke('set-ui-setting', 'developerMode', true);
  assert.equal((await h.invoke('find-subtitle-area')).found, true);
  assert.equal((await h.invoke('save-detection-sample')).ok, true);
  assert.equal(h.invoke('use-detected-subtitle-area').ok, true);
  assert.equal(h.evaluate('activeAreaSource()'), 'automatic');
  assert.ok(h.evaluate('automaticOcrArea.width') > 180);
  assert.equal(h.invoke('stop-auto-tracking').ok, true);
  assert.equal(h.evaluate('activeOcrArea()'), null);
  assert.equal(h.invoke('use-detected-subtitle-area').error, 'NO_DETECTED_AREA');
});
test('stopping auto tracking cancels pending global detection', async t => {
  let finish;
  const h = mainHarness(t, { getSources: () => new Promise(resolve => { finish = resolve; }) });
  await h.invoke('set-ui-setting', 'developerMode', true);
  const detecting = h.invoke('find-subtitle-area');
  h.invoke('stop-auto-tracking'); finish([]);
  assert.equal((await detecting).error, 'STALE_DETECTION');
  assert.equal(h.evaluate('subtitleAreaTracker.state'), 'stopped');
});
