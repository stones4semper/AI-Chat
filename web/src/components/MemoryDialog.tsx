import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Search, X, Trash2 } from 'lucide-react';
import { listProjects, searchMemory, buildRecallContext, deleteProject } from '@/services/local-projects';
import type { LocalProject, RecallResult } from '@/services/local-projects';
import type { Chat } from '@/types';

interface MemoryDialogProps {
  open: boolean;
  onClose: () => void;
  chats: Chat[];
  currentChatId?: string | null;
  onAttach: (text: string) => void;
}
export function MemoryDialog({open,onClose,chats,currentChatId,onAttach}:MemoryDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [projects,setProjects] = useState<LocalProject[]>([]);
  const [query,setQuery] = useState('');
  const [chosen,setChosen] = useState<RecallResult[]>([]);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const [managing,setManaging] = useState(false);
  useEffect(()=>{
    if (!open && dialog.current?.open) dialog.current.close();
    if (!open) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    let active = true;
    setLoading(true);setError('');setProjects([]);setChosen([]);setQuery('');setManaging(false);
    listProjects().then(list=>{if(active)setProjects(list);}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Unable to load local project memory.');}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[open]);
  const results=useMemo(()=>searchMemory(projects,chats,query,currentChatId),[projects,chats,query,currentChatId]);
  const select=(r:RecallResult)=>{
    setError('');
    if(chosen.some(c=>c.id===r.id)){setChosen(old=>old.filter(c=>c.id!==r.id));return;}
    try{buildRecallContext([...chosen,r]);setChosen(old=>[...old,r]);}catch(e){setError(e instanceof Error?e.message:'Select fewer snippets.');}
  };
  const attach=()=>{
    try{
      const text=buildRecallContext(chosen);
      if(!text)return;
      onAttach(text);
      onClose();
    }catch(e){setError(e instanceof Error?e.message:'Cannot attach memory.');}
  };
  const remove=async(project:LocalProject)=>{
    if(!window.confirm('Remove saved project "'+project.name+'" and its checkpoints from local memory? This will not delete any chats or ZIP downloads.'))return;
    setLoading(true);setError('');
    try{await deleteProject(project.id);setProjects(await listProjects());setChosen(old=>old.filter(r=>r.id!=='project:'+project.id&&!r.id.startsWith('project:'+project.id+':')));}
    catch(e){setError(e instanceof Error?e.message:'Could not remove project.');}
    finally{setLoading(false);}
  };
  return <dialog ref={dialog} onCancel={e=>{e.preventDefault();onClose();}} aria-label="Project memory" className="project-dialog w-[min(760px,94vw)] max-w-none max-h-[90vh] rounded-2xl p-0 overflow-auto border border-slate-200 bg-white shadow-2xl">
    <header className="sticky top-0 bg-white z-10 p-5 border-b flex justify-between gap-2 items-center">
      <div className="flex items-center gap-3"><BookOpen size={23} className="text-[#0f766e]"/><div><h2 className="text-lg font-semibold">Local memory</h2><p className="text-xs text-slate-500">Search saved projects and conversations</p></div></div>
      <button type="button" onClick={onClose} aria-label="Close memory" className="rounded-lg p-2 hover:bg-slate-100"><X size={20}/></button>
    </header>
    <div className="p-5 space-y-4">
      <p className="text-sm text-slate-600 border bg-slate-50 border-slate-200 p-3 rounded-lg">Nothing is automatically sent to a model. Search happens locally in this browser; select only the snippets you want to attach to your next message. External ChatGPT history is not accessible.</p>
      <label className="flex items-center gap-2 rounded-lg border border-slate-300 px-3"><Search size={17}/><input aria-label="Search local memory" value={query} onChange={e=>setQuery(e.target.value)} maxLength={200} placeholder="Remember Forex AI, a project name, or a past topic…" className="w-full p-2 outline-none text-sm"/></label>
      <div className="flex items-center justify-between text-sm text-slate-500"><span>{loading?'Loading saved projects…':results.length+' matches'}</span><button type="button" className="text-[#0f766e] underline" onClick={()=>setManaging(v=>!v)}>{managing?'Hide saved projects':'Manage saved projects'}</button></div>
      {error&&<p role="alert" className="text-sm p-3 text-red-800 bg-red-50 rounded-lg">{error}</p>}
      {managing&&<section className="space-y-2 border rounded-lg p-3"><h3 className="font-medium text-sm">Saved projects ({projects.length}/25)</h3>{projects.length===0&&<p className="text-xs text-slate-500">Save generated source through the project builder.</p>}{projects.map(p=><div key={p.id} className="flex items-center justify-between gap-2 text-sm"><span className="break-all">{p.name} · {p.checkpoints.length} checkpoints</span><button disabled={loading} type="button" aria-label={'Remove project '+p.name} onClick={()=>void remove(p)} className="rounded-lg p-2 text-red-700 hover:bg-red-50"><Trash2 size={16}/></button></div>)}</section>}
      <div className="space-y-2 max-h-[34vh] overflow-auto">{results.map(r=><label key={r.id} className="flex gap-3 border border-slate-200 cursor-pointer rounded-lg p-3 hover:bg-slate-50"><input type="checkbox" className="mt-1 shrink-0" checked={chosen.some(c=>c.id===r.id)} onChange={()=>select(r)}/><div className="min-w-0"><div className="text-sm font-semibold break-all">{r.title} <span className="font-normal text-xs text-[#0f766e]">{r.kind}</span></div><p className="text-xs whitespace-pre-wrap break-words text-slate-600 mt-1">{r.snippet}</p></div></label>)}{!loading&&!results.length&&<p className="text-sm p-3 text-center text-slate-500">No matching saved projects or prior chats.</p>}</div>
      {chosen.length>0&&<section className="border border-[#0f766e]/20 rounded-lg p-3 space-y-2"><h3 className="font-medium text-sm">Selected snippets ({chosen.length})</h3>{chosen.map(r=><div key={r.id} className="flex items-center justify-between gap-2 text-xs"><span className="break-all">{r.title}</span><button type="button" aria-label={'Remove selection '+r.title} className="rounded p-1 hover:bg-slate-100" onClick={()=>select(r)}><X size={16}/></button></div>)}<details><summary className="text-xs cursor-pointer text-[#0f766e]">Review exact attachment text</summary><pre className="text-xs mt-2 whitespace-pre-wrap break-words max-h-48 overflow-auto">{buildRecallContext(chosen)}</pre></details></section>}
      <div className="flex gap-2 justify-end"><button type="button" onClick={onClose} className="text-sm border rounded-lg px-4 py-2">Cancel</button><button type="button" disabled={!chosen.length} onClick={attach} className="text-sm text-white bg-[#0f766e] disabled:opacity-50 rounded-lg px-4 py-2">Attach selected context</button></div>
    </div>
  </dialog>;
}
