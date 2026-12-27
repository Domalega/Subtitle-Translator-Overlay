'use strict';

window.createLessonPanel = function createLessonPanel(storage, api, refreshOverlay, toggleRussian) {
  const { analyze, levels, normalize } = window.EnglishLesson;
  const el = id => document.getElementById(id);
  const panel = el('lesson'), workspace = document.querySelector('.workspace');
  const opener = el('openLesson'), picker = el('lessonLevel'), toggle = el('showRussian');
  const source = el('lessonSource'), meaning = el('lessonMeaning'), save = el('saveTerm');
  const example = { english: "I can't figure out what's going on.", russian: 'Я никак не могу понять, что происходит.' };
  const recent = [];
  let pages = [], index = 0, lesson, selection, revision = 0;
  const readings = new Map();
  let vocabulary = new window.LearnerVocabulary();
  let personalized = false, profileRevision = 0;
  async function setPersonalization(enabled,force=false) {
    if (enabled === personalized && !force) return;
    personalized = enabled;
    const id = ++profileRevision;
    const cards = enabled ? await api.studyCards().catch(()=>[]) : [];
    if (id !== profileRevision) return;
    vocabulary = new window.LearnerVocabulary(Array.isArray(cards) ? cards : []);
    readings.clear();
    requested = '';
    updateReading();
    if (!panel.hidden) markVocabulary();
  }
  api.onDictionaryChanged(()=>{ if (personalized) setPersonalization(true,true); });
  let requested = '', activeReading = '', requestId = 0, modelHintLine = '';
  let current = null, override = '', historyRequest = 0;
  const review = window.createSceneReview(api, () => ({
    pages, active: pages[index], selection, level: picker.value, demo: pages[index] === example
  }));
  const levelFor = text => override && pages[index]?.english === text ? override : picker.value;
  const canSpeak = !!(api.speakEnglish || window.speechSynthesis);
  const voice = window.StudyVoice;
  let wordTarget, scene = 0, lastLine = 0;
  el('listenWord').hidden = el('listenLine').hidden = !canSpeak;
  for (const level of levels) picker.add(new Option(level, level));
  const saved = storage.getItem('lesson-level');
  picker.value = levels.includes(saved) ? saved : 'A2';
  toggle.checked = storage.getItem('lesson-russian') !== 'off';

  function remember(english, russian) {
    if (!english?.trim()) return;
    if (Date.now() - lastLine > 45000) scene++;
    lastLine = Date.now();
    const entry = { english, russian, scene };
    if (recent.at(-1)?.english === english) recent.pop();
    recent.push(entry);
    if (recent.length > 20) recent.shift();
    // A student can open the current line before its translation arrives.
    const pending = pages.at(-1);
    if (pending?.english === english && !pending.russian && russian) {
      pending.russian = russian;
      if (pages[index] === pending) {
        el('lessonTranslation').hidden = !el('recall').hidden || !toggle.checked;
        el('lessonTranslation').querySelector('p').textContent = russian;
      }
    }
  }

  function overlayText(english, translation) {
    if (opener.hidden) return translation;
    const variant = current?.english === english ? activeReading : '';
    return toggle.checked ? [variant, translation].filter(Boolean).join('\n') : variant || english;
  }

  function showReadingStatus(target, text, reading) {
    const level = levelFor(text);
    const pending = picker.getAttribute('aria-busy') === 'true';
    const show = text && !reading && !opener.disabled && level !== 'Native' &&
      (!picker.dataset.optional || modelHintLine === text || !panel.hidden);
    target.hidden = !show;
    target.toggleAttribute('data-pending', pending);
    const detail = pending ? 'Готовлю английский вариант…'
      : picker.dataset.unavailable ? picker.title : 'Для этой реплики нет отдельного варианта';
    const message = show ? level + ' · ' + detail : '';
    if (target.textContent !== message) target.textContent = message;
  }

  function displayReading() {
    const page = pages[index];
    const variant = text => readings.get(levelFor(text) + '\n' + text) || '';
    activeReading = current ? variant(current.english) : '';
    el('reading').hidden = !activeReading || opener.disabled;
    if (panel.hidden) showReadingStatus(el('readingStatus'), current?.english, activeReading);
    el('readingLabel').textContent = levelFor(current?.english);
    if (el('readingText').textContent !== activeReading) el('readingText').textContent = activeReading;
    el('russianText').hidden = !opener.hidden && (!toggle.checked || !!current?.stale);
    if (!panel.hidden && page) {
      lesson.alternative = variant(page.english);
      showReadingStatus(el('lessonStatus'), page.english, lesson.alternative);
      const level = levelFor(page.english);
      el('lessonVariant').dataset.level = level;
      el('simplify').textContent = level === 'A1' && override ? 'Вернуть ' + picker.value : 'Проще';
      el('simplify').hidden = picker.value === 'A1';
      el('listenVariant').hidden = !canSpeak || !lesson.alternative;
      if (el('lessonVariant').textContent !== lesson.alternative) markChanges(lesson.source, lesson.alternative);
      el('lessonVariant').hidden = !lesson.alternative || !el('recall').hidden;
      el('lessonTranslation').hidden = !el('recall').hidden || !toggle.checked || !page.russian;
    }
  }

  function markChanges(original, reading) {
    const target = el('lessonVariant');
    target.replaceChildren();
    const originalWords = new Set(normalize(original).match(/[a-z']+/g));
    for (const part of reading.split(/([a-z]+(?:['’][a-z]+)?)/gi)) {
      if (!/^[a-z]/i.test(part) || originalWords.has(normalize(part))) target.append(part);
      else {
        const word = document.createElement('mark');
        word.textContent = part;
        target.append(word);
      }
    }
  }

  function updateReading() {
    const page = panel.hidden ? current : pages[index];
    const text = page?.english;
    const level = levelFor(text);
    const key = text && !opener.disabled ? level + '\n' + text : '';
    if (requested === key) { displayReading(); return; }
    if (picker.getAttribute('aria-busy') === 'true') readings.delete(requested);
    requested = key;
    const id = ++requestId;
    picker.setAttribute('aria-busy', 'false');
    picker.removeAttribute('title');
    delete picker.dataset.unavailable;
    delete picker.dataset.optional;
    if (key && !readings.has(key)) {
      const parsed = panel.hidden || override ? analyze(text, level) : lesson;
      readings.set(key, parsed.alternative);
      if (readings.size > 60) readings.delete(readings.keys().next().value);
      if (!parsed.curated && level !== 'Native' && parsed.words.length >= 2) {
        picker.setAttribute('aria-busy', 'true');
        picker.title = 'Готовлю вариант на английском…';
        const history = panel.hidden ? recent.filter(p=>p.scene===scene && p.english!==text).slice(-10).map(p=>p.english) : lesson.history;
        const hints = personalized ? vocabulary.match(text,parsed.words,window.WordSenses.find(text,history)) : [];
        api.adaptEnglish(text, level, hints.slice(0,8)).catch(() => ({ unavailable: true, failed: true })).then(value => {
          if (id !== requestId) return;
          picker.setAttribute('aria-busy', 'false');
          picker.removeAttribute('title');
          if (typeof value === 'string' && value.trim() && normalize(value) !== normalize(text)) {
            readings.set(key, value);
          } else if (value?.unavailable) {
            picker.title = value.failed ? 'Не удалось запустить локальную адаптацию. Попробуйте ещё раз.'
              : 'Скачать модель можно в разделе «Настройки → Перевод».';
            picker.dataset.unavailable = 'true';
            if (!value.failed) {
              picker.dataset.optional = 'true';
              modelHintLine ||= text;
            }
            readings.delete(key);
            if (parsed.alternative) readings.set(key, parsed.alternative);
          }
          displayReading();
          refreshOverlay();
        });
      }
    }
    displayReading();
  }

  api.onModelChanged(() => {
    modelHintLine = '';
    requested = '';
    readings.clear();
    updateReading();
  });

  function update({ english, russian, target, busy, stale }) {
    opener.hidden = el('readingControls').hidden = target !== 'ru';
    opener.disabled = busy;
    current = !opener.hidden && english.trim() ? { english, russian, stale, scene } : null;
    if ((busy || opener.hidden) && !panel.hidden) close();
    if (opener.hidden) {
      recent.length = 0;
      readings.clear();
    }
    updateReading();
  }

  // Freeze the study session while live OCR continues in the background.
  function open() {
    pages = recent.slice();
    if (current && pages.at(-1)?.english !== current.english) pages.push(current);
    if (!pages.length) pages.push(example);
    index = pages.length - 1;
    workspace.hidden = true;
    panel.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    render();
    el('lessonBack').focus();
  }

  function close() {
    revision++;
    override = '';
    historyRequest++;
    review.stop();
    voice.stop();
    pages = [];
    panel.hidden = true;
    workspace.hidden = false;
    opener.setAttribute('aria-expanded', 'false');
    updateReading();
    refreshOverlay();
    opener.focus();
  }

  async function fillHistoryTranslation() {
    const page = pages[index], id = ++historyRequest;
    if (!page || page.russian || !toggle.checked || page.english === current?.english) return;
    try {
      const value = await api.translate(page.english, 'reading-history', lesson.history);
      if (id !== historyRequest || typeof value !== 'string' || !value) return;
      page.russian = value;
      el('lessonTranslation').querySelector('p').textContent = value;
      displayReading();
    } catch { /* The English original remains available offline. */ }
  }

  function render() {
    override = '';
    voice.stop();
    const page = pages[index];
    lesson = analyze(page.english, picker.value);
    lesson.history = pages.slice(0,index).filter(p=>p.scene === page.scene).slice(-10).map(p=>p.english);
    lesson.entries = window.WordSenses.find(lesson.source,lesson.history);
    const contextHit = lesson.entries.find(hit => hit.start === lesson.focus?.start && hit.end === lesson.focus?.end);
    if (contextHit) lesson.focus = contextHit;
    else if (lesson.entries.length && !lesson.curated) lesson.focus = lesson.entries[0];
    el('previousLine').disabled = index === 0;
    el('nextLine').disabled = index === pages.length - 1;
    el('previousLine').hidden = el('nextLine').hidden = pages.length === 1;
    el('lineNumber').textContent = page === example ? 'Пример' : (index + 1) + ' / ' + pages.length;
    el('rephrase').open = false;
    el('rephraseTask').textContent = lesson.quiz?.prompt || '';
    el('rephraseInput').value = el('rephraseResult').textContent = '';
    el('lessonTranslation').querySelector('p').textContent = page.russian;
    el('lessonChunks').replaceChildren();
    const seen = new Set();
    for (const hit of lesson.hits) {
      const key = normalize(hit.text);
      if (seen.has(key)) continue;
      seen.add(key);
      const button = document.createElement('button');
      button.lang = 'en';
      button.textContent = hit.text;
      button.onclick = () => select(lesson.entries.find(entry=>entry.start===hit.start && entry.end===hit.end) || hit);
      el('lessonChunks').append(button);
    }
    showSource();
    select(lesson.focus);
    updateReading();
    fillHistoryTranslation();
    document.querySelector('.lessonContent').scrollTop = 0;
  }

  function recordAnswer(item, correct) {
    if (!item || pages[index] === example) return;
    api.studyGrade({ english: item.text, senseId:item.senseId, example: lesson.source, russian: item.meaning || '', targetLanguage: 'ru' }, correct)
      .catch(() => { el('lessonNote').textContent = 'Прогресс не сохранён. Проверьте доступ к папке data.'; });
  }

  for (const id of ['markTerms','reduceHints']) {
    const control = el(id);
    control.checked = storage.getItem(id) === 'on';
    control.onchange = () => {
      storage.setItem(id,control.checked ? 'on' : 'off');
      markVocabulary();
    };
  }

  function markVocabulary() {
    if (!lesson) return;
    const matches = vocabulary.match(lesson.source,lesson.words,lesson.entries);
    const entries = [...lesson.entries,...lesson.hits].sort((a,b)=>b.text.length-a.text.length);
    for (const button of source.querySelectorAll('button[data-offset]')) {
      const start = Number(button.dataset.offset);
      const match = matches.find(item=>start>=item.start && start<item.end);
      const word = {start,end:start+button.textContent.length,text:button.textContent};
      const annotation = el('markTerms').checked &&
        vocabulary.annotation(word,matches,entries,picker.value,el('reduceHints').checked);
      if (match) {
        button.dataset.study = match.state;
        button.title = match.state === 'known' ? 'Знакомое · два успешных повторения или больше' : 'Изучаю';
      } else if (annotation) {
        button.dataset.study = annotation;
        button.title = annotation === 'phrase' ? 'Устойчивое выражение' : 'Возможно новое слово';
      } else {
        delete button.dataset.study;
        button.removeAttribute('title');
      }
    }
  }

  function showSource() {
    source.replaceChildren();
    let offset = 0;
    for (const word of lesson.words) {
      const button = document.createElement('button');
      button.textContent = word.text;
      button.dataset.offset = word.start;
      button.onclick = event => {
        if (event.shiftKey && selection) {
          const start = Math.min(selection.start, word.start), end = Math.max(selection.end, word.end);
          select({ start, end, text: lesson.source.slice(start, end) });
          return;
        }
        const hit = lesson.entries.find(item => item.start <= word.start && word.end <= item.end) ||
          lesson.hits.find(item => item.start === word.start && item.end === word.end);
        select(hit || word, word);
        if (!hit && !word.meaning) lookup();
      };
      source.append(lesson.source.slice(offset, word.start), button);
      offset = word.end;
    }
    source.append(lesson.source.slice(offset));
    markVocabulary();
    el('lessonVariant').hidden = !lesson.alternative;
    el('lessonNotes').hidden = false;
    el('recall').hidden = true;
    el('lessonHints').hidden = false;
    el('rephrase').hidden = !lesson.quiz || levels.indexOf(picker.value) < 3 ||
      !/официаль|разговор|непринуждён/.test(lesson.quiz.prompt);
    el('practice').hidden = !lesson.focus;
  }

  function highlight() {
    for (const word of source.querySelectorAll('button')) {
      const pos = Number(word.dataset.offset);
      word.classList.toggle('active', pos >= selection.start && pos < selection.end);
    }
    for (const button of el('lessonChunks').children) {
      button.setAttribute('aria-pressed', String(normalize(button.textContent) === normalize(selection.text)));
    }
  }

  function select(item, clicked) {
    revision++;
    selection = item;
    wordTarget = clicked;
    el('lessonSelection').hidden = !item;
    if (!item) return;
    highlight();
    const rank = levels.indexOf(picker.value);
    const details = [item.gloss];
    if (rank >= 2 && item.chunk) details.push(item.chunk);
    if (rank >= 3 && item.usage) details.push(item.usage);
    if (rank >= 4 && item.synonyms) details.push(item.synonyms);
    el('lessonTerm').textContent = item.lemma || item.text;
    el('termPart').textContent = [item.part,item.generated ? 'ИИ' : ''].filter(Boolean).join(' · ');
    el('listenWord').textContent = 'UK' + (item.ipa ? ' /' + item.ipa[0] + '/' : '');
    el('listenUS').textContent = 'US' + (item.ipa ? ' /' + item.ipa[1] + '/' : '');
    el('voiceStatus').hidden = true;
    const single = el('singleWord');
    single.hidden = !clicked || clicked.text === item.text;
    single.textContent = clicked ? 'Только ' + clicked.text : '';
    meaning.textContent = item.meaning || '';
    meaning.hidden = !toggle.checked;
    el('lessonNote').textContent = details.filter(Boolean).join('\n') || (toggle.checked ? item.note || '' : '');
    el('lessonNote').lang = item.gloss ? 'en' : 'ru';
    el('termExample').hidden = !item.example;
    el('playExample').textContent = item.example || '';
    el('exampleTranslation').textContent = toggle.checked ? item.translation || '' : '';
    el('listenWord').setAttribute('aria-pressed',String(voice.accent()==='UK'));
    el('listenUS').setAttribute('aria-pressed',String(voice.accent()==='US'));
    const choices = el('termChoices');
    choices.replaceChildren();
    if (item.choices?.length > 1) {
      for (const sense of item.choices) {
        const button = document.createElement('button');
        button.textContent = toggle.checked ? sense.meaning : sense.gloss;
        button.setAttribute('aria-pressed',String(item.senseId === sense.senseId));
        button.onclick = () => select({...sense,choices:item.choices},clicked);
        choices.append(button);
      }
      meaning.hidden = true;
      if (!item.senseId) el('lessonNote').textContent = 'Which meaning fits this line?';
    }
    el('lookupWord').hidden = !!item.choices || (!!item.generated && !toggle.checked) || (!!item.meaning && toggle.checked);
    el('lookupWord').textContent = toggle.checked ? 'Узнать перевод' : 'Explain in English';
    save.hidden = !item.meaning;
    save.disabled = false;
    save.textContent = '＋ В словарь';
  }

  async function lookup() {
    const id = ++revision;
    const item = selection;
    el('lookupWord').hidden = true;
    meaning.hidden = true;
    meaning.textContent = '';
    el('lessonNote').textContent = 'Подбираю значение…';
    const local = api.explainTerm({term:item.text,source:lesson.source,history:lesson.history.join(' '),
      level:picker.value}).catch(()=>null);
    const lookupRussian = (text,scope) => api.translateText(text,'en','ru',scope)
      .then(result=>typeof result === 'string' ? result.trim() : '').catch(()=>'');
    const direct = toggle.checked ? lookupRussian(item.text,'lesson-word') : Promise.resolve('');
    const details = await local;
    if (id !== revision || selection !== item) return;
    if (details?.generated) {
      // Render the definition as soon as it is ready, without flashing an
      // unrelated isolated word translation while the explanation loads.
      const enriched = {...item,...details};
      select(enriched);
      if (!toggle.checked) return;
      const active = revision;
      const definition = await lookupRussian(details.gloss,'lesson-sense') || await direct;
      if (revision !== active || !toggle.checked) return;
      if (definition) select({...enriched,meaning:definition});
      return;
    }
    const result = await direct;
    if (id !== revision || selection !== item) return;
    if (result) {
      item.meaning = result;
      select(item);
    } else {
      meaning.hidden = !toggle.checked;
      meaning.textContent = 'Перевод недоступен';
      el('lookupWord').hidden = false;
      el('lessonNote').textContent = toggle.checked ? '' : 'No offline definition available.';
    }
  }

  el('singleWord').onclick = () => {
    const word = wordTarget;
    select(word);
    if (!word.meaning) lookup();
  };
  el('cambridge').onclick = () => api.openCambridge(selection.lemma === 'run out of' ? 'run out' : selection.lemma || selection.text);
  save.onclick = async () => {
    const id = revision;
    save.disabled = true;
    try {
      const { duplicate } = await api.dictionaryAdd({
        english: selection.text, russian: selection.meaning, targetLanguage: 'ru', senseId:selection.senseId,
        sourceText: selection.text, example: lesson.source.slice(
          Math.max(0, selection.start - 120), selection.end + 120
        ), transcription: selection.ipa ? selection.ipa.join(' · ') : ''
      });
      if (id === revision) save.textContent = duplicate ? 'Уже в словаре' : '✓ В словаре';
    } catch {
      if (id !== revision) return;
      save.disabled = false;
      save.textContent = 'Повторить сохранение';
    }
  };

  function practice() {
    revision++;
    source.textContent = window.EnglishLesson.mask(lesson.source, selection);
    el('lessonVariant').hidden = el('lessonNotes').hidden = el('practice').hidden = true;
    el('recall').hidden = false;
    el('lessonTranslation').hidden = el('lessonHints').hidden = el('rephrase').hidden = true;
    el('recallResult').textContent = el('recallAnswer').value = '';
    el('recallAnswer').focus();
  }

  function reveal(correct) {
    if (!el('recallResult').textContent) recordAnswer(selection, correct);
    showSource();
    el('lessonTranslation').hidden = !toggle.checked || !pages[index]?.russian;
    select(selection);
    const typed = el('recallAnswer').value.trim();
    const compared = typed ? ' Твой вариант — ' + typed + '.' : '';
    el('lessonNote').textContent = (correct ? 'Верно! ' : 'Ответ — ' + selection.text + '.' + compared + ' ') + el('lessonNote').textContent;
    el('practice').focus();
  }

  el('recall').onsubmit = event => {
    event.preventDefault();
    if (normalize(el('recallAnswer').value) === normalize(selection.text)) reveal(true);
    else {
      if (!el('recallResult').textContent) recordAnswer(selection, false);
      const typed = normalize(el('recallAnswer').value).split(' ');
      const expected = normalize(selection.text).split(' ');
      const at = expected.findIndex((word, i) => word !== typed[i]);
      const mode = el('reduceHints').checked ? vocabulary.recallHint(lesson,selection,picker.value) : 'letter';
      const hint = mode === 'none' ? '' : at < 0 ? 'Убери лишние слова в конце.' :
        mode === 'position' ? 'Проверь слово №' + (at + 1) + '.' :
        'Слово №' + (at + 1) + ' начинается с «' + expected[at][0] + '».';
      el('recallResult').textContent = 'Попробуй ещё раз. ' + hint;
    }
  };
  el('comparePhrase').onclick = () => {
    const attempt = el('rephraseInput').value.trim();
    if (!attempt) { el('rephraseInput').focus(); return; }
    const key = lesson.quiz;
    const variants = [...new Set([key.pair[0], key.pair[1]].filter(Boolean))];
    el('rephraseResult').textContent = 'Твой вариант — ' + attempt + '\nОбразец — ' + variants[0] + '\nДругой стиль — ' + variants[1] +
      '\n' + key.why;
  };
  el('showAnswer').onclick = () => reveal(false);
  el('practice').onclick = practice;
  el('lookupWord').onclick = lookup;
  function speak(text,accent,sense) {
    if (accent) {
      el('listenWord').setAttribute('aria-pressed',String(accent==='UK'));
      el('listenUS').setAttribute('aria-pressed',String(accent==='US'));
    }
    return voice.play(text,{accent,sense,status:el('voiceStatus'),rate:[0.72,0.8,0.88,0.95,1,1,1][levels.indexOf(picker.value)]});
  }
  function showSpeed() {
    el('voiceSpeed').textContent = localStorage.getItem('voice-speed') === 'slow' ? '0,78×' : '1×';
  }
  showSpeed();
  el('voiceSpeed').onclick = () => {
    localStorage.setItem('voice-speed',localStorage.getItem('voice-speed') === 'slow' ? 'normal' : 'slow');
    showSpeed();
  };
  el('simplify').onclick = () => {
    const rank = levels.indexOf(override || picker.value);
    override = rank > 0 ? levels[rank - 1] : '';
    updateReading();
  };
  el('listenVariant').onclick = () => speak(lesson.alternative);
  el('listenLine').onclick = () => speak(lesson.source,undefined,selection?.senseId);
  el('listenWord').onclick = () => speak(selection.lemma || selection.text,'UK',selection.senseId);
  el('listenUS').onclick = () => speak(selection.lemma || selection.text,'US',selection.senseId);
  el('playExample').onclick = () => speak(selection.example);
  picker.onchange = () => {
    storage.setItem('lesson-level', picker.value);
    if (panel.hidden) updateReading();
    else render();
    refreshOverlay();
  };
  toggle.onchange = () => {
    storage.setItem('lesson-russian', toggle.checked ? 'on' : 'off');
    displayReading();
    api.dialogueReading(current?.english || '', activeReading, toggle.checked);
    toggleRussian(toggle.checked);
    if (!panel.hidden && selection) select(selection,wordTarget);
    fillHistoryTranslation();
  };
  el('previousLine').onclick = () => { index--; render(); };
  el('nextLine').onclick = () => { index++; render(); };
  opener.onclick = () => panel.hidden ? open() : close();
  el('lessonBack').onclick = close;
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) close();
  });
  return { setPersonalization, resetScene:()=>{ scene++; }, update, remember, overlayText, translationEnabled: () => opener.hidden || toggle.checked, dialogueReading: () => api.dialogueReading(
    current?.english || '', activeReading, opener.hidden || toggle.checked
  ) };
};
