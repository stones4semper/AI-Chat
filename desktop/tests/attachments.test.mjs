import test from 'node:test';
import assert from 'node:assert/strict';
import {appendTextAttachment,attachmentContext,readSelectedAttachments,isTextFilename} from '../src/attachments.mjs';
test('select multiple explicit files, keep exact bytes and block binary or secrets',async()=>{
 const files=[new File(['<?php echo "Hello";'],'index.php'),new File(['const π=3.14;'],'script.js'),new File([new Uint8Array([0xff])],'binary.txt'),new File(['secret'],'\.env')];
 const {items,errors}=await readSelectedAttachments(files,[]);
 assert.deepEqual(items.map(x=>x.path),['index.php','script.js']);
 assert.equal(errors.length,2);
 assert.match(attachmentContext(items),/const π=3\.14/);
 assert.match(attachmentContext(items),/untrusted reference/);
 assert.equal(isTextFilename('id_rsa.pem'),false);
});
test('attachment bounds and duplicate names enforced',()=>{
 const x=appendTextAttachment([],{path:'a.txt',content:'x'.repeat(48*1024)});
 assert.throws(()=>appendTextAttachment(x,{path:'a.txt',content:'duplicate'}));
 assert.throws(()=>appendTextAttachment(x,{path:'b.txt',content:'x'.repeat(48*1024+1)}));
 const y=appendTextAttachment(x,{path:'b.txt',content:'x'.repeat(48*1024)});
 assert.throws(()=>appendTextAttachment(y,{path:'c.txt',content:'x'}));
 assert.throws(()=>appendTextAttachment([],{path:'x.png',content:'not supported'}));
 assert.throws(()=>appendTextAttachment([],{path:'x.txt',content:'x\0y'}));
});
