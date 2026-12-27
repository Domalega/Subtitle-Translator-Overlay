# OCR fixtures

These PNGs are synthetic text drawn locally with System.Drawing, not captures of user screens or YouTube videos.

| File | Purpose | Expected text after preprocessing |
| --- | --- | --- |
| `subtitle.png` | Basic white caption and worker smoke checks | `Hello world. This is a subtitle.` |
| `subtitle-noisy.png` | Bright background blobs next to a white caption | `Okay guys, so we're in Vietnam and` |
| `subtitle-two-lines.png` | Two yellow lines, punctuation, negation and a digit | `Wait! Don't go. There are 2 doors.` |

Both source and packaged checks also place `subtitle-noisy.png` inside a 1500 × 200 crop. The caption must remain identical when the bright shapes no longer touch the crop boundary. Unit tests cover tight horizontal edges, dim text, bright sky, short second lines and the appearance and disappearance of small captions.

`test/helpers/subtitle-cases.js` derives six more cases each from the white and two-line yellow images. It tests 60% brightness, mixed brightness, 3× downsampling, 2× downsampling, and 2× downsampling with dim or mixed lighting. Mixed lighting darkens part of the white line or the entire second yellow line to 76%. Each case must reproduce the complete original sentence. These 12 variants and four original cases share three images and do not estimate general accuracy.

Run `npm run test:ocr` from the repository root after `npm ci`. The offline smoke test checks recognized sentences after production preprocessing using the bundled English model. It also checks worker reuse and recovery from invalid image input; decoding errors in that deliberate failure case are expected if the overall check passes.

The separate `test/integration/packaged-ocr-smoke.js` checks the packaged runtime and resources. Synthetic results do not establish accuracy on arbitrary gameplay or video backgrounds.

When adding a regression, keep the fixture synthetic when possible, state the exact expected text, and add an assertion in the relevant test. Do not weaken existing expected text merely to accommodate a regression. Local private captures can be replayed using the [sample diagnostic command](../../docs/reports/ocr-quality-0.2.2.md) without adding them to Git.

The seven additional reader fixtures are generated with `test/fixtures/generate-reader.ps1`. The real OCR and quality filter must reject blank, clock, HUD and Russian menu frames. They must accept “No!”, “Take the second path.” and “1. Wait for me. 2. Open the door.”. Both source and packaged checks use these expectations.
