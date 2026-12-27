'use strict';

// All geometry stays in window-local DIP until main maps it to the capture.
function createAreaPicker({ hint, instruction, confirm, cancel, subtitles = false }) {
  const box = document.getElementById('selection');
  const label = document.createElement('span');
  label.className = 'dimensions';
  box.append(label);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));
  let width = Math.round(innerWidth * (subtitles ? 0.62 : 0.3));
  let height = Math.round(innerHeight * (subtitles ? 0.115 : 0.09));
  let area, anchor, touched = false, saving = false;

  const sample = document.createElement('div');
  sample.className = 'previewText';
  sample.hidden = true;
  document.body.append(sample);
  let previewTimer, sequence = 0, fixed = false;
  function schedulePreview(moveWindow = false) {
    clearTimeout(previewTimer);
    const id = ++sequence;
    const run = async () => {
      if (saving || anchor || id !== sequence) return;
      const result = await window.overlayApi.previewArea({ ...area }, moveWindow).catch(() => null);
      moveWindow = false;
      if (id !== sequence || saving || anchor || !result) return;
      const ru = document.documentElement.lang === 'ru';
      const hint = result.overlap === 'move' ? (ru ? 'M — сдвинуть окно переводчика' : 'M — move translator away')
        : result.overlap ? (ru ? 'Окно перекрывает текст' : 'Window overlaps text') : '';
      sample.textContent = [hint, result.text].filter(Boolean).join(' · ') ||
        (result.text === '' ? (ru ? 'Текст пока не виден' : 'No text yet') : '');
      sample.hidden = !sample.textContent;
      sample.classList.toggle('below', area.y < innerHeight / 2);
      previewTimer = setTimeout(run, 900);
    };
    sample.hidden = true;
    previewTimer = setTimeout(run, moveWindow ? 0 : 320);
  }

  function paint(rect) {
    schedulePreview();
    area = rect;
    box.style.display = 'block';
    box.style.left = rect.x + 'px';
    box.style.top = rect.y + 'px';
    box.style.width = rect.width + 'px';
    box.style.height = rect.height + 'px';
    box.classList.toggle('labelBelow', rect.y < 32);
    label.textContent = rect.width + ' × ' + rect.height;
    const bar = document.querySelector('.hint');
    if (subtitles) bar.classList.toggle('below', rect.y < bar.offsetHeight + 36 && rect.y + rect.height < innerHeight - 100);
  }

  function preview(x, y) {
    width = clamp(width, 20, innerWidth);
    height = clamp(height, 20, innerHeight);
    paint({ x: clamp(x - width / 2, 0, innerWidth - width),
      y: clamp(y - height / 2, 0, innerHeight - height), width, height });
  }

  function move(x, y) {
    touched = true;
    const message = hint();
    if (instruction.textContent !== message) instruction.textContent = message;
    if (!anchor || Math.max(Math.abs(anchor.x - x), Math.abs(anchor.y - y)) <= 3) {
      preview(x, y);
      return;
    }
    x = clamp(x, 0, innerWidth);
    y = clamp(y, 0, innerHeight);
    paint({ x: Math.min(anchor.x, x), y: Math.min(anchor.y, y),
      width: Math.abs(x - anchor.x), height: Math.abs(y - anchor.y) });
  }

  async function submit() {
    if (saving || anchor) return;
    if (area.width < 20 || area.height < 20) {
      instruction.textContent = window.I18n.t('this.area.is.too.small.drag.a.larger.area.or.press.escape.to.canc');
      box.style.display = 'none';
      return;
    }
    saving = true;
    clearTimeout(previewTimer);
    try {
      if (await confirm({ ...area }) === null) throw new Error('Invalid area');
    } catch (error) {
      saving = false;
      instruction.textContent = window.I18n.t('could.not.select.area') + error.message;
    }
  }

  preview(innerWidth / 2, innerHeight * (subtitles ? 0.85 : 0.5));
  instruction.textContent = hint();
  window.overlayApi.getUiSettings().then(settings => {
    window.applyInterfaceLocale(settings.locale);
    instruction.textContent = hint();
    const saved = settings.ocrArea;
    if (!subtitles || touched || !saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return;
    width = saved.width;
    height = saved.height;
    preview(saved.x + width / 2, saved.y + height / 2);
  }).catch(() => {});

  window.addEventListener('mousedown', event => {
    if (saving || event.button !== 0 || event.target.closest?.('.modes')) return;
    if (fixed) { submit(); return; }
    anchor = { x: event.clientX, y: event.clientY };
    move(anchor.x, anchor.y);
  });
  window.addEventListener('mousemove', event => {
    if (!saving && !fixed && (anchor || !event.target.closest?.('.captureTools'))) move(event.clientX, event.clientY);
  });
  window.addEventListener('mouseup', event => {
    if (!anchor || event.button !== 0) return;
    move(event.clientX, event.clientY);
    anchor = null;
    if (event.ctrlKey && area.width >= 20 && area.height >= 20) {
      fixed = true;
      width = area.width;
      height = area.height;
      schedulePreview();
      return;
    }
    submit();
  });
  window.addEventListener('wheel', event => {
    if (saving || anchor) return;
    event.preventDefault();
    touched = true;
    const delta = -Math.sign(event.deltaY || event.deltaX);
    if (event.shiftKey || event.deltaX) width += delta * 40;
    else height += delta * 10;
    preview(area.x + area.width / 2, area.y + area.height / 2);
  }, { passive: false });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') { clearTimeout(previewTimer); sequence++; cancel(); return; }
    if (saving || anchor || event.target.closest?.('button')) return;
    if (event.key === 'Enter') { submit(); return; }
    if (event.code === 'KeyM') { schedulePreview(true); return; }
    if (event.code === 'Space') { event.preventDefault(); fixed = !fixed; return; }
    const step = event.shiftKey ? 10 : 1;
    const shift = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (shift) {
      touched = true;
      preview(area.x + area.width / 2 + shift[0], area.y + area.height / 2 + shift[1]);
    }
  });
}

if (!document.querySelector('.modes')) createAreaPicker({
  subtitles: true,
  instruction: document.querySelector('.hint'),
  hint: () => window.I18n.t('drag.around.the.original.english.subtitles.escape.cancels'),
  confirm: area => window.overlayApi.completeOcrArea(area),
  cancel: () => window.overlayApi.cancelOcrArea()
});
