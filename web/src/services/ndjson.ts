export async function readNdjson(response: Response, onRecord:(record:Record<string,unknown>)=>void, signal?:AbortSignal) {
  if(!response.body)throw new Error('Ollama returned no response stream.');
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let buffer='';
  const read=(line:string)=>{
    if(!line.trim())return;
    let data:unknown;
    try{data=JSON.parse(line);}catch{throw new Error('Ollama returned invalid streaming data.');}
    if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('Ollama returned invalid streaming data.');
    const record=data as Record<string,unknown>;
    if(typeof record.error==='string')throw new Error(record.error);
    onRecord(record);
  };
  try {
    while(true){
      if(signal?.aborted)throw new DOMException('Generation stopped by user','AbortError');
      const chunk=await reader.read();
      if(chunk.done)break;
      buffer+=decoder.decode(chunk.value,{stream:true});
      if(buffer.length>16*1024*1024)throw new Error('Ollama streaming record exceeds the limit.');
      const lines=buffer.split('\n');buffer=lines.pop()??'';
      for(const line of lines)read(line);
    }
    buffer+=decoder.decode();read(buffer);
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
