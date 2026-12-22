import { once } from 'node:events';
import { generateCloudImage } from './media-image.mjs';

const endpoints = Object.freeze({
  lmstudio: { base: 'http://127.0.0.1:1234/v1', mode: 'compatible', cloud: false, label:'LM Studio' },
  openai: { base: 'https://api.openai.com/v1', mode: 'compatible', cloud: true, label:'OpenAI' },
  anthropic: { base: 'https://api.anthropic.com/v1', mode: 'anthropic', cloud: true, label:'Claude / Anthropic' },
  deepseek: { base: 'https://api.deepseek.com/v1', mode: 'compatible', cloud: true, label:'DeepSeek' },
});
const LOOPBACK = new Set(['127.0.0.1','::1','::ffff:127.0.0.1']);
const HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const MAX_BODY = 12*1024*1024;
const MAX_STREAM = 9*1024*1024;
class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
function permitted(req) {
  const host=req.headers.host;
  if(!host || !HOST.test(host) || !LOOPBACK.has(req.socket.remoteAddress))return false;
  if(req.headers['sec-fetch-site']==='cross-site')return false;
  const origin=req.headers.origin;
  return !origin || origin===`http://${host}` || origin===`https://${host}`;
}
function json(res,status,value){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(value));
}
async function requestJson(req,max=MAX_BODY){
  if(!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))throw new HttpError(415,'Send JSON.');
  if(Number(req.headers['content-length'])>max)throw new HttpError(413,'Request exceeds the size limit.');
  const parts=[];let size=0;
  for await(const part of req){size+=part.length;if(size>max)throw new HttpError(413,'Request exceeds the size limit.');parts.push(part);}
  try{const parsed=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error();return parsed;}
  catch{throw new HttpError(400,'Invalid JSON request.');}
}
function keyHeaders(provider,key){
  const head={'Content-Type':'application/json','Accept':'application/json'};
  if(key)head.Authorization=`Bearer ${key}`;
  if(provider==='anthropic')head['anthropic-version']='2023-06-01';
  return head;
}
function providerError(provider,status){
  const name=endpoints[provider].label;
  const message=status===401||status===403?'Check API key and model permissions.':status===429?'Rate limit or quota exceeded.':status===402?'Check account billing or credits.':status===404?'The endpoint or selected model is unavailable.':status===400?'The selected model rejected this request or its parameters.':status>=500?'Provider server is unavailable.':'Request was rejected.';
  return new HttpError(status===401||status===403?401:status===429?429:502,`${name} returned HTTP ${status}. ${message}`);
}
function image(raw){
  if(typeof raw!=='string'||raw.length>5*1024*1024||!(/^[A-Za-z0-9+/]+={0,2}$/.test(raw)))throw new HttpError(400,'Unsupported image encoding.');
  const bytes=Buffer.from(raw.slice(0,32),'base64');
  const mime=bytes[0]===0x89&&bytes[1]===0x50?'image/png':bytes[0]===0xff&&bytes[1]===0xd8?'image/jpeg':bytes.subarray(0,4).toString()==='GIF8'?'image/gif':bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'?'image/webp':null;
  if(!mime)throw new HttpError(400,'Unsupported image format. Use PNG, JPEG, GIF, or WebP.');
  return {mime,data:raw};
}
export function makeChatPayload(provider,input){
  const config=endpoints[provider];
  if(!config)throw new HttpError(404,'Unknown provider.');
  if(typeof input.model!=='string'||!input.model.trim()||input.model.length>256||/[\x00-\x1f]/.test(input.model))throw new HttpError(400,'Select an exact model ID.');
  if(!Array.isArray(input.messages)||input.messages.length<1||input.messages.length>200)throw new HttpError(400,'Invalid conversation.');
  const messages=[];
  let totalText=0;
  for(const m of input.messages){
    if(!m||!['user','assistant','system'].includes(m.role)||typeof m.content!=='string'||m.content.length>2*1024*1024)throw new HttpError(400,'Invalid message.');
    totalText+=m.content.length;if(totalText>4*1024*1024)throw new HttpError(413,'Conversation exceeds the context size limit.');
    if(m.images!==undefined&&(!Array.isArray(m.images)||m.images.length>8))throw new HttpError(400,'Invalid attachments.');
    const images=(m.images||[]).map(image);
    if(images.length&&m.role!=='user')throw new HttpError(400,'Images require a user message.');
    if(config.mode==='anthropic'){
      messages.push({role:m.role,content:images.length?[{type:'text',text:m.content||'Describe the images.'},...images.map(i=>({type:'image',source:{type:'base64',media_type:i.mime,data:i.data}}))]:m.content});
    }else{
      messages.push({role:m.role,content:images.length?[{type:'text',text:m.content||'Describe the images.'},...images.map(i=>({type:'image_url',image_url:{url:`data:${i.mime};base64,${i.data}`}}))]:m.content});
    }
  }
  const project=input.format==='json';
  const max=project?8192:4096;
  if(config.mode==='anthropic'){
    const system=messages.filter(m=>m.role==='system').map(m=>m.content).join('\n\n');
    const chat=messages.filter(m=>m.role!=='system');
    if(!chat.length)throw new HttpError(400,'No user conversation.');
    return {model:input.model,system,messages:chat,max_tokens:max,stream:true};
  }
  const payload={model:input.model,messages,stream:true};
  if(provider==='openai')payload.max_completion_tokens=max;
  else payload.max_tokens=max;
  // Enforce JSON mode only on cloud APIs that document the format. LM Studio
  // and Anthropic receive the same strict JSON instruction and validate client-side.
  if(project&&(provider==='openai'||provider==='deepseek'))payload.response_format={type:'json_object'};
  return payload;
}
async function* sse(body){
  const decoder=new TextDecoder();let buffer='',lines=[];
  const accept=(line)=>{if(line.endsWith('\r'))line=line.slice(0,-1);if(line.startsWith('data:'))lines.push(line.slice(5).replace(/^ /,''));};
  for await(const bytes of body){
    buffer+=decoder.decode(bytes,{stream:true});
    if(buffer.length>2*1024*1024)throw new Error('Oversized provider event.');
    let i;
    while((i=buffer.indexOf('\n'))>=0){
      const line=buffer.slice(0,i);buffer=buffer.slice(i+1);
      if(line===''||line==='\r'){if(lines.length){yield lines.join('\n');lines=[];}}else accept(line);
    }
  }
  buffer+=decoder.decode();if(buffer)accept(buffer);if(lines.length)yield lines.join('\n');
}
export async function* normalizeStream(provider,body){
  let done=false;let finish=false;let received=0;
  for await(const raw of sse(body)){
    if(raw==='[DONE]'){done=true;break;}
    let item;try{item=JSON.parse(raw);}catch{throw new Error('Provider returned malformed streaming data.');}
    if(item.error||item.type==='error')throw new Error('Provider interrupted generation. Check the selected model and account.');
    let content='';
    if(provider==='anthropic'){
      if(item.type==='content_block_delta'&&item.delta?.type==='text_delta')content=item.delta.text||'';
      if(item.type==='message_stop'){done=true;break;}
      if(item.type==='message_delta'&&item.delta?.stop_reason==='max_tokens')throw new Error('Model output limit reached. Request a smaller response.');
    }else{
      const choice=item.choices?.[0];
      content=typeof choice?.delta?.content==='string'?choice.delta.content:'';
      if(choice?.finish_reason==='length')throw new Error('Model output limit reached. Request a smaller response.');
      if(choice?.finish_reason==='content_filter')throw new Error('Provider stopped the response.');
      if(choice?.finish_reason==='stop')finish=true;
    }
    if(content){received+=content.length;if(received>MAX_STREAM)throw new Error('Response exceeds maximum size.');yield {message:{content},done:false};}
  }
  if(!done&&!finish)throw new Error('Provider disconnected before completing its response.');
  yield {done:true};
}
function modelItems(value){
  if(!Array.isArray(value?.data))throw new HttpError(502,'Invalid model list from provider.');
  const seen=new Set();const out=[];
  for(const item of value.data){
    const id=item?.id;
    if(typeof id==='string'&&id.length<=256&&id&& !seen.has(id)){
      seen.add(id);
      out.push({name:id,model:id,modified_at:'',size:0,digest:'',details:{family:item.owned_by||item.display_name||'',format:'',parameter_size:'',quantization_level:'',families:[]}});
    }
  }
  return out;
}
const OLLAMA_LOCAL='http://127.0.0.1:11434';
const MAX_WAV=32*1024*1024;
const MAX_MODEL_INSPECTIONS=64;
function exactName(value){return typeof value==='string'&&value.length>0&&value.length<=256&&!/[\x00-\x20\x7f]/.test(value)&&!/cloud$/i.test(value);}
function isRemote(value){return !!(value?.remote_host||value?.remote_model||value?.details?.format==='cloud');}
async function readBounded(response,max){
  if(!response.body)throw new HttpError(502,'Local model returned no data.');
  if(Number(response.headers.get('content-length'))>max){await response.body.cancel().catch(()=>{});throw new HttpError(413,'Local model output exceeds the size limit.');}
  const chunks=[];let total=0;
  for await(const chunk of response.body){total+=chunk.byteLength;if(total>max)throw new HttpError(413,'Local model output exceeds the size limit.');chunks.push(Buffer.from(chunk));}
  return Buffer.concat(chunks,total);
}
async function localJson(fetchImpl,path,{signal,body}={}){
  // Only these fixed local endpoints; never accept a hostname or path from the browser.
  if(path!=='/api/tags'&&path!=='/api/show')throw new HttpError(500,'Invalid discovery endpoint.');
  const req={redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(10_000)]),headers:{Accept:'application/json'}};
  if(body){req.method='POST';req.headers['Content-Type']='application/json';req.body=JSON.stringify(body);}
  const response=await fetchImpl(OLLAMA_LOCAL+path,req);
  if(!response.ok)throw new HttpError(502,'Local Ollama model discovery failed (HTTP '+response.status+').');
  try{return JSON.parse((await readBounded(response,4*1024*1024)).toString('utf8'));}
  catch(error){if(error instanceof HttpError)throw error;throw new HttpError(502,'Invalid response from local Ollama.');}
}
async function localModels(fetchImpl,signal){
  const result=await localJson(fetchImpl,'/api/tags',{signal});
  if(!Array.isArray(result?.models))throw new HttpError(502,'Local Ollama returned an invalid model list.');
  const names=new Set();const out=[];
  for(const model of result.models){
    const name=model?.name??model?.model;
    if(!exactName(name)||isRemote(model)||names.has(name))continue;
    names.add(name);out.push({name,capabilities:model.capabilities});
  }
  return out;
}
async function inspectSpeech(fetchImpl,name,signal){
  const value=await localJson(fetchImpl,'/api/show',{signal,body:{model:name}});
  if(isRemote(value)||!Array.isArray(value?.capabilities)||!value.capabilities.includes('speech'))return null;
  const voices=Array.isArray(value.voices)?[...new Set(value.voices.filter(v=>typeof v==='string'&&v.length>0&&v.length<=128&&!/[\x00-\x1f\x7f]/.test(v)))].slice(0,100):[];
  return {name,voices};
}
async function speechModels(fetchImpl,signal){
  const all=await localModels(fetchImpl,signal);
  // Known speech tags first, but /api/show is authoritative even when /api/tags advertises capabilities.
  const candidates=all.filter(m=>!Array.isArray(m.capabilities)||m.capabilities.length===0||m.capabilities.includes('speech')).sort((a,b)=>Number(b.capabilities?.includes?.('speech')??false)-Number(a.capabilities?.includes?.('speech')??false));
  const batch=candidates.slice(0,MAX_MODEL_INSPECTIONS);
  const models=[];let failures=0;
  for(let i=0;i<batch.length;i+=4){
    const results=await Promise.allSettled(batch.slice(i,i+4).map(m=>inspectSpeech(fetchImpl,m.name,signal)));
    for(const result of results){if(result.status==='fulfilled'){if(result.value)models.push(result.value);}else failures++;}
    if(signal.aborted)throw new HttpError(503,'Model discovery was interrupted.');
  }
  return {models,partial:failures>0||candidates.length>MAX_MODEL_INSPECTIONS};
}
function validateSpeechInput(body){
  if(!exactName(body.model))throw new HttpError(400,'Select an exact installed local Ollama speech model.');
  if(typeof body.input!=='string'||!body.input.trim()||[...body.input].length>4096||body.input.includes('\0'))throw new HttpError(400,'Speech text must contain between 1 and 4096 characters.');
  if(body.voice!==undefined&&(typeof body.voice!=='string'||body.voice.length>128||/[\x00-\x1f\x7f]/.test(body.voice)))throw new HttpError(400,'Invalid voice selection.');
}
export function normalizeSpeechWav(bytes){
  // Ollama writes streaming RF64-like unknown-length values in an ordinary RIFF/WAVE PCM header.
  // Validate exact PCM format/data, then replace unknown sizes with the actual transport-complete sizes.
  const bad=()=>{throw new HttpError(502,'Local Ollama returned invalid or incomplete WAV audio.');};
  if(!Buffer.isBuffer(bytes)||bytes.length<46||bytes.length>MAX_WAV||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')return bad();
  const riff=bytes.readUInt32LE(4);
  if(riff!==0xffffffff&&riff!==bytes.length-8)return bad();
  let offset=12,fmt=false;
  while(offset+8<=bytes.length){
    const id=bytes.toString('ascii',offset,offset+4);const length=bytes.readUInt32LE(offset+4);
    const start=offset+8;
    if(id==='fmt '){
      if(fmt||length<16||start+length>bytes.length)return bad();
      if(bytes.readUInt16LE(start)!==1||bytes.readUInt16LE(start+2)!==1||bytes.readUInt32LE(start+4)!==24000||bytes.readUInt32LE(start+8)!==48000||bytes.readUInt16LE(start+12)!==2||bytes.readUInt16LE(start+14)!==16)return bad();
      fmt=true;
    }
    if(id==='data'){
      if(!fmt)return bad();
      const actual=length===0xffffffff?bytes.length-start:length;
      if(actual<2||actual%2||start+actual!==bytes.length)return bad();
      const output=Buffer.from(bytes);output.writeUInt32LE(output.length-8,4);output.writeUInt32LE(actual,offset+4);
      return output;
    }
    if(length===0xffffffff||start+length+(length%2)>bytes.length)return bad();
    offset=start+length+(length%2);
  }
  return bad();
}
async function generateLocalSpeech(fetchImpl,body,signal){
  validateSpeechInput(body);
  const models=await localModels(fetchImpl,signal);
  if(!models.some(m=>m.name===body.model))throw new HttpError(400,'Selected model is not installed locally or is a cloud model.');
  const info=await inspectSpeech(fetchImpl,body.model,signal);
  if(!info)throw new HttpError(400,'The selected local model does not report speech generation support.');
  if(body.voice&& !info.voices.includes(body.voice))throw new HttpError(400,'Select a voice reported by the installed model.');
  const payload={model:body.model,input:body.input,response_format:'wav'};
  if(body.voice)payload.voice=body.voice;
  const response=await fetchImpl(OLLAMA_LOCAL+'/v1/audio/speech',{method:'POST',headers:{'Content-Type':'application/json',Accept:'audio/wav'},body:JSON.stringify(payload),redirect:'error',signal});
  if(!response.ok)throw new HttpError(502,'Local Ollama speech generation failed (HTTP '+response.status+'). Check that this Ollama version and model support speech.');
  if(!/^audio\/(?:x-)?wav(?:\s*;.*)?$/i.test(response.headers.get('content-type')||'')){await response.body?.cancel().catch(()=>{});throw new HttpError(502,'Local Ollama did not return WAV audio.');}
  return normalizeSpeechWav(await readBounded(response,MAX_WAV));
}
export function createProviderMiddleware({fetchImpl=globalThis.fetch}={}){
  // Ephemeral process memory only. Never log or return key values.
  const keys=new Map();
  const active=new Set();
  const speechActive=new Set();
  return async function(req,res,next){
    const rawUrl=req.url||'';
    if(!rawUrl.startsWith('/api/'))return next();
    if(!permitted(req))return json(res,403,{error:'Local application only; request origin denied.'});
    const path=rawUrl.split('?')[0];
    if(['/api/tags','/api/chat','/api/pull'].includes(path))return next();
    if(!path.startsWith('/api/providers/')&&!path.startsWith('/api/media/'))return json(res,404,{error:'Unknown API route.'});
    if(req.headers['x-ai-chat']!=='1')return json(res,403,{error:'Application header required.'});
    if(path.startsWith('/api/media/')){
      const discover=path==='/api/media/ollama/speech-models';
      const generate=path==='/api/media/ollama/speech';
      if(!discover&&!generate)return json(res,404,{error:'Unknown media route.'});
      if(req.method!==(discover?'GET':'POST'))return json(res,405,{error:discover?'GET required.':'POST required.'});
      if(speechActive.has(path))return json(res,409,{error:'A local speech request is already running.'});
      const controller=new AbortController();
      const close=()=>{if(!res.writableEnded)controller.abort();};
      res.on('close',close);const timer=setTimeout(()=>controller.abort(),discover?30_000:300_000);
      speechActive.add(path);
      try{
        if(discover)return json(res,200,await speechModels(fetchImpl,controller.signal));
        const bytes=await generateLocalSpeech(fetchImpl,await requestJson(req,32*1024),controller.signal);
        if(controller.signal.aborted)throw new HttpError(503,'Speech request interrupted.');
        res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':bytes.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(bytes);
      }catch(error){if(!res.destroyed)json(res,error instanceof HttpError?error.status:502,{error:error instanceof HttpError?error.message:'Unable to complete the local Ollama speech request. Check the model, server version, and connection.'});}
      finally{clearTimeout(timer);res.off('close',close);speechActive.delete(path);controller.abort();}
      return;
    }
    const match=/^\/api\/providers\/(lmstudio|openai|anthropic|deepseek)\/(key|models|chat|image)$/.exec(path);
    if(path==='/api/providers/status'&&req.method==='GET'){
      return json(res,200,{providers:Object.fromEntries(Object.entries(endpoints).map(([id,p])=>[id,{configured:keys.has(id),cloud:p.cloud}]))});
    }
    if(!match)return json(res,404,{error:'Unknown provider route.'});
    const [,provider,action]=match;const config=endpoints[provider];
    const controller=new AbortController();
    const close=()=>{if(!res.writableEnded)controller.abort();};
    res.on('close',close);
    const timer=setTimeout(()=>controller.abort(),300_000);
    let claimed=false;
    try{
      if(action==='key'){
        if(req.method==='DELETE'){keys.delete(provider);return json(res,200,{configured:false});}
        if(req.method!=='POST')throw new HttpError(405,'POST or DELETE required.');
        const value=await requestJson(req,8192);
        if(typeof value.key!=='string'||value.key.length<1||value.key.length>4096||!/^[\x21-\x7e]+$/.test(value.key))throw new HttpError(400,'Enter a valid API key or optional LM Studio token.');
        keys.set(provider,value.key);
        return json(res,200,{configured:true});
      }
      const key=keys.get(provider);
      if(config.cloud&&!key)throw new HttpError(401,`Configure the ${config.label} API key in Settings first.`);
      if(action==='models'){
        if(req.method!=='GET')throw new HttpError(405,'GET required.');
        const models=[];let query='';let pages=0;
        do{
          const upstream=await fetchImpl(config.base+'/models'+query,{headers:keyHeaders(provider,key),redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)])});
          if(!upstream.ok)throw providerError(provider,upstream.status);
          const value=await upstream.json();models.push(...modelItems(value));
          if(provider==='anthropic'&&value.has_more&&typeof value.last_id==='string'&&value.last_id.length<=256)query='?after_id='+encodeURIComponent(value.last_id);
          else query='';
        }while(query&&++pages<10);
        return json(res,200,{models:[...new Map(models.map(model=>[model.name,model])).values()],partial:!!query});
      }
      if(req.method!=='POST')throw new HttpError(405,'POST required.');
      if(active.has(provider))throw new HttpError(409,'A request to this provider is already running.');
      active.add(provider);claimed=true;
      const body=await requestJson(req,action==='image'?32*1024:MAX_BODY);
      if(config.cloud&&(action==='image'?body.consent!==true:body.cloudConsent!==true))throw new HttpError(403,'Explicit cloud consent is required.');
      if(action==='image'){
        if(provider!=='openai')throw new HttpError(404,'Image generation is not available for this provider.');
        let bytes;
        try{bytes=await generateCloudImage({payload:body,key,fetchImpl,signal:controller.signal});}
        catch(error){throw new HttpError(Number.isInteger(error?.status)&&error.status>=400&&error.status<=599?error.status:502,Number.isInteger(error?.status)&&typeof error.message==='string'?error.message:'Image generation failed.');}
        res.writeHead(200,{'Content-Type':'image/png','Content-Length':bytes.byteLength,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
        return res.end(bytes);
      }
      const payload=makeChatPayload(provider,body);
      const headers=keyHeaders(provider,key);headers.Accept='text/event-stream';
      const upstream=await fetchImpl(config.base+(config.mode==='anthropic'?'/messages':'/chat/completions'),{
        method:'POST',headers,body:JSON.stringify(payload),redirect:'error',signal:controller.signal
      });
      if(!upstream.ok)throw providerError(provider,upstream.status);
      if(!upstream.body)throw new HttpError(502,'Provider returned no response.');
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      for await(const event of normalizeStream(provider,upstream.body)){
        if(controller.signal.aborted)break;
        if(!res.write(JSON.stringify(event)+'\n'))await once(res,'drain',{signal:controller.signal});
      }
      res.end();
    }catch(error){
      if(res.destroyed)return;
      if(res.headersSent){res.end(JSON.stringify({error:'Provider stream interrupted or incomplete. Check model, connection, and output limits.'})+'\n');}
      else if(error instanceof HttpError)json(res,error.status,{error:error.message});
      else json(res,502,{error:`Unable to reach ${config.label}. Check your local server or internet connection.`});
    }finally{clearTimeout(timer);res.off('close',close);if(claimed)active.delete(provider);controller.abort();}
  };
}
export function providerProxyPlugin(){
  const middleware=createProviderMiddleware();
  return {name:'ai-chat-local-provider-proxy',configureServer(server){server.middlewares.use(middleware);},configurePreviewServer(server){server.middlewares.use(middleware);}};
}
