import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { generateCloudImage } from '../server/media-image.mjs';

const valid = { model: 'gpt-image-2.6-flare', prompt: 'A watercolor of a fox', size: '1024x1024', consent: true };
const key = 'mock-image-key';
function crc32(buffer) {
  let c = 0xffffffff;
  for (const b of buffer) {
    c ^= b;
    for (let i = 0; i < 8; ++i) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const size = Buffer.alloc(4); size.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([size, name, data, crc]);
}
function png(width = 1024, height = 1024) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 0; // grayscale
  return Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.alloc((width + 1) * height))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function json(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } }); }

test('image adapter uses only fixed API endpoint, one low-quality PNG and explicit prompt', async () => {
  let calls = 0;
  const fixture = png();
  const output = await generateCloudImage({
    payload: {...valid, conversation: 'never sent', attachments: ['never sent'], baseUrl: 'https://untrusted.example'}, key,
    fetchImpl: async (url, opts) => {
      calls++;
      assert.equal(url, 'https://api.openai.com/v1/images/generations');
      assert.equal(opts.method, 'POST');
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.headers.Authorization, 'Bearer ' + key);
      assert.deepEqual(JSON.parse(opts.body), {model:valid.model, prompt:valid.prompt, size:valid.size, n:1, quality:'low', output_format:'png'});
      return json({data:[{b64_json: fixture.toString('base64')}]});
    }
  });
  assert.equal(calls, 1);
  assert.deepEqual(Buffer.from(output), fixture);
});

test('missing consent, missing key, invalid model, oversized prompt or invalid size fail before fetch', async () => {
  const noFetch = async () => assert.fail('must not call API');
  for (const [payload, useKey, status] of [
    [{...valid, consent:false}, key, 403],
    [valid, '', 401],
    [{...valid, model:'gpt-image-1'}, key, 400],
    [{...valid, prompt:'x'.repeat(4097)}, key, 400],
    [{...valid, prompt:'  '}, key, 400],
    [{...valid, size:'9000x9000'}, key, 400],
  ]) {
    await assert.rejects(generateCloudImage({payload, key:useKey, fetchImpl:noFetch}), e => e.status === status);
  }
});

test('image adapter never fetches returned URLs or accepts malformed raster data', async () => {
  const fixture = png();
  for (const data of [
    {data:[{url:'https://untrusted.example/secret'}]},
    {data:[{b64_json:'<svg>not PNG</svg>'}]},
    {data:[{b64_json:Buffer.from('<html>not PNG</html>').toString('base64')}]},
    {data:[{b64_json:png(64,64).toString('base64')}]},
    {data:[{b64_json:fixture.subarray(0, fixture.length-2).toString('base64')}]},
    {data:[{b64_json:Buffer.concat([fixture,Buffer.from('unexpected bytes')]).toString('base64')}]},
    {data:[{b64_json: fixture.toString('base64')},{b64_json: fixture.toString('base64')}]},
  ]) {
    let calls=0;
    await assert.rejects(generateCloudImage({payload:valid,key,fetchImpl:async()=>{calls++;return json(data);}}),e=>e.status===502);
    assert.equal(calls,1);
  }
});

test('image adapter sanitizes provider failures and limits response bodies', async () => {
  for (const status of [401,403,429,500]) {
    const secret='private provider error '+key;
    await assert.rejects(generateCloudImage({payload:valid,key,fetchImpl:async()=>json({error:secret},status)}),e=>e.status===(status===500?502:status)&&!e.message.includes(secret)&&!e.message.includes(key));
  }
  await assert.rejects(generateCloudImage({payload:valid,key,fetchImpl:async()=>new Response('{}',{headers:{'content-type':'application/json','content-length':String(17*1024*1024)}})}),e=>e.status===502);
  const oversized = new Uint8Array(17*1024*1024);
  await assert.rejects(generateCloudImage({payload:valid,key,fetchImpl:async()=>new Response(new ReadableStream({start(c){c.enqueue(oversized);c.close();}}),{headers:{'content-type':'application/json'}})}),e=>e.status===502);
});

test('cancellation has truthful outcome and does not retry', async () => {
  const controller=new AbortController();
  controller.abort();
  let attempts=0;
  await assert.rejects(generateCloudImage({payload:valid,key,signal:controller.signal,fetchImpl:async()=>{attempts++;throw new DOMException('aborted','AbortError');}}),e=>e.status===499 && /charge/.test(e.message));
  assert.equal(attempts,1);
});
