import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createProviderMiddleware,normalizeSpeechWav} from '../server/provider-proxy.mjs';

const LOCAL='http://127.0.0.1:11434';
function wav(unknown=true){
  const b=Buffer.alloc(48);
  b.write('RIFF',0);b.writeUInt32LE(unknown?0xffffffff:b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(unknown?0xffffffff:4,40);b.writeInt16LE(50,44);b.writeInt16LE(-50,46);return b;
}
async function withServer(callback,overrides={}){
  const calls=[];
  const fake=async(url,options)=>{
    calls.push({url,options});
    assert(url.startsWith(LOCAL+'/'),'No upstream external network in speech tests');
    if(overrides[url])return overrides[url](options);
    if(url===LOCAL+'/api/tags')return Response.json({models:[
      {name:'phonon:test',capabilities:['speech']},{name:'chat:latest',capabilities:['completion']},
      {name:'remote:test',remote_host:'https://ollama.com',capabilities:['speech']},{name:'speech:cloud',capabilities:['speech']},
      {name:'remote-hidden:test',capabilities:['speech']},{name:'legacy:test'}]});
    if(url===LOCAL+'/api/show'){
      const name=JSON.parse(options.body).model;
      if(name==='phonon:test')return Response.json({capabilities:['speech'],voices:['Freya','Zoey']});
      if(name==='remote-hidden:test')return Response.json({capabilities:['speech'],remote_model:'a',remote_host:'https://ollama.com'});
      return Response.json({capabilities:['completion']});
    }
    if(url===LOCAL+'/v1/audio/speech')return new Response(wav(),{headers:{'content-type':'audio/wav'}});
    throw new Error('Unexpected URL');
  };
  const middleware=createProviderMiddleware({fetchImpl:fake});
  const server=createServer((req,res)=>void middleware(req,res,()=>{res.statusCode=404;res.end();}));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api/media/ollama/';
  const req=(path,body,headers={})=>fetch(base+path,{method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)}),headers:{'X-AI-Chat':'1','Content-Type':'application/json',...headers}});
  try{await callback(req,calls);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
}
test('local discovery lists only exact installed non-cloud model with verified speech capability',()=>withServer(async(req,calls)=>{
  const response=await req('speech-models');assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{models:[{name:'phonon:test',voices:['Freya','Zoey']}],partial:false});
  const names=calls.filter(c=>c.url.endsWith('/api/show')).map(c=>JSON.parse(c.options.body).model);
  assert(!names.includes('speech:cloud'));assert(!names.includes('remote:test'));assert(!names.includes('chat:latest'));
  assert(calls.every(c=>c.options.redirect==='error'));assert(calls.every(c=>!c.options.headers.Authorization));
}));
test('generation validates tags and show, forwards only text/model/voice, returns real normalized WAV bytes',()=>withServer(async(req,calls)=>{
  const response=await req('speech',{model:'phonon:test',input:'Read this.',voice:'Freya',endpoint:'https://evil.test',extra:'ignored'});
  assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'audio/wav');
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),wav(false));
  assert.deepEqual(calls.map(c=>c.url),[LOCAL+'/api/tags',LOCAL+'/api/show',LOCAL+'/v1/audio/speech']);
  assert.deepEqual(JSON.parse(calls.at(-1).options.body),{model:'phonon:test',input:'Read this.',voice:'Freya',response_format:'wav'});
}));
test('reject invalid origin, missing app header, excessive text, unknown models, remote models, unsupported capability or voice before audio request',()=>withServer(async(req,calls)=>{
  for(const [body,headers,status] of [
    [{model:'phonon:test',input:'hi'},{Origin:'https://evil.test'},403],
    [{model:'phonon:test',input:'hi'},{'X-AI-Chat':''},403],
    [{model:'phonon:test',input:'x'.repeat(4097)},{},400],
    [{model:'phonon:test',input:'  '},{},400],
    [{model:'speech:cloud',input:'hi'},{},400],
    [{model:'unknown',input:'hi'},{},400],
    [{model:'remote:test',input:'hi'},{},400],
    [{model:'remote-hidden:test',input:'hi'},{},400],
    [{model:'chat:latest',input:'hi'},{},400],
    [{model:'phonon:test',input:'hi',voice:'not listed'},{},400],
  ])assert.equal((await req('speech',body,headers)).status,status);
  assert(!calls.some(c=>c.url.endsWith('/v1/audio/speech')));
}));
test('default voice omitted, HTTP errors, non WAV, and oversized declared output fail visibly',async()=>{
  for(const [response,status] of [
    [new Response('key or private output',{status:400}),502],
    [new Response('not audio',{headers:{'content-type':'text/html'}}),502],
    [new Response(wav(),{headers:{'content-type':'audio/wav','content-length':String(33*1024*1024)}}),413],
    [new Response(Buffer.from('RIFFbad'),{headers:{'content-type':'audio/wav'}}),502],
  ])await withServer(async(req,calls)=>{
    const generated=await req('speech',{model:'phonon:test',input:'Hi'});
    assert.equal(generated.status,status);assert.match(generated.headers.get('content-type'),/json/);
    assert(!('voice' in JSON.parse(calls.at(-1).options.body)));assert(!(await generated.text()).includes('key or private output'));
  },{[LOCAL+'/v1/audio/speech']:()=>response});
});
test('WAV exact sizes and payload validated; streamed header patched, no synthetic samples',()=>{
  assert.deepEqual(normalizeSpeechWav(wav()),wav(false));assert.deepEqual(normalizeSpeechWav(wav(false)),wav(false));
  for(const b of [Buffer.alloc(48),wav(false).subarray(0,46),wav().subarray(0,45)])assert.throws(()=>normalizeSpeechWav(b),/invalid or incomplete WAV/);
  const wrong=wav();wrong.writeUInt16LE(2,22);assert.throws(()=>normalizeSpeechWav(wrong),/invalid or incomplete WAV/);
});
