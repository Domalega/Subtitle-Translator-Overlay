'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { build } = require('../package.json');
const assets = 'artifacts/runtime/english-reader';

module.exports = {
  ...build,
  extraResources: [...build.extraResources, { from: assets + '/runtime', to: 'runtime' }, {from:'artifacts/runtime/voice',to:'voice'}],
  async afterPack({appOutDir}) {
    // electron-builder skips node_modules inside extraResources. The external
    // ONNX binding resolves its JS dependency outside the application ASAR.
    const common = 'voice/node_modules/onnxruntime-common';
    const resources = path.join(appOutDir,'resources');
    await fs.cp(path.join('artifacts/runtime',common),path.join(resources,common),{recursive:true});
    await fs.access(path.join(resources,common,'dist/cjs/index.js'));
    await fs.access(path.join(resources,'voice/ort/bin/napi-v3/win32/x64/onnxruntime_binding.node'));
  },
  async beforeBuild() {
    for (const file of ['runtime/llama-server.exe', 'runtime/LICENSE-llama.cpp.txt']) {
      await fs.access(path.join(assets, file));
    }
    await fs.access('artifacts/runtime/voice/model_quantized.onnx');
    return true; // Let electron-builder collect and unpack the OCR worker dependencies.
  }
};
