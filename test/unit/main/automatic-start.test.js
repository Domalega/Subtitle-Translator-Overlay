'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mainHarness,makeImage } = require('../../helpers/main-harness');
const { rendererHarness } = require('../../helpers/renderer-harness');

test('auto search waits without a picker, starts OCR on lock and stops normally',async t=>{
  const h=rendererHarness(t,'renderer/main/index.html',{captureScreenSubtitleFrame:async()=>null});
  await h.flush();
  const click=id=>h.document.getElementById(id).click();
  click('playPause');
  await h.flush();
  assert.ok(h.calls.some(([name,on,search])=>name==='setContinuousOcr' && on && search));
  assert.ok(!h.calls.some(([name])=>name==='selectOcrArea'||name==='captureScreenSubtitleFrame'));
  h.events.onOcrAreaChanged({width:800,height:60},false,'automatic');
  assert.equal(h.evaluate('hasOcrArea && isOcrRunning'),true);
  click('playPause');
  h.events.onOcrAreaChanged({width:350,height:50});
  click('autoSearch');
  assert.equal(h.evaluate('!hasOcrArea && isOcrRunning'),true);
  h.events.onStopOcr();
  assert.equal(h.evaluate('isOcrRunning'),false);
});

test('manual selection wins over pending auto detection and a stop retires late results',async t=>{
  let pending;
  const h=mainHarness(t,{getSources:()=>pending.promise});
  const area={x:180,y:200,width:420,height:60};
  await h.invoke('complete-ocr-area',area);
  for(const manual of [true,false]){
    pending=Promise.withResolvers();
    const starting=h.invoke('set-continuous-ocr',true,true);
    h.evaluate('clearTimeout(subtitleDetectionRetryTimer); subtitleDetectionRetryTimer=null');
    await starting;
    assert.equal(h.evaluate('activeOcrArea()'),null);
    assert.equal(h.evaluate('loadUiSettings().autoSubtitles'),true);
    const finding=h.evaluate('findSubtitleArea({tracking:true})');
    if(manual) await h.invoke('complete-ocr-area',area);
    else await h.invoke('set-continuous-ocr',false);
    pending.resolve([{display_id:'1',thumbnail:makeImage(640,480)}]);
    assert.equal((await finding).error,'STALE_DETECTION');
    assert.equal(h.evaluate('subtitleDetectionRetryTimer'),null);
    if(manual){
      assert.equal(h.evaluate('activeAreaSource()'),'manual');
      assert.equal(h.evaluate('loadUiSettings().autoSubtitles'),false);
    }
  }
});

test('auto area rejects clocks, interface noise and low confidence before translation',async t=>{
  const h=mainHarness(t);
  const image = require('pngjs').PNG.sync.read(require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../../fixtures/subtitle.png')));
  const confirm=h.evaluate('confirmAutomaticSubtitle');
  const area={x:0,y:0,width:image.width,height:image.height};
  const source={...image,height:image.height*5,data:Buffer.alloc(image.data.length*5)};
  area.y=image.height*3;
  image.data.copy(source.data,image.data.length*3);
  for(const [text,confidence,expected] of [['19:42',95,false],['HP 100 FPS 60',95,false],['Hello world.',12,false],['Hello world.',90,true]]){
    h.evaluate('screenOcrWorker').recognize=async()=>({data:{text,confidence}});
    assert.equal(await confirm(source,area),expected,text);
  }
});
