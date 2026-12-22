import test from 'node:test';
import assert from 'node:assert/strict';
import {artifactType,completeArtifactFence,artifactFilename} from '../src/services/artifacts.ts';
test('explicit artifact types recognized without guessing code or prose',()=>{
 for(const type of ['story','script','screenplay','email','article','letter','poem','speech','lyrics','document','prompt','report','post','other']) assert.equal(artifactType('artifact:'+type),type);
 for(const type of ['markdown','text','artifact','artifact:html','artifact:__proto__','Artifact:email','artifact:email more']) assert.equal(artifactType(type),null);
 assert.equal(artifactFilename('email'),'stonecontext-email.txt');
});
test('only fully closed explicit fences enable artifact actions',()=>{
 assert(completeArtifactFence('```artifact:story\nOnce upon a time.\n```','story'));
 assert(completeArtifactFence('~~~artifact:email\r\nHello\r\n~~~\r\n','email'));
 assert(completeArtifactFence('````artifact:document\n``` code literal\n````','document'));
 assert(!completeArtifactFence('```artifact:story\nunfinished','story'));
 assert(!completeArtifactFence('```artifact:story\nunfinished\n~~\n','story'));
 assert(!completeArtifactFence('```artifact:story\nfinished\n```','email'));
 assert(!completeArtifactFence('````artifact:story\ntext\n```','story'));
});
