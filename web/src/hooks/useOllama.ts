import {useState,useCallback,useRef,useEffect} from 'react';
import {ollamaService} from '@/services/ollama';
import {boundContext} from '@/services/context-window';
import {getProvider,isCloud} from '@/services/providers';
import type {ProviderId} from '@/services/providers';
import type {Message,OllamaModel} from '@/types';
type Connection={provider:ProviderId;models:OllamaModel[];connected:boolean|null;error:string|null};
export const useOllama=(provider:ProviderId='ollama')=>{
  const [connection,setConnection]=useState<Connection>({provider,models:[],connected:null,error:null});
  const [isLoading,setIsLoading]=useState(false);
  const [chatError,setChatError]=useState<string|null>(null);
  const [contextNotice,setContextNotice]=useState('');
  const currentProvider=useRef(provider);currentProvider.current=provider;
  const controller=useRef<AbortController|null>(null);
  const refreshModels=useCallback(async()=>{
    try{
      const models=await ollamaService.getModels(provider);
      if(currentProvider.current===provider)setConnection({provider,models,connected:true,error:models.length?null:'No models available from '+getProvider(provider).name+'.'});
      return models;
    }catch(error){
      if(currentProvider.current===provider)setConnection({provider,models:[],connected:false,error:error instanceof Error?error.message:'Provider unavailable.'});
      return [];
    }
  },[provider]);
  const checkConnection=useCallback(async()=>{await refreshModels();},[refreshModels]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  useEffect(()=>setChatError(null),[provider]);
  const stopGeneration=useCallback(()=>{controller.current?.abort();},[]);
  const sendMessage=useCallback(async(messages:Message[],model:string,onChunk?:(chunk:string)=>void,systemPrompt?:string,options?:Record<string,any>,manualModel=false)=>{
    if(controller.current)throw new Error('Generation already in progress.');
    const abort=new AbortController();controller.current=abort;setIsLoading(true);setChatError(null);setContextNotice('');
    try{
      const request=messages.map(m=>({role:m.role,content:m.content,...(m.images?.length?{images:m.images}:{})}));
      const bounded=boundContext(request);
      if(bounded.omitted)setContextNotice(bounded.omitted+' older messages were omitted from the model input to stay within the app context limit. Full conversation is preserved locally.');
      let full='';
      await ollamaService.streamResponse(bounded.messages,model,chunk=>{full+=chunk;onChunk?.(chunk);},abort.signal,systemPrompt,options,undefined,provider,isCloud(provider),manualModel);
      if(abort.signal.aborted)throw new DOMException('Generation stopped','AbortError');
      return full;
    }catch(error){
      setChatError(error instanceof Error?error.message:'Generation failed.');
      throw error;
    }finally{if(controller.current===abort){controller.current=null;setIsLoading(false);}}
  },[provider]);
  const live=connection.provider===provider?connection:null;
  return {isLoading,contextNotice,error:live?.error??chatError,isConnected:live?.connected??null,availableModels:live?.models.map(m=>m.name)??[],checkConnection,sendMessage,stopGeneration,refreshModels};
};
