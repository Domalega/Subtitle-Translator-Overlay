'use strict';
const { spawn } = require('node:child_process');

// The helper accepts six little-endian ints, then one byte per repeat (1)
// or reconfiguration (0 + new bounds). Each reply is exactly one BGRA crop.
class RegionCapture {
  constructor(executable, { launch = spawn, timeoutMs = 1500, idleMs = 2000 } = {}) {
    Object.assign(this, { executable, launch, timeoutMs, idleMs });
  }

  start() {
    const child = this.launch(this.executable, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.child = child;
    const fail = () => {
      if (this.child === child) this.close();
    };
    child.on('error', fail);
    child.on('exit', fail);
    child.stdin.on('error', fail);
    child.stdout.on('error', fail);
    child.stdout.on('data', chunk => {
      if (this.child !== child) return;
      const request = this.pending;
      if (!request || request.offset + chunk.length > request.data.length) return fail();
      request.data.set(chunk, request.offset);
      request.offset += chunk.length;
      if (request.offset !== request.data.length) return;
      this.pending = null;
      clearTimeout(this.timer);
      this.timer = setTimeout(fail, this.idleMs);
      request.resolve(request.data);
    });
  }

  async read(bounds, screenSize) {
    const { x, y, width, height } = bounds;
    const fields = [x, y, width, height, screenSize.width, screenSize.height];
    if (this.pending || Date.now() < this.retryAt || !fields.every(Number.isSafeInteger) ||
        x < 0 || y < 0 || width < 1 || height < 1 || x + width > screenSize.width ||
        y + height > screenSize.height || width * height > 16777216) return null;
    try {
      if (!this.child) this.start();
      const header = Buffer.alloc(24);
      fields.forEach((value, i) => header.writeInt32LE(value, i * 4));
      const command = !this.header ? header : this.header.equals(header)
        ? Buffer.from([1]) : Buffer.concat([Buffer.from([0]), header]);
      this.header = header;
      clearTimeout(this.timer);
      return await new Promise(resolve => {
        this.pending = { data: Buffer.allocUnsafeSlow(width * height * 4), offset: 0, resolve };
        this.timer = setTimeout(() => this.close(), this.timeoutMs);
        this.child.stdin.write(command);
      });
    } catch {
      this.close();
      this.retryAt = Date.now() + 30000;
      return null;
    }
  }

  close() {
    clearTimeout(this.timer);
    const child = this.child;
    this.child = this.header = null;
    if (this.pending) {
      this.retryAt = Date.now() + 30000;
      this.pending.resolve(null);
      this.pending = null;
    }
    child?.kill();
  }
}

module.exports = { RegionCapture };
