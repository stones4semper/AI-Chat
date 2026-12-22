import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import ts from 'typescript';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const allowed=new Set(['/src/services/local-projects.ts','/src/services/project.ts']);
const server=createServer(async(req,res)=>{
  try{
    if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Local project memory test</title>');return;}
    if(!allowed.has(req.url)){res.writeHead(404).end();return;}
    const source=await readFile(new URL('..'+req.url,import.meta.url),'utf8');
    res.setHeader('Content-Type','application/javascript');
    res.end(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText);
  }catch(error){res.writeHead(500).end(String(error));}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try {
 const page=await browser.newPage();const url='http://127.0.0.1:'+server.address().port;
 await page.goto(url);
 const first=await page.evaluate(async()=>{
   const memory=await import('/src/services/local-projects.ts');
   return await memory.saveProject({name:'Forex AI',source:{version:1,name:'forex-ai',files:[{path:'index.html',content:'one'}]},notes:'Remembered note',chatIds:['chat-one']});
 });
 await page.reload();
 const second=await page.evaluate(async id=>{
   const memory=await import('/src/services/local-projects.ts');
   const [existing]=await memory.listProjects();
   if(existing.id!==id||existing.notes!=='Remembered note')throw new Error('Persistence failed');
   return await memory.saveProject({id,name:existing.name,source:{...existing.source,files:[{path:'index.html',content:'two'}]}});
 },first.id);
 assert.equal(second.checkpoints[0].source.files[0].content,'one');
 assert.deepEqual(second.chatIds,['chat-one']);
 const restored=await page.evaluate(async({id,cp})=>(await import('/src/services/local-projects.ts')).restoreCheckpoint(id,cp),{id:second.id,cp:second.checkpoints[0].id});
 assert.equal(restored.source.files[0].content,'one');assert.equal(restored.checkpoints[0].source.files[0].content,'two');
 await page.reload();
 const final=await page.evaluate(async({id,cp})=>{
   const memory=await import('/src/services/local-projects.ts');const record=await memory.deleteCheckpoint(id,cp);
   if(record.checkpoints.length!==1)throw new Error('checkpoint deletion failed');
   await memory.deleteProject(id);
   return await memory.listProjects();
 },{id:restored.id,cp:restored.checkpoints[0].id});
 assert.deepEqual(final,[]);
 console.log('Actual Chromium IndexedDB: saved record persists across reload; source revision checkpoint, restore, explicit checkpoint/project deletion passed.');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
