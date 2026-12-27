'use strict';
const fs = require('node:fs');
const path = require('node:path');
const voices = { UK: ['bf_emma','bm_george'], US: ['af_heart','am_michael'] };
const numbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
function numberText(value) {
  const n = Number(value);
  if (value.length > 3 || /^0\d/.test(value)) return [...value].map(i => numbers[i]).join(' ');
  if (n < 20) return numbers[n];
  const base = n < 100 ? '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')[Math.floor(n/10)] :
    numbers[Math.floor(n/100)] + ' hundred';
  const rest = n % (n < 100 ? 10 : 100);
  return rest ? base + ' ' + numberText(String(rest)) : base;
}
function phonemes(text, dict, uk, sense = '') {
  const words = text.toLowerCase().replace(/’/g,"'").replace(/\d+/g,numberText)
    .match(/[a-z]+(?:'[a-z]+)*|[.,?!;:—…]/g) || [];
  const sound = (word, i) => {
    if (word.length === 1 && !/[a-z]/.test(word)) return word;
    if (word === 'roommate') return uk ? 'ɹˈuːmmˌAt' : 'ɹˈummˌAt';
    if (word === 'the') return /^[aeiou]/.test(words[i+1]) ? 'ði' : 'ðə';
    if (word === 'a' && words.length > 1) return 'ə';
    if (word === 'to' && words[i+1] && !/^[aeiou]/.test(words[i+1])) return 'tə';
    const entry = dict[word];
    if (typeof entry === 'string') return entry;
    if (word === 'read' && (sense === 'read.past' || (sense !== 'read.present' &&
      (/\b(yesterday|ago|last (week|night|year|month))\b/i.test(text) || /^(had|have|has|already|just)$/.test(words[i-1]))))) return 'ɹˈɛd';
    if (entry?.VERB && (sense === word + '.verb' || /^(to|will|can|please|must|we|they|i|you|should|could)$/.test(words[i-1]))) return entry.VERB;
    if (entry?.DEFAULT) return (words.length === 1 && entry.None) || entry.DEFAULT;
    if (i >= 0) {
      const match = word.match(/^(.+?)('s|'ve|'ll|'re|'m|'d|s)$/);
      if (match) {
        const base = sound(match[1],-1);
        const suffix = {"'ve":'v',"'ll":'l',"'re":uk?'ə':'ɹ',"'m":'m',"'d":'d'}[match[2]];
        if (base) return base + (suffix || (/[szʃʒʧʤ]$/.test(base)?'ɪz':/[ptkfθ]$/.test(base)?'s':'z'));
      }
    }
    // Leave unknown names to the matching system voice instead of omitting them.
    throw Error('Unknown pronunciation');
  };
  return words.map(sound).join(' ').replace(/ ([.,?!;:…])/g,'$1');
}

class VoiceEngine {
  constructor(root) {
    this.root = root;
    this.ort = require(path.join(root,'ort/dist/index.js'));
    this.tokens = require(path.join(root,'tokenizer.json')).model.vocab;
    this.dicts = {};
    this.styles = {};
  }
  async speak({text,accent,male,slow,sense}) {
    const lang = accent === 'UK' ? 'gb' : 'us';
    const name = voices[accent][Number(male)];
    const get = file => path.join(this.root,file);
    const dict = this.dicts[lang] ??= Object.assign(Object.create(null),
      require(get(lang+'_silver.json')),require(get(lang+'_gold.json')));
    const phones = phonemes(text,dict,lang === 'gb',sense);
    if (!phones || phones.length > 1800) throw Error('Unsupported length');
    const style = this.styles[name] ??= fs.readFileSync(get(name+'.bin'));
    const ort = this.ort;
    const session = this.session ??= await ort.InferenceSession.create(get('model_quantized.onnx'),{
      intraOpNumThreads: 3, interOpNumThreads: 1, executionProviders: ['cpu']
    });
    const blocks = [];
    let line = '';
    for (const word of phones.split(' ')) {
      if (line && line.length + word.length > 300) { blocks.push(line); line = ''; }
      line += (line ? ' ' : '') + word;
    }
    if (line) blocks.push(line);
    const output = [];
    for (const block of blocks) {
      const ids = [...block].map(c=>this.tokens[c]);
      if (ids.length > 500 || ids.some(id=>id == null)) throw Error('Unsupported phoneme');
      const offset = Math.min(509, ids.length) * 1024;
      const feeds = {
        input_ids: new ort.Tensor('int64',BigInt64Array.from([0,...ids,0],BigInt),[1,ids.length+2]),
        style: new ort.Tensor('float32',new Float32Array(style.buffer,style.byteOffset+offset,256),[1,256]),
        speed: new ort.Tensor('float32',Float32Array.of(slow ? 0.78 : 1),[1])
      };
      const { waveform } = await session.run(feeds);
      output.push(waveform.data);
    }
    const audio = new Float32Array(output.reduce((n,part)=>n+part.length,0));
    let offset = 0;
    for (const part of output) { audio.set(part,offset); offset += part.length; }
    return audio;
  }
}
module.exports = { VoiceEngine, phonemes };

if (process.parentPort) {
  const engine = new VoiceEngine(process.argv[2]);
  process.parentPort.on('message', async ({data}) => {
    try { process.parentPort.postMessage(await engine.speak(data)); }
    catch { process.parentPort.postMessage(null); }
  });
}
