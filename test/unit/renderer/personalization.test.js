'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {rendererHarness}=require('../../helpers/renderer-harness');
const {LearnerVocabulary}=require('../../../src/shared/learner-vocabulary');
const {analyze}=require('../../../src/shared/english-lesson');
const {find}=require('../../../src/shared/word-senses');
const {EnglishReader}=require('../../../src/main/services/english-reader');

test('profile matches phrases and separate senses, without substring matches or other languages',()=>{
  const profile=new LearnerVocabulary([
    {english:'bank',senseId:'bank.river',progress:{stage:3}},
    {english:'bank',senseId:'bank.money',progress:{stage:0}},
    {english:'make',progress:{stage:1}},
    {english:'make sense of',progress:{stage:2}},
    {english:'art'}, {english:'door',targetLanguage:'es'}
  ]);
  const match=(line,context=[])=>profile.match(line,analyze(line,'A2').words,find(line,context)).map(r=>[r.text,r.state]);
  assert.deepEqual(match('I can see the bank.',['We crossed the river.']),[['bank','known']]);
  assert.deepEqual(match('I can see the bank.',['Withdraw cash.']),[['bank','learning']]);
  assert.deepEqual(match('I can see the bank.'),[]);
  assert.deepEqual(match('I can make sense of the door and the cart.'),[['make sense of','known']]);
});

test('lesson shows learning terms and honors grades and opt-out without changing the source',async t=>{
  let stage=0;
  const h=rendererHarness(t,'renderer/main/index.html',{
    studyCards:async()=>[{english:'lantern',progress:{stage}}],
    adaptEnglish:async()=>''
  });
  await h.flush();
  const original='We carried a lantern through the forest.';
  await h.events.onCaptureResult({dialogue:true,original,translation:'Мы несли фонарь через лес.'});
  await h.flush();
  h.document.getElementById('openLesson').click();
  const word=()=>h.document.querySelector('#lessonSource [data-study]');
  assert.equal(word().textContent,'lantern');
  assert.equal(word().dataset.study,'learning');
  const hints=()=>h.calls.filter(c=>c[0]==='adaptEnglish').at(-1)[3];
  assert.equal(hints()[0].state,'learning');
  stage=2;
  h.events.onDictionaryChanged();
  await h.flush();
  assert.equal(word().dataset.study,'known');
  assert.equal(hints()[0].state,'known');
  h.events.onApplyUiSetting({key:'personalizeEnglish',value:false});
  await h.flush();
  assert.equal(word(),null);
  assert.equal(hints().length,0);
  assert.equal(h.document.getElementById('lessonSource').textContent,original);
  assert.deepEqual(h.errors,[]);
});

test('only terms in the current line enter the local rewrite prompt',async t=>{
  const reader=new EnglishReader('.',__filename);
  reader.ready=Promise.resolve({url:'http://127.0.0.1:1234',headers:{}});
  t.mock.method(global,'fetch',async(url,params)=>{
    assert.match(url,/127\.0\.0\.1/);
    const prompt=JSON.parse(params.body).messages[0].content;
    assert.match(prompt,/familiar expressions.*lantern/);
    assert.match(prompt,/learning targets.*reluctant/);
    assert.doesNotMatch(prompt,/hidden term/);
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'He did not want to carry the lantern.'}}]})};
  });
  await reader.complete('He was reluctant to carry the lantern.','A2',new AbortController().signal,false,
    [{text:'lantern',state:'known'},{text:'reluctant',state:'learning'},{text:'hidden term',state:'known'}]);
});

test('optional hints distinguish phrases, levels and successful reviews',()=>{
  const lesson=analyze('I can figure out everything.', 'A2');
  lesson.entries=find(lesson.source,[]);
  const word=lesson.words.find(item=>item.text==='everything');
  const profile=new LearnerVocabulary([{english:'everything',progress:{stage:2}}]);
  assert.equal(profile.recallHint(lesson,word,'A1'),'position');
  assert.equal(profile.recallHint(lesson,word,'B1'),'none');
  assert.equal(new LearnerVocabulary().recallHint(lesson,word,'B1'),'letter');
  assert.equal(profile.annotation(word,[],[],'A1',true),'new');
  assert.equal(profile.annotation(word,[],[],'Native',true),'');
  assert.equal(profile.annotation(lesson.words[2],[],lesson.hits,'B2',true),'phrase');
});
