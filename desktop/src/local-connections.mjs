export const localProviders=Object.freeze(["ollama","lm_studio"]);
export async function discoverLocalModels(provider,invoke){
 if(!localProviders.includes(provider))throw new Error("Only local providers are supported here");
 try{const result=await invoke("provider_models",{provider});const models=Array.isArray(result)?result.filter(v=>typeof v==="string"&&v.length>0):[];return {models,status:models.length?"ready":"empty",error:""};}
 catch(error){return {models:[],status:"offline",error:String(error)};}
}
