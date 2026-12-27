'use strict';
const { PNG } = require('pngjs');
const { subtitlePixel, isCaptionTint } = require('../../shared/ocr/subtitle-pixel');

function findTextLines(glyphs) {
  const rows = [];
  for (const c of glyphs.sort((a, b) => b.height - a.height)) {
    const center = (c.top + c.bottom) / 2;
    const row = rows.find(l => Math.abs(center - l.center) <= c.height * 0.5);
    if (row) row.glyphs.push(c);
    else rows.push({ center, height: c.height, glyphs: [c] });
  }

  // Two distant highlights at the same height should not frame an entire row.
  const lines = [];
  for (const row of rows) {
    let line;
    for (const c of row.glyphs.sort((a, b) => a.left - b.left)) {
      if (!line || c.left - line.right > row.height * 1.8) {
        line = { left: c.left, right: c.right, top: c.top, bottom: c.bottom, height: c.height, glyphs: [c] };
      } else {
        line.glyphs.push(c);
        if (line.glyphs.length === 2) lines.push(line);
        line.top = Math.min(line.top, c.top);
        line.bottom = Math.max(line.bottom, c.bottom);
        line.right = Math.max(line.right, c.right);
        line.height = Math.max(line.height, c.height);
      }
    }
  }
  // Use the longest run as the reference for small, ambiguous clusters.
  if (lines.length < 2) return lines;
  const main = lines.reduce((a, b) => a.glyphs.length >= b.glyphs.length ? a : b);
  return lines.filter(l => l === main || l.glyphs.length >= 5 || (
    Math.abs(l.top - main.top) <= main.height * 2.4
    && l.height >= main.height * 0.62 && l.height <= main.height * 1.6
  ));
}

// A hard white threshold loses dim words when a brighter one is present.
// Relax it only on a predominantly dark background, never against bright sky.
function darkCaptionBar(data) {
  let dark = 0, peak = 0, background = 0;
  for (let o = 1; o < data.length; o += 4) {
    if (!data[o + 2]) continue;
    const green = data[o];
    if (green <= 65) { dark++; background += green; }
    if (green > peak) peak = green;
  }
  if (dark < data.length / 4 * 0.8 || peak < 100) return null;
  const floor = background / dark;
  return { floor, cutoff: floor + (peak - floor) * 0.48, gain: 255 / (peak - floor) };
}

// Isolate aligned glyphs before OCR. Bright scenery is not text just because it
// passes the colour threshold. Input is Electron's BGRA bitmap; output is opaque
// dark text on white, with a small border for Tesseract's page segmentation.
function prepareSubtitleFrame({ data, width, height, pixelOrder = 'bgra' }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || data?.length !== width * height * 4) throw new Error('Invalid subtitle bitmap');
  const count = width * height;
  const labels = new Int32Array(count);
  const bar = darkCaptionBar(data);
  let foreground = 0, bright = 0;
  for (let p = 0; p < count; p++) {
    const o = p * 4, r = data[o + (pixelOrder === 'bgra' ? 2 : 0)], g = data[o + 1], b = data[o + (pixelOrder === 'bgra' ? 0 : 2)];
    if (!data[o + 3]) continue;
    const level = bar && g >= bar.cutoff && isCaptionTint(r, g, b) ? 1 : subtitlePixel(r, g, b);
    labels[p] = -level;
    if (level) foreground++;
    if (level === 2) bright++;
  }
  // Only prefer the brighter mask when it actually contains a line. A
  // single bright object should not erase a dim caption elsewhere.
  const preferBright = !bar && bright >= 24 && bright < foreground;
  let detected = detectLines(labels, width, height, preferBright ? bright : foreground, preferBright ? -2 : -1);
  if (preferBright && !detected.textLines.length && foreground - bright >= 24) {
    for (let p = 0; p < count; p++) if (labels[p] > 0) labels[p] = -2;
    detected = detectLines(labels, width, height, foreground, -1);
  }
  // With only a few pixels per letter, thresholding breaks stems into
  // separate blobs. Keep the original edge intensities for small captions.
  if (bar && count <= 400000 && detected.textLines.length &&
      detected.textLines.every(line => line.height <= 13)) {
    const gray = Buffer.alloc(count, 255);
    for (let p = 0; p < count; p++) {
      const o = p * 4;
      if (data[o + 3]) gray[p] = 255 - Math.max(0, Math.round((data[o + 1] - bar.floor) * bar.gain));
    }
    return { empty: false, image: resizeMask(gray, width, height, 3) };
  }
  return renderMask(labels, width, height, detected);
}

// Negative labels denote unvisited pixels, positive labels identify components.
function detectLines(labels, width, height, foreground, threshold) {
  const queue = new Int32Array(foreground);
  const components = [];
  for (let p = 0; p < labels.length; p++) {
    if (labels[p] > threshold) continue;
    const id = components.length + 1;
    let head = 0, tail = 1, left = width, right = 0, top = height, bottom = 0;
    queue[0] = p; labels[p] = id;
    while (head < tail) {
      const at = queue[head++], x = at % width, y = Math.floor(at / width);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (labels[next] <= threshold) { labels[next] = id; queue[tail++] = next; }
      }
    }
    components.push({ id, left, right, top, bottom, width: right - left + 1, height: bottom - top + 1, pixels: tail });
  }
  // A tight horizontal selection may touch the first or last letter.
  const interior = components.filter(c => c.top > 0 && c.bottom < height - 1);
  const plausible = interior.filter(c => c.height >= 6 && c.width <= c.height * 2.5 && c.pixels >= 8);
  const heights = plausible.map(c => c.height).sort((a, b) => a - b);
  const typicalHeight = heights[Math.floor(heights.length / 2)] || 0;
  const glyphs = plausible.filter(c => c.height >= typicalHeight * 0.55 && c.height <= typicalHeight * 1.9);
  return { components, textLines: findTextLines(glyphs) };
}

function renderMask(labels, width, height, { components, textLines }) {
  // If geometry is inconclusive, preserve the original threshold mask. This
  // keeps isolated characters and unusual fonts instead of silently erasing them.
  const kept = new Set(textLines.length ? components.filter(c => textLines.some(l => {
    if (c.left < l.left - l.height * 0.3 || c.right > l.right + l.height * 0.75) return false;
    const center = (c.top + c.bottom) / 2;
    if (center >= l.top && center <= l.bottom + l.height * 0.1 && c.height <= l.height * 1.9) return true;
    // Dots/accents above lowercase stems; do not retain detached scenery below.
    return c.bottom < l.top && l.top - c.bottom <= l.height * 0.35 && c.height < l.height * 0.5 && l.glyphs.some(g => c.left <= g.right && c.right >= g.left);
  })).map(c => c.id) : components.map(c => c.id));
  const selected = components.filter(c => kept.has(c.id));
  const bounds = selected.reduce((b, c) => ({ left: Math.min(b.left, c.left), top: Math.min(b.top, c.top), right: Math.max(b.right, c.right), bottom: Math.max(b.bottom, c.bottom) }), { left: width, top: height, right: -1, bottom: -1 });
  const { left, top, right, bottom } = selected.length ? bounds : { left: 0, top: 0, right: width - 1, bottom: height - 1 };
  const border = 10;
  const maskWidth = right - left + 1 + border * 2, maskHeight = bottom - top + 1 + border * 2;
  const mask = Buffer.alloc(maskWidth * maskHeight, 255);
  if (!components.length) return { empty: true, image: grayscalePng(mask, maskWidth, maskHeight) };
  const keepLabel = new Uint8Array(components.length + 1);
  for (const id of kept) keepLabel[id] = 1;
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const id = labels[y * width + x];
    if (id > 0 && keepLabel[id]) mask[(y - top + border) * maskWidth + x - left + border] = 0;
  }
  // Normalize detected letter height, not the full screenshot dimensions. Large
  // screen fonts can be as troublesome to the LSTM as very small characters.
  const lineHeight = textLines.length ? Math.max(...textLines.map(l => l.height)) : 30;
  const scale = lineHeight >= 24 && lineHeight <= 36 ? 1 : Math.max(0.5, Math.min(3, 30 / lineHeight));
  return { empty: false, image: resizeMask(mask, maskWidth, maskHeight, scale) };
}

function resizeMask(mask, maskWidth, maskHeight, scale) {
  if (scale === 1) return grayscalePng(mask, maskWidth, maskHeight);
  const w = Math.max(1, Math.round(maskWidth * scale)), h = Math.max(1, Math.round(maskHeight * scale));
  const resized = Buffer.allocUnsafe(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(maskHeight - 1, y / scale), iy = Math.floor(sy), fy = sy - iy;
    const row = iy * maskWidth, next = Math.min(iy + 1, maskHeight - 1) * maskWidth;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(maskWidth - 1, x / scale), ix = Math.floor(sx), fx = sx - ix;
      const nx = Math.min(ix + 1, maskWidth - 1);
      resized[y * w + x] = Math.round(mask[row + ix] * (1 - fx) * (1 - fy) + mask[row + nx] * fx * (1 - fy)
        + mask[next + ix] * (1 - fx) * fy + mask[next + nx] * fx * fy);
    }
  }
  return grayscalePng(resized, w, h);
}

function grayscalePng(data, width, height) {
  // The mask is opaque grayscale. Skip per-row filter selection and RGBA expansion.
  return PNG.sync.write({ data, width, height }, { inputColorType: 0, colorType: 0, filterType: 0, deflateLevel: 1 });
}

function prepareSubtitleImage(bitmap) {
  return prepareSubtitleFrame(bitmap).image;
}
module.exports = { prepareSubtitleImage, prepareSubtitleFrame };
