'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { mainHarness } = require('../../helpers/main-harness');
const { prepareProfile } = require('../../../src/main/services/portable-profile');
const { StudyProgress } = require('../../../src/main/services/study-progress');
const { validate } = require('../../../src/main/services/english-reader');

test('portable migration imports settings, terms, level and RU once, without private captures', t => {
  const { folder } = mainHarness(t);
  const target = path.join(folder, 'English app');
  fs.mkdirSync(path.join(target, 'data'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'Local Storage'));
  fs.writeFileSync(path.join(folder, 'Local Storage', 'test'), 'lesson-level A1 ru off');
  fs.writeFileSync(path.join(folder, 'screen.png'), 'ignore this');
  fs.writeFileSync(path.join(folder, 'dictionary.json'), '[]');
  fs.writeFileSync(path.join(folder, 'ui-settings.json'), '{"ocrArea":{"width":500}}');
  const data = prepareProfile(target, folder);
  assert.equal(fs.readFileSync(path.join(data,'Local Storage/test'), 'utf8'), 'lesson-level A1 ru off');
  assert.equal(fs.existsSync(path.join(data,'screen.png')), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data,'ui-settings.json'))).ocrArea.width,500);
  fs.writeFileSync(path.join(data,'dictionary.json'), '[1]');
  prepareProfile(target, folder);
  assert.equal(fs.readFileSync(path.join(data,'dictionary.json'),'utf8'), '[1]');
  assert.equal(fs.readFileSync(path.join(folder,'dictionary.json'),'utf8'), '[]');
});

test('grade intervals survive restart, early reviews cannot skip stages, mistakes return first', async t => {
  const { folder } = mainHarness(t);
  const study = () => new StudyProgress(() => path.join(folder, 'progress.json'));
  let now = new Date(2026, 4, 5, 12).getTime();
  const entry = { english: 'Look after', example: 'Look after her.' };
  for (const days of [1,3,7,14]) {
    const item = await study().grade(entry, true, now);
    const due = new Date(now);
    due.setDate(due.getDate()+days);
    assert.equal(item.due,due.getTime());
    assert.equal((await study().grade(entry,true,now)).stage,item.stage);
    now = item.due;
  }
  await study().grade(entry,false,now);
  const [card] = await study().list([],true);
  assert.equal(card.progress.stage,0);
  assert.equal(card.progress.errors,1);
  assert.equal(card.progress.due,now);
  await study().remove(entry);
  assert.deepEqual(await study().list([],true),[]);
});

test('offline game capture keeps English locally until RU requested',async t=>{
  let count=0;
  const h=mainHarness(t,{fetch:async()=>{ count++; return {ok:true,json:async()=>[[['Привет']]]}; }});
  await h.invoke('dialogue-reading','','',false);
  assert.equal(await h.invoke('translate','Hello world','screen-ocr'),'');
  await h.invoke('start-capture-translate','text');
  await h.invoke('complete-capture-translate',{x:0,y:500,width:700,height:80});
  assert.equal(h.windows[0].messages.at(-1)[1].original,'Hello world');
  assert.equal(h.windows[0].messages.at(-1)[1].translation,'');
  assert.equal(count,0);
  await h.invoke('dialogue-reading','','',true);
  assert.equal(await h.invoke('translate-current','Hello world'),'Привет');
  assert.equal(count,1);
});

test('preview respects window overlap, moves only by request and does not commit the selection', async t=>{
  const h=mainHarness(t);
  const area={x:100,y:80,width:300,height:50};
  const display=h.electron.screen.getPrimaryDisplay();
  const avoid=h.evaluate('avoidOverlap');
  assert.equal(avoid(area,display,false),'move');
  assert.equal(h.windows[0].getBounds().y,0);
  h.invoke('select-ocr-area');
  const sender=h.windows.at(-1).webContents;
  const result=await h.handlers.get('preview-area')({sender,senderFrame:sender.mainFrame},area,true);
  assert.equal(result.overlap,'');
  assert.equal(result.text,'');
  assert.ok(h.windows[0].getBounds().y>=130);
  assert.equal(avoid(area,display,false),'');
  assert.equal(avoid({x:0,y:0,width:1280,height:720},display,false),'covered');
  assert.equal(await h.invoke('preview-area',area),null);
  assert.equal(h.evaluate('ocrArea')==null,true);
});

test('inference guards names, time and potential changes of meaning',()=>{
  for(const [text,content] of [
    ['Meet Sam here tomorrow.', 'Meet Tom here tomorrow.'],
    ['Mira left yesterday.', 'Mira left today.'],
    ['We are running out of food.', 'We have no more food.'],
    ['We are running out of options.', 'We have no other choices left.'],
    ['We might have caught the train.', 'We might have secured the train.'],
    ['His remarks were taken out of context.', 'His remarks were misinterpreted in their entirety.'],
    ['We will travel to London.', 'We traveled to London.']
  ]) assert.equal(validate(text,{finish_reason:'stop',message:{content}}),'');
});
