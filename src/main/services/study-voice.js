'use strict';
const path = require('node:path');
class StudyVoice {
  constructor(root) {
    this.root = root;
    this.cache = new Map();
    this.tail = Promise.resolve();
    this.revision = 0;
  }
  speak(input) {
    const {text,accent,male,slow,sense} = input || {};
    if (typeof text !== 'string' || !text.trim() || text.length > 1000 ||
        !['UK','US'].includes(accent)) return null;
    const data = {text,accent,male:!!male,slow:!!slow,sense:typeof sense==='string'?sense.slice(0,60):''};
    const key = JSON.stringify(data);
    const id = ++this.revision;
    if (this.cache.has(key)) return this.cache.get(key);
    this.tail = this.tail.then(async () => {
      if (id !== this.revision || this.closed) return null;
      clearTimeout(this.idle);
      if (!this.worker) {
        const child = require('electron').utilityProcess.fork(path.join(__dirname,'voice-engine.js'),[this.root],
          { serviceName:'English pronunciation', stdio:'ignore' });
        this.worker = child;
        child.once('exit',()=>{ if (this.worker === child) this.worker = null; });
      }
      const child = this.worker;
      const audio = await new Promise(resolve => {
        const end = result => {
          clearTimeout(timeout);
          child.removeListener('message',end);
          child.removeListener('exit',failed);
          resolve(result);
        };
        const failed = () => end(null);
        const timeout = setTimeout(()=>{ this.stop(); failed(); },25000);
        child.once('message',end);
        child.once('exit',failed);
        child.postMessage(data);
      });
      if (!this.closed) {
        this.idle = setTimeout(()=>this.stop(),90000);
        this.idle.unref();
      }
      if (!audio?.length || id !== this.revision) return null;
      if (audio.length < 240000) {
        if (this.cache.size >= 24) this.cache.delete(this.cache.keys().next().value);
        this.cache.set(key,audio);
      }
      return audio;
    }).catch(()=>{ this.stop(); return null; });
    return this.tail;
  }
  stop() { clearTimeout(this.idle); this.worker?.kill(); this.worker = null; }
  close() { this.closed = true; this.stop(); this.cache.clear(); }
}
module.exports = {StudyVoice};
