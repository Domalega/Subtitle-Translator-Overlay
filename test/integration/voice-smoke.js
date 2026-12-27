'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const resources = process.argv[2] ? path.resolve(process.argv[2]) : '';
const root = resources ? path.join(resources,'app.asar') : path.resolve(__dirname,'../..');
const { VoiceEngine } = require(path.join(root,'src/main/services/voice-engine.js'));
const engine = new VoiceEngine(resources ? path.join(resources,'voice') : path.join(root,'artifacts/runtime/voice'));
const words = 'water schedule bank turn read record offer right run down time money friend voice room roommate door key river help'.split(' ');
const lines = [
  'Please turn it down.', 'We are running out of water.', 'I read your note yesterday.',
  'I read every day.', 'We can record it.', 'She set a new record.', 'Can you help me?',
  "It's been a while since I've had a roommate.", 'Meet me at the bank.', 'My train leaves at six.'
];
function wav(output,audio) {
  const b = Buffer.alloc(44+audio.length*2);
  b.write('RIFF'); b.writeUInt32LE(b.length-8,4); b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22);
  b.writeUInt32LE(24000,24); b.writeUInt32LE(48000,28); b.writeUInt16LE(2,32);
  b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(audio.length*2,40);
  audio.forEach((v,i)=>b.writeInt16LE(Math.round(Math.min(1,Math.max(-1,v))*32000),44+i*2));
  fs.writeFileSync(output,b);
}
async function run() {
  const names = new Set();
  for (const accent of ['UK','US']) {
    const start = Date.now(), cases = resources ? ['schedule',lines[1]] : [...words,...lines];
    for (const [i,text] of cases.entries()) {
      const male = i%2 === 1;
      const audio = await engine.speak({text,accent,male,slow:false});
      assert.ok(audio.length>3000 && audio.every(Number.isFinite) && audio.some(v=>Math.abs(v)>0.05),text);
      if (text==='schedule') {
        const slow = await engine.speak({text,accent,male,slow:true});
        assert.ok(slow.length > audio.length);
      }
    }
    for (const male of [true,false]) {
      const sample = await engine.speak({text:'Can you check the schedule for tomorrow?',accent,male});
      names.add(sample.slice(100,130).join(','));
      if (process.env.VOICE_EXAMPLES) wav(path.resolve(process.env.VOICE_EXAMPLES,accent+(male?'-M':'-F')+'.wav'),sample);
    }
    console.log(accent, cases.length, 'utterances',Date.now()-start,'ms');
  }
  assert.equal(names.size,4);
}
run().catch(error=>{console.error(error);process.exitCode=1;});
