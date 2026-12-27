# Subtitle Translator Overlay

A Windows app that reads English text from your screen and shows translations in a window or over your video.

**[Download for Windows](https://github.com/Domalega/Subtitle-Translator-Overlay/releases/latest)** · [Architecture](docs/architecture.md)

## How to use

1. Extract the ZIP and run `Subtitle Translator Overlay.exe`.
2. Click **Choose subtitle area**, position the frame over the subtitles and press **Enter**.
3. Use **Start translation** and **Stop translation** to resume or pause.
4. Choose a language in **Settings → Translation** and a display mode in **Settings → Display**.
5. Press **Ctrl+Shift+T** for a single translation or **Ctrl+Shift+D** for game dialogue.

OCR runs locally. Translation uses the internet by default. For offline English-to-Russian translation, download **Qwen3.5-2B** in **Settings → Translation** and select **Local model only**.

## Built with

- **Electron & Node.js** — desktop app and screen capture.
- **JavaScript, HTML & CSS** — interface with Dark and Light themes.
- **Tesseract.js** — local English text recognition.
- **Google Translate** — online translation.
- **electron-builder** — portable Windows packaging.

## Run from source

Requires **Windows x64**, **Node.js 24.13.0+** and the .NET Framework 4.x C# compiler.

```sh
git clone https://github.com/Domalega/Subtitle-Translator-Overlay.git
cd Subtitle-Translator-Overlay
npm ci
npm start
```

Run `npm run verify` to check changes. With PowerShell 7, `npm run build` creates the portable app in `release/` and the ZIP in `artifacts/packages/`. See the [workspace map](docs/workspace.md).

## License

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.txt)
