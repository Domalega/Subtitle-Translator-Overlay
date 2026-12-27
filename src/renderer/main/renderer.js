const storage = {
  getItem(key) { try { return localStorage.getItem(key); } catch (_) { return null; } },
  setItem(key, value) { try { localStorage.setItem(key, value); } catch (_) {} },
  removeItem(key) { try { localStorage.removeItem(key); } catch (_) {} }
};
const translationCache = new window.TranslationCacheModule.TranslationCache((() => { try { return window.localStorage; } catch (_) { return null; } })());
const playPauseButton = document.getElementById('playPause');
const ocrOnceButton = document.getElementById('ocrOnce');
const addWordButton = document.getElementById('addWord');
const dictionaryOpenButton = document.getElementById('dictionaryOpen');
const settingsToggleButton = document.getElementById('settingsToggle');
const statusElement = document.getElementById('status');
const englishTextElement = document.getElementById('englishText');
const russianTextElement = document.getElementById('russianText');
const panel = document.querySelector('.panel');
const lessonPanel = window.createLessonPanel(storage, window.overlayApi, refreshReadingOverlay, toggleRussian);
const { SubtitleStabilizer } = window.SubtitleStabilizerModule;
const { MainPanelOutput } = window.MainPanelOutputModule;
const { NearSourceOutput } = window.NearSourceOutputModule;
const { OutputRouter } = window.OutputRouterModule;
const { ScreenOcrCoordinator } = window.ScreenOcrCoordinatorModule;

let targetLanguage = 'ru', targetLanguageRevision = 0;
let cues = [];
let currentIndex = -1;
let startedAt = 0;
let pausedAt = 0;
let isRunning = false;
let tickHandle = null;
let isOcrRunning = false;
let hasOcrArea = false;
let automaticArea = false;
const CANDIDATE_TIMEOUT_MS = 180;
const EMPTY_FRAME_THRESHOLD = 3;
const HOLD_CLEAR_MS = 1200;

const ocrIntervalMs = 200;

const cachePrefix = 'subtitle-translation:';

function parseTime(value) {
  const match = String(value || '').trim().match(/^(\d{2,}):([0-5]\d):([0-5]\d)[,.](\d{3})(?:\s|$)/);
  if (!match) return null;
  const [, hours, minutes, seconds, millis] = match.map(Number);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

function parseSrt(content) {
  return content
    .replace(/^\uFEFF/, '')
    .replace(/\r/g, '')
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split('\n').filter(Boolean);
      const timeLineIndex = lines.findIndex((line) => line.includes('-->'));
      if (timeLineIndex === -1) return null;

      const [start, end] = lines[timeLineIndex].split('-->').map((part) => part.trim());
      const text = lines.slice(timeLineIndex + 1).join('\n').replace(/<[^>]+>/g, '');
      return { start: parseTime(start), end: parseTime(end), text };
    })
    .filter((cue) => cue && cue.text && cue.start !== null && cue.end !== null && cue.end > cue.start).sort((a, b) => a.start - b.start);
}

function mediaTime() {
  if (!isRunning) return pausedAt;
  return performance.now() - startedAt;
}

function findCueIndex(time) {
  return cues.findIndex((cue) => time >= cue.start && time < cue.end);
}

async function translate(text, options = {}) {
  if (!lessonPanel.translationEnabled()) return '';
  const revision = targetLanguageRevision;
  const cacheKey = cachePrefix + targetLanguage + ':' + text;
  const contextual = targetLanguage === 'ru';
  const cached = options.scope || contextual ? null : translationCache.getItem(cacheKey);
  if (cached) return cached;

  const translated = await window.overlayApi.translate(text, options.scope);
  if (revision !== targetLanguageRevision) throw new Error('Translation language changed');
  if (!options.scope && !contextual) translationCache.setItem(cacheKey, translated);
  return translated;
}

function cleanSelectedWord(text) {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/^[\s.,!?;:"'()[\]{}]+|[\s.,!?;:"'()[\]{}]+$/g, '')
    .trim();
}

function isRussianText(text) {
  return /[А-Яа-яЁё]/.test(text);
}

async function addSelectedWord() {
  const selectedText = cleanSelectedWord(window.getSelection().toString() || selectedWord);
  if (!selectedText) {
    actionStatus.hidden = false; actionStatus.textContent = window.I18n.t("select.a.word.in.english.or.russian.subtitles.first");
    return;
  }

  actionStatus.hidden = false; actionStatus.textContent = window.I18n.t("adding.word");

  try {
    const wordLanguage = targetLanguage;
    const selectedIsRussian = russianTextElement.contains(window.getSelection()?.anchorNode) || (wordLanguage==='ru' && isRussianText(selectedText));
    const english = selectedIsRussian
      ? cleanSelectedWord(await window.overlayApi.translateText(selectedText, wordLanguage==='zh'?'zh-CN':wordLanguage, 'en'))
      : selectedText;
    const example = englishTextElement.textContent.slice(0,500);
    const hit = !selectedIsRussian && wordLanguage === 'ru' && window.WordSenses.find(example)
      .find(entry => entry.text.toLowerCase() === english.toLowerCase() && entry.senseId);
    const russian = selectedIsRussian ? selectedText : hit?.meaning ||
      cleanSelectedWord(await window.overlayApi.translateText(selectedText, 'en', wordLanguage==='zh'?'zh-CN':wordLanguage));
    const transcription = hit?.ipa?.join(' · ') || await window.overlayApi.getPhonetic(english);
    const result = await window.overlayApi.dictionaryAdd({
      sourceText: selectedText,
      example, ...(hit ? {senseId:hit.senseId} : {}),
      english,
      russian,
      transcription,
      targetLanguage: wordLanguage
    });

    if (result.duplicate) {
      actionStatus.hidden = false; actionStatus.textContent = window.I18n.t("this.word.is.already.in.dictionary");
      return;
    }

    actionStatus.hidden = false; actionStatus.textContent = `Added: ${english} - ${russian}`;
  } catch (error) {
    actionStatus.hidden = false; actionStatus.textContent = `Could not add word: ${error.message}`;
  }
}

async function showCue(index) {
  currentIndex = index;

  const requestIndex = index, languageRevision = targetLanguageRevision;
  if (index === -1) {
    englishTextElement.textContent = '';
    russianTextElement.textContent = '';
    updateControls();
    return;
  }

  const cue = cues[index];
  englishTextElement.textContent = cue.text;
  pendingSource = cue.text;
  russianTextElement.textContent = window.I18n.t('translating');
  updateControls();

  try {
    const translated = await translate(cue.text);
    if (currentIndex === requestIndex && languageRevision === targetLanguageRevision) {
      russianTextElement.textContent = translated;
      rememberLine();
      updateControls();
    }
  } catch (error) {
    if (currentIndex !== requestIndex || languageRevision !== targetLanguageRevision) return;
    russianTextElement.textContent = window.I18n.t("translation.unavailable");
    statusElement.textContent = error.message;
  }
}

function tick() {
  const index = findCueIndex(mediaTime());
  if (index !== currentIndex) showCue(index);
  tickHandle = window.requestAnimationFrame(tick);
}

function setRunning(nextRunning) {
  if (nextRunning === isRunning) return;

  isRunning = nextRunning;
  updateControls();

  if (isRunning) {
    startedAt = performance.now() - pausedAt;
    tick();
  } else {
    pausedAt = performance.now() - startedAt;
    window.cancelAnimationFrame(tickHandle);
  }
}

function getCachedTranslation(normalizedKey) {
  // The main process keys EN → RU by scene, not just the visible line.
  if (targetLanguage === 'ru') return null;
  return translationCache.getItem('ocr-norm-' + targetLanguage + ':' + normalizedKey);
}

function setCachedTranslation(normalizedKey, translation) {
  if (targetLanguage === 'ru' || !normalizedKey || normalizedKey.length < 3 || !/[a-zA-Z]/.test(normalizedKey)) return;
  translationCache.setItem('ocr-norm-' + targetLanguage + ':' + normalizedKey, translation);
}

function stopOcr(message = window.I18n.t("screen.ocr.stopped")) {
  screenOcrCoordinator.stop(message);
}

const mainPanelOutput = new MainPanelOutput({
  englishTextElement,
  russianTextElement,
  statusElement
});
let pendingSource = '';
function rememberLine() {
  pendingSource = '';
  if (targetLanguage === 'ru') lessonPanel.remember(englishTextElement.textContent, russianTextElement.textContent);
}
for (const method of ['showRecognizedText','showTranslation','showTranslationPending','clear']) {
  const original=mainPanelOutput[method].bind(mainPanelOutput);
  mainPanelOutput[method]=(...args)=>{
    original(...args);
    if (method === 'showRecognizedText') {
      readingRevision++;
      pendingSource = args[0];
    }
    if (method === 'clear') pendingSource = '';
    if (method === 'showTranslation' && args[1] === englishTextElement.textContent) rememberLine();
    updateControls();
  };
}
mainPanelOutput.showTranslationError = message => {
  if (targetLanguage === 'ru') lessonPanel.remember(englishTextElement.textContent, '');
  notify(message || window.I18n.t('translation.failed'));
};
const rawStatus=mainPanelOutput.setStatus.bind(mainPanelOutput);
mainPanelOutput.setStatus=message=>{
  const text=String(message || '');
  if(/error|failed/i.test(text)) { notify(text); return; }
  const key=/translat.*(detected|queued)|translating|growing/.test(text)?'translating':/translated/.test(text)?'translation.updated':/no subtitle|noise|same|similar|scanning/i.test(text)?'watching.for.subtitles':null;
  rawStatus(key?window.I18n.t(key):text);
};

const nearSourceOutput = new NearSourceOutput({
  showOverlay: ({ text }) => window.overlayApi.showNearSourceOverlay({
    text: lessonPanel.overlayText(nearSourceOutput.lastSourceText, text)
  }),
  hideOverlay: () => window.overlayApi.hideNearSourceOverlay(),
  clearOverlay: () => window.overlayApi.clearNearSourceOverlay(),
  updateOverlaySettings: (settings) => window.overlayApi.updateNearSourceSettings(settings)
});
function refreshReadingOverlay() {
  lessonPanel.dialogueReading();
  if (nearSourceOutput.visible && outputRouter.shouldUseOverlay() &&
      outputRouter.lastTranslationSource === englishTextElement.textContent) {
    nearSourceOutput.showTranslation(outputRouter.lastTranslation, outputRouter.lastTranslationSource);
  }
}
const outputRouter = new OutputRouter({ mainOutput: mainPanelOutput, nearSourceOutput });

outputRouter.onSubtitleAbsent = () => outputRouter.clear();
let readingRevision = 0, hiddenTranslation;
async function toggleRussian(enabled) {
  const request = ++readingRevision;
  screenOcrCoordinator.translationRequestId++;
  const english = englishTextElement.textContent;
  if (!enabled) {
    hiddenTranslation = english && !pendingSource && russianTextElement.textContent ? { english, text: russianTextElement.textContent } : null;
    if (english && !editing) {
      if (!isGameMode && !dialogueLive && outputRouter.overlayVisible) outputRouter.showTranslation('', english);
      else { russianTextElement.textContent = ''; rememberLine(); updateControls(); }
    }
    return;
  }
  if (!english || editing || capturePending) return;
  pendingSource = english;
  updateControls();
  const valid = () => request === readingRevision && englishTextElement.textContent === english &&
    targetLanguage === 'ru' && !editing && !capturePending && lessonPanel.translationEnabled();
  try {
    const translation = hiddenTranslation?.english === english ? hiddenTranslation.text : await window.overlayApi.translateCurrent(english);
    hiddenTranslation = null;
    if (!valid() || typeof translation !== 'string' || !translation) return;
    if (isGameMode || dialogueLive) {
      russianTextElement.textContent = translation;
      rememberLine();
      updateControls();
    } else if (outputRouter.overlayVisible) outputRouter.showTranslation(translation, english);
    else mainPanelOutput.showTranslation(translation, english);
    notify('');
  } catch {
    if (valid()) notify(window.I18n.t('translation.unavailable'));
  }
}
const screenOcrCoordinator = new ScreenOcrCoordinator({
  output: outputRouter,
  stabilizer: new SubtitleStabilizer({ emptyFrameThreshold: EMPTY_FRAME_THRESHOLD }),
  captureFrame: (_generation, options) => hasOcrArea ? window.overlayApi.captureScreenSubtitleFrame(options?.captureMode) : null,
  recognizeFrame: (frame) => window.overlayApi.recognizeScreenSubtitleFrame(frame),
  translate: (text, options) => translate(text, options),
  translationEnabled: () => lessonPanel.translationEnabled(),
  hasOcrArea: () => hasOcrArea || isOcrRunning,
  onRunningChange: (running) => {
    window.overlayApi.setContinuousOcr(running, running && !hasOcrArea).catch(error => notify(error.message));
    if (running) setRunning(false);
    isOcrRunning = running;
    updateControls();
  },
  getCachedTranslation,
  setCachedTranslation,
  setTimeout: (callback, delay) => window.setTimeout(callback, delay),
  clearTimeout: (timerId) => window.clearTimeout(timerId),
  onMetrics: (metrics) => window.overlayApi.recordOcrMetrics(metrics).catch(() => {}),
  onDiagnosticUpdate: (update) => window.overlayApi.recordOcrDiagnosticUpdate(update).catch(() => {}),
  ocrIntervalMs,
  candidateTimeoutMs: CANDIDATE_TIMEOUT_MS,
  holdClearMs: HOLD_CLEAR_MS
});

playPauseButton.addEventListener('click', () => {
  if (capturePending || editing) return;
  if (dialogueLive) {
    window.overlayApi.setGameModeEnabled(false).catch(error => notify(error.message));
    return;
  }
  if (isGameMode) { resumeSubtitles().catch(error=>notify(error.message)); return; }
  if (isOcrRunning) screenOcrCoordinator.stop(window.I18n.t("stopped"));
  else { notify(''); screenOcrCoordinator.start(); }
});
ocrOnceButton.addEventListener('click', () => { if (!isGameMode && !editing && !capturePending) { if (!hasOcrArea) chooseArea(); else screenOcrCoordinator.readOnce(); } });
addWordButton.addEventListener('click', addSelectedWord);
dictionaryOpenButton.addEventListener('click', () => window.overlayApi.openDictionaryWindow());
settingsToggleButton.addEventListener('click', () => window.overlayApi.openSettingsWindow());

window.overlayApi.onApplyUiSetting(({ key, value }) => {
  if (key === 'personalizeEnglish') lessonPanel.setPersonalization(value === true);
  if (key === 'font' || key === 'locale') window.Appearance.apply({[key]:value});
  if (key === 'targetLanguage') applyTargetLanguage(value);
  if (key === 'displayMode') outputRouter.setDisplayMode(value);
  if (key === 'developerMode') setDeveloperMode(value === true);
  if (key.startsWith('nearSource')) nearSourceOutput.setSettings({ [key]: value });
  if (key === 'fontScale') {
    document.documentElement.style.setProperty('--font-scale', `${Number(value) / 100}`);
  }
  if (key === 'theme') {
    window.Themes.apply(document, value); panel.dataset.theme = window.Themes.normalizeId(value);
    storage.setItem('subtitle-overlay-theme', value);
  }
  if (key === 'font') {
    applyFont(value);
  }
  if (key === 'deleteConfirm') {
    storage.setItem('subtitle-confirm-delete', value);
  }
});

window.overlayApi.onApplyUiSettings((settings) => {
  if (settings.personalizeEnglish !== undefined) lessonPanel.setPersonalization(settings.personalizeEnglish === true);
  window.Appearance.apply(settings);
  applyTargetLanguage(settings.targetLanguage);
  outputRouter.setDisplayMode(settings.displayMode);
  setDeveloperMode(settings.developerMode === true);
  nearSourceOutput.setSettings(settings);
  if (settings.fontScale) document.documentElement.style.setProperty('--font-scale', `${Number(settings.fontScale) / 100}`);
  if (settings.theme) { window.Themes.apply(document, settings.theme); panel.dataset.theme = window.Themes.normalizeId(settings.theme); storage.setItem('subtitle-overlay-theme', settings.theme); }
  if (settings.font) applyFont(settings.font);
  if (typeof settings.deleteConfirm !== 'undefined') storage.setItem('subtitle-confirm-delete', settings.deleteConfirm);
  if (settings.windowWidth && settings.windowHeight) {
    window.overlayApi.setWindowSize(Number(settings.windowWidth), Number(settings.windowHeight));
  }
});

function applyFont(font) {
  const fonts = {
    system: window.I18n.t("inter.segoe.ui.arial.sans.serif"),
    inter: window.I18n.t("inter.sans.serif"),
    'segoe ui': '"Segoe UI", sans-serif',
    arial: window.I18n.t("arial.sans.serif"),
    consolas: window.I18n.t("consolas.courier.new.monospace"),
    'jetbrains mono': '"JetBrains Mono", Consolas, monospace',
    'dot matrix': window.I18n.t("consolas.courier.new.monospace")
  };
  document.body.style.fontFamily = fonts[font] || fonts.system;
  storage.setItem('subtitle-overlay-font', font);
}

panel.dataset.theme = 'dark';
applyFont('system');

async function loadInitSettings() {
  try {
    const s = await window.uiReady;
    lessonPanel.setPersonalization(s.personalizeEnglish === true);
    applyTargetLanguage(s.targetLanguage);
    window.Themes.apply(document, s.theme); panel.dataset.theme = window.Themes.normalizeId(s.theme);
    storage.setItem('subtitle-overlay-theme', panel.dataset.theme);
    applyFont(s.font || 'system');
    document.documentElement.style.setProperty('--font-scale', `${(s.fontScale || 100) / 100}`);
    storage.setItem('subtitle-confirm-delete', s.deleteConfirm !== false);
    if (s.windowWidth && s.windowHeight) {
      window.overlayApi.setWindowSize(Number(s.windowWidth), Number(s.windowHeight));
    }
    outputRouter.setDisplayMode(s.displayMode);
    setDeveloperMode(s.developerMode === true);
    nearSourceOutput.setSettings(s);
  } catch (_) {}
}
loadInitSettings();
lessonPanel.dialogueReading();

const actionStatus = document.getElementById('actionStatus');
const captureButton = document.getElementById('captureTranslate');
let dialogueLive = false;
const retranslateButton = document.getElementById('retranslateButton');
let isGameMode = false, manualTranslationRequestId = 0, capturePending = false, editing = false, resumeAfterManual = false;
let snapshot = null, editSnapshot = null, selectedWord = '';
function notify(message) { actionStatus.hidden = !message; actionStatus.textContent = message; actionStatus.classList.toggle('notice',/failed|could not|unavailable|busy/i.test(message)); }
function updateControls() {
  const hasOriginal = Boolean(englishTextElement.textContent.trim());
  const hasTranslation = Boolean(russianTextElement.textContent.trim());
  const showResult = editing || hasOriginal || hasTranslation;
  const resume = resumeAfterManual && !capturePending && !editing && !dialogueLive;
  const live = isOcrRunning || dialogueLive;
  const mode = live ? 'stop' : 'play';
  const t = window.I18n.t;

  lessonPanel.update({
    english: englishTextElement.textContent,
    russian: pendingSource === englishTextElement.textContent ? '' : russianTextElement.textContent,
    stale: pendingSource === englishTextElement.textContent && hasTranslation,
    target: targetLanguage, busy: capturePending || editing
  });
  panel.dataset.mode = mode;
  panel.classList.toggle('intro', !showResult && !hasOcrArea);
  panel.classList.toggle('editing', editing);
  document.getElementById('welcome').hidden = showResult;
  document.querySelector('.results').hidden = !showResult;
  if (!showResult) {
    document.getElementById('areaStatus').textContent = t(capturePending ? 'translate.an.area'
      : dialogueLive ? 'capture.dialogue' : isOcrRunning ? 'watching.for.subtitles' : hasOcrArea ? 'subtitle.area.selected' : 'search.title');
    document.getElementById('welcomeHint').textContent = t(capturePending ? 'capture.hint'
      : isOcrRunning && !hasOcrArea ? 'search.wait' : live ? 'listening.hint' : hasOcrArea ? 'ready.hint' : 'search.hint');
  }
  document.getElementById('resultState').textContent = t(editing ? 'edit.original'
    : live ? 'translation.live' : resume ? 'translation.paused' : 'translation');
  playPauseButton.hidden = editing || resume;
  playPauseButton.disabled = capturePending || editing;
  document.getElementById('playLabel').textContent = t(live ? 'stop.translation' : 'start.translation');
  document.getElementById('resumeTranslation').hidden = !resume;
  captureButton.hidden = editing;
  captureButton.disabled = capturePending;
  const menu = document.querySelector('#moreMenu > div');
  const toolbar = document.querySelector('.toolbar');
  if (captureButton.parentElement !== menu) menu.prepend(captureButton);
  const manual = document.getElementById('selectOcrArea');
  const search = document.getElementById('autoSearch');
  const saved = hasOcrArea && !automaticArea;
  const visible = saved ? search : manual;
  const extra = saved ? manual : search;
  if (extra.parentElement !== menu) menu.prepend(extra);
  if (visible.parentElement !== toolbar) toolbar.append(visible);
  manual.querySelector('span').textContent = t(saved ? 'change.area' : 'search.manual');
  manual.hidden = editing || dialogueLive;
  search.hidden = editing || dialogueLive || !hasOcrArea;
  manual.disabled = search.disabled = capturePending;
  ocrOnceButton.hidden = !hasOcrArea;
  ocrOnceButton.disabled = capturePending || editing || isGameMode;
  document.getElementById('copyTranslation').hidden = editing || !hasTranslation || russianTextElement.textContent === t('translating');
  document.getElementById('copyTranslation').disabled = capturePending;
  document.getElementById('editOriginal').hidden = editing || !hasOriginal;
  document.getElementById('editOriginal').disabled = capturePending || dialogueLive;
  document.getElementById('originalDetails').hidden = !hasOriginal && !editing;
  retranslateButton.hidden = !editing;
  document.getElementById('cancelEdit').hidden = !editing;
}
async function chooseArea(start = false) {
  try { await window.overlayApi.selectOcrArea(start === true); }
  catch(error) { notify(window.I18n.t("could.not.select.area")+error.message); }
}
async function resumeSubtitles() {
  manualTranslationRequestId++;
  await window.overlayApi.setGameModeEnabled(false);
  isGameMode = false; resumeAfterManual = false; outputRouter.setGameMode(false);
  notify('');
  screenOcrCoordinator.start();
  updateControls();
}
async function beginCapture(mode) {
  if (capturePending || editing) return;
  snapshot = { english:englishTextElement.textContent, russian:russianTextElement.textContent, running:isOcrRunning, manual:isGameMode, resume:resumeAfterManual };
  resumeAfterManual = resumeAfterManual || isOcrRunning;
  screenOcrCoordinator.stop(window.I18n.t("select.an.area.escape.cancels"));
  manualTranslationRequestId++; capturePending = true; isGameMode = true; outputRouter.setGameMode(true); updateControls();
  lessonPanel.dialogueReading();
  try { if (!await window.overlayApi.startCaptureTranslate(mode === 'dialogue' ? mode : 'text')) throw new Error(window.I18n.t("capture.is.busy.try.again")); }
  catch(error) { await cancelCapture(); notify(error.message); }
}
async function cancelCapture() {
  capturePending = false; manualTranslationRequestId++;
  if(snapshot) { englishTextElement.textContent=snapshot.english; russianTextElement.textContent=snapshot.russian; isGameMode=snapshot.manual; resumeAfterManual=snapshot.resume; await window.overlayApi.setGameModeEnabled(isGameMode); outputRouter.setGameMode(isGameMode); if(snapshot.running) screenOcrCoordinator.start(); else statusElement.textContent=window.I18n.t("ready"); }
  updateControls();
}
captureButton.addEventListener('click', beginCapture);
window.overlayApi.onCaptureRequested(beginCapture);
window.overlayApi.onCaptureResult(async data => {
  if (data?.dialogueStopped) {
    lessonPanel.resetScene();
    dialogueLive = false;
    updateControls();
    return;
  }
  if (!data || (!capturePending && !data.dialogue)) return;
  if (data.cancelled) { await cancelCapture(); return; }
  if (data.dialogue) dialogueLive = true;
  capturePending = false; manualTranslationRequestId++;
  if (data.error) {
    if (data.original) {
      englishTextElement.textContent = data.original;
      russianTextElement.textContent = '';
      rememberLine();
    }
    notify(window.I18n.t("could.not.translate.this.area")+data.error);
  }
  else if (data.waiting) {
    englishTextElement.textContent = '';
    russianTextElement.textContent = '';
    notify('');
  }
  else if (!data.original) notify(window.I18n.t("no.text.found.try.selecting.a.larger.area"));
  else { englishTextElement.textContent = data.original; russianTextElement.textContent = data.translation || ''; rememberLine(); notify(''); }
  statusElement.textContent = resumeAfterManual ? window.I18n.t("subtitles.paused.while.you.view.this.result") : window.I18n.t("ready");
  updateControls();
  if (data.dialogue && data.original) lessonPanel.dialogueReading();
});
document.getElementById('selectOcrArea').addEventListener('click', () => chooseArea(!hasOcrArea));
document.getElementById('autoSearch').addEventListener('click', () => {
  if (editing || capturePending || dialogueLive) return;
  if (isOcrRunning) screenOcrCoordinator.stop('');
  hasOcrArea = false;
  automaticArea = false;
  lessonPanel.resetScene();
  outputRouter.clear();
  if (isGameMode) resumeSubtitles().catch(error=>notify(error.message));
  else { notify(''); screenOcrCoordinator.start(); }
});
document.getElementById('resumeTranslation').addEventListener('click', () => resumeSubtitles().catch(error=>notify(error.message)));
document.getElementById('editOriginal').addEventListener('click', () => {
  if(!englishTextElement.textContent.trim()) return;
  editSnapshot = { english:englishTextElement.textContent, russian:russianTextElement.textContent, running:isOcrRunning, manual:isGameMode, resume:resumeAfterManual };
  resumeAfterManual ||= isOcrRunning; screenOcrCoordinator.stop(window.I18n.t("editing.original.text")); manualTranslationRequestId++; editing = true;
  addWordButton.hidden = true;
  englishTextElement.setAttribute('contenteditable', 'true');
  englishTextElement.setAttribute('aria-readonly', 'false');
  updateControls();
  englishTextElement.focus();
});
function finishEditing() {
  editing = false;
  englishTextElement.removeAttribute('contenteditable');
  englishTextElement.setAttribute('aria-readonly', 'true');
  updateControls();
  document.querySelector('#moreMenu summary').focus();
}
document.getElementById('cancelEdit').addEventListener('click', () => {
  notify('');
  manualTranslationRequestId++; englishTextElement.textContent=editSnapshot.english; russianTextElement.textContent=editSnapshot.russian; resumeAfterManual=editSnapshot.resume; isGameMode=editSnapshot.manual; finishEditing(); if(editSnapshot.running) screenOcrCoordinator.start();
});
retranslateButton.addEventListener('click', async () => {
  const editedText = englishTextElement.textContent.trim(); if(!editedText) { notify(window.I18n.t("enter.some.text.to.translate")); return; }
  const requestId=++manualTranslationRequestId; retranslateButton.disabled=true; notify(window.I18n.t("translating.changes"));
  try { const result=lessonPanel.translationEnabled() ? await window.overlayApi.translate(editedText,'manual') : ''; if(requestId!==manualTranslationRequestId || !editing || englishTextElement.textContent.trim()!==editedText) return; russianTextElement.textContent=result; rememberLine(); isGameMode=true; outputRouter.setGameMode(true); finishEditing(); notify(window.I18n.t("translation.updated")); }
  catch(error) { if(requestId===manualTranslationRequestId) notify(window.I18n.t("translation.failed.you.can.retry.without.losing.your.edits")); }
  finally { retranslateButton.disabled=false; }
});
document.addEventListener('selectionchange', () => {
  const sel = window.getSelection();
  const inResult = sel?.anchorNode && [englishTextElement, russianTextElement, document.getElementById('readingText')]
    .some(element => element.contains(sel.anchorNode));
  selectedWord = inResult ? cleanSelectedWord(sel.toString()) : '';
  addWordButton.hidden = !selectedWord || editing;
  if (selectedWord && isOcrRunning) {
    resumeAfterManual = true;
    screenOcrCoordinator.stop(window.I18n.t("subtitles.paused.while.you.select.text"));
    isGameMode = true;
    outputRouter.setGameMode(true);
    updateControls();
  }
});
addWordButton.addEventListener('mousedown', event=>event.preventDefault());
document.getElementById('copyTranslation').addEventListener('click', async () => { try { await navigator.clipboard.writeText(russianTextElement.textContent); notify(window.I18n.t("translation.copied")); } catch(error) { notify(window.I18n.t("could.not.copy.select.the.text.and.press.ctrl.c")); } });
document.getElementById('minimizeWindow').addEventListener('click',()=>window.overlayApi.minimizeWindow());
document.getElementById('closeWindow').addEventListener('click',()=>window.overlayApi.quitApp());
document.getElementById('restoreSize').addEventListener('click',()=>window.overlayApi.restoreWindowSize().catch(error=>notify(error.message)));
window.overlayApi.onWindowRestored(() => { updateControls(); });
window.overlayApi.onStopOcr(() => { resumeAfterManual=false; screenOcrCoordinator.stop(window.I18n.t("subtitles.stopped")); updateControls(); });
updateControls();

let activeOcrProgressRequest = null;
let developerModeEnabled = false;
function setDeveloperMode(enabled) {
  developerModeEnabled = enabled;
  statusElement.hidden = !enabled;
  document.dispatchEvent(new CustomEvent('developer-mode-changed', { detail: { enabled } }));
}
window.overlayApi.onOcrProgress((event) => {
  if (typeof event === 'number') { if (isOcrRunning) statusElement.textContent = window.I18n.t('reading.subtitles'); return; }
  if (event?.type === 'started') activeOcrProgressRequest = `${event.generation}:${event.requestId}`;
  if (event?.type === 'progress' && activeOcrProgressRequest === `${event.generation}:${event.requestId}` && isOcrRunning) statusElement.textContent = window.I18n.t('reading.subtitles');
  if (event?.type === 'reset' && activeOcrProgressRequest === `${event.generation}:${event.requestId}`) {
    activeOcrProgressRequest = null;
    if (isOcrRunning) statusElement.textContent = window.I18n.t("watching.for.subtitles");
  }
});

window.overlayApi.onOcrAreaChanged((area, start, source) => {
  const wasRunning = isOcrRunning;
  const waiting = !hasOcrArea && wasRunning;
  automaticArea = source === 'automatic';
  hasOcrArea = Boolean(area && Number.isFinite(area.width) && Number.isFinite(area.height) && area.width > 0 && area.height > 0);
  if (automaticArea && waiting && hasOcrArea) {
    updateControls();
    return;
  }
  lessonPanel.resetScene();
  screenOcrCoordinator.stop('');
  statusElement.textContent = hasOcrArea ? window.I18n.t("ready.to.translate") : window.I18n.t("choose.a.subtitle.area.to.begin");
  updateControls();
  if (wasRunning && (hasOcrArea || automaticArea) && !isGameMode) screenOcrCoordinator.start();
  else if (start === true && hasOcrArea && !editing && !capturePending && !dialogueLive) {
    resumeSubtitles().catch(error => notify(error.message));
  }
});

document.addEventListener('keydown',event=>{if(event.key==='Escape' && editing){event.preventDefault();document.getElementById('cancelEdit').click();}});

document.addEventListener('locale-changed', updateControls);

function updateTranslationHeading() {
  document.getElementById('translationHeading').textContent=window.I18n.languages[targetLanguage];
}
function applyTargetLanguage(value) {
  if (!Object.hasOwn(window.I18n.languages,value) || value===targetLanguage) { updateTranslationHeading(); return; }
  targetLanguage=value; targetLanguageRevision++;
  const revision=targetLanguageRevision, original=englishTextElement.textContent;
  const wasRunning=isOcrRunning;
  screenOcrCoordinator.stop();
  // Cache keys include the target language; pending results are retired below.
  manualTranslationRequestId++; retranslateButton.disabled=false;
  if(snapshot) snapshot.russian='';
  if(editSnapshot) editSnapshot.russian='';
  outputRouter.clear(); englishTextElement.textContent=original;
  updateTranslationHeading(); updateControls();
  lessonPanel.dialogueReading();
  if(wasRunning) screenOcrCoordinator.start();
  else if(original.trim() && !editing && !capturePending) {
    translate(original,{scope:'language-change'}).then(result=>{
      if(revision===targetLanguageRevision && englishTextElement.textContent===original && !editing && !capturePending) { outputRouter.showTranslation(result,original); updateControls(); }
    }).catch(()=>{if(revision===targetLanguageRevision) notify(window.I18n.t('translation.failed'));});
  }
}
document.addEventListener('locale-changed',updateTranslationHeading);
updateTranslationHeading();
