export const PROVIDERS = [
  {id:'ollama',name:'Ollama',cloud:false},
  {id:'lmstudio',name:'LM Studio',cloud:false},
  {id:'openai',name:'OpenAI',cloud:true},
  {id:'anthropic',name:'Claude / Anthropic',cloud:true},
  {id:'deepseek',name:'DeepSeek Cloud',cloud:true},
] as const;
export type ProviderId=typeof PROVIDERS[number]['id'];
export const getProvider=(id:ProviderId)=>PROVIDERS.find(p=>p.id===id)!;
export const normalizeProvider=(id:unknown):ProviderId=>PROVIDERS.some(p=>p.id===id)?id as ProviderId:'ollama';
export const isCloud=(id:ProviderId)=>getProvider(id).cloud;
export const providerPath=(id:ProviderId,action:string)=>`/api/providers/${id}/${action}`;
export const providerHeaders={'X-AI-Chat':'1','Content-Type':'application/json'};
async function result(response:Response){
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data)throw new Error(data?.error||'Local provider service unavailable; start Vite dev or preview locally.');
  return data;
}
export async function providerStatus():Promise<Record<string,{configured:boolean;cloud:boolean}>>{
  return (await result(await fetch('/api/providers/status',{headers:providerHeaders,cache:'no-store'}))).providers;
}
export async function setProviderKey(provider:Exclude<ProviderId,'ollama'>,key:string){
  await result(await fetch(providerPath(provider,'key'),{method:'POST',headers:providerHeaders,body:JSON.stringify({key})}));
}
export async function clearProviderKey(provider:Exclude<ProviderId,'ollama'>){
  await result(await fetch(providerPath(provider,'key'),{method:'DELETE',headers:providerHeaders}));
}
