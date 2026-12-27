'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname,'../..');
const resources = process.argv[2] ? path.resolve(process.argv[2]) : '';
const {EnglishReader} = require(path.join(resources ? path.join(resources,'app.asar') : root,'src/main/services/english-reader'));
const reader = new EnglishReader(path.join(resources || path.join(root,'artifacts/runtime/english-reader'),'runtime'),
  path.join(root,resources?'release':'artifacts/runtime/english-reader','model.gguf'));
const scenarios=[
  ['We are rehearsing a musical.','She got the part.',/роль/],
  ['The mechanic called about my car.','She got the part.',/деталь|запчасть/],
  ['We are on the river.','I can see the bank.',/берег/],
  ['I need to withdraw cash.','I can see the bank.',/банк/],
  ['The baseball game is about to start.','Where is the bat?',/бит[ау]/],
  ['A bat just flew into the attic.','Where is the bat?',/мыш/],
  ['The sound is too loud.','Could you turn it down?',/тише|громк|убав/],
  ['The job offer is terrible.','Could you turn it down?',/отказ|отклон/]
];
async function run(){
  try {
    assert.ok(reader.available());
    let correct = 0;
    for(const [prev,line,key] of scenarios) {
      const t=Date.now();
      const value=await reader.translate(line,[prev],AbortSignal.timeout(35000));
      console.log(line, value || '[fallback]', Date.now()-t);
      if(key.test(value)) correct++;
    }
    console.log('Context markers:',correct,'/',scenarios.length);
    assert.ok(correct>=6);
    if(process.env.CONTEXT_BENCH){
      const samples=fs.readFileSync(path.join(__dirname,'translation-cases.txt'),'utf8').trim().split(/\r?\n/);
      const timings=[];
      let hit=0,passed=0;
      for(const row of samples) {
        const [main,previous]=row.split('\t');
        const [line,,...terms]=main.split('|');
        const t=Date.now();
        const value=await reader.translate(line,previous?[previous]:[],AbortSignal.timeout(15000));
        const elapsed=Date.now()-t;
        if(elapsed>0) timings.push(elapsed);
        if(value)passed++;
        const ok=new RegExp(terms.join('|'),'i').test(value);
        if(ok)hit++;
        console.log(ok?'OK':'CHECK',line,value||'[fallback]');
      }
      console.log({hit,passed,total:samples.length,medianNonzero:timings.sort((a,b)=>a-b)[Math.floor(timings.length/2)]});
    }
  } finally {reader.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
