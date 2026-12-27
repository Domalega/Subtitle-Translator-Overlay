'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {createHash} = require('node:crypto');
const {ReaderDownload} = require('../../../src/main/services/reader-download');
const {mainHarness} = require('../../helpers/main-harness');
const blob = Buffer.from('GGUF1234');
const asset = {url:'https://example.test/model',size:blob.length,sha256:createHash('sha256').update(blob).digest('hex')};
function manager(root,fetch,notify=()=>{},unload=async()=>{}) {
  return new ReaderDownload(root,{fetch,asset,notify,unload});
}

test('existing weights work without network and removal only accepts the pinned file',async t=>{
  const {folder}=mainHarness(t);
  let count=0;
  const download=manager(folder,async()=>{count++;},undefined,async()=>{count+=10;});
  await fs.writeFile(download.file,'my own model');
  assert.equal((await download.run('download')).state,'conflict');
  await fs.writeFile(download.file,'GGUFabcd');
  assert.equal((await download.run('remove')).error,'conflict');
  assert.equal(await fs.readFile(download.file,'utf8'),'GGUFabcd');
  await fs.writeFile(download.file,blob);
  assert.equal((await download.run('download')).state,'ready');
  assert.equal((await download.run('remove')).state,'missing');
  assert.equal(count,10);
});

test('pause retains a partial file and a new process resumes at its exact byte offset',async t=>{
  const {folder}=mainHarness(t);
  const started=Promise.withResolvers();
  let requests=0;
  const initial=manager(folder,async(_url,{signal})=>{
    requests++;
    return {status:200,headers:new Headers(),body:(async function*(){
      yield blob.subarray(0,4);
      started.resolve();
      await new Promise(resolve=>signal.addEventListener('abort',resolve));
      yield blob.subarray(4);
    })()};
  });
  const result=initial.run('download');
  await started.promise;
  assert.equal((await initial.run('download')).state,'downloading');
  initial.pause();
  assert.equal((await result).state,'paused');
  assert.equal(requests,1);
  await assert.rejects(fs.stat(initial.file),{code:'ENOENT'});
  const states=[];
  const resumed=manager(folder,async(url,params)=>{
    assert.equal(url,asset.url);
    assert.equal(params.headers.Range,'bytes=4-');
    assert.equal(params.credentials,'omit');
    return new Response(blob.subarray(4),{status:206,headers:{'content-range':'bytes 4-7/8','content-length':'4'}});
  },state=>states.push(state.state));
  assert.equal((await resumed.status()).bytes,4);
  assert.equal((await resumed.run('download')).state,'ready');
  assert.ok(states.includes('checking'));
  assert.deepEqual(await fs.readFile(resumed.file),blob);
});

test('rejects truncated or mismatched content and handles a server ignoring Range',async t=>{
  const {folder}=mainHarness(t);
  let reply;
  const m=manager(folder,async()=>reply);
  for(const incoming of [new Response('',{status:503}),new Response(blob,{headers:{'content-length':'10'}}),
    new Response('123456789'),new Response('GGUF')]){
    reply=incoming;
    assert.equal((await m.run('download')).error,'network');
  }
  assert.equal((await m.status()).bytes,4);
  reply=new Response(blob,{status:206,headers:{'content-range':'bytes 0-7/8'}});
  assert.equal((await m.run('download')).error,'network');
  assert.equal((await m.status()).bytes,4);
  reply=new Response('bad data');
  assert.equal((await m.run('download')).error,'checksum');
  assert.equal((await m.status()).state,'missing');
  reply=new Response(blob);
  assert.equal((await m.run('download')).state,'ready');
});

test('only Settings can manage weights and cancelling removal leaves the model alone',async t=>{
  const h=mainHarness(t);
  await assert.rejects(h.invoke('reader-model','download'),/Settings only/);
  await h.invoke('open-settings-window');
  const sender=h.windows.at(-1).webContents;
  const invoke=action=>h.handlers.get('reader-model')({sender,senderFrame:sender.mainFrame},action);
  const download=h.evaluate('modelDownload');
  download.status=async()=>({state:'ready'});
  download.run=async()=>assert.fail('cancelled action');
  h.electron.dialog.showMessageBox=async()=>({response:0});
  assert.equal((await invoke('status')).state,'ready');
  assert.equal((await invoke('remove')).state,'ready');
  assert.equal((await invoke(' arbitrary path ')).state,'ready');
});
