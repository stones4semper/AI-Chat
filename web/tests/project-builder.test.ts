import test from 'node:test';
import assert from 'node:assert/strict';
import {createProjectZip, parseProject, validProjectPath, validateProject, crc32, PROJECT_LIMITS} from '../src/services/project.ts';
import {codeBlockText,copyText} from '../src/services/code-copy.ts';

const example={version:1 as const,name:'company-profile',files:[
  {path:'index.html',content:'<!DOCTYPE html>\n<h1>Welcome — café</h1>\n'},
  {path:'about.html',content:'<h1>About</h1>'},
  {path:'contact.html',content:'<h1>Contact</h1>'},
  {path:'assets/style.css',content:'body { color: #040; }\n'},
]};
test('strict complete manifest and exact text including unicode',()=>{
  assert.deepEqual(parseProject(JSON.stringify(example)),example);
  assert.deepEqual(parseProject('```json\n'+JSON.stringify(example)+'\n```'),example);
  for(const raw of ['no code','Here: '+JSON.stringify(example),JSON.stringify(example).slice(0,-3)]) assert.throws(()=>parseProject(raw));
});
test('reject unsafe path and cross-platform device names',()=>{
  for(const path of ['../x','/etc/passwd','C:/hi','x\\..\\z','a//b','a/../b','.','a/./b','a.','a ','nul.txt','COM1','LPT9.txt','.git/HEAD','node_modules/a.js','foo\0bar','foo:bar']) assert.equal(validProjectPath(path),false,path);
  for(const path of ['README.md','.gitignore','assets/logo.svg','src/(routes)/page.tsx'])assert.equal(validProjectPath(path),true,path);
});
test('reject duplicates, case collisions and file-directory conflicts',()=>{
  for(const paths of [['a.js','a.js'],['a.js','A.js'],['a','a/b.js'],['a/b.js','a'],['SRC/b','src/c']]){
    assert.throws(()=>validateProject({...example,files:paths.map(path=>({path,content:''}))}));
  }
});
test('manifest enforces max files and byte limits',()=>{
  assert.throws(()=>validateProject({...example,files:Array.from({length:PROJECT_LIMITS.files+1},(_,i)=>({path:'f'+i,content:''}))}));
  assert.throws(()=>validateProject({...example,files:[{path:'big',content:'é'.repeat(PROJECT_LIMITS.fileBytes)}]}));
  assert.throws(()=>validateProject({...example,files:Array.from({length:9},(_,i)=>({path:'f'+i,content:'a'.repeat(PROJECT_LIMITS.fileBytes)}))}));
});
test('ZIP STORE header, CRC, exact UTF-8 body and central directory',()=>{
  const bytes=createProjectZip(example);
  const d=new DataView(bytes.buffer);let at=0;
  for(const file of example.files){
    assert.equal(d.getUint32(at,true),0x04034b50);
    const size=d.getUint32(at+18,true);const nameLength=d.getUint16(at+26,true);
    const name=new TextDecoder().decode(bytes.subarray(at+30,at+30+nameLength));
    assert.equal(name,example.name+'/'+file.path);
    const data=bytes.subarray(at+30+nameLength,at+30+nameLength+size);
    assert.equal(new TextDecoder().decode(data),file.content);
    assert.equal(d.getUint32(at+14,true),crc32(data));
    at+=30+nameLength+size;
  }
  assert.equal(d.getUint32(at,true),0x02014b50);
  assert.equal(d.getUint32(bytes.length-22,true),0x06054b50);
  assert.equal(d.getUint16(bytes.length-12,true),example.files.length);
  assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
});
test('code may contain blank lines, indentation, prompt-like characters and comments; do not strip code',async()=>{
  const code='# this comment matters\n  npm run build\n\n';
  assert.equal(codeBlockText(code+'\n'),code);
  let copied='';
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async(value:string)=>{copied=value;}}}});
  await copyText(code);
  assert.equal(copied,code);
});
