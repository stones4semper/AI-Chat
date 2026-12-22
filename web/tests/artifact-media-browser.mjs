import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {deflateSync} from 'node:zlib';
import {createProviderMiddleware} from '../server/provider-proxy.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const email='Subject: Project update\n\nHi David,\n\nThe first milestone is complete. The next step is to review the updated prototype.\n\nBest,\nStoneContext';
const story='The evening sky turned amber over the quiet city.\n\nA new idea was just beginning.\n<img src="https://invalid.example/secret.png">';
const part='Here is the email draft.\n\n```artifact:email\n'+email;
const tail='\n```\n\nAnd here is a separate story.\n\n```artifact:story\n'+story+'\n```\n\nThe text above can be copied independently.\n\n```bash\necho completed\n```';
const callLog=[];
function crc32(buffer){let c=0xffffffff;for(const b of buffer){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(c&1?0xedb88320:0);}return(c^0xffffffff)>>>0;}
function pngChunk(name,data){const length=Buffer.alloc(4),crc=Buffer.alloc(4),type=Buffer.from(name);length.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([type,data])));return Buffer.concat([length,type,data,crc]);}
const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(1024,0);ihdr.writeUInt32BE(1024,4);ihdr[8]=8;ihdr[9]=0;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',ihdr),pngChunk('IDAT',deflateSync(Buffer.alloc(1025*1024))),pngChunk('IEND',Buffer.alloc(0))]);
const wav=Buffer.alloc(44+8);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(24000,24);wav.writeUInt32LE(48000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(8,40);
const tags={models:[{name:'qwen2.5-coder:1.5b'},{name:'phonon:latest'}]};
const upstream=async(url,options)=>{
 const address=String(url);const payload=options?.body?JSON.parse(options.body):null;callLog.push({address,payload});
 if(address.endsWith('/api/tags'))return Response.json(tags);
 if(address.endsWith('/api/show'))return Response.json(payload.model==='phonon:latest'?{capabilities:['speech'],voices:['default','Zoey']}:{capabilities:['completion']});
 if(address.endsWith('/v1/audio/speech'))return new Response(wav,{headers:{'Content-Type':'audio/wav'}});
 if(address.endsWith('/v1/images/generations'))return Response.json({data:[{b64_json:png.toString('base64')}]});
 if(address.endsWith('/models'))return Response.json({data:[{id:'gpt-image-2.6-flare'}]});
 throw Error('Unexpected upstream URL '+address);
};
const middleware=createProviderMiddleware({fetchImpl:upstream});
const server=createServer((req,res)=>{
 void middleware(req,res,async()=>{
  try{
   if(req.url==='/api/tags'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(tags));return;}
   if(req.url==='/api/chat'){
    let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);callLog.push({address:'/api/chat',payload:body});
    assert(JSON.stringify(body.messages).includes('artifact:email'));
    res.setHeader('Content-Type','application/x-ndjson');
    res.write(JSON.stringify({message:{content:part},done:false})+'\n');
    await new Promise(r=>setTimeout(r,1300));
    res.end(JSON.stringify({message:{content:tail},done:false})+'\n'+JSON.stringify({done:true})+'\n');return;
   }
   const path=req.url==='/'?'index.html':req.url.slice(1).split('?')[0];const ext=extname(path);
   if(!['.html','.js','.css','.svg','.png','.jpg','.ico','.woff2'].includes(ext)||path.includes('..')){res.writeHead(404);res.end();return;}
   res.setHeader('Content-Type',ext==='.html'?'text/html':ext==='.js'?'text/javascript':ext==='.css'?'text/css':'application/octet-stream');
   res.end(await readFile(resolve('dist',path)));
  }catch(e){console.error(e);res.writeHead(500);res.end();}
 });
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try{
 const context=await browser.newContext({viewport:{width:1400,height:900},permissions:['clipboard-read','clipboard-write']});
 const page=await context.newPage();page.setDefaultTimeout(15000);
 const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('invalid.example'))external.push(r.url());});
 await page.goto('http://127.0.0.1:'+server.address().port);
 const composer=page.getByRole('textbox',{name:'Message',exact:true});await composer.waitFor();
 await page.waitForFunction(()=>document.querySelector('[aria-label="Select model"]')?.textContent.includes('qwen2.5-coder:1.5b'));
 await composer.fill('Write an email and a short story');await composer.press('Enter');
 const emailCard=page.getByRole('region',{name:'Email artifact'});
 await emailCard.waitFor();assert(await emailCard.getByRole('button',{name:'Copy email'}).isDisabled());
 await page.getByText('The text above can be copied independently.',{exact:true}).waitFor();
 await page.waitForFunction(()=>!document.querySelector('[aria-label="Email artifact"] button')?.disabled);
 assert.equal(await emailCard.locator('.sc-artifact-content').textContent(),email);
 await emailCard.getByRole('button',{name:'Copy email'}).click();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),email);
 const start=page.waitForEvent('download');await emailCard.getByRole('button',{name:'Download email'}).click();const download=await start;assert.equal(await readFile(await download.path(),'utf8'),email);
 const storyCard=page.getByRole('region',{name:'Story artifact'});assert.equal(await storyCard.locator('.sc-artifact-content').textContent(),story);
 assert.equal(await storyCard.locator('img').count(),0);assert.deepEqual(external,[]);
 await page.getByRole('button',{name:'Copy command',exact:true}).click();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'echo completed');
 if(process.env.SCREENSHOT_DIR){await emailCard.evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-writing-artifacts.png',animations:'disabled'});}
 // Speech is actual transport through the capability-aware proxy using fixture audio.
 await page.getByRole('button',{name:'Generate media',exact:true}).click();
 let media=page.getByRole('dialog',{name:'Generate media'});
 await media.getByRole('combobox',{name:'Installed speech model'}).locator('option[value="phonon:latest"]').waitFor({state:'attached'});
 assert.equal(await media.getByRole('combobox',{name:'Installed speech model'}).inputValue(),'phonon:latest');
 assert.equal(await media.getByRole('combobox',{name:'Installed speech model'}).locator('option[value="qwen2.5-coder:1.5b"]').count(),0);
 await media.getByRole('textbox',{name:/Text to speak/}).fill('Speak this exact test text');
 await media.getByRole('button',{name:'Generate speech',exact:true}).click();
 const wavLink=media.getByRole('link',{name:'Download WAV'});await wavLink.waitFor();
 const wavDownload=page.waitForEvent('download');await wavLink.click();
 const wavFile=await wavDownload;assert.deepEqual(await readFile(await wavFile.path()),wav);
 assert(callLog.some(c=>c.address.endsWith('/v1/audio/speech')&&c.payload.input==='Speak this exact test text'));
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-speech.png',animations:'disabled'});
 await media.getByRole('button',{name:'Close media'}).click();
 await page.getByRole('button',{name:'Provider settings'}).click();
 const settings=page.locator('dialog[open]');
 await settings.getByRole('combobox',{name:'Provider',exact:true}).selectOption('openai');
 await settings.locator('input[type=password]').fill('mock-image-key');
 await settings.getByRole('button',{name:'Save key'}).click();
 await settings.getByText('Key stored in local server memory for this session.').waitFor();
 await settings.getByRole('button',{name:'Close settings'}).click();
 await page.getByRole('button',{name:'Generate media',exact:true}).click();media=page.getByRole('dialog',{name:'Generate media'});
 await media.getByRole('tab',{name:'Image',exact:true}).click();
 await media.getByRole('textbox',{name:'Image prompt',exact:true}).fill('Synthetic mock image test only');
 const generate=media.getByRole('button',{name:'Generate image',exact:true});
 assert(await generate.isDisabled());
 assert(!callLog.some(c=>c.address.endsWith('/v1/images/generations')));
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/StoneContext-web-image-setup.png',animations:'disabled'});
 await media.getByRole('checkbox',{name:/I agree to send this image prompt/}).check();await generate.click();
 await media.getByRole('img',{name:'Generated image preview'}).waitFor();
 const pngLink=media.getByRole('link',{name:'Download PNG'});const pngDownload=page.waitForEvent('download');await pngLink.click();
 assert.deepEqual(await readFile(await (await pngDownload).path()),png);
 const request=callLog.find(c=>c.address.endsWith('/v1/images/generations'));assert.equal(request.payload.prompt,'Synthetic mock image test only');assert(!JSON.stringify(request.payload).includes(email));
 await media.getByRole('tab',{name:'Video',exact:true}).click();
 await media.getByText('Video generation is not available in this build.',{exact:true}).waitFor();
 await media.getByRole('button',{name:'Close media'}).click();
 assert.deepEqual(errors,[]);
 console.log('Artifact/media UI smoke passed: independent text cards, disabled incomplete actions, exact clipboard/download, literal HTML safe, local speech capability+WAV, explicit cloud image consent+PNG, video unavailable. Synthetic data only.');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
