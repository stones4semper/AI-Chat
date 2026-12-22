import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {createProviderMiddleware} from '../server/provider-proxy.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const calls=[];
const modelList={ollama:'qwen2.5-coder:1.5b',lmstudio:'local/deepseek-r1',openai:'gpt-test',anthropic:'claude-test',deepseek:'deepseek-test'};
const fixture={version:1,name:'test-project',files:[{path:'index.html',content:'<h1>Prior source marker</h1>'},{path:'README.md',content:'test-only'}]};
const evt=(x)=>'data: '+JSON.stringify(x)+'\n\n';
const upstream=async(url,options)=>{
 const provider=url.includes('127.0.0.1:1234')?'lmstudio':url.includes('api.openai.com')?'openai':url.includes('api.anthropic.com')?'anthropic':url.includes('api.deepseek.com')?'deepseek':null;
 assert(provider,'Unexpected upstream');
 if(url.includes('/models'))return Response.json({data:[{id:modelList[provider]}]});
 const payload=JSON.parse(options.body);calls.push({provider,payload,authorization:options.headers.Authorization});
 const combined=JSON.stringify(payload.messages);
 const project=combined.includes('full file text')||String(payload.system).includes('full file text');
 const content=project?JSON.stringify(fixture):provider+' response';
 return new Response(provider==='anthropic'?evt({type:'content_block_delta',delta:{type:'text_delta',text:content}})+evt({type:'message_stop'}):evt({choices:[{delta:{content},finish_reason:null}]})+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
};
const middleware=createProviderMiddleware({fetchImpl:upstream});
const server=createServer((req,res)=>{
 void middleware(req,res,async()=>{
  try{
   if(req.url==='/api/tags'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({models:[{name:modelList.ollama}]}));return;}
   if(req.url==='/api/chat'){
    let raw='';for await(const chunk of req)raw+=chunk;
    const payload=JSON.parse(raw);calls.push({provider:'ollama',payload});
    const content=payload.format==='json'?JSON.stringify(JSON.stringify(payload.messages).includes('Repair request:')?{version:1,name:fixture.name,files:[{path:'index.html',content:'<h1>Prior source marker repaired</h1>'}]}:fixture):'ollama response';
    res.setHeader('Content-Type','application/x-ndjson');
    if(payload.format!=='json'&&payload.messages.at(-1)?.content==='Original context marker'){
      res.write(JSON.stringify({message:{content:'ollama '},done:false})+'\n');
      await new Promise(resolve=>setTimeout(resolve,1800));
      res.end(JSON.stringify({message:{content:'response'},done:false})+'\n'+JSON.stringify({done:true})+'\n');
    }else res.end(JSON.stringify({message:{content},done:false})+'\n'+JSON.stringify({done:true})+'\n');return;
   }
   const path=req.url==='/'?'index.html':req.url.slice(1).split('?')[0];
   const ext=extname(path);
   if(!['.html','.js','.css','.svg','.png','.jpg','.ico','.woff2'].includes(ext)||path.includes('..')){res.writeHead(404);res.end();return;}
   res.setHeader('Content-Type',ext==='.html'?'text/html':ext==='.js'?'text/javascript':ext==='.css'?'text/css':'application/octet-stream');
   res.end(await readFile(resolve('dist',path)));
  }catch{res.writeHead(500);res.end();}
 });
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
let page;
try{
 page=await browser.newPage({viewport:{width:1400,height:900}});
 page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);
 const picker=page.getByRole('button',{name:'Select model',exact:true});
 const provider=page.getByRole('combobox',{name:'AI provider',exact:true});
 const composer=page.getByRole('textbox',{name:'Message',exact:true});
 await picker.waitFor({timeout:20000});
 assert.equal(await page.getByRole('complementary',{name:'Workspace navigation'}).getByRole('button',{name:'Project memory',exact:true}).count(),0);
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.getAttribute('aria-label')==='Select model'&&b.textContent.includes('qwen2.5-coder:1.5b')));
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-welcome.png',animations:'disabled'});
 await composer.fill('Original context marker');await composer.press('Enter');
 const activeResponse=page.locator('[id^="message-assistant_"]');
 await activeResponse.getByRole('status').getByText('Generating…').waitFor();
 await activeResponse.getByText('ollama',{exact:true}).waitFor();
 assert.equal(await activeResponse.count(),1);assert.equal(await page.locator('.typing-dot').count(),0);assert.equal(await activeResponse.getByTitle('Copy message').count(),0);assert.equal(await activeResponse.getByTitle('Regenerate response').count(),0);
 assert.equal(await page.getByRole('status').filter({hasText:'Generating…'}).count(),1);
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-inline-generating.png',animations:'disabled'});
 await page.locator('[id^="message-assistant_"]').getByText('ollama response',{exact:true}).waitFor();
 await activeResponse.getByRole('status').waitFor({state:'detached'});
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-conversation.png',animations:'disabled'});
 const initialId=await page.evaluate(()=>JSON.parse(localStorage.getItem('chats'))[0].id);
 // Generate local source, close, keep for optional continuation.
 await page.getByRole('button',{name:'Build source project'}).click();
 let dialog=page.locator('dialog[open]');
 await dialog.getByRole('textbox',{name:'Describe your project'}).fill('Create sample project');
 await dialog.getByRole('button',{name:'Generate source files'}).click();
 await dialog.getByText('Generated 2 source files.',{exact:false}).waitFor();
 // Save durable project, edit, preview, restore checkpoint, and apply a reviewed model repair.
 await dialog.getByRole('textbox',{name:'Project memory name'}).fill('Forex AI sample');
 await dialog.getByRole('button',{name:'Save project to memory'}).click();
 await dialog.getByText('Saved local project and associated chat.').waitFor();
 await dialog.getByRole('combobox',{name:'Preview HTML file'}).selectOption('index.html');
 const preview=page.frameLocator('iframe[title="Isolated static website preview"]');
 await preview.getByRole('heading',{name:'Prior source marker',exact:true}).waitFor();
 assert.equal(await dialog.locator('iframe').getAttribute('sandbox'),'');
 await dialog.getByRole('button',{name:'Edit selected file'}).click();
 await dialog.getByRole('textbox',{name:'Edit selected file'}).fill('<h1>Prior source marker edited</h1>');
 await dialog.getByRole('button',{name:'Apply edit and checkpoint'}).click();
 await dialog.getByText('Saved file change with a local checkpoint.').waitFor();
 await preview.getByRole('heading',{name:'Prior source marker edited',exact:true}).waitFor();
 page.once('dialog',d=>d.accept());
 await dialog.getByRole('button',{name:'Restore',exact:true}).first().click();
 await dialog.getByText('Loaded saved local project.').waitFor();
 await dialog.getByRole('textbox',{name:'Describe file repair'}).fill('Change heading text');
 await dialog.getByRole('button',{name:'Propose file repair'}).click();
 await dialog.getByText('Review the proposed repair before applying it.').waitFor();
 await dialog.getByRole('button',{name:'Apply repair and checkpoint'}).click();
 await dialog.getByText('Saved file change with a local checkpoint.').waitFor();
 const downloadPromise=page.waitForEvent('download');
 await dialog.getByRole('button',{name:'Download ZIP'}).click();const downloaded=await downloadPromise;
 const zip=await readFile(await downloaded.path());assert.equal(zip.readUInt32LE(0),0x04034b50);assert(zip.includes(Buffer.from('Prior source marker repaired')));
 if(process.env.SCREENSHOT_DIR){await dialog.evaluate(d=>d.scrollTop=0);await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-source-editor.png',animations:'disabled'});}
 await dialog.getByRole('button',{name:'Close project builder'}).click();
 // Verify reload persistence and explicitly selected excerpt before user sends.
 await page.reload();
 await page.getByRole('button',{name:'Open project memory',exact:true}).click();
 const memory=page.getByRole('dialog',{name:'Project memory'});
 await memory.getByRole('textbox',{name:'Search local memory'}).fill('Forex AI sample');
 await memory.getByRole('checkbox').first().check();
 await memory.getByRole('button',{name:'Attach selected context'}).click();
 await page.getByText('Selected local memory · attached to your next sent message').waitFor();
 await composer.fill('Recall saved context');
 await composer.press('Enter');
 await page.locator('[id^="message-assistant_"]').getByText('ollama response',{exact:true}).last().waitFor();
 await page.waitForFunction(()=>!document.body.textContent.includes('Selected local memory · attached'));
 // Reloaded builder can recover the saved project.
 await page.getByRole('button',{name:'Build source project'}).click();dialog=page.locator('dialog[open]');
 await dialog.getByRole('combobox',{name:'Open saved project'}).selectOption({label:'Forex AI sample'});
 await dialog.getByText('Loaded saved local project.').waitFor();
 await dialog.getByRole('button',{name:'Close project builder'}).click();
 // Local -> local keeps the same transcript and sends it to the newly selected model.
 await provider.selectOption('lmstudio');
 await page.waitForFunction(()=>document.querySelector('[aria-label="Select model"]')?.textContent.includes('local/deepseek-r1'));
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chats'))[0].id),initialId);
 await composer.fill('Local follow-up marker');await composer.press('Enter');
 await page.locator('[id^="message-assistant_"]').getByText('lmstudio response',{exact:true}).waitFor();
 assert(JSON.stringify(calls.at(-1).payload).includes('Original context marker'));
 // Both local providers are discoverable in Settings, with no password form by default.
 await page.getByRole('button',{name:'Provider settings'}).click();
 const localSettings=page.locator('dialog[open]');
 await localSettings.getByLabel('Provider',{exact:true}).selectOption('ollama');
 await localSettings.getByRole('list',{name:'Local discovered models'}).getByText(modelList.ollama,{exact:true}).waitFor();
 assert.equal(await localSettings.locator('input[type=password]').count(),0);
 await localSettings.getByLabel('Provider',{exact:true}).selectOption('lmstudio');
 await localSettings.getByRole('list',{name:'Local discovered models'}).getByText(modelList.lmstudio,{exact:true}).waitFor();
 assert.equal(await localSettings.locator('input[type=password]').count(),0);
 await localSettings.getByRole('button',{name:/Advanced: optional local authentication/}).click();
 assert.equal(await localSettings.locator('input[type=password]').count(),1);
 await localSettings.getByRole('button',{name:'Hide advanced local authentication'}).click();
 assert.equal(await localSettings.locator('input[type=password]').count(),0);
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-local-providers.png',animations:'disabled'});
 await localSettings.getByRole('button',{name:'Close settings'}).click();
 // Settings keys stay out of localStorage; cloud consent cancellation retains prior provider.
 const saveKey=async(id)=>{
  await page.getByRole('button',{name:'Provider settings'}).click();
  const settings=page.locator('dialog[open]');
  await settings.getByLabel('Provider',{exact:true}).selectOption(id);
  await settings.getByLabel(/API key/).fill('fake-key-'+id);
  await settings.getByRole('button',{name:'Save key'}).click();
  await settings.getByText('Key stored in local server memory for this session.').waitFor();
  await settings.getByRole('button',{name:'Close settings'}).click();
 };
 await saveKey('openai');
 assert(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes('fake-key-openai'));
 await provider.selectOption('openai');
 await page.getByRole('dialog',{name:'Confirm cloud provider'}).getByRole('button',{name:'Cancel'}).click();
 assert.equal(await provider.inputValue(),'lmstudio');
 await provider.selectOption('openai');
 await page.getByRole('button',{name:'Continue with history'}).click();
 await page.waitForFunction(()=>document.querySelector('[aria-label="Select model"]')?.textContent.includes('gpt-test'));
 await composer.fill('Cloud follow-up marker');await composer.press('Enter');
 await page.locator('[id^="message-assistant_"]').getByText('openai response',{exact:true}).waitFor();
 const openai=calls.at(-1);assert.equal(openai.authorization,'Bearer fake-key-openai');assert(JSON.stringify(openai.payload).includes('Original context marker'));assert(JSON.stringify(openai.payload).includes('Local follow-up marker'));
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chats'))[0].id),initialId);
 // Project remains available after model/provider switch, but sends prior files only when opted in.
 await page.getByRole('button',{name:'Build source project'}).click();dialog=page.locator('dialog[open]');
 await dialog.getByText('test-project/',{exact:false}).waitFor();
 await dialog.getByRole('checkbox',{name:/Include last generated project/}).check();
 await dialog.getByRole('textbox',{name:'Describe your project'}).fill('Refine prior project');
 page.once('dialog',d=>d.accept());
 await dialog.getByRole('button',{name:'Generate again'}).click();
 await dialog.getByText('Generated 2 source files.',{exact:false}).waitFor();
 assert(JSON.stringify(calls.at(-1).payload).includes('Prior source marker'));
 await dialog.getByRole('button',{name:'Close project builder'}).click();
 // Anthropic and DeepSeek verify key + selected exact model + preserved context via actual UI.
 for(const id of ['anthropic','deepseek']){
  await saveKey(id);
  await provider.selectOption(id);await page.getByRole('button',{name:'Continue with history'}).click();
  await page.waitForFunction(id=>document.querySelector('[aria-label="Select model"]')?.textContent.includes(id),modelList[id]);
  await composer.fill('More history for '+id);await composer.press('Enter');
  await page.locator('[id^="message-assistant_"]').getByText(id+' response',{exact:true}).waitFor();
  assert(JSON.stringify(calls.at(-1).payload).includes('Original context marker'));
 }
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chats'))[0].id),initialId);
 // New project via contextual dialog; group persistence and search across reload.
 await page.getByRole('button',{name:'New project',exact:true}).click();
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-project.png',animations:'disabled'});
 await page.getByRole('textbox',{name:'Project name',exact:true}).fill('Design Studio');
 await page.getByRole('button',{name:'Create project',exact:true}).click();
 await page.getByRole('button',{name:'Design Studio',exact:true}).waitFor();
 await page.getByRole('button',{name:'Project actions: Design Studio'}).click();
 await page.getByRole('button',{name:'Pin project',exact:true}).click();
 await page.getByRole('button',{name:'Project actions: Design Studio'}).click();
 await page.getByRole('button',{name:'Archive project',exact:true}).click();
 await page.getByRole('button',{name:'Archived projects (1)',exact:true}).click();
 await page.getByRole('button',{name:'Project actions: Design Studio'}).click();
 await page.getByRole('button',{name:'Restore project',exact:true}).click();
 await page.reload();await page.getByRole('button',{name:'Design Studio',exact:true}).waitFor();
 await page.getByRole('textbox',{name:'Search conversations and projects'}).fill('Design Studio');
 await page.getByRole('button',{name:'Design Studio',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('stonecontext-workspaces-v1'))[0].name),'Design Studio');
 await page.getByRole('button',{name:'Clear search'}).click();
 // Floating chat ellipsis: no inline expansion, Escape/click-away, persistent metadata.
 const trigger=page.getByRole('button',{name:'Conversation actions: Original context marker',exact:true});
 const row=trigger.locator('..');const before=(await row.boundingBox()).height;
 await trigger.click();
 const menu=page.getByRole('group',{name:'Conversation actions',exact:true});await menu.waitFor();
 assert.equal((await row.boundingBox()).height,before);
 const pop=await menu.boundingBox();assert(pop.x>=0&&pop.y>=0&&pop.x+pop.width<=1400&&pop.y+pop.height<=900);
 assert.equal(await menu.getByRole('button',{name:'Delete',exact:true}).count(),1);
 assert.equal(await menu.getByText('Copy link').count(),0);
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-chat-actions.png',animations:'disabled'});
 await page.keyboard.press('Escape');await menu.waitFor({state:'detached'});
 await trigger.click();await page.getByRole('textbox',{name:'Search conversations and projects'}).click();await menu.waitFor({state:'detached'});
 await trigger.click();await menu.getByRole('button',{name:'Pin',exact:true}).click();
 await trigger.click();await menu.getByRole('button',{name:'Rename',exact:true}).click();
 await page.getByRole('textbox',{name:'New name',exact:true}).fill('Original context demo');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 const renamed=page.getByRole('button',{name:'Conversation actions: Original context demo',exact:true});
 await renamed.click();await menu.getByRole('button',{name:'Move to project',exact:true}).click();
 await menu.getByRole('button',{name:'Design Studio',exact:true}).click();
 await renamed.click();await menu.getByRole('button',{name:'Archive',exact:true}).click();
 await page.reload();
 await page.getByRole('button',{name:'Archived conversations (1)',exact:true}).click();
 await renamed.waitFor();
 let stored=await page.evaluate(id=>JSON.parse(localStorage.getItem('chats')).find(c=>c.id===id),initialId);
 assert(stored.pinned&&stored.archived&&stored.folderId&&stored.title==='Original context demo'&&stored.messages.length>0);
 await renamed.click();await menu.getByRole('button',{name:'Restore',exact:true}).click();
 await renamed.click();page.once('dialog',d=>d.dismiss());await menu.getByRole('button',{name:'Delete',exact:true}).click();
 await renamed.waitFor();stored=await page.evaluate(id=>JSON.parse(localStorage.getItem('chats')).find(c=>c.id===id),initialId);
 assert(stored&&!stored.archived&&stored.pinned&&stored.folderId);
 // Lock is a visibility feature, not password security. Lock dialog accurately explains scope.
 await renamed.click();await menu.getByRole('button',{name:'Lock',exact:true}).click();
 const lockConfirm=page.getByRole('dialog',{name:'Lock this chat?',exact:true});await lockConfirm.waitFor();
 await lockConfirm.getByText('This does not password-protect or encrypt the chat.').waitFor();
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-lock-modal.png',animations:'disabled'});
 await lockConfirm.getByRole('button',{name:'Cancel',exact:true}).click();await renamed.waitFor();
 await renamed.click();await menu.getByRole('button',{name:'Lock',exact:true}).click();
 await lockConfirm.getByRole('button',{name:'Lock chat',exact:true}).click();
 await renamed.waitFor({state:'detached'});
 await page.getByRole('textbox',{name:'Search conversations and projects'}).fill('Original context demo');
 assert.equal(await renamed.count(),0);
 await page.getByRole('button',{name:'Clear search'}).click();
 await page.reload();
 assert.equal(await renamed.count(),0);
 stored=await page.evaluate(id=>JSON.parse(localStorage.getItem('chats')).find(c=>c.id===id),initialId);
 assert(stored.locked&&stored.folderId&&stored.pinned&&stored.messages.length>0);
 await page.getByRole('button',{name:'Open project memory',exact:true}).click();
 const memoryCheck=page.getByRole('dialog',{name:'Project memory'});
 await memoryCheck.getByRole('textbox',{name:'Search local memory'}).fill('Original context demo');
 await memoryCheck.getByText('No matching saved projects or prior chats.').waitFor();
 await memoryCheck.getByRole('button',{name:'Close memory'}).click();
 await page.getByRole('button',{name:'Locked chats (1)',exact:true}).click();
 await renamed.waitFor();
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-locked-list.png',animations:'disabled'});
 await renamed.click();await menu.getByRole('button',{name:'Unlock',exact:true}).click();
 stored=await page.evaluate(id=>JSON.parse(localStorage.getItem('chats')).find(c=>c.id===id),initialId);
 assert(!stored.locked&&stored.folderId&&stored.pinned&&stored.messages.length>0);
 await renamed.waitFor();

 // Confirmed delete affects only a throwaway conversation.
 await page.getByRole('button',{name:'New conversation',exact:true}).click();
 const throwaway=page.getByRole('button',{name:'Conversation actions: New Conversation',exact:true}).first();
 await throwaway.click();page.once('dialog',d=>d.accept());await menu.getByRole('button',{name:'Delete',exact:true}).click();
 assert(await page.evaluate(id=>JSON.parse(localStorage.getItem('chats')).some(c=>c.id===id),initialId));
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-grouped.png',animations:'disabled'});
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('textbox',{name:'Message',exact:true}).waitFor();
 const composerBounds=await page.locator('.sc-composer').boundingBox();
 assert(composerBounds.x>=0&&composerBounds.x+composerBounds.width<=390&&composerBounds.y+composerBounds.height<=844);
 const attachBounds=await page.getByRole('button',{name:'Attach images or documents',exact:true}).boundingBox();const builderBounds=await page.getByRole('button',{name:'Build source project',exact:true}).boundingBox();assert(attachBounds.x>=0&&builderBounds.x+builderBounds.width<=390);
 const sendBounds=await page.getByRole('button',{name:'Send',exact:true}).boundingBox();
 assert(sendBounds.x>=0&&sendBounds.x+sendBounds.width<=390&&sendBounds.y+sendBounds.height<=844);
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-mobile.png',animations:'disabled'});
 await page.getByRole('button',{name:'Open navigation',exact:true}).click();
 await page.getByRole('button',{name:'Design Studio',exact:true}).waitFor();
 await page.keyboard.press('Escape');

 assert.equal(errors.length,0,errors.join('\n'));
 assert(calls.some(c=>JSON.stringify(c.payload).includes('User-selected local memory excerpt')));
 console.log('UI mock passed: all five providers, session key handling, cloud cancel and continue, same chat across provider changes, optional prior project context, static preview, saved project persistence, edit/checkpoint restore, selected file repair and local memory recall, exported updated ZIP, named project reload/search, project pin/archive/restore, floating chat menu, chat pin/rename/move/archive/restore/lock/unlock/delete confirmation, mobile composer bounds. No page errors.');
}catch(error){console.error('DETAIL',await page?.locator('body').innerText().catch(()=>''),calls.map(x=>({provider:x.provider,model:x.payload.model})));throw error;}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
