'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file));
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const pkg = JSON.parse(read('package.json'));
const sources = JSON.parse(read('scripts/license-sources.json'));
assert.equal(pkg.license, 'MIT');
assert.match(read('LICENSE').toString(), /Copyright \(c\) 2026 Domalega/);
const notices = read('THIRD_PARTY_NOTICES.txt').toString();
const sections = notices.split(/^===== (.+) =====\n/m);
assert.equal(sections.length, 1 + sources.length * 2);
for (const [index, entry] of sources.entries()) {
  assert.equal(sections[2 * index + 1], entry.file);
  assert.equal(digest(sections[2 * index + 2].slice(0, index === sources.length - 1 ? -1 : -2)), entry.sha256, entry.file + ': notice changed');
}
for (const name of ['tesseract.js', 'tesseract.js-core']) {
  const dependency = JSON.parse(read('node_modules/' + name + '/package.json'));
  assert.ok(notices.toLowerCase().includes(name + ' ' + dependency.version), name + ': update notices when upgrading');
}
const model = read('resources/ocr/eng.traineddata');
assert.equal(model.length, 4113088);
assert.equal(digest(model), '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2', 'Reverify model provenance after replacement');
const required = new Map([
  ['LICENSE', 'LICENSE'], ['THIRD_PARTY_NOTICES.txt', 'THIRD_PARTY_NOTICES.txt'],
  ['resources/ocr/README.md', 'ocr-model-README.md'],
  ['resources/ocr/eng.traineddata', 'eng.traineddata']
]);
for (const [from, to] of required) {
  assert.ok(pkg.build.extraResources.some(item => item.from === from && item.to === to), from + ': missing packaging rule');
}
if (process.argv.includes('--dist')) {
  const distribution = path.join(root, pkg.build.directories.output, 'win-unpacked');
  for (const [from, to] of required) {
    const target = path.join(distribution, 'resources', to);
    assert.equal(digest(fs.readFileSync(target)), digest(read(from)), from + ': missing or stale in build');
  }
  assert.ok(!fs.existsSync(path.join(distribution, 'resources/licenses')));
  for (const item of ['model_quantized.onnx','tokenizer.json','gb_gold.json','us_gold.json','gb_silver.json','us_silver.json',
    'bf_emma.bin','bm_george.bin','af_heart.bin','am_michael.bin','ort/bin/napi-v3/win32/x64/onnxruntime_binding.node',
    'node_modules/onnxruntime-common/dist/cjs/index.js','licenses/ONNX-MIT.txt','licenses/ONNX-ThirdPartyNotices.txt',
    'licenses/Misaki-Kokoro-Apache-2.0.txt']) {
    assert.equal(digest(fs.readFileSync(path.join(distribution,'resources/voice',item))),digest(read('artifacts/runtime/voice/'+item)),item);
  }
  for (const file of ['LICENSE.electron.txt', 'LICENSES.chromium.html']) {
    assert.ok(fs.statSync(path.join(distribution, file)).size > 0, file);
  }
}
console.log('License documents, model provenance and packaging rules verified' + (process.argv.includes('--dist') ? ' against built distribution.' : '.'));
