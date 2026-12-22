// Context selection is provider-independent. Never attach file bodies from old plans.
export const byteLength=s=>new TextEncoder().encode(s).length;
export function boundedHistory(messages,maxBytes){
  const out=[];let bytes=0;
  for(const item of messages.filter(m=>!m.error&&!m.localOnly).slice(-16).reverse()){
    const content=item.plan?item.content+"\nProposed files (not proof of writes): "+item.plan.files.map(f=>f.path).join(", ")+"\nSuggested commands (not proof of execution): "+item.plan.commands.join(", "):item.content;
    const size=byteLength(content);
    if(bytes+size>maxBytes)break;
    bytes+=size;out.unshift({role:item.role,content});
  }
  return out;
}
export function projectProgress(scene,process){
  return "\n\nVisible workspace filenames: "+scene.files.slice(0,120).map(f=>f.path).join(", ")+"\n\nRecent native project activity (recorded outcomes, not model assertions): "+scene.audit.filter(a=>["write","restore","command"].includes(a.action)).slice(-20).map(a=>a.action+" "+a.detail+" — "+a.outcome).join("\n")+(process?"\nLatest process status: "+process.status+", exit code "+String(process.exitCode):"");
}
export function shouldConfirmSwitch(isCloud,messages,prompt,attachment,root){
  return Boolean(isCloud&&(messages.length||prompt.trim()||attachment||root));
}
