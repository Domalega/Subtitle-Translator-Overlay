'use strict';
window.createSceneReview = function createSceneReview(api, getStudy) {
  const { analyze, normalize, mask } = window.EnglishLesson;
  const el = id => document.getElementById(id);
  const review = el('sceneReview'), start = el('reviewScene'), next = el('reviewNext');
  const input = el('reviewAnswer'), feedback = el('reviewFeedback');
  let cards, position, score, session = 0, answered, listening;
  const voice = window.StudyVoice;

  function stop() {
    session++;
    voice.stop();
    el('listenReview').disabled = false;
    review.hidden = true;
    start.textContent = 'Мини-урок';
    start.disabled = false;
    el('lessonLevel').disabled = false;
  }

  function buildCards(entries, { pages, active, selection, level, demo }) {
    const visible = analyze(active.english, level);
    const exposed = new Set([visible.focus, selection, ...visible.hits, ...visible.words]
      .filter(Boolean).map(item => normalize(item.text)));
    let fallback;
    const tasks = new Map(), delayed = new Set();
    function add(source, saved) {
      if (!source || tasks.size >= 3 || tasks.has(source)) return;
      const parsed = analyze(source, level);
      const item = saved?.english || saved?.sourceText;
      const offset = item ? source.toLowerCase().indexOf(item.toLowerCase()) : -1;
      const term = window.WordSenses.find(source).find(hit=>hit.start === parsed.focus?.start && hit.end === parsed.focus?.end);
      const selected = listening && source === active.english && !saved ? selection : null;
      const focus = offset < 0 ? selected || {...parsed.focus,senseId:term?.senseId} : {
        start: offset, end: offset + item.length, text: source.slice(offset, offset + item.length),
        note: saved.russian || parsed.hits.find(hit => hit.start === offset)?.note
      };
      if (!focus?.text) return;
      const senseId = saved?.senseId || focus.senseId;
      if (delayed.has(senseId || normalize(focus.text))) return;
      const quiz = !listening && (!saved || normalize(parsed.focus?.text || '') === normalize(focus.text)) ? parsed.quiz : null;
      const key = normalize(focus.text);
      if ([...tasks.values()].some(task => normalize(task.focus.text) === key)) return;
      const task = { source, focus, quiz, entry: {
        senseId, english: focus.text, example: source, russian: saved?.russian || focus.meaning || '', targetLanguage: 'ru'
      } };
      if (normalize(source) === normalize(active.english) || exposed.has(key)) {
        // Only use the open caption in isolation. Prefer a new situation
        // over asking for a term that was visible a moment ago.
        if (source === active.english && !saved) {
          task.demo = demo;
          if (!demo && !quiz?.context && (!parsed.curated || level === 'A1' || level === 'A2' || level === 'B1')) task.quiz = null;
          if (listening || task.quiz || /[a-z]/i.test(mask(source, focus)) || focus.meaning) fallback = task;
        }
        return;
      }
      if (quiz || /[a-z]/i.test(mask(source, focus)) || task.entry.russian) tasks.set(source, task);
    }
    const due = entries.filter(entry => {
      if (!(entry.english || entry.sourceText)?.trim() || (entry.targetLanguage && entry.targetLanguage !== 'ru')) return false;
      if (entry.progress?.due > Date.now()) {
        delayed.add(entry.senseId || normalize(entry.english || entry.sourceText));
        return false;
      }
      return true;
    });
    due.sort((a,b) => Number(b.progress?.stage === 0) - Number(a.progress?.stage === 0) ||
      (a.progress?.due || 0) - (b.progress?.due || 0));
    const includeSaved = card => {
      const term = card.english || card.sourceText;
      const source = card.example || term;
      if (term && source.toLowerCase().includes(term.toLowerCase()) && (card.russian || source !== term)) add(source, card);
    };
    for (const card of due.filter(card => card.progress?.stage === 0).slice(0, 2)) includeSaved(card);
    if (due.length && tasks.size < 2) includeSaved(due.find(card => !card.progress) || due[0]);
    for (const page of pages.slice().reverse()) add(page.english);
    for (const card of due) includeSaved(card);
    return tasks.size || !fallback ? [...tasks.values()] : [fallback];
  }

  function render() {
    voice.stop();
    const task = cards[position];
    el('reviewSound').hidden = !listening || !task;
    el('reviewVoiceStatus').hidden = true;
    answered = false;
    next.hidden = true;
    feedback.textContent = input.value = '';
    el('reviewChoices').replaceChildren();
    el('reviewInput').hidden = !task || !!task.quiz;
    review.scrollTop = 0;
    el('reviewCount').textContent = task ? 'Задание ' + (position + 1) + ' / ' + cards.length : 'Мини-урок';
    if (!task) {
      el('reviewSource').textContent = cards.length ? 'Верно с первой попытки — ' + score + ' из ' + cards.length : 'Пока нет новых заданий';
      el('reviewQuestion').textContent = cards.length ? 'Ошибки вернутся в следующем занятии.' : 'Можно продолжить просмотр или повторить слова в словаре.';
      next.textContent = 'К разбору';
      next.hidden = false;
      next.focus();
      return;
    }
    const { source, focus, quiz } = task;
    const questionText = quiz ? quiz.context || source : mask(source, focus);
    const hint = !/[a-z]/i.test(questionText) && task.entry.russian;
    if (listening) {
      const first = (source.slice(0,focus.start).match(/[a-z]+(?:['’-][a-z]+)*/gi) || []).length + 1;
      const length = focus.text.trim().split(/\s+/).length;
      el('reviewSource').textContent = length === 1 ? 'Слово №' + first : 'Слова ' + first + '–' + (first+length-1);
      el('reviewQuestion').textContent = length === 1 ? 'Прослушай реплику и впиши слово под этим номером.' :
        'Прослушай реплику и впиши указанные слова.';
      input.focus();
      replay();
      return;
    }
    el('reviewSource').textContent = questionText;
    el('reviewQuestion').textContent = quiz?.prompt || 'Восстанови исходное выражение' +
      (hint ? ' — ' + hint : ' по памяти');
    if (!quiz) { input.focus(); return; }
    const choices = quiz.pair.slice();
    if (Math.random() < 0.5) choices.reverse();
    for (const choice of choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = choice;
      button.onclick = () => answer(choice === quiz.pair[0]);
      el('reviewChoices').append(button);
    }
  }

  function answer(correct) {
    if (answered || !cards[position]) return;
    answered = true;
    if (correct) score++;
    const { focus, quiz, entry, source } = cards[position];
    const expected = quiz ? quiz.pair[0] : focus.text;
    feedback.textContent = (correct ? 'Верно! ' : 'Ответ — ' + expected + '. ') +
      (quiz?.why || focus.note || 'Сравни с исходной репликой — ' + source);
    if (quiz?.context) el('reviewSource').textContent = quiz.pair[0];
    else if (!quiz) el('reviewSource').textContent = source;
    feedback.classList.toggle('correct', correct);
    el('reviewChoices').replaceChildren();
    el('reviewInput').hidden = true;
    next.hidden = false;
    next.textContent = position + 1 === cards.length ? 'Итоги' : 'Дальше';
    next.focus();
    if (cards[position].demo) return;
    const id = session, step = position;
    api.studyGrade(entry, correct).catch(() => {
      if (id === session && position === step) feedback.textContent += ' Прогресс не сохранён.';
    });
  }

  function replay(accent) {
    const task = cards[position];
    if (task) voice.play(task.source,{accent,sense:task.entry.senseId,status:el('reviewVoiceStatus')});
  }
  el('hearUK').onclick = () => replay('UK');
  el('hearUS').onclick = () => replay('US');
  el('listenReview').onclick = () => begin(true);
  start.onclick = () => begin(false);
  async function begin(audio) {
    if (!review.hidden) return stop();
    listening = audio;
    el('listenReview').disabled = true;
    const id = ++session;
    start.disabled = true;
    const entries = await api.studyCards().catch(() => []);
    if (id !== session) return;
    cards = buildCards(Array.isArray(entries) ? entries : [], getStudy());
    position = score = 0;
    voice.stop();
    el('lessonLevel').disabled = true;
    start.disabled = false;
    start.textContent = 'К разбору';
    review.hidden = false;
    render();
  }
  review.onsubmit = event => {
    event.preventDefault();
    if (cards[position] && !cards[position].quiz && input.value.trim()) answer(normalize(input.value) === normalize(cards[position].focus.text));
  };
  el('reviewReveal').onclick = () => answer(false);
  next.onclick = () => { if (!cards[position]) stop(); else { position++; render(); } };
  return { stop };
};
