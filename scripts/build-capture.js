'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

if (process.platform === 'win32') {
  const root = path.resolve(__dirname, '..');
  const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  fs.mkdirSync(path.join(root, 'out'), { recursive: true });
  const args = ['/nologo', '/optimize+', '/platform:x64', '/reference:System.Drawing.dll',
    '/out:' + path.join('out', 'RegionCapture.exe'), path.join('native', 'RegionCapture.cs')];
  execFileSync(compiler, args, { cwd: root, windowsHide: true, stdio: 'inherit' });
}
