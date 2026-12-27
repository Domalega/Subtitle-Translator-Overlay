'use strict';

// Sample light strokes against a darker neighbour. Hover colour changes and
// motion in dark parts of the scene should not require another OCR pass.
function sampleDialogue({ data, width, height }) {
  const step = Math.max(2, Math.ceil(Math.sqrt(width * height / 160000)));
  const samples = new Uint8Array(Math.ceil(width / step) * Math.ceil(height / step));
  const offset = Math.max(3, step) * 4;
  let index = 0, count = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = offset / 4; x < width; x += step) {
      const p = (y * width + x) * 4 + 1;
      const contrast = data[p] - data[p - offset];
      // The middle band absorbs small changes in antialiased edge brightness.
      const stroke = data[p] >= 115 && contrast >= 55 ? 2 : data[p] >= 78 && contrast >= 20 ? 1 : 0;
      samples[index++] = stroke;
      if (stroke === 2) count++;
    }
  }
  return { samples, count, width, height };
}

function sameDialogue(a, b) {
  if (!a || a.width !== b.width || a.height !== b.height) return false;
  const limit = Math.max(8, Math.min(18, Math.ceil(Math.min(a.count, b.count) * 0.007)));
  let changed = 0;
  for (let i = 0; i < a.samples.length; i++) {
    if (Math.abs(a.samples[i] - b.samples[i]) === 2 && ++changed > limit) return false;
  }
  return true;
}

class DialogueWatcher {
  constructor({ capture, read, clear, report, interval = 350 }) {
    Object.assign(this, { capture, read, clear, report, interval });
    this.revision = 0;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  schedule(delay) {
    if (this.stopped) return;
    this.timer = setTimeout(() => this.poll(), delay);
    this.timer.unref?.();
  }

  async poll() {
    if (this.stopped) return;
    let bitmap;
    try {
      bitmap = await this.capture();
    } catch (error) {
      if (this.stopped) return;
      this.revision++;
      this.last = null;
      this.clear();
      this.report(error);
      this.schedule(1500);
      return;
    }
    if (this.stopped) return;
    const frame = sampleDialogue(bitmap);
    const first = !this.last;
    const changed = !sameDialogue(this.last, frame);
    if (changed) {
      this.last = frame;
      this.revision++;
      this.pending = true;
      this.retryAt = 0;
      if (!first) this.clear();
    }

    // Keep observing while the provider replies, with at most one read in
    // flight. Later changes invalidate both OCR and network results.
    this.schedule(this.interval);
    if (!this.pending || this.busy || Date.now() < this.retryAt) return;
    if (!first && changed) return;
    this.pending = false;
    if (!first && frame.count < 8) return;
    this.busy = true;
    const revision = this.revision;
    const current = () => !this.stopped && revision === this.revision;
    try {
      await this.read(bitmap, current);
    } catch (error) {
      if (current()) {
        this.report(error);
        this.pending = true;
        this.retryAt = Date.now() + 2000;
      }
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { DialogueWatcher, sampleDialogue, sameDialogue };
