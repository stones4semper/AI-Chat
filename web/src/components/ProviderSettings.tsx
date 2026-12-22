import {useEffect,useRef,useState} from 'react';
import {KeyRound,Settings,X,RefreshCw,Monitor,Cloud} from 'lucide-react';
import {PROVIDERS,clearProviderKey,providerStatus,setProviderKey,isCloud} from '@/services/providers';
import type {ProviderId} from '@/services/providers';
import {ollamaService} from '@/services/ollama';

export function ProviderSettings({open,onClose,onChanged,activeProvider='ollama'}:{open:boolean;onClose:()=>void;onChanged:()=>void;activeProvider?:ProviderId}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [chosen,setChosen]=useState<ProviderId>('ollama');
  const [key,setKey]=useState('');
  const [configured,setConfigured]=useState<Record<string,{configured:boolean;cloud:boolean}>>({});
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [localAuth,setLocalAuth]=useState(false);
  const [models,setModels]=useState<string[]>([]);
  const [discovering,setDiscovering]=useState(false);
  const [discoveryError,setDiscoveryError]=useState('');
  const modelRequest=useRef(0);
  const refresh=async()=>{try{setConfigured(await providerStatus());}catch(e){setError(e instanceof Error?e.message:'Cannot load Settings.');}};
  const discover=async(id:ProviderId)=>{
    if(isCloud(id))return;
    const token=++modelRequest.current;setDiscovering(true);setDiscoveryError('');setModels([]);
    try{const found=await ollamaService.getModels(id);if(token===modelRequest.current)setModels(found.map(m=>m.name));}
    catch(e){if(token===modelRequest.current)setDiscoveryError(e instanceof Error?e.message:'Unable to discover local models.');}
    finally{if(token===modelRequest.current)setDiscovering(false);}
  };
  useEffect(()=>{
    if(open&&!dialog.current?.open){dialog.current?.showModal();setChosen(activeProvider);setKey('');setError('');setStatus('');setLocalAuth(false);void refresh();}
    else if(!open&&dialog.current?.open)dialog.current.close();
  },[open,activeProvider]);
  useEffect(()=>{if(open&&!isCloud(chosen))void discover(chosen);else{modelRequest.current++;setDiscovering(false);setModels([]);setDiscoveryError('');}},[open,chosen]);
  const close=()=>{setKey('');setLocalAuth(false);onClose();};
  const save=async(clear=false)=>{
    if(chosen==='ollama'||(!isCloud(chosen)&&!localAuth)||busy||(!clear&&!key.trim()))return;
    setBusy(true);setStatus('');setError('');
    try{if(clear)await clearProviderKey(chosen);else await setProviderKey(chosen,key.trim());
      setKey('');await refresh();setStatus(clear?'Key cleared.':'Key stored in local server memory for this session.');onChanged();if(chosen==='lmstudio')void discover(chosen);
    }catch(error){setError(error instanceof Error?error.message:'Unable to save API key.');}
    finally{setBusy(false);}
  };
  const showKey=isCloud(chosen)||(chosen==='lmstudio'&&localAuth);
  return <dialog ref={dialog} onCancel={e=>{e.preventDefault();close();}} className="project-dialog w-[min(670px,94vw)] max-w-none max-h-[90vh] overflow-auto bg-white p-0 shadow-2xl rounded-2xl border border-gray-200">
    <header className="flex items-center justify-between p-5 border-b border-gray-200"><div className="flex items-center gap-3 text-[#0f766e]"><Settings size={24}/><h2 className="text-xl font-semibold">Provider Settings</h2></div><button type="button" onClick={close} aria-label="Close settings" className="p-2 hover:bg-gray-100 rounded-lg"><X size={20}/></button></header>
    <div className="p-5 space-y-4">
      <section className="rounded-xl border border-slate-200 p-4 space-y-3"><h3 className="font-semibold flex items-center gap-2 text-slate-800"><Monitor size={17}/>Local providers · No API key required</h3><div className="grid sm:grid-cols-2 gap-2">{[{id:'ollama',name:'Ollama',endpoint:'http://127.0.0.1:11434'},{id:'lmstudio',name:'LM Studio',endpoint:'http://127.0.0.1:1234'}].map(p=><button type="button" onClick={()=>{setChosen(p.id as ProviderId);setKey('');setLocalAuth(false);setError('');setStatus('');}} key={p.id} className={'text-left p-3 rounded-lg border '+(chosen===p.id?'bg-teal-50 border-teal-300':'bg-slate-50 border-slate-200')}><strong className="text-sm text-slate-800">{p.name}</strong><p className="font-mono text-xs text-slate-500 mt-1">{p.endpoint}</p><p className="text-xs text-slate-600 mt-1">Automatic model discovery</p></button>)}</div></section>
      <label className="block text-sm font-medium text-gray-700">Provider<select aria-label="Provider" value={chosen} onChange={e=>{setChosen(e.target.value as ProviderId);setKey('');setError('');setStatus('');setLocalAuth(false);}} disabled={busy} className="block w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg"><optgroup label="Local providers · no key">{PROVIDERS.filter(p=>!p.cloud).map(p=><option key={p.id} value={p.id}>{p.name} (local)</option>)}</optgroup><optgroup label="Cloud providers · API key">{PROVIDERS.filter(p=>p.cloud).map(p=><option key={p.id} value={p.id}>{p.name}{configured[p.id]?.configured?' — key configured':''}</option>)}</optgroup></select></label>
      {!isCloud(chosen)&&<section className="p-3 rounded-xl border border-slate-200 text-sm space-y-2"><div className="flex items-center justify-between"><strong>Discovered models</strong><button type="button" aria-label="Refresh local models" disabled={discovering} onClick={()=>void discover(chosen)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-100 text-teal-700"><RefreshCw size={14} className={discovering?'animate-spin':''}/>Refresh</button></div><p className="text-xs text-slate-500">Start the local server, load a model in LM Studio, then choose the exact model in the chat composer.</p>{discovering?<p role="status" className="text-xs text-slate-500">Discovering local models…</p>:discoveryError?<p role="alert" className="text-xs text-amber-700">{discoveryError}</p>:models.length?<ul aria-label="Local discovered models" className="font-mono text-xs max-h-32 overflow-auto space-y-1">{models.map(name=><li key={name} className="px-2 py-1 rounded bg-slate-50">{name}</li>)}</ul>:<p className="text-xs text-slate-500">No models returned. Load or install one, then refresh.</p>}
      {chosen==='lmstudio'&&<button type="button" aria-expanded={localAuth} onClick={()=>{setLocalAuth(v=>!v);setKey('');setError('');setStatus('');}} className="text-xs text-slate-500 underline">{localAuth?'Hide advanced local authentication':'Advanced: optional local authentication'+(configured.lmstudio?.configured?' (configured)':'')}</button>}</section>}
      {isCloud(chosen)&&<div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-sm"><strong className="flex gap-2 items-center"><Cloud size={16}/>Cloud providers require their own API key</strong><p className="mt-1">When selected, prompts, conversation history and attachments are sent to that provider. API usage may incur charges. No automatic cloud fallback.</p></div>}
      {showKey&&<><label className="block text-sm font-medium">{chosen==='lmstudio'?'Local API key (optional token)':'API key (required)'}<input type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)} disabled={busy} placeholder={configured[chosen]?.configured?'Key configured; enter a replacement':'Enter API key'} className="block w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg"/></label>
      <p className="text-xs text-gray-500">Keys stay in local server process memory until cleared or restarted. Nothing is stored in chat history, localStorage, source code or browser build.</p>
      <div className="flex items-center gap-2"><button disabled={busy||!key.trim()} onClick={()=>void save()} className="flex gap-2 items-center px-4 py-2 rounded-lg text-white bg-[#0f766e] disabled:opacity-50"><KeyRound size={17}/>Save key</button><button disabled={busy||!configured[chosen]?.configured} onClick={()=>void save(true)} className="px-3 py-2 border border-red-200 rounded-lg text-red-600 disabled:opacity-50">Clear key</button></div></>}
      {status&&<p role="status" className="text-sm text-[#0f766e]">{status}</p>}
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  </dialog>;
}
