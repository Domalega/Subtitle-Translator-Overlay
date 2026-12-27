'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze, levels } = require('../../../src/shared/english-lesson');
const { rendererHarness } = require('../../helpers/renderer-harness');

const sample = "I can't figure out what's going on.";
test('graded readings keep the source and seven distinct study prompts', () => {
  const versions = levels.map(level => analyze(sample, level));
  assert.equal(versions.length, 7);
  assert.equal(new Set(versions.map(v => v.prompt)).size, 7);
  assert.equal(new Set(versions.map(v => v.alternative || v.source)).size, 7);
  assert.equal(versions[6].alternative, '');
  assert.equal(versions[1].source, sample);
  assert.deepEqual(versions[1].hits.map(hit => hit.text), ["can't figure out", "what's going on"]);
  assert.equal(analyze('I have just seen 2 ships.', 'B1').focus.meaning, 'Present Perfect');
  assert.equal(analyze('We’re waiting here.', 'A2').focus.text, 'We’re waiting');
  assert.equal(analyze('We’re waiting here.', 'A2').alternative, 'We are waiting here.');
  assert.equal(analyze('Locate the ship in the vicinity of the island.', 'A2').alternative, 'Find the ship near the island.');
  assert.equal(analyze('Were it not for you, I would be lost.', 'C2').focus.level, 'C2');
});

test('register quiz explains the right answer, resets on level change and is local', async t => {
  const { click, el, window, calls, flush } = await setup(t);
  click('openLesson');
  const level = value => {
    el('lessonLevel').value = value;
    el('lessonLevel').dispatchEvent(new window.Event('change'));
  };
  level('C2');
  click('reviewScene');
  await flush();
  assert.match(el('reviewQuestion').textContent, /официальном письме/);
  const choices = [...el('reviewChoices').children];
  const formal = choices.find(label => label.textContent.includes('determine'));
  const casual = choices.find(label => label !== formal);
  casual.click();
  assert.match(el('reviewFeedback').textContent, /Ответ — .*determine/);
  assert.match(el('reviewFeedback').textContent, /растерянность/);
  assert.equal(el('reviewChoices').children.length, 0);
  click('reviewScene');
  click('reviewScene');
  await flush();
  assert.equal(el('reviewFeedback').textContent, '');
  [...el('reviewChoices').children].find(label => label.textContent === formal.textContent).click();
  assert.match(el('reviewFeedback').textContent, /Верно/);
  click('reviewScene');
  level('A1');
  click('reviewScene');
  await flush();
  assert.equal(el('reviewFeedback').textContent, '');
  assert.match(el('reviewQuestion').textContent, /перевести/);
  assert.equal(calls.some(([name]) => name === 'studyGrade'), false);
  assert.equal(calls.some(([name]) => name.startsWith('translate')), false);
  assert.equal(analyze('We need to figure out the code.', 'C2').quiz.pair[0], 'determine');
  assert.equal(analyze('We need to figure out the code.', 'Native').quiz.pair[0], 'figure out');
  assert.equal(analyze('I need to go.', 'A2').quiz.pair[0], 'We need to leave now.');
  assert.equal(analyze('Hello!', 'B2').quiz, null);
});

test('cloze feedback identifies a mistake after correct words and compares the attempt', async t => {
  const { click, el } = await setup(t);
  click('openLesson');
  click('practice');
  el('recallAnswer').value = "can't find out";
  el('recall').requestSubmit();
  assert.match(el('recallResult').textContent, /№2/);
  click('showAnswer');
  assert.match(el('lessonNote').textContent, /can't find out/);
  assert.match(el('lessonNote').textContent, /can't figure out/);
});

test('one-shot source remains available to study offline without a stale translation', async t => {
  const { click, events, el, flush } = await setup(t);
  click('captureTranslate');
  await flush();
  await events.onCaptureResult({ original: 'No', error: 'offline' });
  assert.equal(el('originalDetails').hidden, false);
  click('openLesson');
  assert.equal(el('lessonSource').textContent, 'No');
  assert.equal(el('lessonTranslation').hidden, true);
});

test('local rewrites respect boundaries, ambiguous contractions, negation, numbers and line breaks', () => {
  const source = '1. I won’t leave now.\n2. Don’t leave 2 men behind!';
  assert.equal(analyze(source, 'A1').alternative, '1. I will not leave now.\n2. Do not leave 2 men behind!');
  assert.equal(analyze(source, 'C1').alternative, '');
  for (const text of ["Don't you know?", "I'd stay.", 'configuration', 'red-green', '123']) {
    assert.equal(analyze(text, 'A1').alternative, '');
  }
  assert.equal(analyze('123', 'B1').focus, null);
  const hits = analyze("I'm here. I'm ready.", 'A1').hits;
  assert.deepEqual(hits.map(item => item.start), [0, 10]);
});

async function setup(t, overrides) {
  const h = rendererHarness(t, 'renderer/main/index.html', overrides);
  await h.flush();
  const el = id => h.document.getElementById(id);
  const line = (original, translation) => h.events.onCaptureResult({ dialogue: true, original, translation });
  const click = id => el(id).click();
  t.after(() => assert.deepEqual(h.errors, []));
  return { ...h, el, line, click };
}

test('demo teaches offline, persists level and reading preference, and checks answers with curly apostrophes', async t => {
  const { el, click, calls, window } = await setup(t);
  click('openLesson');
  assert.equal(el('lineNumber').textContent, 'Пример');
  assert.deepEqual([...el('lessonLevel').options].map(option => option.text), ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'Native']);
  assert.equal(el('lessonLevel').value, 'A2');
  assert.equal(el('lessonSource').textContent, sample);
  assert.equal(el('lessonTranslation').hidden, false);
  click('practice');
  assert.equal(el('lessonSource').textContent, "I _____ what's going on.");
  assert.equal(el('lessonVariant').hidden, true);
  el('recallAnswer').value = 'can';
  el('recall').requestSubmit();
  assert.match(el('recallResult').textContent, /ещё/);
  el('recallAnswer').value = '  CAN’T  figure out ';
  el('recall').requestSubmit();
  assert.match(el('lessonNote').textContent, /Верно/);
  click('practice');
  click('showAnswer');
  assert.match(el('lessonNote').textContent, /Ответ/);
  el('lessonLevel').value = 'Native';
  el('lessonLevel').dispatchEvent(new window.Event('change'));
  assert.equal(el('lessonVariant').hidden, true);
  assert.equal(el('lessonTranslation').hidden, false);
  assert.equal(window.localStorage.getItem('lesson-level'), 'Native');
  click('showRussian');
  assert.equal(el('lessonTranslation').hidden, true);
  assert.equal(window.localStorage.getItem('lesson-russian'), 'off');
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(el('lesson').hidden, true);
  assert.equal(calls.some(([name]) => name.startsWith('translate')), false);
});

test('live dialogue does not replace a lesson mid-exercise, history stays bounded, and target changes close it', async t => {
  const { el, line, click, events, flush, window } = await setup(t);
  for (let i = 0; i < 21; i++) await line('Line ' + i, 'Строка ' + i);
  await line('Line 20', 'Строка 20');
  click('openLesson');
  assert.equal(el('lineNumber').textContent, '20 / 20');
  click('previousLine');
  assert.equal(el('lessonSource').textContent, 'Line 19');
  click('nextLine');
  click('practice');
  await line(sample, 'Я не понимаю.');
  assert.equal(el('lessonSource').textContent, '_____ 20');
  click('lessonBack');
  assert.equal(el('englishText').textContent, sample);
  assert.match(el('readingText').textContent, /happening/);
  click('openLesson');
  el('lessonLevel').value = 'C2';
  el('lessonLevel').dispatchEvent(new window.Event('change'));
  assert.match(el('readingText').textContent, /head or tail/);
  events.onApplyUiSetting({ key: 'targetLanguage', value: 'es' });
  await flush();
  assert.equal(el('lesson').hidden, true);
  assert.equal(el('openLesson').hidden, true);
  assert.equal(el('reading').hidden, true);
});

test('late word results are ignored, phrases can be selected and saved with their actual context', async t => {
  const pending = [];
  const { el, click, line, flush, window, calls } = await setup(t, {
    translateText: () => new Promise(resolve => pending.push(resolve)),
    dictionaryAdd: async () => ({ added: true })
  });
  const original = 'Go to the old bridge. <img>';
  await line(original, 'Иди к старому мосту.');
  click('openLesson');
  const words = el('lessonSource').querySelectorAll('button');
  assert.equal(el('lessonSource').querySelector('img'), null);
  words[3].click();
  words[4].click();
  pending[1]('мост');
  pending[0]('старый');
  await flush();
  assert.equal(el('lessonMeaning').textContent, 'мост');
  words[3].dispatchEvent(new window.MouseEvent('click', { shiftKey: true }));
  assert.equal(el('lessonTerm').textContent, 'old bridge');
  click('lookupWord');
  pending[2]('старый мост');
  await flush();
  click('saveTerm');
  await flush();
  const entry = calls.find(([name]) => name === 'dictionaryAdd')[1];
  assert.equal(entry.example, original);
  assert.equal(entry.english, 'old bridge');
  assert.equal(entry.russian, 'старый мост');
  assert.equal(entry.targetLanguage, 'ru');
  assert.equal(el('saveTerm').disabled, true);
});

test('an unfinished translation cannot pair a new sentence with old Russian text', async t => {
  const { evaluate, el, click } = await setup(t);
  evaluate("outputRouter.showRecognizedText('Old'); outputRouter.showTranslation('Старая', 'Old'); outputRouter.showRecognizedText('New')");
  assert.equal(el('reading').hidden, true);
  click('openLesson');
  assert.equal(el('lessonTranslation').hidden, true);
  evaluate("outputRouter.showTranslation('Новая', 'New')");
  assert.equal(el('lessonTranslation').hidden, false);
  assert.equal(el('lessonTranslation').querySelector('p').textContent, 'Новая');
});

test('word retry, speech rate, duplicate save and offline local notes', async t => {
  const { window, el, click, flush } = await setup(t, {
    translateText: async () => { throw Error('offline'); },
    dictionaryAdd: async () => ({ duplicate: true })
  });
  const utterances = [];
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.speechSynthesis = { speak: value => utterances.push(value), cancel() {} };
  click('openLesson');
  click('listenLine');
  click('listenWord');
  assert.equal(utterances[0].text, sample);
  assert.equal(utterances[0].rate, 0.8);
  assert.equal(utterances[1].text, "can't figure out");
  el('lessonSource').querySelector('button').click();
  await flush();
  assert.match(el('lessonMeaning').textContent, /недоступен/);
  assert.equal(el('lookupWord').hidden, false);
  el('lessonChunks').lastChild.click();
  click('saveTerm');
  await flush();
  assert.equal(el('saveTerm').textContent, 'Уже в словаре');
});

test('dictionary review reveals the saved example as text after the answer', async t => {
  const h = rendererHarness(t, 'renderer/dictionary/dictionary.html', {
    dictionaryGet: async () => [{ english: 'bridge', russian: 'мост', example: 'The bridge. <img>' }]
  });
  await h.flush();
  h.document.getElementById('studyButton').click();
  await h.flush();
  const result = h.document.getElementById('studyTranslation');
  assert.equal(result.textContent, '');
  h.document.getElementById('showTranslationBtn').click();
  assert.equal(result.querySelector('.highlight').textContent, 'bridge');
  assert.equal(result.querySelector('img'), null);
  assert.deepEqual(h.errors, []);
});

test('new subtitles get asynchronous level-specific readings without pairing stale text or revealing quiz hints', async t => {
  const requests = [];
  const { el, line, click, window, flush } = await setup(t, {
    adaptEnglish: (text, level) => new Promise(resolve => requests.push({ text, level, resolve }))
  });
  const first = 'Although it was getting late, we pressed on.';
  const next = 'Despite the torrential downpour, we decided to continue.';
  await line(first, 'Мы продолжили путь.');
  await line(next, 'Мы решили продолжить.');
  requests[0].resolve('Old result');
  await flush();
  assert.equal(el('reading').hidden, true);
  assert.equal(el('englishText').textContent, next);
  assert.equal(el('russianText').hidden, false);
  assert.equal(requests[1].level, 'A2');
  click('showRussian');
  assert.equal(el('russianText').hidden, true);
  click('openLesson');
  click('practice');
  requests[1].resolve('It was raining hard. We decided to go on.');
  await flush();
  assert.equal(el('lessonVariant').hidden, true);
  click('showAnswer');
  assert.equal(el('lessonVariant').textContent, 'It was raining hard. We decided to go on.');
  assert.equal(el('lessonTranslation').hidden, true);
  click('lessonBack');
  assert.equal(requests.length, 2);
  el('lessonLevel').value = 'B2';
  el('lessonLevel').dispatchEvent(new window.Event('change'));
  assert.equal(requests[2].level, 'B2');
  assert.equal(requests[2].text, next);
  assert.equal(el('reading').hidden, true);
  requests[2].resolve('Despite the heavy rain, we chose to continue.');
  await flush();
  assert.equal(el('readingLabel').textContent, 'B2');
  assert.equal(el('readingText').textContent, 'Despite the heavy rain, we chose to continue.');
  click('showRussian');
  assert.equal(el('russianText').hidden, false);
  el('lessonLevel').value = 'Native';
  el('lessonLevel').dispatchEvent(new window.Event('change'));
  assert.equal(requests.length, 3);
  assert.equal(el('reading').hidden, true);
  assert.equal(el('englishText').textContent, next);
});

test('English-only mode updates the near-source overlay and never revives a stopped overlay', async t => {
  const { evaluate, calls, click } = await setup(t);
  evaluate('outputRouter.setDisplayMode("both"); outputRouter.showRecognizedText("' + sample + '"); outputRouter.showTranslation("Перевод", "' + sample + '")');
  const results = () => calls.filter(([id]) => id === 'showNearSourceOverlay').map(([, payload]) => payload.text);
  assert.match(results().at(-1), /happening\.\nПеревод/);
  click('showRussian');
  assert.equal(results().at(-1), "I don't understand what is happening.");
  evaluate('outputRouter.hideOverlay()');
  click('showRussian');
  assert.equal(results().length, 2);
});

test('English-only subtitles bypass translations and cache, retain history and translate only the current line on demand', async t => {
  const { evaluate, el, click, calls, flush } = await setup(t, {
    translate: () => { throw Error('unexpected translation'); },
    translateCurrent: async text => 'Перевод ' + text
  });
  click('showRussian');
  for (const text of ['Hold on.', 'Go away.']) {
    await evaluate('outputRouter.showRecognizedText("' + text + '"); screenOcrCoordinator.translateAccepted("' +
      text.toLowerCase() + '","' + text + '", screenOcrCoordinator.generation)');
  }
  assert.equal(calls.some(([name]) => name.startsWith('translate')), false);
  assert.equal(el('russianText').textContent, '');
  click('openLesson');
  assert.equal(el('lineNumber').textContent, '2 / 2');
  click('previousLine');
  assert.equal(el('lessonSource').textContent, 'Hold on.');
  click('nextLine');
  click('lessonBack');
  click('showRussian');
  await flush();
  assert.equal(el('russianText').textContent, 'Перевод Go away.');
  assert.equal(calls.filter(([name]) => name === 'translateCurrent').length,1);
});

test('temporary simpler reading, two speech targets and open comparison preserve the saved level', async t => {
  const { click, el, window } = await setup(t);
  click('openLesson');
  click('simplify');
  assert.equal(el('lessonVariant').dataset.level, 'A1');
  assert.equal(el('lessonLevel').value, 'A2');
  click('simplify');
  assert.equal(el('lessonVariant').dataset.level, 'A2');
  const heard = [];
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.speechSynthesis = { speak: value => heard.push(value.text), cancel() {} };
  click('listenLine');
  click('listenVariant');
  assert.deepEqual(heard,[sample,"I don't understand what is happening."]);
  el('lessonLevel').value='C2';
  el('lessonLevel').dispatchEvent(new window.Event('change'));
  assert.equal(el('rephrase').hidden,false);
  el('rephraseInput').value = 'I am unsure what is happening.';
  click('comparePhrase');
  assert.match(el('rephraseResult').textContent,/unsure/);
  assert.match(el('rephraseResult').textContent,/determine/);
  assert.doesNotMatch(el('rephraseResult').textContent,/Верно|Неверно/);
});

test('mini lesson covers a saved error and recent captions, freezes during live capture and grades once', async t => {
  const { click, el, line, flush, calls } = await setup(t, {
    studyCards: async () => [{ english: 'purple', example:'The door is purple.', progress: { stage:0, due:0 } }]
  });
  await line('Carry the basket.', '');
  await line(sample, '');
  await line('Can you wait?', '');
  click('openLesson');
  click('reviewScene');
  await flush();
  assert.match(el('reviewCount').textContent,/1 \/ 3/);
  assert.equal(el('reviewSource').textContent,'The door is _____.');
  await line('A new line.', '');
  assert.equal(el('reviewSource').textContent,'The door is _____.');
  el('reviewAnswer').value = 'green';
  el('sceneReview').requestSubmit();
  assert.match(el('reviewFeedback').textContent,/purple/);
  click('reviewReveal');
  click('reviewNext');
  el('reviewChoices').firstChild.click();
  click('reviewNext');
  el('reviewAnswer').value='basket';
  el('sceneReview').requestSubmit();
  click('reviewNext');
  assert.match(el('reviewSource').textContent,/из 3/);
  const grades = calls.filter(([name]) => name === 'studyGrade');
  assert.equal(grades.length,3);
  assert.equal(grades[0][2],false);
  assert.equal(grades[2][2],true);
  click('reviewNext');
  assert.equal(el('lessonLevel').disabled,false);
  click('lessonBack');
  assert.equal(el('englishText').textContent,'A new line.');
});

test('unavailable model falls back to original and explains unavailable state on the selector',async t=>{
  const { line,el,flush } = await setup(t, { adaptEnglish:async()=>({unavailable:true}) });
  await line('Bring them back.', '');
  await flush();
  assert.equal(el('lessonLevel').dataset.unavailable,'true');
  assert.match(el('lessonLevel').title,/Настройки → Перевод/);
  assert.equal(el('readingStatus').hidden, false);
  assert.match(el('readingStatus').textContent,/A2 .*Настройки → Перевод/);
  assert.equal(el('englishText').textContent,'Bring them back.');
});

test('a request is practised in a fresh situation with no definition before answering', async t => {
  const { click, line, el, flush, calls } = await setup(t);
  await line('Can you help me?', 'Можешь мне помочь?');
  click('openLesson');
  assert.equal(el('lessonQuiz'), null);
  assert.match(el('lessonMeaning').textContent, /можешь/);
  click('reviewScene');
  await flush();
  assert.equal(el('reviewSource').textContent, 'Your bag is too heavy.');
  assert.doesNotMatch(el('sceneReview').textContent, /Что означает|можешь|помочь мне|help me/i);
  assert.equal(el('reviewFeedback').textContent, '');
  const buttons = [...el('reviewChoices').children];
  assert.equal(buttons.length, 2);
  buttons.find(button => button.textContent.startsWith('Can I')).click();
  assert.match(el('reviewFeedback').textContent, /Can you carry my bag.*предлагаешь помощь/);
  assert.equal(calls.find(([name]) => name === 'studyGrade')[1].english, 'Can you');
});

test('review skips the open line and the same expression in other examples', async t => {
  const { click, line, el, flush } = await setup(t, {
    studyCards: async () => [{ english:'Can you', example:'Can you hear me?', progress:{stage:0} }]
  });
  await line('Carry the basket.', '');
  await line('Can you swim?', '');
  await line('Can you help me?', '');
  click('openLesson');
  click('reviewScene');
  await flush();
  assert.equal(el('reviewSource').textContent, 'Carry the _____.');
  assert.match(el('reviewCount').textContent, /1 \/ 1/);
});

test('cloze hides repeated words even with varied case', async t => {
  const { click, line, el } = await setup(t);
  await line('Run, run!', '');
  click('openLesson');
  click('practice');
  assert.equal(el('lessonSource').textContent, '_____, _____!');
});

test('roommate caption has six offline readings, including C2, in the main view and analysis', async t => {
  const { click, line, el, window, calls } = await setup(t);
  const text = "It's been a while since I've had a roommate.";
  await line(text, 'Давно у меня не было соседа по комнате.');
  const variants = new Set();
  for (const level of levels.slice(0, 6)) {
    el('lessonLevel').value = level;
    el('lessonLevel').dispatchEvent(new window.Event('change'));
    assert.equal(el('englishText').textContent, text);
    assert.equal(el('reading').hidden, false);
    assert.equal(el('readingLabel').textContent, level);
    assert.equal(el('readingStatus').hidden, true);
    variants.add(el('readingText').textContent);
  }
  assert.equal(variants.size, 6);
  assert.equal(variants.has(text), false);
  assert.match(el('readingText').textContent, /good long while/);
  click('openLesson');
  assert.equal(el('lessonVariant').textContent, el('readingText').textContent);
  assert.equal(el('lessonVariant').dataset.level, 'C2');
  assert.equal(calls.some(([name]) => name === 'adaptEnglish'), false);
});

test('status distinguishes slow, empty and failed rewrites and never becomes the subtitle', async t => {
  const pending = [];
  const { line, el, click, flush } = await setup(t, {
    adaptEnglish: () => new Promise(resolve => pending.push(resolve))
  });
  await line('A train arrives.', '');
  assert.match(el('readingStatus').textContent, /Готовлю/);
  pending.shift()('');
  await flush();
  assert.match(el('readingStatus').textContent, /нет отдельного варианта/);
  await line('Another train leaves.', '');
  pending.shift()({unavailable:true, failed:true});
  await flush();
  assert.match(el('readingStatus').textContent, /Не удалось/);
  assert.equal(el('readingText').textContent, '');
  click('openLesson');
  assert.equal(el('lessonStatus').textContent, el('readingStatus').textContent);
});

test('a phrasal verb opens as a unit with UK/US and a separate word action',async t=>{
  const {click,line,el,calls,flush}=await setup(t);
  await line("We're running out of water.",'У нас заканчивается вода.');
  click('openLesson');
  el('lessonSource').querySelectorAll('button')[1].click();
  assert.equal(el('lessonTerm').textContent,'run out of');
  assert.match(el('listenWord').textContent,/UK/);
  assert.match(el('listenUS').textContent,/US/);
  assert.match(el('playExample').textContent,/water/);
  assert.equal(el('lessonSource').querySelectorAll('.active').length,3);
  click('showRussian');
  assert.equal(el('lessonMeaning').hidden,true);
  assert.equal(el('exampleTranslation').textContent,'');
  click('singleWord');
  await flush();
  assert.equal(el('lessonTerm').textContent,'running');
  assert.equal(calls.some(([name])=>name==='translateText'),false);
});

test('open sense follows the scene, can be corrected and its choice is saved',async t=>{
  const {click,line,el,calls,flush}=await setup(t);
  await line('We are on the river.','Мы на реке.');
  await line('Meet me at the bank.','Встретимся на берегу.');
  click('openLesson');
  assert.equal(el('termChoices').children.length,2);
  assert.equal(el('termChoices').lastChild.getAttribute('aria-pressed'),'true');
  el('termChoices').firstChild.click();
  click('saveTerm');
  await flush();
  assert.equal(calls.find(([name])=>name==='dictionaryAdd')[1].senseId,'bank.money');
});

test('listening hides the script and replays without grading until an attempt',async t=>{
  const {click,el,window,calls,flush}=await setup(t);
  const heard=[];
  window.speechSynthesis={cancel(){},speak:voice=>heard.push(voice)};
  window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
  click('openLesson');
  click('listenReview');
  await flush();
  assert.equal(el('reviewSound').hidden,false);
  assert.equal(el('reviewChoices').children.length,0);
  assert.equal(el('reviewSource').textContent,'Слова 2–4');
  assert.equal(el('reviewFeedback').textContent,'');
  click('hearUK');
  click('hearUS');
  assert.deepEqual(heard.slice(-2).map(v=>v.lang),['en-GB','en-US']);
  assert.ok(heard.every(v=>v.text===sample));
  assert.ok(!calls.some(([name])=>name==='studyGrade'));
  el('reviewAnswer').value="can't figure out";
  el('sceneReview').requestSubmit();
  assert.equal(el('reviewSource').textContent,sample);
  assert.match(el('reviewFeedback').textContent,/Верно/);
});

test('unknown words use local English context and translated definition without losing original',async t=>{
  const {click,line,el,flush,calls}=await setup(t,{
    explainTerm:async()=>({generated:true,part:'adjective',example:'He is reluctant to go.',gloss:'Not willing.'}),
    translateText:async text=>text==='Not willing.'?'Не желающий.':'неохотно'
  });
  await line('A reluctant visitor.','Гость поневоле.');
  click('openLesson');
  el('lessonSource').querySelectorAll('button')[1].click();
  await flush();
  assert.equal(el('lessonMeaning').textContent,'Не желающий.');
  assert.match(el('lessonNote').textContent,/Not willing/);
  assert.match(el('termPart').textContent,/ИИ/);
  assert.equal(calls.find(([name])=>name==='explainTerm')[1].source,'A reluctant visitor.');
});
test('word card waits for the English definition before displaying Russian',async t=>{
  const details = Promise.withResolvers(), meaning = Promise.withResolvers();
  const {click,line,el,flush}=await setup(t,{
    explainTerm:()=>details.promise,
    translateText:async text=>text==='Not willing.' ? meaning.promise : 'неохотно'
  });
  await line('A reluctant visitor.','Гость поневоле.');
  click('openLesson');
  el('lessonSource').querySelectorAll('button')[1].click();
  await flush();
  assert.equal(el('lessonMeaning').textContent,'');
  details.resolve({generated:true,gloss:'Not willing.'});
  await flush();
  assert.equal(el('lessonNote').textContent,'Not willing.');
  assert.equal(el('lessonMeaning').textContent,'');
  meaning.resolve('Не желающий.');
  await flush();
  assert.equal(el('lessonMeaning').textContent,'Не желающий.');
});
