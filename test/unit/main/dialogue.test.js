'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mainHarness, makeImage } = require('../../helpers/main-harness');
const { rendererHarness } = require('../../helpers/renderer-harness');
const { dialogueRows, translateDialogue, formatDialogue, dialoguePlacement } = require('../../../src/main/services/dialogue');
const { DialogueWatcher, sampleDialogue, sameDialogue } = require('../../../src/main/services/dialogue-watcher');

function line(text, x, y) {
  const words = text.split(' ').map(word => {
    const x0 = x;
    x += word.length * 8 + 4;
    return { text: word, confidence: 90, bbox: { x0, x1: x - 4, y0: y, y1: y + 16 } };
  });
  return { words };
}

function sample() {
  const answer = line('2. [SCOUT] *Cross the', 70, 100);
  answer.words.unshift(...line('XY', 0, 100).words);
  const lines = [
    line('Mira - Are you ready?', 40, 20),
    line('1. *Wait.*', 70, 75),
    answer, line('river.*', 92, 122)
  ];
  return { blocks: [{ paragraphs: [{ lines }] }], imageSize: { width: 600, height: 200 } };
}

test('one-shot and dialogue cleanup skip noisy lines while preserving genuine English', t => {
  const h = mainHarness(t);
  const junk = 'Mure OfHOMy NOKa3sanocs, TO y fappu NOB3SPOCNeNO NULLO B NEpBOU Cepuu, Kora OH';
  const input = sample();
  input.blocks[0].paragraphs[0].lines.unshift(line(junk, 0, 0));
  assert.deepEqual(dialogueRows(input).map(row => row.text), ['Are you ready?', 'Wait.', 'Cross the river.']);
  const cleanup = h.evaluate('cleanGameOcrText');
  assert.equal(cleanup(junk + '\nWait!'), 'Wait!');
  assert.equal(cleanup(junk + ' 1@ © @ ) 119 13 13 12 G gregergerg 26.12.26'), '');
});

test('dialogue keeps speaker, numbering and tags when the provider merges replies', async () => {
  const rows = dialogueRows(sample());
  assert.deepEqual(rows.map(row => row.text), ['Are you ready?', 'Wait.', 'Cross the river.']);
  assert.equal(rows[2].bottom, 138 / 200);
  assert.equal(rows[2].left, 70 / 600);
  const responses = ['merged', 'Готовы?', 'Подождать.', 'Перейти реку.'];
  const translated = await translateDialogue(rows, async () => responses.shift());
  assert.equal(formatDialogue(translated, 'translation'), 'Mira — Готовы?\n1. *Подождать.*\n2. [SCOUT] *Перейти реку.*');
  assert.deepEqual(dialogueRows({ blocks: null }), []);
  assert.deepEqual(await translateDialogue([], assert.fail), []);
});

test('dialogue uses a click-through overlay and reuses the area until dismissed', async t => {
  let batch;
  const h = mainHarness(t, {
    createWorker: async () => ({
      setParameters: async () => {}, terminate: async () => {},
      recognize: async (_image, _options, output) => {
        assert.equal(output.blocks, true);
        return { data: sample() };
      }
    }),
    fetch: async url => {
      batch = new URL(url).searchParams.get('q');
      return { ok: true, json: async () => [[['Готовы?\nПодождать.\nПерейти реку.']]] };
    }
  });
  const hotkey = h.shortcuts.get('CommandOrControl+Shift+D');
  hotkey();
  assert.equal(h.windows[0].messages.at(-1)[1], 'dialogue');
  h.invoke('start-capture-translate', 'dialogue');
  await h.invoke('complete-capture-translate', { x: 90, y: 430, width: 300, height: 100, dialogue: true });
  const overlay = h.windows.at(-1);
  assert.equal(overlay.config.focusable, false);
  assert.equal(overlay.isVisible(), true);
  assert.ok(overlay.bounds.y + overlay.bounds.height < 430);
  assert.equal(overlay.messages[0][2], 'above');
  assert.equal(batch, 'Are you ready?\nWait.\nCross the river.');
  assert.equal(overlay.messages[0][1][2].translation, 'Перейти реку.');
  const original = h.windows[0].messages.at(-1)[1].original;
  h.invoke('dialogue-reading', original, original.replace('Cross the river.', 'Go across the river.'), false);
  assert.equal(overlay.messages.at(-1)[1][2].reading, 'Go across the river.');
  assert.equal(overlay.messages.at(-1)[1][2].translation, '');
  h.invoke('dialogue-reading', 'Old line', 'Stale text', true);
  assert.equal(overlay.messages.at(-1)[1][2].reading, 'Go across the river.');
  assert.match(h.windows[0].messages.at(-1)[1].translation, /2\. \[SCOUT\]/);
  hotkey();
  assert.ok(overlay.isDestroyed());
  h.invoke('start-capture-translate', 'dialogue');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.windows.at(-1).messages[0][0], 'dialogue-result');
  h.invoke('set-game-mode-enabled', false);
  assert.equal(h.windows.at(-1).isDestroyed(), true);
});

test('dismissed dialogue does not reappear after slow OCR completes', async t => {
  let finish;
  const h = mainHarness(t, { createWorker: async () => ({
    setParameters: async () => {}, terminate: async () => {},
    recognize: () => new Promise(resolve => { finish = resolve; })
  }) });
  h.invoke('start-capture-translate', 'dialogue');
  const pending = h.invoke('complete-capture-translate', { x: 0, y: 0, width: 300, height: 100, dialogue: true });
  await new Promise(resolve => setImmediate(resolve));
  h.shortcuts.get('CommandOrControl+Shift+D')();
  finish({ data: sample() });
  await pending;
  assert.equal(h.windows[0].messages.at(-1)[1].cancelled, true);
  assert.equal(h.windows.length, 2);
});

test('dialogue selector and overlay keep translated content as plain text', t => {
  const selector = rendererHarness(t, 'renderer/capture/capture-select.html');
  selector.document.getElementById('dialogue').click();
  selector.window.dispatchEvent(new selector.window.MouseEvent('mousedown'));
  selector.window.dispatchEvent(new selector.window.MouseEvent('mouseup', { clientX: 400, clientY: 200 }));
  assert.ok(selector.calls.find(([key]) => key === 'completeCaptureTranslate')[1].dialogue);
  const overlay = rendererHarness(t, 'renderer/overlays/dialogue/dialogue.html');
  overlay.events.onDialogueResult(dialogueRows(sample()).map(row => ({ ...row, translation: '<img>' })));
  assert.equal(overlay.document.querySelectorAll('.choice').length, 2);
  assert.equal(overlay.document.querySelector('.speaker').textContent, 'Mira');
  assert.equal(overlay.document.querySelector('img'), null);
  overlay.events.onDialogueResult(dialogueRows(sample()).map(row => ({ ...row, translation: 'Перевод' })), 'paired');
  assert.equal(overlay.document.querySelector('.original').textContent, 'Are you ready?');
});

function frame(left, brightness = 155) {
  const width = 300, height = 100;
  const data = Buffer.alloc(width * height * 4, 33);
  if (left !== null) {
    for (let y = 50; y < 70; y++) {
      for (let x = left; x < left + 60; x += 8) data.fill(brightness, (y * width + x) * 4, (y * width + x + 3) * 4);
    }
  }
  return { data, width, height };
}

test('live dialogue automatically replaces the list, hides between conversations and stops', async t => {
  let current = frame(40), calls = 0;
  const h = mainHarness(t, {
    settings: { targetLanguage: 'en' },
    getSources: async () => [{ display_id: '1', thumbnail: makeImage(current.width, current.height, current.data) }],
    createWorker: async () => ({
      setParameters: async () => {}, terminate: async () => {},
      recognize: async () => {
        const data = sample();
        if (++calls > 1) data.blocks[0].paragraphs[0].lines[0] = line('Mira - Welcome home!', 40, 20);
        return { data };
      }
    })
  });
  h.invoke('start-capture-translate', 'dialogue');
  await h.invoke('complete-capture-translate', { x: 0, y: 0, width: 1280, height: 720, dialogue: true });
  const watcher = h.evaluate('dialogueWatcher');
  t.after(() => watcher.stop());
  const poll = () => { clearTimeout(watcher.timer); return watcher.poll(); };
  const overlay = h.windows.at(-1);
  assert.match(overlay.messages[0][1][0].translation, /ready/);
  current = frame(40, 220);
  await poll();
  await poll();
  assert.equal(calls, 1);
  assert.equal(overlay.isVisible(), true);
  current = frame(160);
  await poll();
  assert.equal(overlay.isVisible(), false);
  await poll();
  assert.equal(calls, 2);
  assert.equal(h.windows.at(-1), overlay);
  assert.equal(overlay.messages.at(-1)[1][0].translation, 'Welcome home!');
  current = frame(null);
  await poll();
  await poll();
  assert.equal(overlay.isVisible(), false);
  assert.equal(calls, 2);
  current = frame(40);
  await poll();
  await poll();
  assert.equal(overlay.isVisible(), true);
  h.shortcuts.get('CommandOrControl+Shift+D')();
  await poll();
  assert.equal(calls, 3);
  assert.equal(overlay.isDestroyed(), true);
});

test('a changing dialogue retires slow work and retries transient failures', async t => {
  let current = frame(40), finish, reads = 0, errors = 0, active;
  const watcher = new DialogueWatcher({
    capture: async () => current, clear: () => {}, report: () => errors++,
    read: async (_bitmap, valid) => {
      reads++;
      if (reads === 1) await new Promise(resolve => { finish = resolve; });
      if (reads === 2) throw Error('temporary error');
      active = valid();
    }
  });
  watcher.schedule = () => {};
  t.after(() => watcher.stop());
  const slow = watcher.poll();
  await new Promise(resolve => setImmediate(resolve));
  current = frame(120);
  await watcher.poll();
  await watcher.poll();
  assert.equal(reads, 1);
  finish();
  await slow;
  assert.equal(active, false);
  await watcher.poll();
  assert.equal(errors, 1);
  await watcher.poll();
  assert.equal(reads, 2);
  watcher.retryAt = 0;
  await watcher.poll();
  assert.equal(active, true);
  assert.equal(reads, 3);
});

test('dialogue strokes tolerate brightness drift but distinguish different replies', () => {
  const a = sampleDialogue(frame(40));
  assert.equal(sameDialogue(a, sampleDialogue(frame(40, 150))), true);
  assert.equal(sameDialogue(a, sampleDialogue(frame(90))), false);
});

test('placement stays outside the selected area or displays both languages if space is limited', () => {
  const display = { bounds: { x: -1280, y: 0, width: 1280, height: 720 } };
  const place = area => dialoguePlacement(area, display);
  const below = place({ x: 60, y: 20, width: 900, height: 260 });
  assert.equal(below.position, 'below');
  assert.ok(below.bounds.y > 280);
  const side = place({ x: 0, y: 0, width: 600, height: 680 });
  assert.equal(side.position, 'side');
  assert.ok(side.bounds.x > -680);
  assert.equal(place({ x: 0, y: 0, width: 1200, height: 640 }).position, 'paired');
});

test('main panel displays both languages on successive live updates and provides a stop button', async t => {
  const h = rendererHarness(t, 'renderer/main/index.html');
  await h.flush();
  await h.events.onCaptureRequested('dialogue');
  await h.events.onCaptureResult({ dialogue: true, original: 'Hello', translation: 'Привет' });
  assert.equal(h.document.getElementById('originalDetails').hidden, false);
  await h.events.onCaptureResult({ dialogue: true, original: 'Wait', translation: 'Жди' });
  assert.equal(h.document.getElementById('englishText').textContent, 'Wait');
  assert.equal(h.document.getElementById('russianText').textContent, 'Жди');
  const button = h.document.getElementById('playPause');
  assert.equal(button.textContent, 'Stop translation');
  button.click();
  assert.ok(h.calls.some(([name, value]) => name === 'setGameModeEnabled' && value === false));
  await h.events.onCaptureResult({ dialogueStopped: true });
  assert.equal(h.document.getElementById('editOriginal').disabled, false);
});

test('dialogues in English-only mode make no remote request, then translate current structured choices once', async t=>{
  let count=0;
  const h=mainHarness(t,{
    createWorker:async()=>({ setParameters:async()=>{},terminate:async()=>{},recognize:async()=>({data:sample()}) }),
    fetch:async()=>{ count++; return {ok:true,json:async()=>[[['Готовы?\nЖдать.\nПерейти реку.']]]}; }
  });
  h.invoke('dialogue-reading','','',false);
  h.invoke('start-capture-translate','dialogue');
  await h.invoke('complete-capture-translate',{x:40,y:460,width:500,height:120,dialogue:true});
  t.after(()=>h.evaluate('closeDialogue()'));
  const {original,translation}=h.windows[0].messages.at(-1)[1];
  assert.match(original,/Are you ready/);
  assert.equal(translation,'');
  assert.equal(count,0);
  h.invoke('dialogue-reading',original,'',true);
  const text=await h.invoke('translate-current',original);
  assert.match(text,/2\. \[SCOUT\] \*Перейти реку\.\*/);
  assert.equal(count,1);
  assert.equal(h.windows.at(-1).messages.at(-1)[1][1].translation,'Ждать.');
});
