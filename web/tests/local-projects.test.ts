import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareProject, searchMemory, buildRecallContext, enforceMemoryBounds, MEMORY_LIMITS } from '../src/services/local-projects.ts';
import type { LocalProject } from '../src/services/local-projects.ts';
import type { Chat } from '../src/types/index.ts';
import type { SourceProject } from '../src/services/project.ts';

function source(content='alpha'): SourceProject { return {version:1,name:'forex-ai',files:[{path:'index.html',content}]}; }
test('new project and addressed revision keep notes, chat associations and prior source',()=>{
  const initial=prepareProject([],{name:'Forex AI',source:source(),notes:'Research',decisions:'No live orders',progress:'Phase 3',chatIds:['chat-1']},100);
  const next=prepareProject([initial],{id:initial.id,name:'Forex AI',source:source('beta')},200);
  assert.equal(next.id,initial.id);
  assert.equal(next.notes,'Research');
  assert.equal(next.decisions,'No live orders');
  assert.equal(next.progress,'Phase 3');
  assert.deepEqual(next.chatIds,['chat-1']);
  assert.equal(next.checkpoints.length,1);
  assert.equal(next.checkpoints[0].source.files[0].content,'alpha');
  assert.equal(initial.checkpoints.length,0);
  assert.equal(next.updatedAt,200);
  assert.equal(next.createdAt,100);
  const metadata=prepareProject([next],{id:next.id,name:'Forex AI',source:next.source,notes:'Updated'},300);
  assert.equal(metadata.checkpoints.length,1);
});
test('invalid source, identifiers, excessive project count and checkpoint count are rejected',()=>{
  assert.throws(()=>prepareProject([],{name:'test',source:{version:1,name:'test',files:[{path:'../escape',content:'x'}]}}),/unsafe/);
  assert.throws(()=>prepareProject([],{id:'gone',name:'test',source:source()}),/no longer exists/);
  const initial=prepareProject([],{name:'test',source:source()});
  let r=initial;
  for(let i=0;i<MEMORY_LIMITS.checkpoints;i++)r=prepareProject([r],{id:r.id,name:'test',source:source('revision '+i)});
  assert.equal(r.checkpoints.length,5);
  assert.throws(()=>prepareProject([r],{id:r.id,name:'test',source:source('new')}),/Explicitly delete/);
  assert.throws(()=>prepareProject(Array.from({length:25},()=>initial),{name:'test',source:source()}),/limit reached/);
});
test('global storage bound includes previous versions and all source text',()=>{
 const big:SourceProject={version:1,name:'big',files:Array.from({length:8},(_,i)=>({path:'file-'+i+'.txt',content:'x'.repeat(256*1024)}))};
 const record=prepareProject([],{name:'big',source:big});
 assert.throws(()=>enforceMemoryBounds(Array.from({length:17},(_,i)=>({...record,id:'p'+i}))),/32 MiB/);
});
test('memory recall is bounded, searches named projects and past chat content, and never includes attachments',()=>{
 const project=prepareProject([],{name:'Forex AI',source:source('special strategy token'),notes:'Research',decisions:'Paper only',progress:'Third phase'});
 const chats:Chat[]=[{id:'prior',title:'Market tests',model:'test',pinned:false,createdAt:new Date(),updatedAt:new Date(),messages:[{id:'m1',role:'user',content:'special strategy token and real discussion',timestamp:new Date(),attachments:[{id:'private',name:'private',type:'text',mimeType:'text/plain',size:6,data:'DO_NOT_INCLUDE'}]}]},{id:'current',title:'Market tests current',model:'test',pinned:false,createdAt:new Date(),updatedAt:new Date(),messages:[]}];
 const named=searchMemory([project],chats,'Remember Forex AI','current');
 assert.equal(named[0].title,'Forex AI');assert.match(named[0].snippet,/Paper only/);
 const content=searchMemory([project],chats,'special strategy','current');
 assert.equal(content.length,2);
 const text=buildRecallContext(content);assert.match(text,/Saved project/);assert.match(text,/Past conversation/);
 assert.doesNotMatch(text,/DO_NOT_INCLUDE/);
 assert(!searchMemory([project],chats,'','current').some(r=>r.id==='chat:current'));
 assert.throws(()=>buildRecallContext([{id:'big',kind:'chat',title:'big',snippet:'x'.repeat(6000)}]),/exceed/);
});

test('locked conversation content and linked sources are excluded from general recall until unlocked',()=>{
  const project=prepareProject([],{name:'Hidden history',source:source('private marker'),notes:'private marker',chatIds:['locked-chat']});
  const chat:Chat={id:'locked-chat',title:'private marker',model:'test',pinned:true,locked:true,createdAt:new Date(),updatedAt:new Date(),messages:[{id:'m1',role:'user',content:'private marker',timestamp:new Date()}]};
  assert.deepEqual(searchMemory([project],[chat],'private marker'),[]);
  assert.equal(searchMemory([project],[{...chat,locked:false}],'private marker').length,2);
});
