import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {deflateSync} from 'node:zlib';
import {createProviderMiddleware} from '../server/provider-proxy.mjs';
import {IMAGE_MODELS} from '../server/media-image.mjs';
function crc32(buffer){
  let c=0xffffffff;for(const b of buffer){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(c&1?0xedb88320:0);}return(c^0xffffffff)>>>0;
}
function chunk(type,data){
 const name=Buffer.from(type);const size=Buffer.alloc(4);size.writeUInt32BE(data.length);
 const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(Buffer.concat([name,data])));
 return Buffer.concat([size,name,data,crc]);
}
function fixture(){
 const header=Buffer.alloc(13);header.writeUInt32BE(1024,0);header.writeUInt32BE(1024,4);header[8]=8;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.alloc(1025*1024))),chunk('IEND',Buffer.alloc(0))]);
}
test('OpenAI image route uses explicit image consent, stored key and fixed endpoint with validated PNG bytes',async()=>{
 const png=fixture();const calls=[];
 const middleware=createProviderMiddleware({fetchImpl:async(url,opts)=>{calls.push({url,opts});return Response.json({data:[{b64_json:png.toString('base64')}]});}});
 const server=createServer((req,res)=>void middleware(req,res,()=>{res.statusCode=404;res.end();}));
 server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port+'/api/providers/openai/';
 const req=(path,body,headers={})=>fetch(base+path,{method:'POST',headers:{'X-AI-Chat':'1','Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 const payload={model:IMAGE_MODELS[0],prompt:'Test landscape',size:'1024x1024',consent:true};
 try{
   assert.equal((await req('image',payload)).status,401);
   assert.equal((await req('key',{key:'test-only-key'})).status,200);
   assert.equal((await req('image',{...payload,consent:false})).status,403);
   assert.equal((await req('image',payload,{Origin:'https://not-local.test'})).status,403);
   assert.equal(calls.length,0);
   const got=await req('image',payload);assert.equal(got.status,200);assert.equal(got.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await got.arrayBuffer()),png);
   assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.openai.com/v1/images/generations');assert.equal(calls[0].opts.headers.Authorization,'Bearer test-only-key');
   assert.deepEqual(JSON.parse(calls[0].opts.body),{model:IMAGE_MODELS[0],prompt:payload.prompt,size:payload.size,n:1,quality:'low',output_format:'png'});
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
