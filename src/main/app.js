const { app, BrowserWindow, dialog, ipcMain, globalShortcut, desktopCapturer, nativeImage, screen, shell } = require('electron');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const { createWorker } = require('tesseract.js');
const { EnglishReader } = require('./services/english-reader');
const { ReaderDownload } = require('./services/reader-download');
const { RegionCapture } = require('./services/region-capture');
const { prepareSubtitleFrame } = require('./services/subtitle-image-preprocessor');
const { prepareDialogue, dialogueRows, translateDialogue, formatDialogue, dialoguePlacement } = require('./services/dialogue');
const { DialogueWatcher } = require('./services/dialogue-watcher');
const { JsonFileStore } = require('./services/json-file-store');
const { requestJson } = require('./services/request-json');
const { cleanScreenOcrText, hasOcrNoise, evaluateOcrResult } = require('../shared/ocr/text-utils');
const { OcrWorkerService } = require('./services/ocr-worker-service');
const { calculateCropBounds } = require('../shared/ocr/crop-bounds');
const { FrameChangeDetector } = require('../shared/ocr/frame-change-detector');
const { detectSubtitleArea } = require('../shared/ocr/subtitle-area-detector');
const { SubtitleAreaTracker, STATES, isSimilarArea, stabilizeArea, clampAreaToScreen } = require('../shared/ocr/subtitle-area-tracker');
const { adaptSubtitleArea } = require('../shared/ocr/subtitle-area-adapter');
const { getActiveOcrArea: selectActiveOcrArea, physicalAreaToDip } = require('../shared/ocr/active-ocr-area');
const { captureAreaToDisplayDipArea, displayDipAreaToCaptureArea, clampCaptureArea, validateAreaMapping } = require('../shared/ocr/ocr-area-coordinates');
const { validateSubtitleCandidate, buildSubtitleEnvelope } = require('../shared/ocr/subtitle-candidate-validator');
const { OcrMetrics } = require('./services/ocr-metrics');
const { TranslationService } = require('./services/translation-service');
const { OcrDiagnosticSampleService } = require('./services/ocr-diagnostic-sample-service');
const { DEFAULT_UI_SETTINGS, normalizeUiSettings } = require('../shared/settings/settings-store');
const { calculateNearSourceBounds } = require('../shared/output/near-source-position');

const UI_SMOKE = process.env.UI_SMOKE === '1';
const developmentRuntime = path.resolve(__dirname, '../../artifacts/runtime');
const readerRoot = app.isPackaged ? process.resourcesPath : path.join(developmentRuntime, 'english-reader');
const modelRoot = app.isPackaged ? process.env.PORTABLE_EXECUTABLE_DIR || path.resolve(readerRoot, '../..') : readerRoot;
if (!UI_SMOKE && app.isPackaged && process.env.PORTABLE_EXECUTABLE_DIR) {
  try {
    const { prepareProfile } = require('./services/portable-profile');
    const data = prepareProfile(modelRoot, app.getPath('userData'));
    app.setPath('userData', data);
    app.setPath('sessionData', data);
  } catch (error) {
    dialog.showErrorBox('Subtitle Translator Overlay', 'Не удалось подготовить папку data. Закройте предыдущую версию и перенесите папку приложения в доступное для записи место.\n' + error.message);
    app.exit(1);
  }
}
const { StudyVoice } = require('./services/study-voice');
const voice = new StudyVoice(path.join(app.isPackaged ? process.resourcesPath : developmentRuntime, 'voice'));
app.on('will-quit', () => voice.close());
const reader = new EnglishReader(path.join(readerRoot, 'runtime'), path.join(modelRoot, 'model.gguf'));
const modelDownload = new ReaderDownload(modelRoot,{
  fetch: (url,options) => require('electron').net.fetch(url,options),
  unload: () => reader.unload(),
  notify: state => settingsWindow?.webContents.send('model-progress',state)
});
app.on('will-quit', () => modelDownload.pause());
app.on('will-quit', () => reader.close());
process.on?.('exit', () => reader.close());
const regionCapture = process.platform === 'win32' && process.env.OCR_CAPTURE !== 'electron'
  ? new RegionCapture(path.join(app.isPackaged ? process.resourcesPath : developmentRuntime, 'RegionCapture.exe'))
  : null;
if (UI_SMOKE) app.setPath('userData', process.env.UI_SMOKE_USER_DATA || path.join(require('node:os').tmpdir(), `subtitle-overlay-ui-smoke-${process.pid}`));
if (UI_SMOKE) {
  process.on('uncaughtException', (error) => {
    console.error('UI smoke uncaught exception:', error.stack || error.message);
    app.exit(1);
  });
}
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
});

const { createIpcHandler } = require('./services/ipc-handler');
const handleIpc = createIpcHandler({ ipcMain, BrowserWindow, sourceRoot: path.join(__dirname, '..') });

app.disableHardwareAcceleration();
const singleInstanceLock = app.requestSingleInstanceLock();

let mainWindow;
let selectionWindow;
let settingsWindow;
let dictionaryWindow;
let captureWindow;
let dialogueWindow;
let dialogueWatcher;
let dialogueArea;
let dialoguePending = false;
let dialogueShortcut = false;
let nearSourceWindow;
let developerManualOcrZoneWindow;
let developerAutomaticOcrZoneWindow;
let developerSubtitleCandidateWindow;
const gameOcrWorker = new OcrWorkerService({ createWorker: createAppOcrWorker, layout: 'sparse' });
let gameRequestId = 0;
let ocrArea = null;
let ocrAnchorBoundsDip = null;
let manualOcrArea = null;
let manualOcrAnchorBoundsDip = null;
let automaticOcrArea = null;
let automaticOcrAnchorBoundsDip = null;
let automaticDisplayId = null;
let lastAutomaticBoundsDip = null;
let automaticAreaAdapterState = {};
let automaticAreaAdaptation = { lineCountEstimate: null, areaAdapted: null, adaptationReason: null, expandedTop: false, expandedBottom: false };
let nearSourceContent = null;
let nearSourceVisible = false;
let nearSourceSettings = normalizeUiSettings(DEFAULT_UI_SETTINGS);
let detectedSubtitleBoundsDip = null;
let detectedSubtitleDisplayId = null;
let detectedSubtitleLocalArea = null;
let detectedSubtitleCaptureSize = null;
let automaticCaptureSize = null;
let automaticAreaRevision = 0;
let lastDetectionSample = null;
let subtitleDetectionBusy = false;
let subtitleDetectionRequestId = 0;
let subtitleDetectionRetryTimer = null;
let pendingDistantCandidate = null;
const subtitleAreaTracker = new SubtitleAreaTracker();
const subtitleTrackingMetrics = { globalSearches: 0, totalSearchMs: 0, reacquireCount: 0, lockedStartedAt: null, lockedMs: 0, captureCount: 0, ocrRequestCount: 0, acceptedSubtitleCount: 0, duplicateRejectedCount: 0, emptyResultCount: 0, fallbackCount: 0, detector640Ms: 0, fallbackDetectorMs: 0, automaticEmptyFrames: 0, recentOcrRequests: [], recentGlobalSearches: [] };

function createAppOcrWorker(language, oem, options) {
  return createWorker(language, oem, {
    ...options, gzip: false, cacheMethod: 'none',
    langPath: app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..', 'resources', 'ocr'),
    ...(app.isPackaged ? { workerPath: path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'tesseract.js', 'src', 'worker-script', 'node', 'index.js') } : {})
  });
}

function getActiveOcrArea() {
  return selectActiveOcrArea({ manualArea: manualOcrArea, manualAnchorBoundsDip: manualOcrAnchorBoundsDip, automaticArea: automaticOcrArea, automaticAnchorBoundsDip: automaticOcrAnchorBoundsDip, automaticDisplayId });
}
function activeOcrArea() { return getActiveOcrArea()?.area || null; }
function activeOcrAnchorBoundsDip() { return getActiveOcrArea()?.anchorBoundsDip || null; }
function activeAreaSource() { return getActiveOcrArea()?.source || null; }
function syncActiveOcrArea() { const active = getActiveOcrArea(); ocrArea = active?.area || null; ocrAnchorBoundsDip = active?.anchorBoundsDip || null; }

function trackingDetails() {
  const snapshot = subtitleAreaTracker.snapshot();
  const visualizedAreaType = detectedSubtitleBoundsDip ? 'candidate' : activeAreaSource();
  const visualWindow = visualizedAreaType === 'candidate' ? developerSubtitleCandidateWindow : visualizedAreaType === 'automatic' ? developerAutomaticOcrZoneWindow : developerManualOcrZoneWindow;
  return {
    areaSource: activeAreaSource(), trackerState: snapshot.state, emptyDurationMs: snapshot.emptyDurationMs,
    lockedArea: automaticOcrArea ? { width: automaticOcrArea.width, height: automaticOcrArea.height } : null,
    lineCountEstimate: automaticAreaAdaptation.lineCountEstimate,
    areaAdapted: automaticAreaAdaptation.areaAdapted,
    adaptationReason: automaticAreaAdaptation.adaptationReason,
    expandedTop: automaticAreaAdaptation.expandedTop,
    expandedBottom: automaticAreaAdaptation.expandedBottom,
    lastGlobalSearchDurationMs: subtitleTrackingMetrics.globalSearches ? subtitleTrackingMetrics.totalSearchMs / subtitleTrackingMetrics.globalSearches : null,
    reacquireCount: subtitleTrackingMetrics.reacquireCount,
    captureCount: subtitleTrackingMetrics.captureCount, ocrRequestCount: subtitleTrackingMetrics.ocrRequestCount,
    acceptedSubtitleCount: subtitleTrackingMetrics.acceptedSubtitleCount, duplicateRejectedCount: subtitleTrackingMetrics.duplicateRejectedCount,
    emptyResultCount: subtitleTrackingMetrics.emptyResultCount, fallbackCount: subtitleTrackingMetrics.fallbackCount,
    detector640Ms: Math.round(subtitleTrackingMetrics.detector640Ms), fallbackDetectorMs: Math.round(subtitleTrackingMetrics.fallbackDetectorMs),
    ocrRequestsPerMinute: subtitleTrackingMetrics.recentOcrRequests.length, globalSearchesPerMinute: subtitleTrackingMetrics.recentGlobalSearches.length
    , visualizedAreaType, activeOcrArea: ocrArea ? { ...ocrArea } : null,
    overlayWindow: visualWindow && !visualWindow.isDestroyed() ? (visualWindow.isVisible() ? 'visible' : 'hidden') : 'destroyed'
    , detection: lastDetectionSample?.status || null
  };
}

function sendTrackingStatus(stage) {
  if (settingsWindow && developerMode) sendDeveloperStatus(stage, trackingDetails());
}

function developerZoneColor(theme) {
  return theme === 'light' ? '#2859bd' : '#9bb9ff';
}

function excludeWindowFromScreenCapture(window) {
  // Electron 31 uses WDA_EXCLUDEFROMCAPTURE on supported Windows versions.
  try { window.setContentProtection(true); } catch (_) {}
}

let developerMode = false;
function sendDeveloperStatus(stage, details = {}) {
  if (developerMode) settingsWindow?.webContents.send('developer-status', { stage, ...details });
}

function updateDeveloperZone({ window, setWindow, getWindow, boundsDip, type, settings }) {
  if (settings.developerMode !== true || !boundsDip) {
    if (window && !window.isDestroyed()) window.hide();
    return;
  }
  const border = 2;
  const bounds = { x: Math.round(boundsDip.x - border), y: Math.round(boundsDip.y - border), width: Math.max(1, Math.round(boundsDip.width + border * 2)), height: Math.max(1, Math.round(boundsDip.height + border * 2)) };
  if (!window || window.isDestroyed()) {
    const created = new BrowserWindow({ ...bounds, transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true, focusable: false, resizable: false, show: false, webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false } });
    setWindow(created);
    created.setAlwaysOnTop(true, 'screen-saver'); excludeWindowFromScreenCapture(created); created.setIgnoreMouseEvents(true);
    created.loadFile(path.join(__dirname, '..', 'renderer', 'overlays', 'developer-zone', 'developer-ocr-zone.html'));
    created.webContents.once('did-finish-load', () => {
      if (getWindow() !== created || created.isDestroyed() || loadUiSettings().developerMode !== true) return;
      created.webContents.send('developer-ocr-zone-theme', developerZoneColor(settings.theme));
      created.webContents.send('developer-ocr-zone-style', type);
      created.webContents.send('developer-ocr-zone-state', { type, bounds: boundsDip });
      if (!created.isDestroyed()) created.showInactive();
    });
    created.on('closed', () => {
      if (type === 'manual' && developerManualOcrZoneWindow === created) developerManualOcrZoneWindow = null;
      if (type === 'automatic' && developerAutomaticOcrZoneWindow === created) developerAutomaticOcrZoneWindow = null;
      if (mainWindow && !mainWindow.isDestroyed()) setTimeout(() => updateDeveloperOcrZone(), 0);
    });
  } else {
    window.setBounds(bounds); window.webContents.send('developer-ocr-zone-theme', developerZoneColor(settings.theme)); window.webContents.send('developer-ocr-zone-style', type); window.webContents.send('developer-ocr-zone-state', { type, bounds: boundsDip });
    if (!window.isVisible()) window.showInactive();
  }
}

function updateDeveloperOcrZone(settings = loadUiSettings()) {
  developerMode = settings.developerMode === true;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  updateDeveloperZone({ window: developerManualOcrZoneWindow, setWindow: (value) => { developerManualOcrZoneWindow = value; }, getWindow: () => developerManualOcrZoneWindow, boundsDip: manualOcrAnchorBoundsDip, type: 'manual', settings });
  updateDeveloperZone({ window: developerAutomaticOcrZoneWindow, setWindow: (value) => { developerAutomaticOcrZoneWindow = value; }, getWindow: () => developerAutomaticOcrZoneWindow, boundsDip: automaticOcrAnchorBoundsDip, type: 'automatic', settings });
}

function updateDeveloperSubtitleCandidateZone(settings = loadUiSettings()) {
  if (settings.developerMode !== true) {
    if (developerSubtitleCandidateWindow && !developerSubtitleCandidateWindow.isDestroyed()) developerSubtitleCandidateWindow.close();
    return;
  }
  if (!detectedSubtitleBoundsDip) {
    if (developerSubtitleCandidateWindow && !developerSubtitleCandidateWindow.isDestroyed()) developerSubtitleCandidateWindow.hide();
    return;
  }
  const border = 2;
  const bounds = {
    x: Math.round(detectedSubtitleBoundsDip.x - border),
    y: Math.round(detectedSubtitleBoundsDip.y - border),
    width: Math.max(1, Math.round(detectedSubtitleBoundsDip.width + border * 2)),
    height: Math.max(1, Math.round(detectedSubtitleBoundsDip.height + border * 2))
  };
  if (!developerSubtitleCandidateWindow || developerSubtitleCandidateWindow.isDestroyed()) {
    developerSubtitleCandidateWindow = new BrowserWindow({ ...bounds, transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true, focusable: false, resizable: false, show: false, webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false } });
    developerSubtitleCandidateWindow.setAlwaysOnTop(true, 'screen-saver');
    excludeWindowFromScreenCapture(developerSubtitleCandidateWindow);
    developerSubtitleCandidateWindow.setIgnoreMouseEvents(true);
    developerSubtitleCandidateWindow.loadFile(path.join(__dirname, '..', 'renderer', 'overlays', 'developer-zone', 'developer-subtitle-candidate.html'));
    const created = developerSubtitleCandidateWindow;
    created.webContents.once('did-finish-load', () => { if (developerSubtitleCandidateWindow === created && !created.isDestroyed() && detectedSubtitleBoundsDip && loadUiSettings().developerMode === true) { created.webContents.send('developer-subtitle-candidate-state', { visible: true }); created.showInactive(); } });
    created.on('closed', () => { if (developerSubtitleCandidateWindow === created) developerSubtitleCandidateWindow = null; });
  } else {
    developerSubtitleCandidateWindow.setBounds(bounds);
    if (!developerSubtitleCandidateWindow.isVisible()) developerSubtitleCandidateWindow.showInactive();
  }
}

function displayForSubtitleDetection() {
  return ocrAnchorBoundsDip ? screen.getDisplayMatching(ocrAnchorBoundsDip) : screen.getPrimaryDisplay();
}

function subtitleCandidateBoundsDip(candidate, imageSize, display) { return captureAreaToDisplayDipArea(clampCaptureArea(candidate, imageSize), imageSize, display.bounds); }

function setAutomaticAreaFromCandidate(candidateCaptureArea, captureSize, display, { reacquired = false } = {}) {
  const relative = clampCaptureArea(candidateCaptureArea, captureSize);
  const previous = automaticOcrAnchorBoundsDip && automaticDisplayId === display.id
    ? displayDipAreaToCaptureArea(automaticOcrAnchorBoundsDip, captureSize, display.bounds) : null;
  automaticOcrArea = stabilizeArea(previous, relative, captureSize);
  automaticCaptureSize = { ...captureSize };
  automaticOcrAnchorBoundsDip = captureAreaToDisplayDipArea(automaticOcrArea, automaticCaptureSize, display.bounds);
  automaticAreaRevision += 1;
  lastAutomaticBoundsDip = { ...automaticOcrAnchorBoundsDip };
  automaticDisplayId = display.id;
  automaticAreaAdapterState = {};
  automaticAreaAdaptation = { lineCountEstimate: null, areaAdapted: null, adaptationReason: null, expandedTop: false, expandedBottom: false };
  syncActiveOcrArea();
  frameChangeDetector.reset();
  if (reacquired) subtitleTrackingMetrics.reacquireCount += 1;
  subtitleTrackingMetrics.lockedStartedAt = performance.now();
  updateDeveloperOcrZone();
  mainWindow?.webContents.send('ocr-area-changed', ocrArea, false, 'automatic');
}

function stopAutomaticTracking(notify = true) {
  subtitleDetectionRequestId += 1;
  automaticAreaRevision += 1;
  if (subtitleTrackingMetrics.lockedStartedAt) subtitleTrackingMetrics.lockedMs += performance.now() - subtitleTrackingMetrics.lockedStartedAt;
  subtitleTrackingMetrics.lockedStartedAt = null;
  subtitleAreaTracker.dispatch('manualStop');
  automaticOcrArea = null;
  automaticCaptureSize = null;
  automaticOcrAnchorBoundsDip = null;
  automaticDisplayId = null;
  lastAutomaticBoundsDip = null;
  automaticAreaAdapterState = {};
  automaticAreaAdaptation = { lineCountEstimate: null, areaAdapted: null, adaptationReason: null, expandedTop: false, expandedBottom: false };
  pendingDistantCandidate = null;
  clearTimeout(subtitleDetectionRetryTimer);
  subtitleDetectionRetryTimer = null;
  syncActiveOcrArea();
  frameChangeDetector.reset();
  updateDeveloperOcrZone();
  if (notify) mainWindow?.webContents.send('ocr-area-changed', ocrArea);
  sendTrackingStatus('Auto tracking stopped');
}

function automaticGuardBounds(imageSize, padding = 0) {
  const guard = Math.max(16, Math.round(imageSize.height * 0.02));
  const bounds = clampCaptureArea({ ...automaticOcrArea, y: automaticOcrArea.y - guard, height: automaticOcrArea.height + guard * 2 }, imageSize);
  return clampCaptureArea({ ...bounds, y: bounds.y - padding, height: bounds.height + 2 * padding }, imageSize);
}

function adaptAutomaticArea(source, display, imageSize, capturedAt) {
  const guardBounds = automaticGuardBounds(imageSize);
  const guardCrop = source.crop(guardBounds);
  const result = adaptSubtitleArea({
    area: automaticOcrArea,
    screen: imageSize,
    image: { width: guardCrop.getSize().width, height: guardCrop.getSize().height, data: guardCrop.toBitmap(), pixelOrder: 'bgra', originY: guardBounds.y },
    state: automaticAreaAdapterState,
    now: capturedAt
  });
  automaticAreaAdapterState = result.state;
  automaticAreaAdaptation = { lineCountEstimate: result.lineCountEstimate, areaAdapted: result.changed, adaptationReason: result.reason, expandedTop: result.expandedTop, expandedBottom: result.expandedBottom };
  if (!result.changed) return null;
  automaticOcrArea = result.area;
  automaticCaptureSize = { ...imageSize };
  automaticOcrAnchorBoundsDip = captureAreaToDisplayDipArea(automaticOcrArea, automaticCaptureSize, display.bounds);
  automaticAreaRevision += 1;
  lastAutomaticBoundsDip = { ...automaticOcrAnchorBoundsDip };
  syncActiveOcrArea();
  updateDeveloperOcrZone();
  sendTrackingStatus(`Auto area adapted: ${result.reason}`);
  return result;
}
let gameOcrBusy = false;
let gameModeEnabled = false;
const gameTranslationCache = new Map();
const gameDictionaryCache = new Map();
const { SceneContext } = require('./services/context-translation');
const sceneContext = new SceneContext();
const translationService = new TranslationService({
  reader: UI_SMOKE && !process.env.READER_SMOKE ? null : reader,
  deepLKey: !UI_SMOKE && process.env.STO_USE_DEEPL === '1' ? process.env.DEEPL_AUTH_KEY : '',
  fetch: (...args) => fetch(...args) });
const ocrMetrics = new OcrMetrics();
const screenOcrWorker = new OcrWorkerService({
  createWorker: createAppOcrWorker,
  logger: (message) => {
    const request = message.request;
    if (message.status === 'recognizing text' && request) {
      if (request.progress) mainWindow?.webContents.send('ocr-progress', { type: 'progress', requestId: request.requestId, generation: request.generation, progress: Math.round(message.progress * 100) });
      if (process.env.OCR_DEBUG === '1') console.debug('[OCR] progress', { requestId: request.requestId, generation: request.generation, progress: Math.round(message.progress * 100) });
    }
    if (message.status === 'worker-ready') ocrMetrics.record(message);
  }
});
const frameChangeDetector = new FrameChangeDetector();
let screenFrameId = 0;
const ocrDiagnosticSamples = new OcrDiagnosticSampleService({ getUserDataPath: () => app.getPath('userData'), getAppVersion: () => app.getVersion() });
const pendingFrames = new Map();
let lastRecognition = null;

function rememberFrame(frameId, crop, data, captureMode, display) {
  pendingFrames.set(frameId, {
    crop, data, revision: automaticAreaRevision,
    captureMode,
    ocrArea: ocrArea ? { ...ocrArea } : null,
    tracking: { state: subtitleAreaTracker.state, reacquireCount: subtitleTrackingMetrics.reacquireCount,
      areaSource: activeAreaSource(), lineCountEstimate: automaticAreaAdaptation.lineCountEstimate,
      areaAdapted: automaticAreaAdaptation.areaAdapted, adaptationReason: automaticAreaAdaptation.adaptationReason },
    screen: { width: display.size.width, height: display.size.height, scaleFactor: display.scaleFactor || 1 }
  });
  while (pendingFrames.size > 2) pendingFrames.delete(pendingFrames.keys().next().value);
}

function dictionaryFilePath() {
  return path.join(app.getPath('userData'), 'dictionary.json');
}

const { StudyProgress } = require('./services/study-progress');
const progress = new StudyProgress(() => path.join(app.getPath('userData'), 'progress.json'));
const dictionaryStore = new JsonFileStore({
  filePath: dictionaryFilePath, defaults: [],
  normalize: entries => {
    if (!Array.isArray(entries) || entries.some(entry => !entry || typeof entry !== 'object' ||
      ['english', 'russian', 'sourceText', 'transcription'].some(key => entry[key] != null && typeof entry[key] !== 'string'))) {
      throw new Error('Dictionary data is invalid. The existing file was preserved.');
    }
    return entries;
  }
});
async function readDictionary() { await dictionaryStore.tail; return dictionaryStore.read(); }

function cleanOcrText(text) {
  return cleanScreenOcrText(text);
}

function defaultOcrArea(imageSize) {
  const cropHeight = Math.round(imageSize.height * 0.18);
  const cropWidth = Math.round(imageSize.width * 0.58);
  return {
    x: Math.round((imageSize.width - cropWidth) / 2),
    y: Math.round(imageSize.height * 0.74),
    width: cropWidth,
    height: cropHeight
  };
}

function clampArea(area, imageSize) {
  const x = Math.max(0, Math.min(imageSize.width - 1, Math.round(area.x)));
  const y = Math.max(0, Math.min(imageSize.height - 1, Math.round(area.y)));
  const width = Math.max(20, Math.min(imageSize.width - x, Math.round(area.width)));
  const height = Math.max(20, Math.min(imageSize.height - y, Math.round(area.height)));
  return { x, y, width, height };
}

function physicalSize(display) {
  const scale = display.scaleFactor || 1;
  return { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) };
}

// Keep screenshots enabled. Remove the app's pixels only from local OCR buffers.
function maskReaderWindows(data, display, size, region = { x: 0, y: 0, ...size }) {
  let changed = false;
  const scaleX = size.width / display.bounds.width, scaleY = size.height / display.bounds.height;
  for (const win of [mainWindow, nearSourceWindow, settingsWindow, dictionaryWindow]) {
    if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) continue;
    const rect = win.getBounds();
    const x = (rect.x - display.bounds.x) * scaleX - region.x;
    const y = (rect.y - display.bounds.y) * scaleY - region.y;
    const left = Math.max(0, Math.floor(x)), right = Math.min(region.width, Math.ceil(x + rect.width * scaleX));
    if (left >= right) continue;
    const bottom = Math.min(region.height, Math.ceil(y + rect.height * scaleY));
    for (let row = Math.max(0, Math.floor(y)); row < bottom; row++) {
      changed = true;
      data.fill(0, 4 * (row * region.width + left), 4 * (row * region.width + right));
    }
  }
  return changed;
}

function maskedScreenshot(image, display) {
  const size = image.getSize(), data = image.toBitmap();
  maskReaderWindows(data, display, size);
  return { ...size, data, pixelOrder: 'bgra' };
}

async function captureScreen(display, region, strictDisplay = false) {
  const size = physicalSize(display);
  if (regionCapture && region && display.id === screen.getPrimaryDisplay().id) {
    const data = await regionCapture.read(region, size);
    if (data) {
      maskReaderWindows(data, display, size, region);
      // Automatic tracking may inspect a guard band and then select a subregion.
      // Manual selections use the original bytes with no NativeImage round trip.
      const { x, y, width, height } = region;
      return { size, backend: 'region', crop(bounds) {
        const top = bounds.y - y;
        if (bounds.x !== x || bounds.width !== width || top < 0 || top + bounds.height > height) return null;
        const pixels = data.subarray(top * width * 4, (top + bounds.height) * width * 4);
        const dimensions = { width, height: bounds.height };
        return { getSize: () => dimensions, toBitmap: () => pixels,
          toPNG: () => nativeImage.createFromBitmap(pixels, dimensions).toPNG() };
      } };
    }
  }
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
  const source = sources.find(entry => entry.display_id === String(display.id)) || (!strictDisplay && sources[0]);
  if (!source) return null;
  const imageSize = source.thumbnail.getSize();
  return { size: imageSize, backend: 'electron', crop(bounds) {
    const crop = source.thumbnail.crop(bounds);
    const pixels = crop.toBitmap();
    const masked = maskReaderWindows(pixels, display, imageSize, bounds);
    return { getSize: () => crop.getSize(), toBitmap: () => pixels,
      toPNG: () => masked ? nativeImage.createFromBitmap(pixels, crop.getSize()).toPNG() : crop.toPNG() };
  } };
}

function createSelectionWindow(start = false) {
  const display = screen.getPrimaryDisplay();
  selectionWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    show: !UI_SMOKE,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      offscreen: UI_SMOKE,
      nodeIntegration: false
    }
  });

  // Exclude the transient selection frame itself from its OCR preview.
  excludeWindowFromScreenCapture(selectionWindow);
  selectionWindow.startOnConfirm = start;
  selectionWindow.setAlwaysOnTop(true, 'screen-saver');
  selectionWindow.loadFile(path.join(__dirname, '..', 'renderer', 'capture', 'select.html'));
  selectionWindow.on('closed', () => {
    selectionWindow = null;
    frameChangeDetector.reset();
  });
}

function createToolWindow(fileName, title, width, height) {
  const existingWindow = fileName === 'renderer/settings/settings.html' ? settingsWindow : dictionaryWindow;
  if (existingWindow && !existingWindow.isDestroyed()) {
    existingWindow.show();
    existingWindow.focus();
    return existingWindow;
  }

  const toolWindow = new BrowserWindow({
    icon: path.join(__dirname, '..', 'assets', 'app.ico'),
    width,
    height,
    minWidth: 360,
    minHeight: 260,
    frame: false,
    alwaysOnTop: true,
    resizable: true,
    title,
    parent: mainWindow,
    show: !UI_SMOKE,
    paintWhenInitiallyHidden: UI_SMOKE,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      offscreen: UI_SMOKE,
      nodeIntegration: false
    }
  });

  toolWindow.setAlwaysOnTop(true, 'screen-saver');
  toolWindow.loadFile(path.join(__dirname, '..', fileName));
  toolWindow.on('closed', () => {
    if (fileName === 'renderer/settings/settings.html') settingsWindow = null;
    if (fileName === 'renderer/dictionary/dictionary.html') dictionaryWindow = null;
  });

  if (fileName === 'renderer/settings/settings.html') settingsWindow = toolWindow;
  if (fileName === 'renderer/dictionary/dictionary.html') dictionaryWindow = toolWindow;
  return toolWindow;
}

function createCaptureWindow(dialogue = false) {
  const display = screen.getPrimaryDisplay();
  captureWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    show: !UI_SMOKE,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      offscreen: UI_SMOKE,
      nodeIntegration: false
    }
  });
  excludeWindowFromScreenCapture(captureWindow);
  captureWindow.setAlwaysOnTop(true, 'screen-saver');
  captureWindow.loadFile(path.join(__dirname, '..', 'renderer', 'capture', 'capture-select.html'), {
    query: { dialogue: dialogue ? '1' : '0', shortcut: dialogueShortcut ? '1' : '0' }
  });
  const createdCapture = captureWindow;
  captureWindow.on('closed', () => {
    captureWindow = null;
    if (!createdCapture.captureCommitted) mainWindow?.webContents.send('capture-result', { cancelled: true });
  });
}

function sendNearSourceState() {
  if (!nearSourceWindow || nearSourceWindow.isDestroyed()) return;
  nearSourceWindow.webContents.send('near-source-overlay-settings', nearSourceSettings);
  if (nearSourceContent) nearSourceWindow.webContents.send('near-source-overlay-content', nearSourceContent);
  if (nearSourceContent) placeNearSourceOverlay();
}

function nearSourceOverlaySize(display) {
  const width = Math.max(240, Math.min(nearSourceSettings.nearSourceMaxWidth, display.workArea.width));
  const lineHeight = nearSourceSettings.nearSourceFontSize * 1.25;
  return { width, height: Math.max(40, Math.ceil(lineHeight * nearSourceSettings.nearSourceMaxLines + 20)) };
}

function createNearSourceWindow() {
  if (nearSourceWindow && !nearSourceWindow.isDestroyed()) return nearSourceWindow;
  nearSourceWindow = new BrowserWindow({
    width: 300,
    height: 100,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      offscreen: UI_SMOKE,
      nodeIntegration: false
    }
  });
  nearSourceWindow.setAlwaysOnTop(true, 'screen-saver');
  nearSourceWindow.setIgnoreMouseEvents(true);
  nearSourceWindow.loadFile(path.join(__dirname, '..', 'renderer', 'overlays', 'near-source', 'near-source-overlay.html'));
  nearSourceWindow.webContents.once('did-finish-load', sendNearSourceState);
  nearSourceWindow.on('closed', () => { nearSourceWindow = null; });
  return nearSourceWindow;
}

function hideNearSourceOverlay() {
  nearSourceVisible = false;
  if (nearSourceWindow && !nearSourceWindow.isDestroyed()) nearSourceWindow.hide();
}

function updateNearSourceSettings(settings) {
  nearSourceSettings = normalizeUiSettings({ ...nearSourceSettings, ...settings });
  if (nearSourceWindow && !nearSourceWindow.isDestroyed()) {
    nearSourceWindow.webContents.send('near-source-overlay-settings', nearSourceSettings);
    if (nearSourceContent) placeNearSourceOverlay();
  }
}

function isNearSourceEnabled() {
  return ['overlay', 'both'].includes(nearSourceSettings.displayMode) && !gameModeEnabled;
}

function showNearSourceOverlay(payload) {
  if (!isNearSourceEnabled() || !ocrAnchorBoundsDip || typeof payload?.text !== 'string' || !payload.text.trim()) return false;
  nearSourceContent = { text: payload.text };
  nearSourceVisible = true;
  const window = createNearSourceWindow();
  if (process.env.OCR_DEBUG === '1') console.debug('[OCR] overlay show requested', { textLength: payload.text.length });
  if (!window.webContents.isLoading()) {
    window.webContents.send('near-source-overlay-content', nearSourceContent);
    placeNearSourceOverlay();
  }
  return true;
}

function placeNearSourceOverlay() {
  if (!nearSourceVisible || !isNearSourceEnabled() || !nearSourceContent || !ocrAnchorBoundsDip) return false;
  const window = createNearSourceWindow();
  const display = screen.getDisplayMatching(ocrAnchorBoundsDip);
  const overlaySize = nearSourceOverlaySize(display);
  const bounds = calculateNearSourceBounds({
    anchorBounds: ocrAnchorBoundsDip,
    overlaySize,
    workArea: display.workArea,
    placement: nearSourceSettings.nearSourcePlacement,
    verticalOffset: nearSourceSettings.nearSourceVerticalOffset
  });
  const currentBounds = window.getBounds();
  if (currentBounds.x !== bounds.x || currentBounds.y !== bounds.y || currentBounds.width !== bounds.width || currentBounds.height !== bounds.height) {
    try { window.setBounds(bounds); } catch (error) { console.error('[Near source overlay] positioning failed', error); return false; }
  }
  if (!window.isVisible()) window.showInactive();
  if (process.env.OCR_DEBUG === '1') console.debug('[OCR] overlay shown', { width: bounds.width, height: bounds.height });
  return true;
}

let dialogueFrame = null;
let showRussian = true;
function drawDialogueReading(variant = '') {
  if (!dialogueFrame || !dialogueWindow || dialogueWindow.isDestroyed()) return;
  dialogueFrame.variant = variant;
  const { rows, position } = dialogueFrame;
  const lines = variant.split('\n');
  const output = rows.map((row, i) => {
    const prefix = formatDialogue([row], 'text').slice(0, -row.text.length - (row.action ? 2 : 0));
    const line = lines.length === rows.length && lines[i].startsWith(prefix) ? lines[i].slice(prefix.length) : '';
    const reading = row.action ? line.replace(/^\*|\*$/g, '') : line;
    return { ...row, reading: reading !== row.text ? reading : '', translation: showRussian ? row.translation : '' };
  });
  dialogueWindow.webContents.send('dialogue-result', output, position);
}

function closeDialogue() {
  sceneContext.reset();
  dialogueFrame = null;
  if (dialogueWatcher) {
    dialogueWatcher.stop();
    dialogueWatcher = null;
    translationService.abortScope('game');
    mainWindow?.webContents.send('capture-result', dialoguePending ? { cancelled: true } : { dialogueStopped: true });
    dialoguePending = false;
  }
  if (dialogueWindow && !dialogueWindow.isDestroyed()) dialogueWindow.close();
  dialogueWindow = null;
}

async function showDialogue(area, display, rows, current) {
  const { position, bounds } = dialoguePlacement(area, display);
  if (!dialogueWindow || dialogueWindow.isDestroyed()) {
    const overlay = new BrowserWindow({
      ...bounds, transparent: true, frame: false, show: false, focusable: false, skipTaskbar: true,
      resizable: false, webPreferences: {
        preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false
      }
    });
    dialogueWindow = overlay;
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.setIgnoreMouseEvents(true);
    // Only the fallback dialogue card sits directly over the text it tracks.
    if (position === 'paired') excludeWindowFromScreenCapture(overlay);
    try {
      await overlay.loadFile(path.join(__dirname, '..', 'renderer', 'overlays', 'dialogue', 'dialogue.html'));
    } catch (error) {
      if (!overlay.isDestroyed()) overlay.close();
      throw error;
    }
  }
  if (!current() || dialogueWindow.isDestroyed()) return;
  dialogueFrame = { rows, position };
  drawDialogueReading();
  if (!UI_SMOKE) dialogueWindow.showInactive();
}

async function captureGameArea(area, display) {
  const region = calculateCropBounds({ imageSize: physicalSize(display), displaySize: display.size, ocrArea: area });
  const source = await captureScreen(display, region, true);
  if (!source) throw new Error('Screen capture is unavailable');
  const bounds = calculateCropBounds({ imageSize: source.size, displaySize: display.size, ocrArea: area });
  return source.crop(bounds);
}

function watchDialogue(area) {
  closeDialogue();
  const display = screen.getPrimaryDisplay();
  const requestId = ++gameRequestId;
  dialoguePending = true;
  dialogueArea = area;
  let structured = false;
  function publish(result) {
    dialoguePending = false;
    mainWindow?.webContents.send('capture-result', { dialogue: true, ...result });
  }
  dialogueWatcher = new DialogueWatcher({
    capture: async () => {
      const crop = await captureGameArea(area, display);
      return { ...crop.getSize(), data: crop.toBitmap() };
    },
    clear: () => {
      translationService.abortScope('game');
      const visible = dialogueWindow && !dialogueWindow.isDestroyed() && dialogueWindow.isVisible();
      dialogueFrame = null;
      if (visible) dialogueWindow.hide();
      if (visible || dialoguePending) publish({ waiting: true });
    },
    report: error => publish({ error: error.message || 'Dialogue capture failed' }),
    read: async (bitmap, current) => {
      const { image, imageSize } = prepareDialogue(bitmap);
      const result = await screenOcrWorker.recognize(image, { requestId, blocks: true });
      if (!current()) return;
      const rows = dialogueRows({ blocks: result.data.blocks, imageSize });
      // Once a structured dialogue has been seen, ignore stray HUD text
      // between conversations in the same part of the screen.
      const hasMarkers = rows.some(row => row.speaker || row.number);
      if (!rows.length || (structured && !hasMarkers)) {
        publish({ waiting: true });
        return;
      }
      structured ||= hasMarkers;
      let translated = rows.map(row => ({ ...row, translation: '' }));
      if (showRussian || loadUiSettings().targetLanguage !== 'ru') {
        try {
          translated = await translateDialogue(rows, text => {
            if (!current()) throw new Error('Dialogue changed');
            return translateToSelectedLanguage(text, 'game');
          });
        } catch (error) {
          if (!current()) return;
          if (loadUiSettings().targetLanguage !== 'ru') throw error;
          // Offline English study is still available when a provider fails.
        }
      }
      if (!current()) return;
      await showDialogue(area, display, translated, current);
      if (current()) publish({
        original: formatDialogue(translated, 'text'), translation: translated.some(row => row.translation) ? formatDialogue(translated, 'translation') : ''
      });
    }
  });
  return dialogueWatcher.poll();
}

async function runCaptureTranslate(area, dialogue = false) {
  if (gameOcrBusy || !gameModeEnabled || !area || ![area.x, area.y, area.width, area.height].every(Number.isFinite) || area.width <= 0 || area.height <= 0) return false;
  if (dialogue) return watchDialogue(area);
  const requestId = ++gameRequestId;
  gameOcrBusy = true;
  let text = '';
  try {
    const crop = await captureGameArea(area, screen.getPrimaryDisplay());
    if (requestId !== gameRequestId || !gameModeEnabled) return false;
    const pngBuffer = crop.toPNG();

    const result = await gameOcrWorker.recognize(pngBuffer, { requestId });
    if (requestId !== gameRequestId || !gameModeEnabled) return false;

    text = cleanGameOcrText(result.data.text);
    const words = extractGameWords(text);

    if (!text) {
      mainWindow?.webContents.send('capture-result', { original: '', translation: '', words: [] });
      return;
    }

    const translation = await translateToSelectedLanguage(text, 'game');
    if (requestId !== gameRequestId || !gameModeEnabled) return false;

    const wordEntries = words.map((w) => ({
      english: w,
      russian: ''
    }));

    if (!UI_SMOKE) restoreMainWindow();
    mainWindow?.webContents.send('capture-result', {
      original: text,
      translation: translation || '',
      words: wordEntries
    });
  } catch (error) {
    if (requestId === gameRequestId && gameModeEnabled) {
      if (text && !UI_SMOKE) restoreMainWindow();
      mainWindow?.webContents.send('capture-result', { original: text, error: error.message || 'Capture translation failed' });
    }
    console.error('Capture translate error:', error);
  } finally {
    gameOcrBusy = false;
  }
}

function cleanGameOcrText(text) {
  return String(text || '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[|_{}[\]<>~`^]/g, '')
    .replace(/[^a-zA-Z0-9 .,!?'"\-:;()[\]\n]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ +/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter(line => !hasOcrNoise(line))
    .filter((l) => /^(?:no|go|hi|ok|we|me|us|it|is|am|be|do|he|up|in|on|to|at|by|if|so|or)$/i.test(l)
      || (l.length >= 3 && /[a-zA-Z]{2}/.test(l)))
    .join('\n')
    .trim();
}

function extractGameWords(text) {
  const seen = new Set();
  return text
    .split(/[\s\n,.;:!?()[\]]+/)
    .map((w) => w.replace(/^['"]+|['"]+$/g, '').trim())
    .filter((w) => w.length >= 3 && /^[a-zA-Z'-]+$/.test(w))
    .filter((w) => {
      const lower = w.toLowerCase();
      if (seen.has(lower)) return false;
      seen.add(lower);
      return true;
    })
    .slice(0, 30);
}

async function refreshDictionaryCache() {
  const entries = await readDictionary();
  gameDictionaryCache.clear();
  entries.forEach((e) => {
    const word = (e.english || '').toLowerCase().trim();
    if (word) gameDictionaryCache.set(word, true);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    icon: path.join(__dirname, '..', 'assets', 'app.ico'),
    width: 980,
    height: 360,
    minWidth: 620,
    minHeight: 260,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: true,
    skipTaskbar: false,
    show: !UI_SMOKE,
    paintWhenInitiallyHidden: UI_SMOKE,
    title: 'Subtitle Translation Overlay',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      offscreen: UI_SMOKE,
      nodeIntegration: false
    }
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'main', 'index.html'));

  let sizeSaveTimer;
  mainWindow.on('resize', () => {
    clearTimeout(sizeSaveTimer);
    sizeSaveTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const [windowWidth, windowHeight] = mainWindow.getSize();
      uiSettingsStore.update(settings => ({ ...settings, windowWidth, windowHeight })).catch(error => console.error('Window size could not be saved', error.message));
    }, 250);
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    closeDialogue();
    regionCapture?.close();
    clearTimeout(sizeSaveTimer);
    subtitleDetectionRequestId += 1;
    gameRequestId += 1;
    clearTimeout(subtitleDetectionRetryTimer);
    translationService.abortScope('screen-ocr');
    translationService.abortScope('game');
    translationService.abortScope('manual');
    if (nearSourceWindow && !nearSourceWindow.isDestroyed()) nearSourceWindow.close();
    if (developerManualOcrZoneWindow && !developerManualOcrZoneWindow.isDestroyed()) developerManualOcrZoneWindow.close();
    if (developerAutomaticOcrZoneWindow && !developerAutomaticOcrZoneWindow.isDestroyed()) developerAutomaticOcrZoneWindow.close();
    if (developerSubtitleCandidateWindow && !developerSubtitleCandidateWindow.isDestroyed()) developerSubtitleCandidateWindow.close();
    nearSourceWindow = null;
    globalShortcut.unregisterAll();
    screenOcrWorker.dispose().catch(() => {});
    gameOcrWorker.dispose().catch(() => {});
    app.quit();
  });

  globalShortcut.register('CommandOrControl+Shift+O', () => {
    restoreMainWindow();
  });

  globalShortcut.register('CommandOrControl+Shift+H', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('toggle-controls');
    }
  });

  globalShortcut.register('CommandOrControl+Shift+S', () => {
    closeDialogue();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('stop-ocr');
      restoreMainWindow();
    }
  });

  const uiSettings = loadUiSettings();
  const savedOcrArea = uiSettings.autoSubtitles === true ? null : uiSettings.ocrArea;
  if (savedOcrArea && [savedOcrArea.x, savedOcrArea.y, savedOcrArea.width, savedOcrArea.height].every(Number.isFinite)
    && savedOcrArea.width > 0 && savedOcrArea.height > 0) {
    const display = screen.getPrimaryDisplay();
    const scale = display.scaleFactor || 1;
    manualOcrArea = {
      x: savedOcrArea.x * scale,
      y: savedOcrArea.y * scale,
      width: savedOcrArea.width * scale,
      height: savedOcrArea.height * scale
    };
    manualOcrAnchorBoundsDip = {
      x: display.bounds.x + savedOcrArea.x,
      y: display.bounds.y + savedOcrArea.y,
      width: savedOcrArea.width,
      height: savedOcrArea.height
    };
    syncActiveOcrArea();
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow?.webContents.send('ocr-area-changed', ocrArea);
    });
  }
  updateNearSourceSettings(uiSettings);
  updateDeveloperOcrZone(uiSettings);
  updateDeveloperSubtitleCandidateZone(uiSettings);
  registerGameHotkey(uiSettings.hotkey || 'CommandOrControl+Shift+T');
  dialogueShortcut = globalShortcut.register('CommandOrControl+Shift+D', () => {
    if (dialogueWatcher) closeDialogue();
    else if (!gameOcrBusy && !captureWindow) mainWindow?.webContents.send('capture-requested', 'dialogue');
  });
}

function restoreMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setIgnoreMouseEvents(false);
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.focus();
  mainWindow.webContents.send('window-restored');
}

let translationLanguageRevision = 0;
function invalidateTranslationLanguage() {
  closeDialogue();
  translationLanguageRevision++;
  for (const scope of ['screen-ocr','game','manual','language-change']) translationService.abortScope(scope);
}
async function translateToSelectedLanguage(text, scope = null, history) {
  const revision = translationLanguageRevision;
  const {targetLanguage:language, subtitleTranslation:mode} = loadUiSettings();
  if (language === 'ru' && !showRussian) return '';
  const source = String(text || '');
  const result = language === 'ru' && source.trim()
    ? await translationService.translate(source, 'en', 'ru', {scope,mode,context:history ?? sceneContext.next(source,scope || 'subs')})
    : language === 'en' ? source : await translateText(text, 'en', language === 'zh' ? 'zh-CN' : language, scope);
  if (revision !== translationLanguageRevision) throw new Error('Translation language changed');
  return result;
}
async function translateText(text, sourceLanguage, targetLanguage, scope = null) {
  if (sourceLanguage===targetLanguage) return String(text || '');
  if (sourceLanguage === 'en' && targetLanguage === 'ru' && loadUiSettings().subtitleTranslation === 'local') {
    return translationService.translate(text,sourceLanguage,targetLanguage,{scope,mode:'local',context:[]});
  }
  return translationService.translate(text, sourceLanguage, targetLanguage, scope ? { scope } : {});
}

async function getEnglishPhonetic(word) {
  const normalizedWord = String(word || '').toLowerCase().replace(/[^a-z'-]/g, '').trim();
  if (!normalizedWord) return '';

  let data;
  try { data = await requestJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(normalizedWord)}`, { fetch }); } catch (_) { return ''; }
  const phonetics = data?.[0]?.phonetics || [];
  return phonetics.find((item) => item.text)?.text || data?.[0]?.phonetic || '';
}

if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    restoreMainWindow();
  });

app.whenReady().then(() => {
    if (process.platform === 'win32' && !UI_SMOKE) {
      const os = require('node:os');
      try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); }
      catch (error) { if (process.env.OCR_DEBUG === '1') console.debug('[OCR] priority unchanged', error.message); }
    }
    createWindow();
    const invalidateAutomaticArea = () => {
      closeDialogue();
      dialogueArea = null;
      const hadAutomatic = Boolean(automaticOcrArea) || (continuousOcr && subtitleAreaTracker.state === STATES.LOST);
      subtitleDetectionRequestId += 1;
      automaticAreaRevision += 1;
      clearTimeout(subtitleDetectionRetryTimer);
      subtitleDetectionRetryTimer = null;
      if (hadAutomatic) subtitleAreaTracker.dispatch('screenChanged');
      automaticOcrArea = null;
      automaticOcrAnchorBoundsDip = null;
      automaticCaptureSize = null;
      automaticDisplayId = null;
      automaticAreaAdapterState = {};
      lastAutomaticBoundsDip = null;
      pendingDistantCandidate = null;
      detectedSubtitleBoundsDip = null;
      detectedSubtitleDisplayId = null;
      detectedSubtitleLocalArea = null;
      detectedSubtitleCaptureSize = null;
      const display = screen.getPrimaryDisplay();
      const saved = hadAutomatic || loadUiSettings().autoSubtitles === true ? null : loadUiSettings().ocrArea;
      if (saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isFinite) && saved.width > 0 && saved.height > 0) {
        const area = calculateCropBounds({ imageSize: display.size, displaySize: display.size, ocrArea: saved });
        const scale = display.scaleFactor || 1;
        manualOcrArea = { x: area.x * scale, y: area.y * scale, width: area.width * scale, height: area.height * scale };
        manualOcrAnchorBoundsDip = { ...area, x: display.bounds.x + area.x, y: display.bounds.y + area.y };
      }
      syncActiveOcrArea();
      frameChangeDetector.reset();
      hideNearSourceOverlay();
      updateDeveloperOcrZone();
      updateDeveloperSubtitleCandidateZone();
      mainWindow?.webContents.send('ocr-area-changed', ocrArea, false, hadAutomatic ? 'automatic' : 'manual');
      if (hadAutomatic) { sendTrackingStatus('Auto area lost: display changed'); scheduleTrackedSearch(); }
    };
    screen.on('display-metrics-changed', invalidateAutomaticArea);
    screen.on('display-added', invalidateAutomaticArea);
    screen.on('display-removed', invalidateAutomaticArea);
    if (UI_SMOKE) {
      console.log('UI smoke test: app ready.');
      require('../../test/integration/ui-smoke-checks').runUiSmokeTest({
        app, mainWindow, createToolWindow, createSelectionWindow, createCaptureWindow,
        createNearSourceWindow,
        getSelectionWindow: () => selectionWindow, getCaptureWindow: () => captureWindow
      });
      return;
    }
    screenOcrWorker.initialize().catch((error) => {
      if (process.env.OCR_DEBUG === '1') console.debug('[OCR] worker warm-up failed:', error.message);
    });
  });
}

app.on('window-all-closed', () => {
  globalShortcut.unregisterAll();
  screenOcrWorker.dispose().catch(() => {});
  gameOcrWorker.dispose().catch(() => {});
  app.quit();
});

handleIpc('open-srt', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose English .srt subtitles',
    properties: ['openFile'],
    filters: [{ name: 'SubRip subtitles', extensions: ['srt'] }]
  });

  if (result.canceled || result.filePaths.length === 0) return null;

  const filePath = result.filePaths[0];
  const content = await fs.readFile(filePath, 'utf8');
  return { fileName: path.basename(filePath), content };
});

handleIpc('restore-window', () => {
  restoreMainWindow();
  return true;
});

handleIpc('move-window', (_event, dx, dy) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (![dx, dy].every(Number.isFinite)) return false;
  const [x, y] = mainWindow.getPosition();
  mainWindow.setPosition(Math.round(x + dx), Math.round(y + dy));
  return true;
});

handleIpc('resize-window', (_event, dw, dh) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (![dw, dh].every(Number.isFinite)) return false;
  const [width, height] = mainWindow.getSize();
  mainWindow.setSize(
    Math.min(1500, Math.max(620, Math.round(width + dw))),
    Math.min(760, Math.max(260, Math.round(height + dh)))
  );
  return true;
});

handleIpc('set-window-size', (_event, width, height) => {
  if (!mainWindow || mainWindow.isDestroyed() || ![width, height].every(Number.isFinite)) return false;
  mainWindow.setSize(
    Math.min(1500, Math.max(620, Math.round(width))),
    Math.min(760, Math.max(260, Math.round(height)))
  );
  return true;
});

handleIpc('open-settings-window', () => {
  createToolWindow('renderer/settings/settings.html', 'Subtitle Overlay Settings', 600, 620);
});

handleIpc('open-dictionary-window', () => {
  createToolWindow('renderer/dictionary/dictionary.html', 'Subtitle Dictionary', 680, 560);
});

handleIpc('close-current-window', (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (window && window !== mainWindow) window.close();
  return true;
});

handleIpc('set-ui-setting', async (_event, key, value) => {
  if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key)) return false;
  if (['locale','targetLanguage'].includes(key) && !['en','ru','zh','hi','es'].includes(value)) return false;
  let previousTarget;
  const normalized = await uiSettingsStore.update(settings => { previousTarget=settings.targetLanguage; return { ...settings, [key]: value, ...(key === 'locale' ? {targetLanguage:value} : {}) }; });
  if (previousTarget !== normalized.targetLanguage) invalidateTranslationLanguage();
  if (key === 'subtitleTranslation') {
    translationLanguageRevision++;
    for (const scope of [...translationService.controllers.keys()]) translationService.abortScope(scope);
  }
  updateNearSourceSettings(normalized);
  if (key === 'developerMode' || key === 'theme') {
    updateDeveloperOcrZone(normalized);
    updateDeveloperSubtitleCandidateZone(normalized);
  }
  if (!['overlay', 'both'].includes(normalized.displayMode)) hideNearSourceOverlay();
  if (key === 'locale') {
    for (const win of [mainWindow,settingsWindow,dictionaryWindow]) win?.webContents.send('apply-ui-settings', normalized);
    return true;
  }
  const appliedValue = normalized[key];
  mainWindow?.webContents.send('apply-ui-setting', { key, value: appliedValue });
  settingsWindow?.webContents.send('apply-ui-setting', { key, value: appliedValue });
  dictionaryWindow?.webContents.send('apply-ui-setting', { key, value: appliedValue });
  return true;
});

handleIpc('app-version', () => app.getVersion());
handleIpc('reader-model', async (event,action) => {
  if (!settingsWindow || event.sender !== settingsWindow.webContents) throw Error('Settings only');
  if (action === 'status' || UI_SMOKE) return modelDownload.status();
  if (action === 'pause') { modelDownload.pause(); return; }
  if (!['download','remove'].includes(action) || modelDownload.controller) return modelDownload.status();
  if (action === 'remove') {
    const i18n = require('../shared/ui/i18n');
    i18n.setLocale(loadUiSettings().locale);
    const result = await dialog.showMessageBox(settingsWindow,{
      type:'question', message:i18n.t('model.confirm'), buttons:[i18n.t('cancel'),i18n.t('delete')],
      defaultId:0, cancelId:0, noLink:true
    });
    if (result.response !== 1 || event.sender !== settingsWindow?.webContents) return modelDownload.status();
  }
  const result = await modelDownload.run(action);
  if (!result.error && result.state === (action === 'download' ? 'ready' : 'missing')) {
    translationService.cache.clear();
    mainWindow?.webContents.send('model-changed');
  }
  return result;
});
handleIpc('get-ui-settings', () => loadUiSettings());

handleIpc('reload-ui-settings', () => {
  const settings = loadUiSettings();
  developerMode = settings.developerMode === true;
  mainWindow?.webContents.send('apply-ui-settings', settings);
  settingsWindow?.webContents.send('apply-ui-settings', settings);
  dictionaryWindow?.webContents.send('apply-ui-settings', settings);
  return settings;
});

function avoidOverlap(area, display, move) {
  if (!mainWindow?.isVisible() || mainWindow.isMinimized()) return '';
  const box = mainWindow.getBounds(), work = display.workArea;
  const x = area.x + display.bounds.x, y = area.y + display.bounds.y;
  if (box.x >= x + area.width || box.y >= y + area.height ||
      box.x + box.width <= x || box.y + box.height <= y) return '';
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  const ax = clamp(box.x, work.x, work.x + work.width - box.width);
  const ay = clamp(box.y, work.y, work.y + work.height - box.height);
  const free = [[ax, y - box.height - 12], [ax, y + area.height + 12],
    [x - box.width - 12, ay], [x + area.width + 12, ay]].find(([left, top]) =>
    left >= work.x && top >= work.y && left + box.width <= work.x + work.width && top + box.height <= work.y + work.height);
  if (!free) return 'covered';
  if (!move) return 'move';
  mainWindow.setPosition(...free);
  return '';
}

let previewBusy = false;
handleIpc('preview-area', async (event, area, move) => {
  const picker = BrowserWindow.fromWebContents(event.sender);
  if (UI_SMOKE || !picker || (picker !== selectionWindow && picker !== captureWindow) ||
      !area || ![area.x, area.y, area.width, area.height].every(Number.isInteger) ||
      area.width < 20 || area.height < 20) return null;
  const display = screen.getPrimaryDisplay();
  const overlap = avoidOverlap(area, display, move === true);
  if (previewBusy || area.width * area.height * display.scaleFactor ** 2 > 3500000) return { overlap };
  previewBusy = true;
  try {
    const crop = await captureGameArea(area, display);
    if (picker.isDestroyed()) return null;
    const frame = prepareSubtitleFrame({ ...crop.getSize(), data: crop.toBitmap() });
    if (frame.empty) return { text: '', overlap };
    const { data } = await screenOcrWorker.recognize(frame.image, { requestId: 'area-preview' });
    const text = cleanOcrText(data.text);
    return { text: evaluateOcrResult({ text, confidence: data.confidence }).accepted ? text : '', overlap };
  } finally { previewBusy = false; }
});

handleIpc('select-ocr-area', (event, start) => {
  if (!selectionWindow) createSelectionWindow(start === true && event.sender === mainWindow?.webContents);
});

handleIpc('complete-ocr-area', (_event, area) => applyManualArea(area));

handleIpc('subtitle-profile', async (event, action, name) => {
  if (event.sender !== settingsWindow?.webContents || typeof name !== 'string' || !name.trim() || name.length > 60) return false;
  const { size, scaleFactor } = screen.getPrimaryDisplay();
  if (action === 'apply') {
    const profile = loadUiSettings().subtitleProfiles?.find(item => item.name === name);
    if (!profile || selectionWindow || size.width !== profile.width || size.height !== profile.height || scaleFactor !== profile.scale) return false;
    const { displayMode, nearSourcePlacement, nearSourceFontSize } = profile;
    return Boolean(await applyManualArea(profile.area, { displayMode, nearSourcePlacement, nearSourceFontSize }));
  }
  if (!['save','delete'].includes(action)) return false;
  let changed = false;
  const settings = await uiSettingsStore.update(current => {
    const profiles = (current.subtitleProfiles || []).filter(item => item.name !== name);
    if (action === 'save') {
      if (!manualOcrArea || !current.ocrArea || current.autoSubtitles || profiles.length >= 50) return current;
      const { displayMode, nearSourcePlacement, nearSourceFontSize } = current;
      profiles.push({ name, area:current.ocrArea, width:size.width, height:size.height, scale:scaleFactor,
        displayMode, nearSourcePlacement, nearSourceFontSize });
    }
    changed = true;
    return { ...current, subtitleProfiles:profiles };
  });
  settingsWindow?.webContents.send('apply-ui-settings', settings);
  return changed;
});

async function applyManualArea(area, profileSettings = null) {
  if (!area || ![area.x, area.y, area.width, area.height].every(Number.isFinite) || area.width <= 0 || area.height <= 0) return null;
  const display = screen.getPrimaryDisplay();
  const scale = display.scaleFactor || 1;
  if (area.x >= display.size.width || area.y >= display.size.height || area.x + area.width <= 0 || area.y + area.height <= 0) return null;
  area = calculateCropBounds({ imageSize: display.size, displaySize: display.size, ocrArea: area });
  const settings = await uiSettingsStore.update(settings => ({ ...settings, ...profileSettings, autoSubtitles:false, ocrArea: { x: area.x, y: area.y, width: area.width, height: area.height } }));
  sceneContext.reset();
  manualOcrArea = {
    x: area.x * scale,
    y: area.y * scale,
    width: area.width * scale,
    height: area.height * scale
  };
  manualOcrAnchorBoundsDip = {
    x: display.bounds.x + area.x,
    y: display.bounds.y + area.y,
    width: area.width,
    height: area.height
  };
  stopAutomaticTracking(false);
  automaticAreaRevision += 1;
  frameChangeDetector.reset();


  const start = selectionWindow?.startOnConfirm === true;
  selectionWindow?.close();
  mainWindow?.webContents.send('ocr-area-changed', ocrArea, start);
  settingsWindow?.webContents.send('ocr-area-changed', ocrArea);
  updateDeveloperOcrZone(settings);
  if (profileSettings) {
    updateNearSourceSettings(settings);
    if (settings.displayMode === 'panel') hideNearSourceOverlay();
    for (const win of [mainWindow, settingsWindow]) win?.webContents.send('apply-ui-settings', settings);
  }
  return ocrArea;
}

handleIpc('cancel-ocr-area', () => {
  selectionWindow?.close();
});

handleIpc('translate', async (_event, text, scope, history) => {
  const previous = scope === 'reading-history'
    ? (Array.isArray(history) ? history.slice(-10).filter(line=>typeof line === 'string').map(line=>line.slice(-1600)) : [])
    : undefined;
  return translateToSelectedLanguage(text, scope || null, previous);
});

handleIpc('explain-term', (_event, input) => UI_SMOKE && !process.env.READER_SMOKE ? null : reader.explain(input || {}));
handleIpc('open-cambridge', (_event, term) => {
  if (typeof term !== 'string' || !/^[a-z][a-z' -]{0,79}$/i.test(term)) return false;
  return shell.openExternal('https://dictionary.cambridge.org/dictionary/english-russian/' +
    encodeURIComponent(term.trim().toLowerCase().replace(/ +/g,'-')));
});
handleIpc('speak-english', (_event, input) => voice.speak(input));

handleIpc('adapt-english', async (_event, text, level, hints) => {
  if (UI_SMOKE && !process.env.READER_SMOKE) return '';
  if (!reader.available()) return { unavailable: true };
  const value = await reader.adapt(text, level, loadUiSettings().personalizeEnglish ? hints : []);
  return reader.failed ? { unavailable: true, failed: true } : value;
});
handleIpc('dialogue-reading', (_event, source, variant, russian) => {
  if (showRussian && russian === false) {
    sceneContext.reset();
    for (const scope of ['screen-ocr', 'game', 'manual', 'reading-current', 'language-change', 'reading-history','lesson-sense','lesson-word']) translationService.abortScope(scope);
  }
  showRussian = russian !== false;
  if (dialogueFrame && source === formatDialogue(dialogueFrame.rows, 'text') && typeof variant === 'string') {
    drawDialogueReading(variant);
  }
});

handleIpc('translate-current', async (_event, source) => {
  if (UI_SMOKE || !showRussian || typeof source !== 'string' || !source.trim()) return '';
  const frame = dialogueFrame;
  const translate = text => translateToSelectedLanguage(text, 'reading-current');
  if (!frame || formatDialogue(frame.rows, 'text') !== source) return translate(source);
  const rows = await translateDialogue(frame.rows, translate);
  if (!showRussian || frame !== dialogueFrame) return '';
  frame.rows = rows;
  drawDialogueReading(frame.variant);
  return formatDialogue(rows, 'translation');
});

handleIpc('translate-text', async (_event, text, sourceLanguage, targetLanguage, scope) => {
  if (!showRussian && scope === 'lesson-sense') return '';
  return translateText(text, sourceLanguage, targetLanguage, scope || null);
});

handleIpc('get-phonetic', async (_event, word) => {
  return getEnglishPhonetic(word);
});

handleIpc('study-cards', async () => progress.list(await readDictionary(), true));
handleIpc('study-grade', async (_event, entry, correct) => {
  const result = await progress.grade(entry, correct);
  mainWindow?.webContents.send('dictionary-changed');
  dictionaryWindow?.webContents.send('dictionary-changed');
  return result;
});
handleIpc('dictionary-get', async () => {
  return progress.list(await readDictionary());
});

handleIpc('dictionary-add', async (_event, entry) => {
  if (!entry || typeof entry.english !== 'string' || !entry.english.trim() ||
      (entry.russian != null && typeof entry.russian !== 'string')) throw new Error('Invalid dictionary entry');
  const english = entry.english.trim();
  const russian = (entry.russian || '').trim();
  if (entry.senseId != null && (typeof entry.senseId !== 'string' || !/^[a-z .-]{1,60}$/.test(entry.senseId))) throw Error('Invalid sense');
  const targetLanguage = ['en','ru','zh','hi','es'].includes(entry.targetLanguage) ? entry.targetLanguage : 'ru';
  let result;
  await dictionaryStore.update(entries => {
    const duplicate = entries.some(item => {
      if ((item.targetLanguage || 'ru') !== targetLanguage) return false;
      if (entry.senseId || item.senseId) return item.senseId === entry.senseId;
      return (item.english || item.sourceText || '').trim().toLowerCase() === english.toLowerCase();
    });
    if (duplicate) { result = { added: false, duplicate: true }; return entries; }
    const nextEntry = { ...entry, english, russian, targetLanguage, id: require('node:crypto').randomUUID(), addedAt: Date.now() };
    result = { added: true, entry: nextEntry };
    return [...entries, nextEntry];
  });
  if (result.added) dictionaryWindow?.webContents.send('dictionary-changed');
  if (result.added) mainWindow?.webContents.send('dictionary-changed');
  return result;
});

handleIpc('dictionary-delete', async (_event, id) => {
  if (typeof id !== 'string' || !id) throw new Error('Invalid dictionary id');
  let removed;
  await dictionaryStore.update(entries => {
    removed = entries.find(entry => entry.id === id);
    return entries.filter(entry => entry.id !== id);
  });
  if (removed) await progress.remove(removed);
  if (removed) mainWindow?.webContents.send('dictionary-changed');
  dictionaryWindow?.webContents.send('dictionary-changed');
  return { success: true };
});

handleIpc('get-context-sentences', async (_event, word, targetLanguage) => {
  const contextLanguage = ['en','ru','zh','hi','es'].includes(targetLanguage) ? targetLanguage : loadUiSettings().targetLanguage;
  const normalizedWord = String(word || '').toLowerCase().replace(/[^a-z'-]/g, '').trim();
  if (!normalizedWord) return [];

  const settings = loadUiSettings();
  const maxCount = settings.contextCount || 5;
  const sentences = [];

  try {
    const data = await requestJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(normalizedWord)}`, { fetch });
    const addedExamples = new Set();

    if (data) {
      if (data && Array.isArray(data)) {
        for (const entry of data) {
          if (entry.meanings && Array.isArray(entry.meanings)) {
            for (const meaning of entry.meanings) {
              if (meaning.definitions && Array.isArray(meaning.definitions)) {
                for (const definition of meaning.definitions) {
                  if (definition.example && sentences.length < maxCount) {
                    const example = definition.example.trim();
                    if (example.length > 10 && !addedExamples.has(example)) {
                      const translated = await translateText(example, 'en', contextLanguage==='zh'?'zh-CN':contextLanguage);
                      sentences.push({ english: example, russian: translated });
                      addedExamples.add(example);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  } catch (error) {
    console.error('Error fetching context sentences:', error);
  }

  if (sentences.length > 0) return sentences;

  const templates = [
    `I learned a new ${normalizedWord} today.`,
    `Can you explain what "${normalizedWord}" means?`,
    `The ${normalizedWord} is very interesting.`,
    `She used the ${normalizedWord} correctly.`,
    `I need to understand the ${normalizedWord} better.`
  ].slice(0, maxCount);

  const fallbackSentences = [];
  for (const template of templates) {
    const translated = await translateText(template, 'en', contextLanguage==='zh'?'zh-CN':contextLanguage);
    fallbackSentences.push({ english: template, russian: translated });
  }

  return fallbackSentences;
});

handleIpc('export-dictionary', async (_event, entries, format) => {
  const result = await dialog.showSaveDialog(dictionaryWindow || mainWindow, {
    title: 'Export Dictionary',
    defaultPath: `dictionary.${format}`,
    filters: [
      format === 'csv' ? { name: 'CSV', extensions: ['csv'] } : { name: 'JSON', extensions: ['json'] }
    ]
  });

  if (result.canceled) return false;

  const filePath = result.filePath;

  if (format === 'csv') {
    const header = 'Word,Translation,Transcription,Date,TargetLanguage\n';
    const rows = entries.map(e =>
      `"${(e.english || e.sourceText || '').replace(/"/g, '""')}","${(e.russian || '').replace(/"/g, '""')}","${(e.transcription || '').replace(/"/g, '""')}","${e.addedAt ? new Date(e.addedAt).toISOString().slice(0, 10) : ''}","${['en','ru','zh','hi','es'].includes(e.targetLanguage) ? e.targetLanguage : 'ru'}"`
    ).join('\n');
    await fs.writeFile(filePath, '\uFEFF' + header + rows, 'utf8');
  } else {
    await fs.writeFile(filePath, JSON.stringify(entries.map(e => ({
      word: e.english || e.sourceText,
      translation: e.russian,
      targetLanguage: e.targetLanguage || 'ru',
      transcription: e.transcription,
      date: e.addedAt ? new Date(e.addedAt).toISOString().slice(0, 10) : ''
    })), null, 2), 'utf8');
  }

  return true;
});

let continuousOcr = false;
handleIpc('set-continuous-ocr', (event, running, search) => {
  if (running === true && search === true && event.sender === mainWindow?.webContents) {
    const remember = Boolean(manualOcrArea);
    manualOcrArea = manualOcrAnchorBoundsDip = null;
    stopAutomaticTracking(false);
    continuousOcr = true;
    sceneContext.reset();
    pendingFrames.clear();
    lastRecognition = null;
    subtitleAreaTracker.dispatch('screenChanged');
    scheduleTrackedSearch(0);
    if (remember) return uiSettingsStore.update(settings=>({...settings,autoSubtitles:true})).then(()=>true);
    return true;
  }
  if (continuousOcr === running) return;
  continuousOcr = running === true;
  frameChangeDetector.reset();
  if (continuousOcr) {
    scheduleTrackedSearch();
  } else {
    clearTimeout(subtitleDetectionRetryTimer);
    subtitleDetectionRetryTimer = null;
    if (subtitleAreaTracker.state === STATES.LOST) subtitleDetectionRequestId++;
    sceneContext.reset();
    pendingFrames.clear();
    automaticAreaRevision++;
    lastRecognition = null;
  }
});

handleIpc('capture-screen-subtitle-frame', async (_event, captureMode) => {
  if (selectionWindow) return null;
  const active = getActiveOcrArea();
  if (!active) return null;
  const capturedAt = performance.now();
  const revision = automaticAreaRevision;
  const capturedArea = active.area;
  subtitleTrackingMetrics.captureCount += 1;
  const display = automaticDisplayId ? screen.getAllDisplays().find((entry) => entry.id === automaticDisplayId) : screen.getDisplayMatching(activeOcrAnchorBoundsDip() || screen.getPrimaryDisplay().bounds);
  if (!display) return null;
  const size = physicalSize(display);
  // Allow the adapter's extra 7/8 pixels around a newly discovered line.
  const region = automaticOcrArea
    ? (automaticCaptureSize?.width === size.width && automaticCaptureSize.height === size.height ? automaticGuardBounds(size, 8) : null)
    : calculateCropBounds({ imageSize: size, displaySize: size, ocrArea: capturedArea });
  const source = await captureScreen(display, region);
  if (!source || selectionWindow || revision !== automaticAreaRevision || capturedArea !== activeOcrArea()) return null;
  const captureMs = performance.now() - capturedAt;
  const imageSize = source.size;
  const cropStartedAt = performance.now();
  if (automaticOcrArea) adaptAutomaticArea(source, display, imageSize, capturedAt);
  const currentActive = getActiveOcrArea();
  if (!currentActive) return null;
  const cropBounds = automaticOcrArea ? clampCaptureArea(currentActive.area, imageSize) : calculateCropBounds({ imageSize, displaySize: size, ocrArea: currentActive.area });
  const crop = source.crop(cropBounds);
  if (!crop) return null;
  const data = crop.toBitmap();
  const cropMs = performance.now() - cropStartedAt;
  const fingerprintStartedAt = performance.now();
  const change = frameChangeDetector.inspect(data, crop.getSize(), capturedAt);
  const frameFingerprintMs = performance.now() - fingerprintStartedAt;
  if (!change.changed && captureMode !== 'manual') {
    sendTrackingStatus('Capture: frame unchanged');
    if (process.env.OCR_DEBUG === '1') console.debug('[OCR] frame skipped', { reason: 'unchanged' });
    return null;
  }
  const frameId = ++screenFrameId;
  rememberFrame(frameId, crop, data, captureMode, display);
  const frame = {
    id: frameId,
    areaRevision: automaticAreaRevision,
    capturedAt,
    imageChanged: change.imageChanged,
    forced: change.forced || captureMode === 'manual'
  };
  sendTrackingStatus(change.imageChanged ? 'Capture: frame changed' : 'OCR: forced check');
  if (process.env.OCR_DEBUG === '1') {
    console.debug('[OCR] frame changed', { id: frame.id, backend: source.backend, imageBytes: data.length });
  }
  ocrMetrics.record({ frameId: frame.id, backend: source.backend, captureMs, cropMs, frameFingerprintMs });
  return frame;
});

handleIpc('recognize-screen-subtitle-frame', async (_event, frame) => {
  if (!Number.isFinite(frame?.id) || !Number.isFinite(frame?.generation)) throw new Error('Invalid OCR frame');
  const pending = pendingFrames.get(frame.id);
  pendingFrames.delete(frame.id);
  const revision = automaticAreaRevision;
  if (!pending || pending.revision !== revision || frame.areaRevision !== revision) return { text: '', stale: true };

  // Only process a crop when it actually wins the renderer's latest-frame queue.
  const prepareStartedAt = performance.now();
  const manual = pending.captureMode === 'manual';
  const previous = !manual && lastRecognition?.revision === revision ? lastRecognition : null;
  const { width, height } = pending.crop.getSize();
  const identical = previous?.width === width && previous.height === height && previous.data.equals(pending.data);
  const prepared = identical ? previous.prepared : prepareSubtitleFrame({ width, height, data: pending.data });
  const { image } = prepared;
  // A changing background can still yield exactly the same glyphs. Replay the
  // result through stabilization so empty-frame confirmation and retries work.
  const reused = Boolean(previous && (identical || previous.prepared.image.equals(image)));
  const skipWorker = reused || (!manual && prepared.empty);
  const startedAt = performance.now();
  const prepareMs = startedAt - prepareStartedAt;
  const request = { requestId: frame.id, generation: frame.generation, progress: !skipWorker && (manual || developerMode) };
  if (!skipWorker) {
    subtitleTrackingMetrics.ocrRequestCount += 1;
    subtitleTrackingMetrics.recentOcrRequests.push(startedAt);
  }
  subtitleTrackingMetrics.recentOcrRequests = subtitleTrackingMetrics.recentOcrRequests.filter((time) => startedAt - time < 60000);
  if (request.progress) mainWindow?.webContents.send('ocr-progress', { type: 'started', ...request });
  sendDeveloperStatus(skipWorker ? 'OCR: identical or blank mask' : 'OCR: frame queued', request);
  if (process.env.OCR_DEBUG === '1') console.debug('[OCR] started', request);
  try {
    let text = reused ? previous.text : '';
    let confidence = reused ? previous.confidence : null;
    if (!skipWorker) {
      const result = await screenOcrWorker.recognize(image, request);
      text = cleanOcrText(result.data.text);
      confidence = Number.isFinite(result.data.confidence) ? result.data.confidence : null;
    }
    if (revision !== automaticAreaRevision) return { text: '', stale: true };
    lastRecognition = { revision, width, height, data: pending.data, prepared, text, confidence };
    const ocrMs = performance.now() - startedAt;
    ocrDiagnosticSamples.recordCompletedCycle({
      frameId: frame.id,
      sourceImage: () => pending.crop.toPNG(),
      ocrInputImage: image,
      captureMode: pending.tracking.areaSource,
      ocrArea: pending.ocrArea,
      screen: pending.screen,
      tracking: pending.tracking,
      ocr: { text, confidence, durationMs: ocrMs }
    });
    if (automaticOcrArea) {
      const event = evaluateOcrResult({ text, confidence }).accepted ? 'textDetected' : 'emptyFrame';
      subtitleTrackingMetrics.automaticEmptyFrames = event === 'emptyFrame' ? subtitleTrackingMetrics.automaticEmptyFrames + 1 : 0;
      if (subtitleTrackingMetrics.automaticEmptyFrames >= 2) automaticAreaAdapterState = {};
      const tracking = subtitleAreaTracker.dispatch(event);
      if (tracking.action === 'markLost') {
        sendTrackingStatus('Auto area lost');
        scheduleTrackedSearch();
      } else if (tracking.state === STATES.POSSIBLE_LOST) {
        sendTrackingStatus('Auto area possible-lost');
      }
    }
    if (process.env.OCR_DEBUG === '1') console.debug('[OCR] completed', { ...request, textLength: text.length, confidence });
    sendTrackingStatus('OCR: accepted');
    return { text, confidence, metrics: { prepareMs, skipWorker, workerInitMs: screenOcrWorker.workerInitMs, ocrMs } };
  } catch (error) {
    sendDeveloperStatus(error?.code === 'OCR_TIMEOUT' ? 'OCR worker: timeout, restarting' : 'OCR: rejected', request);
    if (process.env.OCR_DEBUG === '1') console.debug(error?.code === 'OCR_TIMEOUT' ? '[OCR] timeout' : '[OCR] failed', { ...request, message: error.message });
    throw error;
  } finally {
    if (request.progress) mainWindow?.webContents.send('ocr-progress', { type: 'reset', ...request });
  }
});

handleIpc('record-ocr-diagnostic-update', (_event, update) => {
  if (!update || typeof update !== 'object' || !Number.isFinite(update.frameId)) return false;
  const decision = update.decision;
  const translation = update.translation;
  if (decision && (typeof decision !== 'object' || typeof decision.accepted !== 'boolean' || typeof decision.reason !== 'string' || typeof decision.normalizedText !== 'string')) return false;
  if (translation && (typeof translation !== 'object' || typeof translation.requested !== 'boolean' || typeof translation.completed !== 'boolean' || (translation.durationMs !== null && !Number.isFinite(translation.durationMs)))) return false;
  if (decision?.accepted && decision.reason === 'accepted') subtitleTrackingMetrics.acceptedSubtitleCount += 1;
  if (decision && ['same', 'similar'].includes(decision.reason)) subtitleTrackingMetrics.duplicateRejectedCount += 1;
  if (decision?.reason === 'empty') subtitleTrackingMetrics.emptyResultCount += 1;
  return ocrDiagnosticSamples.updateLastCycle(update.frameId, { decision, translation });
});

handleIpc('save-ocr-diagnostic-sample', async () => ocrDiagnosticSamples.saveLastSample());

handleIpc('save-detection-sample', async () => {
  if (!lastDetectionSample?.sourceImage) return { ok: false, error: 'NO_DETECTION_SAMPLE' };
  const sample = lastDetectionSample;
  const name = `detection-${new Date().toISOString().replace(/[:.]/g, '-')}-${require('node:crypto').randomUUID()}`;
  const folder = path.join(ocrDiagnosticSamples.diagnosticsPath(), name);
  try {
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'detection-source.png'), sample.sourceImage());
    if (sample.candidateImage) await fs.writeFile(path.join(folder, 'detection-candidate.png'), sample.candidateImage());
    await fs.writeFile(path.join(folder, 'detection-metadata.json'), JSON.stringify(sample.status, null, 2), 'utf8');
    return { ok: true };
  } catch (_) { return { ok: false, error: 'SAVE_FAILED' }; }
});

handleIpc('open-ocr-diagnostics-folder', async () => {
  try {
    await fs.mkdir(ocrDiagnosticSamples.diagnosticsPath(), { recursive: true });
    return (await shell.openPath(ocrDiagnosticSamples.diagnosticsPath())) === '';
  } catch (_) {
    return false;
  }
});

async function findSubtitleArea({ tracking = false } = {}) {
  if (!tracking && loadUiSettings().developerMode !== true) return { ok: false, error: 'DEVELOPER_MODE_DISABLED' };
  if (subtitleDetectionBusy) return { ok: false, error: 'DETECTION_BUSY' };
  subtitleDetectionBusy = true;
  const requestId = ++subtitleDetectionRequestId;
  const actionStartedAt = performance.now();
  try {
    const display = displayForSubtitleDetection();
    const scale = display.scaleFactor || 1;
    const captureStartedAt = performance.now();
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) }
    });
    if (requestId !== subtitleDetectionRequestId) return { ok: false, error: 'STALE_DETECTION' };
    const captureMs = performance.now() - captureStartedAt;
    const source = sources.find((entry) => entry.display_id === String(display.id)) ||
      (sources.length === 1 && !sources[0].display_id ? sources[0] : null);
    if (!source) {
      detectedSubtitleBoundsDip = null;
      detectedSubtitleDisplayId = null;
      detectedSubtitleLocalArea = null;
      detectedSubtitleCaptureSize = null;
      updateDeveloperSubtitleCandidateZone();
      if (tracking) subtitleAreaTracker.dispatch('candidateNotFound');
      sendTrackingStatus('Detection: not found');
      return { ok: true, found: false, metrics: { captureMs, detectorMs: null, totalMs: performance.now() - actionStartedAt } };
    }
    const imageSize = source.thumbnail.getSize();
    const screenshot = maskedScreenshot(source.thumbnail, display);
    const result = detectSubtitleArea(screenshot);
    subtitleTrackingMetrics.detector640Ms += result.metrics.primaryDurationMs || result.metrics.durationMs || 0;
    subtitleTrackingMetrics.fallbackDetectorMs += result.metrics.fallbackDurationMs || 0;
    if (result.metrics.fallbackUsed) subtitleTrackingMetrics.fallbackCount += 1;
    const totalMs = performance.now() - actionStartedAt;
    const detectorSize = { width: result.metrics.analyzedWidth, height: result.metrics.analyzedHeight };
    const seedCandidate = result.bestCandidate ? clampCaptureArea(result.bestCandidate, imageSize) : null;
    let candidateBeforeValidation = seedCandidate ? buildSubtitleEnvelope(screenshot, seedCandidate) : null;
    let validation = candidateBeforeValidation ? validateSubtitleCandidate(screenshot, candidateBeforeValidation) : { valid: false, reason: 'detector-not-found' };
    if (validation.status === 'incomplete') {
      candidateBeforeValidation = clampCaptureArea({ x: candidateBeforeValidation.x - 24, y: candidateBeforeValidation.y - 8, width: candidateBeforeValidation.width + 48, height: candidateBeforeValidation.height + 16 }, imageSize);
      validation = validateSubtitleCandidate(screenshot, candidateBeforeValidation);
    }
    const candidateDip = candidateBeforeValidation ? subtitleCandidateBoundsDip(candidateBeforeValidation, imageSize, display) : null;
    const roundTrip = candidateBeforeValidation ? validateAreaMapping(candidateBeforeValidation, imageSize, display.bounds) : { valid: false, roundTrip: null };
    let confirmedBySecondFrame = false;
    if (validation.valid && (validation.status === 'accepted-low-confidence' || (result.bestCandidate.score || 0) < 70)) {
      await new Promise((resolve) => setTimeout(resolve, 180));
      const secondSources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) } });
      if (requestId !== subtitleDetectionRequestId) return { ok:false,error:'STALE_DETECTION' };
      const secondSource = secondSources.find((entry) => entry.display_id === String(display.id)) ||
        (secondSources.length === 1 && !secondSources[0].display_id ? secondSources[0] : null);
      if (secondSource) {
        const secondSize = secondSource.thumbnail.getSize(); const secondImage = maskedScreenshot(secondSource.thumbnail, display);
        const secondResult = detectSubtitleArea(secondImage); const secondArea = secondResult.bestCandidate ? buildSubtitleEnvelope(secondImage, clampCaptureArea(secondResult.bestCandidate, secondSize)) : null;
        const secondValidation = secondArea ? validateSubtitleCandidate(secondImage, secondArea) : { valid: false, reason: 'second-frame-not-found' };
        confirmedBySecondFrame = Boolean(secondValidation.valid && secondArea && isSimilarArea(candidateBeforeValidation, secondArea, 0.45));
        if (!confirmedBySecondFrame) validation = { ...validation, valid: false, reason: 'second-frame-mismatch' };
      } else validation = { ...validation, valid: false, reason: 'second-frame-unavailable' };
    }
    if (requestId !== subtitleDetectionRequestId) return { ok: false, error: 'STALE_DETECTION' };
    if (tracking && result.found && validation.valid && roundTrip.valid) {
      // A clock or HUD can pass the visual detector. Check the candidate locally
      // before locking on to it or sending any text to the translation pipeline.
      const ok = await confirmAutomaticSubtitle(screenshot,candidateBeforeValidation);
      if (requestId !== subtitleDetectionRequestId || !continuousOcr || selectionWindow) return {ok:false,error:'STALE_DETECTION'};
      if (!ok) validation = {...validation,valid:false,reason:'no-english-subtitle'};
    }
    const detectorCandidate = result.bestCandidate && detectorSize.width ? { x: Math.round(result.bestCandidate.x * detectorSize.width / imageSize.width), y: Math.round(result.bestCandidate.y * detectorSize.height / imageSize.height), width: Math.round(result.bestCandidate.width * detectorSize.width / imageSize.width), height: Math.round(result.bestCandidate.height * detectorSize.height / imageSize.height) } : null;
    if (!tracking || developerMode) lastDetectionSample = {
      sourceImage: () => source.thumbnail.toPNG(), candidateImage: candidateBeforeValidation && validation.valid ? () => source.thumbnail.crop(candidateBeforeValidation).toPNG() : null,
      status: { displayId: display.id, displayDipBounds: display.bounds, scaleFactor: scale, captureImage: imageSize, detectorImage: detectorSize, detectorArea: detectorCandidate, captureArea: candidateBeforeValidation, displayDipArea: candidateDip, activeOcrCaptureArea: getActiveOcrArea()?.area || null, activeOcrDisplayDipArea: getActiveOcrArea()?.anchorBoundsDip || null, validation, coordinateRoundTrip: roundTrip, secondFrameConfirmed: confirmedBySecondFrame, accepted: Boolean(result.found && validation.valid && roundTrip.valid), detectorLevel: result.metrics.fallbackUsed ? 1024 : 640 }
    };
    if (!result.found || !validation.valid || !roundTrip.valid) {
      detectedSubtitleBoundsDip = null;
      detectedSubtitleDisplayId = null;
      detectedSubtitleLocalArea = null;
      detectedSubtitleCaptureSize = null;
      updateDeveloperSubtitleCandidateZone();
      if (tracking) subtitleAreaTracker.dispatch('candidateNotFound');
      sendTrackingStatus(`Detection: not found (${validation.reason || 'no-candidate'})`);
      return { ok: true, found: false, metrics: { captureMs, detectorMs: result.metrics.durationMs, totalMs, candidates: 0 } };
    }
    if (requestId !== subtitleDetectionRequestId) return { ok: false, error: 'STALE_DETECTION' };
    detectedSubtitleLocalArea = candidateBeforeValidation;
    detectedSubtitleCaptureSize = { ...imageSize };
    detectedSubtitleBoundsDip = candidateDip;
    detectedSubtitleDisplayId = display.id;
    updateDeveloperSubtitleCandidateZone();
    const candidate = candidateBeforeValidation;
    if (tracking) acceptTrackedCandidate(candidateBeforeValidation, imageSize, display);
    sendTrackingStatus(`Detection: found score ${candidate.score}, confidence ${candidate.confidence}, ${Math.round(candidate.width)}x${Math.round(candidate.height)}, ${Math.round(result.metrics.durationMs)} ms, ${result.candidates.length} candidates`);
    return { ok: true, found: true, metrics: { captureMs, detectorMs: result.metrics.durationMs, totalMs, candidates: result.candidates.length } };
  } catch (error) {
    if (requestId !== subtitleDetectionRequestId) return { ok: false, error: 'STALE_DETECTION' };
    detectedSubtitleBoundsDip = null;
    detectedSubtitleDisplayId = null;
    detectedSubtitleLocalArea = null;
    detectedSubtitleCaptureSize = null;
    updateDeveloperSubtitleCandidateZone();
    if (tracking) subtitleAreaTracker.dispatch('candidateNotFound');
    sendTrackingStatus('Detection: not found');
    return { ok: false, error: 'DETECTION_FAILED' };
  } finally {
    const duration = performance.now() - actionStartedAt;
    subtitleTrackingMetrics.globalSearches += 1;
    subtitleTrackingMetrics.recentGlobalSearches.push(performance.now());
    subtitleTrackingMetrics.recentGlobalSearches = subtitleTrackingMetrics.recentGlobalSearches.filter((time) => performance.now() - time < 60000);
    subtitleTrackingMetrics.totalSearchMs += duration;
    subtitleDetectionBusy = false;
    if (subtitleAreaTracker.state === STATES.LOST) scheduleTrackedSearch();
  }
}

async function confirmAutomaticSubtitle(image,area) {
  const center = (area.x + area.width/2) / image.width;
  if (center < 0.25 || center > 0.75 || area.y+area.height/2 < image.height*0.42 ||
      area.height > image.height*0.25 || area.width*area.height > 3500000) return false;
  const pixels = Buffer.alloc(area.width*area.height*4);
  for (let y=0;y<area.height;y++) {
    const start = ((area.y+y)*image.width+area.x)*4;
    image.data.copy(pixels,y*area.width*4,start,start+area.width*4);
  }
  const frame = prepareSubtitleFrame({...area,data:pixels});
  if (frame.empty) return false;
  const {data} = await screenOcrWorker.recognize(frame.image,{requestId:'auto-preview'});
  const text = cleanOcrText(data.text);
  return data.confidence >= 55 && !hasOcrNoise(text) && evaluateOcrResult({text,confidence:data.confidence}).accepted;
}

function acceptTrackedCandidate(candidate, captureSize, display) {
  // The next line is often wider than the first one. Keep the same narrow
  // vertical band, with room for a longer centred sentence.
  const center = (candidate.x + candidate.width/2)/captureSize.width;
  if (Math.abs(center-0.5) <= 0.16 && candidate.width < captureSize.width*0.66) {
    const left = Math.min(candidate.x,Math.floor(captureSize.width*0.17));
    const right = Math.max(candidate.x+candidate.width,Math.ceil(captureSize.width*0.83));
    candidate = {...candidate,x:left,width:right-left};
  }
  const candidateDip = captureAreaToDisplayDipArea(candidate, captureSize, display.bounds);
  const previous = automaticOcrAnchorBoundsDip || lastAutomaticBoundsDip;
  if (previous && !isSimilarArea(previous, candidateDip)) {
    if (!pendingDistantCandidate || !isSimilarArea(pendingDistantCandidate, candidateDip)) {
      pendingDistantCandidate = candidateDip;
      scheduleTrackedSearch();
      return false;
    }
  }
  pendingDistantCandidate = null;
  subtitleAreaTracker.dispatch('candidateFound');
  setAutomaticAreaFromCandidate(candidate, captureSize, display, { reacquired: Boolean(previous) });
  return true;
}

function scheduleTrackedSearch(delay = automaticOcrArea ? 2000 : 1000) {
  if (!continuousOcr || subtitleDetectionBusy || subtitleDetectionRetryTimer || subtitleAreaTracker.state !== STATES.LOST) return;
  subtitleDetectionRetryTimer = setTimeout(async () => {
    subtitleDetectionRetryTimer = null;
    if (!continuousOcr || subtitleAreaTracker.state !== STATES.LOST) return;
    if (selectionWindow || captureWindow || subtitleDetectionBusy) { scheduleTrackedSearch(); return; }
    await findSubtitleArea({ tracking: true });
  }, delay);
}

handleIpc('find-subtitle-area', () => findSubtitleArea());
handleIpc('use-detected-subtitle-area', () => {
  const display = detectedSubtitleDisplayId ? screen.getAllDisplays().find((entry) => entry.id === detectedSubtitleDisplayId) : null;
  if (!detectedSubtitleBoundsDip || !display) return { ok: false, error: 'NO_DETECTED_AREA' };
  subtitleAreaTracker.dispatch('candidateFound');
  if (!detectedSubtitleLocalArea || !detectedSubtitleCaptureSize) return { ok: false, error: 'NO_DETECTED_AREA' };
  setAutomaticAreaFromCandidate(detectedSubtitleLocalArea, detectedSubtitleCaptureSize, display);
  detectedSubtitleBoundsDip = null;
  detectedSubtitleDisplayId = null;
  detectedSubtitleLocalArea = null;
  detectedSubtitleCaptureSize = null;
  updateDeveloperSubtitleCandidateZone();
  sendTrackingStatus('Auto area locked');
  return { ok: true, area: ocrArea, tracking: trackingDetails() };
});
handleIpc('stop-auto-tracking', () => { stopAutomaticTracking(); return { ok: true, area: ocrArea, tracking: trackingDetails() }; });

handleIpc('ocr-debug-metrics', (_event, metrics) => {
  ocrMetrics.record(metrics);
});

handleIpc('start-capture-translate', (_event, mode) => {
  if (gameOcrBusy) return false;
  closeDialogue();
  gameModeEnabled = true;
  hideNearSourceOverlay();
  if (mode === 'dialogue' && dialogueArea) {
    void runCaptureTranslate(dialogueArea, true);
  } else if (!captureWindow || captureWindow.isDestroyed()) createCaptureWindow(mode === 'dialogue');
  return true;
});

handleIpc('complete-capture-translate', (_event, area) => {
  if (captureWindow) captureWindow.captureCommitted = true;
  captureWindow?.hide();
  captureWindow?.close();
  return runCaptureTranslate(area, area?.dialogue === true);
});

handleIpc('cancel-capture-translate', () => {
  captureWindow?.close();
});

const defaultGameSettings = {
  mode: 'hotkey',
  liveInterval: 5,
  cardWidth: 480,
  cardFontSize: 14,
  cardOpacity: 1
};

function gameSettingsPath() {
  return path.join(app.getPath('userData'), 'game-settings.json');
}

function loadGameSettings() {
  try {
    return gameSettingsStore.read();
  } catch (_) {
    return { ...defaultGameSettings };
  }
}

async function saveGameSettings(settings) {
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(gameSettingsPath(), JSON.stringify(settings, null, 2), 'utf8');
}

const defaultUiSettings = DEFAULT_UI_SETTINGS;

function uiSettingsPath() {
  return path.join(app.getPath('userData'), 'ui-settings.json');
}

function loadUiSettings() {
  try {
    const settings = JSON.parse(fsSync.readFileSync(uiSettingsPath(), 'utf8'));
    return normalizeUiSettings(settings);
  } catch (_) {
    return normalizeUiSettings(defaultUiSettings);
  }
}

const uiSettingsStore = new JsonFileStore({ filePath: uiSettingsPath, defaults: defaultUiSettings, normalize: normalizeUiSettings });
const gameSettingsStore = new JsonFileStore({ filePath: gameSettingsPath, defaults: defaultGameSettings,
  normalize: value => ({ ...defaultGameSettings, ...(value && typeof value === 'object' && !Array.isArray(value) ? value : {}) }) });

handleIpc('get-game-settings', () => loadGameSettings());

handleIpc('set-game-setting', async (_event, key, value) => {
  if (typeof key !== 'string' || !Object.hasOwn(defaultGameSettings, key)) return false;
  await gameSettingsStore.update(settings => ({ ...settings, [key]: value }));
  return true;
});

handleIpc('set-game-mode-enabled', (_event, enabled) => {
  closeDialogue();
  gameModeEnabled = Boolean(enabled);
  gameRequestId += 1;
  translationService.abortScope('game');
  if (gameModeEnabled) hideNearSourceOverlay();
  else captureWindow?.close();
  return true;
});

handleIpc('show-near-source-overlay', (_event, payload) => showNearSourceOverlay(payload));
handleIpc('hide-near-source-overlay', () => { hideNearSourceOverlay(); return true; });
handleIpc('clear-near-source-overlay', () => {
  nearSourceContent = null;
  hideNearSourceOverlay();
  return true;
});
handleIpc('update-near-source-settings', (_event, settings) => {
  if (!settings || typeof settings !== 'object') return false;
  updateNearSourceSettings(settings);
  return true;
});
handleIpc('near-source-overlay-measured', (_event, size) => placeNearSourceOverlay(size));

let currentGameHotkey = 'CommandOrControl+Shift+T';
function registerGameHotkey(accelerator) {
  if (typeof accelerator !== 'string' || !accelerator.trim()) return false;
  accelerator = accelerator.trim();
  if (['CommandOrControl+Shift+O', 'CommandOrControl+Shift+H', 'CommandOrControl+Shift+S'].includes(accelerator)) return false;
  if (accelerator === currentGameHotkey && gameHotkeyRegistered) return true;
  try {
    const registered = globalShortcut.register(accelerator, () => {
      if (!gameOcrBusy && (!captureWindow || captureWindow.isDestroyed())) mainWindow?.webContents.send('capture-requested');
    });
    if (!registered) return false;
    if (gameHotkeyRegistered) globalShortcut.unregister(currentGameHotkey);
    currentGameHotkey = accelerator;
    gameHotkeyRegistered = true;
    return true;
  } catch (_) { return false; }
}
let gameHotkeyRegistered = false;

handleIpc('set-game-hotkey', async (_event, accelerator) => {
  const previous = currentGameHotkey;
  if (!registerGameHotkey(accelerator)) return false;
  try { await uiSettingsStore.update(settings => ({ ...settings, hotkey: currentGameHotkey }));
    for(const win of [mainWindow,settingsWindow]) if(win && !win.isDestroyed()) win.webContents.send('apply-ui-setting',{key:'hotkey',value:currentGameHotkey});
  }
  catch (error) { registerGameHotkey(previous); throw error; }
  return true;
});

handleIpc('minimize-window', () => { mainWindow?.minimize(); return true; });
handleIpc('quit-app', () => { app.quit(); return true; });
handleIpc('restore-window-size', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const display = screen.getPrimaryDisplay();
  mainWindow.setSize(980, 360);
  mainWindow.setPosition(Math.round(display.workArea.x + Math.max(0, (display.workArea.width-980)/2)), Math.round(display.workArea.y + Math.max(0, (display.workArea.height-360)/2)));
  await uiSettingsStore.update(settings => ({ ...settings, windowWidth:980, windowHeight:360 }));
  return true;
});
handleIpc('reset-ui-settings', async () => {
  const previous = currentGameHotkey;
  if (!registerGameHotkey(DEFAULT_UI_SETTINGS.hotkey)) throw new Error('The default shortcut is already in use.');
  let settings, previousTarget;
  try { settings = await uiSettingsStore.update(saved => { previousTarget=saved.targetLanguage; return { ...saved, ...DEFAULT_UI_SETTINGS }; }); }
  catch(error) { registerGameHotkey(previous); throw error; }
  if(previousTarget !== settings.targetLanguage) invalidateTranslationLanguage();
  updateNearSourceSettings(settings); updateDeveloperOcrZone(settings); updateDeveloperSubtitleCandidateZone(settings);
  for (const win of [mainWindow,settingsWindow,dictionaryWindow]) if(win && !win.isDestroyed()) win.webContents.send('apply-ui-settings', settings);
  return settings;
});
