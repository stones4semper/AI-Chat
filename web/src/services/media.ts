import {providerHeaders} from './providers';
export type SpeechModel={name:string;voices:string[]};
export type SpeechDiscovery={models:SpeechModel[];partial:boolean};
export const SPEECH_LIMIT=4096;
const MAX_WAV=32*1024*1024;
async function responseError(response:Response):Promise<Error>{
  let data:unknown;
  try{data=await response.json();}catch{/* local proxy may be unavailable */}
  const detail=(data as {error?:unknown}|null)?.error;
  return new Error(typeof detail==='string'&&detail.length<512?detail:'Local speech service unavailable. Check Ollama and restart StoneContext.');
}
export async function discoverSpeechModels(signal?:AbortSignal):Promise<SpeechDiscovery>{
  const response=await fetch('/api/media/ollama/speech-models',{method:'GET',headers:providerHeaders,cache:'no-store',signal});
  if(!response.ok)throw await responseError(response);
  const json=await response.json() as Partial<SpeechDiscovery>;
  if(!Array.isArray(json.models)||json.models.some(item=>typeof item?.name!=='string'||!Array.isArray(item.voices)||item.voices.some(voice=>typeof voice!=='string')))throw new Error('Invalid local speech model list.');
  return {models:json.models,partial:json.partial===true};
}
export async function generateSpeech(model:string,input:string,voice:string,signal?:AbortSignal):Promise<Blob>{
  if(!input.trim()||[...input].length>SPEECH_LIMIT)throw new Error('Enter text up to 4096 characters.');
  const response=await fetch('/api/media/ollama/speech',{method:'POST',headers:providerHeaders,body:JSON.stringify({model,input,...(voice?{voice}:{})}),cache:'no-store',signal});
  if(!response.ok)throw await responseError(response);
  if(response.headers.get('content-type')!=='audio/wav'||Number(response.headers.get('content-length'))>MAX_WAV||!response.body){await response.body?.cancel().catch(()=>{});throw new Error('The speech service did not return valid WAV audio.');}
  const reader=response.body.getReader();const parts:Uint8Array<ArrayBuffer>[]=[];let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>MAX_WAV){await reader.cancel();throw new Error('Audio output exceeds the size limit.');}
      parts.push(new Uint8Array(value));
    }
  }finally{reader.releaseLock();}
  const output=new Blob(parts,{type:'audio/wav'});
  if(output.size<46)throw new Error('The speech model returned incomplete audio.');
  const header=new Uint8Array(await output.slice(0,12).arrayBuffer());
  if(new TextDecoder().decode(header.slice(0,4))!=='RIFF'||new TextDecoder().decode(header.slice(8,12))!=='WAVE')throw new Error('The speech model returned invalid audio.');
  return output;
}
