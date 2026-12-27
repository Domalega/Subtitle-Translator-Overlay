'use strict';

function label(className, text) {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

function drawDialogue(rows, position = 'above') {
  document.body.dataset.position = position;
  const main = document.querySelector('main');
  main.replaceChildren();
  for (const row of rows) {
    const line = document.createElement('div');
    line.className = row.number ? 'row choice' : 'row';
    if (row.number) line.append(label('number', row.number));
    const body = label('body', '');
    if (row.speaker) body.append(label('speaker', row.speaker), ' — ');
    if (row.tag) body.append(label('tag', row.tag), ' ');
    const primary = row.reading || row.translation || row.text;
    body.append(row.action ? '*' + primary + '*' : primary);
    if (row.reading && row.translation) body.append(label('original', row.translation));
    if (position === 'paired' && primary !== row.text) body.append(label('original', row.text));
    line.append(body);
    main.append(line);
  }

  // Let short replies use their natural height. Shrink the whole list together
  // only when the translated dialogue needs more space than the free margin.
  let size = Math.max(16, Math.min(24, Math.round(innerWidth / 68)));
  main.style.fontSize = size + 'px';
  main.style.transform = '';
  while (main.offsetHeight > innerHeight && size > 12) {
    size--;
    main.style.fontSize = size + 'px';
  }
  if (main.offsetHeight > innerHeight) {
    main.style.transform = 'scale(' + innerHeight / main.offsetHeight + ')';
  }
}

window.overlayApi.onDialogueResult(drawDialogue);
