'use strict';
// Manual, networked benchmark. No captured content or profile data.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {TranslationService} = require('../../src/main/services/translation-service');
const {localLine} = require('../../src/main/services/context-translation');
const rows = fs.readFileSync(path.join(__dirname,'translation-cases.txt'),'utf8').trim().split(/\r?\n/);
assert.equal(rows.length,100);
const base = new TranslationService();
const deep = process.env.STO_USE_DEEPL==='1' && process.env.DEEPL_AUTH_KEY ?
  new TranslationService({deepLKey:process.env.DEEPL_AUTH_KEY}) : null;
async function run() {
  const values = [];
  for (const [i,row] of rows.entries()) {
    const [data,previous] = row.split('\t');
    const [text,reference,...terms] = data.split('|');
    const history = previous ? [previous] : [];
    const key = new RegExp(terms.join('|'),'i');
    const begin = Date.now();
    const before = await base.translate(text).catch(()=>null);
    const ms = Date.now()-begin;
    const local = localLine(text,history);
    const after = local || before;
    const optional = deep && await deep.translate(text,'en','ru',{context:history}).catch(()=>null);
    const entry = {i:i+1,text,reference,before,after,optional,local:!!local,ms,oldHit:key.test(before||''),newHit:key.test(after||'')};
    console.log(JSON.stringify(entry));
    values.push(entry);
    if (!before && values.slice(-3).filter(v=>!v.before).length===3) throw Error('Provider unavailable');
  }
  for (const batch of [values.slice(0,70),values.slice(70)]) console.log({
    rows:batch.length, baselineHits:batch.filter(v=>v.oldHit).length, updatedHits:batch.filter(v=>v.newHit).length,
    networkFailures:batch.filter(v=>!v.before).length, local:batch.filter(v=>v.local).length,
    medianMs:batch.map(v=>v.ms).sort((a,b)=>a-b)[Math.floor(batch.length/2)]
  });
}
run().catch(error=>{console.error(error);process.exitCode=1;});
