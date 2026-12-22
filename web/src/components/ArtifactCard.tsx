import {useState,useEffect,useRef} from 'react';
import {BookOpen,Mail,FileText,Clapperboard,Mic2,Music2,Copy,Check,Download} from 'lucide-react';
import {ARTIFACT_TYPES,artifactFilename} from '@/services/artifacts';
import type {ArtifactType} from '@/services/artifacts';
import {copyText} from '@/services/code-copy';

const ICONS={story:BookOpen,script:Clapperboard,screenplay:Clapperboard,email:Mail,article:FileText,letter:Mail,poem:BookOpen,speech:Mic2,lyrics:Music2,document:FileText,prompt:FileText,report:FileText,post:FileText,other:FileText};
export function ArtifactCard({type,content,complete,streaming}:{type:ArtifactType;content:string;complete:boolean;streaming:boolean}){
  const [copied,setCopied]=useState(false),[error,setError]=useState('');
  const reset=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>()=>{if(reset.current)clearTimeout(reset.current)},[]);
  const label=ARTIFACT_TYPES[type];
  const Icon=ICONS[type];
  const actionable=complete&&!streaming&&content.length>0;
  const copy=async()=>{if(!actionable)return;setError('');try{await copyText(content);setCopied(true);if(reset.current)clearTimeout(reset.current);reset.current=setTimeout(()=>setCopied(false),1800);}catch{setError('Could not copy. Select the text manually.');}};
  const download=()=>{if(!actionable)return;setError('');let url:string|undefined;try{url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=artifactFilename(type);document.body.append(a);a.click();a.remove();const release=url;setTimeout(()=>URL.revokeObjectURL(release),1000);}catch{if(url)URL.revokeObjectURL(url);setError('Text download failed. Copy the text instead.');}};
  return <section aria-label={label+' artifact'} className="sc-artifact-card not-prose">
    <header className="sc-artifact-header"><div className="sc-artifact-icon"><Icon size={18}/></div><div className="sc-artifact-title"><strong>{label}</strong><span>{streaming?'Writing…':!complete?'Incomplete draft · check the output':'Generated text · editable after download'}</span></div><div className="sc-artifact-actions"><button type="button" disabled={!actionable} title={'Copy '+label.toLowerCase()} aria-label={'Copy '+label.toLowerCase()} onClick={()=>void copy()}>{copied?<Check size={15}/>:<Copy size={15}/>}<span>{copied?'Copied':'Copy'}</span></button><button type="button" disabled={!actionable} title="Download text" aria-label={'Download '+label.toLowerCase()} onClick={download}><Download size={15}/><span>Download</span></button></div></header>
    <div className="sc-artifact-content">{content||'Waiting for content…'}</div>
    {error&&<p role="alert" className="sc-artifact-error">{error}</p>}
  </section>;
}
