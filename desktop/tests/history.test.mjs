import {test} from "node:test";
import assert from "node:assert/strict";
import {historySnapshot} from "../src/history.mjs";
test("history preserves 100+ projects and chats without attachments drafts plans",()=>{
 const projects=Array.from({length:110},(_,i)=>({name:"project "+i,root:"/tmp/project/"+i}));
 const threads=projects.map((p,i)=>({id:i,title:"Chat "+i,root:p.root,attachment:[{content:"RAW_ATTACHMENT"}],prompt:"DRAFT_PROMPT",messages:[{role:"assistant",content:"response",plan:{files:[{path:"x",content:"RAW_PLAN"}]},provider:"ollama"}]}));
 const data=historySnapshot(projects,threads,null);
 assert.equal(data.projects.length,110);assert.equal(data.threads.length,110);
 for(const text of ["RAW_ATTACHMENT","RAW_PLAN","DRAFT_PROMPT"])assert.ok(!JSON.stringify(data).includes(text));
});
test("history excludes orphan projects and bounds stored messages",()=>{
 const data=historySnapshot([{name:"a",root:"/a"}],[{id:1,title:"orphan",root:"/b",messages:[]},{id:2,title:"ok",root:"/a",messages:Array(100).fill({role:"user",content:"x"})}],null);
 assert.equal(data.threads.length,1);assert.equal(data.threads[0].messages.length,60);
});
test("history keeps secondary folder context and archiving/pin metadata without granting access",()=>{
 const data=historySnapshot([{name:"A",root:"/a",pinned:true,folders:["/secondary"]}],[{id:1,title:"Secondary",root:"/secondary",archived:true,messages:[{role:"user",content:"test"}]}],null);
 assert.deepEqual(data.projects[0].folders,["/secondary"]);assert.equal(data.projects[0].pinned,true);assert.equal(data.threads[0].root,"/secondary");assert.equal(data.threads[0].archived,true);
});
