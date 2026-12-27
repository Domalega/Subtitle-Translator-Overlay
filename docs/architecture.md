# Architecture

This describes the current 1.0.0 source. See [working rules](../AGENTS.md) for development and verification policy and the [README](../README.md) for user-facing setup.

## Main Process

`src/main.js` is the Electron entry point. `src/main/app.js` owns Electron windows, global shortcuts, file dialogs, screen capture, Tesseract workers, persisted JSON files, dictionary storage, and network translation calls.

Main windows currently loaded by `BrowserWindow.loadFile()` are:

- `src/renderer/main/index.html`: main overlay window.
- `src/renderer/settings/settings.html`: settings tool window.
- `src/renderer/dictionary/dictionary.html`: dictionary tool window.
- `src/renderer/capture/select.html`: Screen OCR area selection window.
- `src/renderer/capture/capture-select.html`: one-shot capture selection window.
- `src/renderer/overlays/near-source/near-source-overlay.html`: independent transparent translation-only window.
- `src/renderer/overlays/developer-zone/developer-ocr-zone.html`: transparent, mouse-pass-through diagnostic border outside the saved OCR crop.

The main process keeps `contextIsolation` enabled and `nodeIntegration` disabled for renderer windows.

## Preload

`src/preload.js` exposes the `window.overlayApi` bridge through `contextBridge`.

Methods use `ipcRenderer.invoke()`. Event subscriptions strip the Electron event object and return an unsubscribe function. The shared registration helper in `src/main/services/ipc-handler.js` makes main handlers validate the owning window, top frame and local renderer URL; renderer navigation and popups are blocked.

## Renderer

`src/renderer/main/renderer.js` owns the main overlay UI wiring. Pure text logic, subtitle stabilization, output rendering, and OCR coordination are separated into browser-loadable modules under `src/shared/`:

- `ocr/text-utils.js`
- `ocr/subtitle-stabilizer.js`
- `output/main-panel-output.js`
- `ocr/screen-ocr-coordinator.js`
- `output/output-router.js`
- `output/near-source-output.js`

These modules do not require Electron and can be tested with `node:test`.

## Output Contract And Router

`ScreenOcrCoordinator` uses only an output contract: `showRecognizedText(text)`, `showTranslationPending(sourceText)`, `showTranslation(translatedText, sourceText)`, `showTranslationError(error)`, `setStatus(status)`, `clear()`, and `setVisible(visible)`. It has no DOM or `BrowserWindow` dependency.

`OutputRouter` always forwards Screen OCR output to `MainPanelOutput`. In `overlay` or `both` mode it also forwards successful translations to `NearSourceOutput`; pending and errors preserve the last successful translation. It retains the last recognized text and successful translation. One-shot captures and manual editing are excluded from the near-source route. The internal legacy game-mode flag now represents transient manual-output ownership, not a selectable UI mode.

`NearSourceOutput` is an adapter with injected `showOverlay`, `hideOverlay`, `clearOverlay`, and `updateOverlaySettings` dependencies. It contains no Electron API or OCR/translation logic.

## Screen OCR Flow

1. Start translation uses a saved manual area or automatically searches the primary screen. Find automatically switches a manual configuration back to search. Only local OCR-confirmed candidates start tracking. Stop and manual selection invalidate pending detection requests.
2. The subtitle and one-shot pickers share a preview in display-local DIP. Clicking or pressing Enter accepts the frame and dragging overrides it. Subtitle selection initially uses the saved area or a lower-screen band. The continuous capture handler skips frames while the picker is open.
3. Main stores the selected OCR area and broadcasts `ocr-area-changed`. Only a confirmed selection launched by the main start action carries a start flag. Settings, cancellation and startup restoration never initiate a new session.
4. The main overlay enables one-shot read and continuous translation behavior through `ScreenOcrCoordinator`.
5. `ScreenOcrCoordinator` schedules a poll 200 ms after capture and skips ticks while OCR is busy. Changed-frame detection and periodic refreshes remain active. Stop invalidates pending frames and cancels automatic reacquisition.
6. Main holds at most two pending crops and passes frame IDs and metadata through IPC. Only the chosen frame is prepared by `src/main/services/subtitle-image-preprocessor.js` (component filtering, border, letter-height normalization and lossless grayscale PNG). Continuous reads reuse the last result for byte-identical crops or masks within the same area revision. Empty masks return empty text. Both still reach stabilization and tracking. Read once always invokes Tesseract. Stale area revisions and outdated renderer generations are discarded.
7. `SubtitleStabilizer` filters empty OCR, OCR noise, duplicate subtitles, similar subtitles, and growing candidates.
8. Accepted candidates are translated through the existing `translate` IPC path.
9. `MainPanelOutput` updates the translated result and expandable English original.

The automatic path uses the subtitle-area detector, candidate validator, tracker and adapter under `src/shared/ocr/`. Coordinate conversion is handled by `ocr-area-coordinates.js`; saved manual coordinates and automatic display/capture metadata are kept separate.

The change detector checks both average luminance and a sampled pattern of contrasting white/yellow strokes. A short caption can therefore trigger a read before the one-second refresh on an otherwise stationary scene. Both paths use the same pixel classifier. The preprocessor prefers bright strokes to separate letters from scenery, falling back to a softer threshold for dim text when there is insufficient bright text. It groups nearby components into runs, allows letters at the horizontal crop edges and checks small clusters against the dominant line. These steps precede a single recognition pass with the bundled English model.

Text cleanup normalizes curly apostrophes and interprets an isolated vertical bar as the pronoun “I” in a limited set of verb and contraction contexts. Short phrases containing “I” or “a” still need sufficient confidence and at least one multi-letter word. These are heuristics. The result depends on the selected area, font, contrast and background.

The shared noise filter checks clusters of unusual case transitions, digits inside words, isolated letters and desktop counters before a caption reaches the panel or translator. One-shot and dialogue parsing apply the same check per line. A changed frame with unusable OCR followed by another changed or forced invalid read retires the floating translation. The last successful pair stays available in the main window.

For predominantly dark subtitle crops, the preprocessor uses contrast relative to the background to recover dim white and yellow strokes even alongside brighter words. For small detected lines in bounded dark crops it upscales the original green-channel intensities to preserve antialiasing. Other backgrounds retain component selection and the bright-first path. The frame detector also samples dim contrasting strokes. These changes apply to the subtitle region. Free-form one-shot selection uses sparse OCR, normalizes typographic apostrophes and retains short replies. Automatic dialogue monitoring has its own image preparation.

## English study in the main panel

The lesson uses local answer keys for meaning and register questions. The two options are shuffled. Selecting either reveals the expected answer and its explanation. Unmatched text still supports cloze practice, which compares normalized words, reports the first mismatch and can show the attempt beside the source. It does not evaluate arbitrary paraphrases.

When Russian is the target, `src/renderer/main/lesson.js` shows the source, a distinct leveled English reading when available, and an expanded translation. The level (default A2) and RU visibility (default on) persist in renderer local storage. Disabling RU skips automatic translation, including the OCR translation cache, manual capture and game dialogue. Re-enabling it requests the current line if needed. The study list keeps 20 recent captions in memory, even without translations. An open lesson holds a snapshot, including the current untranslated source if available. A matching translation may fill an empty answer. New lines cannot replace an exercise. Changing targets closes study and clears the list.

`src/shared/english-lesson.js` matches whole utterances and non-overlapping spans, preserving source offsets, and chooses a practice span near the selected level. Native keeps the source wording. English variants reach the presentation layer including click-through overlays. They never enter OCR caches or translation input.
The EN → RU translation service keys live results by mode, provider, text and scene context. Renderer caches are bypassed for this pair. SceneContext retains up to ten preceding source lines and resets on source changes, stop, manual area changes or a gap over 45 seconds. Browsing a saved page passes that page’s own preceding lines without changing the live scene.

Known expressions take a local fast path. For other EN → RU lines, the reader shares its Qwen server with graded reading. It checks the response for completion, digits, some time and negation markers, and unexpected output. Local mode skips external translation including for EN → RU lookup and fails closed if the model is unavailable. Auto mode requests a baseline concurrently. The local model can prefer a context-sensitive alternative within 1.1 seconds of the baseline. A missed deadline leaves that baseline uncached. If the network fails, a valid local candidate can still be displayed. Google receives individual strings. DeepL receives at most the last two lines of prior context only when STO_USE_DEEPL=1 and DEEPL_AUTH_KEY are both set.

Structured local cards are defined in src/shared/word-senses.js. On explicit lookup the local reader can generate an English definition. With RU enabled the selected text and generated gloss can be translated under lesson-word and lesson-sense scopes. A revision guard ignores late results. The card renders the English gloss before Russian and keeps accent and speed controls beside the term. The settings window stores the voice choice in the shared voice-gender preference. Saving a card writes a source excerpt of up to 120 characters on either side of the selection to its optional `example` field. Review reveals it with the answer. Speech uses local Ogg recordings where available, then a lazy utility process with Misaki lexicons and Kokoro running through ONNX Runtime. The main process caches up to 24 short clips in memory by utterance, voice, sense and speed. It closes the child after 90 seconds of inactivity. The renderer discards stale replies and uses an installed local voice of the same locale as a fallback.

Portable launches use `data/` beside the executable for Electron user and session data. The first run copies selected legacy JSON files and Local Storage into an empty profile through a temporary folder. StudyProgress serializes writes to progress.json by target language and sense ID for annotated entries, retaining the existing normalized term key for legacy cards. Mini-lessons prioritize mistakes, saved items and recent captions. The review form replaces the analysis view. Terms visible on the open page are excluded when other tasks exist. An isolated caption can use a separate situation, a style exercise or a cloze with repeated occurrences masked. The demo never records a grade. First-attempt success advances a due card through 1, 3, 7 and 14 calendar days. Manual early practice does not postpone a scheduled review. Release packaging includes only the portable binary, LICENSE and THIRD_PARTY_NOTICES.txt. The latter includes the packaged runtime notices verbatim.

LearnerVocabulary indexes English words and phrases from saved Russian-target cards and graded exercises by sense or normalized text. It matches whole terms on the current line. The renderer marks learning targets in the lesson and passes at most eight current-line spans to EnglishReader. The local rewrite prompt requests simpler wording for these terms and preserves familiar expressions where appropriate. This preference can be disabled. Grading or dictionary changes refresh the index. The vocabulary profile never enters network translation.

The build bundles llama.cpp under resources/runtime. The distribution archive contains just the launcher and two license files. The optional Qwen3.5-2B weights stay beside the portable executable. Only the settings window can request installation, pause or removal through the reader-model handler. ReaderDownload streams the pinned asset from reader-model.json via Electron net.fetch into a partial file. A Range request resumes the transfer after a pause or restart. The main process checks the byte count and SHA-256 before renaming the file to model.gguf. A confirmed removal verifies the pinned digest again before unloading the reader and deleting its weights. Changes invalidate cached translations and refresh the current reading. The previous mode is retained to avoid switching local-only users to a network provider.

For new utterances the main process starts a local server on demand with a random loopback port and API key, no web UI, and offline inference. Idle timeout is two minutes. The renderer caches up to 60 readings by original and level. The main process cancels superseded inference and the renderer rejects obsolete replies. Dialogue line prefixes, actions and numbers are kept separate from generated text. Requests are bounded to 1000 characters and 10 lines. Failed validation or missing assets leave the local rule or original intact. Both views show the selected level and distinguish pending, unavailable and unchanged output. These status messages stay out of speech and overlays. Packaging updates the launcher independently from any installed model or partial transfer. Checks for digits, negative markers, conditions and questions cannot guarantee semantic accuracy.

### Windows capture

The area picker previews the active crop after a short debounce using the local OCR worker. It does not update history or request a translation. The transient picker itself is excluded from capture. The main and near-source windows allow Windows screenshots. Before processing OCR crops, the app maps their visible DIP bounds to bitmap coordinates and masks their overlap. A dialogue card covering the source itself still uses capture exclusion so that the underlying game can be monitored.

The Windows main process requests below-normal CPU priority. `npm start` and `npm run verify` compile `src/native/RegionCapture.cs` to `artifacts/runtime/RegionCapture.exe` with the system Framework64 compiler. Packaging copies it next to the English model. The helper uses GDI through System.Drawing to read a primary-display rectangle in physical pixels, including a vertical guard for automatic tracking. It reuses its bitmap while bounds stay fixed. Only explicit requests trigger capture. Redirected pipes carry bounds and opaque BGRA bytes. A two-second idle timeout releases the helper.

One-shot selection also uses this path. Global detection, non-primary displays, incompatible dimensions, helper failures and the `OCR_CAPTURE=electron` override use Electron capture. A failed helper request backs off for 30 seconds. A successful read of a black or frozen game surface cannot reliably be distinguished from actual black or static content. Source diagnostics retain the most recent crop in memory and encode the original PNG only on save. Global detection also defers encoding its full screenshot until save.

## Near-Source Overlay

The main process creates one reusable `nearSourceWindow`. It is transparent, frameless, always-on-top, taskbar-free, non-resizable, non-focusable, created hidden, and has `contextIsolation: true` and `nodeIntegration: false`. Mouse events are ignored and it is displayed with `showInactive()` only after a renderer measurement.

The overlay renderer uses `textContent`, measures its card on `requestAnimationFrame`, suppresses identical measurements, and returns its size. Main clamps the size and uses `src/shared/output/near-source-position.js` to put it below the anchor when possible, otherwise above it. It is hidden on Stop, panel mode, and one-shot capture; it is closed with the main window.

## Coordinates

`src/renderer/capture/select.js` emits local DIP coordinates inside the primary-display selection window. Existing `ocrArea` remains a physical-pixel crop: main multiplies local coordinates by the primary display `scaleFactor` before `nativeImage.crop()`.

`ocrAnchorBoundsDip` is separate: main adds `display.bounds` to local DIP coordinates and uses it only for BrowserWindow placement. BrowserWindow bounds and `display.workArea` are DIP. This stage targets the primary monitor; it does not claim complete multi-monitor or DPI crop support. Without an anchor, near-source mode asks the user to select the OCR area again rather than guessing.

## One-shot capture flow

The Translate once action (or its global shortcut) opens the capture selection window. Main recognizes the selected image and translates it, then sends the result to the main panel. The near-source overlay is hidden while this action owns the output. Internal game-mode names remain for compatibility.

Dialogue mode shares this selection and pause/resume flow. Ctrl+Shift+D starts or stops watching the selected dialogue area, which is remembered for the session. Changes to display geometry clear the remembered area. The renderer can also request a fresh dialogue selection through the one-shot selector.

`src/main/services/dialogue-watcher.js` samples contrasting strokes in the selected area every 350 ms. The first read runs immediately. Changes hide stale results and cancel pending translation. Two consistent samples trigger the next read. A revision check discards late results, with at most one read in flight. Blank frames skip recognition after the initial capture. Monitoring continues between conversations.

`src/main/services/dialogue.js` prepares a grayscale crop for the existing multi-line OCR worker. Only dialogue requests ask for word boxes. The parser groups wrapped choices, retains the speaker, numbering, character tags and action markers locally, and translates the bodies together. If the translated line count changes, it retries each body in order. Once the dialogue has a speaker or numbered replies, frames without either marker are ignored. The transparent click-through window uses free space above, below or beside the original. When no margin fits, it shows both languages in one panel.

## Developer Diagnostics

`developerMode` is a persisted UI setting, disabled by default. Main owns one transparent OCR-zone window which is taskbar-free, non-focusable and ignores mouse input. Its border is positioned outside `ocrAnchorBoundsDip`, so it is not part of the OCR crop; its theme color is updated with the UI theme. Main sends compact `developer-status` stage events and request-scoped OCR progress through preload. The renderer displays only the latest diagnostic stage while Developer mode is enabled.

## Translation Flow

Main uses `TranslationService` for the current Google Translate endpoint:

- endpoint construction;
- network fetch;
- timeout;
- abort handling;
- response parsing;
- bounded cache;
- scoped stale request cancellation;
- normalized translation errors.

Renderer keeps using the existing preload IPC methods. Screen OCR, manual retranslate, and one-shot captures use separate translation scopes so they do not cancel each other accidentally.

The renderer uses `src/shared/translation-cache.js` for manual and OCR translations together. Keys include the target language. On startup and every insertion it limits the cache to 500 entries and 1 MiB of estimated UTF-16 key/value payload, including entries from previous launches and languages. Old entries are evicted in storage enumeration order on startup and insertion order during the session. Browser metadata overhead is not included. Storage failures leave a bounded in-memory cache; unrelated settings are never removed.

## Settings Flow

`src/shared/settings/settings-store.js` defines `DEFAULT_UI_SETTINGS` and `normalizeUiSettings()`.

Main loads `ui-settings.json`, normalizes missing or invalid fields, preserves unknown legacy fields, and saves updates through serialized read-modify-write transactions using an exclusive temporary file, sync and rename. Malformed stored JSON is reported rather than overwritten. Dictionary and game settings use the same store. The settings UI uses `ui-settings.json` as the source of truth. `localStorage` is only a local cache for renderer UI state.

Hidden legacy Game OCR settings may remain in old JSON files, but they are not shown in the current settings interface.

Near-source settings are `displayMode` (`panel`, `overlay`, or `both`), placement, vertical offset, font size, background opacity, maximum width, and maximum lines. Invalid saved values are normalized while unrelated legacy JSON fields are preserved.

## Dictionary Flow

Dictionary entries are stored in `dictionary.json` under Electron `userData`.

The dictionary window uses preload methods for:

- reading entries;
- adding entries;
- deleting entries;
- exporting entries;
- requesting context examples.

Delete confirmation is controlled by normalized UI settings.

## Legacy SRT

SRT parsing and `open-srt` IPC still exist in code. The current UI does not expose SRT loading and this refactor does not activate it.


## IPC Directions

Renderer to main through `ipcRenderer.invoke()`:

- `open-srt`
- `translate`
- `translate-text`
- `get-phonetic`
- `dictionary-get`
- `dictionary-add`
- `dictionary-delete`
- `get-context-sentences`
- `export-dictionary`
- `capture-screen-subtitle-frame`
- `recognize-screen-subtitle-frame`
- `set-continuous-ocr`
- `select-ocr-area`
- `complete-ocr-area`
- `cancel-ocr-area`
- `restore-window`
- `move-window`
- `resize-window`
- `set-window-size`
- `open-settings-window`
- `open-dictionary-window`
- `close-current-window`
- `set-ui-setting`
- `start-capture-translate`
- `complete-capture-translate`
- `cancel-capture-translate`
- `set-game-mode-enabled`
- `get-ui-settings`
- `set-game-hotkey`
- `get-game-settings`
- `set-game-setting`
- `show-near-source-overlay`
- `hide-near-source-overlay`
- `clear-near-source-overlay`
- `update-near-source-settings`
- `near-source-overlay-measured`

Main to renderer through `webContents.send()`:

- `developer-status`
- `capture-result`
- `dialogue-result`
- `game-mode-disabled`
- `toggle-controls`
- `window-restored`
- `stop-ocr`
- `ocr-progress`
- `ocr-area-changed`
- `apply-ui-setting`
- `apply-ui-settings`
- `dictionary-changed`
- `near-source-overlay-content`
- `near-source-overlay-settings`

There is no `ipcRenderer.send()` usage in the current source.

## Offline OCR and validation

Tesseract workers use the local English model with downloads/cache writes disabled. The source model is `resources/ocr/eng.traineddata`. In packaged builds it lives in `resources/eng.traineddata`; all runtime `node_modules`, including the worker/WASM and their dependencies, are unpacked outside ASAR. OcrWorkerService serializes jobs, bounds initialization/recognition/disposal and retires late workers. See [stage-1 audit](reports/audit-stage-1.md) for regression coverage, integration checks and remaining OS acceptance work.

The [OCR 0.2.2 report](reports/ocr-quality-0.2.2.md) describes sample replay and preprocessing evidence. `npm run verify` checks source-mode integration; `test/integration/packaged-ocr-smoke.js` is a separate check using the packaged executable and its resources.

## UI architecture

See [UI design and extension points](ui-design.md) for the two-action workflow, semantic themes, English localization catalog, reset transactions, and verification boundaries. The main window keeps the full result available for every display setting. Diagnostics now live in Advanced settings. UI smoke tests use offscreen rendering with an isolated profile and save previews in `.agent/tmp/ui-preview/`.

### Translation language

`targetLanguage` is saved with UI settings (default `ru`). A locale change atomically saves both `locale` and `targetLanguage`; target changes alone preserve the locale. Main-process translation routes read the saved target, map `zh` to `zh-CN`, and reject results started before a target change. Renderer caches include the target; the OCR coordinator restarts on changes to retire pending results. OCR remains English-only; English as target returns the source. Dictionary entries preserve `targetLanguage` (legacy entries are Russian); the legacy `russian` property stores translated text for backward compatibility.

See [OCR performance baseline](reports/performance-baseline.md) for the repeatable offline benchmark and outstanding live-playback acceptance.
