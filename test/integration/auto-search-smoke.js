'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {PNG} = require('pngjs');
const {desktopCapturer,nativeImage,screen} = require('electron');
const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms));

// Exercise the real play button, preload, detector, local Tesseract, stabilization
// and result display. Only the screen and network translation are fixtures.
module.exports = async function checkAutoSearch(win,evaluate) {
  const size={width:1280,height:720};
  const frame = new PNG(size);
  const caption = PNG.sync.read(fs.readFileSync(path.join(__dirname,'../fixtures/subtitle.png')));
  const blank = nativeImage.createFromBuffer(PNG.sync.write(frame));
  PNG.bitblt(caption,frame,0,0,caption.width,caption.height,280,530);
  const source = nativeImage.createFromBuffer(PNG.sync.write(frame));
  const capture = desktopCapturer.getSources, fetch = global.fetch;
  let thumbnail=blank, frames=0;
  const calls=[];
  const run = script=>evaluate(win,script);
  const click = id=>run("document.getElementById('"+id+"').click()");
  const until = async predicate=>{
    for(let i=0;i<80;i++){ if(await predicate()) return; await wait(100); }
    throw Error('Timed out waiting for '+predicate+': '+await run('[hasOcrArea,isOcrRunning,englishTextElement.textContent,russianTextElement.textContent,statusElement.textContent].join(" | ")'));
  };
  try {
    desktopCapturer.getSources = async ()=>{ frames++; return [{display_id:String(screen.getPrimaryDisplay().id),thumbnail}]; };
    global.fetch = async url=>{
      calls.push(new URL(url).searchParams.get('q'));
      return {ok:true,json:async()=>[[['Проверка субтитров.']]]};
    };
    await run("window.overlayApi.setUiSetting('subtitleTranslation','auto')");
    await run("window.overlayApi.setUiSetting('targetLanguage','ru')");
    await run("const ruSwitch=document.getElementById('showRussian'); if(ruSwitch && !ruSwitch.checked) ruSwitch.click()");
    await run("window.overlayApi.setUiSetting('developerMode',false)");
    await run("window.overlayApi.setUiSetting('displayMode','panel')");
    await run("if (isOcrRunning) screenOcrCoordinator.stop(); isGameMode=false; outputRouter.setGameMode(false); hasOcrArea=false; outputRouter.clear(); updateControls()");
    await click('playPause');
    await until(()=>frames>0);
    assert.equal(calls.length,0);
    thumbnail=source;
    await until(()=>run("isOcrRunning && hasOcrArea && /Hello world/i.test(englishTextElement.textContent) && russianTextElement.textContent.includes('Проверка')"));
    assert.match(calls[0],/Hello world/i);
    await click('playPause');
    assert.equal(await run('isOcrRunning'),false);
    await run("window.overlayApi.completeOcrArea({x:10,y:15,width:310,height:65})");
    await until(()=>run("document.querySelector('.toolbar #autoSearch')!==null"));
    await click('autoSearch');
    await until(()=>run('isOcrRunning && hasOcrArea && automaticArea'));
    await click('playPause');
    const before=frames;
    await wait(1150);
    assert.equal(frames,before);
    console.log('Auto search passed: blank, real subtitle OCR, manual override, automatic reacquisition, stop.');
  } finally {
    await run('screenOcrCoordinator.stop()');
    desktopCapturer.getSources=capture;
    global.fetch=fetch;
  }
};
