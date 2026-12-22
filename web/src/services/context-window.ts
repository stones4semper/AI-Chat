export interface ContextMessage {role:string;content:string;images?:string[]}
export const WINDOW_LIMITS={messages:100,characters:36000,imageCharacters:4*1024*1024};
export function boundContext<T extends ContextMessage>(messages:T[]):{messages:T[];omitted:number}{
  const retained:T[]=[];let text=0,images=0;
  for(let i=messages.length-1;i>=0;i--){
    const message=messages[i],nextText=message.content.length,nextImages=(message.images||[]).reduce((n,x)=>n+x.length,0);
    if(retained.length>=WINDOW_LIMITS.messages||text+nextText>WINDOW_LIMITS.characters||images+nextImages>WINDOW_LIMITS.imageCharacters){
      if(!retained.length)throw new Error('The current message is too large for the safe context limit. Shorten it or remove attachments.');
      break;
    }
    retained.push(message);text+=nextText;images+=nextImages;
  }
  return {messages:retained.reverse(),omitted:messages.length-retained.length};
}
