import test from 'node:test';
import assert from 'node:assert/strict';
import {boundContext,WINDOW_LIMITS} from '../src/services/context-window.ts';
test('context preserves recent chronological turns and does not mutate full transcript',()=>{
 const full=Array.from({length:110},(_,i)=>({role:i%2?'assistant':'user',content:'turn '+i}));
 const result=boundContext(full);
 assert.equal(result.omitted,10);assert.equal(result.messages[0].content,'turn 10');assert.equal(result.messages.at(-1)?.content,'turn 109');assert.equal(full.length,110);
});
test('oversized current prompt is rejected rather than silently truncated',()=>{
 assert.throws(()=>boundContext([{role:'user',content:'a'.repeat(WINDOW_LIMITS.characters+1)}]),/too large/);
});
