// Persist only chat text and folder metadata; no drafts, attachments, plans or credentials.
const encoder=new TextEncoder();
const cut=(str,n)=>{let s=String(str??"");while(encoder.encode(s).length>n)s=s.slice(0,Math.max(0,Math.floor(s.length*.75)));return s;};
export function historySnapshot(projects,threads,active){
 const ps=projects.slice(0,150).map(p=>({name:cut(p.name,400),root:p.root,pinned:!!p.pinned,folders:(p.folders??[]).slice(0,12)}));
 const roots=new Set(ps.flatMap(p=>[p.root,...p.folders]));
 const ts=[...(active&&(active.messages?.length||active.pinned||active.title!=="New conversation")?[active]:[]),...threads].filter(t=>!t.root||roots.has(t.root)).slice(0,150).map(t=>({
 id:t.id,title:cut(t.title,400),root:t.root??null,archived:!!t.archived,pinned:!!t.pinned,locked:!!t.locked,messages:t.messages.slice(-60).map(m=>({role:m.role,content:cut(m.content,32768),provider:m.provider??null,model:m.model??null,error:m.error??null,localOnly:!!m.localOnly}))
 }));
 let bytes=encoder.encode(JSON.stringify({projects:ps,threads:ts})).length;
 while(bytes>11*1024*1024&&ts.length>1){ts.pop();bytes=encoder.encode(JSON.stringify({projects:ps,threads:ts})).length}
 return {projects:ps,threads:ts};
}
