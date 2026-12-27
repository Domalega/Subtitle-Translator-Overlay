# Subtitle Translator Overlay 1.0

A Windows app that reads English text from your screen and shows translations in a window or over your video.

**[Download for Windows](https://github.com/Domalega/Subtitle-Translator-Overlay/releases/latest)** · [Architecture](docs/architecture.md) · [Запуск и проверка 1.0](docs/releases/v1.0.0.md) · [План](docs/releases/v1.0.0-plan.md)

The source tree includes automatic subtitle search and personal vocabulary support. Existing 1.0 downloads may still ask you to select an area.

## Workspace

| Путь | Что здесь находится |
| --- | --- |
| `release/` | Готовое приложение 1.0. Для запуска откройте `Subtitle Translator Overlay.exe`. В `data/` хранится личный профиль. |
| [Start Subtitle Overlay.cmd](Start%20Subtitle%20Overlay.cmd) | Запуск текущих исходников через `npm start` после установки зависимостей. |
| `src/`, `resources/` | Код приложения, включая `src/native/` для захвата экрана, и ресурсы OCR. |
| `scripts/`, `test/` | Скрипты сборки и проверок, тесты и примеры. |
| `docs/` | Архитектура, планы версий в `releases/` и отчёты в `reports/`. |
| `artifacts/packages/` | ZIP для передачи другим пользователям без личного профиля. |
| `artifacts/` | Компоненты для запуска из исходников в `runtime/`, кэш в `cache/`, промежуточные сборки в `build/` и покрытие тестами в `coverage/`. |
| `.archive/builds/` | Старые локальные сборки. |

## How to use

1. Extract the entire ZIP into a writable folder and run `Subtitle Translator Overlay.exe`. Qwen is optional. To add offline translation and graded English rewrites, go to **Settings → Translation → Qwen3.5-2B → Download**.
2. Click **Start translation**. With no saved area, the app looks for English subtitles on the primary display and waits between lines.
3. Use **Select manually** for unusual layouts. With a saved rectangle, click **Find automatically** to return to automatic search. **Stop translation** cancels the search.
4. Choose your language in **Settings → Translation** and where translations appear in **Settings → Display**.
5. Press **Ctrl+Shift+T** for a one-time capture. This action is also in the **…** menu. **Resume translation** returns to the running subtitle session.

Copy and edit actions are in **…**. The source is always visible. Select a word to save it. Open **… → Dictionary** to search and review saved words.

### Учить английский по репликам

Выберите русский язык перевода. Уровень английского в заголовке можно менять во время просмотра и в **Разборе**. По умолчанию выбран A2. До первого захвата в **Разборе** доступен учебный пример.

- Сверху виден оригинал. Под ним крупно показан английский вариант с отметкой уровня. На A1–A2 используются простые слова и короткие предложения, на B1–B2 — более естественная разговорная речь, на C1–C2 — перефразировка с сохранением стиля. Native оставляет оригинал. Одинаковые строки не дублируются. Если вариант ещё готовится, модель недоступна или проверка не дала другого текста, под оригиналом видно пояснение.
- Перевод открыт сразу. Нажмите **RU**, чтобы скрыть русский перевод реплики в окне, разборе и оверлее. Повторное нажатие возвращает перевод. Выбор сохраняется. При выключенном RU новые реплики обрабатываются локально без отправки в сервис перевода. В режиме «Авто» словарный запрос по нажатию на слово может потребовать сети. Во время теста подсказки временно скрыты.
- В **Настройки → Перевод → Субтитры EN → RU** можно выбрать **Только локальная модель**. Модель учитывает до десяти предыдущих реплик той же сцены (до 700 символов контекста). При ошибке остаётся английский оригинал. В режиме **Авто** по умолчанию приложение получает сетевой перевод текущей реплики и сравнивает его с локальным вариантом, если есть контекст и установленная модель успела ответить.
- В **Разборе** нажмите на слово. Сначала идёт английское объяснение, если оно доступно, затем русский перевод. У знакомых выражений вроде *run out of* выделится весь оборот. **Только running** открывает отдельное слово. Если перевод зависит от ситуации, нажмите подходящее значение. Карточка с пометкой **ИИ** — предположение локальной модели. Кнопка **Cambridge ↗** открывает словарную статью в браузере.
- **UK** и **US** сравнивают британское и американское произношение. Женский или мужской голос выбирается в **Настройки → Перевод → Голос озвучки**. Нажмите **1×** для замедления. Последний акцент используется для оригинала, адаптации и примеров. Локальные голоса встроены в EXE. Для неизвестных имён возможен переход на системный голос того же региона.
- **Настройки → Словарь** позволяет отключить персонализацию. В «Разборе» пунктиром отмечены изучаемые слова из словаря и упражнений. После двух успешных повторений с интервалом отметка исчезает, ошибка возвращает её. Локальная модель получает подсказку сохранять знакомые выражения и упрощать трудные. Готовые варианты и Native остаются прежними.
- **На слух** воспроизводит реплику. Введите слова под указанными номерами и нажмите Enter. Если не расслышали, повторите любой акцент. Исходная реплика появится после ответа.
- Нажмите на слово для перевода. Чтобы разобрать фразу, нажмите на первое слово, затем с зажатой Shift на последнее и выберите **Узнать перевод**. Для знакомых приложению конструкций есть готовые объяснения на русском.
- **Заполнить пропуск** прячет выбранный фрагмент. Введите его по памяти и нажмите Enter. Подсказка укажет на первое несовпадение. **Показать ответ** позволяет сравнить ваш вариант с оригиналом. **В словарь** сохраняет фрагмент с контекстом, который появится после открытия ответа при повторении.
- Стрелки переключают последние 20 реплик за сеанс. Разбор фиксирует текущую реплику, пока захват продолжается. Нажмите **Esc** или **Назад**, чтобы вернуться к актуальному переводу.

- **Проще** снижает сложность только этой реплики. Новые слова в перефразировке выделены. Можно прослушать обе строки. В заданиях на стиль используйте **Свой вариант**, чтобы сравнить свою формулировку с двумя образцами.
- **Мини-урок** в «Разборе» предлагает до трёх заданий из истории, словаря и прошлых ошибок. Пока есть другие задания, открытая реплика и её слова пропускаются. Для единственной реплики доступны ситуации и пропуски. Например, после *Can you help me?* выберите, как попросить друга помочь с тяжёлой сумкой. Перевод и заметки скрыты, объяснение появляется после ответа. На C2 можно сравнить официальную и разговорную формулировки. Интервалы после верных ответов составляют 1, 3, 7 и 14 дней. Ошибка возвращает слово в очередь. В словаре отметьте **Помню** или **Ещё раз**.
- Нажмите **Начать перевод**. Автопоиск ждёт субтитры на основном экране. Если раньше вы сохраняли рамку, нажмите **Найти автоматически**. Чтобы выбрать область самостоятельно, нажмите **Указать вручную**.
- В выборе области подождите появления образца текста. **Пробел** закрепляет рамку, **Ctrl + выделение** оставляет её для доработки. Стрелки перемещают её, колесо меняет высоту, **Shift + колесо** — ширину. **M** переносит перекрывающее окно в свободное место, если оно есть. **Enter** подтверждает.

При первом запуске **1.0** переносит настройки, словарь и локальные предпочтения из профиля прежней версии в пустую папку `data`. Для переноса приложения закройте его и скопируйте всю папку. Для обновления сохраните свою `data`. В ней есть личные данные, включая локальное хранилище и прогресс, поэтому не отправляйте её другим людям.

### Дополнительная модель

В базовой версии работают распознавание экрана, онлайн-перевод, уроки, словарь и голоса UK/US. Для перевода без интернета и адаптации произвольных реплик выберите **Настройки → Перевод → Qwen3.5-2B → Скачать**. Потребуется ещё 1,28 ГБ. Можно закрыть настройки во время загрузки. Кнопка **Пауза** сохраняет полученную часть. После повторного запуска нажмите **Продолжить**. Приложение проверит файл и подключит его без перезапуска.

Если у вас уже есть `model.gguf` рядом с EXE, повторная загрузка не нужна. Чтобы освободить место, нажмите **Удалить** рядом с моделью и подтвердите действие. Если был выбран режим «Только локальная модель», он сохраняется. Для сетевого перевода выберите **Авто** вручную.

Локальная модель Qwen3.5-2B переводит новые реплики и перефразирует их на английском. Первый запуск модели может занять несколько секунд. При отсутствии модели остаются готовые примеры и правила для знакомых оборотов. Если подходящего варианта нет, остаётся оригинал. Уровень приблизительный, в перефразировке могут меняться детали. В переводе возможны смысловые ошибки. Выбор локальной модели относится к EN → RU. Внешние ссылки, поиск примеров в интернете и перевод на другие языки могут использовать сеть.

Основное окно и обычный оверлей можно снимать через Print Screen. Держите их вне области распознавания. Приложение маскирует перекрытые пиксели в кадре OCR. Если область игрового диалога слишком большая для размещения рядом, карточка поверх исходного диалога по-прежнему исключается из захвата.

OCR runs locally with a bundled English model; translation requires internet access. Screen capture is designed for the primary monitor, and recognition quality depends on text size, contrast and background. Live game/video playback and Windows display scaling still require manual validation.

For games, start with a tight rectangle around both subtitle lines on the primary display. The Windows helper reads that rectangle on demand. If a game gives a black or frozen image, try borderless windowed mode. To use the Electron capture path for comparison, set `$env:OCR_CAPTURE = 'electron'` in PowerShell before launching the app from that shell. Close the running instance first. Remove the override with `Remove-Item Env:OCR_CAPTURE`.

### Game dialogue

Press **Ctrl+Shift+D** and select the dialogue panel, including the speaker and all replies. The translation appears beside the original, usually above it. Select replies in the game as usual. The app watches the selected area and updates the translation automatically as the conversation changes. It keeps watching between conversations until you press **Ctrl+Shift+D** again or click **Stop translation**. The next session reuses that area.

To select another panel, use **Translate once** (default **Ctrl+Shift+T**) and choose **Dialogue** before dragging. **Esc** cancels selection. **Ctrl+Shift+S** also stops monitoring. Both languages appear in the main window. The layout works best with light text on a dark background, numbered replies and a single column. Proper names and bracketed character tags retain their original spelling.

## Built with

- **Electron & Node.js** — desktop app and screen capture.
- **JavaScript, HTML & CSS** — interface with Dark and Light themes.
- **Tesseract.js** — local English text recognition.
- **Google Translate** — online translation.
- **electron-builder** — portable Windows packaging.

## Run from source

Requires **Windows x64**, **Node.js 24.13.0+** and the Windows .NET Framework 4.x C# compiler for source builds. The portable app includes the compiled capture helper.

```sh
git clone https://github.com/Domalega/Subtitle-Translator-Overlay.git
cd Subtitle-Translator-Overlay
npm ci
npm start
```

`npm run build` requires PowerShell 7 (pwsh), prepares checked model assets and verifies the app. It updates the single local folder `release/` and produces a clean distribution ZIP in `artifacts/packages/`. Run `npm run verify` to check changes. See the [contributing rules](AGENTS.md) for development guidance.

### Translation and speech

Run `node test/integration/local-translation.js` after preparing the reader to try four pairs of scenes locally. EN → RU rules and model prompts can use up to ten preceding lines from the same scene locally. In Auto mode the default network provider receives the current line. Explicit lookup can also send the selected term and a generated English definition when RU is enabled. To opt in to sending recent context to DeepL, provide both `STO_USE_DEEPL=1` and `DEEPL_AUTH_KEY` in the launch environment. Keep secrets outside the release folder. No provider key is bundled. See [scope and checks](docs/translation-and-pronunciation.md).

For local development run `pwsh -NoProfile -File scripts/prepare-voice.ps1` once. The build downloads and verifies these assets automatically. `node test/integration/voice-smoke.js` exercises both accents locally. `node test/integration/translation-benchmark.js` sends the artificial benchmark phrases to the translation provider.

### Reader build

From PowerShell in the repository root, run `.\scripts\prepare-reader.ps1` once to prepare the [llama.cpp Windows Vulkan runtime](https://github.com/ggml-org/llama.cpp/releases/tag/b13721). Add `-WithModel` to download and verify the optional [Qwen3.5-2B Q4_K_M weights](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF) for local integration tests. Then `npm start` can use them locally. `npm run build:reader` is an alias for the same build. To run the optional integration test with real weights, set `$env:READER_SMOKE='1'` for `npm run test:ui`.

## License

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.txt)
