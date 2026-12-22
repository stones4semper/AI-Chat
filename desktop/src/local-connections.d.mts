export type LocalProvider="ollama"|"lm_studio";
export type LocalConnection={models:string[];status:"ready"|"empty"|"offline";error:string};
export const localProviders:readonly LocalProvider[];
export function discoverLocalModels(provider:LocalProvider,invoke:(command:string,args:{provider:LocalProvider})=>Promise<unknown>):Promise<LocalConnection>;
