'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mainHarness } = require('../../helpers/main-harness');
const { TranslationService } = require('../../../src/main/services/translation-service');
const { russianCandidate, translationMessages } = require('../../../src/main/services/context-translation');
const line = 'She got the part.';
const stage = 'We are rehearsing a musical.';
const car = 'The mechanic called about my car.';
const role = 'Она получила роль.';
const part = 'Она получила деталь.';
const reader = {
  available:()=>true,
  translate:async (_,history)=>history.includes(car) ? part : role,
  preferLocal:async (_,history)=>history.includes(car)
};
const response = text=>({ok:true,json:async()=>[[[text]]]});

test('local translation follows live history, ignores lesson browsing, never calls a provider',async t=>{
  let calls = 0;
  const h = mainHarness(t,{fetch:async()=>{calls++;return response(role);}});
  Object.assign(h.evaluate('reader'),reader);
  await h.invoke('set-ui-setting','subtitleTranslation','local');
  await h.invoke('translate',car,'screen-ocr');
  assert.equal(await h.invoke('translate',line,'reading-history',[stage]),role);
  assert.equal(await h.invoke('translate',line,'screen-ocr'),part);
  assert.equal(await h.invoke('translate',line,'game'),role);
  h.evaluate('reader').available = ()=>false;
  await assert.rejects(h.invoke('translate','Unexpected sentence.','game'),{code:'LOCAL_UNAVAILABLE'});
  assert.equal(calls,0);
});

test('cache separates modes and scenes, provider receives current text only',async()=>{
  const urls = [];
  const service = new TranslationService({reader,fetch:async url=>{urls.push(url);return response(role);}});
  const get = (context,mode)=>service.translate(line,'en','ru',{context,mode});
  assert.equal(await get([car]),part);
  assert.equal(await get([car]),part);
  assert.equal(await get([stage]),role);
  assert.equal(await get([car],'local'),part);
  assert.equal(urls.length,2);
  assert.ok(urls.every(url=>new URL(url).searchParams.get('q')===line && !/mechanic|musical/.test(url)));
  await assert.rejects(new TranslationService({fetch:async()=>{throw Error('network');}})
    .translate(line,'en','ru',{mode:'local'}),{code:'LOCAL_UNAVAILABLE'});
});

test('auto mode recovers from offline and stalled providers and failed or late inference',async()=>{
  const stalled = signal => new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));
  for (const fetch of [async()=>{throw Error('offline');},(_,opts)=>stalled(opts.signal)]) {
    const service = new TranslationService({fetch,reader,timeoutMs:150});
    assert.equal(await service.translate(line,'en','ru',{context:[car]}),part);
  }
  const service = new TranslationService({modelWaitMs:5,fetch:async()=>response(role),
    reader:{...reader,translate:(_,__,signal)=>stalled(signal)}});
  assert.equal(await service.translate(line,'en','ru',{context:[car]}),role);
  assert.equal(service.cache.size,0);
  service.reader = reader;
  assert.equal(await service.translate(line,'en','ru',{context:[car]}),part);
  service.reader = {...reader,translate:async()=>{throw Error('unavailable');}};
  assert.equal(await service.translate(line,'en','ru',{context:[stage]}),role);
});

test('a later line cancels in-flight local inference',async()=>{
  let modelSignal;
  const service = new TranslationService({reader:{...reader,translate:(_,__,signal)=>{
    modelSignal=signal;
    return new Promise(resolve=>signal.addEventListener('abort',()=>resolve('')));
  }}});
  const options={scope:'game',mode:'local',context:[]};
  const pending=service.translate(line,'en','ru',options);
  assert.equal(await service.translate('Turn right.','en','ru',options),'Поверни направо.');
  await assert.rejects(pending,{code:'ABORTED'});
  assert.equal(modelSignal.aborted,true);
});

test('translation prompt and response validation keep scene context out of the result',()=>{
  const prompt = translationMessages(line,['stale','second',...Array(8).fill('Next.'),car])[1].content;
  assert.match(prompt,/second/);
  assert.doesNotMatch(prompt,/stale/);
  assert.ok(prompt.endsWith('Line: '+line));
  const result = (content,finish_reason='stop')=>russianCandidate('Have you seen 3 cats?',{message:{content},finish_reason});
  assert.equal(result('«Ты видел 3 кошек?»'),'Ты видел 3 кошек?');
  for(const value of ['Ты видел 2 кошек?','Ты видел 3 кошек.','Перевод: Видел 3 кошек?',
    'Да.\nТы видел 3 кошек?', 'Sorry, 3 кошки?', '3 кoшки?']) assert.equal(result(value),'');
  assert.equal(result('Ты видел 3 кошек?','length'),'');
});
