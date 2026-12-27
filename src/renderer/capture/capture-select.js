'use strict';
const params = new URLSearchParams(location.search);
const instruction = document.getElementById('instruction');
let dialogue = params.get('dialogue') === '1';

function hint() {
  const key = params.get('shortcut') === '1' ? 'capture.dialogue.hint' : 'capture.dialogue.fallback';
  return window.I18n.t(dialogue ? key : 'drag.around.the.text.you.want.to.translate.escape.cancels');
}

function selectMode(enabled) {
  dialogue = enabled;
  document.getElementById('dialogue').setAttribute('aria-pressed', String(dialogue));
  document.getElementById('text').setAttribute('aria-pressed', String(!dialogue));
  instruction.textContent = hint();
}

document.querySelector('.modes').addEventListener('click', event => {
  if (event.target.matches('button')) {
    selectMode(event.target.id === 'dialogue');
    event.target.blur();
  }
});
window.addEventListener('keydown', event => {
  if (event.code === 'KeyD' && !event.repeat && !event.ctrlKey) selectMode(!dialogue);
});
selectMode(dialogue);
createAreaPicker({
  hint, instruction,
  confirm: area => window.overlayApi.completeCaptureTranslate(dialogue ? { ...area, dialogue: true } : area),
  cancel: () => window.overlayApi.cancelCaptureTranslate()
});
