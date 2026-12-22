import {useEffect,useRef,useState} from 'react';
import {AudioLines,Download,Image,LoaderCircle,RefreshCw,Video,X} from 'lucide-react';
import {discoverSpeechModels,generateSpeech,SPEECH_LIMIT} from '../services/media';
import type {SpeechModel} from '../services/media';
import type {ProviderId} from '../services/providers';
import {ImageGenerationPanel} from './ImageGenerationPanel';

type MediaTab='speech'|'image'|'video';

function SpeechPanel(){
  const [models,setModels]=useState<SpeechModel[]>([]);
  const [model,setModel]=useState('');
  const [voice,setVoice]=useState('');
  const [input,setInput]=useState('');
  const [loading,setLoading]=useState(false);
  const [generating,setGenerating]=useState(false);
  const [partial,setPartial]=useState(false);
  const [error,setError]=useState('');
  const [result,setResult]=useState<{url:string;size:number}|null>(null);
  const current=useRef<AbortController|null>(null);
  const outputUrl=useRef<string|null>(null);
  const active=useRef(true);
  function clearOutput(){
    if(outputUrl.current)URL.revokeObjectURL(outputUrl.current);
    outputUrl.current=null;setResult(null);
  }
  const refresh=async()=>{
    current.current?.abort();const ctl=new AbortController();current.current=ctl;
    setLoading(true);setError('');setPartial(false);clearOutput();setModels([]);setModel('');setVoice('');
    try{
      const found=await discoverSpeechModels(ctl.signal);if(ctl.signal.aborted||!active.current)return;
      setModels(found.models);setPartial(found.partial);setModel(found.models[0]?.name||'');
    }catch(err){if(!ctl.signal.aborted&&active.current)setError(err instanceof Error?err.message:'Speech discovery failed.');}
    finally{if(!ctl.signal.aborted&&active.current)setLoading(false);}
  };
  useEffect(()=>{
    active.current=true;void refresh();
    return()=>{active.current=false;current.current?.abort();if(outputUrl.current){URL.revokeObjectURL(outputUrl.current);outputUrl.current=null;}};
  },[]);
  const generate=async()=>{
    if(!model||!input.trim()||[...input].length>SPEECH_LIMIT||loading||generating)return;
    current.current?.abort();const ctl=new AbortController();current.current=ctl;
    clearOutput();setGenerating(true);setError('');
    try{
      const blob=await generateSpeech(model,input,voice,ctl.signal);if(ctl.signal.aborted||!active.current)return;
      outputUrl.current=URL.createObjectURL(blob);setResult({url:outputUrl.current,size:blob.size});
    }catch(err){if(!ctl.signal.aborted&&active.current)setError(err instanceof Error?err.message:'Speech generation failed.');}
    finally{if(active.current&&!ctl.signal.aborted)setGenerating(false);}
  };
  const selected=models.find(item=>item.name===model);
  const count=[...input].length;
  return <section className="space-y-4" aria-label="Local speech generation">
    <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-slate-700">
      <strong>Local Ollama · text to speech</strong>
      <p className="mt-1 text-xs leading-relaxed">Uses an installed model that reports speech support. Your text is explicitly sent to Ollama at 127.0.0.1:11434. No downloads, cloud fallback or API key. Requires an Ollama version and hardware supported by that speech model.</p>
    </div>
    <div className="flex items-center gap-2 justify-between">
      <label className="font-semibold text-xs text-slate-600" htmlFor="speech-model">Installed speech model</label>
      <button type="button" onClick={()=>void refresh()} disabled={loading||generating} className="text-xs font-semibold text-[#0f766e] hover:underline disabled:opacity-50 flex gap-1 items-center"><RefreshCw size={13} className={loading?'animate-spin':''}/> Refresh</button>
    </div>
    <select id="speech-model" value={model} disabled={loading||generating||!models.length} onChange={e=>{setModel(e.target.value);setVoice('');clearOutput();}} className="w-full rounded-lg border border-slate-300 p-2 text-sm text-slate-800 bg-white">
      {!models.length&&<option value="">{loading?'Discovering models…':'No compatible model found'}</option>}
      {models.map(item=><option key={item.name} value={item.name}>{item.name}</option>)}
    </select>
    {!loading&&!models.length&&!error&&<p className="text-xs text-amber-800">No installed local models reported speech support. Ordinary chat models cannot generate audio. Install a compatible Ollama speech model yourself if your system supports it.</p>}
    {partial&&<p className="text-xs text-amber-700">Some model capabilities could not be checked. Only verified speech-capable models appear here.</p>}
    <label className="block text-xs font-semibold text-slate-600">Voice
      <select value={voice} disabled={generating||loading||!selected} onChange={e=>{setVoice(e.target.value);clearOutput();}} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm text-slate-800 bg-white">
        <option value="">Model default</option>{selected?.voices.map(item=><option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    <label className="block text-xs font-semibold text-slate-600">Text to speak
      <textarea value={input} onChange={e=>{setInput(e.target.value);clearOutput();}} disabled={generating} rows={4} placeholder="Enter the words you want the model to speak…" className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-800 resize-y"/>
      <span className={'block mt-1 text-right '+(count>SPEECH_LIMIT?'text-red-600':'text-slate-500')}>{count} / {SPEECH_LIMIT}</span>
    </label>
    <button type="button" disabled={loading||generating||!selected||!input.trim()||count>SPEECH_LIMIT} onClick={()=>void generate()} className="rounded-lg bg-[#0f766e] text-white py-2 px-4 text-sm font-semibold flex gap-2 items-center disabled:opacity-50">{generating?<LoaderCircle className="animate-spin" size={16}/>:<AudioLines size={16}/>} {generating?'Generating speech…':'Generate speech'}</button>
    {error&&<p role="alert" className="text-sm text-red-700 p-3 border border-red-200 bg-red-50 rounded-lg">{error}</p>}
    {result&&<div className="rounded-xl border border-slate-200 p-3 bg-slate-50 space-y-2">
      <p className="text-xs text-slate-600 font-semibold">Generated WAV · {(result.size/1024).toFixed(1)} KB</p>
      <audio className="w-full" controls preload="metadata" src={result.url} aria-label="Generated speech"/>
      <a download="stonecontext-speech.wav" href={result.url} className="inline-flex text-sm items-center gap-2 text-[#0f766e] font-semibold hover:underline"><Download size={15}/> Download WAV</a>
    </div>}
  </section>;
}

export function MediaDialog({open,onClose,provider:_provider}:{open:boolean;onClose:()=>void;provider?:ProviderId}){
  const [tab,setTab]=useState<MediaTab>('speech');
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    if(!open||!dialog.current)return;
    setTab('speech');const element=dialog.current;
    if(!element.open)element.showModal();
    return()=>{if(element.open)element.close();};
  },[open]);
  if(!open)return null;
  return <dialog ref={dialog} aria-label="Generate media" className="project-dialog bg-white rounded-2xl border border-slate-200 shadow-2xl w-[calc(100%_-_24px)] max-w-lg max-h-[90vh] overflow-y-auto p-0"
    onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div>
      <header className="flex items-center justify-between p-4 border-b border-slate-200"><div><h2 className="font-bold text-slate-800">Generate media</h2><p className="text-xs text-slate-500">Uses dedicated models and explicit requests.</p></div><button type="button" onClick={onClose} aria-label="Close media" className="rounded-lg p-2 hover:bg-slate-100 text-slate-500"><X size={18}/></button></header>
      <div role="tablist" aria-label="Media type" className="flex gap-2 p-3 border-b border-slate-200">
        {([{key:'speech',label:'Speech',icon:AudioLines},{key:'image',label:'Image',icon:Image},{key:'video',label:'Video',icon:Video}] as const).map(({key,label,icon:Icon})=><button key={key} type="button" role="tab" aria-selected={tab===key} onClick={()=>setTab(key)} className={'flex-1 rounded-lg flex items-center justify-center gap-2 px-2 py-2 text-xs font-semibold '+(tab===key?'bg-teal-100 text-teal-800':'text-slate-500 hover:bg-slate-100')}><Icon size={15}/>{label}</button>)}
      </div>
      <div className="p-4" role="tabpanel" aria-label={tab}>{tab==='speech'?<SpeechPanel/>:tab==='image'?<ImageGenerationPanel/>:<div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700"><strong>Video generation is not available in this build.</strong><p className="mt-1">A dedicated video generation provider and compatible model are required. Chat models can draft scripts and prompts but do not create video files. StoneContext will not fabricate an output.</p></div>}</div>
    </div>
  </dialog>;
}
