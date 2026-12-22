import { useEffect, useRef, useState } from 'react';
import { Archive, Check, Code, Copy, Folder, Loader2, Square, X } from 'lucide-react';
import { ollamaService } from '@/services/ollama';
import { createProjectZip, parseProject, validateProject, PROJECT_LIMITS, PROJECT_SYSTEM_PROMPT } from '@/services/project';
import type { SourceProject } from '@/services/project';
import { copyText } from '@/services/code-copy';
import {getProvider,isCloud} from '@/services/providers';
import type {ProviderId} from '@/services/providers';
import { preferredModel } from '@/services/model-selection';
import {listProjects,saveProject,restoreCheckpoint,deleteCheckpoint} from '@/services/local-projects';
import type {LocalProject} from '@/services/local-projects';
import {createStaticPreview} from '@/services/static-preview';

export function ProjectBuilder({chatId,open, onClose, models, provider, currentModel, manualModel=false, initialPrompt}:{
  chatId:string|null;open:boolean;onClose:()=>void; models:string[];provider:ProviderId;currentModel?:string;manualModel?:boolean;initialPrompt:string
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const controller=useRef<AbortController|null>(null);
  const [prompt,setPrompt]=useState('');
  const [model,setModel]=useState('');
  const [project,setProject]=useState<SourceProject|null>(null);
  const [selected,setSelected]=useState('');
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [copied,setCopied]=useState('');
  const [includePrevious,setIncludePrevious]=useState(false);
  const [records,setRecords]=useState<LocalProject[]>([]);
  const [record,setRecord]=useState<LocalProject|null>(null);
  const [name,setName]=useState('');
  const [notes,setNotes]=useState('');
  const [decisions,setDecisions]=useState('');
  const [progress,setProgress]=useState('');
  const [editing,setEditing]=useState(false);
  const [draft,setDraft]=useState('');
  const [repair,setRepair]=useState('');
  const [proposed,setProposed]=useState<{path:string;content:string}|null>(null);
  const [previewPath,setPreviewPath]=useState('');
  const [saving,setSaving]=useState(false);
  const reloadRecords=()=>listProjects().then(setRecords).catch(e=>setError(e instanceof Error?e.message:'Local memory unavailable.'));
  const openRecord=(item:LocalProject)=>{
    setRecord(item);setProject(item.source);setName(item.name);setNotes(item.notes);setDecisions(item.decisions);setProgress(item.progress);setSelected(item.source.files[0].path);setEditing(false);setProposed(null);setPreviewPath('');setStatus('Loaded saved local project.');setError('');
  };
  const persist=async(source:SourceProject,label:string,base?:LocalProject|null)=>{
    const existing=base===undefined?record:base;
    const ids=Array.from(new Set([...(existing?.chatIds||[]),...(chatId?[chatId]:[])]));
    const item=await saveProject({id:existing?.id,name:name.trim()||source.name,source,notes,decisions,progress,chatIds:ids,checkpointLabel:label});
    setRecord(item);await reloadRecords();return item;
  };
  const saveMemory=async()=>{
    if(!project||saving)return;
    setSaving(true);setError('');
    try{await persist(project,'Confirm source changes');setStatus('Saved local project and associated chat.');}
    catch(e){setError(e instanceof Error?e.message:'Could not save local memory.');}finally{setSaving(false);}
  };
  const changeFile=async(path:string,content:string,label:string)=>{
    if(!project||saving)return;
    setSaving(true);setError('');
    try{
      const next=validateProject({...project,files:project.files.map(f=>f.path===path?{path,content}:f)});
      const initial=record||await persist(project,'Original source',null);
      await persist(next,label,initial);
      setProject(next);setEditing(false);setProposed(null);setStatus('Saved file change with a local checkpoint.');
    }catch(e){setError(e instanceof Error?e.message:'Could not save edit.');}finally{setSaving(false);}
  };
  const restore=async(id:string)=>{
    if(!record||saving||!window.confirm('Restore this checkpoint? The current saved source will become a new checkpoint.'))return;
    setSaving(true);try{openRecord(await restoreCheckpoint(record.id,id));await reloadRecords();}catch(e){setError(e instanceof Error?e.message:'Restore failed.');}finally{setSaving(false);}
  };
  const removeCheckpoint=async(id:string)=>{
    if(!record||saving||!window.confirm('Permanently remove this saved checkpoint?'))return;
    setSaving(true);try{setRecord(await deleteCheckpoint(record.id,id));await reloadRecords();}catch(e){setError(e instanceof Error?e.message:'Delete failed.');}finally{setSaving(false);}
  };
  // Capture the chat's prompt and installed model only when the builder opens.
  useEffect(()=>{
    if(open && dialog.current && !dialog.current.open){
      setPrompt(initialPrompt.slice(0,PROJECT_LIMITS.promptChars));
      setIncludePrevious(false);
      setModel(manualModel&&isCloud(provider)&&currentModel?currentModel:preferredModel(models,currentModel));
      setError('');
      dialog.current.showModal();
      void reloadRecords();
    }else if(!open && dialog.current?.open){dialog.current.close();}
  },[open, initialPrompt, models, currentModel,provider]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const modelChoices=manualModel&&isCloud(provider)&&currentModel&&!models.includes(currentModel)?[currentModel,...models]:models;
  const activeFile=project?.files.find(f=>f.path===selected);
  const generate=async()=>{
    if(busy||!prompt.trim()||!modelChoices.includes(model))return;
    let request=prompt;
    if(includePrevious&&project){
      const prior=JSON.stringify(project);
      if(prior.length+prompt.length>36000){setError('Previous project is too large for this context limit. Add a smaller file excerpt in the request instead.');return;}
      request+='\n\nCurrent source project chosen by user for modification; preserve unchanged files and return the complete updated project:\n'+prior;
    }
    if(isCloud(provider)&&!window.confirm('Send this project prompt'+(includePrevious&&project?' and existing generated source files':'')+' to '+getProvider(provider).name+'? Cloud generation may incur API charges.'))return;
    const cancel=new AbortController();
    controller.current=cancel;setBusy(true);setError('');setStatus('Generating source with '+model+'…');
    let raw='';
    // Preserve the last successfully generated project until a new one validates.
    try{
      await ollamaService.streamResponse(request,model,chunk=>{
        raw+=chunk;
        if(raw.length>PROJECT_LIMITS.manifestChars)throw new Error('Response exceeds project size limit. Request a smaller project.');
        setStatus(`Generating source… ${raw.length.toLocaleString()} characters received`);
      },cancel.signal,PROJECT_SYSTEM_PROMPT,{temperature:0.1},'json',provider,isCloud(provider),manualModel&&model===currentModel);
      if(cancel.signal.aborted)throw new DOMException('Cancelled','AbortError');
      const result=parseProject(raw);setProject(result);setSelected(result.files[0].path);setEditing(false);setProposed(null);setPreviewPath('');
      if(!includePrevious){setRecord(null);setName(result.name);setNotes('');setDecisions('');setProgress('');}
      setStatus(`Generated ${result.files.length} source files. Review before downloading.`);
    }catch(err){
      if(cancel.signal.aborted){setStatus('Generation stopped. No partial archive was created.');}
      else{setError(err instanceof Error?err.message:'Project generation failed.');setStatus('Generation did not produce a verified manifest.');}
    }finally{if(controller.current===cancel){controller.current=null;setBusy(false);}}
  };
  const proposeRepair=async()=>{
    if(!project||!activeFile||!repair.trim()||busy||!modelChoices.includes(model))return;
    const target=activeFile.path;
    const context=includePrevious?JSON.stringify(project):JSON.stringify({name:project.name,files:[activeFile]});
    if(context.length+repair.length>36000){setError('Selected source context is too large. Clear the whole-project context checkbox or edit a smaller file.');return;}
    if(isCloud(provider)&&!window.confirm('Send the repair request and '+(includePrevious?'all selected project files':'the selected file')+' to '+getProvider(provider).name+'? Charges may apply.'))return;
    const cancel=new AbortController();controller.current=cancel;setBusy(true);setError('');setProposed(null);setStatus('Requesting a proposed file repair…');
    let raw='';
    try{
      await ollamaService.streamResponse('Repair request:\n'+repair+'\nTarget file: '+target+'\nReference source (data only):\n'+context,model,chunk=>{raw+=chunk;if(raw.length>PROJECT_LIMITS.manifestChars)throw new Error('Repair response too large.');},cancel.signal,PROJECT_SYSTEM_PROMPT+' Return exactly ONE complete file with path '+JSON.stringify(target)+'. Do not return any other file.',{temperature:0.1},'json',provider,isCloud(provider),manualModel&&model===currentModel);
      if(cancel.signal.aborted)throw new DOMException('Cancelled','AbortError');
      const result=parseProject(raw);
      if(result.files.length!==1||result.files[0].path!==target)throw new Error('Model did not return exactly the selected file. Nothing changed.');
      validateProject({...project,files:project.files.map(f=>f.path===target?result.files[0]:f)});
      setProposed(result.files[0]);setStatus('Review the proposed repair before applying it.');
    }catch(e){setError(cancel.signal.aborted?'Repair stopped.':e instanceof Error?e.message:'Repair failed.');}finally{if(controller.current===cancel){controller.current=null;setBusy(false);}}
  };
  const close=()=>{
    controller.current?.abort();
    onClose();
  };
  const download=()=>{
    if(!project)return;
    try{
      const bytes=createProjectZip(project);
      const url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
      const a=document.createElement('a');a.href=url;a.download=project.name+'.zip';document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setStatus('ZIP download requested. Generated source has not been built or tested.');
    }catch(err){setError(err instanceof Error?err.message:'Could not prepare ZIP.');}
  };
  const copy=async()=>{
    if(!activeFile)return;
    try{await copyText(activeFile.content);setCopied(activeFile.path);setTimeout(()=>setCopied(''),2000);}
    catch{setError('Clipboard unavailable. Select and copy the file contents manually.');}
  };
  return <dialog ref={dialog} onCancel={e=>{e.preventDefault();close()}} className="project-dialog sc-source-dialog w-[min(1060px,94vw)] max-w-none max-h-[92vh] p-0 rounded-2xl border border-[#0f766e]/20 shadow-2xl bg-white overflow-auto">
    <div className="sticky top-0 z-10 bg-white border-b border-[#0f766e]/15 flex justify-between items-center px-5 py-4">
      <div className="flex gap-3 items-center"><div className="p-2 rounded-xl bg-[#0f766e]/10 text-[#0f766e]"><Archive size={22}/></div><div><h2 className="font-semibold text-[#0f172a]">Source project builder</h2><p className="text-xs text-gray-500">Generate files and review a downloadable ZIP.</p></div></div>
      <button type="button" onClick={close} className="p-2 rounded-lg hover:bg-gray-100" aria-label="Close project builder"><X size={21}/></button>
    </div>
    <div className="sc-source-body">
      <section className="sc-source-request">
      <h3>Project setup</h3>
      <label className="block text-sm font-medium">Open saved project
        <select aria-label="Open saved project" value={record?.id||''} disabled={busy||saving||editing||!!proposed} onChange={e=>{const item=records.find(x=>x.id===e.target.value);if(item&&(!project||window.confirm('Open the saved project? Unsaved source changes in the builder will be replaced.')))openRecord(item);}} className="block w-full mt-1 px-3 py-2 border rounded-lg">
          <option value="">Select a local project</option>{records.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <div className="text-xs bg-amber-50 text-amber-900 border border-amber-200 rounded-lg p-3"><strong>Source only.</strong> This browser generates text files, not compiled or tested software. It will not execute code, install packages, or deploy anything. Review generated files before using them.</div>
      <label className="block text-sm font-medium text-gray-700">{getProvider(provider).name} model
        <select value={model} onChange={e=>setModel(e.target.value)} disabled={busy} className="block mt-1 w-full py-2 px-3 border border-gray-300 rounded-lg bg-white text-sm">
          <option value="">Select model</option>{modelChoices.map(name=><option value={name} key={name}>{name}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium text-gray-700">Describe your project
        <textarea value={prompt} onChange={e=>setPrompt(e.target.value)} maxLength={PROJECT_LIMITS.promptChars} rows={5} disabled={busy} placeholder="Create a three-page company profile website with Home, About, Contact, and shared CSS…" className="block w-full mt-1 p-3 border border-gray-300 rounded-xl resize-y text-sm"/>
      </label>
      {project&&<label className="flex gap-2 text-sm items-start"><input type="checkbox" checked={includePrevious} onChange={e=>setIncludePrevious(e.target.checked)} disabled={busy}/> Include last generated project source as context (explicitly sends these files to selected model).</label>}
      {!modelChoices.length && <p className="text-sm text-amber-800">No models available from the selected provider. Refresh the model list or configure your API key.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy||saving||editing||!!proposed||!prompt.trim()||!modelChoices.includes(model)} onClick={()=>void generate()} className="px-4 py-2 flex gap-2 items-center bg-[#0f766e] text-white rounded-lg hover:bg-[#0f172a] disabled:opacity-50">
          {busy?<Loader2 size={17} className="animate-spin"/>:<Code size={17}/>} {busy?'Generating…':project?'Generate again':'Generate source files'}
        </button>
        {busy&&<button type="button" onClick={()=>controller.current?.abort()} className="flex items-center gap-2 px-3 py-2 border border-red-200 rounded-lg text-red-700"><Square size={15}/>Stop</button>}
        {project&&<button type="button" disabled={busy||saving||editing} onClick={download} className="flex gap-2 items-center px-4 py-2 bg-slate-900 text-white rounded-lg disabled:opacity-50"><Archive size={17}/>Download ZIP</button>}
      </div>
      <p role="status" aria-live="polite" className="text-sm text-gray-600">{status}</p>
      {error&&<p role="alert" className="text-sm bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg">{error} You can edit the request and try again.</p>}
      </section>
      {project&&<div className="sc-source-workspace"><section className="border border-gray-200 rounded-xl overflow-hidden">
        <header className="flex items-center gap-2 bg-gray-50 border-b border-gray-200 px-3 py-2"><Folder size={17} className="text-[#0f766e]"/><strong className="text-sm">{project.name}/</strong><span className="text-xs text-gray-500">{project.files.length} files</span></header>
        <div className="grid sm:grid-cols-[minmax(170px,235px)_1fr]">
          <ul aria-label="Generated files" className="max-h-72 sm:max-h-[420px] overflow-auto border-b sm:border-b-0 sm:border-r border-gray-200 py-1 text-sm">
            {project.files.map(file=><li key={file.path}><button type="button" onClick={()=>{setSelected(file.path);setEditing(false);setProposed(null);}} disabled={busy||saving||editing||!!proposed} title={file.path} className={`w-full text-left px-3 py-2 break-all font-mono text-xs ${selected===file.path?'bg-[#0f766e]/10 text-[#0f766e]':'hover:bg-gray-50 text-gray-700'}`}>{file.path}</button></li>)}
          </ul>
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-800 text-white">
              <span className="text-xs font-mono break-all">{activeFile?.path}</span>
              <button type="button" onClick={()=>void copy()} disabled={!activeFile} className="flex shrink-0 gap-1.5 text-xs items-center rounded-md px-2 py-1 bg-slate-700 hover:bg-slate-600">{copied===selected?<Check size={14}/>:<Copy size={14}/>} {copied===selected?'Copied':'Copy file'}</button>
            </div>
            {editing?<textarea aria-label="Edit selected file" value={draft} onChange={e=>setDraft(e.target.value)} className="w-full min-h-64 p-3 font-mono text-xs bg-slate-900 text-white"/>:<pre className="bg-[#0d1117] text-gray-200 min-h-48 max-h-[420px] overflow-auto p-4 text-xs leading-relaxed whitespace-pre"><code>{activeFile?.content}</code></pre>}
            <div className="p-3 flex flex-wrap gap-2">
              {editing?<><button disabled={saving||!activeFile} onClick={()=>activeFile&&void changeFile(activeFile.path,draft,'Manual edit: '+activeFile.path)} className="px-3 py-2 rounded-lg bg-teal-700 text-white text-xs">Apply edit and checkpoint</button><button onClick={()=>setEditing(false)} className="px-3 py-2 border rounded-lg text-xs">Cancel edit</button></>:<button disabled={!activeFile||busy||saving||!!proposed} onClick={()=>{setDraft(activeFile?.content||'');setEditing(true)}} className="px-3 py-2 border rounded-lg text-xs">Edit selected file</button>}
            </div>
            {!editing&&<div className="p-3 border-t space-y-2"><label className="block text-xs font-medium">Describe a repair to the selected file<textarea aria-label="Describe file repair" value={repair} onChange={e=>setRepair(e.target.value)} rows={2} maxLength={8000} className="w-full mt-1 p-2 border rounded-lg text-sm"/></label><button disabled={busy||saving||!repair.trim()||!!proposed} onClick={()=>void proposeRepair()} className="px-3 py-2 bg-teal-700 text-white rounded-lg text-xs disabled:opacity-50">Propose file repair</button></div>}
            {proposed&&<div className="p-3 border-t space-y-2"><h3 className="font-medium text-sm">Proposed replacement: {proposed.path}</h3><pre className="max-h-64 overflow-auto p-3 rounded bg-slate-100 text-xs whitespace-pre-wrap">{proposed.content}</pre><button disabled={saving} onClick={()=>void changeFile(proposed.path,proposed.content,'Model repair: '+proposed.path)} className="px-3 py-2 bg-teal-700 text-white rounded-lg text-xs">Apply repair and checkpoint</button> <button onClick={()=>setProposed(null)} className="px-3 py-2 border rounded-lg text-xs">Discard</button></div>}
          </div>
        </div>
      </section>
      <section className="border rounded-xl p-4 space-y-3"><h3 className="font-semibold text-sm">Static website preview</h3><p className="text-xs text-gray-500">HTML/CSS only. Scripts, external network requests, links and forms cannot run. Not a build or backend test.</p>
        <select aria-label="Preview HTML file" value={previewPath} onChange={e=>setPreviewPath(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm"><option value="">Choose a static HTML page</option>{project.files.filter(f=>/\.html?$/i.test(f.path)).map(f=><option value={f.path} key={f.path}>{f.path}</option>)}</select>
        {previewPath&&project.files.some(f=>f.path===previewPath)&&<iframe title="Isolated static website preview" sandbox="" referrerPolicy="no-referrer" srcDoc={createStaticPreview(project,previewPath)} className="w-full h-96 bg-white border rounded-lg"/>}
      </section>
      <section className="border rounded-xl p-4 space-y-3"><h3 className="font-semibold text-sm">Save to local project memory</h3><p className="text-xs text-gray-500">Saved on this browser only. Associate this chat, record decisions, and resume later.</p>
        <label className="block text-sm">Project name<input aria-label="Project memory name" value={name} onChange={e=>setName(e.target.value)} maxLength={120} className="block w-full mt-1 border p-2 rounded-lg"/></label>
        {[[notes,setNotes,'Notes'],[decisions,setDecisions,'Decisions'],[progress,setProgress,'Progress']].map(([value,setter,label])=><label key={String(label)} className="block text-sm">{String(label)}<textarea value={String(value)} onChange={e=>(setter as (v:string)=>void)(e.target.value)} maxLength={8000} rows={2} className="block w-full mt-1 border p-2 rounded-lg"/></label>)}
        <button disabled={saving||busy||editing} onClick={()=>void saveMemory()} className="px-3 py-2 bg-teal-700 text-white rounded-lg text-sm disabled:opacity-50">Save project to memory</button>
        {!!record?.checkpoints.length&&<div className="space-y-2"><h4 className="text-sm font-medium">Checkpoints</h4>{record.checkpoints.map(c=><div key={c.id} className="flex flex-wrap gap-2 items-center text-xs"><span className="flex-1">{c.label} · {new Date(c.createdAt).toLocaleString()}</span><button disabled={saving||busy||editing} onClick={()=>void restore(c.id)} className="px-2 py-1 border rounded">Restore</button><button disabled={saving||busy||editing} onClick={()=>void removeCheckpoint(c.id)} className="px-2 py-1 border rounded text-red-700">Delete checkpoint</button></div>)}</div>}
      </section></div>}
    </div>
  </dialog>
}
