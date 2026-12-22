export const sortPinnedThreads=threads=>[...threads].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned));
// Moving a conversation is metadata-only. Do not migrate pending file content or commands.
export function moveChatThread(thread,root){
 return {...thread,root:root??null,prompt:"",attachment:[],messages:thread.messages.map(({plan,systemPlan,mediaPlan,...message})=>message)};
}
