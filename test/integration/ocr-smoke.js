'use strict';
const fs = require('node:fs'); const path = require('node:path'); const assert = require('node:assert/strict');
const { createWorker } = require('tesseract.js');
const { PNG } = require('pngjs');
const { subtitleCases, verifyReaderFixtures } = require('../helpers/subtitle-cases');
const { prepareSubtitleImage } = require('../../src/main/services/subtitle-image-preprocessor');
const { OcrWorkerService } = require('../../src/main/services/ocr-worker-service');
async function main() {
  const root = fs.realpathSync(path.resolve(__dirname, '../..'));
  let creations = 0;
  const service = new OcrWorkerService({ createWorker: (language, oem, options) => {
    creations++;
    return createWorker(language, oem, { ...options, langPath: path.join(root, 'resources', 'ocr'), gzip: false, cacheMethod: 'none' });
  } });
  try {
    const image = fs.readFileSync(path.join(root, 'test/fixtures/subtitle.png'));
    const results = await Promise.all([service.recognize(image), service.recognize(image)]);
    for (const result of results) {
      assert.match(result.data.text, /Hello world[.!]? This is a subtitle[.!]?/i);
      assert.ok(result.data.confidence > 60);
    }
    await assert.rejects(service.recognize(Buffer.from('invalid image')));
    assert.match((await service.recognize(image)).data.text, /Hello world/i);
    const source = root;
    await verifyReaderFixtures(PNG, service,
      require(path.join(source, 'src/main/services/subtitle-image-preprocessor')).prepareSubtitleFrame,
      require(path.join(source, 'src/shared/ocr/text-utils')));
    for (const { input, fixture, expected } of subtitleCases(PNG)) {
      const prepared = prepareSubtitleImage({ ...input, pixelOrder: 'rgba' });
      const result = await service.recognize(prepared);
      assert.equal(result.data.text.trim().replace(/\s+/g, ' '), expected, fixture);
    }
    assert.equal(creations, 1);
    console.log('Offline Tesseract smoke passed: real image, local model, queued recognition, invalid-image recovery, one worker.');
  } finally { await service.dispose(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
