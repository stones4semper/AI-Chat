import axios from 'axios';
import {getProvider,providerPath,providerHeaders,isCloud} from './providers';
import type {ProviderId} from './providers';
import { normalizeModels, requireInstalledModel } from './model-selection';
import {readNdjson} from './ndjson';
import type { OllamaResponse, OllamaModel, ResponseTone, ResponseVerbosity } from '@/types';

const API_BASE_URL = typeof window !== 'undefined' ? '/api' : 'http://127.0.0.1:11434/api';

export const buildSystemPrompt = (
  customSystemPrompt?: string,
  tone?: ResponseTone,
  verbosity?: ResponseVerbosity
): string => {
  const parts: string[] = [];

  // Base identity / custom prompt
  if (customSystemPrompt?.trim()) {
    parts.push(customSystemPrompt.trim());
  } else {
    parts.push('You are an expert, highly intelligent AI assistant dedicated to accuracy, honesty, and helpfulness.');
  }

  // Tone instruction
  if (tone && tone !== 'default') {
    switch (tone) {
      case 'professional':
        parts.push('Adopt a formal, authoritative, and polite professional tone. Ensure answers are well-structured and business-appropriate.');
        break;
      case 'casual':
        parts.push('Adopt a friendly, conversational, and approachable tone. Speak like a helpful and relaxed teammate.');
        break;
      case 'academic':
        parts.push('Adopt an academic and scholarly tone. Provide thorough explanations, cite fundamental concepts, and use precise analytical language.');
        break;
      case 'technical':
        parts.push('Adopt a technical, developer-centric tone. Emphasize architecture, implementation details, code correctness, and practical technical steps.');
        break;
      case 'custom':
        parts.push('Follow the user-defined tone and instructions when supplied; otherwise be a helpful general assistant.');
        break;
    }
  }

  // Verbosity instruction
  if (verbosity) {
    switch (verbosity) {
      case 'concise':
        parts.push('Keep responses brief, direct, and to the point. Omit filler and conversational pleasantries.');
        break;
      case 'detailed':
        parts.push('Provide comprehensive, deep explanations with examples, edge cases, and step-by-step guidance.');
        break;
      case 'balanced':
        parts.push('Provide balanced answers that are thorough yet clear, structured, and easy to read.');
        break;
    }
  }

  parts.push('For code, use separate fenced Markdown blocks with the correct language. Label each file with its relative filename immediately before its block. Put terminal commands in separate bash, sh, or powershell blocks; omit prompt prefixes, and keep command output in separate text blocks. Never claim commands were run or code tested unless given verified results.');
  parts.push('When the user asks for a standalone written deliverable such as a story, script, screenplay, email, article, letter, poem, speech, lyrics, document, prompt, report or social post, put only the finished deliverable in a separate top-level fenced Markdown block with info string artifact:story, artifact:script, artifact:screenplay, artifact:email, artifact:article, artifact:letter, artifact:poem, artifact:speech, artifact:lyrics, artifact:document, artifact:prompt, artifact:report, artifact:post or artifact:other. Close the fence completely. Keep explanations and conversational text outside it. Do not place source code or terminal commands in an artifact fence; keep ordinary explanations in normal Markdown. Never claim to create actual audio, image or video files from text alone.');
  return parts.join(' ');
};

export const ollamaService = {
  async getModels(provider:ProviderId='ollama'): Promise<OllamaModel[]> {
    if(provider!=='ollama'){
      const response=await fetch(providerPath(provider,'models'),{headers:providerHeaders,signal:AbortSignal.timeout(20000),cache:'no-store'});
      const data=await response.json().catch(()=>null);
      if(!response.ok||!data)throw new Error(data?.error||'Unable to load models from '+getProvider(provider).name+'.');
      return normalizeModels(data);
    }
    try {
      const response = await axios.get(`${API_BASE_URL}/tags`, {
        timeout: 5000
      });
      return normalizeModels(response.data);
    } catch (error) {
      if(axios.isAxiosError(error) && error.response?.status === 404) throw new Error('Ollama API route /api/tags is missing. Start the local Vite proxy or configure the server.');
      throw new Error('Unable to load installed models. Check that Ollama is running and the API proxy is available.');
    }
  },

  async generateResponse(
    promptOrMessages: string | Array<{ role: string; content: string; images?: string[] }>, 
    model: string,
    systemPrompt?: string,
    options?: Record<string, any>,
    provider:ProviderId='ollama', cloudConsent=false
  ): Promise<string> {
    if(provider!=='ollama'){let result='';await this.streamResponse(promptOrMessages,model,chunk=>{result+=chunk;},undefined,systemPrompt,options,undefined,provider,cloudConsent);return result;}
    try {
      let messages: Array<{ role: string; content: string; images?: string[] }> = typeof promptOrMessages === 'string'
        ? [{ role: 'user', content: promptOrMessages }]
        : [...promptOrMessages];

      if (systemPrompt && !messages.some(m => m.role === 'system')) {
        messages = [{ role: 'system', content: systemPrompt }, ...messages];
      }

      requireInstalledModel(model,(await this.getModels()).map(m=>m.name));
      const response = await axios.post<OllamaResponse>(
        `${API_BASE_URL}/chat`,
        {
          model: model,
          messages: messages,
          stream: false,
          options: options
        },
        {
          timeout: 300000
        }
      );
      
      return response.data.message.content;
    } catch (error) {
      console.error('Error calling Ollama:', error);
      if (axios.isAxiosError(error)) {
        if (error.code === 'ECONNREFUSED') {
          throw new Error('Cannot connect to Ollama. Please make sure Ollama is running.');
        }
        if (error.response?.status === 404) {
          const detail=(error.response?.data as {error?:string}|undefined)?.error;
          throw new Error(detail||"Ollama chat route returned HTTP 404. Verify the API server and refresh installed models.");
        }
      }
      if(error instanceof Error && !axios.isAxiosError(error)) throw error;
      throw new Error('Failed to get response from Ollama.');
    }
  },

  async streamResponse(
    promptOrMessages: string | Array<{ role: string; content: string; images?: string[] }>, 
    model: string,
    onChunk: (chunk: string) => void,
    signal?: AbortSignal,
    systemPrompt?: string,
    options?: Record<string, any>,
    format?: "json",
    provider:ProviderId='ollama',
    cloudConsent=false,
    manualModel=false
  ): Promise<void> {
    try {
      let messages: Array<{ role: string; content: string; images?: string[] }> = typeof promptOrMessages === 'string'
        ? [{ role: 'user', content: promptOrMessages }]
        : [...promptOrMessages];

      if (systemPrompt && !messages.some(m => m.role === 'system')) {
        messages = [{ role: 'system', content: systemPrompt }, ...messages];
      }

      if(!isCloud(provider)||!manualModel)requireInstalledModel(model,(await this.getModels(provider)).map(m=>m.name));
      else if(!model.trim())throw new Error("Enter the exact cloud model ID.");
      if(isCloud(provider)&&!cloudConsent)throw new Error("Cloud provider consent is required.");
      const response = await fetch(provider==='ollama'?`${API_BASE_URL}/chat`:providerPath(provider,'chat'), {
        method: 'POST',
        headers: providerHeaders,
        body: JSON.stringify({
          model: model,
          messages: messages,
          stream: true,
          options: options,
          ...(format ? { format } : {}),
          ...(provider!=='ollama'?{cloudConsent}: {})
        }),
        signal: signal
      });

      if(!response.ok){
        const error=await response.json().catch(()=>null) as {error?:string}|null;
        throw new Error(error?.error||`${getProvider(provider).name} request failed (HTTP ${response.status}).`);
      }
      let done=false;
      await readNdjson(response,record=>{
        const message=record.message as {content?:string}|undefined;
        if(message?.content)onChunk(message.content);
        if(record.done===true)done=true;
      },signal);
      if(!done)throw new Error(getProvider(provider).name+' disconnected before completing its response.');
    } catch(error) {
      throw error;
    }
  },

  async checkConnection(): Promise<boolean> {
    try {
      await this.getModels();
      return true;
    } catch (error) {
      console.error('Ollama connection failed:', error);
      return false;
    }
  },

  async pullModel(model: string): Promise<void> {
    try {
      console.log(`📥 Pulling model: ${model}...`);
      
      const response = await fetch(`${API_BASE_URL}/pull`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: model,
          stream: true
        })
      });

      if (!response.ok) {
        throw new Error(`Failed to pull model: ${response.status}`);
      }

      let success=false;
      await readNdjson(response,record=>{if(record.status==="success")success=true;});
      if(!success)throw new Error('Ollama did not confirm the model download.');
      console.log('✅ Model pulled successfully!');
    } catch (error) {
      console.error('❌ Error pulling model:', error);
      throw error;
    }
  }
};