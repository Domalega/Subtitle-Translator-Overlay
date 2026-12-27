'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mainHarness } = require('../../helpers/main-harness');
const { localLine,SceneContext,consistent } = require('../../../src/main/services/context-translation');
const { TranslationService } = require('../../../src/main/services/translation-service');
const { find } = require('../../../src/shared/word-senses');
const { phonemes } = require('../../../src/main/services/voice-engine');

test('offline expressions keep tense, plurality, ambiguity and speaker context',()=>{
  assert.equal(localLine("We've run out of time."),'У нас закончилось время.');
  assert.equal(localLine("We're running out of money!"),'У нас заканчиваются деньги!');
  assert.equal(localLine("We ran out of water."),'У нас закончилась вода.');
  assert.equal(localLine("We've run out of options."),'У нас закончились варианты.');
  assert.equal(localLine('Turn it down.'),'');
  assert.equal(localLine('Turn it down.', ['The radio is loud.']),'Сделай потише.');
  assert.equal(localLine('Turn it down.', ['I made you a job offer.']),'Откажись.');
  assert.equal(localLine('The bank.', ['I have cash.','We are near the river.']),'Берег реки.');
  assert.equal(localLine('Meet me at the bank.', ['Withdraw money.']),'Встретимся у банка.');
  assert.equal(localLine('I can make it.'),'');
  assert.equal(consistent('I have 3 cats.','У меня 2 кошки.'),false);
  assert.equal(consistent('He will never win.','Он победит.'),false);
  assert.equal(consistent('Meet me tomorrow.','Встретимся сегодня.'),false);
});
test('meaning and form are resolved separately and uncertain words remain a choice',()=>{
  assert.equal(find('The bank.')[0].senseId,undefined);
  assert.equal(find('The bank.')[0].choices.length,2);
  assert.equal(find('I read it yesterday.')[0].senseId,'read.past');
  assert.equal(find('I read every day.')[0].senseId,'read.present');
  assert.equal(find('We can record it.')[0].senseId,'record.verb');
  assert.equal(find('A new record.')[0].senseId,'record.noun');
  assert.equal(find('He turned it down.', ['They offered him a job.'])[0].senseId,'turn down.refuse');
  assert.equal(find('He turned it down.', ['The music is loud.'])[0].senseId,'turn down.volume');
  assert.equal(find('A bat flew over the roof.')[0].senseId,'bat.animal');
  assert.equal(find('I hit a ball with my bat.')[0].senseId,'bat.sport');
});
test('pronunciation chooses past read, verb record, articles and numbers',()=>{
  const dict = {i:'I',read:{DEFAULT:'ɹˈid'},yesterday:'j',record:{DEFAULT:'n',VERB:'v'},can:'k',two:'tu',dogs:'d'};
  assert.equal(phonemes('I read yesterday.',dict,false),'I ɹˈɛd j.');
  assert.equal(phonemes('read',dict,false,'read.past'),'ɹˈɛd');
  assert.equal(phonemes('I read',dict,false),'I ɹˈid');
  assert.equal(phonemes('can record',dict,true),'k v');
  assert.equal(phonemes('a record',dict,true),'ə n');
  assert.equal(phonemes('2 dogs',dict,false),'tu d');
  assert.throws(()=>phonemes('gibberish',dict,false));
});
test('history does not cross sources, duplicate frames, long pauses or resets',()=>{
  const ctx = new SceneContext();
  for (const [i,text] of ['one','two','three'].entries()) ctx.next(text,'screen',i);
  assert.deepEqual(ctx.next('four','screen',4),['one','two','three']);
  assert.deepEqual(ctx.next('four','screen',5),['one','two','three']);
  for(let i=0;i<11;i++) ctx.next(String(i),'screen',i+6);
  assert.deepEqual(ctx.next('final','screen',18),Array.from({length:10},(_,i)=>String(i+1)));
  assert.deepEqual(ctx.next('five','game',6),[]);
  assert.deepEqual(ctx.next('six','game',50000),[]);
  ctx.reset();
  assert.deepEqual(ctx.next('seven','game',50001),[]);
});
test('contextual cache, local fast path and opt-in DeepL fallback isolate scene history',async()=>{
  const requests=[];
  const provider = new TranslationService({deepLKey:'test:fx',fetch:async(url,params)=>{
    requests.push({url,params});
    if (url.includes('deepl')) return {ok:true,json:async()=>({translations:[{text:'Подходит.'}]})};
    return {ok:true,json:async()=>[[['Будет завтра.']]]};
  }});
  const translate = (text,...context)=>provider.translate(text,'en','ru',{context});
  assert.equal(await translate('Turn it down.','The radio is too loud.'),'Сделай потише.');
  assert.equal(requests.length,0);
  assert.equal(await translate('That works.','one'),'Подходит.');
  await translate('That works.','one');
  await translate('That works.','two');
  assert.equal(requests.length,2);
  assert.equal(JSON.parse(requests[0].params.body).context,'one');
  await translate('That works.','private','recent','last');
  assert.equal(JSON.parse(requests.at(-1).params.body).context,'recent\nlast');
  assert.match(requests[0].url,/api-free\.deepl/);
  assert.equal(await translate('Tomorrow.','secret'),'Будет завтра.');
  assert.doesNotMatch(requests.at(-1).url,/secret/);
});
test('grades for two meanings of bank and legacy word survive independently',async t=>{
  const h=mainHarness(t);
  for(const senseId of [undefined,'bank.money','bank.river']){
    const entry={english:'bank',russian:'перевод',senseId};
    assert.equal((await h.invoke('dictionary-add',entry)).added,true);
    await h.invoke('study-grade',entry,senseId!=='bank.money');
  }
  const cards=await h.invoke('dictionary-get');
  assert.deepEqual(Array.from(cards,c=>c.progress.stage),[1,0,1]);
  await h.invoke('dictionary-delete',cards[1].id);
  assert.equal((await h.invoke('dictionary-get'))[1].progress.stage,1);
});
