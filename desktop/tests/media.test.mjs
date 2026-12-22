import {test} from "node:test";import assert from "node:assert/strict";import {validateMediaBytes} from "../src/media.mjs";
test("only validated returned binary media becomes a player or image",()=>{
 const wav=new Uint8Array(46),v=new DataView(wav.buffer);wav.set(new TextEncoder().encode("RIFF"),0);wav.set(new TextEncoder().encode("WAVE"),8);v.setUint32(4,38,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,24000,true);v.setUint16(34,16,true);v.setUint32(40,2,true);
 assert.equal(validateMediaBytes("speech",wav.buffer).mime,"audio/wav");assert.throws(()=>validateMediaBytes("speech",new Uint8Array([1,2])));assert.throws(()=>validateMediaBytes("image","<svg/>"));assert.throws(()=>validateMediaBytes("video",new Uint8Array(100)));assert.throws(()=>validateMediaBytes("image",new Uint8Array(90)));
});
