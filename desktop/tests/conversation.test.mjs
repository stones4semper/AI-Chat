import test from "node:test";import assert from "node:assert/strict";
import {byteLength,boundedHistory,projectProgress,shouldConfirmSwitch} from "../src/conversation.mjs";
test("cross-provider bounded context retains previous prompt and plan summary without file bodies",()=>{
 const prior=[{role:"user",content:"Build a backend"},{role:"assistant",content:"API proposed",plan:{files:[{path:"server.js",content:"file-body-not-shared"}],commands:["npm_build"]}},{role:"assistant",content:"error not sent",error:true}];
 const ctx=boundedHistory(prior,1024);
 assert.equal(ctx.length,2);assert.match(ctx[0].content,/Build a backend/);assert.match(ctx[1].content,/server\.js/);
 assert.doesNotMatch(JSON.stringify(ctx),/file-body-not-shared|error not sent/);
});
test("context byte limits and chronological order",()=>{
 const msgs=[{role:"user",content:"previous"},{role:"assistant",content:"🙂🙂"},{role:"user",content:"newest"}];
 assert.equal(byteLength("🙂🙂"),8);assert.deepEqual(boundedHistory(msgs,6).map(m=>m.content),["newest"]);assert.deepEqual(boundedHistory(msgs,14).map(m=>m.content),["🙂🙂","newest"]);
});
test("provider switch consent is required for cloud context only",()=>{
 const msgs=[{role:"user",content:"private"}];assert.equal(shouldConfirmSwitch(false,msgs,"",null,"/project"),false);assert.equal(shouldConfirmSwitch(true,msgs,"",null,null),true);assert.equal(shouldConfirmSwitch(true,[],"",null,"/project"),true);assert.equal(shouldConfirmSwitch(true,[],"",null,null),false);
});
test("build progress includes only native paths and audit status, never root/terminal output",()=>{
 const scene={root:"/private/root",files:[{path:"src/app.js"}],audit:[{action:"workspace",detail:"/private/root",outcome:"selected"},{action:"write",detail:"src/app.js",outcome:"approved"}]};
 const context=projectProgress(scene,{status:"failed",exitCode:1,stdout:"sensitive logs"});
 assert.match(context,/src\/app\.js/);assert.match(context,/approved/);assert.match(context,/exit code 1/);assert.doesNotMatch(context,/private\/root|sensitive logs/);
});
