# OCR performance baseline — 2026-09-13

Run `node scripts/benchmark-ocr.js` for the three repository fixtures, or `node scripts/benchmark-ocr.js "path/to/source.png"` for a saved diagnostic crop. The tool is offline and does not upload images or translations. It initializes one worker, warms up each image once, then measures five sequential repetitions. Fixture runs also assert the expected text on every repetition.

Machine: Ryzen 7 7800X3D; Node v24.18.0. Times are milliseconds. These are a current baseline, not a before/after speedup claim.

| Sample | Preparation median | OCR median | OCR maximum | Confidence |
| --- | ---: | ---: | ---: | ---: |
| subtitle.png | 2.5 | 17.5 | 19.1 | 96 |
| subtitle-noisy.png | 6.3 | 22.9 | 23.8 | 95 |
| subtitle-two-lines.png | 5.1 | 24.5 | 26 | 94 |
| Saved real crop, 1327 × 176 | 6.3 | 23.3 | 23.9 | 95 |

The real crop was the existing 2026-09-08 diagnostic image. Its text was recognized as expected. The report also emits worker initialization time, process CPU time summed over five iterations, and process RSS. CPU time is not a percentage; RSS is not whole-application memory. Fixture worker initialization took 343.3 ms in this run. Five repetitions establish a small baseline, not a statistical performance guarantee.

## Windows desktop comparison — 2026-12-19

Ryzen 7 7800X3D, Radeon RX 7800 XT, primary monitor 2560 × 1440 at 165 Hz, scale 100%. A local Electron probe alternated desktopCapturer and the region helper on a 1536 × 187 strip at (512, 1080), with three warm-ups followed by 22 timed iterations. The following times are milliseconds. They exclude Tesseract, translation, display and polling delays.

| Work | Original median | Region path median | Original p95 | Region path p95 |
| --- | ---: | ---: | ---: | ---: |
| Capture | 171.90 | 7.92 | 193.51 | 10.35 |
| Capture through preparation of a changed frame | 261.36 | 22.24 | 291.70 | 25.54 |

The original path encoded the source PNG on each changed frame. The new path defers this until a diagnostic save. Consecutive desktop reads differed in pixel values, so the timing comparison includes some scene variation. With identical bitmap inputs, all 25 decoded preprocessing masks matched the original implementation pixel for pixel. On a static window displaying the white and two-line yellow fixtures, direct capture matched the source BGRA bytes on first and repeated reads. The offline OCR benchmark retained all three expected sentences. These checks do not measure gameplay FPS, frame pacing, exclusive fullscreen capture or HDR.

An isolated source-mode Electron run exercised Start, real primary-screen capture of an opaque fixture window, Tesseract, the English passthrough target, panel output and Stop. All seven reads matched the fixture. The panel showed the expected sentence, five unchanged frames were skipped and the capture count stopped increasing. This probe disabled background timer throttling on the offscreen test panel. A separate mouse-transparent test window was missed in the integrated probe. For layered surfaces or incompatible games, use the Electron override in the README.

A separate replay used ten frames per fixture with changing dark backgrounds, keeping each fixture at its original dimensions and preserving bright pixels. All 30 readings matched the expected sentences, with three Tesseract calls and 27 reuses. The reuse rate depends on the exact mask and will vary with scenery. Extending those same crops to 1500 × 200 moved bright edge noise into the interior of the noisy sample and introduced extra letters. The decoded old and new masks also matched for those larger crops. Keep the selection close to the subtitles.

## Live playback still pending

Requested example: [YouTube, starting at 43 seconds](https://www.youtube.com/watch?v=DZP5ZL-JxSQ&t=43s). The in-app browser failed with ERR_NAME_NOT_RESOLVED; Windows browser automation stopped because it could not reliably establish the active URL. No live capture/translation latency or playback CPU result was collected. Network and VPN settings were not changed.

For acceptance, play the same fragment with English subtitles, record screen resolution/DPI and OCR area, and measure capture, preprocessing, OCR, network translation and displayed-result latency separately. Compare a paused frame and continuous playback; record CPU/memory and missed or duplicated subtitles. Use existing Developer diagnostics and OCR_DEBUG logging. Do not infer end-to-end latency from this offline benchmark or tune polling thresholds from these measurements alone.
