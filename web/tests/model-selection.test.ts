import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeModels,preferredModel,requireInstalledModel} from '../src/services/model-selection.ts';
import {readNdjson} from '../src/services/ndjson.ts';
test("exact installed model identifiers are retained and never invented",()=>{
 const tags=normalizeModels({models:[{name:'qwen2.5-coder:1.5b'},{model:'deepseek-r1:7b'},{name:'qwen2.5-coder:7b'},{name:'qwen2.5-coder:7b'}]});
 const names=tags.map(m=>m.name);
 assert.deepEqual(names,['qwen2.5-coder:1.5b','deepseek-r1:7b','qwen2.5-coder:7b']);
 assert.equal(preferredModel(names,'qwen:latest'),'qwen2.5-coder:1.5b');
 assert.equal(preferredModel(names,'qwen2.5-coder:7b'),'qwen2.5-coder:7b');
 assert.equal(preferredModel([]),'');
 assert.throws(()=>requireInstalledModel('qwen:latest',names),/not installed/);
 assert.equal(requireInstalledModel('qwen2.5-coder:7b',names),'qwen2.5-coder:7b');
 assert.throws(()=>normalizeModels({html:'bad route'}));
});
test("handles split NDJSON, no final newline, and remote errors",async()=>{
 const e=new TextEncoder();
 const response=new Response(new ReadableStream({start(c){for(const s of ['{"message":{"content":"he','llo"}}\n{"done":','true}'])c.enqueue(e.encode(s));c.close();}}));
 const data:Record<string,unknown>[]=[];
 await readNdjson(response,x=>data.push(x));
 assert.deepEqual(data,[{message:{content:'hello'}},{done:true}]);
 await assert.rejects(readNdjson(new Response('{"error":"model unavailable"}\n'),()=>{}),/model unavailable/);
 await assert.rejects(readNdjson(new Response('<html>bad proxy</html>'),()=>{}),/invalid streaming data/);
});
