'use strict';
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const pinned = require('./reader-model.json');

async function inspect(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function digest(file, signal) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file,{signal,highWaterMark:1024*1024})) hash.update(chunk);
  return hash.digest('hex');
}

// The renderer never supplies a URL, a filename or a checksum. Only the main
// process controls this single optional asset and its resumable partial file.
class ReaderDownload {
  constructor(root, {fetch, notify, unload, asset = pinned}) {
    this.file = path.join(root,'model.gguf');
    this.part = path.join(root,'.qwen35-2b-q4km.part');
    this.asset = asset;
    this.fetch = fetch;
    this.notify = notify;
    this.unload = unload;
  }
  snapshot(state,bytes=0,error='') {
    return {state,bytes,total:this.asset.size,error};
  }
  async status() {
    if (this.active) return this.active;
    try {
      const file = await inspect(this.file);
      if (file) return this.snapshot(file.isFile() && file.size === this.asset.size ? 'ready' : 'conflict',file.size);
      const part = await inspect(this.part);
      if (part && (!part.isFile() || part.nlink !== 1 || part.size > this.asset.size)) return this.snapshot('conflict');
      return this.snapshot(part?.size ? 'paused' : 'missing',part?.size);
    } catch { return this.snapshot('error',0,'disk'); }
  }
  update(state,bytes) {
    this.active = this.snapshot(state,bytes);
    this.notify(this.active);
  }
  pause() { this.controller?.abort(); }

  async run(action) {
    if (this.controller) return this.status();
    const controller = this.controller = new AbortController();
    const {signal} = controller;
    let failure = '';
    try {
      const current = await this.status();
      signal.throwIfAborted();
      if (action === 'remove' && current.state === 'ready') {
        this.update('checking',current.bytes);
        // Never delete a custom file, even one of the same length.
        const before = await inspect(this.file);
        if (await digest(this.file,signal) !== this.asset.sha256) throw Error('conflict');
        signal.throwIfAborted();
        await this.unload();
        const after = await inspect(this.file);
        if (!after?.isFile() || before.ino !== after.ino || before.mtimeMs !== after.mtimeMs) throw Error('conflict');
        await fs.unlink(this.file);
      } else if (action === 'download' && ['missing','paused'].includes(current.state)) {
        const {size,sha256} = this.asset;
        this.update('downloading',current.bytes);
        if (current.bytes < size) await this.transfer(current.bytes,signal);
        this.update('checking',size);
        if (await digest(this.part,signal) !== sha256) {
          await fs.unlink(this.part);
          throw Error('checksum');
        }
        signal.throwIfAborted();
        if (await inspect(this.file)) throw Error('conflict');
        await fs.rename(this.part,this.file);
      }
    } catch (error) {
      if (!signal.aborted) failure = ['checksum','conflict'].includes(error.message) ? error.message :
        ['EACCES','EPERM','ENOSPC','EROFS','EBUSY','EIO','EEXIST'].includes(error.code) ? 'disk' : 'network';
    } finally {
      this.active = null;
      this.controller = null;
    }
    const result = await this.status();
    if (failure) result.error = failure;
    this.notify(result);
    return result;
  }

  async transfer(offset,signal) {
    const {size,url} = this.asset;
    const stalled = new AbortController();
    const request = AbortSignal.any([signal,stalled.signal]);
    let timer;
    function watchdog() {
      clearTimeout(timer);
      timer = setTimeout(()=>stalled.abort(),60000);
    }
    watchdog();
    try {
      const reply = await this.fetch(url,{signal:request,credentials:'omit',cache:'no-store',
        headers:offset ? {Range:'bytes='+offset+'-'} : {}});
      if (reply.status === 206) {
        if (reply.headers.get('content-range') !== 'bytes '+offset+'-'+(size-1)+'/'+size) throw Error('range');
      } else if (reply.status === 200) offset = 0; // Some proxies ignore Range.
      else throw Error('http');
      const length = reply.headers.get('content-length');
      if (length !== null && Number(length) !== size-offset) throw Error('length');
      const partial = await inspect(this.part);
      if (partial && (!partial.isFile() || partial.nlink !== 1)) throw Error('conflict');
      const handle = await fs.open(this.part,partial ? 'r+' : 'wx');
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.nlink !== 1 || (partial && partial.ino !== stat.ino) ||
            (offset && stat.size !== offset)) throw Error('conflict');
        let last = 0;
        for await (const chunk of reply.body) {
          request.throwIfAborted();
          watchdog();
          if (offset+chunk.length > size) throw Error('length');
          let written = 0;
          while (written < chunk.length) {
            const {bytesWritten} = await handle.write(chunk,written,chunk.length-written,offset);
            if (!bytesWritten) throw Error('write');
            written += bytesWritten;
            offset += bytesWritten;
          }
          if (Date.now()-last >= 200) { this.update('downloading',offset); last = Date.now(); }
        }
        if (offset !== size) throw Error('incomplete');
        await handle.sync();
      } finally { await handle.close(); }
    } finally { clearTimeout(timer); stalled.abort(); }
  }
}
module.exports = { ReaderDownload };
