# Subtitle Translator Overlay

A Windows app that reads English text from your screen and shows translations in a window or over your video.

**[Download for Windows](https://github.com/Domalega/Subtitle-Translator-Overlay/releases/latest)** · [Architecture](docs/architecture.md)

## How to use

1. Download and run the portable `.exe` — no installation required.
2. Click **Start translation**. With no saved area, the app looks for English subtitles on the primary display and waits between lines.
3. Use **Select manually** for unusual layouts. With a saved rectangle, click **Find automatically** to return to automatic search. **Stop translation** cancels the search.
4. Choose your language in **Settings → Translation** and where translations appear in **Settings → Display**.
5. Click **… → Translate once** or press **Ctrl+Shift+T** to translate any selection. **Resume translation** returns to the running subtitle session.

Copy and edit actions appear beside the result. Expand **Original · English** to read the source or select a word to save it. Open **… → Dictionary** to search and review saved words.

OCR runs locally with a bundled English model; translation requires internet access. Screen capture is designed for the primary monitor, and recognition quality depends on text size, contrast and background. Live game/video playback and Windows display scaling still require manual validation.

For games, start with a tight rectangle around both subtitle lines on the primary display. The Windows helper reads that rectangle on demand. If a game gives a black or frozen image, try borderless windowed mode. To use the Electron capture path for comparison, set `$env:OCR_CAPTURE = 'electron'` in PowerShell before launching the app from that shell. Close the running instance first. Remove the override with `Remove-Item Env:OCR_CAPTURE`.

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

`npm run build` creates the portable executable in `dist/` and runs verification first. Run `npm run verify` to check changes. See the [contributing rules](AGENTS.md) for development guidance.

## License

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.txt)
