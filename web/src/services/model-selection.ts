import type { OllamaModel } from '../types/index.ts';

export function normalizeModels(payload: unknown): OllamaModel[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as {models?:unknown}).models)) throw new Error('Ollama returned an invalid model list.');
  const seen = new Set<string>();
  return ((payload as {models:unknown[]}).models).flatMap(raw=>{
    if (!raw || typeof raw !== 'object') return [];
    const row=raw as Partial<OllamaModel>&{model?:string};
    const name=(typeof row.name==='string'?row.name:typeof row.model==='string'?row.model:'').trim();
    if (!name||seen.has(name))return [];
    seen.add(name);
    return [{...row,name} as OllamaModel];
  });
}
export function preferredModel(models:readonly string[],requested?:string):string {
  return requested&&models.includes(requested)?requested:models[0]??'';
}
export function requireInstalledModel(requested:string, models:readonly string[]):string {
  if (!requested) throw new Error('Select an installed Ollama model before sending a message.');
  if (!models.includes(requested)) throw new Error(`Model "${requested}" is not installed on this Ollama server. Refresh models and choose an installed model.`);
  return requested;
}
