import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createProviderMiddleware,makeChatPayload,normalizeStream} from '../server/provider-proxy.mjs';

const event=(value)=>`data: ${JSON.stringify(value)}\r\n\r\n`;
const env={
  openai:'https://api.openai.com/v1',
  anthropic:'https://api.anthropic.com/v1',
  deepseek:'https://api.deepseek.com/v1',
  lmstudio:'http://127.0.0.1:1234/v1',
};
function mockFetch(calls){
 return async(url,options)=>{
   calls.push({url,options});
   const provider=Object.keys(env).find(p=>url.startsWith(env[p]+'/'));
   assert(provider,'Unexpected upstream URL');
   if(url.includes('/models'))return Response.json({data:[{id:provider+'-exact-model'}]});
   if(provider==='anthropic')return new Response(event({type:'content_block_delta',delta:{type:'text_delta',text:'Claude reply'}})+event({type:'message_stop'}),{headers:{'content-type':'text/event-stream'}});
   return new Response(event({choices:[{delta:{content:provider+' reply'},finish_reason:null}]})+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
 };
}
async function withServer(callback){
 const calls=[];const middleware=createProviderMiddleware({fetchImpl:mockFetch(calls)});
 const server=createServer((req,res)=>void middleware(req,res,()=>{res.statusCode=404;res.end();}));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port+'/api/providers/';
 const request=(path,options={})=>fetch(base+path,{...options,headers:{'Content-Type':'application/json','X-AI-Chat':'1',...options.headers}});
 try{await callback(request,calls);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
}
const body={model:'model-exact',messages:[{role:'system',content:'System'},{role:'user',content:'Prior question'},{role:'assistant',content:'Prior answer'},{role:'user',content:'Follow-up'}],cloudConsent:true,format:'json'};
test('strict origin and header gates; fixed destinations; keys are memory-only and not returned',async()=>withServer(async(request,calls)=>{
 assert.equal((await request('openai/models')).status,401);assert.equal(calls.length,0);
 assert.equal((await request('openai/key',{method:'POST',body:JSON.stringify({key:'fake-key'}),headers:{Origin:'https://evil.test'}})).status,403);
 assert.equal((await request('openai/key',{method:'POST',body:JSON.stringify({key:'fake-key'}),headers:{'X-AI-Chat':''}})).status,403);
 assert.equal((await request('../../private')).status,404);
 assert.equal((await request('openai/key',{method:'POST',body:JSON.stringify({key:'unit-test-fake-key'})})).status,200);
 const status=await (await request('status')).text();assert(status.includes('"configured":true'));assert(!status.includes('unit-test-fake-key'));
 assert.deepEqual((await (await request('openai/models')).json()).models.map(x=>x.name),['openai-exact-model']);
 assert.equal(calls[0].url,env.openai+'/models');assert.equal(calls[0].options.headers.Authorization,'Bearer unit-test-fake-key');
 assert.equal((await request('openai/chat',{method:'POST',body:JSON.stringify({...body,cloudConsent:false})})).status,403);assert.equal(calls.length,1);
 assert.equal((await request('openai/key',{method:'DELETE'})).status,200);
 assert.equal((await request('openai/models')).status,401);
}));
test('all four non-Ollama providers route exact model/history to proper official endpoint; stream normalized',async()=>withServer(async(request,calls)=>{
 for(const provider of Object.keys(env)){
   if(provider!=='lmstudio')await request(provider+'/key',{method:'POST',body:JSON.stringify({key:'test-only-key'})});
   const response=await request(provider+'/chat',{method:'POST',body:JSON.stringify({...body,endpoint:'https://evil.test'})});
   assert.equal(response.status,200);const lines=(await response.text()).split('\n').filter(Boolean).map(JSON.parse);
   assert.equal(lines.at(-1).done,true);
   assert.equal(lines[0].message.content,provider==='anthropic'?'Claude reply':provider+' reply');
   const call=calls.at(-1),payload=JSON.parse(call.options.body);
   assert.equal(call.url,env[provider]+(provider==='anthropic'?'/messages':'/chat/completions'));
   assert.equal(payload.model,'model-exact');
   assert(payload.messages.some(m=>m.content==='Prior answer'));
   if(provider==='anthropic'){assert.equal(payload.system,'System');assert(!payload.messages.some(m=>m.role==='system'));assert(payload.max_tokens===8192);}
   if(provider==='openai'||provider==='deepseek')assert.equal(payload.response_format.type,'json_object');
   if(provider==='lmstudio')assert(!call.options.headers.Authorization);
 }
}));
test('Anthropic and compatible images, roles and context validation',()=>{
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
 const messages=[{role:'user',content:'Image',images:[png]}];
 assert.match(makeChatPayload('lmstudio',{model:'m',messages}).messages[0].content[1].image_url.url,/data:image\/png;base64/);
 assert.equal(makeChatPayload('anthropic',{model:'m',messages}).messages[0].content[1].source.media_type,'image/png');
 assert.throws(()=>makeChatPayload('openai',{model:'m',messages:[{role:'tool',content:'bad'}]}));
});
test('stream refuses malformed and incomplete provider responses',async()=>{
 const empty=async function*(){yield new TextEncoder().encode(event({choices:[{delta:{content:'partial'}}]}));};
 await assert.rejects(async()=>{for await(const x of normalizeStream('openai',empty()))void x;},/disconnected/);
});
