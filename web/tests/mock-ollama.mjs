import http from 'node:http';
const model='qwen2.5-coder:1.5b';
http.createServer((req,res)=>{
 if(req.url==='/api/tags'){res.setHeader('content-type','application/json');res.end(JSON.stringify({models:[{name:model},{name:'qwen2.5-coder:7b'}]}));return;}
 if(req.url==='/api/chat'&&req.method==='POST'){
  let body='';req.on('data',value=>body+=value);req.on('end',()=>{
    const data=JSON.parse(body);
    if(data.model!==model){res.writeHead(404,{'content-type':'application/json'});res.end(JSON.stringify({error:'model not found'}));return;}
    res.setHeader('content-type','application/x-ndjson');
    const manifest={version:1,name:'company-profile',files:[{path:'index.html',content:'<h1>Home</h1>\n'},{path:'about.html',content:'<h1>About</h1>'},{path:'contact.html',content:'<h1>Contact</h1>'},{path:'assets/style.css',content:'body { color: #040; }\n'}]};
    const content=data.format==='json'?JSON.stringify(manifest):'Setup:\n\n```bash\n# Keep comment\nnpm run dev\n```\n\n```php\n<?php echo "hello";\n```';
    const split=Math.floor(content.length/2);
    res.write(JSON.stringify({message:{content:content.slice(0,split)},done:false})+'\n');
    res.write(JSON.stringify({message:{content:content.slice(split)},done:false})+'\n');
    res.end(JSON.stringify({done:true}));
  });return;
 }
 res.writeHead(404);res.end();
}).listen(11434,'127.0.0.1');
