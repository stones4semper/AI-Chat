import {test} from "node:test";
import assert from "node:assert/strict";
import {localProviders,discoverLocalModels} from "../src/local-connections.mjs";
test("local provider discovery uses native model catalog without credentials",async()=>{
 const calls=[];const invoke=async(command,args)=>{calls.push([command,args]);return args.provider==="ollama"?["qwen2.5-coder:7b"]:["local-model-exact-id"];};
 const results=await Promise.all(localProviders.map(p=>discoverLocalModels(p,invoke)));
 assert.deepEqual(calls,[["provider_models",{provider:"ollama"}],["provider_models",{provider:"lm_studio"}]]);
 assert.deepEqual(results.map(r=>r.models),[["qwen2.5-coder:7b"],["local-model-exact-id"]]); assert.ok(results.every(r=>r.status==="ready"));
});
test("empty and offline local connections are distinct; cloud is not a local keyless provider",async()=>{
 assert.equal((await discoverLocalModels("ollama",async()=>[])).status,"empty");
 assert.equal((await discoverLocalModels("lm_studio",async()=>{throw Error("Connection refused")})).status,"offline");
 await assert.rejects(discoverLocalModels("openai",async()=>[]),/Only local providers/);
});
