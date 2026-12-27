'use strict';

const { PNG } = require('pngjs');
const { hasOcrNoise } = require('../../shared/ocr/text-utils');

// Preserve pale brown answers and gold names, including the fine strokes of
// serif fonts that disappear under the subtitle brightness threshold.
function prepareDialogue({ data, width, height }) {
  const scale = width * height <= 2000000 ? 2 : 1;
  const stride = width * scale;
  const gray = Buffer.allocUnsafe(width * height);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = Math.round(data[p + 2] * 0.35 + data[p + 1] * 0.55 + data[p] * 0.1);
  }
  const pixels = Buffer.allocUnsafe(stride * height * scale);
  const contrast = value => Math.max(0, Math.min(255, 255 - (value - 50) * 2.55));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const out = (y * stride + x) * scale;
      pixels[out] = contrast(gray[i]);
      if (scale === 1) continue;
      const right = x + 1 < width ? i + 1 : i;
      const down = y + 1 < height ? width : 0;
      pixels[out + 1] = contrast((gray[i] + gray[right]) / 2);
      pixels[out + stride] = contrast((gray[i] + gray[i + down]) / 2);
      pixels[out + stride + 1] = contrast((gray[i] + gray[right] + gray[i + down] + gray[right + down]) / 4);
    }
  }
  const imageSize = { width: stride, height: height * scale };
  const image = PNG.sync.write({ data: pixels, ...imageSize },
    { inputColorType: 0, colorType: 0, filterType: 0, deflateLevel: 1 });
  return { image, imageSize };
}

const numberPattern = /^\d{1,2}[.)]$/;
function readLine(words) {
  // A portrait or scroll bar may be recognized on the same baseline. Anchor
  // on a numbered choice or a reliable word, then follow nearby words.
  let start = words.findIndex(w => numberPattern.test(w.text));
  const numbered = start >= 0;
  if (!numbered) start = words.findIndex(w => w.confidence >= 65 && /[a-z]{2}/i.test(w.text));
  if (start < 0) return null;
  const gap = Math.max(12, (words[start].bbox.y1 - words[start].bbox.y0) * 1.8);
  if (!numbered) {
    while (start && words[start - 1].confidence >= 45 &&
      words[start].bbox.x0 - words[start - 1].bbox.x1 < gap) start--;
  }
  let end = start + 1;
  while (end < words.length && words[end].bbox.x0 - words[end - 1].bbox.x1 < gap) end++;
  const run = words.slice(start, end);
  const text = run.map(w => w.text).join(' ').replace(/[‘’]/g, "'").trim();
  if (!/[a-z]{2}/i.test(text) || hasOcrNoise(text)) return null;
  const boxes = run.map(w => w.bbox);
  return {
    text, numbered, left: boxes[0].x0, right: boxes.at(-1).x1,
    top: Math.min(...boxes.map(b => b.y0)), bottom: Math.max(...boxes.map(b => b.y1))
  };
}

function dialogueRows({ blocks, imageSize }) {
  const lines = (blocks || []).flatMap(block => block.paragraphs.flatMap(p => p.lines))
    .map(line => readLine(line.words)).filter(Boolean).sort((a, b) => a.top - b.top);
  const groups = [];
  for (const line of lines) {
    const previous = groups.at(-1);
    const height = line.bottom - line.top;
    if (previous && !line.numbered && line.top - previous.bottom < height &&
        line.left >= previous.left - height && !/^.{1,32}\s[-–—]\s/.test(line.text)) {
      previous.text += ' ' + line.text;
      previous.right = Math.max(previous.right, line.right);
      previous.bottom = Math.max(previous.bottom, line.bottom);
    } else {
      groups.push({ ...line, height });
    }
  }
  return groups.map(group => {
    const match = group.numbered
      ? /^(\d+[.)])\s*(\[[^\]]+\])?\s*/.exec(group.text)
      : /^(.{1,32}?)\s+[-–—]\s+/.exec(group.text);
    const content = group.text.slice(match?.[0].length || 0).trim();
    const action = content.startsWith('*') && content.endsWith('*');
    return {
      number: group.numbered ? match?.[1] : '',
      tag: match?.[2] || '',
      speaker: !group.numbered && match ? match[1] : '',
      action, text: action ? content.slice(1, -1).trim() : content,
      left: group.left / imageSize.width, right: group.right / imageSize.width,
      top: group.top / imageSize.height, bottom: group.bottom / imageSize.height,
      height: group.height / imageSize.height
    };
  }).filter(row => row.text);
}

async function translateDialogue(rows, translate) {
  if (!rows.length) return [];
  const batch = await translate(rows.map(row => row.text).join('\n'));
  const lines = batch.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length !== rows.length) {
    // Translation providers can merge line breaks. Never assign a response
    // to the wrong choice. The existing game request scope is serial.
    lines.length = 0;
    for (const row of rows) lines.push(await translate(row.text));
  }
  return rows.map((row, i) => ({ ...row, translation: lines[i] }));
}

function formatDialogue(rows, key) {
  return rows.map(row => {
    const body = row.action ? '*' + row[key] + '*' : row[key];
    return [row.number, row.tag, row.speaker && row.speaker + ' —', body].filter(Boolean).join(' ');
  }).join('\n');
}

function dialoguePlacement(area, display) {
  const { width, height, x, y } = display.bounds;
  const gap = 10;
  const above = area.y - gap;
  const below = height - area.y - area.height - gap;
  const panelWidth = Math.min(width, Math.max(540, area.width));
  const left = Math.max(0, Math.min(width - panelWidth, Math.round(area.x + (area.width - panelWidth) / 2)));
  if (Math.max(above, below) >= Math.min(200, area.height + 40)) {
    const upper = above >= below;
    return {
      position: upper ? 'above' : 'below',
      bounds: { x: x + left, y: y + (upper ? 0 : area.y + area.height + gap),
        width: panelWidth, height: upper ? above : below }
    };
  }
  const right = width - area.x - area.width - gap;
  const side = Math.max(area.x - gap, right);
  if (side >= 400) {
    return { position: 'side', bounds: { x: x + (side === right ? width - right : 0), y, width: side, height } };
  }
  // Large selections leave no usable margin. Include both languages in the panel.
  return { position: 'paired', bounds: { x: x + left, y, width: panelWidth, height } };
}

module.exports = { prepareDialogue, dialogueRows, translateDialogue, formatDialogue, dialoguePlacement };
