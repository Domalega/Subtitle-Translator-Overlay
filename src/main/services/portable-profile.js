'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Populate an empty portable profile in one rename. A failed migration can be
// retried without modifying the old profile or replacing a populated one.
function prepareProfile(folder, legacy) {
  const target = path.join(folder, 'data');
  if (fs.existsSync(target) && fs.readdirSync(target).length) {
    fs.accessSync(target, fs.constants.W_OK);
    return target;
  }
  const temporary = fs.mkdtempSync(path.join(folder, '.profile-'));
  try {
    for (const name of ['ui-settings.json', 'game-settings.json', 'dictionary.json', 'progress.json', 'Local Storage']) {
      const file = path.join(legacy, name);
      if (fs.existsSync(file)) fs.cpSync(file, path.join(temporary, name), {
        recursive: true, filter: source => path.basename(source) !== 'LOCK' && !fs.lstatSync(source).isSymbolicLink()
      });
    }
    fs.writeFileSync(path.join(temporary, 'profile.json'), '{"version":1}\n');
    if (fs.existsSync(target)) fs.rmdirSync(target); // empty directories only
    fs.renameSync(temporary, target);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
  return target;
}
module.exports = { prepareProfile };
