# Workspace

[Руководство пользователя](guide.md) · [Архитектура](architecture.md) · [Правила разработки](../AGENTS.md)

| Путь | Что здесь находится |
| --- | --- |
| `release/` | Готовое приложение 1.0. Для запуска откройте `Subtitle Translator Overlay.exe`. В `data/` хранится личный профиль. |
| [Start Subtitle Overlay.cmd](../Start%20Subtitle%20Overlay.cmd) | Запуск текущих исходников через `npm start` после установки зависимостей. |
| `src/`, `resources/` | Код приложения, включая `src/native/` для захвата экрана, и ресурсы OCR. |
| `scripts/`, `test/` | Скрипты сборки и проверок, тесты и примеры. |
| `docs/` | Архитектура, планы версий в `releases/` и отчёты в `reports/`. |
| `artifacts/packages/` | ZIP для передачи другим пользователям без личного профиля. |
| `artifacts/` | Компоненты для запуска из исходников в `runtime/`, кэш в `cache/`, промежуточные сборки в `build/` и покрытие тестами в `coverage/`. |
| `.archive/builds/` | Старые локальные сборки. |

## Local development

### Translation and speech

Run `node test/integration/local-translation.js` after preparing the reader to try four pairs of scenes locally. EN → RU rules and model prompts can use up to two preceding lines from the same scene locally. In Auto mode the default network provider receives the current line. Explicit lookup can also send the selected term and a generated English definition when RU is enabled. To opt in to sending recent context to DeepL, provide both `STO_USE_DEEPL=1` and `DEEPL_AUTH_KEY` in the launch environment. Keep secrets outside the release folder. No provider key is bundled. See [scope and checks](translation-and-pronunciation.md).

For local development run `pwsh -NoProfile -File scripts/prepare-voice.ps1` once. The build downloads and verifies these assets automatically. `node test/integration/voice-smoke.js` exercises both accents locally. `node test/integration/translation-benchmark.js` sends the artificial benchmark phrases to the translation provider.

### Reader build

From PowerShell in the repository root, run `.\scripts\prepare-reader.ps1` once to prepare the [llama.cpp Windows Vulkan runtime](https://github.com/ggml-org/llama.cpp/releases/tag/b13721). Add `-WithModel` to download and verify the optional [Qwen3.5-2B Q4_K_M weights](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF) for local integration tests. Then `npm start` can use them locally. `npm run build:reader` is an alias for the same build. To run the optional integration test with real weights, set `$env:READER_SMOKE='1'` for `npm run test:ui`.
